/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  ESwapTwapFormError,
  getSwapTwapMinPartLimit,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { SWAP_TWAP_PROVIDER } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapQuoteParams,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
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

let mockFocused = true;
let mockTab = ESwapTabSwitchType.TWAP;
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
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
let mockToTokenAmount = { value: '', isInput: false };
const mockUserAddress = '0x99f0000000000000000000000000000000000001';
let mockRecipient = mockUserAddress;
let mockAccountId = 'acc-1';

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
  useSwapTypeSwitchAtom: () => [mockTab],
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
}));

jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: (type: ESwapDirectionType) => ({
    address: type === ESwapDirectionType.TO ? mockRecipient : mockUserAddress,
    isAddressInfoReady: true,
    isImportedSourceAccountUnresolved: false,
    activeAccount: {
      account: { id: mockAccountId },
    },
    accountInfo: {
      account: { id: mockAccountId },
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

const QUOTED_TOTAL = { toAmount: '0.002128', toDecimals: 18 };

// The server's answer for a request, with its schedule and minimum per part.
function buildScheduledQuote(
  params: ISwapTwapQuoteParams,
  minPartLimit = getSwapTwapMinPartLimit({
    ...QUOTED_TOTAL,
    priceProtectionPercent: params.priceProtectionPercent,
    numberOfParts: params.numberOfParts,
  }),
): ISwapTwapQuoteResult {
  const quoteResultCtx = {
    cowTwap: {
      numberOfParts: params.numberOfParts,
      timeBetweenParts: params.timeBetweenParts,
      partSellAmount: '1500000',
      minPartLimit,
      totalSellAmount: '3000000',
      appDataHash: '0xhash',
      fullAppData: '{}',
    },
  };
  return {
    ...buildQuoteResult(QUOTED_TOTAL.toAmount),
    quoteResultCtx,
    raw: { quoteResultCtx },
  };
}

function buildErrorAnswer(errorMessage: string): ISwapTwapQuoteResult {
  return { ...buildQuoteResult(''), toAmount: undefined, errorMessage };
}

const minPartLimitAt = (priceProtectionPercent: number) =>
  getSwapTwapMinPartLimit({
    ...QUOTED_TOTAL,
    priceProtectionPercent,
    numberOfParts: 2,
  });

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
    mockFocused = true;
    mockTab = ESwapTabSwitchType.TWAP;
    mockFromToken = usdcToken;
    mockToToken = ethToken;
    mockFromAmount = '3';
    mockNumberOfParts = 2;
    mockIntervalSeconds = 3600;
    mockPriceProtectionPercent = 5;
    mockPriceProtectionEdited = false;
    mockPriceProtectionConfirmed = false;
    mockToTokenAmount = { value: '', isInput: false };
    mockRecipient = mockUserAddress;
    mockAccountId = 'acc-1';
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

  it('keeps the last quote on display while a new number of parts is re-quoted, without offering it for review', async () => {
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

  it('applies a new interval, protection and recipient to the quote it has instead of asking again', async () => {
    mockPriceProtectionEdited = true;
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockIntervalSeconds = 14_400;
    rerender();
    mockPriceProtectionPercent = 8;
    rerender();
    mockRecipient = '0x99f0000000000000000000000000000000000002';
    rerender();

    // Ready for review in the same render, in both copies of the schedule.
    const terms = { timeBetweenParts: 14_400, minPartLimit: minPartLimitAt(8) };
    expect(result.current.quote?.quoteResultCtx?.cowTwap).toMatchObject(terms);
    expect(result.current.quote?.raw.quoteResultCtx).toMatchObject({
      cowTwap: terms,
    });
    await flushQuoteDebounce();
    expect(result.current.quoteLoading).toBe(false);
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
  });

  it('keeps a request in flight when the interval changes, and answers with the new interval', async () => {
    mockPriceProtectionEdited = true;
    let resolveQuote: (() => void) | undefined;
    mockFetchTwapQuote.mockImplementation(
      (params) =>
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          resolveQuote = () => resolve(buildScheduledQuote(params));
        }),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockIntervalSeconds = 14_400;
    mockPriceProtectionPercent = 8;
    rerender();
    await act(async () => {
      resolveQuote?.();
      await Promise.resolve();
    });
    await flushQuoteDebounce();

    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    expect(result.current.quote?.quoteResultCtx?.cowTwap).toMatchObject({
      timeBetweenParts: 14_400,
      minPartLimit: minPartLimitAt(8),
    });
  });

  it('never pairs a longer schedule with the shorter schedule default protection', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    // 2 parts a day apart last 2 days, so automatic protection goes 5% -> 10%.
    mockIntervalSeconds = 86_400;
    // The stored percent has not caught up yet in this render.
    mockSetPriceProtectionPercent.mockImplementationOnce(() => {});
    rerender();

    expect(result.current.priceProtectionPercent).toBe(10);
    expect(result.current.quote?.quoteResultCtx?.cowTwap).toMatchObject({
      timeBetweenParts: 86_400,
      minPartLimit: minPartLimitAt(10),
    });
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
  });

  describe('manual refresh', () => {
    const elapse = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });

    async function startWithQuote() {
      mockFetchTwapQuote
        .mockReset()
        .mockResolvedValueOnce(buildQuoteResult('0.002'));
      const hook = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      return hook;
    }

    function delayNextQuote() {
      let finish!: (quote: ISwapTwapQuoteResult) => void;
      mockFetchTwapQuote.mockReturnValueOnce(
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          finish = resolve;
        }),
      );
      return () => finish(buildQuoteResult('0.003'));
    }

    it('keeps a silent poll when the refresh animation ends during it', async () => {
      const { result } = await startWithQuote();
      const finish = delayNextQuote();
      mockFetchTwapQuote.mockRejectedValueOnce(new Error('duplicate failed'));
      await elapse(14_800);
      setTimeout(result.current.refreshQuote, 500);
      await elapse(500);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(result.current.quoteLoading).toBe(false);
      expect(result.current.refreshBusy).toBe(true);
      await act(async () => finish());
      expect(result.current.quote?.toAmount).toBe('0.003');
      expect(mockToTokenAmount.value).toBe('0.003');
      expect(result.current.refreshBusy).toBe(false);
      expect(result.current.autoRefreshActive).toBe(true);
    });

    it('coalesces repeated manual requests and allows retry after failure', async () => {
      const { result } = await startWithQuote();
      mockFetchTwapQuote.mockRejectedValueOnce(new Error('offline'));
      const refresh = result.current.refreshQuote;
      await act(async () => {
        refresh();
        refresh();
      });
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(result.current.quoteError).toBe('offline');
      expect(result.current.refreshBusy).toBe(false);
      const finish = delayNextQuote();
      act(refresh);
      await elapse(600);
      act(refresh);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(3);
      expect(result.current.refreshBusy).toBe(true);
      await act(async () => finish());
      expect(result.current.quote?.toAmount).toBe('0.003');
    });

    it('lets a new amount own its debounce and supersede an older poll', async () => {
      const { result, rerender } = await startWithQuote();
      const finishOld = delayNextQuote();
      await elapse(14_900);
      setTimeout(result.current.refreshQuote, 500);
      await elapse(300);
      mockFromAmount = '6';
      rerender();
      mockFetchTwapQuote.mockResolvedValueOnce({
        ...buildQuoteResult('0.004'),
        fromAmount: '6',
      });
      await elapse(299);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(result.current.refreshBusy).toBe(true);
      await elapse(1);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(3);
      expect(mockFetchTwapQuote.mock.calls[2][0].fromTokenAmount).toBe('6');
      await act(async () => finishOld());
      expect(result.current.quote?.toAmount).toBe('0.004');
      expect(mockToTokenAmount.value).toBe('0.004');
    });

    it('allows manual recovery after one stuck poll interval without starting a retry loop', async () => {
      const { result } = await startWithQuote();
      const finishOld = delayNextQuote();
      await elapse(29_999);
      act(result.current.refreshQuote);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(result.current.refreshBusy).toBe(true);
      await elapse(1);
      expect(result.current.refreshBusy).toBe(false);
      expect(result.current.autoRefreshActive).toBe(false);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      mockFetchTwapQuote.mockResolvedValueOnce(buildQuoteResult('0.004'));
      await act(async () => result.current.refreshQuote());
      await act(async () => finishOld());
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(3);
      expect(result.current.quote?.toAmount).toBe('0.004');
    });

    it('lets expired Review replace a silent poll once without unlocking manual refresh', async () => {
      const { result } = await startWithQuote();
      mockFetchTwapQuote.mockRejectedValue(new Error('offline'));
      await elapse(105_000);
      mockFetchTwapQuote.mockClear();
      const finishPoll = delayNextQuote();
      const finishRetry = delayNextQuote();
      await elapse(15_001);
      expect(result.current.quoteLoading).toBe(false);
      act(() => {
        expect(result.current.refreshExpiredQuote()).toBe(true);
      });
      await elapse(14_998);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
      await elapse(1);
      expect(result.current.refreshBusy).toBe(true);
      act(result.current.refreshQuote);
      await elapse(15_000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      await act(async () => finishPoll());
      expect(result.current.quote).toBeUndefined();
      await act(async () => finishRetry());
      expect(result.current.quote?.toAmount).toBe('0.003');
      expect(result.current.refreshBusy).toBe(false);
    });

    it.each(['focus', 'tab'])(
      'discards a stale callback and resumes once after a %s change',
      async (scope) => {
        const { result, rerender } = await startWithQuote();
        const refresh = result.current.refreshQuote;
        if (scope === 'focus') mockFocused = false;
        else mockTab = ESwapTabSwitchType.SWAP;
        rerender();
        act(refresh);
        expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
        mockFocused = true;
        mockTab = ESwapTabSwitchType.TWAP;
        rerender();
        act(refresh);
        expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
        mockFetchTwapQuote.mockResolvedValueOnce(buildQuoteResult('0.003'));
        await flushQuoteDebounce();
        expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
        expect(result.current.quote?.toAmount).toBe('0.003');
      },
    );
  });

  it('ignores a manual refresh that lands after review paused quoting', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(
      ({ paused }) => useSwapTwapQuote({ paused }),
      { initialProps: { paused: false } },
    );
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    // The refresh icon's spin ends after review opened.
    const { refreshQuote } = result.current;
    rerender({ paused: true });
    await act(async () => {
      refreshQuote();
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
  });

  it('ignores the refresh animation callback after leaving TWAP', async () => {
    mockFetchTwapQuote.mockResolvedValue(buildQuoteResult('0.002'));
    const { result, unmount } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    setTimeout(result.current.refreshQuote, 500);
    unmount();
    mockToTokenAmount = { value: '12', isInput: false };
    mockSetToTokenAmount.mockClear();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    expect(mockSetToTokenAmount).not.toHaveBeenCalled();
    expect(mockToTokenAmount.value).toBe('12');
  });

  it('does not ask again when a refresh only replaces the token objects', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockFromToken = { ...usdcToken, price: '1.01' };
    mockToToken = { ...ethToken, price: '1410' };
    rerender();
    await flushQuoteDebounce();

    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    expect(result.current.quote?.toAmount).toBe('0.002128');
  });

  it('asks again for another account on the same address', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockAccountId = 'acc-2';
    rerender();
    expect(result.current.quote).toBeUndefined();
    await flushQuoteDebounce();

    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ accountId: 'acc-2' }),
    );
    expect(result.current.quote).toBeDefined();
  });

  it('asks again for a new protection when the server minimum does not follow the known formula', async () => {
    mockPriceProtectionEdited = true;
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params, '1000000000000000'),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockPriceProtectionPercent = 8;
    rerender();
    expect(result.current.quote).toBeUndefined();
    expect(mockToTokenAmount.value).toBe('0.002128');
    await flushQuoteDebounce();

    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceProtectionPercent: 8 }),
    );
    expect(result.current.quote).toBeDefined();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an error answer', async () => buildErrorAnswer('twap__interval_invalid')],
    [
      'an error answer with a schedule',
      async (params: ISwapTwapQuoteParams) => ({
        ...buildScheduledQuote(params),
        errorMessage: 'twap__interval_invalid',
      }),
    ],
    ['a failed request', () => Promise.reject(new Error('Network Error'))],
  ])('asks once more after %s when the interval changes', async (_, answer) => {
    mockFetchTwapQuote.mockImplementation(answer);
    const { rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    mockIntervalSeconds = 14_400;
    rerender();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);

    // The same error for the new interval must not start another round.
    await flushQuoteDebounce();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
  });

  it('sends one request when the form comes back from a pause with an error and a new interval', async () => {
    mockFetchTwapQuote.mockImplementation(async () =>
      buildErrorAnswer('twap__interval_invalid'),
    );
    const { rerender } = renderHook(
      ({ paused }: { paused: boolean }) => useSwapTwapQuote({ paused }),
      { initialProps: { paused: false } },
    );
    await flushQuoteDebounce();

    rerender({ paused: true });
    mockIntervalSeconds = 14_400;
    rerender({ paused: true });
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    rerender({ paused: false });
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
  });

  it('refreshes the quote in the background when the form comes back with another recipient', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    // The recipient is chosen on a page of its own.
    mockFocused = false;
    rerender();
    mockRecipient = '0x99f0000000000000000000000000000000000002';
    rerender();
    await act(async () => {
      jest.advanceTimersByTime(30_000);
      await Promise.resolve();
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    let resolveRefresh: (() => void) | undefined;
    mockFetchTwapQuote.mockImplementation(
      (params) =>
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          resolveRefresh = () => resolve(buildScheduledQuote(params));
        }),
    );
    mockFocused = true;
    rerender();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
    expect(result.current.quote).toBeDefined();
    expect(result.current.quoteLoading).toBe(false);

    await act(async () => {
      resolveRefresh?.();
      await Promise.resolve();
    });
    expect(result.current.quote).toBeDefined();
    expect(result.current.quoteLoading).toBe(false);
  });

  it('keeps the minimum size message when only the interval or protection changes', async () => {
    mockPriceProtectionEdited = true;
    mockFetchTwapQuote.mockImplementation(async () =>
      buildErrorAnswer('twap__part_amount_too_small'),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();

    mockIntervalSeconds = 14_400;
    mockPriceProtectionPercent = 8;
    rerender();
    expect(result.current.formError).toBe(ESwapTwapFormError.PART_TOO_SMALL);
    await flushQuoteDebounce();
    expect(result.current.formError).toBe(ESwapTwapFormError.PART_TOO_SMALL);
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
  });

  it('replaces a quote older than two minutes before it can be reviewed', async () => {
    mockFetchTwapQuote.mockImplementationOnce(async (params) =>
      buildScheduledQuote(params),
    );
    // Background refreshes keep failing, so the first quote grows old.
    mockFetchTwapQuote.mockRejectedValue(new Error('Network Error'));
    const { result } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    act(() => {
      expect(result.current.refreshExpiredQuote()).toBe(false);
    });
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 9; i += 1) {
      await act(async () => {
        jest.advanceTimersByTime(15_000);
        await Promise.resolve();
      });
    }
    expect(result.current.quote).toBeDefined();

    let resolveFresh: (() => void) | undefined;
    mockFetchTwapQuote.mockImplementation(
      (params) =>
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          resolveFresh = () => resolve(buildScheduledQuote(params));
        }),
    );
    act(() => {
      expect(result.current.refreshExpiredQuote()).toBe(true);
    });
    expect(result.current.quote).toBeUndefined();
    expect(result.current.quoteLoading).toBe(true);
    expect(mockToTokenAmount.value).toBe('0.002128');

    await act(async () => {
      resolveFresh?.();
      await Promise.resolve();
    });
    expect(result.current.quote).toBeDefined();
    act(() => {
      expect(result.current.refreshExpiredQuote()).toBe(false);
    });
  });

  describe('an expired quote with a refresh already due', () => {
    let answers: (() => void)[] = [];
    const elapse = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
        await Promise.resolve();
      });

    async function renderWithExpiredQuote() {
      mockFetchTwapQuote.mockImplementationOnce(async (params) =>
        buildScheduledQuote(params),
      );
      const hook = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      mockFocused = false;
      hook.rerender();
      await elapse(121_000);

      answers = [];
      mockFetchTwapQuote.mockClear();
      mockFetchTwapQuote.mockImplementation(
        (params) =>
          new Promise<ISwapTwapQuoteResult>((resolve) => {
            answers.push(() => resolve(buildScheduledQuote(params)));
          }),
      );
      mockFocused = true;
      hook.rerender();
      return hook;
    }

    it.each([
      ['about to be sent', 150],
      ['on its way', 600],
    ])('waits for the one that is %s', async (_, delay) => {
      const { result } = await renderWithExpiredQuote();
      await elapse(delay);
      expect(result.current.quote).toBeDefined();

      act(() => {
        expect(result.current.refreshExpiredQuote()).toBe(true);
      });
      expect(result.current.quote).toBeUndefined();
      expect(result.current.quoteLoading).toBe(true);
      await elapse(1000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

      await act(async () => {
        answers[0]();
        await Promise.resolve();
      });
      expect(result.current.quote).toBeDefined();
      expect(result.current.quoteLoading).toBe(false);
      // The next background refresh is a full interval away.
      await elapse(14_900);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
      await elapse(200);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['before it is sent', 150],
      ['once it is on its way', 600],
    ])('asks again when it gets stuck, waited for %s', async (_, delay) => {
      const { result } = await renderWithExpiredQuote();
      await elapse(delay);
      act(() => {
        expect(result.current.refreshExpiredQuote()).toBe(true);
      });
      await elapse(14_000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

      await elapse(1000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(result.current.quoteLoading).toBe(true);

      // The second request may be slow: it is not cut off in turn.
      await elapse(20_000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      await act(async () => {
        answers[1]();
        await Promise.resolve();
      });
      expect(result.current.quote).toBeDefined();
      expect(result.current.quoteLoading).toBe(false);
    });

    it('is not reviewable while the form that came back asks again', async () => {
      const { result } = await renderWithExpiredQuote();
      await elapse(600);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
      expect(result.current.quoteLoading).toBe(true);
    });

    it('drops the retry when the form is left', async () => {
      const { result, rerender } = await renderWithExpiredQuote();
      await elapse(600);
      act(() => {
        expect(result.current.refreshExpiredQuote()).toBe(true);
      });
      mockFocused = false;
      rerender();
      await elapse(60_000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    });

    it('does not wait for one that got stuck', async () => {
      const { result } = await renderWithExpiredQuote();
      await elapse(300);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

      await elapse(20_000);
      act(() => {
        expect(result.current.refreshExpiredQuote()).toBe(true);
      });
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);

      // The replacement can get stuck as well.
      await elapse(15_000);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(3);
    });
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
