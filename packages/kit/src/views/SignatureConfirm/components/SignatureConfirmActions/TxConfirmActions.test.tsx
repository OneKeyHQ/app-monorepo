/** @jest-environment jsdom */
/* cspell:ignore Infini */
import type { ComponentProps, ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/core';
import { act, cleanup, render } from '@testing-library/react';
import { createIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { createDepositTaskController } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/controller';
import { runDirectDepositTask } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/directDepositTask';
import { withStakeFundingConfirmation } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/fundedStakeConfirmation';
import { createDepositTask } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/state';
import { waitForEarnTransactionConfirm } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/transactionConfirm';
import type { IDepositTaskHandle } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/types';
import {
  OneKeyLocalError,
  PasswordPromptDialogCancel,
} from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import {
  ConnectTimeoutError,
  InvalidPIN,
  UserCancel,
} from '@onekeyhq/shared/src/errors/errors/hardwareErrors';
import { SafePreActionsGuardError } from '@onekeyhq/shared/src/errors/SafePreActionsGuardError';
import { createSwapReviewQuoteExpiredError } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes/scanQrCode';
import type { IWcPayPreBroadcastRecord } from '@onekeyhq/shared/src/walletConnect/payTypes';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';

import TxConfirmActions from './TxConfirmActions';

type IFooterActions = {
  confirmButton?: {
    props: { onConfirm: () => void; actionButton?: { type: unknown } };
  };
  onConfirm?: () => Promise<void>;
  onCancel: (close: () => void, closePageStack: () => void) => void;
  confirmButtonProps?: { disabled: boolean };
};

const mockFooterActions = jest.fn<null, [IFooterActions]>(() => null);
const mockBatchSend = jest.fn<Promise<unknown>, [unknown]>();
const mockAbortGasAccountSubmit = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
// The route the page sits in, for what it does as it starts to leave.
const mockRouteListeners = new Map<string, () => void>();
const mockRouteNavigation = {
  addListener: (name: string, handler: () => void) => {
    mockRouteListeners.set(name, handler);
    return () => mockRouteListeners.delete(name);
  },
};
const mockAllowance = jest.fn<
  Promise<{ allowanceParsed: string }>,
  [unknown]
>();
const mockBroadcastFact = jest.fn<Promise<unknown>, [unknown]>();
const mockBroadcastFactByUuid = jest.fn<Promise<unknown>, [unknown]>(
  async () => ({ status: 'unknown' }),
);
const mockAfterSend = jest.fn<Promise<void>, [unknown]>();
const mockGetWallet = jest.fn<Promise<unknown>, [unknown]>();
const mockGetDevice = jest.fn<Promise<unknown>, [unknown]>();
let mockAfterSendEnabled = false;
let mockDevSettings: { enabled: boolean; settings: Record<string, boolean> } = {
  enabled: false,
  settings: {},
};
let mockPayer = 'gasAccount';
let mockFeeOverflow = false;
let mockTxStatus: {
  isSubmitting: boolean;
  isInsufficientNativeBalance?: boolean;
} = {
  isSubmitting: false,
};
let mockAcceptFeeOverflow = true;
let mockIsAccepted = true;
// The new page's footer: nothing to wait for, nothing found.
const mockGuardReady = {
  isChecking: false,
  isWaiting: false,
  lines: [],
  isCard: false,
  isRed: false,
  isTickNeeded: false,
  isGrowing: false,
  isGuarded: false,
  hasFlaggedRow: false,
  key: 'tx-1',
  heard: [],
};
let mockGuard = mockGuardReady;
let mockNativeAmountToUpdate: { isMaxSend?: boolean; amountToUpdate?: string } =
  {};
const mockEventListeners = new Map<string, Set<(payload: unknown) => void>>();
const mockCurrentRoute = jest.fn(() => ({ name: 'Confirm' }));
type IMockRootState = {
  key: string;
  index: number;
  routes: { name: string }[];
};
const mockRootState = jest.fn<IMockRootState | undefined, []>(() => undefined);
const mockRootReset = jest.fn();
const mockNavigation = { pop: jest.fn(), popStack: jest.fn() };
const mockDappApprove = { resolve: jest.fn(), reject: jest.fn() };
const mockVaultSettings = {
  nonceRequired: false,
  replaceTxEnabled: false,
  afterSendTxActionEnabled: false,
};
const mockUnsignedTxs = [
  {
    uuid: 'tx-uuid-1',
    encodedTx: { from: '0xpayer', to: '0xrecipient', value: '0x1' },
    nonce: 1,
  },
];
// Tx uuids latched after a result-unknown Gas Account send (OK-64746).
const mockLatchedTxUuids = new Set<string>();
const mockActions = {
  updateEffectiveFeePayer: jest.fn(),
  updateGasAccountTemporarilyDisabled: jest.fn(),
  resetGasAccountTemporarilyDisabled: jest.fn(),
  markGasAccountSubmitResultUnknown: jest.fn(),
  updateGasAccountUiState: jest.fn(),
  resetGasAccountUiState: jest.fn(),
  updateSendFeeStatus: jest.fn(),
  updateSendTxStatus: jest.fn(),
  updateTxFeeInfoInit: jest.fn(),
  updateUnsignedTxs: jest.fn(),
};

jest.mock('react-intl', () => ({
  createIntl:
    jest.requireActual<typeof import('react-intl')>('react-intl').createIntl,
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: {
      getCurrentRoute: () => mockCurrentRoute(),
      getRootState: () => mockRootState(),
      reset: (state: unknown) => {
        mockRootReset(state);
      },
    },
  },
  Page: {
    Footer: ({ children }: { children: ReactNode }) => children,
    FooterActions: (props: IFooterActions) => mockFooterActions(props),
  },
  Checkbox: () => null,
  Stack: ({ children }: { children: ReactNode }) => children,
  Toast: {
    warning: jest.fn(),
    success: jest.fn(),
    message: jest.fn(),
    error: jest.fn(),
  },
  useSafeAreaInsets: () => ({ bottom: 0 }),
  usePageUnMounted: (onUnmount: () => void) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const latest = React.useRef(onUnmount);
    latest.current = onUnmount;
    React.useEffect(
      () => () => {
        // Page invokes this after the navigation transition, not during pop.
        setTimeout(() => latest.current(), 1000);
      },
      [],
    );
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: jest.fn(async () => '0xpayer'),
      getAccount: jest.fn(async () => ({ address: '0xpayer' })),
      getWallet: (params: unknown) => mockGetWallet(params),
      getAccountDeviceSafe: (params: unknown) => mockGetDevice(params),
    },
    serviceStaking: {
      fetchTokenAllowance: (params: unknown) => mockAllowance(params),
    },
    serviceSignatureConfirm: {
      preActionsBeforeSending: jest.fn(async () => undefined),
      afterSendTxAction: jest.fn((params: unknown) => mockAfterSend(params)),
    },
    serviceSend: {
      releaseUnsignedTxs: jest.fn(async () => undefined),
      precheckUnsignedTxs: jest.fn(async () => undefined),
      updateUnSignedTxBeforeSending: jest.fn(async () => mockUnsignedTxs),
      batchSignAndSendTransaction: (params: unknown) => mockBatchSend(params),
      getBroadcastAcceptanceFact: (params: unknown) =>
        mockBroadcastFact(params),
      getBroadcastAcceptanceFactByUuid: (params: unknown) =>
        mockBroadcastFactByUuid(params),
      abortGasAccountSubmit: (submitId: unknown) =>
        mockAbortGasAccountSubmit(submitId),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useDappApproveAction', () => ({
  __esModule: true,
  default: () => mockDappApprove,
}));
jest.mock('@onekeyhq/kit/src/hooks/useInterval', () => ({
  useInterval: jest.fn(),
}));
// What asks after the tap (S4.1) reads the device's biometrics, which the test has none of.
jest.mock('./useConfirmGlyph', () => ({
  useConfirmGlyph: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: {
      ...mockVaultSettings,
      afterSendTxActionEnabled:
        mockAfterSendEnabled || mockVaultSettings.afterSendTxActionEnabled,
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useScopedAcknowledgement', () => ({
  useScopedAcknowledgement: () => ({
    isAccepted: mockIsAccepted,
    setAccepted: jest.fn(),
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useShouldRejectDappAction', () => ({
  __esModule: true,
  default: () => ({ shouldRejectDappAction: () => false }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm', () => ({
  useSendSelectedFeeInfoAtom: () => [{ feeInfos: [] }],
  useSendFeeStatusAtom: () => [{}],
  useSendTxStatusAtom: () => [mockTxStatus],
  useEffectiveFeePayerAtom: () => ['gasAccount'],
  useGasAccountUiStateAtom: () => [
    { selectedPayer: mockPayer, gasAccountQuote: { quoteId: 'quote-1' } },
  ],
  useIsGasAccountSubmitResultUnknown: (txUuid?: string) =>
    mockLatchedTxUuids.has(txUuid ?? ''),
  useMegafuelEligibleAtom: () => [{}],
  useUnsignedTxsAtom: () => [mockUnsignedTxs],
  useNativeTokenInfoAtom: () => [{ isLoading: false }],
  usePayWithTokenInfoAtom: () => [{ enabled: false }],
  useFeeCustomSaveAtom: () => [undefined],
  useNativeTokenTransferAmountToUpdateAtom: () => [mockNativeAmountToUpdate],
  usePreCheckTxStatusAtom: () => [{}],
  useTxAdvancedSettingsAtom: () => [{}],
  useDecodedTxsAtom: () => [{ isBuildingDecodedTxs: false, decodedTxs: [] }],
  useSignatureConfirmActions: () => ({ current: mockActions }),
  useTronResourceRentalInfoAtom: () => [undefined],
  useTxFeeInfoInitAtom: () => [true],
  useDecodedTxsInitAtom: () => [true],
  useCustomRpcStatusAtom: () => [undefined],
}));
jest.mock('../../hooks/useGasAccountAnalyticsContext', () => ({
  useGasAccountAnalyticsContext: () => undefined,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [mockDevSettings],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { BatchSendTxBroadcasted: 'BatchSendTxBroadcasted' },
  appEventBus: {
    on: jest.fn((name: string, handler: (payload: unknown) => void) => {
      if (!mockEventListeners.has(name))
        mockEventListeners.set(name, new Set());
      mockEventListeners.get(name)?.add(handler);
    }),
    off: jest.fn((name: string, handler: (payload: unknown) => void) =>
      mockEventListeners.get(name)?.delete(handler),
    ),
    emit: jest.fn((name: string, payload: unknown) =>
      mockEventListeners.get(name)?.forEach((handler) => handler(payload)),
    ),
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: { page: { workflowDiagnostic: jest.fn() } },
    transaction: {
      send: {
        gasAccountAction: jest.fn(),
        gasAccountDecision: jest.fn(),
        sendConfirm: jest.fn(),
      },
    },
  },
}));
jest.mock('../../hooks/usePreCheckFeeInfo', () => ({
  usePreCheckFeeInfo: () => ({
    checkFeeInfoIsOverflow: jest.fn(async () => mockFeeOverflow),
    showFeeInfoOverflowConfirm: jest.fn(async () => mockAcceptFeeOverflow),
  }),
}));
jest.mock('../CustomHexDataAlert', () => ({
  showCustomHexDataAlert: jest.fn(),
}));
jest.mock('../TxFee', () => ({ __esModule: true, default: () => null }));
jest.mock('../SignatureConfirmPage/SignGuardFooter', () => ({
  SignGuardFooter: () => null,
  useSignGuardFooter: () => mockGuard,
}));
jest.mock('../SignatureConfirmPage/signGuardCard', () => ({
  getSignGuardCardTop: () => 0,
}));
jest.mock('../SignatureConfirmPage/SignGuardCardParts', () => ({
  SignGuardHeard: () => null,
}));
jest.mock('../ConfirmSheet/ConfirmFooterRoom', () => ({
  ConfirmFooterBox: () => null,
  useConfirmFooterOverProps: () => undefined,
}));
jest.mock('../SignatureConfirmPage/SignGuardWords', () => ({}));
jest.mock('../SignatureConfirmPage/SignGuardPush', () => ({
  useSignGuardPushFooter: ({
    page,
    renderButton,
  }: {
    page: unknown;
    renderButton: (page: unknown) => unknown;
  }) => ({ button: renderButton(page), isClear: false }),
}));
jest.mock('../ConfirmSheet/ConfirmSheetHeight', () => ({
  ConfirmSheetFooterCurtain: () => null,
  useConfirmSheetFooterProps: () => undefined,
}));

const beforeBroadcastAction: IPrimeInfiniBeforeBroadcastAction = {
  type: 'primeInfiniPayment',
  paymentCacheKey: {
    bindingId: 'binding-1',
    paymentId: 'payment-1',
    networkId: 'evm--1',
    contractAddress: '',
    onekeyUserId: 'user-1',
    plan: 'monthly',
    payerAccountId: 'hd-1--0',
    payerAddress: '0xpayer',
  },
};

function getFooterActions() {
  return mockFooterActions.mock.calls[
    mockFooterActions.mock.calls.length - 1
  ][0];
}

describe('TxConfirmActions Gas Account failure exit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVaultSettings.afterSendTxActionEnabled = false;
    mockPayer = 'gasAccount';
    mockFeeOverflow = false;
    mockAcceptFeeOverflow = true;
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('preserves the rental when the quote expires after signing', async () => {
    jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
      .mockResolvedValueOnce({
        preSendTx: { txid: 'rental-tx', orderId: 'rental-order' },
      });
    mockBatchSend.mockRejectedValueOnce(
      createSwapReviewQuoteExpiredError(true),
    );
    const onAbort = jest.fn(() => true);
    const onBeforeSend = jest
      .fn()
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new BeforeSendAbortError('expired', onAbort);
      });
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="tron--0x2b6653dc"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        reviewQuoteValidUntil={1234}
        onBeforeSend={onBeforeSend}
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(mockBatchSend).toHaveBeenCalledWith(
      expect.objectContaining({ reviewQuoteValidUntil: 1234 }),
    );
    expect(onBeforeSend).toHaveBeenLastCalledWith({
      preSendTx: { txid: 'rental-tx', orderId: 'rental-order' },
    });
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
    expect(onSafePreSendFail).not.toHaveBeenCalled();
  });

  it('hands the Max amount left after the fee to the before-send hook', async () => {
    mockNativeAmountToUpdate = { isMaxSend: true, amountToUpdate: '0.95' };
    // The hook ends the attempt here, as a guard that refuses the send does.
    const onAbort = jest.fn(() => true);
    const onBeforeSend = jest.fn((_params?: unknown) => {
      throw new BeforeSendAbortError('stop', onAbort);
    });
    try {
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onBeforeSend={onBeforeSend}
        />,
      );
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
    } finally {
      mockNativeAmountToUpdate = {};
    }
    expect(onBeforeSend).toHaveBeenCalledWith(
      expect.objectContaining({ nativeMaxSendAmount: '0.95' }),
    );
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('stops before broadcasting when the review guard aborts', async () => {
    const onAbort = jest.fn(() => true);
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    const onLateBroadcastAccepted = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforeSend={() => {
          throw new BeforeSendAbortError('expired', onAbort);
        }}
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
        onLateBroadcastAccepted={onLateBroadcastAccepted}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
    expect(onFail).not.toHaveBeenCalled();
    expect(onSafePreSendFail).not.toHaveBeenCalled();
    expect(onLateBroadcastAccepted).not.toHaveBeenCalled();
  });

  it('does not restore an expired review when a post-submission action fails', async () => {
    mockVaultSettings.afterSendTxActionEnabled = true;
    mockBatchSend.mockResolvedValueOnce([]);
    const error = createSwapReviewQuoteExpiredError(true);
    jest
      .spyOn(backgroundApiProxy.serviceSignatureConfirm, 'afterSendTxAction')
      .mockRejectedValueOnce(error);
    const onAbort = jest.fn(() => true);
    const onBeforeSend = jest
      .fn()
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new BeforeSendAbortError('expired', onAbort);
      });
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforeSend={onBeforeSend}
        onFail={onFail}
      />,
    );

    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
    expect(onBeforeSend).toHaveBeenCalledTimes(1);
    expect(onAbort).not.toHaveBeenCalled();
    expect(onFail).toHaveBeenCalledWith(error);
  });

  it.each([
    { code: 40_202, popStack: true },
    { code: 40_202, popStack: false },
    { code: 40_213, popStack: true },
    { code: 40_213, popStack: false },
    { code: 50_000, popStack: true },
    { code: 50_000, popStack: false },
  ])(
    'reports Infini failure once after error $code and popStack=$popStack',
    async ({ code, popStack }) => {
      const error = Object.assign(new Error('Gas Account failed'), { code });
      mockBatchSend.mockRejectedValue(error);
      const onFail = jest.fn();
      const onCancel = jest.fn();
      const screen = render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          beforeBroadcastAction={beforeBroadcastAction}
          popStack={popStack}
          onFail={onFail}
          onCancel={onCancel}
        />,
      );
      expect(getFooterActions().confirmButtonProps?.disabled).toBe(false);
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(onFail).toHaveBeenCalledWith(error);
      expect(
        popStack ? mockNavigation.popStack : mockNavigation.pop,
      ).toHaveBeenCalledTimes(1);
      screen.unmount();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(onCancel).not.toHaveBeenCalled();
      expect(onFail).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['address', 'precheck', 'preActions', 'update'] as const)(
    'exits once after %s failure and ignores late cancellation',
    async (phase) => {
      const stages = {
        address: jest.spyOn(
          backgroundApiProxy.serviceAccount,
          'getAccountAddressForApi',
        ),
        precheck: jest.spyOn(
          backgroundApiProxy.serviceSend,
          'precheckUnsignedTxs',
        ),
        preActions: jest.spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        ),
        update: jest.spyOn(
          backgroundApiProxy.serviceSend,
          'updateUnSignedTxBeforeSending',
        ),
      };
      const error = new Error('Preparation failed');
      jest.mocked(stages[phase]).mockRejectedValueOnce(error);
      const onFail = jest.fn();
      const onCancel = jest.fn();
      const screen = render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          beforeBroadcastAction={beforeBroadcastAction}
          onFail={onFail}
          onCancel={onCancel}
        />,
      );
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(onFail).toHaveBeenCalledWith(error);
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
      screen.unmount();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(onCancel).not.toHaveBeenCalled();
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'stops a cancelled precheck after late %s',
    async (outcome) => {
      let resolve: () => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      jest
        .mocked(
          jest.spyOn(backgroundApiProxy.serviceSend, 'precheckUnsignedTxs'),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((res, rej) => {
              resolve = res;
              reject = rej;
            }),
        );
      const onFail = jest.fn();
      const onCancel = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          beforeBroadcastAction={beforeBroadcastAction}
          onFail={onFail}
          onCancel={onCancel}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await act(async () => {
        if (outcome === 'resolve') resolve();
        else reject(new Error('Late failure'));
        await pending;
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onFail).not.toHaveBeenCalled();
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(mockNavigation.pop).not.toHaveBeenCalled();
    },
  );

  it.each([
    { mode: 'ordinary', outcome: 'resolve' },
    { mode: 'ordinary', outcome: 'reject' },
    { mode: 'infini', outcome: 'resolve' },
    { mode: 'infini', outcome: 'reject' },
  ] as const)(
    'ignores a late before-send $outcome after cancelling an $mode attempt',
    async ({ mode, outcome }) => {
      let resolve: () => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      const onBeforeSend = jest.fn(
        () =>
          new Promise<void>((res, rej) => {
            resolve = res;
            reject = rej;
          }),
      );
      const onFail = jest.fn();
      const onCancel = jest.fn();
      const onSuccess = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          beforeBroadcastAction={
            mode === 'infini' ? beforeBroadcastAction : undefined
          }
          onBeforeSend={onBeforeSend}
          onFail={onFail}
          onCancel={onCancel}
          onSuccess={onSuccess}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      expect(onBeforeSend).toHaveBeenCalledTimes(1);
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        if (outcome === 'resolve') resolve();
        else reject(new Error('Late before-send failure'));
        await pending;
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onFail).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(mockDappApprove.reject).toHaveBeenCalledTimes(1);
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(mockNavigation.pop).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).not.toHaveBeenCalled();
    },
  );

  it('reports a precheck failure separately from an uncertain send failure', async () => {
    const error = new Error('precheck unavailable');
    jest
      .spyOn(backgroundApiProxy.serviceSend, 'precheckUnsignedTxs')
      .mockRejectedValueOnce(error);
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(error);
    });
    expect(onSafePreSendFail).toHaveBeenCalledWith(error);
    expect(onFail).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('reports a rejected pre-action guard as safe before invoking pre-actions', async () => {
    const error = new SafePreActionsGuardError('precision changed');
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforePreActions={() => {
          throw error;
        }}
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(preActions).not.toHaveBeenCalled();
    expect(onSafePreSendFail).toHaveBeenCalledWith(error);
    expect(onFail).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('keeps an ordinary pre-action guard failure on the existing failure path', async () => {
    const error = new Error('guard failed');
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforePreActions={() => {
          throw error;
        }}
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onFail).toHaveBeenCalledWith(error);
    expect(onSafePreSendFail).not.toHaveBeenCalled();
  });

  it('releases a funded reservation on cancellation after a rejected pre-action guard', async () => {
    const error = new SafePreActionsGuardError('precision changed');
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const navigate = withStakeFundingConfirmation({
      intl: createIntl({ locale: 'en' }),
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onBeforePreActions={params.onBeforePreActions}
            onPreActionsLifecycle={params.onPreActionsLifecycle}
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    await navigate({
      encodedTx: mockUnsignedTxs[0].encodedTx,
      onBeforePreActions: () => {
        throw error;
      },
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(guard.beforeSend).not.toHaveBeenCalled();
    expect(guard.onUncertain).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
  });

  it('retains a funded reservation when cancellation races an active pre-action', async () => {
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    let resolvePreAction = () => {};
    const preActions = jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePreAction = () => resolve({ preSendTx: { txid: 'rental' } });
          }),
      );
    const navigate = withStakeFundingConfirmation({
      intl: createIntl({ locale: 'en' }),
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onBeforePreActions={params.onBeforePreActions}
            onPreActionsLifecycle={params.onPreActionsLifecycle}
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    await navigate({ encodedTx: mockUnsignedTxs[0].encodedTx });
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = getFooterActions().onConfirm?.();
      await Promise.resolve();
    });
    expect(preActions).toHaveBeenCalledTimes(1);
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    await act(async () => {
      resolvePreAction();
      await pending;
    });
    expect(mockBatchSend).not.toHaveBeenCalled();
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    expect(guard.onUncertain).toHaveBeenCalledTimes(1);
  });

  it.each([
    'noSideEffect',
    'unknown',
    'reported-unknown',
    'reported-sideEffect',
  ] as const)(
    'resolves a funded cancellation only after a late %s pre-action outcome',
    async (outcome) => {
      const guard = {
        beforeSend: jest.fn(async () => undefined),
        onSafeCancel: jest.fn(async () => undefined),
        onUncertain: jest.fn(async () => undefined),
        onNotStarted: jest.fn(async () => undefined),
        onAccepted: jest.fn(async () => undefined),
        onSent: jest.fn(),
      };
      let finish = () => {};
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              finish = () => {
                if (outcome === 'unknown')
                  reject(new Error('pre-action failed'));
                else if (outcome === 'reported-unknown')
                  resolve({ preActionsOutcome: 'unknown' });
                else if (outcome === 'reported-sideEffect')
                  resolve({ preActionsOutcome: 'sideEffect' });
                else resolve(undefined);
              };
            }),
        );
      const navigate = withStakeFundingConfirmation({
        intl: createIntl({ locale: 'en' }),
        guard,
        onFundingError: jest.fn(),
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
              onPreActionsLifecycle={params.onPreActionsLifecycle}
              onBeforeSend={params.onBeforeSend}
              onFail={params.onConfirmationFail ?? params.onFail}
              onSafePreSendFail={params.onSafePreSendFail}
              onCancel={params.onCancel}
            />,
          );
        },
      });
      await navigate({ encodedTx: mockUnsignedTxs[0].encodedTx });
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
        await Promise.resolve();
      });
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        await Promise.resolve();
      });
      expect(guard.onSafeCancel).not.toHaveBeenCalled();
      expect(guard.onUncertain).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish();
        await pending?.catch(() => undefined);
        await Promise.resolve();
      });
      expect(guard.onSafeCancel).toHaveBeenCalledTimes(
        outcome === 'noSideEffect' ? 1 : 0,
      );
      expect(guard.onUncertain).toHaveBeenCalledTimes(1);
      expect(mockBatchSend).not.toHaveBeenCalled();
    },
  );

  it('does not release or start a second pre-action while the earlier funded attempt is unresolved', async () => {
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    let finishFirst = () => {};
    const preActions = jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = () => resolve(undefined);
          }),
      );
    const makeNavigation = () =>
      withStakeFundingConfirmation({
        intl: createIntl({ locale: 'en' }),
        guard,
        onFundingError: jest.fn(),
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
              onPreActionsLifecycle={params.onPreActionsLifecycle}
              onBeforeSend={params.onBeforeSend}
              onFail={params.onConfirmationFail ?? params.onFail}
              onSafePreSendFail={params.onSafePreSendFail}
              onCancel={params.onCancel}
            />,
          );
        },
      });
    await makeNavigation()({ encodedTx: mockUnsignedTxs[0].encodedTx });
    let first: Promise<void> | undefined;
    await act(async () => {
      first = getFooterActions().onConfirm?.();
      await Promise.resolve();
    });
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    await expect(
      makeNavigation()({ encodedTx: mockUnsignedTxs[0].encodedTx }),
    ).rejects.toThrow();
    expect(preActions).toHaveBeenCalledTimes(1);
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      finishFirst();
      await first;
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('keeps the funded confirmation exclusive while its send guard is awaiting', async () => {
    let finishGuard = () => {};
    const guard = {
      beforeSend: jest.fn(
        () =>
          new Promise<void>((resolve) => {
            finishGuard = resolve;
          }),
      ),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const makeNavigation = () =>
      withStakeFundingConfirmation({
        intl: createIntl({ locale: 'en' }),
        guard,
        onFundingError: jest.fn(),
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
              onPreActionsLifecycle={params.onPreActionsLifecycle}
              onBeforeSend={params.onBeforeSend}
              onFail={params.onConfirmationFail ?? params.onFail}
              onSafePreSendFail={params.onSafePreSendFail}
              onCancel={params.onCancel}
            />,
          );
        },
      });
    await makeNavigation()({ encodedTx: mockUnsignedTxs[0].encodedTx });
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = getFooterActions().onConfirm?.();
      await Promise.resolve();
    });
    expect(guard.beforeSend).toHaveBeenCalledTimes(1);
    await expect(
      makeNavigation()({ encodedTx: mockUnsignedTxs[0].encodedTx }),
    ).rejects.toThrow();
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      finishGuard();
      await pending?.catch(() => undefined);
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('safely releases funded confirmation after a local signing cancellation without pre-action effects', async () => {
    mockPayer = 'native';
    const error = new PasswordPromptDialogCancel();
    mockBatchSend.mockRejectedValueOnce(error);
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const navigate = withStakeFundingConfirmation({
      intl: createIntl({ locale: 'en' }),
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onPreActionsLifecycle={params.onPreActionsLifecycle}
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    await navigate({ encodedTx: mockUnsignedTxs[0].encodedTx });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      await Promise.resolve();
    });
    expect(guard.beforeSend).toHaveBeenCalledTimes(1);
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
  });

  it('does not mark an unstarted retry unknown after a safe funded guard failure', async () => {
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const navigate = withStakeFundingConfirmation({
      intl: createIntl({ locale: 'en' }),
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onPreActionsLifecycle={params.onPreActionsLifecycle}
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    const uncertain = jest.fn();
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      encodedTx: mockUnsignedTxs[0].encodedTx,
      expiredMessage: 'expired',
      beforeSendGuard: async () => {
        throw new OneKeyLocalError('expired guard');
      },
      onPreActionsUncertain: uncertain,
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'expired guard',
      );
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
    });
    expect(uncertain).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it.each(['noSideEffect', 'sideEffect', 'unknown'] as const)(
    'reports a late pre-action outcome as %s for the original attempt',
    async (outcome) => {
      let resolvePreAction = () => {};
      let rejectPreAction = () => {};
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              resolvePreAction = () =>
                resolve(
                  outcome === 'sideEffect'
                    ? { preSendTx: { txid: 'rental' } }
                    : undefined,
                );
              rejectPreAction = () => reject(new Error('pre-action failed'));
            }),
        );
      const onPreActionsLifecycle = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onPreActionsLifecycle={onPreActionsLifecycle}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
        await Promise.resolve();
      });
      expect(onPreActionsLifecycle).toHaveBeenCalledTimes(1);
      const started = onPreActionsLifecycle.mock.calls[0][0];
      expect(started.status).toBe('started');
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        await Promise.resolve();
      });
      await act(async () => {
        if (outcome === 'unknown') rejectPreAction();
        else resolvePreAction();
        await pending?.catch(() => undefined);
      });
      expect(onPreActionsLifecycle.mock.calls).toEqual([
        [started],
        [{ attemptId: started.attemptId, status: outcome }],
      ]);
      expect(mockBatchSend).not.toHaveBeenCalled();
    },
  );

  it.each(['sideEffect', 'unknown'] as const)(
    'preserves an explicit %s outcome without a pre-send transaction',
    async (outcome) => {
      let complete = () => {};
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              complete = () => resolve({ preActionsOutcome: outcome });
            }),
        );
      const onPreActionsLifecycle = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="tron--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onPreActionsLifecycle={onPreActionsLifecycle}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
        await Promise.resolve();
      });
      const started = onPreActionsLifecycle.mock.calls[0][0];
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        complete();
        await pending?.catch(() => undefined);
      });
      expect(onPreActionsLifecycle.mock.calls).toEqual([
        [started],
        [{ attemptId: started.attemptId, status: outcome }],
      ]);
      expect(mockBatchSend).not.toHaveBeenCalled();
    },
  );

  it.each(['started', 'noSideEffect', 'unknown'] as const)(
    'cleans up confirmation if the pre-action observer throws on %s',
    async (failingStatus) => {
      const preActions = jest.spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      );
      preActions.mockReset();
      if (failingStatus === 'unknown') {
        preActions.mockRejectedValueOnce(new Error('pre-action failed'));
      } else {
        preActions.mockResolvedValueOnce(undefined);
      }
      const onFail = jest.fn();
      const onPreActionsLifecycle = jest.fn(
        ({ status }: { status: string }) => {
          if (status === failingStatus)
            throw new OneKeyLocalError('observer failed');
        },
      );
      const reportError = jest.spyOn(console, 'error').mockImplementation();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onPreActionsLifecycle={onPreActionsLifecycle}
          onFail={onFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
      });
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(preActions).toHaveBeenCalledTimes(
        failingStatus === 'started' ? 0 : 1,
      );
      reportError.mockRestore();
      preActions.mockRestore();
    },
  );

  it('does not start pre-actions if the lifecycle observer synchronously cancels', async () => {
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    const events: string[] = [];
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onPreActionsLifecycle={({ status }) => {
          events.push(status);
          if (status === 'started')
            getFooterActions().onCancel(jest.fn(), jest.fn());
        }}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(events).toEqual(['started', 'noSideEffect']);
    expect(preActions).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('does not start pre-actions from a stale Earn confirmation after task abort', async () => {
    const abortController = new AbortController();
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    const result = waitForEarnTransactionConfirm({
      expiredMessage: 'expired',
      signal: abortController.signal,
      onPreActionsUncertain: jest.fn(),
      navigationToTxConfirm: async (options) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onPreActionsLifecycle={options.onPreActionsLifecycle}
            onBeforeSend={options.onBeforeSend}
            onSafePreSendFail={options.onSafePreSendFail}
            onFail={options.onFail}
            onCancel={options.onCancel}
          />,
        );
      },
    });
    abortController.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
    });
    expect(preActions).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('keeps a rejected pre-action observer safe when the backend has not started', async () => {
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    const navigate = withStakeFundingConfirmation({
      intl: createIntl({ locale: 'en' }),
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onPreActionsLifecycle={params.onPreActionsLifecycle}
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    await navigate({
      encodedTx: mockUnsignedTxs[0].encodedTx,
      onPreActionsLifecycle: ({ status }) => {
        if (status === 'started') throw new OneKeyLocalError('observer failed');
      },
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
    });
    expect(preActions).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
  });

  it('keeps a guard failure after a pre-action on the uncertain path', async () => {
    const error = new SafePreActionsGuardError(
      'precision changed after pre-action',
    );
    jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
      .mockResolvedValueOnce({
        preSendTx: { txid: 'pre-send' },
        reviewQuoteExpiredBeforeSubmit: true,
      });
    const onBeforePreActions = jest
      .fn()
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw error;
      });
    const onFail = jest.fn();
    const onSafePreSendFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforePreActions={onBeforePreActions}
        onFail={onFail}
        onSafePreSendFail={onSafePreSendFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onFail).toHaveBeenCalledWith(error);
    expect(onSafePreSendFail).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it.each([new PasswordPromptDialogCancel(), new UserCancel()])(
    'releases an Earn send after a local signing cancellation: %s',
    async (error) => {
      mockPayer = 'native';
      mockBatchSend.mockRejectedValueOnce(error);
      const blocked = jest.fn();
      const uncertain = jest.fn();
      const operation = waitForEarnTransactionConfirm({
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
              onBeforeSend={params.onBeforeSend}
              onSafePreSendFail={params.onSafePreSendFail}
              onFail={params.onFail}
              onCancel={params.onCancel}
              onSuccess={params.onSuccess}
            />,
          );
        },
        expiredMessage: 'expired',
        onSendBlocked: blocked,
        onUncertainFailure: uncertain,
      });
      const outcome = operation.catch((failure: unknown) => failure);
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      await expect(outcome).resolves.toBe(error);
      expect(blocked).toHaveBeenCalledTimes(1);
      expect(uncertain).not.toHaveBeenCalled();
    },
  );

  it.each([
    'batch',
    'pre-send',
    'reported-uncertain',
    'reported-effect',
    'external',
    'unknown',
  ] as const)(
    'keeps %s failures on the uncertain failure path',
    async (scenario) => {
      mockPayer = 'native';
      const error =
        scenario === 'unknown' ? new Error('RPC timeout') : new UserCancel();
      mockBatchSend.mockRejectedValueOnce(error);
      if (scenario === 'batch')
        jest
          .spyOn(
            backgroundApiProxy.serviceSend,
            'updateUnSignedTxBeforeSending',
          )
          .mockResolvedValueOnce([
            ...mockUnsignedTxs,
            { ...mockUnsignedTxs[0], uuid: 'tx-2' },
          ]);
      if (scenario === 'pre-send')
        jest
          .spyOn(
            backgroundApiProxy.serviceSignatureConfirm,
            'preActionsBeforeSending',
          )
          .mockResolvedValueOnce({ preSendTx: { txid: 'pre-send-tx' } });
      if (scenario === 'reported-uncertain' || scenario === 'reported-effect')
        jest
          .spyOn(
            backgroundApiProxy.serviceSignatureConfirm,
            'preActionsBeforeSending',
          )
          .mockResolvedValueOnce({
            preActionsOutcome:
              scenario === 'reported-effect' ? 'sideEffect' : 'unknown',
          });
      const onFail = jest.fn();
      const onSafePreSendFail = jest.fn();
      render(
        <TxConfirmActions
          accountId={
            scenario === 'external' ? 'external--wallet--0' : 'hd-1--0'
          }
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(onFail).toHaveBeenCalledWith(error);
      expect(onSafePreSendFail).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['EIP-1193', 4001],
    ['WalletConnect', 5000],
  ])(
    'releases an external wallet send its wallet turned down (%s)',
    async (_source, code) => {
      mockPayer = 'native';
      // As the background's @toastIfError leaves it
      const error = Object.assign(new Error('User rejected.'), {
        code,
        autoToast: true,
      });
      mockBatchSend.mockRejectedValueOnce(error);
      const onFail = jest.fn();
      const onSafePreSendFail = jest.fn();
      render(
        <TxConfirmActions
          accountId="external--wallet--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(onSafePreSendFail).toHaveBeenCalledWith(error);
      expect(onFail).not.toHaveBeenCalled();
      // Turned down in the wallet: no toast, as for a password cancel
      expect(error.autoToast).toBe(false);
    },
  );

  it('keeps the toast for an external rejection a flow does not take back', async () => {
    mockPayer = 'native';
    const error = Object.assign(new Error('User rejected.'), {
      code: 4001,
      autoToast: true,
    });
    mockBatchSend.mockRejectedValueOnce(error);
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="external--wallet--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onFail).toHaveBeenCalledWith(error);
    expect(error.autoToast).toBe(true);
  });

  it.each(['batch', 'internal'] as const)(
    'keeps a %s wallet-rejection code on the uncertain failure path',
    async (scenario) => {
      // A batch turned down in its external wallet stays quiet (GLOBAL-14);
      // the rejection code from an internal account is not a wallet's answer
      mockPayer = 'native';
      const error = Object.assign(new Error('User rejected.'), {
        code: 4001,
        autoToast: true,
      });
      mockBatchSend.mockRejectedValueOnce(error);
      if (scenario === 'batch')
        jest
          .spyOn(
            backgroundApiProxy.serviceSend,
            'updateUnSignedTxBeforeSending',
          )
          .mockResolvedValueOnce([
            ...mockUnsignedTxs,
            { ...mockUnsignedTxs[0], uuid: 'tx-2' },
          ]);
      const onFail = jest.fn();
      const onSafePreSendFail = jest.fn();
      render(
        <TxConfirmActions
          accountId={scenario === 'batch' ? 'external--wallet--0' : 'hd-1--0'}
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(onFail).toHaveBeenCalledWith(error);
      expect(onSafePreSendFail).not.toHaveBeenCalled();
      expect(error.autoToast).toBe(scenario === 'internal');
    },
  );

  it.each([
    ['pre-send', 'device cancel'],
    ['reported-effect', 'device cancel'],
    ['pre-send', 'password cancel'],
  ] as const)(
    'mutes a %s %s for a flow that handles its own failures',
    async (scenario, kind) => {
      mockPayer = 'native';
      // As the background's @toastIfError leaves it
      const error = Object.assign(
        kind === 'device cancel'
          ? new UserCancel()
          : new PasswordPromptDialogCancel(),
        { autoToast: true },
      );
      mockBatchSend.mockRejectedValueOnce(error);
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockResolvedValueOnce(
          scenario === 'pre-send'
            ? { preSendTx: { txid: 'pre-send-tx' } }
            : { preActionsOutcome: 'sideEffect' },
        );
      const onFail = jest.fn();
      const onSafePreSendFail = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      // Pre-actions may have done something, so the flow still decides
      expect(onFail).toHaveBeenCalledWith(error);
      expect(onSafePreSendFail).not.toHaveBeenCalled();
      expect(error.autoToast).toBe(false);
    },
  );

  it('keeps the toast for a device cancel a flow does not handle itself', async () => {
    mockPayer = 'native';
    const error = Object.assign(new UserCancel(), { autoToast: true });
    mockBatchSend.mockRejectedValueOnce(error);
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onFail).toHaveBeenCalledWith(error);
    expect(error.autoToast).toBe(true);
  });

  // STK-02: the device signs before the send is broadcast
  it.each([new InvalidPIN(), new ConnectTimeoutError()])(
    'releases an Earn send the device failed before signing: %s',
    async (error) => {
      mockPayer = 'native';
      mockBatchSend.mockRejectedValueOnce(error);
      const blocked = jest.fn();
      const uncertain = jest.fn();
      const operation = waitForEarnTransactionConfirm({
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
              onBeforeSend={params.onBeforeSend}
              onSafePreSendFail={params.onSafePreSendFail}
              onFail={params.onFail}
              onCancel={params.onCancel}
              onSuccess={params.onSuccess}
            />,
          );
        },
        expiredMessage: 'expired',
        onSendBlocked: blocked,
        onUncertainFailure: uncertain,
      });
      const outcome = operation.catch((failure: unknown) => failure);
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      await expect(outcome).resolves.toBe(error);
      expect(blocked).toHaveBeenCalledTimes(1);
      expect(uncertain).not.toHaveBeenCalled();
      // Unlike a cancel, what the device said is still shown
      expect(error.autoToast).not.toBe(false);
    },
  );

  it('keeps a device failure on onFail for a send that does not take it back itself', async () => {
    mockPayer = 'native';
    const error = new ConnectTimeoutError();
    mockBatchSend.mockRejectedValueOnce(error);
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith(error);
    expect(error.autoToast).not.toBe(false);
  });

  it('retries an Earn confirmation after a safe precheck failure and submits once', async () => {
    mockGetWallet.mockResolvedValue(undefined);
    mockGetDevice.mockResolvedValue(undefined);
    jest
      .spyOn(backgroundApiProxy.serviceSend, 'precheckUnsignedTxs')
      .mockRejectedValueOnce(new Error('precheck unavailable'));
    mockBatchSend.mockResolvedValueOnce([
      {
        signedTx: { uuid: 'tx-uuid-1', txid: 'txid-1' },
        decodedTx: { actions: [] },
      },
    ]);
    const submitted = jest.fn();
    const uncertain = jest.fn();
    const operation = waitForEarnTransactionConfirm({
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onBeforeSend={params.onBeforeSend}
            onSafePreSendFail={params.onSafePreSendFail}
            onFail={params.onFail}
            onCancel={params.onCancel}
            onSuccess={params.onSuccess}
          />,
        );
      },
      expiredMessage: 'expired',
      onSubmitted: submitted,
      onUncertainFailure: uncertain,
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'precheck unavailable',
      );
    });
    expect(mockBatchSend).not.toHaveBeenCalled();
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    await expect(operation).resolves.toEqual(
      expect.objectContaining({ status: 'success' }),
    );
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(uncertain).not.toHaveBeenCalled();
  });

  it.each(['preaction-fails', 'update-fails', 'guard-fails'] as const)(
    'does not repeat an Earn pre-action after its outcome may be recorded: %s',
    async (stage) => {
      const preActions = jest.spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      );
      if (stage === 'preaction-fails')
        preActions.mockRejectedValueOnce(new Error('preaction failed'));
      else preActions.mockResolvedValueOnce({ preSendTx: { txid: '' } });
      if (stage === 'update-fails')
        jest
          .spyOn(
            backgroundApiProxy.serviceSend,
            'updateUnSignedTxBeforeSending',
          )
          .mockRejectedValueOnce(new Error('update failed'));
      const onFail = jest.fn();
      const onSafePreSendFail = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onBeforeSend={
            stage === 'guard-fails'
              ? async () => {
                  throw new OneKeyLocalError('guard failed');
                }
              : undefined
          }
          onFail={onFail}
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
      });
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(onSafePreSendFail).not.toHaveBeenCalled();
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
          'cannot be retried',
        );
      });
      expect(preActions).toHaveBeenCalledTimes(1);
      expect(mockBatchSend).not.toHaveBeenCalled();
    },
  );

  it('does not repeat an Earn pre-action after declining a high fee', async () => {
    mockPayer = 'native';
    mockFeeOverflow = true;
    mockAcceptFeeOverflow = false;
    const preActions = jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
      .mockResolvedValueOnce({ preSendTx: { txid: '' } });
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
        onSafePreSendFail={jest.fn()}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'cannot be retried',
      );
    });
    expect(preActions).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('reports an active before-send failure once without sending', async () => {
    const error = new Error('before-send failure');
    const onFail = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforeSend={async () => {
          throw error;
        }}
        onFail={onFail}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(error);
    });
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith(error);
    expect(mockDappApprove.reject).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('passes the transactions actually rebuilt for sending to the send guard', async () => {
    const rebuilt = mockUnsignedTxs.map((tx) => ({
      ...tx,
      uuid: 'rebuilt-id',
    }));
    jest
      .spyOn(backgroundApiProxy.serviceSend, 'updateUnSignedTxBeforeSending')
      .mockResolvedValueOnce(rebuilt);
    const onBeforeSend = jest.fn(() => {
      throw new OneKeyLocalError('stop before send');
    });
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onBeforeSend={onBeforeSend}
        onFail={jest.fn()}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'stop before send',
      );
    });
    expect(onBeforeSend).toHaveBeenCalledWith({
      preSendTx: undefined,
      unsignedTxs: rebuilt,
    });
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('forwards opt-in batch identity protection to the background send', async () => {
    mockBatchSend.mockRejectedValueOnce(new Error('stop after send starts'));
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        preserveBatchTxIds
        onFail={jest.fn()}
      />,
    );
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'stop after send starts',
      );
    });
    expect(mockBatchSend).toHaveBeenCalledWith(
      expect.objectContaining({ preserveBatchTxIds: true }),
    );
  });

  it.each([
    { legacyScanner: false, userCancelled: false },
    { legacyScanner: false, userCancelled: true },
    { legacyScanner: true, userCancelled: false },
  ])(
    'continues QR rental after delayed rebuild, legacy=$legacyScanner cancelled=$userCancelled',
    async ({ legacyScanner, userCancelled }) => {
      mockCurrentRoute.mockReturnValue({
        name: legacyScanner ? 'ScanQrCodeStack' : 'Confirm',
      });
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockResolvedValueOnce({ preSendTx: { txid: 'rental' } });
      let resolveRebuild: (value: typeof mockUnsignedTxs) => void = () =>
        undefined;
      jest
        .spyOn(backgroundApiProxy.serviceSend, 'updateUnSignedTxBeforeSending')
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveRebuild = resolve;
            }),
        );
      mockBatchSend.mockRejectedValue(
        new Error('Stop after main signing starts'),
      );
      const onCancel = jest.fn();
      const screen = render(
        <TxConfirmActions
          accountId="qr-1--0"
          networkId="tron--0x2b6653dc"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onCancel={onCancel}
        />,
      );
      // Reproduce the old internal pop unmounting the underlying confirmation.
      mockNavigation.popStack.mockImplementationOnce(() => {
        if (legacyScanner)
          mockCurrentRoute.mockReturnValue({ name: 'Confirm' });
        else screen.unmount();
      });
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      expect(mockNavigation.popStack).toHaveBeenCalledTimes(
        legacyScanner ? 1 : 0,
      );
      if (userCancelled) screen.unmount();
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      await act(async () => {
        resolveRebuild(mockUnsignedTxs);
        await pending?.catch(() => undefined);
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(userCancelled ? 0 : 1);
      expect(onCancel).toHaveBeenCalledTimes(userCancelled ? 1 : 0);
      mockNavigation.popStack.mockReset();
    },
  );

  it.each([40_202, 40_213])(
    'keeps ordinary sends retryable and cancellable after error %s',
    async (code) => {
      mockBatchSend.mockRejectedValue(
        Object.assign(new Error('Gas Account failed'), { code }),
      );
      const onFail = jest.fn();
      const onCancel = jest.fn();
      const screen = render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onCancel={onCancel}
        />,
      );
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(2);
      expect(onFail).not.toHaveBeenCalled();
      expect(mockNavigation.pop).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).not.toHaveBeenCalled();
      getFooterActions().onCancel(jest.fn(), jest.fn());
      screen.unmount();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { code: 40_202, retry: 'valid' },
    { code: 40_213, retry: 'valid' },
    { code: 40_202, retry: 'account' },
    { code: 40_213, retry: 'allowance' },
    { code: 40_213, retry: 'approve-allowance' },
  ] as const)(
    'rechecks the direct legacy reset before manual retry after Gas Account error $code: $retry',
    async ({ code, retry }) => {
      mockBatchSend.mockReset();
      const ownerAddressSpy = jest.spyOn(
        backgroundApiProxy.serviceAccount,
        'getAccountAddressForApi',
      );
      ownerAddressSpy.mockReset().mockResolvedValue('0xpayer');
      let rejectSend: (error: Error) => void = () => undefined;
      mockBatchSend.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSend = reject;
          }),
      );
      mockBatchSend.mockRejectedValueOnce(
        Object.assign(new Error('Gas Account failed'), { code }),
      );
      mockAllowance.mockResolvedValue({
        allowanceParsed: retry === 'approve-allowance' ? '0' : '4',
      });
      let handle: IDepositTaskHandle | undefined;
      let operation: Promise<boolean> | undefined;
      await act(async () => {
        operation = runDirectDepositTask({
          identity: {
            accountId: 'hd-1--0',
            accountAddress: '0xpayer',
            networkId: 'evm--1',
            provider: 'aave',
            vault: 'vault',
            inputTokenAddress: 'token',
            depositTokenAddress: 'token',
            amount: '10',
            spenderAddress: 'spender',
          },
          token: {
            address: 'token',
            name: 'Token',
            symbol: 'TOKEN',
            decimals: 6,
            isNative: false,
          },
          requiresAllowanceReset: retry !== 'approve-allowance',
          allowanceVerificationMode: 'legacy',
          signal: new AbortController().signal,
          isCurrent: () => true,
          confirmReset: async () => true,
          prepareDeposit: async () => ({ type: 'cancelled' }),
          confirm: (params) =>
            waitForEarnTransactionConfirm({
              ...params,
              navigationToTxConfirm: async (options) => {
                render(
                  <TxConfirmActions
                    accountId="hd-1--0"
                    networkId="evm--1"
                    securityCheckConfirmation="none"
                    securityCheckAcknowledgementKey="tx-1"
                    onBeforeSend={options.onBeforeSend}
                    onFail={options.onFail}
                    onCancel={options.onCancel}
                    onSuccess={options.onSuccess}
                  />,
                );
              },
              expiredMessage: 'expired',
            }),
          onTaskReady: (value) => {
            handle = value;
          },
          onDepositSuccess: async () => undefined,
          formatMessage: (id) => id,
        });
      });
      let first: Promise<void> | undefined;
      await act(async () => {
        first = getFooterActions().onConfirm?.();
      });
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(1);
      await act(async () => {
        rejectSend(Object.assign(new Error('Gas Account failed'), { code }));
        await first;
      });
      expect(handle?.getTask().steps[0].status.type).toBe('sending');
      const callsBeforeRetry = mockAllowance.mock.calls.length;
      if (retry === 'account')
        ownerAddressSpy
          .mockResolvedValueOnce('0xother')
          .mockResolvedValueOnce('0xother');
      if (retry === 'allowance')
        mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      if (retry === 'approve-allowance')
        mockAllowance.mockResolvedValue({ allowanceParsed: '10' });
      if (retry === 'valid') {
        await act(async () => {
          await getFooterActions().onConfirm?.();
        });
        expect(mockBatchSend).toHaveBeenCalledTimes(2);
        expect(mockAllowance.mock.calls.length).toBeGreaterThan(
          callsBeforeRetry,
        );
        expect(handle?.getTask().steps[0].status.type).toBe('sending');
        await act(async () => {
          getFooterActions().onCancel(jest.fn(), jest.fn());
          await operation;
        });
      } else {
        await act(async () => {
          await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
          await expect(operation).rejects.toThrow();
        });
        expect(mockBatchSend).toHaveBeenCalledTimes(1);
      }
      expect(handle?.getTask().steps[0].status.type).toBe('unknown');
      ownerAddressSpy.mockReset().mockResolvedValue('0xpayer');
      mockBatchSend.mockReset();
    },
  );

  it.each([
    { code: 40_202, exit: 'cancel' },
    { code: 40_213, exit: 'cancel' },
    { code: 40_202, exit: 'scope-change' },
    { code: 40_213, exit: 'scope-change' },
  ])(
    'keeps a Native task uncertain after Gas Account error $code and $exit',
    async ({ code, exit }) => {
      let rejectSend: (error: Error) => void = () => undefined;
      mockBatchSend.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSend = reject;
          }),
      );
      mockBatchSend.mockRejectedValueOnce(
        Object.assign(new Error('Gas Account failed'), { code }),
      );
      let ownerCurrent = true;
      const guard = jest.fn(async () => {
        if (!ownerCurrent) throw new OneKeyLocalError('expired');
      });
      const task = createDepositTask({
        taskId: 'native-task',
        identity: {
          accountId: 'account',
          accountAddress: 'owner',
          networkId: 'evm--1',
          provider: 'native',
          vault: 'vault',
          inputTokenAddress: 'native',
          depositTokenAddress: 'wrapped',
          amount: '1',
          spenderAddress: 'spender',
        },
        steps: [
          { id: 'wrap', kind: 'wrap' },
          { id: 'approve', kind: 'approve' },
          { id: 'deposit', kind: 'deposit' },
        ],
      });
      const taskController = createDepositTaskController({
        task,
        isCurrent: () => true,
        onChange: () => undefined,
        adapter: {
          prepare: async () => ({ type: 'confirm', prepared: undefined }),
          confirm: async ({ signal, onBeforeSend, onSendBlocked }) => {
            const result = await waitForEarnTransactionConfirm({
              navigationToTxConfirm: async (params) => {
                render(
                  <TxConfirmActions
                    accountId="hd-1--0"
                    networkId="evm--1"
                    securityCheckConfirmation="none"
                    securityCheckAcknowledgementKey="tx-1"
                    onBeforeSend={params.onBeforeSend}
                    onFail={params.onFail}
                    onCancel={params.onCancel}
                    onSuccess={params.onSuccess}
                  />,
                );
              },
              expiredMessage: 'expired',
              signal,
              allowManualResubmission: true,
              beforeSendGuard: guard,
              onSendStarted: onBeforeSend,
              onSendBlocked,
            });
            return {
              type: result.status === 'cancel' ? 'cancelled' : 'submitted',
            };
          },
          waitForFinalStatus: async () => 'unknown',
          verify: async () => false,
        },
      });
      let operation: Promise<void> | undefined;
      await act(async () => {
        operation = taskController.run();
      });
      let first: Promise<void> | undefined;
      await act(async () => {
        first = getFooterActions().onConfirm?.();
      });
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(1);
      expect(guard).toHaveBeenCalledTimes(1);
      await act(async () => {
        rejectSend(Object.assign(new Error('Gas Account failed'), { code }));
        await first;
      });
      expect(taskController.getTask().steps[0].status.type).toBe('sending');
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(2);
      expect(guard).toHaveBeenCalledTimes(2);
      expect(taskController.getTask().steps[0].status.type).toBe('sending');
      if (exit === 'scope-change') {
        ownerCurrent = false;
        await act(async () => {
          await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
            'expired',
          );
          await operation;
        });
        expect(guard).toHaveBeenCalledTimes(3);
        expect(mockBatchSend).toHaveBeenCalledTimes(2);
      } else {
        await act(async () => {
          getFooterActions().onCancel(jest.fn(), jest.fn());
          await operation;
        });
      }
      expect(taskController.getTask().steps[0].status.type).toBe('unknown');
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'ignores a late %s after cancellation and blocks concurrent confirmation',
    async (outcome) => {
      let resolveSend: (value: unknown) => void = () => undefined;
      let rejectSend: (error: Error) => void = () => undefined;
      mockBatchSend.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            resolveSend = resolve;
            rejectSend = reject;
          }),
      );
      const onFail = jest.fn();
      const onCancel = jest.fn();
      const onSuccess = jest.fn();
      const screen = render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          beforeBroadcastAction={beforeBroadcastAction}
          onFail={onFail}
          onCancel={onCancel}
          onSuccess={onSuccess}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(1);
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await act(async () => {
        if (outcome === 'resolve') {
          resolveSend([]);
        } else {
          rejectSend(new Error('RPC timeout'));
        }
        await pending;
      });
      screen.unmount();
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onFail).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(mockNavigation.pop).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).not.toHaveBeenCalled();
    },
  );

  it('still cancels an Infini confirmation dismissed without sending', () => {
    const onCancel = jest.fn();
    const screen = render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        beforeBroadcastAction={beforeBroadcastAction}
        onCancel={onCancel}
      />,
    );
    screen.unmount();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });
});

describe('TxConfirmActions late broadcast observer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockBroadcastFact.mockReset();
    mockBroadcastFactByUuid
      .mockReset()
      .mockResolvedValue({ status: 'unknown' });
    mockAfterSendEnabled = false;
    mockAfterSend.mockReset().mockResolvedValue();
    mockGetWallet.mockReset().mockResolvedValue(undefined);
    mockGetDevice.mockReset().mockResolvedValue(undefined);
  });

  it.each(['afterSend', 'afterSendFailure', 'wallet'] as const)(
    'reports a verified broadcast without old UI when cancelled during %s',
    async (phase) => {
      let resolveGate: () => void = () => undefined;
      let rejectGate: (error: Error) => void = () => undefined;
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });
      mockAfterSendEnabled = phase !== 'wallet';
      if (phase === 'wallet')
        mockGetWallet.mockImplementation(async () => {
          await gate;
          return undefined;
        });
      else mockAfterSend.mockImplementation(() => gate);
      const fact = {
        uuid: 'tx-uuid-1',
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        txid: 'txid-1',
      };
      mockBatchSend.mockResolvedValue([
        {
          signedTx: { uuid: fact.uuid, txid: fact.txid },
          decodedTx: { actions: [] },
        },
      ]);
      mockBroadcastFact.mockResolvedValue({ status: 'accepted', ...fact });
      const onSuccess = jest.fn();
      const onFail = jest.fn();
      const onLateBroadcastAccepted = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onSuccess={onSuccess}
          onFail={onFail}
          onLateBroadcastAccepted={onLateBroadcastAccepted}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      expect(
        phase === 'wallet' ? mockGetWallet : mockAfterSend,
      ).toHaveBeenCalledTimes(1);
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        if (phase === 'afterSendFailure') rejectGate(new Error('late error'));
        else resolveGate();
        await pending;
      });
      expect(onLateBroadcastAccepted).toHaveBeenCalledTimes(1);
      expect(onLateBroadcastAccepted).toHaveBeenCalledWith(fact);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onFail).not.toHaveBeenCalled();
      expect(Toast.success).not.toHaveBeenCalled();
      expect(mockDappApprove.resolve).not.toHaveBeenCalled();
      expect(mockNavigation.pop).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).not.toHaveBeenCalled();
    },
  );

  it('preserves the normal success handoff without reporting a late broadcast', async () => {
    mockAfterSendEnabled = true;
    mockBatchSend.mockResolvedValue([
      {
        signedTx: { uuid: 'tx-uuid-1', txid: 'txid-1' },
        decodedTx: { actions: [] },
      },
    ]);
    const onSuccess = jest.fn();
    const onLateBroadcastAccepted = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onSuccess={onSuccess}
        onLateBroadcastAccepted={onLateBroadcastAccepted}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(Toast.success).toHaveBeenCalledTimes(1);
    expect(onLateBroadcastAccepted).not.toHaveBeenCalled();
    expect(mockBroadcastFact).not.toHaveBeenCalled();
    expect(mockBroadcastFactByUuid).not.toHaveBeenCalled();
  });

  it.each(['accepted', 'unknown', 'wrongAccount', 'wrongUuid'] as const)(
    'recovers only the scoped accepted fact if failure precedes the broadcast event (%s)',
    async (scenario) => {
      const fact = {
        uuid: 'tx-uuid-1',
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        txid: 'txid-1',
      };
      mockBroadcastFactByUuid.mockResolvedValue(
        scenario === 'unknown'
          ? { status: 'unknown' }
          : {
              status: 'accepted',
              ...fact,
              ...(scenario === 'wrongAccount' ? { accountId: 'other' } : {}),
              ...(scenario === 'wrongUuid' ? { uuid: 'other' } : {}),
            },
      );
      mockBroadcastFact.mockResolvedValue({ status: 'accepted', ...fact });
      mockBatchSend.mockRejectedValue(new Error('history db locked'));
      const onLateBroadcastAccepted = jest.fn();
      const onFail = jest.fn();
      render(
        <TxConfirmActions
          accountId={fact.accountId}
          networkId={fact.networkId}
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onLateBroadcastAccepted={onLateBroadcastAccepted}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
          'history db locked',
        );
      });
      // The cross-runtime event may arrive after the rejection and listener disposal.
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, fact);
      });
      expect(mockBroadcastFactByUuid).toHaveBeenCalledWith({
        uuid: fact.uuid,
        accountId: fact.accountId,
        networkId: fact.networkId,
      });
      expect(onFail).toHaveBeenCalledTimes(1);
      if (scenario === 'accepted') {
        expect(onLateBroadcastAccepted).toHaveBeenCalledTimes(1);
        expect(onLateBroadcastAccepted).toHaveBeenCalledWith(fact);
      } else {
        expect(onLateBroadcastAccepted).not.toHaveBeenCalled();
      }
      expect(mockBatchSend).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['accepted', 'unknown'] as const)(
    'checks a broadcast before reporting a bookkeeping failure (%s)',
    async (status) => {
      const fact = {
        uuid: 'tx-uuid-1',
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        txid: 'txid-1',
      };
      const error = new Error('history db locked');
      mockBroadcastFact.mockResolvedValue(
        status === 'accepted' ? { status, ...fact } : { status },
      );
      mockBroadcastFactByUuid.mockResolvedValue(
        status === 'accepted' ? { status, ...fact } : { status },
      );
      mockBatchSend.mockImplementation(async () => {
        appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, fact);
        throw error;
      });
      const onLateBroadcastAccepted = jest.fn();
      const onFail = jest.fn();
      const onSuccess = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onFail={onFail}
          onSuccess={onSuccess}
          onLateBroadcastAccepted={onLateBroadcastAccepted}
        />,
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow(error);
      });
      expect(mockBroadcastFact).toHaveBeenCalledWith(fact);
      expect(onFail).toHaveBeenCalledWith(error);
      expect(onSuccess).not.toHaveBeenCalled();
      if (status === 'accepted') {
        expect(onLateBroadcastAccepted).toHaveBeenCalledTimes(1);
        expect(onLateBroadcastAccepted).toHaveBeenCalledWith(fact);
        expect(onFail.mock.invocationCallOrder[0]).toBeLessThan(
          onLateBroadcastAccepted.mock.invocationCallOrder[0],
        );
      } else {
        expect(onLateBroadcastAccepted).not.toHaveBeenCalled();
      }
    },
  );

  it('retains the accepted hash in the Earn task after a bookkeeping failure', async () => {
    const fact = {
      uuid: 'tx-uuid-1',
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      txid: 'txid-1',
    };
    mockBroadcastFact.mockResolvedValue({ status: 'accepted', ...fact });
    mockBroadcastFactByUuid.mockResolvedValue({ status: 'accepted', ...fact });
    mockBatchSend.mockImplementation(async () => {
      throw new OneKeyLocalError('history db locked');
    });
    const nextStep = jest.fn();
    const task = createDepositTask({
      taskId: 'deposit-task',
      identity: {
        accountId: fact.accountId,
        accountAddress: '0xpayer',
        networkId: fact.networkId,
        provider: 'native',
        vault: 'vault',
        inputTokenAddress: 'native',
        depositTokenAddress: 'wrapped',
        amount: '1',
        spenderAddress: 'spender',
      },
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const taskController = createDepositTaskController({
      task,
      isCurrent: () => true,
      onChange: () => undefined,
      adapter: {
        prepare: async ({ step }) => {
          if (step.id === 'deposit') nextStep();
          return { type: 'confirm', prepared: undefined };
        },
        confirm: async ({ signal, onBeforeSend, onLateBroadcastAccepted }) => {
          const result = await waitForEarnTransactionConfirm({
            navigationToTxConfirm: async (params) => {
              render(
                <TxConfirmActions
                  accountId={fact.accountId}
                  networkId={fact.networkId}
                  securityCheckConfirmation="none"
                  securityCheckAcknowledgementKey="tx-1"
                  onBeforeSend={params.onBeforeSend}
                  onFail={params.onFail}
                  onCancel={params.onCancel}
                  onSuccess={params.onSuccess}
                  onLateBroadcastAccepted={params.onLateBroadcastAccepted}
                />,
              );
            },
            signal,
            expiredMessage: 'expired',
            onSendStarted: onBeforeSend,
            onLateBroadcastAccepted: (broadcast) => {
              onLateBroadcastAccepted(broadcast.txid);
            },
          });
          return {
            type: result.status === 'cancel' ? 'cancelled' : 'submitted',
          };
        },
        waitForFinalStatus: async () => 'unknown',
        verify: async () => false,
      },
    });
    let operation: Promise<void> | undefined;
    await act(async () => {
      operation = taskController.run();
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'history db locked',
      );
      await operation;
    });
    expect(taskController.getTask().steps[0].status).toEqual({
      type: 'unknown',
      txid: fact.txid,
      chainConfirmed: false,
    });
    expect(nextStep).not.toHaveBeenCalled();
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('reports only an accepted late broadcast after cancel without success side effects', async () => {
    let resolveSend: (value: unknown) => void = () => undefined;
    mockBatchSend.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    const fact = {
      uuid: 'tx-uuid-1',
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      txid: 'txid-1',
    };
    mockBroadcastFact.mockResolvedValue({ status: 'accepted', ...fact });
    const onLateBroadcastAccepted = jest.fn();
    const onSuccess = jest.fn();
    const onCancel = jest.fn();
    const screen = render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onSuccess={onSuccess}
        onCancel={onCancel}
        onLateBroadcastAccepted={onLateBroadcastAccepted}
      />,
    );
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = getFooterActions().onConfirm?.();
    });
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
    });
    screen.unmount();
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, fact);
      resolveSend([{ signedTx: { uuid: fact.uuid, txid: fact.txid } }]);
      await pending;
    });
    expect(mockBroadcastFact).toHaveBeenCalledWith(fact);
    expect(onLateBroadcastAccepted).toHaveBeenCalledTimes(1);
    expect(onLateBroadcastAccepted).toHaveBeenCalledWith(fact);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mockDappApprove.resolve).not.toHaveBeenCalled();
    expect(Toast.success).not.toHaveBeenCalled();
    expect(mockNavigation.pop).not.toHaveBeenCalled();
    expect(mockNavigation.popStack).not.toHaveBeenCalled();
  });

  it.each(['unknown', 'mismatch', 'error', 'signOnly'] as const)(
    'does not report an unverified or nonbroadcast result (%s)',
    async (scenario) => {
      let resolveSend: (value: unknown) => void = () => undefined;
      mockBatchSend.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveSend = resolve;
          }),
      );
      const fact = {
        uuid: 'tx-uuid-1',
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        txid: 'txid-1',
      };
      if (scenario === 'error')
        mockBroadcastFact.mockRejectedValue(new Error('unavailable'));
      else if (scenario === 'mismatch')
        mockBroadcastFact.mockResolvedValue({
          status: 'accepted',
          ...fact,
          accountId: 'other',
        });
      else mockBroadcastFact.mockResolvedValue({ status: 'unknown' });
      const onLateBroadcastAccepted = jest.fn();
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          signOnly={scenario === 'signOnly'}
          onLateBroadcastAccepted={onLateBroadcastAccepted}
        />,
      );
      let pending: Promise<void> | undefined;
      await act(async () => {
        pending = getFooterActions().onConfirm?.();
      });
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
      });
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, fact);
        resolveSend([{ signedTx: { uuid: fact.uuid, txid: fact.txid } }]);
        await pending;
      });
      expect(onLateBroadcastAccepted).not.toHaveBeenCalled();
      if (scenario === 'signOnly')
        expect(mockBroadcastFact).not.toHaveBeenCalled();
    },
  );

  it('checks each matching batch event independently when the batch later rejects', async () => {
    let rejectSend: (error: Error) => void = () => undefined;
    mockUnsignedTxs.push({
      uuid: 'tx-uuid-2',
      encodedTx: { from: '0xpayer', to: '0xrecipient', value: '0x1' },
      nonce: 2,
    });
    mockBatchSend.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSend = reject;
        }),
    );
    mockBroadcastFact.mockImplementation(async (value) => ({
      status: 'accepted',
      ...(value as object),
    }));
    const first = {
      uuid: 'tx-uuid-1',
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      txid: 'txid-1',
    };
    const second = { ...first, uuid: 'tx-uuid-2', txid: 'txid-2' };
    const observer = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onLateBroadcastAccepted={observer}
      />,
    );
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = getFooterActions().onConfirm?.();
    });
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, first);
      appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, {
        ...first,
        uuid: 'unrelated',
      });
      expect(observer).not.toHaveBeenCalled();
      getFooterActions().onCancel(jest.fn(), jest.fn());
      appEventBus.emit(EAppEventBusNames.BatchSendTxBroadcasted, second);
      rejectSend(new Error('later batch item failed'));
      await pending;
    });
    expect(observer).toHaveBeenCalledTimes(2);
    expect(observer).toHaveBeenCalledWith(first);
    expect(observer).toHaveBeenCalledWith(second);
    expect(mockBroadcastFact).toHaveBeenCalledTimes(2);
    mockUnsignedTxs.pop();
  });
});

describe('TxConfirmActions result-unknown latch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLatchedTxUuids.clear();
  });
  afterEach(() => {
    cleanup();
  });

  const renderScreen = (onFail?: jest.Mock) =>
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        onFail={onFail}
      />,
    );

  it.each([90_200, 90_205, 90_219])(
    'latches the tx after error %s instead of touching the quote',
    async (code) => {
      mockBatchSend.mockRejectedValue(
        Object.assign(new Error('execute failed'), { code }),
      );
      const onFail = jest.fn();
      renderScreen(onFail);

      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
          'execute failed',
        );
      });

      expect(
        mockActions.markGasAccountSubmitResultUnknown,
      ).toHaveBeenCalledWith('tx-uuid-1');
      expect(mockActions.resetGasAccountUiState).not.toHaveBeenCalled();
      expect(mockActions.updateGasAccountUiState).not.toHaveBeenCalled();
      expect(onFail).toHaveBeenCalledTimes(1);
      expect(mockNavigation.pop).not.toHaveBeenCalled();
      expect(mockNavigation.popStack).not.toHaveBeenCalled();
    },
  );

  it('does not latch on a refresh code that sent nothing', async () => {
    mockBatchSend.mockRejectedValue(
      Object.assign(new Error('nonce changed'), { code: 40_209 }),
    );
    renderScreen();

    await act(async () => {
      await getFooterActions().onConfirm?.();
    });

    expect(
      mockActions.markGasAccountSubmitResultUnknown,
    ).not.toHaveBeenCalled();
  });

  it('keeps confirm disabled once the tx is latched', () => {
    mockLatchedTxUuids.add('tx-uuid-1');
    renderScreen();

    expect(getFooterActions().confirmButtonProps?.disabled).toBe(true);
  });
});

describe('TxConfirmActions on the new page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // A send latched by an earlier test would block this page's.
    mockLatchedTxUuids.clear();
    mockBatchSend.mockResolvedValue([
      { signedTx: { txid: '0xsent' }, decodedTx: { actions: [] } },
    ]);
  });
  afterEach(() => {
    cleanup();
    mockGuard = mockGuardReady;
    mockIsAccepted = true;
    mockTxStatus = { isSubmitting: false };
  });

  const confirm = async (state: Partial<typeof mockGuardReady>) => {
    mockGuard = { ...mockGuardReady, ...state };
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        isNewLayout
      />,
    );
    await act(async () => {
      getFooterActions().confirmButton?.props.onConfirm();
    });
  };

  it('sends once the check has ended with nothing to accept', async () => {
    await confirm({});
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the check runs', { isChecking: true }],
    ['the check runs again', { isWaiting: true }],
    ['what was found isn’t accepted', { isCard: true, isTickNeeded: true }],
  ])('sends nothing while %s, whatever asks it to', async (_name, state) => {
    mockIsAccepted = false;
    await confirm(state);
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('sends past a finding once it is accepted', async () => {
    await confirm({ isCard: true, isTickNeeded: true });
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
  });

  it('keeps Confirm switched off beside the way out for a request that could not be read', () => {
    // No model, so no verdict ever comes: the guard's button would check forever.
    mockGuard = { ...mockGuardReady, isChecking: true };
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        isNewLayout
        decodeFailed
      />,
    );
    const footer = getFooterActions();
    expect(footer.confirmButton).toBeUndefined();
    expect(footer.confirmButtonProps).toMatchObject({
      disabled: true,
      loading: false,
    });
    expect(typeof footer.onCancel).toBe('function');
  });

  it('sends nothing for a request that could not be read, whatever asks it to', async () => {
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        isNewLayout
        decodeFailed
      />,
    );
    // The button is switched off; this is the handler behind it, called all the same.
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('stops a waiting Gas Account retry as the page starts to leave, not once it has unmounted', async () => {
    // The send waits between retries (90212): it settles only once it is stopped.
    mockBatchSend.mockImplementation(() => new Promise(() => {}));
    const listeners = mockRouteListeners;
    listeners.clear();
    mockGuard = mockGuardReady;
    render(
      <NavigationContext.Provider value={mockRouteNavigation as never}>
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          isNewLayout
        />
      </NavigationContext.Provider>,
    );
    await act(async () => {
      getFooterActions().confirmButton?.props.onConfirm();
    });
    const { gasAccountSubmitId } = mockBatchSend.mock.calls[0][0] as {
      gasAccountSubmitId: string;
    };
    expect(gasAccountSubmitId).toBeTruthy();
    expect(mockAbortGasAccountSubmit).not.toHaveBeenCalled();

    // ✕, back, Esc, the scrim or a drag: the route is about to go, the page still mounted while it animates out.
    act(() => listeners.get('beforeRemove')?.());

    expect(mockAbortGasAccountSubmit).toHaveBeenCalledTimes(1);
    expect(mockAbortGasAccountSubmit).toHaveBeenCalledWith(gasAccountSubmitId);
  });
});

describe('TxConfirmActions over the send form', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBatchSend.mockResolvedValue([
      { signedTx: { txid: '0xsent' }, decodedTx: { actions: [] } },
    ]);
  });
  afterEach(() => {
    cleanup();
    mockRootState.mockReset();
  });

  const sendFromSheet = async ({ popStack }: { popStack?: boolean } = {}) => {
    const onSuccess = jest.fn();
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        isOverSendForm
        popStack={popStack}
        onSuccess={onSuccess}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    return onSuccess;
  };

  it('closes the sheet and the form under it together once sent', async () => {
    mockRootState.mockReturnValue({
      key: 'root',
      index: 2,
      routes: [
        { name: ERootRoutes.Main },
        { name: ERootRoutes.Modal },
        { name: ERootRoutes.ConfirmSheet },
      ],
    });

    const onSuccess = await sendFromSheet();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockRootReset).toHaveBeenCalledWith({
      key: 'root',
      index: 0,
      routes: [{ name: ERootRoutes.Main }],
    });
    expect(mockNavigation.popStack).not.toHaveBeenCalled();
  });

  it('leaves the form after a step before the send, which goes on from it', async () => {
    mockRootState.mockReturnValue({
      key: 'root',
      index: 2,
      routes: [
        { name: ERootRoutes.Main },
        { name: ERootRoutes.Modal },
        { name: ERootRoutes.ConfirmSheet },
      ],
    });

    // A Starknet account's deployment is confirmed first, with popStack off.
    const onSuccess = await sendFromSheet({ popStack: false });

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(mockRootReset).not.toHaveBeenCalled();
    expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  });

  it('closes as before when the form is no longer under the sheet', async () => {
    mockRootState.mockReturnValue({
      key: 'root',
      index: 1,
      routes: [{ name: ERootRoutes.Main }, { name: ERootRoutes.ConfirmSheet }],
    });

    await sendFromSheet();

    expect(mockRootReset).not.toHaveBeenCalled();
    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  });
});

describe('TxConfirmActions sent-txs tracking', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('keeps one tracking id across retries of the same screen', async () => {
    mockBatchSend.mockRejectedValue(new Error('broadcast failed'));
    const renderScreen = () =>
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
        />,
      );
    const confirmAndFail = () =>
      act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
          'broadcast failed',
        );
      });

    const screen = renderScreen();
    await confirmAndFail();
    await confirmAndFail();
    screen.unmount();
    renderScreen();
    await confirmAndFail();

    const trackingIds = mockBatchSend.mock.calls.map(
      ([params]) =>
        (params as { sentTxsTrackingId?: string }).sentTxsTrackingId,
    );
    expect(trackingIds[0]).toEqual(expect.any(String));
    expect(trackingIds[1]).toBe(trackingIds[0]);
    expect(trackingIds[2]).toEqual(expect.any(String));
    expect(trackingIds[2]).not.toBe(trackingIds[0]);
  });
});

// OK-67168: the pre-send step (TRON energy rental) pays for the tx signed
// next. Whether the send signs a new tx or settles an earlier attempt depends
// on the kind of send, so the step is told what the send will be told.
describe('TxConfirmActions pre-send action', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('describes the send that follows to the pre-send action', async () => {
    mockBatchSend.mockRejectedValue(new Error('broadcast failed'));
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    const wcPayPreBroadcastRecord = {
      paymentId: 'pay-1',
      optionId: 'option-1',
      accountKey: 'hd-1--0',
      action: {},
      index: 0,
    } as unknown as IWcPayPreBroadcastRecord;
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        signOnly
        beforeBroadcastAction={beforeBroadcastAction}
        wcPayPreBroadcastRecord={wcPayPreBroadcastRecord}
      />,
    );

    await act(async () => {
      await getFooterActions()
        .onConfirm?.()
        .catch(() => undefined);
    });

    const sendContext = {
      unsignedTxs: mockUnsignedTxs,
      signOnly: true,
      beforeBroadcastAction,
      wcPayPreBroadcastRecord,
    };
    expect(preActions).toHaveBeenCalledWith(
      expect.objectContaining(sendContext),
    );
    expect(mockBatchSend).toHaveBeenCalledWith(
      expect.objectContaining(sendContext),
    );
  });
});

// OK-68314: the developer setting lets QA sign a tx the account cannot pay
// for. It may only lift the balance check where signing does not send.
describe('TxConfirmActions sign-only balance check override', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockLatchedTxUuids.clear();
    mockDevSettings = {
      enabled: true,
      settings: {
        alwaysSignOnlySendTx: true,
        skipInsufficientBalanceCheckWhenSignOnly: true,
      },
    };
    mockTxStatus = {
      isSubmitting: false,
      isInsufficientNativeBalance: true,
    };
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    mockDevSettings = { enabled: false, settings: {} };
    mockTxStatus = { isSubmitting: false };
  });

  const renderScreen = (
    accountId: string,
    sourceInfo?: ComponentProps<typeof TxConfirmActions>['sourceInfo'],
  ) =>
    render(
      <TxConfirmActions
        accountId={accountId}
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        sourceInfo={sourceInfo}
      />,
    );

  it('lets an underfunded account sign and tells the background why', async () => {
    mockBatchSend.mockRejectedValue(new Error('sign failed'));
    renderScreen('hd-1--0');

    expect(getFooterActions().confirmButtonProps?.disabled).toBe(false);
    await act(async () => {
      await getFooterActions()
        .onConfirm?.()
        .catch(() => undefined);
    });

    expect(mockBatchSend).toHaveBeenCalledWith(
      expect.objectContaining({ devSignOnlyRequired: true }),
    );
  });

  it('keeps the check for an external account, whose wallet sends on signing', () => {
    renderScreen('external--60--wallet-1');

    expect(getFooterActions().confirmButtonProps?.disabled).toBe(true);
  });

  it('keeps the check for a request from a site, which gets the signed tx back', () => {
    renderScreen('hd-1--0', {
      id: 'request-1',
      origin: 'https://site.example',
      hostname: 'site.example',
      scope: 'ethereum',
      data: { method: 'eth_sendTransaction' },
    } as ComponentProps<typeof TxConfirmActions>['sourceInfo']);

    expect(getFooterActions().confirmButtonProps?.disabled).toBe(true);
  });

  it('asks the background for nothing while the setting is off', async () => {
    mockDevSettings = { enabled: false, settings: {} };
    mockTxStatus = { isSubmitting: false };
    mockBatchSend.mockRejectedValue(new Error('sign failed'));
    renderScreen('hd-1--0');

    await act(async () => {
      await getFooterActions()
        .onConfirm?.()
        .catch(() => undefined);
    });

    expect(mockBatchSend).toHaveBeenCalledWith(
      expect.objectContaining({ devSignOnlyRequired: false }),
    );
  });
});

// A QR account signs through a scanner page that may still sit on top of
// the confirm page when the send returns. That page is closed first; the
// confirm page then leaves the way its caller asked.
describe('TxConfirmActions QR account success exit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockCurrentRoute.mockReturnValue({ name: 'Confirm' });
    mockAfterSendEnabled = false;
    mockGetWallet.mockReset().mockResolvedValue(undefined);
    mockGetDevice.mockReset().mockResolvedValue(undefined);
    mockBatchSend.mockResolvedValue([
      {
        signedTx: { uuid: 'tx-uuid-1', txid: 'txid-1' },
        decodedTx: { actions: [] },
      },
    ]);
  });
  afterEach(() => {
    cleanup();
    mockCurrentRoute.mockReturnValue({ name: 'Confirm' });
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  const confirmQrSend = async (popStack?: boolean) => {
    const onSuccess = jest.fn();
    render(
      <TxConfirmActions
        accountId="qr-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        popStack={popStack}
        onSuccess={onSuccess}
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  };

  it('only leaves the confirm page when it was pushed onto a flow that goes on', async () => {
    await confirmQrSend(false);

    expect(mockNavigation.popStack).not.toHaveBeenCalled();
    expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  });

  it('closes a scanner page still on top before leaving the confirm page', async () => {
    mockCurrentRoute.mockReturnValue({
      name: EScanQrCodeModalPages.ScanQrCodeStack,
    });

    await confirmQrSend(false);

    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
    expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
  });

  it('closes the stack as before when the confirm page owns it', async () => {
    await confirmQrSend();

    expect(mockNavigation.popStack).toHaveBeenCalledTimes(2);
    expect(mockNavigation.pop).not.toHaveBeenCalled();
  });
});
