// The clock is battle-local. It never advances the world clock, resources or
// cooldowns, and resets when the event, definition or battle time changes.
const clearWindows = new WeakMap();
// Downed allies keep their burn / infection timer during the next wave.
// Once they rise, they join the same live-enemy check as any other foe.
const enemyPending = game => game.enemySpawn.pending.length > 0
  || game.fighters.some(fighter => fighter.side === 'zombie' && fighter.hp > 0);
// An active fighter can carry momentum into the next wave. Even after an
// airstrike with nobody deployed, offer a short, skippable regroup.
const deployed = game => game.fighters.some(fighter =>
  fighter.side === 'human' && fighter.hp > 0 && fighter.combatReady);
// Only the first arrival shortens an empty approach. Keep the usual
// regroup opportunity for a lone defender and for teams still deploying.
export function quickGateApproach(game, wave) {
  if (!(wave > 1) || game.bossDefeatPending || enemyPending(game)) return false;
  let ready = 0;
  for (const fighter of game.fighters) {
    if (fighter.side !== 'human' || !(fighter.hp > 0) || !fighter.combatReady || fighter.stunned > 0) continue;
    ready += 1;
    if (ready === 2) return true;
  }
  return false;
}

const regroupSeconds = 3;
export function campaignClearDelay(mission, game) {
  if (Number.isFinite(mission?.clearDelaySeconds)) return Math.min(1, Math.max(0, mission.clearDelaySeconds));
  if (mission?.waitForPriorWaveClear && Number.isFinite(mission.advanceOnClearAfter)) return 1;
  // Only pull future contacts into an empty arena. At the scheduled time
  // the normal timeline owns overlapping waves, HP thresholds and gates.
  if (game?.definition?.missionType === 'boss-assault' && game.time < mission?.at) {
    if (Number.isFinite(mission.advanceOnClearAfter)) return 1;
    if (mission.waitForPriorWaveClear && mission.units?.includes(game.definition.bossEnemyKind)) return 1;
    // Required post-boss waves still count towards victory. Optional adds
    // that exist only while their owner is alive must never be revived.
    if (mission.addWave && !mission.bossOnly && Number.isFinite(mission.bossHpRatio)
      && game.bossDefeated === true) return 1;
  }
  return null;
}

function objectiveReady(game, mission) {
  if (Number.isFinite(mission?.requiredPowerCount)
    && (game.stageMission?.powerActivated ?? 0) < mission.requiredPowerCount) return false;
  if (mission?.waitForReinforcementsClear && (game.enemySpawn.pending.length > 0
    || game.fighters.some(fighter => fighter.side === 'zombie' && fighter.hp > 0
      && fighter.kind !== game.definition.bossEnemyKind))) return false;
  const targetId = mission?.requiredResearchTarget;
  return !targetId || game.researchCoreTargets?.some(target => target.id === targetId && target.hp <= 0) === true;
}

function blocksRegroup(game) {
  if (!(game.bannerTime > 0)) return false;
  const { definition, banner, phase } = game;
  if (definition.missionType !== 'assault' || !definition.missionConfig?.v100StageNumber || !banner) return true;
  if (banner === game.deploymentNotice) return false;
  // The phase reminder can share the HUD with the countdown, just like
  // a deployment notice. Warnings and other presentations still interrupt it.
  return !(phase > 1 && definition.phaseSchedule?.some(entry => entry.phase === phase && entry.label === banner));
}

export function campaignWaveReady(game, mission) {
  if (!objectiveReady(game, mission)) return false;
  const delay = campaignClearDelay(mission, game);
  if (delay === null) return true;
  // For authored boss preludes this is an opportunity to advance early.
  // At the original cue the timeline still enforces its own prior-wave gate.
  if (Number.isFinite(mission.advanceOnClearAfter) && game.time >= mission.advanceOnClearAfter) return true;
  const previous = clearWindows.get(game);
  const sameEvent = previous?.definition === game.definition
    && previous?.index === game.eventIndex && game.time >= previous.time;
  const occupied = enemyPending(game) || game.bossDefeatPending === true || blocksRegroup(game);
  const since = occupied ? null : sameEvent && previous.since !== null ? previous.since : game.time;
  const requested = sameEvent && !occupied && previous.requested;
  clearWindows.set(game, { definition: game.definition, index: game.eventIndex, time: game.time, since, requested });
  return since !== null && game.time - since >= delay
    && (game.time >= mission.at || deployed(game) || requested || game.time - since >= regroupSeconds);
}

export function campaignWavePrompt(game) {
  const mission = game.definition.timeline?.[game.eventIndex];
  const delay = campaignClearDelay(mission, game);
  if (delay === null || !objectiveReady(game, mission) || enemyPending(game)) return null;
  const state = clearWindows.get(game);
  if (!state || state.index !== game.eventIndex || state.definition !== game.definition
    || state.since === null || game.time < state.time) return null;
  const remaining = Math.max(0, Math.ceil(delay - (game.time - state.since)));
  if (remaining) return { label: `次波まで${remaining}秒`, canAdvance: false };
  return { label: `準備 ${Math.max(0, Math.ceil(Math.min(mission.at, state.since + regroupSeconds) - game.time))}秒`, canAdvance: true };
}

export function requestCampaignWave(game) {
  if (!campaignWavePrompt(game)?.canAdvance) return false;
  const state = clearWindows.get(game);
  clearWindows.set(game, { ...state, requested: true });
  return true;
}

export function withClearDrivenAssaultWaves(timeline, missionType) {
  if (missionType !== 'assault') return timeline;
  return Object.freeze(timeline.map((event, index) => index === 0 ? event : Object.freeze({
    ...event,
    // Keep authored times as reference data, but do not make an empty field
    // wait for that timestamp. A living/queued previous wave always wins.
    clearDelaySeconds: 1,
  })));
}
