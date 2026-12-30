import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useNavigation } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import type {
  IDialogInstance,
  IPageNavigationProp,
} from '@onekeyhq/components';
import {
  Dialog,
  EPageType,
  Page,
  Toast,
  XStack,
  YStack,
  isNativeTablet,
  rootNavigationRef,
  useInModalDialog,
  useInTabDialog,
  useIsInPageTwoColumn,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { LazyPageContainer } from '@onekeyhq/kit/src/components/LazyPageContainer';
import {
  HEADER_EMPTY_INSET_SPACER_HEIGHT,
  getFoldableIPhoneHeaderTop,
} from '@onekeyhq/kit/src/components/TabPageHeader/headerLayout';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useCustomRpcAvailability } from '@onekeyhq/kit/src/hooks/useCustomRpcAvailability';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import {
  getRootRoutersLength,
  useRouteIsFocused,
} from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useTokenDetailActions } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import type { ISwapInputAmountDraft } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  useRateDifferenceAtom,
  useSwapActions,
  useSwapAlertsAtom,
  useSwapBuildTxFetchingAtom,
  useSwapFromTokenAmountAtom,
  useSwapMarketReviewGuard,
  useSwapNativeTokenReserveGasAtom,
  useSwapNetworksAtom,
  useSwapProDirectionAtom,
  useSwapProInputAmountAtom,
  useSwapProSelectTokenAtom,
  useSwapProTradeTypeAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedFromTokenBalanceAtom,
  useSwapSelectedFromTokenMultiplierStatusAtom,
  useSwapSelectedTokenBalanceMetaAtom,
  useSwapSelectedTokenMultiplierStatusAtom,
  useSwapShouldRefreshQuoteAtom,
  useSwapStepsAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  hasRequiredXmrQuoteAddresses,
  isSwapOrBridgeQuoteType,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { validateAmountInput } from '@onekeyhq/kit/src/utils/validateAmountInput';
import { MarketWatchListProviderMirrorV2 } from '@onekeyhq/kit/src/views/Market/MarketWatchListProviderMirrorV2';
import {
  type ISwapLimitRawAmounts,
  buildSwapMaxAmountSnapshot,
  getSwapDisplayDecimals,
  getSwapDisplayRate,
  getSwapLimitRateFromRawAmounts,
  getSwapRawInputAmount,
  hasScaledSwapLimitPair,
  isSwapMaxAmountCurrent,
  isSwapReviewMultiplierCurrent,
  resolveSwapMaxAmountWithGasReserve,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { calcSwapPercentageStageAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapProAmountSliderUtils';
import {
  EJotaiContextStoreNames,
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { useSwapProJumpTokenAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/swap';
import { XMR_DECIMALS } from '@onekeyhq/shared/src/config/xmr';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import { isDualScreenDevice } from '@onekeyhq/shared/src/modules/DualScreenInfo';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAccountManagerStacksRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { retireSwapTabPrefill } from '@onekeyhq/shared/src/utils/notificationsUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import { shouldReserveSwapGas } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { canNetworkEnterSwap } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import {
  isXmrSwapNetwork,
  isXmrUnavailableOnWeb,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { ISwapReviewCloseReason } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  IMarketPresetTokenContext,
  ISwapInitParams,
  ISwapPreSwapData,
  ISwapReviewQuoteValidity,
  ISwapStep,
  ISwapStockSpeedConfig,
  ISwapStockTradeConfig,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapSelectTokenSource,
  ESwapSlippageSegmentKey,
  ESwapSource,
  ESwapTabSwitchType,
  SwapBuildShouldFallBackNetworkIds,
  SwapBuildUseMultiplePopoversNetworkIds,
} from '@onekeyhq/shared/types/swap/types';

import {
  EMarketPresetTradeSide,
  shouldShowMarketPresetReviewCustomNetworkFeeOption,
} from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/marketPresetSettings';
import { useMarketPresetSettings } from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/useMarketPresetSettings';
import { ESwapDirection } from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import { resolveMarketStockId } from '../../../Market/MarketDetailV2/utils/resolveIsStockToken';
import TransactionLossNetworkFeeExceedDialog from '../../components/TransactionLossNetworkFeeExceedDialog';
import { registerMarketSwapApprovalFlow } from '../../hooks/swapNavigationUtils';
import { useMarketPresetSwapOverridesEffect } from '../../hooks/useMarketPresetSwapOverridesEffect';
import {
  SwapFormSourceAccountContext,
  SwapTabPrefillPendingContext,
  SwapTwapFundingContext,
  useSwapAddressInfo,
  useSwapFormSourceAccountState,
} from '../../hooks/useSwapAccount';
import { useSwapBuildTx } from '../../hooks/useSwapBuiltTx';
import { useSwapInit } from '../../hooks/useSwapGlobal';
import { useSwapLimitOrdersVisibilityRefresh } from '../../hooks/useSwapLimitOrdersVisibilityRefresh';
import { useSwapMarketDetailToken } from '../../hooks/useSwapMarketDetailToken';
import { useSwapModalAutoCloseOnBroadcast } from '../../hooks/useSwapModalAutoCloseOnBroadcast';
import {
  useSwapPositionsSupportTokenListAction,
  useSwapProAccount,
  useSwapProErrorAlert,
  useSwapProInit,
  useSwapProInputToken,
  useSwapProToToken,
  useSwapProTokenInit,
} from '../../hooks/useSwapPro';
import { useSwapQuote } from '../../hooks/useSwapQuote';
import {
  useSwapQuoteEventFetching,
  useSwapQuoteLoading,
  useSwapSlippagePercentageModeInfo,
} from '../../hooks/useSwapState';
import { useSwapStockFunding } from '../../hooks/useSwapStockFunding';
import { useSwapStockTopUpOnTarget } from '../../hooks/useSwapStockTopUp';
import { useSwapTabSelection } from '../../hooks/useSwapTabSelection';
import { useSwapTokenSelectorPreload } from '../../hooks/useSwapTokenSelectorPreload';
import { useSwapXmrPaymentCheck } from '../../hooks/useSwapXmrPaymentCheck';
import { SwapTestIDs } from '../../testIDs';
import SwapTwapContainer from '../../twap/SwapTwapContainer';
import {
  createTwapEntry,
  createTwapVisit,
} from '../../twap/utils/twapAnalytics';
import {
  type ISwapReviewTokens,
  buildSwapReviewState,
  resolveSwapReviewTokenAmounts,
} from '../../utils/buildSwapReviewState';
import { fetchSwapReviewQuote } from '../../utils/fetchSwapReviewQuote';
import {
  buildSwapBalanceAccountIdentity,
  isSwapBalanceScaleUnknown,
  resolveVerifiedSwapBalance,
} from '../../utils/swapBalanceOwnerUtils';
import { getSwapSafeInputBalanceAmount } from '../../utils/swapBalanceUtils';
import { getHomeSelectedAccountInfoFromContextStore } from '../../utils/swapHomeSelectedAccountUtils';
import {
  buildSwapPositionPrefetchScopes,
  createSwapPositionPrefetchScheduler,
} from '../../utils/swapPositionPrefetchUtils';
import { compareSwapProPositionNetworkIds } from '../../utils/swapProPositionsKeyUtils';
import { buildSwapRateDifference } from '../../utils/swapRateDifferenceUtils';
import {
  type ISwapReviewAnalytics,
  createSwapReviewAnalytics,
} from '../../utils/swapReviewAnalytics';
import {
  canRefreshSwapReviewSteps,
  hasInFlightSwapReviewWork,
  hasSubmittedSwapReviewOrder,
  shouldCloseSwapReviewOnFocusLoss,
} from '../../utils/swapReviewState';
import { getSwapAnalyticsTokenListType } from '../../utils/swapStockAnalytics';
import {
  HIDDEN_PANE,
  SWAP_HEADER_ROW_HEIGHT,
  getSwapTradePaneLayout,
} from '../../utils/swapTradePaneLayout';
import {
  getSwapExecutionTypeFromQuoteResult,
  isSwapProModeActive,
  shouldShowSwapOrderTypeSelect,
} from '../../utils/swapTypeUtils';
import {
  readXmrSwapAmountAtomic,
  readXmrSwapInputAmountAtomic,
} from '../../utils/xmrSwapExecution';
import { SwapProviderMirror } from '../SwapProviderMirror';

import PreSwapDialogContent from './PreSwapDialogContent';
import {
  SwapAmountKeypadContext,
  createSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import SwapHeaderContainer from './SwapHeaderContainer';
import {
  SwapHistoryChannelIntentContext,
  SwapHistoryScrollRefContext,
  SwapHistoryTradeAgainContext,
  SwapInitialSelectionTimeoutContext,
  canHandleTradeAgainInSource,
  getSwapHistorySourceIntentKey,
  isTradeAgainAllowedInMarketModal,
  refreshMarketStockTradeAgainEligibility,
  useSwapHistoryChannelIntent,
  useSwapHistoryTradeAgainHandler,
} from './SwapHistoryTradeAgainContext';
import SwapOldSwapBridgeLimitContainer from './SwapOldSwapBridgeLimitContainer';
import SwapProContainer from './SwapProContainer';
import { SwapRevealSnapshotProvider } from './SwapSmoothReveal';
import {
  SwapStockDesktopContainer,
  SwapStockMobileContainer,
} from './SwapStockDesktopContainer';
import SwapSwapMbContainer from './SwapSwapMbContainer';
import SwapTipsContainer from './SwapTipsContainer';
import {
  SWAP_TWO_PANE_GAP,
  SWAP_TWO_PANE_MIN_ROW_WIDTH,
  SwapTwoPaneForm,
  SwapTwoPaneSide,
} from './SwapTwoPane';
import { StockReceiveSnapshotProvider } from './useStockReceiveDisplaySnapshot';

import type { ISwapHistoryScrollHandle } from './SwapHistoryTradeAgainContext';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';

interface ISwapMainLoadProps {
  children?: React.ReactNode;
  storeName?: EJotaiContextStoreNames;
  swapInitParams?: ISwapInitParams;
  pageType?: EPageType.modal;
  clearInputAmounts?: boolean;
  marketStockTrade?: boolean;
  marketNonStockTrade?: boolean;
  /** A single-purpose swap: the header offers no Stocks, Pro or Limit tab. */
  swapBridgeOnly?: boolean;
  singleSwapBridgeHeader?: boolean;
  /** Title on the left of the single Swap & Bridge header; none by default. */
  singleSwapBridgeTitle?: string;
  /** Render the shared stock ticket without Swap's page-level market/K-line shell. */
  embeddedStockTrade?: boolean;
  /** Optional Market-provided config; regular Swap loads its own config. */
  stockSpeedConfig?: ISwapStockSpeedConfig;
  stockTradeConfig?: ISwapStockTradeConfig;
  stockTradeHeader?: React.ReactNode;
  stockTradeIdentityLoading?: boolean;
  reviewContextKey?: string;
  stockTradeToken?: ISwapToken;
  initialInputAmountDraft?: ISwapInputAmountDraft;
  onInputDraftChange?: (draft: ISwapInputAmountDraft) => void;
  /** The account the draft belongs to; another one starts the draft over. */
  draftOwnerKey?: string;
  /** The Home network may differ from the payment chain. */
  draftNetworkId?: string;
  draftNetworkName?: string;
}

type ISwapMainLoadContentProps = Omit<ISwapMainLoadProps, 'storeName'> & {
  pendingSwapDraft?: React.RefObject<ISwapInputAmountDraft | undefined>;
  /** What the page was opened with; `swapInitParams` may be a history replay. */
  openerSwapInitParams?: ISwapInitParams;
  storeName: EJotaiContextStoreNames;
};

const SWAP_CONTENT_ENTER_STYLE = { opacity: 0 } as const;
// The $5 page padding beside the form, in points.
const SWAP_FOLDABLE_PAGE_PADDING = 20;
// Widest a tab without a second pane grows on a foldable iPhone screen that
// has room for two panes, page padding included; the same cap the limit form
// has on phones.
const SWAP_FOLDABLE_SINGLE_PANE_MAX_WIDTH = 520;
// Narrowest page that has room for two panes: the Stocks row and the page
// padding beside it. Swap and Bridge split at the same width.
const SWAP_FOLDABLE_TWO_PANE_MIN_PAGE_WIDTH =
  SWAP_TWO_PANE_MIN_ROW_WIDTH + SWAP_FOLDABLE_PAGE_PADDING * 2;

function supportsSwapReviewPreBuild({
  quote,
  fromToken,
  toToken,
}: {
  quote?: IFetchQuoteResult;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  if (
    !quote ||
    quote.isWrapped ||
    checkWrappedTokenPair({ fromToken, toToken })
  ) {
    return false;
  }
  return (
    !quote.allowanceResult ||
    (!quote.providerDisableBatchTransfer &&
      !SwapBuildUseMultiplePopoversNetworkIds.includes(
        fromToken?.networkId ?? '',
      ))
  );
}

const SwapMainLoad = ({
  draftNetworkId,
  draftNetworkName,
  pendingSwapDraft,
  storeName,
  swapInitParams,
  openerSwapInitParams,
  pageType,
  marketStockTrade,
  marketNonStockTrade,
  swapBridgeOnly,
  singleSwapBridgeHeader,
  singleSwapBridgeTitle,
  embeddedStockTrade,
  stockSpeedConfig,
  stockTradeConfig,
  stockTradeHeader,
  stockTradeIdentityLoading,
  reviewContextKey,
  stockTradeToken,
  onInputDraftChange,
}: ISwapMainLoadContentProps) => {
  const dialogRef = useRef<IDialogInstance>(null);
  const reviewDialogTimerRef = useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);
  // Retained Market routes must invalidate delayed review and close callbacks.
  const reviewGenerationRef = useRef(0);
  const activeReviewRef = useRef<
    { isPrivate: boolean; isCheckingPrivacy: boolean } | undefined
  >(undefined);
  const reviewQuoteAbortRef = useRef<AbortController | undefined>(undefined);
  const xmrPaymentCheckRef = useRef<
    { isInputCurrent: () => boolean } | undefined
  >(undefined);
  const reviewSlippageEditedRef = useRef(false);
  const intl = useIntl();
  const { gtLg } = useMedia();
  const { fetchLoading, showUnsupportedHomeNetwork } = useSwapInit(
    swapInitParams,
    pendingSwapDraft,
    draftNetworkId,
  );
  useSwapStockFunding(swapInitParams);
  const onTradeAgainFromSource = useSwapHistoryTradeAgainHandler();
  const historyChannelIntent = useSwapHistoryChannelIntent();
  const analyticsSwapSource = swapInitParams?.swapSource;
  // Embedded in another page: Market detail, or the desktop home's trade
  // column (the only other host of the single Swap & Bridge header).
  const isEmbeddedSwap = Boolean(singleSwapBridgeHeader);
  const isMarketEmbeddedSwap =
    isEmbeddedSwap && analyticsSwapSource === ESwapSource.MARKET;
  const [marketSwapApprovalFlowId] = useState(() => generateUUID());
  useEffect(() => {
    // Lets the approval notice know this form's review is on screen there.
    if (isEmbeddedSwap) {
      return registerMarketSwapApprovalFlow(
        marketSwapApprovalFlowId,
        isMarketEmbeddedSwap ? 'marketDetail' : 'homeTab',
      );
    }
    return undefined;
  }, [isEmbeddedSwap, isMarketEmbeddedSwap, marketSwapApprovalFlowId]);
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const isFocused = useRouteIsFocused();
  const [isAppLocked] = useAppIsLockedAtom();
  const initialRootRouterCountRef = useRef(getRootRoutersLength());
  const isFocusedRef = useRef(isFocused);
  const isAppLockedRef = useRef(isAppLocked);
  isFocusedRef.current = isFocused;
  isAppLockedRef.current = isAppLocked;
  const onPopSwapModal = useCallback(() => {
    navigation.popStack();
  }, [navigation]);
  const closeSwapModalOnBroadcast = useSwapModalAutoCloseOnBroadcast({
    enabled:
      pageType === EPageType.modal &&
      Boolean(swapInitParams?.closeModalAfterSwapBroadcast),
    isFocused,
    dialogRef,
    onPopStack: onPopSwapModal,
    onBroadcast: swapInitParams?.onSwapBroadcast,
  });
  // A value, not a lookup: the review keeps the callback it is confirmed
  // with, so the trade is judged as it stood then, before it clears the form.
  const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const isStockTopUpOnTarget = useSwapStockTopUpOnTarget(
    openerSwapInitParams,
    toAddressInfo.address,
  );
  const onSwapBroadcast = useCallback(
    async (isReviewCurrent?: () => boolean) => {
      // Not the top-up this dialog was opened for: leave it and its opener be.
      if (!isStockTopUpOnTarget) return;
      await closeSwapModalOnBroadcast(isReviewCurrent);
    },
    [closeSwapModalOnBroadcast, isStockTopUpOnTarget],
  );
  const reviewAnalyticsRef = useRef<ISwapReviewAnalytics | undefined>(
    undefined,
  );
  const {
    captureTwapReviewInput,
    preSwapStepsStart,
    preSwapBeforeStepActions,
    rebuildSwapWithSlippage,
    beginGasAccountReviewSession,
    endGasAccountReviewSession,
    beginSwapReview,
    invalidateSwapReview,
    markCurrentGasAccountReviewSubmitted,
  } = useSwapBuildTx({
    isFocused,
    reviewAnalyticsRef,
    onSwapBroadcast,
    // Order attribution must not change the quote's provider pool.
    buildTxSource: isMarketEmbeddedSwap ? ESwapQuoteSource.MARKET : undefined,
    marketSwapApprovalFlowId: isEmbeddedSwap
      ? marketSwapApprovalFlowId
      : undefined,
  });
  const rebuildReviewWithSlippage = useCallback(
    async (slippagePercentage: number) => {
      await rebuildSwapWithSlippage({ slippagePercentage });
      reviewSlippageEditedRef.current = true;
    },
    [rebuildSwapWithSlippage],
  );
  const [quoteResult] = useSwapQuoteCurrentSelectAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [alerts] = useSwapAlertsAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  // Match SwapPageContainer's visit boundary. Pushing a selector/detail
  // above the trade or locking the app keeps the same visit.
  const keepTwapVisit =
    swapTypeSwitch === ESwapTabSwitchType.TWAP &&
    (isFocused ||
      isAppLocked ||
      getRootRoutersLength() > initialRootRouterCountRef.current);
  const twapVisit = useMemo(
    () => (keepTwapVisit ? createTwapVisit() : undefined),
    [keepTwapVisit],
  );
  const hideOrderTypeSelect = !shouldShowSwapOrderTypeSelect({
    pageType,
    swapType: swapTypeSwitch,
  });
  // On phones and tablets a focused pay amount raises a keypad (in-app or
  // system) over the positions, history and recent pairs below it, so only
  // pointer platforms focus it on entry; a tap on the pay card raises it.
  // Embedded in a Market page or the home's trade column, the swap panel is
  // not what the user came for, so it must not take the focus. A page opened
  // to resume an approved trade gets its amount shortly after it opens, and
  // the focus must not land on that trade.
  const autoFocusFromInput =
    !platformEnv.isNative &&
    !platformEnv.isWebMobile &&
    !isEmbeddedSwap &&
    analyticsSwapSource !== ESwapSource.APPROVING_SUCCESS;
  // The pay amount's in-app keypad on phones and tablets: this page's parts
  // tell it where the page's button and column are, and a touch on the page
  // off the pay card puts it away
  const [amountKeypadStore] = useState(() =>
    platformEnv.isNative ? createSwapAmountKeypadStore() : undefined,
  );
  const [{ swapIncognitoMode }] = useSettingsAtom();
  const isSwapOrBridge = isSwapOrBridgeQuoteType(swapTypeSwitch);
  const privacyRegion = usePrivacyRegionCheck(
    isSwapOrBridge && swapIncognitoMode,
  );
  const { checkBeforeAction: checkPrivacyRegion, status: privacyRegionStatus } =
    privacyRegion;
  const [multiplierStatus] = useSwapSelectedTokenMultiplierStatusAtom();
  const [fromMultiplierStatus] = useSwapSelectedFromTokenMultiplierStatusAtom();
  useSwapLimitOrdersVisibilityRefresh({
    enabled: isFocused && swapTypeSwitch === ESwapTabSwitchType.LIMIT,
  });
  const [rateDifference] = useRateDifferenceAtom();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const isFormSourceAccountUnresolved =
    swapFromAddressInfo.isImportedSourceAccountUnresolved;
  // Check custom RPC availability for the from network
  const { isCustomRpcUnavailable } = useCustomRpcAvailability(
    swapFromAddressInfo.networkId,
  );
  const quoteLoading = useSwapQuoteLoading();
  const quoteEventFetching = useSwapQuoteEventFetching();
  const [{ swapRecentTokenPairs }] = useInAppNotificationAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const {
    canPreviewSwapProMarketQuote,
    readScaledSwapLimitReviewAmounts,
    cleanQuoteInterval,
    quoteAction,
    selectFromToken,
    selectRecentTokenPair,
    setSwapUserInputAmount,
  } = useSwapActions().current;
  const [swapFromTokenBalance] = useSwapSelectedFromTokenBalanceAtom();
  const [swapTokenBalanceMeta] = useSwapSelectedTokenBalanceMetaAtom();
  const [, setSwapShouldRefreshQuote] = useSwapShouldRefreshQuoteAtom();
  const [, setSwapBuildTxFetching] = useSwapBuildTxFetchingAtom();
  const [fromSelectTokenAtom] = useSwapSelectFromTokenAtom();
  const [toSelectTokenAtom, setSwapSelectToToken] = useSwapSelectToTokenAtom();
  const hasXmrQuoteAddresses = hasRequiredXmrQuoteAddresses({
    swapType: swapTypeSwitch,
    fromNetworkId: fromSelectTokenAtom?.networkId,
    toNetworkId: toSelectTokenAtom?.networkId,
    fromAccountId: swapFromAddressInfo.accountInfo?.account?.id,
    fromAddress: swapFromAddressInfo.address,
    toAddress: toAddressInfo.address,
  });
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const [currentQuote] = useSwapQuoteCurrentSelectAtom();
  const [, setSwapSteps] = useSwapStepsAtom();
  const [swapToAmount] = useSwapToTokenAmountAtom();
  // Snapshot committed inputs before another route can reseed the shared store.
  useLayoutEffect(() => {
    onInputDraftChange?.({
      fromToken: fromSelectTokenAtom,
      toToken: toSelectTokenAtom,
      fromTokenAmount,
      toTokenAmount: swapToAmount,
    });
  }, [
    fromSelectTokenAtom,
    fromTokenAmount,
    onInputDraftChange,
    swapToAmount,
    toSelectTokenAtom,
  ]);
  const [swapStepData] = useSwapStepsAtom();
  const { selectSwapProToken } = useSwapActions().current;
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const swapProFromToken = useSwapProInputToken();
  const swapProToToken = useSwapProToToken();
  const [swapProInputAmount, setSwapProInputAmount] =
    useSwapProInputAmountAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const [swapProJumpToken] = useSwapProJumpTokenAtom();
  const swapProAccount = useSwapProAccount({ syncAccountNetwork: true });
  const tokenDetailActions = useTokenDetailActions();
  const hasInFlightReviewWork = hasInFlightSwapReviewWork({
    steps: swapStepData.steps,
    preSwapData: swapStepData.preSwapData,
  });
  const hasInFlightReviewWorkRef = useRef(hasInFlightReviewWork);
  hasInFlightReviewWorkRef.current = hasInFlightReviewWork;

  const resetPendingReview = useCallback(() => {
    activeReviewRef.current = undefined;
    invalidateSwapReview();
    endGasAccountReviewSession();
    setSwapBuildTxFetching(false);
    void backgroundApiProxy.serviceGas.abortEstimateFee();
    setSwapSteps({
      steps: [],
      preSwapData: {},
    });
  }, [
    endGasAccountReviewSession,
    invalidateSwapReview,
    setSwapBuildTxFetching,
    setSwapSteps,
  ]);
  const dialogClose = useCallback(
    (reason: ISwapReviewCloseReason = 'user') => {
      activeReviewRef.current = undefined;
      xmrPaymentCheckRef.current = undefined;
      if (reason !== 'user') {
        reviewAnalyticsRef.current?.close(reason);
      }
      invalidateSwapReview();
      reviewQuoteAbortRef.current?.abort();
      if (reviewDialogTimerRef.current !== undefined) {
        clearTimeout(reviewDialogTimerRef.current);
        reviewDialogTimerRef.current = undefined;
        resetPendingReview();
      }
      void dialogRef.current?.close();
    },
    [invalidateSwapReview, resetPendingReview],
  );
  const isMarketPairBlocked = useSwapMarketReviewGuard(
    useCallback(() => {
      if (activeReviewRef.current) dialogClose('reviewChanged');
    }, [dialogClose]),
  );
  useEffect(() => {
    if (
      activeReviewRef.current?.isPrivate &&
      (privacyRegionStatus === 'restricted' ||
        privacyRegionStatus === 'failed') &&
      canRefreshSwapReviewSteps(swapStepData.steps) &&
      !hasSubmittedSwapReviewOrder(swapStepData.preSwapData) &&
      !hasInFlightReviewWork
    ) {
      dialogClose('reviewChanged');
    }
  }, [dialogClose, hasInFlightReviewWork, privacyRegionStatus, swapStepData]);
  const shouldCloseReviewOnFocusLoss = useCallback(
    () =>
      shouldCloseSwapReviewOnFocusLoss({
        isFocused: isFocusedRef.current,
        isAppLocked: isAppLockedRef.current,
        hasInFlightReviewWork: hasInFlightReviewWorkRef.current,
        initialRootRouterCount: initialRootRouterCountRef.current,
        currentRootRouterCount: getRootRoutersLength(),
      }),
    [],
  );
  useEffect(() => {
    if (shouldCloseReviewOnFocusLoss()) {
      dialogClose('focusLost');
    }
  }, [dialogClose, isAppLocked, isFocused, shouldCloseReviewOnFocusLoss]);
  useEffect(
    () => () => {
      dialogClose('reviewChanged');
    },
    [dialogClose],
  );
  useLayoutEffect(() => {
    if (reviewContextKey === undefined) {
      return;
    }
    return () => {
      reviewGenerationRef.current += 1;
      dialogClose('reviewChanged');
      resetPendingReview();
    };
  }, [dialogClose, resetPendingReview, reviewContextKey]);

  const swapFromTokenRef = useRef<ISwapToken | undefined>(undefined);
  if (swapFromTokenRef.current !== fromSelectTokenAtom) {
    swapFromTokenRef.current = fromSelectTokenAtom;
  }
  const swapToTokenRef = useRef<ISwapToken | undefined>(undefined);
  if (swapToTokenRef.current !== toSelectTokenAtom) {
    swapToTokenRef.current = toSelectTokenAtom;
  }

  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(swapTypeSwitch, platformEnv.isNative);
  }, [swapTypeSwitch]);
  const swapTabSelectionRef = useSwapTabSelection(
    storeName === EJotaiContextStoreNames.swap && !focusSwapPro
      ? swapTypeSwitch
      : undefined,
    fromSelectTokenAtom,
    toSelectTokenAtom,
  );
  const [marketPresetTokenContext, setMarketPresetTokenContext] = useState<
    IMarketPresetTokenContext | undefined
  >(
    () =>
      swapInitParams?.marketPresetToken ?? swapProJumpToken.marketPresetToken,
  );
  const incomingMarketPresetToken =
    swapInitParams?.marketPresetToken ?? swapProJumpToken.marketPresetToken;
  const {
    defaultTokensFromType,
    isLoading,
    speedConfig,
    speedConfigReady,
    balanceLoading,
    isMEV,
    hasEnoughBalance,
    supportSpeedSwap,
  } = useSwapProTokenInit(historyChannelIntent);

  const isSwapProAccountContextReady = useMemo(() => {
    if (!speedConfigReady || !swapProSelectToken || !swapProFromToken) {
      return false;
    }
    if (swapProDirection === ESwapDirection.SELL) {
      return equalTokenNoCaseSensitive({
        token1: swapProFromToken,
        token2: swapProSelectToken,
      });
    }
    return defaultTokensFromType.some((token) =>
      equalTokenNoCaseSensitive({
        token1: token,
        token2: swapProFromToken,
      }),
    );
  }, [
    defaultTokensFromType,
    speedConfigReady,
    swapProDirection,
    swapProFromToken,
    swapProSelectToken,
  ]);

  useEffect(() => {
    if (incomingMarketPresetToken) {
      setMarketPresetTokenContext(incomingMarketPresetToken);
    }
  }, [
    incomingMarketPresetToken,
    incomingMarketPresetToken?.contractAddress,
    incomingMarketPresetToken?.isNative,
    incomingMarketPresetToken?.networkId,
  ]);

  const isSwapProMarketPresetToken = useMemo(
    () =>
      !!(
        focusSwapPro &&
        marketPresetTokenContext &&
        swapProSelectToken &&
        equalTokenNoCaseSensitive({
          token1: swapProSelectToken,
          token2: marketPresetTokenContext,
        })
      ),
    [focusSwapPro, marketPresetTokenContext, swapProSelectToken],
  );
  const swapProMarketPresetTokenContext = useMemo<
    IMarketPresetTokenContext | undefined
  >(() => {
    if (
      !focusSwapPro ||
      swapProTradeType !== ESwapProTradeType.MARKET ||
      !swapProSelectToken
    ) {
      return undefined;
    }

    if (isSwapProMarketPresetToken) {
      return marketPresetTokenContext;
    }

    return {
      networkId: swapProSelectToken.networkId,
      contractAddress: swapProSelectToken.contractAddress,
      isNative: swapProSelectToken.isNative,
    };
  }, [
    focusSwapPro,
    isSwapProMarketPresetToken,
    marketPresetTokenContext,
    swapProSelectToken,
    swapProTradeType,
  ]);
  useEffect(() => {
    if (
      focusSwapPro &&
      marketPresetTokenContext &&
      swapProSelectToken &&
      !isSwapProMarketPresetToken
    ) {
      setMarketPresetTokenContext(undefined);
    }
  }, [
    focusSwapPro,
    isSwapProMarketPresetToken,
    marketPresetTokenContext,
    swapProSelectToken,
  ]);

  const swapProMarketPresetTradeSide =
    swapProDirection === ESwapDirection.SELL
      ? EMarketPresetTradeSide.SELL
      : EMarketPresetTradeSide.BUY;
  const swapProMarketPresetSettings = useMarketPresetSettings({
    networkId: swapProMarketPresetTokenContext?.networkId,
    defaultSlippage: speedConfig?.slippage,
    tradeSide: swapProMarketPresetTradeSide,
    speedConfig,
    speedConfigReady,
  });
  const isSwapProReviewMarketPresetEnabled =
    focusSwapPro &&
    swapProTradeType === ESwapProTradeType.MARKET &&
    swapProMarketPresetSettings.enabled;
  const showSwapProReviewCustomNetworkFeeOption =
    isSwapProReviewMarketPresetEnabled
      ? shouldShowMarketPresetReviewCustomNetworkFeeOption(
          swapProMarketPresetSettings,
        )
      : undefined;
  const swapProReviewDefaultNetworkFeeLevel = isSwapProReviewMarketPresetEnabled
    ? swapProMarketPresetSettings.selectedNetworkFeeLevel
    : undefined;
  const swapProReviewDefaultCustomPriorityFee =
    isSwapProReviewMarketPresetEnabled
      ? swapProMarketPresetSettings.selectedPriorityFeeOverride
      : undefined;
  const isSwapProMarketPresetLoading =
    focusSwapPro &&
    swapProTradeType === ESwapProTradeType.MARKET &&
    !!swapProMarketPresetTokenContext &&
    swapProMarketPresetSettings.isLoading;
  const marketPresetSwapOverrideToken = useMemo(() => {
    if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
      return undefined;
    }
    if (focusSwapPro) {
      return swapProMarketPresetTokenContext;
    }
    return marketPresetTokenContext;
  }, [
    focusSwapPro,
    marketPresetTokenContext,
    swapProMarketPresetTokenContext,
    swapTypeSwitch,
  ]);

  // Reactively resolve Market preset overrides based on which side the market token sits on.
  // Lets Swap and Swap Pro pick up BUY vs SELL preset as the user flips sides.
  useMarketPresetSwapOverridesEffect({
    marketPresetToken: marketPresetSwapOverrideToken,
    speedConfig: focusSwapPro ? speedConfig : undefined,
    speedConfigReady: focusSwapPro ? speedConfigReady : undefined,
  });
  const currentQuoteRes = currentQuote;
  const fromSelectToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProFromToken;
    }
    return fromSelectTokenAtom;
  }, [focusSwapPro, fromSelectTokenAtom, swapProFromToken]);
  const toSelectToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProToToken;
    }
    return toSelectTokenAtom;
  }, [focusSwapPro, toSelectTokenAtom, swapProToToken]);

  const fromTokenBalance = useMemo(() => {
    if (focusSwapPro) {
      return swapProFromToken?.balanceParsed;
    }
    return swapFromTokenBalance;
  }, [focusSwapPro, swapFromTokenBalance, swapProFromToken?.balanceParsed]);
  const fromSelectTokenAccountAddress = useMemo(() => {
    if (!fromSelectToken || !('accountAddress' in fromSelectToken)) {
      return undefined;
    }
    return fromSelectToken.accountAddress;
  }, [fromSelectToken]);
  const fallbackFromTokenBalance = useMemo(() => {
    if (
      !fromSelectToken?.balanceParsed ||
      !fromSelectTokenAccountAddress ||
      !swapFromAddressInfo.address ||
      !equalsIgnoreCase(
        fromSelectTokenAccountAddress,
        swapFromAddressInfo.address,
      )
    ) {
      return undefined;
    }
    return fromSelectToken.balanceParsed;
  }, [
    fromSelectTokenAccountAddress,
    fromSelectToken?.balanceParsed,
    swapFromAddressInfo.address,
  ]);
  const safeFromTokenBalanceAmount = useMemo(() => {
    const verifiedBalance = resolveVerifiedSwapBalance({
      balance: fromTokenBalance,
      balanceMeta: swapTokenBalanceMeta.from,
      token: fromSelectToken,
      accountAddress: swapFromAddressInfo.address,
      accountIdentity: buildSwapBalanceAccountIdentity(
        swapFromAddressInfo.activeAccount,
      ),
      isAddressInfoReady: swapFromAddressInfo.isAddressInfoReady,
      isSourceAccountUnresolved: isFormSourceAccountUnresolved,
    });
    if (isFormSourceAccountUnresolved === undefined) {
      return getSwapSafeInputBalanceAmount({
        // The Swap balance atom keeps the previous token's figure until the
        // new token's detail loads, so only a figure recorded for this token
        // and account may fill Max or stages. Swap Pro reads its own balance.
        balance: focusSwapPro ? fromTokenBalance : verifiedBalance,
        fallbackBalance: fallbackFromTokenBalance,
      });
    }
    return getSwapSafeInputBalanceAmount({ balance: verifiedBalance });
  }, [
    fallbackFromTokenBalance,
    focusSwapPro,
    fromSelectToken,
    fromTokenBalance,
    isFormSourceAccountUnresolved,
    swapFromAddressInfo.activeAccount,
    swapFromAddressInfo.address,
    swapFromAddressInfo.isAddressInfoReady,
    swapTokenBalanceMeta.from,
  ]);
  const [swapNativeTokenReserveGas] = useSwapNativeTokenReserveGasAtom();
  const swapSlippageRef = useRef(slippageItem);
  if (swapSlippageRef.current !== slippageItem) {
    swapSlippageRef.current = slippageItem;
  }
  const InTabDialog = useInTabDialog();
  const InModalDialog = useInModalDialog();
  const reviewDialogController = useMemo(() => {
    if (pageType !== EPageType.modal) {
      return InTabDialog;
    }
    // Native navigation headers live outside the page portal.
    if (platformEnv.isNative) {
      return Dialog;
    }
    return InModalDialog;
  }, [InModalDialog, InTabDialog, pageType]);
  const swapStepsRef = useRef<ISwapStep[]>([]);
  if (
    swapStepsRef.current !== swapStepData.steps ||
    swapStepsRef.current.length !== swapStepData.steps.length
  ) {
    swapStepsRef.current = [...swapStepData.steps];
  }

  const quoteResultRef = useRef<IFetchQuoteResult | undefined>(undefined);
  if (quoteResultRef.current !== swapStepData.quoteResult) {
    quoteResultRef.current = swapStepData.quoteResult;
  }

  const selectedReviewTokensRef = useRef({
    from: fromSelectToken,
    to: toSelectToken,
    multiplierStatus,
  });
  selectedReviewTokensRef.current = {
    from: fromSelectToken,
    to: toSelectToken,
    multiplierStatus,
  };

  const preSwapDataRef = useRef<ISwapPreSwapData | undefined>(undefined);
  if (preSwapDataRef.current !== swapStepData.preSwapData) {
    preSwapDataRef.current = swapStepData.preSwapData;
  }
  const reviewInputIdentity = {
    accountId: swapFromAddressInfo.accountInfo?.account?.id,
    fromAddress: swapFromAddressInfo.address,
    toAddress: toAddressInfo.address,
    fromToken: [
      fromSelectToken?.networkId,
      fromSelectToken?.contractAddress,
      fromSelectToken?.balanceMultiplier,
    ],
    toToken: [
      toSelectToken?.networkId,
      toSelectToken?.contractAddress,
      toSelectToken?.balanceMultiplier,
    ],
    fromAmount: fromTokenAmount.value,
    toAmount: swapToAmount.value,
  };
  const reviewInput = {
    identity: reviewInputIdentity,
    quote: currentQuoteRes,
    quoteRequestId: quoteActionLock.quoteRequestId,
  };
  const reviewInputRef = useRef(reviewInput);
  reviewInputRef.current = reviewInput;

  const onSelectToken = useCallback(
    (type: ESwapDirectionType, autoSearch?: boolean) => {
      dismissKeyboard();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapTokenSelect,
        params: {
          type,
          storeName,
          autoSearch,
        },
      });
    },
    [navigation, storeName],
  );

  const onProSelectToken = useCallback(
    (autoSearch?: boolean) => {
      dismissKeyboard();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapProSelectToken,
        params: {
          storeName,
          autoSearch,
        },
      });
    },
    [navigation, storeName],
  );

  const openProMarketDetail = useCallback(
    (resolvedToken: ISwapToken) => {
      dismissKeyboard();
      // Clear token detail before navigation to avoid stale data
      tokenDetailActions.current.clearTokenDetail();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapProMarketDetail,
        params: {
          tokenAddress: resolvedToken.contractAddress,
          network: resolvedToken.networkId,
          isNative: resolvedToken.isNative,
          ...(resolvedToken.isStock
            ? { stockId: resolveMarketStockId(resolvedToken) }
            : undefined),
          from: EEnterWay.SwapPro,
          disableTrade: true,
          showFavoriteButton: false,
        },
      });
    },
    [navigation, tokenDetailActions],
  );
  const { onOpenMarketDetail: onProMarketDetail } = useSwapMarketDetailToken({
    token: swapProSelectToken,
    onOpen: openProMarketDetail,
  });

  const onSelectRecentTokenPairs = useCallback(
    ({
      fromToken: fromTokenPair,
      toToken: toTokenPair,
    }: {
      fromToken: ISwapToken;
      toToken: ISwapToken;
    }) => {
      void selectRecentTokenPair({
        fromToken: fromTokenPair,
        toToken: toTokenPair,
      });
      defaultLogger.swap.selectToken.selectToken({
        selectFrom: ESwapSelectTokenSource.RECENT_SELECT,
        tokenListType: getSwapAnalyticsTokenListType({
          swapType: swapTypeSwitch,
        }),
      });
    },
    [selectRecentTokenPair, swapTypeSwitch],
  );
  const onOpenProviderList = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapProviderSelect,
      params: {
        storeName,
      },
    });
  }, [navigation, storeName]);

  const onToAnotherAddressModal = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapToAnotherAddress,
      params: {
        storeName,
      },
    });
  }, [navigation, storeName]);

  const refreshAction = useCallback(() => {
    if (isFormSourceAccountUnresolved) return;
    void quoteAction(
      swapSlippageRef.current,
      swapFromAddressInfo?.address,
      swapFromAddressInfo?.accountInfo?.account?.id,
      undefined,
      undefined,
      quoteResult?.kind ?? ESwapQuoteKind.SELL,
      undefined,
      toAddressInfo?.address,
    );
  }, [
    isFormSourceAccountUnresolved,
    quoteAction,
    swapFromAddressInfo?.address,
    swapFromAddressInfo?.accountInfo?.account?.id,
    quoteResult?.kind,
    toAddressInfo?.address,
  ]);

  const fromNetworkId = fromSelectToken?.networkId;
  const baseReserveGas = swapNativeTokenReserveGas.find(
    (item) => item.networkId === fromNetworkId,
  )?.reserveGas;
  const reserveGas =
    baseReserveGas !== undefined && swapTypeSwitch === ESwapTabSwitchType.TWAP
      ? baseReserveGas * 3
      : baseReserveGas;
  const shouldReserveFromTokenGas = shouldReserveSwapGas(fromSelectToken);

  const maxAccountId = focusSwapPro
    ? swapProAccount.result?.id
    : swapFromAddressInfo.accountInfo?.account?.id;
  const maxAccountAddress = focusSwapPro
    ? swapProAccount.result?.addressDetail.address
    : swapFromAddressInfo.address;
  const applyMaxAmount = useCallback(
    (rawAmount: string) => {
      const maxAmountSnapshot = buildSwapMaxAmountSnapshot({
        rawAmount,
        token: fromSelectToken,
        accountId: maxAccountId,
        accountAddress: maxAccountAddress,
      });
      if (!maxAmountSnapshot) return;
      if (focusSwapPro && swapProTradeType === ESwapProTradeType.MARKET) {
        setSwapProInputAmount(
          maxAmountSnapshot.displayAmount,
          maxAmountSnapshot,
        );
      } else {
        setSwapUserInputAmount(ESwapDirectionType.FROM, {
          value: maxAmountSnapshot.displayAmount,
          isInput: true,
          maxAmountSnapshot,
        });
      }
    },
    [
      focusSwapPro,
      fromSelectToken,
      maxAccountAddress,
      maxAccountId,
      setSwapUserInputAmount,
      setSwapProInputAmount,
      swapProTradeType,
    ],
  );

  const isXmrFromNetwork = isXmrSwapNetwork(fromNetworkId);
  const canUseXmrMax =
    isXmrFromNetwork &&
    fromSelectToken?.isNative &&
    isSwapOrBridge &&
    isFocused &&
    !isAppLocked &&
    !focusSwapPro &&
    !isFormSourceAccountUnresolved &&
    swapFromAddressInfo.isAddressInfoReady &&
    swapFromAddressInfo.networkId === fromNetworkId;
  const xmrMaxSnapshot = fromTokenAmount.maxAmountSnapshot;
  const currentXmrMax =
    xmrMaxSnapshot &&
    isSwapMaxAmountCurrent({
      snapshot: xmrMaxSnapshot,
      displayAmount: fromTokenAmount.value,
      token: fromSelectToken,
      accountAddress: maxAccountAddress,
      accountId: maxAccountId,
    })
      ? xmrMaxSnapshot
      : undefined;
  const xmrPaymentAmount = currentXmrMax?.rawAmount ?? fromTokenAmount.value;
  const verifiedXmrBalance = canUseXmrMax
    ? resolveVerifiedSwapBalance({
        balance: swapFromTokenBalance,
        balanceMeta: swapTokenBalanceMeta.from,
        token: fromSelectToken,
        accountAddress: maxAccountAddress,
        accountIdentity: buildSwapBalanceAccountIdentity(
          swapFromAddressInfo.activeAccount,
        ),
        isAddressInfoReady: swapFromAddressInfo.isAddressInfoReady,
      })
    : undefined;
  const { status: xmrPaymentStatus, retry: retryXmrPaymentCheck } =
    useSwapXmrPaymentCheck({
      networkId: canUseXmrMax && toSelectToken ? fromNetworkId : undefined,
      accountId: maxAccountId,
      fromAddress: maxAccountAddress,
      amount: xmrPaymentAmount,
      balance: verifiedXmrBalance,
    });
  const onBalanceMaxPress = useCallback(() => {
    if (!fromSelectToken) return;
    if (isXmrFromNetwork && !canUseXmrMax) return;
    if (focusSwapPro || isXmrFromNetwork) {
      if (multiplierStatus !== 'ready') return;
    } else if (isSwapBalanceScaleUnknown(fromSelectToken, swapTypeSwitch)) {
      // No balance number is on screen yet, so there is nothing to fill. Once
      // one is, Max copies it; a check still running for either token only
      // holds the quote back.
      return;
    }

    const balance = isXmrFromNetwork
      ? getSwapSafeInputBalanceAmount({ balance: verifiedXmrBalance })
      : safeFromTokenBalanceAmount;
    if (!balance) return;

    const decimals = isXmrFromNetwork ? XMR_DECIMALS : fromSelectToken.decimals;
    let maxAmount = balance;
    if (shouldReserveFromTokenGas) {
      const result = resolveSwapMaxAmountWithGasReserve({
        balance,
        reserveGas,
        decimals,
      });
      if (result.notice === 'reserveExceedsBalance' && reserveGas) {
        Toast.message({
          title: intl.formatMessage(
            { id: ETranslations.swap_max_insufficient_for_network_fees__msg },
            {
              token: fromSelectToken.symbol,
              amount: numberFormat(reserveGas.toString(), {
                formatter: 'balance',
              }),
            },
          ),
        });
      } else if (result.notice === 'reserveUnknown') {
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.swap_native_token_max_tip,
          }),
        });
        if (isXmrFromNetwork) return;
      }
      maxAmount = result.maxAmount;
    }
    if (!maxAmount.isFinite()) return;
    const rawAmount = maxAmount
      .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
      .toFixed();
    if (
      isXmrFromNetwork &&
      currentXmrMax?.rawAmount === rawAmount &&
      (xmrPaymentStatus === 'insufficient' || xmrPaymentStatus === 'checking')
    ) {
      // Reapplying Max would replace the snapshot and restart the quote.
      retryXmrPaymentCheck();
      return;
    }
    applyMaxAmount(rawAmount);
  }, [
    applyMaxAmount,
    canUseXmrMax,
    currentXmrMax,
    focusSwapPro,
    fromSelectToken,
    intl,
    isXmrFromNetwork,
    multiplierStatus,
    reserveGas,
    retryXmrPaymentCheck,
    safeFromTokenBalanceAmount,
    shouldReserveFromTokenGas,
    swapTypeSwitch,
    verifiedXmrBalance,
    xmrPaymentStatus,
  ]);

  const onSelectPercentageStage = useCallback(
    (stage: number) => {
      if (stage === 100) {
        onBalanceMaxPress();
        return;
      }
      // Only the paying token's multiplier is needed to fill a share of its
      // balance; a pending check on the receiving token only defers quoting.
      if (!safeFromTokenBalanceAmount) {
        return;
      }
      if (focusSwapPro || isXmrFromNetwork) {
        if (multiplierStatus !== 'ready') return;
      } else if (
        fromMultiplierStatus !== 'ready' ||
        isSwapBalanceScaleUnknown(fromSelectToken, swapTypeSwitch)
      ) {
        return;
      }
      // A share of the balance is only as precise as the balance the user
      // reads, the same grid the Pro slider drags on. Filling every token
      // decimal gives an amount too long to read; 100% above is the one stage
      // that must be exact.
      const displayAmount = calcSwapPercentageStageAmount({
        percent: stage,
        availableBalance: safeFromTokenBalanceAmount,
        decimals: fromSelectToken?.decimals,
        balanceMultiplier: fromSelectToken?.balanceMultiplier,
      });
      if (
        displayAmount !== undefined &&
        validateAmountInput(
          displayAmount,
          getSwapDisplayDecimals(
            fromSelectToken?.decimals,
            fromSelectToken?.balanceMultiplier,
          ),
        )
      ) {
        if (focusSwapPro && swapProTradeType === ESwapProTradeType.MARKET) {
          setSwapProInputAmount(displayAmount);
        } else {
          setSwapUserInputAmount(ESwapDirectionType.FROM, {
            value: displayAmount,
            isInput: true,
          });
        }
      }
    },
    [
      safeFromTokenBalanceAmount,
      fromSelectToken,
      fromMultiplierStatus,
      multiplierStatus,
      focusSwapPro,
      isXmrFromNetwork,
      swapProTradeType,
      swapTypeSwitch,
      onBalanceMaxPress,
      setSwapProInputAmount,
      setSwapUserInputAmount,
    ],
  );

  const isWrapped = useMemo(
    () =>
      checkWrappedTokenPair({
        fromToken: fromSelectToken,
        toToken: toSelectToken,
      }) || currentQuoteRes?.isWrapped,
    [fromSelectToken, toSelectToken, currentQuoteRes?.isWrapped],
  );

  const supportPreBuild = supportsSwapReviewPreBuild({
    quote: currentQuoteRes,
    fromToken: fromSelectToken,
    toToken: toSelectToken,
  });

  const reviewStepTexts = useMemo(
    () => ({
      wrap: intl.formatMessage({
        id: ETranslations.swap_page_button_wrap,
      }),
      approveAndSwap: intl.formatMessage({
        id: ETranslations.swap_page_approve_and_swap,
      }),
      approveAndSign: intl.formatMessage({
        id: ETranslations.swap_page_approve_and_sign,
      }),
      revokeApprove: intl.formatMessage(
        {
          id: ETranslations.global_revoke_approve,
        },
        {
          symbol: fromSelectToken?.symbol,
        },
      ),
      approveToken: intl.formatMessage(
        {
          id: ETranslations.swap_page_approve_button,
        },
        {
          token: fromSelectToken?.symbol,
        },
      ),
      approveTokenWithTarget: intl.formatMessage(
        {
          id: ETranslations.swap_page_approve_button,
        },
        {
          token: fromSelectToken?.symbol,
          target: currentQuoteRes?.info.providerName,
        },
      ),
      signAndSubmit: intl.formatMessage({
        id: ETranslations.swap_review_sign_and_submit,
      }),
      sign: intl.formatMessage({
        id: ETranslations.global_sign,
      }),
      confirmSwap: intl.formatMessage({
        id: ETranslations.swap_review_confirm_swap,
      }),
      swap: intl.formatMessage({
        id: ETranslations.global_swap,
      }),
    }),
    [currentQuoteRes?.info.providerName, fromSelectToken?.symbol, intl],
  );

  const parseQuoteResultToSteps = useCallback(
    (
      stockReviewToken?: ISwapToken,
      reviewTokens?: ISwapReviewTokens,
      scaledLimitAmounts?: ISwapLimitRawAmounts,
    ) => {
      if (!currentQuoteRes) {
        return;
      }

      const isSwapProMarket = Boolean(
        focusSwapPro && swapProTradeType === ESwapProTradeType.MARKET,
      );
      const reviewTokenAmounts = resolveSwapReviewTokenAmounts({
        isSwapProMarket,
        swapProInputAmount,
        swapFromAmount: fromTokenAmount.value,
        swapToAmount: swapToAmount.value,
        quoteToAmount: currentQuoteRes.toAmount,
      });
      const limitFromAmount =
        fromSelectToken && reviewTokenAmounts.fromTokenAmount
          ? getSwapRawInputAmount(
              reviewTokenAmounts.fromTokenAmount,
              fromSelectToken,
              'down',
            )
          : undefined;
      const limitToAmount =
        toSelectToken && reviewTokenAmounts.toTokenAmount
          ? getSwapRawInputAmount(
              reviewTokenAmounts.toTokenAmount,
              toSelectToken,
              'up',
            )
          : undefined;

      const reviewRateDifference = isSwapProMarket
        ? buildSwapRateDifference({
            fromTokenPrice: fromSelectToken?.price,
            toTokenPrice: toSelectToken?.price,
            fromTokenCurrency: fromSelectToken?.currency,
            toTokenCurrency: toSelectToken?.currency,
            defaultTokenCurrency: settingsPersistAtom.currencyInfo.id,
            currencyMap,
            instantRate: getSwapDisplayRate(
              currentQuoteRes.instantRate ?? '',
              fromSelectToken?.balanceMultiplier,
              toSelectToken?.balanceMultiplier,
            ),
          })
        : rateDifference;
      const shouldFallback =
        SwapBuildShouldFallBackNetworkIds.includes(
          fromSelectToken?.networkId ?? '',
        ) || isCustomRpcUnavailable;

      const nextReviewState = buildSwapReviewState({
        accountId: swapFromAddressInfo.accountInfo?.account?.id,
        networkId: swapFromAddressInfo.networkId,
        batchApproveAndSwapEnabled:
          settingsPersistAtom.swapBatchApproveAndSwap &&
          (!shouldFallback || currentQuoteRes.expiredTime === undefined),
        fromToken: fromSelectToken,
        toToken: toSelectToken,
        stockReviewToken,
        reviewTokens,
        fromTokenAmount:
          scaledLimitAmounts?.fromTokenAmount ??
          (currentQuoteRes.protocol === EProtocolOfExchange.LIMIT
            ? limitFromAmount
            : undefined) ??
          currentQuoteRes.fromAmount ??
          limitFromAmount,
        toTokenAmount:
          scaledLimitAmounts?.toTokenAmount ??
          (currentQuoteRes.protocol === EProtocolOfExchange.LIMIT &&
          !isSwapProMarket
            ? limitToAmount
            : undefined) ??
          currentQuoteRes.toAmount ??
          limitToAmount,
        quoteResult: currentQuoteRes,
        swapType: getSwapExecutionTypeFromQuoteResult(currentQuoteRes),
        shouldFallback,
        supportPreBuild,
        slippage: swapSlippageRef.current.value,
        rateDifference: reviewRateDifference,
        defaultTokenCurrency: settingsPersistAtom.currencyInfo.id,
        currencyMap,
        texts: reviewStepTexts,
      });

      setSwapSteps({
        steps: [...nextReviewState.steps],
        preSwapData: {
          ...nextReviewState.preSwapData,
          reviewQuoteExpiryKey: generateUUID(),
        },
        quoteResult: { ...(nextReviewState.quoteResult as IFetchQuoteResult) },
      });
    },
    [
      currentQuoteRes,
      setSwapSteps,
      fromSelectToken,
      toSelectToken,
      focusSwapPro,
      swapProTradeType,
      swapProInputAmount,
      fromTokenAmount.value,
      swapToAmount.value,
      swapFromAddressInfo.accountInfo?.account?.id,
      swapFromAddressInfo.networkId,
      settingsPersistAtom.swapBatchApproveAndSwap,
      settingsPersistAtom.currencyInfo.id,
      currencyMap,
      supportPreBuild,
      isCustomRpcUnavailable,
      rateDifference,
      reviewStepTexts,
    ],
  );
  const startCheckedReview = useCallback(
    async (
      values: Parameters<typeof preSwapStepsStart>[0],
      {
        onCancelConfirmation,
        isExplicitConfirmation,
      }: {
        onCancelConfirmation?: () => void;
        isExplicitConfirmation?: boolean;
      } = {},
    ) => {
      const review = activeReviewRef.current;
      if (!review || !values || isMarketPairBlocked()) return;
      if (review.isPrivate) {
        if (review.isCheckingPrivacy) return;
        review.isCheckingPrivacy = true;
        const input = reviewInputRef.current.identity;
        try {
          const verdict = await checkPrivacyRegion();
          if (activeReviewRef.current !== review) return;
          if (verdict === 'restricted' || verdict === 'failed') {
            dialogClose('reviewChanged');
            return;
          }
          if (
            verdict !== 'allowed' ||
            quoteResultRef.current !== values.quoteResult ||
            preSwapDataRef.current !== values.preSwapData ||
            !isEqual(reviewInputRef.current.identity, input) ||
            !isEqual(swapStepsRef.current, values.steps) ||
            values.isQuoteValid?.() === false
          ) {
            onCancelConfirmation?.();
            return;
          }
        } finally {
          review.isCheckingPrivacy = false;
        }
      }
      if (isExplicitConfirmation) markCurrentGasAccountReviewSubmitted();
      await preSwapStepsStart(values);
    },
    [
      checkPrivacyRegion,
      dialogClose,
      isMarketPairBlocked,
      markCurrentGasAccountReviewSubmitted,
      preSwapStepsStart,
    ],
  );

  const onActionHandler = useCallback(
    (
      isQuoteValid?: ISwapReviewQuoteValidity,
      onCancelConfirmation?: () => void,
    ) => {
      const data = preSwapDataRef.current;
      const selected = selectedReviewTokensRef.current;
      if (
        data &&
        (selected.multiplierStatus !== 'ready' ||
          !isSwapReviewMultiplierCurrent(data.fromToken, selected.from) ||
          !isSwapReviewMultiplierCurrent(data.toToken, selected.to))
      ) {
        dialogClose('reviewChanged');
        Toast.message({
          title: intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        });
        return;
      }
      if (
        (!isQuoteValid || isQuoteValid()) &&
        swapStepsRef.current.length > 0 &&
        preSwapDataRef.current &&
        quoteResultRef.current
      ) {
        void startCheckedReview(
          {
            steps: swapStepsRef.current,
            preSwapData: preSwapDataRef.current,
            quoteResult: quoteResultRef.current,
            isQuoteValid,
          },
          { onCancelConfirmation, isExplicitConfirmation: true },
        );
      }
    },
    [dialogClose, intl, startCheckedReview],
  );

  const onActionHandlerBefore = useCallback(
    (
      isQuoteValid?: ISwapReviewQuoteValidity,
      onCancelConfirmation?: () => void,
    ) => {
      if (isQuoteValid && !isQuoteValid()) {
        return;
      }
      const reviewQuote = quoteResultRef.current;
      if (reviewQuote?.networkCostExceedInfo && !reviewQuote.allowanceResult) {
        let percentage = reviewQuote.networkCostExceedInfo?.exceedPercent;
        const netCost = new BigNumber(
          reviewQuote.networkCostExceedInfo?.cost ?? '0',
        );
        if (
          reviewQuote.protocol === EProtocolOfExchange.LIMIT &&
          netCost.gt(0)
        ) {
          const rawToAmount = new BigNumber(
            preSwapDataRef.current?.toTokenAmount ?? '',
          );
          const calculateNetworkCostExceedPercent = rawToAmount.gt(0)
            ? netCost.dividedBy(rawToAmount)
            : undefined;
          if (calculateNetworkCostExceedPercent?.lte(0.1)) {
            onActionHandler(isQuoteValid, onCancelConfirmation);
            return;
          }
          percentage =
            calculateNetworkCostExceedPercent?.multipliedBy(100).toFixed(2) ??
            percentage;
        }
        const reviewGeneration = reviewGenerationRef.current;
        let confirmed = false;
        Dialog.confirm({
          title: intl.formatMessage({
            id: ETranslations.swap_network_cost_dialog_title,
          }),
          description: intl.formatMessage(
            {
              id: ETranslations.swap_network_cost_dialog_description,
            },
            {
              number: ` ${percentage}%`,
            },
          ),
          renderContent: (
            <TransactionLossNetworkFeeExceedDialog
              protocol={reviewQuote.protocol ?? EProtocolOfExchange.SWAP}
              networkCostExceedInfo={{
                ...reviewQuote.networkCostExceedInfo,
                exceedPercent: percentage,
              }}
            />
          ),
          onConfirmText: intl.formatMessage({
            id: ETranslations.global_continue,
          }),
          onConfirm: () => {
            if (
              reviewGeneration === reviewGenerationRef.current &&
              quoteResultRef.current === reviewQuote
            ) {
              confirmed = true;
              onActionHandler(isQuoteValid, onCancelConfirmation);
            }
          },
          onClose: () => {
            if (!confirmed) onCancelConfirmation?.();
          },
        });
      } else {
        onActionHandler(isQuoteValid, onCancelConfirmation);
      }
    },
    [intl, onActionHandler],
  );

  const handleConfirm = useCallback(
    async (
      isQuoteValid?: ISwapReviewQuoteValidity,
      onCancelConfirmation?: () => void,
    ) => {
      onActionHandlerBefore(isQuoteValid, onCancelConfirmation);
    },
    [onActionHandlerBefore],
  );

  const handleSelectAccountClick = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.AccountManagerStacks, {
      screen: EAccountManagerStacksRoutes.AccountSelectorStack,
      params: {
        num: 0,
        sceneName: EAccountSelectorSceneName.swap,
        editable: true,
        linkNetwork: true,
      },
    });
  }, [navigation]);

  const onPreSwap = useCallback(
    async (stockReviewToken?: ISwapToken, reviewTokens?: ISwapReviewTokens) => {
      if (reviewDialogTimerRef.current !== undefined || isMarketPairBlocked()) {
        return;
      }
      if (focusSwapPro && !swapProAccount?.result?.addressDetail.address) {
        handleSelectAccountClick();
        return;
      }
      if (isSwapProMarketPresetLoading) {
        return;
      }
      if (
        multiplierStatus !== 'ready' ||
        !currentQuoteRes ||
        (focusSwapPro &&
          swapProTradeType === ESwapProTradeType.MARKET &&
          !canPreviewSwapProMarketQuote(
            currentQuoteRes,
            swapProAccount?.result?.addressDetail.address,
            swapProAccount?.result?.id,
          )) ||
        !isSwapReviewMultiplierCurrent(
          currentQuoteRes.fromTokenInfo,
          fromSelectToken,
        ) ||
        !isSwapReviewMultiplierCurrent(
          currentQuoteRes.toTokenInfo,
          toSelectToken,
        )
      ) {
        return;
      }
      const initialReviewIdentity = reviewInputRef.current.identity;
      if (
        isFormSourceAccountUnresolved !== undefined &&
        (isFormSourceAccountUnresolved ||
          !initialReviewIdentity.accountId ||
          !initialReviewIdentity.fromAddress ||
          !quoteActionLock.quoteRequestId ||
          quoteActionLock.quoteRequestId !==
            reviewInputRef.current.quoteRequestId ||
          quoteActionLock.accountId !== initialReviewIdentity.accountId ||
          quoteActionLock.address !== initialReviewIdentity.fromAddress)
      ) {
        return;
      }
      const isReviewInputCurrent = () =>
        !isMarketPairBlocked() &&
        isFocusedRef.current &&
        !isAppLockedRef.current &&
        !activeReviewRef.current &&
        reviewInputRef.current.quote === currentQuoteRes &&
        reviewInputRef.current.quoteRequestId ===
          quoteActionLock.quoteRequestId &&
        isEqual(initialReviewIdentity, reviewInputRef.current.identity);
      const isPrivate =
        isSwapOrBridge && (quoteActionLock.incognito ?? swapIncognitoMode);
      if (isPrivate) {
        const verdict = await checkPrivacyRegion();
        if (verdict !== 'allowed' || !isReviewInputCurrent()) {
          return;
        }
      }
      const payNetworkId = currentQuoteRes.fromTokenInfo.networkId;
      const hasCheckedQuoteAmount =
        isXmrSwapNetwork(payNetworkId) &&
        readXmrSwapInputAmountAtomic(xmrPaymentAmount) ===
          readXmrSwapAmountAtomic(currentQuoteRes.fromAmount);
      if (
        hasCheckedQuoteAmount &&
        (xmrPaymentStatus === 'insufficient' || xmrPaymentStatus === 'checking')
      )
        return;
      if (
        isXmrSwapNetwork(payNetworkId) &&
        !(hasCheckedQuoteAmount && xmrPaymentStatus === 'sufficient')
      ) {
        if (
          !isReviewInputCurrent() ||
          xmrPaymentCheckRef.current?.isInputCurrent()
        ) {
          return;
        }
        const { accountId, fromAddress } = initialReviewIdentity;
        const amountAtomic = readXmrSwapAmountAtomic(
          currentQuoteRes.fromAmount,
        );
        const buildFailed = () =>
          intl.formatMessage({
            id: ETranslations.privacy_error_build_failed__msg,
          });
        if (!accountId || !fromAddress || !amountAtomic) {
          Toast.error({ title: buildFailed() });
          return;
        }
        const check = { isInputCurrent: isReviewInputCurrent };
        xmrPaymentCheckRef.current = check;
        const isCurrentCheck = () =>
          xmrPaymentCheckRef.current === check && isReviewInputCurrent();
        try {
          await backgroundApiProxy.serviceSwap.checkXmrSwapPaymentWithFee({
            networkId: payNetworkId,
            accountId,
            fromAddress,
            amountAtomic,
          });
          if (!isCurrentCheck()) return;
        } catch (error) {
          if (isCurrentCheck()) {
            Toast.error({
              title:
                error instanceof Error && error.message
                  ? error.message
                  : buildFailed(),
            });
          }
          return;
        } finally {
          if (xmrPaymentCheckRef.current === check) {
            xmrPaymentCheckRef.current = undefined;
          }
        }
      }
      const isScaledLimit =
        currentQuoteRes.protocol === EProtocolOfExchange.LIMIT &&
        hasScaledSwapLimitPair(fromSelectToken, toSelectToken);
      const scaledLimitAmounts = isScaledLimit
        ? readScaledSwapLimitReviewAmounts(
            currentQuoteRes,
            initialReviewIdentity.fromAddress,
            initialReviewIdentity.accountId,
            initialReviewIdentity.toAddress,
          )
        : undefined;
      if (isScaledLimit && !scaledLimitAmounts) return;
      if (!focusSwapPro) {
        cleanQuoteInterval();
        setSwapShouldRefreshQuote(true);
      }
      reviewGenerationRef.current += 1;
      reviewQuoteAbortRef.current?.abort();
      reviewSlippageEditedRef.current = false;
      beginSwapReview();
      const reviewGeneration = reviewGenerationRef.current;
      const review = { isPrivate, isCheckingPrivacy: false };
      activeReviewRef.current = review;
      const refreshReviewQuote = async () => {
        const oldQuote = quoteResultRef.current;
        const oldData = preSwapDataRef.current;
        const fromToken = oldData?.fromToken;
        const reviewToToken = oldData?.toToken;
        const isCurrent = () =>
          !isMarketPairBlocked() &&
          reviewGeneration === reviewGenerationRef.current &&
          isEqual(initialReviewIdentity, reviewInputRef.current.identity) &&
          quoteResultRef.current === oldQuote &&
          canRefreshSwapReviewSteps(swapStepsRef.current);
        if (
          !oldQuote ||
          !oldData ||
          !fromToken ||
          !reviewToToken ||
          hasSubmittedSwapReviewOrder(oldData) ||
          !isCurrent() ||
          !quoteActionLock.fromToken ||
          !quoteActionLock.toToken ||
          !equalTokenNoCaseSensitive({
            token1: quoteActionLock.fromToken,
            token2: fromToken,
          }) ||
          !equalTokenNoCaseSensitive({
            token1: quoteActionLock.toToken,
            token2: reviewToToken,
          }) ||
          !isSwapReviewMultiplierCurrent(
            quoteActionLock.fromToken,
            fromToken,
          ) ||
          !isSwapReviewMultiplierCurrent(
            quoteActionLock.toToken,
            reviewToToken,
          ) ||
          quoteActionLock.accountId !== initialReviewIdentity.accountId ||
          quoteActionLock.address !== initialReviewIdentity.fromAddress ||
          quoteActionLock.receivingAddress !== initialReviewIdentity.toAddress
        ) {
          throw new OneKeyLocalError(
            intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            }),
          );
        }
        const controller = new AbortController();
        reviewQuoteAbortRef.current = controller;
        const customSlippage =
          reviewSlippageEditedRef.current ||
          quoteActionLock.slippageItem?.key === ESwapSlippageSegmentKey.CUSTOM;
        const currentSlippage =
          oldData.slippage ?? swapSlippageRef.current.value;
        try {
          const freshQuote = await fetchSwapReviewQuote({
            expectedQuote: oldQuote,
            signal: controller.signal,
            getErrorMessage: () =>
              intl.formatMessage({
                id: ETranslations.global_unknown_error_retry_message,
              }),
            params: {
              source: quoteActionLock.source,
              fromToken,
              toToken: reviewToToken,
              fromTokenAmount: quoteActionLock.rawFromTokenAmount,
              toTokenAmount: quoteActionLock.rawToTokenAmount,
              userAddress: quoteActionLock.address,
              receivingAddress: quoteActionLock.receivingAddress,
              accountId: quoteActionLock.accountId,
              incognito: quoteActionLock.incognito,
              kind: quoteActionLock.kind,
              protocol: quoteActionLock.type ?? ESwapTabSwitchType.SWAP,
              ...(scaledLimitAmounts
                ? {
                    userMarketPriceRate:
                      getSwapLimitRateFromRawAmounts(scaledLimitAmounts),
                  }
                : {}),
              slippagePercentage: currentSlippage,
              autoSlippage: !customSlippage,
            },
          });
          if (controller.signal.aborted) {
            throw new OneKeyLocalError({ autoToast: false });
          }
          if (!isCurrent()) {
            throw new OneKeyLocalError(
              intl.formatMessage({
                id: ETranslations.global_unknown_error_retry_message,
              }),
            );
          }
          const freshSlippage = customSlippage
            ? currentSlippage
            : (freshQuote.autoSuggestedSlippage ?? swapSlippageAutoValue);
          const freshExpiryKey = generateUUID();
          const freshSupportPreBuild = supportsSwapReviewPreBuild({
            quote: freshQuote,
            fromToken,
            toToken: reviewToToken,
          });
          const freshShouldFallback =
            SwapBuildShouldFallBackNetworkIds.includes(fromToken.networkId) ||
            isCustomRpcUnavailable;
          const buildFreshReviewState = (
            quote: IFetchQuoteResult,
            shouldFallback: boolean,
          ) => {
            const state = buildSwapReviewState({
              accountId: initialReviewIdentity.accountId,
              networkId: fromToken.networkId,
              batchApproveAndSwapEnabled:
                settingsPersistAtom.swapBatchApproveAndSwap &&
                (!shouldFallback || quote.expiredTime === undefined),
              fromToken,
              toToken: reviewToToken,
              fromTokenAmount:
                scaledLimitAmounts?.fromTokenAmount ?? quote.fromAmount,
              toTokenAmount:
                scaledLimitAmounts?.toTokenAmount ?? quote.toAmount,
              quoteResult: quote,
              swapType: getSwapExecutionTypeFromQuoteResult(quote),
              shouldFallback,
              supportPreBuild: freshSupportPreBuild,
              slippage: freshSlippage,
              defaultTokenCurrency: settingsPersistAtom.currencyInfo.id,
              currencyMap,
              texts: reviewStepTexts,
            });
            return {
              ...state,
              preSwapData: {
                ...state.preSwapData,
                reviewQuoteExpiryKey: freshExpiryKey,
              },
            };
          };
          const freshReview = buildFreshReviewState(
            freshQuote,
            freshShouldFallback,
          );
          if (
            freshSupportPreBuild &&
            freshReview.preSwapData.supportNetworkFeeLevel
          ) {
            await rebuildSwapWithSlippage({
              slippagePercentage: freshSlippage,
              preserveSlippageMode: true,
              freshQuoteUsesCustomSlippage: false,
              freshQuote,
              freshQuoteShouldFallback: freshShouldFallback,
              buildFreshReviewState,
            });
          } else {
            setSwapSteps((prev) => {
              if (
                !isCurrent() ||
                prev.quoteResult !== oldQuote ||
                !canRefreshSwapReviewSteps(prev.steps)
              )
                return prev;
              return {
                ...prev,
                ...freshReview,
              };
            });
          }
        } finally {
          if (reviewQuoteAbortRef.current === controller)
            reviewQuoteAbortRef.current = undefined;
        }
      };
      const reviewAnalytics = createSwapReviewAnalytics({
        swapSource: analyticsSwapSource,
      });
      reviewAnalyticsRef.current?.close('reviewChanged');
      reviewAnalyticsRef.current = reviewAnalytics;
      let analyticsCreateFrom = 'swapPage';
      if (isMarketEmbeddedSwap) {
        analyticsCreateFrom = 'marketDex';
      } else if (focusSwapPro) {
        analyticsCreateFrom = 'swapPro';
      } else if (pageType === EPageType.modal) {
        analyticsCreateFrom = 'modal';
      }
      beginGasAccountReviewSession();
      parseQuoteResultToSteps(
        stockReviewToken,
        reviewTokens,
        scaledLimitAmounts,
      );
      setSwapBuildTxFetching(true);
      reviewDialogTimerRef.current = setTimeout(() => {
        if (
          reviewGeneration !== reviewGenerationRef.current ||
          activeReviewRef.current !== review
        ) {
          return;
        }
        reviewDialogTimerRef.current = undefined;
        if (shouldCloseReviewOnFocusLoss()) {
          resetPendingReview();
          return;
        }
        dialogRef.current = reviewDialogController.show({
          onCloseStart: () => {
            if (reviewGeneration === reviewGenerationRef.current) {
              activeReviewRef.current = undefined;
              reviewQuoteAbortRef.current?.abort();
              invalidateSwapReview();
            }
          },
          onClose: () => {
            reviewAnalytics.close('user');
            // Keep the result visible until the dialog finishes exiting.
            if (reviewGeneration === reviewGenerationRef.current) {
              // A native host dismissal can skip onCloseStart.
              reviewQuoteAbortRef.current?.abort();
              resetPendingReview();
            }
          },
          title: intl.formatMessage({
            id: ETranslations.global_review_order,
          }),
          showFooter: false,
          renderContent: (
            <AccountSelectorProviderMirror
              config={{
                sceneName: EAccountSelectorSceneName.swap,
                sceneUrl: '',
              }}
              enabledNum={[0, 1]}
            >
              <SwapProviderMirror storeName={storeName}>
                <PreSwapDialogContent
                  reviewAnalytics={reviewAnalytics}
                  analyticsCreateFrom={analyticsCreateFrom}
                  isSwapPro={focusSwapPro}
                  preSwapBeforeStepActions={preSwapBeforeStepActions}
                  preSwapStepsStart={(values) => {
                    if (activeReviewRef.current !== review) return;
                    return startCheckedReview(values);
                  }}
                  rebuildReviewWithSlippage={rebuildReviewWithSlippage}
                  refreshReviewQuote={
                    !focusSwapPro &&
                    !isMarketEmbeddedSwap &&
                    (currentQuoteRes.protocol === undefined ||
                      currentQuoteRes.protocol === EProtocolOfExchange.SWAP)
                      ? refreshReviewQuote
                      : undefined
                  }
                  defaultNetworkFeeLevel={swapProReviewDefaultNetworkFeeLevel}
                  defaultCustomPriorityFee={
                    swapProReviewDefaultCustomPriorityFee
                  }
                  showCustomNetworkFeeOption={
                    showSwapProReviewCustomNetworkFeeOption
                  }
                  onDone={() => {
                    if (activeReviewRef.current === review) dialogClose();
                  }}
                  onConfirm={(isQuoteValid, onCancelConfirmation) => {
                    if (activeReviewRef.current !== review) return;
                    void handleConfirm(isQuoteValid, onCancelConfirmation);
                  }}
                />
              </SwapProviderMirror>
            </AccountSelectorProviderMirror>
          ),
          showCancelButton: false,
          showConfirmButton: false,
        });
      }, 100);
    },
    [
      focusSwapPro,
      swapProAccount?.result?.addressDetail.address,
      swapProAccount?.result?.id,
      swapProTradeType,
      canPreviewSwapProMarketQuote,
      readScaledSwapLimitReviewAmounts,
      isSwapProMarketPresetLoading,
      currentQuoteRes,
      xmrPaymentAmount,
      xmrPaymentStatus,
      multiplierStatus,
      fromSelectToken,
      toSelectToken,
      beginGasAccountReviewSession,
      parseQuoteResultToSteps,
      setSwapBuildTxFetching,
      handleSelectAccountClick,
      cleanQuoteInterval,
      setSwapShouldRefreshQuote,
      reviewDialogController,
      dialogClose,
      intl,
      preSwapBeforeStepActions,
      startCheckedReview,
      checkPrivacyRegion,
      isSwapOrBridge,
      swapIncognitoMode,
      rebuildReviewWithSlippage,
      swapProReviewDefaultCustomPriorityFee,
      swapProReviewDefaultNetworkFeeLevel,
      showSwapProReviewCustomNetworkFeeOption,
      handleConfirm,
      storeName,
      resetPendingReview,
      shouldCloseReviewOnFocusLoss,
      beginSwapReview,
      invalidateSwapReview,
      isMarketEmbeddedSwap,
      isMarketPairBlocked,
      isFormSourceAccountUnresolved,
      analyticsSwapSource,
      pageType,
      isCustomRpcUnavailable,
      quoteActionLock,
      settingsPersistAtom,
      currencyMap,
      reviewStepTexts,
      rebuildSwapWithSlippage,
      setSwapSteps,
    ],
  );

  const onOpenOrdersClick = useCallback(
    (item: IFetchLimitOrderRes) => {
      dismissKeyboard();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.LimitOrderDetail,
        params: {
          orderId: item.orderId,
          orderItem: item,
          storeName,
          onTradeAgain: onTradeAgainFromSource,
        },
      });
    },
    [navigation, onTradeAgainFromSource, storeName],
  );
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const onTokenPress = useCallback(
    (token: ISwapToken) => {
      if (token.isStock) {
        return;
      }
      if (focusSwapPro) {
        void selectSwapProToken(token);
      } else {
        if (
          equalTokenNoCaseSensitive({
            token1: swapToTokenRef.current,
            token2: token,
          })
        ) {
          setSwapSelectToToken(swapFromTokenRef.current);
        }
        void selectFromToken(token);
        scrollViewRef.current?.scrollTo({
          y: 0,
          animated: true,
        });
      }
    },
    [focusSwapPro, selectFromToken, selectSwapProToken, setSwapSelectToToken],
  );

  const {
    networkList: SwapProSupportNetworksList,
    supportNetworksReady: swapProSupportNetworksReady,
  } = useSwapProInit();
  const [swapNetworks] = useSwapNetworksAtom();

  useSwapTokenSelectorPreload({
    enabled: isFocused && !isAppLocked && !fetchLoading && !embeddedStockTrade,
    fromAddressInfo: swapFromAddressInfo,
    toAddressInfo,
    networks: swapNetworks,
    swapType: swapTypeSwitch,
    currency: settingsPersistAtom.currencyInfo.id,
  });

  const positionSupportNetworkListsRef = useRef<{
    stock: typeof swapNetworks;
    swap: typeof swapNetworks;
  }>({ stock: [], swap: [] });
  const positionSupportNetworkLists = useMemo(() => {
    const nextLists = {
      stock: swapNetworks
        .filter((item) => !!item.supportStock)
        .toSorted((left, right) =>
          compareSwapProPositionNetworkIds(left.networkId, right.networkId),
        ),
      swap: swapNetworks
        .filter((item) => canNetworkEnterSwap(item))
        .toSorted((left, right) =>
          compareSwapProPositionNetworkIds(left.networkId, right.networkId),
        ),
    };
    for (const key of ['stock', 'swap'] as const) {
      if (
        !isEqual(
          nextLists[key].map((item) => item.networkId),
          positionSupportNetworkListsRef.current[key].map(
            (item) => item.networkId,
          ),
        )
      ) {
        positionSupportNetworkListsRef.current[key] = nextLists[key];
      }
    }
    return positionSupportNetworkListsRef.current;
  }, [swapNetworks]);
  const swapBridgeSupportNetworksFilterAllNet =
    swapTypeSwitch === ESwapTabSwitchType.STOCK
      ? positionSupportNetworkLists.stock
      : positionSupportNetworkLists.swap;
  const { swapProLoadSupportNetworksTokenListRun } =
    useSwapPositionsSupportTokenListAction();
  const positionPrefetchScopes = useMemo(() => {
    return buildSwapPositionPrefetchScopes({
      swapNetworksReady: !fetchLoading,
      proNetworksReady: swapProSupportNetworksReady,
      swapNetworkList: positionSupportNetworkLists.swap,
      stockNetworkList: positionSupportNetworkLists.stock,
      proNetworkList: SwapProSupportNetworksList,
    });
  }, [
    SwapProSupportNetworksList,
    fetchLoading,
    positionSupportNetworkLists.stock,
    positionSupportNetworkLists.swap,
    swapProSupportNetworksReady,
  ]);
  const positionPrefetchScheduler = useMemo(
    () => createSwapPositionPrefetchScheduler(),
    [],
  );
  useEffect(
    () => () => {
      positionPrefetchScheduler.cancel();
    },
    [positionPrefetchScheduler],
  );
  useEffect(() => {
    const [primaryScope, ...additionalScopes] = positionPrefetchScopes;
    if (!platformEnv.isNative || !primaryScope) {
      return;
    }
    positionPrefetchScheduler.request(() => {
      void swapProLoadSupportNetworksTokenListRun(primaryScope.networkList, {
        stockOnly: primaryScope.stockOnly,
        additionalNetworkScopes: additionalScopes.map((scope) => ({
          networkList: scope.networkList,
          stockOnly: scope.stockOnly,
        })),
      });
    }, isFocusedRef.current);
    // Activation still checks freshness; the loader owns in-flight and TTL
    // deduplication independently of the stable prefetch scope order.
  }, [
    focusSwapPro,
    positionPrefetchScheduler,
    positionPrefetchScopes,
    swapProLoadSupportNetworksTokenListRun,
    swapTypeSwitch,
  ]);
  useEffect(() => {
    if (isFocused) {
      positionPrefetchScheduler.flush();
    }
  }, [isFocused, positionPrefetchScheduler]);

  useSwapProErrorAlert({
    isSwapProActive: Boolean(focusSwapPro),
    isAccountContextReady: isSwapProAccountContextReady,
    accountScope: swapProAccount.accountScope,
    accountStatus: swapProAccount.accountStatus,
  });
  useSwapQuote({
    isEmbeddedSwap,
    storeName,
  });

  const [hasSwitchedSwapType, setHasSwitchedSwapType] = useState(false);
  // Cold-start atom hydration must keep the initial content instance intact;
  // only a user tab click should restart the content entrance animation.
  const [swapContentVersion, setSwapContentVersion] = useState(0);
  const reducedMotion = useReducedMotion();
  const fadeInSwapContent = hasSwitchedSwapType && !reducedMotion;
  const handleSwapTypeSwitch = useCallback(() => {
    setHasSwitchedSwapType(true);
    setSwapContentVersion((version) => version + 1);
  }, []);
  const shouldRenderDesktopSwapHeader =
    gtLg &&
    pageType !== EPageType.modal &&
    (platformEnv.isDesktop || platformEnv.isWeb) &&
    !embeddedStockTrade;

  // The third-party service notice sits under every trade panel that stays on
  // screen: the Swap page and the panels embedded in Market detail pages, which
  // report a modal page type. Swap opened in a modal does not show it.
  const showThirdPartyNotice =
    pageType !== EPageType.modal ||
    Boolean(embeddedStockTrade) ||
    isMarketEmbeddedSwap;

  // Whether the page is wider than the single-pane cap yet too narrow for two
  // panes, as the unfolded screen is when turned upright. Such a page is laid
  // out like a phone: the content fills it. The folded screen is narrower
  // than the cap, so it reads false there and unfolding never passes through
  // an uncapped frame. Read from the laid out page rather than from the
  // window size: while a foldable folds or unfolds the two disagree for a few
  // frames.
  const [foldablePhoneWidth, setFoldablePhoneWidth] = useState(false);
  // The media driver keeps phones and tablets on phone breakpoints, so no
  // $gtMd layout ever applies on an unfolded foldable or a landscape tablet and
  // the form would stretch the amount and the token selector to opposite
  // edges. Those screens get two panes instead: the form, and beside it the
  // tab's own detail. Embedded panels are sized by their host.
  const isTwoColumnWindow = useIsInPageTwoColumn();
  const { usesPaneWrapper, pane, capSinglePane } = getSwapTradePaneLayout({
    isTablet: isNativeTablet(),
    isFoldable: isFoldableIPhone() || isDualScreenDevice(),
    isTwoColumnWindow,
    isStandalonePage:
      pageType !== EPageType.modal &&
      !embeddedStockTrade &&
      !isMarketEmbeddedSwap,
    swapTypeSwitch,
    focusSwapPro,
    foldablePhoneWidth,
  });
  const handleFoldableContentLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width } = event.nativeEvent.layout;
      setFoldablePhoneWidth(
        width < SWAP_FOLDABLE_TWO_PANE_MIN_PAGE_WIDTH &&
          width > SWAP_FOLDABLE_SINGLE_PANE_MAX_WIDTH,
      );
    },
    [],
  );

  const renderSwapSwapBridgeContainer = useCallback(() => {
    if (
      embeddedStockTrade &&
      swapTypeSwitch === ESwapTabSwitchType.STOCK &&
      gtLg
    ) {
      return (
        <SwapStockDesktopContainer
          pageType={pageType}
          storeName={storeName}
          onSelectToken={onSelectToken}
          onTokenPress={onTokenPress}
          supportNetworksList={swapBridgeSupportNetworksFilterAllNet}
          fetchLoading={fetchLoading}
          onSelectPercentageStage={onSelectPercentageStage}
          onBalanceMaxPress={onBalanceMaxPress}
          onPreSwap={onPreSwap}
          onToAnotherAddressModal={onToAnotherAddressModal}
          onOpenProviderList={onOpenProviderList}
          refreshAction={refreshAction}
          quoteResult={quoteResult}
          quoteLoading={quoteLoading}
          quoteEventFetching={quoteEventFetching}
          alerts={alerts}
          stockSpeedConfig={stockSpeedConfig}
          stockTradeConfig={stockTradeConfig}
          stockTradeHeader={stockTradeHeader}
          stockTradeIdentityLoading={stockTradeIdentityLoading}
          stockTradeToken={stockTradeToken}
          showThirdPartyNotice={showThirdPartyNotice}
          embedded
        />
      );
    }
    if (
      swapTypeSwitch === ESwapTabSwitchType.STOCK &&
      gtLg &&
      pageType !== EPageType.modal &&
      !platformEnv.isNative
    ) {
      return (
        <SwapStockDesktopContainer
          pageType={pageType}
          storeName={storeName}
          onSelectToken={onSelectToken}
          onTokenPress={onTokenPress}
          supportNetworksList={swapBridgeSupportNetworksFilterAllNet}
          fetchLoading={fetchLoading}
          onSelectPercentageStage={onSelectPercentageStage}
          onBalanceMaxPress={onBalanceMaxPress}
          onPreSwap={onPreSwap}
          onToAnotherAddressModal={onToAnotherAddressModal}
          onOpenProviderList={onOpenProviderList}
          refreshAction={refreshAction}
          quoteResult={quoteResult}
          quoteLoading={quoteLoading}
          quoteEventFetching={quoteEventFetching}
          alerts={alerts}
          stockSpeedConfig={stockSpeedConfig}
          stockTradeConfig={stockTradeConfig}
          stockTradeHeader={stockTradeHeader}
          stockTradeToken={stockTradeToken}
          showThirdPartyNotice={showThirdPartyNotice}
          headerContent={
            !shouldRenderDesktopSwapHeader ? (
              <SwapHeaderContainer
                swapTabSelectionRef={swapTabSelectionRef}
                storeName={storeName}
                pageType={pageType}
                defaultSwapType={
                  swapInitParams?.tradeAgainFromHistory
                    ? undefined
                    : swapInitParams?.swapTabSwitchType
                }
                showSwapPro={platformEnv.isNative}
                hideRightActions
                enterFrom={analyticsSwapSource}
              />
            ) : undefined
          }
          hasExternalHeader={shouldRenderDesktopSwapHeader}
          hideSwapTips={shouldRenderDesktopSwapHeader}
        />
      );
    }
    if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
      return (
        <SwapStockMobileContainer
          pageType={pageType}
          marketStockTrade={marketStockTrade}
          storeName={storeName}
          onSelectToken={onSelectToken}
          onTokenPress={onTokenPress}
          supportNetworksList={swapBridgeSupportNetworksFilterAllNet}
          fetchLoading={fetchLoading}
          onSelectPercentageStage={onSelectPercentageStage}
          onBalanceMaxPress={onBalanceMaxPress}
          onPreSwap={onPreSwap}
          onToAnotherAddressModal={onToAnotherAddressModal}
          onOpenProviderList={onOpenProviderList}
          refreshAction={refreshAction}
          quoteResult={quoteResult}
          quoteLoading={quoteLoading}
          quoteEventFetching={quoteEventFetching}
          alerts={alerts}
          stockSpeedConfig={stockSpeedConfig}
          showThirdPartyNotice={showThirdPartyNotice}
          pane={pane}
        />
      );
    }
    if (swapTypeSwitch === ESwapTabSwitchType.TWAP) {
      return (
        <SwapTwapContainer
          visit={twapVisit}
          visible={isFocused && !isAppLocked}
          tradeAgain={swapInitParams?.tradeAgainFromHistory}
          entryRequestId={
            swapInitParams?.tradeAgainRequestId ??
            swapInitParams?.swapTabNavigationId
          }
          swapSource={analyticsSwapSource}
          captureReviewInput={captureTwapReviewInput}
          pageType={pageType}
          storeName={storeName}
          onSelectToken={onSelectToken}
          onTokenPress={onTokenPress}
          fetchLoading={fetchLoading}
          onSelectPercentageStage={onSelectPercentageStage}
          onBalanceMaxPress={onBalanceMaxPress}
          onToAnotherAddressModal={onToAnotherAddressModal}
          supportNetworksList={swapBridgeSupportNetworksFilterAllNet}
          supportNetworksReady={!fetchLoading}
          routeSwapType={swapInitParams?.swapTabSwitchType}
          autoFocusFromInput={autoFocusFromInput}
          showThirdPartyNotice={showThirdPartyNotice}
          pane={pane}
          headerContent={
            gtLg &&
            pageType !== EPageType.modal &&
            !shouldRenderDesktopSwapHeader ? (
              <SwapHeaderContainer
                swapTabSelectionRef={swapTabSelectionRef}
                storeName={storeName}
                pageType={pageType}
                defaultSwapType={
                  swapInitParams?.tradeAgainFromHistory
                    ? undefined
                    : swapInitParams?.swapTabSwitchType
                }
                showSwapPro={platformEnv.isNative}
                hideRightActions
                enterFrom={analyticsSwapSource}
              />
            ) : undefined
          }
          hasExternalHeader={shouldRenderDesktopSwapHeader}
          hideSwapTips={shouldRenderDesktopSwapHeader}
        />
      );
    }
    if (!platformEnv.isNative) {
      return (
        <SwapOldSwapBridgeLimitContainer
          unsupportedHomeNetworkName={
            showUnsupportedHomeNetwork ? draftNetworkName : undefined
          }
          pageType={pageType}
          storeName={storeName}
          onSelectToken={onSelectToken}
          fetchLoading={fetchLoading}
          onSelectPercentageStage={onSelectPercentageStage}
          onBalanceMaxPress={onBalanceMaxPress}
          onPreSwap={onPreSwap}
          privacyRegion={privacyRegion}
          xmrPaymentStatus={xmrPaymentStatus}
          onToAnotherAddressModal={onToAnotherAddressModal}
          onOpenProviderList={onOpenProviderList}
          refreshAction={refreshAction}
          quoteResult={quoteResult}
          quoteLoading={quoteLoading}
          quoteEventFetching={quoteEventFetching}
          swapTypeSwitch={swapTypeSwitch}
          hasXmrQuoteAddresses={hasXmrQuoteAddresses}
          routeSwapType={swapInitParams?.swapTabSwitchType}
          alerts={alerts}
          isWrapped={!!isWrapped}
          hideOrderTypeSelect={hideOrderTypeSelect}
          onOpenOrdersClick={onOpenOrdersClick}
          onSelectRecentTokenPairs={onSelectRecentTokenPairs}
          fromTokenAmountValue={fromTokenAmount.value}
          swapRecentTokenPairs={swapRecentTokenPairs}
          hideRecentTokenPairs={isMarketEmbeddedSwap}
          autoFocusFromInput={autoFocusFromInput}
          showThirdPartyNotice={showThirdPartyNotice}
          headerContent={
            gtLg &&
            pageType !== EPageType.modal &&
            !shouldRenderDesktopSwapHeader ? (
              <SwapHeaderContainer
                swapTabSelectionRef={swapTabSelectionRef}
                storeName={storeName}
                pageType={pageType}
                defaultSwapType={
                  swapInitParams?.tradeAgainFromHistory
                    ? undefined
                    : swapInitParams?.swapTabSwitchType
                }
                showSwapPro={platformEnv.isNative}
                hideRightActions
                enterFrom={analyticsSwapSource}
              />
            ) : undefined
          }
          hasExternalHeader={shouldRenderDesktopSwapHeader}
          hideSwapTips={shouldRenderDesktopSwapHeader}
        />
      );
    }
    return (
      <SwapSwapMbContainer
        pageType={pageType}
        onSelectToken={onSelectToken}
        fetchLoading={fetchLoading}
        onSelectPercentageStage={onSelectPercentageStage}
        onBalanceMaxPress={onBalanceMaxPress}
        onPreSwap={onPreSwap}
        privacyRegion={privacyRegion}
        xmrPaymentStatus={xmrPaymentStatus}
        onToAnotherAddressModal={onToAnotherAddressModal}
        onOpenProviderList={onOpenProviderList}
        refreshAction={refreshAction}
        quoteResult={quoteResult}
        quoteLoading={quoteLoading}
        quoteEventFetching={quoteEventFetching}
        hasXmrQuoteAddresses={hasXmrQuoteAddresses}
        alerts={alerts}
        onTokenPress={onTokenPress}
        onSelectRecentTokenPairs={onSelectRecentTokenPairs}
        onOpenOrdersClick={onOpenOrdersClick}
        fromTokenAmountValue={fromTokenAmount.value}
        swapRecentTokenPairs={swapRecentTokenPairs}
        supportNetworksList={swapBridgeSupportNetworksFilterAllNet}
        supportNetworksReady={!fetchLoading}
        showThirdPartyNotice={showThirdPartyNotice}
        isWrapped={!!isWrapped}
        hideOrderTypeSelect={hideOrderTypeSelect}
        pane={pane}
        autoFocusFromInput={autoFocusFromInput}
      />
    );
  }, [
    captureTwapReviewInput,
    twapVisit,
    isFocused,
    isAppLocked,
    showThirdPartyNotice,
    swapTypeSwitch,
    marketStockTrade,
    embeddedStockTrade,
    stockSpeedConfig,
    stockTradeConfig,
    stockTradeHeader,
    stockTradeIdentityLoading,
    stockTradeToken,
    pageType,
    onSelectToken,
    fetchLoading,
    onSelectPercentageStage,
    onBalanceMaxPress,
    onPreSwap,
    privacyRegion,
    xmrPaymentStatus,
    onToAnotherAddressModal,
    onOpenProviderList,
    refreshAction,
    quoteResult,
    quoteLoading,
    quoteEventFetching,
    hasXmrQuoteAddresses,
    alerts,
    showUnsupportedHomeNetwork,
    draftNetworkName,
    onTokenPress,
    onSelectRecentTokenPairs,
    onOpenOrdersClick,
    fromTokenAmount.value,
    swapRecentTokenPairs,
    swapBridgeSupportNetworksFilterAllNet,
    storeName,
    swapTabSelectionRef,
    isWrapped,
    hideOrderTypeSelect,
    swapInitParams?.swapTabSwitchType,
    analyticsSwapSource,
    swapInitParams?.swapTabNavigationId,
    swapInitParams?.tradeAgainRequestId,
    swapInitParams?.tradeAgainFromHistory,
    gtLg,
    isMarketEmbeddedSwap,
    autoFocusFromInput,
    shouldRenderDesktopSwapHeader,
    pane,
  ]);

  // Desktop: show provider panel on the right side, need wider layout
  // Show when: on large desktop (gtLg), not in modal, and not on native platform
  const showDesktopProviderPanel =
    gtLg &&
    pageType !== EPageType.modal &&
    !platformEnv.isNative &&
    swapTypeSwitch !== ESwapTabSwitchType.STOCK;

  const containerLayout = useMemo(() => {
    if (pageType === EPageType.modal) {
      return 'full' as const;
    }
    // Use full layout when showing desktop provider panel to allow scrolling on the entire viewport
    if (showDesktopProviderPanel) {
      return 'full' as const;
    }
    if (
      swapTypeSwitch === ESwapTabSwitchType.STOCK &&
      gtLg &&
      !platformEnv.isNative
    ) {
      return 'full' as const;
    }
    if (swapTypeSwitch === ESwapTabSwitchType.LIMIT) {
      // On native, keep compact; on non-native align with Swap/Bridge width
      if (platformEnv.isNative) {
        return 'compact' as const;
      }
      return gtLg ? ('full' as const) : ('regular' as const);
    }
    return 'regular' as const;
  }, [pageType, swapTypeSwitch, showDesktopProviderPanel, gtLg]);

  // Native iOS: zero top padding so the header row (given a fixed h=56 in
  // SwapHeaderContainer) occupies [top, top+56] — structurally identical to the
  // Wallet header's Row 1 (h=56, mt=top). Both then center their content at
  // top+28, so the two tab headers align BY CONSTRUCTION, regardless of the
  // tab/pill content heights (no tuned padding). Android keeps its original
  // spacing; large screens already reset to $0 below.
  const { top: safeAreaTop } = useSafeAreaInsets();
  let contentTopPadding: string | number = '$5';
  if (pageType === EPageType.modal) {
    contentTopPadding = marketStockTrade ? '$0' : '$2.5';
  } else if (platformEnv.isNativeIOS) {
    // Foldable iPhones report a top inset of 0, so only MDHeader's spacer sits
    // above this row; center it on the camera line like the Wallet header.
    const foldableHeaderTop =
      !safeAreaTop && !embeddedStockTrade
        ? getFoldableIPhoneHeaderTop(SWAP_HEADER_ROW_HEIGHT)
        : 0;
    contentTopPadding = foldableHeaderTop
      ? foldableHeaderTop - HEADER_EMPTY_INSET_SPACER_HEIGHT
      : '$0';
  }

  // Keep the desktop header outside the keyed content so SegmentControl stays
  // mounted while the tab-specific container changes.
  const renderSwapHeader = () => {
    if (
      marketStockTrade ||
      embeddedStockTrade ||
      (!shouldRenderDesktopSwapHeader &&
        gtLg &&
        pageType !== EPageType.modal &&
        !platformEnv.isNative)
    ) {
      return null;
    }
    const header = (
      <SwapHeaderContainer
        swapTabSelectionRef={swapTabSelectionRef}
        storeName={storeName}
        pageType={pageType}
        defaultSwapType={
          swapInitParams?.tradeAgainFromHistory
            ? undefined
            : swapInitParams?.swapTabSwitchType
        }
        onSwapTypeSwitch={
          shouldRenderDesktopSwapHeader ? handleSwapTypeSwitch : undefined
        }
        showSwapPro={platformEnv.isNative}
        hideRightActions={showDesktopProviderPanel}
        hideStockAndProTabs={marketNonStockTrade}
        swapBridgeOnly={swapBridgeOnly}
        enterFrom={analyticsSwapSource}
        singleSwapBridgeTab={singleSwapBridgeHeader}
        singleSwapBridgeTitle={singleSwapBridgeTitle}
        marketPresetSettings={
          focusSwapPro ? swapProMarketPresetSettings : undefined
        }
      />
    );
    if (!shouldRenderDesktopSwapHeader && usesPaneWrapper) {
      // Laid out like the trade row below it, so beside a pane the header
      // ends where the form does. Without a pane the spacer wraps under the
      // header with no height and the header spans the page; it keeps its
      // parent either way, so turning the tablet never remounts it.
      return (
        <XStack
          flexWrap="wrap"
          columnGap={SWAP_TWO_PANE_GAP}
          px={SWAP_FOLDABLE_PAGE_PADDING}
          width="100%"
          maxWidth={pane?.maxPageWidth}
          alignSelf="center"
          zIndex={1}
          pointerEvents="box-none"
        >
          <SwapTwoPaneForm>
            {/* The header pads itself like the page; the content scrolls
                under it, so it hides what passes beneath. */}
            <YStack
              mx={-SWAP_FOLDABLE_PAGE_PADDING}
              bg="$bgApp"
              // A tablet's pane makes room for a header this tall, which
              // Android's is not by itself.
              height={pane?.isEven ? SWAP_HEADER_ROW_HEIGHT : undefined}
              justifyContent="center"
            >
              {header}
            </YStack>
          </SwapTwoPaneForm>
          <SwapTwoPaneSide
            pane={pane?.topInset ? pane : HIDDEN_PANE}
            pointerEvents="none"
          />
        </XStack>
      );
    }
    if (!shouldRenderDesktopSwapHeader) {
      return header;
    }
    return (
      <YStack width="100%">
        <SwapTipsContainer pageType={pageType} />
        <YStack width="100%" alignItems="center" pt="$8" pb="$4">
          {header}
        </YStack>
      </YStack>
    );
  };

  const swapContent = focusSwapPro ? (
    <SwapProContainer
      storeName={storeName}
      pageType={pageType}
      isFocused={isFocused}
      onProSelectToken={onProSelectToken}
      onSwapProActionClick={onPreSwap}
      onOpenOrdersClick={onOpenOrdersClick}
      onSelectPercentageStage={onSelectPercentageStage}
      onBalanceMaxPress={onBalanceMaxPress}
      handleSelectAccountClick={handleSelectAccountClick}
      onProMarketDetail={onProMarketDetail}
      onTokenPress={onTokenPress}
      supportNetworksList={SwapProSupportNetworksList}
      supportNetworksReady={swapProSupportNetworksReady}
      marketPresetSettings={
        swapProMarketPresetTokenContext
          ? swapProMarketPresetSettings
          : undefined
      }
      config={{
        isLoading,
        isAccountContextReady: isSwapProAccountContextReady,
        speedConfigReady,
        speedConfig,
        balanceLoading,
        isMEV,
        hasEnoughBalance,
        supportSpeedSwap,
      }}
    />
  ) : (
    renderSwapSwapBridgeContainer()
  );

  const pageContent = (
    <StockReceiveSnapshotProvider>
      <Page.Container flex={1} layout={containerLayout} padded={false}>
        <YStack
          testID={SwapTestIDs.pageContainer}
          onTouchStart={amountKeypadStore?.handlePageTouchStart}
          flex={1}
          width="100%"
          pt={contentTopPadding}
          gap="$2"
          $gtMd={{
            flex: 'unset',
          }}
          $gtLg={{
            pt: '$0',
          }}
        >
          {renderSwapHeader()}
          {shouldRenderDesktopSwapHeader ? (
            <SwapRevealSnapshotProvider>
              <YStack
                flex={1}
                minHeight={0}
                width="100%"
                overflow="hidden"
                $gtMd={{
                  flex: 'unset',
                }}
              >
                <YStack
                  key={swapContentVersion}
                  flex={1}
                  minHeight={0}
                  width="100%"
                  transition="quick"
                  animateOnly={ANIMATE_ONLY_OPACITY}
                  enterStyle={
                    fadeInSwapContent ? SWAP_CONTENT_ENTER_STYLE : undefined
                  }
                  $gtMd={{
                    flex: 'unset',
                  }}
                >
                  {swapContent}
                </YStack>
              </YStack>
            </SwapRevealSnapshotProvider>
          ) : null}
          {!shouldRenderDesktopSwapHeader && usesPaneWrapper ? (
            // Foldable phones keep one wrapper in every posture, so folding
            // never remounts the content. The outer one always spans the
            // page and reports its width. Tabs that have no second pane are
            // capped and centered on a screen wide enough for two panes
            // instead of stretching across it; the cap is wider than the
            // folded screen, so nothing changes there, and a plain max width
            // needs no window size, so folding never applies it a frame late.
            <YStack
              flex={1}
              minHeight={0}
              width="100%"
              // The content moves up into the room the header leaves beside
              // it; the form keeps its place by starting as far down its column.
              mt={pane ? -pane.topInset : 0}
              onLayout={handleFoldableContentLayout}
            >
              <YStack
                flex={1}
                minHeight={0}
                width="100%"
                alignSelf="center"
                maxWidth={
                  capSinglePane
                    ? SWAP_FOLDABLE_SINGLE_PANE_MAX_WIDTH
                    : undefined
                }
              >
                {swapContent}
              </YStack>
            </YStack>
          ) : null}
          {!shouldRenderDesktopSwapHeader && !usesPaneWrapper
            ? swapContent
            : null}
        </YStack>
      </Page.Container>
    </StockReceiveSnapshotProvider>
  );
  return (
    <SwapAmountKeypadContext.Provider value={amountKeypadStore}>
      {pageContent}
    </SwapAmountKeypadContext.Provider>
  );
};

function hasUnavailableSwapImport(params?: ISwapInitParams) {
  return [
    params?.importNetworkId,
    params?.importFromToken?.networkId,
    params?.importToToken?.networkId,
    params?.marketPresetToken?.networkId,
  ].some(isXmrUnavailableOnWeb);
}

const SwapMainLandWithPageType = (props: ISwapMainLoadProps) => {
  const {
    clearInputAmounts,
    draftNetworkId,
    draftOwnerKey,
    initialInputAmountDraft,
    marketNonStockTrade,
    marketStockTrade,
    pageType,
    singleSwapBridgeHeader,
    stockTradeIdentityLoading,
    stockTradeToken,
    storeName: providedStoreName,
    swapInitParams: routeSwapInitParams,
  } = props;
  // The provider can seed route tokens before useSwapInit runs.
  const swapInitParams = hasUnavailableSwapImport(routeSwapInitParams)
    ? undefined
    : routeSwapInitParams;
  const locale = useLocaleVariant().toLowerCase();
  const [historyEntry, setHistoryEntry] = useState<{
    params: ISwapInitParams;
    sourceIntentKey: string;
    sourceIntentKeyAfterPrefill?: string;
  }>();
  const sourceIntentKey = getSwapHistorySourceIntentKey(swapInitParams);
  const historySourceRef = useRef({ sourceIntentKey, swapInitParams });
  historySourceRef.current = { sourceIntentKey, swapInitParams };
  const tradeAgainSource = {
    marketNonStockTrade,
    marketStockTrade,
    swapBridgeOnly: props.swapBridgeOnly,
    swapInitParams,
    locale,
  };
  const tradeAgainSourceRef = useRef(tradeAgainSource);
  tradeAgainSourceRef.current = tradeAgainSource;
  const controlledStockTokenRef = useRef(stockTradeToken);
  controlledStockTokenRef.current = stockTradeToken;
  const stockTradeIdentityLoadingRef = useRef(stockTradeIdentityLoading);
  stockTradeIdentityLoadingRef.current = stockTradeIdentityLoading;
  const activeHistoryEntry =
    historyEntry?.sourceIntentKey === sourceIntentKey ||
    historyEntry?.sourceIntentKeyAfterPrefill === sourceIntentKey
      ? historyEntry
      : undefined;
  useEffect(() => {
    if (historyEntry && !activeHistoryEntry) {
      setHistoryEntry((current) =>
        current === historyEntry ? undefined : current,
      );
    }
  }, [activeHistoryEntry, historyEntry]);
  const tradeAgainScrollViewRef = useRef<ISwapHistoryScrollHandle>(null);
  const historyScrollCleanupRef = useRef<(() => void) | undefined>(undefined);
  const sourceNavigation = useNavigation();
  const historyRequestIdRef = useRef(0);
  const claimedHistoryIntentRef = useRef<string | undefined>(undefined);
  const claimHistoryIntent = useCallback((key: string) => {
    if (claimedHistoryIntentRef.current === key) return false;
    claimedHistoryIntentRef.current = key;
    return true;
  }, []);
  const historySourceMountedRef = useRef(true);
  useEffect(() => {
    historySourceMountedRef.current = true;
    return () => {
      historySourceMountedRef.current = false;
      historyScrollCleanupRef.current?.();
      historyScrollCleanupRef.current = undefined;
    };
  }, []);
  const isTradeAgainAllowed = useCallback(
    (params: ISwapInitParams) =>
      !hasUnavailableSwapImport(params) &&
      isTradeAgainAllowedInMarketModal(params, tradeAgainSourceRef.current),
    [],
  );
  const onTradeAgainFromHistory = useCallback(
    (params: ISwapInitParams) => {
      if (
        !historySourceMountedRef.current ||
        stockTradeIdentityLoadingRef.current ||
        !isTradeAgainAllowed(params) ||
        !canHandleTradeAgainInSource(params, controlledStockTokenRef.current)
      ) {
        return false;
      }
      historyScrollCleanupRef.current?.();
      const rootNavigation = rootNavigationRef.current;
      const detailRouteKey = rootNavigation?.getCurrentRoute()?.key;
      if (rootNavigation && detailRouteKey) {
        let frame: number | undefined;
        const unsubscribe = rootNavigation.addListener('state', () => {
          if (rootNavigation.getCurrentRoute()?.key === detailRouteKey) return;
          unsubscribe();
          frame = requestAnimationFrame(() => {
            historyScrollCleanupRef.current = undefined;
            if (
              historySourceMountedRef.current &&
              sourceNavigation.isFocused()
            ) {
              tradeAgainScrollViewRef.current?.scrollToTop();
            }
          });
        });
        historyScrollCleanupRef.current = () => {
          unsubscribe();
          if (frame !== undefined) cancelAnimationFrame(frame);
        };
      }
      const source = historySourceRef.current;
      const prefill = source.swapInitParams?.swapTabPrefill;
      historyRequestIdRef.current += 1;
      setHistoryEntry({
        params: { ...params, tradeAgainRequestId: historyRequestIdRef.current },
        sourceIntentKey: source.sourceIntentKey,
        // Older route params can carry a prefill without a navigation ID.
        sourceIntentKeyAfterPrefill:
          prefill && !source.swapInitParams?.swapTabNavigationId
            ? getSwapHistorySourceIntentKey({
                ...source.swapInitParams,
                swapTabPrefill: undefined,
              })
            : undefined,
      });
      if (prefill) retireSwapTabPrefill(prefill);
      return true;
    },
    [isTradeAgainAllowed, sourceNavigation],
  );
  const tradeAgainHandler = useMemo(
    () => ({
      storeName: providedStoreName,
      twapEntry: createTwapEntry(),
      isAllowed: isTradeAgainAllowed,
      refreshEligibility: (params: ISwapInitParams) =>
        refreshMarketStockTradeAgainEligibility(
          params,
          tradeAgainSourceRef.current,
        ),
      handle: onTradeAgainFromHistory,
    }),
    [isTradeAgainAllowed, onTradeAgainFromHistory, providedStoreName],
  );
  let entryStoreName = EJotaiContextStoreNames.swap;
  if (pageType === EPageType.modal) {
    entryStoreName = EJotaiContextStoreNames.swapModal;
    if (swapInitParams?.swapSource === ESwapSource.WALLET_HOME) {
      entryStoreName = EJotaiContextStoreNames.swapHomeMore;
    } else if (
      swapInitParams?.swapSource === ESwapSource.WALLET_HOME_TOKEN_LIST
    ) {
      entryStoreName = EJotaiContextStoreNames.swapHomeToken;
    }
  }
  const storeName = providedStoreName ?? entryStoreName;
  const homeSelectedAccountOnInit =
    storeName === EJotaiContextStoreNames.swapHomeMore
      ? (getHomeSelectedAccountInfoFromContextStore()?.selectedAccount ?? null)
      : undefined;
  const shouldSeedMarketPair = Boolean(
    (singleSwapBridgeHeader || pageType === EPageType.modal) &&
    swapInitParams?.swapSource === ESwapSource.MARKET &&
    (swapInitParams.importFromToken || swapInitParams.importToToken),
  );
  const preserveMarketModalAmounts =
    shouldSeedMarketPair && pageType === EPageType.modal;
  const initialSelectedTokensOnInit =
    (swapInitParams?.swapSource === ESwapSource.WALLET_HOME_TOKEN_LIST &&
      Boolean(swapInitParams?.importNetworkId)) ||
    shouldSeedMarketPair
      ? {
          accountKey: swapInitParams?.importAccountKey,
          fromToken: swapInitParams?.importFromToken,
          toToken: swapInitParams?.importToToken,
          inputAmountDraft: shouldSeedMarketPair
            ? (initialInputAmountDraft ??
              (preserveMarketModalAmounts
                ? undefined
                : {
                    fromTokenAmount: { value: '', isInput: false },
                    toTokenAmount: { value: '', isInput: false },
                  }))
            : undefined,
          preserveInputAmounts: preserveMarketModalAmounts,
          clearInputAmounts,
          swapType:
            swapInitParams?.swapTabSwitchType ?? ESwapTabSwitchType.SWAP,
        }
      : undefined;
  const effectiveSwapInitParams = useMemo(
    () =>
      activeHistoryEntry
        ? {
            swapSource: swapInitParams?.swapSource,
            closeModalAfterSwapBroadcast:
              swapInitParams?.closeModalAfterSwapBroadcast,
            onSwapBroadcast: swapInitParams?.onSwapBroadcast,
            ...activeHistoryEntry.params,
          }
        : swapInitParams,
    [activeHistoryEntry, swapInitParams],
  );
  const isSwapTabPrefillPending = Boolean(
    effectiveSwapInitParams?.swapTabPrefill,
  );
  const formSource = useSwapFormSourceAccountState(
    !effectiveSwapInitParams?.tradeAgainFromHistory &&
      effectiveSwapInitParams?.swapSource === ESwapSource.WALLET_HOME_TOKEN_LIST
      ? effectiveSwapInitParams.importFromAccount
      : undefined,
  );
  const historyChannelSourceKey =
    activeHistoryEntry?.sourceIntentKey ?? sourceIntentKey;
  const channelIntent = useMemo(
    () =>
      effectiveSwapInitParams?.tradeAgainFromHistory
        ? {
            key: `${historyChannelSourceKey}|${effectiveSwapInitParams.tradeAgainRequestId ?? ''}|${getSwapHistorySourceIntentKey(effectiveSwapInitParams)}`,
            params: effectiveSwapInitParams,
            claim: claimHistoryIntent,
          }
        : undefined,
    [claimHistoryIntent, effectiveSwapInitParams, historyChannelSourceKey],
  );

  const defaultToSwapOnInit =
    platformEnv.isNative && pageType === EPageType.modal && marketNonStockTrade;
  const fallbackNetworkId =
    defaultToSwapOnInit &&
    !initialSelectedTokensOnInit &&
    effectiveSwapInitParams === swapInitParams &&
    swapInitParams?.importNetworkId;
  const pendingSwapDraft = useMemo(
    () =>
      fallbackNetworkId
        ? { current: undefined as ISwapInputAmountDraft | undefined }
        : undefined,
    [fallbackNetworkId],
  );
  return (
    <SwapProviderMirror
      storeName={storeName}
      draftOwnerKey={draftOwnerKey}
      draftNetworkId={draftNetworkId}
      initialSelectedTokensOnInit={initialSelectedTokensOnInit}
      defaultToSwapOnInit={defaultToSwapOnInit}
      pendingSwapDraft={pendingSwapDraft}
      homeSelectedAccountOnInit={homeSelectedAccountOnInit}
    >
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <LazyPageContainer
          eager={storeName === EJotaiContextStoreNames.swapHomeTradePanel}
        >
          <SwapHistoryTradeAgainContext.Provider value={tradeAgainHandler}>
            <SwapInitialSelectionTimeoutContext.Provider
              value={
                !effectiveSwapInitParams?.tradeAgainFromHistory &&
                !effectiveSwapInitParams?.importFromToken &&
                !effectiveSwapInitParams?.importToToken &&
                !effectiveSwapInitParams?.importNetworkId
              }
            >
              <SwapHistoryChannelIntentContext.Provider value={channelIntent}>
                <SwapHistoryScrollRefContext.Provider
                  value={tradeAgainScrollViewRef}
                >
                  <SwapTabPrefillPendingContext.Provider
                    value={isSwapTabPrefillPending}
                  >
                    <SwapTwapFundingContext.Provider
                      value={
                        effectiveSwapInitParams?.stockFunding?.twapTarget
                          ? effectiveSwapInitParams
                          : undefined
                      }
                    >
                      <SwapFormSourceAccountContext.Provider value={formSource}>
                        <SwapMainLoad
                          {...props}
                          storeName={storeName}
                          pageType={pageType}
                          pendingSwapDraft={pendingSwapDraft}
                          swapInitParams={effectiveSwapInitParams}
                          openerSwapInitParams={swapInitParams}
                        />
                      </SwapFormSourceAccountContext.Provider>
                    </SwapTwapFundingContext.Provider>
                  </SwapTabPrefillPendingContext.Provider>
                </SwapHistoryScrollRefContext.Provider>
              </SwapHistoryChannelIntentContext.Provider>
            </SwapInitialSelectionTimeoutContext.Provider>
          </SwapHistoryTradeAgainContext.Provider>
        </LazyPageContainer>
      </MarketWatchListProviderMirrorV2>
    </SwapProviderMirror>
  );
};

export default SwapMainLandWithPageType;
