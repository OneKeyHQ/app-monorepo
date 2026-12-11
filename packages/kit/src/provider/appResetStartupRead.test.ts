import 'fake-indexeddb/auto';

import type { IAppResetMarker } from '@onekeyhq/kit-bg/src/services/appResetState';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

type IStartupRead = typeof import('./appResetStartupRead');
type IAppResetState =
  typeof import('@onekeyhq/kit-bg/src/services/appResetState');

const marker: IAppResetMarker = {
  operationId: 'reset-operation',
  preserveBackupRecovery: false,
};

const mockLogError = jest.fn();
const originalIndexedDB = globalThis.indexedDB as IDBFactory | undefined;

function setIndexedDB(factory: IDBFactory | undefined) {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = factory;
}

function mockLogger() {
  jest.doMock('@onekeyhq/shared/src/logger/logger', () => ({
    defaultLogger: { app: { error: { log: mockLogError } } },
  }));
}

afterEach(() => {
  jest.restoreAllMocks();
  mockLogError.mockReset();
  setIndexedDB(originalIndexedDB);
  jest.dontMock('@onekeyhq/kit-bg/src/apis/appResetStartupMarker');
  jest.dontMock('@onekeyhq/shared/src/logger/logger');
  jest.dontMock('@onekeyhq/shared/src/platformEnv');
});

describe('startup read of the reset control store', () => {
  // The real reset state and the read under test share one module registry,
  // so the marker is written and cleared by the same code the background uses.
  function loadWithRealStore(): {
    resetState: IAppResetState;
    startupRead: IStartupRead;
  } {
    setIndexedDB(new IDBFactory());
    let resetState: IAppResetState | undefined;
    let startupRead: IStartupRead | undefined;
    jest.isolateModules(() => {
      mockLogger();
      resetState =
        require('@onekeyhq/kit-bg/src/services/appResetState') as IAppResetState;
      startupRead = require('./appResetStartupRead') as IStartupRead;
    });
    if (!resetState || !startupRead) {
      throw new OneKeyLocalError('reset modules did not load');
    }
    return { resetState, startupRead };
  }

  it('reports clear when no reset was ever started', async () => {
    const { startupRead } = loadWithRealStore();

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
  });

  it('reports check from the moment a reset writes its marker', async () => {
    const { resetState, startupRead } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('sees a marker another page wrote after this page loaded the module', async () => {
    const { resetState, startupRead } = loadWithRealStore();
    // Let anything started at module load finish with the store still empty.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();

    await resetState.writeAppResetMarker(marker, true);

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('keeps reporting check while a desktop reset waits for its cleanup after the restart', async () => {
    const { resetState, startupRead } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);
    await resetState.writeAppResetMarker({
      ...marker,
      desktopIndexedDBCleanup: true,
    });

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('reports clear again once the reset finished or was cancelled', async () => {
    const { resetState, startupRead } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);
    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');

    await resetState.writeAppResetMarker();

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
  });

  it('reports check and logs only the kind of failure when the control store cannot be opened', async () => {
    const { startupRead } = loadWithRealStore();
    jest.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
      throw new OneKeyLocalError('IndexedDB is not available');
    });

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(mockLogError.mock.calls).toEqual([
      [
        '[AppResetStartupGate] control store read failed: name=OneKeyLocalError code=-99999',
      ],
    ]);
  });

  it('reports clear without IndexedDB, as the background read does', async () => {
    const { resetState, startupRead } = loadWithRealStore();
    setIndexedDB(undefined);

    await expect(resetState.readAppResetMarker()).resolves.toBeUndefined();
    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
    expect(mockLogError).not.toHaveBeenCalled();
  });
});

function loadWithMarkerRead(
  readAppResetStartupMarker: jest.Mock,
  platform: { isNative: boolean },
): IStartupRead {
  let loaded: IStartupRead | undefined;
  jest.isolateModules(() => {
    mockLogger();
    jest.doMock('@onekeyhq/shared/src/platformEnv', () => ({
      __esModule: true,
      default: platform,
    }));
    jest.doMock('@onekeyhq/kit-bg/src/apis/appResetStartupMarker', () => ({
      readAppResetStartupMarker,
    }));
    loaded = require('./appResetStartupRead') as IStartupRead;
  });
  if (!loaded) throw new OneKeyLocalError('appResetStartupRead did not load');
  return loaded;
}

// Only the microtasks of the current task: no timer or I/O turn.
async function flushMicrotasks() {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
}

describe('startup read on web, desktop and the extension', () => {
  const platform = { isNative: false };

  it('does not read before the gate asks and never has an early answer', async () => {
    const read = jest.fn(async () => undefined);
    const startupRead = loadWithMarkerRead(read, platform);
    await flushMicrotasks();

    expect(read).not.toHaveBeenCalled();
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
  });

  it('reads the store again for every mount', async () => {
    const read = jest
      .fn<Promise<IAppResetMarker | undefined>, []>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(marker);
    const startupRead = loadWithMarkerRead(read, platform);

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reports check when the read rejects, without logging the message', async () => {
    const startupRead = loadWithMarkerRead(
      jest.fn(async () => {
        throw new OneKeyLocalError('value {"operationId":"reset-operation"}');
      }),
      platform,
    );

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLogError.mock.calls)).not.toContain(
      'reset-operation',
    );
  });

  it('reports check when the read throws before returning a promise', async () => {
    const startupRead = loadWithMarkerRead(
      jest.fn(() => {
        throw new OneKeyLocalError('storage is not ready');
      }),
      platform,
    );

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('logs a failure that is not an error object', async () => {
    const startupRead = loadWithMarkerRead(
      // eslint-disable-next-line prefer-promise-reject-errors
      jest.fn(() => Promise.reject(null)),
      platform,
    );

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(mockLogError.mock.calls).toEqual([
      [
        '[AppResetStartupGate] control store read failed: name=unknown code=none',
      ],
    ]);
  });
});

describe('startup read on native', () => {
  const platform = { isNative: true };

  it('starts reading when the module loads and has no answer until the read settles', async () => {
    const read = Promise.withResolvers<IAppResetMarker | undefined>();
    const readMarker = jest.fn(() => read.promise);
    const startupRead = loadWithMarkerRead(readMarker, platform);

    expect(readMarker).toHaveBeenCalledTimes(1);
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();

    read.resolve(undefined);
    await flushMicrotasks();

    expect(startupRead.peekAppResetStartupRead()).toBe('clear');
    expect(readMarker).toHaveBeenCalledTimes(1);
  });

  it('answers within the same task, because MMKV reads synchronously', async () => {
    const startupRead = loadWithMarkerRead(
      jest.fn(async () => undefined),
      platform,
    );

    await flushMicrotasks();

    expect(startupRead.peekAppResetStartupRead()).toBe('clear');
  });

  it('answers check within the same task for a marker and for a failed read', async () => {
    const withMarker = loadWithMarkerRead(
      jest.fn(async () => marker),
      platform,
    );
    const failing = loadWithMarkerRead(
      jest.fn(() => {
        throw new OneKeyLocalError('storage is not ready');
      }),
      platform,
    );

    await flushMicrotasks();

    expect(withMarker.peekAppResetStartupRead()).toBe('check');
    expect(failing.peekAppResetStartupRead()).toBe('check');
  });

  it('gives the module-load read to the first mount only and reads again for a later one', async () => {
    const readMarker = jest
      .fn<Promise<IAppResetMarker | undefined>, []>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(marker);
    const startupRead = loadWithMarkerRead(readMarker, platform);

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
    expect(readMarker).toHaveBeenCalledTimes(1);
    // The startup answer is spent: a later mount must not see it.
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(readMarker).toHaveBeenCalledTimes(2);
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
  });

  it('does not keep the startup answer when it settles after it was taken', async () => {
    const read = Promise.withResolvers<IAppResetMarker | undefined>();
    const startupRead = loadWithMarkerRead(
      jest.fn(() => read.promise),
      platform,
    );

    const taken = startupRead.takeAppResetStartupRead();
    read.resolve(undefined);

    await expect(taken).resolves.toBe('clear');
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
  });
});
