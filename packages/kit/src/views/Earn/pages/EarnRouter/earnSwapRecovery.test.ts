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
  [{ request: { method: string } }]
>();
const mockSettle = jest.fn<Promise<void>, [string, string, string]>();
const mockRecoverFunding = jest.fn<Promise<void>, [string]>();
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

it('releases a proven failed source transaction only after persisting failed history', async () => {
  const failed: IEarnFundingState = {
    ...state,
    status: 'submitted',
    txId: 'swap-tx',
    sourceTxFailed: true,
  };
  const existing = buildRecoveredEarnSwapHistory(recovery, 'swap-tx');
  mockRefresh.mockResolvedValue(failed);
  mockGetFunding.mockReturnValue(failed);
  mockGetHistory.mockResolvedValueOnce(existing).mockResolvedValueOnce({
    ...existing,
    status: ESwapTxHistoryStatus.FAILED,
    sourceTxFailed: true,
  });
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
  expect(mockRelease).toHaveBeenCalledWith('scope', 'swap-tx');
  expect(mockFetchState).not.toHaveBeenCalled();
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
      receiver: { ...recovery.receiver, ...recipient, token: output },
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
