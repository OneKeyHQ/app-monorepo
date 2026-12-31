import * as React from 'react';

import { act, render } from '@testing-library/react-native';

import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { NativeHistoryList } from './NativeHistoryList';

import type { IHomeHistoryListViewProps } from './types';
import type {
  ActivityRow,
  NativeListSnapshot,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent } from 'react-native';

let mockSnapshot: NativeListSnapshot;
let mockNativeListProps: {
  onRefresh?: () => void;
  onEndReached?: () => void;
  scrollPositionThresholds?: { enabled: boolean };
  onScrollPositionThresholdChange?: () => void;
};
let mockResolveVault: (value: { hideFeeInfoInHistoryList: boolean }) => void;
let mockIsNative = true;
let mockIsNativeIOS26Plus = false;
let mockSettingsHideValue = false;
let mockCanReplaceTx = false;
let mockStatus = 'confirmed';
let mockRootLayout: ((event: LayoutChangeEvent) => void) | undefined;
let mockNativeListMounts = 0;
const mockTriggerRefresh = jest.fn();
let mockAddressesInfo: Record<string, { label?: string }> = {};
let mockRowModel: {
  address: string;
  descriptionPrefix: string;
  row: { key: string; type: string; description?: string };
};
const mockBuildHistoryActivityRow = jest.fn(
  (_params: { hideValue: boolean; tableLayout?: boolean; isUTXO?: boolean }) =>
    mockRowModel,
);
const mockGetVaultSettings = jest.fn<
  Promise<{ hideFeeInfoInHistoryList: boolean; isUtxo?: boolean }>,
  unknown[]
>();
const mockGetNativeToken = jest.fn<
  Promise<{ symbol: string } | null>,
  unknown[]
>();

jest.mock('@onekeyfe/react-native-native-list', () => ({
  NativeList: ({
    snapshot,
    ...props
  }: {
    snapshot: NativeListSnapshot;
    onRefresh?: () => void;
    onEndReached?: () => void;
    scrollPositionThresholds?: { enabled: boolean };
    onScrollPositionThresholdChange?: () => void;
  }) => {
    mockSnapshot = snapshot;
    mockNativeListProps = props;
    React.useEffect(() => {
      mockNativeListMounts += 1;
    }, []);
    return null;
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOS26Plus() {
      return mockIsNativeIOS26Plus;
    },
    get isNative() {
      return mockIsNative;
    },
  },
}));
jest.mock('react-native', () => ({
  View: ({
    children,
    onLayout,
  }: {
    children: React.ReactNode;
    onLayout?: (event: LayoutChangeEvent) => void;
  }) => {
    mockRootLayout = onLayout;
    return children;
  },
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: () => null,
  ActionList: {},
  useScrollContentTabBarOffset: () => 0,
  useTheme: () => ({
    bgCaution: { val: '#eee' },
    focusRing: { val: '#ddd' },
    bgHover: { val: '#ccc' },
    gray5: { val: '#bbb' },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getVaultSettings: (...args: unknown[]) => mockGetVaultSettings(...args),
    },
    serviceToken: {
      getNativeToken: (...args: unknown[]) => mockGetNativeToken(...args),
    },
    serviceAccountProfile: { queryAddress: async () => ({}) },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    request: () => Promise<unknown>,
    deps: readonly unknown[],
    options?: { initResult?: unknown },
  ) => {
    const [result, setResult] = React.useState<unknown>(options?.initResult);
    const requestRef = React.useRef(request);
    requestRef.current = request;
    const identity = JSON.stringify(deps);
    const run = React.useCallback(async () => {
      setResult(await requestRef.current());
    }, []);
    React.useEffect(() => {
      void run();
    }, [run, identity]);
    return { result, run };
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { network: { isAllNetworks: false } },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/historyList', () => ({
  useSearchKeyAtom: () => [''],
  useAddressesInfoAtom: () => [mockAddressesInfo],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockSettingsHideValue }],
}));
jest.mock('@onekeyhq/kit/src/components/Empty', () => ({
  EmptySearch: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Empty/EmptyHistory', () => ({
  EmptyHistory: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Loading', () => ({
  HistoryLoadingView: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TxHistoryListView', () => ({
  ListFooterComponent: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TxHistoryListView/TxHistoryAddressInfo',
  () => ({ __esModule: true, default: () => null }),
);
jest.mock('@onekeyhq/kit/src/hooks/useReplaceTx', () => ({
  useReplaceTx: () => ({ canReplaceTx: mockCanReplaceTx, canCancelTx: true }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { on() {}, off() {} },
}));
jest.mock('@onekeyhq/shared/src/utils/dateUtils', () => ({
  formatDate: () => 'Date',
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { getLocalNetworkInfo: () => ({ logoURI: 'test-logo' }) },
}));
jest.mock('@onekeyhq/shared/src/utils/promiseUtils', () => ({
  promiseAllSettledEnhanced: async (tasks: (() => Promise<unknown>)[]) =>
    Promise.all(tasks.map((task) => task())),
}));
jest.mock('@onekeyhq/shared/src/walletConnect/constant', () => ({
  TX_RISKY_LEVEL_SPAM: 3,
}));
jest.mock('@onekeyhq/shared/src/utils/historyUtils', () => ({
  buildAddressMapInfoKey: () => 'test-address',
  getFilteredHistoryBySearchKey: ({
    history,
  }: {
    history: IAccountHistoryTx[];
  }) => history,
  getHistoryTxDisplayStatus: () => mockStatus,
  setHistoryNativeSymbol: () => {},
  convertToSectionGroups: jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/historyUtils')
  >('@onekeyhq/shared/src/utils/historyUtils').convertToSectionGroups,
}));
jest.mock('../../hooks/useHomeNativeListTheme', () => ({
  useHomeNativeListTheme: () => ({}),
}));
jest.mock('../../hooks/useHomeNativeRefresh', () => ({
  useHomeNativeRefresh: () => ({
    refreshing: false,
    onRefresh: mockTriggerRefresh,
  }),
}));
jest.mock('../homeNativeListSnapshot', () => ({
  historySectionKey: () => 'section',
  prepareHomeNativeListSnapshot: (snapshot: NativeListSnapshot) => snapshot,
}));
jest.mock('./historyActivityRows', () => ({
  buildHistoryActivityRow: (params: {
    hideValue: boolean;
    tableLayout?: boolean;
  }) => mockBuildHistoryActivityRow(params),
  formatHistoryNumber: (_value: string, options?: { symbol?: string }) => ({
    text: options?.symbol ? `fee ${options.symbol}` : 'fee',
    textSegments: [],
  }),
}));

beforeEach(() => {
  mockIsNative = true;
  mockIsNativeIOS26Plus = false;
  mockSettingsHideValue = false;
  mockCanReplaceTx = false;
  mockStatus = 'confirmed';
  mockRootLayout = undefined;
  mockNativeListMounts = 0;
  mockAddressesInfo = {};
  mockRowModel = {
    address: '',
    descriptionPrefix: '',
    row: { key: 'test-tx', type: 'activity' },
  };
  mockTriggerRefresh.mockClear();
  mockBuildHistoryActivityRow.mockClear();
  mockGetVaultSettings.mockResolvedValue({ hideFeeInfoInHistoryList: false });
  mockGetNativeToken.mockReset().mockResolvedValue({ symbol: 'FIL' });
});

const history = {
  id: 'test-tx',
  decodedTx: {
    networkId: 'fil--test',
    accountId: 'test-account',
    totalFeeInNative: '1',
  },
} as unknown as IAccountHistoryTx;
const baseProps = {
  data: [history],
  initialized: true,
  frozenTopEnabled: false,
  frozenTopIdentityKey: 'test-owner',
  observeFrozenTop: false,
  onAwayFromTopChange() {},
} as IHomeHistoryListViewProps;

it('rearms iOS 26 pagination after clearing a filter without remounting', () => {
  mockIsNativeIOS26Plus = true;
  const onEndReached = jest.fn();
  const list = (paused: boolean, loading = false, id = history.id) => (
    <NativeHistoryList
      {...baseProps}
      data={[{ ...history, id }]}
      onEndReached={paused ? undefined : onEndReached}
      hasMore={!paused}
      isLoadingMore={loading}
    />
  );
  const { rerender } = render(list(false));
  const initial = mockSnapshot.generation;
  expect(mockSnapshot.capabilities?.loadMore).toBe(true);
  rerender(list(true));
  expect(mockSnapshot.capabilities?.loadMore).toBe(false);
  rerender(list(false));
  const resumed = mockSnapshot.generation;
  expect(resumed).toBeGreaterThan(initial);
  expect(mockSnapshot.capabilities?.loadMore).toBe(true);
  rerender(list(false, true));
  expect(mockSnapshot.capabilities?.loadMore).toBe(false);
  rerender(list(false));
  expect(mockSnapshot.generation).toBe(resumed);
  rerender(list(false, false, 'older-tx'));
  expect(mockSnapshot.generation).toBeGreaterThan(resumed);
  expect(mockNativeListMounts).toBe(1);
});

it('keeps the native generation stable on older platforms', () => {
  const { rerender } = render(<NativeHistoryList {...baseProps} />);
  const initial = mockSnapshot.generation;
  rerender(
    <NativeHistoryList {...baseProps} hasMore onEndReached={jest.fn()} />,
  );
  expect(mockSnapshot.generation).toBe(initial);
});

it('renders an undated private transaction without a section header or a spacer', () => {
  const { rerender } = render(
    <NativeHistoryList {...baseProps} hideUndatedHeaders />,
  );
  expect(mockSnapshot.rows).toHaveLength(1);
  expect(mockSnapshot.rows[0]).toMatchObject({
    type: 'activity',
    key: history.id,
  });
  expect(mockSnapshot.rows[0].sectionKey).toBeUndefined();

  const dated = {
    ...history,
    decodedTx: { ...history.decodedTx, createdAt: 1000 },
  };
  rerender(
    <NativeHistoryList {...baseProps} data={[dated]} hideUndatedHeaders />,
  );
  expect(mockSnapshot.rows.map((row) => row.type)).toEqual([
    'sectionHeader',
    'activity',
  ]);
});

it('draws a line between the Web table rows of a day, none under its last', () => {
  mockIsNative = false;
  mockBuildHistoryActivityRow.mockImplementation(
    (params) =>
      ({
        address: '',
        descriptionPrefix: '',
        row: {
          key: (params as unknown as { history: IAccountHistoryTx }).history.id,
          type: 'activity',
        },
      }) as typeof mockRowModel,
  );
  try {
    const tx = (id: string, createdAt?: number) =>
      ({
        ...history,
        id,
        decodedTx: { ...history.decodedTx, createdAt },
      }) as IAccountHistoryTx;
    // Two undated rows, then a day of one: the undated pair has no header.
    const data = [tx('u1'), tx('u2'), tx('d1', 1000)];
    const lines = () =>
      mockSnapshot.rows.map((row) =>
        row.type === 'activity' ? `${row.key}:${String(row.separator)}` : 'H',
      );
    const { rerender } = render(
      <NativeHistoryList
        {...baseProps}
        data={data}
        hideUndatedHeaders
        tableLayout
      />,
    );
    expect(lines()).toEqual(['u1:true', 'u2:false', 'H', 'd1:false']);
    // Same text edge as the token rows: 12px padding, 40px icon, 12px gap.
    expect(mockSnapshot.listStyle).toEqual({ separator: { inset: 64 } });

    rerender(
      <NativeHistoryList
        {...baseProps}
        data={data}
        hideUndatedHeaders
        tableLayout={false}
      />,
    );
    expect(lines()).toEqual(['u1:false', 'u2:false', 'H', 'd1:false']);
    expect(mockSnapshot.listStyle).toBeUndefined();
  } finally {
    mockBuildHistoryActivityRow.mockImplementation(() => mockRowModel);
  }
});

it('switches native rows at the root width without remounting the list', () => {
  const { rerender } = render(<NativeHistoryList {...baseProps} />);
  const rowLayout = () =>
    mockBuildHistoryActivityRow.mock.lastCall?.[0].tableLayout;
  expect(rowLayout()).toBe(false);
  act(() => {
    mockRootLayout?.({
      nativeEvent: { layout: { width: 767 } },
    } as LayoutChangeEvent);
  });
  expect(rowLayout()).toBe(false);
  act(() => {
    mockRootLayout?.({
      nativeEvent: { layout: { width: 768 } },
    } as LayoutChangeEvent);
  });
  expect(rowLayout()).toBe(true);
  act(() => {
    mockRootLayout?.({
      nativeEvent: { layout: { width: 767 } },
    } as LayoutChangeEvent);
  });
  expect(rowLayout()).toBe(false);
  expect(mockNativeListMounts).toBe(1);

  rerender(<NativeHistoryList {...baseProps} tableLayout={false} />);
  expect(mockRootLayout).toBeUndefined();
  expect(rowLayout()).toBe(false);
  rerender(<NativeHistoryList {...baseProps} tableLayout />);
  expect(rowLayout()).toBe(true);
});

it('only observes the native scroll position when requested', () => {
  const view = render(<NativeHistoryList {...baseProps} frozenTopEnabled />);
  expect(mockNativeListProps.scrollPositionThresholds?.enabled).toBe(false);
  expect(mockNativeListProps.onScrollPositionThresholdChange).toBeUndefined();

  view.rerender(
    <NativeHistoryList {...baseProps} frozenTopEnabled observeFrozenTop />,
  );
  expect(mockNativeListProps.scrollPositionThresholds?.enabled).toBe(true);
  expect(mockNativeListProps.onScrollPositionThresholdChange).toBeDefined();
  expect(mockNativeListProps.onRefresh).toBeDefined();
});

it('keeps Home defaults and disables detail refresh while hiding the leading slot', () => {
  const { rerender } = render(<NativeHistoryList {...baseProps} />);
  const activity = () =>
    mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow;
  expect(activity().hideLeading).toBeUndefined();
  expect(mockSnapshot.capabilities?.pullToRefresh).toBe(true);
  expect(mockNativeListProps.onRefresh).toBeDefined();

  rerender(
    <NativeHistoryList
      {...baseProps}
      showIcon={false}
      refreshEnabled={false}
      hideValue
    />,
  );
  expect(activity().hideLeading).toBe(true);
  expect(activity().style?.verticalPadding).toBe(8);
  expect(mockSnapshot.capabilities?.pullToRefresh).toBe(false);
  expect(mockSnapshot.capabilities?.refreshing).toBe(false);
  expect(mockNativeListProps.onRefresh).toBeUndefined();
  expect(mockTriggerRefresh).not.toHaveBeenCalled();
  expect(mockBuildHistoryActivityRow).toHaveBeenLastCalledWith(
    expect.objectContaining({ hideValue: false }),
  );
  const rowLayout = () =>
    mockBuildHistoryActivityRow.mock.lastCall?.[0].tableLayout;
  (
    [
      [767, false],
      [768, true],
      [767, false],
    ] as const
  ).forEach(([width, expected]) => {
    act(() => {
      mockRootLayout?.({
        nativeEvent: { layout: { width } },
      } as LayoutChangeEvent);
    });
    expect(rowLayout()).toBe(expected);
    expect(activity().hideLeading).toBe(true);
    expect(mockSnapshot.capabilities?.pullToRefresh).toBe(false);
  });
  expect(mockNativeListMounts).toBe(1);

  mockSettingsHideValue = true;
  rerender(
    <NativeHistoryList
      {...baseProps}
      showIcon={false}
      refreshEnabled={false}
      hideValue
    />,
  );
  expect(mockBuildHistoryActivityRow).toHaveBeenLastCalledWith(
    expect.objectContaining({ hideValue: true }),
  );
  act(() => {
    mockRootLayout?.({
      nativeEvent: { layout: { width: 768 } },
    } as LayoutChangeEvent);
  });
  expect(rowLayout()).toBe(true);
  expect(mockBuildHistoryActivityRow).toHaveBeenLastCalledWith(
    expect.objectContaining({ hideValue: true }),
  );
});

it('preserves standalone and tab Web row slots and expands pending actions', () => {
  mockIsNative = false;
  const { rerender } = render(
    <NativeHistoryList {...baseProps} showIcon={false} />,
  );
  const activity = () =>
    mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow;
  expect(activity().height).toBe(60);

  rerender(<NativeHistoryList {...baseProps} showIcon={false} inTabList />);
  expect(activity().height).toBe(68);

  mockStatus = 'Pending';
  mockCanReplaceTx = true;
  rerender(
    <NativeHistoryList
      {...baseProps}
      data={[{ ...history }]}
      showIcon={false}
      inTabList
    />,
  );
  expect(activity().footerActions).toHaveLength(1);
  expect(activity().height).toBeUndefined();

  mockCanReplaceTx = false;
  rerender(
    <NativeHistoryList
      {...baseProps}
      data={[{ ...history }]}
      showIcon={false}
      inTabList
    />,
  );
  expect(activity().footerActions).toHaveLength(0);
  expect(activity().height).toBe(60);
});

it.each([true, false])(
  'hides pending vault fees and applies resolved hide=%s',
  async (hidden) => {
    mockGetVaultSettings.mockImplementation(
      () =>
        new Promise((resolve) => {
          mockResolveVault = resolve;
        }),
    );
    const props = {
      ...baseProps,
      // A network not read by an earlier test: what was read is kept for the life of the app.
      data: [
        {
          ...history,
          decodedTx: { ...history.decodedTx, accountId: `vault-${hidden}` },
        },
      ],
      showIcon: false,
      refreshEnabled: false,
      hideValue: true,
    } as IHomeHistoryListViewProps;
    render(<NativeHistoryList {...props} />);
    act(() => {
      mockRootLayout?.({
        nativeEvent: { layout: { width: 768 } },
      } as LayoutChangeEvent);
    });
    expect(mockBuildHistoryActivityRow.mock.lastCall?.[0].tableLayout).toBe(
      true,
    );
    const fee = () =>
      (mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow)
        .fee;
    expect(fee()?.hidden).toBe(true);
    await act(async () => {
      mockResolveVault({ hideFeeInfoInHistoryList: hidden });
    });
    expect(fee()?.hidden).toBe(hidden);
  },
);

// OK-69450: a filter change remounts the list under a new key; the fee must not disappear while it re-reads.
it('keeps the fee visible when the list remounts for a filter change', async () => {
  const props = {
    ...baseProps,
    data: [
      {
        ...history,
        decodedTx: { ...history.decodedTx, accountId: 'filter-remount' },
      },
    ],
    tableLayout: true,
  } as IHomeHistoryListViewProps;
  const fee = () =>
    (mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow)
      .fee;
  const first = render(<NativeHistoryList {...props} />);
  await act(async () => {});
  expect(fee()?.hidden).toBe(false);
  first.unmount();

  mockGetVaultSettings.mockImplementation(() => new Promise(() => {}));
  render(
    <NativeHistoryList
      {...props}
      key="filtered"
      frozenTopIdentityKey="test-owner|filter:sent"
    />,
  );
  expect(fee()?.hidden).toBe(false);
});

// OK-69560: a Bitcoin row read as a two-sided transfer (both legs, no fee) until the vault settings came back, on
// every filter change. The remount draws it as a UTXO transfer from its first frame.
it('draws UTXO rows as UTXO from the first frame of a filter remount', async () => {
  mockGetVaultSettings.mockResolvedValue({
    hideFeeInfoInHistoryList: false,
    isUtxo: true,
  });
  const props = {
    ...baseProps,
    data: [
      {
        ...history,
        decodedTx: { ...history.decodedTx, accountId: 'utxo-remount' },
      },
    ],
    tableLayout: true,
  } as IHomeHistoryListViewProps;
  const first = render(<NativeHistoryList {...props} />);
  await act(async () => {});
  expect(mockBuildHistoryActivityRow.mock.lastCall?.[0].isUTXO).toBe(true);
  first.unmount();

  mockBuildHistoryActivityRow.mockClear();
  mockGetVaultSettings.mockImplementation(() => new Promise(() => {}));
  mockGetNativeToken.mockImplementation(() => new Promise(() => {}));
  render(
    <NativeHistoryList
      {...props}
      key="filtered"
      frozenTopIdentityKey="test-owner|filter:token"
    />,
  );
  expect(mockBuildHistoryActivityRow.mock.calls[0]?.[0].isUTXO).toBe(true);
});

function feeTableProps(accountId: string) {
  return {
    ...baseProps,
    data: [{ ...history, decodedTx: { ...history.decodedTx, accountId } }],
    tableLayout: true,
  } as IHomeHistoryListViewProps;
}
const feePrimary = () =>
  (mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow).fee
    ?.primary;

// The cache only draws the first frame: a custom network's edited symbol shows on the next mount.
it('reads the native token again on a new mount, drawing the cached one first', async () => {
  const props = feeTableProps('revalidate-remount');
  const first = render(<NativeHistoryList {...props} />);
  await act(async () => {});
  expect(feePrimary()).toBe('fee FIL');
  first.unmount();

  let resolveToken: (token: { symbol: string }) => void = () => {};
  mockGetNativeToken.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveToken = resolve;
      }),
  );
  render(<NativeHistoryList {...props} key="again" />);
  expect(feePrimary()).toBe('fee FIL');
  await act(async () => {
    resolveToken({ symbol: 'EDIT' });
  });
  expect(feePrimary()).toBe('fee EDIT');
});

it('reads the native token again on pull to refresh', async () => {
  render(<NativeHistoryList {...feeTableProps('revalidate-refresh')} />);
  await act(async () => {});
  expect(feePrimary()).toBe('fee FIL');

  mockGetNativeToken.mockResolvedValue({ symbol: 'EDIT' });
  await act(async () => {
    mockNativeListProps.onRefresh?.();
  });
  expect(feePrimary()).toBe('fee EDIT');
});

// A filtered list often mounts empty and gets its rows later: what earlier mounts read must draw them at once.
it('draws the cached fee for rows that arrive after an empty first frame', async () => {
  const props = feeTableProps('revalidate-late-rows');
  const first = render(<NativeHistoryList {...props} />);
  await act(async () => {});
  expect(feePrimary()).toBe('fee FIL');
  first.unmount();

  mockGetVaultSettings.mockImplementation(() => new Promise(() => {}));
  mockGetNativeToken.mockImplementation(() => new Promise(() => {}));
  const later = render(<NativeHistoryList {...props} data={[]} key="late" />);
  await act(async () => {});
  later.rerender(<NativeHistoryList {...props} key="late" />);
  const fee = (
    mockSnapshot.rows.find((row) => row.type === 'activity') as ActivityRow
  ).fee;
  expect(fee?.hidden).toBe(false);
  expect(fee?.primary).toBe('fee FIL');
});

// Two reads of one network can land out of order (a pull to refresh while the mount's read is still out): the
// read that started later keeps its symbol.
it('keeps the newer native token when an older read lands last', async () => {
  let resolveFirst: (token: { symbol: string }) => void = () => {};
  mockGetNativeToken.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
  );
  render(<NativeHistoryList {...feeTableProps('revalidate-race')} />);
  await act(async () => {});

  mockGetNativeToken.mockResolvedValueOnce({ symbol: 'EDIT' });
  await act(async () => {
    mockNativeListProps.onRefresh?.();
  });
  expect(feePrimary()).toBe('fee EDIT');

  await act(async () => {
    resolveFirst({ symbol: 'FIL' });
  });
  expect(feePrimary()).toBe('fee EDIT');
});

// A lookup that came back without the token is not kept: the next mount asks again.
it('asks again for a native token that came back empty', async () => {
  const props = feeTableProps('revalidate-empty');
  mockGetNativeToken.mockResolvedValueOnce(null);
  const first = render(<NativeHistoryList {...props} />);
  await act(async () => {});
  expect(feePrimary()).toBe('fee');
  first.unmount();

  render(<NativeHistoryList {...props} key="again" />);
  await act(async () => {});
  expect(mockGetNativeToken).toHaveBeenCalledTimes(2);
  expect(feePrimary()).toBe('fee FIL');
});

// The address part of the description opens the address sheet. NativeList is
// told where that part starts and never reads it out of the string, so a
// label holding the separator the time uses stays one tappable label.
it('states where the description action starts instead of leaving it to the separator', () => {
  const activityRow = () =>
    mockSnapshot.rows.find((row) => row.type === 'activity') as {
      description?: string;
      descriptionActionKey?: string;
      descriptionActionStart?: number;
    };

  mockRowModel = {
    address: '0xrouter',
    descriptionPrefix: '08:48 • ',
    row: { key: 'test-tx', type: 'activity', description: '08:48 • 0x12…ab' },
  };
  mockAddressesInfo = { 'test-address': { label: 'Router • V2' } };
  const { rerender } = render(<NativeHistoryList {...baseProps} />);
  expect(activityRow()).toMatchObject({
    description: '08:48 • Router • V2',
    descriptionActionKey: 'address-info',
    descriptionActionStart: 8,
  });

  // Phone rows carry no time: the whole label is the action.
  mockRowModel = {
    address: '0xrouter',
    descriptionPrefix: '',
    row: { key: 'test-tx', type: 'activity', description: '0x12…ab' },
  };
  rerender(<NativeHistoryList {...baseProps} data={[{ ...history }]} />);
  expect(activityRow()).toMatchObject({
    description: 'Router • V2',
    descriptionActionKey: 'address-info',
    descriptionActionStart: 0,
  });

  // Without address info there is no action and no start.
  mockAddressesInfo = {};
  rerender(<NativeHistoryList {...baseProps} data={[{ ...history }]} />);
  expect(activityRow().description).toBe('0x12…ab');
  expect(activityRow().descriptionActionKey).toBeUndefined();
  expect(activityRow().descriptionActionStart).toBeUndefined();
});
