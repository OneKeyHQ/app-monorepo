/** @jest-environment jsdom */

import { WALLET_SHELL_PRELOAD_ARGUMENT, ipcMessageKeys } from './config';

const mockOn = jest.fn<void, unknown[]>();
const mockInstallShellSelectAll = jest.fn(() => jest.fn());
const mockPaintLockFirstFrame = jest.fn<boolean, []>();
const mockPaintStartFrame = jest.fn<void, []>();

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: jest.fn() },
  ipcRenderer: {
    on: (...args: unknown[]) => mockOn(...args),
    sendSync: jest.fn(() => ({ platform: 'darwin' })),
  },
}));
jest.mock('./libs/shellSelectAll', () => ({
  installShellSelectAll: () => mockInstallShellSelectAll(),
}));

jest.mock('./libs/lockFirstFrame', () => ({
  paintLockFirstFrame: () => mockPaintLockFirstFrame(),
}));
jest.mock('./libs/startFrame', () => ({
  paintStartFrame: () => mockPaintStartFrame(),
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

it.each([
  ['wallet shell', true, false, null, true],
  ['non-wallet window', false, false, null, true],
  ['tray', true, true, null, true],
  ['popup with inherited wallet arguments', true, false, {}, true],
  ['child frame', true, false, null, false],
] as const)(
  "scopes Select All and the lock's first frame to the wallet shell in %s",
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
    expect(mockPaintLockFirstFrame).toHaveBeenCalledTimes(
      expectedInstallations,
    );
    // The lock has no door here, so it is the app's own frame.
    expect(mockPaintStartFrame).toHaveBeenCalledTimes(expectedInstallations);
    expect(
      mockOn.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.EDIT_SELECT_ALL,
      ),
    ).toHaveLength(expectedInstallations);
  },
);

it('paints the lock’s door alone where there is a passcode', async () => {
  mockPaintLockFirstFrame.mockReturnValue(true);
  mockPaintStartFrame.mockClear();
  Object.defineProperty(process, 'isMainFrame', {
    configurable: true,
    value: true,
  });
  jest.replaceProperty(process, 'argv', [WALLET_SHELL_PRELOAD_ARGUMENT]);
  const opener = Object.getOwnPropertyDescriptor(globalThis, 'opener');
  Object.defineProperty(globalThis, 'opener', {
    configurable: true,
    value: null,
  });
  try {
    await jest.isolateModulesAsync(async () => {
      await import('./preload');
    });
  } finally {
    if (opener) Object.defineProperty(globalThis, 'opener', opener);
    else Reflect.deleteProperty(globalThis, 'opener');
  }
  expect(mockPaintLockFirstFrame).toHaveBeenCalled();
  expect(mockPaintStartFrame).not.toHaveBeenCalled();
});
