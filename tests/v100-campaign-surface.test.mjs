import assert from "node:assert/strict";
import test from "node:test";
import { v100MissionBriefingFor } from "../app/v100MissionBriefing.js";
import vm from "node:vm";
import ts from "typescript";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  V100_BACKUP_STORAGE_KEY,
  V100_MIRROR_STORAGE_KEY,
  exportV100BrowserSave,
  importV100BrowserSave,
  v100StorageContract,
} from "../app/v100CampaignStorage.js";
import { createDefaultV100Save } from "../app/v100Save.js";
import { v100BattleDefinitionFor, v100MissionObjectiveFor, v100ProductionSessionFor } from "../app/v100BattleAdapter.js";
import { objectiveForBattle } from "../app/battleDefinitions.js";
import { v100StoryEventFor } from "../app/v100StoryEvents.js";
import { V100_STAGE_IDS } from "../app/v100Registry.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("story completion is separate from optional stars and requires the completed ending", async () => {
  const source = await readFile(path.join(ROOT, "app/V100Campaign.tsx"), "utf8");
  const tree = ts.createSourceFile("campaign.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const expressions = [];
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === "storyComplete") expressions.push(node.initializer.getText(tree));
    ts.forEachChild(node, visit);
  };
  visit(tree); assert.equal(expressions.length, 1);
  const save = { postGameAvailable: true, completedStageIds: [...V100_STAGE_IDS], readStoryEventIds: ["v100:event:credits"], bestStars: Object.fromEntries(V100_STAGE_IDS.map(id => [id, 1])) };
  const completed = value => vm.runInNewContext(`(${expressions[0]})`, { save: value, V100_STAGE_IDS, v100StoryEventFor });
  assert.equal(v100StoryEventFor("v100:event:epilogue")?.nodes.length ?? 0, 0, "current canon finishes at the credits");
  const before = JSON.stringify(save);
  assert.equal(completed(save), true, "a 30-star story clear does not require all 90 optional stars");
  assert.equal(completed({ ...save, readStoryEventIds: [] }), false, "the unviewed finale is not complete");
  assert.equal(completed({ ...save, completedStageIds: V100_STAGE_IDS.slice(0, 29) }), false);
  assert.equal(completed({ ...save, completedStageIds: Array(30).fill(V100_STAGE_IDS[0]) }), false);
  assert.equal(completed({ ...save, postGameAvailable: false }), false);
  assert.equal(JSON.stringify(save), before);
});

test("title recall cannot resume an automatic finale or an active side-mode battle behind the log", async () => {
  const source = await readFile(path.join(ROOT, "app/V100Campaign.tsx"), "utf8");
  const tree = ts.createSourceFile("campaign.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const expressions = [];
  const visit = node => {
    if (ts.isJsxAttribute(node) && node.name.text === "onRecall") expressions.push(node.initializer.expression.getText(tree));
    ts.forEachChild(node, visit);
  };
  visit(tree); assert.equal(expressions.length, 1);
  for (const phase of ["map", "formation", "result", "pre", "post", "first-clear-post", "battle", "credits", "epilogue", "ending"])
    for (const outbreakView of ["hub", "battle"]) for (const survivalView of ["hub", "battle"]) {
      const calls = [];
      const handler = vm.runInNewContext(`(${expressions[0]})`, { flow: { phase }, save: { outbreak: { view: outbreakView }, survival: { view: survivalView } }, setNotice: value => calls.push(["notice", value]), setEntryOpen: value => calls.push(["entry", value]), setLogOpen: value => calls.push(["log", value]) });
      if (["map", "formation", "result"].includes(phase) && outbreakView === "hub" && survivalView === "hub") {
        handler(); assert.deepEqual(calls, [["notice", ""], ["entry", false], ["log", true]]);
      } else assert.equal(handler, undefined, `${phase}/${outbreakView}/${survivalView}`);
    }
});

test("map briefings describe the authored task rather than number words in objective IDs", () => {
  const expected = new Map([
    [2, "全員が戻るまで、救援車と区役所の玄関を守る"],
    [3, "TAKUYAを撃破"],
    [4, "感染中継点を破壊"],
    [5, "改札喰いを倒し、感染核を破壊"],
    [6, "保守台車を護衛し、出口に着いたあとも守り抜く"],
    [7, "患者と薬を病院に運び込むまで、搬入口を守る"],
    [11, "供給管を復旧し、MOTHERを倒して感染核を破壊"],
    [12, "密閉搬送車を護衛し、出口に着いたあとも守り抜く"],
    [14, "レバーを3つ引いて民間車両を逃がし、オオグチを倒す"],
    [16, "三基のゲートを閉じ、感染者の流入を止める"],
    [19, "遮断機を開け、対岸でも証拠搬送車を守り抜く"],
    [25, "医療物資を守り、変異した社長を止める"],
    [26, "冷蔵車3台を封鎖地点に追い込んで確保し、最後まで守る"],
    [28, "国内の散布装置4基を現地で1基ずつ止める"],
    [29, "国外起動回線を止め、続いて感染源原株を破壊"],
    [30, "装甲車を守り、TAKUYA-Ωと増援を倒せ"],
  ]);
  for (const [number, goal] of expected) {
    const id = V100_STAGE_IDS[number - 1];
    assert.equal(v100MissionObjectiveFor(id), goal);
    assert.equal(v100BattleDefinitionFor(id).objective, goal);
  }
  const platform = v100BattleDefinitionFor(V100_STAGE_IDS[4]);
  const stationGate = v100BattleDefinitionFor(V100_STAGE_IDS[3]);
  const gateDiagram = v100MissionBriefingFor(stationGate.stageId);
  assert.equal(gateDiagram.target + "を" + gateDiagram.verb, objectiveForBattle(stationGate, {}));
  for (const number of [6, 12, 26]) {
    const id = V100_STAGE_IDS[number - 1];
    const diagram = v100MissionBriefingFor(id);
    assert.equal(diagram.mode, "escort");
    assert.match(diagram.verb, /守る/u);
    assert.match(objectiveForBattle(v100BattleDefinitionFor(id), { stageMission: { completed: true } }), /守れ/u);
  }
  const beforeBoss = { barricadeHp: 350, fighters: [{ side: "zombie", kind: "walker" }] };
  assert.equal(objectiveForBattle(platform, beforeBoss), "退路を守る");
  const gateEater = { side: "zombie", kind: platform.bossEnemyKind };
  assert.equal(objectiveForBattle(platform, { ...beforeBoss, fighters: [gateEater] }), "改札喰いを撃破");
  assert.equal(objectiveForBattle(platform, { ...beforeBoss, bossDefeatPending: true }), "改札喰いを撃破");
  assert.equal(objectiveForBattle(platform, { barricadeHp: 350 }), "改札喰いを撃破");
  assert.equal(objectiveForBattle(platform, { barricadeVulnerable: true, barricadeHp: 350 }), "感染核を破壊");
  assert.equal(objectiveForBattle(platform, { barricadeVulnerable: true, barricadeHp: 0 }), "残る敵を倒して退路を守る");
  for (const number of [1, 4, 8, 10, 13]) {
    const definition = v100BattleDefinitionFor(V100_STAGE_IDS[number - 1]);
    assert.equal(objectiveForBattle(definition, {}), number === 4 ? "感染中継点を破壊" : "感染拠点を破壊");
  }
});

test("external battle takes V1 settings while legacy equipment cannot affect its loadout", () => {
  const clean = createDefaultV100Save({ settings: { bgmEnabled: false, graphicsQuality: "power-save", autoSkipReadStory: true } });
  const contaminated = { ...clean, equipmentSnapshot: { tacticalEquipmentIds: ["tactical-supply-cache"] }, equipmentInventory: [{ equipmentId: "field-machete", quantity: 1 }] };
  const session = v100ProductionSessionFor({ save: contaminated, stageId: V100_STAGE_IDS[0], resultId: "v1-owned-run" });
  assert.deepEqual(session.settings, clean.settings);
  assert.deepEqual(session.equipmentSnapshot, { personalEquipmentByUnit: {}, tacticalEquipmentIds: [], equipmentEnhancementLevels: {} });
  assert.equal(session.resultId, "v1-owned-run");
  assert.equal(Object.isFrozen(session.settings), true);
  assert.equal(Object.isFrozen(session.equipmentSnapshot), true);
  assert.throws(() => { session.equipmentSnapshot.tacticalEquipmentIds.push("tactical-supply-cache"); }, TypeError);
  assert.equal(contaminated.equipmentSnapshot.tacticalEquipmentIds.length, 1);
});

test("V1 export round-trip and native storage contract remain namespace-specific", () => {
  const save = createDefaultV100Save({ playerName: "監査指揮官" });
  const imported = importV100BrowserSave(exportV100BrowserSave(save));
  assert.equal(imported.ok, true); assert.deepEqual(imported.save, save);
  assert.deepEqual(v100StorageContract(), {
    primary: "nishijin-campaign-v100", mirror: V100_MIRROR_STORAGE_KEY,
    lastKnownGood: V100_BACKUP_STORAGE_KEY, database: "nishijin-campaign-v100",
    version: 1, stores: ["saves", "entitlements"], popupLeaseMs: 30000,
    legacyReadOnly: "nishijin-campaign-v1", legacyWriteAllowed: false,
    conflictPolicy: "indexeddb-transaction-expected-revision",
  });
});

test("V1 route exposes the name, seven-slot, event, battle, result, and postgame surfaces", async () => {
  const source = await readFile(path.join(ROOT, "app/V100Campaign.tsx"), "utf8");
  const spriteManifest = await readFile(path.join(ROOT, "app/spriteManifest.js"), "utf8");
  for (const marker of ["この名前でステージを始める", 'aria-label="7枠の編成"', "会話記録", "戦闘結果", "編成して出撃", "postgame-map"]) assert.match(source + (await readFile(path.join(ROOT, "app/v100StoryFlow.js"), "utf8")), new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")));
  for (const forbidden of ["LUNA RUNTIME", "REV ", "EVENT LOG", "BATTLE RESULT", "READ EVENT REPLAY", "LEGACY ENTITLEMENT", "pending result", "FORMATION / 7 ORDERED SLOTS"]) {
    assert.doesNotMatch(source, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")));
  }
  assert.match(source, /v100ProductionSessionFor/u);
  assert.match(source, /AshfallGame externalSession/u);
  assert.match(spriteManifest, /V100_CUSTOM_LEFT_VISIBLE_BY_KIND/u);
  assert.match(spriteManifest, /nativeDirection: direction/u);
  assert.match(source, /recordV100PendingResult/u);
  assert.match(source, /exportV100BrowserSave/u);
});
