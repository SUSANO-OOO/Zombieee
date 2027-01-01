import { SUPPORT_GAUGE_MAX } from "./gameRules.js";

// Orders are scoped to one battle. Effects may replace Fighter objects, so
// use their stable IDs. Only the existing support meter survives a checkpoint.
const orders = new WeakMap();
export const FOCUS_SECONDS = 6;
export const FOLLOW_SECONDS = 1.5;
export const FOLLOW_SUPPORT = 5;

function eligible(f) {
  return f?.side === "zombie" && f.hp > 0 && f.combatReady === true
    && f.targetable !== false && !f.gateEntering && !f.contained;
}

export function focusTapTarget(fighters, point, heightFor, scale = 1) {
  let best = null;
  let score = Infinity;
  for (const f of fighters) {
    if (!eligible(f)) continue;
    const h = heightFor(f);
    const reach = Math.max(22 / Math.max(.35, scale), Math.min(h * .34, 54));
    const dx = Math.abs(f.x - point.x);
    const dy = Math.abs(f.y - h * .48 - point.y);
    // Prefer the torso actually touched over the padded edges of a neighbour.
    if (dx > reach || dy > Math.max(reach, h * .53)) continue;
    const distance = dx * dx + dy * dy * .6;
    if (distance < score || (distance === score && f.y > best.y)) {
      best = f;
      score = distance;
    }
  }
  return best;
}

export function focusedEnemyId(world) {
  const order = orders.get(world);
  if (!order?.lock || world.over || world.time >= order.lock.until) return null;
  return order.lock.id;
}

// The animation rig faces right in its local coordinates and is mirrored
// at draw time. Resolve the impulse in that space, even on a rear attack.
export function teamImpactSample(sample, world, actor, facing) {
  if (sample?.requestedState !== "hit-heavy") return sample;
  const hit = orders.get(world)?.impact;
  if (!hit || hit.id !== actor.id || !(actor.hp > 0)) return sample;
  const age = world.time - hit.at;
  if (age < 0 || age >= .22) return sample;
  return { ...sample, teamImpact: { progress: age / .22, direction: facing === "left" ? -hit.direction : hit.direction } };
}

export function toggleFocusFire(world, target) {
  if (!world.running || world.paused || world.over || !world.definition?.missionConfig?.v100StageNumber
      || world.survivalRun || !eligible(target)) return null;
  let order = orders.get(world);
  if (!order) {
    order = { paid: new Set(), lock: null, impact: null };
    orders.set(world, order);
  }
  if (target.id === focusedEnemyId(world)) {
    order.lock = null;
    return "cancel";
  }
  order.lock = { id: target.id, since: world.time, until: world.time + FOCUS_SECONDS, lead: null };
  return "focus";
}

// Call on applied damage, never when choosing a target, firing or playing FX.
// A burst, a splash and an ability from one fighter cannot form a pair.
export function creditFocusedHit(world, victim, sourceId, damage, heightFor) {
  if (!(damage > 0) || victim.side !== "zombie" || victim.id !== focusedEnemyId(world)
      || world.paused || !world.running || victim.contained) return null;
  const order = orders.get(world);
  if (order.paid.has(victim.id)) return null;
  const source = world.fighters.find(f => f.id === sourceId && f.side === "human");
  if (!source) return null;
  const lock = order.lock;
  const previous = lock.lead;
  const now = world.time;
  if (!previous || previous.id === sourceId || now - previous.at > FOLLOW_SECONDS) {
    lock.lead = { id: sourceId, at: now, x: source.x };
    return null;
  }
  order.paid.add(victim.id);
  const amount = Math.min(FOLLOW_SUPPORT, Math.max(0, SUPPORT_GAUGE_MAX - world.supportGauge));
  world.supportGauge += amount;
  const impact = { at: now, x: victim.x, y: victim.y - heightFor(victim) * .48,
    id: victim.id, first: previous.id, second: sourceId, amount,
    direction: Math.sign(victim.x - source.x) || Math.sign(victim.x - previous.x) || 1 };
  order.impact = impact;
  lock.lead = null;
  return impact;
}

export function focusFireView(world) {
  const order = orders.get(world);
  if (!order) return null;
  const id = focusedEnemyId(world);
  const target = id === null ? null : world.fighters.find(f => f.id === id && eligible(f));
  const impact = order.impact && world.time - order.impact.at < 1.15 ? order.impact : null;
  if (!target && !impact) return null;
  const lead = target && order.lock.lead;
  return {
    id: target?.id ?? null,
    age: target ? world.time - order.lock.since : 0,
    ready: lead ? Math.max(0, 1 - (world.time - lead.at) / FOLLOW_SECONDS) : 0,
    paid: target ? order.paid.has(id) : false,
    impact,
  };
}
