import test from "node:test";
import assert from "node:assert/strict";
import { subscribeLandscape } from "../app/landscapePolicy.js";

function fixture() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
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
