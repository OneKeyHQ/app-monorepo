import { act, renderHook, waitFor } from '@testing-library/react-native';

import { Toast } from '@onekeyhq/components';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { resolveEarnFundingTxOutcome } from '@onekeyhq/kit/src/views/Earn/tasks/earnFundingTxOutcome';
import { OneKeyError, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type {
  IEarnFundingReceipt,
  IEarnFundingState,
} from '@onekeyhq/shared/types/earn/funding';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  completeEarnFunding,
  getEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
  useEarnFunding,
} from '../EarnRouter/earnFundingRegistry';

import { holdLoanSend, isLoanSendLive } from './loanLiveSends';
import { loanOperationKey } from './loanRouter.utils';
import { canSupplyForLoan, readLoanRoutePosition } from './useLoanRouterFacts';
import { useLoanRouterRun } from './useLoanRouterRun';

import type { ILoanRoute } from './loanRouter.utils';

const mockAccountCurrent = jest.fn(
  async ({ accountAddress }: { accountAddress: string }) =>
    accountAddress === '0xowner',
);
const mockRiskGate = jest.fn<Promise<boolean>, [unknown]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({ Toast: { error: jest.fn() } }));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccount: jest.fn() },
    serviceStaking: {
      abandonEarnFunding: jest.fn(),
      borrowBuildApproveDelegationTransaction: jest.fn(),
      borrowBuildBorrowTransaction: jest.fn(),
      borrowBuildSupplyTransaction: jest.fn(),
      fetchTokenAllowance: jest.fn(),
      getBorrowManagePage: jest.fn(),
      getEarnFundingAbandonCandidate: jest.fn(),
      syncEarnFundingReplacements: jest.fn(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const result = {
    accountId: 'account',
    networkId: 'evm--1',
    address: '0xowner',
  };
  return { usePromiseResult: () => ({ result }) };
});
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/tasks/earnFundingTxOutcome', () => ({
  resolveEarnFundingTxOutcome: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/tasks/lateEarnOrderRecorder', () => ({
  createLateEarnOrderRecorder: () => jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/tasks/taskAccount', () => ({
  ...jest.requireActual<typeof import('../../tasks/taskAccount')>(
    '../../tasks/taskAccount',
  ),
  getTaskAccountAddress: async () => '0xowner',
  isTaskAccountCurrent: (identity: { accountAddress: string }) =>
    mockAccountCurrent(identity),
}));
jest.mock('../../../Staking/components/EarnRiskWarningDialog', () => ({
  useEarnRiskWarningGate: () => (params: unknown) => mockRiskGate(params),
}));
jest.mock('../../../Borrow/components/borrowReserve.utils', () => ({
  resolveBorrowTokenApproveSpenderAddress: ({
    providerName,
  }: {
    providerName: string;
  }) =>
    ['kamino', 'unknown'].includes(providerName.toLowerCase())
      ? ''
      : '0xspender',
}));
jest.mock('../../../Borrow/hooks/useUniversalBorrowWithdrawRepayHooks', () => ({
  attachBorrowOrderId: ({ stakingInfo }: { stakingInfo: object }) =>
    stakingInfo,
  handleBorrowSuccess: async () => {},
  parseBorrowEncodedTx: () => ({}),
}));
jest.mock('./useLoanRouterFacts', () => ({
  canSupplyForLoan: jest.fn(),
  readLoanRoutePosition: jest.fn(),
}));
jest.mock('../EarnRouter/earnFundingRegistry', () => ({
  // Dismiss lets go through the registry, which asks the store
  abandonEarnFunding: (scope: string, attemptId: string) =>
    jest
      .requireMock<
        typeof import('@onekeyhq/kit/src/background/instance/backgroundApiProxy')
      >('@onekeyhq/kit/src/background/instance/backgroundApiProxy')
      .default.serviceStaking.abandonEarnFunding(scope, attemptId),
  completeEarnFunding: jest.fn(),
  recoverEarnFundingDestination: jest.fn(),
  getEarnFunding: jest.fn(),
  refreshEarnFunding: jest.fn(),
  releaseEarnFunding: jest.fn(),
  reserveEarnFunding: jest.fn(),
  settleEarnFunding: jest.fn(),
  useEarnFunding: jest.fn(),
}));

const networkId = 'evm--1';
const route: ILoanRoute = {
  key: 'market',
  market: {
    provider: 'Aave',
    networkId,
    name: 'Aave',
    logoURI: '',
    marketAddress: '0xmarket',
    network: {
      networkId,
      network: 'Ethereum',
      name: 'Ethereum',
      symbol: 'ETH',
      decimals: 18,
      logoURI: '',
      indexerSupported: true,
      fallbackSupported: true,
      nativeTokenAddress: '',
      coingeckoPlatform: 'ethereum',
      nativeTokenCoingeckoId: 'ethereum',
    },
  },
  marketLabel: 'Aave',
  collateral: {
    symbol: 'USDT',
    name: 'Tether',
    logoURI: '',
    address: '0xusdt',
    decimals: 6,
    networkId,
    reserveAddress: '0xusdt',
    supplyApy: 1,
    liquidationLtv: 0.8,
  },
  borrow: {
    symbol: 'USDC',
    name: 'USD Coin',
    logoURI: '',
    address: '0xusdc',
    decimals: 6,
    networkId,
    reserveAddress: '0xusdc',
    borrowApy: 2,
    borrowFactor: 1,
  },
};
const plan = { route, networkAccountId: 'account', accountAddress: '0xowner' };
const ownerAccount = {
  id: 'account',
  name: 'Test account',
  type: undefined,
  path: '',
  coinType: '60',
  impl: 'evm',
  pub: '',
  address: '0xowner',
  addressDetail: {
    isValid: true,
    networkId,
    address: '0xowner',
    normalizedAddress: '0xowner',
    baseAddress: '0xowner',
    displayAddress: '0xowner',
    allowEmptyAddress: false,
  },
};
const borrowKey = loanOperationKey(plan, 'borrow');
const supplyKey = loanOperationKey(plan, 'supply');
const confirm = jest.fn<
  Promise<void>,
  Parameters<ReturnType<typeof useSignatureConfirm>['navigationToTxConfirm']>
>();
const store = new Map<string, IEarnFundingState>();

function setSubmitted(
  key: string,
  txId: string,
  intentAmount?: string,
  source?: IEarnFundingReceipt,
) {
  store.set(key, { status: 'submitted', txId, intentAmount, source });
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(canSupplyForLoan).mockResolvedValue(true);
  mockRiskGate.mockResolvedValue(true);
  mockAccountCurrent.mockImplementation(
    async ({ accountAddress }) => accountAddress === '0xowner',
  );
  store.clear();
  jest.mocked(getEarnFunding).mockImplementation((key) => store.get(key));
  jest
    .mocked(useEarnFunding)
    .mockImplementation((key) => (key ? store.get(key) : undefined));
  jest
    .mocked(refreshEarnFunding)
    .mockImplementation(async (key) => store.get(key));
  jest
    .mocked(releaseEarnFunding)
    .mockImplementation(
      async (key, txId, status = txId ? 'submitted' : 'funded') => {
        const record = store.get(key);
        if (
          record &&
          record.status === status &&
          'txId' in record &&
          record.txId === txId
        )
          store.delete(key);
      },
    );
  jest
    .mocked(settleEarnFunding)
    .mockImplementation(async (key, txId, amount) => {
      store.set(key, {
        status: 'funded',
        txId,
        receivedAmount: amount,
        source: store.get(key)?.source,
      });
    });
  jest
    .mocked(completeEarnFunding)
    .mockImplementation(async (key, txId, options) => {
      const record = store.get(key);
      if (record?.status !== 'funded' || record.txId !== txId || !record.source)
        return false;
      const source = store.get(record.source.scope);
      if (source?.status !== 'funded' || source.txId !== record.source.txId)
        return false;
      store.delete(record.source.scope);
      if (options?.keepDestination)
        store.set(key, { ...record, source: undefined });
      else store.delete(key);
      return true;
    });
  jest
    .mocked(reserveEarnFunding)
    .mockImplementation((key, { amount, source, positionBefore } = {}) => ({
      markUnknown: async (_swap, _uuid, destinationRecovery) => {
        if (store.get(key)?.status === 'unknown') return;
        store.set(key, {
          status: 'unknown',
          intentAmount: amount,
          source,
          positionBefore,
          destinationRecovery,
        });
      },
      markSubmitted: async (txId) => setSubmitted(key, txId, amount, source),
      markFunded: async (receivedAmount) => {
        const record = store.get(key);
        if (record?.status === 'submitted') {
          await settleEarnFunding(key, record.txId, receivedAmount);
        }
      },
      release: async () => {
        store.delete(key);
      },
    }));
  jest.mocked(useSignatureConfirm).mockReturnValue({
    navigationToMessageConfirm: jest.fn(),
    navigationToMessageConfirmAsync: jest.fn(),
    navigationToTxConfirm: confirm,
    normalizeTxConfirm: jest.fn(),
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Success);
});

it.each([
  ['.5', '0.5'],
  ['1.', '1'],
])(
  'reserves a canonical on-chain amount for input %s',
  async (entered, expected) => {
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
      .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
    jest
      .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
      .mockResolvedValue(ownerAccount);
    confirm.mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.start({
        ...plan,
        collateralAmount: entered,
        borrowAmount: '',
      });
    });
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(reserveEarnFunding).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ amount: expected }),
    );
    act(() => confirm.mock.calls[0][0].onCancel?.());
    await act(async () => running);
  },
);

it('rejects a plan whose displayed position belongs to a different address', async () => {
  const fetchAllowance = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'fetchTokenAllowance',
  );
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      accountAddress: '0xprevious-owner',
      collateralAmount: '10',
      borrowAmount: '4',
    }),
  );
  expect(refreshEarnFunding).not.toHaveBeenCalled();
  expect(fetchAllowance).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

it('blocks a stale approval after its reservation is claimed and releases it safely', async () => {
  let sendCurrent = true;
  const pendingClaim = Promise.withResolvers<void>();
  const claimed = jest.fn(() => pendingClaim.promise);
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown: claimed,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => sendCurrent,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  await pending.onBeforePreActions?.();
  const beforeSend = pending.onBeforeSend?.({
    unsignedTxs: [
      {
        uuid: 'approval-uuid',
        accountId: 'account',
        networkId,
      } as IUnsignedTxPro,
    ],
  });
  await waitFor(() => expect(claimed).toHaveBeenCalledTimes(1));
  sendCurrent = false;
  pendingClaim.resolve();
  await expect(beforeSend).rejects.toThrow();
  await act(async () => {
    pending.onSafePreSendFail?.(new Error('stale plan'));
    await running;
  });
  expect(release).toHaveBeenCalledTimes(1);
});

it('releases a loan reservation if the initial pre-action guard rejects', async () => {
  let sendCurrent = true;
  const markUnknown = jest.fn(async () => {});
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => sendCurrent,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  sendCurrent = false;
  await expect(pending.onBeforePreActions?.()).rejects.toThrow();
  await act(async () => {
    pending.onConfirmationFail?.(new Error('stale plan'));
    await running;
  });
  expect(release).toHaveBeenCalledTimes(1);
  expect(markUnknown).not.toHaveBeenCalled();
});

it('does not allow pre-actions after cancellation during account verification', async () => {
  const markUnknown = jest.fn(async () => {});
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => true,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  const read = Promise.withResolvers<boolean>();
  mockAccountCurrent.mockReturnValueOnce(read.promise);
  const beforePreActions = pending.onBeforePreActions?.();
  pending.onCancel?.();
  read.resolve(true);
  await expect(beforePreActions).rejects.toThrow();
  await act(async () => {
    await running;
  });
  expect(markUnknown).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledTimes(1);
});

it('rejects overlapping loan pre-action guards and retains an uncertain claim', async () => {
  const markUnknown = jest.fn(async () => {});
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => true,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  const read = Promise.withResolvers<boolean>();
  mockAccountCurrent.mockReturnValueOnce(read.promise);
  const first = pending.onBeforePreActions?.();
  await expect(pending.onBeforePreActions?.()).rejects.toThrow();
  read.resolve(true);
  await expect(first).rejects.toThrow();
  await act(async () => {
    pending.onConfirmationFail?.(new Error('duplicate'));
    await running;
  });
  expect(markUnknown).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
});

it('does not start a second claim after failure during account verification', async () => {
  const markUnknown = jest.fn(async () => {});
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => true,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  const read = Promise.withResolvers<boolean>();
  mockAccountCurrent.mockReturnValueOnce(read.promise);
  const beforeSend = pending.onBeforeSend?.({
    unsignedTxs: [
      {
        uuid: 'approval-uuid',
        accountId: 'account',
        networkId,
      } as IUnsignedTxPro,
    ],
  });
  pending.onConfirmationFail?.(new Error('unknown'));
  expect(markUnknown).toHaveBeenCalledTimes(1);
  read.resolve(true);
  await expect(beforeSend).rejects.toThrow();
  await act(async () => {
    await running;
  });
  expect(markUnknown).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
});

it('retains the same recoverable claim if cancellation races an in-flight claim', async () => {
  const pendingClaim = Promise.withResolvers<void>();
  const markUnknown = jest.fn(() => pendingClaim.promise);
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => true,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  await pending.onBeforePreActions?.();
  const beforeSend = pending.onBeforeSend?.({
    preSendTx: { txid: 'pre-send-tx' },
    unsignedTxs: [
      {
        uuid: 'approval-uuid',
        accountId: 'account',
        networkId,
      } as IUnsignedTxPro,
    ],
  });
  await waitFor(() => expect(markUnknown).toHaveBeenCalledTimes(1));
  pending.onCancel?.();
  expect(markUnknown).toHaveBeenCalledTimes(1);
  pendingClaim.resolve();
  await expect(beforeSend).rejects.toThrow();
  await act(async () => {
    await running;
  });
  expect(release).not.toHaveBeenCalled();
  expect(markUnknown).toHaveBeenCalledWith(
    undefined,
    undefined,
    expect.objectContaining({ uuid: 'approval-uuid' }),
  );
});

it('waits for the claim then releases after a confirmed side-effect-free pre-action', async () => {
  const pendingClaim = Promise.withResolvers<void>();
  const markUnknown = jest.fn(() => pendingClaim.promise);
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => true,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  await pending.onBeforePreActions?.();
  const beforeSend = pending.onBeforeSend?.({
    unsignedTxs: [
      {
        uuid: 'approval-uuid',
        accountId: 'account',
        networkId,
      } as IUnsignedTxPro,
    ],
  });
  await waitFor(() => expect(markUnknown).toHaveBeenCalledTimes(1));
  pending.onCancel?.();
  expect(release).not.toHaveBeenCalled();
  pendingClaim.resolve();
  await expect(beforeSend).rejects.toThrow();
  await act(async () => {
    await running;
  });
  expect(markUnknown).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
});

it('records a late accepted loan transaction after the send fence changes', async () => {
  let sendCurrent = true;
  const markSubmitted = jest.fn(async () => {});
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown: jest.fn(async () => {}),
    release,
    markSubmitted,
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start(
      { ...plan, collateralAmount: '1', borrowAmount: '0' },
      () => sendCurrent,
    );
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  await pending.onBeforeSend?.({
    unsignedTxs: [
      {
        uuid: 'approval-uuid',
        accountId: 'account',
        networkId,
      } as IUnsignedTxPro,
    ],
  });
  sendCurrent = false;
  await pending.onLateBroadcastAccepted?.({
    uuid: 'approval-uuid',
    accountId: 'account',
    networkId,
    txid: 'approval-tx',
  });
  expect(markSubmitted).toHaveBeenCalledWith('approval-tx');
  await act(async () => {
    pending.onCancel?.();
    await running;
  });
  expect(release).not.toHaveBeenCalled();
});

it.each(['before-close', 'after-close', 'unknown'] as const)(
  'handles a supply closed during preparation with pre-action outcome %s',
  async (variant) => {
    const markUnknown = jest.fn(async () => {
      store.set(supplyKey, { status: 'unknown' });
    });
    const release = jest.fn(async () => {
      store.delete(supplyKey);
    });
    jest.mocked(reserveEarnFunding).mockReturnValue({
      markUnknown,
      release,
      markSubmitted: jest.fn(async () => {}),
      markFunded: jest.fn(async () => {}),
    });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
      .mockResolvedValue({ allowance: '100', allowanceParsed: '100' });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'supply-order' });
    jest.mocked(readLoanRoutePosition).mockResolvedValue({
      collateralSupplied: '0',
      weightedCollateral: 0,
      debt: 0,
      collateralValue: 0,
      debtValue: 0,
      collateralWeighted: 0,
      borrowableNow: 0,
      collateralAssets: [],
      debtAssets: [],
      positionNetValue: 0,
      positionAnnualNet: 0,
      canBorrowHere: true,
    });
    confirm.mockResolvedValue(undefined);
    const { result, rerender } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.start({
        ...plan,
        collateralAmount: '1',
        borrowAmount: '',
      });
    });
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const pending = confirm.mock.calls[0][0];
    expect(pending.stakingInfo).toBeDefined();
    await pending.onBeforePreActions?.();
    const attemptId = 'submit-attempt';
    pending.onPreActionsLifecycle?.({ attemptId, status: 'started' });
    if (variant === 'before-close') {
      pending.onPreActionsLifecycle?.({ attemptId, status: 'noSideEffect' });
    }
    await act(async () => {
      pending.onCancel?.();
      await running;
    });
    expect(markUnknown).toHaveBeenCalledTimes(
      variant === 'before-close' ? 0 : 1,
    );
    if (variant !== 'before-close') {
      // The stored claim holds the form, as unknown rather than running
      expect(result.current.isBlocked).toBe(true);
      expect(result.current.isRunning).toBe(false);
      pending.onPreActionsLifecycle?.({
        attemptId: 'another-attempt',
        status: 'noSideEffect',
      });
      expect(release).not.toHaveBeenCalled();
      pending.onPreActionsLifecycle?.({
        attemptId,
        status: variant === 'after-close' ? 'noSideEffect' : 'unknown',
      });
    }
    if (variant === 'after-close') {
      await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
      expect(release).toHaveBeenCalledWith({ retrySafeCancel: true });
    } else {
      expect(release).toHaveBeenCalledTimes(variant === 'before-close' ? 1 : 0);
    }
    rerender(undefined);
    expect(result.current.isRunning).toBe(false);
    expect(result.current.isBlocked).toBe(variant === 'unknown');
    await expect(pending.onBeforeSend?.({})).rejects.toThrow();
  },
);

it('does not restore an old address receipt under a new displayed owner', async () => {
  store.set(borrowKey, {
    status: 'funded',
    txId: 'old-owner-tx',
    receivedAmount: '4',
  });
  const onDone = jest.fn();
  renderHook(() =>
    useLoanRouterRun({
      ...plan,
      expectedAccountAddress: '0xnew-owner',
      onDone,
    }),
  );
  await act(async () => {});
  expect(onDone).not.toHaveBeenCalled();
  expect(store.get(borrowKey)).toEqual(
    expect.objectContaining({ txId: 'old-owner-tx' }),
  );
});

it('keeps funded receipts hidden while the current owner is unverified', async () => {
  store.set(borrowKey, {
    status: 'funded',
    txId: 'borrow-tx',
    receivedAmount: '4',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  const onDone = jest.fn();
  let verified = false;
  const view = renderHook(() =>
    useLoanRouterRun({
      ...plan,
      expectedAccountAddress: '0xowner',
      isOwnerVerified: () => verified,
      onDone,
    }),
  );
  await act(async () => {});
  expect(onDone).not.toHaveBeenCalled();
  expect(view.result.current.fundedSupplyAmount).toBeUndefined();
  expect(store.get(borrowKey)).toEqual(
    expect.objectContaining({ txId: 'borrow-tx' }),
  );
  verified = true;
  view.rerender({});
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

it('restores a confirmed borrowed amount after reopening and acknowledges the original receipt', async () => {
  setSubmitted(borrowKey, 'borrow-tx', '4', {
    scope: supplyKey,
    txId: 'supply-tx',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  const firstDone = jest.fn();
  const first = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: firstDone }),
  );
  await act(async () => first.result.current.reconcile());
  expect(waitForTxFinalStatus).toHaveBeenCalledWith(
    expect.objectContaining({
      txid: 'borrow-tx',
      accountId: 'account',
      networkId,
      expectedAccountAddress: '0xowner',
    }),
  );
  expect(firstDone).toHaveBeenCalledWith(
    expect.objectContaining({
      plan: expect.objectContaining({
        borrowAmount: '4',
        collateralAmount: '10',
      }),
      supplied: true,
    }),
  );
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
  first.unmount();

  const reopenedDone = jest.fn();
  const reopened = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: reopenedDone }),
  );
  await waitFor(() => expect(reopenedDone).toHaveBeenCalledTimes(1));
  expect(confirm).not.toHaveBeenCalled();
  await act(async () => {
    await reopened.result.current.acknowledgeDone();
  });
  expect(completeEarnFunding).toHaveBeenCalledWith(borrowKey, 'borrow-tx');
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(store.has(supplyKey)).toBe(false);
  expect(store.has(borrowKey)).toBe(false);
});

it('does not attribute or clear collateral from a different route when acknowledging the same borrow', async () => {
  const priorRouteSupply = 'other-route-supply';
  store.set(priorRouteSupply, {
    status: 'funded',
    txId: 'old-supply',
    receivedAmount: '20',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'current-supply',
    receivedAmount: '10',
  });
  store.set(borrowKey, {
    status: 'funded',
    txId: 'borrow-tx',
    receivedAmount: '4',
    source: { scope: priorRouteSupply, txId: 'old-supply' },
  });
  const onDone = jest.fn();
  const { result } = renderHook(() => useLoanRouterRun({ ...plan, onDone }));
  await waitFor(() =>
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        supplied: false,
        plan: expect.objectContaining({
          collateralAmount: '0',
          borrowAmount: '4',
        }),
      }),
    ),
  );
  await act(async () => {
    await result.current.acknowledgeDone();
  });
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({ txId: 'current-supply' }),
  );
  expect(store.has(priorRouteSupply)).toBe(false);
});

it('retains confirmed collateral after a borrow reverts', async () => {
  setSubmitted(borrowKey, 'reverted-tx', '4');
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
  const onDone = jest.fn();
  const { result } = renderHook(() => useLoanRouterRun({ ...plan, onDone }));
  await act(async () => result.current.reconcile());
  expect(result.current.fundedSupplyAmount).toBe('10');
  expect(releaseEarnFunding).toHaveBeenCalledTimes(1);
  expect(releaseEarnFunding).toHaveBeenCalledWith(borrowKey, 'reverted-tx');
  expect(onDone).not.toHaveBeenCalled();
});

it('confirms the USDT allowance reset before asking to authorize the new amount', async () => {
  const accountId = plan.networkAccountId;
  const address = plan.accountAddress;
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '1000000', allowanceParsed: '1' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue({
      id: accountId,
      name: 'Test account',
      type: undefined,
      path: '',
      coinType: '60',
      impl: 'evm',
      pub: '',
      address,
      addressDetail: {
        isValid: true,
        networkId,
        address,
        normalizedAddress: address,
        baseAddress: address,
        displayAddress: address,
        allowEmptyAddress: false,
      },
    });
  const amounts: string[] = [];
  confirm.mockImplementation(
    async ({ approvesInfo, onBeforeSend, onSuccess, onCancel }) => {
      expect(approvesInfo).toHaveLength(1);
      const [amount] = approvesInfo?.map((approval) => approval.amount) ?? [];
      amounts.push(String(amount));
      if (amount === '0') {
        await onBeforeSend?.({
          unsignedTxs: [
            {
              uuid: 'approval-uuid',
              accountId,
              networkId,
              approveInfo: approvesInfo?.[0],
            } as IUnsignedTxPro,
          ],
        });
        expect(store.get(loanOperationKey(plan, 'approval'))).toEqual(
          expect.objectContaining({
            status: 'unknown',
            destinationRecovery: {
              uuid: 'approval-uuid',
              accountId,
              networkId,
              accountAddress: address,
            },
          }),
        );
        onSuccess?.([
          {
            signedTx: { txid: 'reset-tx', rawTx: '', encodedTx: null },
            decodedTx: {
              txid: 'reset-tx',
              owner: address,
              signer: address,
              nonce: 1,
              actions: [],
              status: EDecodedTxStatus.Pending,
              networkId,
              accountId,
              extraInfo: null,
            },
          },
        ]);
      } else {
        expect(waitForTxFinalStatus).toHaveBeenCalledWith(
          expect.objectContaining({ txid: 'reset-tx' }),
        );
        onCancel?.();
      }
    },
  );
  const onDone = jest.fn();
  const { result } = renderHook(() => useLoanRouterRun({ ...plan, onDone }));
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '4',
    }),
  );
  expect(amounts).toEqual(['0', '10']);
  expect(result.current.phase).toBe('idle');
  expect(onDone).not.toHaveBeenCalled();
});

it('builds Kamino SPL supply without requesting an EVM allowance', async () => {
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  const fetchAllowance = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'fetchTokenAllowance',
  );
  const solRoute = {
    ...route,
    market: { ...route.market, provider: 'Kamino', networkId: 'sol--101' },
    collateral: {
      ...route.collateral,
      networkId: 'sol--101',
      address: 'spl-usdc',
    },
  };
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  buildSupply.mockResolvedValue({ tx: '{}', orderId: 'order' });
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, route: solRoute, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      route: solRoute,
      collateralAmount: '10',
      borrowAmount: '0',
    }),
  );
  expect(fetchAllowance).not.toHaveBeenCalled();
  expect(buildSupply).toHaveBeenCalledWith(
    expect.objectContaining({
      networkId: 'sol--101',
      provider: 'Kamino',
      amount: '10',
    }),
  );
  expect(confirm).toHaveBeenCalledTimes(1);
});

it('authorizes WETH, settles the native position, and then borrows', async () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const nativeRoute: ILoanRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const supplyToken = {
    ...nativeRoute.collateral,
    symbol: 'WETH',
    address: wethAddress,
    reserveAddress: wethAddress,
  };
  const nativePlan = { ...plan, route: nativeRoute };
  const nativeSupplyKey = loanOperationKey(nativePlan, 'supply');
  const fetchAllowance = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'fetchTokenAllowance',
  );
  fetchAllowance.mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  buildSupply.mockResolvedValue({ tx: '{}', orderId: 'order' });
  const buildBorrow = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildBorrowTransaction',
  );
  buildBorrow.mockResolvedValue({ tx: '{}', orderId: 'borrow-order' });
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValueOnce({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >)
    .mockResolvedValue({ collateralSupplied: '1' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  const confirmations: string[] = [];
  confirm.mockImplementation(
    async ({ approvesInfo, stakingInfo, onBeforeSend, onSuccess }) => {
      const isApproval = Boolean(approvesInfo?.length);
      const isBorrow = Boolean(stakingInfo?.receive);
      let txid = 'supply-tx';
      if (isApproval) txid = 'approval-tx';
      else if (isBorrow) txid = 'borrow-tx';
      confirmations.push(txid);
      if (isApproval) {
        expect(approvesInfo?.[0]).toEqual(
          expect.objectContaining({
            spender: '0xspender',
            amount: '1',
            tokenInfo: expect.objectContaining({
              address: wethAddress,
              isNative: false,
            }),
          }),
        );
      } else if (!isBorrow) {
        expect(stakingInfo?.send).toEqual(
          expect.objectContaining({
            amount: '1',
            token: expect.objectContaining({
              address: wethAddress,
              isNative: false,
            }),
          }),
        );
      }
      await onBeforeSend?.({
        unsignedTxs: [
          {
            uuid: `${txid}-uuid`,
            accountId: 'account',
            networkId,
          } as IUnsignedTxPro,
        ],
      });
      onSuccess?.([
        {
          signedTx: { txid, rawTx: '', encodedTx: null },
          decodedTx: {
            txid,
            owner: '0xowner',
            signer: '0xowner',
            nonce: 1,
            actions: [],
            status: EDecodedTxStatus.Pending,
            networkId,
            accountId: 'account',
            extraInfo: null,
          },
        },
      ]);
    },
  );
  const onDone = jest.fn();
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...nativePlan, onDone }),
  );
  await act(async () =>
    result.current.start({
      ...nativePlan,
      supplyToken,
      collateralAmount: '1',
      borrowAmount: '4',
    }),
  );
  expect(confirmations).toEqual(['approval-tx', 'supply-tx', 'borrow-tx']);
  expect(fetchAllowance).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenAddress: wethAddress,
      spenderAddress: '0xspender',
      accountId: 'account',
    }),
  );
  expect(buildSupply).toHaveBeenCalledWith(
    expect.objectContaining({
      reserveAddress: wethAddress,
      amount: '1',
      accountId: 'account',
    }),
  );
  expect(readLoanRoutePosition).toHaveBeenCalledWith(
    expect.objectContaining({ route: nativeRoute }),
  );
  expect(buildBorrow).toHaveBeenCalledWith(
    expect.objectContaining({
      reserveAddress: nativeRoute.borrow.reserveAddress,
      amount: '4',
    }),
  );
  expect(
    jest.mocked(readLoanRoutePosition).mock.invocationCallOrder[1],
  ).toBeLessThan(buildBorrow.mock.invocationCallOrder[0]);
  expect(store.get(nativeSupplyKey)).toEqual(
    expect.objectContaining({
      status: 'funded',
      receivedAmount: '1',
      txId: 'supply-tx',
    }),
  );
  expect(onDone).toHaveBeenCalledTimes(1);
});

it('rejects a mismatched wrapped token before requesting allowance or supply', async () => {
  const fetchAllowance = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'fetchTokenAllowance',
  );
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  const nativeRoute: ILoanRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const invalidToken = {
    ...nativeRoute.collateral,
    symbol: 'WETH',
    address: '0xother',
    reserveAddress: '0xother',
  };
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, route: nativeRoute, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      route: nativeRoute,
      supplyToken: invalidToken,
      collateralAmount: '1',
      borrowAmount: '0',
    }),
  );
  expect(fetchAllowance).not.toHaveBeenCalled();
  expect(buildSupply).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

it('reconciles a submitted wrapped supply using the canonical native position', async () => {
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  const nativeRoute: ILoanRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const nativePlan = { ...plan, route: nativeRoute };
  const nativeSupplyKey = loanOperationKey(nativePlan, 'supply');
  store.set(nativeSupplyKey, {
    status: 'submitted',
    txId: 'supply-tx',
    intentAmount: '1',
    positionBefore: '0',
  });
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '1' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...nativePlan, onDone: jest.fn() }),
  );
  await act(async () => result.current.reconcile());
  expect(readLoanRoutePosition).toHaveBeenCalledWith(
    expect.objectContaining({ route: nativeRoute }),
  );
  expect(settleEarnFunding).toHaveBeenCalledWith(
    nativeSupplyKey,
    'supply-tx',
    '1',
  );
  expect(buildSupply).not.toHaveBeenCalled();
});

it('allows a cancelled WETH approval to be retried without building supply', async () => {
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  const nativeRoute: ILoanRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const supplyToken = {
    ...nativeRoute.collateral,
    symbol: 'WETH',
    address: wethAddress,
    reserveAddress: wethAddress,
  };
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const nativePlan = { ...plan, route: nativeRoute };
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...nativePlan, onDone: jest.fn() }),
  );
  const start = () =>
    result.current.start({
      ...nativePlan,
      supplyToken,
      collateralAmount: '1',
      borrowAmount: '0',
    });
  await act(async () => start());
  await act(async () => start());
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(buildSupply).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
});

it('invalidates a pending WETH approval when the account changes', async () => {
  const buildSupply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  const nativeRoute: ILoanRoute = {
    ...route,
    collateral: {
      ...route.collateral,
      symbol: 'ETH',
      address: '',
      reserveAddress: '',
      decimals: 18,
    },
  };
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const supplyToken = {
    ...nativeRoute.collateral,
    symbol: 'WETH',
    address: wethAddress,
    reserveAddress: wethAddress,
  };
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockResolvedValue(undefined);
  const { result, rerender } = renderHook(
    ({ accountId }: { accountId: string }) =>
      useLoanRouterRun({
        route: nativeRoute,
        networkAccountId: accountId,
        onDone: jest.fn(),
      }),
    { initialProps: { accountId: 'account' } },
  );
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start({
      ...plan,
      route: nativeRoute,
      supplyToken,
      collateralAmount: '1',
      borrowAmount: '0',
    });
  });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  const pending = confirm.mock.calls[0][0];
  rerender({ accountId: 'another-account' });
  expect(pending.isNavigationCurrent?.()).toBe(false);
  await expect(
    pending.onBeforeSend?.({
      unsignedTxs: [
        {
          uuid: 'approval-uuid',
          accountId: 'account',
          networkId,
        } as IUnsignedTxPro,
      ],
    }),
  ).rejects.toThrow();
  await act(async () => {
    pending.onCancel?.();
    await running;
  });
  expect(buildSupply).not.toHaveBeenCalled();
});

it('persists the actual supply transaction identity before spending swap funding', async () => {
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'order' });
  confirm.mockImplementation(
    async ({ onBeforeSend, onCancel, preserveBatchTxIds }) => {
      expect(preserveBatchTxIds).toBe(true);
      await onBeforeSend?.({
        unsignedTxs: [
          {
            uuid: 'supply-uuid',
            accountId: 'account',
            networkId,
          } as IUnsignedTxPro,
        ],
      });
      await expect(
        onBeforeSend?.({
          unsignedTxs: [
            {
              uuid: 'supply-uuid',
              accountId: 'account',
              networkId,
            } as IUnsignedTxPro,
          ],
        }),
      ).rejects.toThrow();
      onCancel?.();
    },
  );
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '0',
      fundingSource: { scope: 'swap-source', txId: 'swap-tx' },
    }),
  );
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({
      status: 'unknown',
      source: { scope: 'swap-source', txId: 'swap-tx' },
      // #99: the supply's earn order travels with its claim
      destinationRecovery: {
        uuid: 'supply-uuid',
        accountId: 'account',
        networkId,
        accountAddress: '0xowner',
        order: {
          orderId: 'order',
          label: EEarnLabels.Supply,
          protocol: 'Aave',
          tags: [EEarnLabels.Borrow, 'borrow:aave:supply'],
        },
      },
    }),
  );
});

it('persists the actual direct supply identity even without an upstream receipt', async () => {
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'order' });
  confirm.mockImplementation(
    async ({ onBeforeSend, onCancel, preserveBatchTxIds }) => {
      expect(preserveBatchTxIds).toBe(true);
      await onBeforeSend?.({
        unsignedTxs: [
          {
            uuid: 'direct-uuid',
            accountId: 'account',
            networkId,
          } as IUnsignedTxPro,
        ],
      });
      onCancel?.();
    },
  );
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '0',
    }),
  );
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({
      status: 'unknown',
      source: undefined,
      destinationRecovery: {
        uuid: 'direct-uuid',
        accountId: 'account',
        networkId,
        accountAddress: '0xowner',
        order: {
          orderId: 'order',
          label: EEarnLabels.Supply,
          protocol: 'Aave',
          tags: [EEarnLabels.Borrow, 'borrow:aave:supply'],
        },
      },
    }),
  );
});

it.each(['account', 'network'] as const)(
  'blocks a direct batch with a mismatched later %s',
  async (mismatch) => {
    jest
      .mocked(readLoanRoutePosition)
      .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
        ReturnType<typeof readLoanRoutePosition>
      >);
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
      .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'order' });
    const checked = jest.fn();
    confirm.mockImplementation(async ({ onBeforeSend, onCancel }) => {
      await expect(
        onBeforeSend?.({
          unsignedTxs: [
            {
              uuid: 'first',
              accountId: 'account',
              networkId,
            } as IUnsignedTxPro,
            {
              uuid: 'second',
              accountId: mismatch === 'account' ? 'other' : 'account',
              networkId: mismatch === 'network' ? 'evm--2' : networkId,
            } as IUnsignedTxPro,
          ],
        }),
      ).rejects.toThrow();
      checked();
      onCancel?.();
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...plan,
        collateralAmount: '10',
        borrowAmount: '0',
      }),
    );
    expect(checked).toHaveBeenCalledTimes(1);
    expect(store.get(supplyKey)?.status).not.toBe('submitted');
  },
);

it('recovers a submitted supply by identity before checking the position delta', async () => {
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, {
    status: 'unknown',
    intentAmount: '10',
    positionBefore: '0',
    source: { scope: 'swap-source', txId: 'swap-tx' },
    destinationRecovery: {
      uuid: 'supply-uuid',
      accountId: 'account',
      networkId,
      accountAddress: '0xowner',
    },
  });
  jest.mocked(recoverEarnFundingDestination).mockImplementation(async (key) => {
    const current = store.get(key);
    if (!current) return null;
    const submitted = {
      ...current,
      status: 'submitted' as const,
      txId: 'supply-tx',
    };
    store.set(key, submitted);
    return submitted;
  });
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '10' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  expect(result.current.canReconcile).toBe(true);
  await act(async () => result.current.reconcile());
  expect(recoverEarnFundingDestination).toHaveBeenCalledWith(supplyKey);
  expect(waitForTxFinalStatus).toHaveBeenCalledWith(
    expect.objectContaining({ txid: 'supply-tx' }),
  );
  expect(completeEarnFunding).toHaveBeenCalledWith(supplyKey, 'supply-tx', {
    keepDestination: true,
  });
  expect(store.has('swap-source')).toBe(false);
});

it.each([
  { unsignedTxs: [] },
  {
    unsignedTxs: [
      { uuid: 'supply-uuid', accountId: 'other', networkId } as IUnsignedTxPro,
    ],
  },
  {
    unsignedTxs: [
      {
        uuid: 'supply-uuid',
        accountId: 'account',
        networkId: 'evm--2',
      } as IUnsignedTxPro,
    ],
  },
])(
  'does not send a funded supply with an invalid transaction identity: %p',
  async ({ unsignedTxs }) => {
    jest
      .mocked(readLoanRoutePosition)
      .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
        ReturnType<typeof readLoanRoutePosition>
      >);
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
      .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'order' });
    store.set('swap-source', {
      status: 'funded',
      txId: 'swap-tx',
      receivedAmount: '10',
    });
    confirm.mockImplementation(async ({ onBeforeSend }) => {
      await onBeforeSend?.({ unsignedTxs });
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...plan,
        collateralAmount: '10',
        borrowAmount: '0',
        fundingSource: { scope: 'swap-source', txId: 'swap-tx' },
      }),
    );
    expect(store.has(supplyKey)).toBe(false);
    expect(store.get('swap-source')).toEqual(
      expect.objectContaining({ txId: 'swap-tx' }),
    );
  },
);

it('keeps source funding when destination recovery has no accepted identity', async () => {
  const unknown = {
    status: 'unknown' as const,
    intentAmount: '10',
    positionBefore: '0',
    source: { scope: 'swap-source', txId: 'swap-tx' },
    destinationRecovery: {
      uuid: 'supply-uuid',
      accountId: 'account',
      networkId,
      accountAddress: '0xowner',
    },
  };
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, unknown);
  jest.mocked(recoverEarnFundingDestination).mockResolvedValue(unknown);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () => result.current.reconcile());
  expect(store.get(supplyKey)).toEqual(unknown);
  expect(store.has('swap-source')).toBe(true);
  expect(waitForTxFinalStatus).not.toHaveBeenCalled();
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('does not recover a destination after switching account during its read', async () => {
  const unknown = {
    status: 'unknown' as const,
    intentAmount: '10',
    positionBefore: '0',
    source: { scope: 'swap-source', txId: 'swap-tx' },
    destinationRecovery: {
      uuid: 'supply-uuid',
      accountId: 'account',
      networkId,
      accountAddress: '0xowner',
    },
  };
  store.set(supplyKey, unknown);
  let finish: ((value: typeof unknown) => void) | undefined;
  jest.mocked(refreshEarnFunding).mockImplementation(async (key) =>
    key === supplyKey
      ? new Promise<typeof unknown>((resolve) => {
          finish = resolve;
        })
      : store.get(key),
  );
  const { result, rerender } = renderHook(
    ({ accountId }: { accountId: string }) =>
      useLoanRouterRun({
        ...plan,
        networkAccountId: accountId,
        onDone: jest.fn(),
      }),
    { initialProps: { accountId: 'account' } },
  );
  let pending: Promise<void> | undefined;
  await act(async () => {
    pending = result.current.reconcile();
    await waitFor(() => expect(finish).toBeDefined());
  });
  rerender({ accountId: 'another-account' });
  await act(async () => {
    finish?.(unknown);
    await pending;
  });
  expect(recoverEarnFundingDestination).not.toHaveBeenCalled();
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('releases a recovered failed supply while retaining the source receipt', async () => {
  const unknown = {
    status: 'unknown' as const,
    intentAmount: '10',
    positionBefore: '0',
    source: { scope: 'swap-source', txId: 'swap-tx' },
    destinationRecovery: {
      uuid: 'supply-uuid',
      accountId: 'account',
      networkId,
      accountAddress: '0xowner',
    },
  };
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, unknown);
  jest.mocked(recoverEarnFundingDestination).mockImplementation(async (key) => {
    const submitted = {
      ...unknown,
      status: 'submitted' as const,
      txId: 'failed-tx',
    };
    store.set(key, submitted);
    return submitted;
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () => result.current.reconcile());
  expect(releaseEarnFunding).toHaveBeenCalledWith(supplyKey, 'failed-tx');
  expect(store.has('swap-source')).toBe(true);
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('keeps the original claim when two destination guards overlap', async () => {
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'order' });
  let finish: (() => void) | undefined;
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown: async () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    markSubmitted: jest.fn(),
    markFunded: jest.fn(),
    release,
  });
  confirm.mockImplementation(async ({ onBeforeSend, onSafePreSendFail }) => {
    const first = onBeforeSend?.({
      unsignedTxs: [
        { uuid: 'first', accountId: 'account', networkId } as IUnsignedTxPro,
      ],
    });
    await waitFor(() => expect(finish).toBeDefined());
    await expect(
      onBeforeSend?.({
        unsignedTxs: [
          { uuid: 'second', accountId: 'account', networkId } as IUnsignedTxPro,
        ],
      }),
    ).rejects.toThrow();
    onSafePreSendFail?.(new Error('duplicate guard'));
    finish?.();
    await expect(first).rejects.toThrow();
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '0',
      fundingSource: { scope: 'swap-source', txId: 'swap-tx' },
    }),
  );
  expect(release).not.toHaveBeenCalled();
});

it('does not issue duplicate claims for overlapping external-account send guards', async () => {
  const external = jest
    .spyOn(accountUtils, 'isExternalAccount')
    .mockReturnValue(true);
  const claim = Promise.withResolvers<void>();
  const markUnknown = jest.fn(() => claim.promise);
  const release = jest.fn(async () => {});
  jest.mocked(reserveEarnFunding).mockReturnValue({
    markUnknown,
    release,
    markSubmitted: jest.fn(async () => {}),
    markFunded: jest.fn(async () => {}),
  });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  confirm.mockImplementation(async ({ onBeforeSend, onSafePreSendFail }) => {
    const params = {
      unsignedTxs: [
        {
          uuid: 'approval-uuid',
          accountId: 'account',
          networkId,
        } as IUnsignedTxPro,
      ],
    };
    const first = onBeforeSend?.(params);
    await waitFor(() => expect(markUnknown).toHaveBeenCalledTimes(1));
    await expect(onBeforeSend?.(params)).rejects.toThrow();
    onSafePreSendFail?.(new Error('duplicate'));
    claim.resolve();
    await expect(first).rejects.toThrow();
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({ ...plan, collateralAmount: '1', borrowAmount: '0' }),
  );
  expect(markUnknown).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
  external.mockRestore();
});

it('does not repeat a destination send after its result becomes unknown', async () => {
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'order' });
  confirm.mockImplementation(
    async ({ onBeforeSend, onConfirmationFail, onSafePreSendFail }) => {
      const params = {
        unsignedTxs: [
          {
            uuid: 'supply-uuid',
            accountId: 'account',
            networkId,
          } as IUnsignedTxPro,
        ],
      };
      await onBeforeSend?.(params);
      onConfirmationFail?.(new Error('unknown broadcast'));
      await expect(onBeforeSend?.(params)).rejects.toThrow();
      onSafePreSendFail?.(new Error('duplicate'));
    },
  );
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '0',
      fundingSource: { scope: 'swap-source', txId: 'swap-tx' },
    }),
  );
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({
      status: 'unknown',
      destinationRecovery: expect.objectContaining({ uuid: 'supply-uuid' }),
    }),
  );
});

it.each(['Unknown', 'Kamino'])(
  'does not skip a missing EVM approval target for %s',
  async (provider) => {
    const buildSupply = jest.spyOn(
      backgroundApiProxy.serviceStaking,
      'borrowBuildSupplyTransaction',
    );
    const fetchAllowance = jest.spyOn(
      backgroundApiProxy.serviceStaking,
      'fetchTokenAllowance',
    );
    const evmRoute = {
      ...route,
      market: { ...route.market, provider },
    };
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, route: evmRoute, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...plan,
        route: evmRoute,
        collateralAmount: '10',
        borrowAmount: '0',
      }),
    );
    expect(fetchAllowance).not.toHaveBeenCalled();
    expect(buildSupply).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  },
);

it('requires a borrow-only plan when the same route already has retained supply', async () => {
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  const borrow = jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' });
  const supply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '4',
    }),
  );
  expect(borrow).not.toHaveBeenCalled();
  expect(supply).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
  await act(async () =>
    result.current.start({ ...plan, collateralAmount: '0', borrowAmount: '4' }),
  );
  expect(borrow).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '4', networkId }),
  );
  expect(supply).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledTimes(1);
});

it.each([2, 3])(
  'does not reuse collateral that becomes funded on supply read %i',
  async (fundedAt) => {
    let supplyReads = 0;
    const funded = {
      status: 'funded' as const,
      txId: 'supply-tx',
      receivedAmount: '10',
    };
    jest.mocked(refreshEarnFunding).mockImplementation(async (key) => {
      if (key === supplyKey) {
        supplyReads += 1;
        return supplyReads >= fundedAt ? funded : undefined;
      }
      return store.get(key);
    });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
      .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
    const borrow = jest.spyOn(
      backgroundApiProxy.serviceStaking,
      'borrowBuildBorrowTransaction',
    );
    const supply = jest.spyOn(
      backgroundApiProxy.serviceStaking,
      'borrowBuildSupplyTransaction',
    );
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...plan,
        collateralAmount: '10',
        borrowAmount: '4',
      }),
    );
    expect(supplyReads).toBeGreaterThanOrEqual(fundedAt);
    expect(borrow).not.toHaveBeenCalled();
    expect(supply).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(completeEarnFunding).not.toHaveBeenCalled();
  },
);

it('keeps the original funded supply as the borrow source without repeating supply', async () => {
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
    source: { scope: 'swap-source', txId: 'swap-tx' },
  });
  const borrow = jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' });
  const supply = jest.spyOn(
    backgroundApiProxy.serviceStaking,
    'borrowBuildSupplyTransaction',
  );
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({ ...plan, collateralAmount: '0', borrowAmount: '4' }),
  );
  expect(completeEarnFunding).toHaveBeenCalledTimes(1);
  expect(completeEarnFunding).toHaveBeenCalledWith(supplyKey, 'supply-tx', {
    keepDestination: true,
  });
  expect(reserveEarnFunding).toHaveBeenCalledWith(
    borrowKey,
    expect.objectContaining({
      source: { scope: supplyKey, txId: 'supply-tx' },
    }),
  );
  expect(borrow).toHaveBeenCalledTimes(1);
  expect(supply).not.toHaveBeenCalled();
});

it('does not consume a retained source if the send fence changes during its read', async () => {
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
    source: { scope: 'swap-source', txId: 'swap-tx' },
  });
  let sendCurrent = true;
  let supplyReads = 0;
  jest.mocked(refreshEarnFunding).mockImplementation(async (key) => {
    if (key === supplyKey) {
      supplyReads += 1;
      if (supplyReads === 2) sendCurrent = false;
    }
    return store.get(key);
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start(
      { ...plan, collateralAmount: '0', borrowAmount: '4' },
      () => sendCurrent,
    ),
  );
  expect(completeEarnFunding).not.toHaveBeenCalled();
  expect(store.get('swap-source')).toEqual(
    expect.objectContaining({ txId: 'swap-tx' }),
  );
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({
      source: { scope: 'swap-source', txId: 'swap-tx' },
    }),
  );
});

it('acknowledges a retained supply by consuming its source before clearing it', async () => {
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
    source: { scope: 'swap-source', txId: 'swap-tx' },
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () => {
    expect(await result.current.acknowledgeFundedSupply()).toBe(true);
  });
  expect(completeEarnFunding).toHaveBeenCalledWith(supplyKey, 'supply-tx', {
    keepDestination: true,
  });
  expect(releaseEarnFunding).toHaveBeenCalledWith(
    supplyKey,
    'supply-tx',
    'funded',
  );
  expect(
    jest.mocked(completeEarnFunding).mock.invocationCallOrder[0],
  ).toBeLessThan(jest.mocked(releaseEarnFunding).mock.invocationCallOrder[0]);
  expect(store.has('swap-source')).toBe(false);
  expect(store.has(supplyKey)).toBe(false);
});

it('does not acknowledge a replacement supply that appeared after the displayed one', async () => {
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-a',
    receivedAmount: '10',
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let finish: (() => void) | undefined;
  jest.mocked(refreshEarnFunding).mockImplementation(async (key) => {
    if (key === supplyKey)
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    return store.get(key);
  });
  let pending: Promise<boolean> | undefined;
  await act(async () => {
    pending = result.current.acknowledgeFundedSupply();
    await waitFor(() => expect(finish).toBeDefined());
  });
  store.set('swap-source', {
    status: 'funded',
    txId: 'swap-b',
    receivedAmount: '20',
  });
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-b',
    receivedAmount: '20',
    source: { scope: 'swap-source', txId: 'swap-b' },
  });
  await act(async () => {
    finish?.();
    expect(await pending).toBe(false);
  });
  expect(completeEarnFunding).not.toHaveBeenCalled();
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({ txId: 'supply-b' }),
  );
  expect(store.has('swap-source')).toBe(true);
});

it('keeps a retained supply locked when its source or downstream claim conflicts', async () => {
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
    source: { scope: 'swap-source', txId: 'swap-tx' },
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () => {
    expect(await result.current.acknowledgeFundedSupply()).toBe(false);
  });
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({
      source: { scope: 'swap-source', txId: 'swap-tx' },
    }),
  );
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  jest.mocked(releaseEarnFunding).mockResolvedValue(undefined);
  await act(async () => {
    expect(await result.current.acknowledgeFundedSupply()).toBe(false);
  });
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({ txId: 'supply-tx' }),
  );
});

it('deduplicates simultaneous attempts to acknowledge retained supply', async () => {
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  let finish: (() => void) | undefined;
  jest.mocked(releaseEarnFunding).mockImplementation(async () => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    store.delete(supplyKey);
  });
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  let first: Promise<boolean> | undefined;
  await act(async () => {
    first = result.current.acknowledgeFundedSupply();
    await waitFor(() => expect(finish).toBeDefined());
    expect(await result.current.acknowledgeFundedSupply()).toBe(false);
    finish?.();
    expect(await first).toBe(true);
  });
  expect(releaseEarnFunding).toHaveBeenCalledTimes(1);
});

it('does not clear retained supply after switching accounts during the read', async () => {
  const funded = {
    status: 'funded' as const,
    txId: 'supply-tx',
    receivedAmount: '10',
  };
  store.set(supplyKey, funded);
  let finish: ((value: typeof funded) => void) | undefined;
  jest.mocked(refreshEarnFunding).mockImplementation(async (key) => {
    if (key === supplyKey)
      return new Promise<typeof funded>((resolve) => {
        finish = resolve;
      });
    return store.get(key);
  });
  const { result, rerender } = renderHook(
    ({ accountId }: { accountId: string }) =>
      useLoanRouterRun({
        ...plan,
        networkAccountId: accountId,
        onDone: jest.fn(),
      }),
    { initialProps: { accountId: 'account' } },
  );
  let pending: Promise<boolean> | undefined;
  await act(async () => {
    pending = result.current.acknowledgeFundedSupply();
    await waitFor(() => expect(finish).toBeDefined());
  });
  rerender({ accountId: 'another-account' });
  await act(async () => {
    finish?.(funded);
    expect(await pending).toBe(false);
  });
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(store.get(supplyKey)).toEqual(funded);
});

it('does not apply a retained supply from a different market to a new supply', async () => {
  store.set(supplyKey, {
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '10',
  });
  const otherRoute = {
    ...route,
    key: 'other-market',
    market: { ...route.market, marketAddress: '0xother' },
  };
  jest
    .mocked(readLoanRoutePosition)
    .mockResolvedValue({ collateralSupplied: '0' } as Awaited<
      ReturnType<typeof readLoanRoutePosition>
    >);
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '100000000', allowanceParsed: '100' });
  const supply = jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'other-order' });
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, route: otherRoute, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      route: otherRoute,
      collateralAmount: '5',
      borrowAmount: '0',
    }),
  );
  expect(supply).toHaveBeenCalledWith(
    expect.objectContaining({ marketAddress: '0xother', amount: '5' }),
  );
  expect(store.get(supplyKey)).toEqual(
    expect.objectContaining({ txId: 'supply-tx' }),
  );
});

it('rechecks a combined plan before building its supply and leaves a supply-only plan available', async () => {
  const buildSupply = jest
    .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildSupplyTransaction')
    .mockResolvedValue({ tx: '{}', orderId: 'supply-order' });
  jest
    .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
    .mockResolvedValue({ allowance: '1000000000', allowanceParsed: '1000' });
  jest.mocked(canSupplyForLoan).mockResolvedValue(false);
  const before = {
    collateralSupplied: '0',
    weightedCollateral: 0,
    debt: 0,
    collateralValue: 0,
    debtValue: 0,
    collateralWeighted: 0,
    borrowableNow: 0,
    collateralAssets: [],
    debtAssets: [],
    positionNetValue: 0,
    positionAnnualNet: 0,
    canBorrowHere: true,
  };
  jest.mocked(readLoanRoutePosition).mockResolvedValue(before);
  confirm.mockImplementation(async ({ onCancel }) => onCancel?.());
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '4',
    }),
  );
  expect(canSupplyForLoan).toHaveBeenCalledWith({
    route,
    accountId: plan.networkAccountId,
    expectedAccountAddress: plan.accountAddress,
    position: before,
    collateralAmount: '10',
    borrowAmount: '4',
  });
  expect(buildSupply).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
  // The reason is said in the user's words, not as an internal message
  expect(Toast.error).toHaveBeenCalledWith({
    title: ETranslations.global_not_available,
  });
  await act(async () =>
    result.current.start({
      ...plan,
      collateralAmount: '10',
      borrowAmount: '0',
    }),
  );
  expect(canSupplyForLoan).toHaveBeenCalledTimes(1);
  expect(buildSupply).toHaveBeenCalledTimes(1);
});

it('runs from the press: the checks and the risk dialog count as running until declined', async () => {
  jest
    .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
    .mockResolvedValue(ownerAccount);
  let answerRisk: (accepted: boolean) => void = () => undefined;
  mockRiskGate.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        answerRisk = resolve;
      }),
  );
  const { result } = renderHook(() =>
    useLoanRouterRun({ ...plan, onDone: jest.fn() }),
  );
  expect(result.current.isRunning).toBe(false);
  let running: Promise<void> | undefined;
  act(() => {
    running = result.current.start({
      ...plan,
      collateralAmount: '1',
      borrowAmount: '',
    });
  });
  expect(result.current.isRunning).toBe(true);
  await waitFor(() => expect(mockRiskGate).toHaveBeenCalledTimes(1));
  expect(result.current.phase).toBe('idle');
  expect(result.current.isRunning).toBe(true);
  await act(async () => {
    answerRisk(false);
    await running;
  });
  expect(result.current.isRunning).toBe(false);
  expect(reserveEarnFunding).not.toHaveBeenCalled();
  expect(Toast.error).not.toHaveBeenCalled();
});

describe('an error before the first step', () => {
  const start = async (
    view: { current: ReturnType<typeof useLoanRouterRun> },
    collateralAmount = '1',
  ) => {
    await act(async () =>
      view.current.start({ ...plan, collateralAmount, borrowAmount: '' }),
    );
  };

  beforeEach(() => {
    jest
      .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
      .mockResolvedValue(ownerAccount);
  });

  it('shows Failed for an internal error, never its English message', async () => {
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await start(result, '1.1234567');
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_failed,
    });
    expect(result.current.isRunning).toBe(false);
  });

  it('shows nothing for an error the app already toasts', async () => {
    mockRiskGate.mockRejectedValue(
      new OneKeyLocalError({ message: 'Network down', autoToast: true }),
    );
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await start(result);
    expect(Toast.error).not.toHaveBeenCalled();
    expect(result.current.isRunning).toBe(false);
  });

  it('shows a server error through the app toast, with its request id', async () => {
    const showToastOfError = jest
      .spyOn(errorToastUtils, 'showToastOfError')
      .mockImplementation(() => undefined);
    try {
      mockRiskGate.mockRejectedValue(
        new OneKeyError({
          message: 'Service unavailable',
          requestId: 'request-1',
          httpStatusCode: 503,
          autoToast: false,
        }),
      );
      const { result } = renderHook(() =>
        useLoanRouterRun({ ...plan, onDone: jest.fn() }),
      );
      await start(result);
      // Support and Copy come with the app's toast for a request id
      expect(showToastOfError).toHaveBeenCalledTimes(1);
      expect(showToastOfError).toHaveBeenCalledWith(
        expect.objectContaining({ requestId: 'request-1', autoToast: true }),
      );
      expect(Toast.error).not.toHaveBeenCalled();
    } finally {
      showToastOfError.mockRestore();
    }
  });

  it('names an error written for the user by its own words', async () => {
    mockRiskGate.mockRejectedValue(
      new OneKeyLocalError({ key: ETranslations.global_network_error }),
    );
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await start(result);
    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_network_error,
    });
  });
});

const sentTx = (txid: string): ISendTxOnSuccessData[] => [
  {
    signedTx: { txid, rawTx: '', encodedTx: null },
    decodedTx: {
      txid,
      owner: plan.accountAddress,
      signer: plan.accountAddress,
      nonce: 1,
      actions: [],
      status: EDecodedTxStatus.Pending,
      networkId,
      accountId: plan.networkAccountId,
      extraInfo: null,
    },
  },
];

describe('a step that does not go through', () => {
  const txFailed = { title: ETranslations.swap_review_transaction_failed };

  it.each([
    ['reverts on chain', true],
    ['is turned down at the confirm', false],
  ] as const)(
    'stops before the supply when the approval %s',
    async (_outcome, isSent) => {
      jest
        .spyOn(backgroundApiProxy.serviceStaking, 'fetchTokenAllowance')
        .mockResolvedValue({ allowance: '0', allowanceParsed: '0' });
      jest
        .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
        .mockResolvedValue(ownerAccount);
      const buildSupply = jest.spyOn(
        backgroundApiProxy.serviceStaking,
        'borrowBuildSupplyTransaction',
      );
      jest
        .mocked(waitForTxFinalStatus)
        .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
      confirm.mockImplementation(
        async ({ onBeforeSend, onSuccess, onCancel }) => {
          if (!isSent) {
            onCancel?.();
            return;
          }
          await onBeforeSend?.({});
          onSuccess?.(sentTx('approval-tx'));
        },
      );
      const { result } = renderHook(() =>
        useLoanRouterRun({ ...plan, onDone: jest.fn() }),
      );
      await act(async () =>
        result.current.start({
          ...plan,
          collateralAmount: '10',
          borrowAmount: '4',
        }),
      );
      expect(buildSupply).not.toHaveBeenCalled();
      expect(result.current.phase).toBe('idle');
      expect(store.size).toBe(0);
      // Only a transaction that went out and failed says so
      if (isSent) {
        expect(Toast.error).toHaveBeenCalledTimes(1);
        expect(Toast.error).toHaveBeenCalledWith(txFailed);
      } else {
        expect(Toast.error).not.toHaveBeenCalled();
      }
    },
  );

  it.each([
    ['reverts on chain', true],
    ['is turned down at the confirm', false],
  ] as const)('keeps the plan when the loan %s', async (_outcome, isSent) => {
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction
        >
      >);
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
    confirm.mockImplementation(
      async ({ onBeforeSend, onSuccess, onCancel }) => {
        if (!isSent) {
          onCancel?.();
          return;
        }
        await onBeforeSend?.({});
        onSuccess?.(sentTx('borrow-tx'));
      },
    );
    const onDone = jest.fn();
    const { result } = renderHook(() => useLoanRouterRun({ ...plan, onDone }));
    await act(async () =>
      result.current.start({
        ...plan,
        collateralAmount: '',
        borrowAmount: '4',
      }),
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
    expect(store.has(borrowKey)).toBe(false);
    if (isSent) {
      expect(Toast.error).toHaveBeenCalledTimes(1);
      expect(Toast.error).toHaveBeenCalledWith(txFailed);
    } else {
      expect(Toast.error).not.toHaveBeenCalled();
    }
  });

  it('says a reverted ETH loan delegation failed and sends no loan', async () => {
    const ethLoan: ILoanRoute = {
      ...route,
      borrow: {
        ...route.borrow,
        symbol: 'ETH',
        name: 'Ether',
        address: '',
        reserveAddress: '',
        decimals: 18,
      },
    };
    const ethPlan = { ...plan, route: ethLoan };
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'getBorrowManagePage')
      .mockResolvedValue({ borrowAllowance: '0' } as Awaited<
        ReturnType<typeof backgroundApiProxy.serviceStaking.getBorrowManagePage>
      >);
    jest
      .spyOn(
        backgroundApiProxy.serviceStaking,
        'borrowBuildApproveDelegationTransaction',
      )
      .mockResolvedValue({ tx: '{}' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildApproveDelegationTransaction
        >
      >);
    const buildBorrow = jest.spyOn(
      backgroundApiProxy.serviceStaking,
      'borrowBuildBorrowTransaction',
    );
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
    confirm.mockImplementation(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.({});
      onSuccess?.(sentTx('delegation-tx'));
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...ethPlan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...ethPlan,
        collateralAmount: '',
        borrowAmount: '1',
      }),
    );
    expect(buildBorrow).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
    expect(store.size).toBe(0);
    expect(Toast.error).toHaveBeenCalledWith(txFailed);
  });

  it('says so when a recheck finds a sent loan reverted', async () => {
    setSubmitted(borrowKey, 'borrow-tx', '4');
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
    const { result, rerender } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    expect(result.current.isRunning).toBe(true);
    // The step bar's step for a loan found sent on opening (K1)
    expect(result.current.pendingStep).toBe('borrow');
    await act(async () => result.current.reconcile());
    expect(store.has(borrowKey)).toBe(false);
    // The registry renders the released record in the app
    rerender({});
    expect(result.current.isRunning).toBe(false);
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledWith(txFailed);
  });
});

describe('a send whose outcome is unknown', () => {
  // Keys of their own: a confirm another test left open holds its send live
  const lostPlan = {
    ...plan,
    route: { ...route, market: { ...route.market, marketAddress: '0xlost' } },
  };
  const lostBorrowKey = loanOperationKey(lostPlan, 'borrow');
  const lostSupplyKey = loanOperationKey(lostPlan, 'supply');
  const abandonInStore = () =>
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'abandonEarnFunding')
      .mockImplementation(async (key) => {
        store.delete(key);
        return { applied: true, funding: null };
      });
  const candidatesFor = (attempts: Record<string, string>) =>
    jest
      .spyOn(
        backgroundApiProxy.serviceStaking,
        'getEarnFundingAbandonCandidate',
      )
      .mockImplementation(async (key) =>
        attempts[key] ? { attemptId: attempts[key] } : undefined,
      );
  const buildBorrow = () =>
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction
        >
      >);

  it('holds an unknown loan in place, without a toast, until the user dismisses it', async () => {
    buildBorrow();
    confirm.mockImplementation(async ({ onBeforeSend, onConfirmationFail }) => {
      await onBeforeSend?.({});
      onConfirmationFail?.(new Error('The wallet stopped answering'));
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...lostPlan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...lostPlan,
        collateralAmount: '',
        borrowAmount: '4',
      }),
    );
    expect(store.get(lostBorrowKey)?.status).toBe('unknown');
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.isRunning).toBe(false);
    expect(Toast.error).not.toHaveBeenCalled();
    // Dismiss waits for a recheck
    expect(result.current.canDismiss).toBe(false);

    // A recheck that finds nothing to let go offers no Dismiss
    const candidates = candidatesFor({});
    await act(async () => result.current.reconcile());
    expect(result.current.canDismiss).toBe(false);

    candidates.mockImplementation(async (key) =>
      key === lostBorrowKey ? { attemptId: 'lost-borrow' } : undefined,
    );
    const abandon = abandonInStore();
    await act(async () => result.current.reconcile());
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.canDismiss).toBe(true);
    // Offering is not dismissing
    expect(abandon).not.toHaveBeenCalled();
    await act(async () => {
      await expect(result.current.dismiss()).resolves.toBe(true);
    });
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(abandon).toHaveBeenCalledWith(lostBorrowKey, 'lost-borrow');
    expect(refreshEarnFunding).toHaveBeenCalledWith(lostBorrowKey);
    expect(result.current.isBlocked).toBe(false);
    expect(result.current.canDismiss).toBe(false);
    expect(result.current.isRunning).toBe(false);
    expect(result.current.phase).toBe('idle');
  });

  it('keeps a send live for other windows until its confirm settles', async () => {
    buildBorrow();
    let pending: Parameters<typeof confirm>[0] | undefined;
    confirm.mockImplementation(async (params) => {
      pending = params;
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...lostPlan, onDone: jest.fn() }),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.start({
        ...lostPlan,
        collateralAmount: '',
        borrowAmount: '4',
      });
    });
    await waitFor(() => expect(pending).toBeDefined());
    await expect(isLoanSendLive(lostBorrowKey)).resolves.toBe(true);
    await act(async () => {
      await pending?.onBeforeSend?.({});
    });
    // Claimed before the wallet signs, and still this window's
    expect(store.get(lostBorrowKey)?.status).toBe('unknown');
    await expect(isLoanSendLive(lostBorrowKey)).resolves.toBe(true);
    act(() => pending?.onConfirmationFail?.(new Error('The wallet left')));
    await act(async () => running);
    await expect(isLoanSendLive(lostBorrowKey)).resolves.toBe(false);
    expect(result.current.isBlocked).toBe(true);
  });

  it('offers no Dismiss for a send another window still has under way', async () => {
    store.set(lostSupplyKey, { status: 'unknown', intentAmount: '10' });
    candidatesFor({ [lostSupplyKey]: 'live-supply' });
    const abandon = abandonInStore();
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...lostPlan, onDone: jest.fn() }),
    );
    // Another window's confirm still waits on the wallet
    const release = await holdLoanSend(lostSupplyKey);
    try {
      await act(async () => result.current.reconcile());
      expect(result.current.isBlocked).toBe(true);
      expect(result.current.canDismiss).toBe(false);
    } finally {
      release();
    }
    await act(async () => result.current.reconcile());
    expect(result.current.canDismiss).toBe(true);
    expect(abandon).not.toHaveBeenCalled();
  });

  it('offers a restored unknown supply for a recheck instead of running forever', async () => {
    store.set(supplyKey, { status: 'unknown', intentAmount: '10' });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.isRunning).toBe(false);
    await act(async () => result.current.reconcile());
    // Nothing tells what became of it: still held, still not running
    expect(store.get(supplyKey)?.status).toBe('unknown');
    expect(result.current.isBlocked).toBe(true);
    expect(result.current.isRunning).toBe(false);
  });

  it('keeps a submitted send running, not blocked', async () => {
    setSubmitted(supplyKey, 'supply-tx', '10');
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    expect(result.current.isBlocked).toBe(false);
    expect(result.current.isRunning).toBe(true);
    expect(result.current.canReconcile).toBe(true);
    // The step bar's step while it is read back (K1)
    expect(result.current.pendingStep).toBe('supply');
  });

  it('does not dismiss once the account moved on after the recheck', async () => {
    store.set(lostSupplyKey, { status: 'unknown' });
    candidatesFor({ [lostSupplyKey]: 'lost-supply' });
    const abandon = abandonInStore();
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...lostPlan, onDone: jest.fn() }),
    );
    await act(async () => result.current.reconcile());
    expect(result.current.canDismiss).toBe(true);
    mockAccountCurrent.mockResolvedValue(false);
    await act(async () => {
      await expect(result.current.dismiss()).resolves.toBe(false);
    });
    expect(abandon).not.toHaveBeenCalled();
    expect(store.get(lostSupplyKey)?.status).toBe('unknown');
  });
});

describe('a confirm that closes while the wallet signs', () => {
  const closedPlan = {
    ...plan,
    route: { ...route, market: { ...route.market, marketAddress: '0xclosed' } },
  };
  const closedBorrowKey = loanOperationKey(closedPlan, 'borrow');

  // EARN-13: Dismiss in another window waits for the wallet's report
  it('keeps the send live until the wallet reports it', async () => {
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction
        >
      >);
    let pending: Parameters<typeof confirm>[0] | undefined;
    confirm.mockImplementation(async (params) => {
      pending = params;
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...closedPlan, onDone: jest.fn() }),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.start({
        ...closedPlan,
        collateralAmount: '',
        borrowAmount: '4',
      });
    });
    await waitFor(() => expect(pending).toBeDefined());
    await act(async () => {
      await pending?.onBeforeSend?.({});
    });
    act(() => pending?.onCancel?.());
    await act(async () => running);
    await expect(isLoanSendLive(closedBorrowKey)).resolves.toBe(true);
    act(() => pending?.onSuccess?.(sentTx('borrow-tx')));
    await waitFor(async () =>
      expect(await isLoanSendLive(closedBorrowKey)).toBe(false),
    );
    expect(store.get(closedBorrowKey)).toMatchObject({
      status: 'submitted',
      txId: 'borrow-tx',
    });
  });
});

// PR-30 and #99: what a loan send's record keeps of it
describe('what the record of a loan send keeps', () => {
  const keptPlan = {
    ...plan,
    route: { ...route, market: { ...route.market, marketAddress: '0xkept' } },
  };
  const keptBorrowKey = loanOperationKey(keptPlan, 'borrow');
  beforeEach(() => {
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction
        >
      >);
  });

  it('keeps the nonce the wallet signed the loan with', async () => {
    const submitted = jest.fn();
    const reserve = jest.mocked(reserveEarnFunding).getMockImplementation();
    jest.mocked(reserveEarnFunding).mockImplementation((key, options) => {
      const reservation = reserve?.(key, options);
      return (
        reservation && {
          ...reservation,
          markSubmitted: async (txId, submitOptions) => {
            submitted(key, txId, submitOptions);
            await reservation.markSubmitted(txId, submitOptions);
          },
        }
      );
    });
    confirm.mockImplementation(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.({});
      onSuccess?.(sentTx('borrow-tx'));
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...keptPlan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...keptPlan,
        collateralAmount: '',
        borrowAmount: '4',
      }),
    );
    expect(submitted).toHaveBeenCalledWith(keptBorrowKey, 'borrow-tx', {
      nonce: 1,
    });
  });

  it('keeps the earn order with the claim of a loan it can recover', async () => {
    let pending: Parameters<typeof confirm>[0] | undefined;
    confirm.mockImplementation(async (params) => {
      pending = params;
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...keptPlan, onDone: jest.fn() }),
    );
    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.start({
        ...keptPlan,
        collateralAmount: '',
        borrowAmount: '4',
      });
    });
    await waitFor(() => expect(pending).toBeDefined());
    await act(async () => {
      await pending?.onBeforeSend?.({
        unsignedTxs: [
          {
            uuid: 'borrow-uuid',
            encodedTx: '{}',
            accountId: plan.networkAccountId,
            networkId,
          },
        ],
      });
    });
    expect(store.get(keptBorrowKey)).toMatchObject({
      status: 'unknown',
      destinationRecovery: {
        uuid: 'borrow-uuid',
        order: {
          orderId: 'borrow-order',
          label: EEarnLabels.Borrow,
          protocol: route.marketLabel,
        },
      },
    });
    act(() => pending?.onSuccess?.(sentTx('borrow-tx')));
    await act(async () => running);
  });
});

// PR-30 (G3.7): History's speed-ups and cancels of a loan send share its
// nonce, and the one the chain ran decides the record
describe('a loan send History sped up or cancelled', () => {
  const replaced = (txId: string, intentAmount: string) => ({
    status: 'submitted' as const,
    txId,
    intentAmount,
    positionBefore: '0',
    replacements: [
      { txId: `${txId}-fast` },
      { txId: `${txId}-cancel`, cancel: true as const },
    ],
    nonce: 2,
  });

  it('settles the loan by the speed-up that ran', async () => {
    store.set(borrowKey, replaced('borrow-tx', '4'));
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'executed', txId: 'borrow-tx-fast' });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () => result.current.reconcile());
    expect(resolveEarnFundingTxOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ state: replaced('borrow-tx', '4') }),
    );
    expect(settleEarnFunding).toHaveBeenCalledWith(
      borrowKey,
      'borrow-tx-fast',
      '4',
    );
    expect(waitForTxFinalStatus).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
  });

  it('completes a supply by the speed-up that ran', async () => {
    store.set(supplyKey, replaced('supply-tx', '10'));
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'executed', txId: 'supply-tx-fast' });
    jest
      .mocked(readLoanRoutePosition)
      .mockResolvedValue({ collateralSupplied: '10' } as Awaited<
        ReturnType<typeof readLoanRoutePosition>
      >);
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () => result.current.reconcile());
    expect(settleEarnFunding).toHaveBeenCalledWith(
      supplyKey,
      'supply-tx-fast',
      '10',
    );
    expect(completeEarnFunding).toHaveBeenCalledWith(
      supplyKey,
      'supply-tx-fast',
      { keepDestination: true },
    );
  });

  it.each([
    { type: 'reverted', txId: 'supply-tx-fast' },
    { type: 'cancelled', txId: 'supply-tx-cancel' },
    { type: 'nonceConsumed' },
  ] as const)(
    'releases a supply by its own hash when $type',
    async (outcome) => {
      store.set(supplyKey, replaced('supply-tx', '10'));
      jest.mocked(resolveEarnFundingTxOutcome).mockResolvedValue(outcome);
      const { result } = renderHook(() =>
        useLoanRouterRun({ ...plan, onDone: jest.fn() }),
      );
      await act(async () => result.current.reconcile());
      expect(releaseEarnFunding).toHaveBeenCalledWith(supplyKey, 'supply-tx');
      expect(store.has(supplyKey)).toBe(false);
      expect(settleEarnFunding).not.toHaveBeenCalled();
    },
  );

  it("waits while none has run, never by a replaced hash's history", async () => {
    store.set(borrowKey, replaced('borrow-tx', '4'));
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    const syncFundingReplacements = jest
      .spyOn(backgroundApiProxy.serviceStaking, 'syncEarnFundingReplacements')
      .mockResolvedValue({ funding: null, whole: false });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () => result.current.reconcile());
    expect(waitForTxFinalStatus).not.toHaveBeenCalled();
    expect(releaseEarnFunding).not.toHaveBeenCalled();
    expect(store.get(borrowKey)?.status).toBe('submitted');
    const [[{ syncReplacements }]] = jest.mocked(resolveEarnFundingTxOutcome)
      .mock.calls;
    await syncReplacements();
    expect(syncFundingReplacements).toHaveBeenCalledWith(borrowKey);
  });

  it('reads History for a send with no replacement once the chain cannot tell', async () => {
    store.set(borrowKey, {
      status: 'submitted',
      txId: 'borrow-tx',
      intentAmount: '4',
      nonce: 2,
    });
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...plan, onDone: jest.fn() }),
    );
    await act(async () => result.current.reconcile());
    expect(waitForTxFinalStatus).toHaveBeenCalledWith(
      expect.objectContaining({ txid: 'borrow-tx' }),
    );
    expect(settleEarnFunding).toHaveBeenCalledWith(borrowKey, 'borrow-tx', '4');
  });
});

describe('an external wallet that turns the send down (GLOBAL-14)', () => {
  const externalAccountId = 'external--wc--1';
  const externalPlan = {
    ...plan,
    networkAccountId: externalAccountId,
    route: {
      ...route,
      market: { ...route.market, marketAddress: '0xexternal' },
    },
  };
  const externalBorrowKey = loanOperationKey(externalPlan, 'borrow');

  it.each([
    ['an EIP-1193 rejection', 4001],
    ['a WalletConnect rejection', 5000],
  ])('ends as rejected after %s, without a toast', async (_case, code) => {
    jest
      .spyOn(backgroundApiProxy.serviceAccount, 'getAccount')
      .mockResolvedValue({ ...ownerAccount, id: externalAccountId });
    jest
      .spyOn(backgroundApiProxy.serviceStaking, 'borrowBuildBorrowTransaction')
      .mockResolvedValue({ tx: '{}', orderId: 'borrow-order' } as Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceStaking.borrowBuildBorrowTransaction
        >
      >);
    let wasLive: boolean | undefined;
    confirm.mockImplementation(async ({ onSafePreSendFail }) => {
      wasLive = await isLoanSendLive(externalBorrowKey);
      onSafePreSendFail?.(
        Object.assign(new Error('User rejected the request.'), { code }),
      );
    });
    const { result } = renderHook(() =>
      useLoanRouterRun({ ...externalPlan, onDone: jest.fn() }),
    );
    await act(async () =>
      result.current.start({
        ...externalPlan,
        collateralAmount: '',
        borrowAmount: '4',
      }),
    );
    expect(
      accountUtils.isExternalAccount({ accountId: externalAccountId }),
    ).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    // The wallet was asked while the send was held, and let go after
    expect(wasLive).toBe(true);
    await waitFor(async () =>
      expect(await isLoanSendLive(externalBorrowKey)).toBe(false),
    );
    expect(store.has(externalBorrowKey)).toBe(false);
    expect(result.current.phase).toBe('idle');
    expect(result.current.isRunning).toBe(false);
    expect(result.current.isBlocked).toBe(false);
    expect(Toast.error).not.toHaveBeenCalled();
  });
});
