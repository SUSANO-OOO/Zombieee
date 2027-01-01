// Quicker traversal on clear ground, easing to the original combat speed.
// Both sides retain their relative speeds, slows, attack timers and stop rules.
export function combatApproachSpeed(speed,distance){
  if(!(speed>0)||!Number.isFinite(distance))return Math.max(0,Number(speed)||0);
  const t=Math.max(0,Math.min(1,(Math.abs(distance)-36)/144));
  return speed*(1+1.5*t*t*(3-2*t));
}

// An enemy already past a melee fighter moves towards the vehicle while
// the fighter plants both feet to swing. Close that short gap *before* the
// wind-up. Never extend reach, move a rooted fighter or cross the ramp.
export function meleeChaseStep(fighter, target, reach, speed, seconds, floor) {
  if (fighter.side !== "human" || fighter.range > 64 || target.side !== "zombie"
      || target.aiMoveDirection >= 0 || !Number.isFinite(target.aiMoveDirection)
      || fighter.attackWindupTargetId === target.id || fighter.x <= target.x
      || fighter.lane !== target.lane || !(speed > 0 && seconds > 0)) return 0;
  const contact = fighter.bodyRadius + target.bodyRadius + 2;
  // Step through the threshold. Clamping to it would keep the fighter a
  // fraction outside it every time the target takes its next step.
  if (fighter.x - target.x <= Math.max(contact + 1, reach - 7)) return 0;
  const stop = Math.max(floor, target.x + contact);
  if (!(fighter.x > stop)) return 0;
  return Math.min(fighter.x - stop, speed * seconds);
}
