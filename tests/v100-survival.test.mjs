import assert from "node:assert/strict";
import test from "node:test";
import { V100_BOSSES } from "../app/v100Registry.js";
import { createDefaultV100Save, normalizeV100Save, serializeV100Save, deserializeV100Save } from "../app/v100Save.js";
import { beginV100Survival, checkpointV100Survival, selectV100SurvivalUpgrade, settleV100Survival, dismissV100SurvivalResult } from "../app/v100SurvivalTransactions.js";
import { v100SurvivalBossPool, v100SurvivalSession } from "../app/v100Survival.js";
import { captureV100SurvivalSquad } from "../app/v100SurvivalSquad.js";
import { beginV100Outbreak } from "../app/v100Transactions.js";
import { v100EquipmentQuantityCap } from "../app/v100Equipment.js";
import { createSurvivalRun, normalizeSurvivalRun, beginSurvivalWave, completeSurvivalWave, endSurvivalRun, normalizeSurvivalBossPool, SURVIVAL_END_REASONS } from "../app/survival.js";
import { survivalHudSnapshot, survivalWaveReward, selectSurvivalBossKind, survivalWaveSpawnPlan, advanceSurvivalCombat, createSurvivalCombatRuntime, captureUnfinishedSurvivalCombatStats } from "../app/survivalBattleRuntime.js";

const reload = save => deserializeV100Save(serializeV100Save(save)).save;
test("withdrawal shows only CAPS paid on exit, including after a boss checkpoint", () => {
  const started = beginV100Survival(ready(), { runId: "withdrawal-preview" }).save;
  const firstRun = started.survival.active.run;
  const afterBoss = choose(checkpointV100Survival(started, completeThrough(firstRun, 5)).save).save;
  for (const save of [started, reload(afterBoss)]) {
    const run = save.survival.active.run;
    for (const current of [run, completeThrough(run, run.currentWave), completeThrough(run, run.currentWave + 1)]) {
      const preview = survivalHudSnapshot(current).pendingCaps;
      const result = settleV100Survival(save, endSurvivalRun(current, SURVIVAL_END_REASONS.WITHDRAWAL));
      assert.equal(result.applied, true);
      assert.equal(preview, result.save.caps - save.caps);
      assert.equal(preview, result.save.survival.lastResult.finalCaps);
    }
  }
});

test("survival discloses only equipment actually received, contribution and a new best across reload", () => {
  const prepared = ready();
  const full = survivalWaveReward(5).equipmentGrants[0];
  prepared.equipment.inventory[full.equipmentId] = v100EquipmentQuantityCap(full.equipmentId);
  const begun = beginV100Survival(normalizeV100Save(prepared), { runId: "reward-disclosure" }).save;
  const incoming = completeThrough(begun.survival.active.run, 5);
  incoming.stats.damageByUnit = { gunner: 160 };
  incoming.stats.damageTakenByUnit = { gunner: 45 };
  incoming.stats.healingByUnit = { medic: 70 };
  const checkpointed = reload(checkpointV100Survival(begun, incoming).save);
  assert.equal(checkpointed.survival.active.run.checkpointRewards.at(-1).reward.equipmentGrants.some(grant => grant.equipmentId === full.equipmentId), false);
  assert.equal(checkpointed.survival.active.receivedEquipmentById[full.equipmentId], undefined);
  assert.equal(checkpointV100Survival(checkpointed, incoming).applied, false);
  const selected = choose(checkpointed).save;
  const ended = endSurvivalRun(selected.survival.active.run, SURVIVAL_END_REASONS.WITHDRAWAL);
  const final = reload(settleV100Survival(selected, ended).save).survival.lastResult;
  assert.equal(final.equipmentRewardsTracked, true); assert.equal(final.newHighestCompletedWave, true);
  assert.ok(final.battleReport.units.some(unit => unit.damage === 160 && unit.damageTaken === 45));
  assert.ok(final.battleReport.units.some(unit => unit.healing === 70));
  const empty = beginV100Survival(ready(), { runId: "equipment-received" }).save;
  const gained = reload(checkpointV100Survival(empty, completeThrough(empty.survival.active.run, 5)).save);
  for (const grant of gained.survival.active.run.checkpointRewards.at(-1).reward.equipmentGrants) assert.equal(gained.survival.active.receivedEquipmentById[grant.equipmentId], gained.equipment.inventory[grant.equipmentId]);
});
function ready(boss = V100_BOSSES[0]) { const save = createDefaultV100Save(); save.campaignStarted = true; save.flowState.phase = "map"; save.receipts = [boss.firstDefeatReceipt]; save.formationSlots = Array(7).fill(save.ownedUnitIds[0]); return normalizeV100Save(save); }
function completeThrough(run, finalWave, hp = 540) {
  let current = run;
  for (let wave = run.currentWave; wave <= finalWave; wave++) {
    current = beginSurvivalWave(current);
    const boss = selectSurvivalBossKind({ waveNumber: wave, bossPool: current.bossPool, lastBossKind: current.lastBossKind, strictBossPool: true });
    if (boss) current = { ...current, lastBossKind: boss };
    current = completeSurvivalWave(current, { kills: 3, bossKills: boss ? 1 : 0, crawlerHp: hp, battleSeconds: 10,
      enemyDefeatsByKind: boss ? { [boss]: 1, walker: 2 } : { walker: 3 }, reward: survivalWaveReward(wave) });
  }
  return current;
}
function choose(save) { const run = save.survival.active.run; return selectV100SurvivalUpgrade(save, run.runId, run.pendingUpgradeChoices[0]); }

test("withdrawal and wave clear count only new kills on top of the resumed HUD", () => {
  const started = beginV100Survival(ready(), { runId: "resumed-kills" }).save;
  const checkpoint = checkpointV100Survival(started, completeThrough(started.survival.active.run, 5)).save;
  const run = choose(checkpoint).save.survival.active.run;
  const queued = advanceSurvivalCombat(createSurvivalCombatRuntime(run), run, {
    seconds: 2, crawlerHp: 540, livingHumanCount: 6, totalKills: run.stats.kills,
  });
  const frame = {
    seconds: 1 / 60, crawlerHp: 540, livingHumanCount: 6, totalKills: run.stats.kills + 2,
    combatStats: { enemyDefeatsByKind: { walker: 2 } }, activeEnemyCount: 0, pendingSpawnCount: 0,
  };
  const withdrawn = captureUnfinishedSurvivalCombatStats(queued.runtime, queued.run, frame);
  const cleared = advanceSurvivalCombat(queued.runtime, queued.run, frame).run;
  assert.equal(cleared.lastCompletedWave, 6);
  assert.equal(withdrawn.stats.kills, 17);
  assert.equal(cleared.stats.kills, 17);
});

test("only surviving crew and paid reserves cross a checkpoint, never an active attack", () => {
  const started = beginV100Survival(ready(), { runId: "squad-boundary" }).save;
  const run = completeThrough(started.survival.active.run, 5);
  const [kind] = v100SurvivalSession(started.survival.active, started.settings).formationKinds;
  const fighter = { side: "human", kind, hp: 12, lane: 2, anchorLane: null, x: 432, cooldown: -.01,
    supportCooldown: 2, targetId: 5, manualAbility: { kind, phase: "cooldown", cooldownRemaining: 4 } };
  const game = { survivalRun: { ...run, temporaryUpgradeStacks: { "rapid-redeployment": 1 } },
    energy: 10, scrap: 1, supportGauge: 6, formationKinds: [kind], deployCooldowns: { [kind]: 9.2 }, deployQueue: [kind],
    fighters: [fighter, { ...fighter, side:"zombie" }, { ...fighter, hp:0 }, { ...fighter, mayoRetreat:{} },
      { ...fighter, gateEntering:true, manualAbility:{ kind, phase:"windup", windupRemaining:.2, target:{id:7} } }] };
  assert.equal(captureV100SurvivalSquad({ ...game, survivalRun:null }), null);
  const squad = captureV100SurvivalSquad(game);
  game.deployQueue.pop();
  fighter.hp = 0;
  assert.equal(squad.members.length, 2);
  assert.equal(squad.members[0].hp, 12);
  assert.equal(squad.members[0].anchorLane, 2);
  assert.equal(squad.members[0].manualCooldown, 4);
  assert.equal(squad.members[0].cooldown, 0);
  assert.equal(squad.members[1].entering, true);
  assert.ok(squad.members[1].manualCooldown > 0);
  assert.ok(!JSON.stringify(squad).includes("target"));
  assert.ok(Math.abs(squad.redeploy[kind] - 10) < 1e-8);
  assert.deepEqual(squad.queue, [kind]);
});

test("reopening either side of a boss choice keeps the wounded squad without another reward", () => {
  const start = beginV100Survival(ready(), { runId: "squad-reload" }).save;
  const completed = completeThrough(start.survival.active.run, 5);
  const kind = v100SurvivalSession(start.survival.active, start.settings).formationKinds[0];
  const first = { kind, hp: 21.5, lane: 0, anchorLane: 1, x: 512, entering: false, cooldown: .25, supportCooldown: 0, manualCooldown: 7 };
  const squad = { runId: completed.runId, wave: 5, energy: 44, scrap: 470, supportGauge: 28,
    members: [first, { ...first, lane: 2, hp: 14, manualCooldown: 3 }], queue: [kind], redeploy: { [kind]: 8 } };
  const applied = checkpointV100Survival(start, completed, { squad });
  assert.equal(applied.applied, true);
  const pending = reload(applied.save);
  const next = reload(choose(pending).save);
  for (const save of [pending, next]) {
    assert.deepEqual(v100SurvivalSession(save.survival.active, save.settings).survivalSquad, squad);
    assert.equal(save.caps, applied.save.caps);
    assert.deepEqual(save.equipment, applied.save.equipment);
    assert.equal(checkpointV100Survival(save, completed, { squad }).applied, false);
  }
  assert.equal(choose(next).applied, false);
  const later = completeThrough(next.survival.active.run, 10);
  const replaced = checkpointV100Survival(next, later, { squad: { ...squad, wave: 10, members: [first] } });
  assert.equal(replaced.applied, true);
  assert.deepEqual(reload(replaced.save).survival.active.squad.members, [first]);
  for (const invalid of [undefined, { ...squad, runId: "other" }, { ...squad, wave: 10 },
    { ...squad, members: Array(7).fill(first) }, { ...squad, queue: ["bad"] },
    ...[{ kind:"unknown" }, { hp:0 }, { lane:9 }, { manualCooldown:-1 }].map(p => ({...squad, members:[{ ...first, ...p }]}))]) {
    const legacy = reload({ ...pending, survival:{ ...pending.survival, active:{ ...pending.survival.active, squad:invalid } } });
    assert.equal(legacy.survival.active.squad, undefined);
    assert.equal(legacy.survival.active.run.lastCompletedWave, 5);
    assert.equal(legacy.caps, pending.caps);
    assert.equal(choose(legacy).applied, true);
  }
});

test("a lethal projectile must be recorded before a survival checkpoint snapshots combat stats", () => {
  const save = beginV100Survival(ready(), { runId: "projectile-before-defeat-ledger" }).save;
  const waveReady = completeThrough(save.survival.active.run, 4);
  const metrics = { enemyDefeatsByKind: { walker: 12 } };
  const queued = advanceSurvivalCombat(createSurvivalCombatRuntime(waveReady), waveReady, {
    seconds: 2, crawlerHp: 540, livingHumanCount: 7, totalKills: 12, combatStats: metrics,
  });
  // The projectile phase has reduced the last boss to zero HP, but the later
  // defeat ledger has not incremented kills or enemyDefeatsByKind yet.
  const unresolved = advanceSurvivalCombat(queued.runtime, queued.run, {
    seconds: 1 / 60, crawlerHp: 540, livingHumanCount: 7, bossCombatReady: true,
    activeEnemyCount: 0, pendingSpawnCount: 0, pendingDefeatCount: 1,
    totalKills: 12, combatStats: metrics,
  });
  assert.equal(unresolved.run.lastCompletedWave, 4);
  assert.equal(unresolved.events.some(event => event.type === "checkpoint"), false);
  const recorded = advanceSurvivalCombat(unresolved.runtime, unresolved.run, {
    seconds: 1 / 60, crawlerHp: 540, livingHumanCount: 7,
    activeEnemyCount: 0, pendingSpawnCount: 0, pendingDefeatCount: 0,
    totalKills: 13, combatStats: { enemyDefeatsByKind: { walker: 12, takuya: 1 } },
  });
  assert.equal(recorded.run.lastCompletedWave, 5);
  assert.equal(recorded.run.stats.enemyDefeatsByKind.takuya, 1);
  assert.equal(recorded.run.stats.kills, 13);
  const outcome = checkpointV100Survival(save, recorded.run);
  assert.equal(outcome.applied, true);
  assert.equal(outcome.save.caps, 110);
  assert.equal(checkpointV100Survival(reload(outcome.save), recorded.run).applied, false);
});

test("V1 survival queues both FUTAGO bodies and awards one boss checkpoint only after both die", () => {
  const begun = beginV100Survival(ready(V100_BOSSES.find(b => b.id === "boss-futago")), { runId: "actual-twins" }).save;
  const run = completeThrough(begun.survival.active.run, 4);
  const queued = advanceSurvivalCombat(createSurvivalCombatRuntime(run), run, {
    seconds: 2, crawlerHp: 540, livingHumanCount: 7, activeEnemyCount: 0, pendingSpawnCount: 0,
  });
  const plan = queued.events.find(event => event.type === "queue-wave").plan;
  assert.equal(plan.bossKind, "futago");
  assert.equal(plan.units.filter(kind => kind === "futago").length, 2);
  const oneDead = { seconds: .1, crawlerHp: 540, livingHumanCount: 7, activeEnemyCount: 1,
    pendingSpawnCount: 0, bossCombatReady: true, totalKills: 1, combatStats: { enemyDefeatsByKind: { futago: 1 } } };
  const engaged = advanceSurvivalCombat(queued.runtime, queued.run, oneDead);
  assert.equal(engaged.run.lastCompletedWave, 4);
  assert.equal(engaged.events.some(event => event.type === "checkpoint"), false);
  const withdrawal = captureUnfinishedSurvivalCombatStats(engaged.runtime, engaged.run, oneDead);
  assert.equal(withdrawal.stats.bossKills, 0, "one defeated body is no defeated source boss");
  const bothDead = { ...oneDead, activeEnemyCount: 0, totalKills: 2, combatStats: { enemyDefeatsByKind: { futago: 2 } } };
  const cleanupWithdrawal = captureUnfinishedSurvivalCombatStats(engaged.runtime, engaged.run, bothDead);
  assert.equal(cleanupWithdrawal.stats.bossKills, 1);
  const cleared = advanceSurvivalCombat(engaged.runtime, engaged.run, bothDead);
  assert.equal(cleared.run.stats.bossKills, 1);
  assert.equal(cleared.run.stats.enemyDefeatsByKind.futago, 2, "physical defeat records retain both bodies");
  const paid = checkpointV100Survival(begun, cleared.run);
  assert.equal(paid.applied, true);
  assert.equal(paid.save.survival.clearCounts["boss-futago"], 1);
  assert.equal(checkpointV100Survival(paid.save, cleared.run).applied, false);
  for (const wave of [5, 10, 1000]) assert.ok(survivalWaveSpawnPlan(wave, { bossPool: ["futago"], strictBossPool: true }).units.length <= 32);
  assert.equal(survivalWaveSpawnPlan(5, { bossPool: ["futago", "takuya"] }).units.filter(kind => kind === "futago").length, 1);
});

test("V1 preserves the exact receipt pool and seven ordered duplicate slots; legacy semantics remain", () => {
  assert.deepEqual(normalizeSurvivalBossPool(["takuya"]), ["takuya", "gate-eater"]);
  assert.deepEqual(normalizeSurvivalBossPool([], { strict: true }), []);
  assert.equal(selectSurvivalBossKind({ waveNumber: 5, bossPool: [], strictBossPool: true }), null);
  assert.throws(() => survivalWaveSpawnPlan(5, { bossPool: [], strictBossPool: true }));
  const old = createSurvivalRun({ runId: "old", formation: { unitIds: Array(7).fill("unit-hachi") } });
  assert.equal(old.formation.unitIds.length, 1); assert.equal(Object.hasOwn(old, "modePolicy"), false);
  const current = reload(beginV100Survival(ready(), { runId: "current" }).save).survival.active.run;
  assert.deepEqual(current.bossPool, ["takuya"]); assert.equal(current.formation.unitIds.length, 7); assert.equal(current.modePolicy, "v100");
  for (const n of [5, 10, 15, 20]) assert.equal(survivalWaveSpawnPlan(n, { bossPool: current.bossPool, lastBossKind: "takuya", strictBossPool: true }).bossKind, "takuya");
  assert.deepEqual(normalizeSurvivalRun(current), current);
});

for (const boss of V100_BOSSES) test(`${boss.id} checkpoint and choice persist exactly once without Story changes`, () => {
  const initial = ready(boss), begun = beginV100Survival(initial, { runId: boss.id }); assert.equal(begun.applied, true);
  const raw = completeThrough(begun.save.survival.active.run, 5);
  const outcome = checkpointV100Survival(begun.save, raw); assert.equal(outcome.applied, true);
  const saved = reload(outcome.save);
  assert.equal(saved.caps, 110); assert.equal(saved.bosses.defeatCounts[boss.id], 2); assert.equal(saved.survival.clearCounts[boss.id], 1);
  assert.equal(saved.equipment.inventory["survival-field-kit"], 1); assert.equal(saved.survival.active.run.crawler.hp, 540);
  assert.deepEqual(saved.completedStageIds, initial.completedStageIds); assert.deepEqual(saved.availableStageIds, initial.availableStageIds); assert.deepEqual(saved.ownedUnitIds, initial.ownedUnitIds);
  assert.equal(checkpointV100Survival(saved, raw).applied, false);
  const id = saved.survival.active.run.pendingUpgradeChoices[0], selected = selectV100SurvivalUpgrade(saved, boss.id, id);
  assert.equal(selected.applied, true); assert.equal(selected.save.survival.active.run.temporaryUpgradeStacks[id], 1);
  const resumed = reload(selected.save); assert.equal(resumed.survival.active.run.phase, "wave-ready");
  assert.equal(selectV100SurvivalUpgrade(resumed, boss.id, id).applied, false); assert.equal(resumed.caps, 110);
});

test("partial defeat and withdrawal pay completed normal waves, never an unfinished boss", () => {
  for (const reason of [SURVIVAL_END_REASONS.WITHDRAWAL, SURVIVAL_END_REASONS.CRAWLER_DESTROYED]) {
    let save = beginV100Survival(ready(), { runId: reason }).save;
    save = checkpointV100Survival(save, completeThrough(save.survival.active.run, 5)).save;
    save = choose(save).save;
    let run = completeThrough(save.survival.active.run, 9);
    run = beginSurvivalWave(run); run.stats.enemyDefeatsByKind.takuya += 1; run.stats.bossKills += 1;
    const ended = endSurvivalRun(run, reason), outcome = settleV100Survival(save, ended); assert.equal(outcome.applied, true);
    const result = reload(outcome.save); assert.equal(result.caps, 232); assert.equal(result.survival.lastResult.finalCaps, 122);
    assert.equal(result.bosses.defeatCounts[V100_BOSSES[0].id], 2); assert.equal(result.survival.clearCounts[V100_BOSSES[0].id], 1);
    assert.equal(result.survival.lastResult.clearedBosses, 1); assert.equal(result.survival.highestCompletedWave, 9);
    assert.equal(result.survival.highestReachedWave, 10); assert.equal(result.survival.active, null);
    assert.equal(settleV100Survival(result, ended).applied, false); assert.equal(result.survival.totalRuns, 1);
    assert.equal(dismissV100SurvivalResult(result).save.survival.view, "hub");
  }
});

test("late starts require completed milestones and cannot earn skipped rewards or boss counts", () => {
  let save = ready(); assert.equal(beginV100Survival(save, { runId: "locked", startWave: 11 }).applied, false);
  save = beginV100Survival(save, { runId: "full" }).save;
  for (const wave of [5, 10, 15, 20]) { save = checkpointV100Survival(save, completeThrough(save.survival.active.run, wave)).save; save = choose(save).save; }
  assert.equal(save.bosses.defeatCounts[V100_BOSSES[0].id], 5); assert.equal(save.ownedUnitIds.length, ready().ownedUnitIds.length);
  save = settleV100Survival(save, endSurvivalRun(save.survival.active.run, SURVIVAL_END_REASONS.WITHDRAWAL)).save;
  save = dismissV100SurvivalResult(save).save;
  const caps = save.caps, count = save.bosses.defeatCounts[V100_BOSSES[0].id];
  const late = beginV100Survival(save, { runId: "late", startWave: 21 }); assert.equal(late.applied, true);
  const ended = settleV100Survival(late.save, endSurvivalRun(late.save.survival.active.run, SURVIVAL_END_REASONS.WITHDRAWAL)).save;
  assert.equal(ended.caps, caps); assert.equal(ended.bosses.defeatCounts[V100_BOSSES[0].id], count); assert.equal(ended.survival.lastResult.totalCaps, 0);
  const settled = reload(ended);
  const retry = { runId: "retry", startWave: 21, retryOf: "late" };
  assert.equal(settled.survival.lastResult.startWave, 21);
  assert.equal(settled.survival.lastResult.completedWave, 20);
  assert.equal(beginV100Survival(settled, { ...retry, startWave: 1 }).applied, false);
  assert.equal(beginV100Survival(settled, { ...retry, retryOf: "stale" }).applied, false);
  const restarted = beginV100Survival(settled, retry);
  assert.equal(restarted.applied, true);
  assert.equal(restarted.save.survival.active.run.startWave, 21);
  assert.equal(restarted.save.caps, caps);
  assert.equal(restarted.save.survival.totalRuns, settled.survival.totalRuns);
  assert.deepEqual(restarted.save.survival.lastResult, settled.survival.lastResult);
  assert.equal(beginV100Survival(restarted.save, retry).applied, false);
  const legacy = structuredClone(settled);
  delete legacy.survival.lastResult.startWave;
  assert.equal(reload(legacy).survival.lastResult.startWave, undefined);
  assert.equal(beginV100Survival(legacy, retry).applied, false);
  assert.equal(dismissV100SurvivalResult(legacy).applied, true);
});

test("invalid starting points preserve the save and a completed record only offers playable waves", () => {
  const save = ready();
  save.survival.highestCompletedWave = 1_000_000;
  for (const startWave of [0, 5, 10.5, 1_000_001]) {
    const result = beginV100Survival(save, { runId: "wrong-point", startWave });
    assert.equal(result.applied, false);
    assert.equal(result.reason, "invalid-survival-start");
    assert.equal(result.save.survival.active, null);
    assert.deepEqual(result.save.receipts, save.receipts);
  }
  const last = beginV100Survival(save, { runId: "last-point", startWave: 999_991 });
  assert.equal(last.applied, true);
  assert.equal(last.save.survival.active.run.startWave, 999_991);
});

test("undiscovered, prototype, competing and substituted runs cannot enter or settle", () => {
  const empty = createDefaultV100Save(); empty.flowState.phase = "map"; empty.bosses.discoveredIds = V100_BOSSES.map(b => b.id);
  assert.deepEqual(v100SurvivalBossPool(empty.receipts), []); assert.equal(beginV100Survival(empty, { runId: "none" }).applied, false);
  const initial = ready(), begun = beginV100Survival(initial, { runId: "valid" }).save, run = completeThrough(begun.survival.active.run, 5);
  assert.equal(beginV100Outbreak(begun, V100_BOSSES[0].id, { runId: "other" }).applied, false);
  assert.equal(beginV100Survival(begun, { runId: "other" }).applied, false);
  for (const change of [{ runId: "substitute" }, { bossPool: ["kurome-prototype"] }, { lastCompletedWave: 10 }, { lastCompletedWave: 5.5 }, { lastBossKind: "gate-eater" }, { crawler: { maxHp: 999, hp: 900 } }, { crawler: { maxHp: 680, hp: 681 } }, { stats: { ...run.stats, battleSeconds: Infinity } }]) {
    const result = checkpointV100Survival(begun, { ...run, ...change }); assert.equal(result.applied, false); assert.deepEqual(result.save, normalizeV100Save(begun));
  }
  const finished = settleV100Survival(begun, endSurvivalRun(begun.survival.active.run, SURVIVAL_END_REASONS.WITHDRAWAL)).save;
  assert.equal(reload({ ...finished, survival: { ...finished.survival, active: begun.survival.active } }).survival.active, null);
  const old = createDefaultV100Save(); delete old.survival; assert.equal(reload(old).survival.active, null); assert.equal(reload(old).survival.totalRuns, 0);
});
