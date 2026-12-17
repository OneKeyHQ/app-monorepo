/** @jest-environment jsdom */

import type { Dispatch, ReactNode, SetStateAction } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import ApprovalListPage from './ApprovalListPage';

import type { LayoutChangeEvent } from 'react-native';

let mockHeaderRight: () => ReactNode;
let mockHeaderShown = false;
let mockFetchList: () => Promise<void>;
let mockNetworkId = 'evm--1';
const mockMarkReviewed = jest
  .fn<Promise<void>, unknown[]>()
  .mockResolvedValue(undefined);
const mockFetchAccountApprovals = jest.fn<Promise<object>, unknown[]>();
let mockIsNative = true;
let mockIsDesktop = false;
let mockApprovals: object[] = [];
let mockDelegations: { riskReason?: string }[] = [];
let mockSetDelegations: Dispatch<SetStateAction<typeof mockDelegations>>;
let mockGtLg = false;
let mockInitialized = false;
let mockSetInitialized: Dispatch<SetStateAction<boolean>> | undefined;
let mockNativeLayout: ((event: LayoutChangeEvent) => void) | undefined;
const mockApprovalProps: Array<{
  tableLayout?: boolean;
  listViewStyleProps: {
    contentContainerStyle: { justifyContent?: string; flexGrow?: number };
  };
}> = [];
const mockRun = () => {};
const mockActions = {
  current: {
    updateApprovalList: jest.fn(),
    updateApprovalListState: jest.fn(),
    updateTokenMap: jest.fn(),
    updateContractMap: jest.fn(),
  },
};

jest.mock('@react-navigation/core', () => ({
  useFocusEffect: (fn: () => void) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(fn, [fn]);
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Container = ({
    children,
    onLayout,
    padded,
  }: {
    children?: ReactNode;
    onLayout?: (event: LayoutChangeEvent) => void;
    padded?: boolean;
  }) => {
    mockNativeLayout = onLayout;
    return (
      <div data-testid="approval-page-container" data-padded={String(padded)}>
        {children}
      </div>
    );
  };
  return {
    Empty: () => null,
    Icon: () => null,
    IconButton: () => null,
    NavBackButton: () => null,
    Page: Object.assign(Box, {
      Body: Box,
      Container,
      Header: ({
        headerRight,
        headerShown,
      }: {
        headerRight: () => ReactNode;
        headerShown?: boolean;
      }) => {
        mockHeaderShown = headerShown ?? mockHeaderShown;
        mockHeaderRight = headerRight;
        return null;
      },
    }),
    ScrollView: Box,
    SizableText: Box,
    Skeleton: Object.assign(() => null, {
      BodyLg: () => null,
      BodyMd: () => null,
    }),
    Stack: Box,
    XStack: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      onPress ? (
        <button type="button" data-testid={testID} onClick={onPress}>
          {children}
        </button>
      ) : (
        <Box>{children}</Box>
      ),
    YStack: Box,
    useMedia: () => ({ gtMd: mockGtLg, gtLg: mockGtLg }),
    useScrollContentTabBarOffset: () => 0,
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return mockIsNative;
    },
    get isDesktop() {
      return mockIsDesktop;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/config/presetNetworks', () => ({
  getNetworksSupportBulkRevokeApproval: () => ({}),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { RefreshApprovalList: 'RefreshApprovalList' },
  appEventBus: { on: () => {}, off: () => {}, emit: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { isWatchingWallet: () => false },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { isAllNetwork: () => false },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApproval: {
      markRiskApprovalsDotSeen: (...args: unknown[]) =>
        mockMarkReviewed(...args),
      fetchAccountApprovals: (...args: unknown[]) =>
        mockFetchAccountApprovals(...args),
    },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../../../components/ApprovalListView', () => ({
  __esModule: true,
  default: (props: (typeof mockApprovalProps)[number]) => {
    mockApprovalProps.push(props);
    return <div data-testid="approval-list" />;
  },
}));
jest.mock('../../../components/ApprovalListView/Eip7702DelegationList', () => ({
  __esModule: true,
  EApprovalListType: { TokenApprovals: 'token', Eip7702: 'eip7702' },
  ApprovalTypeSegment: ({
    onChange,
  }: {
    onChange: (value: string) => void;
  }) => (
    <button type="button" onClick={() => onChange('eip7702')}>
      EIP-7702
    </button>
  ),
  default: ({ tableLayout }: { tableLayout?: boolean }) => (
    <div data-testid="delegation-list" data-table={String(tableLayout)} />
  ),
}));
jest.mock('../../../components/ListItem', () => ({
  ListItem: ({ children }: { children: ReactNode }) => (
    <div data-testid="approval-skeleton-row">{children}</div>
  ),
}));
jest.mock('../../../components/TabPageHeader', () => ({
  TabPageHeader: ({ headerRight }: { headerRight: () => ReactNode }) => {
    mockHeaderRight = headerRight;
    return null;
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: () => {}, pushModal: () => {} }),
}));
jest.mock('../../../hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: {} }),
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: (
    fn: () => Promise<void>,
    _deps: unknown[],
    options?: { pollingInterval?: number },
  ) => {
    if (options?.pollingInterval) mockFetchList = fn;
    return { result: true, run: mockRun };
  },
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: 'account' },
      network: { id: mockNetworkId },
      wallet: { id: 'wallet' },
    },
  }),
}));
jest.mock('../../../states/jotai/contexts/approvalList', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type IStore = { delegations: typeof mockDelegations; initialized: boolean };
  const { OneKeyLocalError } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/errors')
  >('@onekeyhq/shared/src/errors');
  const Context = React.createContext<IStore | undefined>(undefined);
  const useStore = () => {
    const store = React.useContext(Context);
    if (!store) throw new OneKeyLocalError('Missing approval list store');
    return store;
  };
  return {
    ProviderJotaiContextApprovalList: ({
      children,
      store,
    }: {
      children: ReactNode;
      store?: IStore;
    }) => {
      const [delegations, setDelegations] = React.useState(mockDelegations);
      const [initialized, setInitialized] = React.useState(mockInitialized);
      if (!store) {
        mockSetDelegations = setDelegations;
        mockSetInitialized = setInitialized;
      }
      const value = React.useMemo(
        () => store ?? { delegations, initialized },
        [store, delegations, initialized],
      );
      return <Context.Provider value={value}>{children}</Context.Provider>;
    },
    useApprovalListContextData: () => ({ store: useStore() }),
    useApprovalListActions: () => mockActions,
    useApprovalListAtom: () => [
      { approvals: mockApprovals, delegations: useStore().delegations },
    ],
    useTokenMapAtom: () => [{ tokenMap: {} }],
    useContractMapAtom: () => [{ contractMap: {} }],
    useApprovalListStateAtom: () => [{ initialized: useStore().initialized }],
  };
});

function setWidth(width: number) {
  act(() => {
    mockNativeLayout?.({
      nativeEvent: { layout: { width } },
    } as LayoutChangeEvent);
  });
}

function setPageInitialized(initialized: boolean) {
  act(() => mockSetInitialized?.(initialized));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNetworkId = 'evm--1';
  mockHeaderShown = false;
  mockIsNative = true;
  mockIsDesktop = false;
  mockApprovals = [];
  mockGtLg = false;
  mockDelegations = [];
  mockInitialized = false;
  mockSetInitialized = undefined;
  mockNativeLayout = undefined;
  mockApprovalProps.length = 0;
});

it('centers only an empty desktop approval list in the available height', () => {
  mockIsNative = false;
  mockIsDesktop = true;
  mockGtLg = true;
  mockInitialized = true;
  const style = () =>
    mockApprovalProps.at(-1)?.listViewStyleProps.contentContainerStyle;
  render(<ApprovalListPage />);
  expect(style()).toMatchObject({ flexGrow: 1, justifyContent: 'center' });
  mockApprovals = [{}];
  act(() => mockSetDelegations([{}]));
  expect(style()?.justifyContent).toBeUndefined();
});

it('keeps native skeleton and loaded rows on the same 768-point boundary', () => {
  mockGtLg = true;
  render(<ApprovalListPage />);
  expect(screen.getByTestId('approval-page-container').dataset.padded).toBe(
    'false',
  );
  expect(screen.getAllByTestId('approval-skeleton-row')).toHaveLength(5);
  expect(mockNativeLayout).toBeDefined();

  for (const [width, tableLayout] of [
    [0, false],
    [767, false],
    [768, true],
    [767, false],
    [768, true],
  ] as const) {
    setWidth(width);
    expect(screen.getAllByTestId('approval-skeleton-row')).toHaveLength(
      tableLayout ? 6 : 5,
    );
    setPageInitialized(true);
    expect(screen.queryByTestId('approval-skeleton-row')).toBeNull();
    expect(mockApprovalProps.at(-1)?.tableLayout).toBe(tableLayout);
    setPageInitialized(false);
  }
});

it('updates initialized native rows when the measured container shrinks and grows', () => {
  mockInitialized = true;
  render(<ApprovalListPage />);
  expect(mockApprovalProps.at(-1)?.tableLayout).toBe(false);
  for (const [width, expected] of [
    [767, false],
    [768, true],
    [767, false],
  ] as const) {
    setWidth(width);
    expect(mockApprovalProps.at(-1)?.tableLayout).toBe(expected);
  }
});

it.each([false, true])(
  'preserves the Web gtLg=%s layout without native measurement',
  (gtLg) => {
    mockIsNative = false;
    mockGtLg = gtLg;
    render(<ApprovalListPage />);
    expect(mockNativeLayout).toBeUndefined();
    expect(screen.getAllByTestId('approval-skeleton-row')).toHaveLength(
      gtLg ? 6 : 5,
    );
    setPageInitialized(true);
    expect(mockApprovalProps.at(-1)?.tableLayout).toBe(gtLg);
  },
);

it('shows the segment only with delegations and switches the active list', () => {
  mockIsNative = false;
  mockGtLg = true;
  mockInitialized = true;
  render(<ApprovalListPage />);
  expect(screen.queryByRole('button', { name: 'EIP-7702' })).toBeNull();
  act(() => mockSetDelegations([{ riskReason: 'Flagged' }]));
  fireEvent.click(screen.getByRole('button', { name: 'EIP-7702' }));
  expect(screen.getByTestId('delegation-list').getAttribute('data-table')).toBe(
    'true',
  );
  expect(screen.queryByTestId('approval-list')).toBeNull();
  act(() => mockSetDelegations([]));
  expect(screen.getByTestId('approval-list')).toBeTruthy();
  expect(screen.queryByTestId('delegation-list')).toBeNull();
});

it('marks a direct visit reviewed while the list is still loading', () => {
  render(<ApprovalListPage />);
  expect(mockMarkReviewed).toHaveBeenCalledWith({
    accountId: 'account',
    networkId: 'evm--1',
  });
  expect(screen.getAllByTestId('approval-skeleton-row')).toHaveLength(5);
});

it('opens the delegation list from an independently mounted compact header', () => {
  mockIsNative = false;
  mockInitialized = true;
  mockGtLg = true;
  render(<ApprovalListPage />);
  mockGtLg = false;
  act(() => mockSetDelegations([{ riskReason: 'Flagged' }]));
  expect(mockHeaderShown).toBe(true);
  const header = render(mockHeaderRight());
  const pill = header.getByTestId('approval-list-revoke-suggestion-pill');
  expect(pill.textContent).toContain('approval__risky_count__msg');
  fireEvent.click(pill);
  expect(screen.getByTestId('delegation-list')).toBeTruthy();
  header.rerender(mockHeaderRight());
  expect(
    screen.queryByTestId('approval-list-revoke-suggestion-pill'),
  ).toBeNull();
});

it.each([true, false])(
  'ignores stale data and loading updates across a network switch (old finishes first: %s)',
  async (oldFirst) => {
    let finishOld!: (data: object) => void;
    let finishNew!: (data: object) => void;
    mockFetchAccountApprovals
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishNew = resolve;
          }),
      );
    render(<ApprovalListPage />);
    const oldRequest = mockFetchList();
    mockNetworkId = 'evm--10';
    setWidth(600);
    const newRequest = mockFetchList();
    const oldData = {
      contractApprovals: ['old'],
      delegations: ['old'],
      tokenMap: {},
      contractMap: {},
    };
    const newData = {
      contractApprovals: ['new'],
      delegations: ['new'],
      tokenMap: {},
      contractMap: {},
    };
    const actions = mockActions.current;
    actions.updateApprovalList.mockClear();
    actions.updateApprovalListState.mockClear();
    if (oldFirst) {
      finishOld(oldData);
      await oldRequest;
      expect(actions.updateApprovalListState).not.toHaveBeenCalled();
    }
    finishNew(newData);
    await newRequest;
    if (!oldFirst) {
      finishOld(oldData);
      await oldRequest;
    }
    expect(actions.updateApprovalList.mock.calls).toEqual([
      [{ data: ['new'], delegations: ['new'] }],
    ]);
    expect(actions.updateApprovalListState.mock.calls).toEqual([
      [{ isRefreshing: false, initialized: true }],
    ]);
  },
);
