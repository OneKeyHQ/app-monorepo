import { EDesktopIpcChannel } from '@onekeyhq/shared/src/consts/desktopIpcChannels';

export const WALLET_SHELL_PRELOAD_ARGUMENT = '--onekey-wallet-shell';

export const cspRules = [
  "default-src 'self'",
  "script-src 'self'",
  // inline styles required by React/Tamagui runtime
  "style-src 'self' 'unsafe-inline'",
  // Wallet connects to arbitrary blockchain RPCs, so connect-src must remain open.
  // Webviews (DApp browser) use a separate session with their own CSP.
  'connect-src *',
  "img-src 'self' data: https://onekey.243096.com https://devs.243096.com https://onekey.so https://*.onekey.so https://onekey-asset.com",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

export type IDesktopIAPGetProductsParams = {
  productIDs: string[];
};
export type IDesktopIAPGetProductsResult = {
  bundleId: string;
  canMakePayments: boolean;
  productIDs: string[];
  products: Electron.Product[];
};

export const ipcMessageKeys = {
  IS_DEV: 'IS_DEV',
  LOG_DIRECTORY: 'LOG_DIRECTORY',
  GET_PLATFORM_INFO: 'GET_PLATFORM_INFO',
  CLAIM_STARTUP_TIMING: 'startup/claimTiming',
  RELEASE_STARTUP_TIMING: 'startup/releaseTiming',

  // Updater
  UPDATE_AVAILABLE: 'update/available',
  UPDATE_NOT_AVAILABLE: 'update/not-available',
  UPDATE_ERROR: 'update/error',
  UPDATE_DOWNLOADING: 'update/downloading',
  UPDATE_DOWNLOADED: 'update/downloaded',
  CHECK_FOR_UPDATES: 'update/checkForUpdates',
  TOUCH_UPDATE_RES_SUCCESS: 'touch/update-res-success',
  TOUCH_UPDATE_PROGRESS: 'touch/update-progress',
  CLIENT_LOG_UPLOAD_PROGRESS: EDesktopIpcChannel.CLIENT_LOG_UPLOAD_PROGRESS,
  // OneKey Touch
  TOUCH_RES: 'touch/res',
  TOUCH_OPEN_PRIVACY_PANEL: 'touch/openPrivacyPanel',

  // App
  SHOW_ABOUT_WINDOW: 'showAboutWindow',
  CPU_WATCHDOG_OPEN_EXPORT_LOGS: 'app/cpuWatchdog/openExportLogs',
  CPU_WATCHDOG_FORCE_TRIGGER: 'app/cpuWatchdog/forceTrigger',
  CPU_WATCHDOG_RESET_COOLDOWN: 'app/cpuWatchdog/resetCooldown',
  APP_STATE: 'appState',
  APP_READY: 'app/ready',
  APP_SHORTCUT: 'app/shortcut',
  APP_IDLE: 'app/idle',
  APP_SET_IDLE_TIME: 'app/setIdleTime',
  APP_OPEN_SETTINGS: 'app/openSettings',
  APP_LOCK_NOW: 'app/lockNow',
  APP_TEST_CRASH: 'app/testCrash',
  APP_IS_FOCUSED: 'app/isFocused',
  EDIT_SELECT_ALL: 'edit/selectAll',
  EDIT_SELECT_ALL_IN_CHILD_FRAME: 'edit/selectAllInChildFrame',

  // Theme
  THEME_UPDATE: 'theme/update',

  // build-in http server
  SERVER_START: 'server/start',
  SERVER_STOP: 'server/stop',
  SERVER_START_RES: 'server/start/res',
  SERVER_LISTENER: 'server/listener',
  SERVER_RESPOND: 'server/respond',

  // Event
  EVENT_OPEN_URL: 'event-open-url',

  // DeepLink
  ACK_DEEP_LINK_URL: 'deepLink/ackUrl',

  SET_ONEKEY_DESKTOP_GLOBALS: 'onekey/setDesktopGlobals',

  // webview — channel name lives in `shared/src/consts/desktopIpcChannels`
  // so non-app packages can subscribe without importing from `apps/desktop`.
  WEBVIEW_NEW_WINDOW: EDesktopIpcChannel.WEBVIEW_NEW_WINDOW,
  PRIME_STRIPE_RESOURCE_FORBIDDEN:
    EDesktopIpcChannel.PRIME_STRIPE_RESOURCE_FORBIDDEN,

  // notification
  NOTIFICATION_SET_BADGE_WINDOWS: 'notification/setBadge/windows',

  // Bluetooth
  BLUETOOTH_CHECK_AVAILABILITY: 'bluetooth/checkAvailability',

  // System Resources
  SYSTEM_GET_CPU_USAGE: 'system/getCpuUsage',
  FETCH_STREAM: 'fetch/stream',
  SYSTEM_GET_MEMORY_USAGE: 'system/getMemoryUsage',

  // Boot Recovery
  MARK_BOOT_SUCCESS: 'recovery/markBootSuccess',
  BOOT_DOCUMENT_READY: 'recovery/bootDocumentReady',
  BOOT_DOCUMENT_REQUEST: 'recovery/bootDocumentRequest',
  BOOT_DEEP_LINKS_READY: 'recovery/bootDeepLinksReady',
  BOOT_DEEP_LINKS_ACCEPTED: 'recovery/bootDeepLinksAccepted',
  BOOT_DEEP_LINKS_RESET: 'recovery/bootDeepLinksReset',
  BOOT_DEEP_LINK_DIAGNOSTIC: 'recovery/bootDeepLinkDiagnostic',
  BOOT_RESET_DOCUMENT_WAIT_TIMEOUT: 'recovery/bootResetDocumentWaitTimeout',
  BOOT_RESET_PROMPT_WAITING: 'recovery/bootResetPromptWaiting',
  SET_CONSECUTIVE_BOOT_FAIL_COUNT: 'recovery/setConsecutiveBootFailCount',
  RECOVERY_EXPORT_LOGS: 'recovery/exportLogs',
  RECOVERY_TRY_AGAIN: 'recovery/tryAgain',
  RECOVERY_AUTO_REPAIR: 'recovery/autoRepair',

  // Tray
  TRAY_DATA_REQUEST: 'tray/dataRequest',
  TRAY_DATA_RESPONSE: 'tray/dataResponse',
  TRAY_UPDATE: 'tray/update',
  TRAY_ACTION: 'tray/action',
  TRAY_TOGGLE: 'tray/toggle',
  TRAY_READY: 'tray/ready',
};
