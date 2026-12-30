/**
 * @jest-environment jsdom
 */
/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, import/first, vars-on-top, no-var */
// cspell:ignore OCDS
// UpdateReminder hooks tests
//
// Tests the update flow orchestration logic in hooks.tsx:
//   - Utility functions (isShowToastError, isAutoUpdateStrategy, etc.)
//   - useDownloadPackage: download → downloadASC → verifyASC → verifyPackage → readyToInstall
//   - useAppUpdateInfo: useEffect startup logic, onUpdateAction routing
//
// yarn jest packages/kit/src/components/UpdateReminder/hooks.test.ts

// ---------------------------------------------------------------------------
// Jest hoists jest.mock() above imports. Variables referenced inside factory
// functions must already exist at hoist time. We use globalThis to bridge.
// ---------------------------------------------------------------------------

// All mock objects are created INSIDE jest.mock factories (which jest hoists)
// and exposed via globalThis so test code can reference them.

const mockOpenFeatured = jest.fn();
jest.mock('../../views/AppUpdate/dialogs/showFeaturedChangelogDialog', () => ({
  showFeaturedChangelogDialog: () => mockOpenFeatured(),
}));

jest.mock('../../background/instance/backgroundApiProxy', () => {
  const svc = {
    claimUiInstall: jest.fn(async () => 'ui'),
    confirmUiInstall: jest.fn(async () => Date.now() + 120_000),
    releaseUiInstall: jest.fn(async () => undefined),
    wasCompletionShown: jest.fn(async (legacy: boolean) => legacy),
    claimCompletion: jest.fn(async () => ({
      result: 'Claimed',
      id: 'test',
      expires: Date.now() + 30_000,
    })),
    recordCompletion: jest.fn(
      async (_intent: string, _id: string, presented: boolean) => {
        if (!presented) return 'Deferred';
        await require('@onekeyhq/shared/src/appUpdate').markWhatsNewShown(
          !!(await svc.getUpdateInfo())?.jsBundleVersion,
        );
        return 'Committed';
      },
    ),
    runUpdateStep:
      require('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions').createCommandHost(),
    reconcileForeground: (): Promise<any> =>
      require('@onekeyhq/kit-bg/src/services/appUpdateForeground').reconcileForeground(
        svc,
      ),
    getUpdateInfo: jest.fn(),
    isAppLocked: jest.fn(async () => false),
    reconcileAppShellPackage: jest.fn(),
    recoverMissingDiff: jest.fn(),
    clearReplacedDiff: jest.fn(),
    cancelInFlightUpdate: jest.fn(),
    invalidateCorruptedReadyPackage: jest.fn(),
    prepareUserUpdateRetry: jest.fn(),
    verifyDesktopAppShellBeforeDownload: jest.fn(),
    getDownloadEvent: jest.fn(),
    downloadPackage: jest.fn(),
    downloadPackageFailed: jest.fn(),
    downloadASC: jest.fn(),
    downloadASCFailed: jest.fn(),
    verifyASC: jest.fn(),
    verifyASCFailed: jest.fn(),
    verifyPackage: jest.fn(),
    verifyPackageFailed: jest.fn(),
    readyToInstall: jest.fn(),
    canRestartForUpdate: jest.fn().mockResolvedValue(true),
    getEnableAutoDownloadAppUpdate: jest.fn().mockResolvedValue(true),
    canDownloadCurrentTarget: jest.fn().mockResolvedValue(true),
    recordInstallSource: jest.fn().mockResolvedValue(undefined),
    restoreInstallSource: jest.fn().mockResolvedValue(undefined),
    installLocationFailed: jest.fn().mockResolvedValue(undefined),
    updateDownloadedEvent: jest.fn(),
    fetchAppUpdateInfo: jest.fn(),
    fetchAppUpdateInfoByManual: jest.fn(
      (): Promise<any> => svc.fetchAppUpdateInfo(true),
    ),
    refreshUpdateStatus: jest.fn(),
    refreshCurrentFeaturedChangelog: jest.fn().mockResolvedValue(undefined),
    processPendingInstallTask: jest.fn(),
    fetchChangeLog: jest.fn(),
    reset: jest.fn(),
    resetToInComplete: jest.fn(),
    resetToManualInstall: jest.fn(),
    shouldResumeStalledDownload: jest.fn(),
    updateLastDialogShownAt: jest.fn(),
    pruneStaleArtifacts: jest.fn().mockResolvedValue(undefined),
    // OCDS §5.11 attempt-budget hooks wired into downloadPackage.
    getDownloadAttemptBudget: jest.fn().mockResolvedValue({ givenUp: false }),
    recordDownloadAttempt: jest.fn().mockResolvedValue({ givenUp: false }),
    resetDownloadAttemptBudget: jest.fn().mockResolvedValue(undefined),
    refreshDownloadUrlForRetry: jest
      .fn()
      .mockResolvedValue({ refreshed: false }),
  };
  const dev = {
    getSkipBundleGPGVerification: jest.fn(),
  };
  // OK-58962: the post-update gate asks ServiceDApp whether an approval is in
  // flight before it will run the first-launch block on an extension surface.
  const dapp = {
    hasPendingDappRequest: jest.fn(),
  };
  (globalThis as any).__mockSvc = svc;
  (globalThis as any).__mockDevSvc = dev;
  (globalThis as any).__mockDappSvc = dapp;
  return {
    __esModule: true,
    default: {
      serviceAppUpdate: svc,
      serviceApp: { isAppLocked: svc.isAppLocked },
      serviceDevSetting: dev,
      serviceSetting: {
        getEnableAutoDownloadAppUpdate: svc.getEnableAutoDownloadAppUpdate,
      },
      serviceDApp: dapp,
    },
  };
});

jest.mock('@onekeyhq/shared/src/modules3rdParty/auto-update', () => {
  const au = {
    downloadPackage: jest.fn(),
    downloadASC: jest.fn(),
    verifyASC: jest.fn(),
    verifyPackage: jest.fn(),
    installPackage: jest.fn(),
    manualInstallPackage: jest.fn(),
    clearPackage: jest.fn(),
  };
  const bu = {
    downloadBundle: jest.fn(),
    downloadBundleASC: jest.fn(),
    verifyBundleASC: jest.fn(),
    verifyBundle: jest.fn(),
    installBundle: jest.fn(),
    clearBundle: jest.fn(),
    clearDownload: jest.fn(),
    resetToBuiltInBundle: jest.fn(),
    restart: jest.fn(),
    isSkipGpgVerificationAllowed: jest.fn().mockResolvedValue(false),
  };
  (globalThis as any).__mockAppUpd = au;
  (globalThis as any).__mockBundleUpd = bu;
  return { AppUpdate: au, BundleUpdate: bu };
});

jest.mock('@onekeyfe/react-native-bundle-update', () => ({
  ReactNativeBundleUpdate: { installBundle: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/appRestart', () => ({
  appRestart: jest.fn(),
}));

jest.mock('../../hooks/useAppNavigation', () => {
  const n = {
    pushModal: jest.fn(),
    pushFullModal: jest.fn(),
    popStack: jest.fn(),
  };
  (globalThis as any).__mockNav = n;
  return { __esModule: true, default: () => n };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const atomHolder = {
    value: { status: 'done', updateStrategy: 2, latestVersion: '1.0.0' },
  };
  const lockHolder = { value: false };
  (globalThis as any).__mockAtomHolder = atomHolder;
  (globalThis as any).__mockLockHolder = lockHolder;
  return {
    useAppUpdatePersistAtom: () => [atomHolder.value],
    useAppIsLockedAtom: () => [lockHolder.value],
  };
});

// requireFreshHooks() reloads the module under test via jest.isolateModules,
// which re-requires every UNMOCKED module — so a plain import here would hand
// the test a different object than the one the hook reads. Mock it so the
// identity is stable across isolation, as with the other shared singletons.
jest.mock('@onekeyhq/shared/src/utils/sidePanelUtils', () => ({
  sidePanelState: { isOpen: false },
  sidePanelUiState: { hasReceivedPushedModal: false },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  // Created inline — cannot reference __mocks here because jest hoists this
  // factory above the __mocks assignment.
  const env = {
    version: '1.0.0',
    bundleVersion: '1',
    isNative: false,
    isNativeAndroid: false,
    isDesktop: false,
    isDesktopMac: false,
    isExtension: false,
    // OK-58962: the two extension surfaces the post-update gate branches on.
    // Declared here (not just left undefined) so a test can flip them and
    // actually exercise the branch instead of silently short-circuiting.
    isExtensionUiStandaloneWindow: false,
    isExtensionUiSidePanel: false,
    isE2E: false,
    buildNumber: 1,
  };
  (globalThis as any).__mockPlatformEnv = env;
  return { __esModule: true, default: env };
});

jest.mock('@onekeyhq/components', () => {
  const ds = jest.fn();
  const te = jest.fn();
  (globalThis as any).__mockDialogShow = ds;
  (globalThis as any).__mockToastError = te;
  // The root jest.config.js moduleNameMapper rewrites `@onekeyhq/components`
  // AND every deeper subpath under it (including
  // `@onekeyhq/components/src/hooks/useNetInfo`) to the same
  // __mocks__/componentsMock.ts. As a result jest.mock attaches to the
  // resolved file, so both `import { Toast } from '@onekeyhq/components'`
  // AND `import { globalNetInfo } from '@onekeyhq/components/src/hooks/useNetInfo'`
  // pull from this single returned object — we must expose ALL named exports
  // here, or one import path will silently overwrite the other.
  const netInfoListeners: Array<
    (s: { isInternetReachable: boolean | null }) => void
  > = [];
  const globalNetInfo = {
    currentState: () => ({ isInternetReachable: null as boolean | null }),
    addEventListener: (
      l: (s: { isInternetReachable: boolean | null }) => void,
    ) => {
      netInfoListeners.push(l);
      return () => {
        const idx = netInfoListeners.indexOf(l);
        if (idx >= 0) netInfoListeners.splice(idx, 1);
      };
    },
    __emit: (state: { isInternetReachable: boolean | null }) => {
      [...netInfoListeners].forEach((l) => l(state));
    },
    __reset: () => netInfoListeners.splice(0, netInfoListeners.length),
  };
  (globalThis as any).__mockGlobalNetInfo = globalNetInfo;
  const guideBlockers = new Set<symbol>();
  (globalThis as any).__mockGuideBlockers = guideBlockers;
  return {
    Page: Object.assign(({ children }: any) => children, {
      Header: () => null,
      Body: () => null,
      Footer: jest.fn(() => null),
    }),
    Dialog: { show: ds, confirm: ds },
    Toast: { error: te, loading: () => ({ close: jest.fn() }) },
    LottieView: () => null,
    YStack: ({ children }: any) => children,
    useInTabDialog: () => ({ show: ds }),
    globalNetInfo,
    acquireDeferredGuideBlocker: () => {
      const blocker = Symbol('update-ui');
      guideBlockers.add(blocker);
      return () => {
        guideBlockers.delete(blocker);
      };
    },
  };
});

jest.mock(
  '@onekeyhq/kit/assets/animations/update-notification-dark.json',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/assets/animations/update-notification-light.json',
  () => ({}),
);

jest.mock('../../hooks/useRunAfterTokensDone', () => {
  const run = jest.fn(({ onRun }: { onRun: (trigger: string) => void }) => {
    onRun('test');
    return () => {};
  });
  (globalThis as any).__mockRunAfterTokensDone = run;
  return { runAfterTokensDone: run };
});

jest.mock('../../utils/passwordUtils', () => {
  const fn = jest.fn(() => Promise.resolve());
  (globalThis as any).__mockWhenAppUnlocked = fn;
  return { whenAppUnlocked: fn };
});

// Keep one event-bus singleton across jest.isolateModules() so events emitted
// by a test reach the foreground listener registered by the isolated module.
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () =>
  jest.requireActual('@onekeyhq/shared/src/eventBus/appEventBus'),
);

jest.mock('@onekeyhq/shared/src/request/Interceptor', () => ({
  getRequestHeaders: jest.fn().mockResolvedValue({}),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => {
  const fn = jest.fn();
  (globalThis as any).__mockOpenUrlExternal = fn;
  return { openUrlExternal: fn, openStoreUrl: fn };
});

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: {
    wait: () => Promise.resolve(),
    getTimeDurationMs: ({ seconds, minute, hour, day }: any = {}) => {
      if (day) return day * 86_400_000;
      if (hour) return hour * 3_600_000;
      if (minute) return minute * 60_000;
      if (seconds) return seconds * 1000;
      return 0;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    update: { app: { log: jest.fn() } },
    app: {
      appUpdate: {
        log: jest.fn(),
        softwareUpdateStarted: jest.fn(),
        softwareUpdateResult: jest.fn(),
        startCheckForUpdates: jest.fn(),
        startDownload: jest.fn(),
        endDownload: jest.fn(),
        startDownloadASC: jest.fn(),
        endDownloadASC: jest.fn(),
        startVerifyASC: jest.fn(),
        endVerifyASC: jest.fn(),
        startVerifyPackage: jest.fn(),
        endVerifyPackage: jest.fn(),
        startInstallPackage: jest.fn(),
        endInstallPackage: jest.fn(),
        startManualInstallPackage: jest.fn(),
        endManualInstallPackage: jest.fn(),
        restartRNApp: jest.fn(),
        isNeedSyncAppUpdateInfo: jest.fn(),
        fetchConfig: jest.fn(),
        startCheckForUpdatesOnly: jest.fn(),
        endCheckForUpdates: jest.fn(),
      },
      error: { log: jest.fn() },
      component: {
        closedInUpdateDialog: jest.fn(),
        confirmedInUpdateDialog: jest.fn(),
      },
    },
  },
}));

jest.mock('../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
  appIsLocked: { get: jest.fn(async () => false) },
}));
jest.mock('./openDesktopUpdateDetails.desktop', () =>
  jest.requireMock('./openDesktopUpdateDetails'),
);
jest.mock('./updateDetailsHost', () => ({
  hasBlockingUpdateOverlay: () => false,
}));
jest.mock('./openDesktopUpdateDetails', () => {
  const fn = jest.fn().mockResolvedValue(true);
  (globalThis as any).__mockOpenDesktopUpdateDetails = fn;
  return {
    openDesktopUpdateDetails: fn,
    closeDesktopUpdateDetails: jest.fn().mockResolvedValue(undefined),
    isDesktopUpdateDetailsOpen: jest.fn().mockReturnValue(false),
  };
});

jest.mock('@onekeyhq/shared/src/routes', () => ({
  EAppUpdateRoutes: {
    WhatsNew: 'WhatsNew',
    UpdatePreview: 'UpdatePreview',
    DownloadVerify: 'DownloadVerify',
    ManualInstall: 'ManualInstall',
  },
  EModalRoutes: {
    AppUpdateModal: 'AppUpdateModal',
  },
}));

jest.mock('@onekeyhq/shared/src/errors', () => {
  class OneKeyError extends Error {
    data?: Record<string, unknown>;

    code = 0;

    constructor(
      params?: string | { message?: string; data?: Record<string, unknown> },
    ) {
      super(typeof params === 'string' ? params : params?.message);
      if (typeof params === 'object') this.data = params.data;
    }
  }
  return {
    OneKeyError,
    OneKeyLocalError: OneKeyError,
  };
});

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

// ---------------------------------------------------------------------------
// Import module under test AFTER all mocks
// ---------------------------------------------------------------------------

import * as React from 'react';

import { act, render, renderHook } from '@testing-library/react';

import { Page } from '@onekeyhq/components';
import ManualInstall from '@onekeyhq/kit/src/views/AppUpdate/pages/ManualInstall';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  clearWhatsNewShown,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
  createCommandHost,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EUpdateErrorCode,
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
// Resolves to the jest.mock above. Imported directly rather than bridged via
// globalThis so the alias exists even if production code stops importing it —
// otherwise removing that import turns every test in the file into a confusing
// "cannot set property of undefined" instead of a clean failure.
import { sidePanelUiState } from '@onekeyhq/shared/src/utils/sidePanelUtils';

import { openUpdateStore } from './updateDialogs';
import {
  getInFlightDownloadPackage,
  retainDownloadMutexUntil,
  scheduleAfterPendingNativeOperation,
  withDownloadMutex,
} from './updateMutex';
import { DownloadGaveUpError } from './updateRetry';
import { capsuleRouteFacts, shouldShowToolboxDot } from './updateStrategy';
import {
  canShowDesktopPackageDetails,
  computeDownloadRetryDelayMs,
  getUpdateReminderActionLabelId,
  isAppUpdateStarted,
  isAutoUpdateStrategy,
  isForceUpdateStrategy,
  isShowAppUpdateUIWhenUpdating,
  isToolboxUpdateIndicatorRedundant,
  runDownloadWithRetry,
  useDownloadPackage,
} from './useAppUpdate';
import {
  resetDiffFallbackTargetsForTest,
  resetInstallPackageLockForTest,
} from './useDownloadPackage';
// DownloadGaveUpError + the budget-hook option type are not re-exported via
// useAppUpdate (they are part of the retry-internal contract), so import them
// directly from the module under test.
// eslint-disable-next-line import/order

// Keep a reference to the shared React so isolated modules can reuse it
(globalThis as any).__sharedReact = React;

// ---------------------------------------------------------------------------
// Convenience aliases — read from globalThis where mock factories stored them
// ---------------------------------------------------------------------------

const g = globalThis as any;
const svc = g.__mockSvc;
const devSvc = g.__mockDevSvc;
const dappSvc = g.__mockDappSvc;
const nav = g.__mockNav;
const appUpd = g.__mockAppUpd;
const bundleUpd = g.__mockBundleUpd;
const mockDialogShow = g.__mockDialogShow;
const mockToastError = g.__mockToastError;
const mockOpenUrlExternal = g.__mockOpenUrlExternal;
const mockPlatformEnv = g.__mockPlatformEnv;
const mockAtomHolder = g.__mockAtomHolder;
const mockWhenAppUnlocked = g.__mockWhenAppUnlocked;
const mockGuideBlockers = g.__mockGuideBlockers as Set<symbol>;
const mockRunAfterTokensDone = g.__mockRunAfterTokensDone as jest.Mock<
  () => void,
  [{ onRun: (trigger: string) => void }]
>;

const mockOpenDesktopUpdateDetails =
  g.__mockOpenDesktopUpdateDetails as jest.Mock;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const shellReceipt = {
  latestVersion: '2.0.0',
  downloadUrl: 'https://cdn.onekey.so/app.exe',
};
const bundleReceipt = {
  latestVersion: '1.0.0',
  bundleVersion: '5',
  downloadUrl: 'https://cdn.onekey.so/5.zip',
  sha256: 'a'.repeat(64),
};
function setAtom(partial: Record<string, any>) {
  mockAtomHolder.value = {
    status: EAppUpdateStatus.done,
    updateStrategy: EUpdateStrategy.manual,
    latestVersion: '1.0.0',
    ...partial,
  };
}

function resetAllMocks() {
  jest.clearAllMocks();
  resetInstallPackageLockForTest();
  resetDiffFallbackTargetsForTest();
  mockGuideBlockers.clear();
  mockRunAfterTokensDone.mockImplementation(({ onRun }) => {
    onRun('test');
    return () => {};
  });
  setAtom({});

  // OK-58962: these are module-level and leak across tests if not reset —
  // a stale `true` here would silently defer every later first-launch test.
  mockPlatformEnv.isExtension = false;
  mockPlatformEnv.isExtensionUiStandaloneWindow = false;
  mockPlatformEnv.isExtensionUiSidePanel = false;
  sidePanelUiState.hasReceivedPushedModal = false;
  dappSvc.hasPendingDappRequest.mockResolvedValue(false);
  mockPlatformEnv.isDesktopStore = false;
  mockPlatformEnv.isDesktop = false;
  mockPlatformEnv.isDesktopMac = false;
  mockPlatformEnv.isNative = false;

  // Default resolved values. getUpdateInfo uses mockImplementation so it
  // always returns the CURRENT mockAtomHolder.value — tests that reassign
  // the holder via setAtom() after resetAllMocks() don't have to repeat
  // the mock setup. (mockResolvedValue would capture the reference at
  // call time and would not see post-setAtom reassignments.)
  svc.isAppLocked.mockResolvedValue(false);
  svc.wasCompletionShown.mockImplementation(async (legacy: boolean) => legacy);
  svc.getUpdateInfo.mockImplementation(() =>
    Promise.resolve(mockAtomHolder.value),
  );
  svc.reconcileAppShellPackage.mockImplementation(() => svc.getUpdateInfo());
  svc.invalidateCorruptedReadyPackage.mockImplementation(() =>
    svc.getUpdateInfo(),
  );
  svc.clearReplacedDiff.mockResolvedValue(true);
  svc.recoverMissingDiff.mockResolvedValue({ status: EAppUpdateStatus.notify });
  svc.prepareUserUpdateRetry.mockImplementation(() => svc.getUpdateInfo());
  svc.verifyDesktopAppShellBeforeDownload.mockResolvedValue({ allowed: true });
  svc.getDownloadEvent.mockResolvedValue(null);
  svc.downloadPackage.mockResolvedValue(true);
  svc.downloadPackageFailed.mockResolvedValue(true);
  svc.downloadASC.mockResolvedValue(true);
  svc.downloadASCFailed.mockResolvedValue(true);
  svc.verifyASC.mockResolvedValue(true);
  svc.verifyASCFailed.mockResolvedValue(true);
  svc.verifyPackage.mockResolvedValue(true);
  svc.verifyPackageFailed.mockResolvedValue(true);
  svc.readyToInstall.mockResolvedValue('Published');
  svc.processPendingInstallTask.mockResolvedValue(true);
  svc.updateDownloadedEvent.mockResolvedValue(true);
  // OCDS §5.11 attempt-budget hooks default to a fresh budget so download
  // tests proceed; give-up cases override per test.
  svc.getDownloadAttemptBudget.mockResolvedValue({ givenUp: false });
  svc.recordDownloadAttempt.mockResolvedValue({ givenUp: false });
  svc.resetDownloadAttemptBudget.mockResolvedValue(undefined);
  svc.refreshDownloadUrlForRetry.mockResolvedValue({ refreshed: false });
  svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
  svc.refreshUpdateStatus.mockResolvedValue(undefined);
  svc.reset.mockResolvedValue(undefined);
  svc.resetToInComplete.mockResolvedValue(undefined);
  svc.resetToManualInstall.mockResolvedValue(undefined);
  svc.fetchChangeLog.mockResolvedValue(undefined);
  svc.updateLastDialogShownAt.mockResolvedValue(undefined);
  mockWhenAppUnlocked.mockResolvedValue(undefined);

  mockOpenDesktopUpdateDetails.mockResolvedValue(true);
  // Defaults match the safe baseline: native disallows skip, dev setting off.
  bundleUpd.isSkipGpgVerificationAllowed.mockResolvedValue(false);
  devSvc.getSkipBundleGPGVerification.mockResolvedValue(false);
  appUpd.installPackage.mockResolvedValue(true);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.useFakeTimers();
  resetAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

// =========================================================================
// A. Utility functions
// =========================================================================
describe('Utility functions', () => {
  test('isAutoUpdateStrategy returns true for silent and seamless', () => {
    expect(isAutoUpdateStrategy(EUpdateStrategy.silent)).toBe(true);
    expect(isAutoUpdateStrategy(EUpdateStrategy.seamless)).toBe(true);
    expect(isAutoUpdateStrategy(EUpdateStrategy.manual)).toBe(false);
    expect(isAutoUpdateStrategy(EUpdateStrategy.force)).toBe(false);
  });

  test('isForceUpdateStrategy returns true only for force', () => {
    expect(isForceUpdateStrategy(EUpdateStrategy.force)).toBe(true);
    expect(isForceUpdateStrategy(EUpdateStrategy.manual)).toBe(false);
    expect(isForceUpdateStrategy(EUpdateStrategy.silent)).toBe(false);
    expect(isForceUpdateStrategy(EUpdateStrategy.seamless)).toBe(false);
  });

  describe('isShowAppUpdateUIWhenUpdating', () => {
    test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
      'manual install is actionable after automatic delivery (%s)',
      (updateStrategy) => {
        expect(
          isShowAppUpdateUIWhenUpdating({
            updateStrategy,
            updateStatus: EAppUpdateStatus.manualInstall,
          }),
        ).toBe(true);
      },
    );

    test('seamless ready stays hidden', () => {
      expect(
        isShowAppUpdateUIWhenUpdating({
          updateStrategy: EUpdateStrategy.seamless,
          updateStatus: EAppUpdateStatus.ready,
        }),
      ).toBe(false);
    });

    test('manual and force strategy always return true', () => {
      for (const strategy of [EUpdateStrategy.manual, EUpdateStrategy.force]) {
        expect(
          isShowAppUpdateUIWhenUpdating({
            updateStrategy: strategy,
            updateStatus: EAppUpdateStatus.downloadPackage,
          }),
        ).toBe(true);
      }
    });

    test('silent retries stay hidden until a package is ready', () => {
      expect(
        isShowAppUpdateUIWhenUpdating({
          updateStrategy: EUpdateStrategy.silent,
          updateStatus: EAppUpdateStatus.ready,
        }),
      ).toBe(true);
      for (const hiddenStatus of [
        EAppUpdateStatus.notify,
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.downloadPackageFailed,
        EAppUpdateStatus.downloadASC,
        EAppUpdateStatus.downloadASCFailed,
        EAppUpdateStatus.verifyASC,
        EAppUpdateStatus.verifyASCFailed,
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.verifyPackageFailed,
        EAppUpdateStatus.updateIncomplete,
        EAppUpdateStatus.failed,
      ]) {
        expect(
          isShowAppUpdateUIWhenUpdating({
            updateStrategy: EUpdateStrategy.silent,
            updateStatus: hiddenStatus,
          }),
        ).toBe(false);
      }
    });
  });
});

// =========================================================================
// A.z updater retry uses only fixed business codes
// =========================================================================
describe('runDownloadWithRetry', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const flush = async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
      await jest.runOnlyPendingTimersAsync();
    }
  };

  const updateFailure = (code: EUpdateErrorCode, httpStatus?: number) =>
    createUpdateError({ code, step: 'download', httpStatus });

  test('returns immediately on success', async () => {
    const op = jest.fn().mockResolvedValue('ok');
    await expect(runDownloadWithRetry(op, 'test')).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(1);
  });

  test.each([EUpdateErrorCode.networkError, EUpdateErrorCode.timeout])(
    'retries %s and succeeds',
    async (code) => {
      const op = jest
        .fn()
        .mockRejectedValueOnce(updateFailure(code))
        .mockResolvedValue('ok');
      const result = runDownloadWithRetry(op, 'test');
      await flush();
      await expect(result).resolves.toBe('ok');
      expect(op).toHaveBeenCalledTimes(2);
    },
  );

  test.each([408, 416, 429, 500, 502, 503, 599])(
    'retries HTTP %i',
    async (httpStatus) => {
      const op = jest
        .fn()
        .mockRejectedValueOnce(
          updateFailure(EUpdateErrorCode.httpError, httpStatus),
        )
        .mockResolvedValue('ok');
      const result = runDownloadWithRetry(op, 'test');
      await flush();
      await expect(result).resolves.toBe('ok');
      expect(op).toHaveBeenCalledTimes(2);
    },
  );

  test.each([400, 404, 410, 451, 501, 505])(
    'does not retry HTTP %i',
    async (httpStatus) => {
      const op = jest
        .fn()
        .mockRejectedValue(
          updateFailure(EUpdateErrorCode.httpError, httpStatus),
        );
      const error = await runDownloadWithRetry(op, 'test').catch(
        (e: unknown) => e,
      );
      expect(getUpdateError(error, 'download')).toEqual({
        code: EUpdateErrorCode.httpError,
        step: 'download',
        httpStatus,
      });
      expect(op).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    EUpdateErrorCode.packageMissing,
    EUpdateErrorCode.storageError,
    EUpdateErrorCode.integrityFailed,
    EUpdateErrorCode.incompatible,
    EUpdateErrorCode.installFailed,
    EUpdateErrorCode.invalidArgument,
    EUpdateErrorCode.securityRejected,
    EUpdateErrorCode.unknown,
  ])('does not retry %s', async (code) => {
    const op = jest.fn().mockRejectedValue(updateFailure(code));
    await runDownloadWithRetry(op, 'test').catch(() => undefined);
    expect(op).toHaveBeenCalledTimes(1);
  });

  test('401/403 refreshes the URL once and immediately retries', async () => {
    const op = jest
      .fn()
      .mockRejectedValueOnce(updateFailure(EUpdateErrorCode.httpError, 403))
      .mockResolvedValue('ok');
    const refreshUrl = jest.fn().mockResolvedValue(true);
    await expect(
      runDownloadWithRetry(op, 'test', { refreshUrl }),
    ).resolves.toBe('ok');
    expect(refreshUrl).toHaveBeenCalledTimes(1);
    expect(op).toHaveBeenCalledTimes(2);
  });

  test('an expired URL preserves cleanup failure instead of reporting 403', async () => {
    const op = jest
      .fn()
      .mockRejectedValue(updateFailure(EUpdateErrorCode.httpError, 403));
    const error = await runDownloadWithRetry(op, 'test', {
      refreshUrl: async () => PolicyEvent.DiffWithdrawn,
      clearOldDownload: async () => {
        throw createUpdateError({
          code: EUpdateErrorCode.storageError,
          step: 'cleanup',
        });
      },
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({
      data: {
        updateError: { code: EUpdateErrorCode.storageError, step: 'cleanup' },
      },
    });
    expect(op).toHaveBeenCalledTimes(1);
  });

  test('a second expired URL stops the original request without another renewal', async () => {
    const operation = jest
      .fn()
      .mockRejectedValue(updateFailure(EUpdateErrorCode.httpError, 403));
    const refreshUrl = jest.fn().mockResolvedValue(true);
    const error = await runDownloadWithRetry(operation, 'expired', {
      refreshUrl,
    }).catch((e: unknown) => e);
    expect(getUpdateError(error, 'download')).toMatchObject({
      code: EUpdateErrorCode.httpError,
      httpStatus: 403,
    });
    expect(operation).toHaveBeenCalledTimes(2);
    expect(refreshUrl).toHaveBeenCalledTimes(1);
  });

  test('a failed URL refresh gives up with controlled HTTP cause', async () => {
    const op = jest
      .fn()
      .mockRejectedValue(updateFailure(EUpdateErrorCode.httpError, 401));
    const error = await runDownloadWithRetry(op, 'test', {
      refreshUrl: async () => false,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DownloadGaveUpError);
    expect((error as DownloadGaveUpError).reason).toBe('urlDead');
    expect(getUpdateError(error, 'download')).toEqual({
      code: EUpdateErrorCode.httpError,
      step: 'download',
      httpStatus: 401,
    });
    expect(op).toHaveBeenCalledTimes(1);
  });

  test('cancellation exits without retry, refresh, or fallback classification', async () => {
    const op = jest
      .fn()
      .mockRejectedValue(updateFailure(EUpdateErrorCode.cancelled));
    const refreshUrl = jest.fn();
    const error = await runDownloadWithRetry(op, 'test', {
      refreshUrl,
    }).catch((e: unknown) => e);
    expect(getUpdateError(error, 'download').code).toBe(
      EUpdateErrorCode.cancelled,
    );
    expect(op).toHaveBeenCalledTimes(1);
    expect(refreshUrl).not.toHaveBeenCalled();
  });

  test('an exhausted budget has safe UNKNOWN cause', async () => {
    const op = jest.fn();
    const error = await runDownloadWithRetry(op, 'test', {
      getBudget: async () => ({ givenUp: true, reason: 'deadline' }),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DownloadGaveUpError);
    expect(getUpdateError(error, 'download').code).toBe(
      EUpdateErrorCode.unknown,
    );
    expect(op).not.toHaveBeenCalled();
  });

  test('integrity failure stops the transport without consuming retries', async () => {
    const op = jest
      .fn()
      .mockRejectedValue(updateFailure(EUpdateErrorCode.integrityFailed));
    const error = await runDownloadWithRetry(op, 'test').catch(
      (e: unknown) => e,
    );
    expect(op).toHaveBeenCalledTimes(1);
    expect(error).not.toBeInstanceOf(DownloadGaveUpError);
    expect(getUpdateError(error, 'download').code).toBe(
      EUpdateErrorCode.integrityFailed,
    );
  });

  test('retry delay remains bounded', () => {
    expect(computeDownloadRetryDelayMs(0)).toBeGreaterThanOrEqual(1500);
    expect(computeDownloadRetryDelayMs(10)).toBeLessThanOrEqual(60_000);
  });
});

// =========================================================================
// B. useDownloadPackage
// =========================================================================
describe('useDownloadPackage', () => {
  // ----- B1. downloadPackage -----
  describe('downloadPackage', () => {
    test.each([false, true])(
      'manual transfer survives a concurrent recovery probe (failed=%s)',
      async (failed) => {
        svc.getUpdateInfo.mockResolvedValue({
          ...shellReceipt,
          status: EAppUpdateStatus.notify,
        });
        const claim = Promise.withResolvers<null>();
        svc.shouldResumeStalledDownload.mockReturnValueOnce(claim.promise);
        svc.downloadPackage.mockResolvedValueOnce(false);
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          const probe = result.current.resumeTransfer(undefined);
          const manual = result.current.downloadPackage({
            userInitiated: true,
          });
          if (failed) claim.reject(new Error('claim failed'));
          else claim.resolve(null);
          await Promise.all([probe, manual]);
        });
        expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
        expect(svc.downloadPackage).toHaveBeenCalledTimes(1);
      },
    );
    test('appShell happy path: download → chains to downloadASC', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '2.0.0',
      });
      appUpd.downloadPackage.mockResolvedValue({
        latestVersion: '2.0.0',
      });
      appUpd.downloadASC.mockResolvedValue(undefined);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(svc.downloadPackage).toHaveBeenCalled();
      expect(appUpd.downloadPackage).toHaveBeenCalled();
      expect(svc.updateDownloadedEvent).toHaveBeenCalled();
      // Chain continues to downloadASC
      expect(svc.downloadASC).toHaveBeenCalled();
    });

    test('persists refreshed downloadUrl in updateDownloadedEvent when 401/403 triggers refreshUrl', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip?token=stale',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip?token=fresh',
      });
      svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
        refreshed: true,
        downloadUrl: 'https://example.com/app.zip?token=fresh',
      });
      appUpd.downloadPackage
        .mockRejectedValueOnce(
          createUpdateError({
            code: EUpdateErrorCode.httpError,
            step: 'download',
            httpStatus: 403,
          }),
        )
        .mockResolvedValueOnce({
          latestVersion: '2.0.0',
        });
      appUpd.downloadASC.mockResolvedValue(undefined);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        const p = result.current.downloadPackage();
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await jest.runOnlyPendingTimersAsync();
        }
        await p;
      });

      expect(svc.updateDownloadedEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          downloadUrl: 'https://example.com/app.zip?token=fresh',
          latestVersion: '2.0.0',
        }),
        expect.any(String),
      );
    });

    test('OCDS §5.11: an exhausted service-instance budget gives up without re-downloading', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      // The current bg service instance has spent this target's budget.
      svc.getDownloadAttemptBudget.mockResolvedValue({
        givenUp: true,
        reason: 'maxAttempts',
      });

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });

      // The entry guard consults ServiceAppUpdate's budget for this target
      // (key = `${appVersion}:${bundleVersion ?? fileType}`).
      expect(svc.getDownloadAttemptBudget).toHaveBeenCalledWith({
        targetKey: expect.stringMatching(/^2\.0\.0:/),
      });
      // Terminal give-up for this service instance: the native download is not
      // invoked, and the failure surfaces as a DownloadGaveUpError.
      expect(appUpd.downloadPackage).not.toHaveBeenCalled();
      const failArg = (svc.downloadPackageFailed as jest.Mock).mock
        .calls[0]?.[0];
      expect(failArg).toEqual({
        code: EUpdateErrorCode.unknown,
        step: 'download',
      });
    });

    test.each([
      {
        code: EUpdateErrorCode.networkError,
        reason: 'maxAttempts',
      },
      { code: EUpdateErrorCode.timeout, reason: 'deadline' },
      {
        code: EUpdateErrorCode.httpError,
        httpStatus: 429,
        reason: 'maxAttempts',
      },
      { code: EUpdateErrorCode.integrityFailed, reason: 'maxAttempts' },
      { code: EUpdateErrorCode.unknown, reason: 'maxAttempts' },
      {
        code: EUpdateErrorCode.httpError,
        httpStatus: 404,
        reason: 'maxAttempts',
      },
    ] as const)(
      'entry budget reuses only the current failed-download cause: $code $httpStatus',
      async ({ reason, ...dto }) => {
        setAtom({
          status: EAppUpdateStatus.downloadPackageFailed,
          latestVersion: '2.0.0',
          downloadUrl: 'https://example.com/app.zip',
          updateError: { ...dto, step: 'download' },
        });
        svc.getDownloadAttemptBudget.mockResolvedValue({
          givenUp: true,
          reason,
        });

        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.downloadPackage();
        });

        expect(appUpd.downloadPackage).not.toHaveBeenCalled();
        expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
          {
            ...dto,
            step: 'download',
          },
          { terminal: true, attemptId: expect.any(String) },
        );
      },
    );

    test('a new retryable cause wins over an old persisted permanent error', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateError: {
          code: EUpdateErrorCode.integrityFailed,
          step: 'download',
        },
      });
      svc.recordDownloadAttempt
        .mockResolvedValueOnce({ givenUp: false })
        .mockResolvedValueOnce({ givenUp: true, reason: 'maxAttempts' });
      appUpd.downloadPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.networkError,
          step: 'download',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        const download = result.current.downloadPackage();
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await jest.runOnlyPendingTimersAsync();
        }
        await download;
      });

      expect(appUpd.downloadPackage).toHaveBeenCalledTimes(1);
      expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.networkError,
          step: 'download',
        },
        { terminal: true, attemptId: expect.any(String) },
      );
    });

    test('entry budget does not reuse an unrelated failure step', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateError: { code: EUpdateErrorCode.networkError, step: 'verifyASC' },
      });
      svc.getDownloadAttemptBudget.mockResolvedValue({
        givenUp: true,
        reason: 'maxAttempts',
      });

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.unknown,
          step: 'download',
        },
        { terminal: true, attemptId: expect.any(String) },
      );
    });

    test('rotates attemptId and persists it with the download so the post-relaunch success event can re-emit the same id', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '2.0.0',
      });
      appUpd.downloadPackage.mockResolvedValue({
        latestVersion: '2.0.0',
      });
      appUpd.downloadASC.mockResolvedValue(undefined);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });

      // The attemptId passed to softwareUpdateStarted must match what we
      // persisted via the service — otherwise the post-relaunch success
      // event would correlate to a different id.
      const startedCalls = (
        defaultLogger.app.appUpdate.softwareUpdateStarted as jest.Mock
      ).mock.calls;
      expect(startedCalls.length).toBeGreaterThan(0);
      const startedAttemptId = startedCalls[0][0]?.attemptId as
        | string
        | undefined;
      expect(typeof startedAttemptId).toBe('string');
      expect(startedAttemptId?.length).toBeGreaterThan(0);
      expect(svc.downloadPackage).toHaveBeenCalledWith(
        expect.any(Object),
        startedAttemptId,
        false,
      );
    });

    test('jsBundle path uses BundleUpdate instead of AppUpdate', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        jsBundle: {
          downloadUrl: 'https://example.com/bundle.zip',
          sha256: 'abc',
          signature: 'sig',
          fileSize: 1000,
        },
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.downloadBundle.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(bundleUpd.downloadBundle).toHaveBeenCalled();
      expect(appUpd.downloadPackage).not.toHaveBeenCalled();
    });

    test('download returns null → calls downloadPackageFailed and does not call updateDownloadedEvent', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      appUpd.downloadPackage.mockResolvedValue(null);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(svc.updateDownloadedEvent).not.toHaveBeenCalled();
      expect(svc.downloadPackageFailed).toHaveBeenCalled();
    });

    test('admits only the snapshot that supplied the receipt and stops on rejection', async () => {
      const onDownloadStarted = jest.fn();
      const snapshot = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: { latestVersion: '2.0.0' },
      };
      svc.getUpdateInfo.mockResolvedValue(snapshot);
      svc.downloadPackage.mockResolvedValueOnce(false);
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage({ onDownloadStarted });
      });
      expect(onDownloadStarted).not.toHaveBeenCalled();
      expect(svc.getUpdateInfo.mock.invocationCallOrder[0]).toBeLessThan(
        svc.downloadPackage.mock.invocationCallOrder[0],
      );
      expect(svc.getDownloadEvent).not.toHaveBeenCalled();
      expect(svc.downloadPackage).toHaveBeenCalledWith(
        snapshot,
        expect.any(String),
        false,
      );
      expect(appUpd.downloadPackage).not.toHaveBeenCalled();
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
    });

    test.each([true, false])(
      'publishes desktop verification-only progress after stage admission (accepted=%s)',
      async (accepted) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({
          ...shellReceipt,
          status: EAppUpdateStatus.verifyPackageFailed,
          downloadedEvent: shellReceipt,
          updateError: {
            code: EUpdateErrorCode.networkError,
            step: 'verifyPackage',
          },
        });
        svc.getDownloadEvent.mockResolvedValue(shellReceipt);
        svc.verifyPackage.mockResolvedValueOnce(accepted);
        const onDownloadStarted = jest.fn(async () => {});
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.downloadPackage({
            userInitiated: true,
            onDownloadStarted,
          });
        });
        expect(svc.downloadPackage).not.toHaveBeenCalled();
        expect(svc.verifyPackage).toHaveBeenCalledTimes(1);
        expect(onDownloadStarted).toHaveBeenCalledTimes(accepted ? 1 : 0);
        if (accepted) {
          expect(onDownloadStarted).toHaveBeenCalledWith(
            expect.objectContaining({
              status: EAppUpdateStatus.verifyPackage,
              latestVersion: shellReceipt.latestVersion,
            }),
          );
          expect(svc.verifyPackage.mock.invocationCallOrder[0]).toBeLessThan(
            onDownloadStarted.mock.invocationCallOrder[0],
          );
        }
      },
    );

    test.each([
      'enabled',
      'disabled',
      'ineligible',
      'replacement',
      'cancelled',
      'superseded',
      'rerender',
      'unmount',
      'deactivate',
      'replacedDuringCheck',
    ])(
      'manual desktop preflight rechecks a silent offer (%s)',
      async (scenario) => {
        const {
          __resetAppUpdateForegroundForTests,
          useAppUpdateForegroundEffects,
        } = require('./AppUpdateForeground');
        __resetAppUpdateForegroundForTests();
        mockPlatformEnv.isDesktop = true;
        const view = renderHook(
          (enabled: boolean) => {
            useAppUpdateForegroundEffects(enabled);
            return useDownloadPackage();
          },
          { initialProps: true },
        );
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        setAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          downloadUrl: 'https://example.com/current.dmg',
          sha256: 'a'.repeat(64),
          updateStrategy: EUpdateStrategy.manual,
        });
        const current = mockAtomHolder.value;
        const refreshed = {
          ...current,
          updateStrategy: EUpdateStrategy.silent,
          downloadUrl: 'https://example.com/current.dmg?renewed',
          sha256: scenario === 'replacement' ? 'b'.repeat(64) : current.sha256,
        };
        svc.verifyDesktopAppShellBeforeDownload.mockImplementationOnce(
          async () => {
            setAtom(scenario === 'superseded' ? current : refreshed);
            if (scenario === 'cancelled') {
              appEventBus.emitToSelf({
                type: EAppEventBusNames.CancelAppUpdateTransfer,
                payload: undefined,
              });
            }
            return { allowed: true, updateInfo: refreshed };
          },
        );
        svc.getEnableAutoDownloadAppUpdate.mockClear();
        svc.canDownloadCurrentTarget.mockClear();
        if (scenario === 'disabled') {
          svc.getEnableAutoDownloadAppUpdate.mockResolvedValueOnce(false);
        }
        if (scenario === 'ineligible') {
          svc.canDownloadCurrentTarget.mockResolvedValueOnce(false);
        }
        const pending = [
          'rerender',
          'unmount',
          'deactivate',
          'replacedDuringCheck',
        ].includes(scenario);
        const admission = Promise.withResolvers<boolean>();
        if (pending)
          svc.canDownloadCurrentTarget.mockReturnValueOnce(admission.promise);
        await act(async () => {
          await view.result.current.downloadPackage({
            userInitiated: true,
            intent: updateIntent(current),
          });
          await jest.runAllTimersAsync();
        });
        if (pending) {
          expect(svc.canDownloadCurrentTarget).toHaveBeenCalledTimes(1);
          if (scenario === 'unmount') view.unmount();
          else if (scenario === 'replacedDuringCheck') setAtom(current);
          else view.rerender(scenario !== 'deactivate');
          await act(async () => {
            admission.resolve(true);
            await jest.runAllTimersAsync();
          });
        }
        if (scenario !== 'unmount') view.unmount();
        const started = scenario === 'enabled' || scenario === 'rerender';
        expect(svc.getEnableAutoDownloadAppUpdate).toHaveBeenCalledTimes(
          ['replacement', 'cancelled', 'superseded'].includes(scenario) ? 0 : 1,
        );
        expect(svc.canDownloadCurrentTarget).toHaveBeenCalledTimes(
          pending || scenario === 'enabled' || scenario === 'ineligible'
            ? 1
            : 0,
        );
        expect(svc.verifyDesktopAppShellBeforeDownload).toHaveBeenCalledTimes(
          started ? 2 : 1,
        );
        expect(appUpd.downloadPackage).toHaveBeenCalledTimes(started ? 1 : 0);
      },
    );

    test.each(['force', 'artifact', 'rotation'])(
      'manual desktop preflight keeps consent pinned (%s)',
      async (change) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          downloadUrl: 'https://example.com/current.dmg',
          sha256: 'a'.repeat(64),
          updateStrategy: EUpdateStrategy.manual,
        });
        const current = mockAtomHolder.value;
        const onForceUpdate = jest.fn();
        svc.verifyDesktopAppShellBeforeDownload.mockResolvedValueOnce({
          allowed: true,
          updateInfo: {
            ...current,
            downloadUrl: 'https://example.com/current.dmg?renewed',
            updateStrategy:
              change === 'force'
                ? EUpdateStrategy.force
                : EUpdateStrategy.manual,
            sha256: change === 'artifact' ? 'b'.repeat(64) : current.sha256,
          },
        });
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.downloadPackage({
            userInitiated: true,
            intent: updateIntent(current),
            onForceUpdate,
          });
        });
        expect(svc.verifyDesktopAppShellBeforeDownload).toHaveBeenCalledTimes(
          1,
        );
        expect(onForceUpdate).toHaveBeenCalledTimes(change === 'force' ? 1 : 0);
        expect(svc.downloadPackage).toHaveBeenCalledTimes(
          change === 'rotation' ? 1 : 0,
        );
        expect(appUpd.downloadPackage).toHaveBeenCalledTimes(
          change === 'rotation' ? 1 : 0,
        );
      },
    );

    test('hands off progress with the accepted snapshot only after the download state transition', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        downloadUrl: 'https://example.com/stale.dmg',
        updateStrategy: EUpdateStrategy.manual,
      });
      const acceptedUrl = 'https://example.com/current.dmg';
      svc.verifyDesktopAppShellBeforeDownload.mockResolvedValueOnce({
        allowed: true,
        updateInfo: { ...mockAtomHolder.value, downloadUrl: acceptedUrl },
      });
      svc.downloadPackage.mockResolvedValueOnce(true);
      const onDownloadStarted = jest.fn(async () => {
        expect(svc.downloadPackage).toHaveBeenCalledWith(
          expect.objectContaining({ downloadUrl: acceptedUrl }),
          expect.any(String),
          false,
        );
        expect(appUpd.downloadPackage).not.toHaveBeenCalled();
      });
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage({ onDownloadStarted });
      });
      expect(onDownloadStarted).toHaveBeenCalledTimes(1);
      expect(onDownloadStarted).toHaveBeenCalledWith(
        expect.objectContaining({
          latestVersion: '2.0.0',
          downloadUrl: acceptedUrl,
          status: EAppUpdateStatus.downloadPackage,
        }),
      );
      expect(appUpd.downloadPackage).toHaveBeenCalledTimes(1);
    });

    test.each([false, true])(
      'replays accepted desktop download progress to early and late callers (recovery=%s)',
      async (recovery) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          downloadUrl: 'https://example.com/current.dmg',
          updateStrategy: EUpdateStrategy.manual,
        });
        let accept!: () => void;
        svc.verifyDesktopAppShellBeforeDownload.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              accept = () =>
                resolve({ allowed: true, updateInfo: mockAtomHolder.value });
            }),
        );
        let finish!: () => void;
        appUpd.downloadPackage.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = () => resolve(null);
            }),
        );
        const { result } = renderHook(() => useDownloadPackage());
        const early = jest.fn(async () => {});
        const late = jest.fn(async () => {});
        if (recovery)
          svc.shouldResumeStalledDownload.mockResolvedValueOnce(
            'downloadPackage',
          );
        const automatic = recovery
          ? result.current.resumeTransfer(undefined)
          : result.current.downloadPackage();
        const earlyJoin = result.current.downloadPackage({
          onDownloadStarted: early,
        });
        expect(early).not.toHaveBeenCalled();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(0);
          accept();
        });
        expect(appUpd.downloadPackage).toHaveBeenCalledTimes(1);

        let lateJoin!: Promise<void>;
        await act(async () => {
          lateJoin = result.current.downloadPackage({
            onDownloadStarted: late,
          });
        });
        for (const observer of [early, late]) {
          expect(observer).toHaveBeenCalledTimes(1);
          expect(observer).toHaveBeenCalledWith(
            expect.objectContaining({
              latestVersion: '2.0.0',
              status: EAppUpdateStatus.downloadPackage,
            }),
          );
        }
        expect(appUpd.downloadPackage).toHaveBeenCalledTimes(1);
        expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
        await act(async () => {
          finish();
          await Promise.all([automatic, earlyJoin, lateJoin]);
        });
        expect(svc.downloadPackageFailed).toHaveBeenCalledTimes(1);
      },
    );

    test('native file-not-found error during verifyPackage recovers instead of wedging in verifyPackageFailed', async () => {
      mockPlatformEnv.isNative = true;
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
      });
      appUpd.verifyPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyPackage',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalledWith({
        expected: expect.objectContaining({
          status: EAppUpdateStatus.verifyPackage,
        }),
        forceMissing: true,
        allowJsBundle: true,
      });
      expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
      mockPlatformEnv.isNative = false;
    });

    test.each([
      'superseded',
      EUpdateErrorCode.cancelled,
      EUpdateErrorCode.timeout,
      EUpdateErrorCode.storageError,
      EUpdateErrorCode.integrityFailed,
    ] as const)(
      'reconciliation preserves %s and never publishes a stale target',
      async (code) => {
        mockPlatformEnv.isNative = true;
        svc.getDownloadEvent.mockResolvedValue(shellReceipt);
        svc.getUpdateInfo.mockResolvedValue({
          downloadedEvent: shellReceipt,
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.verifyPackage,
          updateStrategy: EUpdateStrategy.seamless,
        });
        if (code === 'superseded')
          svc.reconcileAppShellPackage.mockResolvedValueOnce({
            latestVersion: '3.0.0',
            status: EAppUpdateStatus.notify,
            transferSuperseded: true,
          });
        else
          svc.reconcileAppShellPackage.mockRejectedValueOnce(
            createUpdateError({ code, step: 'cleanup' }),
          );
        appUpd.verifyPackage.mockRejectedValueOnce(
          createUpdateError({
            code: EUpdateErrorCode.packageMissing,
            step: 'verifyPackage',
          }),
        );
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.verifyPackage();
        });
        expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
        expect(svc.readyToInstall).not.toHaveBeenCalled();
        if (code === 'superseded' || code === EUpdateErrorCode.cancelled)
          expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
        else
          expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
            expect.objectContaining({ code }),
            undefined,
          );
        mockPlatformEnv.isNative = false;
      },
    );

    test('native missing package enters failure handling when reconciliation declines', async () => {
      mockPlatformEnv.isNative = true;
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyPackage,
      });
      appUpd.verifyPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyPackage',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyPackage',
        },
        undefined,
      );
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
      mockPlatformEnv.isNative = false;
    });

    test('download throws → calls downloadPackageFailed', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      appUpd.downloadPackage.mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.unknown,
          step: 'download',
        },
        { terminal: false, attemptId: expect.any(String) },
      );
    });

    test('late cancellation does not fail, toast, or reset a newer target', async () => {
      svc.getUpdateInfo.mockResolvedValueOnce({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/old.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      let cancelDownload: (error: Error) => void = () => {};
      appUpd.downloadPackage.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            cancelDownload = reject;
          }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = result.current.downloadPackage();
        await Promise.resolve();
        await Promise.resolve();
      });
      setAtom({ latestVersion: '3.0.0', status: EAppUpdateStatus.notify });
      await act(async () => {
        cancelDownload(
          createUpdateError({
            code: EUpdateErrorCode.cancelled,
            step: 'download',
          }),
        );
        await pending;
      });
      expect(mockAtomHolder.value.latestVersion).toBe('3.0.0');
      expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(
        (defaultLogger.app.appUpdate.softwareUpdateResult as jest.Mock).mock
          .calls,
      ).toHaveLength(0);
    });

    test('download fails + manual strategy → shows Toast', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      appUpd.downloadPackage.mockRejectedValue(new Error('fail'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(mockToastError).toHaveBeenCalled();
    });

    test('download fails + silent strategy → no Toast', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.silent,
      });
      appUpd.downloadPackage.mockRejectedValue(new Error('fail'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(mockToastError).not.toHaveBeenCalled();
    });

    test('download fails + seamless strategy → no Toast', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.seamless,
      });
      appUpd.downloadPackage.mockRejectedValue(new Error('fail'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadPackage();
      });

      expect(mockToastError).not.toHaveBeenCalled();
    });

    test('concurrent calls collapse to a single in-flight attempt', async () => {
      // Cold-launch useEffect, AppState 'active' listener, and user click
      // can all enter downloadPackage() in the same JS tick. The mutex
      // collapses them so only ONE native download starts and all
      // observers await the same Promise. Without it, the duplicate path
      // hits native's "Already downloading" → unrecoverable → status
      // flips to failed mid-flow on the original attempt.
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        downloadUrl: 'https://example.com/app.zip',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      // Hold the native call open so the second invocation can pile up
      // behind the first while it's still in-flight.
      let releaseDownload: (v: any) => void = () => {};
      let entered!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      appUpd.downloadPackage.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseDownload = resolve;
            entered();
          }),
      );

      const { result } = renderHook(() => useDownloadPackage());

      let firstSettled = false;
      let secondSettled = false;
      await act(async () => {
        const p1 = result.current.downloadPackage().then(() => {
          firstSettled = true;
        });
        const p2 = result.current.downloadPackage().then(() => {
          secondSettled = true;
        });
        await started;
        // Native should have been entered exactly once because the mutex
        // returned the in-flight Promise to caller 2.
        expect(appUpd.downloadPackage).toHaveBeenCalledTimes(1);
        expect(firstSettled).toBe(false);
        expect(secondSettled).toBe(false);
        releaseDownload({});
        await p1;
        await p2;
      });
      expect(firstSettled).toBe(true);
      expect(secondSettled).toBe(true);
      // No "Already downloading" path was hit, so no spurious failure.
      expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
    });
  });

  // ----- B2. downloadASC -----
  describe('downloadASC', () => {
    test('no downloadEvent → calls downloadASCFailed', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.downloadASC,
      });
      svc.getDownloadEvent.mockResolvedValue(null);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadASC();
      });

      expect(svc.downloadASCFailed).toHaveBeenCalled();
      expect(svc.downloadASC).not.toHaveBeenCalled();
    });

    test('appShell: calls AppUpdate.downloadASC then chains to verifyASC', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.downloadASC,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.downloadASC.mockResolvedValue(undefined);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadASC();
      });

      expect(svc.downloadASC).toHaveBeenCalled();
      expect(appUpd.downloadASC).toHaveBeenCalled();
      expect(svc.verifyASC).toHaveBeenCalled();
    });

    test('jsBundle: calls BundleUpdate.downloadBundleASC', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: bundleReceipt,
        jsBundle: bundleReceipt,
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
      });
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadASC();
      });

      expect(bundleUpd.downloadBundleASC).toHaveBeenCalled();
      expect(appUpd.downloadASC).not.toHaveBeenCalled();
    });

    test('throws → calls downloadASCFailed(error)', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.downloadASC,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.downloadASC.mockRejectedValue(new Error('ASC download failed'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.downloadASC();
      });

      expect(svc.downloadASCFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.unknown,
          step: 'downloadASC',
        },
        undefined,
      );
    });

    test('desktop package missing during downloadASC enters recovery instead of failed state', async () => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.downloadASC,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });
      appUpd.downloadASC.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'downloadASC',
        }),
      );
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadASC();
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
      expect(svc.downloadASCFailed).not.toHaveBeenCalled();
      expect(emitSpy).toHaveBeenCalledWith(
        EAppEventBusNames.ShowAppUpdateIncompleteDialog,
        expect.objectContaining({ intent: expect.any(String) }),
      );
    });

    test('desktop downloadASC with no event first enters the stage, then recovers', async () => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.downloadPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(null);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadASC();
      });

      expect(svc.downloadASC).toHaveBeenCalled();
      expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
      expect(svc.downloadASCFailed).not.toHaveBeenCalled();
    });
  });

  // ----- B3. verifyASC -----
  describe('verifyASC', () => {
    test('no downloadEvent → calls verifyASCFailed', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyASC,
      });
      svc.getDownloadEvent.mockResolvedValue(null);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyASC();
      });

      expect(svc.verifyASCFailed).toHaveBeenCalled();
      expect(svc.verifyASC).not.toHaveBeenCalled();
    });

    test('appShell: calls AppUpdate.verifyASC then chains to verifyPackage', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyASC,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyASC();
      });

      expect(svc.verifyASC).toHaveBeenCalled();
      expect(appUpd.verifyASC).toHaveBeenCalled();
      expect(svc.verifyPackage).toHaveBeenCalled();
    });

    test('jsBundle: calls BundleUpdate.verifyBundleASC', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: bundleReceipt,
        jsBundle: bundleReceipt,
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
      });
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyASC();
      });

      expect(bundleUpd.verifyBundleASC).toHaveBeenCalled();
      expect(appUpd.verifyASC).not.toHaveBeenCalled();
    });

    test('throws → calls verifyASCFailed(error)', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyASC,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.verifyASC.mockRejectedValue(new Error('Signature mismatch'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyASC();
      });

      expect(svc.verifyASCFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.unknown,
          step: 'verifyASC',
        },
        undefined,
      );
    });
  });

  // ----- B4. verifyPackage -----
  describe('verifyPackage', () => {
    test('no downloadEvent → calls verifyPackageFailed', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(null);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.verifyPackageFailed).toHaveBeenCalled();
      expect(svc.verifyPackage).not.toHaveBeenCalled();
    });

    test.each([
      ['Published', PolicyState.Ready],
      ['Rejected', PolicyState.Stopped],
      ['Superseded', PolicyState.Stopped],
    ] as const)(
      'real PrepareTarget returns %s to Transfer',
      async (outcome, state) => {
        const send = jest.spyOn(Machine.prototype, 'send');
        const flow = jest.spyOn(Machine, 'flow');
        try {
          svc.getUpdateInfo.mockResolvedValue({
            ...shellReceipt,
            downloadedEvent: shellReceipt,
            status: EAppUpdateStatus.verifyPackage,
          });
          svc.getDownloadEvent.mockResolvedValue(shellReceipt);
          svc.readyToInstall.mockResolvedValueOnce(outcome);
          const { result } = renderHook(() => useDownloadPackage());
          await act(async () => {
            await result.current.verifyPackage();
          });
          expect(send).toHaveBeenCalledWith(PolicyEvent.Transfer);
          expect(flow).toHaveBeenCalledWith(
            'Prepared',
            { result: outcome },
            expect.any(Object),
          );
          const index = flow.mock.calls.findIndex(
            ([rule]) => rule === 'Prepared',
          );
          expect(flow.mock.results[index].value).toBe(PolicyEvent[outcome]);
          await expect(send.mock.results[0].value).resolves.toBe(state);
          expect(svc.verifyPackageFailed).toHaveBeenCalledTimes(
            outcome === 'Rejected' ? 1 : 0,
          );
        } finally {
          flow.mockRestore();
          send.mockRestore();
        }
      },
    );

    test('appShell: calls AppUpdate.verifyPackage then readyToInstall', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.verifyPackage).toHaveBeenCalled();
      expect(appUpd.verifyPackage).toHaveBeenCalled();
      expect(svc.readyToInstall).toHaveBeenCalled();
    });

    test('jsBundle: calls BundleUpdate.verifyBundle then readyToInstall', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: bundleReceipt,
        jsBundle: bundleReceipt,
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
      });
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(bundleUpd.verifyBundle).toHaveBeenCalled();
      expect(appUpd.verifyPackage).not.toHaveBeenCalled();
      expect(svc.readyToInstall).toHaveBeenCalled();
    });

    test('throws → calls verifyPackageFailed(error)', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.verifyPackage.mockRejectedValue(new Error('Hash mismatch'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.unknown,
          step: 'verifyPackage',
        },
        undefined,
      );
    });

    test('desktop storage failure during verification does not trigger package recovery', async () => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });
      appUpd.verifyPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.storageError,
          step: 'verifyPackage',
        }),
      );
      const emitSpy = jest.spyOn(appEventBus, 'emit');

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.reconcileAppShellPackage).not.toHaveBeenCalled();
      expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
        {
          code: EUpdateErrorCode.storageError,
          step: 'verifyPackage',
        },
        undefined,
      );
      expect(emitSpy).not.toHaveBeenCalledWith(
        EAppEventBusNames.ShowAppUpdateIncompleteDialog,
        expect.objectContaining({ intent: expect.any(String) }),
      );
    });

    test('desktop verification with no event first enters the stage, then recovers', async () => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shellReceipt,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.verifyASC,
      });
      svc.getDownloadEvent.mockResolvedValue(null);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(svc.verifyPackage).toHaveBeenCalled();
      expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
      expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
    });
  });

  // ----- B4b. getSkipGPGVerification routing through verifyPackage -----
  // The skip-GPG branch is security-sensitive: it lets a developer bypass
  // bundle signature verification on debug builds. The native
  // `BundleUpdate.isSkipGpgVerificationAllowed()` gate is the *first*
  // line of defense (only debug/dev builds return true); the dev-setting
  // toggle is the second. Both must be true for the flag to propagate
  // into BundleUpdate.verifyBundle. We assert this precise AND-chain
  // here so a regression that flips either gate (or removes one)
  // surfaces as a failing test instead of a release-build code-signing
  // bypass.
  describe('getSkipGPGVerification (via verifyPackage)', () => {
    const baseInfo = {
      downloadedEvent: bundleReceipt,
      jsBundle: bundleReceipt,
      status: EAppUpdateStatus.verifyPackage,
      latestVersion: '1.0.0',
      jsBundleVersion: '5',
    };

    test('appShell verify never reads the dev setting (branch short-circuits at fileType)', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        ...shellReceipt,
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyPackage,
      });
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(bundleUpd.isSkipGpgVerificationAllowed).not.toHaveBeenCalled();
      expect(devSvc.getSkipBundleGPGVerification).not.toHaveBeenCalled();
    });

    test('bundle + native gate disallows skip → skipGPGVerification:false (dev setting never read)', async () => {
      svc.getUpdateInfo.mockResolvedValue(baseInfo);
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.isSkipGpgVerificationAllowed.mockResolvedValue(false);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(bundleUpd.verifyBundle).toHaveBeenCalledWith(
        expect.objectContaining({ skipGPGVerification: false }),
      );
      // Critical: the dev-setting branch must NOT be reached when the
      // native gate denies. Otherwise a misconfigured prod build with a
      // stale `skipBundleGPGVerification=true` setting would bypass.
      expect(devSvc.getSkipBundleGPGVerification).not.toHaveBeenCalled();
    });

    test('bundle + native gate allows skip + dev setting OFF → skipGPGVerification:false', async () => {
      svc.getUpdateInfo.mockResolvedValue(baseInfo);
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.isSkipGpgVerificationAllowed.mockResolvedValue(true);
      devSvc.getSkipBundleGPGVerification.mockResolvedValue(false);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(devSvc.getSkipBundleGPGVerification).toHaveBeenCalledTimes(1);
      expect(bundleUpd.verifyBundle).toHaveBeenCalledWith(
        expect.objectContaining({ skipGPGVerification: false }),
      );
    });

    test('bundle + native gate allows skip + dev setting ON → skipGPGVerification:true (the only path that bypasses)', async () => {
      svc.getUpdateInfo.mockResolvedValue(baseInfo);
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.isSkipGpgVerificationAllowed.mockResolvedValue(true);
      devSvc.getSkipBundleGPGVerification.mockResolvedValue(true);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      expect(bundleUpd.verifyBundle).toHaveBeenCalledWith(
        expect.objectContaining({ skipGPGVerification: true }),
      );
    });

    test('bundle + native gate throws → falls back to skipGPGVerification:false (catch path)', async () => {
      svc.getUpdateInfo.mockResolvedValue(baseInfo);
      svc.getDownloadEvent.mockResolvedValue({
        ...bundleReceipt,
        latestVersion: '1.0.0',
        bundleVersion: '5',
      });
      bundleUpd.isSkipGpgVerificationAllowed.mockRejectedValue(
        new Error('JNI bridge unavailable'),
      );
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });

      // Fail-closed: a thrown native gate must not be interpreted as a
      // pass-through to the dev-setting branch.
      expect(devSvc.getSkipBundleGPGVerification).not.toHaveBeenCalled();
      expect(bundleUpd.verifyBundle).toHaveBeenCalledWith(
        expect.objectContaining({ skipGPGVerification: false }),
      );
    });
  });

  // ----- B5. installPackage -----
  describe('installPackage', () => {
    test('appShell success → calls AppUpdate.installPackage + onSuccess', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(appUpd.installPackage).toHaveBeenCalled();
      expect(onSuccess).toHaveBeenCalled();
      expect(onFail).not.toHaveBeenCalled();
    });

    test.each(['busy', 'reject'] as const)(
      'desktop install gate %s never starts the installer',
      async (reason) => {
        mockPlatformEnv.isDesktop = true;
        svc.getUpdateInfo.mockResolvedValue({
          status: EAppUpdateStatus.ready,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        if (reason === 'reject')
          svc.canRestartForUpdate.mockRejectedValueOnce(
            new Error('Unavailable'),
          );
        else svc.canRestartForUpdate.mockResolvedValueOnce(false);
        const { result } = renderHook(() => useDownloadPackage());
        const failed = jest.fn();
        await act(async () => {
          await result.current.installPackage(jest.fn(), failed);
        });
        expect(appUpd.installPackage).not.toHaveBeenCalled();
        expect(failed).not.toHaveBeenCalled();
        mockPlatformEnv.isDesktop = false;
      },
    );

    test('appShell install cancelled → does not report success or failure', async () => {
      mockPlatformEnv.isDesktop = true;
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
        installSource: 'quit',
        updateStrategy: EUpdateStrategy.manual,
      });
      appUpd.installPackage.mockResolvedValueOnce(false);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail, {
          userInitiated: true,
          installSource: 'capsule',
        });
      });

      expect(appUpd.installPackage).toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onFail).not.toHaveBeenCalled();
      expect(svc.recordInstallSource).toHaveBeenCalledWith(
        'capsule',
        '2.0.0',
        'https://cdn.onekey.so/app-2.0.0.exe',
      );
      expect(svc.restoreInstallSource).toHaveBeenCalledWith(
        'capsule',
        'quit',
        '2.0.0',
        'https://cdn.onekey.so/app-2.0.0.exe',
      );
    });

    test('jsBundle success → calls BundleUpdate.installBundle + onSuccess', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: { latestVersion: '1.0.0', bundleVersion: '5' },
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(bundleUpd.installBundle).toHaveBeenCalled();
      expect(svc.getUpdateInfo).toHaveBeenCalledTimes(2);
      expect(svc.processPendingInstallTask).not.toHaveBeenCalled();
      expect(onSuccess).toHaveBeenCalled();
    });

    test.each([
      { jsBundleVersion: '6' },
      { isRollbackTarget: true },
      { downloadedEvent: undefined },
      { downloadedEvent: { bundleVersion: '5', signature: 'replaced' } },
      {
        ignoredTargets: {
          '1.0.0:5': {
            reason: 'BOOT_FAILED',
            expiresAt: Number.MAX_SAFE_INTEGER,
          },
        },
      },
    ])(
      'stale or quarantined bundle never reaches the UI installer (%j)',
      async (change) => {
        const ready = {
          latestVersion: '1.0.0',
          jsBundleVersion: '5',
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.silent,
          downloadedEvent: {
            latestVersion: '1.0.0',
            bundleVersion: '5',
            signature: 'previous',
          },
        };
        svc.getUpdateInfo
          .mockResolvedValueOnce(ready)
          .mockResolvedValueOnce({ ...ready, ...change });
        const { result } = renderHook(() => useDownloadPackage());
        const onSuccess = jest.fn();
        await act(async () => {
          await result.current.installPackage(onSuccess, jest.fn());
        });
        expect(bundleUpd.installBundle).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
      },
    );

    test('jsBundle with no downloadedEvent → calls onFail immediately', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.manual,
        downloadedEvent: undefined,
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(onFail).toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
    });

    test('install throws + manual → shows Toast (onFail only for NOT_FOUND_PACKAGE)', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      appUpd.installPackage.mockRejectedValue(new Error('Install failed'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(onFail).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalled();
    });

    test('install throws NOT_FOUND_PACKAGE → calls onFail', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });
      appUpd.installPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(onFail).toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
    });

    test('install throws + silent → no Toast and no onFail', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.silent,
      });
      appUpd.installPackage.mockRejectedValue(new Error('Install failed'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(onFail).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    });

    test('Linux ManualRequired handoff enters ManualInstall without calling onSuccess or restoring installSource', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      mockPlatformEnv.isDesktop = true;
      const readySnapshot = {
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0-amd64.deb',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/OneKey-2.0.0-amd64.deb',
        },
      };
      svc.getUpdateInfo.mockResolvedValue(readySnapshot);
      appUpd.installPackage.mockResolvedValueOnce('ManualRequired');

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail, {
          userInitiated: true,
          installSource: 'capsule',
        });
      });

      expect(svc.recordInstallSource).toHaveBeenCalledWith(
        'capsule',
        '2.0.0',
        'https://cdn.onekey.so/OneKey-2.0.0-amd64.deb',
      );
      expect(svc.resetToManualInstall).toHaveBeenCalledWith(readySnapshot);
      expect(svc.restoreInstallSource).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onFail).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    });

    test('CancelAppUpdateTransfer immediately wakes in-flight download backoff without late failure write-back', async () => {
      const notifyInfo = {
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        jsBundleVersion: '12',
        updateAt: 0,
        updateStrategy: EUpdateStrategy.silent,
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/12.zip',
          sha256: 'a'.repeat(64),
          signature: 'sig',
          fileSize: 100,
        },
      };
      setAtom(notifyInfo);
      svc.downloadPackage.mockImplementationOnce(
        async (_target: unknown, attemptId?: string) => {
          setAtom({
            ...notifyInfo,
            status: EAppUpdateStatus.downloadPackage,
            currentUpdateAttemptId: attemptId ?? 'attempt-1',
          });
          return true;
        },
      );
      bundleUpd.downloadBundle.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.networkError,
          step: 'download',
        }),
      );
      svc.cancelInFlightUpdate.mockResolvedValueOnce(false);

      const { result } = renderHook(() => useDownloadPackage());
      let settled = false;
      const pending = result.current
        .downloadPackage({ automatic: true, intent: updateIntent(notifyInfo) })
        .then(() => {
          settled = true;
        });

      // Allow attempt 1 to fail and enter waitBeforeRetry backoff without advancing 60s timers.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        appEventBus.emitToSelf({
          type: EAppEventBusNames.CancelAppUpdateTransfer,
          payload: undefined,
        });
        await pending;
      });

      expect(settled).toBe(true);
      expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
      expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
      expect(mockAtomHolder.value.status).toBe(EAppUpdateStatus.done);
    });

    test('unverified package reconciliation does not claim install recovery', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.downloadPackage,
      });
      appUpd.installPackage.mockRejectedValue(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalled();
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(onSuccess).not.toHaveBeenCalled();
    });

    test('a bundle restart failure does not unlock an in-flight app shell installation', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
      });
      let finishInstall: (started: boolean) => void = () => {};
      appUpd.installPackage.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            finishInstall = resolve;
          }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      const onSuccess = jest.fn();
      await act(async () => {
        const first = result.current.installPackage(onSuccess, jest.fn());
        await jest.advanceTimersByTimeAsync(0);
        appEventBus.emitToSelf({
          type: EAppEventBusNames.BundleUpdateRestartFailed,
          payload: undefined,
        });
        await result.current.installPackage(onSuccess, jest.fn());
        expect(appUpd.installPackage).toHaveBeenCalledTimes(1);
        finishInstall(true);
        await first;
      });
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });

    test.each(['retry', 'restartFailed', 'disconnected'])(
      'a lost install acknowledgement preserves the restart lock until failure (%s)',
      async (mode) => {
        svc.getUpdateInfo.mockResolvedValue({
          status: EAppUpdateStatus.ready,
          latestVersion: '1.0.0',
          jsBundleVersion: '24910529',
          updateStrategy: EUpdateStrategy.silent,
          downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
        });
        const original = svc.runUpdateStep;
        let ledger: string | null = null;
        let lost = false;
        svc.runUpdateStep = async (
          message: Parameters<ReturnType<typeof createCommandHost>>[0],
        ) => {
          const host = createCommandHost({
            load: async () => ledger,
            compareAndSet: async (prior, next) => {
              if (ledger !== prior) return false;
              ledger = next;
              return true;
            },
          });
          const response = await host(JSON.parse(JSON.stringify(message)));
          if (
            (!lost || mode === 'disconnected') &&
            message.kind === 'return' &&
            message.method === 'onRevalidateAndApply'
          ) {
            lost = true;
            if (mode === 'restartFailed')
              appEventBus.emitToSelf({
                type: EAppEventBusNames.BundleUpdateRestartFailed,
                payload: undefined,
              });
            throw new OneKeyLocalError('lost BG response');
          }
          return JSON.parse(JSON.stringify(response));
        };
        try {
          const { result } = renderHook(() => useDownloadPackage());
          await act(async () => {
            const first = result.current.installPackage(jest.fn(), jest.fn());
            if (mode === 'disconnected')
              await expect(first).rejects.toThrow('lost BG response');
            else await first;
            expect(lost).toBe(true);
            expect(bundleUpd.installBundle).toHaveBeenCalledTimes(1);
            await result.current.installPackage(jest.fn(), jest.fn());
          });
          expect(bundleUpd.installBundle).toHaveBeenCalledTimes(
            mode === 'restartFailed' ? 2 : 1,
          );
        } finally {
          svc.runUpdateStep = original;
        }
      },
    );

    test('manual handoff rechecks the shell revision', async () => {
      const data = { status: EAppUpdateStatus.ready, latestVersion: '2.0.0' };
      svc.getUpdateInfo
        .mockResolvedValueOnce(data)
        .mockResolvedValue({ ...data, latestVersion: '3.0.0' });
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.installPackage(jest.fn(), jest.fn());
      });
      expect(svc.getUpdateInfo).toHaveBeenCalledTimes(2);
      expect(appUpd.installPackage).not.toHaveBeenCalled();
    });

    test.each(['bundle', 'shell', 'manual'])(
      'an expired BG lease prevents the %s handoff',
      async (kind) => {
        svc.getUpdateInfo.mockResolvedValue({
          status:
            kind === 'manual'
              ? EAppUpdateStatus.manualInstall
              : EAppUpdateStatus.ready,
          latestVersion: kind === 'bundle' ? '1.0.0' : '2.0.0',
          jsBundleVersion: kind === 'bundle' ? '24910529' : undefined,
          updateStrategy: EUpdateStrategy.manual,
          downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/file.zip' },
        });
        svc.confirmUiInstall.mockResolvedValueOnce(Date.now() - 1);
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          if (kind === 'manual')
            await result.current.manualInstallPackage(
              await svc.getUpdateInfo(),
            );
          else await result.current.installPackage(jest.fn(), jest.fn());
        });
        expect(svc.confirmUiInstall).toHaveBeenCalledTimes(1);
        expect(appUpd.installPackage).not.toHaveBeenCalled();
        expect(appUpd.manualInstallPackage).not.toHaveBeenCalled();
        expect(bundleUpd.installBundle).not.toHaveBeenCalled();
        expect(svc.releaseUiInstall).toHaveBeenCalledWith('ui');
      },
    );

    test.each(['claimUiInstall', 'confirmUiInstall'])(
      'an unavailable %s does not invoke native code or prevent a later retry',
      async (method) => {
        svc.getUpdateInfo.mockResolvedValue({
          status: EAppUpdateStatus.ready,
          latestVersion: '2.0.0',
        });
        svc[method].mockRejectedValueOnce(
          new OneKeyLocalError('BG unavailable'),
        );
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.installPackage(jest.fn(), jest.fn());
          expect(appUpd.installPackage).not.toHaveBeenCalled();
          await result.current.installPackage(jest.fn(), jest.fn());
        });
        expect(appUpd.installPackage).toHaveBeenCalledTimes(1);
      },
    );

    test('cancelled native handoff releases the UI installer slot', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '2.0.0',
      });
      appUpd.installPackage.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.cancelled,
          step: 'install',
        }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      const success = jest.fn();
      await act(async () => {
        await result.current.installPackage(success, jest.fn());
      });
      expect(appUpd.installPackage).toHaveBeenCalledTimes(1);
      expect(success).not.toHaveBeenCalled();
      expect(svc.releaseUiInstall).toHaveBeenCalledWith('ui');
    });

    test('jsBundle repeated clicks after install succeeds are ignored until restart', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        updateStrategy: EUpdateStrategy.silent,
        downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
        await result.current.installPackage(onSuccess, onFail);
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(bundleUpd.installBundle).toHaveBeenCalledTimes(1);
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onFail).not.toHaveBeenCalled();
    });

    test('jsBundle throwing Bundle directory not found reconciles package and releases lock', async () => {
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        updateStrategy: EUpdateStrategy.silent,
        downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.notify,
      });
      bundleUpd.installBundle
        .mockRejectedValueOnce(
          createUpdateError({
            code: EUpdateErrorCode.packageMissing,
            step: 'install',
          }),
        )
        .mockResolvedValueOnce(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalledWith({
        expected: await svc.getUpdateInfo(),
      });
      expect(onFail).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();

      // Lock is released after failed install so recovery re-install can proceed
      await act(async () => {
        await result.current.installPackage(onSuccess, onFail);
      });
      expect(bundleUpd.installBundle).toHaveBeenCalledTimes(2);
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
  });

  test.each([
    ['installPackage', true],
    ['manualInstallPackage', true],
    ['installPackage', false],
    ['manualInstallPackage', false],
  ] as const)(
    '%s reports success before restart and only unlocks on restart failure (restartFails=%s)',
    async (method, restartFails) => {
      const adapter = jest.requireActual<
        typeof import('@onekeyhq/shared/src/modules3rdParty/auto-update/index.native')
      >('@onekeyhq/shared/src/modules3rdParty/auto-update/index.native');
      const { ReactNativeBundleUpdate } = jest.requireMock<
        typeof import('@onekeyfe/react-native-bundle-update')
      >('@onekeyfe/react-native-bundle-update');
      const { appRestart } = jest.requireMock<
        typeof import('@onekeyhq/shared/src/modules3rdParty/appRestart')
      >('@onekeyhq/shared/src/modules3rdParty/appRestart');
      const nativeInstall = jest.spyOn(
        ReactNativeBundleUpdate,
        'installBundle',
      );
      const restart = jest.mocked(appRestart);
      const endInstall = jest.spyOn(
        defaultLogger.app.appUpdate,
        'endInstallPackage',
      );
      const endManualInstall = jest.spyOn(
        defaultLogger.app.appUpdate,
        'endManualInstallPackage',
      );
      nativeInstall.mockReset().mockResolvedValue(undefined);
      restart.mockReset();
      if (restartFails) {
        restart
          .mockRejectedValueOnce(new Error('Restart failed'))
          .mockResolvedValue(undefined);
      } else {
        restart.mockImplementationOnce(() => new Promise<void>(() => {}));
      }
      adapter.resetBundleInstallLockForTest();
      const savedImplementation =
        bundleUpd.installBundle.getMockImplementation();
      bundleUpd.installBundle.mockImplementation(
        adapter.BundleUpdate.installBundle,
      );
      const params = { downloadUrl: 'https://cdn.onekey.so/bundle.zip' };
      svc.getUpdateInfo.mockResolvedValue({
        status:
          method === 'installPackage'
            ? EAppUpdateStatus.ready
            : EAppUpdateStatus.manualInstall,
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        updateStrategy: EUpdateStrategy.silent,
        downloadedEvent: params,
      });
      svc.getDownloadEvent.mockResolvedValue(params);
      const onSuccess = jest.fn();
      let hook = renderHook(() => useDownloadPackage());
      const install = async () =>
        method === 'installPackage'
          ? hook.result.current.installPackage(onSuccess, jest.fn())
          : hook.result.current.manualInstallPackage(await svc.getUpdateInfo());

      try {
        const seamless = adapter.BundleUpdate.installBundle(params);
        await act(async () => {
          const request = install();
          await jest.advanceTimersByTimeAsync(0);
          expect(
            method === 'installPackage' ? endInstall : endManualInstall,
          ).toHaveBeenCalledWith(true);
          await request;
          await seamless;
        });
        expect(nativeInstall).toHaveBeenCalledTimes(1);
        expect(restart).not.toHaveBeenCalled();

        await act(async () => {
          await install();
        });
        expect(nativeInstall).toHaveBeenCalledTimes(1);
        hook.unmount();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(2500);
        });
        hook = renderHook(() => useDownloadPackage());
        await act(async () => {
          await install();
        });
        if (!restartFails) {
          expect(nativeInstall).toHaveBeenCalledTimes(1);
          expect(restart).toHaveBeenCalledTimes(1);
          expect(
            method === 'installPackage' ? endInstall : endManualInstall,
          ).toHaveBeenCalledTimes(1);
          return;
        }
        expect(nativeInstall).toHaveBeenCalledTimes(1);
        expect(restart).toHaveBeenCalledTimes(1);
        if (method === 'installPackage') {
          expect(onSuccess).toHaveBeenCalledTimes(2);
          expect(endInstall).toHaveBeenCalledTimes(2);
        } else {
          expect(endManualInstall).toHaveBeenCalledTimes(2);
        }
      } finally {
        bundleUpd.installBundle.mockImplementation(savedImplementation);
        adapter.resetBundleInstallLockForTest();
      }
    },
  );

  test.each(['getUpdateInfo', 'isAppLocked'])(
    'incomplete confirmation handles a failed %s without downloading',
    async (method) => {
      setAtom({ status: EAppUpdateStatus.updateIncomplete });
      const onConfirm = jest.fn();
      const { result } = renderHook(() => useDownloadPackage());
      result.current.showUpdateInCompleteDialog({
        intent: updateIntent(mockAtomHolder.value),
        onConfirm,
      });
      const failure = new Error('BG unavailable');
      const log = jest.spyOn(defaultLogger.app.appUpdate, 'log');
      svc[method].mockRejectedValueOnce(failure);
      await expect(
        mockDialogShow.mock.calls[0][0].onConfirm(),
      ).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledWith(
        getUpdateError(failure, 'download').code,
      );
      expect(onConfirm).not.toHaveBeenCalled();
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    },
  );

  test('Later leaves the incomplete page synchronously without a BG read', () => {
    const { result } = renderHook(() => useDownloadPackage());
    result.current.showUpdateInCompleteDialog({
      intent: 'superseded',
      onCancel: nav.popStack,
    });
    mockDialogShow.mock.calls[0][0].onCancel();
    expect(nav.popStack).toHaveBeenCalledTimes(1);
    expect(svc.getUpdateInfo).not.toHaveBeenCalled();
    expect(svc.isAppLocked).not.toHaveBeenCalled();
  });

  // ----- B6. manualInstallPackage -----
  describe('manualInstallPackage', () => {
    test.each([true, false])(
      'manual page follows a rotated URL only for the captured release (same: %s)',
      async (same) => {
        mockPlatformEnv.isDesktopLinux = true;
        const release = {
          ...shellReceipt,
          sha256: 'a'.repeat(64),
          status: EAppUpdateStatus.manualInstall,
          downloadedEvent: shellReceipt,
        };
        setAtom(release);
        const page = render(React.createElement(ManualInstall));
        setAtom({
          ...release,
          downloadUrl: 'https://cdn.onekey.so/refreshed.exe',
          latestVersion: same ? release.latestVersion : '3.0.0',
        });
        page.rerender(React.createElement(ManualInstall));
        const footer = jest.mocked(Page.Footer).mock.calls.at(-1)?.[0];
        await act(async () => {
          footer?.onConfirm?.(jest.fn(), jest.fn());
        });
        expect(footer?.onConfirm).toBeDefined();
        expect(!!footer?.confirmButtonProps?.disabled).toBe(!same);
        expect(appUpd.manualInstallPackage).toHaveBeenCalledTimes(same ? 1 : 0);
        mockPlatformEnv.isDesktopLinux = false;
      },
    );

    test.each([
      { latestVersion: '3.0.0' },
      { status: EAppUpdateStatus.ready },
      { currentUpdateAttemptId: 'replaced' },
      { downloadedEvent: { downloadUrl: 'different' } },
    ])('manual page skips a superseded confirmation %j', async (change) => {
      const captured = {
        ...mockAtomHolder.value,
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.manualInstall,
        downloadedEvent: shellReceipt,
      };
      svc.getUpdateInfo.mockResolvedValue({ ...captured, ...change });
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.manualInstallPackage(captured);
      });
      expect(appUpd.manualInstallPackage).not.toHaveBeenCalled();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
    });
    test('appShell: success → calls AppUpdate.manualInstallPackage', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '2.0.0',
        },
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(appUpd.manualInstallPackage).toHaveBeenCalled();
    });

    test('jsBundle: success → calls BundleUpdate.installBundle', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
        },
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(bundleUpd.installBundle).toHaveBeenCalled();
      expect(appUpd.manualInstallPackage).not.toHaveBeenCalled();
    });

    test('missing JS bundle download event uses package recovery and releases the install lock', async () => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',

        updateStrategy: EUpdateStrategy.silent,
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.notify,
      });
      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalledWith({
        expected: await svc.getUpdateInfo(),
      });
      expect(mockToastError).not.toHaveBeenCalled();
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();

      svc.getUpdateInfo.mockResolvedValue({
        ...(await svc.getUpdateInfo()),
        downloadedEvent: { downloadUrl: 'https://cdn.onekey.so/bundle.zip' },
      });
      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });
      expect(bundleUpd.installBundle).toHaveBeenCalledTimes(1);
    });

    test('no downloadEvent → Toast + resetToInComplete', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
      });

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(mockToastError).toHaveBeenCalled();
      expect(svc.resetToInComplete).toHaveBeenCalled();
    });

    test('install throws → Toast + resetToInComplete + shows dialog', async () => {
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '2.0.0',
        },
      });
      appUpd.manualInstallPackage.mockRejectedValue(new Error('Install error'));

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(mockToastError).toHaveBeenCalled();
      expect(svc.resetToInComplete).toHaveBeenCalled();
      expect(mockDialogShow).toHaveBeenCalled();
    });

    test('jsBundle missing/corrupted error triggers recoverAppShellPackage with forceMissing and allowJsBundle', async () => {
      mockPlatformEnv.isNative = true;
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.manualInstall,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
        },
      });
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        status: EAppUpdateStatus.notify,
      });
      bundleUpd.installBundle.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());

      await act(async () => {
        await result.current.manualInstallPackage(await svc.getUpdateInfo());
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalledWith({
        expected: await svc.getUpdateInfo(),
        forceMissing: true,
        allowJsBundle: true,
      });
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
    });
  });
});

// =========================================================================
// C. useAppUpdateInfo — useEffect startup logic
// =========================================================================
describe('useAppUpdateInfo useEffect', () => {
  // The module-level isFirstLaunch is consumed once per module load.
  // We use jest.isolateModules to get a fresh copy of ./hooks while
  // pinning 'react' to the shared instance (so renderHook works).

  function requireFreshHooks(): typeof import('./useAppUpdate') {
    let hooks: typeof import('./useAppUpdate') = undefined as any;
    jest.isolateModules(() => {
      // Pin react so the isolated hooks share the same React with renderHook
      jest.mock('react', () => (globalThis as any).__sharedReact);
      hooks = require('./useAppUpdate');
    });
    return hooks;
  }

  describe('deferred guide handoff', () => {
    test('does not hold guides for consumers with automatic checks disabled', async () => {
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, false));
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockGuideBlockers.size).toBe(0);
      expect(svc.reconcileAppShellPackage).not.toHaveBeenCalled();
    });

    test('holds guides while waiting for tokens and the first update response', async () => {
      const tokenCallbacks: Array<() => void> = [];
      mockRunAfterTokensDone.mockImplementation(({ onRun }) => {
        tokenCallbacks.push(() => onRun('test'));
        return () => {};
      });
      let resolveCheck: ((value: unknown) => void) | undefined;
      svc.fetchAppUpdateInfo.mockImplementation(
        () =>
          new Promise<unknown>((resolve) => {
            resolveCheck = resolve;
          }),
      );

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockGuideBlockers.size).toBe(1);
      expect(svc.fetchAppUpdateInfo).not.toHaveBeenCalled();
      await act(async () => {
        tokenCallbacks.at(-1)?.();
        await Promise.resolve();
      });
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalledTimes(1);
      expect(mockGuideBlockers.size).toBe(1);

      await act(async () => {
        resolveCheck?.(mockAtomHolder.value);
        await Promise.resolve();
      });
      expect(mockGuideBlockers.size).toBe(0);
    });

    test('keeps the hold across update-confirmation delay until the update route opens', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
      });
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(mockGuideBlockers.size).toBe(0);

      const dialogParams = mockDialogShow.mock.calls.at(-1)?.[0] as {
        onConfirm: () => void;
      };
      act(() => dialogParams.onConfirm());
      expect(mockGuideBlockers.size).toBe(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(119);
      });
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(mockGuideBlockers.size).toBe(1);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(nav.pushModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({ screen: 'DownloadVerify' }),
      );
      expect(mockGuideBlockers.size).toBe(0);
    });

    test('releases a cancelled startup wait without reacquiring on guarded remount', async () => {
      mockRunAfterTokensDone.mockImplementation(() => () => {});
      const hooks = requireFreshHooks();
      const first = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGuideBlockers.size).toBe(1);

      first.unmount();
      expect(mockGuideBlockers.size).toBe(0);
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGuideBlockers.size).toBe(0);
      expect(svc.fetchAppUpdateInfo).not.toHaveBeenCalled();
    });

    test('releases a pending presentation hold while preserving its async error', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
      });
      const timerSpy = jest.spyOn(globalThis, 'setTimeout');
      try {
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await Promise.resolve();
        });

        const scheduledTask = timerSpy.mock.calls.at(-1)?.[0] as
          | (() => Promise<void>)
          | undefined;
        expect(scheduledTask).toBeDefined();
        expect(mockGuideBlockers.size).toBe(1);
        jest.clearAllTimers();
        const error = new Error('Unlock state is unavailable');
        mockWhenAppUnlocked.mockRejectedValueOnce(error);

        await act(async () => {
          await expect(scheduledTask?.()).rejects.toBe(error);
        });
        expect(mockGuideBlockers.size).toBe(0);
        expect(mockDialogShow).not.toHaveBeenCalled();
      } finally {
        timerSpy.mockRestore();
      }
    });

    test('releases a pending reconciliation hold on unmount without presenting late UI', async () => {
      let resolveReconciliation: ((value: unknown) => void) | undefined;
      svc.reconcileAppShellPackage.mockImplementation(
        () =>
          new Promise<unknown>((resolve) => {
            resolveReconciliation = resolve;
          }),
      );
      const hooks = requireFreshHooks();
      const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
      expect(mockGuideBlockers.size).toBe(1);

      hook.unmount();
      expect(mockGuideBlockers.size).toBe(0);
      await act(async () => {
        resolveReconciliation?.({
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.manual,
          latestVersion: '2.0.0',
        });
        await jest.runAllTimersAsync();
      });

      expect(mockGuideBlockers.size).toBe(0);
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(nav.pushModal).not.toHaveBeenCalled();
    });

    test('releases the startup hold when no update UI or check is scheduled', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.silent,
        latestVersion: '2.0.0',
      });
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(mockGuideBlockers.size).toBe(0);
      expect(mockDialogShow).not.toHaveBeenCalled();
    });
  });

  describe('status recovery on restart', () => {
    test('status=downloadPackage → resumes download', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.downloadPackage).toHaveBeenCalled();
    });

    test('status=downloadASC → resumes downloadASC', async () => {
      setAtom({
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.downloadASC,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      appUpd.downloadASC.mockResolvedValue(undefined);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.downloadASC).toHaveBeenCalled();
    });

    test('status=verifyASC → resumes verifyASC', async () => {
      setAtom({
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      appUpd.verifyASC.mockResolvedValue(undefined);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.verifyASC).toHaveBeenCalled();
    });

    test('status=verifyPackage → resumes verifyPackage', async () => {
      setAtom({
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.verifyPackage,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      appUpd.verifyPackage.mockResolvedValue(undefined);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.verifyPackage).toHaveBeenCalled();
    });

    test('desktop appShell status=updateIncomplete → shows the recovery dialog', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        status: EAppUpdateStatus.updateIncomplete,
        latestVersion: '2.0.0',
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.downloadPackage).not.toHaveBeenCalled();
      expect(svc.downloadASC).not.toHaveBeenCalled();
      expect(svc.verifyASC).not.toHaveBeenCalled();
      expect(svc.verifyPackage).not.toHaveBeenCalled();
      expect(mockDialogShow).toHaveBeenCalledWith(
        expect.objectContaining({
          description:
            ETranslations.update_update_incomplete_package_missing_desc,
        }),
      );
    });

    test('desktop appShell recovery dialog waits for the app to unlock', async () => {
      let resolveUnlock: (() => void) | undefined;
      mockWhenAppUnlocked.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveUnlock = resolve;
          }),
      );
      mockPlatformEnv.isDesktop = true;
      setAtom({
        status: EAppUpdateStatus.updateIncomplete,
        latestVersion: '2.0.0',
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(mockWhenAppUnlocked).toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();

      await act(async () => {
        resolveUnlock?.();
        await Promise.resolve();
      });
      expect(mockDialogShow).toHaveBeenCalled();
    });

    test('non-desktop status=updateIncomplete → does not add a startup dialog', async () => {
      setAtom({
        status: EAppUpdateStatus.updateIncomplete,
        latestVersion: '2.0.0',
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(mockDialogShow).not.toHaveBeenCalled();
    });

    test.each([true, false])(
      'manual JS Bundle recovery shows a startup dialog (desktop=%s)',
      async (isDesktop) => {
        mockPlatformEnv.isDesktop = isDesktop;
        setAtom({
          status: EAppUpdateStatus.updateIncomplete,
          latestVersion: '1.0.0',
          jsBundleVersion: '5',
          updateStrategy: EUpdateStrategy.manual,
        });

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });

        expect(mockDialogShow).toHaveBeenCalledWith(
          expect.objectContaining({
            description:
              ETranslations.update_update_incomplete_package_missing_desc,
          }),
        );
      },
    );

    test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
      'auto JS Bundle recovery stays quiet (strategy=%s)',
      async (updateStrategy) => {
        setAtom({
          status: EAppUpdateStatus.updateIncomplete,
          latestVersion: '1.0.0',
          jsBundleVersion: '5',
          updateStrategy,
        });
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(mockDialogShow).not.toHaveBeenCalled();
      },
    );
  });

  // ----- C4. ready status handling -----
  describe('ready status handling', () => {
    test('ready + jsBundle + seamless + valid signature → auto-installs', async () => {
      bundleUpd.installBundle.mockResolvedValueOnce(undefined);
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
          signature: 'valid-sig',
          sha256: 'valid-hash',
        },
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(bundleUpd.installBundle).toHaveBeenCalledWith(
        mockAtomHolder.value.downloadedEvent,
      );
    });

    test('ready + jsBundle + seamless + missing signature → reset', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '5',
        },
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
      expect(svc.reset).toHaveBeenCalled();
    });

    test('Windows/Linux cold-start manual ready outside 7-day window shows manual prompt and runs background update check', async () => {
      mockPlatformEnv.isDesktop = true;
      mockPlatformEnv.isDesktopMac = false;
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
        readyAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
        downloadedEvent: shellReceipt,
      });
      svc.readyToInstall.mockResolvedValueOnce('Published');
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.readyToInstall).toHaveBeenCalledWith(
        undefined,
        mockAtomHolder.value,
      );
      expect(mockDialogShow).toHaveBeenCalledTimes(1);
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
      expect(appUpd.installPackage).not.toHaveBeenCalled();
    });

    test.each(['Rejected', 'Superseded'])(
      'desktop preparation %s blocks cold auto install',
      async (result) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.seamless,
          latestVersion: '2.0.0',
          downloadedEvent: shellReceipt,
        });
        svc.readyToInstall.mockResolvedValueOnce(result);
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(svc.readyToInstall).toHaveBeenCalledWith(
          undefined,
          mockAtomHolder.value,
        );
        expect(appUpd.installPackage).not.toHaveBeenCalled();
      },
    );

    test('a rejected cold restart gate leaves the verified shell intact', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        latestVersion: '2.0.0',
        downloadedEvent: shellReceipt,
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.canRestartForUpdate.mockRejectedValueOnce(new Error('Unavailable'));
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.canRestartForUpdate).toHaveBeenCalled();
      expect(svc.resetToInComplete).not.toHaveBeenCalled();
      expect(appUpd.installPackage).not.toHaveBeenCalled();
    });

    test('ready + appShell + seamless → auto-installs app package', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.pkg',
        },
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      appUpd.installPackage.mockResolvedValue(undefined);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(appUpd.installPackage).toHaveBeenCalled();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
    });

    test('ready + force → shows force update preview, blocks other UI', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.force,
        latestVersion: '2.0.0',
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(nav.pushFullModal).toHaveBeenCalled();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
    });
  });

  // ----- C6. Edge conditions -----
  describe('edge conditions', () => {
    test('autoCheck=false → useEffect does not trigger', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, false));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.downloadPackage).not.toHaveBeenCalled();
      expect(svc.fetchAppUpdateInfo).not.toHaveBeenCalled();
    });
  });

  // ----- C1. First launch after update -----
  describe('first launch after update', () => {
    test('a panel approval arriving during the completion claim leaves the notice available', async () => {
      await clearWhatsNewShown();
      mockPlatformEnv.isExtensionUiSidePanel = true;
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.claimCompletion.mockImplementationOnce(async () => {
        sidePanelUiState.hasReceivedPushedModal = true;
        return { result: 'Claimed', id: 'old', expires: Date.now() + 30_000 };
      });
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.recordCompletion).toHaveBeenCalledWith(
        expect.any(String),
        'old',
        false,
      );
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
    });

    test('locking during getUpdateInfo with the same release defers presentation until unlock', async () => {
      await clearWhatsNewShown();
      const lockHolder = (globalThis as any).__mockLockHolder as {
        value: boolean;
      };
      lockHolder.value = false;
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      const release = mockAtomHolder.value;
      svc.isAppLocked.mockResolvedValueOnce(false);
      let unlock!: () => void;
      mockWhenAppUnlocked.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            unlock = resolve;
          }),
      );
      let sawLockDuringRead = false;
      svc.getUpdateInfo.mockImplementation(async () => {
        if (!sawLockDuringRead && svc.claimCompletion.mock.calls.length > 0) {
          sawLockDuringRead = true;
          lockHolder.value = true;
          svc.isAppLocked.mockResolvedValue(true);
          appEventBus.emit(EAppEventBusNames.LockApp, undefined);
        }
        return release;
      });
      const hooks = requireFreshHooks();
      const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(sawLockDuringRead).toBe(true);
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(svc.recordCompletion).not.toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        true,
      );

      lockHolder.value = false;
      svc.isAppLocked.mockResolvedValue(false);
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.UnlockApp, undefined);
        unlock();
        await jest.runAllTimersAsync();
      });
      expect(nav.pushModal).toHaveBeenCalled();
      expect(svc.recordCompletion).toHaveBeenCalledWith(
        expect.any(String),
        'test',
        true,
      );
      hook.unmount();
    });

    test.each([
      'desktop',
      'desktopFailed',
      'prepareFailed',
      'superseded',
      'storageFailed',
      'force',
      'silent',
    ])(
      'completion with %s only publishes a committed notice',
      async (scenario) => {
        await clearWhatsNewShown();
        mockPlatformEnv.isDesktop = scenario.startsWith('desktop');
        const strategy = {
          force: EUpdateStrategy.force,
          silent: EUpdateStrategy.silent,
        };
        setAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '1.0.0',
          updateStrategy:
            scenario === 'force' || scenario === 'silent'
              ? strategy[scenario]
              : EUpdateStrategy.manual,
        });
        const failed =
          scenario === 'desktopFailed' || scenario === 'prepareFailed';
        if (failed)
          svc.refreshCurrentFeaturedChangelog.mockRejectedValueOnce(
            new Error('fetch failed'),
          );
        if (scenario === 'superseded')
          svc.claimCompletion.mockResolvedValueOnce({ result: 'Superseded' });
        if (scenario === 'storageFailed')
          svc.claimCompletion.mockRejectedValueOnce(new Error('write failed'));
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(svc.claimCompletion).toHaveBeenCalledTimes(failed ? 0 : 1);
        const success = ['desktop', 'force', 'silent'].includes(scenario);
        expect(svc.refreshUpdateStatus).toHaveBeenCalledTimes(success ? 1 : 0);
        expect(nav.pushModal).toHaveBeenCalledTimes(
          scenario === 'force' ? 1 : 0,
        );
      },
    );

    test.each([true, false])(
      'revalidates activation after unlock (replaced=%s)',
      async (replaced) => {
        await clearWhatsNewShown();
        setAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        svc.isAppLocked.mockResolvedValueOnce(true).mockResolvedValue(false);
        let unlock!: () => void;
        mockWhenAppUnlocked.mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              unlock = resolve;
            }),
        );
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(mockWhenAppUnlocked).toHaveBeenCalled();
        expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
        expect(nav.pushModal).not.toHaveBeenCalled();
        if (replaced)
          setAtom({
            status: EAppUpdateStatus.notify,
            latestVersion: '2.0.0',
            updateStrategy: EUpdateStrategy.manual,
          });
        await act(async () => {
          unlock();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushModal).toHaveBeenCalledTimes(replaced ? 0 : 1);
        expect(svc.refreshUpdateStatus).toHaveBeenCalledTimes(replaced ? 0 : 1);
        expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      },
    );

    test('withCurrentRelease reads live update info after isAppLocked resolves and schedules background sync on supersession', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.isAppLocked
        .mockResolvedValueOnce(false)
        .mockImplementationOnce(async () => {
          // Simulate a newer release arriving while isAppLocked() IPC is in flight.
          setAtom({
            status: EAppUpdateStatus.notify,
            latestVersion: '2.0.0',
            updateStrategy: EUpdateStrategy.manual,
          });
          return false;
        });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
      expect(svc.recordCompletion).toHaveBeenCalledWith(
        expect.any(String),
        'test',
        false,
      );
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
    });

    test('re-lock outliving completion claim lease retries after unlock and commits post-update changelog', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      let locked = false;
      svc.isAppLocked.mockImplementation(async () => locked);
      svc.refreshCurrentFeaturedChangelog.mockImplementationOnce(async () => {
        locked = true;
      });
      let unlock!: () => void;
      mockWhenAppUnlocked.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            unlock = () => {
              locked = false;
              resolve();
            };
          }),
      );
      svc.claimCompletion
        .mockResolvedValueOnce({
          result: 'Claimed',
          id: 'expired-lease',
          expires: Date.now() - 1,
        })
        .mockResolvedValueOnce({
          result: 'Claimed',
          id: 'fresh-lease',
          expires: Date.now() + 30_000,
        });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(mockWhenAppUnlocked).toHaveBeenCalledTimes(1);
      expect(nav.pushModal).not.toHaveBeenCalled();

      await act(async () => {
        unlock();
        await jest.runAllTimersAsync();
      });

      expect(svc.recordCompletion).toHaveBeenCalledWith(
        expect.any(String),
        'expired-lease',
        false,
      );
      expect(svc.recordCompletion).toHaveBeenCalledWith(
        expect.any(String),
        'fresh-lease',
        true,
      );
      expect(nav.pushModal).toHaveBeenCalledWith('AppUpdateModal', {
        params: { bundle: false },
        screen: 'WhatsNew',
      });
      expect(svc.refreshUpdateStatus).toHaveBeenCalledTimes(1);
    });

    test('wasCompletionShown throwing during onFinalize transitions to ActionFailed and still schedules background sync', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.wasCompletionShown.mockRejectedValueOnce(
        new Error('completion store read failed'),
      );

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.claimCompletion).not.toHaveBeenCalled();
      expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
    });

    test('first launch shows WhatsNew before committing when featured cards disappear', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        featuredChangelog: { features: [{ title: 'Updates' }] },
      });
      mockOpenFeatured.mockReturnValueOnce(undefined);
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(mockOpenFeatured).toHaveBeenCalledTimes(1);
      expect(nav.pushModal).toHaveBeenCalledWith('AppUpdateModal', {
        params: { bundle: false },
        screen: 'WhatsNew',
      });
      expect(nav.pushModal.mock.invocationCallOrder[0]).toBeLessThan(
        svc.recordCompletion.mock.invocationCallOrder[0],
      );
    });

    test('first manual launch waits for current-version featured refresh before showing WhatsNew', async () => {
      await clearWhatsNewShown();
      // isFirstLaunchAfterUpdated returns true when status !== done
      // and APP_VERSION >= latestVersion
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0', // same as platformEnv.version
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      let finishRefresh!: () => void;
      svc.refreshCurrentFeaturedChangelog.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finishRefresh = resolve;
        }),
      );

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.refreshCurrentFeaturedChangelog).toHaveBeenCalledTimes(1);
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();

      await act(async () => {
        finishRefresh();
        await jest.runAllTimersAsync();
      });

      expect(nav.pushModal).toHaveBeenCalledWith('AppUpdateModal', {
        params: { bundle: false },
        screen: 'WhatsNew',
      });
      expect(svc.refreshUpdateStatus).toHaveBeenCalled();
    });

    test.each(['replacement', 'lock'])(
      'rechecks WhatsNew after %s during refresh and resumes only after unlock',
      async (change) => {
        await clearWhatsNewShown();
        // isFirstLaunchAfterUpdated returns true when status !== done
        // and APP_VERSION >= latestVersion
        setAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '1.0.0', // same as platformEnv.version
          updateStrategy: EUpdateStrategy.manual,
        });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        let finishRefresh!: () => void;
        svc.refreshCurrentFeaturedChangelog.mockReturnValueOnce(
          new Promise<void>((resolve) => {
            finishRefresh = resolve;
          }),
        );

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });

        expect(svc.refreshCurrentFeaturedChangelog).toHaveBeenCalledTimes(1);
        expect(nav.pushModal).not.toHaveBeenCalled();
        expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();

        if (change === 'replacement')
          setAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
        else {
          svc.isAppLocked.mockResolvedValue(true);
          mockWhenAppUnlocked.mockImplementationOnce(
            () =>
              new Promise<void>((resolve) => {
                finishRefresh = resolve;
              }),
          );
        }
        await act(async () => {
          finishRefresh();
          await jest.runAllTimersAsync();
        });

        expect(nav.pushModal).not.toHaveBeenCalled();
        expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
        if (change !== 'replacement') {
          svc.isAppLocked.mockResolvedValue(false);
          await act(async () => {
            finishRefresh();
            await jest.runAllTimersAsync();
          });
          expect(nav.pushModal).toHaveBeenCalledTimes(1);
          expect(svc.refreshUpdateStatus).toHaveBeenCalledTimes(1);
        }
      },
    );

    test('unmount before the queued changelog leaves its activation available', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      const hooks = requireFreshHooks();
      const owner = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await Promise.resolve();
      });
      expect(svc.refreshCurrentFeaturedChangelog).toHaveBeenCalled();
      owner.unmount();
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
      expect(nav.pushModal).not.toHaveBeenCalled();
      const next = requireFreshHooks();
      renderHook(() => next.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(nav.pushModal).toHaveBeenCalledTimes(1);
    });

    test('first manual hot-update launch shows WhatsNew without refreshing full-release cards', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        jsBundleVersion: '1',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.refreshCurrentFeaturedChangelog).not.toHaveBeenCalled();
      expect(nav.pushModal).toHaveBeenCalledWith('AppUpdateModal', {
        params: { bundle: true },
        screen: 'WhatsNew',
      });
      expect(svc.refreshUpdateStatus).toHaveBeenCalled();
    });

    test('softwareUpdateResult success re-emits the persisted attemptId from the pre-install softwareUpdateStarted', async () => {
      // Regression: before currentUpdateAttemptId was persisted, this
      // post-relaunch event would generate a fresh UUID via
      // buildSoftwareUpdateParams's `attemptId ?? generateUUID()`
      // fallback, breaking per-attempt funnel correlation against the
      // original softwareUpdateStarted event.
      const persistedId = 'attempt-uuid-from-pre-install';
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
        currentUpdateAttemptId: persistedId,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      const resultCalls = (
        defaultLogger.app.appUpdate.softwareUpdateResult as jest.Mock
      ).mock.calls;
      expect(resultCalls.length).toBeGreaterThan(0);
      const successCall = resultCalls.find((c) => c[0]?.status === 'success');
      expect(successCall).toBeDefined();
      expect(successCall?.[0]?.attemptId).toBe(persistedId);
    });

    // ----- OK-58962: DApp-summoned extension surfaces stand down -----
    //
    // These pin the load-bearing half of the fix: the gate must DEFER, not
    // skip. Everything in the first-launch block is one-shot — the
    // softwareUpdateResult analytics event, the whatsNew marker, and the
    // refreshUpdateStatus reset that flips status to `done` and makes
    // isFirstLaunchAfterUpdated false forever. Consuming any of it on a
    // surface that shows nothing retires the changelog for every later
    // surface, and nothing in the type system stops a future edit from
    // moving the guard below one of them.
    describe('DApp-summoned surfaces defer the post-update block', () => {
      // Shared assertion: the branch was entered, and nothing one-shot burned.
      function expectDeferredNotConsumed() {
        expect(svc.refreshUpdateStatus).not.toHaveBeenCalled();
        const successCall = (
          defaultLogger.app.appUpdate.softwareUpdateResult as jest.Mock
        ).mock.calls.find((c) => c[0]?.status === 'success');
        expect(successCall).toBeUndefined();
      }

      function setFirstLaunchAfterUpdate() {
        setAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '1.0.0', // same as platformEnv.version
          updateStrategy: EUpdateStrategy.manual,
        });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      }

      async function runFirstLaunchDispatch() {
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
      }

      test('standalone window defers without consuming the one-shot state', async () => {
        mockPlatformEnv.isExtensionUiStandaloneWindow = true;
        setFirstLaunchAfterUpdate();

        await runFirstLaunchDispatch();

        expectDeferredNotConsumed();
        // Decided unconditionally from the surface — no bg round trip.
        expect(dappSvc.hasPendingDappRequest).not.toHaveBeenCalled();
      });

      test('side panel hosting a DApp approval defers', async () => {
        mockPlatformEnv.isExtensionUiSidePanel = true;
        dappSvc.hasPendingDappRequest.mockResolvedValue(true);
        setFirstLaunchAfterUpdate();

        await runFirstLaunchDispatch();

        expectDeferredNotConsumed();
      });

      test('side panel hosting a Keyless hand-off defers without asking bg', async () => {
        // The Keyless / OneKey-ID flow page-loads a panel purely to host its
        // approval but never goes through ServiceDApp.openModal, so the bg
        // flag stays false — the panel's own pushed-modal state is the only
        // signal, and it is set before React renders.
        mockPlatformEnv.isExtensionUiSidePanel = true;
        sidePanelUiState.hasReceivedPushedModal = true;
        dappSvc.hasPendingDappRequest.mockResolvedValue(false);
        setFirstLaunchAfterUpdate();

        await runFirstLaunchDispatch();

        expectDeferredNotConsumed();
        expect(dappSvc.hasPendingDappRequest).not.toHaveBeenCalled();
      });

      test('idle side panel does NOT defer — the block still runs', async () => {
        mockPlatformEnv.isExtensionUiSidePanel = true;
        dappSvc.hasPendingDappRequest.mockResolvedValue(false);
        setFirstLaunchAfterUpdate();

        await runFirstLaunchDispatch();

        expect(dappSvc.hasPendingDappRequest).toHaveBeenCalled();
        expect(svc.refreshUpdateStatus).toHaveBeenCalled();
      });

      test('non-extension platforms are untouched and never reach the bridge', async () => {
        setFirstLaunchAfterUpdate();

        await runFirstLaunchDispatch();

        expect(dappSvc.hasPendingDappRequest).not.toHaveBeenCalled();
        expect(svc.refreshUpdateStatus).toHaveBeenCalled();
      });
    });

    test('isFirstLaunchAfterUpdated + seamless → no WhatsNew dialog', async () => {
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.refreshUpdateStatus).toHaveBeenCalled();
      // pushFullModal for WhatsNew should NOT be called for seamless
      expect(nav.pushFullModal).not.toHaveBeenCalled();
    });

    test('isFirstLaunchAfterUpdated + isRollbackTarget → no WhatsNew dialog even with manual strategy', async () => {
      await clearWhatsNewShown();
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        jsBundleVersion: '1',
        isRollbackTarget: true,
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.refreshUpdateStatus).toHaveBeenCalled();
      expect(nav.pushModal).not.toHaveBeenCalledWith('AppUpdateModal', {
        screen: 'WhatsNew',
      });
    });

    test('hook returns pre-hydration placeholder but service returns post-update state → dialog still fires on the same launch', async () => {
      // Regression for jotai persist hydration race in
      // AppUpdateForeground.tsx: the first-launch dispatch effect has
      // empty deps and runs exactly once per app lifecycle (gated by
      // didRunFirstLaunchDispatch). If it reads the React-hook snapshot
      // and that snapshot is still the initial-value placeholder
      // (status: done, latestVersion: '0.0.0') because per-key MMKV
      // hydration hasn't propagated yet, isFirstLaunchAfterUpdated()
      // returns false and the post-update "what's new" dialog gets
      // deferred to the *next* cold launch — exactly the user-visible
      // bug. Reading the authoritative state via getUpdateInfo() removes
      // the dependency on hydration timing.

      // Simulate the hook still showing the pre-hydration placeholder.
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '0.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      // ...but the persisted (authoritative) state via the service shows
      // a completed update waiting for the post-update dialog.
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.notify,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      // Proves the dispatch entered the isFirstLaunchAfterUpdated branch
      // even though the React-hook value would have failed the check.
      expect(svc.refreshUpdateStatus).toHaveBeenCalled();
    });
  });

  test('cold desktop ready state restores the quit installer before dispatch', async () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app.exe',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.exe',
      },
    });
    const hooks = requireFreshHooks();
    const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
    await act(async () => {
      await jest.runAllTimersAsync();
    });
    expect(svc.readyToInstall).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  test.each([EUpdateStrategy.manual, EUpdateStrategy.force])(
    'automatic download event respects desktop release strategy %s',
    async (strategy) => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        updateStrategy: strategy,
        downloadUrl: 'https://cdn.onekey.so/app.exe',
      });
      const hooks = requireFreshHooks();
      const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      svc.downloadPackage.mockClear();
      await act(async () => {
        appEventBus.emitToSelf({
          type: EAppEventBusNames.StartAutoDownloadUpdate,
          payload: {
            decision: 'autoDownloadEnabled',
            intent: updateIntent(mockAtomHolder.value),
          },
        });
        await Promise.resolve();
      });
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      hook.unmount();
    },
  );

  // ----- C5. fetchUpdateInfo result handling -----
  describe('fetchUpdateInfo result handling', () => {
    test('seamless restart failure shows an error and removes the UI listener on unmount', async () => {
      setAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: {
          downloadUrl: 'https://cdn.onekey.so/bundle.zip',
          signature: 'signature',
          sha256: 'sha256',
        },
      });
      bundleUpd.installBundle.mockResolvedValue(undefined);
      const hooks = requireFreshHooks();
      const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
        appEventBus.emitToSelf({
          type: EAppEventBusNames.BundleUpdateRestartFailed,
          payload: undefined,
        });
      });
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(mockToastError).toHaveBeenCalledWith({
        title: ETranslations.global_update_failed,
      });
      expect(mockAtomHolder.value.status).toBe(EAppUpdateStatus.ready);

      hook.unmount();
      appEventBus.emitToSelf({
        type: EAppEventBusNames.BundleUpdateRestartFailed,
        payload: undefined,
      });
      expect(mockToastError).toHaveBeenCalledTimes(1);
    });

    test('startup uses the reconciled JS bundle state instead of installing a stale ready snapshot', async () => {
      setAtom({
        latestVersion: '1.0.0',
        jsBundleVersion: '24910529',
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.seamless,
        downloadedEvent: {
          downloadUrl: '/tmp/missing-bundle.zip',
          signature: 'signature',
          sha256: 'sha256',
        },
      });
      svc.reconcileAppShellPackage.mockImplementation(async () => {
        setAtom({
          latestVersion: '1.0.0',
          jsBundleVersion: '24910529',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.seamless,
        });
        return mockAtomHolder.value;
      });
      svc.fetchAppUpdateInfo.mockImplementation(() =>
        Promise.resolve(mockAtomHolder.value),
      );
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(svc.reconcileAppShellPackage).toHaveBeenCalledWith();
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
      expect(svc.downloadPackage).toHaveBeenCalled();
    });

    test('status=done + needUpdate + auto strategy → auto downloads', async () => {
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      // fetchAppUpdateInfo returns data indicating an update is needed
      svc.fetchAppUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.silent,
        status: EAppUpdateStatus.notify,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      // Allow promises to resolve
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      // checkForUpdates calls fetchAppUpdateInfo, then auto strategy → downloadPackage
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
    });

    test('status=done + jsBundleRollback + seamless → auto downloads', async () => {
      // platformEnv.version='1.0.0', bundleVersion='1' (from mock defaults)
      // Remote returns same app version but LOWER bundleVersion → rollback
      // shouldUpdate=false but isRollback=true → seamless auto-download
      mockPlatformEnv.bundleVersion = '5';
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      const rollback = {
        latestVersion: '1.0.0',
        jsBundleVersion: '3',
        updateStrategy: EUpdateStrategy.seamless,
        status: EAppUpdateStatus.notify,
      };
      svc.fetchAppUpdateInfo.mockImplementation(async () => {
        svc.getUpdateInfo.mockResolvedValue(rollback);
        return rollback;
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      expect(svc.downloadPackage).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(String),
        true,
      );
      mockPlatformEnv.bundleVersion = '1';
    });

    test('jsBundleRollback + manual strategy → still auto downloads (ignores strategy)', async () => {
      // Rollback is a corrective action — always auto-downloads
      // regardless of server-returned strategy.
      mockPlatformEnv.bundleVersion = '5';
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      const rollback = {
        latestVersion: '1.0.0',
        jsBundleVersion: '3',
        updateStrategy: EUpdateStrategy.manual,
        status: EAppUpdateStatus.notify,
      };
      svc.fetchAppUpdateInfo.mockImplementation(async () => {
        svc.getUpdateInfo.mockResolvedValue(rollback);
        return rollback;
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      expect(svc.downloadPackage).toHaveBeenCalled();
      mockPlatformEnv.bundleVersion = '1';
    });

    test('jsBundleRollback + force strategy → still auto downloads (ignores strategy)', async () => {
      mockPlatformEnv.bundleVersion = '5';
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      const rollback = {
        latestVersion: '1.0.0',
        jsBundleVersion: '3',
        updateStrategy: EUpdateStrategy.force,
        status: EAppUpdateStatus.notify,
      };
      svc.fetchAppUpdateInfo.mockImplementation(async () => {
        svc.getUpdateInfo.mockResolvedValue(rollback);
        return rollback;
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      expect(svc.downloadPackage).toHaveBeenCalled();
      mockPlatformEnv.bundleVersion = '1';
    });

    test('jsBundleRollback + seamless + downloadPackageFailed → does NOT re-download', async () => {
      // Simulates: previous rollback download failed, app restarts.
      // fetchAppUpdateInfo keeps failed status (same target), so rollback
      // auto-download must NOT trigger again to avoid retry loops.
      mockPlatformEnv.bundleVersion = '5';
      setAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '3',
        updateStrategy: EUpdateStrategy.seamless,
        status: EAppUpdateStatus.downloadPackageFailed,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      mockPlatformEnv.bundleVersion = '1';
    });

    test('jsBundleRollback + seamless + verifyPackageFailed → does NOT re-download', async () => {
      mockPlatformEnv.bundleVersion = '5';
      setAtom({
        status: EAppUpdateStatus.verifyPackageFailed,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '3',
        updateStrategy: EUpdateStrategy.seamless,
        status: EAppUpdateStatus.verifyPackageFailed,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      mockPlatformEnv.bundleVersion = '1';
    });

    test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
      'non-retryable failed auto upgrade (%s) does NOT loop re-downloading on cold start',
      async (strategy) => {
        setAtom({
          status: EAppUpdateStatus.verifyPackageFailed,
          latestVersion: '1.0.0',
          jsBundleVersion: '9',
          updateStrategy: strategy,
          updateError: {
            code: EUpdateErrorCode.securityRejected,
            step: 'verifyPackage',
          },
        });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
          jest.runAllTimers();
        });

        expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
        expect(svc.downloadPackage).not.toHaveBeenCalled();
      },
    );

    test('opens the forced preview when a verified native bundle becomes mandatory', async () => {
      mockPlatformEnv.isNative = true;
      setAtom({ status: EAppUpdateStatus.done });
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      const hooks = requireFreshHooks();
      const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      nav.pushFullModal.mockClear();
      setAtom({
        status: EAppUpdateStatus.ready,
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.force,
        readyAt: Date.now(),
      });
      await act(async () => {
        appEventBus.emitToSelf({
          type: EAppEventBusNames.StartAutoDownloadUpdate,
          payload: {
            decision: 'jsBundleUpgrade',
            intent: updateIntent(mockAtomHolder.value),
            promptForce: true,
          },
        });
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({
          screen: 'UpdatePreview',
          params: expect.objectContaining({ isForceUpdate: true }),
        }),
      );
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      hook.unmount();
    });

    test.each(['desktop', 'extension', 'sidePanel'])(
      'mid-session periodic sync promptForce event opens mandatory force update preview on %s',
      async (surface) => {
        mockPlatformEnv.isDesktop = surface === 'desktop';
        mockPlatformEnv.isExtension = surface !== 'desktop';
        mockPlatformEnv.isExtensionUiSidePanel = surface === 'sidePanel';
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        nav.pushFullModal.mockClear();

        setAtom({
          status: EAppUpdateStatus.notify,
          latestVersion: '3.0.0',
          updateStrategy: EUpdateStrategy.force,
          downloadUrl: 'https://cdn.onekey.so/app-3.0.0.dmg',
        });
        await act(async () => {
          appEventBus.emitToSelf({
            type: EAppEventBusNames.StartAutoDownloadUpdate,
            payload: {
              decision: 'appShellUpdate',
              intent: updateIntent(mockAtomHolder.value),
              promptForce: true,
            },
          });
          await jest.runAllTimersAsync();
        });

        expect(nav.pushFullModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({
            screen: 'UpdatePreview',
            params: expect.objectContaining({
              latestVersion: '3.0.0',
              isForceUpdate: true,
            }),
          }),
        );
        hook.unmount();
      },
    );

    test.each(['desktop', 'extension'])(
      'rejects stale promptForce when status already left notify or intent changed before scheduled navigation on %s',
      async (surface) => {
        mockPlatformEnv.isDesktop = surface === 'desktop';
        mockPlatformEnv.isExtension = surface === 'extension';
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        const hook = renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        nav.pushFullModal.mockClear();

        // Case 1: status is already downloadPackage when promptForce arrives
        const activeDownload = {
          status: EAppUpdateStatus.downloadPackage,
          latestVersion: '3.0.0',
          updateAt: 0,
          updateStrategy: EUpdateStrategy.force,
          downloadUrl: 'https://cdn.onekey.so/app-3.0.0.dmg',
        };
        setAtom(activeDownload);
        await act(async () => {
          appEventBus.emitToSelf({
            type: EAppEventBusNames.StartAutoDownloadUpdate,
            payload: {
              decision: 'appShellUpdate',
              intent: updateIntent({
                ...activeDownload,
                status: EAppUpdateStatus.notify,
              }),
              promptForce: true,
            },
          });
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();

        // Case 2: status was notify at dispatch, but moved to downloadPackage before scheduled UI callback runs
        const notifySnap = {
          status: EAppUpdateStatus.notify,
          latestVersion: '3.0.0',
          updateAt: 0,
          updateStrategy: EUpdateStrategy.force,
          downloadUrl: 'https://cdn.onekey.so/app-3.0.0.dmg',
        };
        setAtom(notifySnap);
        svc.getUpdateInfo
          .mockResolvedValueOnce(notifySnap)
          .mockResolvedValueOnce({
            ...notifySnap,
            status: EAppUpdateStatus.downloadPackage,
            currentUpdateAttemptId: 'started-meanwhile',
          });
        await act(async () => {
          appEventBus.emitToSelf({
            type: EAppEventBusNames.StartAutoDownloadUpdate,
            payload: {
              decision: 'appShellUpdate',
              intent: updateIntent(notifySnap),
              promptForce: true,
            },
          });
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();
        hook.unmount();
      },
    );

    test('web-only useAppUpdateInfo toUpdatePreviewPage activates waiting Service Worker and reloads', async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const webOnly = require('./index.web-only') as {
        useAppUpdateInfo: () => { toUpdatePreviewPage: () => void };
      };
      const postMessage = jest.fn();
      const update = jest.fn(async () => undefined);
      let onControllerChange: (() => void) | undefined;
      const originalSw = Object.getOwnPropertyDescriptor(
        globalThis.navigator,
        'serviceWorker',
      );
      Object.defineProperty(globalThis.navigator, 'serviceWorker', {
        configurable: true,
        value: {
          getRegistration: jest.fn(async () => ({
            update,
            waiting: { postMessage },
          })),
          addEventListener: jest.fn((event: string, cb: () => void) => {
            if (event === 'controllerchange') onControllerChange = cb;
          }),
        },
      });
      try {
        const hook = renderHook(() => webOnly.useAppUpdateInfo());
        await act(async () => {
          hook.result.current.toUpdatePreviewPage();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(update).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
        onControllerChange?.();
        hook.unmount();
      } finally {
        if (originalSw) {
          Object.defineProperty(
            globalThis.navigator,
            'serviceWorker',
            originalSw,
          );
        } else {
          delete (globalThis.navigator as { serviceWorker?: unknown })
            .serviceWorker;
        }
      }
    });

    test('a late mandatory release does not open a preview in a closed window', async () => {
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      let resolve!: (info: Record<string, unknown>) => void;
      svc.fetchAppUpdateInfo.mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      );
      const hooks = requireFreshHooks();
      const owner = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
      owner.unmount();
      await act(async () => {
        resolve({
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.force,
          status: EAppUpdateStatus.notify,
        });
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).not.toHaveBeenCalled();
    });

    test.each([undefined, 'https://apps.apple.com/app/id123'])(
      'forced release opens preview for store %s',
      async (storeUrl) => {
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        const release = {
          storeUrl,
          latestVersion: '2.0.0',
          updateStrategy: EUpdateStrategy.force,
          status: EAppUpdateStatus.notify,
        };
        svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
          setAtom(release);
          return release;
        });

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        await act(async () => {
          await Promise.resolve();
          await Promise.resolve();
          jest.runAllTimers();
        });

        expect(nav.pushFullModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({
            screen: 'UpdatePreview',
            params: expect.objectContaining({
              latestVersion: '2.0.0',
              isForceUpdate: true,
            }),
          }),
        );
      },
    );

    const cachedForce = {
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.force,
      sha256: 'a'.repeat(64),
    };

    test.each([
      ['same release', {}, '2.0.0'],
      ['new version', { latestVersion: '3.0.0' }, '3.0.0'],
      ['new digest', { sha256: 'b'.repeat(64) }, '2.0.0'],
      ['new store', { storeUrl: 'https://apps.apple.com/app/id123' }, '2.0.0'],
      ['withdrawn', { status: EAppUpdateStatus.done }, undefined],
      ['relaxed', { updateStrategy: EUpdateStrategy.manual }, undefined],
    ] as const)(
      'only the current force prompt opens when startup refresh wins navigation (%s)',
      async (_change, patch, expected) => {
        mockPlatformEnv.isDesktop = true;
        setAtom(cachedForce);
        const fresh = { ...cachedForce, ...patch };
        svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
          setAtom(fresh);
          return fresh;
        });

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });

        expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
        expect(nav.pushFullModal).toHaveBeenCalledTimes(expected ? 1 : 0);
        if (expected) {
          expect(nav.pushFullModal).toHaveBeenCalledWith(
            'AppUpdateModal',
            expect.objectContaining({
              screen: 'UpdatePreview',
              params: expect.objectContaining({
                latestVersion: expected,
                isForceUpdate: true,
              }),
            }),
          );
        }
        expect(mockDialogShow).not.toHaveBeenCalled();
      },
    );

    test.each([
      ['new digest', { sha256: 'b'.repeat(64) }, 1],
      ['new store', { storeUrl: 'https://apps.apple.com/app/id123' }, 1],
      ['withdrawn', { status: EAppUpdateStatus.done }, 0],
      ['relaxed', { updateStrategy: EUpdateStrategy.manual }, 0],
    ] as const)(
      'locked startup revalidates a same-version mandatory refresh after unlock (%s)',
      async (_change, patch, count) => {
        mockPlatformEnv.isDesktop = true;
        setAtom(cachedForce);
        const fresh = { ...cachedForce, ...patch };
        const refresh = Promise.withResolvers<typeof fresh>();
        const unlock = Promise.withResolvers<void>();
        svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
        const hooks = requireFreshHooks();
        mockWhenAppUnlocked.mockImplementationOnce(() => unlock.promise);
        const { rerender } = renderHook(() =>
          hooks.useAppUpdateInfo(false, true),
        );
        await act(async () => jest.runAllTimersAsync());
        expect(mockWhenAppUnlocked).toHaveBeenCalled();
        await act(async () => {
          setAtom(fresh);
          refresh.resolve(fresh);
          rerender();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();
        await act(async () => {
          unlock.resolve();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).toHaveBeenCalledTimes(count);
        if (count) {
          expect(nav.pushFullModal).toHaveBeenCalledWith(
            'AppUpdateModal',
            expect.objectContaining({
              screen: 'UpdatePreview',
              params: expect.objectContaining({
                latestVersion: fresh.latestVersion,
                isForceUpdate: true,
              }),
            }),
          );
        }
        expect(mockGuideBlockers.size).toBe(0);
      },
    );

    test.each([
      ['same', {}],
      ['cached ready', {}],
      ['newly ready', { status: EAppUpdateStatus.ready }],
      ['digest', { sha256: 'b'.repeat(64) }],
      ['new', { latestVersion: '3.0.0' }],
      ['cancel', { status: EAppUpdateStatus.done }],
      ['control', {}],
    ] as const)(
      'cached force after a presentation read failure and successful refresh (%s)',
      async (mode, patch) => {
        mockPlatformEnv.isDesktop = true;
        const cached =
          mode === 'cached ready'
            ? { ...cachedForce, status: EAppUpdateStatus.ready }
            : cachedForce;
        setAtom(cached);
        const refresh = Promise.withResolvers<typeof cachedForce>();
        svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
        const hooks = requireFreshHooks();
        const details = jest.requireMock<
          typeof import('./openDesktopUpdateDetails')
        >('./openDesktopUpdateDetails');
        if (mode !== 'control') {
          jest
            .mocked(details.closeDesktopUpdateDetails)
            .mockImplementationOnce(async () => {
              svc.getUpdateInfo.mockRejectedValueOnce(
                new Error('transient read failed'),
              );
            });
        }
        const { rerender } = renderHook(() =>
          hooks.useAppUpdateInfo(false, true),
        );
        await act(async () => jest.runAllTimersAsync());
        expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
        expect(nav.pushFullModal).toHaveBeenCalledTimes(
          mode === 'control' ? 1 : 0,
        );
        const fresh = { ...cached, ...patch };
        await act(async () => {
          setAtom(fresh);
          refresh.resolve(fresh);
          rerender();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).toHaveBeenCalledTimes(
          mode === 'cancel' ? 0 : 1,
        );
      },
    );
    test.each([
      ['same', {}],
      ['new', { latestVersion: '3.0.0' }],
      ['cancel', { status: EAppUpdateStatus.done }],
    ] as const)(
      'locked observer follows the live mandatory version (%s)',
      async (mode, patch) => {
        mockPlatformEnv.isDesktop = true;
        const optional = {
          ...cachedForce,
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'https://example.com/OneKey.dmg',
        };
        setAtom(optional);
        const refresh = Promise.withResolvers<typeof cachedForce>();
        svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
        const hooks = requireFreshHooks();
        const { rerender } = renderHook(() =>
          hooks.useAppUpdateInfo(false, true),
        );
        await act(async () => jest.runAllTimersAsync());
        nav.pushFullModal.mockClear();
        const unlock = Promise.withResolvers<void>();
        mockWhenAppUnlocked.mockImplementation(() => unlock.promise);
        const mandatory = {
          ...optional,
          updateStrategy: EUpdateStrategy.force,
        };
        await act(async () => {
          setAtom(mandatory);
          rerender();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();
        const fresh = { ...mandatory, ...patch };
        await act(async () => {
          setAtom(fresh);
          rerender();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();
        await act(async () => {
          unlock.resolve();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).toHaveBeenCalledTimes(
          mode === 'cancel' ? 0 : 1,
        );
      },
    );
    test.each(['optional', 'done', 'mandatory'])(
      'manual check publishes a mandatory update while locked (%s)',
      async (mode) => {
        mockPlatformEnv.isDesktop = true;
        const first = {
          ...cachedForce,
          downloadUrl: 'https://example.com/OneKey.dmg',
          status:
            mode === 'done' ? EAppUpdateStatus.done : EAppUpdateStatus.notify,
          updateStrategy:
            mode === 'mandatory'
              ? EUpdateStrategy.force
              : EUpdateStrategy.manual,
        };
        setAtom(first);
        const {
          useAppUpdateForegroundEffects,
          __resetAppUpdateForegroundForTests,
        } = jest.requireActual<typeof import('./AppUpdateForeground')>(
          './AppUpdateForeground',
        );
        const { useDesktopUpdateMenu } = jest.requireActual<
          typeof import('./useDesktopUpdateMenu.desktop')
        >('./useDesktopUpdateMenu.desktop');
        const { appIsLocked } = jest.requireMock<
          typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock')
        >('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
        const unlock = Promise.withResolvers<void>();
        const refresh = Promise.withResolvers<typeof cachedForce>();
        const user = Promise.withResolvers<typeof cachedForce>();
        if (mode === 'done')
          svc.fetchAppUpdateInfo.mockResolvedValueOnce(mockAtomHolder.value);
        else svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
        svc.fetchAppUpdateInfoByManual.mockReturnValueOnce(user.promise);
        __resetAppUpdateForegroundForTests();
        const { result, rerender } = renderHook(() => {
          useAppUpdateForegroundEffects(true);
          return useDesktopUpdateMenu();
        });
        let done: Promise<void> | undefined;
        if (mode === 'mandatory') {
          mockWhenAppUnlocked.mockImplementation(() => unlock.promise);
          done = result.current();
        }
        await act(async () => jest.runAllTimersAsync());
        nav.pushFullModal.mockClear();
        if (mode !== 'mandatory') done = result.current();
        await act(async () => jest.runAllTimersAsync());
        expect(svc.fetchAppUpdateInfoByManual).toHaveBeenCalledTimes(1);
        jest.mocked(appIsLocked.get).mockResolvedValue(true);
        mockWhenAppUnlocked.mockImplementation(() => unlock.promise);
        const fresh = {
          ...cachedForce,
          downloadUrl: 'https://example.com/OneKey3.dmg',
          latestVersion: '3.0.0',
        };
        await act(async () => {
          setAtom(fresh);
          user.resolve(fresh);
          rerender();
          await jest.runAllTimersAsync();
          await done;
        });
        expect(nav.pushFullModal).not.toHaveBeenCalled();
        jest.mocked(appIsLocked.get).mockResolvedValue(false);
        await act(async () => {
          unlock.resolve();
          rerender();
          await jest.runAllTimersAsync();
        });
        expect(nav.pushFullModal).toHaveBeenCalledTimes(1);
        expect(nav.pushFullModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({
            params: expect.objectContaining({
              latestVersion: fresh.latestVersion,
              isForceUpdate: true,
            }),
          }),
        );
      },
    );

    test.each(['observer', 'assessment', 'failed handoff'])(
      'desktop promotion presents one locked surface with featured notes (%s first)',
      async (first) => {
        mockPlatformEnv.isDesktop = true;
        const optional = {
          ...cachedForce,
          updateStrategy: EUpdateStrategy.manual,
          downloadUrl: 'https://example.com/update.dmg',
        };
        const mandatory = {
          ...optional,
          updateStrategy: EUpdateStrategy.force,
          featuredChangelog: { features: [{ title: 'Updates' }] },
        };
        setAtom(optional);
        const refresh = Promise.withResolvers<typeof mandatory>();
        svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
        mockOpenFeatured.mockReturnValue({});
        const hooks = requireFreshHooks();
        const { rerender } = renderHook(() =>
          hooks.useAppUpdateInfo(false, true),
        );
        await act(async () => jest.runAllTimersAsync());
        expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
        const details = jest.requireMock<
          typeof import('./openDesktopUpdateDetails')
        >('./openDesktopUpdateDetails');
        jest
          .mocked(details.isDesktopUpdateDetailsOpen)
          .mockReturnValueOnce(true);
        jest.mocked(details.closeDesktopUpdateDetails).mockClear();
        setAtom(mandatory);
        if (first === 'failed handoff') {
          svc.getUpdateInfo.mockRejectedValueOnce(new Error('read failed'));
        }
        if (first !== 'assessment') await act(async () => rerender());
        await act(async () => {
          refresh.resolve(mandatory);
          await jest.runAllTimersAsync();
        });
        if (first === 'assessment') await act(async () => rerender());
        await act(async () => jest.runAllTimersAsync());
        expect(
          nav.pushFullModal.mock.calls.length +
            mockOpenFeatured.mock.calls.length,
        ).toBe(1);
        expect(mockOpenFeatured).toHaveBeenCalledTimes(
          first === 'observer' ? 0 : 1,
        );
        expect(details.closeDesktopUpdateDetails).toHaveBeenCalled();
        mockOpenFeatured.mockReset();
      },
    );

    test('a ready force prompt can be replaced during startup background sync', async () => {
      mockPlatformEnv.isNative = true;
      setAtom({ ...cachedForce, status: EAppUpdateStatus.ready });
      const fresh = { ...cachedForce, latestVersion: '3.0.0' };
      svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
        setAtom(fresh);
        return fresh;
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(nav.pushFullModal).toHaveBeenCalledTimes(1);
      expect(nav.pushFullModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({
          params: expect.objectContaining({
            latestVersion: '3.0.0',
            isForceUpdate: true,
          }),
        }),
      );
    });

    test('an already visible force page follows the new release without a second push', async () => {
      setAtom(cachedForce);
      let refresh!: () => void;
      svc.fetchAppUpdateInfo.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            refresh = () => {
              const fresh = { ...cachedForce, latestVersion: '3.0.0' };
              setAtom(fresh);
              resolve(fresh);
            };
          }),
      );
      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).toHaveBeenCalledTimes(1);

      await act(async () => {
        refresh();
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).toHaveBeenCalledTimes(1);
    });

    test.each([true, false])(
      'force preview skips its fallback only if the featured dialog opens (%s)',
      async (opened) => {
        setAtom({
          ...cachedForce,
          featuredChangelog: { features: [{ title: 'Updates' }] },
        });
        svc.fetchAppUpdateInfo.mockResolvedValueOnce(mockAtomHolder.value);
        mockOpenFeatured.mockReturnValueOnce(opened ? {} : undefined);
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(mockOpenFeatured).toHaveBeenCalledTimes(1);
        expect(nav.pushFullModal).toHaveBeenCalledTimes(opened ? 0 : 1);
      },
    );

    test.each(['UpdatePreview', 'WhatsNew'] as const)(
      'manual %s falls back when featured cards disappear during lazy loading',
      async (screen) => {
        setAtom({
          ...cachedForce,
          featuredChangelog: { features: [{ title: 'Updates' }] },
        });
        mockOpenFeatured.mockReturnValueOnce(undefined);
        const hooks = requireFreshHooks();
        const { result } = renderHook(() => hooks.useAppUpdateInfo());
        await act(async () => {
          if (screen === 'UpdatePreview') result.current.toUpdatePreviewPage();
          else result.current.onViewReleaseInfo();
          await jest.runAllTimersAsync();
        });
        expect(mockOpenFeatured).toHaveBeenCalledTimes(1);
        expect(nav.pushModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({ screen }),
        );
      },
    );

    test.each(['withdrawn', 'relaxed', 'replaced', 'progress'] as const)(
      'revalidates the cold-start force prompt after the release is %s',
      async (change) => {
        mockPlatformEnv.isNative = true;
        const release = {
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.force,
          sha256: 'a'.repeat(64),
        };
        svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
          setAtom(release);
          return release;
        });
        const original = svc.runUpdateStep;
        let intercepted = false;
        svc.runUpdateStep = async (
          message: Parameters<ReturnType<typeof createCommandHost>>[0],
        ) => {
          const reply = await original(message);
          if (reply.method === 'onShowForced') {
            intercepted = true;
            if (change === 'withdrawn')
              setAtom({ ...release, status: EAppUpdateStatus.done });
            if (change === 'relaxed')
              setAtom({ ...release, updateStrategy: EUpdateStrategy.manual });
            if (change === 'replaced')
              setAtom({ ...release, sha256: 'b'.repeat(64) });
            if (change === 'progress')
              setAtom({
                ...release,
                status: EAppUpdateStatus.downloadPackage,
                currentUpdateAttemptId: 'new-attempt',
              });
          }
          return reply;
        };
        try {
          const hooks = requireFreshHooks();
          renderHook(() => hooks.useAppUpdateInfo(false, true));
          await act(async () => {
            await jest.runAllTimersAsync();
          });
          expect(intercepted).toBe(true);
          expect(nav.pushFullModal).toHaveBeenCalledTimes(
            change === 'progress' ? 1 : 0,
          );
        } finally {
          svc.runUpdateStep = original;
        }
      },
    );

    test.each([
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadPackageFailed,
    ])(
      'a force release found during desktop silent resume from %s opens the force preview',
      async (status) => {
        svc.shouldResumeStalledDownload.mockResolvedValueOnce(
          'downloadPackage',
        );
        mockPlatformEnv.isDesktop = true;
        setAtom({
          latestVersion: '2.0.0',
          status,
          updateError:
            status === EAppUpdateStatus.downloadPackageFailed
              ? { code: EUpdateErrorCode.timeout, step: 'download' }
              : undefined,
          updateStrategy: EUpdateStrategy.silent,
        });
        svc.verifyDesktopAppShellBeforeDownload.mockImplementationOnce(
          async () => {
            setAtom({
              latestVersion: '2.1.0',
              status: EAppUpdateStatus.notify,
              updateStrategy: EUpdateStrategy.force,
            });
            return { allowed: false, forceUpdateVersion: '2.1.0' };
          },
        );

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });

        expect(svc.downloadPackage).not.toHaveBeenCalled();
        expect(nav.pushFullModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({
            screen: 'UpdatePreview',
            params: expect.objectContaining({
              latestVersion: '2.1.0',
              isForceUpdate: true,
            }),
          }),
        );
      },
    );

    test('hydration race + force update: preview opens with the force lock derived from authoritative state, not the stale hook snapshot', async () => {
      // Regression for the jotai persist hydration race (PR #11704). The
      // empty-deps first-launch effect can run while the React-hook snapshot
      // is still the pre-hydration placeholder (status: done, manual). The
      // force-update branch is correctly gated on the authoritative
      // getUpdateInfo() result, but toUpdatePreviewPage must ALSO carry the
      // force semantics from that authoritative state. Otherwise the route
      // opens a mandatory update with isForceUpdate=false and UpdatePreview's
      // usePreventRemove / header lock briefly treat it as dismissible during
      // the hydration window.

      // Hook snapshot is the stale, non-force placeholder...
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '0.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      // ...but the authoritative persisted state is a force update awaiting
      // install (status !== done, latestVersion ahead of APP_VERSION so it is
      // NOT treated as first-launch-after-update).
      svc.getUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.force,
      });
      svc.fetchAppUpdateInfo.mockResolvedValue({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
        updateStrategy: EUpdateStrategy.force,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(nav.pushFullModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({
          screen: 'UpdatePreview',
          params: expect.objectContaining({ isForceUpdate: true }),
        }),
      );
    });

    test('ready + silent package waits for pending-task install', async () => {
      // OK-55397: silent updates no longer pop a "ready" dialog. Once the
      // silent download reaches `ready`, ServiceAppUpdate.readyToInstall has
      // already queued a pending install task (silent is allowed past the
      // strategy gate), which is applied on the next restart; the header /
      // reminder update button offers an immediate restart-install. So the
      // first-launch dispatch must NOT surface any dialog or navigation here.
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.silent,
        latestVersion: '2.0.0',
        downloadedEvent: {
          latestVersion: '2.0.0',
          downloadUrl: 'https://cdn.onekey.so/app-2.0.0.zip',
        },
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });

      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(nav.pushFullModal).not.toHaveBeenCalled();
      expect(svc.processPendingInstallTask).not.toHaveBeenCalled();
    });

    test('update-incomplete event waits for the app to unlock', async () => {
      let resolveUnlock: (() => void) | undefined;
      mockWhenAppUnlocked.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveUnlock = resolve;
          }),
      );
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      setAtom({
        status: EAppUpdateStatus.updateIncomplete,
        latestVersion: '2.0.0',
      });
      act(() => {
        appEventBus.emit(EAppEventBusNames.ShowAppUpdateIncompleteDialog, {
          intent: updateIntent(mockAtomHolder.value),
        });
      });

      expect(mockWhenAppUnlocked).toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();

      await act(async () => {
        resolveUnlock?.();
        await Promise.resolve();
      });
      expect(mockDialogShow).toHaveBeenCalled();
    });

    test.each(['locked', 'release', 'status', 'storeUrl'] as const)(
      'a %s change during the ShowOffer round trip suppresses display and throttle',
      async (change) => {
        mockPlatformEnv.isNative = true;
        setAtom({ status: EAppUpdateStatus.done });
        const release = {
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.manual,
          storeUrl: 'https://apps.apple.com/current',
        };
        svc.getUpdateInfo.mockResolvedValue(release);
        svc.fetchAppUpdateInfo.mockResolvedValue(release);
        const original = svc.runUpdateStep;
        let intercepted = false;
        svc.runUpdateStep = async (
          message: Parameters<ReturnType<typeof createCommandHost>>[0],
        ) => {
          const reply = await original(message);
          if (reply.method === 'onShowOffer') {
            intercepted = true;
            if (change === 'locked') svc.isAppLocked.mockResolvedValue(true);
            if (change === 'release')
              svc.getUpdateInfo.mockResolvedValue({
                ...release,
                latestVersion: '3.0.0',
              });
            if (change === 'status')
              svc.getUpdateInfo.mockResolvedValue({
                ...release,
                status: EAppUpdateStatus.done,
              });
            if (change === 'storeUrl')
              svc.getUpdateInfo.mockResolvedValue({
                ...release,
                storeUrl: 'https://apps.apple.com/other',
              });
          }
          return reply;
        };
        try {
          const hooks = requireFreshHooks();
          renderHook(() => hooks.useAppUpdateInfo(false, true));
          await act(async () => {
            await jest.runAllTimersAsync();
          });
          expect(intercepted).toBe(true);
          expect(mockDialogShow).not.toHaveBeenCalled();
          expect(svc.updateLastDialogShownAt).not.toHaveBeenCalled();
        } finally {
          svc.runUpdateStep = original;
        }
      },
    );

    test.each([
      'before',
      'changed',
      'locked',
      'cancel',
      'success',
      'blocked',
      'reject',
      'unconfirmed',
    ] as const)(
      'store prompt revalidates ownership and hands off only a current URL (%s)',
      async (phase) => {
        mockPlatformEnv.isNative = true;
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        const release = {
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.manual,
          storeUrl: 'https://apps.apple.com/current',
        };
        const replacement = {
          ...release,
          storeUrl: 'https://apps.apple.com/other',
        };
        svc.fetchAppUpdateInfo.mockResolvedValue(release);
        svc.getUpdateInfo.mockResolvedValue(
          phase === 'before' ? replacement : release,
        );
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        const dialog = mockDialogShow.mock.calls.at(-1)?.[0];
        if (phase === 'before') {
          expect(mockDialogShow).not.toHaveBeenCalled();
          return;
        }
        expect(dialog).toBeDefined();
        if (phase === 'changed')
          svc.getUpdateInfo.mockResolvedValue(replacement);
        if (phase === 'locked') svc.isAppLocked.mockResolvedValue(true);
        if (phase === 'unconfirmed')
          mockOpenUrlExternal.mockResolvedValueOnce(undefined);
        if (phase === 'reject')
          mockOpenUrlExternal.mockRejectedValueOnce(new Error('Unavailable'));
        if (phase === 'blocked' || phase === 'success')
          mockOpenUrlExternal.mockResolvedValueOnce(phase === 'success');
        await act(async () => {
          if (phase === 'cancel') dialog.onHeaderCloseButtonPress();
          else dialog.onConfirm();
          await jest.runAllTimersAsync();
        });
        if (['changed', 'locked', 'cancel'].includes(phase))
          expect(mockOpenUrlExternal).not.toHaveBeenCalled();
        else expect(mockOpenUrlExternal).toHaveBeenCalledWith(release.storeUrl);
      },
    );

    test.each(['blocked', 'offline', 'preference'] as const)(
      'release check %s never starts an automatic download',
      async (reason) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({
          status: EAppUpdateStatus.done,
          latestVersion: '1.0.0',
          updateStrategy: EUpdateStrategy.manual,
        });
        const release = {
          latestVersion: '2.0.0',
          status: EAppUpdateStatus.notify,
          updateStrategy: EUpdateStrategy.silent,
        };
        svc.getUpdateInfo.mockResolvedValue(release);
        svc.fetchAppUpdateInfo.mockResolvedValue(release);
        if (reason === 'offline')
          svc.fetchAppUpdateInfo.mockRejectedValueOnce(new Error('Offline'));
        if (reason === 'preference')
          svc.getEnableAutoDownloadAppUpdate.mockRejectedValueOnce(
            new Error('Unavailable'),
          );
        if (reason === 'blocked')
          svc.getEnableAutoDownloadAppUpdate.mockResolvedValueOnce(false);
        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));
        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(svc.fetchAppUpdateInfo).toHaveBeenCalled();
        if (reason !== 'offline')
          expect(svc.getEnableAutoDownloadAppUpdate).toHaveBeenCalled();
        expect(svc.downloadPackage).not.toHaveBeenCalled();
        mockPlatformEnv.isDesktop = false;
      },
    );

    test('ready + manual strategy → shows regular update dialog', async () => {
      setAtom({
        status: EAppUpdateStatus.ready,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
      });
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      // Same drain pattern as the silent-strategy test above —
      // showUpdateDialog also wraps async awaits inside setTimeout, so
      // sync runAllTimers leaves microtasks dangling outside act().
      await act(async () => {
        await jest.runAllTimersAsync();
      });

      // showUpdateDialog → dialog.show
      expect(mockDialogShow).toHaveBeenCalled();
      mockPlatformEnv.isDesktop = false;
    });

    describe('startup update dialog confirm (change #4)', () => {
      const desktopPackage = {
        latestVersion: '6.9.0',
        jsBundleVersion: '',
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
      };

      test.each([true, false])(
        'holds deferred guides while the desktop details handoff is pending (unmount=%s)',
        async (unmountDuringHandoff) => {
          mockPlatformEnv.isDesktop = true;
          setAtom({ ...desktopPackage, status: EAppUpdateStatus.ready });
          svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
          let finishDetails: (opened: boolean) => void = () => {};
          mockOpenDesktopUpdateDetails.mockImplementationOnce(
            () =>
              new Promise<boolean>((resolve) => {
                finishDetails = resolve;
              }),
          );
          const hooks = requireFreshHooks();
          const { unmount } = renderHook(() =>
            hooks.useAppUpdateInfo(false, true),
          );
          await act(async () => jest.runAllTimersAsync());
          expect(mockGuideBlockers.size).toBe(0);

          const dialogArgs = mockDialogShow.mock.calls[0][0];
          await act(async () => {
            dialogArgs.onConfirm();
            await jest.advanceTimersByTimeAsync(120);
          });
          expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
          expect(mockGuideBlockers.size).toBe(1);
          if (unmountDuringHandoff) {
            unmount();
            expect(mockGuideBlockers.size).toBe(0);
          }
          await act(async () => finishDetails(false));
          expect(mockGuideBlockers.size).toBe(0);
          expect(nav.pushModal).not.toHaveBeenCalled();
        },
      );

      test('desktop + capsule-managed + ready → opens desktop details instead of DownloadVerify', async () => {
        mockPlatformEnv.isDesktop = true;
        setAtom({ ...desktopPackage, status: EAppUpdateStatus.ready });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        expect(mockDialogShow).toHaveBeenCalledTimes(1);
        const dialogArgs = mockDialogShow.mock.calls[0][0];

        await act(async () => {
          dialogArgs.onConfirm();
          await jest.runAllTimersAsync();
        });

        expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
          expect.objectContaining({
            latestVersion: '6.9.0',
            status: EAppUpdateStatus.ready,
          }),
          expect.objectContaining({ waitForOverlayExit: true }),
        );
        expect(nav.pushModal).not.toHaveBeenCalled();
      });

      test.each([
        EAppUpdateStatus.downloadPackage,
        EAppUpdateStatus.verifyPackage,
        EAppUpdateStatus.failed,
        EAppUpdateStatus.ready,
      ])(
        'confirmation follows the same release to %s for presentation only',
        async (status) => {
          mockPlatformEnv.isDesktop = true;
          setAtom({ ...desktopPackage, status: EAppUpdateStatus.notify });
          svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

          const hooks = requireFreshHooks();
          renderHook(() => hooks.useAppUpdateInfo(false, true));

          await act(async () => {
            await jest.runAllTimersAsync();
          });
          expect(mockDialogShow).toHaveBeenCalledTimes(1);
          const dialogArgs = mockDialogShow.mock.calls[0][0];

          // Download starts while the startup dialog is on screen.
          setAtom({
            ...desktopPackage,
            status,
            currentUpdateAttemptId: 'new-attempt',
          });

          await act(async () => {
            dialogArgs.onConfirm();
            await jest.runAllTimersAsync();
          });

          expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
            expect.objectContaining({ status }),
            expect.objectContaining({ waitForOverlayExit: true }),
          );
          expect(appUpd.downloadPackage).not.toHaveBeenCalled();
          const { canPresent } = mockOpenDesktopUpdateDetails.mock.calls[0][1];
          await expect(canPresent()).resolves.toBe(true);
          setAtom({
            ...desktopPackage,
            status,
            downloadUrl: 'https://example.com/other.dmg',
          });
          await expect(canPresent()).resolves.toBe(false);
          setAtom({ ...desktopPackage, status: EAppUpdateStatus.notify });
          await expect(canPresent()).resolves.toBe(false);
          expect(mockOpenFeatured).not.toHaveBeenCalled();
          expect(nav.pushModal).not.toHaveBeenCalled();
        },
      );

      test('desktop + capsule-managed + notify → opens featured/preview', async () => {
        mockPlatformEnv.isDesktop = true;
        setAtom({ ...desktopPackage, status: EAppUpdateStatus.notify });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        const dialogArgs = mockDialogShow.mock.calls[0][0];

        await act(async () => {
          dialogArgs.onConfirm();
          await jest.runAllTimersAsync();
        });

        expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
        expect(mockOpenFeatured).not.toHaveBeenCalled();
        expect(nav.pushModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({ screen: 'UpdatePreview' }),
        );
      });

      test('discards a stale optional prompt when the release becomes forced', async () => {
        mockPlatformEnv.isDesktop = true;
        setAtom({ ...desktopPackage, status: EAppUpdateStatus.ready });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        const dialogArgs = mockDialogShow.mock.calls[0][0];

        // Server upgrades the target to force before the user confirms.
        setAtom({
          ...desktopPackage,
          status: EAppUpdateStatus.ready,
          updateStrategy: EUpdateStrategy.force,
        });

        await act(async () => {
          dialogArgs.onConfirm();
          await jest.runAllTimersAsync();
        });

        expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
        expect(nav.pushModal).not.toHaveBeenCalled();
        expect(nav.pushFullModal).not.toHaveBeenCalled();
      });

      test('mobile + ready → keeps DownloadVerify modal', async () => {
        mockPlatformEnv.isDesktop = false;
        mockPlatformEnv.isNative = true;
        setAtom({ ...desktopPackage, status: EAppUpdateStatus.ready });
        svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

        const hooks = requireFreshHooks();
        renderHook(() => hooks.useAppUpdateInfo(false, true));

        await act(async () => {
          await jest.runAllTimersAsync();
        });
        const dialogArgs = mockDialogShow.mock.calls[0][0];

        await act(async () => {
          dialogArgs.onConfirm();
          await jest.runAllTimersAsync();
        });

        expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
        expect(nav.pushModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({ screen: 'DownloadVerify' }),
        );
      });
    });

    test('status=done + jsBundle + storeUrl + native → confirm should not open store url', async () => {
      setAtom({
        status: EAppUpdateStatus.done,
        latestVersion: '1.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
      mockPlatformEnv.isNative = true;
      svc.fetchAppUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.manual,
        status: EAppUpdateStatus.notify,
        storeUrl: 'https://apps.apple.com/app/id123',
      });
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        updateStrategy: EUpdateStrategy.manual,
        status: EAppUpdateStatus.ready,
      });

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        await jest.runAllTimersAsync();
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      const dialogParams = mockDialogShow.mock.calls.at(-1)?.[0];
      expect(dialogParams).toBeTruthy();

      await act(async () => {
        dialogParams.onConfirm?.();
        jest.runAllTimers();
        await Promise.resolve();
        await Promise.resolve();
        jest.runAllTimers();
      });

      expect(mockOpenUrlExternal).not.toHaveBeenCalled();
      expect(nav.pushModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({ screen: 'DownloadVerify' }),
      );
      mockPlatformEnv.isNative = false;
    });
  });

  describe('AppState foreground resume', () => {
    // Capture the AppState handler so each test can fire transitions.
    function captureAppStateHandler() {
      const holder: { fn?: (state: string) => void } = {};
      const RN = require('react-native');
      RN.AppState.addEventListener.mockImplementationOnce(
        (_event: string, fn: (state: string) => void) => {
          holder.fn = fn;
          return { remove: jest.fn() };
        },
      );
      return holder;
    }

    test("AppState 'active' + service returns 'downloadPackage' → fires JS downloadPackage", async () => {
      // Critical assertion: it's the JS-side downloadPackage that ultimately
      // calls BundleUpdate.downloadBundle. A foreground-resume that only
      // pokes the service (and not the JS hook) would not start any bytes.
      const handlerHolder = captureAppStateHandler();
      svc.shouldResumeStalledDownload.mockResolvedValue('downloadPackage');

      // Wire enough state that downloadPackage()'s body completes its
      // first await without reaching the network — we only need to prove
      // the JS download function was entered.
      setAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getDownloadEvent.mockResolvedValue({});

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));

      await act(async () => {
        handlerHolder.fn?.('active');
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
      // The JS downloadPackage hook is what guarantees byte flow — it
      // begins with svc.downloadPackage() before any native call.
      expect(svc.downloadPackage).toHaveBeenCalled();
      // ASC must NOT have been routed in the package-step branch.
      expect(svc.downloadASC).not.toHaveBeenCalled();
    });

    test("AppState 'active' + service returns 'downloadASC' → fires JS downloadASC, NOT downloadPackage", async () => {
      // Critical: an ASC-only failure must resume via downloadASC().
      // Routing it through downloadPackage() would clear downloadedEvent
      // and force a full re-download of an already-on-disk package —
      // wasted bandwidth, especially under foreground/background churn
      // or a permanent 403/404 on the ASC URL.
      const handlerHolder = captureAppStateHandler();
      svc.shouldResumeStalledDownload.mockResolvedValue('downloadASC');

      setAtom({
        downloadedEvent: shellReceipt,
        status: EAppUpdateStatus.downloadASCFailed,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.getDownloadEvent.mockResolvedValue(shellReceipt);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      svc.downloadPackage.mockClear();
      svc.downloadASC.mockClear();

      await act(async () => {
        handlerHolder.fn?.('active');
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
      expect(svc.downloadASC).toHaveBeenCalled();
      // Regression guard for the original review feedback:
      // downloadPackage MUST NOT be invoked on an ASC-only resume.
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    });

    test("AppState 'active' + service returns null → does NOT fire downloadPackage", async () => {
      const handlerHolder = captureAppStateHandler();
      svc.shouldResumeStalledDownload.mockResolvedValue(null);

      // Use status===notify so the run-once useEffect on first mount
      // does not itself fire downloadPackage(); we want to attribute any
      // svc.downloadPackage call SOLELY to the AppState handler under test.
      setAtom({
        status: EAppUpdateStatus.notify,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      // Drain the cold-launch useEffect before clearing — that effect can
      // schedule its own setTimeout/microtask chain which would otherwise
      // race the AppState handler under test.
      await act(async () => {
        jest.runAllTimers();
        await Promise.resolve();
        await Promise.resolve();
      });
      svc.downloadPackage.mockClear();
      svc.downloadASC.mockClear();

      await act(async () => {
        handlerHolder.fn?.('active');
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
      // Critical regression guard: when the gate says no, no JS download
      // call must happen. Otherwise an in-flight download would race with
      // a duplicate downloadPackage call → "Already downloading" →
      // unrecoverable → status flipped to failed, killing a healthy flow.
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      expect(svc.downloadASC).not.toHaveBeenCalled();
    });

    test("non-'active' transitions are no-ops (no service call at all)", async () => {
      const handlerHolder = captureAppStateHandler();
      setAtom({
        status: EAppUpdateStatus.downloadPackageFailed,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const hooks = requireFreshHooks();
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      svc.shouldResumeStalledDownload.mockClear();
      svc.downloadPackage.mockClear();

      await act(async () => {
        handlerHolder.fn?.('background');
        handlerHolder.fn?.('inactive');
        await Promise.resolve();
      });
      expect(svc.shouldResumeStalledDownload).not.toHaveBeenCalled();
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // C-extra: once-per-app-lifetime guard
  // -------------------------------------------------------------------------
  // The first-launch dispatch effect lives on a module-scoped flag in
  // AppUpdateForeground.tsx (didRunFirstLaunchDispatch). It must fire
  // exactly once across the lifetime of the JS context, even if the
  // hook (or the <AppUpdateForeground /> component) is unmounted and
  // remounted — StrictMode double-invoke and hot-reload both remount.
  // The component-local `cancelled` flag would not catch this on its own.
  describe('once-per-app-lifetime guard', () => {
    function requireFreshHooksWithForeground(): {
      hooks: typeof import('./useAppUpdate');
      foreground: typeof import('./AppUpdateForeground');
    } {
      let hooks: typeof import('./useAppUpdate') = undefined as any;
      let foreground: typeof import('./AppUpdateForeground') = undefined as any;
      jest.isolateModules(() => {
        jest.mock('react', () => (globalThis as any).__sharedReact);
        hooks = require('./useAppUpdate');
        foreground = require('./AppUpdateForeground');
      });
      return { hooks, foreground };
    }

    test('remount within the same app lifecycle does NOT re-fire the first-launch dispatch', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const { hooks } = requireFreshHooksWithForeground();
      const r1 = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.downloadPackage).toHaveBeenCalledTimes(1);

      r1.unmount();
      svc.downloadPackage.mockClear();

      // Same module instance → didRunFirstLaunchDispatch is still true.
      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    });

    test('__resetAppUpdateForegroundForTests clears the guard so the next mount re-fires', async () => {
      setAtom({
        status: EAppUpdateStatus.downloadPackage,
        latestVersion: '2.0.0',
      });
      svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);
      svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

      const { hooks, foreground } = requireFreshHooksWithForeground();
      const r1 = renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.downloadPackage).toHaveBeenCalledTimes(1);

      r1.unmount();
      svc.downloadPackage.mockClear();
      foreground.__resetAppUpdateForegroundForTests();

      renderHook(() => hooks.useAppUpdateInfo(false, true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.downloadPackage).toHaveBeenCalledTimes(1);
    });
  });
});

// =========================================================================
// D. onUpdateAction routing
// =========================================================================
describe('onUpdateAction', () => {
  function requireFreshHooks(): typeof import('./useAppUpdate') {
    let hooks: typeof import('./useAppUpdate') = undefined as any;
    jest.isolateModules(() => {
      jest.mock('react', () => (globalThis as any).__sharedReact);
      hooks = require('./useAppUpdate');
    });
    return hooks;
  }

  test('status=done → navigates to UpdatePreview', async () => {
    setAtom({ status: EAppUpdateStatus.done, latestVersion: '2.0.0' });
    svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    await act(async () => {
      jest.runAllTimers();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'UpdatePreview' }),
    );
  });

  test('status=notify → navigates to UpdatePreview', async () => {
    setAtom({ status: EAppUpdateStatus.notify, latestVersion: '2.0.0' });
    svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    await act(async () => {
      jest.runAllTimers();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'UpdatePreview' }),
    );
  });

  test('menu action uses the checked notify snapshot even when its hook captured ready', async () => {
    setAtom({
      status: EAppUpdateStatus.ready,
      latestVersion: '2.0.0',
      updateStrategy: EUpdateStrategy.silent,
    });
    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));
    act(() => {
      void result.current.onUpdateActionWithInfo({
        ...mockAtomHolder.value,
        status: EAppUpdateStatus.notify,
        latestVersion: '3.0.0',
        updateStrategy: EUpdateStrategy.manual,
      });
    });
    await act(async () => {
      jest.runAllTimers();
    });
    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({
        screen: 'UpdatePreview',
        params: expect.objectContaining({
          latestVersion: '3.0.0',
          isForceUpdate: false,
        }),
      }),
    );
    expect(nav.pushModal).not.toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'DownloadVerify' }),
    );
  });

  test('a delayed menu preview rechecks eligibility immediately before navigation', async () => {
    setAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: '3.0.0',
      updateStrategy: EUpdateStrategy.force,
    });
    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));
    const canOpen = jest.fn(async () => false);
    await act(async () => {
      const pending = result.current.onUpdateActionWithInfo(
        mockAtomHolder.value,
        canOpen,
      );
      await jest.runAllTimersAsync();
      await pending;
    });
    expect(canOpen).toHaveBeenCalledWith(mockAtomHolder.value);
    expect(nav.pushFullModal).not.toHaveBeenCalled();
    expect(nav.pushModal).not.toHaveBeenCalled();
  });

  test('a newly checked force snapshot opens the full update preview', async () => {
    setAtom({
      status: EAppUpdateStatus.done,
      latestVersion: '2.0.0',
      updateStrategy: EUpdateStrategy.manual,
    });
    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));
    act(() => {
      void result.current.onUpdateActionWithInfo({
        ...mockAtomHolder.value,
        status: EAppUpdateStatus.notify,
        latestVersion: '3.0.0',
        updateStrategy: EUpdateStrategy.force,
      });
    });
    await act(async () => {
      jest.runAllTimers();
    });
    expect(nav.pushFullModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({
        screen: 'UpdatePreview',
        params: expect.objectContaining({
          latestVersion: '3.0.0',
          isForceUpdate: true,
        }),
      }),
    );
  });

  test('status=updateIncomplete → shows incomplete dialog', () => {
    setAtom({
      status: EAppUpdateStatus.updateIncomplete,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    expect(mockDialogShow).toHaveBeenCalled();
  });

  test('status=manualInstall → navigates to ManualInstall', () => {
    setAtom({
      status: EAppUpdateStatus.manualInstall,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'ManualInstall' }),
    );
  });

  test('status=downloadPackage → navigates to DownloadVerify', () => {
    setAtom({
      status: EAppUpdateStatus.downloadPackage,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'DownloadVerify' }),
    );
  });

  test('status=ready → navigates to DownloadVerify (default case)', () => {
    setAtom({
      status: EAppUpdateStatus.ready,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateAction();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'DownloadVerify' }),
    );
  });
});

// =========================================================================
// D1b. Desktop capsule consolidation — toUpdatePreviewPage & toDownloadAndVerifyPage
// =========================================================================
describe('desktop capsule routing in useAppUpdateInfo', () => {
  function requireFreshHooks(): typeof import('./useAppUpdate') {
    let hooks: typeof import('./useAppUpdate') = undefined as any;
    jest.isolateModules(() => {
      jest.mock('react', () => (globalThis as any).__sharedReact);
      hooks = require('./useAppUpdate');
    });
    return hooks;
  }

  const desktopPackageInfo = {
    latestVersion: '6.9.0',
    jsBundleVersion: '',
    status: EAppUpdateStatus.downloadPackage,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
  };

  test.each([false, true])(
    'a lock during the final mandatory read defers presentation and rechecks withdrawal (%s)',
    async (withdrawn) => {
      mockPlatformEnv.isDesktop = true;
      const { useDesktopForceOwner, useDesktopForceUpdateHandoff } =
        jest.requireActual<typeof import('./useDesktopUpdateHandoff')>(
          './useDesktopUpdateHandoff',
        );
      const forced = {
        ...desktopPackageInfo,
        updateAt: 0,
        updateStrategy: EUpdateStrategy.force,
      };
      const entered = Promise.withResolvers<void>();
      const read = Promise.withResolvers<typeof forced>();
      const unlock = Promise.withResolvers<void>();
      let locked = false;
      const wait = async () => {
        if (locked) await unlock.promise;
      };
      svc.isAppLocked.mockImplementation(async () => locked);
      svc.getUpdateInfo
        .mockImplementationOnce(async () => {
          entered.resolve();
          return read.promise;
        })
        .mockResolvedValue(
          withdrawn ? { ...forced, status: EAppUpdateStatus.done } : forced,
        );
      const { result } = renderHook(() => {
        useDesktopForceOwner(true, forced.latestVersion, wait);
        return useDesktopForceUpdateHandoff(nav.pushFullModal);
      });
      const pending = result.current(forced.latestVersion);
      await entered.promise;
      locked = true;
      read.resolve(forced);
      await act(async () => jest.runAllTimersAsync());
      const beforeUnlock = nav.pushFullModal.mock.calls.length;
      locked = false;
      unlock.resolve();
      await pending;
      expect(beforeUnlock).toBe(0);
      expect(nav.pushFullModal).toHaveBeenCalledTimes(withdrawn ? 0 : 1);
    },
  );

  test.each(['live', 'withdrawn', 'store', 'direct', 'seamless'])(
    'a mandatory refresh takes over once after dismissal (%s)',
    async (outcome) => {
      const { useAppUpdateForegroundEffects } = jest.requireActual<
        typeof import('./AppUpdateForeground')
      >('./AppUpdateForeground');
      const { useDesktopForceUpdateHandoff } = jest.requireActual<
        typeof import('./useDesktopUpdateHandoff')
      >('./useDesktopUpdateHandoff');
      const details = jest.requireMock<
        typeof import('./openDesktopUpdateDetails')
      >('./openDesktopUpdateDetails');
      mockPlatformEnv.isDesktop = true;
      setAtom({
        ...desktopPackageInfo,
        updateStrategy:
          outcome === 'seamless'
            ? EUpdateStrategy.seamless
            : EUpdateStrategy.manual,
      });
      const { result, rerender, unmount } = renderHook(() => {
        useAppUpdateForegroundEffects(true);
        return useDesktopForceUpdateHandoff(nav.pushFullModal);
      });
      await act(async () => jest.runAllTimersAsync());
      nav.pushFullModal.mockClear();
      jest
        .mocked(details.isDesktopUpdateDetailsOpen)
        .mockReturnValueOnce(outcome === 'live' || outcome === 'withdrawn');
      let finish!: () => void;
      jest.mocked(details.closeDesktopUpdateDetails).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      setAtom({
        ...desktopPackageInfo,
        updateStrategy: EUpdateStrategy.force,
        ...(outcome === 'store' && {
          storeUrl: 'https://store.example.com',
          status: EAppUpdateStatus.downloadPackageFailed,
        }),
      });
      rerender();
      expect(details.closeDesktopUpdateDetails).toHaveBeenCalledTimes(1);
      expect(nav.pushFullModal).not.toHaveBeenCalled();
      await act(async () => {
        const retry = result.current(desktopPackageInfo.latestVersion);
        if (outcome === 'withdrawn') setAtom(desktopPackageInfo);
        finish();
        await retry;
      });
      expect(details.closeDesktopUpdateDetails).toHaveBeenCalledTimes(1);
      expect(nav.pushFullModal).toHaveBeenCalledTimes(
        outcome === 'withdrawn' ? 0 : 1,
      );
      if (outcome !== 'withdrawn')
        expect(nav.pushFullModal).toHaveBeenCalledWith('AppUpdateModal', {
          screen: 'UpdatePreview',
          params: {
            latestVersion: desktopPackageInfo.latestVersion,
            isForceUpdate: true,
            autoClose: true,
          },
        });
      unmount();
    },
  );

  test.each([
    [EAppUpdateStatus.notify, true],
    [EAppUpdateStatus.notify, false],
    [EAppUpdateStatus.manualInstall, false],
    [EAppUpdateStatus.updateIncomplete, false],
  ] as const)(
    'manual menu and atom observer share a single mandatory surface (%s, store=%s)',
    async (status, store) => {
      mockPlatformEnv.isDesktop = true;
      const optional = {
        ...desktopPackageInfo,
        status,
      };
      const mandatory = {
        ...optional,
        updateStrategy: EUpdateStrategy.force,
        featuredChangelog:
          status === EAppUpdateStatus.notify
            ? { features: [{ title: 'Updates' }] }
            : undefined,
        storeUrl: store ? 'https://store.example.com' : undefined,
      };
      setAtom(optional);
      const {
        useAppUpdateForegroundEffects,
        __resetAppUpdateForegroundForTests,
      } = jest.requireActual<typeof import('./AppUpdateForeground')>(
        './AppUpdateForeground',
      );
      const { useDesktopUpdateMenu } = jest.requireActual<
        typeof import('./useDesktopUpdateMenu.desktop')
      >('./useDesktopUpdateMenu.desktop');
      __resetAppUpdateForegroundForTests();
      const { rerender, result } = renderHook(() => {
        useAppUpdateForegroundEffects(true);
        return useDesktopUpdateMenu();
      });
      await act(async () => jest.runAllTimersAsync());
      nav.pushFullModal.mockClear();
      nav.pushModal.mockClear();
      mockOpenFeatured.mockReturnValue({});
      svc.fetchAppUpdateInfoByManual.mockImplementationOnce(async () => {
        setAtom(mandatory);
        return mandatory;
      });
      await act(async () => {
        const done = result.current();
        await jest.runAllTimersAsync();
        await done;
      });
      await act(async () => rerender());
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      expect(svc.fetchAppUpdateInfoByManual).toHaveBeenCalledTimes(1);
      expect(
        nav.pushFullModal.mock.calls.length +
          mockOpenFeatured.mock.calls.length,
      ).toBe(1);
      expect(nav.pushModal).not.toHaveBeenCalled();
      if (status !== EAppUpdateStatus.notify) {
        expect(nav.pushFullModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({
            screen: 'UpdatePreview',
            params: expect.objectContaining({
              isForceUpdate: true,
              autoClose: true,
            }),
          }),
        );
      }
      mockOpenFeatured.mockReset();
    },
  );

  test.each([true, false])(
    'desktop preview and observer share a live force promotion with features=%s',
    async (features) => {
      mockPlatformEnv.isDesktop = true;
      const optional = {
        latestVersion: '6.9.0',
        jsBundleVersion: '',
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.manual,
        downloadUrl: 'https://cdn.onekey.so/OneKey-6.9.0.dmg',
        featuredChangelog: features
          ? { features: [{ title: 'Notes' }] }
          : undefined,
      };
      const mandatory = { ...optional, updateStrategy: EUpdateStrategy.force };
      setAtom(optional);
      const {
        useAppUpdateForegroundEffects,
        __resetAppUpdateForegroundForTests,
      } = jest.requireActual<typeof import('./AppUpdateForeground')>(
        './AppUpdateForeground',
      );
      const { useAppUpdateInfo } =
        jest.requireActual<typeof import('./useAppUpdate')>('./useAppUpdate');
      __resetAppUpdateForegroundForTests();
      const { rerender, result } = renderHook(() => {
        useAppUpdateForegroundEffects(true);
        return useAppUpdateInfo();
      });
      await act(async () => jest.runAllTimersAsync());
      nav.pushFullModal.mockClear();
      nav.pushModal.mockClear();
      mockOpenFeatured.mockReset().mockReturnValue({});
      act(() => result.current.toUpdatePreviewPage());
      setAtom(mandatory);
      await act(async () => rerender());
      await act(async () => jest.runAllTimersAsync());
      expect(nav.pushModal).not.toHaveBeenCalled();
      expect(
        nav.pushFullModal.mock.calls.length +
          mockOpenFeatured.mock.calls.length,
      ).toBe(1);
      mockOpenFeatured.mockReset();
    },
  );

  test.each(['unlock', 'withdraw', 'unmount', 'read failure'])(
    'foreground takes over a failed menu request only for a live mandatory target (%s)',
    async (outcome) => {
      mockPlatformEnv.isDesktop = true;
      const optional = {
        ...desktopPackageInfo,
        status: EAppUpdateStatus.notify,
      };
      const mandatory = { ...optional, updateStrategy: EUpdateStrategy.force };
      setAtom(optional);
      const {
        useAppUpdateForegroundEffects,
        __resetAppUpdateForegroundForTests,
      } = jest.requireActual<typeof import('./AppUpdateForeground')>(
        './AppUpdateForeground',
      );
      const { useDesktopUpdateMenu } = jest.requireActual<
        typeof import('./useDesktopUpdateMenu.desktop')
      >('./useDesktopUpdateMenu.desktop');
      const { appIsLocked } = jest.requireMock<
        typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock')
      >('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock');
      const details = jest.requireMock<
        typeof import('./openDesktopUpdateDetails')
      >('./openDesktopUpdateDetails');
      __resetAppUpdateForegroundForTests();
      const { result, rerender, unmount } = renderHook(() => {
        useAppUpdateForegroundEffects(true);
        return useDesktopUpdateMenu();
      });
      await act(async () => jest.runAllTimersAsync());
      nav.pushFullModal.mockClear();
      mockDialogShow.mockClear();
      svc.fetchAppUpdateInfoByManual.mockImplementationOnce(async () => {
        setAtom(mandatory);
        return mandatory;
      });
      const entered = Promise.withResolvers<void>();
      const dismissal = Promise.withResolvers<void>();
      jest
        .mocked(details.closeDesktopUpdateDetails)
        .mockImplementationOnce(() => {
          entered.resolve();
          return dismissal.promise;
        });
      const unlock = Promise.withResolvers<void>();
      mockWhenAppUnlocked.mockImplementationOnce(() => unlock.promise);
      const done = result.current();
      await entered.promise;
      await act(async () => rerender());
      if (outcome === 'read failure') {
        svc.getUpdateInfo.mockRejectedValueOnce(new Error('menu read failed'));
      } else {
        jest.mocked(appIsLocked.get).mockResolvedValueOnce(true);
      }
      await act(async () => {
        dismissal.resolve();
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).not.toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();
      if (outcome === 'withdraw') {
        setAtom(optional);
        rerender();
      }
      if (outcome === 'unmount') unmount();
      await act(async () => {
        unlock.resolve();
        await jest.runAllTimersAsync();
        await done;
      });
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(nav.pushFullModal).toHaveBeenCalledTimes(
        outcome === 'unlock' || outcome === 'read failure' ? 1 : 0,
      );
      expect(mockGuideBlockers.size).toBe(0);
    },
  );

  test('mandatory menu presentation read error reaches the check retry dialog', async () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({ status: EAppUpdateStatus.done });
    const mandatory = {
      ...desktopPackageInfo,
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.force,
    };
    const { useDesktopUpdateMenu } = jest.requireActual<
      typeof import('./useDesktopUpdateMenu.desktop')
    >('./useDesktopUpdateMenu.desktop');
    const details = jest.requireMock<
      typeof import('./openDesktopUpdateDetails')
    >('./openDesktopUpdateDetails');
    const { result } = renderHook(() => useDesktopUpdateMenu());
    svc.fetchAppUpdateInfoByManual.mockImplementationOnce(async () => {
      setAtom(mandatory);
      return mandatory;
    });
    jest
      .mocked(details.closeDesktopUpdateDetails)
      .mockImplementationOnce(async () => {
        svc.getUpdateInfo.mockRejectedValueOnce(new Error('read failed'));
      });
    mockDialogShow.mockReturnValueOnce({ close: jest.fn() });
    await act(async () => {
      const done = result.current();
      await jest.runAllTimersAsync();
      await done;
    });
    expect(nav.pushFullModal).not.toHaveBeenCalled();
    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        onConfirm: expect.any(Function),
        onConfirmText: expect.stringContaining('retry'),
      }),
    );
  });

  test.each([1, 2])(
    'failed retry handoff allows the joining observer or later assessment to recover (%s failed reads)',
    async (failures) => {
      mockPlatformEnv.isDesktop = true;
      const optional = {
        ...desktopPackageInfo,
        status: EAppUpdateStatus.notify,
      };
      const mandatory = { ...optional, updateStrategy: EUpdateStrategy.force };
      setAtom(optional);
      const refresh = Promise.withResolvers<typeof mandatory>();
      const dismissal = Promise.withResolvers<void>();
      svc.fetchAppUpdateInfo.mockReturnValueOnce(refresh.promise);
      const {
        useAppUpdateForegroundEffects,
        __resetAppUpdateForegroundForTests,
      } = jest.requireActual<typeof import('./AppUpdateForeground')>(
        './AppUpdateForeground',
      );
      const { useDesktopForceUpdateHandoff } = jest.requireActual<
        typeof import('./useDesktopUpdateHandoff')
      >('./useDesktopUpdateHandoff');
      const details = jest.requireMock<
        typeof import('./openDesktopUpdateDetails')
      >('./openDesktopUpdateDetails');
      __resetAppUpdateForegroundForTests();
      const { rerender, result } = renderHook(() => {
        useAppUpdateForegroundEffects(true);
        return useDesktopForceUpdateHandoff(nav.pushFullModal);
      });
      await act(async () => jest.runAllTimersAsync());
      nav.pushFullModal.mockClear();
      jest
        .mocked(details.closeDesktopUpdateDetails)
        .mockImplementationOnce(() => dismissal.promise);
      setAtom(mandatory);
      for (let i = 0; i < failures; i += 1) {
        svc.getUpdateInfo.mockRejectedValueOnce(new Error('failed read'));
      }
      const retry = result.current(mandatory.latestVersion);
      rerender();
      await act(async () => {
        dismissal.resolve();
        await retry;
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).toHaveBeenCalledTimes(failures === 1 ? 1 : 0);
      await act(async () => {
        refresh.resolve(mandatory);
        await jest.runAllTimersAsync();
      });
      expect(nav.pushFullModal).toHaveBeenCalledTimes(1);
    },
  );

  test('desktop signature retry preserves the receipt and checks download eligibility', async () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({
      ...shellReceipt,
      status: EAppUpdateStatus.downloadASCFailed,
      updateStrategy: EUpdateStrategy.manual,
      downloadedEvent: shellReceipt,
      updateError: { code: EUpdateErrorCode.networkError, step: 'downloadASC' },
    });
    svc.getDownloadEvent.mockResolvedValue(shellReceipt);
    svc.canDownloadCurrentTarget.mockResolvedValueOnce(false);
    const { useDesktopUpdateHandoff } = jest.requireActual<
      typeof import('./useDesktopUpdateHandoff')
    >('./useDesktopUpdateHandoff');
    const { result } = renderHook(() => {
      const actions = useDownloadPackage();
      return useDesktopUpdateHandoff(nav.pushFullModal, actions);
    });
    await act(async () => {
      await result.current(
        mockAtomHolder.value,
        () => undefined,
        () => 'Update',
      );
      await jest.runAllTimersAsync();
    });
    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledWith(
      expect.objectContaining({ preserveArtifact: true }),
    );
    expect(svc.canDownloadCurrentTarget).toHaveBeenCalledTimes(1);
    expect(svc.downloadASC).not.toHaveBeenCalled();
  });

  test('web-only toolbox dot follows firmware and XFP without OTA updates', () => {
    const web =
      jest.requireActual<typeof import('./index.web-only')>('./index.web-only');
    const facts = {
      isDesktop: false,
      appUpdateInfo: mockAtomHolder.value,
      needUpdate: true,
      firmware: false,
      xfpMissing: false,
    };
    expect(web.shouldShowToolboxDot(facts)).toBe(false);
    expect(web.shouldShowToolboxDot({ ...facts, firmware: true })).toBe(true);
    expect(web.shouldShowToolboxDot({ ...facts, xfpMissing: true })).toBe(true);
  });

  test('direct desktop notify action uses the capsule details fallback', async () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({ ...desktopPackageInfo, status: EAppUpdateStatus.notify });
    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo());
    await act(async () => {
      result.current.onUpdateActionDirect();
      await jest.runAllTimersAsync();
    });
    expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
    expect(nav.pushModal).not.toHaveBeenCalled();
  });

  describe('toUpdatePreviewPage (change #3)', () => {
    test('started details do not need the featured module', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        ...desktopPackageInfo,
        status: EAppUpdateStatus.ready,
        featuredChangelog: { features: [{ title: 'Updates' }] },
      });
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo());
      await act(async () => {
        result.current.toUpdatePreviewPage();
        await jest.runAllTimersAsync();
      });
      expect(svc.getUpdateInfo).toHaveBeenCalledTimes(1);
      expect(mockOpenFeatured).not.toHaveBeenCalled();
      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
    });
    test('blocks guides from preview dismissal through the async desktop handoff', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom(desktopPackageInfo);
      const details = Promise.withResolvers<boolean>();
      mockOpenDesktopUpdateDetails.mockImplementationOnce(
        () => details.promise,
      );
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo());
      act(() => result.current.toUpdatePreviewPage());
      expect(mockGuideBlockers.size).toBe(1);
      await act(async () => jest.runAllTimersAsync());
      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledTimes(1);
      expect(mockGuideBlockers.size).toBe(1);
      await act(async () => details.resolve(false));
      expect(mockGuideBlockers.size).toBe(0);
    });
    test.each([EAppUpdateStatus.notify, EAppUpdateStatus.done])(
      'desktop + capsule-managed + unstarted (%s) still opens featured/preview',
      async (status) => {
        mockPlatformEnv.isDesktop = true;
        setAtom({ ...desktopPackageInfo, status });
        const hooks = requireFreshHooks();
        const { result } = renderHook(() =>
          hooks.useAppUpdateInfo(false, false),
        );

        act(() => {
          result.current.toUpdatePreviewPage();
        });
        await act(async () => {
          jest.runAllTimers();
        });

        expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
        expect(mockOpenFeatured).not.toHaveBeenCalled();
        expect(nav.pushModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({ screen: 'UpdatePreview' }),
        );
      },
    );

    test.each([
      EAppUpdateStatus.downloadPackage,
      EAppUpdateStatus.downloadASC,
      EAppUpdateStatus.verifyASC,
      EAppUpdateStatus.verifyPackage,
      EAppUpdateStatus.downloadPackageFailed,
      EAppUpdateStatus.failed,
      EAppUpdateStatus.ready,
      EAppUpdateStatus.updateIncomplete,
    ])(
      'desktop + capsule-managed + started (%s) opens desktop details without featured/preview',
      async (status) => {
        mockPlatformEnv.isDesktop = true;
        const info = { ...desktopPackageInfo, status };
        setAtom(info);
        const hooks = requireFreshHooks();
        const { result } = renderHook(() =>
          hooks.useAppUpdateInfo(false, false),
        );

        act(() => {
          result.current.toUpdatePreviewPage();
        });
        await act(async () => {
          jest.runAllTimers();
        });

        expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
          expect.objectContaining({ latestVersion: '6.9.0', status }),
          expect.objectContaining({ waitForOverlayExit: true }),
        );
        expect(mockOpenFeatured).not.toHaveBeenCalled();
        expect(nav.pushModal).not.toHaveBeenCalled();
        expect(nav.pushFullModal).not.toHaveBeenCalled();
      },
    );

    test('uses authoritative getUpdateInfo() even when hook closure captured notify', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({ ...desktopPackageInfo, status: EAppUpdateStatus.notify });
      const latestInfo = {
        ...desktopPackageInfo,
        status: EAppUpdateStatus.ready,
      };
      svc.getUpdateInfo.mockResolvedValue(latestInfo);

      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

      act(() => {
        result.current.toUpdatePreviewPage();
      });
      await act(async () => {
        jest.runAllTimers();
      });

      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
        latestInfo,
        expect.objectContaining({ waitForOverlayExit: true }),
      );
      expect(mockOpenFeatured).not.toHaveBeenCalled();
      expect(nav.pushModal).not.toHaveBeenCalled();
    });

    test('explicit isForceUpdate=true param never routes to capsule details', async () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        ...desktopPackageInfo,
        status: EAppUpdateStatus.downloadPackage,
      });
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

      act(() => {
        result.current.toUpdatePreviewPage(true, { isForceUpdate: true });
      });
      await act(async () => {
        jest.runAllTimers();
      });

      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(nav.pushFullModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({
          screen: 'UpdatePreview',
          params: expect.objectContaining({ isForceUpdate: true }),
        }),
      );
    });

    test.each([
      {
        label: 'desktop store build',
        isDesktop: true,
        patch: { storeUrl: 'https://apps.apple.com/app/onekey' },
      },
      {
        label: 'desktop jsBundle',
        isDesktop: true,
        patch: { latestVersion: '1.0.0', jsBundleVersion: '999999' },
      },
      {
        label: 'mobile appShell',
        isDesktop: false,
        patch: {},
      },
    ])(
      '$label at downloadPackage keeps preview flow',
      async ({ isDesktop, patch }) => {
        mockPlatformEnv.isDesktop = isDesktop;
        setAtom({ ...desktopPackageInfo, ...patch });
        const hooks = requireFreshHooks();
        const { result } = renderHook(() =>
          hooks.useAppUpdateInfo(false, false),
        );

        act(() => {
          result.current.toUpdatePreviewPage();
        });
        await act(async () => {
          jest.runAllTimers();
        });

        expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
        expect(nav.pushModal).toHaveBeenCalledWith(
          'AppUpdateModal',
          expect.objectContaining({ screen: 'UpdatePreview' }),
        );
      },
    );
  });

  describe('toDownloadAndVerifyPage fallback (change #6)', () => {
    test('desktop + capsule-managed routes onUpdateAction(downloadPackage) to capsule details instead of DownloadVerify', () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        ...desktopPackageInfo,
        status: EAppUpdateStatus.downloadPackage,
      });
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

      act(() => {
        result.current.onUpdateAction();
      });

      expect(mockOpenDesktopUpdateDetails).toHaveBeenCalledWith(
        expect.objectContaining({
          latestVersion: '6.9.0',
          status: EAppUpdateStatus.downloadPackage,
        }),
        expect.objectContaining({ formatMessage: expect.any(Function) }),
      );
      expect(nav.pushModal).not.toHaveBeenCalled();
    });

    test('desktop + force keeps DownloadVerify modal', () => {
      mockPlatformEnv.isDesktop = true;
      setAtom({
        ...desktopPackageInfo,
        updateStrategy: EUpdateStrategy.force,
        status: EAppUpdateStatus.downloadPackage,
      });
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

      act(() => {
        result.current.onUpdateAction();
      });

      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(nav.pushModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({
          screen: 'DownloadVerify',
          params: { isForceUpdate: true },
        }),
      );
    });

    test.each([
      {
        label: 'desktop jsBundle',
        isDesktop: true,
        patch: { latestVersion: '1.0.0', jsBundleVersion: '999999' },
      },
      {
        label: 'desktop store',
        isDesktop: true,
        patch: { storeUrl: 'https://apps.apple.com/app/onekey' },
      },
      {
        label: 'mobile appShell',
        isDesktop: false,
        patch: {},
      },
    ])('$label keeps DownloadVerify modal', ({ isDesktop, patch }) => {
      mockPlatformEnv.isDesktop = isDesktop;
      setAtom({
        ...desktopPackageInfo,
        status: EAppUpdateStatus.downloadPackage,
        ...patch,
      });
      const hooks = requireFreshHooks();
      const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

      act(() => {
        result.current.onUpdateAction();
      });

      expect(mockOpenDesktopUpdateDetails).not.toHaveBeenCalled();
      expect(nav.pushModal).toHaveBeenCalledWith(
        'AppUpdateModal',
        expect.objectContaining({ screen: 'DownloadVerify' }),
      );
    });
  });
});

// =========================================================================
// D2. onUpdateActionDirect routing (toolbox reminder + top-right Update button)
// Never opens the changelog: hot update restarts, major update jumps to the
// download/verify modal (App Store builds open the store).
// =========================================================================
describe('onUpdateActionDirect', () => {
  function requireFreshHooks(): typeof import('./useAppUpdate') {
    let hooks: typeof import('./useAppUpdate') = undefined as any;
    jest.isolateModules(() => {
      jest.mock('react', () => (globalThis as any).__sharedReact);
      hooks = require('./useAppUpdate');
    });
    return hooks;
  }

  test('jsBundle + ready → installs bundle (restart), no navigation / no store', async () => {
    // latestVersion === platformEnv.version ('1.0.0') + higher jsBundleVersion
    // → getUpdateFileType resolves to jsBundle.
    setAtom({
      status: EAppUpdateStatus.ready,
      latestVersion: '1.0.0',
      jsBundleVersion: '5',
      downloadedEvent: { downloadUrl: 'https://x/bundle' },
    });
    svc.getUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    await act(async () => {
      result.current.onUpdateActionDirect();
      await Promise.resolve();
    });

    expect(bundleUpd.installBundle).toHaveBeenCalledWith(
      mockAtomHolder.value.downloadedEvent,
    );
    expect(nav.pushModal).not.toHaveBeenCalled();
    expect(mockOpenUrlExternal).not.toHaveBeenCalled();
  });

  test('appShell + notify + downloadUrl → navigates to DownloadVerify (no changelog)', () => {
    setAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: '2.0.0',
      downloadUrl: 'https://x/app',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateActionDirect();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'DownloadVerify' }),
    );
    expect(nav.pushModal).not.toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'UpdatePreview' }),
    );
  });

  test('appShell + storeUrl → opens store, no navigation', () => {
    setAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: '2.0.0',
      storeUrl: 'https://apps.apple.com/onekey',
      downloadUrl: 'https://x/app',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateActionDirect();
    });

    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://apps.apple.com/onekey',
    );
    expect(nav.pushModal).not.toHaveBeenCalled();
  });

  test('status=updateIncomplete → shows incomplete dialog', () => {
    setAtom({
      status: EAppUpdateStatus.updateIncomplete,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateActionDirect();
    });

    expect(mockDialogShow).toHaveBeenCalled();
  });

  test('status=manualInstall → navigates to ManualInstall', () => {
    setAtom({
      status: EAppUpdateStatus.manualInstall,
      latestVersion: '2.0.0',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateActionDirect();
    });

    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'ManualInstall' }),
    );
  });

  test('appShell + non-HTTPS storeUrl → does NOT open store url', () => {
    setAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: '2.0.0',
      storeUrl: 'http://evil.com/store',
    });

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    act(() => {
      result.current.onUpdateActionDirect();
    });

    expect(mockOpenUrlExternal).not.toHaveBeenCalled();
  });
});

// =========================================================================
// D3. getUpdateReminderActionLabelId — toolbox reminder CTA label
// A downloaded hot update (jsBundle @ ready) restarts on click → "Update now";
// every other state opens a flow → generic "View".
// =========================================================================
describe('getUpdateReminderActionLabelId', () => {
  test('jsBundle + ready → "Update now"', () => {
    expect(
      getUpdateReminderActionLabelId({
        fileType: EUpdateFileType.jsBundle,
        updateStatus: EAppUpdateStatus.ready,
      }),
    ).toBe(ETranslations.update_update_now);
  });

  test('jsBundle + notify → "View" (not yet downloaded)', () => {
    expect(
      getUpdateReminderActionLabelId({
        fileType: EUpdateFileType.jsBundle,
        updateStatus: EAppUpdateStatus.notify,
      }),
    ).toBe(ETranslations.global_view);
  });

  test('appShell + ready → "View" (opens install flow, not a restart)', () => {
    expect(
      getUpdateReminderActionLabelId({
        fileType: EUpdateFileType.appShell,
        updateStatus: EAppUpdateStatus.ready,
      }),
    ).toBe(ETranslations.global_view);
  });

  test('appShell + notify → "View"', () => {
    expect(
      getUpdateReminderActionLabelId({
        fileType: EUpdateFileType.appShell,
        updateStatus: EAppUpdateStatus.notify,
      }),
    ).toBe(ETranslations.global_view);
  });
});

// =========================================================================
// D4. canShowDesktopPackageDetails & isAppUpdateStarted
// =========================================================================
describe('canShowDesktopPackageDetails', () => {
  const desktopAppShellBase = {
    latestVersion: '6.9.0',
    jsBundleVersion: '',
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/releases/OneKey.dmg',
  } as any;

  test('desktop + appShell + manual + https downloadUrl → true', () => {
    expect(canShowDesktopPackageDetails(desktopAppShellBase, true)).toBe(true);
  });

  test('desktop + appShell + silent + https downloadUrl → true', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          updateStrategy: EUpdateStrategy.silent,
          downloadUrl: 'https://cdn.onekey.so/releases/OneKey.dmg',
        },
        true,
      ),
    ).toBe(true);
  });

  test('desktop + appShell + manual + updateIncomplete → true', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          status: EAppUpdateStatus.updateIncomplete,
        },
        true,
      ),
    ).toBe(true);
  });

  test('store-distributed builds retain the toolbox reminder even with only a direct URL', () => {
    mockPlatformEnv.isDesktopStore = true;
    expect(canShowDesktopPackageDetails(desktopAppShellBase, true)).toBe(false);
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: desktopAppShellBase,
      }),
    ).toBe(false);
  });

  test('defaults isDesktop to platformEnv.isDesktop', () => {
    mockPlatformEnv.isDesktop = true;
    expect(canShowDesktopPackageDetails(desktopAppShellBase)).toBe(true);
    mockPlatformEnv.isDesktop = false;
    expect(canShowDesktopPackageDetails(desktopAppShellBase)).toBe(false);
  });

  test('non-desktop + appShell → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          downloadUrl: 'https://cdn.onekey.so/releases/OneKey.apk',
        },
        false,
      ),
    ).toBe(false);
  });

  test('desktop + jsBundle → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          latestVersion: '1.0.0',
          jsBundleVersion: '999999',
        },
        true,
      ),
    ).toBe(false);
  });

  test('desktop + appShell + force → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          updateStrategy: EUpdateStrategy.force,
        },
        true,
      ),
    ).toBe(false);
  });

  test('desktop + appShell + seamless → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          updateStrategy: EUpdateStrategy.seamless,
        },
        true,
      ),
    ).toBe(false);
  });

  test('desktop + appShell + manualInstall → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          status: EAppUpdateStatus.manualInstall,
        },
        true,
      ),
    ).toBe(false);
  });

  test('desktop + appShell + storeUrl → false', () => {
    expect(
      canShowDesktopPackageDetails(
        {
          ...desktopAppShellBase,
          storeUrl: 'https://apps.apple.com/app/onekey',
        },
        true,
      ),
    ).toBe(false);
  });

  test('desktop + appShell + missing or non-HTTPS downloadUrl → false', () => {
    expect(
      canShowDesktopPackageDetails(
        { ...desktopAppShellBase, downloadUrl: '' },
        true,
      ),
    ).toBe(false);
    expect(
      canShowDesktopPackageDetails(
        { ...desktopAppShellBase, downloadUrl: 'http://example.com/app.dmg' },
        true,
      ),
    ).toBe(false);
  });
});

describe('isAppUpdateStarted', () => {
  test('notify and done are not started', () => {
    expect(isAppUpdateStarted(EAppUpdateStatus.notify)).toBe(false);
    expect(isAppUpdateStarted(EAppUpdateStatus.done)).toBe(false);
  });

  test('active, failed, ready, and incomplete states are started', () => {
    expect(isAppUpdateStarted(EAppUpdateStatus.downloadPackage)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.downloadASC)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.verifyASC)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.verifyPackage)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.downloadPackageFailed)).toBe(
      true,
    );
    expect(isAppUpdateStarted(EAppUpdateStatus.failed)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.ready)).toBe(true);
    expect(isAppUpdateStarted(EAppUpdateStatus.updateIncomplete)).toBe(true);
  });
});

// =========================================================================
// D5. isToolboxUpdateIndicatorRedundant — desktop hot-updates and
// capsule-managed app-shell updates have dedicated header controls, so the
// toolbox indicators (Action Center reminder AND more-actions dot) are
// duplicates and must be hidden.
// =========================================================================
describe('isToolboxUpdateIndicatorRedundant', () => {
  const desktopCapsuleInfo = {
    latestVersion: '6.9.0',
    jsBundleVersion: '',
    status: EAppUpdateStatus.notify,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: 'https://cdn.onekey.so/releases/OneKey.dmg',
  } as any;

  test.each([
    [true, false, false, false],
    [true, true, false, true],
    [true, false, true, true],
    [false, false, false, true],
  ])(
    'toolbox dot preserves independent reminders (desktop=%s firmware=%s xfp=%s)',
    (isDesktop, firmware, xfpMissing, expected) => {
      expect(
        shouldShowToolboxDot({
          isDesktop,
          appUpdateInfo: desktopCapsuleInfo,
          needUpdate: true,
          firmware,
          xfpMissing,
        }),
      ).toBe(expected);
    },
  );

  test('desktop + jsBundle → redundant (dot + reminder hidden)', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.jsBundle,
      }),
    ).toBe(true);
  });

  test('desktop + capsule-managed appShell (manual or silent) → redundant', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: desktopCapsuleInfo,
      }),
    ).toBe(true);
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: {
          ...desktopCapsuleInfo,
          updateStrategy: EUpdateStrategy.silent,
          status: EAppUpdateStatus.ready,
        },
      }),
    ).toBe(true);
  });

  test('desktop + store appShell → not redundant', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: {
          ...desktopCapsuleInfo,
          storeUrl: 'https://apps.apple.com/app/onekey',
        },
      }),
    ).toBe(false);
  });

  test('desktop + manualInstall appShell → not redundant', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: {
          ...desktopCapsuleInfo,
          status: EAppUpdateStatus.manualInstall,
        },
      }),
    ).toBe(false);
  });

  test('desktop + force appShell → not redundant', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: {
          ...desktopCapsuleInfo,
          updateStrategy: EUpdateStrategy.force,
        },
      }),
    ).toBe(false);
  });

  test('desktop + appShell without appUpdateInfo → not redundant (safe fallback)', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: true,
        fileType: EUpdateFileType.appShell,
      }),
    ).toBe(false);
  });

  test('non-desktop + jsBundle → not redundant (no header button on mobile)', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: false,
        fileType: EUpdateFileType.jsBundle,
      }),
    ).toBe(false);
  });

  test('non-desktop + appShell → not redundant', () => {
    expect(
      isToolboxUpdateIndicatorRedundant({
        isDesktop: false,
        fileType: EUpdateFileType.appShell,
        appUpdateInfo: {
          ...desktopCapsuleInfo,
          downloadUrl: 'https://cdn.onekey.so/OneKey.apk',
        },
      }),
    ).toBe(false);
  });
});

describe('install-time self-healing & cold-start self-check recovery', () => {
  function requireFreshHooks(): typeof import('./useAppUpdate') {
    let hooks: typeof import('./useAppUpdate') = undefined as any;
    jest.isolateModules(() => {
      jest.mock('react', () => (globalThis as any).__sharedReact);
      hooks = require('./useAppUpdate');
    });
    return hooks;
  }

  test('installPackage SHA mismatch (integrityFailed) calls invalidateCorruptedReadyPackage, shows Toast on userInitiated silent update, and releases lock', async () => {
    const onSuccess = jest.fn();
    const onFail = jest.fn();
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '12',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.silent,
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '12',
        downloadUrl: 'https://cdn.onekey.so/bundle-12.zip',
      },
    });
    svc.invalidateCorruptedReadyPackage.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '12',
      status: EAppUpdateStatus.notify,
    });
    bundleUpd.installBundle
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.integrityFailed,
          step: 'install',
        }),
      )
      .mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useDownloadPackage());

    await act(async () => {
      await result.current.installPackage(onSuccess, onFail, {
        userInitiated: true,
        installSource: 'capsule',
      });
    });

    expect(svc.invalidateCorruptedReadyPackage).toHaveBeenCalledWith(
      {
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      },
      expect.objectContaining({
        latestVersion: '1.0.0',
        jsBundleVersion: '12',
        status: EAppUpdateStatus.ready,
      }),
    );
    expect(mockToastError).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();

    // Lock must be released so subsequent install attempt succeeds
    await act(async () => {
      await result.current.installPackage(onSuccess, onFail);
    });
    expect(bundleUpd.installBundle).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test('Desktop installPackage packageMissing falls back to forceMissing when availability check still reported ready', async () => {
    const onSuccess = jest.fn();
    const onFail = jest.fn();
    mockPlatformEnv.isDesktop = true;
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
    });
    svc.reconcileAppShellPackage
      .mockResolvedValueOnce({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
      })
      .mockResolvedValueOnce({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.updateIncomplete,
      });
    appUpd.installPackage.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'install',
      }),
    );

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.installPackage(onSuccess, onFail, {
        userInitiated: true,
      });
    });

    expect(svc.reconcileAppShellPackage).toHaveBeenNthCalledWith(1, {
      expected: await svc.getUpdateInfo(),
    });
    expect(svc.reconcileAppShellPackage).toHaveBeenNthCalledWith(2, {
      expected: await svc.getUpdateInfo(),
      forceMissing: true,
      allowJsBundle: true,
    });
    expect(onFail).toHaveBeenCalledTimes(1);
  });

  test('manualInstallPackage SHA mismatch invalidates corrupted ready package and opens incomplete recovery dialog wired to userInitiated retry', async () => {
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.manualInstall,
      updateStrategy: EUpdateStrategy.manual,
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app-2.0.0.apk',
      },
    });
    svc.invalidateCorruptedReadyPackage.mockResolvedValue({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.verifyPackageFailed,
    });
    appUpd.manualInstallPackage.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      }),
    );

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.manualInstallPackage(await svc.getUpdateInfo());
    });

    expect(svc.invalidateCorruptedReadyPackage).toHaveBeenCalledWith(
      {
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      },
      expect.objectContaining({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.manualInstall,
      }),
    );
    expect(svc.resetToInComplete).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockDialogShow).toHaveBeenCalledTimes(1);

    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.verifyPackageFailed,
      updateStrategy: EUpdateStrategy.manual,
    });
    // Confirming the recovery dialog calls prepareUserUpdateRetry via downloadPackage({ userInitiated: true })
    svc.downloadPackage.mockResolvedValueOnce(false);
    const dialogArgs = mockDialogShow.mock.calls.at(-1)?.[0] as {
      onConfirm: () => Promise<void>;
    };
    await act(async () => {
      await dialogArgs.onConfirm();
      await Promise.resolve();
    });
    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledTimes(1);
  });

  test('Windows/Linux cold-start readyToInstall throwing integrityFailed recovers without crashing startup', async () => {
    mockPlatformEnv.isDesktop = true;
    mockPlatformEnv.isDesktopMac = false;
    setAtom({
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.manual,
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.exe',
    });
    svc.readyToInstall.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      }),
    );
    svc.invalidateCorruptedReadyPackage.mockImplementationOnce(async () => {
      setAtom({
        status: EAppUpdateStatus.verifyPackageFailed,
        updateStrategy: EUpdateStrategy.manual,
        latestVersion: '2.0.0',
      });
      return mockAtomHolder.value;
    });
    svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    renderHook(() => hooks.useAppUpdateInfo(false, true));

    await act(async () => {
      await jest.runAllTimersAsync();
    });

    expect(svc.invalidateCorruptedReadyPackage).toHaveBeenCalledWith(
      {
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      },
      expect.objectContaining({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.ready,
      }),
    );
    expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
  });

  test('cold-start seamless jsBundle installBundle throwing integrityFailed calls invalidateCorruptedReadyPackage', async () => {
    bundleUpd.installBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      }),
    );
    setAtom({
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.seamless,
      latestVersion: '1.0.0',
      jsBundleVersion: '5',
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '5',
        signature: 'valid-sig',
        sha256: 'valid-hash',
      },
    });
    svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    renderHook(() => hooks.useAppUpdateInfo(false, true));

    await act(async () => {
      await jest.runAllTimersAsync();
    });

    expect(svc.invalidateCorruptedReadyPackage).toHaveBeenCalledWith(
      {
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      },
      expect.objectContaining({
        latestVersion: '1.0.0',
        jsBundleVersion: '5',
        status: EAppUpdateStatus.ready,
      }),
    );
  });

  test('onUpdateActionDirect triggers downloadPackage({ userInitiated: true }) when retrying from verifyPackageFailed', async () => {
    setAtom({
      status: EAppUpdateStatus.verifyPackageFailed,
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.apk',
    });
    svc.downloadPackage.mockResolvedValueOnce(false);

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    await act(async () => {
      result.current.onUpdateActionDirect();
      await Promise.resolve();
    });

    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledTimes(1);
    expect(nav.pushModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({ screen: 'DownloadVerify' }),
    );
  });

  test('onUpdateActionDirect on silent ready jsBundle with missing local package silently self-heals without Toast or UpdateIncompleteDialog', async () => {
    setAtom({
      status: EAppUpdateStatus.ready,
      updateStrategy: EUpdateStrategy.silent,
      latestVersion: '1.0.0',
      jsBundleVersion: '12',
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '12',
        downloadUrl: 'https://cdn.onekey.so/bundle-12.zip',
      },
    });
    svc.reconcileAppShellPackage.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '12',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.silent,
    });
    bundleUpd.installBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'install',
      }),
    );

    const hooks = requireFreshHooks();
    const { result } = renderHook(() => hooks.useAppUpdateInfo(false, false));

    await act(async () => {
      result.current.onUpdateActionDirect();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockDialogShow).not.toHaveBeenCalled();
  });

  test('Desktop cold-start updateIncomplete with silent strategy does not pop UpdateIncompleteDialog', async () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({
      status: EAppUpdateStatus.updateIncomplete,
      updateStrategy: EUpdateStrategy.silent,
      latestVersion: '2.0.0',
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
    });
    svc.fetchAppUpdateInfo.mockResolvedValue(mockAtomHolder.value);

    const hooks = requireFreshHooks();
    renderHook(() => hooks.useAppUpdateInfo(false, true));

    await act(async () => {
      await jest.runAllTimersAsync();
    });

    expect(mockDialogShow).not.toHaveBeenCalled();
  });
});

describe('CapsuleRoute preview dispatch', () => {
  function routesToCapsule(
    info: Parameters<typeof capsuleRouteFacts>[0],
    status = info.status,
  ) {
    return Machine.flow(
      'CapsuleRoute',
      capsuleRouteFacts(info, false, status),
      {
        Capsule: () => true,
        Standard: () => false,
      },
    );
  }
  test.each([
    [EAppUpdateStatus.notify, false],
    [EAppUpdateStatus.done, false],
    [EAppUpdateStatus.downloadPackage, true],
    [EAppUpdateStatus.downloadPackageFailed, true],
    [EAppUpdateStatus.updateIncomplete, true],
    [EAppUpdateStatus.ready, true],
    [EAppUpdateStatus.manualInstall, false],
  ])('combines desktop package eligibility with %s', (status, expected) => {
    mockPlatformEnv.isDesktop = true;
    setAtom({
      status,
      latestVersion: '99.0.0',
      jsBundleVersion: '',
      downloadUrl: 'https://example.com/package',
      updateStrategy: EUpdateStrategy.manual,
    });
    expect(routesToCapsule(mockAtomHolder.value)).toBe(expected);
  });

  test('uses the caller status for started routing while preserving current target eligibility', () => {
    mockPlatformEnv.isDesktop = true;
    setAtom({
      status: EAppUpdateStatus.notify,
      latestVersion: '99.0.0',
      jsBundleVersion: '',
      downloadUrl: 'https://example.com/package',
      updateStrategy: EUpdateStrategy.manual,
    });
    const info = mockAtomHolder.value;
    expect(routesToCapsule(info, EAppUpdateStatus.ready)).toBe(true);
    expect(
      routesToCapsule(
        { ...info, updateStrategy: EUpdateStrategy.force },
        EAppUpdateStatus.ready,
      ),
    ).toBe(false);
  });
});
// Drop the first return before it reaches BG. Every RPC runs on a new host,
// with only the command journal surviving the simulated worker replacement.
async function loseReturn(
  method: 'onOpenStore' | 'onDownloadFull' | 'onDownloadDiff' | 'onRunRequest',
  run: () => Promise<unknown>,
  disconnected?: () => void,
) {
  const original = svc.runUpdateStep;
  let ledger: string | null = null;
  let lost = false;
  const inspected: Array<[string, PolicyEvent | null]> = [];
  svc.runUpdateStep = async (
    message: Parameters<ReturnType<typeof createCommandHost>>[0],
  ) => {
    if (message.kind === 'return') {
      if (!lost && message.method === method) {
        lost = true;
        disconnected?.();
        throw new OneKeyLocalError(
          'BG disconnected before accepting the result',
        );
      }
      if (message.method.startsWith('onInspect'))
        inspected.push([message.method, message.result]);
    }
    const host = createCommandHost({
      load: async () => ledger,
      compareAndSet: async (prior, next) => {
        if (ledger !== prior) return false;
        ledger = next;
        return true;
      },
    });
    return host(JSON.parse(JSON.stringify(message)));
  };
  try {
    await run();
    expect(lost).toBe(true);
    return inspected;
  } finally {
    svc.runUpdateStep = original;
  }
}

describe('recover unacknowledged update actions', () => {
  test('desktop store opens during the click without waiting for BG', async () => {
    mockPlatformEnv.isDesktop = true;
    const storeUrl = 'https://apps.apple.com/app/id123';
    const opened = openUpdateStore(storeUrl);
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(storeUrl);
    expect(svc.getUpdateInfo).not.toHaveBeenCalled();
    await opened;
  });

  test('an aborted verification cannot reuse its earlier success', async () => {
    const controller = new AbortController();
    const verify = jest.fn(async () => undefined);
    const inspected = await loseReturn(
      'onRunRequest',
      async () => {
        await expect(
          runDownloadWithRetry(verify, 'verifyASC', {
            step: 'verifyASC',
            signal: controller.signal,
          }),
        ).rejects.toBeDefined();
      },
      () => controller.abort(),
    );
    expect(inspected).toEqual([['onInspectRequest', PolicyEvent.ActionFailed]]);
    expect(verify).toHaveBeenCalledTimes(1);
  });
  test.each([
    {
      version: '1.0.0',
      opened: true,
      replaced: false,
      expected: PolicyEvent.Active,
    },
    {
      version: '2.0.0',
      opened: true,
      replaced: true,
      expected: PolicyEvent.Superseded,
    },
    {
      version: '2.0.0',
      opened: true,
      replaced: false,
      expected: PolicyEvent.HandedOff,
    },
    {
      version: '2.0.0',
      opened: false,
      replaced: false,
      expected: PolicyEvent.NotStarted,
    },
    {
      version: '2.0.0',
      opened: undefined,
      replaced: false,
      expected: PolicyEvent.NotStarted,
    },
  ])(
    'store version=$version opened=$opened replaced=$replaced',
    async ({ version, opened, replaced, expected }) => {
      mockPlatformEnv.isNative = true;
      const storeUrl = 'https://apps.apple.com/app/id123';
      const release = {
        latestVersion: version,
        storeUrl,
        status: EAppUpdateStatus.notify,
      };
      svc.getUpdateInfo.mockResolvedValue(release);
      mockOpenUrlExternal.mockResolvedValueOnce(opened);
      const inspected = await loseReturn(
        'onOpenStore',
        () => openUpdateStore(storeUrl),
        () => {
          if (replaced)
            svc.getUpdateInfo.mockResolvedValue({
              ...release,
              latestVersion: '3.0.0',
            });
        },
      );
      expect(inspected).toEqual([['onInspectStore', expected]]);
      expect(mockOpenUrlExternal).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    { code: undefined, expected: PolicyEvent.Succeeded },
    { code: EUpdateErrorCode.cancelled, expected: PolicyEvent.Cancelled },
    { code: EUpdateErrorCode.invalidArgument, expected: PolicyEvent.Rejected },
    { code: EUpdateErrorCode.networkError, expected: PolicyEvent.Transient },
    { code: EUpdateErrorCode.httpError, expected: PolicyEvent.UrlExpired },
    { code: 'budget', expected: PolicyEvent.ActionFailed },
  ] as const)('request evidence $code', async ({ code, expected }) => {
    const op = jest.fn(async () => 'body');
    if (code && code !== 'budget')
      op.mockRejectedValueOnce(
        createUpdateError({
          code,
          step: 'download',
          httpStatus: code === EUpdateErrorCode.httpError ? 403 : undefined,
        }),
      );
    const inspected = await loseReturn('onRunRequest', async () => {
      const request = runDownloadWithRetry(op, 'downloadPackage', {
        recordAttempt: async () => ({ givenUp: code === 'budget' }),
        refreshUrl: async () => true,
      });
      if (
        code === 'budget' ||
        code === EUpdateErrorCode.cancelled ||
        code === EUpdateErrorCode.invalidArgument
      )
        await expect(request).rejects.toBeDefined();
      else await expect(request).resolves.toBe('body');
    });
    expect(inspected).toEqual([['onInspectRequest', expected]]);
    const retried =
      code === EUpdateErrorCode.httpError ||
      code === EUpdateErrorCode.networkError;
    if (code === 'budget') expect(op).not.toHaveBeenCalled();
    else expect(op).toHaveBeenCalledTimes(retried ? 2 : 1);
  });
});

describe('generated update transfer machine', () => {
  const jsBundle = {
    downloadUrl: 'https://cdn.onekey.so/full.zip',
    sha256: 'a'.repeat(64),
    signature: 'full-sig',
    diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
    diffSha256: 'b'.repeat(64),
    diffSignature: 'diff-sig',
  };
  const receipt = { ...jsBundle, latestVersion: '1.0.0', bundleVersion: '55' };
  const target = {
    downloadedEvent: receipt,
    latestVersion: '1.0.0',
    jsBundleVersion: '55',
    jsBundle,
    status: EAppUpdateStatus.verifyPackage,
    updateStrategy: EUpdateStrategy.manual,
  };

  beforeEach(() => {
    svc.getUpdateInfo.mockResolvedValue(target);
    svc.getDownloadEvent.mockResolvedValue(receipt);
    bundleUpd.downloadBundle.mockResolvedValue(receipt);
    bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundle.mockResolvedValue(undefined);
    bundleUpd.clearDownload.mockResolvedValue(undefined);
  });

  test('a failed BG ownership read records a lost request without repeating the transfer', async () => {
    const { result } = renderHook(() => useDownloadPackage());
    const inspected = await loseReturn(
      'onRunRequest',
      () => result.current.downloadPackage(),
      () => {
        svc.getUpdateInfo.mockRejectedValueOnce(
          createUpdateError({
            code: EUpdateErrorCode.storageError,
            step: 'download',
          }),
        );
      },
    );
    expect(inspected).toEqual([['onInspectRequest', PolicyEvent.ActionFailed]]);
    expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
    expect(svc.updateDownloadedEvent).not.toHaveBeenCalled();
    expect(svc.downloadPackageFailed).toHaveBeenCalledTimes(1);
    expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'download',
        code: EUpdateErrorCode.storageError,
      }),
      expect.objectContaining({ attemptId: expect.any(String) }),
    );
    expect(bundleUpd.downloadBundleASC).not.toHaveBeenCalled();
  });

  test('a newer attempt cannot inherit a successful transport receipt', async () => {
    const { result } = renderHook(() => useDownloadPackage());
    const inspected = await loseReturn(
      'onRunRequest',
      () => result.current.downloadPackage(),
      () => {
        svc.getUpdateInfo.mockResolvedValue({
          ...target,
          status: EAppUpdateStatus.downloadPackage,
          currentUpdateAttemptId: 'new-attempt',
        });
      },
    );
    expect(inspected).toEqual([['onInspectRequest', PolicyEvent.Cancelled]]);
    expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
    expect(svc.updateDownloadedEvent).not.toHaveBeenCalled();
    expect(svc.cancelInFlightUpdate).not.toHaveBeenCalled();
  });

  const failures = [
    EUpdateErrorCode.invalidArgument,
    EUpdateErrorCode.storageError,
    EUpdateErrorCode.cancelled,
    EUpdateErrorCode.timeout,
  ] as const;
  describe.each([false, true])('native errors with incremental=%s', (diff) => {
    beforeEach(() => {
      if (!diff) {
        const full = {
          ...receipt,
          diffDownloadUrl: undefined,
          diffSha256: undefined,
          diffSignature: undefined,
        };
        svc.getUpdateInfo.mockResolvedValue({
          ...target,
          jsBundle: full,
          downloadedEvent: full,
        });
        bundleUpd.downloadBundle.mockResolvedValue(full);
        svc.getDownloadEvent.mockResolvedValue(full);
      }
    });

    test.each([
      {
        result: 'complete',
        expected: diff
          ? PolicyEvent.DiffDownloaded
          : PolicyEvent.FullDownloaded,
      },
      { result: 'fallback', expected: PolicyEvent.FullDownloaded },
      { result: 'replaced', expected: PolicyEvent.Superseded },
      { result: 'missing', expected: PolicyEvent.ActionFailed },
      { result: 'changed-receipt', expected: PolicyEvent.ActionFailed },
      { result: 'read-failed', expected: PolicyEvent.ActionFailed },
      {
        result: EUpdateErrorCode.invalidArgument,
        expected: PolicyEvent.Rejected,
      },
      {
        result: EUpdateErrorCode.storageError,
        expected: PolicyEvent.ActionFailed,
      },
      { result: EUpdateErrorCode.cancelled, expected: PolicyEvent.Cancelled },
      { result: EUpdateErrorCode.timeout, expected: PolicyEvent.Transient },
    ] as const)(
      'recover download from $result',
      async ({ result: evidence, expected }) => {
        const initial = await svc.getUpdateInfo();
        if (evidence === 'fallback')
          bundleUpd.downloadBundle.mockResolvedValueOnce({
            ...receipt,
            diffDownloadUrl: undefined,
            diffSha256: undefined,
            diffSignature: undefined,
          });
        let live = initial;
        svc.downloadPackage.mockImplementationOnce(
          async (_info: unknown, id: string) => {
            live = {
              ...initial,
              status: EAppUpdateStatus.downloadPackage,
              currentUpdateAttemptId: id,
              downloadedEvent: undefined,
            };
            svc.getUpdateInfo.mockImplementation(() => Promise.resolve(live));
            return true;
          },
        );
        svc.updateDownloadedEvent.mockImplementationOnce(
          async (artifact: unknown) => {
            if (
              evidence !== 'complete' &&
              evidence !== 'fallback' &&
              evidence !== 'replaced' &&
              evidence !== 'changed-receipt' &&
              evidence !== 'read-failed' &&
              evidence !== 'missing'
            )
              throw createUpdateError({ step: 'download', code: evidence });
            live = { ...live, downloadedEvent: artifact };
            svc.getDownloadEvent.mockResolvedValue(artifact);
            return true;
          },
        );
        const { result } = renderHook(() => useDownloadPackage());
        const inspected = await loseReturn(
          diff ? 'onDownloadDiff' : 'onDownloadFull',
          () => result.current.downloadPackage(),
          () => {
            if (evidence === 'replaced')
              live = { ...live, currentUpdateAttemptId: 'next' };
            if (evidence === 'missing')
              live = { ...live, downloadedEvent: undefined };
            if (evidence === 'changed-receipt')
              live = {
                ...live,
                downloadedEvent: {
                  ...live.downloadedEvent,
                  sha256: 'c'.repeat(64),
                },
              };
            if (evidence === 'read-failed')
              svc.getUpdateInfo.mockRejectedValueOnce(
                new OneKeyLocalError('BG unavailable'),
              );
          },
        );
        expect(inspected).toEqual([
          [diff ? 'onInspectDownload' : 'onInspectFull', expected],
        ]);
        expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
        expect(svc.updateDownloadedEvent).toHaveBeenCalledTimes(1);
        if (evidence === 'replaced') {
          expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
        }
        if (
          evidence === 'missing' ||
          evidence === 'changed-receipt' ||
          evidence === 'read-failed'
        ) {
          expect(svc.downloadPackageFailed).toHaveBeenCalledTimes(1);
          expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
            expect.objectContaining({
              step: 'download',
              code: EUpdateErrorCode.storageError,
            }),
            expect.objectContaining({ attemptId: live.currentUpdateAttemptId }),
          );
        }
        expect(bundleUpd.downloadBundleASC).toHaveBeenCalledTimes(
          expected === PolicyEvent.DiffDownloaded ||
            expected === PolicyEvent.FullDownloaded
            ? 1
            : 0,
        );
      },
    );

    test('transient admission error stops before native transfer', async () => {
      svc.downloadPackage.mockRejectedValueOnce(
        createUpdateError({ code: EUpdateErrorCode.timeout, step: 'download' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });
      expect(svc.downloadPackage).toHaveBeenCalledTimes(1);
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(svc.readyToInstall).not.toHaveBeenCalled();
    });

    test.each(['downloadASC', 'verifyASC', 'verifyPackage'])(
      'a new target before %s suppresses the obsolete native effect',
      async (step) => {
        const replace = () => {
          svc.getUpdateInfo.mockResolvedValue({
            ...target,
            jsBundleVersion: '99',
          });
        };
        if (step === 'downloadASC')
          svc.updateDownloadedEvent.mockImplementationOnce(async () => {
            replace();
            return true;
          });
        if (step === 'verifyASC')
          bundleUpd.downloadBundleASC.mockImplementationOnce(async () =>
            replace(),
          );
        if (step === 'verifyPackage')
          bundleUpd.verifyBundleASC.mockImplementationOnce(async () =>
            replace(),
          );
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.downloadPackage();
        });
        expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
        if (step === 'downloadASC')
          expect(bundleUpd.downloadBundleASC).not.toHaveBeenCalled();
        if (step === 'verifyASC')
          expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
        expect(bundleUpd.verifyBundle).not.toHaveBeenCalled();
        expect(svc.readyToInstall).not.toHaveBeenCalled();
      },
    );
    test.each(
      failures.flatMap((code) =>
        (['downloadASC', 'verifyPackage'] as const).map((step) => ({
          step,
          code,
        })),
      ),
    )('$step rejects $code before publication', async ({ step, code }) => {
      const effect =
        step === 'downloadASC'
          ? bundleUpd.downloadBundleASC
          : bundleUpd.verifyBundle;
      effect.mockRejectedValueOnce(createUpdateError({ step, code }));
      svc.cancelInFlightUpdate.mockResolvedValue(true);
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });
      expect(effect).toHaveBeenCalledTimes(1);
      expect(svc.readyToInstall).not.toHaveBeenCalled();
      expect(svc.cancelInFlightUpdate).toHaveBeenCalledTimes(
        code === EUpdateErrorCode.cancelled ? 1 : 0,
      );
      if (step === 'downloadASC')
        expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
    });
  });

  test.each([
    EUpdateErrorCode.invalidArgument,
    EUpdateErrorCode.storageError,
    EUpdateErrorCode.cancelled,
    EUpdateErrorCode.packageMissing,
  ])('full signature failure %s never retries the delta', async (code) => {
    const full = {
      ...receipt,
      diffDownloadUrl: undefined,
      diffSha256: undefined,
      diffSignature: undefined,
    };
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      jsBundle: full,
      downloadedEvent: full,
    });
    bundleUpd.downloadBundle.mockResolvedValue(full);
    svc.getDownloadEvent.mockResolvedValue(full);
    bundleUpd.verifyBundleASC.mockRejectedValueOnce(
      createUpdateError({ step: 'verifyASC', code }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
    expect(bundleUpd.verifyBundle).not.toHaveBeenCalled();
    expect(svc.recoverMissingDiff).not.toHaveBeenCalled();
  });

  test.each(failures)(
    'failure while persisting cancellation (%s) stops the transfer',
    async (code) => {
      bundleUpd.verifyBundle.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.cancelled,
          step: 'verifyPackage',
        }),
      );
      svc.cancelInFlightUpdate.mockRejectedValueOnce(
        createUpdateError({ code, step: 'cleanup' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });
      expect(svc.cancelInFlightUpdate).toHaveBeenCalledTimes(1);
      expect(svc.readyToInstall).not.toHaveBeenCalled();
      expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
    },
  );

  test.each(failures)(
    'failure while recording verification error (%s) cannot publish',
    async (code) => {
      bundleUpd.verifyBundle.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.integrityFailed,
          step: 'verifyPackage',
        }),
      );
      svc.verifyPackageFailed.mockRejectedValueOnce(
        createUpdateError({ code, step: 'cleanup' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });
      expect(svc.verifyPackageFailed).toHaveBeenCalledTimes(1);
      expect(svc.readyToInstall).not.toHaveBeenCalled();
    },
  );

  test.each(failures)(
    'failed transfer read %s never starts a download',
    async (code) => {
      svc.getUpdateInfo.mockRejectedValueOnce(
        createUpdateError({ code, step: 'download' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(svc.readyToInstall).not.toHaveBeenCalled();
    },
  );

  test.each(
    failures.flatMap((code) => [true, false].map((valid) => ({ code, valid }))),
  )(
    'retry storage rejects $code with valid receipt $valid',
    async ({ code, valid }) => {
      const status = EAppUpdateStatus.verifyASCFailed;
      svc.getUpdateInfo.mockResolvedValue({
        ...target,
        status,
        downloadedEvent: valid ? receipt : undefined,
        updateError: { code: EUpdateErrorCode.networkError, step: 'verifyASC' },
      });
      svc.prepareUserUpdateRetry.mockRejectedValueOnce(
        createUpdateError({ code, step: 'cleanup' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.requestTransfer(status);
      });
      expect(svc.prepareUserUpdateRetry).toHaveBeenCalledTimes(1);
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
    },
  );

  test.each([EUpdateErrorCode.cancelled, EUpdateErrorCode.storageError])(
    'publication failure %s does not run the installer',
    async (code) => {
      svc.readyToInstall.mockRejectedValueOnce(
        createUpdateError({ code, step: 'verifyPackage' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });
      expect(svc.readyToInstall).toHaveBeenCalledTimes(1);
      expect(bundleUpd.installBundle).not.toHaveBeenCalled();
    },
  );

  test.each([
    [EAppUpdateStatus.downloadASCFailed, 'downloadASC'],
    [EAppUpdateStatus.verifyASCFailed, 'verifyASC'],
    [EAppUpdateStatus.verifyPackageFailed, 'verifyPackage'],
  ] as const)(
    'manual retry for %s preserves the receipt and enters %s',
    async (status, step) => {
      svc.getUpdateInfo.mockResolvedValue({
        ...target,
        status,
        downloadedEvent: receipt,
        updateError: { code: EUpdateErrorCode.networkError, step },
      });
      const { result } = renderHook(() => useDownloadPackage());
      svc.canDownloadCurrentTarget
        .mockResolvedValueOnce(false)
        .mockResolvedValue(true);
      await act(async () => {
        await result.current.requestTransfer(status);
      });
      expect(svc[step]).not.toHaveBeenCalled();
      await act(async () => {
        await result.current.requestTransfer(status);
      });
      expect(svc.prepareUserUpdateRetry).toHaveBeenCalledWith(
        expect.objectContaining({
          expected: expect.objectContaining({ status }),
          preserveArtifact: true,
        }),
      );
      expect(
        svc.prepareUserUpdateRetry.mock.invocationCallOrder[0],
      ).toBeLessThan(svc.canDownloadCurrentTarget.mock.invocationCallOrder[0]);
      expect(svc[step]).toHaveBeenCalledWith(true, undefined);
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(bundleUpd.downloadBundleASC).toHaveBeenCalledTimes(
        step === 'downloadASC' ? 1 : 0,
      );
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(
        step === 'verifyPackage' ? 0 : 1,
      );
      expect(svc.readyToInstall).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    EUpdateErrorCode.securityRejected,
    EUpdateErrorCode.integrityFailed,
  ])('restarts the download after %s', async (code) => {
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      status: EAppUpdateStatus.verifyASCFailed,
      downloadedEvent: receipt,
      updateError: { code, step: 'verifyASC' },
    });
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage({ userInitiated: true });
    });
    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        preserveArtifact: false,
        expected: expect.objectContaining({
          status: EAppUpdateStatus.verifyASCFailed,
        }),
      }),
    );
    expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
    expect(svc.verifyASC).toHaveBeenCalledWith(false, expect.any(String));
  });

  test('manual snapshot failure surfaces an error before any writes', async () => {
    svc.getUpdateInfo.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage({ userInitiated: true });
    });
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(svc.downloadPackage).not.toHaveBeenCalled();
    expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
  });

  test('a preserved retry stops if the BG receipt was replaced', async () => {
    const status = EAppUpdateStatus.verifyASCFailed;
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      status,
      updateError: { code: EUpdateErrorCode.networkError, step: 'verifyASC' },
    });
    svc.prepareUserUpdateRetry.mockResolvedValueOnce({
      ...target,
      status,
      jsBundleVersion: '99',
    });
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.requestTransfer(status);
    });
    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledTimes(1);
    expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test.each(failures)(
    'desktop preparation fails closed on %s',
    async (code) => {
      mockPlatformEnv.isDesktop = true;
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        downloadUrl: 'https://cdn.onekey.so/app.exe',
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.verifyDesktopAppShellBeforeDownload.mockRejectedValueOnce(
        createUpdateError({ code, step: 'download' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });
      expect(svc.verifyDesktopAppShellBeforeDownload).toHaveBeenCalledTimes(1);
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    },
  );

  test('a superseded retry cannot start a replacement download', async () => {
    svc.prepareUserUpdateRetry.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.requestTransfer(EAppUpdateStatus.failed);
    });
    expect(svc.downloadPackage).not.toHaveBeenCalled();
    expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
  });

  test.each([
    ['target changed', { refreshed: false, superseded: true }],
    [
      'diff withdrawn',
      { refreshed: true, jsBundleDownloadUrl: jsBundle.downloadUrl },
    ],
    [
      'diff replaced',
      {
        refreshed: true,
        jsBundleDownloadUrl: jsBundle.downloadUrl,
        jsBundleDiffDownloadUrl: 'https://cdn.onekey.so/new.zip',
        jsBundleDiffFileSize: 384,
        jsBundleDiffSha256: 'c'.repeat(64),
        jsBundleDiffSignature: 'new-signature',
      },
    ],
  ] as const)(
    '403 then %s stops without cancelling or writing the replacement',
    async (reason, response) => {
      const send = jest.spyOn(Machine.prototype, 'send');
      try {
        svc.refreshDownloadUrlForRetry.mockResolvedValueOnce(response);
        svc.clearReplacedDiff.mockResolvedValue(false);
        bundleUpd.downloadBundle.mockRejectedValueOnce(
          createUpdateError({
            code: EUpdateErrorCode.httpError,
            step: 'download',
            httpStatus: 403,
          }),
        );
        const { result } = renderHook(() => useDownloadPackage());
        await act(async () => {
          await result.current.downloadPackage();
        });
        expect(svc.clearReplacedDiff).toHaveBeenCalledTimes(
          reason === 'target changed' ? 0 : 1,
        );
        await expect(send.mock.results[0].value).resolves.toBe(
          PolicyState.Stopped,
        );
        expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
        expect(svc.cancelInFlightUpdate).not.toHaveBeenCalled();
        expect(svc.downloadPackageFailed).not.toHaveBeenCalled();
        expect(svc.updateDownloadedEvent).not.toHaveBeenCalled();
      } finally {
        send.mockRestore();
      }
    },
  );

  test('a desktop prepare timeout preserves the retryable package stage', async () => {
    mockPlatformEnv.isDesktop = true;
    const send = jest.spyOn(Machine.prototype, 'send');
    try {
      const shell = {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.exe',
      };
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: shell,
        ...shell,
        status: EAppUpdateStatus.verifyPackage,
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue(shell);
      appUpd.verifyPackage.mockResolvedValue(undefined);
      svc.readyToInstall.mockRejectedValueOnce(
        createUpdateError({ code: EUpdateErrorCode.timeout, step: 'install' }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyPackage();
      });
      expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
        { code: EUpdateErrorCode.timeout, step: 'verifyPackage' },
        undefined,
      );
      await expect(send.mock.results[0].value).resolves.toBe(
        PolicyState.RetryPackage,
      );
    } finally {
      send.mockRestore();
      mockPlatformEnv.isDesktop = false;
    }
  });

  test('one transfer command runs each effect once and waits for ready publication', async () => {
    const send = jest.spyOn(Machine.prototype, 'send');
    try {
      bundleUpd.downloadBundle.mockResolvedValueOnce({
        ...receipt,
        headers: {},
        skipGPGVerification: false,
      });
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.downloadPackage();
      });
      expect(send.mock.calls.map(([event]) => event)).toEqual([
        PolicyEvent.Transfer,
        PolicyEvent.Transport,
        PolicyEvent.Transport,
      ]);
      expect(send).toHaveBeenCalledWith(PolicyEvent.Transfer);
      await expect(send.mock.results[0].value).resolves.toBe(PolicyState.Ready);
      const [stored, id] = svc.updateDownloadedEvent.mock.calls[0];
      expect(stored).not.toHaveProperty('headers');
      expect(stored).not.toHaveProperty('skipGPGVerification');
      expect(svc.downloadPackage).toHaveBeenCalledWith(target, id, false);
      expect(svc.verifyASC).toHaveBeenCalledWith(false, id);
      expect(svc.readyToInstall).toHaveBeenCalledWith(
        id,
        expect.objectContaining({ status: EAppUpdateStatus.verifyPackage }),
      );
      const effects = [
        bundleUpd.downloadBundle,
        svc.updateDownloadedEvent,
        bundleUpd.downloadBundleASC,
        bundleUpd.verifyBundleASC,
        bundleUpd.verifyBundle,
        svc.readyToInstall,
      ];
      let previous = 0;
      for (const effect of effects) {
        expect(effect).toHaveBeenCalledTimes(1);
        expect(effect.mock.invocationCallOrder[0]).toBeGreaterThan(previous);
        previous = effect.mock.invocationCallOrder[0];
      }
    } finally {
      send.mockRestore();
    }
  });

  test('a failed preflight never reaches native download', async () => {
    svc.getUpdateInfo.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'download',
      }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(svc.downloadPackage).not.toHaveBeenCalled();
    expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
  });

  test.each([
    EUpdateErrorCode.cancelled,
    EUpdateErrorCode.timeout,
    EUpdateErrorCode.integrityFailed,
  ])('diff cleanup preserves %s', async (code) => {
    bundleUpd.verifyBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      }),
    );
    svc.recoverMissingDiff.mockRejectedValueOnce(
      createUpdateError({ code, step: 'cleanup' }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyPackage();
    });
    expect(svc.recoverMissingDiff).toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
    if (code === EUpdateErrorCode.cancelled)
      expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
    else
      expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
        expect.objectContaining({ code }),
        undefined,
      );
  });

  test('failed cleanup cannot mark a diff as cleared or publish ready', async () => {
    bundleUpd.verifyBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      }),
    );
    svc.recoverMissingDiff.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.storageError,
        step: 'cleanup',
      }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyPackage();
    });
    expect(svc.verifyPackageFailed).toHaveBeenCalledWith(
      expect.objectContaining({ code: EUpdateErrorCode.storageError }),
      undefined,
    );
    expect(svc.reconcileAppShellPackage).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(bundleUpd.downloadBundle).toHaveBeenCalledWith(
      expect.objectContaining({ diffDownloadUrl: jsBundle.diffDownloadUrl }),
    );
  });

  test('a full-only transfer rejects a stale diff receipt from the host', async () => {
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      jsBundle: { ...jsBundle, diffDownloadUrl: undefined },
    });
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(bundleUpd.downloadBundle).toHaveBeenCalledWith(
      expect.objectContaining({ diffDownloadUrl: undefined }),
    );
    expect(svc.updateDownloadedEvent).not.toHaveBeenCalled();
    expect(svc.downloadPackageFailed).toHaveBeenCalledWith(
      expect.objectContaining({ code: EUpdateErrorCode.integrityFailed }),
      expect.objectContaining({ terminal: false }),
    );
    expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
  });

  test('a rejected signature stops before package verification and fallback', async () => {
    bundleUpd.verifyBundleASC.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.securityRejected,
        step: 'verifyASC',
      }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(svc.verifyASCFailed).toHaveBeenCalledWith(
      expect.objectContaining({ code: EUpdateErrorCode.securityRejected }),
      expect.any(String),
    );
    expect(bundleUpd.verifyBundle).not.toHaveBeenCalled();
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test('a denied signature stage stops before native verification', async () => {
    svc.verifyASC.mockResolvedValueOnce(false);
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(bundleUpd.downloadBundleASC).toHaveBeenCalledTimes(1);
    expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
    expect(bundleUpd.verifyBundle).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test.each([
    ['missing diff', EUpdateErrorCode.packageMissing, true, true],
    [
      'missing full despite advertised diff',
      EUpdateErrorCode.packageMissing,
      false,
      false,
    ],
    ['security rejection', EUpdateErrorCode.securityRejected, true, false],
  ] as const)('package check handles %s', async (_, code, diff, fallback) => {
    if (!diff)
      svc.getDownloadEvent.mockResolvedValue({
        ...receipt,
        diffDownloadUrl: undefined,
        diffSha256: undefined,
        diffSignature: undefined,
      });
    bundleUpd.verifyBundle.mockRejectedValueOnce(
      createUpdateError({ code, step: 'verifyPackage' }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyPackage();
    });
    expect(svc.verifyPackage).toHaveBeenCalledWith(true, undefined);
    expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
    expect(bundleUpd.verifyBundle).toHaveBeenCalledTimes(1);
    expect(svc.recoverMissingDiff).toHaveBeenCalledTimes(fallback ? 1 : 0);
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test('a missing diff after a signed URL renewal uses the renewed snapshot', async () => {
    const prior = {
      ...target,
      status: EAppUpdateStatus.verifyASC,
      currentUpdateAttemptId: 'retry',
    };
    const downloadUrl = 'https://cdn.onekey.so/new-full.zip';
    const snapshot = {
      ...prior,
      jsBundle: { ...jsBundle, downloadUrl },
      downloadedEvent: { ...receipt, downloadUrl },
    };
    svc.getUpdateInfo.mockResolvedValue(prior);
    svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
      refreshed: true,
      jsBundleDownloadUrl: downloadUrl,
      snapshot,
    });
    bundleUpd.verifyBundleASC
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.httpError,
          httpStatus: 403,
          step: 'verifyASC',
        }),
      )
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyASC',
        }),
      );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyASC();
    });
    expect(bundleUpd.verifyBundleASC).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ downloadUrl }),
    );
    expect(svc.recoverMissingDiff).toHaveBeenCalledWith(snapshot);
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test.each([EUpdateErrorCode.storageError, EUpdateErrorCode.cancelled])(
    'renewal during signature verification preserves %s',
    async (code) => {
      svc.getUpdateInfo.mockResolvedValue({
        ...target,
        status: EAppUpdateStatus.verifyASC,
        currentUpdateAttemptId: 'retry',
      });
      svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
        refreshed: false,
        refreshError: { code, step: 'download' },
      });
      bundleUpd.verifyBundleASC.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.httpError,
          httpStatus: 403,
          step: 'verifyASC',
        }),
      );
      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyASC();
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
      expect(svc.recoverMissingDiff).not.toHaveBeenCalled();
      expect(svc.readyToInstall).not.toHaveBeenCalled();
      if (code === EUpdateErrorCode.cancelled) {
        expect(svc.cancelInFlightUpdate).toHaveBeenCalledWith(
          expect.objectContaining({ attemptId: 'retry' }),
        );
        expect(svc.verifyASCFailed).not.toHaveBeenCalled();
      } else {
        expect(svc.cancelInFlightUpdate).not.toHaveBeenCalled();
        expect(svc.verifyASCFailed).toHaveBeenCalledWith(
          expect.objectContaining({ code, step: 'verifyASC' }),
          'retry',
        );
      }
    },
  );

  test.each([
    [EAppUpdateStatus.downloadPackage, 'replacement'],
    [EAppUpdateStatus.downloadASC, 'replacement'],
    [EAppUpdateStatus.verifyASC, 'replacement'],
    [EAppUpdateStatus.verifyPackage, 'replacement'],
    [EAppUpdateStatus.verifyASC, 'status'],
    [EAppUpdateStatus.verifyASC, 'timeout'],
  ] as const)(
    'cold %s cannot take over a transfer after a mutex wait (%s)',
    async (status, change) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        __resetAppUpdateForegroundForTests,
        useAppUpdateForegroundEffects,
      } =
        require('./AppUpdateForeground') as typeof import('./AppUpdateForeground');
      __resetAppUpdateForegroundForTests();
      const initial = { ...target, status, currentUpdateAttemptId: 'first' };
      setAtom(initial);
      svc.reconcileAppShellPackage.mockResolvedValue(initial);
      svc.getUpdateInfo.mockResolvedValue(initial);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      retainDownloadMutexUntil(pending);
      const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));
      try {
        await act(async () => {
          await jest.advanceTimersByTimeAsync(1);
        });
        const waiting = getInFlightDownloadPackage();
        expect(waiting).not.toBeNull();
        const replacement =
          change === 'status'
            ? { ...initial, status: EAppUpdateStatus.verifyPackage }
            : {
                ...initial,
                currentUpdateAttemptId: 'replacement',
                downloadedEvent: change === 'timeout' ? receipt : undefined,
              };
        svc.getUpdateInfo.mockResolvedValue(replacement);
        const settled = jest.fn();
        if (change === 'timeout') {
          scheduleAfterPendingNativeOperation(settled);
          await act(async () => {
            await jest.advanceTimersByTimeAsync(5100);
          });
        }
        await act(async () => {
          release();
          await waiting;
          await jest.runAllTimersAsync();
        });
        if (change === 'timeout') expect(settled).toHaveBeenCalledTimes(1);
        expect(svc.getUpdateInfo).toHaveBeenCalled();
        expect(svc.getDownloadEvent).not.toHaveBeenCalled();
        expect(svc.prepareUserUpdateRetry).not.toHaveBeenCalled();
        expect(svc.downloadPackage).not.toHaveBeenCalled();
        expect(svc.downloadASC).not.toHaveBeenCalled();
        expect(svc.verifyASC).not.toHaveBeenCalled();
        expect(svc.verifyPackage).not.toHaveBeenCalled();
        expect(svc.readyToInstall).not.toHaveBeenCalled();
      } finally {
        release();
        unmount();
      }
    },
  );

  test('a cold signature resume discards a receipt for a different archive', async () => {
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      status: EAppUpdateStatus.verifyASC,
      downloadedEvent: { ...receipt, sha256: 'c'.repeat(64) },
    });
    svc.downloadPackage.mockResolvedValueOnce(false);
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyASC();
    });
    expect(svc.prepareUserUpdateRetry).toHaveBeenCalledWith(
      expect.objectContaining({ preserveArtifact: false }),
    );
    expect(svc.downloadPackage).toHaveBeenCalledTimes(1);
    expect(bundleUpd.verifyBundleASC).not.toHaveBeenCalled();
  });

  test('stale UI actions cannot transfer or install a replacement attempt', async () => {
    const intent = updateIntent({
      ...target,
      updateAt: 0,
      currentUpdateAttemptId: 'previous',
    });
    svc.getUpdateInfo.mockResolvedValue({
      ...target,
      currentUpdateAttemptId: 'current',
      status: EAppUpdateStatus.notify,
    });
    const { result } = renderHook(() => useDownloadPackage());
    const success = jest.fn();
    const failure = jest.fn();
    await act(async () => {
      await result.current.requestTransfer(EAppUpdateStatus.notify, intent);
      svc.getUpdateInfo.mockResolvedValue({
        ...target,
        currentUpdateAttemptId: 'current',
        status: EAppUpdateStatus.ready,
      });
      await result.current.installPackage(success, failure, {
        intent,
        userInitiated: true,
      });
    });
    expect(svc.downloadPackage).not.toHaveBeenCalled();
    expect(bundleUpd.installBundle).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(failure).not.toHaveBeenCalled();
  });

  test('the service receives the original attempt when the target changes', async () => {
    const captured = { ...target, currentUpdateAttemptId: 'original' };
    svc.getUpdateInfo.mockResolvedValueOnce(captured);
    svc.recoverMissingDiff.mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundle.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyPackage();
    });
    expect(bundleUpd.verifyBundle).toHaveBeenCalledTimes(1);
    expect(svc.recoverMissingDiff).toHaveBeenCalledWith({
      ...captured,
      downloadedEvent: receipt,
    });
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    expect(svc.verifyPackageFailed).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });
});

describe('useDownloadPackage incremental diff orchestration', () => {
  test.each([
    EUpdateErrorCode.invalidArgument,
    EUpdateErrorCode.cancelled,
    EUpdateErrorCode.storageError,
  ])('incremental download exits before verification on %s', async (code) => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      fileSize: 2048,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '50',
      jsBundle,
      updateStrategy: EUpdateStrategy.silent,
    });
    bundleUpd.downloadBundle.mockRejectedValueOnce(
      createUpdateError({ code, step: 'download' }),
    );
    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });
    expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
    expect(bundleUpd.downloadBundleASC).not.toHaveBeenCalled();
    expect(svc.readyToInstall).not.toHaveBeenCalled();
  });

  test('forwards diff metadata to BundleUpdate.downloadBundle and preserves it in downloadedEvent', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      fileSize: 2048,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '50',
      jsBundle,
      updateStrategy: EUpdateStrategy.silent,
    });
    bundleUpd.downloadBundle.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '50',
      downloadUrl: jsBundle.downloadUrl,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
      diffDownloadUrl: jsBundle.diffDownloadUrl,
      diffFileSize: jsBundle.diffFileSize,
      diffSha256: jsBundle.diffSha256,
      diffSignature: jsBundle.diffSignature,
    });
    bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundle.mockResolvedValue(undefined);

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });

    expect(bundleUpd.downloadBundle).toHaveBeenCalledWith(
      expect.objectContaining({
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      }),
    );
    expect(svc.updateDownloadedEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      }),
      expect.any(String),
    );
  });

  test('clears diff fields in downloadedEvent when downloadBundle falls back to full bundle', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      fileSize: 2048,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '51',
      jsBundle,
      updateStrategy: EUpdateStrategy.silent,
    });
    bundleUpd.downloadBundle.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '51',
      downloadUrl: jsBundle.downloadUrl,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
    });
    bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundle.mockResolvedValue(undefined);

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage();
    });

    expect(svc.updateDownloadedEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        downloadUrl: jsBundle.downloadUrl,
        sha256: jsBundle.sha256,
        diffDownloadUrl: undefined,
        diffFileSize: undefined,
        diffSha256: undefined,
        diffSignature: undefined,
      }),
      expect.any(String),
    );
  });

  test('falls back cleanly to full bundle download after verifyBundleASC fails with packageMissing on a diff update', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      fileSize: 2048,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    svc.getUpdateInfo.mockResolvedValue({
      downloadedEvent: {
        ...jsBundle,
        latestVersion: '1.0.0',
        bundleVersion: '52',
      },
      status: EAppUpdateStatus.verifyASC,
      latestVersion: '1.0.0',
      jsBundleVersion: '52',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    svc.getDownloadEvent.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '52',
      downloadUrl: jsBundle.downloadUrl,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
      diffDownloadUrl: jsBundle.diffDownloadUrl,
      diffFileSize: jsBundle.diffFileSize,
      diffSha256: jsBundle.diffSha256,
      diffSignature: jsBundle.diffSignature,
    });
    bundleUpd.clearDownload.mockResolvedValue(undefined);
    bundleUpd.verifyBundleASC.mockRejectedValueOnce(
      createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyASC',
      }),
    );

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyASC();
    });

    expect(svc.recoverMissingDiff).toHaveBeenCalledTimes(1);
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();

    // Recovery published a new checkpoint before the user confirmed.
    svc.getUpdateInfo.mockResolvedValue({
      status: EAppUpdateStatus.updateIncomplete,
      latestVersion: '1.0.0',
      jsBundleVersion: '52',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    bundleUpd.downloadBundle.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '52',
      downloadUrl: jsBundle.downloadUrl,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
    });
    bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValue(undefined);
    bundleUpd.verifyBundle.mockResolvedValue(undefined);

    await act(async () => {
      await result.current.requestTransfer(EAppUpdateStatus.updateIncomplete);
    });

    expect(bundleUpd.downloadBundle).toHaveBeenCalledWith(
      expect.objectContaining({
        downloadUrl: jsBundle.downloadUrl,
        diffDownloadUrl: undefined,
        diffFileSize: undefined,
        diffSha256: undefined,
        diffSignature: undefined,
      }),
    );
  });

  test('verifyASC refreshes expired full URL on 403 during diff fallback and succeeds', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full-old.zip',
      fileSize: 1024,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    svc.getUpdateInfo.mockResolvedValue({
      downloadedEvent: {
        ...jsBundle,
        latestVersion: '1.0.0',
        bundleVersion: '53',
      },
      status: EAppUpdateStatus.verifyASC,
      latestVersion: '1.0.0',
      jsBundleVersion: '53',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    svc.getDownloadEvent.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '53',
      downloadUrl: jsBundle.downloadUrl,
      fileSize: jsBundle.fileSize,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
      diffDownloadUrl: jsBundle.diffDownloadUrl,
      diffFileSize: jsBundle.diffFileSize,
      diffSha256: jsBundle.diffSha256,
      diffSignature: jsBundle.diffSignature,
    });
    svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
      refreshed: true,
      jsBundleDownloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
    });
    bundleUpd.verifyBundleASC
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.httpError,
          step: 'verifyASC',
          httpStatus: 403,
        }),
      )
      .mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundle.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyASC();
    });

    expect(svc.refreshDownloadUrlForRetry).toHaveBeenCalledTimes(1);
    expect(bundleUpd.verifyBundleASC).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        downloadUrl: 'https://cdn.onekey.so/full-old.zip',
      }),
    );
    expect(bundleUpd.verifyBundleASC).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        downloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
      }),
    );
    expect(svc.readyToInstall).toHaveBeenCalledTimes(1);
    expect(svc.verifyASCFailed).not.toHaveBeenCalled();
  });

  test('desktop verifyASC packageMissing on diff update forces jsBundle reconciliation for full fallback', async () => {
    const prevDesktop = mockPlatformEnv.isDesktop;
    const prevNative = mockPlatformEnv.isNative;
    mockPlatformEnv.isDesktop = true;
    mockPlatformEnv.isNative = false;
    try {
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      };
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: {
          ...jsBundle,
          latestVersion: '1.0.0',
          bundleVersion: '54',
        },
        status: EAppUpdateStatus.verifyASC,
        latestVersion: '1.0.0',
        jsBundleVersion: '54',
        jsBundle,
        updateStrategy: EUpdateStrategy.silent,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '54',
        downloadUrl: jsBundle.downloadUrl,
        fileSize: jsBundle.fileSize,
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      });
      bundleUpd.verifyBundleASC.mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyASC',
        }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      await act(async () => {
        await result.current.verifyASC();
      });

      expect(svc.recoverMissingDiff).toHaveBeenCalledWith(
        expect.objectContaining({
          status: EAppUpdateStatus.verifyASC,
          downloadedEvent: expect.objectContaining({
            diffSha256: jsBundle.diffSha256,
          }),
        }),
      );
      expect(svc.reconcileAppShellPackage).not.toHaveBeenCalled();
      expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
      expect(svc.verifyASCFailed).not.toHaveBeenCalled();
    } finally {
      mockPlatformEnv.isDesktop = prevDesktop;
      mockPlatformEnv.isNative = prevNative;
    }
  });

  test('downloadPackage refreshUrl applies replacement diff metadata atomically and clears stale diff download', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full-old.zip',
      fileSize: 1024,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff-v1.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig-v1',
    };
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '55',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
      refreshed: true,
      jsBundleDownloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
      jsBundleDiffDownloadUrl: 'https://cdn.onekey.so/diff-v2.zip',
      jsBundleDiffFileSize: 384,
      jsBundleDiffSha256: 'c'.repeat(64),
      jsBundleDiffSignature: 'diff-sig-v2',
    });
    bundleUpd.clearDownload.mockResolvedValueOnce(undefined);
    bundleUpd.downloadBundle
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.httpError,
          step: 'download',
          httpStatus: 403,
        }),
      )
      .mockResolvedValueOnce({
        latestVersion: '1.0.0',
        bundleVersion: '55',
        downloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
        diffDownloadUrl: 'https://cdn.onekey.so/diff-v2.zip',
        diffFileSize: 384,
        diffSha256: 'c'.repeat(64),
        diffSignature: 'diff-sig-v2',
      });
    bundleUpd.downloadBundleASC.mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundle.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage({ userInitiated: true });
    });

    expect(svc.clearReplacedDiff).toHaveBeenCalledTimes(1);
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    expect(bundleUpd.downloadBundle).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        downloadUrl: 'https://cdn.onekey.so/full-fresh.zip',
        diffDownloadUrl: 'https://cdn.onekey.so/diff-v2.zip',
        diffFileSize: 384,
        diffSha256: 'c'.repeat(64),
        diffSignature: 'diff-sig-v2',
      }),
    );
  });

  test('downloadPackage refreshUrl switches to full bundle when diffDownloadUrl is removed or replacement diff metadata is incomplete', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full-same.zip',
      fileSize: 1024,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff-v1.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig-v1',
    };
    svc.getUpdateInfo.mockResolvedValue({
      latestVersion: '1.0.0',
      jsBundleVersion: '56',
      jsBundle,
      updateStrategy: EUpdateStrategy.manual,
    });
    svc.refreshDownloadUrlForRetry.mockResolvedValueOnce({
      refreshed: true,
      jsBundleDownloadUrl: 'https://cdn.onekey.so/full-same.zip',
      jsBundleDiffDownloadUrl: undefined,
    });
    bundleUpd.clearDownload.mockResolvedValueOnce(undefined);
    bundleUpd.downloadBundle
      .mockRejectedValueOnce(
        createUpdateError({
          code: EUpdateErrorCode.httpError,
          step: 'download',
          httpStatus: 403,
        }),
      )
      .mockResolvedValueOnce({
        latestVersion: '1.0.0',
        bundleVersion: '56',
        downloadUrl: 'https://cdn.onekey.so/full-same.zip',
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
      });
    bundleUpd.downloadBundleASC.mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundleASC.mockResolvedValueOnce(undefined);
    bundleUpd.verifyBundle.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.downloadPackage({ userInitiated: true });
    });

    expect(svc.clearReplacedDiff).toHaveBeenCalledTimes(1);
    expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    expect(bundleUpd.downloadBundle).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        downloadUrl: 'https://cdn.onekey.so/full-same.zip',
        diffDownloadUrl: undefined,
        diffFileSize: undefined,
        diffSha256: undefined,
        diffSignature: undefined,
      }),
    );
  });

  test('verifyASC preserves prior retryable error instead of recording UNKNOWN when attempt budget is exhausted on entry', async () => {
    const jsBundle = {
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      fileSize: 1024,
      sha256: 'a'.repeat(64),
      signature: 'full-sig',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
      diffFileSize: 256,
      diffSha256: 'b'.repeat(64),
      diffSignature: 'diff-sig',
    };
    const priorFailedInfo = {
      downloadedEvent: {
        ...jsBundle,
        latestVersion: '1.0.0',
        bundleVersion: '57',
      },
      latestVersion: '1.0.0',
      jsBundleVersion: '57',
      jsBundle,
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
    };
    // First getUpdateInfo (before serviceAppUpdate.verifyASC()) returns verifyASCFailed;
    // subsequent getUpdateInfo (in catch block after verifyASC() cleared updateError) returns verifyASC with no error.
    svc.getUpdateInfo.mockResolvedValueOnce(priorFailedInfo).mockResolvedValue({
      ...priorFailedInfo,
      status: EAppUpdateStatus.verifyASC,
      updateError: undefined,
    });
    svc.getDownloadEvent.mockResolvedValue({
      latestVersion: '1.0.0',
      bundleVersion: '57',
      downloadUrl: jsBundle.downloadUrl,
      fileSize: jsBundle.fileSize,
      sha256: jsBundle.sha256,
      signature: jsBundle.signature,
      diffDownloadUrl: jsBundle.diffDownloadUrl,
      diffFileSize: jsBundle.diffFileSize,
      diffSha256: jsBundle.diffSha256,
      diffSignature: jsBundle.diffSignature,
    });
    svc.getDownloadAttemptBudget.mockResolvedValueOnce({
      givenUp: true,
      reason: 'maxAttempts',
    });

    const { result } = renderHook(() => useDownloadPackage());
    await act(async () => {
      await result.current.verifyASC();
    });

    expect(svc.verifyASCFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      }),
      undefined,
    );
  });

  test('verifyASC timeout aborts retries without calling clearDownload so resumable fallback artifacts are preserved', async () => {
    jest.useFakeTimers();
    try {
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      };
      svc.getUpdateInfo.mockResolvedValue({
        downloadedEvent: {
          ...jsBundle,
          latestVersion: '1.0.0',
          bundleVersion: '58',
        },
        latestVersion: '1.0.0',
        jsBundleVersion: '58',
        jsBundle,
        status: EAppUpdateStatus.verifyASC,
        updateStrategy: EUpdateStrategy.seamless,
      });
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '58',
        downloadUrl: jsBundle.downloadUrl,
        fileSize: jsBundle.fileSize,
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      });
      bundleUpd.clearDownload.mockClear();
      bundleUpd.verifyBundleASC.mockReset();
      let finishHungVerify!: () => void;
      // Slow full-bundle fallback transfer still running when stage timeout fires
      bundleUpd.verifyBundleASC.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishHungVerify = resolve;
          }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      let verifyPromise!: Promise<void>;
      act(() => {
        verifyPromise = result.current.verifyASC();
      });

      // Flush microtasks so verifyASCInternal reaches withForegroundStageTimeout
      // before advancing fake timers past the 60m stage timeout + 5s grace window.
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await verifyPromise;
      });

      expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
      expect(svc.verifyASCFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          code: EUpdateErrorCode.timeout,
          step: 'verifyASC',
        }),
        undefined,
      );

      // While the first verifyBundleASC call is still unsettled, a concurrent
      // resume must wait behind it (no collision) and then execute once it settles.
      bundleUpd.verifyBundleASC.mockResolvedValueOnce(undefined);
      bundleUpd.verifyBundle.mockResolvedValueOnce(undefined);
      let queuedResume!: Promise<void>;
      let coalescedResume!: Promise<void>;
      act(() => {
        queuedResume = result.current.verifyASC();
        coalescedResume = result.current.verifyASC();
      });
      expect(coalescedResume).toBe(queuedResume);
      await act(async () => {
        for (let i = 0; i < 4; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

      // Once the original native call settles, the single coalesced queued
      // resume runs automatically without requiring another caller.
      finishHungVerify();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3500);
        await queuedResume;
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('queued mobile verifyASC retry skips cleanly instead of marking update incomplete when metadata repair resets state to notify', async () => {
    jest.useFakeTimers();
    mockPlatformEnv.isNative = true;
    mockPlatformEnv.isDesktop = false;
    try {
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff-old.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig-old',
      };
      const initialVerifyInfo = {
        downloadedEvent: {
          ...jsBundle,
          latestVersion: '1.0.0',
          bundleVersion: '58',
        },
        latestVersion: '1.0.0',
        jsBundleVersion: '58',
        jsBundle,
        status: EAppUpdateStatus.verifyASC,
        updateStrategy: EUpdateStrategy.manual,
      };
      svc.getUpdateInfo.mockResolvedValue(initialVerifyInfo);
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '58',
        downloadUrl: jsBundle.downloadUrl,
        fileSize: jsBundle.fileSize,
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      });

      let finishHungVerify!: () => void;
      bundleUpd.verifyBundleASC.mockReset();
      bundleUpd.verifyBundleASC.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishHungVerify = resolve;
          }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      let firstVerify!: Promise<void>;
      act(() => {
        firstVerify = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await firstVerify;
      });

      // Queue a retry while the prior native verification call is still unsettled.
      let queuedRetry!: Promise<void>;
      act(() => {
        queuedRetry = result.current.verifyASC();
      });

      // Before the prior native call settles, a release refresh repairs diff
      // metadata: state moves to notify and downloadedEvent is cleared.
      svc.getUpdateInfo.mockResolvedValue({
        latestVersion: '1.0.0',
        jsBundleVersion: '58',
        jsBundle: {
          ...jsBundle,
          diffDownloadUrl: 'https://cdn.onekey.so/diff-repaired.zip',
          diffSha256: 'c'.repeat(64),
          diffSignature: 'diff-sig-repaired',
        },
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.manual,
      });
      svc.getDownloadEvent.mockResolvedValue(null);
      svc.reconcileAppShellPackage.mockClear();
      svc.verifyASCFailed.mockClear();
      svc.verifyASC.mockClear();
      mockDialogShow.mockClear();

      finishHungVerify();
      await act(async () => {
        await queuedRetry;
      });

      expect(svc.reconcileAppShellPackage).not.toHaveBeenCalled();
      expect(svc.verifyASCFailed).not.toHaveBeenCalled();
      expect(svc.verifyASC).not.toHaveBeenCalled();
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test.each([false, true])(
    'late verification via foreground entry runs once (second waiter=%s)',
    async (secondWaiter) => {
      jest.useFakeTimers();
      mockPlatformEnv.isNative = true;
      mockPlatformEnv.isDesktop = false;
      try {
        const jsBundle = {
          downloadUrl: 'https://cdn.onekey.so/full.zip',
          fileSize: 1024,
          sha256: 'a'.repeat(64),
          signature: 'full-sig',
          diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
          diffFileSize: 256,
          diffSha256: 'b'.repeat(64),
          diffSignature: 'diff-sig',
        };
        const updateInfo = {
          latestVersion: '1.0.0',
          jsBundleVersion: '58',
          jsBundle,
          status: EAppUpdateStatus.verifyASCFailed,
          updateStrategy: EUpdateStrategy.manual,
        };
        const downloadEvent = {
          latestVersion: '1.0.0',
          bundleVersion: '58',
          downloadUrl: jsBundle.downloadUrl,
          fileSize: jsBundle.fileSize,
          sha256: jsBundle.sha256,
          signature: jsBundle.signature,
          diffDownloadUrl: jsBundle.diffDownloadUrl,
          diffFileSize: jsBundle.diffFileSize,
          diffSha256: jsBundle.diffSha256,
          diffSignature: jsBundle.diffSignature,
        };
        svc.getUpdateInfo.mockResolvedValue({
          ...updateInfo,
          downloadedEvent: downloadEvent,
        });
        svc.getDownloadEvent.mockResolvedValue(downloadEvent);

        let finishHungVerify!: () => void;
        let activeVerifyCalls = 0;
        let maxConcurrentVerifyCalls = 0;
        let callIndex = 0;
        bundleUpd.verifyBundleASC.mockReset();
        bundleUpd.verifyBundleASC.mockImplementation(() => {
          callIndex += 1;
          if (callIndex === 1) {
            return new Promise<void>((resolve) => {
              finishHungVerify = resolve;
            });
          }
          activeVerifyCalls += 1;
          maxConcurrentVerifyCalls = Math.max(
            maxConcurrentVerifyCalls,
            activeVerifyCalls,
          );
          return new Promise<void>((resolve) => {
            setTimeout(() => {
              activeVerifyCalls -= 1;
              resolve();
            }, 50);
          });
        });
        bundleUpd.verifyBundle.mockResolvedValue(undefined);

        const { result } = renderHook(() => useDownloadPackage());

        // 1. Initial verifyASC hangs and hits the 60m foreground stage timeout.
        let initialVerify!: Promise<void>;
        act(() => {
          initialVerify = result.current.verifyASC();
        });
        await act(async () => {
          for (let i = 0; i < 8; i += 1) {
            // eslint-disable-next-line no-await-in-loop
            await Promise.resolve();
          }
          await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
          await initialVerify;
        });
        expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

        // 2. First recovery waits the full 5s pending mutex timeout and registers
        //    the deferred settlement callback.
        let firstRecovery!: Promise<void>;
        act(() => {
          svc.shouldResumeStalledDownload.mockResolvedValue('verifyASC');
          firstRecovery = result.current.resumeTransfer(undefined);
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(5500);
          await firstRecovery;
        });
        expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

        // 3. Second recovery enters withDownloadMutex and is actively waiting
        //    inside the 5s window when the original hung native call settles.
        let secondRecovery!: Promise<void>;
        act(() => {
          secondRecovery = secondWaiter
            ? result.current.resumeTransfer(undefined)
            : Promise.resolve();
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(1000);
        });
        expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

        // 4. Hung native call finally settles: must NOT launch both the late
        //    callback and the second recovery concurrently (total 2 calls, max concurrency 1).
        finishHungVerify();
        await act(async () => {
          await jest.advanceTimersByTimeAsync(7000);
          await secondRecovery;
        });

        expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);
        expect(maxConcurrentVerifyCalls).toBe(1);
        expect(svc.readyToInstall).toHaveBeenCalledTimes(1);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  test('late verifyASC settlement callback skips stale/changed targets and serializes valid recovery through mutex', async () => {
    jest.useFakeTimers();
    mockPlatformEnv.isNative = true;
    mockPlatformEnv.isDesktop = false;
    try {
      const baseJsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff-v58.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig-v58',
      };
      const v58Info = {
        latestVersion: '1.0.0',
        jsBundleVersion: '58',
        jsBundle: baseJsBundle,
        status: EAppUpdateStatus.verifyASCFailed,
        updateStrategy: EUpdateStrategy.manual,
      };
      const v58Event = {
        latestVersion: '1.0.0',
        bundleVersion: '58',
        downloadUrl: baseJsBundle.downloadUrl,
        fileSize: baseJsBundle.fileSize,
        sha256: baseJsBundle.sha256,
        signature: baseJsBundle.signature,
        diffDownloadUrl: baseJsBundle.diffDownloadUrl,
        diffFileSize: baseJsBundle.diffFileSize,
        diffSha256: baseJsBundle.diffSha256,
        diffSignature: baseJsBundle.diffSignature,
      };

      // Case A: target version changes to v59 before the hung native call settles.
      svc.getUpdateInfo.mockResolvedValue({
        ...v58Info,
        downloadedEvent: v58Event,
      });
      svc.getDownloadEvent.mockResolvedValue(v58Event);
      let finishHungA!: () => void;
      bundleUpd.verifyBundleASC.mockReset();
      bundleUpd.verifyBundleASC.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishHungA = resolve;
          }),
      );

      const { result } = renderHook(() => useDownloadPackage());
      let initA!: Promise<void>;
      act(() => {
        initA = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await initA;
      });

      let timedOutRecoveryA!: Promise<void>;
      act(() => {
        timedOutRecoveryA = result.current.verifyASC();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5500);
        await timedOutRecoveryA;
      });

      // Before settlement, target moves to a newer bundle version (v59) even while
      // status is verifyASCFailed. Late callback must reject the stale target.
      svc.getUpdateInfo.mockResolvedValue({
        ...v58Info,
        jsBundleVersion: '59',
      });
      svc.getDownloadEvent.mockResolvedValue({
        ...v58Event,
        bundleVersion: '59',
      });
      svc.verifyASC.mockClear();

      finishHungA();
      await act(async () => {
        for (let i = 0; i < 10; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
      expect(svc.verifyASC).not.toHaveBeenCalled();

      // Case B: status stays verifyASCFailed for the SAME target -> late callback
      // runs through withDownloadMutex so an overlapping verifyASC() coalesces.
      svc.getUpdateInfo.mockResolvedValue({
        ...v58Info,
        downloadedEvent: v58Event,
      });
      svc.getDownloadEvent.mockResolvedValue(v58Event);
      let finishHungB!: () => void;
      let finishRecoveredB!: () => void;
      bundleUpd.verifyBundleASC.mockReset();
      bundleUpd.verifyBundleASC
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              finishHungB = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              finishRecoveredB = resolve;
            }),
        );
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      let initB!: Promise<void>;
      act(() => {
        initB = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await initB;
      });

      let timedOutRecoveryB!: Promise<void>;
      act(() => {
        timedOutRecoveryB = result.current.verifyASC();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5500);
        await timedOutRecoveryB;
      });

      // Settle old native call with no active waiter -> late callback acquires mutex.
      finishHungB();
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);

      // An overlapping verifyASC() while late callback is in flight must coalesce.
      let overlappingCall!: Promise<void>;
      act(() => {
        overlappingCall = result.current.verifyASC();
      });
      finishRecoveredB();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7000);
        await overlappingCall;
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('stale late verifyASC callback paused on inside-mutex revalidation does not swallow a new target downloadPackage', async () => {
    jest.useFakeTimers();
    mockPlatformEnv.isNative = true;
    mockPlatformEnv.isDesktop = false;
    try {
      const targetA = {
        latestVersion: '1.0.0',
        jsBundleVersion: '58',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-58.zip',
          fileSize: 1024,
          sha256: 'a'.repeat(64),
          signature: 'sig-58',
        },
        status: EAppUpdateStatus.verifyASCFailed,
        updateStrategy: EUpdateStrategy.manual,
      };
      const eventA = {
        latestVersion: '1.0.0',
        bundleVersion: '58',
        downloadUrl: targetA.jsBundle.downloadUrl,
        fileSize: targetA.jsBundle.fileSize,
        sha256: targetA.jsBundle.sha256,
        signature: targetA.jsBundle.signature,
      };
      const targetB = {
        latestVersion: '1.0.0',
        jsBundleVersion: '59',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-59.zip',
          fileSize: 2048,
          sha256: 'c'.repeat(64),
          signature: 'sig-59',
        },
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.manual,
      };

      svc.getUpdateInfo.mockResolvedValue({
        ...targetA,
        downloadedEvent: eventA,
      });
      svc.getDownloadEvent.mockResolvedValue(eventA);
      svc.downloadPackage.mockResolvedValue(true);

      let finishHungA!: () => void;
      bundleUpd.verifyBundleASC.mockReset();
      bundleUpd.verifyBundleASC.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishHungA = resolve;
          }),
      );
      bundleUpd.downloadBundle.mockReset();
      bundleUpd.downloadBundle.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '59',
        downloadUrl: targetB.jsBundle.downloadUrl,
        fileSize: targetB.jsBundle.fileSize,
        sha256: targetB.jsBundle.sha256,
        signature: targetB.jsBundle.signature,
      });
      bundleUpd.downloadBundleASC.mockResolvedValue(undefined);
      bundleUpd.verifyBundle.mockResolvedValue(undefined);

      const { result } = renderHook(() => useDownloadPackage());

      // 1. Initial verifyASC for A hangs and times out.
      let initA!: Promise<void>;
      act(() => {
        initA = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await initA;
      });

      // 2. First recovery for A times out after 5s and registers late callback.
      let timedOutRecovery!: Promise<void>;
      act(() => {
        timedOutRecovery = result.current.verifyASC();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5500);
        await timedOutRecovery;
      });

      // 3. When hung A settles, preflight sees A (passes preflight), then
      //    inside-mutex getUpdateInfo pauses while target B's downloadPackage starts!
      let releaseInsideMutexRead!: (v: unknown) => void;
      let postSettleReads = 0;
      svc.getUpdateInfo.mockImplementation(() => {
        postSettleReads += 1;
        if (postSettleReads === 1) {
          // Preflight read sees A still recoverable.
          return Promise.resolve(targetA);
        }
        if (postSettleReads === 2) {
          // Inside-mutex revalidation pauses while B's downloadPackage arrives.
          return new Promise((resolve) => {
            releaseInsideMutexRead = resolve;
          });
        }
        return Promise.resolve(targetB);
      });

      finishHungA();
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
      expect(postSettleReads).toBe(2);

      // Dispatch B's download while stale A callback holds the deferred mutex slot.
      let downloadB!: Promise<void>;
      act(() => {
        downloadB = result.current.downloadPackage({ userInitiated: true });
      });

      // Release stale A's inside-mutex read with target B -> A skips, B runs!
      svc.getDownloadEvent.mockResolvedValue(null);
      releaseInsideMutexRead(targetB);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7000);
        await downloadB;
      });

      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
      expect(bundleUpd.downloadBundle).toHaveBeenCalledTimes(1);
      expect(bundleUpd.downloadBundle).toHaveBeenCalledWith(
        expect.objectContaining({
          bundleVersion: '59',
          sha256: targetB.jsBundle.sha256,
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  test('second timed-out verifyASC waiter settling during snapshot read consumes earlier callback so failed inline verification does not trigger a duplicate verify', async () => {
    jest.useFakeTimers();
    mockPlatformEnv.isNative = true;
    mockPlatformEnv.isDesktop = false;
    try {
      const targetInfo = {
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/full-60.zip',
          fileSize: 1024,
          sha256: 'a'.repeat(64),
          signature: 'sig-60',
        },
        status: EAppUpdateStatus.verifyASCFailed,
        updateStrategy: EUpdateStrategy.manual,
      };
      const targetEvent = {
        latestVersion: '1.0.0',
        bundleVersion: '60',
        downloadUrl: targetInfo.jsBundle.downloadUrl,
        fileSize: targetInfo.jsBundle.fileSize,
        sha256: targetInfo.jsBundle.sha256,
        signature: targetInfo.jsBundle.signature,
      };

      svc.getUpdateInfo.mockResolvedValue({
        ...targetInfo,
        downloadedEvent: targetEvent,
      });
      svc.getDownloadEvent.mockResolvedValue(targetEvent);
      let finishHungVerify!: () => void;
      bundleUpd.verifyBundleASC.mockReset();
      bundleUpd.verifyBundleASC
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              finishHungVerify = resolve;
            }),
        )
        // Inline recovery fails with a non-retryable GPG error; status remains verifyASCFailed.
        .mockRejectedValueOnce(new Error('Invalid GPG signature'));

      const { result } = renderHook(() => useDownloadPackage());

      // 1. Initial verifyASC hangs and times out, retaining pendingNativeOperation.
      let initPromise!: Promise<void>;
      act(() => {
        initPromise = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await initPromise;
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

      // 2. First recovery waiter times out after 5s and registers deferred callback #1.
      let waiter1!: Promise<void>;
      act(() => {
        waiter1 = result.current.verifyASC();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5500);
        await waiter1;
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);

      // 3. Second recovery waiter also times out after 5s; while its onPendingTimeout
      //    is awaiting getUpdateInfo(), the original hung native call settles!
      let releaseWaiter2Snapshot!: (value: unknown) => void;
      svc.getUpdateInfo.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseWaiter2Snapshot = resolve;
          }),
      );

      let waiter2!: Promise<void>;
      act(() => {
        waiter2 = result.current.verifyASC();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5500);
        for (let i = 0; i < 4; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });

      // Native settles during waiter2's snapshot read, then snapshot resolves and
      // waiter2 resumes verifyASCInternal inline (which fails and stays verifyASCFailed).
      finishHungVerify();
      await act(async () => {
        for (let i = 0; i < 6; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        releaseWaiter2Snapshot(targetInfo);
        await jest.advanceTimersByTimeAsync(7000);
        await waiter2;
        for (let i = 0; i < 10; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });

      // Must run ONLY once for the inline recovery (total 2: hung + inline), never 3!
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('withForegroundStageTimeout bounds a stalled onTimeout callback so it rejects within grace window', async () => {
    jest.useFakeTimers();
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { withForegroundStageTimeout } =
        require('./useDownloadPackage') as {
          withForegroundStageTimeout: <T>(
            op: Promise<T>,
            step: 'downloadASC' | 'verifyASC' | 'verifyPackage',
            opts?: {
              onTimeout?: () => Promise<void> | void;
              awaitOperationOnTimeout?: boolean;
            },
          ) => Promise<T>;
        };
      const stalledOnTimeout = jest.fn(
        () => new Promise<void>(() => undefined),
      );
      const p = withForegroundStageTimeout(
        new Promise<void>(() => undefined),
        'verifyASC',
        {
          onTimeout: stalledOnTimeout,
          awaitOperationOnTimeout: true,
        },
      );
      let caught: unknown;
      const handled = p.catch((err: unknown) => {
        caught = err;
      });

      await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 5500);
      await handled;

      expect(stalledOnTimeout).toHaveBeenCalledTimes(1);
      expect(caught).toBeDefined();
      expect(
        (caught as { data?: { updateError?: { code?: string } } })?.data
          ?.updateError?.code,
      ).toBe(EUpdateErrorCode.timeout);
    } finally {
      jest.useRealTimers();
    }
  });

  test('cold-start AppUpdateForeground leaves frozen/ignored retryable verifyASCFailed paused while still running background sync', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      __resetAppUpdateForegroundForTests,
      useAppUpdateForegroundEffects,
    } = require('./AppUpdateForeground') as {
      __resetAppUpdateForegroundForTests: () => void;
      useAppUpdateForegroundEffects: (enabled: boolean) => void;
    };
    __resetAppUpdateForegroundForTests();
    const info = {
      latestVersion: '1.0.0',
      jsBundleVersion: '59',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '59',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
    };
    setAtom(info);
    svc.reconcileAppShellPackage.mockResolvedValue(info);
    svc.getUpdateInfo.mockResolvedValue(info);
    svc.shouldResumeStalledDownload.mockResolvedValue(null);
    svc.fetchAppUpdateInfo.mockClear();
    svc.fetchAppUpdateInfo.mockResolvedValue(info);
    svc.downloadPackage.mockClear();
    svc.verifyASC.mockClear();

    const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));

    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    unmount();

    expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
    expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
    expect(svc.verifyASC).not.toHaveBeenCalled();
    expect(svc.downloadPackage).not.toHaveBeenCalled();
  });

  test('cold-start AppUpdateForeground schedules background sync after resumed verifyASC fails again without URL refresh', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      __resetAppUpdateForegroundForTests,
      useAppUpdateForegroundEffects,
    } = require('./AppUpdateForeground') as {
      __resetAppUpdateForegroundForTests: () => void;
      useAppUpdateForegroundEffects: (enabled: boolean) => void;
    };
    __resetAppUpdateForegroundForTests();
    const info = {
      latestVersion: '1.0.0',
      jsBundleVersion: '59',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '59',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
    };
    setAtom(info);
    svc.reconcileAppShellPackage.mockResolvedValue(info);
    svc.getUpdateInfo.mockResolvedValue(info);
    svc.getDownloadEvent.mockResolvedValue(info.downloadedEvent);
    svc.shouldResumeStalledDownload.mockResolvedValue('verifyASC');
    svc.fetchAppUpdateInfo.mockClear();
    svc.fetchAppUpdateInfo.mockResolvedValue(info);
    svc.verifyASC.mockClear();
    svc.verifyASCFailed.mockClear();
    bundleUpd.verifyBundleASC.mockRejectedValue(
      createUpdateError({
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      }),
    );

    const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));

    await act(async () => {
      await jest.runAllTimersAsync();
      for (let i = 0; i < 12; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    unmount();

    expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
    expect(svc.verifyASC).toHaveBeenCalledTimes(1);
    expect(svc.verifyASCFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC',
      }),
      expect.any(String),
    );
    // Background sync still runs after resumed verifyASC fails again so
    // periodic checks are armed and repaired diff metadata / newer releases
    // can be discovered.
    expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
  });

  test('manual retry waits for late signature verification without overlapping calls or wiping artifacts', async () => {
    jest.useFakeTimers();
    try {
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      };
      const verifyInfo = {
        downloadedEvent: {
          ...jsBundle,
          latestVersion: '1.0.0',
          bundleVersion: '62',
        },
        latestVersion: '1.0.0',
        jsBundleVersion: '62',
        jsBundle,
        status: EAppUpdateStatus.verifyASC,
        updateStrategy: EUpdateStrategy.manual,
      };
      svc.getUpdateInfo.mockResolvedValue(verifyInfo);
      svc.getDownloadEvent.mockResolvedValue({
        latestVersion: '1.0.0',
        bundleVersion: '62',
        downloadUrl: jsBundle.downloadUrl,
        fileSize: jsBundle.fileSize,
        sha256: jsBundle.sha256,
        signature: jsBundle.signature,
        diffDownloadUrl: jsBundle.diffDownloadUrl,
        diffFileSize: jsBundle.diffFileSize,
        diffSha256: jsBundle.diffSha256,
        diffSignature: jsBundle.diffSignature,
      });

      bundleUpd.verifyBundleASC.mockReset();
      let settle!: () => void;
      bundleUpd.verifyBundleASC
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              settle = resolve;
            }),
        )
        .mockResolvedValue(undefined);
      bundleUpd.clearDownload.mockClear();
      mockToastError.mockClear();

      const { result } = renderHook(() => useDownloadPackage());
      let firstVerify!: Promise<void>;
      act(() => {
        firstVerify = result.current.verifyASC();
      });
      await act(async () => {
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
        await jest.advanceTimersByTimeAsync(60 * 60 * 1000 + 6000);
        await firstVerify;
      });

      // Manual retry while the prior native verifyBundleASC is pending must
      // settle after the bounded 5s wait (not hang forever), surface toast
      // feedback, preserve resume artifacts, and not overlap native calls.
      let retryDone = false;
      let manualRetry!: Promise<void>;
      act(() => {
        manualRetry = result.current
          .downloadPackage({ userInitiated: true })
          .then(() => {
            retryDone = true;
          });
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5100);
        await manualRetry;
      });

      expect(retryDone).toBe(true);
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(1);
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
      expect(mockToastError).toHaveBeenCalledTimes(1);
      await act(async () => {
        settle();
        await jest.advanceTimersByTimeAsync(6000);
      });
      expect(bundleUpd.verifyBundleASC).toHaveBeenCalledTimes(2);
      expect(bundleUpd.downloadBundle).not.toHaveBeenCalled();
      expect(bundleUpd.clearDownload).not.toHaveBeenCalled();
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { __resetDownloadMutexForTests } = require('./updateMutex') as {
        __resetDownloadMutexForTests: () => void;
      };
      __resetDownloadMutexForTests();
      jest.useRealTimers();
    }
  });

  test('cold-start background sync from paused verifyASCFailed opens force update preview when server pushes a newer mandatory release', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      __resetAppUpdateForegroundForTests,
      useAppUpdateForegroundEffects,
    } = require('./AppUpdateForeground') as {
      __resetAppUpdateForegroundForTests: () => void;
      useAppUpdateForegroundEffects: (enabled: boolean) => void;
    };
    __resetAppUpdateForegroundForTests();
    const pausedInfo = {
      latestVersion: '1.0.0',
      jsBundleVersion: '59',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '59',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
    };
    const newerForceInfo = {
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.force,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
      sha512: 'f'.repeat(128),
    };
    setAtom(pausedInfo);
    svc.reconcileAppShellPackage.mockResolvedValue(pausedInfo);
    svc.getUpdateInfo.mockResolvedValue(pausedInfo);
    svc.shouldResumeStalledDownload.mockResolvedValue(null);
    svc.fetchAppUpdateInfo.mockClear();
    svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
      svc.getUpdateInfo.mockResolvedValue(newerForceInfo);
      return newerForceInfo;
    });
    nav.pushFullModal.mockClear();

    const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));

    await act(async () => {
      await jest.runAllTimersAsync();
      for (let i = 0; i < 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    unmount();

    expect(svc.fetchAppUpdateInfo).toHaveBeenCalledWith(true);
    expect(nav.pushFullModal).toHaveBeenCalledWith(
      'AppUpdateModal',
      expect.objectContaining({
        screen: 'UpdatePreview',
        params: expect.objectContaining({
          latestVersion: '2.0.0',
          isForceUpdate: true,
        }),
      }),
    );
  });

  test('cold-start background sync from paused verifyASCFailed shows manual update dialog for a newer manual release and redacts raw sync error text', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      __resetAppUpdateForegroundForTests,
      useAppUpdateForegroundEffects,
    } = require('./AppUpdateForeground') as {
      __resetAppUpdateForegroundForTests: () => void;
      useAppUpdateForegroundEffects: (enabled: boolean) => void;
    };
    const pausedInfo = {
      latestVersion: '1.0.0',
      jsBundleVersion: '59',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '59',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
    };
    const newerManualInfo = {
      latestVersion: '2.0.0',
      status: EAppUpdateStatus.notify,
      updateStrategy: EUpdateStrategy.manual,
      downloadUrl: 'https://cdn.onekey.so/app-2.0.0.dmg',
      sha512: 'f'.repeat(128),
    };

    // Part 1: newer manual release presents the update dialog while paused target stays untouched.
    __resetAppUpdateForegroundForTests();
    mockPlatformEnv.isDesktop = true;
    setAtom(pausedInfo);
    svc.reconcileAppShellPackage.mockResolvedValue(pausedInfo);
    svc.getUpdateInfo.mockResolvedValue(pausedInfo);
    svc.shouldResumeStalledDownload.mockResolvedValue(null);
    svc.fetchAppUpdateInfo.mockReset();
    svc.fetchAppUpdateInfo.mockImplementationOnce(async () => {
      svc.getUpdateInfo.mockResolvedValue(newerManualInfo);
      return newerManualInfo;
    });
    mockDialogShow.mockClear();

    const first = renderHook(() => useAppUpdateForegroundEffects(true));
    await act(async () => {
      await jest.runAllTimersAsync();
      for (let i = 0; i < 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    first.unmount();

    expect(mockDialogShow).toHaveBeenCalled();

    // Part 2: rejected background sync logs structured error code/status without raw message/URL.
    __resetAppUpdateForegroundForTests();
    const logSpy = jest.spyOn(defaultLogger.app.appUpdate, 'log');
    logSpy.mockClear();
    svc.fetchAppUpdateInfo.mockRejectedValueOnce(
      new Error('server error https://cdn.onekey.so/secret.zip?sig=leak123'),
    );

    const second = renderHook(() => useAppUpdateForegroundEffects(true));
    await act(async () => {
      await jest.runAllTimersAsync();
      for (let i = 0; i < 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    second.unmount();

    const logCalls = logSpy.mock.calls.map((call: unknown[]) =>
      String(call[0] ?? ''),
    );
    logSpy.mockRestore();
    expect(
      logCalls.some((msg) =>
        msg.includes('cold-start background sync failed while paused: code='),
      ),
    ).toBe(true);
    expect(logCalls.some((msg) => msg.includes('leak123'))).toBe(false);
  });

  test.each([true, false])(
    'foreground claims verifyASC after a recovery wakeup (slot busy=%s)',
    async (busy) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const {
        __resetAppUpdateForegroundForTests,
        useAppUpdateForegroundEffects,
      } = require('./AppUpdateForeground') as {
        __resetAppUpdateForegroundForTests: () => void;
        useAppUpdateForegroundEffects: (enabled: boolean) => void;
      };
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { appEventBus: eventBus } =
        require('@onekeyhq/shared/src/eventBus/appEventBus') as {
          appEventBus: { emit: (name: string, payload: unknown) => void };
        };
      __resetAppUpdateForegroundForTests();
      const jsBundle = {
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        fileSize: 1024,
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip',
        diffFileSize: 256,
        diffSha256: 'b'.repeat(64),
        diffSignature: 'diff-sig',
      };
      const info = {
        latestVersion: '1.0.0',
        jsBundleVersion: '60',
        jsBundle,
        status: EAppUpdateStatus.verifyASCFailed,
        updateStrategy: EUpdateStrategy.seamless,
        updateError: {
          code: EUpdateErrorCode.networkError,
          step: 'verifyASC' as const,
        },
        downloadedEvent: {
          latestVersion: '1.0.0',
          bundleVersion: '60',
          downloadUrl: jsBundle.downloadUrl,
          fileSize: jsBundle.fileSize,
          sha256: jsBundle.sha256,
          signature: jsBundle.signature,
          diffDownloadUrl: jsBundle.diffDownloadUrl,
          diffFileSize: jsBundle.diffFileSize,
          diffSha256: jsBundle.diffSha256,
          diffSignature: jsBundle.diffSignature,
        },
      };
      setAtom(info);
      svc.reconcileAppShellPackage.mockResolvedValue({
        latestVersion: '1.0.0',
        status: EAppUpdateStatus.done,
      });
      svc.getUpdateInfo.mockResolvedValue(info);
      svc.getDownloadEvent.mockResolvedValue(info.downloadedEvent);
      svc.shouldResumeStalledDownload.mockResolvedValue('verifyASC');
      bundleUpd.verifyBundleASC.mockResolvedValueOnce(undefined);
      bundleUpd.verifyBundle.mockResolvedValueOnce(undefined);

      const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));
      svc.downloadPackage.mockClear();
      svc.verifyASC.mockClear();
      svc.shouldResumeStalledDownload.mockClear();

      let release: () => void = () => undefined;
      const running = busy
        ? withDownloadMutex(
            () =>
              new Promise<void>((resolve) => {
                release = resolve;
              }),
          )
        : undefined;
      await act(async () => {
        eventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
          decision: 'transferRecovery',
          step: 'verifyASC',
          recoveryId: 'offer',
        });
        if (busy) {
          await Promise.resolve();
          expect(svc.shouldResumeStalledDownload).not.toHaveBeenCalled();
          release();
          await running;
        }
        for (let i = 0; i < 8; i += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
      unmount();

      expect(svc.shouldResumeStalledDownload).toHaveBeenCalledWith({
        step: 'verifyASC',
        recoveryId: 'offer',
        expected: info,
      });
      expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
      expect(svc.verifyASC).toHaveBeenCalledTimes(1);
      expect(svc.downloadPackage).not.toHaveBeenCalled();
    },
  );

  test.each(['preference', 'admission'] as const)(
    'a rejected %s during automatic reentry stops the transfer',
    async (source) => {
      const {
        __resetAppUpdateForegroundForTests,
        useAppUpdateForegroundEffects,
      } = require('./AppUpdateForeground');
      const {
        appEventBus: bus,
      } = require('@onekeyhq/shared/src/eventBus/appEventBus');
      __resetAppUpdateForegroundForTests();
      mockPlatformEnv.isDesktop = true;
      setAtom({
        latestVersion: '2.0.0',
        status: EAppUpdateStatus.notify,
        updateStrategy: EUpdateStrategy.seamless,
      });
      const info = mockAtomHolder.value;
      svc.getUpdateInfo.mockResolvedValue(info);
      svc.fetchAppUpdateInfo.mockResolvedValue(undefined);
      const probe =
        source === 'preference'
          ? svc.getEnableAutoDownloadAppUpdate
          : svc.canDownloadCurrentTarget;
      const view = renderHook(() => useAppUpdateForegroundEffects(true));
      await act(async () => {
        await jest.runAllTimersAsync();
      });
      svc.downloadPackage.mockClear();
      probe.mockClear();
      probe.mockRejectedValueOnce(new Error('Unavailable'));
      await act(async () => {
        bus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
          decision: 'autoDownloadEnabled',
          intent: updateIntent(info),
        });
        await jest.runAllTimersAsync();
      });
      view.unmount();
      expect(probe).toHaveBeenCalled();
      expect(svc.downloadPackage).not.toHaveBeenCalled();
      mockPlatformEnv.isDesktop = false;
    },
  );

  test('AppUpdateForeground blocks step=verifyASC recovery event when resume gate freezes/ignores target', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const {
      __resetAppUpdateForegroundForTests,
      useAppUpdateForegroundEffects,
    } = require('./AppUpdateForeground') as {
      __resetAppUpdateForegroundForTests: () => void;
      useAppUpdateForegroundEffects: (enabled: boolean) => void;
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { appEventBus: eventBus } =
      require('@onekeyhq/shared/src/eventBus/appEventBus') as {
        appEventBus: { emit: (name: string, payload: unknown) => void };
      };
    __resetAppUpdateForegroundForTests();
    const info = {
      latestVersion: '1.0.0',
      jsBundleVersion: '61',
      status: EAppUpdateStatus.verifyASCFailed,
      updateStrategy: EUpdateStrategy.seamless,
      updateError: {
        code: EUpdateErrorCode.networkError,
        step: 'verifyASC' as const,
      },
      downloadedEvent: {
        latestVersion: '1.0.0',
        bundleVersion: '61',
        downloadUrl: 'https://cdn.onekey.so/full.zip',
        sha256: 'a'.repeat(64),
        signature: 'full-sig',
      },
    };
    setAtom(info);
    svc.reconcileAppShellPackage.mockResolvedValue({
      latestVersion: '1.0.0',
      status: EAppUpdateStatus.done,
    });
    svc.getUpdateInfo.mockResolvedValue(info);
    svc.shouldResumeStalledDownload.mockResolvedValue(null);

    const { unmount } = renderHook(() => useAppUpdateForegroundEffects(true));
    svc.downloadPackage.mockClear();
    svc.verifyASC.mockClear();
    svc.shouldResumeStalledDownload.mockClear();

    await act(async () => {
      eventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
        decision: 'jsBundleVerifyASCRecovery',
        step: 'verifyASC',
      });
      for (let i = 0; i < 8; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
    unmount();

    expect(svc.shouldResumeStalledDownload).toHaveBeenCalledTimes(1);
    expect(svc.verifyASC).not.toHaveBeenCalled();
    expect(svc.downloadPackage).not.toHaveBeenCalled();
  });

  test('buildDevBundleDiffParams passes diff metadata only when diffSignature exists or skipGPGVerification is enabled', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { buildDevBundleDiffParams } =
      require('../../views/Setting/pages/DevBundleSwitcher/BundleList') as {
        buildDevBundleDiffParams: (
          bundle: {
            diffDownloadUrl?: string;
            diffSha256?: string;
            diffFileSize?: number;
            diffSignature?: string;
          },
          skipGPGVerification: boolean,
        ) =>
          | {
              diffDownloadUrl: string;
              diffFileSize?: number;
              diffSha256: string;
              diffSignature: string;
            }
          | undefined;
      };
    const unsignedQaBundle = {
      diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
      diffSha256: 'd'.repeat(64),
      diffFileSize: 512,
    };

    expect(buildDevBundleDiffParams(unsignedQaBundle, true)).toEqual({
      diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
      diffSha256: 'd'.repeat(64),
      diffFileSize: 512,
      diffSignature: 'dev-no-signature',
    });
    expect(buildDevBundleDiffParams(unsignedQaBundle, false)).toBeUndefined();
    expect(
      buildDevBundleDiffParams(
        { ...unsignedQaBundle, diffSignature: 'real-diff-sig' },
        false,
      ),
    ).toEqual({
      diffDownloadUrl: 'https://cdn.onekey.so/qa-diff.zip',
      diffSha256: 'd'.repeat(64),
      diffFileSize: 512,
      diffSignature: 'real-diff-sig',
    });
  });
});
