/** @jest-environment jsdom */
import { useLayoutEffect } from 'react';

import { act, renderHook } from '@testing-library/react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ESwapTwapFormError,
  getSwapTwapMinPartLimit,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  COW_SWAP_PROVIDER_NAME,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapQuoteParams,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { buildSwapMaxAmountSnapshot } from '../../utils/swapAmountUtils';

import { useSwapTwapQuote } from './useSwapTwapQuote';
import { useTwapProtectionInput } from './useTwapProtectionInput';

const mockCancelFetchTwapQuote = jest.fn<void, [string]>();
const mockFetchTwapQuote = jest.fn<
  Promise<ISwapTwapQuoteResult | undefined>,
  [ISwapTwapQuoteParams, string]
>();

jest.mock('react-intl', () => {
  const actual = jest.requireActual<typeof import('react-intl')>('react-intl');
  const intl = actual.createIntl({
    locale: 'fr-FR',
    messages: jest.requireActual<
      typeof import('@onekeyhq/shared/src/locale/json/fr_FR.json')
    >('@onekeyhq/shared/src/locale/json/fr_FR.json'),
  });
  return { ...actual, useIntl: () => intl };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchTwapQuote: (params: ISwapTwapQuoteParams, id: string) =>
        mockFetchTwapQuote(params, id),
      cancelFetchTwapQuote: (id: string) => mockCancelFetchTwapQuote(id),
    },
  },
}));

let mockFocused = true;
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
let mockProtectionRate:
  | { pairKey: string; rate: string; toIsBase: boolean }
  | undefined;
const mockSetProtectionRate = (rate: typeof mockProtectionRate) => {
  mockProtectionRate = rate;
};
let mockPriceProtectionEdited = false;
let mockPriceProtectionConfirmed:
  | { orderKey: string; maxPercent: number; confirmedAtMs: number }
  | undefined;
let mockToTokenAmount = { value: '', isInput: false };
const mockUserAddress = '0x99f0000000000000000000000000000000000001';
let mockRecipient = mockUserAddress;
let mockAccountId = 'acc-1';
let mockAddressReady = true;
let mockMaxSnapshot: ReturnType<typeof buildSwapMaxAmountSnapshot>;
const mockSetFromTokenAmount = jest.fn();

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
const mockSetPriceProtectionConfirmed = jest.fn(
  (next: typeof mockPriceProtectionConfirmed) => {
    mockPriceProtectionConfirmed = next;
  },
);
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
  useSwapTwapProtectionDraftAtom: () =>
    jest.requireActual<typeof import('react')>('react').useState(undefined),
  useSwapTwapRateInvertedAtom: () =>
    jest.requireActual<typeof import('react')>('react').useState(false),
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.TWAP],
  useSwapSelectFromTokenAtom: () => [mockFromToken],
  useSwapSelectToTokenAtom: () => [mockToToken],
  useSwapFromTokenAmountAtom: () => [
    {
      value: mockFromAmount,
      isInput: true,
      maxAmountSnapshot: mockMaxSnapshot,
    },
    mockSetFromTokenAmount,
  ],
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
  useSwapTwapProtectionRateAtom: () => [
    mockProtectionRate,
    mockSetProtectionRate,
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
    isAddressInfoReady: mockAddressReady,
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
    mockFromToken = usdcToken;
    mockToToken = ethToken;
    mockFromAmount = '3';
    mockNumberOfParts = 2;
    mockIntervalSeconds = 3600;
    mockPriceProtectionPercent = 5;
    mockProtectionRate = undefined;
    mockPriceProtectionEdited = false;
    mockPriceProtectionConfirmed = undefined;
    mockToTokenAmount = { value: '', isInput: false };
    mockRecipient = mockUserAddress;
    mockAccountId = 'acc-1';
    mockAddressReady = true;
    mockMaxSnapshot = undefined;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('tracks current foreground quotes without polling, stale responses or private fields', async () => {
    const event = jest.spyOn(defaultLogger.swap.swapQuote, 'swapQuote');
    mockRecipient = mockUserAddress.replace('f', 'F');
    const old = Promise.withResolvers<ISwapTwapQuoteResult>();
    mockFetchTwapQuote
      .mockReturnValueOnce(old.promise)
      .mockImplementation(async (params) => ({
        ...buildScheduledQuote(params),
        providerName: `Untrusted ${mockUserAddress}`,
      }));
    const { result, rerender } = renderHook(() =>
      useSwapTwapQuote({ visitId: 'visit' }),
    );
    await flushQuoteDebounce();
    mockFromAmount = '4';
    rerender();
    expect(mockCancelFetchTwapQuote).toHaveBeenCalledWith(
      mockFetchTwapQuote.mock.calls[0][1],
    );
    await flushQuoteDebounce();
    await act(async () => {
      old.resolve(buildQuoteResult('10'));
      await jest.advanceTimersByTimeAsync(15_000);
    });
    expect(mockFetchTwapQuote.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(event).toHaveBeenCalledTimes(1);
    expect(event.mock.calls[0][0]).toMatchObject({
      quoteType: 'TWAP',
      status: 'success',
      isAddReceiveAddress: false,
      trigger: 'input',
      visitId: 'visit',
    });
    expect(event.mock.calls[0][0]).not.toHaveProperty('fromAddress');
    expect(event.mock.calls[0][0].providerQuoteResult).toEqual([
      { provider: SWAP_TWAP_PROVIDER, providerName: COW_SWAP_PROVIDER_NAME },
    ]);
    mockFetchTwapQuote.mockRejectedValueOnce(new Error(mockUserAddress));
    await act(async () => {
      result.current.refreshQuote();
    });
    expect(event).toHaveBeenCalledTimes(2);
    expect(event.mock.calls[1][0]).toMatchObject({
      trigger: 'manual',
      status: 'fail',
      reason: 'requestFailed',
    });
    expect(event.mock.calls[1][0]).not.toHaveProperty('message');
    event.mockRestore();
  });

  it('retries a fixed target on interval change after a transient wrap-only quote', async () => {
    mockFromToken = ethToken;
    mockToToken = usdcToken;
    const full = (params: ISwapTwapQuoteParams) => {
      const minPartLimit = getSwapTwapMinPartLimit({
        toAmount: '6000',
        toDecimals: 6,
        priceProtectionPercent: params.priceProtectionPercent,
        numberOfParts: 2,
      });
      const schedule = {
        ...buildScheduledQuote(params, minPartLimit).quoteResultCtx?.cowTwap,
        partSellAmount: '1500000000000000000',
        totalSellAmount: '3000000000000000000',
      };
      const ctx = { cowTwap: schedule };
      return {
        ...buildScheduledQuote(params, minPartLimit),
        fromTokenInfo: wethToken,
        toTokenInfo: usdcToken,
        shouldWrappedToken: wethToken,
        toAmount: '6000',
        quoteResultCtx: ctx,
        raw: { quoteResultCtx: ctx },
      } as ISwapTwapQuoteResult;
    };
    const wrapOnly = {
      ...buildQuoteResult(''),
      fromTokenInfo: ethToken,
      toTokenInfo: usdcToken,
      shouldWrappedToken: wethToken,
      toAmount: undefined,
    };
    mockFetchTwapQuote
      .mockImplementationOnce(async (p) => full(p))
      .mockResolvedValueOnce(wrapOnly)
      .mockImplementation(async (p) => full(p));
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    act(() =>
      result.current.handlePriceProtectionChange(5, true, {
        rate: '1900',
        toIsBase: false,
      }),
    );
    rerender();
    expect(result.current.quote?.quoteResultCtx?.cowTwap?.minPartLimit).toBe(
      '2850000000',
    );
    await act(async () => {
      result.current.refreshQuote();
      await Promise.resolve();
    });
    expect(result.current.quote).toBeUndefined();
    mockIntervalSeconds = 14_400;
    rerender();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(3);
    expect(result.current.quote?.quoteResultCtx?.cowTwap?.minPartLimit).toBe(
      '2850000000',
    );
    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeBetweenParts: 14_400 }),
      expect.any(String),
    );
  });

  function useForm() {
    const q = useSwapTwapQuote();
    const input = useTwapProtectionInput({
      ...q,
      onPriceProtectionChange: q.handlePriceProtectionChange,
    });
    return { q, input };
  }

  function mockTotal(initial: string) {
    let toAmount = initial;
    mockFetchTwapQuote.mockImplementation(async (params) => {
      const answer = buildScheduledQuote(
        params,
        getSwapTwapMinPartLimit({
          toAmount,
          toDecimals: 18,
          numberOfParts: 2,
          priceProtectionPercent: params.priceProtectionPercent,
        }),
      );
      const terms = answer.quoteResultCtx?.cowTwap;
      if (terms) {
        const total = Number(params.fromTokenAmount) * 10 ** usdcToken.decimals;
        terms.partSellAmount = String(total / params.numberOfParts);
        terms.totalSellAmount = String(total);
      }
      return { ...answer, fromAmount: params.fromTokenAmount, toAmount };
    });
    return async (total: string) => {
      toAmount = total;
      await act(async () => {
        jest.advanceTimersByTime(15_000);
        await Promise.resolve();
      });
    };
  }

  it.each(['amount', 'error', 'correction'])(
    'respects the re-entered percent when the previous quote is unavailable (%s)',
    async (reason) => {
      const poll = mockTotal('0.0025');
      const { result, rerender } = renderHook(useForm);
      await flushQuoteDebounce();
      act(() => result.current.input.change('rate', '1250'));
      rerender();
      act(() => result.current.input.blur('rate'));
      expect(result.current.input.percent).toBe('4');
      if (reason === 'amount') {
        mockFromAmount = '6';
        rerender();
        expect(result.current.input.rate).toBe('1250');
        expect(result.current.input.percent).toBe('4');
        expect(result.current.input.loadingPercent).toBe(false);
      } else {
        mockFetchTwapQuote.mockResolvedValueOnce(buildErrorAnswer('failed'));
        await poll('0.0025');
      }
      expect(result.current.input.protection).toBeUndefined();
      expect(result.current.q.quote).toBeUndefined();
      if (reason === 'correction') {
        act(() => result.current.input.change('percent', '100'));
        expect(result.current.input.invalid).toBe(true);
      } else {
        act(() => result.current.input.change('percent', ''));
        expect(result.current.input.percent).toBe('');
      }
      act(() => result.current.input.change('percent', '4'));
      rerender();
      act(() => result.current.input.blur('percent'));
      expect(result.current.input.percent).toBe('4');
      expect(result.current.q.protectionRate).toBeUndefined();
      await poll(reason === 'amount' ? '0.0055' : '0.00275');
      rerender();
      expect(result.current.input.percent).toBe('4');
      expect(
        result.current.q.quote?.quoteResultCtx?.cowTwap?.minPartLimit,
      ).toBe(reason === 'amount' ? '2640000000000000' : '1320000000000000');
    },
  );

  it('does not change the signed minimum on an ambiguous grouped replacement', async () => {
    mockTotal('0.1');
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    act(() => result.current.input.change('rate', '30.12'));
    rerender();
    act(() => result.current.input.blur('rate'));
    const limit = () =>
      result.current.q.quote?.quoteResultCtx?.cowTwap?.minPartLimit;
    const locked = limit();
    expect(locked).toBe('49800796812749004');
    act(() => result.current.input.change('rate', '30,123'));
    rerender();
    expect(limit()).toBe(locked);
    expect(result.current.input.rate).toBe('30.12');
  });

  it('holds the last edited field through amount changes and refreshes only its counterpart', async () => {
    const poll = mockTotal('0.0025');
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    act(() => result.current.input.change('rate', '1250'));
    rerender();
    act(() => result.current.input.blur('rate'));
    mockFromAmount = '6';
    rerender();
    expect(result.current.input.rate).toBe('1250');
    expect(result.current.q.quote).toBeUndefined();
    await poll('0.0055');
    rerender();
    expect(result.current.input.rate).toBe('1250');
    expect(result.current.input.percent).toBe('12.73');
    act(() => result.current.input.change('percent', '4'));
    rerender();
    act(() => result.current.input.blur('percent'));
    mockFromAmount = '3';
    rerender();
    expect(result.current.input.percent).toBe('4');
    expect(result.current.q.quote).toBeUndefined();
    await poll('0.00275');
    rerender();
    expect(result.current.input.percent).toBe('4');
    expect(result.current.q.quote?.quoteResultCtx?.cowTwap?.minPartLimit).toBe(
      '1320000000000000',
    );
  });

  it('keeps an invalid locked inverse invalid after appending a zero', async () => {
    const poll = mockTotal('0.0025');
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    act(() => result.current.input.change('rate', '1502'));
    rerender();
    act(() => result.current.input.blur('rate'));
    await poll('0.001997536636');
    rerender();
    act(result.current.input.reverse);
    expect(result.current.input.visibleError).toBe('minProtection');
    const inverse = result.current.input.rate;
    act(() => result.current.input.change('rate', `${inverse}0`));
    rerender();
    act(() => result.current.input.blur('rate'));
    act(result.current.input.reverse);
    expect(result.current.input.rate).toBe('1502');
    expect(result.current.input.visibleError).toBe('minProtection');
    expect(result.current.q.quote).toBeUndefined();
    expect(result.current.q.protectionRate?.rate).toBe('1502');
  });

  it('tracks both checkbox directions and keeps only the latest valid check time', async () => {
    const interaction = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapInteraction',
    );
    mockTotal('0.0025');
    const { result, rerender } = renderHook(() =>
      useSwapTwapQuote({ visitId: 'visit' }),
    );
    await flushQuoteDebounce();
    act(() => result.current.handlePriceProtectionChange(50));
    rerender();
    const toggle = (checked: boolean) => {
      jest.setSystemTime(Date.now() + 1000);
      const changedAtMs = Date.now();
      act(() => result.current.setPriceProtectionConfirmed(checked));
      rerender();
      return changedAtMs;
    };
    const first = toggle(true);
    expect(result.current.priceProtectionConfirmedAtMs).toBe(first);
    const undo = toggle(false);
    expect(result.current.priceProtectionConfirmedAtMs).toBeUndefined();
    expect(result.current.formError).toBe(
      ESwapTwapFormError.PROTECTION_NOT_CONFIRMED,
    );
    const last = toggle(true);
    expect(result.current.priceProtectionConfirmedAtMs).toBe(last);
    const common = { visitId: 'visit', protectionRange: 50 };
    expect(interaction.mock.calls.map(([event]) => event)).toEqual([
      {
        ...common,
        action: 'protectionConfirm',
        checked: true,
        changedAtMs: first,
      },
      {
        ...common,
        action: 'protectionUncheck',
        checked: false,
        changedAtMs: undo,
      },
      {
        ...common,
        action: 'protectionConfirm',
        checked: true,
        changedAtMs: last,
      },
    ]);
    interaction.mockRestore();
  });

  it('preserves a locked minimum through equivalent percent edits and polls up to the confirmed ceiling', async () => {
    const poll = mockTotal('0.0025');
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    act(() => result.current.input.change('rate', '1500.01'));
    rerender();
    act(() => result.current.input.blur('rate'));
    act(() => result.current.q.setPriceProtectionConfirmed(true));
    rerender();
    const minimum = () =>
      result.current.q.quote?.quoteResultCtx?.cowTwap?.minPartLimit;
    const original = minimum();
    expect(original).toBeDefined();
    expect(result.current.input.percent).toBe('20.01');
    // Choose a rate whose derived percentage ends in a zero.
    act(() => result.current.input.change('rate', '1501.8'));
    rerender();
    act(() => result.current.input.blur('rate'));
    expect(result.current.q.priceProtectionConfirmed).toBe(false);
    expect(result.current.input.percent).toBe('20.1');
    act(() => result.current.q.setPriceProtectionConfirmed(true));
    rerender();
    const confirmedAtMs = Date.now();
    const locked = minimum();
    expect(locked).toBeDefined();
    expect(locked).not.toBe(original);
    act(() => result.current.input.change('percent', '20.10'));
    rerender();
    act(() => result.current.input.blur('percent'));
    for (const total of ['0.00245', '0.0025']) {
      await poll(total);
      rerender();
      expect(result.current.q.priceProtectionConfirmed).toBe(true);
      expect(result.current.q.priceProtectionConfirmedAtMs).toBe(confirmedAtMs);
      expect(result.current.input.rate).toBe('1501.8');
      expect(minimum()).toBe(locked);
      expect(result.current.q.quote?.raw.quoteResultCtx).toMatchObject({
        cowTwap: { minPartLimit: locked },
      });
    }
    await poll('0.00251');
    expect(result.current.q.priceProtectionConfirmed).toBe(false);
    expect(result.current.q.priceProtectionConfirmedAtMs).toBeUndefined();
    expect(result.current.q.formError).toBe(
      ESwapTwapFormError.PROTECTION_NOT_CONFIRMED,
    );
    await poll('0.0025');
    expect(result.current.q.priceProtectionConfirmed).toBe(false);
  });

  it('does not revive confirmation after a fixed rate leaves the valid protection range', async () => {
    const poll = mockTotal('0.0025');
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    act(() =>
      result.current.handlePriceProtectionChange(20, true, {
        rate: '1500',
        toIsBase: true,
      }),
    );
    rerender();
    act(() => result.current.setPriceProtectionConfirmed(true));
    rerender();
    expect(result.current.priceProtectionConfirmed).toBe(true);
    await poll('0.0019');
    expect(result.current.quote).toBeUndefined();
    await poll('0.0025');
    expect(result.current.priceProtectionConfirmed).toBe(false);
    expect(result.current.formError).toBe(
      ESwapTwapFormError.PROTECTION_NOT_CONFIRMED,
    );
  });

  it.each(['amount', 'parts', 'interval', 'recipient', 'account'])(
    'invalidates confirmation when %s changes',
    async (field) => {
      mockTotal('0.0025');
      const { result, rerender } = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      act(() => result.current.handlePriceProtectionChange(26));
      rerender();
      act(() => result.current.setPriceProtectionConfirmed(true));
      rerender();
      expect(result.current.priceProtectionConfirmed).toBe(true);
      if (field === 'amount') mockFromAmount = '4';
      if (field === 'parts') mockNumberOfParts = 3;
      if (field === 'interval') mockIntervalSeconds = 7200;
      if (field === 'recipient') mockRecipient = '0x123';
      if (field === 'account') mockAccountId = 'other';
      rerender();
      expect(result.current.priceProtectionConfirmed).toBe(false);
      expect(result.current.priceProtectionConfirmedAtMs).toBeUndefined();
      expect(mockPriceProtectionConfirmed).toBeUndefined();
    },
  );

  it('allows a valid correction after a poll moves a locked inverse out of range', async () => {
    const poll = mockTotal('0.002128');
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    act(result.current.input.reverse);
    act(() => result.current.input.change('rate', '0.00050000000001'));
    rerender();
    act(() => result.current.input.blur('rate'));
    await poll('0.001500150015001501');
    act(result.current.input.reverse);
    expect(result.current.input.visibleError).toBe('minProtection');
    expect(result.current.input.rate).not.toBe('2000');
    act(() => result.current.input.change('rate', ''));
    act(() => result.current.input.change('rate', '2000'));
    rerender();
    act(() => result.current.input.blur('rate'));
    expect(result.current.input.invalid).toBe(false);
    expect(result.current.input.rate).toBe('2000');
    expect(result.current.input.percent).toBe('0.02');
  });

  it('loads only the dependent field while re-quoting and stops on error', async () => {
    mockTotal('0.002128');
    const { result, rerender } = renderHook(useForm);
    expect(result.current.input.loadingRate).toBe(true);
    await flushQuoteDebounce();
    expect(result.current.input.loadingRate).toBe(false);
    act(() => result.current.input.change('rate', '1511'));
    rerender();
    act(() => result.current.input.blur('rate'));
    mockNumberOfParts = 3;
    mockFetchTwapQuote.mockResolvedValueOnce(buildErrorAnswer('failed'));
    rerender();
    expect(result.current.input.loadingPercent).toBe(true);
    expect(result.current.input.rate).toBe('1511');
    expect(result.current.input.protection).toBeUndefined();
    expect(result.current.q.quote).toBeUndefined();
    await flushQuoteDebounce();
    expect(result.current.input.loadingPercent).toBe(false);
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
      expect.any(String),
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
        expect.any(String),
      );
      expect(result.current.quoteError).toBe('Pair not supported');
      expect(mockToTokenAmount.value).toBe('');
    },
  );

  it('drops the previous minimum on the first render after editing the amount', async () => {
    const message = 'Montant minimum requis 1.000194 USDC';
    mockFetchTwapQuote.mockResolvedValue(buildErrorAnswer(message));
    const errors: (string | undefined)[] = [];
    const { result, rerender } = renderHook(() => {
      const state = useSwapTwapQuote();
      useLayoutEffect(() => {
        errors.push(state.quoteError);
      });
      return state;
    });
    await flushQuoteDebounce();
    expect(result.current.quoteError).toBe(message);
    errors.length = 0;
    mockFromAmount = '1.8';
    rerender();
    expect(errors).not.toContain(message);
  });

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
      expect.any(String),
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
      expect.any(String),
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

    const { rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    expect(mockToTokenAmount.value).toBe('0.5');

    mockFromAmount = '0.000000000000000001';
    rerender();

    expect(mockToTokenAmount.value).toBe('0');
  });

  it('keeps the rate across quote refreshes and distinct edits within the same basis point', async () => {
    let toAmount = '0.002128';
    mockFetchTwapQuote.mockImplementation(async (params) => ({
      ...buildScheduledQuote(
        params,
        getSwapTwapMinPartLimit({
          toAmount,
          toDecimals: 18,
          priceProtectionPercent: params.priceProtectionPercent,
          numberOfParts: 2,
        }),
      ),
      toAmount,
    }));
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    const setRate = (rate: string) => {
      act(() =>
        result.current.handlePriceProtectionChange(6.02, true, {
          rate,
          toIsBase: true,
        }),
      );
      rerender();
    };
    // Each part sells 1.5 USDC. At 1500 USDC per ETH it must buy 0.001 ETH.
    setRate('1500');
    const minimum = () =>
      result.current.quote?.quoteResultCtx?.cowTwap?.minPartLimit;
    expect(minimum()).toBe('1000000000000000');
    expect(result.current.quote?.raw.quoteResultCtx).toMatchObject({
      cowTwap: { minPartLimit: minimum() },
    });
    const percent = result.current.priceProtectionPercent;
    setRate('1500.01');
    expect(result.current.priceProtectionPercent).toBe(percent);
    expect(minimum()).not.toBe('1000000000000000');
    expect(minimum()).toBeDefined();
    setRate('1500');
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);

    const refresh = async (total: string) => {
      toAmount = total;
      await act(async () => {
        result.current.refreshQuote();
        await Promise.resolve();
      });
    };
    act(() => result.current.setPriceProtectionConfirmed(true));
    rerender();
    await refresh('0.0025');
    expect(result.current.priceProtectionPercent).toBe(20);
    expect(result.current.priceProtectionConfirmed).toBe(false);
    expect(result.current.formError).toBe(
      ESwapTwapFormError.PROTECTION_NOT_CONFIRMED,
    );
    expect(minimum()).toBe('1000000000000000');
    await refresh('0.0019');
    expect(result.current.quote).toBeUndefined();
    expect(result.current.protectionRate?.rate).toBe('1500');
    act(() => result.current.handlePriceProtectionChange(5));
    rerender();
    expect(result.current.protectionRate).toBeUndefined();
    expect(minimum()).toBe('902500000000000');
  });

  it('drops a locked rate on a pair change and never falls back to a nonmatching minimum', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params, '1000000000000000'),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    await flushQuoteDebounce();
    act(() =>
      result.current.handlePriceProtectionChange(6.02, true, {
        rate: '1500',
        toIsBase: true,
      }),
    );
    rerender();
    expect(result.current.quote).toBeUndefined();
    act(() => result.current.setPriceProtectionConfirmed(true));
    rerender();
    mockToToken = daiToken;
    rerender();
    expect(result.current.protectionRate).toBeUndefined();
    expect(result.current.priceProtectionPercent).toBe(5);
    expect(mockPriceProtectionEdited).toBe(false);
    expect(mockPriceProtectionConfirmed).toBeUndefined();
    mockToToken = ethToken;
    rerender();
    expect(result.current.protectionRate).toBeUndefined();
    expect(result.current.quote).toBeUndefined();
  });

  it('keeps an explicitly entered percentage on a pair change', () => {
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    act(() => result.current.handlePriceProtectionChange(7));
    mockToToken = daiToken;
    rerender();
    expect(result.current.priceProtectionPercent).toBe(7);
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

    expect(result.current.quoteFeeStatus).toBe('ready');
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

  it('skips a stale interval error and reports only the replacement quote', async () => {
    const event = jest.spyOn(defaultLogger.swap.swapQuote, 'swapQuote');
    const old = Promise.withResolvers<ISwapTwapQuoteResult>();
    mockFetchTwapQuote
      .mockReturnValueOnce(old.promise)
      .mockImplementation(async (params) => buildScheduledQuote(params));
    const { result, rerender } = renderHook(() =>
      useSwapTwapQuote({ visitId: 'visit' }),
    );
    await flushQuoteDebounce();
    mockIntervalSeconds = 14_400;
    rerender();
    await act(async () => {
      old.resolve(buildErrorAnswer('twap__interval_invalid'));
    });
    await flushQuoteDebounce();
    expect(
      result.current.quote?.quoteResultCtx?.cowTwap?.timeBetweenParts,
    ).toBe(14_400);
    expect(event.mock.calls.map(([item]) => item.status)).toEqual(['success']);
    event.mockRestore();
  });

  it('keeps a request in flight when the interval changes, and answers with the new interval', async () => {
    const event = jest.spyOn(defaultLogger.swap.swapQuote, 'swapQuote');
    mockPriceProtectionEdited = true;
    let resolveQuote: (() => void) | undefined;
    mockFetchTwapQuote.mockImplementation(
      (params) =>
        new Promise<ISwapTwapQuoteResult>((resolve) => {
          resolveQuote = () => resolve(buildScheduledQuote(params));
        }),
    );
    const { result, rerender } = renderHook(() =>
      useSwapTwapQuote({ visitId: 'visit' }),
    );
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
    expect(event.mock.calls.map(([item]) => item.status)).toEqual(['success']);
    event.mockRestore();
  });

  it('keeps a re-entered default percentage when the schedule changes tiers', async () => {
    mockFetchTwapQuote.mockImplementation(async (params) =>
      buildScheduledQuote(params),
    );
    const { result, rerender } = renderHook(useForm);
    await flushQuoteDebounce();
    expect(result.current.input.percent).toBe('5');

    act(() => result.current.input.change('percent', ''));
    act(() => result.current.input.change('percent', '5'));
    act(() => result.current.input.blur('percent'));
    mockIntervalSeconds = 86_400;
    rerender();

    expect(result.current.input.percent).toBe('5');
    expect(result.current.q.quote?.quoteResultCtx?.cowTwap).toMatchObject({
      timeBetweenParts: 86_400,
      minPartLimit: minPartLimitAt(5),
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

  it.each([{ numberOfParts: 3 }, { timeBetweenParts: 7200 }])(
    'hides the fee when the returned schedule differs from the request (%j)',
    async (schedule) => {
      mockFetchTwapQuote.mockImplementation(async (params) =>
        buildScheduledQuote({ ...params, ...schedule }),
      );
      const { result } = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      expect(result.current.quote?.quoteResultCtx?.cowTwap).toMatchObject(
        schedule,
      );
      expect(result.current.quoteFeeStatus).toBeUndefined();
    },
  );

  it.each(['Network error', ''])(
    'hides old fees during a silent poll and after a failure (%s)',
    async (message) => {
      const next = Promise.withResolvers<ISwapTwapQuoteResult>();
      mockFetchTwapQuote
        .mockImplementationOnce(async (params) => ({
          ...buildScheduledQuote(params),
          errorMessage: '',
        }))
        .mockReturnValueOnce(next.promise);
      const { result } = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      expect(result.current.quoteFeeStatus).toBe('ready');
      const previous = result.current.quote;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(15_000);
      });
      expect(result.current.quote).toBe(previous);
      expect(result.current.quoteLoading).toBe(false);
      expect(result.current.quoteFeeStatus).toBe('refreshing');
      await act(async () => {
        next.reject(new Error(message));
      });
      expect(result.current.quote).toBe(previous);
      expect(result.current.quoteFeeStatus).toBeUndefined();
    },
  );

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

  it.each(['acc-1', 'acc-2'])(
    'waits for the account before reusing a restored Max input with %s',
    async (accountId) => {
      mockMaxSnapshot = buildSwapMaxAmountSnapshot({
        token: mockFromToken,
        rawAmount: mockFromAmount,
        accountId: mockAccountId,
        accountAddress: mockUserAddress,
      });
      mockAddressReady = false;
      const { result, rerender } = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      expect(mockFetchTwapQuote).not.toHaveBeenCalled();
      expect(mockSetFromTokenAmount).not.toHaveBeenCalled();

      mockAddressReady = true;
      mockAccountId = accountId;
      rerender();
      await flushQuoteDebounce();
      if (accountId === 'acc-1') {
        expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
        expect(mockSetFromTokenAmount).not.toHaveBeenCalled();
        expect(result.current.fromAmount).toBe('3');
      } else {
        expect(mockFetchTwapQuote).not.toHaveBeenCalled();
        expect(mockSetFromTokenAmount).toHaveBeenCalledTimes(1);
        expect(result.current.fromAmount).toBe('');
      }
    },
  );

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
      expect.any(String),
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
      expect.any(String),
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

  it.each([true, false])(
    'retries a fixed rate once when a stricter minimum cannot be reused (recovers: %s)',
    async (recovers) => {
      mockFetchTwapQuote.mockImplementation(async (params) => {
        if (recovers && params.timeBetweenParts === 14_400)
          return buildScheduledQuote(params);
        const minimum =
          BigInt(minPartLimitAt(params.priceProtectionPercent)) + 1n;
        return buildScheduledQuote(params, minimum.toString());
      });
      const { result, rerender } = renderHook(() => useSwapTwapQuote());
      await flushQuoteDebounce();
      act(() =>
        result.current.handlePriceProtectionChange(6.02, true, {
          rate: '1500',
          toIsBase: true,
        }),
      );
      mockIntervalSeconds = 14_400;
      rerender();
      expect(result.current.quote).toBeUndefined();
      await flushQuoteDebounce();
      await flushQuoteDebounce();
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
      expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
        expect.objectContaining({ timeBetweenParts: 14_400 }),
        expect.any(String),
      );
      if (recovers) {
        expect(result.current.quote?.quoteResultCtx?.cowTwap).toMatchObject({
          timeBetweenParts: 14_400,
          minPartLimit: '1000000000000000',
        });
      } else {
        expect(result.current.quote).toBeUndefined();
      }
    },
  );

  it('retries an interval error for a fixed rate once after the schedule changes', async () => {
    mockFetchTwapQuote.mockResolvedValue(
      buildErrorAnswer('twap__interval_invalid'),
    );
    const { result, rerender } = renderHook(() => useSwapTwapQuote());
    act(() =>
      result.current.handlePriceProtectionChange(5, true, {
        rate: '1500',
        toIsBase: true,
      }),
    );
    rerender();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
    mockIntervalSeconds = 14_400;
    rerender();
    await flushQuoteDebounce();
    await flushQuoteDebounce();
    expect(mockFetchTwapQuote).toHaveBeenCalledTimes(2);
    expect(mockFetchTwapQuote).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeBetweenParts: 14_400 }),
      expect.any(String),
    );
    expect(result.current.quote).toBeUndefined();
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

  it.each([
    'twap__part_amount_too_small',
    'Montant minimum requis 1.000194 USDC',
    '最低金額要求 1.000194 USDC',
  ])(
    'keeps the minimum size message %s when only the interval or protection changes',
    async (message) => {
      const event = jest.spyOn(defaultLogger.swap.swapQuote, 'swapQuote');
      mockPriceProtectionEdited = true;
      mockFetchTwapQuote.mockImplementation(async () =>
        buildErrorAnswer(message),
      );
      const { result, rerender } = renderHook(() =>
        useSwapTwapQuote({ visitId: 'visit' }),
      );
      await flushQuoteDebounce();

      mockIntervalSeconds = 14_400;
      mockPriceProtectionPercent = 8;
      rerender();
      expect(result.current.formError).toBe(ESwapTwapFormError.PART_TOO_SMALL);
      await flushQuoteDebounce();
      expect(result.current.formError).toBe(ESwapTwapFormError.PART_TOO_SMALL);
      expect(mockFetchTwapQuote).toHaveBeenCalledTimes(1);
      expect(event.mock.calls.map(([item]) => item.reason)).toEqual([
        'partTooSmall',
      ]);
      event.mockRestore();
    },
  );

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
      const hook = renderHook(() => useSwapTwapQuote({ visitId: 'visit' }));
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
      const event = jest.spyOn(defaultLogger.swap.swapQuote, 'swapQuote');
      const { result } = await renderWithExpiredQuote();
      await elapse(delay);
      expect(result.current.quote).toBeDefined();
      expect(result.current.quoteExpired).toBe(true);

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
      expect(result.current.quoteExpired).toBe(false);
      expect(result.current.quoteLoading).toBe(false);
      expect(event.mock.calls.map(([item]) => item.trigger)).toEqual([
        'input',
        'expired',
      ]);
      event.mockRestore();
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
      expect(result.current.quoteExpired).toBe(false);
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
