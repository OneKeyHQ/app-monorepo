import { act, renderHook } from '@testing-library/react-native';

import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import {
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { shouldKeepSwapQuoteAliveOnFocusLoss } from '../utils/swapProviderSelectRoute';

import {
  isSwapProTokenBalanceRequestCurrent,
  isSwapProTradeStateOwner,
  useSwapProTokenSearch,
} from './useSwapPro';
import { isSwapQuoteTabEffectivelyVisible } from './useSwapQuote';

jest.mock('../../../background/instance/backgroundApiProxy', () => {
  const universalSearchOfV2MarketToken = jest.fn();
  (
    globalThis as unknown as {
      __swapProSearchMock: typeof universalSearchOfV2MarketToken;
    }
  ).__swapProSearchMock = universalSearchOfV2MarketToken;
  return {
    __esModule: true,
    default: {
      serviceUniversalSearch: { universalSearchOfV2MarketToken },
    },
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
}));

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));

jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));

jest.mock('../../Market/hooks', () => ({
  useMarketBasicConfig: jest.fn(),
}));

jest.mock(
  '../../Market/MarketDetailV2/components/InformationTabs/components/TransactionsHistory/hooks/useTransactionsWebSocket',
  () => ({
    useTransactionsWebSocket: jest.fn(),
  }),
);

jest.mock(
  '../../Market/MarketDetailV2/components/SwapPanel/hooks/useSpeedSwapInit',
  () => ({
    useSpeedSwapInit: jest.fn(),
  }),
);

jest.mock(
  '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType',
  () => ({
    ESwapDirection: {
      BUY: 'BUY',
      SELL: 'SELL',
    },
  }),
);

jest.mock('./useSwapAccount', () => ({
  useSwapAddressInfo: jest.fn(),
}));

jest.mock('./useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: jest.fn(),
}));

const accountIdentity = {
  requestId: 2,
  currentRequestId: 2,
  requestedAccountId: 'account-1',
  requestedAccountAddress: '0xaccount1',
  currentAccountId: 'account-1',
  currentAccountAddress: '0xaccount1',
};

const token = {
  networkId: 'evm--1',
  contractAddress: '0xtoken1',
} as ISwapToken;

const swapProSearchMock = (
  globalThis as unknown as {
    __swapProSearchMock: jest.Mock;
  }
).__swapProSearchMock;

describe('Swap quote lifecycle visibility', () => {
  it('keeps quotes alive while a lazy provider picker is still a nested navigation target', () => {
    expect(
      shouldKeepSwapQuoteAliveOnFocusLoss('SwapModal', {
        index: 1,
        routes: [
          { name: 'main' },
          {
            name: 'modal',
            params: {
              screen: 'SwapModal',
              params: { screen: EModalSwapRoutes.SwapProviderSelect },
            },
          },
        ],
      }),
    ).toBe(true);
  });

  it('uses the active nested route over an older provider picker target', () => {
    expect(
      shouldKeepSwapQuoteAliveOnFocusLoss('SwapHistoryList', {
        index: 0,
        routes: [
          {
            name: 'SwapModal',
            params: { screen: EModalSwapRoutes.SwapProviderSelect },
            state: {
              index: 1,
              routes: [
                { name: EModalSwapRoutes.SwapProviderSelect },
                { name: 'SwapHistoryList' },
              ],
            },
          },
        ],
      }),
    ).toBe(false);
  });

  it('keeps modal quoting alive while the provider picker is active', () => {
    expect(
      shouldKeepSwapQuoteAliveOnFocusLoss(EModalSwapRoutes.SwapProviderSelect),
    ).toBe(true);
    expect(
      shouldKeepSwapQuoteAliveOnFocusLoss(EModalSwapRoutes.SwapTokenSelect),
    ).toBe(false);
    expect(shouldKeepSwapQuoteAliveOnFocusLoss()).toBe(false);
  });

  it.each([
    {
      isFocus: true,
      isHiddenModel: false,
      expected: true,
    },
    {
      isFocus: true,
      isHiddenModel: true,
      expected: false,
    },
    {
      isFocus: false,
      isHiddenModel: false,
      expected: false,
    },
    {
      isFocus: false,
      isHiddenModel: true,
      expected: false,
    },
  ])(
    'returns $expected for focus=$isFocus and hidden=$isHiddenModel',
    ({ isFocus, isHiddenModel, expected }) => {
      expect(
        isSwapQuoteTabEffectivelyVisible({
          isFocus,
          isHiddenModel,
        }),
      ).toBe(expected);
    },
  );
});

describe('Swap Pro trade state ownership', () => {
  it.each<readonly [boolean, boolean, ESwapTabSwitchType]>([
    [false, false, ESwapTabSwitchType.BRIDGE],
    [false, false, ESwapTabSwitchType.LIMIT],
    [true, true, ESwapTabSwitchType.LIMIT],
    [true, false, ESwapTabSwitchType.STOCK],
  ])(
    'returns %s for native=%s type=%s',
    (expected, isNative, swapTypeSwitch) => {
      expect(isSwapProTradeStateOwner({ isNative, swapTypeSwitch })).toBe(
        expected,
      );
    },
  );
});

describe('Swap Pro token balance request identity', () => {
  it('accepts a response while account, network, and token are unchanged', () => {
    expect(
      isSwapProTokenBalanceRequestCurrent({
        ...accountIdentity,
        requestedToken: token,
        currentToken: token,
      }),
    ).toBe(true);
  });

  it('rejects an older response after a newer same-identity request starts', () => {
    expect(
      isSwapProTokenBalanceRequestCurrent({
        ...accountIdentity,
        currentRequestId: accountIdentity.requestId + 1,
        requestedToken: token,
        currentToken: token,
      }),
    ).toBe(false);
  });

  it.each([
    {
      name: 'account id',
      currentAccountId: 'account-2',
      currentAccountAddress: '0xaccount1',
      currentToken: token,
    },
    {
      name: 'account address',
      currentAccountId: 'account-1',
      currentAccountAddress: '0xaccount2',
      currentToken: token,
    },
    {
      name: 'network',
      currentAccountId: 'account-1',
      currentAccountAddress: '0xaccount1',
      currentToken: {
        ...token,
        networkId: 'evm--137',
      } as ISwapToken,
    },
    {
      name: 'token contract',
      currentAccountId: 'account-1',
      currentAccountAddress: '0xaccount1',
      currentToken: {
        ...token,
        contractAddress: '0xtoken2',
      } as ISwapToken,
    },
  ])('rejects a response after the $name changes', (currentIdentity) => {
    expect(
      isSwapProTokenBalanceRequestCurrent({
        ...accountIdentity,
        requestedToken: token,
        ...currentIdentity,
      }),
    ).toBe(false);
  });
});

describe('Swap Pro token search', () => {
  const HEX_32 = `0x${'0'.repeat(63)}1`;

  beforeEach(() => {
    swapProSearchMock.mockReset();
  });

  it('settles an uncached failed search instead of keeping loading active', async () => {
    let rejectSearch: ((reason?: unknown) => void) | undefined;
    swapProSearchMock.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSearch = reject;
        }),
    );
    const consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const { result } = renderHook(() => useSwapProTokenSearch('btc'));

    expect(result.current.searchLoading).toBe(true);
    await act(async () => {
      rejectSearch?.(new Error('search failed'));
      await Promise.resolve();
    });

    expect(result.current.searchLoading).toBe(false);
    expect(result.current.searchTokenList).toEqual([]);
    consoleErrorSpy.mockRestore();
  });

  it.each<[string, string | undefined]>([
    ['ETH', 'evm--1'],
    ['SOL', 'sol--101'],
    ['All Networks', 'onekeyall--0'],
    ['unspecified network', undefined],
  ])(
    'does not auto-search 0x 32-byte hex on %s',
    async (_label, selectedNetworkId) => {
      const { result } = renderHook(() =>
        useSwapProTokenSearch(HEX_32, selectedNetworkId),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(swapProSearchMock).not.toHaveBeenCalled();
      expect(result.current.searchLoading).toBe(false);
      expect(result.current.searchTokenList).toEqual([]);
    },
  );

  it.each<[string, string, string]>([
    ['Aptos', 'aptos--1', HEX_32],
    ['Starknet', 'starknet--mainnet', HEX_32],
    ['CKB', 'nervos--mainnet', HEX_32],
    ['NEAR', 'near--0', HEX_32.slice(2)],
    ['Cardano', 'ada--0', `00${'ab'.repeat(32)}`],
  ])(
    'passes networkId for valid single-chain 32B/33B contract search on %s',
    async (_label, selectedNetworkId, query) => {
      swapProSearchMock.mockResolvedValueOnce([]);
      renderHook(() => useSwapProTokenSearch(query, selectedNetworkId));
      await act(async () => {
        await Promise.resolve();
      });
      expect(swapProSearchMock).toHaveBeenCalledWith(query, {
        networkId: selectedNetworkId,
      });
    },
  );
});
