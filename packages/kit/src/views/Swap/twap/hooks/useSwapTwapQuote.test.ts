/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { ESwapTwapFormError } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { SWAP_TWAP_PROVIDER } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapQuoteParams,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useSwapTwapQuote } from './useSwapTwapQuote';

const mockFetchTwapQuote = jest.fn<
  Promise<ISwapTwapQuoteResult | undefined>,
  [ISwapTwapQuoteParams]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchTwapQuote: (params: ISwapTwapQuoteParams) =>
        mockFetchTwapQuote(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));

const usdcToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  price: '1',
};

const ethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  name: 'Ethereum',
  decimals: 18,
  isNative: true,
  price: '1409.72',
};

const daiToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0x6b175474e89094c44da98b954eedeac495271d0f',
  symbol: 'DAI',
  name: 'Dai',
  decimals: 18,
  price: '1',
};

const wethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
  symbol: 'WETH',
  decimals: 18,
};

let mockFromToken = usdcToken;
let mockToToken = ethToken;
let mockFromAmount = '3';
let mockNumberOfParts = 2;
let mockIntervalSeconds = 3600;
let mockPriceProtectionPercent = 5;
let mockPriceProtectionEdited = false;
let mockPriceProtectionConfirmed = false;
let mockRateInverted = false;
let mockToTokenAmount = { value: '', isInput: false };

const mockSetNumberOfParts = jest.fn((next: number) => {
  mockNumberOfParts = next;
});
const mockSetIntervalSeconds = jest.fn((next: number) => {
  mockIntervalSeconds = next;
});
const mockSetPriceProtectionPercent = jest.fn((next: number) => {
  mockPriceProtectionPercent = next;
});
const mockSetPriceProtectionEdited = jest.fn((next: boolean) => {
  mockPriceProtectionEdited = next;
});
const mockSetPriceProtectionConfirmed = jest.fn((next: boolean) => {
  mockPriceProtectionConfirmed = next;
});
const mockSetRateInverted = jest.fn((next: boolean) => {
  mockRateInverted = next;
});
const mockSetToTokenAmount = jest.fn(
  (
    updater:
      | { value: string; isInput: boolean }
      | ((prev: { value: string; isInput: boolean }) => {
          value: string;
          isInput: boolean;
        }),
  ) => {
    mockToTokenAmount =
      typeof updater === 'function' ? updater(mockToTokenAmount) : updater;
  },
);

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.TWAP],
  useSwapSelectFromTokenAtom: () => [mockFromToken],
  useSwapSelectToTokenAtom: () => [mockToToken],
  useSwapFromTokenAmountAtom: () => [{ value: mockFromAmount, isInput: true }],
  useSwapToTokenAmountAtom: () => [mockToTokenAmount, mockSetToTokenAmount],
  useSwapSelectedFromTokenBalanceAtom: () => ['13.5049'],
  useSwapSelectedTokenBalanceMetaAtom: () => [
    {
      from: {
        address: '0x99f0000000000000000000000000000000000001',
        networkId: 'evm--1',
        tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        accountKey: 'acc-1',
        updatedAt: 1,
      },
    },
  ],
  useSwapTwapIntervalSecondsAtom: () => [
    mockIntervalSeconds,
    mockSetIntervalSeconds,
  ],
  useSwapTwapNumberOfPartsAtom: () => [mockNumberOfParts, mockSetNumberOfParts],
  useSwapTwapPriceProtectionPercentAtom: () => [
    mockPriceProtectionPercent,
    mockSetPriceProtectionPercent,
  ],
  useSwapTwapPriceProtectionEditedAtom: () => [
    mockPriceProtectionEdited,
    mockSetPriceProtectionEdited,
  ],
  useSwapTwapPriceProtectionConfirmedAtom: () => [
    mockPriceProtectionConfirmed,
    mockSetPriceProtectionConfirmed,
  ],
  useSwapTwapRateInvertedAtom: () => [mockRateInverted, mockSetRateInverted],
}));

jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    address: '0x99f0000000000000000000000000000000000001',
    isAddressInfoReady: true,
    isImportedSourceAccountUnresolved: false,
    activeAccount: {
      account: { id: 'acc-1' },
    },
    accountInfo: {
      account: { id: 'acc-1' },
    },
  }),
}));

jest.mock('../../utils/swapBalanceOwnerUtils', () => ({
  buildSwapBalanceAccountIdentity: () => 'acc-1',
  resolveVerifiedSwapBalance: () => '13.5049',
}));

function buildQuoteResult(toAmount: string): ISwapTwapQuoteResult {
  return {
    provider: SWAP_TWAP_PROVIDER,
    providerName: 'CoW Swap',
    fromTokenInfo: usdcToken,
    toTokenInfo: ethToken,
    fromAmount: '3',
    toAmount,
    raw: {},
  };
}

// Lets the 300 ms debounce fire and the mocked quote request settle.
async function flushQuoteDebounce() {
  await act(async () => {
    jest.advanceTimersByTime(300);
    await Promise.resolve();
  });
}

describe('useSwapTwapQuote', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockFromToken = usdcToken;
    mockToToken = ethToken;
    mockFromAmount = '3';
    mockNumberOfParts = 2;
    mockIntervalSeconds = 3600;
    mockPriceProtectionPercent = 5;
    mockPriceProtectionEdited = false;
    mockPriceProtectionConfirmed = false;
    mockRateInverted = false;
    mockToTokenAmount = { value: '', isInput: false };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps automatic protection tied to duration when a restored order has no saved percent', () => {
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    act(() => result.current.handlePriceProtectionChange(5, false));
    mockIntervalSeconds = 86_400;
    rerender();
    expect(mockPriceProtectionPercent).toBe(10);
    act(() => result.current.handlePriceProtectionChange(9));
    mockIntervalSeconds = 3600;
    rerender();
    expect(mockPriceProtectionPercent).toBe(9);
  });

  it('allows small sell amount when server quote succeeds without frontend hardcoded USD minimum block', async () => {
    mockNumberOfParts = 3;
    mockFetchTwapQuote.mockResolvedValue(buildQuoteResult('0.002128'));

    const { result } = renderHook(() => useSwapTwapQuote());

    expect(result.current.numberOfParts).toBe(3);
    expect(result.current.formError).toBe(ESwapTwapFormError.NONE);
    expect(mockFetchTwapQuote).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    expect(mockFetchTwapQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        fromTokenAmount: '3',
        numberOfParts: 3,
        timeBetweenParts: 3600,
      }),
    );
    expect(mockSetNumberOfParts).not.toHaveBeenCalled();
    expect(result.current.formError).toBe(ESwapTwapFormError.NONE);
    expect(result.current.quote?.toAmount).toBe('0.002128');
    expect(mockToTokenAmount.value).toBe('0.002128');
  });

  it.each([
    { fromToken: ethToken, toToken: wethToken },
    { fromToken: wethToken, toToken: ethToken },
  ])(
    'requests $fromToken.symbol to $toToken.symbol and preserves the provider rejection',
    async ({ fromToken, toToken }) => {
      mockFromToken = fromToken;
      mockToToken = toToken;
      mockFetchTwapQuote.mockResolvedValue({
        provider: SWAP_TWAP_PROVIDER,
        fromTokenInfo: fromToken,
        toTokenInfo: toToken,
        errorMessage: 'Pair not supported',
        raw: {},
      });
      const { result } = renderHook(() => useSwapTwapQuote());
      await act(async () => {
        jest.advanceTimersByTime(300);
      });

      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
      expect(mockFetchTwapQuote).toHaveBeenCalledWith(
        expect.objectContaining({ fromToken, toToken }),
      );
      expect(result.current.quoteError).toBe('Pair not supported');
      expect(mockToTokenAmount.value).toBe('');
    },
  );

  it('surfaces PART_TOO_SMALL only when server quote returns a minimum amount error', async () => {
    mockNumberOfParts = 4;
    mockFetchTwapQuote.mockResolvedValue({
      provider: SWAP_TWAP_PROVIDER,
      providerName: 'CoW Swap',
      fromTokenInfo: usdcToken,
      toTokenInfo: ethToken,
      errorMessage: 'twap__part_amount_too_small',
      raw: {},
    });

    const { result } = renderHook(() => useSwapTwapQuote());
    expect(result.current.formError).toBe(ESwapTwapFormError.NONE);

    await act(async () => {
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(result.current.formError).toBe(ESwapTwapFormError.PART_TOO_SMALL);
    expect(mockToTokenAmount.value).toBe('');
  });

  it('invalidates an in-flight quote immediately when numberOfParts changes during debounce', async () => {
    let resolveFirstQuote: ((res: ISwapTwapQuoteResult) => void) | undefined;
    mockFetchTwapQuote
      .mockImplementationOnce(
        () =>
          new Promise<ISwapTwapQuoteResult>((resolve) => {
            resolveFirstQuote = resolve;
          }),
      )
      .mockResolvedValueOnce(buildQuoteResult('0.003333'));

    const { result, rerender } = renderHook(() => useSwapTwapQuote());

    // Fire request #1 for numberOfParts = 2 (still in-flight).
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ numberOfParts: 2 }),
    );

    // Change numberOfParts to 3 before request #1 finishes.
    mockNumberOfParts = 3;
    rerender();

    // Stale request #1 resolves inside the 300ms debounce window for numberOfParts = 3.
    await act(async () => {
      resolveFirstQuote?.(buildQuoteResult('0.002222'));
      await Promise.resolve();
    });

    // Stale quote from numberOfParts = 2 must NOT overwrite current state.
    expect(result.current.quote).toBeUndefined();
    expect(mockToTokenAmount.value).toBe('');

    // After 300ms debounce completes, request #2 for numberOfParts = 3 lands cleanly.
    await act(async () => {
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ numberOfParts: 3 }),
    );
    expect(result.current.quote?.toAmount).toBe('0.003333');
    expect(mockToTokenAmount.value).toBe('0.003333');
  });

  it('keeps the last quote on display while a schedule change is re-quoted, without offering it for review', async () => {
    mockFetchTwapQuote
      .mockResolvedValueOnce(buildQuoteResult('0.002128'))
      .mockResolvedValueOnce(buildQuoteResult('0.002131'));

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(result.current.quote?.toAmount).toBe('0.002128');

    mockNumberOfParts = 3;
    rerender();

    expect(result.current.quote).toBeUndefined();
    expect(result.current.displayQuote?.toAmount).toBe('0.002128');
    expect(mockToTokenAmount.value).toBe('0.002128');

    await flushQuoteDebounce();

    expect(result.current.quote?.toAmount).toBe('0.002131');
    expect(mockToTokenAmount.value).toBe('0.002131');
  });

  it('follows a newly typed amount at the last quoted rate until its own quote arrives', async () => {
    mockFetchTwapQuote
      .mockResolvedValueOnce(buildQuoteResult('0.002'))
      .mockResolvedValueOnce({
        ...buildQuoteResult('0.003991'),
        fromAmount: '6',
      });

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(mockToTokenAmount.value).toBe('0.002');

    mockFromAmount = '6';
    rerender();

    expect(result.current.quote).toBeUndefined();
    expect(mockToTokenAmount.value).toBe('0.004');

    await flushQuoteDebounce();

    expect(result.current.quote?.toAmount).toBe('0.003991');
    expect(mockToTokenAmount.value).toBe('0.003991');
  });

  it('drops the displayed quote when the token pair changes', async () => {
    mockFetchTwapQuote.mockResolvedValueOnce(buildQuoteResult('0.002128'));

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(mockToTokenAmount.value).toBe('0.002128');

    mockToToken = daiToken;
    rerender();

    expect(result.current.quote).toBeUndefined();
    expect(result.current.displayQuote).toBeUndefined();
    expect(mockToTokenAmount.value).toBe('');
  });

  it('does not offer an earlier quote for review again when the form comes back to it', async () => {
    let resolveLatest: ((res: ISwapTwapQuoteResult) => void) | undefined;
    mockFetchTwapQuote
      .mockResolvedValueOnce(buildQuoteResult('0.002'))
      .mockImplementation(
        () =>
          new Promise<ISwapTwapQuoteResult>((resolve) => {
            resolveLatest = resolve;
          }),
      );

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(result.current.quote?.toAmount).toBe('0.002');

    mockFromAmount = '6';
    rerender();
    await flushQuoteDebounce();

    // Back to 3 before the quote for 6 arrives: the first quote may only be
    // shown, not reviewed.
    mockFromAmount = '3';
    rerender();
    expect(result.current.quote).toBeUndefined();
    expect(result.current.displayQuote?.toAmount).toBe('0.002');
    expect(mockToTokenAmount.value).toBe('0.002');

    await flushQuoteDebounce();
    expect(result.current.quoteLoading).toBe(true);
    expect(result.current.quote).toBeUndefined();

    await act(async () => {
      resolveLatest?.(buildQuoteResult('0.002001'));
      await Promise.resolve();
    });
    expect(result.current.quote?.toAmount).toBe('0.002001');
  });

  it('keeps the shown rate on the amount it was quoted for when the quote has no fromAmount', async () => {
    mockFetchTwapQuote
      .mockResolvedValueOnce({
        ...buildQuoteResult('0.002'),
        fromAmount: undefined,
      })
      .mockImplementation(() => new Promise<ISwapTwapQuoteResult>(() => {}));

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockFromAmount = '6';
    rerender();

    // 0.002 was quoted for 3, so the rate must still read 3 -> 0.002.
    expect(result.current.displayQuote?.toAmount).toBe('0.002');
    expect(result.current.displayQuote?.fromAmount).toBe('3');
  });

  it('does not show the previous total when the new amount is tiny next to the quoted one', async () => {
    mockFromAmount = '1000';
    mockFetchTwapQuote
      .mockResolvedValueOnce({
        ...buildQuoteResult('0.5'),
        fromAmount: '1000',
      })
      .mockImplementation(() => new Promise<ISwapTwapQuoteResult>(() => {}));

    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(mockToTokenAmount.value).toBe('0.5');

    mockFromAmount = '0.000000000000000001';
    rerender();

    expect(result.current.displayToAmount).not.toBe('0.5');
    expect(mockToTokenAmount.value).toBe('0');
  });

  it('invalidates an in-flight TWAP quote on unmount so it neither overwrites Market toTokenAmount nor restarts polling', async () => {
    let resolveInFlight: ((res: ISwapTwapQuoteResult) => void) | undefined;
    mockFetchTwapQuote.mockImplementation(
      () =>
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const { unmount } = renderHook(() => useSwapTwapQuote());

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    // User switches from TWAP to Market while quote #1 is still in-flight.
    unmount();

    await act(async () => {
      resolveInFlight?.(buildQuoteResult('0.999999'));
      await Promise.resolve();
    });

    expect(mockToTokenAmount.value).toBe('');

    act(() => {
      jest.advanceTimersByTime(20_000);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
  });
});
