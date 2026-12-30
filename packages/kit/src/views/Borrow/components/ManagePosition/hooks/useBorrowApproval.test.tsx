/* eslint-disable import/first */

// The one-time DeFi risk disclaimer (OK-59196) gates every borrow trade hook.
// Accept it by default here; the rejection path has its own test.
const mockEnsureRiskAccepted = jest.fn(async () => true);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({
    __esModule: true,
    useEarnRiskWarningGate: () => mockEnsureRiskAccepted,
  }),
);

jest.mock('react-intl', () => {
  const actualReactIntl =
    jest.requireActual<typeof import('react-intl')>('react-intl');

  return {
    __esModule: true,
    ...actualReactIntl,
    useIntl: () => ({
      formatMessage: ({ id }: { id: string }) => id,
    }),
  };
});

jest.mock('@onekeyhq/components', () => ({
  __esModule: true,
  Dialog: {
    show: jest.fn(),
  },
  Toast: {
    error: jest.fn(),
    message: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
  },
}));

jest.mock('react-native', () => {
  const actualReactNative =
    jest.requireActual<typeof import('react-native')>('react-native');

  return {
    ...actualReactNative,
    // Keyboard is a class instance; keep its prototype and override dismiss.
    Keyboard: Object.assign(Object.create(actualReactNative.Keyboard), {
      dismiss: jest.fn(),
    }),
  };
});

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  __esModule: true,
  defaultLogger: {
    app: {
      error: {
        log: jest.fn(),
      },
    },
    staking: {
      page: {
        workflowDiagnostic: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => {
  const navigationToTxConfirm = jest.fn();

  (
    globalThis as unknown as {
      __borrowApprovalSignatureConfirmMock: {
        navigationToTxConfirm: jest.Mock;
      };
    }
  ).__borrowApprovalSignatureConfirmMock = {
    navigationToTxConfirm,
  };

  return {
    __esModule: true,
    useSignatureConfirm: () => ({
      navigationToTxConfirm,
    }),
  };
});

jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useUtilsHooks', () => {
  const fetchAllowanceResponse = jest.fn();
  const mockBag: {
    allowance?: string;
    fetchAllowanceResponse: jest.Mock;
  } = {
    fetchAllowanceResponse,
  };

  (
    globalThis as unknown as {
      __borrowApprovalAllowanceMock: {
        allowance?: string;
        fetchAllowanceResponse: jest.Mock;
      };
    }
  ).__borrowApprovalAllowanceMock = mockBag;

  return {
    __esModule: true,
    useTrackTokenAllowance: ({ initialValue }: { initialValue: string }) => ({
      allowance: mockBag.allowance ?? initialValue,
      loading: false,
      trackAllowance: jest.fn(),
      fetchAllowanceResponse,
    }),
  };
});

jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  __esModule: true,
  waitForTxFinalStatus: jest.fn(),
}));

jest.mock('../../../hooks/borrowApprovalWorkflow', () => {
  const actual = jest.requireActual<
    typeof import('../../../hooks/borrowApprovalWorkflow')
  >('../../../hooks/borrowApprovalWorkflow');
  return {
    ...actual,
    createBorrowApprovalWorkflow: jest.fn(actual.createBorrowApprovalWorkflow),
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult',
  () => ({
    showDeFiActionTxConfirmDialog: jest.fn(),
  }),
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const serviceStaking = {
    getBorrowManagePage: jest.fn(),
    borrowBuildApproveDelegationTransaction: jest.fn(),
    borrowBuildMorphoAuthorizationTransaction: jest.fn(),
    borrowBuildBorrowTransaction: jest.fn(),
    borrowBuildRepayTransaction: jest.fn(),
    addEarnOrder: jest.fn(),
  };
  const serviceAccount = {
    getAccount: jest.fn(),
    getAccountAddressForApi: jest.fn(),
  };

  (
    globalThis as unknown as {
      __borrowApprovalBackgroundMock: {
        serviceStaking: typeof serviceStaking;
        serviceAccount: typeof serviceAccount;
      };
    }
  ).__borrowApprovalBackgroundMock = {
    serviceStaking,
    serviceAccount,
  };

  return {
    __esModule: true,
    default: {
      serviceStaking,
      serviceAccount,
    },
  };
});

import { useCallback } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { Dialog, Toast } from '@onekeyhq/components';
import { showDeFiActionTxConfirmDialog } from '@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EApproveType, EEarnLabels } from '@onekeyhq/shared/types/staking';

import { borrowApprovalTaskRegistry } from '../../../hooks/borrowApprovalTaskRegistry';
import * as approvalWorkflowModule from '../../../hooks/borrowApprovalWorkflow';
import { useUniversalBorrowBorrow } from '../../../hooks/useUniversalBorrowHooks';
import { useUniversalBorrowRepay } from '../../../hooks/useUniversalBorrowWithdrawRepayHooks';
import { buildMorphoDelegationApproveTarget } from '../borrowApproval.utils';

import { useBorrowApproval } from './useBorrowApproval';

import type { IBorrowWorkflowHandoff } from '../../../hooks/borrowConfirmationTask';

const signatureConfirmMock = (
  globalThis as unknown as {
    __borrowApprovalSignatureConfirmMock: {
      navigationToTxConfirm: jest.Mock;
    };
  }
).__borrowApprovalSignatureConfirmMock;

const backgroundMock = (
  globalThis as unknown as {
    __borrowApprovalBackgroundMock: {
      serviceStaking: {
        getBorrowManagePage: jest.Mock;
        borrowBuildApproveDelegationTransaction: jest.Mock;
        borrowBuildMorphoAuthorizationTransaction: jest.Mock;
        borrowBuildBorrowTransaction: jest.Mock;
        borrowBuildRepayTransaction: jest.Mock;
        addEarnOrder: jest.Mock;
      };
      serviceAccount: {
        getAccount: jest.Mock;
        getAccountAddressForApi: jest.Mock;
      };
    };
  }
).__borrowApprovalBackgroundMock;

const allowanceMock = (
  globalThis as unknown as {
    __borrowApprovalAllowanceMock: {
      allowance?: string;
      fetchAllowanceResponse: jest.Mock;
    };
  }
).__borrowApprovalAllowanceMock;

const waitForTxFinalStatusMock = jest.mocked(waitForTxFinalStatus);

const delegationTarget = {
  accountId: 'account-id',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xMarket',
  reserveAddress: '',
  allowance: '10',
};

const tokenApproveTarget = {
  accountId: 'account-id',
  networkId: 'evm--1',
  spenderAddress: '0xMarket',
  token: {
    address: '0xToken',
    decimals: 18,
    isNative: false,
    name: 'Token',
    networkId: 'evm--1',
    symbol: 'TOKEN',
  },
};

const tokenScope = {
  accountId: 'account-id',
  networkId: 'evm--1',
  accountAddress: '0xOwner',
  kind: 'token' as const,
  target: '0xMarket',
  asset: '0xToken',
};

const delegationScope = {
  ...tokenScope,
  kind: 'delegation' as const,
  asset: '',
};

const usdtApproveTarget = {
  ...tokenApproveTarget,
  token: {
    ...tokenApproveTarget.token,
    address: '0xUSDT',
    decimals: 6,
    symbol: 'USDT',
  },
};

const usdtScope = { ...tokenScope, asset: '0xUSDT' };

const pendingNotice = {
  title: ETranslations.global_pending,
  message:
    ETranslations.wallet_transaction_maybe_already_submitted_check_activity__msg,
};

afterEach(() => {
  for (const scope of [tokenScope, usdtScope, delegationScope]) {
    const entry = borrowApprovalTaskRegistry.find(scope);
    if (entry?.type === 'owned')
      borrowApprovalTaskRegistry.release(scope, entry.token);
  }
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

describe('useBorrowApproval', () => {
  beforeEach(() => {
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({ onCancel }: { onCancel?: () => void }) => {
        onCancel?.();
      },
    );
    backgroundMock.serviceStaking.getBorrowManagePage.mockReset();
    backgroundMock.serviceStaking.borrowBuildApproveDelegationTransaction.mockReset();
    backgroundMock.serviceStaking.borrowBuildApproveDelegationTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({ to: '0xDebtToken', data: '0x', value: '0x0' }),
      },
    );
    backgroundMock.serviceAccount.getAccount.mockReset();
    backgroundMock.serviceAccount.getAccount.mockResolvedValue({
      address: '0xOwner',
    });
    backgroundMock.serviceAccount.getAccountAddressForApi
      .mockReset()
      .mockResolvedValue('0xOwner');
    (Dialog.show as jest.Mock).mockReset();
    (Toast.error as jest.Mock).mockReset();
    (Toast.message as jest.Mock).mockReset();
    (Toast.success as jest.Mock).mockReset();
    (Toast.warning as jest.Mock).mockReset();
    waitForTxFinalStatusMock.mockReset();
    waitForTxFinalStatusMock.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    allowanceMock.allowance = undefined;
    allowanceMock.fetchAllowanceResponse.mockReset();
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
  });

  it('does not open approval when the resolved account differs from the expected address', async () => {
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOther',
    );
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'supply',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        accountAddress: '0xOwner',
        onApprovedSubmit: jest.fn(),
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    expect(
      backgroundMock.serviceAccount.getAccountAddressForApi,
    ).toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
  });

  it('does not start approval when the external owner revision changes while the risk notice is open', async () => {
    const risk = createDeferred<boolean>();
    mockEnsureRiskAccepted.mockReturnValueOnce(risk.promise);
    let current = true;
    const ownerCapability = {
      isCurrent: () => current,
      verifyCurrent: async () => current,
    };
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'supply',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        accountAddress: '0xOwner',
        ownerCapability,
        onApprovedSubmit: jest.fn(),
      }),
    );
    let approval: Promise<void> | undefined;
    act(() => {
      approval = result.current.onApprove();
    });
    current = false;
    await act(async () => {
      risk.resolve(true);
      await approval;
    });
    expect(
      backgroundMock.serviceAccount.getAccountAddressForApi,
    ).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
  });

  it('rejects signing when the owner revision changes after approval confirmation opens', async () => {
    mockEnsureRiskAccepted.mockResolvedValue(true);
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    let current = true;
    const ownerCapability = {
      isCurrent: () => current,
      verifyCurrent: async () => current,
    };
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'supply',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        accountAddress: '0xOwner',
        ownerCapability,
        onApprovedSubmit: jest.fn(),
      }),
    );
    await act(async () => result.current.onApprove());
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    const confirmation = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onBeforeSend?: () => Promise<void>;
    };
    current = false;
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
  });

  it('does not allow direct submit when the owner changes during allowance refresh', async () => {
    const allowance = createDeferred<{ allowanceParsed: string }>();
    allowanceMock.fetchAllowanceResponse.mockReturnValueOnce(allowance.promise);
    let current = true;
    const ownerCapability = {
      isCurrent: () => current,
      verifyCurrent: async () => current,
    };
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'supply',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        currentAllowance: '100',
        accountAddress: '0xOwner',
        ownerCapability,
        onApprovedSubmit: jest.fn(),
      }),
    );
    let readiness: Promise<boolean> | undefined;
    act(() => {
      readiness = result.current.ensureReadyToSubmit();
    });
    current = false;
    await act(async () => {
      allowance.resolve({ allowanceParsed: '100' });
      expect(await readiness).toBe(false);
    });
  });

  it.each(['token', 'delegation', 'USDT reset'] as const)(
    'takes another Confirm on a %s approval after a failed attempt, and a new approval once its page is closed',
    async (kind) => {
      signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
      backgroundMock.serviceStaking.getBorrowManagePage.mockResolvedValue({
        borrowAllowance: '0',
      });
      allowanceMock.fetchAllowanceResponse.mockResolvedValue({
        allowanceParsed: kind === 'USDT reset' ? '1' : '0',
      });
      const submit = jest.fn(async () => undefined);
      const { result } = renderHook(() =>
        useBorrowApproval({
          action: kind === 'delegation' ? 'borrow' : 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          ...(kind === 'delegation'
            ? { borrowDelegationApproveTarget: delegationTarget }
            : {
                approveTarget: {
                  ...tokenApproveTarget,
                  token:
                    kind === 'USDT reset'
                      ? {
                          ...tokenApproveTarget.token,
                          address: '0xUSDT',
                          decimals: 6,
                          symbol: 'USDT',
                        }
                      : tokenApproveTarget.token,
                },
              }),
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      );
      const startApproval = async () => {
        await act(async () => {
          await result.current.onApprove();
        });
        if (kind === 'USDT reset') {
          const calls = (Dialog.show as jest.Mock).mock.calls;
          const dialog = calls[calls.length - 1][0] as {
            onConfirm: () => void;
          };
          act(() => dialog.onConfirm());
        }
      };
      await startApproval();
      await waitFor(() =>
        expect(
          signatureConfirmMock.navigationToTxConfirm,
        ).toHaveBeenCalledTimes(1),
      );
      const confirmation = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as {
        onBeforeSend: () => Promise<void>;
        onSafePreSendFail: (error: Error) => void;
        onConfirmationFail: (error: Error) => void;
        onCancel: () => void;
      };
      // A wrong password, then an RPC error: the page stays open and its
      // Confirm sends again
      await act(async () => {
        await confirmation.onBeforeSend();
        confirmation.onSafePreSendFail(new Error('Wrong password'));
      });
      await act(async () => {
        await confirmation.onBeforeSend();
        confirmation.onConfirmationFail(new Error('RPC error'));
      });
      expect(result.current.isFormInteractionLocked).toBe(false);
      act(() => confirmation.onCancel());
      expect(result.current.approving).toBe(false);
      expect(Toast.message).not.toHaveBeenCalled();
      await startApproval();
      await waitFor(() =>
        expect(
          signatureConfirmMock.navigationToTxConfirm,
        ).toHaveBeenCalledTimes(2),
      );
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it('fresh-checks delegation allowance before direct submit', async () => {
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    backgroundMock.serviceStaking.getBorrowManagePage.mockResolvedValue({
      borrowAllowance: '0',
    });

    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'borrow',
        amountValue: '5',
        borrowDelegationApproveTarget: delegationTarget,
        onApprovedSubmit,
      }),
    );

    expect(result.current.shouldApprove).toBe(false);

    let readyToSubmit = true;
    await act(async () => {
      readyToSubmit = await result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(false);
    expect(
      backgroundMock.serviceStaking.getBorrowManagePage,
    ).toHaveBeenCalledWith({
      accountId: delegationTarget.accountId,
      networkId: delegationTarget.networkId,
      provider: delegationTarget.provider,
      marketAddress: delegationTarget.marketAddress,
      reserveAddress: delegationTarget.reserveAddress,
      type: 'borrow',
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildApproveDelegationTransaction,
    ).toHaveBeenCalledWith({
      accountId: delegationTarget.accountId,
      networkId: delegationTarget.networkId,
      provider: delegationTarget.provider,
      marketAddress: delegationTarget.marketAddress,
      reserveAddress: delegationTarget.reserveAddress,
      expectedAccountAddress: '0xOwner',
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        encodedTx: expect.objectContaining({ to: '0xDebtToken' }),
      }),
    );
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  describe('on Morpho', () => {
    const { borrowBuildMorphoAuthorizationTransaction: buildAuthorization } =
      backgroundMock.serviceStaking;
    const renderMorpho = ({
      action = 'withdraw',
      isAllowed = false,
      withdrawAll,
      onApprovedSubmit = jest.fn(async () => undefined),
    }: {
      action?: 'borrow' | 'withdraw';
      // As the form's amount check has it
      isAllowed?: boolean;
      withdrawAll?: boolean;
      onApprovedSubmit?: jest.Mock;
    }) => {
      const borrowDelegationApproveTarget = buildMorphoDelegationApproveTarget({
        action,
        isAllowed,
        accountId: 'account-id',
        networkId: 'evm--1',
        provider: 'morpho-market',
        marketAddress: '0xPair',
        reserveAddress: '0xCollateral',
      });
      return renderHook(() =>
        useBorrowApproval({
          action,
          providerName: 'morpho-market',
          amountValue: '5',
          withdrawAll,
          borrowDelegationApproveTarget,
          onApprovedSubmit,
          onApprovedTaskSubmit: onApprovedSubmit,
        }),
      );
    };

    beforeEach(() => {
      buildAuthorization.mockReset().mockResolvedValue({
        tx: JSON.stringify({ to: '0xMorpho', data: '0x', value: '0x0' }),
      });
    });

    it.each([
      { action: 'borrow', isAllowed: false },
      { action: 'withdraw', isAllowed: false },
      { action: 'withdraw', isAllowed: false, withdrawAll: true },
      // The amount check hadn't said so: the press finds out
      { action: 'withdraw', isAllowed: true, withdrawAll: true },
    ] as const)(
      'allows its router first, then goes on: %j',
      async ({ action, isAllowed, ...rest }) => {
        const submit = jest.fn(async () => undefined);
        signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
        const { result } = renderMorpho({
          action,
          isAllowed,
          ...rest,
          onApprovedSubmit: submit,
        });
        expect(result.current.shouldApprove).toBe(!isAllowed);

        let readyToSubmit = true;
        await act(async () => {
          readyToSubmit = await result.current.ensureReadyToSubmit();
        });
        expect(readyToSubmit).toBe(false);
        expect(result.current.shouldApprove).toBe(true);
        expect(buildAuthorization).toHaveBeenLastCalledWith({
          accountId: 'account-id',
          networkId: 'evm--1',
          provider: 'morpho-market',
          marketAddress: '0xPair',
          reserveAddress: '0xCollateral',
          action,
          amount: '5',
          expectedAccountAddress: '0xOwner',
        });
        expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledWith(
          expect.objectContaining({
            encodedTx: expect.objectContaining({ to: '0xMorpho' }),
          }),
        );
        expect(submit).not.toHaveBeenCalled();

        buildAuthorization.mockResolvedValue(undefined);
        const confirmation = signatureConfirmMock.navigationToTxConfirm.mock
          .calls[0][0] as { onSuccess: (data: unknown[]) => void };
        act(() =>
          confirmation.onSuccess([
            {
              signedTx: { txid: '0xAuthorized' },
              decodedTx: { txid: '0xAuthorized' },
            },
          ]),
        );
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
        // Done once: the next press of this form doesn't name it again
        expect(result.current.shouldApprove).toBe(false);
        expect(
          backgroundMock.serviceStaking.borrowBuildApproveDelegationTransaction,
        ).not.toHaveBeenCalled();
      },
    );

    it('goes straight on once its router is allowed', async () => {
      buildAuthorization.mockResolvedValue(undefined);
      const { result } = renderMorpho({ isAllowed: true, withdrawAll: true });
      let readyToSubmit = false;
      await act(async () => {
        readyToSubmit = await result.current.ensureReadyToSubmit();
      });
      expect(readyToSubmit).toBe(true);
      expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    });

    it('takes nothing out when the authorization is closed', async () => {
      const submit = jest.fn(async () => undefined);
      const { result } = renderMorpho({ onApprovedSubmit: submit });
      await act(async () => {
        await result.current.ensureReadyToSubmit();
      });
      await waitFor(() => expect(result.current.approving).toBe(false));
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      );
      expect(submit).not.toHaveBeenCalled();
    });
  });

  it('keeps delegation approval and borrow in one task', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    backgroundMock.serviceStaking.getBorrowManagePage.mockResolvedValue({
      borrowAllowance: '0',
    });
    backgroundMock.serviceStaking.borrowBuildBorrowTransaction.mockResolvedValue(
      { tx: '{"to":"0xPool"}', orderId: 'borrow-order' },
    );
    const { result } = renderHook(() => {
      const borrow = useUniversalBorrowBorrow({
        accountId: 'account-id',
        networkId: 'evm--1',
      });
      const submit = useCallback(
        async (
          accountAddress?: string,
          workflowHandoff?: IBorrowWorkflowHandoff,
        ) => {
          await borrow({
            amount: '5',
            provider: 'aave',
            marketAddress: '0xMarket',
            reserveAddress: '',
            accountAddress,
            workflowHandoff,
          });
        },
        [borrow],
      );
      return useBorrowApproval({
        action: 'borrow',
        providerName: 'aave',
        amountValue: '5',
        borrowDelegationApproveTarget: delegationTarget,
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
      });
    });
    await act(async () => {
      await result.current.onApprove();
    });
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    approval.onSuccess([
      {
        signedTx: { txid: '0xDelegation' },
        decodedTx: { txid: '0xDelegation' },
      },
    ]);
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      ),
    );
    expect(
      backgroundMock.serviceStaking.borrowBuildBorrowTransaction,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xOwner' }),
    );
    expect(workflowSpy).toHaveBeenCalledTimes(1);
    const workflow = workflowSpy.mock.results[0].value as ReturnType<
      typeof approvalWorkflowModule.createBorrowApprovalWorkflow
    >;
    expect(workflow.getTask().steps.map((step) => step.id)).toEqual([
      'approve',
      'prepareBusiness',
      'business',
    ]);
    expect(workflow.getTask().steps[0].status.type).toBe('succeeded');
    expect(workflow.getTask().steps[2].status.type).toBe('awaitingUser');
  });

  it.each([
    { status: EOnChainHistoryTxStatus.Failed, expected: 'failed' },
    { status: undefined, expected: 'unknown' },
  ])(
    'does not run a business step for approval receipt $expected',
    async ({ status, expected }) => {
      const workflowSpy = jest.mocked(
        approvalWorkflowModule.createBorrowApprovalWorkflow,
      );
      workflowSpy.mockClear();
      signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
      waitForTxFinalStatusMock.mockResolvedValue(status);
      const submit = jest.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      );
      await act(async () => {
        await result.current.onApprove();
      });
      const approval = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as { onSuccess: (data: unknown[]) => void };
      approval.onSuccess([
        { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
      ]);
      await waitFor(() => expect(result.current.approving).toBe(false));
      expect(submit).not.toHaveBeenCalled();
      const workflow = workflowSpy.mock.results[0].value as ReturnType<
        typeof approvalWorkflowModule.createBorrowApprovalWorkflow
      >;
      expect(workflow.getTask().steps[0].status.type).toBe(expected);
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      );
    },
  );

  it('records a late approval broadcast on the attempt it belongs to, and lets the user approve again at once', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    let ownerRevision = 1;
    const useRenderApproval = () => {
      const capturedRevision = ownerRevision;
      return useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
        ownerCapability: {
          isCurrent: () => ownerRevision === capturedRevision,
          verifyCurrent: async () => ownerRevision === capturedRevision,
        },
      });
    };
    const { result, unmount } = renderHook(useRenderApproval);
    await act(async () => {
      await result.current.onApprove();
    });
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onBeforeSend: () => Promise<void>;
      onConfirmationFail: (error: Error) => void;
      onLateBroadcastAccepted: (fact: {
        uuid: string;
        accountId: string;
        networkId: string;
        txid: string;
      }) => void;
    };
    await act(async () => {
      await approval.onBeforeSend();
      approval.onConfirmationFail(new OneKeyLocalError('RPC timeout'));
      approval.onLateBroadcastAccepted({
        uuid: 'request-1',
        accountId: 'other',
        networkId: 'evm--1',
        txid: '0xApproval',
      });
    });
    const workflow = workflowSpy.mock.results[0].value as ReturnType<
      typeof approvalWorkflowModule.createBorrowApprovalWorkflow
    >;
    // A hash reported for another account is not this approval's: its page
    // stays open for another Confirm
    expect(workflow.getTask().steps[0].status.type).toBe('awaitingUser');
    ownerRevision += 1;
    unmount();
    act(() =>
      approval.onLateBroadcastAccepted({
        uuid: 'request-1',
        accountId: 'account-id',
        networkId: 'evm--1',
        txid: '0xApproval',
      }),
    );
    expect(workflow.getTask().steps[0].status).toEqual({
      type: 'unknown',
      chainConfirmed: false,
      txid: '0xApproval',
    });
    // Approving again cannot move funds: the lost outcome holds nothing
    expect(borrowApprovalTaskRegistry.find(tokenScope)).toBeUndefined();
    const remounted = renderHook(useRenderApproval);
    await act(async () => {
      await remounted.result.current.onApprove();
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(waitForTxFinalStatusMock).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('lets the user approve again at once after a failed send, with no Pending notice', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onBeforeSend: () => Promise<void>;
      onConfirmationFail: (error: Error) => void;
      onCancel: () => void;
    };
    await act(async () => {
      await approval.onBeforeSend();
      approval.onConfirmationFail(new OneKeyLocalError('Broadcast failed'));
    });
    // The confirmation is still open, and the approval still its own
    expect(borrowApprovalTaskRegistry.find(tokenScope)?.type).toBe('owned');
    act(() => approval.onCancel());
    expect(borrowApprovalTaskRegistry.find(tokenScope)).toBeUndefined();

    await act(async () => {
      await result.current.onApprove();
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(Toast.message).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['token', 'delegation'] as const)(
    'holds nothing for an unknown %s approval, and submits once the latest allowance covers the request',
    async (kind) => {
      signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
      allowanceMock.allowance = '5';
      allowanceMock.fetchAllowanceResponse
        .mockResolvedValueOnce({ allowanceParsed: '0' })
        .mockResolvedValue({ allowanceParsed: '5' });
      backgroundMock.serviceStaking.getBorrowManagePage
        .mockResolvedValueOnce({ borrowAllowance: '0' })
        .mockResolvedValue({ borrowAllowance: '5' });
      const submit = jest.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useBorrowApproval(
          kind === 'token'
            ? {
                action: 'repay',
                providerName: 'aave',
                amountValue: '5',
                approveType: EApproveType.Legacy,
                approveTarget: tokenApproveTarget,
                onApprovedSubmit: submit,
                onApprovedTaskSubmit: submit,
              }
            : {
                action: 'borrow',
                providerName: 'aave',
                amountValue: '5',
                borrowDelegationApproveTarget: {
                  ...delegationTarget,
                  allowance: '5',
                },
                onApprovedSubmit: submit,
                onApprovedTaskSubmit: submit,
              },
        ),
      );
      await act(async () => {
        await result.current.onApprove();
      });
      const approval = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as {
        onBeforeSend: () => Promise<void>;
        onConfirmationFail: (error: Error) => void;
        onLateBroadcastAccepted: (fact: {
          uuid: string;
          accountId: string;
          networkId: string;
          txid: string;
        }) => void;
      };
      // The attempt that reported a failure went out after all
      await act(async () => {
        await approval.onBeforeSend();
        approval.onConfirmationFail(new OneKeyLocalError('Broadcast failed'));
        approval.onLateBroadcastAccepted({
          uuid: 'request-1',
          accountId: 'account-id',
          networkId: 'evm--1',
          txid: '0xApprove',
        });
      });
      (Toast.message as jest.Mock).mockClear();
      const scope = kind === 'token' ? tokenScope : delegationScope;
      expect(borrowApprovalTaskRegistry.find(scope)).toBeUndefined();

      let readyToSubmit = false;
      await act(async () => {
        readyToSubmit = await result.current.ensureReadyToSubmit();
      });

      expect(readyToSubmit).toBe(true);
      expect(borrowApprovalTaskRegistry.find(scope)).toBeUndefined();
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      );
      expect(Toast.message).not.toHaveBeenCalled();
      expect(Toast.success).not.toHaveBeenCalled();
    },
  );

  it('lets the user approve again at once while an approval transaction is still pending', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    waitForTxFinalStatusMock.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    act(() =>
      approval.onSuccess([
        { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
      ]),
    );
    await waitFor(() => expect(result.current.approving).toBe(false));
    expect(Toast.message).toHaveBeenCalledWith(pendingNotice);
    expect(borrowApprovalTaskRegistry.find(tokenScope)).toBeUndefined();

    await act(async () => {
      await result.current.onApprove();
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(Toast.message).toHaveBeenCalledTimes(1);
    expect(Toast.success).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("lets a covered request through without releasing another window's live approval", async () => {
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    allowanceMock.allowance = '5';
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '5' });
    const submit = jest.fn().mockResolvedValue(undefined);
    const renderApproval = () =>
      renderHook(() =>
        useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      );
    const owner = renderApproval();
    await act(async () => {
      await owner.result.current.onApprove();
    });
    const live = borrowApprovalTaskRegistry.find(tokenScope);
    expect(live?.type).toBe('owned');

    const other = renderApproval();
    let readyToSubmit = false;
    await act(async () => {
      readyToSubmit = await other.result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(true);
    expect(borrowApprovalTaskRegistry.find(tokenScope)).toEqual(live);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    expect(Toast.message).not.toHaveBeenCalled();
  });

  it('holds nothing for a USDT reset to zero whose outcome was lost', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    // The reset's receipt poll runs out, so its outcome stays unknown.
    waitForTxFinalStatusMock.mockResolvedValue(undefined);
    allowanceMock.allowance = '50';
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '50',
    });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook<
      ReturnType<typeof useBorrowApproval>,
      { amount: string }
    >(
      ({ amount }) =>
        useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: amount,
          approveType: EApproveType.Legacy,
          approveTarget: usdtApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      { initialProps: { amount: '100' } },
    );
    await act(async () => {
      await result.current.onApprove();
    });
    const dialog = (Dialog.show as jest.Mock).mock.calls[0][0] as {
      onConfirm: () => void;
    };
    act(() => dialog.onConfirm());
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );
    const reset = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    reset.onSuccess([
      { signedTx: { txid: '0xReset' }, decodedTx: { txid: '0xReset' } },
    ]);
    await waitFor(() => expect(result.current.approving).toBe(false));
    const workflow = workflowSpy.mock.results[0].value as ReturnType<
      typeof approvalWorkflowModule.createBorrowApprovalWorkflow
    >;
    expect(workflow.getTask().steps[0]).toMatchObject({
      kind: 'resetApproval',
      status: { type: 'unknown', txid: '0xReset' },
    });
    expect(Toast.message).toHaveBeenCalledTimes(1);
    expect(borrowApprovalTaskRegistry.find(usdtScope)).toBeUndefined();

    // A smaller repay the allowance covers goes ahead
    rerender({ amount: '40' });
    let readyToSubmit = false;
    await act(async () => {
      readyToSubmit = await result.current.ensureReadyToSubmit();
    });
    expect(readyToSubmit).toBe(true);
    expect(Toast.message).toHaveBeenCalledTimes(1);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
  });

  it("holds a covered request while another window's USDT reset to zero is open", async () => {
    allowanceMock.allowance = '50';
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '50',
    });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    const renderApproval = (amountValue: string) =>
      renderHook(() =>
        useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue,
          approveType: EApproveType.Legacy,
          approveTarget: usdtApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      );
    const owner = renderApproval('100');
    await act(async () => {
      await owner.result.current.onApprove();
    });
    const dialog = (Dialog.show as jest.Mock).mock.calls[0][0] as {
      onConfirm: () => void;
    };
    act(() => dialog.onConfirm());
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );
    const live = borrowApprovalTaskRegistry.find(usdtScope);
    expect(live?.type).toBe('owned');

    const other = renderApproval('40');
    let readyToSubmit = true;
    await act(async () => {
      readyToSubmit = await other.result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(false);
    expect(Toast.message).toHaveBeenCalledTimes(1);
    expect(Toast.message).toHaveBeenCalledWith(pendingNotice);
    expect(borrowApprovalTaskRegistry.find(usdtScope)).toEqual(live);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it('allows submit when the fresh delegation allowance is still enough', async () => {
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    backgroundMock.serviceStaking.getBorrowManagePage.mockResolvedValue({
      borrowAllowance: '10',
    });

    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'borrow',
        amountValue: '5',
        borrowDelegationApproveTarget: delegationTarget,
        onApprovedSubmit,
      }),
    );

    let readyToSubmit = false;
    await act(async () => {
      readyToSubmit = await result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(true);
    expect(
      backgroundMock.serviceStaking.borrowBuildApproveDelegationTransaction,
    ).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('does not report a stale allowance check as ready', async () => {
    const allowanceDeferred = createDeferred<{ allowanceParsed: string }>();
    allowanceMock.fetchAllowanceResponse.mockReturnValueOnce(
      allowanceDeferred.promise,
    );
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ amountValue }: { amountValue: string }) =>
        useBorrowApproval({
          action: 'repay',
          amountValue,
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit,
        }),
      { initialProps: { amountValue: '5' } },
    );

    let readyPromise!: Promise<boolean>;
    act(() => {
      readyPromise = result.current.ensureReadyToSubmit();
    });
    rerender({ amountValue: '6' });
    await act(async () => {
      allowanceDeferred.resolve({ allowanceParsed: '100' });
      await allowanceDeferred.promise;
    });

    await expect(readyPromise).resolves.toBe(false);
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('prevents concurrent approval preflights for the same request', async () => {
    const allowanceDeferred = createDeferred<{ allowanceParsed: string }>();
    allowanceMock.fetchAllowanceResponse.mockReturnValue(
      allowanceDeferred.promise,
    );
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    let firstApproval!: Promise<void>;
    let duplicateApproval!: Promise<void>;
    act(() => {
      firstApproval = result.current.onApprove();
      duplicateApproval = result.current.onApprove();
    });

    await waitFor(() =>
      expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1),
    );

    await act(async () => {
      allowanceDeferred.resolve({ allowanceParsed: '0' });
      await Promise.all([firstApproval, duplicateApproval]);
    });

    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
  });

  it('locks only while preparing and unlocks when the confirm screen takes over', async () => {
    const navigationDeferred = createDeferred<void>();
    let onCancel: (() => void) | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: { onCancel?: () => void }) => {
        onCancel = params.onCancel;
        await navigationDeferred.promise;
      },
    );
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    let approvalPromise!: Promise<void>;
    act(() => {
      approvalPromise = result.current.onApprove();
    });
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );

    expect(result.current.approving).toBe(true);
    expect(result.current.isFormInteractionLocked).toBe(true);

    await act(async () => {
      navigationDeferred.resolve(undefined);
      await approvalPromise;
    });

    expect(result.current.approving).toBe(true);
    expect(result.current.isFormInteractionLocked).toBe(false);

    act(() => {
      onCancel?.();
    });

    expect(result.current.approving).toBe(false);
    expect(result.current.isFormInteractionLocked).toBe(false);
  });

  it('does not restore confirming after a synchronous cancel callback', async () => {
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });

    expect(result.current.approving).toBe(false);
    expect(result.current.isFormInteractionLocked).toBe(false);
  });

  it('locks the form while a submitted approval is settling', async () => {
    const settlementDeferred = createDeferred<
      EOnChainHistoryTxStatus | undefined
    >();
    waitForTxFinalStatusMock.mockReturnValueOnce(settlementDeferred.promise);
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };

    act(() => {
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xApprove' }, signedTx: { txid: '' } },
      ]);
    });

    expect(result.current.approving).toBe(true);
    expect(result.current.isFormInteractionLocked).toBe(true);

    await act(async () => {
      settlementDeferred.resolve(EOnChainHistoryTxStatus.Success);
      await settlementDeferred.promise;
    });
    await waitFor(() => expect(result.current.approving).toBe(false));

    expect(result.current.isFormInteractionLocked).toBe(false);
    expect(onApprovedSubmit).toHaveBeenCalledTimes(1);
  });

  it('derives the task UI phase from the approval step through handoff and settlement', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const finality = createDeferred<EOnChainHistoryTxStatus | undefined>();
    waitForTxFinalStatusMock.mockReturnValueOnce(finality.promise);
    const submit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    expect(result.current.approving).toBe(true);
    expect(result.current.isFormInteractionLocked).toBe(false);
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    act(() =>
      approval.onSuccess([
        { signedTx: { txid: '0xApproval' }, decodedTx: { txid: '0xApproval' } },
      ]),
    );
    await waitFor(() =>
      expect(result.current.isFormInteractionLocked).toBe(true),
    );
    await act(async () => {
      finality.resolve(undefined);
    });
    await waitFor(() => expect(result.current.approving).toBe(false));
    expect(result.current.isFormInteractionLocked).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });

  it('resets approval progress when the request scope changes', async () => {
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ amountValue }: { amountValue: string }) =>
        useBorrowApproval({
          action: 'repay',
          amountValue,
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit,
        }),
      { initialProps: { amountValue: '5' } },
    );

    expect(result.current.approvalProgressStarted).toBe(false);

    await act(async () => {
      await result.current.onApprove();
    });
    expect(result.current.approvalProgressStarted).toBe(true);

    rerender({ amountValue: '6' });
    expect(result.current.approvalProgressStarted).toBe(false);

    rerender({ amountValue: '5' });
    expect(result.current.approvalProgressStarted).toBe(false);
  });

  it('opens approval from cached insufficient allowance when the fresh check fails', async () => {
    allowanceMock.fetchAllowanceResponse.mockRejectedValue(
      new Error('Allowance unavailable'),
    );
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        currentAllowance: '0',
        onApprovedSubmit,
      }),
    );

    expect(result.current.shouldApprove).toBe(true);

    let readyToSubmit = true;
    await act(async () => {
      readyToSubmit = await result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(false);
    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
    expect(backgroundMock.serviceAccount.getAccount).toHaveBeenCalledWith({
      accountId: tokenApproveTarget.accountId,
      networkId: tokenApproveTarget.networkId,
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        approvesInfo: [
          expect.objectContaining({
            amount: '5',
            owner: '0xOwner',
            spender: tokenApproveTarget.spenderAddress,
          }),
        ],
      }),
    );
    expect(Toast.error).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('does not submit from cached sufficient allowance when the fresh check fails', async () => {
    allowanceMock.fetchAllowanceResponse.mockRejectedValue(
      new Error('Allowance unavailable'),
    );
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        currentAllowance: '10',
        onApprovedSubmit,
      }),
    );

    expect(result.current.shouldApprove).toBe(false);

    let readyToSubmit = true;
    await act(async () => {
      readyToSubmit = await result.current.ensureReadyToSubmit();
    });

    expect(readyToSubmit).toBe(false);
    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({
      title: 'Allowance unavailable',
    });
  });

  it('keeps a poll-exhausted approval pending instead of reporting failure', async () => {
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
    waitForTxFinalStatusMock.mockResolvedValueOnce(undefined);
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    act(() => {
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xApprove' }, signedTx: { txid: '' } },
      ]);
    });

    await waitFor(() => expect(result.current.approving).toBe(false));

    expect(waitForTxFinalStatusMock).toHaveBeenCalledWith({
      accountId: tokenApproveTarget.accountId,
      networkId: tokenApproveTarget.networkId,
      txid: '0xApprove',
      expectedAccountAddress: '0xOwner',
      signal: expect.any(AbortSignal),
    });
    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
    // Still unknown, so the notice is neutral rather than a green success.
    expect(Toast.message).toHaveBeenCalledWith(pendingNotice);
    expect(Toast.success).not.toHaveBeenCalled();
    expect(Toast.warning).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('reports approval failure only for an explicit failed receipt', async () => {
    waitForTxFinalStatusMock.mockResolvedValueOnce(
      EOnChainHistoryTxStatus.Failed,
    );
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    act(() => {
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xFailed' }, signedTx: { txid: '' } },
      ]);
    });

    await waitFor(() => expect(result.current.approving).toBe(false));

    expect(Toast.warning).toHaveBeenCalledWith({
      title: ETranslations.swap_page_toast_approve_failed,
      message: ETranslations.global_try_again,
    });
    expect(Toast.success).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('continues after a successful receipt when one-shot allowance reconciliation lags', async () => {
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockRejectedValueOnce(new Error('Allowance indexing delayed'));
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    act(() => {
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xSuccess' }, signedTx: { txid: '' } },
      ]);
    });

    await waitFor(() => expect(onApprovedSubmit).toHaveBeenCalledTimes(1));

    expect(waitForTxFinalStatusMock).toHaveBeenCalledTimes(1);
    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(2);
    expect(Toast.error).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(Toast.warning).not.toHaveBeenCalled();
    expect(result.current.approving).toBe(false);
  });

  it('silently aborts receipt settlement when submit callback is replaced', async () => {
    const settlementDeferred = createDeferred<
      EOnChainHistoryTxStatus | undefined
    >();
    let settlementSignal: AbortSignal | undefined;
    waitForTxFinalStatusMock.mockImplementationOnce(({ signal }) => {
      settlementSignal = signal;
      return settlementDeferred.promise;
    });
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const previousSubmit = jest.fn().mockResolvedValue(undefined);
    const currentSubmit = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ onApprovedSubmit }: { onApprovedSubmit: () => Promise<void> }) =>
        useBorrowApproval({
          action: 'repay',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit,
        }),
      { initialProps: { onApprovedSubmit: previousSubmit } },
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    act(() => {
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xApprove' }, signedTx: { txid: '' } },
      ]);
    });

    expect(settlementSignal?.aborted).toBe(false);
    rerender({ onApprovedSubmit: currentSubmit });
    expect(settlementSignal?.aborted).toBe(true);
    expect(result.current.approving).toBe(false);

    await act(async () => {
      settlementDeferred.resolve(EOnChainHistoryTxStatus.Success);
      await settlementDeferred.promise;
    });

    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
    expect(previousSubmit).not.toHaveBeenCalled();
    expect(currentSubmit).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(Toast.warning).not.toHaveBeenCalled();
    expect(result.current.approving).toBe(false);
  });

  it('forces a max allowance for a full-close withdraw (gateway pulls the live aToken balance)', async () => {
    // The allowance covers the displayed amount exactly, but withdraw-all
    // executes withdrawETH(MaxUint) against the LIVE (interest-growing) aToken
    // balance — an exact allowance must still trigger a max re-approval.
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '5',
    });
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const onBeforeNavigateConfirm = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'withdraw',
        amountValue: '5',
        withdrawAll: true,
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });

    expect(onApprovedSubmit).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        approvesInfo: [
          expect.objectContaining({
            amount: '5',
            isMax: true,
            spender: tokenApproveTarget.spenderAddress,
          }),
        ],
      }),
    );
    expect(onBeforeNavigateConfirm).toHaveBeenCalledTimes(1);
    expect(onBeforeNavigateConfirm.mock.invocationCallOrder[0]).toBeLessThan(
      signatureConfirmMock.navigationToTxConfirm.mock.invocationCallOrder[0],
    );
  });

  it('submits directly when a partial withdraw allowance is already sufficient', async () => {
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '5',
    });
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'withdraw',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });

    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale USDT reset dialog confirmation', async () => {
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '1',
    });
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useBorrowApproval({
          action: 'repay',
          amountValue: '5',
          repayAll: true,
          approveType: EApproveType.Legacy,
          approveTarget: {
            ...tokenApproveTarget,
            accountId,
            token: {
              ...tokenApproveTarget.token,
              address: '0xUSDT',
              decimals: 6,
              name: 'Tether USD',
              symbol: 'USDT',
            },
          },
          onApprovedSubmit,
        }),
      { initialProps: { accountId: 'account-id' } },
    );

    await act(async () => {
      await result.current.onApprove();
    });
    const dialog = (
      Dialog.show as unknown as {
        mock: { calls: [{ onConfirm: () => void }][] };
      }
    ).mock.calls[0][0];

    rerender({ accountId: 'next-account-id' });
    act(() => {
      dialog.onConfirm();
    });

    expect(backgroundMock.serviceAccount.getAccount).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
    expect(result.current.approving).toBe(false);
  });

  it('persists the E-Mode pending tag on a USDT reset approval', async () => {
    const stakingInfo = {
      label: EEarnLabels.Borrow,
      protocol: 'Aave',
      tags: ['Borrow', 'borrow:aave:repay'],
    };
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '1',
    });
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        repayAll: true,
        approveType: EApproveType.Legacy,
        approveTarget: {
          accountId: 'account-id',
          networkId: 'evm--1',
          spenderAddress: '0xMarket',
          token: {
            address: '0xUSDT',
            decimals: 6,
            isNative: false,
            name: 'Tether USD',
            networkId: 'evm--1',
            symbol: 'USDT',
          },
        },
        stakingInfo,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });
    expect(Dialog.show).toHaveBeenCalledTimes(1);

    const dialog = (
      Dialog.show as unknown as {
        mock: { calls: [{ onConfirm: () => void }][] };
      }
    ).mock.calls[0][0];
    act(() => {
      dialog.onConfirm();
    });
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ stakingInfo }),
      ),
    );
  });

  it('keeps the default unmount guard at the approval navigation boundary', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    let unmountApprovalOwner = () => {};
    const onBeforeNavigateConfirm = jest.fn(async () => {
      unmountApprovalOwner();
    });
    const { result, unmount } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm,
      }),
    );
    unmountApprovalOwner = unmount;
    const onApprove = result.current.onApprove;

    await act(async () => {
      await onApprove();
    });

    expect(onBeforeNavigateConfirm).toHaveBeenCalledTimes(1);
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    confirmParams.onSuccess([
      { decodedTx: { txid: '0xLate' }, signedTx: { txid: '' } },
    ]);
    await Promise.resolve();

    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('continues an opted-in approval after its dialog owner closes', async () => {
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '5' });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    let unmountApprovalOwner = () => {};
    const onBeforeNavigateConfirm = jest.fn(async () => {
      unmountApprovalOwner();
    });
    const { result, unmount } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm,
        allowApprovalContinuationAfterUnmount: true,
      }),
    );
    unmountApprovalOwner = unmount;
    const onApprove = result.current.onApprove;

    await act(async () => {
      await onApprove();
    });

    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    confirmParams.onSuccess([
      { decodedTx: { txid: '0xApprove' }, signedTx: { txid: '' } },
    ]);

    await waitFor(() => expect(onApprovedSubmit).toHaveBeenCalledTimes(1));
    expect(onApprovedSubmit).toHaveBeenCalledWith('0xOwner');
  });

  it('reports a detached business submission failure exactly once', async () => {
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '5' });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest
      .fn()
      .mockRejectedValue(new Error('Business build failed'));
    let unmountApprovalOwner = () => {};
    const { result, unmount } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm: async () => {
          unmountApprovalOwner();
        },
        allowApprovalContinuationAfterUnmount: true,
      }),
    );
    unmountApprovalOwner = unmount;
    const onApprove = result.current.onApprove;

    await act(async () => {
      await onApprove();
    });

    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    confirmParams.onSuccess([
      { decodedTx: { txid: '0xApprove' }, signedTx: { txid: '' } },
    ]);

    await waitFor(() => expect(onApprovedSubmit).toHaveBeenCalledTimes(1));
    expect(Toast.error).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledWith({
      title: 'Business build failed',
    });
  });

  it.each(['onCancel', 'onFail'] as const)(
    'makes %s terminal for an opted-in detached approval',
    async (terminalCallback) => {
      signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
      const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
      let unmountApprovalOwner = () => {};
      const { result, unmount } = renderHook(() =>
        useBorrowApproval({
          action: 'repay',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit,
          onBeforeNavigateConfirm: async () => {
            unmountApprovalOwner();
          },
          allowApprovalContinuationAfterUnmount: true,
        }),
      );
      unmountApprovalOwner = unmount;
      const onApprove = result.current.onApprove;

      await act(async () => {
        await onApprove();
      });

      const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as {
        onSuccess: (
          data: {
            decodedTx: { txid: string };
            signedTx: { txid: string };
          }[],
        ) => void;
        onCancel: () => void;
        onFail: () => void;
      };
      confirmParams[terminalCallback]();
      confirmParams.onSuccess([
        { decodedTx: { txid: '0xLate' }, signedTx: { txid: '' } },
      ]);
      await Promise.resolve();

      expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(1);
      expect(onApprovedSubmit).not.toHaveBeenCalled();
    },
  );

  it('keeps an opted-in USDT reset approval alive after dialog close', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '1' })
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({
        allowanceParsed: '340282366920938463463374607431768211456',
      });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    backgroundMock.serviceStaking.borrowBuildRepayTransaction
      .mockReset()
      .mockResolvedValue({ tx: '{"to":"0xPool"}', orderId: 'repay-order' });
    let unmountApprovalOwner = () => {};
    let approvalOwnerUnmounted = false;
    const onBeforeNavigateConfirm = jest.fn(async () => {
      if (!approvalOwnerUnmounted) {
        approvalOwnerUnmounted = true;
        unmountApprovalOwner();
      }
    });
    const { result, unmount } = renderHook(() => {
      const repay = useUniversalBorrowRepay({
        accountId: 'account-id',
        networkId: 'evm--1',
      });
      const submitTask = async (
        accountAddress: string,
        workflowHandoff: IBorrowWorkflowHandoff,
      ) => {
        await onApprovedSubmit(accountAddress, workflowHandoff);
        await repay({
          amount: '5',
          provider: 'aave',
          marketAddress: '0xMarket',
          reserveAddress: '0xToken',
          accountAddress,
          workflowHandoff,
          canContinueAfterOwnerClose: () => approvalOwnerUnmounted,
        });
      };
      return useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        repayAll: true,
        approveType: EApproveType.Legacy,
        approveTarget: {
          ...tokenApproveTarget,
          token: {
            ...tokenApproveTarget.token,
            address: '0xUSDT',
            decimals: 6,
            name: 'Tether USD',
            symbol: 'USDT',
          },
        },
        onApprovedSubmit,
        onApprovedTaskSubmit: submitTask,
        onBeforeNavigateConfirm,
        allowApprovalContinuationAfterUnmount: true,
      });
    });
    unmountApprovalOwner = unmount;

    await act(async () => {
      await result.current.onApprove();
    });
    const resetDialog = (
      Dialog.show as unknown as {
        mock: { calls: [{ onConfirm: () => void }][] };
      }
    ).mock.calls[0][0];
    resetDialog.onConfirm();

    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );
    const confirmParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    confirmParams.onSuccess([
      { decodedTx: { txid: '0xReset' }, signedTx: { txid: '' } },
    ]);

    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      ),
    );
    const maxApprovalParams = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[1][0] as {
      approvesInfo: { amount: string; isMax?: boolean }[];
      onSuccess: (
        data: {
          decodedTx: { txid: string };
          signedTx: { txid: string };
        }[],
      ) => void;
    };
    expect(maxApprovalParams.approvesInfo[0]).toEqual(
      expect.objectContaining({
        amount: '5',
        isMax: true,
      }),
    );
    maxApprovalParams.onSuccess([
      { decodedTx: { txid: '0xMaxApprove' }, signedTx: { txid: '' } },
    ]);

    await waitFor(() => expect(onApprovedSubmit).toHaveBeenCalledTimes(1));
    expect(workflowSpy).toHaveBeenCalledTimes(1);
    const workflow = workflowSpy.mock.results[0].value as ReturnType<
      typeof approvalWorkflowModule.createBorrowApprovalWorkflow
    >;
    expect(workflow.getTask().steps.map((step) => step.id)).toEqual([
      'reset',
      'approve',
      'prepareBusiness',
      'business',
    ]);
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        3,
      ),
    );
    expect(workflow.getTask().steps[0].status.type).toBe('succeeded');
    expect(workflow.getTask().steps[1].status.type).toBe('succeeded');
    expect(workflow.getTask().steps[2].status.type).toBe('completed');
    expect(workflow.getTask().steps[3].status.type).toBe('awaitingUser');
    expect(waitForTxFinalStatusMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        txid: '0xReset',
        expectedAccountAddress: '0xOwner',
      }),
    );
    expect(waitForTxFinalStatusMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        txid: '0xMaxApprove',
        expectedAccountAddress: '0xOwner',
      }),
    );
    expect(allowanceMock.fetchAllowanceResponse).toHaveBeenCalledTimes(3);
    expect(onBeforeNavigateConfirm).toHaveBeenCalledTimes(2);
  });

  it('resumes the same USDT reset task only after the user acts again', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '1' })
      .mockResolvedValue({ allowanceParsed: '0' });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    backgroundMock.serviceStaking.borrowBuildRepayTransaction
      .mockReset()
      .mockResolvedValue({ tx: '{"to":"0xPool"}', orderId: 'repay-order' });
    const { result } = renderHook(() => {
      const repay = useUniversalBorrowRepay({
        accountId: 'account-id',
        networkId: 'evm--1',
      });
      const submit = useCallback(
        async (
          accountAddress?: string,
          workflowHandoff?: IBorrowWorkflowHandoff,
        ) => {
          await repay({
            amount: '5',
            provider: 'aave',
            marketAddress: '0xMarket',
            reserveAddress: '0xToken',
            accountAddress,
            workflowHandoff,
          });
        },
        [repay],
      );
      return useBorrowApproval({
        action: 'repay',
        providerName: 'aave',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: {
          ...tokenApproveTarget,
          token: {
            ...tokenApproveTarget.token,
            address: '0xUSDT',
            decimals: 6,
            symbol: 'USDT',
          },
        },
        onApprovedSubmit: submit,
        onApprovedTaskSubmit: submit,
      });
    });
    await act(async () => {
      await result.current.onApprove();
    });
    const dialog = (Dialog.show as jest.Mock).mock.calls[0][0] as {
      onConfirm: () => void;
    };
    act(() => dialog.onConfirm());
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );
    const reset = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    reset.onSuccess([
      { signedTx: { txid: '0xReset' }, decodedTx: { txid: '0xReset' } },
    ]);
    await waitFor(() => expect(result.current.approving).toBe(false));
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.onApprove();
    });
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      ),
    );
    const approval = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[1][0] as { onSuccess: (data: unknown[]) => void };
    approval.onSuccess([
      { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
    ]);
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        3,
      ),
    );
    expect(workflowSpy).toHaveBeenCalledTimes(1);
    const workflow = workflowSpy.mock.results[0].value as ReturnType<
      typeof approvalWorkflowModule.createBorrowApprovalWorkflow
    >;
    expect(workflow.getTask().steps.map((step) => step.id)).toEqual([
      'reset',
      'resumeApproval',
      'approve',
      'prepareBusiness',
      'business',
    ]);
    expect(workflow.getTask().steps[4].status.type).toBe('awaitingUser');
  });

  it('cancels a paused USDT task when the amount changes', async () => {
    const workflowSpy = jest.mocked(
      approvalWorkflowModule.createBorrowApprovalWorkflow,
    );
    workflowSpy.mockClear();
    allowanceMock.fetchAllowanceResponse
      .mockResolvedValueOnce({ allowanceParsed: '1' })
      .mockResolvedValue({ allowanceParsed: '0' });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const submit = jest.fn().mockResolvedValue(undefined);
    const target = {
      ...tokenApproveTarget,
      token: {
        ...tokenApproveTarget.token,
        address: '0xUSDT',
        decimals: 6,
        symbol: 'USDT',
      },
    };
    const { result, rerender } = renderHook<
      ReturnType<typeof useBorrowApproval>,
      { amount: string }
    >(
      ({ amount }) =>
        useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: amount,
          approveType: EApproveType.Legacy,
          approveTarget: target,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
        }),
      { initialProps: { amount: '5' } },
    );
    await act(async () => {
      await result.current.onApprove();
    });
    const dialog = (Dialog.show as jest.Mock).mock.calls[0][0] as {
      onConfirm: () => void;
    };
    act(() => dialog.onConfirm());
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      ),
    );
    const reset = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as { onSuccess: (data: unknown[]) => void };
    reset.onSuccess([
      { signedTx: { txid: '0xReset' }, decodedTx: { txid: '0xReset' } },
    ]);
    await waitFor(() => expect(result.current.approving).toBe(false));
    rerender({ amount: '6' });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.onApprove();
    });
    await waitFor(() =>
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      ),
    );
    expect(workflowSpy).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('useBorrowApproval risk disclaimer gate (OK-59196)', () => {
  it('blocks the approve step when the disclaimer is declined', async () => {
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    mockEnsureRiskAccepted.mockResolvedValue(false);
    backgroundMock.serviceStaking.getBorrowManagePage.mockResolvedValue({
      borrowAllowance: '0',
    });

    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'borrow',
        providerName: 'aave',
        amountValue: '5',
        borrowDelegationApproveTarget: delegationTarget,
        onApprovedSubmit,
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });

    expect(mockEnsureRiskAccepted).toHaveBeenCalledWith(
      expect.objectContaining({ provider: delegationTarget.provider }),
    );
    // Bailed out before taking the approving lock, so the footer never sticks.
    expect(result.current.approving).toBe(false);
    expect(result.current.approvalProgressStarted).toBe(false);
    expect(onApprovedSubmit).not.toHaveBeenCalled();
    expect(
      backgroundMock.serviceStaking.getBorrowManagePage,
    ).not.toHaveBeenCalled();
  });

  it('falls back to providerName when there is no delegation target', async () => {
    mockEnsureRiskAccepted.mockResolvedValue(false);

    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        providerName: 'kamino',
        amountValue: '5',
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: jest.fn(),
      }),
    );

    await act(async () => {
      await result.current.onApprove();
    });

    expect(mockEnsureRiskAccepted).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'kamino' }),
    );
  });

  it('rejects approval signing when the same account id resolves to a different address', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceAccount.getAccount.mockResolvedValue({
      address: '0xOwner',
    });
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOwner',
    );
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit: jest.fn(),
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    const confirmation = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onBeforeSend?: () => Promise<void>;
    };
    expect(confirmation.onBeforeSend).toBeDefined();
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOther',
    );
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
  });

  it('blocks continuation when the account address changes after the dialog owner is gone', async () => {
    (Toast.error as jest.Mock).mockReset();
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceAccount.getAccount.mockResolvedValue({
      address: '0xOwner',
    });
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOwner',
    );
    waitForTxFinalStatusMock.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
    signatureConfirmMock.navigationToTxConfirm.mockResolvedValue(undefined);
    const onApprovedSubmit = jest.fn().mockResolvedValue(undefined);
    let unmountOwner = () => {};
    const { result, unmount } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm: async () => unmountOwner(),
        allowApprovalContinuationAfterUnmount: true,
      }),
    );
    unmountOwner = unmount;
    await act(async () => {
      await result.current.onApprove();
    });
    const confirmation = signatureConfirmMock.navigationToTxConfirm.mock
      .calls[0][0] as {
      onSuccess: (
        data: { signedTx: { txid: string }; decodedTx: { txid: string } }[],
      ) => void;
    };
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOther',
    );
    confirmation.onSuccess([
      { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
    ]);
    await waitFor(() => expect(Toast.error).toHaveBeenCalled());
    expect(onApprovedSubmit).not.toHaveBeenCalled();
  });

  it('stops approval cleanly when closing the dialog fails', async () => {
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceAccount.getAccount.mockResolvedValue({
      address: '0xOwner',
    });
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      '0xOwner',
    );
    allowanceMock.fetchAllowanceResponse.mockResolvedValue({
      allowanceParsed: '0',
    });
    (Toast.error as jest.Mock).mockReset();
    const onApprovedSubmit = jest.fn();
    const { result } = renderHook(() =>
      useBorrowApproval({
        action: 'repay',
        amountValue: '5',
        approveType: EApproveType.Legacy,
        approveTarget: tokenApproveTarget,
        onApprovedSubmit,
        onBeforeNavigateConfirm: async () => {
          throw new OneKeyLocalError('close failed');
        },
        allowApprovalContinuationAfterUnmount: true,
      }),
    );
    await act(async () => {
      await result.current.onApprove();
    });
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    expect(onApprovedSubmit).not.toHaveBeenCalled();
    expect(result.current.approving).toBe(false);
    expect(Toast.error).toHaveBeenCalledWith({ title: 'close failed' });
  });

  it.each([
    { addressChanged: false, synchronousSuccess: false },
    { addressChanged: true, synchronousSuccess: false },
    { addressChanged: false, synchronousSuccess: true },
  ])(
    'keeps the approval owner bound through detached repay: %j',
    async ({ addressChanged, synchronousSuccess }) => {
      const workflowSpy = jest.mocked(
        approvalWorkflowModule.createBorrowApprovalWorkflow,
      );
      workflowSpy.mockClear();
      (Toast.error as jest.Mock).mockReset();
      signatureConfirmMock.navigationToTxConfirm
        .mockReset()
        .mockResolvedValue(undefined);
      mockEnsureRiskAccepted.mockResolvedValue(true);
      backgroundMock.serviceAccount.getAccount.mockResolvedValue({
        address: '0xOwner',
      });
      backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        '0xOwner',
      );
      backgroundMock.serviceStaking.borrowBuildRepayTransaction
        .mockReset()
        .mockResolvedValue({ tx: '{"to":"0xPool"}', orderId: 'order-1' });
      backgroundMock.serviceStaking.addEarnOrder
        .mockReset()
        .mockResolvedValue(undefined);
      if (synchronousSuccess) {
        signatureConfirmMock.navigationToTxConfirm.mockImplementationOnce(
          async () => undefined,
        );
        signatureConfirmMock.navigationToTxConfirm.mockImplementationOnce(
          async ({
            onBeforeSend,
            onSuccess,
          }: {
            onBeforeSend: () => Promise<void>;
            onSuccess: (data: unknown[]) => Promise<void> | void;
          }) => {
            await onBeforeSend();
            await onSuccess([
              {
                signedTx: { txid: '0xRepay' },
                decodedTx: { txid: '0xRepay', status: 'Pending' },
              },
            ]);
          },
        );
      }
      allowanceMock.fetchAllowanceResponse.mockResolvedValue({
        allowanceParsed: '0',
      });
      waitForTxFinalStatusMock.mockResolvedValue(
        EOnChainHistoryTxStatus.Success,
      );
      let closed = false;
      let unmountOwner = () => {};
      const { result, unmount } = renderHook(() => {
        const repay = useUniversalBorrowRepay({
          accountId: 'account-id',
          networkId: 'evm--1',
        });
        const onApprovedSubmit = useCallback(
          async (
            accountAddress?: string,
            workflowHandoff?: IBorrowWorkflowHandoff,
          ) => {
            await repay({
              amount: '5',
              provider: 'aave',
              marketAddress: '0xMarket',
              reserveAddress: '0xToken',
              accountAddress,
              workflowHandoff,
              canContinueAfterOwnerClose: () => closed,
            });
          },
          [repay],
        );
        return useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit,
          onApprovedTaskSubmit: onApprovedSubmit,
          onBeforeNavigateConfirm: async () => {
            closed = true;
            unmountOwner();
          },
          allowApprovalContinuationAfterUnmount: true,
        });
      });
      unmountOwner = unmount;
      await act(async () => {
        await result.current.onApprove();
      });
      const approval = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as {
        onSuccess: (
          data: { signedTx: { txid: string }; decodedTx: { txid: string } }[],
        ) => void;
      };
      if (addressChanged)
        backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
          '0xOther',
        );
      approval.onSuccess([
        { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
      ]);
      if (addressChanged) {
        await waitFor(() => expect(Toast.error).toHaveBeenCalled());
        expect(
          backgroundMock.serviceStaking.borrowBuildRepayTransaction,
        ).not.toHaveBeenCalled();
        expect(
          signatureConfirmMock.navigationToTxConfirm,
        ).toHaveBeenCalledTimes(1);
      } else {
        await waitFor(() =>
          expect(
            signatureConfirmMock.navigationToTxConfirm,
          ).toHaveBeenCalledTimes(2),
        );
        expect(
          backgroundMock.serviceStaking.borrowBuildRepayTransaction,
        ).toHaveBeenCalledTimes(1);
        expect(workflowSpy).toHaveBeenCalledTimes(1);
        const workflow = workflowSpy.mock.results[0].value as ReturnType<
          typeof approvalWorkflowModule.createBorrowApprovalWorkflow
        >;
        const task = workflow.getTask();
        expect(task.steps.map((step) => step.id)).toEqual([
          'approve',
          'prepareBusiness',
          'business',
        ]);
        if (!synchronousSuccess) {
          expect(task.steps[2].status.type).toBe('awaitingUser');
          const business = signatureConfirmMock.navigationToTxConfirm.mock
            .calls[1][0] as {
            onBeforeSend: () => Promise<void>;
            onSuccess: (data: unknown[]) => Promise<void> | void;
          };
          await act(async () => {
            await business.onBeforeSend();
            await business.onSuccess([
              {
                signedTx: { txid: '0xRepay' },
                decodedTx: { txid: '0xRepay', status: 'Pending' },
              },
            ]);
          });
        }
        expect(workflow.getTask().steps[2].status).toEqual({
          type: 'handedOff',
          txid: '0xRepay',
        });
        expect(
          backgroundMock.serviceStaking.addEarnOrder,
        ).toHaveBeenCalledTimes(1);
      }
    },
  );

  it.each(['fact-first', 'success-first'] as const)(
    'retains a late business broadcast for the original task after cancel and address change: %s',
    async (order) => {
      const workflowSpy = jest.mocked(
        approvalWorkflowModule.createBorrowApprovalWorkflow,
      );
      workflowSpy.mockClear();
      signatureConfirmMock.navigationToTxConfirm
        .mockReset()
        .mockResolvedValue(undefined);
      backgroundMock.serviceAccount.getAccount.mockResolvedValue({
        address: '0xOwner',
      });
      backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        '0xOwner',
      );
      backgroundMock.serviceStaking.borrowBuildRepayTransaction.mockResolvedValue(
        { tx: '{"to":"0xPool"}', orderId: 'order-1' },
      );
      backgroundMock.serviceStaking.addEarnOrder
        .mockReset()
        .mockResolvedValue({ localStatus: 'saved', remoteStatus: 'synced' });
      allowanceMock.fetchAllowanceResponse.mockResolvedValue({
        allowanceParsed: '0',
      });
      waitForTxFinalStatusMock.mockResolvedValue(
        EOnChainHistoryTxStatus.Success,
      );
      const onSuccess = jest.fn();
      let closed = false;
      let unmountOwner = () => {};
      const { result, unmount } = renderHook(() => {
        const repay = useUniversalBorrowRepay({
          accountId: 'account-id',
          networkId: 'evm--1',
        });
        const submit = useCallback(
          async (
            accountAddress?: string,
            workflowHandoff?: IBorrowWorkflowHandoff,
          ) => {
            await repay({
              amount: '5',
              provider: 'aave',
              marketAddress: '0xMarket',
              reserveAddress: '0xToken',
              accountAddress,
              workflowHandoff,
              canContinueAfterOwnerClose: () => closed,
              onSuccess,
            });
          },
          [repay],
        );
        return useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
          onBeforeNavigateConfirm: () => {
            closed = true;
            unmountOwner();
          },
          allowApprovalContinuationAfterUnmount: true,
        });
      });
      unmountOwner = unmount;
      await act(async () => {
        await result.current.onApprove();
      });
      const approval = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as { onSuccess: (data: unknown[]) => void };
      approval.onSuccess([
        { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
      ]);
      await waitFor(() =>
        expect(
          signatureConfirmMock.navigationToTxConfirm,
        ).toHaveBeenCalledTimes(2),
      );
      const business = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[1][0] as {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
        onLateBroadcastAccepted: (fact: {
          uuid: string;
          accountId: string;
          networkId: string;
          txid: string;
        }) => Promise<void>;
        onSuccess: (data: unknown[]) => Promise<void> | void;
      };
      await act(async () => {
        await business.onBeforeSend();
        business.onCancel();
        backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
          '0xOther',
        );
        const fact = {
          uuid: 'request-1',
          accountId: 'account-id',
          networkId: 'evm--1',
          txid: '0xRepay',
        };
        const data = [
          {
            signedTx: { txid: '0xRepay' },
            decodedTx: { txid: '0xRepay', status: 'Pending' },
          },
        ];
        if (order === 'fact-first') {
          await business.onLateBroadcastAccepted(fact);
          await business.onSuccess(data);
        } else {
          await business.onSuccess(data);
          await business.onLateBroadcastAccepted(fact);
        }
      });
      const workflow = workflowSpy.mock.results[0].value as ReturnType<
        typeof approvalWorkflowModule.createBorrowApprovalWorkflow
      >;
      expect(workflow.getTask().steps[2].status).toEqual({
        type: 'unknown',
        txid: '0xRepay',
        chainConfirmed: false,
      });
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      );
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledWith(
        expect.objectContaining({ orderId: 'order-1', txId: '0xRepay' }),
        { remoteSync: 'once', preserveExistingTx: true },
      );
      expect(onSuccess).not.toHaveBeenCalled();
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
    },
  );

  it.each(['order', 'settlement'] as const)(
    'records a repay and reports it when an account read during %s differs',
    async (waitAt) => {
      signatureConfirmMock.navigationToTxConfirm
        .mockReset()
        .mockResolvedValue(undefined);
      backgroundMock.serviceAccount.getAccount.mockResolvedValue({
        address: '0xOwner',
      });
      backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        '0xOwner',
      );
      backgroundMock.serviceStaking.borrowBuildRepayTransaction.mockResolvedValue(
        { tx: '{"to":"0xPool"}', orderId: 'order-1' },
      );
      const gate = createDeferred<void>();
      backgroundMock.serviceStaking.addEarnOrder
        .mockReset()
        .mockImplementation(async () => {
          if (waitAt === 'order') await gate.promise;
        });
      jest
        .mocked(showDeFiActionTxConfirmDialog)
        .mockResolvedValue(EOnChainHistoryTxStatus.Success);
      allowanceMock.fetchAllowanceResponse.mockResolvedValue({
        allowanceParsed: '0',
      });
      waitForTxFinalStatusMock.mockResolvedValue(
        EOnChainHistoryTxStatus.Success,
      );
      const onSuccess = jest.fn();
      const onSettleResult = jest.fn(async () => {
        if (waitAt === 'settlement') await gate.promise;
      });
      let closed = false;
      let unmountOwner = () => {};
      const { result, unmount } = renderHook(() => {
        const repay = useUniversalBorrowRepay({
          accountId: 'account-id',
          networkId: 'evm--1',
        });
        const submit = useCallback(
          async (
            accountAddress?: string,
            workflowHandoff?: IBorrowWorkflowHandoff,
          ) => {
            await repay({
              amount: '5',
              provider: 'aave',
              marketAddress: '0xMarket',
              reserveAddress: '0xToken',
              accountAddress,
              workflowHandoff,
              canContinueAfterOwnerClose: () => closed,
              onSuccess,
              onSettleResult:
                waitAt === 'settlement' ? onSettleResult : undefined,
              stakingInfo:
                waitAt === 'settlement'
                  ? { protocol: 'Aave', label: EEarnLabels.Repay, tags: [] }
                  : undefined,
            });
          },
          [repay],
        );
        return useBorrowApproval({
          action: 'repay',
          providerName: 'aave',
          amountValue: '5',
          approveType: EApproveType.Legacy,
          approveTarget: tokenApproveTarget,
          onApprovedSubmit: submit,
          onApprovedTaskSubmit: submit,
          onBeforeNavigateConfirm: () => {
            closed = true;
            unmountOwner();
          },
          allowApprovalContinuationAfterUnmount: true,
        });
      });
      unmountOwner = unmount;
      await act(async () => {
        await result.current.onApprove();
      });
      const approval = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[0][0] as { onSuccess: (data: unknown[]) => void };
      approval.onSuccess([
        { signedTx: { txid: '0xApprove' }, decodedTx: { txid: '0xApprove' } },
      ]);
      await waitFor(() =>
        expect(
          signatureConfirmMock.navigationToTxConfirm,
        ).toHaveBeenCalledTimes(2),
      );
      const business = signatureConfirmMock.navigationToTxConfirm.mock
        .calls[1][0] as {
        onBeforeSend: () => Promise<void>;
        onSuccess: (data: unknown[]) => Promise<void>;
      };
      await business.onBeforeSend();
      let success: Promise<void> | undefined;
      act(() => {
        success = business.onSuccess([
          {
            signedTx: { txid: '0xRepay' },
            decodedTx: { txid: '0xRepay', status: 'Pending' },
          },
        ]);
      });
      if (waitAt === 'order')
        await waitFor(() =>
          expect(
            backgroundMock.serviceStaking.addEarnOrder,
          ).toHaveBeenCalledTimes(1),
        );
      else await waitFor(() => expect(onSettleResult).toHaveBeenCalledTimes(1));
      backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        '0xOther',
      );
      await act(async () => {
        gate.resolve();
        await success;
      });
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      );
      // The account was checked before the send: the result goes to the
      // repay that sent it
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
    },
  );
});
