import type { ReactNode } from 'react';
import { useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  EPageType,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  ScrollView,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { IPrivacyRegionCheck } from '@onekeyhq/kit/src/hooks/usePrivacyRegionCheck';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapAlertLevel,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ESwapDirectionType,
  IFetchLimitOrderRes,
  IFetchQuoteResult,
  ISwapAlertState,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import LimitDesktopOrderPanel from '../../components/LimitDesktopOrderPanel';
import SwapOrderTypeSelect from '../../components/SwapOrderTypeSelect';
import SwapProviderListPanel from '../../components/SwapProviderListPanel';
import SwapRecentTokenPairsGroup from '../../components/SwapRecentTokenPairsGroup';
import { SwapThirdPartyNotice } from '../../components/SwapThirdPartyNotice';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
  SWAP_PANEL_ALL_ROWS_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';

import LimitInfoContainer from './LimitInfoContainer';
import LimitOrderOpenItem from './LimitOrderOpenItem';
import SwapActionsState from './SwapActionsState';
import SwapAlertContainer from './SwapAlertContainer';
import SwapHeaderRightActionContainer from './SwapHeaderRightActionContainer';
import { useSwapHistoryScrollToTop } from './SwapHistoryTradeAgainContext';
import SwapPendingHistoryListComponent from './SwapPendingHistoryList';
import SwapQuoteInput from './SwapQuoteInput';
import SwapQuoteResult from './SwapQuoteResult';
import { SwapQuoteStockMarketStatusAlert } from './SwapQuoteStockMarketStatusAlert';
import SwapTipsContainer from './SwapTipsContainer';

import type { IXmrSwapPaymentStatus } from '../../hooks/useSwapXmrPaymentCheck';
import type { ScrollViewInstance } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

// cspell:ignore subgrid
// The desktop columns, a grid: the form card, the notice under it, and the
// room left below them. The panel beside them shares those rows, so it can
// stand beside the form card alone, the two as tall as each other, or run
// past it without moving the notice. Native never shows these columns.
const DESKTOP_COLUMNS_WEB_STYLE = {
  display: 'grid',
  gridTemplateColumns: '50% 50%',
  gridTemplateRows: 'auto auto 1fr',
  rowGap: 0,
} as const;
const DESKTOP_FORM_WEB_STYLE = { gridColumn: '1', gridRow: '1' } as const;
const DESKTOP_NOTICE_WEB_STYLE = { gridColumn: '1', gridRow: '2' } as const;
const DESKTOP_PANEL_WEB_STYLE = {
  gridColumn: '2',
  gridRow: '1 / -1',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gridTemplateRows: 'subgrid',
  // Without subgrid (Chrome before 117) its rows are its own: they keep their
  // content's height rather than stretch down the whole column.
  alignContent: 'start',
} as const;

interface ISwapOldSwapBridgeLimitContainerProps {
  pageType?: EPageType;
  storeName: EJotaiContextStoreNames;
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
  swapTypeSwitch: ESwapTabSwitchType;
  routeSwapType?: ESwapTabSwitchType;
  unsupportedHomeNetworkName?: string;
  alerts: {
    states: ISwapAlertState[];
    quoteId: string;
  };
  isWrapped: boolean;
  /** A swap opened for one job has no Limit to switch to. */
  hideOrderTypeSelect?: boolean;
  onOpenOrdersClick?: (item: IFetchLimitOrderRes) => void;
  onSelectRecentTokenPairs: ({
    fromToken,
    toToken,
  }: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
  }) => void;
  fromTokenAmountValue: string;
  swapRecentTokenPairs: { fromToken: ISwapToken; toToken: ISwapToken }[];
  headerContent?: ReactNode;
  hasExternalHeader?: boolean;
  hideSwapTips?: boolean;
  hideRecentTokenPairs?: boolean;
  autoFocusFromInput?: boolean;
  showThirdPartyNotice?: boolean;
}

const SwapOldSwapBridgeLimitContainer = ({
  pageType,
  storeName,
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
  swapTypeSwitch,
  routeSwapType,
  unsupportedHomeNetworkName,
  alerts,
  isWrapped,
  hideOrderTypeSelect,
  onOpenOrdersClick,
  onSelectRecentTokenPairs,
  fromTokenAmountValue,
  swapRecentTokenPairs,
  headerContent,
  hasExternalHeader,
  hideSwapTips,
  hideRecentTokenPairs,
  autoFocusFromInput,
  showThirdPartyNotice,
}: ISwapOldSwapBridgeLimitContainerProps) => {
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  const desktopScrollViewRef = useRef<ScrollViewInstance>(null);
  const bottomOffset = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 60;
  const { gtLg } = useMedia();
  const intl = useIntl();

  const stockLabel = intl.formatMessage({
    id: ETranslations.perps_token_selector_stocks,
  });

  let swapTitleContent: ReactNode = <SwapOrderTypeSelect pageType={pageType} />;
  if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
    swapTitleContent = (
      <SizableText size="$headingLg">{stockLabel}</SizableText>
    );
  }

  // Desktop: two-column layout for both Market (provider panel) and Limit
  // (Open orders / Order history panel, Figma A2).
  const showDesktopTwoColumn =
    gtLg &&
    pageType !== EPageType.modal &&
    swapTypeSwitch !== ESwapTabSwitchType.STOCK;
  const isLimitMode = swapTypeSwitch === ESwapTabSwitchType.LIMIT;

  const thirdPartyNotice = showThirdPartyNotice ? (
    <SwapThirdPartyNotice />
  ) : null;

  // An empty Home form has no quote. Its network warning must not wait for
  // the previous quote to finish or inherit its alerts.
  let visibleAlerts: ISwapAlertState[] = [];
  if (unsupportedHomeNetworkName) {
    visibleAlerts = [
      {
        alertLevel: ESwapAlertLevel.WARNING,
        message: intl.formatMessage(
          { id: ETranslations.swap_network_not_supported__msg },
          { network: unsupportedHomeNetworkName },
        ),
      },
    ];
  } else if (
    !quoteLoading &&
    !quoteEventFetching &&
    alerts.quoteId === (quoteResult?.quoteId ?? '')
  ) {
    visibleAlerts = alerts.states;
  }
  const alertContent = visibleAlerts.length ? (
    <SwapAlertContainer alerts={visibleAlerts} />
  ) : null;

  const swapForm = (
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
      <SwapQuoteResult
        hasXmrQuoteAddresses={hasXmrQuoteAddresses}
        refreshAction={refreshAction}
        onOpenProviderList={
          showDesktopTwoColumn ? undefined : onOpenProviderList
        }
        quoteResult={quoteResult}
      />
      <SwapQuoteStockMarketStatusAlert onMarketReopen={refreshAction} />
      {alertContent}
      {hideRecentTokenPairs ? null : (
        <SwapRecentTokenPairsGroup
          onSelectTokenPairs={onSelectRecentTokenPairs}
          tokenPairs={swapRecentTokenPairs}
          fromTokenAmount={fromTokenAmountValue}
        />
      )}
      <SwapPendingHistoryListComponent
        pageType={pageType}
        storeName={storeName}
      />
    </>
  );

  useSwapHistoryScrollToTop(
    showDesktopTwoColumn ? desktopScrollViewRef : scrollViewRef,
  );

  if (showDesktopTwoColumn) {
    const mainContentWithCard = (
      <YStack
        flexGrow={1}
        p="$6"
        gap="$5"
        borderRadius="$6"
        borderWidth={1}
        borderColor="$borderSubdued"
        elevationAndroid="$1"
        $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
        style={SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
      >
        <XStack alignItems="center" justifyContent="space-between">
          {swapTitleContent}
          <SwapHeaderRightActionContainer
            storeName={storeName}
            pageType={pageType}
            iconSize="$5"
            iconColor="$iconStrong"
            routeSwapType={routeSwapType}
          />
        </XStack>
        {isLimitMode ? null : <LimitOrderOpenItem storeName={storeName} />}
        {swapForm}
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
          pb="$5"
          flex={1}
          width="100%"
          maxWidth={1140}
          marginHorizontal="auto"
          $platform-web={DESKTOP_COLUMNS_WEB_STYLE}
        >
          <YStack pt="$5" px="$5" $platform-web={DESKTOP_FORM_WEB_STYLE}>
            {mainContentWithCard}
          </YStack>
          {thirdPartyNotice ? (
            <YStack pt="$4" px="$5" $platform-web={DESKTOP_NOTICE_WEB_STYLE}>
              {thirdPartyNotice}
            </YStack>
          ) : null}
          <YStack pt="$5" px="$5" $platform-web={DESKTOP_PANEL_WEB_STYLE}>
            {isLimitMode && onOpenOrdersClick ? (
              <YStack $platform-web={SWAP_PANEL_ALL_ROWS_WEB_STYLE}>
                <LimitDesktopOrderPanel onOpenOrdersClick={onOpenOrdersClick} />
              </YStack>
            ) : (
              <SwapProviderListPanel
                refreshAction={refreshAction}
                hasXmrQuoteAddresses={hasXmrQuoteAddresses}
              />
            )}
          </YStack>
        </XStack>
      </ScrollView>
    );
  }

  const mainContent = (
    <YStack
      pt="$2.5"
      px="$5"
      gap="$5"
      flex={1}
      $gtMd={{
        flex: 'unset',
      }}
      {...(pageType !== EPageType.modal && {
        $gtLg: {
          maxWidth: 480,
          alignSelf: 'center',
          width: '100%',
        },
      })}
      pb="$5"
    >
      {swapTypeSwitch !== ESwapTabSwitchType.STOCK && !hideOrderTypeSelect ? (
        <SwapOrderTypeSelect pageType={pageType} />
      ) : null}
      <LimitOrderOpenItem storeName={storeName} />
      {swapForm}
      {thirdPartyNotice}
    </YStack>
  );

  return (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ref={scrollViewRef}
      bottomOffset={bottomOffset}
    >
      {hideSwapTips ? null : <SwapTipsContainer pageType={pageType} />}
      {headerContent && !hasExternalHeader ? (
        <YStack pt="$8" pb="$4">
          {headerContent}
        </YStack>
      ) : null}
      {mainContent}
    </Keyboard.AwareScrollView>
  );
};

export default SwapOldSwapBridgeLimitContainer;
