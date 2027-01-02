import { normalizeSurvivalRun, SURVIVAL_RUN_PHASES, isUnlockedSurvivalStartWave, survivalHighestStartWave } from './survival.js';
import { v100DiscoveredBosses } from './v100BossProgress.js';
import { V100_BATTLE_ADAPTER, v100FormationCombatKinds, v100SupportSupplyFor } from './v100BattleAdapter.js';
import { V100_STAGE_IDS, V100_UNITS, v100SupportFor } from './v100Registry.js';
import { v100EquipmentFor, v100OpeningSupportGauge } from './v100Equipment.js';
import { SURVIVAL_NORMAL_ENEMY_KINDS, survivalWaveSpawnPlan } from './survivalBattleRuntime.js';
import { normalizeV100BattleReport } from './v100BattleReport.js';
import { readV100SurvivalSquad } from './v100SurvivalSquad.js';

const kinds = V100_BATTLE_ADAPTER.BOSS_KIND_BY_V100_ID;
const equipmentCounts = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
  .filter(([id, quantity]) => v100EquipmentFor(id) && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 999));
const number = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value)))) : 0;
const wave = value => Math.min(1_000_000, number(value));
export const v100SurvivalRunIdValid = id => typeof id === 'string' && id.length > 0 && id.length <= 160 && id.trim() === id && !/[\u0000-\u001f]/.test(id);
export const v100SurvivalBossPool = receipts => v100DiscoveredBosses(receipts).map(boss => kinds[boss.id]);
export const v100SurvivalBossForKind = (receipts, kind) => v100DiscoveredBosses(receipts).find(boss => kinds[boss.id] === kind) ?? null;
export const v100SurvivalReceipt = (runId, suffix) => `v100:survival:${runId}:${suffix}`;

export function v100SurvivalStartChoice(waveInput, highestCompletedWave) {
  const highestStart = survivalHighestStartWave(highestCompletedWave);
  const startWave = highestStart === 1 ? 1 : Number(waveInput);
  return { highestStart, startWave, validStart: isUnlockedSurvivalStartWave(startWave, highestCompletedWave) };
}

function validSnapshot(run, receipts, ownedUnitIds) {
  if (!run || run.modePolicy !== 'v100' || !v100SurvivalRunIdValid(run.runId)) return false;
  const pool = v100SurvivalBossPool(receipts), owned = new Set(ownedUnitIds);
  if (!run.bossPool.length || run.bossPool.some(kind => !pool.includes(kind))) return false;
  if (!run.formation.unitIds.length || run.formation.unitIds.some(id => !owned.has(id) || !V100_UNITS.some(unit => unit.id === id))) return false;
  if (![680, 760, 840, 920, 1000, 1080].includes(run.crawler.maxHp)) return false;
  const gear = [...run.formation.tacticalEquipmentIds, ...Object.values(run.formation.personalEquipmentByUnit).flat()].filter(Boolean);
  return gear.every(id => v100EquipmentFor(id));
}

export function normalizeV100SurvivalProgress(raw, receipts, ownedUnitIds) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const committed = new Set(receipts), run = normalizeSurvivalRun(source.active?.run);
  const squad = readV100SurvivalSquad(source.active?.squad, run);
  const hasStart = run && committed.has(v100SurvivalReceipt(run.runId, 'start'));
  const finalized = run && committed.has(v100SurvivalReceipt(run.runId, 'result'));
  const hasCheckpoint = run && (run.lastCompletedWave === run.startWave - 1
    || committed.has(v100SurvivalReceipt(run.runId, `checkpoint:${run.lastCompletedWave}`)));
  const active = validSnapshot(run, receipts, ownedUnitIds) && hasStart && !finalized && hasCheckpoint
    && [SURVIVAL_RUN_PHASES.WAVE_READY, SURVIVAL_RUN_PHASES.UPGRADE_SELECTION].includes(run.phase)
    ? { run, ...(squad ? { squad } : {}), equippedSupportId: v100SupportFor(source.active.equippedSupportId)?.id ?? null,
      initialSupportGauge: v100OpeningSupportGauge(run.formation),
      equipmentRewardsTracked: source.active.equipmentRewardsTracked === true,
      receivedEquipmentById: equipmentCounts(source.active.receivedEquipmentById),
      previousHighestCompletedWave: wave(source.active.previousHighestCompletedWave ?? source.highestCompletedWave) } : null;
  const prior = source.lastResult;
  const lastResult = v100SurvivalRunIdValid(prior?.runId) && committed.has(v100SurvivalReceipt(prior.runId, 'result'))
    ? { runId: prior.runId, endReason: String(prior.endReason ?? ''), reachedWave: wave(prior.reachedWave), completedWave: wave(prior.completedWave),
      ...(isUnlockedSurvivalStartWave(prior.startWave, wave(source.highestCompletedWave)) && prior.startWave - 1 <= wave(prior.completedWave)
        ? { startWave: prior.startWave } : {}),
      kills: number(prior.kills), clearedBosses: number(prior.clearedBosses), elapsedSeconds: number(prior.elapsedSeconds),
      totalCaps: number(prior.totalCaps), finalCaps: number(prior.finalCaps), finishedAt: String(prior.finishedAt ?? ''),
      equipmentRewardsTracked: prior.equipmentRewardsTracked === true, receivedEquipmentById: equipmentCounts(prior.receivedEquipmentById),
      newHighestCompletedWave: prior.newHighestCompletedWave === true, battleReport: normalizeV100BattleReport(prior.battleReport) } : null;
  return { active, lastResult, view: active ? 'battle' : source.view === 'result' && lastResult ? 'result' : 'hub',
    highestCompletedWave: wave(source.highestCompletedWave), highestReachedWave: wave(source.highestReachedWave), totalRuns: number(source.totalRuns),
    clearCounts: Object.fromEntries(v100DiscoveredBosses(receipts).map(boss => [boss.id,
      [...committed].filter(receipt => typeof receipt === 'string' && receipt.startsWith('v100:survival:') && receipt.endsWith(`:boss:${boss.id}`)).length])),
  };
}

// Prepare the next five-wave block, including the previous wave's death art.
// The existing asset readiness gate pauses combat while a changed plan loads.
// Do not decode every discovered boss and every future specialist at once.
export function v100SurvivalEnemyKinds(run) {
  const kinds = new Set(SURVIVAL_NORMAL_ENEMY_KINDS);
  const options = { bossPool: run.bossPool, lastBossKind: run.lastBossKind, strictBossPool: true };
  if (run.lastBossKind) kinds.add(run.lastBossKind);
  if (run.lastCompletedWave > 0) {
    for (const kind of survivalWaveSpawnPlan(run.lastCompletedWave, options).units) {
      if (!run.bossPool.includes(kind)) kinds.add(kind);
    }
  }
  const first = run.lastCompletedWave + 1, last = Math.ceil(first / 5) * 5;
  for (let wave = first; wave <= last; wave++) {
    for (const kind of survivalWaveSpawnPlan(wave, options).units) kinds.add(kind);
  }
  return [...kinds];
}

export function v100SurvivalSession(active, settings) {
  const run = active.run;
  return { stageId: V100_STAGE_IDS[0], resultId: run.runId, displayName: 'サバイバル',
    formationKinds: v100FormationCombatKinds(run.formation.unitIds), enemyKinds: v100SurvivalEnemyKinds(run),
    selectedSupply: v100SupportSupplyFor(active.equippedSupportId), equippedSupportId: active.equippedSupportId,
    unitLevels: { ...run.formation.unitLevelsByUnit }, vehicleMaxHp: run.crawler.maxHp,
    equipmentSnapshot: run.formation, initialSupportGauge: active.initialSupportGauge, settings, survivalRun: run,
    survivalSquad: active.squad };
}
