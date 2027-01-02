import {
  canAcquireCombatTarget,
  canNormalAttackTarget,
  combatHitboxesOverlap,
  isMayoBossFlankTarget,
  normalAttackReach,
} from "./combatLifecycle.js";
import { SURVIVAL_DEFENSE_FRONT } from "./survivalBattleRuntime.js";

export const ALLY_AI_INTENTS = Object.freeze({
  HOLD_POSITION: "hold-position",
  HOLD_DEFENSE: "hold-defense",
  RETURN_TO_DEFENSE: "return-to-defense",
  ADVANCE_DEFENSE_LINE: "advance-defense-line",
  HOLD_DEFENSE_LINE: "hold-defense-line",
  INTERCEPT_ENEMY: "intercept-enemy",
  HOLD_RANGE: "hold-range",
  ADVANCE_OBJECTIVE: "advance-objective",
  ATTACK_OBJECTIVE: "attack-objective",
});

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const nonNegative = (value, fallback = 0) => Math.max(0, finite(value, fallback));

function claimCount(claims, targetId) {
  if (claims instanceof Map) return nonNegative(claims.get(targetId));
  if (claims && typeof claims === "object") return nonNegative(claims[targetId]);
  return 0;
}

function defenseAnchorFor(defenseAnchor, lane, fallback) {
  if (Number.isFinite(defenseAnchor)) return defenseAnchor;
  if (defenseAnchor instanceof Map) return finite(defenseAnchor.get(lane), fallback);
  if (defenseAnchor && typeof defenseAnchor === "object") return finite(defenseAnchor[lane], fallback);
  return fallback;
}

function laneMatches(unitLane, targetLane) {
  return unitLane === undefined || targetLane === undefined || unitLane === targetLane;
}

function validLane(value) {
  return Number.isInteger(value) && value >= 0 && value <= 2;
}

export function mayoBossFlankLane({
  unitId,
  unitLane,
  assignedLane,
  bossLane,
} = {}) {
  if (!validLane(bossLane)) return validLane(assignedLane) ? assignedLane : validLane(unitLane) ? unitLane : 1;
  const flanks = [bossLane - 1, bossLane + 1].filter(validLane);
  if (flanks.includes(unitLane)) return unitLane;
  if (flanks.includes(assignedLane)) return assignedLane;
  if (flanks.length === 1) return flanks[0];
  const stableKey = String(unitId ?? "");
  const parity = [...stableKey].reduce((sum, character) => sum + character.codePointAt(0), 0) % flanks.length;
  return flanks[parity];
}

function assignedLaneFor(unit, assignedLane) {
  for (const candidate of [assignedLane, unit?.assignedLane, unit?.anchorLane, unit?.lane]) {
    if (validLane(candidate)) return candidate;
  }
  return 1;
}

export function destinationWithinRange({
  fromX,
  targetX,
  attackRange = 0,
  contactRange = 24,
  rangePadding = 10,
  ranged,
  meleeThreshold = 64,
  targetRadius = 0,
  verticalDistance = 0,
} = {}) {
  const origin = finite(fromX);
  const target = finite(targetX, origin);
  const range = nonNegative(attackRange);
  const contact = nonNegative(contactRange, 24);
  const isRanged = typeof ranged === "boolean" ? ranged : range > meleeThreshold;
  const padding = nonNegative(rangePadding, 10);
  const bufferedReach = Math.max(contact, range + nonNegative(targetRadius) - padding);
  const vertical = nonNegative(verticalDistance);
  const horizontalReach = vertical > 0
    ? Math.sqrt(Math.max(0, bufferedReach * bufferedReach - vertical * vertical))
    : bufferedReach;
  const standOff = isRanged ? horizontalReach : Math.min(contact, horizontalReach);
  if (Math.abs(target - origin) <= standOff) return origin;
  const direction = Math.sign(target - origin) || 1;
  return target - direction * standOff;
}

function movementWithDeadband({ currentX, desiredX, previousIntent, deadband }) {
  const delta = desiredX - currentX;
  const band = nonNegative(deadband, 8);
  if (Math.abs(delta) <= band) {
    return { destinationX: currentX, desiredX, moveDirection: 0, reached: true, deadbandHeld: true };
  }
  const direction = Math.sign(delta);
  const previousDirection = finite(previousIntent?.moveDirection);
  const previousDestination = finite(previousIntent?.desiredX ?? previousIntent?.destinationX, desiredX);
  const smallReversal = previousDirection !== 0
    && direction !== previousDirection
    && Math.abs(desiredX - previousDestination) <= band * 2;
  if (smallReversal) {
    return { destinationX: currentX, desiredX, moveDirection: 0, reached: false, deadbandHeld: true };
  }
  return { destinationX: desiredX, desiredX, moveDirection: direction, reached: false, deadbandHeld: false };
}

function resultForDestination({
  intent,
  reachedIntent,
  reason,
  unitX,
  desiredX,
  previousIntent,
  deadband,
  target = null,
  assignedLane,
  destinationLane = assignedLane,
  destinationY = null,
  claimGranted = false,
  takuyaDefeated = false,
  attackable = false,
  overlapping = false,
  blocksPath = false,
  emergencyDefense = false,
  precisionApproach = false,
}) {
  const movement = movementWithDeadband({ currentX: unitX, desiredX, previousIntent, deadband });
  const targetId = target?.id ?? null;
  const previousTargetId = previousIntent?.targetId ?? null;
  return Object.freeze({
    intent: movement.reached ? reachedIntent : intent,
    reason,
    targetId,
    destinationX: movement.destinationX,
    desiredX: movement.desiredX,
    assignedLane,
    destinationLane: validLane(destinationLane) ? destinationLane : assignedLane,
    destinationY,
    moveDirection: movement.moveDirection,
    reached: movement.reached,
    deadbandHeld: movement.deadbandHeld,
    claimGranted,
    attackable,
    overlapping,
    blocksPath,
    emergencyDefense,
    precisionApproach,
    releaseTarget: Boolean(previousTargetId && previousTargetId !== targetId),
    reassess: Boolean(takuyaDefeated && previousTargetId),
  });
}

function liveEnemies(enemies) {
  return (Array.isArray(enemies) ? enemies : []).filter((enemy) => enemy
    && enemy.id !== undefined
    && Number.isFinite(enemy.x)
    && enemy.alive !== false
    && !(Number.isFinite(enemy.hp) && enemy.hp <= 0));
}

function normalizedCombatants(unit, enemy) {
  const attacker = {
    ...unit,
    side: unit.side ?? "human",
    range: unit.attackRange ?? unit.range,
    allowAdjacentLaneTargets: unit.allowAdjacentLaneTargets ?? unit.ranged === true,
  };
  const target = {
    ...enemy,
    side: enemy.side ?? "zombie",
  };
  if (!Number.isFinite(target.y)
    && Number.isFinite(attacker.y)
    && Number.isFinite(enemy.verticalDistance)) {
    target.y = attacker.y + nonNegative(enemy.verticalDistance);
  }
  return { attacker, target };
}

function selectEnemy({
  enemies,
  unit,
  missionType,
  claims,
  previousIntent,
  defenseLimit,
  localThreatRadius,
  maxPursuersPerEnemy,
  hasLineOfSight,
}) {
  const candidates = [];
  for (const enemy of liveEnemies(enemies)) {
    const attackingCrawler = enemy.attackingCrawler === true;
    const threatensBase = enemy.threatensBase === true;
    const urgentDefense = attackingCrawler || threatensBase;
    const sameLane = laneMatches(unit.lane, enemy.lane);
    const defenseLane = attackingCrawler && validLane(enemy.assignedLane)
      ? enemy.assignedLane
      : enemy.lane;
    const assignedLaneThreat = urgentDefense
      && validLane(unit.assignedLane)
      && unit.assignedLane === defenseLane;
    const { attacker, target } = normalizedCombatants(unit, enemy);
    const acquisitionAttacker = assignedLaneThreat && !sameLane
      ? { ...attacker, lane: unit.assignedLane }
      : attacker;
    const acquisitionTarget = assignedLaneThreat && !sameLane
      ? { ...target, lane: defenseLane }
      : target;
    const laneEligible = canAcquireCombatTarget({
      attacker: acquisitionAttacker,
      target: acquisitionTarget,
      hasLineOfSight,
    });
    if (!laneEligible) continue;
    const distance = Math.abs(enemy.x - unit.x);
    const attackable = canNormalAttackTarget({ attacker, target, hasLineOfSight });
    const overlapping = enemy.hitboxOverlapping === true || combatHitboxesOverlap({
      left: attacker,
      right: target,
    });
    const contact = enemy.inContact === true
      || overlapping
      || (unit.ranged !== true && attackable);
    const blocksPath = enemy.blocksPath === true || enemy.pathBlocking === true;
    const local = sameLane && distance <= localThreatRadius;
    const claimed = claimCount(claims, enemy.id);
    const isPrevious = previousIntent?.targetId === enemy.id;
    const retaliation = enemy.strikingSelf === true;
    const coveringFire = enemy.strikingAlly === true && attackable;
    const hardEngagement = contact || blocksPath || attackable;
    const emergencyCapacity = Math.max(1, Math.floor(nonNegative(
      enemy.crawlerDefenseCapacity,
      maxPursuersPerEnemy,
    )));
    // A guard can be locked on to the last spitter without ever reaching
    // it past the survival line. Let an adjacent shooter close the gap.
    // Only the actual position above determines whether this shot can fire.
    const finishAtLine = missionType === "survival" && enemies.length === 1
      && unit.ranged && !sameLane && !enemy.boss && enemy.combatReady === true
      && enemy.x > SURVIVAL_DEFENSE_FRONT.pursuitLimitX && claimed >= maxPursuersPerEnemy
      && canNormalAttackTarget({
        attacker: { ...attacker, x: SURVIVAL_DEFENSE_FRONT.pursuitLimitX }, target, hasLineOfSight,
      });
    const claimAvailable = urgentDefense
      ? contact || retaliation || coveringFire || isPrevious || claimed < emergencyCapacity
      : hardEngagement || local || isPrevious || claimed < maxPursuersPerEnemy || finishAtLine;
    // The perimeter belongs to the defended position, not to a moving pursuer.
    // Ranged defenders can still fire across it from a legal firing position.
    const threateningDefense = missionType !== 'timed-defense' || urgentDefense || contact || attackable
      || enemy.x <= defenseLimit
      || canNormalAttackTarget({attacker:{...attacker,x:defenseLimit},target,hasLineOfSight});
    const eligible = missionType === "timed-defense"
      ? threateningDefense && claimAvailable
      : claimAvailable;
    if (!eligible) continue;
    candidates.push({
      enemy,
      local,
      sameLane,
      distance,
      claimed,
      isPrevious,
      attackingCrawler,
      threatensBase,
      urgentDefense,
      retaliation,
      coveringFire,
      // A field order breaks ordinary target preference. It must never
      // pull a fighter past an immediate threat or make an illegal shot.
      focused: enemy.focused === true && attackable,
      attackable,
      overlapping,
      contact,
      blocksPath,
      baseThreatDistance: nonNegative(enemy.baseThreatDistance, enemy.x),
      priority: finite(enemy.priorityScore ?? enemy.priority),
    });
  }
  candidates.sort((left, right) => Number(right.attackingCrawler) - Number(left.attackingCrawler)
    || Number(right.retaliation && right.attackable) - Number(left.retaliation && left.attackable)
    || Number(right.coveringFire) - Number(left.coveringFire)
    || Number(right.urgentDefense) - Number(left.urgentDefense)
    || (left.urgentDefense && right.urgentDefense
      ? left.baseThreatDistance - right.baseThreatDistance
      : 0)
    || Number(right.overlapping) - Number(left.overlapping)
    || Number(right.contact) - Number(left.contact)
    || Number(right.focused) - Number(left.focused)
    || Number(right.blocksPath) - Number(left.blocksPath)
    || Number(right.attackable) - Number(left.attackable)
    || Number(right.retaliation) - Number(left.retaliation)
    || Number(right.local) - Number(left.local)
    || Number(right.isPrevious) - Number(left.isPrevious)
    || right.priority - left.priority
    || Number(right.sameLane) - Number(left.sameLane)
    || left.distance - right.distance
    || String(left.enemy.id).localeCompare(String(right.enemy.id)));
  return candidates[0] ?? null;
}

// Numeric wind-up targets have already passed the battle loop's reach,
// stun and line-of-sight checks. A route choice alone is not an attack.
export function allyCoverReason(unit, enemy, livingById, now) {
  const windupId = enemy.attackWindupTargetId;
  const windup = typeof windupId === "number" && windupId === enemy.targetId
    ? livingById.get(windupId) : null;
  const strike = enemy.recentStrike;
  const age = strike ? now - strike.time : Infinity;
  const victim = age >= 0 && age <= 2 ? livingById.get(strike.victimId) : null;
  if (windup?.id === unit.id || victim?.id === unit.id) return "self";
  if ((windup && windup.hp > 0 && Math.hypot(unit.x - windup.x, unit.y - windup.y) <= 160)
    || (victim && victim.hp > 0 && Math.hypot(unit.x - victim.x, unit.y - victim.y) <= 160)) return "ally";

  // Don't turn around mid-rescue on a lethal hit. Only the fighter already
  // closing in can finish the last step, still subject to normal attack rules.
  if (age >= 0 && age <= .8 && (!victim || victim.hp <= 0)
    && unit.targetId === enemy.id && unit.lane === enemy.lane && unit.range <= 64
    && Math.hypot(unit.x - enemy.x, unit.y - enemy.y) <= normalAttackReach(unit, enemy) + 24) return "ally";
  return null;
}

// During the first assault phase the objective is a staging line, not a
// structure to shoot at. Use the clear interval to get a pair into position.
// Incoming silhouettes still have no lock, collision or damage privileges.
export function canRegroupAtAdvanceLine(game) {
  if (game.phase !== 1 || game.definition.missionType !== "assault"
    || !game.definition.missionConfig?.v100StageNumber || game.definition.bossEnemyKind
    || game.barricadeVulnerable || !(game.kills > 0)) return false;
  let ready = 0;
  for (const fighter of game.fighters) {
    if (!(fighter.hp > 0) || !fighter.combatReady) continue;
    if (fighter.side === "zombie") return false;
    if (fighter.side === "human" && !(fighter.stunned > 0)) ready++;
  }
  return ready >= 2;
}

export function decideAllyIntent({
  missionType = "assault",
  unit = {},
  enemies = [],
  incomingBoss = null,
  objective = null,
  defenseAnchor = null,
  forwardAnchor = null,
  assignedLane,
  claims = {},
  previousIntent = null,
  laneTransitioning = false,
  takuyaDefeated = false,
  maxPursuersPerEnemy = 2,
  localThreatRadius = 150,
  defenseLeash = 220,
  deadband = 8,
  contactRange = 24,
  rangePadding = 10,
  hasLineOfSight,
} = {}) {
  const unitX = finite(unit.x);
  const objectiveX = Number.isFinite(objective) ? objective : finite(objective?.x, NaN);
  const objectiveActive = Number.isFinite(objectiveX) && objective?.active !== false;
  const deploymentLane = assignedLaneFor(unit, assignedLane);
  const anchor = defenseAnchorFor(defenseAnchor, deploymentLane, unitX);
  const forward = defenseAnchorFor(forwardAnchor, deploymentLane, anchor);
  const defenseLimit = Math.max(forward, anchor + nonNegative(defenseLeash, 220));
  const normalizedClaimLimit = Math.max(1, Math.floor(nonNegative(maxPursuersPerEnemy, 2)));

  // TAKUYA's defeat invalidates the old lock, but it never suppresses living
  // stragglers or reinforcements. The next decision uses the current enemy set.
  const currentEnemies = liveEnemies(enemies);
  const urgentEnemies = currentEnemies.filter((enemy) => (
    enemy.attackingCrawler === true || enemy.threatensBase === true
  ));
  // The last enemy can be close enough but two lanes away. A free marksman
  // can help a teammate by stepping to center without changing the home lane.
  const last = currentEnemies.length === 1 ? currentEnemies[0] : null;
  // A defender may sidestep to cover a teammate under fire. A teammate's
  // target reservation alone must not pull a defender off their post.
  const defendAlly = missionType === "timed-defense" && last?.strikingAlly
    && !last.attackingCrawler && !last.threatensBase && unitX <= defenseLimit;
  const supportAcross = last && unit.ranged && unit.allowAdjacentLaneTargets
    && (missionType === "assault" || missionType === "boss-assault" || defendAlly)
    && validLane(last.lane) && Math.abs(last.lane - deploymentLane) === 2
    && (last.strikingAlly || last.strikingSelf || claimCount(claims, last.id) > 0);
  if (supportAcross && unit.lane === deploymentLane) {
    const { attacker, target } = normalizedCombatants(unit, last);
    // Check the present distance and sight line. This is only a move. The
    // real firing position must pass normal acquisition again after the step.
    if (canNormalAttackTarget({ attacker: { ...attacker, lane: 1 }, target, hasLineOfSight })) {
      return resultForDestination({
        intent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reachedIntent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reason: "step-to-cover",
        unitX, desiredX: unitX, previousIntent, deadband,
        assignedLane: deploymentLane, destinationLane: 1,
      });
    }
  }
  // A guard held still by Iron Wall during Omega's entrance can end up on
  // the far side of the boss. The gate is no help while Omega stands alone.
  const closeOnOmega = missionType === "boss-assault" && last?.kind === "takuya-omega"
    && last.combatReady === true && unit.ranged === false && unit.kind !== "mayo-chan"
    && validLane(last.lane) && Math.abs(last.lane - deploymentLane) === 1;
  // Don't walk past the last local fight to wait at the stronghold. A
  // teammate's lock lets a free melee ally start moving before the first hit.
  const engaged = last ? claimCount(claims, last.id) : 0;
  const supportLast = missionType === "assault" && last?.combatReady === true
    && !last.boss && !last.attackingCrawler && !last.threatensBase && unit.ranged === false
    && validLane(last.lane) && last.lane !== deploymentLane
    && engaged > 0 && (engaged < normalizedClaimLimit || previousIntent?.targetId === last.id)
    && Math.hypot(last.x - unitX, last.y - unit.y) <= localThreatRadius;
  const candidateEnemies = laneTransitioning
    ? currentEnemies.filter((enemy) => {
      if (urgentEnemies.includes(enemy) || enemy.strikingSelf) return true;
      if ((closeOnOmega || supportLast) && unit.lane === enemy.lane) return true;
      const { attacker, target } = normalizedCombatants(unit, enemy);
      if (supportAcross && unit.lane === 1 && canNormalAttackTarget({ attacker, target, hasLineOfSight })) return true;
      if (enemy.strikingAlly && (unit.ranged === false && enemy.lane === unit.lane
        || canNormalAttackTarget({ attacker, target, hasLineOfSight }))) return true;
      if (previousIntent?.targetId === enemy.id && isMayoBossFlankTarget(attacker, target)) return true;
      return enemy.hitboxOverlapping === true || combatHitboxesOverlap({ left: attacker, right: target });
    })
    : enemies;
  const selected = selectEnemy({
    enemies: candidateEnemies,
    unit: { ...unit, x: unitX, assignedLane: deploymentLane },
    missionType,
    claims,
    previousIntent,
    defenseLimit,
    localThreatRadius: nonNegative(localThreatRadius, 150),
    maxPursuersPerEnemy: normalizedClaimLimit,
    hasLineOfSight,
  });

  if ((closeOnOmega || supportLast) && !selected) {
    const { attacker, target } = normalizedCombatants(unit, last);
    // Move only. A lock still requires real contact or legal lane acquisition.
    if (canAcquireCombatTarget({ attacker: { ...attacker, lane: last.lane }, target, hasLineOfSight })) {
      return resultForDestination({
        intent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reachedIntent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reason: closeOnOmega ? "omega-intercept" : "cover-last-enemy",
        unitX, desiredX: destinationWithinRange({ fromX: unitX, targetX: last.x, attackRange: unit.range }),
        previousIntent, deadband, assignedLane: deploymentLane, destinationLane: last.lane,
      });
    }
  }

  // A free melee fighter can close on a nearby assailant in the next lane.
  // Move first. Normal target acquisition still owns the eventual strike.
  if (!unit.ranged && !selected?.urgentDefense && !selected?.attackable && !selected?.local
    && !selected?.blocksPath && !selected?.overlapping) {
    const rescue = currentEnemies.find(enemy =>
      (enemy.strikingSelf || enemy.strikingAlly)
      && enemy.combatReady !== false && enemy.targetable !== false
      && Math.abs(enemy.lane - unit.lane) === 1
      && Math.abs(enemy.x - unitX) <= 125
      && Math.hypot(enemy.x - unitX, enemy.y - unit.y) <= 155
      && (missionType !== "timed-defense" || enemy.x <= defenseLimit)
      && claimCount(claims, enemy.id) < normalizedClaimLimit);
    if (rescue) {
      return resultForDestination({
        intent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reachedIntent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
        reason: "cover-adjacent-ally",
        unitX,
        desiredX: destinationWithinRange({ fromX: unitX, targetX: rescue.x, attackRange: unit.range }),
        previousIntent,
        deadband,
        assignedLane: deploymentLane,
        destinationLane: rescue.lane,
      });
    }
  }

  if (selected) {
    const selectedLane = selected.attackingCrawler && validLane(selected.enemy.assignedLane)
      ? selected.enemy.assignedLane
      : validLane(selected.enemy.lane)
        ? selected.enemy.lane
        : deploymentLane;
    const destinationLane = unit.kind === "mayo-chan" && selected.enemy.boss === true
      ? mayoBossFlankLane({
        unitId: unit.id,
        unitLane: unit.lane,
        assignedLane: deploymentLane,
        bossLane: selectedLane,
      })
      : selectedLane;
    // Stop on the boss's side within real melee reach, not at the next lane's
    // center (70px away, beyond Mayo's 22px attack plus the boss body radius).
    const destinationY = unit.kind === "mayo-chan" && selected.enemy.boss === true
      && Number.isFinite(selected.enemy.y)
      ? selected.enemy.y + Math.sign(destinationLane - selectedLane)
        * Math.max(0, finite(unit.attackRange ?? unit.range) + finite(selected.enemy.bodyRadius) - rangePadding) * .9
      : null;
    const verticalDistance = destinationY !== null
      ? Math.abs(destinationY - selected.enemy.y)
      : Number.isFinite(selected.enemy.verticalDistance)
      ? selected.enemy.verticalDistance
      : Number.isFinite(unit.y) && Number.isFinite(selected.enemy.y)
        ? Math.abs(unit.y - selected.enemy.y)
        : 0;
    const approachX = selected.attackable || selected.overlapping
      ? unitX
      : destinationWithinRange({
        fromX: unitX,
        targetX: selected.enemy.x,
        attackRange: unit.attackRange ?? unit.range,
        contactRange: unit.contactRange ?? contactRange,
        rangePadding,
        ranged: unit.ranged,
        targetRadius: selected.enemy.bodyRadius,
        verticalDistance,
      });
    const perimeterClamped = missionType === 'timed-defense' && !selected.urgentDefense
      && !selected.attackable && !selected.overlapping && approachX > defenseLimit;
    const desiredX = perimeterClamped ? defenseLimit : approachX;
    return resultForDestination({
      intent: ALLY_AI_INTENTS.INTERCEPT_ENEMY,
      reachedIntent: ALLY_AI_INTENTS.HOLD_RANGE,
      reason: selected.urgentDefense
        ? "crawler-under-attack"
        : selected.overlapping
          ? "hitbox-overlap"
          : selected.contact
            ? "contact-enemy"
            : selected.blocksPath
              ? "path-blocker"
              : selected.attackable
                ? "attackable-enemy"
        : selected.local
          ? "local-threat"
          : selected.isPrevious
            ? "retain-target"
            : "claim-available",
      unitX,
      desiredX,
      previousIntent,
      // Clamping can consume the normal range padding. Finish the short step
      // into real reach instead of holding a few pixels outside it forever.
      deadband: perimeterClamped ? 0 : deadband,
      precisionApproach: perimeterClamped,
      target: selected.enemy,
      assignedLane: deploymentLane,
      destinationLane,
      destinationY,
      claimGranted: !selected.local
        && !selected.isPrevious
        && !selected.urgentDefense
        && !selected.contact
        && !selected.blocksPath
        && !selected.attackable,
      takuyaDefeated,
      attackable: selected.attackable,
      overlapping: selected.overlapping,
      blocksPath: selected.blocksPath,
      emergencyDefense: selected.attackingCrawler,
    });
  }

  if (missionType === "timed-defense") {
    return resultForDestination({
      intent: forward > anchor ? ALLY_AI_INTENTS.ADVANCE_DEFENSE_LINE : ALLY_AI_INTENTS.RETURN_TO_DEFENSE,
      reachedIntent: forward > anchor ? ALLY_AI_INTENTS.HOLD_DEFENSE_LINE : ALLY_AI_INTENTS.HOLD_DEFENSE,
      reason: forward > anchor ? "front-clear" : "defense-anchor",
      unitX,
      desiredX: forward,
      previousIntent,
      deadband,
      assignedLane: deploymentLane,
      destinationLane: deploymentLane,
      takuyaDefeated,
    });
  }

  // Omega's entry ends behind the normal advance line. During the warning
  // screen his leading edge without locking or shooting an entering fighter.
  if (missionType === "boss-assault" && !currentEnemies.length
    && incomingBoss?.kind === "takuya-omega" && incomingBoss.hp > 0
    && incomingBoss.gateEntering && incomingBoss.combatReady === false
    && Number.isFinite(incomingBoss.combatReadyX) && incomingBoss.bodyRadius > 0) {
    const front = incomingBoss.combatReadyX - incomingBoss.bodyRadius;
    const desiredX = destinationWithinRange({
      fromX: 0, targetX: front, attackRange: unit.attackRange ?? unit.range,
      contactRange, rangePadding, ranged: unit.ranged,
    });
    return resultForDestination({
      intent: ALLY_AI_INTENTS.RETURN_TO_DEFENSE,
      reachedIntent: ALLY_AI_INTENTS.HOLD_DEFENSE_LINE,
      reason: "omega-entry", unitX, desiredX, previousIntent, deadband,
      assignedLane: deploymentLane,
    });
  }

  if (objectiveActive && objective.regroup && !currentEnemies.length && unit.ranged
    && unit.kind !== "medic" && objectiveX > unitX) {
    return resultForDestination({
      intent: ALLY_AI_INTENTS.ADVANCE_OBJECTIVE,
      reachedIntent: ALLY_AI_INTENTS.HOLD_DEFENSE_LINE,
      reason: "regroup-on-clear", unitX, desiredX: objectiveX,
      previousIntent, deadband, assignedLane: deploymentLane,
    });
  }

  if (objectiveActive) {
    const desiredX = destinationWithinRange({
      fromX: unitX,
      targetX: objectiveX,
      attackRange: unit.attackRange ?? unit.range,
      contactRange: unit.contactRange ?? contactRange,
      rangePadding,
      ranged: unit.ranged,
    });
    const farEnemiesExist = liveEnemies(enemies).length > 0;
    return resultForDestination({
      intent: ALLY_AI_INTENTS.ADVANCE_OBJECTIVE,
      reachedIntent: ALLY_AI_INTENTS.ATTACK_OBJECTIVE,
      reason: takuyaDefeated && !farEnemiesExist
        ? "takuya-defeated-objective"
        : farEnemiesExist
          ? takuyaDefeated
            ? "post-takuya-claim-limit"
            : "objective-after-claim-limit"
          : "objective-no-enemy",
      unitX,
      desiredX,
      previousIntent,
      deadband,
      assignedLane: deploymentLane,
      destinationLane: deploymentLane,
      takuyaDefeated,
    });
  }

  return Object.freeze({
    intent: ALLY_AI_INTENTS.HOLD_POSITION,
    reason: "no-valid-target",
    targetId: null,
    destinationX: unitX,
    desiredX: unitX,
    assignedLane: deploymentLane,
    destinationLane: deploymentLane,
    destinationY: null,
    moveDirection: 0,
    reached: true,
    deadbandHeld: true,
    claimGranted: false,
    attackable: false,
    overlapping: false,
    blocksPath: false,
    emergencyDefense: false,
    releaseTarget: Boolean(previousIntent?.targetId),
    reassess: Boolean(takuyaDefeated && previousIntent?.targetId),
  });
}
