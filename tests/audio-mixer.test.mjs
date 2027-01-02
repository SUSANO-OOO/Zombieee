import assert from "node:assert/strict";
import {createFocusContact} from "../app/focusFire.js";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {V100_AUDIO_MANIFEST,V099_MANUAL_ABILITY_AUDIO_CONTRACTS} from "../app/productionAudio.js";
import ts from "typescript";
import vm from "node:vm";
import {MANUAL_ABILITY_REGISTRY} from "../app/manualAbilities.js";
import {UNIT_ROLE_TUNING} from "../app/unitRoleMechanics.js";

import { createAudioManifest } from "../app/audioManifest.js";
import { createAudioMixer } from "../app/audioMixer.js";

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }

  setValueAtTime(value, at) {
    this.value = value;
    this.events.push({ kind: "set", value, at });
  }

  linearRampToValueAtTime(value, at) {
    this.value = value;
    this.events.push({ kind: "ramp", value, at });
  }

  cancelScheduledValues(at) {
    this.events.push({ kind: "cancel", at });
  }
}

class FakeNode {
  constructor() {
    this.connections = [];
    this.disconnected = false;
  }

  connect(node) {
    this.connections.push(node);
    return node;
  }

  disconnect() {
    this.disconnected = true;
    this.connections = [];
  }
}

class FakeGain extends FakeNode {
  constructor() {
    super();
    this.gain = new FakeParam(1);
  }
}

class FakeStereoPanner extends FakeNode {
  constructor() {
    super();
    this.pan = new FakeParam(0);
  }
}

class FakeCompressor extends FakeNode {
  constructor() {
    super();
    this.threshold = new FakeParam();
    this.knee = new FakeParam();
    this.ratio = new FakeParam();
    this.attack = new FakeParam();
    this.release = new FakeParam();
  }
}

class FakeBufferSource extends FakeNode {
  constructor(context) {
    super();
    this.context = context;
    this.buffer = null;
    this.loop = false;
    this.playbackRate = { value: 1 };
    this.onended = null;
    this.startAt = null;
    this.offset = null;
    this.stopAt = null;
  }

  start(at, offset = 0) {
    this.startAt = at;
    this.offset = offset;
  }

  stop(at = this.context.currentTime) {
    this.stopAt = at;
    if (at <= this.context.currentTime) this.onended?.();
  }

  end() {
    this.onended?.();
  }
}

class FakeOscillator extends FakeNode {
  constructor(context) {
    super();
    this.context = context;
    this.frequency = new FakeParam(440);
    this.type = "sine";
    this.onended = null;
  }

  start(at) { this.startAt = at; }
  stop(at) { this.stopAt = at; }
}

class FakeAudioContext {
  constructor() {
    this.state = "suspended";
    this.currentTime = 1;
    this.destination = new FakeNode();
    this.gains = [];
    this.panners = [];
    this.sources = [];
    this.oscillators = [];
    this.compressors = [];
    this.resumeCount = 0;
    this.closeCount = 0;
    this.decodeCount = 0;
    this.rejectedCodes = new Set();
  }

  createGain() {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }

  createStereoPanner() {
    const node = new FakeStereoPanner();
    this.panners.push(node);
    return node;
  }

  createDynamicsCompressor() {
    const node = new FakeCompressor();
    this.compressors.push(node);
    return node;
  }

  createBufferSource() {
    const node = new FakeBufferSource(this);
    this.sources.push(node);
    return node;
  }

  createOscillator() {
    const node = new FakeOscillator(this);
    this.oscillators.push(node);
    return node;
  }

  decodeAudioData(raw) {
    this.decodeCount += 1;
    const code = new Uint8Array(raw)[0];
    if (this.rejectedCodes.has(code)) return Promise.reject(new Error(`unsupported format ${code}`));
    return Promise.resolve({ duration: 1, code });
  }

  async resume() {
    this.resumeCount += 1;
    this.state = "running";
  }

  async close() {
    this.closeCount += 1;
    this.state = "closed";
  }
}

class FakeEventTarget {
  constructor() {
    this.listeners = new Map();
  }

  addEventListener(name, listener) {
    const listeners = this.listeners.get(name) ?? new Set();
    listeners.add(listener);
    this.listeners.set(name, listeners);
  }

  removeEventListener(name, listener) {
    this.listeners.get(name)?.delete(listener);
  }

  fire(name) {
    for (const listener of [...(this.listeners.get(name) ?? [])]) listener({ type: name });
  }

  listenerCount() {
    return [...this.listeners.values()].reduce((total, listeners) => total + listeners.size, 0);
  }
}

function createTestManifest() {
  return createAudioManifest({
    assets: [
      { id: "bgm-title", category: "bgm", sources: [{ src: "/audio/bgm-title.ogg" }], gain: 0.7 },
      { id: "bgm-battle", category: "bgm", sources: [{ src: "/audio/bgm-battle.ogg" }], gain: 0.75 },
      { id: "ambience-rain", category: "ambience", sources: [{ src: "/audio/ambience-rain.ogg" }] },
      { id: "ambience-wind", category: "ambience", sources: [{ src: "/audio/ambience-wind.ogg" }] },
      { id: "ui-click", category: "ui", sources: [{ src: "/audio/ui-click.ogg" }], cooldownMs: 100 },
      { id: "weapon-a", category: "weapons", sources: [{ src: "/audio/weapon-a.ogg" }], gain: 0.5 },
      { id: "weapon-b", category: "weapons", sources: [{ src: "/audio/weapon-b.ogg" }], gain: 0.5 },
      { id: "melee-hit", category: "melee", sources: [{ src: "/audio/melee-hit.ogg" }] },
      { id: "voice-a", category: "humanVoices", sources: [{ src: "/audio/voice-a.ogg" }] },
      { id: "voice-b", category: "humanVoices", sources: [{ src: "/audio/voice-b.ogg" }] },
      { id: "monster-growl", category: "monsters", sources: [{ src: "/audio/monster-growl.ogg" }] },
      { id: "support-airstrike", category: "support", sources: [{ src: "/audio/support-airstrike.ogg" }] },
    ],
    pools: [
      { id: "weapon-variations", category: "weapons", assetIds: ["weapon-a", "weapon-b"], strategy: "round-robin" },
      { id: "voice-variations", category: "humanVoices", assetIds: ["voice-a", "voice-b"], strategy: "shuffle" },
    ],
    scenes: [
      { id: "title", bgm: "bgm-title", ambience: ["ambience-rain"], preload: ["ui-click"], crossfadeMs: 100 },
      { id: "battle", bgm: "bgm-battle", ambience: ["ambience-wind"], preload: ["weapon-variations"], crossfadeMs: 180 },
    ],
  });
}

function makeFetcher({ fail = new Set() } = {}) {
  const paths = [];
  const codes = new Map();
  return {
    paths,
    fetcher: async (path) => {
      paths.push(path);
      if (fail.has(path)) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
      if (!codes.has(path)) codes.set(path, codes.size + 1);
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([codes.get(path), 7, 9]).buffer,
      };
    },
  };
}

async function flushAsyncWork() {
  for (let index = 0; index < 6; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

test("a heavy defeat still plays the matching recording when the short file is unavailable", async () => {
  const asset = V100_AUDIO_MANIFEST.assetById["human-male-heavy-death-01"];
  const short = "/audio/quality-20261125/voices/human-male-heavy-death-01.wav";
  const legacy = "/audio/v060/sfx/human-male-heavy-death-01";
  for (const available of [short, legacy + ".mp3", legacy + ".ogg"]) {
    const sources = [short, legacy + ".mp3", legacy + ".ogg"];
    const tried = sources.slice(0, sources.indexOf(available) + 1);
    const network = makeFetcher({ fail: new Set(tried.slice(0, -1)) });
    const context = new FakeAudioContext(), failures = [];
    const mixer = createAudioMixer({
      manifest: { assets: [asset] },
      contextFactory: () => context,
      fetcher: network.fetcher,
      onAssetFailure: failure => failures.push(failure),
    });
    try {
      await mixer.unlock();
      const voice = await mixer.play(asset.id);
      assert.ok(voice);
      assert.deepEqual(network.paths, tried);
      assert.deepEqual(failures, []);
    } finally {
      mixer.dispose();
    }
  }
});

test("foreground combat audio bypasses ordinary gain and overlapping voices release it only after the last end", async () => {
  const context = new FakeAudioContext(), network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  const shot = await mixer.play("weapon-a");
  const route = mixer.activeVoices.get(shot.id);
  assert.equal((route.panner ?? route.gain).connections[0], mixer.ordinaryCombatBuses.weapons);
  assert.equal(mixer.ordinaryCombatBuses.weapons.connections[0], mixer.buses.weapons);
  const manualContact = await mixer.play("melee-hit", { dedupeKey: "manual-ability:42:1:impact" });
  assert.equal(mixer.activeVoices.get(manualContact.id).combatForeground, true, "ability contact can reuse an ordinary weapon recording");
  manualContact.stop();
  const first = await mixer.play("voice-a", { priority: 88 });
  const second = await mixer.play("voice-b", { priority: 88 });
  assert.deepEqual(mixer.getDiagnostics().combatMix, { foregroundVoices: 2, ordinaryTargetGain: .45 });
  assert.equal(mixer.ordinaryCombatBuses.weapons.gain.events.at(-1).at, context.currentTime + .035);
  const warning = await mixer.play("weapon-b", { duck: { level: .3 } });
  const important = mixer.activeVoices.get(warning.id);
  assert.equal((important.panner ?? important.gain).connections[0], mixer.buses.weapons, "important sound must not attenuate itself");
  first.stop(); second.stop();
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .45);
  mixer.activeVoices.get(warning.id).source.end();
  assert.deepEqual(mixer.getDiagnostics().combatMix, { foregroundVoices: 0, ordinaryTargetGain: 1 });
  assert.equal(mixer.ordinaryCombatBuses.weapons.gain.events.at(-1).at, context.currentTime + .18);
  assert.equal(mixer.activeVoices.has(shot.id), true, "ordinary shot remains playing");
  mixer.dispose();
});

test("ordinary reactions leave room for weapon sound and yield to a major cue", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  try {
    await mixer.unlock();
    const shot = await mixer.play("weapon-a");
    const effort = await mixer.play("voice-a", { priority: 67 });
    const hurt = await mixer.play("voice-b", { priority: 76 });
    assert.deepEqual(mixer.getDiagnostics().combatMix, { foregroundVoices: 2, ordinaryTargetGain: .72 });
    const route = mixer.activeVoices.get(shot.id);
    assert.equal((route.panner ?? route.gain).connections[0], mixer.ordinaryCombatBuses.weapons);
    assert.equal(mixer.ordinaryCombatBuses.weapons.gain.events.at(-1).value, .72);

    const warning = await mixer.play("melee-hit", { priority: 90 });
    assert.ok(warning);
    assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .45);
    warning.stop();
    assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .72);
    effort.stop();
    assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .72);
    hurt.stop();
    assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
    assert.equal(mixer.activeVoices.has(shot.id), true);
  } finally {
    await mixer.dispose();
  }
});

test("inaudible foreground, muted categories and stopped voices cannot leave ordinary combat attenuated", async () => {
  const context = new FakeAudioContext(), network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  await mixer.play("voice-a", { volume: 0 });
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
  await mixer.play("voice-b");
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .72);
  mixer.setCategoryVolume("humanVoices", 0);
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
  mixer.setCategoryVolume("humanVoices", .9);
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .72);
  mixer.setSettings({ sfxEnabled: false });
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
  mixer.setSettings({ sfxEnabled: true });
  mixer.stopAll();
  assert.deepEqual(mixer.getDiagnostics().combatMix, { foregroundVoices: 0, ordinaryTargetGain: 1 });
  mixer.dispose();
  assert.deepEqual(mixer.ordinaryCombatBuses, {});
});

test("rejected or failed voice playback never starts combat ducking; UI and music stay independent", async () => {
  const context = new FakeAudioContext(), network = makeFetcher({ fail: new Set(["/audio/voice-b.ogg"]) });
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher, maxVoices: 1, logger: { warn() {} } });
  await mixer.unlock();
  const music = await mixer.play("bgm-title", { priority: 500 });
  assert.equal(await mixer.play("voice-a"), null);
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
  music.stop();
  assert.equal(await mixer.play("voice-b"), null);
  await mixer.play("ui-click", { priority: 100 });
  mixer.duckMusic({ level: .2 });
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, 1);
  mixer.dispose();
});

test("authored ability sounds and eye warnings bypass the attenuation applied to ordinary monster contacts", async () => {
  const context = new FakeAudioContext(), network = makeFetcher();
  const mixer = createAudioMixer({ manifest: V100_AUDIO_MANIFEST, contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  const ability = await mixer.play("ability-tky-light-blade-charge");
  assert.ok(ability);
  assert.equal(mixer.activeVoices.get(ability.id).combatForeground, true);
  assert.equal(mixer.getDiagnostics().combatMix.ordinaryTargetGain, .45);
  assert.equal(mixer.ordinaryCombatBuses.monsters.gain.events.at(-1).value, .45);
  const warning = await mixer.play("v104-eye-warning");
  assert.ok(warning);
  const warningVoice = mixer.activeVoices.get(warning.id);
  assert.equal(warningVoice.combatForeground, true);
  assert.equal((warningVoice.panner ?? warningVoice.gain).connections[0], mixer.buses.melee);
  mixer.stopAll();
  mixer.dispose();
});

function largeMusicMixer({ maxCacheBytes = 64 * 1024 * 1024, pcmBytes = 40 * 1024 * 1024 } = {}) {
  const context = new FakeAudioContext();
  context.decodeAudioData = async () => ({ length: pcmBytes / 8, numberOfChannels: 2, duration: 120 });
  const network = makeFetcher();
  const assets = Array.from({ length: 7 }, (_, index) => ({ id: `song-${index}`, category: "bgm", loop: true, sources: [{ src: `/song-${index}.mp3` }] }));
  const manifest = createAudioManifest({ assets, scenes: assets.map(asset => ({ id: asset.id, bgm: asset.id, crossfadeMs: 100 })) });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher: network.fetcher, maxCacheBytes, enableAcknowledgementTone: false });
  return { mixer, context, network };
}

test("seven long songs retain bounded PCM, release compressed copies and refetch an evicted scene", async () => {
  const { mixer, context, network } = largeMusicMixer();
  await mixer.unlock();
  for (let index = 0; index < 7; index += 1) {
    await mixer.setScene(`song-${index}`);
    for (const voice of context.sources.slice(0, -1)) voice.end();
    assert.ok(mixer.getDiagnostics().retainedBytes <= 64 * 1024 * 1024);
    assert.equal(mixer.assetCache.get(`song-${index}`).raw, null);
  }
  assert.ok(mixer.getDiagnostics().cacheEvictions >= 6);
  await mixer.setScene("song-0");
  assert.equal(network.paths.filter(path => path === "/song-0.mp3").length, 2);
  await mixer.dispose();
});

test("PCM over budget stays protected until both a crossfade and current scene stop", async () => {
  const { mixer, context } = largeMusicMixer();
  await mixer.unlock();
  await mixer.setScene("song-0");
  await mixer.setScene("song-1");
  assert.equal(mixer.getDiagnostics().retainedBytes, 80 * 1024 * 1024);
  assert.equal(mixer.getDiagnostics().protectedBytes, 80 * 1024 * 1024);
  assert.ok(mixer.assetCache.has("song-0"));
  context.sources[0].end();
  assert.equal(mixer.getDiagnostics().retainedBytes, 40 * 1024 * 1024);
  assert.ok(mixer.assetCache.has("song-1"));
  await mixer.dispose();
});

test("a large lazy cue survives decode-to-play handoff and is evicted only after it ends", async () => {
  const { mixer, context } = largeMusicMixer({ maxCacheBytes: 1 });
  await mixer.unlock();
  const voice = await mixer.play("song-0");
  assert.ok(voice);
  assert.equal(context.sources.length, 1);
  assert.equal(mixer.getDiagnostics().overBudgetBytes, 40 * 1024 * 1024 - 1);
  assert.ok(mixer.assetCache.has("song-0"));
  voice.stop();
  assert.equal(mixer.getDiagnostics().retainedBytes, 0);
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
  await mixer.dispose();
});

test("loading preload and pending playback cannot be evicted by an unrelated completed cue", async () => {
  const { mixer, context } = largeMusicMixer({ maxCacheBytes: 1 });
  await mixer.unlock();
  const preload = mixer.preloadAssets(["song-0", "song-1"]);
  const play = mixer.play("song-0");
  await preload;
  const voice = await play;
  assert.ok(voice);
  assert.equal(context.sources[0].buffer.length, 40 * 1024 * 1024 / 8);
  assert.ok(mixer.assetCache.has("song-0"));
  assert.ok(!mixer.assetCache.has("song-1"));
  await mixer.dispose();
});

test("scene assets preload without AudioContext and pending music starts only after a user gesture", async () => {
  const context = new FakeAudioContext();
  const target = new FakeEventTarget();
  const network = makeFetcher();
  let contextCreations = 0;
  const mixer = createAudioMixer({
    manifest: createTestManifest(),
    contextFactory: () => {
      contextCreations += 1;
      return context;
    },
    fetcher: network.fetcher,
  });
  mixer.attachUnlock(target);
  await mixer.setScene("title");
  assert.equal(contextCreations, 0);
  assert.deepEqual(network.paths.sort(), [
    "/audio/ambience-rain.ogg",
    "/audio/bgm-title.ogg",
  ]);
  assert.equal(mixer.getDiagnostics().cache.fetched, 2);
  target.fire("pointerdown");
  await flushAsyncWork();
  assert.equal(contextCreations, 1);
  assert.equal(context.resumeCount, 1);
  assert.equal(mixer.unlocked, true);
  assert.equal(mixer.getSceneState().sceneId, "title");
  assert.equal(mixer.getSceneState().bgmAssetId, "bgm-title");
  assert.deepEqual(mixer.getSceneState().ambienceAssetIds, ["ambience-rain"]);
  for(const event of ['pointerdown','keydown','touchstart'])assert.equal(target.listeners.get(event)?.size??0,0,'gesture unlock listeners are removed');
  for(const event of ['focus','pagehide','pageshow'])assert.equal(target.listeners.get(event)?.size,1,'bounded foreground recovery remains attached');
  assert.equal(target.listenerCount(),3);
  assert.equal(context.sources.length, 2);
  await flushAsyncWork();
  assert.equal(network.paths.includes("/audio/ui-click.ogg"), true);
  await mixer.dispose();
  assert.equal(target.listenerCount(),0,'disposal also removes foreground recovery listeners');
  assert.equal(context.closeCount, 1);
});

test("a newer scene requested during gesture unlock supersedes the pre-gesture pending scene", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.setScene("title");

  const originalDecode = context.decodeAudioData.bind(context);
  let releaseTitleDecode;
  const titleDecodeStarted = new Promise((resolve) => {
    context.decodeAudioData = (raw, success, failure) => {
      const code = new Uint8Array(raw)[0];
      if (code !== 1) return originalDecode(raw, success, failure);
      return new Promise((release) => {
        releaseTitleDecode = () => {
          originalDecode(raw, success, failure).then(release, failure);
          resolve();
        };
      });
    };
  });

  const unlocking = mixer.unlock();
  while (!releaseTitleDecode) await Promise.resolve();
  const newer = mixer.setScene("battle");
  releaseTitleDecode();
  await titleDecodeStarted;
  await Promise.all([unlocking, newer]);
  assert.equal(mixer.getSceneState().sceneId, "battle");
  assert.equal(mixer.getSceneState().bgmAssetId, "bgm-battle");
  await mixer.dispose();
});

test("variation pools avoid one-sample repetition while cooldown, volume, and pan remain bounded", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  const first = await mixer.play("weapon-variations", { volume: 0.5, pan: -0.65 });
  const second = await mixer.play("weapon-variations", { pan: 2 });
  assert.equal(first.assetId, "weapon-a");
  assert.equal(second.assetId, "weapon-b");
  assert.equal(context.sources[0].connections[0].gain.value, 0.25);
  assert.equal(context.panners[0].pan.value, -0.65);
  assert.equal(context.panners[1].pan.value, 1);

  const uiFirst = await mixer.play("ui-click");
  const uiBlocked = await mixer.play("ui-click");
  assert.ok(uiFirst);
  assert.equal(uiBlocked, null);
  context.currentTime += 0.101;
  assert.ok(await mixer.play("ui-click"));
  await mixer.dispose();
});

test("campaign-compatible BGM and SFX settings update independent mixer buses", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  mixer.setCategoryVolume("bgm", 0.5);
  mixer.setSettings({ masterVolume: 0.8, bgmVolume: 0.4, sfxVolume: 0.5, ambienceVolume: 0.6 });
  assert.equal(mixer.master.gain.value, 0.8);
  assert.equal(mixer.buses.bgm.gain.value, 0.2);
  assert.equal(mixer.buses.ambience.gain.value, 0.3);
  assert.equal(mixer.buses.weapons.gain.value, 0.41);
  mixer.setSettings({ bgmEnabled: false, sfxEnabled: false });
  assert.equal(mixer.buses.bgm.gain.value, 0);
  assert.equal(mixer.buses.ambience.gain.value, 0);
  assert.equal(mixer.buses.ui.gain.value, 0);
  mixer.setSettings({ muted: true });
  assert.equal(mixer.master.gain.value, 0);
  await mixer.dispose();
});

test("polyphony and per-cue caps reject low priority noise and displace an older low priority voice", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({
    manifest: createTestManifest(),
    contextFactory: () => context,
    fetcher: network.fetcher,
    maxVoices: 2,
  });
  await mixer.unlock();
  const first = await mixer.play("weapon-a", { priority: 10, instanceKey: "first" });
  context.currentTime += 0.01;
  const second = await mixer.play("melee-hit", { priority: 20, instanceKey: "second" });
  assert.ok(first);
  assert.ok(second);
  assert.equal(await mixer.play("monster-growl", { priority: 5, instanceKey: "third" }), null);
  const high = await mixer.play("support-airstrike", { priority: 90, instanceKey: "major" });
  assert.ok(high);
  assert.equal(context.sources[0].stopAt, context.currentTime);
  assert.equal(mixer.getDiagnostics().activeVoices, 2);

  const replacement = await mixer.play("support-airstrike", {
    priority: 100,
    instanceKey: "major",
    maxInstances: 1,
  });
  assert.ok(replacement);
  assert.notEqual(replacement.id, high.id);
  assert.equal(mixer.getDiagnostics().activeVoices, 2);
  await mixer.dispose();
});

test("scene transitions crossfade once, dialogue and major cues duck music, and same-scene calls do not double play", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  await mixer.unlock();
  await mixer.setScene("title", { crossfadeMs: 100 });
  assert.equal(context.sources.length, 2);
  const titleState = mixer.getSceneState();
  await mixer.setScene("title", { crossfadeMs: 100 });
  assert.equal(context.sources.length, 2);
  assert.deepEqual(mixer.getSceneState(), titleState);

  await mixer.setScene("battle", { crossfadeMs: 200 });
  assert.equal(context.sources.length, 4);
  assert.equal(mixer.buses.bgm.connections[0], mixer.transientMusicDuck);
  assert.equal(mixer.transientMusicDuck.connections[0], mixer.dialogueMusicDuck);
  assert.equal(mixer.dialogueMusicDuck.connections[0], mixer.master);
  assert.equal(context.sources[0].stopAt, context.currentTime + 0.21);
  assert.equal(context.sources[1].stopAt, context.currentTime + 0.21);
  assert.equal(mixer.getSceneState().bgmAssetId, "bgm-battle");
  const dialogueDuckEventsBefore = mixer.dialogueMusicDuck.gain.events.length;
  const transientDuckEventsBefore = mixer.transientMusicDuck.gain.events.length;
  const ambienceDuckEventsBefore = mixer.ambienceDuck.gain.events.length;
  mixer.setDialogueDucking(true, { level: 0.4, ambienceLevel: 0.8, fadeMs: 80 });
  mixer.duckMusic({ level: 0.2, attackMs: 20, holdMs: 300, releaseMs: 150 });
  const dialogueDuckEvents = mixer.dialogueMusicDuck.gain.events.slice(dialogueDuckEventsBefore);
  const transientDuckEvents = mixer.transientMusicDuck.gain.events.slice(transientDuckEventsBefore);
  const ambienceDuckEvents = mixer.ambienceDuck.gain.events.slice(ambienceDuckEventsBefore);
  assert.equal(dialogueDuckEvents.some((event) => event.kind === "ramp" && event.value === 0.4), true);
  assert.equal(dialogueDuckEvents.some((event) => event.value === 0.2), false);
  assert.equal(transientDuckEvents.some((event) => event.kind === "ramp" && event.value === 0.2), true);
  assert.equal(ambienceDuckEvents.some((event) => event.kind === "ramp" && event.value === 0.8), true);
  assert.equal(dialogueDuckEvents.at(-1).value, 0.4);
  assert.equal(transientDuckEvents.at(-1).value, 1);
  const transientEventCount = mixer.transientMusicDuck.gain.events.length;
  mixer.setDialogueDucking(false);
  assert.equal(mixer.dialogueMusicDuck.gain.events.at(-1).value, 1);
  assert.equal(mixer.transientMusicDuck.gain.events.length, transientEventCount);
  assert.equal(mixer.ambienceDuck.gain.events.at(-1).value, 1);
  assert.equal(mixer.getDiagnostics().activeBgmVoices, 1);
  assert.deepEqual(mixer.getDiagnostics().activeBgmInstanceKeys, ["scene:bgm"]);
  assert.deepEqual(mixer.getDiagnostics().activeBgm, [{
    assetId: "bgm-battle",
    instanceKey: "scene:bgm",
    voiceGain: 0.75,
    loop: true,
  }]);
  assert.deepEqual(mixer.getDiagnostics().gainStages, {
    ordinaryCombat: { weapons: 1, melee: 1, monsters: 1 },
    master: 0.9,
    dialogueMusicDuck: 1,
    transientMusicDuck: 1,
    dialogueAmbienceDuck: 1,
  });
  await mixer.dispose();
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
});

test("a fading scene voice never satisfies dedupe when the same scene restarts", async () => {
  const context = new FakeAudioContext();
  const { fetcher } = makeFetcher();
  const manifest = createAudioManifest({
    assets: [{ id: "restart-bgm", category: "bgm", sources: [{ src: "/audio/restart-bgm.ogg" }], loop: true }],
    scenes: [{ id: "restart", bgm: "restart-bgm", crossfadeMs: 200 }],
  });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher });
  await mixer.unlock();
  await mixer.setScene("restart");
  const firstSource = context.sources[0];

  await mixer.stopScene({ fadeMs: 200 });
  await mixer.setScene("restart");
  const replacementSource = context.sources[1];

  assert.equal(context.sources.length, 2);
  assert.equal(firstSource.stopAt, context.currentTime + 0.21);
  assert.equal(replacementSource.stopAt, null);
  assert.equal(mixer.getSceneState().bgmAssetId, "restart-bgm");
  firstSource.end();
  assert.equal(mixer.getDiagnostics().activeVoices, 1);
  assert.equal(mixer.getSceneState().bgmAssetId, "restart-bgm");
  await mixer.dispose();
});

test("explicit scene cues prepare before optional effects without playing themselves", async () => {
  const context = new FakeAudioContext(), paths = [];
  const ids = ['charge','launch','impact'];
  const manifest = createAudioManifest({
    assets: [...ids.map(id=>({id,category:'weapons',preload:'scene',sources:[{src:`/${id}.mp3`}]})),
      {id:'optional',category:'ui',preload:'lazy',sources:[{src:'/optional.mp3'}]}],
    scenes: [{id:'battle',preload:[...ids,'optional']}],
  });
  let release;
  const mixer = createAudioMixer({manifest,contextFactory:()=>context,enableAcknowledgementTone:false,
    maxPreloadConcurrency:2,fetcher:async url=>{paths.push(url);
      if(url==='/optional.mp3')await new Promise(resolve=>{release=resolve;});
      return {ok:true,arrayBuffer:async()=>new Uint8Array([1]).buffer};}});
  try {
    await mixer.unlock();await mixer.setScene('battle');
    assert.deepEqual(paths.slice(0,3),ids.map(id=>`/${id}.mp3`));
    for(const id of ids)assert.equal(mixer.assetCache.get(id).status,'ready');
    assert.equal(context.decodeCount,3);assert.equal(context.sources.length,0,'preparation never emits a cue');
  } finally {release?.();await flushAsyncWork();await mixer.dispose();}
});

test("inactive explicit scene cues survive cache pressure and are released on scene exit", async () => {
  const context=new FakeAudioContext();context.decodeAudioData=async()=>{context.decodeCount++;return {duration:.1,length:128,numberOfChannels:1};};
  const ids=['charge','launch','impact'],network=makeFetcher();
  const manifest=createAudioManifest({assets:[...ids.map(id=>({id,category:'weapons',preload:'scene',sources:[{src:`/${id}.mp3`}]})),
    {id:'lazy',category:'ui',preload:'lazy',sources:[{src:'/lazy.mp3'}]}],
    scenes:[{id:'battle',preload:ids},{id:'menu'}]});
  const mixer=createAudioMixer({manifest,contextFactory:()=>context,fetcher:network.fetcher,maxCacheBytes:1024,enableAcknowledgementTone:false});
  try {
    await mixer.unlock();await mixer.setScene('battle');await mixer.preloadAssets(['lazy']);
    for(const id of ids)assert.equal(mixer.assetCache.get(id).status,'ready');
    assert.equal(mixer.getDiagnostics().maxCacheBytes,1024);
    assert.equal(mixer.getDiagnostics().protectedBytes,3*128*4);
    assert.equal(mixer.assetCache.has('lazy'),false,'idle unrelated payload is evicted under the original cap');
    const decoded=context.decodeCount;assert.equal(decoded,4,'three scene buffers and the unrelated lazy buffer were actually decoded');
    const voice=await mixer.play('charge');assert.ok(voice);
    assert.equal(context.decodeCount,decoded,'the first real cue uses its prepared PCM');voice.stop();
    await mixer.setScene('menu');
    assert.equal(mixer.getDiagnostics().protectedBytes,0);
    assert.ok(mixer.getDiagnostics().retainedBytes<=1024,'exited scenes release their protection');
  } finally {await mixer.dispose();}
});

test("optional scene preload cannot delay unlock or the first critical BGM source", async () => {
  const context = new FakeAudioContext();
  const manifest = createAudioManifest({
    assets: [
      { id: "critical-bgm", category: "bgm", sources: [{ src: "/audio/critical-bgm.ogg" }], loop: true },
      { id: "optional-sfx", category: "ui", sources: [{ src: "/audio/optional-sfx.ogg" }] },
    ],
    scenes: [{ id: "priority", bgm: "critical-bgm", preload: ["optional-sfx"] }],
  });
  let announceOptional;
  const optionalStarted = new Promise((resolve) => { announceOptional = resolve; });
  let releaseOptional;
  const fetcher = async (path) => {
    if (path === "/audio/optional-sfx.ogg") {
      announceOptional();
      return new Promise((resolve) => {
        releaseOptional = () => resolve({
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array([2]).buffer,
        });
      });
    }
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer };
  };
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher, maxPreloadConcurrency: 2 });
  const completePreload = mixer.preloadScene("priority");
  await optionalStarted;
  await mixer.setScene("priority");
  let unlockResult;
  const unlocking = mixer.unlock().then((result) => { unlockResult = result; });
  try {
    await flushAsyncWork();
    assert.equal(unlockResult, true);
    assert.equal(mixer.getSceneState().bgmAssetId, "critical-bgm");
    assert.equal(context.sources.length, 1);
  } finally {
    releaseOptional?.();
    await Promise.all([unlocking, completePreload]);
    await mixer.dispose();
  }

});

test("preload queue enforces one global concurrency limit", async () => {
  const assetIds = Array.from({ length: 7 }, (_, index) => `preload-${index}`);
  const manifest = createAudioManifest({
    assets: assetIds.map((id) => ({ id, category: "ui", sources: [{ src: `/audio/${id}.ogg` }] })),
  });
  let activeFetches = 0;
  let maximumActiveFetches = 0;
  const fetcher = async () => {
    activeFetches += 1;
    maximumActiveFetches = Math.max(maximumActiveFetches, activeFetches);
    await new Promise((resolve) => setImmediate(resolve));
    activeFetches -= 1;
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer };
  };
  const mixer = createAudioMixer({ manifest, fetcher, maxPreloadConcurrency: 2 });
  const result = await mixer.preloadAssets(assetIds);

  assert.deepEqual(result, { loaded: assetIds, failed: [] });
  assert.equal(maximumActiveFetches, 2);
  assert.equal(mixer.getDiagnostics().maxPreloadConcurrency, 2);
  assert.equal(mixer.getDiagnostics().activePreloads, 0);
  assert.equal(mixer.getDiagnostics().queuedPreloads, 0);
  await mixer.dispose();
});

test("critical preload work overtakes queued background assets", async () => {
  const assetIds = ["blocker", "background-a", "background-b", "critical"];
  const manifest = createAudioManifest({
    assets: assetIds.map((id) => ({ id, category: "ui", sources: [{ src: `/audio/${id}.ogg` }] })),
  });
  const starts = [];
  let announceBlocker;
  const blockerStarted = new Promise((resolve) => { announceBlocker = resolve; });
  let releaseBlocker;
  const fetcher = async (path) => {
    const id = path.slice("/audio/".length, -".ogg".length);
    starts.push(id);
    if (id === "blocker") {
      announceBlocker();
      await new Promise((resolve) => { releaseBlocker = resolve; });
    }
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer };
  };
  const mixer = createAudioMixer({ manifest, fetcher, maxPreloadConcurrency: 1 });
  const background = mixer.preloadAssets(["blocker", "background-a", "background-b"], { priority: "background" });
  await blockerStarted;
  const critical = mixer.preloadAssets(["critical"], { priority: "critical" });
  releaseBlocker();
  await Promise.all([background, critical]);

  assert.deepEqual(starts, ["blocker", "critical", "background-a", "background-b"]);
  await mixer.dispose();
});

test("dispose settles active and queued preloads without waiting for the network", async () => {
  const assetIds = ["slow-a", "slow-b"];
  const manifest = createAudioManifest({
    assets: assetIds.map((id) => ({ id, category: "ui", sources: [{ src: `/audio/${id}.ogg` }] })),
  });
  let announceFetch;
  const fetchStarted = new Promise((resolve) => { announceFetch = resolve; });
  let releaseFetch;
  const fetcher = async () => {
    announceFetch();
    return new Promise((resolve) => {
      releaseFetch = () => resolve({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer });
    });
  };
  const mixer = createAudioMixer({ manifest, fetcher, maxPreloadConcurrency: 1 });
  const pending = mixer.preloadAssets(assetIds);
  await fetchStarted;

  await mixer.dispose();
  assert.deepEqual(await pending, { loaded: [], failed: assetIds });
  assert.equal(mixer.getDiagnostics().activePreloads, 0);
  assert.equal(mixer.getDiagnostics().queuedPreloads, 0);
  releaseFetch();
  await flushAsyncWork();
});

test("failed assets remain silent until an explicit retry succeeds", async () => {
  const context = new FakeAudioContext();
  const manifest = createAudioManifest({
    assets: [{ id: "retryable", category: "ui", sources: [{ src: "/audio/retryable.ogg" }] }],
  });
  let available = false;
  let requests = 0;
  const fetcher = async () => {
    requests += 1;
    if (!available) return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([7]).buffer };
  };
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher, logger: { warn() {} } });
  await mixer.unlock();
  assert.equal(await mixer.play("retryable"), null);
  assert.equal(mixer.getDiagnostics().cache.failed, 1);

  available = true;
  assert.deepEqual(await mixer.retryFailedAssets("retryable"), { loaded: ["retryable"], failed: [] });
  assert.ok(await mixer.play("retryable"));
  assert.equal(requests, 2);
  assert.equal(mixer.getDiagnostics().cache.ready, 1);
  await mixer.dispose();
});

test("a partially running scene starts its recovered BGM after explicit retry without duplicating ambience", async () => {
  const context = new FakeAudioContext();
  const manifest = createAudioManifest({
    assets: [
      { id: "retry-bgm", category: "bgm", sources: [{ src: "/audio/retry-bgm.ogg" }], loop: true },
      { id: "steady-ambience", category: "ambience", sources: [{ src: "/audio/steady-ambience.ogg" }], loop: true },
    ],
    scenes: [{ id: "recoverable", bgm: "retry-bgm", ambience: ["steady-ambience"] }],
  });
  let bgmAvailable = false;
  const fetcher = async (path) => {
    if (path === "/audio/retry-bgm.ogg" && !bgmAvailable) {
      return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([3]).buffer };
  };
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher, logger: { warn() {} } });
  await mixer.unlock();
  await mixer.setScene("recoverable");
  assert.equal(mixer.getSceneState().bgmAssetId, null);
  assert.deepEqual(mixer.getSceneState().ambienceAssetIds, ["steady-ambience"]);

  bgmAvailable = true;
  assert.deepEqual(await mixer.retryFailedAssets(["retry-bgm"]), { loaded: ["retry-bgm"], failed: [] });
  await mixer.setScene("recoverable");
  assert.equal(mixer.getSceneState().bgmAssetId, "retry-bgm");
  assert.deepEqual(mixer.getSceneState().ambienceAssetIds, ["steady-ambience"]);
  assert.equal(mixer.getDiagnostics().activeVoices, 2);
  assert.equal(context.sources.length, 2);
  await mixer.dispose();
});

test("a recovered BGM restarts even while an unrelated optional failure remains", async () => {
  const context = new FakeAudioContext();
  const manifest = createAudioManifest({
    assets: [
      { id: "retry-bgm", category: "bgm", sources: [{ src: "/audio/retry-bgm.ogg" }], loop: true },
      { id: "broken-optional", category: "ui", sources: [{ src: "/audio/broken-optional.ogg" }], preload: "lazy" },
    ],
    scenes: [{ id: "recoverable", bgm: "retry-bgm" }],
  });
  let bgmAvailable = false;
  const fetcher = async (path) => {
    if (path === "/audio/retry-bgm.ogg" && bgmAvailable) {
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([4]).buffer };
    }
    return { ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher, logger: { warn() {} } });
  await mixer.unlock();
  await mixer.setScene("recoverable");
  await mixer.play("broken-optional");
  assert.deepEqual(
    mixer.getDiagnostics().failedAssets.map((asset) => asset.assetId).sort(),
    ["broken-optional", "retry-bgm"],
  );

  bgmAvailable = true;
  assert.equal(await mixer.retryFailedAudio(), false);
  assert.equal(mixer.getSceneState().bgmAssetId, "retry-bgm");
  assert.equal(mixer.getDiagnostics().activeSceneVoices, 1);
  assert.deepEqual(mixer.getDiagnostics().failedAssets, [{
    assetId: "broken-optional",
    category: "ui",
    optional: true,
  }]);
  await mixer.dispose();
});

test("different scenes sharing one BGM preserve the existing loop without self-crossfading", async () => {
  const context = new FakeAudioContext();
  const { fetcher } = makeFetcher();
  const manifest = createAudioManifest({
    assets: [{ id: "shared-map", category: "bgm", sources: [{ src: "/audio/shared-map.ogg" }], loop: true }],
    scenes: [
      { id: "map", bgm: "shared-map", crossfadeMs: 200 },
      { id: "loadout", bgm: "shared-map", crossfadeMs: 200 },
    ],
  });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher });
  await mixer.unlock();
  await mixer.setScene("map");
  const mapState = mixer.getSceneState();
  assert.equal(context.sources.length, 1);
  await mixer.setScene("loadout");
  assert.equal(context.sources.length, 1);
  assert.equal(context.sources[0].stopAt, null);
  assert.equal(mixer.getSceneState().sceneId, "loadout");
  assert.equal(mixer.getSceneState().bgmAssetId, mapState.bgmAssetId);
  await mixer.dispose();
});

test("slow optional scene preload never blocks the first BGM frame", async () => {
  const context = new FakeAudioContext();
  let releaseOptional;
  const optionalStarted = new Promise((resolve) => {
    releaseOptional = () => resolve({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([9, 7, 9]).buffer,
    });
  });
  const fetcher = async (path) => {
    if (path === "/audio/optional.ogg") return optionalStarted;
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([8, 7, 9]).buffer,
    };
  };
  const manifest = createAudioManifest({
    assets: [
      { id: "immediate-bgm", category: "bgm", sources: [{ src: "/audio/immediate.ogg" }], loop: true },
      { id: "optional-cue", category: "ui", sources: [{ src: "/audio/optional.ogg" }] },
    ],
    scenes: [{ id: "battle", bgm: "immediate-bgm", preload: ["optional-cue"], crossfadeMs: 0 }],
  });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher });
  await mixer.unlock();
  await mixer.setScene("battle");
  assert.equal(context.sources.length, 1);
  assert.equal(context.sources[0].loop, true);
  releaseOptional();
  await flushAsyncWork();
  await mixer.dispose();
});

test("one-shot result music keeps the manifest non-loop setting", async () => {
  const context = new FakeAudioContext();
  const { fetcher } = makeFetcher();
  const manifest = createAudioManifest({
    assets: [{ id: "result-sting", category: "bgm", sources: [{ src: "/audio/result-sting.ogg" }], loop: false }],
    scenes: [{ id: "result", bgm: "result-sting", crossfadeMs: 0 }],
  });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher });
  await mixer.unlock();
  await mixer.setScene("result");
  assert.equal(context.sources.length, 1);
  assert.equal(context.sources[0].loop, false);
});

test("a scene BGM source failure invokes only the explicit procedural fallback hook", async () => {
  const context = new FakeAudioContext();
  const manifest = createAudioManifest({
    assets: [{ id: "broken-bgm", category: "bgm", sources: [{ src: "/audio/broken-bgm.ogg" }], loop: true }],
    scenes: [{ id: "broken-scene", bgm: "broken-bgm", crossfadeMs: 0 }],
  });
  const { fetcher } = makeFetcher({ fail: new Set(["/audio/broken-bgm.ogg"]) });
  const mixer = createAudioMixer({ manifest, contextFactory: () => context, fetcher, logger: { warn: () => undefined } });
  await mixer.unlock();
  let fallbackCount = 0;
  const state = await mixer.setScene("broken-scene", { onBgmLoadFailure: () => { fallbackCount += 1; } });
  assert.equal(fallbackCount, 1);
  assert.equal(state.bgmAssetId, null);
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
  await mixer.dispose();
});

test("the latest scene request cancels an older async transition without starting duplicate loops", async () => {
  const context = new FakeAudioContext();
  const network = makeFetcher();
  let releaseBattleMusic;
  const fetcher = async (path, options) => {
    if (path === "/audio/bgm-battle.ogg") await new Promise((resolve) => { releaseBattleMusic = resolve; });
    return network.fetcher(path, options);
  };
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher });
  await mixer.unlock();
  await mixer.setScene("title");
  const olderTransition = mixer.setScene("battle");
  await Promise.resolve();
  assert.equal(typeof releaseBattleMusic, "function");
  await mixer.setScene("title");
  releaseBattleMusic();
  await olderTransition;
  assert.equal(mixer.getSceneState().sceneId, "title");
  assert.equal(mixer.getSceneState().bgmAssetId, "bgm-title");
  assert.equal(context.sources.length, 2);
  await mixer.dispose();
});

test("load and decode failures stay silent, cache the failure, and emit only bounded warnings", async () => {
  const manifest = createAudioManifest({
    assets: [
      {
        id: "broken",
        category: "ui",
        sources: [{ src: "/audio/broken.ogg" }, { src: "/audio/broken.mp3" }],
      },
      {
        id: "healthy",
        category: "ui",
        sources: [{ src: "/audio/healthy.ogg" }],
        cooldownMs: 1000,
      },
    ],
  });
  const context = new FakeAudioContext();
  const network = makeFetcher({ fail: new Set(["/audio/broken.ogg", "/audio/broken.mp3"]) });
  const warnings = [];
  const assetFailures = [];
  const mixer = createAudioMixer({
    manifest,
    contextFactory: () => context,
    fetcher: network.fetcher,
    logger: { warn: (...args) => warnings.push(args) },
    onAssetFailure: (failure) => assetFailures.push(failure),
    maxWarningsTotal: 2,
    maxWarningsPerKey: 1,
  });
  await mixer.unlock();
  let brokenFallbacks = 0;
  let healthyFallbacks = 0;
  assert.equal(await mixer.play("broken", { onLoadFailure: () => { brokenFallbacks += 1; } }), null);
  assert.equal(brokenFallbacks, 1);
  assert.equal(await mixer.play("broken"), null);
  assert.equal(network.paths.length, 2);
  assert.equal(warnings.length, 1);
  assert.equal(await mixer.play("unknown"), null);
  assert.equal(await mixer.play("unknown"), null);
  assert.equal(warnings.length, 2);
  assert.equal(mixer.getDiagnostics().warningTotal, 2);
  assert.equal(mixer.getDiagnostics().cache.failed, 1);
  assert.deepEqual(assetFailures, [{
    assetId: "broken",
    category: "ui",
    optional: true,
    phase: "load",
    reason: "load",
    error: "HTTP 404",
  }]);
  assert.deepEqual(mixer.getDiagnostics().failedAssets, [{
    assetId: "broken",
    category: "ui",
    optional: true,
  }]);
  assert.ok(await mixer.play("healthy", { onLoadFailure: () => { healthyFallbacks += 1; } }));
  assert.equal(await mixer.play("healthy", { onLoadFailure: () => { healthyFallbacks += 1; } }), null);
  assert.equal(healthyFallbacks, 0);
  await mixer.dispose();
});

test("a pending audio request reaches a bounded failed terminal without blocking other categories", async () => {
  const manifest = createAudioManifest({
    assets: [
      { id: "hung-bgm", category: "bgm", sources: [{ src: "/audio/hung.ogg" }], preload: "scene" },
      { id: "voice-ok", category: "humanVoices", sources: [{ src: "/audio/voice-ok.ogg" }] },
    ],
  });
  const context = new FakeAudioContext();
  const failures = [];
  const mixer = createAudioMixer({
    manifest,
    contextFactory: () => context,
    fetcher: async (path) => path.includes("hung")
      ? new Promise(() => {})
      : { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([8]).buffer },
    assetLoadTimeoutMs: 10,
    onAssetFailure: (failure) => failures.push(failure),
    logger: null,
  });
  assert.equal(await mixer.unlock(), true);
  assert.equal(await mixer.play("hung-bgm"), null);
  assert.ok(await mixer.play("voice-ok"));
  assert.equal(mixer.getDiagnostics().cache.failed, 1);
  assert.equal(mixer.getDiagnostics().categoryCache.bgm.failed, 1);
  assert.equal(mixer.getDiagnostics().categoryCache.humanVoices.ready, 1);
  assert.equal(failures[0].reason, "timeout");
  await mixer.dispose();
});

test("a pending audio decode reaches its own deadline and remains retryable", async () => {
  const manifest = createAudioManifest({
    assets: [{ id: "decode-hang", category: "weapons", sources: [{ src: "/audio/decode-hang.ogg" }] }],
  });
  const context = new FakeAudioContext();
  context.decodeAudioData = () => new Promise(() => {});
  const mixer = createAudioMixer({
    manifest,
    contextFactory: () => context,
    fetcher: async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([9]).buffer }),
    assetDecodeTimeoutMs: 10,
    logger: null,
  });
  assert.equal(await mixer.unlock(), true);
  assert.equal(await mixer.play("decode-hang"), null);
  assert.equal(mixer.getDiagnostics().cache.failed, 1);
  assert.equal(mixer.getDiagnostics().failedAssets[0].assetId, "decode-hang");
  await mixer.dispose();
});

test("failed source retries are explicit and recover after the source becomes valid", async () => {
  const manifest = createAudioManifest({
    assets: [{ id: "retry", category: "ui", sources: [{ src: "/audio/retry.ogg" }] }],
  });
  const failedPaths = new Set(["/audio/retry.ogg"]);
  const network = makeFetcher({ fail: failedPaths });
  const failures = [];
  const context = new FakeAudioContext();
  const mixer = createAudioMixer({
    manifest,
    contextFactory: () => context,
    fetcher: network.fetcher,
    logger: null,
    onAssetFailure: (failure) => failures.push(failure),
  });
  assert.equal(await mixer.unlock(), true);
  assert.equal(await mixer.play("retry"), null);
  assert.equal(mixer.getDiagnostics().cache.failed, 1);
  assert.equal(failures.length, 1);
  failedPaths.clear();
  assert.equal(await mixer.retryFailedAudio(), true);
  assert.equal(mixer.getDiagnostics().cache.failed, 0);
  assert.ok(await mixer.play("retry"));
  await mixer.dispose();
});

test("a browser decode failure falls through to the next repository-local source format", async () => {
  const manifest = createAudioManifest({
    assets: [{
      id: "multi-format",
      category: "ui",
      sources: [{ src: "/audio/multi-format.ogg" }, { src: "/audio/multi-format.m4a" }],
    }],
  });
  const context = new FakeAudioContext();
  context.rejectedCodes.add(1);
  const network = makeFetcher();
  const warnings = [];
  const mixer = createAudioMixer({
    manifest,
    contextFactory: () => context,
    fetcher: network.fetcher,
    logger: { warn: (...args) => warnings.push(args) },
  });
  await mixer.unlock();
  const handle = await mixer.play("multi-format");
  assert.ok(handle);
  assert.deepEqual(network.paths, ["/audio/multi-format.ogg", "/audio/multi-format.m4a"]);
  assert.equal(context.decodeCount, 2);
  assert.equal(warnings.length, 0);
  assert.equal(mixer.getDiagnostics().cache.ready, 1);
  await mixer.dispose();
});

test("stopping a category cancels its pending lazy cue before it can leak into the next screen", async () => {
  const context = new FakeAudioContext();
  let announceFetch;
  const fetchStarted = new Promise((resolve) => { announceFetch = resolve; });
  let releaseFetch;
  const fetcher = async () => {
    announceFetch();
    return new Promise((resolve) => {
      releaseFetch = () => resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([4, 7, 9]).buffer,
      });
    });
  };
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher });
  await mixer.unlock();
  const pending = mixer.play("weapon-a");
  await fetchStarted;
  mixer.stopAll({ category: "weapons" });
  releaseFetch();
  assert.equal(await pending, null);
  assert.equal(context.sources.length, 0);
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
  await mixer.dispose();
});

test("disposing during a pending fetch never revives synthesized fallback or a voice", async () => {
  const context = new FakeAudioContext();
  let announceFetch;
  const fetchStarted = new Promise((resolve) => { announceFetch = resolve; });
  let releaseFetch;
  const fetcher = async () => {
    announceFetch();
    return new Promise((resolve) => {
      releaseFetch = () => resolve({
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([5, 7, 9]).buffer,
      });
    });
  };
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher });
  await mixer.unlock();
  let fallbackCount = 0;
  const pending = mixer.play("weapon-a", { onLoadFailure: () => { fallbackCount += 1; } });
  await fetchStarted;
  await mixer.dispose();
  releaseFetch();
  assert.equal(await pending, null);
  assert.equal(fallbackCount, 0);
  assert.equal(context.sources.length, 0);
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
});

test("dedupe keys prevent double playback and dispose performs idempotent voice and context cleanup", async () => {
  const context = new FakeAudioContext();
  const target = new FakeEventTarget();
  const network = makeFetcher();
  const mixer = createAudioMixer({ manifest: createTestManifest(), contextFactory: () => context, fetcher: network.fetcher });
  const detach = mixer.attachUnlock(target);
  await mixer.unlock();
  const [first, duplicate] = await Promise.all([
    mixer.play("bgm-title", { loop: true, dedupeKey: "preview:title" }),
    mixer.play("bgm-title", { loop: true, dedupeKey: "preview:title" }),
  ]);
  assert.equal(first.id, duplicate.id);
  assert.equal(context.sources.length, 1);
  first.stop();
  first.stop();
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
  assert.ok(await mixer.play("voice-variations"));
  assert.ok(await mixer.play("support-airstrike"));
  await mixer.dispose();
  await mixer.dispose();
  detach();
  assert.equal(mixer.getDiagnostics().activeVoices, 0);
  assert.equal(mixer.getDiagnostics().disposed, true);
  assert.equal(context.closeCount, 1);
  assert.equal(target.listenerCount(), 0);
  assert.equal(await mixer.play("ui-click"), null);
});

test('committed burst rounds survive 45Hz frame quantization and retain per-event deduplication',async()=>{
 async function render(laterCooldown){
  const context=new FakeAudioContext(),network=makeFetcher();
  const mixer=createAudioMixer({manifest:createTestManifest(),contextFactory:()=>context,fetcher:network.fetcher,enableAcknowledgementTone:false});
  await mixer.unlock();const played=[];
  for(const [index,time]of[0,3/45,5/45].entries()){
   context.currentTime=1+time;
   played.push(await mixer.play('weapon-variations',{cooldownMs:index?laterCooldown:45,maxInstances:5,dedupeKey:'burst:'+index}));
  }
  const before=context.sources.length,last=played[2];
  const duplicate=await mixer.play('weapon-variations',{cooldownMs:laterCooldown,maxInstances:5,dedupeKey:'burst:2'});
  const result={accepted:played.filter(Boolean).length,starts:before,afterDuplicate:context.sources.length,duplicateSameId:!!last&&duplicate?.id===last.id};
  await mixer.dispose();return result;
 }
 const throttled=await render(45);assert.equal(throttled.accepted,2,'44.44ms between the later quantized frames is shorter than the old global throttle');
 const committed=await render(0);assert.equal(committed.accepted,3);assert.equal(committed.starts,3);assert.equal(committed.afterDuplicate,3);assert.equal(committed.duplicateSameId,true);
});

test('consecutive normal LMG bursts retain all nine starts with actual recording tails and unchanged global voice limits',async()=>{
 const provenance=JSON.parse(await readFile(new URL('../assets/source/weapon-recordings/provenance.json',import.meta.url)));
 const takes=provenance.records.filter(r=>/weapon-gunner-0[12]\.mp3$/.test(r.file));assert.equal(takes.length,2);
 const duration=Math.min(...takes.map(r=>r.decoded.seconds));assert.ok(duration>.46);
 async function render(perBurstKey){
  const context=new FakeAudioContext(),decode=context.decodeAudioData.bind(context);context.decodeAudioData=async raw=>({...await decode(raw),duration});
  const mixer=createAudioMixer({manifest:V100_AUDIO_MANIFEST,contextFactory:()=>context,fetcher:async()=>({ok:true,status:200,arrayBuffer:async()=>new Uint8Array([1]).buffer}),random:()=>.5,maxVoices:24,enableAcknowledgementTone:false});
  await mixer.unlock();const handles=[];
  for(let burst=0;burst<3;burst++)for(const [shot,offset]of[0,3/45,5/45].entries()){
   context.currentTime=1+burst*.35+offset;
   for(const source of context.sources)if(!source.endedForBurstTest&&source.startAt!==null&&!source.loop&&context.currentTime>=source.startAt+source.buffer.duration){source.endedForBurstTest=true;source.end();}
   handles.push(await mixer.play('weapon-gunner',{priority:74,cooldownMs:shot?0:45,maxInstances:5,instanceKey:perBurstKey?'gunner-burst:1:'+(burst+1):undefined,dedupeKey:shot?'gunner-muzzle:1:'+(burst+1)+':fighter:2:'+shot:undefined}));
  }
  const starts=context.sources.filter(s=>s.startAt!==null).length;
  const duplicate=await mixer.play('weapon-gunner',{priority:74,cooldownMs:0,maxInstances:5,instanceKey:perBurstKey?'gunner-burst:1:3':undefined,dedupeKey:'gunner-muzzle:1:3:fighter:2:2'});
  const result={accepted:handles.filter(Boolean).length,starts,afterDuplicate:context.sources.filter(s=>s.startAt!==null).length,sameLast:!!handles[8]&&duplicate?.id===handles[8].id,maxVoices:mixer.maxVoices};await mixer.dispose();return result;
 }
 const shared=await render(false),grouped=await render(true);assert.equal(shared.accepted,8);assert.equal(grouped.accepted,9);assert.equal(grouped.starts,9);assert.equal(grouped.afterDuplicate,9);assert.equal(grouped.sameLast,true);assert.equal(shared.maxVoices,24);assert.equal(grouped.maxVoices,24);
});

async function actualManualBurstHarness() {
  const source = await readFile(new URL('../app/AshfallGame.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('AshfallGame.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const callbacks = new Map(), branches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ['playManualAbilityTimelineCue','playBattleSemanticCue'].includes(node.name.getText(ast))) {
      assert.ok(ts.isCallExpression(node.initializer));
      callbacks.set(node.name.getText(ast), node.initializer.arguments[0].getText(ast));
    }
    if (ts.isIfStatement(node) && node.expression.getText(ast) === 'event.kind === "gunner"'
      && node.thenStatement.getText(ast).includes('playManualAbilityTimelineCue')) branches.push(node.getText(ast));
    ts.forEachChild(node, visit);
  }
  visit(ast); assert.equal(callbacks.size, 2); assert.equal(branches.length, 1);
  const context = new FakeAudioContext(), network = makeFetcher();
  const mixer = createAudioMixer({manifest:V100_AUDIO_MANIFEST, contextFactory:()=>context,
    fetcher:network.fetcher, enableAcknowledgementTone:false});
  await mixer.unlock();
  const contract = V099_MANUAL_ABILITY_AUDIO_CONTRACTS.gunner;
  await mixer.preloadAssets(Object.values(contract.timeline));
  const requests = [], pending = [];
  const scope = {V099_MANUAL_ABILITY_AUDIO_CONTRACTS, MANUAL_ABILITY_REGISTRY, UNIT_ROLE_TUNING,
    onFocusedContact:createFocusContact(assert.fail,assert.fail),
    owner:{id:7,kind:'gunner',x:200,y:280,manualAbility:{activationId:4}},
    g:{fighters:[{id:9,side:'zombie',hp:10000,x:400,y:280,combatReady:true,suppressionStacks:0,suppressedRemaining:0,flash:0,knock:0}],
      definition:{missionConfig:{v100StageNumber:23}},flashOverlay:0},
    noteV102GoreImpact(){},recordUnitDamage(){},addDamageText(){},queueV100ManualMuzzle(){},queueV100ManualFirearmImpact(){},addParticles(){},
    playProductionCue(cue,x,options){
      requests.push({cue,x,options});
      const promise=mixer.play(cue,options);pending.push(promise);return promise;
    }};
  const compile = text => ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  scope.playBattleSemanticCue=vm.runInNewContext(compile('('+callbacks.get('playBattleSemanticCue')+')'),scope);
  scope.playManualAbilityTimelineCue=vm.runInNewContext(compile('('+callbacks.get('playManualAbilityTimelineCue')+')'),scope);
  const dispatch=vm.runInNewContext(compile('(events=>{for(const event of events){'+branches[0]+'}})'),scope);
  const event=(type,index)=>({kind:'gunner',type,salvoIndex:index,finalRound:index===4,target:{x:400,y:280,targetIds:[9]}});
  return {context,mixer,contract,requests,scope,event,
    async emit(events){dispatch(events);return Promise.all(pending.splice(0));},
    async replay(type,index){const opts=requests.find(r=>r.cue===contract.timeline[type]).options;
      scope.playManualAbilityTimelineCue(scope.owner,type,200,type+':'+index,opts);return Promise.all(pending.splice(0));}};
}

for (const batched of [false,true]) test('actual manual five-round handler starts every committed sound '+(batched?'in one late frame':'at 45Hz'), async()=>{
  const h=await actualManualBurstHarness();
  try {
    const events=Array.from({length:MANUAL_ABILITY_REGISTRY.gunner.burstCount},(_,index)=>[
      {at:index*.074,event:h.event('muzzle',index)},{at:index*.074+.045,event:h.event('impact',index)}
    ]).flat().sort((a,b)=>a.at-b.at);
    if(batched){h.context.currentTime=1.5;await h.emit(events.map(e=>e.event));}
    else for(const {at,event} of events){h.context.currentTime=1+Math.ceil(at*45)/45;await h.emit([event]);}
    const starts=()=>h.context.sources.filter(s=>s.startAt!==null).length;
    assert.equal(starts(),10,'real Mixer source.start, not just cue requests');
    for(const type of ['muzzle','impact'])assert.equal(h.requests.filter(r=>r.cue===h.contract.timeline[type]).length,5);
    assert.equal(new Set(h.requests.map(r=>r.options.dedupeKey)).size,10);
    await h.replay('muzzle',4);await h.replay('impact',4);assert.equal(starts(),10,'same shot cannot start twice');
    assert.equal(h.scope.g.fighters[0].hp,10000-MANUAL_ABILITY_REGISTRY.gunner.impactDamage*5);
    h.scope.owner.manualAbility.activationId++;
    await h.emit(events.map(e=>e.event));assert.equal(starts(),20,'another activation owns separate bounded groups');
    for(let id=6;id<12;id++){h.scope.owner.manualAbility.activationId=id;await h.emit([h.event('muzzle',0)]);}
    assert.equal(h.mixer.maxVoices,24);assert.equal(h.mixer.getDiagnostics().activeVoices,24,'global phone voice budget is unchanged');
  }finally{await h.mixer.dispose();}
});

test('legacy aggregate manual burst keeps its original throttle, polyphony and total damage',async()=>{
  const h=await actualManualBurstHarness();
  try{
    await h.emit([h.event('muzzle',undefined),h.event('impact',undefined)]);
    const muzzle=h.requests.find(r=>r.cue===h.contract.timeline.muzzle).options, impact=h.requests.find(r=>r.cue===h.contract.timeline.impact).options;
    assert.equal(muzzle.cooldownMs,45);assert.equal(muzzle.maxInstances,3);assert.equal(muzzle.instanceKey,undefined);
    assert.equal(impact.cooldownMs,90);assert.equal(impact.maxInstances,2);assert.equal(impact.instanceKey,undefined);
    assert.equal(h.scope.g.fighters[0].hp,10000-MANUAL_ABILITY_REGISTRY.gunner.impactDamage*5);
  }finally{await h.mixer.dispose();}
});

test("recorded gunshots keep a dry attack and one filtered reflection on the same gain and pan", async () => {
  const context = new FakeAudioContext();
  context.createBiquadFilter = () => Object.assign(new FakeNode(), {
    frequency: new FakeParam(), gain: new FakeParam(), Q: new FakeParam(),
  });
  context.createDelay = () => Object.assign(new FakeNode(), { delayTime: new FakeParam() });
  const mixer = createAudioMixer({
    manifest: V100_AUDIO_MANIFEST,
    contextFactory: () => context,
    fetcher: async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer }),
    enableAcknowledgementTone: false,
  });
  await mixer.unlock();
  try {
    for (const id of ["weapon-suppressed-pistol", "ability-babayaga-appraise-shot", "weapon-rifle",
      "v104-handgun", "ability-ranger-precision-shot", "weapon-gunner", "ability-gunner-suppression-muzzle", "weapon-smg"]) {
      const handle = await mixer.play(id, { pan: -0.35 });
      const voice = mixer.activeVoices.get(handle.id);
      const [body] = voice.source.connections;
      assert.equal(body.type, "peaking", id);
      const [dry, delay] = body.connections;
      assert.equal(dry, voice.gain);
      assert.ok(delay.delayTime.value > 0 && delay.delayTime.value < 0.045);
      const [filter] = delay.connections;
      assert.equal(filter.type, "lowpass");
      const [send] = filter.connections;
      assert.ok(send.gain.value > 0 && send.gain.value < 0.3);
      assert.deepEqual(send.connections, [dry]);
      assert.equal(dry.connections[0], voice.panner);
      assert.equal(voice.panner.pan.value, -0.35);
      handle.stop();
      for (const node of [body, delay, filter, send]) assert.equal(node.disconnected, true);
    }
    const other = await mixer.play("weapon-melee-impact");
    const melee = mixer.activeVoices.get(other.id);
    assert.equal(melee.source.connections[0], melee.gain);
    context.createDelay = () => { throw new Error("effect unavailable"); };
    context.currentTime += 2;
    const fallback = await mixer.play("weapon-suppressed-pistol");
    const dry = mixer.activeVoices.get(fallback.id);
    assert.deepEqual(dry.source.connections, [dry.gain]);
  } finally {
    await mixer.dispose();
  }
});

test("Baba's two pistol cues share a short reflection buffer and release their own tails on stop", async () => {
  const context = new FakeAudioContext();
  context.sampleRate = 48000;
  context.createBiquadFilter = () => Object.assign(new FakeNode(), {
    frequency: new FakeParam(), gain: new FakeParam(), Q: new FakeParam(),
  });
  context.createDelay = () => Object.assign(new FakeNode(), {delayTime:new FakeParam()});
  const tails = [];
  let builds = 0;
  context.createBuffer = (channels, length, rate) => {
    builds++;
    const data = new Float32Array(length);
    return {channels, length, rate, getChannelData: () => data};
  };
  context.createConvolver = () => {
    const tail = new FakeNode();
    tails.push(tail);
    return tail;
  };
  const mixer = createAudioMixer({manifest:V100_AUDIO_MANIFEST, contextFactory:()=>context,
    fetcher:async()=>({ok:true,status:200,arrayBuffer:async()=>new Uint8Array([1]).buffer}),
    enableAcknowledgementTone:false});
  await mixer.unlock();
  try {
    for (const id of ["weapon-suppressed-pistol","ability-babayaga-appraise-shot"]) {
      const handle = await mixer.play(id);
      const voice = mixer.activeVoices.get(handle.id);
      const room = voice.source.connections[0].connections[1].connections[0];
      const tail = tails.at(-1);
      assert.equal(room.connections[1],tail);
      assert.equal(tail.normalize,false);
      assert.deepEqual(tail.connections,[voice.gain]);
      const response = tail.buffer.getChannelData(0);
      assert.equal(response.length,4608);
      assert.equal(response[0],0);
      assert.ok(response.some(x=>x<0)&&response.some(x=>x>0));
      assert.ok(response.reduce((s,x)=>s+x*x,0)<.18);
      handle.stop();
      assert.equal(tail.disconnected,true);
    }
    assert.equal(builds,1);
    assert.equal(tails[0].buffer,tails[1].buffer);
    (await mixer.play("weapon-rifle")).stop();
    assert.equal(tails.length,2);
    context.currentTime+=2;
    context.createConvolver=()=>{throw new Error("unavailable");};
    const handle = await mixer.play("weapon-suppressed-pistol");
    assert.equal(mixer.activeVoices.get(handle.id).source.connections[0].type,"peaking");
    handle.stop();
  } finally {await mixer.dispose();}
});

test("Babayaga's normal and manual shots have a stronger body and respect the caller's level", async () => {
  const context = new FakeAudioContext();
  const mixer = createAudioMixer({
    manifest: V100_AUDIO_MANIFEST,
    contextFactory: () => context,
    fetcher: async () => ({ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer}),
    enableAcknowledgementTone: false,
  });
  await mixer.unlock();
  for (const id of ["weapon-suppressed-pistol", "ability-babayaga-appraise-shot"]) {
    const handle = await mixer.play(id, {volume: 0.5});
    const voice = mixer.activeVoices.get(handle.id);
    const level = V100_AUDIO_MANIFEST.assetById[id].gain * 0.5;
    assert.equal(voice.source.playbackRate.value, 0.9);
    assert.deepEqual(voice.gain.gain.events.map(event => event.value), [level * 1.5, level * 1.85, level * 1.5]);
    assert.equal(voice.gain.gain.events[1].at, context.currentTime + 0.045);
  }
  await mixer.dispose();
});

test("Paisen's rush and contact use distinct cached takes, with no second voice or change to the windup", async () => {
  for (const rate of [44100, 48000]) {
    const context = new FakeAudioContext();
    const n = Math.round(rate * .35), offset = Math.round(rate * .01);
    const tone = Float32Array.from({length:n}, (_, i) => i < offset ? 0 :
      .25 * Math.sin((i - offset) * 2 * Math.PI * 150 / rate) * Math.exp(-18 * (i - offset) / rate));
    let decodes = 0;
    context.decodeAudioData = async () => {
      decodes++;
      const samples = tone.slice();
      return { sampleRate:rate, duration:n / rate, length:n, numberOfChannels:1,
        getChannelData(channel) { assert.equal(channel, 0); return samples; } };
    };
    const mixer = createAudioMixer({
      manifest: V100_AUDIO_MANIFEST,
      contextFactory: () => context,
      fetcher: async () => ({ok:true, arrayBuffer:async () => new ArrayBuffer(1)}),
      enableAcknowledgementTone: false,
    });
    await mixer.unlock();
    const played = {};
    for (const role of ["charge", "launch", "impact"]) {
      const cue = "v105-fist-wave-" + role;
      const before = context.sources.length;
      const handle = await mixer.play(cue, {pan:.4});
      const voice = mixer.activeVoices.get(handle.id);
      assert.equal(context.sources.length, before + 1);
      assert.equal(voice.panner.pan.value, .4);
      const samples = voice.source.buffer.getChannelData(0);
      assert.equal(samples.length, n);
      assert.deepEqual(samples.slice(0, offset), tone.slice(0, offset));
      assert.ok(samples.every(v => Math.abs(v) < .53));
      played[role] = samples.slice();
      handle.stop(0);
      assert.equal(mixer.activeVoices.size, 0);
      const decoded = decodes;
      context.currentTime += 1;
      const replay = await mixer.play(cue);
      assert.equal(decodes, decoded);
      assert.deepEqual(mixer.activeVoices.get(replay.id).source.buffer.getChannelData(0), played[role]);
      replay.stop(0);
    }
    assert.deepEqual(played.charge, tone);
    // Measure the broad, fast transients separately from the low carrier.
    const changes = (pcm, start, end) => {
      const first = offset + Math.floor(start * rate), last = offset + Math.floor(end * rate);
      let sum = 0;
      for (let i = first; i < last; i++) sum += Math.abs(pcm[i + 1] - pcm[i]);
      return sum / (last - first);
    };
    const early = pcm => changes(pcm, 0, .01);
    const swell = pcm => changes(pcm, .025, .045);
    assert.ok(early(played.impact) > early(played.launch) * 2);
    assert.ok(swell(played.launch) > early(played.launch));
    assert.ok(swell(played.launch) > swell(tone) * 2);
    assert.ok(changes(played.impact, .24, .31) < early(played.impact) * .03);
    await mixer.dispose();
  }
});

test("manual hit sounds stand out from the mark and flight cues without changing unrelated sounds", async () => {
  const context = new FakeAudioContext();
  const mixer = createAudioMixer({
    manifest: V100_AUDIO_MANIFEST,
    contextFactory: () => context,
    fetcher: async () => ({ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer}),
    enableAcknowledgementTone: false,
  });
  await mixer.unlock();
  for (const [id, scale, decay] of [
    ["ability-babayaga-appraise-mark", 0.28, 0.13],
    ["weapon-mrs-chiha-grenade-flight", 0.42, 0.18],
    ["ability-mrs-chiha-salvo-shot", 1.48],
    ["v105-fist-wave-impact", 2.25],
    ["v105-fist-wave-charge", 1],
    ["ability-mrs-chiha-salvo-impact", 1],
    ["ability-mrs-chiha-salvo-final", 1],
    ["ability-medic-treatment", 1],
  ]) {
    const handle = await mixer.play(id, {volume: 0.5, playbackRate: 1.04});
    const voice = mixer.activeVoices.get(handle.id);
    const expected = V100_AUDIO_MANIFEST.assetById[id].gain * 0.5 * scale;
    assert.equal(voice.volume, expected, id);
    assert.equal(voice.source.playbackRate.value, 1.04, id);
    const events = [{kind:"set", value:expected, at:context.currentTime}];
    if (decay) events.push({kind:"ramp", value:0, at:context.currentTime + decay});
    assert.deepEqual(voice.gain.gain.events, events, id);
    handle.stop(0);
    assert.equal(mixer.activeVoices.has(handle.id), false);
  }
  await mixer.dispose();
});
