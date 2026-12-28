/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EApproveType,
  EEarnLabels,
  type IEarnServerClaimRequestResult,
  type IStakeTxResponse,
} from '@onekeyhq/shared/types/staking';

import { createEarnWithdrawApprovalTask } from '../../Earn/tasks/earnWithdrawApprovalTask';
import { getUniversalWithdrawProtocolPlan } from '../earnWithdrawTask/types';

import {
  useUniversalClaim,
  useUniversalStake,
  useUniversalWithdraw,
} from './useUniversalHooks';

import type {
  IUniversalWithdrawContext,
  IUniversalWithdrawPrepared,
} from '../../Earn/protocols/withdrawProtocolRuntime';

type IMockNavigationParams = {
  onBeforeSend?: () => Promise<void>;
  onCancel?: () => void;
  onSuccess?: (
    data: { decodedTx: { txid: string; status: string } }[],
  ) => Promise<void>;
};

const mockBuildStake = jest.fn<Promise<IStakeTxResponse>, [unknown]>();
const mockBuildUnstake = jest.fn<Promise<IStakeTxResponse>, [unknown]>();
const mockBuildClaim = jest.fn<Promise<IStakeTxResponse>, [unknown]>();
const mockConversion = jest.fn<
  Promise<IEarnServerClaimRequestResult>,
  [unknown]
>();
const mockNavigate = jest.fn(
  async (_params: IMockNavigationParams) => undefined,
);
const mockAddOrder = jest.fn(async (_params: unknown) => undefined);
const mockAssertApproval = jest.fn<Promise<void>, [unknown]>();
const mockFetchAllowance = jest.fn(async () => ({ allowanceParsed: '0' }));
const mockAccountAddress = jest.fn(async () => '0xaccount');
const mockWaitForOrder = jest.fn<Promise<unknown>, [unknown]>();
const mockShowOrder = jest.fn<
  Promise<
    | {
        status: 'pending' | 'created' | 'success' | 'failed';
        txId?: string;
        errorMessage?: string;
      }
    | undefined
  >,
  [unknown]
>();
const mockBuildInternal = jest.fn<Promise<unknown>, unknown[]>();
const mockRiskAccepted = jest.fn(async () => true);
const mockToastMessage = jest.fn<void, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockProgressDialog = jest.fn<void, [() => void]>();

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: ({
      showFooter,
      onClose,
    }: {
      showFooter?: boolean;
      onClose: () => void;
    }) => {
      // Acknowledge result notices. Leave the progress dialog open until settlement.
      if (showFooter === false) mockProgressDialog(onClose);
      else onClose();
      return { close: onClose };
    },
  },
  Spinner: () => null,
  YStack: () => null,
  Toast: {
    success: jest.fn(),
    message: (params: unknown) => mockToastMessage(params),
    error: (params: unknown) => mockToastError(params),
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: () => mockAccountAddress(),
      getAccount: jest.fn(async () => ({ address: '0xaccount' })),
    },
    serviceStaking: {
      getEarnFunding: async () => null,
      requestServerExecutedClaim: (params: unknown) => mockConversion(params),
      assertEarnApproval: (params: unknown) => mockAssertApproval(params),
      fetchTokenAllowance: () => mockFetchAllowance(),
      buildStakeTransaction: (params: unknown) => mockBuildStake(params),
      buildUnstakeTransaction: (params: unknown) => mockBuildUnstake(params),
      buildClaimTransaction: (params: unknown) => mockBuildClaim(params),
      addEarnOrder: (params: unknown) => mockAddOrder(params),
      estimateFee: jest.fn(async () => ({})),
      getStakingConfigs: jest.fn(async () => ({})),
      buildInternalDappTx: (...params: unknown[]) =>
        mockBuildInternal(...params),
      waitForServerExecutedOrder: (params: unknown) => mockWaitForOrder(params),
    },
  },
}));
jest.mock('../components/ServerExecutedOrderDialog', () => ({
  showServerExecutedOrderDialog: (scope: unknown) => mockShowOrder(scope),
}));
jest.mock('../components/EarnRiskWarningDialog', () => ({
  showEarnRiskWarningDialog: () => mockRiskAccepted(),
  useEarnRiskWarningGate: () => mockRiskAccepted,
}));
jest.mock('../components/EstimateNetworkFee', () => ({
  useShowClaimEstimateGasAlert: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: mockNavigate }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

function deferred<T>() {
  let resolve: (value: T) => void = (_value) => {
    throw new OneKeyLocalError('Promise not initialized');
  };
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

const account = { accountId: 'account-a', networkId: 'evm--56' };
const stake = {
  amount: '1',
  symbol: 'USDT',
  provider: 'unitas',
  protocolVault: 'vault-a',
};
const withdraw = { ...stake, withdrawAll: false };
const expectedTracking = {
  ...account,
  orderId: 'order-a',
  refreshScope: { provider: 'unitas', vault: 'vault-a' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAssertApproval.mockResolvedValue(undefined);
  mockConversion.mockResolvedValue({ status: 'timeout' });
  mockAccountAddress.mockResolvedValue('0xaccount');
  mockWaitForOrder.mockResolvedValue({ status: 'timeout' });
  mockShowOrder.mockResolvedValue({ status: 'success' });
});

it('tracks an accepted stake against the original account when its response arrives after switching accounts', async () => {
  const pending = deferred<IStakeTxResponse>();
  mockBuildStake.mockReturnValue(pending.promise);
  const onSuccess = jest.fn();
  const onFail = jest.fn();
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalStake({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({ ...stake, onSuccess, onFail });
  await waitFor(() => expect(mockBuildStake).toHaveBeenCalledTimes(1));
  rerender({ accountId: 'account-b' });
  pending.resolve({ tx: null, orderId: 'order-a' });
  await expect(operation).resolves.toBe(false);
  expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  expect(mockShowOrder).not.toHaveBeenCalled();
  expect(mockBuildInternal).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onFail).not.toHaveBeenCalled();
});

// STK-04: an order the provider took is submitted even when its dialog
// closes before a hash: the form takes the success path (so the same order
// cannot be placed twice) and the order is still followed. This used to pin
// false, which left the form filled in for a second order.
it.each([
  undefined,
  { status: 'pending' as const },
  { status: 'created' as const },
])(
  'submits and keeps tracking an order dismissed before its receipt (%p)',
  async (snapshot) => {
    mockShowOrder.mockResolvedValueOnce(snapshot);
    mockBuildStake.mockResolvedValue({ tx: null, orderId: 'order-a' });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalStake(account));
    await expect(result.current({ ...stake, onSuccess })).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith([]);
    expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  },
);

it.each([
  ['withdrawal', 'withdraw'],
  ['claim', 'claim'],
] as const)(
  'submits a %s order dismissed before its receipt and keeps tracking it',
  async (_name, action) => {
    mockShowOrder.mockResolvedValueOnce({ status: 'pending' });
    mockBuildUnstake.mockResolvedValue({ tx: null, orderId: 'order-a' });
    mockBuildClaim.mockResolvedValue({ tx: null, orderId: 'order-a' });
    const onSuccess = jest.fn();
    const withdrawHook = renderHook(() => useUniversalWithdraw(account));
    const claimHook = renderHook(() => useUniversalClaim(account));
    await expect(
      action === 'withdraw'
        ? withdrawHook.result.current({ ...withdraw, onSuccess })
        : claimHook.result.current({ ...stake, vault: 'vault-a', onSuccess }),
    ).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  },
);

it('keeps the normal server stake dialog and callback when the scope is current', async () => {
  mockBuildStake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalStake(account));
  await expect(
    result.current({ ...stake, onSuccess, utm: { utmSource: 'campaign' } }),
  ).resolves.toBe(true);
  expect(mockBuildStake).toHaveBeenCalledWith(
    expect.objectContaining({ utmSource: 'campaign' }),
  );
  expect(mockShowOrder).toHaveBeenCalledWith({
    ...account,
    orderId: 'order-a',
  });
  expect(mockWaitForOrder).not.toHaveBeenCalled();
  expect(onSuccess).toHaveBeenCalledWith([]);
});

it('tracks a server stake if the account changes while its dialog is open', async () => {
  const pendingDialog = deferred<undefined>();
  mockBuildStake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  mockShowOrder.mockReturnValue(pendingDialog.promise);
  const onSuccess = jest.fn();
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalStake({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({ ...stake, onSuccess });
  await waitFor(() => expect(mockShowOrder).toHaveBeenCalledTimes(1));
  rerender({ accountId: 'account-b' });
  pendingDialog.resolve(undefined);
  await expect(operation).resolves.toBe(false);
  expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  expect(onSuccess).not.toHaveBeenCalled();
});

it('follows a server stake to its end when an account read fails meanwhile', async () => {
  const pendingDialog = deferred<undefined>();
  mockBuildStake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  mockShowOrder.mockReturnValue(pendingDialog.promise);
  const onFail = jest.fn();
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalStake(account));
  const operation = result.current({ ...stake, onSuccess, onFail });
  await waitFor(() => expect(mockShowOrder).toHaveBeenCalledTimes(1));
  // The server holds the order by now: a read failing after it decides nothing
  mockAccountAddress.mockRejectedValue(new Error('network down'));
  pendingDialog.resolve(undefined);
  await expect(operation).resolves.toBe(true);
  expect(onFail).not.toHaveBeenCalled();
  expect(onSuccess).toHaveBeenCalledWith([]);
});

it('tracks an accepted withdrawal without opening a stale action even if its result scope is still current', async () => {
  const pending = deferred<IStakeTxResponse>();
  mockBuildUnstake.mockReturnValue(pending.promise);
  let actionCurrent = true;
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalWithdraw(account));
  const operation = result.current({
    ...withdraw,
    onSuccess,
    isActionCurrent: () => actionCurrent,
    isResultCurrent: () => true,
  });
  await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
  actionCurrent = false;
  pending.resolve({ tx: null, orderId: 'order-a' });
  await expect(operation).resolves.toBe(false);
  expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  expect(mockShowOrder).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
});

it('keeps the normal server withdrawal dialog and callback when the scope is current', async () => {
  mockBuildUnstake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalWithdraw(account));
  await expect(
    result.current({ ...withdraw, onSuccess, utm: { utmSource: 'campaign' } }),
  ).resolves.toBe(true);
  expect(mockBuildUnstake).toHaveBeenCalledWith(
    expect.objectContaining({ utmSource: 'campaign' }),
  );
  expect(mockShowOrder).toHaveBeenCalledWith({
    ...account,
    orderId: 'order-a',
  });
  expect(mockWaitForOrder).not.toHaveBeenCalled();
  expect(onSuccess).toHaveBeenCalledWith([]);
});

it('rejects a stake response without a transaction or server order', async () => {
  mockBuildStake.mockResolvedValue({ tx: null, orderId: '' });
  const { result } = renderHook(() => useUniversalStake(account));
  await expect(result.current(stake)).rejects.toThrow(
    'neither a transaction nor an orderId',
  );
  expect(mockBuildStake).toHaveBeenCalledTimes(1);
  expect(mockShowOrder).not.toHaveBeenCalled();
});

it('completes the approval workflow when Unitas executes the withdrawal', async () => {
  mockBuildUnstake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  const { result } = renderHook(() => useUniversalWithdraw(account));
  const plan = getUniversalWithdrawProtocolPlan({
    provider: 'unitas',
    config: { enabled: true, tokenAddress: '', displayProfit: true },
  });
  const task = createEarnWithdrawApprovalTask<
    string,
    IUniversalWithdrawPrepared,
    IUniversalWithdrawContext
  >({
    taskId: 'unitas-withdraw',
    identity: {
      ...account,
      accountAddress: '0xaccount',
      provider: 'unitas',
      action: 'withdraw',
    },
    protocolSteps: plan.steps,
    initialContext: plan.initialContext,
    approval: {
      handoffOnSubmit: false,
      adapter: {
        prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
        confirm: async ({ onBeforeSend, onSubmitted }) => {
          onBeforeSend();
          onSubmitted('approve-tx');
          return { type: 'submitted' };
        },
        waitForFinalStatus: async () => 'success',
        verify: async () => true,
      },
    },
    allowanceCheck: async () => true,
    prepareBusiness: async (workflowHandoff) => {
      await result.current({
        ...withdraw,
        taskAccountAddress: '0xaccount',
        workflowHandoff,
      });
    },
    isCurrent: () => true,
    onAsyncError: jest.fn(),
  });
  await expect(task.run()).resolves.toBe(true);
  expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
  expect(mockShowOrder).toHaveBeenCalledTimes(1);
  expect(task.getTask().steps.at(-1)?.status.type).not.toBe('awaitingUser');
});

it('does not report a failed server withdrawal as successful', async () => {
  mockBuildUnstake.mockResolvedValue({ tx: null, orderId: 'order-a' });
  mockShowOrder.mockResolvedValueOnce({
    status: 'failed',
    errorMessage: 'rejected',
  });
  const onSuccess = jest.fn();
  const onFail = jest.fn();
  const { result } = renderHook(() => useUniversalWithdraw(account));
  await expect(
    result.current({ ...withdraw, onSuccess, onFail }),
  ).resolves.toBe(false);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onFail).toHaveBeenCalledWith(
    expect.objectContaining({ message: 'rejected' }),
  );
});

it('tracks a claim accepted after the account changes', async () => {
  const pending = deferred<IStakeTxResponse>();
  mockBuildClaim.mockReturnValue(pending.promise);
  const onSuccess = jest.fn();
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalClaim({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({ ...stake, vault: 'vault-a', onSuccess });
  await waitFor(() => expect(mockBuildClaim).toHaveBeenCalledTimes(1));
  rerender({ accountId: 'account-b' });
  pending.resolve({ tx: null, orderId: 'order-a' });
  await expect(operation).resolves.toBe(false);
  expect(mockWaitForOrder).toHaveBeenCalledWith(expectedTracking);
  expect(mockShowOrder).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
});

const directConversion = {
  ...stake,
  identity: 'convert',
  vault: 'vault-a',
  claimFollowUp: { identity: 'convert' },
};

it.each(['a lost reply', 'an unknown order', 'a pending order'] as const)(
  'keeps a direct conversion unconfirmed after acknowledging %s',
  async (reason) => {
    if (reason === 'a lost reply') {
      mockConversion.mockResolvedValueOnce({ status: 'unconfirmed' });
    } else if (reason === 'a pending order') {
      mockConversion.mockResolvedValueOnce({
        status: 'timeout',
        order: {
          orderId: 'order-a',
          networkId: account.networkId,
          provider: stake.provider,
          action: 'unstake',
          status: 'pending',
        },
      });
    }
    const onSuccess = jest.fn();
    const onFail = jest.fn();
    const onConversionUnconfirmed = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    const finished = await result.current({
      ...directConversion,
      onSuccess,
      onFail,
      onConversionUnconfirmed,
    });
    expect(onSuccess).not.toHaveBeenCalled();
    expect(finished).toBe(false);
    expect(onFail).not.toHaveBeenCalled();
    expect(onConversionUnconfirmed).toHaveBeenCalledTimes(1);
    expect(mockConversion).toHaveBeenCalledTimes(1);
    expect(mockWaitForOrder).not.toHaveBeenCalled();
  },
);

it('keeps a dismissed direct conversion unconfirmed even if a rejection arrives later', async () => {
  const pending = deferred<IEarnServerClaimRequestResult>();
  mockConversion.mockReturnValueOnce(pending.promise);
  const onConversionUnconfirmed = jest.fn();
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalClaim(account));
  const operation = result.current({
    ...directConversion,
    onSuccess,
    onConversionUnconfirmed,
  });
  await waitFor(() => expect(mockConversion).toHaveBeenCalledTimes(1));
  mockProgressDialog.mock.calls[0][0]();
  await expect(operation).resolves.toBe(false);
  pending.resolve({ status: 'rejected' });
  await pending.promise;
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onConversionUnconfirmed).toHaveBeenCalledTimes(1);
});

it.each(['success', 'timeout'] as const)(
  'ignores %s when the address changes before the result is acknowledged',
  async (status) => {
    mockConversion.mockImplementationOnce(async () => {
      mockAccountAddress.mockResolvedValue('0xreplacement');
      return { status };
    });
    const onConversionUnconfirmed = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({
        ...directConversion,
        onSuccess,
        onConversionUnconfirmed,
      }),
    ).resolves.toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onConversionUnconfirmed).not.toHaveBeenCalled();
  },
);

it('keeps the submitted option disabled if address verification fails after a lost reply', async () => {
  mockConversion.mockImplementationOnce(async () => {
    mockAccountAddress.mockRejectedValueOnce(
      new OneKeyLocalError('Account unavailable'),
    );
    return { status: 'unconfirmed' };
  });
  const onConversionUnconfirmed = jest.fn();
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalClaim(account));
  await expect(
    result.current({ ...directConversion, onSuccess, onConversionUnconfirmed }),
  ).resolves.toBe(false);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onConversionUnconfirmed).toHaveBeenCalledTimes(1);
});

it('does not touch the replacement address when the background detects an account change', async () => {
  mockConversion.mockResolvedValueOnce({ status: 'accountChanged' });
  const onConversionUnconfirmed = jest.fn();
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalClaim(account));
  await expect(
    result.current({ ...directConversion, onSuccess, onConversionUnconfirmed }),
  ).resolves.toBe(false);
  expect(onSuccess).not.toHaveBeenCalled();
  expect(onConversionUnconfirmed).not.toHaveBeenCalled();
});

it('ignores an unconfirmed conversion from the previous account', async () => {
  const pending = deferred<IEarnServerClaimRequestResult>();
  mockConversion.mockReturnValueOnce(pending.promise);
  const onConversionUnconfirmed = jest.fn();
  const onSuccess = jest.fn();
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalClaim({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({
    ...directConversion,
    onSuccess,
    onConversionUnconfirmed,
  });
  await waitFor(() => expect(mockConversion).toHaveBeenCalledTimes(1));
  rerender({ accountId: 'account-b' });
  pending.resolve({ status: 'unconfirmed' });
  await expect(operation).resolves.toBe(false);
  expect(onConversionUnconfirmed).not.toHaveBeenCalled();
  expect(onSuccess).not.toHaveBeenCalled();
});

it('runs a direct conversion without building a claim transaction', async () => {
  mockConversion.mockResolvedValueOnce({ status: 'success' });
  const onSuccess = jest.fn();
  const { result } = renderHook(() => useUniversalClaim(account));
  await act(async () => {
    await expect(
      result.current({ ...directConversion, onSuccess }),
    ).resolves.toBe(true);
  });
  expect(mockBuildClaim).not.toHaveBeenCalled();
  expect(mockConversion).toHaveBeenCalledWith(
    expect.objectContaining({
      identity: 'convert',
      expectedAccountAddress: '0xaccount',
    }),
  );
  expect(onSuccess).toHaveBeenCalledWith([]);
});

it('does not open claim approval after its account scope changes during validation', async () => {
  const pending = deferred<void>();
  mockAssertApproval.mockReturnValueOnce(pending.promise);
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalClaim({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({
    ...stake,
    vault: 'vault-a',
    claimApprove: {
      approveType: EApproveType.Legacy,
      approveTarget: 'spender',
      tokenAddress: 'token',
      symbol: 'USDu',
      decimals: 18,
    },
  });
  await waitFor(() => expect(mockAssertApproval).toHaveBeenCalledTimes(1));
  rerender({ accountId: 'account-b' });
  pending.resolve();
  await expect(operation).resolves.toBe(false);
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockBuildClaim).not.toHaveBeenCalled();
});

it('blocks claim approval immediately before send after an account switch', async () => {
  const { result, rerender } = renderHook(
    ({ accountId }) => useUniversalClaim({ ...account, accountId }),
    { initialProps: { accountId: account.accountId } },
  );
  const operation = result.current({
    ...stake,
    vault: 'vault-a',
    claimApprove: {
      approveType: EApproveType.Legacy,
      approveTarget: 'spender',
      tokenAddress: 'token',
      symbol: 'USDu',
      decimals: 18,
    },
  });
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  const navigation = mockNavigate.mock.calls[0]?.[0];
  if (!navigation?.onBeforeSend || !navigation.onCancel) {
    throw new OneKeyLocalError('Approval confirmation was not opened');
  }
  rerender({ accountId: 'account-b' });
  await expect(navigation.onBeforeSend()).rejects.toThrow(
    'Claim account changed',
  );
  navigation.onCancel();
  await expect(operation).resolves.toBe(false);
  expect(mockBuildClaim).not.toHaveBeenCalled();
});

// STK-08: an approval that has not landed after the wait asks to try again
// later instead of reporting a failure, and builds no claim
it('asks to try a Unitas claim again later when its approval has not landed', async () => {
  const wait = jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
  try {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.([]);
    });
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({
        ...stake,
        vault: 'vault-a',
        claimApprove: {
          approveType: EApproveType.Legacy,
          approveTarget: 'spender',
          tokenAddress: 'token',
          symbol: 'USDu',
          decimals: 18,
        },
      }),
    ).resolves.toBe(false);
    expect(mockFetchAllowance).toHaveBeenCalledTimes(16);
    expect(mockToastMessage).toHaveBeenCalledWith({
      title: 'global.pending',
    });
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockBuildClaim).not.toHaveBeenCalled();
  } finally {
    wait.mockRestore();
  }
});

it.each(['success', 'unconfirmed'] as const)(
  'records a broadcast claim and refreshes after an %s conversion',
  async (status) => {
    const onConversionUnconfirmed = jest.fn();
    const events: string[] = [];
    mockBuildClaim.mockResolvedValue({
      tx: { exitBroadcasted: true, validators: [] },
      orderId: 'claim-order',
    });
    mockBuildInternal.mockResolvedValue({ from: '0xaccount' });
    mockAddOrder.mockImplementation(async () => {
      events.push('record');
    });
    mockConversion.mockImplementationOnce(async () => {
      events.push('convert');
      return { status };
    });
    const onSuccess = jest.fn(() => {
      events.push('refresh');
    });
    const { result } = renderHook(() => useUniversalClaim(account));
    await act(async () => {
      await result.current({
        ...stake,
        identity: 'claim',
        onConversionUnconfirmed,
        vault: 'vault-a',
        claimFollowUp: { identity: 'convert' },
        stakingInfo: { label: EEarnLabels.Claim, protocol: 'unitas', tags: [] },
        onSuccess,
      });
    });
    const navigation = mockNavigate.mock.calls[0]?.[0];
    if (!navigation?.onSuccess) {
      throw new OneKeyLocalError('Claim confirmation was not opened');
    }
    const onConfirmationSuccess = navigation.onSuccess;
    await act(async () => {
      await onConfirmationSuccess([
        { decodedTx: { txid: '0xclaim', status: 'pending' } },
      ]);
    });
    expect(events).toEqual(['record', 'convert', 'refresh']);
    expect(onConversionUnconfirmed).not.toHaveBeenCalled();
    expect(mockConversion).toHaveBeenCalledWith(
      expect.objectContaining({
        identity: 'convert',
        expectedAccountAddress: '0xaccount',
      }),
    );
  },
);
