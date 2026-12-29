import {
  type ISharedRPC,
  getSharedRPC,
  getSharedStore,
} from '@onekeyfe/react-native-background-thread';

import { isWebEmbedApiAllowedOrigin } from '@onekeyhq/kit-bg/src/apis/backgroundApiPermissions';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  LogLevel,
  NativeLogger,
} from '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger';
import { recordInboundFromBackground } from '@onekeyhq/shared/src/performance/collectors/jsBlockCollector';
import { isAccountSwitchDiagnosticsEnabled } from '@onekeyhq/shared/src/performance/enabled';
import {
  isPerpsPerfCensusEnabled,
  recordPerpsCensus,
} from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  type IAsyncStorageWriteArgs,
  type IAsyncStorageWriteForwarderRequestStatus,
  type IAsyncStorageWriteMethod,
  type IAsyncStorageWriteRequest,
  buildAsyncStorageWriteForwarderStatusKey,
  getAsyncStorageWriteForwarderGlobal,
  parseAsyncStorageWriteForwarderRequestStatus,
  serializeAsyncStorageWriteForwarderRequestStatus,
} from '@onekeyhq/shared/src/storage/asyncStorageWriteForwarderTypes';
import {
  type INativeStorageContractViolation,
  type INativeStorageGlobal,
  type INativeStorageRequest,
  NATIVE_SYNC_STORAGE_MUTATION_EVENT,
  parseNativeStorageContractViolation,
  parseNativeSyncStorageMutation,
} from '@onekeyhq/shared/src/storage/nativeStorageTypes';
import { getHomeTokenMainRuntimeId } from '@onekeyhq/shared/src/utils/homeTokenRequest';
import { registerImageEmbedBridge } from '@onekeyhq/shared/src/utils/imageUtils.embedBridge';

import { routeBackgroundMessage } from './backgroundMessageRouter';
import { applyOrQueueJotaiStateBroadcast } from './jotaiMainHydrationGate';
import {
  deletePersistedNativeStorageContractViolation,
  drainPersistedNativeStorageContractViolations,
} from './nativeStorageContractViolationQueue';
import {
  BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY,
  BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY,
  BACKGROUND_THREAD_RESPONSE_KEY_PREFIX,
  type IBackgroundThreadBridgeCallRequest,
  type IBackgroundThreadBridgeChannel,
  type IBackgroundThreadRequest,
  type IBackgroundThreadResponseErrorPayload,
  type IBackgroundThreadServiceCallRequest,
  type IBackgroundThreadTransportState,
  WEBEMBED_BRIDGE_REQUEST_KEY_PREFIX,
  buildBackgroundThreadErrorResponse,
  buildBackgroundThreadRequestKey,
  buildWebEmbedBridgeResponseKey,
  isNotificationServiceMethod,
  parseBackgroundThreadAppEventBroadcastPayload,
  parseBackgroundThreadBridgeSendPayload,
  parseBackgroundThreadCallId,
  parseBackgroundThreadJotaiStateBroadcastBatchPayload,
  parseBackgroundThreadJotaiStateBroadcastPayload,
  parseBackgroundThreadResponse,
  serializeBackgroundThreadMainCapabilitiesPayload,
  serializeBackgroundThreadRequest,
  serializeBackgroundThreadResponse,
} from './rpcProtocol';
import {
  BACKGROUND_THREAD_READY_KEY,
  parseBackgroundThreadRuntimePayload,
} from './runtimeReady';
import { setBackgroundThreadReadyPayload } from './runtimeState';

import type { JsBridgeBase } from '@onekeyfe/cross-inpage-provider-core';

/** Diagnostic logger for the main→background transport layer.
 *  Output goes to app-latest.log via NativeLogger. */
const transportLog = (msg: string) => {
  try {
    NativeLogger.write(LogLevel.Info, `[BgTransport] ${msg}`);
  } catch {
    /* noop */
  }
};

const ASYNC_STORAGE_FORWARDER_MAIN_LOG_PREFIX = '[AsyncStorageForwarder][MAIN]';

function stringifyAsyncStorageForwarderLogValue(value: unknown) {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({
      stringifyError: (error as Error)?.message || 'unknown',
    });
  }
}

function asyncStorageForwarderLog(label: string, value?: unknown) {
  try {
    const valueText =
      value === undefined
        ? ''
        : ` ${stringifyAsyncStorageForwarderLogValue(value)}`;
    NativeLogger.write(
      LogLevel.Info,
      `${ASYNC_STORAGE_FORWARDER_MAIN_LOG_PREFIX} ${label}${valueText}`,
    );
  } catch {
    /* noop */
  }
}

function getAsyncStorageWriteArgSummary(
  method: IAsyncStorageWriteMethod,
  args: IAsyncStorageWriteArgs,
) {
  const firstArg = (args as readonly unknown[])[0];
  switch (method) {
    case 'clear':
      return { method };
    case 'multiRemove':
      return {
        method,
        keyCount: Array.isArray(firstArg) ? firstArg.length : 0,
      };
    case 'multiSet':
    case 'multiMerge':
      return {
        method,
        pairCount: Array.isArray(firstArg) ? firstArg.length : 0,
      };
    default: {
      const unsupportedMethod: never = method;
      return { method: String(unsupportedMethod) };
    }
  }
}

const OBSERVER_RETRY_MS = 50;
// Warn only: in dev the background bundle compiles on demand and can take minutes.
const READY_OBSERVATION_WARN_MS = 10_000;
const ASYNC_STORAGE_FORWARDER_RETRY_MS = 100;
const ASYNC_STORAGE_FORWARDER_REQUEST_TIMEOUT_MS = 15_000;
// Mirror mutations are idempotent and deduplicated in bg. Bootstrap gets a
// longer, bounded timeout because a first-upgrade migration can run longer.
const NATIVE_SYNC_STORAGE_REQUEST_TIMEOUT_MS = 15_000;
const NATIVE_STORAGE_BOOTSTRAP_REQUEST_TIMEOUT_MS = 60_000;
// Main AsyncStorage writes are serialized. Allow one same-boot retry after the
// per-request timeout, but do not block later writes for the old 60s window.
const ASYNC_STORAGE_FORWARDER_RECOVERY_TIMEOUT_MS =
  ASYNC_STORAGE_FORWARDER_REQUEST_TIMEOUT_MS * 2;
// Long enough to cover HW + passphrase batch derivation (dozens of BLE
// round-trips, ~1.5 min in practice) plus headroom. A per-call timeout only
// rejects that single call — it no longer tears down the transport.
const REQUEST_TIMEOUT_MS = 10 * 60_000; // 10 minutes
// bridge-calls may wait for user interaction (e.g. DApp connect modal),
// so they need a much longer timeout and should NOT break the transport.
const BRIDGE_CALL_TIMEOUT_MS = 10 * 60_000; // 10 minutes
// Caps the number of SIMULTANEOUSLY in-flight (awaiting-response) main→bg
// requests, not throughput — each id frees the moment its response resolves.
// Raised from 512 to give headroom for the all-network home cascade (dozens of
// networks × many token/balance/history calls fanning out concurrently), where
// the previous ceiling could be approached and exhausting it hard-rejects a
// call. The id space is a sparse Map, so unused slots cost nothing.
const MAX_REMOTE_CALL_SLOT_COUNT = 8192;

type IQueuedCall = {
  queueId: number;
  request: IBackgroundThreadRequest;
  localFallback: () => Promise<any>;
  resolve: (value: any) => void;
  reject: (error: unknown) => void;
  deadlineAt: number;
  timer: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  abortHandler?: () => void;
};

type IPendingRemoteCall = {
  resolve: (value: any) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  cleanupAbort?: () => void;
  // Only the request knows what was asked for; the response carries an id.
  method?: string;
};

type IRemoteRequestOptions = {
  signal?: AbortSignal;
};

type INativeBackgroundThreadTransport = {
  callServiceRequest: (
    request: IBackgroundThreadServiceCallRequest,
    localFallback: () => Promise<any>,
    options?: IRemoteRequestOptions,
  ) => Promise<any>;
  emitAppEventRequest: (
    request: {
      type: 'app-event';
      eventName: string;
      payload: unknown;
      originNodeId?: string;
    },
    localFallback: () => Promise<any>,
  ) => Promise<any>;
  callBridgeRequest: (
    request: IBackgroundThreadBridgeCallRequest,
    localFallback: () => Promise<any>,
  ) => Promise<any>;
  syncBridgeConnection: (
    params: {
      channel: IBackgroundThreadBridgeChannel;
      bridge: JsBridgeBase | null;
      mountId?: string;
      mountSequence?: number;
    },
    localFallback: () => Promise<any>,
  ) => Promise<any>;
  ensureReady: () => Promise<void>;
  getState: () => IBackgroundThreadTransportState;
  isEnabled: () => boolean;
};

type IBackgroundThreadTransportGlobal = typeof globalThis & {
  __onekeyNativeBackgroundThreadTransport?: INativeBackgroundThreadTransport;
};

let observerRetryCount = 0;
let observerRetryTimer: ReturnType<typeof setTimeout> | undefined;
let observerInstalled = false;
let readyObservationTimer: ReturnType<typeof setTimeout> | undefined;
let requestSequence = 0;
let queuedCallSequence = 0;
// Peak count of simultaneously in-flight main→bg requests (observability +
// MAX_REMOTE_CALL_SLOT_COUNT sizing signal). Monotonically increasing.
let maxInFlightRemoteCalls = 0;
let transportState: IBackgroundThreadTransportState = 'idle';
let remoteBrokenReason: string | undefined;
let currentBackgroundRuntimeBootId: string | undefined;
const asyncStorageWriteRequestRuntimeId = `${Date.now().toString(
  36,
)}-${Math.random().toString(36).slice(2)}`;
let asyncStorageWriteForwardChain: Promise<void> = Promise.resolve();
let asyncStorageWriteRequestSequence = 0;

// Startup timing milestones (ms since JS entry)
const jsEntryStart: number =
  (globalThis as any).__ONEKEY_MAIN_ENTRY_START__ || Date.now();
let transportStartingAt = 0;
let transportReadyAt = 0;

const queuedCalls: IQueuedCall[] = [];
const pendingRemoteCalls = new Map<string, IPendingRemoteCall>();
const readyWaiters = new Set<{
  resolve: () => void;
  reject: (error: unknown) => void;
}>();
const mainThreadBridgeMap: Partial<
  Record<IBackgroundThreadBridgeChannel, JsBridgeBase | null>
> = {};

function isNativeBackgroundThreadTransportEnabled() {
  return Boolean(
    platformEnv.isNativeMainThread && platformEnv.enableNativeBackgroundThread,
  );
}

function createTransportError(message: string) {
  return new OneKeyLocalError(message);
}

type IBackgroundThreadTransportError = Error &
  Partial<IBackgroundThreadResponseErrorPayload>;
type IBackgroundThreadErrorMetadataKey = Exclude<
  keyof IBackgroundThreadResponseErrorPayload,
  'message'
>;

const backgroundThreadErrorMetadataValidators: {
  [Key in IBackgroundThreadErrorMetadataKey]: (value: unknown) => boolean;
} = {
  name: (value) => typeof value === 'string' && Boolean(value),
  stack: (value) =>
    typeof value === 'string' &&
    Boolean(value) &&
    !value.startsWith('Access error.stack failed in native hermes engine'),
  autoToast: (value) => typeof value === 'boolean',
  className: (value) => typeof value === 'string',
  $isHardwareError: (value) => value === true,
  code: (value) => typeof value === 'string' || typeof value === 'number',
  key: (value) => typeof value === 'string',
  requestId: (value) => typeof value === 'string',
  httpStatusCode: (value) => typeof value === 'number',
  data: (value) => value !== undefined,
  info: (value) => value !== undefined,
  payload: (value) => value !== undefined,
  reconnect: (value) => typeof value === 'boolean',
  params: (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
  detail: (value) => typeof value === 'string',
};

function rehydrateTransportError({
  errorMessage,
  errorInfo,
  callId,
  isNotificationCall,
}: {
  errorMessage: string;
  errorInfo: IBackgroundThreadResponseErrorPayload | undefined;
  callId: string;
  isNotificationCall: boolean;
}): IBackgroundThreadTransportError {
  let error = new Error(errorMessage) as IBackgroundThreadTransportError;
  try {
    error = createTransportError(
      errorMessage,
    ) as IBackgroundThreadTransportError;
  } catch (metadataError) {
    transportLog(
      `handleResponse: failed to create transport error. callId=${callId}, error=${
        isNotificationCall
          ? 'notification-rpc-failure'
          : (metadataError as Error)?.message || String(metadataError)
      }`,
    );
    return error;
  }

  if (!errorInfo) {
    return error;
  }

  const metadataKeys = Object.keys(
    backgroundThreadErrorMetadataValidators,
  ) as IBackgroundThreadErrorMetadataKey[];
  for (const metadataKey of metadataKeys) {
    const metadataValue = errorInfo[metadataKey];
    if (backgroundThreadErrorMetadataValidators[metadataKey](metadataValue)) {
      try {
        Object.assign(error, { [metadataKey]: metadataValue });
      } catch (metadataError) {
        transportLog(
          `handleResponse: failed to rehydrate error metadata. callId=${callId}, field=${metadataKey}, error=${
            isNotificationCall
              ? 'notification-rpc-failure'
              : (metadataError as Error)?.message || String(metadataError)
          }`,
        );
      }
    }
  }
  return error;
}

function isAsyncStorageWriteForwardingEnabled() {
  // Hot path: app-modules calls this getter on every AsyncStorage write.
  // Keep it side-effect free and log-free.
  // iOS-only: iOS AsyncStorage shares disk files across main/bg runtimes while
  // each runtime owns a native manifest cache. Android does not use that shared
  // manifest-file cache model, so forwarding Android writes would only add RPC
  // and retry surface. Revisit this gate if Android gets the same split-runtime
  // native storage-cache hazard.
  return Boolean(
    platformEnv.isNativeIOS &&
    platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread,
  );
}

function buildAsyncStorageWriteRequest<T extends IAsyncStorageWriteMethod>(
  method: T,
  args: IAsyncStorageWriteArgs<T>,
): IAsyncStorageWriteRequest {
  asyncStorageWriteRequestSequence += 1;
  return {
    requestId: `${asyncStorageWriteRequestRuntimeId}-${asyncStorageWriteRequestSequence}`,
    method,
    args,
  } as IAsyncStorageWriteRequest;
}

function isAsyncStorageWriteServiceRequest(
  request: IBackgroundThreadRequest,
): request is IBackgroundThreadServiceCallRequest {
  return (
    request.type === 'service-call' && request.method === 'writeAsyncStorage'
  );
}

function isShortNativeStorageServiceRequest(request: IBackgroundThreadRequest) {
  if (request.type !== 'service-call' || request.method !== 'nativeStorage') {
    return false;
  }
  const nativeStorageRequest = request.params[0] as
    | INativeStorageRequest
    | undefined;
  return (
    nativeStorageRequest?.scope === 'syncStorage' ||
    (nativeStorageRequest?.scope === 'recovery' &&
      nativeStorageRequest.operation === 'inspectAppStorageMigration')
  );
}

function isNativeStorageBootstrapServiceRequest(
  request: IBackgroundThreadRequest,
) {
  if (request.type !== 'service-call' || request.method !== 'nativeStorage') {
    return false;
  }
  const nativeStorageRequest = request.params[0] as
    | INativeStorageRequest
    | undefined;
  return nativeStorageRequest?.scope === 'bootstrap';
}

function createAsyncStorageForwarderTransportRequiredError() {
  return createTransportError(
    'AsyncStorage write forwarding requires native background thread transport',
  );
}

function waitAsyncStorageForwarderRetryTick() {
  return new Promise((resolve) => {
    setTimeout(resolve, ASYNC_STORAGE_FORWARDER_RETRY_MS);
  });
}

async function waitForAsyncStorageForwarderTransportRecovery(
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>,
  deadline: number,
) {
  while (Date.now() < deadline) {
    ensureBackgroundRuntimeObserver();
    if (transportState === 'ready') {
      return;
    }
    await waitAsyncStorageForwarderRetryTick();
  }

  throw createTransportError(
    [
      'AsyncStorage write forwarding timed out waiting for background transport recovery',
      `state=${transportState}`,
      `reason=${getRemoteBrokenReason()}`,
      `request=${stringifyAsyncStorageForwarderLogValue(summary)}`,
    ].join(', '),
  );
}

function isAsyncStorageForwarderRequestTimeout(error: unknown) {
  const message = (error as Error)?.message || '';
  return (
    message.includes('Background request timeout') &&
    message.includes('request=service-call:writeAsyncStorage')
  );
}

function createAsyncStorageForwarderRecoveryTimeoutError(
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>,
  lastError: unknown,
) {
  return createTransportError(
    [
      'AsyncStorage write forwarding timed out before a durable bg write',
      `state=${transportState}`,
      `reason=${getRemoteBrokenReason()}`,
      `request=${stringifyAsyncStorageForwarderLogValue(summary)}`,
      `lastError=${(lastError as Error)?.message || 'unknown'}`,
    ].join(', '),
  );
}

function createAsyncStorageForwarderUnsafeReplayError({
  summary,
  requestBootId,
  currentBootId,
  status,
  lastError,
}: {
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>;
  requestBootId: string;
  currentBootId: string;
  status: IAsyncStorageWriteForwarderRequestStatus | undefined;
  lastError: unknown;
}) {
  return createTransportError(
    [
      'AsyncStorage write forwarding cannot safely replay after background runtime restart',
      `requestBootId=${requestBootId}`,
      `currentBootId=${currentBootId}`,
      `status=${
        status ? stringifyAsyncStorageForwarderLogValue(status) : 'missing'
      }`,
      `request=${stringifyAsyncStorageForwarderLogValue(summary)}`,
      `lastError=${(lastError as Error)?.message || 'unknown'}`,
    ].join(', '),
  );
}

function getAsyncStorageWriteRequestFromServiceRequest(
  request: IBackgroundThreadServiceCallRequest,
) {
  const writeRequest = request.params[0] as
    | IAsyncStorageWriteRequest
    | undefined;
  return typeof writeRequest?.requestId === 'string' ? writeRequest : undefined;
}

function getAsyncStorageWriteForwarderStatus(requestId: string) {
  const status = parseAsyncStorageWriteForwarderRequestStatus(
    getSharedStore()?.get(buildAsyncStorageWriteForwarderStatusKey(requestId)),
  );
  return status?.requestId === requestId ? status : undefined;
}

function setAsyncStorageWriteForwarderStatus(
  status: IAsyncStorageWriteForwarderRequestStatus,
) {
  getSharedStore()?.set(
    buildAsyncStorageWriteForwarderStatusKey(status.requestId),
    serializeAsyncStorageWriteForwarderRequestStatus(status),
  );
}

function deleteAsyncStorageWriteForwarderStatus(requestId: string) {
  getSharedStore()?.delete(buildAsyncStorageWriteForwarderStatusKey(requestId));
}

function buildAsyncStorageWriteForwarderStatus({
  requestId,
  status,
  bootId,
}: {
  requestId: string;
  status: IAsyncStorageWriteForwarderRequestStatus['status'];
  bootId: string | undefined;
}): IAsyncStorageWriteForwarderRequestStatus {
  return {
    requestId,
    status,
    ...(bootId ? { bootId } : {}),
    ts: Date.now(),
  };
}

function resolveAsyncStorageForwarderCrossBootReplay({
  requestId,
  summary,
  requestBootId,
  lastError,
}: {
  requestId: string;
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>;
  requestBootId: string | undefined;
  lastError: unknown;
}): 'committed' | 'send' {
  const currentBootId = currentBackgroundRuntimeBootId;
  if (!requestBootId || !currentBootId || requestBootId === currentBootId) {
    return 'send';
  }

  const status = getAsyncStorageWriteForwarderStatus(requestId);
  if (status?.status === 'committed') {
    return 'committed';
  }
  if (status?.status === 'pending') {
    return 'send';
  }

  throw createAsyncStorageForwarderUnsafeReplayError({
    summary,
    requestBootId,
    currentBootId,
    status,
    lastError,
  });
}

function prepareAsyncStorageForwarderStatusForSend({
  requestId,
  bootId,
}: {
  requestId: string;
  bootId: string | undefined;
}): 'committed' | 'send' {
  const status = getAsyncStorageWriteForwarderStatus(requestId);
  if (status?.status === 'committed') {
    return 'committed';
  }
  if (
    (status?.status === 'pending' || status?.status === 'executing') &&
    status.bootId === bootId
  ) {
    return 'send';
  }

  setAsyncStorageWriteForwarderStatus(
    buildAsyncStorageWriteForwarderStatus({
      requestId,
      status: 'pending',
      bootId,
    }),
  );
  return 'send';
}

async function forwardAsyncStorageWriteToBackground(
  request: IBackgroundThreadServiceCallRequest,
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>,
) {
  const writeRequest = getAsyncStorageWriteRequestFromServiceRequest(request);
  if (!writeRequest) {
    throw createTransportError('AsyncStorage write request payload is missing');
  }

  const deadline = Date.now() + ASYNC_STORAGE_FORWARDER_RECOVERY_TIMEOUT_MS;
  let requestBootId: string | undefined;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (transportState !== 'ready') {
      await waitForAsyncStorageForwarderTransportRecovery(summary, deadline);
    }
    const replayAction = resolveAsyncStorageForwarderCrossBootReplay({
      requestId: writeRequest.requestId,
      summary,
      requestBootId,
      lastError,
    });
    if (replayAction === 'committed') {
      return;
    }
    if (
      prepareAsyncStorageForwarderStatusForSend({
        requestId: writeRequest.requestId,
        bootId: currentBackgroundRuntimeBootId,
      }) === 'committed'
    ) {
      return;
    }

    try {
      requestBootId = currentBackgroundRuntimeBootId;
      await callServiceRequest(request, () =>
        Promise.reject(createAsyncStorageForwarderTransportRequiredError()),
      );
      return;
    } catch (error) {
      lastError = error;
      const retryAction = resolveAsyncStorageForwarderCrossBootReplay({
        requestId: writeRequest.requestId,
        summary,
        requestBootId,
        lastError,
      });
      if (retryAction === 'committed') {
        return;
      }
      if (
        requestBootId &&
        currentBackgroundRuntimeBootId &&
        requestBootId !== currentBackgroundRuntimeBootId
      ) {
        await waitAsyncStorageForwarderRetryTick();
      } else if (
        !isNativeBackgroundThreadTransportEnabled() ||
        (transportState !== 'remote-broken' &&
          !isAsyncStorageForwarderRequestTimeout(error))
      ) {
        throw error;
      } else if (transportState === 'remote-broken') {
        await waitForAsyncStorageForwarderTransportRecovery(summary, deadline);
        const recoveryAction = resolveAsyncStorageForwarderCrossBootReplay({
          requestId: writeRequest.requestId,
          summary,
          requestBootId,
          lastError,
        });
        if (recoveryAction === 'committed') {
          return;
        }
      } else {
        ensureBackgroundRuntimeObserver();
        await waitAsyncStorageForwarderRetryTick();
      }
    }
  }
  throw createAsyncStorageForwarderRecoveryTimeoutError(summary, lastError);
}

function enqueueAsyncStorageWriteToBackground(
  request: IBackgroundThreadServiceCallRequest,
  summary: ReturnType<typeof getAsyncStorageWriteArgSummary>,
) {
  const forwarded = asyncStorageWriteForwardChain.then(
    () => forwardAsyncStorageWriteToBackground(request, summary),
    () => forwardAsyncStorageWriteToBackground(request, summary),
  );
  asyncStorageWriteForwardChain = forwarded.catch(() => undefined);
  return forwarded;
}

function installAsyncStorageWriteForwarder() {
  const asyncStorageGlobal = getAsyncStorageWriteForwarderGlobal();
  // The matching consumer lives in @react-native-async-storage/async-storage
  // from app-modules >= 3.0.78. This version-locked JS/package contract is
  // intentionally passive: if the package does not read these globals, this
  // installer is inert; if the package is present without this installer, writes
  // stay on the original local path. The package reads globals lazily on each
  // write, so importing the storage module before this installer is fine for
  // later writes. Writes that already completed before installation keep the
  // legacy local-write semantics.
  asyncStorageForwarderLog('install-start', {
    isNativeIOS: Boolean(platformEnv.isNativeIOS),
    isNativeAndroid: Boolean(platformEnv.isNativeAndroid),
    isNativeMainThread: Boolean(platformEnv.isNativeMainThread),
    isNativeBackgroundThread: Boolean(platformEnv.isNativeBackgroundThread),
    enableNativeBackgroundThread: Boolean(
      platformEnv.enableNativeBackgroundThread,
    ),
    hasExistingForwarder: Boolean(
      asyncStorageGlobal.__onekeyAsyncStorageWriteForwarder,
    ),
    hasExistingShouldForwardGetter: Boolean(
      asyncStorageGlobal.__onekeyAsyncStorageShouldForwardWriteGetter,
    ),
  });

  asyncStorageGlobal.__onekeyAsyncStorageWriteForwarder = async (
    method,
    args,
  ) => {
    const startedAt = Date.now();
    const summary = getAsyncStorageWriteArgSummary(method, args);
    const writeRequest = buildAsyncStorageWriteRequest(method, args);
    try {
      await enqueueAsyncStorageWriteToBackground(
        {
          type: 'service-call',
          // Native bg entry passes this unprefixed proxy method name into
          // BackgroundApiProxyBase.callBackgroundMethod(), which applies the
          // INTERNAL_ decorator prefix inside the bg runtime.
          method: 'writeAsyncStorage',
          params: [writeRequest],
          sync: false,
        },
        // Reads stay on the local main runtime. The app-modules AsyncStorage
        // wrapper reloads the iOS main-runtime manifest around storage access,
        // preserving main-origin read-after-write consistency without making
        // reads depend on bg thread responsiveness. Bg-origin writes are not
        // pushed into main memory; main sees them when its wrapper reloads from
        // the shared disk manifest.
        // Main and bg share the same iOS AsyncStorage files on disk, but each
        // runtime owns a separate native module instance and manifest cache.
        // Never fall back to a main-runtime local write here: that can overwrite
        // bg's fresher manifest. Instead, main writes are serialized and may
        // retry only while the same bg runtime bootId is still active; after a
        // bg restart, bg JS-heap request dedupe is gone and replay is unsafe.
        summary,
      );
    } catch (error) {
      asyncStorageForwarderLog('forward-error', {
        ...summary,
        durationMs: Date.now() - startedAt,
        transportState,
        queuedCallCount: queuedCalls.length,
        pendingRemoteCallCount: pendingRemoteCalls.size,
        errorMessage: (error as Error)?.message || 'unknown',
      });
      throw error;
    } finally {
      deleteAsyncStorageWriteForwarderStatus(writeRequest.requestId);
    }
  };

  asyncStorageGlobal.__onekeyAsyncStorageShouldForwardWriteGetter =
    isAsyncStorageWriteForwardingEnabled;
  asyncStorageForwarderLog('install-done', {
    hasForwarder: Boolean(
      asyncStorageGlobal.__onekeyAsyncStorageWriteForwarder,
    ),
    hasShouldForwardGetter: Boolean(
      asyncStorageGlobal.__onekeyAsyncStorageShouldForwardWriteGetter,
    ),
  });
}

function getTransportGlobal() {
  return globalThis as IBackgroundThreadTransportGlobal;
}

function clearReadyObservationTimer() {
  if (!readyObservationTimer) {
    return;
  }
  clearTimeout(readyObservationTimer);
  readyObservationTimer = undefined;
}

function rejectQueuedCalls(reason: string) {
  const queuedCallsSnapshot = queuedCalls.splice(0);
  const error = createTransportError(reason);
  queuedCallsSnapshot.forEach(({ reject, timer, signal, abortHandler }) => {
    clearTimeout(timer);
    if (signal && abortHandler) {
      signal.removeEventListener('abort', abortHandler);
    }
    reject(error);
  });
}

function rejectPendingRemoteCalls(reason: string) {
  const pendingRemoteCallsSnapshot = Array.from(pendingRemoteCalls.values());
  pendingRemoteCalls.clear();
  const error = createTransportError(reason);
  pendingRemoteCallsSnapshot.forEach(({ reject, timer, cleanupAbort }) => {
    clearTimeout(timer);
    cleanupAbort?.();
    reject(error);
  });
}

function rejectReadyWaiters(reason: string) {
  const error = createTransportError(reason);
  readyWaiters.forEach(({ reject }) => reject(error));
  readyWaiters.clear();
}

function resolveReadyWaiters() {
  readyWaiters.forEach(({ resolve }) => resolve());
  readyWaiters.clear();
}

function getRemoteBrokenReason(reason?: string) {
  return (
    remoteBrokenReason || reason || 'Background runtime unavailable after ready'
  );
}

function switchToRemoteBroken(reason: string) {
  if (!isNativeBackgroundThreadTransportEnabled()) {
    return false;
  }
  if (transportState === 'remote-broken') {
    return false;
  }

  remoteBrokenReason = reason;
  transportState = 'remote-broken';
  clearReadyObservationTimer();
  rejectQueuedCalls(reason);
  rejectPendingRemoteCalls(reason);
  rejectReadyWaiters(reason);
  return true;
}

function ensureReadyObservationWarning() {
  if (readyObservationTimer || transportState !== 'starting') {
    return;
  }

  readyObservationTimer = setTimeout(() => {
    readyObservationTimer = undefined;
    transportLog(
      `background runtime still starting after ${READY_OBSERVATION_WARN_MS}ms; queued=${queuedCalls.length}, observerRetries=${observerRetryCount}`,
    );
  }, READY_OBSERVATION_WARN_MS);
}

function cleanupPendingRemoteCall(callId: string) {
  const pendingCall = pendingRemoteCalls.get(callId);
  if (!pendingCall) {
    return undefined;
  }

  clearTimeout(pendingCall.timer);
  pendingCall.cleanupAbort?.();
  pendingRemoteCalls.delete(callId);
  return pendingCall;
}

function createRemoteCallId() {
  for (let attempt = 0; attempt < MAX_REMOTE_CALL_SLOT_COUNT; attempt += 1) {
    requestSequence = (requestSequence + 1) % MAX_REMOTE_CALL_SLOT_COUNT;
    const callId = `${requestSequence}`;
    if (!pendingRemoteCalls.has(callId)) {
      return callId;
    }
  }

  throw createTransportError('Too many pending background requests');
}

function getRequestDebugLabel(request: IBackgroundThreadRequest) {
  switch (request.type) {
    case 'service-call':
      return `service-call:${request.method}`;
    case 'bridge-call':
      return `bridge-call:${request.payload.scope || 'unknown-scope'}`;
    case 'bridge-connect':
      return `bridge-connect:${request.channel}`;
    case 'app-event':
      return `app-event:${request.eventName}`;
    default:
      return 'unknown-request';
  }
}

function getRemoteRequestTimeoutMs(request: IBackgroundThreadRequest) {
  if (isAsyncStorageWriteServiceRequest(request)) {
    // AsyncStorage main writes are serialized by the forwarder. A lost response
    // must not block every later write for the generic service timeout window.
    return ASYNC_STORAGE_FORWARDER_REQUEST_TIMEOUT_MS;
  }
  if (isShortNativeStorageServiceRequest(request)) {
    // The lock's read-only probe must not wait for the generic ten-minute
    // service deadline. Apply one deadline across queueing and dispatch.
    return NATIVE_SYNC_STORAGE_REQUEST_TIMEOUT_MS;
  }
  if (isNativeStorageBootstrapServiceRequest(request)) {
    return NATIVE_STORAGE_BOOTSTRAP_REQUEST_TIMEOUT_MS;
  }
  return request.type === 'bridge-call'
    ? BRIDGE_CALL_TIMEOUT_MS
    : REQUEST_TIMEOUT_MS;
}

function createRemoteRequestTimeoutError(
  request: IBackgroundThreadRequest,
  timeoutMs: number,
) {
  const timeoutLabel =
    request.type === 'bridge-call'
      ? 'Bridge call timeout'
      : 'Background request timeout';
  return createTransportError(
    `${timeoutLabel} (${timeoutMs / 1000}s). request=${getRequestDebugLabel(
      request,
    )}`,
  );
}

function createRemoteRequestAbortError(request: IBackgroundThreadRequest) {
  return createTransportError(
    `Background request aborted. request=${getRequestDebugLabel(request)}`,
  );
}

function dispatchRemoteRequest(
  request: IBackgroundThreadRequest,
  localFallback: () => Promise<any>,
  {
    deadlineAt = Date.now() + getRemoteRequestTimeoutMs(request),
    signal,
  }: IRemoteRequestOptions & { deadlineAt?: number } = {},
) {
  if (!isNativeBackgroundThreadTransportEnabled()) {
    return localFallback();
  }
  if (transportState === 'remote-broken') {
    throw createTransportError(getRemoteBrokenReason());
  }

  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    const reason =
      transportState === 'ready'
        ? 'SharedRPC unavailable after background runtime ready'
        : 'SharedRPC unavailable in main runtime';
    switchToRemoteBroken(reason);
    throw createTransportError(getRemoteBrokenReason(reason));
  }

  const timeoutMs = getRemoteRequestTimeoutMs(request);
  const remainingTimeoutMs = deadlineAt - Date.now();
  if (signal?.aborted) {
    return Promise.reject(createRemoteRequestAbortError(request));
  }
  if (remainingTimeoutMs <= 0) {
    return Promise.reject(createRemoteRequestTimeoutError(request, timeoutMs));
  }

  const callId = createRemoteCallId();
  const requestKey = buildBackgroundThreadRequestKey(callId);
  transportLog(
    `dispatchRemoteRequest: callId=${callId}, type=${request.type}, method=${'method' in request ? request.method : 'N/A'}`,
  );

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const pending = cleanupPendingRemoteCall(callId);
      if (!pending) {
        return;
      }
      transportLog(`dispatchRemoteRequest TIMEOUT: callId=${callId}`);
      // A single slow call (e.g. batch account derivation that legitimately
      // runs past REQUEST_TIMEOUT_MS) must NOT tear down the whole main↔bg
      // transport. Reject only this pending call; keep transport alive so
      // subsequent RPCs still reach the background runtime.
      pending.reject(createRemoteRequestTimeoutError(request, timeoutMs));
    }, remainingTimeoutMs);

    const abortHandler = signal
      ? () => {
          const pending = cleanupPendingRemoteCall(callId);
          if (!pending) {
            return;
          }
          transportLog(
            `dispatchRemoteRequest ABORTED: callId=${callId}; remote execution may continue`,
          );
          pending.reject(createRemoteRequestAbortError(request));
        }
      : undefined;
    const cleanupAbort =
      signal && abortHandler
        ? () => signal.removeEventListener('abort', abortHandler)
        : undefined;

    pendingRemoteCalls.set(callId, {
      resolve,
      reject,
      timer,
      cleanupAbort,
      method: 'method' in request ? request.method : undefined,
    });

    if (signal && abortHandler) {
      signal.addEventListener('abort', abortHandler, { once: true });
      if (signal.aborted) {
        abortHandler();
        return;
      }
    }

    // Observability replacement for the removed native `pendingCount`: track
    // the peak number of SIMULTANEOUSLY in-flight main→bg requests. This both
    // surfaces "consumer falling behind" pressure and gives the real peak to
    // size MAX_REMOTE_CALL_SLOT_COUNT against (see its definition).
    if (pendingRemoteCalls.size > maxInFlightRemoteCalls) {
      maxInFlightRemoteCalls = pendingRemoteCalls.size;
      transportLog(
        `in-flight remote calls peak=${maxInFlightRemoteCalls}/${MAX_REMOTE_CALL_SLOT_COUNT}`,
      );
    }

    try {
      sharedRPC.write(requestKey, serializeBackgroundThreadRequest(request));
    } catch (error) {
      cleanupPendingRemoteCall(callId)?.reject(error);
    }
  });
}

function dispatchQueuedCallsToRemote() {
  const queuedCallsSnapshot = queuedCalls.splice(0);
  transportLog(
    `dispatchQueuedCallsToRemote: ${queuedCallsSnapshot.length} calls`,
  );
  if (!queuedCallsSnapshot.length) {
    return;
  }

  queuedCallsSnapshot.forEach((queuedCall) => {
    clearTimeout(queuedCall.timer);
    if (queuedCall.signal && queuedCall.abortHandler) {
      queuedCall.signal.removeEventListener('abort', queuedCall.abortHandler);
    }

    try {
      void dispatchRemoteRequest(queuedCall.request, queuedCall.localFallback, {
        deadlineAt: queuedCall.deadlineAt,
        signal: queuedCall.signal,
      }).then(queuedCall.resolve, queuedCall.reject);
    } catch (error) {
      queuedCall.reject(error);
    }
  });
}

function refreshNativeSyncStorageMirrorsAfterBackgroundRestart() {
  void import('@onekeyhq/shared/src/storage/instance/nativeSyncStorageMirror')
    .then(({ refreshNativeSyncStorageMirrors }) =>
      refreshNativeSyncStorageMirrors(),
    )
    .catch((error: unknown) => {
      transportLog(
        `native sync storage refresh failed after bg restart: ${(error as Error)?.message || 'unknown'}`,
      );
    });
}

function notifyNativeSyncStorageTransportReady() {
  (
    globalThis as INativeStorageGlobal
  ).__onekeyNativeSyncStorageTransportReady?.();
}

function handleRuntimeSignal() {
  transportLog(`handleRuntimeSignal called, transportState=${transportState}`);
  // Readiness is latched in SharedStore (non-deleting `get`), not the SharedRPC
  // message path. The wake ping (BACKGROUND_THREAD_READY_WAKE_KEY) only edge-
  // triggers this re-read; the actual payload lives here and survives restarts
  // until cleared by the native invalidate path.
  const runtimePayload = parseBackgroundThreadRuntimePayload(
    getSharedStore()?.get(BACKGROUND_THREAD_READY_KEY),
  );

  if (!runtimePayload) {
    return;
  }

  if (runtimePayload.status === 'failed') {
    const reason =
      runtimePayload.errorMessage || 'Background runtime init failed';
    switchToRemoteBroken(reason);
    return;
  }

  const previousBootId = currentBackgroundRuntimeBootId;
  const bootIdChanged = Boolean(
    previousBootId && previousBootId !== runtimePayload.bootId,
  );
  currentBackgroundRuntimeBootId = runtimePayload.bootId;

  if (transportState === 'ready') {
    if (bootIdChanged) {
      const reason = `Background runtime restarted while transport ready: ${previousBootId} -> ${runtimePayload.bootId}`;
      transportLog(
        `background runtime bootId changed while transport ready: ${previousBootId} -> ${runtimePayload.bootId}`,
      );
      setBackgroundThreadReadyPayload(runtimePayload);
      appEventBus.emit(EAppEventBusNames.BackgroundThreadReady, {
        bootId: runtimePayload.bootId,
      });
      // The new bg runtime has already signaled ready, so keep the transport
      // ready for new calls. Old in-flight calls belonged to the previous bg
      // JS heap and cannot receive a reliable response anymore. Do not replay
      // generic service calls here: many are not idempotent. AsyncStorage writes
      // are the special case that owns a request-status fence and retry loop.
      rejectQueuedCalls(reason);
      rejectPendingRemoteCalls(reason);
      resetWebEmbedAfterBackgroundRestart();
      notifyNativeSyncStorageTransportReady();
      refreshNativeSyncStorageMirrorsAfterBackgroundRestart();
    }
    return;
  }

  // Allow recovery from remote-broken: if the background runtime
  // signals ready again (e.g. after a transient failure), transition
  // back to ready state (#35).
  remoteBrokenReason = undefined;
  transportState = 'ready';
  transportReadyAt = Date.now();
  const readyFromEntry = transportReadyAt - jsEntryStart;
  const readyFromStarting = transportStartingAt
    ? transportReadyAt - transportStartingAt
    : 0;
  transportLog(
    `transport → ready at +${readyFromEntry}ms from JS entry (starting→ready: ${readyFromStarting}ms, observer retries: ${observerRetryCount})`,
  );
  clearReadyObservationTimer();
  setBackgroundThreadReadyPayload(runtimePayload);
  appEventBus.emit(EAppEventBusNames.BackgroundThreadReady, {
    bootId: runtimePayload.bootId,
  });
  dispatchQueuedCallsToRemote();
  resolveReadyWaiters();
  notifyNativeSyncStorageTransportReady();
  if (bootIdChanged) {
    resetWebEmbedAfterBackgroundRestart();
    refreshNativeSyncStorageMirrorsAfterBackgroundRestart();
  }
}

function handleBackgroundThreadResponse(
  key: string,
  value: string | number | boolean,
) {
  const callId = parseBackgroundThreadCallId(
    key,
    BACKGROUND_THREAD_RESPONSE_KEY_PREFIX,
  );
  if (!callId) {
    return;
  }

  const pendingCall = pendingRemoteCalls.get(callId);
  if (!pendingCall) {
    transportLog(`handleResponse: callId=${callId} no pending call`);
    return;
  }

  if (isAccountSwitchDiagnosticsEnabled()) {
    recordInboundFromBackground({
      kind: 'rpc',
      name: pendingCall.method,
      chars: typeof value === 'string' ? value.length : 0,
    });
  }

  const response = parseBackgroundThreadResponse(value);
  const isNotificationCall = isNotificationServiceMethod(pendingCall.method);
  const responseLog = `handleResponse: callId=${callId}, ok=${response?.ok}`;
  if (isNotificationCall) {
    transportLog(responseLog);
  } else {
    transportLog(
      `${responseLog}, errorName=${response?.error?.name || 'none'}, errorCode=${
        response?.error?.code ?? 'none'
      }`,
    );
  }
  if (!response) {
    switchToRemoteBroken(
      `Invalid background response payload. callId=${callId}`,
    );
    return;
  }

  cleanupPendingRemoteCall(callId);

  if (response.ok) {
    pendingCall.resolve(response.result);
    return;
  }

  const errorInfo = response.error;
  const errorMessage =
    errorInfo?.message ||
    `Background request failed without error payload. callId=${callId}`;
  // Restore only fields declared by the transport contract. The exhaustive
  // validator map makes protocol additions fail type-checking until this
  // rehydration path is updated as well.
  const error = rehydrateTransportError({
    errorMessage,
    errorInfo,
    callId,
    isNotificationCall,
  });
  pendingCall.reject(error);
}

function recordPerpsAppEventCensus(
  eventPayload: unknown,
  value: string | number | boolean,
  parseStartedAt: number,
) {
  const subType =
    (eventPayload as { subType?: string } | undefined)?.subType ?? 'unknown';
  recordPerpsCensus(
    `main.parseMs.${subType}`,
    performance.now() - parseStartedAt,
  );
  recordPerpsCensus(
    `main.inboundChars.${subType}`,
    typeof value === 'string' ? value.length : 0,
  );
}

function recordPerpsAtomCensus(name: string, chars: number) {
  if (!isPerpsPerfCensusEnabled()) {
    return;
  }
  recordPerpsCensus(`main.atomChars.${name}`, chars);
}

function handleBackgroundThreadJotaiStateUpdate(
  value: string | number | boolean,
) {
  const parseStartedAt = performance.now();
  const payload = parseBackgroundThreadJotaiStateBroadcastPayload(value);
  if (!payload) {
    return;
  }
  recordPerpsAtomCensus(
    payload.name,
    typeof value === 'string' ? value.length : 0,
  );
  if (isPerpsPerfCensusEnabled()) {
    recordPerpsCensus(
      `main.atomParseMs.${payload.name}`,
      performance.now() - parseStartedAt,
    );
  }
  if (isAccountSwitchDiagnosticsEnabled()) {
    recordInboundFromBackground({
      kind: 'atom',
      name: payload.name,
      chars: typeof value === 'string' ? value.length : 0,
    });
  }

  const applyStartedAt = performance.now();
  applyOrQueueJotaiStateBroadcast({
    name: payload.name,
    payload: payload.payload,
  });
  if (isPerpsPerfCensusEnabled()) {
    recordPerpsCensus(
      `main.atomApplyMs.${payload.name}`,
      performance.now() - applyStartedAt,
    );
  }
}

/**
 * Apply a batched jotai broadcast. Bg side coalesces same-microtask atom
 * writes into one SharedRPC slot to keep main JS thread task pressure low
 * during cascade bursts. Items are iterated in insertion order so derived
 * subscribers observe values in the same order as if each item had been
 * delivered via the single-broadcast path.
 */
function handleBackgroundThreadJotaiStateBatchUpdate(
  value: string | number | boolean,
) {
  const parseStartedAt = performance.now();
  const payload = parseBackgroundThreadJotaiStateBroadcastBatchPayload(value);
  if (!payload) {
    return;
  }
  if (isPerpsPerfCensusEnabled()) {
    recordPerpsCensus(
      'main.atomParseMs.batch',
      performance.now() - parseStartedAt,
    );
  }
  // One slot carries the whole batch, so split its size across the atoms in
  // it rather than charging each one for the batch.
  if (isAccountSwitchDiagnosticsEnabled()) {
    const chars = typeof value === 'string' ? value.length : 0;
    const charsPerItem = payload.items.length
      ? Math.round(chars / payload.items.length)
      : 0;
    for (const item of payload.items) {
      recordInboundFromBackground({
        kind: 'atom',
        name: item.name,
        chars: charsPerItem,
      });
    }
  }

  if (isPerpsPerfCensusEnabled()) {
    // An even split hides which atom made a batch large, so measure each
    // item's own payload (diagnostic-only cost).
    for (const item of payload.items) {
      recordPerpsAtomCensus(
        item.name,
        JSON.stringify(item.payload ?? null).length,
      );
    }
  }

  for (const item of payload.items) {
    const applyStartedAt = performance.now();
    applyOrQueueJotaiStateBroadcast({
      name: item.name,
      payload: item.payload,
    });
    if (isPerpsPerfCensusEnabled()) {
      recordPerpsCensus(
        `main.atomApplyMs.${item.name}`,
        performance.now() - applyStartedAt,
      );
    }
  }
}

function dispatchNativeStorageContractViolationFromBackground(
  violation: INativeStorageContractViolation,
) {
  appEventBus.dispatchInboundFromBackground({
    type: EAppEventBusNames.NativeStorageContractViolation,
    payload: violation,
    originNodeId: '',
  });
}

function drainNativeStorageContractViolationsFromSharedStore() {
  const sharedStore = getSharedStore();
  if (!sharedStore) {
    return;
  }
  drainPersistedNativeStorageContractViolations(
    sharedStore,
    dispatchNativeStorageContractViolationFromBackground,
  );
}

function handleBackgroundThreadAppEventUpdate(
  value: string | number | boolean,
) {
  const censusEnabled = isPerpsPerfCensusEnabled();
  const parseStartedAt = censusEnabled ? performance.now() : 0;
  const payload = parseBackgroundThreadAppEventBroadcastPayload(value);
  if (!payload) {
    return;
  }
  if (
    censusEnabled &&
    payload.eventName === EAppEventBusNames.HyperliquidDataUpdate
  ) {
    recordPerpsAppEventCensus(payload.payload, value, parseStartedAt);
  }
  if (isAccountSwitchDiagnosticsEnabled()) {
    recordInboundFromBackground({
      kind: 'event',
      name: payload.eventName,
      chars: typeof value === 'string' ? value.length : 0,
    });
  }

  if (payload.eventName === EAppEventBusNames.NativeStorageContractViolation) {
    const violation = parseNativeStorageContractViolation(payload.payload);
    if (!violation) {
      transportLog('ignored invalid native storage contract violation');
      return;
    }
    dispatchNativeStorageContractViolationFromBackground(violation);
    const sharedStore = getSharedStore();
    if (sharedStore) {
      deletePersistedNativeStorageContractViolation(sharedStore, violation.id);
    }
    return;
  }

  if (payload.eventName === NATIVE_SYNC_STORAGE_MUTATION_EVENT) {
    const mutation = parseNativeSyncStorageMutation(payload.payload);
    if (!mutation) {
      transportLog('ignored invalid native sync storage mutation');
      return;
    }
    (
      globalThis as INativeStorageGlobal
    ).__onekeyNativeSyncStorageApplyMutation?.(mutation);
    return;
  }

  // We are the main-thread foreground receiving a broadcast from the
  // background. Route through dispatchInboundFromBackground so we skip our
  // own echoes via originNodeId.
  appEventBus.dispatchInboundFromBackground({
    type: payload.eventName,
    payload: payload.payload,
    originNodeId: payload.originNodeId ?? '',
  });
}

function handleBackgroundThreadBridgeSend(value: string | number | boolean) {
  const payload = parseBackgroundThreadBridgeSendPayload(value);
  if (!payload) {
    return;
  }

  const bridge = mainThreadBridgeMap[payload.channel];
  if (!bridge || !bridge.globalOnMessageEnabled) {
    return;
  }

  // The bridge has the origin of its page from the first message on.
  if (
    payload.targetOrigin &&
    payload.targetOrigin !== bridge.remoteInfo?.origin
  ) {
    return;
  }

  bridge.requestSync({
    scope: payload.scope,
    data: payload.data,
  });
}

const WEBEMBED_BRIDGE_READY_TIMEOUT_MS = 30 * 1000;

export function serializeWebEmbedBridgeError(error: unknown): string {
  try {
    return serializeBackgroundThreadResponse(
      buildBackgroundThreadErrorResponse(error),
    );
  } catch {
    return JSON.stringify({
      ok: false,
      error: {
        name: 'WebEmbedBridgeResponseError',
        message: 'WebEmbed bridge response could not be serialized',
      },
    });
  }
}

async function handleWebEmbedBridgeRequest(
  sharedRPC: ISharedRPC,
  key: string,
  value: string | number | boolean,
) {
  const callId = key.slice(WEBEMBED_BRIDGE_REQUEST_KEY_PREFIX.length);
  const responseKey = buildWebEmbedBridgeResponseKey(callId);

  try {
    const data = typeof value === 'string' ? JSON.parse(value) : undefined;
    await ensureMainThreadWebEmbedReady();
    const bridge = mainThreadBridgeMap.webEmbed;
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'received',
        data,
        snapshot: () => ({
          bridge: mainThreadBridgeMap.webEmbed,
          // eslint-disable-next-line no-use-before-define -- callbacks run after module initialization
          generation: webEmbedMountGeneration,
          // eslint-disable-next-line no-use-before-define -- callbacks run after module initialization
          ready: webEmbedReady,
          platform: platformEnv.isNativeIOS ? 'ios' : 'android',
        }),
      });
    }

    if (!bridge || !isMainThreadWebEmbedReady()) {
      if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
        const { traceMobileLockdownWebEmbedBridge } =
          require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
        traceMobileLockdownWebEmbedBridge({
          runtime: 'main',
          callId,
          stage: 'response-writing',
        });
      }
      sharedRPC.write(
        responseKey,
        JSON.stringify({
          ok: false,
          error: { message: 'webEmbed bridge not available in main thread' },
        }),
      );
      if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
        const { traceMobileLockdownWebEmbedBridge } =
          require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
        traceMobileLockdownWebEmbedBridge({
          runtime: 'main',
          callId,
          stage: 'response-written',
        });
      }
      return;
    }

    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'request-sending',
      });
    }
    const result = await bridge.request({ scope: '$private', data });
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'request-returned',
        result,
      });
    }
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'response-writing',
      });
    }
    sharedRPC.write(responseKey, JSON.stringify({ ok: true, result }));
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'response-written',
      });
    }
  } catch (error) {
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'caught-error',
      });
    }
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'response-writing',
      });
    }
    sharedRPC.write(responseKey, serializeWebEmbedBridgeError(error));
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId,
        stage: 'response-written',
      });
    }
  }
}

function installBackgroundRuntimeObserver(sharedRPC: ISharedRPC) {
  if (!observerInstalled) {
    observerInstalled = true;
    // Value-inline messaging: the native notify callback delivers BOTH the
    // `callId` and the payload `value`, so handlers consume the inline value
    // directly — no read-back. The paired native (3.0.45) and `ISharedRPC`
    // both carry the `(callId, value)` form.
    sharedRPC.onWrite((callId, value) => {
      routeBackgroundMessage(
        {
          onReadySignal: () => handleRuntimeSignal(),
          onResponse: handleBackgroundThreadResponse,
          onJotaiStateBatch: (_callId, v) =>
            handleBackgroundThreadJotaiStateBatchUpdate(v),
          onJotaiState: (_callId, v) =>
            handleBackgroundThreadJotaiStateUpdate(v),
          onAppEvent: (_callId, v) => handleBackgroundThreadAppEventUpdate(v),
          onBridgeSend: (_callId, v) => handleBackgroundThreadBridgeSend(v),
          onWebEmbedRequest: (callIdKey, v) =>
            void handleWebEmbedBridgeRequest(sharedRPC, callIdKey, v),
        },
        callId,
        value,
      );
    });

    // Restart freshness (§4.6): tell native which SharedStore key this (main)
    // runtime owns, so the native invalidate("main") path clears it on
    // teardown and a restarted bg never reads a prior-life main-up.
    sharedRPC.registerReadinessKey(BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY);

    // Advertise that this main runtime knows how to consume opt-in wire
    // protocols (batched jotai broadcasts at the moment), and signal "main is
    // up". The capability payload is latched in SharedStore (bg reads it
    // synchronously); a content-less wake ping on SharedRPC edge-wakes bg to
    // re-read it. Bg only switches to the new protocols after observing the
    // bit, so a mismatch falls back to the legacy `onekey:bg:jotai:` keys.
    try {
      const sharedStore = getSharedStore();
      sharedStore?.set(
        BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY,
        serializeBackgroundThreadMainCapabilitiesPayload({
          jotaiStateBatch: true,
          mainRuntimeId: getHomeTokenMainRuntimeId(),
        }),
      );
      sharedRPC.write(BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY, '1');
    } catch (error) {
      transportLog(
        `failed to advertise main capabilities: ${(error as Error)?.message || String(error)}`,
      );
    }

    drainNativeStorageContractViolationsFromSharedStore();
  }

  if (transportState === 'idle') {
    transportState = 'starting';
    transportStartingAt = Date.now();
    transportLog(
      `transport → starting at +${transportStartingAt - jsEntryStart}ms from JS entry`,
    );
  }

  ensureReadyObservationWarning();
  handleRuntimeSignal();
}

function ensureBackgroundRuntimeObserver() {
  transportLog(
    `ensureObserver: enabled=${isNativeBackgroundThreadTransportEnabled()}, transportState=${transportState}, retryCount=${observerRetryCount}`,
  );
  if (!isNativeBackgroundThreadTransportEnabled()) {
    return;
  }

  const sharedRPC = getSharedRPC();
  if (sharedRPC) {
    installBackgroundRuntimeObserver(sharedRPC);
    return;
  }

  if (observerRetryTimer) {
    return;
  }

  if (transportState === 'idle') {
    transportState = 'starting';
    transportStartingAt = Date.now();
    transportLog(
      `transport → starting (retry path) at +${transportStartingAt - jsEntryStart}ms from JS entry`,
    );
    ensureReadyObservationWarning();
  }

  observerRetryTimer = setTimeout(() => {
    observerRetryTimer = undefined;
    observerRetryCount += 1;
    ensureBackgroundRuntimeObserver();
  }, OBSERVER_RETRY_MS);
}

async function ensureTransportReady() {
  if (!isNativeBackgroundThreadTransportEnabled()) {
    throw createTransportError('Native background thread transport disabled');
  }

  ensureBackgroundRuntimeObserver();
  if (transportState === 'ready') {
    return;
  }
  if (transportState === 'remote-broken') {
    throw createTransportError(getRemoteBrokenReason());
  }

  await new Promise<void>((resolve, reject) => {
    const waiter = { resolve, reject };
    readyWaiters.add(waiter);
    if (transportState === 'ready') {
      readyWaiters.delete(waiter);
      resolve();
    } else if (transportState === 'remote-broken') {
      readyWaiters.delete(waiter);
      reject(createTransportError(getRemoteBrokenReason()));
    }
  });
}

function callRemoteRequest(
  request: IBackgroundThreadRequest,
  localFallback: () => Promise<any>,
  options: IRemoteRequestOptions = {},
) {
  if (!isNativeBackgroundThreadTransportEnabled()) {
    return localFallback();
  }

  if (transportState === 'remote-broken') {
    return Promise.reject(createTransportError(getRemoteBrokenReason()));
  }

  const timeoutMs = getRemoteRequestTimeoutMs(request);
  const deadlineAt = Date.now() + timeoutMs;

  if (transportState === 'ready') {
    transportLog(
      `callRemoteRequest: ready, type=${request.type}, method=${'method' in request ? request.method : 'N/A'}`,
    );
    return dispatchRemoteRequest(request, localFallback, {
      deadlineAt,
      signal: options.signal,
    });
  }

  transportLog(
    `callRemoteRequest: queuing, transportState=${transportState}, type=${request.type}`,
  );

  // Push to queue BEFORE installing observer. ensureBackgroundRuntimeObserver may
  // synchronously trigger handleRuntimeSignal → dispatchQueuedCallsToRemote,
  // so the call must already be in the queue when that happens.
  const promise = new Promise((resolve, reject) => {
    queuedCallSequence += 1;
    const queueId = queuedCallSequence;
    const timer = setTimeout(() => {
      const index = queuedCalls.findIndex((call) => call.queueId === queueId);
      if (index === -1) {
        return;
      }
      const [queuedCall] = queuedCalls.splice(index, 1);
      if (queuedCall.signal && queuedCall.abortHandler) {
        queuedCall.signal.removeEventListener('abort', queuedCall.abortHandler);
      }
      reject(createRemoteRequestTimeoutError(request, timeoutMs));
    }, timeoutMs);
    const abortHandler = options.signal
      ? function handleQueuedCallAbort() {
          const index = queuedCalls.findIndex(
            (call) => call.queueId === queueId,
          );
          if (index === -1) {
            return;
          }
          const [queuedCall] = queuedCalls.splice(index, 1);
          clearTimeout(queuedCall.timer);
          options.signal?.removeEventListener('abort', handleQueuedCallAbort);
          reject(createRemoteRequestAbortError(request));
        }
      : undefined;

    const queuedCall: IQueuedCall = {
      queueId,
      request,
      localFallback,
      resolve,
      reject,
      deadlineAt,
      timer,
      signal: options.signal,
      abortHandler,
    };
    queuedCalls.push(queuedCall);

    if (options.signal && abortHandler) {
      options.signal.addEventListener('abort', abortHandler, { once: true });
      if (options.signal.aborted) {
        abortHandler();
        return;
      }
    }

    ensureBackgroundRuntimeObserver();
  });

  return promise;
}

function callServiceRequest(
  request: IBackgroundThreadServiceCallRequest,
  localFallback: () => Promise<any>,
  options?: IRemoteRequestOptions,
) {
  return callRemoteRequest(request, localFallback, options);
}

function callBridgeRequest(
  request: IBackgroundThreadBridgeCallRequest,
  localFallback: () => Promise<any>,
) {
  return callRemoteRequest(request, localFallback);
}

function emitAppEventRequest(
  request: {
    type: 'app-event';
    eventName: string;
    payload: unknown;
    originNodeId?: string;
  },
  localFallback: () => Promise<any>,
) {
  return callRemoteRequest(request, localFallback);
}

// Local readiness has TWO independent components and the gate must require
// BOTH:
//   (a) page-side JS handshake done — `webEmbedReady`, set by
//       `LoadWebEmbedWebViewComplete` (re-emitted by BG after the page sent
//       `webEmbedApiReady`) or by `checkBackgroundWebEmbedReady` falling back
//       to BG's canonical `serviceDApp.isWebEmbedApiReady` flag.
//   (b) main thread holds the JsBridge — `mainThreadBridgeMap.webEmbed`,
//       populated by `syncBridgeConnection` when `connectWebEmbedBridge`
//       runs on the WebView host.
// Normal first-mount populates (b) before (a), so the BG flag and (b)
// converge naturally. But across WebView re-mounts, or whenever BG's
// `isWebEmbedApiReady` is ahead of main's transport sync (event missed,
// listener not yet installed, etc.), (a) and (b) can drift. If we only
// gated on (a), the next call would skip waiting and crash with
// `webEmbed bridge not available on main thread`.
let webEmbedReady = false;
let expectedWebEmbedMountId: string | undefined;
let expectedWebEmbedMountSequence = 0;
let connectedWebEmbedMountId: string | undefined;
let connectedWebEmbedMountSequence: number | undefined;
// Bumped on every webEmbed teardown (null bridge sync). Used by
// `checkBackgroundWebEmbedReady` to discard a BG `true` read whose RPC was
// in flight across the unmount → next-mount boundary, so the stale flag
// can't promote (a) for a page that hasn't actually replayed its handshake.
let webEmbedMountGeneration = 0;
// BG canonical `isWebEmbedApiReady` is only authoritative when we know the
// flag belongs to the live mount. After a teardown, BG's `markWebEmbedApi
// NotReady` is fire-and-forget (see `WebViewWebEmbed/index.tsx`), so for a
// window between disconnect and BG actually clearing its flag, BG can still
// report the previous mount's stale `true`. The mount-generation guard
// only catches a teardown that happens *during* the BG RPC; it does NOT
// catch the case where the next-mount call fires entirely *after* a
// teardown, before BG has finished resetting. Disable the BG fallback
// path on every teardown, and re-enable only when `LoadWebEmbedWebView
// Complete` arrives — that event is BG-relayed *after* the new page sent
// `webEmbedApiReady`, so once we observe it BG's flag is fresh again.
let webEmbedBgFallbackEnabled = true;
let timedOutWebEmbedMountId: string | undefined;
const webEmbedReadyWaiters: Array<() => void> = [];

function isMainThreadWebEmbedReady(): boolean {
  return (
    webEmbedReady &&
    Boolean(mainThreadBridgeMap.webEmbed) &&
    Boolean(expectedWebEmbedMountId) &&
    connectedWebEmbedMountId === expectedWebEmbedMountId
  );
}

function flushWebEmbedReadyWaiters() {
  if (!isMainThreadWebEmbedReady()) return;
  webEmbedReadyWaiters.splice(0).forEach((cb) => cb());
}

function syncBridgeConnection(
  params: {
    channel: IBackgroundThreadBridgeChannel;
    bridge: JsBridgeBase | null;
    mountId?: string;
    mountSequence?: number;
  },
  localFallback: () => Promise<any>,
) {
  if (
    params.channel === 'webEmbed' &&
    !params.mountId &&
    expectedWebEmbedMountId
  ) {
    return Promise.resolve(false);
  }
  if (params.channel === 'webEmbed' && params.mountId) {
    if (
      params.bridge
        ? params.mountId !== expectedWebEmbedMountId ||
          params.mountSequence !== expectedWebEmbedMountSequence
        : params.mountId !== connectedWebEmbedMountId ||
          params.mountSequence !== connectedWebEmbedMountSequence
    ) {
      return Promise.resolve(false);
    }
  }
  mainThreadBridgeMap[params.channel] = params.bridge;
  if (params.channel === 'webEmbed') {
    connectedWebEmbedMountId = params.bridge ? params.mountId : undefined;
    connectedWebEmbedMountSequence = params.bridge
      ? params.mountSequence
      : undefined;
    if (params.bridge) {
      // A bridge effect can reconnect the same mounted page without another
      // page-ready message. Recheck the canonical owner after reconnecting.
      webEmbedBgFallbackEnabled = true;
      void checkBackgroundWebEmbedReady();
      // Bridge just came up — if BG-reported `webEmbedReady` already arrived
      // ahead of the transport sync, release any waiters now that gate (b)
      // is satisfied. `flushWebEmbedReadyWaiters` no-ops when (a) is still
      // false, so this is safe to call unconditionally.
      flushWebEmbedReadyWaiters();
    } else {
      // No live webEmbed bridge — reset (a) unconditionally. We must NOT gate
      // this on a previous bridge, because `checkBackgroundWebEmbedReady`
      // can flip (a) true from BG's canonical flag *before* main has ever
      // received a bridge. If we then ignored the null sync, a later mount
      // whose bridge syncs ahead of its own `webEmbedApiReady` would see
      // stale (a)=true + fresh (b)=true and `isMainThreadWebEmbedReady`
      // would falsely release, dispatching imageUtils calls to a not-yet-
      // ready page. Resetting on every null sync forces the next caller to
      // re-validate via BG and wait for the new ready signal.
      webEmbedReady = false;
      webEmbedMountGeneration += 1;
      webEmbedBgFallbackEnabled = false;
    }
  }
  if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
    if (params.channel === 'webEmbed') {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'main',
        callId: '0',
        stage: 'bridge-change',
      });
    }
  }
  return callRemoteRequest(
    {
      type: 'bridge-connect',
      channel: params.channel,
      connected: Boolean(params.bridge),
      origin: params.bridge?.remoteInfo?.origin,
      globalOnMessageEnabled: Boolean(params.bridge?.globalOnMessageEnabled),
    },
    localFallback,
  );
}

function installGlobalTransport() {
  getTransportGlobal().__onekeyNativeBackgroundThreadTransport = {
    callServiceRequest,
    emitAppEventRequest,
    callBridgeRequest,
    syncBridgeConnection,
    ensureReady: ensureTransportReady,
    getState: () => transportState,
    isEnabled: isNativeBackgroundThreadTransportEnabled,
  };
}

function installNativeStorageBridge() {
  const nativeStorageGlobal = globalThis as INativeStorageGlobal;
  nativeStorageGlobal.__onekeyNativeStorageIsTransportReady = () =>
    transportState === 'ready';
  nativeStorageGlobal.__onekeyNativeStorageCall = (
    request: INativeStorageRequest,
  ) =>
    callServiceRequest(
      {
        type: 'service-call',
        method: 'nativeStorage',
        params: [request],
        sync: false,
      },
      () =>
        Promise.reject(
          createTransportError(
            'Native storage requires the background runtime; UI fallback is forbidden',
          ),
        ),
    );
}

appEventBus.on(EAppEventBusNames.WebEmbedWebViewMountRequested, (payload) => {
  if (payload.mountSequence <= expectedWebEmbedMountSequence) {
    return;
  }
  expectedWebEmbedMountSequence = payload.mountSequence;
  expectedWebEmbedMountId = payload.mountId;
  timedOutWebEmbedMountId = undefined;
  webEmbedReady = false;
  webEmbedMountGeneration += 1;
  webEmbedBgFallbackEnabled = false;
});

appEventBus.on(EAppEventBusNames.WebEmbedWebViewNotReady, (payload) => {
  if (payload.mountId !== expectedWebEmbedMountId) {
    return;
  }
  webEmbedReady = false;
  webEmbedMountGeneration += 1;
  webEmbedBgFallbackEnabled = false;
});

appEventBus.on(EAppEventBusNames.LoadWebEmbedWebViewComplete, (payload) => {
  if (!payload || payload.mountId !== expectedWebEmbedMountId) {
    return;
  }
  timedOutWebEmbedMountId = undefined;
  webEmbedReady = true;
  // BG re-emits this event only *after* the live page sent
  // `webEmbedApiReady`, which means BG's canonical flag has been updated
  // for the current mount. Re-arm the fallback so post-teardown callers
  // can use it again.
  webEmbedBgFallbackEnabled = true;
  flushWebEmbedReadyWaiters();
});

// Backstop for the (rare) case where main missed the broadcasted
// `LoadWebEmbedWebViewComplete` — e.g. event fired before our cross-thread
// observer was wired, or some future refactor delays observer install. Ask
// BG for the canonical `isWebEmbedApiReady` flag once, and if BG says ready
// we mark local (a) ready. Whether the gate releases still depends on (b)
// — see `isMainThreadWebEmbedReady`.
async function checkBackgroundWebEmbedReady(): Promise<boolean> {
  // Skip BG fallback if a teardown has happened and no fresh
  // `LoadWebEmbedWebViewComplete` has arrived yet — BG's flag may still
  // hold the previous mount's stale `true`. Callers fall back to the
  // event-wait path; the next-mount event will set ready directly.
  if (!webEmbedBgFallbackEnabled) return false;
  // Capture the mount generation *before* the cross-thread fetch. If a
  // teardown happens while the RPC is in flight, the BG `true` we read
  // belongs to the previous mount — promoting it would race a fresh mount
  // whose page hasn't replayed `webEmbedApiReady` yet.
  const generationAtStart = webEmbedMountGeneration;
  try {
    const bgApiProxy = appGlobals?.$backgroundApiProxy;
    const state = await bgApiProxy?.serviceDApp?.getWebEmbedApiReadyState?.();
    if (
      state?.ready &&
      state.mountId === expectedWebEmbedMountId &&
      webEmbedMountGeneration === generationAtStart &&
      webEmbedBgFallbackEnabled
    ) {
      timedOutWebEmbedMountId = undefined;
      webEmbedReady = true;
      flushWebEmbedReadyWaiters();
      return isMainThreadWebEmbedReady();
    }
  } catch {
    // RPC failed (transport not yet up, or BG side error). Fall through to
    // event-wait path; it'll either succeed when the event arrives or time
    // out with a clear error.
  }
  return false;
}

async function awaitWebEmbedReady(timeoutMs: number): Promise<void> {
  if (isMainThreadWebEmbedReady()) return;
  if (await checkBackgroundWebEmbedReady()) return;
  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      const idx = webEmbedReadyWaiters.indexOf(onReady);
      if (idx !== -1) webEmbedReadyWaiters.splice(idx, 1);
      timedOutWebEmbedMountId = expectedWebEmbedMountId;
      reject(
        new OneKeyLocalError(`webEmbed not ready after ${timeoutMs / 1000}s`),
      );
    }, timeoutMs);
    webEmbedReadyWaiters.push(onReady);
    // Cover the race where either signal flipped between our gate check at
    // the top of this function and the listener push above.
    if (isMainThreadWebEmbedReady()) {
      const idx = webEmbedReadyWaiters.indexOf(onReady);
      if (idx !== -1) webEmbedReadyWaiters.splice(idx, 1);
      clearTimeout(timer);
      resolve();
    }
  });
}

function resetWebEmbedAfterBackgroundRestart() {
  if (!expectedWebEmbedMountId) return;
  webEmbedReady = false;
  webEmbedMountGeneration += 1;
  webEmbedBgFallbackEnabled = false;
  void appEventBus.emit(EAppEventBusNames.LoadWebEmbedWebView, undefined);
}

let pendingWebEmbedRecovery: Promise<void> | undefined;

function ensureMainThreadWebEmbedReady(): Promise<void> {
  if (isMainThreadWebEmbedReady()) return Promise.resolve();
  if (pendingWebEmbedRecovery) return pendingWebEmbedRecovery;
  if (
    mainThreadBridgeMap.webEmbed &&
    connectedWebEmbedMountId === expectedWebEmbedMountId &&
    timedOutWebEmbedMountId !== expectedWebEmbedMountId
  ) {
    const wait = awaitWebEmbedReady(WEBEMBED_BRIDGE_READY_TIMEOUT_MS).finally(
      () => {
        if (pendingWebEmbedRecovery === wait) {
          pendingWebEmbedRecovery = undefined;
        }
      },
    );
    pendingWebEmbedRecovery = wait;
    return wait;
  }

  let mountRequested = false;
  const onMountRequested = (payload: { mountId: string }) => {
    if (payload.mountId === expectedWebEmbedMountId) mountRequested = true;
  };
  const requestMount = () => {
    if (!mountRequested) {
      void appEventBus.emit(EAppEventBusNames.LoadWebEmbedWebView, undefined);
    }
  };
  appEventBus.on(
    EAppEventBusNames.WebEmbedWebViewMountRequested,
    onMountRequested,
  );
  const onProviderReady = (payload?: { probeId?: string }) => {
    if (!payload?.probeId) requestMount();
  };
  appEventBus.on(
    EAppEventBusNames.WebEmbedWebViewProviderReady,
    onProviderReady,
  );
  const recovery = awaitWebEmbedReady(WEBEMBED_BRIDGE_READY_TIMEOUT_MS).finally(
    () => {
      appEventBus.off(
        EAppEventBusNames.WebEmbedWebViewMountRequested,
        onMountRequested,
      );
      appEventBus.off(
        EAppEventBusNames.WebEmbedWebViewProviderReady,
        onProviderReady,
      );
      if (pendingWebEmbedRecovery === recovery)
        pendingWebEmbedRecovery = undefined;
    },
  );
  // Publish before emitting: a provider may synchronously request a mount or another call.
  pendingWebEmbedRecovery = recovery;
  requestMount();
  return recovery;
}

async function ensureMainThreadWebEmbedBridge(): Promise<JsBridgeBase> {
  await ensureMainThreadWebEmbedReady();
  const bridge = mainThreadBridgeMap.webEmbed;
  if (!bridge || !isMainThreadWebEmbedReady()) {
    throw new OneKeyLocalError('webEmbed bridge not available on main thread');
  }
  const origin = bridge.remoteInfo?.origin || '';
  if (!isWebEmbedApiAllowedOrigin(origin)) {
    throw new OneKeyLocalError(
      `webEmbed callImageUtils not allowed origin: ${origin || 'undefined'}`,
    );
  }
  return bridge;
}

async function callMainThreadWebEmbedImageUtils<T>(
  method: string,
  params: unknown[],
): Promise<T> {
  const bridge = await ensureMainThreadWebEmbedBridge();
  if (bridge !== mainThreadBridgeMap.webEmbed || !isMainThreadWebEmbedReady()) {
    throw new OneKeyLocalError('webEmbed bridge not available on main thread');
  }
  const result = await bridge.request({
    scope: '$private',
    data: { module: 'imageUtils', method, params },
  });
  return result as T;
}

function registerMainThreadImageEmbedBridge() {
  registerImageEmbedBridge({
    convertToBlackAndWhiteImageBase64: (img, mime) =>
      callMainThreadWebEmbedImageUtils<string>(
        'convertToBlackAndWhiteImageBase64',
        [img, mime],
      ),
    applyRoundedCorners: (params) =>
      callMainThreadWebEmbedImageUtils<string>('applyRoundedCorners', [params]),
    base64ImageToBitmap: (params) =>
      callMainThreadWebEmbedImageUtils<string>('base64ImageToBitmap', [params]),
    processImageBlur: (params) =>
      callMainThreadWebEmbedImageUtils<{
        hex: string;
        width: number;
        height: number;
      }>('processImageBlur', [params]),
  });
}

/** Expose startup milestones for the timing summary log. */
export function getTransportTimingMilestones() {
  return {
    jsEntryStart,
    transportStartingAt,
    transportReadyAt,
  };
}

export function setupMainThreadBackgroundRunner() {
  installGlobalTransport();
  installNativeStorageBridge();
  // Kept for version-locked rollback bundles. Current Metro graphs redirect
  // every package consumer to nativeAsyncStorageInstance, so this hook is inert.
  installAsyncStorageWriteForwarder();
  ensureBackgroundRuntimeObserver();
  // Only register on dual-thread native main: in single-thread native the
  // BG-side webembedApiProxy.ts already registers a serviceDApp-routed
  // adapter and `mainThreadBridgeMap` would be empty here. In dual-thread
  // mode the WebView lives on this thread, so we can call the local bridge
  // directly and skip the main → BG → main round-trip.
  if (
    platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread
  ) {
    registerMainThreadImageEmbedBridge();
  }
}

setupMainThreadBackgroundRunner();
