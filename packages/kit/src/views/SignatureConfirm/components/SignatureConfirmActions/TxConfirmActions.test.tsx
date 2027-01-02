/** @jest-environment jsdom */
/* cspell:ignore Infini */
import type { ComponentProps, ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/core';
import { act, cleanup, render } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { getPerpsDepositConfirmGuards } from '@onekeyhq/kit/src/views/Perp/hooks/useShowDepositWithdrawModal';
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
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes/scanQrCode';
import type { IWcPayPreBroadcastRecord } from '@onekeyhq/shared/src/walletConnect/payTypes';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import TxConfirmActions from './TxConfirmActions';

type IFooterActions = {
  confirmButton?: {
    props: { onConfirm: () => void; actionButton?: { type: unknown } };
  };
  onConfirm?: () => Promise<void>;
  onConfirmText?: string;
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
const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
let mockPerpsPhase = Active;
const perpsAccount = {
  accountId: 'hd-keyless-1--evm',
  indexedAccountId: 'hd-keyless-1--0',
  accountAddress: '0x1111111111111111111111111111111111111111' as const,
  deriveType: 'default' as const,
};
let mockPerpsAccount = perpsAccount;
const mockAllowance = jest.fn<
  Promise<{ allowanceParsed: string }>,
  [unknown]
>();
const mockBroadcastFact = jest.fn<Promise<unknown>, [unknown]>();
const mockBroadcastFactByUuid = jest.fn<Promise<unknown>, [unknown]>(
  async () => ({ status: 'unknown' }),
);
// The txs of a request the background has on record as having left the device
const mockSentTxUuids = jest.fn<
  Promise<{ uuid: string; recorded: boolean; isAmbiguous?: boolean }[]>,
  [unknown]
>(async () => []);
// A TRON send that rents energy first: the one pre-send step that pays
let mockTronRentalInfo:
  | { isResourceRentalNeeded: boolean; isResourceRentalEnabled: boolean }
  | undefined;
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
let mockTxFeeInfoInit = true;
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
  localWallet: false,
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
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPerpsPhase }),
    },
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
    serviceNetwork: { getNetwork: jest.fn(async () => ({ decimals: 8 })) },
    serviceSend: {
      releaseUnsignedTxs: jest.fn(async () => undefined),
      precheckUnsignedTxs: jest.fn(async () => undefined),
      updateUnSignedTxBeforeSending: jest.fn(async () => mockUnsignedTxs),
      batchSignAndSendTransaction: (params: unknown) => mockBatchSend(params),
      getBroadcastAcceptanceFact: (params: unknown) =>
        mockBroadcastFact(params),
      getBroadcastAcceptanceFactByUuid: (params: unknown) =>
        mockBroadcastFactByUuid(params),
      getBatchBroadcastedTxUuids: (params: unknown) => mockSentTxUuids(params),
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
  useUnsignedTxsAtom: () => [mockUnsignedTxs],
  useNativeTokenInfoAtom: () => [{ isLoading: false }],
  usePayWithTokenInfoAtom: () => [{ enabled: false }],
  useFeeCustomSaveAtom: () => [undefined],
  useNativeTokenTransferAmountToUpdateAtom: () => [mockNativeAmountToUpdate],
  usePreCheckTxStatusAtom: () => [{}],
  useTxAdvancedSettingsAtom: () => [{}],
  useDecodedTxsAtom: () => [{ isBuildingDecodedTxs: false, decodedTxs: [] }],
  useSignatureConfirmActions: () => ({ current: mockActions }),
  useTronResourceRentalInfoAtom: () => [mockTronRentalInfo],
  useTxFeeInfoInitAtom: () => [mockTxFeeInfoInit],
  useDecodedTxsInitAtom: () => [true],
  useCustomRpcStatusAtom: () => [undefined],
}));
jest.mock('../../hooks/useGasAccountAnalyticsContext', () => ({
  useGasAccountAnalyticsContext: () => undefined,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsActiveAccountAtom: { atom: () => 'perps' },
  useDevSettingsPersistAtom: () => [mockDevSettings],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd' } }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: () => mockPerpsAccount },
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

describe('direct Perps deposits at final confirmation', () => {
  const regular = {
    ...perpsAccount,
    accountId: 'hd-1--evm',
    indexedAccountId: 'hd-1--0',
  };
  function openConfirm(selected = perpsAccount) {
    mockPerpsAccount = selected;
    mockPerpsPhase = Active;
    render(
      <TxConfirmActions
        accountId={selected.accountId}
        networkId="evm--42161"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
        gasAccountScenario="perps"
        {...getPerpsDepositConfirmGuards(selected)}
      />,
    );
  }
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    cleanup();
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it.each([RecoveryOnly, Retired])(
    'stops before pre-actions when the confirmation page enters %s',
    async (phase) => {
      const prepare = jest.spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      );
      openConfirm();
      mockPerpsPhase = phase;
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(prepare).not.toHaveBeenCalled();
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(Toast.error).toHaveBeenCalledTimes(1);
      expect(Toast.error).toHaveBeenCalledWith({
        title: expect.stringContaining('Keyless'),
      });
    },
  );

  it.each(['phase', 'account'])(
    'checks the %s again after pre-actions and before signing',
    async (change) => {
      openConfirm();
      jest
        .spyOn(
          backgroundApiProxy.serviceSignatureConfirm,
          'preActionsBeforeSending',
        )
        .mockImplementationOnce(async () => {
          if (change === 'phase') mockPerpsPhase = Retired;
          else mockPerpsAccount = regular;
          return undefined;
        });
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).not.toHaveBeenCalled();
      expect(Toast.error).toHaveBeenCalledTimes(change === 'phase' ? 1 : 0);
    },
  );

  it.each([
    [perpsAccount, Active],
    [regular, RecoveryOnly],
    [regular, Retired],
  ] as const)('sends once for %j in %s', async (account, phase) => {
    openConfirm(account);
    mockPerpsPhase = phase;
    mockGetWallet.mockResolvedValueOnce(undefined);
    mockGetDevice.mockResolvedValueOnce(undefined);
    mockBatchSend.mockResolvedValueOnce([
      {
        signedTx: { uuid: 'tx-uuid-1', txid: 'txid-1' },
        decodedTx: { actions: [] },
      },
    ]);
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
    expect(Toast.error).not.toHaveBeenCalled();
  });
});

describe('TxConfirmActions legacy footer', () => {
  afterEach(() => {
    cleanup();
    mockTxFeeInfoInit = true;
    mockTxStatus = { isSubmitting: false };
    jest.restoreAllMocks();
  });

  it.each([false, true])(
    'keeps the disabled Android button mounted with fees initialized: %s',
    (feesReady) => {
      jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
      mockTxFeeInfoInit = feesReady;
      mockTxStatus = { isSubmitting: false, isInsufficientNativeBalance: true };
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
        />,
      );
      expect(getFooterActions().confirmButtonProps).toMatchObject({
        loading: !feesReady,
        disabled: true,
        collapsable: false,
      });
    },
  );
});

describe('TxConfirmActions Gas Account failure exit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVaultSettings.afterSendTxActionEnabled = false;
    mockVaultSettings.localWallet = false;
    mockTronRentalInfo = undefined;
    mockSentTxUuids.mockImplementation(async () => []);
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

  it.each([
    ['signs a Max sweep that still pays the amount shown', '94000', true],
    ['refuses a Max sweep that would pay another amount', '94500', false],
  ])('%s', async (_, paidSats, isSent) => {
    mockNativeAmountToUpdate = { isMaxSend: true, amountToUpdate: '0.00094' };
    mockGetWallet.mockResolvedValue(undefined);
    mockGetDevice.mockResolvedValue(undefined);
    mockBatchSend.mockClear();
    mockBatchSend.mockResolvedValue([
      { signedTx: { txid: 'txid-1' }, decodedTx: { actions: [] } },
    ]);
    jest
      .spyOn(backgroundApiProxy.serviceSend, 'updateUnSignedTxBeforeSending')
      .mockResolvedValueOnce([
        {
          uuid: 'tx-uuid-1',
          transfersInfo: [
            { from: 'a', to: 'b', amount: '0.001', maxSendUtxoKeys: ['11:0'] },
          ],
          encodedTx: {
            outputs: [{ address: 'b', value: paidSats }],
          } as IEncodedTxBtc,
        },
      ]);
    const onSafePreSendFail = jest.fn();
    let error: string | undefined;
    try {
      render(
        <TxConfirmActions
          accountId="hd-1--0"
          networkId="bch--0"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          onSafePreSendFail={onSafePreSendFail}
        />,
      );
      await act(async () => {
        const confirm = Promise.resolve(getFooterActions().onConfirm?.());
        error = await confirm.then(
          () => undefined,
          (e: Error) => e.message,
        );
      });
    } finally {
      mockNativeAmountToUpdate = {};
    }
    expect(error).toBe(
      isSent ? undefined : ETranslations.privacy_error_review_expired__msg,
    );
    expect(mockBatchSend).toHaveBeenCalledTimes(isSent ? 1 : 0);
    expect(onSafePreSendFail).toHaveBeenCalledTimes(isSent ? 0 : 1);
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

  // Nothing was asked to run yet, whatever kind of error the guard threw
  it('reports any failure of the pre-action guard as safe', async () => {
    const error = new Error('guard failed');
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

  // A request that fails leaves something behind only when a step that pays
  // (TRON renting energy) was due
  // The deposit itself was never sent. What a step before it did (TRON renting
  // energy) leaves the funded receipt as it was
  it.each([
    'noSideEffect',
    'rented',
    'failed',
    'failed-while-paying',
    'reported-unknown',
    'reported-sideEffect',
  ] as const)(
    'frees the funded receipt of a confirmation closed during a pre-action, whatever comes of it: %s',
    async (outcome) => {
      if (outcome === 'failed-while-paying')
        mockTronRentalInfo = {
          isResourceRentalNeeded: true,
          isResourceRentalEnabled: true,
        };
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
                if (outcome === 'failed' || outcome === 'failed-while-paying')
                  reject(new Error('pre-action failed'));
                else if (outcome === 'reported-unknown')
                  resolve({ preActionsOutcome: 'unknown' });
                else if (outcome === 'reported-sideEffect')
                  resolve({ preActionsOutcome: 'sideEffect' });
                else if (outcome === 'rented')
                  resolve({ preSendTx: { txid: 'rental' } });
                else resolve(undefined);
              };
            }),
        );
      const navigate = withStakeFundingConfirmation({
        guard,
        onFundingError: jest.fn(),
        navigationToTxConfirm: async (params) => {
          render(
            <TxConfirmActions
              accountId="hd-1--0"
              networkId="evm--1"
              securityCheckConfirmation="none"
              securityCheckAcknowledgementKey="tx-1"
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
      expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish();
        await pending?.catch(() => undefined);
        await Promise.resolve();
      });
      expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
      expect(guard.onUncertain).not.toHaveBeenCalled();
      expect(guard.beforeSend).not.toHaveBeenCalled();
      expect(mockBatchSend).not.toHaveBeenCalled();
    },
  );

  it('frees the funded receipt once when its confirmation is closed while the send guard is awaiting', async () => {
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
    const navigate = withStakeFundingConfirmation({
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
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
    expect(guard.beforeSend).toHaveBeenCalledTimes(1);
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishGuard();
      await pending?.catch(() => undefined);
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it('keeps the funded claim through a cancelled signature, takes another Confirm, and frees it once the confirmation is closed', async () => {
    mockPayer = 'native';
    const error = new PasswordPromptDialogCancel();
    mockBatchSend.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const navigate = withStakeFundingConfirmation({
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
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
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      await Promise.resolve();
    });
    expect(guard.beforeSend).toHaveBeenCalledTimes(2);
    expect(mockBatchSend).toHaveBeenCalledTimes(2);
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
      await Promise.resolve();
    });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
  });

  it('keeps the funded claim through a send guard that fails, and frees it once the confirmation is closed', async () => {
    const guard = {
      beforeSend: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onUncertain: jest.fn(async () => undefined),
      onNotStarted: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
      onSent: jest.fn(),
    };
    const navigate = withStakeFundingConfirmation({
      guard,
      onFundingError: jest.fn(),
      navigationToTxConfirm: async (params) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onBeforeSend={params.onBeforeSend}
            onFail={params.onConfirmationFail ?? params.onFail}
            onSafePreSendFail={params.onSafePreSendFail}
            onCancel={params.onCancel}
          />,
        );
      },
    });
    const result = waitForEarnTransactionConfirm({
      navigationToTxConfirm: navigate,
      encodedTx: mockUnsignedTxs[0].encodedTx,
      beforeSendGuard: async () => {
        throw new OneKeyLocalError('expired guard');
      },
    });
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'expired guard',
      );
    });
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
        'expired guard',
      );
    });
    expect(guard.beforeSend).toHaveBeenCalledTimes(2);
    expect(guard.onSafeCancel).not.toHaveBeenCalled();
    await act(async () => {
      getFooterActions().onCancel(jest.fn(), jest.fn());
    });
    await expect(result).resolves.toEqual({ status: 'cancel' });
    expect(guard.onSafeCancel).toHaveBeenCalledTimes(1);
    expect(guard.onUncertain).not.toHaveBeenCalled();
    expect(mockBatchSend).not.toHaveBeenCalled();
  });

  it.each([
    ['noSideEffect', 'resolves'],
    ['sideEffect', 'resolves'],
    // The request failed with a step that pays due: it may have paid
    ['unknown', 'fails'],
    // It failed with nothing to pay for: nothing changed
    ['noSideEffect', 'fails'],
  ] as const)(
    'reports a late pre-action outcome as %s for the original attempt when the request %s',
    async (outcome, request) => {
      if (outcome === 'unknown')
        mockTronRentalInfo = {
          isResourceRentalNeeded: true,
          isResourceRentalEnabled: true,
        };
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
        if (request === 'fails') rejectPreAction();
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

  it('closes a stale Earn confirmation instead of starting its pre-actions after task abort', async () => {
    const abortController = new AbortController();
    const preActions = jest.spyOn(
      backgroundApiProxy.serviceSignatureConfirm,
      'preActionsBeforeSending',
    );
    const onFail = jest.fn();
    const result = waitForEarnTransactionConfirm({
      signal: abortController.signal,
      navigationToTxConfirm: async (options) => {
        render(
          <TxConfirmActions
            accountId="hd-1--0"
            networkId="evm--1"
            securityCheckConfirmation="none"
            securityCheckAcknowledgementKey="tx-1"
            onBeforePreActions={options.onBeforePreActions}
            onBeforeSend={options.onBeforeSend}
            onSafePreSendFail={options.onSafePreSendFail}
            onFail={onFail}
            onCancel={options.onCancel}
          />,
        );
      },
    });
    abortController.abort();
    await expect(result).resolves.toEqual({ status: 'cancel' });
    // The page closes itself: nothing fails, and nothing is asked to run
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(onFail).not.toHaveBeenCalled();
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

  // A send that failed with nothing sent leaves its confirmation open: the
  // user sends again there, or closes it, and only that ends the wait
  it.each([
    new PasswordPromptDialogCancel(),
    new UserCancel(),
    new OneKeyLocalError('RPC failed'),
  ])(
    'takes another Confirm on an Earn send that failed with nothing sent, and ends it once closed: %s',
    async (error) => {
      mockPayer = 'native';
      mockBatchSend.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
      const started = jest.fn();
      const blocked = jest.fn();
      let settled = false;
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
              onFail={params.onConfirmationFail ?? params.onFail}
              onCancel={params.onCancel}
              onSuccess={params.onSuccess}
            />,
          );
        },
        onSendStarted: started,
        onSendBlocked: blocked,
      });
      void operation.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(blocked).toHaveBeenCalledTimes(1);
      expect(settled).toBe(false);
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(started).toHaveBeenCalledTimes(2);
      expect(blocked).toHaveBeenCalledTimes(2);
      expect(mockBatchSend).toHaveBeenCalledTimes(2);
      expect(settled).toBe(false);
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
      });
      await expect(operation).resolves.toEqual({ status: 'cancel' });
    },
  );

  it.each([
    // The first tx of the batch went out before the second was turned down
    'batch-partly-sent',
    'pre-send',
    'reported-uncertain',
    'reported-effect',
    // A device error is not an external wallet's answer
    'external',
    // The payload left the device and no node gave a verdict
    'no-verdict',
    'lookup-failed',
    // A chain scanned on the device keeps no record to prove it by
    'local-wallet-chain',
  ] as const)(
    'keeps %s failures on the uncertain failure path',
    async (scenario) => {
      mockPayer = 'native';
      const isRpcFailure =
        scenario === 'no-verdict' ||
        scenario === 'lookup-failed' ||
        scenario === 'local-wallet-chain';
      const error = isRpcFailure ? new Error('RPC timeout') : new UserCancel();
      mockBatchSend.mockRejectedValueOnce(error);
      if (scenario === 'batch-partly-sent') {
        jest
          .spyOn(
            backgroundApiProxy.serviceSend,
            'updateUnSignedTxBeforeSending',
          )
          .mockResolvedValueOnce([
            ...mockUnsignedTxs,
            { ...mockUnsignedTxs[0], uuid: 'tx-2' },
          ]);
        mockSentTxUuids.mockResolvedValueOnce([
          { uuid: 'tx-uuid-1', recorded: false },
        ]);
      }
      if (scenario === 'no-verdict')
        mockSentTxUuids.mockResolvedValueOnce([
          { uuid: 'tx-uuid-1', recorded: false, isAmbiguous: true },
        ]);
      if (scenario === 'lookup-failed')
        mockSentTxUuids.mockRejectedValueOnce(new Error('bridge closed'));
      if (scenario === 'local-wallet-chain')
        mockVaultSettings.localWallet = true;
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
      if (scenario === 'external' || scenario === 'local-wallet-chain')
        expect(mockSentTxUuids).not.toHaveBeenCalled();
    },
  );

  // QA 085 and its kind: a failure with no record of a payload that left the
  // device sent nothing, whatever the error was
  it.each([
    // The background refuses to sign for a watch-only account
    'watch-only',
    // A node evaluated the tx and refused it: gas, nonce, a revert
    'refused-by-node',
    // The first signature of a batch was turned down: nothing went out
    'batch-cancelled',
    'external-batch-rejected',
    // 4001 from an account of ours is not a wallet's answer, and still sent nothing
    'rejection-code-from-own-account',
  ] as const)(
    'releases a send that failed with nothing sent: %s',
    async (scenario) => {
      mockPayer = 'native';
      let error: Error = new Error('insufficient funds for gas');
      if (scenario === 'watch-only')
        error = new Error('Watch-only accounts cannot trade');
      if (scenario === 'batch-cancelled') error = new UserCancel();
      if (
        scenario === 'external-batch-rejected' ||
        scenario === 'rejection-code-from-own-account'
      )
        error = Object.assign(new Error('User rejected.'), {
          code: 4001,
          autoToast: true,
        });
      mockBatchSend.mockRejectedValueOnce(error);
      const isBatch =
        scenario === 'batch-cancelled' ||
        scenario === 'external-batch-rejected';
      if (isBatch)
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
          accountId={
            scenario === 'external-batch-rejected'
              ? 'external--wallet--0'
              : 'hd-1--0'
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
      expect(onSafePreSendFail).toHaveBeenCalledWith(error);
      expect(onFail).not.toHaveBeenCalled();
      expect(mockSentTxUuids).toHaveBeenCalledWith({
        sentTxsTrackingId: expect.any(String),
        uuids: isBatch ? ['tx-uuid-1', 'tx-2'] : ['tx-uuid-1'],
      });
      // Only a signature the user turned down is no error to show
      if (scenario === 'external-batch-rejected')
        expect((error as { autoToast?: boolean }).autoToast).toBe(false);
      if (scenario === 'rejection-code-from-own-account')
        expect((error as { autoToast?: boolean }).autoToast).toBe(true);
      // The page can be confirmed again at once
      mockGetWallet.mockResolvedValue(undefined);
      mockGetDevice.mockResolvedValue(undefined);
      mockBatchSend.mockResolvedValueOnce([
        { signedTx: { txid: 'txid-1' }, decodedTx: { actions: [] } },
      ]);
      await act(async () => {
        await getFooterActions().onConfirm?.();
      });
      expect(mockBatchSend).toHaveBeenCalledTimes(2);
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

  // Turning a signature down is the user's own act: no error for it, whether
  // or not the flow has a handler for failures before the send
  it('shows no error for a rejection in an external wallet on a plain send', async () => {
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
    expect(error.autoToast).toBe(false);
  });

  // An error some library froze cannot be muted; the failure is still handled
  it('handles a rejection whose error object is frozen', async () => {
    mockPayer = 'native';
    const error = Object.freeze(
      Object.assign(new Error('User rejected.'), {
        code: 4001,
        autoToast: true,
      }),
    );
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
    expect(mockActions.updateSendTxStatus).toHaveBeenLastCalledWith({
      isSubmitting: false,
    });
    mockGetWallet.mockResolvedValue(undefined);
    mockGetDevice.mockResolvedValue(undefined);
    mockBatchSend.mockResolvedValueOnce([
      { signedTx: { txid: 'txid-1' }, decodedTx: { actions: [] } },
    ]);
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(mockBatchSend).toHaveBeenCalledTimes(2);
  });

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

  it('shows no error for a cancel on the device on a plain send', async () => {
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
    expect(error.autoToast).toBe(false);
  });

  // STK-02: the device signs before the send is broadcast
  it.each([new InvalidPIN(), new ConnectTimeoutError()])(
    'takes another Confirm on an Earn send the device failed before signing: %s',
    async (error) => {
      mockPayer = 'native';
      mockBatchSend.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
      const blocked = jest.fn();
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
              onFail={params.onConfirmationFail ?? params.onFail}
              onCancel={params.onCancel}
              onSuccess={params.onSuccess}
            />,
          );
        },
        onSendBlocked: blocked,
      });
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(blocked).toHaveBeenCalledTimes(1);
      // Unlike a cancel, what the device said is still shown
      expect(error.autoToast).not.toBe(false);
      await act(async () => {
        await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
      });
      expect(blocked).toHaveBeenCalledTimes(2);
      expect(mockBatchSend).toHaveBeenCalledTimes(2);
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
      });
      await expect(operation).resolves.toEqual({ status: 'cancel' });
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
      onSubmitted: submitted,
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
  });

  it.each(['preaction-fails', 'update-fails', 'guard-fails'] as const)(
    'does not repeat an Earn pre-action after its outcome may be recorded: %s',
    async (stage) => {
      const preActions = jest.spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      );
      if (stage === 'preaction-fails') {
        // A step that pays was due when the request failed: it may have paid
        mockTronRentalInfo = {
          isResourceRentalNeeded: true,
          isResourceRentalEnabled: true,
        };
        preActions.mockRejectedValueOnce(new Error('preaction failed'));
      } else preActions.mockResolvedValueOnce({ preSendTx: { txid: '' } });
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

  // Every chain but TRON has no step that pays before the send: a failed
  // request there changed nothing and must not end the page's use
  it('confirms again after a pre-send request with nothing to pay for failed', async () => {
    mockPayer = 'native';
    const error = new Error('bridge closed');
    const preActions = jest
      .spyOn(
        backgroundApiProxy.serviceSignatureConfirm,
        'preActionsBeforeSending',
      )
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
      await expect(getFooterActions().onConfirm?.()).rejects.toBe(error);
    });
    expect(onSafePreSendFail).toHaveBeenCalledWith(error);
    expect(onFail).not.toHaveBeenCalled();
    mockGetWallet.mockResolvedValue(undefined);
    mockGetDevice.mockResolvedValue(undefined);
    mockBatchSend.mockResolvedValueOnce([
      { signedTx: { txid: 'txid-1' }, decodedTx: { actions: [] } },
    ]);
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(preActions).toHaveBeenCalledTimes(2);
    expect(mockBatchSend).toHaveBeenCalledTimes(1);
  });

  // QA 085: on the page before the redesign the button could be pressed and
  // the send failed after the tap
  it.each([false, true])(
    'holds the button for a watch-only account and says why (new page: %s)',
    (isNewLayout) => {
      render(
        <TxConfirmActions
          accountId="watching--60--0xwatched"
          networkId="evm--1"
          securityCheckConfirmation="none"
          securityCheckAcknowledgementKey="tx-1"
          isNewLayout={isNewLayout}
        />,
      );
      const footer = getFooterActions();
      if (isNewLayout) {
        expect(footer.confirmButton?.props).toEqual(
          expect.objectContaining({
            label: ETranslations.tx_confirm_watch_only_cant_sign__title,
            isBlocked: true,
          }),
        );
      } else {
        expect(footer.onConfirmText).toBe(
          ETranslations.tx_confirm_watch_only_cant_sign__title,
        );
        expect(footer.confirmButtonProps?.disabled).toBe(true);
      }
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
    'rechecks the direct legacy reset before another Confirm after Gas Account error $code, and ends cancelled once closed: $retry',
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
                    onSafePreSendFail={options.onSafePreSendFail}
                    onFail={options.onConfirmationFail ?? options.onFail}
                    onCancel={options.onCancel}
                    onSuccess={options.onSuccess}
                  />,
                );
              },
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
      } else {
        // What the recheck turns down leaves the confirmation open
        await act(async () => {
          await expect(getFooterActions().onConfirm?.()).rejects.toThrow();
        });
        expect(mockBatchSend).toHaveBeenCalledTimes(1);
        expect(handle?.getTask().steps[0].status.type).toBe('awaitingUser');
      }
      // Nothing went out: closing the confirmation ends the step, with no
      // result left to wait for
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        await operation;
      });
      expect(handle?.getTask().steps[0].status.type).toBe('cancelled');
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
    'ends a Native task cancelled once its confirmation is closed after Gas Account error $code and $exit',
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
                    onSafePreSendFail={params.onSafePreSendFail}
                    onFail={params.onConfirmationFail ?? params.onFail}
                    onCancel={params.onCancel}
                    onSuccess={params.onSuccess}
                  />,
                );
              },
              signal,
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
        // What the guard turns down leaves the confirmation open
        await act(async () => {
          await expect(getFooterActions().onConfirm?.()).rejects.toThrow(
            'expired',
          );
        });
        expect(guard).toHaveBeenCalledTimes(3);
        expect(mockBatchSend).toHaveBeenCalledTimes(2);
        expect(taskController.getTask().steps[0].status.type).toBe(
          'awaitingUser',
        );
      }
      await act(async () => {
        getFooterActions().onCancel(jest.fn(), jest.fn());
        await operation;
      });
      expect(taskController.getTask().steps[0].status.type).toBe('cancelled');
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

  // The background can say that a Perps deposit was sent, under the same id.
  it.each([
    ['a Perps deposit', 'txid-1', { perpsDepositInfo: {} }],
    ['any other transaction', undefined, {}],
  ])('shows the message about %s with the id %p', async (_name, id, extra) => {
    jest
      .spyOn(backgroundApiProxy.serviceSend, 'updateUnSignedTxBeforeSending')
      .mockResolvedValueOnce(
        mockUnsignedTxs.map((tx) => ({ ...tx, ...extra })) as IUnsignedTxPro[],
      );
    mockBatchSend.mockResolvedValue([
      { signedTx: { txid: 'txid-1' }, decodedTx: { actions: [] } },
    ]);
    render(
      <TxConfirmActions
        accountId="hd-1--0"
        networkId="evm--1"
        securityCheckConfirmation="none"
        securityCheckAcknowledgementKey="tx-1"
      />,
    );
    await act(async () => {
      await getFooterActions().onConfirm?.();
    });
    expect(
      jest.mocked(Toast.success).mock.calls.map(([toast]) => toast.toastId),
    ).toEqual([id]);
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
