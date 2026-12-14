/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { ArbitrumSUSDai } from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { DEFAULT_USD_AI_ROUTE_LOGOS } from './usdAiFundingStore';
import { useUSDaiUsdcQuote } from './useUSDaiFundingExecution';

const mockQuote = jest.fn(async (_options: unknown) => ({
  info: { provider: 'SwapLifi' },
  toAmount: '4.8',
  fee: { estimatedFeeFiatValue: 0.42 },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: { getTransactionConfirmation: async () => ({}) } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwapHistory', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({
  fetchEarnSwapQuote: (options: unknown) => mockQuote(options),
}));
jest.mock('../../Earn/pages/EarnRouter/earnRouter.utils', () => ({
  ...jest.requireActual<
    typeof import('../../Earn/pages/EarnRouter/earnRouter.utils')
  >('../../Earn/pages/EarnRouter/earnRouter.utils'),
  getEarnSwapSpender: () => undefined,
}));

const initialProps: Parameters<typeof useUSDaiUsdcQuote>[0] = {
  networkId: 'evm--42161',
  accountId: 'payer',
  accountAddress: '0x1111111111111111111111111111111111111111',
  vault: ArbitrumSUSDai,
  preferredRoute: 'auto',
  amount: '5',
  logos: DEFAULT_USD_AI_ROUTE_LOGOS,
  enabled: true,
};

beforeEach(() => {
  jest.useFakeTimers();
  mockQuote.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('drops stale previews immediately, including when the payer changes at the same amount', async () => {
  const { result, rerender } = renderHook(useUSDaiUsdcQuote, { initialProps });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(result.current.receiveShareAmount).toBe('4.8');
  expect(result.current.estimatedFeeFiat).toBe(0.42);
  expect(mockQuote).toHaveBeenCalledTimes(2);
  for (const [options] of mockQuote.mock.calls)
    expect(options).toMatchObject({ source: 'earn' });
  rerender({ ...initialProps, preferredRoute: 'route_c_pyusd_mint' });
  expect(result.current.isQuoting).toBe(true);
  expect(result.current.activeSwapQuote).toBeUndefined();
  expect(result.current.estimatedFeeFiat).toBeUndefined();
  expect(result.current.receiveShareAmount).toBe('');
  rerender({ ...initialProps, accountId: 'new payer' });
  expect(result.current.activeSwapQuote).toBeUndefined();
  expect(result.current.confirmation).toBeUndefined();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockQuote).toHaveBeenLastCalledWith(
    expect.objectContaining({
      account: expect.objectContaining({ accountId: 'new payer' }),
    }),
  );
});

it('stops quoting during recovery so retry and resume remain usable', async () => {
  const { result, rerender } = renderHook(useUSDaiUsdcQuote, { initialProps });
  expect(result.current.isQuoting).toBe(true);
  rerender({ ...initialProps, enabled: false });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(result.current.isQuoting).toBe(false);
  expect(mockQuote).not.toHaveBeenCalled();
  expect(result.current.hasNoRoute).toBe(false);
});

it.each([
  ['noRoute', false],
  ['cancelled', false],
  ['unknown', true],
] as const)(
  'keeps route C when route A returns %s',
  async (reason, logFailure) => {
    const diagnostic = jest.spyOn(
      defaultLogger.staking.page,
      'workflowDiagnostic',
    );
    try {
      mockQuote.mockRejectedValueOnce({ reason });
      const { result } = renderHook(useUSDaiUsdcQuote, { initialProps });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(400);
      });
      expect(result.current.activeRoute).toBe('route_c_pyusd_mint');
      expect(result.current.activeSwapQuote?.toAmount).toBe('4.8');
      expect(diagnostic).toHaveBeenCalledTimes(logFailure ? 1 : 0);
      if (logFailure)
        expect(diagnostic).toHaveBeenCalledWith({
          flow: 'funding',
          step: 'usdAi.quoteA',
          reason: 'requestFailed',
        });
    } finally {
      diagnostic.mockRestore();
    }
  },
);
