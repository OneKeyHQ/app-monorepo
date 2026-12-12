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

it.each([
  { networkId: 'sol--101', reported: '30', end: 'funded' },
  { networkId: 'evm--1', reported: '30', end: 'funded' },
  { networkId: 'sol--101', reported: undefined, end: 'let go' },
])(
  'carries on with what the swap service reports, held to the quote, where no receipt can prove an amount ($networkId, reported $reported)',
  async ({ networkId, reported, end }) => {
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
      dealReceiveAmount: reported,
    });
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken: payToken,
      toToken: receiveToken,
      account: wallet,
    });
    expect(mockRpc).not.toHaveBeenCalled();
    if (end === 'funded') {
      // Reported 30 against a quote of 2
      expect(mockSettle).toHaveBeenCalledWith('scope', txId, '2');
      expect(mockRelease).not.toHaveBeenCalled();
    } else {
      // Nothing to carry on with: the record lets go with no window, and the
      // tokens are in the wallet as any balance
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledWith('scope', txId, 'submitted');
    }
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

it('looks an unknown attempt up by its uuid, and restores no history while none is found', async () => {
  const unknown: IEarnFundingState = {
    status: 'unknown',
    intentAmount: '1',
    swapRecovery: recovery,
    swapTxUuid: 'swap-uuid',
  };
  mockRefresh.mockResolvedValue(unknown);
  await expect(
    reconcileEarnSwapFunding({ scope: 'scope', fromToken, toToken, account }),
  ).resolves.toEqual(unknown);
  expect(mockRecoverFunding).toHaveBeenCalledTimes(1);
  expect(mockRestoreHistory).not.toHaveBeenCalled();
  expect(mockRelease).not.toHaveBeenCalled();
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

const TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const OTHER_ADDRESS = `0x${'c'.repeat(40)}`;
const indexedAddress = (address: string) =>
  `0x${address.slice(2).padStart(64, '0')}`;
// A transfer of the output token to the wallet (or out of it), in base units
const transferLog = (
  units: number,
  { out = false, txId = TX_ID }: { out?: boolean; txId?: string } = {},
) => ({
  address: evmOutput.contractAddress,
  transactionHash: txId,
  blockHash: BLOCK_HASH,
  topics: [
    TRANSFER_TOPIC,
    indexedAddress(out ? evmWallet.address : OTHER_ADDRESS),
    indexedAddress(out ? OTHER_ADDRESS : evmWallet.address),
  ],
  data: `0x${units.toString(16).padStart(64, '0')}`,
});

// What the node answers about the funding transaction: no receipt yet unless
// a status is given
function mockSourceReceipt({
  status,
  from = evmWallet.address,
  logs = [],
}: {
  status?: '0x0' | '0x1';
  from?: string;
  logs?: unknown[];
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
    // A network with no finalized tag: nothing read here may wait for one
    request.params?.[0] === 'finalized' ? null : response.get(request.method),
  ]);
}

const askedFinalized = () =>
  mockRpc.mock.calls.some(([{ request }]) =>
    request.params?.includes('finalized'),
  );

// A swap that ends with no amount to carry on with lets go of its submitted
// record at once and shows no window: its tokens are in the wallet
function expectLetGo() {
  expect(mockSettle).not.toHaveBeenCalled();
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID, 'submitted');
}

it.each([
  { receipt: 'reverted', status: '0x0' as const, end: 'released' },
  { receipt: 'executed', status: '0x1' as const, end: 'let go' },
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
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
    expect(mockRestoreHistory).toHaveBeenCalledWith({
      scope: 'scope',
      txId: TX_ID,
    });
    expect(mockRpc).toHaveBeenCalled();
    expect(askedFinalized()).toBe(false);
    expect(mockFetchState).not.toHaveBeenCalled();
    if (end === 'released') {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
      expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    } else if (end === 'let go') {
      expectLetGo();
    } else {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).not.toHaveBeenCalled();
    }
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
    receipt: 'executed with a proven credit',
    status: '0x1' as const,
    end: 'funded',
  },
  {
    receipt: 'executed without a credit',
    status: '0x1' as const,
    end: 'let go',
  },
  { receipt: 'missing', status: undefined, end: 'kept' },
])(
  'acts on a remotely failed swap only by its own receipt ($receipt)',
  async ({ receipt, status, end }) => {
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
      from: receipt.includes('another') ? OTHER_ADDRESS : evmWallet.address,
      logs: end === 'funded' ? [transferLog(3_250_000)] : [],
    });
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
    // A revert settles from the receipt alone, on a network with no
    // finalized tag too (PR-30)
    expect(askedFinalized()).toBe(false);
    if (end === 'funded') {
      expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3.25');
      expect(mockRelease).not.toHaveBeenCalled();
    } else if (end === 'released') {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
      expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    } else if (end === 'let go') {
      expectLetGo();
    } else {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).not.toHaveBeenCalled();
    }
  },
);

// What a swap brought continues the deposit by itself only up to the quote
// the record kept; with no quote there is no amount, and the record lets go
// (#328, #336)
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
  async ({ txState, quoted }) => {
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
    mockSourceReceipt({ status: '0x1', logs: [transferLog(3_250_000)] });
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
    expect(mockHistoryDetails).not.toHaveBeenCalled();
    if (quoted) {
      expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3');
      expect(mockRelease).not.toHaveBeenCalled();
    } else {
      expectLetGo();
    }
  },
);

// The swap service's figure stands only where the chain can't tell: a
// delivered swap whose receipt shows a revert lets the funding go, and one
// whose receipt shows it paid the wallet nothing funds nothing
it.each([
  { receipt: 'a revert', status: '0x0' as const, end: 'released' },
  { receipt: 'no credit', status: '0x1' as const, end: 'let go' },
])(
  'never funds a delivered swap with the reported amount once its receipt shows $receipt',
  async ({ status, end }) => {
    mockRefresh.mockResolvedValue({
      ...state,
      txId: TX_ID,
      swapRecovery: evmRecovery,
    });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(evmRecovery, TX_ID),
    );
    mockFetchState.mockResolvedValue({
      state: ESwapTxHistoryStatus.SUCCESS,
      dealReceiveAmount: '30',
    });
    mockSourceReceipt({ status });
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
    expect(mockSettle).not.toHaveBeenCalled();
    if (end === 'released') {
      expect(mockRelease).toHaveBeenCalledTimes(1);
      expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    } else {
      expectLetGo();
    }
  },
);

// A route split across pools pays the output in several transfers: what the
// swap brought is their sum, less anything the same transaction took back
it.each([
  { settlement: 'settled', txState: ESwapTxHistoryStatus.SUCCESS },
  { settlement: 'reported failed', txState: ESwapTxHistoryStatus.FAILED },
])(
  'funds a $settlement swap paid in several transfers with their sum',
  async ({ txState }) => {
    mockRefresh.mockResolvedValue({
      ...state,
      txId: TX_ID,
      swapRecovery: evmRecovery,
    });
    mockGetHistory.mockResolvedValue(
      buildRecoveredEarnSwapHistory(evmRecovery, TX_ID),
    );
    mockFetchState.mockResolvedValue({ state: txState });
    mockSourceReceipt({
      status: '0x1',
      logs: [
        transferLog(1_500_000),
        transferLog(1_250_000),
        transferLog(750_000),
        transferLog(250_000, { out: true }),
      ],
    });
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
    expect(mockSettle).toHaveBeenCalledTimes(1);
    expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3.25');
    expect(mockRelease).not.toHaveBeenCalled();
  },
);

it('lets go of a refunded bridge whose source ran, without funding it', async () => {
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
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken,
    toToken: bridgedOutput,
    account: evmWallet,
    toAccount: destination,
  });
  expect(mockRpc).not.toHaveBeenCalledWith(
    expect.objectContaining({
      request: expect.objectContaining({ method: 'eth_call' }),
    }),
  );
  expectLetGo();
});

it('lets go of a remotely failed swap whose receipt cannot be read here', async () => {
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
  await reconcileEarnSwapFunding({
    scope: 'scope',
    fromToken: payToken,
    toToken: receiveToken,
    account: solWallet,
  });
  expect(mockFetchState).toHaveBeenCalled();
  expect(mockRpc).not.toHaveBeenCalled();
  expectLetGo();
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
  'removed log',
  'NFT',
  'reverted transaction',
])(
  'takes a credit only from sound ERC-20 evidence, and what the swap service reports only where the receipt cannot tell, held to the quote (%s)',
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
    await reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: output,
      account: recipient,
    });
    expect(mockHistoryDetails).not.toHaveBeenCalled();
    // A receipt that shows a revert, or a run that paid the wallet none of
    // the token, leaves nothing to carry on with
    const proven: Record<string, 'let go' | 'released'> = {
      'other receiver': 'let go',
      'other token': 'let go',
      'same-token debit': 'let go',
      'reverted transaction': 'released',
    };
    const end = proven[scenario];
    if (end) {
      expect(mockSettle).not.toHaveBeenCalled();
      expect(mockRelease).toHaveBeenCalledTimes(1);
      if (end === 'released')
        expect(mockRelease).toHaveBeenCalledWith('scope', txId);
      else expect(mockRelease).toHaveBeenCalledWith('scope', txId, 'submitted');
      return;
    }
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockSettle).toHaveBeenCalledTimes(1);
    expect(mockSettle).toHaveBeenCalledWith(
      'scope',
      txId,
      // The service reports 300 against a quote of 200
      scenario === 'matched' ? '123.456789012345678901' : '200',
    );
  },
);

// PR-30: History's speed-ups and cancels of the swap share its nonce; the
// one the chain ran decides the record
describe('a swap History sped up or cancelled', () => {
  const SPED = `0x${'4'.repeat(64)}`;
  const CANCEL = `0x${'5'.repeat(64)}`;
  const replaced: IEarnFundingState = {
    status: 'submitted',
    txId: TX_ID,
    intentAmount: '1',
    swapRecovery: evmRecovery,
    replacements: [{ txId: SPED }, { txId: CANCEL, cancel: true }],
    nonce: 7,
  };

  // The node's view: one receipt at most, and the sender's transaction count
  function mockChain({
    landed,
    count = '0x7',
  }: {
    landed?: { txId: string; status: '0x0' | '0x1'; credit?: boolean };
    count?: string;
  }) {
    mockRpc.mockImplementation(async ({ request }) => {
      const { params } = request;
      switch (request.method) {
        case 'eth_chainId':
          return ['0x1'];
        case 'eth_getTransactionCount':
          return [count];
        case 'eth_getBlockByNumber':
          // A network with no finalized tag
          return [
            params?.[0] === 'finalized'
              ? null
              : { number: params?.[0], hash: BLOCK_HASH },
          ];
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
                    ? [transferLog(3_250_000, { txId: landed.txId })]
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
    return reconcileEarnSwapFunding({
      scope: 'scope',
      fromToken,
      toToken: evmOutput,
      account: evmWallet,
    });
  };

  it('settles with the hash of the speed-up that ran', async () => {
    mockChain({ landed: { txId: SPED, status: '0x1', credit: true } });
    await reconcile();
    expect(mockSettle).toHaveBeenCalledWith('scope', SPED, '3.25');
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockRestoreHistory).not.toHaveBeenCalled();
  });

  it('settles the original that ran after a speed-up was sent', async () => {
    mockChain({ landed: { txId: TX_ID, status: '0x1', credit: true } });
    await reconcile({ ...replaced, replacements: [{ txId: SPED }] });
    expect(mockSettle).toHaveBeenCalledWith('scope', TX_ID, '3.25');
    expect(mockRelease).not.toHaveBeenCalled();
  });

  it('lets go of a speed-up that ran without a proven credit', async () => {
    mockChain({ landed: { txId: SPED, status: '0x1' } });
    await reconcile();
    // The record lets go by its own hash
    expectLetGo();
  });

  it.each([
    ['a cancel landed', { txId: CANCEL, status: '0x1' as const }],
    ['the speed-up reverted', { txId: SPED, status: '0x0' as const }],
  ])('releases the record when %s', async (_case, landed) => {
    mockChain({ landed });
    await reconcile();
    expect(askedFinalized()).toBe(false);
    expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
    expect(mockSettle).not.toHaveBeenCalled();
  });

  it('releases once the nonce moved on and no receipt exists', async () => {
    mockChain({ count: '0x8' });
    await reconcile();
    expect(mockSyncReplacements).toHaveBeenCalledWith('scope');
    expect(mockRelease).toHaveBeenCalledWith('scope', TX_ID);
  });

  it('keeps the record submitted without a phantom history while nothing landed and the nonce is open', async () => {
    mockChain({});
    await reconcile();
    expect(mockRelease).not.toHaveBeenCalled();
    expect(mockSettle).not.toHaveBeenCalled();
    expect(mockGetHistory).not.toHaveBeenCalled();
    expect(mockRestoreHistory).not.toHaveBeenCalled();
  });
});
