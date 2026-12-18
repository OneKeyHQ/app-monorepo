import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
  useMedia,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useSwapActions,
  useSwapFromTokenAmountAtom,
  useSwapProEnableCurrentSymbolAtom,
  useSwapToTokenAmountAtom,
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
import { getSwapTwapTradeAgainPrefill } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { TwapPreQuoteIntro } from '../components/SwapPreQuoteIntro';
import { SwapThirdPartyNotice } from '../components/SwapThirdPartyNotice';
import { useSwapAddressInfo } from '../hooks/useSwapAccount';
import { useSwapAmountKeypadPane } from '../pages/components/SwapAmountKeypadContext';
import SwapHeaderRightActionContainer from '../pages/components/SwapHeaderRightActionContainer';
import { useSwapHistoryScrollToTop } from '../pages/components/SwapHistoryTradeAgainContext';
import SwapProTabListContainer from '../pages/components/SwapProTabListContainer';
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
  TwapPriceProtectionCard,
  TwapProviderAndActionSection,
  TwapScheduleControls,
} from './components/TwapFormControls';
import {
  TwapDesktopOrderPanel,
  TwapOrderList,
} from './components/TwapOrderListPanel';
import { TwapSchedulePreviewCard } from './components/TwapSchedulePreview';
import { showTwapReviewDialog } from './dialogs/TwapReviewDialog';
import {
  filterSwapTwapOrders,
  useSwapTwapOrders,
} from './hooks/useSwapTwapOrders';
import { useSwapTwapQuote } from './hooks/useSwapTwapQuote';

import type { ISwapFormPane } from '../utils/swapTradePaneLayout';
import type { ScrollViewInstance } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface ISwapTwapContainerProps {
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
  // A landscape tablet shows the schedule preview or the orders beside the
  // form, as desktop does, laid out like the swap form's provider panel.
  pane?: ISwapFormPane;
}

const SwapTwapContainer = memo(function SwapTwapContainer({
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

  const [reviewOpen, setReviewOpen] = useState(false);
  const [forceOrdersPanel, setForceOrdersPanel] = useState(false);

  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [swapCurrentSymbolEnable] = useSwapProEnableCurrentSymbolAtom();
  const { selectFromToken, selectToToken, setSwapUserInputAmount } =
    useSwapActions().current;

  const {
    fromToken,
    toToken,
    fromAmount,
    intervalSeconds,
    setIntervalSeconds,
    numberOfParts,
    setNumberOfParts,
    totalDurationSeconds,
    protectionTier,
    priceProtectionPercent,
    handlePriceProtectionChange,
    priceProtectionConfirmed,
    setPriceProtectionConfirmed,
    rateInverted,
    setRateInverted,
    quote,
    displayQuote,
    displayToAmount,
    quoteLoading,
    quoteError,
    formError,
    refreshExpiredQuote,
  } = useSwapTwapQuote({ paused: reviewOpen });

  const isBesidePane = !!pane && !pane.isHidden;

  const {
    orders,
    openOrders,
    historyOrders,
    warningsByOrderId,
    refreshOrders,
  } = useSwapTwapOrders();
  // Only the lists below the form have the switch for this filter. The orders
  // beside it show everything.
  const filterTokens = useMemo(
    () =>
      swapCurrentSymbolEnable
        ? [fromToken, toToken].filter(
            (token): token is ISwapToken => token !== undefined,
          )
        : undefined,
    [fromToken, swapCurrentSymbolEnable, toToken],
  );
  const listedOpenOrders = useMemo(
    () => filterSwapTwapOrders(openOrders, filterTokens),
    [filterTokens, openOrders],
  );
  const listedHistoryOrders = useMemo(
    () => filterSwapTwapOrders(historyOrders, filterTokens),
    [filterTokens, historyOrders],
  );

  const hasPositiveAmount = useMemo(() => {
    const bn = new BigNumber(fromAmount);
    return bn.isFinite() && bn.gt(0);
  }, [fromAmount]);

  const prevFromAmountRef = useRef(fromAmount);
  useEffect(() => {
    if (fromAmount !== prevFromAmountRef.current) {
      prevFromAmountRef.current = fromAmount;
      if (hasPositiveAmount && forceOrdersPanel) {
        setForceOrdersPanel(false);
      }
    }
  }, [forceOrdersPanel, fromAmount, hasPositiveAmount]);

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
      handlePriceProtectionChange(
        prefill.priceProtectionPercent,
        prefill.priceProtectionEdited,
      );
      setSwapUserInputAmount(ESwapDirectionType.FROM, {
        value: prefill.fromTokenAmount,
        isInput: true,
      });
    },
    [
      handlePriceProtectionChange,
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
          storeName,
          onTradeAgain: handleApplyTradeAgain,
        },
      });
    },
    [handleApplyTradeAgain, navigation, storeName],
  );

  const handleReviewPress = useCallback(() => {
    const accountId = fromAddressInfo.accountInfo?.account?.id;
    const userAddress = fromAddressInfo.address;
    if (!accountId || !userAddress || !fromToken || !toToken || !quote) {
      return;
    }
    if (refreshExpiredQuote()) {
      return;
    }
    const receivingAddress = toAddressInfo.address || userAddress;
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
        quote,
      },
      onClose: () => {
        setReviewOpen(false);
      },
      onOrderCreated: () => {
        setReviewOpen(false);
        setFromTokenAmount({ value: '', isInput: false });
        setToTokenAmount({ value: '', isInput: false });
        appEventBus.emit(
          EAppEventBusNames.SwapLimitOrderBuildSuccess,
          undefined,
        );
        void refreshOrders();
      },
    });
  }, [
    fromAddressInfo.accountInfo?.account?.id,
    fromAddressInfo.address,
    fromAmount,
    fromToken,
    intervalSeconds,
    intl,
    numberOfParts,
    priceProtectionPercent,
    quote,
    refreshExpiredQuote,
    refreshOrders,
    setFromTokenAmount,
    setToTokenAmount,
    storeName,
    toAddressInfo.address,
    toToken,
  ]);

  const showDesktopLayout =
    gtLg && pageType !== EPageType.modal && !platformEnv.isNative;

  // Wide desktop shows orders in the right column. Elsewhere the header's own
  // history button opens the shared history page, as on the other tabs.
  const handleToggleOrdersPanel = useCallback(() => {
    setForceOrdersPanel((prev) => !prev);
  }, []);

  useSwapHistoryScrollToTop(
    showDesktopLayout ? desktopScrollViewRef : scrollViewRef,
  );

  const thirdPartyNotice = showThirdPartyNotice ? (
    <SwapThirdPartyNotice />
  ) : null;

  // Cards beside the desktop form, and without a border in a tablet's column.
  const renderSchedule = (borderless: boolean) => (
    <TwapSchedulePreviewCard
      borderless={borderless}
      fromToken={fromToken}
      toToken={toToken}
      fromAmount={fromAmount}
      toAmount={displayToAmount}
      instantRate={quote?.instantRate}
      quote={quote}
      numberOfParts={numberOfParts}
      intervalSeconds={intervalSeconds}
    />
  );
  const renderOrders = (borderless: boolean) => (
    <TwapDesktopOrderPanel
      borderless={borderless}
      openOrders={openOrders}
      historyOrders={historyOrders}
      warningsByOrderId={warningsByOrderId}
      onOrderPress={handleOpenOrderDetail}
    />
  );

  const renderFormControls = (isMobileSurface: boolean) => (
    <YStack gap="$3">
      <SwapQuoteInput
        autoFocusFromInput={autoFocusFromInput}
        onSelectToken={onSelectToken}
        selectLoading={fetchLoading}
        onSelectPercentageStage={onSelectPercentageStage}
        onBalanceMaxPress={onBalanceMaxPress}
      />
      <TwapScheduleControls
        intervalSeconds={intervalSeconds}
        onIntervalChange={setIntervalSeconds}
        numberOfParts={numberOfParts}
        onPartsChange={setNumberOfParts}
      />
      <TwapPriceProtectionCard
        fromToken={fromToken}
        toToken={toToken}
        fromAmount={fromAmount}
        quote={displayQuote}
        priceProtectionPercent={priceProtectionPercent}
        protectionTier={protectionTier}
        onPriceProtectionChange={handlePriceProtectionChange}
        priceProtectionConfirmed={priceProtectionConfirmed}
        onPriceProtectionConfirmedChange={setPriceProtectionConfirmed}
        rateInverted={rateInverted}
        onToggleRateInverted={() => setRateInverted((prev) => !prev)}
      />
      <TwapProviderAndActionSection
        fromToken={fromToken}
        toToken={toToken}
        fromAmount={fromAmount}
        numberOfParts={numberOfParts}
        intervalSeconds={intervalSeconds}
        totalDurationSeconds={totalDurationSeconds}
        quote={quote}
        displayToAmount={displayToAmount}
        quoteLoading={quoteLoading}
        quoteError={quoteError}
        formError={formError}
        showMobileScheduleRow={isMobileSurface}
        onOpenRecipientAddress={onToAnotherAddressModal}
        onReviewPress={handleReviewPress}
      />
    </YStack>
  );

  if (showDesktopLayout) {
    const showRightSchedule = hasPositiveAmount && !forceOrdersPanel;
    const showRightOrders =
      forceOrdersPanel || (!hasPositiveAmount && orders.length > 0);

    let rightColumnContent: ReactNode;
    if (showRightOrders) {
      rightColumnContent = renderOrders(false);
    } else {
      // Before an amount, with no orders to list, the right column explains
      // TWAP, as the Swap & Bridge tab does with its provider panel. The
      // schedule then pushes the intro out, which lies over it meanwhile.
      rightColumnContent = (
        <YStack position="relative">
          {showRightSchedule ? renderSchedule(false) : null}
          <TwapPreQuoteIntro
            shown={!showRightSchedule}
            intervalSeconds={intervalSeconds}
          />
        </YStack>
      );
    }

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
            onHistoryPress={handleToggleOrdersPanel}
          />
        </XStack>
        {renderFormControls(false)}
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
            {rightColumnContent}
          </YStack>
        </XStack>
      </ScrollView>
    );
  }

  const mobileFormControls = renderFormControls(!isBesidePane);
  const handlePositionPress = (token: ISwapToken) => {
    onTokenPress(token);
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  };
  const tips = hideSwapTips ? null : (
    <SwapTipsContainer pageType={pageType} maxWidth={pane?.maxPageWidth} />
  );

  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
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
        maxWidth={pane ? pane.maxPageWidth : 520}
        alignSelf="center"
      >
        {pageType === EPageType.modal && !platformEnv.isNative ? (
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
        ) : null}

        {pane ? (
          <XStack flexWrap="wrap" columnGap={SWAP_TWO_PANE_GAP}>
            <SwapTwoPaneForm pt={pane.topInset} gap="$4">
              {pane.topInset ? tips : null}
              {mobileFormControls}
              {thirdPartyNotice}
            </SwapTwoPaneForm>
            <SwapTwoPaneSide pane={pane}>
              {isBesidePane && hasPositiveAmount ? renderSchedule(true) : null}
              {/* The orders panel matches the form's height and scrolls
                  inside, as the swap form's provider panel does. */}
              {isBesidePane && !hasPositiveAmount ? (
                <YStack
                  position="absolute"
                  top={0}
                  bottom={0}
                  left={0}
                  right={0}
                >
                  {renderOrders(true)}
                </YStack>
              ) : null}
            </SwapTwoPaneSide>
          </XStack>
        ) : (
          mobileFormControls
        )}

        {/* A tablet keeps the lists below the form, as the swap form does. */}
        {platformEnv.isNative && (pane || !hasPositiveAmount) ? (
          <YStack pt="$2">
            <SwapProTabListContainer
              onTokenPress={pane ? handlePositionPress : onTokenPress}
              supportNetworksList={supportNetworksList}
              supportNetworksReady={supportNetworksReady}
              customOpenOrdersContent={
                <YStack flexGrow={1} pt="$3">
                  <TwapOrderList
                    type="open"
                    orders={listedOpenOrders}
                    warningsByOrderId={warningsByOrderId}
                    onOrderPress={handleOpenOrderDetail}
                  />
                </YStack>
              }
              customOrderHistoryContent={
                <YStack flexGrow={1} pt="$3">
                  <TwapOrderList
                    type="history"
                    orders={listedHistoryOrders}
                    onOrderPress={handleOpenOrderDetail}
                  />
                </YStack>
              }
            />
          </YStack>
        ) : null}

        {pane ? null : thirdPartyNotice}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  if (!keypadStore) return page;
  return (
    <YStack flex={1} ref={pageRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
});

export default SwapTwapContainer;
