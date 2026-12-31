import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { campaignWaveReady, campaignWavePrompt } from "../app/wavePacing.js";
import { canDeploy } from "../app/gameRules.js";
import { humanDeploymentCapacity } from "../app/deploymentCapacity.js";
import { v100BasePresentationFor } from "../app/v100BasePresentation.js";
import { V100_FORMATION_MAX_SLOTS } from "../app/v100Registry.js";

const source = await readFile("app/AshfallGame.tsx", "utf8");
const ast = ts.createSourceFile("AshfallGame.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = ["humanDeploymentCapacityForGame", "spawnHuman"].map(name => {
  const found = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(found, `actual runtime function ${name}`); return found.getText(ast);
});
let deployDeclaration;
const visit = node => {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "deployHuman") deployDeclaration = node.getText(ast);
  ts.forEachChild(node, visit);
};
visit(ast); assert.ok(deployDeclaration);
const code = ts.transpileModule(functions.join("\n") + `\nconst ${deployDeclaration};\n({deployHuman,spawnHuman});`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const human = id => ({ id, kind:"scout", side:"human", hp:100, anchorLane:0 });
function fixture(active = 6, queued = [], v100 = true) {
  const game = { definition:{missionConfig:v100?{v100StageNumber:6}:{}},fighters:Array.from({length:active},(_,id)=>human(id)),
    nextId:50,deployQueue:[...queued],formationKinds:["scout"],energy:150,deployCooldowns:{scout:0},running:true,paused:false,over:false };
  const cues=[],gameRef={current:game},deploymentHistoryRef={current:null};
  const runtime = vm.runInNewContext(code, {
    humanDeploymentCapacity,v100BasePresentationFor,V100_FORMATION_MAX_SLOTS,canDeploy,gameRef,deploymentHistoryRef,useCallback:fn=>fn,
    equippedCardForGame:()=>({kind:"scout",name:"ハチ",cost:25,deployCooldown:5,hp:100}),
    playUiOperationCue:(...args)=>cues.push(args),rejectBattleSaveBoundary:()=>false,
    survivalUpgradeEffects:()=>({redeployMultiplier:1}),
    MUSTER_X:10,MUSTER_LANE:0,activeMusterY:()=>10,createManualAbilityRuntime:()=>({}),bodyRadiusFor:()=>4,
    createCombatAnimationRuntime:()=>({}),createNavigationRecoveryState:()=>({}),createStationAbilityRuntime:()=>({}),
    createUnitRoleRuntime:()=>({}),addParticles:()=>{},chooseHumanDeploymentLane:()=>0,
  });
  return {game,gameRef,deploymentHistoryRef,cues,...runtime};
}

test("the actual deployment callback reserves the seventh slot once and rejects the eighth without spending", () => {
  const f=fixture();
  assert.equal(f.deployHuman("scout"),true);
  f.game.deployCooldowns.scout=0;
  const before=JSON.stringify(f.game.deployQueue),energy=f.game.energy;
  assert.equal(f.deployHuman("scout"),false);
  assert.equal(f.game.energy,energy);assert.equal(f.game.deployCooldowns.scout,0);
  assert.equal(JSON.stringify(f.game.deployQueue),before);
  assert.equal(f.cues.at(-1)[1],"deploy:scout:formation-full");
  assert.equal(f.game.banner,"出撃枠はすべて使用中（7/7）");
});

test("a full dispatch queue can drain while combat slots are still free", () => {
  const f=fixture(1,["scout","scout","scout"]);
  assert.equal(f.deployHuman("scout"),false);
  assert.equal(f.game.energy,150);
  assert.equal(f.game.banner,"出撃待ちの3枠は満員");
  f.game.deployQueue.shift();
  assert.equal(f.deployHuman("scout"),true);
  assert.equal(f.game.banner,"ハチ、出撃待ち（3番目）");
});

test("actual spawn refuses an eighth live instance and permits replacement after a death", () => {
  const f=fixture(7);
  assert.equal(f.spawnHuman(f.game,"scout"),null);assert.equal(f.game.nextId,50);assert.equal(f.game.fighters.length,7);
  f.game.fighters[0].hp=0;
  assert.ok(f.spawnHuman(f.game,"scout"));
  assert.equal(f.game.banner,"ハチ、出撃！");
  assert.equal(humanDeploymentCapacity({fighters:f.game.fighters,limit:7}).active,7);
  assert.equal(f.spawnHuman(f.game,"scout"),null);
});

test("queue reservations include door entrants and duplicate characters but exclude enemies and dead units", () => {
  const f=fixture(5,["scout","scout"]);
  f.game.fighters[0].gateEntering=true;
  f.game.fighters.push({...human(20),side:"zombie"},{...human(21),hp:0});
  assert.equal(f.deployHuman("scout"),false);
  f.game.fighters[1].hp=0;
  assert.equal(f.deployHuman("scout"),true);
  assert.equal(f.game.deployQueue.length,3);
});

test("seven separate copies of one character are allowed and legacy admission is preserved", () => {
  const f=fixture(0);
  for(let n=0;n<7;n++)assert.ok(f.spawnHuman(f.game,"scout"));
  assert.equal(f.spawnHuman(f.game,"scout"),null);
  const legacy=fixture(7,[],false);
  assert.equal(legacy.deployHuman("scout"),true);
});

test("readiness history records accepted deployment only and stays with its original battle", () => {
  const f=fixture(7);
  f.game.paused=true;
  assert.equal(f.deployHuman("scout"),false);
  assert.equal(f.deploymentHistoryRef.current,null);
  f.game.paused=false;
  assert.equal(f.deployHuman("scout"),false);
  assert.equal(f.deploymentHistoryRef.current,null);
  f.game.fighters=[];
  assert.equal(f.deployHuman("scout"),true);
  const first=f.deploymentHistoryRef.current.get(f.game);
  assert.ok(first.has("scout"));
  const next={...f.game,fighters:[],deployQueue:[],deployCooldowns:{scout:0}};
  f.gameRef.current=next;
  assert.equal(f.deploymentHistoryRef.current.get(next),undefined);
  assert.equal(f.deployHuman("scout"),true);
  assert.ok(f.deploymentHistoryRef.current.get(next).has("scout"));
  assert.notEqual(f.deploymentHistoryRef.current.get(next),first);
});

test("deploying, launching or tapping a full squad does not restart the next assault wave timer", () => {
  const f = fixture(6);
  const g = f.game;
  const mission = { at: 80, clearDelaySeconds: 1 };
  Object.assign(g, { time: 40, eventIndex: 1, enemySpawn: {pending: []}, bannerTime: 0 });
  Object.assign(g.definition, { missionType: "assault", timeline: [{}, mission] });
  g.fighters[0].combatReady = true;
  assert.equal(campaignWaveReady(g, mission), false);
  g.time = 40.3;
  assert.equal(f.deployHuman("scout"), true);
  assert.equal(campaignWaveReady(g, mission), false);
  assert.equal(campaignWavePrompt(g)?.label, "次波まで1秒");
  g.time = 40.7;
  assert.ok(f.spawnHuman(g, g.deployQueue.shift()));
  assert.equal(campaignWaveReady(g, mission), false);
  g.time = 41;
  assert.equal(campaignWaveReady(g, mission), true);
  assert.equal(f.deployHuman("scout"), false);
  assert.equal(campaignWaveReady(g, mission), true);
  assert.equal(g.energy, 125);

  g.banner = "Warning";
  assert.equal(campaignWaveReady(g, mission), false);
  assert.equal(campaignWavePrompt(g), null);
  g.time = 42;
  g.bannerTime = 0;
  assert.equal(campaignWaveReady(g, mission), false);
  g.time = 43;
  assert.equal(campaignWaveReady(g, mission), true);
});

test("queue feedback cannot bypass a living enemy, pending entry, boss defeat or non-assault presentation", () => {
  for (const block of [
    g => g.fighters.push({ side: "zombie", hp: 1 }),
    g => g.enemySpawn.pending.push({kind:"walker"}),
    g => { g.bossDefeatPending = true; },
    g => { g.definition.missionType = "escort"; },
    g => { g.definition.missionConfig = {}; },
  ]) {
    const f = fixture(1, ["scout","scout","scout"]);
    const g = f.game;
    const mission = { at: 80, clearDelaySeconds: 1 };
    Object.assign(g, { time: 40, eventIndex: 1, enemySpawn: {pending: []}, bannerTime: 0 });
    g.definition.missionType = "assault";
    g.fighters[0].combatReady = true;
    assert.equal(campaignWaveReady(g, mission), false);
    g.time = 41;
    assert.equal(f.deployHuman("scout"), false);
    assert.equal(campaignWaveReady(g, mission), true);
    block(g);
    assert.equal(campaignWaveReady(g, mission), false);
  }
});
