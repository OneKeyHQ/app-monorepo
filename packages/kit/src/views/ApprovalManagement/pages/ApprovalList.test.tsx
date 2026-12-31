/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen, waitFor } from '@testing-library/react';

import ApprovalList from './ApprovalList';

type IMockWallet = { id: string; deprecated?: boolean };

let mockRouteParams: {
  walletId: string;
  accountId: string;
  networkId: string;
  indexedAccountId?: string;
};
let mockWallets: IMockWallet[] = [];
const mockGetWallets = jest.fn<Promise<{ wallets: IMockWallet[] }>, unknown[]>(
  async () => ({ wallets: mockWallets }),
);
const mockFetchAccountApprovals = jest.fn<Promise<object>, unknown[]>(
  async () => ({
    contractApprovals: [],
    delegations: [],
    tokenMap: {},
    contractMap: {},
  }),
);
// By default the account can be asked on Ethereum only, as before TRON.
const mockDefaultQueryAccounts = async ({
  accountId,
}: {
  accountId: string;
}): Promise<Record<string, string>> =>
  accountId ? { 'evm--1': accountId } : {};
const mockGetApprovalQueryAccounts = jest.fn(mockDefaultQueryAccounts);
const mockGetAccountsByIndexedAccounts = jest.fn(
  async (_params: {
    indexedAccountIds: string[];
    networkId: string;
  }): Promise<{ accounts: { id: string }[] }> => ({
    accounts: [{ id: 'hd-1--allnetwork-0' }],
  }),
);
const mockActions = {
  current: {
    toggleIsBulkRevokeMode: jest.fn(),
    updateSearchKey: jest.fn(),
    updateSearchNetwork: jest.fn(),
    updateSelectedTokens: jest.fn(),
    updateIsBulkRevokeMode: jest.fn(),
    updateApprovalList: jest.fn(),
    updateTokenMap: jest.fn(),
    updateContractMap: jest.fn(),
    updateApprovalListState: jest.fn(),
  },
};
// Stable atom values: the page keys effects and callbacks on them.
const mockApprovalListAtom = [{ approvals: [], delegations: [] }];
const mockTokenMapAtom = [{ tokenMap: {} }];
const mockContractMapAtom = [{ contractMap: {} }];
// The object stays the same; a test sets its network before rendering.
const mockSearchNetworkAtom = [{ networkId: 'evm--1' }];
const mockSelectedTokensAtom = [{ selectedTokens: {} }];

jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    Button: Box,
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    ScrollView: Box,
    Stack: Box,
    Toast: { error: jest.fn() },
    XStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: jest.fn() }),
}));
jest.mock('@onekeyhq/shared/src/config/networkIds', () => ({
  getNetworkIdsMap: () => ({ onekeyall: 'onekeyall--0' }),
}));
jest.mock('@onekeyhq/shared/src/config/presetNetworks', () => ({
  getNetworksSupportBulkRevokeApproval: () => ({
    'evm--1': true,
    'evm--56': true,
    'tron--0x2b6653dc': true,
  }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { RefreshApprovalList: 'RefreshApprovalList' },
  appEventBus: { on: () => {}, off: () => {} },
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => {
  const others = new Set(['watching', 'imported', 'external']);
  return {
    __esModule: true,
    default: {
      isQrWallet: ({ walletId }: { walletId: string }) =>
        walletId.startsWith('qr-'),
      isOthersWallet: ({ walletId }: { walletId: string }) =>
        others.has(walletId),
      isWatchingWallet: ({ walletId }: { walletId: string }) =>
        walletId === 'watching',
      isImportedWallet: ({ walletId }: { walletId: string }) =>
        walletId === 'imported',
    },
  };
});
jest.mock('@onekeyhq/shared/src/utils/approvalUtils', () => ({
  __esModule: true,
  default: {
    checkIsSelectAllTokens: () => ({
      isSelectAllTokens: false,
      selectedCount: 0,
    }),
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isAllNetwork: ({ networkId }: { networkId: string }) =>
      networkId === 'onekeyall--0',
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getWallets: (...args: unknown[]) => mockGetWallets(...args),
      getAccountsByIndexedAccounts: (
        ...args: Parameters<typeof mockGetAccountsByIndexedAccounts>
      ) => mockGetAccountsByIndexedAccounts(...args),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: async () => 'default',
    },
    serviceApproval: {
      fetchAccountApprovals: (...args: unknown[]) =>
        mockFetchAccountApprovals(...args),
      getApprovalQueryAccounts: (
        ...args: Parameters<typeof mockGetApprovalQueryAccounts>
      ) => mockGetApprovalQueryAccounts(...args),
    },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  NetworkSelectorTriggerApproval: ({
    networkIds,
  }: {
    networkIds: string[];
  }) => <div data-testid="network-filter">{networkIds.join(' ')}</div>,
}));
jest.mock('../../../components/ApprovalListView', () => ({
  __esModule: true,
  default: () => <div data-testid="approval-list" />,
}));
jest.mock('../../../components/ApprovalListView/Eip7702DelegationList', () => ({
  __esModule: true,
  EApprovalListType: { TokenApprovals: 'token', Eip7702: 'eip7702' },
  ApprovalTypeSegment: () => null,
  default: () => null,
}));
jest.mock('../../../components/ApprovalListView/RevokeSuggestionPill', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock(
  '../../../components/ApprovalListView/useMarkApprovalsReviewed',
  () => ({
    useMarkApprovalsReviewed: () => {},
  }),
);
jest.mock('../../../hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (method: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = React.useState<unknown>(undefined);
      const methodRef = React.useRef(method);
      methodRef.current = method;
      React.useEffect(() => {
        let active = true;
        void methodRef.current().then((value) => {
          if (active) setResult(value);
        });
        return () => {
          active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      const run = React.useCallback(() => methodRef.current(), []);
      return { result, run };
    },
  };
});
jest.mock('../../../states/jotai/contexts/approvalList', () => ({
  ProviderJotaiContextApprovalList: ({ children }: { children: ReactNode }) =>
    children,
  useApprovalListActions: () => mockActions,
  useApprovalListAtom: () => mockApprovalListAtom,
  useContractMapAtom: () => mockContractMapAtom,
  useIsBulkRevokeModeAtom: () => [false],
  useSearchNetworkAtom: () => mockSearchNetworkAtom,
  useSelectedTokensAtom: () => mockSelectedTokensAtom,
  useTokenMapAtom: () => mockTokenMapAtom,
}));
jest.mock(
  '../../AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/EmptyView',
  () => ({
    EmptyNoWalletView: () => <div data-testid="no-wallet" />,
  }),
);
jest.mock('../components/ApprovalActions', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../hooks/useBulkRevoke', () => ({
  useBulkRevoke: () => ({
    navigationToBulkRevokeProcess: jest.fn(),
    isBuildingRevokeTxs: false,
  }),
}));

function openFor(walletId: string, wallets: IMockWallet[]) {
  mockWallets = wallets;
  mockRouteParams = {
    walletId,
    accountId: walletId ? `${walletId}--m/44'/60'/0'/0/0` : '',
    networkId: 'evm--1',
  };
  return render(<ApprovalList />);
}

beforeEach(() => {
  mockGetWallets.mockClear();
  mockFetchAccountApprovals.mockClear();
  mockGetApprovalQueryAccounts.mockReset();
  mockGetApprovalQueryAccounts.mockImplementation(mockDefaultQueryAccounts);
  mockGetAccountsByIndexedAccounts.mockClear();
  mockActions.current.updateApprovalList.mockClear();
  mockSearchNetworkAtom[0].networkId = 'evm--1';
});

// The modal used to count wallets with the Prime bulk-tool filter, which drops
// QR and singleton wallets, so their accounts got the "No wallet" guide and no
// approval request (OK-68150).
it.each([
  ['a QR wallet', 'qr-device-1'],
  ['an external wallet', 'external'],
  ['a watch-only wallet', 'watching'],
  ['an HD wallet', 'hd-1'],
])('lists approvals when the only wallet is %s', async (_label, walletId) => {
  openFor(walletId, [{ id: walletId }]);

  await waitFor(() =>
    expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: `${walletId}--m/44'/60'/0'/0/0`,
        networkId: 'evm--1',
      }),
    ),
  );
  expect(screen.getByTestId('approval-list')).toBeTruthy();
  expect(screen.queryByTestId('no-wallet')).toBeNull();
});

it.each([
  ['there is no wallet', '', []],
  ['the only wallet is deprecated', 'hd-1', [{ id: 'hd-1', deprecated: true }]],
])(
  'guides to wallet creation without requesting approvals when %s',
  async (_label, walletId, wallets) => {
    openFor(walletId, wallets);

    expect(await screen.findByTestId('no-wallet')).toBeTruthy();
    expect(screen.queryByTestId('approval-list')).toBeNull();
    expect(mockFetchAccountApprovals).not.toHaveBeenCalled();
  },
);

// getWallets drops a non-backed-up HD wallet, so it is missing from the list
// while other wallets on the device remain. Those must not open the list for
// its account.
it.each([
  ['a watch-only wallet', [{ id: 'watching' }]],
  ['a backed-up HD wallet', [{ id: 'hd-2' }]],
  ['a QR wallet', [{ id: 'qr-device-1' }]],
])(
  'keeps a non-backed-up HD wallet out when the device also has %s',
  async (_label, wallets) => {
    openFor('hd-1', wallets);

    expect(await screen.findByTestId('no-wallet')).toBeTruthy();
    expect(screen.queryByTestId('approval-list')).toBeNull();
    expect(mockFetchAccountApprovals).not.toHaveBeenCalled();
  },
);

it('lists approvals for the opened wallet when other wallets exist too', async () => {
  openFor('qr-device-1', [{ id: 'hd-2' }, { id: 'qr-device-1' }]);

  await waitFor(() =>
    expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: `qr-device-1--m/44'/60'/0'/0/0`,
      }),
    ),
  );
  expect(screen.queryByTestId('no-wallet')).toBeNull();
});

it('asks for wallets without the un-backed-up HD ones', async () => {
  openFor('', []);

  await screen.findByTestId('no-wallet');
  expect(mockGetWallets).toHaveBeenCalledWith({
    ignoreEmptySingletonWalletAccounts: true,
    ignoreNonBackedUpWallets: true,
  });
});

const ALL_NETWORKS = 'onekeyall--0';
const ETH = 'evm--1';
const BSC = 'evm--56';
const TRON = 'tron--0x2b6653dc';
const HD_EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";
const HD_TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";

function open({
  walletId,
  accountId,
  networkId,
  indexedAccountId,
  searchNetworkId = networkId,
}: {
  walletId: string;
  accountId: string;
  networkId: string;
  indexedAccountId?: string;
  searchNetworkId?: string;
}) {
  mockWallets = [{ id: walletId }];
  mockRouteParams = { walletId, accountId, networkId, indexedAccountId };
  mockSearchNetworkAtom[0].networkId = searchNetworkId;
  return render(<ApprovalList />);
}

const offeredNetworks = () =>
  screen.getByTestId('network-filter').textContent?.split(' ');

// The filter used to offer every network that lists approvals and the request
// fell back to the opened account, so a TRON address was asked for EVM
// approvals and an EVM one for TRON approvals.
describe('network filter', () => {
  it('offers a watch-only TRON account TRON only', async () => {
    mockGetApprovalQueryAccounts.mockResolvedValue({ [TRON]: 'watching--trx' });

    open({ walletId: 'watching', accountId: 'watching--trx', networkId: TRON });

    await waitFor(() =>
      expect(offeredNetworks()).toEqual([ALL_NETWORKS, TRON]),
    );
    expect(mockGetApprovalQueryAccounts).toHaveBeenCalledWith({
      accountId: 'watching--trx',
      indexedAccountId: undefined,
    });
    await waitFor(() =>
      expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'watching--trx',
          networkId: TRON,
        }),
      ),
    );
  });

  it('offers an imported EVM account the EVM networks only', async () => {
    mockGetApprovalQueryAccounts.mockResolvedValue({
      [ETH]: 'imported--evm',
      [BSC]: 'imported--evm',
    });

    open({ walletId: 'imported', accountId: 'imported--evm', networkId: ETH });

    await waitFor(() =>
      expect(offeredNetworks()).toEqual([ALL_NETWORKS, ETH, BSC]),
    );
  });

  it('offers an HD account only the networks it has an address on', async () => {
    mockGetApprovalQueryAccounts.mockResolvedValue({
      [ETH]: HD_EVM_ACCOUNT,
      [BSC]: HD_EVM_ACCOUNT,
    });

    open({
      walletId: 'hd-1',
      accountId: HD_EVM_ACCOUNT,
      networkId: ETH,
      indexedAccountId: 'hd-1--0',
    });

    await waitFor(() =>
      expect(offeredNetworks()).toEqual([ALL_NETWORKS, ETH, BSC]),
    );
    expect(mockGetApprovalQueryAccounts).toHaveBeenCalledWith({
      accountId: HD_EVM_ACCOUNT,
      indexedAccountId: 'hd-1--0',
    });
  });

  it('keeps every network in until the account networks are known', async () => {
    const pending: ((value: Record<string, string>) => void)[] = [];
    mockGetApprovalQueryAccounts.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );

    open({ walletId: 'watching', accountId: 'watching--trx', networkId: TRON });

    // Dropping TRON here would make the trigger reset the selection.
    expect(offeredNetworks()).toEqual([ALL_NETWORKS, ETH, BSC, TRON]);
    expect(mockFetchAccountApprovals).not.toHaveBeenCalled();

    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    await act(async () => {
      pending.forEach((resolve) => resolve({ [TRON]: 'watching--trx' }));
    });

    await waitFor(() =>
      expect(offeredNetworks()).toEqual([ALL_NETWORKS, TRON]),
    );
  });
});

describe('account asked for a network', () => {
  it('asks with the account of the selected network, not the opened one', async () => {
    mockGetApprovalQueryAccounts.mockResolvedValue({
      [ETH]: HD_EVM_ACCOUNT,
      [TRON]: HD_TRON_ACCOUNT,
    });

    open({
      walletId: 'hd-1',
      accountId: HD_EVM_ACCOUNT,
      networkId: ETH,
      indexedAccountId: 'hd-1--0',
      searchNetworkId: TRON,
    });

    await waitFor(() =>
      expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: HD_TRON_ACCOUNT,
          networkId: TRON,
        }),
      ),
    );
    expect(mockFetchAccountApprovals).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountId: HD_EVM_ACCOUNT, networkId: TRON }),
    );
  });

  it.each([
    [
      'an HD account without a TRON address',
      {
        walletId: 'hd-1',
        accountId: HD_EVM_ACCOUNT,
        indexedAccountId: 'hd-1--0',
      },
    ],
    [
      'an imported EVM account',
      { walletId: 'imported', accountId: 'imported--evm' },
    ],
  ])(
    'requests no TRON approvals for %s and shows an empty list',
    async (_label, account) => {
      mockGetApprovalQueryAccounts.mockResolvedValue({
        [ETH]: account.accountId,
      });

      open({ ...account, networkId: ETH, searchNetworkId: TRON });

      await waitFor(() =>
        expect(mockActions.current.updateApprovalList).toHaveBeenCalledWith({
          data: [],
          delegations: [],
        }),
      );
      expect(mockFetchAccountApprovals).not.toHaveBeenCalledWith(
        expect.objectContaining({ networkId: TRON }),
      );
      // The delegations of the opened account still come from its own network.
      expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: account.accountId,
          networkId: ETH,
        }),
      );
    },
  );

  it('sends no request when the opened account has no address on its own network', async () => {
    mockGetApprovalQueryAccounts.mockResolvedValue({});

    open({ walletId: 'watching', accountId: 'watching--trx', networkId: ETH });

    await waitFor(() =>
      expect(mockActions.current.updateApprovalList).toHaveBeenCalledWith({
        data: [],
        delegations: undefined,
      }),
    );
    expect(mockFetchAccountApprovals).not.toHaveBeenCalled();
  });

  it('asks All Networks with the standalone account itself', async () => {
    open({
      walletId: 'watching',
      accountId: 'watching--trx',
      networkId: ALL_NETWORKS,
    });

    await waitFor(() =>
      expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'watching--trx',
          networkId: ALL_NETWORKS,
        }),
      ),
    );
    expect(mockFetchAccountApprovals).toHaveBeenCalledTimes(1);
  });

  it('asks All Networks with the all-network account of an HD account', async () => {
    open({
      walletId: 'hd-1',
      accountId: HD_EVM_ACCOUNT,
      networkId: ALL_NETWORKS,
      indexedAccountId: 'hd-1--0',
    });

    await waitFor(() =>
      expect(mockFetchAccountApprovals).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'hd-1--allnetwork-0',
          networkId: ALL_NETWORKS,
          indexedAccountId: 'hd-1--0',
        }),
      ),
    );
    expect(mockGetAccountsByIndexedAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
        indexedAccountIds: ['hd-1--0'],
        networkId: ALL_NETWORKS,
      }),
    );
  });
});
