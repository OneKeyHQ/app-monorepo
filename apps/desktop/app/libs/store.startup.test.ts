/* eslint-disable import/first */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EDesktopStoreKeys } from '@onekeyhq/shared/types/desktop';
import type {
  IFetchStreamRequest,
  IFetchStreamResult,
} from '@onekeyhq/shared/types/fetchStream';

import { ipcMessageKeys } from '../config';

import {
  applyBootFailThresholds,
  resetBootFailCountOnGracefulQuit,
} from './bootFailRecovery';
import { createFetchStreamIpcHandler } from './fetchStreamRelay';
import { createMainWindowSenderTrustPredicate } from './mainWindowShellTrust';
import {
  createDidFailLoadHandler,
  createMainRendererRecoveryState,
  createRenderProcessGoneHandler,
} from './rendererRecoveryHandlers';

import type { IRecoveryBootSource } from './bootFailRecovery';
import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';

let mockProfileDir = '';
let mockAppVersion = '6.7.0';

const mockCreateElectron = () => ({
  app: {
    getPath: jest.fn(() => mockProfileDir),
    getVersion: jest.fn(() => mockAppVersion),
    relaunch: jest.fn(),
    quit: jest.fn(),
    exit: jest.fn(),
  },
  dialog: { showMessageBox: jest.fn(async () => ({ response: 0 })) },
  BrowserWindow: jest.fn(() => {
    const mainFrame = { url: '' };
    return {
      isDestroyed: () => false,
      on: jest.fn(),
      webContents: {
        mainFrame,
        on: jest.fn(),
        setWindowOpenHandler: jest.fn(),
      },
      loadURL: (url: string) => {
        mainFrame.url = url;
        return Promise.resolve();
      },
    };
  }),
  ipcMain: {
    on: jest.fn(),
    removeHandler: jest.fn(),
    handle: jest.fn<void, Parameters<IpcMain['handle']>>(),
  },
  screen: {
    getPrimaryDisplay: () => ({ workAreaSize: { width: 800, height: 600 } }),
  },
  session: {
    fromPartition: () => ({ protocol: { interceptFileProtocol: jest.fn() } }),
  },
  safeStorage: { isEncryptionAvailable: jest.fn(() => false) },
});
jest.mock('electron', () => mockCreateElectron());
jest.mock('electron-is-dev', () => false);
jest.mock('electron-log/main', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));
const mockElectronStore =
  jest.requireActual<typeof import('electron-store')>('electron-store');
jest.mock('electron-store', () => mockElectronStore);
jest.mock('../i18n', () => ({ ElectronTranslations: {} }));
jest.mock('../bundle', () => ({
  ...jest.requireActual<typeof import('../bundle')>('../bundle'),
}));
jest.mock('../libs/registerInfoHandlers', () => ({
  registerInfoHandlers: jest.fn(),
}));
jest.mock('../resoucePath', () => ({
  getAppStaticResourcesPath: () => mockProfileDir,
}));

type IStoreModule = typeof import('./store');
type IOtaStartupModule = typeof import('./otaStartup');

const activeBundle = {
  appVersion: '6.7.0',
  bundleVersion: '2',
  signature: 'fixture-signature',
};
const preferences = {
  theme: 'dark',
  encryptedData: { fixture: 'opaque-test-ciphertext' },
  appInstanceMetaBackup: { fixture: 'instance-metadata' },
};

function writeProfile(name: string, data: unknown) {
  fs.writeFileSync(
    path.join(mockProfileDir, `${name}.json`),
    JSON.stringify(data),
  );
}

function loadStartup() {
  const store = require('./store') as IStoreModule;
  // Fail before writes if a local dependency layout bypasses the Electron mock.
  expect(store.instance.path).toBe(path.join(mockProfileDir, 'OneKey.json'));
  const { selectDesktopOta } = require('./otaStartup') as IOtaStartupModule;
  return { store, selectDesktopOta };
}

type IRelayFrame = { url: string };
type IRelayEvent = {
  sender: { id: number; isDestroyed: () => boolean; mainFrame: IRelayFrame };
  senderFrame: IRelayFrame | null;
};

function createProductionFetchStreamFixture() {
  let currentMainId = 1;
  const frame = { url: 'file:///opt/onekey/index.html#/home' };
  const event: IRelayEvent = {
    sender: { id: 1, isDestroyed: () => false, mainFrame: frame },
    senderFrame: frame,
  };
  const context = {
    selectedShellDocumentCommitted: true,
    trustedSameDocumentRouteUrl: undefined as string | undefined,
    src: 'file:///opt/onekey/index.html',
  };
  const mainAppFunctions: {
    isTrustedMainWindowSender?: ReturnType<
      typeof createMainWindowSenderTrustPredicate
    >;
  } = {};
  mainAppFunctions.isTrustedMainWindowSender =
    createMainWindowSenderTrustPredicate({
      state: context,
      getSafelyMainWindow: () =>
        ({ webContents: { id: currentMainId } }) as unknown as BrowserWindow,
      getSafelyBrowserWindow: () => undefined,
      getAppShellUrl: () => context.src,
      isDevServer: false,
    });
  const response: IFetchStreamResult = { ok: true, cancelled: true };
  const fetchStreamRequest = jest.fn(
    async (_request: IFetchStreamRequest): Promise<IFetchStreamResult> =>
      response,
  );
  const handler = createFetchStreamIpcHandler({
    fetchStreamRequest,
    getIsTrustedMainWindowSender: () =>
      mainAppFunctions.isTrustedMainWindowSender,
  });
  return {
    context,
    event,
    frame,
    handler,
    mainAppFunctions,
    fetchStreamRequest,
    setMainId: (id: number) => {
      currentMainId = id;
    },
  };
}

function runProductionBootThresholds(store: IStoreModule) {
  const recoveryWindowMock = { on: jest.fn() };
  const createRecoveryWindow = jest.fn(() => recoveryWindowMock);
  const ota = store.readOtaStartupState();
  const result = applyBootFailThresholds({
    store: {
      ...store,
      getUpdateBundleData: () => (ota.compatible ? ota.active : undefined),
    },
    retainFailedOtaForFallback: true,
    hasOtaPointer: ota.hasActive,
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    appVersion: mockAppVersion,
    bootFailCount: store.incrementConsecutiveBootFailCount(),
    createRecoveryWindow,
  });
  return {
    bootFailCount: result.bootFailCount,
    recoveryWindow: result.recoveryWindow,
    recoveryWindowMock,
    createRecoveryWindow,
  };
}

function openRecovery(source: IRecoveryBootSource, isMas = false) {
  const { createRecoveryWindow } =
    require('../recoveryWindow') as typeof import('../recoveryWindow');
  const { ipcMain, app } =
    jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
  const originalMas = Object.getOwnPropertyDescriptor(process, 'mas');
  Object.defineProperty(process, 'mas', { configurable: true, value: isMas });
  let recoveryWindow: BrowserWindow;
  try {
    recoveryWindow = createRecoveryWindow(source);
  } finally {
    if (originalMas) Object.defineProperty(process, 'mas', originalMas);
    else Reflect.deleteProperty(process, 'mas');
  }
  const sender = recoveryWindow.webContents;
  const event = { sender, senderFrame: sender.mainFrame } as IpcMainInvokeEvent;
  const invoke = async (
    channel: string,
    ipcEvent = event,
  ): Promise<unknown> => {
    const registration = ipcMain.handle.mock.calls
      .filter(([key]) => key === channel)
      .at(-1);
    if (!registration)
      throw new OneKeyLocalError('Missing recovery IPC handler');
    return registration[1](ipcEvent) as unknown;
  };
  return {
    app,
    event,
    tryAgain: (ipcEvent?: IpcMainInvokeEvent) =>
      invoke(ipcMessageKeys.RECOVERY_TRY_AGAIN, ipcEvent),
    quickFix: () => invoke(ipcMessageKeys.RECOVERY_AUTO_REPAIR),
  };
}

function seedUpdateState(nativeVersion = '6.7.0', buildNumber = '100') {
  writeProfile('OneKey-update-state', {
    nativeVersion,
    nativeBuildNumber: buildNumber,
    updateBundleData: activeBundle,
  });
}

function seedPendingTask(
  appVersion = '6.7.0',
  bundleVersion = '2',
  target = { ...activeBundle, bundleVersion: '3' },
) {
  const task = {
    status: 'pending',
    action: 'switch-bundle',
    type: 'jsbundle-switch',
    scheduledEnvAppVersion: appVersion,
    targetAppVersion: target.appVersion,
    targetBundleVersion: target.bundleVersion,
    scheduledEnvBuildNumber: '100',
    scheduledEnvBundleVersion: bundleVersion,
    expiresAt: Date.now() + 120_000,
    payload: target,
  };
  writeProfile('mmkv-onekey-app-setting', {
    onekey_pending_install_task: JSON.stringify(task),
  });
}

function writeOtaFixture(
  version: string,
  entry = '<html><script defer src="/main.js"></script></html>',
  additionalFiles: Record<string, string> = {},
) {
  const parent = path.join(mockProfileDir, 'onekey-bundle', `6.7.0-${version}`);
  const dir = path.join(parent, 'build');
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    'index.html': entry,
    'main.js': 'console.log("fixture");',
    ...additionalFiles,
  };
  const metadata = Object.fromEntries(
    Object.entries(files).map(([file, content]) => {
      fs.writeFileSync(path.join(dir, file), content);
      return [file, crypto.createHash('sha512').update(content).digest('hex')];
    }),
  );
  fs.writeFileSync(
    path.join(parent, 'metadata.json'),
    JSON.stringify(metadata),
  );
  return dir;
}

const verifyPending = jest.fn(async () => {});

describe('desktop startup with persisted state', () => {
  const originalBuildNumber = process.env.BUILD_NUMBER;
  const originalBundleVersion = process.env.BUNDLE_VERSION;
  const originalDevSkip = process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-startup-'));
    mockAppVersion = '6.7.0';
    process.env.BUILD_NUMBER = '100';
    process.env.BUNDLE_VERSION = '1';
    writeProfile('OneKey', preferences);
    process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = 'true';
    writeProfile('mmkv-onekey-app-dev-setting', {
      onekey_developer_mode_enabled: true,
      onekey_bundle_skip_gpg_verification: true,
    });
    for (const version of ['2', '3']) writeOtaFixture(version);
  });

  afterEach(() => {
    fs.rmSync(mockProfileDir, { recursive: true, force: true });
    if (originalBuildNumber === undefined) delete process.env.BUILD_NUMBER;
    else process.env.BUILD_NUMBER = originalBuildNumber;
    if (originalBundleVersion === undefined) delete process.env.BUNDLE_VERSION;
    else process.env.BUNDLE_VERSION = originalBundleVersion;
    if (originalDevSkip === undefined)
      delete process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
    else process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = originalDevSkip;
  });

  it('starts a native upgrade from legacy defaults without rewriting wallet preferences', async () => {
    writeProfile('OneKey', {
      ...preferences,
      nativeVersion: '6.6.1',
      nativeBuildNumber: '99',
      updateBundleData: { ...activeBundle, appVersion: '6.6.1' },
      fallbackUpdateBundleData: [{ ...activeBundle, appVersion: '6.6.1' }],
      gpuCrashCount: 8,
      consecutiveBootFailCount: 4,
    });
    seedPendingTask('6.6.1');
    const before = fs.readFileSync(path.join(mockProfileDir, 'OneKey.json'));
    const { store, selectDesktopOta } = loadStartup();
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(false);
    expect(store.getUpdateBundleData()).toBeUndefined();
    expect(await selectDesktopOta()).toBeUndefined();
    expect(store.getFallbackUpdateBundleData()).toEqual([]);
    expect(store.getConsecutiveBootFailCount()).toBe(0);
    expect(store.getGPUCrashStats().count).toBe(0);
    store.setBootFailAppVersion(mockAppVersion);
    expect(store.incrementConsecutiveBootFailCount()).toBe(1);
    expect(fs.readFileSync(path.join(mockProfileDir, 'OneKey.json'))).toEqual(
      before,
    );
  });

  it('keeps an installed bundle across same-native-version cold restarts', async () => {
    seedUpdateState();
    const { store, selectDesktopOta } = loadStartup();
    expect((await selectDesktopOta())?.indexHtmlPath).toBe(
      path.join(
        mockProfileDir,
        'onekey-bundle',
        '6.7.0-2',
        'build',
        'index.html',
      ),
    );
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
  });

  it('resets a quick graceful quit before a healthy OTA reaches its five-second marker', () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.setConsecutiveBootFailCount(1);

    resetBootFailCountOnGracefulQuit({
      store,
      mainRendererBootFailed: false,
    });

    expect(store.getConsecutiveBootFailCount()).toBe(0);
    expect(store.incrementConsecutiveBootFailCount()).toBe(1);
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
  });

  it('preserves real boot failures and an open recovery window on quit', () => {
    const { store } = loadStartup();
    const quitReset = (mainRendererBootFailed: boolean) =>
      resetBootFailCountOnGracefulQuit({
        store,
        mainRendererBootFailed,
      });
    store.setConsecutiveBootFailCount(1);
    quitReset(true);
    expect(store.incrementConsecutiveBootFailCount()).toBe(2);

    store.setConsecutiveBootFailCount(3);
    quitReset(false);
    expect(store.getConsecutiveBootFailCount()).toBe(3);
  });

  it('keeps the active OTA after its second unsuccessful boot', () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.setConsecutiveBootFailCount(1);

    const { bootFailCount, recoveryWindow, createRecoveryWindow } =
      runProductionBootThresholds(store);

    expect(bootFailCount).toBe(2);
    expect(store.getConsecutiveBootFailCount()).toBe(2);
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
    expect(recoveryWindow).toBeUndefined();
    expect(createRecoveryWindow).not.toHaveBeenCalled();
  });

  it('rolls back an OTA on its third unsuccessful boot and revokes only its pending switch', async () => {
    seedUpdateState();
    seedPendingTask();
    const pendingPath = path.join(
      mockProfileDir,
      'mmkv-onekey-app-setting.json',
    );
    const profile = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as {
      onekey_pending_install_task: string;
    };
    const task = JSON.parse(profile.onekey_pending_install_task) as {
      targetAppVersion: string;
      targetBundleVersion: string;
      payload: { bundleVersion: string };
    };
    task.targetAppVersion = activeBundle.appVersion;
    task.targetBundleVersion = activeBundle.bundleVersion;
    task.payload.bundleVersion = activeBundle.bundleVersion;
    writeProfile('mmkv-onekey-app-setting', {
      onekey_pending_install_task: JSON.stringify(task),
    });
    const { store, selectDesktopOta } = loadStartup();
    store.setConsecutiveBootFailCount(2);

    const { bootFailCount, recoveryWindow, createRecoveryWindow } =
      runProductionBootThresholds(store);

    expect(bootFailCount).toBe(1);
    expect(store.getConsecutiveBootFailCount()).toBe(1);
    await expect(
      selectDesktopOta({ repairPendingOnly: true }),
    ).resolves.toBeUndefined();
    expect(store.getUpdateBundleData()).toBeUndefined();
    expect(recoveryWindow).toBeUndefined();
    expect(createRecoveryWindow).not.toHaveBeenCalled();
    const after = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(after.onekey_pending_install_task).toBeUndefined();
    expect(JSON.parse(after.onekey_failed_ota_bundle as string)).toEqual({
      appVersion: activeBundle.appVersion,
      bundleVersion: activeBundle.bundleVersion,
      buildNumber: '100',
    });
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(false);
  });

  it.each([false, true])(
    'rolls back an OTA after two crashed launches dismissed through recovery IPC (MAS: %s)',
    async (isMas) => {
      seedUpdateState();
      seedPendingTask();
      const pendingPath = path.join(
        mockProfileDir,
        'mmkv-onekey-app-setting.json',
      );
      const profile = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as {
        onekey_pending_install_task: string;
      };
      const task = JSON.parse(profile.onekey_pending_install_task) as {
        targetAppVersion: string;
        targetBundleVersion: string;
        payload: { bundleVersion: string };
      };
      task.targetAppVersion = activeBundle.appVersion;
      task.targetBundleVersion = activeBundle.bundleVersion;
      task.payload.bundleVersion = activeBundle.bundleVersion;
      writeProfile('mmkv-onekey-app-setting', {
        onekey_pending_install_task: JSON.stringify(task),
      });
      for (const count of [1, 2]) {
        jest.resetModules();
        const { store, selectDesktopOta } = loadStartup();
        expect(runProductionBootThresholds(store).bootFailCount).toBe(count);
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: activeBundle,
        });
        const shell = { loadURL: jest.fn() } as unknown as BrowserWindow;
        const state = createMainRendererRecoveryState();
        const openCrashedRecovery = jest.fn(() =>
          openRecovery(
            { reason: 'renderer-crash', selectedOta: activeBundle },
            isMas,
          ),
        );
        const crash = createRenderProcessGoneHandler({
          state,
          getSafelyBrowserWindow: () => shell,
          getAppShellUrl: () => 'file:///index.html',
          isAppQuitStarted: () => false,
          isBleQuitStarted: () => false,
          isSoftRestarting: () => false,
          setAppReady: jest.fn(),
          onReloadLimitReached: openCrashedRecovery,
        });
        for (let i = 0; i < 4; i += 1) {
          crash(undefined, { reason: 'crashed', exitCode: 5 });
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        expect(openCrashedRecovery).toHaveBeenCalledTimes(1);
        const recovery = openCrashedRecovery.mock.results[0]
          ?.value as ReturnType<typeof openRecovery>;
        const result = await recovery.tryAgain();
        resetBootFailCountOnGracefulQuit({
          store,
          mainRendererBootFailed: state.bootFailed,
        });
        expect(store.getConsecutiveBootFailCount()).toBe(count);
        expect(result).toEqual(isMas ? { needsManualRestart: true } : {});
        expect(recovery.app.relaunch).toHaveBeenCalledTimes(isMas ? 0 : 1);
        if (isMas) {
          expect(recovery.app.quit).not.toHaveBeenCalled();
          expect(recovery.app.exit).not.toHaveBeenCalled();
        }
      }

      jest.resetModules();
      const { store, selectDesktopOta } = loadStartup();
      const { bootFailCount, recoveryWindow, createRecoveryWindow } =
        runProductionBootThresholds(store);

      expect(bootFailCount).toBe(1);
      expect(store.getConsecutiveBootFailCount()).toBe(1);
      await expect(
        selectDesktopOta({ repairPendingOnly: true }),
      ).resolves.toBeUndefined();
      expect(store.getUpdateBundleData()).toBeUndefined();
      expect(recoveryWindow).toBeUndefined();
      expect(createRecoveryWindow).not.toHaveBeenCalled();
      const after = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<
        string,
        unknown
      >;
      expect(after.onekey_pending_install_task).toBeUndefined();
      expect(JSON.parse(after.onekey_failed_ota_bundle as string)).toEqual({
        appVersion: activeBundle.appVersion,
        bundleVersion: activeBundle.bundleVersion,
        buildNumber: '100',
      });
      await expect(
        store.processPreLaunchPendingTask(verifyPending),
      ).resolves.toBe(false);
    },
  );

  it.each([
    {
      name: 'cold-start recovery',
      source: { reason: 'boot-threshold' },
      count: 3,
    },
    {
      name: 'built-in renderer with an OTA pointer',
      source: { reason: 'renderer-crash' },
      count: 2,
    },
    {
      name: 'a replaced bundle version',
      source: {
        reason: 'renderer-crash',
        selectedOta: { ...activeBundle, bundleVersion: '3' },
      },
      count: 2,
    },
    {
      name: 'a replaced app version',
      source: {
        reason: 'renderer-crash',
        selectedOta: { ...activeBundle, appVersion: '6.6.1' },
      },
      count: 2,
    },
    {
      name: 'a boot already marked healthy',
      source: { reason: 'renderer-crash', selectedOta: activeBundle },
      count: 0,
    },
  ] satisfies { name: string; source: IRecoveryBootSource; count: number }[])(
    'starts a fresh boot after $name',
    async ({ source, count }) => {
      seedUpdateState();
      const { store } = loadStartup();
      store.setConsecutiveBootFailCount(count);
      await expect(openRecovery(source).tryAgain()).resolves.toEqual({});
      expect(store.getConsecutiveBootFailCount()).toBe(0);
      expect(store.getUpdateBundleData()).toEqual(activeBundle);
    },
  );

  it('keeps successful Quick Fix resets when requesting a restart', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.setConsecutiveBootFailCount(2);
    const recovery = openRecovery({
      reason: 'renderer-crash',
      selectedOta: activeBundle,
    });
    await expect(recovery.quickFix()).resolves.toEqual({});
    await expect(recovery.tryAgain()).resolves.toEqual({});
    expect(store.getConsecutiveBootFailCount()).toBe(0);
    expect(store.getUpdateBundleData()).toBeUndefined();
  });

  it('rejects recovery retry from a different window, subframe or URL', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.setConsecutiveBootFailCount(2);
    const recovery = openRecovery({ reason: 'boot-threshold' });
    const { event } = recovery;
    const invalid = [
      { ...event, sender: {} as IpcMainInvokeEvent['sender'] },
      { ...event, senderFrame: null },
      {
        ...event,
        senderFrame: {
          url: event.sender.mainFrame.url,
        } as IpcMainInvokeEvent['senderFrame'],
      },
    ];
    for (const ipcEvent of invalid) {
      await expect(recovery.tryAgain(ipcEvent)).resolves.toEqual({
        error: 'Invalid recovery sender',
      });
    }
    Object.defineProperty(event.sender.mainFrame, 'url', {
      value: 'file:///other.html',
    });
    await expect(recovery.tryAgain()).resolves.toEqual({
      error: 'Invalid recovery sender',
    });
    expect(store.getConsecutiveBootFailCount()).toBe(2);
    expect(recovery.app.relaunch).not.toHaveBeenCalled();
  });

  it('keeps a different pending target when the active OTA rolls back to verified history', async () => {
    seedUpdateState();
    seedPendingTask();
    const pendingPath = path.join(
      mockProfileDir,
      'mmkv-onekey-app-setting.json',
    );
    const profile = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as {
      onekey_pending_install_task: string;
    };
    const task = JSON.parse(profile.onekey_pending_install_task) as {
      targetAppVersion: string;
      targetBundleVersion: string;
    };
    task.targetAppVersion = activeBundle.appVersion;
    task.targetBundleVersion = '3';
    writeProfile('mmkv-onekey-app-setting', {
      onekey_pending_install_task: JSON.stringify(task),
    });
    const before = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<
      string,
      unknown
    >;
    const { store, selectDesktopOta } = loadStartup();
    const fallback = { ...activeBundle, bundleVersion: '4' };
    writeOtaFixture(fallback.bundleVersion);
    store.setFallbackUpdateBundleData([fallback]);
    store.setConsecutiveBootFailCount(2);

    const { bootFailCount, recoveryWindow } =
      runProductionBootThresholds(store);

    expect(bootFailCount).toBe(1);
    await expect(
      selectDesktopOta({ repairPendingOnly: true }),
    ).resolves.toMatchObject({ bundle: fallback });
    expect(store.getUpdateBundleData()).toEqual(fallback);
    expect(recoveryWindow).toBeUndefined();
    const after = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(after.onekey_pending_install_task).toBe(
      before.onekey_pending_install_task,
    );
    expect(JSON.parse(after.onekey_failed_ota_bundle as string)).toEqual({
      appVersion: activeBundle.appVersion,
      bundleVersion: activeBundle.bundleVersion,
      buildNumber: '100',
    });
  });

  it('opens recovery on the third failed boot without an active OTA', () => {
    const { store } = loadStartup();
    store.setConsecutiveBootFailCount(2);

    const {
      bootFailCount,
      recoveryWindow,
      recoveryWindowMock,
      createRecoveryWindow,
    } = runProductionBootThresholds(store);

    expect(bootFailCount).toBe(3);
    expect(store.getConsecutiveBootFailCount()).toBe(3);
    expect(recoveryWindow).toBe(recoveryWindowMock);
    expect(createRecoveryWindow).toHaveBeenCalledTimes(1);
  });

  it('counts a main renderer crash but ignores a clean exit and app shutdown', () => {
    const run = (reason: string, appQuitStarted = false) => {
      const state = createMainRendererRecoveryState();
      const callback = createRenderProcessGoneHandler({
        state,
        getSafelyBrowserWindow: () => undefined,
        getAppShellUrl: () => 'file:///index.html',
        isAppQuitStarted: () => appQuitStarted,
        isBleQuitStarted: () => false,
        isSoftRestarting: () => false,
        setAppReady: jest.fn(),
        onReloadLimitReached: jest.fn(),
      });
      callback(undefined, { reason, exitCode: 0 });
      return state.bootFailed;
    };

    expect(run('crashed')).toBe(true);
    expect(run('clean-exit')).toBe(false);
    expect(run('crashed', true)).toBe(false);
  });

  it('counts a failed selected shell load but not a cancelled or routed reload', () => {
    const shellUrl = 'file:///index.html';
    const createLoadFailedCallback = () => {
      const state = createMainRendererRecoveryState();
      const callback = createDidFailLoadHandler({
        state,
        getSafelyBrowserWindow: () =>
          ({ loadURL: jest.fn() }) as unknown as BrowserWindow,
        getAppShellUrl: () => shellUrl,
        isAppQuitStarted: () => false,
      });
      return { callback, state };
    };
    const run = (url: string, errorCode: number, isMainFrame = true) => {
      const { callback, state } = createLoadFailedCallback();
      callback(undefined, errorCode, '', url, isMainFrame);
      return state.bootFailed;
    };

    expect(run(shellUrl, -6)).toBe(true);
    expect(run(shellUrl, -3)).toBe(false);
    expect(run('file:///market/stock/JNJ', -6)).toBe(false);
    expect(run(shellUrl, -6, false)).toBe(false);
  });

  it.each(['native-version', 'native-build'])(
    'invalidates active bundles after a %s change',
    async (change) => {
      seedUpdateState();
      if (change === 'native-version') mockAppVersion = '6.8.0';
      else process.env.BUILD_NUMBER = '101';
      const { store, selectDesktopOta } = loadStartup();
      expect(await selectDesktopOta()).toBeUndefined();
      expect(store.getUpdateBundleData()).toBeUndefined();
    },
  );

  it('applies pending switches before resolving the first renderer path', async () => {
    seedUpdateState();
    seedPendingTask();
    const { store, selectDesktopOta } = loadStartup();
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(true);
    expect((await selectDesktopOta())?.indexHtmlPath).toBe(
      path.join(
        mockProfileDir,
        'onekey-bundle',
        '6.7.0-3',
        'build',
        'index.html',
      ),
    );
    expect(store.getNativeVersion()).toBe('6.7.0');
    expect(store.getNativeBuildNumber()).toBe('100');
  });

  it('reconciles a partially committed switch after a failed boot without rotating history', async () => {
    const latest = { ...activeBundle, bundleVersion: '3' };
    seedUpdateState();
    seedPendingTask();
    const { store, selectDesktopOta } = loadStartup();
    expect(await selectDesktopOta({ repairPendingOnly: true })).toMatchObject({
      bundle: activeBundle,
    });
    expect(store.getFallbackUpdateBundleData()).toEqual([]);

    // Simulate a process stopping after the update-state write and before MMKV.
    store.activateOtaBundle(latest);
    const updatePath = path.join(mockProfileDir, 'OneKey-update-state.json');
    const updateState = fs.readFileSync(updatePath, 'utf8');
    expect(await selectDesktopOta({ repairPendingOnly: true })).toMatchObject({
      bundle: latest,
    });
    expect(store.getFallbackUpdateBundleData()).toEqual([activeBundle]);
    expect(fs.readFileSync(updatePath, 'utf8')).toBe(updateState);
    const mmkv = JSON.parse(
      fs.readFileSync(
        path.join(mockProfileDir, 'mmkv-onekey-app-setting.json'),
        'utf8',
      ),
    ) as { onekey_pending_install_task: string };
    expect(JSON.parse(mmkv.onekey_pending_install_task)).toMatchObject({
      status: 'applied_waiting_verify',
    });
  });

  it.each([null, false, 'malformed'])(
    'recovers from malformed OTA state %p with verified history',
    async (updateBundleData) => {
      writeProfile('OneKey-update-state', {
        nativeVersion: '6.7.0',
        nativeBuildNumber: '100',
        updateBundleData,
        fallbackUpdateBundleData: [null, activeBundle],
      });
      const { store, selectDesktopOta } = loadStartup();
      expect(await selectDesktopOta()).toMatchObject({ bundle: activeBundle });
      expect(store.getUpdateBundleData()).toEqual(activeBundle);
    },
  );

  it('recovers legacy history with exact signed build proof and only backfills proven entries', async () => {
    const oldest = {
      ...activeBundle,
      bundleVersion: '1',
      signature: 'wrong-native-build',
    };
    const latest = {
      ...activeBundle,
      bundleVersion: '4',
      signature: 'wrong-native-build',
    };
    const recent = { ...activeBundle, bundleVersion: '3' };
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      updateBundleData: latest,
      fallbackUpdateBundleData: [oldest, activeBundle, recent],
    });
    const bundleModule = require('../bundle') as typeof import('../bundle');
    const original = bundleModule.getMetadata;
    const verifyMetadata = jest
      .spyOn(bundleModule, 'getMetadata')
      .mockImplementation(async ({ expectedBuildNumber, ...params }) => {
        expect(expectedBuildNumber).toBe('100');
        if (params.signature === 'wrong-native-build') {
          throw new OneKeyLocalError('Signed metadata buildNumber mismatch');
        }
        return original(params);
      });
    try {
      const { store, selectDesktopOta } = loadStartup();
      expect(await selectDesktopOta()).toMatchObject({ bundle: recent });
      expect(store.getNativeBuildNumber()).toBe('100');
      expect(store.getFallbackUpdateBundleData()).toEqual([activeBundle]);
      expect(verifyMetadata).toHaveBeenCalledTimes(4);
    } finally {
      verifyMetadata.mockRestore();
    }
  });

  it('keeps an explicit built-in reset with valid history', async () => {
    seedUpdateState();
    const { store, selectDesktopOta } = loadStartup();
    store.setFallbackUpdateBundleData([
      { ...activeBundle, bundleVersion: '3' },
    ]);
    store.clearUpdateBundleData();
    expect(await selectDesktopOta()).toBeUndefined();
    expect(store.getFallbackUpdateBundleData()).toHaveLength(1);
  });

  it('skips a missing bootstrap and an invalid recent bundle before loading older history', async () => {
    const latest = { ...activeBundle, bundleVersion: '4' };
    const recent = { ...activeBundle, bundleVersion: '3' };
    const latestLocation = writeOtaFixture('4');
    fs.rmSync(path.join(latestLocation, 'main.js'));
    fs.writeFileSync(
      path.join(mockProfileDir, 'onekey-bundle', '6.7.0-3', 'metadata.json'),
      '{}',
    );
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      updateBundleData: latest,
      fallbackUpdateBundleData: [activeBundle, recent],
    });
    const { store, selectDesktopOta } = loadStartup();
    expect(await selectDesktopOta()).toMatchObject({ bundle: activeBundle });
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
    expect(store.isFailedOtaBundle(latest)).toBe(true);
    expect(store.isFailedOtaBundle(recent)).toBe(true);
    const persisted = JSON.parse(
      fs.readFileSync(
        path.join(mockProfileDir, 'mmkv-onekey-app-setting.json'),
        'utf8',
      ),
    ) as { onekey_failed_ota_bundles: string };
    expect(JSON.parse(persisted.onekey_failed_ota_bundles)).toEqual({
      appVersion: activeBundle.appVersion,
      buildNumber: '100',
      bundleVersions: [latest.bundleVersion, recent.bundleVersion],
    });
  });

  it.each(['missing', 'modified'])(
    'verifies a %s bootstrap after an HTML script end tag with attributes',
    async (failure) => {
      seedUpdateState();
      const dir = writeOtaFixture(
        activeBundle.bundleVersion,
        '<!-- <script src="/ignored.js"></script> -->' +
          '<ScRiPt data-value=">" SRC="/main.js?cache=1"></sCrIpT\t\n invalid>' +
          '<script>const tag = "<script src=ignored.js>";</script>' +
          '<template><script src="/inert.js"></script></template>' +
          '<script src="/second.js"></script>',
        { 'second.js': 'window.second = true;' },
      );
      const { store, selectDesktopOta } = loadStartup();
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      const file = path.join(dir, 'second.js');
      if (failure === 'missing') fs.rmSync(file);
      else fs.writeFileSync(file, 'modified');
      await expect(selectDesktopOta()).resolves.toBeUndefined();
      expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
      const { dialog } =
        jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(dialog.showMessageBox).toHaveBeenCalledTimes(
        failure === 'modified' ? 1 : 0,
      );
    },
  );

  it.each([
    { code: 'EACCES', file: '../metadata.json' },
    { code: 'EPERM', file: 'index.html' },
    { code: 'EBUSY', file: 'main.js' },
    { code: 'EMFILE', file: '..' },
  ])(
    'falls back on $code reading $file without quarantining the OTA',
    async ({ code, file }) => {
      seedUpdateState();
      const dir = writeOtaFixture(activeBundle.bundleVersion);
      const fallback = { ...activeBundle, bundleVersion: '3' };
      const { store, selectDesktopOta } = loadStartup();
      store.setFallbackUpdateBundleData([fallback]);
      const unavailable = path.resolve(dir, file);
      const readError = Object.assign(new Error('fixture read failed'), {
        code,
      });
      const open = fs.openSync;
      const openSpy = jest
        .spyOn(fs, 'openSync')
        .mockImplementation((target, ...args) => {
          if (target === unavailable) throw readError;
          return open(target, ...args);
        });
      const readdir = fs.readdirSync;
      const dirSpy = jest.spyOn(fs, 'readdirSync').mockImplementation(((
        target,
        options,
      ) => {
        if (file === '..' && target === unavailable) throw readError;
        return Reflect.apply(readdir, fs, [target, options]) as unknown;
      }) as typeof fs.readdirSync);
      try {
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: fallback,
        });
        expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
        expect(store.getFallbackUpdateBundleData()).toContainEqual(
          activeBundle,
        );
        const { dialog } =
          jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
      } finally {
        openSpy.mockRestore();
        dirSpy.mockRestore();
      }
      store.activateOtaBundle(activeBundle);
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
    },
  );

  it('defers a temporarily unreadable pending target without revoking it', async () => {
    seedUpdateState();
    seedPendingTask();
    const pending = { ...activeBundle, bundleVersion: '3' };
    const { store, selectDesktopOta } = loadStartup();
    const bundle = require('../bundle') as typeof import('../bundle');
    const startup = require('./otaStartup') as IOtaStartupModule;
    const recovery = startup.createOtaRecoveryState();
    const error = new bundle.BundleVerificationError(
      'fixture read failure',
      'io',
    );
    const read = bundle.getMetadata;
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const spy = jest
      .spyOn(bundle, 'getMetadata')
      .mockImplementation((params) =>
        params.bundleVersion === pending.bundleVersion
          ? Promise.reject(error)
          : read(params),
      );
    try {
      await expect(selectDesktopOta({ recovery })).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(store.isFailedOtaBundle(pending)).toBe(false);
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ bundleVersion: pending.bundleVersion }),
      );
      spy.mockRestore();
      // A fresh recovery skips the pending task until the read retry delay passes.
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      clock.mockReturnValue(now + 30_001);
      await expect(selectDesktopOta({ recovery })).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(store.isFailedOtaBundle(pending)).toBe(false);
      clock.mockReturnValue(now + 60_002);
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: pending,
      });
    } finally {
      spy.mockRestore();
      clock.mockRestore();
    }
  });

  it('checks a healthy installed signature independently of a rejected pending signature', async () => {
    seedUpdateState();
    const stale = { ...activeBundle, signature: 'stale-signature' };
    seedPendingTask('6.7.0', activeBundle.bundleVersion, stale);
    const { store, selectDesktopOta } = loadStartup();
    const bundle = require('../bundle') as typeof import('../bundle');
    const read = bundle.getMetadata;
    const spy = jest
      .spyOn(bundle, 'getMetadata')
      .mockImplementation(async (params) => {
        if (params.signature === stale.signature)
          throw new OneKeyLocalError('Invalid signature fixture');
        return read(params);
      });
    try {
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ signature: stale.signature }),
      );
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ signature: activeBundle.signature }),
      );
      expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
      await expect(
        store.processPreLaunchPendingTask(verifyPending),
      ).resolves.toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('skips a runtime asset read failure in the replacement window and only warns on a hash mismatch', async () => {
    seedUpdateState();
    const dir = writeOtaFixture(activeBundle.bundleVersion);
    const { store, selectDesktopOta } = loadStartup();
    const fallback = { ...activeBundle, bundleVersion: '3' };
    store.setFallbackUpdateBundleData([fallback]);
    const startup = require('./otaStartup') as IOtaStartupModule;
    const bundle = require('../bundle') as typeof import('../bundle');
    const recovery = startup.createOtaRecoveryState();
    const { app, dialog } =
      jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
    const selected = await selectDesktopOta({ recovery });
    expect(selected?.bundle).toEqual(activeBundle);
    startup.handleOtaVerificationFailure(
      activeBundle,
      new bundle.BundleVerificationError('fixture read failure', 'io'),
      recovery,
    );
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    await expect(
      selectDesktopOta({ recovery, skipPending: true }),
    ).resolves.toMatchObject({ bundle: fallback });
    expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
    fs.writeFileSync(path.join(dir, 'main.js'), 'edited asset');
    const asset = {
      bundleDirPath: dir,
      metadata: selected?.metadata ?? {},
      driveLetter: '',
      url: 'main.js',
      allowIndexFallback: false,
    };
    for (let i = 0; i < 2; i += 1) {
      try {
        bundle.readVerifiedBundleFile(asset);
        throw new OneKeyLocalError('Unexpected verified asset');
      } catch (error) {
        expect(error).toMatchObject({ kind: 'hash-mismatch' });
        startup.handleOtaVerificationFailure(activeBundle, error, recovery);
      }
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
    expect(store.getUpdateBundleData()).toEqual(fallback);
    expect(app.exit).not.toHaveBeenCalled();
  });

  it('selects recent history in memory and independently records failed targets when update-state is locked', async () => {
    const latest = { ...activeBundle, bundleVersion: '4' };
    const recent = { ...activeBundle, bundleVersion: '3' };
    const latestLocation = writeOtaFixture('4');
    fs.writeFileSync(path.join(latestLocation, 'index.html'), 'tampered');
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      updateBundleData: latest,
      fallbackUpdateBundleData: [activeBundle, recent],
    });
    const { store, selectDesktopOta } = loadStartup();
    const updateStore = store.getStoreForKey(
      EDesktopStoreKeys.UpdateBundleData,
    );
    const lockedWrite = jest
      .spyOn(updateStore, 'store', 'set')
      .mockImplementation(() => {
        throw Object.assign(new Error('write denied'), { code: 'EPERM' });
      });
    try {
      expect(await selectDesktopOta()).toMatchObject({ bundle: recent });
      expect(store.getUpdateBundleData()).toEqual(latest);
      expect(store.isFailedOtaBundle(latest)).toBe(true);
    } finally {
      lockedWrite.mockRestore();
    }
    jest.resetModules();
    const restarted = loadStartup();
    expect(restarted.store.isFailedOtaBundle(latest)).toBe(true);
    expect(await restarted.selectDesktopOta()).toMatchObject({
      bundle: recent,
    });
    process.env.BUILD_NUMBER = '101';
    expect(restarted.store.isFailedOtaBundle(latest)).toBe(false);
    expect(await restarted.selectDesktopOta()).toBeUndefined();
    expect(restarted.store.getFallbackUpdateBundleData()).toEqual([]);
  });

  it.each([
    { history: [{ ...activeBundle, bundleVersion: '/../../outside' }] },
    { history: [null] },
    { history: [{}] },
    { history: 'invalid persisted array' },
  ])('safely activates an OTA with malformed history %p', ({ history }) => {
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      fallbackUpdateBundleData: history,
    });
    const { store } = loadStartup();
    expect(store.activateOtaBundle(activeBundle)).toEqual([]);
    expect(store.getFallbackUpdateBundleData()).toEqual([]);
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
  });

  it('replaces a poisoned active pointer and retains the legal history entries', () => {
    const latest = { ...activeBundle, bundleVersion: '8' };
    const poisoned = { ...activeBundle, bundleVersion: '/../../outside' };
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      updateBundleData: poisoned,
      fallbackUpdateBundleData: [poisoned, activeBundle],
    });
    const { store } = loadStartup();
    expect(store.activateOtaBundle(latest)).toEqual([]);
    expect(store.getFallbackUpdateBundleData()).toEqual([activeBundle]);
  });

  it('protects the new active OTA when activating an older history entry', () => {
    const [oldest, next, recent, current] = ['0', '1', '3', '4'].map(
      (bundleVersion) => ({ ...activeBundle, bundleVersion }),
    );
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      updateBundleData: current,
      fallbackUpdateBundleData: [oldest, next, activeBundle, recent],
    });
    const { store } = loadStartup();
    expect(store.activateOtaBundle(activeBundle)).toEqual([oldest]);
    expect(store.getFallbackUpdateBundleData()).toEqual([
      next,
      recent,
      current,
    ]);
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
  });

  it('revokes a pending switch for the failed OTA before clearing its boot pointer', async () => {
    seedUpdateState();
    seedPendingTask();
    const pendingPath = path.join(
      mockProfileDir,
      'mmkv-onekey-app-setting.json',
    );
    const profile = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as {
      onekey_pending_install_task: string;
    };
    const task = JSON.parse(profile.onekey_pending_install_task) as {
      targetAppVersion: string;
      targetBundleVersion: string;
      payload: { bundleVersion: string };
    };
    task.targetAppVersion = activeBundle.appVersion;
    task.targetBundleVersion = activeBundle.bundleVersion;
    task.payload.bundleVersion = activeBundle.bundleVersion;
    writeProfile('mmkv-onekey-app-setting', {
      onekey_pending_install_task: JSON.stringify(task),
    });

    const { store } = loadStartup();
    expect(
      store.revokePendingSwitchForFailedBundle(
        activeBundle.appVersion,
        activeBundle.bundleVersion,
      ),
    ).toBe(true);
    store.clearUpdateBundleData();
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(false);
    expect(store.getUpdateBundleData()).toBeUndefined();
    const after = JSON.parse(fs.readFileSync(pendingPath, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(after.onekey_pending_install_task).toBeUndefined();
  });

  it('leaves a different pending target untouched during failed-bundle rollback', async () => {
    seedUpdateState();
    seedPendingTask();
    const { store } = loadStartup();
    expect(
      store.revokePendingSwitchForFailedBundle(
        activeBundle.appVersion,
        activeBundle.bundleVersion,
      ),
    ).toBe(false);
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(true);
  });

  it.each(['native-version', 'native-build'])(
    'rejects stale pending switches after a %s change',
    async (change) => {
      seedUpdateState();
      seedPendingTask();
      if (change === 'native-version') mockAppVersion = '6.8.0';
      else process.env.BUILD_NUMBER = '101';
      const { store } = loadStartup();
      await expect(
        store.processPreLaunchPendingTask(verifyPending),
      ).resolves.toBe(false);
      expect(store.getUpdateBundleData()).toEqual(activeBundle);
    },
  );

  it('does not activate a pending switch with a mismatched payload appVersion', async () => {
    seedUpdateState();
    const task = {
      status: 'pending',
      action: 'switch-bundle',
      type: 'jsbundle-switch',
      scheduledEnvAppVersion: '6.7.0',
      scheduledEnvBuildNumber: '100',
      scheduledEnvBundleVersion: '2',
      expiresAt: Date.now() + 60_000,
      payload: { ...activeBundle, appVersion: '6.6.0', bundleVersion: '3' },
    };
    writeProfile('mmkv-onekey-app-setting', {
      onekey_pending_install_task: JSON.stringify(task),
    });
    const { store } = loadStartup();
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(false);
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
    const mmkvAfter = JSON.parse(
      fs.readFileSync(
        path.join(mockProfileDir, 'mmkv-onekey-app-setting.json'),
        'utf8',
      ),
    ) as Record<string, unknown>;
    expect(mmkvAfter.onekey_pending_install_task).toBe(JSON.stringify(task));
  });

  it('documents the unsupported same-native replacement with legacy-only bundle state', async () => {
    writeProfile('OneKey', {
      ...preferences,
      nativeVersion: '6.7.0',
      nativeBuildNumber: '100',
      updateBundleData: activeBundle,
    });
    seedPendingTask();
    const { store, selectDesktopOta } = loadStartup();
    await expect(
      store.processPreLaunchPendingTask(verifyPending),
    ).resolves.toBe(false);
    expect(await selectDesktopOta()).toBeUndefined();
  });

  it.each(['OneKey-update-state', 'OneKey-runtime-state'])(
    'recovers malformed %s JSON and persists fresh state across restart',
    (name) => {
      fs.writeFileSync(
        path.join(mockProfileDir, `${name}.json`),
        '{incomplete',
      );
      const before = fs.readFileSync(path.join(mockProfileDir, 'OneKey.json'));
      const { store } = loadStartup();
      expect(store.getUpdateBundleData()).toBeUndefined();
      expect(store.getConsecutiveBootFailCount()).toBe(0);
      store.activateOtaBundle(activeBundle);
      expect(store.incrementConsecutiveBootFailCount()).toBe(1);
      expect(store.getGPUCrashStats().count).toBe(0);
      jest.resetModules();
      const restarted = require('./store') as IStoreModule;
      expect(restarted.getUpdateBundleData()).toEqual(activeBundle);
      expect(restarted.getConsecutiveBootFailCount()).toBe(1);
      expect(fs.readFileSync(path.join(mockProfileDir, 'OneKey.json'))).toEqual(
        before,
      );
    },
  );

  it('keeps invalid wallet preferences intact and surfaces their parsing error', () => {
    const file = path.join(mockProfileDir, 'OneKey.json');
    fs.writeFileSync(file, '{invalid-wallet-preferences');
    expect(() => {
      require('./store');
    }).toThrow(SyntaxError);
    expect(fs.readFileSync(file, 'utf8')).toBe('{invalid-wallet-preferences');
  });
});

describe('desktop FETCH_STREAM sender trust boundary', () => {
  it.each(['open', 'read', 'cancel'] as const)(
    'forwards a committed main-frame %s request and preserves its result',
    async (action) => {
      const fixture = createProductionFetchStreamFixture();
      if (action === 'read') {
        fixture.context.src = 'file:///opt/onekey/ota/index.html';
        fixture.frame.url = `${fixture.context.src}#/home`;
      }
      const request: IFetchStreamRequest =
        action === 'open'
          ? { action, url: 'https://fixture.example/stream', headers: [] }
          : { action, id: 'fixture-stream' };
      let response: IFetchStreamResult = { ok: true, cancelled: true };
      if (action === 'open') {
        response = {
          ok: true,
          response: {
            id: 'fixture-stream',
            status: 200,
            statusText: 'OK',
            headers: [],
          },
        };
      } else if (action === 'read') {
        response = { ok: true, chunk: { done: true, b64: '' } };
      }
      fixture.fetchStreamRequest.mockResolvedValue(response);

      await expect(fixture.handler(fixture.event, request)).resolves.toBe(
        response,
      );
      expect(fixture.fetchStreamRequest).toHaveBeenCalledTimes(1);
      expect(fixture.fetchStreamRequest).toHaveBeenCalledWith(request);
    },
  );

  it.each([
    'same-ID child frame',
    'guest or foreign sender',
    'wrong document URL',
    'uncommitted shell',
    'destroyed sender',
    'senderFrame getter throws',
    'mainFrame getter throws',
    'missing trust predicate',
  ])('rejects %s without forwarding a request', async (scenario) => {
    const fixture = createProductionFetchStreamFixture();
    switch (scenario) {
      case 'same-ID child frame':
        fixture.event.senderFrame = { url: fixture.frame.url };
        break;
      case 'guest or foreign sender':
        fixture.event.sender.id = 2;
        break;
      case 'wrong document URL':
        fixture.frame.url = 'file:///opt/other/index.html';
        break;
      case 'uncommitted shell':
        fixture.context.selectedShellDocumentCommitted = false;
        break;
      case 'destroyed sender':
        fixture.event.sender.isDestroyed = () => true;
        break;
      case 'senderFrame getter throws':
        Object.defineProperty(fixture.event, 'senderFrame', {
          get() {
            throw new OneKeyLocalError('frame destroyed');
          },
        });
        break;
      case 'mainFrame getter throws':
        Object.defineProperty(fixture.event.sender, 'mainFrame', {
          get() {
            throw new OneKeyLocalError('contents destroyed');
          },
        });
        break;
      case 'missing trust predicate':
        delete fixture.mainAppFunctions.isTrustedMainWindowSender;
        break;
      default:
        throw new OneKeyLocalError(`Unexpected scenario: ${scenario}`);
    }

    await expect(
      fixture.handler(fixture.event, {
        action: 'cancel',
        id: 'fixture-stream',
      }),
    ).resolves.toEqual({ ok: false, error: 'not allowed' });
    expect(fixture.fetchStreamRequest).not.toHaveBeenCalled();
  });

  it('uses the live main window after its ID changes', async () => {
    const fixture = createProductionFetchStreamFixture();
    const request: IFetchStreamRequest = {
      action: 'read',
      id: 'fixture-stream',
    };
    fixture.setMainId(2);
    await expect(fixture.handler(fixture.event, request)).resolves.toEqual({
      ok: false,
      error: 'not allowed',
    });
    expect(fixture.fetchStreamRequest).not.toHaveBeenCalled();

    const frame = { url: fixture.frame.url };
    const event: IRelayEvent = {
      sender: { id: 2, isDestroyed: () => false, mainFrame: frame },
      senderFrame: frame,
    };
    await expect(fixture.handler(event, request)).resolves.toEqual({
      ok: true,
      cancelled: true,
    });
    expect(fixture.fetchStreamRequest).toHaveBeenCalledTimes(1);
    expect(fixture.fetchStreamRequest).toHaveBeenCalledWith(request);
  });
});
