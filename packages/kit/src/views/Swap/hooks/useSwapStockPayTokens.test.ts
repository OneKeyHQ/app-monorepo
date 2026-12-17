/** @jest-environment jsdom */

import { createElement } from 'react';
import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore } from 'jotai';

import { ProviderJotaiContextSwap } from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type {
  ISpeedSwapConfig,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapStockPayTokens } from './useSwapStockPayTokens';

import type { IAccountSelectorActiveAccountInfo } from '../../../states/jotai/contexts/accountSelector';

const stockNetwork = 'evm--56';
const usdc = {
  contractAddress: '0xusdc',
  decimals: 6,
  networkId: stockNetwork,
  speedSwapDefaultAmount: [],
  symbol: 'USDC',
} as IToken;
const mockGetNetworkAccount = jest.fn<
  Promise<INetworkAccount>,
  [{ deriveType?: string; networkId: string }]
>();
const mockFetchSwapTokenDetails = jest.fn<
  Promise<ISwapToken[]>,
  [{ accountAddress?: string }]
>();
let mockGlobalDeriveType = 'default';
let mockActiveAccount: IAccountSelectorActiveAccountInfo | undefined;

jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: null }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getNetworkAccount: (
        params: Parameters<typeof mockGetNetworkAccount>[0],
      ) => mockGetNetworkAccount(params),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: () => Promise.resolve(mockGlobalDeriveType),
    },
    serviceSwap: {
      fetchSwapTokenDetails: (
        params: Parameters<typeof mockFetchSwapTokenDetails>[0],
      ) => mockFetchSwapTokenDetails(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: mockActiveAccount }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () =>
  jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms')
  >('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms'),
);
jest.mock('./useSwapColdStartDisplayTokens', () => ({
  getSwapStockPayTokenDisplayFromGlobalSnapshot: () => undefined,
}));

function createAccount(id: string, networkId: string, address: string) {
  const account: INetworkAccount = {
    id,
    name: id,
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address,
    addressDetail: {
      isValid: true,
      networkId,
      address,
      baseAddress: address,
      normalizedAddress: address,
      displayAddress: address,
      allowEmptyAddress: false,
    },
  };
  return account;
}

function asIndexed(
  account: INetworkAccount,
  deriveType: IAccountSelectorActiveAccountInfo['deriveType'],
): IAccountSelectorActiveAccountInfo {
  return {
    ready: true,
    account,
    indexedAccount: {
      id: 'hd-pay--indexed-0',
    } as IAccountSelectorActiveAccountInfo['indexedAccount'],
    dbAccount: account,
    accountName: account.name,
    wallet: { id: 'hd-pay' } as IAccountSelectorActiveAccountInfo['wallet'],
    device: undefined,
    network: {
      id: account.addressDetail.networkId,
    } as IAccountSelectorActiveAccountInfo['network'],
    vaultSettings: undefined,
    deriveType,
    deriveInfoItems: [],
  };
}

function renderPayTokens() {
  const config = {
    provider: '',
    speedConfig: {
      spenderAddress: '',
      slippage: 0.5,
      defaultTokens: [usdc],
      defaultLimitTokens: [],
      swapMevNetConfig: [],
    },
    supportSpeedSwap: undefined,
    onlySupportCrossChain: false,
    onlySupportSingleChain: false,
    speedDefaultSelectToken: undefined,
  } as unknown as ISpeedSwapConfig;
  const stockSpeedConfig = { networkId: stockNetwork, config };
  const manualStockPayTokenKeyRef = { current: '' };
  const store = createStore();
  return renderHook(
    () =>
      useSwapStockPayTokens({
        currentStockTokenKey: 'evm--56:0xstock',
        manualStockPayTokenKeyRef,
        selectPayToken: jest.fn(),
        stockNetworkId: stockNetwork,
        stockSpeedConfig,
        syncPayTokenDetail: jest.fn(),
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(ProviderJotaiContextSwap, { store }, children),
    },
  );
}

describe('useSwapStockPayTokens', () => {
  const defaultAccount = createAccount(
    'hd-pay--0',
    stockNetwork,
    '0x00000000000000000000000000000000000000a1',
  );
  const ledgerAccount = createAccount(
    'hd-pay--ledger-0',
    stockNetwork,
    '0x00000000000000000000000000000000000000b2',
  );
  const balanceByAddress = new Map<string, Promise<ISwapToken[]>>();

  beforeEach(() => {
    mockGlobalDeriveType = 'default';
    mockActiveAccount = asIndexed(defaultAccount, 'default');
    mockGetNetworkAccount.mockReset();
    mockFetchSwapTokenDetails
      .mockReset()
      .mockImplementation(
        ({ accountAddress }) =>
          balanceByAddress.get(accountAddress ?? '') ?? new Promise(() => {}),
      );
    balanceByAddress.set(
      defaultAccount.address,
      Promise.resolve([{ ...usdc, balanceParsed: '12.5' } as ISwapToken]),
    );
  });

  afterEach(() => {
    balanceByAddress.clear();
  });

  it('keeps the balances when a funding modal switches the shared account to another chain', async () => {
    const { result, rerender } = renderPayTokens();
    await waitFor(() => {
      expect(result.current.payTokens[0]?.balanceParsed).toBe('12.5');
    });

    mockGetNetworkAccount.mockReturnValue(new Promise(() => {}));
    mockActiveAccount = asIndexed(
      { ...createAccount('hd-pay--btc', 'btc--0', 'bc1ptest'), impl: 'btc' },
      'BIP86',
    );
    rerender();
    act(() => {
      appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
        networkImpl: 'btc',
      });
    });

    expect(result.current.payTokens[0]?.balanceParsed).toBe('12.5');
    expect(result.current.payTokenOptionsLoading).toBe(false);
  });

  it("drops the previous address's balances when the pay network derive type changes", async () => {
    let resolveLedgerBalance: (tokens: ISwapToken[]) => void = () => {};
    balanceByAddress.set(
      ledgerAccount.address,
      new Promise((resolve) => {
        resolveLedgerBalance = resolve;
      }),
    );
    const { result, rerender } = renderPayTokens();
    await waitFor(() => {
      expect(result.current.payTokens[0]?.balanceParsed).toBe('12.5');
    });

    mockGlobalDeriveType = 'ledgerLive';
    mockActiveAccount = asIndexed(ledgerAccount, 'ledgerLive');
    rerender();
    act(() => {
      appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
        networkImpl: 'evm',
      });
    });

    expect(
      result.current.payTokens.map((token) => token.balanceParsed),
    ).not.toContain('12.5');
    expect(result.current.payTokenOptionsLoading).toBe(true);

    await act(async () => {
      resolveLedgerBalance([{ ...usdc, balanceParsed: '3' } as ISwapToken]);
    });
    await waitFor(() => {
      expect(result.current.payTokens[0]?.balanceParsed).toBe('3');
    });
    expect(result.current.payTokenOptionsLoading).toBe(false);
  });

  it('looks the balances up again for the new derived account while a funding modal holds the selector', async () => {
    balanceByAddress.set(
      ledgerAccount.address,
      Promise.resolve([{ ...usdc, balanceParsed: '3' } as ISwapToken]),
    );
    mockGetNetworkAccount.mockImplementation(({ deriveType }) =>
      deriveType === 'ledgerLive'
        ? Promise.resolve(ledgerAccount)
        : Promise.resolve(defaultAccount),
    );
    const { result, rerender } = renderPayTokens();
    await waitFor(() => {
      expect(result.current.payTokens[0]?.balanceParsed).toBe('12.5');
    });
    mockActiveAccount = asIndexed(
      { ...createAccount('hd-pay--btc', 'btc--0', 'bc1ptest'), impl: 'btc' },
      'BIP86',
    );
    rerender();

    mockGlobalDeriveType = 'ledgerLive';
    act(() => {
      appEventBus.emit(EAppEventBusNames.GlobalDeriveTypeUpdate, {
        networkImpl: 'evm',
      });
    });

    await waitFor(() => {
      expect(result.current.payTokens[0]?.balanceParsed).toBe('3');
    });
    expect(result.current.payTokenOptionsLoading).toBe(false);
  });
});
