import { isTaskAccountCurrent } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';
import { buildMarketExecutionPayload } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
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
  ESwapTradeSource,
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
  payerAccountId,
}: {
  approval?: boolean;
  swapRecovery?: IEarnSwapRecovery;
  isSendCurrent?: () => boolean;
  signal?: AbortSignal;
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
    abandon: jest.fn(),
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
    swapRecovery,
  });
  const confirm = navigate.mock.calls[0]?.[0];
  if (!confirm) throw new OneKeyLocalError('Confirmation did not open');
  return { prepared, reservation, onAccepted, confirm, result, isCurrent };
}

// The transactions a confirm page hands its send guard
const approvalTx = (prepared: IEarnSwapPrepared, uuid = 'approval-uuid') => ({
  encodedTx: 'approval',
  uuid,
  approveInfo: prepared.approvesInfo[0],
});
const swapTx = (prepared: IEarnSwapPrepared, uuid = fact.uuid) => ({
  encodedTx: 'swap',
  uuid,
  swapInfo: prepared.execution.swapInfo,
});
const swapSend = (prepared: IEarnSwapPrepared, uuid = fact.uuid) => ({
  unsignedTxs: [swapTx(prepared, uuid)],
});
const sentSwap = (prepared?: IEarnSwapPrepared) =>
  ({
    signedTx: {
      txid: 'swap-tx',
      rawTx: '',
      encodedTx: null,
      swapInfo: prepared?.execution.swapInfo,
    },
    decodedTx: {},
  }) as ISendTxOnSuccessData;
const recoveryFixture: IEarnSwapRecovery = {
  sender: { ...payer, token: fromToken, amount: '1' },
  receiver: { ...payer, token: toToken, amount: '4' },
  provider: { provider: 'fixture', providerName: 'Fixture' },
  useOrderId: false,
  currency: { id: 'usd', symbol: '$' },
  createdAt: 1,
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A guard that finds the swap can no longer be sent closes its page, as the
// Swap page's own does on an expired quote
async function expectClosesPage(guard: unknown) {
  const error: unknown = await Promise.resolve(guard).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof BeforeSendAbortError))
    throw new OneKeyLocalError('The guard did not close the page');
  expect(error.onAbort()).toBe(true);
}

it('closes the page of a send that went stale during its claim, and frees the claim', async () => {
  let sendCurrent = true;
  const { confirm, prepared, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  reservation.markUnknown.mockImplementation(async () => {
    sendCurrent = false;
  });
  await expectClosesPage(confirm.onBeforeSend?.(swapSend(prepared)));
  await expect(result).rejects.toMatchObject({ reason: 'cancelled' });
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.abandon).not.toHaveBeenCalled();
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it('persists an accepted broadcast after its send fence becomes stale', async () => {
  let sendCurrent = true;
  const { confirm, prepared, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  await confirm.onBeforeSend?.(swapSend(prepared));
  sendCurrent = false;
  const sent = sentSwap();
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
  const { confirm, prepared, reservation, result } = startConfirmation({
    payerAccountId,
  });
  await confirm.onBeforeSend?.(swapSend(prepared));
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

describe('a swap confirmation that closes', () => {
  it('lets go of a send under way, and records the hash it reports later', async () => {
    const page = new AbortController();
    const { confirm, prepared, result, reservation, onAccepted } =
      startConfirmation({ signal: page.signal });
    await confirm.onBeforeSend?.(swapSend(prepared));
    page.abort();
    await expect(result).resolves.toBeUndefined();
    // The stored claim stays for the send that may be out; this window holds
    // nothing more
    expect(reservation.abandon).toHaveBeenCalledTimes(1);
    expect(reservation.release).not.toHaveBeenCalled();
    const sent = sentSwap();
    confirm.onSuccess?.([sent]);
    await settle();
    expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
    expect(onAccepted).toHaveBeenCalledWith('swap-tx', sent);
  });

  it('frees its claim at once when nothing was sent', async () => {
    const page = new AbortController();
    const { result, reservation } = startConfirmation({ signal: page.signal });
    page.abort();
    await expect(result).resolves.toBeUndefined();
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(reservation.abandon).not.toHaveBeenCalled();
  });

  it('frees a swap closed before its send, whatever ran before it', async () => {
    const { confirm, reservation, result } = startConfirmation();
    await confirm.onBeforePreActions?.();
    confirm.onCancel?.();
    await expect(result).resolves.toBeUndefined();
    expect(reservation.markUnknown).not.toHaveBeenCalled();
    expect(reservation.release).toHaveBeenCalledTimes(1);
    // Nothing is sent from a page that closed
    await expectClosesPage(confirm.onBeforeSend?.({}));
  });

  it('waits for a claim under way, then frees it, and sends nothing', async () => {
    const { confirm, prepared, result, reservation } = startConfirmation();
    const claim = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    reservation.markUnknown.mockImplementation(() => {
      started.resolve();
      return claim.promise;
    });
    const beforeSend = confirm.onBeforeSend?.(swapSend(prepared));
    await started.promise;
    confirm.onCancel?.();
    expect(reservation.release).not.toHaveBeenCalled();
    claim.resolve();
    await expectClosesPage(beforeSend);
    await expect(result).resolves.toBeUndefined();
    expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
    expect(reservation.release).toHaveBeenCalledTimes(1);
    expect(reservation.abandon).not.toHaveBeenCalled();
  });
});

it('closes the page when its first guard finds the form moved on, with nothing claimed', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  sendCurrent = false;
  await expectClosesPage(confirm.onBeforePreActions?.());
  await expect(result).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.markUnknown).not.toHaveBeenCalled();
});

it('closes the page when a later guard finds the form moved on, with nothing claimed', async () => {
  let sendCurrent = true;
  const { confirm, reservation, result } = startConfirmation({
    isSendCurrent: () => sendCurrent,
  });
  await confirm.onBeforePreActions?.();
  sendCurrent = false;
  await expectClosesPage(confirm.onBeforePreActions?.());
  await expect(result).rejects.toMatchObject({ reason: 'cancelled' });
  expect(reservation.markUnknown).not.toHaveBeenCalled();
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

it('passes overlapping guards: a second Confirm is no conflict', async () => {
  const { confirm, reservation } = startConfirmation();
  const accountCheck = Promise.withResolvers<boolean>();
  jest.mocked(isTaskAccountCurrent).mockReturnValueOnce(accountCheck.promise);
  const first = confirm.onBeforePreActions?.();
  const second = confirm.onBeforePreActions?.();
  accountCheck.resolve(true);
  await expect(first).resolves.toBeUndefined();
  await expect(second).resolves.toBeUndefined();
  expect(reservation.markUnknown).not.toHaveBeenCalled();
  expect(reservation.release).not.toHaveBeenCalled();
});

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

it('carries on with the amount the swap service reports, held to the quote, if the receipt cannot be read', async () => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const output = { ...toToken, contractAddress: `0x${'b'.repeat(40)}` };
  mockFetchState.mockResolvedValue({
    state: ESwapTxHistoryStatus.SUCCESS,
    dealReceiveAmount: '30',
  });
  mockRpc.mockRejectedValue(new Error('RPC unavailable'));
  // Reported 30 against a quote of 4
  await expect(
    waitForEarnSwap({
      txId: `0x${'1'.repeat(64)}`,
      prepared: prepareSwapFixture(),
      toToken: output,
      account: sender,
    }),
  ).resolves.toEqual({ receivedAmount: '4' });
  expect(mockRpc).toHaveBeenCalled();
  expect(mockFetchHistoryDetails).not.toHaveBeenCalled();
});

it.each([
  ['reverted', '0x0', [], 'rejects'],
  ['brought the receiver nothing', '0x1', [], 'resolves'],
] as const)(
  'never carries on with the amount the swap service reports once the receipt shows the swap %s',
  async (_case, status, logs, outcome) => {
    const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
    const output = { ...toToken, contractAddress: `0x${'b'.repeat(40)}` };
    const txId = `0x${'1'.repeat(64)}`;
    const blockHash = `0x${'2'.repeat(64)}`;
    mockFetchState.mockResolvedValue({
      state: ESwapTxHistoryStatus.SUCCESS,
      dealReceiveAmount: '30',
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
          status,
          from: sender.address,
          logs,
        },
      ],
    ]);
    mockRpc.mockImplementation(async ({ request }) => [
      { id: 0, jsonrpc: '2.0', result: responses.get(request.method) },
    ]);
    const waiting = waitForEarnSwap({
      txId,
      prepared: prepareSwapFixture(),
      toToken: output,
      account: sender,
    });
    if (outcome === 'rejects')
      await expect(waiting).rejects.toMatchObject({ reason: 'failed' });
    else await expect(waiting).resolves.toEqual({});
  },
);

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
  'ends the wait with no amount on a remotely failed swap, given $scenario',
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
    // The receipt shows it ran: the wait ends at once, with no failure that
    // would call the source tokens unspent and no amount to carry on with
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
    ).resolves.toEqual({});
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

it('reports a remotely failed swap as failed where no receipt can be read for it', async () => {
  const solana = { ...payer, networkId: 'sol--101', address: 'fixture-sol' };
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
  await expect(
    waitForEarnSwap({
      txId: 'fixture-sol-signature',
      prepared: prepareSwapFixture(),
      toToken: { ...toToken, networkId: solana.networkId },
      account: solana,
    }),
  ).rejects.toMatchObject({ reason: 'failed' });
  expect(mockRpc).not.toHaveBeenCalled();
});

// A route split across pools pays the output in several transfers: what the
// swap brought is their sum, less anything the same transaction took back
it('funds a swap its route paid in several transfers with their sum', async () => {
  const sender = { ...payer, address: `0x${'a'.repeat(40)}` };
  const txId = `0x${'1'.repeat(64)}`;
  const walletTopic = `0x${sender.address.slice(2).padStart(64, '0')}`;
  const poolTopic = `0x${'0'.repeat(24)}${'c'.repeat(40)}`;
  const transfer = (units: number, out = false) => ({
    address: toToken.contractAddress,
    transactionHash: txId,
    blockHash: SOURCE_BLOCK_HASH,
    topics: [
      TRANSFER_TOPIC,
      out ? walletTopic : poolTopic,
      out ? poolTopic : walletTopic,
    ],
    data: `0x${units.toString(16).padStart(64, '0')}`,
  });
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.SUCCESS });
  mockSourceChain(() => ({
    txId,
    from: sender.address,
    status: '0x1',
    logs: [
      transfer(1_500_000),
      transfer(1_250_000),
      transfer(750_000),
      transfer(250_000, true),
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
// than the confirm page quoted; with no quote there is no amount to carry on
// with (#328, #336)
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
    {},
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

it('takes the same EVM funding hash in another casing as the one it recorded', async () => {
  const { confirm, prepared, reservation, onAccepted, result } =
    startConfirmation();
  reservation.markSubmitted.mockImplementation(async () => {
    jest
      .mocked(getEarnFunding)
      .mockReturnValue({ status: 'submitted', txId: '0xabc' });
  });
  await confirm.onBeforeSend?.(swapSend(prepared));
  const sent = {
    signedTx: { txid: '0xAbC', rawTx: '', encodedTx: null },
    decodedTx: {},
  } as ISendTxOnSuccessData;
  confirm.onSuccess?.([sent]);
  await expect(result).resolves.toEqual(sent);
  await confirm.onLateBroadcastAccepted?.({ ...fact, txid: '0xabc' });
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

it('closes the page with the reason when its claim cannot be stored', async () => {
  const { confirm, prepared, reservation, result } = startConfirmation();
  reservation.markUnknown.mockRejectedValueOnce(
    new Error('storage unavailable'),
  );
  await expectClosesPage(confirm.onBeforeSend?.(swapSend(prepared)));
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
  expect(firstRequest.source).toBe(ESwapQuoteSource.EARN);
  expect(secondRequest.source).toBe(ESwapQuoteSource.EARN);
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

// STK-02: the page stays open after a failed send and owns the retry
it('takes a second Confirm after a failed send, with one claim', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation();
  await confirm.onBeforeSend?.(swapSend(prepared));
  confirm.onConfirmationFail?.(new Error('RPC error'));
  await confirm.onBeforePreActions?.();
  await confirm.onBeforeSend?.(swapSend(prepared));
  const sent = sentSwap();
  confirm.onSuccess?.([sent]);
  await expect(result).resolves.toEqual(sent);
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(reservation.release).not.toHaveBeenCalled();
  expect(reservation.abandon).not.toHaveBeenCalled();
});

it('lets go of a send that may be out when its page closes after a failed attempt', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation();
  await confirm.onBeforeSend?.(swapSend(prepared));
  confirm.onConfirmationFail?.(new Error('RPC error'));
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  // Its stored claim stays for a hash that may still arrive
  expect(reservation.abandon).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
});

it('closes the page as expired when the route lapses during its claim', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation();
  reservation.markUnknown.mockImplementation(async () => {
    prepared.validUntil = Date.now() - 1;
  });
  // A route that lapsed while the wallet held it reads as expired, so the
  // form asks for a fresh quote rather than calling it "no route" (EARN-25)
  await expectClosesPage(confirm.onBeforeSend?.(swapSend(prepared)));
  await expect(result).rejects.toMatchObject({ reason: 'expired' });
  expect(reservation.release).toHaveBeenCalledTimes(1);
});

// A failure before the broadcast sent nothing: the page stays open for
// another attempt, and closing it frees the form at once
it.each([
  [
    'a signature the wallet turned down',
    Object.assign(new OneKeyLocalError('User rejected.'), { code: 4001 }),
  ],
  ['a wrong password', new OneKeyLocalError('Wrong password')],
  ['a watch-only account', new OneKeyLocalError('Watch-only account')],
  ['a failed gas estimate', new OneKeyLocalError('Gas estimate failed')],
])('never locks the form on %s', async (_case, error) => {
  const { confirm, prepared, result, reservation } = startConfirmation();
  const ended = jest.fn();
  void result.then(ended, ended);
  await confirm.onBeforeSend?.(swapSend(prepared));
  confirm.onSafePreSendFail?.(error);
  // Confirm again on the page that stayed open
  await confirm.onBeforePreActions?.();
  await confirm.onBeforeSend?.(swapSend(prepared));
  confirm.onSafePreSendFail?.(error);
  await settle();
  expect(ended).not.toHaveBeenCalled();
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.abandon).not.toHaveBeenCalled();
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

it('records the verified single swap after closing and rejects facts from other accounts or networks', async () => {
  const { confirm, prepared, result, reservation, onAccepted } =
    startConfirmation();
  await confirm.onBeforeSend?.(swapSend(prepared));
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  expect(reservation.abandon).toHaveBeenCalledTimes(1);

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
  // The page already closed: the failure has no one left to tell
  await confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'swap-uuid' });
  expect(onAccepted).toHaveBeenCalledWith('swap-tx', undefined);
  expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  expect(reservation.release).not.toHaveBeenCalled();
});

it('claims a batch with ambiguous ids without a uuid, and takes no late hash for it', async () => {
  const { confirm, prepared, result, reservation } = startConfirmation({
    approval: true,
  });
  await confirm.onBeforeSend?.({
    unsignedTxs: [
      approvalTx(prepared, 'duplicate'),
      swapTx(prepared, 'duplicate'),
    ],
  });
  expect(reservation.markUnknown).toHaveBeenCalledWith(undefined, undefined);
  confirm.onCancel?.();
  await expect(result).resolves.toBeUndefined();
  await confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'duplicate' });
  expect(reservation.markSubmitted).not.toHaveBeenCalled();
});

// A hardware or external wallet confirms the approval on a page of its own,
// then the swap on the next (SendConfirmFromSwap): every page runs the
// guards, and only the last one reports success
describe('an approval and a swap confirmed on pages of their own', () => {
  it('claims at the swap only, takes a second Confirm there, and records the swap', async () => {
    const { confirm, prepared, reservation, onAccepted, result } =
      startConfirmation({ approval: true, swapRecovery: recoveryFixture });
    // The approval's page
    await confirm.onBeforePreActions?.();
    await confirm.onBeforeSend?.({ unsignedTxs: [approvalTx(prepared)] });
    expect(reservation.markUnknown).not.toHaveBeenCalled();
    // The swap's page: a failed attempt, then Confirm again
    await confirm.onBeforePreActions?.();
    await confirm.onBeforeSend?.(swapSend(prepared, 'swap-uuid'));
    confirm.onSafePreSendFail?.(new OneKeyLocalError('Device disconnected'));
    await confirm.onBeforePreActions?.();
    await confirm.onBeforeSend?.(swapSend(prepared, 'swap-uuid'));
    expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
    expect(reservation.markUnknown).toHaveBeenCalledWith(
      recoveryFixture,
      'swap-uuid',
    );
    const sent = sentSwap(prepared);
    confirm.onSuccess?.([sent]);
    await expect(result).resolves.toEqual(sent);
    expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
    expect(onAccepted).toHaveBeenCalledWith('swap-tx', sent);
    expect(reservation.release).not.toHaveBeenCalled();
    expect(reservation.abandon).not.toHaveBeenCalled();
  });

  it.each([
    ['cancelled', false],
    ['closed by a failed send', true],
  ])(
    'frees the form when the approval page is %s: no swap was claimed',
    async (_case, failed) => {
      const { confirm, prepared, reservation, result } = startConfirmation({
        approval: true,
      });
      await confirm.onBeforeSend?.({ unsignedTxs: [approvalTx(prepared)] });
      // The stack pops the page of a failed send, whose unmount reports the
      // cancel
      if (failed) confirm.onConfirmationFail?.(new Error('RPC error'));
      confirm.onCancel?.();
      await expect(result).resolves.toBeUndefined();
      expect(reservation.markUnknown).not.toHaveBeenCalled();
      expect(reservation.release).toHaveBeenCalledTimes(1);
      expect(reservation.abandon).not.toHaveBeenCalled();
    },
  );

  it('lets go of a swap that may be out when its page is closed by a failed send', async () => {
    const { confirm, prepared, reservation, result } = startConfirmation({
      approval: true,
    });
    await confirm.onBeforeSend?.({ unsignedTxs: [approvalTx(prepared)] });
    await confirm.onBeforeSend?.(swapSend(prepared, 'swap-uuid'));
    confirm.onConfirmationFail?.(new Error('RPC error'));
    confirm.onCancel?.();
    await expect(result).resolves.toBeUndefined();
    expect(reservation.abandon).toHaveBeenCalledTimes(1);
    expect(reservation.release).not.toHaveBeenCalled();
    // Its hash, found later, is recorded; the approval's never is
    await confirm.onLateBroadcastAccepted?.({
      ...fact,
      uuid: 'approval-uuid',
      txid: 'approval-tx',
    });
    expect(reservation.markSubmitted).not.toHaveBeenCalled();
    await confirm.onLateBroadcastAccepted?.({ ...fact, uuid: 'swap-uuid' });
    expect(reservation.markSubmitted).toHaveBeenCalledWith('swap-tx');
  });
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
    expect(mockBuildSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        source: ESwapQuoteSource.EARN,
        protocol: EProtocolOfExchange.SWAP,
        tradeSource: ESwapTradeSource.SWAP_BRIDGE,
      }),
    );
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
