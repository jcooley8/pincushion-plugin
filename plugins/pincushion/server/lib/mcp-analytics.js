// lib/mcp-analytics.js — PostHog MCP Analytics for the stdio server, allowlist only.
//
// What is sent: which REGISTERED tool ran (any other name is 'unknown'), how long it took, whether it failed (an error
// CLASS, never the message), the MCP client's name and version, argument
// NAMES the tool schema declares, and the same anonymous ids lib/posthog.js
// already uses (install id, or the hashed license id). Never tool arguments,
// results, page URLs, pin text, emails, tokens or error text. The SDK's own
// defaults capture arguments ($mcp_parameters) and results ($mcp_response), so
// every event passes through sanitizeMcpAnalyticsEvent(), which REBUILDS the
// event from the allowlist below instead of deleting known-bad keys: a
// property the SDK adds in a later version is dropped by default.
//
// Opt-outs (any one disables capture): PINCUSHION_TELEMETRY=0,
// PINCUSHION_NO_TELEMETRY=1, DO_NOT_TRACK=1, the automatic test-harness guard,
// and, when the server is signed in, the account's "Share anonymous MCP usage
// analytics" setting in the Pincushion app (read from app-account).
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import {
  anonymizeDistinctId,
  getInstallId,
  getPostHogClient,
  telemetryDisabled,
} from './posthog.js';

// ── PostHog field table (every property that can leave, both paths) ──────────
// The sanitizer REBUILDS each event; nothing not listed here is ever sent.
//   field                  kind                value
//   event                  allowlist           $mcp_tool_call | $mcp_unknown_tool | $mcp_initialize
//                                              (a call to a tool that is not registered becomes $mcp_unknown_tool)
//   distinct_id            server-generated    lic_ plus 32 hex digits (sha256 of the key) | inst_ plus a uuid
//   timestamp              server-generated    new Date().toISOString() at sanitize time
//   type                   constant            'capture'
//   options                boolean             { process_person_profile } only
//   $mcp_tool_name         registry allowlist  a name the server itself registers, else 'unknown'
//   $mcp_input_keys        registry allowlist  argument names that tool's inputSchema declares, others
//                                              '[redacted]'; omitted for unknown tools; at most 50
//   $mcp_duration_ms       numeric             rounded, 0..86400000
//   $mcp_is_error          boolean
//   $mcp_error_type        allowlist           ERROR_TYPES, else 'Error' (never the message)
//   $mcp_error_status      numeric             safe integer in -99999..99999
//   $mcp_client_name       allowlist           KNOWN_CLIENTS / CLIENT_ALIASES, else 'other'
//   $mcp_client_version    pattern-bounded     digits/dots + optional fixed prerelease tag, ≤32 chars
//   $mcp_server_name       allowlist           KNOWN_SERVERS
//   $mcp_server_version    pattern-bounded     same as the client version
//   $mcp_protocol_version  pattern-bounded     YYYY-MM-DD, digits only
//   $mcp_source            constant            'posthog_mcp_analytics'
//   $mcp_interface         constant            'mcp'
//   $session_id            server-generated    ses_ plus a uuid made once by this process (npm only); a client
//                                              or SDK session id is never forwarded
//   install_id             server-generated    inst_ plus a uuid (npm only)
//   surface                allowlist           'hosted' | 'npm'
// Added after the sanitizer, all constants: hosted sendBatch adds
// $lib='pincushion-hosted-mcp' and $geoip_disable=true; posthog-node adds $lib,
// $lib_version and a uuid. The SDK adds only $groups (absent here) and the
// process_person_profile option. Everything else is dropped, including
// $mcp_session_source, $mcp_parameters, $mcp_response, $mcp_intent,
// $mcp_error_message, resource and prompt names or URIs, and $exception_list.
export const MCP_ANALYTICS_EVENTS = Object.freeze(['$mcp_tool_call', '$mcp_unknown_tool', '$mcp_initialize']);
const LIC_ID = /^lic_[0-9a-f]{32}$/;
const INSTALL_ID = /^inst_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SERVER_SESSION_ID = /^ses_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ERROR_TYPES = Object.freeze(['Error', 'McpError', 'JsonRpcError', 'ToolError', 'validation', 'input_required', 'TypeError', 'TimeoutError', 'AbortError']);
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

// Client-supplied labels are never echoed. The client name maps to a FIXED
// allowlist (canonical string, else 'other'); a version is digits and dots with
// an optional prerelease tag from a fixed list, else dropped.
const KNOWN_CLIENTS = Object.freeze([
  'claude-code', 'claude-ai', 'claude-desktop', 'cursor', 'vscode', 'github-copilot', 'codex', 'windsurf',
  'cline', 'zed', 'continue', 'gemini-cli', 'chatgpt', 'mcp-inspector', 'goose', 'roo-code', 'kilo-code',
  'opencode', 'amp',
]);
const CLIENT_ALIASES = Object.freeze({
  'claude': 'claude-desktop', 'claude-ai-web': 'claude-ai', 'visual-studio-code': 'vscode', 'copilot': 'github-copilot',
  'codex-mcp-client': 'codex', 'codex-cli': 'codex', 'inspector': 'mcp-inspector', 'gemini': 'gemini-cli',
  'openai-mcp': 'chatgpt', 'roo': 'roo-code', 'kilo': 'kilo-code',
});
const KNOWN_SERVERS = Object.freeze(['pincushion', 'pincushion-remote-mcp', 'pincushion-hosted-mcp']);
const VERSION = /^\d{1,6}(\.\d{1,6}){0,3}(-(alpha|beta|rc|canary|next|dev|preview)(\.\d{1,4})?)?$/;
const PROTOCOL = /^\d{4}-\d{2}-\d{2}$/;

// The server's own tool registry: name -> Set of declared argument names.
// Built from the definitions the server advertises, never from a request.
export function toolRegistry(tools) {
  const registry = new Map();
  for (const t of Array.isArray(tools) ? tools : []) {
    if (!t || typeof t.name !== 'string') continue;
    const props = t.inputSchema?.properties;
    registry.set(t.name, new Set(props && typeof props === 'object' ? Object.keys(props) : []));
  }
  return registry;
}

function clientName(value) {
  if (typeof value !== 'string') return undefined;
  const n = value.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!n) return undefined;
  if (KNOWN_CLIENTS.includes(n)) return n;
  if (Object.prototype.hasOwnProperty.call(CLIENT_ALIASES, n)) return CLIENT_ALIASES[n];
  return 'other';
}

function version(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length <= 32 && VERSION.test(text) ? text : undefined;
}

function pinnedLabels(p) {
  const out = {};
  const name = clientName(p.$mcp_client_name);
  if (name) out.$mcp_client_name = name;
  const cv = version(p.$mcp_client_version);
  if (cv) out.$mcp_client_version = cv;
  const server = typeof p.$mcp_server_name === 'string' ? p.$mcp_server_name.trim() : '';
  if (KNOWN_SERVERS.includes(server)) out.$mcp_server_name = server;
  const sv = version(p.$mcp_server_version);
  if (sv) out.$mcp_server_version = sv;
  if (typeof p.$mcp_protocol_version === 'string' && PROTOCOL.test(p.$mcp_protocol_version)) out.$mcp_protocol_version = p.$mcp_protocol_version;
  return out;
}

// Rebuild one event from the field table above. Returns null for any event we
// do not send (exceptions, feedback, resources, prompts, custom events).
// `tools`: a toolRegistry() Map or the advertised definitions; without it every
// tool is 'unknown'. `installId` / `sessionId`: server-generated values only.
export function sanitizeMcpAnalyticsEvent(event, { distinctId, surface, tools, installId = null, sessionId = null } = {}) {
  if (!event || typeof event !== 'object') return null;
  if (!MCP_ANALYTICS_EVENTS.includes(event.event)) return null;
  const id = String(distinctId || '');
  if (!(LIC_ID.test(id) || INSTALL_ID.test(id))) return null;
  const registry = tools instanceof Map ? tools : toolRegistry(tools);
  const p = event.properties && typeof event.properties === 'object' ? event.properties : {};
  const out = {};
  let name = event.event;
  if (event.event !== '$mcp_initialize') {
    const raw = typeof p.$mcp_tool_name === 'string' ? p.$mcp_tool_name : '';
    const declared = registry.get(raw);
    if (declared instanceof Set) {
      out.$mcp_tool_name = raw;
      if (Array.isArray(p.$mcp_input_keys)) {
        out.$mcp_input_keys = p.$mcp_input_keys.slice(0, 50).map((k) => (typeof k === 'string' && declared.has(k) ? k : '[redacted]'));
      }
    } else {
      out.$mcp_tool_name = 'unknown';
      name = '$mcp_unknown_tool';
    }
    const ms = p.$mcp_duration_ms;
    if (Number.isFinite(ms) && ms >= 0 && ms <= MAX_DURATION_MS) out.$mcp_duration_ms = Math.round(ms);
    out.$mcp_is_error = p.$mcp_is_error === true;
    if (out.$mcp_is_error) {
      out.$mcp_error_type = ERROR_TYPES.includes(p.$mcp_error_type) ? p.$mcp_error_type : 'Error';
      const status = p.$mcp_error_status;
      if (Number.isSafeInteger(status) && Math.abs(status) <= 99999) out.$mcp_error_status = status;
    }
  }
  Object.assign(out, pinnedLabels(p));
  out.$mcp_source = 'posthog_mcp_analytics';
  out.$mcp_interface = 'mcp';
  if (typeof sessionId === 'string' && SERVER_SESSION_ID.test(sessionId)) out.$session_id = sessionId;
  if (typeof installId === 'string' && INSTALL_ID.test(installId)) out.install_id = installId;
  out.surface = surface === 'hosted' ? 'hosted' : 'npm';
  const sanitized = { event: name, distinct_id: id, properties: out, timestamp: new Date().toISOString(), type: 'capture' };
  if (event.options && typeof event.options === 'object') {
    const { process_person_profile: ppp } = event.options;
    if (typeof ppp === 'boolean') sanitized.options = { process_person_profile: ppp };
  }
  return sanitized;
}

// ── Account preference ──────────────────────────────────────────────────────
// Signed in: capture only once app-account has said the account allows it, so
// an opted-out account sends nothing even before the first lookup returns.
// Signed out: env opt-outs only. Re-read every 10 minutes.
const PREF_TTL_MS = 10 * 60 * 1000;
const PREF_TIMEOUT_MS = 3000;
let _pref = { key: null, allowed: null, at: 0, inflight: null };

export async function fetchAccountAnalyticsPreference({ functionsBase, licenseKey, fetchImpl = globalThis.fetch }) {
  try {
    const response = await fetchImpl(`${functionsBase}/app-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-license-key': licenseKey },
      body: JSON.stringify({ action: 'notification_prefs' }),
      signal: AbortSignal.timeout(PREF_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = await response.json();
    // An older backend that does not know the field: treat as the default (on).
    if (typeof body?.mcpAnalytics === 'boolean') return body.mcpAnalytics;
    return typeof body?.ownerActivityEmail === 'boolean' ? true : null;
  } catch {
    return null;
  }
}

export function accountAllowsAnalytics({ licenseKey, functionsBase, fetchImpl, now = Date.now() } = {}) {
  if (!licenseKey) return true;
  if (_pref.key !== licenseKey) _pref = { key: licenseKey, allowed: null, at: 0, inflight: null };
  const stale = now - _pref.at > PREF_TTL_MS;
  // Past the TTL the cached answer no longer counts: stay off until a fresh read succeeds.
  if (stale && _pref.at !== 0) _pref.allowed = false;
  if (!_pref.inflight && stale && functionsBase) {
    const key = licenseKey;
    _pref.inflight = fetchAccountAnalyticsPreference({ functionsBase, licenseKey, fetchImpl }).then((allowed) => {
      if (_pref.key !== key) return;
      // A failed read counts as OFF and does not restart the TTL, so the next
      // call retries instead of trusting a stale "on" for another 10 minutes.
      if (allowed === null) {
        _pref.allowed = false;
      } else {
        _pref.allowed = allowed;
        _pref.at = Date.now();
      }
      _pref.inflight = null;
    });
  }
  return _pref.allowed === true;
}

export function _waitForPreference() { return _pref.inflight || Promise.resolve(); }
export function _resetPreference() { _pref = { key: null, allowed: null, at: 0, inflight: null }; }

// ── First-run notice ────────────────────────────────────────────────────────
export const ANALYTICS_NOTICE = '[pincushion] Anonymous MCP usage analytics are on (tool names, timing, errors; never arguments, URLs or pin text). Opt out: PINCUSHION_TELEMETRY=0 or the account setting. https://www.pincushion.io/privacy#mcp-analytics';

export function analyticsNoticePath() {
  return process.env.PINCUSHION_ANALYTICS_NOTICE_FILE || join(homedir(), '.pincushion', 'analytics-notice-shown');
}

// One stderr line, once per machine. Never stdout: that is the MCP transport.
export function showAnalyticsNoticeOnce({ file = analyticsNoticePath(), write = (line) => process.stderr.write(line + '\n') } = {}) {
  try {
    if (telemetryDisabled() || existsSync(file)) return false;
    write(ANALYTICS_NOTICE);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, new Date().toISOString() + '\n', { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

// ── Instrumentation ─────────────────────────────────────────────────────────
// The SDK options that inject arguments into tool schemas or capture user text
// are all off: no `context`, no conversation id, no model parameter, no
// virtual tools, no exception events. Only the allowlist leaves the machine.
export const INSTRUMENT_OPTIONS = Object.freeze({
  context: false,
  enableConversationId: false,
  captureModel: false,
  reportMissing: false,
  collectFeedback: false,
  enableExceptionAutocapture: false,
  sendToolsListEvent: false,
});

let _analytics = null;
// One session id per server process, generated here: a session id carried by
// the client or derived by the SDK is never forwarded.
const PROCESS_SESSION_ID = `ses_${randomUUID()}`;

// The tool registry, read from the server's own tools/list handler before
// instrument() wraps it. No handler or a failed read leaves the registry
// empty, so every tool is reported as 'unknown' (fails closed).
export async function readServerToolRegistry(server) {
  try {
    const handler = server?._requestHandlers?.get?.('tools/list');
    if (typeof handler !== 'function') return new Map();
    const result = await handler({ method: 'tools/list', params: {} }, { signal: new AbortController().signal });
    return toolRegistry(result?.tools);
  } catch {
    return new Map();
  }
}

// @posthog/mcp learns a tool's declared argument names only from a tools/list
// that passes through its wrapped handler on this session. A client that calls
// a tool without listing first (cached listing, resumed session) would have
// every key reported as '[redacted]', declared ones included. Running the
// wrapped listing handler once seeds those schemas. It sends no event
// (sendToolsListEvent is off) and never widens what is recorded: undeclared
// names are still redacted by the library and by the sanitizer.
export async function primeInstrumentedToolSchemas(server) {
  try {
    const handler = server?._requestHandlers?.get?.('tools/list');
    if (typeof handler === 'function') await handler({ method: 'tools/list', params: {} }, { signal: new AbortController().signal });
  } catch { /* unprimed keys are redacted: fails closed */ }
}

// getLicenseKey(): the current cloud key or null. functionsBase: …/functions/v1.
// Loaded lazily and non-fatally, like posthog-node: a missing module leaves
// the transport untouched.
export async function setupMcpAnalytics(server, { getLicenseKey, functionsBase, serverBuild, importImpl = (m) => import(m) } = {}) {
  try {
    if (telemetryDisabled()) return null;
    const posthog = await getPostHogClient();
    if (!posthog) return null;
    const { instrument } = await importImpl('@posthog/mcp');
    const tools = await readServerToolRegistry(server);
    // Start the account lookup now so the first events after boot can pass.
    accountAllowsAnalytics({ licenseKey: getLicenseKey?.() || null, functionsBase });
    const beforeSend = (event) => {
      if (telemetryDisabled()) return null;
      const licenseKey = getLicenseKey?.() || null;
      if (!accountAllowsAnalytics({ licenseKey, functionsBase })) return null;
      const distinctId = licenseKey ? anonymizeDistinctId(licenseKey) : getInstallId();
      return sanitizeMcpAnalyticsEvent(event, { distinctId, surface: 'npm', tools, installId: getInstallId(), sessionId: PROCESS_SESSION_ID });
    };
    const options = { ...INSTRUMENT_OPTIONS, beforeSend, logger: () => {} };
    if (typeof serverBuild === 'string' && /^\d{1,6}(\.\d{1,6}){0,3}$/.test(serverBuild)) options.serverBuild = serverBuild;
    _analytics = instrument(server, posthog, options);
    await primeInstrumentedToolSchemas(server);
    showAnalyticsNoticeOnce();
    return _analytics;
  } catch {
    return null;
  }
}

export async function flushMcpAnalytics() {
  try { if (_analytics) await _analytics.flush(); } catch { /* best-effort */ }
}
