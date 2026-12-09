import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { setImmediate as tick } from "node:timers/promises";

const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const scope = "https://example.test/Zombieee/";
const active = { version: "1.0.10", releaseSha: "installed" };
const html = text => new Response(text, { headers: { "content-type": "text/html" } });

function navigation({ path = "", installed = true, stored = html("retained"), fetch }) {
  let onFetch, timer, signal, delay;
  const writes = [], reads = [];
  runInNewContext(source, {
    self: { registration: { scope }, addEventListener(type, listener) { if (type === "fetch") onFetch = listener; } },
    URL, Request, Response, AbortController,
    setTimeout(fn, ms) { timer = fn; delay = ms; return 1; },
    clearTimeout(id) { assert.equal(id, 1); timer = undefined; },
    caches: { async open(name) {
      if (name === "zombieee-meta-v1") return { match: () => Response.json({ active: installed ? active : null }) };
      return {
        match(url) {
          reads.push([name, url]);
          if (stored instanceof Error) throw stored;
          return stored?.clone();
        },
        async put(url, value) { writes.push([name, url, await value.text()]); },
      };
    } },
    fetch(request, options) { signal = options?.signal; return fetch(request); },
  });
  let result;
  onFetch({ request: { mode: "navigate", method: "GET", url: scope + path }, respondWith(work) { result = work; } });
  return { result, reads, writes, aborted: () => signal?.aborted, hasTimer: () => Boolean(timer),
    expire() { assert.equal(delay, 2500); timer(); } };
}

for (const phase of ["headers", "body"]) {
  test("installed navigation retains the active page when the network stalls at " + phase, async () => {
    const late = Promise.withResolvers();
    const response = html("late");
    if (phase === "body") response.clone = () => ({ text: () => late.promise });
    const nav = navigation({ path: "v100/?resume=1", fetch: () => phase === "body" ? response : late.promise });
    await tick();
    nav.expire();
    await tick();
    assert.equal(nav.aborted(), true);
    assert.equal(await (await nav.result).text(), "retained");
    assert.deepEqual(nav.reads, [["zombieee-shell-1.0.10-installed", scope + "v100/index.html"]]);
    assert.equal(nav.hasTimer(), false);
    late.resolve(phase === "body" ? "late" : response);
    await tick();
    assert.deepEqual(nav.writes, []);
  });
}

test("a late fresh install or missing, invalid or unreadable retained page still uses the network", async () => {
  for (const options of [{ installed: false }, { stored: null }, { stored: new Error("read failed") },
    { stored: new Response("not html") }, { stored: new Response("error", { status: 503, headers: { "content-type": "text/html" } }) }]) {
    const fresh = Promise.withResolvers();
    const nav = navigation({ ...options, fetch: () => fresh.promise });
    await tick();
    if (options.installed === false) assert.equal(nav.hasTimer(), false);
    else nav.expire();
    await tick();
    assert.ok(!nav.aborted());
    fresh.resolve(html("fresh"));
    assert.equal(await (await nav.result).text(), "fresh");
    assert.equal(nav.hasTimer(), false);
  }
});

test("fast updates win without replacing the installed generation, and failures keep its home page", async () => {
  for (const version of ["installed", "newer"]) {
    const body = '<meta name="github-pages-release" content="' + version + '">';
    const nav = navigation({ fetch: () => html(body) });
    assert.equal(await (await nav.result).text(), body);
    assert.deepEqual(nav.writes, version === "installed" ? [["zombieee-shell-1.0.10-installed", scope + "index.html", body]] : []);
    assert.equal(nav.hasTimer(), false);
  }
  for (const fetch of [() => Promise.reject(new Error("offline")), () => new Response("unavailable", { status: 503 }), () => new Response("not html")]) {
    const nav = navigation({ fetch });
    assert.equal(await (await nav.result).text(), "retained");
    assert.deepEqual(nav.reads, [["zombieee-shell-1.0.10-installed", scope + "index.html"]]);
    assert.equal(nav.hasTimer(), false);
  }
});

test("a slow cache lookup must not abort a live document that already won", async () => {
  const cache = Promise.withResolvers();
  const fresh = Promise.withResolvers();
  const nav = navigation({ stored: { clone: () => cache.promise }, fetch: () => fresh.promise });
  await tick();
  nav.expire();
  await tick();
  assert.deepEqual(nav.reads, [["zombieee-shell-1.0.10-installed", scope + "index.html"]]);
  const updated = '<meta name="github-pages-release" content="newer">';
  fresh.resolve(html(updated));
  const page = await nav.result;
  cache.resolve(html("retained"));
  await tick();
  assert.equal(nav.aborted(), false);
  assert.equal(await page.text(), updated);
  assert.deepEqual(nav.writes, []);
  assert.equal(nav.hasTimer(), false);
});

// The network can publish a new manifest before the corresponding HTML and
// scripts have finished installing. Losing connectivity must not offer that
// incomplete generation in place of a working offline game.
async function metadataAfterInterruption({ installed = true, online = false, path = "asset-manifest.json" } = {}) {
  const committed = { ...active, assets: [{ path: "/art/one.png", hash: "kept" }] };
  const candidate = { ...committed, version: "1.0.11", releaseSha: "unfinished" };
  let onFetch, result;
  runInNewContext(source, {
    self: { registration: { scope }, addEventListener(type, callback) { if (type === "fetch") onFetch = callback; } },
    URL, Request, Response, AbortController,
    caches: {
      async match() { return Response.json(candidate); },
      async open(name) {
        assert.equal(name, "zombieee-meta-v1");
        return {
          match: () => Response.json({ active: installed ? committed : null }),
          put: async () => {},
        };
      },
    },
    async fetch() {
      if (online) return Response.json(candidate);
      throw new TypeError("offline");
    },
  });
  onFetch({ request: new Request(scope + path), respondWith(work) { result = work; } });
  return (await result).json();
}

test("offline after an interrupted update uses the committed pack, not the last manifest fetched", async () => {
  const saved = await metadataAfterInterruption();
  assert.equal(saved.releaseSha, active.releaseSha);
  assert.equal(saved.assets[0].hash, "kept");
});

test("live updates, first-install recovery and release metadata keep their original sources", async () => {
  assert.equal((await metadataAfterInterruption({ online: true })).releaseSha, "unfinished");
  assert.equal((await metadataAfterInterruption({ installed: false })).releaseSha, "unfinished");
  assert.equal((await metadataAfterInterruption({ path: "release.json" })).releaseSha, "unfinished");
});
