import { CAMPAIGN_STAGE_BY_ID, CAMPAIGN_STAGE_IDS } from "./campaign.js";
import { BARRICADE_MAX_HP, PREP_SECONDS, battleOutcome, objectiveFor, phaseAt } from "./gameRules.js";
import { OUTBREAK_MISSION_BY_ID } from "./outbreakMissions.js";
import {
  STATION_MISSION_TYPES,
  hasSupplyValve,
  stationMissionObjective,
  stationMissionOutcome,
} from "./stationStageMechanics.js";
import { v100BattleDefinitionFor } from "./v100BattleAdapter.js";
import { researchCoreComplete, researchCoreObjective } from "./v100ResearchCore.js";
import { hasRailEvacuation } from "./v100RailEvacuation.js";
import { bayEvacuationObjective, hasBayEvacuation } from "./v100BayEvacuation.js";
import { archiveExtractionReadout, hasArchiveExtraction } from "./v100ArchiveExtraction.js";
import { clinicalRescueReadout, hasClinicalRescue } from "./v100ClinicalRescue.js";
import { floodgateReadout, hasEstuaryFloodgate } from "./v100EstuaryFloodgate.js";
import { v100DefenseStatus } from "./v100DefenseObjectives.js";
import { unresolvedEnemy } from "./stationSpatialMechanics.js";
import { hasV100LureControl, v100ArmoryKeyStatus, v100CorporateControlLabel,
  V100_ARMORY_OBJECTIVE, V100_ARMORY_STATUS_LABELS, V100_LURE_CONTROL_OBJECTIVE } from "./v100CorporateControl.js";

const PHASE_SCHEDULES = Object.freeze({
  assault: Object.freeze([
    Object.freeze({ at: 0, phase: 1, label: "侵入路を確保", objective: "感染拠点を破壊" }),
    Object.freeze({ at: 45, phase: 2, label: "商店街中央へ前進", objective: "感染拠点を破壊" }),
    Object.freeze({ at: 80, phase: 3, label: "感染拠点へ総攻撃", objective: "感染拠点を破壊" }),
  ]),
  "timed-defense": Object.freeze([
    Object.freeze({ at: 0, phase: 1, label: "救援部隊を援護", objective: "救援部隊の撤収を援護" }),
    Object.freeze({ at: 65, phase: 2, label: "避難線を維持", objective: "救援部隊の撤収を援護" }),
    Object.freeze({ at: 125, phase: 3, label: "最終防衛", objective: "救援部隊の撤収を援護" }),
  ]),
  escort: Object.freeze([
    Object.freeze({ at: 0, phase: 1, label: "保守台車を発進", objective: "保守台車を護衛" }),
    Object.freeze({ at: 60, phase: 2, label: "汚染区画を突破", objective: "保守台車を護衛" }),
    Object.freeze({ at: 120, phase: 3, label: "出口まで護送", objective: "生存者と物資を出口へ運ぶ" }),
  ]),
  "sequential-seal": Object.freeze([
    Object.freeze({ at: 0, phase: 1, label: "電源1を確保", objective: "三つの電源を順番に起動" }),
    Object.freeze({ at: 62, phase: 2, label: "電源2・3を起動", objective: "三つの電源を順番に起動" }),
    Object.freeze({ at: 120, phase: 3, label: "改札喰いを撃破", objective: "感染流出路を封鎖" }),
  ]),
});

const STATION_PLATFORM_ASSAULT_SCHEDULE = Object.freeze([
  Object.freeze({ at: 0, phase: 1, label: "ホーム入口を確保", objective: "感染拠点を破壊" }),
  Object.freeze({ at: 60, phase: 2, label: "ホーム中央を制圧", objective: "感染拠点を破壊" }),
  Object.freeze({ at: 120, phase: 3, label: "感染拠点へ総攻撃", objective: "感染拠点を破壊" }),
]);

function unitsForWave(wave) {
  if (Array.isArray(wave.units)) {
    return wave.units.map((unit) => String(Array.isArray(unit) ? unit[0] : unit));
  }
  return (wave.groups ?? []).flatMap((group) => (
    Array.from({ length: group.count }, () => String(group.kind))
  ));
}

function campaignTimeline(stage) {
  return stage.waves.map((wave, index) => {
    const event = {
      at: PREP_SECONDS + wave.atSeconds,
      wave: wave.waveNumber ?? index + 1,
      label: wave.label ?? `${stage.displayName} // 第${index + 1}波`,
      units: Object.freeze(unitsForWave(wave)),
    };
    if (wave.bossOnly === true) event.bossOnly = true;
    return Object.freeze(event);
  });
}

function operationPhaseSchedule(stage) {
  const schedule = PHASE_SCHEDULES[stage.missionType];
  if (stage.stageNumber <= 6 || !schedule) return schedule;
  const targetLabel = stage.objectiveConfig?.targetLabel;
  if (stage.missionType === "timed-defense") {
    return Object.freeze([
      Object.freeze({ at: 0, phase: 1, label: `${targetLabel}を防衛`, objective: stage.objective }),
      Object.freeze({ at: 65, phase: 2, label: "防衛線を維持", objective: stage.objective }),
      Object.freeze({ at: 125, phase: 3, label: "最終防衛", objective: stage.objective }),
    ]);
  }
  if (stage.missionType === STATION_MISSION_TYPES.ESCORT) {
    return Object.freeze([
      Object.freeze({ at: 0, phase: 1, label: `${targetLabel}を発進`, objective: stage.objective }),
      Object.freeze({ at: 60, phase: 2, label: "護送経路を確保", objective: stage.objective }),
      Object.freeze({ at: 120, phase: 3, label: `${targetLabel}を出口へ`, objective: stage.objective }),
    ]);
  }
  return schedule;
}

export function createBattleDefinition(stageId, { v100 = false } = {}) {
  if (v100) {
    const v100Definition = v100BattleDefinitionFor(stageId);
    if (v100Definition) return v100Definition;
  }
  const outbreakMission = OUTBREAK_MISSION_BY_ID[stageId] ?? null;
  const stage = CAMPAIGN_STAGE_BY_ID[stageId] ?? outbreakMission;
  if (!stage) throw new RangeError(`Unknown campaign stage: ${String(stageId)}`);
  const isDefense = stage.missionType === "timed-defense";
  const isStationObjective = stage.missionType === STATION_MISSION_TYPES.ESCORT
    || stage.missionType === STATION_MISSION_TYPES.SEQUENTIAL_SEAL;
  const bossUnlocksEnemyBase = !outbreakMission
    && ["assault", "boss-assault"].includes(stage.missionType)
    && Boolean(stage.boss?.enemyKind);
  const timeline = campaignTimeline(stage);
  const outbreakPhaseSchedule = outbreakMission
    ? Object.freeze(timeline.map((event, index) => Object.freeze({
      at: event.at,
      phase: Math.min(3, index + 1),
      label: event.label,
      objective: stage.objective,
    })))
    : null;
  return {
    stageId: outbreakMission?.prerequisiteStageId ?? stage.id,
    operationId: stage.id,
    operationCategory: outbreakMission ? "outbreak" : "campaign",
    displayName: stage.displayName,
    missionType: stage.missionType,
    prepSeconds: PREP_SECONDS,
    baseMaxHp: stage.baseHp,
    starThresholds: stage.starThresholds,
    enemyBaseMaxHp: BARRICADE_MAX_HP,
    enemyBaseMode: outbreakMission || isDefense || isStationObjective ? "scenery" : "target",
    startsEnemyBaseVulnerable: !outbreakMission && stage.missionType === "assault" && !bossUnlocksEnemyBase,
    bossUnlocksEnemyBase,
    bossEnemyKind: stage.boss?.enemyKind ?? null,
    timeline,
    defenseEndAt: isDefense ? PREP_SECONDS + stage.objectiveConfig.durationSeconds : null,
    phaseSchedule: outbreakPhaseSchedule ?? (stage.id === CAMPAIGN_STAGE_IDS.NISHIJIN_DEFENSE_LINE
      ? null
      : stage.id === CAMPAIGN_STAGE_IDS.NISHIJIN_STATION_PLATFORM
        ? STATION_PLATFORM_ASSAULT_SCHEDULE
        : operationPhaseSchedule(stage)),
    objective: stage.objective,
    missionConfig: stage.objectiveConfig ?? {},
    rescueCount: Number(stage.objectiveConfig?.rescueCount) || 0,
  };
}

export function phaseForBattle(definition, time) {
  if (!definition.phaseSchedule) return phaseAt(time);
  return definition.phaseSchedule.reduce((phase, entry) => time >= entry.at ? entry.phase : phase, 1);
}

export function phaseBannerForBattle(definition, phase) {
  if (!definition.phaseSchedule) return phase === 2 ? "第2段階 — 感染拠点へ前進" : "第3段階 — 鉄の審判";
  return definition.phaseSchedule.find((entry) => entry.phase === phase)?.label ?? definition.objective;
}

function finalDefenseObjective(definition, state) {
  if (!state.bossDefeated) return definition.objective;
  if (state.baseHp <= 0) return "装甲車が大破";
  if (state.over && state.won) return "西新防衛成功！";
  if (state.eventIndex < definition.timeline.length || state.enemySpawn?.pending?.length) {
    if (state.fighters?.some(enemy => unresolvedEnemy(enemy) && enemy.combatReady !== false)) {
      return "増援を迎撃！　装甲車を守れ";
    }
    return "増援が来る！　装甲車を守れ";
  }
  const remaining = state.fighters?.filter(unresolvedEnemy).length;
  return remaining ? `装甲車を守れ！　残り${remaining}体` : "装甲車を守れ！";
}

function twinControlObjective(definition, state) {
  if (state.barricadeHp > 0) return state.bossDefeated ? "中央制御盤を止める" : definition.objective;
  // The panel can break several waves before the twins enter. A fallen ally
  // who turned still blocks the next squad, even after both guards are gone.
  const nextWave = definition.timeline[state.eventIndex];
  if (!state.bossDefeated && !nextWave) return "連携解除・フタゴを撃破";
  const wave = definition.timeline[state.eventIndex - 1]?.wave;
  const target = wave && !state.bossDefeated ? `第${wave}波の敵` : "敵";
  if (state.enemySpawn?.pending?.length) return `${target}を迎撃`;
  const remaining = state.fighters?.filter(unresolvedEnemy).length;
  if (remaining) return `${target}を倒す（残り${remaining}体）`;
  if (nextWave) return nextWave.units.includes(definition.bossEnemyKind) ? "フタゴの出現に備える" : "次の波に備える";
  return state.bossDefeatPending ? "フタゴを撃破" : "昇降路を確保";
}

function bossWaveObjective(definition, state, bossName, fightObjective) {
  if (state.bossDefeatPending) return `${bossName}撃破`;
  const next = definition.timeline[state.eventIndex];
  if (!next) {
    return state.fighters?.some(enemy => enemy.kind === definition.bossEnemyKind && unresolvedEnemy(enemy))
      ? fightObjective : `${bossName}の出現に備える`;
  }
  const wave = definition.timeline[state.eventIndex - 1]?.wave;
  if (state.enemySpawn?.pending?.length && wave) return `第${wave}波の敵を迎撃`;
  const remaining = state.fighters?.filter(unresolvedEnemy).length;
  if (remaining && wave) return `第${wave}波の敵を倒す（残り${remaining}体）`;
  return next.units.includes(definition.bossEnemyKind) ? `${bossName}の出現に備える` : `第${next.wave}波に備える`;
}

function supplyValveObjective(definition, state) {
  if (!(state.stageMission?.powerActivated >= 1)) {
    return stationMissionObjective(state.stageMission, definition.missionConfig) || definition.objective;
  }
  if (state.barricadeVulnerable) return "感染核を破壊";
  return bossWaveObjective(definition, state, "MOTHER", "待機室を守り、MOTHERを倒す");
}

export function objectiveForBattle(definition, state) {
  if (definition.missionConfig?.armoryKey) {
    const status = v100ArmoryKeyStatus(definition, state);
    return status === "protected" ? V100_ARMORY_OBJECTIVE : V100_ARMORY_STATUS_LABELS[status];
  }
  if (definition.missionConfig?.twinControl) return twinControlObjective(definition, state);
  if (definition.missionConfig?.medicalDefense) {
    if (state.baseHp <= 0 || (state.over && !state.won)) return "医療物資を守れなかった";
    if (state.over && state.won) return "医療物資を確保";
    if (!state.bossDefeated && !state.bossDefeatPending) return definition.objective;
    // A fallen ally can turn during the last wave. Only the battle result
    // confirms that the supplies survived, even when no enemies are visible.
    if (state.eventIndex < definition.timeline.length || state.enemySpawn?.pending?.length) {
      return "増援から医療物資を守れ";
    }
    const remaining = state.fighters?.filter(unresolvedEnemy).length;
    return remaining ? `医療物資を守れ！　残り${remaining}体` : "医療物資を守れ";
  }
  if (hasV100LureControl(definition)) {
    return state.barricadeHp <= 0 ? "残る敵を倒して試験棟への道を開く" : V100_LURE_CONTROL_OBJECTIVE;
  }
  const control = v100CorporateControlLabel(definition);
  if (control) {
    if (state.barricadeHp <= 0) return `${control}を破壊した`;
    if (state.barricadeVulnerable) return `${control}を破壊`;
    // Ordinary assault protection opens when the final wave starts; only
    // boss routes require a boss kill. Do not send players after a fake boss.
    return definition.bossUnlocksEnemyBase
      ? definition.objective
      : "警備部隊を迎撃（最終ウェーブで防護解除）";
  }
  if (definition.missionConfig?.v100StageNumber === 29) return researchCoreObjective(state.researchCoreTargets);
  if (definition.missionConfig?.v100StageNumber === 30) return finalDefenseObjective(definition, state);
  if (definition.missionConfig?.v100StageNumber === 3) {
    return state.bossDefeated ? "残存感染体を掃討" : definition.objective;
  }
  if (hasEstuaryFloodgate(definition.missionType, definition.missionConfig)) {
    return floodgateReadout(state.stageMission, state.bossDefeated === true && state.bossDefeatPending !== true).objective;
  }
  if (hasArchiveExtraction(definition.missionType, definition.missionConfig)) {
    const remaining = Math.max(0, Math.ceil(definition.defenseEndAt - state.time));
    return archiveExtractionReadout(state.stageMission, remaining).objective;
  }
  if (hasClinicalRescue(definition.missionType, definition.missionConfig)) return clinicalRescueReadout(state.stageMission).objective;
  const defense = v100DefenseStatus(definition, state);
  if (defense) return defense.objective;
  if (definition.operationCategory === "outbreak") {
    return state.bossDefeated ? "残存感染体を掃討" : definition.objective;
  }
  if (definition.missionType === "timed-defense") {
    const remaining = Math.max(0, Math.ceil(definition.defenseEndAt - Math.max(definition.prepSeconds, state.time)));
    const hudLabel = definition.missionConfig?.hudLabel ?? "救援部隊の撤収";
    return `${hudLabel}まで ${remaining}秒`;
  }
  if (definition.missionType === STATION_MISSION_TYPES.ESCORT
    || definition.missionType === STATION_MISSION_TYPES.SEQUENTIAL_SEAL) {
    // Reaching the destination does not end an escort battle: unresolved
    // waves can still destroy the vehicle. Keep that responsibility visible
    // until the actual battle result, rather than announcing safety early.
    if (definition.missionType === STATION_MISSION_TYPES.ESCORT
      && state.stageMission?.completed === true && state.stageMission.failed !== true
      && state.over !== true) {
      if (definition.missionConfig?.convoyInterception === true) {
        return "冷蔵車3台を確保。敵を倒して守れ";
      }
      if (definition.missionConfig?.bridgeEscort === true) return "搬送車は対岸に到着。残る敵を倒して守れ";
      const target = definition.missionConfig?.targetLabel || "保守台車";
      return `${target}は到着。残る敵を倒して守れ`;
    }
    return stationMissionObjective(state.stageMission, definition.missionConfig) || definition.objective;
  }
  if (definition.missionType === "assault") {
    return definition.missionConfig?.target === "infected-relay"
      ? "感染中継点を破壊"
      : "感染拠点を破壊";
  }
  if (definition.missionType === "boss-assault") {
    if (hasBayEvacuation(definition.missionType, definition.missionConfig)) return bayEvacuationObjective(state.stageMission, state.bossDefeated);
    if (hasRailEvacuation(definition.missionType, definition.missionConfig)) {
      if (!state.stageMission?.completed) return stationMissionObjective(state.stageMission, definition.missionConfig) || definition.objective;
      if (state.bossDefeated) return "民間車両は退避済み。残る敵を倒す";
      return bossWaveObjective(definition, state, "オオグチ", "民間車両は退避済み。オオグチを倒す");
    }
    if (hasSupplyValve(definition.missionType, definition.missionConfig)) {
      return supplyValveObjective(definition, state);
    }
    if (definition.missionConfig?.v100StageNumber === 5) {
      if (state.barricadeHp <= 0) return "残る敵を倒して退路を守る";
      if (!state.barricadeVulnerable) {
        if (Array.isArray(state.fighters) && !state.bossDefeatPending && !state.bossDefeated
          && !state.fighters.some(fighter => fighter.side === "zombie" && fighter.kind === definition.bossEnemyKind)) {
          return "退路を守る";
        }
        return "改札喰いを撃破";
      }
    }
    return state.barricadeVulnerable ? "感染核を破壊" : definition.objective;
  }
  return objectiveFor(state.phase, state.barricadeVulnerable);
}

export function battleOutcomeFor(definition, state) {
  if (state.baseHp <= 0) return "lost";
  if (definition.missionConfig?.v100StageNumber === 29) {
    return researchCoreComplete(state.researchCoreTargets) && state.wavesResolved === true ? "won" : null;
  }
  if (([3, 5, 30].includes(definition.missionConfig?.v100StageNumber) || definition.missionConfig?.medicalDefense
       || definition.missionConfig?.twinControl) && state.wavesResolved !== true) return null;
  if (definition.operationCategory === "outbreak") {
    if (state.bossDefeated !== true) return null;
    const livingEnemies = Array.isArray(state.fighters)
      && state.fighters.some((fighter) => (
        fighter?.side === "zombie"
        && Number(fighter?.hp) > 0
        && fighter?.contained !== true
      ));
    const pendingEnemies = Array.isArray(state.enemySpawn?.pending)
      && state.enemySpawn.pending.length > 0;
    const pendingWaves = Number(state.eventIndex) < definition.timeline.length;
    return livingEnemies || pendingEnemies || pendingWaves ? null : "won";
  }
  if (definition.missionType === STATION_MISSION_TYPES.ESCORT
    || definition.missionType === STATION_MISSION_TYPES.SEQUENTIAL_SEAL) {
    const missionOutcome = stationMissionOutcome({ runtime: state.stageMission, baseHp: state.baseHp });
    if (missionOutcome !== "won") return missionOutcome;
    return state.wavesResolved === true ? "won" : null;
  }
  const baseMaxHp = Number.isFinite(Number(state.baseMaxHp)) && Number(state.baseMaxHp) > 0
    ? Number(state.baseMaxHp)
    : definition.baseMaxHp;
  const clearRatio = definition.starThresholds?.[1] ?? 0;
  const hasClearHp = Number(state.baseHp) / baseMaxHp >= clearRatio;
  if (hasEstuaryFloodgate(definition.missionType, definition.missionConfig)) {
    if (!state.stageMission?.completed || state.bossDefeated !== true || state.bossDefeatPending === true || state.wavesResolved !== true) return null;
    return hasClearHp ? "won" : "lost";
  }
  if (hasRailEvacuation(definition.missionType, definition.missionConfig) || hasBayEvacuation(definition.missionType, definition.missionConfig)) {
    if (state.stageMission?.failed) return "lost";
    if (!state.stageMission?.completed || state.bossDefeated !== true || state.bossDefeatPending === true || state.wavesResolved !== true) return null;
    return hasClearHp ? "won" : "lost";
  }
  if ([3, 30].includes(definition.missionConfig?.v100StageNumber)) {
    if (state.bossDefeated !== true || state.bossDefeatPending === true || state.barricadeVulnerable !== true) return null;
    return hasClearHp ? "won" : "lost";
  }
  if (definition.missionConfig?.medicalDefense || definition.missionConfig?.twinControl) {
    if (state.bossDefeated !== true || state.bossDefeatPending === true) return null;
    if (definition.missionConfig?.twinControl && state.barricadeHp > 0) return null;
    return hasClearHp ? "won" : "lost";
  }
  if (definition.missionType === "timed-defense") {
    if (state.time < definition.defenseEndAt) return null;
    if ((hasArchiveExtraction(definition.missionType, definition.missionConfig)
      || hasClinicalRescue(definition.missionType, definition.missionConfig)) && !state.stageMission?.completed) return null;
    return hasClearHp ? "won" : "lost";
  }
  if (definition.bossUnlocksEnemyBase
    && Number(state.barricadeHp) <= 0
    && (state.bossDefeated !== true || state.barricadeVulnerable !== true)) return null;
  if (hasSupplyValve(definition.missionType, definition.missionConfig)
    && !(state.stageMission?.powerActivated >= 1)) return null;
  if (hasV100LureControl(definition) && state.wavesResolved !== true) return null;
  if (definition.missionConfig?.armoryKey
    && (state.wavesResolved !== true || !state.stageMission?.armoryKeyRecovered)) return null;
  const assaultOutcome = battleOutcome(state.baseHp, state.barricadeHp);
  return assaultOutcome === "won" && !hasClearHp ? "lost" : assaultOutcome;
}
