import { isTaskAccountCurrent } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import { buildMarketExecutionPayload } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAddressEncodings } from '@onekeyhq/shared/src/types/address';
import type { IEarnSwapRecovery } from '@onekeyhq/shared/types/earn/funding';
import { EInternalDappEnum } from '@onekeyhq/shared/types/staking';
import {
  EProtocolOfExchange,
  ESwapCrossChainStatus,
  ESwapQuoteSource,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchSwapQuoteParams,
  ISwapQuoteEventPayload,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { getEarnFunding } from './earnFundingRegistry';
import {
  confirmEarnSwap,
  fetchEarnSwapQuote,
  prepareEarnSwap,
  waitForEarnSwap,
} from './earnRouterSwap';

import type { IEarnSwapPrepared } from './earnRouterSwap';

const mockFetchState = jest.fn<
  Promise<{
    state: ESwapTxHistoryStatus;
    crossChainStatus?: ESwapCrossChainStatus;
    dealReceiveAmount?: string;
  }>,
  [unknown]
>();
const mockBuildSwap = jest.fn<Promise<unknown>, [unknown]>();
const mockVerifyUSDaiSwap = jest.fn<Promise<unknown>, [unknown]>();
const mockAssertUSDaiSwapBatch = jest.fn<Promise<void>, [unknown]>();
const mockBuildInternalDappTx = jest.fn<Promise<string>, [unknown]>();
const mockGetAddressEncoding = jest.fn<
  Promise<EAddressEncodings | undefined>,
  [{ networkId: string; address: string }]
>();
const mockCheckAllowance = jest.fn<Promise<unknown>, [unknown]>();
const mockFetchHistoryDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockRpc = jest.fn<
  Promise<unknown[]>,
  [{ request: { method: string } }]
>();
const mockFetchQuote = jest.fn<Promise<void>, [IFetchSwapQuoteParams]>();
const mockCancelQuote = jest.fn<Promise<void>, [string]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchHistoryTxDetails: (params: unknown) =>
        mockFetchHistoryDetails(params),
    },
    serviceDApp: {
      proxyRPCCall: (params: Parameters<typeof mockRpc>[0]) => mockRpc(params),
    },
    serviceNetwork: {
      getAddressEncodingByAddress: (params: {
        networkId: string;
        address: string;
      }) => mockGetAddressEncoding(params),
    },
    serviceStaking: {
      buildInternalDappTx: (params: unknown) => mockBuildInternalDappTx(params),
    },
    serviceSwap: {
      fetchBuildTx: (params: unknown) => mockBuildSwap(params),
      verifyUSDaiSwap: (params: unknown) => mockVerifyUSDaiSwap(params),
      assertUSDaiSwapBatch: (params: unknown) =>
        mockAssertUSDaiSwapBatch(params),
      fetchApproveAllowanceForDisplay: (params: unknown) =>
        mockCheckAllowance(params),
      fetchTxState: (params: unknown) => mockFetchState(params),
      fetchQuotesEvents: (params: IFetchSwapQuoteParams) =>
        mockFetchQuote(params),
      cancelFetchQuoteEvents: (id: string) => mockCancelQuote(id),
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
  () => ({
    buildMarketExecutionPayload: jest.fn(),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  checkSwapLatestBalanceSufficient: jest.fn(),
}));
jest.mock('../../tasks/taskAccount', () => ({
  ...jest.requireActual<typeof import('../../tasks/taskAccount')>(
    '../../tasks/taskAccount',
  ),
  isTaskAccountCurrent: jest.fn(),
}));
jest.mock('./earnFundingRegistry', () => ({
  getEarnFunding: jest.fn(),
}));

type INavigate = Parameters<typeof confirmEarnSwap>[0]['navigateToConfirm'];

const payer = {
  accountId: 'payer',
  networkId: 'evm--1',
  address: '0xpayer',
};
const fromToken: ISwapToken = {
  contractAddress: '0xpay',
  decimals: 6,
  networkId: payer.networkId,
  symbol: 'PAY',
};
const toToken: ISwapToken = {
  ...fromToken,
  contractAddress: `0x${'d'.repeat(40)}`,
  symbol: 'DEPOSIT',
};
const fact = {
  accountId: payer.accountId,
  networkId: payer.networkId,
  txid: 'swap-tx',
  uuid: 'unsigned-id',
};

function prepareSwapFixture(approval = false): IEarnSwapPrepared {
  const buildRes = {
    result: {
      info: { provider: 'fixture', providerName: 'Fixture' },
      fromTokenInfo: fromToken,
      toTokenInfo: toToken,
    },
  };
  return {
    buildRes,
    payer,
    receiver: payer,
    validUntil: Date.now() + 60_000,
    approvesInfo: approval
      ? [{ owner: payer.address, spender: '0xspender', amount: '1' }]
      : [],
    execution: {
      encodedTx: {
        from: payer.address,
        to: '0xswap',
        value: '0',
        data: '0x02',
      },
      swapInfo: {
        protocol: EProtocolOfExchange.SWAP,
        accountAddress: payer.address,
        receivingAddress: payer.address,
        sender: { token: fromToken, amount: '1', accountInfo: payer },
        receiver: { token: toToken, amount: '4', accountInfo: payer },
        swapBuildResData: buildRes,
      },
      skipSendTransAction: false,
    },
  };
}

function startConfirmation({
  approval = false,
  swapRecovery,
  isSendCurrent,
  signal = new AbortController().signal,
  onConfirmationEnd,
  payerAccountId,
}: {
  approval?: boolean;
  swapRecovery?: IEarnSwapRecovery;
  isSendCurrent?: () => boolean;
  signal?: AbortSignal;
  onConfirmationEnd?: () => void;
  payerAccountId?: string;
} = {}) {
  const fixture = prepareSwapFixture(approval);
  const prepared = payerAccountId
    ? { ...fixture, payer: { ...fixture.payer, accountId: payerAccountId } }
    : fixture;
  const reservation = {
    markUnknown: jest.fn(async (): Promise<void> => undefined),
    markSubmitted: jest.fn(async (txId: string) => {
      jest
        .mocked(getEarnFunding)
        .mockReturnValue({ status: 'submitted', txId });
    }),
    markFunded: jest.fn(async (): Promise<void> => undefined),
    release: jest.fn(async (): Promise<void> => undefined),
  };
  const onAccepted = jest.fn(async (): Promise<void> => undefined);
  const navigate = jest.fn<ReturnType<INavigate>, Parameters<INavigate>>(
    async () => undefined,
  );
  const isCurrent = jest.fn(() => true);
  const result = confirmEarnSwap({
    prepared,
    reservation,
    fundingKey: 'funding',
    isCurrent,
    isSendCurrent,
    signal,
    navigateToConfirm: navigate,
    onAccepted,
    onConfirmationEnd,
    swapRecovery,
  });
  const confirm = navigate.mock.calls[0]?.[0];
  if (!confirm) throw new OneKeyLocalError('Confirmation did not open');
  return { prepared, reservation, onAccepted, confirm, result, isCurrent };
}

it('blocks a stale send after a claim and releases its reservation', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  reservation.markUnknown.mockImplementation(async () => {
    sendCurrent = false;
  });
  await expect(confirm.onBeforeSend?.()).rejects.toThrow('cancelled');
  confirm.onSafePreSendFail?.(new Error('stale plan'));
  await expect(result).rejects.toThrow('stale plan');
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it('blocks a changed USD.AI unsigned batch before claiming funds', async () => {
  const { prepared, confirm, reservation, result } = startConfirmation();
  prepared.verifiedUSDaiSwap = {
    accountId: payer.accountId,
    owner: payer.address,
    amount: '1',
    data: '0x02',
    spender: '0xswap',
  };
  const unsignedTxs = [
    {
      encodedTx: 'changed',
      uuid: 'swap',
      swapInfo: prepared.execution.swapInfo,
    },
  ];
  mockAssertUSDaiSwapBatch.mockRejectedValue(new Error('unverified batch'));
  await expect(confirm.onBeforeSend?.({ unsignedTxs })).rejects.toThrow(
    'unverified batch',
  );
  expect(mockAssertUSDaiSwapBatch).toHaveBeenCalledWith({
    verified: prepared.verifiedUSDaiSwap,
    approvalCount: 0,
    unsignedTxs,
  });
  confirm.onSafePreSendFail?.(new Error('unverified batch'));
  await expect(result).rejects.toThrow('unverified batch');
  expect(reservation.markUnknown).not.toHaveBeenCalled();
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('persists an accepted broadcast after its send fence becomes stale', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  await confirm.onBeforeSend?.();
  sendCurrent = false;
  const sent = {
    signedTx: { txid: 'swap-tx', rawTx: '', encodedTx: null },
    decodedTx: {},
  } as ISendTxOnSuccessData;
  confirm.onSuccess?.([sent]);
  await expect(result).resolves.toEqual(sent);
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(reservation.release).not.toHaveBeenCalled();
});

// PR-30: the nonce a recheck rules a replaced swap out by, never the one an
// external wallet was only offered
it.each([
  ['keeps', 'payer', 7],
  ["never keeps an external wallet's", 'external--evm--0xpayer', undefined],
])('%s nonce for the swap it sent', async (_case, payerAccountId, nonce) => {
  const { confirm, reservation, result } = startConfirmation({
    payerAccountId,
  });
  await confirm.onBeforeSend?.();
  const sent = {
    signedTx: { txid: 'swap-tx', rawTx: '', encodedTx: null },
    decodedTx: { nonce: 7 },
  } as ISendTxOnSuccessData;
  confirm.onSuccess?.([sent]);
  await expect(result).resolves.toEqual(sent);
  expect(reservation.markSubmitted.mock.calls).toEqual([
    nonce === undefined ? ['swap-tx'] : ['swap-tx', { nonce }],
  ]);
});

// EARN-13: the page's hold on its claim lasts while the wallet may still
// sign, also after the page that asked closed
describe('the end of a swap confirmation', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const sent = {
    signedTx: { txid: 'swap-tx', rawTx: '', encodedTx: null },
    decodedTx: {},
  } as ISendTxOnSuccessData;

  it('waits for a send under way to report after the page closed', async () => {
    const page = new AbortController();
    const onConfirmationEnd = jest.fn();
    const { confirm, result, reservation } = startConfirmation({
      signal: page.signal,
      onConfirmationEnd,
    });
    await confirm.onBeforeSend?.();
    page.abort();
    await expect(result).resolves.toBeUndefined();
    await settle();
    expect(onConfirmationEnd).not.toHaveBeenCalled();
    expect(reservation.release).not.toHaveBeenCalled();
    confirm.onSuccess?.([sent]);
    await settle();
    expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
    expect(onConfirmationEnd).toHaveBeenCalledTimes(1);
  });

  it('waits for a send under way when the confirm page closes', async () => {
    const onConfirmationEnd = jest.fn();
    const { confirm, result } = startConfirmation({ onConfirmationEnd });
    await confirm.onBeforeSend?.();
    confirm.onCancel?.();
    await expect(result).resolves.toBeUndefined();
    await settle();
    expect(onConfirmationEnd).not.toHaveBeenCalled();
    confirm.onConfirmationFail?.(new Error('lost'));
    await settle();
    expect(onConfirmationEnd).toHaveBeenCalledTimes(1);
  });

  it('ends at once when the page closes before anything was sent', async () => {
    const page = new AbortController();
    const onConfirmationEnd = jest.fn();
    const { result, reservation } = startConfirmation({
      signal: page.signal,
      onConfirmationEnd,
    });
    page.abort();
    await expect(result).resolves.toBeUndefined();
    await settle();
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(onConfirmationEnd).toHaveBeenCalledTimes(1);
  });

  it('ends once the wallet reports the swap', async () => {
    const onConfirmationEnd = jest.fn();
    const { confirm, result } = startConfirmation({ onConfirmationEnd });
    await confirm.onBeforeSend?.();
    confirm.onSuccess?.([sent]);
    await expect(result).resolves.toEqual(sent);
    await settle();
    expect(onConfirmationEnd).toHaveBeenCalledTimes(1);
  });
});

it('safely releases when the first pre-action guard rejects before preparation', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  sendCurrent = false;
  await expect(confirm.onBeforePreActions?.()).rejects.toThrow('cancelled');
  confirm.onConfirmationFail?.(new Error('stale plan'));
  await expect(result).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.markUnknown).not.toHaveBeenCalled();
});

it('retains an uncertain claim if the pre-action guard later rejects', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  await confirm.onBeforePreActions?.();
  sendCurrent = false;
  await expect(confirm.onBeforePreActions?.()).rejects.toThrow('cancelled');
  confirm.onConfirmationFail?.(new Error('pre-action result unknown'));
  await expect(result).rejects.toThrow('pre-action result unknown');
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
});

it('rejects overlapping pre-action guards without releasing an uncertain claim', async () => {
  const { confirm, reservation, result } = startConfirmation();
  const accountCheck = Promise.withResolvers<boolean>();
  jest.mocked(isTaskAccountCurrent).mockReturnValueOnce(accountCheck.promise);
  const first = confirm.onBeforePreActions?.();
  await expect(confirm.onBeforePreActions?.()).rejects.toThrow('unknown');
  accountCheck.resolve(true);
  await expect(first).rejects.toThrow('unknown');
  confirm.onConfirmationFail?.(new Error('duplicate guard'));
  await expect(result).rejects.toThrow('duplicate guard');
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
});

it.each(['noSideEffect', 'sideEffect', 'unknown'] as const)(
  'handles a swap closed during preparation after pre-actions report %s',
  async (status) => {
    const { confirm, reservation, result } = startConfirmation();
    await confirm.onBeforePreActions?.();
    const attemptId = 'submit-attempt';
    confirm.onPreActionsLifecycle?.({ attemptId, status: 'started' });
    confirm.onPreActionsLifecycle?.({ attemptId, status });
    confirm.onCancel?.();

    await expect(result).resolves.toBeUndefined();
    const safe = status === 'noSideEffect';
    expect(reservation.release).toHaveBeenCalledTimes(safe ? 1 : 0);
    expect(reservation.markUnknown).toHaveBeenCalledTimes(safe ? 0 : 1);
    await expect(confirm.onBeforeSend?.({})).rejects.toThrow();
  },
);

it('releases a closed swap only after its own pre-actions report no side effect', async () => {
  const { confirm, reservation, result } = startConfirmation();
  const claim = Promise.withResolvers<void>();
  reservation.markUnknown.mockReturnValue(claim.promise);
  await confirm.onBeforePreActions?.();
  const attemptId = 'submit-attempt';
  confirm.onPreActionsLifecycle?.({ attemptId, status: 'started' });
  confirm.onCancel?.();
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  confirm.onPreActionsLifecycle?.({
    attemptId: 'another-attempt',
    status: 'noSideEffect',
  });
  expect(reservation.release).not.toHaveBeenCalled();
  confirm.onPreActionsLifecycle?.({ attemptId, status: 'noSideEffect' });
  expect(reservation.release).not.toHaveBeenCalled();

  claim.resolve();
  await expect(result).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.release).toHaveBeenCalledWith({ retrySafeCancel: true });
  await expect(confirm.onBeforeSend?.({})).rejects.toThrow();
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it.each([false, true])(
  'handles cancellation during a swap claim with pre-send side effect %s',
  async (hasPreSendTx) => {
    const { confirm, reservation, result } = startConfirmation();
    const claim = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    reservation.markUnknown.mockImplementation(() => {
      started.resolve();
      return claim.promise;
    });
    await confirm.onBeforePreActions?.();
    const beforeSend = confirm.onBeforeSend?.({
      preSendTx: hasPreSendTx ? { txid: 'pre-tx' } : undefined,
    });
    await started.promise;
    confirm.onCancel?.();
    expect(reservation.release).not.toHaveBeenCalled();
    claim.resolve();
    await expect(beforeSend).rejects.toThrow('cancelled');
    await expect(result).resolves.toBeUndefined();
    expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
    expect(reservation.release).toHaveBeenCalledTimes(hasPreSendTx ? 0 : 1);
  },
);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(isTaskAccountCurrent).mockResolvedValue(true);
  mockFetchQuote.mockResolvedValue(undefined);
  mockCancelQuote.mockResolvedValue(undefined);
});

it('funds a settled swap only with the exact RPC receipt credit', async () => {
  jest.useFakeTimers();
  try {
    const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
    const output = { ...toToken, contractAddress: `0x${'b'.repeat(40)}` };
    const txId = `0x${'1'.repeat(64)}`;
    const blockHash = `0x${'2'.repeat(64)}`;
    mockFetchState
      .mockResolvedValueOnce({ state: ESwapTxHistoryStatus.PENDING })
      .mockResolvedValueOnce({
        state: ESwapTxHistoryStatus.SUCCESS,
        dealReceiveAmount: '30',
      });
    mockFetchHistoryDetails.mockResolvedValue({
      data: { receives: [{ amount: '40' }] },
    });
    const responses = new Map<string, unknown>([
      ['eth_chainId', '0x1'],
      ['eth_getBlockByNumber', { number: '0x5', hash: blockHash }],
      ['eth_call', `0x${output.decimals.toString(16).padStart(64, '0')}`],
      [
        'eth_getTransactionReceipt',
        {
          transactionHash: txId,
          blockHash,
          blockNumber: '0x5',
          status: '0x1',
          from: sender.address,
          logs: [
            {
              address: output.contractAddress,
              transactionHash: txId,
              blockHash,
              topics: [
                '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
                `0x${sender.address.slice(2).padStart(64, '0')}`,
              ],
              data: `0x${(3_250_000).toString(16).padStart(64, '0')}`,
            },
          ],
        },
      ],
    ]);
    mockRpc.mockImplementation(async ({ request }) => [
      { id: 0, jsonrpc: '2.0', result: responses.get(request.method) },
    ]);
    const delivered = jest.fn();
    const completion = waitForEarnSwap({
      txId,
      prepared: prepareSwapFixture(),
      toToken: output,
      account: sender,
    }).then(delivered);
    await jest.advanceTimersByTimeAsync(0);
    expect(mockFetchState).toHaveBeenCalledTimes(1);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(delivered).not.toHaveBeenCalled();
    await jest.advanceTimersToNextTimerAsync();
    await completion;
    expect(mockFetchState).toHaveBeenCalledTimes(2);
    expect(mockRpc).toHaveBeenCalledWith({
      networkId: sender.networkId,
      origin: 'onekey://earn',
      skipParseResponse: true,
      request: {
        id: 0,
        jsonrpc: '2.0',
        method: 'eth_getTransactionReceipt',
        params: [txId],
      },
    });
    expect(mockFetchHistoryDetails).not.toHaveBeenCalled();
    expect(delivered).toHaveBeenCalledWith({ receivedAmount: '3.25' });
  } finally {
    jest.useRealTimers();
  }
});

it('uses manual continuation if the settled same-chain receipt is unavailable', async () => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const output = { ...toToken, contractAddress: `0x${'b'.repeat(40)}` };
  mockFetchState.mockResolvedValue({
    state: ESwapTxHistoryStatus.SUCCESS,
    dealReceiveAmount: '30',
  });
  mockRpc.mockRejectedValue(new Error('RPC unavailable'));
  await expect(
    waitForEarnSwap({
      txId: `0x${'1'.repeat(64)}`,
      prepared: prepareSwapFixture(),
      toToken: output,
      account: sender,
    }),
  ).resolves.toEqual({});
  expect(mockRpc).toHaveBeenCalled();
  expect(mockFetchHistoryDetails).not.toHaveBeenCalled();
});

it('keeps a completed bridge unquantified when only the provider states an amount', async () => {
  mockFetchState.mockResolvedValue({
    state: ESwapTxHistoryStatus.SUCCESS,
    crossChainStatus: ESwapCrossChainStatus.TO_SUCCESS,
    dealReceiveAmount: '30',
  });
  const destination = { ...payer, networkId: 'evm--8453' };
  await expect(
    waitForEarnSwap({
      txId: 'bridge-tx',
      prepared: prepareSwapFixture(),
      toToken: { ...toToken, networkId: destination.networkId },
      account: payer,
      toAccount: destination,
    }),
  ).resolves.toEqual({});
  expect(mockRpc).not.toHaveBeenCalled();
});

const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SOURCE_BLOCK_HASH = `0x${'2'.repeat(64)}`;

// What the node answers about the funding transaction: no receipt yet unless
// a status is given
function mockSourceChain(
  read: () => {
    txId: string;
    from: string;
    status?: '0x0' | '0x1';
    logs?: unknown[];
  },
) {
  mockRpc.mockImplementation(async ({ request }) => {
    const { txId, from, status, logs = [] } = read();
    const responses = new Map<string, unknown>([
      ['eth_chainId', '0x1'],
      ['eth_getBlockByNumber', { number: '0x5', hash: SOURCE_BLOCK_HASH }],
      ['eth_call', `0x${toToken.decimals.toString(16).padStart(64, '0')}`],
      [
        'eth_getTransactionReceipt',
        status
          ? {
              transactionHash: txId,
              blockHash: SOURCE_BLOCK_HASH,
              blockNumber: '0x5',
              status,
              from,
              logs,
            }
          : null,
      ],
    ]);
    return [{ id: 0, jsonrpc: '2.0', result: responses.get(request.method) }];
  });
}

it('reports a failed swap only once its own receipt shows the revert', async () => {
  jest.useFakeTimers();
  try {
    const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
    const txId = `0x${'1'.repeat(64)}`;
    const chain: { status?: '0x0' } = {};
    mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
    mockSourceChain(() => ({ txId, from: sender.address, ...chain }));
    const outcome = waitForEarnSwap({
      txId,
      prepared: prepareSwapFixture(),
      toToken,
      account: sender,
    }).then(
      () => undefined,
      (error: unknown) => error,
    );
    await jest.advanceTimersByTimeAsync(0);
    expect(mockFetchState).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          method: 'eth_getTransactionReceipt',
          params: [txId],
        }),
      }),
    );
    chain.status = '0x0';
    await jest.advanceTimersToNextTimerAsync();
    await expect(outcome).resolves.toMatchObject({ reason: 'failed' });
    expect(mockFetchState).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

it.each([
  { scenario: 'a receipt showing it ran with no provable credit' },
  { scenario: 'a bridge whose source ran' },
])(
  'hands a remotely failed swap to the user given $scenario',
  async ({ scenario }) => {
    const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
    const txId = `0x${'1'.repeat(64)}`;
    const isBridge = scenario.includes('bridge');
    const destination = { ...sender, networkId: 'evm--8453' };
    mockFetchState.mockResolvedValue(
      isBridge
        ? {
            state: ESwapTxHistoryStatus.PENDING,
            crossChainStatus: ESwapCrossChainStatus.REFUNDED,
          }
        : { state: ESwapTxHistoryStatus.FAILED },
    );
    mockSourceChain(() => ({ txId, from: sender.address, status: '0x1' }));
    // A final receipt ends the wait at once, with no failure that would let
    // the funding go: the user finishes it
    await expect(
      waitForEarnSwap({
        txId,
        prepared: prepareSwapFixture(),
        toToken: isBridge
          ? { ...toToken, networkId: destination.networkId }
          : toToken,
        account: sender,
        toAccount: isBridge ? destination : undefined,
      }),
    ).resolves.toEqual({ reportedFailed: true });
    expect(mockFetchState).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: sender.networkId,
        request: expect.objectContaining({
          method: 'eth_getTransactionReceipt',
          params: [txId],
        }),
      }),
    );
  },
);

it('keeps waiting on a remotely failed swap whose receipt is from another sender', async () => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const txId = `0x${'1'.repeat(64)}`;
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
  mockSourceChain(() => ({
    txId,
    from: `0x${'c'.repeat(40)}`,
    status: '0x0',
  }));
  jest.useFakeTimers();
  try {
    const outcome = waitForEarnSwap({
      txId,
      prepared: prepareSwapFixture(),
      toToken,
      account: sender,
    }).then(
      () => undefined,
      (error: unknown) => error,
    );
    // Without its own receipt it neither fails nor ends before the deadline
    await jest.advanceTimersByTimeAsync(11 * 60 * 1000);
    await expect(outcome).resolves.toMatchObject({ reason: 'unknown' });
    expect(mockFetchState.mock.calls.length).toBeGreaterThan(1);
  } finally {
    jest.useRealTimers();
  }
});

it('hands the user a remotely failed swap whose receipt it cannot read', async () => {
  const solana = { ...payer, networkId: 'sol--101', address: 'fixture-sol' };
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
  await expect(
    waitForEarnSwap({
      txId: 'fixture-sol-signature',
      prepared: prepareSwapFixture(),
      toToken: { ...toToken, networkId: solana.networkId },
      account: solana,
    }),
  ).resolves.toEqual({ reportedFailed: true });
  expect(mockRpc).not.toHaveBeenCalled();
});

it('funds a swap the service reports failed when its receipt proves the credit', async () => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const txId = `0x${'1'.repeat(64)}`;
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
  mockSourceChain(() => ({
    txId,
    from: sender.address,
    status: '0x1',
    logs: [
      {
        address: toToken.contractAddress,
        transactionHash: txId,
        blockHash: SOURCE_BLOCK_HASH,
        topics: [
          TRANSFER_TOPIC,
          `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
          `0x${sender.address.slice(2).padStart(64, '0')}`,
        ],
        data: `0x${(3_250_000).toString(16).padStart(64, '0')}`,
      },
    ],
  }));
  await expect(
    waitForEarnSwap({
      txId,
      prepared: prepareSwapFixture(),
      toToken,
      account: sender,
    }),
  ).resolves.toEqual({ receivedAmount: '3.25' });
});

// The deposit continues by itself with what the receipt proves, never more
// than the confirm page quoted; with no quote the user finishes it (#328,
// #336)
it.each<[string, ESwapTxHistoryStatus, string, number, object]>([
  [
    'a settled credit above its quote',
    ESwapTxHistoryStatus.SUCCESS,
    '4',
    5_000_000,
    { receivedAmount: '4' },
  ],
  [
    'a credit above its quote on a swap reported failed',
    ESwapTxHistoryStatus.FAILED,
    '4',
    5_000_000,
    { receivedAmount: '4' },
  ],
  [
    'a settled credit without a quote',
    ESwapTxHistoryStatus.SUCCESS,
    '',
    3_250_000,
    {},
  ],
  [
    'a credit without a quote on a swap reported failed',
    ESwapTxHistoryStatus.FAILED,
    '',
    3_250_000,
    { reportedFailed: true },
  ],
])('holds %s to the quote', async (_case, state, quoted, credit, expected) => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const txId = `0x${'1'.repeat(64)}`;
  mockFetchState.mockResolvedValue({ state, dealReceiveAmount: '30' });
  mockSourceChain(() => ({
    txId,
    from: sender.address,
    status: '0x1',
    logs: [
      {
        address: toToken.contractAddress,
        transactionHash: txId,
        blockHash: SOURCE_BLOCK_HASH,
        topics: [
          TRANSFER_TOPIC,
          `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
          `0x${sender.address.slice(2).padStart(64, '0')}`,
        ],
        data: `0x${credit.toString(16).padStart(64, '0')}`,
      },
    ],
  }));
  const prepared = prepareSwapFixture();
  prepared.execution.swapInfo.receiver.amount = quoted;
  await expect(
    waitForEarnSwap({ txId, prepared, toToken, account: sender }),
  ).resolves.toEqual(expected);
  expect(mockFetchHistoryDetails).not.toHaveBeenCalled();
});

it.each<[string, ISwapToken]>([
  ['native coin', { ...toToken, contractAddress: '', isNative: true }],
  ['non-EVM token', { ...toToken, networkId: 'sol--101' }],
  ['scaled token', { ...toToken, balanceMultiplier: '2' }],
  ['token without a valid address', { ...toToken, contractAddress: '0xone' }],
])(
  'does not quote a combined swap into a %s its receipt cannot prove',
  async (_output, output) => {
    await expect(
      fetchEarnSwapQuote({
        fromToken: { ...fromToken, networkId: output.networkId },
        toToken: output,
        amount: '1',
        account: { ...payer, networkId: output.networkId },
      }),
    ).rejects.toMatchObject({ reason: 'unsupported' });
    expect(mockFetchQuote).not.toHaveBeenCalled();
  },
);

it('accepts the same EVM funding hash with different casing', async () => {
  const { confirm, reservation, onAccepted, result } = startConfirmation();
  reservation.markSubmitted.mockImplementation(async () => {
    jest
      .mocked(getEarnFunding)
      .mockReturnValue({ status: 'submitted', txId: '0xabc' });
  });
  await confirm.onLateBroadcastAccepted?.({ ...fact, txid: '0xabc' });
  const sent = {
    signedTx: { txid: '0xAbC', rawTx: '', encodedTx: null },
    decodedTx: {},
  } as ISendTxOnSuccessData;
  confirm.onSuccess?.([sent]);
  await expect(result).resolves.toEqual(sent);
  expect(reservation.markSubmitted).toHaveBeenCalledTimes(1);
  expect(onAccepted).toHaveBeenCalledTimes(1);
});

it('persists the final swap UUID in the claim before allowing the batch to send', async () => {
  const recovery: IEarnSwapRecovery = {
    sender: { ...payer, token: fromToken, amount: '1' },
    receiver: { ...payer, token: toToken, amount: '4' },
    provider: { provider: 'fixture', providerName: 'Fixture' },
    useOrderId: false,
    currency: { id: 'usd', symbol: '$' },
    createdAt: 1,
  };
  const { confirm, prepared, reservation, result } = startConfirmation({
    approval: true,
    swapRecovery: recovery,
  });
  await confirm.onBeforeSend?.({
    unsignedTxs: [
      {
        encodedTx: 'approval',
        uuid: 'approval-uuid',
        approveInfo: prepared.approvesInfo[0],
      },
      {
        encodedTx: 'swap',
        uuid: 'swap-uuid',
        swapInfo: prepared.execution.swapInfo,
      },
    ],
  });
  expect(reservation.markUnknown).toHaveBeenCalledWith(recovery, 'swap-uuid');
  confirm.onCancel?.();
  await result;
});

it('does not send a recoverable swap when the final transaction identity is ambiguous', async () => {
  const recovery: IEarnSwapRecovery = {
    sender: { ...payer, token: fromToken, amount: '1' },
    receiver: { ...payer, token: toToken, amount: '4' },
    provider: { provider: 'fixture', providerName: 'Fixture' },
    useOrderId: false,
    currency: { id: 'usd', symbol: '$' },
    createdAt: 1,
  };
  const { confirm, reservation, result } = startConfirmation({
    swapRecovery: recovery,
  });
  await expect(confirm.onBeforeSend?.()).rejects.toThrow('unknown');
  expect(reservation.markUnknown).not.toHaveBeenCalled();
  confirm.onSafePreSendFail?.(new OneKeyLocalError('invalid identity'));
  await expect(result).rejects.toThrow('invalid identity');
});

it('does not send when the recovery claim cannot be persisted', async () => {
  const { confirm, reservation, result } = startConfirmation();
  reservation.markUnknown.mockRejectedValueOnce(
    new Error('storage unavailable'),
  );
  await expect(confirm.onBeforeSend?.()).rejects.toThrow('storage unavailable');
  confirm.onSafePreSendFail?.(new Error('storage unavailable'));
  await expect(result).rejects.toThrow('storage unavailable');
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it('isolates simultaneous quote requests and cancels only their own streams', async () => {
  const first = new AbortController();
  const second = new AbortController();
  const params = { fromToken, toToken, amount: '1', account: payer };
  const firstQuote = fetchEarnSwapQuote({ ...params, signal: first.signal });
  const secondQuote = fetchEarnSwapQuote({ ...params, signal: second.signal });
  const [firstRequest, secondRequest] = mockFetchQuote.mock.calls.map(
    ([request]) => request,
  );
  expect(firstRequest.quoteRequestId).toBeTruthy();
  expect(firstRequest.quoteRequestId).not.toBe(secondRequest.quoteRequestId);
  expect(firstRequest.cancelOnGlobalStop).toBe(false);
  expect(secondRequest.cancelOnGlobalStop).toBe(false);
  first.abort();
  await expect(firstQuote).rejects.toThrow('cancelled');
  expect(mockCancelQuote).toHaveBeenCalledWith(firstRequest.quoteRequestId);
  expect(mockCancelQuote).not.toHaveBeenCalledWith(
    secondRequest.quoteRequestId,
  );
  second.abort();
  await expect(secondQuote).rejects.toThrow('cancelled');
});

function emitQuoteEvent(event: ISwapQuoteEventPayload['event']) {
  const request = mockFetchQuote.mock.calls.at(-1)?.[0];
  if (!request) throw new OneKeyLocalError('Quote request missing');
  appEventBus.emit(EAppEventBusNames.SwapQuoteEvent, {
    quoteRequestId: request.quoteRequestId ?? '',
    accountId: request.accountId,
    type:
      event.type === 'exception' || event.type === 'timeout'
        ? 'error'
        : event.type,
    event,
    tokenPairs: { fromToken: request.fromToken, toToken: request.toToken },
    params: {
      fromNetworkId: request.fromToken.networkId,
      toNetworkId: request.toToken.networkId,
      fromTokenAddress: request.fromToken.contractAddress,
      toTokenAddress: request.toToken.contractAddress,
      fromTokenAmount: request.fromTokenAmount,
      protocol: request.protocol,
      slippagePercentage: request.slippagePercentage,
    },
  });
}

it('distinguishes a quote stream error from a confirmed empty route for desktop', async () => {
  const params = {
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  };
  const failed = fetchEarnSwapQuote(params);
  emitQuoteEvent({
    type: 'error',
    message: 'unavailable',
    xhrState: 0,
    xhrStatus: 0,
  });
  await expect(failed).rejects.toMatchObject({ reason: 'unknown' });
  const empty = fetchEarnSwapQuote(params);
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ totalQuoteCount: 0 }),
    lastEventId: null,
    url: '',
  });
  await expect(empty).rejects.toMatchObject({ reason: 'noRoute' });
});

it('does not report a quote timeout as a confirmed empty route for desktop', async () => {
  jest.useFakeTimers();
  try {
    const quote = fetchEarnSwapQuote({
      fromToken,
      toToken,
      amount: '1',
      account: payer,
      distinguishQuoteErrors: true,
    });
    const rejected = quote.catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(15_000);
    expect(await rejected).toMatchObject({ reason: 'unknown' });
  } finally {
    jest.useRealTimers();
  }
});

it('keeps the best usable quote if the stream later fails', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  const best = {
    info: { provider: 'fixture', providerName: 'Fixture' },
    fromTokenInfo: fromToken,
    toTokenInfo: toToken,
    fromAmount: '1',
    toAmount: '2',
  };
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ data: [best] }),
    lastEventId: null,
    url: '',
  });
  emitQuoteEvent({
    type: 'error',
    message: 'disconnected',
    xhrState: 0,
    xhrStatus: 0,
  });
  await expect(quote).resolves.toMatchObject(best);
});

it('treats malformed quote data followed by completion as an error on desktop', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({ type: 'message', data: '{', lastEventId: null, url: '' });
  emitQuoteEvent({ type: 'done' });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it.each([
  { rows: [], reason: 'noRoute' },
  { rows: [{}], reason: 'unknown' },
  { rows: [{ info: { provider: 'fixture' } }], reason: 'unknown' },
  { rows: [null], reason: 'unknown' },
])(
  'classifies a completed desktop result list ($rows) as $reason',
  async ({ rows, reason }) => {
    const quote = fetchEarnSwapQuote({
      fromToken,
      toToken,
      amount: '1',
      account: payer,
      distinguishQuoteErrors: true,
    });
    emitQuoteEvent({
      type: 'message',
      data: JSON.stringify({ data: rows }),
      lastEventId: null,
      url: '',
    });
    emitQuoteEvent({ type: 'done' });
    await expect(quote).rejects.toMatchObject({ reason });
  },
);

it('keeps a usable quote following a broken row if the stream request subsequently rejects', async () => {
  const request = Promise.withResolvers<void>();
  mockFetchQuote.mockReturnValueOnce(request.promise);
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  const valid = {
    info: { provider: 'fixture', providerName: 'Fixture' },
    fromTokenInfo: fromToken,
    toTokenInfo: toToken,
    fromAmount: '1',
    toAmount: '2',
  };
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ data: [null, valid] }),
    lastEventId: null,
    url: '',
  });
  request.reject(new Error('stream closed'));
  await expect(quote).resolves.toMatchObject(valid);
});

it('keeps the previous error behavior for callers that do not opt in', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
  });
  emitQuoteEvent({
    type: 'error',
    message: 'unavailable',
    xhrState: 0,
    xhrStatus: 0,
  });
  await expect(quote).rejects.toMatchObject({ reason: 'noRoute' });
});

it('does not treat done followed by a stream error as a confirmed empty route', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({ type: 'done' });
  emitQuoteEvent({
    type: 'error',
    message: 'disconnected',
    xhrState: 0,
    xhrStatus: 0,
  });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it('reports quote setup rejection as an error in desktop mode', async () => {
  const originalError = new OneKeyLocalError({
    message: 'offline',
    autoToast: true,
  });
  mockFetchQuote.mockRejectedValueOnce(originalError);
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  await expect(quote).rejects.toBe(originalError);
});

it('retains malformed-message evidence through later metadata', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({ type: 'message', data: '{', lastEventId: null, url: '' });
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ eventId: 'meta' }),
    lastEventId: null,
    url: '',
  });
  emitQuoteEvent({ type: 'done' });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it('reports an error payload without a usable quote as a request error', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ errorMessage: 'provider unavailable' }),
    lastEventId: null,
    url: '',
  });
  emitQuoteEvent({ type: 'done' });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it('does not treat a stream ending without quote results as a confirmed empty route', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({ type: 'done' });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it('does not overwrite an earlier stream error with a later zero count', async () => {
  const quote = fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    distinguishQuoteErrors: true,
  });
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ errorMessage: 'unavailable' }),
    lastEventId: null,
    url: '',
  });
  emitQuoteEvent({
    type: 'message',
    data: JSON.stringify({ totalQuoteCount: 0 }),
    lastEventId: null,
    url: '',
  });
  await expect(quote).rejects.toMatchObject({ reason: 'unknown' });
});

it('releases a setup failure without claiming a possible broadcast', async () => {
  const { confirm, result, reservation } = startConfirmation();
  confirm.onFail?.(new Error('setup failed'));
  await expect(result).rejects.toThrow('setup failed');
  expect(reservation.markUnknown).not.toHaveBeenCalled();
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('retains an uncertain wallet confirmation failure even before the send guard', async () => {
  const { confirm, result, reservation } = startConfirmation();
  confirm.onConfirmationFail?.(new Error('provider result unknown'));
  await expect(result).rejects.toThrow('provider result unknown');
  await expect(confirm.onBeforeSend?.()).rejects.toThrow('unknown');
  confirm.onSafePreSendFail?.(new Error('retry blocked'));
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
});

it('cancels an in-flight claim before the wallet can send', async () => {
  const { confirm, result, reservation } = startConfirmation();
  let finishClaim: (() => void) | undefined;
  let claimStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    claimStarted = resolve;
  });
  reservation.markUnknown.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishClaim = resolve;
        claimStarted?.();
      }),
  );
  const beforeSend = confirm.onBeforeSend?.();
  await started;
  confirm.onCancel?.();
  expect(reservation.release).not.toHaveBeenCalled();
  finishClaim?.();
  await expect(beforeSend).rejects.toThrow('cancelled');
  await expect(result).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('rechecks quote expiry after the funding claim', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation();
  reservation.markUnknown.mockImplementation(async () => {
    prepared.validUntil = Date.now() - 1;
  });
  // A route that lapsed while the wallet held it reads as expired, so the
  // form asks for a fresh quote rather than calling it "no route" (EARN-25)
  const guard = confirm.onBeforeSend?.();
  await expect(guard).rejects.toThrow('expired');
  await expect(guard).rejects.toMatchObject({ reason: 'expired' });
  confirm.onSafePreSendFail?.(new Error('quote expired'));
  await expect(result).rejects.toThrow('quote expired');
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('takes a wallet rejection before the send as a cancel', async () => {
  const { confirm, result, reservation } = startConfirmation();
  await confirm.onBeforeSend?.();
  confirm.onSafePreSendFail?.(
    Object.assign(new OneKeyLocalError('User rejected.'), { code: 4001 }),
  );
  await expect(result).rejects.toMatchObject({ reason: 'cancelled' });
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it('keeps any other failure before the send as it is', async () => {
  const { confirm, result, reservation } = startConfirmation();
  await confirm.onBeforeSend?.();
  confirm.onSafePreSendFail?.(new OneKeyLocalError('Gas estimate failed'));
  await expect(result).rejects.toThrow('Gas estimate failed');
  await expect(result).rejects.not.toMatchObject({ reason: 'cancelled' });
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('records the verified single swap after closing and rejects facts from other accounts or networks', async () => {
  const { confirm, result, reservation, onAccepted } = startConfirmation();
  await confirm.onBeforeSend?.();
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();

  await confirm.onLateBroadcastAccepted?.({ ...fact, accountId: 'other' });
  await confirm.onLateBroadcastAccepted?.({ ...fact, networkId: 'evm--10' });
  expect(reservation.markSubmitted).not.toHaveBeenCalled();

  await Promise.all([
    confirm.onLateBroadcastAccepted?.(fact),
    confirm.onLateBroadcastAccepted?.(fact),
  ]);
  expect(reservation.markSubmitted).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(onAccepted).toHaveBeenCalledTimes(1);
  expect(onAccepted).toHaveBeenCalledWith('swap-tx', undefined);
  expect(reservation.release).not.toHaveBeenCalled();
});

it('keeps a late mixed batch unknown because its hash could belong to an approval', async () => {
  const { confirm, result, reservation, onAccepted } = startConfirmation({
    approval: true,
  });
  await confirm.onBeforeSend?.();
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();

  await confirm.onLateBroadcastAccepted?.(fact);
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
  expect(onAccepted).not.toHaveBeenCalled();
  expect(reservation.release).not.toHaveBeenCalled();
});

it('records only the prepared swap from a late batch, never an approval', async () => {
  const { confirm, prepared, result, reservation, onAccepted } =
    startConfirmation({ approval: true });
  await confirm.onBeforeSend?.({
    unsignedTxs: [
      {
        encodedTx: 'approval',
        uuid: 'approval-uuid',
        approveInfo: prepared.approvesInfo[0],
      },
      {
        encodedTx: 'swap',
        uuid: 'swap-uuid',
        swapInfo: prepared.execution.swapInfo,
      },
    ],
  });
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  await confirm.onLateBroadcastAccepted?.({
    ...fact,
    uuid: 'approval-uuid',
    txid: 'approval-tx',
  });
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
  await confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'swap-uuid' });
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(onAccepted).toHaveBeenCalledWith('swap-tx', undefined);
});

it('retains the submitted hash if recording the accepted swap fails', async () => {
  const { confirm, prepared, result, reservation, onAccepted } =
    startConfirmation({ approval: true });
  onAccepted.mockRejectedValueOnce(new Error('history unavailable'));
  await confirm.onBeforeSend?.({
    unsignedTxs: [
      {
        encodedTx: 'approval',
        uuid: 'approval-uuid',
        approveInfo: prepared.approvesInfo[0],
      },
      {
        encodedTx: 'swap',
        uuid: 'swap-uuid',
        swapInfo: prepared.execution.swapInfo,
      },
    ],
  });
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  await expect(
    confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'swap-uuid' }),
  ).rejects.toThrow('history unavailable');
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(reservation.release).not.toHaveBeenCalled();
});

it('keeps a mixed batch unknown when transaction IDs are ambiguous', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation({
    approval: true,
  });
  await confirm.onBeforeSend?.({
    unsignedTxs: [
      {
        encodedTx: 'approval',
        uuid: 'duplicate',
        approveInfo: prepared.approvesInfo[0],
      },
      {
        encodedTx: 'swap',
        uuid: 'duplicate',
        swapInfo: prepared.execution.swapInfo,
      },
    ],
  });
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  await confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'duplicate' });
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it.each(['sol--101', 'evm--1'])(
  'builds a swap after an initial quote without a spender on %s',
  async (networkId) => {
    const fixture = prepareSwapFixture();
    const source = { ...fromToken, networkId };
    const target = { ...toToken, networkId };
    const quote = {
      ...fixture.buildRes.result,
      fromTokenInfo: source,
      toTokenInfo: target,
      fromAmount: '1',
      toAmount: '4',
    };
    const evm = networkId === 'evm--1';
    mockCheckAllowance.mockClear().mockResolvedValue({ isApproved: true });
    mockBuildSwap.mockResolvedValue({
      result: {
        ...quote,
        ...(evm
          ? { allowanceResult: { amount: '1', allowanceTarget: '0xspender' } }
          : {}),
      },
    });
    jest.mocked(isTaskAccountCurrent).mockResolvedValue(true);
    jest
      .mocked(buildMarketExecutionPayload)
      .mockResolvedValue(fixture.execution);
    const result = await prepareEarnSwap({
      quote,
      fromToken: source,
      toToken: target,
      amount: '1',
      account: { ...payer, networkId },
    });
    expect(result.approvesInfo).toEqual([]);
    expect(mockGetAddressEncoding).not.toHaveBeenCalled();
    if (evm)
      expect(mockCheckAllowance).toHaveBeenCalledWith(
        expect.objectContaining({ spenderAddress: '0xspender', networkId }),
      );
    else expect(mockCheckAllowance).not.toHaveBeenCalled();
  },
);

it.each([
  { encoding: EAddressEncodings.P2TR, eligible: true },
  { encoding: EAddressEncodings.P2WPKH, eligible: false },
  { encoding: undefined, eligible: false },
])(
  'uses the verified Bitcoin payer encoding ($encoding)',
  async ({ encoding, eligible }) => {
    const btcPayer = {
      accountId: 'selected-btc-derivation',
      networkId: 'btc--0',
      address: 'fixture-btc-payer',
    };
    const btcToken: ISwapToken = {
      contractAddress: '',
      decimals: 8,
      isNative: true,
      networkId: btcPayer.networkId,
      symbol: 'BTC',
    };
    const quote = {
      info: { provider: 'fixture', providerName: 'Fixture' },
      fromTokenInfo: btcToken,
      toTokenInfo: toToken,
      fromAmount: '1',
      toAmount: '4',
    };
    const { buildMarketExecutionPayload: buildExecution } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
    >(
      '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
    );
    jest.mocked(buildMarketExecutionPayload).mockImplementation(buildExecution);
    mockBuildSwap.mockResolvedValue({
      result: quote,
      btcData: {
        hexStr: 'fixture-psbt',
        addressType: [EAddressEncodings.P2TR],
      },
    });
    mockGetAddressEncoding.mockResolvedValue(encoding);
    mockBuildInternalDappTx.mockResolvedValue('prepared-btc-transaction');

    const result = prepareEarnSwap({
      quote,
      fromToken: btcToken,
      toToken,
      amount: '1',
      account: btcPayer,
      toAccount: payer,
    });

    if (eligible) {
      await expect(result).resolves.toMatchObject({
        execution: { encodedTx: 'prepared-btc-transaction' },
        payer: btcPayer,
        receiver: payer,
      });
      expect(mockBuildInternalDappTx).toHaveBeenCalledWith({
        accountId: btcPayer.accountId,
        networkId: btcPayer.networkId,
        tx: { psbtHex: 'fixture-psbt' },
        internalDappType: EInternalDappEnum.Swap,
      });
    } else {
      await expect(result).rejects.toThrow('BTC derivation path restriction.');
      expect(mockBuildInternalDappTx).not.toHaveBeenCalled();
    }

    expect(isTaskAccountCurrent).toHaveBeenCalledWith({
      accountId: btcPayer.accountId,
      networkId: btcPayer.networkId,
      accountAddress: btcPayer.address,
    });
    expect(mockGetAddressEncoding).toHaveBeenCalledTimes(1);
    expect(mockGetAddressEncoding).toHaveBeenCalledWith({
      networkId: btcPayer.networkId,
      address: btcPayer.address,
    });
  },
);

it('checks the USD.AI executable transaction before preparing a token approval', async () => {
  const fixture = prepareSwapFixture();
  const quote = {
    ...fixture.buildRes.result,
    fromAmount: '1',
    toAmount: '4',
    allowanceResult: { amount: '1', allowanceTarget: '0xspender' },
  };
  mockBuildSwap.mockResolvedValue({ result: quote });
  jest.mocked(buildMarketExecutionPayload).mockResolvedValue(fixture.execution);
  mockVerifyUSDaiSwap.mockRejectedValue(new Error('unsupported call'));
  await expect(
    prepareEarnSwap({
      fromToken,
      toToken,
      amount: '1',
      account: payer,
      source: ESwapQuoteSource.EARN,
      quote,
      usdAiRoute: 'route_c_pyusd_mint',
    }),
  ).rejects.toThrow('unsupported call');
  expect(mockVerifyUSDaiSwap).toHaveBeenCalledWith(
    expect.objectContaining({
      route: 'route_c_pyusd_mint',
      encodedTx: fixture.execution.encodedTx,
      quote,
      build: quote,
    }),
  );
  expect(mockCheckAllowance).not.toHaveBeenCalled();
});

it.each([
  ['route_a_direct_susdai', 0.01, 3, 1],
  ['route_c_pyusd_mint', 0.005, 1, 0.5],
  ['route_c_pyusd_mint', 0.01, 0.25, 0.25],
] as const)(
  'binds the USD.AI debit and applies the strictest slippage for %s (%s, %s)',
  async (usdAiRoute, ratio, returned, expected) => {
    const params = {
      fromToken,
      toToken,
      amount: '1',
      account: payer,
      usdAiRoute,
    };
    const controller = new AbortController();
    const request = fetchEarnSwapQuote({
      ...params,
      signal: controller.signal,
    });
    expect(mockFetchQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        autoSlippage: false,
        slippagePercentage: 1,
      }),
    );
    controller.abort();
    await expect(request).rejects.toMatchObject({ reason: 'cancelled' });
    const fixture = prepareSwapFixture();
    const quote = {
      ...fixture.buildRes.result,
      fromAmount: '1',
      toAmount: '4',
      autoSuggestedSlippage: 3,
      quoteResultCtx: {
        lifiQuoteResultCtx: { stepInfo: { action: { slippage: ratio } } },
      },
      approvedInfo: { isApproved: true },
    };
    const { buildMarketExecutionPayload: buildExecution } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils')
    >(
      '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils',
    );
    jest.mocked(buildMarketExecutionPayload).mockImplementation(buildExecution);
    const needsApproval = usdAiRoute === 'route_c_pyusd_mint';
    const fee = {
      percentageFee: 0.1,
      estimatedFeeFiatValue: 0.42,
      otherFeeInfos: [
        {
          token: { ...fromToken, price: '1' },
          amount: needsApproval ? '-0.9' : '0.2',
        },
        { token: { ...toToken, price: '1' }, amount: '0.3' },
      ],
    };
    mockBuildSwap.mockResolvedValue({
      result: {
        ...quote,
        fromTokenInfo: { ...fromToken, balanceMultiplier: '0.2' },
        fromAmount: '1.000000',
        slippage: returned,
        fee,
      },
      tx: fixture.execution.encodedTx,
    });
    mockVerifyUSDaiSwap.mockResolvedValue({
      spender: '0xspender',
      amount: params.amount,
    });
    mockCheckAllowance.mockResolvedValue({ isApproved: !needsApproval });
    const prepared = await prepareEarnSwap({ ...params, quote });
    expect(mockBuildSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        slippagePercentage: ratio * 100,
        quoteResultCtx: quote.quoteResultCtx,
      }),
    );
    const { sender, swapBuildResData } = prepared.execution.swapInfo;
    expect(prepared.approvesInfo).toHaveLength(needsApproval ? 1 : 0);
    expect(mockVerifyUSDaiSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: params.amount,
        build: expect.objectContaining({ fromAmount: '1.000000', fee }),
      }),
    );
    expect(swapBuildResData.result.slippage).toBe(expected);
    expect(swapBuildResData.result.fee?.otherFeeInfos).toBeUndefined();
    expect(swapBuildResData.result.fee?.estimatedFeeFiatValue).toBe(0.42);
    expect(sender.amount).toBe(params.amount);
    expect(swapBuildResData.result.fromAmount).toBe(params.amount);
    expect(sender.token.balanceMultiplier).toBeUndefined();
    expect(fee.otherFeeInfos).toHaveLength(2);
  },
);

it('carries the Earn source, payer and amount into both quote and build', async () => {
  const params = {
    fromToken,
    toToken,
    amount: '1',
    account: payer,
    source: ESwapQuoteSource.EARN,
  };
  const controller = new AbortController();
  const request = fetchEarnSwapQuote({ ...params, signal: controller.signal });
  const expected = expect.objectContaining({
    source: 'earn',
    accountId: payer.accountId,
    userAddress: payer.address,
    fromTokenAmount: '1',
  });
  expect(mockFetchQuote).toHaveBeenCalledWith(expected);
  expect(mockFetchQuote).toHaveBeenCalledWith(
    expect.objectContaining({ autoSlippage: true }),
  );
  controller.abort();
  await expect(request).rejects.toMatchObject({ reason: 'cancelled' });
  const fixture = prepareSwapFixture();
  const quote = {
    ...fixture.buildRes.result,
    fromAmount: '1',
    toAmount: '4',
    autoSuggestedSlippage: 3,
    allowanceResult: { amount: '1', allowanceTarget: '0xspender' },
  };
  mockBuildSwap.mockResolvedValue({ result: quote });
  mockCheckAllowance.mockResolvedValue({ isApproved: false });
  jest.mocked(buildMarketExecutionPayload).mockResolvedValue(fixture.execution);
  const prepared = await prepareEarnSwap({ ...params, quote });
  expect(mockBuildSwap).toHaveBeenCalledWith(expected);
  expect(mockBuildSwap).toHaveBeenCalledWith(
    expect.objectContaining({ slippagePercentage: 3 }),
  );
  expect(prepared.approvesInfo).toMatchObject([
    {
      amount: '1',
      owner: payer.address,
      spender: '0xspender',
      isMax: false,
    },
  ]);
});

it.each([
  { info: { provider: 'other', providerName: 'other' } },
  { fromAmount: '2' },
  { allowanceResult: { amount: '1', allowanceTarget: '0xother' } },
])(
  'rejects a change to the selected Earn swap before preparing approval %j',
  async (change) => {
    const fixture = prepareSwapFixture();
    const quote = {
      ...fixture.buildRes.result,
      fromAmount: '1',
      toAmount: '4',
      allowanceResult: { amount: '1', allowanceTarget: '0xspender' },
    };
    mockBuildSwap.mockResolvedValue({ result: { ...quote, ...change } });
    jest
      .mocked(buildMarketExecutionPayload)
      .mockResolvedValue(fixture.execution);
    mockCheckAllowance.mockResolvedValue({ isApproved: false });
    await expect(
      prepareEarnSwap({
        fromToken,
        toToken,
        amount: '1',
        account: payer,
        source: ESwapQuoteSource.EARN,
        quote,
      }),
    ).rejects.toMatchObject({ reason: 'noRoute' });
    expect(mockCheckAllowance).not.toHaveBeenCalled();
  },
);
