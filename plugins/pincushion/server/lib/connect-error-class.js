// connect-error-class.js — why a request to Pincushion's server failed, as a
// closed machine code, and the plain fix a person can act on.
//
// Before 1.15.1 every failure reached analytics and the person as
// `cloud_unreachable` with the raw error text in stderr, so a DNS outage, a
// corporate proxy, HTTPS inspection and a rejected key all looked alike. The
// class is computed from error codes and HTTP status only: it never carries a
// URL, hostname, path, key or server message, so it is safe as telemetry.

export const HOSTED_MCP_URL = 'https://www.pincushion.io/api/mcp';
export const LOGIN_COMMAND = 'npx -y pincushion-mcp@latest login';
export const REMOTE_URL_COMMAND = 'npx -y pincushion-mcp@latest remote-url';

export const CONNECTION_CLASSES = Object.freeze([
  'dns',
  'timeout',
  'tls',
  'proxy',
  'refused',
  'reset',
  'unreachable',
  'http_401',
  'http_403',
  'http_4xx',
  'http_5xx',
  'bad_response',
  'unknown',
]);

// Classes where the local network path is the problem, so the hosted server
// (reached by the agent's own HTTP client, with the system certificate store)
// is a real alternative. A rejected key or a server error is not fixed by it.
const NETWORK_CLASSES = new Set(['dns', 'timeout', 'tls', 'proxy', 'refused', 'reset', 'unreachable', 'unknown']);

const TLS_CODE = /^(?:CERT_|ERR_TLS_|ERR_SSL_|ERR_OSSL_|UNABLE_TO_|SELF_SIGNED_CERT|DEPTH_ZERO_SELF_SIGNED_CERT|HOSTNAME_MISMATCH|EPROTO$)/;
const DNS_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_FAIL', 'EAI_NODATA']);
const TIMEOUT_CODES = new Set(['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'ABORT_ERR']);
const TIMEOUT_NAMES = new Set(['TimeoutError', 'AbortError']);
const REFUSED_CODES = new Set(['ECONNREFUSED']);
const RESET_CODES = new Set(['ECONNRESET', 'EPIPE', 'ECONNABORTED', 'UND_ERR_SOCKET', 'UND_ERR_CLOSED']);
const UNREACHABLE_CODES = new Set(['EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'EHOSTDOWN', 'EADDRNOTAVAIL']);
// A configured proxy that cannot itself be reached fails with one of these.
const PROXY_HOP_CODES = new Set([...DNS_CODES, ...REFUSED_CODES, ...RESET_CODES, ...UNREACHABLE_CODES]);

// Error codes and names along the cause chain (fetch wraps the socket error
// in `cause`; happy-eyeballs failures arrive as an AggregateError). Bounded so
// a cyclic cause can never spin. Messages are read only to spot undici's
// proxy-tunnel refusal ("Proxy response (403) !== 200 when HTTP Tunneling",
// code UND_ERR_ABORTED, name AbortError); they are never returned or sent.
function collect(error) {
  const codes = new Set();
  const names = new Set();
  let proxyMessage = false;
  const seen = new Set();
  const queue = [error];
  while (queue.length && seen.size < 12) {
    const item = queue.shift();
    if (!item || typeof item !== 'object' || seen.has(item)) continue;
    seen.add(item);
    if (typeof item.code === 'string') codes.add(item.code.toUpperCase());
    if (typeof item.name === 'string') names.add(item.name);
    if (typeof item.message === 'string' && /\bproxy\b/i.test(item.message.slice(0, 200))) proxyMessage = true;
    if (item.cause) queue.push(item.cause);
    if (Array.isArray(item.errors)) queue.push(...item.errors.slice(0, 4));
  }
  return { codes, names, proxyMessage };
}

export function proxyConfigured(env = process.env) {
  const noProxy = String(env.NO_PROXY || env.no_proxy || '').trim();
  if (noProxy === '*') return false;
  return ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']
    .some((name) => String(env[name] || '').trim() !== '');
}

export function classifyHttpStatus(status) {
  const code = Number(status);
  if (!Number.isInteger(code) || code < 100) return 'unknown';
  if (code === 401) return 'http_401';
  if (code === 403) return 'http_403';
  if (code === 407) return 'proxy';
  if (code >= 500 && code <= 599) return 'http_5xx';
  if (code >= 400 && code <= 499) return 'http_4xx';
  return 'unknown';
}

export function classifyConnectError(error, { env = process.env } = {}) {
  try {
    const { codes, names, proxyMessage } = collect(error);
    const has = (set) => [...codes].some((code) => set.has(code));
    if ([...codes].some((code) => TLS_CODE.test(code))) return 'tls';
    if (proxyMessage || [...codes].some((code) => code.includes('PROXY'))) return 'proxy';
    if (proxyConfigured(env) && has(PROXY_HOP_CODES)) return 'proxy';
    if (names.has('TimeoutError') || has(TIMEOUT_CODES)) return 'timeout';
    // A bare AbortError is a timeout from our own AbortSignal; undici's
    // UND_ERR_ABORTED (a cancelled or refused request) is not.
    if (!codes.has('UND_ERR_ABORTED') && [...names].some((name) => TIMEOUT_NAMES.has(name))) return 'timeout';
    if (has(DNS_CODES)) return 'dns';
    if (has(REFUSED_CODES)) return 'refused';
    if (has(RESET_CODES)) return 'reset';
    if (has(UNREACHABLE_CODES)) return 'unreachable';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

// One entry point for both shapes: a thrown fetch error, or a response whose
// status was not ok.
export function classifyConnectFailure({ error = null, status = null, env = process.env } = {}) {
  if (status !== null && status !== undefined) return classifyHttpStatus(status);
  return classifyConnectError(error, { env });
}

export function isConnectionClass(value) {
  return typeof value === 'string' && CONNECTION_CLASSES.includes(value);
}

// Coarse, non-identifying timing for telemetry.
export function elapsedBucket(ms) {
  if (ms === null || ms === undefined || ms === '') return null;
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return null;
  if (value < 1000) return 'lt_1s';
  if (value < 5000) return '1s_5s';
  if (value < 15000) return '5s_15s';
  return 'gt_15s';
}

export function hostedAlternativeLine() {
  return `Or connect your agent to the hosted server instead: ${HOSTED_MCP_URL} (run \`${REMOTE_URL_COMMAND}\` for the details).`;
}

// The plain fix a person (or their agent) can act on. `host` is only shown
// locally (stderr, a tool result), never sent to analytics.
export function connectFixMessage(connectionClass, { host = 'www.pincushion.io' } = {}) {
  const server = `Pincushion's server (${host})`;
  const restart = 'then restart your agent.';
  const fixes = {
    dns: `Can't look up ${server}. Check your internet connection or DNS, ${restart}`,
    timeout: `${server} didn't answer in time. Check your connection (a VPN or firewall can block it), ${restart}`,
    tls: `The secure connection to ${server} failed its certificate check. A corporate proxy or HTTPS inspection is the usual cause: set NODE_EXTRA_CA_CERTS to your company's root certificate in the environment your agent starts Pincushion with, ${restart}`,
    proxy: `The connection to ${server} failed through your proxy. In the environment your agent starts Pincushion with, check HTTPS_PROXY (Node uses it only with NODE_USE_ENV_PROXY=1), and set NODE_EXTRA_CA_CERTS if your network inspects HTTPS, ${restart}`,
    refused: `${server} refused the connection. Check your connection, VPN or firewall, ${restart}`,
    reset: `The connection to ${server} was cut off. Check your connection, VPN or firewall, ${restart}`,
    unreachable: `Your network can't reach ${server}. Check that you're online, ${restart}`,
    http_401: `Your Pincushion project key was rejected. Run \`${LOGIN_COMMAND}\` to sign in again, ${restart}`,
    http_403: `Your Pincushion project key was rejected. Run \`${LOGIN_COMMAND}\` to sign in again, ${restart}`,
    http_4xx: `${server} turned the request down. Run \`npx -y pincushion-mcp@latest setup\` to update, ${restart}`,
    http_5xx: `${server} is having trouble right now. Try again in a few minutes; cached pins still work.`,
    bad_response: `${server} sent a reply Pincushion couldn't read (a proxy or captive portal can cause this). If it keeps happening, run \`npx -y pincushion-mcp@latest setup\` to update.`,
    unknown: `Couldn't reach ${server}. Check your connection, ${restart}`,
  };
  const cls = isConnectionClass(connectionClass) ? connectionClass : 'unknown';
  return NETWORK_CLASSES.has(cls) ? `${fixes[cls]} ${hostedAlternativeLine()}` : fixes[cls];
}

// The host part of an endpoint URL for the local message, or the default.
export function endpointHost(url) {
  try { return new URL(String(url)).host || 'www.pincushion.io'; } catch { return 'www.pincushion.io'; }
}

// One bounded GET of the projects-only endpoint, classified. Used by
// `pincushion-mcp doctor` and the setup wizard's last step. Never throws.
export async function probeCloudConnection({
  endpoint,
  licenseKey = null,
  version = '0.0.0',
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  env = process.env,
  now = () => Date.now(),
} = {}) {
  const started = now();
  const host = endpointHost(endpoint);
  try {
    const url = new URL(String(endpoint));
    url.searchParams.set('projects_only', '1');
    const headers = { 'X-Pincushion-Client': `mcp/${version}` };
    if (licenseKey) headers['X-License-Key'] = licenseKey;
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    const elapsedMs = now() - started;
    // Without a key the server answers 401 to a reachable client: that proves
    // the network path, which is all a keyless probe can check.
    if (response?.ok && licenseKey) {
      // A keyed success is the real projects body, not any 200 (a proxy or
      // captive portal can answer 200 HTML).
      let body = null;
      try { body = await response.json(); } catch { body = null; }
      if (!Array.isArray(body?.projects)) {
        return { ok: false, status: response.status, elapsedMs: now() - started, host, connectionClass: 'bad_response', fix: connectFixMessage('bad_response', { host }) };
      }
      return { ok: true, status: response.status, elapsedMs, host, connectionClass: null, keyChecked: true };
    }
    if (response?.ok || (!licenseKey && (response?.status === 401 || response?.status === 403))) {
      return { ok: true, status: response.status, elapsedMs, host, connectionClass: null, keyChecked: !!licenseKey };
    }
    const connectionClass = classifyHttpStatus(response?.status);
    return { ok: false, status: response?.status ?? null, elapsedMs, host, connectionClass, fix: connectFixMessage(connectionClass, { host }) };
  } catch (error) {
    const connectionClass = classifyConnectError(error, { env });
    return { ok: false, status: null, elapsedMs: now() - started, host, connectionClass, fix: connectFixMessage(connectionClass, { host }) };
  }
}
