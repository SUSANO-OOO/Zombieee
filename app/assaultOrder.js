import { WORLD_GEOMETRY } from "./gameRules.js";

export const ASSAULT_ORDER = Object.freeze({ cost: 25, seconds: 5, multiplier: 3 });

export function assaultOrderView(game) {
  if (!game.running || game.over || game.baseHp <= 0 || !game.barricadeVulnerable || game.barricadeHp <= 0) return null;
  if (game.assaultUntil != null) {
    const seconds = Math.ceil(game.assaultUntil - game.time);
    return seconds > 0 ? { ready: false, seconds } : null;
  }

  const { definition, fighters } = game;
  // Special objectives with an initially open base or an armory key have their own controls.
  if (definition.operationCategory !== "campaign" || definition.missionType !== "assault"
    || !definition.missionConfig.v100StageNumber || definition.enemyBaseMode !== "target"
    || definition.startsEnemyBaseVulnerable || definition.missionConfig.armoryKey
    || definition.bossEnemyKind || game.researchCoreTargets || game.survivalRun
    || game.eventIndex !== definition.timeline.length || game.enemySpawn.pending.length) return null;

  // Match the normal structure strike's reach. Don't spend the order on an empty road.
  if (fighters.some(f => f.side === "zombie" && f.hp > 0)
    || !fighters.some(f => f.side === "human" && f.hp > 0 && f.combatReady
      && WORLD_GEOMETRY.enemyBase.attackX - f.x <= f.range + 10)) return null;
  return { ready: !game.paused && game.energy >= ASSAULT_ORDER.cost, seconds: 0 };
}

export function issueAssaultOrder(game) {
  if (!assaultOrderView(game)?.ready) return false;
  game.energy -= ASSAULT_ORDER.cost;
  game.assaultUntil = game.time + ASSAULT_ORDER.seconds;
  return true;
}

// Applied at the start of a normal attack, before splitting projectiles.
// Damage, attribution and impact still go through the original weapon paths.
export function assaultDamage(game, damage) {
  return game.time < game.assaultUntil ? damage * ASSAULT_ORDER.multiplier : damage;
}
