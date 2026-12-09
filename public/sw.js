// Version 0.9.6 PWA service worker.
//
// Design notes for Issue #114 section 7:
//
// - Scope is whatever the registration says, so the same file works at `/`
//   during local development and at `/Zombieee/` on GitHub Pages. Nothing here
//   hard-codes an absolute site path.
// - Game assets live in ONE content-addressed cache keyed by their sha256.
//   Two releases that share an asset therefore share the stored bytes: an
//   unchanged asset is never re-downloaded, and publishing a new release never
//   overwrites the bytes an older release still needs. That is what makes a
//   rollback generation possible at all.
// - The app shell is cached per release generation, so a cached index.html is
//   only ever paired with the JS of the same generation.
// - skipWaiting is never called unconditionally. The page asks for it, and only
//   from a screen where interrupting the player is safe.
// - Old caches are deleted only after a new generation has been verified and
//   committed, and the immediately previous generation is always retained.

const META_CACHE = "zombieee-meta-v1";
const ASSET_CACHE = "zombieee-assets-v1";
const SHELL_PREFIX = "zombieee-shell-";
// Shell metadata is not a game-data manifest entry, but an installed app needs
// it at the same scope as index/JS/CSS. Keep this explicit list small and
// auditable instead of allowing arbitrary public files to fall through.
const STATIC_SHELL_PATHS = Object.freeze([
  "manifest.webmanifest",
  "asset-manifest.json",
  "release.json",
]);
const SHELL_WARM_TIMEOUT_MS = 45_000;
const NAVIGATION_FALLBACK_MS = 2_500;

/** Synthetic, content-addressed key space for game assets. */
const ASSET_KEY_PREFIX = "__pwa-asset__";

const scopeUrl = new URL(self.registration.scope);

/** Resolves a manifest path such as `/art/x.webp` against the registration scope. */
function resolveScoped(assetPath) {
  return new URL(String(assetPath).replace(/^\/+/, ""), scopeUrl).toString();
}

function assetCacheKey(hash) {
  return new URL(`${ASSET_KEY_PREFIX}/${hash}`, scopeUrl).toString();
}

// Derived from the scope rather than written as root-absolute literals. The
// GitHub Pages build rewrites root-absolute references to sit under the base
// path inside every shipped .js file, including this one, so spelling these
// paths out with a leading slash would let the publish step silently edit them.
// Deriving from the scope stays correct at any base path.
const MANIFEST_PATH = new URL("asset-manifest.json", scopeUrl).pathname;
const RELEASE_PATH = new URL("release.json", scopeUrl).pathname;

function shellCacheName(generation) {
  return `${SHELL_PREFIX}${generation}`;
}

function generationOf(manifest) {
  return `${manifest?.version ?? "unknown"}-${manifest?.releaseSha ?? "unknown"}`;
}

// --- Metadata -------------------------------------------------------------
//
// State lives in the metadata cache rather than in a module variable so it
// survives the worker being terminated between events.

const STATE_KEY = new URL(`${ASSET_KEY_PREFIX}/state.json`, scopeUrl).toString();

const DEFAULT_STATE = Object.freeze({
  active: null,
  previous: null,
  pending: null,
});

async function readState() {
  const cache = await caches.open(META_CACHE);
  const stored = await cache.match(STATE_KEY);
  if (!stored) return { ...DEFAULT_STATE };
  try {
    return { ...DEFAULT_STATE, ...(await stored.json()) };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

async function writeState(state) {
  const cache = await caches.open(META_CACHE);
  await cache.put(STATE_KEY, new Response(JSON.stringify(state), {
    headers: { "content-type": "application/json" },
  }));
  return state;
}

/** In-worker memo so the hot fetch path does not re-parse the manifest. */
let activeManifestMemo = null;

async function activeManifest() {
  if (activeManifestMemo) return activeManifestMemo;
  const state = await readState();
  activeManifestMemo = state.active ?? null;
  return activeManifestMemo;
}

function invalidateManifestMemo() {
  activeManifestMemo = null;
}

/** path -> hash lookup for the active release. */
let assetIndexMemo = null;
let assetIndexGeneration = null;

async function assetIndex() {
  const manifest = await activeManifest();
  if (!manifest) return null;
  const generation = generationOf(manifest);
  if (assetIndexMemo && assetIndexGeneration === generation) return assetIndexMemo;
  const index = new Map();
  for (const asset of manifest.assets ?? []) index.set(resolveScoped(asset.path), asset);
  assetIndexMemo = index;
  assetIndexGeneration = generation;
  return index;
}

// --- Lifecycle ------------------------------------------------------------

self.addEventListener("install", () => {
  // No skipWaiting: a new worker waits until the page decides it is safe.
  // No precache either; the download session owns every byte so the player
  // always sees an explicit size prompt before anything is fetched.
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    invalidateManifestMemo();
    assetIndexMemo = null;
    // Claim so a first-run page can talk to the worker without a reload.
    await self.clients.claim();
  })());
});

// --- Fetch ----------------------------------------------------------------

function isHtmlResponse(response) {
  const type = response.headers.get("content-type") ?? "";
  return type.includes("text/html");
}

function hex(buffer) {
  let out = "";
  for (const byte of new Uint8Array(buffer)) out += byte.toString(16).padStart(2, "0");
  return out;
}

async function sha256(buffer) {
  return `sha256-${hex(await crypto.subtle.digest("SHA-256", buffer))}`;
}

/**
 * Stores a verified asset body under its content hash. Rejects HTML bodies so a
 * soft-404 page can never be cached as an image or an audio file.
 *
 * Size alone is not enough: the cache is content-addressed and served
 * cache-first forever, so a same-length but corrupted body would be pinned
 * under a hash it does not match with no repair path. The digest is checked
 * before anything is written, exactly as the page-side download session does.
 */
async function storeAsset(asset, response) {
  if (!response.ok || response.status !== 200) return false;
  if (isHtmlResponse(response)) return false;
  const buffer = await response.clone().arrayBuffer();
  if (buffer.byteLength !== asset.bytes) return false;
  if (await sha256(buffer) !== asset.hash) return false;
  const cache = await caches.open(ASSET_CACHE);
  await cache.put(assetCacheKey(asset.hash), new Response(buffer, {
    headers: {
      "content-type": response.headers.get("content-type") ?? "application/octet-stream",
      "content-length": String(buffer.byteLength),
      "x-pwa-asset-hash": asset.hash,
    },
  }));
  return true;
}

// Native media seeks (including Safari offline resumes) request byte ranges.
// Slice only the already verified whole object; never store a partial body
// under the whole-file content hash.
async function cachedAudioResponse(request, cached) {
  const value = request.headers.get("range");
  if (!value) return cached;
  const match = /^bytes=(\d*)-(\d*)$/u.exec(value.trim());
  // A server may ignore an unsupported multi-range or malformed field.
  if (!match || (!match[1] && !match[2])) return cached;
  const body = await cached.blob();
  const size = body.size;
  const suffix = !match[1];
  const first = match[1] ? Number(match[1]) : Number(match[2]);
  const last = match[2] ? Number(match[2]) : size - 1;
  const start = suffix ? Math.max(0, size - first) : first;
  const end = suffix ? size - 1 : Math.min(size - 1, last);
  const headers = new Headers(cached.headers);
  headers.set("accept-ranges", "bytes");
  headers.delete("x-pwa-asset-hash");
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || size === 0 || (suffix && first === 0) || start >= size || end < start) {
    headers.set("content-range", `bytes */${size}`);
    headers.set("content-length", "0");
    return new Response(null, { status: 416, headers });
  }
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  headers.set("content-length", String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}

async function respondForAsset(request, asset) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(assetCacheKey(asset.hash));
  // Cache-first: a hashed asset is immutable, so a hit is always correct.
  if (cached) return asset.category === "audio" ? cachedAudioResponse(request, cached) : cached;

  try {
    const networkRequest = asset.sourcePath
      ? new Request(resolveScoped(asset.sourcePath), request)
      : request;
    const response = await fetch(networkRequest);
    await storeAsset(asset, response);
    return response;
  } catch {
    // Offline and not yet downloaded. A 504 lets the app report a missing
    // asset precisely instead of hanging until a timeout.
    return new Response("Asset not available offline", {
      status: 504,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
}

/** Release metadata must never be served stale, so it is network-first. */
async function respondNetworkFirst(request, cacheName) {
  let response;
  try {
    response = await fetch(request, { cache: "no-store" });
  } catch (networkError) {
    // The last online check may describe an update whose shell never finished
    // installing. Pair offline metadata with the same generation as navigation.
    if (new URL(request.url).pathname === MANIFEST_PATH) {
      const installed = await activeManifest().catch(() => null);
      if (installed?.assets?.length) {
        return new Response(JSON.stringify(installed), {
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
    }
    const cached = await caches.match(request, { cacheName }).catch(() => undefined);
    if (cached) return cached;
    throw networkError;
  }

  if (response.ok && !isHtmlResponse(response)) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
    } catch {
      // This is an optional offline copy. Installing the game verifies and
      // commits the full pack separately before offering offline play.
    }
  }
  return response;
}

/**
 * Navigation: try the network so a fresh index is preferred, and fall back to
 * the shell of the ACTIVE generation. Falling back within a single generation
 * is what prevents an old index from booting new JS or vice versa.
 */
async function respondForNavigation(request) {
  const state = await readState();
  const generation = state.active ? generationOf(state.active) : null;
  const relativePath = new URL(request.url).pathname.slice(scopeUrl.pathname.length);
  const indexUrl = new URL(
    relativePath === "v100" || relativePath.startsWith("v100/")
      ? "v100/index.html" : "index.html",
    scopeUrl,
  ).toString();
  if (!generation) return fetch(request);

  const retainedPage = async () => {
    try {
      const cache = await caches.open(shellCacheName(generation));
      const page = await cache.match(indexUrl);
      return page?.ok && isHtmlResponse(page) ? page : null;
    } catch {
      return null;
    }
  };
  const controller = new AbortController();
  const network = async () => {
    const response = await fetch(request, { signal: controller.signal });
    if (!response.ok || !isHtmlResponse(response)) return (await retainedPage()) ?? response;

    // Headers alone do not make a playable page. Include the body read in
    // the deadline and never write a late reply after the fallback won.
    const html = await response.clone().text();
    const servedRelease = html.match(/<meta name="github-pages-release" content="([^"]+)"/i)?.[1];
    if (html && (!servedRelease || servedRelease === state.active.releaseSha)) {
      const cache = await caches.open(shellCacheName(generation));
      if (!controller.signal.aborted) await cache.put(indexUrl, response.clone());
    }
    return response;
  };

  // A stalled connection may never reject. Only abandon it when this
  // installation actually has a usable page for the requested route.
  let timer, finished = false;
  const fallback = new Promise((resolve) => {
    timer = setTimeout(async () => {
      const page = await retainedPage();
      if (finished || !page) return;
      resolve(page);
      controller.abort();
    }, NAVIGATION_FALLBACK_MS);
  });
  try {
    return await Promise.race([network(), fallback]);
  } catch (error) {
    const cached = await retainedPage();
    if (cached) return cached;
    throw error;
  } finally {
    finished = true;
    clearTimeout(timer);
  }
}

/**
 * Fetches the shell of a generation up front so the app can boot with no
 * network at all.
 *
 * Without this, the shell cache is only ever filled by a navigation that
 * happens AFTER a manifest has been committed. On a first install the only
 * navigation happens before the commit, so an app that downloaded every byte
 * and was then taken offline would still fail to start. Warming at commit time
 * is what makes "offline relaunch plays what was downloaded" true on the very
 * first run.
 *
 * A complete asset pack cannot be reported offline-ready until both route
 * documents and every emitted JS/CSS chunk have been saved as one generation.
 */
function validShellFiles(files) {
  return Array.isArray(files) && files.length > 0
    && files.every((file) => typeof file === "string"
      && /^assets\/[A-Za-z0-9_./-]+\.(?:js|mjs|css)$/u.test(file)
      && !file.split("/").includes(".."));
}

async function cachedShellReady(manifest) {
  const generation = generationOf(manifest);
  const cache = await caches.open(shellCacheName(generation));
  const shellListUrl = new URL("pwa-shell.json", scopeUrl).toString();
  const cachedList = await cache.match(shellListUrl);
  if (!cachedList) return false;
  const { files } = await cachedList.clone().json();
  if (!validShellFiles(files)) return false;
  for (const path of ["index.html", "v100/index.html"]) {
    const response = await cache.match(new URL(path, scopeUrl).toString());
    if (!response || !isHtmlResponse(response)) return false;
    const html = await response.clone().text();
    const servedRelease = html.match(/<meta name="github-pages-release" content="([^"]+)"/i)?.[1];
    if (servedRelease && servedRelease !== manifest.releaseSha) return false;
  }
  const hits = await Promise.all(files.map(async (file) => {
    const response = await cache.match(new URL(file, scopeUrl).toString());
    const type = response?.headers.get("content-type") ?? "";
    return Boolean(response?.ok && (file.endsWith(".css")
      ? /text\/css/u.test(type) : /javascript|ecmascript/u.test(type)));
  }));
  return hits.every(Boolean);
}

async function warmShell(manifest, controller) {
  const generation = generationOf(manifest);
  const cache = await caches.open(shellCacheName(generation));
  const shellListUrl = new URL("pwa-shell.json", scopeUrl).toString();
  try {
    if (await cachedShellReady(manifest)) return { ready: true, reused: true };
  } catch { /* incomplete or corrupt cache; try the network */ }
  const timer = setTimeout(() => controller.abort(), SHELL_WARM_TIMEOUT_MS);
  const fetchRequired = async (url, kind) => {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok || response.status !== 200) throw new Error(`${kind}-http-${response.status}`);
    if (kind === "html" && !isHtmlResponse(response)) throw new Error("shell-html-type");
    if (kind === "script" && !/javascript|ecmascript/u.test(response.headers.get("content-type") ?? "")) {
      throw new Error("shell-script-type");
    }
    if (kind === "style" && !/text\/css/u.test(response.headers.get("content-type") ?? "")) {
      throw new Error("shell-style-type");
    }
    return response;
  };
  try {
    const shellListResponse = await fetchRequired(shellListUrl, "manifest");
    const shellList = await shellListResponse.clone().json();
    if (!validShellFiles(shellList.files)) throw new Error("invalid-shell-list");
    await cache.put(shellListUrl, shellListResponse);
    const required = [
      { path: "./", key: "index.html" },
      { path: "v100/", key: "v100/index.html" },
    ];
    for (const route of required) {
      const response = await fetchRequired(new URL(route.path, scopeUrl).toString(), "html");
      const html = await response.clone().text();
      const servedRelease = html.match(/<meta name="github-pages-release" content="([^"]+)"/i)?.[1];
      if (servedRelease && servedRelease !== manifest.releaseSha) throw new Error("shell-release-mismatch");
      await cache.put(new URL(route.key, scopeUrl).toString(), response);
    }
    for (const shellPath of STATIC_SHELL_PATHS) {
      const shellUrl = new URL(shellPath, scopeUrl).toString();
      try {
        const shellAsset = await fetch(shellUrl, { cache: "no-store", signal: controller.signal });
        if (shellAsset.ok && shellAsset.status === 200) {
          await cache.put(shellUrl, shellAsset);
        }
      } catch {
        // A deployment without optional release metadata may still have a
        // fully valid game shell. Keep warming the rest of the assets.
      }
    }
    const assets = await Promise.allSettled(shellList.files.map(async (file) => {
      const url = new URL(file, scopeUrl).toString();
      const response = await fetchRequired(url, file.endsWith(".css") ? "style" : "script");
      await cache.put(url, response);
    }));
    const failed = assets.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    if (!await cachedShellReady(manifest)) throw new Error("shell-cache-incomplete");
    return { ready: true, files: shellList.files.length + required.length };
  } catch (error) {
    return { ready: false, reason: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

async function retainedShellReady(manifest) {
  try {
    // Versions before V1 have no pwa-shell.json. Their worker cached the root
    // document and the JS/CSS referenced directly by it for offline rollback.
    if (Number(String(manifest.version).split(".")[0]) >= 1) {
      return cachedShellReady(manifest);
    }
    const cache = await caches.open(shellCacheName(generationOf(manifest)));
    const root = await cache.match(new URL("index.html", scopeUrl).toString());
    if (!root?.ok || !isHtmlResponse(root)) return false;
    const html = await root.clone().text();
    const references = [...html.matchAll(/(?:src|href)=["']([^"'?#]+\.(?:js|mjs|css))(?:[?#][^"']*)?["']/giu)]
      .map((match) => new URL(match[1], scopeUrl));
    if (references.length === 0) return false;
    for (const url of references) {
      if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return false;
      const response = await cache.match(url.toString());
      const type = response?.headers.get("content-type") ?? "";
      if (!response?.ok || !(url.pathname.endsWith(".css")
        ? /text\/css/u.test(type) : /javascript|ecmascript/u.test(type))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Recheck every retained body at the pointer boundary, including its digest. */
async function verifiedAssetPack(manifest) {
  const unique = new Map();
  for (const asset of manifest?.assets ?? []) {
    if (!/^sha256-[0-9a-f]{64}$/u.test(asset.hash)
      || !Number.isSafeInteger(asset.bytes) || asset.bytes < 0) {
      return { ready: false, reason: "invalid-asset-entry" };
    }
    const priorSize = unique.get(asset.hash);
    if (priorSize !== undefined && priorSize !== asset.bytes) {
      return { ready: false, reason: "conflicting-asset-entry" };
    }
    unique.set(asset.hash, asset.bytes);
  }
  if (unique.size === 0) return { ready: false, reason: "empty-asset-pack" };
  try {
    const cache = await caches.open(ASSET_CACHE);
    const entries = [...unique.entries()];
    for (let offset = 0; offset < entries.length; offset += 8) {
      const batch = await Promise.all(entries.slice(offset, offset + 8).map(async ([hash, bytes]) => {
        const response = await cache.match(assetCacheKey(hash));
        if (!response?.ok) return { ready: false, reason: "asset-missing", hash };
        const body = await response.arrayBuffer();
        if (body.byteLength !== bytes) return { ready: false, reason: "asset-size-mismatch", hash };
        if (await sha256(body) !== hash) return { ready: false, reason: "asset-hash-mismatch", hash };
        return { ready: true };
      }));
      const failed = batch.find((entry) => !entry.ready);
      if (failed) return failed;
    }
    return { ready: true, verified: entries.length };
  } catch {
    return { ready: false, reason: "asset-store-unavailable" };
  }
}

/** Build output (hashed JS/CSS) is immutable, so cache-first within a generation. */
async function respondForShell(request, generation) {
  const cache = await caches.open(shellCacheName(generation));
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.status === 200) await cache.put(request, response.clone());
  return response;
}

const SHELL_EXTENSIONS = /\.(js|mjs|css)$/i;

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Own scope only: never touch a cross-origin or out-of-scope request.
  if (url.origin !== scopeUrl.origin) return;
  if (!url.pathname.startsWith(scopeUrl.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(respondForNavigation(request));
    return;
  }

  const withoutQuery = `${url.origin}${url.pathname}`;

  if (url.pathname === MANIFEST_PATH || url.pathname === RELEASE_PATH) {
    event.respondWith(respondNetworkFirst(request, META_CACHE));
    return;
  }

  const relativeScopePath = url.pathname.slice(scopeUrl.pathname.length);
  if (STATIC_SHELL_PATHS.includes(relativeScopePath)) {
    event.respondWith((async () => {
      const manifest = await activeManifest();
      return manifest ? respondForShell(request, generationOf(manifest)) : fetch(request);
    })());
    return;
  }

  // A download that is going to verify what it receives must reach the network.
  //
  // Assets are served cache-first keyed by the ACTIVE generation's hash, which
  // is correct for playing and catastrophic for updating: an update fetching a
  // path whose content changed was handed back the very bytes it was trying to
  // replace, hashed them, got the old hash, and failed. It never touched the
  // network, so it failed instantly and identically every time - which is
  // exactly what an update that "flashes and comes back" looks like. Every
  // asset whose path stayed the same while its content changed was therefore
  // impossible to update.
  //
  // `no-store` is the download session's own signal (createAssetFetcher sets
  // it) and nothing that serves gameplay uses it, so this cannot make ordinary
  // play go to the network.
  if (request.cache === "no-store") {
    event.respondWith(fetch(request));
    return;
  }

  event.respondWith((async () => {
    const index = await assetIndex();
    const asset = index?.get(withoutQuery);
    if (asset) return respondForAsset(request, asset);

    if (SHELL_EXTENSIONS.test(url.pathname)) {
      const manifest = await activeManifest();
      if (manifest) return respondForShell(request, generationOf(manifest));
    }

    return fetch(request);
  })());
});

// --- Messages -------------------------------------------------------------

async function reply(event, payload) {
  event.source?.postMessage?.(payload);
  const ports = event.ports ?? [];
  for (const port of ports) port.postMessage(payload);
}

/**
 * Retains the active and previous generations and drops everything older,
 * along with any asset bytes no retained generation references.
 */
async function collectGarbage(state) {
  const retained = [state.active, state.previous].filter(Boolean);
  const retainedShells = new Set(retained.map((manifest) => shellCacheName(generationOf(manifest))));

  for (const name of await caches.keys()) {
    if (!name.startsWith(SHELL_PREFIX)) continue;
    if (retainedShells.has(name)) continue;
    await caches.delete(name);
  }

  const retainedHashes = new Set();
  for (const manifest of retained) {
    for (const asset of manifest.assets ?? []) retainedHashes.add(asset.hash);
  }

  const cache = await caches.open(ASSET_CACHE);
  let removed = 0;
  for (const request of await cache.keys()) {
    const key = new URL(request.url);
    const hash = key.pathname.split("/").pop();
    if (!hash || !hash.startsWith("sha256-")) continue;
    if (retainedHashes.has(hash)) continue;
    await cache.delete(request);
    removed += 1;
  }
  return { removedAssets: removed, retainedGenerations: retained.map(generationOf) };
}

async function storedHashes() {
  const cache = await caches.open(ASSET_CACHE);
  const hashes = new Set();
  for (const request of await cache.keys()) {
    const hash = new URL(request.url).pathname.split("/").pop();
    if (hash?.startsWith("sha256-")) hashes.add(hash);
  }
  return hashes;
}

async function storedManifestHashes(state, candidateHashes) {
  const hashes = new Set();
  for (const manifest of [state.active, state.previous]) {
    if (!Array.isArray(manifest?.assets)) continue;
    for (const asset of manifest.assets) {
      if (typeof asset?.hash === "string") hashes.add(asset.hash);
    }
  }
  if (Array.isArray(candidateHashes)) {
    for (const hash of candidateHashes) {
      if (typeof hash === "string" && /^sha256-[0-9a-f]{64}$/u.test(hash)) hashes.add(hash);
    }
  }

  // A cold Cache.keys() can stall even while reads by exact key work. Check
  // only the known manifests at startup, without reading asset bodies or
  // treating the committed manifest itself as proof that bytes still exist.
  const possible = [...hashes];
  const present = new Set();
  if (possible.length === 0) return present;
  const cache = await caches.open(ASSET_CACHE);
  for (let offset = 0; offset < possible.length; offset += 16) {
    const group = possible.slice(offset, offset + 16);
    const responses = await Promise.all(group.map(hash => cache.match(assetCacheKey(hash))));
    for (const [index, response] of responses.entries()) {
      if (response?.ok) present.add(group[index]);
    }
  }
  return present;
}

/** Bytes held for the retained generations, with each stored hash counted once. */
function usageBytesFor(state, present) {
  const counted = new Set();
  let bytes = 0;
  for (const manifest of [state.active, state.previous].filter(Boolean)) {
    for (const asset of manifest.assets ?? []) {
      if (!present.has(asset.hash) || counted.has(asset.hash)) continue;
      counted.add(asset.hash);
      bytes += Number(asset.bytes) || 0;
    }
  }
  return bytes;
}

// Message events can overlap while a shell is warming. Keep pointer changes and
// garbage collection in arrival order, and cancel an unfinished warm when a
// newer commit, rollback, or clear request takes precedence.
let stateMutationTail = Promise.resolve();
let stateMutationIntent = 0;
let activeShellWarmController = null;

function queueStateMutation(operation) {
  const intent = ++stateMutationIntent;
  activeShellWarmController?.abort();
  const result = stateMutationTail.then(() => operation(intent));
  stateMutationTail = result.catch(() => {});
  return result;
}

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || typeof message.type !== "string") return;

  event.waitUntil((async () => {
    switch (message.type) {
      case "pwa:ping":
        return reply(event, { type: "pwa:pong", scope: scopeUrl.toString() });

      case "pwa:get-state": {
        // Read after earlier commit/rollback/clear operations finish. This is
        // a read barrier only: do not create a new mutation intent or abort a
        // shell warm merely because the page is confirming its local pack.
        await stateMutationTail;
        const state = await readState();
        const present = message.checkManifestAssets === true
          ? await storedManifestHashes(state, message.candidateHashes)
          : await storedHashes();
        // The whole manifest, assets included. The page needs the installed
        // asset list to plan a repair and to diff an update; summarising it to
        // version and SHA would make every update look like a full reinstall.
        return reply(event, {
          type: "pwa:state",
          active: state.active ?? null,
          previous: state.previous ?? null,
          activeGeneration: state.active ? generationOf(state.active) : null,
          previousGeneration: state.previous ? generationOf(state.previous) : null,
          storedHashes: [...present],
          usageBytes: usageBytesFor(state, present),
        });
      }

      // Publishes a verified manifest as the active generation, keeping the
      // outgoing one as the rollback generation.
      case "pwa:commit-manifest": {
        const manifest = message.manifest;
        if (!manifest?.assets?.length) return reply(event, { type: "pwa:commit-failed", reason: "invalid-manifest" });
        return queueStateMutation(async (intent) => {
          const before = await readState();
          if (intent !== stateMutationIntent) {
            return reply(event, { type: "pwa:commit-failed", reason: "superseded" });
          }
          const warmController = new AbortController();
          activeShellWarmController = warmController;
          let warmed;
          try {
            warmed = await warmShell(manifest, warmController);
          } finally {
            if (activeShellWarmController === warmController) activeShellWarmController = null;
          }
          if (intent !== stateMutationIntent) {
            return reply(event, { type: "pwa:commit-failed", reason: "superseded" });
          }
          if (!warmed.ready) {
            return reply(event, { type: "pwa:commit-failed", reason: `shell-${warmed.reason}` });
          }
          const pack = await verifiedAssetPack(manifest);
          if (intent !== stateMutationIntent) {
            return reply(event, { type: "pwa:commit-failed", reason: "superseded" });
          }
          if (!pack.ready) {
            return reply(event, { type: "pwa:commit-failed", reason: pack.reason });
          }
          const state = await readState();
          const activeGeneration = (value) => value ? generationOf(value) : null;
          if (activeGeneration(state.active) !== activeGeneration(before.active)) {
            return reply(event, { type: "pwa:commit-failed", reason: "active-mismatch" });
          }
          if (intent !== stateMutationIntent) {
            return reply(event, { type: "pwa:commit-failed", reason: "superseded" });
          }
          const next = {
            active: manifest,
            previous: state.active && generationOf(state.active) !== generationOf(manifest)
              ? state.active
              : state.previous,
            pending: null,
          };
          await writeState(next);
          invalidateManifestMemo();
          assetIndexMemo = null;
          const collected = await collectGarbage(next);
          await reply(event, {
            type: "pwa:committed",
            generation: generationOf(manifest),
            ...collected,
          });
          return undefined;
        });
      }

      // Explicit rollback to the retained previous generation.
      case "pwa:rollback": {
        return queueStateMutation(async (intent) => {
          const state = await readState();
          if (!state.previous) return reply(event, { type: "pwa:rollback-failed", reason: "no-previous-generation" });
          if (!await retainedShellReady(state.previous)) {
            return reply(event, { type: "pwa:rollback-failed", reason: "previous-shell-incomplete" });
          }
          const pack = await verifiedAssetPack(state.previous);
          if (!pack.ready) {
            return reply(event, { type: "pwa:rollback-failed", reason: `previous-${pack.reason}` });
          }
          if (intent !== stateMutationIntent) {
            return reply(event, { type: "pwa:rollback-failed", reason: "superseded" });
          }
          await writeState({ active: state.previous, previous: null, pending: null });
          invalidateManifestMemo();
          assetIndexMemo = null;
          return reply(event, { type: "pwa:rolled-back", generation: generationOf(state.previous) });
        });
      }

      // Only ever sent from a safe screen; never called on install.
      case "pwa:activate-now": {
        await self.skipWaiting();
        return reply(event, { type: "pwa:activating" });
      }

      // Drops asset bytes without touching any save data.
      case "pwa:clear-assets": {
        return queueStateMutation(async () => {
          await caches.delete(ASSET_CACHE);
          return reply(event, { type: "pwa:assets-cleared" });
        });
      }

      default:
        return undefined;
    }
  })());
});
