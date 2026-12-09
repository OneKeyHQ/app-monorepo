import { buildRecoveredEarnSwapHistory } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import type {
  IEarnFundingState,
  IEarnSwapRecovery,
} from '@onekeyhq/shared/types/earn/funding';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';

import { isTaskAccountCurrent } from '../../tasks/taskAccount';

import { reconcileEarnSwapFunding } from './earnRouterSwap';

const mockRefresh = jest.fn<Promise<IEarnFundingState | undefined>, [string]>();
const mockGetFunding = jest.fn<IEarnFundingState | undefined, [string]>();
const mockGetHistory = jest.fn<
  Promise<ISwapTxHistory | undefined>,
  [{ txId: string }]
>();
const mockRestoreHistory = jest.fn<
  Promise<boolean>,
  [{ scope: string; txId: string }]
>();
const mockHistoryDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockRpc = jest.fn<
  Promise<unknown[]>,
  [{ request: { method: string; params?: unknown[] } }]
>();
const mockSettle = jest.fn<Promise<void>, [string, string, string]>();
const mockRecoverFunding = jest.fn<Promise<void>, [string]>();
const mockSyncReplacements = jest.fn<
  Promise<{ funding: IEarnFundingState | null; whole: boolean }>,
  [string]
>();
const mockRelease = jest.fn<Promise<void>, [string, string, string?]>();
const mockFetchState = jest.fn<
  Promise<{ state: ESwapTxHistoryStatus; dealReceiveAmount?: string }>,
  [unknown]
>();
jest.mock('./earnFundingRegistry', () => ({
  refreshEarnFunding: (scope: string) => mockRefresh(scope),
  getEarnFunding: (scope: string) => mockGetFunding(scope),
  releaseEarnFunding: (scope: string, txId: string, stage?: string) =>
    stage ? mockRelease(scope, txId, stage) : mockRelease(scope, txId),
  settleEarnFunding: (scope: string, txId: string, amount: string) =>
    mockSettle(scope, txId, amount),
}));
jest.mock('../../tasks/taskAccount', () => ({
  ...jest.requireActual<typeof import('../../tasks/taskAccount')>(
    '../../tasks/taskAccount',
  ),
  isTaskAccountCurrent: jest.fn(async () => true),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchHistoryTxDetails: (args: unknown) => mockHistoryDetails(args),
    },
    serviceDApp: {
      proxyRPCCall: (args: Parameters<typeof mockRpc>[0]) => mockRpc(args),
    },
    serviceStaking: {
      recoverEarnSwapFunding: (scope: string) => mockRecoverFunding(scope),
      syncEarnFundingReplacements: (scope: string) =>
        mockSyncReplacements(scope),
    },
    serviceSwap: {
      getSwapHistoryByTxId: (params: { txId: string }) =>
        mockGetHistory(params),
      restoreEarnSwapHistory: (params: { scope: string; txId: string }) =>
        mockRestoreHistory(params),
      fetchTxState: (params: unknown) => mockFetchState(params),
    },
  },
}));

const fromToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0x1',
  symbol: 'A',
  decimals: 18,
};
const toToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0x2',
  symbol: 'B',
  decimals: 6,
};
const account = { accountId: 'account', networkId: 'evm--1', address: '0xabc' };
const recovery: IEarnSwapRecovery = {
  sender: { ...account, amount: '1', token: fromToken },
  receiver: { ...account, amount: '2', token: toToken },
  provider: { provider: 'provider', providerName: 'Provider' },
  useOrderId: false,
  currency: { id: 'usd', symbol: '$' },
  createdAt: 1,
};
const state: IEarnFundingState = {
  status: 'submitted',
  txId: 'swap-tx',
  intentAmount: '1',
  swapRecovery: recovery,
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(isTaskAccountCurrent).mockResolvedValue(true);
  mockRefresh.mockResolvedValue(state);
  mockGetFunding.mockReturnValue(state);
  mockRestoreHistory.mockResolvedValue(true);
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.PENDING });
  mockSyncReplacements.mockResolvedValue({ funding: null, whole: false });
});

it.each(['sol--101', 'evm--1'])(
  'continues manually without raw ERC-20 receipt evidence on %s',
  async (networkId) => {
    const isNative = networkId === 'evm--1';
    const wallet = { ...account, networkId, address: `0x${'a'.repeat(40)}` };
    const payToken = { ...fromToken, networkId };
    const receiveToken = { ...toToken, networkId, isNative };
    const txId = `0x${'1'.repeat(64)}`;
    const snapshot: IEarnSwapRecovery = {
      ...recovery,
      sender: { ...recovery.sender, ...wallet, token: payToken },
      receiver: { ...recovery.receiver, ...wallet, token: receiveToken },
    };
    mockRefresh.mockResolvedValue({ ...state, txId, swapRecovery: snapshot });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(snapshot, txId),
    );
    mockFetchState.mockResolvedValue({
      state: ESwapTxHistoryStatus.SUCCESS,
      dealReceiveAmount: '30',
    });
    const onUnquantified = jest.fn<void, [() => Promise<void>]>();
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken: payToken,
      toToken: receiveToken,
      account: wallet,
      onUnquantified,
    });
    expect(mockSettle).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(onUnquantified).toHaveBeenCalledTimes(1);
    expect(mockRelease).not.toHaveBeenCalled();
  },
);

it('rechecks a persisted unknown swap before restoring its history', async () => {
  const unknown: IEarnFundingState = {
    status: 'unknown',
    intentAmount: '1',
    swapRecovery: recovery,
    swapTxUuid: 'swap-uuid',
  };
  mockRefresh.mockResolvedValueOnce(unknown).mockResolvedValue(state);
  mockGetHistory
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(buildRecoveredEarnSwapHistory(recovery, 'swap-tx'));
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRecoverFunding).toHaveBeenCalledWith('scope');
  expect(mockRestoreHistory).toHaveBeenCalledWith({
    scope: 'scope',
    txId: 'swap-tx',
  });
});

it('keeps an unverified or conflicting unknown attempt blocked', async () => {
  const unknown: IEarnFundingState = {
    status: 'unknown',
    intentAmount: '1',
    swapRecovery: recovery,
    swapTxUuid: 'swap-uuid',
  };
  mockRefresh.mockResolvedValue(unknown);
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRecoverFunding).toHaveBeenCalledTimes(1);
  expect(mockRestoreHistory).not.toHaveBeenCalled();
  mockRecoverFunding.mockClear();
  mockRefresh.mockResolvedValue({ ...unknown, txIdConflict: true });
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRecoverFunding).not.toHaveBeenCalled();
});

const TX_ID = `0x${'1'.repeat(64)}`;
const BLOCK_HASH = `0x${'2'.repeat(64)}`;
const evmWallet = { ...account, address: `0x${'a'.repeat(40)}` };
const evmOutput: ISwapToken = {
  ...toToken,
  contractAddress: `0x${'b'.repeat(40)}`,
};
// Quoted above the credits the receipts below prove, which a deposit
// continues with only up to its quote (#328, #336)
const evmRecovery: IEarnSwapRecovery = {
  ...recovery,
  sender: { ...recovery.sender, ...evmWallet },
  receiver: {
    ...recovery.receiver,
    ...evmWallet,
    token: evmOutput,
    amount: '4',
  },
};

// What the node answers about the funding transaction: no receipt yet unless
// a status is given
function mockSourceReceipt({
  status,
  from = evmWallet.address,
  logs = [],
  finalizedHeight = '0x5',
}: {
  status?: '0x0' | '0x1';
  from?: string;
  logs?: unknown[];
  finalizedHeight?: string;
}) {
  const response = new Map<string, unknown>([
    ['eth_chainId', '0x1'],
    ['eth_getBlockByNumber', { number: '0x5', hash: BLOCK_HASH }],
    ['eth_call', `0x${evmOutput.decimals.toString(16).padStart(64, '0')}`],
    [
      'eth_getTransactionReceipt',
      status
        ? {
            transactionHash: TX_ID,
            blockHash: BLOCK_HASH,
            blockNumber: '0x5',
            status,
            from,
            logs,
          }
        : null,
    ],
  ]);
  mockRpc.mockImplementation(async ({ request }) => [
    request.method === 'eth_getBlockByNumber' &&
    request.params?.[0] === 'finalized'
      ? { number: finalizedHeight, hash: BLOCK_HASH }
      : response.get(request.method),
  ]);
}

// The finish a remotely failed swap hands the user lets go of its submitted
// record once confirmed
async function expectHandedToUser(
  onUnquantified: jest.Mock<void, [() => Promise<void>, unknown]>,
) {
  expect(onUnquantified).toHaveBeenCalledTimes(1);
  expect(onUnquantified).toHaveBeenCalledWith(expect.any(Function), {
    reportedFailed: true,
  });
  expect(mockRelease).not.toHaveBeenCalled();
  await onUnquantified.mock.calls[0]?.[0]();
  expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID, 'submitted');
}

it.each([
  { receipt: 'reverted', status: '0x0' as const, end: 'released' },
  { receipt: 'executed', status: '0x1' as const, end: 'handed' },
  { receipt: 'missing', status: undefined, end: 'kept' },
])(
  'settles a history-failed source transaction by its own receipt after persisting failed history ($receipt)',
  async ({ status, end }) => {
    const failed: IEarnFundingState = {
      ...state,
      status: 'submitted',
      txId: TX_ID,
      swapRecovery: evmRecovery,
      sourceTxFailed: true,
    };
    const existing = buildRecoveredEarnSwapHistory(evmRecovery, TX_ID);
    mockRefresh.mockResolvedValue(failed);
    mockGetFunding.mockReturnValue(failed);
    mockGetHistory.mockResolvedValueOnce(existing).mockResolvedValueOnce({
      ...existing,
      status: ESwapTxHistoryStatus.FAILED,
      sourceTxFailed: true,
    });
    mockSourceReceipt({ status });
    const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
      onUnquantified,
    });
    expect(mockRestoreHistory).toHaveBeenCalledWith({
      scope: 'scope',
      txId: TX_ID,
    });
    expect(mockRpc).toHaveBeenCalled();
    if (end === 'released') {
      expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    } else {
      expect(mockRelease).not.toHaveBeenCalled();
    }
    if (end === 'handed') {
      await expectHandedToUser(onUnquantified);
    } else {
      expect(onUnquantified).not.toHaveBeenCalled();
    }
    expect(mockSettle).not.toHaveBeenCalled();
    expect(mockFetchState).not.toHaveBeenCalled();
  },
);

it.each([
  { receipt: 'reverted', status: '0x0' as const, end: 'released' },
  {
    receipt: 'reverted by another sender',
    status: '0x0' as const,
    end: 'kept',
  },
  {
    receipt: 'reverted above the finalized block',
    status: '0x0' as const,
    finalizedHeight: '0x4',
    end: 'kept',
  },
  {
    receipt: 'executed with a proven credit',
    status: '0x1' as const,
    end: 'funded',
  },
  {
    receipt: 'executed without a credit',
    status: '0x1' as const,
    end: 'handed',
  },
  { receipt: 'missing', status: undefined, end: 'kept' },
])(
  'acts on a remotely failed swap only by its own receipt ($receipt)',
  async ({ receipt, status, finalizedHeight, end }) => {
    mockRefresh.mockResolvedValue({
      ...state,
      txId: TX_ID,
      swapRecovery: evmRecovery,
    });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(evmRecovery, TX_ID),
    );
    mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
    mockSourceReceipt({
      status,
      finalizedHeight,
      from: receipt.includes('another')
        ? `0x${'c'.repeat(40)}`
        : evmWallet.address,
      logs:
        end === 'funded'
          ? [
              {
                address: evmOutput.contractAddress,
                transactionHash: TX_ID,
                blockHash: BLOCK_HASH,
                topics: [
                  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                  `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
                  `0x${evmWallet.address.slice(2).padStart(64, '0')}`,
                ],
                data: `0x${(3_250_000).toString(16).padStart(64, '0')}`,
              },
            ]
          : [],
    });
    const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
      onUnquantified,
    });
    if (end === 'released') {
      expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    }
    if (end === 'funded') {
      expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3.25');
    } else {
      expect(mockSettle).not.toHaveBeenCalled();
    }
    if (end === 'handed') {
      await expectHandedToUser(onUnquantified);
    } else {
      expect(onUnquantified).not.toHaveBeenCalled();
    }
    if (end === 'kept' || end === 'funded') {
      expect(mockRelease).not.toHaveBeenCalled();
    }
  },
);

// A proven credit continues the deposit by itself only up to the quote the
// record kept; with no quote the user finishes it (#328, #336)
it.each([
  { settlement: 'settled', txState: ESwapTxHistoryStatus.SUCCESS, quoted: '3' },
  {
    settlement: 'reported failed',
    txState: ESwapTxHistoryStatus.FAILED,
    quoted: '3',
  },
  { settlement: 'settled', txState: ESwapTxHistoryStatus.SUCCESS, quoted: '' },
  {
    settlement: 'reported failed',
    txState: ESwapTxHistoryStatus.FAILED,
    quoted: '',
  },
])(
  "holds a $settlement swap's credit to its quote ('$quoted')",
  async ({ settlement, txState, quoted }) => {
    const snapshot: IEarnSwapRecovery = {
      ...evmRecovery,
      receiver: { ...evmRecovery.receiver, amount: quoted },
    };
    mockRefresh.mockResolvedValue({
      ...state,
      txId: TX_ID,
      swapRecovery: snapshot,
    });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(snapshot, TX_ID),
    );
    mockFetchState.mockResolvedValue({
      state: txState,
      dealReceiveAmount: '30',
    });
    mockSourceReceipt({
      status: '0x1',
      logs: [
        {
          address: evmOutput.contractAddress,
          transactionHash: TX_ID,
          blockHash: BLOCK_HASH,
          topics: [
            '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
            `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
            `0x${evmWallet.address.slice(2).padStart(64, '0')}`,
          ],
          data: `0x${(3_250_000).toString(16).padStart(64, '0')}`,
        },
      ],
    });
    const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
      onUnquantified,
    });
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockHistoryDetails).not.toHaveBeenCalled();
    if (quoted) {
      expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3');
      expect(onUnquantified).not.toHaveBeenCalled();
    } else {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(onUnquantified).toHaveBeenCalledWith(
        expect.any(Function),
        settlement === 'settled' ? {} : { reportedFailed: true },
      );
    }
  },
);

it('hands the user a refunded bridge whose source ran, without funding it', async () => {
  const destination = { ...evmWallet, networkId: 'evm--8453' };
  const bridgedOutput = { ...evmOutput, networkId: destination.networkId };
  const snapshot: IEarnSwapRecovery = {
    ...evmRecovery,
    receiver: {
      ...evmRecovery.receiver,
      ...destination,
      token: bridgedOutput,
    },
  };
  mockRefresh.mockResolvedValue({
    ...state,
    txId: TX_ID,
    swapRecovery: snapshot,
  });
  mockGetHistory.mockResolvedValue(
    buildRecoveredEarnSwapHistory(snapshot, TX_ID),
  );
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.REFUNDED });
  mockSourceReceipt({ status: '0x1' });
  const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken: bridgedOutput,
    account: evmWallet,
    toAccount: destination,
    onUnquantified,
  });
  expect(mockSettle).not.toHaveBeenCalled();
  expect(mockRpc).not.toHaveBeenCalledWith(
    expect.objectContaining({
      request: expect.objectContaining({ method: 'eth_call' }),
    }),
  );
  await expectHandedToUser(onUnquantified);
});

it('hands the user a remotely failed swap whose receipt cannot be read here', async () => {
  const networkId = 'sol--101';
  const solWallet = { ...evmWallet, networkId };
  const payToken = { ...fromToken, networkId };
  const receiveToken = { ...evmOutput, networkId };
  const snapshot: IEarnSwapRecovery = {
    ...evmRecovery,
    sender: { ...evmRecovery.sender, ...solWallet, token: payToken },
    receiver: { ...evmRecovery.receiver, ...solWallet, token: receiveToken },
  };
  mockRefresh.mockResolvedValue({
    ...state,
    txId: TX_ID,
    swapRecovery: snapshot,
  });
  mockGetHistory.mockResolvedValue(
    buildRecoveredEarnSwapHistory(snapshot, TX_ID),
  );
  mockFetchState.mockResolvedValue({ state: ESwapTxHistoryStatus.FAILED });
  const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken: payToken,
    toToken: receiveToken,
    account: solWallet,
    onUnquantified,
  });
  expect(mockFetchState).toHaveBeenCalled();
  expect(mockRpc).not.toHaveBeenCalled();
  expect(mockSettle).not.toHaveBeenCalled();
  await expectHandedToUser(onUnquantified);
});

it('recreates a missing history from the persisted same-scope submitted receipt', async () => {
  mockGetHistory
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(buildRecoveredEarnSwapHistory(recovery, 'swap-tx'));
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRestoreHistory).toHaveBeenCalledWith({
    scope: 'scope',
    txId: 'swap-tx',
  });
  expect(mockFetchState).toHaveBeenCalledWith(
    expect.objectContaining({ txId: 'swap-tx', provider: 'provider' }),
  );
});

it('does not recreate history for a different account or a changed transaction', async () => {
  mockGetHistory.mockResolvedValue(undefined);
  mockRefresh
    .mockResolvedValueOnce(state)
    .mockResolvedValueOnce({ ...state, txId: 'another-tx' });
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRestoreHistory).not.toHaveBeenCalled();
  mockRefresh.mockResolvedValue({
    ...state,
    swapRecovery: {
      ...recovery,
      sender: { ...recovery.sender, accountId: 'other' },
    },
  });
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRestoreHistory).not.toHaveBeenCalled();
});

it('leaves a legacy submitted record unchanged when it has no recovery snapshot', async () => {
  mockGetHistory.mockResolvedValue(undefined);
  mockRefresh.mockResolvedValue({ status: 'submitted', txId: 'old-tx' });
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken,
    account,
  });
  expect(mockRestoreHistory).not.toHaveBeenCalled();
});

it.each([
  'matched',
  'other transaction',
  'other sender',
  'other receiver',
  'other token',
  'outdated block hash',
  'other chain',
  'other decimals',
  'scaled token',
  'same-token debit',
  'multiple credits',
  'removed log',
  'NFT',
  'reverted transaction',
])(
  'checks the raw ERC-20 evidence before settling reopened funding (%s)',
  async (scenario) => {
    const txId = `0x${'1'.repeat(64)}`;
    const otherTx = `0x${'3'.repeat(64)}`;
    const blockHash = `0x${'2'.repeat(64)}`;
    const recipient = { ...account, address: `0x${'a'.repeat(40)}` };
    const otherAddress = `0x${'c'.repeat(40)}`;
    const output = {
      ...toToken,
      contractAddress: `0x${'b'.repeat(40)}`,
      decimals: 18,
      balanceMultiplier: scenario === 'scaled token' ? '2' : undefined,
    };
    const snapshot = {
      ...recovery,
      sender: { ...recovery.sender, ...recipient },
      receiver: {
        ...recovery.receiver,
        ...recipient,
        token: output,
        amount: '200',
      },
    };
    mockRefresh.mockResolvedValue({ ...state, txId, swapRecovery: snapshot });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(snapshot, txId),
    );
    mockFetchState.mockResolvedValue({
      state: ESwapTxHistoryStatus.SUCCESS,
      dealReceiveAmount: '300',
    });
    mockHistoryDetails.mockResolvedValue({
      data: { receives: [{ amount: '400' }] },
    });
    const indexed = (address: string) =>
      `0x${address.slice(2).padStart(64, '0')}`;
    const topic =
      '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    const credit = {
      address:
        scenario === 'other token' ? otherAddress : output.contractAddress,
      blockHash,
      transactionHash: txId,
      removed: scenario === 'removed log',
      topics: [
        topic,
        indexed(otherAddress),
        indexed(
          scenario === 'other receiver' ? otherAddress : recipient.address,
        ),
      ],
      data: `0x${123_456_789_012_345_678_901n.toString(16).padStart(64, '0')}`,
    };
    const logs = [credit];
    if (scenario === 'multiple credits') logs.push(credit);
    if (scenario === 'same-token debit')
      logs.push({
        ...credit,
        topics: [
          `0x${topic.slice(2).toUpperCase()}`,
          indexed(recipient.address),
          indexed(otherAddress),
        ],
      });
    if (scenario === 'NFT') credit.topics.push(`0x${'0'.repeat(64)}`);
    const scale = scenario === 'other decimals' ? 6 : output.decimals;
    const response = new Map<string, unknown>([
      ['eth_chainId', scenario === 'other chain' ? '0x38' : '0x1'],
      [
        'eth_getBlockByNumber',
        {
          number: '0x5',
          hash: scenario === 'outdated block hash' ? otherTx : blockHash,
        },
      ],
      ['eth_call', `0x${scale.toString(16).padStart(64, '0')}`],
      [
        'eth_getTransactionReceipt',
        {
          transactionHash: scenario === 'other transaction' ? otherTx : txId,
          blockHash,
          blockNumber: '0x5',
          status: scenario === 'reverted transaction' ? '0x0' : '0x1',
          from: scenario === 'other sender' ? otherAddress : recipient.address,
          logs,
        },
      ],
    ]);
    mockRpc.mockImplementation(async ({ request }) => [
      response.get(request.method),
    ]);
    const onUnquantified = jest.fn<void, [() => Promise<void>]>();
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: output,
      account: recipient,
      onUnquantified,
    });
    expect(mockHistoryDetails).not.toHaveBeenCalled();
    expect(mockRelease).not.toHaveBeenCalled();
    if (scenario === 'matched') {
      expect(mockSettle).toHaveBeenCalledWith(
        'scope',
        txId,
        '123.456789012345678901',
      );
      expect(onUnquantified).not.toHaveBeenCalled();
    } else {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(onUnquantified).toHaveBeenCalledTimes(1);
      await onUnquantified.mock.calls[0]?.[0]();
      expect(mockRelease).toHaveBeenCalledWith('scope', txId, 'submitted');
    }
  },
);

// PR-30, G3.7: History's speed-ups and cancels of the swap share its nonce;
// the one the chain ran decides the record
describe('a swap History sped up or cancelled', () => {
  const SPED = `0x${'4'.repeat(64)}`;
  const CANCEL = `0x${'5'.repeat(64)}`;
  const TRANSFER =
    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const replaced: IEarnFundingState = {
    status: 'submitted',
    txId: TX_ID,
    intentAmount: '1',
    swapRecovery: evmRecovery,
    replacements: [{ txId: SPED }, { txId: CANCEL, cancel: true }],
    nonce: 7,
  };

  // The node's view: one receipt at most, the sender's transaction count,
  // and the head each read came from
  function mockChain({
    landed,
    count = '0x7',
    heads = [],
  }: {
    landed?: { txId: string; status: '0x0' | '0x1'; credit?: boolean };
    count?: string;
    heads?: string[];
  }) {
    let headReads = 0;
    mockRpc.mockImplementation(async ({ request }) => {
      const { params } = request;
      switch (request.method) {
        case 'eth_chainId':
          return ['0x1'];
        case 'eth_getTransactionCount':
          return [count];
        case 'eth_getBlockByNumber': {
          let number = params?.[0];
          if (number === 'finalized') {
            headReads += 1;
            number = heads[headReads - 1] ?? '0x9';
          }
          return [{ number, hash: BLOCK_HASH }];
        }
        case 'eth_call':
          return [`0x${evmOutput.decimals.toString(16).padStart(64, '0')}`];
        case 'eth_getTransactionReceipt':
          return [
            landed && params?.[0] === landed.txId
              ? {
                  transactionHash: landed.txId,
                  blockHash: BLOCK_HASH,
                  blockNumber: '0x5',
                  status: landed.status,
                  from: evmWallet.address,
                  logs: landed.credit
                    ? [
                        {
                          address: evmOutput.contractAddress,
                          transactionHash: landed.txId,
                          blockHash: BLOCK_HASH,
                          topics: [
                            TRANSFER,
                            `0x${'0'.repeat(24)}${'c'.repeat(40)}`,
                            `0x${evmWallet.address.slice(2).padStart(64, '0')}`,
                          ],
                          data: `0x${(3_250_000).toString(16).padStart(64, '0')}`,
                        },
                      ]
                    : [],
                }
              : null,
          ];
        default:
          return [undefined];
      }
    });
  }

  const reconcile = (record: IEarnFundingState = replaced) => {
    mockRefresh.mockResolvedValue(record);
    mockGetFunding.mockReturnValue(record);
    mockSyncReplacements.mockResolvedValue({ funding: record, whole: true });
    const onUnquantified = jest.fn<void, [() => Promise<void>, unknown]>();
    return {
      onUnquantified,
      done: reconcileEarnSwapFunding({
        scope: 'scope',
        fromToken,
        toToken: evmOutput,
        account: evmWallet,
        onUnquantified,
      }),
    };
  };

  it('settles with the hash of the speed-up that ran', async () => {
    mockChain({ landed: { txId: SPED, status: '0x1', credit: true } });
    await reconcile().done;
    expect(mockSettle).toHaveBeenCalledWith('scope', SPED, '3.25');
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockRestoreHistory).not.toHaveBeenCalled();
  });

  it('settles the original that ran after a speed-up was sent', async () => {
    mockChain({ landed: { txId: TX_ID, status: '0x1', credit: true } });
    await reconcile({ ...replaced, replacements: [{ txId: SPED }] }).done;
    expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3.25');
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('hands the user a speed-up that ran without a proven credit', async () => {
    mockChain({ landed: { txId: SPED, status: '0x1' } });
    const { done, onUnquantified } = reconcile();
    await done;
    expect(mockSettle).not.toHaveBeenCalled();
    expect(onUnquantified).toHaveBeenCalledTimes(1);
    await onUnquantified.mock.calls[0]?.[0]();
    // The record lets go by its own hash
    expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID, 'submitted');
  });

  it.each([
    ['a cancel landed', { txId: CANCEL, status: '0x1' as const }],
    ['the speed-up reverted', { txId: SPED, status: '0x0' as const }],
  ])('releases the record when %s', async (_case, landed) => {
    mockChain({ landed });
    await reconcile().done;
    expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    expect(mockSettle).not.toHaveBeenCalled();
  });

  it('releases once the nonce moved on and no receipt exists', async () => {
    mockChain({ count: '0x8' });
    await reconcile().done;
    expect(mockSyncReplacements).toHaveBeenCalledWith('scope');
    expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
  });

  it.each([
    ['nothing landed and the nonce is open', {}],
    [
      'a cancel landed above the finalized block',
      {
        landed: { txId: CANCEL, status: '0x1' as const },
        heads: ['0x4', '0x4', '0x4'],
      },
    ],
    [
      // Four heads for the first reads and the nonce read; the second
      // reads come from a node behind it
      'the node without a receipt is behind the nonce read',
      { count: '0x8', heads: ['0x9', '0x9', '0x9', '0x9', '0x8'] },
    ],
  ])(
    'keeps the record submitted without a phantom history when %s',
    async (_case, chain) => {
      mockChain(chain);
      await reconcile().done;
      expect(mockRelease).not.toHaveBeenCalled();
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockGetHistory).not.toHaveBeenCalled();
      expect(mockRestoreHistory).not.toHaveBeenCalled();
    },
  );
});
