import axios, { AxiosError, AxiosHeaders } from 'axios';

import { OneKeyLocalError } from '../../errors';
import { EOneKeyErrorClassNames } from '../../errors/types/errorTypes';
import { EAppEventBusNames, appEventBus } from '../../eventBus/appEventBus';
import { defaultLogger } from '../../logger/logger';
import platformEnv from '../../platformEnv';
import { memoizee } from '../../utils/cacheUtils';
import {
  markApiAvailabilityIp,
  markApiAvailabilityProxy,
  markApiAvailabilityRoute,
  reportApiAvailabilityError,
  reportApiAvailabilityIpError,
  setAvailabilityIpTableState,
} from '../availabilityMetrics';
import {
  DEFAULT_IP_TABLE_CONFIG,
  IP_TABLE_ADAPTER_FAILOVER_TTL_MS,
  IP_TABLE_DOMAIN_FAILOVER_THRESHOLD,
  IP_TABLE_SNI_BYPASS_THRESHOLD,
  IP_TABLE_SNI_BYPASS_TTL_MS,
} from '../constants/ipTableDefaults';
import { withCustomUAHeaders } from '../customUA';
import { getRequestHeaders } from '../Interceptor';
import requestHelper from '../requestHelper';

import {
  applyRequestOutcome,
  createRequestOutcomeState,
  nextIpTableRequestSequence,
} from './ipTableRequestOutcome';
import { isSniFailClosedError } from './sniFailClosedError';
import { redactIpLiterals, safeSniLogValue } from './sniLogRedaction';
import {
  isProxyActiveForUrl,
  isSniSupported,
  isSniUploadFileSupported,
  sniRequest,
  sniUploadFile,
} from './sniRequest';
import {
  raceSniRequestWithAbort,
  throwIfSniRequestAborted,
} from './sniRequestAbort';
import { getSniRequestErrorCode } from './sniRequestQaUtils';

import type { IIpTableRequestOutcomeState } from './ipTableRequestOutcome';
import type {
  IAvailabilityIpTableState,
  IAvailabilityRoute,
} from '../availabilityMetrics';
import type {
  IIpTableRemoteConfig,
  ISniRequestOptions,
  ISniResponse,
} from '../types/ipTable';
import type {
  AxiosAdapter,
  AxiosRequestConfig,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';

/**
 * Debug logging helper - only logs in development mode
 */
const debugLog = (..._args: any[]) => {
  // Intentionally no-op. Production diagnostics must go through defaultLogger.
};
const debugWarn = (..._args: any[]) => {
  // Intentionally no-op. Production diagnostics must go through defaultLogger.
};
const debugError = (..._args: any[]) => {
  // Intentionally no-op. Production diagnostics must go through defaultLogger.
};

type IpTableLogLevel = 'info' | 'warn' | 'error';

function hashForLog(value: string | null | undefined): string {
  if (!value) return 'none';
  let hash = 0x81_1c_9d_c5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function getSniLogPlatform(): string {
  if (platformEnv.isNativeIOS) return 'ios';
  if (platformEnv.isNativeAndroid) return 'android';
  if (platformEnv.isDesktop) return 'desktop';
  if (platformEnv.isExtension) return 'extension';
  if (platformEnv.isRuntimeBrowser) return 'web';
  return 'unknown';
}

function getErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return 'none';
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatLogEvent(
  event: string,
  fields: Record<string, unknown> = {},
): string {
  return Object.entries({ event, ...fields })
    .map(([key, value]) => `${key}=${safeSniLogValue(value)}`)
    .join(' ');
}

function logIpTableEvent(
  level: IpTableLogLevel,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const info = `[IpTableAdapter] ${formatLogEvent(event, fields)}`;
  if (level === 'error') {
    defaultLogger.ipTable.request.error({ info });
  } else if (level === 'warn') {
    defaultLogger.ipTable.request.warn({ info });
  } else {
    defaultLogger.ipTable.request.info({ info });
  }
}

/**
 * Request failure callback parameters
 */
export interface IRequestFailureParams {
  /** Root domain (e.g., "onekey.so") */
  domain: string;
  /** 'ip' for SNI request failure, 'domain' for direct domain request failure */
  requestType: 'ip' | 'domain';
  /** IP address for SNI request, or hostname for domain request */
  target: string;
  /** Error message */
  error: string;
  /** Runtime-local sequence allocated when handed to the transport */
  requestSequence: number;
}

let reportRequestFailureCallback:
  | ((params: IRequestFailureParams) => void)
  | null = null;

/**
 * Request success callback parameters. Successes must flow to the service so
 * its consecutive-failure counters reset on real recovery instead of only
 * ever incrementing.
 */
export interface IRequestSuccessParams {
  domain: string;
  requestType: 'ip' | 'domain';
  target: string;
  /** Runtime-local sequence allocated when handed to the transport */
  requestSequence: number;
}

let reportRequestSuccessCallback:
  | ((params: IRequestSuccessParams) => void)
  | null = null;

export function setReportRequestSuccessCallback(
  callback: (params: IRequestSuccessParams) => void,
) {
  reportRequestSuccessCallback = callback;
}

export function reportIpTableRequestSuccess(
  params: IRequestSuccessParams,
): void {
  reportRequestSuccessCallback?.(params);
}

export function reportIpTableRequestFailure(
  params: IRequestFailureParams,
): void {
  reportRequestFailureCallback?.(params);
}

/**
 * Once a request has been handed to the SNI transport it may have reached
 * the server even when we got no usable response back. Re-sending it over
 * the domain is only allowed for the explicit read-method fallback policy.
 * A final native error code cannot prove that an earlier attempt sent nothing.
 */
const IDEMPOTENT_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function canFallbackAfterSniStarted(method: string): boolean {
  return IDEMPOTENT_HTTP_METHODS.has(method.toUpperCase());
}

// A TLS failure on the pinned IP says that route is broken, not that the
// domain route is unsafe: the domain request validates the certificate for
// the same hostname again, so retrying there is no weaker than having no IP
// Table at all. It stays restricted to idempotent methods because only iOS
// maps this code to a handshake-stage error; Android reports any SSLException
// with it, including one raised after the body was written. Certificate and
// security-policy failures keep failing closed.
const SNI_FAIL_CLOSED_RETRYABLE_CODES = new Set(['SNI_TLS_FAILED']);

function canFallbackAfterFailClosedError(
  method: string,
  error: unknown,
): boolean {
  return (
    SNI_FAIL_CLOSED_RETRYABLE_CODES.has(getSniRequestErrorCode(error)) &&
    IDEMPOTENT_HTTP_METHODS.has(method.toUpperCase())
  );
}

// Fail-closed codes that still describe the health of the selected IP.
// Android and desktop report a response cut off mid-body as
// SNI_RESPONSE_FAILED; the same code also covers the 10 MB body cap, which no
// API response comes near. The rest are local (config, resource limit),
// policy or cancellation outcomes.
const SNI_FAIL_CLOSED_IP_HEALTH_CODES = new Set([
  'SNI_TLS_FAILED',
  'SNI_CERT_FAILED',
  'SNI_RESPONSE_FAILED',
]);

function countsAgainstSelectedIp(error: unknown): boolean {
  return (
    !isSniFailClosedError(error) ||
    SNI_FAIL_CLOSED_IP_HEALTH_CODES.has(getSniRequestErrorCode(error))
  );
}

const SNI_TIMEOUT_ERROR_CODES = new Set(['SNI_TIMEOUT', 'SNI_REQUEST_TIMEOUT']);

/**
 * Callers must never observe the IP Table. An SNI failure that cannot be
 * retried over the domain surfaces as the AxiosError the domain request itself
 * raises, so the global interceptor and every caller handle it as an ordinary
 * network failure instead of leaking native transport text. Cancellations keep
 * their own contract. The native error stays on `cause` for diagnostics.
 */
function toDomainShapedError(
  error: unknown,
  config: InternalAxiosRequestConfig,
): unknown {
  const code = getSniRequestErrorCode(error);
  if (code === 'SNI_CANCELLED') {
    return error;
  }
  const shaped = SNI_TIMEOUT_ERROR_CODES.has(code)
    ? new AxiosError(
        config.timeout
          ? `timeout of ${config.timeout}ms exceeded`
          : 'timeout exceeded',
        AxiosError.ECONNABORTED,
        config,
      )
    : new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
  if (error instanceof Error) {
    shaped.cause = error;
  }
  return shaped;
}

/**
 * Extract root domain from hostname
 * Example: wallet.example.com -> example.com
 * Example: api.example.so -> example.so
 */
function extractRootDomain(hostname: string): string {
  const parts = hostname.split('.');
  if (parts.length >= 2) {
    return parts.slice(-2).join('.');
  }
  return hostname;
}

/**
 * Domains that should use the current API environment's IP configuration
 * These domains don't have their own IP Table config, but share the same
 * infrastructure as the main API domains (onekeycn.com/onekeytest.com)
 */
const SHARED_IP_DOMAINS = new Set(['onekey.so']);

/**
 * Get the mapped domain for IP lookup
 * For domains in SHARED_IP_DOMAINS, use the current API environment's domain
 */
export async function getMappedDomainForIpLookup(
  rootDomain: string,
): Promise<string | null> {
  if (!SHARED_IP_DOMAINS.has(rootDomain)) {
    return null;
  }

  try {
    const { getEndpointsMap } = await import('../../config/endpointsMap');
    const { ONEKEY_API_HOST, ONEKEY_TEST_API_HOST } =
      await import('../../config/appConfig');
    const endpointsMap = await getEndpointsMap();
    const isTestEnv = endpointsMap.wallet?.includes(ONEKEY_TEST_API_HOST);
    return isTestEnv ? ONEKEY_TEST_API_HOST : ONEKEY_API_HOST;
  } catch {
    return null;
  }
}

// getSelectedIpForHostInternal is a hoisted function declaration, so wiring
// the memoized wrapper up here (before the fail-open helpers that clear its
// cache) is safe at module-evaluation time.
const getSelectedIpForHost = memoizee(getSelectedIpForHostInternal, {
  promise: true,
  maxAge: 5000, // 5 seconds cache
  max: 100, // Max 100 hostname cached
  primitive: true, // hostname is a string primitive, use simple equality check
});

// ========== Fail-open on domain network failures ==========
//
// When real requests on the direct domain keep failing at the transport
// level (timeouts, resets — NOT HTTP error responses or cancellations), the
// adapter opens a time-boxed window during which hosts of that root domain
// resolve to a fallback IP (runtime last-best IP when available, builtin
// config otherwise). Native main reads the active table through bg; until that
// provider is ready it keeps using the domain rather than unverified builtins.
// The request that trips the threshold is never replayed — only subsequent
// requests take the fail-open route — and once a request has been handed to
// the SNI transport, falling back to the domain (which re-sends it) is
// restricted to the explicit read-method fallback policy; see
// canFallbackAfterSniStarted.

interface IAdapterFailoverState {
  /**
   * Per-hostname request outcome state (consecutive transport failures + newest
   * applied outcome ordered by runtime request sequence). Entries persist across
   * successes so a late-arriving old failure can always be recognized as
   * stale — deleting them would lose the ordering mark.
   */
  hostFailures: Map<string, IIpTableRequestOutcomeState>;
  failOpenUntil: number;
  /**
   * Hostnames keeping the root-domain circuit open, mapped to the latest
   * failure sequence that left each hostname at or above the threshold.
   */
  activatedHostSequences: Map<string, number>;
  /** Rotates across activations so a dead builtin endpoint is not retried forever */
  fallbackIpIndex: number;
}

function getHostOutcomeState(
  state: IAdapterFailoverState,
  hostname: string,
): IIpTableRequestOutcomeState {
  let entry = state.hostFailures.get(hostname);
  if (!entry) {
    entry = createRequestOutcomeState();
    state.hostFailures.set(hostname, entry);
  }
  return entry;
}

const adapterFailoverStates = new Map<string, IAdapterFailoverState>();

/** IP Table state for availability metrics, from the inputs selection uses. */
const readIpTableAvailabilityState = memoizee(
  async (): Promise<IAvailabilityIpTableState> => {
    if (!isSniSupported() || !(await shouldUseIpTable())) return 'disabled';
    const configWithRuntime = await requestHelper.getIpTableConfig();
    if (!configWithRuntime) return 'noConfig';
    return configWithRuntime.runtime?.enabled === false
      ? 'disabled'
      : 'enabled';
  },
  { promise: true, maxAge: 5000 },
);

// The bus relays bg updates to native main, which owns separate memoized state.
appEventBus.on(EAppEventBusNames.IpTableConfigChanged, () => {
  getSelectedIpForHost.clear();
  void readIpTableAvailabilityState.clear();
});

/**
 * Transport-level failure allowlist. Only errors that prove the network path
 * itself is broken may open the circuit. Cancellations (AbortController,
 * axios dedup, page unload) and HTTP error responses must never count: a
 * cancel says nothing about the network, and a response proves it works.
 */
const TRANSPORT_ERROR_CODES = new Set([
  'ERR_NETWORK', // axios v1 generic network failure (xhr/fetch)
  'ECONNABORTED', // axios timeout
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  'SNI_TIMEOUT',
  'SNI_CONNECTION_REFUSED',
  'SNI_DNS_FAILED',
  'SNI_NETWORK_UNREACHABLE',
]);

export function isIpTableTransportError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  if (axios.isCancel(error)) {
    return false;
  }
  if ('response' in error && (error as { response?: unknown }).response) {
    return false;
  }
  if (
    'className' in error &&
    (error as { className?: unknown }).className ===
      EOneKeyErrorClassNames.AxiosNetworkError
  ) {
    return true;
  }
  const code = getErrorCode(error);
  return TRANSPORT_ERROR_CODES.has(code);
}

async function isFailoverDisabledByDevSettings(): Promise<boolean> {
  try {
    const devSettings = await requestHelper.getDevSettingsPersistAtom();
    return !!devSettings.settings?.disableIpTableFailover;
  } catch {
    // Default to enabled when dev settings are unreadable.
    return false;
  }
}

function getFailoverState(lookupDomain: string): IAdapterFailoverState {
  let state = adapterFailoverStates.get(lookupDomain);
  if (!state) {
    state = {
      hostFailures: new Map(),
      failOpenUntil: 0,
      activatedHostSequences: new Map(),
      fallbackIpIndex: -1,
    };
    adapterFailoverStates.set(lookupDomain, state);
  }
  return state;
}

function isFailoverActive(lookupDomain: string): boolean {
  const state = adapterFailoverStates.get(lookupDomain);
  return Boolean(state && state.failOpenUntil > Date.now());
}

function deactivateFailover(lookupDomain: string, cause: string): void {
  const state = adapterFailoverStates.get(lookupDomain);
  if (!state) {
    return;
  }
  if (state.failOpenUntil > Date.now()) {
    logIpTableEvent('info', 'adapter_failover_deactivated', {
      lookupDomain,
      cause,
    });
    defaultLogger.ipTable.metrics.adapterFailover({
      lookupDomain,
      action: 'deactivated',
    });
  }
  // Reset unresolved failures but preserve each hostname's latest success
  // sequence: clearing entries would let failures from requests started
  // before recovery re-apply on fresh entries and reopen a circuit that the
  // link already proved healthy.
  state.hostFailures.forEach((entry) => {
    entry.failureSequences.clear();
    entry.consecutiveFailures = 0;
  });
  state.failOpenUntil = 0;
  state.activatedHostSequences.clear();
  getSelectedIpForHost.clear();
}

async function resolveFailoverLookupDomain(
  rootDomain: string,
): Promise<string> {
  const mappedDomain = await getMappedDomainForIpLookup(rootDomain);
  return mappedDomain || rootDomain;
}

async function recordDomainRequestOutcome(options: {
  rootDomain: string;
  hostname: string;
  ok: boolean;
  /** Runtime-local sequence allocated when handed to the transport */
  requestSequence: number;
  error?: unknown;
}): Promise<void> {
  const { rootDomain, hostname, ok, requestSequence, error } = options;
  const lookupDomain = await resolveFailoverLookupDomain(rootDomain);
  const state = getFailoverState(lookupDomain);

  // Both success and failure go through the same request-sequence-ordered
  // state. A success removes all failures no later than itself while keeping
  // later-request failures, so completion order cannot change the count.
  const outcomeState = getHostOutcomeState(state, hostname);

  if (ok) {
    const applied = applyRequestOutcome(outcomeState, {
      ok: true,
      requestSequence,
    });
    const activationSequence = state.activatedHostSequences.get(hostname);
    // A success can either prove this hostname recovered after its own
    // activation, or arrive late and reveal that its activating failures were
    // not consecutive in request order. In both cases, retire only this
    // hostname once its unresolved failures fall below the threshold. Other
    // activated hostnames under the same root domain must keep the circuit
    // open until they independently recover or reconcile.
    if (
      applied === 'applied' &&
      state.failOpenUntil > Date.now() &&
      activationSequence !== undefined &&
      outcomeState.consecutiveFailures < IP_TABLE_DOMAIN_FAILOVER_THRESHOLD
    ) {
      state.activatedHostSequences.delete(hostname);
      if (state.activatedHostSequences.size === 0) {
        deactivateFailover(
          lookupDomain,
          requestSequence > activationSequence
            ? 'domain_recovered'
            : 'failure_sequence_reconciled',
        );
      }
    }
    return;
  }

  if (!isIpTableTransportError(error)) {
    return;
  }
  if (await isFailoverDisabledByDevSettings()) {
    return;
  }

  if (
    applyRequestOutcome(outcomeState, { ok: false, requestSequence }) ===
    'stale'
  ) {
    return;
  }

  if (outcomeState.consecutiveFailures >= IP_TABLE_DOMAIN_FAILOVER_THRESHOLD) {
    const now = Date.now();
    state.activatedHostSequences.set(hostname, requestSequence);
    if (state.failOpenUntil <= now) {
      state.failOpenUntil = now + IP_TABLE_ADAPTER_FAILOVER_TTL_MS;
      state.fallbackIpIndex += 1;
      getSelectedIpForHost.clear();
      logIpTableEvent('warn', 'adapter_failover_activated', {
        lookupDomain,
        hostname,
        consecutiveNetworkFailures: outcomeState.consecutiveFailures,
        ttlMs: IP_TABLE_ADAPTER_FAILOVER_TTL_MS,
      });
      defaultLogger.ipTable.metrics.adapterFailover({
        lookupDomain,
        action: 'activated',
      });
    }
  }
}

function getFailoverFallbackIp(
  lookupDomain: string,
  config: IIpTableRemoteConfig = DEFAULT_IP_TABLE_CONFIG,
): string | null {
  const endpoints = config.domains[lookupDomain]?.endpoints;
  if (!endpoints || endpoints.length === 0) {
    return null;
  }
  const state = getFailoverState(lookupDomain);
  return endpoints[state.fallbackIpIndex % endpoints.length].ip;
}

/**
 * Resolve the fail-open IP for a lookup domain when the circuit is open.
 * Prefers the last-best IP measured by the background speed test when a
 * runtime is available. Honors the kill switch immediately: flipping
 * `disableIpTableFailover` while a circuit is open clears the state instead
 * of waiting for the TTL to expire.
 */
async function getActiveFailoverIp(
  lookupDomain: string,
  runtimeLastBestIp: string | undefined,
  config?: IIpTableRemoteConfig,
): Promise<string | null> {
  if (!isFailoverActive(lookupDomain)) {
    return null;
  }
  if (await isFailoverDisabledByDevSettings()) {
    deactivateFailover(lookupDomain, 'kill_switch');
    return null;
  }
  const endorsedLastBestIp =
    !config ||
    config.domains[lookupDomain]?.endpoints.some(
      (endpoint) => endpoint.ip === runtimeLastBestIp,
    )
      ? runtimeLastBestIp
      : undefined;
  return endorsedLastBestIp || getFailoverFallbackIp(lookupDomain, config);
}

// ========== Step aside on SNI failures ==========
//
// The fail-open circuit above in the opposite direction. When real requests
// on the selected IP keep failing, requests of that root domain skip the SNI
// transport for a short window and go over the domain, as if no IP were
// selected: idempotent requests stop paying for a doomed attempt first and
// non-idempotent ones — which cannot be replayed — stop failing outright.
// After the window only idempotent requests may probe the IP again, so a
// non-idempotent request never meets an IP that has not proven itself.
// A domain failure hands requests back to the IP: with both routes down the
// window buys nothing, and users whose domain route is the broken one must
// get the IP back the moment it works. Which route wins follows the newest
// outcome by request sequence — an IP failure behind the window or a request
// routed around the IP — so arrival order never decides it.

interface ISniBypassState {
  /**
   * Kept across recoveries like the fail-open entries above: dropping it
   * would let failures from requests started before a success count again.
   */
  outcomes: IIpTableRequestOutcomeState;
  bypassUntil: number;
  /** Set on activation; cleared by the first SNI success */
  halfOpen: boolean;
  /** Request sequence of the newest IP failure that opened or extended the window */
  openedBySequence: number;
  /** Newest outcome of a request routed around the IP, by request sequence */
  domainOutcome: { requestSequence: number; ok: boolean };
}

// Keyed by root domain and IP: a new selection is a new route with a clean
// record, and late outcomes of the previous one cannot disturb it.
const sniBypassStates = new Map<string, ISniBypassState>();

function getSniBypassKey(rootDomain: string, ip: string): string {
  return `${rootDomain}|${ip}`;
}

// A domain failure newer than every IP failure behind the window.
function isDomainFailingInSniBypass(state: ISniBypassState): boolean {
  return (
    !state.domainOutcome.ok &&
    state.domainOutcome.requestSequence > state.openedBySequence
  );
}

function shouldBypassSni(
  rootDomain: string,
  ip: string,
  method: string,
): boolean {
  const state = sniBypassStates.get(getSniBypassKey(rootDomain, ip));
  if (!state || isDomainFailingInSniBypass(state)) {
    return false;
  }
  if (state.bypassUntil > Date.now()) {
    return true;
  }
  return state.halfOpen && !IDEMPOTENT_HTTP_METHODS.has(method);
}

function clearSniBypass(rootDomain: string, ip: string, cause: string): void {
  const state = sniBypassStates.get(getSniBypassKey(rootDomain, ip));
  if (!state?.halfOpen) {
    return;
  }
  state.bypassUntil = 0;
  state.halfOpen = false;
  logIpTableEvent('info', 'sni_bypass_deactivated', {
    rootDomain,
    ipHash: hashForLog(ip),
    cause,
  });
}

async function recordSniRequestOutcome(options: {
  rootDomain: string;
  ip: string;
  ok: boolean;
  requestSequence: number;
}): Promise<void> {
  const { rootDomain, ip, ok, requestSequence } = options;
  // Like the fail-open circuit, failures are not recorded while the kill
  // switch is on. Reading it first also leaves no await between recording a
  // failure and opening the window, so a newer success cannot be overwritten.
  if (!ok && (await isFailoverDisabledByDevSettings())) {
    return;
  }
  const key = getSniBypassKey(rootDomain, ip);
  let state = sniBypassStates.get(key);
  if (!state) {
    state = {
      outcomes: createRequestOutcomeState(),
      bypassUntil: 0,
      halfOpen: false,
      openedBySequence: 0,
      domainOutcome: { requestSequence: 0, ok: true },
    };
    sniBypassStates.set(key, state);
  }

  if (
    applyRequestOutcome(state.outcomes, { ok, requestSequence }) === 'stale'
  ) {
    return;
  }
  if (ok) {
    if (state.outcomes.consecutiveFailures < IP_TABLE_SNI_BYPASS_THRESHOLD) {
      clearSniBypass(rootDomain, ip, 'ip_recovered');
    }
    return;
  }

  const thresholdReached =
    state.outcomes.consecutiveFailures >= IP_TABLE_SNI_BYPASS_THRESHOLD;
  // A failed probe reopens the window without waiting for the threshold.
  if (!state.halfOpen && !thresholdReached) {
    return;
  }
  const now = Date.now();
  const wasActive =
    state.bypassUntil > now && !isDomainFailingInSniBypass(state);
  state.bypassUntil = now + IP_TABLE_SNI_BYPASS_TTL_MS;
  state.halfOpen = true;
  state.openedBySequence = Math.max(state.openedBySequence, requestSequence);
  if (!wasActive && !isDomainFailingInSniBypass(state)) {
    logIpTableEvent('warn', 'sni_bypass_activated', {
      rootDomain,
      ipHash: hashForLog(ip),
      consecutiveFailures: state.outcomes.consecutiveFailures,
      ttlMs: IP_TABLE_SNI_BYPASS_TTL_MS,
    });
  }
}

function recordSniBypassDomainOutcome(options: {
  rootDomain: string;
  ip: string;
  ok: boolean;
  requestSequence: number;
}): void {
  const { rootDomain, ip, ok, requestSequence } = options;
  const state = sniBypassStates.get(getSniBypassKey(rootDomain, ip));
  if (!state || requestSequence <= state.domainOutcome.requestSequence) {
    return;
  }
  const wasFailing = isDomainFailingInSniBypass(state);
  state.domainOutcome = { requestSequence, ok };
  const failing = isDomainFailingInSniBypass(state);
  if (state.halfOpen && failing !== wasFailing) {
    logIpTableEvent(
      'info',
      failing ? 'sni_bypass_deactivated' : 'sni_bypass_activated',
      {
        rootDomain,
        ipHash: hashForLog(ip),
        cause: failing ? 'domain_failed' : 'domain_recovered',
      },
    );
  }
}

/** Test-only helper: clears both circuits and the selection memo cache. */
export function resetAdapterFailoverStatesForTesting(): void {
  adapterFailoverStates.clear();
  sniBypassStates.clear();
  getSelectedIpForHost.clear();
  void readIpTableAvailabilityState.clear();
}

/**
 * Check if IP Table should be used based on environment and dev settings
 * @returns true if IP Table should be used, false otherwise
 */
async function shouldUseIpTable(): Promise<boolean> {
  const defaultEnabled = true;
  try {
    const devSettings = await requestHelper.getDevSettingsPersistAtom();

    const disabledInProd = !!devSettings.settings?.disableIpTableInProd;
    if (disabledInProd) {
      debugLog(
        `[IpTableAdapter] Dev settings disabled IP Table (disableIpTableInProd)`,
      );
      return false;
    }

    return true;
  } catch (error) {
    debugWarn('[IpTableAdapter] Failed to check IP Table permission:', error);
    defaultLogger.ipTable.request.warn({
      info: redactIpLiterals(
        `[IpTableAdapter] Failed to check IP Table permission: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      ),
    });
    return defaultEnabled;
  }
}

/**
 * Internal implementation of IP selection logic
 * This function is memoized for performance optimization
 *
 * Selection priority:
 * 1. runtime.selections[domain] - User selected IP or explicit domain choice (empty string)
 * 2. Strict mode fallback - First IP from config.domains[domain].endpoints (if forceIpTableStrict enabled)
 * 3. null - Use original axios adapter (domain request)
 *
 * @returns IP address if found and enabled, null otherwise (empty string in selections means use domain directly)
 */
async function getSelectedIpForHostInternal(
  hostname: string,
): Promise<string | null> {
  const rootDomain = extractRootDomain(hostname);
  try {
    // Check environment-based permission first
    const hasPermission = await shouldUseIpTable();
    if (!hasPermission) {
      debugLog('[IpTableAdapter] IP Table disabled by dev settings');
      logIpTableEvent('info', 'iptable_selection', {
        hostname,
        rootDomain,
        lookupDomain: rootDomain,
        mapped: false,
        strictMode: false,
        runtimeEnabled: false,
        decision: 'disabled',
      });
      return null;
    }

    const configWithRuntime = await requestHelper.getIpTableConfig();

    // Check if config exists and is enabled
    if (!configWithRuntime || configWithRuntime.runtime?.enabled === false) {
      // Native main cannot know which builtins a persisted table revoked until
      // bg is ready. runtime.enabled === false also forbids fail-open.
      if (
        !configWithRuntime &&
        !(
          platformEnv.isNativeMainThread &&
          platformEnv.enableNativeBackgroundThread
        )
      ) {
        const lookupDomain = await resolveFailoverLookupDomain(rootDomain);
        const failoverIp = await getActiveFailoverIp(lookupDomain, undefined);
        if (failoverIp) {
          logIpTableEvent('warn', 'iptable_selection', {
            hostname,
            rootDomain,
            lookupDomain,
            mapped: lookupDomain !== rootDomain,
            strictMode: false,
            runtimeEnabled: false,
            decision: 'fail_open',
            selectedIpHash: hashForLog(failoverIp),
          });
          return failoverIp;
        }
      }
      logIpTableEvent('info', 'iptable_selection', {
        hostname,
        rootDomain,
        lookupDomain: rootDomain,
        mapped: false,
        strictMode: false,
        runtimeEnabled: configWithRuntime?.runtime?.enabled === true,
        decision: configWithRuntime ? 'disabled' : 'no_config',
      });
      return null;
    }

    const { config, runtime } = configWithRuntime;

    // For shared IP domains (e.g., onekey.so), use the current API environment's domain
    const mappedDomain = await getMappedDomainForIpLookup(rootDomain);
    const lookupDomain = mappedDomain || rootDomain;

    if (mappedDomain) {
      debugLog(
        `[IpTableAdapter] Mapped domain for IP lookup: ${rootDomain} -> ${mappedDomain}`,
      );
    }

    // Check strict mode first
    const devSettings = await requestHelper.getDevSettingsPersistAtom();
    const strictMode = devSettings?.settings?.forceIpTableStrict;

    // First, try to get selected IP from runtime.selections
    const selectedIp = runtime?.selections[lookupDomain];

    // If selectedIp exists (not undefined), use it
    if (
      selectedIp &&
      config.domains[lookupDomain]?.endpoints.some(
        (endpoint) => endpoint.ip === selectedIp,
      )
    ) {
      debugLog(
        `[IpTableAdapter] Using selected IP from runtime: ${lookupDomain} -> ${selectedIp}`,
      );
      logIpTableEvent('info', 'iptable_selection', {
        hostname,
        rootDomain,
        lookupDomain,
        mapped: Boolean(mappedDomain),
        strictMode: Boolean(strictMode),
        runtimeEnabled: runtime?.enabled !== false,
        decision: 'selected_ip',
        selectedIpHash: hashForLog(selectedIp),
      });
      return selectedIp;
    }

    // Empty string means explicitly use domain (not IP)
    // In strict mode, override this and use fallback IP from config
    if (selectedIp === '') {
      if (!strictMode) {
        const failoverIp = await getActiveFailoverIp(
          lookupDomain,
          runtime?.lastBestIp?.[lookupDomain],
          config,
        );
        if (failoverIp) {
          logIpTableEvent('warn', 'iptable_selection', {
            hostname,
            rootDomain,
            lookupDomain,
            mapped: Boolean(mappedDomain),
            strictMode: false,
            runtimeEnabled: runtime?.enabled !== false,
            decision: 'fail_open',
            selectedIpHash: hashForLog(failoverIp),
          });
          return failoverIp;
        }
        debugLog(
          `[IpTableAdapter] Explicitly using domain for: ${lookupDomain}`,
        );
        logIpTableEvent('info', 'iptable_selection', {
          hostname,
          rootDomain,
          lookupDomain,
          mapped: Boolean(mappedDomain),
          strictMode: false,
          runtimeEnabled: runtime?.enabled !== false,
          decision: 'domain',
        });
        return null;
      }
      debugLog(
        `[IpTableAdapter] Strict mode: overriding domain choice for ${lookupDomain}`,
      );
      // Fall through to strict mode fallback logic below
    }

    // If no selection (or strict mode overriding domain choice), fallback to first available IP from config
    if (strictMode && config.domains[lookupDomain]) {
      const endpoints = config.domains[lookupDomain].endpoints;
      if (endpoints && endpoints.length > 0) {
        const fallbackIp = endpoints[0].ip;
        logIpTableEvent('info', 'iptable_selection', {
          hostname,
          rootDomain,
          lookupDomain,
          mapped: Boolean(mappedDomain),
          strictMode: true,
          runtimeEnabled: runtime?.enabled !== false,
          decision: 'strict_fallback',
          selectedIpHash: hashForLog(fallbackIp),
        });
        return fallbackIp;
      }
    }

    const noSelectionFailoverIp = await getActiveFailoverIp(
      lookupDomain,
      runtime?.lastBestIp?.[lookupDomain],
      config,
    );
    if (noSelectionFailoverIp) {
      logIpTableEvent('warn', 'iptable_selection', {
        hostname,
        rootDomain,
        lookupDomain,
        mapped: Boolean(mappedDomain),
        strictMode: Boolean(strictMode),
        runtimeEnabled: runtime?.enabled !== false,
        decision: 'fail_open',
        selectedIpHash: hashForLog(noSelectionFailoverIp),
      });
      return noSelectionFailoverIp;
    }

    logIpTableEvent('info', 'iptable_selection', {
      hostname,
      rootDomain,
      lookupDomain,
      mapped: Boolean(mappedDomain),
      strictMode: Boolean(strictMode),
      runtimeEnabled: runtime?.enabled !== false,
      decision: 'domain',
      reason: 'no_selection',
    });
    return null;
  } catch (error) {
    debugWarn('[IpTableAdapter] Failed to get IP table config:', error);
    logIpTableEvent('warn', 'iptable_selection', {
      hostname,
      rootDomain,
      lookupDomain: rootDomain,
      mapped: false,
      strictMode: false,
      runtimeEnabled: 'unknown',
      decision: 'domain',
      reason: 'config_error',
      errorCode: getErrorCode(error),
      errorMessage: getErrorMessage(error),
    });
    defaultLogger.ipTable.request.warn({
      info: redactIpLiterals(
        `[IpTableAdapter] Failed to get IP table config: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      ),
    });
    return null;
  }
}

/**
 * Convert AxiosHeaders to plain object
 */
function axiosHeadersToPlainObject(
  headers: AxiosHeaders | Record<string, string> | undefined,
): Record<string, string> {
  if (!headers) {
    return {};
  }

  if (headers instanceof AxiosHeaders) {
    const plainHeaders: Record<string, string> = {};
    // Check if forEach method exists before calling it
    if (typeof headers.forEach === 'function') {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      headers.forEach((value: any, key: string) => {
        if (typeof value === 'string') {
          plainHeaders[key] = value;
        } else if (value !== undefined) {
          plainHeaders[key] = String(value);
        }
      });
    } else {
      // Fallback: iterate over headers as object
      Object.keys(headers).forEach((key) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        const value = (headers as any)[key];
        if (typeof value === 'string') {
          plainHeaders[key] = value;
        } else if (value !== undefined && value !== null) {
          plainHeaders[key] = String(value);
        }
      });
    }
    return plainHeaders;
  }

  // If it's a plain object, return it directly
  if (typeof headers === 'object') {
    return headers;
  }

  return {};
}

function appendParamsToPath(
  path: string,
  params: InternalAxiosRequestConfig['params'],
): string {
  if (!params) {
    return path;
  }

  const filteredParams: Record<string, string> = {};
  Object.entries(params as Record<string, any>).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      filteredParams[key] = String(value);
    }
  });

  const searchParams = new URLSearchParams(filteredParams);
  const queryString = searchParams.toString();
  if (!queryString) {
    return path;
  }
  return `${path}${path.includes('?') ? '&' : '?'}${queryString}`;
}

function buildRelativeSniPath(
  baseURL: string,
  url: string,
  params: InternalAxiosRequestConfig['params'],
): string {
  const baseUrlObj = new URL(baseURL);
  const basePath = baseUrlObj.pathname.endsWith('/')
    ? baseUrlObj.pathname.slice(0, -1)
    : baseUrlObj.pathname;
  const relativePath = url.startsWith('/') ? url : `/${url}`;
  return appendParamsToPath(basePath + relativePath, params);
}

/**
 * IP Table Axios Adapter
 * Intercepts axios requests and performs direct IP connection with SNI when applicable
 * Falls back to default axios request if IP direct connection is not available or fails
 */
export function createIpTableAdapter(
  _fallbackConfig: AxiosRequestConfig,
): AxiosAdapter {
  // Get the original axios default adapters BEFORE any modification
  // This ensures we capture the platform's native adapters (xhr/http/fetch)
  const originalDefaultAdapters = axios.defaults.adapter;

  debugLog(
    '[IpTableAdapter] Captured original default adapters:',
    originalDefaultAdapters,
  );

  // Helper function to call original adapter and avoid infinite loop
  /**
   * Call the original axios adapter (bypassing IP Table logic)
   *
   * @param options.config - Axios request config
   * @param options.isFallback - If true, this is a fallback request after SNI failure (won't count as domain failure)
   * @param options.sniBypassIp - The selected IP this request is routed around; the domain is its only route
   * @param options.hostname - Hostname for failure reporting (optional)
   * @param options.rootDomain - Root domain for failure reporting (optional)
   */
  const callOriginalAdapter = async (options: {
    config: InternalAxiosRequestConfig;
    isFallback?: boolean;
    sniBypassIp?: string;
    hostname?: string;
    rootDomain?: string;
  }): Promise<AxiosResponse> => {
    const {
      config,
      isFallback = false,
      sniBypassIp,
      hostname,
      rootDomain,
    } = options;
    let route: IAvailabilityRoute = 'domain';
    if (isFallback) {
      route = 'fallback';
    } else if (sniBypassIp) {
      route = 'bypass';
    }
    markApiAvailabilityRoute(config.$oneKeyAvailabilityTiming, route);
    const requestSequence = nextIpTableRequestSequence();
    debugLog('[IpTableAdapter] About to call original adapter...');
    debugLog(
      '[IpTableAdapter] Original adapter type:',
      typeof originalDefaultAdapters,
    );

    try {
      let response: AxiosResponse;

      // If originalDefaultAdapters is a function, call it directly
      if (typeof originalDefaultAdapters === 'function') {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        response = await originalDefaultAdapters(config);
      }
      // If originalDefaultAdapters is an array (axios 1.x style like ["xhr", "http", "fetch"]),
      // we need to use axios internal adapter resolution
      else if (Array.isArray(originalDefaultAdapters)) {
        debugLog(
          '[IpTableAdapter] Original adapter is array, using axios.getAdapter()',
        );

        // Try to use axios.getAdapter() to resolve the adapter array
        if (typeof axios.getAdapter === 'function') {
          const resolvedAdapter = axios.getAdapter(originalDefaultAdapters);
          if (typeof resolvedAdapter === 'function') {
            debugLog('[IpTableAdapter] Successfully resolved adapter function');
            response = await resolvedAdapter(config);
          } else {
            throw new OneKeyLocalError('Unable to resolve adapter function');
          }
        } else {
          // Fallback: Create a new axios instance with the original adapter array
          // This is safe because we're explicitly passing the original adapters
          debugLog(
            '[IpTableAdapter] axios.getAdapter not available, creating temp instance',
          );
          const tempAxios = axios.create({
            adapter: originalDefaultAdapters,
          });

          response = await tempAxios.request(config);
        }
      } else {
        // Last resort: throw error to let caller handle it
        debugError(
          '[IpTableAdapter] Unable to resolve adapter, type:',
          typeof originalDefaultAdapters,
        );
        defaultLogger.ipTable.request.error({
          info: `[IpTableAdapter] Unable to resolve adapter, type: ${typeof originalDefaultAdapters}`,
        });
        throw new OneKeyLocalError(
          'IP Table Adapter: Unable to perform fallback request on this platform',
        );
      }

      if (rootDomain && hostname) {
        // A completed domain request (any HTTP status) proves the network
        // path works for THIS hostname: reset its fail-open counter and
        // notify the service so its health stats reset too.
        await recordDomainRequestOutcome({
          rootDomain,
          hostname,
          ok: true,
          requestSequence,
        });
        if (sniBypassIp) {
          recordSniBypassDomainOutcome({
            rootDomain,
            ip: sniBypassIp,
            ok: true,
            requestSequence,
          });
        }
        if (reportRequestSuccessCallback) {
          reportRequestSuccessCallback({
            domain: rootDomain,
            requestType: 'domain',
            target: hostname,
            requestSequence,
          });
        }
      }

      return response;
    } catch (error) {
      // A rejected promise carrying an HTTP response (validateStatus said
      // no to a 4xx/5xx) still proves the transport path works: reset the
      // counters exactly like a success before surfacing the error, so
      // transport failures separated by healthy responses can never
      // accumulate to the fail-open threshold.
      const httpResponseReceived = Boolean(
        error &&
        typeof error === 'object' &&
        'response' in error &&
        (error as { response?: unknown }).response,
      );

      if (rootDomain && hostname) {
        if (httpResponseReceived) {
          await recordDomainRequestOutcome({
            rootDomain,
            hostname,
            ok: true,
            requestSequence,
          });
          if (reportRequestSuccessCallback) {
            reportRequestSuccessCallback({
              domain: rootDomain,
              requestType: 'domain',
              target: hostname,
              requestSequence,
            });
          }
        } else {
          // Track transport-level failures for adapter fail-open. The
          // failing request itself is never replayed (no double-send of
          // POSTs); only subsequent requests take the fail-open route.
          await recordDomainRequestOutcome({
            rootDomain,
            hostname,
            ok: false,
            requestSequence,
            error,
          });
        }
        // Cancellations say nothing about the domain route.
        if (
          sniBypassIp &&
          (httpResponseReceived || isIpTableTransportError(error))
        ) {
          recordSniBypassDomainOutcome({
            rootDomain,
            ip: sniBypassIp,
            ok: httpResponseReceived,
            requestSequence,
          });
        }
      }

      // Only report domain failures if this is NOT a fallback request, and
      // only for transport-level failures: HTTP responses prove the network
      // path works and cancellations say nothing about it, so neither may
      // drive the service's failover/speed-test counters.
      if (
        !isFallback &&
        hostname &&
        rootDomain &&
        reportRequestFailureCallback &&
        isIpTableTransportError(error)
      ) {
        debugLog(
          `[IpTableAdapter] Domain request failed (not fallback): ${hostname}`,
        );
        reportRequestFailureCallback({
          domain: rootDomain,
          requestType: 'domain',
          target: hostname,
          error: error instanceof Error ? error.message : String(error),
          requestSequence,
        });
      }

      throw error;
    }
  };

  const ipTableAdapter = async (config: InternalAxiosRequestConfig) => {
    // Every route taken below overwrites this.
    markApiAvailabilityRoute(config.$oneKeyAvailabilityTiming, 'none');
    if (config.$oneKeyAvailabilityTiming) {
      // Read on every route: proxy-on requests never reach IP selection.
      void readIpTableAvailabilityState().then(
        setAvailabilityIpTableState,
        () => undefined,
      );
    }
    throwIfSniRequestAborted(config.signal);
    const sniSupported = isSniSupported();
    // Check if SNI is supported on current platform
    if (!sniSupported) {
      debugLog(
        '[IpTableAdapter] SNI not supported, using fallback for:',
        config.url,
      );

      // This is a direct domain request (not a fallback from SNI failure)
      // We need to extract hostname for failure reporting
      const url = config.url || '';
      let hostname: string | null = null;
      try {
        if (url.startsWith('http://') || url.startsWith('https://')) {
          hostname = new URL(url).hostname;
        } else if (config.baseURL) {
          hostname = new URL(config.baseURL).hostname;
        }
      } catch {
        // Ignore parsing errors for reporting
      }

      const rootDomain = hostname ? extractRootDomain(hostname) : undefined;
      logIpTableEvent('info', 'sni_preflight_decision', {
        platform: getSniLogPlatform(),
        hostname: hostname ?? 'none',
        rootDomain: rootDomain ?? 'none',
        method: (config.method || 'GET').toUpperCase(),
        sniSupported: false,
        proxyActive: 'skipped',
        decision: 'fallback',
        fallbackReason: 'sni_unsupported',
      });

      return callOriginalAdapter({
        config,
        isFallback: false,
        hostname: hostname || undefined,
        rootDomain,
      });
    }

    // Parse URL to extract hostname
    const url = config.url || '';
    let hostname: string | null = null;

    try {
      // Handle full URL
      if (url.startsWith('http://') || url.startsWith('https://')) {
        const urlObj = new URL(url);
        hostname = urlObj.hostname;
      }
      // Handle relative URL with baseURL
      else if (config.baseURL) {
        const baseUrlObj = new URL(config.baseURL);
        hostname = baseUrlObj.hostname;
      }
    } catch (_error) {
      // If URL parsing fails, use original adapter (direct request, not fallback)
      debugLog('[IpTableAdapter] URL parsing failed, using fallback');
      return callOriginalAdapter({ config, isFallback: false });
    }

    // If no hostname extracted, use original adapter (direct request, not fallback)
    if (!hostname) {
      debugLog('[IpTableAdapter] No hostname extracted, using fallback');
      return callOriginalAdapter({ config, isFallback: false });
    }

    // Extract root domain for config lookup
    const rootDomain = extractRootDomain(hostname);

    let targetUrl: string;
    try {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        targetUrl = new URL(url).toString();
      } else if (config.baseURL) {
        const baseUrlObj = new URL(config.baseURL);
        const path = buildRelativeSniPath(config.baseURL, url, config.params);
        targetUrl = `${baseUrlObj.origin}${path}`;
      } else {
        // oxlint-disable-next-line typescript/return-await -- existing site, to be reviewed separately
        return callOriginalAdapter({
          config,
          isFallback: false,
          hostname,
          rootDomain,
        });
      }
    } catch (_error) {
      debugLog('[IpTableAdapter] Target URL build failed, using fallback');
      return callOriginalAdapter({
        config,
        isFallback: false,
        hostname,
        rootDomain,
      });
    }

    let proxyActive: boolean | null;
    let preflightError: unknown;
    try {
      throwIfSniRequestAborted(config.signal);
      proxyActive = await raceSniRequestWithAbort(
        isProxyActiveForUrl(targetUrl),
        config.signal,
      );
    } catch (error) {
      if (isSniFailClosedError(error)) {
        throw error;
      }
      debugWarn(
        '[IpTableAdapter] Proxy preflight failed, using fallback:',
        error,
      );
      preflightError = error;
      proxyActive = null;
    }
    markApiAvailabilityProxy(config.$oneKeyAvailabilityTiming, proxyActive);
    const shouldUseSni = proxyActive !== true && !preflightError;
    let fallbackReason = 'none';
    let preflightReason = 'confirmed_direct';
    if (proxyActive === true) {
      fallbackReason = 'proxy_active';
      preflightReason = 'proxy_active';
    } else if (proxyActive === null) {
      if (preflightError) {
        fallbackReason = 'preflight_error';
        preflightReason = 'preflight_error';
      } else {
        preflightReason = 'preflight_unsupported_legacy';
      }
    }
    logIpTableEvent(shouldUseSni ? 'info' : 'warn', 'sni_preflight_decision', {
      platform: getSniLogPlatform(),
      hostname,
      rootDomain,
      method: (config.method || 'GET').toUpperCase(),
      sniSupported,
      proxyActive: proxyActive === null ? 'null' : proxyActive,
      decision: shouldUseSni ? 'sni' : 'fallback',
      fallbackReason,
      preflightReason,
      errorCode: preflightError ? getErrorCode(preflightError) : 'none',
      errorMessage: preflightError ? getErrorMessage(preflightError) : 'none',
    });
    if (!shouldUseSni) {
      let debugReason = 'unsupported';
      if (proxyActive) {
        debugReason = 'active';
      } else if (preflightError) {
        debugReason = 'error';
      }
      debugLog(
        `[IpTableAdapter] Proxy preflight ${debugReason} for ${targetUrl}, using fallback`,
      );
      return callOriginalAdapter({
        config,
        isFallback: false,
        hostname,
        rootDomain,
      });
    }

    // Get selected IP for this hostname (async call)
    throwIfSniRequestAborted(config.signal);
    const selectedIp = await raceSniRequestWithAbort(
      getSelectedIpForHost(hostname),
      config.signal,
    );

    // If no IP mapping found, use original adapter (direct domain request, not fallback)
    if (!selectedIp) {
      debugLog(
        `[IpTableAdapter] No IP mapping found for hostname: ${hostname}`,
      );
      return callOriginalAdapter({
        config,
        isFallback: false,
        hostname,
        rootDomain,
      });
    }

    // The kill switch is only read while a window is open, never per request.
    if (
      shouldBypassSni(
        rootDomain,
        selectedIp,
        (config.method || 'GET').toUpperCase(),
      ) &&
      !(await isFailoverDisabledByDevSettings())
    ) {
      return callOriginalAdapter({
        config,
        sniBypassIp: selectedIp,
        hostname,
        rootDomain,
      });
    }

    debugLog(
      `[IpTableAdapter] Using IP direct connection: ${hostname} -> ${selectedIp}`,
    );

    // Construct full path for SNI request
    let fullPath = url;
    if (config.baseURL && !url.startsWith('http')) {
      // Combine baseURL and relative path
      const baseUrlObj = new URL(config.baseURL);
      fullPath = buildRelativeSniPath(
        baseUrlObj.toString(),
        url,
        config.params,
      );
    } else if (url.startsWith('http')) {
      // Extract path from full URL
      const urlObj = new URL(url);
      fullPath = urlObj.pathname + urlObj.search;
    }

    // Prepare request body
    let requestBody: string | null = null;
    if (config.data) {
      if (typeof config.data === 'string') {
        requestBody = config.data;
      } else {
        try {
          requestBody = JSON.stringify(config.data);
        } catch (stringifyError) {
          logIpTableEvent('warn', 'sni_request_prepare', {
            hostname,
            rootDomain,
            selectedIpHash: hashForLog(selectedIp),
            result: 'body_stringify_failed',
            errorMessage: getErrorMessage(stringifyError),
          });
          requestBody = String(config.data);
        }
      }
    }

    const requestHeaders = axiosHeadersToPlainObject(config.headers);

    // Ensure Content-Type is set for POST/PUT requests with body
    if (
      requestBody &&
      ['POST', 'PUT', 'PATCH'].includes(
        (config.method || 'GET').toUpperCase(),
      ) &&
      !requestHeaders['content-type'] &&
      !requestHeaders['Content-Type']
    ) {
      requestHeaders['Content-Type'] = 'application/json';
    }

    // The SNI transports (Electron main-process https, the native iOS and
    // Android HTTP clients) run outside the browser networking stack, so
    // nothing adds a User-Agent for them: desktop sent none and native sent
    // the library default. Inject the OneKey UA the other non-axios call sites
    // use; a caller-set UA wins.
    throwIfSniRequestAborted(config.signal);
    const sniRequestHeaders = await raceSniRequestWithAbort(
      withCustomUAHeaders(`https://${hostname}${fullPath}`, requestHeaders),
      config.signal,
    );

    debugLog(
      `[IpTableAdapter] Request details - URL: ${url}, BaseURL: ${
        config.baseURL || 'N/A'
      }, FullPath: ${fullPath}, Method: ${config.method || 'GET'}`,
    );
    debugLog('[IpTableAdapter] Request headers:', sniRequestHeaders);
    debugLog(
      '[IpTableAdapter] Request body:',
      requestBody ? requestBody.substring(0, 200) : 'null',
    );

    markApiAvailabilityRoute(config.$oneKeyAvailabilityTiming, 'sni');
    markApiAvailabilityIp(config.$oneKeyAvailabilityTiming, selectedIp);
    const sniRequestSequence = nextIpTableRequestSequence();
    // One SNI attempt must produce at most one ip-failure report: the
    // null-response branch throws outside the read fallback policy and that
    // throw lands in the same catch below, which would otherwise report the
    // same failure a second time.
    let ipFailureReported = false;
    const reportIpFailureOnce = async (errorMessage: string) => {
      if (ipFailureReported) {
        return;
      }
      ipFailureReported = true;
      await recordSniRequestOutcome({
        rootDomain,
        ip: selectedIp,
        ok: false,
        requestSequence: sniRequestSequence,
      });
      reportRequestFailureCallback?.({
        domain: rootDomain,
        requestType: 'ip',
        target: selectedIp,
        error: errorMessage,
        requestSequence: sniRequestSequence,
      });
    };

    try {
      const sniResponse = await sniRequest(
        {
          ip: selectedIp,
          hostname,
          path: fullPath,
          headers: sniRequestHeaders,
          method: (config.method || 'GET').toUpperCase(),
          body: requestBody,
          timeout: config.timeout || 60_000,
        },
        { signal: config.signal },
      );

      // If SNI request fails, use original adapter
      if (!sniResponse) {
        reportApiAvailabilityIpError(config.$oneKeyAvailabilityTiming, {
          code: 'SNI_RESPONSE_MISSING',
        });
        debugLog('[IpTableAdapter] SNI request returned null, using fallback');
        await reportIpFailureOnce('SNI response null');
        // A null response is ambiguous — the request may have reached the
        // server. Only the explicit read-method fallback policy may resend
        // it over the domain; other methods must surface the failure.
        const method = (config.method || 'GET').toUpperCase();
        if (!canFallbackAfterSniStarted(method)) {
          logIpTableEvent('warn', 'sni_fallback_blocked', {
            hostname,
            rootDomain,
            method,
            reason: 'method_not_allowed_after_sni_started',
          });
          throw new OneKeyLocalError(
            'IP Table Adapter: SNI response missing and method is not allowed to fall back',
          );
        }
        // Let domain rejection reach the caller instead of the SNI catch below.
        // oxlint-disable-next-line typescript/return-await -- the missing await is intentional
        return callOriginalAdapter({
          config,
          isFallback: true,
          hostname,
          rootDomain,
        });
      }

      // Convert SNI response to Axios response format
      debugLog(
        `[IpTableAdapter] SNI request successful: ${sniResponse.statusCode}`,
      );

      await recordSniRequestOutcome({
        rootDomain,
        ip: selectedIp,
        ok: true,
        requestSequence: sniRequestSequence,
      });
      if (reportRequestSuccessCallback) {
        reportRequestSuccessCallback({
          domain: rootDomain,
          requestType: 'ip',
          target: selectedIp,
          requestSequence: sniRequestSequence,
        });
      }

      // Parse response body
      let responseData: any = null;
      const responseBody = sniResponse.body ?? sniResponse.data;
      if (responseBody) {
        try {
          // Check if body is already an object or a string
          if (typeof responseBody === 'string') {
            responseData = JSON.parse(responseBody);
          } else {
            responseData = responseBody;
          }
        } catch (parseError) {
          debugWarn(
            '[IpTableAdapter] Failed to parse response body:',
            parseError,
          );
          defaultLogger.ipTable.request.warn({
            info: `[IpTableAdapter] Failed to parse response body: ${
              parseError instanceof Error ? parseError.message : 'Unknown error'
            }`,
          });
          responseData = responseBody;
        }
      }

      debugLog('[IpTableAdapter] Response data:', responseData);

      return {
        data: responseData,
        status: sniResponse.statusCode ?? sniResponse.status ?? 0,
        statusText: sniResponse.statusText ?? '',
        headers: sniResponse.headers,
        config,
        request: {},
      };
    } catch (error) {
      reportApiAvailabilityIpError(
        config.$oneKeyAvailabilityTiming,
        error,
        config.signal,
      );
      const failClosed = isSniFailClosedError(error);

      // At most once per SNI attempt — the null-response branch may already
      // have reported. Fail-closed TLS and certificate failures count too:
      // an IP that cannot complete a handshake is unhealthy, and the service
      // can only move off it when it hears about the failures.
      if (countsAgainstSelectedIp(error)) {
        await reportIpFailureOnce(getErrorMessage(error));
      }

      // Once the request was handed to the SNI transport it may have been
      // written to the wire (e.g. SNI_TIMEOUT after send). Re-sending over
      // the domain risks double-executing mutating requests, so fallback is
      // restricted to the explicit read-method fallback policy, regardless
      // of the final native error code.
      const method = (config.method || 'GET').toUpperCase();
      const canFallback = failClosed
        ? canFallbackAfterFailClosedError(method, error)
        : canFallbackAfterSniStarted(method);
      if (failClosed) {
        debugError('[IpTableAdapter] SNI fail-closed error:', error);
        logIpTableEvent(canFallback ? 'warn' : 'error', 'sni_fail_closed', {
          hostname,
          rootDomain,
          selectedIpHash: hashForLog(selectedIp),
          code: getErrorCode(error),
          messageClass: error instanceof Error ? error.name : typeof error,
          method,
          decision: canFallback ? 'fallback_domain' : 'throw_no_fallback',
        });
      }
      if (!canFallback) {
        if (!failClosed) {
          logIpTableEvent('warn', 'sni_fallback_blocked', {
            hostname,
            rootDomain,
            method,
            errorCode: getErrorCode(error),
            reason: 'method_not_allowed_after_sni_started',
          });
        }
        // Metrics keep the native code; the caller gets the domain shape.
        reportApiAvailabilityError(config.$oneKeyAvailabilityTiming, error);
        throw toDomainShapedError(error, config);
      }

      // If SNI request throws error, use original adapter
      debugWarn(
        '[IpTableAdapter] SNI request failed, falling back to original adapter:',
        error,
      );
      defaultLogger.ipTable.request.error({
        info: redactIpLiterals(
          `[IpTableAdapter] SNI request failed for ${hostname} (ipHash=${hashForLog(selectedIp)}), falling back: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`,
        ),
      });
      // Fallback to domain (isFallback = true, so domain failure won't be counted)
      return callOriginalAdapter({
        config,
        isFallback: true,
        hostname,
        rootDomain,
      });
    }
  };

  return async (config: InternalAxiosRequestConfig) => {
    try {
      return await ipTableAdapter(config);
    } catch (error) {
      // Errors raised by this adapter (SNI fail-closed, blocked fallback)
      // carry no axios config, so the axios interceptor cannot count them.
      if (!(error as { config?: unknown } | undefined)?.config) {
        reportApiAvailabilityError(config.$oneKeyAvailabilityTiming, error);
      }
      throw error;
    }
  };
}

export type IIpTableUploadFileSkipReason =
  | 'sni_unsupported'
  | 'upload_unsupported'
  | 'invalid_url'
  | 'proxy_active'
  | 'preflight_error'
  | 'no_selected_ip'
  | 'sni_bypass';

export type IIpTableUploadFileResult =
  | { route: 'sni'; ipHash: string; response: ISniResponse }
  | { route: 'skipped'; reason: IIpTableUploadFileSkipReason };

/**
 * Upload a local file over the same pinned-IP/SNI route the axios adapter
 * would pick for `url`. It never falls back to the domain itself: `skipped`
 * means nothing was sent, and a thrown error means the SNI upload started and
 * failed, so the caller decides whether a domain retry is safe.
 *
 * Must run where the IP table config lives (the background runtime on
 * split-runtime targets); elsewhere no IP is selected and it skips.
 */
export async function uploadFileViaIpTable(params: {
  requestId?: string;
  url: string;
  filePath: string;
  headers: Record<string, string>;
  method?: 'POST' | 'PUT';
  timeout: number;
  signal?: ISniRequestOptions['signal'];
  onUploadProgress?: ISniRequestOptions['onUploadProgress'];
}): Promise<IIpTableUploadFileResult> {
  const {
    url,
    filePath,
    headers,
    timeout,
    signal,
    requestId,
    onUploadProgress,
  } = params;
  const method = params.method ?? 'POST';
  const skip = (
    reason: IIpTableUploadFileSkipReason,
    fields: Record<string, unknown> = {},
  ): IIpTableUploadFileResult => {
    logIpTableEvent('warn', 'sni_upload_decision', {
      platform: getSniLogPlatform(),
      method,
      decision: 'skipped',
      reason,
      ...fields,
    });
    return { route: 'skipped', reason };
  };

  if (!isSniSupported()) {
    return skip('sni_unsupported');
  }
  if (!isSniUploadFileSupported()) {
    return skip('upload_unsupported');
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(url);
  } catch {
    return skip('invalid_url');
  }
  if (targetUrl.protocol !== 'https:' || targetUrl.port) {
    return skip('invalid_url', { hostname: targetUrl.hostname });
  }
  const { hostname } = targetUrl;
  const rootDomain = extractRootDomain(hostname);

  throwIfSniRequestAborted(signal);
  try {
    const proxyActive = await raceSniRequestWithAbort(
      isProxyActiveForUrl(targetUrl.toString()),
      signal,
    );
    if (proxyActive === true) {
      return skip('proxy_active', { hostname, rootDomain });
    }
  } catch (error) {
    if (getErrorCode(error) === 'SNI_CANCELLED') {
      throw error;
    }
    return skip('preflight_error', {
      hostname,
      rootDomain,
      errorCode: getErrorCode(error),
    });
  }

  const selectedIp = await raceSniRequestWithAbort(
    getSelectedIpForHost(hostname),
    signal,
  );
  if (!selectedIp) {
    return skip('no_selected_ip', { hostname, rootDomain });
  }
  const ipHash = hashForLog(selectedIp);
  if (
    shouldBypassSni(rootDomain, selectedIp, method) &&
    !(await isFailoverDisabledByDevSettings())
  ) {
    return skip('sni_bypass', {
      hostname,
      rootDomain,
      selectedIpHash: ipHash,
    });
  }

  logIpTableEvent('info', 'sni_upload_decision', {
    platform: getSniLogPlatform(),
    hostname,
    rootDomain,
    method,
    decision: 'sni',
    selectedIpHash: ipHash,
  });

  const requestSequence = nextIpTableRequestSequence();
  try {
    const response = await sniUploadFile(
      {
        ...(requestId ? { requestId } : {}),
        ip: selectedIp,
        hostname,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        headers,
        method,
        filePath,
        timeout,
      },
      { signal, ...(onUploadProgress ? { onUploadProgress } : {}) },
    );
    if (!response) {
      return skip('upload_unsupported', { hostname, rootDomain });
    }
    await recordSniRequestOutcome({
      rootDomain,
      ip: selectedIp,
      ok: true,
      requestSequence,
    });
    reportRequestSuccessCallback?.({
      domain: rootDomain,
      requestType: 'ip',
      target: selectedIp,
      requestSequence,
    });
    return { route: 'sni', ipHash, response };
  } catch (error) {
    if (countsAgainstSelectedIp(error)) {
      await recordSniRequestOutcome({
        rootDomain,
        ip: selectedIp,
        ok: false,
        requestSequence,
      });
      reportRequestFailureCallback?.({
        domain: rootDomain,
        requestType: 'ip',
        target: selectedIp,
        error: getErrorMessage(error),
        requestSequence,
      });
    }
    logIpTableEvent('error', 'sni_upload_failed', {
      hostname,
      rootDomain,
      method,
      selectedIpHash: ipHash,
      errorCode: getErrorCode(error),
      errorMessage: getErrorMessage(error),
    });
    throw error;
  }
}

/**
 * Create axios instance with IP Table adapter
 */
export function createAxiosWithIpTable(axiosConfig: AxiosRequestConfig = {}) {
  const ipTableAdapter = createIpTableAdapter(axiosConfig);

  return axios.create({
    ...axiosConfig,
    adapter: ipTableAdapter,
  });
}

// ========== Speed Test Utilities ==========

/**
 * Test endpoint speed using domain directly (no IP Table)
 */
export async function testHostSpeed(
  hostname: string,
  path: string,
  timeout = 3000,
): Promise<number> {
  const startTime = Date.now();

  try {
    // Create a plain axios instance without IP Table adapter
    const plainAxios = axios.create();

    const headers = await getRequestHeaders();

    const fullUrl = `https://${hostname}${path}`;

    await plainAxios.get(fullUrl, {
      timeout,
      headers,
    });

    const latency = Date.now() - startTime;
    debugLog(`[IpTableAdapter] Domain test: ${fullUrl} -> ${latency}ms`);
    defaultLogger.ipTable.request.info({
      info: redactIpLiterals(
        `[IpTable] Domain speed test successful: ${fullUrl} : ${latency} ms`,
      ),
    });
    return latency;
  } catch (error) {
    debugWarn(`[IpTableAdapter] Domain test failed for ${hostname}:`, error);
    defaultLogger.ipTable.request.warn({
      info: redactIpLiterals(
        `[IpTable] Domain speed test failed for ${hostname}: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      ),
    });
    return Infinity;
  }
}

export async function testDomainSpeed(
  domain: string,
  path: string,
  timeout = 3000,
): Promise<number> {
  return testHostSpeed(`wallet.${domain}`, path, timeout);
}

/**
 * Test endpoint speed using IP with SNI
 */
export async function testIpHostSpeed(
  ip: string,
  hostname: string,
  path: string,
  timeout = 3000,
): Promise<number> {
  const startTime = Date.now();

  try {
    // Check if SNI is supported
    if (!isSniSupported()) {
      debugLog('[IpTableAdapter] SNI not supported, cannot test IP speed');
      return Infinity;
    }

    // Get OneKey request headers
    const headers = await getRequestHeaders();

    const targetUrl = `https://${hostname}${path}`;

    let proxyActive: boolean | null;
    try {
      proxyActive = await isProxyActiveForUrl(targetUrl);
    } catch (error) {
      logIpTableEvent('warn', 'sni_speed_preflight_decision', {
        platform: getSniLogPlatform(),
        hostname,
        ipHash: hashForLog(ip),
        proxyActive: 'null',
        decision: 'skip_ip_speed',
        reason: 'preflight_error',
        errorCode: getErrorCode(error),
        errorMessage: getErrorMessage(error),
      });
      return Infinity;
    }

    if (proxyActive === true) {
      logIpTableEvent('warn', 'sni_speed_preflight_decision', {
        platform: getSniLogPlatform(),
        hostname,
        ipHash: hashForLog(ip),
        proxyActive,
        decision: 'skip_ip_speed',
        reason: 'proxy_active',
      });
      return Infinity;
    }

    logIpTableEvent('info', 'sni_speed_preflight_decision', {
      platform: getSniLogPlatform(),
      hostname,
      ipHash: hashForLog(ip),
      proxyActive: proxyActive === null ? 'null' : proxyActive,
      decision: 'test_ip_speed',
      reason:
        proxyActive === null
          ? 'preflight_unsupported_legacy'
          : 'confirmed_direct',
    });

    const response = await sniRequest({
      ip,
      hostname,
      path,
      method: 'GET',
      timeout,
      headers,
      body: null,
    });

    if (!response) {
      debugWarn(`[IpTableAdapter] IP test returned null for ${ip}`);
      defaultLogger.ipTable.request.warn({
        info: redactIpLiterals(
          `[IpTable] IP speed test returned null for ${ip}`,
        ),
      });
      return Infinity;
    }

    const latency = Date.now() - startTime;
    debugLog(
      `[IpTableAdapter] IP test: ${ip} -> ${hostname}${path} -> ${latency}ms`,
    );
    defaultLogger.ipTable.request.info({
      info: redactIpLiterals(
        `[IpTable] IP speed test successful: ${ip} -> ${hostname}${path} : ${latency} ms`,
      ),
    });
    return latency;
  } catch (error) {
    debugWarn(`[IpTableAdapter] IP test failed for ${ip}:`, error);
    defaultLogger.ipTable.request.warn({
      info: redactIpLiterals(
        `[IpTable] IP speed test failed for ${ip}: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      ),
    });
    return Infinity;
  }
}

export async function testIpSpeed(
  ip: string,
  domain: string,
  path: string,
  timeout = 3000,
): Promise<number> {
  return testIpHostSpeed(ip, `wallet.${domain}`, path, timeout);
}

// ========== Request Failure Reporting ==========
export function setReportRequestFailureCallback(
  callback: (params: IRequestFailureParams) => void,
) {
  reportRequestFailureCallback = callback;
  debugLog('[IpTableAdapter] Request failure callback registered');
}

export { getSelectedIpForHost };
