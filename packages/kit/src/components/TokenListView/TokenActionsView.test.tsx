/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ARC_NETWORK_ID } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import TokenActionsView from './TokenActionsView';
import {
  HomeSwapNetworksContext,
  TokenSwapHandoffContext,
} from './TokenListViewContext';

import type { ISwapEntryNetworks } from '../../hooks/useSwapEntryNetworks';

const mockToast = jest.fn<void, [{ title: string }]>();
const mockPushModal = jest.fn();
let mockNetwork = { id: 'algo--4160', name: 'Algorand', logoURI: '' };

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values ? `${id}:${JSON.stringify(values)}` : id,
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Button: ({
      children,
      testID,
      disabled,
      loading,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      disabled?: boolean;
      loading?: boolean;
      onPress?: () => void;
    }) =>
      React.createElement(
        'button',
        {
          'data-testid': testID,
          'data-loading': String(Boolean(loading)),
          disabled,
          onClick: onPress,
        },
        children,
      ),
    Toast: {
      message: (props: { title: string }) => {
        mockToast(props);
      },
    },
    Tooltip: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) =>
      React.createElement(
        'div',
        null,
        renderTrigger,
        React.createElement('div', { 'data-testid': 'tooltip' }, renderContent),
      ),
    XStack: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: (event: unknown) => void;
    }) =>
      React.createElement(
        'div',
        { 'data-testid': testID, onClick: onPress },
        children,
      ),
  };
});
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
jest.mock('../../views/Swap/hooks/useSwapAccount', () => ({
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

function buildEntryNetworks(value: ISwapEntryNetworks): ISwapEntryNetworks {
  return value;
}

function renderRow({
  token = algoToken,
  swapNetworks,
  refreshSwapNetworks = jest.fn(async () => swapNetworks),
}: {
  token?: IAccountToken;
  swapNetworks?: ISwapNetwork[];
  refreshSwapNetworks?: () => Promise<ISwapNetwork[] | undefined>;
}) {
  const confirmSwapNetworks = jest.fn();
  const handoff = jest.fn();
  const entryNetworks = buildEntryNetworks({
    swapNetworks,
    refreshSwapNetworks,
    confirmSwapNetworks,
  });
  render(
    <TokenSwapHandoffContext.Provider value={handoff}>
      <HomeSwapNetworksContext.Provider value={entryNetworks}>
        <TokenActionsView token={token} />
      </HomeSwapNetworksContext.Provider>
    </TokenSwapHandoffContext.Provider>,
  );
  return { confirmSwapNetworks, handoff, refreshSwapNetworks };
}

const networkReason = `${ETranslations.swap_network_not_supported__msg}:${JSON.stringify(
  { network: 'Algorand' },
)}`;

describe('TokenActionsView', () => {
  beforeEach(() => {
    mockToast.mockClear();
    mockPushModal.mockClear();
    mockNetwork = { id: 'algo--4160', name: 'Algorand', logoURI: '' };
  });

  it('disables Swap and says why on a network Swap does not support', () => {
    const { confirmSwapNetworks, handoff, refreshSwapNetworks } = renderRow({
      swapNetworks: [ethereum],
    });

    expect(screen.getByTestId('token-actions-swap-btn')).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByTestId('tooltip').textContent).toBe(networkReason);
    // The cached catalog is rechecked so a newly added network recovers.
    expect(confirmSwapNetworks).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('token-actions-swap-disabled-reason'));
    expect(handoff).not.toHaveBeenCalled();
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
  });

  it('gives the native list the reason instead of rendering a button', () => {
    const nativeActionState = jest.fn();
    const entryNetworks = buildEntryNetworks({
      swapNetworks: [ethereum],
      refreshSwapNetworks: async () => [ethereum],
      confirmSwapNetworks: () => {},
    });
    render(
      <HomeSwapNetworksContext.Provider value={entryNetworks}>
        <TokenActionsView
          token={algoToken}
          nativeActionState={nativeActionState}
        />
      </HomeSwapNetworksContext.Provider>,
    );

    expect(screen.queryByTestId('token-actions-swap-btn')).toBeNull();
    expect(nativeActionState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        disabled: true,
        disabledReason: networkReason,
      }),
    );
  });

  it('hands a token on a supported network to Swap without a check', () => {
    const { confirmSwapNetworks, handoff, refreshSwapNetworks } = renderRow({
      swapNetworks: [ethereum, algorand],
    });

    expect(screen.queryByTestId('tooltip')).toBeNull();
    fireEvent.click(screen.getByTestId('token-actions-swap-btn'));

    expect(handoff).toHaveBeenCalledTimes(1);
    expect(handoff.mock.calls[0][0]).toMatchObject({
      importNetworkId: 'algo--4160',
      importFromToken: { symbol: 'ALGO', networkId: 'algo--4160' },
    });
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
    expect(confirmSwapNetworks).not.toHaveBeenCalled();
  });

  it('checks the network on press while the catalog is unknown', async () => {
    const { handoff, refreshSwapNetworks } = renderRow({
      refreshSwapNetworks: jest.fn(async () => [ethereum]),
    });

    const button = screen.getByTestId('token-actions-swap-btn');
    expect(button).toHaveProperty('disabled', false);
    expect(screen.queryByTestId('tooltip')).toBeNull();
    await act(async () => {
      fireEvent.click(button);
    });

    expect(refreshSwapNetworks).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledWith({ title: networkReason });
    expect(handoff).not.toHaveBeenCalled();
  });

  it('leaves the decision to Swap when the press-time check fails', async () => {
    const { handoff } = renderRow({
      refreshSwapNetworks: jest.fn(async () => undefined),
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('token-actions-swap-btn'));
    });

    expect(mockToast).not.toHaveBeenCalled();
    expect(handoff).toHaveBeenCalledTimes(1);
  });

  it('explains a token Swap cannot trade on a supported network', () => {
    mockNetwork = { id: ARC_NETWORK_ID, name: 'Arc', logoURI: '' };
    const { confirmSwapNetworks } = renderRow({
      token: {
        ...algoToken,
        $key: `${ARC_NETWORK_ID}_native`,
        networkId: ARC_NETWORK_ID,
        symbol: 'USDC',
      },
      swapNetworks: [ethereum, arc],
    });

    expect(screen.getByTestId('token-actions-swap-btn')).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByTestId('tooltip').textContent).toBe(
      ETranslations.swap_token_not_supported__msg,
    );
    expect(confirmSwapNetworks).not.toHaveBeenCalled();
  });
});
