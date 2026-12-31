import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transpile, ScriptTarget } from 'typescript';

// Run the production status subscriber with just its UI setters and timer clock.
function observe() {
  const source = readFileSync('app/AshfallGame.tsx', 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('mixer.subscribeStatus((status:');
  const end = source.indexOf('\n    });', start);
  assert.ok(start > 0 && end > start);
  const state = { visible: false, ui: null, channels: {} };
  const timers = new Map();
  let id = 0;
  const failures = new Set();
  const send = runInNewContext(transpile(source.slice(start, end + 8), {target: ScriptTarget.ES2022}), {
    mixer: { subscribeStatus: fn => fn },
    audioSuccessTimerRef: { current: null },
    audioActivationPendingRef: { current: false },
    audioAssetFailureRef: { current: failures },
    gameRef: { current: { running: false } },
    setAudioUnlockVisible: visible => { state.visible = visible; },
    setAudioUnlockUi: ui => { state.ui = ui; },
    updateAudioAvailability: (key, value) => { state.channels[key] = value; },
    window: {
      setTimeout(fn) { timers.set(++id, fn); return id; },
      clearTimeout(key) { timers.delete(key); },
    },
  });
  return { state, failures, send, expire() {
    for (const fn of timers.values()) fn();
    timers.clear();
  }};
}

test('background audio suspension and automatic recovery do not ask for a retry', () => {
  const {state, send, expire} = observe();
  send({state: 'running'});
  send({state: 'recovery-needed', needsGesture: false, reason: 'background-hidden'});
  assert.equal(state.ui, 'pending');
  assert.equal(state.channels.context, 'retrying');
  expire();
  assert.equal(state.visible, true);
  send({state: 'recovery-needed', needsGesture: true, reason: 'visibilitychange'});
  send({state: 'unlocking'});
  assert.equal(state.ui, 'pending');
  send({state: 'running'});
  assert.equal(state.ui, 'success');
  assert.equal(state.channels.context, 'ready');
  expire();
  assert.equal(state.visible, false);
});

test('a real failed resume stays actionable after the previous success timer', () => {
  const {state, send, expire, failures} = observe();
  send({state: 'running'});
  send({state: 'failed', needsGesture: true});
  expire();
  assert.equal(state.visible, true);
  assert.equal(state.ui, 'failed');
  assert.equal(state.channels.context, 'failed');
  failures.add('voice');
  send({state: 'running'});
  assert.equal(state.ui, 'partial');
  assert.equal(state.channels.context, 'ready');
  send({state: 'locked'});
  assert.equal(state.ui, 'idle');
});
