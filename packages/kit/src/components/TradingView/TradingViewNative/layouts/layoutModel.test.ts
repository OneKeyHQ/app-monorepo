import {
  TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  createTradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';

import {
  TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH,
  addTradingViewNativeLayout,
  canDeleteTradingViewNativeLayout,
  deleteTradingViewNativeLayout,
  filterTradingViewNativeLayouts,
  getActiveTradingViewNativeLayout,
  getRecentTradingViewNativeLayouts,
  getTradingViewNativeLayoutCopyName,
  getTradingViewNativeLayoutList,
  getTradingViewNativeLayoutName,
  getTradingViewNativeLayoutStoredName,
  getTradingViewNativeLayoutsChanges,
  isTradingViewNativeLayoutNameTaken,
  migrateTradingViewNativeLayoutLegacyDefaultNames,
  normalizeTradingViewNativeLayoutName,
  normalizeTradingViewNativeLayouts,
  openTradingViewNativeLayout,
  sortTradingViewNativeLayouts,
  updateTradingViewNativeLayout,
} from './layoutModel';

const DEFAULT_NAME = 'Default';

function layout(
  id: string,
  patch: Partial<ITradingViewNativeLayoutSummary> = {},
): ITradingViewNativeLayoutSummary {
  return { id, name: id, createdAt: 1, updatedAt: 1, ...patch };
}

function state(
  layouts: ITradingViewNativeLayoutSummary[],
  patch: Partial<ITradingViewNativeLayouts> = {},
): ITradingViewNativeLayouts {
  return { ...createTradingViewNativeLayouts(), layouts, ...patch };
}

const getName = (item: ITradingViewNativeLayoutSummary) =>
  getTradingViewNativeLayoutName(item, DEFAULT_NAME);

describe('normalizeTradingViewNativeLayouts', () => {
  it('falls back to the default layout for missing or malformed lists', () => {
    for (const value of [undefined, null, 'x', [], { layouts: 'x' }]) {
      expect(normalizeTradingViewNativeLayouts(value)).toEqual(
        createTradingViewNativeLayouts(),
      );
    }
  });

  it('keeps valid summaries once and drops the rest', () => {
    expect(
      normalizeTradingViewNativeLayouts({
        activeLayoutId: 'a',
        autoSave: false,
        revision: 3,
        layouts: [
          {
            id: 'a',
            name: '  Swing   trade ',
            createdAt: 5,
            updatedAt: 6,
            openedAt: 7,
            symbols: ['BTC', '', 1, 'ETH'],
            interval: '1H',
          },
          { id: 'a', name: 'duplicate' },
          { name: 'no id' },
          { id: 'b', name: '', createdAt: -1, updatedAt: Number.NaN },
        ],
      }),
    ).toEqual({
      activeLayoutId: 'a',
      autoSave: false,
      revision: 3,
      layouts: [
        {
          id: 'a',
          name: 'Swing trade',
          createdAt: 5,
          updatedAt: 6,
          openedAt: 7,
          symbols: ['BTC', 'ETH'],
          interval: '1H',
        },
        { id: 'b', createdAt: 0, updatedAt: 0 },
      ],
    });
  });
});

describe('getTradingViewNativeLayoutList', () => {
  it('lists the default layout before it has a summary', () => {
    expect(getTradingViewNativeLayoutList(state([]))).toEqual([
      { id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, createdAt: 0, updatedAt: 0 },
    ]);
  });

  it('leaves out a deleted default layout once another one is open', () => {
    const list = [layout('a')];
    expect(
      getTradingViewNativeLayoutList(state(list, { activeLayoutId: 'a' })),
    ).toBe(list);
  });

  it('falls back to the first layout when the open one is gone', () => {
    expect(
      getActiveTradingViewNativeLayout(
        state([layout('a'), layout('b')], { activeLayoutId: 'missing' }),
      ).id,
    ).toBe('a');
  });
});

describe('layout list edits', () => {
  it('writes the default layout out before adding another one', () => {
    const next = addTradingViewNativeLayout(state([]), layout('a'));
    expect(next.layouts.map((item) => item.id)).toEqual([
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      'a',
    ]);
  });

  it('updates the default layout without a summary of its own', () => {
    const next = updateTradingViewNativeLayout(
      state([]),
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      { updatedAt: 9, symbols: ['BTC'] },
    );
    expect(next.layouts).toEqual([
      {
        id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        createdAt: 0,
        updatedAt: 9,
        symbols: ['BTC'],
      },
    ]);
  });

  it('opens a layout, records when and moves the revision on', () => {
    const next = openTradingViewNativeLayout(
      state([layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID), layout('a')]),
      'a',
      42,
    );
    expect(next.activeLayoutId).toBe('a');
    expect(next.revision).toBe(1);
    expect(next.layouts[1].openedAt).toBe(42);
    expect(openTradingViewNativeLayout(next, 'missing', 50)).toBe(next);
  });

  it('never deletes the open layout or the last one', () => {
    const open = state([
      layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
      layout('a'),
    ]);
    expect(
      canDeleteTradingViewNativeLayout(
        open,
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toBe(false);
    expect(canDeleteTradingViewNativeLayout(open, 'a')).toBe(true);
    expect(deleteTradingViewNativeLayout(open, 'a').layouts).toEqual([
      layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
    ]);
    expect(canDeleteTradingViewNativeLayout(state([]), 'missing')).toBe(false);
    const single = state([layout('a')], { activeLayoutId: 'a' });
    expect(deleteTradingViewNativeLayout(single, 'a')).toBe(single);
  });
});

describe('layout names', () => {
  it('trims, collapses spaces and caps the length', () => {
    expect(normalizeTradingViewNativeLayoutName('  a   b ')).toBe('a b');
    expect(normalizeTradingViewNativeLayoutName('x'.repeat(100)).length).toBe(
      TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH,
    );
  });

  it('compares names without case, the default layout by its shown name', () => {
    const list = state([layout('a', { name: 'Swing' })]);
    expect(
      isTradingViewNativeLayoutNameTaken({
        defaultName: DEFAULT_NAME,
        name: ' swing ',
        state: list,
      }),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutNameTaken({
        defaultName: DEFAULT_NAME,
        name: 'default',
        state: list,
      }),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutNameTaken({
        defaultName: DEFAULT_NAME,
        exceptId: 'a',
        name: 'Swing',
        state: list,
      }),
    ).toBe(false);
  });

  it('names a copy with the first free number', () => {
    const list = state([
      layout('a', { name: 'Swing' }),
      layout('b', { name: 'Swing (2)' }),
    ]);
    expect(
      getTradingViewNativeLayoutCopyName({
        defaultName: DEFAULT_NAME,
        name: 'Swing',
        state: list,
      }),
    ).toBe('Swing (3)');
    expect(
      getTradingViewNativeLayoutCopyName({
        defaultName: DEFAULT_NAME,
        name: 'Swing (2)',
        state: list,
      }),
    ).toBe('Swing (3)');
    const long = getTradingViewNativeLayoutCopyName({
      defaultName: DEFAULT_NAME,
      name: 'x'.repeat(TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH),
      state: list,
    });
    expect(long).toHaveLength(TRADING_VIEW_NATIVE_LAYOUT_NAME_MAX_LENGTH);
    expect(long.endsWith(' (2)')).toBe(true);
  });

  it('stores no name for the default layout renamed to its default name', () => {
    const stored = (id: string, name: string, defaultName = DEFAULT_NAME) =>
      getTradingViewNativeLayoutStoredName({ defaultName, id, name });
    expect(
      stored(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, ' Default '),
    ).toBeUndefined();
    expect(
      stored(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, '默认', '默认'),
    ).toBeUndefined();
    // Typed names stay as typed: another case, another language's word, and
    // the bare word for another layout.
    expect(stored(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, 'default')).toBe(
      'default',
    );
    expect(
      stored(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, 'Default', '默认'),
    ).toBe('Default');
    expect(stored(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, ' Main  chart ')).toBe(
      'Main chart',
    );
    expect(stored('a', 'Default')).toBe('Default');
  });

  it('stores the default name with a copy number without the word', () => {
    const stored = (name: string, defaultName = DEFAULT_NAME) =>
      getTradingViewNativeLayoutStoredName({ defaultName, id: 'a', name });
    expect(stored(' Default  (2) ')).toBe('{default} (2)');
    expect(stored('默认 (12)', '默认')).toBe('{default} (12)');
    expect(stored('По умолчанию (3)', 'По умолчанию')).toBe('{default} (3)');
    expect(
      getTradingViewNativeLayoutStoredName({
        defaultName: DEFAULT_NAME,
        id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        name: 'Default (2)',
      }),
    ).toBe('{default} (2)');
    // Names the user changed, and another language's default name.
    for (const name of [
      'Default (2) b',
      'Default 2',
      'Default (a)',
      'Default(2)',
      'default (2)',
      'My Default (2)',
      'Swing (2)',
      '默认 (2)',
    ]) {
      expect(stored(name)).toBe(name);
    }
  });

  it('shows a default name with a copy number in the app language', () => {
    const copy = layout('a', { name: '{default} (2)' });
    expect(getTradingViewNativeLayoutName(copy, 'Default')).toBe('Default (2)');
    expect(getTradingViewNativeLayoutName(copy, '默认')).toBe('默认 (2)');
    expect(
      getTradingViewNativeLayoutName(
        layout('b', { name: 'Default (2)' }),
        '默认',
      ),
    ).toBe('Default (2)');
    expect(
      getTradingViewNativeLayoutName(layout('c', { name: undefined }), '默认'),
    ).toBe('默认');

    // Taken names and the next copy's number go by the shown names.
    const list = state([
      layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, { name: undefined }),
      copy,
    ]);
    for (const defaultName of ['Default', '默认']) {
      expect(
        isTradingViewNativeLayoutNameTaken({
          defaultName,
          name: `${defaultName} (2)`,
          state: list,
        }),
      ).toBe(true);
      expect(
        getTradingViewNativeLayoutCopyName({
          defaultName,
          name: getTradingViewNativeLayoutName(copy, defaultName),
          state: list,
        }),
      ).toBe(`${defaultName} (3)`);
    }
    expect(
      isTradingViewNativeLayoutNameTaken({
        defaultName: '默认',
        name: 'Default (2)',
        state: list,
      }),
    ).toBe(false);
    // The stored form typed as it is would be shown as the same name.
    for (const [name, taken] of [
      ['{default} (2)', true],
      ['{default} (3)', false],
    ] as const) {
      expect(
        isTradingViewNativeLayoutNameTaken({
          defaultName: 'Default',
          name,
          state: list,
        }),
      ).toBe(taken);
    }
  });

  it('migrates default names an older build stored as shown', () => {
    const list = state([
      layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, { name: 'Default' }),
      layout('a', { name: 'Default (2)' }),
      layout('b', { name: '默认 (3)' }),
      layout('c', { name: 'По умолчанию (4)' }),
      layout('d', { name: 'Swing' }),
    ]);
    const migrated = migrateTradingViewNativeLayoutLegacyDefaultNames(list);
    expect(migrated.layouts.map(({ name }) => name)).toEqual([
      undefined,
      '{default} (2)',
      '{default} (3)',
      '{default} (4)',
      'Swing',
    ]);
    expect(
      migrated.layouts.map((item) =>
        getTradingViewNativeLayoutName(item, '默认'),
      ),
    ).toEqual(['默认', '默认 (2)', '默认 (3)', '默认 (4)', 'Swing']);
    // Stored as a change of each name alone.
    expect(getTradingViewNativeLayoutsChanges(list, migrated)).toEqual({
      layouts: ['default', 'a', 'b', 'c'].map((id) => ({
        layout: expect.objectContaining({ id }),
        fields: ['name'],
      })),
    });
    // Nothing is left to migrate.
    expect(migrateTradingViewNativeLayoutLegacyDefaultNames(migrated)).toBe(
      migrated,
    );
  });

  it('numbers copies apart that two languages numbered alike', () => {
    const migrated = migrateTradingViewNativeLayoutLegacyDefaultNames(
      state([
        layout('a', { name: '{default} (3)' }),
        layout('b', { name: 'Default (2)' }),
        layout('c', { name: '默认 (2)' }),
        layout('d', { name: '預設 (2)' }),
      ]),
    );
    expect(migrated.layouts.map(getName)).toEqual([
      'Default (3)',
      'Default (2)',
      'Default (4)',
      'Default (5)',
    ]);
  });

  it('keeps every other name while migrating legacy default names', () => {
    const lists = [
      // No name stored, or a typed one.
      state([
        layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, { name: undefined }),
      ]),
      state([layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, { name: 'Main' })]),
      // Another layout has the bare word only by typing it.
      state([layout('a', { name: 'Default' }), layout('b', { name: '默认' })]),
      // Not a default name with a copy number.
      state([
        layout('a', { name: 'Swing (2)' }),
        layout('b', { name: 'Default (2) (3)' }),
        layout('c', { name: 'Default 2' }),
        layout('d', { name: 'default (2)' }),
        layout('e', { name: 'My Default (2)' }),
        layout('f', { name: '{default} (2)' }),
      ]),
      state([]),
    ];
    for (const list of lists) {
      expect(migrateTradingViewNativeLayoutLegacyDefaultNames(list)).toBe(list);
    }
  });
});

describe('recent, sorted and filtered layouts', () => {
  const list = state(
    [
      layout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, {
        name: undefined,
        updatedAt: 3,
      }),
      layout('b', { name: 'beta', updatedAt: 1, openedAt: 10 }),
      layout('c', { name: 'Alpha', updatedAt: 2, symbols: ['ETH'] }),
      layout('d', { name: 'alpha 10', updatedAt: 2, openedAt: 20 }),
    ],
    { activeLayoutId: 'c' },
  );

  it('lists the layouts opened last first, without the open one', () => {
    expect(
      getRecentTradingViewNativeLayouts(list).map((item) => item.id),
    ).toEqual(['d', 'b', TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID]);
    expect(getRecentTradingViewNativeLayouts(list, 1)).toHaveLength(1);
  });

  it('sorts by name and by modified time', () => {
    const ids = (sort: Parameters<typeof sortTradingViewNativeLayouts>[1]) =>
      sortTradingViewNativeLayouts(list.layouts, sort, getName, 'en').map(
        (item) => item.id,
      );
    expect(ids('nameAsc')).toEqual([
      'c',
      'd',
      'b',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    ]);
    expect(ids('nameDesc')).toEqual([
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      'b',
      'd',
      'c',
    ]);
    expect(ids('modifiedDesc')).toEqual([
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      'c',
      'd',
      'b',
    ]);
    expect(ids('modifiedAsc')).toEqual([
      'b',
      'c',
      'd',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    ]);
  });

  it('matches names and symbols without case', () => {
    expect(
      filterTradingViewNativeLayouts(list.layouts, 'ALPHA', getName).map(
        (item) => item.id,
      ),
    ).toEqual(['c', 'd']);
    expect(
      filterTradingViewNativeLayouts(list.layouts, 'eth', getName).map(
        (item) => item.id,
      ),
    ).toEqual(['c']);
    expect(filterTradingViewNativeLayouts(list.layouts, ' ', getName)).toEqual(
      list.layouts,
    );
  });
});

describe('getTradingViewNativeLayoutsChanges', () => {
  it('names only the fields a layout changed', () => {
    const previous = state([layout('a', { symbols: ['BTC'] }), layout('b')], {
      activeLayoutId: 'a',
    });
    const next = updateTradingViewNativeLayout(previous, 'a', {
      updatedAt: 2,
      symbols: ['BTC'],
      interval: '1h',
    });
    expect(getTradingViewNativeLayoutsChanges(previous, next)).toEqual({
      layouts: [
        {
          layout: layout('a', {
            updatedAt: 2,
            symbols: ['BTC'],
            interval: '1h',
          }),
          fields: ['updatedAt', 'interval'],
        },
      ],
    });
  });

  it('stores a new layout whole, a deleted one by id and changed settings', () => {
    const previous = state([layout('a'), layout('b')], {
      activeLayoutId: 'a',
    });
    const opened = openTradingViewNativeLayout(
      addTradingViewNativeLayout(
        deleteTradingViewNativeLayout(previous, 'b'),
        layout('c'),
      ),
      'c',
      5,
    );
    expect(
      getTradingViewNativeLayoutsChanges(previous, {
        ...opened,
        autoSave: false,
      }),
    ).toEqual({
      layouts: [{ layout: layout('c', { openedAt: 5 }) }],
      deletedLayoutIds: ['b'],
      settings: { activeLayoutId: 'c', autoSave: false },
    });
  });

  it('writes out the default layout the first time it is edited', () => {
    const previous = state([layout('a')], {
      activeLayoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    });
    const next = updateTradingViewNativeLayout(
      previous,
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      { updatedAt: 3 },
    );
    expect(getTradingViewNativeLayoutsChanges(previous, next)).toEqual({
      layouts: [
        {
          layout: {
            id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
            createdAt: 0,
            updatedAt: 3,
          },
        },
      ],
    });
  });

  it('is undefined when nothing changed, the revision included', () => {
    const previous = state([layout('a')]);
    expect(
      getTradingViewNativeLayoutsChanges(previous, {
        ...previous,
        revision: previous.revision + 1,
      }),
    ).toBeUndefined();
  });
});
