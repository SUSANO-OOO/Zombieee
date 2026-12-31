// Keep outward edge pans out of browser history. Some mobile browsers
// consume the next tap as a stop-scroll gesture even after the strip settles.
export function bindV100BattleCardPanGuard(pane) {
  if (!pane) return;
  let start = null;
  let lastPan = -Infinity;
  const clear = () => { start = null; };
  const onStart = event => {
    const afterPan = event.timeStamp - lastPan <= 450;
    lastPan = -Infinity;
    if (event.touches.length !== 1 || !pane.closest('.v100-shell .game-frame[data-battle-hud-layout="mobile"]')) {
      clear();
      return;
    }
    const touch = event.touches[0];
    const end = Math.max(0, pane.scrollWidth - pane.clientWidth);
    const left = pane.scrollLeft;
    const card = event.target.closest?.('button.v100-deploy-card');
    start = {
      x: touch.clientX, y: touch.clientY, id: touch.identifier,
      left, atLeft: left <= 1, atRight: left >= end - 1,
      time: event.timeStamp, pan: false,
      card: afterPan && card?.getAttribute('aria-disabled') === 'false' ? card : null,
    };
  };
  const onMove = event => {
    if (event.touches.length !== 1) { clear(); return; }
    if (!start) return;
    const touch = event.touches[0];
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (Math.hypot(dx, dy) >= 6) start.card = null;
    if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy)) return;
    start.pan = true;
    if (((start.atLeft && dx > 0) || (start.atRight && dx < 0)) && event.cancelable) event.preventDefault();
  };
  const onEnd = event => {
    const gesture = start;
    clear();
    if (!gesture) return;
    if (gesture.pan) { lastPan = event.timeStamp; return; }
    const { card, time, x, y, id, left } = gesture;
    const touch = event.changedTouches?.[0];
    if (!card || !touch || event.touches.length || touch.identifier !== id || !event.cancelable
      || event.defaultPrevented || event.timeStamp - time > 350
      || Math.hypot(touch.clientX - x, touch.clientY - y) >= 6 || Math.abs(pane.scrollLeft - left) > 2
      || !pane.contains(card) || card.getAttribute('aria-disabled') !== 'false'
      || !card.contains(pane.ownerDocument.elementFromPoint(touch.clientX, touch.clientY))) return;
    // Replace the browser's compatibility click only for this single tap.
    // The original button owns command cost, cooldown and deployment checks.
    event.preventDefault();
    if (event.defaultPrevented) card.click();
  };
  pane.addEventListener('touchstart', onStart, { passive: true });
  pane.addEventListener('touchmove', onMove, { passive: false });
  pane.addEventListener('touchend', onEnd, { passive: false });
  pane.addEventListener('touchcancel', clear, { passive: true });
  return () => {
    clear();
    pane.removeEventListener('touchstart', onStart);
    pane.removeEventListener('touchmove', onMove);
    pane.removeEventListener('touchend', onEnd);
    pane.removeEventListener('touchcancel', clear);
  };
}
