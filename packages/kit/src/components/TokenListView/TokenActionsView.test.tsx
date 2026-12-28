/** @jest-environment jsdom */

import type { ContextType } from 'react';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ARC_NETWORK_ID } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import TokenActionsView from './TokenActionsView';
import {
  HomeAggregateSwapContext,
  HomeSwapNetworksContext,
  TokenListViewContext,
  TokenSwapHandoffContext,
} from './TokenListViewContext';

import type { ITokenSwapActionState } from './TokenActionsView';
import type { ITokenListViewContextValue } from './TokenListViewContext';
import type { ISwapEntryNetworks } from '../../hooks/useSwapEntryNetworks';

const mockPushModal = jest.fn<void, [string, unknown]>();
const fundedBtcAccount = { account: { id: 'funded-btc' }, deriveType: 'BIP84' };
const mockResolveAccount = jest.fn<Promise<typeof fundedBtcAccount>, []>();
const mockToast = jest.fn<void, [{ title: string }]>();
let mockNetwork = { id: 'algo--4160', name: 'Algorand', logoURI: '' };

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id}:${JSON.stringify(values)}` : id,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: () => null,
  Toast: {
    message: (props: { title: string }) => {
      mockToast(props);
    },
  },
  XStack: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: { walletActions: { actionTrade: () => undefined } },
  },
}));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: { checkSupportSwap: async () => ({}) },
    serviceAccount: {
      getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes: async () => ({
        networkAccounts: [await mockResolveAccount()],
      }),
    },
  },
}));
jest.mock('../../hooks/useAccountData', () => ({
  useAccountData: () => ({
    account: { id: 'account-1' },
    network: mockNetwork,
    deriveType: 'default',
  }),
}));
jest.mock('../../hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('../../states/jotai/contexts/accountSelector', () => {
  const activeAccount = {
    ready: true,
    wallet: { id: 'hd-1', type: 'hd' },
    indexedAccount: { id: 'hd-1--0' },
    account: { id: 'account-1' },
    network: { id: 'algo--4160', logoURI: '' },
  };
  return { useActiveAccount: () => ({ activeAccount }) };
});
jest.mock(
  '../../states/jotai/contexts/tokenList/cells/useAggregateSubTokenFiatMap',
  () => ({ useAggregateSubTokenFiat: () => undefined }),
);
jest.mock('../../views/Swap/hooks/resolveSwapNetworkAccount', () => ({
  resolveSwapNetworkAccount: async () => ({ account: undefined }),
}));
jest.mock('./useTokenFiatField', () => ({
  useTokenBalanceMultiplier: () => undefined,
}));

const ethereum: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  logoURI: '',
  supportSingleSwap: true,
};
const algorand: ISwapNetwork = {
  networkId: 'algo--4160',
  name: 'Algorand',
  symbol: 'ALGO',
  logoURI: '',
  supportCrossChainSwap: true,
};
const arc: ISwapNetwork = {
  networkId: ARC_NETWORK_ID,
  name: 'Arc',
  symbol: 'USDC',
  logoURI: '',
  supportSingleSwap: true,
};
const algoToken: IAccountToken = {
  $key: 'algo--4160_native',
  address: '',
  decimals: 6,
  isNative: true,
  name: 'Algorand',
  networkId: 'algo--4160',
  accountId: 'account-1',
  symbol: 'ALGO',
};

const usdcRow: IAccountToken = {
  $key: 'aggregate_USDC',
  address: 'aggregate_USDC',
  decimals: 6,
  isNative: false,
  isAggregateToken: true,
  name: 'USD Coin',
  networkId: 'aggregate--0',
  accountId: 'account-1',
  symbol: 'USDC',
};
const algoUsdc: IAccountToken = {
  $key: 'algo--4160_31566704',
  address: '31566704',
  decimals: 6,
  isNative: false,
  name: 'USD Coin',
  networkId: 'algo--4160',
  networkName: 'Algorand',
  accountId: 'account-1',
  symbol: 'USDC',
};
const ethUsdc: IAccountToken = {
  ...algoUsdc,
  $key: 'evm--1_0xa0b8',
  address: '0xa0b8',
  networkId: 'evm--1',
  networkName: 'Ethereum',
};

// Built outside the render call so the context values are not constructed in
// JSX.
const buildEntryNetworks = (value: ISwapEntryNetworks) => value;
const buildAggregateSwap = (
  value: ContextType<typeof HomeAggregateSwapContext>,
) => value;
const buildListContext = (value: ITokenListViewContextValue) => value;

function createHandoff() {
  let current: AbortController | undefined;
  return {
    onSwap: jest.fn(),
    beginSelection: () => {
      current?.abort();
      current = new AbortController();
      return current.signal;
    },
  };
}

// The Home table draws the button itself: the row only reports its state.
function renderRow({
  token = algoToken,
  handoff = createHandoff(),
  selection = handoff,
  swapNetworks,
  refreshSwapNetworks = jest.fn(async () => swapNetworks),
  aggregateMembers,
}: {
  token?: IAccountToken;
  handoff?: ReturnType<typeof createHandoff>;
  selection?: ContextType<typeof TokenSwapHandoffContext>;
  swapNetworks?: ISwapNetwork[];
  refreshSwapNetworks?: () => Promise<ISwapNetwork[] | undefined>;
  // The networks a merged All Networks row holds; set with an aggregate token.
  aggregateMembers?: IAccountToken[];
}) {
  const nativeActionState = jest.fn<void, [ITokenSwapActionState]>();
  const entryNetworks = buildEntryNetworks({
    swapNetworks,
    refreshSwapNetworks,
  });
  const readMembers = jest.fn(() =>
    (aggregateMembers ?? []).map((member) => ({
      token: member,
      balanceParsed: '1',
    })),
  );
  const aggregateSwap = buildAggregateSwap(
    aggregateMembers ? { readMembers, beginSelection: () => () => true } : null,
  );
  const listContext = buildListContext({
    ownedAggregateTokenListMap: aggregateMembers
      ? { [token.$key]: { tokens: aggregateMembers } }
      : {},
  });
  render(
    <TokenSwapHandoffContext.Provider value={selection}>
      <HomeSwapNetworksContext.Provider value={entryNetworks}>
        <HomeAggregateSwapContext.Provider value={aggregateSwap}>
          <TokenListViewContext.Provider value={listContext}>
            <TokenActionsView
              token={token}
              nativeActionState={nativeActionState}
            />
          </TokenListViewContext.Provider>
        </HomeAggregateSwapContext.Provider>
      </HomeSwapNetworksContext.Provider>
    </TokenSwapHandoffContext.Provider>,
  );
  const getState = () => {
    const state = nativeActionState.mock.lastCall?.[0];
    if (!state) throw new OneKeyLocalError('The row reported no Swap state');
    return state;
  };
  return {
    getState,
    handoff: handoff.onSwap,
    readMembers,
    refreshSwapNetworks,
  };
}

const networkReason = `${ETranslations.swap_network_not_supported__msg}:${JSON.stringify(
  { network: 'Algorand' },
)}`;

describe('TokenActionsView', () => {
  beforeEach(() => {
    mockToast.mockClear();
    mockPushModal.mockClear();
    mockResolveAccount.mockReset();
    mockNetwork = { id: 'algo--4160', name: 'Algorand', logoURI: '' };
  });

  it('disables Swap and says why on a network Swap does not support', () => {
    const { getState, handoff, refreshSwapNetworks } = renderRow({
      swapNetworks: [ethereum],
    });

    expect(getState()).toMatchObject({
      disabled: true,
      disabledReason: networkReason,
    });
    // The cached catalog is rechecked so a newly added network recovers.
    expect(refreshSwapNetworks).toHaveBeenCalledTimes(1);

    getState().onPress();
    expect(handoff).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('greys out a merged row when Swap lacks the only network it holds', () => {
    const { getState, readMembers, refreshSwapNetworks } = renderRow({
      token: usdcRow,
      aggregateMembers: [algoUsdc],
      swapNetworks: [ethereum],
    });

    expect(getState()).toMatchObject({
      disabled: true,
      disabledReason: networkReason,
    });
    expect(refreshSwapNetworks).toHaveBeenCalledTimes(1);

    getState().onPress();
    expect(readMembers).not.toHaveBeenCalled();
  });

  it('leaves a merged row to pick on press while a held network can trade', () => {
    const { getState, refreshSwapNetworks } = renderRow({
      token: usdcRow,
      aggregateMembers: [algoUsdc, ethUsdc],
      swapNetworks: [ethereum],
    });

    expect(getState()).toMatchObject({
      disabled: false,
      disabledReason: undefined,
    });
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
  });

  it('hands a token on a supported network to Swap without a check', () => {
    const { getState, handoff, refreshSwapNetworks } = renderRow({
      swapNetworks: [ethereum, algorand],
    });

    expect(getState()).toMatchObject({
      disabled: false,
      disabledReason: undefined,
    });
    getState().onPress();

    expect(handoff).toHaveBeenCalledTimes(1);
    expect(handoff.mock.calls[0][0]).toMatchObject({
      importNetworkId: 'algo--4160',
      importFromToken: { symbol: 'ALGO', networkId: 'algo--4160' },
    });
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
  });

  it('checks the network on press while the catalog is unknown', async () => {
    const { getState, handoff, refreshSwapNetworks } = renderRow({
      refreshSwapNetworks: jest.fn(async () => [ethereum]),
    });

    expect(getState()).toMatchObject({
      disabled: false,
      disabledReason: undefined,
    });
    await act(async () => {
      getState().onPress();
    });

    expect(refreshSwapNetworks).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith({ title: networkReason });
    expect(handoff).not.toHaveBeenCalled();
  });

  it.each(['first', 'last', 'unsupported', 'failed'])(
    'ignores a superseded network check that finishes %s',
    async (order) => {
      const older = Promise.withResolvers<ISwapNetwork[] | undefined>();
      const latest = Promise.withResolvers<ISwapNetwork[]>();
      const handoff = createHandoff();
      const first = renderRow({
        handoff,
        refreshSwapNetworks: () => older.promise,
      });
      const second = renderRow({
        handoff,
        token: algoUsdc,
        refreshSwapNetworks: () => latest.promise,
      });
      act(() => first.getState().onPress());
      act(() => second.getState().onPress());
      if (order === 'first') {
        await act(async () => older.resolve([algorand]));
        expect(handoff.onSwap).not.toHaveBeenCalled();
      }
      await act(async () => latest.resolve([algorand]));
      expect(handoff.onSwap).toHaveBeenCalledTimes(1);
      expect(handoff.onSwap.mock.calls[0][0]).toMatchObject({
        importFromToken: { symbol: 'USDC' },
      });
      if (order !== 'first') {
        await act(async () => {
          if (order === 'failed') older.resolve(undefined);
          else older.resolve(order === 'unsupported' ? [ethereum] : [algorand]);
        });
      }
      expect(mockToast).not.toHaveBeenCalled();
      expect(handoff.onSwap).toHaveBeenCalledTimes(1);
      expect(first.getState().disabled).toBe(false);
    },
  );

  it('can reselect a pending row without the first check clearing its new wait', async () => {
    const first = Promise.withResolvers<ISwapNetwork[]>();
    const retry = Promise.withResolvers<ISwapNetwork[]>();
    const handoff = createHandoff();
    const row = renderRow({
      handoff,
      refreshSwapNetworks: jest
        .fn()
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(retry.promise),
    });
    const other = renderRow({
      handoff,
      token: algoUsdc,
      swapNetworks: [algorand],
    });
    act(() => row.getState().onPress());
    expect(row.getState().disabled).toBe(true);
    act(() => other.getState().onPress());
    expect(row.getState().disabled).toBe(false);
    act(() => row.getState().onPress());
    await act(async () => first.resolve([algorand]));
    expect(row.getState().disabled).toBe(true);
    expect(handoff.onSwap).toHaveBeenCalledTimes(1);
    await act(async () => retry.resolve([algorand]));
    expect(row.getState().disabled).toBe(false);
    expect(handoff.onSwap).toHaveBeenCalledTimes(2);
    expect(handoff.onSwap.mock.calls[1][0]).toMatchObject({
      importFromToken: { symbol: 'ALGO' },
    });
  });

  it('opens only the last modal when two rows share a pending catalog', async () => {
    const check = Promise.withResolvers<ISwapNetwork[]>();
    const options = {
      selection: { beginSelection: createHandoff().beginSelection },
      refreshSwapNetworks: () => check.promise,
    };
    const first = renderRow(options);
    const second = renderRow({ ...options, token: algoUsdc });
    act(() => first.getState().onPress());
    act(() => second.getState().onPress());
    await act(async () => check.resolve([algorand]));
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockPushModal.mock.calls[0][1]).toMatchObject({
      params: { importFromToken: { symbol: 'USDC' } },
    });
    expect(mockToast).not.toHaveBeenCalled();
  });

  it.each(['catalog', 'account'])(
    'reselects an aggregate row while its first %s check is pending',
    async (step) => {
      const bitcoin: ISwapNetwork = {
        networkId: 'btc--0',
        name: 'Bitcoin',
        symbol: 'BTC',
        logoURI: '',
        supportCrossChainSwap: true,
      };
      const btc: IAccountToken = {
        $key: 'btc--0_native',
        address: '',
        decimals: 8,
        isNative: true,
        name: 'Bitcoin',
        networkId: bitcoin.networkId,
        accountId: fundedBtcAccount.account.id,
        symbol: 'BTC',
      };
      const catalog = Promise.withResolvers<ISwapNetwork[]>();
      const old = Promise.withResolvers<typeof fundedBtcAccount>();
      const latest = Promise.withResolvers<typeof fundedBtcAccount>();
      if (step === 'account')
        mockResolveAccount.mockReturnValueOnce(old.promise);
      mockResolveAccount.mockReturnValueOnce(latest.promise);
      const handoff = createHandoff();
      const aggregate = renderRow({
        handoff,
        token: {
          ...btc,
          $key: 'aggregate_BTC_',
          address: 'aggregate_BTC_',
          networkId: 'aggregate--0',
          isAggregateToken: true,
        },
        aggregateMembers: [btc],
        swapNetworks: step === 'account' ? [bitcoin] : undefined,
        refreshSwapNetworks: jest
          .fn()
          .mockReturnValueOnce(catalog.promise)
          .mockResolvedValue([bitcoin]),
      });
      const other = renderRow({ handoff, swapNetworks: [algorand] });
      await act(async () => {
        aggregate.getState().onPress();
      });
      expect(aggregate.getState().disabled).toBe(true);
      act(() => other.getState().onPress());
      expect(aggregate.getState().disabled).toBe(false);
      await act(async () => {
        aggregate.getState().onPress();
      });
      await act(async () => {
        if (step === 'account') old.resolve(fundedBtcAccount);
        else catalog.resolve([bitcoin]);
      });
      expect(aggregate.getState().disabled).toBe(true);
      expect(handoff.onSwap).toHaveBeenCalledTimes(1);
      expect(mockResolveAccount).toHaveBeenCalledTimes(
        step === 'account' ? 2 : 1,
      );
      await act(async () => latest.resolve(fundedBtcAccount));
      expect(aggregate.getState().disabled).toBe(false);
      expect(handoff.onSwap).toHaveBeenCalledTimes(2);
      expect(handoff.onSwap.mock.calls[1][0]).toMatchObject({
        importFromToken: { symbol: 'BTC', networkId: bitcoin.networkId },
        importFromAccount: {
          accountId: fundedBtcAccount.account.id,
          deriveType: fundedBtcAccount.deriveType,
        },
      });
      expect(mockToast).not.toHaveBeenCalled();
    },
  );

  it('leaves the decision to Swap when the press-time check fails', async () => {
    const { getState, handoff } = renderRow({
      refreshSwapNetworks: jest.fn(async () => undefined),
    });

    await act(async () => {
      getState().onPress();
    });

    expect(mockToast).not.toHaveBeenCalled();
    expect(handoff).toHaveBeenCalledTimes(1);
  });

  it('explains a token Swap cannot trade on a supported network', () => {
    mockNetwork = { id: ARC_NETWORK_ID, name: 'Arc', logoURI: '' };
    const { getState, refreshSwapNetworks } = renderRow({
      token: {
        ...algoToken,
        $key: `${ARC_NETWORK_ID}_native`,
        networkId: ARC_NETWORK_ID,
        symbol: 'USDC',
      },
      swapNetworks: [ethereum, arc],
    });

    expect(getState()).toMatchObject({
      disabled: true,
      disabledReason: ETranslations.swap_token_not_supported__msg,
    });
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
  });
});
