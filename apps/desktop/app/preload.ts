/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unused-vars,@typescript-eslint/require-await */
import { EOneKeyBleMessageKeys } from '@onekeyfe/hd-shared';
import {
  THIRD_PARTY_BLE_CHANNELS,
  isThirdPartyBleIpcErrorResponse,
} from '@onekeyfe/hwk-desktop-noble-ble/constants';
import { contextBridge, ipcRenderer } from 'electron';

import {
  APP_RESET_CONTROL_NAME,
  APP_RESET_CONTROL_STORE,
  APP_RESET_PENDING_KEY,
} from '@onekeyhq/shared/src/consts/appResetConsts';
import { OAUTH_CALLBACK_DESKTOP_CHANNEL } from '@onekeyhq/shared/src/consts/authConsts';
import type { IFetchStreamRequest } from '@onekeyhq/shared/types/fetchStream';

import { WALLET_SHELL_PRELOAD_ARGUMENT, ipcMessageKeys } from './config';
import { createDeepLinkInbox } from './libs/deepLinkInbox';
import { createNativeQrScannerBridge } from './libs/nativeQrScannerPreload';
import {
  installShellSelectAll,
  selectAllInFocusedWebview,
} from './libs/shellSelectAll';

import type { EBleDisconnectReason } from '@onekeyfe/hd-shared';
import type { NobleBleAPI } from '@onekeyfe/hd-transport-electron';
import type {
  ElectronBleConnectOptions,
  ElectronBleScanOptions,
} from '@onekeyfe/hwk-adapter-core';
import type { ThirdPartyBleApi } from '@onekeyfe/hwk-desktop-noble-ble';

const DESKTOP_BLE_CONNECTED_ONLY_SCOPE_TTL_MS = 150_000;
const desktopBleConnectedOnlyScopes = new Map<string, Map<number, number>>();
let desktopBleConnectedOnlyScopeId = 0;

type INobleBleIpcErrorResponse = {
  type: 'NobleBleIpcError';
  success: false;
  error: {
    name: string;
    message: string;
    errorCode: number;
    params?: unknown;
  };
};

function isNobleBleIpcErrorResponse(
  response: unknown,
): response is INobleBleIpcErrorResponse {
  if (!response || typeof response !== 'object') {
    return false;
  }
  const candidate = response as Partial<INobleBleIpcErrorResponse>;
  return (
    candidate.type === 'NobleBleIpcError' &&
    candidate.success === false &&
    Boolean(candidate.error) &&
    typeof candidate.error?.name === 'string' &&
    typeof candidate.error.message === 'string' &&
    typeof candidate.error.errorCode === 'number'
  );
}

async function invokeNobleBle<T>(channel: string, ...args: unknown[]) {
  const response = (await ipcRenderer.invoke(channel, ...args)) as
    | T
    | INobleBleIpcErrorResponse;
  if (isNobleBleIpcErrorResponse(response)) {
    // A plain object keeps its structured fields when proxied through
    // contextBridge; Error instances lose custom properties at this boundary.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw response.error;
  }
  return response;
}

async function invokeThirdPartyBle(channel: string, ...args: unknown[]) {
  const response: unknown = await ipcRenderer.invoke(channel, ...args);
  if (isThirdPartyBleIpcErrorResponse(response)) {
    // Rejected as data so `code` survives contextBridge; the SDK transport
    // turns it back into an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw response.error;
  }
  return response;
}

function isDesktopBleConnectedOnlyScopeActive(uuid: string) {
  const scopes = desktopBleConnectedOnlyScopes.get(uuid);
  if (!scopes) {
    return false;
  }
  const now = Date.now();
  for (const [scopeId, expiresAt] of scopes) {
    if (expiresAt <= now) {
      scopes.delete(scopeId);
    }
  }
  if (!scopes.size) {
    desktopBleConnectedOnlyScopes.delete(uuid);
    return false;
  }
  return true;
}

export interface IVerifyUpdateParams {
  downloadUrl?: string;
  latestVersion?: string;
  skipGPGVerification?: boolean;
}

export interface IInstallUpdateParams extends IVerifyUpdateParams {
  buildNumber: string;
  userInitiated?: boolean;
  installSource?: 'capsule' | 'quit' | 'startup' | 'legacy';
}

export type IDesktopEventUnSubscribe = () => void;

// --- Internal state (preload world, not accessible from renderer) ---

let desktopGlobals: { sdkConnectSrc: string } | undefined;
const deepLinks = createDeepLinkInbox((id, kind) => {
  ipcRenderer.send(ipcMessageKeys.ACK_DEEP_LINK_URL, id, kind);
});

ipcRenderer.on(
  ipcMessageKeys.SET_ONEKEY_DESKTOP_GLOBALS,
  (_, globals: { sdkConnectSrc: string }) => {
    desktopGlobals = globals;
  },
);

// --- Channel whitelist for event subscriptions ---

const validChannels = new Set([
  ipcMessageKeys.UPDATE_ERROR,
  ipcMessageKeys.UPDATE_DOWNLOADING,
  ipcMessageKeys.UPDATE_DOWNLOADED,
  ipcMessageKeys.CHECK_FOR_UPDATES,
  ipcMessageKeys.APP_OPEN_SETTINGS,
  ipcMessageKeys.APP_LOCK_NOW,
  ipcMessageKeys.PRIME_STRIPE_RESOURCE_FORBIDDEN,
  ipcMessageKeys.TOUCH_UPDATE_RES_SUCCESS,
  ipcMessageKeys.TOUCH_UPDATE_PROGRESS,
  ipcMessageKeys.CLIENT_LOG_UPLOAD_PROGRESS,
  ipcMessageKeys.SHOW_ABOUT_WINDOW,
  ipcMessageKeys.CPU_WATCHDOG_OPEN_EXPORT_LOGS,
  'memory-pressure-warning',
  'memory-pressure-critical',
  'gpu-process-crashed',
]);

// --- Platform info (fetched once from main process, sandbox-compatible) ---

// Shape mirrors IDesktopApiPlatformInfo in
// @onekeyhq/shared/types/desktopApiPlatformInfo (kept inline to avoid import
// ordering churn in this sandbox-critical preload). The IPC writer in
// registerInfoHandlers.ts is typed against the shared interface, so any
// addition/rename there will still surface here via a tsc error on the reads.
const platformInfo = ipcRenderer.sendSync(ipcMessageKeys.GET_PLATFORM_INFO) as {
  arch: string;
  platform: string;
  systemVersion: string;
  logicalProcessorCount: number;
  totalMemoryBytes: number;
  isMas: boolean;
  channel?: string;
  deskChannel: string;
  processStartAt: number;
  supportsShareImageFile: boolean;
  supportsFloatingChart: boolean;
};

const isDev = ipcRenderer.sendSync(ipcMessageKeys.IS_DEV);

// Preload runs per-window; detect tray so tray-only surfaces can be scoped
// away from the main renderer. Renderer's `location` is the legitimate API
// here — not the global `window.location` shadowing case the rule guards.
const isTrayWindow =
  // eslint-disable-next-line no-restricted-globals
  typeof location !== 'undefined' &&
  // eslint-disable-next-line no-restricted-globals
  new URLSearchParams(location.search).get('render') === 'tray';

// Renderer-created about:blank windows can inherit the wallet's arguments.
const isWalletShell =
  process.isMainFrame &&
  !isTrayWindow &&
  globalThis.window.opener === null &&
  process.argv.includes(WALLET_SHELL_PRELOAD_ARGUMENT);

let bootDocumentId: number | undefined;
let pendingBootSuccess = false;
const deepLinkStartup = Promise.withResolvers<void>();
let deepLinkStartupChecked = false;
let legacyDeepLinkResetId: string | undefined;
let usesDeepLinkResetLifecycle = false;
let pendingDeepLinkCutoffs = 0;
let resetPromptWaiting = false;
let hasExplicitResetPromptState = false;
let legacyResetPromptObserver: MutationObserver | undefined;

async function applyDeepLinkReset(
  method: 'discardAppResetDeepLinks' | 'setAppResetDeepLinkIsolation',
  params: [string] | [string, boolean],
) {
  const starting = params[1] !== false;
  if (starting) pendingDeepLinkCutoffs += 1;
  try {
    await deepLinkStartup.promise;
    const cutoff: unknown = await ipcRenderer.invoke('DESKTOP_API_CALL', {
      module: 'system',
      method,
      params,
    });
    if (typeof cutoff === 'number') {
      deepLinks.discardThrough(cutoff);
    }
  } finally {
    if (starting) pendingDeepLinkCutoffs -= 1;
  }
}

function readResetMarkerId(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(APP_RESET_CONTROL_NAME);
    let missingDatabase = false;
    open.onupgradeneeded = (event) => {
      // A fresh profile has no marker. Leave schema creation to appResetState.
      missingDatabase = event.oldVersion === 0;
      open.transaction?.abort();
    };
    open.onerror = () => {
      if (missingDatabase && open.error?.name === 'AbortError') {
        resolve(null);
      } else {
        reject(open.error);
      }
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        const marker = db
          .transaction(APP_RESET_CONTROL_STORE)
          .objectStore(APP_RESET_CONTROL_STORE)
          .get(APP_RESET_PENDING_KEY);
        marker.onsuccess = () => {
          const value = marker.result as { operationId?: unknown } | undefined;
          if (value === undefined) {
            resolve(null);
          } else if (
            typeof value?.operationId === 'string' &&
            value.operationId
          ) {
            resolve(value.operationId);
          } else {
            reject(new Error('Invalid app reset marker'));
          }
        };
        marker.onerror = () => reject(marker.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

async function checkDeepLinkStartup(id: number, inheritedResetId?: string) {
  legacyDeepLinkResetId ??= inheritedResetId;
  try {
    const operationId = await readResetMarkerId();
    legacyDeepLinkResetId ??= operationId ?? undefined;
    // If there is a marker, the main process discards queued deliveries before
    // acknowledging the check. A clean startup can deliver as soon as it is ready.
    deepLinkStartupChecked = operationId === null;
    const cutoff: unknown = await ipcRenderer.invoke(
      ipcMessageKeys.BOOT_DEEP_LINKS_READY,
      id,
      operationId,
    );
    if (typeof cutoff === 'number') deepLinks.discardThrough(cutoff);
    deepLinkStartupChecked = typeof cutoff === 'number';
  } catch {
    // Keep queued links out of this document if reset state cannot be read.
    deepLinkStartupChecked = false;
  } finally {
    deepLinkStartup.resolve();
  }
}

function reportBootSuccess(id: number) {
  ipcRenderer.send(ipcMessageKeys.MARK_BOOT_SUCCESS, id);
  void deepLinkStartup.promise.then(async () => {
    const operationId = legacyDeepLinkResetId;
    if (!operationId || usesDeepLinkResetLifecycle) return;
    // Older signed renderers never send an explicit completion. Boot success
    // can also precede a planned reload, so verify the marker separately.
    try {
      if (
        (await readResetMarkerId()) === null &&
        legacyDeepLinkResetId === operationId &&
        !usesDeepLinkResetLifecycle
      ) {
        await applyDeepLinkReset('setAppResetDeepLinkIsolation', [
          operationId,
          false,
        ]);
        if (legacyDeepLinkResetId === operationId) {
          legacyDeepLinkResetId = undefined;
        }
      }
    } catch {
      // Keep isolation in place if the marker cannot be checked.
    }
  });
}

function reportResetPromptWaiting(waiting: boolean) {
  if (resetPromptWaiting === waiting) return;
  resetPromptWaiting = waiting;
  if (bootDocumentId !== undefined) {
    ipcRenderer.send(
      ipcMessageKeys.BOOT_RESET_PROMPT_WAITING,
      bootDocumentId,
      waiting,
    );
  }
}

function watchLegacyResetPrompt() {
  // Older signed bundles already expose these reset controls but do not send
  // the pause signal. Stop inspecting the DOM once the renderer reports state.
  const update = () => {
    const choice = document.querySelector(
      '[data-testid="interrupted-reset-cancel"], [data-testid="interrupted-reset-retry"]',
    );
    reportResetPromptWaiting(Boolean(choice));
  };
  legacyResetPromptObserver = new MutationObserver(update);
  legacyResetPromptObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
  update();
}

if (isWalletShell) {
  ipcRenderer.on(
    ipcMessageKeys.BOOT_DOCUMENT_READY,
    (
      _event,
      id: number,
      isOta: boolean,
      resetOperationId?: string,
      cutoff = 0,
    ) => {
      if (bootDocumentId !== undefined) return;
      bootDocumentId = id;
      deepLinks.discardThrough(cutoff);
      void checkDeepLinkStartup(id, resetOperationId);
      if (resetPromptWaiting) {
        ipcRenderer.send(ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, id, true);
      }
      if (pendingBootSuccess) {
        reportBootSuccess(id);
        pendingBootSuccess = false;
      } else if (isOta && !hasExplicitResetPromptState && document.body) {
        watchLegacyResetPrompt();
      }
    },
  );
  ipcRenderer.on(ipcMessageKeys.EVENT_OPEN_URL, (_event, data) => {
    if (deepLinkStartupChecked && !pendingDeepLinkCutoffs)
      deepLinks.receive(data);
  });
  const selectAll = installShellSelectAll(document, {
    isMac: platformInfo.platform === 'darwin',
    selectInWebview: () => {
      contextBridge.executeInMainWorld({ func: selectAllInFocusedWebview });
    },
    selectInChildFrame: () => {
      ipcRenderer.send(ipcMessageKeys.EDIT_SELECT_ALL_IN_CHILD_FRAME);
    },
  });
  ipcRenderer.on(
    ipcMessageKeys.EDIT_SELECT_ALL,
    (_event, fromContextMenu: boolean) => {
      selectAll(fromContextMenu);
    },
  );
}

// --- desktopApi: legacy API surface (plain object, contextBridge-compatible) ---

const desktopApi = {
  qrScanner: isTrayWindow
    ? undefined
    : createNativeQrScannerBridge({
        platform: platformInfo?.platform,
        isMainFrame: Boolean(platformInfo),
      }),
  on: (channel: string, func: (...args: any[]) => any) => {
    if (validChannels.has(channel)) {
      const callback = (_: any, ...args: any[]) => func(...args);
      ipcRenderer.on(channel, callback);
      return () => {
        ipcRenderer.removeListener(channel, callback);
      };
    }
  },
  arch: platformInfo.arch,
  platform: platformInfo.platform,
  logDirectory: ipcRenderer.sendSync(ipcMessageKeys.LOG_DIRECTORY),
  deskChannel: platformInfo.deskChannel,
  systemVersion: platformInfo.systemVersion,
  logicalProcessorCount: platformInfo.logicalProcessorCount,
  totalMemoryBytes: platformInfo.totalMemoryBytes,
  isMas: platformInfo.isMas,
  processStartAt: platformInfo.processStartAt,
  claimStartupTiming: (stage: 'jsReadyTime' | 'uiVisibleTime'): boolean =>
    !isTrayWindow &&
    ipcRenderer.sendSync(ipcMessageKeys.CLAIM_STARTUP_TIMING, stage) === true,
  releaseStartupTiming: (stage: 'jsReadyTime' | 'uiVisibleTime'): void => {
    if (!isTrayWindow) {
      ipcRenderer.sendSync(ipcMessageKeys.RELEASE_STARTUP_TIMING, stage);
    }
  },
  supportsShareImageFile: platformInfo.supportsShareImageFile,
  supportsFloatingChart: platformInfo.supportsFloatingChart,
  supportsCustomUserAgent: true,
  isDev,
  channel: platformInfo.channel,
  ready: () => ipcRenderer.send(ipcMessageKeys.APP_READY),
  addIpcEventListener: (event: string, listener: (...args: any[]) => void) => {
    if (event === ipcMessageKeys.EVENT_OPEN_URL && isWalletShell) {
      return deepLinks.subscribe(listener);
    }
    // TRAY_* channels are scoped per window so neither renderer can sniff
    // or impersonate the other's half of the tray pipeline.
    const validIpcEventChannels = new Set([
      ipcMessageKeys.WEBVIEW_NEW_WINDOW,
      ipcMessageKeys.APP_STATE,
      ipcMessageKeys.APP_SHORTCUT,
      ipcMessageKeys.APP_IDLE,
      ipcMessageKeys.SERVER_START_RES,
      ipcMessageKeys.SERVER_LISTENER,
      OAUTH_CALLBACK_DESKTOP_CHANNEL,
      ...(isTrayWindow
        ? [ipcMessageKeys.TRAY_UPDATE]
        : [ipcMessageKeys.TRAY_DATA_REQUEST, ipcMessageKeys.TRAY_ACTION]),
    ]);
    if (!validIpcEventChannels.has(event)) {
      console.warn(`[preload] addIpcEventListener: blocked channel "${event}"`);
      return () => {};
    }
    // Strip IpcRendererEvent to avoid passing non-serializable objects
    // through contextBridge (consistent with desktopApi.on() pattern)
    const wrapped = (_ipcEvent: any, ...args: any[]) => listener(...args);
    ipcRenderer.addListener(event, wrapped);
    return () => {
      ipcRenderer.removeListener(event, wrapped);
    };
  },
  removeIpcEventListener: (
    event: string,
    _listener: (...args: any[]) => void,
  ) => {
    // Deprecated: With contextIsolation, proxy identity prevents matching.
    // Use the unsubscribe function returned by addIpcEventListener instead.
    void event;
  },
  onAppState: (cb: (state: 'active' | 'background') => void) => {
    const handler = (_: any, value: any) => cb(value);
    ipcRenderer.addListener(ipcMessageKeys.APP_STATE, handler);
    return () => {
      ipcRenderer.removeListener(ipcMessageKeys.APP_STATE, handler);
    };
  },
  isFocused: () => ipcRenderer.sendSync(ipcMessageKeys.APP_IS_FOCUSED),
  // Dev-only crash and watchdog test entrypoints. Only attached in dev builds
  // so the channels are absent from the production renderer surface — a
  // tainted page cannot call them. The matching ipcMain listeners in app.ts
  // are also dev-gated.
  ...(isDev
    ? {
        testCrash: () => ipcRenderer.send(ipcMessageKeys.APP_TEST_CRASH),
        forceCpuWatchdog: (
          reason:
            | 'sustained-high-cpu-severe'
            | 'sustained-high-cpu-mild'
            | 'unresponsive',
        ) =>
          ipcRenderer.send(ipcMessageKeys.CPU_WATCHDOG_FORCE_TRIGGER, reason),
        resetCpuWatchdogCooldown: () =>
          ipcRenderer.send(ipcMessageKeys.CPU_WATCHDOG_RESET_COOLDOWN),
      }
    : {}),
  touchUpdateResource: (params: {
    resourceUrl: string;
    dialogTitle: string;
    buttonLabel: string;
  }) => ipcRenderer.send(ipcMessageKeys.TOUCH_RES, params),
  openPrivacyPanel: () =>
    ipcRenderer.send(ipcMessageKeys.TOUCH_OPEN_PRIVACY_PANEL),
  startServer: (port: number, cb: (data: string, success: boolean) => void) => {
    ipcRenderer.on(ipcMessageKeys.SERVER_START_RES, (_, arg) => {
      const { data, success } = arg;
      cb(data, success);
    });
    ipcRenderer.send(ipcMessageKeys.SERVER_START, port);
  },
  stopServer: () => {
    ipcRenderer.send(ipcMessageKeys.SERVER_STOP);
    ipcRenderer.removeAllListeners(ipcMessageKeys.SERVER_START_RES);
    ipcRenderer.removeAllListeners(ipcMessageKeys.SERVER_LISTENER);
  },
  serverListener: (
    cb: (request: {
      requestId: string;
      postData: any;
      type: string;
      url: string;
    }) => void,
  ) => {
    ipcRenderer.on(ipcMessageKeys.SERVER_LISTENER, (_, arg) => {
      const { requestId, type, url, postData } = arg;
      cb({ requestId, postData, type, url });
    });
  },
  serverRespond: (
    requestId: string,
    code: number,
    type: string,
    body: string,
  ) => {
    ipcRenderer.send(ipcMessageKeys.SERVER_RESPOND, {
      requestId,
      code,
      type,
      body,
    });
  },
  setSystemIdleTime: (idleTime: number, cb?: () => void) => {
    ipcRenderer.on(ipcMessageKeys.APP_IDLE, () => {
      cb?.();
    });
    ipcRenderer.send(ipcMessageKeys.APP_SET_IDLE_TIME, idleTime);
  },
  // Desktop Bluetooth
  nobleBle: {
    beginConnectedOnlyScope: (uuid: string) => {
      desktopBleConnectedOnlyScopeId += 1;
      const scopes = desktopBleConnectedOnlyScopes.get(uuid) ?? new Map();
      scopes.set(
        desktopBleConnectedOnlyScopeId,
        Date.now() + DESKTOP_BLE_CONNECTED_ONLY_SCOPE_TTL_MS,
      );
      desktopBleConnectedOnlyScopes.set(uuid, scopes);
      return desktopBleConnectedOnlyScopeId;
    },
    endConnectedOnlyScope: (uuid: string, scopeId: number) => {
      const scopes = desktopBleConnectedOnlyScopes.get(uuid);
      scopes?.delete(scopeId);
      if (!scopes?.size) {
        desktopBleConnectedOnlyScopes.delete(uuid);
      }
    },
    enumerate: () => invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_ENUMERATE),
    stopScan: () => invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_STOP_SCAN),
    getDevice: (uuid: string) =>
      invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_GET_DEVICE, uuid),
    connect: (uuid: string) =>
      isDesktopBleConnectedOnlyScopeActive(uuid)
        ? Promise.resolve()
        : invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_CONNECT, uuid),
    release: (uuid: string, keepSession?: boolean) =>
      invokeNobleBle(
        EOneKeyBleMessageKeys.NOBLE_BLE_RELEASE,
        uuid,
        keepSession,
      ),
    disconnect: (uuid: string) =>
      isDesktopBleConnectedOnlyScopeActive(uuid)
        ? Promise.resolve()
        : invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_DISCONNECT, uuid),
    subscribe: (uuid: string) =>
      invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_SUBSCRIBE, uuid),
    unsubscribe: (uuid: string) =>
      isDesktopBleConnectedOnlyScopeActive(uuid)
        ? Promise.resolve()
        : invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_UNSUBSCRIBE, uuid),
    write: (uuid: string, data: string, options?: { pacingDelayMs?: number }) =>
      invokeNobleBle(
        EOneKeyBleMessageKeys.NOBLE_BLE_WRITE,
        uuid,
        data,
        options,
      ),
    cancelPairing: () =>
      invokeNobleBle(EOneKeyBleMessageKeys.NOBLE_BLE_CANCEL_PAIRING),
    onNotification: (callback: (deviceId: string, data: string) => void) => {
      const subscription = (_: unknown, deviceId: string, data: string) => {
        callback(deviceId, data);
      };
      ipcRenderer.on(
        EOneKeyBleMessageKeys.NOBLE_BLE_NOTIFICATION,
        subscription,
      );
      return () => {
        ipcRenderer.removeListener(
          EOneKeyBleMessageKeys.NOBLE_BLE_NOTIFICATION,
          subscription,
        );
      };
    },
    onMtuChanged: (callback: (device: { id: string; mtu: number }) => void) => {
      const subscription = (
        _: unknown,
        device: { id: string; mtu: number },
      ) => {
        callback(device);
      };
      ipcRenderer.on(EOneKeyBleMessageKeys.NOBLE_BLE_MTU_CHANGED, subscription);
      return () => {
        ipcRenderer.removeListener(
          EOneKeyBleMessageKeys.NOBLE_BLE_MTU_CHANGED,
          subscription,
        );
      };
    },
    onDeviceDisconnected: (
      callback: (device: {
        id: string;
        name: string;
        reason?: EBleDisconnectReason;
      }) => void,
    ) => {
      // Forward the payload whole so `reason` reaches the transport, which
      // logs it. It does not gate what happens: every link drop is reported.
      const subscription = (
        _: unknown,
        device: { id: string; name: string; reason?: EBleDisconnectReason },
      ) => {
        callback(device);
      };
      ipcRenderer.on(
        EOneKeyBleMessageKeys.BLE_DEVICE_DISCONNECTED,
        subscription,
      );
      return () => {
        ipcRenderer.removeListener(
          EOneKeyBleMessageKeys.BLE_DEVICE_DISCONNECTED,
          subscription,
        );
      };
    },
    checkAvailability: () =>
      invokeNobleBle(EOneKeyBleMessageKeys.BLE_AVAILABILITY_CHECK),
  } as NobleBleAPI,
  // Vendor-neutral BLE channel for third-party hardware (Trezor today,
  // Ledger / other vendors can plug in the same shape later). The shape
  // mirrors SDK's `ThirdPartyBleApi` because Trezor was the first consumer,
  // but nothing here is Trezor-specific — the underlying IPC channels
  // happen to currently be those registered by `initThirdPartyBleSupport`
  // in main, and they can be swapped/multiplexed without touching this
  // renderer surface.
  thirdPartyBle: {
    scan: (options?: ElectronBleScanOptions) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.scan, options),
    stopScan: (vendor?: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.stopScan, vendor),
    connect: (id: string, options?: ElectronBleConnectOptions) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.connect, id, options),
    disconnect: (id: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.disconnect, id),
    subscribe: (id: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.subscribe, id),
    unsubscribe: (id: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.unsubscribe, id),
    write: (id: string, hexData: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.write, id, hexData),
    checkAvailability: () =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.availability),
    getDevice: (id: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.getDevice, id),
    // cspell:ignore Rssi
    readRssi: (id: string) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.readRssi, id),
    cancelPairing: (options?: { vendor: string; id?: string }) =>
      invokeThirdPartyBle(THIRD_PARTY_BLE_CHANNELS.cancelPairing, options),
    onNotification: (handler: (id: string, hexData: string) => void) => {
      const subscription = (_: unknown, id: string, hexData: string) => {
        handler(id, hexData);
      };
      ipcRenderer.on(THIRD_PARTY_BLE_CHANNELS.notification, subscription);
      return () => {
        ipcRenderer.removeListener(
          THIRD_PARTY_BLE_CHANNELS.notification,
          subscription,
        );
      };
    },
    onDeviceDisconnected: (handler: (id: string) => void) => {
      const subscription = (_: unknown, id: string) => {
        handler(id);
      };
      ipcRenderer.on(THIRD_PARTY_BLE_CHANNELS.disconnected, subscription);
      return () => {
        ipcRenderer.removeListener(
          THIRD_PARTY_BLE_CHANNELS.disconnected,
          subscription,
        );
      };
    },
  } as ThirdPartyBleApi,
  fetchStream: (params: IFetchStreamRequest) =>
    ipcRenderer.invoke(ipcMessageKeys.FETCH_STREAM, params),
  getCpuUsage: () => ipcRenderer.invoke(ipcMessageKeys.SYSTEM_GET_CPU_USAGE),
  getMemoryUsage: () =>
    ipcRenderer.invoke(ipcMessageKeys.SYSTEM_GET_MEMORY_USAGE),
  appVersion: process.env.VERSION || '',
  // Boot Recovery
  markBootSuccess: () => {
    if (!isWalletShell) return;
    legacyResetPromptObserver?.disconnect();
    if (bootDocumentId === undefined) {
      pendingBootSuccess = true;
    } else {
      reportBootSuccess(bootDocumentId);
    }
  },
  setBootResetPromptWaiting: (waiting: boolean) => {
    if (!isWalletShell || typeof waiting !== 'boolean') return;
    hasExplicitResetPromptState = true;
    legacyResetPromptObserver?.disconnect();
    reportResetPromptWaiting(waiting);
  },
  discardAppResetDeepLinks: isWalletShell
    ? async (operationId: string) => {
        await applyDeepLinkReset('discardAppResetDeepLinks', [operationId]);
        legacyDeepLinkResetId = operationId;
      }
    : undefined,
  setAppResetDeepLinkIsolation: isWalletShell
    ? async (operationId: string, active: boolean) => {
        usesDeepLinkResetLifecycle = true;
        await applyDeepLinkReset('setAppResetDeepLinkIsolation', [
          operationId,
          active,
        ]);
      }
    : undefined,
  setConsecutiveBootFailCount: (count: number) =>
    ipcRenderer.send(ipcMessageKeys.SET_CONSECUTIVE_BOOT_FAIL_COUNT, count),
  recoveryExportLogs: () =>
    ipcRenderer.invoke(ipcMessageKeys.RECOVERY_EXPORT_LOGS),
  recoveryTryAgain: () => ipcRenderer.invoke(ipcMessageKeys.RECOVERY_TRY_AGAIN),
  recoveryAutoRepair: () =>
    ipcRenderer.invoke(ipcMessageKeys.RECOVERY_AUTO_REPAIR),
  sendTrayData: (data: any) =>
    ipcRenderer.send(ipcMessageKeys.TRAY_DATA_RESPONSE, data),
  // `sendTrayAction` / `sendTrayReady` are only exposed in the tray window
  // so the main renderer cannot reach TRAY_ACTION / TRAY_READY at all —
  // belt-and-suspenders with the sender-id checks in trayIpc.ts.
  ...(isTrayWindow
    ? {
        sendTrayAction: (action: any) =>
          ipcRenderer.send(ipcMessageKeys.TRAY_ACTION, action),
        sendTrayReady: () => ipcRenderer.send(ipcMessageKeys.TRAY_READY),
      }
    : {}),
  toggleTray: (enabled: boolean) =>
    ipcRenderer.send(ipcMessageKeys.TRAY_TOGGLE, enabled),
};

// --- desktopApiBridge: invoke-based bridge for desktopApiProxy (replaces JsBridge) ---

// The tray window shares this preload but is not authorized to call
// DESKTOP_API_CALL (main rejects by sender-id). Stubbing `call` locally
// avoids noisy warnings and flags any tray-side caller as a bug — all
// tray data must arrive via TRAY_UPDATE.

const desktopApiBridge = {
  call: isTrayWindow
    ? (module: string, method: string) => {
        console.warn(
          `[tray preload] blocked DESKTOP_API_CALL from tray renderer: ${module}.${method}`,
        );
        return Promise.reject(
          new Error(
            `DESKTOP_API_CALL not available in tray renderer: ${module}.${method}`,
          ),
        );
      }
    : (module: string, method: string, ...params: any[]) =>
        ipcRenderer.invoke('DESKTOP_API_CALL', { module, method, params }),
};

// --- Expose everything to renderer ---

const exposeToMainWorld = (key: string, value: unknown) => {
  try {
    contextBridge.exposeInMainWorld(key, value);
  } catch (err) {
    // contextBridge requires contextIsolation; log the error for diagnostics.
    // The globalThis fallback only works when contextIsolation is disabled.
    console.error(
      `[preload] Failed to expose '${key}' via contextBridge:`,
      err,
    );
    (globalThis as any)[key] = value;
  }
};

exposeToMainWorld('desktopApi', desktopApi);
exposeToMainWorld('desktopApiBridge', desktopApiBridge);

if (!isTrayWindow) {
  exposeToMainWorld(
    '$mmkvSync',
    (args: { method: string; id: string; key?: string; value?: unknown }) =>
      ipcRenderer.sendSync('mmkv:sync', args),
  );
}

// Expose getters for globals managed by IPC events
exposeToMainWorld('ONEKEY_DESKTOP_GLOBALS_GETTER', () => desktopGlobals);
if (isWalletShell) {
  exposeToMainWorld('ONEKEY_DESKTOP_DEEP_LINKS_GETTER', () =>
    pendingDeepLinkCutoffs ? [] : deepLinks.peek(),
  );
  exposeToMainWorld('ONEKEY_DESKTOP_DEEP_LINKS_CLEAR', deepLinks.clear);
  exposeToMainWorld('ONEKEY_DESKTOP_DEEP_LINKS_ACK', deepLinks.acknowledge);
  exposeToMainWorld(
    'ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE',
    deepLinks.subscribeForCompletion,
  );
}
