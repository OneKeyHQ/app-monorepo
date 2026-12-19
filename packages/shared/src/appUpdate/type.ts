import type {
  IFeaturedChangelog,
  IFeaturedChangelogsByVersion,
} from './featuredChangelog';
import type { ETranslations } from '../locale';
import type { IUpdateDownloadedEvent } from '../modules3rdParty/auto-update';
import type { IUpdateErrorDTO } from '../modules3rdParty/auto-update/error';

// Wire values match EDesktopUpdateArch in server-service-utility/src/entity/app-update/app-version.type.ts.
export enum EDesktopUpdateArch {
  X64 = 'x64',
  Arm64 = 'arm64',
  Universal = 'universal',
}

export function parseDesktopUpdateArch(
  value: unknown,
): EDesktopUpdateArch | undefined {
  return Object.values(EDesktopUpdateArch).find((arch) => arch === value);
}

export function matchesLinuxAppImageArch(fileName: string, arch: unknown) {
  return (
    (arch === EDesktopUpdateArch.X64 &&
      fileName.endsWith('-x86_64.AppImage')) ||
    (arch === EDesktopUpdateArch.Arm64 && fileName.endsWith('-arm64.AppImage'))
  );
}

const ALLOWED_DESKTOP_UPDATE_HOST_SUFFIXES = [
  '.onekey-asset.com',
  '.onekey.so',
  '.onekeycn.com',
  '.onekeytest.com',
] as const;

export function isAllowedDesktopUpdateUrl(url: URL): boolean {
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username ||
    url.password
  ) {
    return false;
  }
  const hostname = url.hostname.toLowerCase();
  return ALLOWED_DESKTOP_UPDATE_HOST_SUFFIXES.some(
    (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length,
  );
}

export enum EUpdateStrategy {
  // Download and install silently in the background; only show UI when ready to install.
  silent = 0,
  // Block the user until update is applied. Shows a full-screen modal that cannot be dismissed.
  force = 1,
  // Show update notification to the user; download and install only after user confirms.
  manual = 2,
  // Fully transparent to the user — download, verify, and install without any UI.
  seamless = 3,
}

export enum EUpdateFileType {
  appShell = 1,
  jsBundle = 2,
}

export type IUpdateDecision =
  | 'none'
  | 'appShellUpdate'
  | 'jsBundleUpgrade'
  | 'jsBundleRollback'
  | 'jsBundleRollbackToBuiltin'
  | 'staleRemote'
  | 'invalidLocal'
  | 'invalidRemote';

export enum EPendingInstallTaskType {
  jsBundleSwitch = 'jsbundle-switch',
  appInstall = 'app-install',
}

export enum EPendingInstallTaskAction {
  switchBundle = 'switch-bundle',
  installApp = 'install-app',
}

export enum EPendingInstallTaskStatus {
  pending = 'pending',
  running = 'running',
  appliedWaitingVerify = 'applied_waiting_verify',
  failed = 'failed',
}

export interface IJsBundleSwitchTaskPayload {
  appVersion: string;
  bundleVersion: string;
  signature: string;
}

export interface IAppUpdateInstallTaskPayload {
  latestVersion: string;
  updateStrategy: EUpdateStrategy;
  channel: 'store' | 'direct';
  storeUrl?: string;
  downloadUrl?: string;
  fileSize?: number;
  sha256?: string;
  signature?: string;
}

export interface IPendingInstallTaskBase {
  taskId: string;
  revision: number;
  action: EPendingInstallTaskAction;
  type: EPendingInstallTaskType;
  targetAppVersion: string;
  targetBundleVersion: string;
  /** Native app version (e.g. CFBundleShortVersionString / versionName) at the time the task was scheduled */
  scheduledEnvAppVersion: string;
  scheduledEnvBundleVersion: string;
  /** Native build number (e.g. CFBundleVersion / versionCode) at the time the task was scheduled */
  scheduledEnvBuildNumber?: string;
  createdAt: number;
  expiresAt: number;
  retryCount: number;
  status: EPendingInstallTaskStatus;
  runningStartedAt?: number;
  /** Native process that already consumed this task's manual startup attempt. */
  startupProcessStartAt?: number;
  nextRetryAt?: number;
  lastError?: string;
}

export type IPendingInstallTask =
  | (IPendingInstallTaskBase & {
      action: EPendingInstallTaskAction.switchBundle;
      type: EPendingInstallTaskType.jsBundleSwitch;
      payload: IJsBundleSwitchTaskPayload;
    })
  | (IPendingInstallTaskBase & {
      action: EPendingInstallTaskAction.installApp;
      type: EPendingInstallTaskType.appInstall;
      payload: IAppUpdateInstallTaskPayload;
    });

export interface IResolvedUpdateDecision {
  decision: IUpdateDecision;
  // true when decision input payload was semantically valid
  isValid: boolean;
  reason: string;
}

export interface IIgnoredUpdateTargetInfo {
  reason: string;
  createdAt: number;
  expiresAt: number;
}

export interface IFullFlowRetryInfo {
  count: number;
  updatedAt: number;
}

export interface IBasicAppUpdateInfo {
  /* app store url */
  storeUrl?: string;
  /* app download url */
  downloadUrl?: string;
  /* change log text */
  changeLog?: string;

  /**
   *  update strategy
   * @enum EUpdateStrategy
   * 0: silent
   * 1: force
   * 2: manual
   * @default 2
   */
  updateStrategy: EUpdateStrategy;
  summary?: string;
  jsBundleVersion?: string;
  fileSize?: number;
  sha256?: string;
  sha512?: string;
  jsBundle?: {
    downloadUrl?: string;
    fileSize?: number;
    sha256?: string;
    signature?: string;
  };
}

export interface IResponseAppUpdateInfo extends IBasicAppUpdateInfo {
  version?: string;
  // Number of hot-update (jsBundle) records for this version in the server DB.
  // When 0, the server has no bundle configured — client should rollback to
  // builtin if it has an active custom bundle.
  // When > 0 and jsBundleVersion is absent, the client is already up to date.
  jsBundleCount?: number;
  featuredChangelog?: IFeaturedChangelog;
}

export interface IAppUpdateInfo extends IBasicAppUpdateInfo {
  // the previous app version before update
  previousAppVersion?: string;
  // the latest version of remote server
  latestVersion?: string;
  // the last time the app update info was fetched
  updateAt: number;
  // App from app Store
  //  notify -> done
  // App from outside channels
  //  1. notify -> downloading -> ready -> done
  //  2. notify -> failed
  status: EAppUpdateStatus;
  errorText?: ETranslations;
  updateError?: IUpdateErrorDTO;
  downloadedEvent?: IUpdateDownloadedEvent;
  summary?: string;
  // the last time the update dialog was shown (for rate limiting)
  lastUpdateDialogShownAt?: number;
  // the last time the stale-artifacts cleanup sweep ran (epoch ms); used to
  // rate-limit pruneStaleArtifacts to at most once per 24h across launches
  lastPruneStaleArtifactsAt?: number;
  // true when the pending update target is a rollback (target bundle < current bundle)
  isRollbackTarget?: boolean;
  freezeUntil?: number;
  ignoredTargets?: Record<string, IIgnoredUpdateTargetInfo>;
  fullFlowRetryByTarget?: Record<string, IFullFlowRetryInfo>;
  lastRequestSeq?: number;
  /**
   * @deprecated Single slot written by builds before `featuredChangelogs`.
   * Only read as a fallback for the first launch after upgrading from such a
   * build; every new write sets it to `null`.
   */
  featuredChangelog?: IFeaturedChangelog | null;
  // Featured Changelog cards keyed by the exact version they describe, so the
  // installed version and a pending update target never overwrite each other.
  // Removal is written as `null`, never `undefined`: on native the UI runtime
  // folds a cold-start snapshot into this atom's initialValue and lodash-merges
  // every write with it, which skips `undefined` and would restore stale cards.
  featuredChangelogs?: IFeaturedChangelogsByVersion | null;
  // In-flight attemptId for the current update cycle. Persisted (rather than
  // module-memory only) so the post-install / post-relaunch
  // `firstLaunchAfterUpdated` success event can re-emit the same id as the
  // original `softwareUpdateStarted` event, keeping per-attempt funnels
  // correlated across the install boundary. Cleared by reset().
  currentUpdateAttemptId?: string;
  blockedDownloadUrl?: string;
  readyAt?: number;
  installSource?: 'capsule' | 'legacy' | 'quit' | 'startup';
  downloadRetryExhausted?: boolean;
}

export enum EAppUpdateStatus {
  notify = 'notify',
  downloadPackage = 'downloadPackage',
  downloadPackageFailed = 'downloadPackageFailed',
  downloadASC = 'downloadASC',
  downloadASCFailed = 'downloadASCFailed',
  verifyASC = 'verifyASC',
  verifyASCFailed = 'verifyASCFailed',
  verifyPackage = 'verifyPackage',
  verifyPackageFailed = 'verifyPackageFailed',
  ready = 'ready',
  failed = 'failed',
  done = 'done',
  manualInstall = 'manualInstall',
  updateIncomplete = 'updateIncomplete',
}
