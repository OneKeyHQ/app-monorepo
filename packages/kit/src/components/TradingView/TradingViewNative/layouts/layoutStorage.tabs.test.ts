// Each test tab loads the drawing storage in a module registry of its own, as
// each web tab runs the chart in a runtime of its own. They share storage and
// the Web Locks of their origin.

type IChartLocalStorage = typeof import('../chartLocalStorage');
type ILayoutStorage = typeof import('./layoutStorage');
type ITab = IChartLocalStorage & ILayoutStorage;

function mockSharedStorage() {
  const holder = globalThis as unknown as {
    mockLayoutTabsStorage?: Map<string, string>;
  };
  holder.mockLayoutTabsStorage ??= new Map();
  return holder.mockLayoutTabsStorage;
}

// Keys whose writes storage turns down, as a full disk does; removals still
// go through.
function mockFullFor() {
  const holder = globalThis as unknown as {
    mockLayoutTabsFullFor?: Set<string>;
  };
  holder.mockLayoutTabsFullFor ??= new Set();
  return holder.mockLayoutTabsFullFor;
}

// Keys whose removals storage turns down; writes still go through.
function mockStuckFor() {
  const holder = globalThis as unknown as {
    mockLayoutTabsStuckFor?: Set<string>;
  };
  holder.mockLayoutTabsStuckFor ??= new Set();
  return holder.mockLayoutTabsStuckFor;
}

// Keys storage stops reading, with the reads it still answers first.
function mockReadsLeftFor() {
  const holder = globalThis as unknown as {
    mockLayoutTabsReadsLeftFor?: Map<string, number>;
  };
  holder.mockLayoutTabsReadsLeftFor ??= new Map();
  return holder.mockLayoutTabsReadsLeftFor;
}

// Keys whose next write storage takes but finishes only once it is let go.
function mockHeldFor() {
  const holder = globalThis as unknown as {
    mockLayoutTabsHeldFor?: Map<
      string,
      { taken: () => void; letGo: Promise<void> }
    >;
  };
  holder.mockLayoutTabsHeldFor ??= new Map();
  return holder.mockLayoutTabsHeldFor;
}

function holdNextWrite(key: string) {
  let letGo: () => void = () => undefined;
  const taken = new Promise<void>((resolve) => {
    mockHeldFor().set(key, {
      taken: resolve,
      letGo: new Promise((done) => {
        letGo = done;
      }),
    });
  });
  return { taken, letGo };
}

// What the tabs logged.
function mockLogged() {
  const holder = globalThis as unknown as { mockLayoutTabsLogged?: string[] };
  holder.mockLayoutTabsLogged ??= [];
  return holder.mockLayoutTabsLogged;
}

// A storage request settles in a later task, as an IndexedDB one does, so
// requests of two tabs made at once overlap.
function mockStorageRequest<T>(run: () => T) {
  return new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(run());
      } catch (error) {
        reject(error);
      }
    }, 0);
  });
}

async function waitRequests(requests: number) {
  for (let i = 0; i < requests; i += 1) {
    await mockStorageRequest(() => undefined);
  }
}

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) =>
      mockStorageRequest(() => {
        const left = mockReadsLeftFor().get(key);
        if (left === 0) {
          throw new DOMException(`Cannot read ${key}.`, 'UnknownError');
        }
        if (left) mockReadsLeftFor().set(key, left - 1);
        return mockSharedStorage().get(key) ?? null;
      }),
    setItem: async (key: string, value: string) => {
      const held = mockHeldFor().get(key);
      if (held) {
        mockHeldFor().delete(key);
        held.taken();
        await held.letGo;
      }
      return mockStorageRequest(() => {
        if (mockFullFor().has(key)) {
          throw new DOMException(`No room for ${key}.`, 'QuotaExceededError');
        }
        mockSharedStorage().set(key, value);
      });
    },
    removeItem: (key: string) =>
      mockStorageRequest(() => {
        if (mockStuckFor().has(key)) {
          throw new DOMException(`${key} is in use.`, 'InvalidStateError');
        }
        mockSharedStorage().delete(key);
      }),
    getAllKeys: () => mockStorageRequest(() => [...mockSharedStorage().keys()]),
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (line: string) => mockLogged().push(line) } },
  },
}));

// A tab showing layout `l1` of Perps with autosave off.
function openTab(): ITab {
  let tab: ITab | undefined;
  jest.isolateModules(() => {
    tab = {
      ...jest.requireActual<IChartLocalStorage>('../chartLocalStorage'),
      ...jest.requireActual<ILayoutStorage>('./layoutStorage'),
    };
  });
  if (!tab) throw new TypeError('No tab');
  tab.setTradingViewNativeLayoutPolicy('perps', {
    activeLayoutId: 'l1',
    autoSave: false,
  });
  return tab;
}

// Web Locks shared by the tabs of an origin: one request per name at a time.
function createFakeLocks() {
  const queues = new Map<string, Promise<unknown>>();
  return {
    request: <T>(name: string, task: () => Promise<T>) => {
      const run = (queues.get(name) ?? Promise.resolve()).then(task);
      queues.set(
        name,
        run.then(
          () => undefined,
          () => undefined,
        ),
      );
      return run;
    },
  };
}

function installNavigator(value: object) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value,
  });
}

const BTC_KEY = 'trading-view-web-drawings:v1:layout:perps:l1:hyperliquid:BTC';
const ETH_KEY = 'trading-view-web-drawings:v1:layout:perps:l1:hyperliquid:ETH';
const BACKUP_KEY = 'trading-view-native-layout-drawings:v1:perps:l1';

const navigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

// Loading the modules the first time can take a busy machine longer than a
// test may.
beforeAll(() => {
  openTab();
}, 60_000);

beforeEach(() => {
  mockSharedStorage().clear();
  mockFullFor().clear();
  mockStuckFor().clear();
  mockReadsLeftFor().clear();
  mockHeldFor().clear();
  mockLogged().length = 0;
  installNavigator({ locks: createFakeLocks() });
});

afterAll(() => {
  if (navigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'navigator');
  }
});

describe('layout drawing changes across tabs', () => {
  it('puts back the drawings two tabs edited at once', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const first = openTab();
    const second = openTab();

    await Promise.all([
      first.writeChartLocalStorage(BTC_KEY, '["BTC line"]'),
      second.writeChartLocalStorage(ETH_KEY, '["ETH line"]'),
    ]);
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
    expect(mockSharedStorage().get(ETH_KEY)).toBe('["ETH line"]');

    await first.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    await expect(
      second.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
  });

  it('keeps the drawings one tab saved while another tab edits', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const first = openTab();
    const second = openTab();
    await first.writeChartLocalStorage(BTC_KEY, '["BTC line"]');

    // The first tab saves the layout once the second one, editing another
    // token, has read what the layout keeps.
    const edit = second.writeChartLocalStorage(ETH_KEY, '["ETH line"]');
    await mockStorageRequest(() => undefined);
    await Promise.all([
      edit,
      first.clearTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ]);
    await expect(
      first.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);

    // Dropping changes later leaves both lines as saved.
    await second.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
    expect(mockSharedStorage().get(ETH_KEY)).toBe('["ETH line"]');
  });

  it('keeps the edit another tab makes while one drops the changes', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const first = openTab();
    const second = openTab();
    await first.writeChartLocalStorage(BTC_KEY, '["BTC line"]');

    await Promise.all([
      second.writeChartLocalStorage(ETH_KEY, '["ETH line"]'),
      first.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ]);
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    // The dropped entry does not come back with the second tab's.
    mockSharedStorage().set(BTC_KEY, '["saved since"]');
    await second.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved since"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
  });

  // An edit and a drop of the same drawings. Storage holds one side's write
  // while the other side starts, so each case below is one order of the two:
  // an edit made before the drop goes with the rest, a later one is a change
  // of its own over the drawings as put back.

  it('drops an edit another tab is still storing', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const first = openTab();
    const second = openTab();

    // The backup has the edit's entry already, storage not yet its drawings.
    const write = holdNextWrite(BTC_KEY);
    const edit = second.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    await write.taken;
    expect(mockSharedStorage().has(BACKUP_KEY)).toBe(true);

    const drop = first.discardTradingViewNativeLayoutDrawingChanges(
      'perps',
      'l1',
    );
    // Time enough for the whole drop, unless it waits for the edit.
    await waitRequests(10);
    write.letGo();
    await Promise.all([edit, drop]);
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    await expect(
      first.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
  });

  it.each([
    { step: 'puts the drawings back', held: BTC_KEY },
    { step: 'takes them out of the backup', held: BACKUP_KEY },
  ])('keeps an edit another tab makes while a drop $step', async ({ held }) => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const first = openTab();
    const second = openTab();
    await first.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    // With another token in it, the backup is written back, not removed.
    await first.writeChartLocalStorage(ETH_KEY, '["ETH line"]');

    const write = holdNextWrite(held);
    const drop = first.discardTradingViewNativeLayoutDrawingChanges(
      'perps',
      'l1',
    );
    await write.taken;
    const edit = second.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]');
    await waitRequests(10);
    write.letGo();
    await Promise.all([drop, edit]);
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line 2"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    await expect(
      first.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(true);

    await first.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
  });

  it.each([{ editor: 'another tab' }, { editor: 'the same tab' }])(
    'keeps an edit $editor makes after a drop',
    async ({ editor }) => {
      mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
      const tab = openTab();
      const editing = editor === 'the same tab' ? tab : openTab();
      await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');

      await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
      await editing.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line 2"]');
      await expect(
        tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
      ).resolves.toBe(true);

      await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    },
  );

  // An edit and a drop on one tab share the drawings' queue and the backup's
  // lock: neither may hold the one while it waits for the other.
  it('drops edits the same tab still has queued', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();

    const write = holdNextWrite(BTC_KEY);
    const edits = [
      tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]'),
      tab.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]'),
    ];
    await write.taken;
    const drop = tab.discardTradingViewNativeLayoutDrawingChanges(
      'perps',
      'l1',
    );
    await waitRequests(10);
    write.letGo();
    await Promise.all([...edits, drop]);
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
  });

  it.each([{ locks: 'with' }, { locks: 'without' }])(
    'keeps edits the same tab makes halfway through a drop, $locks Web Locks',
    async ({ locks }) => {
      if (locks === 'without') installNavigator({});
      mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
      const tab = openTab();
      await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
      await tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]');

      // Storage is putting one token's drawings back, the other's turn is next.
      const write = holdNextWrite(BTC_KEY);
      const drop = tab.discardTradingViewNativeLayoutDrawingChanges(
        'perps',
        'l1',
      );
      await write.taken;
      const edits = [
        tab.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]'),
        tab.writeChartLocalStorage(ETH_KEY, '["ETH line 2"]'),
      ];
      await waitRequests(10);
      write.letGo();
      await Promise.all([drop, ...edits]);
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line 2"]');
      expect(mockSharedStorage().get(ETH_KEY)).toBe('["ETH line 2"]');
      await expect(
        tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
      ).resolves.toBe(true);

      // They are changes of their own, over the drawings as put back.
      await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
      expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    },
  );

  it('keeps what it could not put back for another try', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    await tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]');

    mockFullFor().add(BTC_KEY);
    await expect(
      tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(true);
    // An edit turned down the same way is reported and holds nothing up.
    await expect(
      tab.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]'),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });
    // The backup is fine, so neither is logged as a failure of it.
    expect(mockLogged()).toEqual([]);

    // Once there is room again, the same drop puts everything back.
    mockFullFor().clear();
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
  });

  it('puts the drawings back even when the backup cannot be updated', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    await tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]');

    // Taking one token out of the backup writes the rest of it back.
    mockFullFor().add(BACKUP_KEY);
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    // Once per token, with neither the key nor the drawings.
    const logged =
      'Chart layout discard_backup_cleanup failed: {"code":22,"name":"QuotaExceededError","operation":"rewrite"}';
    expect(mockLogged()).toEqual([logged, logged]);

    // What stayed in the backup goes with the next drop.
    mockFullFor().clear();
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
    expect(mockLogged()).toHaveLength(2);
  });

  it('puts the drawings back even when the backup cannot be removed', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');

    // Taking the last token out of the backup removes it.
    mockStuckFor().add(BACKUP_KEY);
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(true);
    expect(mockLogged()).toEqual([
      'Chart layout discard_backup_cleanup failed: {"code":11,"name":"InvalidStateError","operation":"remove"}',
    ]);

    // The backup goes with the next drop.
    mockStuckFor().clear();
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
    expect(mockLogged()).toHaveLength(1);
  });

  // A drop reads the backup to see which tokens to put back, and again for
  // each of them under the lock.
  it.each([
    { read: 'first', readsLeft: 0 },
    { read: 'second', readsLeft: 1 },
  ])(
    'fails and keeps the backup when the $read read of a drop fails',
    async ({ readsLeft }) => {
      mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
      const tab = openTab();
      await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
      const backup = mockSharedStorage().get(BACKUP_KEY);

      mockReadsLeftFor().set(BACKUP_KEY, readsLeft);
      const drop = () =>
        tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
      await expect(drop()).rejects.toMatchObject({ name: 'UnknownError' });
      await expect(drop()).rejects.toMatchObject({ name: 'UnknownError' });
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
      expect(mockSharedStorage().get(BACKUP_KEY)).toBe(backup);
      expect(mockLogged()).toEqual([
        'Chart layout discard_backup_read failed: {"code":0,"name":"UnknownError"}',
      ]);

      // Once storage reads again, the same drop puts the drawings back.
      mockReadsLeftFor().clear();
      await drop();
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
      await expect(
        tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
      ).resolves.toBe(false);
    },
  );

  it('keeps the other tokens in a backup an edit cannot read', async () => {
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    const backup = mockSharedStorage().get(BACKUP_KEY);

    mockReadsLeftFor().set(BACKUP_KEY, 0);
    await tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]');
    await tab.writeChartLocalStorage(ETH_KEY, '["ETH line 2"]');
    expect(mockSharedStorage().get(ETH_KEY)).toBe('["ETH line 2"]');
    expect(mockSharedStorage().get(BACKUP_KEY)).toBe(backup);
    expect(mockLogged()).toEqual([
      'Chart layout edit_backup_read failed: {"code":0,"name":"UnknownError"}',
    ]);

    mockReadsLeftFor().clear();
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
  });

  it('finds no changes in a backup it cannot read', async () => {
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');

    mockReadsLeftFor().set(BACKUP_KEY, 0);
    const check = () =>
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    await expect(check()).resolves.toBe(false);
    await expect(check()).resolves.toBe(false);
    expect(mockLogged()).toEqual([
      'Chart layout check_backup_read failed: {"code":0,"name":"UnknownError"}',
    ]);

    mockReadsLeftFor().clear();
    await expect(check()).resolves.toBe(true);
  });

  // A drop that failed here would fail every time.
  it('takes a backup with broken content for an empty one', async () => {
    const tab = openTab();
    await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
    mockSharedStorage().set(BACKUP_KEY, '{"broken');

    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
    expect(mockLogged()).toEqual([
      'Chart layout backup_parse failed: {"name":"SyntaxError"}',
    ]);
  });

  // Storage that stays broken fails every edit again.
  it.each([
    {
      failure: 'the lock is refused',
      logged:
        'Chart layout edit_backup_lock failed: {"code":18,"name":"SecurityError"}',
      fail: () =>
        installNavigator({
          locks: {
            request: async (name: string) => {
              throw new DOMException(`No access to ${name}.`, 'SecurityError');
            },
          },
        }),
    },
    {
      failure: 'its backup cannot be written',
      logged:
        'Chart layout edit_backup_write failed: {"code":22,"name":"QuotaExceededError"}',
      fail: () => mockFullFor().add(BACKUP_KEY),
    },
  ])(
    'stores an edit all the same when $failure, and logs that once',
    async ({ fail, logged }) => {
      mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
      const tab = openTab();
      fail();

      await tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line"]');
      await tab.writeChartLocalStorage(BTC_KEY, '["BTC line 2"]');
      await tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]');
      expect(mockSharedStorage().get(BTC_KEY)).toBe('["BTC line 2"]');
      expect(mockSharedStorage().get(ETH_KEY)).toBe('["ETH line"]');
      expect(mockSharedStorage().has(BACKUP_KEY)).toBe(false);
      // The whole line: no layout, key, drawing or text of the error.
      expect(mockLogged()).toEqual([logged]);
    },
  );

  it('works as before where Web Locks are missing', async () => {
    installNavigator({});
    mockSharedStorage().set(BTC_KEY, '["saved BTC"]');
    const tab = openTab();

    await Promise.all([
      tab.writeChartLocalStorage(BTC_KEY, '["BTC line"]'),
      tab.writeChartLocalStorage(ETH_KEY, '["ETH line"]'),
    ]);
    await expect(
      tab.hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(true);
    await tab.discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockSharedStorage().get(BTC_KEY)).toBe('["saved BTC"]');
    expect(mockSharedStorage().has(ETH_KEY)).toBe(false);
  });
});
