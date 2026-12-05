import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyEntryNativePreload } from '../scripts/pwa-entry-native-preload.mjs';

const phase = 'candidate-entry';
const browser = { diagnosticPhase: phase, nativeTitlePreload: true, resourceType: 'media', isNavigationRequest: false };
const server = { diagnosticPhase: phase, method: 'GET', secFetchMode: 'no-cors' };
const check = (cached, browserRequests = [browser], serverRequests = []) => verifyEntryNativePreload({ browserRequests, serverRequests, cacheByPhase: { [phase]: new Set(cached ? ['title-hash'] : []) }, hash: 'title-hash', bytes: 250294 });

test('a missing unchanged voice can preload once before update planning', () => {
  assert.equal(check(false, [browser], [server]).valid, true);
  assert.equal(check(false, [browser], [server, server]).valid, false);
  assert.equal(check(false, [], [server]).valid, false);
});

test('an already cached voice cannot fetch again on a native preload', () => {
  assert.equal(check(true).valid, true);
  assert.equal(check(true, [browser], [server]).valid, false);
  assert.equal(check(true, [browser, browser]).valid, false);
});

test('a cached native range probe followed by its full verified object is one media load', () => {
  const base = { ...browser, resourceType: 'other', pathname: '/title.wav', responseStatus: 206, fromServiceWorker: true };
  const probe = { ...base, range: 'bytes=0-1', contentRange: 'bytes 0-1/250294' };
  const body = { ...base, range: 'bytes=0-250293', contentRange: 'bytes 0-250293/250294' };
  assert.equal(check(true, [probe, body]).valid, true);
  assert.equal(check(false, [probe, body], [server, server]).valid, false);
  assert.equal(check(true, [probe, body], [server]).valid, false);
  for (const requests of [
    [probe, probe], [body, body], [body, probe], [probe, body, body],
    [probe, { ...body, pathname: '/other.wav' }],
    [probe, { ...body, range: 'bytes=1-250293' }],
    [probe, { ...body, contentRange: 'bytes 0-250293/250295' }],
    [{ ...probe, responseStatus: 200 }, body],
    [probe, { ...body, fromServiceWorker: false }],
    [probe, { ...body, failure: 'cancelled' }],
    [{ ...probe, nativeTitlePreload: false }, body],
  ]) assert.equal(check(true, requests).valid, false);
});

test('a later entry uses its own earlier cache snapshot', () => {
  const nextBrowser = { ...browser, diagnosticPhase: 'recovery-entry' };
  const input = { browserRequests: [browser, nextBrowser], serverRequests: [server],
    cacheByPhase: { [phase]: new Set(), 'recovery-entry': new Set(['title-hash']) }, hash: 'title-hash' };
  assert.equal(verifyEntryNativePreload(input).valid, true);
  assert.equal(verifyEntryNativePreload({ ...input, serverRequests: [server, { ...server, diagnosticPhase: 'recovery-entry' }] }).valid, false);
  assert.equal(verifyEntryNativePreload({ ...input, cacheByPhase: { [phase]: new Set() } }).valid, false);
});

test('cached reads still require native binding and retain invalid or duplicate requests', () => {
  for (const invalid of [
    { ...browser, nativeTitlePreload: false },
    { ...browser, resourceType: 'fetch' },
    { ...browser, isNavigationRequest: true },
    { ...browser, diagnosticPhase: 'unknown-phase' },
  ]) {
    assert.equal(check(true, [invalid]).valid, false);
    assert.equal(check(true, [browser, invalid]).valid, false);
  }
});
