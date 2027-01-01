import { pickBy } from 'lodash';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { loggerConfig } from '@onekeyhq/shared/src/logger/loggerConfig';
import type { IBleCommunicationTelemetry } from '@onekeyhq/shared/src/logger/scopes/hardware/scenes/connection';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

const BLE_MTU_READY_LOG_EVENT = '[ReactNativeBleTransport] BLE MTU ready';

type IBleMtuReadyTelemetry = {
  connectionId?: number;
  transportType: 'ble';
  blePlatform: 'ios' | 'android';
  requestedMtu: number;
  actualMtu?: number;
  isDefaultMtu?: boolean;
};

function parsePositiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function parseBleMtuReadyLogPayload(
  payload: readonly unknown[],
): IBleMtuReadyTelemetry | undefined {
  const eventIndex = payload.indexOf(BLE_MTU_READY_LOG_EVENT);
  if (eventIndex < 0) {
    return undefined;
  }
  const serializedParams = payload[eventIndex + 1];
  if (typeof serializedParams !== 'string') {
    return undefined;
  }

  try {
    const params = JSON.parse(serializedParams) as Record<string, unknown>;
    const requestedMtu = parsePositiveNumber(params.requested);
    const actualMtu = parsePositiveNumber(params.actual);
    const connectionId = parsePositiveNumber(params.connectionId);
    if (
      (params.platform !== 'ios' && params.platform !== 'android') ||
      requestedMtu === undefined
    ) {
      return undefined;
    }

    return {
      connectionId: Number.isSafeInteger(connectionId)
        ? connectionId
        : undefined,
      transportType: 'ble',
      blePlatform: params.platform,
      requestedMtu,
      actualMtu,
      isDefaultMtu: actualMtu === undefined ? undefined : actualMtu <= 23,
    };
  } catch {
    return undefined;
  }
}

function shouldReportBleMtuReadyTelemetry(
  reportedSignatures: Set<string>,
  telemetry: IBleMtuReadyTelemetry,
): boolean {
  // Matching MTUs alone cannot identify a connection.
  if (telemetry.connectionId === undefined) {
    return true;
  }
  const signature = `${telemetry.blePlatform}:${telemetry.connectionId}:${telemetry.requestedMtu}:${
    telemetry.actualMtu ?? 'unknown'
  }`;
  if (reportedSignatures.has(signature)) {
    return false;
  }
  reportedSignatures.add(signature);
  return true;
}

function parseBleFileWriteLogPayload(
  payload: readonly unknown[],
): IBleCommunicationTelemetry | undefined {
  const index = payload.indexOf('[ReactNativeBleTransport] FileWrite perf');
  if (index < 0 || typeof payload[index + 1] !== 'string') return undefined;
  try {
    const data = JSON.parse(payload[index + 1] as string) as Record<
      string,
      unknown
    >;
    const { platform, mode, ok, frames, packets, frameBytes, elapsedMs } = data;
    if (
      (platform !== 'ios' && platform !== 'android') ||
      (mode !== 'native-frame' && mode !== 'per-packet') ||
      typeof ok !== 'boolean'
    )
      return undefined;
    const validCount = (value: unknown): value is number =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    const validDuration = (value: unknown): value is number =>
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= Number.MAX_SAFE_INTEGER;
    if (
      !validCount(frames) ||
      !validCount(packets) ||
      !validCount(frameBytes) ||
      !validDuration(elapsedMs)
    )
      return undefined;
    const total = (value: unknown) => {
      const duration =
        value && typeof value === 'object'
          ? (value as Record<string, unknown>).total
          : undefined;
      return validDuration(duration) ? duration : undefined;
    };
    return {
      transportType: 'ble',
      platform,
      method: 'FilesystemFileWrite',
      status: ok ? 'success' : 'failed',
      mode,
      frames,
      packets,
      bytes: frameBytes,
      durationMs: elapsedMs,
      effectiveTransferRateBytesPerSecond:
        elapsedMs > 0 ? (frameBytes * 1000) / elapsedMs : undefined,
      writeDurationMs: total(data.writeMs),
      readWaitDurationMs: total(data.readWaitMs),
    };
  } catch {
    return undefined;
  }
}

// Calls about the device itself. The log keeps them as the SDK prints them.
const SDK_DEVICE_CALL =
  /^(check|detect|device|firmware|getDeviceState|getFeatures|getOnekeyFeatures|search)/;
const sdkDeviceCallIds = new Set<unknown>();

function parseSdkObject(part: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(part);
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

// An object the SDK prints is a request, a reply or an error. The log says which
// call it belongs to and how it ended, not what is in it.
function describeSdkLogPart(part: unknown): unknown {
  if (typeof part !== 'string') {
    return part;
  }
  const value = parseSdkObject(part);
  if (!value) {
    const method = / method=(\S+)/.exec(part)?.[1] ?? '';
    return SDK_DEVICE_CALL.test(method)
      ? part
      : part.replace(/ error=[\s\S]*$/, '');
  }
  const { id, type, request, success } = value;
  const payload = (value.payload ?? {}) as { method?: unknown; code?: unknown };
  const isCall = type === 'iframe-call';
  const method = isCall ? payload.method : value.method;
  const isDeviceCall = isCall && SDK_DEVICE_CALL.test(String(method));
  const isDeviceReply =
    sdkDeviceCallIds.delete(id) && type === 'RESPONSE_EVENT';
  if (isDeviceCall && id) {
    sdkDeviceCallIds.add(id);
  }
  if (isDeviceCall || isDeviceReply) {
    return part;
  }
  return JSON.stringify(
    pickBy(
      {
        id,
        type,
        method,
        request,
        success,
        errorCode: success === false ? payload.code : value.errorCode,
        size: value.payload === '[REDACTED]' ? undefined : part.length,
      },
      (field) =>
        typeof field === 'string'
          ? /^[\w-]{1,64}$/.test(field)
          : typeof field === 'number' || typeof field === 'boolean',
    ),
  );
}

function buildSdkLogMessage(payload: readonly unknown[]): string {
  return String(payload[0]).includes('@onekey/hd-core')
    ? payload.map(describeSdkLogPart).join(' ')
    : payload.join(' ');
}

function hardwareLog(name: string, ...args: any[]) {
  try {
    defaultLogger.hardware.sdkLog.serviceEvent(
      name,
      args.length <= 1 ? args[0] : args,
    );
  } catch {
    // Logging must never break hardware flows.
  }
  // Keep the always-on dev console trace: the scene-gated transport above
  // mirrors to the console itself when enabled, so only fill the gap when
  // the hardware scene is off.
  if (platformEnv.isDev && !loggerConfig.shouldLog('hardware', 'sdkLog')) {
    console.log(`ServiceHardwareLog@${name}`, ...args);
  }
}

/**
 * Device identifiers (serial numbers, connect ids) must never enter
 * persisted logs in full; keep a short suffix for multi-device correlation.
 */
function maskLogIdentifier(value?: string | null): string | undefined {
  if (!value) {
    return undefined;
  }
  return `***${value.slice(-4)}`;
}

export default {
  buildSdkLogMessage,
  hardwareLog,
  maskLogIdentifier,
  parseBleMtuReadyLogPayload,
  parseBleFileWriteLogPayload,
  shouldReportBleMtuReadyTelemetry,
};
