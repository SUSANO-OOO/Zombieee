import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { createBattleDefinition } from "../app/battleDefinitions.js";
import { battleOutcomeFor, objectiveForBattle } from "../app/battleDefinitions.js";
import { V100_STAGES } from "../app/v100Registry.js";
import { isBossFighter } from "../app/bossFoundation.js";
import { v100AssaultObjectProfile } from "../app/v100AssaultObjects.js";
import { campaignWaveReady, campaignClearDelay, quickGateApproach } from "../app/wavePacing.js";
import { hasCentralSeal } from "../app/v100CentralSeal.js";
import { createEstuaryFloodgateRuntime, floodgateIngressDisposition } from "../app/v100EstuaryFloodgate.js";
import { hasV100LureControl, v100LureWaveBlocked } from "../app/v100CorporateControl.js";
import { WORLD_GEOMETRY } from "../app/gameRules.js";
import { STATION_AUDIO_CUE_IDS } from "../app/productionAudio.js";

const source=await readFile("app/AshfallGame.tsx","utf8");
const ast=ts.createSourceFile("AshfallGame.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let consumer;
const visit=node=>{
  if(ts.isWhileStatement(node)&&node.expression.getText(ast).startsWith("g.eventIndex < g.definition.timeline.length")) consumer=node.getText(ast);
  ts.forEachChild(node,visit);
};
visit(ast);assert.ok(consumer,"Test must exercise Ashfall's production timeline consumer");
const code=ts.transpileModule(consumer,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;

const runConsumer = context => {
  const { missionType, missionConfig } = context.g.definition;
  vm.runInNewContext(code, { ...context, campaignClearDelay, quickGateApproach, centralSeal: hasCentralSeal(missionType, missionConfig),
    lureControl: hasV100LureControl(context.g.definition), v100LureWaveBlocked, floodgateIngressDisposition,
    WORLD_GEOMETRY, STATION_AUDIO_CUE_IDS });
};

test('all ordinary assault consumers advance once after clearance and never pile up overdue waves',()=>{
  for(const stage of V100_STAGES){
    const definition=createBattleDefinition(stage.id,{v100:true});
    if(definition.missionType!=='assault'||hasV100LureControl(definition))continue;
    const g={definition,eventIndex:1,time:10,bannerTime:0,fighters:Array.from({length:3},()=>({side:'human',hp:100,combatReady:true})),enemySpawn:{nextEntryId:1,pending:[]}};
    const queued=[], approaches=[];
    const context={g,campaignWaveReady,isBossFighter,v100AssaultObjectProfile,isBossEnemyKind:()=>false,activeStageViewportId:'844x340',
      enqueueEnemyWave:(runtime,event)=>{queued.push(event);return{...runtime,nextEntryId:runtime.nextEntryId+event.units.length,
        pending:event.units.map((kind,index)=>({kind,entryId:runtime.nextEntryId+index}))};},
      enemySpawnPortalPoint:({quickLead})=>{approaches.push(quickLead);return {legacyLane:1};},announceBossEntrance:()=>{},playCue:()=>{},emitBattleBark:()=>{},
    };
    runConsumer(context);assert.equal(queued.length,0,stage.id);
    g.time=12.5;runConsumer(context);
    assert.deepEqual(queued.map(event=>event.wave),[2],stage.id);
    assert.deepEqual(approaches,queued[0].units.map((_,i)=>i===0),'only the lead entry gets the quick approach');
    g.time=1000;runConsumer(context);assert.equal(queued.length,1,'queue blocks overdue waves');
    g.enemySpawn.pending=[];g.bannerTime=0;g.fighters=[{side:'zombie',hp:1}];
    runConsumer(context);assert.equal(queued.length,1,'living enemy blocks overdue waves');
    g.fighters=[];runConsumer(context);assert.equal(queued.length,1);
    g.time=1002.5;runConsumer(context);
    assert.deepEqual(queued.map(event=>event.wave),[2,3],'only one event after a new recovery window');
    assert.deepEqual(approaches.slice(queued[0].units.length),queued[1].units.map(()=>false),'no quick approach during regroup');
  }
});

function runMissionEvent(g, queued, signals = []) {
  runConsumer({ g, campaignWaveReady, isBossFighter, v100AssaultObjectProfile,
    isBossEnemyKind:()=>false, activeStageViewportId:"844x340",
    enqueueEnemyWave:(runtime,event)=>{
      queued.push(event.wave);
      return {...runtime,nextEntryId:runtime.nextEntryId+event.units.length,
        pending:event.units.map((kind,index)=>({kind,entryId:runtime.nextEntryId+index}))};
    },
    enemySpawnPortalPoint:()=>({legacyLane:1}), announceBossEntrance:()=>{}, playCue:()=>{}, emitBattleBark:()=>{},
    playProductionCue:cue=>signals.push(cue),
  });
}

test("the logistics loudspeaker calls infected while active and skips them after destruction", () => {
  const definition=createBattleDefinition(V100_STAGES[20].id,{v100:true});
  const g={definition,eventIndex:0,time:definition.timeline[0].at,barricadeHp:1000,fighters:[],enemySpawn:{nextEntryId:1,pending:[]}};
  const arrivals=[], cues=[];
  runMissionEvent(g, arrivals, cues);
  assert.deepEqual(arrivals, [1]);
  g.time=definition.timeline[2].at;
  runMissionEvent(g, arrivals, cues);
  assert.deepEqual(arrivals, [1,2,3]);
  assert.deepEqual(cues, [STATION_AUDIO_CUE_IDS.WARNING]);
  const pending = g.enemySpawn.pending.slice();
  g.barricadeHp = 0;
  g.time=definition.timeline.at(-1).at;
  runMissionEvent(g, arrivals, cues);
  assert.deepEqual(arrivals, [1,2,3]);
  assert.deepEqual(g.enemySpawn.pending, pending);
  assert.equal(g.eventIndex, definition.timeline.length);
});

test("the open floodgate holds, admits or rejects the same scheduled ingress by gate state", () => {
  const definition=createBattleDefinition(V100_STAGES[19].id,{v100:true});
  const g={definition,eventIndex:definition.timeline.length-1,time:200,barricadeHp:1000,
    fighters:[],enemySpawn:{nextEntryId:1,pending:[]},stageMission:createEstuaryFloodgateRuntime()};
  const queued=[];
  runMissionEvent(g, queued);
  assert.deepEqual(queued, []);
  assert.equal(g.eventIndex, definition.timeline.length-1);
  const blocked={...g,stageMission:{...g.stageMission,floodgateElapsed:0}};
  runMissionEvent(blocked, queued);
  assert.deepEqual(queued, []);
  assert.equal(blocked.eventIndex, definition.timeline.length);
  g.stageMission={...g.stageMission,floodgateOpenAfterDefeat: Number.MAX_SAFE_INTEGER};
  runMissionEvent(g, queued);
  assert.deepEqual(queued, [7]);
  assert.equal(g.eventIndex, definition.timeline.length);
});

test("the actual consumer establishes combat before Omega, then emits both A reinforcements",()=>{
  const definition=createBattleDefinition(V100_STAGES[29].id,{v100:true});
  const g={definition,eventIndex:0,time:definition.timeline[0].at,fighters:[],enemySpawn:{nextEntryId:1,pending:[]}};
  const queued=[],announced=[];
  const fixture={g,isBossFighter,v100AssaultObjectProfile,isBossEnemyKind:kind=>kind==="takuya-omega",activeStageViewportId:"844x340",
    enqueueEnemyWave:(runtime,event)=>{queued.push(event);return {...runtime,nextEntryId:runtime.nextEntryId+event.units.length,pending:event.units.map((kind,index)=>({kind,entryId:runtime.nextEntryId+index}))};},
    enemySpawnPortalPoint:()=>({legacyLane:1}),announceBossEntrance:(_game,kind)=>announced.push(kind),playCue:()=>{},emitBattleBark:()=>{},
  };
  runConsumer({ ...fixture, campaignWaveReady });
  assert.deepEqual(queued.flatMap(event=>event.units),definition.timeline[0].units);
  assert.deepEqual(announced,[]);
  const entrance=definition.timeline.findIndex(event=>event.units.includes("takuya-omega"));
  assert.deepEqual(definition.timeline.slice(0,entrance).map(wave=>wave.units.length),[4,4,5,5,6]);
  for (let index = 1; index < entrance; index++) {
    g.time = definition.timeline[index].at;
    runConsumer({ ...fixture, campaignWaveReady });
    assert.equal(queued.length,index,"Pending enemies keep the next wave out");
    g.enemySpawn.pending=[];
    runConsumer({ ...fixture, campaignWaveReady });
    assert.equal(queued.length,index+1);
  }
  g.time=definition.timeline[entrance].at-0.01;runConsumer({ ...fixture, campaignWaveReady });assert.deepEqual(announced,[]);
  g.time=definition.timeline[entrance].at;runConsumer({ ...fixture, campaignWaveReady });assert.deepEqual(announced,[],"Prelude guards must clear first");
  g.enemySpawn.pending=[];runConsumer({ ...fixture, campaignWaveReady });assert.deepEqual(announced,["takuya-omega"]);
  const omega={kind:"takuya-omega",side:"zombie",hp:9200,maxHp:9200};
  g.fighters.push(omega);
  g.enemySpawn.pending=[];
  g.time=definition.timeline.at(-1).at;
  runConsumer({ ...fixture, campaignWaveReady });
  assert.equal(queued.length,6,"Elapsed time alone cannot pile reinforcements onto a fresh boss");
  omega.hp=Math.floor(omega.maxHp*definition.timeline[entrance+1].bossHpRatio);
  runConsumer({ ...fixture, campaignWaveReady });
  assert.equal(queued.length,7);
  omega.hp=Math.floor(omega.maxHp*definition.timeline[entrance+2].bossHpRatio);
  runConsumer({ ...fixture, campaignWaveReady });
  assert.equal(queued.length,7,"Queued reinforcements hold the last wave");
  g.enemySpawn.pending=[];
  const runner={kind:"runner",side:"zombie",hp:1};
  g.fighters.push(runner);
  runConsumer({ ...fixture, campaignWaveReady });
  assert.equal(queued.length,7,"A remaining escort holds the last wave even below the HP threshold");
  runner.hp=0;
  runConsumer({ ...fixture, campaignWaveReady });
  assert.deepEqual(queued.map(event=>event.wave),[1,2,3,4,5,6,7,8],"The last wave can arrive with Omega still alive");
  assert.deepEqual(queued.slice(entrance+1).flatMap(event=>event.units),["walker","runner","crusher","spitter","runner","walker","crusher","spitter","walker","spitter","crusher","walker","runner","spitter","crusher","runner","crusher","spitter","crusher"]);
  runConsumer({ ...fixture, campaignWaveReady });
  assert.equal(queued.length,8,"Every real event is consumed once");
});

test("no V1 boss entrance requires that same boss to be alive already",()=>{
  for(const stage of V100_STAGES){
    const definition=createBattleDefinition(stage.id,{v100:true});
    for(const event of definition.timeline.filter(event=>event.units.includes(definition.bossEnemyKind))) assert.notEqual(event.bossOnly,true,stage.id);
  }
});

test("escort waves wait for travelled distance even after a long stall, then finish with late pressure", () => {
  const definition=createBattleDefinition(V100_STAGES[5].id,{v100:true});
  const g={definition,eventIndex:0,time:1000,stageMission:{progress:0},fighters:[],enemySpawn:{nextEntryId:1,pending:[]}};
  const queued=[];
  const fixture={g,isBossFighter,isBossEnemyKind:()=>false,activeStageViewportId:"844x340",
    enqueueEnemyWave:(runtime,event)=>{queued.push(event);return {...runtime,nextEntryId:runtime.nextEntryId+event.units.length,pending:[]};},
    enemySpawnPortalPoint:()=>({legacyLane:1}),playCue:()=>{},emitBattleBark:()=>{},announceBossEntrance:()=>{throw new Error("Escort cannot introduce a boss");},
  };
  const advance=()=>runConsumer({ ...fixture, campaignWaveReady });
  advance();assert.equal(queued.length,2,"A stalled convoy cannot exhaust its distance-owned waves");
  g.stageMission.progress=.69;advance();assert.equal(queued.length,4);
  g.stageMission.progress=.87;advance();assert.equal(queued.length,5);
  g.stageMission.progress=.88;advance();assert.equal(queued.length,6);
  advance();assert.equal(queued.length,6,"Late contact remains a one-time wave");
  assert.ok(definition.missionConfig.durationSeconds<105);
});

test("Stage 26 waits for the previous guards and the convoy milestone", () => {
  const definition = createBattleDefinition(V100_STAGES[25].id, { v100: true });
  const g = {
    definition, eventIndex: 0, time: 1000, stageMission: { progress: .19 },
    fighters: [], enemySpawn: { nextEntryId: 1, pending: [] },
  };
  const queued = [];
  const advance = () => runMissionEvent(g, queued);
  advance();
  assert.deepEqual(queued, [1], "A queued guard holds the second wave");
  g.enemySpawn.pending = [];
  g.fighters.push({ kind: "spindle", side: "zombie", hp: 1 });
  advance();
  assert.deepEqual(queued, [1], "A live guard still holds the second wave");
  g.fighters[0].hp = 0;
  advance();
  assert.deepEqual(queued, [1, 2]);
  g.enemySpawn.pending = [];
  advance();
  assert.deepEqual(queued, [1, 2], "Clearing the road still requires the convoy to reach 20 percent");
  g.stageMission.progress = .2;
  advance();
  assert.deepEqual(queued, [1, 2, 3]);
});

test("TAKUYA's two actual reinforcement waves follow HP phases, including a burst defeat", () => {
  for (const burstDefeat of [false, true]) {
    const definition = createBattleDefinition(V100_STAGES[2].id, { v100: true });
    const g = { definition, eventIndex: 0, time: 1000, fighters: [], enemySpawn: { nextEntryId: 1, pending: [] } };
    const queued = [];
    const context = { g, isBossFighter, isBossEnemyKind: kind => kind === "takuya", activeStageViewportId: "844x340",
      enqueueEnemyWave: (runtime, event) => { queued.push(event); return { ...runtime, nextEntryId: runtime.nextEntryId + event.units.length, pending: [] }; },
      enemySpawnPortalPoint: () => ({}), announceBossEntrance: () => {}, playCue: () => {}, emitBattleBark: () => {},
    };
    const advance = () => runConsumer({ ...context, campaignWaveReady });
    advance(); assert.equal(queued.length, 4, "pending entrance cannot consume a phase wave");
    g.fighters.push({ kind: "takuya", hp: 2400, maxHp: 2400 });
    advance(); assert.equal(queued.length, 4, "elapsed time alone cannot activate HP reinforcements");
    if (burstDefeat) {
      g.fighters = []; g.bossDefeated = true;
      advance(); assert.equal(queued.length, 6, "burst defeat cannot discard either reinforcement");
    } else {
      g.fighters[0].hp = 2400 * .70; advance(); assert.equal(queued.length, 5);
      g.fighters[0].hp = 2400 * .35; advance(); assert.equal(queued.length, 6);
    }
    advance(); assert.equal(queued.length, 6, "phase waves commit once");
    assert.deepEqual(queued.slice(4).map(event => event.units), [["runner", "shade", "walker"], ["spitter", "walker", "runner", "spitter"]]);
    assert.equal(battleOutcomeFor(definition, { baseHp: 680, barricadeHp: 0, bossDefeated: true, wavesResolved: false }), null);
  }
});

test("Stage 3 ends after TAKUYA and his final reinforcements, without an empty gate march", () => {
  const definition = createBattleDefinition(V100_STAGES[2].id, { v100: true });
  const ready = {
    baseHp: definition.baseMaxHp,
    barricadeHp: definition.enemyBaseMaxHp,
    barricadeVulnerable: true,
    bossDefeated: true,
    bossDefeatPending: false,
    wavesResolved: true,
  };
  assert.equal(objectiveForBattle(definition, { ...ready, bossDefeated: false }), definition.objective);
  assert.equal(objectiveForBattle(definition, ready), "残存感染体を掃討");
  assert.equal(battleOutcomeFor(definition, ready), "won");
  assert.equal(battleOutcomeFor(definition, { ...ready, bossDefeated: false }), null);
  assert.equal(battleOutcomeFor(definition, { ...ready, bossDefeatPending: true }), null);
  assert.equal(battleOutcomeFor(definition, { ...ready, wavesResolved: false }), null);
  assert.equal(battleOutcomeFor(definition, { ...ready, barricadeVulnerable: false }), null);
  assert.equal(battleOutcomeFor(definition, { ...ready, baseHp: 0 }), "lost");
});

test("Stage 3's final preboss contact flows into TAKUYA without an empty-lane timer", () => {
  const definition=createBattleDefinition(V100_STAGES[2].id,{v100:true});
  const entrance=definition.timeline.findIndex(event=>event.units.includes("takuya"));
  assert.equal(entrance,3);
  assert.equal(definition.timeline[entrance].at-definition.prepSeconds,50);
  assert.ok(definition.timeline[entrance].at-definition.timeline[entrance-1].at<=20);
  assert.deepEqual(definition.timeline.slice(0,entrance).map(event=>event.units.length),[6,6,7]);
  assert.ok(definition.timeline.slice(1,entrance).every((event,index)=>event.at-definition.timeline[index].at<=21));
  assert.equal(definition.timeline[entrance].waitForPriorWaveClear,true);
  assert.equal(definition.timeline[entrance].advanceOnClearAfter-definition.timeline[entrance-1].advanceOnClearAfter,10);
});

test("Stages 3 and 5 bring the next contact forward only after the prior wave clears", () => {
  for (const number of [3, 5]) {
    const definition=createBattleDefinition(V100_STAGES[number-1].id,{v100:true});
    const second=definition.timeline[1];
    assert.ok(second.advanceOnClearAfter>definition.timeline[0].at);
    assert.ok(second.advanceOnClearAfter<second.at);
    const g={definition,eventIndex:1,time:second.advanceOnClearAfter-.01,fighters:[],enemySpawn:{nextEntryId:1,pending:[]}};
    const queued=[];
    const fixture={g,isBossFighter,v100AssaultObjectProfile,isBossEnemyKind:()=>false,activeStageViewportId:"844x340",
      enqueueEnemyWave:(runtime,event)=>{queued.push(event);return {...runtime,nextEntryId:runtime.nextEntryId+event.units.length,pending:[]};},
      enemySpawnPortalPoint:()=>({legacyLane:1}),announceBossEntrance:()=>{},playCue:()=>{},emitBattleBark:()=>{},
    };
    const advance=()=>runConsumer({ ...fixture, campaignWaveReady });
    advance();assert.equal(queued.length,0);
    g.enemySpawn.pending=[{entryId:1,kind:"walker"}];g.time=second.advanceOnClearAfter;
    advance();assert.equal(queued.length,0,"a queued enemy still occupies the previous wave");
    g.enemySpawn.pending=[];g.fighters=[{side:"zombie",hp:1,kind:"walker"}];
    advance();assert.equal(queued.length,0,"a living enemy still occupies the previous wave");
    g.fighters=[];advance();assert.deepEqual(queued.map(event=>event.wave),[2]);
    advance();assert.equal(queued.length,1,"early contact must be consumed once");
  }
});

test("S03 overdue prelude contacts cannot stack on a living or queued prior wave", () => {
  const definition = createBattleDefinition(V100_STAGES[2].id, { v100: true });
  for (const index of [1, 2, 3]) {
    const g = { definition, eventIndex: index, time: 1000, fighters: [{side:'zombie',hp:1}], enemySpawn: {nextEntryId:1,pending:[]} };
    const queued = [], announced = [];
    const context = {g,campaignWaveReady,isBossFighter,v100AssaultObjectProfile,activeStageViewportId:'844x340',
      isBossEnemyKind:kind=>kind==='takuya',
      enqueueEnemyWave:(runtime,event)=>{queued.push(event);return {...runtime,nextEntryId:runtime.nextEntryId+event.units.length,pending:event.units.map((kind,i)=>({kind,entryId:runtime.nextEntryId+i}))};},
      enemySpawnPortalPoint:()=>({legacyLane:1}),announceBossEntrance:(_g,kind)=>announced.push(kind),playCue:()=>{},emitBattleBark:()=>{}};
    const advance = () => runConsumer(context);
    advance(); assert.equal(queued.length,0,'living prior enemy blocks even an overdue event');
    g.fighters=[];g.enemySpawn.pending=[{entryId:0,kind:'walker'}];
    advance();assert.equal(queued.length,0,'pending prior spawn blocks even an overdue event');
    g.enemySpawn.pending=[];advance();assert.equal(queued.length,1,'exactly one contact after clearance');
    advance();assert.equal(queued.length,1,'new pending queue prevents an overdue cascade');
    assert.deepEqual(announced,index===3?['takuya']:[],'boss entrance announcement remains attached');
  }
});

test("Stages 3 and 5 fill an early-cleared final lane before the boss arrives", () => {
  for (const number of [3, 5]) {
    const definition = createBattleDefinition(V100_STAGES[number - 1].id, { v100: true });
    const entrance = definition.timeline.findIndex(event => event.units.includes(definition.bossEnemyKind));
    const guard = definition.timeline[entrance - 1];
    const boss = definition.timeline[entrance];
    assert.ok(guard.advanceOnClearAfter < guard.at);
    assert.ok(boss.advanceOnClearAfter < boss.at);
    assert.ok(boss.advanceOnClearAfter - guard.advanceOnClearAfter <= 10, `Stage ${number} cannot leave a long early-clear gap`);
    const g = { definition, eventIndex: entrance - 1, time: guard.advanceOnClearAfter, fighters: [], enemySpawn: { nextEntryId: 1, pending: [] } };
    const queued = [], announced = [];
    const fixture = { g, isBossFighter, v100AssaultObjectProfile, isBossEnemyKind: kind => kind === definition.bossEnemyKind, activeStageViewportId: "844x340",
      enqueueEnemyWave: (runtime, event) => { queued.push(event); return { ...runtime, nextEntryId: runtime.nextEntryId + event.units.length, pending: event.units.map((kind, index) => ({ kind, entryId: runtime.nextEntryId + index })) }; },
      enemySpawnPortalPoint: () => ({ legacyLane: 1 }), announceBossEntrance: (_game, kind) => announced.push(kind), playCue: () => {}, emitBattleBark: () => {},
    };
    const advance = () => runConsumer({ ...fixture, campaignWaveReady });
    advance(); assert.deepEqual(queued.map(event => event.wave), [guard.wave]);
    g.time = boss.advanceOnClearAfter;
    advance(); assert.equal(queued.length, 1, "the final guard's pending spawn queue blocks the boss");
    g.enemySpawn.pending = []; g.fighters = [{ side: "zombie", kind: guard.units[0], hp: 1 }];
    advance(); assert.equal(queued.length, 1, "a living final guard blocks the boss");
    g.fighters = []; advance();
    assert.deepEqual(queued.map(event => event.wave), [guard.wave, boss.wave]);
    assert.deepEqual(announced, [definition.bossEnemyKind]);
    advance(); assert.equal(queued.length, 2, "the early boss entrance is consumed once");
  }
});

test("Gate Eater follows seven pressure waves and three separated infection waves", () => {
  const definition = createBattleDefinition(V100_STAGES[4].id, { v100: true });
  assert.equal(definition.timeline.length,11);
  assert.equal(definition.timeline[7].units[0],"gate-eater");
  assert.ok(definition.timeline[7].at-definition.prepSeconds>=90);
  assert.ok(definition.timeline[7].at-definition.timeline[6].at<=13);
  assert.deepEqual(definition.timeline.slice(0,7).map(event=>event.units.length),[6,6,6,7,7,7,5]);
  assert.ok(definition.timeline.slice(1,7).every((event,index)=>event.at-definition.timeline[index].at<=18));
  assert.deepEqual(definition.timeline.slice(8).map(event=>event.units.length),[3,4,3]);
  assert.deepEqual(definition.timeline.slice(8).map(event=>event.bossHpRatio),[.75,.4,.2]);
  assert.ok(definition.timeline.slice(9).every((event,index)=>event.at-definition.timeline[8+index].at>=15));
  assert.equal(definition.timeline[7].advanceOnClearAfter-definition.timeline[6].advanceOnClearAfter,10);
  assert.equal(battleOutcomeFor(definition, { baseHp: 680, barricadeHp: 0, bossDefeated: true, wavesResolved: false }), null);
});

test("S30 Omega victory waits for real boss defeat and waves, independent of gate HP", () => {
  const definition = createBattleDefinition(V100_STAGES[29].id, { v100: true });
  const complete = { baseHp: definition.baseMaxHp, barricadeHp: 350, bossDefeated: true, bossDefeatPending: false, barricadeVulnerable: true, wavesResolved: true };
  assert.equal(battleOutcomeFor(definition, complete), "won");
  assert.equal(battleOutcomeFor(definition, { ...complete, bossDefeated: false }), null);
  assert.equal(battleOutcomeFor(definition, { ...complete, bossDefeatPending: true }), null);
  assert.equal(battleOutcomeFor(definition, { ...complete, wavesResolved: false }), null);
  assert.equal(battleOutcomeFor(definition, { ...complete, baseHp: 1 }), "lost");
  assert.equal(battleOutcomeFor(definition, { ...complete, baseHp: 0 }), "lost");
});

test("all campaign bosses have ordinary combat before their entrance",()=>{
 for(const stage of V100_STAGES.filter(s=>s.missionType==='boss')){
  const d=createBattleDefinition(stage.id,{v100:true}),entrance=d.timeline.findIndex(e=>e.units.includes(d.bossEnemyKind));
  assert.ok(entrance>=2,stage.id);assert.ok(d.timeline[entrance].at-d.prepSeconds>=30,stage.id);
  assert.ok(d.timeline.slice(0,entrance).flatMap(e=>e.units).length>=4,stage.id);
 }
});

test("Futago retains both bodies and its final group cannot overlap surviving prior guards", () => {
  const definition=createBattleDefinition(V100_STAGES[23].id,{v100:true});
  assert.deepEqual(definition.timeline.map(e=>e.units.filter(kind=>kind!=="futago").length),[2,2,2,0]);
  assert.deepEqual(definition.timeline.map(e=>e.at),[5,24,44,64]);
  assert.equal(definition.timeline.flatMap(e=>e.units).filter(kind=>kind==="red-panther-commander").length,1);
  assert.deepEqual(definition.timeline.map(e=>e.waitForPriorWaveClear===true),[false,true,true,true]);
  assert.ok(definition.timeline.slice(0,3).flatMap(e=>e.units).every(kind=>["red-panther-shield","red-panther-commander"].includes(kind)));
  assert.deepEqual(definition.timeline[3].units.slice(-2),["futago","futago"]);
  assert.equal(definition.timeline[3].waitForPriorWaveClear,true);
  const g={definition,eventIndex:3,time:definition.timeline[3].at,fighters:[{id:1,side:"zombie",kind:"red-panther-shield",hp:1}],enemySpawn:{nextEntryId:8,pending:[]}};
  const queued=[],announced=[];
  const context={g,isBossFighter,isBossEnemyKind:kind=>kind==="futago",activeStageViewportId:"844x340",
    enqueueEnemyWave:(runtime,event)=>{queued.push(event);return{...runtime,nextEntryId:runtime.nextEntryId+event.units.length,pending:[]};},
    enemySpawnPortalPoint:()=>({}),announceBossEntrance:(_game,kind)=>announced.push(kind),playCue:()=>{},emitBattleBark:()=>{}};
  const advance=()=>runConsumer({ ...context, campaignWaveReady });
  advance();assert.equal(g.eventIndex,3);assert.equal(queued.length,0);assert.deepEqual(announced,[]);
  g.time=140;advance();assert.equal(g.eventIndex,3,"time cannot discard a surviving prior guard");
  g.fighters[0].hp=0;g.enemySpawn.pending=[{entryId:7,kind:"red-panther-commander"}];
  advance();assert.equal(g.eventIndex,3,"an offscreen queued guard also prevents the final group");
  g.enemySpawn.pending=[];advance();
  assert.equal(g.eventIndex,4);assert.equal(queued.length,1);assert.deepEqual(queued[0].units,definition.timeline[3].units);
  assert.deepEqual(announced,["futago"]);advance();assert.equal(queued.length,1,"the complete final group is committed once without another timer");
});

test("the president uses the same prior-guard clearance boundary without removing Panther guards or changing the boss",()=>{
  const definition=createBattleDefinition(V100_STAGES[24].id,{v100:true});
  assert.deepEqual(definition.timeline.map(e=>e.at),[5,24,44,64]);
  assert.deepEqual(definition.timeline.map(e=>e.units.filter(kind=>kind!=="mugarian-president-mutated").length),[2,2,2,0]);
  assert.equal(definition.timeline.flatMap(e=>e.units).filter(kind=>kind==="red-panther-commander").length,1);
  assert.ok(definition.timeline.slice(0,3).flatMap(e=>e.units).every(kind=>kind.startsWith("red-panther-")));
  assert.equal(definition.timeline.at(-1).units.filter(kind=>kind==="mugarian-president-mutated").length,1);
  assert.deepEqual(definition.timeline.map(e=>e.waitForPriorWaveClear===true),[false,true,true,true]);
  for(const number of [3,5,11,14,17,20,30]){
    const d=createBattleDefinition(V100_STAGES[number-1].id,{v100:true});
    assert.equal(d.timeline.find(e=>e.units.includes(d.bossEnemyKind)).waitForPriorWaveClear,true);
  }
});

function emptyBossField(number, index, time) {
  const definition = createBattleDefinition(V100_STAGES[number - 1].id, {v100:true});
  const g = {definition, eventIndex:index, time, bannerTime:0, enemySpawn:{nextEntryId:1,pending:[]},
    fighters:[{side:"human",hp:1,combatReady:true}]};
  const queued = [];
  const context = {g, campaignWaveReady, isBossFighter, v100AssaultObjectProfile, activeStageViewportId:"844x340",
    isBossEnemyKind:kind => kind === definition.bossEnemyKind,
    enqueueEnemyWave:(runtime, event) => {
      queued.push(event.wave);
      return {...runtime, nextEntryId:runtime.nextEntryId + event.units.length,
        pending:event.units.map((kind,i) => ({kind,entryId:runtime.nextEntryId + i}))};
    },
    enemySpawnPortalPoint:()=>({legacyLane:1}), announceBossEntrance:()=>{}, playCue:()=>{}, emitBattleBark:()=>{},
  };
  return {g, queued, step:seconds => {g.time += seconds; runConsumer(context);}};
}

for (const [stage, index, time] of [[5,1,8], [30,5,62]]) {
  test("Stage " + stage + " advances an empty prelude after one second without skipping occupied lanes", () => {
    const {g, queued, step} = emptyBossField(stage, index, time);
    g.enemySpawn.pending.push({kind:"walker"});
    step(0); step(2);
    assert.deepEqual(queued, []);
    g.enemySpawn.pending = [];
    step(0); step(.75);
    assert.deepEqual(queued, []);
    step(.25);
    assert.deepEqual(queued, [index + 1]);
    step(2);
    assert.deepEqual(queued, [index + 1]);
  });
}

for (const [number, index, time] of [[3,4,41], [5,8,90], [30,6,87]]) {
  test("Stage " + number + " keeps HP gates while the boss lives and sends outstanding waves after an early kill", () => {
    const {g, queued, step} = emptyBossField(number, index, time);
    const boss = {side:"zombie",kind:g.definition.bossEnemyKind,hp:1,maxHp:500};
    g.fighters.push(boss);
    step(0); step(2);
    assert.deepEqual(queued, [], "living boss still uses the authored threshold and timestamp");
    g.fighters.pop();
    g.bossDefeatPending = true;
    step(0); step(2);
    assert.deepEqual(queued, [], "wait for the defeat handoff");
    g.bossDefeatPending = false;
    g.bossDefeated = true;
    for (const wave of g.definition.timeline.slice(index)) {
      const count = queued.length;
      g.enemySpawn.pending = [];
      g.bannerTime = 0;
      step(0); step(.75);
      assert.equal(queued.length, count);
      step(.25);
      assert.equal(queued.length, count + 1);
      assert.equal(queued.at(-1), wave.wave);
      step(2);
      assert.equal(queued.length, count + 1, "pending entrants block the next early wave");
    }
  });
}
