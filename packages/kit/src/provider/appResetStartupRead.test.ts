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

const originalIndexedDB = globalThis.indexedDB as IDBFactory | undefined;

function setIndexedDB(factory: IDBFactory | undefined) {
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = factory;
}

afterEach(() => {
  jest.restoreAllMocks();
  setIndexedDB(originalIndexedDB);
  jest.dontMock('@onekeyhq/kit-bg/src/services/appResetState');
});

// The module starts its read when it is evaluated, so every case loads a
// fresh copy after the store is in the state the case needs.
function loadStartupRead(): IStartupRead {
  let loaded: IStartupRead | undefined;
  jest.isolateModules(() => {
    loaded = require('./appResetStartupRead') as IStartupRead;
  });
  if (!loaded) throw new OneKeyLocalError('appResetStartupRead did not load');
  return loaded;
}

function loadWithMarkerRead(readAppResetMarker: jest.Mock): IStartupRead {
  let loaded: IStartupRead | undefined;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/kit-bg/src/services/appResetState', () => ({
      readAppResetMarker,
    }));
    loaded = require('./appResetStartupRead') as IStartupRead;
  });
  if (!loaded) throw new OneKeyLocalError('appResetStartupRead did not load');
  return loaded;
}

describe('startup read of the reset control store', () => {
  // These cases share one module registry with the real reset state, so the
  // marker is written and cleared by the same code the background uses.
  function loadWithRealStore(): {
    resetState: IAppResetState;
    load: () => IStartupRead;
  } {
    setIndexedDB(new IDBFactory());
    let resetState: IAppResetState | undefined;
    jest.isolateModules(() => {
      resetState =
        require('@onekeyhq/kit-bg/src/services/appResetState') as IAppResetState;
    });
    if (!resetState) throw new OneKeyLocalError('appResetState did not load');
    return { resetState, load: loadStartupRead };
  }

  it('reports clear when no reset was ever started', async () => {
    const { load } = loadWithRealStore();

    await expect(load().takeAppResetStartupRead()).resolves.toBe('clear');
  });

  it('reports check from the moment a reset writes its marker', async () => {
    const { resetState, load } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);

    await expect(load().takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('keeps reporting check while a desktop reset waits for its cleanup after the restart', async () => {
    const { resetState, load } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);
    await resetState.writeAppResetMarker({
      ...marker,
      desktopIndexedDBCleanup: true,
    });

    await expect(load().takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('reports clear again once the reset finished or was cancelled', async () => {
    const { resetState, load } = loadWithRealStore();
    await resetState.writeAppResetMarker(marker, true);
    await resetState.writeAppResetMarker();

    await expect(load().takeAppResetStartupRead()).resolves.toBe('clear');
  });

  it('reports check when the control store cannot be opened', async () => {
    const { load } = loadWithRealStore();
    jest.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
      throw new OneKeyLocalError('IndexedDB is not available');
    });

    await expect(load().takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('reports clear without IndexedDB, as the background read does', async () => {
    const { resetState, load } = loadWithRealStore();
    setIndexedDB(undefined);

    await expect(resetState.readAppResetMarker()).resolves.toBeUndefined();
    await expect(load().takeAppResetStartupRead()).resolves.toBe('clear');
  });
});

describe('startup read hand-out', () => {
  it('starts reading when the module loads and has no answer until the read settles', async () => {
    const read = Promise.withResolvers<IAppResetMarker | undefined>();
    const readAppResetMarker = jest.fn(() => read.promise);
    const startupRead = loadWithMarkerRead(readAppResetMarker);

    expect(readAppResetMarker).toHaveBeenCalledTimes(1);
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();

    read.resolve(undefined);
    await read.promise;
    await Promise.resolve();

    expect(startupRead.peekAppResetStartupRead()).toBe('clear');
    expect(readAppResetMarker).toHaveBeenCalledTimes(1);
  });

  it('answers within the same task when the store reads synchronously, as MMKV does', async () => {
    const startupRead = loadWithMarkerRead(jest.fn(async () => undefined));

    // No timer or I/O turn: only the microtasks of the current task.
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();

    expect(startupRead.peekAppResetStartupRead()).toBe('clear');
  });

  it('reports check for a marker', async () => {
    const startupRead = loadWithMarkerRead(jest.fn(async () => marker));

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('reports check when the read rejects', async () => {
    const startupRead = loadWithMarkerRead(
      jest.fn(async () => {
        throw new OneKeyLocalError('read failed');
      }),
    );

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('reports check when the read throws before returning a promise', async () => {
    const startupRead = loadWithMarkerRead(
      jest.fn(() => {
        throw new OneKeyLocalError('storage is not ready');
      }),
    );

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
  });

  it('gives the module-load read to the first mount only and reads again for a later one', async () => {
    const readAppResetMarker = jest
      .fn<Promise<IAppResetMarker | undefined>, []>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(marker);
    const startupRead = loadWithMarkerRead(readAppResetMarker);

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('clear');
    expect(readAppResetMarker).toHaveBeenCalledTimes(1);
    // The startup answer is spent: a later mount must not see it.
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();

    await expect(startupRead.takeAppResetStartupRead()).resolves.toBe('check');
    expect(readAppResetMarker).toHaveBeenCalledTimes(2);
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
  });

  it('does not keep the startup answer when it settles after it was taken', async () => {
    const read = Promise.withResolvers<IAppResetMarker | undefined>();
    const startupRead = loadWithMarkerRead(jest.fn(() => read.promise));

    const taken = startupRead.takeAppResetStartupRead();
    read.resolve(undefined);

    await expect(taken).resolves.toBe('clear');
    expect(startupRead.peekAppResetStartupRead()).toBeUndefined();
  });
});
