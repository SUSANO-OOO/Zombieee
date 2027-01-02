import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { phaseBannerForBattle, phaseForBattle } from "../app/battleDefinitions.js";

const ashfallSource = await readFile(new URL("../app/AshfallGame.tsx", import.meta.url), "utf8");
const campaignScreensSource = await readFile(new URL("../app/CampaignScreens.tsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");

test("campaign navigation exposes Survival lobby and result screens", () => {
  assert.match(campaignScreensSource, /"survival" \| "survival-result"/);
  assert.match(campaignScreensSource, /onOpenSurvival/);
  assert.match(campaignScreensSource, /className="special-operation survival-entry"[\s\S]*>防衛継続ステージ</);
  assert.match(ashfallSource, /screen === "survival"/);
  assert.match(ashfallSource, /screen === "survival-result"/);
  assert.match(ashfallSource, /checkpointから再開/);
});

test("Survival battle HUD exposes required wave, boss, speed, and CRAWLER controls", () => {
  assert.match(ashfallSource, /className="survival-hud"/);
  assert.match(ashfallSource, />現在の波</);
  assert.match(ashfallSource, />次のボス</);
  assert.match(ashfallSource, /formatBattleText\("CRAWLER HP"\)/);
  assert.match(ashfallSource, /changeSurvivalSpeed\(1\).*?>1倍</s);
  assert.match(ashfallSource, /changeSurvivalSpeed\(2\).*?>2倍</s);
  assert.match(ashfallSource, /survivalHud\.speedLocked/);
});

test("timed pressure changes leave survival warnings intact while story phase banners still fire", () => {
  const from = ashfallSource.indexOf("if (nextPhase !== g.phase)");
  const to = ashfallSource.indexOf("if (g.survivalRun && g.survivalRuntime)", from);
  assert.ok(from > 0 && to > from);
  const transition = ashfallSource.slice(from, to);
  for (const time of [60, 148]) {
    for (const survival of [true, false]) {
      const definition = { phaseSchedule: null, missionType: survival ? "survival" : "assault" };
      const g = { definition, survivalRun: survival ? { currentWave: 5 } : null,
        phase: phaseForBattle(definition, time - .01), banner: "ボス戦開始", bannerTime: 1.25, flashOverlay: .07 };
      const nextPhase = phaseForBattle(definition, time);
      assert.notEqual(g.phase, nextPhase);
      runInNewContext(transition, { g, nextPhase, phaseBannerForBattle });
      assert.equal(g.phase, nextPhase);
      assert.equal(g.banner, survival ? "ボス戦開始" : phaseBannerForBattle(definition, nextPhase));
      assert.equal(g.bannerTime, survival ? 1.25 : 3);
      assert.equal(g.flashOverlay, survival ? .07 : .15);
    }
  }
});

test("the survival HUD starts from the saved kill count only in v100", () => {
  const init = ashfallSource.split("game.survivalRuntime = createSurvivalCombatRuntime(run);")[1]
    .split("game.survivalCheckpointReceipt = null;")[0];
  for (const v100 of [true, false]) {
    const game = { kills: 0 };
    runInNewContext(init, { v100, game, run: { stats: { kills: 41 } } });
    assert.equal(game.kills, v100 ? 41 : 0);
  }
});

test("boss checkpoint blocks upgrade selection until its durable save completes", () => {
  assert.match(ashfallSource, /setPendingSurvivalCheckpoint\(\{ run: g\.survivalRun, checkpointId, squad: captureV100SurvivalSquad\(g\) \}\)/);
  assert.match(ashfallSource, /onSurvivalCheckpoint\?\.\(run, pendingSurvivalCheckpoint\.squad\)/);
  assert.match(ashfallSource, /pendingSurvivalCheckpoint \|\| survivalSavePending/);
  assert.match(ashfallSource, /retrySurvivalCheckpointSave/);
  assert.match(ashfallSource, /selectSurvivalUpgrade\(upgradeId\)/);
});

test("Survival settlement is connected as one atomic persistence boundary", () => {
  assert.match(ashfallSource, /persistSurvivalCampaignSettlement\(/);
  assert.match(ashfallSource, /setCampaignSave\(nextSave\)/);
  assert.match(ashfallSource, /setScreen\("survival-result"\)/);
  assert.match(ashfallSource, /CAPS、装備数量、last result、checkpoint削除、revision、integrity/);
  assert.match(ashfallSource, /survivalStep\.terminalReason[\s\S]*setPendingSurvivalCheckpoint\(null\)[\s\S]*setPendingSurvivalSettlement/);
  assert.match(ashfallSource, /survivalSettlementAwaitingRetry[\s\S]*setSurvivalSettlementAwaitingRetry\(true\)[\s\S]*if \(!pendingSurvivalSettlement \|\| survivalSavePending \|\| survivalSettlementAwaitingRetry\) return/);
  assert.match(ashfallSource, /failNextSurvivalSettlementSave[\s\S]*failuresRemaining \+= 1/);
  assert.match(ashfallSource, /failuresRemaining > 0[\s\S]*return \{ durable: false \}/);
});

test("Survival detailed result keeps every deployed unit even when its metrics are zero", () => {
  assert.match(ashfallSource, /lastResult\.formation\.unitIds/);
  assert.match(ashfallSource, /campaignUnitIdToCombatKind/);
  assert.match(ashfallSource, /\.map\(\(unitId: string\) => campaignUnitIdToCombatKind\(unitId\)\)/);
});

test("Survival overlays retain 44px controls and compact landscape rules", () => {
  assert.match(styles, /\.survival-speed button,\.survival-pause \{[^}]*min-height:44px/);
  assert.match(styles, /\.campaign-overlay button \{[^}]*min-height:44px/);
  assert.match(styles, /@media \(orientation:landscape\) and \(max-height:390px\)/);
  assert.match(styles, /@media \(orientation:landscape\) and \(max-height:350px\)/);
  assert.match(styles, /@media \(max-height:430px\)[\s\S]*\.survival-hud/);
});
