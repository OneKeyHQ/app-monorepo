import { useCallback, useRef, useState } from 'react';

import {
  EPageType,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import type { IPrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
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
import { isProviderListBesideForm } from '../../utils/swapTradePaneLayout';

import LimitInfoContainer from './LimitInfoContainer';
import SwapActionsState from './SwapActionsState';
import SwapAlertContainer from './SwapAlertContainer';
import {
  useSwapAmountKeypadPane,
  useSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import { useSwapHistoryScrollToTop } from './SwapHistoryTradeAgainContext';
import SwapProTabListContainer from './SwapProTabListContainer';
import SwapQuoteInput from './SwapQuoteInput';
import SwapQuoteResult from './SwapQuoteResult';
import { SwapQuoteStockMarketStatusAlert } from './SwapQuoteStockMarketStatusAlert';
import SwapTipsContainer from './SwapTipsContainer';

import type { IXmrSwapPaymentStatus } from '../../hooks/useSwapXmrPaymentCheck';
import type { LayoutChangeEvent } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

// Width of the form beside the provider panel. It equals the form's width on
// a foldable iPhone's folded screen (466pt screen, 84pt tab bar, 20pt page
// padding on each side), so the form keeps its size when the device unfolds
// and nothing inside it shifts.
export const SWAP_TWO_PANE_FORM_WIDTH = 342;
// The $5 gap between the form and the panel, in points.
export const SWAP_TWO_PANE_GAP = 20;
// Narrowest width the panel is shown at. A row without room for it beside the
// form hides it.
export const SWAP_TWO_PANE_MIN_PANEL_WIDTH = 340;
// Share of a row's free space the form and the panel take. Beside the panel
// the form's share rounds to nothing, so it keeps its width; alone on its
// line it takes the whole line, as it does on a phone.
export const SWAP_TWO_PANE_FORM_GROW = 1;
export const SWAP_TWO_PANE_PANEL_GROW = 100_000;
// Width of a hidden pane: wider than any row, so it wraps onto a line of its
// own under the form and leaves the form the whole row.
// A pane that hides and shows on rotation sets its size with `width`, not
// `flexBasis`: Yoga keeps the flex basis it computed for a laid out node and
// Fabric does not clear it when only the flexBasis value changes, so the pane
// would keep its old place after the window rotates. A `width` is read again
// on every layout.
export const SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH = 100_000;

interface ISwapSwapMbContainerProps {
  pageType: EPageType;
  swapTipsPageType?: EPageType;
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
  // Devices whose screen can become wide (a foldable): when the row is wide
  // enough, the quote providers sit beside the form instead of behind a modal
  // and the positions list spans the page below both.
  providerPanelCapable?: boolean;
  // The panel stays mounted but wraps under the form with no height, so the
  // form fills the row (an upright iPad, wide enough for both).
  providerPanelHidden?: boolean;
  // The form and the panel share the row evenly (iPad) instead of the form
  // keeping its folded-screen width.
  evenPanes?: boolean;
  // The header sits above the form only, this tall, so the panel starts at
  // the top of the page (an iPad in landscape).
  formTopInset?: number;
  autoFocusFromInput?: boolean;
}

const SwapSwapMbContainer = ({
  pageType,
  swapTipsPageType,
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
  providerPanelCapable,
  providerPanelHidden,
  evenPanes,
  formTopInset,
  autoFocusFromInput,
}: ISwapSwapMbContainerProps) => {
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const isLimitMode = swapTypeSwitch === ESwapTabSwitchType.LIMIT;
  // Whether the row has room for the panel beside the form. It is read from
  // the laid out row rather than from the window size: while a foldable folds
  // or unfolds the two disagree for a few frames.
  const [panelBeside, setPanelBeside] = useState(false);
  const handleRowLayout = useCallback((event: LayoutChangeEvent) => {
    setPanelBeside(
      event.nativeEvent.layout.width >=
        SWAP_TWO_PANE_FORM_WIDTH +
          SWAP_TWO_PANE_GAP +
          SWAP_TWO_PANE_MIN_PANEL_WIDTH,
    );
  }, []);
  const panelVisible = panelBeside && !providerPanelHidden;
  const showProviderPanel = !!providerPanelCapable && panelVisible;
  const tabBarHeight = useScrollContentTabBarOffset();
  const amountKeypadStore = useSwapAmountKeypadStore();
  // The pay amount's keypad spans this page's column; beside the panel on an
  // iPad, a button that moves over the keys keeps to the form's
  const {
    pageRef: paneRef,
    formRef,
    measurePane,
  } = useSwapAmountKeypadPane(!!evenPanes && panelVisible);
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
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
  const formContent = (
    <>
      {hideOrderTypeSelect ? null : <SwapOrderTypeSelect pageType={pageType} />}
      <SwapQuoteInput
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
      <SwapQuoteResult
        hasXmrQuoteAddresses={hasXmrQuoteAddresses}
        refreshAction={refreshAction}
        // The panel beside the form already lists the providers.
        onOpenProviderList={
          isProviderListBesideForm({
            panelShown: showProviderPanel,
            swapTypeSwitch,
          })
            ? undefined
            : onOpenProviderList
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
    />
  );
  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onScrollBeginDrag={amountKeypadStore?.handleScrollBeginDrag}
      ref={scrollViewRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: tabBarHeight }}
      bottomOffset={bottomOffset}
    >
      {formTopInset ? null : <SwapTipsContainer pageType={swapTipsPageType} />}
      <YStack
        pt="$2.5"
        px="$5"
        gap="$5"
        flex={1}
        $gtMd={{
          flex: 'unset',
          pt: pageType === EPageType.modal ? '$2.5' : '$5',
        }}
        pb="$5"
      >
        {providerPanelCapable ? (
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
            <YStack
              ref={formRef}
              onLayout={measurePane}
              flexGrow={SWAP_TWO_PANE_FORM_GROW}
              flexShrink={1}
              flexBasis={SWAP_TWO_PANE_FORM_WIDTH}
              minWidth={0}
              pt={formTopInset ?? 0}
              gap="$5"
            >
              {formTopInset ? (
                <SwapTipsContainer pageType={swapTipsPageType} />
              ) : null}
              {formContent}
            </YStack>
            {/* The slot has no height of its own, so the form alone sets
                the line height and the panel matches it and scrolls inside.
                The panel stays mounted while hidden, so unfolding fades it
                in without a mount delay. */}
            <YStack
              flexGrow={
                evenPanes ? SWAP_TWO_PANE_FORM_GROW : SWAP_TWO_PANE_PANEL_GROW
              }
              flexShrink={1}
              width={
                providerPanelHidden
                  ? SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH
                  : SWAP_TWO_PANE_MIN_PANEL_WIDTH
              }
              minWidth={0}
              overflow="hidden"
            >
              <YStack
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
                position="absolute"
                top={0}
                bottom={0}
                left={0}
                right={0}
                opacity={panelVisible ? 1 : 0}
                pointerEvents={panelVisible ? 'auto' : 'none'}
                transition="quick"
                animateOnly={ANIMATE_ONLY_OPACITY}
              >
                {isLimitMode ? (
                  <LimitDesktopOrderPanel
                    onOpenOrdersClick={onOpenOrdersClick}
                    borderless={!!formTopInset}
                  />
                ) : (
                  <SwapProviderListPanel
                    compact
                    borderless={!!formTopInset}
                    refreshAction={refreshAction}
                    hasXmrQuoteAddresses={hasXmrQuoteAddresses}
                  />
                )}
              </YStack>
            </YStack>
          </XStack>
        ) : (
          formContent
        )}
        {/* Phones hide the positions list once an amount is entered. Foldable
            phones keep it in both postures, so folding does not drop it. */}
        {platformEnv.isNative && (providerPanelCapable || !fromTokenAmountValue)
          ? proTabList
          : null}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  if (!amountKeypadStore) return page;
  return (
    <YStack flex={1} ref={paneRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
};

export default SwapSwapMbContainer;
