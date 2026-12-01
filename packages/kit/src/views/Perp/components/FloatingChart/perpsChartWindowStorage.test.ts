import { installPerpsChartWindowStorage } from './perpsChartWindowStorage';

/*
yarn jest packages/kit/src/views/Perp/components/FloatingChart/perpsChartWindowStorage.test.ts
*/

type IBridge = (request: {
  method: string;
  id: string;
  key?: string;
  value?: unknown;
}) => unknown;

const host = globalThis as { $mmkvSync?: unknown; localStorage?: Storage };

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('installPerpsChartWindowStorage', () => {
  const originalBridge = host.$mmkvSync;
  const originalStorage = host.localStorage;
  let storage: Storage;
  let bridge: IBridge;

  beforeEach(() => {
    storage = createMemoryStorage();
    delete host.$mmkvSync;
    Object.defineProperty(host, 'localStorage', {
      configurable: true,
      value: storage,
    });
    installPerpsChartWindowStorage();
    bridge = host.$mmkvSync as IBridge;
  });

  afterAll(() => {
    host.$mmkvSync = originalBridge;
    Object.defineProperty(host, 'localStorage', {
      configurable: true,
      value: originalStorage,
    });
  });

  it('remembers values by store and key, typed as they were written', () => {
    bridge({ method: 'set', id: 'settings', key: 'interval', value: '5' });
    bridge({ method: 'set', id: 'settings', key: 'count', value: 3 });
    bridge({ method: 'set', id: 'settings', key: 'flag', value: false });

    expect(
      bridge({ method: 'getString', id: 'settings', key: 'interval' }),
    ).toBe('5');
    expect(bridge({ method: 'getNumber', id: 'settings', key: 'count' })).toBe(
      3,
    );
    expect(bridge({ method: 'getBoolean', id: 'settings', key: 'flag' })).toBe(
      false,
    );
    // A read of another type, another store or an unknown key finds nothing.
    expect(
      bridge({ method: 'getNumber', id: 'settings', key: 'interval' }),
    ).toBeUndefined();
    expect(
      bridge({ method: 'getString', id: 'other', key: 'interval' }),
    ).toBeUndefined();
    expect(
      bridge({ method: 'getString', id: 'settings', key: 'missing' }),
    ).toBeUndefined();
  });

  it('lists, removes and clears only its own entries of a store', () => {
    storage.setItem('app-owned', 'kept');
    bridge({ method: 'set', id: 'settings', key: 'a', value: '1' });
    bridge({ method: 'set', id: 'settings', key: 'b', value: '2' });
    bridge({ method: 'set', id: 'other', key: 'c', value: '3' });

    expect(bridge({ method: 'getAllKeys', id: 'settings' })).toEqual([
      'a',
      'b',
    ]);
    bridge({ method: 'remove', id: 'settings', key: 'a' });
    expect(bridge({ method: 'getAllKeys', id: 'settings' })).toEqual(['b']);

    bridge({ method: 'clearAll', id: 'settings' });
    expect(bridge({ method: 'getAllKeys', id: 'settings' })).toEqual([]);
    expect(bridge({ method: 'getString', id: 'other', key: 'c' })).toBe('3');
    expect(storage.getItem('app-owned')).toBe('kept');
  });

  it('reads nothing instead of throwing when the storage fails', () => {
    bridge({ method: 'set', id: 'settings', key: 'broken', value: '1' });
    storage.setItem('onekey-perps-chart-window:settings:broken', '{');
    expect(
      bridge({ method: 'getString', id: 'settings', key: 'broken' }),
    ).toBeUndefined();
  });

  it('leaves a bridge the window was given in place', () => {
    const given = jest.fn();
    host.$mmkvSync = given;
    installPerpsChartWindowStorage();
    expect(host.$mmkvSync).toBe(given);
  });
});
