import { deepFreeze } from "./content/freeze.js";
import { ENEMY_CONTENT } from "./content/enemyCatalog.js";

export const MANUAL_ABILITY_REGISTRY = deepFreeze({
  brawler: {
    unitId: "unit-paisen",
    displayName: "気合拳波",
    summary: "拳波を放ち、最初に当たった敵へ大打撃。周囲の敵も押し戻す。",
    iconMotif: "fist-wave",
    runtimeStatus: "integrated",
    cooldownSeconds: 12,
    windupSeconds: .26,
    recoverySeconds: .52,
    range: 150,
    impactDamage: 280,
    hitCount: 1,
    projectileSpeed: 540,
    projectileRadius: 8,
    finalKnockback: 19,
    finalKnockbackRadius: 82,
  },
  scout: {
    unitId: "unit-hachi",
    displayName: "疾駆迎撃",
    summary: "足の速い敵や、突破してくる敵を迎え撃つ。駆け寄ってバールでひるませる。",
    iconMotif: "crowbar-dash",
    runtimeStatus: "integrated",
    cooldownSeconds: 13,
    windupSeconds: .24,
    recoverySeconds: .14,
    maxRange: 300,
    impactDamage: 58,
    stunSeconds: 1.2,
    stopDistance: 34,
  },
  ranger: {
    unitId: "unit-mizuchi",
    displayName: "精密排除",
    summary: "遠くの射手や手強い敵に狙いを定め、強力な貫通射撃を放つ。",
    iconMotif: "rifle-crosshair",
    runtimeStatus: "integrated",
    cooldownSeconds: 16,
    windupSeconds: .5,
    recoverySeconds: .18,
    maxRange: 390,
    effectHalfHeight: 34,
    impactDamage: 92,
    penetrationMultiplier: .65,
  },
  medic: {
    unitId: "unit-nao",
    displayName: "緊急処置",
    summary: "自分も含め、近くでいちばん傷ついた1人を手当て。しばらく受けるダメージも減らす。",
    iconMotif: "medical-cross",
    runtimeStatus: "integrated",
    cooldownSeconds: 15,
    windupSeconds: .35,
    recoverySeconds: .16,
    range: 240,
    healRatio: .32,
    protectionSeconds: 4,
    protectionMultiplier: .72,
  },
  brute: {
    unitId: "unit-tatara",
    displayName: "地砕衝",
    summary: "踏み込んで地面を叩き、周囲の敵に打撃。ひるませて装甲も弱める。",
    iconMotif: "hammer-impact",
    runtimeStatus: "integrated",
    cooldownSeconds: 18,
    windupSeconds: .55,
    recoverySeconds: .22,
    range: 115,
    effectRadius: 102,
    impactDamage: 78,
    stunSeconds: 1.1,
    armorBreakSeconds: 5,
    structureImpactMultiplier: .65,
  },
  "crazy-king": {
    unitId: "unit-crazy-king",
    displayName: "狂王暴走",
    summary: "移動と攻撃が速まり、近くの敵をまとめて切り裂く。",
    iconMotif: "chainsaw-crown",
    runtimeStatus: "integrated",
    cooldownSeconds: 22,
    windupSeconds: .45,
    recoverySeconds: .18,
    range: 210,
    activeSeconds: 5.2,
    damageMultiplier: 1.35,
    moveSpeedMultiplier: 1.45,
    attackIntervalMultiplier: .62,
    areaRadius: 70,
    knockResistanceMultiplier: .22,
  },
  kumaverson: {
    unitId: "unit-kumaverson",
    displayName: "鉄鍋仁王立ち",
    summary: "敵を引きつけて踏ん張る。受けるダメージを減らし、自分のHPを少しずつ回復。",
    iconMotif: "pan-guard",
    runtimeStatus: "integrated",
    cooldownSeconds: 20,
    windupSeconds: .35,
    recoverySeconds: .18,
    activeSeconds: 6,
    tauntRadius: 180,
    damageTakenMultiplier: .55,
    healRatioPerSecond: .025,
  },
  babayaga: {
    unitId: "unit-babayaga",
    displayName: "弱点査定",
    summary: "敵の弱点を撃ち抜く。しばらくの間、味方がその敵に与えるダメージが増える。",
    iconMotif: "weak-point-ledger",
    runtimeStatus: "integrated",
    cooldownSeconds: 17,
    windupSeconds: .4,
    recoverySeconds: .16,
    maxRange: 360,
    impactDamage: 65,
    markSeconds: 6,
  },
  gunner: {
    unitId: "unit-raider",
    displayName: "制圧掃射",
    summary: "前方へ連射し、敵の移動と攻撃を鈍らせる。",
    iconMotif: "machine-gun-fan",
    runtimeStatus: "integrated",
    cooldownSeconds: 18,
    windupSeconds: .55,
    recoverySeconds: .16,
    range: 330,
    effectHalfHeight: 35,
    impactDamage: 22,
    burstCount: 5,
    aimSeconds: .18,
    burstIntervalSeconds: .074,
    projectileTravelSeconds: .055,
    suppressionSeconds: 3,
    suppressionMultiplier: .55,
  },
  guardian: {
    unitId: "unit-gantetsu",
    displayName: "鉄壁展開",
    summary: "敵を引きつけ、自分と周囲の仲間を盾で守る。受けるダメージを減らす。",
    iconMotif: "shield-wall",
    runtimeStatus: "integrated",
    cooldownSeconds: 22,
    windupSeconds: .45,
    recoverySeconds: .2,
    activeSeconds: 6,
    tauntRadius: 190,
    protectionRadius: 170,
    selfDamageTakenMultiplier: .42,
    allyDamageTakenMultiplier: .68,
  },
  engineer: {
    unitId: "unit-monkey",
    displayName: "即席捕縛罠",
    summary: "敵の進路に罠を仕掛けて足止めする。抜け出した後もしばらく動きを鈍らせる。",
    iconMotif: "tripwire-trap",
    runtimeStatus: "integrated",
    cooldownSeconds: 16,
    windupSeconds: .35,
    recoverySeconds: .16,
    range: 280,
    effectRadius: 58,
    bindSeconds: 1.35,
    slowSeconds: 3.2,
  },
  zakimiya: {
    unitId: "unit-zakimiya",
    displayName: "火酒投擲",
    summary: "敵が集まる場所へ火酒を投げる。地面に残った炎でも焼き払う。",
    iconMotif: "burning-whisky-bottle-arc",
    runtimeStatus: "integrated",
    cooldownSeconds: 14,
    windupSeconds: .56,
    throwReleaseSeconds: .4,
    recoverySeconds: .2,
    throwRange: 270,
    effectRadius: 82,
    impactDamage: 42,
    burnDamagePerSecond: 8,
    burnSeconds: 5,
  },
  tky: {
    unitId: "unit-tky",
    displayName: "光刃解放",
    summary: "大きな光の刃で前方を薙ぎ払い、敵の群れを押し戻してひるませる。",
    iconMotif: "released-light-blade",
    runtimeStatus: "integrated",
    cooldownSeconds: 16,
    windupSeconds: .62,
    recoverySeconds: .16,
    reach: 190,
    effectHalfHeight: 76,
    impactDamage: 70,
    knockback: 22,
    stunSeconds: 1.1,
  },
  "mrs-chiha": {
    unitId: "unit-mrs-chiha",
    displayName: "全弾制圧",
    summary: "敵の群れへ次々と榴弾を撃ち込む。最後の一発で強く押し戻す。",
    iconMotif: "rotary-gun-sweep",
    runtimeStatus: "integrated",
    cooldownSeconds: 19,
    windupSeconds: 1.05,
    minRange: 55,
    maxRange: 310,
    launcherBashRange: 55,
    launcherBashDamageMultiplier: .72,
    grenadeRadius: 54,
    grenadeSplashMultiplier: .5,
    effectRadius: 70,
    salvoCount: 4,
    salvoIntervalSeconds: .22,
    projectileTravelSeconds: .18,
    recoverySeconds: .3,
    impactDamage: 32,
    finalDamageMultiplier: 1.45,
    finalKnockback: 26,
  },
  "miyamoto-musashi": {
    unitId: "unit-miyamoto-musashi",
    displayName: "二天一流・無空",
    summary: "近接・予告攻撃を受け流して二刀で反撃。攻撃が来なければ自ら踏み込む。",
    iconMotif: "crossed-dual-blades",
    runtimeStatus: "integrated",
    cooldownSeconds: 20,
    windupSeconds: .22,
    recoverySeconds: .18,
    guardSeconds: 3.2,
    fallbackRange: 135,
    counterDamage: 88,
    bossDamageMultiplier: 1.65,
    counterStunSeconds: .9,
  },
  "mayo-chan": {
    unitId: "unit-mayo-chan",
    displayName: "凶暴マヨ",
    summary: "HPを使って素早く連続攻撃。消耗すると自ら退く。",
    iconMotif: "chihuahua-infection-bloom",
    runtimeStatus: "integrated",
    cooldownSeconds: 34,
    windupSeconds: .3,
    recoverySeconds: .16,
    activeSeconds: 6.2,
    moveSpeedMultiplier: 1.75,
    attackIntervalMultiplier: .48,
    hpDrainPerSecond: 7,
    safeHpRatio: .2,
    biteSlowMultiplier: .72,
    biteSlowSeconds: 1.1,
  },
});

export function manualAbilityDefinitionFor(kind) {
  return MANUAL_ABILITY_REGISTRY[kind] ?? null;
}

export function gunnerSuppressionVfxRounds(elapsedSeconds) {
  const definition = MANUAL_ABILITY_REGISTRY.gunner;
  const elapsed = Math.max(0, Number(elapsedSeconds) || 0);
  return Object.freeze(Array.from({ length: definition.burstCount }, (_, salvoIndex) => {
    const muzzleAt = definition.aimSeconds + definition.burstIntervalSeconds * salvoIndex;
    const impactAt = muzzleAt + definition.projectileTravelSeconds;
    const shotAge = elapsed - muzzleAt;
    const impactAge = Math.max(0, elapsed - impactAt);
    return Object.freeze({
      salvoIndex,
      muzzleAt,
      impactAt,
      visible: shotAge >= 0 && impactAge <= .5,
      travelProgress: Math.max(0, Math.min(1, shotAge / definition.projectileTravelSeconds)),
      muzzleFlash: Math.max(0, Math.min(1, 1 - shotAge / .08)),
      impactAge,
    });
  }));
}

export function createManualAbilityRuntime(kind) {
  const definition = manualAbilityDefinitionFor(kind);
  if (!definition) return null;
  return Object.freeze({
    kind,
    phase: "ready",
    cooldownRemaining: 0,
    windupRemaining: 0,
    guardRemaining: 0,
    activeRemaining: 0,
    salvoIndex: 0,
    abilityElapsed: 0,
    sequentialBrawler: false,
    activationId: 0,
    target: null,
  });
}

function livingTarget(candidate) {
  return candidate?.side === "zombie"
    && Number(candidate.hp) > 0
    && candidate.combatReady === true
    && candidate.contained !== true
    && candidate.targetable !== false;
}

function livingAlly(candidate) {
  return candidate?.side === "human"
    && Number(candidate.hp) > 0
    && candidate.combatReady === true
    && candidate.targetable !== false
    && !candidate.mayoRetreat;
}

function distance(left, right) {
  return Math.hypot(Number(left.x) - Number(right.x), Number(left.y) - Number(right.y));
}

function stableId(left, right) {
  return String(left).localeCompare(String(right));
}

const BOSS_ENEMY_KINDS = new Set(ENEMY_CONTENT.filter(enemy => enemy.spawnClass === "boss").map(enemy => enemy.id));
const HEAVY_ENEMY_KINDS = new Set(ENEMY_CONTENT.filter(enemy => enemy.spawnClass === "heavy").map(enemy => enemy.id));

function bossTarget(candidate) {
  return candidate?.isBoss === true
    || candidate?.boss === true
    || BOSS_ENEMY_KINDS.has(candidate?.kind);
}

// A projectile canopy is slow cover, while knife troops charge the back line.
const FAST_ENEMY_KINDS = Object.freeze(["runner", "sprinter", "turned", "spindle", "red-panther-knife"]);
const RANGED_SPECIAL_KINDS = Object.freeze([
  "spitter",
  "ooze",
  "shade",
  "resonator",
  "choir-knot",
  "anchor-bloom",
  "red-panther-smg",
  "red-panther-commander",
]);

function threatPriority(candidate) {
  if (bossTarget(candidate)) return 4;
  if (RANGED_SPECIAL_KINDS.includes(candidate?.kind)) return 3;
  if (FAST_ENEMY_KINDS.includes(candidate?.kind)) return 2;
  return HEAVY_ENEMY_KINDS.has(candidate?.kind) ? 1 : 0;
}

function forwardCandidates(owner, fighters, range, effectHalfHeight = Infinity) {
  const direction = facingDirection(owner);
  return fighters.filter(livingTarget).filter((candidate) => {
    const forward = (Number(candidate.x) - Number(owner.x)) * direction;
    return forward >= -8
      && forward <= range
      && Math.abs(Number(candidate.y) - Number(owner.y)) <= effectHalfHeight;
  });
}

export function manualAbilityCheckpointCooldown(runtime) {
  const definition = manualAbilityDefinitionFor(runtime?.kind);
  if (!definition || runtime?.phase === "ready") return 0;
  if (runtime.phase === "cooldown") {
    return Math.max(0, Number(runtime.cooldownRemaining) || 0);
  }
  let remaining = Math.max(0, Number(definition.cooldownSeconds) || 0);
  if (runtime.phase === "windup") {
    remaining += Math.max(0, Number(runtime.windupRemaining) || 0);
    remaining += Math.max(0, Number(definition.recoverySeconds) || 0);
    if (["crazy-king", "kumaverson", "guardian"].includes(runtime.kind)) {
      remaining += Math.max(0, Number(definition.activeSeconds) || 0);
    } else if (runtime.kind === "miyamoto-musashi") {
      remaining += Math.max(0, Number(definition.guardSeconds) || 0);
    } else if (runtime.kind === "mayo-chan") {
      remaining += Math.max(0, Number(definition.activeSeconds) || 0);
    } else if (runtime.kind === "mrs-chiha") {
      remaining += Math.max(0,
        Number(definition.salvoIntervalSeconds) * Math.max(0, Number(definition.salvoCount) - 1)
        + Number(definition.projectileTravelSeconds),
      );
    }
  } else if (["active", "feral"].includes(runtime.phase)) {
    remaining += Math.max(0, Number(runtime.activeRemaining) || 0);
    if (["crazy-king", "kumaverson", "guardian"].includes(runtime.kind)) {
      remaining += Math.max(0, Number(definition.recoverySeconds) || 0);
    }
  } else if (runtime.phase === "guard") {
    remaining += Math.max(0, Number(runtime.guardRemaining) || 0);
    remaining += Math.max(0, Number(definition.recoverySeconds) || 0);
  } else if (runtime.kind === "mrs-chiha" && ["salvo", "recovery"].includes(runtime.phase)) {
    const finalImpactAt = definition.windupSeconds
      + definition.salvoIntervalSeconds * Math.max(0, definition.salvoCount - 1)
      + definition.projectileTravelSeconds
      + definition.recoverySeconds;
    remaining += Math.max(0, finalImpactAt - (Number(runtime.abilityElapsed) || 0));
  } else if (runtime.phase === "recovery") {
    remaining += Math.max(0, Number(runtime.windupRemaining) || 0);
    if (runtime.kind === "mayo-chan") {
      remaining += Math.max(0, Number(definition.activeSeconds) || 0);
    }
  }
  return Math.round(Math.min(3_600, remaining) * 1_000) / 1_000;
}

export function restoreManualAbilityCooldown(kind, seconds) {
  const runtime = createManualAbilityRuntime(kind);
  if (!runtime) return null;
  const cooldownRemaining = Math.max(0, Math.min(3_600, Number(seconds) || 0));
  if (cooldownRemaining <= 0) return runtime;
  return Object.freeze({
    ...runtime,
    phase: "cooldown",
    cooldownRemaining,
    target: null,
  });
}

function targetSnapshot(candidate, owner, extra = {}) {
  return {
    targetId: candidate.id,
    x: Number(candidate.x),
    y: Number(candidate.y),
    lane: candidate.lane,
    direction: Number(candidate.x) < Number(owner.x) ? -1 : 1,
    ownerDistance: distance(owner, candidate),
    ...extra,
  };
}

export function selectBrawlerAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY.brawler.range,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = forwardCandidates(owner, fighters, range)
    .map((candidate) => targetSnapshot(candidate, owner))
    .sort((left, right) => left.ownerDistance - right.ownerDistance || stableId(left.targetId, right.targetId));
  return candidates.length > 0 ? Object.freeze(candidates[0]) : null;
}

export function selectScoutAbilityTarget({
  owner,
  fighters = [],
  maxRange = MANUAL_ABILITY_REGISTRY.scout.maxRange,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= maxRange)
    .map((candidate) => targetSnapshot(candidate, owner, {
      fast: FAST_ENEMY_KINDS.includes(candidate.kind),
      breachDistance: Number(candidate.x),
      speed: Math.max(0, Number(candidate.speed) || 0),
    }))
    .sort((left, right) => (
      Number(right.fast) - Number(left.fast)
      || right.speed - left.speed
      || left.breachDistance - right.breachDistance
      || left.ownerDistance - right.ownerDistance
      || stableId(left.targetId, right.targetId)
    ));
  if (!candidates.length) return null;
  const dashOrigin = Object.freeze({ x: owner.x, y: owner.y });
  return Object.freeze({ ...candidates[0], dashOrigin });
}

export function selectRangerAbilityTarget({
  owner,
  fighters = [],
  maxRange = MANUAL_ABILITY_REGISTRY.ranger.maxRange,
  effectHalfHeight = MANUAL_ABILITY_REGISTRY.ranger.effectHalfHeight,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= maxRange);
  if (candidates.length === 0) return null;
  const ranked = candidates.map((candidate) => targetSnapshot(candidate, owner, {
    priority: threatPriority(candidate),
    hp: Math.max(0, Number(candidate.hp) || 0),
  })).sort((left, right) => (
    right.priority - left.priority
    || right.hp - left.hp
    || left.ownerDistance - right.ownerDistance
    || stableId(left.targetId, right.targetId)
  ));
  const primary = ranked[0];
  const direction = primary.direction;
  const lineTargetIds = candidates
    .filter((candidate) => {
      const forward = (Number(candidate.x) - Number(owner.x)) * direction;
      return forward >= -8
        && forward <= maxRange
        && Math.abs(Number(candidate.y) - primary.y) <= effectHalfHeight;
    })
    .sort((left, right) => (
      (Number(left.x) - Number(owner.x)) * direction - (Number(right.x) - Number(owner.x)) * direction
      || stableId(left.id, right.id)
    ))
    .map(({ id }) => id);
  return Object.freeze({
    ...primary,
    targetIds: Object.freeze(lineTargetIds),
  });
}

export function selectMedicAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY.medic.range,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingAlly)
    .filter((candidate) => Number(candidate.hp) < Number(candidate.maxHp))
    .filter((candidate) => distance(owner, candidate) <= range)
    .map((candidate) => targetSnapshot(candidate, owner, {
      hpRatio: Number(candidate.hp) / Math.max(1, Number(candidate.maxHp) || 1),
      missingHp: Math.max(0, Number(candidate.maxHp) - Number(candidate.hp)),
    }))
    .sort((left, right) => (
      left.hpRatio - right.hpRatio
      || right.missingHp - left.missingHp
      || left.ownerDistance - right.ownerDistance
      || stableId(left.targetId, right.targetId)
    ));
  return candidates.length > 0 ? Object.freeze(candidates[0]) : null;
}

export function selectBruteAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY.brute.range,
  effectRadius = MANUAL_ABILITY_REGISTRY.brute.effectRadius,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = forwardCandidates(owner, fighters, range);
  if (candidates.length === 0) return null;
  const ranked = candidates.map((candidate) => {
    const hits = fighters.filter(livingTarget).filter((other) => distance(candidate, other) <= effectRadius);
    return targetSnapshot(candidate, owner, {
      targetIds: hits.map(({ id }) => id).sort(stableId),
      hitCount: hits.length,
      heavyCount: hits.filter((target) => threatPriority(target) > 0).length,
    });
  }).sort((left, right) => (
    right.hitCount - left.hitCount
    || right.heavyCount - left.heavyCount
    || left.ownerDistance - right.ownerDistance
    || stableId(left.targetId, right.targetId)
  ));
  return Object.freeze({
    ...ranked[0],
    targetIds: Object.freeze(ranked[0].targetIds),
  });
}

function selectSustainedFrontTarget({ owner, fighters, range, targetMode }) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= range)
    .map((candidate) => targetSnapshot(candidate, owner, { priority: threatPriority(candidate) }))
    .sort((left, right) => (
      right.priority - left.priority
      || left.ownerDistance - right.ownerDistance
      || stableId(left.targetId, right.targetId)
    ));
  if (candidates.length === 0) return null;
  return Object.freeze({
    ...candidates[0],
    mode: targetMode,
    targetIds: Object.freeze(candidates.map(({ targetId }) => targetId)),
  });
}

export function selectCrazyKingAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY["crazy-king"].range,
} = {}) {
  return selectSustainedFrontTarget({ owner, fighters, range, targetMode: "overdrive" });
}

export function selectKumaversonAbilityTarget({
  owner,
  fighters = [],
  tauntRadius = MANUAL_ABILITY_REGISTRY.kumaverson.tauntRadius,
} = {}) {
  return selectSustainedFrontTarget({ owner, fighters, range: tauntRadius, targetMode: "taunt" });
}

export function selectBabayagaAbilityTarget({
  owner,
  fighters = [],
  maxRange = MANUAL_ABILITY_REGISTRY.babayaga.maxRange,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= maxRange)
    .map((candidate) => targetSnapshot(candidate, owner, {
      priority: threatPriority(candidate),
      hp: Math.max(0, Number(candidate.hp) || 0),
    }))
    .sort((left, right) => (
      right.priority - left.priority
      || right.hp - left.hp
      || left.ownerDistance - right.ownerDistance
      || stableId(left.targetId, right.targetId)
    ));
  return candidates.length > 0 ? Object.freeze(candidates[0]) : null;
}

export function selectGunnerAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY.gunner.range,
  effectHalfHeight = MANUAL_ABILITY_REGISTRY.gunner.effectHalfHeight,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const direction = facingDirection(owner);
  const targets = forwardCandidates(owner, fighters, range, effectHalfHeight)
    .sort((left, right) => (
      (Number(left.x) - Number(owner.x)) * direction - (Number(right.x) - Number(owner.x)) * direction
      || stableId(left.id, right.id)
    ));
  if (targets.length === 0) return null;
  return Object.freeze({
    ...targetSnapshot(targets[0], owner),
    originX: Number(owner.x),
    originY: Number(owner.y),
    direction,
    targetIds: Object.freeze(targets.map(({ id }) => id)),
  });
}

export function selectGuardianAbilityTarget({
  owner,
  fighters = [],
  tauntRadius = MANUAL_ABILITY_REGISTRY.guardian.tauntRadius,
} = {}) {
  return selectSustainedFrontTarget({ owner, fighters, range: tauntRadius, targetMode: "shield-wall" });
}

export function selectEngineerAbilityTarget({
  owner,
  fighters = [],
  range = MANUAL_ABILITY_REGISTRY.engineer.range,
} = {}) {
  if (!owner
    || Number(owner.hp) <= 0
    || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= range)
    .map((candidate) => targetSnapshot(candidate, owner, {
      fast: FAST_ENEMY_KINDS.includes(candidate.kind),
      speed: Math.max(0, Number(candidate.speed) || 0),
    }))
    .sort((left, right) => (
      Number(right.fast) - Number(left.fast)
      || right.speed - left.speed
      || left.x - right.x
      || left.ownerDistance - right.ownerDistance
      || stableId(left.targetId, right.targetId)
    ));
  if (candidates.length === 0) return null;
  const target = candidates[0];
  return Object.freeze({
    ...target,
    x: target.x - target.direction * 34,
    trapX: target.x - target.direction * 34,
    trapLane: target.lane,
  });
}

function livingEnemyInRange(owner, candidate, minRange, maxRange) {
  if (!livingTarget(candidate)) return false;
  const range = distance(owner, candidate);
  return range >= minRange && range <= maxRange;
}

export function selectZakimiyaAbilityTarget({
  owner,
  fighters = [],
  throwRange = MANUAL_ABILITY_REGISTRY.zakimiya.throwRange,
  effectRadius = MANUAL_ABILITY_REGISTRY.zakimiya.effectRadius,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters.filter(candidate => livingEnemyInRange(owner, candidate, 0, throwRange));
  if (candidates.length === 0) return null;
  const ranked = candidates.map((candidate) => {
    const hits = candidates.filter((other) => distance(candidate, other) <= effectRadius);
    const totalHp = hits.reduce((sum, target) => sum + Math.max(0, Number(target.hp) || 0), 0);
    return {
      targetId: candidate.id,
      x: Number(candidate.x),
      y: Number(candidate.y),
      lane: candidate.lane,
      hitCount: hits.length,
      totalHp,
      ownerDistance: distance(owner, candidate),
    };
  }).sort((left, right) => (
    right.hitCount - left.hitCount
    || right.totalHp - left.totalHp
    || left.ownerDistance - right.ownerDistance
    || String(left.targetId).localeCompare(String(right.targetId))
  ));
  return Object.freeze(ranked[0]);
}

function facingDirection(owner) {
  return Number(owner?.aiMoveDirection) < -.05 ? -1 : 1;
}

export function selectTkyAbilityTarget({
  owner,
  fighters = [],
  reach = MANUAL_ABILITY_REGISTRY.tky.reach,
  effectHalfHeight = MANUAL_ABILITY_REGISTRY.tky.effectHalfHeight,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const direction = facingDirection(owner);
  const candidates = fighters.filter(livingTarget).filter((candidate) => {
    const forward = (Number(candidate.x) - Number(owner.x)) * direction;
    return forward >= -8
      && forward <= reach
      && Math.abs(Number(candidate.y) - Number(owner.y)) <= effectHalfHeight;
  });
  if (candidates.length === 0) return null;
  const orderedIds = candidates.map(({ id }) => id).sort((left, right) => String(left).localeCompare(String(right)));
  return Object.freeze({
    x: Number(owner.x) + direction * reach * .58,
    y: Number(owner.y),
    lane: owner.lane,
    originX: Number(owner.x),
    originY: Number(owner.y),
    direction,
    targetIds: Object.freeze(orderedIds),
  });
}

export function selectMrsChihaAbilityTarget({
  owner,
  fighters = [],
  minRange = MANUAL_ABILITY_REGISTRY["mrs-chiha"].minRange,
  maxRange = MANUAL_ABILITY_REGISTRY["mrs-chiha"].maxRange,
  effectRadius = MANUAL_ABILITY_REGISTRY["mrs-chiha"].effectRadius,
  salvoCount = MANUAL_ABILITY_REGISTRY["mrs-chiha"].salvoCount,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters.filter(candidate => livingEnemyInRange(owner, candidate, minRange, maxRange));
  if (candidates.length === 0) return null;
  const ranked = candidates.map((candidate) => {
    const hits = candidates.filter((other) => distance(candidate, other) <= effectRadius);
    return {
      targetId: candidate.id,
      x: Number(candidate.x),
      y: Number(candidate.y),
      lane: candidate.lane,
      hitCount: hits.length,
      totalHp: hits.reduce((sum, target) => sum + Math.max(0, Number(target.hp) || 0), 0),
      ownerDistance: distance(owner, candidate),
    };
  }).sort((left, right) => (
    right.hitCount - left.hitCount
    || right.totalHp - left.totalHp
    || left.ownerDistance - right.ownerDistance
    || String(left.targetId).localeCompare(String(right.targetId))
  ));
  const points = [];
  for (const candidate of ranked) {
    if (points.some((point) => distance(point, candidate) < effectRadius * .72)) continue;
    points.push(Object.freeze(candidate));
    if (points.length >= salvoCount) break;
  }
  while (points.length < salvoCount) points.push(points[points.length % Math.max(1, points.length)]);
  return Object.freeze({
    x: points[0].x,
    y: points[0].y,
    lane: points[0].lane,
    points: Object.freeze(points),
  });
}

export function selectMusashiAbilityTarget({
  owner,
  fighters = [],
  fallbackRange = MANUAL_ABILITY_REGISTRY["miyamoto-musashi"].fallbackRange,
} = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .filter((candidate) => distance(owner, candidate) <= fallbackRange)
    .map((candidate) => ({
      targetId: candidate.id,
      x: Number(candidate.x),
      y: Number(candidate.y),
      lane: candidate.lane,
      isBoss: bossTarget(candidate),
      ownerDistance: distance(owner, candidate),
    }))
    .sort((left, right) => (
      Number(right.isBoss) - Number(left.isBoss)
      || left.ownerDistance - right.ownerDistance
      || String(left.targetId).localeCompare(String(right.targetId))
    ));
  return candidates.length > 0 ? Object.freeze(candidates[0]) : null;
}

const MAYO_PRIORITY_KINDS = Object.freeze(["runner", "turned", "sprinter", "walker"]);

export function selectMayoAbilityTarget({ owner, fighters = [] } = {}) {
  if (!owner || Number(owner.hp) <= 0 || owner.combatReady !== true) return null;
  const candidates = fighters
    .filter(livingTarget)
    .map((candidate) => ({
      targetId: candidate.id,
      x: Number(candidate.x),
      y: Number(candidate.y),
      lane: candidate.lane,
      direction: Number(candidate.x) < Number(owner.x) ? -1 : 1,
      priority: MAYO_PRIORITY_KINDS.includes(candidate.kind) ? 0 : candidate.isBoss === true || candidate.boss === true ? 2 : 1,
      ownerDistance: distance(owner, candidate),
    }))
    .sort((left, right) => (
      left.priority - right.priority
      || left.ownerDistance - right.ownerDistance
      || String(left.targetId).localeCompare(String(right.targetId))
    ));
  return candidates.length > 0 ? Object.freeze(candidates[0]) : null;
}

export function selectManualAbilityTarget({ owner, fighters = [] } = {}) {
  if (owner?.kind === "brawler") return selectBrawlerAbilityTarget({ owner, fighters });
  if (owner?.kind === "scout") return selectScoutAbilityTarget({ owner, fighters });
  if (owner?.kind === "ranger") return selectRangerAbilityTarget({ owner, fighters });
  if (owner?.kind === "medic") return selectMedicAbilityTarget({ owner, fighters });
  if (owner?.kind === "brute") return selectBruteAbilityTarget({ owner, fighters });
  if (owner?.kind === "crazy-king") return selectCrazyKingAbilityTarget({ owner, fighters });
  if (owner?.kind === "kumaverson") return selectKumaversonAbilityTarget({ owner, fighters });
  if (owner?.kind === "babayaga") return selectBabayagaAbilityTarget({ owner, fighters });
  if (owner?.kind === "gunner") return selectGunnerAbilityTarget({ owner, fighters });
  if (owner?.kind === "guardian") return selectGuardianAbilityTarget({ owner, fighters });
  if (owner?.kind === "engineer") return selectEngineerAbilityTarget({ owner, fighters });
  if (owner?.kind === "zakimiya") return selectZakimiyaAbilityTarget({ owner, fighters });
  if (owner?.kind === "tky") return selectTkyAbilityTarget({ owner, fighters });
  if (owner?.kind === "mrs-chiha") return selectMrsChihaAbilityTarget({ owner, fighters });
  if (owner?.kind === "miyamoto-musashi") return selectMusashiAbilityTarget({ owner, fighters });
  if (owner?.kind === "mayo-chan") return selectMayoAbilityTarget({ owner, fighters });
  return null;
}

export function canActivateManualAbility({ fighter, fighters = [] } = {}) {
  if (!isManualAbilityReady(fighter)) return false;
  // For these two throws, any enemy in range can start the ability. Ranking
  // blast locations and choosing salvo points is only needed when aiming.
  if (fighter.kind === "zakimiya" || fighter.kind === "mrs-chiha") {
    const ability = MANUAL_ABILITY_REGISTRY[fighter.kind];
    return fighters.some(candidate =>
      livingEnemyInRange(fighter, candidate, ability.minRange ?? 0, ability.throwRange ?? ability.maxRange));
  }
  return selectManualAbilityTarget({ owner: fighter, fighters }) !== null;
}

export function isManualAbilityReady(fighter) {
  return Boolean(fighter?.manualAbility
    && fighter.manualAbility.phase === "ready"
    && fighter.side === "human"
    && Number(fighter.hp) > 0
    && fighter.combatReady === true
    && fighter.gateEntering !== true
    && (Number(fighter.stunned) || 0) <= 0
    && fighter.contained !== true);
}

export function manualAbilityLocksNormalAction(runtime) {
  return ["windup", "salvo", "guard", "recovery"].includes(runtime?.phase);
}

export function beginManualAbility(runtime, target) {
  const definition = manualAbilityDefinitionFor(runtime?.kind);
  if (!definition || definition.runtimeStatus !== "integrated" || runtime.phase !== "ready" || !target) {
    return Object.freeze({ ok: false, runtime, activationId: runtime?.activationId ?? 0 });
  }
  const activationId = runtime.activationId + 1;
  return Object.freeze({
    ok: true,
    activationId,
    runtime: Object.freeze({
      ...runtime,
      phase: "windup",
      windupRemaining: definition.windupSeconds,
      guardRemaining: 0,
      activeRemaining: 0,
      salvoIndex: 0,
      abilityElapsed: 0,
      sequentialBrawler: false,
      activationId,
      target: Object.freeze({ ...target }),
    }),
  });
}

export function advanceManualAbility(runtime, seconds) {
  const definition = manualAbilityDefinitionFor(runtime?.kind);
  if (!definition || definition.runtimeStatus !== "integrated") {
    return Object.freeze({ runtime, events: Object.freeze([]) });
  }
  const elapsed = Math.max(0, Number(seconds) || 0);
  if (elapsed === 0 || runtime.phase === "ready") {
    return Object.freeze({ runtime, events: Object.freeze([]) });
  }
  if (runtime.kind === "mrs-chiha") {
    return advanceMrsChihaAbility(runtime, elapsed);
  }
  if (runtime.kind === "gunner") {
    return advanceGunnerAbility(runtime, elapsed);
  }
  if (runtime.kind === "mayo-chan") {
    return advanceMayoAbility(runtime, elapsed);
  }
  if (["crazy-king", "kumaverson", "guardian"].includes(runtime.kind)) {
    return advanceSustainedAbility(runtime, elapsed);
  }
  if (runtime.phase === "windup") {
    const remaining = runtime.windupRemaining - elapsed;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    const overflow = Math.max(0, -remaining);
    if (runtime.kind === "miyamoto-musashi") {
      if (overflow < definition.guardSeconds) {
        return Object.freeze({
          runtime: Object.freeze({
            ...runtime,
            phase: "guard",
            windupRemaining: 0,
            guardRemaining: definition.guardSeconds - overflow,
          }),
          events: Object.freeze([Object.freeze({
            type: "guard-start",
            kind: runtime.kind,
            activationId: runtime.activationId,
            target: runtime.target,
          })]),
        });
      }
      const recoveryOverflow = overflow - definition.guardSeconds;
      const cooldownOverflow = Math.max(0, recoveryOverflow - definition.recoverySeconds);
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          phase: recoveryOverflow < definition.recoverySeconds
            ? "recovery"
            : cooldownOverflow >= definition.cooldownSeconds
              ? "ready"
              : "cooldown",
          guardRemaining: 0,
          windupRemaining: recoveryOverflow < definition.recoverySeconds
            ? definition.recoverySeconds - recoveryOverflow
            : 0,
          cooldownRemaining: recoveryOverflow < definition.recoverySeconds
            ? 0
            : Math.max(0, definition.cooldownSeconds - cooldownOverflow),
          abilityElapsed: definition.windupSeconds + .36
            + Math.min(definition.recoverySeconds, recoveryOverflow),
          target: recoveryOverflow < definition.recoverySeconds ? runtime.target : null,
        }),
        events: Object.freeze([Object.freeze({
          type: "impact",
          kind: runtime.kind,
          mode: "fallback",
          activationId: runtime.activationId,
          target: runtime.target,
        })]),
      });
    }
    const recoverySeconds = Math.max(0, Number(definition.recoverySeconds) || 0);
    const cooldownOverflow = Math.max(0, overflow - recoverySeconds);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: recoverySeconds > 0 && overflow < recoverySeconds
          ? "recovery"
          : cooldownOverflow >= definition.cooldownSeconds
            ? "ready"
            : "cooldown",
        windupRemaining: recoverySeconds > 0 && overflow < recoverySeconds
          ? recoverySeconds - overflow
          : 0,
        cooldownRemaining: recoverySeconds > 0 && overflow < recoverySeconds
          ? 0
          : Math.max(0, definition.cooldownSeconds - cooldownOverflow),
        abilityElapsed: definition.windupSeconds + Math.min(recoverySeconds, overflow),
        target: recoverySeconds > 0 && overflow < recoverySeconds ? runtime.target : null,
      }),
      events: Object.freeze([Object.freeze({
        type: runtime.kind === "brawler" ? "fist-wave-release" : "impact",
        kind: runtime.kind,
        activationId: runtime.activationId,
        target: runtime.target,
      })]),
    });
  }
  if (runtime.phase === "recovery" && Number(definition.recoverySeconds) > 0) {
    const remaining = runtime.windupRemaining - elapsed;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds
            + (runtime.kind === "miyamoto-musashi" ? .36 : 0)
            + definition.recoverySeconds
            - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    const overflow = Math.max(0, -remaining);
    const cooldownRemaining = Math.max(0, definition.cooldownSeconds - overflow);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: cooldownRemaining > 0 ? "cooldown" : "ready",
        windupRemaining: 0,
        cooldownRemaining,
        abilityElapsed: cooldownRemaining > 0
          ? definition.windupSeconds
            + (runtime.kind === "miyamoto-musashi" ? .36 : 0)
            + definition.recoverySeconds
          : 0,
        target: null,
      }),
      events: Object.freeze([]),
    });
  }
  if (runtime.phase === "guard") {
    const remaining = runtime.guardRemaining - elapsed;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({ ...runtime, guardRemaining: remaining }),
        events: Object.freeze([]),
      });
    }
    const recoveryOverflow = Math.max(0, -remaining);
    const cooldownOverflow = Math.max(0, recoveryOverflow - definition.recoverySeconds);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: recoveryOverflow < definition.recoverySeconds
          ? "recovery"
          : cooldownOverflow >= definition.cooldownSeconds
            ? "ready"
            : "cooldown",
        guardRemaining: 0,
        windupRemaining: recoveryOverflow < definition.recoverySeconds
          ? definition.recoverySeconds - recoveryOverflow
          : 0,
        cooldownRemaining: recoveryOverflow < definition.recoverySeconds
          ? 0
          : Math.max(0, definition.cooldownSeconds - cooldownOverflow),
        abilityElapsed: definition.windupSeconds + .36
          + Math.min(definition.recoverySeconds, recoveryOverflow),
        target: recoveryOverflow < definition.recoverySeconds ? runtime.target : null,
      }),
      events: Object.freeze([Object.freeze({
        type: "impact",
        kind: runtime.kind,
        mode: "fallback",
        activationId: runtime.activationId,
        target: runtime.target,
      })]),
    });
  }
  const cooldownRemaining = Math.max(0, runtime.cooldownRemaining - elapsed);
  return Object.freeze({
    runtime: Object.freeze({
      ...runtime,
      phase: cooldownRemaining > 0 ? "cooldown" : "ready",
      cooldownRemaining,
    }),
    events: Object.freeze([]),
  });
}

function advanceGunnerAbility(runtime, elapsedSeconds) {
  const definition = MANUAL_ABILITY_REGISTRY.gunner;
  if (runtime.phase === "cooldown") {
    const cooldownRemaining = Math.max(0, runtime.cooldownRemaining - elapsedSeconds);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: cooldownRemaining > 0 ? "cooldown" : "ready",
        cooldownRemaining,
        abilityElapsed: cooldownRemaining > 0 ? runtime.abilityElapsed : 0,
      }),
      events: Object.freeze([]),
    });
  }
  if (!["windup", "recovery"].includes(runtime.phase)) {
    return Object.freeze({ runtime, events: Object.freeze([]) });
  }
  const currentElapsed = Math.max(0, Number(runtime.abilityElapsed) || 0);
  const nextElapsed = currentElapsed + elapsedSeconds;
  const timeline = Array.from({ length: definition.burstCount }, (_, salvoIndex) => {
    const muzzleAt = definition.aimSeconds + definition.burstIntervalSeconds * salvoIndex;
    return [
      { type: "muzzle", at: muzzleAt, salvoIndex },
      { type: "impact", at: muzzleAt + definition.projectileTravelSeconds, salvoIndex },
    ];
  }).flat().sort((left, right) => left.at - right.at || left.type.localeCompare(right.type));
  const events = timeline
    .filter(({ at }) => at > currentElapsed + Number.EPSILON && at <= nextElapsed + Number.EPSILON)
    .map(({ type, at, salvoIndex }) => Object.freeze({
      type,
      kind: runtime.kind,
      activationId: runtime.activationId,
      salvoIndex,
      finalRound: type === "impact" && salvoIndex === definition.burstCount - 1,
      timelineAt: at,
      target: runtime.target,
    }));
  if (runtime.phase === "windup" && nextElapsed < definition.windupSeconds) {
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        windupRemaining: definition.windupSeconds - nextElapsed,
        abilityElapsed: nextElapsed,
      }),
      events: Object.freeze(events),
    });
  }
  const recoveryEndAt = definition.windupSeconds + definition.recoverySeconds;
  if (nextElapsed < recoveryEndAt) {
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: "recovery",
        windupRemaining: recoveryEndAt - nextElapsed,
        abilityElapsed: nextElapsed,
      }),
      events: Object.freeze(events),
    });
  }
  const cooldownOverflow = nextElapsed - recoveryEndAt;
  const cooldownRemaining = Math.max(0, definition.cooldownSeconds - cooldownOverflow);
  return Object.freeze({
    runtime: Object.freeze({
      ...runtime,
      phase: cooldownRemaining > 0 ? "cooldown" : "ready",
      windupRemaining: 0,
      cooldownRemaining,
      abilityElapsed: cooldownRemaining > 0 ? recoveryEndAt : 0,
      target: null,
    }),
    events: Object.freeze(events),
  });
}

function advanceSustainedAbility(runtime, elapsedSeconds) {
  const definition = MANUAL_ABILITY_REGISTRY[runtime.kind];
  const recoverySeconds = Math.max(0, Number(definition.recoverySeconds) || 0);
  const advanceAfterActive = (overflow, events) => {
    if (recoverySeconds > 0 && overflow < recoverySeconds) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          phase: "recovery",
          windupRemaining: recoverySeconds - overflow,
          activeRemaining: 0,
          cooldownRemaining: 0,
          abilityElapsed: definition.windupSeconds + definition.activeSeconds + overflow,
        }),
        events: Object.freeze(events),
      });
    }
    const cooldownOverflow = Math.max(0, overflow - recoverySeconds);
    const cooldownRemaining = Math.max(0, definition.cooldownSeconds - cooldownOverflow);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: cooldownRemaining > 0 ? "cooldown" : "ready",
        windupRemaining: 0,
        activeRemaining: 0,
        cooldownRemaining,
        abilityElapsed: cooldownRemaining > 0
          ? definition.windupSeconds + definition.activeSeconds + recoverySeconds
          : 0,
        target: null,
      }),
      events: Object.freeze(events),
    });
  };
  const advanceIntoActive = (overflow) => {
    const startEvent = Object.freeze({
      type: "active-start",
      kind: runtime.kind,
      activationId: runtime.activationId,
      target: runtime.target,
    });
    if (overflow < definition.activeSeconds) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          phase: "active",
          windupRemaining: 0,
          activeRemaining: definition.activeSeconds - overflow,
          abilityElapsed: definition.windupSeconds + overflow,
        }),
        events: Object.freeze([startEvent]),
      });
    }
    return advanceAfterActive(overflow - definition.activeSeconds, [
      startEvent,
      Object.freeze({
        type: "active-end",
        kind: runtime.kind,
        activationId: runtime.activationId,
        target: runtime.target,
      }),
    ]);
  };
  if (runtime.phase === "windup") {
    const remaining = runtime.windupRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    const overflow = Math.max(0, -remaining);
    return advanceIntoActive(overflow);
  }
  if (runtime.phase === "active") {
    const remaining = runtime.activeRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({ ...runtime, activeRemaining: remaining }),
        events: Object.freeze([]),
      });
    }
    return advanceAfterActive(Math.max(0, -remaining), [Object.freeze({
      type: "active-end",
      kind: runtime.kind,
      activationId: runtime.activationId,
      target: runtime.target,
    })]);
  }
  if (runtime.phase === "recovery" && recoverySeconds > 0) {
    const remaining = runtime.windupRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds
            + definition.activeSeconds
            + recoverySeconds
            - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    return advanceAfterActive(recoverySeconds + Math.max(0, -remaining), []);
  }
  const cooldownRemaining = Math.max(0, runtime.cooldownRemaining - elapsedSeconds);
  return Object.freeze({
    runtime: Object.freeze({
      ...runtime,
      phase: cooldownRemaining > 0 ? "cooldown" : "ready",
      cooldownRemaining,
    }),
    events: Object.freeze([]),
  });
}

function advanceMayoAbility(runtime, elapsedSeconds) {
  const definition = MANUAL_ABILITY_REGISTRY["mayo-chan"];
  const advanceIntoFeral = (overflow) => {
    const feralStart = Object.freeze({
      type: "feral-start",
      kind: runtime.kind,
      activationId: runtime.activationId,
      target: runtime.target,
    });
    if (overflow < definition.activeSeconds) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          phase: "feral",
          windupRemaining: 0,
          activeRemaining: definition.activeSeconds - overflow,
          abilityElapsed: definition.windupSeconds + definition.recoverySeconds,
        }),
        events: Object.freeze([feralStart]),
      });
    }
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: "retreat",
        windupRemaining: 0,
        activeRemaining: 0,
        abilityElapsed: definition.windupSeconds + definition.recoverySeconds,
      }),
      events: Object.freeze([
        feralStart,
        Object.freeze({
          type: "retreat",
          kind: runtime.kind,
          activationId: runtime.activationId,
          target: runtime.target,
        }),
      ]),
    });
  };
  if (runtime.phase === "cooldown") {
    const cooldownRemaining = Math.max(0, runtime.cooldownRemaining - elapsedSeconds);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: cooldownRemaining > 0 ? "cooldown" : "ready",
        cooldownRemaining,
      }),
      events: Object.freeze([]),
    });
  }
  if (runtime.phase === "windup") {
    const remaining = runtime.windupRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    const overflow = Math.max(0, -remaining);
    if (overflow < definition.recoverySeconds) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          phase: "recovery",
          windupRemaining: definition.recoverySeconds - overflow,
          abilityElapsed: definition.windupSeconds + overflow,
        }),
        events: Object.freeze([]),
      });
    }
    return advanceIntoFeral(overflow - definition.recoverySeconds);
  }
  if (runtime.phase === "recovery") {
    const remaining = runtime.windupRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({
          ...runtime,
          windupRemaining: remaining,
          abilityElapsed: definition.windupSeconds + definition.recoverySeconds - remaining,
        }),
        events: Object.freeze([]),
      });
    }
    return advanceIntoFeral(Math.max(0, -remaining));
  }
  if (runtime.phase === "feral") {
    const remaining = runtime.activeRemaining - elapsedSeconds;
    if (remaining > 0) {
      return Object.freeze({
        runtime: Object.freeze({ ...runtime, activeRemaining: remaining }),
        events: Object.freeze([]),
      });
    }
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: "retreat",
        activeRemaining: 0,
      }),
      events: Object.freeze([Object.freeze({
        type: "retreat",
        kind: runtime.kind,
        activationId: runtime.activationId,
        target: runtime.target,
      })]),
    });
  }
  return Object.freeze({ runtime, events: Object.freeze([]) });
}

export function mayoAbilityHpStep({
  hp,
  maxHp,
  seconds,
  drainPerSecond = MANUAL_ABILITY_REGISTRY["mayo-chan"].hpDrainPerSecond,
  safeHpRatio = MANUAL_ABILITY_REGISTRY["mayo-chan"].safeHpRatio,
} = {}) {
  const normalizedMaxHp = Math.max(1, Number(maxHp) || 1);
  const safeHp = Math.max(1, normalizedMaxHp * Math.max(0, Math.min(1, Number(safeHpRatio) || 0)));
  const nextHp = Math.max(safeHp, Math.max(0, Number(hp) || 0) - Math.max(0, Number(seconds) || 0) * Math.max(0, Number(drainPerSecond) || 0));
  return Object.freeze({
    hp: nextHp,
    safeHp,
    forceRetreat: nextHp <= safeHp + Number.EPSILON,
  });
}

function advanceMrsChihaAbility(runtime, elapsedSeconds) {
  const definition = MANUAL_ABILITY_REGISTRY["mrs-chiha"];
  if (runtime.phase === "cooldown") {
    const cooldownRemaining = Math.max(0, runtime.cooldownRemaining - elapsedSeconds);
    return Object.freeze({
      runtime: Object.freeze({
        ...runtime,
        phase: cooldownRemaining > 0 ? "cooldown" : "ready",
        cooldownRemaining,
        abilityElapsed: cooldownRemaining > 0 ? runtime.abilityElapsed : 0,
      }),
      events: Object.freeze([]),
    });
  }
  const currentElapsed = Math.max(0, Number(runtime.abilityElapsed) || 0);
  const nextElapsed = currentElapsed + elapsedSeconds;
  const points = runtime.target?.points ?? [];
  const timeline = points.flatMap((point, salvoIndex) => {
    const launchAt = definition.windupSeconds + definition.salvoIntervalSeconds * salvoIndex;
    const impactAt = launchAt + definition.projectileTravelSeconds;
    return [
      { type: "launch", at: launchAt, point, salvoIndex, finalRound: false },
      { type: "impact", at: impactAt, point, salvoIndex, finalRound: salvoIndex === points.length - 1 },
    ];
  }).sort((left, right) => left.at - right.at || left.type.localeCompare(right.type));
  const events = timeline
    .filter(({ at }) => at > currentElapsed + Number.EPSILON && at <= nextElapsed + Number.EPSILON)
    .map(({ type, at, point, salvoIndex, finalRound }) => Object.freeze({
      type,
      kind: runtime.kind,
      activationId: runtime.activationId,
      salvoIndex,
      finalRound,
      timelineAt: at,
      target: point,
    }));
  const finalLaunchAt = definition.windupSeconds
    + definition.salvoIntervalSeconds * Math.max(0, points.length - 1);
  const finalImpactAt = finalLaunchAt + definition.projectileTravelSeconds;
  const recoveryEndAt = finalImpactAt + definition.recoverySeconds;
  const launchedCount = timeline.filter(({ type, at }) => type === "launch" && at <= nextElapsed + Number.EPSILON).length;
  let nextRuntime;
  if (nextElapsed < definition.windupSeconds) {
    nextRuntime = {
      ...runtime,
      phase: "windup",
      windupRemaining: definition.windupSeconds - nextElapsed,
      abilityElapsed: nextElapsed,
    };
  } else if (nextElapsed < finalImpactAt) {
    nextRuntime = {
      ...runtime,
      phase: "salvo",
      windupRemaining: Math.max(0, finalImpactAt - nextElapsed),
      salvoIndex: Math.min(points.length, launchedCount),
      abilityElapsed: nextElapsed,
    };
  } else if (nextElapsed < recoveryEndAt) {
    nextRuntime = {
      ...runtime,
      phase: "recovery",
      windupRemaining: recoveryEndAt - nextElapsed,
      salvoIndex: points.length,
      abilityElapsed: nextElapsed,
    };
  } else {
    const cooldownOverflow = nextElapsed - recoveryEndAt;
    const cooldownRemaining = Math.max(0, definition.cooldownSeconds - cooldownOverflow);
    nextRuntime = {
      ...runtime,
      phase: cooldownRemaining > 0 ? "cooldown" : "ready",
      windupRemaining: 0,
      salvoIndex: 0,
      cooldownRemaining,
      abilityElapsed: cooldownRemaining > 0 ? recoveryEndAt : 0,
      target: null,
    };
  }
  return Object.freeze({ runtime: Object.freeze(nextRuntime), events: Object.freeze(events) });
}

export function triggerMusashiCounter(runtime) {
  const definition = MANUAL_ABILITY_REGISTRY["miyamoto-musashi"];
  if (runtime?.kind !== "miyamoto-musashi" || runtime.phase !== "guard") {
    return Object.freeze({ ok: false, runtime, event: null });
  }
  return Object.freeze({
    ok: true,
    runtime: Object.freeze({
      ...runtime,
      phase: "recovery",
      guardRemaining: 0,
      windupRemaining: definition.recoverySeconds,
      cooldownRemaining: 0,
      abilityElapsed: definition.windupSeconds + .36,
    }),
    event: Object.freeze({
      type: "impact",
      kind: runtime.kind,
      mode: "counter",
      activationId: runtime.activationId,
      target: runtime.target,
    }),
  });
}

function normalizeRect(rect) {
  const x = Number(rect?.x ?? rect?.left) || 0;
  const y = Number(rect?.y ?? rect?.top) || 0;
  const width = Math.max(0, Number(rect?.width ?? (Number(rect?.right) - x)) || 0);
  const height = Math.max(0, Number(rect?.height ?? (Number(rect?.bottom) - y)) || 0);
  return Object.freeze({ x, y, width, height, ownerId: rect?.ownerId ?? null });
}

function overlaps(left, right, gap = 4) {
  return left.x < right.x + right.width + gap
    && left.x + left.width + gap > right.x
    && left.y < right.y + right.height + gap
    && left.y + left.height + gap > right.y;
}

const ICON_OFFSETS = Object.freeze([
  // The ready control belongs to the fighter's HP bar. Crowding may move it
  // within this small local crown only; passive banners must never send it
  // across the battlefield.
  Object.freeze([0, 8]),
  Object.freeze([-46, 8]),
  Object.freeze([46, 8]),
  Object.freeze([-23, -38]),
  Object.freeze([23, -38]),
  Object.freeze([-69, -38]),
  Object.freeze([69, -38]),
  // A fighter pressed against the top HUD cannot use the upper crown. These
  // lower rows keep every duplicate-instance control independently tappable
  // without the former ±92px horizontal drift.
  Object.freeze([-23, 58]),
  Object.freeze([23, 58]),
  Object.freeze([-69, 58]),
  Object.freeze([69, 58]),
  Object.freeze([0, -84]),
  Object.freeze([-46, -84]),
  Object.freeze([46, -84]),
  Object.freeze([0, 104]),
  Object.freeze([-46, 104]),
  Object.freeze([46, 104]),
  Object.freeze([-23, -130]),
  Object.freeze([23, -130]),
  Object.freeze([-69, -130]),
  Object.freeze([69, -130]),
  Object.freeze([0, 150]),
  Object.freeze([-46, 150]),
  Object.freeze([46, 150]),
  Object.freeze([-23, 196]),
  Object.freeze([23, 196]),
  Object.freeze([-69, 196]),
  Object.freeze([69, 196]),
]);

export function layoutManualAbilityIcons({
  fighters = [],
  obstacles = [],
  focusAreas = [],
  worldWidth = 960,
  worldHeight = 540,
  displayWidth,
  displayHeight,
  safeInsets = {},
  hitSize = 44,
} = {}) {
  const width = Math.max(hitSize, Number(displayWidth) || worldWidth);
  const height = Math.max(hitSize, Number(displayHeight) || worldHeight);
  const leftInset = Math.max(0, Number(safeInsets.left) || 0);
  const rightInset = Math.max(0, Number(safeInsets.right) || 0);
  const topInset = Math.max(0, Number(safeInsets.top) || 0);
  const bottomInset = Math.max(0, Number(safeInsets.bottom) || 0);
  const staticBlocked = obstacles.map(normalizeRect);
  const placementTopInset = staticBlocked.reduce((inset, obstacle) => (
    obstacle.y <= topInset + 4
      && obstacle.x <= leftInset
      && obstacle.x + obstacle.width >= width - rightInset
      ? Math.max(inset, obstacle.y + obstacle.height)
      : inset
  ), topInset);
  const visibleInset = Math.max(0, (hitSize - 28) / 2);
  const visibleRect = (rect) => ({
    x: rect.x + visibleInset,
    y: rect.y + visibleInset,
    width: Math.max(1, rect.width - visibleInset * 2),
    height: Math.max(1, rect.height - visibleInset * 2),
  });
  const anchorFor = (fighter) => ({
    x: Number.isFinite(Number(fighter.screenX))
      ? Number(fighter.screenX)
      : Number(fighter.x) / worldWidth * width,
    y: Number.isFinite(Number(fighter.screenY))
      ? Number(fighter.screenY)
      : Number(fighter.headY ?? fighter.y) / worldHeight * height,
  });
  function* candidateRectsFor(fighter, anchor) {
    const isBlocked = (rect) => {
      const visible = visibleRect(rect);
      return staticBlocked.some((obstacle) => (
        (obstacle.ownerId === null || String(obstacle.ownerId) !== String(fighter.id))
        && overlaps(visible, obstacle)
      ));
    };
    // Most controls fit next to their owner, so the caller can stop here
    // before searching and sorting the entire phone screen.
    const blockedLocalCandidates = [];
    const overEnemy = [];
    for (const [offsetX, offsetY] of ICON_OFFSETS) {
      const rect = {
        x: Math.max(leftInset, Math.min(width - rightInset - hitSize, anchor.x - hitSize / 2 + offsetX)),
        y: Math.max(placementTopInset, Math.min(height - bottomInset - hitSize, anchor.y - hitSize + offsetY)),
        width: hitSize,
        height: hitSize,
      };
      if (isBlocked(rect)) blockedLocalCandidates.push(rect);
      else if (fighter.available === false && focusAreas.some(area => overlaps(rect, area, 8))) overEnemy.push(rect);
      else yield rect;
    }
    const globalCandidates = [];
    const spacing = hitSize + 2;
    for (let y = placementTopInset; y <= height - bottomInset - hitSize; y += spacing) {
      for (let x = leftInset; x <= width - rightInset - hitSize; x += spacing) {
        const rect = { x, y, width: hitSize, height: hitSize };
        if (isBlocked(rect)) continue;
        globalCandidates.push(rect);
      }
    }
    globalCandidates.sort((left, right) => {
      const leftDistance = Math.hypot(
        left.x + hitSize / 2 - anchor.x,
        left.y + hitSize / 2 - anchor.y,
      );
      const rightDistance = Math.hypot(
        right.x + hitSize / 2 - anchor.x,
        right.y + hitSize / 2 - anchor.y,
      );
      return leftDistance - rightDistance || left.y - right.y || left.x - right.x;
    });
    // A full squad can fill the crown on short screens. Check the nearest
    // free places on the same local grid before covering a target. Do not
    // send an idle badge across the battlefield to avoid a dense enemy pack.
    if (overEnemy.length) {
      for (const rect of globalCandidates) {
        if (Math.hypot(rect.x + hitSize / 2 - anchor.x, rect.y + hitSize / 2 - anchor.y) > 4 * hitSize) break;
        if (!focusAreas.some(area => overlaps(rect, area, 8))) yield rect;
      }
      yield* overEnemy;
    }
    yield* globalCandidates;
    yield* blockedLocalCandidates;
  }
  const pending = fighters.map((fighter) => ({ fighter, anchor: anchorFor(fighter) }))
    .sort((left, right) => (
      left.anchor.x - right.anchor.x
      || left.anchor.y - right.anchor.y
      || String(left.fighter.id).localeCompare(String(right.fighter.id))
    ));
  const assigned = new Map();
  // The DOM keeps a pressed or hovered control under the pointer. Reserve
  // that actual rectangle before placing any other member of the squad.
  for (const { fighter } of pending) {
    const held = fighter.held;
    if (fighter.available && held && held.kind === fighter.kind) {
      assigned.set(fighter.id, { x: held.x, y: held.y, width: hitSize, height: hitSize });
    }
  }
  for (const { fighter, anchor } of pending) {
    if (assigned.has(fighter.id)) continue;
    const seen = new Set();
    const occupied = [...assigned.values()];
    for (const rect of candidateRectsFor(fighter, anchor)) {
      const key = `${rect.x.toFixed(3)}:${rect.y.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (occupied.some((other) => overlaps(rect, other, 2))) continue;
      assigned.set(fighter.id, rect);
      break;
    }
  }
  const result = [];
  for (const { fighter, anchor } of pending) {
    const placed = assigned.get(fighter.id);
    if (!placed) continue;
    result.push(Object.freeze({
      fighterId: fighter.id,
      kind: fighter.kind,
      x: placed.x,
      y: placed.y,
      hitSize,
      anchorX: anchor.x,
      anchorY: anchor.y,
    }));
  }
  return Object.freeze(result);
}
