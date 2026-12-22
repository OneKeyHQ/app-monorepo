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

import { resetBootFailCountOnGracefulQuit } from './bootFailRecovery';
import { createFetchStreamIpcHandler } from './fetchStreamRelay';
import { createMainWindowSenderTrustPredicate } from './mainWindowShellTrust';
import {
  createDidFailLoadHandler,
  createMainRendererRecoveryState,
  createRenderProcessGoneHandler,
  isNativeRendererFailure,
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

async function runProductionBootThresholds(
  store: IStoreModule,
  options?: Partial<Parameters<IOtaStartupModule['selectDesktopBoot']>[0]>,
) {
  const { selectDesktopBoot } = require('./otaStartup') as IOtaStartupModule;
  const recoveryWindowMock = { on: jest.fn() };
  const createRecoveryWindow = jest.fn(() => recoveryWindowMock);
  const { ota, bootFailCount } = await selectDesktopBoot({
    useOta: true,
    ...options,
  });
  store.recordBootAttempt(ota?.bundle.bundleVersion ?? null, bootFailCount);
  return {
    ota,
    bootFailCount,
    recoveryWindow: bootFailCount >= 3 ? createRecoveryWindow() : undefined,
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

async function exhaustRendererReloads(reason: string, isMas: boolean) {
  const loadURL = jest.fn();
  const shell = { loadURL } as unknown as BrowserWindow;
  const state = createMainRendererRecoveryState();
  const openRendererRecovery = jest.fn(
    (_window: BrowserWindow, source: IRecoveryBootSource) =>
      openRecovery(source, isMas),
  );
  const crash = createRenderProcessGoneHandler({
    state,
    selectedOta: activeBundle,
    getSafelyBrowserWindow: () => shell,
    getAppShellUrl: () => 'file:///index.html',
    isAppQuitStarted: () => false,
    isBleQuitStarted: () => false,
    isSoftRestarting: () => false,
    setAppReady: jest.fn(),
    onReloadLimitReached: openRendererRecovery,
  });
  for (let i = 0; i < 4; i += 1) {
    crash(undefined, { reason, exitCode: 5 });
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(loadURL).toHaveBeenCalledTimes(3);
  expect(openRendererRecovery).toHaveBeenCalledTimes(1);
  const result = openRendererRecovery.mock.results[0];
  if (result?.type !== 'return') {
    throw new OneKeyLocalError('Renderer recovery did not open');
  }
  return {
    state,
    recovery: result.value,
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

  it('keeps the active OTA after its second unsuccessful boot', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.recordBootAttempt(activeBundle.bundleVersion, 1);

    const { bootFailCount, recoveryWindow, createRecoveryWindow } =
      await runProductionBootThresholds(store);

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
    store.recordBootAttempt(activeBundle.bundleVersion, 2);

    const { bootFailCount, recoveryWindow, createRecoveryWindow } =
      await runProductionBootThresholds(store);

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
        expect((await runProductionBootThresholds(store)).bootFailCount).toBe(
          count,
        );
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: activeBundle,
        });
        const { recovery, state } = await exhaustRendererReloads(
          'crashed',
          isMas,
        );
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
        await runProductionBootThresholds(store);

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
    ['launch-failed', false],
    ['launch-failed', true],
    ['integrity-failure', false],
    ['integrity-failure', true],
  ] as const)(
    'preserves the selected OTA after two %s recovery retries (MAS: %s)',
    async (reason, isMas) => {
      const fallback = { ...activeBundle, bundleVersion: '3' };
      writeProfile('OneKey-update-state', {
        nativeVersion: activeBundle.appVersion,
        nativeBuildNumber: '100',
        updateBundleData: activeBundle,
        fallbackUpdateBundleData: [fallback],
      });
      const retryCounts: number[] = [];
      for (let launch = 0; launch < 2; launch += 1) {
        jest.resetModules();
        const { store, selectDesktopOta } = loadStartup();
        expect(
          (await runProductionBootThresholds(store)).recoveryWindow,
        ).toBeUndefined();
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: activeBundle,
        });
        const { recovery, state } = await exhaustRendererReloads(reason, isMas);
        await expect(recovery.tryAgain()).resolves.toEqual(
          isMas ? { needsManualRestart: true } : {},
        );
        retryCounts.push(store.getConsecutiveBootFailCount());
        resetBootFailCountOnGracefulQuit({
          store,
          mainRendererBootFailed: state.bootFailed,
        });
        expect(recovery.app.relaunch).toHaveBeenCalledTimes(isMas ? 0 : 1);
      }

      jest.resetModules();
      const { store, selectDesktopOta } = loadStartup();
      const result = await runProductionBootThresholds(store);
      expect(result.recoveryWindow).toBeUndefined();
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(retryCounts).toEqual([0, 0]);
      expect(result.bootFailCount).toBe(1);
      expect(store.getUpdateBundleData()).toEqual(activeBundle);
      expect(store.getFallbackUpdateBundleData()).toEqual([fallback]);
      expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
      expect(store.isFailedOtaBundle(fallback)).toBe(false);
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
    store.recordBootAttempt(activeBundle.bundleVersion, 2);

    const { bootFailCount, recoveryWindow } =
      await runProductionBootThresholds(store);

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

  it('recovers after crashes in window construction and session setup without charging the selected OTA', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    store.recordBootAttempt(activeBundle.bundleVersion, 1);
    for (const stage of ['BrowserWindow construction', 'session setup']) {
      jest.resetModules();
      const { prepareDesktopWindowBoot } =
        require('./otaStartup') as IOtaStartupModule;
      const init = async () => {
        const result = await prepareDesktopWindowBoot({ useOta: true });
        expect(result.ota?.bundle).toEqual(activeBundle);
        expect(result.initializationFailed).toBe(false);
        throw new OneKeyLocalError(stage);
      };
      await expect(init()).rejects.toThrow(stage);
    }

    jest.resetModules();
    const { store: reloaded } = loadStartup();
    const { prepareDesktopWindowBoot } =
      require('./otaStartup') as IOtaStartupModule;
    await expect(prepareDesktopWindowBoot({ useOta: true })).resolves.toEqual({
      ota: undefined,
      bootFailCount: 3,
      initializationFailed: true,
    });
    expect(reloaded.getBootAttempt()).toMatchObject({
      bundleVersion: activeBundle.bundleVersion,
      count: 1,
    });
    expect(reloaded.isFailedOtaBundle(activeBundle)).toBe(false);
    resetBootFailCountOnGracefulQuit({
      store: reloaded,
      mainRendererBootFailed: false,
    });
    expect(reloaded.getWindowInitializationAttempts()).toBe(3);

    const { prepareRecoveryRetry } =
      require('./bootFailRecovery') as typeof import('./bootFailRecovery');
    prepareRecoveryRetry(reloaded, { reason: 'boot-threshold' });
    expect(reloaded.getWindowInitializationAttempts()).toBe(0);
    expect(reloaded.getBootAttempt()?.count).toBe(0);
  });

  it('keeps the prior renderer streak until load and resets initialization on quit or shell change', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    const { prepareDesktopWindowBoot } =
      require('./otaStartup') as IOtaStartupModule;
    store.recordBootAttempt(null, 1);
    const first = await prepareDesktopWindowBoot({ useOta: true });
    expect(first).toMatchObject({
      ota: { bundle: activeBundle },
      bootFailCount: 1,
    });
    expect(store.getWindowInitializationAttempts()).toBe(1);
    resetBootFailCountOnGracefulQuit({ store, mainRendererBootFailed: false });
    expect(store.getWindowInitializationAttempts()).toBe(0);
    expect(store.getBootAttempt()).toMatchObject({
      bundleVersion: null,
      count: 1,
    });

    const sameLaunch = await prepareDesktopWindowBoot({
      useOta: true,
      sameLaunch: true,
    });
    store.recordBootAttempt(
      sameLaunch.ota?.bundle.bundleVersion ?? null,
      sameLaunch.bootFailCount,
    );
    expect(store.getBootAttempt()).toMatchObject({
      bundleVersion: activeBundle.bundleVersion,
      count: 1,
    });
    expect(store.getWindowInitializationAttempts()).toBe(0);

    store.beginWindowInitialization();
    process.env.BUILD_NUMBER = '101';
    jest.resetModules();
    const { store: upgraded } = loadStartup();
    expect(upgraded.getBootAttempt()).toBeUndefined();
    expect(upgraded.beginWindowInitialization()).toBe(1);
  });

  it('opens recovery on the third failed boot without an active OTA', async () => {
    const { store } = loadStartup();
    store.recordBootAttempt(null, 2);

    const {
      bootFailCount,
      recoveryWindow,
      recoveryWindowMock,
      createRecoveryWindow,
    } = await runProductionBootThresholds(store);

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
    expect(run('launch-failed')).toBe(false);
    expect(run('integrity-failure')).toBe(false);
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

  it.each(['launch-failed', 'integrity-failure'])(
    'preserves a built-in shell load failure after %s and tallies it toward recovery',
    async (reason) => {
      const { store } = loadStartup();
      const shellUrl = 'file:///index.html';
      const state = createMainRendererRecoveryState();
      const loadURL = jest.fn().mockResolvedValue(undefined);
      const browserWindow = { loadURL } as unknown as BrowserWindow;
      const getSafelyBrowserWindow = () => browserWindow;
      const getAppShellUrl = () => shellUrl;
      const isAppQuitStarted = () => false;
      let nativeRetry = false;
      const handleGone = createRenderProcessGoneHandler({
        state,
        getSafelyBrowserWindow,
        getAppShellUrl,
        isAppQuitStarted,
        isBleQuitStarted: () => false,
        isSoftRestarting: () => false,
        setAppReady: jest.fn(),
        onRendererGone: ({ reason: exitReason }) => {
          nativeRetry = isNativeRendererFailure(exitReason);
          return false;
        },
        onReloadLimitReached: jest.fn(),
      });
      const handleBuiltinLoad = createDidFailLoadHandler({
        state,
        getSafelyBrowserWindow,
        getAppShellUrl,
        isAppQuitStarted,
      });
      const recoverOta = jest.fn(() => true);
      const handleOtaLoad = createDidFailLoadHandler({
        state,
        getSafelyBrowserWindow,
        getAppShellUrl,
        isAppQuitStarted,
        ota: { isRetryingRenderer: () => nativeRetry, recover: recoverOta },
      });
      for (const count of [1, 2]) {
        expect((await runProductionBootThresholds(store)).bootFailCount).toBe(
          count,
        );
        state.bootFailed = false;
        handleGone(undefined, { reason, exitCode: 1 });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(loadURL).toHaveBeenCalledWith(shellUrl);
        handleOtaLoad(undefined, -6, '', shellUrl, true);
        handleBuiltinLoad(undefined, -3, '', shellUrl, true);
        handleBuiltinLoad(undefined, -6, '', shellUrl, false);
        handleBuiltinLoad(undefined, -6, '', 'file:///market/stock/JNJ', true);
        expect(recoverOta).not.toHaveBeenCalled();
        expect(state.bootFailed).toBe(false);
        handleBuiltinLoad(undefined, -6, '', shellUrl, true);
        expect(state.bootFailed).toBe(true);
        resetBootFailCountOnGracefulQuit({
          store,
          mainRendererBootFailed: state.bootFailed,
        });
        expect(store.getBootAttempt()?.count).toBe(count);
      }
      expect(
        (await runProductionBootThresholds(store)).recoveryWindow,
      ).toBeDefined();
    },
  );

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
    writeOtaFixture(oldest.bundleVersion);
    writeOtaFixture(latest.bundleVersion);
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      updateBundleData: latest,
      fallbackUpdateBundleData: [oldest, activeBundle, recent],
    });
    const bundleModule = require('../bundle') as typeof import('../bundle');
    const original = bundleModule.getMetadata;
    const verifyMetadata = jest
      .spyOn(bundleModule, 'getMetadata')
      .mockImplementation(async ({ requireSignature, ...params }) => {
        expect(requireSignature).toBe(true);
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
      expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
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
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
        expect(store.getFallbackUpdateBundleData()).toEqual([fallback]);
        const { dialog } =
          jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
      } finally {
        openSpy.mockRestore();
        dirSpy.mockRestore();
      }
      jest.resetModules();
      await expect(loadStartup().selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
    },
  );

  it.each([false, true])(
    'keeps the persisted active OTA when startup uses built-in (history unavailable: %s)',
    async (withHistory) => {
      seedUpdateState();
      const fallback = { ...activeBundle, bundleVersion: '3' };
      const { store, selectDesktopOta } = loadStartup();
      if (withHistory) store.setFallbackUpdateBundleData([fallback]);
      const bundle = require('../bundle') as typeof import('../bundle');
      const read = jest
        .spyOn(bundle, 'getMetadata')
        .mockRejectedValue(
          new bundle.BundleVerificationError('temporarily unavailable', 'io'),
        );
      try {
        await expect(selectDesktopOta()).resolves.toBeUndefined();
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
        expect(store.getFallbackUpdateBundleData()).toEqual(
          withHistory ? [fallback] : [],
        );
        expect(store.getNativeBuildNumber()).toBe('100');
        expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
      } finally {
        read.mockRestore();
      }
      jest.resetModules();
      await expect(loadStartup().selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
    },
  );

  it('keeps the legacy pointer and history if backfill proof is temporarily unreadable', async () => {
    const fallback = { ...activeBundle, bundleVersion: '3' };
    writeProfile('OneKey-update-state', {
      nativeVersion: '6.7.0',
      updateBundleData: activeBundle,
      fallbackUpdateBundleData: [fallback],
    });
    const { store, selectDesktopOta } = loadStartup();
    const bundle = require('../bundle') as typeof import('../bundle');
    const read = jest
      .spyOn(bundle, 'getMetadata')
      .mockResolvedValueOnce(
        JSON.parse(
          fs.readFileSync(
            path.join(
              mockProfileDir,
              'onekey-bundle',
              '6.7.0-2',
              'metadata.json',
            ),
            'utf8',
          ),
        ) as Record<string, string>,
      )
      .mockRejectedValueOnce(new bundle.BundleVerificationError('busy', 'io'));
    try {
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(read).toHaveBeenCalledWith(
        expect.objectContaining({
          bundleVersion: fallback.bundleVersion,
          requireSignature: true,
        }),
      );
      expect(store.getUpdateBundleData()).toEqual(activeBundle);
      expect(store.getFallbackUpdateBundleData()).toEqual([fallback]);
      expect(store.getNativeBuildNumber()).toBe('');
    } finally {
      read.mockRestore();
    }
  });

  it.each([
    ['valid', activeBundle],
    ['all invalid', undefined],
    ['temporarily unreadable', undefined],
  ] as const)(
    'tries distinct installed signatures in priority order when history is %s',
    async (scenario, expected) => {
      const current = { ...activeBundle, signature: 'stale-signature' };
      const other = { ...activeBundle, bundleVersion: '3' };
      writeProfile('OneKey-update-state', {
        nativeVersion: '6.7.0',
        nativeBuildNumber: '100',
        updateBundleData: current,
        fallbackUpdateBundleData: [other, activeBundle, current],
      });
      const { store, selectDesktopOta } = loadStartup();
      const bundle = require('../bundle') as typeof import('../bundle');
      const readMetadata = bundle.getMetadata;
      const read = jest
        .spyOn(bundle, 'getMetadata')
        .mockImplementation(async (record) => {
          if (
            record.signature === current.signature ||
            (record.bundleVersion === activeBundle.bundleVersion &&
              scenario === 'all invalid')
          )
            throw new OneKeyLocalError('invalid fixture signature');
          if (
            record.bundleVersion === activeBundle.bundleVersion &&
            scenario === 'temporarily unreadable'
          ) {
            throw new bundle.BundleVerificationError('busy', 'io');
          }
          return readMetadata(record);
        });
      const persist = jest.spyOn(
        store.getStoreForKey(EDesktopStoreKeys.FailedOtaBundles),
        'set',
      );
      try {
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: expected ?? other,
        });
        expect(
          read.mock.calls.map(([entry]) => [
            entry.bundleVersion,
            entry.signature,
          ]),
        ).toEqual([
          [current.bundleVersion, current.signature],
          [activeBundle.bundleVersion, activeBundle.signature],
          ...(expected ? [] : [[other.bundleVersion, other.signature]]),
        ]);
        expect(persist).toHaveBeenCalledTimes(
          scenario === 'all invalid' ? 1 : 0,
        );
        expect(store.isFailedOtaBundle(activeBundle)).toBe(
          scenario === 'all invalid',
        );
        expect(store.getUpdateBundleData()).toEqual(
          scenario === 'temporarily unreadable' ? current : (expected ?? other),
        );
      } finally {
        read.mockRestore();
        persist.mockRestore();
      }
    },
  );

  it('does not select a version quarantined while its signature was being read', async () => {
    seedUpdateState();
    const { store, selectDesktopOta } = loadStartup();
    const fallback = { ...activeBundle, bundleVersion: '3' };
    store.setFallbackUpdateBundleData([fallback]);
    const bundle = require('../bundle') as typeof import('../bundle');
    const readMetadata = bundle.getMetadata;
    const read = jest
      .spyOn(bundle, 'getMetadata')
      .mockImplementationOnce(async (record) => {
        const metadata = await readMetadata(record);
        store.recordFailedOtaBundle(
          activeBundle.appVersion,
          activeBundle.bundleVersion,
        );
        return metadata;
      });
    try {
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: fallback,
      });
      expect(store.getUpdateBundleData()).toEqual(fallback);
      expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
    } finally {
      read.mockRestore();
    }
  });

  it('leaves the built-in sentinel to the pending task engine and verifies a signed version zero', async () => {
    seedUpdateState();
    const builtin = {
      ...activeBundle,
      bundleVersion: '0',
      signature: 'dev-no-signature',
    };
    seedPendingTask('6.7.0', activeBundle.bundleVersion, builtin);
    const pendingPath = path.join(
      mockProfileDir,
      'mmkv-onekey-app-setting.json',
    );
    const pendingBefore = fs.readFileSync(pendingPath, 'utf8');
    const { store, selectDesktopOta } = loadStartup();
    const bundle = require('../bundle') as typeof import('../bundle');
    const read = jest.spyOn(bundle, 'getMetadata');
    try {
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(read).not.toHaveBeenCalledWith(
        expect.objectContaining({ bundleVersion: '0' }),
      );
      expect(fs.readFileSync(pendingPath, 'utf8')).toBe(pendingBefore);
      expect(store.revokePendingSwitchForFailedBundle('6.7.0', '0')).toBe(
        false,
      );
      expect(store.isFailedOtaBundle(builtin)).toBe(false);
      seedPendingTask('6.7.0', activeBundle.bundleVersion, {
        ...builtin,
        signature: '',
      });
      await expect(
        store.processPreLaunchPendingTask(verifyPending),
      ).resolves.toBe(false);
      expect(verifyPending).not.toHaveBeenCalled();

      const signedZero = { ...builtin, signature: activeBundle.signature };
      writeOtaFixture('0');
      seedPendingTask('6.7.0', activeBundle.bundleVersion, signedZero);
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: signedZero,
      });
      expect(read).toHaveBeenCalledWith(
        expect.objectContaining({ bundleVersion: '0' }),
      );
    } finally {
      read.mockRestore();
    }
  });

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

  it.each([
    'missing root',
    'missing downgrade root',
    'missing active root',
    'missing metadata',
    'malformed metadata',
    'symlink',
    'busy root',
    'replaced task',
    'nonzero placeholder',
  ])(
    'classifies a prelaunch target with %s without bypassing verification',
    async (condition) => {
      const target = {
        ...activeBundle,
        bundleVersion: condition === 'missing downgrade root' ? '1' : '3',
        signature:
          condition === 'nonzero placeholder'
            ? 'dev-no-signature'
            : activeBundle.signature,
      };
      const root = path.join(
        mockProfileDir,
        'onekey-bundle',
        `6.7.0-${target.bundleVersion}`,
      );
      const pendingPath = path.join(
        mockProfileDir,
        'mmkv-onekey-app-setting.json',
      );
      const readTask = () => fs.readFileSync(pendingPath, 'utf8');
      seedUpdateState();
      seedPendingTask('6.7.0', activeBundle.bundleVersion, target);
      if (condition === 'missing active root') {
        writeProfile('OneKey-update-state', {
          nativeVersion: '6.7.0',
          nativeBuildNumber: '100',
          updateBundleData: target,
          fallbackUpdateBundleData: [activeBundle],
        });
      }
      if (
        ['missing root', 'missing active root', 'symlink'].includes(condition)
      ) {
        fs.rmSync(root, { recursive: true });
      }
      if (condition === 'missing metadata') {
        fs.unlinkSync(path.join(root, 'metadata.json'));
      }
      if (condition === 'malformed metadata') {
        fs.writeFileSync(path.join(root, 'metadata.json'), '{');
      }
      if (condition === 'symlink') {
        fs.symlinkSync(
          path.join(mockProfileDir, 'onekey-bundle', '6.7.0-2'),
          root,
          'junction',
        );
      }
      const before = readTask();
      const { store, selectDesktopOta } = loadStartup();
      const bundle = require('../bundle') as typeof import('../bundle');
      const read = bundle.getMetadata;
      const metadata = jest
        .spyOn(bundle, 'getMetadata')
        .mockImplementation(async (params) => {
          if (params.signature === 'dev-no-signature') {
            throw new OneKeyLocalError('Invalid signature fixture');
          }
          if (
            params.bundleVersion === target.bundleVersion &&
            condition === 'replaced task'
          ) {
            seedPendingTask('6.7.0', activeBundle.bundleVersion, {
              ...target,
              bundleVersion: '4',
            });
          }
          return read(params);
        });
      const lstat = fs.lstatSync;
      const rootStat = jest.spyOn(fs, 'lstatSync').mockImplementation(((
        entry,
        options,
      ) => {
        if (entry === root && condition === 'busy root') {
          throw Object.assign(new Error('busy fixture'), { code: 'EBUSY' });
        }
        return lstat(entry, options);
      }) as typeof fs.lstatSync);
      try {
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: activeBundle,
        });
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
        const failed = [
          'missing active root',
          'missing metadata',
          'malformed metadata',
          'symlink',
          'nonzero placeholder',
        ].includes(condition);
        expect(store.isFailedOtaBundle(target)).toBe(failed);
        if (
          condition === 'missing root' ||
          condition === 'missing downgrade root'
        ) {
          expect(readTask()).toBe(before);
          expect(metadata).not.toHaveBeenCalledWith(
            expect.objectContaining({ bundleVersion: target.bundleVersion }),
          );
        } else if (condition === 'busy root') {
          expect(readTask()).toContain('nextRetryAt');
        } else if (condition === 'replaced task') {
          const profile = JSON.parse(readTask()) as {
            onekey_pending_install_task: string;
          };
          expect(JSON.parse(profile.onekey_pending_install_task)).toMatchObject(
            {
              targetBundleVersion: '4',
              status: 'pending',
            },
          );
        } else {
          expect(readTask()).not.toContain('onekey_pending_install_task');
        }
      } finally {
        metadata.mockRestore();
        rootStat.mockRestore();
      }
    },
  );

  it.each([
    { skipPending: false, withFallback: false, missingDirectory: true },
    { skipPending: false, withFallback: true, missingDirectory: true },
    { skipPending: true, withFallback: false, missingDirectory: true },
    { skipPending: true, withFallback: false, missingDirectory: false },
  ])(
    'classifies a downgrade target in history when the active OTA is unreadable (skipPending: $skipPending, fallback: $withFallback, missing directory: $missingDirectory)',
    async ({ skipPending, withFallback, missingDirectory }) => {
      const active = { ...activeBundle, bundleVersion: '3' };
      const target = activeBundle;
      const fallback = { ...activeBundle, bundleVersion: '1' };
      if (withFallback) writeOtaFixture(fallback.bundleVersion);
      const history = withFallback ? [fallback, target] : [target];
      writeProfile('OneKey-update-state', {
        nativeVersion: active.appVersion,
        nativeBuildNumber: '100',
        updateBundleData: active,
        fallbackUpdateBundleData: history,
      });
      seedPendingTask(active.appVersion, active.bundleVersion, target);
      const targetDir = path.join(mockProfileDir, 'onekey-bundle', '6.7.0-2');
      if (missingDirectory) fs.rmSync(targetDir, { recursive: true });
      else fs.unlinkSync(path.join(targetDir, 'metadata.json'));
      const pendingPath = path.join(
        mockProfileDir,
        'mmkv-onekey-app-setting.json',
      );
      const originalTask = fs.readFileSync(pendingPath, 'utf8');
      const { store, selectDesktopOta } = loadStartup();
      const bundle = require('../bundle') as typeof import('../bundle');
      const read = bundle.getMetadata;
      const busy = new bundle.BundleVerificationError('busy fixture', 'io');
      const metadata = jest
        .spyOn(bundle, 'getMetadata')
        .mockImplementation((params) =>
          params.bundleVersion === active.bundleVersion
            ? Promise.reject(busy)
            : read(params),
        );
      const { dialog } =
        jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
      try {
        const selected = await selectDesktopOta({ skipPending });
        if (withFallback) expect(selected?.bundle).toEqual(fallback);
        else expect(selected).toBeUndefined();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(store.getUpdateBundleData()).toEqual(active);
        expect(store.getFallbackUpdateBundleData()).toEqual(history);
        expect(store.isFailedOtaBundle(target)).toBe(!missingDirectory);
        const persisted = fs.readFileSync(pendingPath, 'utf8');
        if (missingDirectory) {
          expect(persisted).toBe(originalTask);
          expect(dialog.showMessageBox).not.toHaveBeenCalled();
        } else {
          expect(persisted).not.toContain('onekey_pending_install_task');
          expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
        }
      } finally {
        metadata.mockRestore();
      }
    },
  );

  it.each(['pending', 'active', 'history'] as const)(
    'verifies the signed build for %s OTA without poisoning the valid signature',
    async (source) => {
      delete process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
      const valid = { ...activeBundle, signature: 'current-build' };
      const missing = { ...activeBundle, signature: 'missing-build' };
      const wrong = { ...activeBundle, signature: 'different-build' };
      const wrongActive = {
        ...wrong,
        bundleVersion: '3',
        signature: 'different-active-build',
      };
      const { active, history, expectedSignatures } = {
        pending: {
          active: valid,
          history: [valid],
          expectedSignatures: [wrong.signature, valid.signature],
        },
        active: {
          active: missing,
          history: [valid],
          expectedSignatures: [missing.signature, valid.signature],
        },
        history: {
          active: wrongActive,
          history: [valid, missing, wrong],
          expectedSignatures: [
            wrongActive.signature,
            wrong.signature,
            missing.signature,
            valid.signature,
          ],
        },
      }[source];
      const builds: Record<string, string | undefined> = {
        [valid.signature]: '100',
        [wrong.signature]: '101',
        [wrongActive.signature]: '101',
      };
      writeProfile('OneKey-update-state', {
        nativeVersion: valid.appVersion,
        nativeBuildNumber: '100',
        updateBundleData: active,
        fallbackUpdateBundleData: history,
      });
      if (source === 'pending') {
        seedPendingTask(valid.appVersion, valid.bundleVersion, wrong);
      }
      const pgp = require('openpgp') as typeof import('openpgp');
      const verify = jest.spyOn(pgp, 'readCleartextMessage').mockImplementation(
        async ({ cleartextMessage }) =>
          ({
            verify: async () => [{ verified: Promise.resolve(true) }],
            getText: () => {
              const version =
                cleartextMessage === wrongActive.signature ? '3' : '2';
              const metadata = fs.readFileSync(
                path.join(
                  mockProfileDir,
                  'onekey-bundle',
                  `6.7.0-${version}`,
                  'metadata.json',
                ),
              );
              return JSON.stringify({
                fileName: 'metadata.json',
                appType: 'electron',
                appVersion: valid.appVersion,
                bundleVersion: version,
                buildNumber: builds[cleartextMessage],
                sha256: crypto
                  .createHash('sha256')
                  .update(metadata)
                  .digest('hex'),
              });
            },
          }) as unknown as import('openpgp').CleartextMessage,
      );
      try {
        const { store, selectDesktopOta } = loadStartup();
        await expect(selectDesktopOta()).resolves.toMatchObject({
          bundle: valid,
        });
        expect(store.getUpdateBundleData()).toEqual(valid);
        expect(store.isFailedOtaBundle(valid)).toBe(false);
        expect(
          verify.mock.calls.map(([params]) => params.cleartextMessage),
        ).toEqual(expectedSignatures);
      } finally {
        verify.mockRestore();
      }
    },
  );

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

  it.each([false, true])(
    'keeps an unverified alternate pending signature when skipPending is %s',
    async (skipPending) => {
      const pending = { ...activeBundle, signature: 'alternate-signature' };
      const fallback = { ...activeBundle, bundleVersion: '3' };
      seedUpdateState();
      seedPendingTask('6.7.0', activeBundle.bundleVersion, pending);
      const { store, selectDesktopOta } = loadStartup();
      store.setFallbackUpdateBundleData([fallback]);
      const bundle = require('../bundle') as typeof import('../bundle');
      const read = bundle.getMetadata;
      const metadata = jest
        .spyOn(bundle, 'getMetadata')
        .mockImplementation(async (params) => {
          if (params.signature === pending.signature) {
            throw new bundle.BundleVerificationError('busy fixture', 'io');
          }
          if (params.bundleVersion === activeBundle.bundleVersion) {
            throw new OneKeyLocalError('Invalid signature fixture');
          }
          return read(params);
        });
      try {
        for (let i = 0; i < 2; i += 1) {
          await expect(
            selectDesktopOta({ skipPending }),
          ).resolves.toMatchObject({
            bundle: fallback,
          });
          expect(store.getUpdateBundleData()).toEqual(activeBundle);
          expect(store.getFallbackUpdateBundleData()).toEqual([fallback]);
          expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
        }
        expect(
          metadata.mock.calls.filter(
            ([params]) => params.signature === pending.signature,
          ),
        ).toHaveLength(skipPending ? 0 : 1);
        expect(
          fs.readFileSync(
            path.join(mockProfileDir, 'mmkv-onekey-app-setting.json'),
            'utf8',
          ),
        ).toContain(skipPending ? 'alternate-signature' : 'nextRetryAt');
      } finally {
        metadata.mockRestore();
      }
    },
  );

  it.each(['EBUSY', 'EPERM'])(
    'allows a healthy document to retry a signed asset after %s',
    async (code) => {
      seedUpdateState();
      const dir = writeOtaFixture(activeBundle.bundleVersion, undefined, {
        'lazy.js': 'console.log("lazy fixture");',
      });
      const { store, selectDesktopOta } = loadStartup();
      const selected = await selectDesktopOta();
      expect(selected?.bundle).toEqual(activeBundle);
      const startup = require('./otaStartup') as IOtaStartupModule;
      const bundle = require('../bundle') as typeof import('../bundle');
      const { dialog } =
        jest.requireMock<ReturnType<typeof mockCreateElectron>>('electron');
      const asset = {
        bundleDirPath: dir,
        metadata: selected?.metadata ?? {},
        driveLetter: '',
        url: 'lazy.js',
        allowIndexFallback: false,
      };
      const open = fs.openSync;
      const unavailable = jest
        .spyOn(fs, 'openSync')
        .mockImplementation((target, ...args) => {
          if (target === path.join(dir, asset.url)) {
            throw Object.assign(new Error('asset busy'), { code });
          }
          return open(target, ...args);
        });
      const retireWindow = jest.fn();
      const request = (bootSucceeded: boolean) => {
        try {
          return bundle.readVerifiedBundleFile(asset).buffer;
        } catch (error) {
          if (startup.shouldRecoverOtaAssetFailure(error, bootSucceeded))
            retireWindow();
          return undefined;
        }
      };
      try {
        expect(request(true)).toBeUndefined();
        expect(retireWindow).not.toHaveBeenCalled();
        expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
        expect(request(false)).toBeUndefined();
        expect(retireWindow).toHaveBeenCalledTimes(1);
      } finally {
        unavailable.mockRestore();
      }
      expect(request(true)?.toString()).toBe('console.log("lazy fixture");');
      fs.writeFileSync(path.join(dir, asset.url), 'invalid content');
      expect(request(true)).toBeUndefined();
      expect(retireWindow).toHaveBeenCalledTimes(2);
      fs.rmSync(path.join(dir, asset.url));
      expect(request(true)).toBeUndefined();
      expect(retireWindow).toHaveBeenCalledTimes(3);
    },
  );

  it('selects a runtime fallback in memory and warns once for signed asset failures', async () => {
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
    expect(store.getUpdateBundleData()).toEqual(activeBundle);
    expect(store.getFallbackUpdateBundleData()).toEqual([fallback]);
    for (const kind of ['hash-mismatch', 'structure']) {
      if (kind === 'structure') fs.rmSync(path.join(dir, 'main.js'));
      try {
        bundle.readVerifiedBundleFile(asset);
        throw new OneKeyLocalError('Unexpected verified asset');
      } catch (error) {
        expect(error).toMatchObject({ kind });
        startup.handleOtaVerificationFailure(activeBundle, error, recovery);
      }
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
    await expect(selectDesktopOta({ recovery })).resolves.toMatchObject({
      bundle: fallback,
    });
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

  it('opens recovery at the third built-in cold failure with a quarantined pointer locked in place', async () => {
    seedUpdateState();
    const dir = path.join(mockProfileDir, 'onekey-bundle', '6.7.0-2');
    fs.rmSync(path.join(dir, 'build', 'main.js'));
    for (let launch = 1; launch <= 3; launch += 1) {
      jest.resetModules();
      const { store, selectDesktopOta } = loadStartup();
      const locked = jest
        .spyOn(
          store.getStoreForKey(EDesktopStoreKeys.UpdateBundleData),
          'store',
          'set',
        )
        .mockImplementation(() => {
          throw new OneKeyLocalError('locked update-state');
        });
      try {
        if (launch === 1)
          await expect(selectDesktopOta()).resolves.toBeUndefined();
        expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
        const result = await runProductionBootThresholds(store);
        expect(result.bootFailCount).toBe(launch);
        expect(result.createRecoveryWindow).toHaveBeenCalledTimes(
          launch === 3 ? 1 : 0,
        );
      } finally {
        locked.mockRestore();
      }
    }
  });

  it.each([
    ['invalid pointer', {}, '100'],
    ['incompatible build', activeBundle, '99'],
  ])(
    'counts built-in attempts with a locked %s',
    async (_scenario, updateBundleData, nativeBuildNumber) => {
      writeProfile('OneKey-update-state', {
        nativeVersion: mockAppVersion,
        nativeBuildNumber,
        updateBundleData,
      });
      for (const count of [1, 2, 3]) {
        jest.resetModules();
        const { store } = loadStartup();
        const locked = jest
          .spyOn(
            store.getStoreForKey(EDesktopStoreKeys.UpdateBundleData),
            'store',
            'set',
          )
          .mockImplementation(() => {
            throw new OneKeyLocalError('locked update-state');
          });
        try {
          const boot = await runProductionBootThresholds(store);
          expect(boot.ota).toBeUndefined();
          expect(store.getBootAttempt()).toMatchObject({
            bundleVersion: null,
            count,
          });
          expect(boot.createRecoveryWindow).toHaveBeenCalledTimes(
            count === 3 ? 1 : 0,
          );
          expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
        } finally {
          locked.mockRestore();
        }
      }
    },
  );

  it('starts a fresh streak when replacing a failed window with history and preserves it for same-launch retries', async () => {
    seedUpdateState();
    const fallback = { ...activeBundle, bundleVersion: '4' };
    writeOtaFixture(fallback.bundleVersion);
    const { store } = loadStartup();
    const startup = require('./otaStartup') as IOtaStartupModule;
    store.setFallbackUpdateBundleData([fallback]);
    store.recordBootAttempt(activeBundle.bundleVersion, 2);
    const recovery = startup.createOtaRecoveryState();
    recovery.temporarilySkipped.add(activeBundle.bundleVersion);
    const options = { recovery, sameLaunch: true, skipPending: true };
    for (let replacement = 0; replacement < 2; replacement += 1) {
      const boot = await runProductionBootThresholds(store, options);
      expect(boot.ota?.bundle).toEqual(fallback);
      expect(boot.bootFailCount).toBe(1);
    }
    expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
    expect(store.isFailedOtaBundle(fallback)).toBe(false);

    store.resetConsecutiveBootFailCount();
    expect(store.getBootAttempt()).toMatchObject({
      bundleVersion: fallback.bundleVersion,
      count: 0,
    });
    expect(
      (await runProductionBootThresholds(store, { recovery })).bootFailCount,
    ).toBe(1);
    resetBootFailCountOnGracefulQuit({ store, mainRendererBootFailed: false });
    expect(store.getBootAttempt()?.count).toBe(0);
  });

  it.each([false, true])(
    'attributes repeated startup failures while active is temporarily unreadable (use history: %s)',
    async (useHistory) => {
      seedUpdateState();
      const fallback = { ...activeBundle, bundleVersion: '4' };
      seedPendingTask('6.7.0', '1');
      const pendingPath = path.join(
        mockProfileDir,
        'mmkv-onekey-app-setting.json',
      );
      const pendingBefore = fs.readFileSync(pendingPath, 'utf8');
      if (useHistory) {
        writeOtaFixture(fallback.bundleVersion);
        loadStartup().store.setFallbackUpdateBundleData([fallback]);
      }
      for (const launch of [1, 2, 3]) {
        jest.resetModules();
        const { store } = loadStartup();
        const bundle = require('../bundle') as typeof import('../bundle');
        const getMetadata = bundle.getMetadata;
        const metadata = jest
          .spyOn(bundle, 'getMetadata')
          .mockImplementation(async (params) => {
            if (params.bundleVersion === activeBundle.bundleVersion) {
              throw new bundle.BundleVerificationError(
                'temporarily unavailable',
                'io',
              );
            }
            return getMetadata(params);
          });
        const locked = jest
          .spyOn(
            store.getStoreForKey(EDesktopStoreKeys.UpdateBundleData),
            'store',
            'set',
          )
          .mockImplementation(() => {
            throw new OneKeyLocalError('locked update-state');
          });
        try {
          const result = await runProductionBootThresholds(store);
          const expected = useHistory && launch < 3 ? fallback : undefined;
          expect(result.ota?.bundle).toEqual(expected);
          expect(result.bootFailCount).toBe(
            useHistory && launch === 3 ? 1 : launch,
          );
          expect(store.getBootAttempt()?.bundleVersion).toBe(
            expected?.bundleVersion ?? null,
          );
          expect(result.createRecoveryWindow).toHaveBeenCalledTimes(
            !useHistory && launch === 3 ? 1 : 0,
          );
          expect(store.getUpdateBundleData()).toEqual(activeBundle);
          expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
          expect(store.isFailedOtaBundle(fallback)).toBe(
            useHistory && launch === 3,
          );
          const before = JSON.parse(pendingBefore) as Record<string, unknown>;
          const after = JSON.parse(
            fs.readFileSync(pendingPath, 'utf8'),
          ) as Record<string, unknown>;
          expect(after.onekey_pending_install_task).toBe(
            before.onekey_pending_install_task,
          );
        } finally {
          metadata.mockRestore();
          locked.mockRestore();
        }
      }
    },
  );

  it.each([
    ['legacy counter', undefined],
    [
      'malformed record',
      {
        appVersion: '6.7.0',
        buildNumber: '100',
        bundleVersion: '2',
        count: '2',
      },
    ],
    [
      'different native version',
      { appVersion: '6.6.1', buildNumber: '100', bundleVersion: '2', count: 2 },
    ],
    [
      'different native build',
      { appVersion: '6.7.0', buildNumber: '99', bundleVersion: '2', count: 2 },
    ],
    [
      'different source',
      {
        appVersion: '6.7.0',
        buildNumber: '100',
        bundleVersion: null,
        count: 2,
      },
    ],
  ])('starts a new streak with a %s', async (_scenario, bootAttempt) => {
    seedUpdateState();
    if (bootAttempt === undefined) seedPendingTask();
    writeProfile('OneKey-runtime-state', {
      bootAttempt,
      bootFailAppVersion: '6.7.0',
      consecutiveBootFailCount: 2,
    });
    const { store } = loadStartup();
    const result = await runProductionBootThresholds(store);
    expect(result.ota?.bundle).toEqual(activeBundle);
    expect(result.bootFailCount).toBe(1);
    expect(store.getBootAttempt()).toEqual({
      appVersion: '6.7.0',
      buildNumber: '100',
      bundleVersion: activeBundle.bundleVersion,
      count: 1,
    });
    expect(store.isFailedOtaBundle(activeBundle)).toBe(false);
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

  it.each(['pending switch', 'history promotion'])(
    'cleans an unreferenced overflow directory after %s',
    async (operation) => {
      const [old, middle, recent, target] = ['4', '5', '3', '6'].map(
        (bundleVersion) => ({ ...activeBundle, bundleVersion }),
      );
      const evicted = path.dirname(writeOtaFixture(old.bundleVersion));
      writeOtaFixture(middle.bundleVersion);
      writeOtaFixture(target.bundleVersion);
      const { store, selectDesktopOta } = loadStartup();
      seedUpdateState();
      if (operation === 'pending switch') {
        store.setFallbackUpdateBundleData([old, middle, recent]);
        seedPendingTask('6.7.0', activeBundle.bundleVersion, target);
      } else {
        // A broken pointer on an older profile leaves four retained records.
        writeProfile('OneKey-update-state', {
          nativeVersion: '6.7.0',
          nativeBuildNumber: '100',
          updateBundleData: { ...activeBundle, bundleVersion: 'missing' },
          fallbackUpdateBundleData: [
            old,
            middle,
            { ...old, bundleVersion: '7' },
            target,
            recent,
          ],
        });
      }
      expect(fs.existsSync(evicted)).toBe(true);
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: operation === 'pending switch' ? target : recent,
      });
      expect(fs.existsSync(evicted)).toBe(false);
      expect(store.getFallbackUpdateBundleData()).toHaveLength(3);
    },
  );

  it.each(['history', 'built-in'] as const)(
    'reclaims consecutive quarantines after selecting %s, and retries protected directories',
    async (fallback) => {
      seedUpdateState();
      const { store, selectDesktopOta } = loadStartup();
      const firstDir = path.dirname(
        writeOtaFixture(activeBundle.bundleVersion),
      );
      const second = { ...activeBundle, bundleVersion: '4' };
      const secondDir = path.dirname(writeOtaFixture(second.bundleVersion));
      const good = { ...activeBundle, bundleVersion: '3' };
      const goodDir = path.dirname(writeOtaFixture(good.bundleVersion));
      store.setFallbackUpdateBundleData(
        fallback === 'history' ? [good, second] : [second],
      );
      store.recordFailedOtaBundle(
        activeBundle.appVersion,
        activeBundle.bundleVersion,
      );
      store.recordFailedOtaBundle(second.appVersion, second.bundleVersion);
      seedPendingTask(
        activeBundle.appVersion,
        activeBundle.bundleVersion,
        second,
      );
      const previous = globalThis.$desktopMainAppFunctions;
      globalThis.$desktopMainAppFunctions = {
        ...previous,
        getBundleIndexHtmlPath: () =>
          path.join(firstDir, 'build', 'index.html'),
      };
      try {
        const selected = await selectDesktopOta({ skipPending: true });
        expect(selected?.bundle).toEqual(
          fallback === 'history' ? good : undefined,
        );
        expect(store.getUpdateBundleData()).toEqual(selected?.bundle);
        expect(fs.existsSync(firstDir)).toBe(true);
        expect(fs.existsSync(secondDir)).toBe(true);
        expect(
          store.revokePendingSwitchForFailedBundle(
            second.appVersion,
            second.bundleVersion,
          ),
        ).toBe(true);
        globalThis.$desktopMainAppFunctions = previous;

        const rm = fs.rmSync;
        const remove = jest
          .spyOn(fs, 'rmSync')
          .mockImplementation((name, options) => {
            if (name === firstDir)
              throw new OneKeyLocalError('locked directory');
            rm(name, options);
          });
        try {
          await selectDesktopOta();
          expect(fs.existsSync(firstDir)).toBe(true);
          expect(fs.existsSync(secondDir)).toBe(false);
        } finally {
          remove.mockRestore();
        }
        await selectDesktopOta();
        expect(fs.existsSync(firstDir)).toBe(false);
        expect(fs.existsSync(goodDir)).toBe(true);
        expect(store.isFailedOtaBundle(activeBundle)).toBe(true);
        expect(store.isFailedOtaBundle(second)).toBe(true);
      } finally {
        globalThis.$desktopMainAppFunctions = previous;
      }
    },
  );

  it.each([
    'duplicate',
    'directory alias',
    'running',
    'pending',
    'missing',
    'symlink',
    'write failure',
    'remove failure',
  ])('handles eviction cleanup with %s', (condition) => {
    const [old, middle, recent, target] = ['4', '5', '3', '6'].map(
      (bundleVersion) => ({ ...activeBundle, bundleVersion }),
    );
    const oldIndex = path.join(
      writeOtaFixture(old.bundleVersion),
      'index.html',
    );
    const evicted = path.dirname(path.dirname(oldIndex));
    const outside = path.join(mockProfileDir, 'outside');
    fs.mkdirSync(outside);
    const sentinel = path.join(outside, 'sentinel');
    fs.writeFileSync(sentinel, 'untouched');
    if (condition === 'symlink' || condition === 'missing') {
      fs.rmSync(evicted, { recursive: true });
      if (condition === 'symlink') fs.symlinkSync(outside, evicted, 'junction');
    }
    const { store } = loadStartup();
    seedUpdateState();
    store.setFallbackUpdateBundleData([
      old,
      middle,
      condition === 'duplicate' ? { ...old, signature: 'alternate' } : recent,
    ]);
    if (condition === 'pending') {
      seedPendingTask('6.7.0', activeBundle.bundleVersion, old);
    }
    const realpath = fs.realpathSync.native;
    const recentDir = path.dirname(writeOtaFixture(recent.bundleVersion));
    const alias =
      condition === 'directory alias'
        ? jest
            .spyOn(fs.realpathSync, 'native')
            .mockImplementation((name, options) =>
              realpath(name === recentDir ? evicted : name, options),
            )
        : undefined;
    const previous = globalThis.$desktopMainAppFunctions;
    if (condition === 'running') {
      globalThis.$desktopMainAppFunctions = {
        ...previous,
        getBundleIndexHtmlPath: () => oldIndex,
      };
    }
    const updateStore = store.getStoreForKey(
      EDesktopStoreKeys.UpdateBundleData,
    );
    const locked =
      condition === 'write failure'
        ? jest.spyOn(updateStore, 'store', 'set').mockImplementation(() => {
            throw new OneKeyLocalError('locked update-state');
          })
        : undefined;
    const rm = fs.rmSync;
    const remove = jest
      .spyOn(fs, 'rmSync')
      .mockImplementation((name, options) => {
        if (name === evicted && condition === 'remove failure')
          throw new OneKeyLocalError('locked directory');
        rm(name, options);
      });
    const { warn } = jest.requireMock<{ warn: jest.Mock }>('electron-log/main');
    try {
      if (condition === 'write failure') {
        expect(() => store.activateOtaBundle(target)).toThrow(
          'locked update-state',
        );
        expect(store.getUpdateBundleData()).toEqual(activeBundle);
      } else {
        expect(store.activateOtaBundle(target)).toEqual([old]);
        expect(store.getUpdateBundleData()).toEqual(target);
      }
      if (condition === 'remove failure') {
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('could not remove evicted bundle'),
          expect.any(Error),
        );
        expect(remove).toHaveBeenCalledWith(evicted, {
          recursive: true,
          force: true,
        });
      } else {
        expect(remove).not.toHaveBeenCalled();
      }
      expect(fs.existsSync(evicted)).toBe(condition !== 'missing');
      expect(fs.readFileSync(sentinel, 'utf8')).toBe('untouched');
    } finally {
      alias?.mockRestore();
      locked?.mockRestore();
      remove.mockRestore();
      globalThis.$desktopMainAppFunctions = previous;
    }
  });

  it('retries deferred overflow after restarting and preserves it across a shell change', async () => {
    seedUpdateState();
    const { store } = loadStartup();
    const [old, middle, recent, target] = ['4', '5', '3', '6'].map(
      (bundleVersion) => ({ ...activeBundle, bundleVersion }),
    );
    const dir = path.dirname(writeOtaFixture(old.bundleVersion));
    store.setFallbackUpdateBundleData([old, middle, recent]);
    seedPendingTask(activeBundle.appVersion, activeBundle.bundleVersion, old);
    expect(store.activateOtaBundle(target)).toEqual([old]);
    expect(fs.existsSync(dir)).toBe(true);
    expect(
      store.revokePendingSwitchForFailedBundle(
        old.appVersion,
        old.bundleVersion,
      ),
    ).toBe(true);

    process.env.BUILD_NUMBER = '101';
    jest.resetModules();
    await loadStartup().selectDesktopOta();
    expect(fs.existsSync(dir)).toBe(true);
    process.env.BUILD_NUMBER = '100';
    jest.resetModules();
    await loadStartup().selectDesktopOta();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('defers reclamation when a running-directory reference cannot be read', async () => {
    seedUpdateState();
    const { store, selectDesktopOta } = loadStartup();
    const old = { ...activeBundle, bundleVersion: '4' };
    const oldDir = path.dirname(writeOtaFixture(old.bundleVersion));
    store.recordFailedOtaBundle(old.appVersion, old.bundleVersion);

    const previous = globalThis.$desktopMainAppFunctions;
    globalThis.$desktopMainAppFunctions = {
      ...previous,
      getBundleIndexHtmlPath: () => {
        throw new OneKeyLocalError('running directory is unavailable');
      },
    };
    try {
      await expect(selectDesktopOta()).resolves.toMatchObject({
        bundle: activeBundle,
      });
      expect(fs.existsSync(oldDir)).toBe(true);
    } finally {
      globalThis.$desktopMainAppFunctions = previous;
    }
    await selectDesktopOta();
    expect(fs.existsSync(oldDir)).toBe(false);
    expect(store.isFailedOtaBundle(old)).toBe(true);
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
