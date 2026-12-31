import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { subscribeLandscape } from "../app/landscapePolicy.js";

function fixture(ResizeObserver) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  doc.documentElement = {};
  win.ResizeObserver = ResizeObserver;
  const media = Object.assign(new EventTarget(), { matches: false });
  const queue = new Map();
  let id = 0;
  win.matchMedia = () => media;
  win.requestAnimationFrame = win.setTimeout = fn => { queue.set(++id, fn); return id; };
  win.cancelAnimationFrame = win.clearTimeout = key => queue.delete(key);
  const changes = [];
  const stop = subscribeLandscape(() => changes.push(media.matches), win, doc);
  function flush() {
    for (const [key, fn] of queue) { queue.delete(key); fn(); }
  }
  return { win, doc, media, changes, queue, flush, stop };
}

test("returning to landscape before the JS notification never hides both layers", () => {
  const css = readFileSync(new URL("../app/LandscapeGate.css", import.meta.url), "utf8");
  const [base, portrait] = css.split(/@media\s*\(orientation:\s*portrait\)/);
  assert.doesNotMatch(base, /\.landscape-gate-content\s*\{[^}]*(?:visibility:\s*hidden|display:\s*none)/);
  assert.match(portrait, /\.landscape-rotate-message\s*\{[^}]*display:\s*grid/);
  assert.match(portrait, /\.landscape-gate-content\s*\{[^}]*visibility:\s*hidden/);
});

test("root resize restores input even when rotation and media events are lost", () => {
  let observed, resize;
  class RootObserver {
    constructor(check) { resize = check; }
    observe(element) { observed = element; }
    disconnect() { observed = null; }
  }
  const { doc, media, changes, stop } = fixture(RootObserver);
  assert.equal(observed, doc.documentElement);
  resize();
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  resize();
  assert.deepEqual(changes, [true]);
  media.matches = false;
  resize();
  resize();
  media.dispatchEvent(new Event("change"));
  assert.deepEqual(changes, [true, false]);
  stop();
  assert.equal(observed, null);
});

test("foreground restores landscape without the final media-query change", () => {
  for (const event of ["pageshow", "focus", "visibilitychange", "resize", "orientationchange"]) {
    const { win, doc, media, changes, stop } = fixture();
    media.matches = true;
    media.dispatchEvent(new Event("change"));
    media.matches = false;
    (event === "visibilitychange" ? doc : win).dispatchEvent(new Event(event));
    media.dispatchEvent(new Event("change"));
    assert.deepEqual(changes, [true, false], event);
    stop();
  }
});

test("late rotation after foreground is recovered once and observers are released", () => {
  const { win, doc, media, changes, queue, flush, stop } = fixture();
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(queue.size, 0);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  win.dispatchEvent(new Event("focus"));
  assert.equal(queue.size, 2);
  media.matches = false;
  flush();
  assert.deepEqual(changes, [true, false]);
  win.dispatchEvent(new Event("pageshow"));
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(queue.size, 0);
  win.dispatchEvent(new Event("pageshow"));
  stop();
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  win.dispatchEvent(new Event("resize"));
  win.dispatchEvent(new Event("focus"));
  assert.equal(queue.size, 0);
  assert.deepEqual(changes, [true, false]);
});
