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
// Set to give each row its own address (and address key) instead of the shared model.
let mockRowModelOf:
  | ((history: IAccountHistoryTx) => typeof mockRowModel)
  | undefined;
const mockBuildHistoryActivityRow = jest.fn(
  (params: {
    hideValue: boolean;
    tableLayout?: boolean;
    isUTXO?: boolean;
    history?: IAccountHistoryTx;
  }) =>
    params.history && mockRowModelOf
      ? mockRowModelOf(params.history)
      : mockRowModel,
);
const mockGetVaultSettings = jest.fn<
  Promise<{ hideFeeInfoInHistoryList: boolean; isUtxo?: boolean }>,
  unknown[]
>();
const mockGetNativeToken = jest.fn<
  Promise<{ symbol: string } | null>,
  unknown[]
>();
const mockQueryAddress = jest.fn<
  Promise<{ addressBookName?: string; walletAccountName?: string }>,
  unknown[]
>();
let mockAddressKey = 'test-address';
const mockEventHandlers = new Map<string, Set<() => unknown>>();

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
    serviceAccountProfile: {
      queryAddress: (...args: unknown[]) => mockQueryAddress(...args),
    },
    serviceAccount: { clearAccountNameFromAddressCache: async () => {} },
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
  EAppEventBusNames: {
    WalletUpdate: 'WalletUpdate',
    AccountUpdate: 'AccountUpdate',
    AddressBookUpdate: 'AddressBookUpdate',
  },
  appEventBus: {
    on(name: string, handler: () => unknown) {
      const handlers = mockEventHandlers.get(name) ?? new Set();
      handlers.add(handler);
      mockEventHandlers.set(name, handlers);
    },
    off(name: string, handler: () => unknown) {
      mockEventHandlers.get(name)?.delete(handler);
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/dateUtils', () => ({
  formatDate: () => 'Date',
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { getLocalNetworkInfo: () => ({ logoURI: 'test-logo' }) },
}));
jest.mock('@onekeyhq/shared/src/utils/promiseUtils', () => ({
  // As the lists call it, with continueOnError: a failed task doesn't fail the rest.
  promiseAllSettledEnhanced: async (tasks: (() => Promise<unknown>)[]) =>
    Promise.allSettled(tasks.map((task) => task())),
}));
jest.mock('@onekeyhq/shared/src/walletConnect/constant', () => ({
  TX_RISKY_LEVEL_SPAM: 3,
}));
jest.mock('@onekeyhq/shared/src/utils/historyUtils', () => ({
  buildAddressMapInfoKey: ({ address }: { address: string }) =>
    mockRowModelOf ? `key:${address}` : mockAddressKey,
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
  mockQueryAddress.mockReset().mockResolvedValue({});
  mockAddressKey = 'test-address';
  mockRowModelOf = undefined;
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

// OK-69560: after a filter change the rows showed bare addresses until the names were read again.
describe('address names across a filter remount', () => {
  const description = () =>
    (
      mockSnapshot.rows.find((row) => row.type === 'activity') as {
        description?: string;
      }
    ).description;
  const remount = () =>
    render(
      <NativeHistoryList
        {...baseProps}
        key="filtered"
        frozenTopIdentityKey="test-owner|filter:receive"
      />,
    );
  beforeEach(() => {
    mockRowModel = {
      address: 'bc1q-payee',
      descriptionPrefix: '18:49 • ',
      row: {
        key: 'test-tx',
        type: 'activity',
        description: '18:49 • bc1q…payee',
      },
    };
    mockQueryAddress.mockResolvedValue({ addressBookName: 'Payee' });
  });

  it('draws the names an earlier mount read on the first frame', async () => {
    mockAddressKey = 'label-remount';
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    expect(description()).toBe('18:49 • Payee');
    first.unmount();

    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • Payee');
  });

  it('reads the names again on a new mount', async () => {
    mockAddressKey = 'label-revalidate';
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    first.unmount();

    mockQueryAddress.mockResolvedValue({ addressBookName: 'Renamed' });
    remount();
    expect(description()).toBe('18:49 • Payee');
    await act(async () => {});
    expect(description()).toBe('18:49 • Renamed');
  });

  const emitAddressBookUpdate = () =>
    act(() => {
      (mockEventHandlers.get('AddressBookUpdate') ?? new Set()).forEach(
        (handler) => {
          void handler();
        },
      );
    });

  // Copilot review on #15268: an edit made while no list listens must not leave the old name for the next mount.
  it('drops the kept names that change while no list is mounted', async () => {
    mockAddressKey = 'label-unmounted';
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    expect(description()).toBe('18:49 • Payee');
    first.unmount();

    emitAddressBookUpdate();
    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • bc1q…payee');
  });

  it('keeps a name read before a change out of the kept names', async () => {
    mockAddressKey = 'label-in-flight';
    let resolveStale: (value: { addressBookName?: string }) => void = () => {};
    mockQueryAddress
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStale = resolve;
          }),
      )
      .mockImplementation(() => new Promise(() => {}));
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    emitAddressBookUpdate();
    await act(async () => {
      resolveStale({ addressBookName: 'Old name' });
    });
    first.unmount();

    remount();
    expect(description()).toBe('18:49 • bc1q…payee');
  });

  // Copilot review on #15268: two reads of one address can land out of order (two lists mounted at once).
  it('keeps the newer name when an older read lands last', async () => {
    mockAddressKey = 'label-out-of-order';
    const resolvers: ((value: { addressBookName?: string }) => void)[] = [];
    mockQueryAddress.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const older = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    const newer = render(
      <NativeHistoryList
        {...baseProps}
        frozenTopIdentityKey="test-owner|filter:send"
      />,
    );
    await act(async () => {});
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]({ addressBookName: 'New name' });
    });
    await act(async () => {
      resolvers[0]({ addressBookName: 'Old name' });
    });
    older.unmount();
    newer.unmount();

    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • New name');
  });

  // Review on #15268: browsing many counterparties must not grow the kept names without end.
  describe('within a limit', () => {
    const rowsOf = (ids: string[]) =>
      ids.map((id) => ({ ...history, id }) as IAccountHistoryTx);
    const descriptionOf = (key: string) =>
      (
        mockSnapshot.rows.find((row) => row.key === key) as {
          description?: string;
        }
      ).description;
    beforeEach(() => {
      mockRowModelOf = (row) => ({
        address: row.id,
        descriptionPrefix: '',
        row: { key: row.id, type: 'activity', description: 'bare' },
      });
      mockQueryAddress.mockImplementation(async (...args: unknown[]) => {
        const { address } = args[0] as { address: string };
        return address.startsWith('unnamed')
          ? {}
          : { addressBookName: address };
      });
    });

    it('keeps the 200 most recently read names', async () => {
      const ids = Array.from({ length: 201 }, (_, i) => `name-${i}`);
      const first = render(
        <NativeHistoryList {...baseProps} data={rowsOf(ids)} />,
      );
      await act(async () => {});
      first.unmount();

      mockQueryAddress.mockImplementation(() => new Promise(() => {}));
      render(
        <NativeHistoryList
          {...baseProps}
          data={rowsOf(ids)}
          key="filtered"
          frozenTopIdentityKey="test-owner|filter:limit"
        />,
      );
      const named = ids.filter((id) => descriptionOf(id) === id);
      expect(named).toHaveLength(200);
    });

    it('keeps no room for addresses without a name', async () => {
      const first = render(
        <NativeHistoryList {...baseProps} data={rowsOf(['named-once'])} />,
      );
      await act(async () => {});
      first.unmount();
      const unnamed = Array.from({ length: 200 }, (_, i) => `unnamed-${i}`);
      const second = render(
        <NativeHistoryList
          {...baseProps}
          data={rowsOf(unnamed)}
          key="unnamed"
          frozenTopIdentityKey="test-owner|filter:unnamed"
        />,
      );
      await act(async () => {});
      second.unmount();

      mockQueryAddress.mockImplementation(() => new Promise(() => {}));
      render(
        <NativeHistoryList
          {...baseProps}
          data={rowsOf(['named-once'])}
          key="named"
          frozenTopIdentityKey="test-owner|filter:named"
        />,
      );
      expect(descriptionOf('named-once')).toBe('named-once');
    });
  });

  // Copilot review on #15268: a newer read that finds no name, landing first, still outranks an older one with a name.
  it('keeps no name when a newer read finds none before an older one lands', async () => {
    mockAddressKey = 'label-newer-empty';
    const resolvers: ((value: { addressBookName?: string }) => void)[] = [];
    mockQueryAddress.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const older = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    const newer = render(
      <NativeHistoryList
        {...baseProps}
        frozenTopIdentityKey="test-owner|filter:send"
      />,
    );
    await act(async () => {});
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]({});
    });
    await act(async () => {
      resolvers[0]({ addressBookName: 'Old name' });
    });
    older.unmount();
    newer.unmount();

    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • bc1q…payee');
  });

  it('keeps the newer name when two reads land in order', async () => {
    mockAddressKey = 'label-in-order';
    const resolvers: ((value: { addressBookName?: string }) => void)[] = [];
    mockQueryAddress.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const older = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    const newer = render(
      <NativeHistoryList
        {...baseProps}
        frozenTopIdentityKey="test-owner|filter:send"
      />,
    );
    await act(async () => {});
    await act(async () => {
      resolvers[0]({ addressBookName: 'Old name' });
    });
    await act(async () => {
      resolvers[1]({ addressBookName: 'New name' });
    });
    older.unmount();
    newer.unmount();

    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • New name');
  });

  // Copilot review on #15268: a failed read must not hide the name kept from an earlier mount.
  it('keeps a kept name when the new mount cannot read it', async () => {
    mockAddressKey = 'label-read-fails';
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    expect(description()).toBe('18:49 • Payee');
    first.unmount();

    mockQueryAddress.mockRejectedValue(new Error('offline'));
    remount();
    await act(async () => {});
    expect(description()).toBe('18:49 • Payee');
  });

  it('forgets a name the address book no longer has', async () => {
    mockAddressKey = 'label-removed';
    const first = render(<NativeHistoryList {...baseProps} />);
    await act(async () => {});
    expect(description()).toBe('18:49 • Payee');

    mockQueryAddress.mockResolvedValue({});
    await act(async () => {
      await Promise.all(
        [...(mockEventHandlers.get('AddressBookUpdate') ?? [])].map((handler) =>
          handler(),
        ),
      );
    });
    expect(description()).toBe('18:49 • bc1q…payee');
    first.unmount();

    mockQueryAddress.mockImplementation(() => new Promise(() => {}));
    remount();
    expect(description()).toBe('18:49 • bc1q…payee');
  });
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
