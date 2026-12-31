import test from 'node:test';
import assert from 'node:assert/strict';
import { quickGateApproach, campaignWaveReady, campaignWavePrompt, requestCampaignWave, withClearDrivenAssaultWaves } from '../app/wavePacing.js';

import { enemySpawnPortalPoint } from '../app/battleSpace.js';
import { createBattleDefinition, phaseBannerForBattle, phaseForBattle } from '../app/battleDefinitions.js';
import { V100_STAGES } from '../app/v100Registry.js';

const mission = { at: 25, clearDelaySeconds: 1 };
const readyTeam = () => Array.from({length:3},()=>({side:'human',hp:100,combatReady:true}));
const fresh = () => ({ definition: {timeline:[{},mission]}, eventIndex: 1, time: 10, bannerTime: 0,
  fighters: readyTeam(), enemySpawn: { pending: [] } });

test('empty-field recovery uses real elapsed battle time, not a scheduled timestamp', () => {
  const game = fresh();
  assert.equal(campaignWaveReady(game, mission), false);
  game.time = 10.99; assert.equal(campaignWaveReady(game, mission), false);
  game.time = 11; assert.equal(campaignWaveReady(game, mission), true);
  assert.equal(game.time, 11);
});

test('living enemies, queued spawns and active presentations reset the clear window even after the scheduled time', () => {
  for (const occupy of [g => g.fighters.push({ side: 'zombie', hp: 1 }),
    g => g.enemySpawn.pending.push({ kind: 'walker' }), g => { g.bannerTime = 1; },
    g => { g.bossDefeatPending = true; }]) {
    const game = fresh();
    campaignWaveReady(game, mission);
    game.time = 30; occupy(game);
    assert.equal(campaignWaveReady(game, mission), false);
    game.fighters = []; game.enemySpawn.pending = []; game.bannerTime = 0; game.bossDefeatPending = false;
    assert.equal(campaignWaveReady(game, mission), false);
    game.time = 32.5; assert.equal(campaignWaveReady(game, mission), true);
  }
});

test('the station advance notice keeps the empty-field countdown running at both phase changes', () => {
  const definition = createBattleDefinition(V100_STAGES[3].id, { v100: true });
  for (const [at, index] of [[43, 2], [81, 4]]) {
    const mission = definition.timeline[index];
    const game = { ...fresh(), definition, eventIndex: index, time: at - 0.5 };
    assert.equal(campaignWaveReady(game, mission), false);
    game.time = at;
    game.phase = phaseForBattle(definition, game.time);
    game.banner = phaseBannerForBattle(definition, game.phase);
    game.bannerTime = 3;
    assert.equal(campaignWaveReady(game, mission), false);
    assert.deepEqual(campaignWavePrompt(game), { label: '次波まで1秒', canAdvance: false });
    game.time += 0.5;
    game.bannerTime -= 0.5;
    assert.equal(campaignWaveReady(game, mission), true);
  }
});

test('an advance notice cannot bypass a hostile, a warning, a boss defeat or a different mission', () => {
  const original = createBattleDefinition(V100_STAGES[3].id, { v100: true });
  for (const block of [
    g => g.enemySpawn.pending.push({ kind: 'walker' }),
    g => g.fighters.push({ side: 'zombie', hp: 1 }),
    g => { g.bossDefeatPending = true; },
    g => { g.banner = '走鬼が後列を狙っている！'; },
    g => { g.phase = 3; },
    g => { g.definition.missionType = 'boss-assault'; },
    g => { g.definition.missionConfig = {}; },
  ]) {
    const game = { ...fresh(), definition: { ...original }, eventIndex: 2, time: 43, phase: 2,
      banner: phaseBannerForBattle(original, 2), bannerTime: 3 };
    const mission = original.timeline[2];
    block(game);
    assert.equal(campaignWaveReady(game, mission), false);
    game.time += 1.1;
    assert.equal(campaignWaveReady(game, mission), false);
    assert.equal(campaignWavePrompt(game), null);
  }
});

test('a corpse does not block progress; a summoned living enemy does', () => {
  const game = fresh(); game.fighters.push({ side: 'zombie', hp: 0 });
  campaignWaveReady(game, mission); game.time = 11;
  assert.equal(campaignWaveReady(game, mission), true);
  game.fighters.push({ side: 'zombie', hp: 10, summoned: true });
  assert.equal(campaignWaveReady(game, mission), false);
});

test('one active fighter keeps the next wave moving even while reinforcements deploy', () => {
  for (const event of [mission, { at: 42, waitForPriorWaveClear: true, advanceOnClearAfter: 35 }]) {
    const game = fresh();
    game.fighters = readyTeam().slice(0, 1);
    game.deployQueue = [{kind:'brawler'}];
    assert.equal(campaignWaveReady(game, event), false);
    game.time = 11;
    assert.equal(campaignWaveReady(game, event), true);
  }
});

test('an empty squad has at most three seconds to regroup and can skip the last two', () => {
  const game = fresh();
  game.fighters = [];
  campaignWaveReady(game, mission);
  game.time = 11;
  assert.equal(campaignWaveReady(game, mission), false);
  assert.deepEqual(campaignWavePrompt(game), {label:'準備 2秒', canAdvance:true});
  game.time = 13;
  assert.equal(campaignWaveReady(game, mission), true);
});

test('a downed ally can still be burned during the next wave, and a risen one blocks it', () => {
  for (const state of ['dying', 'ally-corpse', 'infection-warning']) {
    const game = fresh();
    const corpse = Object.freeze({ side: 'human', state, prevented: false, infectionRemaining: 8 });
    game.corpses = [corpse];
    assert.equal(campaignWaveReady(game, mission), false);
    game.time = 11;
    assert.equal(campaignWaveReady(game, mission), true);
    assert.equal(game.corpses[0], corpse);
    game.fighters.push({ side: 'zombie', kind: 'turned', hp: 20 });
    assert.equal(campaignWaveReady(game, mission), false);
    assert.equal(campaignWavePrompt(game), null);
    assert.equal(requestCampaignWave(game), false);
  }
});

test('a call cannot skip the breath, survive a new threat, or leak into another wave',()=>{
  const game=fresh();game.fighters=[];
  campaignWaveReady(game,mission);assert.equal(requestCampaignWave(game),false);
  game.time=12.5;assert.equal(requestCampaignWave(game),true);
  game.fighters.push({side:'zombie',hp:1});assert.equal(campaignWaveReady(game,mission),false);
  game.fighters.pop();game.time=13;assert.equal(campaignWaveReady(game,mission),false);
  game.time=15.5;assert.equal(campaignWaveReady(game,mission),false,'new threat cancels call');
  requestCampaignWave(game);game.eventIndex=2;assert.equal(campaignWaveReady(game,mission),false);
});

test('next event, restarted battle and another battle cannot inherit an elapsed clear window', () => {
  for (const reset of [g => { g.eventIndex++; }, g => { g.definition = {}; }, g => { g.time = 0; }]) {
    const game = fresh(); campaignWaveReady(game, mission); game.time = 15;
    assert.equal(campaignWaveReady(game, mission), true);
    reset(game); assert.equal(campaignWaveReady(game, mission), false);
  }
  assert.equal(campaignWaveReady(fresh(), mission), false);
});

test('the first contact, escort, defense, devices and boss schedules retain their authored gates', () => {
  const timeline = Object.freeze([{ at: 5, units: ['walker'] }, { at: 25, units: ['runner'] }]);
  for (const type of ['escort', 'timed-defense', 'sequential-seal', 'boss-assault']) {
    assert.equal(withClearDrivenAssaultWaves(timeline, type), timeline);
    assert.equal(campaignWaveReady(fresh(), timeline[1]), true);
  }
  const changed = withClearDrivenAssaultWaves(timeline, 'assault');
  assert.equal(changed[0], timeline[0]);
  assert.equal(changed[1].at, 25);
  assert.equal(changed[1].units, timeline[1].units);
  assert.equal(changed[1].clearDelaySeconds, 1);
});

test('only a cleared follow-up with two ready defenders can bring the lead attacker in faster', () => {
  const game = fresh();
  assert.equal(quickGateApproach(game, 2), true);
  assert.equal(quickGateApproach(game, 1), false);
  game.fighters.push({side:'zombie',hp:1,combatReady:false});
  assert.equal(quickGateApproach(game, 2), false);
  game.fighters.pop();
  game.enemySpawn.pending.push({kind:'walker'});
  assert.equal(quickGateApproach(game, 2), false);
  game.enemySpawn.pending.length = 0;
  game.fighters[0].hp = 0;
  assert.equal(quickGateApproach(game, 2), true);
  game.fighters[1].combatReady = false;
  assert.equal(quickGateApproach(game, 2), false);
  game.fighters[1].combatReady = true;
  game.fighters[1].stunned = 1;
  assert.equal(quickGateApproach(game, 2), false);
});

test('V1 clear-field approach preserves reveal, contact boundary and legacy entry', () => {
  for (const viewport of ['standard','844x340','844x390']) {
    for (const kind of ['walker','runner','crusher','takuya','gate-eater']) {
      const options = {kind, viewport, stageId:'stage-nishijin-defense-line-takuya', missionType:'boss-assault'};
      const legacy = enemySpawnPortalPoint(options);
      assert.deepEqual(enemySpawnPortalPoint({...options,quickLead:true}), legacy);
      const base = enemySpawnPortalPoint({...options,v100InfectedGate:true});
      const fast = enemySpawnPortalPoint({...options,v100InfectedGate:true,quickLead:true});
      assert.deepEqual({...fast,entrySpeed:base.entrySpeed},base);
      assert.ok(fast.entrySpeed >= base.entrySpeed);
      const seconds = Math.hypot(fast.x-fast.combatReadyX,fast.y-fast.combatReadyY)/fast.entrySpeed;
      assert.ok(seconds <= (fast.spawnClass==='boss'?2.401:1.801),kind);
      assert.ok(seconds >= 1.5,kind);
      assert.equal(fast.canAttackDuringEntry,false);
      assert.equal(fast.targetableDuringEntry,false);
    }
  }
});
