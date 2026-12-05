import { legacyQaUrl } from "./legacy-qa-url.mjs";
// Persistent partial-failed existing-PWA recovery smoke.
//
// The old generation is first installed completely. Its content-addressed
// cache is then reduced, in-place, to a deterministic subset of shared
// content hashes plus old-only hashes needed for a real rollback while
// the old manifest, Service Worker registration, browser
// profile, and save remain untouched. The candidate must recover that same
// profile through a failed audio transport, close/relaunch, a real >30 second
// no-progress stall, and a real >30 second continuously progressing transfer.

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { CAMPAIGN_STAGES, createDefaultCampaignSave, serializeCampaignSave } from "../app/campaign.js";
import { diffAssetManifests, validateAssetManifest } from "../app/pwaAssetManifest.js";
import { RELEASE_VERSION } from "../app/releaseIdentity.js";
import { V100_INITIAL_UNIT_IDS, V100_LEGACY_GIFT } from "../app/v100Registry.js";
import { V100_PRIMARY_STORAGE_KEY } from "../app/v100Save.js";
import { V100_TITLE_VOICE } from "../app/v100TitleIntro.js";
import { productionBuildIdentity } from "./browser-qa-build-identity.mjs";
import { pwaBrowserType } from "./pwa-browser-runtime.mjs";
import { enterV100FromTitle } from "./v100-title-qa-entry.mjs";
import { disconnectPwaOrigin } from "./pwa-offline-origin.mjs";
import { isExpectedPartialBundleAbort, isCausalPwaIncidentRetry, markPartialBundleCancelIntent } from "./pwa-expected-abort.mjs";
import { verifyEntryNativePreload } from "./pwa-entry-native-preload.mjs";
import { partitionPwaUpdateTransportPaths, inspectPwaContentTransportCoverage, inspectPwaRecoveryBundles } from "./pwa-update-request-ownership.mjs";
import { candidateDownloadProgressWindow, matchesCandidateDownloadProgress } from "./pwa-partial-progress-window.mjs";
import { createPartialPwaProfileDirectory } from "./pwa-partial-profile-directory.mjs";

const oldRootInput = process.env.PWA_PARTIAL_UPDATE_OLD_ROOT;
const candidateRootInput = process.env.PWA_PARTIAL_UPDATE_CANDIDATE_ROOT;
const oldRoot = path.resolve(oldRootInput ?? "");
const candidateRoot = path.resolve(candidateRootInput ?? "");
const browserName = process.env.PWA_PARTIAL_UPDATE_BROWSER ?? "chromium";
const oldVersionOverride = process.env.PWA_PARTIAL_UPDATE_OLD_VERSION?.trim() || null;
const expectedCandidateReleaseSha = process.env.PWA_PARTIAL_UPDATE_EXPECTED_CANDIDATE_SHA?.trim();
const stallDurationMs = Number(process.env.PWA_PARTIAL_UPDATE_STALL_MS ?? 31_500);
const slowDurationMs = Number(process.env.PWA_PARTIAL_UPDATE_SLOW_MS ?? 31_500);
const evidenceDir = path.resolve(
  process.env.PWA_PARTIAL_UPDATE_EVIDENCE_DIR
    ?? path.join(process.cwd(), "outputs", "pwa-partial-failed-update"),
);
const browserType = await pwaBrowserType(browserName);
const basePath = "/Zombieee";
const scopePath = `${basePath}/`;
const bundlePathname = `${basePath}/pwa-bundles/audio-v1.bin`;
const saveKey = "nishijin-campaign-v1";
const v100SaveKey = V100_PRIMARY_STORAGE_KEY;
const commitLogKey = "__qa_pwa_commit_messages__";

if (!oldRootInput || !candidateRootInput) {
  throw new Error("PWA_PARTIAL_UPDATE_OLD_ROOT and PWA_PARTIAL_UPDATE_CANDIDATE_ROOT are required");
}
if (!browserType) throw new Error(`Unknown browser: ${browserName}`);
if (!/^[0-9a-f]{40}$/u.test(expectedCandidateReleaseSha ?? "")) {
  throw new Error("PWA_PARTIAL_UPDATE_EXPECTED_CANDIDATE_SHA must be the exact 40-character candidate HEAD");
}
if (!(stallDurationMs > 30_000) || !(slowDurationMs > 30_000)) {
  throw new Error("stall and slow durations must both exceed the production 30 second boundary");
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".bin": "application/octet-stream",
};

const results = [];
const failures = [];
const diagnostics = {
  consoleErrors: [],
  pageErrors: [],
  httpErrors: [],
  requestFailures: [],
  teardown: [],
};
const audioRequests = [];
const candidateTransportRequests = [];
const candidateBrowserTransportRequests = [];
const transportOwnershipDiagnostics = {
  measurementStatus: "not-reached",
  candidateTransportWindows: {
    candidateInitialEntry: { start: 0, end: null },
    incidentUpdate: { start: null, end: null },
    candidateRecoveryEntry: { start: null, end: null },
    recoveryUpdate: { start: null, end: null },
    fullRun: { start: 0, end: null },
  },
  completeUpdateTransportRequests: [],
  completeChangedRequests: [],
  completeChangedRequestBreakdown: [],
  candidateEntryChangedRequests: [],
  candidateEntryChangedRequestBreakdown: [],
  allCandidateChangedRequestCount: null,
};
let diagnosticPhase = "setup";
let teardown = false;

function record(name, passed, detail = {}) {
  results.push({ name, passed, ...detail });
  if (!passed) failures.push({ name, ...detail });
  console.log(`[${passed ? "PASS" : "FAIL"}] ${name}${passed ? "" : ` :: ${JSON.stringify(detail)}`}`);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function readManifest(root) {
  return JSON.parse(await readFile(path.join(root, "asset-manifest.json"), "utf8"));
}

function transportPathFor(asset) {
  return `${basePath}${asset.bundlePath ?? asset.sourcePath ?? asset.path}`.replace(/\/+/g, "/");
}

function logicalPathFor(asset) {
  return `${basePath}${asset.path}`.replace(/\/+/g, "/");
}

/**
 * Compare the exact base and candidate manifests by logical path and content
 * hash. Counts are deliberately absent from this planner: the fixture must
 * continue to describe the candidate it was given rather than a remembered
 * release size.
 */
function compareManifestPathHashes(baseManifest, candidateManifest) {
  const baseByPath = new Map(baseManifest.assets.map((asset) => [asset.path, asset]));
  const candidateByPath = new Map(candidateManifest.assets.map((asset) => [asset.path, asset]));
  const unchanged = [];
  const changed = [];
  const missingNew = [];
  const removed = [];

  for (const asset of [...candidateManifest.assets].sort((left, right) => left.path.localeCompare(right.path))) {
    const base = baseByPath.get(asset.path);
    if (!base) {
      missingNew.push(asset);
    } else if (base.hash === asset.hash) {
      unchanged.push(asset);
    } else {
      changed.push(asset);
    }
  }
  for (const asset of [...baseManifest.assets].sort((left, right) => left.path.localeCompare(right.path))) {
    if (!candidateByPath.has(asset.path)) removed.push(asset);
  }

  return { baseByPath, candidateByPath, unchanged, changed, missingNew, removed };
}

function staticTarget(root, pathname) {
  const relative = pathname.slice(basePath.length).replace(/^\/+/, "") || "index.html";
  const rootAbsolute = path.resolve(root);
  const target = path.resolve(rootAbsolute, relative);
  if (!target.startsWith(`${rootAbsolute}${path.sep}`) && target !== rootAbsolute) return null;
  return target;
}

async function serveFile(root, pathname, label) {
  let target = staticTarget(root, pathname);
  if (!target) return { status: 400, body: Buffer.from("Invalid path"), type: "text/plain; charset=utf-8" };
  let targetStats = await stat(target).catch(() => null);
  if (targetStats?.isDirectory()) {
    target = path.join(target, "index.html");
    targetStats = await stat(target).catch(() => null);
  }
  if (!targetStats) {
    if (path.extname(target)) return { status: 404, body: Buffer.from("Not found"), type: "text/plain; charset=utf-8" };
    target = path.join(root, "index.html");
    targetStats = await stat(target).catch(() => null);
  }
  if (!targetStats) return { status: 404, body: Buffer.from("Not found"), type: "text/plain; charset=utf-8" };
  let body = await readFile(target);
  if (label === "candidate" && pathname === `${basePath}/sw.js`) {
    body = Buffer.concat([body, Buffer.from("\n// QA waiting-worker marker; no production behavior\n")]);
  }
  return {
    status: 200,
    body,
    type: CONTENT_TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream",
  };
}

let currentLabel = "old";
let audioMode = "normal";
let audioModeRequestIndex = 0;

function setAudioMode(next) {
  audioMode = next;
  audioModeRequestIndex = 0;
}

function writeHeaders(response, status, length) {
  response.writeHead(status, {
    "content-type": "application/octet-stream",
    "content-length": String(length),
    "cache-control": "no-cache",
  });
}

function serveSlow(response, body, requestRecord) {
  // Keep each write below the normal HTTP high-water mark so the hosted
  // browser receives a real sequence of readable stream chunks. The transfer
  // still lasts beyond the production 30 second no-progress boundary, but a
  // single multi-hundred-KB write must not turn the remainder into an opaque
  // buffered response in WebKit/Chromium.
  const chunkBytes = Math.min(64 * 1024, Math.max(1, body.byteLength));
  const chunkCount = Math.max(2, Math.ceil(body.byteLength / chunkBytes));
  const intervalMs = Math.ceil(slowDurationMs / Math.max(1, chunkCount - 1));
  let offset = 0;
  const startedAt = Date.now();
  const send = () => {
    if (response.destroyed || response.writableEnded) return;
    const end = Math.min(body.byteLength, offset + chunkBytes);
    response.write(body.subarray(offset, end));
    requestRecord.progress.push({ atMs: Date.now() - startedAt, bytes: end });
    offset = end;
    if (offset >= body.byteLength) {
      requestRecord.completed = true;
      requestRecord.durationMs = Date.now() - startedAt;
      response.end();
      return;
    }
    setTimeout(send, intervalMs);
  };
  send();
}

function serveStall(response, body, requestRecord) {
  const startedAt = Date.now();
  const firstChunk = Math.min(65_536, body.byteLength);
  response.write(body.subarray(0, firstChunk));
  requestRecord.progress.push({ atMs: 0, bytes: firstChunk });
  const timer = setTimeout(() => {
    if (!response.destroyed && !response.writableEnded) response.end(body.subarray(firstChunk));
  }, stallDurationMs + 5_000);
  response.on("close", () => {
    clearTimeout(timer);
    requestRecord.aborted = !requestRecord.completed;
    requestRecord.durationMs = Date.now() - startedAt;
  });
}

async function serveCandidateAudio(response) {
  const body = await readFile(staticTarget(candidateRoot, bundlePathname));
  const requestRecord = {
    mode: audioMode,
    index: ++audioModeRequestIndex,
    startedAt: Date.now(),
    progress: [],
    completed: false,
    aborted: false,
    durationMs: null,
  };
  audioRequests.push(requestRecord);

  if (audioMode === "incident" && requestRecord.index <= 3) {
    const failureBody = Buffer.from("Synthetic audio transport failure");
    writeHeaders(response, 503, failureBody.byteLength);
    requestRecord.completed = true;
    requestRecord.durationMs = Date.now() - requestRecord.startedAt;
    response.end(failureBody);
    return;
  }
  writeHeaders(response, 200, body.byteLength);
  if (audioMode === "incident") {
    // The fourth request remains in flight until the UI cancels it. That leaves
    // a failed group of logical slices visible, matching the incident state.
    response.on("close", () => {
      requestRecord.aborted = true;
      requestRecord.durationMs = Date.now() - requestRecord.startedAt;
    });
    return;
  }
  if (audioMode === "recovery" && requestRecord.index === 1) {
    serveStall(response, body, requestRecord);
    return;
  }
  if (audioMode === "recovery" && requestRecord.index === 2) {
    serveSlow(response, body, requestRecord);
    return;
  }
  requestRecord.completed = true;
  requestRecord.durationMs = Date.now() - requestRecord.startedAt;
  response.end(body);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
    if (!url.pathname.startsWith(basePath) || (url.pathname !== basePath && !url.pathname.startsWith(scopePath))) {
      response.writeHead(404).end("Not found");
      return;
    }
    if (
      currentLabel === "candidate"
      && (/\/(?:art|audio|icons|assets\/v100|fonts|pwa-bundles|pwa-optimized)\//.test(url.pathname)
        || /\/(?:explosive-drum|medical-supply-station|tactical-drop-pod)-v1/.test(url.pathname))
    ) {
      candidateTransportRequests.push({
        pathname: url.pathname,
        audioMode,
        diagnosticPhase,
        method: request.method,
        secFetchDest: request.headers["sec-fetch-dest"] ?? null,
        secFetchMode: request.headers["sec-fetch-mode"] ?? null,
        cacheControl: request.headers["cache-control"] ?? null,
        pragma: request.headers.pragma ?? null,
        at: Date.now(),
      });
    }
    if (currentLabel === "candidate" && url.pathname === bundlePathname && audioMode !== "normal") {
      await serveCandidateAudio(response);
      return;
    }
    const root = currentLabel === "candidate" ? candidateRoot : oldRoot;
    const served = await serveFile(root, url.pathname, currentLabel);
    response.writeHead(served.status, {
      "content-type": served.type,
      "content-length": String(served.body.byteLength),
      "cache-control": "no-cache",
    });
    response.end(served.body);
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end(String(error?.message ?? error));
  }
});

await stat(path.join(oldRoot, "index.html"));
await stat(path.join(candidateRoot, "index.html"));
const oldManifest = await readManifest(oldRoot);
const candidateManifest = await readManifest(candidateRoot);
// The base site is built from the live PR base SHA, so its immutable manifest
// is the version authority. An explicit override remains available for a
// deliberately pinned fixture, but CI must not carry a stale release literal
// into the next hotfix.
const oldVersion = oldVersionOverride ?? oldManifest.version;
const oldValidation = validateAssetManifest(oldManifest);
const candidateValidation = validateAssetManifest(candidateManifest);
const manifestDelta = compareManifestPathHashes(oldManifest, candidateManifest);
record("the exact base and candidate manifests are valid and compared by path plus content hash", (
  oldValidation.valid
  && candidateValidation.valid
  && oldManifest.version === oldVersion
  && candidateManifest.version === RELEASE_VERSION
  && candidateManifest.releaseSha === expectedCandidateReleaseSha
  && manifestDelta.unchanged.every((asset) => manifestDelta.baseByPath.get(asset.path)?.hash === asset.hash)
  && manifestDelta.changed.every((asset) => manifestDelta.baseByPath.get(asset.path)?.hash !== asset.hash)
  && manifestDelta.missingNew.every((asset) => !manifestDelta.baseByPath.has(asset.path))
  && manifestDelta.removed.every((asset) => !manifestDelta.candidateByPath.has(asset.path))
), {
  oldVersion: oldManifest.version,
  candidateVersion: candidateManifest.version,
  candidateReleaseSha: candidateManifest.releaseSha,
  oldAssets: oldManifest.assets.length,
  candidateAssets: candidateManifest.assets.length,
  baseValidationErrors: oldValidation.errors,
  candidateValidationErrors: candidateValidation.errors,
  unchanged: manifestDelta.unchanged.length,
  changed: manifestDelta.changed.length,
  missingNew: manifestDelta.missingNew.length,
  removed: manifestDelta.removed.length,
});

const oldHashes = new Set(oldManifest.assets.map((asset) => asset.hash));
const candidateHashes = new Set(candidateManifest.assets.map((asset) => asset.hash));
const candidateMissingNewAssets = manifestDelta.missingNew;
const candidateMissingNewHashes = new Set(candidateMissingNewAssets.map((asset) => asset.hash));
const candidateReleaseDeltaAssets = [...manifestDelta.changed, ...manifestDelta.missingNew];
// The incident starts from a deterministic partial cache. Select a subset of
// shared hashes by a stable stride, but retain old-only bytes: the previous
// generation must still be complete after the candidate fills missing shared
// bytes, or a rollback check would be testing an artificially broken backup.
const sharedHashCandidates = [...new Set([...oldManifest.assets]
  .sort((left, right) => left.path.localeCompare(right.path))
  .filter((asset) => candidateHashes.has(asset.hash))
  .map((asset) => asset.hash))];
const retainedHashStride = 3;
const retainedSharedHashes = new Set(sharedHashCandidates.filter((_, index) => index % retainedHashStride === 0));
const oldOnlyHashes = new Set([...oldHashes].filter((hash) => !candidateHashes.has(hash)));
const retainedHashes = new Set([...retainedSharedHashes, ...oldOnlyHashes]);
const retainedOldAssets = oldManifest.assets.filter((asset) => retainedHashes.has(asset.hash));
const retainedCandidateAssets = candidateManifest.assets.filter((asset) => retainedHashes.has(asset.hash));
const retainedOldLogicalCount = retainedOldAssets.length;
const retainedCandidateLogicalCount = retainedCandidateAssets.length;
const candidateUpdatePlan = diffAssetManifests(oldManifest, candidateManifest, { retainedHashes });
const candidateDownloadableAssets = candidateUpdatePlan.downloadable;
const candidateDownloadTransportPaths = new Set(candidateDownloadableAssets.map(transportPathFor));
const candidateBundleAssets = candidateManifest.assets.filter(asset => asset.bundlePath).map(asset => ({
  pathname: transportPathFor(asset), hash: asset.hash,
}));
// AudioMixer intentionally consumes the logical audio source URL for runtime
// playback even when the update manifest stores that same asset in the shared
// audio bundle. Keep those source reads separate from PWA update transport:
// update downloads remain candidate-derived bundle/source paths, while an
// unknown runtime path still fails the incident contract below.
const candidateBundledAudioSourcePaths = new Set(candidateManifest.assets
  .filter((asset) => asset.bundlePath && asset.path.startsWith("/audio/"))
  .map(logicalPathFor));
const unchangedStoredAssets = manifestDelta.unchanged.filter((asset) => retainedHashes.has(asset.hash));
const unchangedStoredDirectTransportPaths = new Set(
  unchangedStoredAssets.filter((asset) => !asset.bundlePath).map(transportPathFor),
);
const unchangedMissingAssets = manifestDelta.unchanged.filter((asset) => !retainedHashes.has(asset.hash));
const allowedDownloadPaths = new Set([
  ...candidateUpdatePlan.changed,
  ...candidateUpdatePlan.added,
  ...candidateUpdatePlan.missing,
].map((asset) => asset.path));
record("the candidate update plan derives changed, missing/new, removed, and retained sets without a release-size literal", (
  oldHashes.size > 0
  && candidateHashes.size > 0
  // A shell/audio-code hotfix can retain every media hash. The deliberately
  // partial cache must still require real repairs in that case.
  && candidateDownloadableAssets.length > 0
  && candidateMissingNewAssets.length === manifestDelta.missingNew.length
  && retainedHashes.size > 0
  && retainedSharedHashes.size < sharedHashCandidates.length
  && retainedOldLogicalCount >= retainedHashes.size
  && retainedCandidateLogicalCount >= retainedSharedHashes.size
  && candidateDownloadableAssets.every((asset) => allowedDownloadPaths.has(asset.path))
  && candidateDownloadableAssets.every((asset) => !unchangedStoredAssets.some((unchanged) => unchanged.path === asset.path))
  && candidateUpdatePlan.unchanged.every((asset) => retainedHashes.has(asset.hash))
), {
  oldDistinctHashes: oldHashes.size,
  candidateDistinctHashes: candidateHashes.size,
  manifestChanged: manifestDelta.changed.length,
  manifestMissingNew: manifestDelta.missingNew.length,
  manifestRemoved: manifestDelta.removed.length,
  unchangedStored: unchangedStoredAssets.length,
  unchangedMissing: unchangedMissingAssets.length,
  changedHashes: candidateMissingNewHashes.size,
  changedLogicalAssets: candidateReleaseDeltaAssets.length,
  changedBytes: candidateReleaseDeltaAssets.reduce((sum, asset) => sum + asset.bytes, 0),
  retainedSharedHashes: retainedSharedHashes.size,
  retainedOldOnlyHashes: oldOnlyHashes.size,
  downloadTargets: candidateDownloadableAssets.length,
  downloadTargetBytes: candidateUpdatePlan.downloadBytes,
});

const save = createDefaultCampaignSave();
// Chromium retains the all-disabled settings migration control. The native
// iPhone fixture also records audio offline, so preserve a mixed BGM-on,
// effects-off setting through the same update and rollback checks.
const fixtureBgmEnabled = browserName === "webkit";
save.campaignStarted = true;
save.caps = 777;
save.supplies = 654;
save.completedStageIds = CAMPAIGN_STAGES.slice(0, 2).map((stage) => stage.id);
save.bestStarsByStage = {
  [CAMPAIGN_STAGES[0].id]: 3,
  [CAMPAIGN_STAGES[1].id]: 2,
};
save.unlockedStageIds = CAMPAIGN_STAGES.slice(0, 3).map((stage) => stage.id);
save.formationPresets = save.formationPresets.map((preset, index) => (
  index === 0 ? { ...preset, unitIds: ["unit-paisen", "unit-hachi", "unit-nao"] } : preset
));
save.settings = {
  ...save.settings,
  bgmEnabled: fixtureBgmEnabled,
  sfxEnabled: false,
  bgmVolume: 0.42,
  sfxVolume: 0.37,
  graphicsQuality: "power-save",
};
save.readStoryEventIds = ["story-prologue-v070", "story-stage1-intro-v070"];
save.updatedAt = "2026-08-10T00:00:00.000Z";
const saveFixture = serializeCampaignSave(save);
const saveFixtureHash = sha256(saveFixture);

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}${scopePath}`;

const nativeTitleBindings = [];
function attachDiagnostics(page) {
  const titleRequests = new WeakMap();
  page.on("request", (request) => {
    if (currentLabel !== "candidate") return;
    let url;
    try { url = new URL(request.url()); } catch { return; }
    if (url.origin !== new URL(baseUrl).origin
      || !(/\/(?:art|audio|icons|assets\/v100|fonts|pwa-bundles|pwa-optimized)\//.test(url.pathname)
        || /\/(?:explosive-drum|medical-supply-station|tactical-drop-pod)-v1/.test(url.pathname))) return;
    const entry = {
      pathname: url.pathname,
      diagnosticPhase,
      at: Date.now(),
      resourceType: request.resourceType(),
      isNavigationRequest: request.isNavigationRequest(),
      nativeTitlePreload: false,
    };
    candidateBrowserTransportRequests.push(entry);
    if (url.pathname === new URL(V100_TITLE_VOICE.src.slice(1), baseUrl).pathname
      && ["other", "media"].includes(entry.resourceType) && !entry.isNavigationRequest) {
      titleRequests.set(request, entry);
      nativeTitleBindings.push(request.headerValue("range").then(range => { entry.range = range; }).catch(() => {}));
      nativeTitleBindings.push(page.locator('audio[data-v100-title-voice="true"]').evaluateAll((elements, expected) => {
        const audio = elements.find(element => element instanceof HTMLAudioElement && element.preload === "auto" && element.src === expected);
        return {
          nativeTitlePreload: Boolean(audio),
          readyState: audio?.readyState,
          titleTimeline: [...window.__PWA_TITLE_TIMELINE__],
        };
      }, request.url()).then(observation => Object.assign(entry, observation)).catch(() => {}));
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      const entry = { phase: diagnosticPhase, message: message.text() };
      (teardown ? diagnostics.teardown : diagnostics.consoleErrors).push(entry);
    }
  });
  page.on("pageerror", (error) => {
    const entry = { phase: diagnosticPhase, error: String(error) };
    (teardown ? diagnostics.teardown : diagnostics.pageErrors).push(entry);
  });
  page.on("response", (response) => {
    const title = titleRequests.get(response.request());
    if (title) {
      title.responseStatus = response.status();
      title.fromServiceWorker = response.fromServiceWorker();
      nativeTitleBindings.push(response.headerValue("content-range").then(range => { title.contentRange = range; }).catch(() => {}));
    }
    if (response.status() >= 400 && response.status() !== 503) {
      const entry = { phase: diagnosticPhase, url: response.url(), status: response.status() };
      (teardown ? diagnostics.teardown : diagnostics.httpErrors).push(entry);
    }
  });
  page.on("requestfailed", (request) => {
    const title = titleRequests.get(request);
    if (title) title.failure = request.failure()?.errorText;
    const entry = {
      phase: diagnosticPhase,
      url: request.url(),
      error: request.failure()?.errorText ?? "unknown",
      at: Date.now(),
    };
    (teardown ? diagnostics.teardown : diagnostics.requestFailures).push(entry);
  });
}

async function openPersistent(userDataDir) {
  const context = await browserType.launchPersistentContext(userDataDir, {
    headless: true,
    ...(browserName === "chromium" ? { args: ["--mute-audio"], ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) } : {}),
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 3,
    hasTouch: true,
    ...(browserName === "webkit" ? { isMobile: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_7_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.7 Mobile/15E148 Safari/604.1" } : {}),
  });
  await context.addInitScript(() => {
    if (typeof AudioNode !== "undefined") {
      const connect = AudioNode.prototype.connect, muters = new WeakMap();
      AudioNode.prototype.connect = function(target, ...args) {
        if (target === this.context.destination) {
          let quiet = muters.get(this.context);
          if (!quiet) { quiet = this.context.createGain(); quiet.gain.value = 0; connect.call(quiet, this.context.destination); muters.set(this.context, quiet); }
          return connect.call(this, quiet, ...args);
        }
        return connect.call(this, target, ...args);
      };
    }
    const titleTimeline = [];
    window.__PWA_TITLE_TIMELINE__ = titleTimeline;
    const recordTitle = event => {
      if (titleTimeline.length < 12) titleTimeline.push({ event, at: Date.now() });
    };
    document.addEventListener("pointerdown", event => {
      if (event.target instanceof Element && event.target.closest(".v100-start-screen")) recordTitle("pointerdown");
    }, true);
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      if (this.matches('audio[data-v100-title-voice="true"]')) recordTitle("play");
      this.muted = true;
      return play.call(this);
    };
  });
  await context.addInitScript(({ key, raw, commitKey, legacyKeys }) => {
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, raw);
    window.__PWA_PARTIAL_LEGACY_WRITES__ = [];
    for (const method of ["setItem", "removeItem", "clear"]) {
      const native = Storage.prototype[method];
      Storage.prototype[method] = function (...args) {
        if (this === localStorage && (method === "clear" || legacyKeys.includes(String(args[0])))) {
          window.__PWA_PARTIAL_LEGACY_WRITES__.push({ store: "local", method, key: args[0] ?? null });
        }
        return native.apply(this, args);
      };
    }
    for (const method of ["put", "add", "delete", "clear"]) {
      const native = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (...args) {
        if (this.transaction.db.name === "nishijin-campaign-backup") {
          window.__PWA_PARTIAL_LEGACY_WRITES__.push({ store: "indexed", method });
        }
        return native.apply(this, args);
      };
    }
    try {
      const prototype = window.ServiceWorker?.prototype;
      const original = prototype?.postMessage;
      if (typeof original === "function" && !original.__qaPwaCommitWrapper) {
        const wrapped = function qaPwaCommitMessage(message, ...args) {
          const result = original.call(this, message, ...args);
          if (message?.type === "pwa:commit-manifest") {
            const entries = JSON.parse(window.localStorage.getItem(commitKey) ?? "[]");
            entries.push({
              version: message.manifest?.version ?? null,
              releaseSha: message.manifest?.releaseSha ?? null,
              at: Date.now(),
            });
            window.localStorage.setItem(commitKey, JSON.stringify(entries));
          }
          return result;
        };
        Object.defineProperty(wrapped, "__qaPwaCommitWrapper", { value: true });
        prototype.postMessage = wrapped;
      }
    } catch {
      // Some engines expose a non-configurable worker prototype. The product
      // flow remains authoritative; this only adds commit-count evidence.
    }
  }, {
    key: saveKey,
    raw: saveFixture,
    commitKey: commitLogKey,
    legacyKeys: [saveKey, `${saveKey}::last-known-good`, `${saveKey}::pre-migration`],
  });
  const page = await context.newPage();
  attachDiagnostics(page);
  return { context, page };
}

async function workerState(page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const ask = (message) => new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(null), 5_000);
      channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
      registration.active?.postMessage(message, [channel.port2]);
    });
    return {
      scope: registration.scope,
      activeWorkerState: registration.active?.state ?? null,
      waiting: Boolean(registration.waiting),
      state: await ask({ type: "pwa:get-state" }),
    };
  });
}

function activeMatchesManifest(active, manifest, version = manifest.version) {
  return active?.version === version && active?.releaseSha === manifest.releaseSha;
}

async function waitForActiveGeneration(page, manifest, { version = manifest.version, timeoutMs = 180_000 } = {}) {
  const startedAt = Date.now();
  let observed = null;
  while (Date.now() - startedAt < timeoutMs) {
    observed = await workerState(page);
    if (activeMatchesManifest(observed?.state?.active, manifest, version)) return observed;
    await page.waitForTimeout(250);
  }
  return observed;
}

async function cacheState(page, manifest = candidateManifest) {
  return page.evaluate(async ({ expected, retainedPaths }) => {
    const cache = await caches.open("zombieee-assets-v1");
    const keys = await cache.keys();
    const hashes = new Set(keys.map((request) => new URL(request.url).pathname.split("/").pop()));
    return {
      assetEntries: keys.filter((request) => new URL(request.url).pathname.includes("/__pwa-asset__/")).length,
      logicalSatisfied: expected.filter((asset) => hashes.has(asset.hash)).length,
      retainedSatisfied: retainedPaths.filter((asset) => hashes.has(asset.hash)).length,
    };
  }, { expected: manifest.assets, retainedPaths: retainedCandidateAssets });
}

async function cacheHashes(page) {
  return page.evaluate(async () => {
    const cache = await caches.open("zombieee-assets-v1");
    return (await cache.keys()).map((request) => new URL(request.url).pathname.split("/").pop());
  });
}

async function currentSave(page) {
  return page.evaluate((key) => localStorage.getItem(key), saveKey);
}

async function v100State(page) {
  return page.evaluate(async ({ key, oldKey }) => {
    const raw = localStorage.getItem(key);
    const mirror = raw ? JSON.parse(raw) : null;
    const native = await new Promise((resolve, reject) => {
      const request = indexedDB.open(key);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("saves", "readonly");
        const get = transaction.objectStore("saves").get("current");
        let record = null;
        get.onsuccess = () => { record = get.result ?? null; };
        transaction.oncomplete = () => {
          db.close();
          resolve({ database: db.name, record });
        };
        transaction.onabort = () => reject(transaction.error);
      };
    });
    return {
      raw,
      mirror,
      native,
      oldRaw: localStorage.getItem(oldKey),
      legacyWrites: [...(window.__PWA_PARTIAL_LEGACY_WRITES__ ?? [])],
    };
  }, { key: v100SaveKey, oldKey: saveKey });
}

async function waitForV100Ready(page, { enterTitle = true } = {}) {
  await page.waitForFunction(() => (
    document.querySelector(".v100-shell")
    && document.documentElement.dataset.pwaSaveMutationPending === "false"
  ), null, { timeout: 60_000 });
  if (enterTitle && await page.locator('.v100-start-screen').isVisible()) await enterV100FromTitle(page, { timeout: 60_000 });
}

async function closeContext(label) {
  if (!context) return;
  diagnosticPhase = label;
  teardown = true;
  await context.close();
  context = null;
  teardown = false;
}

async function commitMessages(page) {
  return page.evaluate((key) => {
    try {
      const entries = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(entries) ? entries : [];
    } catch {
      return [];
    }
  }, commitLogKey);
}

async function commitCountFor(page, manifest) {
  const entries = await commitMessages(page);
  return entries.filter((entry) => (
    entry.version === manifest.version && entry.releaseSha === manifest.releaseSha
  )).length;
}

async function waitForAudioRequests(mode, count, timeoutMs = 120_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const matching = audioRequests.filter((request) => request.mode === mode);
    if (matching.length >= count) return matching;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return audioRequests.filter((request) => request.mode === mode);
}

let context = null;
let page = null;
// WebKit appends 197 characters for a disk-cache response. A 68-character
// Windows profile path reproduces a native write failure; keep it short.
const userDataDir = await createPartialPwaProfileDirectory(process.env.PWA_PARTIAL_UPDATE_PROFILE_DIR);

try {
  ({ context, page } = await openPersistent(userDataDir));
  diagnosticPhase = "old-install-entry";
  await page.goto(legacyQaUrl(baseUrl), { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "ダウンロードを開始" }).click();
  await page.getByRole("button", { name: "ゲームを始める" }).waitFor({ state: "visible", timeout: 300_000 });
  const oldWorker = await waitForActiveGeneration(page, oldManifest, { version: oldVersion, timeoutMs: 30_000 });
  const oldCache = await cacheState(page, oldManifest);
  const oldCommitCount = await commitCountFor(page, oldManifest);
  record("the same profile first owns a complete committed old generation", (
    activeMatchesManifest(oldWorker?.state?.active, oldManifest, oldVersion)
    && oldCache.logicalSatisfied === oldManifest.assets.length
    && oldCache.assetEntries === oldHashes.size
    && oldCommitCount === 1
  ), { oldActiveVersion: oldWorker?.state?.active?.version, cache: oldCache, oldCommitCount });

  const partial = await page.evaluate(async (retainedHashList) => {
    const retained = new Set(retainedHashList);
    const cache = await caches.open("zombieee-assets-v1");
    for (const request of await cache.keys()) {
      const hash = new URL(request.url).pathname.split("/").pop();
      if (!retained.has(hash)) await cache.delete(request);
    }
    const remaining = await cache.keys();
    return { retainedHashes: retained.size, cacheEntries: remaining.length };
  }, [...retainedHashes]);
  const partialCache = await cacheState(page, oldManifest);
  const partialWorker = await workerState(page);
  const oldSaveRaw = await currentSave(page);
  record("the incident fixture retains shared and old-only rollback hashes with the same raw save", (
    partial.retainedHashes === retainedHashes.size
    && partialCache.logicalSatisfied === retainedOldLogicalCount
    && activeMatchesManifest(partialWorker.state?.active, oldManifest, oldVersion)
    && sha256(oldSaveRaw ?? "") === saveFixtureHash
  ), {
    partial,
    partialCache,
    retainedSharedHashes: retainedSharedHashes.size,
    retainedOldOnlyHashes: oldOnlyHashes.size,
    retainedOldLogicalCount,
    activeVersion: partialWorker.state?.active?.version,
    saveHash: sha256(oldSaveRaw ?? ""),
  });

  const hashesBeforeCandidateEntry = new Set(await cacheHashes(page));
  await closeContext("close-old-partial-fixture");
  currentLabel = "candidate";
  setAudioMode("incident");

  ({ context, page } = await openPersistent(userDataDir));
  diagnosticPhase = "candidate-unqualified-incident-entry";
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const candidateManifestFromPage = await page.evaluate(async () => (
    await (await fetch(new URL("asset-manifest.json", location.href), { cache: "no-store" })).json()
  ));
  const candidateCacheBefore = await cacheState(page);
  const candidateHashesBeforeRepair = new Set(await cacheHashes(page));
  const candidatePendingDownloadableAssets = candidateDownloadableAssets.filter((asset) => (
    !candidateHashesBeforeRepair.has(asset.hash)
  ));
  const candidatePendingReleaseDeltaAssets = candidateReleaseDeltaAssets.filter((asset) => (
    !candidateHashesBeforeRepair.has(asset.hash)
  ));
  const candidatePendingReleaseDeltaTransportPaths = new Set(
    candidatePendingReleaseDeltaAssets.map(transportPathFor),
  );
  // The waiting worker may finish populating candidate-shell hashes after the
  // page's boot-time React snapshot was taken. Keep the progress assertion
  // candidate-aware without turning that scheduling race into a release-size
  // literal: the UI may start with the observed pending window, but it must
  // never exceed the candidate-derived download plan.
  const candidateEntryPendingDownloadableCount = candidatePendingDownloadableAssets.length;
  record(`the same profile sees ${RELEASE_VERSION} without uninstall, storage clear, or profile replacement`, (
    candidateManifestFromPage.version === candidateManifest.version
    && candidateManifestFromPage.releaseSha === candidateManifest.releaseSha
    && candidateCacheBefore.logicalSatisfied >= retainedCandidateLogicalCount
    && candidateCacheBefore.retainedSatisfied === retainedCandidateLogicalCount
    && (await currentSave(page)) === oldSaveRaw
  ), { candidateVersion: candidateManifestFromPage.version, userDataDir, cache: candidateCacheBefore });

  await waitForV100Ready(page);
  const gift = page.getByRole("dialog", { name: /^(?:新しい戦闘記録を開始しました|引き継ぎ特典を受け取った)$/u });
  await gift.waitFor({ state: "visible", timeout: 60_000 });
  const updateNotice = page.getByRole("button", { name: /^(?:更新をダウンロード|不足分だけ再取得)$/u });
  const updateControlsDuringGift = await updateNotice.evaluateAll((controls) => controls.map((control) => {
    const rect = control.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(centerX, centerY);
    const style = getComputedStyle(control);
    return {
      text: control.textContent?.trim() ?? "",
      disabled: control instanceof HTMLButtonElement ? control.disabled : null,
      visible: rect.width > 0
        && rect.height > 0
        && rect.bottom > 0
        && rect.right > 0
        && rect.top < innerHeight
        && rect.left < innerWidth
        && style.visibility !== "hidden"
        && style.display !== "none",
      hitTest: hit === control || control.contains(hit),
    };
  }));
  const updateDeferredDuringGift = updateControlsDuringGift.every((control) => (
    !control.visible || control.disabled || !control.hitTest
  ));
  const giftConfirmation = gift.getByRole("button", { name: "確認する", exact: true });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === "確認する");
    return button instanceof HTMLButtonElement && !button.disabled;
  }, null, { timeout: 60_000 });
  const beforeUpdateV100 = await v100State(page);
  const nativeBeforeUpdate = beforeUpdateV100.native?.record?.serialized
    ? JSON.parse(beforeUpdateV100.native.record.serialized)
    : null;
  const expectedInitialUnits = [...V100_INITIAL_UNIT_IDS].sort();
  record("the unqualified V1 incident entry claims one visible legacy gift without importing or writing legacy progression", (
    updateDeferredDuringGift
    && beforeUpdateV100.oldRaw === oldSaveRaw
    && beforeUpdateV100.mirror?.caps === V100_LEGACY_GIFT.amountCaps
    && beforeUpdateV100.mirror?.campaignStarted === false
    && beforeUpdateV100.mirror?.completedStageIds?.length === 0
    && beforeUpdateV100.mirror?.ownedUnitIds?.slice().sort().join("|") === expectedInitialUnits.join("|")
    && beforeUpdateV100.mirror?.settings?.bgmEnabled === fixtureBgmEnabled
    && beforeUpdateV100.mirror?.settings?.sfxEnabled === false
    && beforeUpdateV100.mirror?.settings?.bgmVolume === 0.42
    && beforeUpdateV100.mirror?.settings?.sfxVolume === 0.37
    && beforeUpdateV100.mirror?.settings?.graphicsQuality === "power-save"
    && beforeUpdateV100.mirror?.receipts?.filter((id) => id === V100_LEGACY_GIFT.entitlementReceipt).length === 1
    && beforeUpdateV100.mirror?.receipts?.filter((id) => id === V100_LEGACY_GIFT.popupReceipt).length === 1
    && beforeUpdateV100.mirror?.legacy?.popupAcknowledged === true
    && beforeUpdateV100.native?.database === v100SaveKey
    && JSON.stringify(nativeBeforeUpdate) === JSON.stringify(beforeUpdateV100.mirror)
    && beforeUpdateV100.legacyWrites.length === 0
  ), {
    updateDeferredDuringGift,
    updateControlsDuringGift,
    oldSavePreserved: beforeUpdateV100.oldRaw === oldSaveRaw,
    mirror: beforeUpdateV100.mirror,
    nativeDatabase: beforeUpdateV100.native?.database ?? null,
    legacyWrites: beforeUpdateV100.legacyWrites,
  });
  await giftConfirmation.click();
  await gift.waitFor({ state: "detached", timeout: 30_000 });
  await waitForV100Ready(page);

  const waiting = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    try { await registration.update(); } catch { /* state is evidence */ }
    const startedAt = Date.now();
    while (!registration.waiting && Date.now() - startedAt < 15_000) await new Promise((resolve) => setTimeout(resolve, 250));
    return Boolean(registration.waiting);
  });
  record(`${RELEASE_VERSION} has a real waiting worker before the partial update`, waiting === true, { waiting });

  const repairButton = page.getByRole("button", { name: "不足分だけ再取得" });
  await repairButton.waitFor({ state: "visible", timeout: 60_000 });
  record("the partial repair control is exposed only after the one-time gift is acknowledged", (
    await repairButton.isEnabled()
    && await gift.count() === 0
    && (await v100State(page)).raw === beforeUpdateV100.raw
  ));
  // Observe immediately before the real update action, after all entry waits.
  const candidateHashesAtRepairStart = new Set(await cacheHashes(page));
  const candidateProgressWindow = candidateDownloadProgressWindow(candidateDownloadableAssets, candidateHashesAtRepairStart);
  const candidateProgressTotalMin = candidateProgressWindow.minimum;
  const candidateProgressTotalMax = candidateProgressWindow.maximum;
  const incidentTransportStart = candidateTransportRequests.length;
  const incidentBrowserTransportStart = candidateBrowserTransportRequests.length;
  await page.evaluate(()=>{
    const trace=[];window.__PWA_PARTIAL_PROGRESS_TRACE__=trace;
    let last="";
    const observe=()=>{
      const text=[...document.querySelectorAll(".pwa-gate,.pwa-notice")].map(element=>element.textContent).join("\n");
      if(text!==last){last=text;trace.push({at:Date.now(),text});if(trace.length>200)trace.shift();}
    };
    new MutationObserver(observe).observe(document.body,{subtree:true,childList:true,characterData:true});observe();
  });
  await repairButton.click();
  // HTTP attempts count shared bundle transports; the UI counts logical slices
  // that exhausted all three attempts. Cache lookup scheduling can make that
  // group smaller than the three concurrent workers. The deterministic tests
  // in pwa-audio-bundle-retry.test.mjs reproduce both schedules. Below, verify
  // each displayed failure against its actual path, HTTP status and attempts.
  const failedSliceCounter = page.getByText(/^失敗 [1-3]件$/u);
  await failedSliceCounter.waitFor({
    state: "visible",
    timeout: Math.max(60_000, stallDurationMs + 30_000),
  });
  const incidentRequests = await waitForAudioRequests("incident", 4, 30_000);
  const incidentProgress = await page.locator(".pwa-progress-line").textContent();
  const incidentProgressMatch = /^(\d+) \/ (\d+)件/u.exec(incidentProgress ?? "");
  const incidentProgressCompleted = incidentProgressMatch ? Number(incidentProgressMatch[1]) : null;
  const incidentProgressTotal = incidentProgressMatch ? Number(incidentProgressMatch[2]) : null;
  const incidentCategory = await page.getByText("音声を取得中", { exact: true }).count();
  const failureCounter = await failedSliceCounter.count();
  const failedSliceCount = Number(/^失敗 (\d+)件$/u.exec(await failedSliceCounter.textContent() ?? "")?.[1]);
  const incidentChangedRequests = candidateTransportRequests
    .slice(incidentTransportStart)
    .filter(({ pathname }) => candidatePendingReleaseDeltaTransportPaths.has(pathname))
    .map(({ pathname }) => pathname);
  const incidentAssetRequests = candidateTransportRequests
    .slice(incidentTransportStart)
    .map(({ pathname }) => pathname);
  const incidentOwnership = partitionPwaUpdateTransportPaths(incidentAssetRequests, candidateDownloadTransportPaths, candidateBundledAudioSourcePaths);
  const incidentRepairRequests = incidentOwnership.repair;
  // A shared transport still needs one request when any of its logical slices
  // are absent at entry. Only a fully cached bundle is an unchanged refetch.
  const incidentBundles = inspectPwaRecoveryBundles(
    candidateBundleAssets, candidateHashesAtRepairStart, incidentAssetRequests, [], bundlePathname,
  );
  const incidentUnchangedStoredRefetches = incidentAssetRequests.filter((pathname) => (
    unchangedStoredDirectTransportPaths.has(pathname) || incidentBundles.fullyCachedPaths.has(pathname)
  ));
  const incidentRuntimeAudioSourceRequests = incidentOwnership.runtimeAudio;
  const incidentUnexpectedRequests = incidentOwnership.unexpected;
  const initialIncidentRequests = incidentRequests.filter((request) => request.index <= 4);
  const incidentRetryRequests = incidentRequests.filter((request) => request.index > 4);
  record("the incident requests only candidate repair assets, three failed bundle attempts and one held request, with failed logical slices visible", (
    partialCache.logicalSatisfied === retainedOldLogicalCount
    // The incident snapshot is taken while one bundle request is held. Newly
    // added art may still be queued; require a unique subset now, then the
    // complete exact delta after the recovered generation commits below.
    && incidentChangedRequests.every((pathname) => candidatePendingReleaseDeltaTransportPaths.has(pathname))
    && incidentRepairRequests.some((pathname) => pathname !== bundlePathname)
    && new Set(incidentRepairRequests.filter((pathname) => pathname !== bundlePathname)).size
      === incidentRepairRequests.filter((pathname) => pathname !== bundlePathname).length
    && incidentProgressCompleted !== null
    && matchesCandidateDownloadProgress(incidentProgressTotal, candidateProgressWindow)
    && incidentProgressCompleted >= candidatePendingReleaseDeltaTransportPaths.size
    && incidentProgressCompleted <= incidentProgressTotal
    && incidentCategory === 1
    && failureCounter === 1
    && failedSliceCount >= 1 && failedSliceCount <= 3
    // Preserve the strict initial concurrency contract. A causally separate
    // retry may already exist after the 30 second boundary, but it cannot
    // weaken or replace any member of the exact four-request incident group.
    && initialIncidentRequests.length === 4
    && initialIncidentRequests.slice(0, 3).every((request) => request.completed)
    && !initialIncidentRequests[3].completed
    && incidentRetryRequests.length <= 1
    && incidentRetryRequests.every((request) => isCausalPwaIncidentRetry(initialIncidentRequests[3], request))
    && incidentRuntimeAudioSourceRequests.every((pathname) => candidateBundledAudioSourcePaths.has(pathname))
    && incidentUnexpectedRequests.length === 0
    && incidentUnchangedStoredRefetches.length === 0
  ), {
    startingLogicalAssets: partialCache.logicalSatisfied,
    exactReleaseDelta: [...candidatePendingReleaseDeltaTransportPaths],
    expectedRepairTransports: [...candidateDownloadTransportPaths],
    incidentRepairRequests,
    incidentAssetRequests,
    incidentRuntimeAudioSourceRequests,
    incidentUnexpectedRequests,
    incidentUnchangedStoredRefetches,
    incidentBundleCoverage: incidentBundles.details,
    incidentChangedRequests,
    incidentProgress,
    incidentProgressCompleted,
    incidentProgressTotal,
    expectedReleaseDeltaCount: candidatePendingReleaseDeltaTransportPaths.size,
    expectedDownloadableCount: candidateProgressTotalMin,
    entryPendingDownloadableCount: candidateEntryPendingDownloadableCount,
    newlyCachedBeforeAction: candidatePendingDownloadableAssets.filter((asset) => candidateHashesAtRepairStart.has(asset.hash)).map(({path,hash}) => ({path,hash})),
    candidateProgressTotalMin,
    candidateProgressTotalMax,
    candidateDownloadableCount: candidateDownloadableAssets.length,
    incidentCategory,
    failureCounter,
    failedSliceCount,
    initialIncidentRequests: initialIncidentRequests.map(({ mode, index, completed }) => ({ mode, index, completed })),
    incidentRetryRequests: incidentRetryRequests.map(({ mode, index, completed }) => ({ mode, index, completed })),
    requests: incidentRequests.map(({ mode, index, completed }) => ({ mode, index, completed })),
  });

  await page.evaluate(() => {
    const captureCancel = (event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button?.textContent?.trim() !== "中断") return;
      window.__PWA_PARTIAL_CANCEL_FAILURE_LINE__ = [...document.querySelectorAll(".pwa-warning")]
        .map((item) => item.textContent).find((text) => /^失敗 \d+件$/u.test(text ?? "")) ?? null;
      document.removeEventListener("click", captureCancel, true);
    };
    document.addEventListener("click", captureCancel, true);
  });
  markPartialBundleCancelIntent(audioRequests, Date.now());
  await page.getByRole("button", { name: "中断" }).click();
  await page.getByRole("heading", { name: "ダウンロードを中断しました" }).waitFor({ state: "visible", timeout: 15_000 });
  await page.getByText("ダウンロードの詳細", { exact: true }).click();
  await page.locator(".pwa-failure-list li").first().waitFor({ state: "visible", timeout: 15_000 });
  const cancelledFailureCount = Number(/^失敗 (\d+)件$/u.exec(
    await page.evaluate(() => window.__PWA_PARTIAL_CANCEL_FAILURE_LINE__) ?? "",
  )?.[1]);
  const failedSliceDetails = await page.locator(".pwa-failure-list li").evaluateAll((items) => items.map((item) => ({
    path: item.querySelector("code")?.textContent,
    detail: item.querySelector("span")?.textContent,
  })));
  const failedSlicePaths = failedSliceDetails.map((item) => item.path);
  record("the visible failure count equals distinct pending audio slices that each exhausted three HTTP 503 attempts", (
    cancelledFailureCount >= failedSliceCount && cancelledFailureCount <= 3
    && failedSliceDetails.length === cancelledFailureCount
    && new Set(failedSlicePaths).size === cancelledFailureCount
    && failedSliceDetails.every((item) => /HTTP 503・3回試行$/u.test(item.detail ?? "")
      && candidatePendingDownloadableAssets.some((asset) => asset.path === item.path && asset.bundlePath))
  ), { firstVisibleFailureCount: failedSliceCount, cancelledFailureCount, failedSliceDetails });
  const cancelledCache = await cacheState(page);
  const hashesBeforeRecovery = new Set(await cacheHashes(page));
  const successfulBeforeRecoveryAssets = candidateManifest.assets.filter((asset) => hashesBeforeRecovery.has(asset.hash));
  const successfulBeforeRecoveryTransportPaths = new Set(successfulBeforeRecoveryAssets.map(transportPathFor));
  const cancelledWorker = await workerState(page);
  const cancelledV100 = await v100State(page);
  record("cancel preserves the old assets plus newly successful assets, old manifest, and save", (
    cancelledCache.logicalSatisfied >= retainedCandidateLogicalCount
    && activeMatchesManifest(cancelledWorker.state?.active, oldManifest, oldVersion)
    && (await currentSave(page)) === oldSaveRaw
    && cancelledV100.raw === beforeUpdateV100.raw
    && cancelledV100.oldRaw === oldSaveRaw
    && cancelledV100.legacyWrites.length === 0
  ), {
    startingLogicalAssets: partialCache.logicalSatisfied,
    retainedSharedHashes: retainedSharedHashes.size,
    retainedOldOnlyHashes: oldOnlyHashes.size,
    retainedCandidateLogicalCount,
    cancelledCache,
    activeVersion: cancelledWorker.state?.active?.version,
    v100SavePreserved: cancelledV100.raw === beforeUpdateV100.raw,
    legacyWrites: cancelledV100.legacyWrites,
  });

  await closeContext("close-cancelled-incident");
  // Keep entry-time HTML font preloads separate from the explicit updater
  // windows below; they share transport paths but are not update downloads.
  const incidentTransportEnd = candidateTransportRequests.length;
  const incidentBrowserTransportEnd = candidateBrowserTransportRequests.length;
  setAudioMode("recovery");
  ({ context, page } = await openPersistent(userDataDir));
  diagnosticPhase = "candidate-unqualified-recovery-entry";
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  // Compare the persisted cache before Continue can legitimately fetch the
  // uncached confirm/navigation sounds. The relaunch invariant remains exact;
  // UI input and its cache writes happen after this persistence observation.
  await waitForV100Ready(page, { enterTitle: false });
  const relaunchedBefore = await workerState(page);
  const relaunchedBeforeV100 = await v100State(page);
  const relaunchedHashes = new Set(await cacheHashes(page));
  const relaunchAddedHashes = [...relaunchedHashes].filter(hash => !hashesBeforeRecovery.has(hash));
  const relaunchMissingHashes = [...hashesBeforeRecovery].filter(hash => !relaunchedHashes.has(hash));
  record("close/relaunch retains the partial cache, old active manifest, and exact raw save", (
    activeMatchesManifest(relaunchedBefore.state?.active, oldManifest, oldVersion)
    && (await cacheState(page)).logicalSatisfied === cancelledCache.logicalSatisfied
    && relaunchAddedHashes.length === 0 && relaunchMissingHashes.length === 0
    && (await currentSave(page)) === oldSaveRaw
    && relaunchedBeforeV100.raw === beforeUpdateV100.raw
    && relaunchedBeforeV100.legacyWrites.length === 0
    && await page.getByRole("dialog", { name: /^(?:新しい戦闘記録を開始しました|引き継ぎ特典を受け取った)$/u }).count() === 0
  ), {
    activeVersion: relaunchedBefore.state?.active?.version,
    cache: await cacheState(page),
    relaunchAddedHashes,
    relaunchMissingHashes,
    v100SavePreserved: relaunchedBeforeV100.raw === beforeUpdateV100.raw,
    legacyWrites: relaunchedBeforeV100.legacyWrites,
  });

  if (await page.locator('.v100-start-screen').isVisible()) await enterV100FromTitle(page, { timeout: 60_000 });

  const recoveryTransportStart = candidateTransportRequests.length;
  const recoveryBrowserTransportStart = candidateBrowserTransportRequests.length;
  await page.getByRole("button", { name: "不足分だけ再取得" }).click();
  const recoveryRequests = await waitForAudioRequests("recovery", 2, 90_000);
  record("a real no-progress interval over 30 seconds aborts one shared bundle transport and starts one retry", (
    recoveryRequests.length >= 2
    && recoveryRequests[0].aborted
    && recoveryRequests[0].durationMs >= 30_000
  ), { first: recoveryRequests[0] });

  const pause = page.getByRole("button", { name: "一時停止" });
  await pause.waitFor({ state: "visible", timeout: 15_000 });
  await pause.click();
  await page.getByRole("button", { name: "再開" }).waitFor({ state: "visible", timeout: 5_000 });
  const requestCountWhilePaused = audioRequests.filter((request) => request.mode === "recovery").length;
  await page.waitForTimeout(750);
  await page.getByRole("button", { name: "再開" }).click();
  record("pause/resume changes session state without multiplying the shared bundle request", (
    requestCountWhilePaused === 2
    && audioRequests.filter((request) => request.mode === "recovery").length === 2
  ), { requestCountWhilePaused });

  const updatedWorker = await waitForActiveGeneration(page, candidateManifest, { timeoutMs: 180_000 });
  const startUpdatedGame = page.getByRole("button", { name: "ゲームを始める", exact: true });
  await startUpdatedGame.waitFor({ state: "visible", timeout: 120_000 });
  await startUpdatedGame.click();
  await waitForV100Ready(page);
  const finalCache = await cacheState(page);
  const finalCacheHashes = new Set(await cacheHashes(page));
  const finalSaveRaw = await currentSave(page);
  const finalV100 = await v100State(page);
  const completedRecoveryRequests = audioRequests.filter((request) => request.mode === "recovery");
  const slow = completedRecoveryRequests[1];
  record("the actual audio-v1.bin retry progresses for over 30 seconds and completes as one shared request", (
    completedRecoveryRequests.length === 2
    && slow?.completed
    && slow.durationMs > 30_000
    && slow.progress.length >= 30
    && slow.progress.every((entry, index, entries) => index === 0 || entry.bytes > entries[index - 1].bytes)
  ), { requestCount: completedRecoveryRequests.length, slowDurationMs: slow?.durationMs, progressEvents: slow?.progress.length });
  record(`partial recovery reaches the candidate manifest, failed 0, commits ${RELEASE_VERSION}, and preserves raw save bytes`, (
    finalCache.logicalSatisfied === candidateManifest.assets.length
    && finalCache.assetEntries === new Set([...candidateHashes, ...oldOnlyHashes]).size
    && [...oldOnlyHashes].every((hash) => finalCacheHashes.has(hash))
    && activeMatchesManifest(updatedWorker?.state?.active, candidateManifest)
    && updatedWorker.activeWorkerState === "activated"
    && finalSaveRaw === oldSaveRaw
    && finalV100.raw === beforeUpdateV100.raw
    && finalV100.oldRaw === oldSaveRaw
    && finalV100.legacyWrites.length === 0
    && (await commitCountFor(page, candidateManifest)) === 1
  ), {
    finalCache,
    activeVersion: updatedWorker?.state?.active?.version,
    savePreserved: finalSaveRaw === oldSaveRaw,
    v100SavePreserved: finalV100.raw === beforeUpdateV100.raw,
    legacyWrites: finalV100.legacyWrites,
    candidateCommitCount: await commitCountFor(page, candidateManifest),
  });

  const recoveryTransportEnd = candidateTransportRequests.length;
  const recoveryAssetRequests = candidateTransportRequests
    .slice(recoveryTransportStart)
    .map((request) => request.pathname);
  const recoveryOwnership = partitionPwaUpdateTransportPaths(recoveryAssetRequests, candidateDownloadTransportPaths, candidateBundledAudioSourcePaths);
  const completeUpdateTransportRequests = [
    ...candidateTransportRequests.slice(incidentTransportStart, incidentTransportEnd),
    ...candidateTransportRequests.slice(recoveryTransportStart),
  ];
  const candidateEntryTransportRequests = [
    ...candidateTransportRequests.slice(0, incidentTransportStart),
    ...candidateTransportRequests.slice(incidentTransportEnd, recoveryTransportStart),
  ];
  const candidateEntryBrowserTransportRequests = [
    ...candidateBrowserTransportRequests.slice(0, incidentBrowserTransportStart),
    ...candidateBrowserTransportRequests.slice(incidentBrowserTransportEnd, recoveryBrowserTransportStart),
  ];
  const candidateEntryChangedRequests = candidateEntryTransportRequests
    .filter(({ pathname }) => candidatePendingReleaseDeltaTransportPaths.has(pathname));
  const candidateWoff2TransportPaths = new Set(candidateManifest.assets
    .filter((asset) => /\.woff2$/i.test(asset.path))
    .map(transportPathFor));
  const titleVoiceAsset = candidateManifest.assets.find(asset => asset.path === V100_TITLE_VOICE.src);
  const titleVoiceBound = titleVoiceAsset?.category === "audio" && titleVoiceAsset?.criticality === "optional"
    && titleVoiceAsset?.bytes === V100_TITLE_VOICE.bytes && titleVoiceAsset?.hash === `sha256-${V100_TITLE_VOICE.sha256}`;
  const titleVoiceTransportPath = titleVoiceBound ? transportPathFor(titleVoiceAsset) : null;
  await Promise.all(nativeTitleBindings);
  const candidateEntryPhaseNames = new Set([
    "candidate-unqualified-incident-entry",
    "candidate-unqualified-recovery-entry",
  ]);
  const countRequestsByPathAndPhase = (requests) => {
    const counts = new Map();
    for (const request of requests) {
      const key = JSON.stringify([request.pathname, request.diagnosticPhase]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const candidateEntryBrowserFontRequests = candidateEntryBrowserTransportRequests
    .filter((request) => candidateEntryPhaseNames.has(request.diagnosticPhase)
      && candidatePendingReleaseDeltaTransportPaths.has(request.pathname)
      && request.resourceType === "font");
  // Keep every request to this title path in the entry windows. Unbound,
  // duplicated or unexpected requests must reach validation and fail there.
  const candidateEntryBrowserTitleRequests = candidateEntryBrowserTransportRequests
    .filter(request => request.pathname === titleVoiceTransportPath);
  // Classify by the actual pre-navigation cache, including unchanged objects
  // removed by this partial-cache fixture. The post-entry planner snapshot
  // can already include a voice that native preload fetched and verified.
  const candidateEntryChangedTitleRequests = candidateEntryBrowserTitleRequests
    .filter(request => candidatePendingReleaseDeltaTransportPaths.has(request.pathname));
  const candidateEntryTitleServerRequests = candidateEntryTransportRequests.filter(request => request.pathname === titleVoiceTransportPath);
  const candidateEntryNativeTitle = verifyEntryNativePreload({
    browserRequests: candidateEntryBrowserTitleRequests,
    serverRequests: candidateEntryTitleServerRequests,
    hash: titleVoiceAsset?.hash,
    cacheByPhase: {
      'candidate-unqualified-incident-entry': hashesBeforeCandidateEntry,
      'candidate-unqualified-recovery-entry': hashesBeforeRecovery,
    },
  });
  const candidateEntryServerCounts = countRequestsByPathAndPhase(candidateEntryChangedRequests);
  const candidateEntryBrowserCounts = countRequestsByPathAndPhase([...candidateEntryBrowserFontRequests, ...candidateEntryChangedTitleRequests]);
  const candidateEntryCountKeys = new Set([
    ...candidateEntryServerCounts.keys(),
    ...candidateEntryBrowserCounts.keys(),
  ]);
  const candidateEntryChangedRequestBreakdown = [...candidateEntryCountKeys].map((key) => {
    const [pathname, phase] = JSON.parse(key);
    return {
      pathname,
      diagnosticPhase: phase,
      serverCount: candidateEntryServerCounts.get(key) ?? 0,
      browserPreloadCount: candidateEntryBrowserCounts.get(key) ?? 0,
    };
  });
  const allCandidateChangedRequestCount = candidateTransportRequests
    .filter(({ pathname }) => candidatePendingReleaseDeltaTransportPaths.has(pathname)).length;
  Object.assign(transportOwnershipDiagnostics, {
    measurementStatus: "captured",
    candidateTransportWindows: {
      candidateInitialEntry: { start: 0, end: incidentTransportStart },
      incidentUpdate: { start: incidentTransportStart, end: incidentTransportEnd },
      candidateRecoveryEntry: { start: incidentTransportEnd, end: recoveryTransportStart },
      recoveryUpdate: { start: recoveryTransportStart, end: recoveryTransportEnd },
      fullRun: { start: 0, end: null },
    },
    completeUpdateTransportRequests,
    candidateEntryChangedRequests,
    candidateEntryChangedRequestBreakdown,
    allCandidateChangedRequestCount,
  });
  record("candidate entry transports are manifest font or exact native title voice preloads, not extra update downloads", (
    candidateEntryChangedRequests.every((request) => (candidateWoff2TransportPaths.has(request.pathname)
      || (request.pathname === titleVoiceTransportPath && request.method === "GET" && request.secFetchMode === "no-cors"))
      && candidateEntryPhaseNames.has(request.diagnosticPhase))
    && candidateEntryBrowserFontRequests.every((request) => candidateWoff2TransportPaths.has(request.pathname))
    && candidateEntryChangedRequestBreakdown.every((entry) => entry.serverCount <= 1
      && entry.serverCount === entry.browserPreloadCount)
    && titleVoiceBound && candidateEntryNativeTitle.valid
  ), {
    candidateEntryChangedRequests,
    candidateEntryChangedRequestBreakdown,
    candidateEntryBrowserFontRequests,
    candidateEntryBrowserTitleRequests,
    candidateEntryTitleServerRequests,
    candidateEntryNativeTitle,
    titleVoiceBound,
    candidateWoff2TransportPaths: [...candidateWoff2TransportPaths],
  });
  const completeChangedRequests = completeUpdateTransportRequests
    .filter(({ pathname }) => candidatePendingReleaseDeltaTransportPaths.has(pathname))
    .map(({ pathname }) => pathname);
  const completeChangedRequestBreakdown = [...candidatePendingReleaseDeltaTransportPaths].map((pathname) => {
    const requests = completeUpdateTransportRequests.filter((request) => request.pathname === pathname);
    const countBy = (key) => Object.fromEntries([...new Set(requests.map((request) => request[key] ?? "(none)"))]
      .map((value) => [value, requests.filter((request) => (request[key] ?? "(none)") === value).length]));
    const phaseDestinationCounts = Object.fromEntries([...new Set(requests.map((request) => `${request.diagnosticPhase ?? "(none)"} / ${request.secFetchDest ?? "(none)"}`))]
      .map((value) => [value, requests.filter((request) => `${request.diagnosticPhase ?? "(none)"} / ${request.secFetchDest ?? "(none)"}` === value).length]));
    return {
      pathname,
      count: requests.length,
      phases: countBy("diagnosticPhase"),
      destinations: countBy("secFetchDest"),
      phaseDestinations: phaseDestinationCounts,
    };
  });
  Object.assign(transportOwnershipDiagnostics, {
    completeChangedRequests,
    completeChangedRequestBreakdown,
  });
  const bundleRecovery = inspectPwaRecoveryBundles(
    candidateBundleAssets, relaunchedHashes, incidentAssetRequests, recoveryAssetRequests, bundlePathname,
  );
  const completeChangedCoverage = inspectPwaContentTransportCoverage(completeChangedRequests,
    candidatePendingReleaseDeltaAssets.map(asset => ({
      pathname: transportPathFor(asset),
      contentKey: asset.bundlePath ? `bundle:${transportPathFor(asset)}` : `hash:${asset.hash}`,
    })), { repeatablePaths: bundleRecovery.repeatablePaths });
  const successfulRefetches = recoveryAssetRequests.filter((pathname) => (
    successfulBeforeRecoveryTransportPaths.has(pathname) && !bundleRecovery.pendingPaths.has(pathname)
  ));
  const unchangedHashRefetches = recoveryAssetRequests.filter((pathname) => (
    pathname !== bundlePathname && unchangedStoredDirectTransportPaths.has(pathname)
  ));
  record("recovery fetches only pending content and each required bundle at most once per attempt", (
    recoveryOwnership.unexpected.length === 0
    && completeChangedCoverage.ok
    && bundleRecovery.invalid.length === 0
    && successfulRefetches.length === 0
    && unchangedHashRefetches.length === 0
    && recoveryAssetRequests.filter((pathname) => pathname === bundlePathname).length === 2
  ), {
    successfulBeforeRecoveryHashes: hashesBeforeRecovery.size,
    successfulBeforeRecoveryLogicalAssets: successfulBeforeRecoveryAssets.length,
    recoveryAssetRequests,
    recoveryRepairTransportRequests: recoveryOwnership.repair,
    recoveryRuntimeAudioSourceRequests: recoveryOwnership.runtimeAudio,
    recoveryUnexpectedRequests: recoveryOwnership.unexpected,
    completeUpdateTransportRequests,
    downloadTargetTransportPaths: [...candidateDownloadTransportPaths],
    completeChangedRequests,
    completeChangedRequestBreakdown,
    completeChangedRequestCount: completeChangedRequests.length,
    allCandidateChangedRequestCount,
    candidateEntryChangedRequests,
    candidateEntryChangedRequestBreakdown,
    expectedReleaseDeltaCount: candidatePendingReleaseDeltaTransportPaths.size,
    completeChangedCoverage,
    bundlesAtRecovery: bundleRecovery.details,
    invalidBundleRecovery: bundleRecovery.invalid,
    successfulRefetches,
    unchangedHashRefetches,
  });

  await closeContext("close-candidate-committed");
  ({ context, page } = await openPersistent(userDataDir));
  diagnosticPhase = "candidate-unqualified-committed-relaunch";
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await waitForV100Ready(page);
  await page.locator(".v100-shell").waitFor({ state: "visible", timeout: 60_000 });
  const committedRelaunch = await workerState(page);
  const committedRelaunchV100 = await v100State(page);
  record(`relaunch keeps the committed ${RELEASE_VERSION} generation and save`, (
    activeMatchesManifest(committedRelaunch.state?.active, candidateManifest)
    && (await currentSave(page)) === oldSaveRaw
    && committedRelaunchV100.raw === beforeUpdateV100.raw
    && committedRelaunchV100.oldRaw === oldSaveRaw
    && committedRelaunchV100.legacyWrites.length === 0
    && await page.getByRole("dialog", { name: /^(?:新しい戦闘記録を開始しました|引き継ぎ特典を受け取った)$/u }).count() === 0
  ), {
    activeVersion: committedRelaunch.state?.active?.version,
    v100SavePreserved: committedRelaunchV100.raw === beforeUpdateV100.raw,
    legacyWrites: committedRelaunchV100.legacyWrites,
  });

  {
    diagnosticPhase = "candidate-offline-relaunch";
    const offline=await disconnectPwaOrigin(server);
    const offlineNavigation=await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitForV100Ready(page);
    await page.locator(".v100-shell").waitFor({ state: "visible", timeout: 60_000 });
    const offlineV100 = await v100State(page);
    record("offline relaunch uses the committed generation without changing the save", (
      offlineNavigation.fromServiceWorker()
      && activeMatchesManifest((await workerState(page)).state?.active, candidateManifest)
      && (await currentSave(page)) === oldSaveRaw
      && offlineV100.raw === beforeUpdateV100.raw
      && offlineV100.oldRaw === oldSaveRaw
      && offlineV100.legacyWrites.length === 0
    ), {
      offlineNetwork:offline.evidence,
      documentFromServiceWorker:offlineNavigation.fromServiceWorker(),
      v100SavePreserved: offlineV100.raw === beforeUpdateV100.raw,
      legacyWrites: offlineV100.legacyWrites,
    });
    if (browserName === "webkit") {
      // This is the same persistent installed profile, with its real origin
      // disconnected. Keep the remote fixture's speaker mute; record the
      // actual pre-speaker stream without changing the application graph.
      await page.waitForFunction(() => {
        const owner = window.__V100_EVENT_AUDIO_QA__?.getDiagnostics();
        return owner?.contextState === "running" && owner.output?.mode === "media-stream"
          && !owner.output.paused && owner.activeSceneVoices > 0;
      }, null, { timeout: 20000 });
      const sample = await page.evaluate(async () => {
        const owner = window.__V100_EVENT_AUDIO_QA__.getDiagnostics();
        const sinks = [...document.querySelectorAll("audio[data-game-audio-output]")]
          .filter(audio => audio.srcObject?.id === owner.output.streamId && !audio.paused);
        if (sinks.length !== 1 || owner.duplicateLoopInstanceKeys.length) throw new Error("Invalid offline output owner");
        const sink = sinks[0], mimeType = "audio/mp4", chunks = [];
        if (!MediaRecorder.isTypeSupported(mimeType)) throw new Error("Native audio encoding unavailable");
        const recorder = new MediaRecorder(sink.srcObject, { mimeType });
        const stopped = new Promise((resolve, reject) => {
          recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
          recorder.onerror = reject; recorder.onstop = resolve;
        });
        recorder.start(); await new Promise(resolve => setTimeout(resolve, 2500)); recorder.stop(); await stopped;
        const bytes = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
        const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes.slice(0));
        let sum = 0, peak = 0, count = 0;
        for (let channel = 0; channel < buffer.numberOfChannels; channel++) for (const value of buffer.getChannelData(channel)) {
          sum += value * value; peak = Math.max(peak, Math.abs(value)); count++;
        }
        return { bytes: Array.from(new Uint8Array(bytes)), duration: buffer.duration, rms: Math.sqrt(sum / count), peak,
          streamId: owner.output.streamId, outputsForOwner: sinks.length, nativePaused: sink.paused, nativeMuted: sink.muted,
          contextState: owner.contextState, activeSceneVoices: owner.activeSceneVoices,
          settings: owner.settings, effectiveBusGains: owner.effectiveBusGains,
          scope: "Cached installed iPhone-UA native WebKit stream encoding; remote speaker muted, not iOS Control Center capture" };
      });
      const { bytes, ...signal } = sample;
      const file = "offline-native-output.m4a";
      await mkdir(evidenceDir, { recursive: true });
      await writeFile(path.join(evidenceDir, file), Buffer.from(bytes), { flag: "wx" });
      record("offline installed iPhone output encodes the cached scene mix without duplicate owners", (
        bytes.length > 1000 && signal.duration >= 1.8 && signal.duration <= 3.5 && signal.rms > .0001 && signal.peak > .001
        && signal.outputsForOwner === 1 && signal.nativePaused === false && signal.contextState === "running"
        && signal.settings.bgmEnabled === true && signal.settings.sfxEnabled === false
        && signal.effectiveBusGains.bgm > 0
      ), { file, encodedBytes: bytes.length, ...signal });
    }
    await offline.reconnect();
  }

  const rollback = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(null), 10_000);
      channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
      registration.active?.postMessage({ type: "pwa:rollback" }, [channel.port2]);
    });
  });
  diagnosticPhase = "manifest-rollback-reload";
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1_000);
  const rollbackV100 = await v100State(page);
  const commitOnlyButton = page.getByRole("button", { name: "保存済みデータを反映", exact: true });
  await commitOnlyButton.waitFor({ state: "visible", timeout: 60_000 });
  record("rollback restores the old generation without changing the save", (
    rollback?.type === "pwa:rolled-back"
    && activeMatchesManifest((await workerState(page)).state?.active, oldManifest, oldVersion)
    && (await currentSave(page)) === oldSaveRaw
    && rollbackV100.raw === beforeUpdateV100.raw
    && rollbackV100.oldRaw === oldSaveRaw
    && rollbackV100.legacyWrites.length === 0
  ), {
    rollback,
    v100SavePreserved: rollbackV100.raw === beforeUpdateV100.raw,
    legacyWrites: rollbackV100.legacyWrites,
  });
} catch (error) {
  await mkdir(evidenceDir,{recursive:true});
  const pageAtFailure=await page?.evaluate(()=>({text:document.body.innerText,rootFacts:{...document.documentElement.dataset},progressTrace:window.__PWA_PARTIAL_PROGRESS_TRACE__??[]})).catch(captureError=>({captureError:String(captureError)}));
  await page?.screenshot({path:path.join(evidenceDir,`${browserName}-failure.png`)}).catch(()=>{});
  record("partial-failed update flow completes without an unhandled harness error", false, {
    error: String(error?.stack ?? error),
    pageAtFailure,
  });
} finally {
  if (context) await closeContext("final-context-close").catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  const unexpectedRequestFailures = diagnostics.requestFailures.filter((failure) => (
    !failure.error.includes("ERR_ABORTED")
    && !failure.error.includes("NS_BINDING_ABORTED")
    && !failure.error.includes("Load request cancelled")
    && !failure.error.includes("ERR_INTERNET_DISCONNECTED")
    && !isExpectedPartialBundleAbort(failure, audioRequests, new URL(bundlePathname, baseUrl).href)
  ));
  const expectedInjectedConsoleErrors = diagnostics.consoleErrors.filter((entry) => (
    entry.message === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"
  ));
  const unexpectedConsoleErrors = diagnostics.consoleErrors.filter((entry) => (
    entry.message !== "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"
  ));
  record("browser diagnostics contain no console/page/unexpected HTTP/request failure", (
    expectedInjectedConsoleErrors.length === 3
    && unexpectedConsoleErrors.length === 0
    && diagnostics.pageErrors.length === 0
    && diagnostics.httpErrors.length === 0
    && unexpectedRequestFailures.length === 0
  ), { ...diagnostics, expectedInjectedConsoleErrors: expectedInjectedConsoleErrors.length, consoleErrors: unexpectedConsoleErrors, requestFailures: unexpectedRequestFailures });
  record("context teardown has no late diagnostics", diagnostics.teardown.length === 0, {
    teardown: diagnostics.teardown,
  });
  await mkdir(evidenceDir, { recursive: true });
  const sourceFiles = [
    "scripts/pwa-partial-failed-update-browser-smoke.mjs",
    "scripts/pwa-partial-progress-window.mjs",
    "scripts/pwa-browser-runtime.mjs",
    "scripts/pwa-native-runtime/package-lock.json",
    "scripts/pwa-offline-origin.mjs",
    "scripts/pwa-expected-abort.mjs",
    "app/PwaGate.tsx",
    "app/GameEntry.tsx",
    "app/v100Save.js",
    "app/v100CampaignStorage.js",
  ];
  const sources = [];
  for (const file of sourceFiles) {
    sources.push({ file, sha256: sha256(await readFile(new URL(`../${file}`, import.meta.url))) });
  }
  transportOwnershipDiagnostics.candidateTransportWindows.fullRun.end = candidateTransportRequests.length;
  await writeFile(path.join(evidenceDir, `pwa-partial-failed-update-${browserName}.json`), `${JSON.stringify({
    browser: browserName,
    baseUrl,
    oldRoot,
    candidateRoot,
    oldManifest: { version: oldManifest.version, releaseSha: oldManifest.releaseSha, assets: oldManifest.assets.length },
    candidateManifest: { version: candidateManifest.version, releaseSha: candidateManifest.releaseSha, assets: candidateManifest.assets.length },
    persistentProfile: userDataDir,
    saveFixtureSha256: saveFixtureHash,
    sources,
    build: await productionBuildIdentity(),
    fixture: {
      logicalSatisfied: retainedOldLogicalCount,
      retainedCandidateLogicalCount,
      retainedSharedHashes: retainedSharedHashes.size,
      retainedOldOnlyHashes: oldOnlyHashes.size,
      total: oldManifest.assets.length,
      candidateTotal: candidateManifest.assets.length,
      candidateDownloadTargets: candidateDownloadableAssets.length,
      unchangedStored: unchangedStoredAssets.length,
      unchangedMissing: unchangedMissingAssets.length,
      manifestChanged: manifestDelta.changed.length,
      manifestMissingNew: manifestDelta.missingNew.length,
      manifestRemoved: manifestDelta.removed.length,
      saveSha256: saveFixtureHash,
    },
    transport: {
      stallDurationMs,
      slowDurationMs,
      audioRequests,
      ...transportOwnershipDiagnostics,
      candidateTransportRequests,
      candidateBrowserTransportRequests,
    },
    results,
    failures,
  }, null, 2)}\n`, "utf8");
}

console.log(`\n${results.filter((result) => result.passed).length} / ${results.length} partial-failed PWA cases passed`);
for (const failure of failures) console.log(`[FAIL SUMMARY] ${failure.name} :: ${JSON.stringify(Object.fromEntries(Object.entries(failure).filter(([key])=>key!=='name').map(([key,value])=>[key,value&&typeof value==='object'?JSON.stringify(value).slice(0,2000):typeof value==='string'?value.slice(0,3000):value])))}`);
if (failures.length > 0) process.exitCode = 1;
