/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { DEFAULT_USD_AI_ROUTE_LOGOS } from './usdAiFundingStore';
import {
  useUSDaiTokenMetadata,
  useUSDaiUsdcQuote,
} from './useUSDaiFundingExecution';

const mockMetadata = jest.fn<
  Promise<{ price: string; logoURI: string }[]>,
  [unknown]
>();
const mockAssets = jest.fn<Promise<string>, [string]>();
const mockProjection = jest.fn(async (_params: unknown) => ({ rewards: [] }));
const mockQuote = jest.fn(async (_options: { usdAiRoute?: string }) => ({
  info: { provider: 'SwapLifi' },
  toAmount: '4.8',
  fee: { estimatedFeeFiatValue: 0.42 },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getTransactionConfirmation: (params: unknown) => mockProjection(params),
      getUSDaiAssetsForShares: (shares: string) => mockAssets(shares),
    },
    serviceSwap: {
      fetchSwapTokenDetails: (params: unknown) => mockMetadata(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwapHistory', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({
  fetchEarnSwapQuote: (options: { usdAiRoute?: string }) => mockQuote(options),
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
  mockAssets.mockReset().mockResolvedValue('5.12');
  mockProjection.mockClear();
  mockMetadata.mockReset();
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
  expect(mockQuote.mock.calls.map(([options]) => options.usdAiRoute)).toEqual([
    'route_a_direct_susdai',
    'route_c_pyusd_mint',
  ]);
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

it('reports only a classified metadata failure while retaining usable token previews', async () => {
  const diagnostic = jest.spyOn(
    defaultLogger.staking.page,
    'workflowDiagnostic',
  );
  try {
    mockMetadata
      .mockRejectedValueOnce({
        message: initialProps.accountAddress,
        code: 'ERR_NETWORK',
      })
      .mockResolvedValueOnce([{ price: '1.01', logoURI: 'pyusd-logo' }]);
    const { result, rerender } = renderHook(useUSDaiTokenMetadata, {
      initialProps,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    for (const address of [ArbitrumSUSDai, ArbitrumPYUSD]) {
      expect(mockMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          contractAddress: address,
          throwOnError: true,
        }),
      );
    }
    expect(result.current.sUSDaiPriceUsd).toBe('1');
    expect(result.current.pyusdPriceUsd).toBe('1.01');
    expect(result.current.logos.pyusd).toBe('pyusd-logo');
    mockMetadata
      .mockResolvedValueOnce([{ price: '1.12', logoURI: 'susdai-logo' }])
      .mockRejectedValueOnce({
        name: 'TimeoutError',
        message: 'private request',
      });
    rerender({ ...initialProps, accountId: 'second payer' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.sUSDaiPriceUsd).toBe('1.12');
    expect(result.current.pyusdPriceUsd).toBe('1.01');
    expect(diagnostic.mock.calls).toEqual([
      [
        {
          flow: 'funding',
          step: 'usdAi.tokenMetadata.sUSDai',
          reason: 'requestFailed',
        },
      ],
      [
        {
          flow: 'funding',
          step: 'usdAi.tokenMetadata.PYUSD',
          reason: 'timeout',
        },
      ],
    ]);
  } finally {
    diagnostic.mockRestore();
  }
});

it('ignores superseded and cancelled token metadata requests', async () => {
  const diagnostic = jest.spyOn(
    defaultLogger.staking.page,
    'workflowDiagnostic',
  );
  try {
    mockMetadata
      .mockRejectedValueOnce({ code: 'ERR_NETWORK' })
      .mockResolvedValueOnce([{ price: '7', logoURI: 'stale' }])
      .mockRejectedValueOnce({ name: 'AbortError' })
      .mockRejectedValueOnce({ code: 'ERR_CANCELED' });
    const { result, rerender } = renderHook(useUSDaiTokenMetadata, {
      initialProps,
    });
    rerender({ ...initialProps, accountId: 'new payer' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockMetadata).toHaveBeenCalledTimes(4);
    expect(diagnostic).not.toHaveBeenCalled();
    expect(result.current.pyusdPriceUsd).toBe('1');
    expect(result.current.logos.pyusd).toBe(DEFAULT_USD_AI_ROUTE_LOGOS.pyusd);
  } finally {
    diagnostic.mockRestore();
  }
});

it('projects rewards from quoted shares and omits the projection if conversion fails', async () => {
  const { result, rerender } = renderHook(useUSDaiUsdcQuote, { initialProps });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockAssets).toHaveBeenCalledWith('4.8');
  expect(mockProjection).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '5.12' }),
  );
  mockAssets.mockRejectedValueOnce(new Error('offline'));
  rerender({ ...initialProps, accountId: 'new payer' });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(result.current.receiveShareAmount).toBe('4.8');
  expect(result.current.confirmation).toBeUndefined();
  expect(result.current.isQuoting).toBe(false);
  expect(mockProjection).toHaveBeenCalledTimes(1);
  rerender({ ...initialProps, preferredRoute: 'route_c_pyusd_mint' });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockProjection).toHaveBeenLastCalledWith(
    expect.objectContaining({ amount: '4.8' }),
  );
  expect(mockAssets).toHaveBeenCalledTimes(2);
});
