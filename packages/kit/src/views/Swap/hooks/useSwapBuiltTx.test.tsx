/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { OrderKind, normalizeOrder } from '@cowprotocol/contracts';
import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { globalJotaiStorageReadyHandler } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import type { IBuildUnsignedTxParams } from '@onekeyhq/kit-bg/src/vaults/types';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { XMR_NOT_SYNCED_ERROR_CODE } from '@onekeyhq/shared/src/config/xmr';
import {
  OneKeyInternalError,
  OneKeyLocalError,
  PasswordPromptDialogCancel,
} from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { createSwapReviewSigningFailure } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getSwapErrorMessage } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapApproveTransaction,
  ISwapPreSwapData,
  ISwapStep,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapNetworkFeeLevel,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapRateDifferenceUnit,
  ESwapStepStatus,
  ESwapStepType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import {
  AccountSelectorJotaiProvider,
  activeAccountsAtom,
  defaultActiveAccountInfo,
} from '../../../states/jotai/contexts/accountSelector';
import {
  ProviderJotaiContextSwap,
  buildSwapInputAmountDraft,
  swapFromTokenAmountAtom,
  swapInputAmountDraftsAtom,
  swapQuoteActionLockAtom,
  swapQuoteListAtom,
  swapRecentTokenPairSelectionAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapStepNetFeeLevelAtom,
  swapStepsAtom,
  swapToAnotherAccountAddressAtom,
  swapToTokenAmountAtom,
  swapTwapIntervalSecondsAtom,
  swapTwapNumberOfPartsAtom,
  swapTwapPriceProtectionPercentAtom,
  swapTwapProtectionDraftAtom,
  swapTwapProtectionRateAtom,
  swapTypeSwitchAtom,
  useSwapToAnotherAccountSwitch,
} from '../../../states/jotai/contexts/swap';
import { getTwapPairKey } from '../twap/utils/twapDisplayUtils';
import { buildSwapReviewState } from '../utils/buildSwapReviewState';
import { createSwapReviewAnalytics } from '../utils/swapReviewAnalytics';

import { useSwapBuildTx } from './useSwapBuiltTx';

const mockFetchBuildTx = jest.fn<
  Promise<IFetchBuildTxResponse | undefined>,
  unknown[]
>();
const mockPrepareSwapBuildTxContext = jest.fn(
  async ({
    accountId,
    protocol,
  }: {
    accountId: string;
    protocol: EProtocolOfExchange;
  }) => ({
    accountId,
    protocol,
    referralBuildTxParams: {},
    walletTypeHeader: { 'X-OneKey-Wallet-Type': 'hd' },
  }),
);
const mockPrepareUnsignedTx = jest.fn<
  Promise<unknown>,
  [IBuildUnsignedTxParams]
>();
const mockEstimateFee = jest.fn<Promise<unknown>, unknown[]>();
const mockBatchEstimateFee = jest.fn<Promise<unknown>, unknown[]>();
const mockFetchAccountDetails = jest.fn(async () => ({ nonce: 3 }));
const mockFetchSwapTokenDetails = jest.fn(async () => [
  { balanceParsed: '100' },
]);
const mockGetVaultSettings = jest.fn<
  Promise<{ supportBatchEstimateFee?: Record<string, boolean> }>,
  []
>(async () => ({}));
// Dev mode is off unless a case turns it on, so the Gas Account approve + swap
// sequence request (OK-68612) stays out of every other case.
const mockDevSettings: {
  enabled: boolean;
  settings: { disableSwapGasAccountApproveSequence?: boolean };
} = { enabled: false, settings: {} };
type INavigateTxConfirm = ReturnType<
  typeof import('../../../hooks/useSignatureConfirm').useSignatureConfirm
>['navigationToTxConfirm'];
const mockNavigateTxConfirm = jest.fn<
  ReturnType<INavigateTxConfirm>,
  Parameters<INavigateTxConfirm>
>();
const mockNavigateMessageConfirm = jest.fn();
const mockLogCreateOrder = jest.spyOn(
  defaultLogger.swap.createSwapOrder,
  'swapCreateOrder',
);
const mockLogEstimateFee = jest.spyOn(
  defaultLogger.swap.swapEstimateFee,
  'swapEstimateFee',
);
const mockLogSendTx = jest.spyOn(defaultLogger.swap.swapSendTx, 'swapSendTx');
const mockUpdateUnsignedTx = jest.fn(
  async ({
    unsignedTx,
  }: {
    unsignedTx: IUnsignedTxPro;
    nonceInfo?: { nonce: number };
  }) => unsignedTx,
);
const mockPrecheckUnsignedTxs = jest.fn<Promise<void>, unknown[]>(
  async () => undefined,
);
const mockPreCheckFee = jest.fn(async () => false);
const mockXmrPending = jest.fn(async () => false);
const mockSignAndSendTransaction = jest.fn<
  Promise<ISignedTxPro>,
  [{ unsignedTx: IUnsignedTxPro }]
>();
const mockResolveAcceptance = jest.fn<Promise<unknown>, unknown[]>();
const mockGetNextNonce = jest.fn(async () => 11);
const mockSignMessage = jest.fn<Promise<string>, unknown[]>();
const mockSaveSendHistory = jest.fn(async () => undefined);
const mockGenerateSwapHistory = jest.fn(async () => undefined);
const mockSelectSwapRecipient = jest.fn<Promise<void>, [string]>(
  async () => undefined,
);
const mockClearSwapRecipientSelection = jest.fn<Promise<void>, [string]>(
  async () => undefined,
);
type IApprovalNotificationState = {
  swapApprovingTransaction?: ISwapApproveTransaction;
};
let mockNotificationState: IApprovalNotificationState = {};
const mockSetNotification = jest.fn(
  (
    updater: (prev: IApprovalNotificationState) => IApprovalNotificationState,
  ) => {
    mockNotificationState = updater(mockNotificationState);
  },
);

const fromToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  isNative: true,
  symbol: 'ETH',
  decimals: 18,
  price: '1000',
  currency: 'usd',
};
const toToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0x0000000000000000000000000000000000000001',
  symbol: 'USDT',
  decimals: 18,
  price: '1',
  currency: 'usd',
};
const quote: IFetchQuoteResult = {
  quoteId: 'review-repro-quote',
  protocol: EProtocolOfExchange.SWAP,
  kind: ESwapQuoteKind.SELL,
  info: { provider: 'HiFiSwap', providerName: 'HiFi' },
  fromAmount: '0.1',
  toAmount: '120',
  instantRate: '1200',
  fromTokenInfo: fromToken,
  toTokenInfo: toToken,
  fee: { percentageFee: 0.3 },
  quoteResultCtx: {},
};
let mockSelectedQuote = quote;
let mockGasAccountEnabled = false;
let mockFromAccountId: string | undefined = 'hd-repro--0';
let mockToAccountId: string | undefined = 'hd-repro--0';
let mockRecipientSettings = {
  swapToAnotherAccountSwitchOn: false,
  swapEnableRecipientAddress: true,
};
const watchOnlyAccountId =
  'watching--60--0x0000000000000000000000000000000000000002';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<typeof import('@onekeyhq/components')>(
    '@onekeyhq/components',
  ),
  useIsOverlayPage: () => true,
  rootNavigationRef: { current: null },
  Toast: { error: jest.fn(), message: jest.fn() },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsPersistAtom: () => [
    {
      currencyInfo: { id: 'usd', symbol: '$' },
      isFirstTimeSwap: false,
      useGasAccountByDefault: mockGasAccountEnabled,
    },
    jest.fn(),
  ],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsAtom: () => [
    mockRecipientSettings,
    (
      update: (
        prev: typeof mockRecipientSettings,
      ) => typeof mockRecipientSettings,
    ) => {
      mockRecipientSettings = update(mockRecipientSettings);
    },
  ],
  useInAppNotificationAtom: () => [mockNotificationState, mockSetNotification],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings'),
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));
jest.mock('../../../hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToTxConfirm: mockNavigateTxConfirm,
    navigationToMessageConfirm: mockNavigateMessageConfirm,
  }),
}));
jest.mock('./useSwapPro', () => ({
  useSwapBuildTxInfo: () => ({
    currentQuoteRes: mockSelectedQuote,
    fromSelectToken: mockSelectedQuote.fromTokenInfo,
    toSelectToken: mockSelectedQuote.toTokenInfo,
  }),
  useSwapProAccount: () => ({}),
}));
jest.mock('./useSwapState', () => ({
  useSwapSlippagePercentageModeInfo: () => ({
    slippageItem: { key: 'auto', value: 1 },
  }),
  useSwapActionState: () => ({ approveUnLimit: false }),
}));
jest.mock('./useSwapTxHistory', () => ({
  useSwapTxHistoryActions: () => ({
    generateSwapHistoryItem: mockGenerateSwapHistory,
    getXmrPendingHistoryItem: () => ({ id: 'xmr-history' }),
  }),
}));
jest.mock('./useSwapAccount', () => ({
  useSwapAddressInfo: (direction: string) => ({
    address: '0x0000000000000000000000000000000000000002',
    networkId:
      direction === 'from'
        ? mockSelectedQuote.fromTokenInfo.networkId
        : mockSelectedQuote.toTokenInfo.networkId,
    accountInfo: {
      account: {
        id: direction === 'from' ? mockFromAccountId : mockToAccountId,
      },
      indexedAccount: { id: 'hd-repro-index-0' },
      wallet: { type: 'hd' },
    },
  }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: { getNativeTokenAddress: async () => '' },
    serviceValidator: { validateAddress: async () => 'valid' },
    servicePrivacyChain: {
      getLocalWalletAccountState: async () => ({ enabled: true }),
      getLocalWalletSendReadiness: async () => ({ canSend: true }),
      getLocalWalletAccountBalance: async () => ({ spendable: '200000000000' }),
      getLocalWalletHasPendingSend: () => mockXmrPending(),
    },
    serviceSwap: {
      selectSwapRecipient: (id: string) => mockSelectSwapRecipient(id),
      clearSwapRecipientSelection: (id: string) =>
        mockClearSwapRecipientSelection(id),
      fetchSwapTokenDetails: () => mockFetchSwapTokenDetails(),
      prepareSwapBuildTxContext: (params: {
        accountId: string;
        protocol: EProtocolOfExchange;
      }) => mockPrepareSwapBuildTxContext(params),
      fetchBuildTx: (...args: unknown[]) => mockFetchBuildTx(...args),
      swapRecentTokenPairsUpdate: async () => undefined,
    },
    serviceTransaction: { verifyTransaction: async () => undefined },
    serviceHistory: { saveSendConfirmHistoryTxs: () => mockSaveSendHistory() },
    serviceNotification: { blockNotificationForTxId: async () => undefined },
    serviceSend: {
      resolveBroadcastAcceptanceFactByUuid: (...args: unknown[]) =>
        mockResolveAcceptance(...args),
      getNextNonce: () => mockGetNextNonce(),
      updateUnsignedTx: (params: Parameters<typeof mockUpdateUnsignedTx>[0]) =>
        mockUpdateUnsignedTx(params),
      precheckUnsignedTxs: (...args: unknown[]) =>
        mockPrecheckUnsignedTxs(...args),
      preCheckIsFeeInfoOverflow: () => mockPreCheckFee(),
      signAndSendTransaction: (
        params: Parameters<typeof mockSignAndSendTransaction>[0],
      ) => mockSignAndSendTransaction(params),
      signMessage: (...args: unknown[]) => mockSignMessage(...args),
      buildDecodedTx: async () => ({}),
      prepareSendConfirmUnsignedTx: (
        params: Parameters<typeof mockPrepareUnsignedTx>[0],
      ) => mockPrepareUnsignedTx(params),
    },
    serviceAccountProfile: {
      fetchAccountDetails: () => mockFetchAccountDetails(),
    },
    serviceNetwork: { getVaultSettings: () => mockGetVaultSettings() },
    serviceCustomRpc: { getCustomRpcForNetwork: async () => undefined },
    serviceGas: {
      buildEstimateFeeParams: async ({
        encodedTx,
      }: {
        encodedTx: unknown;
      }) => ({ encodedTx }),
      estimateFee: (...args: unknown[]) => mockEstimateFee(...args),
      batchEstimateFee: (...args: unknown[]) => mockBatchEstimateFee(...args),
    },
  },
}));

function buildResponse(amount: string): IFetchBuildTxResponse {
  return {
    result: {
      ...quote,
      toAmount: amount,
      // Preserve the stale quote rate to exercise the final-amount calculation.
      instantRate: quote.instantRate,
    },
    supportRebuildTx: true,
    orderId: `review-repro-${amount}`,
    changellyOrder: {
      payinAddress: '0x0000000000000000000000000000000000000003',
      amountExpectedFrom: '0.1',
    },
  } as IFetchBuildTxResponse;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function renderExecutionReview({
  reviewQuote = quote,
  preSwapData = {},
  steps = [{ type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY }],
  buildTxSource,
  quoteSource,
}: {
  reviewQuote?: IFetchQuoteResult;
  steps?: ISwapStep[];
  preSwapData?: ISwapPreSwapData;
  buildTxSource?: ESwapQuoteSource;
  quoteSource?: ESwapQuoteSource;
} = {}) {
  const store = createStore();
  store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  store.set(swapQuoteActionLockAtom(), (previous) => ({
    ...previous,
    source: quoteSource,
  }));
  store.set(swapStepsAtom(), {
    steps,
    quoteResult: reviewQuote,
    preSwapData: { fromToken, toToken, ...preSwapData },
  });
  const onSwapBroadcast = jest.fn<void, [isReviewCurrent?: () => boolean]>();
  const Wrapper = ({ children }: { children?: ReactNode }) => (
    <AccountSelectorJotaiProvider store={store}>
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    </AccountSelectorJotaiProvider>
  );
  const isFocusedRef = { current: true };
  const hook = renderHook(
    () =>
      useSwapBuildTx({
        onSwapBroadcast,
        buildTxSource,
        isFocused: isFocusedRef.current,
      }),
    {
      wrapper: Wrapper,
    },
  );
  hook.result.current.beginSwapReview();
  return { ...hook, store, onSwapBroadcast, isFocusedRef };
}

describe('useSwapBuildTx confirmed execution ownership', () => {
  beforeEach(() => {
    mockNotificationState = {};
    mockSetNotification.mockClear();
    platformEnv.isNative = false;
    mockFromAccountId = 'hd-repro--0';
    mockToAccountId = 'hd-repro--0';
    globalJotaiStorageReadyHandler.resolveReady(true);
    mockFetchBuildTx.mockReset().mockResolvedValue(buildResponse('120'));
    mockFetchSwapTokenDetails
      .mockReset()
      .mockResolvedValue([{ balanceParsed: '100' }]);
    mockPrepareUnsignedTx.mockReset().mockImplementation(async (params) => ({
      ...params,
      encodedTx: { to: params.approveInfo ? '0x4' : '0x5', value: '0' },
    }));
    mockGetVaultSettings.mockReset().mockResolvedValue({});
    mockEstimateFee.mockReset().mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      gas: [{ gasPrice: '1', gasLimit: '21000' }],
    });
    mockUpdateUnsignedTx
      .mockReset()
      .mockImplementation(async ({ unsignedTx }) => unsignedTx);
    mockPrecheckUnsignedTxs.mockReset().mockResolvedValue(undefined);
    mockSignAndSendTransaction
      .mockReset()
      .mockResolvedValue({ txid: 'submitted-tx', rawTx: '', encodedTx: {} });
    mockSignMessage.mockReset().mockResolvedValue('signature');
    mockSaveSendHistory.mockClear();
    mockGenerateSwapHistory.mockClear();
    mockNavigateTxConfirm.mockReset();
  });

  it.each([true, false])(
    'handles a hardware timeout according to the send stage (before broadcast: %s)',
    async (beforeBroadcast) => {
      mockFromAccountId = 'hw-repro--0';
      const { result, store } = renderExecutionReview();
      const error = Object.assign(new OneKeyLocalError('Device timed out'), {
        code: 809,
        $isHardwareError: true,
      });
      mockSignAndSendTransaction.mockRejectedValueOnce(
        beforeBroadcast ? createSwapReviewSigningFailure(error) : error,
      );
      await act(async () => {
        await result.current.preSwapStepsStart();
      });
      const step = store.get(swapStepsAtom()).steps[0];
      expect(step.status).toBe(ESwapStepStatus.FAILED);
      expect(Boolean(step.submitResultUnknown)).toBe(!beforeBroadcast);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(mockGenerateSwapHistory).not.toHaveBeenCalled();
      if (beforeBroadcast) {
        expect(step.errorMessage).toBe(error.message);
        expect(step.canRetry).toBe(true);
      }
    },
  );

  describe('TWAP review input', () => {
    const recipient = {
      address: '0x1111111111111111111111111111111111111111',
      networkId: fromToken.networkId,
      accountInfo: undefined,
    };

    function reviewTwap() {
      mockSelectedQuote = {
        ...quote,
        protocol: EProtocolOfExchange.TWAP,
        toTokenInfo: { ...toToken, networkId: fromToken.networkId },
      };
      mockRecipientSettings.swapToAnotherAccountSwitchOn = true;
      const { result, store, rerender, unmount, isFocusedRef } =
        renderExecutionReview({ reviewQuote: mockSelectedQuote });
      act(() => {
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);
        store.set(swapFromTokenAmountAtom(), { value: '1', isInput: true });
        store.set(swapToTokenAmountAtom(), { value: '2', isInput: false });
        store.set(swapToAnotherAccountAddressAtom(), recipient);
      });
      const { consumeInput: consume } = result.current.captureTwapReviewInput(
        recipient.address,
      );
      return { store, consume, rerender, unmount, isFocusedRef, result };
    }

    afterEach(() => {
      mockSelectedQuote = quote;
      mockRecipientSettings.swapToAnotherAccountSwitchOn = false;
    });

    it('clears the submitted recipient and amounts without hiding the entry', () => {
      const { store, consume } = reviewTwap();
      expect(store.get(swapToAnotherAccountAddressAtom())).toBe(recipient);
      act(() => {
        expect(consume()).toBe(true);
      });
      expect(mockRecipientSettings).toEqual({
        swapToAnotherAccountSwitchOn: false,
        swapEnableRecipientAddress: true,
      });
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
      // Another entry turning the switch back on must not revive the address.
      expect(store.get(swapToAnotherAccountAddressAtom())).toEqual({
        address: undefined,
        networkId: undefined,
        accountInfo: undefined,
      });
    });

    it('resets the shared switch only when the cleared form regains focus', () => {
      const { store, consume, isFocusedRef, rerender } = reviewTwap();
      isFocusedRef.current = false;
      rerender();
      act(() => void consume());
      expect(
        store.get(swapToAnotherAccountAddressAtom()).address,
      ).toBeUndefined();
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
      isFocusedRef.current = true;
      rerender();
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(false);
    });

    it('keeps a new recipient selected before the form regains focus', () => {
      const { store, consume, isFocusedRef, rerender } = reviewTwap();
      isFocusedRef.current = false;
      rerender();
      act(() => void consume());
      act(() => store.set(swapToAnotherAccountAddressAtom(), { ...recipient }));
      isFocusedRef.current = true;
      rerender();
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
      expect(store.get(swapToAnotherAccountAddressAtom())).toEqual(recipient);
    });

    it('clears the submitted draft when another Swap opens on the default account', () => {
      mockToAccountId = 'hd-repro--1';
      const { store, consume, isFocusedRef, rerender } = reviewTwap();
      isFocusedRef.current = false;
      // Opening the wallet Swap modal resets the shared switch and resolves
      // the TO account back to the sender without editing this TWAP draft.
      mockRecipientSettings.swapToAnotherAccountSwitchOn = false;
      mockToAccountId = mockFromAccountId;
      rerender();
      act(() => void consume());
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(store.get(swapToTokenAmountAtom()).value).toBe('');
      mockRecipientSettings.swapToAnotherAccountSwitchOn = true;
      rerender();
      expect(
        store.get(swapToAnotherAccountAddressAtom()).address,
      ).toBeUndefined();
    });

    it('clears only the submitted TWAP draft after resolving the account on return from Stock', () => {
      const { store, consume, rerender } = reviewTwap();
      const draft = buildSwapInputAmountDraft({
        fromTokenAmount: store.get(swapFromTokenAmountAtom()),
        toTokenAmount: store.get(swapToTokenAmountAtom()),
      });
      if (!draft) throw new OneKeyLocalError('Expected a TWAP draft');
      const stockInput = { value: '7', isInput: true };
      act(() => {
        store.set(swapInputAmountDraftsAtom(), {
          [ESwapTabSwitchType.TWAP]: draft,
        });
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
        store.set(swapFromTokenAmountAtom(), stockInput);
      });
      act(() => {
        expect(consume()).toBe(false);
      });
      expect(store.get(swapFromTokenAmountAtom())).toBe(stockInput);
      expect(store.get(swapToAnotherAccountAddressAtom())).toBe(recipient);
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
      const payerId = mockFromAccountId;
      mockFromAccountId = undefined;
      act(() => {
        store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.TWAP);
        store.set(swapFromTokenAmountAtom(), draft.fromTokenAmount);
        store.set(swapToTokenAmountAtom(), draft.toTokenAmount);
        store.set(swapInputAmountDraftsAtom(), {});
      });
      expect(store.get(swapFromTokenAmountAtom())).toBe(draft.fromTokenAmount);
      mockFromAccountId = payerId;
      rerender();
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(
        store.get(swapToAnotherAccountAddressAtom()).address,
      ).toBeUndefined();
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(false);
    });

    describe('extension recipient ownership', () => {
      const previous = platformEnv.isExtensionUi;
      const previousProxy = appGlobals.$backgroundApiProxy;
      const mockedAccount =
        jest.requireMock<typeof import('./useSwapAccount')>('./useSwapAccount');
      let restoreAddressInfo: (() => void) | undefined;
      beforeEach(() => {
        platformEnv.isExtensionUi = true;
        appGlobals.$backgroundApiProxy = backgroundApiProxy;
        mockSelectSwapRecipient.mockClear();
        mockClearSwapRecipientSelection.mockClear();
      });
      afterEach(() => {
        restoreAddressInfo?.();
        restoreAddressInfo = undefined;
        platformEnv.isExtensionUi = previous;
        appGlobals.$backgroundApiProxy = previousProxy;
      });

      function renderRecipientSwitch(store: ReturnType<typeof createStore>) {
        const { result } = renderHook(useSwapToAnotherAccountSwitch, {
          wrapper: ({ children }) => (
            <ProviderJotaiContextSwap store={store}>
              {children}
            </ProviderJotaiContextSwap>
          ),
        });
        return result;
      }

      function selectRecipient(store: ReturnType<typeof createStore>) {
        const result = renderRecipientSwitch(store);
        act(() => {
          result.current[1](true);
          store.set(swapToAnotherAccountAddressAtom(), (prev) => ({
            ...prev,
            ...recipient,
          }));
        });
        return {
          id: store.get(swapToAnotherAccountAddressAtom()).selectionId,
          resetAutomatically: () => result.current[1](false),
          enabled: () => result.current[0],
        };
      }

      it.each([true, false])(
        'resets to the sender after another window selects the same address (local ID: %s)',
        (hasId) => {
          const { useSwapAddressInfo } =
            jest.requireActual<typeof import('./useSwapAccount')>(
              './useSwapAccount',
            );
          const { store } = reviewTwap();
          const senderAddress = '0x0000000000000000000000000000000000000002';
          store.set(swapSelectToTokenAtom(), mockSelectedQuote.toTokenInfo);
          store.set(activeAccountsAtom(), {
            0: {
              ...defaultActiveAccountInfo(),
              ready: true,
              network: presetNetworksMap.eth,
              account: {
                id: 'sender',
                addressDetail: { address: senderAddress },
              } as INetworkAccount,
            },
          });
          const localId = hasId ? selectRecipient(store).id : undefined;
          const otherWindow = selectRecipient(createStore());
          const { result } = renderHook(
            () => ({
              recipient: useSwapAddressInfo(ESwapDirectionType.TO),
              reset: useSwapToAnotherAccountSwitch()[2],
            }),
            {
              wrapper: ({ children }) => (
                <AccountSelectorJotaiProvider store={store}>
                  <ProviderJotaiContextSwap store={store}>
                    {children}
                  </ProviderJotaiContextSwap>
                </AccountSelectorJotaiProvider>
              ),
            },
          );
          expect(result.current.recipient.address).toBe(recipient.address);
          act(result.current.reset);
          expect(mockClearSwapRecipientSelection.mock.calls).toEqual(
            hasId ? [[localId]] : [],
          );
          expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
          expect(otherWindow.enabled()).toBe(true);
          expect(result.current.recipient.address).toBe(senderAddress);
          expect(result.current.recipient.usesCustomRecipient).toBe(false);
          const replacement = selectRecipient(store);
          expect(replacement.id).toBeTruthy();
          expect(replacement.id).not.toBe(localId);
          expect(replacement.id).not.toBe(otherWindow.id);
          expect(result.current.recipient.address).toBe(recipient.address);
        },
      );

      it.each(['unchanged', 'toggled', 'off', 'reselected', 'edited'])(
        'consumes only the submitted local recipient of a regular swap (%s)',
        async (change) => {
          const actual =
            jest.requireActual<typeof import('./useSwapAccount')>(
              './useSwapAccount',
            );
          const addressInfo = jest
            .spyOn(mockedAccount, 'useSwapAddressInfo')
            .mockImplementation(actual.useSwapAddressInfo);
          restoreAddressInfo = () => addressInfo.mockRestore();
          mockRecipientSettings.swapToAnotherAccountSwitchOn = true;
          const { result, store, rerender } = renderExecutionReview({
            reviewQuote: {
              ...quote,
              toTokenInfo: { ...toToken, networkId: fromToken.networkId },
            },
          });
          act(() => {
            store.set(swapFromTokenAmountAtom(), {
              value: '0.1',
              isInput: true,
            });
            store.set(swapSelectFromTokenAtom(), fromToken);
            store.set(swapSelectToTokenAtom(), {
              ...toToken,
              networkId: fromToken.networkId,
            });
            store.set(activeAccountsAtom(), {
              0: {
                ...defaultActiveAccountInfo(),
                ready: true,
                network: presetNetworksMap.eth,
                account: {
                  id: 'hd-repro--0',
                  addressDetail: {
                    address: '0x0000000000000000000000000000000000000002',
                  },
                } as INetworkAccount,
              },
            });
          });
          const local = selectRecipient(store);
          const started = deferred<void>();
          const sent = deferred<ISignedTxPro>();
          mockSignAndSendTransaction.mockImplementationOnce(() => {
            started.resolve();
            return sent.promise;
          });
          let execution: Promise<void> | undefined;
          await act(async () => {
            execution = result.current.preSwapStepsStart();
            await started.promise;
          });
          const other = selectRecipient(createStore());
          if (change === 'toggled' || change === 'off') {
            mockRecipientSettings.swapToAnotherAccountSwitchOn = false;
            rerender();
            if (change === 'toggled') {
              mockRecipientSettings.swapToAnotherAccountSwitchOn = true;
              rerender();
            }
          }
          if (change === 'edited') {
            act(() =>
              store.set(swapFromTokenAmountAtom(), {
                value: '0.2',
                isInput: true,
              }),
            );
          }
          const replacement =
            change === 'reselected' ? selectRecipient(store) : undefined;
          await act(async () => {
            sent.resolve({ txid: 'swap-tx', rawTx: '', encodedTx: {} });
            await execution;
          });
          expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
          mockRecipientSettings.swapToAnotherAccountSwitchOn = true;
          rerender();
          const keep = change === 'reselected' || change === 'edited';
          expect(other.enabled()).toBe(true);
          expect(store.get(swapToAnotherAccountAddressAtom())).toMatchObject({
            address: keep ? recipient.address : undefined,
            selectionId: keep ? (replacement ?? local).id : null,
          });
          expect(mockClearSwapRecipientSelection.mock.calls).toEqual(
            keep ? [] : [[local.id]],
          );
        },
      );

      it('resets the owning window before the background acknowledges the clear', async () => {
        const { store } = reviewTwap();
        const pending = deferred<void>();
        mockClearSwapRecipientSelection.mockReturnValueOnce(pending.promise);
        const owner = selectRecipient(store);
        const result = renderRecipientSwitch(store);
        act(result.current[2]);
        expect(mockClearSwapRecipientSelection).toHaveBeenCalledWith(owner.id);
        expect(result.current[0]).toBe(false);
        const replacement = selectRecipient(store);
        await act(async () => {
          pending.resolve();
          await pending.promise;
        });
        expect(result.current[0]).toBe(true);
        expect(store.get(swapToAnotherAccountAddressAtom()).selectionId).toBe(
          replacement.id,
        );
      });

      it('keeps Funding controls local across Reset and re-selection', () => {
        const store = createStore();
        store.set(swapToAnotherAccountAddressAtom(), {
          ...recipient,
          enabled: true,
          showCustomRecipient: true,
        });
        const result = renderRecipientSwitch(store);
        act(result.current[2]);
        expect(store.get(swapToAnotherAccountAddressAtom())).toEqual({
          enabled: false,
          showCustomRecipient: true,
          address: undefined,
          accountInfo: undefined,
          networkId: undefined,
        });
        selectRecipient(store);
        expect(result.current[0]).toBe(true);
        expect(mockSelectSwapRecipient).not.toHaveBeenCalled();
        expect(mockClearSwapRecipientSelection).not.toHaveBeenCalled();
        expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(false);
      });

      it('keeps ordinary single-runtime Reset on the shared settings path', () => {
        platformEnv.isExtensionUi = false;
        const { store } = reviewTwap();
        const result = renderRecipientSwitch(store);
        act(result.current[2]);
        expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(false);
        expect(
          store.get(swapToAnotherAccountAddressAtom()).address,
        ).toBeUndefined();
        expect(mockClearSwapRecipientSelection).not.toHaveBeenCalled();
      });

      it('clears only the submitted selection when another window picks the same address', () => {
        const { result, store } = reviewTwap();
        const { id: submitted, resetAutomatically } = selectRecipient(store);
        const { consumeInput } = result.current.captureTwapReviewInput(
          recipient.address,
        );
        const { id: replacement } = selectRecipient(createStore());
        expect(submitted).toBeTruthy();
        expect(replacement).toBeTruthy();
        expect(replacement).not.toBe(submitted);
        expect(mockSelectSwapRecipient.mock.calls).toEqual([
          [submitted],
          [replacement],
        ]);
        act(() => void consumeInput());
        expect(mockClearSwapRecipientSelection.mock.calls).toEqual([
          [submitted],
        ]);
        // Refocusing with a different target account can reset the switch
        // again after TWAP has consumed the local address.
        act(resetAutomatically);
        expect(mockClearSwapRecipientSelection).toHaveBeenLastCalledWith(
          submitted,
        );
        expect(mockClearSwapRecipientSelection).toHaveBeenCalledTimes(2);
        expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
        expect(
          store.get(swapToAnotherAccountAddressAtom()).address,
        ).toBeUndefined();
      });

      it('clears only the local draft without a selection ID', () => {
        const { store, consume } = reviewTwap();
        act(() => void consume());
        expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
        expect(mockClearSwapRecipientSelection).not.toHaveBeenCalled();
        expect(
          store.get(swapToAnotherAccountAddressAtom()).address,
        ).toBeUndefined();
      });
    });

    function reviewWithFixedRate() {
      const { result, store } = reviewTwap();
      const target = {
        pairKey: getTwapPairKey(fromToken, mockSelectedQuote.toTokenInfo),
        rate: '1500',
        toIsBase: false,
      };
      act(() => store.set(swapTwapProtectionRateAtom(), target));
      const { consumeInput } = result.current.captureTwapReviewInput(
        recipient.address,
      );
      return { store, target, consumeInput };
    }

    it('preserves a different fixed rate with the same rounded percentage', () => {
      const { store, target, consumeInput } = reviewWithFixedRate();
      act(() => {
        store.set(swapTwapProtectionRateAtom(), { ...target, rate: '1500.01' });
      });
      act(() => void consumeInput());
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('1');
      expect(store.get(swapToAnotherAccountAddressAtom())).toBe(recipient);
    });

    it('clears a submitted fixed rate order even if a refreshed quote changes its percentage', () => {
      const { store, consumeInput } = reviewWithFixedRate();
      act(() => store.set(swapTwapPriceProtectionPercentAtom(), (v) => v + 1));
      act(() => void consumeInput());
      expect(store.get(swapFromTokenAmountAtom()).value).toBe('');
      expect(
        store.get(swapToAnotherAccountAddressAtom()).address,
      ).toBeUndefined();
    });

    type IReview = ReturnType<typeof reviewTwap>;
    it.each<[string, (review: IReview) => void]>([
      [
        'reselecting the same recipient',
        ({ store }) => {
          store.set(swapToAnotherAccountAddressAtom(), { ...recipient });
        },
      ],
      [
        'editing the amount',
        ({ store }) => {
          store.set(swapFromTokenAmountAtom(), { value: '3', isInput: true });
        },
      ],
      [
        'switching accounts',
        ({ rerender }) => {
          mockFromAccountId = 'hd-repro--1';
          rerender();
        },
      ],
      [
        'changing the buy token',
        ({ rerender }) => {
          mockSelectedQuote = {
            ...mockSelectedQuote,
            toTokenInfo: {
              ...mockSelectedQuote.toTokenInfo,
              contractAddress: '0x2222222222222222222222222222222222222222',
            },
          };
          rerender();
        },
      ],
      [
        'switching tabs',
        ({ store }) => {
          store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        },
      ],
      [
        'changing the interval',
        ({ store }) => {
          store.set(swapTwapIntervalSecondsAtom(), (v) => v + 60);
        },
      ],
      [
        'changing the part count',
        ({ store }) => {
          store.set(swapTwapNumberOfPartsAtom(), (v) => v + 1);
        },
      ],
      [
        'starting a new protection rate edit',
        ({ store }) => {
          store.set(swapTwapProtectionDraftAtom(), {
            pairKey: getTwapPairKey(fromToken, mockSelectedQuote.toTokenInfo),
            field: 'rate',
            text: '',
            toIsBase: false,
          });
        },
      ],
      [
        'changing price protection',
        ({ store }) => {
          store.set(swapTwapPriceProtectionPercentAtom(), (v) => v + 1);
        },
      ],
      [
        'reopening review',
        ({ result }) => {
          result.current.captureTwapReviewInput(recipient.address);
        },
      ],
      ['leaving the form', ({ unmount }) => unmount()],
    ])('preserves the next draft on late success after %s', (_, change) => {
      const review = reviewTwap();
      const { store, consume } = review;
      act(() => change(review));
      const amount = store.get(swapFromTokenAmountAtom());
      act(() => {
        expect(consume()).toBe(false);
      });
      expect(store.get(swapFromTokenAmountAtom())).toBe(amount);
      expect(store.get(swapToAnotherAccountAddressAtom())).toEqual(recipient);
      expect(mockRecipientSettings.swapToAnotherAccountSwitchOn).toBe(true);
    });
  });

  describe('XMR Swap Review', () => {
    const xmrToken = {
      ...fromToken,
      networkId: 'xmr--0',
      symbol: 'XMR',
      decimals: 12,
    };
    const xmrQuote: IFetchQuoteResult = {
      ...quote,
      fromTokenInfo: xmrToken,
      info: { provider: 'SwapChangelly', providerName: 'Changelly' },
      expiredTime: 60,
    };
    const sender = '0x0000000000000000000000000000000000000002';
    const recipient = 'xmr-provider-payin';
    const encodedTx = {
      from: sender,
      to: recipient,
      amountAtomic: '100000000000',
      feeAtomic: '122700000',
    };

    beforeEach(() => {
      mockSelectedQuote = xmrQuote;
      mockPreCheckFee.mockReset().mockResolvedValue(false);
      mockXmrPending.mockReset().mockResolvedValue(false);
      mockFetchBuildTx.mockResolvedValue({
        ...buildResponse('120'),
        result: xmrQuote,
        ctx: { changellyOrderId: 'provider-order' },
        changellyOrder: {
          orderId: 'provider-order',
          payinAddress: recipient,
          amountExpectedFrom: '0.1',
        },
      });
      mockPrepareUnsignedTx.mockImplementation(async (params) => ({
        ...params,
        encodedTx,
      }));
      mockEstimateFee.mockResolvedValue({
        common: {
          feeDecimals: 12,
          nativeDecimals: 12,
          feeSymbol: 'XMR',
          nativeSymbol: 'XMR',
        },
        feeUTXO: [{ feeValue: '0.0001227' }],
      });
    });

    afterEach(() => {
      mockSelectedQuote = quote;
    });

    async function prepareReview() {
      const review = renderExecutionReview({
        reviewQuote: xmrQuote,
        preSwapData: { fromToken: xmrToken, supportPreBuild: true },
      });
      await act(async () => {
        await review.result.current.preSwapBeforeStepActions(
          xmrQuote,
          xmrToken,
          toToken,
        );
      });
      const state = review.store.get(swapStepsAtom());
      expect(state.preSwapData.stepBeforeActionsError).toBeUndefined();
      return { ...review, state };
    }

    it('shows the fixed local fee before using the same prepared transaction once', async () => {
      const { result, state } = await prepareReview();
      const build = state.preSwapData.swapBuildResultData;
      expect(build?.xmrPrepared?.fee.totalNative).toBe('0.0001227');
      expect(build?.xmrPrepared?.totalAtomic).toBe('100122700000');
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();

      await act(async () => {
        await Promise.all([
          result.current.preSwapStepsStart(state),
          result.current.preSwapStepsStart(state),
        ]);
      });

      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockPrepareUnsignedTx).toHaveBeenCalledTimes(1);
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(mockSignAndSendTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          unsignedTx: build?.xmrPrepared?.unsignedTx,
          stageFeeInfo: build?.xmrPrepared?.fee,
          reviewQuoteValidUntil: build?.orderDeadline,
        }),
      );
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(mockGenerateSwapHistory).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: 'submitted-tx',
          gasFeeInNative: '0.0001227',
        }),
      );
    });

    it('keeps an expired prepared order from rebuilding or submitting behind confirmation', async () => {
      const { result, state } = await prepareReview();
      const deadline = state.preSwapData.swapBuildResultData?.orderDeadline;
      expect(deadline).toBeGreaterThan(Date.now());
      const clock = jest.spyOn(Date, 'now').mockReturnValue(deadline ?? 0);
      try {
        await act(async () => {
          await result.current.preSwapStepsStart(state);
        });
      } finally {
        clock.mockRestore();
      }
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    });

    it('blocks a fee mismatch before signing without opening a fallback', async () => {
      const { result, state } = await prepareReview();
      mockPreCheckFee.mockResolvedValueOnce(true);
      await act(async () => {
        await result.current.preSwapStepsStart(state);
      });
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    });

    it('does not prepare a second local transaction when a slippage rebuild outlives its Review', async () => {
      const { result } = await prepareReview();
      const response = await mockFetchBuildTx.mock.results[0].value;
      const rebuildStarted = deferred<undefined>();
      const rebuildOrder = deferred<IFetchBuildTxResponse | undefined>();
      mockFetchBuildTx.mockImplementationOnce(() => {
        rebuildStarted.resolve(undefined);
        return rebuildOrder.promise;
      });
      await act(async () => {
        const rebuild = result.current.rebuildSwapWithSlippage({
          slippagePercentage: 2,
        });
        await rebuildStarted.promise;
        result.current.invalidateSwapReview();
        rebuildOrder.resolve(response);
        await expect(rebuild).rejects.toThrow('Swap review changed');
      });
      expect(mockPrepareUnsignedTx).toHaveBeenCalledTimes(1);
    });

    it('shows a signing sync failure as a pre-submission error', async () => {
      const { result, state, store } = await prepareReview();
      const errorMessage = 'Monero needs to sync before sending';
      mockSignAndSendTransaction.mockRejectedValueOnce(
        createSwapReviewSigningFailure(
          Object.assign(new OneKeyLocalError(errorMessage), {
            code: XMR_NOT_SYNCED_ERROR_CODE,
          }),
        ),
      );
      await act(async () => {
        await result.current.preSwapStepsStart(state);
      });
      const step = store.get(swapStepsAtom()).steps[0];
      expect(step).toMatchObject({
        status: ESwapStepStatus.FAILED,
        errorMessage,
      });
      expect(step?.submitResultUnknown).not.toBe(true);
      expect(mockGenerateSwapHistory).not.toHaveBeenCalled();
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    });

    it('lets the same review retry after the device disconnects before broadcast', async () => {
      const { result, state, store } = await prepareReview();
      const errorMessage = 'Device disconnected while signing';
      mockSignAndSendTransaction.mockRejectedValueOnce(
        createSwapReviewSigningFailure(
          new OneKeyLocalError({
            message: errorMessage,
            code: HardwareErrorCode.BridgeDeviceDisconnected,
          }),
        ),
      );

      await act(async () => {
        await result.current.preSwapStepsStart(state);
      });
      const failed = store.get(swapStepsAtom());
      expect(failed.steps[0]).toMatchObject({
        status: ESwapStepStatus.FAILED,
        canRetry: true,
        errorMessage,
      });
      expect(failed.steps[0]?.submitResultUnknown).not.toBe(true);

      await act(async () => {
        await result.current.preSwapStepsStart(failed);
      });
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    });

    it('leaves an uncertain submission terminal without opening a fallback', async () => {
      const { result, state, store } = await prepareReview();
      mockSignAndSendTransaction.mockRejectedValueOnce(
        new OneKeyLocalError('Unknown broadcast'),
      );
      await act(async () => {
        await result.current.preSwapStepsStart(state);
        await result.current.preSwapStepsStart(state);
      });
      expect(store.get(swapStepsAtom()).steps[0]).toEqual(
        expect.objectContaining({
          submitResultUnknown: true,
          canRetry: false,
        }),
      );
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    });
  });

  it.each([
    {
      name: 'Desktop Market',
      buildTxSource: ESwapQuoteSource.MARKET,
      quoteSource: undefined,
      protocol: EProtocolOfExchange.SWAP,
      expectedSource: ESwapQuoteSource.MARKET,
    },
    {
      name: 'Desktop Market Stock',
      buildTxSource: ESwapQuoteSource.MARKET,
      quoteSource: undefined,
      protocol: EProtocolOfExchange.STOCK,
      expectedSource: ESwapQuoteSource.MARKET,
    },
    {
      name: 'ordinary Swap',
      buildTxSource: undefined,
      quoteSource: undefined,
      protocol: EProtocolOfExchange.SWAP,
      expectedSource: undefined,
    },
    {
      name: 'existing Market quote',
      buildTxSource: undefined,
      quoteSource: ESwapQuoteSource.MARKET,
      protocol: EProtocolOfExchange.SWAP,
      expectedSource: ESwapQuoteSource.MARKET,
    },
    {
      name: 'existing Sweep quote',
      buildTxSource: undefined,
      quoteSource: ESwapQuoteSource.SWEEP,
      protocol: EProtocolOfExchange.SWAP,
      expectedSource: ESwapQuoteSource.SWEEP,
    },
    {
      name: 'locked source before Market entry fallback',
      buildTxSource: ESwapQuoteSource.MARKET,
      quoteSource: ESwapQuoteSource.SWEEP,
      protocol: EProtocolOfExchange.SWAP,
      expectedSource: ESwapQuoteSource.SWEEP,
    },
  ])(
    'preserves build-only source attribution for $name through preview and rebuild',
    async ({ buildTxSource, quoteSource, protocol, expectedSource }) => {
      const reviewQuote = { ...quote, protocol };
      const { result, store } = renderExecutionReview({
        reviewQuote,
        buildTxSource,
        quoteSource,
      });

      await act(async () => {
        await result.current.preSwapBeforeStepActions(
          reviewQuote,
          fromToken,
          toToken,
        );
      });
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockFetchBuildTx.mock.calls[0][0]).toEqual(
        expect.objectContaining({ source: expectedSource, protocol }),
      );

      await act(async () => {
        await result.current.rebuildSwapWithSlippage({ slippagePercentage: 2 });
      });
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(2);
      expect(mockFetchBuildTx.mock.calls[1][0]).toEqual(
        expect.objectContaining({ source: expectedSource, protocol }),
      );
      expect(store.get(swapQuoteActionLockAtom()).source).toBe(quoteSource);
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'classifies PIN cancellation from hardware=%s',
    async (hardware) => {
      const approvalQuote: IFetchQuoteResult = {
        ...quote,
        expiredTime: 60,
        fromTokenInfo: {
          ...fromToken,
          isNative: false,
          contractAddress: '0x0000000000000000000000000000000000000004',
        },
        allowanceResult: {
          allowanceTarget: '0x0000000000000000000000000000000000000005',
          amount: '0',
        },
      };
      mockFetchBuildTx.mockResolvedValue({
        ...buildResponse('98'),
        result: { ...approvalQuote, toAmount: '98' },
      });
      mockSignAndSendTransaction.mockImplementation(async ({ unsignedTx }) => {
        if (!unsignedTx.approveInfo) {
          throw Object.assign(new OneKeyLocalError('PIN cancelled'), {
            code: 802,
            $isHardwareError: hardware,
          });
        }
        return {
          txid: 'approval-tx',
          rawTx: 'signed-approval',
          encodedTx: unsignedTx.encodedTx,
        };
      });
      const review = renderReview({
        selectedQuote: approvalQuote,
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
      });
      await act(async () => {
        await review.result.current.preSwapStepsStart({
          ...review.store.get(swapStepsAtom()),
          isQuoteValid: Object.assign(() => true, {
            deadline: Date.now() + 60_000,
          }),
        });
      });

      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      const firstStep = review.store.get(swapStepsAtom()).steps[0];
      if (hardware) {
        expect(firstStep).toEqual(
          expect.objectContaining({
            status: ESwapStepStatus.PENDING,
            txHash: 'approval-tx',
          }),
        );
        expect(mockNotificationState.swapApprovingTransaction?.txId).toBe(
          'approval-tx',
        );
      } else {
        expect(firstStep).toEqual(
          expect.objectContaining({
            status: ESwapStepStatus.FAILED,
            submitResultUnknown: true,
            canRetry: false,
          }),
        );
      }
    },
  );

  it('retains the submitted rental and blocks refresh if the quote expires after preparation', async () => {
    let valid = true;
    const review = renderReview({ preSwapData: { shouldFallback: true } });
    await act(async () => {
      await review.result.current.preSwapStepsStart({
        ...review.store.get(swapStepsAtom()),
        isQuoteValid: Object.assign(() => valid, {
          deadline: Date.now() + 60_000,
        }),
      });
    });
    const navigationParams = mockNavigateTxConfirm.mock.calls[0][0];
    const beforeSend = navigationParams.onBeforeSend;
    if (!beforeSend) throw new OneKeyLocalError('Missing before-send callback');
    valid = false;
    let abort: unknown;
    try {
      await beforeSend({
        preSendTx: { txid: 'rental-tx', orderId: 'rental-order' },
      });
    } catch (error) {
      abort = error;
    }
    expect(abort).toBeInstanceOf(BeforeSendAbortError);
    await act(async () => {
      expect((abort as BeforeSendAbortError).onAbort()).toBe(true);
    });
    expect(review.store.get(swapStepsAtom()).steps[0]).toEqual(
      expect.objectContaining({
        status: ESwapStepStatus.FAILED,
        canRetry: false,
        submitResultUnknown: true,
        resourceRental: { txid: 'rental-tx', orderId: 'rental-order' },
      }),
    );
  });

  it.each(['unchanged', 'edited', 'reopened'])(
    'consumes only the submitted input after closing with %s input',
    async (mode) => {
      const sent = deferred<ISignedTxPro>();
      const started = deferred<void>();
      mockSignAndSendTransaction.mockImplementationOnce(() => {
        started.resolve();
        return sent.promise;
      });
      const { result, store, onSwapBroadcast } = renderExecutionReview();
      await act(async () => {
        store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
        store.set(swapQuoteListAtom(), [quote]);
      });
      let execution!: Promise<void>;
      await act(async () => {
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      await act(async () => {
        result.current.invalidateSwapReview();
        store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
        if (mode === 'edited') {
          store.set(swapFromTokenAmountAtom(), { value: '0.2', isInput: true });
        } else if (mode === 'reopened') {
          result.current.beginSwapReview();
          store.set(swapStepsAtom(), {
            steps: [
              { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
            ],
            preSwapData: {},
            quoteResult: { ...quote },
          });
        }
      });
      const visibleReview = store.get(swapStepsAtom());
      await act(async () => {
        sent.resolve({ txid: 'swap-tx', rawTx: '', encodedTx: {} });
        await execution;
      });
      expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
      expect(onSwapBroadcast).toHaveBeenCalledTimes(1);
      expect(onSwapBroadcast.mock.calls[0][0]?.()).toBe(false);
      expect(store.get(swapStepsAtom())).toBe(visibleReview);
      expect(store.get(swapFromTokenAmountAtom()).value).toBe(
        { unchanged: '', edited: '0.2', reopened: '0.1' }[mode],
      );
      expect(store.get(swapQuoteListAtom())).toHaveLength(
        mode === 'unchanged' ? 0 : 1,
      );
    },
  );

  it('attributes one sent order to a Recent trades pick', async () => {
    const { result, store } = renderExecutionReview();
    await act(async () => {
      store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
      store.set(swapQuoteListAtom(), [quote]);
      store.set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
    });
    mockLogCreateOrder.mockClear();
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    expect(mockLogCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ fromRecentTokenPair: true }),
    );
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('releases a Recent trades pick after a wrapped send', async () => {
    const { result, store } = renderExecutionReview({
      steps: [{ type: ESwapStepType.WRAP_TX, status: ESwapStepStatus.READY }],
    });
    await act(async () => {
      store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
      store.set(swapQuoteListAtom(), [quote]);
      store.set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
    });
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockFetchBuildTx).not.toHaveBeenCalled();
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it('releases the pick of an order identified only by its provider id', async () => {
    mockFetchBuildTx.mockReset().mockResolvedValue({
      ...buildResponse('120'),
      orderId: undefined,
      ctx: { changeHeroOrderId: 'changehero-order' },
    });
    const { result, store } = renderExecutionReview();
    await act(async () => {
      store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
      store.set(swapQuoteListAtom(), [quote]);
      store.set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
    });
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    expect(store.get(swapRecentTokenPairSelectionAtom())).toBeUndefined();
  });

  it.each([
    ['the reversed pair', () => ({ fromToken: toToken, toToken: fromToken })],
    ['the same pair again', () => ({ fromToken, toToken })],
  ])(
    'keeps a newer Recent trades pick of %s when an older order finishes',
    async (_label, makeNewerPick) => {
      const sent = deferred<ISignedTxPro>();
      const started = deferred<void>();
      mockSignAndSendTransaction.mockImplementationOnce(() => {
        started.resolve();
        return sent.promise;
      });
      const { result, store } = renderExecutionReview();
      await act(async () => {
        store.set(swapFromTokenAmountAtom(), { value: '0.1', isInput: true });
        store.set(swapQuoteListAtom(), [quote]);
        store.set(swapRecentTokenPairSelectionAtom(), { fromToken, toToken });
      });
      let execution!: Promise<void>;
      await act(async () => {
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      const newerPick = makeNewerPick();
      await act(async () => {
        store.set(swapRecentTokenPairSelectionAtom(), newerPick);
      });
      await act(async () => {
        sent.resolve({ txid: 'swap-tx', rawTx: '', encodedTx: {} });
        await execution;
      });
      expect(store.get(swapRecentTokenPairSelectionAtom())).toBe(newerPick);
    },
  );

  it.each(['closed', 'replaced', 'cleared'])(
    'records a broadcast approval only in its own tracking slot: %s',
    async (mode) => {
      const sent = deferred<ISignedTxPro>();
      const started = deferred<void>();
      mockSignAndSendTransaction.mockImplementationOnce(() => {
        started.resolve();
        return sent.promise;
      });
      const { result, store } = renderExecutionReview({
        reviewQuote: {
          ...quote,
          allowanceResult: { allowanceTarget: '0x4', amount: '0' },
        },
        steps: [
          {
            type: ESwapStepType.APPROVE_TX,
            status: ESwapStepStatus.READY,
            shouldWaitApproved: true,
          },
        ],
      });
      let execution!: Promise<void>;
      await act(async () => {
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      const original = mockNotificationState.swapApprovingTransaction;
      expect(original?.approvalRequestId).toBeDefined();
      await act(async () => {
        result.current.invalidateSwapReview();
        store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
        if (mode === 'replaced' && original) {
          mockNotificationState = {
            swapApprovingTransaction: {
              ...original,
              approvalRequestId: 'new-approval',
              txId: 'new-tx',
            },
          };
        } else if (mode === 'cleared') {
          mockNotificationState = {};
        }
      });
      await act(async () => {
        sent.resolve({ txid: 'approve-tx', rawTx: '', encodedTx: {} });
        await execution;
      });
      expect(mockSaveSendHistory).toHaveBeenCalledTimes(1);
      expect(mockNotificationState.swapApprovingTransaction?.txId).toBe(
        { closed: 'approve-tx', replaced: 'new-tx', cleared: undefined }[mode],
      );
      expect(store.get(swapStepsAtom()).steps).toEqual([]);
    },
  );

  it('fills fallback approval tracking after close without restoring its steps', async () => {
    const { result, store } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      },
      preSwapData: { shouldFallback: true },
      steps: [
        {
          type: ESwapStepType.APPROVE_TX,
          status: ESwapStepStatus.READY,
          shouldWaitApproved: true,
        },
      ],
    });
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    const confirmation = mockNavigateTxConfirm.mock.calls[0][0] as {
      onSuccess: (
        data: {
          signedTx: ISignedTxPro;
          approveInfo: { isMax: boolean; amount: string };
        }[],
      ) => void;
    };
    await act(async () => {
      result.current.invalidateSwapReview();
      store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
      confirmation.onSuccess([
        {
          signedTx: { txid: 'fallback-approve', rawTx: '', encodedTx: {} },
          approveInfo: { isMax: false, amount: '0.1' },
        },
      ]);
    });
    expect(mockNotificationState.swapApprovingTransaction?.txId).toBe(
      'fallback-approve',
    );
    expect(store.get(swapStepsAtom()).steps).toEqual([]);
  });

  it('keeps the confirmed slippage when another Review opens during approval', async () => {
    const sent = deferred<ISignedTxPro>();
    const started = deferred<void>();
    mockSignAndSendTransaction.mockImplementationOnce(() => {
      started.resolve();
      return sent.promise;
    });
    const { result, store } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      },
      preSwapData: { slippage: 0.5 },
      steps: [
        { type: ESwapStepType.APPROVE_TX, status: ESwapStepStatus.READY },
        { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
      ],
    });
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    await act(async () => {
      result.current.invalidateSwapReview();
      result.current.beginSwapReview();
      store.set(swapStepsAtom(), {
        steps: [{ type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY }],
        quoteResult: { ...quote, quoteId: 'another-quote' },
        preSwapData: { slippage: 5 },
      });
    });
    const currentReview = store.get(swapStepsAtom());
    await act(async () => {
      sent.resolve({ txid: 'approve-tx', rawTx: '', encodedTx: {} });
      await execution;
    });
    expect(mockFetchBuildTx).toHaveBeenCalledWith(
      expect.objectContaining({ slippagePercentage: 0.5 }),
    );
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
    expect(store.get(swapStepsAtom())).toBe(currentReview);
  });

  it.each(['update', 'precheck'])(
    'continues the confirmed transaction after closing during %s',
    async (stage) => {
      const pending = deferred<void>();
      const started = deferred<void>();
      if (stage === 'update') {
        mockUpdateUnsignedTx.mockImplementationOnce(async ({ unsignedTx }) => {
          started.resolve();
          await pending.promise;
          return unsignedTx;
        });
      } else {
        mockPrecheckUnsignedTxs.mockImplementationOnce(() => {
          started.resolve();
          return pending.promise;
        });
      }
      const { result, store } = renderExecutionReview();
      let execution!: Promise<void>;
      await act(async () => {
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      await act(async () => {
        result.current.invalidateSwapReview();
        store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
      });
      await act(async () => {
        pending.resolve();
        await execution;
      });
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(mockSaveSendHistory).toHaveBeenCalledTimes(1);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(store.get(swapStepsAtom()).steps).toEqual([]);
    },
  );

  it.each(['batch', 'separate'])(
    'continues the confirmed %s approval and swap after close',
    async (mode) => {
      const sent = deferred<ISignedTxPro>();
      const started = deferred<void>();
      mockSignAndSendTransaction.mockImplementationOnce(() => {
        started.resolve();
        return sent.promise;
      });
      const { result, store } = renderExecutionReview({
        reviewQuote: {
          ...quote,
          allowanceResult: { allowanceTarget: '0x4', amount: '0' },
        },
        steps:
          mode === 'batch'
            ? [
                {
                  type: ESwapStepType.BATCH_APPROVE_SWAP,
                  status: ESwapStepStatus.READY,
                },
              ]
            : [
                {
                  type: ESwapStepType.APPROVE_TX,
                  status: ESwapStepStatus.READY,
                },
                { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
              ],
      });
      let execution!: Promise<void>;
      await act(async () => {
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      await act(async () => {
        result.current.invalidateSwapReview();
        store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
      });
      await act(async () => {
        sent.resolve({ txid: 'approve-tx', rawTx: '', encodedTx: {} });
        await execution;
      });
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      expect(mockSaveSendHistory).toHaveBeenCalledTimes(2);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(store.get(swapStepsAtom()).steps).toEqual([]);
    },
  );

  it('keeps a late swap broadcast in history without changing a reopened Review', async () => {
    const sent = deferred<ISignedTxPro>();
    const started = deferred<void>();
    mockSignAndSendTransaction.mockImplementationOnce(() => {
      started.resolve();
      return sent.promise;
    });
    const { result, store, onSwapBroadcast } = renderExecutionReview();
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    await act(async () => {
      result.current.invalidateSwapReview();
      result.current.beginSwapReview();
      store.set(swapStepsAtom(), {
        steps: [{ type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY }],
        preSwapData: {},
        quoteResult: { ...quote, quoteId: 'new-review' },
      });
    });
    const newReview = store.get(swapStepsAtom());
    await act(async () => {
      sent.resolve({ txid: 'swap-tx', rawTx: '', encodedTx: {} });
      await execution;
    });
    expect(mockSaveSendHistory).toHaveBeenCalledTimes(1);
    expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
    expect(onSwapBroadcast).toHaveBeenCalledTimes(1);
    expect(onSwapBroadcast.mock.calls[0][0]?.()).toBe(false);
    expect(store.get(swapStepsAtom())).toBe(newReview);
  });

  it('continues fallback without restoring closed Review steps after an approval was sent', async () => {
    const pending = deferred<IUnsignedTxPro>();
    const started = deferred<void>();
    mockUpdateUnsignedTx
      .mockImplementationOnce(async ({ unsignedTx }) => unsignedTx)
      .mockImplementationOnce(() => {
        started.resolve();
        return pending.promise;
      });
    const { result, store } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      },
      steps: [
        {
          type: ESwapStepType.BATCH_APPROVE_SWAP,
          status: ESwapStepStatus.READY,
        },
      ],
    });
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    await act(async () => {
      result.current.invalidateSwapReview();
      store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
    });
    await act(async () => {
      pending.reject(new Error('second transaction preparation failed'));
      await execution;
    });
    expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
    expect(mockNavigateTxConfirm.mock.calls[0][0].approvesInfo).toBeUndefined();
    expect(mockSaveSendHistory).toHaveBeenCalledTimes(1);
    expect(store.get(swapStepsAtom()).steps).toEqual([]);
  });

  it('preserves a signed order submitted before close without updating a new Review', async () => {
    const built = deferred<IFetchBuildTxResponse>();
    const started = deferred<void>();
    mockFetchBuildTx.mockImplementationOnce(() => {
      started.resolve();
      return built.promise;
    });
    const signedQuote: IFetchQuoteResult = {
      ...quote,
      swapShouldSignedData: {
        unSignedInfo: {
          origin: 'test',
          scope: 'test',
          signedType: EMessageTypesEth.TYPED_DATA_V4,
        },
        unSignedMessage: 'typed-data',
      },
      quoteResultCtx: { cowSwapUnSignedOrder: {} },
    };
    const { result, store, onSwapBroadcast } = renderExecutionReview({
      reviewQuote: signedQuote,
      steps: [
        { type: ESwapStepType.SIGN_MESSAGE, status: ESwapStepStatus.READY },
      ],
    });
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    await act(async () => {
      result.current.invalidateSwapReview();
      result.current.beginSwapReview();
      store.set(swapStepsAtom(), {
        steps: [],
        preSwapData: {},
        quoteResult: { ...quote, quoteId: 'new-review' },
      });
    });
    const newReview = store.get(swapStepsAtom());
    await act(async () => {
      built.resolve({
        result: signedQuote,
        ctx: { cowSwapOrderId: 'submitted-order' },
      });
      await execution;
    });
    expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
    expect(onSwapBroadcast).toHaveBeenCalledTimes(1);
    expect(onSwapBroadcast.mock.calls[0][0]?.()).toBe(false);
    expect(store.get(swapStepsAtom())).toBe(newReview);
  });

  it.each([
    [ESwapQuoteKind.SELL, true],
    [ESwapQuoteKind.BUY, true],
    [ESwapQuoteKind.SELL, false],
    [ESwapQuoteKind.BUY, false],
  ] as const)(
    'signs the frozen raw Limit pair for %s only if the quoted fixed side matches (%s)',
    async (kind, fixedSideMatches) => {
      const payToken = {
        ...fromToken,
        contractAddress: '0x0000000000000000000000000000000000000002',
        isNative: false,
        decimals: 3,
        balanceMultiplier: '2',
      };
      const receiveToken = {
        ...toToken,
        networkId: payToken.networkId,
        decimals: 2,
        balanceMultiplier: '4',
      };
      const isSell = kind === ESwapQuoteKind.SELL;
      const order = {
        sellToken: payToken.contractAddress,
        buyToken: receiveToken.contractAddress,
        sellAmount: isSell && fixedSideMatches ? '1235' : '1499',
        buyAmount: !isSell && fixedSideMatches ? '357' : '381',
        validTo: 0,
        appData: `0x${'0'.repeat(64)}`,
        feeAmount: '0',
        kind: isSell ? OrderKind.SELL : OrderKind.BUY,
        partiallyFillable: false,
      };
      const signedQuote: IFetchQuoteResult = {
        ...quote,
        protocol: EProtocolOfExchange.LIMIT,
        kind,
        fromAmount: isSell && fixedSideMatches ? '1.235' : '1.499',
        toAmount: !isSell && fixedSideMatches ? '3.57' : '3.81',
        fromTokenInfo: payToken,
        toTokenInfo: receiveToken,
        swapShouldSignedData: {
          unSignedInfo: {
            origin: 'test',
            scope: 'test',
            signedType: EMessageTypesEth.TYPED_DATA_V4,
          },
          unSignedData: {
            domain: { name: 'Limit', chainId: 1 },
            types: {
              Order: [
                { name: 'sellAmount', type: 'uint256' },
                { name: 'buyAmount', type: 'uint256' },
              ],
            },
            normalizeData: normalizeOrder(order),
          },
        },
        quoteResultCtx: { cowSwapUnSignedOrder: order },
      };
      const { result } = renderExecutionReview({
        reviewQuote: signedQuote,
        preSwapData: {
          fromToken: payToken,
          toToken: receiveToken,
          fromTokenAmount: '1.235',
          toTokenAmount: '3.57',
        },
        steps: [
          { type: ESwapStepType.SIGN_MESSAGE, status: ESwapStepStatus.READY },
        ],
      });
      mockFetchSwapTokenDetails.mockResolvedValue([
        { ...payToken, balanceParsed: '100' },
      ]);
      await act(async () => result.current.preSwapStepsStart());
      if (!fixedSideMatches) {
        expect(mockSignMessage).not.toHaveBeenCalled();
        expect(mockFetchBuildTx).not.toHaveBeenCalled();
        return;
      }
      expect(mockSignMessage).toHaveBeenCalledTimes(1);
      for (const [field, value] of [
        ['sellAmount', '1235'],
        ['buyAmount', '357'],
      ]) {
        expect(mockSignMessage).toHaveBeenCalledWith(
          expect.objectContaining({
            unsignedMessage: expect.objectContaining({
              message: expect.stringContaining(`"${field}":"${value}"`),
            }),
          }),
        );
      }
      expect(mockFetchBuildTx).toHaveBeenCalledWith(
        expect.objectContaining({
          fromTokenAmount: '1.235',
          toTokenAmount: '3.57',
        }),
      );
    },
  );

  it('does not start a delayed confirm after close', async () => {
    const { result, store } = renderExecutionReview();
    const oldReview = store.get(swapStepsAtom());
    await act(async () => {
      result.current.invalidateSwapReview();
      store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
    });
    await act(async () => {
      await result.current.preSwapStepsStart(oldReview);
    });
    expect(mockFetchBuildTx).not.toHaveBeenCalled();
    expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
  });

  it('retains the confirmed fallback after the owning hook unmounts', async () => {
    const pending = deferred<unknown>();
    const started = deferred<void>();
    mockPrepareUnsignedTx.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    const { result, unmount } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      },
      steps: [
        {
          type: ESwapStepType.BATCH_APPROVE_SWAP,
          status: ESwapStepStatus.READY,
        },
      ],
    });
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    unmount();
    await act(async () => {
      pending.reject(new Error('prepare failed'));
      await execution;
    });
    expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
  });

  it('shows a definitive pre-submit error for a watch-only Swap payer', async () => {
    platformEnv.isNative = true;
    mockFromAccountId = watchOnlyAccountId;
    mockSignAndSendTransaction.mockRejectedValueOnce(
      new OneKeyInternalError('Cannot trade with a watch-only wallet.'),
    );
    const { result, store } = renderExecutionReview();

    await act(async () => {
      await result.current.preSwapStepsStart();
    });

    const step = store.get(swapStepsAtom()).steps.at(-1);
    expect(step).toMatchObject({
      status: ESwapStepStatus.FAILED,
      canRetry: false,
      errorMessage: 'wallet.error_trade_with_watched_account',
    });
    expect(step?.submitResultUnknown).not.toBe(true);
    expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    expect(mockSaveSendHistory).not.toHaveBeenCalled();
  });

  it('allows a signing Swap payer to send to a watch-only recipient', async () => {
    platformEnv.isNative = true;
    mockToAccountId = watchOnlyAccountId;
    const { result } = renderExecutionReview();

    await act(async () => {
      await result.current.preSwapStepsStart();
    });

    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
  });

  it('still signs and records a transaction while its Review remains active', async () => {
    const { result, onSwapBroadcast } = renderExecutionReview();
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockSaveSendHistory).toHaveBeenCalledTimes(1);
    expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
    expect(onSwapBroadcast).toHaveBeenCalledTimes(1);
  });

  it('still opens the fallback confirmation when the Review remains active', async () => {
    mockPrepareUnsignedTx.mockRejectedValueOnce(new Error('prepare failed'));
    const { result, store } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      },
      steps: [
        {
          type: ESwapStepType.BATCH_APPROVE_SWAP,
          status: ESwapStepStatus.READY,
        },
      ],
    });
    await act(async () => {
      await result.current.preSwapStepsStart();
    });
    expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
    expect(store.get(swapStepsAtom()).preSwapData.shouldFallback).toBe(true);
  });

  it('submits the confirmed signed order after closing during message signing', async () => {
    const signed = deferred<string>();
    const started = deferred<void>();
    mockSignMessage.mockImplementationOnce(() => {
      started.resolve();
      return signed.promise;
    });
    const { result, store } = renderExecutionReview({
      reviewQuote: {
        ...quote,
        swapShouldSignedData: {
          unSignedInfo: {
            origin: 'test',
            scope: 'test',
            signedType: EMessageTypesEth.TYPED_DATA_V4,
          },
          unSignedMessage: 'typed-data',
        },
        quoteResultCtx: { cowSwapUnSignedOrder: {} },
      },
      steps: [
        { type: ESwapStepType.SIGN_MESSAGE, status: ESwapStepStatus.READY },
      ],
    });
    let execution!: Promise<void>;
    await act(async () => {
      execution = result.current.preSwapStepsStart();
      await started.promise;
    });
    await act(async () => {
      result.current.invalidateSwapReview();
      store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
    });
    await act(async () => {
      signed.resolve('signature');
      await execution;
    });
    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockGenerateSwapHistory).toHaveBeenCalledTimes(1);
    expect(store.get(swapStepsAtom()).steps).toEqual([]);
  });

  it.each(['close', 'reopen'])(
    'does not restore fallback steps after %s during approval preparation',
    async (action) => {
      platformEnv.isNative = false;
      globalJotaiStorageReadyHandler.resolveReady(true);
      mockPrepareUnsignedTx.mockReset();
      mockNavigateTxConfirm.mockClear();
      const preparation = deferred<unknown>();
      const started = deferred<void>();
      mockPrepareUnsignedTx.mockImplementationOnce(() => {
        started.resolve();
        return preparation.promise;
      });
      const approvalQuote: IFetchQuoteResult = {
        ...quote,
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      };
      const store = createStore();
      store.set(swapStepsAtom(), {
        steps: [
          {
            type: ESwapStepType.BATCH_APPROVE_SWAP,
            status: ESwapStepStatus.READY,
          },
        ],
        quoteResult: approvalQuote,
        preSwapData: { fromToken, toToken },
      });
      const Wrapper = ({ children }: { children?: ReactNode }) => (
        <ProviderJotaiContextSwap store={store}>
          {children}
        </ProviderJotaiContextSwap>
      );
      const { result } = renderHook(() => useSwapBuildTx(), {
        wrapper: Wrapper,
      });
      let execution!: Promise<void>;
      await act(async () => {
        result.current.beginSwapReview();
        execution = result.current.preSwapStepsStart();
        await started.promise;
      });
      await act(async () => {
        result.current.invalidateSwapReview();
        store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
        if (action === 'reopen') {
          result.current.beginSwapReview();
          store.set(swapStepsAtom(), {
            steps: [
              { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
            ],
            quoteResult: { ...quote, quoteId: 'new-review' },
            preSwapData: { fromToken, toToken },
          });
        }
      });
      const stateAfterClose = store.get(swapStepsAtom());
      await act(async () => {
        preparation.reject(new Error('approval preparation failed'));
        await execution;
      });
      expect(store.get(swapStepsAtom())).toBe(stateAfterClose);
      expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
      expect(
        mockNavigateTxConfirm.mock.calls[0][0].isNavigationCurrent?.(),
      ).toBe(true);
      expect(() =>
        mockNavigateTxConfirm.mock.calls[0][0].onBeforeSend?.(),
      ).not.toThrow();
    },
  );
});

describe('useSwapBuildTx review rebuild', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  it('keeps the rebuilt Review amount and price difference consistent after slippage save', async () => {
    platformEnv.isNative = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    const unpricedBuild = (amount: string) => {
      const response = buildResponse(amount);
      return {
        ...response,
        result: {
          ...response.result,
          fromTokenInfo: { ...response.result.fromTokenInfo, price: '0' },
          toTokenInfo: { ...response.result.toTokenInfo, price: undefined },
        },
      };
    };
    mockFetchBuildTx
      .mockResolvedValueOnce(unpricedBuild('98'))
      .mockResolvedValueOnce(unpricedBuild('90'));
    let resolveNonce!: (value: { nonce: number }) => void;
    mockFetchAccountDetails.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveNonce = resolve;
        }),
    );
    mockPrepareUnsignedTx.mockImplementation(async (params) => ({
      ...params,
      encodedTx: {
        to: params.transfersInfo?.[0]?.to,
        value: '100000000000000000',
      },
    }));
    mockEstimateFee.mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      gas: [{ gasPrice: '1', gasLimit: '21000' }],
    });

    const store = createStore();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapStepsAtom(), {
      steps: [],
      quoteResult: quote,
      preSwapData: {
        fromToken,
        toToken,
        fromTokenAmount: '0.1',
        toTokenAmount: '120',
        slippage: 1,
        rateDifference: {
          value: '+20%',
          unit: ESwapRateDifferenceUnit.POSITIVE,
        },
      },
    });
    const Wrapper = ({ children }: { children?: ReactNode }) => (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    );
    const { result } = renderHook(() => useSwapBuildTx(), { wrapper: Wrapper });

    await act(async () => {
      await result.current.preSwapBeforeStepActions(quote, fromToken, toToken);
    });
    const initialBuilt = store.get(swapStepsAtom()).preSwapData;
    expect(initialBuilt.stepBeforeActionsError).toBeUndefined();
    expect(mockPrepareUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({ prefetchedOnChainNonce: undefined }),
    );
    resolveNonce({ nonce: 3 });
    expect(initialBuilt.toTokenAmount).toBe('98');
    expect(initialBuilt.fromToken).toEqual(fromToken);
    expect(initialBuilt.toToken).toEqual(toToken);
    expect(initialBuilt.rateDifference?.value).toBe('-2.00%');
    expect(
      initialBuilt.swapBuildResultData?.swapInfo?.swapBuildResData
        .supportRebuildTx,
    ).toBe(true);

    await act(async () => {
      await result.current.rebuildSwapWithSlippage({ slippagePercentage: 2 });
    });
    const rebuilt = store.get(swapStepsAtom()).preSwapData;
    expect(mockFetchBuildTx).toHaveBeenCalledTimes(2);
    expect(mockFetchBuildTx.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        slippagePercentage: 2,
        fromTokenAmount: '0.1',
      }),
    );
    expect(mockEstimateFee).toHaveBeenCalledTimes(2);
    expect(rebuilt.toTokenAmount).toBe('90');
    expect(rebuilt.fromToken).toEqual(fromToken);
    expect(rebuilt.toToken).toEqual(toToken);
    expect(rebuilt.swapBuildResultData?.swapInfo?.receiver.amount).toBe('90');
    expect(rebuilt.slippage).toBe(2);
    expect(rebuilt.swapBuildLoading).toBe(false);
    expect(rebuilt.estimateNetworkFeeLoading).toBe(false);
    expect(rebuilt.stepBeforeActionsError).toBeUndefined();
    expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    expect(mockNavigateMessageConfirm).not.toHaveBeenCalled();
    // 0.1 ETH at $1000 is $100 input; receiving $90 is a 10% decrease.
    expect(rebuilt.rateDifference?.value).toBe('-10.00%');
  });

  it('prepares approval while build-tx is still pending', async () => {
    platformEnv.isNative = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    mockFetchBuildTx.mockReset();
    mockPrepareSwapBuildTxContext.mockClear();
    mockPrepareUnsignedTx.mockReset();
    mockEstimateFee.mockReset();
    mockBatchEstimateFee.mockReset();
    mockGetVaultSettings.mockClear();
    mockGetVaultSettings.mockResolvedValue({
      supportBatchEstimateFee: { 'evm--1': true },
    });

    let resolveBuild!: (value: IFetchBuildTxResponse) => void;
    let resolveBuildStarted!: () => void;
    const buildStarted = new Promise<void>((resolve) => {
      resolveBuildStarted = resolve;
    });
    mockFetchBuildTx.mockImplementation(() => {
      resolveBuildStarted();
      return new Promise((resolve) => {
        resolveBuild = resolve;
      });
    });
    let resolveApprovalStarted!: () => void;
    const approvalStarted = new Promise<void>((resolve) => {
      resolveApprovalStarted = resolve;
    });
    let resolveApproval!: (value: unknown) => void;
    mockPrepareUnsignedTx.mockImplementation((params) => {
      if (params.approveInfo) {
        return new Promise((resolve) => {
          resolveApproval = resolve;
          resolveApprovalStarted();
        });
      }
      return Promise.resolve({
        ...params,
        encodedTx: { to: '0x4', value: '0' },
      });
    });
    mockEstimateFee.mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      gas: [{ gasPrice: '1', gasLimit: '21000' }],
    });
    mockBatchEstimateFee.mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      txFees: [
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
      ],
    });

    const approvalQuote = {
      ...quote,
      allowanceResult: { allowanceTarget: '0x4', amount: '0' },
    };
    const store = createStore();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapStepsAtom(), {
      steps: [],
      quoteResult: approvalQuote,
      preSwapData: {
        fromToken,
        toToken,
        fromTokenAmount: approvalQuote.fromAmount,
        toTokenAmount: approvalQuote.toAmount,
        slippage: 1,
      },
    });
    const Wrapper = ({ children }: { children?: ReactNode }) => (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    );
    const { result } = renderHook(() => useSwapBuildTx(), { wrapper: Wrapper });

    await act(async () => {
      const pending = result.current.preSwapBeforeStepActions(
        approvalQuote,
        fromToken,
        toToken,
      );
      await Promise.all([approvalStarted, buildStarted]);
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
      expect(mockPrepareSwapBuildTxContext).toHaveBeenCalledTimes(1);
      expect(mockGetVaultSettings).toHaveBeenCalledTimes(1);
      expect(mockEstimateFee).not.toHaveBeenCalled();
      expect(mockBatchEstimateFee).not.toHaveBeenCalled();
      resolveApproval({ encodedTx: { to: '0x4', value: '0' } });
      resolveBuild(buildResponse('98'));
      await pending;
    });
    expect(
      store.get(swapStepsAtom()).preSwapData.stepBeforeActionsError,
    ).toBeUndefined();
    expect(mockGetVaultSettings).toHaveBeenCalledTimes(1);
    expect(mockBatchEstimateFee).toHaveBeenCalledTimes(1);
  });

  describe('Gas Account approve + swap sequence (OK-68612)', () => {
    const gasCommon = {
      feeDecimals: 9,
      feeSymbol: 'Gwei',
      nativeDecimals: 18,
      nativeSymbol: 'ETH',
      nativeTokenPrice: 1000,
    };
    const token = {
      ...toToken,
      networkId: fromToken.networkId,
      isNative: false,
    };
    const approvalQuote = {
      ...quote,
      fromTokenInfo: token,
      allowanceResult: { allowanceTarget: '0x4', amount: '0' },
    };
    const userPaid = {
      common: gasCommon,
      txFees: ['50000', '230000'].map((gasLimit) => ({
        gas: ['1', '2', '3'].map((gasPrice) => ({ gasPrice, gasLimit })),
        payer: 'user',
      })),
    };
    const sponsored = (
      expiresAt = String(Date.now() + 120_000),
      quoteId = 'quote-1',
    ) => ({
      ...userPaid,
      txFees: [
        {
          ...userPaid.txFees[0],
          payer: 'gasAccount',
          gasAccountEligible: true,
          gasAccountQuote: {
            quoteId,
            maxFee: '1',
            expiresAt,
            sequenceId: 'sequence-1',
            sequenceLegCount: 2,
          },
        },
        userPaid.txFees[1],
      ],
    });

    beforeEach(() => {
      mockSelectedQuote = approvalQuote;
      mockGasAccountEnabled = true;
      mockDevSettings.enabled = true;
      platformEnv.isNative = false;
      globalJotaiStorageReadyHandler.resolveReady(true);
      mockBatchEstimateFee.mockReset().mockResolvedValue(sponsored());
      mockFetchSwapTokenDetails
        .mockReset()
        .mockResolvedValue([{ balanceParsed: '100' }]);
      mockSignAndSendTransaction.mockReset().mockResolvedValue({
        txid: 'sent',
        rawTx: '',
        encodedTx: {},
      });
      mockResolveAcceptance
        .mockReset()
        .mockResolvedValue({ status: 'unknown' });
      mockGetVaultSettings.mockResolvedValue({
        supportBatchEstimateFee: { 'evm--1': true },
      });
      const build = buildResponse('98');
      mockFetchBuildTx.mockReset().mockResolvedValue({
        ...build,
        result: {
          ...build.result,
          fromTokenInfo: token,
          gasAccountEnabled: true,
        },
      });
      mockPrepareUnsignedTx.mockReset().mockImplementation(async (params) => {
        const nonce = params.approveInfo ? 7 : 8;
        return {
          ...params,
          encodedTx: {
            to: params.approveInfo ? '0x4' : '0x5',
            value: '0',
            nonce,
          },
          nonce,
          uuid: params.approveInfo ? 'approve-id' : 'swap-id',
        };
      });
    });

    it('preserves a confirmed approval when fee estimation falls back to separate steps', async () => {
      mockGasAccountEnabled = false;
      mockBatchEstimateFee.mockRejectedValueOnce(
        new Error('batch estimate failed'),
      );
      const { result, store } = renderExecutionReview({
        reviewQuote: approvalQuote,
        steps: [
          {
            type: ESwapStepType.APPROVE_TX,
            status: ESwapStepStatus.SUCCESS,
            txHash: 'approval-tx',
          },
          { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
        ],
        preSwapData: {
          fromToken: token,
          supportNetworkFeeLevel: true,
          reviewRequiresConfirmation: true,
        },
      });
      const submitted = store.get(swapStepsAtom()).steps;
      await act(async () => {
        await result.current.preSwapBeforeStepActions(
          approvalQuote,
          token,
          toToken,
        );
      });
      const state = store.get(swapStepsAtom());
      expect(state.preSwapData.shouldFallback).toBe(true);
      expect(state.steps).toEqual(submitted);
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    });

    it('does not carry a previous fee confirmation into a refreshed approval batch', async () => {
      const { result, store } = renderExecutionReview({
        reviewQuote: approvalQuote,
        steps: [
          {
            type: ESwapStepType.APPROVE_TX,
            status: ESwapStepStatus.SUCCESS,
            isResetApprove: true,
            txHash: 'reset-tx',
          },
          { type: ESwapStepType.APPROVE_TX, status: ESwapStepStatus.READY },
          { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
        ],
        preSwapData: { fromToken: token, reviewRequiresConfirmation: true },
      });
      await act(async () => {
        await result.current.rebuildSwapWithSlippage({
          slippagePercentage: 1,
          preserveSlippageMode: true,
          freshQuote: { ...approvalQuote, quoteId: 'fresh' },
          buildFreshReviewState: (quoteResult) =>
            buildSwapReviewState({
              accountId: 'hd-repro--0',
              networkId: token.networkId,
              batchApproveAndSwapEnabled: true,
              fromToken: token,
              toToken,
              fromTokenAmount: quoteResult.fromAmount,
              toTokenAmount: quoteResult.toAmount,
              quoteResult,
              swapType: ESwapTabSwitchType.SWAP,
              supportPreBuild: true,
              slippage: 1,
              texts: {
                wrap: 'Wrap',
                approveAndSwap: 'Approve and swap',
                approveAndSign: 'Approve and sign',
                revokeApprove: 'Revoke approval',
                approveToken: 'Approve',
                approveTokenWithTarget: 'Approve token',
                signAndSubmit: 'Sign and submit',
                sign: 'Sign',
                confirmSwap: 'Confirm swap',
                swap: 'Swap',
              },
            }),
        });
      });
      const refreshed = store.get(swapStepsAtom());
      expect(refreshed.steps[0].type).toBe(ESwapStepType.BATCH_APPROVE_SWAP);
      expect(refreshed.preSwapData.reviewRequiresConfirmation).toBeFalsy();
    });

    async function reviewApprovalSwap({
      customFee = false,
      separate = false,
    } = {}) {
      const { result, store } = renderExecutionReview({
        reviewQuote: approvalQuote,
        steps: [
          {
            type: separate
              ? ESwapStepType.APPROVE_TX
              : ESwapStepType.BATCH_APPROVE_SWAP,
            status: ESwapStepStatus.READY,
          },
        ],
        preSwapData: {
          fromToken: token,
          fromTokenAmount: approvalQuote.fromAmount,
          toTokenAmount: approvalQuote.toAmount,
          slippage: 1,
          supportNetworkFeeLevel: true,
        },
      });
      if (customFee) {
        act(() =>
          store.set(swapStepNetFeeLevelAtom(), {
            networkFeeLevel: ESwapNetworkFeeLevel.HIGH,
            customPriorityFee: {
              customValue: '9',
              customRange: { min: '1', max: '10' },
            },
          }),
        );
      }
      await act(async () => {
        await result.current.preSwapBeforeStepActions(
          approvalQuote,
          token,
          toToken,
        );
      });
      const state = () => store.get(swapStepsAtom());
      const confirm = async () => {
        await act(async () => {
          await result.current.preSwapStepsStart(state());
        });
      };
      return { state, confirm, preSwapData: state().preSwapData };
    }

    afterEach(() => {
      mockSelectedQuote = quote;
      mockDevSettings.enabled = false;
      mockGasAccountEnabled = false;
      mockDevSettings.settings = {};
      mockFetchSwapTokenDetails
        .mockReset()
        .mockResolvedValue([{ balanceParsed: '100' }]);
    });

    it('requests one quote for the sequence and marks the swap leg as funded by it', async () => {
      const { preSwapData } = await reviewApprovalSwap();

      expect(preSwapData.stepBeforeActionsError).toBeUndefined();
      expect(mockBatchEstimateFee).toHaveBeenCalledTimes(1);
      expect(mockBatchEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({
          accountAddress: '0x0000000000000000000000000000000000000002',
          gasAccountEnabled: true,
          scenario: 'swap',
          lockedUserNonce: 7,
        }),
      );
      const gasInfos = preSwapData.netWorkFee?.gasInfos;
      expect(gasInfos).toHaveLength(2);
      expect(gasInfos?.[0].gasInfo.gasAccountQuote?.quoteId).toBe('quote-1');
      expect(gasInfos?.[0].gasInfo.gasAccountSequenceFunded).toBeUndefined();
      expect(gasInfos?.[1].gasInfo.payer).toBe('user');
      expect(gasInfos?.[1].gasInfo.gasAccountSequenceFunded).toBe(true);
    });

    it('uses both normal rates despite a custom fee and sends the quote only on approve', async () => {
      const { confirm, state } = await reviewApprovalSwap({ customFee: true });
      mockBatchEstimateFee.mockResolvedValueOnce(sponsored(undefined, 'fresh'));
      await confirm();

      expect(mockBatchEstimateFee).toHaveBeenCalledTimes(2);
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      expect(mockSignAndSendTransaction).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          gasAccountUiState: expect.objectContaining({
            gasAccountQuote: expect.objectContaining({ quoteId: 'fresh' }),
            lockedUserNonce: 7,
          }),
          reviewQuoteValidUntil: expect.any(Number),
          useDefaultRpc: true,
        }),
      );
      expect(mockSignAndSendTransaction).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          gasAccountUiState: undefined,
          useDefaultRpc: true,
        }),
      );
      for (const [index, fee] of userPaid.txFees.entries()) {
        expect(mockUpdateUnsignedTx).toHaveBeenNthCalledWith(
          index + 1,
          expect.objectContaining({
            feeInfo: expect.objectContaining({ gas: fee.gas[1] }),
          }),
        );
      }
      expect(state().steps[0].status).toBe(ESwapStepStatus.PENDING);
    });

    it('does not use a sponsored response when the user disabled Gas Account', async () => {
      mockGasAccountEnabled = false;
      const { preSwapData } = await reviewApprovalSwap();
      expect(mockBatchEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({ gasAccountEnabled: false }),
      );
      expect(
        preSwapData.netWorkFee?.gasInfos?.map(({ gasInfo }) => gasInfo.payer),
      ).toEqual(['user', 'user']);
    });

    it('never requests a sequence when approval is a separate step', async () => {
      await reviewApprovalSwap({ separate: true });
      expect(mockBatchEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({ gasAccountEnabled: false }),
      );
    });

    it('requires a new confirmation of the combined user fee after sponsorship is lost', async () => {
      const { confirm, state } = await reviewApprovalSwap();
      mockBatchEstimateFee.mockResolvedValue(userPaid);
      await confirm();
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(state().steps[0].status).toBe(ESwapStepStatus.READY);
      expect(state().preSwapData.reviewRequiresConfirmation).toBe(true);
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.56');
      expect(
        state().preSwapData.netWorkFee?.gasInfos?.map(
          ({ gasInfo }) => gasInfo.payer,
        ),
      ).toEqual(['user', 'user']);
      await confirm();
      expect(mockBatchEstimateFee).toHaveBeenLastCalledWith(
        expect.objectContaining({ gasAccountEnabled: false }),
      );
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      for (const [params] of mockSignAndSendTransaction.mock.calls) {
        expect(params).not.toMatchObject({ useDefaultRpc: true });
      }
    });

    it.each([
      ['both fees increase', '100000', '460000', '1.12'],
      ['only approve increases', '60000', '220000', '0.56'],
      ['only swap increases', '40000', '240000', '0.56'],
    ])(
      'returns to review before signing when %s',
      async (_, approve, swap, total) => {
        const { confirm, state } = await reviewApprovalSwap();
        mockBatchEstimateFee.mockResolvedValueOnce(userPaid);
        await confirm();
        mockBatchEstimateFee.mockResolvedValue({
          ...userPaid,
          txFees: [approve, swap].map((gasLimit) => ({
            payer: 'user',
            gas: [{ gasLimit, gasPrice: '2' }],
          })),
        });
        await confirm();
        expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
        expect(state().preSwapData.reviewRequiresConfirmation).toBe(true);
        expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe(total);
        await confirm();
        expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      },
    );

    it.each([
      ['0.801', '0.7', true],
      ['0.808', '0.8', true],
      ['0.808000001', '0.7', false],
      ['0.801', '0.8001', false],
      ['0.801', '0', false],
    ] as const)(
      'checks the reviewed rate against the new suggestion %s and low tier %s',
      async (suggested, low, reuse) => {
        const fees = (gasPrice: string, floor = '0.7') => ({
          common: gasCommon,
          txFees: ['50000', '230000'].map((gasLimit) => ({
            payer: 'user',
            gas: [
              { gasLimit, gasPrice: floor },
              { gasLimit, gasPrice },
            ],
          })),
        });
        mockBatchEstimateFee
          .mockResolvedValueOnce(fees('0.8'))
          .mockResolvedValue(fees(suggested, low));
        const { confirm, state } = await reviewApprovalSwap();
        await confirm();
        if (!reuse) {
          expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
          expect(state().preSwapData.reviewRequiresConfirmation).toBe(true);
          return;
        }
        expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
        for (const [index, fee] of fees('0.8').txFees.entries()) {
          expect(mockUpdateUnsignedTx).toHaveBeenNthCalledWith(
            index + 1,
            expect.objectContaining({
              feeInfo: expect.objectContaining({ gas: fee.gas[1] }),
            }),
          );
        }
      },
    );

    it('checks a higher fee even when the first preview was already self-paid', async () => {
      mockBatchEstimateFee.mockResolvedValueOnce(userPaid);
      const { confirm, state } = await reviewApprovalSwap();
      mockBatchEstimateFee.mockResolvedValue({
        ...userPaid,
        txFees: [
          { payer: 'user', gas: [{ gasLimit: '50000', gasPrice: '3' }] },
          userPaid.txFees[1],
        ],
      });
      await confirm();
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
      expect(state().preSwapData.reviewRequiresConfirmation).toBe(true);
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.61');
      await confirm();
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
    });

    it('blocks even approve when the balance only covers the first fee', async () => {
      const { confirm, state } = await reviewApprovalSwap();
      mockBatchEstimateFee.mockResolvedValue(userPaid);
      mockFetchSwapTokenDetails
        .mockResolvedValueOnce([{ balanceParsed: '100' }])
        .mockResolvedValue([{ balanceParsed: '0.0001' }]);
      await confirm();
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.56');
      expect(state().preSwapData.stepBeforeActionsError).toBe(true);
      expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    });

    it('rechecks the displayed EIP-1559 fee after rejection even when caps are unchanged', async () => {
      const { confirm, state } = await reviewApprovalSwap();
      const estimate = (baseFeePerGas: string) => ({
        common: gasCommon,
        txFees: ['50000', '230000'].map((gasLimit) => ({
          payer: 'user',
          gasEIP1559: [
            {
              gasLimit,
              baseFeePerGas,
              maxPriorityFeePerGas: '1',
              maxFeePerGas: '5',
            },
          ],
        })),
      });
      mockSignAndSendTransaction.mockRejectedValueOnce({ code: 40_213 });
      mockBatchEstimateFee
        .mockResolvedValueOnce(sponsored())
        .mockResolvedValueOnce(estimate('1'))
        .mockResolvedValueOnce(estimate('2'))
        .mockResolvedValueOnce(estimate('1'));
      await confirm();
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.56');
      await confirm();
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.84');
      await confirm();
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(3);
    });

    it('keeps the combined fees visible on an unfunded self-paid preview', async () => {
      mockBatchEstimateFee.mockResolvedValue(userPaid);
      mockFetchSwapTokenDetails
        .mockResolvedValueOnce([{ balanceParsed: '100' }])
        .mockResolvedValue([{ balanceParsed: '0' }]);
      const { preSwapData } = await reviewApprovalSwap();
      expect(preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.56');
      expect(preSwapData.stepBeforeActionsError).toBe(true);
    });

    it('re-estimates both legs as self-paid instead of retrying a rejected approve', async () => {
      const { confirm, state } = await reviewApprovalSwap();
      mockBatchEstimateFee
        .mockResolvedValueOnce(sponsored())
        .mockResolvedValueOnce(userPaid);
      mockSignAndSendTransaction.mockRejectedValueOnce({ code: 40_213 });
      await confirm();
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(mockBatchEstimateFee).toHaveBeenLastCalledWith(
        expect.objectContaining({ gasAccountEnabled: false }),
      );
      expect(state().steps[0].status).toBe(ESwapStepStatus.READY);
      expect(state().preSwapData.reviewRequiresConfirmation).toBe(true);
      expect(state().preSwapData.netWorkFee?.gasFeeFiatValue).toBe('0.56');
      expect(
        state().preSwapData.netWorkFee?.gasInfos?.[1].gasInfo
          .gasAccountSequenceFunded,
      ).toBeUndefined();
    });

    it('does not fall back to separate transactions if repricing a rejected first leg fails', async () => {
      mockBatchEstimateFee.mockResolvedValueOnce(userPaid);
      const { confirm, state } = await reviewApprovalSwap();
      mockBatchEstimateFee
        .mockResolvedValueOnce(sponsored())
        .mockRejectedValueOnce(new Error('network unavailable'));
      mockSignAndSendTransaction.mockRejectedValueOnce({ code: 40_213 });
      await confirm();
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(state().steps[0].status).toBe(ESwapStepStatus.FAILED);
    });

    it.each(['accepted', 'unconfirmed', 'lookupFailed'])(
      'checks an ambiguous approval before continuing (%s)',
      async (outcome) => {
        const log = jest.spyOn(defaultLogger.app.error, 'log');
        const { confirm, state } = await reviewApprovalSwap();
        mockSignAndSendTransaction.mockRejectedValueOnce({ code: 90_219 });
        const accepted = outcome === 'accepted';
        if (outcome === 'lookupFailed') {
          mockResolveAcceptance.mockRejectedValueOnce(new Error('private'));
        }
        if (accepted)
          mockResolveAcceptance.mockResolvedValue({
            status: 'accepted',
            txid: 'approve-tx',
          });
        await confirm();
        expect(mockResolveAcceptance).toHaveBeenCalledWith(
          expect.objectContaining({ uuid: 'approve-id', networkId: 'evm--1' }),
        );
        expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(
          accepted ? 2 : 1,
        );
        if (!accepted) {
          expect(log).toHaveBeenCalledWith(
            `[Swap] approvalAcceptance: ${outcome}`,
          );
          expect(state().steps[0].submitResultUnknown).toBe(true);
          await confirm();
          expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
        }
        log.mockRestore();
      },
    );

    it('stops when an approval timeout resolves to a failed transaction', async () => {
      const { confirm, state } = await reviewApprovalSwap();
      mockSignAndSendTransaction.mockRejectedValueOnce(new Error('timeout'));
      mockResolveAcceptance.mockResolvedValue({
        status: 'accepted',
        txid: 'failed-approve',
        sourceTxFailed: true,
      });
      await confirm();
      expect(mockResolveAcceptance).toHaveBeenCalledTimes(1);
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(state().steps[0]).toMatchObject({
        status: ESwapStepStatus.FAILED,
        canRetry: false,
        txHash: 'failed-approve',
      });
    });

    it('refreshes an expired fee quote once before sending', async () => {
      const { confirm } = await reviewApprovalSwap();
      mockBatchEstimateFee.mockResolvedValueOnce(
        sponsored('2020-01-01T00:00:00Z'),
      );
      await confirm();
      expect(mockBatchEstimateFee).toHaveBeenCalledTimes(3);
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
    });

    it('keeps batch transaction data and amounts out of refresh and fallback logs', async () => {
      const emit = jest.spyOn(defaultLogger.swap.swapEstimateFee, '_emitLog');
      const { confirm } = await reviewApprovalSwap();
      mockBatchEstimateFee
        .mockResolvedValueOnce(sponsored('2020-01-01T00:00:00Z'))
        .mockResolvedValueOnce(sponsored())
        .mockRejectedValueOnce(new Error('private-estimate-error'));
      mockSignAndSendTransaction.mockRejectedValueOnce({ code: 40_213 });
      await confirm();
      expect(emit).toHaveBeenCalledTimes(4);
      for (const [, [payload]] of emit.mock.calls) {
        expect(payload).toMatchObject({ isBatch: true });
        expect(payload).not.toHaveProperty('fromTokenAmount');
        expect(payload).not.toHaveProperty('toTokenAmount');
        expect(payload).not.toHaveProperty('router');
        expect(payload).not.toHaveProperty('encodedTx');
        expect(JSON.stringify(payload)).not.toContain('private-');
      }
      emit.mockRestore();
    });

    it('refreshes both nonces once when the sponsor reports a stale nonce', async () => {
      const { confirm } = await reviewApprovalSwap();
      mockBatchEstimateFee.mockResolvedValueOnce({
        ...userPaid,
        txFees: [
          {
            ...userPaid.txFees[0],
            gasAccountSkipReason: 'sponsor_user_nonce_stale',
          },
          userPaid.txFees[1],
        ],
      });
      mockUpdateUnsignedTx.mockImplementation(
        async ({ unsignedTx, nonceInfo }) => {
          if (!nonceInfo) return unsignedTx;
          return {
            ...unsignedTx,
            nonce: nonceInfo.nonce,
            encodedTx: {
              from: '0x2',
              to: unsignedTx.approveInfo ? '0x4' : '0x5',
              value: '0',
              nonce: nonceInfo.nonce,
            },
          };
        },
      );
      await confirm();
      expect(mockGetNextNonce).toHaveBeenCalledTimes(1);
      expect(mockBatchEstimateFee).toHaveBeenLastCalledWith(
        expect.objectContaining({
          lockedUserNonce: 11,
          encodedTxs: [
            expect.objectContaining({ nonce: 11 }),
            expect.objectContaining({ nonce: 12 }),
          ],
        }),
      );
      expect(mockSignAndSendTransaction).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          unsignedTx: expect.objectContaining({ nonce: 12 }),
        }),
      );
    });

    it.each([
      ['dev mode is off', { enabled: false, settings: {} }],
      [
        'the dev switch turns it off',
        {
          enabled: true,
          settings: { disableSwapGasAccountApproveSequence: true },
        },
      ],
    ])('does not request sponsorship when %s', async (_, devSettings) => {
      mockDevSettings.enabled = devSettings.enabled;
      mockDevSettings.settings = devSettings.settings;

      await reviewApprovalSwap();

      expect(mockBatchEstimateFee).toHaveBeenCalledTimes(1);
      expect(mockBatchEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({ gasAccountEnabled: false }),
      );
    });
  });

  it('starts the EVM nonce read while build-tx is pending', async () => {
    platformEnv.isNative = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    mockFetchBuildTx.mockReset();
    mockPrepareUnsignedTx.mockReset();
    mockEstimateFee.mockReset();
    mockFetchAccountDetails.mockReset();
    mockFetchSwapTokenDetails.mockClear();
    mockGetVaultSettings.mockResolvedValue({});

    let resolveBuild!: (value: IFetchBuildTxResponse) => void;
    let resolveBuildStarted!: () => void;
    const buildStarted = new Promise<void>((resolve) => {
      resolveBuildStarted = resolve;
    });
    mockFetchBuildTx.mockImplementation(() => {
      resolveBuildStarted();
      return new Promise((resolve) => {
        resolveBuild = resolve;
      });
    });
    let resolveNonceStarted!: () => void;
    const nonceStarted = new Promise<void>((resolve) => {
      resolveNonceStarted = resolve;
    });
    mockFetchAccountDetails.mockImplementation(async () => {
      resolveNonceStarted();
      return { nonce: 3 };
    });
    mockPrepareUnsignedTx.mockImplementation(async (params) => ({
      ...params,
      encodedTx: { to: '0x4', value: '0' },
    }));
    let resolveEstimateStarted!: () => void;
    const estimateStarted = new Promise<void>((resolve) => {
      resolveEstimateStarted = resolve;
    });
    let resolveEstimate!: (value: unknown) => void;
    mockEstimateFee.mockImplementation(() => {
      resolveEstimateStarted();
      return new Promise((resolve) => {
        resolveEstimate = resolve;
      });
    });

    const store = createStore();
    store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    store.set(swapStepsAtom(), {
      steps: [],
      quoteResult: quote,
      preSwapData: {
        fromToken,
        toToken,
        fromTokenAmount: quote.fromAmount,
        toTokenAmount: quote.toAmount,
        slippage: 1,
      },
    });
    const Wrapper = ({ children }: { children?: ReactNode }) => (
      <ProviderJotaiContextSwap store={store}>
        {children}
      </ProviderJotaiContextSwap>
    );
    const { result } = renderHook(() => useSwapBuildTx(), { wrapper: Wrapper });

    let balanceReadsBeforeBuild = 0;
    await act(async () => {
      const pending = result.current.preSwapBeforeStepActions(
        quote,
        fromToken,
        toToken,
      );
      await Promise.all([buildStarted, nonceStarted]);
      expect(mockPrepareUnsignedTx).not.toHaveBeenCalled();
      balanceReadsBeforeBuild = mockFetchSwapTokenDetails.mock.calls.length;
      resolveBuild(buildResponse('98'));
      await estimateStarted;
      expect(mockFetchSwapTokenDetails.mock.calls.length).toBeGreaterThan(
        balanceReadsBeforeBuild,
      );
      resolveEstimate({
        common: {
          feeDecimals: 9,
          feeSymbol: 'Gwei',
          nativeDecimals: 18,
          nativeSymbol: 'ETH',
          nativeTokenPrice: 1000,
        },
        gas: [{ gasPrice: '1', gasLimit: '21000' }],
      });
      await pending;
    });

    expect(mockFetchSwapTokenDetails).toHaveBeenCalledTimes(
      balanceReadsBeforeBuild + 1,
    );

    expect(mockPrepareUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        prefetchedOnChainNonce: expect.objectContaining({
          nonce: 3,
          accountId: 'hd-repro--0',
          networkId: 'evm--1',
        }),
      }),
    );
    expect(
      store.get(swapStepsAtom()).preSwapData.stepBeforeActionsError,
    ).toBeUndefined();
  });

  it.each(['approval failure', 'close and reopen the same quote'])(
    'does not let an old build overwrite a later Review after %s',
    async (scenario) => {
      platformEnv.isNative = false;
      globalJotaiStorageReadyHandler.resolveReady(true);
      mockFetchBuildTx.mockReset();
      mockPrepareUnsignedTx.mockReset();
      mockEstimateFee.mockReset();
      mockFetchAccountDetails.mockReset();
      mockFetchAccountDetails.mockResolvedValue({ nonce: 3 });
      mockGetVaultSettings.mockResolvedValue({});

      const quoteA: IFetchQuoteResult = {
        ...quote,
        quoteId: 'quote-A',
        allowanceResult: { allowanceTarget: '0x4', amount: '0' },
      };
      const reopensSameQuote = scenario === 'close and reopen the same quote';
      const quoteB: IFetchQuoteResult = reopensSameQuote
        ? quoteA
        : {
            ...quote,
            quoteId: 'quote-B',
            fromAmount: '0.2',
            toAmount: '240',
          };
      let resolveBuildA!: (value: IFetchBuildTxResponse) => void;
      let resolveBuildAStarted!: () => void;
      const buildAStarted = new Promise<void>((resolve) => {
        resolveBuildAStarted = resolve;
      });
      mockFetchBuildTx
        .mockImplementationOnce(() => {
          resolveBuildAStarted();
          return new Promise((resolve) => {
            resolveBuildA = resolve;
          });
        })
        .mockResolvedValue({
          ...buildResponse('230'),
          orderId: 'order-B',
          result: { ...quoteB, toAmount: '230' },
        });
      let rejectApprovalA!: (reason: Error) => void;
      let resolveApprovalAStarted!: () => void;
      const approvalAStarted = new Promise<void>((resolve) => {
        resolveApprovalAStarted = resolve;
      });
      mockPrepareUnsignedTx.mockImplementation((params) => {
        if (params.approveInfo && !rejectApprovalA) {
          resolveApprovalAStarted();
          return new Promise((_, reject) => {
            rejectApprovalA = reject;
          });
        }
        return Promise.resolve({
          ...params,
          encodedTx: { to: '0x4', value: '0' },
        });
      });
      mockEstimateFee.mockResolvedValue({
        common: {
          feeDecimals: 9,
          feeSymbol: 'Gwei',
          nativeDecimals: 18,
          nativeSymbol: 'ETH',
          nativeTokenPrice: 1000,
        },
        gas: [{ gasPrice: '1', gasLimit: '21000' }],
      });

      const store = createStore();
      store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
      store.set(swapStepsAtom(), {
        steps: [],
        quoteResult: quoteA,
        preSwapData: {
          fromToken,
          toToken,
          fromTokenAmount: quoteA.fromAmount,
          toTokenAmount: quoteA.toAmount,
          slippage: 1,
        },
      });
      const Wrapper = ({ children }: { children?: ReactNode }) => (
        <ProviderJotaiContextSwap store={store}>
          {children}
        </ProviderJotaiContextSwap>
      );
      const { result } = renderHook(() => useSwapBuildTx(), {
        wrapper: Wrapper,
      });

      await act(async () => {
        const pendingA = result.current.preSwapBeforeStepActions(
          quoteA,
          fromToken,
          toToken,
        );
        await Promise.all([approvalAStarted, buildAStarted]);
        if (reopensSameQuote) {
          result.current.invalidateSwapReview();
          store.set(swapStepsAtom(), { steps: [], preSwapData: {} });
        }
        rejectApprovalA(new Error('approval failed'));
        await pendingA;
      });
      if (reopensSameQuote) {
        expect(store.get(swapStepsAtom()).preSwapData).toEqual({});
      } else {
        expect(
          store.get(swapStepsAtom()).preSwapData.stepBeforeActionsError,
        ).toBe(true);
        expect(store.get(swapStepsAtom()).preSwapData.swapBuildLoading).toBe(
          false,
        );
        expect(
          store.get(swapStepsAtom()).preSwapData.estimateNetworkFeeLoading,
        ).toBe(false);
      }

      await act(async () => {
        store.set(swapStepsAtom(), {
          steps: [],
          quoteResult: quoteB,
          preSwapData: {
            fromToken,
            toToken,
            fromTokenAmount: quoteB.fromAmount,
            toTokenAmount: quoteB.toAmount,
            slippage: 1,
          },
        });
      });
      await act(async () => {
        await result.current.preSwapBeforeStepActions(
          quoteB,
          fromToken,
          toToken,
        );
      });
      expect(
        store.get(swapStepsAtom()).preSwapData.swapBuildResultData?.orderId,
      ).toBe('order-B');

      await act(async () => {
        resolveBuildA({
          ...buildResponse('98'),
          orderId: 'order-A',
          result: { ...quoteA, toAmount: '98' },
        });
        await Promise.resolve();
      });
      const currentReview = store.get(swapStepsAtom());
      expect(currentReview.quoteResult).toBe(quoteB);
      expect(currentReview.preSwapData.toTokenAmount).toBe('230');
      expect(currentReview.preSwapData.swapBuildResultData?.orderId).toBe(
        'order-B',
      );
      expect(currentReview.preSwapData.stepBeforeActionsError).toBeUndefined();

      mockNavigateTxConfirm.mockClear();
      await act(async () => {
        result.current.beginSwapReview();
        await result.current.preSwapStepsStart({
          steps: [
            { type: ESwapStepType.SEND_TX, status: ESwapStepStatus.READY },
          ],
          preSwapData: { ...currentReview.preSwapData, shouldFallback: true },
          quoteResult: quoteB,
        });
      });
      expect(mockFetchBuildTx).toHaveBeenCalledTimes(2);
      expect(mockNavigateTxConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          swapInfo: expect.objectContaining({
            swapBuildResData: expect.objectContaining({ orderId: 'order-B' }),
          }),
        }),
      );
    },
  );
});

function renderReview({
  selectedQuote = quote,
  stepType = ESwapStepType.SEND_TX,
  preSwapData,
}: {
  selectedQuote?: IFetchQuoteResult;
  stepType?: ESwapStepType;
  preSwapData?: Partial<ISwapPreSwapData>;
} = {}) {
  mockSelectedQuote = selectedQuote;
  const reviewAnalyticsRef = {
    current: createSwapReviewAnalytics({ reviewSessionId: 'review-session-1' }),
  };
  const store = createStore();
  store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  store.set(swapStepsAtom(), {
    steps: [{ type: stepType, status: ESwapStepStatus.READY }],
    quoteResult: selectedQuote,
    preSwapData: {
      fromToken: selectedQuote.fromTokenInfo,
      toToken: selectedQuote.toTokenInfo,
      fromTokenAmount: selectedQuote.fromAmount,
      toTokenAmount: selectedQuote.toAmount,
      slippage: 1,
      ...preSwapData,
    },
  });
  const Wrapper = ({ children }: { children?: ReactNode }) => (
    <ProviderJotaiContextSwap store={store}>
      {children}
    </ProviderJotaiContextSwap>
  );
  const { result } = renderHook(() => useSwapBuildTx({ reviewAnalyticsRef }), {
    wrapper: Wrapper,
  });
  result.current.beginSwapReview();
  return {
    result,
    store,
    reviewAnalyticsRef,
    async prepare() {
      await act(async () => {
        await result.current.preSwapBeforeStepActions(
          selectedQuote,
          selectedQuote.fromTokenInfo,
          selectedQuote.toTokenInfo,
        );
      });
    },
    async send() {
      await act(async () => {
        await result.current.preSwapStepsStart();
      });
    },
  };
}

describe('Blast separate approval execution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSelectedQuote = quote;
    platformEnv.isNative = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    mockNotificationState = {};
    mockFetchSwapTokenDetails
      .mockReset()
      .mockResolvedValue([{ balanceParsed: '100' }]);
    mockUpdateUnsignedTx
      .mockReset()
      .mockImplementation(async ({ unsignedTx }) => unsignedTx);
    mockPrecheckUnsignedTxs.mockReset().mockResolvedValue(undefined);
    mockSignMessage.mockReset().mockResolvedValue('signature');
    mockFetchBuildTx.mockReset().mockResolvedValue(buildResponse('98'));
    mockPrepareUnsignedTx.mockReset().mockImplementation(async (params) => ({
      ...params,
      encodedTx: params.encodedTx ?? {
        from: '0x0000000000000000000000000000000000000002',
        to: params.approveInfo?.spender ?? params.transfersInfo?.[0]?.to ?? '',
        value: params.approveInfo ? '0' : '100000000000000000',
        data: params.approveInfo ? '0xapprove' : '0xswap',
      },
    }));
    mockEstimateFee.mockReset().mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      gas: [{ gasPrice: '1', gasLimit: '21000' }],
    });
    mockSignAndSendTransaction
      .mockReset()
      .mockImplementation(async (...args) => {
        const { unsignedTx } = args[0] as { unsignedTx: IUnsignedTxPro };
        return {
          txid: unsignedTx.approveInfo ? 'approval-tx' : 'swap-tx',
          rawTx: 'signed-test-tx',
          encodedTx: unsignedTx.encodedTx,
          swapInfo: unsignedTx.swapInfo,
        };
      });
    mockNavigateTxConfirm.mockReset().mockResolvedValue(undefined);
    mockGetVaultSettings.mockReset().mockResolvedValue({});
    mockBatchEstimateFee.mockReset().mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      txFees: [
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
      ],
    });
  });

  it.each([false, true])(
    'independently estimates the swap after approval (estimate fails: %s)',
    async (estimateFails) => {
      const blastQuote: IFetchQuoteResult = {
        ...quote,
        fromTokenInfo: {
          ...fromToken,
          networkId: 'evm--81457',
          isNative: false,
          contractAddress: '0x0000000000000000000000000000000000000004',
          symbol: 'USDB',
        },
        toTokenInfo: { ...fromToken, networkId: 'evm--81457' },
        allowanceResult: {
          allowanceTarget: '0x0000000000000000000000000000000000000005',
          amount: '0',
        },
        gasLimit: 345_600,
      };
      const reviewState = buildSwapReviewState({
        accountId: 'hd-repro--0',
        networkId: blastQuote.fromTokenInfo.networkId,
        batchApproveAndSwapEnabled: true,
        fromToken: blastQuote.fromTokenInfo,
        toToken: blastQuote.toTokenInfo,
        fromTokenAmount: blastQuote.fromAmount,
        toTokenAmount: blastQuote.toAmount,
        quoteResult: blastQuote,
        swapType: ESwapTabSwitchType.SWAP,
        supportPreBuild: false,
        slippage: 1,
        texts: {
          wrap: 'Wrap',
          approveAndSwap: 'Approve and swap',
          approveAndSign: 'Approve and sign',
          revokeApprove: 'Revoke approval',
          approveToken: 'Approve',
          approveTokenWithTarget: 'Approve USDB',
          signAndSubmit: 'Sign and submit',
          sign: 'Sign',
          confirmSwap: 'Confirm swap',
          swap: 'Swap',
        },
      });
      const review = renderReview({ selectedQuote: blastQuote });
      act(() => review.store.set(swapStepsAtom(), reviewState));

      await review.send();

      expect(review.store.get(swapStepsAtom()).steps[0].status).toBe(
        ESwapStepStatus.PENDING,
      );
      expect(mockFetchBuildTx).not.toHaveBeenCalled();
      expect(mockEstimateFee).toHaveBeenCalledTimes(1);
      expect(mockEstimateFee).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkId: 'evm--81457',
          encodedTx: expect.objectContaining({ data: '0xapprove' }),
        }),
      );
      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
      expect(
        mockSignAndSendTransaction.mock.calls[0][0].unsignedTx.approveInfo,
      ).toBeDefined();

      // The review UI advances this step after the matching approval succeeds.
      act(() => {
        review.store.set(swapStepsAtom(), (state) => ({
          ...state,
          steps: state.steps.map((step, index) =>
            index === 0 ? { ...step, status: ESwapStepStatus.SUCCESS } : step,
          ),
        }));
      });
      mockFetchBuildTx.mockResolvedValue({
        ...buildResponse('98'),
        result: { ...blastQuote, allowanceResult: undefined },
      });
      if (estimateFails) {
        mockEstimateFee.mockRejectedValueOnce(
          new Error('allowance not effective'),
        );
      } else {
        mockEstimateFee.mockResolvedValueOnce({
          common: { feeDecimals: 9, nativeDecimals: 18, nativeSymbol: 'ETH' },
          gas: [{ gasPrice: '2', gasLimit: '500000' }],
        });
      }

      await review.send();

      expect(mockFetchBuildTx).toHaveBeenCalled();
      expect(mockBatchEstimateFee).not.toHaveBeenCalled();
      expect(mockEstimateFee).toHaveBeenCalledTimes(2);
      expect(mockEstimateFee).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkId: 'evm--81457',
          encodedTx: expect.objectContaining({ data: '0xswap' }),
        }),
      );
      if (estimateFails) {
        expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
        expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
      } else {
        expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
        expect(mockUpdateUnsignedTx).toHaveBeenLastCalledWith(
          expect.objectContaining({
            feeInfo: expect.objectContaining({
              gas: { gasPrice: '2', gasLimit: '500000' },
            }),
          }),
        );
      }
    },
  );
});

describe('useSwapBuildTx Review analytics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNative = false;
    globalJotaiStorageReadyHandler.resolveReady(true);
    mockNotificationState = {};
    mockFetchSwapTokenDetails
      .mockReset()
      .mockResolvedValue([{ balanceParsed: '100' }]);
    mockUpdateUnsignedTx
      .mockReset()
      .mockImplementation(async ({ unsignedTx }) => unsignedTx);
    mockPrecheckUnsignedTxs.mockReset().mockResolvedValue(undefined);
    mockSignMessage.mockReset().mockResolvedValue('signature');
    mockFetchBuildTx.mockReset().mockResolvedValue(buildResponse('98'));
    mockPrepareUnsignedTx.mockReset().mockImplementation(async (params) => ({
      ...params,
      encodedTx: params.encodedTx ?? {
        from: '0x0000000000000000000000000000000000000002',
        to: params.approveInfo?.spender ?? params.transfersInfo?.[0]?.to ?? '',
        value: params.approveInfo ? '0' : '100000000000000000',
        data: params.approveInfo ? '0xapprove' : '0xswap',
      },
    }));
    mockEstimateFee.mockReset().mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      gas: [{ gasPrice: '1', gasLimit: '21000' }],
    });
    mockSignAndSendTransaction
      .mockReset()
      .mockImplementation(async (...args) => {
        const { unsignedTx } = args[0] as { unsignedTx: IUnsignedTxPro };
        return {
          txid: unsignedTx.approveInfo ? 'approval-tx' : 'swap-tx',
          rawTx: 'signed-test-tx',
          encodedTx: unsignedTx.encodedTx,
          swapInfo: unsignedTx.swapInfo,
        };
      });
    mockNavigateTxConfirm.mockReset().mockResolvedValue(undefined);
    mockGetVaultSettings.mockReset().mockResolvedValue({});
    mockBatchEstimateFee.mockReset().mockResolvedValue({
      common: {
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 1000,
      },
      txFees: [
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
        { gas: [{ gasPrice: '1', gasLimit: '21000' }] },
      ],
    });
  });

  it.each([undefined, [], [{ amount: '98' }]])(
    'retains the route fallback in create-order telemetry for build routes %j',
    async (routesData) => {
      const selectedQuote = { ...quote, routesData: [{ amount: '120' }] };
      const response = buildResponse('98');
      response.result.routesData = routesData;
      mockFetchBuildTx.mockResolvedValueOnce(response);
      const review = renderReview({ selectedQuote });
      await review.prepare();
      expect(mockLogCreateOrder).toHaveBeenCalledTimes(1);
      expect(mockLogCreateOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          status: ESwapEventAPIStatus.SUCCESS,
          router: JSON.stringify(
            routesData?.length ? routesData : selectedQuote.routesData,
          ),
        }),
      );
      expect(mockPrepareUnsignedTx).toHaveBeenCalledTimes(1);
      expect(mockEstimateFee).toHaveBeenCalledTimes(1);
    },
  );

  it('preserves empty routes when neither response nor quote supplies a route', async () => {
    const response = buildResponse('98');
    response.result.routesData = [];
    mockFetchBuildTx.mockResolvedValueOnce(response);
    await renderReview().prepare();
    expect(mockLogCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ router: '[]' }),
    );
  });

  it('reports an empty build response without changing the subsequent preparation path', async () => {
    mockFetchBuildTx.mockResolvedValueOnce(undefined);
    const prepareError = new Error('Missing transaction input');
    mockPrepareUnsignedTx.mockImplementationOnce(async (params) => {
      expect(params.encodedTx).toBeUndefined();
      expect(params.transfersInfo).toBeUndefined();
      throw prepareError;
    });
    const review = renderReview();
    const analytics = review.reviewAnalyticsRef.current;
    analytics.open({
      quoteId: quote.quoteId,
      swapProvider: quote.info.provider,
      swapType: 'Bridge',
      sourceChain: fromToken.networkId,
      receivedChain: toToken.networkId,
      sourceTokenSymbol: fromToken.symbol,
      receivedTokenSymbol: toToken.symbol,
      createFrom: 'swapPage',
      walletType: 'hd',
      supportPreBuild: true,
      needApprove: false,
    });
    const preparation = analytics.beginPreparation();
    await act(async () => {
      await review.result.current.preSwapBeforeStepActions(
        quote,
        fromToken,
        toToken,
        preparation,
      );
    });
    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockPrepareUnsignedTx).toHaveBeenCalledTimes(1);
    expect(mockFetchBuildTx.mock.invocationCallOrder[0]).toBeLessThan(
      mockPrepareUnsignedTx.mock.invocationCallOrder[0],
    );
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    expect(
      review.store.get(swapStepsAtom()).preSwapData.stepBeforeActionsError,
    ).toBe(true);
    expect(preparation?.failedStage).toBe('buildTx');
    expect(mockLogCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockLogCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        status: ESwapEventAPIStatus.FAIL,
        message: 'Empty build response',
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        isPreBuild: true,
      }),
    );
  });

  it('prepares and sends successfully when create-order logging throws', async () => {
    mockLogCreateOrder.mockImplementationOnce(() => {
      throw new OneKeyLocalError('Telemetry unavailable');
    });
    const review = renderReview();

    await review.prepare();
    await review.send();

    expect(mockLogCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockPrepareUnsignedTx).toHaveBeenCalled();
    expect(mockEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(review.store.get(swapStepsAtom()).steps[0]).toEqual(
      expect.objectContaining({
        status: ESwapStepStatus.PENDING,
        txHash: 'swap-tx',
      }),
    );
    expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
  });

  it('releases a Recent trades pick made after the cached build when it is sent', async () => {
    const review = renderReview();
    await review.prepare();
    await act(async () => {
      review.store.set(swapRecentTokenPairSelectionAtom(), {
        fromToken: quote.fromTokenInfo,
        toToken: quote.toTokenInfo,
      });
    });
    await review.send();

    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(
      review.store.get(swapRecentTokenPairSelectionAtom()),
    ).toBeUndefined();
  });

  it('reports one send success when confirming a cached build and gas estimate', async () => {
    const review = renderReview();
    await review.prepare();

    expect(mockLogCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        orderId: 'review-repro-98',
        isPreBuild: true,
      }),
    );
    expect(mockLogEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        orderId: 'review-repro-98',
        status: ESwapEventAPIStatus.SUCCESS,
      }),
    );
    await review.send();

    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockLogCreateOrder).toHaveBeenCalledTimes(1);
    expect(mockLogEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockLogSendTx).toHaveBeenCalledTimes(1);
    expect(mockLogSendTx).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        orderId: 'review-repro-98',
        status: ESwapEventAPIStatus.SUCCESS,
      }),
    );
    expect(review.store.get(swapStepsAtom()).steps[0]).toEqual(
      expect.objectContaining({
        status: ESwapStepStatus.PENDING,
        txHash: 'swap-tx',
      }),
    );
  });

  it('records zero build time for a cached build while estimating fees again', async () => {
    const review = renderReview();
    await review.prepare();
    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockEstimateFee).toHaveBeenCalledTimes(1);

    review.reviewAnalyticsRef.current.open({
      quoteId: quote.quoteId,
      swapProvider: quote.info.provider,
      swapType: 'swap',
      sourceChain: fromToken.networkId,
      receivedChain: toToken.networkId,
      sourceTokenSymbol: fromToken.symbol,
      receivedTokenSymbol: toToken.symbol,
      createFrom: 'swapPage',
      walletType: 'hd',
      supportPreBuild: true,
      needApprove: false,
    });
    const preparation = review.reviewAnalyticsRef.current.beginPreparation();
    expect(preparation).toBeDefined();

    await act(async () => {
      await review.result.current.preSwapBeforeStepActions(
        quote,
        fromToken,
        toToken,
        preparation,
      );
    });

    expect(mockFetchBuildTx).toHaveBeenCalledTimes(1);
    expect(mockLogCreateOrder).toHaveBeenCalledTimes(1);
    expect(preparation?.timings.buildTxMs).toBe(0);
    expect(mockEstimateFee).toHaveBeenCalledTimes(2);
    expect(mockLogEstimateFee).toHaveBeenCalledTimes(2);
    expect(preparation?.timings.estimateFeeMs).toBeDefined();
    expect(
      review.store.get(swapStepsAtom()).preSwapData.stepBeforeActionsError,
    ).toBeUndefined();
  });

  it('keeps a successful estimate successful when the subsequent signature is rejected', async () => {
    mockSignAndSendTransaction.mockRejectedValueOnce(
      new Error('signature rejected'),
    );
    const review = renderReview();
    await review.send();

    expect(mockEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockLogEstimateFee).toHaveBeenCalledTimes(1);
    expect(mockLogEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({ status: ESwapEventAPIStatus.SUCCESS }),
    );
    expect(mockLogSendTx).toHaveBeenCalledTimes(1);
    expect(mockLogSendTx).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        orderId: 'review-repro-98',
        status: ESwapEventAPIStatus.FAIL,
      }),
    );
    expect(getSwapErrorMessage(mockLogSendTx.mock.calls[0][0].error)).toBe(
      'Transaction rejected',
    );
    expect(mockLogCreateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ isPreBuild: false }),
    );
    expect(review.store.get(swapStepsAtom()).steps[0].status).toBe(
      ESwapStepStatus.FAILED,
    );
    expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'reports only the swap send failure after approval with batch estimation %s',
    async (supportBatchEstimateFee) => {
      mockGetVaultSettings.mockResolvedValue({
        supportBatchEstimateFee: { 'evm--1': supportBatchEstimateFee },
      });
      const approvalQuote: IFetchQuoteResult = {
        ...quote,
        fromTokenInfo: {
          ...fromToken,
          isNative: false,
          contractAddress: '0x0000000000000000000000000000000000000004',
          symbol: 'TEST',
        },
        allowanceResult: {
          allowanceTarget: '0x0000000000000000000000000000000000000005',
          amount: '0',
        },
      };
      mockFetchBuildTx.mockResolvedValue({
        ...buildResponse('98'),
        result: { ...approvalQuote, toAmount: '98' },
      });
      mockSignAndSendTransaction.mockImplementation(async ({ unsignedTx }) => {
        if (!unsignedTx.approveInfo)
          throw new OneKeyLocalError('swap RPC failed');
        return {
          txid: 'approval-tx',
          rawTx: 'signed-approval',
          encodedTx: unsignedTx.encodedTx,
        };
      });
      const review = renderReview({
        selectedQuote: approvalQuote,
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
      });
      await review.send();

      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      expect(
        mockSignAndSendTransaction.mock.calls[0][0].unsignedTx.approveInfo,
      ).toBeDefined();
      expect(
        mockSignAndSendTransaction.mock.calls[1][0].unsignedTx.swapInfo,
      ).toBeDefined();
      expect(mockLogSendTx).toHaveBeenCalledTimes(1);
      expect(mockLogSendTx).toHaveBeenCalledWith(
        expect.objectContaining({
          status: ESwapEventAPIStatus.FAIL,
          reviewSessionId: 'review-session-1',
          quoteId: quote.quoteId,
        }),
      );
      expect(getSwapErrorMessage(mockLogSendTx.mock.calls[0][0].error)).toBe(
        'Network error',
      );
      expect(mockLogEstimateFee.mock.calls).toEqual(
        supportBatchEstimateFee
          ? [
              [
                expect.objectContaining({
                  status: ESwapEventAPIStatus.SUCCESS,
                  isBatch: true,
                  reviewSessionId: 'review-session-1',
                  quoteId: quote.quoteId,
                }),
              ],
            ]
          : [],
      );
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      scenario: 'password prompt cancellation',
      error: new PasswordPromptDialogCancel(),
    },
    { scenario: 'serialized device cancellation', error: { code: 803 } },
    {
      scenario: 'wallet rejection',
      error: new Error('User rejected the request'),
    },
  ])(
    'does not report the new sequential swap failure event for $scenario',
    async ({ error }) => {
      const approvalQuote: IFetchQuoteResult = {
        ...quote,
        fromTokenInfo: {
          ...fromToken,
          isNative: false,
          contractAddress: '0x0000000000000000000000000000000000000004',
          symbol: 'TEST',
        },
        allowanceResult: {
          allowanceTarget: '0x0000000000000000000000000000000000000005',
          amount: '0',
        },
      };
      mockFetchBuildTx.mockResolvedValue({
        ...buildResponse('98'),
        result: { ...approvalQuote, toAmount: '98' },
      });
      mockSignAndSendTransaction.mockImplementation(async ({ unsignedTx }) => {
        if (!unsignedTx.approveInfo) throw error;
        return {
          txid: 'approval-tx',
          rawTx: 'signed-approval',
          encodedTx: unsignedTx.encodedTx,
        };
      });
      const review = renderReview({
        selectedQuote: approvalQuote,
        stepType: ESwapStepType.BATCH_APPROVE_SWAP,
      });
      await review.send();

      expect(mockSignAndSendTransaction).toHaveBeenCalledTimes(2);
      expect(
        mockSignAndSendTransaction.mock.calls[0][0].unsignedTx.approveInfo,
      ).toBeDefined();
      expect(
        mockSignAndSendTransaction.mock.calls[1][0].unsignedTx.swapInfo,
      ).toBeDefined();
      expect(mockEstimateFee).toHaveBeenCalledTimes(1);
      expect(mockLogEstimateFee).not.toHaveBeenCalled();
      expect(mockLogSendTx).not.toHaveBeenCalled();
      expect(mockNavigateTxConfirm).not.toHaveBeenCalled();
      expect(review.store.get(swapStepsAtom()).steps[0].status).toBe(
        ESwapStepStatus.FAILED,
      );
    },
  );

  it('keeps the original session when the current Review changes during build and send', async () => {
    const review = renderReview();
    mockFetchBuildTx.mockImplementationOnce(async () => {
      review.reviewAnalyticsRef.current = createSwapReviewAnalytics({
        reviewSessionId: 'replacement-review-session',
      });
      return buildResponse('98');
    });
    await review.send();

    for (const logger of [
      mockLogCreateOrder,
      mockLogEstimateFee,
      mockLogSendTx,
    ]) {
      expect(logger).toHaveBeenCalledTimes(1);
      expect(logger).toHaveBeenCalledWith(
        expect.objectContaining({
          reviewSessionId: 'review-session-1',
          quoteId: quote.quoteId,
          orderId: 'review-repro-98',
          status: ESwapEventAPIStatus.SUCCESS,
        }),
      );
    }
    expect(
      mockSignAndSendTransaction.mock.calls[0][0].unsignedTx.swapInfo,
    ).toEqual(
      expect.objectContaining({
        reviewAnalyticsContext: expect.objectContaining({
          reviewSessionId: 'review-session-1',
          quoteId: quote.quoteId,
        }),
      }),
    );
  });

  it('releases a Recent trades pick when a fallback sends an approval first', async () => {
    const review = renderReview({ preSwapData: { shouldFallback: true } });
    await act(async () => {
      review.store.set(swapRecentTokenPairSelectionAtom(), {
        fromToken: quote.fromTokenInfo,
        toToken: quote.toTokenInfo,
      });
    });
    await review.send();
    const fallback = mockNavigateTxConfirm.mock.calls[0][0];
    const decodedTx = {
      totalFeeInNative: '0.000021',
      totalFeeFiatValue: '0.021',
    } as ISendTxOnSuccessData['decodedTx'];
    await act(async () => {
      fallback.onSuccess?.([
        {
          signedTx: { txid: 'approval-tx', rawTx: '', encodedTx: {} },
          decodedTx,
        },
        {
          signedTx: {
            txid: 'fallback-swap-tx',
            rawTx: '',
            encodedTx: {},
            swapInfo: fallback.swapInfo,
          },
          decodedTx,
        },
      ]);
    });
    expect(
      review.store.get(swapRecentTokenPairSelectionAtom()),
    ).toBeUndefined();
  });

  it('logs the actual swap from a late fallback callback with an approval first', async () => {
    const review = renderReview({ preSwapData: { shouldFallback: true } });
    await review.send();
    expect(mockNavigateTxConfirm).toHaveBeenCalledTimes(1);
    expect(mockLogSendTx).not.toHaveBeenCalled();
    const fallback = mockNavigateTxConfirm.mock.calls[0][0];
    review.reviewAnalyticsRef.current = createSwapReviewAnalytics({
      reviewSessionId: 'replacement-review-session',
    });
    const decodedTx = {
      totalFeeInNative: '0.000021',
      totalFeeFiatValue: '0.021',
    } as ISendTxOnSuccessData['decodedTx'];
    await act(async () => {
      fallback.onSuccess?.([
        {
          signedTx: {
            txid: 'approval-tx',
            rawTx: 'approval-raw-tx',
            encodedTx: {},
          },
          decodedTx,
        },
        {
          signedTx: {
            txid: 'fallback-swap-tx',
            rawTx: 'swap-raw-tx',
            encodedTx: {},
            swapInfo: fallback.swapInfo,
          },
          decodedTx,
        },
      ]);
    });

    expect(mockSignAndSendTransaction).not.toHaveBeenCalled();
    expect(mockLogSendTx).toHaveBeenCalledTimes(1);
    expect(mockLogSendTx).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewSessionId: 'review-session-1',
        quoteId: quote.quoteId,
        orderId: 'review-repro-98',
        status: ESwapEventAPIStatus.SUCCESS,
      }),
    );
  });
});
