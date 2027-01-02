import { COMMAND_MAX, SUPPORT_GAUGE_MAX, WORLD_GEOMETRY } from "./gameRules.js";
import { manualAbilityCheckpointCooldown } from "./manualAbilities.js";
import { survivalUpgradeEffects } from "./survivalBattleRuntime.js";
import { v100FormationCombatKinds } from "./v100BattleAdapter.js";
import { V100_FORMATION_MAX_SLOTS } from "./v100Registry.js";

const lane = value => value === 0 || value === 1 || value === 2;
const bounded = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const seconds = value => bounded(value, 3600);

// One small record per living fighter, separate from the per-frame run.
// Never carry IDs, targets, projectiles or active attacks across a reload.
export function captureV100SurvivalSquad(game) {
  const run = game.survivalRun;
  if (run?.modePolicy !== "v100") return null;
  const multiplier = survivalUpgradeEffects(run).redeployMultiplier;
  const members = game.fighters.filter(f => f.side === "human" && f.hp > 0 && !f.mayoRetreat)
    .map(f => ({
      kind: f.kind, hp: f.hp, lane: f.lane, anchorLane: f.anchorLane ?? f.lane, x: f.x,
      entering: Boolean(f.gateEntering), cooldown: Math.max(0, f.cooldown),
      supportCooldown: Math.max(0, f.supportCooldown), manualCooldown: manualAbilityCheckpointCooldown(f.manualAbility),
    }));
  // Store unscaled time so a later choice of rapid redeployment applies once.
  const redeploy = Object.fromEntries(game.formationKinds.map(kind => [kind, (game.deployCooldowns[kind] ?? 0) / multiplier]));
  return { runId: run.runId, wave: run.lastCompletedWave, energy: game.energy, scrap: game.scrap,
    supportGauge: game.supportGauge, members, queue: [...game.deployQueue], redeploy };
}

// Ignore an absent, stale or invalid optional squad without losing the
// underlying run, earned equipment, receipts or the pending upgrade choice.
export function readV100SurvivalSquad(raw, run) {
  if (!raw || !run || run.modePolicy !== "v100" || raw.runId !== run.runId
      || raw.wave !== run.lastCompletedWave || raw.wave < run.startWave
      || run.checkpointRewards.at(-1)?.checkpointWave !== raw.wave
      || !Array.isArray(raw.members) || !Array.isArray(raw.queue) || raw.queue.length > 3
      || raw.members.length + raw.queue.length > V100_FORMATION_MAX_SLOTS
      || !bounded(raw.energy, COMMAND_MAX) || !bounded(raw.scrap, Number.MAX_SAFE_INTEGER)
      || !bounded(raw.supportGauge, SUPPORT_GAUGE_MAX)) return null;
  const allowed = new Set(v100FormationCombatKinds(run.formation.unitIds));
  if (raw.queue.some(kind => !allowed.has(kind))) return null;
  const members = [];
  for (const member of raw.members) {
    if (!member || !allowed.has(member.kind) || !lane(member.lane) || !lane(member.anchorLane)
        || !Number.isFinite(member.hp) || member.hp <= 0 || !Number.isFinite(member.x)
        || typeof member.entering !== "boolean" || !seconds(member.cooldown)
        || !seconds(member.supportCooldown) || !seconds(member.manualCooldown)) return null;
    const { kind, hp, lane: currentLane, anchorLane, x, entering, cooldown, supportCooldown, manualCooldown } = member;
    members.push({ kind, hp, lane: currentLane, anchorLane, entering, cooldown, supportCooldown, manualCooldown,
      x: Math.min(WORLD_GEOMETRY.enemyBase.attackX, Math.max(WORLD_GEOMETRY.baseX, x)) });
  }
  const redeploy = {};
  for (const kind of allowed) {
    if (!seconds(raw.redeploy?.[kind])) return null;
    redeploy[kind] = raw.redeploy[kind];
  }
  return { runId: run.runId, wave: raw.wave, energy: raw.energy, scrap: raw.scrap,
    supportGauge: raw.supportGauge, members, queue: [...raw.queue], redeploy };
}
