import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import {
  ASSET_LOAD_SESSION_DEADLINE_MS,
  OPTIONAL_ASSET_LOAD_DEADLINE_MS,
  runAssetLoadSession,
  selectRetryAssetJobs,
} from "../app/assetLoadSession.js";
import {
  IMAGE_LOAD_TIMEOUT_MS,
  REQUIRED_BATTLE_IMAGE_DECODE_ATTEMPTS,
  REQUIRED_BATTLE_IMAGE_DECODE_TIMEOUT_MS,
  battleImageRetryUrl,
} from "../app/boundedImageLoader.js";

const job = (path, run, category = "unit") => ({ path, category, run });
const decodeError = () => Object.assign(new Error("Image could not be decoded"), { name: "ImageDecodeError" });

test("manual retry finishes while the browser still holds the first request open", async () => {
  const page = "https://example.test/Zombieee/";
  const path = "/Zombieee/art/stalled.png";
  const requests = [];
  const stalled = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const jobs = [path, "/Zombieee/art/ready.png"].map((src) => job(src, async (_signal, renew) => {
    const url = renew ? battleImageRetryUrl(src, page, "manual-2") : new URL(src, page).href;
    requests.push(url);
    if (url === new URL(path, page).href) await stalled.promise;
  }));
  const first = runAssetLoadSession({
    jobs, generation: 1, reason: "selection-change",
    onProgress: ({ completed, pendingPaths }) => {
      if (completed === 1) pending.resolve(pendingPaths);
    },
  });
  try {
    const paths = await pending.promise;
    assert.deepEqual(paths, [path]);
    const retry = runAssetLoadSession({
      jobs: selectRetryAssetJobs(jobs, paths),
      generation: 2,
      reason: "same-screen-retry",
    });
    // Check the request before awaiting the retry so a regression fails immediately.
    assert.deepEqual(requests, [
      new URL(path, page).href,
      new URL("/Zombieee/art/ready.png", page).href,
      battleImageRetryUrl(path, page, "manual-2"),
    ]);
    const result = await retry;
    assert.equal(result.status, "ready");
    assert.deepEqual(result.decodeRetryPaths, []);
  } finally {
    stalled.resolve();
    await first;
  }
});

test("only the asset session clears the readiness flag it owns", async () => {
  // selectStage used to clear assetsReady directly. The session effect keys on
  // activeOperationId and activeBattlefieldStageId, not on selectedStageId, so
  // choosing a stage that resolves to the same asset set started no session and
  // nothing set the flag back. The loadout then sat at assetReadiness "ready"
  // with every asset loaded, the deploy button disabled, and no retry control
  // rendered, because that state is neither an error nor retry-available.
  const source = await readFile(new URL("../app/AshfallGame.tsx", import.meta.url), "utf8");
  const start = source.indexOf("const selectStage = useCallback(");
  assert.ok(start > 0, "selectStage must exist");
  const body = source.slice(start, source.indexOf("const selectFormation = useCallback(", start));
  assert.doesNotMatch(
    body,
    /setAssetsReady\s*\(/,
    "selectStage must leave assetsReady to the asset session, or it can never be set back",
  );
});

test("the session budget outlasts the per-image timeout it supervises", () => {
  // These were 12s and 15s, so the session abandoned every job before a single
  // image was allowed to reach its own timeout. On the published origin the
  // eleven critical unit sheets are 14.1MB and took 28.5s at this concurrency,
  // which left the deploy button disabled on a healthy connection.
  assert.ok(
    ASSET_LOAD_SESSION_DEADLINE_MS > IMAGE_LOAD_TIMEOUT_MS,
    `session budget ${ASSET_LOAD_SESSION_DEADLINE_MS}ms must exceed the image timeout ${IMAGE_LOAD_TIMEOUT_MS}ms`,
  );
  assert.ok(
    ASSET_LOAD_SESSION_DEADLINE_MS > REQUIRED_BATTLE_IMAGE_DECODE_TIMEOUT_MS,
    "battle decode budget must remain inside the terminal asset-session deadline",
  );
  assert.equal(REQUIRED_BATTLE_IMAGE_DECODE_ATTEMPTS, 3);
  // Enough headroom for the measured public transfer, so a slow-but-working
  // network is not reported as a failure.
  assert.ok(ASSET_LOAD_SESSION_DEADLINE_MS >= 60_000);
  // Optional assets never gate play, but they still must not wait forever.
  assert.ok(OPTIONAL_ASSET_LOAD_DEADLINE_MS < ASSET_LOAD_SESSION_DEADLINE_MS);
  assert.ok(OPTIONAL_ASSET_LOAD_DEADLINE_MS >= 20_000);
});

test("asset sessions deduplicate paths and cap mobile load concurrency", async () => {
  let active = 0;
  let peak = 0;
  const release = [];
  const jobs = ["/a", "/b", "/a", "/c"].map((path) => job(path, async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => release.push(resolve));
    active -= 1;
  }));
  const running = runAssetLoadSession({ jobs, concurrency: 2, deadlineMs: 100 });
  while (release.length < 2) await Promise.resolve();
  assert.equal(peak, 2);
  release.splice(0).forEach((resolve) => resolve());
  while (release.length < 1) await Promise.resolve();
  release.splice(0).forEach((resolve) => resolve());
  const result = await running;
  assert.equal(result.status, "ready");
  assert.equal(result.total, 3);
  assert.equal(result.completed, 3);
});

test("an outer deadline forces every unresolved critical job to a timeout terminal", async () => {
  const controller = new AbortController();
  const result = await runAssetLoadSession({
    jobs: [
      job("/ready", async () => {}),
      job("/hang", () => new Promise(() => {}), "enemy"),
    ],
    generation: 4,
    reason: "selection-change",
    signal: controller.signal,
    abort: () => controller.abort(),
    deadlineMs: 10,
  });
  assert.equal(result.status, "error");
  assert.equal(result.deadlineReached, true);
  assert.equal(result.completed, 2);
  assert.deepEqual(result.failures, [
    { path: "/hang", category: "enemy", reason: "timeout" },
  ]);
  assert.equal(controller.signal.aborted, true);
});

test("retry selection contains only failed or pending paths", () => {
  const jobs = [
    job("/background", async () => {}, "background"),
    job("/unit", async () => {}, "unit"),
    job("/enemy", async () => {}, "enemy"),
  ];
  assert.deepEqual(
    selectRetryAssetJobs(jobs, new Set(["/unit", "/enemy"])).map(({ path }) => path),
    ["/unit", "/enemy"],
  );
});

test("a battle can recover only the images that failed decoding after the first pass", async () => {
  const calls = [];
  let attempts = 0;
  const result = await runAssetLoadSession({
    jobs: [
      job("/effects.webp", async (_signal, decodeRetry) => {
        calls.push(["effects", decodeRetry]);
        attempts += 1;
        if (attempts === 1) throw decodeError();
      }, "stage-object"),
      job("/background.webp", async (_signal, decodeRetry) => { calls.push(["background", decodeRetry]); }),
    ],
    concurrency: 1,
    retryDecodeOnce: true,
  });
  assert.deepEqual(calls, [["effects", false], ["background", false], ["effects", true]]);
  assert.equal(result.status, "ready");
  assert.equal(result.completed, 2);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.decodeRetryPaths, ["/effects.webp"]);
});

test("a renewed image request uses the same installed asset path", () => {
  const page = "https://example.test/Zombieee/";
  const src = "/Zombieee/art/unit.webp?variant=1";
  const firstRetry = new URL(battleImageRetryUrl(src, page, "17-1"));
  assert.equal(firstRetry.pathname, "/Zombieee/art/unit.webp");
  assert.equal(firstRetry.searchParams.get("variant"), "1");
  assert.equal(firstRetry.searchParams.get("battle-decode-retry"), "17-1");
  assert.notEqual(firstRetry.href, battleImageRetryUrl(src, page, "18-1"));
  const external = "https://assets.example.test/unit.webp";
  assert.equal(battleImageRetryUrl(external, page, "17-1"), external);
});

test("a persistent decode failure and a missing file still block battle readiness", async () => {
  let corruptAttempts = 0;
  let missingAttempts = 0;
  const result = await runAssetLoadSession({
    jobs: [
      job("/corrupt.webp", async () => { corruptAttempts += 1; throw decodeError(); }),
      job("/missing.webp", async () => {
        missingAttempts += 1;
        throw Object.assign(new Error("Not found"), { name: "ImageLoadError" });
      }),
    ],
    retryDecodeOnce: true,
  });
  assert.equal(corruptAttempts, 2);
  assert.equal(missingAttempts, 1);
  assert.equal(result.status, "error");
  assert.deepEqual(result.failures.map((failure) => failure.reason).sort(), ["decode", "http"]);
});

test("an automatic decode retry stays inside the original session deadline", async () => {
  const controller = new AbortController();
  let deadline;
  let timerStarts = 0;
  let attempts = 0;
  let markRetry;
  let markPause;
  const retryStarted = new Promise((resolve) => { markRetry = resolve; });
  const pauseStarted = new Promise((resolve) => { markPause = resolve; });
  const session = runAssetLoadSession({
    jobs: [job("/effects.webp", async () => {
      attempts += 1;
      if (attempts === 1) throw decodeError();
      markRetry();
      await new Promise(() => {});
    })],
    retryDecodeOnce: true,
    signal: controller.signal,
    abort: () => controller.abort(),
    setTimer: (callback, ms) => {
      timerStarts += 1;
      if (ms === ASSET_LOAD_SESSION_DEADLINE_MS) deadline = callback;
      else markPause({ callback, ms });
      return timerStarts;
    },
    clearTimer: () => {},
  });
  const pause = await pauseStarted;
  assert.equal(pause.ms, 1_000);
  assert.equal(attempts, 1);
  pause.callback();
  assert.equal(await Promise.race([retryStarted.then(() => true), session.then(() => false)]), true);
  deadline();
  const result = await session;
  assert.equal(timerStarts, 2);
  assert.equal(controller.signal.aborted, true);
  assert.equal(result.deadlineReached, true);
  assert.equal(result.status, "error");
  assert.deepEqual(result.failures, [{ path: "/effects.webp", category: "unit", reason: "timeout" }]);
});

test("a deadline during the decode pause cancels the retry while retaining the failure", async () => {
  let attempts = 0;
  let deadline;
  let markPause;
  const pauseStarted = new Promise((resolve) => { markPause = resolve; });
  const cleared = [];
  const session = runAssetLoadSession({
    jobs: [job("/effects.webp", async () => {
      attempts += 1;
      throw decodeError();
    })],
    retryDecodeOnce: true,
    setTimer: (callback, ms) => {
      if (ms === ASSET_LOAD_SESSION_DEADLINE_MS) deadline = callback;
      else markPause();
      return ms;
    },
    clearTimer: (timer) => { cleared.push(timer); },
  });
  await pauseStarted;
  deadline();
  const result = await session;
  assert.equal(attempts, 1);
  assert.equal(result.status, "error");
  assert.equal(result.deadlineReached, true);
  assert.deepEqual(result.decodeRetryPaths, []);
  assert.deepEqual(result.failures, [{ path: "/effects.webp", category: "unit", reason: "decode" }]);
  assert.deepEqual(cleared, [1_000]);
});

test("deduplicated shared paths notify every image consumer", async () => {
  let loadCount = 0;
  let cachedImage = null;
  const assigned = [];
  const sharedRun = (kind) => async () => {
    if (!cachedImage) {
      loadCount += 1;
      cachedImage = { src: "/shared-atlas.webp" };
    }
    assigned.push([kind, cachedImage]);
  };
  const result = await runAssetLoadSession({
    jobs: [
      { path: "/shared-atlas.webp", category: "enemy", run: sharedRun("walker") },
      { path: "/shared-atlas.webp", category: "enemy", run: sharedRun("runner") },
    ],
    generation: 1,
    reason: "shared-atlas",
  });
  assert.equal(result.status, "ready");
  assert.equal(result.total, 1);
  assert.equal(loadCount, 1);
  assert.deepEqual(assigned.map(([kind]) => kind), ["walker", "runner"]);
  assert.equal(assigned[0][1], assigned[1][1]);
});

test("campaign departure covers decoded assets until the current battle frame is painted", async () => {
  const source = await readFile(new URL("../app/AshfallGame.tsx", import.meta.url), "utf8");
  const expression = source.match(/const battleVisible = ([^;]+);/u)?.[1];
  assert.ok(expression);
  const visible = (overrides = {}) => vm.runInNewContext(expression, {
    screen: "battle", externalSessionActive: true, assetsReady: true, assetError: false,
    paintedGeneration: 2, assetReadiness: { generation: 2 }, ...overrides,
  });
  assert.equal(visible(), true);
  assert.equal(visible({ screen: "title" }), false);
  assert.equal(visible({ paintedGeneration: null }), false);
  assert.equal(visible({ paintedGeneration: 1 }), false);
  assert.equal(visible({ assetError: true }), false);
  assert.equal(visible({ assetsReady: false }), false);
  assert.equal(visible({ externalSessionActive: false, paintedGeneration: null }), true);
  assert.match(source, /externalSession && !battleVisible && <V100BattleDeparture/u);
  const loop = source.slice(source.indexOf("const loop = (now: number)"), source.indexOf("performanceCounters.renderFrames += 1"));
  assert.ok(loop.indexOf("drawWorld(") >= 0 && loop.indexOf("setPaintedGeneration(") > loop.indexOf("drawWorld("));
});

test("battle setup, painting and recovery request a complete opaque frame", async () => {
  const source = await readFile(new URL("../app/AshfallGame.tsx", import.meta.url), "utf8");
  const options = source.match(/const BATTLE_CANVAS_CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = ([^;]+);/u)?.[1];
  assert.ok(options);
  const settings = vm.runInNewContext(`(${options})`);
  assert.equal(settings.alpha, false);
  assert.equal(settings.desynchronized, false);
  for (const call of ["canvas.getContext", "canvas?.getContext", "surface?.getContext"]) {
    assert.ok(source.includes(`${call}("2d", BATTLE_CANVAS_CONTEXT_OPTIONS)`), call);
  }
});

test("a lost battle surface blocks simulation through foreground changes until restoration", async () => {
  const source = (await readFile(new URL("../app/AshfallGame.tsx", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const start = source.indexOf("let awaitingFirstPaint = externalSessionActive;");
  const setup = source.slice(start, source.indexOf("const loop = (now: number)", start))
    .replace("let frame: number | null", "let frame");
  const handlers = source.slice(source.indexOf("const suspendFrames = ()", start),
    source.indexOf("document.addEventListener", source.indexOf("const onPageShow = () => resumeFrames()", start)));
  assert.match(source, /addEventListener\("contextrestored", configureCanvas\)/u);
  assert.match(source, /removeEventListener\("contextrestored", configureCanvas\)/u);
  const cleanup = source.slice(source.indexOf("active = false;", source.indexOf("const suspendFrames = ()", start)),
    source.indexOf("v100ImageSampler.clear();", start));
  for (const initialLoss of [false, true]) {
    const surface = new EventTarget();
    surface.getContext = () => ({ isContextLost: () => initialLoss });
    const document = { visibilityState: "visible" };
    const paints = [];
    let scheduled = 0;
    const controls = vm.runInNewContext(`(() => {
      ${setup}
      const loop = () => {};
      ${handlers}
      requestFrame();
      return { onPageShow, close: () => { ${cleanup} } };
    })()`, {
      canvasRef: { current: surface }, BATTLE_CANVAS_CONTEXT_OPTIONS: {}, externalSessionActive: true,
      document, window: { matchMedia: () => ({ matches: false }) }, pageHiddenRef: { current: false },
      gameRef: { current: {} }, runtimePerformanceRef: { current: { rafRequests: 0, rafCancellations: 0 } },
      createRuntimeFrameSchedule: () => ({}), resetRuntimeFrameSchedule: () => ({}), performance,
      requestAnimationFrame: () => ++scheduled, cancelAnimationFrame: () => { scheduled -= 1; },
      setPaintedGeneration: (value) => paints.push(value),
    });
    assert.equal(scheduled, initialLoss ? 0 : 1);
    if (!initialLoss) surface.dispatchEvent(new Event("contextlost"));
    controls.onPageShow();
    assert.equal(scheduled, 0);
    assert.deepEqual(paints, [null]);
    document.visibilityState = "hidden";
    surface.dispatchEvent(new Event("contextrestored"));
    assert.equal(scheduled, 0);
    document.visibilityState = "visible";
    controls.onPageShow();
    controls.onPageShow();
    assert.equal(scheduled, 1);
    assert.deepEqual(paints, [null], "only the draw loop can uncover the battlefield");
    controls.close();
    surface.dispatchEvent(new Event("contextlost"));
    surface.dispatchEvent(new Event("contextrestored"));
    assert.equal(scheduled, 0);
    assert.deepEqual(paints, [null]);
  }
});
