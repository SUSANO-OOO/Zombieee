export const LANDSCAPE_BLOCK_QUERY = "(orientation: portrait)";

// A suspended page can miss the final media-query change. Re-read on return,
// then once during layout and once after the app switch animation settles.
export function observeForegroundLayout(notify, win = window, doc = document) {
  let frame, timer;
  const cancel = () => {
    win.cancelAnimationFrame(frame);
    win.clearTimeout(timer);
    frame = timer = undefined;
  };
  const refresh = () => {
    cancel();
    if (doc.visibilityState === "hidden") return;
    notify();
    frame = win.requestAnimationFrame(notify);
    timer = win.setTimeout(notify, 350);
  };
  doc.addEventListener("visibilitychange", refresh);
  win.addEventListener("pageshow", refresh);
  win.addEventListener("focus", refresh);
  win.addEventListener("pagehide", cancel);
  return () => {
    cancel();
    doc.removeEventListener("visibilitychange", refresh);
    win.removeEventListener("pageshow", refresh);
    win.removeEventListener("focus", refresh);
    win.removeEventListener("pagehide", cancel);
  };
}

export function subscribeLandscape(notify, win = window, doc = document) {
  const media = win.matchMedia(LANDSCAPE_BLOCK_QUERY);
  let portrait = media.matches;
  const check = () => {
    if (media.matches === portrait) return;
    portrait = media.matches;
    notify();
  };
  const stop = observeForegroundLayout(check, win, doc);
  // Layout can return to landscape without delivering the last orientation
  // or window resize event. Recheck the same media query before painting.
  const layout = doc.documentElement && typeof win.ResizeObserver === "function"
    ? new win.ResizeObserver(check) : null;
  layout?.observe(doc.documentElement);
  media.addEventListener("change", check);
  win.addEventListener("resize", check);
  win.addEventListener("orientationchange", check);
  return () => {
    stop();
    layout?.disconnect();
    media.removeEventListener("change", check);
    win.removeEventListener("resize", check);
    win.removeEventListener("orientationchange", check);
  };
}

export function readLandscape(windowTarget = globalThis.window) {
  return !windowTarget.matchMedia(LANDSCAPE_BLOCK_QUERY).matches;
}
