import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
import {bindV100BattleCardPanGuard} from '../app/v100BattleCardPanGuard.js';
import {restorePreBattleCardPanSource} from './helpers/guard-spectacle-source.mjs';
class Pane extends EventTarget{scrollLeft=0;scrollWidth=800;clientWidth=300;phone=true;closest(){return this.phone?{}:null;}}
function touch(pane,type,x=100,y=100,count=1){const e=new Event(type,{cancelable:true});Object.defineProperty(e,'touches',{value:Array.from({length:count},()=>({clientX:x,clientY:y}))});pane.dispatchEvent(e);return e;}
test('outward edge gestures are consumed while inward finger pans remain native',()=>{
 for(const [position,endX,prevented]of [[0,140,true],[0,60,false],[500,60,true],[500,140,false]]){const p=new Pane();p.scrollLeft=position;const close=bindV100BattleCardPanGuard(p);assert.equal(touch(p,'touchstart').defaultPrevented,false);assert.equal(touch(p,'touchmove',endX).defaultPrevented,prevented);close();}
 const p=new Pane();p.scrollWidth=p.clientWidth;const close=bindV100BattleCardPanGuard(p);touch(p,'touchstart');assert(touch(p,'touchmove',140).defaultPrevented);close();
});
test('tap jitter, vertical motion and multitouch do not become blocked horizontal gestures',()=>{
 const p=new Pane(),close=bindV100BattleCardPanGuard(p);touch(p,'touchstart');assert.equal(touch(p,'touchmove',104).defaultPrevented,false);assert.equal(touch(p,'touchmove',130,150).defaultPrevented,false);assert.equal(touch(p,'touchmove',150,100,2).defaultPrevented,false);assert.equal(touch(p,'touchmove',150).defaultPrevented,false,'multitouch retires the old single-finger start');close();
});
test('a pan that starts inside the strip stays native as it reaches an edge',()=>{
 const p=new Pane();p.scrollLeft=200;const close=bindV100BattleCardPanGuard(p);touch(p,'touchstart');p.scrollLeft=0;assert.equal(touch(p,'touchmove',160).defaultPrevented,false);touch(p,'touchend',160,100,0);assert.equal(touch(p,'touchmove',180).defaultPrevented,false);close();
});
test('scope and callback cleanup preserve other screens and remove all gesture interception',()=>{
 const p=new Pane(),close=bindV100BattleCardPanGuard(p);p.phone=false;touch(p,'touchstart');assert.equal(touch(p,'touchmove',150).defaultPrevented,false);p.phone=true;touch(p,'touchstart');assert(touch(p,'touchmove',150).defaultPrevented);touch(p,'touchcancel',150,100,0);assert.equal(touch(p,'touchmove',170).defaultPrevented,false);close();close();touch(p,'touchstart');assert.equal(touch(p,'touchmove',150).defaultPrevented,false);assert.equal(bindV100BattleCardPanGuard(null),undefined);
});
test('declared ref and leaf import alone restore the complete accepted application source',()=>{
 const file='app/AshfallGame.tsx',source=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'),base=execFileSync('git',['show','bdd4ffa8d6ff082f8d86a857d7c0833165a57574:'+file],{maxBuffer:4e6}).toString().replaceAll('\r\n','\n');assert.equal(restorePreBattleCardPanSource(file,source),base);
 assert.throws(()=>restorePreBattleCardPanSource(file,source.replace('aria-label="生存者ユニット"','aria-label="別の欄"')),/battle card pan edit must occur exactly once/);
 assert.throws(()=>restorePreBattleCardPanSource(file,source.replace('ref={bindV100BattleCardPanGuard}','ref={undefined}')),/battle card pan edit must occur exactly once/);
 assert.throws(()=>restorePreBattleCardPanSource(file,source.replace('playUiOperationCue(open ? \"selection\" : \"back\"','playUiOperationCue(open ? \"confirm\" : \"back\"')),/manual tactics UI edit must occur exactly once/);
 assert.throws(()=>restorePreBattleCardPanSource(file,source.replace('campaignPortraits={externalSessionActive}','campaignPortraits={true}')),/manual tactics UI edit must occur exactly once/);
 const declaredGun=JSON.parse(fs.readFileSync('tests/fixtures/gun-finish-source-changes.json','utf8'))[file][0][1];
 assert(source.includes(declaredGun));
 assert.throws(()=>restorePreBattleCardPanSource(file,source.replace(declaredGun,declaredGun.replace('PwaGunFinishPathsContext','PwaGunFinishPathsContextUnexpected'))),/gun source edit must occur exactly once/);
 for (const [before, after] of [
  ["const incomingBoss = g.definition.missionConfig.v100StageNumber === 30", "const incomingBoss = true"],
  ["enemies: intentEnemies,\n              incomingBoss,", "enemies: intentEnemies,\n              incomingBoss: null,"],
  ['&& allyIntent.reason !== "omega-entry"', '&& allyIntent.reason === "omega-entry"'],
  ['status.state === "unlocking" || status.state === "recovery-needed"', 'status.state === "unlocking"'],
  ['} else if (status.state === "failed") {', '} else if (status.state === "locked") {'],
  ["banner: string;\n  deploymentNotice?: string;\n  bannerTime: number;","banner: string;\n  bannerTime: number;"],
  ["g.banner = g.deploymentNotice = v100BasePresentationFor(g.definition.missionConfig.v100StageNumber).onFoot","g.banner = v100BasePresentationFor(g.definition.missionConfig.v100StageNumber).onFoot"],
  ["g.banner = g.deploymentNotice = `出撃枠はすべて使用中（${capacity.limit}/${capacity.limit}）`; g.bannerTime = .9;","g.banner = `出撃枠はすべて使用中（${capacity.limit}/${capacity.limit}）`; g.bannerTime = .9;"],
  ["if (g.deployQueue.length >= 3) { g.banner = g.deploymentNotice = \"出撃待ちの3枠は満員\"; g.bannerTime = .9; }","if (g.deployQueue.length >= 3) { g.banner = \"出撃待ちの3枠は満員\"; g.bannerTime = .9; }"],
  ["g.banner = g.deploymentNotice = `${card.name}、出撃待ち（${g.deployQueue.length}番目）`;","g.banner = `${card.name}、出撃待ち（${g.deployQueue.length}番目）`;"],
  ["const regroup = canRegroupAtAdvanceLine(g);", "const regroup = true;"],
  ["x: objectiveX, active: true, regroup", "x: objectiveX, active: true, regroup: false"],
  ["const quickLead = quickGateApproach(g, mission.wave);", "const quickLead = true;"],
  ["alpha: false, desynchronized: false", "alpha: false, desynchronized: true"],
  ["quickLead: quickLead && entry.entryId === firstNewEntryId", "quickLead"],
  ["background={backgroundCacheRef.current[activeBattlefieldVisualId]}", "background={null}"],
  ["kind === departureCrewKind", "kind !== departureCrewKind"],
  ["productionMixer.play(options.hurtVoiceCueId ?? voice.cueId", "productionMixer.play(voice.cueId"],
  ["productionMixer.play(options.hurtVoiceCueId ?? voice.cueId", "productionMixer.play(options.hurtVoiceCueId ?? voice.asset.id"],
  ["precisionEnd: lastHit", "precisionEnd: firstHit"],
  ["!issueAssaultOrder(g)", "false"],
  ["assaultDamage(g, f.kind", "assaultDamage(null, f.kind"],
  ["playEnemyContactCue(g, reactionTarget, reactionDamage)", "playEnemyContactCue(g, reactionTarget, 0)"],
  ["onFocusedContact(g, target, hit.sourceId, appliedDamage)", "onFocusedContact(g, target, hit.sourceId, 0)"],
  ["if (triggerDrumAt(x, y, Boolean(tap)) || !tap) return;", "if (!tap) return;"],
  ["f.x -= stepIn;", "f.x += stepIn;"],
  [".manual-ability-ready,.barrier-health", ".manual-ability-ready"],
 ]) {
  assert.ok(source.includes(before));
  assert.throws(() => restorePreBattleCardPanSource(file, source.replace(before, after)), /phone battle edit must occur exactly once/);
 }
 assert.notEqual(restorePreBattleCardPanSource(file,source.replace('"use client";','"changed runtime contract";')),base,'an unrelated source edit must not be hidden by declared UI/audio restoration');
});

function deckTapTrial({ phone = true, pan = true, cancel = false, drag = false, multi = false,
  delay = 150, duration = 70, slide = 0, blocked = false, covered = false, locked = false,
  changed = false, cancelable = true, removed = false, earlyCleanup = false } = {}) {
  const pane = new Pane();
  pane.phone = phone;
  const clicks = [];
  const card = {
    getAttribute: () => String(blocked),
    click: () => clicks.push("scout"),
    contains: other => other === card,
  };
  pane.closest = selector => selector === 'button.v100-deploy-card' ? card : (phone ? pane : null);
  pane.contains = other => other === card && !removed;
  pane.ownerDocument = { elementFromPoint: () => covered ? null : card };
  const close = bindV100BattleCardPanGuard(pane);
  const fire = (type, timeStamp, x, identifier = 1, fingers = 1) => {
    const e = new Event(type, { cancelable });
    const finger = { clientX: x, clientY: 100, identifier };
    const touches = type === 'touchend' ? [] : Array(fingers).fill(finger);
    Object.defineProperties(e, { touches: {value:touches}, changedTouches: {value:[finger]}, timeStamp: {value:timeStamp} });
    pane.dispatchEvent(e);
    return e.defaultPrevented;
  };
  if (pan) {
    fire("touchstart", 0, 200);
    fire("touchmove", 110, 70);
    pane.scrollLeft = 130;
    assert.equal(fire("touchend", 180, 70), false);
    assert.deepEqual(clicks, []);
  }
  const t = 180 + delay;
  fire("touchstart", t, 100);
  if (cancel) fire("touchcancel", t + 2, 100);
  if (multi) fire("touchmove", t + 4, 100, 1, 2);
  if (drag) fire("touchmove", t + 5, 90);
  if (earlyCleanup) close();
  pane.scrollLeft += slide;
  if (locked) blocked = true;
  const consumed = fire("touchend", t + duration, 101, changed ? 2 : 1);
  close();
  return { consumed, clicks };
}

test("a short settled tap after a pan issues just the original deployment button click", () => {
  assert.deepEqual(deckTapTrial(), { consumed: true, clicks: ["scout"] });
});

test("scrolling, ordinary taps and interrupted or unavailable cards never synthesize a deployment", () => {
  for (const options of [
    {pan:false}, {phone:false}, {cancel:true}, {drag:true}, {multi:true}, {delay:500}, {duration:400},
    {slide:10}, {blocked:true}, {covered:true}, {locked:true}, {changed:true}, {cancelable:false},
    {removed:true}, {earlyCleanup:true},
  ]) {
    assert.deepEqual(deckTapTrial(options), { consumed: false, clicks: [] }, JSON.stringify(options));
  }
});
