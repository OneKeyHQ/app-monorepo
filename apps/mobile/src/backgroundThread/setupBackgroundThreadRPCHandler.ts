import {
  type ISharedRPC,
  getSharedRPC,
  getSharedStore,
} from '@onekeyfe/react-native-background-thread';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { XMR_SYNC_WATCHDOG_MS } from '@onekeyhq/shared/src/config/xmr';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  getErrorLabel,
  toPlainErrorObject,
} from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  LogLevel,
  NativeLogger,
} from '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger';
import {
  type INativeStorageContractViolation,
  type INativeStorageGlobal,
  NATIVE_SYNC_STORAGE_MUTATION_EVENT,
} from '@onekeyhq/shared/src/storage/nativeStorageTypes';
import { extractAdaRemoteErrorDiagnostics } from '@onekeyhq/shared/src/utils/adaComposeTxPlanDiagnostics';

import {
  persistNativeStorageContractViolation,
  readPersistedNativeStorageContractViolations,
} from './nativeStorageContractViolationQueue';
import {
  BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY,
  BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY,
  BACKGROUND_THREAD_REQUEST_KEY_PREFIX,
  type IBackgroundThreadAppEventRequest,
  type IBackgroundThreadBridgeCallRequest,
  type IBackgroundThreadBridgeChannel,
  type IBackgroundThreadBridgeConnectRequest,
  type IBackgroundThreadBridgeSendPayload,
  type IBackgroundThreadBridgeStatePayload,
  type IBackgroundThreadJotaiStateBroadcastBatchPayload,
  type IBackgroundThreadJotaiStateBroadcastPayload,
  type IBackgroundThreadRequest,
  type IBackgroundThreadResponseErrorPayload,
  type IBackgroundThreadResponsePayload,
  type IBackgroundThreadServiceCallRequest,
  WEBEMBED_BRIDGE_RESPONSE_KEY_PREFIX,
  buildBackgroundThreadAppEventKey,
  buildBackgroundThreadBridgeSendKey,
  buildBackgroundThreadJotaiStateBatchKey,
  buildBackgroundThreadJotaiStateKey,
  buildBackgroundThreadResponseKey,
  buildSafeBackgroundThreadErrorData,
  buildWebEmbedBridgeRequestKey,
  isNotificationServiceMethod,
  parseBackgroundThreadCallId,
  parseBackgroundThreadMainCapabilitiesPayload,
  parseBackgroundThreadRequest,
  serializeBackgroundThreadAppEventBroadcastPayload,
  serializeBackgroundThreadBridgeSendPayload,
  serializeBackgroundThreadJotaiStateBroadcastBatchPayload,
  serializeBackgroundThreadJotaiStateBroadcastPayload,
  serializeBackgroundThreadResponse,
} from './rpcProtocol';
import {
  BACKGROUND_THREAD_READY_KEY,
  BACKGROUND_THREAD_READY_WAKE_KEY,
  buildBackgroundThreadFailedPayload,
  getBackgroundThreadBootId,
  serializeBackgroundThreadRuntimePayload,
} from './runtimeReady';

type IBackgroundRuntimeGlobal = typeof globalThis & {
  __setupBackgroundRPCHandler?: () => void;
  __onekeyNativeBackgroundThreadFlushPendingBridgeMessages?: () => void;
  __onekeyNativeBackgroundThreadJotaiBridge?: {
    broadcastStateUpdateFromBgToUi: (
      payload: IBackgroundThreadJotaiStateBroadcastPayload,
    ) => boolean;
    broadcastStateUpdateBatchFromBgToUi: (
      payload: IBackgroundThreadJotaiStateBroadcastBatchPayload,
    ) => boolean;
    // Reported as `true` once the main runtime has written its
    // capability advertisement to SharedRPC. `JotaiBgSync` consults this
    // predicate before emitting on the new `onekey:bg:jotai-batch:` keys
    // — otherwise a partial OTA / split-runtime mismatch (new bg + old
    // main) would silently drop every batched update.
    isMainBatchProtocolReady: () => boolean;
  };
  __onekeyNativeBackgroundThreadBridgeRelay?: {
    emitAppEventToUi: (payload: {
      eventName: string;
      payload: unknown;
      originNodeId?: string;
    }) => boolean;
    sendBridgeMessageToUi: (
      payload: IBackgroundThreadBridgeSendPayload,
    ) => boolean;
    getBridgeState: (
      channel: IBackgroundThreadBridgeChannel,
    ) => IBackgroundThreadBridgeStatePayload | undefined;
  };
};

type IBackgroundThreadRequestExecutor = (
  request:
    | IBackgroundThreadServiceCallRequest
    | IBackgroundThreadBridgeCallRequest,
) => Promise<unknown>;

const HANDLER_RETRY_MS = 50;
const MAX_HANDLER_RETRY_COUNT = 600;
// Periodic heartbeat that re-emits the ready signal so the main thread
// transport can auto-recover if it got stuck in `remote-broken` state
// (e.g. after a slow service call tripped the 30s request timeout while
// the background runtime itself was still healthy).
const HEARTBEAT_INTERVAL_MS = 10_000;

let requestExecutor: IBackgroundThreadRequestExecutor | undefined;
let handlerRetryCount = 0;
let handlerRetryTimer: ReturnType<typeof setTimeout> | undefined;
let handlerInstalled = false;
let readySignalEmitted = false;
let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
let backgroundInitializationFailure: Error | undefined;
// Tracks the main runtime's current advertised support for the batched
// jotai broadcast wire protocol. Mirrors whatever main last published so
// an OTA rollback (new bg bundle + older main bundle that no longer
// advertises batch support) flips us back to the legacy per-item path
// instead of writing keys the main observer can't decode.
let mainBatchProtocolReady = false;
let mainRuntimeReady = false;
// Ring buffer size for broadcast sequences (#48).
// If the producer wraps before the consumer reads a slot, the old message is lost.
// 4096 slots gives ~4K messages of headroom before overwrite.
// Sequences run 1..BROADCAST_RING_SIZE — `0` is reserved as an
// "uninitialized" sentinel so consumers can distinguish a fresh slot
// from a legitimate broadcast.
const BROADCAST_RING_SIZE = 4096;
let jotaiStateBroadcastSequence = 0;
let jotaiStateBroadcastBatchSequence = 0;
let appEventBroadcastSequence = 0;
let bridgeSendSequence = 0;

function logBgRpcTrace(message: string, level: 'info' | 'error' = 'info') {
  try {
    NativeLogger.write(
      level === 'error' ? LogLevel.Error : LogLevel.Info,
      `[BgRPC] ${message}`,
    );
  } catch {
    /* noop */
  }
}

function getBackgroundThreadErrorMessage(
  error: unknown,
  isNotificationCall: boolean,
) {
  if (isNotificationCall) {
    return 'notification-rpc-failure';
  }
  try {
    return getErrorLabel(error);
  } catch {
    return 'unreadable error';
  }
}

const SERIALIZED_BACKGROUND_THREAD_RESPONSE_FALLBACK =
  serializeBackgroundThreadResponse({
    ok: false,
    error: {
      name: 'BackgroundThreadResponseError',
      message: 'Background response failed',
    },
  });

function writeBackgroundThreadResponse({
  sharedRPC,
  responseKey,
  buildResponse,
  callId,
  requestLabel,
  isNotificationCall,
}: {
  sharedRPC: ISharedRPC;
  responseKey: string;
  buildResponse: () => IBackgroundThreadResponsePayload;
  callId: string;
  requestLabel: string;
  isNotificationCall: boolean;
}) {
  let serializedResponse = SERIALIZED_BACKGROUND_THREAD_RESPONSE_FALLBACK;
  let isFallbackResponse = false;
  try {
    serializedResponse = serializeBackgroundThreadResponse(buildResponse());
  } catch (serializationError) {
    isFallbackResponse = true;
    logBgRpcTrace(
      `serialize-fail callId=${callId}, request=${requestLabel}, error=${getBackgroundThreadErrorMessage(
        serializationError,
        isNotificationCall,
      )}`,
      'error',
    );
  }

  try {
    sharedRPC.write(responseKey, serializedResponse);
    return !isFallbackResponse;
  } catch (writeError) {
    logBgRpcTrace(
      `write-fail callId=${callId}, request=${requestLabel}, error=${getBackgroundThreadErrorMessage(
        writeError,
        isNotificationCall,
      )}`,
      'error',
    );
  }

  if (!isFallbackResponse) {
    try {
      sharedRPC.write(
        responseKey,
        SERIALIZED_BACKGROUND_THREAD_RESPONSE_FALLBACK,
      );
      logBgRpcTrace(
        `fallback-write-ok callId=${callId}, request=${requestLabel}`,
      );
    } catch (fallbackWriteError) {
      logBgRpcTrace(
        `fallback-write-fail callId=${callId}, request=${requestLabel}, error=${getBackgroundThreadErrorMessage(
          fallbackWriteError,
          isNotificationCall,
        )}`,
        'error',
      );
    }
  }

  return false;
}

const bridgeStateMap: Partial<
  Record<IBackgroundThreadBridgeChannel, IBackgroundThreadBridgeStatePayload>
> = {};
let handleWebEmbedBridgeResponse: (
  key: string,
  value: string | number | boolean,
) => void = () => {};

function buildErrorPayload(error: unknown, request: IBackgroundThreadRequest) {
  const runtimeError = error as
    | { $isHardwareError?: unknown; params?: unknown; detail?: unknown }
    | null
    | undefined;
  const {
    constructorName: _constructorName,
    data,
    stack: _stack,
    ...plainError
  } = toPlainErrorObject(error);
  const errorPayload: IBackgroundThreadResponseErrorPayload = {
    ...plainError,
    name: plainError.name || 'BackgroundThreadError',
    message: plainError.message || 'Unknown background thread error',
  };
  if (runtimeError?.$isHardwareError === true) {
    errorPayload.$isHardwareError = true;
  }
  const safeData = buildSafeBackgroundThreadErrorData(data, {
    request,
    message: errorPayload.message,
    error,
  });
  if (safeData) {
    errorPayload.data = safeData;
  }
  // Structured runtime errors (zcash wasm) keep params/detail for the UI.
  if (
    runtimeError?.params &&
    typeof runtimeError.params === 'object' &&
    !Array.isArray(runtimeError.params)
  ) {
    errorPayload.params = runtimeError.params as Record<string, unknown>;
  }
  if (typeof runtimeError?.detail === 'string') {
    errorPayload.detail = runtimeError.detail;
  }
  return {
    ok: false,
    error: errorPayload,
  } as const;
}

function emitBackgroundRuntimeSignal(
  payload: string,
  { allowRepeat = false }: { allowRepeat?: boolean } = {},
) {
  if (!allowRepeat && readySignalEmitted) {
    return true;
  }

  const sharedRPC = getSharedRPC();
  const sharedStore = getSharedStore();
  if (!sharedRPC || !sharedStore) {
    return false;
  }

  // Latch readiness in SharedStore (survives any number of main-side reads and
  // persists across restart until the native invalidate path clears it), then
  // fire a content-less wake ping so main re-reads it and flushes its queue.
  sharedStore.set(BACKGROUND_THREAD_READY_KEY, payload);
  sharedRPC.write(BACKGROUND_THREAD_READY_WAKE_KEY, '1');
  if (!allowRepeat) {
    readySignalEmitted = true;
  }
  return true;
}

function emitBackgroundRuntimeReadySignal() {
  if (!requestExecutor) {
    return false;
  }

  return emitBackgroundRuntimeSignal(serializeBackgroundThreadRuntimePayload());
}

function emitBackgroundRuntimeFailedSignal(error: unknown) {
  return emitBackgroundRuntimeSignal(
    serializeBackgroundThreadRuntimePayload(
      buildBackgroundThreadFailedPayload(
        (error as Error)?.message || 'Background runtime init failed',
      ),
    ),
    { allowRepeat: true },
  );
}

function emitBackgroundRuntimeStateSignal() {
  if (backgroundInitializationFailure) {
    return emitBackgroundRuntimeFailedSignal(backgroundInitializationFailure);
  }
  return emitBackgroundRuntimeReadySignal();
}

function startBackgroundRuntimeHeartbeat() {
  if (heartbeatTimer) {
    return;
  }
  heartbeatTimer = setInterval(() => {
    // Only heartbeat AFTER the initial ready signal has been emitted
    // and the request executor is wired up — this guarantees the
    // heartbeat never races ahead of the genuine ready signal.
    if (!readySignalEmitted || !requestExecutor) {
      return;
    }
    emitBackgroundRuntimeSignal(serializeBackgroundThreadRuntimePayload(), {
      allowRepeat: true,
    });
  }, HEARTBEAT_INTERVAL_MS);
}

function broadcastJotaiStateUpdateFromBgToUi(
  payload: IBackgroundThreadJotaiStateBroadcastPayload,
) {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return false;
  }

  jotaiStateBroadcastSequence =
    (jotaiStateBroadcastSequence % BROADCAST_RING_SIZE) + 1;
  sharedRPC.write(
    buildBackgroundThreadJotaiStateKey(`${jotaiStateBroadcastSequence}`),
    serializeBackgroundThreadJotaiStateBroadcastPayload(payload),
  );
  return true;
}

/**
 * Batched jotai broadcast: writes a single SharedRPC slot containing N atom
 * updates. Used by `JotaiBgSync` after coalescing same-microtask writes —
 * 2395 setAtomValue → ~150 micro-batch flushes per OK-perp/swap cascade burst.
 *
 * Wire format mirrors the single-broadcast path; the main runtime listens
 * for `BACKGROUND_THREAD_JOTAI_STATE_BATCH_KEY_PREFIX` keys and fan-out the
 * batch via `jotaiUpdateFromUiByBgBroadcast` in insertion order.
 */
function broadcastJotaiStateUpdateBatchFromBgToUi(
  payload: IBackgroundThreadJotaiStateBroadcastBatchPayload,
) {
  if (!payload.items || payload.items.length === 0) {
    return true;
  }
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return false;
  }

  jotaiStateBroadcastBatchSequence =
    (jotaiStateBroadcastBatchSequence % BROADCAST_RING_SIZE) + 1;
  sharedRPC.write(
    buildBackgroundThreadJotaiStateBatchKey(
      `${jotaiStateBroadcastBatchSequence}`,
    ),
    serializeBackgroundThreadJotaiStateBroadcastBatchPayload(payload),
  );
  return true;
}

function emitAppEventFromBgToUi(payload: {
  eventName: string;
  payload: unknown;
  originNodeId?: string;
}) {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return false;
  }

  appEventBroadcastSequence =
    (appEventBroadcastSequence % BROADCAST_RING_SIZE) + 1;
  sharedRPC.write(
    buildBackgroundThreadAppEventKey(`${appEventBroadcastSequence}`),
    serializeBackgroundThreadAppEventBroadcastPayload(payload),
  );
  return true;
}

function broadcastNativeStorageContractViolation(
  violation: INativeStorageContractViolation,
) {
  const sharedStore = getSharedStore();
  const persisted = sharedStore
    ? persistNativeStorageContractViolation(sharedStore, violation)
    : false;
  if (!persisted) {
    logBgRpcTrace(
      `failed to persist native storage contract violation id=${violation.id}`,
      'error',
    );
  }
  const delivered = mainRuntimeReady
    ? emitAppEventFromBgToUi({
        eventName: EAppEventBusNames.NativeStorageContractViolation,
        payload: violation,
      })
    : false;
  return persisted || delivered;
}

function rebroadcastPersistedNativeStorageContractViolations() {
  const sharedStore = getSharedStore();
  if (!mainRuntimeReady || !sharedStore) {
    return;
  }
  const { entries, invalidKeys } =
    readPersistedNativeStorageContractViolations(sharedStore);
  invalidKeys.forEach((key) => sharedStore.delete(key));
  entries.forEach(({ violation }) => {
    emitAppEventFromBgToUi({
      eventName: EAppEventBusNames.NativeStorageContractViolation,
      payload: violation,
    });
  });
}

function flushPendingNativeStorageContractViolations() {
  const runtimeGlobal = globalThis as INativeStorageGlobal;
  const queue = runtimeGlobal.__onekeyNativeStorageContractViolationQueue;
  if (!queue?.length) {
    return;
  }

  const pending = queue.splice(0);
  pending.forEach((violation) => {
    if (!broadcastNativeStorageContractViolation(violation)) {
      queue.push(violation);
    }
  });
}

function sendBridgeMessageFromBgToUi(
  payload: IBackgroundThreadBridgeSendPayload,
) {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return false;
  }

  bridgeSendSequence = (bridgeSendSequence % BROADCAST_RING_SIZE) + 1;
  sharedRPC.write(
    buildBackgroundThreadBridgeSendKey(`${bridgeSendSequence}`),
    serializeBackgroundThreadBridgeSendPayload(payload),
  );
  return true;
}

let webEmbedRuntimeProbeSequence = 0;
let pendingWebEmbedRuntimeProbe: string | undefined;

function adoptWebEmbedMainRuntime(mainRuntimeId: string | undefined) {
  if (!mainRuntimeId) return;
  const state = (appGlobals.$$webEmbedMainRuntime ??= {
    retiredRuntimeIds: new Set<string>(),
  });
  if (state.retiredRuntimeIds.has(mainRuntimeId)) return;
  // A native capability confirmation also invalidates proofs for the same current epoch.
  pendingWebEmbedRuntimeProbe = undefined;
  if (state.currentRuntimeId === mainRuntimeId) return;
  if (state.currentRuntimeId) {
    state.retiredRuntimeIds.add(state.currentRuntimeId);
    state.pendingMountRuntimeIds?.delete(state.currentRuntimeId);
  }
  state.currentRuntimeId = mainRuntimeId;
  if (state.pendingMountRuntimeIds?.delete(mainRuntimeId)) {
    // The first host cached a rejected activation. Replace it only after its epoch is trusted.
    void appEventBus.emit(EAppEventBusNames.LoadWebEmbedWebView, undefined);
  }
}

function handleAppEventRequest(request: IBackgroundThreadAppEventRequest) {
  if (request.eventName === EAppEventBusNames.WebEmbedWebViewProviderReady) {
    const payload = request.payload as
      | { mainRuntimeId?: unknown; probeId?: unknown }
      | undefined;
    const runtimeId = payload?.mainRuntimeId;
    const state = appGlobals.$$webEmbedMainRuntime;
    const isEligibleRuntime =
      request.originNodeId &&
      typeof runtimeId === 'string' &&
      runtimeId &&
      !state?.retiredRuntimeIds.has(runtimeId);
    if (payload?.probeId !== undefined) {
      if (
        isEligibleRuntime &&
        typeof payload.probeId === 'string' &&
        payload.probeId === pendingWebEmbedRuntimeProbe
      ) {
        adoptWebEmbedMainRuntime(runtimeId);
      }
      // Proof is not a new subscription: do not replay pending bootstrap requests.
      return true;
    }
    if (isEligibleRuntime && runtimeId !== state?.currentRuntimeId) {
      let advertisedRuntimeId: string | undefined;
      try {
        const advertised = parseBackgroundThreadMainCapabilitiesPayload(
          getSharedStore()?.get(BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY),
        )?.mainRuntimeId;
        if (typeof advertised === 'string') advertisedRuntimeId = advertised;
      } catch {
        // The live provider can prove its identity when no advertisement is readable.
      }
      if (
        advertisedRuntimeId === runtimeId ||
        (!advertisedRuntimeId && !state?.currentRuntimeId)
      ) {
        adoptWebEmbedMainRuntime(runtimeId);
      } else if (!advertisedRuntimeId) {
        webEmbedRuntimeProbeSequence += 1;
        pendingWebEmbedRuntimeProbe = `${getBackgroundThreadBootId()}-${webEmbedRuntimeProbeSequence}`;
        void appEventBus.emit(EAppEventBusNames.WebEmbedWebViewRuntimeProbe, {
          probeId: pendingWebEmbedRuntimeProbe,
        });
      }
    }
  }
  if (!request.originNodeId) {
    // Symmetric with BackgroundApi.emitEvent: warn loudly so a bridge
    // regression that drops originNodeId surfaces here too. Routing keeps
    // working (the empty-string sentinel never matches a real foreground
    // nodeId, so all foregrounds — including the original sender — fire),
    // and the sender double-fire serves as the visible failure mode.
    defaultLogger.app.eventBus.missingOriginNodeId({
      source: 'native bg-thread handleAppEventRequest',
      eventName: request.eventName,
    });
  }
  // We are the 'background' node receiving an event from the main-thread
  // foreground. Run background listeners AND fan-out to all foregrounds so
  // any sibling foreground (future-proof) also gets it. The original sender
  // identifies its own echo by originNodeId.
  appEventBus.dispatchInboundFromForeground({
    type: request.eventName,
    payload: request.payload,
    originNodeId: request.originNodeId ?? '',
  });
  return true;
}

function handleBridgeConnectRequest(
  request: IBackgroundThreadBridgeConnectRequest,
) {
  bridgeStateMap[request.channel] = {
    channel: request.channel,
    connected: request.connected,
    origin: request.origin,
    globalOnMessageEnabled: request.globalOnMessageEnabled,
  };
  (
    globalThis as IBackgroundRuntimeGlobal
  ).__onekeyNativeBackgroundThreadFlushPendingBridgeMessages?.();
  return true;
}

async function handleRequest(callId: string, value: string | number | boolean) {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return;
  }

  const responseKey = buildBackgroundThreadResponseKey(callId);
  const request = parseBackgroundThreadRequest(value);

  if (!request) {
    sharedRPC.write(
      responseKey,
      serializeBackgroundThreadResponse({
        ok: false,
        error: {
          name: 'BackgroundThreadRequestParseError',
          message: `Invalid background request payload. callId=${callId}`,
        },
      }),
    );
    return;
  }

  if (!requestExecutor) {
    if (request.type === 'app-event' || request.type === 'bridge-connect') {
      // handled below without the BackgroundApi executor
    } else {
      sharedRPC.write(
        responseKey,
        serializeBackgroundThreadResponse({
          ok: false,
          error: {
            name: 'BackgroundThreadExecutorUnavailableError',
            message: 'Background request executor is not ready',
          },
        }),
      );
      return;
    }
  }

  let requestLabel: string = request.type;
  const isNotificationCall =
    request.type === 'service-call' &&
    isNotificationServiceMethod(request.method);
  if (request.type === 'service-call') {
    requestLabel = isNotificationCall
      ? 'service-call:serviceNotification'
      : `service-call:${request.method}`;
  } else if (request.type === 'bridge-call') {
    requestLabel = `bridge-call:${request.payload.scope || 'unknown-scope'}`;
  }
  const shouldTracePendingInstallTask =
    request.type === 'service-call' &&
    (request.method === 'servicePendingInstallTask.processPendingInstallTask' ||
      request.method === 'serviceAppUpdate.dispatch');
  const requestStartedAt = Date.now();
  let traceHeartbeatTimer: ReturnType<typeof setInterval> | undefined;
  if (shouldTracePendingInstallTask) {
    logBgRpcTrace(`start callId=${callId}, request=${requestLabel}`);
    traceHeartbeatTimer = setInterval(() => {
      logBgRpcTrace(
        `heartbeat callId=${callId}, request=${requestLabel}, elapsedMs=${
          Date.now() - requestStartedAt
        }`,
      );
    }, 5000);
  }

  try {
    let result: unknown;
    logBgRpcTrace(`exec-start callId=${callId}, request=${requestLabel}`);
    switch (request.type) {
      case 'service-call':
      case 'bridge-call':
        result = await requestExecutor!(request);
        break;
      case 'app-event':
        result = handleAppEventRequest(request);
        break;
      case 'bridge-connect':
        result = handleBridgeConnectRequest(request);
        break;
      default:
        throw new OneKeyLocalError(
          `Background request type is not supported: ${(request as IBackgroundThreadRequest).type}`,
        );
    }
    logBgRpcTrace(
      `exec-done callId=${callId}, request=${requestLabel}, elapsedMs=${
        Date.now() - requestStartedAt
      }`,
    );
    const isOriginalResponseWritten = writeBackgroundThreadResponse({
      sharedRPC,
      responseKey,
      buildResponse: () => ({
        ok: true,
        result,
      }),
      callId,
      requestLabel,
      isNotificationCall,
    });
    if (isOriginalResponseWritten) {
      logBgRpcTrace(`write-ok callId=${callId}, request=${requestLabel}`);
    }
    if (shouldTracePendingInstallTask) {
      logBgRpcTrace(
        `done callId=${callId}, request=${requestLabel}, elapsedMs=${
          Date.now() - requestStartedAt
        }`,
      );
    }
  } catch (error) {
    logBgRpcTrace(
      `error callId=${callId}, request=${requestLabel}, elapsedMs=${
        Date.now() - requestStartedAt
      }, message=${getBackgroundThreadErrorMessage(error, isNotificationCall)}`,
      'error',
    );
    writeBackgroundThreadResponse({
      sharedRPC,
      responseKey,
      buildResponse: () => buildErrorPayload(error, request),
      callId,
      requestLabel,
      isNotificationCall,
    });
  } finally {
    if (traceHeartbeatTimer) {
      clearInterval(traceHeartbeatTimer);
    }
  }
}

function applyMainCapabilities() {
  const sharedStore = getSharedStore();
  if (!sharedStore) {
    return;
  }
  try {
    // Capabilities are latched in SharedStore (non-deleting `get`), woken via
    // BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY. Re-reading is idempotent.
    const raw = sharedStore.get(BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY);
    const payload = parseBackgroundThreadMainCapabilitiesPayload(raw);
    if (typeof payload?.mainRuntimeId === 'string') {
      adoptWebEmbedMainRuntime(payload.mainRuntimeId);
    }
    // Reflect main's currently advertised capability (bidirectional). Don't
    // latch — an OTA rollback can drop batch support and we must follow it
    // back down to the legacy path on the very next capability read.
    mainBatchProtocolReady = payload?.jotaiStateBatch === true;
    mainRuntimeReady = payload !== undefined;
    if (mainRuntimeReady) {
      rebroadcastPersistedNativeStorageContractViolations();
      flushPendingNativeStorageContractViolations();
    }
  } catch (error) {
    logBgRpcTrace(
      `failed to read main capabilities: ${(error as Error)?.message || String(error)}`,
      'error',
    );
  }
}

function installBackgroundRequestHandler() {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return false;
  }

  if (!handlerInstalled) {
    handlerInstalled = true;
    // Value-inline messaging: the native notify callback delivers `(callId,
    // value)` directly, as typed by `ISharedRPC` in the paired native (3.0.45).
    sharedRPC.onWrite((callId, value) => {
      // Handle webembed bridge responses from main thread
      if (callId.startsWith(WEBEMBED_BRIDGE_RESPONSE_KEY_PREFIX)) {
        handleWebEmbedBridgeResponse(callId, value);
        return;
      }

      // Main published new capabilities (+ "main is up") to SharedStore and
      // woke us; re-read the latched value.
      if (callId === BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY) {
        applyMainCapabilities();
        return;
      }

      const requestCallId = parseBackgroundThreadCallId(
        callId,
        BACKGROUND_THREAD_REQUEST_KEY_PREFIX,
      );
      if (!requestCallId) {
        return;
      }

      void handleRequest(requestCallId, value);
    });

    // Restart freshness (§4.6): tell native which SharedStore key this (bg)
    // runtime owns, so the native invalidate("background") path clears it on
    // teardown and a restarted main never reads a prior-life bg-ready.
    sharedRPC.registerReadinessKey(BACKGROUND_THREAD_READY_KEY);

    // Catch the case where the main runtime advertised its capabilities
    // before this handler was installed (handler retry path on bg startup,
    // or main thread came up first). The onWrite hook covers future
    // wake pings; this synchronous read covers the already-latched value.
    applyMainCapabilities();
  }

  flushPendingNativeStorageContractViolations();

  return true;
}

function scheduleBackgroundHandlerInstall() {
  if (
    handlerRetryTimer ||
    handlerRetryCount >= MAX_HANDLER_RETRY_COUNT ||
    handlerInstalled
  ) {
    return;
  }

  handlerRetryTimer = setTimeout(() => {
    handlerRetryTimer = undefined;
    handlerRetryCount += 1;

    if (!installBackgroundRequestHandler()) {
      scheduleBackgroundHandlerInstall();
      return;
    }

    if (!emitBackgroundRuntimeStateSignal()) {
      scheduleBackgroundHandlerInstall();
    }
  }, HANDLER_RETRY_MS);
}

function ensureBackgroundRequestHandlerInstalled() {
  try {
    if (!installBackgroundRequestHandler()) {
      scheduleBackgroundHandlerInstall();
      return;
    }

    if (!emitBackgroundRuntimeStateSignal()) {
      scheduleBackgroundHandlerInstall();
    }
  } catch (error) {
    if (!emitBackgroundRuntimeFailedSignal(error)) {
      scheduleBackgroundHandlerInstall();
    }
  }
}

export function setBackgroundThreadRequestExecutor(
  executor: IBackgroundThreadRequestExecutor,
) {
  backgroundInitializationFailure = undefined;
  requestExecutor = executor;
  ensureBackgroundRequestHandlerInstalled();
}

export function reportBackgroundThreadInitializationFailure(error: unknown) {
  backgroundInitializationFailure =
    error instanceof Error
      ? error
      : new OneKeyLocalError('Background runtime initialization failed');
  requestExecutor = undefined;
  readySignalEmitted = false;
  ensureBackgroundRequestHandlerInstalled();
}

// --- WebEmbed bridge reverse RPC (background → main thread) ---

const WEBEMBED_BRIDGE_CALL_TIMEOUT_MS = 30_000;

// Local-wallet runtimes serialize calls behind one carrier lease, so any method can wait out a sync turn (5-minute watchdog).
const WEBEMBED_MODULE_TIMEOUTS_MS: Record<
  string,
  { default: number; methods?: Record<string, number> }
> = {
  chainZcash: { default: 360_000, methods: { provePczt: 540_000 } },
  // One scan step covers up to 1000 blocks; a send fetches decoys over several requests.
  chainXmr: {
    default: 120_000,
    methods: { syncStep: XMR_SYNC_WATCHDOG_MS },
  },
};

export function getWebEmbedBridgeCallTimeoutMs(data: unknown): number {
  const request = data as { module?: unknown; method?: unknown } | null;
  const moduleTimeouts =
    typeof request?.module === 'string'
      ? WEBEMBED_MODULE_TIMEOUTS_MS[request.module]
      : undefined;
  if (!moduleTimeouts) {
    return WEBEMBED_BRIDGE_CALL_TIMEOUT_MS;
  }
  if (typeof request?.method === 'string') {
    return moduleTimeouts.methods?.[request.method] ?? moduleTimeouts.default;
  }
  return WEBEMBED_BRIDGE_CALL_TIMEOUT_MS;
}
let webEmbedBridgeCallSequence = 0;
const pendingWebEmbedBridgeCalls = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
    module?: string;
  }
>();

// Local-wallet runtimes throw structured errors; other modules surface the message only.
const STRUCTURED_ERROR_WEBEMBED_MODULES = new Set(['chainZcash', 'chainXmr']);

export function rehydrateWebEmbedBridgeError(
  errorInfo?: IBackgroundThreadResponseErrorPayload,
  module?: string,
): OneKeyLocalError {
  const error = new OneKeyLocalError(
    errorInfo?.message || 'WebEmbed bridge call failed',
  );
  if (module === 'chainAdaLegacy') {
    const diagnostics = extractAdaRemoteErrorDiagnostics(errorInfo);
    if (diagnostics) {
      Object.assign(error, { payload: diagnostics });
    }
    return error;
  }
  if (!module || !STRUCTURED_ERROR_WEBEMBED_MODULES.has(module)) {
    return error;
  }
  return Object.assign(error, errorInfo);
}

handleWebEmbedBridgeResponse = (
  key: string,
  value: string | number | boolean,
) => {
  const callId = key.slice(WEBEMBED_BRIDGE_RESPONSE_KEY_PREFIX.length);
  if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
    const { traceMobileLockdownWebEmbedBridge } =
      require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
    traceMobileLockdownWebEmbedBridge({
      runtime: 'background',
      callId,
      stage: 'received',
    });
  }
  const pending = pendingWebEmbedBridgeCalls.get(callId);
  if (!pending) {
    return;
  }
  pendingWebEmbedBridgeCalls.delete(callId);
  clearTimeout(pending.timer);

  try {
    const response = typeof value === 'string' ? JSON.parse(value) : undefined;
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'background',
        callId,
        stage: 'response-received',
        result: response?.result,
      });
    }
    if (response?.ok) {
      if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
        const { traceMobileLockdownWebEmbedBridge } =
          require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
        traceMobileLockdownWebEmbedBridge({
          runtime: 'background',
          callId,
          stage: 'resolving',
        });
      }
      pending.resolve(response.result);
    } else {
      if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
        const { traceMobileLockdownWebEmbedBridge } =
          require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
        traceMobileLockdownWebEmbedBridge({
          runtime: 'background',
          callId,
          stage: 'rejecting',
        });
      }
      pending.reject(
        rehydrateWebEmbedBridgeError(response?.error, pending.module),
      );
    }
  } catch (error) {
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'background',
        callId,
        stage: 'caught-error',
      });
    }
    pending.reject(error);
  }
};

export function callWebEmbedBridgeViaMainThread(
  data: unknown,
): Promise<unknown> {
  const sharedRPC = getSharedRPC();
  if (!sharedRPC) {
    return Promise.reject(
      new OneKeyLocalError('SharedRPC unavailable for webEmbed bridge call'),
    );
  }

  webEmbedBridgeCallSequence += 1;
  const callId = `${getBackgroundThreadBootId()}:${webEmbedBridgeCallSequence}`;
  const timeoutMs = getWebEmbedBridgeCallTimeoutMs(data);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
        const { traceMobileLockdownWebEmbedBridge } =
          require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
        traceMobileLockdownWebEmbedBridge({
          runtime: 'background',
          callId,
          stage: 'rpc-timeout',
        });
      }
      pendingWebEmbedBridgeCalls.delete(callId);
      reject(
        new OneKeyLocalError(
          `WebEmbed bridge call timeout (${timeoutMs / 1000}s)`,
        ),
      );
    }, timeoutMs);

    const module = (data as { module?: unknown } | null)?.module;
    pendingWebEmbedBridgeCalls.set(callId, {
      resolve,
      reject,
      timer,
      module: typeof module === 'string' ? module : undefined,
    });

    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'background',
        callId,
        stage: 'sending',
        data,
      });
    }
    sharedRPC.write(
      buildWebEmbedBridgeRequestKey(callId),
      JSON.stringify(data),
    );
    if (process.env.ONEKEY_MOBILE_LOCKDOWN_E2E) {
      const { traceMobileLockdownWebEmbedBridge } =
        require('../security/mobileLockdownWebEmbedReleaseCheck') as typeof import('../security/mobileLockdownWebEmbedReleaseCheck');
      traceMobileLockdownWebEmbedBridge({
        runtime: 'background',
        callId,
        stage: 'sent',
      });
    }
  });
}

// A remounted WebView never answers the old one's calls; fail them now, not at their timeouts.
export function rejectPendingWebEmbedBridgeCalls(reason: string) {
  const pending = [...pendingWebEmbedBridgeCalls.values()];
  pendingWebEmbedBridgeCalls.clear();
  for (const call of pending) {
    clearTimeout(call.timer);
    call.reject(new OneKeyLocalError(reason));
  }
}

// --- end WebEmbed bridge reverse RPC ---

export function setupBackgroundThreadRPCHandler() {
  const runtimeGlobal = globalThis as IBackgroundRuntimeGlobal;
  const nativeStorageGlobal = globalThis as INativeStorageGlobal;

  nativeStorageGlobal.__onekeyNativeStorageContractViolationBroadcast =
    broadcastNativeStorageContractViolation;
  nativeStorageGlobal.__onekeyNativeSyncStorageBroadcast = (mutation) =>
    emitAppEventFromBgToUi({
      eventName: NATIVE_SYNC_STORAGE_MUTATION_EVENT,
      payload: mutation,
    });

  runtimeGlobal.__setupBackgroundRPCHandler = () => {
    ensureBackgroundRequestHandlerInstalled();
  };
  runtimeGlobal.__onekeyNativeBackgroundThreadJotaiBridge = {
    broadcastStateUpdateFromBgToUi: broadcastJotaiStateUpdateFromBgToUi,
    broadcastStateUpdateBatchFromBgToUi:
      broadcastJotaiStateUpdateBatchFromBgToUi,
    isMainBatchProtocolReady: () => mainBatchProtocolReady,
  };
  runtimeGlobal.__onekeyNativeBackgroundThreadBridgeRelay = {
    emitAppEventToUi: emitAppEventFromBgToUi,
    sendBridgeMessageToUi: sendBridgeMessageFromBgToUi,
    getBridgeState: (channel) => bridgeStateMap[channel],
  };
  // Expose reverse RPC for webEmbed bridge calls from background thread
  (globalThis as any).__onekeyCallWebEmbedBridgeViaMainThread =
    callWebEmbedBridgeViaMainThread;
  (globalThis as any).__onekeyRejectPendingWebEmbedBridgeCalls =
    rejectPendingWebEmbedBridgeCalls;

  ensureBackgroundRequestHandlerInstalled();
  startBackgroundRuntimeHeartbeat();
}

setupBackgroundThreadRPCHandler();
