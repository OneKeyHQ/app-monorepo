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

// Mock the leaf module directly — in the harness, Metro's `export *` creates
// non-configurable getter descriptors on barrel modules, so mutating the barrel
// fails silently. Mocking the leaf ensures the getter chain resolves to our mock.
jest.mock('@onekeyhq/components/src/actions/Toast', () => ({
  __esModule: true,
  Toast: {
    error: jest.fn(),
    message: jest.fn(),
  },
}));

jest.mock('@onekeyhq/components', () => ({
  __esModule: true,
  Toast: {
    error: jest.fn(),
    message: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => {
  const navigationToTxConfirm = jest.fn();

  (globalThis as any).__borrowSignatureConfirmMock = {
    navigationToTxConfirm,
  };

  return {
    __esModule: true,
    useSignatureConfirm: () => ({
      navigationToTxConfirm,
    }),
  };
});

jest.mock('./borrowLutTaskRegistry', () => {
  const actual = jest.requireActual<typeof import('./borrowLutTaskRegistry')>(
    './borrowLutTaskRegistry',
  );
  type IController = { getTask: () => unknown };
  let registry = actual.createBorrowLutTaskRegistry<IController>();
  Object.defineProperty(globalThis, '__resetBorrowLutTestRegistry', {
    configurable: true,
    value: () => {
      registry = actual.createBorrowLutTaskRegistry<IController>();
    },
  });
  return {
    createBorrowLutTaskRegistry: () => ({
      find: (...args: Parameters<typeof registry.find>) =>
        registry.find(...args),
      findReservation: (...args: Parameters<typeof registry.findReservation>) =>
        registry.findReservation(...args),
      reserve: (...args: Parameters<typeof registry.reserve>) => {
        const reservation = registry.reserve(...args);
        if (reservation.type === 'reserved') {
          Object.defineProperty(globalThis, '__borrowLastLutController', {
            configurable: true,
            value: args[1],
          });
        }
        return reservation;
      },
      replace: (...args: Parameters<typeof registry.replace>) =>
        registry.replace(...args),
      release: (...args: Parameters<typeof registry.release>) =>
        registry.release(...args),
    }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const serviceStaking = {
    addEarnOrder: jest.fn(),
    getEarnOrderDetail: jest.fn(),
    getBorrowRepayWithCollateralQuote: jest.fn(),
    borrowBuildRepayWithCollateralTransaction: jest.fn(),
    borrowBuildSetupLutTransaction: jest.fn(),
    borrowBuildSupplyTransaction: jest.fn(),
    borrowSwitchCheckEMode: jest.fn(),
    getBorrowTransactionConfirmation: jest.fn(),
    updateEarnOrder: jest.fn(),
    updateOrderStatusByTxId: jest.fn(),
    waitForSolTxFinalized: jest.fn(),
  };

  const serviceAccount = {
    getAccountAddressForApi: jest
      .fn()
      .mockResolvedValue('test-account-address'),
  };
  (globalThis as any).__borrowBackgroundMock = {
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

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual('@onekeyhq/shared/src/utils/timerUtils').default,
    wait: jest.fn().mockResolvedValue(undefined),
  },
}));

// The confirming sheet is UI (pulls Dialog / expo openUrl); the hook only needs
// it as a side effect, so stub it for these logic tests.
jest.mock(
  '@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult',
  () => ({
    __esModule: true,
    showDeFiActionTxConfirmDialog: jest.fn().mockResolvedValue(undefined),
  }),
);

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { Toast } from '@onekeyhq/components';
import { showDeFiActionTxConfirmDialog } from '@onekeyhq/kit/src/components/DeFi/DeFiActionTxConfirmResult';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import {
  useUniversalBorrowRepay,
  useUniversalBorrowRepayWithCollateral,
  useUniversalBorrowSetCollateral,
  useUniversalBorrowSetEMode,
  useUniversalBorrowSupply,
  useUniversalBorrowWithdraw,
} from './useUniversalBorrowHooks';

// In the harness, Metro's export * creates non-configurable getters so
// jest.mock('@onekeyhq/components') can't replace the Toast export.
// Instead, spy on the Toast object's error method directly — the object
// itself is a plain mutable const, only the module re-export is read-only.
const toastErrorSpy = jest.spyOn(Toast, 'error').mockImplementation(jest.fn());
// A OneKey error's failure toast goes through the global error toast
const showToastOfErrorSpy = jest
  .spyOn(errorToastUtils, 'showToastOfError')
  .mockImplementation(jest.fn());

const signatureConfirmMock = (globalThis as any)
  .__borrowSignatureConfirmMock as {
  navigationToTxConfirm: jest.Mock;
};
const backgroundMock = (globalThis as any).__borrowBackgroundMock as {
  serviceAccount: { getAccountAddressForApi: jest.Mock };
  serviceStaking: {
    addEarnOrder: jest.Mock;
    getEarnOrderDetail: jest.Mock;
    getBorrowRepayWithCollateralQuote: jest.Mock;
    borrowBuildRepayWithCollateralTransaction: jest.Mock;
    borrowBuildSetupLutTransaction: jest.Mock;
    updateEarnOrder: jest.Mock;
    updateOrderStatusByTxId: jest.Mock;
    waitForSolTxFinalized: jest.Mock;
    borrowBuildSupplyTransaction: jest.Mock;
    borrowSwitchCheckEMode: jest.Mock;
    getBorrowTransactionConfirmation: jest.Mock;
  };
};

type ITestBorrowConfirm = {
  onBeforeSend: () => Promise<void>;
  onCancel: () => void;
  onFail: (error: Error) => void;
  onSuccess: (data: unknown[]) => void;
  onSafePreSendFail?: (error: Error) => void;
  onConfirmationFail?: (error: Error) => void;
  onLateBroadcastAccepted: (fact: {
    uuid: string;
    accountId: string;
    networkId: string;
    txid: string;
  }) => Promise<void>;
};

describe('useUniversalBorrowRepayWithCollateral', () => {
  beforeEach(() => {
    (
      globalThis as typeof globalThis & {
        __resetBorrowLutTestRegistry: () => void;
      }
    ).__resetBorrowLutTestRegistry();
    jest.mocked(showDeFiActionTxConfirmDialog).mockClear();
    backgroundMock.serviceAccount.getAccountAddressForApi
      .mockReset()
      .mockResolvedValue('test-account-address');
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    backgroundMock.serviceStaking.addEarnOrder.mockReset();
    backgroundMock.serviceStaking.getEarnOrderDetail.mockReset();
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockReset();
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockReset();
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockReset();
    backgroundMock.serviceStaking.updateEarnOrder.mockReset();
    backgroundMock.serviceStaking.updateOrderStatusByTxId.mockReset();
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockReset();
    toastErrorSpy.mockClear();
    showToastOfErrorSpy.mockClear();
  });

  it('rebuilds a LUT after an unsigned build failure', async () => {
    const build = backgroundMock.serviceStaking.borrowBuildSetupLutTransaction;
    build
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ tx: '{}', orderId: 'setup-order' });
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({ onCancel }: ITestBorrowConfirm) => onCancel(),
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );
    const request = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market-address',
      reserveAddress: 'reserve-address',
      collateralReserveAddress: 'collateral-reserve-address',
      needsSetupLut: true,
    };
    await act(async () => {
      await result.current(request);
    });
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    await act(async () => {
      await result.current(request);
    });
    expect(build).toHaveBeenCalledTimes(2);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
  });

  it.each(['setup', 'repay'] as const)(
    'takes another Confirm on the %s confirmation after a failed attempt, and opens a new one once it is closed',
    async (step) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        {
          tx: '{}',
          orderId: 'safe-setup-order',
        },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        {
          tx: '{}',
          orderId: 'safe-repay-order',
        },
      );
      signatureConfirmMock.navigationToTxConfirm
        .mockImplementationOnce(
          async ({
            onBeforeSend,
            onSafePreSendFail,
            onConfirmationFail,
            onCancel,
          }: ITestBorrowConfirm) => {
            // A wrong password, then an RPC error: the page stays open and
            // its Confirm sends again
            await onBeforeSend();
            onSafePreSendFail?.(new Error('Wrong password'));
            await onBeforeSend();
            onConfirmationFail?.(new Error('RPC error'));
            onCancel();
          },
        )
        .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
          onCancel(),
        );
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: `safe-retry-${step}`,
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: step === 'setup',
      };
      await act(async () => {
        expect(await result.current(params)).toBe(false);
        expect(await result.current(params)).toBe(false);
      });
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
      expect(backgroundMock.serviceStaking.addEarnOrder).not.toHaveBeenCalled();
    },
  );

  it.each([
    'synced',
    'notTracked',
    'localFailed',
    'remoteUnknown',
    'existingOrder',
  ] as const)(
    'starts a new intent from a fresh quote after a late repay, whatever its recording (%s)',
    async (recording) => {
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        {
          tx: '{}',
          orderId: recording === 'notTracked' ? undefined : 'late-repay-order',
        },
      );
      const recordingResults = {
        synced: { localStatus: 'saved', remoteStatus: 'synced' },
        notTracked: { localStatus: 'saved', remoteStatus: 'synced' },
        localFailed: { localStatus: 'failed', remoteStatus: 'notAttempted' },
        existingOrder: { localStatus: 'existing', remoteStatus: 'skipped' },
        remoteUnknown: { localStatus: 'saved', remoteStatus: 'failed' },
      };
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue(
        recordingResults[recording],
      );
      let late:
        | ((fact: {
            uuid: string;
            accountId: string;
            networkId: string;
            txid: string;
          }) => Promise<void>)
        | undefined;
      signatureConfirmMock.navigationToTxConfirm
        .mockImplementationOnce(
          async ({
            onBeforeSend,
            onCancel,
            onLateBroadcastAccepted,
          }: ITestBorrowConfirm) => {
            await onBeforeSend();
            late = onLateBroadcastAccepted;
            onCancel();
          },
        )
        .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
          onCancel(),
        );
      const accountId = `late-record-${recording}`;
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId,
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
      };
      await act(async () => {
        expect(await result.current(params)).toBe(false);
        expect(late).toBeDefined();
        await late?.({
          uuid: 'repay-uuid',
          accountId,
          networkId: 'sol--101',
          txid: 'repay-tx',
        });
        expect(await result.current({ ...params, amount: '2' })).toBe(false);
      });
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        {
          synced: 1,
          notTracked: 0,
          localFailed: 2,
          remoteUnknown: 1,
          existingOrder: 1,
        }[recording],
      );
    },
  );

  it.each([
    ['a finalized repay', 'finalized'],
    ['a finalized failure', 'failed'],
    ['an unfinalized repay', 'timeout'],
  ] as const)(
    'reads an unknown late repay recording from the chain alone, and holds no new intent for it: %s',
    async (label, finality) => {
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-original' },
      );
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus: 'failed',
      });
      backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
        finality,
      );
      let late: ITestBorrowConfirm['onLateBroadcastAccepted'] | undefined;
      signatureConfirmMock.navigationToTxConfirm
        .mockImplementationOnce(
          async ({
            onBeforeSend,
            onCancel,
            onLateBroadcastAccepted,
          }: ITestBorrowConfirm) => {
            await onBeforeSend();
            late = onLateBroadcastAccepted;
            onCancel();
          },
        )
        .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
          onCancel(),
        );
      const accountId = `remote-recovery-${label}`;
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId,
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
      };
      await act(async () => {
        expect(await result.current(params)).toBe(false);
        await late?.({
          uuid: 'repay-uuid',
          accountId,
          networkId: 'sol--101',
          txid: 'repay-tx',
        });
        expect(await result.current({ ...params, amount: '2' })).toBe(false);
      });
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      );
      expect(
        backgroundMock.serviceStaking.waitForSolTxFinalized,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: 'sol--101',
          txId: 'repay-tx',
          maxAttempts: 1,
          requireFinalizedFailure: true,
        }),
      );
      // MANAGE-06: neither the server's order detail nor its action name
      // decides; the local order stays pending for history to report it
      expect(
        backgroundMock.serviceStaking.getEarnOrderDetail,
      ).not.toHaveBeenCalled();
      expect(
        backgroundMock.serviceStaking.updateOrderStatusByTxId,
      ).not.toHaveBeenCalled();
    },
  );

  it('lets the next collateral repay through while an unsynced repay is still on its way', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'unsynced-repay' },
    );
    // The order POST reports a retryable result: the server may not have it
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'pending',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'timeout',
    );
    signatureConfirmMock.navigationToTxConfirm
      .mockImplementationOnce(
        async ({ onBeforeSend, onSuccess }: ITestBorrowConfirm) => {
          await onBeforeSend();
          onSuccess([
            {
              signedTx: { txid: 'unsynced-tx' },
              decodedTx: { txid: 'unsynced-tx', status: 'Pending' },
            },
          ]);
        },
      )
      .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
        onCancel(),
      );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'unsynced-repay-account',
      }),
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: false,
    };
    const toastMessage = jest
      .spyOn(Toast, 'message')
      .mockImplementation(jest.fn());
    toastMessage.mockClear();
    await act(async () => {
      await result.current(params);
      expect(await result.current({ ...params, amount: '2' })).toBe(false);
    });
    // Not final yet, and no "Pending" answer: the new intent opens
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(toastMessage).not.toHaveBeenCalled();
    toastMessage.mockRestore();
  });

  it.each([false, true])(
    'retries the original late repay order before a new route (different market=%s)',
    async (differentMarket) => {
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-original' },
      );
      backgroundMock.serviceStaking.addEarnOrder
        .mockResolvedValueOnce({
          localStatus: 'failed',
          remoteStatus: 'notAttempted',
        })
        .mockResolvedValueOnce({
          localStatus: 'saved',
          remoteStatus: 'synced',
        });
      let late: ITestBorrowConfirm['onLateBroadcastAccepted'] | undefined;
      signatureConfirmMock.navigationToTxConfirm
        .mockImplementationOnce(
          async ({
            onBeforeSend,
            onCancel,
            onLateBroadcastAccepted,
          }: ITestBorrowConfirm) => {
            await onBeforeSend();
            late = onLateBroadcastAccepted;
            onCancel();
          },
        )
        .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
          onCancel(),
        );
      const accountId = `retry-repay-${String(differentMarket)}`;
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId,
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-a',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
      };
      await act(async () => {
        expect(await result.current(params)).toBe(false);
        await late?.({
          uuid: 'repay-uuid',
          accountId,
          networkId: 'sol--101',
          txid: 'repay-tx',
        });
        expect(
          await result.current({
            ...params,
            amount: '2',
            marketAddress: differentMarket ? 'market-b' : 'market-a',
          }),
        ).toBe(false);
      });
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        2,
      );
      const first = backgroundMock.serviceStaking.addEarnOrder.mock.calls[0];
      const second = backgroundMock.serviceStaking.addEarnOrder.mock.calls[1];
      expect(first[0]).toEqual(second[0]);
      expect(first[0]).toEqual(
        expect.objectContaining({
          orderId: 'repay-original',
          txId: 'repay-tx',
        }),
      );
      expect(second[1]).toEqual({ ...first[1], retryLocalFailure: true });
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
    },
  );

  it('recovers a normal repay after an unknown remote result without reposting', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'normal-repay' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    signatureConfirmMock.navigationToTxConfirm
      .mockImplementationOnce(
        async ({ onBeforeSend, onSuccess }: ITestBorrowConfirm) => {
          await onBeforeSend();
          onSuccess([
            {
              signedTx: { txid: 'normal-tx' },
              decodedTx: { txid: 'normal-tx', status: 'Pending' },
            },
          ]);
        },
      )
      .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
        onCancel(),
      );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'normal-remote-recovery',
      }),
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: false,
    };
    await act(async () => {
      await result.current(params);
      await result.current({ ...params, amount: '2' });
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
    expect(
      backgroundMock.serviceStaking.getEarnOrderDetail,
    ).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'recovers a normal repay local recording failure with confirmation sheet=%s',
    async (showSheet) => {
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'normal-repay' },
      );
      backgroundMock.serviceStaking.addEarnOrder
        .mockResolvedValueOnce({
          localStatus: 'failed',
          remoteStatus: 'notAttempted',
        })
        .mockResolvedValueOnce({
          localStatus: 'saved',
          remoteStatus: 'synced',
        });
      signatureConfirmMock.navigationToTxConfirm
        .mockImplementationOnce(
          async ({ onBeforeSend, onSuccess }: ITestBorrowConfirm) => {
            await onBeforeSend();
            onSuccess([
              {
                signedTx: { txid: 'normal-tx' },
                decodedTx: { txid: 'normal-tx', status: 'Pending' },
              },
            ]);
          },
        )
        .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
          onCancel(),
        );
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: `normal-repay-${String(showSheet)}`,
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
        ...(showSheet
          ? {
              stakingInfo: {
                label: EEarnLabels.Repay,
                protocol: 'Kamino',
                tags: ['borrow'],
              },
            }
          : {}),
      };
      await act(async () => {
        await result.current(params);
        expect(await result.current({ ...params, amount: '2' })).toBe(false);
      });
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        2,
      );
      const first = backgroundMock.serviceStaking.addEarnOrder.mock.calls[0];
      const second = backgroundMock.serviceStaking.addEarnOrder.mock.calls[1];
      expect(second[0]).toEqual(first[0]);
      expect(second[1]).toEqual({ ...first[1], retryLocalFailure: true });
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
      expect(showDeFiActionTxConfirmDialog).toHaveBeenCalledTimes(
        showSheet ? 1 : 0,
      );
    },
  );

  it('retains a recovered repay recording when its owner unmounts during the retry', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'retained-order' },
    );
    let finish:
      | ((value: { localStatus: string; remoteStatus: string }) => void)
      | undefined;
    backgroundMock.serviceStaking.addEarnOrder
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    let late: ITestBorrowConfirm['onLateBroadcastAccepted'] | undefined;
    signatureConfirmMock.navigationToTxConfirm
      .mockImplementationOnce(
        async ({
          onBeforeSend,
          onCancel,
          onLateBroadcastAccepted,
        }: ITestBorrowConfirm) => {
          await onBeforeSend();
          late = onLateBroadcastAccepted;
          onCancel();
        },
      )
      .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
        onCancel(),
      );
    const accountId = 'retry-after-unmount';
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: false,
    };
    const first = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId,
      }),
    );
    await act(async () => {
      await first.result.current(params);
      await late?.({
        uuid: 'repay-id',
        accountId,
        networkId: 'sol--101',
        txid: 'repay-tx',
      });
    });
    let retry: Promise<boolean> | undefined;
    act(() => {
      retry = first.result.current({ ...params, amount: '2' });
    });
    await waitFor(() => expect(finish).toBeDefined());
    first.unmount();
    await act(async () => {
      finish?.({ localStatus: 'saved', remoteStatus: 'synced' });
      expect(await retry).toBe(false);
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
    const next = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId,
      }),
    );
    await act(async () =>
      expect(await next.result.current({ ...params, amount: '2' })).toBe(false),
    );
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(2);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
  });

  it('does not hold a new intent while the order of a late repay is being recorded', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: '{}',
        orderId: 'delayed-order',
      },
    );
    let finishRecording:
      | ((result: { localStatus: string; remoteStatus: string }) => void)
      | undefined;
    backgroundMock.serviceStaking.addEarnOrder.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRecording = resolve;
        }),
    );
    let late:
      | ((fact: {
          uuid: string;
          accountId: string;
          networkId: string;
          txid: string;
        }) => Promise<void>)
      | undefined;
    signatureConfirmMock.navigationToTxConfirm
      .mockImplementationOnce(
        async ({
          onBeforeSend,
          onCancel,
          onLateBroadcastAccepted,
        }: ITestBorrowConfirm) => {
          await onBeforeSend();
          late = onLateBroadcastAccepted;
          onCancel();
        },
      )
      .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
        onCancel(),
      );
    const accountId = 'late-record-in-flight';
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId,
      }),
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: false,
    };
    await act(async () => {
      expect(await result.current(params)).toBe(false);
      const recording = late?.({
        uuid: 'repay-uuid',
        accountId,
        networkId: 'sol--101',
        txid: 'repay-tx',
      });
      await Promise.resolve();
      expect(await result.current({ ...params, amount: '2' })).toBe(false);
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        2,
      );
      expect(finishRecording).toBeDefined();
      finishRecording?.({ localStatus: 'saved', remoteStatus: 'synced' });
      await recording;
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
  });

  it('allows a different market after a verified late repay is recorded', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: '{}',
        orderId: 'late-market-order',
      },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    let late:
      | ((fact: {
          uuid: string;
          accountId: string;
          networkId: string;
          txid: string;
        }) => Promise<void>)
      | undefined;
    signatureConfirmMock.navigationToTxConfirm
      .mockImplementationOnce(
        async ({
          onBeforeSend,
          onCancel,
          onLateBroadcastAccepted,
        }: ITestBorrowConfirm) => {
          await onBeforeSend();
          late = onLateBroadcastAccepted;
          onCancel();
        },
      )
      .mockImplementationOnce(async ({ onCancel }: ITestBorrowConfirm) =>
        onCancel(),
      );
    const accountId = 'late-record-market-change';
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId,
      }),
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: false,
    };
    await act(async () => {
      expect(await result.current(params)).toBe(false);
      expect(late).toBeDefined();
      await late?.({
        uuid: 'repay-uuid',
        accountId,
        networkId: 'sol--101',
        txid: 'repay-tx',
      });
      expect(
        await result.current({ ...params, marketAddress: 'other-market' }),
      ).toBe(false);
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
  });

  it('advances to repay after setup LUT finalizes even if repay confirm is cancelled', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'setup-order-id',
      },
    );
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      {
        routeKey: 'fresh-route',
        swapIn: '1.2',
      },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'repay-order-id',
      },
    );

    let confirmCount = 0;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onCancel,
        onSuccess,
      }: {
        onCancel?: () => void;
        onSuccess?: (
          data: Array<{
            decodedTx: { status: string; txid?: string };
            signedTx: { txid: string };
          }>,
        ) => void;
      }) => {
        confirmCount += 1;

        if (confirmCount === 1) {
          onSuccess?.([
            {
              decodedTx: {
                status: 'confirmed',
                txid: 'setup-tx-id',
              },
              signedTx: {
                txid: 'setup-tx-id',
              },
            },
          ]);
          return;
        }

        onCancel?.();
      },
    );

    const onSetupLutReadyForRepay = jest.fn();
    const onSuccess = jest.fn();

    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );

    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        collateralReserveAddress: 'collateral-reserve-address',
        needsSetupLut: true,
        onSetupLutReadyForRepay,
        onSuccess,
      });
    });

    expect(onSetupLutReadyForRepay).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    for (const request of [
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ]) {
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedAccountAddress: 'test-account-address',
        }),
      );
    }
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(
      backgroundMock.serviceStaking.updateOrderStatusByTxId,
    ).toHaveBeenCalledWith({
      currentTxId: 'setup-tx-id',
      expectedNetworkId: 'sol--101',
      expectedOrderId: 'setup-order-id',
      status: 'Confirmed',
    });
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
    expect(toastErrorSpy).not.toHaveBeenCalled();
    expect(showToastOfErrorSpy).not.toHaveBeenCalled();
  });

  it('keeps the repay confirm summary aligned with the fresh quote after setup LUT', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'setup-order-id',
      },
    );
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      {
        routeKey: 'fresh-route',
        swapIn: '1.25',
      },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'repay-order-id',
      },
    );

    let confirmCount = 0;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onCancel,
        onSuccess,
      }: {
        onCancel?: () => void;
        onSuccess?: (
          data: Array<{
            decodedTx: { status: string; txid?: string };
            signedTx: { txid: string };
          }>,
        ) => void;
      }) => {
        confirmCount += 1;

        if (confirmCount === 1) {
          onSuccess?.([
            {
              decodedTx: {
                status: 'confirmed',
                txid: 'setup-tx-id',
              },
              signedTx: {
                txid: 'setup-tx-id',
              },
            },
          ]);
          return;
        }

        onCancel?.();
      },
    );

    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );

    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        collateralReserveAddress: 'collateral-reserve-address',
        needsSetupLut: true,
        stakingInfo: {
          label: 'Repay' as any,
          protocol: 'Kamino',
          tags: [],
          send: {
            amount: '0.8',
            token: {} as any,
          },
        },
      });
    });

    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).toHaveBeenCalledWith({
      accountId: 'hd-1--m/44',
      amount: '1',
      collateralReserveAddress: 'collateral-reserve-address',
      expectedAccountAddress: 'test-account-address',
      marketAddress: 'market-address',
      networkId: 'sol--101',
      provider: 'kamino',
      repayAll: undefined,
      reserveAddress: 'reserve-address',
      routeKey: 'fresh-route',
      slippageBps: undefined,
    });

    const repayConfirmArgs =
      signatureConfirmMock.navigationToTxConfirm.mock.calls[1][0];
    expect(repayConfirmArgs.stakingInfo.send.amount).toBe('1.25');
  });

  it('passes borrow tracking stakingInfo to the setup LUT confirm step', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'setup-order-id',
      },
    );
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      {
        routeKey: 'fresh-route',
        swapIn: '1.1',
      },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'repay-order-id',
      },
    );

    let confirmCount = 0;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onCancel,
        onSuccess,
      }: {
        onCancel?: () => void;
        onSuccess?: (
          data: Array<{
            decodedTx: { status: string; txid?: string };
            signedTx: { txid: string };
          }>,
        ) => void;
      }) => {
        confirmCount += 1;

        if (confirmCount === 1) {
          onSuccess?.([
            {
              decodedTx: {
                status: 'confirmed',
                txid: 'setup-tx-id',
              },
              signedTx: {
                txid: 'setup-tx-id',
              },
            },
          ]);
          return;
        }

        onCancel?.();
      },
    );

    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );

    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        collateralReserveAddress: 'collateral-reserve-address',
        needsSetupLut: true,
        stakingInfo: {
          label: 'Repay' as any,
          protocol: 'Kamino',
          tags: ['Borrow', 'borrow:kamino:repay'],
          send: {
            amount: '0.9',
            token: {} as any,
          },
        },
      });
    });

    const setupConfirmArgs =
      signatureConfirmMock.navigationToTxConfirm.mock.calls[0][0];
    expect(setupConfirmArgs.stakingInfo).toEqual({
      label: 'Repay',
      protocol: 'Kamino',
      tags: ['Borrow', 'borrow:kamino:repay'],
      send: undefined,
      receive: undefined,
      orderId: 'setup-order-id',
    });
  });

  it('continues with the fresh setup route when LUT finalization polling times out', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'setup-order-id',
      },
    );
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'timeout',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      {
        routeKey: 'fresh-route-after-timeout',
        swapIn: '1.35',
      },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'repay-order-id',
      },
    );

    let confirmCount = 0;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onCancel,
        onSuccess,
      }: {
        onCancel?: () => void;
        onSuccess?: (
          data: Array<{
            decodedTx: { status: string; txid?: string };
            signedTx: { txid: string };
          }>,
        ) => void;
      }) => {
        confirmCount += 1;

        if (confirmCount === 1) {
          onSuccess?.([
            {
              decodedTx: {
                status: 'confirmed',
                txid: 'setup-tx-id',
              },
              signedTx: {
                txid: 'setup-tx-id',
              },
            },
          ]);
          return;
        }

        onCancel?.();
      },
    );

    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );

    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        collateralReserveAddress: 'collateral-reserve-address',
        needsSetupLut: true,
      });
    });

    expect(
      backgroundMock.serviceStaking.updateOrderStatusByTxId,
    ).toHaveBeenCalledWith({
      currentTxId: 'setup-tx-id',
      expectedNetworkId: 'sol--101',
      expectedOrderId: 'setup-order-id',
      status: 'Pending',
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).toHaveBeenCalledWith({
      accountId: 'hd-1--m/44',
      amount: '1',
      collateralReserveAddress: 'collateral-reserve-address',
      expectedAccountAddress: 'test-account-address',
      marketAddress: 'market-address',
      networkId: 'sol--101',
      provider: 'kamino',
      repayAll: undefined,
      reserveAddress: 'reserve-address',
      routeKey: 'fresh-route-after-timeout',
      slippageBps: undefined,
    });
    expect(toastErrorSpy).not.toHaveBeenCalled();
    expect(showToastOfErrorSpy).not.toHaveBeenCalled();
  });

  it('continues a finalized setup without an order id without updating a local order', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}' },
    );
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.updateOrderStatusByTxId.mockRejectedValue(
      new Error('local order unavailable'),
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'fresh-route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order' },
    );
    let count = 0;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onSuccess,
        onCancel,
      }: {
        onSuccess?: (data: unknown[]) => void;
        onCancel?: () => void;
      }) => {
        count += 1;
        if (count === 1)
          onSuccess?.([
            {
              decodedTx: { status: 'Pending', txid: 'setup-tx' },
              signedTx: { txid: 'setup-tx' },
            },
          ]);
        else onCancel?.();
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: true,
      });
    });
    expect(
      backgroundMock.serviceStaking.updateOrderStatusByTxId,
    ).not.toHaveBeenCalled();
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).toHaveBeenCalledTimes(1);
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).toHaveBeenCalledTimes(1);
  });

  it.each(['local-write-failed', 'remote-unknown'] as const)(
    'does not rebuild a submitted LUT after order status becomes %s',
    async (failure) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order-id' },
      );
      if (failure === 'local-write-failed') {
        backgroundMock.serviceStaking.addEarnOrder.mockRejectedValue(
          new Error('local storage failed'),
        );
      } else {
        backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
          localStatus: 'saved',
          remoteStatus: 'failed',
        });
      }
      backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
        'finalized',
      );
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
        { routeKey: 'fresh-route', swapIn: '1' },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order-id' },
      );
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async ({
          stakingInfo,
          onSuccess,
          onCancel,
        }: {
          stakingInfo?: { orderId?: string };
          onSuccess?: (data: unknown[]) => void;
          onCancel?: () => void;
        }) => {
          if (stakingInfo?.orderId === 'repay-order-id') onCancel?.();
          else
            onSuccess?.([
              {
                decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
                signedTx: { txid: 'setup-tx-id' },
              },
            ]);
        },
      );
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'hd-1--m/44',
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        collateralReserveAddress: 'collateral-reserve-address',
        needsSetupLut: true,
        stakingInfo: {
          protocol: 'Kamino',
          label: EEarnLabels.Repay,
          tags: ['borrow'],
        },
      };
      await act(async () => {
        await result.current(params);
      });
      await act(async () => {
        await result.current({ ...params, amount: '2' });
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it('retries a proven local-only setup recording without rebuilding or reposting an unknown order', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockResolvedValueOnce({ localStatus: 'saved', remoteStatus: 'synced' });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'fresh-route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        stakingInfo,
        onSuccess,
        onCancel,
      }: {
        stakingInfo?: { orderId?: string };
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        if (stakingInfo?.orderId === 'repay-order-id') onCancel();
        else
          onSuccess([
            {
              decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
              signedTx: { txid: 'setup-tx-id' },
            },
          ]);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).not.toHaveBeenCalled();
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(2);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenLastCalledWith(
      expect.objectContaining({ txId: 'setup-tx-id' }),
      { remoteSync: 'once' },
    );
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).toHaveBeenCalledTimes(1);
  });

  it('reuses the submitted setup after remount and requotes the new amount without reposting the order', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'failed',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'timeout',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'fresh-route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        stakingInfo,
        onSuccess,
        onCancel,
      }: {
        stakingInfo?: { orderId?: string };
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        if (stakingInfo?.orderId === 'repay-order-id') onCancel();
        else
          onSuccess([
            {
              decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
              signedTx: { txid: 'setup-tx-id' },
            },
          ]);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const first = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(await first.result.current(params)).toBe(false);
    });
    first.unmount();
    const second = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(await second.result.current({ ...params, amount: '2' })).toBe(
        false,
      );
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).toHaveBeenLastCalledWith(expect.objectContaining({ amount: '2' }));
  });

  it('lets another account id of the same address start over what the first left behind', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    const setups: {
      onBeforeSend: () => Promise<void>;
      onCancel: () => void;
    }[] = [];
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
      }) => {
        setups.push(params);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const first = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let running: Promise<boolean> | undefined;
    act(() => {
      running = first.result.current(params);
    });
    await waitFor(() => expect(setups).toHaveLength(1));
    await act(async () => {
      await setups[0].onBeforeSend();
      setups[0].onCancel();
      expect(await running).toBe(false);
    });
    first.unmount();
    const other = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-b',
      }),
    );
    let next: Promise<boolean> | undefined;
    act(() => {
      next = other.result.current({ ...params, amount: '2' });
    });
    // Not answered "Pending": its own setup opens
    await waitFor(() => expect(setups).toHaveLength(2));
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(2);
    await act(async () => {
      setups[1].onCancel();
      expect(await next).toBe(false);
    });
  });

  it('records the late hash of a closed setup, and resumes with a fresh intent', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'timeout',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'fresh-route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    let setup:
      | {
          onBeforeSend: () => Promise<void>;
          onCancel: () => void;
          onSuccess: (data: unknown[]) => void;
        }
      | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        stakingInfo?: { orderId?: string };
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
        onSuccess: (data: unknown[]) => void;
      }) => {
        if (params.stakingInfo?.orderId === 'repay-order-id') params.onCancel();
        else setup = params;
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let first: Promise<boolean> | undefined;
    act(() => {
      first = result.current(params);
    });
    await waitFor(() => expect(setup).toBeDefined());
    await act(async () => {
      await setup?.onBeforeSend();
      setup?.onCancel();
      expect(await first).toBe(false);
    });
    // The send went out after all
    await act(async () => {
      setup?.onSuccess([
        {
          decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
          signedTx: { txid: 'setup-tx-id' },
        },
      ]);
    });
    await waitFor(() =>
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      ),
    );
    await act(async () => {
      expect(await result.current({ ...params, amount: '2' })).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(1);
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(1);
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).toHaveBeenLastCalledWith(expect.objectContaining({ amount: '2' }));
  });

  it('allows a new setup route after cancelling the previous setup before sending', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    const confirmations: {
      onBeforeSend: () => Promise<void>;
      onCancel: () => void;
    }[] = [];
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
      }) => {
        confirmations.push(params);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral-a',
      needsSetupLut: true,
    };
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let first: Promise<boolean> | undefined;
    act(() => {
      first = result.current(params);
    });
    await waitFor(() => expect(confirmations).toHaveLength(1));
    await act(async () => {
      confirmations[0].onCancel();
      expect(await first).toBe(false);
    });
    let second: Promise<boolean> | undefined;
    act(() => {
      second = result.current({
        ...params,
        collateralReserveAddress: 'collateral-b',
      });
    });
    await waitFor(() => expect(confirmations).toHaveLength(2));
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({ collateralReserveAddress: 'collateral-b' }),
    );
    await expect(confirmations[0].onBeforeSend()).rejects.toThrow();
    await act(async () => {
      confirmations[1].onCancel();
      expect(await second).toBe(false);
    });
  });

  it.each([false, true])(
    'switches to direct repayment once the setup confirmation is closed (send started=%s)',
    async (sent) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order' },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order' },
      );
      const confirmations: {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
      }[] = [];
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async (params: {
          onBeforeSend: () => Promise<void>;
          onCancel: () => void;
        }) => {
          confirmations.push(params);
        },
      );
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral-a',
        needsSetupLut: true,
      };
      let first: Promise<boolean> | undefined;
      act(() => {
        first = result.current(params);
      });
      await waitFor(() => expect(confirmations).toHaveLength(1));
      await act(async () => {
        if (sent) await confirmations[0].onBeforeSend();
        confirmations[0].onCancel();
        expect(await first).toBe(false);
      });
      let second: Promise<boolean> | undefined;
      act(() => {
        second = result.current({
          ...params,
          collateralReserveAddress: 'collateral-b',
          needsSetupLut: false,
        });
      });
      await waitFor(() => expect(confirmations).toHaveLength(2));
      expect(
        backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
      ).toHaveBeenCalledTimes(1);
      await expect(confirmations[0].onBeforeSend()).rejects.toThrow();
      await act(async () => {
        confirmations[1].onCancel();
        expect(await second).toBe(false);
      });
    },
  );

  it.each(['late-success'] as const)(
    'lets another collateral route open its own setup after a %s of a closed one',
    async (scenario) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order-id' },
      );
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus: 'synced',
      });
      let confirmation:
        | {
            onCancel: () => void;
            onSuccess: (data: unknown[]) => void;
          }
        | undefined;
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async (params: {
          onCancel: () => void;
          onSuccess: (data: unknown[]) => void;
        }) => {
          confirmation = params;
        },
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral-a',
        needsSetupLut: true,
      };
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      let first: Promise<boolean> | undefined;
      act(() => {
        first = result.current(params);
      });
      await waitFor(() => expect(confirmation).toBeDefined());
      await act(async () => {
        confirmation?.onCancel();
        expect(await first).toBe(false);
      });
      if (scenario === 'late-success') {
        await act(async () => {
          confirmation?.onSuccess([
            {
              decodedTx: { txid: 'late-setup', status: 'Pending' },
              signedTx: { txid: 'late-setup' },
            },
          ]);
        });
        await waitFor(() =>
          expect(
            backgroundMock.serviceStaking.addEarnOrder,
          ).toHaveBeenCalledTimes(1),
        );
      }
      confirmation = undefined;
      let second: Promise<boolean> | undefined;
      act(() => {
        second = result.current({
          ...params,
          collateralReserveAddress: 'collateral-b',
          needsSetupLut: true,
        });
      });
      await waitFor(() => expect(confirmation).toBeDefined());
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenCalledTimes(2);
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({ collateralReserveAddress: 'collateral-b' }),
      );
      await act(async () => {
        confirmation?.onCancel();
        expect(await second).toBe(false);
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
      ).not.toHaveBeenCalled();
    },
  );

  it.each(['synced', 'failed'])(
    'lets a different collateral route start while a setup is not final yet (order sync %s)',
    async (remoteStatus) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order-id' },
      );
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus,
      });
      backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
        'timeout',
      );
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
        { routeKey: 'fresh-route', swapIn: '1' },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order-id' },
      );
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async ({
          stakingInfo,
          onSuccess,
          onCancel,
        }: {
          stakingInfo?: { orderId?: string };
          onSuccess: (data: unknown[]) => void;
          onCancel: () => void;
        }) => {
          if (stakingInfo?.orderId === 'repay-order-id') onCancel();
          else
            onSuccess([
              {
                decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
                signedTx: { txid: 'setup-tx-id' },
              },
            ]);
        },
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral-a',
        needsSetupLut: true,
        stakingInfo: {
          protocol: 'Kamino',
          label: EEarnLabels.Repay,
          tags: ['borrow'],
        },
      };
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      await act(async () => {
        expect(await result.current(params)).toBe(false);
      });
      await act(async () => {
        expect(
          await result.current({
            ...params,
            collateralReserveAddress: 'collateral-b',
          }),
        ).toBe(false);
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenCalledTimes(2);
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({ collateralReserveAddress: 'collateral-b' }),
      );
    },
  );

  it('rechecks a retained setup on the same route before reusing it', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized
      .mockResolvedValueOnce('timeout')
      .mockResolvedValueOnce('failed')
      .mockResolvedValue('finalized');
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        stakingInfo,
        onSuccess,
        onCancel,
      }: {
        stakingInfo?: { orderId?: string };
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        if (stakingInfo?.orderId === 'repay-order-id') onCancel();
        else
          onSuccess([
            {
              decodedTx: { txid: 'setup-tx', status: 'Pending' },
              signedTx: { txid: 'setup-tx' },
            },
          ]);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral-a',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.waitForSolTxFinalized,
    ).toHaveBeenCalledTimes(3);
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(2);
  });

  it.each(['cancelled', 'completed', 'failed'] as const)(
    'switches collateral after a failed setup order sync, whatever became of the repay (%s)',
    async (repayOutcome) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order-id' },
      );
      backgroundMock.serviceStaking.addEarnOrder
        .mockResolvedValueOnce({ localStatus: 'saved', remoteStatus: 'failed' })
        .mockResolvedValue({ localStatus: 'saved', remoteStatus: 'synced' });
      backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
        'finalized',
      );
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
        { routeKey: 'fresh-route', swapIn: '1' },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order-id' },
      );
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async ({
          stakingInfo,
          onBeforeSend,
          onSuccess,
          onCancel,
          onConfirmationFail,
        }: {
          stakingInfo?: { orderId?: string };
          onBeforeSend: () => Promise<void>;
          onSuccess: (data: unknown[]) => void;
          onCancel: () => void;
          onConfirmationFail?: (error: Error) => void;
        }) => {
          const isRepay = stakingInfo?.orderId === 'repay-order-id';
          if (isRepay && repayOutcome === 'cancelled') {
            onCancel();
            return;
          }
          await onBeforeSend();
          if (isRepay && repayOutcome === 'failed') {
            // A failed send, whose page is then closed
            onConfirmationFail?.(new Error('Broadcast response lost'));
            onCancel();
            return;
          }
          const txid = isRepay ? 'repay-tx-id' : 'setup-tx-id';
          onSuccess([
            {
              decodedTx: { txid, status: 'Pending' },
              signedTx: { txid },
            },
          ]);
        },
      );
      const params = {
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral-a',
        needsSetupLut: true,
        stakingInfo: {
          protocol: 'Kamino',
          label: EEarnLabels.Repay,
          tags: ['borrow'],
        },
      };
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      await act(async () => {
        expect(await result.current(params)).toBe(repayOutcome === 'completed');
      });
      await act(async () => {
        expect(await result.current({ ...params, amount: '2' })).toBe(
          repayOutcome === 'completed',
        );
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenCalledTimes(1);
      expect(
        backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
      ).toHaveBeenCalledTimes(2);
      expect(
        backgroundMock.serviceStaking.waitForSolTxFinalized,
      ).toHaveBeenCalledTimes(1);
      await act(async () => {
        expect(
          await result.current({
            ...params,
            collateralReserveAddress: 'collateral-b',
          }),
        ).toBe(repayOutcome === 'completed');
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenCalledTimes(2);
      expect(
        backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({ collateralReserveAddress: 'collateral-b' }),
      );
      expect(
        backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
      ).toHaveBeenCalledTimes(3);
    },
  );

  it('never reuses the pre-setup route if the fresh quote omits its route key', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        stakingInfo,
        onSuccess,
        onCancel,
      }: {
        stakingInfo?: { orderId?: string };
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        if (stakingInfo?.orderId === 'repay-order-id') onCancel();
        else
          onSuccess([
            {
              decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
              signedTx: { txid: 'setup-tx-id' },
            },
          ]);
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: true,
        routeKey: 'stale-route',
        stakingInfo: {
          protocol: 'Kamino',
          label: EEarnLabels.Repay,
          tags: ['borrow'],
        },
      });
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).toHaveBeenCalledWith(expect.objectContaining({ routeKey: undefined }));
  });

  it('allows explicit setup retry after an authoritative on-chain failure', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order-id' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized
      .mockResolvedValueOnce('failed')
      .mockResolvedValue('finalized');
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockResolvedValue(
      { routeKey: 'fresh-route', swapIn: '1' },
    );
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order-id' },
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        stakingInfo,
        onSuccess,
        onCancel,
      }: {
        stakingInfo?: { orderId?: string };
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        if (stakingInfo?.orderId === 'repay-order-id') onCancel();
        else
          onSuccess([
            {
              decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
              signedTx: { txid: 'setup-tx-id' },
            },
          ]);
      },
    );
    const params = {
      amount: '1',
      provider: 'kamino',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      collateralReserveAddress: 'collateral',
      needsSetupLut: true,
      stakingInfo: {
        protocol: 'Kamino',
        label: EEarnLabels.Repay,
        tags: ['borrow'],
      },
    };
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).not.toHaveBeenCalled();
    await act(async () => {
      expect(await result.current(params)).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction,
    ).toHaveBeenCalledTimes(2);
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['finality', 'account'],
    ['quote', 'account'],
    ['finality', 'network'],
    ['quote', 'network'],
    ['finality', 'address'],
    ['quote', 'address'],
    ['finality', 'form'],
    ['quote', 'form'],
  ] as const)(
    'does not construct or open repay after %s when the %s changes',
    async (stage, changed) => {
      let formCurrent = true;
      let release: (value: unknown) => void = () => undefined;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'setup-order-id' },
      );
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus: 'synced',
      });
      backgroundMock.serviceStaking.waitForSolTxFinalized.mockImplementation(
        () => (stage === 'finality' ? pending : Promise.resolve('finalized')),
      );
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockImplementation(
        () =>
          stage === 'quote'
            ? pending
            : Promise.resolve({ routeKey: 'fresh-route', swapIn: '1' }),
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order-id' },
      );
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async ({
          onSuccess,
          onCancel,
        }: {
          onSuccess?: (data: unknown[]) => void;
          onCancel?: () => void;
        }) => {
          if (onSuccess)
            onSuccess([
              {
                decodedTx: { txid: 'setup-tx-id', status: 'Pending' },
                signedTx: { txid: 'setup-tx-id' },
              },
            ]);
          else onCancel?.();
        },
      );
      const { result, rerender } = renderHook(
        (identity: {
          accountId: string;
          networkId: string;
          accountAddress: string;
        }) => useUniversalBorrowRepayWithCollateral(identity),
        {
          initialProps: {
            accountId: 'account-a',
            networkId: 'sol--101',
            accountAddress: 'test-account-address',
          },
        },
      );
      let operation: Promise<boolean> | undefined;
      act(() => {
        operation = result.current({
          amount: '1',
          provider: 'kamino',
          marketAddress: 'market-address',
          reserveAddress: 'reserve-address',
          collateralReserveAddress: 'collateral-reserve-address',
          needsSetupLut: true,
          isActionCurrent: () => formCurrent,
        });
      });
      const target =
        stage === 'finality'
          ? backgroundMock.serviceStaking.waitForSolTxFinalized
          : backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote;
      await waitFor(() => expect(target).toHaveBeenCalledTimes(1));
      if (changed === 'form') formCurrent = false;
      else
        rerender({
          accountId: changed === 'account' ? 'account-b' : 'account-a',
          networkId: changed === 'network' ? 'sol--102' : 'sol--101',
          accountAddress:
            changed === 'address'
              ? 'different-address'
              : 'test-account-address',
        });
      await act(async () => {
        release(
          stage === 'finality'
            ? 'timeout'
            : { routeKey: 'fresh-route', swapIn: '1' },
        );
        await operation;
      });
      expect(
        backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
      ).not.toHaveBeenCalled();
      expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(
        1,
      );
    },
  );
  it('rechecks a same-ID address change before building a quoted repay', async () => {
    let releaseQuote: (value: unknown) => void = () => undefined;
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    backgroundMock.serviceStaking.waitForSolTxFinalized.mockResolvedValue(
      'finalized',
    );
    backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseQuote = resolve;
        }),
    );
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({ onSuccess }: { onSuccess: (data: unknown[]) => void }) => {
        onSuccess([
          {
            decodedTx: { txid: 'setup-tx', status: 'Pending' },
            signedTx: { txid: 'setup-tx' },
          },
        ]);
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: true,
      });
    });
    await waitFor(() =>
      expect(
        backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
      ).toHaveBeenCalledTimes(1),
    );
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      'different-address',
    );
    await act(async () => {
      releaseQuote({ routeKey: 'route', swapIn: '1' });
      expect(await operation).toBe(false);
    });
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
  });

  it('revalidates the owner before each send without blocking a repeated valid attempt', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order' },
    );
    let beforeSend: (() => Promise<void>) | undefined;
    let cancel: (() => void) | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
      }) => {
        beforeSend = params.onBeforeSend;
        cancel = params.onCancel;
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
      });
    });
    await waitFor(() => expect(beforeSend).toBeDefined());
    await expect(beforeSend?.()).resolves.toBeUndefined();
    await expect(beforeSend?.()).resolves.toBeUndefined();
    backgroundMock.serviceAccount.getAccountAddressForApi.mockResolvedValue(
      'different-address',
    );
    await expect(beforeSend?.()).rejects.toThrow(
      'Borrow transaction confirmation expired',
    );
    await act(async () => {
      cancel?.();
      expect(await operation).toBe(false);
    });
  });

  it('closes the confirmation of a stale form intent before it sends', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'repay-order' },
    );
    let beforeSend: (() => Promise<void>) | undefined;
    let cancel: (() => void) | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        onBeforeSend: () => Promise<void>;
        onCancel: () => void;
      }) => {
        beforeSend = params.onBeforeSend;
        cancel = params.onCancel;
      },
    );
    let formCurrent = true;
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
        isActionCurrent: () => formCurrent,
      });
    });
    await waitFor(() => expect(beforeSend).toBeDefined());
    formCurrent = false;
    await expect(beforeSend?.()).rejects.toBeInstanceOf(BeforeSendAbortError);
    await act(async () => {
      cancel?.();
      expect(await operation).toBe(false);
    });
    expect(backgroundMock.serviceStaking.addEarnOrder).not.toHaveBeenCalled();
  });

  it('records an already submitted setup after the account scope changes', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order' },
    );
    let success: ((data: unknown[]) => void) | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: { onSuccess: (data: unknown[]) => void }) => {
        success = params.onSuccess;
      },
    );
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId,
        }),
      { initialProps: { accountId: 'account-a' } },
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: true,
      });
    });
    await waitFor(() => expect(success).toBeDefined());
    rerender({ accountId: 'account-b' });
    await act(async () => {
      success?.([
        {
          decodedTx: { txid: 'setup-tx', status: 'Pending' },
          signedTx: { txid: 'setup-tx' },
        },
      ]);
      expect(await operation).toBe(false);
    });
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'setup-order',
        networkId: 'sol--101',
        txId: 'setup-tx',
      }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).not.toHaveBeenCalled();
  });

  it('records a late setup success once after cancellation without continuing the flow', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order' },
    );
    let success: ((data: unknown[]) => void) | undefined;
    let cancel: (() => void) | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: {
        onSuccess: (data: unknown[]) => void;
        onCancel: () => void;
      }) => {
        success = params.onSuccess;
        cancel = params.onCancel;
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: true,
      });
    });
    await waitFor(() => expect(success).toBeDefined());
    await act(async () => {
      cancel?.();
      expect(await operation).toBe(false);
    });
    const submitted = [
      {
        decodedTx: { txid: 'setup-tx', status: 'Pending' },
        signedTx: { txid: 'setup-tx' },
      },
    ];
    await act(async () => {
      success?.(submitted);
      success?.(submitted);
    });
    await waitFor(() =>
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      ),
    );
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'setup-order', txId: 'setup-tx' }),
      { remoteSync: 'once', preserveExistingTx: true },
    );
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).not.toHaveBeenCalled();
  });

  it.each(['setup', 'repay'] as const)(
    'records a verified late %s broadcast against its own order without continuing',
    async (step) => {
      backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
        {
          tx: '{}',
          orderId: 'setup-order',
        },
      );
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        {
          tx: '{}',
          orderId: 'repay-order',
        },
      );
      backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
        localStatus: 'saved',
        remoteStatus: 'synced',
      });
      let confirmation:
        | {
            onBeforeSend: () => Promise<void>;
            onCancel: () => void;
            onSuccess: (data: unknown[]) => void;
            onLateBroadcastAccepted?: (fact: {
              uuid: string;
              accountId: string;
              networkId: string;
              txid: string;
            }) => Promise<void> | void;
          }
        | undefined;
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async (params: typeof confirmation) => {
          confirmation = params;
        },
      );
      const onSuccess = jest.fn();
      const { result } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      let operation: Promise<boolean> | undefined;
      act(() => {
        operation = result.current({
          amount: '1',
          provider: 'kamino',
          marketAddress: 'market',
          reserveAddress: 'reserve',
          collateralReserveAddress: 'collateral',
          needsSetupLut: step === 'setup',
          onSuccess,
        });
      });
      await waitFor(() => expect(confirmation).toBeDefined());
      await act(async () => {
        await confirmation?.onBeforeSend();
        confirmation?.onCancel();
        expect(await operation).toBe(false);
      });
      expect(confirmation?.onLateBroadcastAccepted).toBeDefined();
      await act(async () => {
        await confirmation?.onLateBroadcastAccepted?.({
          uuid: 'request-1',
          accountId: 'other-account',
          networkId: 'sol--101',
          txid: `${step}-late`,
        });
      });
      expect(backgroundMock.serviceStaking.addEarnOrder).not.toHaveBeenCalled();
      await act(async () => {
        await confirmation?.onLateBroadcastAccepted?.({
          uuid: 'request-1',
          accountId: 'account-a',
          networkId: 'sol--101',
          txid: `${step}-late`,
        });
        await confirmation?.onLateBroadcastAccepted?.({
          uuid: 'request-1',
          accountId: 'account-a',
          networkId: 'sol--101',
          txid: `${step}-late`,
        });
        confirmation?.onSuccess([
          {
            decodedTx: { txid: `${step}-late`, status: 'Pending' },
            signedTx: { txid: `${step}-late` },
          },
        ]);
      });
      await waitFor(() =>
        expect(
          backgroundMock.serviceStaking.addEarnOrder,
        ).toHaveBeenCalledTimes(1),
      );
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: `${step}-order`,
          txId: `${step}-late`,
        }),
        {
          remoteSync: 'once',
          preserveExistingTx: true,
          ...(step === 'repay' ? { recordAttemptId: expect.any(String) } : {}),
        },
      );
      expect(onSuccess).not.toHaveBeenCalled();
      expect(showDeFiActionTxConfirmDialog).not.toHaveBeenCalled();
      expect(
        backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
      ).not.toHaveBeenCalled();
    },
  );

  it('does not post a cancelled repay twice when success precedes its verified late fact', async () => {
    backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
      {
        tx: '{}',
        orderId: 'repay-order',
      },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    let confirmation:
      | {
          onBeforeSend: () => Promise<void>;
          onCancel: () => void;
          onSuccess: (data: unknown[]) => void;
          onLateBroadcastAccepted: (fact: {
            uuid: string;
            accountId: string;
            networkId: string;
            txid: string;
          }) => Promise<void>;
        }
      | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: typeof confirmation) => {
        confirmation = params;
      },
    );
    const onSuccess = jest.fn();
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    let operation: Promise<boolean> | undefined;
    act(() => {
      operation = result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        collateralReserveAddress: 'collateral',
        needsSetupLut: false,
        onSuccess,
      });
    });
    await waitFor(() => expect(confirmation).toBeDefined());
    await act(async () => {
      await confirmation?.onBeforeSend();
      confirmation?.onCancel();
      expect(await operation).toBe(false);
      confirmation?.onSuccess([
        {
          decodedTx: { txid: 'repay-late', status: 'Pending' },
          signedTx: { txid: 'repay-late' },
        },
      ]);
      await confirmation?.onLateBroadcastAccepted({
        uuid: 'request-1',
        accountId: 'account-a',
        networkId: 'sol--101',
        txid: 'repay-late',
      });
    });
    await waitFor(() =>
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      ),
    );
    expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'repay-order', txId: 'repay-late' }),
      {
        remoteSync: 'once',
        preserveExistingTx: true,
        recordAttemptId: expect.any(String),
      },
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(showDeFiActionTxConfirmDialog).not.toHaveBeenCalled();
  });

  it('records synchronous success after cancellation without advancing or opening the repay', async () => {
    backgroundMock.serviceStaking.borrowBuildSetupLutTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'setup-order' },
    );
    backgroundMock.serviceStaking.addEarnOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async ({
        onCancel,
        onSuccess,
      }: {
        onCancel: () => void;
        onSuccess: (data: unknown[]) => void;
      }) => {
        onCancel();
        onSuccess([
          {
            decodedTx: { txid: 'setup-tx', status: 'Pending' },
            signedTx: { txid: 'setup-tx' },
          },
        ]);
      },
    );
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'account-a',
      }),
    );
    await act(async () => {
      expect(
        await result.current({
          amount: '1',
          provider: 'kamino',
          marketAddress: 'market',
          reserveAddress: 'reserve',
          collateralReserveAddress: 'collateral',
          needsSetupLut: true,
        }),
      ).toBe(false);
    });
    await waitFor(() =>
      expect(backgroundMock.serviceStaking.addEarnOrder).toHaveBeenCalledTimes(
        1,
      ),
    );
    expect(
      backgroundMock.serviceStaking.waitForSolTxFinalized,
    ).not.toHaveBeenCalled();
    expect(
      backgroundMock.serviceStaking.getBorrowRepayWithCollateralQuote,
    ).not.toHaveBeenCalled();
    expect(
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction,
    ).not.toHaveBeenCalled();
  });

  it.each(['unmount', 'form-change'] as const)(
    'records a late repay after %s without opening a stale result sheet',
    async (change) => {
      backgroundMock.serviceStaking.borrowBuildRepayWithCollateralTransaction.mockResolvedValue(
        { tx: '{}', orderId: 'repay-order' },
      );
      let confirmation:
        | {
            onBeforeSend: () => Promise<void>;
            onCancel: () => void;
            onSuccess: (data: unknown[]) => void;
          }
        | undefined;
      signatureConfirmMock.navigationToTxConfirm.mockImplementation(
        async (params: {
          onBeforeSend: () => Promise<void>;
          onCancel: () => void;
          onSuccess: (data: unknown[]) => void;
        }) => {
          confirmation = params;
        },
      );
      const onSuccess = jest.fn();
      let formCurrent = true;
      const { result, unmount } = renderHook(() =>
        useUniversalBorrowRepayWithCollateral({
          networkId: 'sol--101',
          accountId: 'account-a',
        }),
      );
      let operation: Promise<boolean> | undefined;
      act(() => {
        operation = result.current({
          amount: '1',
          provider: 'kamino',
          marketAddress: 'market',
          reserveAddress: 'reserve',
          collateralReserveAddress: 'collateral',
          needsSetupLut: false,
          stakingInfo: {
            protocol: 'Kamino',
            label: EEarnLabels.Repay,
            tags: ['borrow'],
          },
          isActionCurrent: () => formCurrent,
          onSuccess,
        });
      });
      await waitFor(() => expect(confirmation).toBeDefined());
      await act(async () => {
        await confirmation?.onBeforeSend();
        confirmation?.onCancel();
        expect(await operation).toBe(false);
      });
      if (change === 'unmount') unmount();
      else formCurrent = false;
      await act(async () => {
        confirmation?.onSuccess([
          {
            decodedTx: { txid: 'repay-tx', status: 'Pending' },
            signedTx: { txid: 'repay-tx' },
          },
        ]);
      });
      await waitFor(() =>
        expect(
          backgroundMock.serviceStaking.addEarnOrder,
        ).toHaveBeenCalledTimes(1),
      );
      expect(showDeFiActionTxConfirmDialog).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    },
  );
});

describe('one-time DeFi risk disclaimer gate (OK-59196)', () => {
  type ISupplyConfirmation = {
    onBeforeSend: (params?: {
      unsignedTxs?: readonly import('@onekeyhq/core/src/types').IUnsignedTxPro[];
    }) => Promise<void>;
    preserveBatchTxIds?: boolean;
    onCancel: () => void;
    onSafePreSendFail?: (error: Error) => void;
    onConfirmationFail: (error: Error) => void;
    onSuccess: (
      data: { signedTx: { txid: string }; decodedTx: { txid: string } }[],
    ) => Promise<void> | void;
  };

  function captureSupplyConfirmation() {
    let confirmation: ISupplyConfirmation | undefined;
    signatureConfirmMock.navigationToTxConfirm.mockImplementation(
      async (params: ISupplyConfirmation) => {
        confirmation = params;
      },
    );
    return () => {
      if (!confirmation)
        throw new OneKeyLocalError('Supply confirmation did not open');
      return confirmation;
    };
  }

  beforeEach(() => {
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockReset();
    mockEnsureRiskAccepted.mockReset();
  });

  it('builds and hands off the supply transaction once accepted', async () => {
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'supply-order-id',
      },
    );

    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );

    let started: boolean | undefined;
    await act(async () => {
      started = await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
      });
    });

    expect(started).toBe(true);
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(1);
  });

  it('returns false and builds nothing when the disclaimer is rejected', async () => {
    mockEnsureRiskAccepted.mockResolvedValue(false);

    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );

    let started: boolean | undefined;
    await act(async () => {
      started = await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
      });
    });

    expect(started).toBe(false);
    expect(
      backgroundMock.serviceStaking.borrowBuildSupplyTransaction,
    ).not.toHaveBeenCalled();
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
  });

  it('claims funding before the supply send and records the accepted transaction', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'supply-order-id',
      },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        fundingGuard,
      });
    });
    const confirmation = getConfirmation();
    const context = { unsignedTxs: [{ uuid: 'supply-uuid', encodedTx: '0x' }] };
    await act(async () => {
      await confirmation.onBeforeSend(context);
      await confirmation.onSuccess([
        { signedTx: { txid: 'supply-tx' }, decodedTx: { txid: 'supply-tx' } },
      ]);
    });
    expect(fundingGuard.beforeSend).toHaveBeenCalledTimes(1);
    expect(fundingGuard.beforeSend).toHaveBeenCalledWith(context);
    expect(confirmation.preserveBatchTxIds).toBe(true);
    expect(fundingGuard.onAccepted).toHaveBeenCalledWith('supply-tx');
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
  });

  it('closes the page and frees an unsubmitted funding claim when the external owner changes during pre-send', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'supply-order' },
    );
    const pendingClaim = Promise.withResolvers<void>();
    const fundingGuard = {
      beforeSend: jest.fn(() => pendingClaim.promise),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    let current = true;
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        fundingGuard,
        isActionCurrent: () => current,
        verifyActionCurrent: async () => current,
      });
    });
    const confirmation = getConfirmation();
    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = confirmation.onBeforeSend();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(fundingGuard.beforeSend).toHaveBeenCalledTimes(1),
    );
    current = false;
    let closing: unknown;
    await act(async () => {
      pendingClaim.resolve();
      closing = await sending?.then(
        () => undefined,
        (error: unknown) => error,
      );
    });
    const closed = closing;
    if (!(closed instanceof BeforeSendAbortError))
      throw new OneKeyLocalError('The confirmation did not close');
    await act(async () => {
      expect(closed.onAbort()).toBe(true);
    });
    await waitFor(() =>
      expect(fundingGuard.onSafeCancel).toHaveBeenCalledTimes(1),
    );
    expect(fundingGuard.onAccepted).not.toHaveBeenCalled();
  });

  it('records accepted funding after owner expiry without notifying the new owner', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'supply-order' },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const onSuccess = jest.fn();
    let current = true;
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        fundingGuard,
        isActionCurrent: () => current,
        verifyActionCurrent: async () => current,
        onSuccess,
      });
    });
    const confirmation = getConfirmation();
    await act(async () => confirmation.onBeforeSend());
    current = false;
    await act(async () => {
      await confirmation.onSuccess([
        {
          signedTx: { txid: 'late-supply-tx' },
          decodedTx: { txid: 'late-supply-tx' },
        },
      ]);
    });
    expect(fundingGuard.onAccepted).toHaveBeenCalledWith('late-supply-tx');
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('keeps the funding claim through a failed attempt, frees it when the page closes, and allows another supply', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'supply-order' },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    const params = {
      amount: '1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      fundingGuard,
    };
    await act(async () => {
      await result.current(params);
    });
    const confirmation = getConfirmation();
    await act(async () => {
      await confirmation.onBeforeSend();
      expect(confirmation.onSafePreSendFail).toBeDefined();
      confirmation.onSafePreSendFail?.(new Error('Wrong password'));
    });
    // The page is still open: its Confirm sends again
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      await confirmation.onBeforeSend();
      confirmation.onSafePreSendFail?.(new Error('Wrong password'));
      confirmation.onCancel();
    });
    await waitFor(() =>
      expect(fundingGuard.onSafeCancel).toHaveBeenCalledTimes(1),
    );
    expect(fundingGuard.onAccepted).not.toHaveBeenCalled();
    await act(async () => {
      await result.current(params);
    });
    expect(signatureConfirmMock.navigationToTxConfirm).toHaveBeenCalledTimes(2);
  });

  it('takes another Confirm after a send that may be out, and records the accepted transaction', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'supply-order' },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        fundingGuard,
      });
    });
    const confirmation = getConfirmation();
    await act(async () => {
      await confirmation.onBeforeSend();
      confirmation.onConfirmationFail(new Error('RPC timeout'));
      await confirmation.onBeforeSend();
      await confirmation.onSuccess([
        {
          signedTx: { txid: 'supply-tx' },
          decodedTx: { txid: 'supply-tx' },
        },
      ]);
    });
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
    expect(fundingGuard.onAccepted).toHaveBeenCalledWith('supply-tx');
  });

  it('does not free the funding of a send that may be out when its page closes', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      { tx: '{}', orderId: 'supply-order' },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
    };
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        fundingGuard,
      });
    });
    const confirmation = getConfirmation();
    await act(async () => {
      await confirmation.onBeforeSend();
      confirmation.onConfirmationFail(new Error('RPC timeout'));
      confirmation.onCancel();
    });
    await waitFor(() =>
      expect(fundingGuard.onUncertain).toHaveBeenCalledTimes(1),
    );
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
  });

  it('waits for a funding claim under way before freeing it when the page closes', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'supply-order-id',
      },
    );
    let resolveClaim: (() => void) | undefined;
    const fundingGuard = {
      beforeSend: jest.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveClaim = resolve;
          }),
      ),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const { result } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        fundingGuard,
      });
    });
    const confirmation = getConfirmation();
    let sending: Promise<void> | undefined;
    await act(async () => {
      sending = confirmation.onBeforeSend();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(resolveClaim).toBeDefined());
    await act(async () => {
      confirmation.onCancel();
    });
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      resolveClaim?.();
      await expect(sending).rejects.toBeInstanceOf(BeforeSendAbortError);
    });
    await waitFor(() =>
      expect(fundingGuard.onSafeCancel).toHaveBeenCalledTimes(1),
    );
    expect(fundingGuard.onAccepted).not.toHaveBeenCalled();
  });

  it('retains the funding lock after send and records a late accepted transaction after unmount', async () => {
    const getConfirmation = captureSupplyConfirmation();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceStaking.borrowBuildSupplyTransaction.mockResolvedValue(
      {
        tx: JSON.stringify({}),
        orderId: 'supply-order-id',
      },
    );
    const fundingGuard = {
      beforeSend: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
    };
    const { result, unmount } = renderHook(() =>
      useUniversalBorrowSupply({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    await act(async () => {
      await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        fundingGuard,
      });
    });
    const confirmation = getConfirmation();
    await act(async () => {
      await confirmation.onBeforeSend();
    });
    unmount();
    await act(async () => {
      confirmation.onCancel();
    });
    await act(async () => {
      await confirmation.onSuccess([
        {
          signedTx: { txid: 'late-supply-tx' },
          decodedTx: { txid: 'late-supply-tx' },
        },
      ]);
    });
    expect(fundingGuard.onSafeCancel).not.toHaveBeenCalled();
    expect(fundingGuard.onAccepted).toHaveBeenCalledWith('late-supply-tx');
  });
});

describe('rejected disclaimer stays observable to the caller', () => {
  beforeEach(() => {
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    mockEnsureRiskAccepted.mockReset();
    mockEnsureRiskAccepted.mockResolvedValue(false);
  });

  // The lending action dialog takes its submit guard before calling and
  // releases it from these callbacks, so "no callback + no throw" is exactly
  // the contract it relies on to know it must release the guard itself.
  it.each([
    ['withdraw', useUniversalBorrowWithdraw],
    ['repay', useUniversalBorrowRepay],
  ])('%s returns false without firing any callback', async (_name, useHook) => {
    const onSuccess = jest.fn();
    const onFail = jest.fn();
    const onCancel = jest.fn();
    const onSettleResult = jest.fn();
    const onBeforeNavigate = jest.fn();

    const { result } = renderHook(() =>
      useHook({ networkId: 'evm--1', accountId: 'hd-1--m/44' }),
    );

    let started: boolean | undefined;
    await act(async () => {
      started = await result.current({
        amount: '1',
        provider: 'aave',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        onBeforeNavigate,
        onSettleResult,
        onSuccess,
        onFail,
        onCancel,
      });
    });

    expect(started).toBe(false);
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
    for (const callback of [
      onSuccess,
      onFail,
      onCancel,
      onSettleResult,
      onBeforeNavigate,
    ]) {
      expect(callback).not.toHaveBeenCalled();
    }
  });
});

// The failed checks before a borrow transaction show the Earn error toast:
// Support and Copy for a server error, Failed for anything else, nothing
// where a toast was already shown (ERROR-TOAST-BORROW-HOOKS)
describe('failed borrow checks show the Earn error toast', () => {
  beforeEach(() => {
    mockEnsureRiskAccepted.mockReset();
    mockEnsureRiskAccepted.mockResolvedValue(true);
    backgroundMock.serviceAccount.getAccountAddressForApi
      .mockReset()
      .mockResolvedValue('test-account-address');
    signatureConfirmMock.navigationToTxConfirm.mockReset();
    backgroundMock.serviceStaking.borrowSwitchCheckEMode.mockReset();
    backgroundMock.serviceStaking.getBorrowTransactionConfirmation.mockReset();
    toastErrorSpy.mockClear();
    showToastOfErrorSpy.mockClear();
  });

  const checkEMode = async (error: unknown) => {
    backgroundMock.serviceStaking.borrowSwitchCheckEMode.mockRejectedValue(
      error,
    );
    const { result } = renderHook(() =>
      useUniversalBorrowSetEMode({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
      }),
    );
    let rejection: unknown;
    await act(async () => {
      await result
        .current({
          provider: 'aave',
          marketAddress: 'market-address',
          eModeId: 1,
        })
        .catch((reason: unknown) => {
          rejection = reason;
        });
    });
    expect(rejection).toBe(error);
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
  };

  it('names a failed E-Mode check Failed, not by its raw message', async () => {
    await checkEMode(new Error('socket hang up'));
    expect(toastErrorSpy).toHaveBeenCalledTimes(1);
    expect(toastErrorSpy).toHaveBeenCalledWith({
      title: ETranslations.global_failed,
    });
    expect(showToastOfErrorSpy).not.toHaveBeenCalled();
  });

  it('shows a server error left to the auto toast once, through the global toast', async () => {
    const error = new OneKeyLocalError({
      message: 'E-Mode is unavailable',
      autoToast: true,
    });
    await checkEMode(error);
    expect(showToastOfErrorSpy).toHaveBeenCalledTimes(1);
    expect(showToastOfErrorSpy).toHaveBeenCalledWith(error);
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });

  it('adds no toast where one was already shown', async () => {
    await checkEMode(
      Object.assign(new OneKeyLocalError('E-Mode is unavailable'), {
        $$autoToastErrorTriggered: true,
      }),
    );
    expect(showToastOfErrorSpy).not.toHaveBeenCalled();
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });

  it('toasts a failed collateral check and still rejects', async () => {
    const error = new Error('timeout');
    backgroundMock.serviceStaking.getBorrowTransactionConfirmation.mockRejectedValue(
      error,
    );
    const { result } = renderHook(() =>
      useUniversalBorrowSetCollateral({
        networkId: 'evm--1',
        accountId: 'hd-1--m/44',
        accountAddress: 'test-account-address',
      }),
    );
    let rejection: unknown;
    await act(async () => {
      await result
        .current({
          provider: 'aave',
          marketAddress: 'market-address',
          reserveAddress: 'reserve-address',
          useAsCollateral: true,
        })
        .catch((reason: unknown) => {
          rejection = reason;
        });
    });
    expect(rejection).toBe(error);
    expect(toastErrorSpy).toHaveBeenCalledTimes(1);
    expect(toastErrorSpy).toHaveBeenCalledWith({
      title: ETranslations.global_failed,
    });
    expect(signatureConfirmMock.navigationToTxConfirm).not.toHaveBeenCalled();
  });

  it('toasts a repay with collateral that cannot start, and reports it', async () => {
    const onFail = jest.fn();
    const { result } = renderHook(() =>
      useUniversalBorrowRepayWithCollateral({
        networkId: 'sol--101',
        accountId: 'hd-1--m/44',
      }),
    );
    let started: boolean | undefined;
    await act(async () => {
      started = await result.current({
        amount: '1',
        provider: 'kamino',
        marketAddress: 'market-address',
        reserveAddress: 'reserve-address',
        onFail,
      });
    });
    expect(started).toBe(false);
    expect(onFail).toHaveBeenCalledTimes(1);
    const [error] = onFail.mock.calls[0] as [Error];
    expect(error).toBeInstanceOf(OneKeyLocalError);
    expect(showToastOfErrorSpy).toHaveBeenCalledWith(error);
    expect(toastErrorSpy).not.toHaveBeenCalled();
  });
});
