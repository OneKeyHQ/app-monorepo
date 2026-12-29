/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { USD_AI_ARBITRUM_ADDRESSES, createUSDaiFundingPlan } from './planner';
import {
  DEFAULT_USD_AI_ROUTE_LOGOS,
  getUSDaiProgress,
  usdAiScope,
} from './usdAiFundingStore';
import {
  useUSDaiResumeApprovals,
  useUSDaiTokenMetadata,
  useUSDaiUsdcQuote,
} from './useUSDaiFundingExecution';

const mockMetadata = jest.fn<
  Promise<{ price: string; logoURI: string }[]>,
  [unknown]
>();
const mockAllowance = jest.fn<
  Promise<{ isApproved: boolean }>,
  [
    {
      tokenAddress: string;
      spenderAddress: string;
      amount: string;
    },
  ]
>();
const mockAssets = jest.fn<Promise<string>, [string]>();
const mockProjection = jest.fn(async (_params: unknown) => ({ rewards: [] }));
const mockQuote = jest.fn<
  Promise<Record<string, unknown>>,
  [{ usdAiRoute?: string }]
>(async (_options: { usdAiRoute?: string }) => ({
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
      fetchApproveAllowanceForDisplay: (params: {
        tokenAddress: string;
        spenderAddress: string;
        amount: string;
      }) => mockAllowance(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwapHistory', () => ({}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({
  fetchEarnSwapQuote: (options: { usdAiRoute?: string }) => mockQuote(options),
}));
let mockUseRealSpender = false;
jest.mock('../../Earn/pages/EarnRouter/earnRouter.utils', () => {
  const actual = jest.requireActual<
    typeof import('../../Earn/pages/EarnRouter/earnRouter.utils')
  >('../../Earn/pages/EarnRouter/earnRouter.utils');
  return {
    ...actual,
    getEarnSwapSpender: (
      ...args: Parameters<typeof actual.getEarnSwapSpender>
    ) => (mockUseRealSpender ? actual.getEarnSwapSpender(...args) : undefined),
  };
});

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
  mockUseRealSpender = false;
  mockQuote.mockReset().mockImplementation(async () => ({
    info: { provider: 'SwapLifi' },
    toAmount: '4.8',
    fee: { estimatedFeeFiatValue: 0.42 },
  }));
  mockAllowance.mockReset().mockResolvedValue({ isApproved: true });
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

it('invalidates and refetches the same amount when quoteRevision, currencyId or locale changes (OK-69505, OK-69509)', async () => {
  const { result, rerender } = renderHook(useUSDaiUsdcQuote, { initialProps });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(result.current.receiveShareAmount).toBe('4.8');
  expect(mockQuote).toHaveBeenCalledTimes(2);

  rerender({ ...initialProps, quoteRevision: 1 });
  expect(result.current.activeSwapQuote).toBeUndefined();
  expect(result.current.isQuoting).toBe(true);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockQuote).toHaveBeenCalledTimes(4);

  rerender({ ...initialProps, quoteRevision: 1, currencyId: 'cny' });
  expect(result.current.activeSwapQuote).toBeUndefined();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockQuote).toHaveBeenCalledTimes(6);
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

it('detects required USDC approval via trusted LI.FI router even when quote omits allowanceTarget (OK-69507)', async () => {
  const lifiRouter = '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';
  mockQuote.mockResolvedValue({
    info: { provider: 'SwapLifi' },
    toAmount: '4.8',
    approvedInfo: { isApproved: false },
    quoteResultCtx: {
      lifiQuoteResultCtx: {
        stepInfo: {
          estimate: { approvalAddress: lifiRouter },
        },
      },
    },
  });
  mockAllowance.mockResolvedValueOnce({ isApproved: false });

  const { result, rerender } = renderHook(useUSDaiUsdcQuote, { initialProps });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });

  expect(mockAllowance).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenAddress: ArbitrumUSDC,
      spenderAddress: lifiRouter,
      amount: '5',
    }),
  );
  expect(result.current.needsSwapApproval).toBe(true);

  // When on-chain allowance for the trusted LI.FI router is already sufficient, do not show Approve and Swap
  mockAllowance.mockResolvedValueOnce({ isApproved: true });
  rerender({ ...initialProps, quoteRevision: 1 });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(result.current.needsSwapApproval).toBe(false);

  // Real getEarnSwapSpender path: completely omitted target falls back to trusted LI.FI router, while untrusted target is never queried
  mockUseRealSpender = true;
  mockAllowance.mockClear();
  mockAllowance.mockResolvedValueOnce({ isApproved: false });
  mockQuote.mockResolvedValue({
    info: { provider: 'SwapLifi' },
    toAmount: '4.8',
    approvedInfo: { isApproved: false },
  });
  rerender({ ...initialProps, quoteRevision: 2 });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockAllowance).toHaveBeenCalledWith(
    expect.objectContaining({ spenderAddress: lifiRouter }),
  );
  expect(result.current.needsSwapApproval).toBe(true);

  mockAllowance.mockClear();
  mockQuote.mockResolvedValue({
    info: { provider: 'SwapLifi' },
    toAmount: '4.8',
    approvedInfo: {
      isApproved: false,
      allowanceTarget: '0xdeadbeef00000000000000000000000000000000',
    },
  });
  rerender({ ...initialProps, quoteRevision: 3 });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(mockAllowance).not.toHaveBeenCalled();
});

it('queries remaining Route C allowances during persisted resume without re-quoting Swap (OK-69512)', async () => {
  const identity = {
    accountId: initialProps.accountId,
    networkId: initialProps.networkId,
    accountAddress: initialProps.accountAddress,
    vault: initialProps.vault,
  };
  const plan = createUSDaiFundingPlan({
    ...identity,
    id: 'plan-1',
    route: 'route_c_pyusd_mint',
    amount: '10',
  });
  const swapProgress = getUSDaiProgress(identity, [
    {
      scope: usdAiScope(plan, 'swap'),
      funding: {
        status: 'funded',
        txId: '0xswap',
        intentAmount: '10',
        receivedAmount: '9.98',
      },
    },
  ]);
  expect(swapProgress.kind).toBe('resume');

  mockAllowance
    .mockResolvedValueOnce({ isApproved: true })
    .mockResolvedValueOnce({ isApproved: true });

  const { result, rerender } = renderHook(useUSDaiResumeApprovals, {
    initialProps: {
      accountId: identity.accountId,
      accountAddress: identity.accountAddress,
      networkId: identity.networkId,
      progress: swapProgress,
      resumeAmount: undefined,
      enabled: true,
    } as Parameters<typeof useUSDaiResumeApprovals>[0],
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  // While resume balance is still unresolved (resumeAmount === undefined), do NOT query allowance with raw 9.98 receipt amount
  expect(mockAllowance).not.toHaveBeenCalled();
  expect(result.current).toBeUndefined();

  // Once spendable balance resolves to '8' (< '9.98'), allowance is checked for '8' only
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: swapProgress,
    resumeAmount: '8',
    enabled: true,
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  expect(mockQuote).not.toHaveBeenCalled();
  expect(result.current).toEqual({ pyusd: 'satisfied', usdAi: 'satisfied' });
  expect(mockAllowance).toHaveBeenCalledTimes(2);
  expect(mockAllowance).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      tokenAddress: ArbitrumPYUSD,
      spenderAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      amount: '8',
    }),
  );
  expect(mockAllowance).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      tokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      spenderAddress: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      amount: '8',
    }),
  );

  // Resume after Mint completed: only USDai -> sUSDai allowance needs to be checked
  mockAllowance.mockClear();
  mockAllowance.mockResolvedValueOnce({ isApproved: true });
  const mintProgress = getUSDaiProgress(identity, [
    {
      scope: usdAiScope(plan, 'mint_usdai'),
      funding: {
        status: 'funded',
        txId: '0xmint',
        intentAmount: '9.98',
        receivedAmount: '9.98',
      },
    },
  ]);
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: mintProgress,
    resumeAmount: '9.98',
    enabled: true,
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

  expect(mockAllowance).toHaveBeenCalledTimes(1);
  expect(mockAllowance).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      spenderAddress: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
      amount: '9.98',
    }),
  );
  expect(result.current).toEqual({ pyusd: 'satisfied', usdAi: 'satisfied' });

  // Recheck while initial Swap is still pending: never compares PYUSD/USDai allowances against pre-swap USDC input ('10')
  mockAllowance.mockClear();
  const swapRecheck = getUSDaiProgress(identity, [
    {
      scope: usdAiScope(plan, 'swap'),
      funding: {
        status: 'submitted',
        txId: '0xswap-pending',
        intentAmount: '10',
      },
    },
  ]);
  expect(swapRecheck.kind).toBe('recheck');
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: swapRecheck,
    resumeAmount: undefined,
    enabled: true,
  });
  expect(result.current).toEqual({ pyusd: 'unknown', usdAi: 'unknown' });
  expect(mockAllowance).not.toHaveBeenCalled();

  // Recheck while USD.AI mint is pending: uses swap receivedAmount ('9.98'), not initial USDC ('10')
  mockAllowance.mockClear();
  mockAllowance.mockResolvedValueOnce({ isApproved: true });
  const swapScope = usdAiScope(plan, 'swap');
  const mintRecheck = getUSDaiProgress(identity, [
    {
      scope: swapScope,
      funding: {
        status: 'funded',
        txId: '0xswap',
        intentAmount: '10',
        receivedAmount: '9.98',
      },
    },
    {
      scope: usdAiScope(plan, 'mint_usdai'),
      funding: {
        status: 'submitted',
        txId: '0xmint-pending',
        source: { scope: swapScope, txId: '0xswap' },
      },
    },
  ]);
  expect(mintRecheck.kind).toBe('recheck');
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: mintRecheck,
    resumeAmount: undefined,
    enabled: true,
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockAllowance).toHaveBeenCalledTimes(1);
  expect(mockAllowance).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
      amount: '9.98',
    }),
  );

  // Recheck while final stake is pending: returns satisfied immediately with zero allowance queries
  mockAllowance.mockClear();
  const mintScope = usdAiScope(plan, 'mint_usdai');
  const stakeRecheck = getUSDaiProgress(identity, [
    {
      scope: mintScope,
      funding: {
        status: 'funded',
        txId: '0xmint',
        intentAmount: '9.98',
        receivedAmount: '9.98',
      },
    },
    {
      scope: usdAiScope(plan, 'stake'),
      funding: {
        status: 'submitted',
        txId: '0xstake-pending',
        intentAmount: '9.98',
        source: { scope: mintScope, txId: '0xmint' },
      },
    },
  ]);
  expect(stakeRecheck.kind).toBe('recheck');
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: stakeRecheck,
    resumeAmount: undefined,
    enabled: true,
  });
  expect(result.current).toEqual({ pyusd: 'satisfied', usdAi: 'satisfied' });
  expect(mockAllowance).not.toHaveBeenCalled();

  // Repeat recovery lifecycle (`8 / required -> undefined -> 8 / pending -> 8 / satisfied`) must NOT revive stale `required`
  mockAllowance.mockClear();
  mockAllowance
    .mockResolvedValueOnce({ isApproved: false })
    .mockResolvedValueOnce({ isApproved: false });
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: swapProgress,
    resumeAmount: '8',
    enabled: true,
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(result.current).toEqual({ pyusd: 'required', usdAi: 'required' });

  // Funding group refresh invalidates resumeAmount back to undefined
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: swapProgress,
    resumeAmount: undefined,
    enabled: true,
  });
  expect(result.current).toBeUndefined();

  // Balance resolves to '8' again while new allowance RPC is still pending: must stay undefined, never reviving stale `required`
  let resolveSecondPyusd!: (val: { isApproved: boolean }) => void;
  let resolveSecondUsdAi!: (val: { isApproved: boolean }) => void;
  mockAllowance
    .mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSecondPyusd = res;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSecondUsdAi = res;
        }),
    );
  rerender({
    accountId: identity.accountId,
    accountAddress: identity.accountAddress,
    networkId: identity.networkId,
    progress: swapProgress,
    resumeAmount: '8',
    enabled: true,
  });
  expect(result.current).toBeUndefined();

  await act(async () => {
    resolveSecondPyusd({ isApproved: true });
    resolveSecondUsdAi({ isApproved: true });
    await Promise.resolve();
  });
  expect(result.current).toEqual({ pyusd: 'satisfied', usdAi: 'satisfied' });
});
