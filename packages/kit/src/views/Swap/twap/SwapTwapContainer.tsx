import type { ReactNode } from 'react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  EPageType,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  ScrollView,
  SizableText,
  XStack,
  YStack,
  useBackHandler,
  useMedia,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ETabName } from '@onekeyhq/kit/src/components/tradingTabNames';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useSwapActions,
  useSwapTwapSettledTokenKeysAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes/swap';
import {
  ESwapTwapFormError,
  getSwapTwapTradeAgainPrefill,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ESwapSource,
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { SwapThirdPartyNotice } from '../components/SwapThirdPartyNotice';
import { useSwapAddressInfo } from '../hooks/useSwapAccount';
import { useSwapAmountKeypadPane } from '../pages/components/SwapAmountKeypadContext';
import SwapHeaderRightActionContainer from '../pages/components/SwapHeaderRightActionContainer';
import {
  useSwapHistoryScrollToTop,
  useSwapHistoryTradeAgainHandler,
} from '../pages/components/SwapHistoryTradeAgainContext';
import SwapProTabListContainer, {
  type ISelectOrderTab,
} from '../pages/components/SwapProTabListContainer';
import SwapQuoteInput from '../pages/components/SwapQuoteInput';
import SwapTipsContainer from '../pages/components/SwapTipsContainer';
import {
  SWAP_TWO_PANE_GAP,
  SwapTwoPaneForm,
  SwapTwoPaneSide,
} from '../pages/components/SwapTwoPane';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../utils/swapDesktopCardShadow';

import {
  TwapActionSection,
  TwapPriceProtectionCard,
  TwapRateProviderRow,
  TwapScheduleControls,
} from './components/TwapFormControls';
import {
  TwapDesktopOrderPanel,
  TwapOrderList,
} from './components/TwapOrderListPanel';
import {
  TwapPairRateChart,
  TwapRateChartDialog,
} from './components/TwapPairRateChart';
import { showTwapReviewDialog } from './dialogs/TwapReviewDialog';
import { useSwapTwapOrders } from './hooks/useSwapTwapOrders';
import { useSwapTwapQuote } from './hooks/useSwapTwapQuote';
import { useTwapProtectionInput } from './hooks/useTwapProtectionInput';
import {
  type ITwapVisit,
  logTwapInteraction,
  logTwapOrderAction,
} from './utils/twapAnalytics';
import { getTwapTokenKey } from './utils/twapTokenKey';

import type { ISwapRatePanelTab } from '../components/SwapOrderTabsPanel';
import type { ISwapFormPane } from '../utils/swapTradePaneLayout';
import type { ScrollViewInstance } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface ISwapTwapContainerProps {
  visit?: ITwapVisit;
  visible: boolean;
  tradeAgain?: boolean;
  entryRequestId?: string | number;
  swapSource?: ESwapSource;
  captureReviewInput: (receivingAddress: string) => {
    isCurrent: () => boolean;
    consumeInput: () => boolean;
  };
  pageType?: EPageType;
  storeName: EJotaiContextStoreNames;
  onSelectToken: (type: ESwapDirectionType) => void;
  onTokenPress: (token: ISwapToken) => void;
  fetchLoading: boolean;
  onSelectPercentageStage: (stage: number) => void;
  onBalanceMaxPress: () => void;
  onToAnotherAddressModal: () => void;
  supportNetworksList: ISwapNetwork[];
  supportNetworksReady: boolean;
  routeSwapType?: import('@onekeyhq/shared/types/swap/types').ESwapTabSwitchType;
  headerContent?: ReactNode;
  hasExternalHeader?: boolean;
  hideSwapTips?: boolean;
  autoFocusFromInput?: boolean;
  showThirdPartyNotice?: boolean;
  // Landscape tablets show the pair rate chart beside the form.
  pane?: ISwapFormPane;
}

const SwapTwapContainer = memo(function SwapTwapContainer({
  captureReviewInput,
  visit,
  visible,
  tradeAgain,
  entryRequestId,
  swapSource,
  pageType,
  storeName,
  onSelectToken,
  onTokenPress,
  fetchLoading,
  onSelectPercentageStage,
  onBalanceMaxPress,
  onToAnotherAddressModal,
  supportNetworksList,
  supportNetworksReady,
  routeSwapType,
  headerContent,
  hasExternalHeader,
  hideSwapTips,
  autoFocusFromInput,
  showThirdPartyNotice,
  pane,
}: ISwapTwapContainerProps) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  const desktopScrollViewRef = useRef<ScrollViewInstance>(null);
  const bottomOffset = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 60;
  const tabBarOffset = useScrollContentTabBarOffset();
  const { keypadStore, pageRef, measurePane } = useSwapAmountKeypadPane(pane);
  useBackHandler(
    keypadStore?.lower,
    platformEnv.isNativeAndroid && visible && !!keypadStore,
  );

  const [reviewOpen, setReviewOpen] = useState(false);
  const [rateChartOpen, setRateChartOpen] = useState(false);
  const mobileOrderTabRef = useRef<ISelectOrderTab>(null);
  const mobileReviewRef = useRef<() => boolean>(null);
  const [desktopTab, setDesktopTab] = useState<ISwapRatePanelTab>('rate');

  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const {
    applyTwapProtectionPrefill,
    selectFromToken,
    selectToToken,
    setSwapUserInputAmount,
  } = useSwapActions().current;

  const {
    fromToken,
    toToken,
    fromAmount,
    intervalSeconds,
    setIntervalSeconds,
    numberOfParts,
    setNumberOfParts,
    protectionTier,
    protectionMode,
    priceProtectionPercent,
    protectionRate,
    referenceQuote,
    protectionQuotePending,
    handlePriceProtectionChange,
    priceProtectionConfirmed,
    priceProtectionConfirmedAtMs,
    setPriceProtectionConfirmed,
    quote,
    quoteExpired,
    quoteFeeStatus,
    displayQuote,
    quoteLoading,
    quoteError,
    formError,
    autoRefreshActive,
    refreshQuote,
    refreshExpiredQuote,
  } = useSwapTwapQuote({
    paused: reviewOpen,
    visitId: visible ? visit?.visitId : undefined,
  });
  const protectionInput = useTwapProtectionInput({
    fromToken,
    toToken,
    fromAmount,
    quote,
    displayQuote,
    referenceQuote,
    protectionQuotePending,
    protectionRate,
    priceProtectionPercent,
    onPriceProtectionChange: handlePriceProtectionChange,
  });
  const { invalid: invalidProtection } = protectionInput;

  const isBesidePane = !!pane && !pane.isHidden;

  const {
    openOrders,
    historyOrders,
    selectedId,
    selectedEvmDeriveType,
    loading: ordersLoading,
    onRetry: retryTwapOrders,
    warningsByOrderId,
    getOrderFunding,
    refreshOrders,
  } = useSwapTwapOrders();

  const hasPositiveAmount = useMemo(() => {
    const bn = new BigNumber(fromAmount);
    return bn.isFinite() && bn.gt(0);
  }, [fromAmount]);

  const handleApplyTradeAgain = useCallback(
    (order: ISwapTwapLocalOrder) => {
      const prefill = getSwapTwapTradeAgainPrefill(order);
      const skipEqualCheck = !equalTokenNoCaseSensitive({
        token1: prefill.fromToken,
        token2: prefill.toToken,
      });
      void selectFromToken(prefill.fromToken, false, true, skipEqualCheck);
      void selectToToken(prefill.toToken, true, skipEqualCheck);
      setNumberOfParts(prefill.numberOfParts);
      setIntervalSeconds(prefill.timeBetweenParts);
      applyTwapProtectionPrefill(prefill);
      setSwapUserInputAmount(ESwapDirectionType.FROM, {
        value: prefill.fromTokenAmount,
        isInput: true,
      });
    },
    [
      applyTwapProtectionPrefill,
      selectFromToken,
      selectToToken,
      setIntervalSeconds,
      setNumberOfParts,
      setSwapUserInputAmount,
    ],
  );

  const handleOpenOrderDetail = useCallback(
    (order: ISwapTwapLocalOrder) => {
      dismissKeyboard();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.TwapOrderDetail,
        params: {
          orderId: order.id,
          orderItem: order,
          initialFunding: getOrderFunding(order),
          analyticsSource: platformEnv.isNative ? 'native' : 'desktop',
          storeName,
          onTradeAgain: handleApplyTradeAgain,
          onViewHistory: () => {
            setDesktopTab('history');
            mobileOrderTabRef.current?.(ETabName.SwapOrderHistory);
          },
        },
      });
    },
    [getOrderFunding, handleApplyTradeAgain, navigation, storeName],
  );

  const payer = fromAddressInfo.accountInfo?.account;
  const accountId = payer?.id;
  const userAddress = fromAddressInfo.address;
  // Lock and signing overlays hide the page without ending the TWAP visit.
  const canSelectOrders =
    (visible || !!visit) &&
    selectedId === (payer?.indexedAccountId || accountId) &&
    (!selectedEvmDeriveType ||
      selectedEvmDeriveType === fromAddressInfo.deriveType);
  // Returning to the same payer or visit must not revive a previous review.
  useLayoutEffect(
    () => () => {
      mobileReviewRef.current = null;
    },
    [canSelectOrders, accountId, userAddress, visit, entryRequestId],
  );

  const handleReviewPress = useCallback(() => {
    if (
      invalidProtection ||
      !accountId ||
      !userAddress ||
      !fromToken ||
      !toToken ||
      !quote
    ) {
      return;
    }
    if (refreshExpiredQuote()) {
      return;
    }
    const receivingAddress = toAddressInfo.address || userAddress;
    const { isCurrent, consumeInput } = captureReviewInput(receivingAddress);
    let handled = false;
    mobileReviewRef.current = canSelectOrders ? isCurrent : null;
    const releaseMobileReview = () => {
      if (mobileReviewRef.current === isCurrent) mobileReviewRef.current = null;
    };
    const closeReview = () => {
      releaseMobileReview();
      if (isCurrent()) setReviewOpen(false);
    };
    dismissKeyboard();
    setReviewOpen(true);
    showTwapReviewDialog({
      title: intl.formatMessage({
        id: ETranslations.swap_twap_review_order__action,
      }),
      snapshot: {
        storeName,
        accountId,
        userAddress,
        receivingAddress,
        fromToken,
        toToken,
        fromAmount,
        numberOfParts,
        intervalSeconds,
        priceProtectionPercent,
        visitId: visit?.visitId,
        swapSource,
        walletType: fromAddressInfo.activeAccount?.wallet?.type,
        protectionMode,
        highProtectionConfirmedAtMs: priceProtectionConfirmedAtMs,
        createFrom: pageType === EPageType.modal ? 'modal' : 'swapPage',
        quote,
      },
      onDismissStart: releaseMobileReview,
      onClose: closeReview,
      onOrderCreated: (createdOrder) => {
        if (handled) return;
        handled = true;
        const selectOpen =
          mobileReviewRef.current === isCurrent &&
          createdOrder.isBroadcasted &&
          createdOrder.accountId === accountId &&
          createdOrder.userAddress.toLowerCase() === userAddress.toLowerCase();
        closeReview();
        const consumed = consumeInput();
        if (!platformEnv.isNative) {
          appEventBus.emit(
            EAppEventBusNames.SwapLimitOrderBuildSuccess,
            undefined,
          );
        } else if (selectOpen && consumed) {
          mobileOrderTabRef.current?.(ETabName.SwapProOpenOrders);
        }
        void refreshOrders({ createdOrder });
      },
    });
  }, [
    captureReviewInput,
    visit,
    swapSource,
    fromAddressInfo.activeAccount?.wallet?.type,
    priceProtectionConfirmedAtMs,
    protectionMode,
    pageType,
    accountId,
    userAddress,
    canSelectOrders,
    fromAmount,
    fromToken,
    intervalSeconds,
    invalidProtection,
    intl,
    numberOfParts,
    priceProtectionPercent,
    quote,
    refreshExpiredQuote,
    refreshOrders,
    storeName,
    toAddressInfo.address,
    toToken,
  ]);

  const showDesktopLayout =
    gtLg && pageType !== EPageType.modal && !platformEnv.isNative;
  const isWebModal = pageType === EPageType.modal && !platformEnv.isNative;
  const inlineChart = showDesktopLayout || isBesidePane;
  const twapEntry = useSwapHistoryTradeAgainHandler()?.twapEntry;
  const activeVisit = visible && !reviewOpen ? visit : undefined;
  useLayoutEffect(() => {
    if (!activeVisit) return;
    const fallback =
      routeSwapType === ESwapTabSwitchType.TWAP ? 'route' : 'default';
    const source =
      twapEntry?.consume(entryRequestId) ??
      (tradeAgain ? 'tradeAgain' : fallback);
    const layout = isBesidePane ? 'tablet' : 'compact';
    activeVisit.enter(
      source,
      showDesktopLayout ? 'desktop' : layout,
      hasPositiveAmount,
    );
  }, [
    activeVisit,
    entryRequestId,
    hasPositiveAmount,
    isBesidePane,
    routeSwapType,
    showDesktopLayout,
    twapEntry,
    tradeAgain,
  ]);
  const showRateChartModalTrigger =
    !inlineChart && Boolean(fromToken && toToken);
  useEffect(() => {
    if (inlineChart) setRateChartOpen(false);
  }, [inlineChart]);

  const handleOpenRateChart = useCallback(() => {
    dismissKeyboard();
    setRateChartOpen(true);
    logTwapInteraction(visit?.visitId, {
      action: 'chartOpen',
      layout: 'dialog',
    });
  }, [visit]);
  const handleCloseRateChart = useCallback(async () => {
    setRateChartOpen(false);
  }, []);

  useSwapHistoryScrollToTop(
    showDesktopLayout ? desktopScrollViewRef : scrollViewRef,
  );

  const thirdPartyNotice = showThirdPartyNotice ? (
    <SwapThirdPartyNotice />
  ) : null;

  const [settledTokenKeys] = useSwapTwapSettledTokenKeysAtom();
  const rateChartProps = {
    visitId: visit?.visitId,
    initialProtectionPending: protectionQuotePending && !displayQuote,
    tokenDetailsPending:
      settledTokenKeys.from !== getTwapTokenKey(fromToken) ||
      settledTokenKeys.to !== getTwapTokenKey(toToken),
    fromToken,
    toToken,
    protection: protectionInput.protection,
    toIsBase: protectionInput.toIsBase,
    onReverse: protectionInput.reverse,
  };
  const rateChart = <TwapPairRateChart {...rateChartProps} />;
  const formControls = (
    <YStack gap="$3">
      <SwapQuoteInput
        fromAmount={fromAmount}
        autoFocusFromInput={autoFocusFromInput}
        onSelectToken={onSelectToken}
        selectLoading={fetchLoading}
        onSelectPercentageStage={onSelectPercentageStage}
        onBalanceMaxPress={onBalanceMaxPress}
      />
      <TwapScheduleControls
        visitId={visit?.visitId}
        intervalSeconds={intervalSeconds}
        onIntervalChange={setIntervalSeconds}
        numberOfParts={numberOfParts}
        onPartsChange={setNumberOfParts}
      />
      <TwapPriceProtectionCard
        visit={activeVisit}
        fromToken={fromToken}
        toToken={toToken}
        input={protectionInput}
        priceProtectionPercent={priceProtectionPercent}
        protectionTier={protectionTier}
        priceProtectionConfirmed={priceProtectionConfirmed}
        onPriceProtectionConfirmedChange={setPriceProtectionConfirmed}
        onOpenRateChart={
          showRateChartModalTrigger ? handleOpenRateChart : undefined
        }
      />
      <TwapActionSection
        visit={activeVisit}
        awaitingQuote={protectionQuotePending}
        fromToken={fromToken}
        toToken={toToken}
        fromAmount={fromAmount}
        quote={quote}
        quoteExpired={quoteExpired}
        quoteFeeStatus={invalidProtection ? undefined : quoteFeeStatus}
        quoteLoading={quoteLoading}
        quoteError={quoteError}
        formError={
          invalidProtection && formError === ESwapTwapFormError.NONE
            ? ESwapTwapFormError.PROTECTION_INVALID
            : formError
        }
        onOpenRecipientAddress={onToAnotherAddressModal}
        onReviewPress={handleReviewPress}
      />
      <TwapRateProviderRow
        visitId={visit?.visitId}
        fromToken={fromToken}
        toToken={toToken}
        quote={displayQuote}
        quoteLoading={quoteLoading}
        autoRefreshActive={autoRefreshActive}
        refreshAction={refreshQuote}
      />
    </YStack>
  );

  if (showDesktopLayout) {
    const desktopFormCard = (
      <YStack
        p="$6"
        gap="$4"
        borderRadius="$6"
        borderWidth={1}
        borderColor="$borderSubdued"
        elevationAndroid="$1"
        $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
        style={SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
      >
        <XStack alignItems="center" justifyContent="space-between">
          <SizableText size="$headingLg" color="$text">
            {intl.formatMessage({ id: ETranslations.swap_twap__title })}
          </SizableText>
          <SwapHeaderRightActionContainer
            storeName={storeName}
            pageType={pageType}
            iconSize="$5"
            iconColor="$iconStrong"
            routeSwapType={routeSwapType}
          />
        </XStack>
        {formControls}
      </YStack>
    );

    return (
      <ScrollView
        ref={desktopScrollViewRef}
        flex={1}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {hideSwapTips ? null : <SwapTipsContainer pageType={pageType} />}
        {headerContent && !hasExternalHeader ? (
          <YStack pt="$8" pb="$4">
            {headerContent}
          </YStack>
        ) : null}

        <XStack
          gap="$1"
          px="$5"
          flex={1}
          width="100%"
          maxWidth={1140}
          marginHorizontal="auto"
        >
          {/* Both columns are always shown; only the right column's content
              changes. The form is never remounted, which keeps the amount
              input's focus while typing. */}
          <YStack p="$5" flexBasis="50%" gap="$4">
            {desktopFormCard}
            {thirdPartyNotice}
          </YStack>
          <YStack p="$5" flexBasis="50%">
            <TwapDesktopOrderPanel
              rateTab={{
                activeTab: desktopTab,
                onChange: setDesktopTab,
                onTabPress: (tab) => {
                  if (tab === 'rate') {
                    logTwapInteraction(visit?.visitId, {
                      action: 'chartOpen',
                      layout: 'inline',
                    });
                  } else
                    logTwapOrderAction({
                      action: 'switchTab',
                      source: 'desktop',
                      tab,
                    });
                },
                chart: rateChart,
              }}
              loading={ordersLoading}
              onRetry={retryTwapOrders}
              openOrders={openOrders}
              historyOrders={historyOrders}
              warningsByOrderId={warningsByOrderId}
              onOrderPress={handleOpenOrderDetail}
            />
          </YStack>
        </XStack>
      </ScrollView>
    );
  }

  const handlePositionPress = (token: ISwapToken) => {
    onTokenPress(token);
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  };
  const tips = hideSwapTips ? null : (
    <SwapTipsContainer pageType={pageType} maxWidth={pane?.maxPageWidth} />
  );

  const hideMobileLists = !pane && hasPositiveAmount;
  const renderMobileOrders = (type: 'open' | 'history') => {
    if (hideMobileLists) return undefined;
    return (
      <YStack flexGrow={1} pt="$3">
        <TwapOrderList
          type={type}
          loading={ordersLoading}
          onRetry={retryTwapOrders}
          orders={type === 'open' ? openOrders : historyOrders}
          warningsByOrderId={type === 'open' ? warningsByOrderId : undefined}
          onOrderPress={handleOpenOrderDetail}
        />
      </YStack>
    );
  };
  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onScrollBeginDrag={
        platformEnv.isNativeAndroid
          ? keypadStore?.handleScrollBeginDrag
          : undefined
      }
      ref={scrollViewRef}
      bottomOffset={bottomOffset}
    >
      {pane?.topInset ? null : tips}
      {headerContent && !hasExternalHeader ? (
        <YStack pt="$8" pb="$4">
          {headerContent}
        </YStack>
      ) : null}

      <YStack
        pt="$2.5"
        px="$5"
        pb={platformEnv.isNative ? tabBarOffset : '$5'}
        gap="$4"
        width="100%"
        maxWidth={pane || isWebModal ? pane?.maxPageWidth : 520}
        alignSelf="center"
      >
        {pane ? (
          <XStack flexWrap="wrap" columnGap={SWAP_TWO_PANE_GAP}>
            <SwapTwoPaneForm pt={pane.topInset} gap="$4">
              {pane.topInset ? tips : null}
              {formControls}
              {thirdPartyNotice}
            </SwapTwoPaneForm>
            <SwapTwoPaneSide pane={pane} pt={pane.topInset ? '$1' : '$0'}>
              {isBesidePane ? (
                <YStack gap="$3" flex={1}>
                  <SizableText
                    testID="swap-twap-ipad-rate-title"
                    size="$bodyLgMedium"
                    color="$text"
                    py="$1"
                  >
                    {intl.formatMessage({
                      id: ETranslations.swap_twap_price_protection__title,
                    })}
                  </SizableText>
                  {rateChart}
                </YStack>
              ) : null}
            </SwapTwoPaneSide>
          </XStack>
        ) : (
          <YStack gap="$4">
            {formControls}
            {thirdPartyNotice}
          </YStack>
        )}

        {/* A tablet keeps the lists below the form, as the swap form does. */}
        {platformEnv.isNative ? (
          <YStack pt="$2" display={hideMobileLists ? 'none' : 'flex'}>
            <SwapProTabListContainer
              hidden={hideMobileLists}
              orderTabRef={mobileOrderTabRef}
              onTokenPress={pane ? handlePositionPress : onTokenPress}
              supportNetworksList={supportNetworksList}
              supportNetworksReady={supportNetworksReady}
              customOpenOrdersContent={renderMobileOrders('open')}
              customOrderHistoryContent={renderMobileOrders('history')}
            />
          </YStack>
        ) : null}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  return (
    <>
      {keypadStore ? (
        <YStack flex={1} ref={pageRef} onLayout={measurePane}>
          {page}
        </YStack>
      ) : (
        page
      )}
      {!inlineChart && (showRateChartModalTrigger || rateChartOpen) ? (
        <TwapRateChartDialog
          {...rateChartProps}
          open={rateChartOpen}
          onClose={handleCloseRateChart}
        />
      ) : null}
    </>
  );
});

export default SwapTwapContainer;
