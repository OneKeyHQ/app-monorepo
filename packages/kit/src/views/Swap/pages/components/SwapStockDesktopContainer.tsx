import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { EPageType } from '@onekeyhq/components';
import {
  BUTTON_DISABLED_COLORS,
  Button,
  GlassButtonCapsule,
  Icon,
  KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET,
  Keyboard,
  NumberSizeableText,
  Page,
  Popover,
  ScrollView,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
  resetToRoute,
  useIsOverlayPage,
  useMedia,
  usePopoverContext,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { AmountInput } from '@onekeyhq/kit/src/components/AmountInput';
import { AmountRejectShake } from '@onekeyhq/kit/src/components/AmountKeypad';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useSwapActions,
  useSwapFromTokenAmountAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventErrorAtom,
  useSwapToTokenAmountAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import { TokenList } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TokenInputSection/TokenList';
import { TradeTypeSelector } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/components/TradeTypeSelector';
import { ESwapDirection } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import { useStockDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import { SwapStockGetMore } from '@onekeyhq/kit/src/views/Swap/components/SwapStockGetMore';
import {
  SwapStockIncomingFunds,
  useSwapStockIncomingFunds,
} from '@onekeyhq/kit/src/views/Swap/components/SwapStockIncomingFunds';
import {
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketBasicConfigNetwork } from '@onekeyhq/shared/types/marketV2';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
  type ISwapAlertState,
  type ISwapNetwork,
  type ISwapStockSpeedConfig,
  type ISwapStockTradeConfig,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapAmountKeyboardBar,
  useSwapAmountKeyboardBarID,
} from '../../components/SwapAmountKeyboardBar';
import { SwapRateDifferenceText } from '../../components/SwapRateDifferenceText';
import SwapRecentTokenPairsGroup from '../../components/SwapRecentTokenPairsGroup';
import { SwapThirdPartyNotice } from '../../components/SwapThirdPartyNotice';
import { getTokenIdentityKey } from '../../hooks/swapStockChannelUtils';
import { getStockTokenFiatValue } from '../../hooks/swapStockFiatValueUtils';
import { useRefreshQuoteWhenStockMarketReopens } from '../../hooks/useRefreshQuoteWhenStockMarketReopens';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { getSwapAccountNetworkWarningAccountId } from '../../hooks/useSwapAccount.utils';
import { useShouldShowSwapLocalData } from '../../hooks/useSwapLocalDataVisibility';
import { useSwapPercentageBarFlag } from '../../hooks/useSwapPercentageBarFlag';
import {
  ESwapStockChannelAsyncStatus,
  ESwapStockChannelStage,
  ESwapStockTradeSide,
  type IUseSwapStockChannelReturn,
} from '../../hooks/useSwapStockChannel';
import { useSwapStockAmountInputState } from '../../hooks/useSwapStockTradeInputs';
import { SwapTestIDs } from '../../testIDs';
import { getSwapBalanceActionProps } from '../../utils/swapBalanceActionUtils';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';
import {
  type ISwapRecentTokenPair,
  buildSwapRecentTokenPairsFromHistory,
  getSwapMarketPendingHistoryKey,
} from '../../utils/swapMarketHistory';
import { resolveSwapStockReviewToken } from '../../utils/swapStockReviewUtils';
import { isQuoteRequestForStockTrade } from '../../utils/swapStockTradeControl';

import SwapActionsState from './SwapActionsState';
import { SwapAmountKeypad } from './SwapAmountKeypad';
import {
  useSwapAmountKeypadPane,
  useSwapAmountKeypadStore,
} from './SwapAmountKeypadContext';
import {
  SwapSettingsHeaderButton,
  SwapStockHeaderRightActionContainer,
} from './SwapHeaderRightActionContainer';
import { useSwapHistoryScrollToTop } from './SwapHistoryTradeAgainContext';
import SwapInputActions from './SwapInputActions';
import { PercentageStageOnKeyboard } from './SwapInputContainer';
import SwapPendingHistoryListComponent from './SwapPendingHistoryList';
import SwapQuoteResult from './SwapQuoteResult';
import {
  STOCK_DESKTOP_HEADER_SLOT_PROPS,
  getStockDisabledActionButtonProps,
  getStockReceiveDisplayScope,
  isStockReceivePairSynced,
  shouldDeferStockInitialContent,
  shouldResetStockTradeQuoteState,
  shouldShowStockQuoteActionLoading,
} from './SwapStockDesktopContainer.utils';
import {
  SwapStockMarketPanel,
  SwapStockMobileHeader,
  SwapStockVariantSelector,
} from './SwapStockMarketPanel';
import {
  SwapStockMarketProvider,
  useSwapStockSelection,
} from './SwapStockMarketProvider';
import {
  SwapStockMobilePositions,
  SwapStockPositions,
  SwapStockPositionsProvider,
} from './SwapStockPositions';
import { SwapStockTradeAlert } from './SwapStockTradeAlert';
import { isCurrentStockMarketClosedQuoteEventError } from './SwapStockTradeAlertUtils';
import {
  SwapStockTradeProvider,
  useSwapStockTradeContext,
} from './SwapStockTradeProvider';
import {
  SWAP_TWO_PANE_FORM_WIDTH,
  SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH,
} from './SwapSwapMbContainer';
import SwapTipsContainer from './SwapTipsContainer';
import { useStockEstimatedReceiveModel } from './useStockEstimatedReceiveModel';

import type { ISwapReviewTokens } from '../../utils/buildSwapReviewState';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';

interface ISwapStockDesktopContainerProps {
  pageType?: EPageType;
  headerContent?: ReactNode;
  hasExternalHeader?: boolean;
  hideSwapTips?: boolean;
  showThirdPartyNotice?: boolean;
  storeName: EJotaiContextStoreNames;
  onSelectToken: (type: ESwapDirectionType) => void;
  onTokenPress?: (token: ISwapToken) => void;
  supportNetworksList: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  fetchLoading: boolean;
  onSelectPercentageStage: (stage: number) => void;
  onBalanceMaxPress: () => void;
  onPreSwap: (
    stockReviewToken?: ISwapToken,
    reviewTokens?: ISwapReviewTokens,
  ) => void;
  onToAnotherAddressModal: () => void;
  onOpenProviderList: () => void;
  refreshAction: () => void;
  quoteResult?: IFetchQuoteResult;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  alerts: {
    states: ISwapAlertState[];
    quoteId: string;
  };
  /** Keep the shared stock ticket while omitting Swap's page-level shell. */
  embedded?: boolean;
  stockSpeedConfig?: ISwapStockSpeedConfig;
  stockTradeConfig?: ISwapStockTradeConfig;
  stockTradeHeader?: ReactNode;
  stockTradeIdentityLoading?: boolean;
  stockTradeToken?: ISwapToken;
  // Devices whose screen can become wide (a foldable): when the row is wide
  // enough, the price chart sits beside the trade ticket, as on desktop, and
  // the positions span the page below both.
  chartPanelCapable?: boolean;
  // The chart column stays mounted but wraps under the ticket with no
  // height, so the ticket fills the row (an upright iPad, wide enough for
  // both).
  chartPanelHidden?: boolean;
  // The ticket takes the first column, as the swap form does on an iPad, so
  // switching trade tabs never moves the form.
  ticketFirst?: boolean;
  // The ticket and the chart share the row evenly (iPad) instead of the
  // ticket keeping its folded-screen width.
  evenPanes?: boolean;
  // The header sits above the ticket only, this tall, so the chart starts at
  // the top of the page (an iPad in landscape).
  formTopInset?: number;
}

type ISwapStockMobileContainerProps = ISwapStockDesktopContainerProps & {
  marketStockTrade?: boolean;
};

const STOCK_ESTIMATED_RECEIVE_PRIMARY_ROW_HEIGHT = 24;
const STOCK_ESTIMATED_RECEIVE_SECONDARY_ROW_HEIGHT = 20;
const STOCK_ESTIMATED_RECEIVE_CONTENT_HEIGHT =
  STOCK_ESTIMATED_RECEIVE_PRIMARY_ROW_HEIGHT +
  STOCK_ESTIMATED_RECEIVE_SECONDARY_ROW_HEIGHT;
const STOCK_TRADE_SIDE_SWITCH_WIDTH = 176;
const STOCK_DESKTOP_CONTENT_MAX_WIDTH = 1364;
const STOCK_RECENT_TOKEN_PAIR_SWAP_TYPES = [ESwapTabSwitchType.STOCK] as const;
// The $5 gap between the chart and the ticket, in points.
const STOCK_TWO_PANE_GAP = 20;
// Narrowest width the chart is shown at. A row without room for it beside the
// ticket leaves the chart out.
const STOCK_TWO_PANE_MIN_CHART_WIDTH = 340;
// Share of a row's free space the chart column and the ticket take. Beside
// the chart the ticket's share rounds to nothing, so it keeps its width;
// alone on its line it takes the whole line, as it does on a phone.
const STOCK_TWO_PANE_CHART_GROW = 100_000;
const STOCK_TWO_PANE_TICKET_GROW = 1;
// Height the chart pane is laid out at while it has no room and is clipped
// away, so the chart inside never has to draw into an empty box. About the
// height the pane has beside an idle ticket, so the chart is redrawn as little
// as possible when it comes into view. In view the pane takes the height it
// is given: a shorter ticket must not push the chart's toolbar out of sight.
const STOCK_TWO_PANE_HIDDEN_CHART_HEIGHT = 380;
// Narrowest row the chart and the ticket fit side by side in.
export const SWAP_STOCK_TWO_PANE_MIN_ROW_WIDTH =
  SWAP_TWO_PANE_FORM_WIDTH +
  STOCK_TWO_PANE_GAP +
  STOCK_TWO_PANE_MIN_CHART_WIDTH;

function StockTradeSideSwitch({
  value,
  onChange,
}: {
  value: ESwapStockTradeSide;
  onChange: (value: ESwapStockTradeSide) => void;
}) {
  const tradeType =
    value === ESwapStockTradeSide.Sell
      ? ESwapDirection.SELL
      : ESwapDirection.BUY;
  const handleChange = useCallback(
    (nextValue: ESwapDirection | undefined) => {
      if (nextValue === ESwapDirection.BUY) {
        onChange(ESwapStockTradeSide.Buy);
      } else if (nextValue === ESwapDirection.SELL) {
        onChange(ESwapStockTradeSide.Sell);
      }
    },
    [onChange],
  );
  return (
    <XStack w={STOCK_TRADE_SIDE_SWITCH_WIDTH}>
      <TradeTypeSelector
        value={tradeType}
        onChange={handleChange}
        size="small"
        preventTextWrap
        buyTestID={SwapTestIDs.stockBuyTab}
        sellTestID={SwapTestIDs.stockSellTab}
      />
    </XStack>
  );
}

function StockEstimatedReceive({
  model,
  stockChannel,
  stockTradeConfig,
}: {
  model: ReturnType<typeof useStockEstimatedReceiveModel>;
  stockChannel: IUseSwapStockChannelReturn;
  stockTradeConfig?: ISwapStockTradeConfig;
}) {
  const intl = useIntl();
  const {
    canSelectReceiveToken,
    currencySymbol,
    estimatedShares,
    isReceiveTokenPopoverOpen,
    isSellSide,
    onReceiveTokenPress,
    rateDifference,
    receiveAmount,
    receiveFiatValue,
    receiveTokenSymbol,
    setIsReceiveTokenPopoverOpen,
    shouldShowEstimatedShares,
    showReceiveSkeleton,
    stockUnderlyingSymbol,
  } = model;
  const hasReceiveAmount = Boolean(receiveAmount && receiveTokenSymbol);
  const shouldShowReceiveToken = Boolean(
    hasReceiveAmount || (isSellSide && receiveTokenSymbol),
  );
  const labelText = intl.formatMessage({
    id:
      isSellSide && !hasReceiveAmount
        ? ETranslations.promode_limit_sell_for
        : ETranslations.private_send_estimated_received,
  });
  let estimatedSharesContent: ReactNode = (
    <SizableText size="$bodyMdMedium">--</SizableText>
  );
  if (showReceiveSkeleton) {
    estimatedSharesContent = <Skeleton h="$5" w="$20" />;
  } else if (estimatedShares) {
    estimatedSharesContent = (
      <XStack alignItems="center" justifyContent="flex-end" gap="$1">
        <NumberSizeableText
          size="$bodyMdMedium"
          formatter="balance"
          numberOfLines={1}
        >
          {estimatedShares}
        </NumberSizeableText>
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {stockUnderlyingSymbol}
        </SizableText>
      </XStack>
    );
  }
  const receiveTokenDisplay = shouldShowReceiveToken ? (
    <XStack
      h={STOCK_ESTIMATED_RECEIVE_PRIMARY_ROW_HEIGHT}
      alignItems="center"
      justifyContent="flex-end"
      gap="$1"
      maxWidth="100%"
      minWidth={0}
      px="$1"
      py="$0.5"
      borderRadius="$2"
      {...(canSelectReceiveToken
        ? {
            onPress: () => setIsReceiveTokenPopoverOpen(true),
            hoverStyle: { bg: '$bgHover' },
            pressStyle: { bg: '$bgActive' },
            userSelect: 'none',
          }
        : undefined)}
    >
      <XStack
        alignItems="center"
        justifyContent="flex-end"
        gap="$1"
        maxWidth="100%"
        minWidth={0}
      >
        {hasReceiveAmount ? (
          <NumberSizeableText
            size="$bodyMdMedium"
            formatter="balance"
            numberOfLines={1}
            textAlign="right"
            flexShrink={0}
          >
            {receiveAmount}
          </NumberSizeableText>
        ) : null}
        <SizableText
          size="$bodyMdMedium"
          color="$text"
          numberOfLines={1}
          flexShrink={0}
        >
          {receiveTokenSymbol}
        </SizableText>
      </XStack>
      {canSelectReceiveToken ? (
        <Icon
          name="ChevronDownSmallOutline"
          size="$4"
          color="$iconSubdued"
          flexShrink={0}
        />
      ) : null}
    </XStack>
  ) : null;
  let receiveTokenContent: ReactNode = (
    <XStack
      h={STOCK_ESTIMATED_RECEIVE_PRIMARY_ROW_HEIGHT}
      alignItems="center"
      justifyContent="flex-end"
    >
      <SizableText
        size="$bodyMdMedium"
        color="$text"
        numberOfLines={1}
        textAlign="right"
      >
        --
      </SizableText>
    </XStack>
  );
  if (shouldShowReceiveToken) {
    receiveTokenContent = canSelectReceiveToken ? (
      <Popover
        floatingPanelProps={{
          width: 288,
        }}
        title={intl.formatMessage({
          id: ETranslations.dexmarket_select_token,
        })}
        open={isReceiveTokenPopoverOpen}
        onOpenChange={setIsReceiveTokenPopoverOpen}
        renderTrigger={receiveTokenDisplay}
        renderContent={
          <StockPayTokenPopoverContent
            tokens={stockChannel.payTokens}
            currentSelectToken={stockChannel.payToken}
            disableNativeToken={false}
            disableCurrentToken={false}
            onTokenPress={onReceiveTokenPress}
          />
        }
      />
    ) : (
      receiveTokenDisplay
    );
  }

  return (
    <YStack gap="$4">
      <XStack
        testID={SwapTestIDs.stockEstimatedReceive}
        h={stockTradeConfig ? 40 : 48}
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
      >
        <XStack alignItems="center" flexShrink={0} h="$5">
          <SizableText size="$bodyMd" color="$text">
            {labelText}
          </SizableText>
        </XStack>
        <YStack
          h={STOCK_ESTIMATED_RECEIVE_CONTENT_HEIGHT}
          flex={1}
          maxWidth={360}
          alignItems="flex-end"
          minWidth={0}
        >
          {showReceiveSkeleton ? (
            <>
              <XStack
                h={STOCK_ESTIMATED_RECEIVE_PRIMARY_ROW_HEIGHT}
                alignItems="center"
                justifyContent="flex-end"
              >
                <Skeleton h="$5" w="$20" />
              </XStack>
              <XStack
                h={STOCK_ESTIMATED_RECEIVE_SECONDARY_ROW_HEIGHT}
                alignItems="center"
                justifyContent="flex-end"
              >
                <Skeleton h="$5" w="$16" />
              </XStack>
            </>
          ) : (
            <>
              {receiveTokenContent}
              <XStack
                h={STOCK_ESTIMATED_RECEIVE_SECONDARY_ROW_HEIGHT}
                alignItems="center"
                justifyContent="flex-end"
                gap="$1"
                pr="$1"
              >
                <NumberSizeableText
                  size="$bodyMd"
                  color="$textSubdued"
                  formatter="value"
                  formatterOptions={{
                    currency: currencySymbol,
                  }}
                  numberOfLines={1}
                >
                  {receiveFiatValue || '0'}
                </NumberSizeableText>
                <SwapRateDifferenceText
                  loading={showReceiveSkeleton}
                  rateDifference={rateDifference}
                  size="$bodyMd"
                />
              </XStack>
            </>
          )}
        </YStack>
      </XStack>
      {shouldShowEstimatedShares ? (
        <XStack
          testID="stock-trade-estimated-shares"
          minHeight={40}
          alignItems="center"
          justifyContent="space-between"
          gap="$2"
        >
          <SizableText size="$bodyMd">
            {intl.formatMessage({ id: ETranslations.market_est_shares })}
          </SizableText>
          {estimatedSharesContent}
        </XStack>
      ) : null}
    </YStack>
  );
}

function StockActionGate({
  alerts,
  balanceActionsReady,
  stockChannel,
  stockTradeIdentityLoading,
  onPreSwap,
  onToAnotherAddressModal,
  onSelectPercentageStage,
}: {
  alerts: ISwapStockDesktopContainerProps['alerts'];
  balanceActionsReady: boolean;
  stockChannel: IUseSwapStockChannelReturn;
  stockTradeIdentityLoading?: boolean;
  onPreSwap: () => void;
  onToAnotherAddressModal: () => void;
  onSelectPercentageStage: (stage: number) => void;
}) {
  const stockSelection = useSwapStockSelection();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isModalPage = useIsOverlayPage();
  const { md } = useMedia();
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const accountInfo = swapFromAddressInfo.accountInfo;
  const isDesktopModalPage = isModalPage && !md;
  // Connection identity survives network-account resolution, while an empty
  // external wallet container can remain after its last account disconnects.
  const connectionAccountInfo =
    swapFromAddressInfo.activeAccount ?? accountInfo;
  const isWebDappModeWithNoAccount = Boolean(
    platformEnv.isWebDappMode &&
    connectionAccountInfo &&
    !connectionAccountInfo.account &&
    !connectionAccountInfo.dbAccount &&
    !connectionAccountInfo.indexedAccount,
  );
  const shouldShowConnectWalletAction =
    alerts.states.some((item) => item.noConnectWallet) ||
    isWebDappModeWithNoAccount ||
    Boolean(accountInfo?.ready && !accountInfo.wallet);
  const handleConnectWalletPress = useCallback(() => {
    if (platformEnv.isWebDappMode) {
      navigation.pushModal(EModalRoutes.OnboardingModal, {
        screen: EOnboardingPages.ConnectWalletOptions,
      });
      return;
    }
    resetToRoute(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.GetStarted,
      },
    });
  }, [navigation]);
  const keyboardPercentageStage = useMemo(
    () =>
      !platformEnv.isNativeIOS && balanceActionsReady ? (
        <PercentageStageOnKeyboard
          onSelectPercentageStage={onSelectPercentageStage}
        />
      ) : null,
    [balanceActionsReady, onSelectPercentageStage],
  );
  const renderActionButton = useCallback(
    (button: ReactNode) => {
      if (!isDesktopModalPage) {
        return (
          <>
            {button}
            {keyboardPercentageStage}
          </>
        );
      }

      return (
        <Page.Footer>
          <Stack p="$5" bg="$bgApp">
            <XStack width="100%" justifyContent="flex-end">
              {button}
            </XStack>
          </Stack>
          {keyboardPercentageStage}
        </Page.Footer>
      );
    },
    [isDesktopModalPage, keyboardPercentageStage],
  );
  const isStockChannelInitializing =
    stockChannel.stockTokenStatus ===
      ESwapStockChannelAsyncStatus.Initializing ||
    stockChannel.payTokenStatus === ESwapStockChannelAsyncStatus.Initializing ||
    stockChannel.channelStage === ESwapStockChannelStage.CheckingMarketStatus;
  const hasPositiveInputAmount = new BigNumber(fromTokenAmount.value).gt(0);
  const forceQuoteActionLoading = Boolean(
    hasPositiveInputAmount &&
    (stockTradeIdentityLoading ||
      shouldShowStockQuoteActionLoading({
        inputAmount: fromTokenAmount.value,
        quoteEventCompleted,
        quoteRequestMatchesStockTrade: isQuoteRequestForStockTrade({
          currentAccountId: swapFromAddressInfo.accountInfo?.account?.id,
          currentAddress: swapFromAddressInfo.address,
          currentReceivingAddress: swapToAddressInfo.address,
          quoteRequest: quoteActionLock,
          receiveToken: stockChannel.toToken,
          sendAmount: fromTokenAmount.value,
          sendToken: stockChannel.fromToken,
        }),
      })),
  );
  // Keep the action subtree mounted after the first ready state. A Stock
  // variant switch temporarily reinitializes its network-scoped pay token;
  // unmounting here would replay the recipient reveal animation.
  const hasRenderedStockActionsStateRef = useRef(false);
  if (stockChannel.readyForQuote) {
    hasRenderedStockActionsStateRef.current = true;
  }
  const shouldPreserveStockActionsState = Boolean(
    hasRenderedStockActionsStateRef.current &&
    (stockSelection?.availability === 'pending' ||
      stockTradeIdentityLoading ||
      isStockChannelInitializing),
  );
  const disabledLabel = useMemo(() => {
    switch (stockChannel.channelStage) {
      case ESwapStockChannelStage.MissingStock:
        return intl.formatMessage({
          id: ETranslations.swap_page_button_select_token,
        });
      case ESwapStockChannelStage.MissingPayToken:
      case ESwapStockChannelStage.MarketUnavailable:
        return intl.formatMessage({
          id: ETranslations.swap_page_alert_no_provider_supports_trade,
        });
      default:
        return intl.formatMessage({
          id: ETranslations.swap_page_button_enter_amount,
        });
    }
  }, [intl, stockChannel.channelStage]);

  if (shouldShowConnectWalletAction) {
    return renderActionButton(
      <Button
        testID={SwapTestIDs.swapButton}
        onPress={handleConnectWalletPress}
        disabled={shouldRedirectOnboardingToTravelMode()}
        size={isDesktopModalPage ? 'medium' : 'large'}
        variant="primary"
        borderRadius="$full"
      >
        {intl.formatMessage({
          id: ETranslations.global_connect_wallet,
        })}
      </Button>,
    );
  }

  if (
    stockSelection?.availability === 'unavailable' ||
    stockSelection?.availability === 'error'
  ) {
    return renderActionButton(
      <Button
        testID={SwapTestIDs.swapButton}
        size={isDesktopModalPage ? 'medium' : 'large'}
        variant="primary"
        disabled
        borderRadius="$full"
      >
        {intl.formatMessage({
          id:
            stockSelection.availability === 'error'
              ? ETranslations.global_unknown_error_retry_message
              : ETranslations.swap_page_alert_no_provider_supports_trade,
        })}
      </Button>,
    );
  }

  if (
    !shouldPreserveStockActionsState &&
    (stockSelection?.availability === 'pending' ||
      stockTradeIdentityLoading ||
      isStockChannelInitializing)
  ) {
    return renderActionButton(
      <Button
        testID={SwapTestIDs.swapButton}
        size={isDesktopModalPage ? 'medium' : 'large'}
        variant="primary"
        disabled
        borderRadius="$full"
        childrenAsText={!hasPositiveInputAmount}
        // The spinner is custom content, which Button would fade; like the
        // Swap quote dots, it sits on Button's disabled fill instead.
        {...(hasPositiveInputAmount && {
          opacity: 1,
          bg: BUTTON_DISABLED_COLORS.bg,
        })}
      >
        {hasPositiveInputAmount ? (
          <Spinner
            h="$6"
            alignItems="center"
            justifyContent="center"
            size="small"
            color="$icon"
          />
        ) : (
          intl.formatMessage({
            id: ETranslations.swap_page_button_enter_amount,
          })
        )}
      </Button>,
    );
  }

  if (stockChannel.readyForQuote || shouldPreserveStockActionsState) {
    const account = swapFromAddressInfo.activeAccount;
    const accountId = account?.indexedAccount?.id ?? account?.account?.id;
    const { currentStockToken, payToken, tradeSide } = stockChannel;
    return (
      <SwapActionsState
        stockRecipientSnapshotScope={
          accountId && currentStockToken && payToken
            ? JSON.stringify([
                accountId,
                account?.deriveType,
                tradeSide,
                currentStockToken.networkId,
                currentStockToken.contractAddress,
                payToken.networkId,
                payToken.contractAddress,
              ])
            : undefined
        }
        disabled={
          stockSelection?.availability === 'pending' ||
          stockTradeIdentityLoading ||
          !stockChannel.readyForQuote
        }
        forceQuoteActionLoading={
          forceQuoteActionLoading ||
          (hasPositiveInputAmount && shouldPreserveStockActionsState)
        }
        onPreSwap={onPreSwap}
        onOpenRecipientAddress={onToAnotherAddressModal}
        onSelectPercentageStage={
          balanceActionsReady ? onSelectPercentageStage : undefined
        }
      />
    );
  }

  const disabledButtonProps = getStockDisabledActionButtonProps(
    stockChannel.tradeSide,
    stockChannel.channelStage,
  );

  return renderActionButton(
    <Button
      testID={SwapTestIDs.swapButton}
      size={isDesktopModalPage ? 'medium' : 'large'}
      variant="primary"
      disabled
      borderRadius="$full"
      {...disabledButtonProps}
    >
      {disabledLabel}
    </Button>,
  );
}

function StockPayTokenPopoverContent({
  tokens,
  currentSelectToken,
  disableNativeToken,
  disableCurrentToken = true,
  onTokenPress,
  stockFundingToken,
}: {
  tokens: IToken[];
  currentSelectToken?: ISwapToken;
  disableNativeToken?: boolean;
  disableCurrentToken?: boolean;
  onTokenPress: (token: IToken) => void;
  stockFundingToken?: ISwapToken;
}) {
  const { closePopover } = usePopoverContext();
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
        sceneUrl: '',
      }}
      enabledNum={[0]}
    >
      <TokenList
        footer={
          stockFundingToken ? (
            <SwapStockGetMore token={stockFundingToken} />
          ) : undefined
        }
        currentSelectToken={
          disableCurrentToken ? currentSelectToken : undefined
        }
        tokens={tokens}
        onTokenPress={(token) => {
          onTokenPress(token);
          void closePopover?.();
        }}
        onTradePress={() => {
          void closePopover?.();
        }}
        disabledOnSwitchToTrade
        disableNativeToken={disableNativeToken}
        disableInternalTokenDetailFetch
        sortTokensByValue={false}
      />
    </AccountSelectorProviderMirror>
  );
}

function StockTradeHeaderSkeleton() {
  const { gtLg } = useMedia();
  const showPrice = platformEnv.isNative || !gtLg;
  return (
    <XStack
      testID={SwapTestIDs.stockTradeHeaderSkeleton}
      height={44}
      px="$1"
      alignItems="center"
      justifyContent="space-between"
      gap="$2"
    >
      <XStack alignItems="center" gap="$2">
        <Skeleton w="$8" h="$8" radius="round" />
        <YStack gap="$1">
          <Skeleton h="$5" w="$20" />
          <Skeleton h="$4" w="$16" />
        </YStack>
      </XStack>
      {showPrice ? <Skeleton h="$5" w="$16" /> : null}
    </XStack>
  );
}

// Room for the incoming funds pill under the balance row. A fixed row keeps
// the card height steady while the pill swaps its spinner for an icon.
const STOCK_AMOUNT_INPUT_FOOTER_HEIGHT = 32;

// Exported for its wiring test.
export function StockAmountInput({
  fetchLoading,
  amountInputState,
  deferInitialContent,
  forceLoading,
  storeName,
  footer,
}: Pick<ISwapStockDesktopContainerProps, 'fetchLoading' | 'storeName'> & {
  amountInputState: ReturnType<typeof useSwapStockAmountInputState>;
  deferInitialContent: boolean;
  forceLoading?: boolean;
  footer?: ReactNode;
}) {
  const height =
    (useSwapStockSelection() ? 114 : 124) +
    (footer ? STOCK_AMOUNT_INPUT_FOOTER_HEIGHT : 0);
  const intl = useIntl();
  const {
    amountFiatValue,
    balanceActionsReady,
    balanceLoading,
    balanceRefreshing,
    balanceRetryAvailable,
    currencySymbol,
    disableNativePayToken,
    displayBalance,
    hasBalanceError,
    inputToken,
    inputTokenNetworkLogoURI,
    inputValue,
    isBalanceLoadedZero,
    isBuySide,
    onAmountChange,
    onBalanceMaxPress,
    onBalanceRefreshPress,
    onSelectPercentageStage,
    payToken,
    payTokenOptionsLoading,
    payTokens,
    selectablePayTokens,
    selectPayToken,
    shouldRenderSkeleton,
  } = amountInputState;
  const stockFundingToken =
    isBuySide &&
    storeName !== EJotaiContextStoreNames.swapStockFunding &&
    (platformEnv.isWeb || platformEnv.isDesktop || platformEnv.isNative)
      ? payToken
      : undefined;
  const canOpenBuyPayTokenSelector =
    isBuySide && (selectablePayTokens.length > 1 || Boolean(stockFundingToken));
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const [percentageInputStageShow, setPercentageInputStageShow] =
    useState(false);
  const { raisePercentageBar, lowerPercentageBar } = useSwapPercentageBarFlag();
  // On the Trade tab of phones and tablets (its page provides the keypad's
  // store) the amount is typed on Swap's in-app keypad, up while the amount
  // holds the focus; a Stocks panel elsewhere keeps the system keyboard
  const amountKeypadStore = useSwapAmountKeypadStore();
  const keypadApplies = Boolean(amountKeypadStore);
  const isRouteFocused = useRouteIsFocused();
  const [amountFocused, setAmountFocused] = useState(false);
  // Bumped when the keypad refuses a key, which shakes the card
  const [keypadRejectTick, setKeypadRejectTick] = useState(0);
  const handleKeypadReject = useCallback(
    () => setKeypadRejectTick((tick) => tick + 1),
    [],
  );
  const handleAmountInputFocus = useCallback(() => {
    if (keypadApplies) {
      setAmountFocused(true);
      return;
    }
    setPercentageInputStageShow(true);
    raisePercentageBar();
  }, [keypadApplies, raisePercentageBar]);
  const handleAmountInputBlur = useCallback(() => {
    setAmountFocused(false);
    lowerPercentageBar();
    setTimeout(() => {
      setPercentageInputStageShow(false);
    }, 200);
  }, [lowerPercentageBar]);
  const showPercentageInput = useMemo(
    () => Boolean(inputToken && (percentageInputStageShow || inputValue)),
    [inputToken, inputValue, percentageInputStageShow],
  );
  const showPercentageInputDebounce = useDebounce(showPercentageInput, 100, {
    leading: true,
  });
  const showActionBuy = useMemo(
    () =>
      isBuySide &&
      Boolean(
        swapFromAddressInfo.accountInfo?.account?.id &&
        inputToken &&
        (hasBalanceError || isBalanceLoadedZero),
      ),
    [
      hasBalanceError,
      inputToken,
      isBalanceLoadedZero,
      isBuySide,
      swapFromAddressInfo.accountInfo?.account?.id,
    ],
  );
  const showTokenSelectorLoading =
    !inputToken && (fetchLoading || (isBuySide && payTokenOptionsLoading));
  const contentLoading = Boolean(
    forceLoading || shouldRenderSkeleton || deferInitialContent,
  );
  // iPhones carry the percentage stages on a bar attached to the amount's
  // keyboard. It mounts together with the text field: the loading skeleton
  // has no field, and a bar mounted before its field never attaches. Once
  // mounted it stays, disabled until the balance it works from is ready, so
  // it does not drop out from under an open keyboard.
  // The in-app keypad has its own quick amounts
  const keyboardBarID = useSwapAmountKeyboardBarID(
    !contentLoading && !keypadApplies,
  );
  // No balance action while the content is still loading, same as before the
  // refresh control existed.
  const balanceActionProps = getSwapBalanceActionProps({
    isLoadedZero: !contentLoading && isBalanceLoadedZero,
    isUnavailable: !contentLoading && balanceRetryAvailable,
    refreshing: balanceRefreshing,
    onRefresh: onBalanceRefreshPress,
    onMax:
      !contentLoading && balanceActionsReady ? onBalanceMaxPress : undefined,
  });

  const card = (
    <YStack
      testID={contentLoading ? SwapTestIDs.stockAmountInputSkeleton : undefined}
      h={height}
      bg="$bgSubdued"
      borderRadius="$4"
      overflow="hidden"
      // Touches here keep the keypad up
      onTouchStart={
        keypadApplies ? amountKeypadStore?.markPayCardTouch : undefined
      }
    >
      <XStack
        pt="$3.5"
        px="$3.5"
        alignItems="center"
        justifyContent="space-between"
      >
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: isBuySide
              ? ETranslations.global_pay
              : ETranslations.global_sell,
          })}
        </SizableText>
        <SwapInputActions
          fromToken={inputToken}
          accountInfo={
            swapFromAddressInfo.isAddressInfoReady
              ? swapFromAddressInfo.accountInfo
              : undefined
          }
          activeAccount={swapFromAddressInfo.activeAccount}
          onDepositClose={onBalanceRefreshPress}
          showPercentageInput={Boolean(
            showPercentageInputDebounce && !contentLoading && !keypadApplies,
          )}
          percentageInputDisabled={!balanceActionsReady}
          showActionBuy={showActionBuy && !contentLoading}
          // Buy side only, where a zero or short balance already turns the
          // action button into the top-up entry.
          actionBuyHighlighted={false}
          onSelectStage={onSelectPercentageStage}
        />
      </XStack>
      <AmountInput
        value={inputValue}
        onChange={onAmountChange}
        hasError={hasBalanceError}
        bg="$transparent"
        borderWidth={0}
        borderRadius="$0"
        flex={1}
        valueProps={{
          loading: contentLoading,
          value: amountFiatValue,
          currency: currencySymbol,
        }}
        balanceProps={{
          value: inputToken ? displayBalance : undefined,
          loading: contentLoading || (balanceLoading && !balanceRetryAvailable),
          hideIcon: true,
          tokenSymbol: inputToken?.symbol,
          ...balanceActionProps,
        }}
        maxAmountText={intl.formatMessage({ id: ETranslations.global_max })}
        inputProps={{
          loading: contentLoading,
          placeholder: '0.0',
          inputAccessoryViewID: keyboardBarID,
          onFocus: handleAmountInputFocus,
          onBlur: handleAmountInputBlur,
          // The caret stays and paste still works; the system keyboard
          // doesn't come up, nor iPadOS's shortcut bar, which it reports as
          // a keyboard the keys would have to clear
          ...(keypadApplies
            ? { showSoftInputOnFocus: false, disableKeyboardShortcuts: true }
            : {}),
          testID: SwapTestIDs.fromAmountInput,
        }}
        tokenSelectorTriggerProps={{
          testID: SwapTestIDs.fromTokenSelector,
          m: '$1.5',
          mb: '$0',
          p: '$2',
          borderRadius: '$2',
          minWidth: 132,
          justifyContent: 'flex-end',
          loading: contentLoading || showTokenSelectorLoading,
          selectedTokenImageUri: inputToken?.logoURI,
          selectedNetworkImageUri: inputTokenNetworkLogoURI,
          selectedTokenSymbol: inputToken?.symbol,
          showNetworkIconBorder: false,
          disabled: contentLoading || !canOpenBuyPayTokenSelector,
          popover:
            !contentLoading && canOpenBuyPayTokenSelector
              ? {
                  title: intl.formatMessage({
                    id: ETranslations.dexmarket_select_token,
                  }),
                  content: (
                    <StockPayTokenPopoverContent
                      stockFundingToken={stockFundingToken}
                      tokens={payTokens}
                      currentSelectToken={payToken}
                      disableNativeToken={
                        isBuySide ? disableNativePayToken : false
                      }
                      onTokenPress={selectPayToken}
                    />
                  ),
                }
              : undefined,
        }}
        enableMaxAmount={Boolean(inputToken) && !contentLoading}
        // The keypad's 100% is Max; a tap on the balance still fills it
        hideMaxLabel={keypadApplies}
      />
      <SwapAmountKeyboardBar
        nativeID={keyboardBarID}
        disabled={!balanceActionsReady}
        onSelectPercentageStage={onSelectPercentageStage}
      />
      {footer ? (
        <XStack px="$3.5" pb="$3" justifyContent="flex-end">
          {footer}
        </XStack>
      ) : null}
      {keypadApplies && isRouteFocused ? (
        <SwapAmountKeypad
          visible={amountFocused}
          token={inputToken}
          value={inputValue ?? ''}
          onChange={onAmountChange}
          onReject={handleKeypadReject}
          disabled={contentLoading}
          stagesDisabled={!balanceActionsReady}
          onSelectStage={onSelectPercentageStage}
        />
      ) : null}
    </YStack>
  );
  return keypadApplies ? (
    <AmountRejectShake trigger={keypadRejectTick}>{card}</AmountRejectShake>
  ) : (
    card
  );
}

function StockTradeTicket({
  fetchLoading,
  storeName,
  onPreSwap,
  onToAnotherAddressModal,
  onOpenProviderList,
  refreshAction,
  quoteResult,
  quoteLoading,
  quoteEventFetching,
  alerts,
  stockChannel,
  tradeSide,
  onTradeSideChange,
  recentTokenPairs,
  onSelectRecentTokenPairs,
  compact,
  showTradeSideSwitch = true,
  stockTradeConfig,
  stockTradeHeader,
  stockTradeIdentityLoading,
  showThirdPartyNotice,
}: Omit<
  ISwapStockDesktopContainerProps,
  'headerContent' | 'supportNetworksList'
> & {
  stockChannel: IUseSwapStockChannelReturn;
  tradeSide: ESwapStockTradeSide;
  onTradeSideChange: (value: ESwapStockTradeSide) => void;
  recentTokenPairs: ISwapRecentTokenPair[];
  onSelectRecentTokenPairs: (params: ISwapRecentTokenPair) => void;
  compact?: boolean;
  showTradeSideSwitch?: boolean;
  stockTradeConfig?: ISwapStockTradeConfig;
  stockTradeHeader?: ReactNode;
  stockTradeIdentityLoading?: boolean;
}) {
  const standaloneSelection = useSwapStockSelection();
  const { selectedTokenVariant, stockDetail } = useStockDetail();
  const stockReviewToken = useMemo(
    () =>
      resolveSwapStockReviewToken({
        stockToken: stockChannel.currentStockToken,
        selectedTokenVariant,
        tokenDetail: stockChannel.activeStockTokenDetail,
        stockTradeConfig,
        underlyingSymbol: stockDetail?.symbol,
      }),
    [
      selectedTokenVariant,
      stockChannel.currentStockToken,
      stockChannel.activeStockTokenDetail,
      stockTradeConfig,
      stockDetail?.symbol,
    ],
  );
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const amountInputState = useSwapStockAmountInputState({
    stockChannel,
    fromAddressInfo: swapFromAddressInfo,
  });
  const [settings] = useSettingsPersistAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const fromTokenKey = getTokenIdentityKey(stockChannel.fromToken);
  const toTokenKey = getTokenIdentityKey(stockChannel.toToken);
  const receiveDisplayScope =
    swapFromAddressInfo.isAddressInfoReady &&
    swapToAddressInfo.isAddressInfoReady &&
    isStockReceivePairSynced({
      fromTokenKey,
      toTokenKey,
      stockTokenKey: getTokenIdentityKey(stockChannel.currentStockToken),
      payTokenKey: getTokenIdentityKey(stockChannel.payToken),
      tradeSide: stockChannel.tradeSide,
    })
      ? getStockReceiveDisplayScope({
          accounts: [
            swapFromAddressInfo.activeAccount?.wallet?.id,
            swapFromAddressInfo.activeAccount?.indexedAccount?.id,
            swapFromAddressInfo.activeAccount?.account?.id,
            swapFromAddressInfo.accountInfo?.account?.id,
            swapToAddressInfo.activeAccount?.wallet?.id,
            swapToAddressInfo.activeAccount?.indexedAccount?.id,
            swapToAddressInfo.activeAccount?.account?.id,
            swapToAddressInfo.accountInfo?.account?.id,
          ],
          fromAddress: swapFromAddressInfo.address,
          toAddress: swapToAddressInfo.address,
          fromTokenKey,
          toTokenKey,
          tradeSide: stockChannel.tradeSide,
          amount: amountInputState.inputValue,
          currencyId: settings.currencyInfo.id,
        })
      : undefined;
  const startedWithoutAmountInputRef = useRef(!amountInputState.inputToken);
  const deferInitialAmountContent = shouldDeferStockInitialContent({
    channelStage: stockChannel.channelStage,
    startedWithoutContent: startedWithoutAmountInputRef.current,
  });
  if (!deferInitialAmountContent) startedWithoutAmountInputRef.current = false;
  const showStockTradeIdentitySkeleton = Boolean(
    standaloneSelection?.loadingScopes.amountInput ||
    stockTradeIdentityLoading ||
    amountInputState.shouldRenderSkeleton ||
    deferInitialAmountContent,
  );
  const showEstimatedReceiveSkeleton = Boolean(
    standaloneSelection?.loadingScopes.stock ||
    stockTradeIdentityLoading ||
    deferInitialAmountContent,
  );
  const quoteMatchesAccount =
    Boolean(receiveDisplayScope) &&
    isQuoteRequestForStockTrade({
      currentAccountId: swapFromAddressInfo.accountInfo?.account?.id,
      currentAddress: swapFromAddressInfo.address,
      currentReceivingAddress: swapToAddressInfo.address,
      quoteRequest: quoteActionLock,
      receiveToken: stockChannel.toToken,
      sendAmount: amountInputState.inputValue,
      sendToken: stockChannel.fromToken,
    });
  const receiveModel = useStockEstimatedReceiveModel({
    forceLoading: showEstimatedReceiveSkeleton,
    inputToken: amountInputState.inputToken,
    inputTokenPrice: amountInputState.inputTokenPrice,
    receiveDisplayScope,
    quoteMatchesAccount,
    quoteResult,
    quoteLoading,
    quoteEventFetching,
    stockChannel,
    stockReviewToken,
  });
  const displayAmountInputState = {
    ...amountInputState,
    inputTokenPrice: receiveModel.inputTokenPrice,
    amountFiatValue: getStockTokenFiatValue({
      amount: amountInputState.inputValue,
      tokenPrice: receiveModel.inputTokenPrice,
      targetCurrency: settings.currencyInfo.id,
      currencyMap,
    }),
    reviewFromToken:
      amountInputState.inputToken && receiveModel.inputTokenPrice
        ? { ...amountInputState.inputToken, ...receiveModel.inputTokenPrice }
        : undefined,
  };
  const onStockPreSwap = () => {
    const receiveToken = stockChannel.toToken;
    onPreSwap(stockReviewToken, {
      fromToken: displayAmountInputState.reviewFromToken,
      toToken:
        receiveToken && receiveModel.receiveTokenPrice
          ? { ...receiveToken, ...receiveModel.receiveTokenPrice }
          : undefined,
    });
  };
  let resolvedStockTradeHeader = stockTradeHeader;
  if (
    stockTradeHeader &&
    showStockTradeIdentitySkeleton &&
    (!standaloneSelection || standaloneSelection.stockSelectionPending)
  ) {
    resolvedStockTradeHeader = <StockTradeHeaderSkeleton />;
  }
  const isModalPage = useIsOverlayPage();
  const { md } = useMedia();
  // The desktop modal action renders through Page.Footer. Keep its portal
  // placeholder outside this gapped stack so channel readiness cannot add an
  // empty gap above Recent Trades.
  const renderActionGateOutsideTicket = isModalPage && !md;
  const [quoteEventError] = useSwapQuoteEventErrorAtom();
  const hasPositiveInputAmount = new BigNumber(
    amountInputState.inputValue || 0,
  ).gt(0);
  const isCurrentQuoteMarketClosed = isCurrentStockMarketClosedQuoteEventError({
    fromToken: stockChannel.fromToken,
    fromTokenAmount: amountInputState.inputValue,
    quoteEventError,
    toToken: stockChannel.toToken,
  });
  const quoteScopeKey = [
    getTokenIdentityKey(stockChannel.fromToken),
    getTokenIdentityKey(stockChannel.toToken),
    amountInputState.inputValue,
  ].join('|');
  useRefreshQuoteWhenStockMarketReopens({
    enabled: stockChannel.readyForQuote && hasPositiveInputAmount,
    // The normalized status stays open while detail is unavailable so quote
    // execution can continue; reopen detection needs the raw tri-state value.
    marketIsOpen: stockChannel.activeStockTokenDetail?.stock?.isOpen,
    onRefresh: refreshAction,
    quoteMarketClosed: isCurrentQuoteMarketClosed,
    scopeKey: quoteScopeKey,
  });
  const incomingFundsToken =
    displayAmountInputState.isBuySide && !showStockTradeIdentitySkeleton
      ? displayAmountInputState.inputToken
      : undefined;
  const incomingFunds = useSwapStockIncomingFunds({
    token: incomingFundsToken,
    receiverAddress: displayAmountInputState.balanceAccountAddress,
  });
  const incomingFundsPill =
    incomingFundsToken && incomingFunds.funds ? (
      <SwapStockIncomingFunds
        token={incomingFundsToken}
        funds={incomingFunds.funds}
        onOpen={incomingFunds.onOpen}
      />
    ) : null;
  const stockActionGate = (
    <StockActionGate
      alerts={alerts}
      balanceActionsReady={amountInputState.balanceActionsReady}
      stockChannel={stockChannel}
      stockTradeIdentityLoading={showStockTradeIdentitySkeleton}
      onPreSwap={onStockPreSwap}
      onToAnotherAddressModal={onToAnotherAddressModal}
      onSelectPercentageStage={amountInputState.onSelectPercentageStage}
    />
  );

  return (
    <>
      <YStack gap={compact ? '$3' : '$4'}>
        {showTradeSideSwitch ? (
          <StockTradeSideSwitch
            value={tradeSide}
            onChange={onTradeSideChange}
          />
        ) : null}
        {resolvedStockTradeHeader}
        <StockAmountInput
          fetchLoading={fetchLoading}
          amountInputState={displayAmountInputState}
          deferInitialContent={deferInitialAmountContent}
          forceLoading={showStockTradeIdentitySkeleton}
          storeName={storeName}
          footer={incomingFundsPill}
        />
        <StockEstimatedReceive
          model={receiveModel}
          stockChannel={stockChannel}
          stockTradeConfig={stockTradeConfig}
        />
        {renderActionGateOutsideTicket ? null : stockActionGate}
        {showStockTradeIdentitySkeleton ? null : (
          <SwapStockTradeAlert
            alerts={alerts}
            quoteEventFetching={quoteEventFetching}
            quoteLoading={quoteLoading}
            quoteResult={quoteResult}
            stockChannel={stockChannel}
            accountNetworkContexts={{
              [ESwapDirectionType.FROM]: {
                accountId: getSwapAccountNetworkWarningAccountId({
                  accountInfo: swapFromAddressInfo.accountInfo,
                  activeAccount: swapFromAddressInfo.activeAccount,
                }),
                walletId:
                  swapFromAddressInfo.accountInfo?.wallet?.id ??
                  swapFromAddressInfo.activeAccount?.wallet?.id,
                networkId: stockChannel.fromToken?.networkId,
              },
              [ESwapDirectionType.TO]: {
                accountId: getSwapAccountNetworkWarningAccountId({
                  accountInfo: swapToAddressInfo.accountInfo,
                  activeAccount: swapToAddressInfo.activeAccount,
                }),
                walletId:
                  swapToAddressInfo.accountInfo?.wallet?.id ??
                  swapToAddressInfo.activeAccount?.wallet?.id,
                networkId: stockChannel.toToken?.networkId,
              },
            }}
            // px of the hosting YStack gap above: "$3" = 12, "$4" = 16
            parentGap={compact ? 12 : 16}
          />
        )}
        {stockChannel.readyForQuote && !showStockTradeIdentitySkeleton ? (
          <SwapQuoteResult
            fixedReverseRate={tradeSide === ESwapStockTradeSide.Buy}
            refreshAction={refreshAction}
            onOpenProviderList={onOpenProviderList}
            quoteResult={quoteResult}
          />
        ) : null}
        {showTradeSideSwitch && !stockTradeHeader ? (
          <SwapRecentTokenPairsGroup
            onSelectTokenPairs={onSelectRecentTokenPairs}
            tokenPairs={recentTokenPairs}
            fromTokenAmount={amountInputState.inputValue}
            visibleSwapTypes={STOCK_RECENT_TOKEN_PAIR_SWAP_TYPES}
          />
        ) : null}
        {showThirdPartyNotice ? <SwapThirdPartyNotice /> : null}
      </YStack>
      {renderActionGateOutsideTicket ? stockActionGate : null}
    </>
  );
}

function useSwapStockRecentTokenPairs() {
  const [{ swapHistoryPendingList }] = useInAppNotificationAtom();
  const shouldShowSwapLocalData = useShouldShowSwapLocalData();
  const stockPendingKey = useMemo(
    () =>
      getSwapMarketPendingHistoryKey(
        swapHistoryPendingList,
        EProtocolOfExchange.STOCK,
      ),
    [swapHistoryPendingList],
  );
  const { result: swapTxHistoryList } = usePromiseResult(
    async () => {
      if (!shouldShowSwapLocalData) {
        return [];
      }
      const histories =
        await backgroundApiProxy.serviceSwap.fetchSwapHistoryListFromSimple();
      return histories;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stockPendingKey, shouldShowSwapLocalData],
    {
      // Share the persisted history snapshot used by ordinary Swap. Stock can
      // derive its own protocol-filtered pairs synchronously on every remount,
      // then refresh the full history list in the background.
      swrKey: shouldShowSwapLocalData
        ? swrKeys.swapHistoryPreviewList()
        : undefined,
    },
  );

  return useMemo(() => {
    if (!shouldShowSwapLocalData) {
      return [];
    }
    return buildSwapRecentTokenPairsFromHistory({
      items: swapTxHistoryList ?? [],
      protocol: EProtocolOfExchange.STOCK,
    });
  }, [shouldShowSwapLocalData, swapTxHistoryList]);
}

function SwapStockDesktopContent({
  pageType,
  headerContent,
  hasExternalHeader,
  hideSwapTips,
  showThirdPartyNotice,
  storeName,
  onSelectToken,
  fetchLoading,
  onSelectPercentageStage,
  onBalanceMaxPress,
  onPreSwap,
  onToAnotherAddressModal,
  onOpenProviderList,
  refreshAction,
  quoteResult,
  quoteLoading,
  quoteEventFetching,
  alerts,
  supportNetworksList,
  embedded,
  stockTradeConfig,
  stockTradeHeader,
  stockTradeIdentityLoading,
}: ISwapStockDesktopContainerProps) {
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  useSwapHistoryScrollToTop(scrollViewRef);
  const [, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const { resetQuoteAction } = useSwapActions().current;
  const previousStockTradeIdentityLoadingRef = useRef(false);
  const stockChannel = useSwapStockTradeContext();
  const stockRecentTokenPairs = useSwapStockRecentTokenPairs();
  useEffect(() => {
    const identityLoading = Boolean(stockTradeIdentityLoading);
    const shouldResetQuoteState = shouldResetStockTradeQuoteState({
      identityLoading,
      previousIdentityLoading: previousStockTradeIdentityLoadingRef.current,
    });
    previousStockTradeIdentityLoadingRef.current = identityLoading;
    if (!shouldResetQuoteState) {
      return;
    }
    setToTokenAmount({ value: '', isInput: false });
    void resetQuoteAction();
  }, [resetQuoteAction, setToTokenAmount, stockTradeIdentityLoading]);
  let contentTopPadding: '$0' | '$5' | undefined;
  if (embedded) {
    contentTopPadding = '$0';
  } else if (!headerContent && !hasExternalHeader) {
    contentTopPadding = '$5';
  }

  const handleTradeSideChange = useCallback(
    (nextTradeSide: ESwapStockTradeSide) => {
      if (nextTradeSide === stockChannel.tradeSide) {
        return;
      }
      setFromTokenAmount({ value: '', isInput: false });
      setToTokenAmount({ value: '', isInput: false });
      void stockChannel.switchTradeSide(nextTradeSide);
    },
    [setFromTokenAmount, setToTokenAmount, stockChannel],
  );

  const handleSelectRecentStockTokenPairs = useCallback(
    ({ fromToken, toToken }: ISwapRecentTokenPair) => {
      void stockChannel.selectRecentTokenPair({ fromToken, toToken });
    },
    [stockChannel],
  );

  const hasMarketPanel = !embedded;
  const ticket = (
    <YStack
      testID="swap-stock-trade-card"
      width="100%"
      minWidth={0}
      p={embedded ? '$0' : '$8'}
      borderWidth={embedded ? 0 : 1}
      borderColor="$borderSubdued"
      borderRadius={embedded ? '$0' : '$5'}
      bg="$bgApp"
      gap="$4"
      elevationAndroid={embedded ? undefined : '$1'}
      $platform-web={embedded ? undefined : SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={embedded ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
    >
      <XStack alignItems="center" justifyContent="space-between">
        <StockTradeSideSwitch
          value={stockChannel.tradeSide}
          onChange={handleTradeSideChange}
        />
        <SwapStockHeaderRightActionContainer storeName={storeName} />
      </XStack>
      <StockTradeTicket
        showThirdPartyNotice={showThirdPartyNotice}
        onSelectToken={onSelectToken}
        fetchLoading={fetchLoading}
        storeName={storeName}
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
        stockChannel={stockChannel}
        tradeSide={stockChannel.tradeSide}
        onTradeSideChange={handleTradeSideChange}
        recentTokenPairs={stockRecentTokenPairs}
        onSelectRecentTokenPairs={handleSelectRecentStockTokenPairs}
        showTradeSideSwitch={false}
        stockTradeConfig={stockTradeConfig}
        stockTradeHeader={
          embedded ? (
            stockTradeHeader
          ) : (
            <SwapStockVariantSelector hasMarketPanel={hasMarketPanel} />
          )
        }
        stockTradeIdentityLoading={stockTradeIdentityLoading}
      />
      {embedded ? null : (
        <SwapPendingHistoryListComponent
          storeName={storeName}
          protocol={EProtocolOfExchange.STOCK}
        />
      )}
    </YStack>
  );
  return (
    <ScrollView
      ref={scrollViewRef}
      flex={1}
      contentContainerStyle={{ flexGrow: 1 }}
    >
      {embedded || hideSwapTips ? null : (
        <SwapTipsContainer pageType={pageType} />
      )}
      <YStack width="100%" alignItems="center" pb="$5" pt={contentTopPadding}>
        {!embedded && headerContent && !hasExternalHeader ? (
          <YStack {...STOCK_DESKTOP_HEADER_SLOT_PROPS}>{headerContent}</YStack>
        ) : null}
        {hasMarketPanel ? (
          <XStack
            testID="swap-stock-desktop-layout"
            width="100%"
            maxWidth={STOCK_DESKTOP_CONTENT_MAX_WIDTH}
            px="$8"
            pt="$5"
            gap="$4"
            alignItems="flex-start"
          >
            <SwapStockMarketPanel />
            <YStack width={408} flexShrink={0} gap="$4">
              {ticket}
              <SwapStockPositions networks={supportNetworksList} />
            </YStack>
          </XStack>
        ) : (
          <YStack width="100%" px="$5">
            {ticket}
          </YStack>
        )}
      </YStack>
    </ScrollView>
  );
}

export function SwapStockDesktopContainer(
  props: ISwapStockDesktopContainerProps,
) {
  const { stockSpeedConfig, stockTradeToken, storeName } = props;
  return (
    <SwapStockTradeProvider
      storeName={storeName}
      stockSpeedConfig={stockSpeedConfig}
      stockTradeToken={stockTradeToken}
    >
      <SwapStockPageProviders {...props}>
        <SwapStockDesktopContent {...props} />
      </SwapStockPageProviders>
    </SwapStockTradeProvider>
  );
}

function SwapStockMobileContent(props: ISwapStockMobileContainerProps) {
  const {
    embedded,
    marketStockTrade,
    pageType,
    storeName,
    onSelectToken,
    fetchLoading,
    onSelectPercentageStage,
    onBalanceMaxPress,
    onPreSwap,
    onToAnotherAddressModal,
    onOpenProviderList,
    refreshAction,
    quoteResult,
    quoteLoading,
    quoteEventFetching,
    alerts,
    supportNetworksList,
    stockTradeConfig,
    stockTradeHeader,
    showThirdPartyNotice,
    chartPanelCapable,
    chartPanelHidden,
    ticketFirst,
    evenPanes,
    formTopInset,
  } = props;
  const tabBarHeight = useScrollContentTabBarOffset();
  const amountKeypadStore = useSwapAmountKeypadStore();
  // The pay amount's keypad spans this page's column; beside the chart on an
  // iPad, a button that moves over the keys keeps to the ticket's
  const {
    pageRef: paneRef,
    formRef: ticketColumnRef,
    measurePane,
  } = useSwapAmountKeypadPane(
    !!evenPanes && !!chartPanelCapable && !chartPanelHidden && !embedded,
  );
  const scrollViewRef = useRef<KeyboardAwareScrollViewRef>(null);
  useSwapHistoryScrollToTop(scrollViewRef);
  const bottomOffset = KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET + 60;
  const [, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const stockChannel = useSwapStockTradeContext();
  const stockRecentTokenPairs = useSwapStockRecentTokenPairs();
  // The desktop trade modal reuses this mobile content; positions/order-history
  // don't belong in that compact modal, so hide them there (native/web tabs keep
  // them).
  const isDesktopModalPage = useIsOverlayPage() && !platformEnv.isNative;
  // Whether the chart slot has any height, read from the laid out slot. It
  // only sizes the chart inside the slot, so trailing the layout by a frame
  // moves nothing on the page.
  const [chartSlotInView, setChartSlotInView] = useState(false);
  const handleChartSlotLayout = useCallback((event: LayoutChangeEvent) => {
    setChartSlotInView(event.nativeEvent.layout.height > 0);
  }, []);

  const handleTradeSideChange = useCallback(
    (nextTradeSide: ESwapStockTradeSide) => {
      if (nextTradeSide === stockChannel.tradeSide) {
        return;
      }
      setFromTokenAmount({ value: '', isInput: false });
      setToTokenAmount({ value: '', isInput: false });
      void stockChannel.switchTradeSide(nextTradeSide);
    },
    [setFromTokenAmount, setToTokenAmount, stockChannel],
  );
  const handleSelectRecentStockTokenPairs = useCallback(
    ({ fromToken, toToken }: ISwapRecentTokenPair) => {
      void stockChannel.selectRecentTokenPair({ fromToken, toToken });
    },
    [stockChannel],
  );
  const stockTradeTicket = (
    <StockTradeTicket
      showThirdPartyNotice={showThirdPartyNotice}
      onSelectToken={onSelectToken}
      fetchLoading={fetchLoading}
      storeName={storeName}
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
      stockChannel={stockChannel}
      tradeSide={stockChannel.tradeSide}
      onTradeSideChange={handleTradeSideChange}
      recentTokenPairs={stockRecentTokenPairs}
      onSelectRecentTokenPairs={handleSelectRecentStockTokenPairs}
      compact
      stockTradeConfig={stockTradeConfig}
      stockTradeHeader={
        embedded ? (
          stockTradeHeader
        ) : (
          <SwapStockVariantSelector hasMarketPanel={false} />
        )
      }
    />
  );

  const stockTicketColumn = (
    <YStack
      ref={ticketColumnRef}
      onLayout={measurePane}
      flexGrow={STOCK_TWO_PANE_TICKET_GROW}
      flexShrink={1}
      flexBasis={SWAP_TWO_PANE_FORM_WIDTH}
      minWidth={0}
      pt={formTopInset ?? 0}
    >
      {formTopInset ? <SwapTipsContainer pageType={pageType} /> : null}
      {stockTradeTicket}
    </YStack>
  );

  let tradeModalSettings: ReactNode;
  if (marketStockTrade) {
    tradeModalSettings = isDesktopModalPage ? (
      <SwapStockHeaderRightActionContainer storeName={storeName} />
    ) : (
      <GlassButtonCapsule circular>
        <SwapSettingsHeaderButton
          pageType={pageType}
          storeName={storeName}
          swapType={ESwapTabSwitchType.STOCK}
          iconSize="$6"
        />
      </GlassButtonCapsule>
    );
  }

  const page = (
    <Keyboard.AwareScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ref={scrollViewRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: tabBarHeight }}
      bottomOffset={bottomOffset}
      // The in-app keypad isn't the system keyboard, which on-drag dismissal
      // puts away
      onScrollBeginDrag={amountKeypadStore?.handleScrollBeginDrag}
    >
      {embedded || formTopInset ? null : (
        <SwapTipsContainer pageType={pageType} />
      )}
      <YStack
        testID={SwapTestIDs.stockMobileContainer}
        // pt $1 + the header pill's py $1 puts the stock symbol at the same
        // vertical offset as Pro mode's (pt $2 -> symbol at 8px), so the
        // instrument name does not jump when switching tabs (OK-57348).
        pt="$0"
        px="$5"
        pb="$5"
        gap="$2"
        flex={1}
      >
        {chartPanelCapable && !embedded ? (
          <>
            {/* With the ticket first the header sits above the chart, and
                goes back above the ticket while the chart is hidden. */}
            {ticketFirst && chartPanelHidden ? (
              <SwapStockMobileHeader tradeModalSettings={tradeModalSettings} />
            ) : null}
            {/* One wrapping row decides the layout, so it is right in the
                very frame the screen changes: a state read back from
                onLayout lands several frames late and the ticket would jump.
                The two columns ask for more than a narrow row has, so there
                the ticket wraps under the header and fills the row like on a
                phone. In a wide row they share a line: the ticket keeps the
                width it has on the folded screen and the chart column takes
                the rest. A hidden chart column asks for the whole row, so it
                always wraps. */}
            <XStack
              flexWrap="wrap"
              columnGap={STOCK_TWO_PANE_GAP}
              rowGap={chartPanelHidden ? 0 : '$3'}
            >
              {ticketFirst ? stockTicketColumn : null}
              <YStack
                flexGrow={
                  evenPanes
                    ? STOCK_TWO_PANE_TICKET_GROW
                    : STOCK_TWO_PANE_CHART_GROW
                }
                flexShrink={1}
                width={
                  chartPanelHidden
                    ? SWAP_TWO_PANE_HIDDEN_PANEL_WIDTH
                    : STOCK_TWO_PANE_MIN_CHART_WIDTH
                }
                minWidth={0}
                // Level with the page's tabs when it starts at the top
                pt={formTopInset ? '$1' : '$0'}
              >
                {ticketFirst && chartPanelHidden ? null : (
                  <SwapStockMobileHeader statusBesideTicker />
                )}
                {/* The chart takes the height the ticket leaves under the
                    header, which is none when the ticket has wrapped under
                    it. It stays mounted there, clipped and at a real size,
                    so unfolding shows a drawn chart instead of loading one. */}
                <YStack
                  flex={1}
                  minHeight={0}
                  overflow="hidden"
                  onLayout={handleChartSlotLayout}
                >
                  <YStack
                    position="absolute"
                    top={0}
                    bottom={0}
                    left={0}
                    right={0}
                    minHeight={
                      chartSlotInView
                        ? undefined
                        : STOCK_TWO_PANE_HIDDEN_CHART_HEIGHT
                    }
                  >
                    <SwapStockMarketPanel chartPane />
                  </YStack>
                </YStack>
              </YStack>
              {ticketFirst ? null : stockTicketColumn}
            </XStack>
          </>
        ) : (
          <>
            {embedded ? null : (
              <SwapStockMobileHeader tradeModalSettings={tradeModalSettings} />
            )}
            {stockTradeTicket}
          </>
        )}
        {embedded || isDesktopModalPage ? null : (
          <SwapStockMobilePositions
            networks={supportNetworksList}
            storeName={storeName}
            lockToCurrentStock={marketStockTrade}
          />
        )}
      </YStack>
    </Keyboard.AwareScrollView>
  );
  if (!amountKeypadStore) return page;
  return (
    <YStack flex={1} ref={paneRef} onLayout={measurePane}>
      {page}
    </YStack>
  );
}

export function SwapStockMobileContainer(
  props: ISwapStockMobileContainerProps,
) {
  const { stockSpeedConfig, stockTradeToken, storeName } = props;
  return (
    <SwapStockTradeProvider
      storeName={storeName}
      stockSpeedConfig={stockSpeedConfig}
      stockTradeToken={stockTradeToken}
    >
      <SwapStockPageProviders {...props}>
        <SwapStockMobileContent {...props} />
      </SwapStockPageProviders>
    </SwapStockTradeProvider>
  );
}

function SwapStockPageProviders({
  children,
  embedded,
  supportNetworksList,
  fetchLoading,
  storeName,
}: ISwapStockDesktopContainerProps & { children: ReactNode }) {
  if (embedded) return children;
  return (
    <SwapStockMarketProvider storeName={storeName}>
      <SwapStockPositionsProvider
        networks={supportNetworksList}
        ready={!fetchLoading}
      >
        {children}
      </SwapStockPositionsProvider>
    </SwapStockMarketProvider>
  );
}
