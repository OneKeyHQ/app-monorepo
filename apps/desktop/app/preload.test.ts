/** @jest-environment jsdom */

import { WALLET_SHELL_PRELOAD_ARGUMENT, ipcMessageKeys } from './config';

const mockOn = jest.fn<void, unknown[]>();
const mockInstallShellSelectAll = jest.fn(() => jest.fn());
const mockExposeInMainWorld = jest.fn<void, [string, unknown]>();

jest.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, value: unknown) =>
      mockExposeInMainWorld(key, value),
  },
  ipcRenderer: {
    on: (...args: unknown[]) => mockOn(...args),
    sendSync: jest.fn(() => ({ platform: 'darwin' })),
  },
}));
jest.mock('./libs/shellSelectAll', () => ({
  installShellSelectAll: () => mockInstallShellSelectAll(),
}));

const originalMainFrame = Object.getOwnPropertyDescriptor(
  process,
  'isMainFrame',
);

afterEach(() => {
  jest.restoreAllMocks();
  if (originalMainFrame) {
    Object.defineProperty(process, 'isMainFrame', originalMainFrame);
  } else {
    Reflect.deleteProperty(process, 'isMainFrame');
  }
});

it('advertises wallet bucket v22 support to the renderer', async () => {
  jest.clearAllMocks();
  await jest.isolateModulesAsync(async () => {
    await import('./preload');
  });
  expect(mockExposeInMainWorld).toHaveBeenCalledWith(
    'desktopApi',
    expect.objectContaining({
      supportsWalletBucketVersion22: true,
      maxWalletBucketVersion: 22,
    }),
  );
});

it.each([
  ['wallet shell', true, false, null, true],
  ['non-wallet window', false, false, null, true],
  ['tray', true, true, null, true],
  ['popup with inherited wallet arguments', true, false, {}, true],
  ['child frame', true, false, null, false],
] as const)(
  'scopes Select All preload to the wallet shell in %s',
  async (name, hasWalletArgument, isTray, opener, isMainFrame) => {
    jest.clearAllMocks();
    jest.replaceProperty(
      process,
      'argv',
      hasWalletArgument ? [WALLET_SHELL_PRELOAD_ARGUMENT] : [],
    );
    Object.defineProperty(process, 'isMainFrame', {
      configurable: true,
      value: isMainFrame,
    });
    const originalOpener = Object.getOwnPropertyDescriptor(
      globalThis,
      'opener',
    );
    Object.defineProperty(globalThis, 'opener', {
      configurable: true,
      value: opener,
    });
    globalThis.history.replaceState(null, '', isTray ? '/?render=tray' : '/');
    try {
      await jest.isolateModulesAsync(async () => {
        await import('./preload');
      });
    } finally {
      globalThis.history.replaceState(null, '', '/');
      if (originalOpener) {
        Object.defineProperty(globalThis, 'opener', originalOpener);
      } else {
        Reflect.deleteProperty(globalThis, 'opener');
      }
    }

    const expectedInstallations = name === 'wallet shell' ? 1 : 0;
    expect(mockInstallShellSelectAll).toHaveBeenCalledTimes(
      expectedInstallations,
    );
    expect(
      mockOn.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.EDIT_SELECT_ALL,
      ),
    ).toHaveLength(expectedInstallations);
  },
);
