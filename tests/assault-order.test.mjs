import { test } from "node:test";
import assert from "node:assert/strict";
import { V100_STAGES } from "../app/v100Registry.js";
import { v100BattleDefinitionFor } from "../app/v100BattleAdapter.js";
import { WORLD_GEOMETRY } from "../app/gameRules.js";
import { assaultOrderView, issueAssaultOrder, assaultDamage } from "../app/assaultOrder.js";

function battle(number = 1) {
  const definition = v100BattleDefinitionFor(V100_STAGES[number - 1].id);
  return {
    definition, eventIndex: definition.timeline.length, enemySpawn: { pending: [] },
    fighters: [{ side: "human", hp: 12, combatReady: true, range: 50, x: WORLD_GEOMETRY.enemyBase.attackX - 60 }],
    time: 80, running: true, baseHp: 680, barricadeHp: 600, barricadeVulnerable: true, energy: 30.5,
  };
}

test("only final pushes on ordinary campaign strongholds and the relay offer the order", () => {
  const stages = V100_STAGES.filter(({ number }) => assaultOrderView(battle(number))).map(s => s.number);
  assert.deepEqual(stages, [1, 4, 8, 10, 13, 27]);
});

test("one tap spends command once and boosts new structure attacks on the battle clock only", () => {
  const g = battle();
  assert.equal(assaultDamage(g, 25), 25);
  assert.equal(assaultOrderView(g).ready, true);
  assert.equal(issueAssaultOrder(g), true);
  assert.equal(issueAssaultOrder(g), false);
  assert.equal(g.energy, 5.5);
  assert.equal(g.barricadeHp, 600);
  assert.equal(assaultOrderView(g).seconds, 5);
  assert.equal(assaultDamage(g, 25), 75);
  g.time += 4.9;
  assert.equal(assaultOrderView(g).seconds, 1);
  assert.equal(assaultDamage(g, 25), 75);
  g.time = 85;
  g.energy = 99;
  assert.equal(assaultDamage(g, 25), 25);
  assert.equal(assaultOrderView(g), null);
  assert.equal(issueAssaultOrder(g), false);
  assert.equal(assaultDamage(battle(), 25), 25);
});

test("activation rechecks the live battle even after the prompt appeared", () => {
  for (const change of [
    g => g.eventIndex--, g => g.enemySpawn.pending.push({}), g => g.fighters.push({ side: "zombie", hp: 1 }),
    g => g.fighters[0].x--, g => g.fighters[0].hp = 0, g => g.fighters[0].combatReady = false,
    g => g.running = false, g => g.paused = true, g => g.over = true,
    g => g.barricadeHp = 0, g => g.barricadeVulnerable = false, g => g.baseHp = 0,
    g => g.energy = 24.99, g => g.survivalRun = {}, g => g.researchCoreTargets = [],
  ]) {
    const g = battle();
    assert.equal(assaultOrderView(g).ready, true);
    change(g);
    const before = g.energy;
    assert.equal(issueAssaultOrder(g), false, String(change));
    assert.equal(g.energy, before);
    assert.equal(assaultDamage(g, 34), 34);
  }
});

test("a full squad can issue the order at exactly 25 command without creating units", () => {
  const g = battle();
  g.fighters = Array.from({ length: 7 }, () => ({ ...g.fighters[0] }));
  g.fighters.push({ side: "zombie", hp: 0 });
  g.energy = 24;
  assert.equal(assaultOrderView(g).ready, false);
  g.energy++;
  assert.equal(issueAssaultOrder(g), true);
  assert.equal(g.fighters.length, 8);
  assert.equal(g.energy, 0);
});
