import test from "node:test";
import assert from "node:assert/strict";
import { decideAllyIntent } from "../app/allyAi.js";
import { retainedTargetDuringRetarget } from "../app/combatAiProfiles.js";
import { createFocusContact, creditFocusedHit, focusTapTarget, focusedEnemyId, focusFireView, toggleFocusFire, teamImpactSample, focusOrderAreas } from "../app/focusFire.js";
import { V177_JOINT_ATLASES, v177GroundedJointPose, v177JointPose } from "../app/v177JointPresentation.js";
import { rememberTeamImpact, v177HitReactionState } from "../app/v177HitReaction.js";
import { meleeChaseStep } from "../app/combatApproach.js";
import { normalAttackReach, canNormalAttackTarget } from "../app/combatLifecycle.js";
import { animationClipFor } from "../app/combatPresentation.js";
import { layoutManualAbilityIcons } from "../app/manualAbilities.js";
import { createManualAbilityPointerHold } from "../app/manualAbilityUi.js";

const height = () => 72;

test("wave 11: leave the runner's torso free of a waiting medic's invisible touch margin", () => {
  const enemy = { id: 8, side: "zombie", hp: 5, combatReady: true, x: 720, y: 148 };
  const transform = { scale: .75, offsetX: 165, offsetY: 32 };
  const areas = focusOrderAreas([enemy], height, transform);
  const medic = { id: 4, kind: "medic", available: false, screenX: 686, screenY: 131 };
  const options = { fighters: [medic], displayWidth: 844, displayHeight: 340 };
  const [before] = layoutManualAbilityIcons(options);
  assert.equal(before.x + 22, 686);
  const [after] = layoutManualAbilityIcons({ ...options, focusAreas: areas });
  assert.equal(after.hitSize, 44);
  assert.ok(after.x + 44 <= 693 || after.x >= 717 || after.y + 44 <= 100 || after.y >= 135);
  const ready = { ...options, fighters: [{ ...medic, available: true }] };
  assert.deepEqual(layoutManualAbilityIcons({ ...ready, focusAreas: areas }), [before]);
  for (const skip of [{ hp: 0 }, { combatReady: false }, { contained: true }, { gateEntering: true }, { targetable: false }, { side: "human" }]) {
    assert.deepEqual(focusOrderAreas([{ ...enemy, ...skip }], height, transform), []);
  }
});

test("wave 11: a seventh icon can step to the side of a held line before covering the crusher", () => {
  const occupied = [[544,116], [605,138], [635,81], [686,74], [677,149], [632,212]];
  const squad = occupied.map(([x, y], id) => ({
    id, kind: "ranger", available: true, screenX: x, screenY: y,
    held: { x: x - 22, y: y - 22, kind: "ranger" },
  }));
  const focusAreas = [{ x: 719, y: 90, width: 55, height: 62 }, { x: 695, y: 150, width: 26, height: 54 }];
  const clear = layoutManualAbilityIcons({
    fighters: [...squad, { id: 7, kind: "medic", available: false, screenX: 657, screenY: 95 }],
    displayWidth: 844, displayHeight: 340, safeInsets: { top: 52, bottom: 84 },
    focusAreas,
  });
  assert.equal(clear.length, 7);
  const badge = clear.find(icon => icon.fighterId === 7);
  for (const area of focusAreas) {
    assert.ok(badge.x + badge.hitSize + 8 <= area.x || badge.x >= area.x + area.width + 8
      || badge.y + badge.hitSize + 8 <= area.y || badge.y >= area.y + area.height + 8);
  }
  assert.ok(Math.hypot(badge.x + 22 - 657, badge.y + 22 - 95) < 180);
});

test("a held marksman's real button reserves its space even as the squad changes order", () => {
  const holds = createManualAbilityPointerHold(), world = {};
  const owner = { id: 6, kind: "ranger", available: true, screenX: 530, screenY: 95 };
  const second = { ...owner, id: 7, screenX: 638, screenY: 88 };
  holds.hold(world, { fighterId: 6, kind: "ranger", available: true }, { x: 612, y: 59 });
  const arrange = () => layoutManualAbilityIcons({ fighters: [second, { ...owner, held: holds.reserved(world, owner) }],
    displayWidth: 844, displayHeight: 340 });
  const [a, b] = arrange();
  assert.deepEqual([a.x, a.y], [612, 59]);
  assert.ok(Math.abs(a.x - b.x) >= 46 || Math.abs(a.y - b.y) >= 46);
  assert.equal(holds.reserved(world, { ...owner, kind: "medic" }), null);
  assert.equal(holds.reserved({}, owner), null);
  holds.release(world, 6);
  assert.deepEqual(arrange().map(i => i.x), [508, 616]);
});

test("S08: plant for a real swing while the crusher walks away, with no extra reach", () => {
  const f = { id:1, kind:"kumaverson", x:442, y:240, lane:0, hp:63, combatReady:true,
    range:31, side:"human", bodyRadius:16 };
  const t = { id:5, kind:"crusher", x:393.1, y:242, lane:0, hp:239, combatReady:true,
    aiMoveDirection:-1, side:"zombie", bodyRadius:16 };
  const reach = normalAttackReach(f,t);
  assert.equal(reach,49);
  const valid = () => canNormalAttackTarget({attacker:f,target:t,hasLineOfSight:true});
  assert.ok(valid());
  const windup = animationClipFor(f.kind,"wind-up").durationSeconds;
  assert.equal(windup,.19);
  const tick = (a=f,b=t,speed=32.54,minX=115) => meleeChaseStep(a,b,reach,speed,1/60,minX);
  assert.equal(tick({...f,range:158}),0);
  assert.equal(tick({...f,attackWindupTargetId:5}),0);
  assert.equal(tick({...f,lane:1}),0);
  assert.equal(tick({...f,side:"zombie"}),0);
  assert.equal(tick(f,t,0),0);
  assert.equal(tick(f,t,32.54,442),0);
  assert.equal(tick(f,{...t,x:485}),0);
  assert.equal(tick(f,{...t,aiMoveDirection:0}),0);
  assert.equal(tick(f,{...t,aiMoveDirection:1}),0);
  const step = 27.5/60;
  assert.equal(valid(),true);
  assert.ok(Math.hypot(f.x-t.x+windup*27.5,f.y-t.y)>reach);
  let advanced=0;
  for(let i=0;i<120;i++){
    const delta=tick();
    if(!delta)break;
    assert.ok(delta>0 && delta<=32.54/60);
    advanced++;
    f.x-=delta;
    t.x-=step;
  }
  assert.ok(advanced>0 && advanced<120);
  for(let i=0;i<Math.ceil(windup*60);i++){
    t.x-=step;
    assert.ok(valid());
  }
  t.x-=10;
  assert.equal(valid(),false);
});
function encounter() {
  const unit = { side: "human", kind: "babayaga", id: 5, hp: 75, range: 215, ranged: true, lane: 1, x: 260, y: 285, bodyRadius: 14 };
  const partner = { ...unit, id: 6, x: 275, kind: "ranger" };
  const walker = { side: "zombie", id: 7, kind: "walker", hp: 125, lane: 1, x: 330, y: 285, bodyRadius: 11, combatReady: true };
  const crusher = { ...walker, id: 8, x: 418, kind: "crusher", bodyRadius: 19, hp: 200 };
  const g = { fighters: [unit, partner, walker, crusher], definition: {missionConfig:{v100StageNumber:8}},
    supportGauge: 63, running: true, time: 2 };
  const hit = (id, damage = 8) => creditFocusedHit(g, crusher, id, damage, height);
  return { g, unit, partner, walker, crusher, hit };
}

test("a phone tap follows the visible enemy torso, never a friendly, a gate or empty space", () => {
  const { g, crusher, walker } = encounter();
  const tap = (x,y) => focusTapTarget(g.fighters, {x,y}, height, .75);
  assert.equal(tap(260,255), null);
  assert.equal(tap(418,100), null);
  assert.equal(tap(391,254), crusher);
  assert.equal(tap(451,254), null);
  crusher.x = 338;
  assert.equal(tap(336,254), crusher);
  for (const change of [{hp:0}, {targetable:false}, {combatReady:false}, {gateEntering:true}, {contained:true}]) {
    g.fighters[3] = { ...crusher, ...change };
    assert.equal(tap(336,254), walker);
    assert.equal(toggleFocusFire(g, g.fighters[3]), null);
  }
});

test("the live contact handler only reacts to two different contributors on a real marked body", () => {
  for (const [kind, cue] of [["walker","v100-body-fall"],["crusher","v104-armor-hit"],["kurome",null]]) {
    const {g, crusher} = encounter();
    crusher.kind = kind;
    if (kind === "kurome") crusher.summonSource = "kurome-clone";
    const played = [];
    const contact = createFocusContact(height, (name, x) => played.push([name,x]));
    contact(g, crusher, 5, 10);
    toggleFocusFire(g, crusher);
    contact(g, crusher, 6, 10);
    contact(g, crusher, 6, 10);
    contact(g, crusher, 5, 0);
    assert.deepEqual(played, []);
    contact(g, crusher, 5, 10);
    contact(g, crusher, 6, 10);
    assert.deepEqual(played, cue ? [[cue,crusher.x],["v100-story-glass",crusher.x]] : []);
    assert.equal(g.supportGauge, cue ? 68 : 63);
    assert.equal(crusher.flash, cue ? .22 : undefined);
  }
});

test("orders can switch, cancel and expire on the combat clock, isolated per battle", () => {
  const {g, crusher, walker} = encounter();
  assert.equal(toggleFocusFire(g, crusher), "focus");
  assert.equal(focusedEnemyId(g), 8);
  assert.equal(focusedEnemyId({...g}), null);
  g.paused = true;
  assert.equal(toggleFocusFire(g, walker), null);
  assert.equal(focusedEnemyId(g), 8);
  g.paused = false;
  assert.equal(toggleFocusFire(g, walker), "focus");
  assert.equal(focusedEnemyId(g), 7);
  assert.equal(toggleFocusFire(g, walker), "cancel");
  assert.equal(focusFireView(g), null);
  toggleFocusFire(g, crusher);
  g.time += 6;
  assert.equal(focusFireView(g), null);
  assert.equal(focusedEnemyId(g), null);
  for (const patch of [{running:false}, {over:true}, {survivalRun:{}}, {definition:{}}]) {
    assert.equal(toggleFocusFire({...g,...patch}, crusher), null);
  }
});

test("survival orders reward a real pair once per enemy and expire with the wave", () => {
  const { g, crusher, hit } = encounter();
  g.definition = { missionConfig: {} };
  const run = { modePolicy: "v100", runId: "battle", currentWave: 11, phase: "in-wave" };
  g.survivalRun = run;
  assert.equal(toggleFocusFire(g, crusher), "focus");
  assert.equal(hit(5), null);
  g.survivalRun = { ...run, speed: 2 };
  assert.equal(hit(6).amount, 5);
  assert.equal(toggleFocusFire(g, crusher), "cancel");
  assert.equal(toggleFocusFire(g, crusher), "focus");
  assert.equal(hit(5), null);
  assert.equal(hit(6), null);
  assert.equal(g.supportGauge, 68);
  // A new wave cannot inherit a lock, a highlight or a payment from a reused ID.
  g.survivalRun = { ...run, currentWave: 12 };
  assert.equal(focusedEnemyId(g), null);
  assert.equal(focusFireView(g), null);
  assert.equal(hit(6), null);
  assert.equal(toggleFocusFire(g, crusher), "focus");
  assert.equal(hit(6), null);
  assert.equal(hit(5).amount, 5);
  g.survivalRun = { ...run, currentWave: 12, runId: "retry" };
  assert.equal(focusFireView(g), null);
  assert.equal(g.supportGauge, 73);
});

test("only a live v100 wave accepts an order, including when the tap crosses a checkpoint", () => {
  const { g, crusher, hit } = encounter();
  const run = { modePolicy: "v100", runId: "battle", currentWave: 15, phase: "in-wave" };
  g.survivalRun = run;
  assert.equal(toggleFocusFire(g, crusher), "focus");
  assert.equal(hit(5), null);
  for (const change of [{phase:"wave-ready"}, {phase:"upgrade-selection"}, {phase:"ended"}, {modePolicy:"legacy"}]) {
    g.survivalRun = { ...run, ...change };
    assert.equal(focusFireView(g), null);
    assert.equal(toggleFocusFire(g, crusher), null);
    assert.equal(hit(6), null);
  }
  assert.equal(g.supportGauge, 63);
});

test("an order breaks an ordinary lock and leaves defense, rescue, reach and sight intact", () => {
  const { unit, walker, crusher } = encounter();
  const old = {targetId:walker.id};
  const choose = (change, threat = {}, extra = {}) => decideAllyIntent({
    unit, enemies:[{ ...walker, ...threat }, { ...crusher, ...change }], previousIntent:old,
    hasLineOfSight:true, ...extra });
  assert.equal(choose({}).targetId, walker.id);
  assert.equal(choose({focused:true}).targetId, crusher.id);
  assert.equal(choose({focused:true}, {}, {missionType:"survival"}).targetId, crusher.id);
  for (const threat of [{strikingSelf:true}, {strikingAlly:true}, {attackingCrawler:true},
    {threatensBase:true}, {x:270}]) {
    assert.equal(choose({focused:true}, threat).targetId, walker.id);
    assert.equal(choose({focused:true}, threat, {missionType:"survival"}).targetId, walker.id);
  }
  for (const invalid of [{x:690}, {hp:0}, {combatReady:false}, {targetable:false}]) {
    assert.equal(choose({...invalid,focused:true}).targetId, walker.id);
  }
  assert.equal(choose({focused:true},{},{hasLineOfSight:(_a,b)=>b.id!==8}).targetId, walker.id);
  const retain = focus => retainedTargetDuringRetarget({retargetIn:.2, currentTargetId:7,
    candidates:[walker,{...crusher, ...focus}]});
  assert.equal(retain({}),walker);
  assert.equal(retain({focused:true}),null);
  assert.equal(retain({focused:true,attackEligible:false}),walker);
});

test("two different contacts in 1.5 seconds pay once, even with same-frame bursts and retaps", () => {
  const { g, hit, crusher } = encounter();
  assert.equal(hit(5),null);
  toggleFocusFire(g,crusher);
  for (const id of [8,7,999,null]) assert.equal(hit(id),null);
  assert.equal(hit(5,0), null);
  assert.equal(focusFireView(g).ready,0);
  assert.equal(hit(5),null);
  assert.equal(hit(5),null);
  g.time += 1.51;
  assert.equal(hit(6),null);
  assert.equal(hit(6),null);
  assert.equal(g.supportGauge,63);
  g.time += 1.5;
  const effect = hit(5);
  assert.deepEqual([effect.first,effect.second,effect.amount],[6,5,5]);
  assert.equal(g.supportGauge,68);
  assert.equal(focusFireView(g).paid,true);
  assert.equal(hit(6),null);
  toggleFocusFire(g,crusher);
  toggleFocusFire(g,crusher);
  g.fighters[3]={...crusher};
  assert.equal(hit(5),null);
  assert.equal(creditFocusedHit(g,g.fighters[3],6,8,height),null);
  assert.equal(g.supportGauge,68);
  g.time += 1.16;
  assert.equal(focusFireView(g).impact,null);
});

test("a finishing blow keeps its impact after removal and reports only the meter space left", () => {
  for (const start of [98,100]) {
    const {g, crusher, hit} = encounter();
    g.supportGauge=start;
    toggleFocusFire(g,crusher);
    hit(6);
    crusher.hp=0;
    const impact=hit(5);
    g.fighters.pop();
    assert.equal(impact.amount,100-start);
    assert.equal(g.supportGauge,100);
    assert.equal(focusFireView(g).id,null);
    assert.equal(focusFireView(g).impact.id,8);
    g.time+=1.16;
    assert.equal(focusFireView(g),null);
  }
});

test("switching targets discards the first shot, expired orders and unrelated hits cannot earn support", () => {
  const {g,crusher,walker,hit}=encounter();
  toggleFocusFire(g,crusher);
  hit(5);
  assert.equal(creditFocusedHit(g,walker,6,8,height),null);
  toggleFocusFire(g,walker);
  toggleFocusFire(g,crusher);
  assert.equal(hit(6),null);
  g.time+=5.7;
  assert.equal(hit(6),null);
  g.time+=.4;
  assert.equal(hit(5),null);
  assert.equal(g.supportGauge,63);
});

test("the heavy reaction is visual only and expires with the flash, including fighter copies", () => {
  const {g,crusher}=encounter();
  const target={...crusher,knock:2,flash:.09};
  rememberTeamImpact(target,g);
  assert.equal(v177HitReactionState({...target},g),"hit-heavy");
  assert.deepEqual(target,{...crusher,knock:2,flash:.22});
  target.flash=0;
  assert.equal(v177HitReactionState(target,g),"hit-light");
  target.hp=0;
  rememberTeamImpact(target,g);
  assert.equal(target.flash,0);
});

test("articulated impacts mirror with the sprite, transfer weight and never accumulate", () => {
  const {g,crusher,walker,hit}=encounter();
  toggleFocusFire(g,crusher);
  hit(5);
  hit(6);
  const base={requestedState:"hit-heavy",clipProgress:0};
  const now=g.time;
  const state=(who=crusher,dir="left")=>teamImpactSample(base,g,who,dir);
  g.time+=.08;
  assert.equal(state(walker),base);
  assert.equal(state().teamImpact.direction,-1);
  assert.equal(state(crusher,"right").teamImpact.direction,1);
  const runtime={locomotionPhase:.25,locomotionSettle:1};
  const angles=[];
  for(const kind of ["walker","crusher"]){
    assert.equal(V177_JOINT_ATLASES[kind].type,"rigid-parts");
    const planted=v177JointPose(kind,{requestedState:"idle"},runtime,{grounded:true});
    const pose=v177GroundedJointPose(kind,planted,state(),runtime);
    const repeat=v177GroundedJointPose(kind,pose,state(),runtime);
    assert.deepEqual(repeat.groundedMotion,pose.groundedMotion);
    const angle=m=>Math.atan2(m[1],m[0]);
    const relative=bone=>angle(pose.groundedMotion[bone])-angle(planted.groundedMotion[bone]);
    assert.ok(relative("upper")<0 && relative("lower")>0);
    angles.push(Math.abs(relative("upper")));
    for(const bone of ["lower","upper"]){
      const [a,b,c,d]=pose.groundedMotion[bone];
      assert.ok(Math.abs(a*d-b*c-1)<1e-8, "rotation preserves bone scale");
    }
  }
  assert.ok(angles[0]>angles[1],"heavy enemy braces harder");
  g.time=now+.23;
  assert.equal(state(),base);
});
