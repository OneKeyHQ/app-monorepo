import { NativeModules, TurboModuleRegistry } from 'react-native';

import { OneKeyLocalError } from '../../errors';
import { defaultLogger } from '../../logger/logger';
import platformEnv from '../../platformEnv';
import { IP_TABLE_ENABLED } from '../constants/ipTableDefaults';

import { safeSniLogValue } from './sniLogRedaction';
import { executeSniRequestWithAbort } from './sniRequestAbort';

import type {
  ISniRequestConfig,
  ISniRequestOptions,
  ISniResponse,
  ISniUploadFileConfig,
} from '../types/ipTable';
import type {
  SniConnectMethod,
  SniConnectBodylessMethod as SniConnectNoBodyMethod,
  SniConnectOptionalBodyMethod,
  SniConnectRequest,
  SniConnectRequiredBodyMethod,
  SniConnectResponse,
} from '@onekeyfe/react-native-sni-connect';

const nativeSniConnect = platformEnv.isNativeIOSMacCatalyst
  ? undefined
  : (require('@onekeyfe/react-native-sni-connect') as typeof import('@onekeyfe/react-native-sni-connect'));

const SNI_CONNECT_NO_BODY_METHODS = [
  'GET',
  'HEAD',
] as const satisfies readonly SniConnectNoBodyMethod[];
const SNI_CONNECT_REQUIRED_BODY_METHODS = [
  'POST',
  'PUT',
  'PATCH',
] as const satisfies readonly SniConnectRequiredBodyMethod[];
const SNI_CONNECT_OPTIONAL_BODY_METHODS = [
  'DELETE',
  'OPTIONS',
] as const satisfies readonly SniConnectOptionalBodyMethod[];
const SNI_CONNECT_METHODS = [
  ...SNI_CONNECT_NO_BODY_METHODS,
  ...SNI_CONNECT_REQUIRED_BODY_METHODS,
  ...SNI_CONNECT_OPTIONAL_BODY_METHODS,
] as const satisfies readonly SniConnectMethod[];

const PROXY_PREFLIGHT_CACHE_TTL_MS = 3000;
const PROXY_PREFLIGHT_CACHE_MAX_ENTRIES = 128;

type IProxyPreflightEntry = {
  expiresAt: number;
  promise: Promise<boolean | null>;
};

function getPreflightCacheKey(url: string): string | undefined {
  try {
    // Proxy routing can differ per host (PAC rules), never per path.
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

// Native proxy preflight queries the OS on every request. On some Android
// devices one query costs 150-500ms on the shared native module thread, so
// bursts of requests queue behind each other. Share one answer per origin for
// a short window and merge concurrent lookups.
export function createProxyPreflightCache({
  ttlMs = PROXY_PREFLIGHT_CACHE_TTL_MS,
  maxEntries = PROXY_PREFLIGHT_CACHE_MAX_ENTRIES,
  now = Date.now,
}: {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
} = {}) {
  const entries = new Map<string, IProxyPreflightEntry>();
  const entryLimit = Math.max(1, maxEntries);

  function get(
    url: string,
    query: (targetUrl: string) => Promise<boolean | null>,
  ): Promise<boolean | null> {
    const key = getPreflightCacheKey(url);
    // Let the native side validate and report malformed URLs.
    if (!key) {
      return query(url);
    }
    const currentTime = now();
    for (const [entryKey, entry] of entries) {
      if (entry.expiresAt <= currentTime) {
        entries.delete(entryKey);
      }
    }
    const cached = entries.get(key);
    if (cached) {
      return cached.promise;
    }
    while (entries.size >= entryLimit) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
    const promise = query(url);
    // The window starts when the lookup starts, so an in-flight lookup is
    // shared, and a slow lookup cannot keep its answer alive longer.
    const entry: IProxyPreflightEntry = {
      expiresAt: currentTime + ttlMs,
      promise,
    };
    entries.set(key, entry);
    promise.catch(() => {
      // Failures keep their fail-closed handling per request; never reuse them.
      if (entries.get(key) === entry) {
        entries.delete(key);
      }
    });
    return promise;
  }

  return { get };
}

const proxyPreflightCache = createProxyPreflightCache();

function isSniConnectMethod(method: string): method is SniConnectMethod {
  return (SNI_CONNECT_METHODS as readonly string[]).includes(method);
}

function isNoBodyMethod(
  method: SniConnectMethod,
): method is SniConnectNoBodyMethod {
  return (SNI_CONNECT_NO_BODY_METHODS as readonly SniConnectMethod[]).includes(
    method,
  );
}

function isRequiredBodyMethod(
  method: SniConnectMethod,
): method is SniConnectRequiredBodyMethod {
  return (
    SNI_CONNECT_REQUIRED_BODY_METHODS as readonly SniConnectMethod[]
  ).includes(method);
}

/**
 * SNI Request - Native implementation for iOS/Android
 * Uses @onekeyfe/react-native-sni-connect to perform direct IP connection with SNI
 */
export async function sniRequest(
  config: ISniRequestConfig,
  options?: ISniRequestOptions,
): Promise<ISniResponse | null> {
  if (!nativeSniConnect) {
    return null;
  }
  const response = await executeSniRequestWithAbort(
    config,
    options,
    (requestConfig) =>
      nativeSniConnect.request(buildNativeSniRequest(requestConfig)),
    (requestId) => cancelNativeSniRequest(requestId, config.hostname),
  );
  return toSniResponse(response);
}

/**
 * Upload a local file over the pinned-IP/SNI transport.
 * Older binaries can still upload files without reporting progress snapshots.
 * Return null only when native file upload is unavailable.
 */
export async function sniUploadFile(
  config: ISniUploadFileConfig,
  options?: ISniRequestOptions,
): Promise<ISniResponse | null> {
  const nativeModule = getSniConnectNativeModule();
  const uploadFile = nativeModule?.uploadFile;
  const getUploadProgress = nativeModule?.getUploadProgress;
  if (!nativeModule || typeof uploadFile !== 'function') {
    logAdapterCapability('warn', {
      adapter: 'native',
      capability: 'upload_file',
      available: false,
      decision: 'null',
      hostname: config.hostname,
    });
    return null;
  }
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastBytesSent = -1;
  const progressDeadline = Date.now() + config.timeout;
  const poll = async (requestId: string) => {
    if (
      closed ||
      Date.now() >= progressDeadline ||
      typeof getUploadProgress !== 'function' ||
      !options?.onUploadProgress
    )
      return;
    try {
      const progress = await getUploadProgress.call(nativeModule, requestId);
      if (
        !closed &&
        progress &&
        Number.isFinite(progress.bytesSent) &&
        Number.isFinite(progress.totalBytes) &&
        progress.totalBytes > 0 &&
        progress.bytesSent > lastBytesSent
      ) {
        lastBytesSent = progress.bytesSent;
        options?.onUploadProgress?.(progress.bytesSent, progress.totalBytes);
      }
    } catch {
      // Progress reporting must never change the upload result.
    }
    if (!closed && Date.now() < progressDeadline)
      timer = setTimeout(() => {
        void poll(requestId);
      }, 250);
  };
  const upload = executeSniRequestWithAbort(
    config,
    options,
    (requestConfig) => {
      const response = uploadFile.call(nativeModule, requestConfig);
      void poll(requestConfig.requestId);
      return response;
    },
    (requestId) => cancelNativeSniRequest(requestId, config.hostname),
  );
  try {
    return toSniResponse(await upload);
  } finally {
    closed = true;
    if (timer) clearTimeout(timer);
  }
}

export function isSniUploadFileSupported(): boolean {
  return typeof getSniConnectNativeModule()?.uploadFile === 'function';
}

function toSniResponse(response: SniConnectResponse): ISniResponse {
  const multiValueHeaders = (
    response as typeof response & {
      multiValueHeaders?: Record<string, string[]>;
    }
  ).multiValueHeaders;

  return {
    data: response.data,
    status: response.status,
    statusText: response.statusText,
    statusCode: response.status,
    headers: response.headers,
    multiValueHeaders,
    body: response.data,
  };
}

type SniConnectNativeModule = {
  cancelRequest?: (requestId: string) => Promise<{ success: boolean }>;
  // Added in @onekeyfe/react-native-sni-connect with file upload support;
  // older native binaries do not expose it.
  uploadFile?: (config: ISniUploadFileConfig) => Promise<SniConnectResponse>;
  // Older native binaries can upload files without exposing a progress snapshot.
  getUploadProgress?: typeof import('@onekeyfe/react-native-sni-connect').getUploadProgress;
};

function getSniConnectNativeModule(): SniConnectNativeModule | null {
  if (platformEnv.isNativeIOSMacCatalyst) {
    return null;
  }
  return (
    (TurboModuleRegistry.get('SniConnect') as SniConnectNativeModule | null) ??
    (NativeModules.SniConnect as SniConnectNativeModule | undefined) ??
    null
  );
}

async function cancelNativeSniRequest(
  requestId: string,
  hostname: string,
): Promise<{ success: boolean }> {
  const nativeModule = getSniConnectNativeModule();
  const cancelRequest = nativeModule?.cancelRequest;
  if (typeof cancelRequest !== 'function') {
    logAdapterCapability('warn', {
      adapter: 'native',
      capability: 'cancel_request',
      available: false,
      decision: 'transport_may_continue',
      hostname,
    });
    throw new OneKeyLocalError('Native SNI cancellation is unavailable');
  }

  try {
    return await cancelRequest.call(nativeModule, requestId);
  } catch (error) {
    logAdapterCapability('error', {
      adapter: 'native',
      capability: 'cancel_request',
      available: true,
      decision: 'transport_may_continue',
      hostname,
      errorMessage: getErrorMessage(error),
    });
    throw error;
  }
}

class SniInvalidConfigError extends Error {
  code = 'SNI_INVALID_CONFIG' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SniInvalidConfigError';
  }
}

function buildNativeSniRequest(config: ISniRequestConfig): SniConnectRequest {
  const method = normalizeSniMethod(config.method);
  const base = {
    requestId: config.requestId,
    ip: config.ip,
    hostname: config.hostname,
    path: config.path,
    headers: config.headers,
    timeout: config.timeout,
  };

  if (isNoBodyMethod(method)) {
    return {
      ...base,
      method,
    };
  }

  if (isRequiredBodyMethod(method)) {
    return {
      ...base,
      method,
      body: config.body ?? '',
    };
  }

  return {
    ...base,
    method,
    body: config.body,
  };
}

function normalizeSniMethod(method: string): SniConnectMethod {
  const normalizedMethod = method.trim().toUpperCase();
  if (isSniConnectMethod(normalizedMethod)) {
    return normalizedMethod;
  }

  throw new SniInvalidConfigError(`Invalid SNI request method: ${method}`);
}

/**
 * Check if SNI is supported on current platform
 * The current native transport dependency has no Mac Catalyst binary slice.
 * @returns true if IP_TABLE_ENABLED and the native SNI dependency is linked
 */
export function isSniSupported(): boolean {
  return IP_TABLE_ENABLED && !platformEnv.isNativeIOSMacCatalyst;
}

/**
 * Check if Native will route the target URL through a proxy.
 * null means the installed native module does not expose the preflight yet,
 * so OTA JS must preserve the legacy SNI path for older binaries.
 */
export async function isProxyActiveForUrl(
  url: string,
): Promise<boolean | null> {
  if (!nativeSniConnect) {
    return null;
  }
  const preflight = nativeSniConnect.isProxyActiveForUrl as unknown as
    | ((targetUrl: string) => Promise<boolean>)
    | undefined;

  if (typeof preflight !== 'function') {
    logAdapterCapability('warn', {
      adapter: 'native',
      capability: 'preflight',
      available: false,
      decision: 'legacy_sni',
      hostname: getHostnameForLog(url),
    });
    return null;
  }

  try {
    return await proxyPreflightCache.get(url, preflight);
  } catch (error) {
    logAdapterCapability('error', {
      adapter: 'native',
      capability: 'preflight',
      available: true,
      decision: 'fallback',
      hostname: getHostnameForLog(url),
      errorMessage: getErrorMessage(error),
    });
    throw error;
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getHostnameForLog(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'unknown';
  }
}

function logAdapterCapability(
  level: 'info' | 'warn' | 'error',
  fields: Record<string, unknown>,
): void {
  const info = `[SNI Native] ${Object.entries({
    event: 'sni_adapter_capability',
    ...fields,
  })
    .map(([key, value]) => `${key}=${safeSniLogValue(value)}`)
    .join(' ')}`;
  if (level === 'error') {
    defaultLogger.ipTable.request.error({ info });
  } else if (level === 'warn') {
    defaultLogger.ipTable.request.warn({ info });
  } else {
    defaultLogger.ipTable.request.info({ info });
  }
}
