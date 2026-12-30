/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EthereumStETH,
  EthereumStETHWithdrawalQueue,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import {
  EEarnLabels,
  EInternalDappEnum,
  EInternalStakingAction,
  type IStakeTxResponse,
  type IStakingInfo,
  type IWithdrawBaseParams,
} from '@onekeyhq/shared/types/staking';
import {
  EDecodedTxStatus,
  type IBroadcastAcceptedFact,
  type ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { createEarnWithdrawApprovalTask } from '../../Earn/tasks/earnWithdrawApprovalTask';
import { getUniversalWithdrawProtocolPlan } from '../earnWithdrawTask/types';

import { useUniversalClaim, useUniversalWithdraw } from './useUniversalHooks';

import type {
  IUniversalWithdrawContext,
  IUniversalWithdrawPrepared,
} from '../../Earn/protocols/withdrawProtocolRuntime';

const mockNavigate = jest.fn<
  Promise<void>,
  [
    {
      encodedTx?: IEncodedTx;
      stakingInfo?: IStakingInfo;
      signOnly?: boolean;
      useFeeInTx?: boolean;
      feeInfoEditable?: boolean;
      onSuccess?: (data: ISendTxOnSuccessData[]) => void | Promise<void>;
      onLateBroadcastAccepted?: (
        fact: IBroadcastAcceptedFact,
      ) => void | Promise<void>;
      onFail?: (error: Error) => void;
      onConfirmationFail?: (error: Error) => void;
      onSafePreSendFail?: (error: Error) => void;
      onBeforeSend?: (params?: {
        unsignedTxs: { uuid: string; encodedTx: IEncodedTx }[];
      }) => void | Promise<void>;
      isNavigationCurrent?: () => boolean;
      onCancel?: () => void;
    },
  ]
>();
const mockGetFunding = jest.fn<Promise<unknown>, [string]>();
const mockRecoverWithdrawal = jest.fn<Promise<unknown>, [string]>();
const mockChangeFunding = jest.fn<Promise<unknown>, [string, unknown]>();
const mockGetConfig = jest.fn<
  Promise<{ unstakeWithSignMessage?: boolean; withdrawSignOnly?: boolean }>,
  [unknown]
>();
const mockBuildUnstake = jest.fn<
  Promise<IStakeTxResponse>,
  [IWithdrawBaseParams]
>();
const mockBuildClaim = jest.fn<
  Promise<IStakeTxResponse & { claimOwnerPublicKey?: string }>,
  [unknown]
>();
const mockBuildInternal = jest.fn<Promise<IEncodedTx>, [unknown]>();
const mockGetAccount = jest.fn<Promise<{ address: string }>, [unknown]>();
const mockBuildPermit = jest.fn<
  Promise<{ message: string; deadline: number }>,
  [unknown]
>();
const mockSignMessage = jest.fn<Promise<string>, [unknown]>();
const mockStakefishSign = jest.fn<
  Promise<{ signature: string; message: string; expiredAt?: string }>,
  [{ isCurrent?: () => boolean }]
>();
const mockUnstakePush = jest.fn<Promise<void>, [unknown]>();
const mockAddEarnOrder = jest.fn<
  Promise<
    | void
    | { localStatus: 'saved'; remoteStatus: 'synced' }
    | { localStatus: 'saved'; remoteStatus: 'pending' | 'failed' }
    | { localStatus: 'failed'; remoteStatus: 'notAttempted' }
    | { localStatus: 'unavailable'; remoteStatus: 'notAttempted' }
  >,
  [
    unknown,
    {
      remoteSync: 'once';
      preserveExistingTx?: true;
      recordAttemptId?: string;
      retryLocalFailure?: true;
    }?,
  ]
>();
const mockGetEarnOrderDetail = jest.fn<
  Promise<{
    orderId: string;
    networkId: string;
    txId?: string;
    action?: string;
    status: 'created' | 'pending' | 'success' | 'failed';
  }>,
  [unknown]
>();
const mockReconcileEthena = jest.fn<Promise<boolean>, [unknown]>();
const mockUpdateOrderStatus = jest.fn<Promise<boolean>, [unknown]>();
const mockRiskAccepted = jest.fn<Promise<boolean>, [unknown]>();
const mockToastSuccess = jest.fn<void, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockShowError = jest.fn<void, [unknown]>();
const mockWaitFinality = jest.fn<
  Promise<EOnChainHistoryTxStatus | undefined>,
  [unknown]
>();
const mockEstimateFee = jest.fn<
  Promise<{ token?: { price?: string }; feeFiatValue: string }>,
  [unknown]
>();
const mockShowClaimAlert = jest.fn<
  void,
  [
    {
      claimTokenFiatValue: string;
      estFiatValue: string;
      onConfirm: () => Promise<void>;
    },
  ]
>();

jest.mock('@onekeyhq/components', () => ({
  Toast: {
    success: (params: unknown) => mockToastSuccess(params),
    message: jest.fn(),
    error: (params: unknown) => mockToastError(params),
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: mockNavigate }),
}));
jest.mock('./useEarnSignMessageWithoutVerify', () => ({
  useEarnSignMessageWithoutVerify: () => mockStakefishSign,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccount: (params: unknown) => mockGetAccount(params),
      getAccountAddressForApi: async (params: unknown) =>
        (await mockGetAccount(params)).address,
    },
    serviceDApp: {
      openSignMessageModal: (params: unknown) => mockSignMessage(params),
    },
    serviceStaking: {
      getEarnFunding: (scope: string) => mockGetFunding(scope),
      recoverEarnFundingDestination: (scope: string) =>
        mockRecoverWithdrawal(scope),
      changeEarnFunding: (scope: string, change: unknown) =>
        mockChangeFunding(scope, change),
      getStakingConfigs: (params: unknown) => mockGetConfig(params),
      buildLidoEthPermitMessageData: (params: unknown) =>
        mockBuildPermit(params),
      buildUnstakeTransaction: (params: IWithdrawBaseParams) =>
        mockBuildUnstake(params),
      buildClaimTransaction: (params: unknown) => mockBuildClaim(params),
      buildInternalDappTx: (params: unknown) => mockBuildInternal(params),
      unstakePush: (params: unknown) => mockUnstakePush(params),
      addEarnOrder: (
        params: unknown,
        options?: {
          remoteSync: 'once';
          preserveExistingTx?: true;
          recordAttemptId?: string;
          retryLocalFailure?: true;
        },
      ) =>
        options ? mockAddEarnOrder(params, options) : mockAddEarnOrder(params),
      getEarnOrderDetail: (params: unknown) => mockGetEarnOrderDetail(params),
      reconcileEthenaUnstakeOrder: (params: unknown) =>
        mockReconcileEthena(params),
      updateOrderStatusByTxId: (params: unknown) =>
        mockUpdateOrderStatus(params),
      estimateFee: (params: unknown) => mockEstimateFee(params),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { showToastOfError: (error: unknown) => mockShowError(error) },
}));
jest.mock('../components/EarnRiskWarningDialog', () => ({
  useEarnRiskWarningGate: () => mockRiskAccepted,
}));
jest.mock('../components/EstimateNetworkFee', () => ({
  useShowClaimEstimateGasAlert: () => mockShowClaimAlert,
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (params: unknown) => mockWaitFinality(params),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const account = { accountId: 'account-1', networkId: 'evm--1' };
const owner = '0x1111111111111111111111111111111111111111';
const tx = {
  from: owner,
  to: '0x2222222222222222222222222222222222222222',
  value: '0x0',
  data: '0x1234',
};
const params = {
  amount: '1.25',
  symbol: 'ETH',
  provider: 'lido',
  protocolVault: 'vault',
  inputTokenAddress: EthereumStETH,
  outputTokenAddress: 'output',
  withdrawAll: false,
  slippage: 0.5,
  effectiveApy: '2',
  stakingInfo: { label: EEarnLabels.Withdraw, protocol: 'Lido', tags: ['tag'] },
};

const lidoPermitDeadline = 4_102_444_800;
// The stETH permit the Earn service returns for the requested owner and amount.
function lidoPermitTypedData({
  permitOwner,
  amount,
  spender = EthereumStETHWithdrawalQueue,
}: {
  permitOwner: string;
  amount: string;
  spender?: string;
}) {
  return JSON.stringify({
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    domain: {
      name: 'Liquid staked Ether 2.0',
      version: '2',
      chainId: 1,
      verifyingContract: EthereumStETH,
    },
    primaryType: 'Permit',
    message: {
      owner: permitOwner,
      spender,
      value: new BigNumber(amount).shiftedBy(18).toFixed(),
      nonce: 0,
      deadline: lidoPermitDeadline,
    },
  });
}

function submittedData(
  finalizedPsbtHex?: string,
  transactionAccount = account,
): ISendTxOnSuccessData[] {
  return [
    {
      signedTx: {
        txid: 'withdraw-tx',
        rawTx: '0x',
        encodedTx: null,
        finalizedPsbtHex,
      },
      decodedTx: {
        ...transactionAccount,
        txid: 'withdraw-tx',
        status: EDecodedTxStatus.Pending,
        owner,
        signer: owner,
        nonce: 0,
        actions: [],
        extraInfo: null,
      },
    },
  ];
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('useUniversalWithdraw existing transaction behavior', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockRiskAccepted.mockResolvedValue(true);
    mockGetConfig.mockResolvedValue({});
    mockGetAccount.mockResolvedValue({ address: owner });
    mockBuildPermit.mockImplementation(async (request) => {
      const { amount, expectedAccountAddress } = request as {
        amount: string;
        expectedAccountAddress: string;
      };
      return {
        message: lidoPermitTypedData({
          permitOwner: expectedAccountAddress,
          amount,
        }),
        deadline: lidoPermitDeadline,
      };
    });
    mockSignMessage.mockResolvedValue('signature');
    mockStakefishSign.mockResolvedValue({
      signature: 'signed',
      message: 'message',
    });
    mockBuildUnstake.mockResolvedValue({ tx, orderId: 'order-1' });
    mockBuildInternal.mockResolvedValue(tx);
    mockNavigate.mockResolvedValue(undefined);
    mockUnstakePush.mockResolvedValue(undefined);
    mockAddEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    mockGetEarnOrderDetail.mockResolvedValue({
      orderId: 'order-1',
      networkId: account.networkId,
      txId: 'unstake-tx',
      status: 'pending',
    });
    mockUpdateOrderStatus.mockResolvedValue(true);
    mockWaitFinality.mockResolvedValue(EOnChainHistoryTxStatus.Success);
  });

  function createEthenaApprovalTestTask(
    resumeUnstake = false,
    signal?: AbortSignal,
    guards?: { isActionCurrent?: () => boolean; isSendCurrent?: () => boolean },
  ) {
    const hook = renderHook(() => useUniversalWithdraw(account));
    const provider = 'pendle';
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: { enabled: true, tokenAddress: '', displayProfit: true },
      useEthenaCooldown: true,
      resumeEthenaCooldownUnstake: resumeUnstake,
    });
    const onAsyncError = jest.fn();
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'ethena-account-guard',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await hook.result.current({
          ...params,
          provider,
          taskAccountAddress: owner,
          useEthenaCooldown: true,
          resumeEthenaCooldownUnstake: resumeUnstake,
          workflowHandoff,
          signal,
          ...guards,
        });
      },
      isCurrent: () => true,
      onAsyncError,
    });
    return { task, hook, onAsyncError };
  }

  it.each([false, true])(
    'binds the cooldown build to its captured account (resume=%s)',
    async (resume) => {
      const { task } = createEthenaApprovalTestTask(resume);
      const operation = task.run();
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      expect(mockBuildUnstake).toHaveBeenCalledWith(
        expect.objectContaining({ expectedAccountAddress: owner }),
      );
      task.cancel();
      await expect(operation).resolves.toBe(false);
    },
  );

  it.each([false, true])(
    'rejects an account change while cooldown is building (resume=%s)',
    async (resume) => {
      const pending = deferred<IStakeTxResponse>();
      mockBuildUnstake.mockReturnValueOnce(pending.promise);
      const { task } = createEthenaApprovalTestTask(resume);
      const operation = task.run();
      void operation.catch(() => undefined);
      await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
      mockGetAccount.mockResolvedValue({
        address: '0x3333333333333333333333333333333333333333',
      });
      pending.resolve({ tx, orderId: 'order-1' });
      await expect(operation).rejects.toThrow(
        'Task account changed before withdrawal',
      );
      expect(mockBuildInternal).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'rejects cooldown encoding for a different owner (resume=%s)',
    async (resume) => {
      mockBuildInternal.mockResolvedValueOnce({
        ...tx,
        from: '0x3333333333333333333333333333333333333333',
      });
      const { task } = createEthenaApprovalTestTask(resume);
      await expect(task.run()).rejects.toThrow(
        'Task account changed before withdrawal',
      );
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it('checks the cooldown account before send without marking a blocked swap as submitted', async () => {
    const { task, hook } = createEthenaApprovalTestTask();
    const operation = task.run();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    mockGetAccount.mockResolvedValue({
      address: '0x3333333333333333333333333333333333333333',
    });
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow('Task account changed before withdrawal');
    confirmation.onCancel?.();
    await expect(operation).resolves.toBe(false);
    mockGetAccount.mockResolvedValue({ address: owner });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    await expect(
      hook.result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
      }),
    ).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('does not encode cooldown transactions after the captured action expires during build', async () => {
    const pending = deferred<IStakeTxResponse>();
    mockBuildUnstake.mockReturnValueOnce(pending.promise);
    let current = true;
    const { task, onAsyncError } = createEthenaApprovalTestTask(
      false,
      undefined,
      {
        isActionCurrent: () => current,
      },
    );
    const operation = task.run();
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    pending.resolve({ tx, orderId: 'order-1' });
    const outcome = await Promise.race([
      operation,
      new Promise<'pending'>((resolve) =>
        setTimeout(() => resolve('pending'), 200),
      ),
    ]);
    expect(outcome).toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(onAsyncError).not.toHaveBeenCalled();
  });

  it('blocks cooldown send when its action expires during the account recheck', async () => {
    const pending = deferred<{ address: string }>();
    const recheckStarted = deferred<void>();
    let current = true;
    const { task } = createEthenaApprovalTestTask(false, undefined, {
      isSendCurrent: () => current,
    });
    const operation = task.run();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    mockGetAccount.mockImplementationOnce(() => {
      recheckStarted.resolve();
      return pending.promise;
    });
    const send = Promise.resolve().then(() => confirmation.onBeforeSend?.());
    await recheckStarted.promise;
    current = false;
    pending.resolve({ address: owner });
    // The form it belongs to moved on: the page closes instead of sending
    const closed = await send.then(
      () => undefined,
      (error: unknown) => error,
    );
    if (!(closed instanceof BeforeSendAbortError))
      throw new OneKeyLocalError('Expected the expired confirmation to close');
    expect(closed.onAbort()).toBe(true);
    await expect(operation).resolves.toBe(false);
  });

  it('settles an Ethena handoff when the page signal aborts and retains its late order', async () => {
    mockAddEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    const abort = new AbortController();
    const { task } = createEthenaApprovalTestTask(false, abort.signal);
    const operation = task.run();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    abort.abort();
    const outcome = await Promise.race([
      operation,
      new Promise<'pending'>((resolve) =>
        setTimeout(() => resolve('pending'), 200),
      ),
    ]);
    expect(outcome).toBe(false);
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'page-late',
      ...account,
      txid: 'late-swap',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'late-swap' }),
      expect.objectContaining({ remoteSync: 'once', preserveExistingTx: true }),
    );
  });

  it('removes the Ethena page abort listener when the composed flow finishes', async () => {
    const abort = new AbortController();
    const add = jest.spyOn(abort.signal, 'addEventListener');
    const remove = jest.spyOn(abort.signal, 'removeEventListener');
    mockNavigate.mockImplementation(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const { task } = createEthenaApprovalTestTask(false, abort.signal);
    await expect(task.run()).resolves.toBe(true);
    const listeners = add.mock.calls
      .filter(([type]) => type === 'abort')
      .map(([, listener]) => listener);
    expect(listeners).toHaveLength(1);
    expect(remove).toHaveBeenCalledWith('abort', listeners[0]);
  });

  it('reports a late Stakefish encoding error after its approval task aborts', async () => {
    const pending = deferred<IEncodedTx>();
    mockBuildInternal.mockReturnValueOnce(pending.promise);
    const hook = renderHook(() => useUniversalWithdraw(account));
    const provider = 'stakefish';
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: { enabled: true, tokenAddress: '', displayProfit: true },
    });
    const abort = new AbortController();
    const onAsyncError = jest.fn();
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'stakefish-late-encode',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await hook.result.current({
          ...params,
          provider,
          taskAccountAddress: owner,
          workflowHandoff,
          signal: abort.signal,
        });
      },
      isCurrent: () => !abort.signal.aborted,
      signal: abort.signal,
      onAsyncError,
    });
    const operation = task.run();
    await waitFor(() => expect(mockBuildInternal).toHaveBeenCalledTimes(1));
    abort.abort();
    await expect(operation).resolves.toBe(false);
    const failure = new OneKeyLocalError('late Stakefish encoding failure');
    pending.reject(failure);
    await waitFor(() => expect(onAsyncError).toHaveBeenCalledWith(failure));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'single', provider: 'pendle', lido: false, ethena: false },
    { name: 'lido', provider: 'lido', lido: true, ethena: false },
    { name: 'stakefish', provider: 'stakefish', lido: false, ethena: false },
    { name: 'pendle cooldown', provider: 'pendle', lido: false, ethena: true },
  ])(
    'registers the real $name hook steps in the approval task',
    async ({ provider, lido, ethena }) => {
      mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: lido });
      if (ethena) {
        mockNavigate.mockImplementation(async ({ onSuccess }) => {
          await onSuccess?.(submittedData());
        });
      }
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const identity = {
        ...account,
        accountAddress: owner,
        provider,
        action: 'withdraw' as const,
      };
      const plan = getUniversalWithdrawProtocolPlan({
        provider,
        config: {
          enabled: true,
          tokenAddress: '',
          displayProfit: true,
          unstakeWithSignMessage: lido,
        },
        useEthenaCooldown: ethena,
      });
      const task = createEarnWithdrawApprovalTask<
        string,
        IUniversalWithdrawPrepared,
        IUniversalWithdrawContext
      >({
        taskId: `hook-${provider}-${String(ethena)}`,
        identity,
        protocolSteps: plan.steps,
        initialContext: plan.initialContext,
        approval: {
          handoffOnSubmit: false,
          adapter: {
            prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
            confirm: async ({ onBeforeSend, onSubmitted }) => {
              onBeforeSend();
              onSubmitted('approval-tx');
              return { type: 'submitted' };
            },
            waitForFinalStatus: async () => 'success',
            verify: async () => true,
          },
        },
        allowanceCheck: async () => true,
        prepareBusiness: async (workflowHandoff) => {
          await result.current({
            ...params,
            provider,
            taskAccountAddress: owner,
            useEthenaCooldown: ethena,
            utm: { utmSource: 'campaign' },
            workflowHandoff,
          });
        },
        isCurrent: () => true,
        onAsyncError: jest.fn(),
      });
      await expect(task.run()).resolves.toBe(true);
      expect(task.getTask().steps.map(({ id }) => id)).toEqual([
        'approve',
        'allowance',
        'prepareBusiness',
        ...plan.steps.map(({ id }) => id),
      ]);
      if (provider === 'stakefish' || ethena) {
        expect(mockBuildUnstake.mock.calls.length).toBeGreaterThan(0);
        for (const [request] of mockBuildUnstake.mock.calls) {
          expect(request).toEqual(
            expect.objectContaining({ utmSource: 'campaign' }),
          );
        }
      }
      expect(mockNavigate).toHaveBeenCalledTimes(ethena ? 2 : 1);
      expect(mockSignMessage).toHaveBeenCalledTimes(lido ? 1 : 0);
    },
  );

  it('settles when a single withdrawal is cancelled before protocol preparation starts', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const provider = 'pendle';
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: { enabled: true, tokenAddress: '', displayProfit: true },
    });
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'cancel-before-single',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await result.current({
          ...params,
          provider,
          taskAccountAddress: owner,
          workflowHandoff,
        });
      },
      isCurrent: () => true,
      onAsyncError: jest.fn(),
    });
    const unsubscribe = task.subscribe(() => {
      const state = task.getTask();
      const step = state.steps[state.currentStepIndex];
      if (step?.id === 'withdraw' && step.status.type === 'ready')
        task.cancel();
    });
    const outcome = await Promise.race([
      task.run(),
      new Promise<'pending'>((resolve) =>
        setTimeout(() => resolve('pending'), 200),
      ),
    ]);
    unsubscribe();
    expect(outcome).toBe(false);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('records a verified late single-withdrawal broadcast in the original approval task', async () => {
    mockAddEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const provider = 'pendle';
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: { enabled: true, tokenAddress: '', displayProfit: true },
    });
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'late-single',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await result.current({
          ...params,
          provider,
          taskAccountAddress: owner,
          workflowHandoff,
        });
      },
      isCurrent: () => true,
      onAsyncError: jest.fn(),
    });
    await expect(task.run()).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    task.cancel();
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'late-request',
      ...account,
      txid: 'late-tx',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'late-tx' }),
      expect.objectContaining({ remoteSync: 'once', preserveExistingTx: true }),
    );
  });

  it('propagates a pending single withdrawal build error after the approval task aborts', async () => {
    const pending = deferred<IStakeTxResponse>();
    const started = deferred<void>();
    mockBuildUnstake.mockImplementationOnce(async () => {
      started.resolve();
      return pending.promise;
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const provider = 'pendle';
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: { enabled: true, tokenAddress: '', displayProfit: true },
    });
    const abort = new AbortController();
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'abort-pending-single',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await result.current({
          ...params,
          provider,
          taskAccountAddress: owner,
          workflowHandoff,
          signal: abort.signal,
        });
      },
      isCurrent: () => !abort.signal.aborted,
      signal: abort.signal,
      onAsyncError: jest.fn(),
    });
    const outcome = task.run();
    const failure = new OneKeyLocalError('late single build failed');
    void outcome.catch(() => undefined);
    await started.promise;
    abort.abort();
    pending.reject(failure);
    await expect(outcome).rejects.toBe(failure);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  function createSinglePageApprovalTask(
    pageSignal: AbortSignal,
    provider: 'pendle' | 'lido' | 'stakefish' = 'pendle',
    onFail?: (error: Error) => void,
    fullWithdrawal = false,
  ) {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const lido = provider === 'lido';
    if (lido) mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const identity = {
      ...account,
      accountAddress: owner,
      provider,
      action: 'withdraw' as const,
    };
    const plan = getUniversalWithdrawProtocolPlan({
      provider,
      config: {
        enabled: true,
        tokenAddress: '',
        displayProfit: true,
        unstakeWithSignMessage: lido,
      },
    });
    const task = createEarnWithdrawApprovalTask<
      string,
      IUniversalWithdrawPrepared,
      IUniversalWithdrawContext
    >({
      taskId: 'single-page-approval',
      identity,
      protocolSteps: plan.steps,
      initialContext: plan.initialContext,
      approval: {
        handoffOnSubmit: false,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: 'approve' }),
          confirm: async ({ onBeforeSend, onSubmitted }) => {
            onBeforeSend();
            onSubmitted('approval-tx');
            return { type: 'submitted' };
          },
          waitForFinalStatus: async () => 'success',
          verify: async () => true,
        },
      },
      allowanceCheck: async () => true,
      prepareBusiness: async (workflowHandoff) => {
        await result.current({
          ...params,
          provider,
          withdrawAll: fullWithdrawal,
          taskAccountAddress: owner,
          workflowHandoff,
          signal: pageSignal,
          onFail,
        });
      },
      isCurrent: () => true,
      onAsyncError: jest.fn(),
    });
    return { task };
  }

  it('composes Stakefish approval and full-withdrawal signing in the same task', async () => {
    const { task } = createSinglePageApprovalTask(
      new AbortController().signal,
      'stakefish',
      undefined,
      true,
    );
    await expect(task.run()).resolves.toBe(true);
    expect(mockStakefishSign).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: owner }),
    );
    expect(mockBuildUnstake).toHaveBeenCalledWith(
      expect.objectContaining({ signature: 'signed', message: 'message' }),
    );
    expect(task.getTask().steps.map(({ id }) => id)).toEqual([
      'approve',
      'allowance',
      'prepareBusiness',
      'signWithdrawal',
      'build',
      'withdraw',
    ]);
  });

  it('does not build a Stakefish withdrawal when its post-sign risk gate is rejected', async () => {
    mockRiskAccepted.mockResolvedValue(false);
    const { task } = createSinglePageApprovalTask(
      new AbortController().signal,
      'stakefish',
      undefined,
      true,
    );
    await expect(task.run()).resolves.toBe(false);
    expect(mockStakefishSign).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('invalidates the signing guard when the page aborts during the challenge', async () => {
    const challenge = deferred<void>();
    const guardValue = jest.fn();
    mockStakefishSign.mockImplementation(async ({ isCurrent }) => {
      await challenge.promise;
      guardValue(isCurrent?.());
      return { signature: 'signed', message: 'message' };
    });
    const page = new AbortController();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'stakefish',
      withdrawAll: true,
      signal: page.signal,
    });
    await waitFor(() => expect(mockStakefishSign).toHaveBeenCalledTimes(1));
    page.abort();
    challenge.resolve();
    await expect(operation).resolves.toBe(false);
    expect(guardValue).toHaveBeenCalledWith(false);
    expect(mockRiskAccepted).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  // STK-10: a Stakefish signature kept from a try that did not start is sent
  // again only while its provider expiry leaves more than a minute; one
  // without an expiry is used once
  it.each([
    ['still valid', String(Math.floor(Date.now() / 1000) + 3600), 1],
    ['about to expire', String(Math.floor(Date.now() / 1000) + 30), 2],
    ['without an expiry', undefined, 2],
  ])(
    'signs a Stakefish withdrawal again only when its kept signature is not reusable (%s)',
    async (_case, expiredAt, signs) => {
      mockStakefishSign.mockResolvedValue({
        signature: 'signed',
        message: 'message',
        expiredAt,
      });
      mockRiskAccepted.mockResolvedValueOnce(false);
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const stakefish = { ...params, provider: 'stakefish', withdrawAll: true };
      await expect(result.current(stakefish)).resolves.toBe(false);
      await expect(result.current(stakefish)).resolves.toBe(true);
      expect(mockStakefishSign).toHaveBeenCalledTimes(signs);
      expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    },
  );

  it('signs a Stakefish withdrawal again after its build failed', async () => {
    mockStakefishSign.mockResolvedValue({
      signature: 'signed',
      message: 'message',
      expiredAt: String(Math.floor(Date.now() / 1000) + 3600),
    });
    mockBuildUnstake.mockRejectedValueOnce(
      new OneKeyLocalError('signature refused'),
    );
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const stakefish = { ...params, provider: 'stakefish', withdrawAll: true };
    await expect(result.current(stakefish)).rejects.toThrow(
      'signature refused',
    );
    await expect(result.current(stakefish)).resolves.toBe(true);
    expect(mockStakefishSign).toHaveBeenCalledTimes(2);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('does not open the risk gate after a page abort during the post-sign account check', async () => {
    const accountCheck = deferred<{ address: string }>();
    mockGetAccount
      .mockResolvedValueOnce({ address: owner })
      .mockReturnValueOnce(accountCheck.promise);
    const page = new AbortController();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'stakefish',
      withdrawAll: true,
      signal: page.signal,
    });
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalledTimes(2));
    page.abort();
    accountCheck.resolve({ address: owner });
    await expect(operation).resolves.toBe(false);
    expect(mockRiskAccepted).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('treats a late account-check error as cancellation after the page aborts', async () => {
    const accountCheck = deferred<{ address: string }>();
    mockGetAccount
      .mockResolvedValueOnce({ address: owner })
      .mockReturnValueOnce(accountCheck.promise);
    const page = new AbortController();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'stakefish',
      withdrawAll: true,
      signal: page.signal,
    });
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalledTimes(2));
    page.abort();
    accountCheck.reject(new OneKeyLocalError('account lookup failed'));
    await expect(operation).resolves.toBe(false);
    expect(mockRiskAccepted).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('propagates the account-check error for a current Stakefish withdrawal', async () => {
    const error = new OneKeyLocalError('account lookup failed');
    mockGetAccount
      .mockResolvedValueOnce({ address: owner })
      .mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, provider: 'stakefish', withdrawAll: true }),
    ).rejects.toBe(error);
    expect(mockRiskAccepted).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('treats a late risk-check error as cancellation after the page aborts', async () => {
    const risk = deferred<boolean>();
    mockRiskAccepted.mockReturnValue(risk.promise);
    const page = new AbortController();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'stakefish',
      withdrawAll: true,
      signal: page.signal,
    });
    await waitFor(() => expect(mockRiskAccepted).toHaveBeenCalledTimes(1));
    page.abort();
    risk.reject(new OneKeyLocalError('risk check failed'));
    await expect(operation).resolves.toBe(false);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('does not hand off a single withdrawal when its page aborts during the pending build', async () => {
    const pending = deferred<IStakeTxResponse>();
    const buildStarted = deferred<void>();
    mockBuildUnstake.mockImplementationOnce(async () => {
      buildStarted.resolve();
      return pending.promise;
    });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    const outcome = task.run();
    await buildStarted.promise;
    pageAbort.abort();
    pending.resolve({ tx, orderId: 'order-1' });
    await expect(outcome).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not start a single build when the page aborts before preparation', async () => {
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    const unsubscribe = task.subscribe(() => {
      const state = task.getTask();
      const step = state.steps[state.currentStepIndex];
      if (step?.id === 'withdraw' && step.status.type === 'ready')
        pageAbort.abort();
    });
    await expect(task.run()).resolves.toBe(false);
    unsubscribe();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not open confirmation when the page aborts while single withdrawal encoding is pending', async () => {
    const pending = deferred<IEncodedTx>();
    const encodingStarted = deferred<void>();
    mockBuildInternal.mockImplementationOnce(async () => {
      encodingStarted.resolve();
      return pending.promise;
    });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    const outcome = task.run();
    await encodingStarted.promise;
    pageAbort.abort();
    pending.resolve(tx);
    await expect(outcome).resolves.toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('preserves a late single build error after only its page aborts', async () => {
    const pending = deferred<IStakeTxResponse>();
    const buildStarted = deferred<void>();
    mockBuildUnstake.mockImplementationOnce(async () => {
      buildStarted.resolve();
      return pending.promise;
    });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    const outcome = task.run();
    void outcome.catch(() => undefined);
    await buildStarted.promise;
    pageAbort.abort();
    const error = new OneKeyLocalError('late page build failure');
    pending.reject(error);
    await expect(outcome).rejects.toBe(error);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('settles a pending single confirmation navigation when only its page aborts', async () => {
    const navigation = deferred<void>();
    mockNavigate.mockReturnValueOnce(navigation.promise);
    const pageAbort = new AbortController();
    const add = jest.spyOn(pageAbort.signal, 'addEventListener');
    const remove = jest.spyOn(pageAbort.signal, 'removeEventListener');
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    const outcome = task.run();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    pageAbort.abort();
    await expect(outcome).resolves.toBe(false);
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow();
    const abortListener = add.mock.calls.find(
      ([type]) => type === 'abort',
    )?.[1];
    expect(remove).toHaveBeenCalledWith('abort', abortListener);
    navigation.resolve();
  });

  it('removes the page abort listener after single handoff and retains a late broadcast', async () => {
    mockAddEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    const pageAbort = new AbortController();
    const add = jest.spyOn(pageAbort.signal, 'addEventListener');
    const remove = jest.spyOn(pageAbort.signal, 'removeEventListener');
    const { task } = createSinglePageApprovalTask(pageAbort.signal);
    await expect(task.run()).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    const abortListener = add.mock.calls.find(
      ([type]) => type === 'abort',
    )?.[1];
    expect(remove).toHaveBeenCalledWith('abort', abortListener);
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    pageAbort.abort();
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'single-page-late',
      ...account,
      txid: 'single-page-late-tx',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        txId: 'single-page-late-tx',
      }),
      expect.objectContaining({ remoteSync: 'once', preserveExistingTx: true }),
    );
  });

  it('rejects an encoded Lido transaction for another owner in the approval workflow', async () => {
    mockBuildInternal.mockResolvedValueOnce({ ...tx, from: '0xother' });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal, 'lido');
    await expect(task.run()).rejects.toThrow(
      'Task account changed before withdrawal',
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps the Lido approval workflow retryable after a safe pre-send account failure', async () => {
    const page = new AbortController();
    const onFail = jest.fn();
    const { task } = createSinglePageApprovalTask(page.signal, 'lido', onFail);
    await expect(task.run()).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    const statusBefore = task
      .getTask()
      .steps.find((step) => step.id === 'unstake')?.status;
    const error = new OneKeyLocalError('account temporarily unavailable');
    mockGetAccount.mockRejectedValueOnce(error);
    await expect(confirmation.onBeforeSend?.()).rejects.toBe(error);
    (
      confirmation.onSafePreSendFail ??
      confirmation.onConfirmationFail ??
      confirmation.onFail
    )?.(error);
    expect(onFail).toHaveBeenCalledWith(error);
    expect(
      task.getTask().steps.find((step) => step.id === 'unstake')?.status,
    ).toEqual(statusBefore);
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    await confirmation.onSuccess?.(submittedData());
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(1));
    expect(
      task.getTask().steps.find((step) => step.id === 'unstake')?.status,
    ).toEqual(expect.objectContaining({ txid: 'withdraw-tx' }));
  });

  it('keeps encoded Lido transaction strings in the approval workflow', async () => {
    mockBuildInternal.mockResolvedValueOnce('encoded-transaction');
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal, 'lido');
    await expect(task.run()).resolves.toBe(true);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it.each(['lido', 'stakefish'] as const)(
    'settles %s confirmation navigation when only the page aborts',
    async (provider) => {
      const navigation = deferred<void>();
      mockNavigate.mockReturnValueOnce(navigation.promise);
      const pageAbort = new AbortController();
      const add = jest.spyOn(pageAbort.signal, 'addEventListener');
      const remove = jest.spyOn(pageAbort.signal, 'removeEventListener');
      const { task } = createSinglePageApprovalTask(pageAbort.signal, provider);
      const outcome = task.run();
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      pageAbort.abort();
      await expect(
        Promise.race([
          outcome,
          new Promise<'pending'>((resolve) =>
            setTimeout(() => resolve('pending'), 300),
          ),
        ]),
      ).resolves.toBe(false);
      const abortListener = add.mock.calls.find(
        ([type]) => type === 'abort',
      )?.[1];
      expect(remove).toHaveBeenCalledWith('abort', abortListener);
      navigation.resolve();
    },
  );

  it('does not encode a Stakefish withdrawal after only the page aborts during build', async () => {
    const pending = deferred<IStakeTxResponse>();
    const buildStarted = deferred<void>();
    mockBuildUnstake.mockImplementationOnce(async () => {
      buildStarted.resolve();
      return pending.promise;
    });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(
      pageAbort.signal,
      'stakefish',
    );
    const outcome = task.run();
    await buildStarted.promise;
    pageAbort.abort();
    pending.resolve({ tx, orderId: 'order-1' });
    await expect(outcome).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps a late Stakefish build error after only the page aborts', async () => {
    const pending = deferred<IStakeTxResponse>();
    const buildStarted = deferred<void>();
    mockBuildUnstake.mockImplementationOnce(async () => {
      buildStarted.resolve();
      return pending.promise;
    });
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(
      pageAbort.signal,
      'stakefish',
    );
    const outcome = task.run();
    void outcome.catch(() => undefined);
    await buildStarted.promise;
    pageAbort.abort();
    const error = new OneKeyLocalError('late Stakefish page build failure');
    pending.reject(error);
    await expect(outcome).rejects.toBe(error);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not build a Lido withdrawal after only the page aborts during signing', async () => {
    const signature = deferred<string>();
    mockSignMessage.mockReturnValueOnce(signature.promise);
    const pageAbort = new AbortController();
    const { task } = createSinglePageApprovalTask(pageAbort.signal, 'lido');
    const outcome = task.run();
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    pageAbort.abort();
    signature.resolve('signature');
    await expect(outcome).resolves.toBe(false);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each(['lido', 'stakefish'] as const)(
    'cleans up the %s page listener after handoff while retaining late order recording',
    async (provider) => {
      mockAddEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus: 'synced',
      });
      const pageAbort = new AbortController();
      const add = jest.spyOn(pageAbort.signal, 'addEventListener');
      const remove = jest.spyOn(pageAbort.signal, 'removeEventListener');
      const { task } = createSinglePageApprovalTask(pageAbort.signal, provider);
      await expect(task.run()).resolves.toBe(true);
      const confirmation = mockNavigate.mock.calls[0][0];
      const abortListener = add.mock.calls.find(
        ([type]) => type === 'abort',
      )?.[1];
      expect(remove).toHaveBeenCalledWith('abort', abortListener);
      await confirmation.onBeforeSend?.();
      confirmation.onCancel?.();
      pageAbort.abort();
      await confirmation.onLateBroadcastAccepted?.({
        uuid: `${provider}-late`,
        ...account,
        txid: `${provider}-late-tx`,
      });
      expect(mockAddEarnOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'order-1',
          txId: `${provider}-late-tx`,
        }),
        expect.objectContaining({
          remoteSync: 'once',
          preserveExistingTx: true,
        }),
      );
    },
  );

  it('does not register Pendle cooldown after its owner aborts while resolving the account', async () => {
    const pending = deferred<{ address: string }>();
    mockGetAccount.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const workflowHandoff = { register: jest.fn(async () => true) };
    const abort = new AbortController();
    const operation = result.current({
      ...params,
      provider: 'pendle',
      taskAccountAddress: owner,
      useEthenaCooldown: true,
      workflowHandoff,
      signal: abort.signal,
    });
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalledTimes(1));
    abort.abort();
    pending.resolve({ address: owner });
    await expect(operation).resolves.toBe(false);
    expect(workflowHandoff.register).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('fails closed before a Babylon approval workflow can create another task', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const workflowHandoff = { register: jest.fn(async () => true) };
    await expect(
      result.current({
        ...params,
        provider: 'babylon',
        taskAccountAddress: owner,
        workflowHandoff,
      }),
    ).rejects.toThrow('Unsupported withdrawal approval workflow');
    expect(workflowHandoff.register).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('binds a single withdrawal build to the displayed account address', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: owner }),
    );
  });

  it('rejects a single withdrawal transaction encoded for another owner', async () => {
    mockBuildInternal.mockResolvedValueOnce({
      ...tx,
      from: '0x3333333333333333333333333333333333333333',
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).rejects.toThrow('Task account changed before withdrawal');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps single withdrawal transactions without a from field', async () => {
    // VaultBase forwards the Lido server shape, whose from field is optional.
    mockBuildInternal.mockResolvedValueOnce({
      to: tx.to,
      value: tx.value,
      data: tx.data,
    } as IEncodedTx);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('rejects a single withdrawal send after the account address changes', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    mockGetAccount.mockResolvedValueOnce({
      address: '0x3333333333333333333333333333333333333333',
    });
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow('Task account changed before withdrawal');
  });

  it('freezes the backend withdrawal account when no displayed address is supplied', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current(params)).resolves.toBe(true);
    mockGetAccount.mockResolvedValueOnce({ address: '0xother' });
    await expect(
      mockNavigate.mock.calls[0][0].onBeforeSend?.(),
    ).rejects.toThrow('Task account changed before withdrawal');
  });

  it('records a single withdrawal and notifies it when an account read after the send fails', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await result.current({ ...params, onSuccess });
    mockGetAccount.mockRejectedValue(new Error('network down'));
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not start withdrawal after the risk gate is rejected', async () => {
    mockRiskAccepted.mockResolvedValue(false);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current(params)).resolves.toBe(false);
    expect(mockGetConfig).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('leaves a single withdrawal confirmation open for another attempt after a failed one', async () => {
    const sending = { unsignedTxs: [{ encodedTx: tx, uuid: 'same-uuid' }] };
    mockChangeFunding
      .mockResolvedValueOnce({ applied: true, funding: { status: 'unknown' } })
      .mockResolvedValueOnce({
        applied: true,
        funding: { status: 'submitted', txId: 'withdraw-tx' },
      })
      .mockResolvedValueOnce({ applied: true, funding: null });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.(sending);
    confirmation.onConfirmationFail?.(new OneKeyLocalError('timeout'));
    await expect(
      confirmation.onBeforeSend?.({
        unsignedTxs: [{ encodedTx: tx, uuid: 'different' }],
      }),
    ).rejects.toThrow('Invalid withdrawal confirmation');
    await confirmation.onBeforeSend?.(sending);
    confirmation.onSafePreSendFail?.(new OneKeyLocalError('wrong password'));
    await confirmation.onBeforeSend?.(sending);
    await confirmation.onSuccess?.(submittedData());
    expect(
      mockChangeFunding.mock.calls.map(([, change]) => change),
    ).toMatchObject([
      { type: 'claim' },
      { type: 'submitted', txId: 'withdraw-tx' },
      { type: 'clear' },
    ]);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('keeps an ambiguous withdrawal held when the position reopens in another hook', async () => {
    const pending = {
      status: 'unknown',
      destinationRecovery: {
        ...account,
        accountAddress: owner,
        uuid: 'withdraw-1',
      },
    };
    mockGetFunding.mockResolvedValueOnce(null).mockResolvedValue(pending);
    mockRecoverWithdrawal.mockResolvedValue(pending);
    mockChangeFunding.mockResolvedValueOnce({
      applied: true,
      funding: pending,
    });
    const first = renderHook(() => useUniversalWithdraw(account));
    await first.result.current({ ...params, taskAccountAddress: owner });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.({
      unsignedTxs: [{ encodedTx: tx, uuid: 'withdraw-1' }],
    });
    const scope = mockGetFunding.mock.calls[0][0];
    expect(mockChangeFunding).toHaveBeenCalledWith(
      scope,
      expect.objectContaining({
        type: 'claim',
        destinationRecovery: pending.destinationRecovery,
      }),
    );
    confirmation.onConfirmationFail?.(new OneKeyLocalError('timeout'));
    confirmation.onCancel?.();
    first.unmount();
    const next = renderHook(() => useUniversalWithdraw(account));
    await expect(
      next.result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(false);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockRecoverWithdrawal).toHaveBeenCalledWith(scope);
    mockRecoverWithdrawal.mockResolvedValue({
      ...pending,
      status: 'submitted',
      txId: 'withdraw-tx',
    });
    mockChangeFunding.mockResolvedValue({ applied: true, funding: null });
    await expect(next.result.current(params)).resolves.toBe(false);
    expect(mockChangeFunding).toHaveBeenCalledWith(scope, {
      type: 'clear',
      status: 'submitted',
      txId: 'withdraw-tx',
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    mockGetFunding.mockResolvedValue(null);
    await expect(next.result.current(params)).resolves.toBe(true);
  });

  it('starts a single withdrawal again after its confirmation closed with nothing sent', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    const first = mockNavigate.mock.calls[0][0];
    mockChangeFunding
      .mockResolvedValueOnce({ applied: true, funding: { status: 'unknown' } })
      .mockResolvedValueOnce({ applied: true, funding: null });
    await first.onBeforeSend?.({
      unsignedTxs: [{ encodedTx: tx, uuid: 'safe' }],
    });
    first.onSafePreSendFail?.(new OneKeyLocalError('wrong password'));
    first.onCancel?.();
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockChangeFunding).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ type: 'cancelled' }),
    );
  });

  it('continues the Ethena unstake without waiting when the swap has no transaction id', async () => {
    const data = submittedData();
    data[0].signedTx.txid = '';
    data[0].decodedTx.txid = '';
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(data);
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const onEthenaCooldownUnstakeReady = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady,
    };
    await expect(result.current(ethena)).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockWaitFinality).not.toHaveBeenCalled();
    expect(onEthenaCooldownUnstakeReady).toHaveBeenCalledTimes(1);
  });

  it('picks a sent Ethena swap up for the same withdrawal only', async () => {
    const data = submittedData();
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(data);
    });
    const cancelNext = () =>
      mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
        onCancel?.();
      });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      identity: 'request-a',
      useEthenaCooldown: true,
    };
    // Sent, its result not known yet
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    // The same withdrawal asks about that swap instead of sending another
    await expect(result.current(ethena)).resolves.toBe(false);
    await expect(
      result.current({
        ...ethena,
        protocolVault: 'VAULT',
        inputTokenAddress: EthereumStETH.toLowerCase(),
      }),
    ).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    // Another request or another output token is another withdrawal
    cancelNext();
    await expect(
      result.current({ ...ethena, identity: 'request-b' }),
    ).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    cancelNext();
    await expect(
      result.current({ ...ethena, outputTokenAddress: 'other-output' }),
    ).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
    // So is another amount: it starts from its own swap, held by nothing
    cancelNext();
    await expect(result.current({ ...ethena, amount: '3' })).resolves.toBe(
      false,
    );
    expect(mockBuildUnstake).toHaveBeenCalledTimes(4);
  });

  it('keeps a sent Ethena swap to its own account and forgets it on remount', async () => {
    const data = submittedData();
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(data);
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    const { result, rerender, unmount } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useUniversalWithdraw({ accountId, networkId: account.networkId }),
      { initialProps: { accountId: account.accountId } },
    );
    await expect(result.current(ethena)).resolves.toBe(false);
    rerender({ accountId: 'account-2' });
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    rerender({ accountId: account.accountId });
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    unmount();
    const remounted = renderHook(() => useUniversalWithdraw(account));
    await expect(remounted.result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
  });

  it('keeps same-account Ethena recovery scoped to the verified wallet address', async () => {
    const other = '0x2222222222222222222222222222222222222222';
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      taskAccountAddress: owner,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    mockGetAccount.mockResolvedValue({ address: other });
    await expect(
      result.current({ ...ethena, taskAccountAddress: other }),
    ).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    mockGetAccount.mockResolvedValue({ address: owner.toUpperCase() });
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('rejects stale Ethena wallet addresses before building a withdrawal', async () => {
    mockGetAccount.mockResolvedValue({
      address: '0x2222222222222222222222222222222222222222',
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        taskAccountAddress: owner,
      }),
    ).rejects.toThrow('Task account changed before withdrawal');
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('waits for the decoded transaction id if the signed id is empty', async () => {
    const data = submittedData();
    data[0].signedTx.txid = '';
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(data);
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
      }),
    ).resolves.toBe(true);
    expect(mockWaitFinality).toHaveBeenCalledWith(
      expect.objectContaining({ txid: 'withdraw-tx' }),
    );
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
  });

  it('records the Ethena swap and keeps the flow started when the second confirmation is cancelled', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const onEthenaCooldownUnstakeReady = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onEthenaCooldownUnstakeReady,
      }),
    ).resolves.toBe(true);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(mockWaitFinality).toHaveBeenCalledTimes(1);
    expect(onEthenaCooldownUnstakeReady).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('records both Ethena transactions and completes the second handoff', async () => {
    mockNavigate.mockImplementation(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const onStepChange = jest.fn<void, [number]>();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onStepChange,
        onSuccess,
      }),
    ).resolves.toBe(true);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onStepChange.mock.calls.map(([step]) => step)).toEqual([2, 3]);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(2);
  });

  it('does not build the second Ethena transaction before the first settles', async () => {
    const finality = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitFinality.mockReturnValue(finality.promise);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
    });
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(1));
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    finality.resolve(EOnChainHistoryTxStatus.Success);
    await expect(operation).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('does not continue the Ethena task when its owner aborts during settlement', async () => {
    const finality = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitFinality.mockReturnValue(finality.promise);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const abort = new AbortController();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      signal: abort.signal,
    });
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(1));
    abort.abort();
    finality.resolve(EOnChainHistoryTxStatus.Success);
    await expect(operation).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
  });

  it.each([EOnChainHistoryTxStatus.Success, EOnChainHistoryTxStatus.Failed])(
    'does not update an expired Ethena page after finality returns %s',
    async (status) => {
      let current = true;
      const finality = deferred<EOnChainHistoryTxStatus | undefined>();
      mockWaitFinality.mockReturnValue(finality.promise);
      mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
        await onSuccess?.(submittedData());
      });
      const onReady = jest.fn();
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const operation = result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        isActionCurrent: () => current,
        onEthenaCooldownUnstakeReady: onReady,
      });
      await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(1));
      current = false;
      finality.resolve(status);
      await expect(operation).resolves.toBe(false);
      expect(onReady).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    },
  );

  it('does not navigate when the Ethena action expires during construction', async () => {
    let current = true;
    const building = deferred<IStakeTxResponse>();
    mockBuildUnstake.mockReturnValueOnce(building.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    building.resolve({ tx, orderId: 'order-1' });
    await expect(operation).resolves.toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('closes an expired Ethena confirmation and lets the withdrawal start again', async () => {
    let current = true;
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend }) => {
      await onBeforeSend?.();
      current = false;
      const closed = await Promise.resolve()
        .then(() => onBeforeSend?.())
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      if (!(closed instanceof BeforeSendAbortError))
        throw new OneKeyLocalError(
          'Expected the expired confirmation to close',
        );
      expect(closed.onAbort()).toBe(true);
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      isSendCurrent: () => current,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    current = true;
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('allows Ethena to retry after signing is cancelled before broadcasting', async () => {
    mockNavigate.mockImplementationOnce(
      async ({ onBeforeSend, onSafePreSendFail, onCancel }) => {
        await onBeforeSend?.();
        onSafePreSendFail?.(new Error('local signing cancelled'));
        // The page stays open on the failure: closing it ends the attempt
        onCancel?.();
      },
    );
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(false);
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockWaitFinality).not.toHaveBeenCalled();
  });

  it('does not replay an Ethena swap with an unknown final status', async () => {
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(false);
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
  });

  // STK-08: only a swap the chain failed reports failure; one that has not
  // settled yet says it may have gone out and resumes on the next Withdraw
  it.each([
    [
      undefined,
      ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
    ],
    [
      EOnChainHistoryTxStatus.Pending,
      ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
    ],
    [EOnChainHistoryTxStatus.Failed, ETranslations.global_failed],
  ])(
    'tells an Ethena swap that ended %p apart from a failed one',
    async (status, title) => {
      mockWaitFinality.mockResolvedValueOnce(status);
      mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
        await onSuccess?.(submittedData());
      });
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
      await expect(result.current(ethena)).resolves.toBe(false);
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(mockToastError).toHaveBeenCalledWith({ title });
    },
  );

  it('rechecks the original Ethena swap and resumes only the cooldown transaction', async () => {
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockWaitFinality).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txid: 'withdraw-tx',
        expectedAccountAddress: owner,
        maxAttempts: 1,
      }),
    );
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockBuildUnstake.mock.calls[1][0]).toEqual(
      expect.objectContaining({ useEthenaCooldown: true }),
    );
  });

  it('releases an Ethena swap only after the original transaction fails', async () => {
    mockWaitFinality
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(EOnChainHistoryTxStatus.Failed);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(false);
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('uses a verified late Ethena swap hash for rechecking without replaying it', async () => {
    mockAddEarnOrder.mockResolvedValueOnce({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    await mockNavigate.mock.calls[0][0].onLateBroadcastAccepted?.({
      uuid: 'swap-request',
      ...account,
      txid: 'late-swap',
    });
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockWaitFinality).toHaveBeenCalledWith(
      expect.objectContaining({ txid: 'late-swap', maxAttempts: 1 }),
    );
    expect(ready).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
  });

  // An RPC error or a wrong password fails the attempt: the page stays open
  // and its next Confirm sends, with no "maybe already submitted" in between
  it('sends the Ethena swap on a second Confirm after a failed attempt', async () => {
    const failure = new OneKeyLocalError('rpc error');
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(
      async ({ onBeforeSend, onConfirmationFail, onSuccess }) => {
        await onBeforeSend?.();
        onConfirmationFail?.(failure);
        expect(mockToastError).not.toHaveBeenCalled();
        await onBeforeSend?.();
        await onSuccess?.(submittedData());
      },
    );
    const onFail = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onFail,
      }),
    ).resolves.toBe(false);
    expect(onFail).toHaveBeenCalledWith(failure);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
  });

  it('recovers an Ethena swap from a hash that arrives after its confirmation closed', async () => {
    mockNavigate.mockImplementationOnce(
      async ({ onBeforeSend, onConfirmationFail, onCancel }) => {
        await onBeforeSend?.();
        onConfirmationFail?.(new OneKeyLocalError('timeout'));
        onCancel?.();
      },
    );
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
    await mockNavigate.mock.calls[0][0].onLateBroadcastAccepted?.({
      uuid: 'swap-request',
      ...account,
      txid: 'late-swap',
    });
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockWaitFinality).toHaveBeenCalledWith(
      expect.objectContaining({ txid: 'late-swap', maxAttempts: 1 }),
    );
    expect(ready).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
  });

  it('does not start a second Ethena recovery while the original swap is still being checked', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitFinality.mockReturnValueOnce(pending.promise);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    const first = result.current(ethena);
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(1));
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockWaitFinality).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(ready).not.toHaveBeenCalled();
    pending.resolve(undefined);
    await expect(first).resolves.toBe(false);
  });

  it('keeps the Ethena swap locked during the final account recheck', async () => {
    const accountCheck = deferred<{ address: string }>();
    mockWaitFinality.mockImplementationOnce(async () => {
      mockGetAccount.mockReturnValueOnce(accountCheck.promise);
      return EOnChainHistoryTxStatus.Success;
    });
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    const first = result.current(ethena);
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(1));
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockWaitFinality).toHaveBeenCalledTimes(1);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    accountCheck.resolve({ address: owner });
    await expect(first).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
  });

  it('allows rechecking the original Ethena swap after an account lookup error', async () => {
    mockWaitFinality.mockImplementationOnce(async () => {
      mockGetAccount.mockRejectedValueOnce(new Error('account lookup failed'));
      return EOnChainHistoryTxStatus.Success;
    });
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    await expect(result.current(ethena)).rejects.toThrow(
      'account lookup failed',
    );
    await expect(result.current(ethena)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('does not update an old Ethena recovery after another intent starts', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitFinality
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(pending.promise);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const ready = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      identity: 'first',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeReady: ready,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    const recovery = result.current(ethena);
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(2));
    await expect(
      result.current({ ...ethena, identity: 'second' }),
    ).resolves.toBe(false);
    pending.resolve(EOnChainHistoryTxStatus.Success);
    await expect(recovery).resolves.toBe(false);
    expect(ready).not.toHaveBeenCalled();
  });

  it('allows only one recovered Ethena cooldown confirmation and permits retry after safe cancellation', async () => {
    mockWaitFinality.mockResolvedValueOnce(undefined);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(false);
    await expect(result.current(ethena)).resolves.toBe(false);
    const resume = { ...ethena, resumeEthenaCooldownUnstake: true };
    const first = result.current(resume);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await expect(result.current(resume)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    const confirmation = mockNavigate.mock.calls[1][0];
    await confirmation.onBeforeSend?.();
    confirmation.onSafePreSendFail?.(new Error('signing cancelled'));
    // The page stays open on its Confirm, so another resume still waits
    await expect(result.current(resume)).resolves.toBe(false);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    confirmation.onCancel?.();
    await expect(first).resolves.toBe(true);
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    await expect(result.current(resume)).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
  });

  it('sends the Ethena unstake again after its confirmation closed with no hash', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      await onSuccess?.(submittedData());
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(true);
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
    expect(mockNavigate).toHaveBeenCalledTimes(3);
  });

  it('retains the submitted unstake hash when recording its order fails', async () => {
    mockAddEarnOrder
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('order storage failed'));
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      const data = submittedData();
      data[0].signedTx.txid = 'unstake-tx';
      data[0].decodedTx.txid = 'unstake-tx';
      await onSuccess?.(data);
    });
    const completed = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeCompleted: completed,
    };
    await expect(result.current(ethena)).rejects.toThrow(
      'order storage failed',
    );
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(false);
    expect(mockWaitFinality).toHaveBeenLastCalledWith(
      expect.objectContaining({ txid: 'unstake-tx', maxAttempts: 1 }),
    );
    expect(completed).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('repairs the unstake order after a confirmed local recording failure', async () => {
    mockBuildUnstake
      .mockResolvedValueOnce({ tx, orderId: 'swap-order' })
      .mockResolvedValueOnce({ tx, orderId: 'unstake-order' });
    mockAddEarnOrder
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockResolvedValueOnce({ localStatus: 'saved', remoteStatus: 'synced' });
    mockGetEarnOrderDetail.mockResolvedValue({
      orderId: 'unstake-order',
      networkId: account.networkId,
      txId: 'unstake-tx',
      status: 'success',
    });
    mockUpdateOrderStatus.mockResolvedValue(true);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      const data = submittedData();
      data[0].signedTx.txid = 'unstake-tx';
      data[0].decodedTx.txid = 'unstake-tx';
      await onSuccess?.(data);
    });
    const completed = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeCompleted: completed,
    };

    await expect(result.current(ethena)).rejects.toThrow();
    expect(completed).not.toHaveBeenCalled();
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(false);
    expect(mockAddEarnOrder).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderId: 'unstake-order',
        txId: 'unstake-tx',
        networkId: account.networkId,
        status: EDecodedTxStatus.Confirmed,
      }),
      expect.objectContaining({ remoteSync: 'once' }),
    );
    expect(mockUpdateOrderStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        currentTxId: 'unstake-tx',
        expectedOrderId: 'unstake-order',
        expectedRecordAttemptId:
          mockAddEarnOrder.mock.calls.at(-1)?.[1]?.recordAttemptId,
      }),
    );
    expect(completed).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('completes the withdrawal when the unstake order is saved locally with a failed first server report and still reconciles without another signature (OK-69678)', async () => {
    mockAddEarnOrder.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    mockGetEarnOrderDetail.mockResolvedValue({
      orderId: 'order-1',
      networkId: account.networkId,
      status: 'created',
      action: 'unstake',
    });
    mockReconcileEthena.mockResolvedValueOnce(true);
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      const data = submittedData();
      data[0].signedTx.txid = 'unstake-tx';
      data[0].decodedTx.txid = 'unstake-tx';
      await onSuccess?.(data);
    });
    const completed = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onEthenaCooldownUnstakeCompleted: completed,
      onSuccess,
    };

    await expect(result.current(ethena)).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
    await result.current({ ...ethena, resumeEthenaCooldownUnstake: true });
    expect(mockReconcileEthena).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        txId: 'unstake-tx',
        status: EDecodedTxStatus.Confirmed,
      }),
    );
    expect(completed).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, 'different-tx'])(
    'completes a pending-sync Ethena unstake without error and does not resend when the remote transaction is %s (OK-69678)',
    async (remoteTxId) => {
      mockAddEarnOrder.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
        localStatus: 'saved',
        remoteStatus: 'pending',
      });
      mockGetEarnOrderDetail.mockResolvedValue({
        orderId: 'order-1',
        networkId: account.networkId,
        txId: remoteTxId,
        status: 'pending',
      });
      mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
        await onSuccess?.(submittedData());
      });
      mockNavigate.mockImplementationOnce(
        async ({ onBeforeSend, onSuccess }) => {
          await onBeforeSend?.();
          const data = submittedData();
          data[0].signedTx.txid = 'unstake-tx';
          data[0].decodedTx.txid = 'unstake-tx';
          await onSuccess?.(data);
        },
      );
      const completed = jest.fn();
      const onSuccess = jest.fn();
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const ethena = {
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onEthenaCooldownUnstakeCompleted: completed,
        onSuccess,
      };

      await expect(result.current(ethena)).resolves.toBe(true);
      expect(onSuccess).toHaveBeenCalledTimes(1);
      await result.current({ ...ethena, resumeEthenaCooldownUnstake: true });
      await result.current({ ...ethena, resumeEthenaCooldownUnstake: true });
      expect(mockAddEarnOrder).toHaveBeenCalledTimes(2);
      expect(mockNavigate).toHaveBeenCalledTimes(2);
      expect(completed).not.toHaveBeenCalled();
      expect(mockUpdateOrderStatus).not.toHaveBeenCalled();
    },
  );

  it('marks Ethena unstake as non-queued when sUSDe cooldownDuration is 0 and encodes ERC-4626 withdraw (OK-69678)', async () => {
    mockBuildUnstake
      .mockResolvedValueOnce({ tx, orderId: 'swap-order' })
      .mockResolvedValueOnce({
        tx: { ...tx, data: '0xb460af94000000000000000000000000' },
        orderId: 'unstake-order',
      });
    mockNavigate.mockImplementation(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onSuccess,
      }),
    ).resolves.toBe(true);
    expect(onSuccess).toHaveBeenCalledWith(expect.any(Array), {
      isQueued: false,
    });
  });

  it('shares an in-flight order recording between normal and late unstake callbacks', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[1][0];
    const pending = deferred<{
      localStatus: 'saved';
      remoteStatus: 'synced';
    }>();
    mockAddEarnOrder.mockReturnValueOnce(pending.promise);
    const late = confirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'late-unstake',
      txid: 'unstake-tx',
    });
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(2));
    const data = submittedData();
    data[0].signedTx.txid = 'unstake-tx';
    data[0].decodedTx.txid = 'unstake-tx';
    const normal = confirmation.onSuccess?.(data);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(2);
    pending.resolve({ localStatus: 'saved', remoteStatus: 'synced' });
    await Promise.all([late, normal]);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(2);
  });

  it('does not finish recovery after its action becomes stale during order lookup', async () => {
    mockAddEarnOrder
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockResolvedValueOnce({ localStatus: 'saved', remoteStatus: 'synced' });
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      const data = submittedData();
      data[0].signedTx.txid = 'unstake-tx';
      data[0].decodedTx.txid = 'unstake-tx';
      await onSuccess?.(data);
    });
    const pending = deferred<{
      orderId: string;
      networkId: string;
      txId?: string;
      status: 'created' | 'pending' | 'success' | 'failed';
    }>();
    mockGetEarnOrderDetail.mockReturnValueOnce(pending.promise);
    let current = true;
    const completed = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      isActionCurrent: () => current,
      onEthenaCooldownUnstakeCompleted: completed,
    };
    await expect(result.current(ethena)).rejects.toThrow();
    const recovery = result.current({
      ...ethena,
      resumeEthenaCooldownUnstake: true,
    });
    await waitFor(() => expect(mockGetEarnOrderDetail).toHaveBeenCalled());
    current = false;
    pending.resolve({
      orderId: 'order-1',
      networkId: account.networkId,
      txId: 'unstake-tx',
      status: 'success',
    });
    await expect(recovery).resolves.toBe(false);
    expect(completed).not.toHaveBeenCalled();
    expect(mockUpdateOrderStatus).not.toHaveBeenCalled();
  });

  it('records a new unstake after the prior unstake is confirmed failed', async () => {
    mockBuildUnstake
      .mockResolvedValueOnce({ tx, orderId: 'swap-order' })
      .mockResolvedValueOnce({ tx, orderId: 'old-order' })
      .mockResolvedValueOnce({ tx, orderId: 'new-order' });
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(true);
    const oldConfirmation = mockNavigate.mock.calls[1][0];
    await oldConfirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'old-unstake',
      txid: 'old-tx',
    });
    mockWaitFinality.mockResolvedValueOnce(EOnChainHistoryTxStatus.Failed);
    mockGetEarnOrderDetail.mockResolvedValueOnce({
      orderId: 'old-order',
      networkId: account.networkId,
      txId: 'old-tx',
      status: 'failed',
    });
    const allowNewSend = deferred<void>();
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await allowNewSend.promise;
      await onBeforeSend?.();
      const data = submittedData();
      data[0].signedTx.txid = 'new-tx';
      data[0].decodedTx.txid = 'new-tx';
      await onSuccess?.(data);
    });

    const recovery = result.current({
      ...ethena,
      resumeEthenaCooldownUnstake: true,
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
    await oldConfirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'old-unstake',
      txid: 'old-tx',
    });
    allowNewSend.resolve();
    await recovery;
    expect(mockAddEarnOrder).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderId: 'new-order', txId: 'new-tx' }),
      expect.objectContaining({ remoteSync: 'once' }),
    );
    await oldConfirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'old-unstake',
      txid: 'old-tx',
    });
    expect(mockNavigate).toHaveBeenCalledTimes(3);
  });

  it.each([
    [EOnChainHistoryTxStatus.Success, false],
    [EOnChainHistoryTxStatus.Failed, true],
    [undefined, false],
  ])(
    'rechecks the late unstake hash before recovery (status %s)',
    async (status, retries) => {
      mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
        await onSuccess?.(submittedData());
      });
      mockNavigate.mockImplementationOnce(
        async ({ onBeforeSend, onCancel }) => {
          await onBeforeSend?.();
          onCancel?.();
        },
      );
      const completed = jest.fn();
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const ethena = {
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onEthenaCooldownUnstakeCompleted: completed,
      };
      await expect(result.current(ethena)).resolves.toBe(true);
      await mockNavigate.mock.calls[1][0].onLateBroadcastAccepted?.({
        ...account,
        uuid: 'late-unstake',
        txid: 'unstake-tx',
      });
      mockWaitFinality.mockResolvedValueOnce(status);
      mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
      await result.current({ ...ethena, resumeEthenaCooldownUnstake: true });
      expect(mockWaitFinality).toHaveBeenLastCalledWith(
        expect.objectContaining({ txid: 'unstake-tx', maxAttempts: 1 }),
      );
      expect(mockNavigate).toHaveBeenCalledTimes(retries ? 3 : 2);
      expect(completed).toHaveBeenCalledTimes(
        status === EOnChainHistoryTxStatus.Success ? 1 : 0,
      );
    },
  );

  it('follows the first hash of a late Ethena unstake and ignores a second', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await result.current(ethena);
    const confirmation = mockNavigate.mock.calls[1][0];
    await confirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'late-1',
      txid: 'unstake-1',
    });
    await confirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'late-2',
      txid: 'unstake-2',
    });
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(false);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockWaitFinality).toHaveBeenLastCalledWith(
      expect.objectContaining({ txid: 'unstake-1', maxAttempts: 1 }),
    );
  });

  it('does not retry an unstake if a conflicting hash arrives during finality lookup', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await result.current(ethena);
    const confirmation = mockNavigate.mock.calls[1][0];
    await confirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'late-1',
      txid: 'unstake-1',
    });
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitFinality.mockReturnValueOnce(pending.promise);
    const retry = result.current({
      ...ethena,
      resumeEthenaCooldownUnstake: true,
    });
    await waitFor(() => expect(mockWaitFinality).toHaveBeenCalledTimes(2));
    await confirmation.onLateBroadcastAccepted?.({
      ...account,
      uuid: 'late-2',
      txid: 'unstake-2',
    });
    pending.resolve(EOnChainHistoryTxStatus.Failed);
    await expect(retry).resolves.toBe(false);
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('releases a normal Ethena cooldown after closing a failed precheck', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(
      async ({ onSafePreSendFail, onCancel }) => {
        onSafePreSendFail?.(new Error('precheck failed'));
        onCancel?.();
      },
    );
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => onCancel?.());
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(true);
    await expect(
      result.current({ ...ethena, resumeEthenaCooldownUnstake: true }),
    ).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
  });

  it('does not hold the Ethena unstake when its send reports no hash', async () => {
    mockNavigate.mockImplementationOnce(async ({ onSuccess }) => {
      await onSuccess?.(submittedData());
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onSuccess }) => {
      await onBeforeSend?.();
      const sent = submittedData();
      sent[0].signedTx.txid = '';
      sent[0].decodedTx.txid = '';
      await onSuccess?.(sent);
    });
    mockNavigate.mockImplementationOnce(async ({ onCancel }) => {
      onCancel?.();
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    await expect(result.current(ethena)).resolves.toBe(true);
    await result.current({ ...ethena, resumeEthenaCooldownUnstake: true });
    // Nothing held it: the unstake went to a confirmation again
    expect(mockBuildUnstake).toHaveBeenCalledTimes(3);
    expect(mockNavigate).toHaveBeenCalledTimes(3);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('propagates a failing Ethena error callback without leaving the task pending', async () => {
    mockNavigate.mockImplementationOnce(async ({ onFail }) => {
      onFail?.(new Error('confirmation failed'));
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        onFail: () => {
          throw new OneKeyLocalError('callback failed');
        },
      }),
    ).rejects.toThrow('callback failed');
  });

  it('allows only one concurrent Ethena confirmation to begin sending', async () => {
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = { ...params, provider: 'pendle', useEthenaCooldown: true };
    const first = result.current(ethena);
    const second = result.current(ethena);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const firstConfirm = mockNavigate.mock.calls[0][0];
    await expect(second).resolves.toBe(false);
    await expect(firstConfirm.onBeforeSend?.()).resolves.toBeUndefined();
    firstConfirm.onCancel?.();
    await expect(first).resolves.toBe(false);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('records a verified late Ethena swap without starting the second transaction', async () => {
    mockAddEarnOrder.mockResolvedValueOnce({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    mockNavigate.mockImplementationOnce(async ({ onBeforeSend, onCancel }) => {
      await onBeforeSend?.();
      onCancel?.();
    });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const ethena = {
      ...params,
      provider: 'pendle',
      useEthenaCooldown: true,
      onSuccess,
    };
    await expect(result.current(ethena)).resolves.toBe(false);
    await mockNavigate.mock.calls[0][0].onLateBroadcastAccepted?.({
      uuid: 'swap-request',
      ...account,
      txid: 'late-swap',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'late-swap' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    await expect(result.current(ethena)).resolves.toBe(false);
  });

  it('records a late Ethena unstake without updating the expired page', async () => {
    let current = true;
    const onSuccess = jest.fn();
    const onStepChange = jest.fn();
    mockNavigate.mockImplementationOnce(async ({ onSuccess: submitted }) => {
      current = false;
      await submitted?.(submittedData());
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'pendle',
        useEthenaCooldown: true,
        resumeEthenaCooldownUnstake: true,
        isResultCurrent: () => current,
        onSuccess,
        onStepChange,
      }),
    ).resolves.toBe(true);
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onStepChange).not.toHaveBeenCalled();
  });

  it('hands off a direct withdrawal and records its order only after submission', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current({ ...params, onSuccess })).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledWith(
      expect.objectContaining({
        ...account,
        amount: params.amount,
        symbol: params.symbol,
        provider: params.provider,
        protocolVault: params.protocolVault,
        inputTokenAddress: params.inputTokenAddress,
        outputTokenAddress: params.outputTokenAddress,
        withdrawAll: false,
        slippage: params.slippage,
        effectiveApy: params.effectiveApy,
      }),
    );
    expect(mockBuildInternal).toHaveBeenCalledWith({
      ...account,
      tx,
      internalDappType: EInternalDappEnum.Staking,
      stakingAction: EInternalStakingAction.Withdraw,
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        encodedTx: tx,
        stakingInfo: { ...params.stakingInfo, orderId: 'order-1' },
      }),
    );
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    const data = submittedData();
    await mockNavigate.mock.calls[0][0].onSuccess?.(data);
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        networkId: account.networkId,
        txId: 'withdraw-tx',
        status: EDecodedTxStatus.Pending,
      }),
    );
    expect(onSuccess).toHaveBeenCalledWith(data);
    expect(mockAddEarnOrder.mock.invocationCallOrder[0]).toBeLessThan(
      onSuccess.mock.invocationCallOrder[0],
    );
  });

  it('records a direct withdrawal once when confirmation success repeats during order recording', async () => {
    const recording = deferred<void>();
    mockAddEarnOrder.mockReturnValueOnce(recording.promise);
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current({ ...params, onSuccess })).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    const first = confirmation.onSuccess?.(submittedData());
    const duplicate = confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    recording.resolve();
    await first;
    await duplicate;
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not encode or open a direct withdrawal after its task is aborted while building', async () => {
    const pending = deferred<IStakeTxResponse>();
    const abort = new AbortController();
    mockBuildUnstake.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({ ...params, signal: abort.signal });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    abort.abort();
    pending.resolve({ tx, orderId: 'order-1' });
    await expect(operation).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('retains the original direct build failure after the action becomes stale', async () => {
    const pending = deferred<IStakeTxResponse>();
    const error = new Error('withdrawal build failed');
    let current = true;
    mockBuildUnstake.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    pending.reject(error);
    await expect(operation).rejects.toBe(error);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not encode a direct withdrawal when its action becomes stale during build', async () => {
    const pending = deferred<IStakeTxResponse>();
    let current = true;
    mockBuildUnstake.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    pending.resolve({ tx, orderId: 'order-1' });
    await expect(operation).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('checks the original direct withdrawal scope before sending', async () => {
    let sendCurrent = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, isSendCurrent: () => sendCurrent }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    sendCurrent = false;
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
  });

  it('records a direct withdrawal for its original order after the UI expires', async () => {
    let current = true;
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        onSuccess,
        isResultCurrent: () => current,
      }),
    ).resolves.toBe(true);
    current = false;
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'withdraw-tx' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('records an accepted direct withdrawal after cancellation without a success callback', async () => {
    mockAddEarnOrder.mockResolvedValueOnce({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current({ ...params, onSuccess })).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    confirmation.onCancel?.();
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'request',
      ...account,
      txid: 'late-tx',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'late-tx' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each(['lido', 'stakefish'])(
    'records a late %s withdrawal without updating an expired action owner',
    async (provider) => {
      let current = true;
      const onSuccess = jest.fn();
      const { result } = renderHook(() => useUniversalWithdraw(account));
      await expect(
        result.current({
          ...params,
          provider,
          isActionCurrent: () => current,
          onSuccess,
        }),
      ).resolves.toBe(true);
      current = false;
      await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
      expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it('records a late signed Lido withdrawal without updating an expired action owner', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    let current = true;
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        isActionCurrent: () => current,
        onSuccess,
      }),
    ).resolves.toBe(true);
    current = false;
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('waits for the Lido typed-data signature before building the withdrawal', async () => {
    const signature = deferred<string>();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockSignMessage.mockReturnValue(signature.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current(params);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    expect(mockBuildPermit).toHaveBeenCalledWith({
      ...account,
      amount: params.amount,
      expectedAccountAddress: owner,
    });
    expect(mockSignMessage).toHaveBeenCalledWith({
      ...account,
      request: { origin: 'https://lido.fi/', scope: 'ethereum' },
      unsignedMessage: {
        type: EMessageTypesEth.TYPED_DATA_V4,
        message: lidoPermitTypedData({
          permitOwner: owner,
          amount: params.amount,
        }),
        payload: [
          owner,
          lidoPermitTypedData({ permitOwner: owner, amount: params.amount }),
        ],
      },
      walletInternalSign: true,
    });
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    signature.resolve('signature');
    await expect(operation).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledWith(
      expect.objectContaining({
        ...account,
        amount: params.amount,
        symbol: params.symbol,
        provider: params.provider,
        expectedAccountAddress: owner,
        inputTokenAddress: params.inputTokenAddress,
        outputTokenAddress: params.outputTokenAddress,
        signature: 'signature',
        deadline: lidoPermitDeadline,
      }),
    );
    expect(mockBuildUnstake.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockSignMessage.mock.invocationCallOrder[0],
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('rejects a Lido withdrawal if the backend account already differs from the form owner', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, taskAccountAddress: owner }),
    ).rejects.toThrow('Task account address changed');
    expect(mockBuildPermit).not.toHaveBeenCalled();
    expect(mockSignMessage).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not build a Lido withdrawal when typed-data signing fails', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockSignMessage.mockRejectedValue(new OneKeyLocalError('signing rejected'));
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current(params)).rejects.toThrow('signing rejected');
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not open Lido signing for a permit another spender could use', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockBuildPermit.mockResolvedValue({
      message: lidoPermitTypedData({
        permitOwner: owner,
        amount: params.amount,
        spender: '0x000000000000000000000000000000000000dEaD',
      }),
      deadline: lidoPermitDeadline,
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current(params)).rejects.toThrow(
      'Invalid DeFi permit spender',
    );
    expect(mockSignMessage).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not build a Lido withdrawal when the action expires while signing', async () => {
    const signature = deferred<string>();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockSignMessage.mockReturnValue(signature.promise);
    let current = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    current = false;
    signature.resolve('signature');
    await expect(operation).resolves.toBe(false);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not build a Lido withdrawal when its signal aborts while signing', async () => {
    const signature = deferred<string>();
    const abort = new AbortController();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockSignMessage.mockReturnValue(signature.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({ ...params, signal: abort.signal });
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    abort.abort();
    signature.resolve('signature');
    await expect(operation).resolves.toBe(false);
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not start Lido signing when its signal was already aborted', async () => {
    const abort = new AbortController();
    abort.abort();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, signal: abort.signal }),
    ).resolves.toBe(false);
    expect(mockGetAccount).not.toHaveBeenCalled();
    expect(mockSignMessage).not.toHaveBeenCalled();
  });

  it('removes the Lido abort listener when signing rejects', async () => {
    const abort = new AbortController();
    const addListener = jest.spyOn(abort.signal, 'addEventListener');
    const removeListener = jest.spyOn(abort.signal, 'removeEventListener');
    const failure = new OneKeyLocalError('signing rejected');
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockSignMessage.mockRejectedValue(failure);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, signal: abort.signal }),
    ).rejects.toBe(failure);
    const listener = addListener.mock.calls.find(
      ([name]) => name === 'abort',
    )?.[1];
    expect(listener).toBeDefined();
    expect(removeListener).toHaveBeenCalledWith('abort', listener);
  });

  it('does not encode a Lido withdrawal when its signal aborts while building', async () => {
    const pending = deferred<IStakeTxResponse>();
    const abort = new AbortController();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockBuildUnstake.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({ ...params, signal: abort.signal });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    abort.abort();
    pending.resolve({ tx, orderId: 'order-1' });
    await expect(operation).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not open Lido confirmation when abort occurs during navigation preparation', async () => {
    const pending = deferred<void>();
    const abort = new AbortController();
    let opened = false;
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockNavigate.mockImplementation(async ({ isNavigationCurrent }) => {
      await pending.promise;
      if (isNavigationCurrent?.() ?? true) opened = true;
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({ ...params, signal: abort.signal });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    abort.abort();
    pending.resolve();
    await expect(operation).resolves.toBe(false);
    expect(opened).toBe(false);
  });

  it('removes the Lido abort listener after handoff and records a later confirmation', async () => {
    const abort = new AbortController();
    const removeListener = jest.spyOn(abort.signal, 'removeEventListener');
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, signal: abort.signal }),
    ).resolves.toBe(true);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
    abort.abort();
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'withdraw-tx' }),
    );
  });

  it('does not request a Lido permit when the action expires while resolving the account', async () => {
    const pending = deferred<{ address: string }>();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockGetAccount.mockReturnValue(pending.promise);
    let current = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalledTimes(1));
    current = false;
    pending.resolve({ address: owner });
    await expect(operation).resolves.toBe(false);
    expect(mockBuildPermit).not.toHaveBeenCalled();
    expect(mockSignMessage).not.toHaveBeenCalled();
  });

  it('does not open Lido signing when the action expires while preparing the permit', async () => {
    const pending = deferred<{ message: string; deadline: number }>();
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    mockBuildPermit.mockReturnValue(pending.promise);
    let current = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockBuildPermit).toHaveBeenCalledTimes(1));
    current = false;
    pending.resolve({
      message: lidoPermitTypedData({
        permitOwner: owner,
        amount: params.amount,
      }),
      deadline: lidoPermitDeadline,
    });
    await expect(operation).resolves.toBe(false);
    expect(mockSignMessage).not.toHaveBeenCalled();
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('records a late Lido transaction for the original account without updating a stale page', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    let current = true;
    const onSuccess = jest.fn();
    const { result, rerender } = renderHook(
      ({ accountId }) =>
        useUniversalWithdraw({ accountId, networkId: account.networkId }),
      { initialProps: { accountId: account.accountId } },
    );
    await expect(
      result.current({
        ...params,
        isActionCurrent: () => current,
        isSendCurrent: () => current,
        isResultCurrent: () => current,
        onSuccess,
      }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    current = false;
    rerender({ accountId: 'account-2' });
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        networkId: account.networkId,
        txId: 'withdraw-tx',
      }),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('retains the Lido send guard independently of the form scope', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    let formCurrent = true;
    let sendCurrent = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        isActionCurrent: () => formCurrent,
        isSendCurrent: () => sendCurrent,
      }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    formCurrent = false;
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    sendCurrent = false;
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
  });

  it('checks the frozen Lido account even when no send scope is supplied', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current(params)).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
  });

  it('preserves Lido order-recording rejection when no result guard is supplied', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const failure = new OneKeyLocalError('order recording failed');
    mockAddEarnOrder.mockRejectedValue(failure);
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(result.current({ ...params, onSuccess })).resolves.toBe(true);
    await expect(
      mockNavigate.mock.calls[0][0].onSuccess?.(submittedData()),
    ).rejects.toBe(failure);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('rechecks the Lido result guard after recording the original order', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const pending = deferred<void>();
    mockAddEarnOrder.mockReturnValue(pending.promise);
    let resultCurrent = true;
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        isResultCurrent: () => resultCurrent,
        onSuccess,
      }),
    ).resolves.toBe(true);
    const confirmation =
      mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(1));
    resultCurrent = false;
    pending.resolve();
    await confirmation;
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('propagates Lido build errors even when its action scope expires during the request', async () => {
    mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
    const pending = deferred<IStakeTxResponse>();
    mockBuildUnstake.mockReturnValue(pending.promise);
    let current = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      isActionCurrent: () => current,
    });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    const error = new OneKeyLocalError('Lido build failed');
    pending.reject(error);
    await expect(operation).rejects.toBe(error);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'preserves Lido confirmation preparation failure with onFail=%s',
    async (hasOnFail) => {
      mockGetConfig.mockResolvedValue({ unstakeWithSignMessage: true });
      const failure = new OneKeyLocalError('confirmation failed');
      const onFail = jest.fn();
      mockNavigate.mockImplementation(async ({ onFail: callback }) => {
        if (callback) callback(failure);
        else throw failure;
      });
      const { result } = renderHook(() => useUniversalWithdraw(account));
      const operation = result.current({
        ...params,
        onFail: hasOnFail ? onFail : undefined,
      });
      if (hasOnFail) {
        await expect(operation).resolves.toBe(true);
        expect(onFail).toHaveBeenCalledWith(failure);
      } else await expect(operation).rejects.toBe(failure);
    },
  );

  it('routes to sign-only when both configuration flags are set', async () => {
    mockGetConfig.mockResolvedValue({
      unstakeWithSignMessage: true,
      withdrawSignOnly: true,
    });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, identity: 'request-1' }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    expect(confirmation.signOnly).toBe(true);
    await confirmation.onSuccess?.(submittedData('signed-psbt'));
    expect(mockUnstakePush).toHaveBeenCalledWith(
      expect.objectContaining({
        txId: 'request-1',
        unstakeTxHex: 'signed-psbt',
      }),
    );
  });

  it('rejects a Stakefish external exit if the displayed account has changed', async () => {
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'stakefish',
        withdrawAll: true,
        identity: 'validator',
        taskAccountAddress: owner,
      }),
    ).rejects.toThrow('Task account changed before withdrawal');
    expect(mockBuildUnstake).not.toHaveBeenCalled();
  });

  it('records a Stakefish withdrawal after cancel without notifying the closed page', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await result.current({ ...params, provider: 'stakefish', onSuccess });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'withdraw-tx' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('records a Stakefish withdrawal sent after a failed attempt and tells its page', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await result.current({ ...params, provider: 'stakefish', onSuccess });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onConfirmationFail?.(new Error('rpc error'));
    await confirmation.onBeforeSend?.();
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'withdraw-tx' }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('reports a Stakefish exit broadcast without building or opening a local transaction', async () => {
    mockBuildUnstake.mockResolvedValue({
      tx: { exitBroadcasted: true, validators: [] },
    });
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({ ...params, provider: 'stakefish', onSuccess }),
    ).resolves.toBe(true);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith([]));
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not report a Stakefish result after its action expires', async () => {
    const pending = deferred<IStakeTxResponse>();
    mockBuildUnstake.mockReturnValue(pending.promise);
    const onSuccess = jest.fn();
    let current = true;
    const { result } = renderHook(() => useUniversalWithdraw(account));
    const operation = result.current({
      ...params,
      provider: 'stakefish',
      identity: 'validator-stale',
      withdrawAll: true,
      isActionCurrent: () => current,
      onSuccess,
    });
    await waitFor(() => expect(mockBuildUnstake).toHaveBeenCalledTimes(1));
    current = false;
    pending.resolve({ tx: { exitBroadcasted: true, validators: [] } });
    await expect(operation).resolves.toBe(false);
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
  });

  it('propagates an uncertain Stakefish request failure without an automatic retry', async () => {
    const error = new OneKeyLocalError('response lost');
    mockBuildUnstake.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalWithdraw(account));
    await expect(
      result.current({
        ...params,
        provider: 'stakefish',
        identity: 'validator-transport',
        withdrawAll: true,
      }),
    ).rejects.toBe(error);
    expect(mockBuildUnstake).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('pushes a signed Babylon PSBT only after sign-only confirmation', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        onSuccess,
      }),
    ).resolves.toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ signOnly: true }),
    );
    expect(mockUnstakePush).not.toHaveBeenCalled();
    const data = submittedData('signed-psbt', btcAccount);
    await mockNavigate.mock.calls[0][0].onSuccess?.(data);
    expect(mockUnstakePush).toHaveBeenCalledWith({
      ...btcAccount,
      txId: 'request-1',
      symbol: 'BTC',
      provider: 'babylon',
      unstakeTxHex: 'signed-psbt',
      expectedAccountAddress: owner,
    });
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledWith(data);
    expect(mockUnstakePush.mock.invocationCallOrder[0]).toBeLessThan(
      onSuccess.mock.invocationCallOrder[0],
    );
  });

  it('pushes a Babylon signature retried on the same page after a signing failure', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const onSuccess = jest.fn();
    const onFail = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        onSuccess,
        onFail,
      }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    const failure = new OneKeyLocalError('Device disconnected');
    confirmation.onConfirmationFail?.(failure);
    expect(onFail).toHaveBeenCalledWith(failure);
    expect(mockUnstakePush).not.toHaveBeenCalled();
    const data = submittedData('signed-psbt', btcAccount);
    await confirmation.onSuccess?.(data);
    expect(mockUnstakePush).toHaveBeenCalledTimes(1);
    expect(mockUnstakePush).toHaveBeenCalledWith(
      expect.objectContaining({
        ...btcAccount,
        txId: 'request-1',
        unstakeTxHex: 'signed-psbt',
      }),
    );
    expect(onSuccess).toHaveBeenCalledWith(data);
    expect(mockShowError).not.toHaveBeenCalled();
  });

  it('reports a Babylon push failure even when confirmation does not await its callback', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const failure = new OneKeyLocalError('Task account address changed');
    mockUnstakePush.mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
      }),
    ).resolves.toBe(true);
    void mockNavigate.mock.calls[0][0].onSuccess?.(
      submittedData('signed-psbt', btcAccount),
    );
    await waitFor(() => expect(mockShowError).toHaveBeenCalledWith(failure));
    expect(mockUnstakePush).toHaveBeenCalledTimes(1);
  });

  it('pushes a late Babylon signature once after the original page aborts without updating it', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const abort = new AbortController();
    const onSuccess = jest.fn();
    const pending = deferred<void>();
    mockUnstakePush.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        signal: abort.signal,
        onSuccess,
      }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    abort.abort();
    const data = submittedData('signed-psbt', btcAccount);
    const first = confirmation.onSuccess?.(data);
    const duplicate = confirmation.onSuccess?.(data);
    await waitFor(() => expect(mockUnstakePush).toHaveBeenCalledTimes(1));
    pending.resolve();
    await Promise.all([first, duplicate]);
    expect(mockUnstakePush).toHaveBeenCalledWith(
      expect.objectContaining({
        ...btcAccount,
        txId: 'request-1',
        unstakeTxHex: 'signed-psbt',
      }),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('does not push Babylon PSBT from a different account', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        onSuccess,
      }),
    ).resolves.toBe(true);
    const data = submittedData('signed-psbt', {
      ...btcAccount,
      accountId: 'different-account',
    });
    await mockNavigate.mock.calls[0][0].onSuccess?.(data);
    expect(mockUnstakePush).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(mockShowError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'global.try_again',
        autoToast: true,
      }),
    );
  });

  it('does not update an expired Babylon action when only the action guard is supplied', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const abort = new AbortController();
    let current = true;
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        signal: abort.signal,
        isActionCurrent: () => current,
        onSuccess,
      }),
    ).resolves.toBe(true);
    current = false;
    await mockNavigate.mock.calls[0][0].onSuccess?.(
      submittedData('signed-psbt', btcAccount),
    );
    expect(mockUnstakePush).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('keeps non-Babylon sign-only withdrawals on the existing path', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'other',
        identity: 'request-1',
      }),
    ).resolves.toBe(true);
    expect(mockNavigate.mock.calls[0][0].signOnly).toBe(true);
    await mockNavigate.mock.calls[0][0].onSuccess?.(
      submittedData('signed-psbt', btcAccount),
    );
    expect(mockUnstakePush).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'other',
        txId: 'request-1',
        unstakeTxHex: 'signed-psbt',
      }),
    );
  });

  it.each([undefined, ''])(
    'rejects a Babylon withdrawal without its request before building: %p',
    async (identity) => {
      mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
      const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
      const onSuccess = jest.fn();
      const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
      await expect(
        result.current({
          ...params,
          symbol: 'BTC',
          provider: 'babylon',
          identity,
          onSuccess,
        }),
      ).rejects.toThrow('Missing Babylon withdrawal order');
      expect(mockBuildUnstake).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockUnstakePush).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );

  it('does not push a Babylon request without its signed PSBT', async () => {
    mockGetConfig.mockResolvedValue({ withdrawSignOnly: true });
    const btcAccount = { accountId: 'btc-account', networkId: 'btc--0' };
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalWithdraw(btcAccount));
    await expect(
      result.current({
        ...params,
        symbol: 'BTC',
        provider: 'babylon',
        identity: 'request-1',
        onSuccess,
      }),
    ).resolves.toBe(true);
    await mockNavigate.mock.calls[0][0].onSuccess?.(
      submittedData(undefined, btcAccount),
    );
    expect(mockUnstakePush).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('useUniversalClaim existing transaction behavior', () => {
  const claim = {
    amount: '0',
    symbol: 'ETH',
    provider: 'lido',
    vault: 'claim-vault',
    identity: 'request-1',
    claimTokenAddress: 'reward-token',
    stakingInfo: params.stakingInfo,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    mockRiskAccepted.mockResolvedValue(true);
    mockBuildClaim.mockResolvedValue({ tx, orderId: 'claim-order' });
    mockBuildInternal.mockResolvedValue(tx);
    mockNavigate.mockResolvedValue(undefined);
    mockAddEarnOrder.mockResolvedValue(undefined);
    mockGetAccount.mockResolvedValue({ address: owner });
    mockEstimateFee.mockResolvedValue({
      token: { price: '1' },
      feeFiatValue: '3',
    });
  });

  it('rejects a claim when the backend account differs from the displayed address', async () => {
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({ ...claim, taskAccountAddress: owner }),
    ).rejects.toThrow('Claim account changed');
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('rechecks the claim account before sending after confirmation opens', async () => {
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({ ...claim, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    expect(mockBuildClaim).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: owner }),
    );
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    await expect(
      Promise.resolve().then(() =>
        mockNavigate.mock.calls[0][0].onBeforeSend?.(),
      ),
    ).rejects.toThrow('Claim account changed');
  });

  // STK-02: a claim page left open by an unknown failure closes on another
  // Confirm instead of claiming twice
  it('leaves a claim confirmation open for another attempt after a failed one', async () => {
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({ ...claim, taskAccountAddress: owner }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onConfirmationFail?.(new OneKeyLocalError('timeout'));
    await confirmation.onBeforeSend?.();
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalledWith({
      title: 'wallet_transaction_maybe_already_submitted_check_activity__msg',
    });
  });

  it('allows a claim confirmation retry after a transient pre-send account error', async () => {
    const onSuccess = jest.fn();
    const onSubmitted = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSuccess, onSubmitted });
    const confirmation = mockNavigate.mock.calls[0][0];
    const error = new Error('account temporarily unavailable');
    mockGetAccount.mockRejectedValueOnce(error);
    await expect(confirmation.onBeforeSend?.()).rejects.toBe(error);
    confirmation.onSafePreSendFail?.(error);
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    await confirmation.onSuccess?.(submittedData());
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner),
    );
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('allows claim retry after the confirmation precheck fails before any send', async () => {
    const onSubmitted = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSubmitted, onSuccess });
    const confirmation = mockNavigate.mock.calls[0][0];
    confirmation.onSafePreSendFail?.(new Error('precheck unavailable'));
    await confirmation.onBeforeSend?.();
    await confirmation.onSuccess?.(submittedData());
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner),
    );
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not start a claim when the risk gate is rejected', async () => {
    mockRiskAccepted.mockResolvedValue(false);
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current(claim)).resolves.toBe(false);
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps zero-amount claims and records the order after navigation returns', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, onSuccess })).resolves.toBe(true);
    expect(mockBuildClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        ...account,
        amount: '0',
        provider: claim.provider,
        symbol: claim.symbol,
        identity: claim.identity,
        claimTokenAddress: claim.claimTokenAddress,
        vault: claim.vault,
      }),
    );
    expect(mockAddEarnOrder).not.toHaveBeenCalled();
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'claim-order', txId: 'withdraw-tx' }),
    );
    expect(onSuccess).toHaveBeenCalledWith(submittedData());
    expect(mockAddEarnOrder.mock.invocationCallOrder[0]).toBeLessThan(
      onSuccess.mock.invocationCallOrder[0],
    );
  });

  it('hands off high-fee confirmation and builds only after the user confirms', async () => {
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, amount: '1.25' })).resolves.toBe(
      true,
    );
    expect(mockEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: account.networkId,
        provider: claim.provider,
        symbol: claim.symbol,
        action: 'claim',
        amount: '1.25',
        identity: claim.identity,
        accountAddress: owner,
      }),
    );
    expect(mockShowClaimAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        claimTokenFiatValue: '1.25',
        estFiatValue: '3',
      }),
    );
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    await expect(
      mockShowClaimAlert.mock.calls[0][0].onConfirm(),
    ).resolves.toBeUndefined();
    expect(mockBuildClaim).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('keeps the displayed claim account bound while the high-fee dialog is open', async () => {
    let backendAddress = owner;
    mockBuildClaim.mockImplementation(async (request) => {
      if (
        request &&
        typeof request === 'object' &&
        'expectedAccountAddress' in request &&
        request.expectedAccountAddress !== backendAddress
      )
        throw new OneKeyLocalError('Claim account changed');
      return { tx, orderId: 'claim-order' };
    });
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({ ...claim, amount: '1.25', taskAccountAddress: owner }),
    ).resolves.toBe(true);
    backendAddress = '0xother';
    await expect(
      mockShowClaimAlert.mock.calls[0][0].onConfirm(),
    ).rejects.toThrow('Claim account changed');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not build a high-fee claim when the alert is dismissed', async () => {
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, amount: '1.25' })).resolves.toBe(
      true,
    );
    expect(mockShowClaimAlert).toHaveBeenCalledTimes(1);
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not start a high-fee claim from an alert after its owner unmounts', async () => {
    const { result, unmount } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, amount: '1.25' })).resolves.toBe(
      true,
    );
    const confirm = mockShowClaimAlert.mock.calls[0][0].onConfirm;
    unmount();
    await confirm();
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not start a high-fee claim after its account changes', async () => {
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useUniversalClaim({ accountId, networkId: account.networkId }),
      { initialProps: { accountId: account.accountId } },
    );
    await expect(result.current({ ...claim, amount: '1.25' })).resolves.toBe(
      true,
    );
    const confirm = mockShowClaimAlert.mock.calls[0][0].onConfirm;
    rerender({ accountId: 'account-2' });
    await confirm();
    expect(mockBuildClaim).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not encode or open a claim if the account changes while the claim is building', async () => {
    const pending = deferred<IStakeTxResponse>();
    mockBuildClaim.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useUniversalClaim({ accountId, networkId: account.networkId }),
      { initialProps: { accountId: account.accountId } },
    );
    const operation = result.current(claim);
    await waitFor(() => expect(mockBuildClaim).toHaveBeenCalledTimes(1));
    rerender({ accountId: 'account-2' });
    pending.resolve({ tx, orderId: 'claim-order' });
    await expect(operation).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not surface a stale claim build failure after the account changes', async () => {
    const pending = deferred<IStakeTxResponse>();
    mockBuildClaim.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useUniversalClaim({ accountId, networkId: account.networkId }),
      { initialProps: { accountId: account.accountId } },
    );
    const operation = result.current(claim);
    await waitFor(() => expect(mockBuildClaim).toHaveBeenCalledTimes(1));
    rerender({ accountId: 'account-2' });
    pending.reject(new Error('old account failed'));
    await expect(operation).resolves.toBe(false);
    expect(mockBuildInternal).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'] as const)(
    'silently cancels a stale internal claim transaction when it later %ss',
    async (outcome) => {
      const pending = deferred<IEncodedTx>();
      mockBuildInternal.mockReturnValueOnce(pending.promise);
      const { result, rerender } = renderHook(
        ({ accountId }: { accountId: string }) =>
          useUniversalClaim({ accountId, networkId: account.networkId }),
        { initialProps: { accountId: account.accountId } },
      );
      const operation = result.current(claim);
      await waitFor(() => expect(mockBuildInternal).toHaveBeenCalledTimes(1));
      rerender({ accountId: 'account-2' });
      if (outcome === 'resolve') pending.resolve(tx);
      else pending.reject(new Error('old account encoding failed'));
      await expect(operation).resolves.toBe(false);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
    },
  );

  it('propagates a current internal claim transaction build failure', async () => {
    const error = new Error('claim encoding failed');
    mockBuildInternal.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current(claim)).rejects.toBe(error);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('propagates claim build errors before opening confirmation', async () => {
    const error = new Error('claim build failed');
    mockBuildClaim.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current(claim)).rejects.toBe(error);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('propagates a high-fee claim build error from the later alert confirmation', async () => {
    const error = new Error('late claim build failed');
    mockBuildClaim.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, amount: '1.25' })).resolves.toBe(
      true,
    );
    await expect(mockShowClaimAlert.mock.calls[0][0].onConfirm()).rejects.toBe(
      error,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('propagates navigation preparation errors without a failure callback', async () => {
    const error = new Error('unsigned preparation failed');
    mockNavigate.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current(claim)).rejects.toBe(error);
  });

  it('keeps the original callback and return when navigation reports an error', async () => {
    const error = new Error('unsigned preparation failed');
    const onFail = jest.fn();
    mockNavigate.mockImplementationOnce(async ({ onFail: fail }) =>
      fail?.(error),
    );
    const { result } = renderHook(() => useUniversalClaim(account));
    await expect(result.current({ ...claim, onFail })).resolves.toBe(true);
    expect(onFail).toHaveBeenCalledWith(error);
  });

  it('keeps each Babylon confirmation bound to its own public key snapshot', async () => {
    mockBuildClaim
      .mockResolvedValueOnce({
        tx,
        orderId: 'first',
        claimOwnerPublicKey: '02first',
      })
      .mockResolvedValueOnce({
        tx,
        orderId: 'second',
        claimOwnerPublicKey: '02second',
      });
    const onSubmitted = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({
      ...claim,
      amount: '1',
      provider: 'babylon',
      onSubmitted,
    });
    const confirm = mockShowClaimAlert.mock.calls[0][0].onConfirm;
    await confirm();
    await confirm();
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner, '02first'),
    );
  });

  it('retains the Babylon public key from construction for a late submitted fact', async () => {
    mockBuildClaim.mockResolvedValueOnce({
      tx,
      orderId: 'claim-order',
      claimOwnerPublicKey: '02abcd',
    });
    const onSubmitted = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({
      ...claim,
      provider: 'babylon',
      onSubmitted,
      onSuccess,
    });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    await confirmation.onSuccess?.(submittedData());
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner, '02abcd'),
    );
    expect(onSubmitted).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('uses the frozen Babylon key once for a verified late broadcast', async () => {
    mockBuildClaim.mockResolvedValueOnce({
      tx,
      orderId: 'claim-order',
      claimOwnerPublicKey: '02abcd',
    });
    const onSubmitted = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({
      ...claim,
      provider: 'babylon',
      onSubmitted,
      onSuccess,
    });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'request',
      ...account,
      txid: 'late-claim',
    });
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'request',
      ...account,
      txid: 'late-claim',
    });
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('late-claim', owner, '02abcd'),
    );
    expect(onSubmitted).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('records a late claim fact without updating an unmounted owner', async () => {
    const onSuccess = jest.fn();
    const onSubmitted = jest.fn();
    const { result, unmount } = renderHook(() => useUniversalClaim(account));
    await expect(
      result.current({ ...claim, onSuccess, onSubmitted }),
    ).resolves.toBe(true);
    const confirmation = mockNavigate.mock.calls[0][0];
    unmount();
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'claim-order', txId: 'withdraw-tx' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner),
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('records a claim after cancel without notifying the old confirmation', async () => {
    const onSubmitted = jest.fn();
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSubmitted, onSuccess });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    await confirmation.onSuccess?.(submittedData());
    await waitFor(() =>
      expect(onSubmitted).toHaveBeenCalledWith('withdraw-tx', owner),
    );
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'claim-order',
        txId: 'withdraw-tx',
      }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('records a claim sent after a failed attempt and tells its page', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSuccess });
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onConfirmationFail?.(new Error('rpc error'));
    await confirmation.onBeforeSend?.();
    await confirmation.onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'claim-order', txId: 'withdraw-tx' }),
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('notifies a recorded claim without reading its account again', async () => {
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSuccess });
    const reads = mockGetAccount.mock.calls.length;
    await mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockGetAccount).toHaveBeenCalledTimes(reads);
  });

  it('waits for claim submission tracking before notifying the current page', async () => {
    const tracking = deferred<void>();
    const onSuccess = jest.fn();
    const onSubmitted = jest.fn(() => tracking.promise);
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSuccess, onSubmitted });
    const pending = mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
    expect(onSuccess).not.toHaveBeenCalled();
    tracking.resolve();
    await pending;
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not notify a claim whose form closed while tracking was pending', async () => {
    const tracking = deferred<void>();
    const onSuccess = jest.fn();
    const onSubmitted = jest.fn(() => tracking.promise);
    const { result, unmount } = renderHook(() => useUniversalClaim(account));
    await result.current({ ...claim, onSuccess, onSubmitted });
    const pending = mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
    unmount();
    tracking.resolve();
    await pending;
    expect(onSuccess).not.toHaveBeenCalled();
    expect(mockAddEarnOrder).toHaveBeenCalledTimes(1);
  });

  it('does not notify an earlier claim after a newer claim starts', async () => {
    const tracking = deferred<void>();
    const oldSuccess = jest.fn();
    const { result } = renderHook(() => useUniversalClaim(account));
    await result.current({
      ...claim,
      onSuccess: oldSuccess,
      onSubmitted: () => tracking.promise,
    });
    const pending = mockNavigate.mock.calls[0][0].onSuccess?.(submittedData());
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(1));
    await result.current({ ...claim, identity: 'new-request' });
    tracking.resolve();
    await pending;
    expect(oldSuccess).not.toHaveBeenCalled();
  });

  it('preserves the fixed fee parameters of a BTC claim', async () => {
    mockBuildInternal.mockResolvedValueOnce({
      ...tx,
      fee: '100',
    } as IEncodedTx);
    const { result } = renderHook(() =>
      useUniversalClaim({ ...account, networkId: getNetworkIdsMap().btc }),
    );
    await expect(result.current({ ...claim, symbol: 'BTC' })).resolves.toBe(
      true,
    );
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({
        useFeeInTx: true,
        feeInfoEditable: false,
      }),
    );
  });

  it.each([false, true])(
    'preserves claim failure handling (onFail present=%s)',
    async (hasOnFail) => {
      const onFail = jest.fn();
      const error = new Error('confirmation failed');
      const { result } = renderHook(() => useUniversalClaim(account));
      await expect(
        result.current({ ...claim, onFail: hasOnFail ? onFail : undefined }),
      ).resolves.toBe(true);
      const confirmation = mockNavigate.mock.calls[0][0];
      expect(Boolean(confirmation.onFail)).toBe(hasOnFail);
      expect(confirmation.onConfirmationFail).toEqual(expect.any(Function));
      await confirmation.onBeforeSend?.();
      confirmation.onConfirmationFail?.(error);
      if (hasOnFail) expect(onFail).toHaveBeenCalledWith(error);
      else expect(onFail).not.toHaveBeenCalled();
    },
  );
});
