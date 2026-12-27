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
  default: () => ({ pushModal: () => undefined }),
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
    serviceAccount: {},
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

// The Home table draws the button itself: the row only reports its state.
function renderRow({
  token = algoToken,
  swapNetworks,
  refreshSwapNetworks = jest.fn(async () => swapNetworks),
  aggregateMembers,
}: {
  token?: IAccountToken;
  swapNetworks?: ISwapNetwork[];
  refreshSwapNetworks?: () => Promise<ISwapNetwork[] | undefined>;
  // The networks a merged All Networks row holds; set with an aggregate token.
  aggregateMembers?: IAccountToken[];
}) {
  const handoff = jest.fn();
  const nativeActionState = jest.fn<void, [ITokenSwapActionState]>();
  const entryNetworks = buildEntryNetworks({
    swapNetworks,
    refreshSwapNetworks,
  });
  const readMembers = jest.fn(() =>
    (aggregateMembers ?? []).map((member) => ({ token: member })),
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
    <TokenSwapHandoffContext.Provider value={handoff}>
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
  return { getState, handoff, readMembers, refreshSwapNetworks };
}

const networkReason = `${ETranslations.swap_network_not_supported__msg}:${JSON.stringify(
  { network: 'Algorand' },
)}`;

describe('TokenActionsView', () => {
  beforeEach(() => {
    mockToast.mockClear();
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
