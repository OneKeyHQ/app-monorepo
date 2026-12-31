import { useCallback, useEffect, useRef, useState } from 'react';

import type { EPageType } from '@onekeyhq/components';
import {
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  XStack,
  YStack,
  isNativeTablet,
  useBackHandler,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import type { IPrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSwapTypeSwitchAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  ISwapAlertState,
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import LimitDesktopOrderPanel from '../../components/LimitDesktopOrderPanel';
import SwapOrderTypeSelect from '../../components/SwapOrderTypeSelect';
import SwapProviderListPanel from '../../components/SwapProviderListPanel';
import SwapRecentTokenPairsGroup from '../../components/SwapRecentTokenPairsGroup';
import { SwapThirdPartyNotice } from '../../components/SwapThirdPartyNotice';
import { useSwapLimitOrdersVisibilityRefresh } from '../../hooks/useSwapLimitOrdersVisibilityRefresh';

import LimitInfoContainer from './LimitInfoContainer';
import SwapActionsState from './SwapActionsState';
import SwapAlertContainer from './SwapAlertContainer';
import { SwapKeypadForm } from './SwapAmountKeypad';
import { useSwapAmountKeypadPane } from './SwapAmountKeypadContext';
import { useSwapHistoryScrollToTop } from './SwapHistoryTradeAgainContext';
import SwapProTabListContainer from './SwapProTabListContainer';
import SwapQuoteInput from './SwapQuoteInput';
import SwapQuoteResult from './SwapQuoteResult';
import { SwapQuoteStockMarketStatusAlert } from './SwapQuoteStockMarketStatusAlert';
import SwapTipsContainer from './SwapTipsContainer';
import {
  SWAP_TWO_PANE_GAP,
  SWAP_TWO_PANE_MIN_ROW_WIDTH,
  SwapTwoPaneForm,
  SwapTwoPaneSide,
} from './SwapTwoPane';

import type { IXmrSwapPaymentStatus } from '../../hooks/useSwapXmrPaymentCheck';
import type { ISwapFormPane } from '../../utils/swapTradePaneLayout';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface ISwapSwapMbContainerProps {
  pageType?: EPageType;
  onSelectToken: (type: ESwapDirectionType) => void;
  fetchLoading: boolean;
  onSelectPercentageStage: (stage: number) => void;
  onBalanceMaxPress: () => void;
  onPreSwap: () => void;
  privacyRegion: IPrivacyRegionCheck;
  xmrPaymentStatus?: IXmrSwapPaymentStatus;
  onToAnotherAddressModal: () => void;
  onOpenProviderList: () => void;
  refreshAction: () => void;
  quoteResult?: IFetchQuoteResult;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  hasXmrQuoteAddresses: boolean;
  alerts: {
    states: ISwapAlertState[];
    quoteId: string;
  };
  onTokenPress: (token: ISwapToken) => void;
  onSelectRecentTokenPairs: ({
    fromToken,
    toToken,
  }: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
  }) => void;
  onOpenOrdersClick: (item: IFetchLimitOrderRes) => void;
  fromTokenAmountValue: string;
  swapRecentTokenPairs: { fromToken: ISwapToken; toToken: ISwapToken }[];
  supportNetworksList: ISwapNetwork[];
  supportNetworksReady: boolean;
  showThirdPartyNotice?: boolean;
  isWrapped?: boolean;
  /** A swap opened for one job has no Limit to switch to. */
  hideOrderTypeSelect?: boolean;
  // Devices whose screen can become wide (a foldable, a tablet): when the row is
  // wide enough, the quote providers sit beside the form instead of behind a
  // modal and the positions list spans the page below both.
  pane?: ISwapFormPane;
  autoFocusFromInput?: boolean;
}

const SwapSwapMbContainer = ({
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
  onTokenPress,
  onSelectRecentTokenPairs,
  onOpenOrdersClick,
  fromTokenAmountValue,
  swapRecentTokenPairs,
  supportNetworksList,
  supportNetworksReady,
  showThirdPartyNotice,
  isWrapped,
  hideOrderTypeSelect,
  pane,
  autoFocusFromInput,
}: ISwapSwapMbContainerProps) => {
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const isLimitMode = swapTypeSwitch === ESwapTabSwitchType.LIMIT;
  // A tablet lists the limit orders below the swap form too.
  const showLimitOrders = !!pane?.isEven;
  const isFocused = useRouteIsFocused();
  // SwapMainLand does this on the Limit tab, on every device.
  useSwapLimitOrdersVisibilityRefresh({
    enabled: isFocused && showLimitOrders && !isLimitMode,
  });
  // Whether the row has room for the panel beside the form. It is read from
  // the laid out row rather than from the window size: while a foldable folds
  // or unfolds the two disagree for a few frames.
  const [panelBeside, setPanelBeside] = useState(false);
  const handleRowLayout = useCallback((event: LayoutChangeEvent) => {
    setPanelBeside(
      event.nativeEvent.layout.width >= SWAP_TWO_PANE_MIN_ROW_WIDTH,
    );
  }, []);
  const showPane = !!pane && !pane.isHidden && panelBeside;
  const tabBarHeight = useScrollContentTabBarOffset();
  const { keypadStore, pageRef, measurePane } = useSwapAmountKeypadPane(pane);
  useBackHandler(
    keypadStore?.lower,
    platformEnv.isNativeAndroid && isLimitMode && isFocused && !!keypadStore,
  );
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  const scrollMetricsRef = useRef({
    offsetY: 0,
    formTopY: 0,
    pendingMeasure: false,
  });
  useSwapHistoryScrollToTop(scrollViewRef);
  const bottomOffset = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 60;
  const onSearchClickCallback = useCallback(() => {
    onSelectToken(ESwapDirectionType.FROM);
    scrollViewRef.current?.scrollTo({
      y: 0,
      animated: false,
    });
  }, [onSelectToken]);
  const onTokenPressCallback = useCallback(
    (token: ISwapToken) => {
      onTokenPress(token);
      scrollViewRef.current?.scrollTo({
        y: 0,
        animated: true,
      });
    },
    [onTokenPress],
  );
  const tips = (
    <SwapTipsContainer pageType={pageType} maxWidth={pane?.maxPageWidth} />
  );
  // Keep the same parent across folds and tab switches so the focused
  // amount and recipient draft stay mounted. Tablet modals
  // and embedded pages have no pane to identify them.
  const phoneForm = keypadStore && (pane ? !pane.isEven : !isNativeTablet());
  const keypadFormEnabled = Boolean(phoneForm && !isLimitMode && !showPane);
  useEffect(() => {
    if (!keypadStore || !keypadFormEnabled) {
      scrollMetricsRef.current.pendingMeasure = false;
      return undefined;
    }
    return keypadStore.registerFormRevealer(() => {
      const metrics = scrollMetricsRef.current;
      if (metrics.offsetY <= metrics.formTopY || !scrollViewRef.current) {
        return;
      }
      metrics.pendingMeasure = true;
      metrics.offsetY = metrics.formTopY;
      scrollViewRef.current.scrollTo({
        y: metrics.formTopY,
        animated: false,
      });
    });
  }, [keypadFormEnabled, keypadStore]);
  const handleFormSectionLayout = useCallback((event: LayoutChangeEvent) => {
    scrollMetricsRef.current.formTopY = event.nativeEvent.layout.y ?? 0;
  }, []);
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent?.contentOffset?.y;
      if (typeof offsetY !== 'number') return;
      const metrics = scrollMetricsRef.current;
      metrics.offsetY = offsetY;
      if (!keypadFormEnabled || !keypadStore) return;
      if (metrics.pendingMeasure || keypadStore.getState().motion?.visible) {
        if (offsetY <= metrics.formTopY + 1) {
          metrics.pendingMeasure = false;
        }
        keypadStore.measureAction();
      }
    },
    [keypadFormEnabled, keypadStore],
  );
  const orderType = hideOrderTypeSelect ? null : (
    <SwapOrderTypeSelect pageType={pageType} />
  );
  const inputsAndActions = (
    <>
      <SwapQuoteInput
        fromAmount={fromTokenAmountValue}
        autoFocusFromInput={autoFocusFromInput}
        onSelectToken={onSelectToken}
        selectLoading={fetchLoading}
        onSelectPercentageStage={onSelectPercentageStage}
        onBalanceMaxPress={onBalanceMaxPress}
      />
      {isLimitMode && !isWrapped ? <LimitInfoContainer /> : null}
      <SwapActionsState
        onPreSwap={onPreSwap}
        privacyRegion={privacyRegion}
        xmrPaymentStatus={xmrPaymentStatus}
        onOpenRecipientAddress={onToAnotherAddressModal}
        onSelectPercentageStage={onSelectPercentageStage}
      />
    </>
  );
  const formContent = (
    <>
      {phoneForm ? (
        <SwapKeypadForm enabled={keypadFormEnabled} orderType={orderType}>
          {inputsAndActions}
        </SwapKeypadForm>
      ) : (
        <>
          {orderType}
          {inputsAndActions}
        </>
      )}
      <SwapQuoteResult
        hasXmrQuoteAddresses={hasXmrQuoteAddresses}
        refreshAction={refreshAction}
        // The panel beside the form already lists the providers. Beside Limit
        // it shows the orders instead.
        onOpenProviderList={
          showPane && !isLimitMode ? undefined : onOpenProviderList
        }
        quoteResult={quoteResult}
      />
      <SwapQuoteStockMarketStatusAlert onMarketReopen={refreshAction} />
      {alerts.states.length > 0 &&
      !quoteLoading &&
      !quoteEventFetching &&
      alerts?.quoteId === (quoteResult?.quoteId ?? '') ? (
        <SwapAlertContainer alerts={alerts.states} />
      ) : null}
      <SwapRecentTokenPairsGroup
        onSelectTokenPairs={onSelectRecentTokenPairs}
        tokenPairs={swapRecentTokenPairs}
        fromTokenAmount={fromTokenAmountValue}
      />
      {showThirdPartyNotice ? <SwapThirdPartyNotice /> : null}
    </>
  );
  const proTabList = (
    <SwapProTabListContainer
      onTokenPress={onTokenPressCallback}
      onOpenOrdersClick={onOpenOrdersClick}
      onSearchClick={onSearchClickCallback}
      supportNetworksList={supportNetworksList}
      supportNetworksReady={supportNetworksReady}
      showLimitOrders={showLimitOrders}
    />
  );
  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onScroll={handleScroll}
      scrollEventThrottle={16}
      onScrollBeginDrag={keypadStore?.handleScrollBeginDrag}
      ref={scrollViewRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: tabBarHeight }}
      bottomOffset={bottomOffset}
    >
      {pane?.topInset ? null : tips}
      <YStack
        onLayout={handleFormSectionLayout}
        pt="$2.5"
        px="$5"
        gap="$5"
        flex={1}
        width="100%"
        maxWidth={pane?.maxPageWidth}
        alignSelf="center"
        $gtMd={{
          flex: 'unset',
        }}
        pb="$5"
      >
        {pane ? (
          // One wrapping row decides the layout, so it is right in the very
          // frame the screen changes. The form and the panel ask for more
          // than a narrow row has, so there the panel wraps onto a line of
          // its own, which has no height, and the form fills the row like on
          // a phone. In a wide row they share a line: the form keeps the
          // width it has on the folded screen, so unfolding never resizes it,
          // and the panel takes the rest.
          <XStack
            flexWrap="wrap"
            columnGap={SWAP_TWO_PANE_GAP}
            onLayout={handleRowLayout}
          >
            <SwapTwoPaneForm pt={pane.topInset} gap="$5">
              {pane.topInset ? tips : null}
              {formContent}
            </SwapTwoPaneForm>
            {/* The slot has no height of its own, so the form alone sets
                the line height and the panel matches it and scrolls inside.
                The panel stays mounted while hidden, so unfolding fades it
                in without a mount delay. */}
            <SwapTwoPaneSide pane={pane} overflow="hidden">
              <YStack
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
                position="absolute"
                top={0}
                bottom={0}
                left={0}
                right={0}
                opacity={showPane ? 1 : 0}
                pointerEvents={showPane ? 'auto' : 'none'}
                transition="quick"
                animateOnly={ANIMATE_ONLY_OPACITY}
              >
                {isLimitMode ? (
                  <LimitDesktopOrderPanel
                    onOpenOrdersClick={onOpenOrdersClick}
                    borderless={!!pane.topInset}
                  />
                ) : (
                  <SwapProviderListPanel
                    compact
                    borderless={!!pane.topInset}
                    refreshAction={refreshAction}
                    hasXmrQuoteAddresses={hasXmrQuoteAddresses}
                  />
                )}
              </YStack>
            </SwapTwoPaneSide>
          </XStack>
        ) : (
          formContent
        )}
        {/* Phones hide the positions list once an amount is entered. Foldable
            phones keep it in both postures, so folding does not drop it. */}
        {platformEnv.isNative && (pane || !fromTokenAmountValue)
          ? proTabList
          : null}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  if (!keypadStore) return page;
  return (
    <YStack flex={1} ref={pageRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
};

export default SwapSwapMbContainer;
