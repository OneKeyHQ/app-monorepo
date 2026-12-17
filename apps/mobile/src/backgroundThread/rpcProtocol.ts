import {
  isLocallyCreatedSwapReviewQuoteExpiredError,
  isLocallyCreatedSwapReviewSigningFailure,
} from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import {
  BROADCAST_TX_CONTEXT_DATA_FIELD,
  getBroadcastTxContextFromData,
} from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorData';
import {
  type ILocalSecretEnvelopeCredentialErrorData,
  LOCAL_SECRET_ENVELOPE_CREDENTIAL_ERROR_DATA_TYPE,
  LOCAL_SECRET_ENVELOPE_ERROR_DATA_TYPE_FIELD,
} from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';
import { getNativeStorageMigrationRecoveryTarget } from '@onekeyhq/shared/src/storage/nativeStorageTypes';
import { EBinanceDepositLocalErrorCode } from '@onekeyhq/shared/types/binanceDeposit';

import type {
  IInjectedProviderNamesStrings,
  IJsBridgeMessagePayload,
} from '@onekeyfe/cross-inpage-provider-types';

export type IBackgroundThreadTransportState =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'remote-broken';

export type IBackgroundThreadBridgeChannel = 'dapp' | 'webEmbed';

export type IBackgroundThreadServiceCallRequest = {
  type: 'service-call';
  method: string;
  params: Array<any>;
  sync: boolean;
};

export function isNotificationServiceMethod(
  method: string | undefined,
): boolean {
  return method?.startsWith('serviceNotification.') === true;
}

export type IBackgroundThreadBridgeCallRequest = {
  type: 'bridge-call';
  payload: IJsBridgeMessagePayload;
};

export type IBackgroundThreadBridgeConnectRequest = {
  type: 'bridge-connect';
  channel: IBackgroundThreadBridgeChannel;
  connected: boolean;
  origin?: string;
  globalOnMessageEnabled: boolean;
};

export type IBackgroundThreadAppEventRequest = {
  type: 'app-event';
  eventName: string;
  payload: unknown;
  /** appEventBus nodeId of the originating runtime; used to skip self-echo. */
  originNodeId?: string;
};

export type IBackgroundThreadRequest =
  | IBackgroundThreadServiceCallRequest
  | IBackgroundThreadBridgeCallRequest
  | IBackgroundThreadBridgeConnectRequest
  | IBackgroundThreadAppEventRequest;

export type IBackgroundThreadJotaiStateBroadcastPayload = {
  name: string;
  payload: any;
};

/**
 * Batched payload for jotai state broadcasts. Coalesces multiple atom writes
 * into a single SharedRPC slot to reduce main JS thread task pressure during
 * cascade bursts (e.g. when a slow service response triggers dozens of
 * downstream setAtomValue calls in the same microtask).
 *
 * Items are pre-deduplicated by name on the bg side (last value wins) and
 * iteration order matches first-insertion order — see
 * jotaiBgSync.flushBroadcastMicroBatch.
 */
export type IBackgroundThreadJotaiStateBroadcastBatchPayload = {
  items: Array<IBackgroundThreadJotaiStateBroadcastPayload>;
};

export type IBackgroundThreadAppEventBroadcastPayload = {
  eventName: string;
  payload: unknown;
  /** appEventBus nodeId of the originating runtime; used to skip self-echo. */
  originNodeId?: string;
};

export type IBackgroundThreadBridgeSendPayload = {
  channel: IBackgroundThreadBridgeChannel;
  scope: IInjectedProviderNamesStrings;
  data: unknown;
  targetOrigin?: string;
};

export type IBackgroundThreadBridgeStatePayload = {
  channel: IBackgroundThreadBridgeChannel;
  connected: boolean;
  origin?: string;
  globalOnMessageEnabled: boolean;
};

export type IBackgroundThreadResponseErrorPayload = {
  name: string;
  message: string;
  stack?: string;
  // Preserve OneKeyError metadata across RPC so toast/i18n/dedup keep working.
  autoToast?: boolean;
  className?: string;
  $isHardwareError?: boolean;
  code?: string | number;
  key?: string;
  requestId?: string;
  httpStatusCode?: number;
  data?: unknown;
  info?: unknown;
  payload?: unknown;
  reconnect?: boolean;
  params?: Record<string, unknown>;
  detail?: string;
};

export type IBackgroundThreadResponsePayload = {
  ok: boolean;
  result?: unknown;
  error?: IBackgroundThreadResponseErrorPayload;
};

export const BACKGROUND_THREAD_REQUEST_KEY_PREFIX = 'onekey:bg:req:';
export const BACKGROUND_THREAD_RESPONSE_KEY_PREFIX = 'onekey:bg:res:';
export const BACKGROUND_THREAD_JOTAI_STATE_KEY_PREFIX = 'onekey:bg:jotai:';
export const BACKGROUND_THREAD_JOTAI_STATE_BATCH_KEY_PREFIX =
  'onekey:bg:jotai-batch:';
export const BACKGROUND_THREAD_APP_EVENT_KEY_PREFIX = 'onekey:bg:event:';
export const BACKGROUND_THREAD_BRIDGE_SEND_KEY_PREFIX = 'onekey:bg:bridge:';
export const WEBEMBED_BRIDGE_REQUEST_KEY_PREFIX = 'onekey:webembed:req:';
export const WEBEMBED_BRIDGE_RESPONSE_KEY_PREFIX = 'onekey:webembed:resp:';

// Static (single-slot) key the main runtime writes once on observer install
// to advertise which optional wire protocols it understands. The bg runtime
// reads / observes this slot and only switches to opt-in protocols (jotai
// batch broadcast etc.) after the matching capability bit is set, so a
// partial OTA / split-runtime mismatch can't silently drop batched updates.
// SharedStore key holding main's latched capability advertisement (+ doubling
// as the "main is up" liveness signal). Read synchronously by bg via
// `sharedStore.get`.
export { BACKGROUND_THREAD_MAIN_CAPABILITIES_KEY } from '@onekeyhq/shared/src/utils/homeTokenRequest';
// SharedRPC content-less wake ping fired after main updates its latched
// capabilities in SharedStore (SharedStore has no notify). Edge-wakes bg to
// re-read the capabilities key. Value is irrelevant.
export const BACKGROUND_THREAD_MAIN_CAPABILITIES_WAKE_KEY =
  'onekey:bg:main-caps-wake';

export type IBackgroundThreadMainCapabilitiesPayload = {
  jotaiStateBatch?: boolean;
  mainRuntimeId?: string;
};

export function serializeBackgroundThreadMainCapabilitiesPayload(
  payload: IBackgroundThreadMainCapabilitiesPayload,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadMainCapabilitiesPayload(
  value: string | number | boolean | undefined,
): IBackgroundThreadMainCapabilitiesPayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadMainCapabilitiesPayload>;
    if (typeof payload !== 'object' || payload === null) {
      return undefined;
    }
    return payload as IBackgroundThreadMainCapabilitiesPayload;
  } catch {
    return undefined;
  }
}

export function buildBackgroundThreadRequestKey(callId: string) {
  return `${BACKGROUND_THREAD_REQUEST_KEY_PREFIX}${callId}`;
}

export function buildBackgroundThreadResponseKey(callId: string) {
  return `${BACKGROUND_THREAD_RESPONSE_KEY_PREFIX}${callId}`;
}

export function buildBackgroundThreadJotaiStateKey(callId: string) {
  return `${BACKGROUND_THREAD_JOTAI_STATE_KEY_PREFIX}${callId}`;
}

export function buildBackgroundThreadJotaiStateBatchKey(callId: string) {
  return `${BACKGROUND_THREAD_JOTAI_STATE_BATCH_KEY_PREFIX}${callId}`;
}

export function buildBackgroundThreadAppEventKey(callId: string) {
  return `${BACKGROUND_THREAD_APP_EVENT_KEY_PREFIX}${callId}`;
}

export function buildBackgroundThreadBridgeSendKey(callId: string) {
  return `${BACKGROUND_THREAD_BRIDGE_SEND_KEY_PREFIX}${callId}`;
}

export function buildWebEmbedBridgeRequestKey(callId: string) {
  return `${WEBEMBED_BRIDGE_REQUEST_KEY_PREFIX}${callId}`;
}

export function buildWebEmbedBridgeResponseKey(callId: string) {
  return `${WEBEMBED_BRIDGE_RESPONSE_KEY_PREFIX}${callId}`;
}

export function parseBackgroundThreadCallId(
  key: string,
  prefix: string,
): string | undefined {
  if (!key.startsWith(prefix)) {
    return undefined;
  }

  const callId = key.slice(prefix.length);
  if (!callId) {
    return undefined;
  }

  return callId;
}

export function serializeBackgroundThreadRequest(
  payload: IBackgroundThreadRequest,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadRequest(
  value: string | number | boolean | undefined,
): IBackgroundThreadRequest | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(value) as Partial<IBackgroundThreadRequest>;
    switch (payload.type) {
      case 'service-call':
        if (
          typeof payload.method !== 'string' ||
          !Array.isArray(payload.params) ||
          typeof payload.sync !== 'boolean'
        ) {
          return undefined;
        }
        return payload as IBackgroundThreadServiceCallRequest;
      case 'bridge-call':
        if (!payload.payload || typeof payload.payload !== 'object') {
          return undefined;
        }
        return payload as IBackgroundThreadBridgeCallRequest;
      case 'bridge-connect':
        if (
          (payload.channel !== 'dapp' && payload.channel !== 'webEmbed') ||
          typeof payload.connected !== 'boolean' ||
          typeof payload.globalOnMessageEnabled !== 'boolean' ||
          (payload.origin !== undefined && typeof payload.origin !== 'string')
        ) {
          return undefined;
        }
        return payload as IBackgroundThreadBridgeConnectRequest;
      case 'app-event':
        if (typeof payload.eventName !== 'string') {
          return undefined;
        }
        return payload as IBackgroundThreadAppEventRequest;
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

export function serializeBackgroundThreadResponse(
  payload: IBackgroundThreadResponsePayload,
) {
  return JSON.stringify(payload);
}

export function buildBackgroundThreadErrorResponse(
  error: unknown,
): IBackgroundThreadResponsePayload {
  const runtimeError = error as Error & {
    autoToast?: unknown;
    className?: unknown;
    $isHardwareError?: unknown;
    code?: unknown;
    key?: unknown;
    requestId?: unknown;
    httpStatusCode?: unknown;
    data?: unknown;
    payload?: unknown;
    params?: unknown;
    detail?: unknown;
  };
  const errorPayload: IBackgroundThreadResponseErrorPayload = {
    name: runtimeError?.name || 'BackgroundThreadError',
    message: runtimeError?.message || 'Unknown background thread error',
  };
  if (typeof runtimeError?.stack === 'string') {
    errorPayload.stack = runtimeError.stack;
  }
  if (typeof runtimeError?.autoToast === 'boolean') {
    errorPayload.autoToast = runtimeError.autoToast;
  }
  if (typeof runtimeError?.className === 'string') {
    errorPayload.className = runtimeError.className;
  }
  if (runtimeError?.$isHardwareError === true) {
    errorPayload.$isHardwareError = true;
  }
  if (
    typeof runtimeError?.code === 'string' ||
    typeof runtimeError?.code === 'number'
  ) {
    errorPayload.code = runtimeError.code;
  }
  if (typeof runtimeError?.key === 'string') {
    errorPayload.key = runtimeError.key;
  }
  if (typeof runtimeError?.requestId === 'string') {
    errorPayload.requestId = runtimeError.requestId;
  }
  if (typeof runtimeError?.httpStatusCode === 'number') {
    errorPayload.httpStatusCode = runtimeError.httpStatusCode;
  }
  const safeData = buildSafeBackgroundThreadErrorData(runtimeError?.data);
  if (safeData) {
    errorPayload.data = safeData;
  }
  if (runtimeError?.payload !== undefined) {
    errorPayload.payload = runtimeError.payload;
  }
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
  return { ok: false, error: errorPayload };
}

export function buildSafeBackgroundThreadErrorData(
  data: unknown,
  context?: {
    request: IBackgroundThreadRequest;
    message: string;
    error?: unknown;
  },
) {
  if (
    context?.request.type === 'service-call' &&
    context.request.method === 'serviceHyperliquidExchange.updateLeverage' &&
    data &&
    typeof data === 'object' &&
    'leverageUpdateNotApplied' in data &&
    data.leverageUpdateNotApplied === true
  ) {
    return { leverageUpdateNotApplied: true };
  }
  if (
    context?.request.type === 'service-call' &&
    context.request.method === 'serviceSend.signAndSendTransaction' &&
    isLocallyCreatedSwapReviewSigningFailure(context.error)
  ) {
    return { swapReviewSigningFailedBeforeBroadcast: true };
  }
  if (
    context?.request.type === 'service-call' &&
    (context.request.method === 'serviceSend.signAndSendTransaction' ||
      context.request.method === 'serviceSend.batchSignAndSendTransaction') &&
    isLocallyCreatedSwapReviewQuoteExpiredError(context.error) &&
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'swapReviewQuoteExpiredBeforeBroadcast' in data &&
    data.swapReviewQuoteExpiredBeforeBroadcast === true &&
    'definitelyNotSubmitted' in data &&
    typeof data.definitelyNotSubmitted === 'boolean'
  ) {
    return {
      swapReviewQuoteExpiredBeforeBroadcast: true,
      definitelyNotSubmitted: data.definitelyNotSubmitted,
    };
  }
  if (
    context?.request.type === 'service-call' &&
    context.request.method === 'serviceBinanceDeposit.verifyBeforeSign' &&
    (context.error as { code?: unknown } | undefined)?.code ===
      EBinanceDepositLocalErrorCode.BelowMinimum &&
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'minAmount' in data
  ) {
    const { minAmount } = data;
    // Leave room for toFixed() to expand the session minimum's exponent.
    if (
      typeof minAmount === 'string' &&
      minAmount.length <= 512 &&
      /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(minAmount)
    ) {
      return { minAmount };
    }
  }
  const broadcastTxContext = getBroadcastTxContextFromData(data);
  // Lets bg tell a privacy runtime that is down from an ordinary failure.
  const runtimeFailure =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as { privacyChainRuntimeFailure?: unknown })
          .privacyChainRuntimeFailure
      : undefined;
  const runtimeFailureData =
    typeof runtimeFailure === 'string'
      ? { privacyChainRuntimeFailure: runtimeFailure }
      : {};
  if (
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (data as Partial<ILocalSecretEnvelopeCredentialErrorData>)[
      LOCAL_SECRET_ENVELOPE_ERROR_DATA_TYPE_FIELD
    ] === LOCAL_SECRET_ENVELOPE_CREDENTIAL_ERROR_DATA_TYPE
  ) {
    const issue = (data as ILocalSecretEnvelopeCredentialErrorData)
      .localSecretEnvelopeIssue;
    const safeIssue =
      typeof issue?.credentialKey === 'string' &&
      /^[0-9a-f]{64}$/.test(issue.credentialKey) &&
      (issue.reason === 'key-missing' ||
        issue.reason === 'authentication-failed')
        ? {
            credentialKey: issue.credentialKey,
            reason: issue.reason,
            ...(issue.imported === true ? { imported: true } : {}),
          }
        : undefined;
    return {
      [LOCAL_SECRET_ENVELOPE_ERROR_DATA_TYPE_FIELD]:
        LOCAL_SECRET_ENVELOPE_CREDENTIAL_ERROR_DATA_TYPE,
      ...(safeIssue ? { localSecretEnvelopeIssue: safeIssue } : {}),
      ...(broadcastTxContext
        ? { [BROADCAST_TX_CONTEXT_DATA_FIELD]: broadcastTxContext }
        : {}),
      ...runtimeFailureData,
    };
  }

  // Only the isolated developer Home test needs this opaque identifier. Never
  // forward arbitrary error data from wallet services or real storage errors.
  const request = context?.request;
  if (
    request?.type === 'service-call' &&
    request.method === 'serviceDevSetting.nativeStorageRecoveryTest' &&
    request.params.length === 1 &&
    request.params[0]?.action === 'homeRead' &&
    getNativeStorageMigrationRecoveryTarget(context) === 'appStorage' &&
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'nativeStorageRecoveryTestSessionId' in data
  ) {
    const sessionId = data.nativeStorageRecoveryTestSessionId;
    if (
      typeof sessionId === 'string' &&
      /^storage-repair-test-\d{1,16}-[a-z0-9]{0,32}$/.test(sessionId)
    ) {
      return { nativeStorageRecoveryTestSessionId: sessionId };
    }
  }

  if (broadcastTxContext) {
    return {
      [BROADCAST_TX_CONTEXT_DATA_FIELD]: broadcastTxContext,
      ...runtimeFailureData,
    };
  }
  return typeof runtimeFailure === 'string' ? runtimeFailureData : undefined;
}

export function parseBackgroundThreadResponse(
  value: string | number | boolean | undefined,
): IBackgroundThreadResponsePayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadResponsePayload>;
    if (typeof payload.ok !== 'boolean') {
      return undefined;
    }

    if (
      payload.error &&
      (typeof payload.error !== 'object' ||
        typeof payload.error.message !== 'string' ||
        typeof payload.error.name !== 'string' ||
        (payload.error.stack !== undefined &&
          typeof payload.error.stack !== 'string'))
    ) {
      return undefined;
    }

    return payload as IBackgroundThreadResponsePayload;
  } catch {
    return undefined;
  }
}

export function serializeBackgroundThreadJotaiStateBroadcastPayload(
  payload: IBackgroundThreadJotaiStateBroadcastPayload,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadJotaiStateBroadcastPayload(
  value: string | number | boolean | undefined,
): IBackgroundThreadJotaiStateBroadcastPayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadJotaiStateBroadcastPayload>;
    if (typeof payload.name !== 'string') {
      return undefined;
    }

    return payload as IBackgroundThreadJotaiStateBroadcastPayload;
  } catch {
    return undefined;
  }
}

export function serializeBackgroundThreadJotaiStateBroadcastBatchPayload(
  payload: IBackgroundThreadJotaiStateBroadcastBatchPayload,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadJotaiStateBroadcastBatchPayload(
  value: string | number | boolean | undefined,
): IBackgroundThreadJotaiStateBroadcastBatchPayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadJotaiStateBroadcastBatchPayload>;
    if (!Array.isArray(payload.items)) {
      return undefined;
    }
    // Each item must carry a string `name`; payload is opaque.
    for (const item of payload.items) {
      if (!item || typeof (item as { name?: unknown }).name !== 'string') {
        return undefined;
      }
    }
    return payload as IBackgroundThreadJotaiStateBroadcastBatchPayload;
  } catch {
    return undefined;
  }
}

export function serializeBackgroundThreadAppEventBroadcastPayload(
  payload: IBackgroundThreadAppEventBroadcastPayload,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadAppEventBroadcastPayload(
  value: string | number | boolean | undefined,
): IBackgroundThreadAppEventBroadcastPayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadAppEventBroadcastPayload>;
    if (typeof payload.eventName !== 'string') {
      return undefined;
    }

    return payload as IBackgroundThreadAppEventBroadcastPayload;
  } catch {
    return undefined;
  }
}

export function serializeBackgroundThreadBridgeSendPayload(
  payload: IBackgroundThreadBridgeSendPayload,
) {
  return JSON.stringify(payload);
}

export function parseBackgroundThreadBridgeSendPayload(
  value: string | number | boolean | undefined,
): IBackgroundThreadBridgeSendPayload | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      value,
    ) as Partial<IBackgroundThreadBridgeSendPayload>;
    if (
      (payload.channel !== 'dapp' && payload.channel !== 'webEmbed') ||
      typeof payload.scope !== 'string'
    ) {
      return undefined;
    }

    return payload as IBackgroundThreadBridgeSendPayload;
  } catch {
    return undefined;
  }
}
