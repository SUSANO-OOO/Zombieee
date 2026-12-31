import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignWaveReady, campaignWavePrompt, requestCampaignWave, withClearDrivenAssaultWaves } from '../app/wavePacing.js';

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
