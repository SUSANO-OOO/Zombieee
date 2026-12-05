function isCachedNativeRangePair(requests, bytes) {
  if (requests.length !== 2 || !Number.isSafeInteger(bytes) || bytes <= 2) return false;
  const [probe, body] = requests;
  if (!probe.pathname || probe.pathname !== body.pathname) return false;
  const matches = (request, end) => request.fromServiceWorker === true && request.responseStatus === 206
    && !request.failure && request.range === `bytes=0-${end}` && request.contentRange === `bytes 0-${end}/${bytes}`;
  // WebKit probes the first two bytes before reading the same cached file.
  return matches(probe, 1) && matches(body, bytes - 1);
}

// Check native preloads against the cache before navigation. A snapshot taken
// after loading the page can already contain the object that preload fetched.
export function verifyEntryNativePreload({ browserRequests, serverRequests, cacheByPhase, hash, bytes }) {
  const phases = new Set([...Object.keys(cacheByPhase), ...browserRequests.map(r => r.diagnosticPhase), ...serverRequests.map(r => r.diagnosticPhase)]);
  const rows = [...phases].map(phase => {
    const browser = browserRequests.filter(r => r.diagnosticPhase === phase);
    const server = serverRequests.filter(r => r.diagnosticPhase === phase);
    const before = cacheByPhase[phase];
    const cachedBeforeNavigation = before?.has(hash) ?? null;
    return { phase, cachedBeforeNavigation, browserCount: browser.length, serverCount: server.length,
      valid: Boolean(before) && (browser.length <= 1 || (cachedBeforeNavigation && isCachedNativeRangePair(browser, bytes)))
        && browser.every(r => r.nativeTitlePreload === true
          && ['other', 'media'].includes(r.resourceType) && r.isNavigationRequest === false)
        && server.every(r => r.method === 'GET' && [null, 'no-cors'].includes(r.secFetchMode))
        && server.length === (cachedBeforeNavigation ? 0 : browser.length) };
  });
  return { valid: rows.every(row => row.valid), rows };
}
