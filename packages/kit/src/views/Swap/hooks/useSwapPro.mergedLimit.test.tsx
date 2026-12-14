/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { ESwapProJumpTokenDirection } from '@onekeyhq/kit-bg/src/states/jotai/atoms/swap';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { useSwapBuildTxInfo, useSwapProInit } from './useSwapPro';

const sharedFromToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  decimals: 6,
};
const sharedToToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  symbol: 'WETH',
  decimals: 18,
};
const marketPickedToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984',
  symbol: 'UNI',
  decimals: 18,
};

const mockSelectFromToken = jest.fn();
const mockSelectToToken = jest.fn();
const mockInitializeSwapProSelectToken = jest.fn();
const mockSetSwapProJumpToken = jest.fn();
let mockJumpToken: ISwapToken | undefined;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/swap', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/swap')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms/swap');
  return {
    ...actual,
    useSwapProJumpTokenAtom: () => [
      {
        token: mockJumpToken,
        direction: actual.ESwapProJumpTokenDirection.BUY,
      },
      mockSetSwapProJumpToken,
    ],
  };
});

jest.mock('../../Market/hooks', () => ({
  useMarketBasicConfig: () => ({
    basicConfig: {},
    networkList: [],
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.LIMIT, jest.fn()],
  useSwapProTradeTypeAtom: () => ['limit'],
  useSwapProSelectTokenAtom: () => [undefined],
  useSwapProDirectionAtom: () => ['sell', jest.fn()],
  useSwapProUseSelectBuyTokenAtom: () => [undefined],
  useSwapProSellToTokenAtom: () => [undefined],
  useSwapSelectFromTokenAtom: () => [sharedFromToken],
  useSwapSelectToTokenAtom: () => [sharedToToken],
  useSwapQuoteCurrentSelectAtom: () => [undefined],
  useSwapActions: () => ({
    current: {
      initializeSwapProSelectToken: mockInitializeSwapProSelectToken,
      selectFromToken: mockSelectFromToken,
      selectToToken: mockSelectToToken,
    },
  }),
}));

describe('useSwapBuildTxInfo merged Limit on native', () => {
  beforeEach(() => {
    mockJumpToken = undefined;
    jest.clearAllMocks();
  });

  it('reads tokens from shared Swap form when Swap Pro is disabled on native Limit', () => {
    const { result } = renderHook(() => useSwapBuildTxInfo());
    expect(result.current.fromSelectToken).toBe(sharedFromToken);
    expect(result.current.toSelectToken).toBe(sharedToToken);
    expect(result.current.swapTypeFinal).toBe(ESwapTabSwitchType.LIMIT);
  });

  it('routes Market jump token into the merged shared Limit form when Swap Pro is disabled', () => {
    expect(ESwapProJumpTokenDirection.BUY).toBeDefined();
    mockJumpToken = marketPickedToken;
    renderHook(() => useSwapProInit());
    expect(mockSelectToToken).toHaveBeenCalledWith(
      marketPickedToken,
      true,
      true,
    );
    expect(mockSelectFromToken).toHaveBeenCalledWith(
      expect.objectContaining({ networkId: 'evm--1' }),
      false,
      true,
      true,
    );
  });
});
