import { readLandscape, subscribeLandscape } from "./landscapePolicy.js";

// Both the notice and its exit must follow the same orientation recovery
// as LandscapeGate. A phone can restore its layout without a media event.
export function runNoticeTimer(duration, onElapsed, win = window, doc = document) {
  let remaining = duration;
  let started = 0;
  let timer;
  let away = false;
  let stopped = false;

  const pause = () => {
    if (timer === undefined) return;
    win.clearTimeout(timer);
    timer = undefined;
    remaining = Math.max(0, remaining - (win.performance.now() - started));
  };
  const update = () => {
    if (stopped) return;
    if (away || doc.hidden || !readLandscape(win)) {
      pause();
      return;
    }
    if (timer !== undefined) return;
    started = win.performance.now();
    timer = win.setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      stopped = true;
      onElapsed();
    }, remaining);
  };
  const hide = () => { away = true; pause(); };
  const show = () => { away = false; update(); };
  const unsubscribe = subscribeLandscape(update, win, doc);
  doc.addEventListener("visibilitychange", update);
  win.addEventListener("pagehide", hide);
  win.addEventListener("pageshow", show);
  update();
  return () => {
    stopped = true;
    pause();
    unsubscribe();
    doc.removeEventListener("visibilitychange", update);
    win.removeEventListener("pagehide", hide);
    win.removeEventListener("pageshow", show);
  };
}
