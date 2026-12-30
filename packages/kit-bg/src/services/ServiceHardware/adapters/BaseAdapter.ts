import {
  type IThirdPartyHardwareUiState,
  publishThirdPartyHardwareUiState,
  settingsPersistAtom,
  thirdPartyHardwareUiStateAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EThirdPartyDevicePermissionDeniedReason,
  ThirdPartyDevicePermissionDenied,
} from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { EHardwareVendor } from '@onekeyhq/shared/types/device';

import type {
  IAdapterUiEvent,
  IAdapterUiResponse,
  IHardwareWallet,
  IThirdPartyHardwareConnectionStateEvent,
} from './types';

type IDesktopBluetoothReason = EThirdPartyDevicePermissionDeniedReason | null;

let desktopBluetoothReason: IDesktopBluetoothReason | undefined;
let availabilityRequest: Promise<IDesktopBluetoothReason> | undefined;
let observingAvailability = false;
let reportedBluetoothState: { state: string } | undefined;

function publishDesktopBluetoothReason(
  reason: IDesktopBluetoothReason,
): IDesktopBluetoothReason {
  if (reason !== desktopBluetoothReason) {
    desktopBluetoothReason = reason;
    appEventBus.emit(
      EAppEventBusNames.DesktopBluetoothAvailabilityChanged,
      reason,
    );
  }
  return reason;
}

function getBluetoothReason(state: string): IDesktopBluetoothReason {
  if (state === 'poweredOn') return null;
  return state === 'unauthorized'
    ? EThirdPartyDevicePermissionDeniedReason.permissionDenied
    : EThirdPartyDevicePermissionDeniedReason.bluetoothTurnedOff;
}

export function isDesktopHardwareTransportAllowed(
  transport: 'usb' | 'ble',
): boolean {
  return transport === 'usb' || !desktopBluetoothReason;
}

export async function getDesktopBluetoothAvailability(): Promise<IDesktopBluetoothReason> {
  if (!platformEnv.isSupportDesktopBle) return null;
  if ((await settingsPersistAtom.get()).enableDesktopBluetooth === false) {
    return publishDesktopBluetoothReason(
      EThirdPartyDevicePermissionDeniedReason.bluetoothDisabledInApp,
    );
  }

  const desktopApi = globalThis.desktopApi;
  const thirdPartyBle = desktopApi?.thirdPartyBle;
  if (!observingAvailability) {
    observingAvailability = true;
    if (thirdPartyBle?.onAvailabilityChanged) {
      thirdPartyBle.onAvailabilityChanged((state) => {
        if (
          state === 'poweredOn' ||
          state === 'poweredOff' ||
          state === 'unauthorized'
        ) {
          const report = { state };
          reportedBluetoothState = report;
          void settingsPersistAtom.get().then(({ enableDesktopBluetooth }) => {
            if (
              enableDesktopBluetooth !== false &&
              reportedBluetoothState === report
            ) {
              publishDesktopBluetoothReason(getBluetoothReason(state));
            }
          });
        }
      });
    } else if (thirdPartyBle || desktopApi?.nobleBle) {
      setInterval(() => void getDesktopBluetoothAvailability(), 1500);
    }
  }

  if (!availabilityRequest) {
    availabilityRequest = (async () => {
      const stateAtCheck = reportedBluetoothState;
      let reason: IDesktopBluetoothReason =
        EThirdPartyDevicePermissionDeniedReason.bluetoothTurnedOff;
      try {
        if (thirdPartyBle?.checkAvailability) {
          const status = await thirdPartyBle.checkAvailability();
          reason = getBluetoothReason(status.state);
        } else if (desktopApi?.nobleBle?.checkAvailability) {
          let status = await desktopApi.nobleBle.checkAvailability();
          if (status.state === 'unknown')
            status = await desktopApi.nobleBle.checkAvailability();
          reason = getBluetoothReason(status.state);
        }
      } catch (error) {
        defaultLogger.hardware.sdkLog.log(
          `[3rdPartyHW] Desktop Bluetooth availability check failed: ${String(error)}`,
        );
      }
      if ((await settingsPersistAtom.get()).enableDesktopBluetooth === false) {
        reason = EThirdPartyDevicePermissionDeniedReason.bluetoothDisabledInApp;
      } else if (
        reportedBluetoothState &&
        reportedBluetoothState !== stateAtCheck
      ) {
        reason = getBluetoothReason(reportedBluetoothState.state);
      }
      return publishDesktopBluetoothReason(reason);
    })().finally(() => {
      availabilityRequest = undefined;
    });
  }
  return availabilityRequest;
}

async function teardownThirdPartyBleLinks(
  vendor: EHardwareVendor,
): Promise<void> {
  // Main owns links that have not yet produced an SDK session.
  await globalThis.desktopApi?.thirdPartyBle?.cancelPairing?.({ vendor });
}

export abstract class BaseAdapter {
  abstract readonly vendor: EHardwareVendor;

  abstract readonly hw: IHardwareWallet;

  private availabilityListener?: (reason: IDesktopBluetoothReason) => void;

  watchDesktopBluetoothAvailability(): void {
    if (!platformEnv.isSupportDesktopBle || this.availabilityListener) return;
    this.availabilityListener = (reason) => {
      if (!reason) return;
      const hw: IHardwareWallet & {
        disconnectTransport?: (transport: 'ble' | 'usb') => Promise<void>;
      } = this.hw;
      void Promise.allSettled([
        hw.disconnectTransport?.('ble'),
        teardownThirdPartyBleLinks(this.vendor),
      ]).then((results) => {
        for (const result of results) {
          if (result.status === 'rejected') {
            defaultLogger.hardware.sdkLog.log(
              `[3rdPartyHW][${this.vendor}] BLE disconnect failed: ${String(result.reason)}`,
            );
          }
        }
      });
    };
    appEventBus.on(
      EAppEventBusNames.DesktopBluetoothAvailabilityChanged,
      this.availabilityListener,
    );
  }

  protected async ensureDesktopBleSearchPermission(
    transportType?: string,
  ): Promise<void> {
    if (!platformEnv.isSupportDesktopBle || transportType !== 'ble') return;
    const reason = await getDesktopBluetoothAvailability();
    if (!reason) return;
    appEventBus.emit(EAppEventBusNames.ShowThirdPartyHardwarePermissionDialog, {
      vendor: this.vendor,
      reason,
    });
    throw new ThirdPartyDevicePermissionDenied({
      vendor: this.vendor,
      reason,
      payload: {},
    });
  }

  protected stopWatchingDesktopBluetoothAvailability(): void {
    if (!this.availabilityListener) return;
    appEventBus.off(
      EAppEventBusNames.DesktopBluetoothAvailabilityChanged,
      this.availabilityListener,
    );
    this.availabilityListener = undefined;
  }

  private uiStateOwner?: { uiRequestId: string; sessionId?: string };

  protected publishUiState(
    state: Omit<IThirdPartyHardwareUiState, 'uiRequestId'>,
    sessionId?: string,
  ): Promise<void> {
    const uiRequestId = generateUUID();
    this.uiStateOwner = {
      uiRequestId,
      sessionId,
    };
    return publishThirdPartyHardwareUiState(state, uiRequestId);
  }

  protected clearUiState(
    sessionId?: string,
    operationId?: string,
  ): Promise<void> {
    const owner = this.uiStateOwner;
    // A delayed SDK completion must not dismiss another session's prompt.
    if (sessionId && owner?.sessionId !== sessionId) return Promise.resolve();
    return thirdPartyHardwareUiStateAtom.set((state) =>
      owner &&
      state?.vendor === this.vendor &&
      (operationId === undefined || state.operationId === operationId) &&
      state.uiRequestId === owner.uiRequestId
        ? undefined
        : state,
    );
  }

  protected restoreProcessingUiState(
    action: IThirdPartyHardwareUiState['action'],
    sessionId?: string,
    operationId?: string,
  ): Promise<void> {
    const owner = this.uiStateOwner;
    if (!owner) return Promise.resolve();
    if (sessionId && owner?.sessionId !== sessionId) return Promise.resolve();
    const replacement = { ...owner, uiRequestId: generateUUID() };
    // Completion may restore this operation's progress, but cannot replace a
    // newer prompt published by another adapter or the service layer.
    return thirdPartyHardwareUiStateAtom.set((state) => {
      if (
        this.uiStateOwner !== owner ||
        state?.vendor !== this.vendor ||
        state.uiRequestId !== owner.uiRequestId ||
        (operationId !== undefined && state.operationId !== operationId)
      )
        return state;
      this.uiStateOwner = replacement;
      return {
        ...state,
        action,
        payload: undefined,
        uiRequestId: replacement.uiRequestId,
      };
    });
  }

  private uiEventHandlers = new Set<(event: IAdapterUiEvent) => void>();

  private connectionStateHandlers = new Set<
    (event: IThirdPartyHardwareConnectionStateEvent) => void
  >();

  onUiEvent(handler: (event: IAdapterUiEvent) => void): () => void {
    this.uiEventHandlers.add(handler);
    return () => {
      this.uiEventHandlers.delete(handler);
    };
  }

  onConnectionStateChange(
    handler: (event: IThirdPartyHardwareConnectionStateEvent) => void,
  ): () => void {
    this.connectionStateHandlers.add(handler);
    return () => {
      this.connectionStateHandlers.delete(handler);
    };
  }

  uiResponse(response: IAdapterUiResponse): void {
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][${this.vendor}] uiResponse type=${
        (response as { type?: string })?.type ?? 'unknown'
      }`,
    );
    this.hw.uiResponse(response);
  }

  cancel(connectId?: string): void {
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][${this.vendor}] cancel hasConnectId=${String(
        Boolean(connectId),
      )}`,
    );
    // Targeted cancellation may refer to an ended or different operation.
    // Its SDK completion events own UI cleanup; only a cancel without a target
    // can dismiss the current prompt before those events arrive.
    if (connectId === undefined) void this.clearUiState();
    this.hw.cancel(connectId);
  }

  protected emitUiEvent(event: IAdapterUiEvent): void {
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][${this.vendor}] emitUiEvent kind=${event.kind} type=${event.type}`,
    );
    for (const handler of this.uiEventHandlers) {
      handler(event);
    }
  }

  protected emitConnectionStateChange(
    event: IThirdPartyHardwareConnectionStateEvent,
  ): void {
    for (const handler of this.connectionStateHandlers) {
      handler(event);
    }
  }
}
