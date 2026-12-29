/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { USD_AI_ARBITRUM_ADDRESSES, createUSDaiFundingPlan } from './planner';
import { DEFAULT_USD_AI_ROUTE_LOGOS, usdAiScope } from './usdAiFundingStore';
import { useUSDaiFundingExecution } from './useUSDaiFundingExecution';

import type { IEarnFundingGroupRecord } from '../../Earn/pages/EarnRouter/earnFundingRegistry';

const mockBeforeSwap = jest.fn(async () => true);
const mockValidate = jest.fn(async () => true);
const mockSuccess = jest.fn();
const mockBalance = jest.fn<Promise<string | undefined>, [unknown]>();
const mockQuote = jest.fn(async (_route: string) => ({
  minToAmount: '88',
  toAmount: '90',
}));
const mockSwap = jest.fn(async () => ({ signedTx: { txid: 'swap' } }));
const mockSend = jest.fn(async ({ kind }: { kind: string }) => ({
  txId: kind,
}));
const mockRelease = jest.fn<void, unknown[]>();
const mockAllowance = jest.fn(async () => ({ approveAmounted: '100' }));
let mockRows: IEarnFundingGroupRecord[];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      fetchApproveAllowanceForDisplay: () => mockAllowance(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({}),
}));
jest.mock('../../Earn/tasks/taskAccount', () => ({
  isTaskAccountCurrent: async () => true,
}));
jest.mock('../../Earn/pages/EarnRouter/earnFundingRegistry', () => ({
  useEarnFundingGroup: () => mockRows,
  listEarnFundingGroup: async () => mockRows,
  refreshEarnFunding: async () => undefined,
  reserveEarnFunding: () => ({}),
  holdEarnFundingSend: async () => () => undefined,
  releaseEarnFunding: (...args: unknown[]) => mockRelease(...args),
}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwapHistory', () => ({
  createEarnSwapRecovery: () => ({}),
}));
jest.mock('../../Earn/pages/EarnRouter/earnRouterSwap', () => ({
  EarnSwapError: jest.requireActual<
    typeof import('../../Earn/pages/EarnRouter/earnRouterSwap')
  >('../../Earn/pages/EarnRouter/earnRouterSwap').EarnSwapError,
  readEarnSwapBalance: (params: unknown) => mockBalance(params),
  fetchEarnSwapQuote: ({ usdAiRoute }: { usdAiRoute: string }) =>
    mockQuote(usdAiRoute),
  prepareEarnSwap: async () => ({}),
  confirmEarnSwap: () => mockSwap(),
}));
jest.mock('./usdAiSend', () => ({
  USDaiCancelled: class extends Error {},
  createUSDaiConfirmationExpiredError:
    jest.requireActual<typeof import('./usdAiSend')>('./usdAiSend')
      .createUSDaiConfirmationExpiredError,
  isUSDaiConfirmationExpiredError:
    jest.requireActual<typeof import('./usdAiSend')>('./usdAiSend')
      .isUSDaiConfirmationExpiredError,
  sendUSDaiContinuation: (params: { kind: string }) => mockSend(params),
}));
const mockSettle = jest.fn(async ({ kind }: { kind: string }) => ({
  txId: kind,
  credit: kind === 'swap' ? '89.012345' : '88.000000000000000001',
}));
jest.mock('./usdAiSettlement', () => ({
  settleUSDaiStep: (params: { kind: string }) => mockSettle(params),
}));

const route = 'route_c_pyusd_mint';
const amount = '100';
const { pyusd, usdAi, sUSDai } = USD_AI_ARBITRUM_ADDRESSES;
const initialProps = {
  accountId: 'payer',
  accountAddress: '0x1111111111111111111111111111111111111111',
  networkId: 'evm--42161',
  vault: sUSDai,
  protocolLogoURI: 'https://example.org/provider.png',
  logos: DEFAULT_USD_AI_ROUTE_LOGOS,
  currencyInfo: { id: 'usd', symbol: '$' },
  isPaymentIntentCurrent: () => true,
  beforeSwap: mockBeforeSwap,
  validateStakeAmount: mockValidate,
  onSuccess: mockSuccess,
};

function fund(step: Parameters<typeof usdAiScope>[1]) {
  const record = createUSDaiFundingPlan({
    ...initialProps,
    id: 'fixture',
    route,
    amount,
  });
  mockRows = [
    {
      scope: usdAiScope(record, step),
      funding: { status: 'funded', txId: step, receivedAmount: '99' },
    },
  ];
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRows = [];
  mockBalance.mockResolvedValue('100');
});

it('keeps the risk gate without checking direct sUSDai shares as a deposit', async () => {
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  const submit = () =>
    result.current.execute({ route: 'route_a_direct_susdai', amount });
  mockBeforeSwap.mockResolvedValueOnce(false);
  await act(submit);
  expect(mockSwap).not.toHaveBeenCalled();
  await act(submit);
  expect(mockBeforeSwap).toHaveBeenCalledWith();
  expect(mockQuote).toHaveBeenCalledWith('route_a_direct_susdai');
  expect(mockSwap).toHaveBeenCalledTimes(1);
  expect(mockValidate).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockSuccess).toHaveBeenCalledTimes(1);
  expect(mockSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      amount,
      symbol: 'USDC',
      txId: 'swap',
    }),
  );
});

it('checks each settled route C input, even when no approval is needed', async () => {
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  await act(() => result.current.execute({ route, amount }));
  expect(mockQuote).toHaveBeenCalledWith('route_c_pyusd_mint');
  expect(mockValidate.mock.calls).toEqual([
    ['89.012345', { stakeType: 'mint', inputTokenAddress: pyusd }],
    [
      '88.000000000000000001',
      { stakeType: 'normal', inputTokenAddress: usdAi },
    ],
  ]);
  expect(mockSend).toHaveBeenCalledTimes(2);
  for (const [index, kind] of ['mint_usdai', 'stake'].entries()) {
    expect(mockSend).toHaveBeenNthCalledWith(
      index + 1,
      expect.objectContaining({
        kind,
        protocolLogoURI: initialProps.protocolLogoURI,
      }),
    );
  }
  expect(mockSuccess).toHaveBeenCalledTimes(1);
  expect(mockSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      amount: '88.000000000000000001',
      symbol: 'USDai',
      txId: 'stake',
    }),
  );
});

it.each([
  ['swap', pyusd, '89.1234567', '89.123456', 'mint_usdai'],
  [
    'mint_usdai',
    usdAi,
    '89.123456789012345678',
    '89.123456789012345678',
    'stake',
  ],
  ['mint_usdai', usdAi, '113', '99', 'stake'],
] as const)(
  'shows and validates spendable %s credit for %s with balance %s',
  async (step, address, balance, expected, kind) => {
    fund(step);
    mockBalance.mockResolvedValue(balance);
    const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
    await waitFor(() => expect(result.current.resumeAmount).toBe(expected));
    expect(mockBalance).toHaveBeenCalledWith(
      expect.objectContaining({
        token: expect.objectContaining({ contractAddress: address }),
      }),
    );
    expect(result.current.progress).toMatchObject({
      kind: 'resume',
      amount: '99',
    });
    await act(() => result.current.execute({ route, amount }));
    expect(mockBeforeSwap).toHaveBeenCalledWith();
    expect(mockValidate).toHaveBeenNthCalledWith(1, expected, {
      inputTokenAddress: address,
      stakeType: step === 'swap' ? 'mint' : 'normal',
    });
    expect(mockSwap).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        kind,
        amount: expected,
        protocolLogoURI: initialProps.protocolLogoURI,
      }),
    );
    expect(mockSuccess).toHaveBeenCalledTimes(1);
    expect(mockSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: step === 'swap' ? '88.000000000000000001' : expected,
        symbol: 'USDai',
        txId: 'stake',
      }),
    );
  },
);

it('keeps the original USDC amount when rechecking a direct swap', async () => {
  const direct = 'route_a_direct_susdai';
  const record = createUSDaiFundingPlan({
    ...initialProps,
    route: direct,
    amount,
    id: 'fixture',
  });
  mockRows = [
    {
      scope: usdAiScope(record, 'swap'),
      funding: { status: 'funded', txId: 'swap', receivedAmount: '89.012345' },
    },
  ];
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  await act(() => result.current.execute({ route: direct, amount }));
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      route: direct,
      amount,
      symbol: 'USDC',
      txId: 'swap',
    }),
  );
});

it('uses the persisted stake input on recheck without resending the swap or stake', async () => {
  fund('mint_usdai');
  const source = mockRows[0];
  const record = createUSDaiFundingPlan({
    ...initialProps,
    route,
    amount,
    id: 'fixture',
  });
  mockRows.push({
    scope: usdAiScope(record, 'stake'),
    funding: {
      status: 'submitted',
      txId: 'stake',
      source: { scope: source.scope, txId: 'mint_usdai' },
      intentAmount: '68.000000000000000001',
    },
  });
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  expect(result.current.progress).toMatchObject({
    kind: 'recheck',
    step: 'stake',
  });
  await act(() => result.current.execute({ route, amount }));
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      route,
      amount: '68.000000000000000001',
      symbol: 'USDai',
      txId: 'stake',
    }),
  );
});

it('requires confirmation again after a balance change and stops before approval on a provider alert', async () => {
  fund('swap');
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  await waitFor(() => expect(result.current.resumeAmount).toBe('99'));
  mockBalance.mockResolvedValue('83');
  await act(() => result.current.execute({ route, amount }));
  expect(result.current.resumeAmount).toBe('83');
  expect(mockBeforeSwap).not.toHaveBeenCalled();
  mockValidate.mockResolvedValueOnce(false);
  await act(() => result.current.execute({ route, amount }));
  expect(mockValidate).toHaveBeenCalledWith(
    '83',
    expect.objectContaining({ stakeType: 'mint' }),
  );
  expect(mockAllowance).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockSwap).not.toHaveBeenCalled();
});

it.each(['0', undefined])(
  'allows only retry or dismissal when the balance is %s',
  async (balance) => {
    fund('mint_usdai');
    mockBalance.mockResolvedValue(balance);
    const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
    await waitFor(() =>
      expect(result.current.resumeAmount).toBe(balance ? '' : null),
    );
    await act(() => result.current.execute({ route, amount }));
    expect(mockSwap).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockRelease).not.toHaveBeenCalled();
    await act(() => result.current.execute({ route, amount, dismiss: true }));
    expect(mockRelease).toHaveBeenCalledWith(
      mockRows[0].scope,
      'mint_usdai',
      'funded',
    );
  },
);

it('classifies >10 bps preview-to-execution drift and 120s confirmation timeout as expired and bumps quoteRevision on new flows (OK-69508, OK-69509)', async () => {
  const { createUSDaiConfirmationExpiredError } =
    jest.requireMock<typeof import('./usdAiSend')>('./usdAiSend');
  const { result } = renderHook(useUSDaiFundingExecution, { initialProps });
  expect(result.current.quoteRevision).toBe(0);

  // Preview showed 100, fresh execution quote returned 90 (> 10 bps lower) -> expired + bump quoteRevision
  await act(() =>
    result.current.execute({
      route: 'route_a_direct_susdai',
      amount,
      previewToAmount: '100',
    }),
  );
  expect(result.current.errorCode).toBe('expired');
  expect(result.current.errorMessage).toBeUndefined();
  expect(result.current.quoteRevision).toBe(1);
  expect(mockSwap).not.toHaveBeenCalled();

  // Continuation confirmation expired during resume -> expired errorCode without bumping quoteRevision
  fund('mint_usdai');
  const { result: resumed } = renderHook(useUSDaiFundingExecution, {
    initialProps,
  });
  await waitFor(() => expect(resumed.current.resumeAmount).toBe('99'));
  mockSend.mockRejectedValueOnce(createUSDaiConfirmationExpiredError());
  await act(() => resumed.current.execute({ route, amount }));
  expect(resumed.current.errorCode).toBe('expired');
  expect(resumed.current.quoteRevision).toBe(0);

  // New Route C flow where Swap settles and continuation times out -> transitions errorScope to recovery without bumping quoteRevision
  mockRows = [];
  const { result: midFlow } = renderHook(useUSDaiFundingExecution, {
    initialProps,
  });
  mockSwap.mockImplementationOnce(async () => {
    fund('swap');
    return { signedTx: { txid: 'swap' } };
  });
  mockSend.mockRejectedValueOnce(createUSDaiConfirmationExpiredError());
  await act(() => midFlow.current.execute({ route, amount }));
  expect(midFlow.current.errorCode).toBe('expired');
  expect(midFlow.current.errorScope).toMatchObject({
    mode: 'recovery',
    transitionedFromNew: true,
    amount: '100',
    route: 'route_c_pyusd_mint',
  });
  expect(midFlow.current.quoteRevision).toBe(0);
});

it('tags failed swap recheck errors with fromRecheck and isolates them per wallet group after receipt removal', async () => {
  const plan = createUSDaiFundingPlan({
    ...initialProps,
    id: 'recheck-plan',
    route: 'route_c_pyusd_mint',
    amount: '10',
  });
  mockRows = [
    {
      scope: usdAiScope(plan, 'swap'),
      funding: {
        status: 'submitted',
        txId: '0xfailedswap',
        intentAmount: '10',
      },
    },
  ];
  mockSettle.mockImplementationOnce(async () => {
    mockRows = [];
    throw new OneKeyLocalError('Transaction failed onchain');
  });
  const { result, rerender } = renderHook(useUSDaiFundingExecution, {
    initialProps,
  });
  expect(result.current.progress?.kind).toBe('recheck');
  await act(() =>
    result.current.execute({
      route: 'route_c_pyusd_mint',
      amount: '10',
    }),
  );
  expect(result.current.progress?.kind).toBe('new');
  expect(result.current.errorMessage).toBe('Transaction failed onchain');
  expect(result.current.errorScope).toMatchObject({
    mode: 'recovery',
    fromRecheck: true,
    txId: '0xfailedswap',
    amount: '10',
    route: 'route_c_pyusd_mint',
  });

  // Switching wallet clears the terminal recheck error immediately
  rerender({
    ...initialProps,
    accountId: 'hd-2',
    accountAddress: '0xother00000000000000000000000000000000002',
  });
  expect(result.current.errorMessage).toBeUndefined();
  expect(result.current.errorScope).toBeUndefined();
});
