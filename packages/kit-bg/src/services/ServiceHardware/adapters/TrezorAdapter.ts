import {
  DEVICE,
  EConnectorInteraction,
  UI_REQUEST_DEFAULT_TIMEOUT_MS,
  resolveSearchTargetReusePolicy,
} from '@onekeyfe/hwk-adapter-core';
import { HardwareErrorCode } from '@onekeyfe/hwk-adapter-core/errors';
import { UI_REQUEST, UI_RESPONSE } from '@onekeyfe/hwk-adapter-core/ui-events';

import localDb from '@onekeyhq/kit-bg/src/dbs/local/localDb';
import type {
  IDBDevice,
  ITrezorThpCredential,
} from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EThirdPartyHardwareUiAction,
  type IThirdPartyHardwareUiState,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IOneKeyDeviceFeatures } from '@onekeyhq/shared/types/device';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { BaseAdapter } from './BaseAdapter';
import { registerBleBindingUi } from './registerBleBindingUi';

import type {
  DeviceInfo,
  IAdapterUiResponse,
  IDeviceManagerOperationContext,
  IHardwareWallet,
  IThirdPartyConnectedDevicePayload,
  IThirdPartyHardwareAdapter,
  IThirdPartyHardwareSearchOptions,
  IThirdPartyHardwareSearchTarget,
  Response,
  TrezorBrightnessParams,
  TrezorChangePinParams,
  TrezorDeviceSettingsParams,
} from './types';

const TREZOR_THP_TRACE_KEY = 'TrezorTHPTrace';
const TREZOR_FEATURES_EVENT = 'features';
// Mirror Ledger's retry + connect-and-unlock recovery: some Trezor models
// stay hidden on USB after replug until unlocked, and OS re-enumeration can
// lag briefly. Retry twice silently before prompting the user to unlock.
const TREZOR_DEVICE_NOT_FOUND_SCAN_RETRIES = 2;
const TREZOR_DEVICE_NOT_FOUND_RETRY_DELAY_MS = 800;
const TREZOR_DEVICE_NOT_FOUND_MAX_CONFIRMS = 3;
const TREZOR_PROCESSING_UI_EXCLUDED_HW_METHODS = new Set([
  'cancel',
  'connectDevice',
  'deviceSettings',
  'releaseOperation',
  'dispose',
  'getDeviceInfo',
  'off',
  'on',
  'resetState',
  'searchDevices',
  'searchDeviceTargets',
  'setBrightness',
  'uiResponse',
  'changePin',
  'wipeDevice',
]);

type ITrezorSupportFeaturesEvent = {
  device?: {
    connectId?: string;
    deviceId?: string;
    features?: Record<string, unknown>;
  };
  payload?: {
    device?: {
      connectId?: string;
      deviceId?: string;
      features?: Record<string, unknown>;
    };
  };
};

type ITrezorHardwareWalletExtensions = {
  connectDevice(searchTargetId: string): Promise<Response<string>>;
  releaseOperation(operationId: string): Promise<void>;
  deviceSettings?: (
    connectId: string,
    params: TrezorDeviceSettingsParams,
    operationContext?: IDeviceManagerOperationContext,
  ) => Promise<Response<Record<string, unknown>>>;
  setBrightness?: (
    connectId: string,
    params?: TrezorBrightnessParams,
    operationContext?: IDeviceManagerOperationContext,
  ) => Promise<Response<Record<string, unknown>>>;
  changePin?: (
    connectId: string,
    params?: TrezorChangePinParams,
    operationContext?: IDeviceManagerOperationContext,
  ) => Promise<Response<Record<string, unknown>>>;
  wipeDevice?: (
    connectId: string,
    operationContext?: IDeviceManagerOperationContext,
  ) => Promise<Response<Record<string, unknown>>>;
};

function summarizeTrezorSearchDevice(
  device: DeviceInfo,
): Record<string, unknown> {
  const extra = device as DeviceInfo & {
    name?: unknown;
    raw?: { transport?: unknown };
  };
  return {
    connectId: device.connectId,
    deviceId: device.deviceId,
    name: extra.name,
    model: device.model,
    connectionType: device.connectionType,
    rawTransport:
      typeof extra.raw?.transport === 'string'
        ? extra.raw.transport
        : undefined,
  };
}

function stringifyTrezorSearchDebugValue(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch (error) {
    return JSON.stringify({
      stringifyError: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Trezor third-party hardware adapter.
 *
 * The big shape difference from `LedgerAdapter`:
 *   - Trezor THP has a *blocking* UI step (CodeEntry pairing) — the SDK
 *     pauses until the user reads a code off the device screen and types
 *     it back. That's surfaced as `requestTrezorThpPairing` (Dialog with
 *     text input + Submit), not a passive toast.
 *   - Trezor mints pairing credentials on each first-time pair; we persist
 *     `DEVICE.TREZOR_THP_CREDENTIALS_CHANGED` into the device's own DB
 *     settings (per-device, so forget-device clears them) so subsequent
 *     handshakes hit the auto-connect path. The connector self-mutates its
 *     in-memory array on the same event, so persisted credentials and live
 *     state stay in sync without an extra setKnownCredentials roundtrip.
 *   - Trezor THP has no "open app" / "BTC high index" concepts — those
 *     branches are Ledger-only.
 */
export class TrezorAdapter
  extends BaseAdapter
  implements IThirdPartyHardwareAdapter
{
  readonly vendor = EHardwareVendor.trezor;

  readonly supportsAllNetworkGetAddress = true;

  readonly hw: IHardwareWallet;

  private activeOperationId: string | undefined;

  private _disposeSdkEvents?: () => void;

  private _processingDepth = 0;

  private _searchDevicesDepth = 0;

  // THP credentials minted this session, keyed by raw deviceId. Credentials are
  // minted at PAIRING — which can happen before the device's DB record exists
  // (during createHWWallet). We buffer them here and flush into the device's
  // settings either immediately (record already present) or via
  // flushThpCredentials() once the record is created.
  private readonly _thpCredentialsByDevice = new Map<
    string,
    ITrezorThpCredential[]
  >();

  private readonly _featuresDeviceIdByConnectId = new Map<string, string>();

  private _pendingDeviceNotFoundPrompt:
    | { resolve: (outcome: 'confirmed' | 'cancelled' | 'timedOut') => void }
    | undefined;

  private _pendingDeviceNotFoundDelay: { cancel: () => void } | undefined;
  readonly cancelBleBinding: (bindingSessionId: string) => void;

  constructor(hw: IHardwareWallet, disposeSdkEvents?: () => void) {
    super();
    this.hw = this._createProcessingAwareHw(hw);
    this.cancelBleBinding = registerBleBindingUi({
      hw: this.hw,
      vendor: this.vendor,
      onSaved: async (request) => {
        const { identity } = request;
        if (identity?.vendor === 'trezor') {
          await this.flushThpCredentials(identity.value, {
            connectId: request.connection.connectId,
          });
        }
      },
    });
    this._disposeSdkEvents = disposeSdkEvents;
    defaultLogger.hardware.sdkLog.log('[3rdPartyHW][Trezor] adapter created');

    this.hw.on(UI_REQUEST.REQUEST_SELECT_DEVICE, (event) => {
      if (event.payload.scanning) return;
      this.emitUiEvent({
        kind: 'request',
        type: EThirdPartyHardwareUiAction.requestDeviceSelection,
        payload: {
          vendor: EHardwareVendor.trezor,
          deviceSelection: {
            requestId: event.payload.requestId,
            context: event.payload.context,
            extra: event.payload.extra,
          },
          deviceSearchTargets: event.payload.devices.map((device) => ({
            searchTargetId: device.connectId,
            searchTargetReusePolicy: resolveSearchTargetReusePolicy(device),
            vendor: EHardwareVendor.trezor,
            connectionType: device.connectionType,
            kind: 'physical' as const,
            label: device.label,
            model: device.model,
            modelName: device.modelName,
            serialNumber: device.serialNumber,
          })),
        },
      });
    });

    // Generic ui-events (searching / confirm-on-device / interaction-complete)
    // mirror Ledger handling — the connector emits the same EConnectorInteraction
    // taxonomy. Vendor-specific events that don't apply to Trezor (openApp,
    // unlockDevice DMK polling) are silently ignored.
    this.hw.on('ui-event', (event) => {
      const eventType = (event as { type?: string }).type ?? 'unknown';
      defaultLogger.hardware.sdkLog.uiEvent(
        `[3rdPartyHW][Trezor] ${eventType}`,
        event,
      );
      switch (event.type) {
        case EConnectorInteraction.Searching:
          if (this._searchDevicesDepth === 0) {
            void this.publishUiState(
              {
                action: EThirdPartyHardwareUiAction.searching,
                vendor: EHardwareVendor.trezor,
                ...(event.operationId
                  ? { operationId: event.operationId }
                  : {}),
              },
              event.payload?.sessionId,
            );
          }
          break;
        case EConnectorInteraction.ConfirmOnDevice:
          this._setUiState(
            EThirdPartyHardwareUiAction.confirmOnDevice,
            undefined,
            event.payload?.sessionId,
            event.operationId,
          );
          break;
        case EConnectorInteraction.InteractionComplete:
          this._clearUiState(event.payload?.sessionId, event.operationId);
          break;
        default: {
          defaultLogger.hardware.sdkLog.log(
            `[3rdPartyHW][Trezor] Unhandled SDK ui-event type: ${eventType}`,
          );
          break;
        }
      }
    });

    this.hw.on(UI_REQUEST.REQUEST_DEVICE_CONNECT, (event) => {
      const { vendor, reason, message } = event.payload as {
        vendor?: string;
        reason?: string;
        message?: string;
      };
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] REQUEST_DEVICE_CONNECT vendor=${
          vendor ?? '-'
        } reason=${reason ?? '-'}`,
      );
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] REQUEST_DEVICE_CONNECT message=${message ?? '-'}`,
      );
      this.emitUiEvent({
        kind: 'request',
        type: EThirdPartyHardwareUiAction.requestDeviceNotFound,
        ...(event.payload.operationId
          ? { operationId: event.payload.operationId }
          : {}),
        payload: {
          vendor,
          reason,
          message,
        },
      });
    });

    // THP pairing — blocking, needs Dialog with text input. The UI Container
    // reads `payload.availableMethods/selectedMethod` to render context (which
    // pairing flow the device is in) and posts back via
    // `RECEIVE_TREZOR_THP_PAIRING { tag }`.
    this.hw.on(UI_REQUEST.REQUEST_TREZOR_THP_PAIRING, (event) => {
      const payload = event.payload as {
        connectId?: string;
        operationId?: string;
        availableMethods?: number[];
        selectedMethod?: number;
        nfcData?: string;
      };
      // An expired credential makes the expected device ask to pair just like
      // an unknown device. Identity is checked from device_id after handshake.
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] REQUEST_TREZOR_THP_PAIRING method=${
          payload.selectedMethod ?? '-'
        }`,
      );
      void this.publishUiState({
        action: EThirdPartyHardwareUiAction.requestTrezorThpPairing,
        vendor: EHardwareVendor.trezor,
        ...(payload.operationId ? { operationId: payload.operationId } : {}),
        payload: {
          connectId: payload.connectId,
          availableMethods: payload.availableMethods,
          selectedMethod: payload.selectedMethod,
          nfcData: payload.nfcData,
        },
      });
    });

    this.hw.on(TREZOR_FEATURES_EVENT, (event) => {
      const message = event as ITrezorSupportFeaturesEvent;
      const device = message.device || message.payload?.device;
      const features = device?.features;
      const featuresDeviceId =
        typeof features?.device_id === 'string'
          ? features.device_id
          : undefined;
      if (!features || !featuresDeviceId) return;
      this._rememberConnectIdDeviceIdMapping({
        connectId: device?.connectId,
        featuresDeviceId,
      });
      if (device?.deviceId && device.deviceId !== featuresDeviceId) {
        this._rememberConnectIdDeviceIdMapping({
          connectId: device.deviceId,
          featuresDeviceId,
        });
      }
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] FEATURES deviceId=${featuresDeviceId}`,
      );
      void localDb.updateThirdPartyDeviceFeatures({
        vendor: EHardwareVendor.trezor,
        features: features as unknown as IOneKeyDeviceFeatures,
      });
    });

    // Passphrase request. The device/protocol asks only when passphrase input is
    // needed. Auto-answer the main wallet only when the caller explicitly opted
    // into `useEmptyPassphrase`; otherwise surface the host passphrase UI.
    this.hw.on(UI_REQUEST.REQUEST_PASSPHRASE, (event) => {
      const payload = event.payload as {
        connectId?: string;
        passphraseState?: string;
        useEmptyPassphrase?: boolean;
        operationId?: string;
      };
      const connectId = payload.connectId;
      if (payload.useEmptyPassphrase === true) {
        defaultLogger.hardware.sdkLog.log(
          '[3rdPartyHW][Trezor] REQUEST_PASSPHRASE -> empty passphrase (main wallet)',
        );
        this.uiResponse({
          type: UI_RESPONSE.RECEIVE_PASSPHRASE,
          payload: { value: '' },
        });
        return;
      }
      if (connectId) {
        const passphraseState = payload.passphraseState;
        defaultLogger.hardware.sdkLog.log(
          '[3rdPartyHW][Trezor] REQUEST_PASSPHRASE -> host passphrase UI',
        );
        void this.publishUiState({
          action: EThirdPartyHardwareUiAction.requestTrezorPassphrase,
          vendor: EHardwareVendor.trezor,
          ...(payload.operationId ? { operationId: payload.operationId } : {}),
          payload: {
            connectId,
            ...(passphraseState ? { passphraseState } : {}),
          },
        });
        return;
      }
      defaultLogger.hardware.sdkLog.log(
        '[3rdPartyHW][Trezor] REQUEST_PASSPHRASE -> host passphrase UI',
      );
      void this.publishUiState({
        action: EThirdPartyHardwareUiAction.requestTrezorPassphrase,
        vendor: EHardwareVendor.trezor,
        ...(payload.operationId ? { operationId: payload.operationId } : {}),
        payload: {},
      });
    });

    // Old button devices prompt for the PIN on the host matrix → RECEIVE_PIN
    // (touchscreen devices enter on-device via REQUEST_BUTTON instead).
    this.hw.on(UI_REQUEST.REQUEST_PIN, (event) => {
      const payload = event.payload as {
        connectId?: string;
        type?: string;
        operationId?: string;
      };
      defaultLogger.hardware.sdkLog.log(
        '[3rdPartyHW][Trezor] REQUEST_PIN -> host PIN matrix',
      );
      void this.publishUiState({
        action: EThirdPartyHardwareUiAction.requestTrezorPin,
        vendor: EHardwareVendor.trezor,
        ...(payload.operationId ? { operationId: payload.operationId } : {}),
        payload: payload.connectId ? { connectId: payload.connectId } : {},
      });
    });

    // THP lock — emitted as a REQUEST_BUTTON with code=ButtonRequest_PinEntry
    // by hwk-trezor-core when ThpDeviceLocked → tryToUnlock retry. Surface as
    // a toast; the SDK's THP read blocks on its own until the user enters
    // their PIN on device, no action needed from us.
    // Trezor `ButtonRequest` carries a precise `code` enum — dispatch on it
    // directly. The SDK no longer emits the generic `confirm-on-device`
    // ui-event for Trezor (that channel was the Ledger fallback), so this
    // handler is the SOLE source of "user has to interact with device"
    // signals for the Trezor path.
    this.hw.on(UI_REQUEST.REQUEST_BUTTON, (event) => {
      const payload = event.payload as { code?: string; operationId?: string };
      const code = payload.code ?? 'ButtonRequest_Other';
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] REQUEST_BUTTON code=${code}`,
      );
      // PIN entry on device touchscreen — reuse the shared `unlockDevice` action.
      if (code === 'ButtonRequest_PinEntry') {
        void this.publishUiState({
          action: EThirdPartyHardwareUiAction.unlockDevice,
          vendor: EHardwareVendor.trezor,
          ...(payload.operationId ? { operationId: payload.operationId } : {}),
        });
        return;
      }
      // PassphraseEntry / MnemonicInput / ConfirmWord — typing-on-device UX.
      // Future work: each gets its own UI action + UI surface. For now we
      // funnel them through the generic confirm-on-device toast so the user
      // at least sees *something* and looks at the device screen.
      // TODO(trezor): dedicated UI actions + atoms for these once we have
      //   the passphrase / recovery flows wired.
      // Everything else (ConfirmOutput / SignTx / Address / FeeOverThreshold /
      // ProtectCall / etc.) is "look at device, tap OK" → confirm-on-device.
      void this.publishUiState({
        action: EThirdPartyHardwareUiAction.confirmOnDevice,
        vendor: EHardwareVendor.trezor,
        ...(payload.operationId ? { operationId: payload.operationId } : {}),
      });
    });

    // Persistent credentials: the connector self-mutates its in-memory
    // knownCredentials array on this same event (auto-dedup, all devices). The
    // event payload, however, carries just THIS device's credentials tagged
    // with its deviceId — so we persist them per-device into the device's own
    // settings (forget-device then clears them for free). Buffer first because
    // pairing can precede the device's DB record (see flushThpCredentials).
    this.hw.on(DEVICE.TREZOR_THP_CREDENTIALS_CHANGED, (event) => {
      const payload = event.payload as {
        connectId?: string;
        deviceId?: string;
        credentials: ITrezorThpCredential[];
      };
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] THP_CREDENTIALS_CHANGED count=${payload.credentials.length} connectId=${
          payload.connectId ?? '-'
        } deviceId=${payload.deviceId ?? '-'}`,
      );
      this._traceThp('event.credentialsChanged', {
        connectId: payload.connectId,
        eventDeviceId: payload.deviceId,
        credentialsCount: payload.credentials.length,
        mappedFeaturesDeviceId: payload.connectId
          ? this._featuresDeviceIdByConnectId.get(payload.connectId)
          : undefined,
      });
      this._rememberThpCredentials(
        {
          connectId: payload.connectId,
          deviceId: payload.deviceId,
          featuresDeviceId: payload.connectId
            ? this._featuresDeviceIdByConnectId.get(payload.connectId)
            : undefined,
        },
        payload.credentials,
      );
      // Persist now if the device record already exists (re-pairing); otherwise
      // it stays buffered until flushThpCredentials() after createHWWallet.
      void this._persistThpCredentials({
        connectId: payload.connectId,
        deviceId: payload.deviceId,
      });
    });

    this.hw.on(UI_REQUEST.CLOSE_UI_WINDOW, (event) => {
      defaultLogger.hardware.sdkLog.log('[3rdPartyHW][Trezor] CLOSE_UI_WINDOW');
      this._clearUiState(undefined, event.payload?.operationId);
    });

    this.hw.on('operation-ended', (event) => {
      const operationId = (event as { payload?: { operationId?: string } })
        .payload?.operationId;
      if (!operationId) return;
      this.emitConnectionStateChange({ type: 'disconnected', operationId });
      if (this.activeOperationId !== operationId) return;
      void (async () => {
        await this.clearUiState(undefined, operationId);
        if (this.activeOperationId === operationId) {
          this.activeOperationId = undefined;
        }
      })();
    });

    this.onUiEvent((event) => {
      if (event.kind === 'request') {
        void this.publishUiState({
          action: event.type as EThirdPartyHardwareUiAction,
          vendor: EHardwareVendor.trezor,
          ...(event.operationId ? { operationId: event.operationId } : {}),
          payload: event.payload as IThirdPartyHardwareUiState['payload'],
        });
      }
    });
  }

  private _setUiState(
    action: EThirdPartyHardwareUiAction,
    payload?: IThirdPartyHardwareUiState['payload'],
    sessionId?: string,
    operationId?: string,
  ): void {
    void this.publishUiState(
      {
        action,
        vendor: EHardwareVendor.trezor,
        ...(operationId ? { operationId } : {}),
        ...(payload ? { payload } : {}),
      },
      sessionId,
    );
  }

  private _clearUiState(sessionId?: string, operationId?: string): void {
    if (this._processingDepth > 0) {
      void this.restoreProcessingUiState(
        EThirdPartyHardwareUiAction.processing,
        sessionId,
        operationId,
      );
      return;
    }
    void this.clearUiState(sessionId, operationId);
  }

  private _forceClearUiState(): void {
    void this.clearUiState();
  }

  private async _runWithProcessing<T>(operation: () => Promise<T>): Promise<T> {
    this._processingDepth += 1;
    this._setUiState(EThirdPartyHardwareUiAction.processing);
    try {
      return await operation();
    } finally {
      this._processingDepth = Math.max(0, this._processingDepth - 1);
      if (this._processingDepth > 0) {
        void this.restoreProcessingUiState(
          EThirdPartyHardwareUiAction.processing,
        );
      } else {
        this._forceClearUiState();
      }
    }
  }

  private _isDeviceNotFoundResult(result: unknown): boolean {
    if (!result || typeof result !== 'object') {
      return false;
    }
    const response = result as {
      success?: unknown;
      payload?: { code?: unknown };
    };
    return (
      response.success === false &&
      response.payload?.code === HardwareErrorCode.DeviceNotFound
    );
  }

  private _abortPendingDeviceNotFoundRecovery(): void {
    const delay = this._pendingDeviceNotFoundDelay;
    this._pendingDeviceNotFoundDelay = undefined;
    delay?.cancel();

    const prompt = this._pendingDeviceNotFoundPrompt;
    this._pendingDeviceNotFoundPrompt = undefined;
    prompt?.resolve('cancelled');
  }

  private _waitForDeviceNotFoundRetryDelay(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const state: {
        settled: boolean;
        timer?: ReturnType<typeof setTimeout>;
        entry?: { cancel: () => void };
      } = { settled: false };
      const finish = (shouldContinue: boolean) => {
        if (state.settled) return;
        state.settled = true;
        if (state.timer !== undefined) {
          clearTimeout(state.timer);
        }
        if (state.entry && this._pendingDeviceNotFoundDelay === state.entry) {
          this._pendingDeviceNotFoundDelay = undefined;
        }
        resolve(shouldContinue);
      };
      state.entry = { cancel: () => finish(false) };
      this._pendingDeviceNotFoundDelay?.cancel();
      this._pendingDeviceNotFoundDelay = state.entry;
      state.timer = setTimeout(
        () => finish(true),
        TREZOR_DEVICE_NOT_FOUND_RETRY_DELAY_MS,
      );
    });
  }

  private _waitForDeviceNotFoundConfirm(): Promise<
    'confirmed' | 'cancelled' | 'timedOut'
  > {
    this._pendingDeviceNotFoundPrompt?.resolve('cancelled');
    return new Promise<'confirmed' | 'cancelled' | 'timedOut'>((resolve) => {
      const state: {
        settled: boolean;
        timeoutId?: ReturnType<typeof setTimeout>;
      } = { settled: false };
      const entry = {
        resolve: (outcome: 'confirmed' | 'cancelled' | 'timedOut') => {
          if (state.settled) return;
          state.settled = true;
          if (state.timeoutId !== undefined) {
            clearTimeout(state.timeoutId);
          }
          if (this._pendingDeviceNotFoundPrompt === entry) {
            this._pendingDeviceNotFoundPrompt = undefined;
          }
          resolve(outcome);
        },
      };
      this._pendingDeviceNotFoundPrompt = entry;
      state.timeoutId = setTimeout(
        () => entry.resolve('timedOut'),
        UI_REQUEST_DEFAULT_TIMEOUT_MS,
      );
      this.emitUiEvent({
        kind: 'request',
        type: EThirdPartyHardwareUiAction.requestDeviceNotFound,
        payload: {
          vendor: EHardwareVendor.trezor,
          reason: 'device-not-found',
          message: appLocale.intl.formatMessage(
            { id: ETranslations.device_stage_connect_vendor__desc },
            { vendor: 'Trezor' },
          ),
        },
      });
    });
  }

  private async _runWithDeviceNotFoundRecovery<T>(
    invoke: () => Promise<T>,
  ): Promise<T> {
    let confirmRound = 0;
    let lastResult = await invoke();
    while (this._isDeviceNotFoundResult(lastResult)) {
      let cancelled = false;
      for (
        let retry = 0;
        retry < TREZOR_DEVICE_NOT_FOUND_SCAN_RETRIES;
        retry += 1
      ) {
        // eslint-disable-next-line no-await-in-loop
        const shouldContinue = await this._waitForDeviceNotFoundRetryDelay();
        if (!shouldContinue) {
          cancelled = true;
          break;
        }
        // eslint-disable-next-line no-await-in-loop
        lastResult = await invoke();
        if (!this._isDeviceNotFoundResult(lastResult)) {
          return lastResult;
        }
      }
      if (cancelled) {
        return {
          success: false,
          payload: {
            code: HardwareErrorCode.UserAborted,
            error: 'User cancelled',
          },
        } as T;
      }
      if (confirmRound >= TREZOR_DEVICE_NOT_FOUND_MAX_CONFIRMS) {
        return lastResult;
      }
      // eslint-disable-next-line no-await-in-loop
      const outcome = await this._waitForDeviceNotFoundConfirm();
      if (outcome === 'timedOut') {
        return lastResult;
      }
      if (outcome !== 'confirmed') {
        return {
          success: false,
          payload: {
            code: HardwareErrorCode.UserAborted,
            error: 'User cancelled',
          },
        } as T;
      }
      confirmRound += 1;
      this._setUiState(EThirdPartyHardwareUiAction.processing);
      // eslint-disable-next-line no-await-in-loop
      lastResult = await invoke();
    }
    return lastResult;
  }

  override uiResponse(response: IAdapterUiResponse): void {
    if (
      response.type === UI_RESPONSE.RECEIVE_DEVICE_CONNECT &&
      this._pendingDeviceNotFoundPrompt
    ) {
      const confirmed = Boolean(
        (response.payload as { confirmed?: boolean } | undefined)?.confirmed,
      );
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] uiResponse handled locally type=${response.type} confirmed=${String(confirmed)}`,
      );
      const prompt = this._pendingDeviceNotFoundPrompt;
      this._pendingDeviceNotFoundPrompt = undefined;
      prompt.resolve(confirmed ? 'confirmed' : 'cancelled');
      return;
    }
    super.uiResponse(response);
  }

  override cancel(connectId?: string): void {
    this._abortPendingDeviceNotFoundRecovery();
    super.cancel(connectId);
  }

  private _createProcessingAwareHw(hw: IHardwareWallet): IHardwareWallet {
    return new Proxy(hw, {
      get: (target, property) => {
        const value: unknown = Reflect.get(target, property, target);
        if (typeof property !== 'string' || typeof value !== 'function') {
          return value;
        }
        const boundMethod = (value as (...args: unknown[]) => unknown).bind(
          target,
        );
        if (
          property.startsWith('_') ||
          TREZOR_PROCESSING_UI_EXCLUDED_HW_METHODS.has(property)
        ) {
          return boundMethod;
        }
        return (...args: unknown[]) =>
          this._runWithProcessing(() => {
            const invoke = () => Promise.resolve(boundMethod(...args));
            if (property === 'bindBleDevice') {
              return invoke();
            }
            return this._runWithDeviceNotFoundRecovery(invoke);
          });
      },
    });
  }

  // Flush this device's buffered THP credentials into its DB settings. Called
  // after createHWWallet persists the device record (pairing happened earlier,
  // before the record existed). No-op if nothing was buffered for this device.
  async flushThpCredentials(
    deviceId: string,
    options?: { connectId?: string },
  ): Promise<void> {
    await this._persistThpCredentials({
      connectId: options?.connectId,
      deviceId,
    });
  }

  private _getThpCredentialKeys({
    connectId,
    deviceId,
    featuresDeviceId,
  }: {
    connectId?: string;
    deviceId?: string;
    featuresDeviceId?: string;
  }): string[] {
    return [featuresDeviceId, deviceId, connectId].filter(
      (key, index, keys): key is string =>
        Boolean(key) && keys.indexOf(key) === index,
    );
  }

  private _rememberThpCredentials(
    lookup: {
      connectId?: string;
      deviceId?: string;
      featuresDeviceId?: string;
    },
    credentials: ITrezorThpCredential[] | undefined,
  ): void {
    // An empty list is meaningful: the device rejected what we stored.
    if (!credentials) return;
    for (const key of this._getThpCredentialKeys(lookup)) {
      this._thpCredentialsByDevice.set(key, credentials);
    }
  }

  private _rememberConnectIdDeviceIdMapping({
    connectId,
    featuresDeviceId,
  }: {
    connectId?: string;
    featuresDeviceId?: string;
  }): void {
    if (!connectId || !featuresDeviceId) return;
    this._featuresDeviceIdByConnectId.set(connectId, featuresDeviceId);
    const credentials = this._thpCredentialsByDevice.get(connectId);
    if (credentials?.length) {
      this._thpCredentialsByDevice.set(featuresDeviceId, credentials);
    }
    this._traceThp('map.connectIdToFeaturesDeviceId', {
      connectId,
      featuresDeviceId,
      movedBufferedCredentials: Boolean(credentials?.length),
      bufferedKeys: Array.from(this._thpCredentialsByDevice.keys()),
    });
  }

  private _traceThp(event: string, data?: Record<string, unknown>) {
    if (!this._shouldTraceThpPersistence()) {
      return;
    }
    let dataText = '';
    if (data) {
      try {
        dataText = ` ${JSON.stringify(data)}`;
      } catch {
        dataText = ' {"stringifyError":true}';
      }
    }
    defaultLogger.hardware.sdkLog.log(
      `[${TREZOR_THP_TRACE_KEY}][${event}]${dataText}`,
    );
  }

  private _shouldTraceThpPersistence() {
    try {
      return (
        typeof globalThis !== 'undefined' &&
        (globalThis as { localStorage?: Storage }).localStorage?.getItem(
          'debug.trezor.thpTrace',
        ) === '1'
      );
    } catch {
      return false;
    }
  }

  private _buildThpDebugDbDevice(device: IDBDevice | undefined) {
    if (!device) return undefined;
    let settings: Record<string, unknown> = {};
    try {
      settings = JSON.parse(device.settingsRaw || '{}');
    } catch {
      // ignore malformed debug-only settings.
    }
    const thpCredentials = settings.thpCredentials;
    const thpCredentialsCount = Array.isArray(thpCredentials)
      ? thpCredentials.length
      : 0;
    return {
      id: device.id,
      connectId: device.connectId,
      deviceId: device.deviceId,
      usbConnectId: device.usbConnectId,
      bleConnectId: device.bleConnectId,
      features: device.features,
      settingsKeys: Object.keys(settings),
      hasThpCredentials: thpCredentialsCount > 0,
      thpCredentialsCount,
      vendor: settings.vendor,
      vendorModel: settings.vendorModel,
      vendorModelName: settings.vendorModelName,
    };
  }

  private async _traceThpPersistMiss({
    connectId,
    deviceId,
  }: {
    connectId?: string;
    deviceId?: string;
  }) {
    if (!this._shouldTraceThpPersistence()) {
      return;
    }
    try {
      const { devices } = await localDb.getAllDevices();
      const normalizedConnectId = connectId?.toLowerCase();
      const normalizedDeviceId = deviceId?.toLowerCase();
      const candidates = devices
        .filter((device) => {
          if (device.vendor === EHardwareVendor.trezor) return true;
          const connectIds = [
            device.connectId,
            device.usbConnectId,
            device.bleConnectId,
          ].map((value) => value?.toLowerCase());
          const matchesConnectId = Boolean(
            normalizedConnectId && connectIds.includes(normalizedConnectId),
          );
          return matchesConnectId;
        })
        .map((device) => this._buildThpDebugDbDevice(device));
      this._traceThp('persist.miss.devices', {
        connectId,
        deviceId,
        candidates,
        totalDevices: devices.length,
        matchedCandidateCount: candidates.length,
      });
      if (normalizedDeviceId && normalizedDeviceId !== normalizedConnectId) {
        const deviceIdCandidates = devices
          .filter(
            (device) => device.deviceId?.toLowerCase() === normalizedDeviceId,
          )
          .map((device) => this._buildThpDebugDbDevice(device));
        this._traceThp('persist.miss.deviceIdCandidates', {
          deviceId,
          candidates: deviceIdCandidates,
        });
      }
    } catch (error) {
      this._traceThp('persist.miss.devices.error', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async _persistThpCredentials({
    connectId,
    deviceId,
  }: {
    connectId?: string;
    deviceId?: string;
  }): Promise<void> {
    const mappedFeaturesDeviceId = connectId
      ? this._featuresDeviceIdByConnectId.get(connectId)
      : undefined;
    const lookupKeys = this._getThpCredentialKeys({
      connectId,
      deviceId,
      featuresDeviceId: mappedFeaturesDeviceId,
    });
    const credentials = lookupKeys
      .map((key) => this._thpCredentialsByDevice.get(key))
      .find((item) => item !== undefined);
    this._traceThp('persist.start', {
      connectId,
      deviceId,
      mappedFeaturesDeviceId,
      lookupKeys,
      hasCredentials: Boolean(credentials?.length),
      bufferedKeys: Array.from(this._thpCredentialsByDevice.keys()),
    });
    if (!credentials) {
      return;
    }
    try {
      let device = deviceId
        ? await localDb.getDeviceByQuery({
            featuresDeviceId: deviceId,
            vendor: EHardwareVendor.trezor,
          })
        : undefined;
      this._traceThp('persist.lookup', {
        lookupType: 'featuresDeviceId',
        lookupValue: deviceId,
        found: Boolean(device),
        dbDevice: this._buildThpDebugDbDevice(device),
      });
      if (!device && connectId) {
        device = await localDb.getDeviceByQuery({
          connectId,
          vendor: EHardwareVendor.trezor,
        });
        this._traceThp('persist.lookup', {
          lookupType: 'connectId',
          lookupValue: connectId,
          found: Boolean(device),
          dbDevice: this._buildThpDebugDbDevice(device),
        });
      }
      if (!device && deviceId) {
        device = await localDb.getDeviceByQuery({
          connectId: deviceId,
          vendor: EHardwareVendor.trezor,
        });
        this._traceThp('persist.lookup', {
          lookupType: 'deviceIdAsConnectId',
          lookupValue: deviceId,
          found: Boolean(device),
          dbDevice: this._buildThpDebugDbDevice(device),
        });
      }
      if (!device) {
        await this._traceThpPersistMiss({ connectId, deviceId });
        // Record not created yet — keep buffered for flushThpCredentials().
        return;
      }
      await localDb.updateDeviceThpCredentials({
        dbDeviceId: device.id,
        credentials,
      });
      const updatedDevice = await localDb
        .getDevice(device.id)
        .catch(() => undefined);
      this._traceThp('persist.done', {
        connectId,
        deviceId,
        dbDeviceId: device.id,
        dbDevice: this._buildThpDebugDbDevice(updatedDevice),
      });
      for (const [key, value] of this._thpCredentialsByDevice) {
        if (value === credentials) {
          this._thpCredentialsByDevice.delete(key);
        }
      }
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] persisted THP credentials to device settings deviceId=${
          deviceId ?? '-'
        } connectId=${connectId ?? '-'}`,
      );
    } catch (error) {
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] persist credentials failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async searchDevices(
    options?: IThirdPartyHardwareSearchOptions,
  ): Promise<DeviceInfo[]> {
    await this.ensureDesktopBleSearchPermission(options?.transportType);
    const startedAt = Date.now();
    if (options?.resetSession && options.transportType !== 'ble') {
      (
        this.hw as IHardwareWallet & {
          resetState?: () => void;
        }
      ).resetState?.();
    }
    try {
      this._searchDevicesDepth += 1;
      const devices = await (
        this.hw as IHardwareWallet & {
          searchDevices(
            options?: IThirdPartyHardwareSearchOptions,
          ): Promise<DeviceInfo[]>;
        }
      ).searchDevices(options);
      const filteredDevices = options?.transportType
        ? devices.filter(
            (device) => device.connectionType === options.transportType,
          )
        : devices;
      if (filteredDevices.length !== devices.length) {
        defaultLogger.hardware.sdkLog.log(
          `[3rdPartyHW][Trezor] searchDevices.filtered ${stringifyTrezorSearchDebugValue(
            {
              transportType: options?.transportType,
              rawCount: devices.length,
              filteredCount: filteredDevices.length,
              dropped: devices
                .filter(
                  (device) => device.connectionType !== options?.transportType,
                )
                .map(summarizeTrezorSearchDevice),
              kept: filteredDevices.map(summarizeTrezorSearchDevice),
            },
          )}`,
        );
      }
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] searchDevices -> count=${
          filteredDevices.length
        } durationMs=${Date.now() - startedAt}`,
      );
      return filteredDevices;
    } finally {
      this._searchDevicesDepth -= 1;
    }
  }

  async searchDeviceTargets(
    options?: IThirdPartyHardwareSearchOptions,
  ): Promise<IThirdPartyHardwareSearchTarget[]> {
    await this.ensureDesktopBleSearchPermission(options?.transportType);
    const targets = await this.hw.searchDeviceTargets(options);
    return targets.map((target) => ({
      ...target,
      vendor: EHardwareVendor.trezor,
    }));
  }

  // A failed connect can leave a zombie link the next attempt would reuse,
  // talking into a dead pipe ("Malformed protocol format"). Best-effort.
  private async _teardownBleLinkAfterFailure(connectId: string): Promise<void> {
    try {
      const bridge = (
        globalThis as {
          window?: {
            desktopApi?: {
              thirdPartyBle?: { disconnect?: (id: string) => Promise<unknown> };
            };
          };
        }
      ).window?.desktopApi?.thirdPartyBle;
      if (!bridge?.disconnect) return;
      await bridge.disconnect(connectId);
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] post-failure BLE link teardown done connectId=${connectId}`,
      );
    } catch {
      // nothing to release
    }
  }

  async connectDevice(
    searchTargetId: string,
  ): Promise<Response<IThirdPartyConnectedDevicePayload>> {
    this.activeOperationId = undefined;
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][Trezor] connectDevice hasSearchTarget=${String(
        Boolean(searchTargetId),
      )}`,
    );
    void this.publishUiState({
      action: EThirdPartyHardwareUiAction.connecting,
      vendor: EHardwareVendor.trezor,
    });
    let connected = false;
    let operationId: string | undefined;
    try {
      const result = await (
        this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions
      ).connectDevice(searchTargetId);
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] connectDevice result success=${String(result.success)}`,
      );
      if (!result.success) {
        let payloadStr = '';
        try {
          payloadStr = JSON.stringify(result.payload);
        } catch {
          payloadStr = String(result.payload);
        }
        defaultLogger.hardware.sdkLog.log(
          `[3rdPartyHW][Trezor] connectDevice FAILURE payload=${payloadStr}`,
        );
      }
      if (result.success) {
        operationId = result.payload;
        this.activeOperationId = operationId;
        const info = await this.hw.getDeviceInfo(operationId, '');
        if (info.success) {
          const raw =
            (info.payload as DeviceInfo & { raw?: Record<string, unknown> })
              .raw || {};
          const features =
            (raw.features as Record<string, unknown> | undefined) || undefined;
          const featuresDeviceId =
            typeof features?.device_id === 'string'
              ? features.device_id
              : undefined;
          this._rememberConnectIdDeviceIdMapping({
            connectId: searchTargetId,
            featuresDeviceId,
          });
          if (info.payload.connectId !== searchTargetId) {
            this._rememberConnectIdDeviceIdMapping({
              connectId: info.payload.connectId,
              featuresDeviceId,
            });
          }
          let featuresModel: string | undefined;
          if (typeof features?.internal_model === 'string') {
            featuresModel = features.internal_model;
          } else if (typeof features?.model === 'string') {
            featuresModel = features.model;
          }
          const featuresModelName =
            typeof features?.model === 'string' ? features.model : undefined;
          const modelName = (
            info.payload as DeviceInfo & { modelName?: string }
          ).modelName;
          const payload = {
            operationId,
            connectId: info.payload.connectId || searchTargetId,
            deviceId: featuresDeviceId || '',
            model: featuresModel || info.payload.model,
            modelName: modelName || featuresModelName,
            label: info.payload.label,
            firmwareVersion: info.payload.firmwareVersion,
            connectionType: info.payload.connectionType,
            capabilities: info.payload.capabilities,
            features,
            raw,
          };
          connected = true;
          this.emitConnectionStateChange({
            type: 'connected',
            device: payload,
          });
          return {
            success: true,
            payload,
          };
        }
        return { success: false, payload: info.payload };
      }
      return { success: false, payload: result.payload };
    } catch (error) {
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Trezor] connectDevice threw: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    } finally {
      void this.clearUiState();
      // Every non-success exit, including a thrown one and a getDeviceInfo
      // failure after the link came up — otherwise the next attempt reuses a
      // dead link and reports "Malformed protocol format".
      if (!connected) {
        if (operationId) {
          await (this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions)
            .releaseOperation(operationId)
            .catch(() => undefined);
        }
        await this._teardownBleLinkAfterFailure(searchTargetId);
      }
    }
  }

  async releaseOperation(operationId: string): Promise<void> {
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][Trezor] releaseOperation operationId=${operationId}`,
    );
    await (
      this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions
    ).releaseOperation(operationId);
    this.emitConnectionStateChange({ type: 'disconnected', operationId });
  }

  async deviceSettings(
    connectId: string,
    params: TrezorDeviceSettingsParams,
    operationContext?: IDeviceManagerOperationContext,
  ): Promise<Response<Record<string, unknown>>> {
    const hw = this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions;
    const deviceSettings = hw.deviceSettings;
    if (!deviceSettings) {
      return {
        success: false,
        payload: {
          code: HardwareErrorCode.MethodNotSupported,
          error: 'Trezor device settings are not supported',
        },
      };
    }
    return this._runWithProcessing(() =>
      this._runWithDeviceNotFoundRecovery(() =>
        deviceSettings(connectId, params, operationContext),
      ),
    );
  }

  async setBrightness(
    connectId: string,
    params?: TrezorBrightnessParams,
    operationContext?: IDeviceManagerOperationContext,
  ): Promise<Response<Record<string, unknown>>> {
    const hw = this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions;
    const setBrightness = hw.setBrightness;
    if (!setBrightness) {
      return {
        success: false,
        payload: {
          code: HardwareErrorCode.MethodNotSupported,
          error: 'Trezor brightness settings are not supported',
        },
      };
    }
    return this._runWithProcessing(() =>
      this._runWithDeviceNotFoundRecovery(() =>
        setBrightness(connectId, params, operationContext),
      ),
    );
  }

  async changePin(
    connectId: string,
    params?: TrezorChangePinParams,
    operationContext?: IDeviceManagerOperationContext,
  ): Promise<Response<Record<string, unknown>>> {
    const hw = this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions;
    const changePin = hw.changePin;
    if (!changePin) {
      return {
        success: false,
        payload: {
          code: HardwareErrorCode.MethodNotSupported,
          error: 'Trezor PIN settings are not supported',
        },
      };
    }
    return this._runWithProcessing(() =>
      this._runWithDeviceNotFoundRecovery(() =>
        changePin(connectId, params, operationContext),
      ),
    );
  }

  async wipeDevice(
    connectId: string,
    operationContext?: IDeviceManagerOperationContext,
  ): Promise<Response<Record<string, unknown>>> {
    const hw = this.hw as IHardwareWallet & ITrezorHardwareWalletExtensions;
    const wipeDevice = hw.wipeDevice;
    if (!wipeDevice) {
      return {
        success: false,
        payload: {
          code: HardwareErrorCode.MethodNotSupported,
          error: 'Trezor wipe is not supported',
        },
      };
    }
    return this._runWithProcessing(() =>
      this._runWithDeviceNotFoundRecovery(() =>
        wipeDevice(connectId, operationContext),
      ),
    );
  }

  async reset(): Promise<void> {
    this.stopWatchingDesktopBluetoothAvailability();
    defaultLogger.hardware.sdkLog.log('[3rdPartyHW][Trezor] reset()');
    this._abortPendingDeviceNotFoundRecovery();
    const operationId = this.activeOperationId;
    this.activeOperationId = undefined;
    if (operationId) {
      this.emitConnectionStateChange({ type: 'disconnected', operationId });
    }
    this._processingDepth = 0;
    this._forceClearUiState();
    this._disposeSdkEvents?.();
    this._disposeSdkEvents = undefined;
    await this.hw.dispose();
  }
}
