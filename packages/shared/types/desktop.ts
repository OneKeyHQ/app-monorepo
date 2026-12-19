import type { IDesktopApiGlobal } from './desktopApiPlatformInfo';
import type { IDesktopQrScanner } from './desktopQrScanner';
import type { IFetchStreamRequester } from './fetchStream';
import type { ILocaleSymbol } from '../src/locale';
import type { ITrayAction, ITrayData } from '../src/types/desktop/tray';
import type { EBleDisconnectReason } from '@onekeyfe/hd-shared';
import type { Contexts } from '@sentry/core';
import type { Systeminformation } from 'systeminformation';

export type IDesktopSystemInfo = {
  system: Systeminformation.SystemData;
  cpu: Systeminformation.CpuData;
  os: Systeminformation.OsData;
  sentryContexts: Contexts | undefined;
};

export type IPrefType =
  | 'default'
  | 'camera'
  | 'bluetooth'
  | 'location'
  | 'notification'
  | 'locationService'
  | 'localNetwork';

export type IMediaType = 'camera' | 'microphone' | 'screen';

export type IDesktopAppState = 'active' | 'background' | 'blur';

export type IDesktopEventUnSubscribe = () => void;

// Type for the legacy desktopApi exposed via contextBridge in preload.ts
export type INobleBleApi = {
  /** Restrict background work to an existing link without reconnecting. */
  beginConnectedOnlyScope: (uuid: string) => number;
  endConnectedOnlyScope: (uuid: string, scopeId: number) => void;
  enumerate: () => Promise<{ id: string; name: string }[]>;
  stopScan: () => Promise<void>;
  getDevice: (uuid: string) => Promise<{ id: string; name: string } | null>;
  connect: (uuid: string) => Promise<void>;
  // Logical end-of-operation: the link stays up and the main process starts its
  // idle countdown. `keepSession` holds it on the longer busy backstop instead.
  release: (uuid: string, keepSession?: boolean) => Promise<void>;
  disconnect: (uuid: string) => Promise<void>;
  subscribe: (uuid: string) => Promise<void>;
  unsubscribe: (uuid: string) => Promise<void>;
  // options must reach the main handler: the transport suppresses per-packet
  // write pacing for V2 devices via pacingDelayMs; dropping it silently
  // re-enables the default delay on every packet.
  write: (
    uuid: string,
    data: string,
    options?: { pacingDelayMs?: number },
  ) => Promise<void>;
  cancelPairing: () => Promise<void>;
  onNotification: (
    callback: (deviceId: string, data: string) => void,
  ) => () => void;
  // Diagnostics only: `reason` records whether the link dropped on its own or
  // the main process reclaimed an idle one, but every drop is reported the
  // same way — a link we closed ourselves is still a closed link. Optional,
  // since an older host bridge omits it.
  onDeviceDisconnected: (
    callback: (device: {
      id: string;
      name: string;
      reason?: EBleDisconnectReason;
    }) => void,
  ) => () => void;
  checkAvailability: () => Promise<{
    available: boolean;
    state: string;
    unsupported: boolean;
    initialized: boolean;
  }>;
};

export type IDesktopApiLegacy = IDesktopApiGlobal & {
  qrScanner?: IDesktopQrScanner;
  // Older binaries omit this capability and cannot consume UA bridge headers.
  supportsCustomUserAgent?: boolean;
  on: (
    channel: string,
    func: (...args: any[]) => any,
  ) => IDesktopEventUnSubscribe | undefined;
  logDirectory: string;
  claimStartupTiming: (stage: 'jsReadyTime' | 'uiVisibleTime') => boolean;
  releaseStartupTiming: (stage: 'jsReadyTime' | 'uiVisibleTime') => void;
  ready: () => void;
  onAppState: (cb: (state: IDesktopAppState) => void) => () => void;
  isFocused: () => boolean;
  addIpcEventListener: (
    event: string,
    listener: (...args: any[]) => void,
  ) => () => void;
  /** @deprecated Use the unsubscribe function returned by addIpcEventListener instead. */
  removeIpcEventListener: (
    event: string,
    listener: (...args: any[]) => void,
  ) => void;
  touchUpdateResource: (params: {
    resourceUrl: string;
    dialogTitle: string;
    buttonLabel: string;
  }) => void;
  openPrivacyPanel: () => void;
  startServer: (
    port: number,
    cb: (data: string, success: boolean) => void,
  ) => void;
  serverListener: (
    cb: (request: {
      requestId: string;
      postData: any;
      type: string;
      url: string;
    }) => void,
  ) => void;
  serverRespond: (
    requestId: string,
    code: number,
    type: string,
    body: string,
  ) => void;
  stopServer: () => void;
  setSystemIdleTime: (idleTime: number, cb?: () => void) => void;
  testCrash?: () => void;
  nobleBle: INobleBleApi;
  /** Privacy-chain node requests from the main process (no renderer CORS). */
  fetchStream: IFetchStreamRequester;
  getCpuUsage: () => Promise<{ usage: number }>;
  getMemoryUsage: () => Promise<{
    private: number;
    residentSet: number | undefined;
    blink: { allocated: string; total: string };
  }>;
  appVersion: string;
  markBootSuccess: () => void;
  setBootResetPromptWaiting?: (waiting: boolean) => void;
  retryAppResetDeepLinkStartup?: () => void;
  discardAppResetDeepLinks?: (operationId: string) => Promise<void>;
  setAppResetDeepLinkIsolation?: (
    operationId: string,
    active: boolean,
  ) => Promise<void>;
  setConsecutiveBootFailCount: (count: number) => void;
  recoveryExportLogs: () => Promise<{ error?: string }>;
  recoveryTryAgain: () => Promise<{
    error?: string;
    needsManualRestart?: true;
  }>;
  recoveryAutoRepair: () => Promise<{ error?: string }>;
  // macOS menu bar tray — methods exist on all platforms but are no-ops
  // outside macOS (main process only wires ipcMain handlers when isMac).
  sendTrayData: (data: ITrayData) => void;
  // Only exposed inside the tray BrowserWindow (preload checks
  // `?render=tray`); `undefined` on the main renderer, so callers must
  // guard with optional chaining.
  sendTrayAction?: (action: ITrayAction) => void;
  // Tray renderer → main handshake. Tray-only; undefined on main renderer.
  sendTrayReady?: () => void;
  toggleTray: (enabled: boolean) => void;
};

export type IDesktopApiBridge = {
  call: (module: string, method: string, ...params: any[]) => Promise<any>;
};

export type IDesktopGlobals = {
  sdkConnectSrc?: string;
};

export type IDesktopMainProcessDevOnlyApiParams = {
  module: string;
  method: string;
  params: any[];
};

export const INSTANCE_META_BACKUP_KEY = '$onekey_backup--instance_meta';

export type IInstanceMetaBackup = {
  instanceId: string;
  sensitiveEncodeKey: string;
  instanceIdBackup:
    | {
        v4MigratedInstanceId: string | undefined;
        v5InitializedInstanceId: string | undefined;
      }
    | undefined;
};

export enum EDesktopStoreKeys {
  WinBounds = 'winBounds',
  DevTools = 'devTools',
  Theme = 'theme',
  EncryptedData = 'EncryptedData',
  Language = 'language',
  DisableKeyboardShortcuts = 'disableKeyboardShortcuts',
  ASCFile = 'ascFile',
  UpdateBuildNumber = 'updateBuildNumber',
  UpdateBundleData = 'updateBundleData',
  FallbackUpdateBundleData = 'fallbackUpdateBundleData',
  FailedOtaBundles = 'failedOtaBundles',
  EvictedOtaBundles = 'evictedOtaBundles',
  NativeVersion = 'nativeVersion',
  NativeBuildNumber = 'nativeBuildNumber',
  AppInstanceMetaBackup = INSTANCE_META_BACKUP_KEY,
  // GPU Crash Statistics - for monitoring
  GPUCrashCount = 'gpuCrashCount',
  LastGPUCrashTime = 'lastGPUCrashTime',
  // Boot Recovery
  ConsecutiveBootFailCount = 'consecutiveBootFailCount',
  BootFailAppVersion = 'bootFailAppVersion',
  BootAttempt = 'bootAttempt',
  WindowInitializationAttempt = 'windowInitializationAttempt',
  NetworkThrottle = 'networkThrottle',
}

export type IDesktopFailedOtaBundles = {
  appVersion: string;
  buildNumber: string;
  bundleVersions: string[];
};

export type IDesktopStoreUpdateBundleData = {
  appVersion: string;
  bundleVersion: string;
  signature: string;
};

export type IDesktopStoreFallbackUpdateBundleData =
  IDesktopStoreUpdateBundleData[];

export type IDesktopStoreNetworkThrottleProfile = 'slow4g';

export type IDesktopStoreNetworkThrottle = {
  enabled: boolean;
  profile: IDesktopStoreNetworkThrottleProfile;
};

export type IDesktopStoreMap = {
  [EDesktopStoreKeys.WinBounds]: Electron.Rectangle;
  [EDesktopStoreKeys.DevTools]: boolean;
  [EDesktopStoreKeys.Theme]: string;
  [EDesktopStoreKeys.EncryptedData]: Record<string, string>;
  [EDesktopStoreKeys.Language]: ILocaleSymbol;
  [EDesktopStoreKeys.DisableKeyboardShortcuts]: {
    disableAllShortcuts: boolean;
  };
  [EDesktopStoreKeys.ASCFile]: string;
  [EDesktopStoreKeys.UpdateBuildNumber]: string;
  [EDesktopStoreKeys.NativeVersion]: string;
  [EDesktopStoreKeys.NativeBuildNumber]: string;
  [EDesktopStoreKeys.AppInstanceMetaBackup]: IInstanceMetaBackup;
  [EDesktopStoreKeys.UpdateBundleData]: IDesktopStoreUpdateBundleData;
  [EDesktopStoreKeys.FallbackUpdateBundleData]: IDesktopStoreFallbackUpdateBundleData;
  [EDesktopStoreKeys.FailedOtaBundles]: IDesktopFailedOtaBundles;
  [EDesktopStoreKeys.EvictedOtaBundles]: IDesktopFailedOtaBundles;
  // GPU Crash Statistics
  [EDesktopStoreKeys.GPUCrashCount]: number;
  [EDesktopStoreKeys.LastGPUCrashTime]: number;
  // Boot Recovery
  [EDesktopStoreKeys.ConsecutiveBootFailCount]: number;
  [EDesktopStoreKeys.BootFailAppVersion]: string;
  [EDesktopStoreKeys.BootAttempt]: IDesktopBootAttempt;
  [EDesktopStoreKeys.WindowInitializationAttempt]: Omit<
    IDesktopBootAttempt,
    'bundleVersion'
  >;
  [EDesktopStoreKeys.NetworkThrottle]: IDesktopStoreNetworkThrottle;
};

export type IDesktopBootAttempt = {
  appVersion: string;
  buildNumber: string;
  bundleVersion: string | null;
  count: number;
};

export type IMenuItemType = 'normal' | 'separator' | 'submenu';

export type IMenuItemRole =
  | 'about'
  | 'hide'
  | 'unhide'
  | 'quit'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'delete'
  | 'selectall'
  | 'reload'
  | 'forcereload'
  | 'toggledevtools'
  | 'resetzoom'
  | 'zoomin'
  | 'zoomout'
  | 'togglefullscreen'
  | 'minimize'
  | 'zoom'
  | 'front'
  | 'help';

export interface IMenuItem {
  label: string;
  submenu: IMenu | null;
  type: IMenuItemType;
  role: IMenuItemRole | null;
  accelerator: string | null;
  icon: string | null;
  // cspell:ignore sublabel
  sublabel: string;
  toolTip: string;
  enabled: boolean;
  visible: boolean;
  checked: boolean;
  acceleratorWorksWhenHidden: boolean;
  registerAccelerator: boolean;
  commandId: number;
  userAccelerator: string | null;
}

export interface IMenu {
  groupsMap: Record<string, unknown>;
  items: IMenuItem[];
}
