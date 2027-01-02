import { SUPPORT_GAUGE_MAX } from "./gameRules.js";
import { SURVIVAL_RUN_PHASES } from "./survival.js";
import { isKuromeClone } from "./kuromeBoss.js";
import { v104ContactIsHard } from "./v104CombatAudio.js";
import { rememberTeamImpact } from "./v177HitReaction.js";

// Effects may replace fighters and the run snapshot every tick. Track stable
// IDs within one wave. Only the existing support meter survives a checkpoint.
const orders = new WeakMap();
export const FOCUS_SECONDS = 6;
export const FOLLOW_SECONDS = 1.5;
export const FOLLOW_SUPPORT = 5;

export function supportsFocusFire(world) {
  const run = world.survivalRun;
  if (!run) return Boolean(world.definition?.missionConfig?.v100StageNumber);
  return run.modePolicy === "v100" && run.phase === SURVIVAL_RUN_PHASES.IN_WAVE;
}

function currentOrder(world) {
  const order = orders.get(world);
  if (!order) return null;
  const run = world.survivalRun;
  if (order.runId !== run?.runId || order.wave !== run?.currentWave
      || (run && !supportsFocusFire(world))) return null;
  return order;
}

function eligible(f) {
  return f?.side === "zombie" && f.hp > 0 && f.combatReady === true
    && f.targetable !== false && !f.gateEntering && !f.contained;
}

// Protect the torso a player sees. Touch browsers can snap a tap beside a
// disabled button into its transparent padding, even with a smaller glyph.
export function focusOrderAreas(fighters, heightFor, { scale, offsetX, offsetY }) {
  const areas = [];
  for (const f of fighters) {
    if (!eligible(f)) continue;
    const height = heightFor(f) * scale;
    const y = offsetY + f.y * scale - height * .48;
    const half = Math.max(16, Math.min(36, height * .32));
    areas.push({ x: offsetX + f.x * scale - 12, y: y - half, width: 24, height: 2 * half });
  }
  return areas;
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
  const order = currentOrder(world);
  if (!order?.lock || world.over || world.time >= order.lock.until) return null;
  return order.lock.id;
}

// The animation rig faces right in its local coordinates and is mirrored
// at draw time. Resolve the impulse in that space, even on a rear attack.
export function teamImpactSample(sample, world, actor, facing) {
  if (sample?.requestedState !== "hit-heavy") return sample;
  const hit = currentOrder(world)?.impact;
  if (!hit || hit.id !== actor.id || !(actor.hp > 0)) return sample;
  const age = world.time - hit.at;
  if (age < 0 || age >= .22) return sample;
  return { ...sample, teamImpact: { progress: age / .22, direction: facing === "left" ? -hit.direction : hit.direction } };
}

export function toggleFocusFire(world, target) {
  if (!world.running || world.paused || world.over || !supportsFocusFire(world) || !eligible(target)) return null;
  let order = currentOrder(world);
  if (!order) {
    order = { runId: world.survivalRun?.runId, wave: world.survivalRun?.currentWave,
      paid: new Set(), lock: null, impact: null };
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

export function createFocusContact(heightFor, playCue) {
  return (world, target, sourceId, damage) => {
    if (target.id !== focusedEnemyId(world) || isKuromeClone(target)) return;
    const hit = creditFocusedHit(world, target, sourceId, damage, heightFor);
    if (!hit) return;
    rememberTeamImpact(target, world);
    const hard = v104ContactIsHard(target.kind);
    playCue(hard ? "v104-armor-hit" : "v100-body-fall", hit.x, {
      volume: .82, playbackRate: hard ? .81 : .92, durationSeconds: .26, priority: 79,
      cooldownMs: 120, instanceKey: "focus-body", maxInstances: 1 });
    playCue("v100-story-glass", hit.x, { volume: .8, playbackRate: 1.32, priority: 81,
      cooldownMs: 120, instanceKey: "focus-break", maxInstances: 1 });
  };
}

export function focusFireView(world) {
  const order = currentOrder(world);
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
