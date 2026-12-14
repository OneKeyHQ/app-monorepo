import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  AnimatePresence,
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
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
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

import { SwapThirdPartyNotice } from '../components/SwapThirdPartyNotice';
import { useSwapAddressInfo } from '../hooks/useSwapAccount';
import { useSwapAmountKeypadPane } from '../pages/components/SwapAmountKeypadContext';
import SwapHeaderRightActionContainer from '../pages/components/SwapHeaderRightActionContainer';
import { useSwapHistoryScrollToTop } from '../pages/components/SwapHistoryTradeAgainContext';
import SwapProTabListContainer from '../pages/components/SwapProTabListContainer';
import SwapQuoteInput from '../pages/components/SwapQuoteInput';
import {
  SWAP_TWO_PANE_FORM_GROW,
  SWAP_TWO_PANE_FORM_WIDTH,
  SWAP_TWO_PANE_GAP,
  SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH,
  SWAP_TWO_PANE_MIN_PANEL_WIDTH,
  SWAP_TWO_PANE_PANEL_GROW,
} from '../pages/components/SwapSwapMbContainer';
import SwapTipsContainer from '../pages/components/SwapTipsContainer';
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
import { useSwapTwapOrders } from './hooks/useSwapTwapOrders';
import { useSwapTwapQuote } from './hooks/useSwapTwapQuote';

import type { ScrollViewInstance } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

const TWAP_RIGHT_COLUMN_HIDDEN_STYLE = { opacity: 0 } as const;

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
  // A landscape iPad shows the schedule preview or the orders beside the
  // form, as desktop does, laid out like the swap form's provider panel.
  twoPaneCapable?: boolean;
  // The side pane wraps under the form with no content, so the form fills
  // the page (an upright iPad). The form keeps its parent either way.
  twoPaneHidden?: boolean;
  // The form and the side pane share the row evenly (iPad).
  evenPanes?: boolean;
  // The header sits above the form only, this tall, so the side pane starts
  // at the top of the page (an iPad in landscape).
  formTopInset?: number;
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
  twoPaneCapable,
  twoPaneHidden,
  evenPanes,
  formTopInset,
}: ISwapTwapContainerProps) {
  const intl = useIntl();
  const { gtLg } = useMedia();
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  const desktopScrollViewRef = useRef<ScrollViewInstance>(null);
  const bottomOffset = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 60;
  const tabBarOffset = useScrollContentTabBarOffset();
  // The pay amount's keypad spans this page's column; beside the side pane on
  // an iPad, a button that moves over the keys keeps to the form's
  const {
    hasKeypad,
    pageRef: keypadPageRef,
    formRef: keypadFormRef,
    measurePane,
  } = useSwapAmountKeypadPane(
    !!evenPanes && !!twoPaneCapable && !twoPaneHidden,
  );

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
  } = useSwapTwapQuote({ paused: reviewOpen });

  const mobileFilterTokens = useMemo(() => {
    if (!platformEnv.isNative || !swapCurrentSymbolEnable) {
      return undefined;
    }
    return [fromToken, toToken].filter(
      (token): token is ISwapToken => token !== undefined,
    );
  }, [fromToken, swapCurrentSymbolEnable, toToken]);

  const {
    orders,
    openOrders,
    historyOrders,
    warningsByOrderId,
    refreshOrders,
  } = useSwapTwapOrders({
    enabled: true,
    filterTokens: mobileFilterTokens,
  });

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
      handlePriceProtectionChange(prefill.priceProtectionPercent);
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
    const hasRightColumn = showRightSchedule || showRightOrders;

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
            hideKLine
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
          px="$5"
          flex={1}
          width="100%"
          maxWidth={1140}
          marginHorizontal="auto"
        >
          {/* The form always takes the left column of the two-column grid.
              With nothing on the right the grid is shifted a quarter of its
              width, which centers the form. Going between the two is then one
              transform on the grid: both columns slide as one piece instead
              of jumping, the form keeps its size, and it is never remounted
              (a remount drops the amount input's focus after the first
              digit). */}
          <XStack
            gap="$1"
            flex={1}
            x={hasRightColumn ? 0 : '25%'}
            transition="smooth"
            animateOnly={ANIMATE_ONLY_TRANSFORM}
          >
            <YStack p="$5" flexBasis="50%" gap="$4">
              {desktopFormCard}
              {thirdPartyNotice}
            </YStack>
            <AnimatePresence initial={false}>
              {hasRightColumn ? (
                <YStack
                  key="twapRightColumn"
                  p="$5"
                  flexBasis="50%"
                  transition="smooth"
                  animateOnly={ANIMATE_ONLY_OPACITY}
                  enterStyle={TWAP_RIGHT_COLUMN_HIDDEN_STYLE}
                  exitStyle={TWAP_RIGHT_COLUMN_HIDDEN_STYLE}
                >
                  {showRightSchedule ? (
                    <TwapSchedulePreviewCard
                      fromToken={fromToken}
                      toToken={toToken}
                      fromAmount={fromAmount}
                      toAmount={displayToAmount}
                      instantRate={quote?.instantRate}
                      quote={quote}
                      numberOfParts={numberOfParts}
                      intervalSeconds={intervalSeconds}
                    />
                  ) : (
                    <TwapDesktopOrderPanel
                      openOrders={openOrders}
                      historyOrders={historyOrders}
                      warningsByOrderId={warningsByOrderId}
                      onOrderPress={handleOpenOrderDetail}
                    />
                  )}
                </YStack>
              ) : null}
            </AnimatePresence>
          </XStack>
        </XStack>
      </ScrollView>
    );
  }

  const twoPaneShown = !!twoPaneCapable && !twoPaneHidden;
  const mobileFormControls = renderFormControls(!twoPaneShown);

  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ref={scrollViewRef}
      bottomOffset={bottomOffset}
    >
      {hideSwapTips || formTopInset ? null : (
        <SwapTipsContainer pageType={pageType} />
      )}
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
        maxWidth={twoPaneCapable ? undefined : 520}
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

        {twoPaneCapable ? (
          <XStack flexWrap="wrap" columnGap={SWAP_TWO_PANE_GAP}>
            <YStack
              ref={keypadFormRef}
              onLayout={measurePane}
              flexGrow={SWAP_TWO_PANE_FORM_GROW}
              flexShrink={1}
              flexBasis={SWAP_TWO_PANE_FORM_WIDTH}
              minWidth={0}
              pt={formTopInset ?? 0}
              gap="$4"
            >
              {formTopInset && !hideSwapTips ? (
                <SwapTipsContainer pageType={pageType} />
              ) : null}
              {mobileFormControls}
              {thirdPartyNotice}
            </YStack>
            <YStack
              flexGrow={
                evenPanes ? SWAP_TWO_PANE_FORM_GROW : SWAP_TWO_PANE_PANEL_GROW
              }
              flexShrink={1}
              width={
                twoPaneHidden
                  ? SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH
                  : SWAP_TWO_PANE_MIN_PANEL_WIDTH
              }
              minWidth={0}
            >
              {twoPaneShown && hasPositiveAmount ? (
                <TwapSchedulePreviewCard
                  borderless={!!formTopInset}
                  fromToken={fromToken}
                  toToken={toToken}
                  fromAmount={fromAmount}
                  toAmount={displayToAmount}
                  instantRate={quote?.instantRate}
                  quote={quote}
                  numberOfParts={numberOfParts}
                  intervalSeconds={intervalSeconds}
                />
              ) : null}
              {/* The orders panel matches the form's height and scrolls
                  inside, as the swap form's provider panel does. */}
              {twoPaneShown && !hasPositiveAmount ? (
                <YStack
                  position="absolute"
                  top={0}
                  bottom={0}
                  left={0}
                  right={0}
                >
                  <TwapDesktopOrderPanel
                    openOrders={openOrders}
                    historyOrders={historyOrders}
                    warningsByOrderId={warningsByOrderId}
                    onOrderPress={handleOpenOrderDetail}
                    fillHeight
                    borderless={!!formTopInset}
                  />
                </YStack>
              ) : null}
            </YStack>
          </XStack>
        ) : (
          mobileFormControls
        )}

        {platformEnv.isNative && !hasPositiveAmount && !twoPaneShown ? (
          <YStack pt="$2">
            <SwapProTabListContainer
              onTokenPress={onTokenPress}
              supportNetworksList={supportNetworksList}
              supportNetworksReady={supportNetworksReady}
              customOpenOrdersContent={
                <YStack pt="$3">
                  <TwapOrderList
                    type="open"
                    orders={openOrders}
                    warningsByOrderId={warningsByOrderId}
                    onOrderPress={handleOpenOrderDetail}
                  />
                </YStack>
              }
              customOrderHistoryContent={
                <YStack pt="$3">
                  <TwapOrderList
                    type="history"
                    orders={historyOrders}
                    onOrderPress={handleOpenOrderDetail}
                  />
                </YStack>
              }
            />
          </YStack>
        ) : null}

        {twoPaneCapable ? null : thirdPartyNotice}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  if (!hasKeypad) return page;
  return (
    <YStack flex={1} ref={keypadPageRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
});

export default SwapTwapContainer;
