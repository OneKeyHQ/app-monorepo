import type { ReactNode } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useNavigation, useRoute } from '@react-navigation/native';
import { BigNumber } from 'bignumber.js';
import { useIntl } from 'react-intl';
import { InputAccessoryView } from 'react-native';

import type {
  IPageNavigationProp,
  ISelectItem,
  useInTabDialog,
} from '@onekeyhq/components';
import {
  Button,
  DashText,
  Dialog,
  Haptics,
  Icon,
  IconButton,
  Image,
  NavBackButton,
  Page,
  Popover,
  Select,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  Tooltip,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { PageHeader } from '@onekeyhq/components/src/layouts/Page/PageHeader';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  AutoSizeAmountInput,
  type IAutoSizeAmountInputRef,
} from '@onekeyhq/kit/src/components/AmountInput/AutoSizeAmountInput';
import {
  AmountKeypadKeys,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { blockIfWalletLocalSecretEnvelopeUnavailable } from '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions';
import {
  blockIfKeylessSunset,
  isAccountIdDeactivatedBotWallet,
} from '@onekeyhq/kit/src/utils/botWalletAccountUtils';
import { showBotWalletDeactivatedWarningDialog } from '@onekeyhq/kit/src/utils/botWalletWarningDialog';
import { validateAmountInput } from '@onekeyhq/kit/src/utils/validateAmountInput';
import type { IDBIndexedAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { resolvePerpsDepositSelectedToken } from '@onekeyhq/kit-bg/src/services/ServiceWebviewPerp/utils/depositTokenListUtils';
import type {
  IPerpsActiveAccountAtom,
  IPerpsDepositToken,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  perpsActiveAccountAtom,
  usePerpsAbstractionModeAtom,
  usePerpsAccountLoadingInfoAtom,
  usePerpsActiveAccountAtom,
  usePerpsComputedAccountValueAtom,
  usePerpsCustomSettingsAtom,
  usePerpsDepositTokensAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { dismissKeyboardWithDelay } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { TPerpDepositErrorStage } from '@onekeyhq/shared/src/logger/scopes/perp/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { EModalReceiveRoutes } from '@onekeyhq/shared/src/routes/receive';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { getSafeErrorIdentifiers } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import {
  HYPERLIQUID_DEPOSIT_ADDRESS,
  MIN_DEPOSIT_AMOUNT,
  MIN_WITHDRAW_AMOUNT,
  USDC_TOKEN_INFO,
  USDC_WITHDRAW_DESTINATIONS,
  USDC_WITHDRAW_GAS_RESERVE,
  getUsdcWithdrawDestination,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IUsdcWithdrawDestinationId,
  IUsdcWithdrawFeeQuote,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IPerpsTradeAnalyticsContext } from '@onekeyhq/shared/types/hyperliquid/types';
import { swapDefaultSetTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  ESwapTxHistoryStatus,
  type ISwapNativeTokenConfig,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import usePerpDeposit from '../../../hooks/usePerpDeposit';
import { isPerpsDirectDepositToken } from '../../../hooks/usePerpDepositUtils';
import { usePerpsAmountKeypad } from '../../../hooks/usePerpsAmountKeypad';
import {
  notePerpsDepositPreparing,
  usePerpsDepositInFlight,
} from '../../../hooks/usePerpsDepositInFlight';
import {
  blockPerpsDeposit,
  getPerpsDepositConfirmGuards,
} from '../../../hooks/useShowDepositWithdrawModal';
import { PerpsAccountSelectorProviderMirror } from '../../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../../PerpsProviderMirror';
import { getPerpDepositErrorCode } from '../../../utils/perpDepositAnalytics';
import { resolvePerpsDepositReceiveAccountId } from '../../../utils/perpsDepositReceiveAccount';
import { preloadPerpsDepositSelectTokenModal } from '../../../utils/preloadPerpsDepositSelectTokenModal';
import {
  PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS,
  usePerpDialogButtonSize,
} from '../../PerpDialogLayout';
import { PerpsDepositGuard } from '../../TradingGuardWrapper';
import { InputAccessoryDoneButton } from '../inputs/TradingFormInput';

import {
  MIN_DIRECT_DEPOSIT_USDC,
  arePerpsDepositSelectedTokenRefreshFieldsEqual,
  getPerpsDepositMinimumCheck,
  getPerpsDepositTokenDisplayList,
  getPerpsDepositTokensIdentityKey,
  getPerpsDepositTokensWithDefaultFallback,
  meetsDirectDepositMinimum,
  mergePerpsDepositTokensPreservingOrder,
  shouldPreservePerpsDepositSelectedToken,
  shouldShowPerpsDepositTokenSkeleton,
} from './depositTokenDisplayUtils';
import { DepositTokenSelectionContent } from './DepositTokenSelectionContent';
import {
  usePerpsAmountInput,
  usePerpsDepositQuoteAmount,
} from './usePerpsAmountInput';
import { useUsdcWithdrawRouting } from './useUsdcWithdrawRouting';
import { useWithdrawRetry } from './useWithdrawRetry';
import { getWithdrawFeeState } from './withdrawFeeDisplayUtils';

import type { RouteProp } from '@react-navigation/native';
import type { IntlShape } from 'react-intl';

export type IPerpsDepositWithdrawActionType = 'deposit' | 'withdraw';

const DEPOSIT_WITHDRAW_INPUT_ACCESSORY_VIEW_ID =
  'perp-deposit-withdraw-accessory-view';
const PERP_DESKTOP_DEPOSIT_WITHDRAW_DIALOG_HEIGHT = 560;
const PERP_DESKTOP_DEPOSIT_AMOUNT_INPUT_BLOCK_HEIGHT = 220;
const PERP_ANDROID_DEPOSIT_AMOUNT_INPUT_BLOCK_HEIGHT = 176;
const PERP_DESKTOP_DEPOSIT_SELECT_TOKEN_LIST_HEIGHT = 430;
const PERP_NATIVE_DEPOSIT_WITHDRAW_ESTIMATED_CONTENT_HEIGHT = 300;
const LIFI_FALLBACK_LOGO = require('@onekeyhq/kit/assets/perps/lifi-logo.png');

// Public CCTP fees only. The background service scopes reserves by address.
const withdrawFeeQuoteCache: Partial<
  Record<IUsdcWithdrawDestinationId, IUsdcWithdrawFeeQuote>
> = {};

function hasPositivePerpsDepositTokenAmount(tokenAmount?: string) {
  if (!tokenAmount) {
    return false;
  }
  const amountBN = new BigNumber(tokenAmount);
  return !amountBN.isNaN() && amountBN.gt(0);
}

function shouldWaitForPerpsDepositQuoteDebounce({
  selectedAction,
  isArbitrumUsdcToken,
  canQuoteDepositAmount,
  tokenAmount,
  debouncedTokenAmount,
}: {
  selectedAction: IPerpsDepositWithdrawActionType;
  isArbitrumUsdcToken: boolean;
  canQuoteDepositAmount: boolean;
  tokenAmount: string;
  debouncedTokenAmount: string;
}) {
  return (
    selectedAction === 'deposit' &&
    !isArbitrumUsdcToken &&
    canQuoteDepositAmount &&
    hasPositivePerpsDepositTokenAmount(tokenAmount) &&
    tokenAmount !== debouncedTokenAmount
  );
}

function getPerpsDepositMinAmountTextColor(
  selectedAction: IPerpsDepositWithdrawActionType,
) {
  return selectedAction === 'deposit' ? '$textCritical' : '$textSubdued';
}

interface IDepositWithdrawParams extends IPerpsTradeAnalyticsContext {
  actionType: IPerpsDepositWithdrawActionType;
}

interface IDepositWithdrawContentProps {
  params: IDepositWithdrawParams;
  selectedAccount: IPerpsActiveAccountAtom;
  // Calls `onStay` when the form stays open because another page covers it.
  onClose?: (onStay?: () => void) => void;
  isMobile?: boolean;
  hideDesktopTitle?: boolean;
}

// Perps is USD-denominated; always show dollar sign regardless of system fiat setting
const PERPS_CURRENCY_SYMBOL = '$';

function getDepositWithdrawAmountInputMinHeight(isMobile?: boolean) {
  if (!isMobile) {
    return PERP_DESKTOP_DEPOSIT_AMOUNT_INPUT_BLOCK_HEIGHT;
  }
  if (platformEnv.isNativeAndroid) {
    return PERP_ANDROID_DEPOSIT_AMOUNT_INPUT_BLOCK_HEIGHT;
  }
  return undefined;
}

function getDepositWithdrawTitle(
  actionType: IPerpsDepositWithdrawActionType,
  intl: IntlShape,
) {
  return intl.formatMessage({
    id:
      actionType === 'deposit'
        ? ETranslations.perp_trade_deposit
        : ETranslations.perp_trade_withdraw,
  });
}

function usePerpsAccountResult(selectedAccount: IPerpsActiveAccountAtom) {
  const { serviceAccount } = backgroundApiProxy;

  const { result: accountResult } = usePromiseResult(async () => {
    const isOtherAccount = accountUtils.isOthersAccount({
      accountId: selectedAccount.accountId ?? '',
    });
    let indexedAccount: IDBIndexedAccount | undefined;
    let account: INetworkAccount | undefined;
    const wallet = await serviceAccount.getWalletSafe({
      walletId: accountUtils.getWalletIdFromAccountId({
        accountId: selectedAccount.accountId ?? '',
      }),
    });
    if (isOtherAccount && selectedAccount.accountId) {
      account = await serviceAccount.getAccount({
        accountId: selectedAccount.accountId,
        networkId: PERPS_NETWORK_ID,
      });
    } else if (selectedAccount.indexedAccountId) {
      indexedAccount = await serviceAccount.getIndexedAccount({
        id: selectedAccount.indexedAccountId,
      });
    }

    return { wallet, account, indexedAccount, isOtherAccount };
  }, [
    selectedAccount.indexedAccountId,
    selectedAccount.accountId,
    serviceAccount,
  ]);

  return accountResult;
}

// The send page's "Estimated received" block: the dashed label unfolds its
// note under the figure
function DepositEstimateBlock({
  title,
  note,
  after,
  children,
}: {
  title: string;
  note: ReactNode;
  after: ReactNode;
  children: ReactNode;
}) {
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  return (
    <YStack>
      <XStack
        alignSelf="flex-start"
        zIndex={1}
        role="button"
        aria-expanded={isNoteOpen}
        hitSlop={{ top: 8, bottom: 16, left: 8, right: 8 }}
        pressStyle={{ opacity: 0.6 }}
        onPress={() => setIsNoteOpen((open) => !open)}
      >
        <DashText
          size="$bodyMd"
          color="$textSubdued"
          dashColor="$textSubdued"
          dashThickness={0.5}
        >
          {title}
        </DashText>
      </XStack>
      {children}
      {isNoteOpen ? (
        <SizableText mt="$3" size="$bodySm" color="$textSubdued">
          {note}
        </SizableText>
      ) : null}
      {after}
    </YStack>
  );
}

function DepositWithdrawContent(props: IDepositWithdrawContentProps) {
  const form = <DepositWithdrawForm {...props} />;
  if (props.params.actionType === 'withdraw') return form;
  return (
    <PerpsDepositGuard selectedAccount={props.selectedAccount}>
      {form}
    </PerpsDepositGuard>
  );
}

function DepositWithdrawForm({
  params,
  selectedAccount,
  onClose,
  isMobile,
  hideDesktopTitle,
}: IDepositWithdrawContentProps) {
  const intl = useIntl();
  const dialogButtonSize = usePerpDialogButtonSize();
  const { gtMd } = useMedia();
  const selectedAction = params.actionType;
  const tradingUiMode = params.tradingUiMode ?? 'pro';
  const [computedValue] = usePerpsComputedAccountValueAtom();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const [perpsAccountLoading] = usePerpsAccountLoadingInfoAtom();
  const [, setPerpsCustomSettings] = usePerpsCustomSettingsAtom();
  const [mode] = usePerpsAbstractionModeAtom();
  const withdrawable = computedValue?.availableUsdc ?? '';
  const [depositInputUnit, setDepositInputUnit] = useState<'token' | 'usd'>(
    'usd',
  );
  const submittingRef = useRef(false);
  const [isOwnSubmitting, setIsSubmitting] = useState(false);
  const isDepositInFlight =
    usePerpsDepositInFlight(selectedAccount.accountAddress) &&
    selectedAction === 'deposit';
  const isSubmitting = isOwnSubmitting || isDepositInFlight;
  const [showMinAmountError, setShowMinAmountError] = useState(false);
  const [
    {
      tokens,
      defaultTokens,
      currentPerpsDepositSelectedToken,
      depositTokenListOwnerKey,
      depositTokenListRevision,
      depositTokenListSource,
    },
    setPerpsDepositTokensAtom,
  ] = usePerpsDepositTokensAtom();

  const currentDepositTokenIdentity = useMemo(
    () =>
      currentPerpsDepositSelectedToken
        ? `${currentPerpsDepositSelectedToken.networkId ?? ''}::${
            currentPerpsDepositSelectedToken.contractAddress ??
            currentPerpsDepositSelectedToken.symbol ??
            ''
          }`
        : undefined,
    [currentPerpsDepositSelectedToken],
  );
  // An external wallet can change addresses without changing its account ID.
  const withdrawAmountScope =
    selectedAction === 'withdraw'
      ? [
          'withdraw',
          selectedAccount.accountId,
          selectedAccount.accountAddress?.toLowerCase(),
        ].join(':')
      : undefined;
  const {
    amount,
    setAmount,
    setDepositShortcutAmount,
    source: amountSource,
    tokenAmount,
    tokenAmountBN: unroundedTokenAmountBN,
    convertedAmount,
  } = usePerpsAmountInput({
    unit: selectedAction === 'deposit' ? depositInputUnit : 'token',
    tokenPrice: currentPerpsDepositSelectedToken?.price,
    tokenDecimals: currentPerpsDepositSelectedToken?.decimals,
    resetKey: withdrawAmountScope ?? currentDepositTokenIdentity,
  });

  const resetWithdrawAmount = useCallback(() => {
    setAmount('');
    setShowMinAmountError(false);
  }, [setAmount]);
  const {
    withdrawRoute,
    isWithdrawRouteReady,
    hasWithdrawRouteFetchFailed,
    withdrawDestinationId,
    withdrawDestinations,
    setRouteResult,
    refreshWithdrawRoute,
    retryWithdrawRoute,
  } = useUsdcWithdrawRouting({
    enabled: selectedAction === 'withdraw',
    isSubmitting,
    onRoutingChange: resetWithdrawAmount,
  });
  const [desktopDepositPage, setDesktopDepositPage] = useState<
    'form' | 'selectToken'
  >('form');
  const amountInputRef = useRef<IAutoSizeAmountInputRef>(null);
  const selectedWithdrawDestination = useMemo(
    () =>
      getUsdcWithdrawDestination(withdrawDestinationId) ??
      USDC_WITHDRAW_DESTINATIONS[3],
    [withdrawDestinationId],
  );
  const needsCctpFee =
    selectedAction === 'withdraw' &&
    selectedWithdrawDestination.transferType === 'cctp' &&
    withdrawRoute === 'cctp';
  const {
    result: feeResult,
    run: refreshWithdrawFee,
    setResult: setFeeResult,
  } = usePromiseResult(
    async () => {
      if (!needsCctpFee) return undefined;
      const quote = await backgroundApiProxy.serviceHyperliquidExchange
        .getUsdcWithdrawFee({ destinationId: withdrawDestinationId })
        .catch(() => undefined);
      return { destinationId: withdrawDestinationId, quote };
    },
    [needsCctpFee, withdrawDestinationId],
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      overrideIsFocused: (focused) => focused && needsCctpFee,
    },
  );
  const currentFee =
    needsCctpFee && feeResult?.destinationId === withdrawDestinationId
      ? feeResult
      : undefined;
  useEffect(() => {
    if (
      currentFee?.quote &&
      !currentFee.quote.components.some((item) => item.isEstimate)
    ) {
      withdrawFeeQuoteCache[currentFee.destinationId] = currentFee.quote;
    }
  }, [currentFee]);
  const shouldReserveWithdrawGas =
    selectedWithdrawDestination.transferType === 'hyperEvm' ||
    withdrawRoute === 'cctp';
  const needsWithdrawReserve =
    selectedAction === 'withdraw' && shouldReserveWithdrawGas;
  const {
    result: reserveResult,
    setResult: setReserveResult,
    isLoading: isCheckingWithdrawReserve,
    run: refreshWithdrawReserve,
  } = usePromiseResult(
    async () => {
      if (
        !needsWithdrawReserve ||
        !selectedAccount.accountId ||
        !selectedAccount.accountAddress
      ) {
        return undefined;
      }
      const reserve = await backgroundApiProxy.serviceHyperliquidExchange
        .getUsdcWithdrawReserve({ userAccountId: selectedAccount.accountId })
        .catch(() => undefined);
      return {
        accountId: selectedAccount.accountId,
        address: selectedAccount.accountAddress.toLowerCase(),
        reserve,
      };
    },
    [
      needsWithdrawReserve,
      selectedAccount.accountId,
      selectedAccount.accountAddress,
    ],
    {
      watchLoading: true,
      undefinedResultIfError: true,
      overrideIsFocused: (isFocused) => isFocused && needsWithdrawReserve,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    },
  );
  const currentReserve =
    reserveResult?.accountId === selectedAccount.accountId &&
    reserveResult?.address === selectedAccount.accountAddress?.toLowerCase()
      ? reserveResult
      : undefined;
  const withdrawReserve = currentReserve?.reserve;
  const hasWithdrawAccountChanged =
    selectedAction === 'withdraw' &&
    (activeAccount.accountId !== selectedAccount.accountId ||
      activeAccount.accountAddress?.toLowerCase() !==
        selectedAccount.accountAddress?.toLowerCase());
  // The displayed balance follows the active account; its reserve must match.
  const matchedWithdrawReserve =
    !hasWithdrawAccountChanged &&
    withdrawReserve?.accountAddress.toLowerCase() ===
      selectedAccount.accountAddress?.toLowerCase()
      ? withdrawReserve
      : undefined;
  const {
    feeText: withdrawFeeText,
    ready: feeReady,
    cctpFee,
    feeConfirmed,
  } = getWithdrawFeeState({
    destination: selectedWithdrawDestination,
    route: withdrawRoute,
    routeReady: isWithdrawRouteReady,
    quote: currentFee?.quote,
    cachedQuote: withdrawFeeQuoteCache[withdrawDestinationId],
    reserve: matchedWithdrawReserve,
  });
  // A missing mode can hide the entire spot balance, so recover it even
  // when there is no amount the user could enter to trigger submission.
  const modeAddress =
    selectedAction === 'withdraw' &&
    !hasWithdrawAccountChanged &&
    (!mode?.mode ||
      mode.source === 'cache' ||
      mode.accountAddress?.toLowerCase() !==
        selectedAccount.accountAddress?.toLowerCase())
      ? selectedAccount.accountAddress
      : undefined;
  const { result: failedModeAddress, run: refreshMode } = usePromiseResult(
    async () => {
      if (!modeAddress) return undefined;
      const confirmed = await backgroundApiProxy.serviceHyperliquid
        .fetchUserAbstraction(modeAddress)
        .catch((error: unknown) => {
          const { errorName, errorCode } = getSafeErrorIdentifiers(error);
          defaultLogger.app.error.log(
            `Perps withdrawal mode refresh failed (${errorName ?? errorCode ?? 'unknown'})`,
          );
          return undefined;
        });
      return confirmed ? undefined : modeAddress;
    },
    [modeAddress],
    { revalidateOnReconnect: Boolean(modeAddress) },
  );
  const modeFailed = Boolean(modeAddress && failedModeAddress === modeAddress);
  const isWithdrawDestinationReady =
    feeReady && !hasWithdrawAccountChanged && !modeAddress;
  const hasWithdrawReserveFetchFailed =
    needsWithdrawReserve &&
    Boolean(currentReserve) &&
    !hasWithdrawAccountChanged &&
    isCheckingWithdrawReserve === false &&
    (!matchedWithdrawReserve || matchedWithdrawReserve.isEstimate);
  const routeFailed =
    selectedWithdrawDestination.transferType === 'cctp' &&
    hasWithdrawRouteFetchFailed;
  const feeFailed = Boolean(currentFee && !feeConfirmed);
  const cachedDepositTokens = useMemo(
    () => getPerpsDepositTokenDisplayList(tokens),
    [tokens],
  );
  const defaultTokenIdentitiesKey = useMemo(
    () => getPerpsDepositTokensIdentityKey(defaultTokens),
    [defaultTokens],
  );
  const defaultTokensRef = useRef(defaultTokens);
  defaultTokensRef.current = defaultTokens;
  const currentPerpsDepositSelectedTokenRef = useRef<
    IPerpsDepositToken | undefined
  >(currentPerpsDepositSelectedToken);
  const previousDepositTokenIdentityRef = useRef<string | undefined>(undefined);
  const depositTokenRequestKey = useMemo(
    () =>
      [
        selectedAccount.accountId ?? '',
        selectedAccount.indexedAccountId ?? '',
        selectedAccount.accountAddress ?? '',
      ].join('::'),
    [
      selectedAccount.accountAddress,
      selectedAccount.accountId,
      selectedAccount.indexedAccountId,
    ],
  );
  const depositTokenRequestKeyRef = useRef(depositTokenRequestKey);
  depositTokenRequestKeyRef.current = depositTokenRequestKey;
  const depositTokenListOwnerKeyRef = useRef<string | undefined>(undefined);
  const lastSyncedDepositTokenListRevisionRef = useRef<number | undefined>(
    undefined,
  );

  const [depositTokensWithPrice, setDepositTokensWithPrice] = useState<
    IPerpsDepositToken[]
  >([]);
  const depositTokensWithPriceRef = useRef<IPerpsDepositToken[]>([]);
  depositTokensWithPriceRef.current = depositTokensWithPrice;
  const [hasLoadedDepositTokenBalances, setHasLoadedDepositTokenBalances] =
    useState(false);
  const [nativeTokenConfigs, setNativeTokenConfigs] = useState<
    ISwapNativeTokenConfig[]
  >([]);
  const hyperliquidActions = useHyperliquidActions();
  const { withdraw } = hyperliquidActions.current;
  const navigation = useAppNavigation();
  const perpModalNavigation =
    useNavigation<IPageNavigationProp<IModalPerpParamList>>();

  const accountResult = usePerpsAccountResult(selectedAccount);

  const checkDepositWalletNotBackedUp = useCallback(async () => {
    const walletId =
      accountResult?.wallet?.id ??
      (selectedAccount.accountId
        ? accountUtils.getWalletIdFromAccountId({
            accountId: selectedAccount.accountId,
          })
        : undefined);
    if (!walletId) return false;

    return backgroundApiProxy.serviceAccount.checkIsWalletNotBackedUp({
      walletId,
    });
  }, [accountResult?.wallet?.id, selectedAccount.accountId]);

  const handleBuyPress = useCallback(async () => {
    if (await blockPerpsDeposit(selectedAccount)) return;
    if (!currentPerpsDepositSelectedToken || !accountResult) {
      return;
    }

    await dismissKeyboardWithDelay();
    if (
      await blockIfWalletLocalSecretEnvelopeUnavailable({
        walletId: accountResult.wallet?.id,
        accountId: selectedAccount.accountId ?? undefined,
      })
    ) {
      return;
    }
    if (await checkDepositWalletNotBackedUp()) {
      return;
    }

    defaultLogger.wallet.walletActions.buyOnLowBalance({
      source: 'perp',
      networkId: currentPerpsDepositSelectedToken.networkId ?? '',
      tokenSymbol: currentPerpsDepositSelectedToken.symbol ?? '',
      tokenAddress: currentPerpsDepositSelectedToken.contractAddress ?? '',
      walletType: accountResult.wallet?.type ?? '',
    });

    const tokenNetworkId = currentPerpsDepositSelectedToken.networkId ?? '';
    // Pair a cross-chain deposit token (e.g. on Solana) with the account of
    // its own network instead of the EVM Perps account (OK-62522).
    const receiveAccountId = await resolvePerpsDepositReceiveAccountId({
      selectedAccountId: selectedAccount.accountId,
      indexedAccountId: selectedAccount.indexedAccountId,
      tokenNetworkId,
      deps: {
        getGlobalDeriveTypeOfNetwork: (query) =>
          backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(query),
        getNetworkAccount: (query) =>
          backgroundApiProxy.serviceAccount.getNetworkAccount(query),
      },
    });

    const navParams = {
      accountId: receiveAccountId,
      networkId: tokenNetworkId,
      walletId: accountResult.wallet?.id ?? '',
      indexedAccountId: selectedAccount.indexedAccountId,
      showSwapEntry: true,
      token: {
        networkId: currentPerpsDepositSelectedToken.networkId ?? '',
        address: currentPerpsDepositSelectedToken.contractAddress ?? '',
        name: currentPerpsDepositSelectedToken.name ?? '',
        symbol: currentPerpsDepositSelectedToken.symbol ?? '',
        decimals: currentPerpsDepositSelectedToken.decimals,
        logoURI: currentPerpsDepositSelectedToken.logoURI,
        isNative: currentPerpsDepositSelectedToken.isNative,
      },
    };

    if (await blockPerpsDeposit(selectedAccount)) return;
    if (await blockIfKeylessSunset(navParams)) return;
    navigation.pushModal(EModalRoutes.ReceiveModal, {
      screen: EModalReceiveRoutes.ReceiveSelector,
      params: navParams,
    });
  }, [
    navigation,
    currentPerpsDepositSelectedToken,
    selectedAccount,
    accountResult,
    checkDepositWalletNotBackedUp,
  ]);

  const checkAccountSupport = useMemo(() => {
    const isWatchingAccount = accountUtils.isWatchingAccount({
      accountId: selectedAccount.accountId || '',
    });
    return !isWatchingAccount;
  }, [selectedAccount.accountId]);

  const syncDepositTokenBalances = useCallback(
    async ({
      depositTokens,
      requestKey,
      preserveCurrentOrder,
    }: {
      depositTokens: IPerpsDepositToken[];
      requestKey: string;
      preserveCurrentOrder?: boolean;
    }) => {
      const tokensToSync = preserveCurrentOrder
        ? mergePerpsDepositTokensPreservingOrder({
            currentTokens: depositTokensWithPriceRef.current,
            nextTokens: depositTokens,
          })
        : depositTokens;
      const nativeTokenNetworkIds = Array.from(
        new Set(
          tokensToSync
            .filter((token) => token.isNative)
            .map((token) => token.networkId),
        ),
      );
      const nativeTokenConfigsRes = (
        await Promise.all(
          nativeTokenNetworkIds.map((networkId) =>
            backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
              networkId,
            }),
          ),
        )
      ).filter((item): item is ISwapNativeTokenConfig => Boolean(item));
      if (depositTokenRequestKeyRef.current !== requestKey) {
        return false;
      }
      setNativeTokenConfigs(nativeTokenConfigsRes);
      setDepositTokensWithPrice(tokensToSync);
      setHasLoadedDepositTokenBalances(true);
      return true;
    },
    [],
  );

  const { isLoading: balanceLoading } = usePromiseResult(
    async () => {
      const requestKey = depositTokenRequestKey;
      const requestDefaultTokenIdentitiesKey = defaultTokenIdentitiesKey;
      if (
        !selectedAccount.accountId ||
        !selectedAccount.accountAddress ||
        !checkAccountSupport
      ) {
        depositTokenListOwnerKeyRef.current = undefined;
        setHasLoadedDepositTokenBalances(true);
        return [];
      }
      try {
        const {
          isStale,
          ownerKey,
          tokens: depositTokens,
        } = await backgroundApiProxy.serviceWebviewPerp.fetchPerpsDepositTokensFromWalletTokenList(
          {
            accountId: selectedAccount.accountId ?? '',
            indexedAccountId: selectedAccount.indexedAccountId ?? undefined,
          },
        );
        if (
          isStale ||
          depositTokenRequestKeyRef.current !== requestKey ||
          getPerpsDepositTokensIdentityKey(defaultTokensRef.current) !==
            requestDefaultTokenIdentitiesKey
        ) {
          return [];
        }
        depositTokenListOwnerKeyRef.current = ownerKey;
        const displayDepositTokens = getPerpsDepositTokensWithDefaultFallback({
          walletTokens: depositTokens,
          defaultTokens: defaultTokensRef.current,
        });
        const didSync = await syncDepositTokenBalances({
          depositTokens: displayDepositTokens,
          requestKey,
          preserveCurrentOrder: depositTokensWithPriceRef.current.length > 0,
        });
        if (!didSync) {
          return [];
        }
        return displayDepositTokens;
      } catch (error) {
        if (depositTokenRequestKeyRef.current !== requestKey) {
          return [];
        }
        console.error(
          '[DepositWithdrawModal] Failed to fetch tokens balance:',
          error,
        );
        setDepositTokensWithPrice([]);
        setHasLoadedDepositTokenBalances(true);
        setPerpsDepositTokensAtom((prev) => ({
          ...prev,
          currentPerpsDepositSelectedToken: undefined,
        }));
        return [];
      }
    },
    [
      selectedAccount.accountId,
      selectedAccount.accountAddress,
      selectedAccount.indexedAccountId,
      depositTokenRequestKey,
      checkAccountSupport,
      defaultTokenIdentitiesKey,
      setPerpsDepositTokensAtom,
      syncDepositTokenBalances,
    ],
    {
      watchLoading: true,
      checkIsMounted: true,
      revalidateOnFocus: true,
    },
  );

  const silentlyRefreshDepositTokenBalances = useCallback(async () => {
    const requestKey = depositTokenRequestKey;
    if (
      !selectedAccount.accountId ||
      !selectedAccount.accountAddress ||
      !checkAccountSupport
    ) {
      return;
    }

    try {
      const {
        isStale,
        ownerKey,
        tokens: depositTokens,
      } = await backgroundApiProxy.serviceWebviewPerp.fetchPerpsDepositTokensFromWalletTokenList(
        {
          accountId: selectedAccount.accountId,
          indexedAccountId: selectedAccount.indexedAccountId ?? undefined,
          forceRefresh: true,
        },
      );
      if (isStale || depositTokenRequestKeyRef.current !== requestKey) {
        return;
      }
      depositTokenListOwnerKeyRef.current = ownerKey;
      await syncDepositTokenBalances({
        depositTokens: getPerpsDepositTokensWithDefaultFallback({
          walletTokens: depositTokens,
          defaultTokens,
        }),
        requestKey,
        preserveCurrentOrder: true,
      });
    } catch (error) {
      if (depositTokenRequestKeyRef.current !== requestKey) {
        return;
      }
      console.error(
        '[DepositWithdrawModal] Failed to silently refresh tokens balance:',
        error,
      );
    }
  }, [
    selectedAccount.accountId,
    selectedAccount.accountAddress,
    selectedAccount.indexedAccountId,
    depositTokenRequestKey,
    checkAccountSupport,
    defaultTokens,
    syncDepositTokenBalances,
  ]);

  useEffect(() => {
    if (
      !checkAccountSupport ||
      !depositTokenListOwnerKey ||
      depositTokenListOwnerKey !== depositTokenListOwnerKeyRef.current ||
      depositTokenListRevision === undefined ||
      depositTokenListRevision === lastSyncedDepositTokenListRevisionRef.current
    ) {
      return;
    }

    lastSyncedDepositTokenListRevisionRef.current = depositTokenListRevision;
    void syncDepositTokenBalances({
      depositTokens: getPerpsDepositTokensWithDefaultFallback({
        walletTokens: cachedDepositTokens,
        defaultTokens,
      }),
      requestKey: depositTokenRequestKeyRef.current,
      preserveCurrentOrder: depositTokensWithPriceRef.current.length > 0,
    });
  }, [
    cachedDepositTokens,
    checkAccountSupport,
    defaultTokens,
    depositTokenListOwnerKey,
    depositTokenListRevision,
    syncDepositTokenBalances,
  ]);

  useEffect(() => {
    depositTokenListOwnerKeyRef.current = undefined;
    lastSyncedDepositTokenListRevisionRef.current = undefined;
    setDepositTokensWithPrice([]);
    setNativeTokenConfigs([]);
    setHasLoadedDepositTokenBalances(false);
  }, [
    selectedAccount.accountId,
    selectedAccount.accountAddress,
    selectedAccount.indexedAccountId,
    checkAccountSupport,
  ]);

  const { normalizeTxConfirm } = useSignatureConfirm({
    accountId: selectedAccount.accountId || '',
    networkId: currentPerpsDepositSelectedToken?.networkId || '',
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      amountInputRef.current?.focus();
    }, 300);

    return () => clearTimeout(timer);
  }, [selectedAction]);

  useEffect(() => {
    currentPerpsDepositSelectedTokenRef.current =
      currentPerpsDepositSelectedToken;
  }, [currentDepositTokenIdentity, currentPerpsDepositSelectedToken]);

  useEffect(() => {
    if (selectedAction !== 'deposit') {
      previousDepositTokenIdentityRef.current = undefined;
      return;
    }
    const previousTokenIdentity = previousDepositTokenIdentityRef.current;
    previousDepositTokenIdentityRef.current = currentDepositTokenIdentity;

    if (
      previousTokenIdentity &&
      currentDepositTokenIdentity &&
      previousTokenIdentity !== currentDepositTokenIdentity
    ) {
      setAmount('');
      setDepositInputUnit('usd');
      setShowMinAmountError(false);
    }
  }, [currentDepositTokenIdentity, selectedAction, setAmount]);

  useEffect(() => {
    if (depositTokensWithPrice.length === 0) return;

    const previousToken = currentPerpsDepositSelectedTokenRef.current;
    const selectedToken = resolvePerpsDepositSelectedToken({
      tokens: depositTokensWithPrice,
      currentToken: previousToken,
      defaultTokens,
      preserveCurrentToken: shouldPreservePerpsDepositSelectedToken({
        depositTokenListSource,
        currentToken: previousToken,
        tokens: depositTokensWithPrice,
      }),
    });
    if (selectedToken) {
      setPerpsDepositTokensAtom((prev) => {
        const currentToken = prev.currentPerpsDepositSelectedToken;
        if (
          arePerpsDepositSelectedTokenRefreshFieldsEqual({
            currentToken,
            nextToken: selectedToken,
          })
        ) {
          return prev;
        }
        return equalTokenNoCaseSensitive({
          token1: currentToken,
          token2: selectedToken,
        })
          ? {
              ...prev,
              currentPerpsDepositSelectedToken: {
                ...currentToken,
                networkId: selectedToken.networkId,
                contractAddress: selectedToken.contractAddress,
                name: selectedToken.name,
                symbol: selectedToken.symbol,
                decimals: selectedToken.decimals,
                networkLogoURI: selectedToken.networkLogoURI,
                logoURI: selectedToken.logoURI,
                isNative: selectedToken.isNative,
                balanceParsed: selectedToken.balanceParsed,
                fiatValue: selectedToken.fiatValue,
                price: selectedToken.price,
              },
            }
          : {
              ...prev,
              currentPerpsDepositSelectedToken: selectedToken,
            };
      });
    }
  }, [
    defaultTokens,
    depositTokensWithPrice,
    depositTokenListSource,
    setPerpsDepositTokensAtom,
  ]);

  const availableBalance = useMemo(() => {
    const rawBalance =
      selectedAction === 'withdraw'
        ? withdrawable || '0'
        : (currentPerpsDepositSelectedToken?.balanceParsed ?? '0');
    const balanceFormatted = numberFormat(rawBalance, { formatter: 'balance' });
    const displayBalance =
      selectedAction === 'withdraw'
        ? `${balanceFormatted} ${USDC_TOKEN_INFO.symbol}`
        : `${balanceFormatted} ${
            currentPerpsDepositSelectedToken?.symbol ?? ''
          }`;
    return {
      balance: rawBalance,
      displayBalance,
    };
  }, [
    selectedAction,
    withdrawable,
    currentPerpsDepositSelectedToken?.balanceParsed,
    currentPerpsDepositSelectedToken?.symbol,
  ]);
  const hasCachedWithdrawableValue = withdrawable !== '';
  const shouldShowWithdrawableSkeleton =
    perpsAccountLoading?.selectAccountLoading && !hasCachedWithdrawableValue;

  const amountBN = useMemo(() => new BigNumber(amount || '0'), [amount]);

  const tokenPriceBN = useMemo(
    () => new BigNumber(currentPerpsDepositSelectedToken?.price || '0'),
    [currentPerpsDepositSelectedToken?.price],
  );

  const isUsdInput = selectedAction === 'deposit' && depositInputUnit === 'usd';
  const shouldUseNativeAmountKeypad = platformEnv.isNative;
  const canEditAmount =
    !isSubmitting && (selectedAction === 'withdraw' || checkAccountSupport);
  const amountDecimals =
    selectedAction === 'withdraw'
      ? USDC_TOKEN_INFO.decimals
      : currentPerpsDepositSelectedToken?.decimals;

  const convertedDisplayValue =
    selectedAction === 'deposit' && amountBN.gt(0) && tokenPriceBN.gt(0)
      ? convertedAmount
      : '';

  const availableBalanceBN = useMemo(
    () => new BigNumber(availableBalance.balance || '0'),
    [availableBalance.balance],
  );

  // Direct USDC balance checks must use the same truncated quantity as confirmation.
  const tokenAmountBN = useMemo(
    () =>
      isPerpsDirectDepositToken(currentPerpsDepositSelectedToken)
        ? new BigNumber(tokenAmount || '0')
        : unroundedTokenAmountBN,
    [currentPerpsDepositSelectedToken, tokenAmount, unroundedTokenAmountBN],
  );

  const maximumWithdrawAmountBN = useMemo(() => {
    const maximum = shouldReserveWithdrawGas
      ? availableBalanceBN.minus(
          matchedWithdrawReserve?.reserve ?? USDC_WITHDRAW_GAS_RESERVE,
        )
      : availableBalanceBN;
    return BigNumber.maximum(maximum, 0).decimalPlaces(
      USDC_TOKEN_INFO.decimals,
      BigNumber.ROUND_DOWN,
    );
  }, [
    availableBalanceBN,
    shouldReserveWithdrawGas,
    matchedWithdrawReserve?.reserve,
  ]);

  const depositMinimum = useMemo(
    () =>
      getPerpsDepositMinimumCheck({
        inputAmount: amountSource.amount,
        isUsdInput: amountSource.unit === 'usd',
        token: currentPerpsDepositSelectedToken,
        tokenAmount,
      }),
    [amountSource, currentPerpsDepositSelectedToken, tokenAmount],
  );

  const minimumWithdrawAmountBN = useMemo(() => {
    const configuredMinimum = new BigNumber(MIN_WITHDRAW_AMOUNT);
    if (!cctpFee) {
      return configuredMinimum;
    }
    const amountAboveFee = new BigNumber(cctpFee).plus('0.000001');
    return BigNumber.maximum(configuredMinimum, amountAboveFee);
  }, [cctpFee]);
  const minimumWithdrawAmountText = minimumWithdrawAmountBN.toFixed();

  const isValidAmount = useMemo(() => {
    if (amountBN.isNaN() || amountBN.lte(0)) return false;

    const hasActiveAmount = !!amount;
    const isBelowDepositMin =
      selectedAction === 'deposit' && hasActiveAmount && !depositMinimum.value;
    const isBelowWithdrawMin =
      selectedAction === 'withdraw' &&
      hasActiveAmount &&
      amountBN.lt(minimumWithdrawAmountBN);

    if (selectedAction === 'deposit') {
      return tokenAmountBN.lte(availableBalanceBN) && !isBelowDepositMin;
    }

    if (selectedAction === 'withdraw') {
      return amountBN.lte(maximumWithdrawAmountBN) && !isBelowWithdrawMin;
    }

    return true;
  }, [
    amount,
    amountBN,
    tokenAmountBN,
    availableBalanceBN,
    selectedAction,
    depositMinimum.value,
    maximumWithdrawAmountBN,
    minimumWithdrawAmountBN,
  ]);

  const errorMessage = useMemo(() => {
    if (!amount) return '';

    if (amountBN.isNaN() || amountBN.lte(0)) {
      return '';
    }

    if (selectedAction === 'deposit') {
      if (showMinAmountError && !depositMinimum.value) {
        return intl.formatMessage(
          { id: ETranslations.perp_mini_deposit },
          {
            num: depositMinimum.minFromTokenAmount,
            token: currentPerpsDepositSelectedToken?.symbol ?? '-',
          },
        );
      }
    }

    if (selectedAction === 'withdraw') {
      if (showMinAmountError && amountBN.lt(minimumWithdrawAmountBN)) {
        return intl.formatMessage(
          { id: ETranslations.perp_mini_withdraw },
          { num: minimumWithdrawAmountText, token: 'USDC' },
        );
      }
    }

    return '';
  }, [
    amount,
    amountBN,
    selectedAction,
    showMinAmountError,
    depositMinimum.value,
    depositMinimum.minFromTokenAmount,
    intl,
    currentPerpsDepositSelectedToken?.symbol,
    minimumWithdrawAmountBN,
    minimumWithdrawAmountText,
  ]);

  const depositQuoteAmountDebounced = usePerpsDepositQuoteAmount(
    tokenAmount,
    currentDepositTokenIdentity,
  );
  const shouldEnableDepositQuote =
    selectedAction === 'deposit' && checkAccountSupport;
  const selectedActionForDepositQuote: IPerpsDepositWithdrawActionType =
    shouldEnableDepositQuote ? selectedAction : 'withdraw';

  const {
    perpDepositQuote,
    perpDepositQuoteLoading,
    buildPerpDepositTx,
    multipleStepText,
    isArbitrumUsdcToken,
    shouldApprove,
    shouldResetApprove,
    checkRefreshQuote,
    perpDepositQuoteAction,
    invalidateDepositQuote,
    buildPerpsDepositInfo,
  } = usePerpDeposit(
    shouldEnableDepositQuote ? depositQuoteAmountDebounced : amount,
    selectedActionForDepositQuote,
    selectedAccount.indexedAccountId ?? '',
    selectedAccount.accountId ?? '',
    shouldEnableDepositQuote ? currentPerpsDepositSelectedToken : undefined,
    shouldEnableDepositQuote && depositMinimum.value,
    undefined,
    tradingUiMode,
  );

  const isDepositQuotePendingDebounce = useMemo(
    () =>
      shouldWaitForPerpsDepositQuoteDebounce({
        selectedAction: selectedActionForDepositQuote,
        isArbitrumUsdcToken,
        canQuoteDepositAmount: shouldEnableDepositQuote && depositMinimum.value,
        tokenAmount,
        debouncedTokenAmount: depositQuoteAmountDebounced,
      }),
    [
      depositMinimum.value,
      depositQuoteAmountDebounced,
      isArbitrumUsdcToken,
      selectedActionForDepositQuote,
      shouldEnableDepositQuote,
      tokenAmount,
    ],
  );

  const isDepositQuoteLoading = useMemo(
    () => perpDepositQuoteLoading || isDepositQuotePendingDebounce,
    [isDepositQuotePendingDebounce, perpDepositQuoteLoading],
  );

  // The quote effect starts after the debounce ends. Keep the button in its
  // fetching state across that commit, before a retry is actually available.
  const [wasDebouncingQuote, setWasDebouncingQuote] = useState(false);
  useEffect(() => {
    setWasDebouncingQuote(isDepositQuotePendingDebounce);
  }, [isDepositQuotePendingDebounce]);
  const isDepositButtonQuoting =
    isDepositQuoteLoading || (wasDebouncingQuote && checkRefreshQuote);

  const shouldRefreshDepositQuote = useMemo(
    () =>
      shouldEnableDepositQuote &&
      (checkRefreshQuote || isDepositQuotePendingDebounce),
    [
      checkRefreshQuote,
      isDepositQuotePendingDebounce,
      shouldEnableDepositQuote,
    ],
  );
  const shouldShowDepositQuoteRefresh =
    shouldEnableDepositQuote && !isArbitrumUsdcToken;
  const canSwitchDepositInputUnit =
    shouldEnableDepositQuote && tokenPriceBN.gt(0);

  const inputDecimals = isUsdInput ? 2 : (amountDecimals ?? 6);
  const handleAmountChange = useCallback(
    (value: string) => {
      if (!validateAmountInput(value, inputDecimals)) {
        return false;
      }
      setAmount(value);
      return true;
    },
    [inputDecimals, setAmount],
  );

  const acceptKeypadAmount = useCallback(
    (next: string) => {
      if (handleAmountChange(next)) return true;
      Haptics.warning();
      return false;
    },
    [handleAmountChange],
  );
  const amountKeypad = usePerpsAmountKeypad(
    amount,
    acceptKeypadAmount,
    Boolean(shouldUseNativeAmountKeypad && canEditAmount),
    inputDecimals,
    withdrawAmountScope ??
      `deposit:${currentDepositTokenIdentity ?? ''}:${depositInputUnit}`,
  );
  // A key pressed during an account switch may not have reached the field yet.
  const resetEditor = amountKeypad.inputProps.editor?.reset;
  useLayoutEffect(
    () => (withdrawAmountScope ? resetEditor : undefined),
    [resetEditor, withdrawAmountScope],
  );
  const handleAmountBlur = useCallback(() => {
    if (amount && !amountBN.isNaN() && amountBN.gt(0)) {
      if (selectedAction === 'deposit' && !depositMinimum.value) {
        setShowMinAmountError(true);
      } else if (
        selectedAction === 'withdraw' &&
        amountBN.lt(minimumWithdrawAmountBN)
      ) {
        setShowMinAmountError(true);
      }
    }
  }, [
    amount,
    amountBN,
    depositMinimum.value,
    minimumWithdrawAmountBN,
    selectedAction,
  ]);

  const checkNativeTokenGasToast = useCallback(
    (
      isNative?: boolean,
      tokenNetworkId?: string,
      tokenBalance?: string,
      tokenSymbol?: string,
      tokenDecimals?: number,
    ) => {
      let maxAmount = new BigNumber(tokenBalance || 0);
      if (isNative) {
        const reserveGas = nativeTokenConfigs.find(
          (item) => item.networkId === tokenNetworkId,
        )?.reserveGas;
        if (reserveGas) {
          maxAmount = BigNumber.max(
            0,
            maxAmount.minus(new BigNumber(reserveGas)),
          ).decimalPlaces(tokenDecimals ?? 6, BigNumber.ROUND_DOWN);
        }
        let reserveGasFormatted: string | undefined | number = reserveGas;
        if (reserveGas) {
          reserveGasFormatted = numberFormat(reserveGas.toString(), {
            formatter: 'balance',
            formatterOptions: {
              tokenSymbol,
            },
          });
        }
        const message = intl.formatMessage(
          {
            id: reserveGasFormatted
              ? ETranslations.swap_native_token_max_tip_already
              : ETranslations.swap_native_token_max_tip,
          },
          {
            num_token: reserveGasFormatted,
          },
        );
        Toast.message({
          title: message,
        });
      }
      return maxAmount;
    },
    [nativeTokenConfigs, intl],
  );

  const handleToggleInputUnit = useCallback(() => {
    if (!canSwitchDepositInputUnit) return;
    setDepositInputUnit((unit) => (unit === 'token' ? 'usd' : 'token'));
  }, [canSwitchDepositInputUnit]);

  const handleMaxPress = useCallback(
    (token?: IPerpsDepositToken) => {
      if (selectedAction === 'deposit') {
        if (!token) return;
        const maxAmount = checkNativeTokenGasToast(
          token.isNative,
          token.networkId,
          token.balanceParsed,
          token.symbol,
          token.decimals,
        );
        setDepositShortcutAmount(maxAmount, token);
        return;
      }
      if (!isWithdrawDestinationReady) return;
      setAmount(maximumWithdrawAmountBN.toFixed());
    },
    [
      checkNativeTokenGasToast,
      selectedAction,
      setDepositShortcutAmount,
      maximumWithdrawAmountBN,
      isWithdrawDestinationReady,
      setAmount,
    ],
  );

  useEffect(() => {
    if (!amount || amountBN.isNaN() || amountBN.lte(0)) {
      setShowMinAmountError(false);
      return;
    }

    if (selectedAction === 'deposit') {
      setShowMinAmountError(!depositMinimum.value);
      return;
    }

    if (selectedAction === 'withdraw') {
      setShowMinAmountError(amountBN.lt(minimumWithdrawAmountBN));
      return;
    }

    setShowMinAmountError(false);
  }, [
    amount,
    amountBN,
    depositMinimum.value,
    minimumWithdrawAmountBN,
    selectedAction,
  ]);

  const validateAmountBeforeSubmit = useCallback(() => {
    if (amountBN.isNaN() || amountBN.lte(0)) {
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.dexmarket_enter_amount }),
      });
      return false;
    }

    const balanceCheckBN =
      selectedAction === 'deposit' ? tokenAmountBN : amountBN;
    const maximumAmountBN =
      selectedAction === 'deposit'
        ? availableBalanceBN
        : maximumWithdrawAmountBN;
    if (balanceCheckBN.gt(maximumAmountBN)) {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.earn_insufficient_balance,
        }),
      });
      return false;
    }

    if (selectedAction === 'deposit' && !depositMinimum.value) {
      setShowMinAmountError(true);
      const message = intl.formatMessage(
        { id: ETranslations.perp_mini_deposit },
        {
          num: depositMinimum.minFromTokenAmount,
          token: currentPerpsDepositSelectedToken?.symbol ?? '-',
        },
      );
      Toast.error({ title: message });
      return false;
    }

    if (selectedAction === 'withdraw' && amountBN.lt(minimumWithdrawAmountBN)) {
      setShowMinAmountError(true);
      const message = intl.formatMessage(
        { id: ETranslations.perp_mini_withdraw },
        { num: minimumWithdrawAmountText, token: 'USDC' },
      );
      Toast.error({ title: message });
      return false;
    }

    if (showMinAmountError) {
      setShowMinAmountError(false);
    }

    return true;
  }, [
    amountBN,
    tokenAmountBN,
    availableBalanceBN,
    depositMinimum.minFromTokenAmount,
    depositMinimum.value,
    currentPerpsDepositSelectedToken?.symbol,
    intl,
    maximumWithdrawAmountBN,
    minimumWithdrawAmountBN,
    minimumWithdrawAmountText,
    selectedAction,
    showMinAmountError,
  ]);

  const leftContent = useMemo(() => {
    return selectedAction === 'deposit' ? (
      <SizableText
        size="$bodyMdMedium"
        color={getPerpsDepositMinAmountTextColor(selectedAction)}
      >
        {intl.formatMessage(
          { id: ETranslations.perp_size_least },
          {
            amount: isArbitrumUsdcToken
              ? `${MIN_DIRECT_DEPOSIT_USDC} USDC`
              : `$${MIN_DEPOSIT_AMOUNT}`,
          },
        )}
      </SizableText>
    ) : (
      <SizableText
        size="$bodyMdMedium"
        color={getPerpsDepositMinAmountTextColor(selectedAction)}
      >
        {intl.formatMessage(
          { id: ETranslations.perp_size_least },
          { amount: `${minimumWithdrawAmountText} USDC` },
        )}
      </SizableText>
    );
  }, [intl, isArbitrumUsdcToken, minimumWithdrawAmountText, selectedAction]);

  const handleConfirm = useCallback(async () => {
    if (
      submittingRef.current ||
      isDepositInFlight ||
      !isValidAmount ||
      !selectedAccount.accountAddress ||
      !checkAccountSupport ||
      (selectedAction === 'withdraw' && !isWithdrawDestinationReady)
    )
      return;

    const canSubmit = validateAmountBeforeSubmit();
    if (!canSubmit) return;

    const directDepositToken =
      currentPerpsDepositSelectedTokenRef.current ??
      ({
        networkId: PERPS_NETWORK_ID,
        contractAddress: USDC_TOKEN_INFO.address,
        name: USDC_TOKEN_INFO.name,
        symbol: USDC_TOKEN_INFO.symbol,
        decimals: USDC_TOKEN_INFO.decimals,
        networkLogoURI:
          swapDefaultSetTokens[PERPS_NETWORK_ID].toToken?.networkLogoURI ?? '',
      } satisfies IPerpsDepositToken);
    let directDepositResultLogged = false;
    let directDepositErrorStage: TPerpDepositErrorStage = 'build';
    const logDirectDepositFailure = (
      errorStage: TPerpDepositErrorStage,
      errorCode: string,
    ) => {
      if (directDepositResultLogged) {
        return;
      }
      directDepositResultLogged = true;
      defaultLogger.perp.deposit.perpDepositInitiate({
        tradingUiMode,
        walletType: selectedAccount.walletType ?? 'unknown',
        token: directDepositToken,
        amount: tokenAmount,
        toAmount: tokenAmount,
        depositRoute: 'directArbitrum',
        status: ESwapTxHistoryStatus.FAILED,
        errorStage,
        errorCode,
      });
    };

    submittingRef.current = true;
    // The confirm page takes over from here for a direct deposit, so that
    // leaving it unconfirmed leaves nothing behind.
    const endPreparing =
      selectedAction === 'deposit'
        ? notePerpsDepositPreparing(selectedAccount.accountAddress)
        : undefined;
    let withdrawalSubmitted = false;
    let isDepositFormClosing = false;
    const unlock = () => {
      submittingRef.current = false;
      setIsSubmitting(false);
    };
    try {
      setIsSubmitting(true);
      if (
        selectedAction === 'deposit' &&
        (await blockPerpsDeposit(selectedAccount))
      ) {
        return;
      }
      // Bot Wallet deactivated warning
      if (selectedAccount.accountId) {
        const isDeactivatedBot = await isAccountIdDeactivatedBotWallet({
          accountId: selectedAccount.accountId,
        });
        if (isDeactivatedBot) {
          const confirmed = await showBotWalletDeactivatedWarningDialog();
          if (!confirmed) {
            return;
          }
        }
      }
      if (isDepositQuotePendingDebounce) {
        return;
      }
      if (shouldRefreshDepositQuote) {
        void perpDepositQuoteAction();
        return;
      }
      if (
        selectedAction === 'deposit' &&
        ((await checkDepositWalletNotBackedUp()) ||
          (await blockPerpsDeposit(selectedAccount)))
      ) {
        return;
      }
      if (selectedAction === 'deposit') {
        if (isArbitrumUsdcToken) {
          if (!meetsDirectDepositMinimum(tokenAmount)) {
            setShowMinAmountError(true);
            return;
          }
          await normalizeTxConfirm({
            ...getPerpsDepositConfirmGuards(selectedAccount),
            onSuccess: async (data: ISendTxOnSuccessData[]) => {
              if (data?.[0]) {
                directDepositResultLogged = true;
                defaultLogger.perp.deposit.perpDepositInitiate({
                  tradingUiMode,
                  walletType: selectedAccount.walletType ?? 'unknown',
                  token: directDepositToken,
                  amount: tokenAmount,
                  toAmount: tokenAmount,
                  depositRoute: 'directArbitrum',
                  status: ESwapTxHistoryStatus.SUCCESS,
                  txId: data[0].signedTx.txid,
                });
              } else {
                logDirectDepositFailure('broadcast', 'txidNotFound');
              }
              await backgroundApiProxy.serviceHyperliquid.checkPerpsAccountStatus();
              void backgroundApiProxy.serviceHyperliquidSubscription.enableLedgerUpdatesSubscription();
              onClose?.();
            },
            transfersInfo: [
              {
                from: selectedAccount.accountAddress,
                to: HYPERLIQUID_DEPOSIT_ADDRESS,
                amount: tokenAmount,
                tokenInfo: USDC_TOKEN_INFO,
              },
            ],
            perpsDepositInfo: await buildPerpsDepositInfo({
              receiverAddress: selectedAccount.accountAddress,
              token: directDepositToken,
              fromAmount: tokenAmount,
              amount: tokenAmount,
              isArbUSDCOrder: true,
            }),
            gasAccountScenario: 'perps',
            onFail: (error) => {
              logDirectDepositFailure(
                directDepositErrorStage,
                getPerpDepositErrorCode(error),
              );
            },
            onCancel: () => {
              logDirectDepositFailure('sign', 'userRejected');
            },
          });
          directDepositErrorStage = 'sign';
        } else {
          const sent = await buildPerpDepositTx();
          isDepositFormClosing = true;
          void backgroundApiProxy.serviceHyperliquidSubscription.enableLedgerUpdatesSubscription();
          onClose?.(() => {
            // History can keep this form mounted after the send.
            if (
              sent &&
              depositTokenRequestKeyRef.current === depositTokenRequestKey &&
              previousDepositTokenIdentityRef.current ===
                currentDepositTokenIdentity
            ) {
              invalidateDepositQuote();
              setAmount('');
            }
            unlock();
          });
        }
      } else {
        await withdraw({
          tradingUiMode,
          userAccountId: selectedAccount.accountId || '',
          userAddress: selectedAccount.accountAddress,
          amount,
          destinationId: withdrawDestinationId,
          expectedRoute:
            selectedWithdrawDestination.transferType === 'cctp'
              ? withdrawRoute
              : undefined,
          expectedCctpFee: cctpFee,
          expectedReserve: needsWithdrawReserve
            ? matchedWithdrawReserve?.reserve
            : undefined,
        });
        withdrawalSubmitted = true;
        void backgroundApiProxy.serviceHyperliquidSubscription.enableLedgerUpdatesSubscription();
        onClose?.();
      }
    } catch (error) {
      if (
        selectedAction === 'deposit' &&
        isArbitrumUsdcToken &&
        !directDepositResultLogged
      ) {
        logDirectDepositFailure('build', getPerpDepositErrorCode(error));
      }
      if (selectedAction === 'withdraw') {
        // Re-enable the form only after recovery. Routing runs again when
        // isSubmitting clears, so it can pick up a changed server policy.
        setRouteResult(undefined);
        setFeeResult(undefined);
        setReserveResult(undefined);
        void refreshWithdrawRoute();
        void refreshWithdrawReserve();
        void refreshWithdrawFee();
      }
      console.error(`[DepositWithdrawModal.${selectedAction}] Failed:`, error);
      throw error;
    } finally {
      endPreparing?.();
      // Here one press sends. So that pressing on does not send once more, a
      // deposit or a successful withdrawal stays locked until the closing form
      // unmounts.
      if (!isDepositFormClosing && !withdrawalSubmitted) {
        unlock();
      }
    }
  }, [
    tradingUiMode,
    isDepositInFlight,
    isValidAmount,
    isWithdrawDestinationReady,
    checkAccountSupport,
    selectedAccount,
    validateAmountBeforeSubmit,
    selectedAction,
    checkDepositWalletNotBackedUp,
    perpDepositQuoteAction,
    isArbitrumUsdcToken,
    normalizeTxConfirm,
    amount,
    cctpFee,
    selectedWithdrawDestination.transferType,
    withdrawDestinationId,
    withdrawRoute,
    tokenAmount,
    buildPerpsDepositInfo,
    onClose,
    buildPerpDepositTx,
    depositTokenRequestKey,
    currentDepositTokenIdentity,
    invalidateDepositQuote,
    setAmount,
    withdraw,
    isDepositQuotePendingDebounce,
    shouldRefreshDepositQuote,
    setRouteResult,
    setFeeResult,
    setReserveResult,
    refreshWithdrawRoute,
    refreshWithdrawReserve,
    refreshWithdrawFee,
    needsWithdrawReserve,
    matchedWithdrawReserve?.reserve,
  ]);

  const nativeInputProps = platformEnv.isNativeIOS
    ? { inputAccessoryViewID: DEPOSIT_WITHDRAW_INPUT_ACCESSORY_VIEW_ID }
    : {};

  const isInsufficientBalance = useMemo(() => {
    const checkBN = selectedAction === 'deposit' ? tokenAmountBN : amountBN;
    // Same ceiling the amount is validated against, or typing the displayed
    // balance disables submit with nothing explaining why.
    const limitBN =
      selectedAction === 'deposit'
        ? availableBalanceBN
        : maximumWithdrawAmountBN;
    return checkBN.gt(limitBN) && checkBN.gt(0);
  }, [
    amountBN,
    tokenAmountBN,
    availableBalanceBN,
    maximumWithdrawAmountBN,
    selectedAction,
  ]);

  const amountInputErrorMessage = useMemo(() => {
    if (isInsufficientBalance) {
      return intl.formatMessage({
        id: ETranslations.earn_insufficient_balance,
      });
    }
    return errorMessage;
  }, [errorMessage, intl, isInsufficientBalance]);

  const accountTypeInfo = useMemo(() => {
    const isHwWallet = accountUtils.isHwAccount({
      accountId: selectedAccount.accountId ?? '',
    });
    const isExternalAccount = accountUtils.isExternalAccount({
      accountId: selectedAccount.accountId ?? '',
    });
    return {
      isHwWallet,
      isExternalAccount,
    };
  }, [selectedAccount.accountId]);

  const { showRetry, isRetrying, retry } = useWithdrawRetry({
    scopeKey: [
      selectedAccount.accountId,
      selectedAccount.accountAddress?.toLowerCase(),
      withdrawDestinationId,
      withdrawRoute,
    ].join(':'),
    routeReady: isWithdrawRouteReady,
    enabled:
      selectedAction === 'withdraw' &&
      checkAccountSupport &&
      !hasWithdrawAccountChanged &&
      !isSubmitting,
    ready: isWithdrawDestinationReady,
    errorMessage: intl.formatMessage({
      id: ETranslations.global_unknown_error_retry_message,
    }),
    routeFailed: routeFailed || modeFailed,
    retryRoute: async () => {
      if (modeFailed) await refreshMode();
      return retryWithdrawRoute();
    },
    retryFee: feeFailed ? refreshWithdrawFee : undefined,
    retryReserve: hasWithdrawReserveFetchFailed
      ? refreshWithdrawReserve
      : undefined,
  });

  const buttonText = useMemo(() => {
    if (showRetry) {
      return intl.formatMessage({ id: ETranslations.global_retry });
    }
    if (selectedAction === 'withdraw' && !checkAccountSupport) {
      return intl.formatMessage({
        id: ETranslations.tx_confirm_watch_only_cant_sign__title,
      });
    }
    if (isInsufficientBalance)
      return intl.formatMessage({
        id: ETranslations.earn_insufficient_balance,
      });
    let depositActionText = intl.formatMessage({
      id: ETranslations.perp_trade_deposit,
    });
    if (multipleStepText) {
      depositActionText = multipleStepText;
    }
    if (shouldApprove) {
      depositActionText = intl.formatMessage({
        id: ETranslations.perp_lifi_deposit_approve,
      });
      if (accountTypeInfo.isHwWallet) {
        depositActionText = intl.formatMessage({
          id: shouldResetApprove
            ? ETranslations.swap_review_confirm_3_on_device
            : ETranslations.swap_review_confirm_2_on_device,
        });
      }
      if (accountTypeInfo.isExternalAccount) {
        depositActionText = intl.formatMessage({
          id: shouldResetApprove
            ? ETranslations.swap_review_confirm_3_on_wallet
            : ETranslations.swap_review_confirm_2_on_wallet,
        });
      }
    }
    if (shouldRefreshDepositQuote) {
      depositActionText = intl.formatMessage({
        id: ETranslations.swap_page_button_refresh_quotes,
      });
    }
    if (isDepositButtonQuoting) {
      depositActionText = intl.formatMessage({
        id: ETranslations.swap_page_button_fetching_quotes,
      });
    }
    return selectedAction === 'deposit'
      ? depositActionText
      : intl.formatMessage({ id: ETranslations.perp_trade_withdraw });
  }, [
    checkAccountSupport,
    isInsufficientBalance,
    showRetry,
    intl,
    multipleStepText,
    shouldApprove,
    selectedAction,
    accountTypeInfo.isHwWallet,
    accountTypeInfo.isExternalAccount,
    shouldResetApprove,
    isDepositButtonQuoting,
    shouldRefreshDepositQuote,
  ]);

  // Another form's deposit, or one whose confirm page was left: the button says
  // what it waits for.
  const submitButtonText =
    isDepositInFlight && !isOwnSubmitting
      ? intl.formatMessage({
          id: ETranslations.perp_unifold_deposit_processing__title,
        })
      : buttonText;

  const shouldShowBuyButton = useMemo(
    () =>
      isInsufficientBalance &&
      selectedAction === 'deposit' &&
      checkAccountSupport &&
      !balanceLoading,
    [
      isInsufficientBalance,
      selectedAction,
      checkAccountSupport,
      balanceLoading,
    ],
  );

  const fallbackSelectedDepositToken = useMemo(() => {
    return resolvePerpsDepositSelectedToken({
      tokens: cachedDepositTokens,
      defaultTokens,
    });
  }, [cachedDepositTokens, defaultTokens]);

  const resolvedCurrentPerpsDepositSelectedToken =
    currentPerpsDepositSelectedToken ?? fallbackSelectedDepositToken;

  useEffect(() => {
    if (!checkAccountSupport) {
      if (currentPerpsDepositSelectedToken) {
        setPerpsDepositTokensAtom((prev) => {
          if (!prev.currentPerpsDepositSelectedToken) {
            return prev;
          }
          return {
            ...prev,
            currentPerpsDepositSelectedToken: undefined,
          };
        });
      }
      return;
    }

    if (!currentPerpsDepositSelectedToken && fallbackSelectedDepositToken) {
      const selectedToken =
        resolvePerpsDepositSelectedToken({
          tokens: depositTokensWithPrice,
          defaultTokens,
        }) ?? fallbackSelectedDepositToken;
      setPerpsDepositTokensAtom((prev) => {
        if (prev.currentPerpsDepositSelectedToken) {
          return prev;
        }
        return {
          ...prev,
          currentPerpsDepositSelectedToken: selectedToken,
        };
      });
    }
  }, [
    fallbackSelectedDepositToken,
    depositTokensWithPrice,
    defaultTokens,
    currentPerpsDepositSelectedToken,
    setPerpsDepositTokensAtom,
    checkAccountSupport,
  ]);

  const currentNetworkInfo = useMemo(() => {
    if (!resolvedCurrentPerpsDepositSelectedToken?.networkId) return null;
    return networkUtils.getLocalNetworkInfo(
      resolvedCurrentPerpsDepositSelectedToken.networkId,
    );
  }, [resolvedCurrentPerpsDepositSelectedToken?.networkId]);

  const openTokenSelectorPage = useCallback(() => {
    if (!checkAccountSupport || balanceLoading) return;
    void preloadPerpsDepositSelectTokenModal();
    void dismissKeyboardWithDelay();
    void silentlyRefreshDepositTokenBalances();
    if (isMobile) {
      perpModalNavigation.push(EModalPerpRoutes.MobileDepositSelectToken, {
        depositTokensWithPrice,
        depositTokenListOwnerKey: depositTokenListOwnerKeyRef.current,
        hasLoadedDepositTokenBalances,
        symbol: PERPS_CURRENCY_SYMBOL,
      });
      return;
    }
    setDesktopDepositPage('selectToken');
  }, [
    balanceLoading,
    checkAccountSupport,
    depositTokensWithPrice,
    hasLoadedDepositTokenBalances,
    isMobile,
    perpModalNavigation,
    silentlyRefreshDepositTokenBalances,
  ]);

  useEffect(() => {
    if (!isMobile || selectedAction !== 'deposit') {
      return;
    }
    void preloadPerpsDepositSelectTokenModal();
  }, [isMobile, selectedAction]);

  const closeDesktopTokenSelectorPage = useCallback(() => {
    setDesktopDepositPage('form');
  }, []);

  const depositTokenSelectComponent = useMemo(() => {
    const shouldShowTokenSkeleton = shouldShowPerpsDepositTokenSkeleton({
      selectedAction,
      checkAccountSupport,
      hasLoadedDepositTokenBalances,
      depositTokensWithPriceLength: depositTokensWithPrice.length,
      hasDisplayDepositToken: Boolean(resolvedCurrentPerpsDepositSelectedToken),
    });
    if (shouldShowTokenSkeleton) {
      return (
        <XStack
          width="100%"
          alignItems="center"
          justifyContent="space-between"
          gap="$3"
          minHeight={50}
        >
          <XStack alignItems="center" gap="$2.5" flex={1} minWidth={0}>
            <Skeleton w="$10" h="$10" radius="round" />
            <YStack flex={1} minWidth={0} justifyContent="center" gap="$2">
              <Skeleton h="$4" w="$24" borderRadius="$1" />
              <Skeleton h="$3" w="$18" borderRadius="$1" />
            </YStack>
          </XStack>
          <Skeleton h="$8" w={56} borderRadius="$full" />
        </XStack>
      );
    }

    const displayDepositToken = resolvedCurrentPerpsDepositSelectedToken;
    const hasSourceBalance = displayDepositToken?.balanceParsed !== undefined;
    const sourceBalanceFormatted = hasSourceBalance
      ? numberFormat(displayDepositToken?.balanceParsed ?? '0', {
          formatter: 'balance',
        })
      : '';
    const sourceBalanceText = `${sourceBalanceFormatted} ${
      displayDepositToken?.symbol ?? ''
    }`;

    // With the in-app keypad the card follows the send page's balance card:
    // the balance leads and the token line above it is its label
    return (
      <XStack
        width="100%"
        alignItems="center"
        justifyContent="space-between"
        gap="$3"
        minHeight={50}
      >
        <YStack flex={1} minWidth={0}>
          <XStack
            testID="perp-deposit-token-selector"
            alignItems="center"
            gap="$2.5"
            flexShrink={1}
            minWidth={0}
            alignSelf="flex-start"
            cursor={checkAccountSupport ? 'pointer' : 'default'}
            onPress={
              shouldUseNativeAmountKeypad ? undefined : openTokenSelectorPage
            }
          >
            <Token
              // The send page's balance card pairs these two lines with a
              // 40pt icon
              size={shouldUseNativeAmountKeypad ? 'lg' : 'md'}
              tokenImageUri={displayDepositToken?.logoURI}
              symbol={displayDepositToken?.symbol}
              networkImageUri={displayDepositToken?.networkLogoURI}
              showNetworkIcon
            />
            <YStack flex={1} minWidth={0}>
              <YStack gap="$0.5">
                <XStack alignItems="center" gap="$1" flexWrap="wrap">
                  <SizableText
                    // The token leads and its network qualifies it
                    size={
                      shouldUseNativeAmountKeypad
                        ? '$bodySmMedium'
                        : '$bodyMdMedium'
                    }
                    color="$text"
                  >
                    {displayDepositToken?.symbol ?? '-'}
                  </SizableText>
                  <SizableText
                    size={shouldUseNativeAmountKeypad ? '$bodySm' : '$bodyMd'}
                    color="$textSubdued"
                  >
                    {currentNetworkInfo?.name ?? ''}
                  </SizableText>
                  <Icon
                    name="ChevronDownSmallOutline"
                    color="$iconSubdued"
                    size="$3.5"
                  />
                </XStack>
                <SizableText
                  size={
                    shouldUseNativeAmountKeypad ? '$bodyLgMedium' : '$bodySm'
                  }
                  color={shouldUseNativeAmountKeypad ? '$text' : '$textSubdued'}
                >
                  {hasSourceBalance ? sourceBalanceText : ' '}
                </SizableText>
              </YStack>
            </YStack>
          </XStack>
        </YStack>
        {checkAccountSupport && !shouldUseNativeAmountKeypad ? (
          <Button
            testID="perp-deposit-token-max"
            variant="secondary"
            size="small"
            px="$2.5"
            h="$8"
            minWidth={56}
            ml="$1"
            disabled={!hasSourceBalance}
            onPress={() => {
              handleMaxPress(displayDepositToken);
            }}
          >
            {intl.formatMessage({ id: ETranslations.send_max })}
          </Button>
        ) : null}
      </XStack>
    );
  }, [
    checkAccountSupport,
    currentNetworkInfo?.name,
    depositTokensWithPrice.length,
    handleMaxPress,
    hasLoadedDepositTokenBalances,
    intl,
    openTokenSelectorPage,
    resolvedCurrentPerpsDepositSelectedToken,
    selectedAction,
    shouldUseNativeAmountKeypad,
  ]);

  const depositToAmount = useMemo(() => {
    let depositToAmountRes = '0';
    if (isArbitrumUsdcToken) {
      depositToAmountRes = tokenAmount || '0';
    } else {
      depositToAmountRes = perpDepositQuote?.result?.toAmount ?? '0';
    }
    const depositToAmountBN = new BigNumber(depositToAmountRes);
    return {
      value: depositToAmountRes,
      canDeposit: depositToAmountBN.gt(0) && !depositToAmountBN.isNaN(),
    };
  }, [isArbitrumUsdcToken, tokenAmount, perpDepositQuote?.result?.toAmount]);

  const depositEstimateDescription = useMemo(() => {
    if (selectedAction !== 'deposit') {
      return '';
    }

    if (isArbitrumUsdcToken) {
      return `${intl.formatMessage({
        id: ETranslations.perp_deposit_eta_one_minute__desc,
      })} ${intl.formatMessage({
        id: ETranslations.perp_deposit_estimate_direct_arbitrum__desc,
      })}`;
    }

    return `${intl.formatMessage({
      id: ETranslations.perp_deposit_eta_one_minute__desc,
    })} ${intl.formatMessage({
      id: ETranslations.perp_deposit_estimate_defi__desc,
    })} ${intl.formatMessage({
      id: ETranslations.perp_deposit_estimate_route_refresh__desc,
    })}`;
  }, [isArbitrumUsdcToken, intl, selectedAction]);

  const shouldShowDepositEta = useMemo(
    () =>
      selectedAction === 'deposit' &&
      !isDepositQuoteLoading &&
      !!amount &&
      amountBN.gt(0) &&
      depositToAmount.canDeposit,
    [
      amount,
      amountBN,
      depositToAmount.canDeposit,
      isDepositQuoteLoading,
      selectedAction,
    ],
  );

  const depositEstimateHintTrigger = useMemo(
    () => (
      <DashText
        size="$bodySm"
        color="$textSubdued"
        dashColor="$textSubdued"
        dashThickness={0.5}
        cursor={gtMd ? 'help' : undefined}
      >
        {intl.formatMessage({
          id: ETranslations.private_send_estimated_received,
        })}
      </DashText>
    ),
    [gtMd, intl],
  );

  const depositEstimateHint = useMemo(() => {
    const shouldShowRouteLine =
      selectedAction === 'deposit' &&
      (isArbitrumUsdcToken || !!currentPerpsDepositSelectedToken?.symbol);
    const routeFromSymbol =
      perpDepositQuote?.result?.fromTokenInfo?.symbol ??
      currentPerpsDepositSelectedToken?.symbol ??
      '';
    const routeToSymbol =
      perpDepositQuote?.result?.toTokenInfo?.symbol ?? 'USDC';
    const routeProviderName =
      perpDepositQuote?.result?.info?.providerName?.trim() || 'Li.fi';
    const routeProviderLogo = perpDepositQuote?.result?.info?.providerLogo;
    const routeProviderLogoSrc =
      routeProviderLogo ||
      (routeProviderName === 'Li.fi' ? LIFI_FALLBACK_LOGO : undefined);
    const shouldShowToToken = routeFromSymbol !== routeToSymbol;
    const routeLine = shouldShowRouteLine ? (
      <XStack alignItems="center" gap="$1">
        {isArbitrumUsdcToken ? (
          <>
            <SizableText size="$bodyMd" color="$text">
              Arbitrum USDC
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              →
            </SizableText>
            <SizableText size="$bodyMd" color="$text">
              Hyperliquid
            </SizableText>
          </>
        ) : (
          <>
            {shouldShowToToken ? (
              <>
                <SizableText size="$bodyMd" color="$text">
                  {routeFromSymbol}
                </SizableText>
                <SizableText size="$bodyMd" color="$textSubdued">
                  →
                </SizableText>
              </>
            ) : null}
            {routeProviderLogoSrc ? (
              <Image
                src={
                  typeof routeProviderLogoSrc === 'string'
                    ? routeProviderLogoSrc
                    : undefined
                }
                source={
                  typeof routeProviderLogoSrc === 'string'
                    ? undefined
                    : routeProviderLogoSrc
                }
                size="$4"
                borderRadius="$1"
              />
            ) : null}
            <SizableText size="$bodyMd" color="$text">
              {routeProviderName}
            </SizableText>
            {shouldShowToToken ? (
              <>
                <SizableText size="$bodyMd" color="$textSubdued">
                  →
                </SizableText>
                <SizableText size="$bodyMd" color="$text">
                  {routeToSymbol}
                </SizableText>
              </>
            ) : null}
          </>
        )}
      </XStack>
    ) : null;

    const desktopContent = (
      <YStack px="$2" pt="$1.5" pb="$2.5" gap="$2">
        {routeLine}
        <SizableText size="$bodySm" color="$textSubdued">
          {depositEstimateDescription}
        </SizableText>
      </YStack>
    );

    const mobileContent = (
      <YStack px="$5" pt="$1.5" pb="$4" gap="$2">
        {routeLine}
        <SizableText size="$bodySm" color="$textSubdued">
          {depositEstimateDescription}
        </SizableText>
      </YStack>
    );

    if (gtMd) {
      return (
        <Tooltip
          renderTrigger={depositEstimateHintTrigger}
          renderContent={desktopContent}
        />
      );
    }

    return (
      <Popover
        title={intl.formatMessage({
          id: ETranslations.private_send_estimated_received,
        })}
        renderTrigger={depositEstimateHintTrigger}
        renderContent={mobileContent}
      />
    );
  }, [
    currentPerpsDepositSelectedToken?.symbol,
    depositEstimateDescription,
    depositEstimateHintTrigger,
    gtMd,
    intl,
    isArbitrumUsdcToken,
    selectedAction,
    perpDepositQuote?.result,
  ]);

  const nativeAmountCtaLabel = useMemo(() => {
    if (shouldShowBuyButton) {
      return intl.formatMessage({ id: ETranslations.global_add_money });
    }
    return submitButtonText;
  }, [submitButtonText, intl, shouldShowBuyButton]);

  const withdrawDestinationItems = useMemo<ISelectItem[]>(
    () =>
      withdrawDestinations.map((destination) => ({
        label: destination.name,
        value: destination.id,
      })),
    [withdrawDestinations],
  );

  const handleWithdrawDestinationChange = useCallback(
    (value: IUsdcWithdrawDestinationId | undefined) => {
      if (value && withdrawDestinations.some(({ id }) => id === value)) {
        setPerpsCustomSettings((previous) => ({
          ...previous,
          lastUsdcWithdrawDestinationId: value,
        }));
      }
    },
    [setPerpsCustomSettings, withdrawDestinations],
  );

  // Warm the other networks only after confirming CCTP. The selected fee
  // and the account reserve already started in parallel with the route lookup.
  const prefetchedWithdrawFees = useRef(false);
  useEffect(() => {
    if (
      selectedAction !== 'withdraw' ||
      !isWithdrawRouteReady ||
      !needsCctpFee ||
      prefetchedWithdrawFees.current
    )
      return;
    prefetchedWithdrawFees.current = true;
    for (const destination of withdrawDestinations) {
      if (
        destination.transferType === 'cctp' &&
        destination.id !== withdrawDestinationId
      ) {
        void backgroundApiProxy.serviceHyperliquidExchange
          .getUsdcWithdrawFee({ destinationId: destination.id })
          .catch(() => undefined);
      }
    }
  }, [
    selectedAction,
    isWithdrawRouteReady,
    needsCctpFee,
    withdrawDestinations,
    withdrawDestinationId,
  ]);

  const withdrawSubmitDisabled =
    !checkAccountSupport ||
    !isValidAmount ||
    isSubmitting ||
    shouldShowWithdrawableSkeleton ||
    !isWithdrawDestinationReady;

  const withdrawCtaDisabled = showRetry ? isRetrying : withdrawSubmitDisabled;
  const onWithdrawPress = showRetry ? retry : handleConfirm;

  const withdrawFeeHintTrigger = useMemo(
    () => (
      <DashText
        size="$bodySm"
        color="$textSubdued"
        dashColor="$textSubdued"
        dashThickness={0.5}
        cursor={gtMd ? 'help' : undefined}
      >
        {intl.formatMessage({
          id: ETranslations.perp_withdraw_fee,
        })}
      </DashText>
    ),
    [gtMd, intl],
  );

  const withdrawFeeHint = useMemo(() => {
    if (gtMd) {
      return (
        <Tooltip
          renderTrigger={withdrawFeeHintTrigger}
          renderContent={
            <SizableText size="$bodySm">
              {intl.formatMessage({
                id: ETranslations.perp_withdraw_fee_mgs,
              })}
            </SizableText>
          }
        />
      );
    }

    return (
      <Popover
        title={intl.formatMessage({
          id: ETranslations.perp_withdraw_fee,
        })}
        renderTrigger={withdrawFeeHintTrigger}
        renderContent={
          <YStack px="$5" pb="$4">
            <SizableText size="$bodySm">
              {intl.formatMessage({
                id: ETranslations.perp_withdraw_fee_mgs,
              })}
            </SizableText>
          </YStack>
        }
      />
    );
  }, [gtMd, intl, withdrawFeeHintTrigger]);

  // With the in-app keypad the form follows the send page: its card, the
  // reason on the button, the estimate line under the amount
  const renderAmountReason = (text: string) => (
    <XStack
      flex={1}
      h={50}
      px="$5"
      borderRadius="$full"
      borderCurve="continuous"
      bg="$neutral2"
      alignItems="center"
      justifyContent="center"
      role="alert"
    >
      <SizableText
        size="$bodyLgMedium"
        color="$textSubdued"
        numberOfLines={1}
        textAlign="center"
      >
        {text}
      </SizableText>
    </XStack>
  );
  const estimatedReceivedTitle = intl.formatMessage({
    id: ETranslations.private_send_estimated_received,
  });
  const hasDepositEstimate =
    amountBN.gt(0) && new BigNumber(depositToAmount.value || 0).gt(0);
  const depositReceivedText = hasDepositEstimate
    ? numberFormat(depositToAmount.value, {
        formatter: 'value',
        formatterOptions: { currency: PERPS_CURRENCY_SYMBOL },
      })
    : '--';
  // The route as the estimate hint draws it: names in the text color, arrows
  // quieter, the provider with its logo (framed like the send sheet's)
  const depositRouteFromSymbol =
    perpDepositQuote?.result?.fromTokenInfo?.symbol ??
    currentPerpsDepositSelectedToken?.symbol ??
    '';
  const depositRouteToSymbol =
    perpDepositQuote?.result?.toTokenInfo?.symbol ?? 'USDC';
  const depositRouteProviderName =
    perpDepositQuote?.result?.info?.providerName?.trim() || 'Li.fi';
  const depositRouteProviderLogo =
    perpDepositQuote?.result?.info?.providerLogo ||
    (depositRouteProviderName === 'Li.fi' ? LIFI_FALLBACK_LOGO : undefined);
  const depositRouteShowsTokens =
    depositRouteFromSymbol !== depositRouteToSymbol;
  const depositRouteArrow = (
    <SizableText size="$bodyMd" color="$textSubdued">
      →
    </SizableText>
  );
  const depositRouteLine = isArbitrumUsdcToken ? (
    <XStack alignItems="center" gap="$1.5">
      <SizableText size="$bodyMdMedium">Arbitrum USDC</SizableText>
      {depositRouteArrow}
      <SizableText size="$bodyMdMedium">Hyperliquid</SizableText>
    </XStack>
  ) : (
    <XStack alignItems="center" gap="$1.5">
      {depositRouteShowsTokens ? (
        <>
          <SizableText size="$bodyMdMedium">
            {depositRouteFromSymbol}
          </SizableText>
          {depositRouteArrow}
        </>
      ) : null}
      <XStack alignItems="center" gap="$1.5">
        {depositRouteProviderLogo ? (
          <Stack w="$5" h="$5">
            <Image
              src={
                typeof depositRouteProviderLogo === 'string'
                  ? depositRouteProviderLogo
                  : undefined
              }
              source={
                typeof depositRouteProviderLogo === 'string'
                  ? undefined
                  : depositRouteProviderLogo
              }
              size="$5"
              borderRadius="$1"
            />
            <Stack
              position="absolute"
              top={0}
              left={0}
              right={0}
              bottom={0}
              borderRadius="$1"
              borderWidth="$px"
              borderColor="$borderSubdued"
              pointerEvents="none"
            />
          </Stack>
        ) : null}
        <SizableText size="$bodyMdMedium">
          {depositRouteProviderName}
        </SizableText>
      </XStack>
      {depositRouteShowsTokens ? (
        <>
          {depositRouteArrow}
          <SizableText size="$bodyMdMedium">{depositRouteToSymbol}</SizableText>
        </>
      ) : null}
    </XStack>
  );
  const openDepositEstimateDetails = () => {
    const dialog = Dialog.show({
      title: getDepositWithdrawTitle('deposit', intl),
      showFooter: false,
      renderContent: (
        <DepositEstimateBlock
          title={estimatedReceivedTitle}
          note={
            // The arrival time has its own row here, so the note keeps only
            // what the conversion means
            isArbitrumUsdcToken
              ? intl.formatMessage({
                  id: ETranslations.perp_deposit_estimate_direct_arbitrum__desc,
                })
              : `${intl.formatMessage({
                  id: ETranslations.perp_deposit_estimate_defi__desc,
                })} ${intl.formatMessage({
                  id: ETranslations.perp_deposit_estimate_route_refresh__desc,
                })}`
          }
          after={
            <YStack mt="$4">
              <XStack h="$9" alignItems="center">
                {depositRouteLine}
              </XStack>
              {shouldShowDepositEta ? (
                <XStack h="$9" alignItems="center">
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.perp_deposit_eta_one_minute__desc,
                    })}
                  </SizableText>
                </XStack>
              ) : null}
              {shouldShowDepositQuoteRefresh ? (
                <XStack
                  h="$9"
                  alignItems="center"
                  alignSelf="flex-start"
                  gap="$1.5"
                  role="button"
                  pressStyle={{ opacity: 0.6 }}
                  onPress={() => {
                    if (shouldEnableDepositQuote) {
                      void perpDepositQuoteAction();
                    }
                    void dialog.close();
                  }}
                >
                  <Icon
                    name="RefreshCwOutline"
                    size="$4"
                    color="$iconSubdued"
                  />
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: ETranslations.swap_page_button_refresh_quotes,
                    })}
                  </SizableText>
                </XStack>
              ) : null}
            </YStack>
          }
        >
          <SizableText
            mt="$1"
            size="$heading2xl"
            color={hasDepositEstimate ? '$text' : '$textSubdued'}
            numberOfLines={1}
          >
            {depositReceivedText}
          </SizableText>
        </DepositEstimateBlock>
      ),
    });
  };
  const depositReceiveLine = (
    <XStack
      alignItems="center"
      gap="$1"
      role="button"
      hitSlop={{ top: 8, bottom: 16, left: 8, right: 8 }}
      pressStyle={{ opacity: 0.6 }}
      onPress={openDepositEstimateDetails}
    >
      <SizableText size="$bodyMd" color="$textSubdued">
        {estimatedReceivedTitle}
      </SizableText>
      {isDepositQuoteLoading && amountBN.gt(0) ? (
        <Skeleton h="$4" w="$16" />
      ) : (
        <SizableText
          size="$bodyMdMedium"
          color={hasDepositEstimate ? '$text' : '$textSubdued'}
        >
          {depositReceivedText}
        </SizableText>
      )}
      <Icon name="ChevronRightSmallOutline" size="$4" color="$iconSubdued" />
    </XStack>
  );
  const withdrawFeeLine = (
    <XStack alignItems="center" gap="$1.5">
      {withdrawFeeHint}
      <SizableText size="$bodyMdMedium" color="$text">
        {withdrawFeeText}
      </SizableText>
    </XStack>
  );
  // What the slot holds instead of the plain button: an amount the wallet
  // can't cover gets Add money with the reason beside it (the send page's
  // Swap / Insufficient funds pair); one under the minimum says so on the
  // button
  let depositSlotAction: ReactNode;
  if (shouldShowBuyButton) {
    depositSlotAction = (
      <XStack px="$5" gap="$2.5">
        <Button
          testID="perp-btn-buy"
          variant="primary"
          size="large"
          flexGrow={1}
          flexShrink={1}
          textEllipsis
          onPress={handleBuyPress}
        >
          {intl.formatMessage({ id: ETranslations.global_add_money })}
        </Button>
        <Button
          testID="perp-deposit-insufficient"
          disabled
          size="large"
          flexGrow={1}
          flexShrink={1}
          textEllipsis
        >
          {intl.formatMessage({ id: ETranslations.earn_insufficient_balance })}
        </Button>
      </XStack>
    );
  } else if (errorMessage) {
    depositSlotAction = (
      <XStack px="$5">{renderAmountReason(errorMessage)}</XStack>
    );
  }
  const withdrawSlotAction: ReactNode = errorMessage ? (
    <XStack px="$5">{renderAmountReason(errorMessage)}</XStack>
  ) : undefined;
  // A share of what Max fills; 100% is Max itself
  const fillAmountPercent = (percent: 25 | 50 | 100) => {
    if (selectedAction === 'deposit') {
      const token = resolvedCurrentPerpsDepositSelectedToken;
      if (!token?.balanceParsed) return;
      if (percent === 100) {
        handleMaxPress(token);
        return;
      }
      let maxBN = new BigNumber(token.balanceParsed);
      if (token.isNative) {
        const reserveGas = nativeTokenConfigs.find(
          (item) => item.networkId === token.networkId,
        )?.reserveGas;
        if (reserveGas) {
          maxBN = BigNumber.max(0, maxBN.minus(new BigNumber(reserveGas)));
        }
      }
      const tokenShare = maxBN
        .times(percent)
        .div(100)
        .decimalPlaces(token.decimals ?? 6, BigNumber.ROUND_DOWN);
      setDepositShortcutAmount(tokenShare, token, 'partial');
      return;
    }
    if (!isWithdrawDestinationReady) return;
    if (percent === 100) {
      handleMaxPress();
      return;
    }
    setAmount(
      maximumWithdrawAmountBN
        .times(percent)
        .div(100)
        .decimalPlaces(2, BigNumber.ROUND_DOWN)
        .toFixed(),
    );
  };
  // The keys, with the shortcuts and the button sharing the slot above them
  const renderAmountKeypad = ({
    showAction,
    ctaDisabled,
    onCtaPress,
    shortcutsDisabled,
    slotAction,
  }: {
    showAction: boolean;
    ctaDisabled: boolean;
    onCtaPress: () => void;
    shortcutsDisabled: boolean;
    slotAction?: ReactNode;
  }) => {
    const keys = (
      <AmountKeypadKeys
        testID="perp-native-amount-keypad"
        activation="release"
        // The keys take nothing while the amount can't be edited (submitting,
        // or a deposit from a watch-only account), so they look it
        disabled={!canEditAmount}
        isEmpty={!amount}
        {...amountKeypad.keyProps}
      />
    );
    const cta = (
      <Button
        key={showRetry ? 'retry' : 'confirm'}
        testID="perp-native-amount-cta"
        size="large"
        variant="primary"
        disabled={ctaDisabled}
        loading={isSubmitting || isRetrying}
        onPress={onCtaPress}
      >
        {nativeAmountCtaLabel}
      </Button>
    );
    // The panel spans the page's side padding, and its slot's own top
    // padding is the gap to the card
    return (
      <YStack mx="$-5" mt="$-3">
        <AmountKeypadPanel
          showAction={showAction}
          action={slotAction ?? <YStack px="$5">{cta}</YStack>}
          shortcuts={([25, 50, 100] as const).map((percent) => (
            <AmountKeypadShortcut
              key={percent}
              testID={`perp-dw-shortcut-${percent}`}
              disabled={shortcutsDisabled}
              onPress={() => fillAmountPercent(percent)}
            >
              {`${percent}%`}
            </AmountKeypadShortcut>
          ))}
        >
          {keys}
        </AmountKeypadPanel>
      </YStack>
    );
  };
  const depositCtaDisabled = shouldShowBuyButton
    ? isSubmitting || balanceLoading || !checkAccountSupport
    : !isValidAmount ||
      isSubmitting ||
      balanceLoading ||
      !checkAccountSupport ||
      isDepositButtonQuoting ||
      (!depositToAmount.canDeposit && !shouldRefreshDepositQuote);

  const depositFooterContent =
    selectedAction === 'deposit' ? (
      <YStack gap="$3" flexShrink={0}>
        <YStack
          bg={shouldUseNativeAmountKeypad ? '$bgStrong' : '$bgSubdued'}
          borderRadius={shouldUseNativeAmountKeypad ? 25 : '$3'}
          borderCurve={shouldUseNativeAmountKeypad ? 'continuous' : undefined}
          px={shouldUseNativeAmountKeypad ? '$4' : '$3.5'}
          py={shouldUseNativeAmountKeypad ? '$2.5' : '$2'}
          width="100%"
          // The card holds only the token row, so all of it opens the token
          // list
          {...(shouldUseNativeAmountKeypad &&
            checkAccountSupport && {
              role: 'button' as const,
              onPress: openTokenSelectorPage,
              pressStyle: { bg: '$bgStrongActive' },
            })}
        >
          {shouldUseNativeAmountKeypad ? null : (
            <>
              <XStack
                minHeight={44}
                alignItems="center"
                justifyContent="space-between"
                gap="$2.5"
              >
                <XStack alignItems="center" gap="$1.5">
                  {depositEstimateHint}
                  {shouldShowDepositQuoteRefresh ? (
                    <Stack
                      w="$8"
                      h="$8"
                      ml="$-1"
                      alignItems="center"
                      justifyContent="center"
                      borderRadius="$full"
                      cursor="pointer"
                      onPress={() => {
                        if (shouldEnableDepositQuote) {
                          void perpDepositQuoteAction();
                        }
                      }}
                      hoverStyle={{ opacity: 0.7 }}
                      pressStyle={{ opacity: 0.6 }}
                    >
                      <Icon
                        name="RefreshCwOutline"
                        size="$3.5"
                        color="$iconSubdued"
                      />
                    </Stack>
                  ) : null}
                </XStack>
                {isDepositQuoteLoading ? (
                  <Skeleton h="$4" w="$20" borderRadius="$1" />
                ) : (
                  <YStack alignItems="flex-end" flexShrink={1}>
                    <SizableText
                      size="$bodyLgMedium"
                      color="$text"
                      textAlign="right"
                      numberOfLines={1}
                      flexShrink={1}
                    >
                      {numberFormat(depositToAmount.value, {
                        formatter: 'value',
                        formatterOptions: {
                          currency: PERPS_CURRENCY_SYMBOL,
                        },
                      })}
                    </SizableText>
                    {shouldShowDepositEta ? (
                      <SizableText
                        size="$bodyXs"
                        color="$textSubdued"
                        textAlign="right"
                        numberOfLines={2}
                      >
                        {intl.formatMessage({
                          id: ETranslations.perp_deposit_eta_one_minute__desc,
                        })}
                      </SizableText>
                    ) : null}
                  </YStack>
                )}
              </XStack>
              <Stack h="$px" bg="$borderSubdued" my="$1.5" />
            </>
          )}
          {depositTokenSelectComponent}
        </YStack>

        {!shouldUseNativeAmountKeypad ? (
          <YStack pt="$1">
            {shouldShowBuyButton ? (
              <Button
                testID="perp-btn-buy"
                variant="primary"
                size={dialogButtonSize}
                icon="PlusLargeOutline"
                onPress={handleBuyPress}
              >
                {intl.formatMessage({ id: ETranslations.global_add_money })}
              </Button>
            ) : (
              <Button
                testID="perp-btn"
                variant="primary"
                size={dialogButtonSize}
                disabled={depositCtaDisabled}
                loading={isSubmitting}
                onPress={handleConfirm}
              >
                {submitButtonText}
              </Button>
            )}
          </YStack>
        ) : null}

        {shouldUseNativeAmountKeypad
          ? renderAmountKeypad({
              showAction:
                shouldShowBuyButton || isDepositInFlight || amountBN.gt(0),
              ctaDisabled: depositCtaDisabled,
              onCtaPress: shouldShowBuyButton ? handleBuyPress : handleConfirm,
              slotAction: depositSlotAction,
              shortcutsDisabled:
                isSubmitting ||
                !checkAccountSupport ||
                !resolvedCurrentPerpsDepositSelectedToken?.balanceParsed,
            })
          : null}
      </YStack>
    ) : null;

  const withdrawFooterContent =
    selectedAction === 'withdraw' ? (
      <YStack gap="$3" flexShrink={0}>
        <YStack
          bg={shouldUseNativeAmountKeypad ? '$bgStrong' : '$bgSubdued'}
          borderRadius={shouldUseNativeAmountKeypad ? 25 : '$3'}
          borderCurve={shouldUseNativeAmountKeypad ? 'continuous' : undefined}
          px={shouldUseNativeAmountKeypad ? '$4' : '$3.5'}
          py={shouldUseNativeAmountKeypad ? '$2.5' : '$2'}
          width="100%"
          gap="$0.5"
        >
          {shouldUseNativeAmountKeypad ? (
            // The label over the amount, as on the send page's balance card
            <YStack minHeight={44} justifyContent="center">
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_account_panel_withrawable_value,
                })}
              </SizableText>
              <XStack alignItems="center" mt="$0.5" minHeight={24}>
                {shouldShowWithdrawableSkeleton && checkAccountSupport ? (
                  <Skeleton h="$4" w="$20" borderRadius="$1" />
                ) : (
                  <SizableText size="$bodyLgMedium" color="$text">
                    {availableBalance.displayBalance || '0.00'}
                  </SizableText>
                )}
              </XStack>
            </YStack>
          ) : (
            <XStack
              minHeight={44}
              alignItems="center"
              justifyContent="space-between"
              gap="$2.5"
            >
              <SizableText size="$bodySm" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.perp_account_panel_withrawable_value,
                })}
              </SizableText>
              {shouldShowWithdrawableSkeleton && checkAccountSupport ? (
                <Skeleton h="$4" w="$20" borderRadius="$1" />
              ) : (
                <XStack alignItems="center" gap="$2">
                  <SizableText size="$bodyLgMedium" color="$text">
                    {availableBalance.displayBalance || '0.00'}
                  </SizableText>
                  <Button
                    testID="perp-withdraw-max"
                    disabled={!isWithdrawDestinationReady || isSubmitting}
                    variant="secondary"
                    size="small"
                    px="$2.5"
                    h="$8"
                    minWidth={56}
                    onPress={() => {
                      handleMaxPress();
                    }}
                  >
                    {intl.formatMessage({ id: ETranslations.send_max })}
                  </Button>
                </XStack>
              )}
            </XStack>
          )}
          {shouldUseNativeAmountKeypad ? null : (
            <>
              <Stack h="$px" bg="$borderSubdued" my="$1.5" />
              <XStack
                minHeight={44}
                alignItems="center"
                justifyContent="space-between"
                gap="$2.5"
              >
                {withdrawFeeHint}
                <SizableText
                  size="$bodyLgMedium"
                  color="$text"
                  textAlign="right"
                  numberOfLines={1}
                  flexShrink={1}
                >
                  {withdrawFeeText}
                </SizableText>
              </XStack>
            </>
          )}
        </YStack>

        {hasWithdrawAccountChanged ? (
          <SizableText size="$bodySm" color="$textCritical">
            {intl.formatMessage({
              id: ETranslations.active_trading_account_changed__msg,
            })}
          </SizableText>
        ) : null}

        {!shouldUseNativeAmountKeypad ? (
          <YStack pt="$1">
            <Button
              key={showRetry ? 'retry' : 'confirm'}
              testID="perp-btn"
              variant="primary"
              size={dialogButtonSize}
              disabled={withdrawCtaDisabled}
              loading={isSubmitting || isRetrying}
              onPress={onWithdrawPress}
            >
              {buttonText}
            </Button>
          </YStack>
        ) : null}

        {shouldUseNativeAmountKeypad
          ? renderAmountKeypad({
              showAction: showRetry || amountBN.gt(0),
              ctaDisabled: withdrawCtaDisabled,
              onCtaPress: onWithdrawPress,
              shortcutsDisabled: !isWithdrawDestinationReady || isSubmitting,
              slotAction: showRetry ? undefined : withdrawSlotAction,
            })
          : null}
      </YStack>
    ) : null;

  const isDesktopDepositSelectTokenPage =
    selectedAction === 'deposit' &&
    !isMobile &&
    desktopDepositPage === 'selectToken';
  const amountInputMinHeight = getDepositWithdrawAmountInputMinHeight(isMobile);
  const depositAmountInputKey = platformEnv.isNativeAndroid
    ? `deposit-${currentDepositTokenIdentity ?? 'default'}`
    : `deposit-${currentDepositTokenIdentity ?? 'default'}-${depositInputUnit}`;

  let desktopDialogHeader: ReactNode = null;
  if (!isMobile && hideDesktopTitle) {
    desktopDialogHeader = isDesktopDepositSelectTokenPage ? (
      <Dialog.Header showExitButton>
        <XStack alignItems="center" gap="$3">
          <NavBackButton onPress={closeDesktopTokenSelectorPage} />
          <SizableText size="$heading2xl" color="$text">
            {intl.formatMessage({ id: ETranslations.global_select_crypto })}
          </SizableText>
        </XStack>
      </Dialog.Header>
    ) : (
      <Dialog.Header
        title={getDepositWithdrawTitle(selectedAction, intl)}
        showExitButton
      />
    );
  }

  const selectTokenContent = (
    <YStack flex={1} minHeight={0} height="100%" pt="$1">
      <DepositTokenSelectionContent
        symbol={PERPS_CURRENCY_SYMBOL}
        depositTokensWithPrice={depositTokensWithPrice}
        onClose={closeDesktopTokenSelectorPage}
        listHeight={PERP_DESKTOP_DEPOSIT_SELECT_TOKEN_LIST_HEIGHT}
        isLoading={balanceLoading}
        hasLoaded={hasLoadedDepositTokenBalances}
      />
    </YStack>
  );

  const formContent = (
    <YStack
      flex={1}
      height="100%"
      minHeight={0}
      gap="$4"
      px="$1"
      pt="$1"
      style={{ marginTop: isMobile || hideDesktopTitle ? 0 : -22 }}
    >
      {!isMobile && !hideDesktopTitle ? (
        <XStack alignItems="center" justifyContent="space-between" gap="$4">
          <SizableText size="$heading2xl" color="$text">
            {intl.formatMessage({
              id:
                selectedAction === 'deposit'
                  ? ETranslations.perp_trade_deposit
                  : ETranslations.perp_trade_withdraw,
            })}
          </SizableText>
        </XStack>
      ) : null}

      {selectedAction === 'deposit' ? (
        <YStack
          flex={1}
          height="100%"
          minHeight={0}
          gap={isMobile ? '$4' : '$0'}
          pt={isMobile ? '$8' : '$6'}
        >
          <Stack flex={1} minHeight={0} width="100%" justifyContent="center">
            <YStack
              width="100%"
              alignItems="center"
              justifyContent="center"
              gap="$2"
              py="$2"
              pb={isMobile ? '$2' : '$6'}
            >
              <AutoSizeAmountInput
                key={depositAmountInputKey}
                ref={amountInputRef}
                {...amountKeypad.inputProps}
                {...(shouldUseNativeAmountKeypad && {
                  autoSize: true,
                  maxFontSize: 48,
                  inputAnimation: 'instant',
                })}
                value={amount}
                onChange={handleAmountChange}
                minHeight={amountInputMinHeight}
                justifyContent="center"
                inlineTextAlignMode={!isMobile ? 'center' : 'auto'}
                tokenSymbol={
                  isUsdInput
                    ? undefined
                    : (currentPerpsDepositSelectedToken?.symbol ?? 'USDC')
                }
                reversible={canSwitchDepositInputUnit}
                valueProps={{
                  value:
                    amount && convertedDisplayValue
                      ? convertedDisplayValue
                      : '0.00',
                  currency:
                    !isUsdInput && canSwitchDepositInputUnit
                      ? PERPS_CURRENCY_SYMBOL
                      : undefined,
                  tokenSymbol: isUsdInput
                    ? (currentPerpsDepositSelectedToken?.symbol ?? 'USDC')
                    : undefined,
                  onPress: canSwitchDepositInputUnit
                    ? handleToggleInputUnit
                    : undefined,
                }}
                inputProps={{
                  ...nativeInputProps,
                  placeholder: '0',
                  editable: !shouldUseNativeAmountKeypad && canEditAmount,
                  onBlur: handleAmountBlur,
                  keyboardType: 'decimal-pad',
                  ...(isUsdInput && {
                    leftAddOnProps: {
                      label: PERPS_CURRENCY_SYMBOL,
                      pr: '$0',
                      pl: '$0',
                      mr: '$-2',
                    },
                  }),
                }}
                extraContent={
                  shouldUseNativeAmountKeypad ? (
                    // As on the send page, the line shows once there's an
                    // amount to estimate; its row keeps its height (6pt + a
                    // 20pt line) so the amount above doesn't move
                    <XStack pt="$1.5" minHeight={26} justifyContent="center">
                      {amountBN.gt(0) ? depositReceiveLine : null}
                    </XStack>
                  ) : (
                    <Stack h="$6" justifyContent="center" alignItems="center">
                      {amountInputErrorMessage ? (
                        <SizableText size="$bodySm" color="$textCritical">
                          {amountInputErrorMessage}
                        </SizableText>
                      ) : null}
                    </Stack>
                  )
                }
                width="100%"
              />
            </YStack>
          </Stack>

          {isMobile ? depositFooterContent : null}
        </YStack>
      ) : null}
      {selectedAction !== 'deposit' ? (
        <YStack
          flex={1}
          height="100%"
          minHeight={0}
          gap={isMobile ? '$4' : '$0'}
          pt={isMobile ? '$8' : '$6'}
        >
          <Stack flex={1} minHeight={0} width="100%" justifyContent="center">
            <YStack
              width="100%"
              alignItems="center"
              justifyContent="center"
              gap="$2"
              py="$2"
              pb={isMobile ? '$2' : '$6'}
            >
              <AutoSizeAmountInput
                key="withdraw-usdc"
                ref={amountInputRef}
                {...amountKeypad.inputProps}
                value={amount}
                onChange={handleAmountChange}
                minHeight={amountInputMinHeight}
                justifyContent="center"
                inlineTextAlignMode={!isMobile ? 'center' : 'auto'}
                tokenSymbol={USDC_TOKEN_INFO.symbol}
                reversible={false}
                inputProps={{
                  ...nativeInputProps,
                  placeholder: '0',
                  editable: !shouldUseNativeAmountKeypad && canEditAmount,
                  onBlur: handleAmountBlur,
                  keyboardType: 'decimal-pad',
                }}
                extraContent={
                  <YStack
                    minHeight="$10"
                    justifyContent="center"
                    alignItems="center"
                    gap="$1"
                  >
                    <Select
                      key={`perp-withdraw-destination-${withdrawRoute}-${withdrawDestinations.length}`}
                      testID="perp-withdraw-destination-select"
                      items={withdrawDestinationItems}
                      value={withdrawDestinationId}
                      onChange={handleWithdrawDestinationChange}
                      disabled={isSubmitting || !checkAccountSupport}
                      title={intl.formatMessage({
                        id: ETranslations.global_select_network,
                      })}
                      renderTrigger={({
                        onPress,
                        label,
                        disabled: disabledTrigger,
                      }) => (
                        <XStack
                          alignItems="center"
                          gap="$0.5"
                          onPress={onPress}
                          disabled={disabledTrigger}
                          cursor={disabledTrigger ? 'default' : 'pointer'}
                          // The fee line sits 4pt below, so the touch area
                          // stops short of it
                          {...(shouldUseNativeAmountKeypad && {
                            hitSlop: { top: 8, bottom: 2, left: 8, right: 8 },
                            pressStyle: { opacity: 0.6 },
                          })}
                        >
                          <SizableText
                            size={
                              shouldUseNativeAmountKeypad
                                ? '$bodyMd'
                                : '$bodySm'
                            }
                            color="$textSubdued"
                          >
                            {intl.formatMessage({
                              id: ETranslations.global_to,
                            })}{' '}
                            {label ?? selectedWithdrawDestination.name}
                          </SizableText>
                          <Icon
                            name={
                              shouldUseNativeAmountKeypad
                                ? 'ChevronDownSmallOutline'
                                : 'ChevronTriangleDownSmallSolid'
                            }
                            size="$4"
                            color="$iconSubdued"
                          />
                        </XStack>
                      )}
                      placement="bottom"
                      offset={16}
                      floatingPanelProps={{ width: 200 }}
                    />
                    {shouldUseNativeAmountKeypad ? withdrawFeeLine : null}
                    {!shouldUseNativeAmountKeypad && errorMessage ? (
                      <SizableText size="$bodySm" color="$textCritical">
                        {errorMessage}
                      </SizableText>
                    ) : null}
                  </YStack>
                }
                width="100%"
              />
            </YStack>
          </Stack>

          {isMobile ? withdrawFooterContent : null}
        </YStack>
      ) : null}
    </YStack>
  );

  const content = isDesktopDepositSelectTokenPage ? (
    <YStack flex={1} minHeight={0} height="100%" position="relative">
      <YStack
        flex={1}
        minHeight={0}
        height="100%"
        opacity={0}
        pointerEvents="none"
      >
        {formContent}
      </YStack>
      <YStack position="absolute" top={0} right={0} bottom={0} left={0}>
        {selectTokenContent}
      </YStack>
    </YStack>
  ) : (
    formContent
  );

  return (
    <>
      {desktopDialogHeader}
      {content}
      {(selectedAction === 'deposit' || selectedAction === 'withdraw') &&
      !isMobile ? (
        <Dialog.Footer
          showFooter={false}
          extraContent={
            isDesktopDepositSelectTokenPage ? null : (
              <YStack px="$5" pb="$5">
                {selectedAction === 'deposit'
                  ? depositFooterContent
                  : withdrawFooterContent}
              </YStack>
            )
          }
        />
      ) : null}
      {platformEnv.isNativeIOS && !shouldUseNativeAmountKeypad ? (
        <InputAccessoryView nativeID={DEPOSIT_WITHDRAW_INPUT_ACCESSORY_VIEW_ID}>
          <InputAccessoryDoneButton leftContent={leftContent} />
        </InputAccessoryView>
      ) : null}
    </>
  );
}

function MobileDepositWithdrawModal() {
  const intl = useIntl();
  const navigation = useNavigation();
  const appNavigation = useAppNavigation();
  const route =
    useRoute<
      RouteProp<
        IModalPerpParamList,
        EModalPerpRoutes.MobileDepositWithdrawModal
      >
    >();
  const actionType = route.params?.actionType ?? 'deposit';
  const [selectedAccount] = usePerpsActiveAccountAtom();

  const handleClose = useCallback(
    (onStay?: () => void) => {
      setTimeout(
        () => {
          // The form may be closed before its request ends. Another page would
          // be closed in its place then.
          if (navigation.isFocused()) {
            navigation.goBack();
          } else {
            onStay?.();
          }
        },
        platformEnv.isNative ? 350 : 0,
      );
    },
    [navigation],
  );

  const handleViewHistory = useCallback(() => {
    appNavigation.pushModal(EModalRoutes.PerpModal, {
      screen: EModalPerpRoutes.PerpTradersHistoryList,
      params: { initialTab: 'Account' },
    });
  }, [appNavigation]);

  const renderHeaderRight = useCallback(
    () => (
      <IconButton
        variant="tertiary"
        size="small"
        icon="ClockTimeHistoryOutline"
        onPress={handleViewHistory}
        testID="perp-deposit-withdraw-history"
      />
    ),
    [handleViewHistory],
  );

  if (!selectedAccount) {
    return (
      <Page>
        <Page.Body>
          <YStack px="$4" flex={1} justifyContent="center" gap="$4">
            <Skeleton width="100%" height={40} />
            <Skeleton width="100%" height={200} />
            <Skeleton width="100%" height={60} />
          </YStack>
        </Page.Body>
      </Page>
    );
  }

  if (!selectedAccount?.accountId || !selectedAccount?.accountAddress) {
    return (
      <Page>
        <Page.Body>
          <YStack px="$4" flex={1} justifyContent="center">
            <SizableText size="$bodyMd" color="$textSubdued">
              You should select a valid account or create address first
            </SizableText>
          </YStack>
        </Page.Body>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title={intl.formatMessage({
          id:
            actionType === 'deposit'
              ? ETranslations.perp_trade_deposit
              : ETranslations.perp_trade_withdraw,
        })}
        headerRight={renderHeaderRight}
      />
      <Page.Body>
        <PerpsProviderMirror>
          <YStack px="$4" flex={1}>
            <DepositWithdrawContent
              params={{
                actionType,
                tradingUiMode: route.params?.tradingUiMode,
              }}
              selectedAccount={selectedAccount}
              onClose={handleClose}
              isMobile
            />
          </YStack>
        </PerpsProviderMirror>
      </Page.Body>
    </Page>
  );
}

export default MobileDepositWithdrawModal;

export async function showDepositWithdrawDialog(
  params: IDepositWithdrawParams,
  dialogInTab: ReturnType<typeof useInTabDialog>,
  intl: IntlShape,
) {
  const selectedAccount = await perpsActiveAccountAtom.get();
  if (
    params.actionType === 'deposit' &&
    (await blockPerpsDeposit(selectedAccount))
  )
    return;
  if (!selectedAccount.accountId || !selectedAccount.accountAddress) {
    console.error('[DepositWithdrawModal] Missing required parameters');
    Toast.error({
      title: 'You should select a valid account or create address first',
    });
    return;
  }

  const dialogInTabRef = dialogInTab.show({
    title: getDepositWithdrawTitle(params.actionType, intl),
    renderContent: (
      // In-tab dialogs render through the IN_PAGE_TAB_CONTAINER portal at the
      // TabNavigator root and do not inherit the page/header providers. Mirror the
      // accountSelector context here (as the native perps page does) so any nested
      // useActiveAccount consumer resolves when opened from the web-dapp header pill.
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <YStack flex={1} minHeight={0} height="100%">
            <DepositWithdrawContent
              params={params}
              selectedAccount={selectedAccount}
              hideDesktopTitle
              onClose={() => {
                void dialogInTabRef.close();
              }}
            />
          </YStack>
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    ),
    contentContainerProps: platformEnv.isNative
      ? PERP_MOBILE_DIALOG_CONTENT_CONTAINER_PROPS
      : {
          minHeight: 0,
          flex: 1,
          pb: '$0',
        },
    estimatedContentHeight: platformEnv.isNative
      ? PERP_NATIVE_DEPOSIT_WITHDRAW_ESTIMATED_CONTENT_HEIGHT
      : undefined,
    floatingPanelProps: platformEnv.isNative
      ? undefined
      : {
          height: PERP_DESKTOP_DEPOSIT_WITHDRAW_DIALOG_HEIGHT,
          maxHeight: `min(${PERP_DESKTOP_DEPOSIT_WITHDRAW_DIALOG_HEIGHT}px, calc(100vh - 64px))`,
          overflow: 'visible',
          display: 'flex',
          flexDirection: 'column',
        },
    showFooter: false,
    onClose: () => {
      void dialogInTabRef.close();
    },
  });

  return dialogInTabRef;
}
