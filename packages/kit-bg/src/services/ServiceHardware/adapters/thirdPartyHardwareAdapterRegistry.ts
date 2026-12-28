import { EThirdPartyDevicePermissionDeniedReason } from '@onekeyhq/shared/src/errors/errors/thirdPartyHardwareErrors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  checkBLEPermissions,
  checkBLEState,
} from '@onekeyhq/shared/src/hardware/blePermissions';
import { LEDGER_CONFIG } from '@onekeyhq/shared/src/hardware/config/ledger';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import {
  getDesktopBluetoothAvailability,
  isDesktopHardwareTransportAllowed,
} from './BaseAdapter';

import type { IThirdPartyHardwareAdapter } from './types';
import type {
  IConnector,
  IHardwareBridge,
  UiResponseEvent,
} from '@onekeyfe/hwk-adapter-core';

type IHwkSdkLogEvent = {
  type: string;
  message?: string;
};

type ITrezorAdapterModule = typeof import('@onekeyfe/hwk-trezor-adapter') & {
  onSdkEvent?: (listener: (event: IHwkSdkLogEvent) => void) => () => void;
};

let unsubscribeTrezorSdkEvent: (() => void) | undefined;

export function resetTrezorSdkLogSubscriptionForTesting(): void {
  unsubscribeTrezorSdkEvent?.();
  unsubscribeTrezorSdkEvent = undefined;
}

function ensureTrezorSdkLogSubscription(
  trezorAdapterModule: ITrezorAdapterModule,
): (() => void) | undefined {
  if (!unsubscribeTrezorSdkEvent) {
    unsubscribeTrezorSdkEvent = trezorAdapterModule.onSdkEvent?.((event) => {
      if (event.type === 'log') {
        defaultLogger.hardware.sdkLog.log(`[hwk] ${event.message ?? ''}`);
      }
    });
  }
  return () => {
    unsubscribeTrezorSdkEvent?.();
    unsubscribeTrezorSdkEvent = undefined;
  };
}

function isTrezorThpCredential(
  value: unknown,
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const credential = value as {
    credential?: unknown;
    host_static_key?: unknown;
    trezor_static_public_key?: unknown;
  };
  return (
    typeof credential.credential === 'string' &&
    typeof credential.host_static_key === 'string' &&
    typeof credential.trezor_static_public_key === 'string'
  );
}

type IDevicePermissionAwareAdapter = {
  on: (
    event: string,
    listener: (event?: {
      payload?: { transportType?: string };
    }) => Promise<void>,
  ) => void;
  uiResponse: (response: UiResponseEvent) => void;
};

/**
 * Wire the host's BLE permission gate for one vendor's adapter. The SDK emits
 * REQUEST_DEVICE_PERMISSION before scanning/connecting; on native we check the
 * app-level BLE permission and Bluetooth power state, show the matching dialog,
 * then reply. Desktop uses the shared Bluetooth gate. Browser USB and HID
 * permissions remain with the browser.
 *
 * Without this handler the SDK's gate no-ops (listenerCount === 0) and a
 * missing-permission scan surfaces as a raw BleError toast instead of the
 * permission dialog — so every BLE-capable vendor must register it.
 */
async function registerThirdPartyDevicePermissionHandler(
  hw: IDevicePermissionAwareAdapter,
  vendor: EHardwareVendor,
): Promise<void> {
  const { UI_REQUEST, UI_RESPONSE } =
    await import('@onekeyfe/hwk-adapter-core');
  hw.on(UI_REQUEST.REQUEST_DEVICE_PERMISSION, async (event) => {
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] REQUEST_DEVICE_PERMISSION',
    );
    let granted = true;
    let reason: EThirdPartyDevicePermissionDeniedReason | undefined;
    if (
      platformEnv.isSupportDesktopBle &&
      event?.payload?.transportType === 'ble'
    ) {
      reason = (await getDesktopBluetoothAvailability()) ?? undefined;
      granted = !reason;
    } else if (platformEnv.isNative) {
      const isPermissionGranted = !!(await checkBLEPermissions());
      if (!isPermissionGranted) {
        granted = false;
        reason = EThirdPartyDevicePermissionDeniedReason.permissionDenied;
      } else {
        const isBluetoothOn = await checkBLEState();
        if (!isBluetoothOn) {
          granted = false;
          reason = EThirdPartyDevicePermissionDeniedReason.bluetoothTurnedOff;
        }
        defaultLogger.hardware.sdkLog.log(
          `[3rdPartyHW][Registry] BLE state enabled=${String(isBluetoothOn)}`,
        );
      }
    }
    defaultLogger.hardware.sdkLog.log(
      `[3rdPartyHW][Registry] BLE permission granted=${String(granted)}`,
    );
    if (!granted && reason) {
      appEventBus.emit(
        EAppEventBusNames.ShowThirdPartyHardwarePermissionDialog,
        { vendor, reason },
      );
    }
    const permissionPayload = reason ? { granted, reason } : { granted };
    hw.uiResponse({
      type: UI_RESPONSE.RECEIVE_DEVICE_PERMISSION,
      payload: permissionPayload,
    });
  });
}

/**
 * Factory that lazily constructs an IThirdPartyHardwareAdapter for one vendor.
 *
 * Dynamic imports inside each factory keep per-vendor dependencies
 * (connector loaders, SDK adapters) out of the eager load graph — they're
 * only pulled in when the user actually touches that vendor's device.
 */
export type IThirdPartyHardwareAdapterFactory =
  () => Promise<IThirdPartyHardwareAdapter>;

/** Account paths per Keystone QR key request on every platform; only the hint for a larger one differs. */
const KEYSTONE_QR_KEY_REQUEST_LIMIT = 20;

/**
 * Registry of third-party vendor → adapter factory. Single source of truth;
 * ServiceHardware iterates this, never hard-codes vendor names. Add a vendor
 * by appending an entry with a dynamic-import factory.
 */
export const thirdPartyHardwareAdapterRegistry = {
  [EHardwareVendor.trezor]: async () => {
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] trezor factory start',
    );
    const { TrezorAdapter } = await import('./TrezorAdapter');
    // webpack resolves this to the platform-specific variant:
    //   - ext Service Worker (MV3) → `trezor.ext-bg-v3.ts` (bridges to offscreen)
    //   - desktop / native / web   → `trezor.desktop.ts` / `.native.ts` / `.ts`
    const { createTrezorConnector } =
      await import('@onekeyhq/shared/src/hardware/connector-loader/trezor');
    const trezorAdapterModule =
      (await import('@onekeyfe/hwk-trezor-adapter')) as ITrezorAdapterModule;
    const { TrezorAdapter: HwkTrezorAdapter } = trezorAdapterModule;
    const disposeSdkEvents =
      ensureTrezorSdkLogSubscription(trezorAdapterModule);
    let connector: Awaited<ReturnType<typeof createTrezorConnector>>;
    if (platformEnv.isExtensionBackground) {
      const { getOffscreenHardwareBridgeClient } =
        await import('./offscreenHardwareBridgeClient');
      connector = await (
        createTrezorConnector as (options: {
          bridge: IHardwareBridge;
        }) => ReturnType<typeof createTrezorConnector>
      )({ bridge: getOffscreenHardwareBridgeClient() });
    } else {
      connector = await (
        createTrezorConnector as () => ReturnType<typeof createTrezorConnector>
      )();
    }

    // Warm-load persisted THP credentials before the first session. Credentials
    // now live per-device in each Trezor's IDBDevice settings (so forget-device
    // clears them for free), so gather them across all devices and seed the
    // connector. On the extension path setKnownCredentials round-trips into the
    // offscreen connector via the bridge; on other platforms it sets directly.
    // Either way, the next `ThpHandshakeInitRequest` ships these to the device
    // and the device routes to autoconnect, skipping CodeEntry / QrCode / NFC.
    let knownDeviceConnections: Array<{
      deviceId: string;
      usbConnectId?: string;
      bleConnectId?: string;
    }> = [];
    try {
      const localDbModule =
        await import('@onekeyhq/kit-bg/src/dbs/local/localDb');
      const localDb = localDbModule.default;
      const { devices } = await localDb.getAllDevices();
      const { thirdPartyTransportLocators } =
        await import('@onekeyhq/kit-bg/src/vaults/base/thirdPartyHardwareCommonParams');
      knownDeviceConnections = devices
        .filter((device) => device.vendor === EHardwareVendor.trezor)
        .map((device) => ({
          deviceId: device.deviceId,
          // Through the helper, not off the record: a wallet onboarded before
          // the per-channel columns existed keeps its locator in the legacy
          // column, and reading raw would warm-load it as "no connections".
          ...thirdPartyTransportLocators(device),
        }));
      // Only Trezor devices ever store thpCredentials, so presence is enough.
      const stored = devices.flatMap(
        (device) => device.settings?.thpCredentials ?? [],
      );
      const validStored = stored.filter(isTrezorThpCredential);
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Registry] trezor warm-load credentials count=${stored.length} valid=${validStored.length}`,
      );
      const hasSetKnownCredentials =
        typeof connector.setKnownCredentials === 'function';
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Registry] trezor warm-load setKnownCredentials=${String(
          hasSetKnownCredentials,
        )} count=${validStored.length}`,
      );
      await connector.setKnownCredentials?.(validStored);
    } catch (error) {
      defaultLogger.hardware.sdkLog.log(
        `[3rdPartyHW][Registry] trezor warm-load failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const HwkTrezorAdapterCtor = HwkTrezorAdapter as unknown as new (
      adapterConnector: typeof connector,
      options: {
        knownDeviceConnections: typeof knownDeviceConnections;
        isTransportAllowed?: typeof isDesktopHardwareTransportAllowed;
      },
    ) => InstanceType<typeof HwkTrezorAdapter>;
    if (platformEnv.isSupportDesktopBle)
      await getDesktopBluetoothAvailability();
    const hw = new HwkTrezorAdapterCtor(connector, {
      knownDeviceConnections,
      ...(platformEnv.isSupportDesktopBle
        ? { isTransportAllowed: isDesktopHardwareTransportAllowed }
        : {}),
    });
    await registerThirdPartyDevicePermissionHandler(hw, EHardwareVendor.trezor);
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] trezor adapter ready',
    );
    const adapter = new TrezorAdapter(hw, disposeSdkEvents);
    if (platformEnv.isSupportDesktopBle)
      adapter.watchDesktopBluetoothAvailability();
    return adapter;
  },
  [EHardwareVendor.ledger]: async () => {
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] ledger factory start',
    );
    const { LedgerAdapter } = await import('./LedgerAdapter');
    // webpack resolves this to the platform-specific variant:
    //   - ext Service Worker (MV3) → `ledger.ext-bg-v3.ts` (bridges to offscreen)
    //   - desktop / native / web   → `ledger.desktop.ts` / `.native.ts` / `.ts`
    const { createLedgerConnector } =
      await import('@onekeyhq/shared/src/hardware/connector-loader/ledger');
    const { LedgerAdapter: HwkLedgerAdapter, onSdkEvent } =
      await import('@onekeyfe/hwk-ledger-adapter');
    // SW-side subscriber. Offscreen runtime has its own bus singleton and
    // forwards into this same logger via IPC.
    onSdkEvent((event) => {
      if (event.type === 'log') {
        defaultLogger.hardware.sdkLog.log(`[hwk] ${event.message}`);
      }
    });
    const connector = await createLedgerConnector();
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] ledger connector created',
    );
    // Auto-install a missing Ledger app in-flight: on AppNotInstalled the SDK
    // prompts (REQUEST_INSTALL_APP), installs with progress, then retries.
    // A specific call can opt out via commonParams.autoInstallApp = false.
    if (platformEnv.isSupportDesktopBle)
      await getDesktopBluetoothAvailability();
    const hw = new HwkLedgerAdapter(connector, {
      autoInstallApp: LEDGER_CONFIG.autoInstallApp,
      ...(platformEnv.isSupportDesktopBle
        ? { isTransportAllowed: isDesktopHardwareTransportAllowed }
        : {}),
    });
    await registerThirdPartyDevicePermissionHandler(hw, EHardwareVendor.ledger);
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] ledger adapter ready',
    );
    const adapter = new LedgerAdapter(hw);
    if (platformEnv.isSupportDesktopBle)
      adapter.watchDesktopBluetoothAvailability();
    return adapter;
  },
  [EHardwareVendor.keystone]: async () => {
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] keystone factory start',
    );
    const { KeystoneAdapter } = await import('./KeystoneAdapter');
    const { KeystoneAdapter: HwkKeystoneAdapter } =
      await import('@onekeyfe/hwk-keystone-adapter');
    // Native is QR-only. Connector loading failures on USB-capable targets
    // must surface instead of silently changing the available transports.
    let usbConnector: IConnector | undefined;
    if (!platformEnv.isNative) {
      const { createKeystoneUsbConnector } =
        await import('@onekeyhq/shared/src/hardware/connector-loader/keystone');
      if (platformEnv.isExtensionBackground) {
        const { getOffscreenHardwareBridgeClient } =
          await import('./offscreenHardwareBridgeClient');
        usbConnector = await (
          createKeystoneUsbConnector as (options: {
            bridge: IHardwareBridge;
          }) => ReturnType<typeof createKeystoneUsbConnector>
        )({ bridge: getOffscreenHardwareBridgeClient() });
      } else {
        usbConnector = await createKeystoneUsbConnector();
      }
    }
    const hw = new HwkKeystoneAdapter({
      origin: 'OneKey',
      usbConnector,
      qrKeyRequestLimit: KEYSTONE_QR_KEY_REQUEST_LIMIT,
    });
    defaultLogger.hardware.sdkLog.log(
      '[3rdPartyHW][Registry] keystone adapter ready',
    );
    return new KeystoneAdapter(hw);
  },
} satisfies Partial<Record<EHardwareVendor, IThirdPartyHardwareAdapterFactory>>;

/**
 * Union of vendors that have an adapter registered in this build.
 * Derived from the registry keys — adding a vendor above automatically
 * widens this type; removing a vendor narrows it.
 */
export type IThirdPartyVendor = keyof typeof thirdPartyHardwareAdapterRegistry;
