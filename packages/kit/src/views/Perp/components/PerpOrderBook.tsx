import {
  cloneElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactElement, ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { type LayoutChangeEvent, Platform, StyleSheet } from 'react-native';

import {
  Button,
  DashText,
  DebugRenderTracker,
  Dialog,
  Divider,
  type IColorTokens,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  rootNavigationRef,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useActiveTradeInstrumentAtom,
  useConnectionStateAtom,
  useHyperliquidActions,
  usePerpsL2BookColdCacheAtom,
  useTradeRouteViewStateAtom,
  useTradingFormAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import type {
  IActiveTradeInstrument,
  ITradingFormData,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  useEffectiveOrderBookTickOptionsAtom,
  useOrderBookTickPriceAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { getPerpsL2BookReceiptSequence } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/l2BookUtils';
import {
  usePerpsCommonConfigPersistAtom,
  usePerpsShouldShowEnableTradingButtonAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { markPerpsColdStartPerfOnce } from '@onekeyhq/shared/src/performance/perpsColdStartPerf';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { getPerpsOrderBookTickOptionWithCache } from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import {
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  resolveOrderBookSizeDecimals,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IBookLevel } from '@onekeyhq/shared/types/hyperliquid/sdk';
import type { IL2BookOptions } from '@onekeyhq/shared/types/hyperliquid/types';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { useFundingCountdown } from '../hooks/useFundingCountdown';
import {
  usePerpDepthBook,
  usePerpDepthSubscriptionActive,
} from '../hooks/usePerpDepthBook';
import {
  type IL2BookData,
  getFreshL2BookSnapshotFromSwr,
  normalizeL2BookData,
  useL2Book,
} from '../hooks/usePerpMarketData';
import {
  usePerpMarketForeground,
  usePerpNativeMarketForeground,
} from '../hooks/usePerpMarketForeground';
import { usePerpsAccountDisplayState } from '../hooks/usePerpsAccountDisplayState';
import { usePerpsActiveAssetCtxDisplay } from '../hooks/usePerpsActiveAssetCtxDisplay';
import { useShowPortfolio } from '../hooks/useShowPortfolio';
import {
  ORDER_BOOK_HORIZONTAL_DEFAULT_LEVELS,
  ORDER_BOOK_SUMMARY_HEIGHT,
} from '../layouts/perpLayoutUtils';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { useIsPerpTabInFront } from '../PerpTabLayout/perpTabLayoutState';
import { shouldShowPerpsFirstDepositPrompt } from '../utils/enableTradingDialogConfirm';
import {
  getFreshL2BookSnapshotFromColdCache,
  getPerpsL2BookColdCacheGlobalSnapshot,
  isL2BookForTarget,
  isPerpsL2BookInteractive,
} from '../utils/l2BookFreshness';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../utils/mobileLayoutTrace';
import {
  PERPS_ORDER_BOOK_MOBILE_VISUAL_FRAME_MS,
  getPerpsOrderBookVisualSnapshotDelayMs,
} from '../utils/orderBookVisualScheduler';
import { PerpsCensusProfiler } from '../utils/PerpsCensusProfiler';
import { getFundingRateTextColor } from '../utils/styleUtils';

import {
  type IOrderBookSelection,
  OrderBook,
  OrderBookMobile,
  OrderBookSideRatio,
} from './OrderBook';
import { DefaultLoadingNode } from './OrderBook/DefaultLoadingNode';
import { PerpDepthChart } from './OrderBook/PerpDepthChart';
import { getOrderBookTickPriceBand } from './OrderBook/tickSizeUtils';
import { useAggregatedBook } from './OrderBook/useAggregatedBook';
import { useTickOptions } from './OrderBook/useTickOptions';
import { PerpOrderBookMobileVerticalShell } from './PerpOrderBookMobileVerticalShell';

import type { ITickParam } from './OrderBook/tickSizeUtils';
import type { IOrderBookDisplayMode } from './OrderBook/types';

const FUNDING_DIALOG_CLOSE_DURATION_MS = 100;

function FundingDialogTrigger({
  title,
  renderTrigger,
  renderContent,
}: {
  title: string;
  renderTrigger: ReactElement<{ onPress?: () => void }>;
  renderContent: (closeDialog: () => Promise<void> | void) => ReactNode;
}) {
  const handlePress = useCallback(() => {
    const dialogInstanceRef: {
      current?: ReturnType<typeof Dialog.show>;
    } = {};
    const closeDialog = () => dialogInstanceRef.current?.close();
    dialogInstanceRef.current = Dialog.show({
      title,
      showFooter: false,
      contentContainerProps: { p: '$0' },
      renderContent: renderContent(closeDialog),
    });
  }, [renderContent, title]);

  return cloneElement(renderTrigger, { onPress: handlePress });
}

function FundingDialogContent({
  closeDialog,
}: {
  closeDialog: () => Promise<void> | void;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { showPortfolio: showFundingAnalysis } = useShowPortfolio({
    initialChartType: 'funding',
  });
  const countdown = useFundingCountdown();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const { assetCtx } = usePerpsActiveAssetCtxDisplay(
    activeTradeInstrument.coin,
  );
  const fundingRate = assetCtx?.ctx?.fundingRate || '0';
  const fundingRateNumber = parseFloat(fundingRate);
  const hourlyFundingRate = (fundingRateNumber * 100).toFixed(4);
  const dailyFundingRate = (fundingRateNumber * 100 * 24).toFixed(4);
  const weeklyFundingRate = (fundingRateNumber * 100 * 24 * 7).toFixed(4);
  const monthlyFundingRate = (fundingRateNumber * 100 * 24 * 30).toFixed(4);
  const annualizedFundingRate = (fundingRateNumber * 100 * 24 * 365).toFixed(4);
  const fundingColor = getFundingRateTextColor(fundingRateNumber);

  const handleViewFundingHistory = useCallback(() => {
    void closeDialog();
    setTimeout(() => {
      navigation.push(EModalPerpRoutes.MobilePerpMarket, {
        initialTab: 'funding',
      });
    }, FUNDING_DIALOG_CLOSE_DURATION_MS);
  }, [closeDialog, navigation]);

  const handleViewFundingAnalysis = useCallback(() => {
    void closeDialog();
    setTimeout(() => {
      void showFundingAnalysis();
    }, FUNDING_DIALOG_CLOSE_DURATION_MS);
  }, [closeDialog, showFundingAnalysis]);

  return (
    <YStack
      bg="$bg"
      justifyContent="center"
      w="100%"
      px="$5"
      pt="$2"
      pb="$5"
      gap="$6"
    >
      <YStack gap="$2">
        <XStack justifyContent="space-between" alignItems="center">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perps_fee_rate_projection,
            })}
          </SizableText>
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.perp_position_funding,
            })}
          </SizableText>
        </XStack>
        <YStack gap="$3">
          <XStack justifyContent="space-between" alignItems="center">
            <XStack gap="$1" alignItems="center">
              <SizableText size="$bodyMdMedium">
                {intl.formatMessage({
                  id: ETranslations.perps_hourly,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium" color="$textSubdued">
                ({countdown})
              </SizableText>
            </XStack>
            <SizableText size="$bodyMdMedium" color={fundingColor}>
              {hourlyFundingRate}%
            </SizableText>
          </XStack>
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.earn_daily,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color={fundingColor}>
              {dailyFundingRate}%
            </SizableText>
          </XStack>
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.earn_weekly,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color={fundingColor}>
              {weeklyFundingRate}%
            </SizableText>
          </XStack>
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.earn_monthly,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color={fundingColor}>
              {monthlyFundingRate}%
            </SizableText>
          </XStack>
          <XStack justifyContent="space-between" alignItems="center">
            <SizableText size="$bodyMdMedium">
              {intl.formatMessage({
                id: ETranslations.earn_annually,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium" color={fundingColor}>
              {annualizedFundingRate}%
            </SizableText>
          </XStack>
        </YStack>
      </YStack>
      <FundingDialogDivider />

      <YStack gap="$2">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_trades_history_direction,
          })}
        </SizableText>
        {fundingRateNumber >= 0 ? (
          <SizableText size="$bodyMdMedium" color="$text">
            <SizableText size="$bodyMdMedium" color="$green11">
              {intl.formatMessage({
                id: ETranslations.perp_ticker_direction_funding_tooltip_long,
              })}
            </SizableText>{' '}
            {intl.formatMessage({
              id: ETranslations.perp_ticker_direction_funding_tooltip_pays,
            })}{' '}
            <SizableText size="$bodyMdMedium" color="$red11">
              {intl.formatMessage({
                id: ETranslations.perp_ticker_direction_funding_tooltip_short,
              })}
            </SizableText>
          </SizableText>
        ) : (
          <SizableText size="$bodyMdMedium" color="$text">
            <SizableText size="$bodyMdMedium" color="$red11">
              {intl.formatMessage({
                id: ETranslations.perp_ticker_direction_funding_tooltip_short,
              })}
            </SizableText>{' '}
            {intl.formatMessage({
              id: ETranslations.perp_ticker_direction_funding_tooltip_pays,
            })}{' '}
            <SizableText size="$bodyMdMedium" color="$green11">
              {intl.formatMessage({
                id: ETranslations.perp_ticker_direction_funding_tooltip_long,
              })}
            </SizableText>
          </SizableText>
        )}
      </YStack>

      <FundingDialogDivider />
      <YStack gap="$2">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.perp_funding_rate_tip0,
          })}
        </SizableText>
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({
            id: ETranslations.perp_funding_rate_tip1,
          })}
        </SizableText>
        <SizableText size="$bodyMdMedium">
          {intl.formatMessage({
            id: ETranslations.perp_funding_rate_tip2,
          })}
        </SizableText>
      </YStack>
      <YStack gap="$3" width="100%">
        <Button
          size="medium"
          variant="secondary"
          width="100%"
          testID="perp-view-funding-history-button"
          onPress={handleViewFundingHistory}
        >
          {intl.formatMessage({
            id: ETranslations.export_history__action,
          })}
        </Button>
        <Button
          size="medium"
          variant="secondary"
          width="100%"
          testID="perp-view-funding-analysis-button"
          onPress={handleViewFundingAnalysis}
        >
          {intl.formatMessage({
            id: ETranslations.perp_view_funding_analysis__action,
          })}
        </Button>
      </YStack>
    </YStack>
  );
}

function FundingDialogDivider() {
  if (!platformEnv.isNative) {
    return <Divider />;
  }

  return (
    <Divider
      bg="$borderSubdued"
      borderBottomWidth={0}
      flex={0}
      h={StyleSheet.hairlineWidth}
      maxHeight={StyleSheet.hairlineWidth}
      w="100%"
      y={0}
    />
  );
}

function MobileFundingCountdown() {
  const isForeground = usePerpNativeMarketForeground();
  const isTabInFront = useIsPerpTabInFront();
  return useFundingCountdown(undefined, {
    enabled: isForeground && isTabInFront,
  });
}

function MobileHeader() {
  const intl = useIntl();
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [connectionState] = useConnectionStateAtom();
  const {
    assetCtx,
    source: assetCtxSource,
    cacheAgeMs,
  } = usePerpsActiveAssetCtxDisplay(activeTradeInstrument.coin);
  const hasError = connectionState.reconnectCount > 3;
  const isReady = connectionState.isConnected && !hasError;
  const isSpot = activeTradeInstrument.mode === 'spot';

  const { fundingRate, markPrice } = assetCtx?.ctx || {
    fundingRate: '0',
    markPrice: '0',
  };
  const fundingRateNumber = parseFloat(fundingRate);
  const hasFundingValue = Number.isFinite(fundingRateNumber);
  const fundingColor = hasFundingValue
    ? getFundingRateTextColor(fundingRateNumber)
    : '$textSubdued';

  const fundingDisplay = hasFundingValue
    ? `${(fundingRateNumber * 100).toFixed(4)}%`
    : '--';
  const markPriceNumber = parseFloat(markPrice);
  const showSkeleton =
    hasError || !Number.isFinite(markPriceNumber) || markPriceNumber === 0;

  useEffect(() => {
    tracePerpsMobileLayout('orderBook.mobileHeader.state', {
      coin: activeTradeInstrument.coin,
      showSkeleton,
      isReady,
      hasError,
      markPrice,
      fundingRate,
      assetCtxSource,
      cacheAgeMs,
    });
  }, [
    activeTradeInstrument.coin,
    assetCtxSource,
    cacheAgeMs,
    fundingRate,
    hasError,
    isReady,
    markPrice,
    showSkeleton,
  ]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
        tracePerpsMobileLayout('orderBook.mobileHeader.layout', {
          rect,
          showSkeleton,
          coin: activeTradeInstrument.coin,
        });
        layoutRef.current = rect;
      }
    },
    [activeTradeInstrument.coin, showSkeleton],
  );

  if (isSpot) {
    return null;
  }

  return (
    <FundingDialogTrigger
      title={intl.formatMessage({
        id: ETranslations.perp_position_funding,
      })}
      renderTrigger={
        <YStack
          alignItems="flex-start"
          mb="$2"
          minHeight={32}
          justifyContent="center"
          onLayout={handleLayout}
        >
          <DashText
            fontSize={10}
            color="$textSubdued"
            dashColor="$borderSubdued"
            dashThickness={0.5}
            lineHeight={16}
          >
            {intl.formatMessage({
              id: ETranslations.perp_token_bar_Funding,
            })}
          </DashText>

          {showSkeleton ? (
            <SizableText size="$bodySmMedium" color="$textSubdued">
              --
            </SizableText>
          ) : (
            <XStack alignItems="center" gap={6}>
              <SizableText size="$bodySmMedium" color={fundingColor}>
                {fundingDisplay}
              </SizableText>
              <SizableText size="$bodySmMedium" color="$text">
                <MobileFundingCountdown />
              </SizableText>
            </XStack>
          )}
        </YStack>
      }
      renderContent={(closeDialog) => (
        <PerpsProviderMirror>
          <FundingDialogContent closeDialog={closeDialog} />
        </PerpsProviderMirror>
      )}
    />
  );
}
const MobileHeaderMemo = memo(MobileHeader);
const MOBILE_SPOT_MAX_LEVELS_PER_SIDE = 4;
const EMPTY_BOOK_LEVELS: IBookLevel[] = [];
const PerpDepthChartMemo = memo(PerpDepthChart);
type IDepthBook = ReturnType<typeof usePerpDepthBook>;

function PerpDepthChartView({
  instrument,
  entry,
  depthBook,
  showHeader,
  interactionEnabled,
}: {
  instrument: IActiveTradeInstrument;
  entry?: IPerpOrderBookProps['entry'];
  depthBook: IDepthBook;
  showHeader?: boolean;
  interactionEnabled?: boolean;
}) {
  const {
    book,
    status,
    targetKey,
    referenceMidPrice,
    referencePriceDecimals,
    priceStep,
  } = depthBook;
  const { mode, universe } = instrument;
  const isSpot = mode === 'spot';
  const [rawBids, rawAsks] = book?.levels ?? [
    EMPTY_BOOK_LEVELS,
    EMPTY_BOOK_LEVELS,
  ];
  const priceDecimals = useMemo(
    () =>
      Math.min(
        20,
        Math.max(
          referencePriceDecimals,
          new BigNumber(priceStep ?? 0).dp() ?? 0,
          ...rawBids.map(({ px }) => new BigNumber(px).dp() ?? 0),
          ...rawAsks.map(({ px }) => new BigNumber(px).dp() ?? 0),
        ),
      ),
    [priceStep, rawAsks, rawBids, referencePriceDecimals],
  );
  const sizeDecimals = useMemo(
    () =>
      resolveOrderBookSizeDecimals({
        bids: rawBids,
        asks: rawAsks,
        szDecimals: isSpot ? universe?.baseSzDecimals : universe?.szDecimals,
      }),
    [isSpot, rawAsks, rawBids, universe],
  );
  const { bids, asks } = useAggregatedBook(
    'web',
    rawBids,
    rawAsks,
    Number.POSITIVE_INFINITY,
    undefined,
    priceDecimals,
    sizeDecimals,
  );

  return (
    <YStack
      flex={
        platformEnv.isNativeAndroid && entry === 'perpMobileMarket'
          ? undefined
          : 1
      }
      bg="$bgApp"
    >
      <PerpDepthChartMemo
        showHeader={showHeader}
        interactionEnabled={interactionEnabled}
        bids={bids}
        asks={asks}
        quoteSymbol={isSpot ? (universe?.quoteName ?? 'USDC') : 'USDC'}
        tickLabel={
          priceStep === undefined ? '' : new BigNumber(priceStep).toFixed()
        }
        targetKey={targetKey}
        status={status}
        priceDecimals={priceDecimals}
        sizeDecimals={sizeDecimals}
        referenceMidPrice={referenceMidPrice}
      />
    </YStack>
  );
}

/**
 * The instrument's depth chart, live while mounted: outside the Perps page,
 * e.g. in its floating window, too.
 */
export function PerpDepthChartContent({
  instrument,
  entry,
  visible,
  showHeader,
}: {
  showHeader?: boolean;
  instrument: IActiveTradeInstrument;
  entry?: IPerpOrderBookProps['entry'];
  visible: boolean;
}) {
  const depthBook = usePerpDepthBook(instrument, true);
  return visible ? (
    <PerpDepthChartView
      instrument={instrument}
      entry={entry}
      depthBook={depthBook}
      showHeader={showHeader}
    />
  ) : null;
}

const PerpDepthBookBridge = memo(function PerpDepthBookBridge({
  instrument,
  onDisplay,
  preferShared,
  pausedReceiptSequence,
}: {
  instrument: IActiveTradeInstrument;
  onDisplay: (snapshot: IDepthBook) => void;
  preferShared?: boolean;
  pausedReceiptSequence?: number;
}) {
  const depthBook = usePerpDepthBook(
    instrument,
    true,
    pausedReceiptSequence,
    preferShared,
  );
  useLayoutEffect(() => onDisplay(depthBook), [depthBook, onDisplay]);
  return null;
});

function PerpPagerDepthChart({
  active,
  visible,
  instrument,
  entry,
  showHeader,
}: Pick<IPerpOrderBookProps, 'entry'> & {
  active: boolean;
  visible: boolean;
  instrument: IActiveTradeInstrument;
  showHeader?: boolean;
}) {
  const live = active && visible;
  const [display, setDisplay] = useState<{
    current?: IDepthBook;
    preview?: IDepthBook;
  }>();
  // Only a snapshot from the current activation can enable interaction.
  if (!live && display?.current) {
    setDisplay({ preview: display.preview });
  }
  const handleDisplay = useCallback(
    (snapshot: IDepthBook) => {
      if (!live) return;
      setDisplay((previous) => ({
        current: snapshot,
        preview: snapshot.status === 'ready' ? snapshot : previous?.preview,
      }));
    },
    [live],
  );
  const current = live ? display?.current : undefined;
  const depthBook: IDepthBook = current ??
    display?.preview ?? {
      book: undefined,
      status: 'loading',
      independentFailed: false,
      targetKey: `${instrument.mode}:${instrument.coin}`,
      referenceMidPrice: undefined,
      referencePriceDecimals: 0,
      priceStep: undefined,
    };

  return (
    <>
      <PerpDepthChartView
        instrument={instrument}
        entry={entry}
        depthBook={depthBook}
        showHeader={showHeader}
        interactionEnabled={Boolean(current)}
      />
      {active ? (
        <PerpDepthBookBridge
          instrument={instrument}
          onDisplay={handleDisplay}
        />
      ) : null}
    </>
  );
}

function PerpWorkspaceDepthChart({
  active,
  instrument,
  visible,
  showHeader,
}: {
  active: boolean;
  instrument: IActiveTradeInstrument;
  visible: boolean;
  showHeader?: boolean;
}) {
  const [{ desktopOrderBookCollapsed }] = useTradeRouteViewStateAtom();
  const [display, setDisplay] = useState<{
    snapshot: IDepthBook;
    pausedReceiptSequence?: number;
    awaitingFreshBook?: boolean;
    recoveryFailed?: boolean;
  }>();
  useLayoutEffect(() => {
    if (!active) {
      const pausedReceiptSequence = getPerpsL2BookReceiptSequence();
      setDisplay((previous) =>
        previous?.snapshot.book
          ? {
              snapshot: previous.snapshot,
              pausedReceiptSequence,
              awaitingFreshBook: true,
            }
          : previous,
      );
    }
  }, [active]);
  const handleDisplay = useCallback((snapshot: IDepthBook) => {
    setDisplay((previous) => {
      if (previous?.awaitingFreshBook) {
        if (snapshot.status !== 'ready' && snapshot.status !== 'empty') {
          if (
            !previous.recoveryFailed &&
            (snapshot.independentFailed || snapshot.status === 'error')
          ) {
            return { ...previous, recoveryFailed: true };
          }
          return previous;
        }
      }
      return previous?.snapshot === snapshot && !previous.awaitingFreshBook
        ? previous
        : { snapshot, pausedReceiptSequence: previous?.pausedReceiptSequence };
    });
  }, []);

  const snapshot = display?.snapshot;
  const awaitingFreshBook = display?.awaitingFreshBook;
  const recoveryStatus = display?.recoveryFailed ? 'error' : 'stale';
  const depthBook: IDepthBook | undefined =
    snapshot && active && awaitingFreshBook
      ? { ...snapshot, status: recoveryStatus }
      : snapshot;

  return (
    <>
      {visible && depthBook ? (
        <PerpDepthChartView
          instrument={instrument}
          depthBook={depthBook}
          showHeader={showHeader}
          interactionEnabled={active && !awaitingFreshBook}
        />
      ) : null}
      {active ? (
        <PerpDepthBookBridge
          instrument={instrument}
          onDisplay={handleDisplay}
          preferShared={visible && desktopOrderBookCollapsed}
          pausedReceiptSequence={display?.pausedReceiptSequence}
        />
      ) : null}
    </>
  );
}

function isPerpWorkspaceCoveredByModal() {
  const state = rootNavigationRef.current?.getRootState();
  if (!state) return false;
  const mainIndex = state.routes.findIndex(
    ({ name }) => name === ERootRoutes.Main,
  );
  if (mainIndex < 0 || mainIndex >= state.index) return false;
  const tabState = state.routes[mainIndex]?.state;
  const tab = tabState?.routes[tabState.index ?? 0];
  const perpStack = tab?.state;
  return (
    tab?.name === ETabRoutes.Perp &&
    perpStack?.routes[perpStack.index ?? 0]?.name === ETabRoutes.Perp &&
    state.routes
      .slice(mainIndex + 1, state.index + 1)
      .every(
        ({ name }) =>
          name === ERootRoutes.Modal || name === ERootRoutes.iOSFullScreen,
      )
  );
}

function PerpDepthChartForActiveInstrument({
  entry,
  visible,
  showHeader,
  pagerPreview,
}: Pick<IPerpOrderBookProps, 'entry'> & {
  visible: boolean;
  showHeader?: boolean;
  pagerPreview?: boolean;
}) {
  const [instrument] = useActiveTradeInstrumentAtom();
  const foreground = usePerpMarketForeground();
  const isWorkspace = entry === 'perpTab' && !platformEnv.isNative;
  const subscribe = useCallback(
    (onChange: () => void) => {
      const unsubscribe = isWorkspace
        ? rootNavigationRef.current?.addListener('state', onChange)
        : undefined;
      return () => unsubscribe?.();
    },
    [isWorkspace],
  );
  const getCoveredByModal = useCallback(
    () => isWorkspace && isPerpWorkspaceCoveredByModal(),
    [isWorkspace],
  );
  const coveredByModal = useSyncExternalStore(
    subscribe,
    getCoveredByModal,
    getCoveredByModal,
  );
  const marketKey = `${instrument.mode}:${instrument.coin}`;
  const active = usePerpDepthSubscriptionActive(
    marketKey,
    visible,
    foreground && !coveredByModal,
  );
  if (isWorkspace) {
    return active || (visible && coveredByModal) ? (
      <PerpWorkspaceDepthChart
        active={active}
        instrument={instrument}
        visible={visible}
        showHeader={showHeader}
        key={marketKey}
      />
    ) : null;
  }
  if (pagerPreview) {
    return (
      <PerpPagerDepthChart
        key={marketKey}
        active={active}
        visible={visible}
        instrument={instrument}
        entry={entry}
        showHeader={showHeader}
      />
    );
  }
  return active ? (
    <PerpDepthChartContent
      entry={entry}
      instrument={instrument}
      visible={visible}
      showHeader={showHeader}
      key={marketKey}
    />
  ) : null;
}

function isSameVisualBookTarget(
  previous: IL2BookData | null,
  next: IL2BookData,
) {
  return (
    previous?.coin === next.coin &&
    previous.nSigFigs === next.nSigFigs &&
    previous.mantissa === next.mantissa
  );
}

export function usePublishVisualL2BookSnapshot({
  book,
  enabled,
  paused,
  onPublish,
}: {
  book: IL2BookData | null;
  enabled: boolean;
  // Hold the last published book while the screen cannot be seen; the latest
  // one is published as soon as it can be seen again.
  paused: boolean;
  onPublish: (book: IL2BookData | null) => void;
}) {
  const visualBookRef = useRef<IL2BookData | null>(book);
  const pendingBookRef = useRef<IL2BookData | null>(null);
  const lastPublishedAtRef = useRef<number | undefined>(undefined);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const publishBook = useCallback(
    (nextBook: IL2BookData | null, publishedAt: number) => {
      pendingBookRef.current = null;
      visualBookRef.current = nextBook;
      lastPublishedAtRef.current = nextBook ? publishedAt : undefined;
      onPublish(nextBook);
    },
    [onPublish],
  );

  useEffect(() => {
    if (!enabled) {
      clearTimer();
      publishBook(book, Date.now());
      return undefined;
    }

    if (paused) {
      clearTimer();
      pendingBookRef.current = book;
      return undefined;
    }

    if (!book) {
      clearTimer();
      publishBook(null, Date.now());
      return undefined;
    }

    const currentVisualBook = visualBookRef.current;
    const shouldPublishImmediately =
      !currentVisualBook ||
      !isSameVisualBookTarget(currentVisualBook, book) ||
      (currentVisualBook.isCachedSnapshot && !book.isCachedSnapshot) ||
      Boolean(currentVisualBook.bids.length) !== Boolean(book.bids.length) ||
      Boolean(currentVisualBook.asks.length) !== Boolean(book.asks.length);
    const now = Date.now();
    const delayMs = shouldPublishImmediately
      ? 0
      : getPerpsOrderBookVisualSnapshotDelayMs({
          frameMs: PERPS_ORDER_BOOK_MOBILE_VISUAL_FRAME_MS,
          lastPublishedAt: lastPublishedAtRef.current,
          now,
        });

    pendingBookRef.current = book;

    if (delayMs === 0) {
      clearTimer();
      publishBook(book, now);
      return undefined;
    }

    if (!timerRef.current) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        const pendingBook = pendingBookRef.current;
        if (
          pendingBook &&
          isSameVisualBookTarget(pendingBook, book) &&
          isSameVisualBookTarget(visualBookRef.current, book)
        ) {
          publishBook(pendingBook, Date.now());
        } else {
          pendingBookRef.current = null;
        }
      }, delayMs);
    }

    return undefined;
  }, [book, clearTimer, enabled, paused, publishBook]);

  useEffect(() => clearTimer, [clearTimer]);
}

function PerpOrderBookDataBridge({
  enableVisualSnapshot,
  pauseVisualSnapshot,
  onInteractiveChange,
  onVisualBookChange,
  subscriptionOptions,
}: {
  enableVisualSnapshot: boolean;
  pauseVisualSnapshot: boolean;
  onInteractiveChange: (isInteractive: boolean) => void;
  onVisualBookChange: (book: IL2BookData | null) => void;
  subscriptionOptions: IL2BookOptions;
}) {
  const { l2Book, hasOrderBook, isOrderBookInteractive } =
    useL2Book(subscriptionOptions);
  const isInteractive =
    hasOrderBook && Boolean(l2Book) && isOrderBookInteractive;

  usePublishVisualL2BookSnapshot({
    book: l2Book,
    enabled: enableVisualSnapshot,
    paused: pauseVisualSnapshot,
    onPublish: onVisualBookChange,
  });

  useEffect(() => {
    onInteractiveChange(isInteractive);
  }, [isInteractive, onInteractiveChange]);

  useEffect(() => {
    if (isInteractive && l2Book) {
      markPerpsColdStartPerfOnce('ui_order_book_ready', {
        coin: l2Book.coin,
        bidLevels: l2Book.bids.length,
        askLevels: l2Book.asks.length,
      });
    }
  }, [
    isInteractive,
    l2Book,
    l2Book?.asks.length,
    l2Book?.bids.length,
    l2Book?.coin,
  ]);

  return null;
}
const PerpOrderBookDataBridgeMemo = memo(PerpOrderBookDataBridge);

function PerpOrderBookSummary({
  book,
  tickOption,
  priceDecimals,
  sizeDecimals,
}: {
  book: IL2BookData;
  tickOption: ITickParam | undefined;
  priceDecimals: number;
  sizeDecimals: number;
}) {
  const data = useAggregatedBook(
    'mobileHorizontal',
    book.bids,
    book.asks,
    ORDER_BOOK_HORIZONTAL_DEFAULT_LEVELS,
    tickOption,
    priceDecimals,
    sizeDecimals,
  );
  return (
    <OrderBookSideRatio
      bidDepth={new BigNumber(data.bids.at(-1)?.cumSize ?? 0)}
      askDepth={new BigNumber(data.asks.at(-1)?.cumSize ?? 0)}
      size="summary"
    />
  );
}

type IPerpOrderBookProps = {
  depthChart?: boolean;
  depthChartVisible?: boolean;
  depthChartPagerPreview?: boolean;
  visualUpdatesEnabled?: boolean;
  depthChartShowHeader?: boolean;
  entry?: 'perpTab' | 'perpMobileMarket';
  backgroundColor?: IColorTokens;
  summaryMode?: 'live' | 'paused';
  readOnly?: boolean;
  maxLevelsPerSide?: number;
  horizontalMaxLevelsPerSide?: number;
  initialOrderBookHeight?: number;
};

export function PerpOrderBook({
  depthChart,
  depthChartVisible = true,
  depthChartShowHeader,
  depthChartPagerPreview,
  ...props
}: IPerpOrderBookProps) {
  return depthChart ? (
    <PerpDepthChartForActiveInstrument
      entry={props.entry}
      visible={depthChartVisible}
      pagerPreview={depthChartPagerPreview}
      showHeader={depthChartShowHeader}
    />
  ) : (
    <PerpOrderBookLadder {...props} />
  );
}

function PerpOrderBookLadder({
  entry,
  maxLevelsPerSide: propMaxLevelsPerSide,
  horizontalMaxLevelsPerSide = ORDER_BOOK_HORIZONTAL_DEFAULT_LEVELS,
  initialOrderBookHeight,
  backgroundColor = '$bgApp',
  summaryMode,
  readOnly = false,
  visualUpdatesEnabled = true,
}: Omit<
  IPerpOrderBookProps,
  | 'depthChart'
  | 'depthChartVisible'
  | 'depthChartShowHeader'
  | 'depthChartPagerPreview'
>) {
  const { gtMd } = useMedia();
  const isMobileLayout = platformEnv.isNative || !gtMd;
  const [mobileDisplayMode, setMobileDisplayMode] =
    useState<IOrderBookDisplayMode>('both');
  // Let the Android pager measure the horizontal book at its intrinsic height.
  const orderBookFlex = Platform.select({
    android: isMobileLayout && entry === 'perpMobileMarket' ? undefined : 1,
    default: 1,
  });
  const actionsRef = useHyperliquidActions();
  const l2BookSnapshotRequestKeyRef = useRef<string | undefined>(undefined);
  const layoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  const renderStateSignatureRef = useRef<string | undefined>(undefined);
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [tickReferencePrice] = useOrderBookTickPriceAtom();
  const [formData] = useTradingFormAtom();
  const [orderBookTickOptions] = useEffectiveOrderBookTickOptionsAtom();
  const [l2BookColdCache] = usePerpsL2BookColdCacheAtom();
  const [shouldShowEnableTradingButton] =
    usePerpsShouldShowEnableTradingButtonAtom();
  const {
    isLiveStatusPending,
    perpsAccountStatus,
    shouldShowConnectWalletPrompt: shouldCompactOrderBookForConnectWallet,
  } = usePerpsAccountDisplayState();
  const [{ perpConfigCommon }] = usePerpsCommonConfigPersistAtom();
  const shouldCompactOrderBookForFirstDeposit = Boolean(
    !perpConfigCommon?.ipDisablePerp &&
    shouldShowPerpsFirstDepositPrompt({
      status: perpsAccountStatus,
      isLiveStatusPending,
      isPerpActionDisabled: Boolean(perpConfigCommon?.disablePerpActionPerp),
    }),
  );

  const l2SubscriptionOptions = useMemo(() => {
    const coin = activeTradeInstrument.coin;
    if (!coin) {
      return { nSigFigs: null, mantissa: undefined };
    }
    const stored = getPerpsOrderBookTickOptionWithCache({
      coin,
      options: orderBookTickOptions,
    });
    const nSigFigs = stored?.nSigFigs ?? null;
    const mantissa =
      stored?.mantissa === undefined ? undefined : stored.mantissa;
    return { nSigFigs, mantissa };
  }, [activeTradeInstrument.coin, orderBookTickOptions]);
  const hasInitializedTickOption = useMemo(
    () =>
      Boolean(
        getPerpsOrderBookTickOptionWithCache({
          coin: activeTradeInstrument.coin,
          options: orderBookTickOptions,
        }),
      ),
    [activeTradeInstrument.coin, orderBookTickOptions],
  );

  const enableVisualSnapshot = isMobileLayout;
  const isForeground = usePerpNativeMarketForeground();
  const [renderL2Book, setRenderL2Book] = useState<IL2BookData | null>(null);
  const [isOrderBookInteractive, setIsOrderBookInteractive] = useState(false);
  const initialCachedL2Book = useMemo(() => {
    const coin = activeTradeInstrument.coin;
    if (!coin) {
      return null;
    }
    const options = {
      nSigFigs: l2SubscriptionOptions.nSigFigs,
      mantissa: l2SubscriptionOptions.mantissa,
    };
    const coldCachedBook = getFreshL2BookSnapshotFromColdCache({
      coin,
      options,
      cache: l2BookColdCache,
    });
    const globalColdCachedBook =
      coldCachedBook ??
      getFreshL2BookSnapshotFromColdCache({
        coin,
        options,
        cache: getPerpsL2BookColdCacheGlobalSnapshot(),
      });
    return normalizeL2BookData({
      expectedCoin: coin,
      bookData:
        globalColdCachedBook ??
        getFreshL2BookSnapshotFromSwr({
          coin,
          options,
        }),
    });
  }, [
    activeTradeInstrument.coin,
    l2BookColdCache,
    l2SubscriptionOptions.mantissa,
    l2SubscriptionOptions.nSigFigs,
  ]);
  const activeRenderL2Book = isL2BookForTarget(
    renderL2Book,
    activeTradeInstrument.coin,
    l2SubscriptionOptions,
  )
    ? renderL2Book
    : null;
  const candidateL2Book = activeRenderL2Book ?? initialCachedL2Book;
  // A previous snapshot can have the right subscription parameters but
  // represent a different step at the prices it actually contains.
  const matchesPriceBand =
    !tickReferencePrice ||
    tickReferencePrice ===
      getOrderBookTickPriceBand(
        tickReferencePrice,
        candidateL2Book?.bids[0]?.px,
        candidateL2Book?.asks[0]?.px,
      );
  const visibleL2Book =
    hasInitializedTickOption && matchesPriceBand ? candidateL2Book : null;
  const hasRenderOrderBook = Boolean(visibleL2Book);

  const handleVisualBookChange = useCallback((book: IL2BookData | null) => {
    setRenderL2Book((prevBook) => (prevBook === book ? prevBook : book));
  }, []);

  const handleOrderBookInteractiveChange = useCallback(
    (nextIsInteractive: boolean) => {
      setIsOrderBookInteractive((prevIsInteractive) =>
        prevIsInteractive === nextIsInteractive
          ? prevIsInteractive
          : nextIsInteractive,
      );
    },
    [],
  );

  // Do NOT reset renderL2Book/isOrderBookInteractive on coin/options change:
  // the bridge only re-reports isInteractive on a boolean flip, so a reset
  // landing after a `true` report leaves it stuck out of sync. Render-time gates
  // (activeRenderL2Book target filter + freshness checks) already cover staleness.

  useEffect(() => {
    const coin = activeTradeInstrument.coin;
    if (!coin) {
      return;
    }
    let cancelled = false;
    const getRequestOptions = async () => {
      const cachedStored = getPerpsOrderBookTickOptionWithCache({
        coin,
        options: orderBookTickOptions,
      });
      if (cachedStored) {
        return {
          nSigFigs: cachedStored.nSigFigs ?? null,
          mantissa:
            cachedStored.mantissa === undefined
              ? undefined
              : cachedStored.mantissa,
        };
      }
      const storedOptions =
        await backgroundApiProxy.simpleDb.perp.getOrderBookTickOptions();
      const stored = storedOptions[coin];
      if (!stored) {
        return l2SubscriptionOptions;
      }
      markPerpsColdStartPerfOnce('ui_l2_book_persisted_tick_loaded_first', {
        coin,
        nSigFigs: stored.nSigFigs,
        mantissa: stored.mantissa,
      });
      return {
        nSigFigs: stored.nSigFigs ?? null,
        mantissa: stored.mantissa === undefined ? undefined : stored.mantissa,
      };
    };
    const applyBook = (
      book: Awaited<
        ReturnType<
          typeof backgroundApiProxy.serviceHyperliquid.getL2BookSnapshotCache
        >
      >,
    ) => {
      if (cancelled || !book) {
        return;
      }
      void actionsRef.current.updateL2Book(book);
    };

    void (async () => {
      const requestOptions = await getRequestOptions();
      const requestKey = [
        activeTradeInstrument.mode,
        coin,
        requestOptions.nSigFigs ?? '',
        requestOptions.mantissa ?? '',
      ].join(':');
      if (cancelled || l2BookSnapshotRequestKeyRef.current === requestKey) {
        return;
      }
      l2BookSnapshotRequestKeyRef.current = requestKey;
      tracePerpsMobileLayout('orderBook.cache.request', {
        entry,
        mode: activeTradeInstrument.mode,
        coin,
        nSigFigs: requestOptions.nSigFigs,
        mantissa: requestOptions.mantissa,
      });
      try {
        const book =
          await backgroundApiProxy.serviceHyperliquid.getL2BookSnapshotCache({
            coin,
            nSigFigs: requestOptions.nSigFigs,
            mantissa: requestOptions.mantissa,
          });
        applyBook(book);
        tracePerpsMobileLayout('orderBook.cache.result', {
          entry,
          mode: activeTradeInstrument.mode,
          coin,
          hasBook: Boolean(book),
          bookCoin: book?.coin,
          bidLevels: book?.levels?.[0]?.length ?? 0,
          askLevels: book?.levels?.[1]?.length ?? 0,
        });
        if (book) {
          markPerpsColdStartPerfOnce('ui_l2_book_cache_applied_first', {
            coin: book.coin,
            bidLevels: book.levels?.[0]?.length ?? 0,
            askLevels: book.levels?.[1]?.length ?? 0,
          });
        }
      } catch (error) {
        markPerpsColdStartPerfOnce('ui_l2_book_cache_error_first');
        defaultLogger.perp.hyperliquid.cacheSnapshotError({
          type: 'l2_book_ui_cache',
          error,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    actionsRef,
    activeTradeInstrument.coin,
    activeTradeInstrument.mode,
    entry,
    orderBookTickOptions,
    l2SubscriptionOptions,
  ]);

  const activeSizeDecimals =
    activeTradeInstrument.mode === 'spot'
      ? activeTradeInstrument.universe?.baseSzDecimals
      : activeTradeInstrument.universe?.szDecimals;
  const tickOptionsData = useTickOptions({
    symbol: activeTradeInstrument.coin,
    bids: candidateL2Book?.bids ?? [],
    asks: candidateL2Book?.asks ?? [],
    referencePrice: tickReferencePrice,
    szDecimals: activeSizeDecimals,
    isSpot: activeTradeInstrument.mode === 'spot',
  });
  const {
    tickOptions,
    selectedTickOption,
    setSelectedTickOption,
    priceDecimals,
    sizeDecimals,
  } = tickOptionsData;

  const handleTickOptionChange = useCallback(
    (option: ITickParam) => {
      setSelectedTickOption(option);
    },
    [setSelectedTickOption],
  );

  const handlePriceSelect = useCallback(
    (price: string) => {
      if (readOnly) return;
      if (
        !isPerpsL2BookInteractive({
          bookTime: visibleL2Book?.time,
          bookReceivedAt: visibleL2Book?.localReceivedAt,
          isCachedSnapshot: visibleL2Book?.isCachedSnapshot,
        })
      ) {
        return;
      }

      const updates: Partial<ITradingFormData> = {
        price,
      };

      if (formData.type !== 'limit') {
        updates.type = 'limit';
      }

      actionsRef.current.updateTradingForm(updates);
    },
    [
      actionsRef,
      readOnly,
      formData.type,
      visibleL2Book?.localReceivedAt,
      visibleL2Book?.isCachedSnapshot,
      visibleL2Book?.time,
    ],
  );
  const handleLevelSelect = useCallback(
    (selection: IOrderBookSelection) => {
      handlePriceSelect(selection.price);
    },
    [handlePriceSelect],
  );
  const handleMidPriceSelect = useCallback(
    (price: string) => {
      const sizeDecimalsForPrice = activeSizeDecimals ?? 2;
      const formattedPrice =
        activeTradeInstrument.mode === 'spot'
          ? formatSpotPriceToValid(price, sizeDecimalsForPrice)
          : formatPriceToSignificantDigits(price, sizeDecimalsForPrice);
      if (formattedPrice !== '0') {
        handlePriceSelect(formattedPrice);
      }
    },
    [activeSizeDecimals, activeTradeInstrument.mode, handlePriceSelect],
  );
  const isVisibleOrderBookInteractive = useMemo(
    () =>
      isOrderBookInteractive &&
      isPerpsL2BookInteractive({
        bookTime: visibleL2Book?.time,
        bookReceivedAt: visibleL2Book?.localReceivedAt,
        isCachedSnapshot: visibleL2Book?.isCachedSnapshot,
      }),
    [
      isOrderBookInteractive,
      visibleL2Book?.isCachedSnapshot,
      visibleL2Book?.localReceivedAt,
      visibleL2Book?.time,
    ],
  );

  const mobileMaxLevelsPerSide = useMemo(() => {
    // Spot settles on its own level count, and the perps account flags read
    // true until the account address resolves, so checking them first made every
    // spot cold start render 7 levels and then collapse the first-screen grid.
    if (activeTradeInstrument.mode === 'spot') {
      if (formData.orderMode === 'scale') return 7;
      if (formData.orderMode === 'twap') return 5;
      return MOBILE_SPOT_MAX_LEVELS_PER_SIDE;
    }
    if (shouldCompactOrderBookForFirstDeposit) return 5;
    if (shouldShowEnableTradingButton) {
      return shouldCompactOrderBookForConnectWallet ? 6 : 7;
    }
    if (formData.orderMode === 'twap') return 6;
    if (formData.orderMode === 'scale') return 8;
    if (formData.hasTpsl) return 9;
    return 7;
  }, [
    activeTradeInstrument.mode,
    formData.hasTpsl,
    formData.orderMode,
    shouldCompactOrderBookForConnectWallet,
    shouldCompactOrderBookForFirstDeposit,
    shouldShowEnableTradingButton,
  ]);

  const desktopMaxLevelsPerSide = useMemo(
    () => propMaxLevelsPerSide ?? 18,
    [propMaxLevelsPerSide],
  );

  const handleTraceLayout = useCallback(
    (name: string, event: LayoutChangeEvent) => {
      if (!isMobileLayout) {
        return;
      }
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (
        isPerpsMobileLayoutTraceRectChanged(layoutRectsRef.current[name], rect)
      ) {
        tracePerpsMobileLayout(`orderBook.${name}.layout`, {
          rect,
          entry: entry ?? 'perpTab',
          coin: activeTradeInstrument.coin,
          mode: activeTradeInstrument.mode,
          hasOrderBook: hasRenderOrderBook,
          mobileMaxLevelsPerSide,
          shouldShowEnableTradingButton,
        });
        layoutRectsRef.current[name] = rect;
      }
    },
    [
      activeTradeInstrument.coin,
      activeTradeInstrument.mode,
      entry,
      isMobileLayout,
      hasRenderOrderBook,
      mobileMaxLevelsPerSide,
      shouldShowEnableTradingButton,
    ],
  );

  useEffect(() => {
    if (!isMobileLayout) {
      return;
    }
    const signature = [
      entry ?? 'perpTab',
      activeTradeInstrument.mode,
      activeTradeInstrument.coin,
      hasRenderOrderBook ? 'book' : 'loading',
      visibleL2Book?.coin ?? '',
      visibleL2Book?.bids.length ?? 0,
      visibleL2Book?.asks.length ?? 0,
      candidateL2Book?.coin ?? '',
      candidateL2Book?.bids.length ?? 0,
      candidateL2Book?.asks.length ?? 0,
      hasInitializedTickOption ? 'tickReady' : 'tickPending',
      shouldShowEnableTradingButton ? 'enableTrading' : 'trade',
      formData.hasTpsl ? 'tpsl' : 'noTpsl',
      mobileMaxLevelsPerSide,
    ].join('|');
    if (renderStateSignatureRef.current === signature) {
      return;
    }
    renderStateSignatureRef.current = signature;
    tracePerpsMobileLayout('orderBook.render.state', {
      entry: entry ?? 'perpTab',
      coin: activeTradeInstrument.coin,
      mode: activeTradeInstrument.mode,
      hasOrderBook: hasRenderOrderBook,
      bookCoin: visibleL2Book?.coin,
      bidLevels: visibleL2Book?.bids.length ?? 0,
      askLevels: visibleL2Book?.asks.length ?? 0,
      mobileMaxLevelsPerSide,
      shouldShowEnableTradingButton,
      hasTpsl: formData.hasTpsl,
    });
  }, [
    activeTradeInstrument.coin,
    activeTradeInstrument.mode,
    candidateL2Book?.asks.length,
    candidateL2Book?.bids.length,
    candidateL2Book?.coin,
    entry,
    formData.hasTpsl,
    isMobileLayout,
    hasInitializedTickOption,
    hasRenderOrderBook,
    visibleL2Book?.asks.length,
    visibleL2Book?.bids.length,
    visibleL2Book?.coin,
    mobileMaxLevelsPerSide,
    shouldShowEnableTradingButton,
  ]);

  const mobileOrderBook = useMemo(() => {
    if (!hasRenderOrderBook || !visibleL2Book) return null;
    if (!isMobileLayout) return null;
    if (entry !== 'perpMobileMarket') return null;
    return (
      <OrderBook
        horizontal
        symbol={visibleL2Book.coin}
        bids={visibleL2Book.bids}
        asks={visibleL2Book.asks}
        maxLevelsPerSide={horizontalMaxLevelsPerSide}
        selectedTickOption={selectedTickOption}
        onTickOptionChange={handleTickOptionChange}
        tickOptions={tickOptions}
        showTickSelector
        priceDecimals={priceDecimals}
        sizeDecimals={sizeDecimals}
        onSelectLevel={
          isVisibleOrderBookInteractive ? handleLevelSelect : undefined
        }
        loadingNode={
          <DefaultLoadingNode
            variant="mobileHorizontal"
            maxLevelsPerSide={horizontalMaxLevelsPerSide}
          />
        }
        style={{
          paddingLeft: 16,
          paddingRight: 16,
          paddingTop: 8,
          paddingBottom: 8,
        }}
        variant="mobileHorizontal"
      />
    );
  }, [
    entry,
    horizontalMaxLevelsPerSide,
    isMobileLayout,
    handleTickOptionChange,
    visibleL2Book,
    handleLevelSelect,
    selectedTickOption,
    hasRenderOrderBook,
    isVisibleOrderBookInteractive,
    tickOptions,
    priceDecimals,
    sizeDecimals,
  ]);

  const dataBridge = (
    <PerpOrderBookDataBridgeMemo
      enableVisualSnapshot={enableVisualSnapshot}
      pauseVisualSnapshot={!isForeground || !visualUpdatesEnabled}
      onInteractiveChange={handleOrderBookInteractiveChange}
      onVisualBookChange={handleVisualBookChange}
      subscriptionOptions={l2SubscriptionOptions}
    />
  );

  if (summaryMode) {
    return (
      <>
        {summaryMode === 'live' ? dataBridge : null}
        {hasRenderOrderBook && visibleL2Book ? (
          <PerpOrderBookSummary
            book={visibleL2Book}
            tickOption={selectedTickOption}
            priceDecimals={priceDecimals}
            sizeDecimals={sizeDecimals}
          />
        ) : (
          <Skeleton height={ORDER_BOOK_SUMMARY_HEIGHT} width="100%" />
        )}
      </>
    );
  }

  if (isMobileLayout && entry !== 'perpMobileMarket') {
    const isLoading = !hasRenderOrderBook || !visibleL2Book;
    return (
      <>
        {dataBridge}
        <PerpOrderBookMobileVerticalShell
          backgroundColor={backgroundColor}
          header={
            <PerpsCensusProfiler id="orderBook.header">
              <MobileHeaderMemo />
            </PerpsCensusProfiler>
          }
          isLoading={isLoading}
          onLayout={(event) =>
            handleTraceLayout(
              isLoading ? 'mobileVerticalLoading' : 'mobileVerticalReady',
              event,
            )
          }
          loadingBody={
            // Same wrapper as the ready body, so switching between the two
            // keeps the OrderBookMobile instance instead of remounting it.
            <PerpsCensusProfiler id="orderBook.ladderBody">
              <OrderBookMobile
                displayMode={mobileDisplayMode}
                onDisplayModeChange={setMobileDisplayMode}
                symbol={activeTradeInstrument.coin}
                bids={[]}
                asks={[]}
                maxLevelsPerSide={mobileMaxLevelsPerSide}
                selectedTickOption={selectedTickOption}
                onTickOptionChange={handleTickOptionChange}
                tickOptions={tickOptions}
                showTickSelector
                priceDecimals={priceDecimals}
                sizeDecimals={sizeDecimals}
                onSelectLevel={undefined}
                variant="mobileVertical"
              />
            </PerpsCensusProfiler>
          }
          readyBody={
            visibleL2Book ? (
              <PerpsCensusProfiler id="orderBook.ladderBody">
                <OrderBookMobile
                  displayMode={mobileDisplayMode}
                  onDisplayModeChange={setMobileDisplayMode}
                  symbol={visibleL2Book.coin}
                  bids={visibleL2Book.bids}
                  asks={visibleL2Book.asks}
                  maxLevelsPerSide={mobileMaxLevelsPerSide}
                  selectedTickOption={selectedTickOption}
                  onTickOptionChange={handleTickOptionChange}
                  tickOptions={tickOptions}
                  showTickSelector
                  priceDecimals={priceDecimals}
                  sizeDecimals={sizeDecimals}
                  onSelectLevel={
                    isVisibleOrderBookInteractive
                      ? handleLevelSelect
                      : undefined
                  }
                  onSelectMidPrice={
                    isVisibleOrderBookInteractive
                      ? handleMidPriceSelect
                      : undefined
                  }
                  variant="mobileVertical"
                />
              </PerpsCensusProfiler>
            ) : null
          }
        />
      </>
    );
  }

  if ((!hasRenderOrderBook || !visibleL2Book) && isMobileLayout) {
    return (
      <>
        {dataBridge}
        <YStack
          flex={orderBookFlex}
          bg={backgroundColor}
          onLayout={(event) =>
            handleTraceLayout('mobileHorizontalLoading', event)
          }
        >
          <OrderBook
            horizontal
            symbol={activeTradeInstrument.coin}
            bids={[]}
            asks={[]}
            maxLevelsPerSide={horizontalMaxLevelsPerSide}
            selectedTickOption={selectedTickOption}
            onTickOptionChange={handleTickOptionChange}
            tickOptions={tickOptions}
            showTickSelector
            priceDecimals={priceDecimals}
            sizeDecimals={sizeDecimals}
            onSelectLevel={undefined}
            loadingNode={
              <DefaultLoadingNode
                variant="mobileHorizontal"
                maxLevelsPerSide={horizontalMaxLevelsPerSide}
              />
            }
            variant="mobileHorizontal"
          />
        </YStack>
      </>
    );
  }

  const desktopOrderBookData: Pick<IL2BookData, 'coin' | 'bids' | 'asks'> =
    hasRenderOrderBook && visibleL2Book
      ? visibleL2Book
      : {
          coin: activeTradeInstrument.coin,
          bids: [],
          asks: [],
        };

  const content = (
    <YStack
      flex={orderBookFlex}
      bg={backgroundColor}
      onLayout={(event) => handleTraceLayout('rootReady', event)}
    >
      {!isMobileLayout ? (
        <OrderBook
          symbol={desktopOrderBookData.coin}
          horizontal={false}
          bids={desktopOrderBookData.bids}
          asks={desktopOrderBookData.asks}
          maxLevelsPerSide={desktopMaxLevelsPerSide}
          initialContainerHeight={initialOrderBookHeight}
          selectedTickOption={selectedTickOption}
          onTickOptionChange={handleTickOptionChange}
          tickOptions={tickOptions}
          showTickSelector
          priceDecimals={priceDecimals}
          sizeDecimals={sizeDecimals}
          onSelectLevel={
            isVisibleOrderBookInteractive ? handleLevelSelect : undefined
          }
          variant="web"
        />
      ) : (
        mobileOrderBook
      )}
    </YStack>
  );
  return (
    <>
      {dataBridge}
      <DebugRenderTracker name="PerpOrderBook" position="top-left">
        {content}
      </DebugRenderTracker>
    </>
  );
}
