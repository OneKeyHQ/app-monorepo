import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ComponentProps } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused, useRoute } from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  Button,
  Divider,
  Icon,
  NavBackButton,
  NavCloseButton,
  Page,
  ScrollView,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useInPageDialog,
  useIsModalPage,
  useTabSceneWindow,
  useTheme,
} from '@onekeyhq/components';
import { useInPageBackHandler } from '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageBackHandler';
import { useInPageTabBarSpace } from '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageTabBarSpace';
import { RollingNumberText } from '@onekeyhq/kit/src/components/RollingNumberText';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  useActiveTradeInstrumentAtom,
  useTradingLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { perpsActivePositionAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { isTradeInstrumentLoaded } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/instrumentSwitch';
import {
  getPerpsTradingUiMode,
  isPerpsSimpleModeAvailable,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  perpsCustomSettingsAtom,
  usePerpsActiveAccountAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import {
  formatPerpsCompactUsd,
  normalizePerpsAccountAddress,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';

import { MARKET_SIMPLE_CHART_RANGE_LABEL_IDS } from '../../Market/MarketDetailV2/layouts/components/marketSimpleChartConstants';
import { PerpMarketIntroContent } from '../components/MarketDetail/PerpMarketIntroContent';
import { showClosePositionDialog } from '../components/OrderInfoPanel/ClosePositionModal';
import { PerpActionButton } from '../components/PerpActionButton';
import { SimpleMarketChart } from '../components/Simple/SimpleMarketChart';
import { SimpleMarketHeader } from '../components/Simple/SimpleMarketHeader';
import { SimpleMarketPortfolio } from '../components/Simple/SimpleMarketPortfolio';
import { SimpleOrderBook } from '../components/Simple/SimpleOrderBook';
import { SimpleSideLabel } from '../components/Simple/SimpleSideLabel';
import { simplePerpsCardStyle } from '../components/Simple/simpleStyles';
import { SimpleTradeHistory } from '../components/Simple/SimpleTradeHistory';
import { SimpleValue } from '../components/Simple/SimpleValue';
import { FavoriteButton } from '../components/TokenSelector/PerpTokenSelectorRow';
import { usePerpsAccountScopedPositionsState } from '../hooks/usePerpsAccountScopedActivePositions';
import {
  usePerpsAccountScopedCacheAddress,
  usePerpsAccountSelectionState,
} from '../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsAssetCtx } from '../hooks/usePerpsAssetCtx';
import { useSimpleMarketFocus } from '../hooks/useSimpleMarketFocus';
import { useTradingPrice } from '../hooks/useTradingPrice';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import { PerpSimplePairContext } from '../PerpTabLayout/perpTabLayoutState';
import { isPerpsAccountAddressMatched } from '../utils/accountScopedData';
import { getSimpleChartDisplayPerformance } from '../utils/simpleChart';
import { simplePrice, simpleUsd } from '../utils/simpleDisplay';
import { getFundingRateTextColor } from '../utils/styleUtils';

import type { ISimpleChartPerformance } from '../utils/simpleChart';
import type { RouteProp } from '@react-navigation/native';
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';

const MemoSimpleMarketChart = memo(SimpleMarketChart);
const MemoSimpleMarketPortfolio = memo(SimpleMarketPortfolio);
const MemoSimpleOrderBook = memo(SimpleOrderBook);
const MemoSimpleTradeHistory = memo(SimpleTradeHistory);

// Keep scroll and quote updates local to their subscribers.
function createMarketStore<T>(initialValue: T) {
  let value = initialValue;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSnapshot: (nextValue: T) => {
      if (value === nextValue) return;
      value = nextValue;
      listeners.forEach((listener) => listener());
    },
  };
}

type IVisibilityStore = ReturnType<typeof createMarketStore<boolean>>;
type IHeaderQuote = Pick<
  ComponentProps<typeof SimpleMarketHeader>,
  'price' | 'changeLabel' | 'changeLoading' | 'changeColor'
>;
type IHeaderQuoteStore = ReturnType<typeof createMarketStore<IHeaderQuote>>;

function SimpleMarketScrollingHeader({
  visibility,
  quote,
  reducedMotion,
  ...props
}: Omit<
  ComponentProps<typeof SimpleMarketHeader>,
  'priceVisibility' | keyof IHeaderQuote
> & {
  visibility: IVisibilityStore;
  quote: IHeaderQuoteStore;
  reducedMotion: boolean;
}) {
  const visible = useSyncExternalStore(
    visibility.subscribe,
    visibility.getSnapshot,
    visibility.getSnapshot,
  );
  const headerQuote = useSyncExternalStore(
    quote.subscribe,
    quote.getSnapshot,
    quote.getSnapshot,
  );
  return (
    <SimpleMarketHeader
      {...props}
      {...headerQuote}
      priceVisibility={{ visible, reducedMotion }}
    />
  );
}

function SimpleMarketPositionStatus({
  position,
}: {
  position: IPerpsAssetPosition['position'];
}) {
  const intl = useIntl();
  const pnl = new BigNumber(position.unrealizedPnl);
  const pnlColor = pnl.gte(0) ? '$textSuccess' : '$textCritical';

  return (
    <XStack testID="perps-simple-position-status" alignItems="center" gap="$2">
      <XStack alignItems="center" gap="$1.5" flexShrink={1} minWidth={0}>
        <SizableText
          size="$bodyMd"
          color="$textSubdued"
          numberOfLines={1}
          flexShrink={0}
        >
          {intl.formatMessage({ id: ETranslations.label_position })}
        </SizableText>
        <SimpleSideLabel positionSize={position.szi} badge />
        <SizableText
          size="$bodyMdMedium"
          fontVariant={['tabular-nums']}
          numberOfLines={1}
          adjustsFontSizeToFit
          flexShrink={1}
        >
          {simpleUsd(position.positionValue)}
        </SizableText>
      </XStack>
      <SizableText
        size="$bodyMdMedium"
        color={pnl.isFinite() ? pnlColor : '$textSubdued'}
        fontVariant={['tabular-nums']}
        numberOfLines={1}
        adjustsFontSizeToFit
        flexShrink={1}
        minWidth={0}
        ml="auto"
      >
        {`${pnl.gt(0) ? '+' : ''}${simpleUsd(position.unrealizedPnl)}`}
      </SizableText>
    </XStack>
  );
}

const SimpleMarketInfo = memo(function SimpleMarketInfo({
  coin,
}: {
  coin: string;
}) {
  const intl = useIntl();
  const [infoExpanded, setInfoExpanded] = useState(false);
  return (
    <PerpMarketIntroContent
      key={`info-${coin}`}
      coin={coin}
      displayName={parseDexCoin(coin).displayName}
      infoRowLimit={infoExpanded ? undefined : 3}
      hideInfoHeader
      paddingX={0}
      paddingTop={0}
      paddingBottom={0}
      renderSections={({ info, introduction }) => (
        <YStack gap="$6">
          {info ? (
            <YStack gap="$3">
              <SizableText size="$headingLg">
                {intl.formatMessage({
                  id: ETranslations.perp_market_info_coin_info__title,
                })}
              </SizableText>
              <YStack
                {...simplePerpsCardStyle}
                borderRadius="$6"
                p="$5"
                gap="$3"
              >
                {info}
                <XStack
                  testID="perps-simple-info-expand"
                  alignItems="center"
                  gap="$1"
                  alignSelf="flex-start"
                  onPress={() => setInfoExpanded((value) => !value)}
                >
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {intl.formatMessage({
                      id: infoExpanded
                        ? ETranslations.global_collapse
                        : ETranslations.global_expand,
                    })}
                  </SizableText>
                  <Icon
                    name={
                      infoExpanded
                        ? 'ChevronTopSmallOutline'
                        : 'ChevronDownSmallOutline'
                    }
                    size="$4"
                    color="$iconSubdued"
                  />
                </XStack>
              </YStack>
            </YStack>
          ) : null}
          {introduction ? (
            <YStack gap="$3">
              <SizableText size="$headingLg">
                {intl.formatMessage({
                  id: ETranslations.perp_market_info_introduction__title,
                })}
              </SizableText>
              <YStack {...simplePerpsCardStyle} borderRadius="$6" p="$5">
                {introduction}
              </YStack>
            </YStack>
          ) : null}
        </YStack>
      )}
    />
  );
});

// Keeps the buttons from touching the tab bar that floats under them.
const TAB_BAR_GAP = 12;

const SimpleMarketFooter = memo(function SimpleMarketFooter({
  coin,
  currentPosition,
  positionAccountAddress,
  valid,
  submitting,
  simplePageBackground,
}: {
  coin: string;
  currentPosition: IPerpsAssetPosition | undefined;
  positionAccountAddress: string | undefined;
  valid: boolean;
  submitting: boolean;
  simplePageBackground: ComponentProps<typeof YStack>['bg'];
}) {
  const intl = useIntl();
  const [activeAccount] = usePerpsActiveAccountAtom();
  const navigation = useAppNavigation();
  const owner =
    positionAccountAddress &&
    activeAccount.accountAddress?.toLowerCase() ===
      positionAccountAddress.toLowerCase()
      ? positionAccountAddress
      : undefined;
  const isBesideList = useContext(PerpSimplePairContext)?.isBesideList;
  // The order page hides the tab bar while it slides in over this one, whose
  // buttons stay where they are.
  const tabBarSpace = useInPageTabBarSpace(true);
  const positionPending =
    !currentPosition && Boolean(activeAccount.accountAddress) && !owner;
  const order = (targetCoin: string, side: 'long' | 'short') =>
    navigation.push(EModalPerpRoutes.MobilePerpSimpleOrder, {
      coin: targetCoin,
      side,
    });
  return (
    <Page.Footer safeAreaBottomMode={isBesideList ? 'content' : 'container'}>
      <YStack bg={simplePageBackground}>
        <Divider />
        {currentPosition ? (
          <YStack
            testID="perps-simple-position-footer"
            px="$5"
            pt="$3.5"
            pb="$1"
          >
            <SimpleMarketPositionStatus position={currentPosition.position} />
          </YStack>
        ) : null}
        <XStack
          px="$5"
          pb={isBesideList ? tabBarSpace + TAB_BAR_GAP : '$5'}
          pt={currentPosition ? '$2.5' : '$5'}
          gap="$3"
        >
          {positionPending ? (
            <>
              <Skeleton flex={1} height={48} borderRadius="$full" />
              <Skeleton flex={1} height={48} borderRadius="$full" />
            </>
          ) : null}
          {currentPosition ? (
            <>
              <Button
                testID="perps-simple-close-position"
                flex={1}
                size="medium"
                minHeight={48}
                borderRadius="$full"
                variant="secondary"
                disabled={!owner || !valid || submitting}
                onPress={() => {
                  if (!owner) return;
                  showClosePositionDialog({
                    tradingUiMode: 'simple',
                    expectedAccountAddress: owner,
                    position: currentPosition.position,
                    type: 'market',
                    intl,
                  });
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.perp_position_close_short,
                })}
              </Button>
              <Button
                testID="perps-simple-add-position"
                flex={1}
                size="medium"
                minHeight={48}
                borderRadius="$full"
                variant="primary"
                disabled={!owner || !valid || submitting}
                onPress={() => {
                  if (owner)
                    navigation.push(EModalPerpRoutes.MobilePerpSimpleOrder, {
                      coin: currentPosition.position.coin,
                      side: new BigNumber(currentPosition.position.szi).gt(0)
                        ? 'long'
                        : 'short',
                      addPositionAccountAddress: owner,
                    });
                }}
              >
                {intl.formatMessage({
                  id: ETranslations.add_position__action,
                })}
              </Button>
            </>
          ) : null}
          {!currentPosition && !positionPending ? (
            <>
              <PerpActionButton
                testID="PerpSimpleMarket-3"
                flex={1}
                size="medium"
                minHeight={48}
                borderRadius="$full"
                variant="accent"
                disabled={submitting}
                onPress={() => order(coin, 'long')}
              >
                {intl.formatMessage({ id: ETranslations.perp_trade_long })}
              </PerpActionButton>
              <PerpActionButton
                testID="PerpSimpleMarket-4"
                flex={1}
                size="medium"
                minHeight={48}
                borderRadius="$full"
                variant="destructive"
                disabled={submitting}
                onPress={() => order(coin, 'short')}
              >
                {intl.formatMessage({ id: ETranslations.perp_trade_short })}
              </PerpActionButton>
            </>
          ) : null}
        </XStack>
      </YStack>
    </Page.Footer>
  );
});

function formatSimpleFundingRate(rate?: string) {
  const numericRate = Number(rate);
  if (!rate || !Number.isFinite(numericRate)) {
    return { value: '--', valueColor: '$text' } as const;
  }
  return {
    value: `${(numericRate * 100).toFixed(4)}%`,
    valueColor: getFundingRateTextColor(numericRate),
  } as const;
}

function SimpleMarketMetricsContent({
  coin,
  assetId,
}: {
  coin: string;
  assetId: number;
}) {
  const intl = useIntl();
  const { assetCtx, isLoading } = usePerpsAssetCtx({
    assetId,
    skipMarkRequired: true,
  });
  const hasMarketData = !isLoading;
  const items = [
    {
      label: intl.formatMessage({
        id: ETranslations.perp_position_mark_price,
      }),
      value: hasMarketData ? simplePrice(assetCtx?.markPrice) : '--',
    },
    {
      label: intl.formatMessage({
        id: ETranslations.perp_position_funding,
      }),
      ...formatSimpleFundingRate(
        hasMarketData ? assetCtx?.fundingRate : undefined,
      ),
    },
    {
      label: intl.formatMessage({
        id: ETranslations.market_24h_vol_usd,
      }),
      value: hasMarketData
        ? formatPerpsCompactUsd(Number(assetCtx?.volume24h))
        : '--',
    },
    {
      label: `${intl.formatMessage({ id: ETranslations.perp_token_bar_open_Interest })} (${
        parseDexCoin(coin).displayName
      })`,
      value:
        hasMarketData && Number.isFinite(Number(assetCtx?.openInterest))
          ? intl.formatNumber(Number(assetCtx.openInterest), {
              notation: 'compact',
              maximumFractionDigits: 2,
            })
          : '--',
    },
    {
      label: intl.formatMessage({
        id: ETranslations.perp_token_bar_oracle_price,
      }),
      value: hasMarketData ? simplePrice(assetCtx?.oraclePrice) : '--',
    },
    {
      label: intl.formatMessage({
        id: ETranslations.perp_token_selector_24h_change,
      }),
      value: hasMarketData ? simpleUsd(assetCtx?.change24h) : '--',
    },
    {
      label: `${intl.formatMessage({ id: ETranslations.perp_token_bar_open_Interest })} (USD)`,
      value: hasMarketData
        ? formatPerpsCompactUsd(
            Number(assetCtx?.openInterest) * Number(assetCtx?.markPrice),
          )
        : '--',
    },
  ];
  return (
    <YStack gap="$3">
      {items.map((item) => (
        <SimpleValue key={item.label} compact {...item} />
      ))}
    </YStack>
  );
}

const SimpleMarketMetrics = memo(function SimpleMarketMetrics({
  coin,
  assetId,
  markPrice,
  fundingRate,
}: {
  coin: string;
  assetId?: number;
  markPrice: string;
  fundingRate?: string;
}) {
  const intl = useIntl();
  const funding = formatSimpleFundingRate(fundingRate);
  const dialog = useInPageDialog();
  const dialogRef = useRef<ReturnType<typeof dialog.show> | undefined>(
    undefined,
  );
  const title = intl.formatMessage({
    id: ETranslations.trade_stock_market_data,
  });
  useEffect(
    () => () => {
      void dialogRef.current?.close();
      dialogRef.current = undefined;
    },
    [assetId, coin],
  );
  const openMetrics = () => {
    if (assetId === undefined || dialogRef.current) return;
    const instance = dialog.show({
      title: `${parseDexCoin(coin).displayName} ${title}`,
      showFooter: false,
      contentContainerProps: { pb: '$1' },
      boundedSheetLayout: true,
      fixedHeaderFooterHeight: 'auto',
      sheetDragArea: 'header',
      renderContent: (
        <PerpsProviderMirror>
          <SimpleMarketMetricsContent coin={coin} assetId={assetId} />
        </PerpsProviderMirror>
      ),
      onClose: () => {
        if (dialogRef.current === instance) dialogRef.current = undefined;
      },
    });
    dialogRef.current = instance;
  };
  return (
    <XStack
      testID="perps-simple-market-metrics"
      accessibilityRole="button"
      disabled={assetId === undefined}
      onPress={openMetrics}
      minHeight={44}
      alignItems="center"
      gap="$1.5"
      pressStyle={{ opacity: 0.6 }}
    >
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={1}
      >
        {intl.formatMessage({ id: ETranslations.perp_position_mark_price })}
      </SizableText>
      <SizableText size="$bodySmMedium" numberOfLines={1}>
        {markPrice}
      </SizableText>
      <YStack mx="$1" width={1} height={14} bg="$borderSubdued" />
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={1}
      >
        {intl.formatMessage({ id: ETranslations.perp_position_funding })}
      </SizableText>
      <SizableText
        size="$bodySmMedium"
        numberOfLines={1}
        color={funding.valueColor}
      >
        {funding.value}
      </SizableText>
      <Icon
        ml="auto"
        name="ChevronDownSmallOutline"
        size="$4"
        color="$iconSubdued"
      />
    </XStack>
  );
});

function SimpleMarketQuotes({
  coin,
  assetId,
  valid,
  focused,
  quote,
  onPriceLayout,
  onSectionLayout,
}: {
  coin: string;
  assetId: number | undefined;
  valid: boolean;
  focused: boolean;
  quote: IHeaderQuoteStore;
  onPriceLayout: (event: LayoutChangeEvent) => void;
  onSectionLayout: (event: LayoutChangeEvent) => void;
}) {
  const intl = useIntl();
  const [chartPerformance, setChartPerformance] = useState<
    ISimpleChartPerformance | undefined
  >({
    coin,
    range: '1D',
  });
  const { midPrice, isValid: hasMidPrice } = useTradingPrice({
    perpCoin: coin,
  });
  const { assetCtx, isLoading } = usePerpsAssetCtx({
    assetId: assetId ?? -1,
  });
  const hasMarketData = valid && !isLoading;
  const currentChartPerformance =
    chartPerformance?.coin === coin ? chartPerformance : undefined;
  const performance = getSimpleChartDisplayPerformance(
    currentChartPerformance,
    {
      change: hasMarketData ? assetCtx?.change24h : undefined,
      changePercent: hasMarketData ? assetCtx?.change24hPercent : undefined,
    },
  );
  const liveHeader = {
    headerPrice: valid && hasMidPrice ? simplePrice(midPrice) : '--',
    changeRange: currentChartPerformance?.range ?? '1D',
    change: valid ? performance?.changePercent : undefined,
    amount: valid ? performance?.change : undefined,
    isLoading: currentChartPerformance?.isLoading,
  };
  const latestHeader = useRef(liveHeader);
  useLayoutEffect(() => {
    latestHeader.current = liveHeader;
  });
  const [heldHeader, setHeldHeader] = useState<typeof liveHeader>();
  const handleScrubChange = useCallback((active: boolean) => {
    setHeldHeader(active ? latestHeader.current : undefined);
  }, []);
  const {
    headerPrice,
    changeRange,
    change,
    amount,
    isLoading: headerLoading,
  } = heldHeader ?? liveHeader;
  const changeKnown = change !== undefined && Number.isFinite(change);
  const changeLoading = !changeKnown && headerLoading;
  const changeLabel = changeKnown
    ? `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`
    : '--';
  const changeAmount = new BigNumber(amount ?? '');
  const changeAmountLabel = changeAmount.isFinite()
    ? `${changeAmount.lt(0) ? '-' : '+'}${simplePrice(changeAmount.abs())}`
    : '--';
  const directionColor = (change ?? 0) >= 0 ? '$textSuccess' : '$textCritical';
  const changeColor = changeKnown ? directionColor : '$textSubdued';
  useLayoutEffect(() => {
    quote.setSnapshot({
      price: headerPrice,
      changeLabel,
      changeLoading,
      changeColor,
    });
  }, [quote, headerPrice, changeLabel, changeLoading, changeColor]);

  return (
    <>
      <YStack mb="$-4" onLayout={onSectionLayout}>
        <YStack gap="$1" onLayout={onPriceLayout}>
          <RollingNumberText
            key={coin}
            testID="perps-simple-market-price"
            size="$heading3xl"
            fontSize={32}
            lineHeight={40}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {headerPrice}
          </RollingNumberText>
          <XStack alignItems="center" gap="$1">
            {changeLoading ? (
              <Skeleton width="$24" height="$4" />
            ) : (
              <>
                <SizableText size="$bodySmMedium" color={changeColor}>
                  {changeAmountLabel}
                </SizableText>
                <SizableText
                  testID="perps-simple-market-change"
                  size="$bodySmMedium"
                  color={changeColor}
                >
                  {changeKnown ? `(${changeLabel})` : '--'}
                </SizableText>
              </>
            )}
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id: MARKET_SIMPLE_CHART_RANGE_LABEL_IDS[changeRange],
              })}
            </SizableText>
          </XStack>
        </YStack>
        <SimpleMarketMetrics
          coin={coin}
          assetId={valid && focused ? assetId : undefined}
          markPrice={hasMarketData ? simplePrice(assetCtx?.markPrice) : '--'}
          fundingRate={hasMarketData ? assetCtx?.fundingRate : undefined}
        />
      </YStack>
      <MemoSimpleMarketChart
        key={`chart-${coin}`}
        coin={coin}
        active={focused}
        assetId={valid ? assetId : undefined}
        onPerformanceChange={setChartPerformance}
        onScrubChange={handleScrubChange}
      />
    </>
  );
}

type ISimpleMarketRoute = RouteProp<
  IModalPerpParamList,
  EModalPerpRoutes.MobilePerpSimpleMarket
>;

// Keep the display snapshot local to this market and account. Observe each
// confirmed write, even if React batches a close or reversal with invalidation.
function useRetainedPosition(coin: string) {
  const scopedAddress = usePerpsAccountScopedCacheAddress();
  const [account] = usePerpsActiveAccountAtom();
  const { isAccountSelectionResolved, isAccountSelectionPending } =
    usePerpsAccountSelectionState();
  const address =
    platformEnv.isNative &&
    (isAccountSelectionPending ||
      (isAccountSelectionResolved && account.accountAddress))
      ? normalizePerpsAccountAddress(scopedAddress)
      : null;
  const snapshot = useMemo(() => {
    let item: IPerpsAssetPosition | undefined;
    const subscribe = (notify: () => void) => {
      if (!address) return () => {};
      const store = jotaiContextStore.getStore({
        storeName: EJotaiContextStoreNames.perps,
      });
      if (!store) return () => {};
      const atom = perpsActivePositionAtom();
      const update = () => {
        const { accountAddress, activePositions } = store.get(atom);
        if (!accountAddress) return;
        item = isPerpsAccountAddressMatched({
          activeAccountAddress: address,
          dataAccountAddress: accountAddress,
        })
          ? activePositions.find((entry) => entry.position.coin === coin)
          : undefined;
        notify();
      };
      update();
      return store.sub(atom, update);
    };
    return { subscribe, getSnapshot: () => item };
  }, [address, coin]);
  return useSyncExternalStore(
    snapshot.subscribe,
    snapshot.getSnapshot,
    snapshot.getSnapshot,
  );
}

function SimpleMarketContent({ route }: { route: ISimpleMarketRoute }) {
  const theme = useTheme();
  const isModal = useIsModalPage();
  const headerHeight = useHeaderHeight();
  const headerInset =
    platformEnv.isNativeIOS26Plus && !isModal ? headerHeight : 0;
  const themeVariant = useThemeVariant();
  const simplePageBackground =
    themeVariant === 'light' ? '$bgSubdued' : '$bgApp';
  const headerBackgroundColor =
    themeVariant === 'light' ? theme.bgSubdued.val : theme.bgApp.val;
  const headerStyle = useMemo(
    () => ({ backgroundColor: headerBackgroundColor }),
    [headerBackgroundColor],
  );
  const navigation = useAppNavigation();
  const { isBesideList, close: closePair } =
    useContext(PerpSimplePairContext) ?? {};
  useInPageBackHandler(closePair);
  const focused = useIsFocused();
  const { width } = useTabSceneWindow();
  const [instrument] = useActiveTradeInstrumentAtom();
  const [settings] = usePerpsCustomSettingsAtom();
  const simpleAvailable = isPerpsSimpleModeAvailable();
  const isSimpleMode =
    getPerpsTradingUiMode(settings.mobileTradingMode) === 'simple';
  const [submitting] = useTradingLoadingAtom();
  const intl = useIntl();
  const marketFocus = useSimpleMarketFocus(
    route.params.coin,
    focused && isSimpleMode,
  );
  const { activePositions: positions, accountAddress: positionAccountAddress } =
    usePerpsAccountScopedPositionsState();
  const livePosition = positions.find(
    (item) => item.position.coin === route.params.coin,
  );
  const retained = useRetainedPosition(route.params.coin);
  const currentPosition =
    livePosition ?? (positionAccountAddress ? undefined : retained);
  const reducedMotion = useReducedMotion();
  const visibility = useMemo(
    () => ({
      coin: route.params.coin,
      headerPrice: createMarketStore(false),
      quote: createMarketStore<IHeaderQuote>({
        price: '--',
        changeLabel: '--',
        changeLoading: false,
        changeColor: '$textSubdued',
      }),
    }),
    [route.params.coin],
  );
  const priceVisibility = useRef({
    scrollY: 0,
    sectionY: 0,
    priceBottom: Infinity,
  });
  const updateHeaderPriceVisibility = useCallback(() => {
    const state = priceVisibility.current;
    const visible = state.scrollY >= state.sectionY + state.priceBottom;
    visibility.headerPrice.setSnapshot(visible);
  }, [visibility]);
  useEffect(() => {
    updateHeaderPriceVisibility();
  }, [updateHeaderPriceVisibility]);
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      priceVisibility.current.scrollY = event.nativeEvent.contentOffset.y;
      updateHeaderPriceVisibility();
    },
    [updateHeaderPriceVisibility],
  );
  const handlePriceLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;
      priceVisibility.current.priceBottom = y + height;
      updateHeaderPriceVisibility();
    },
    [updateHeaderPriceVisibility],
  );
  const handleSectionLayout = useCallback(
    (event: LayoutChangeEvent) => {
      priceVisibility.current.sectionY = event.nativeEvent.layout.y;
      updateHeaderPriceVisibility();
    },
    [updateHeaderPriceVisibility],
  );
  const valid =
    instrument.mode === 'perp' &&
    instrument.coin === route.params.coin &&
    isTradeInstrumentLoaded(instrument);
  const headerWidth = Math.max(100, Math.min(264, width - 152));
  const openTokenSelector = useCallback(() => {
    if (submitting) return;
    navigation.push(EModalPerpRoutes.MobileTokenSelector);
  }, [navigation, submitting]);
  const renderHeaderTitle = useCallback(
    () => (
      <SimpleMarketScrollingHeader
        testID="perps-simple-market-token-selector"
        coin={route.params.coin}
        width={headerWidth}
        quote={visibility.quote}
        onPress={openTokenSelector}
        visibility={visibility.headerPrice}
        reducedMotion={reducedMotion}
      />
    ),
    [
      headerWidth,
      route.params.coin,
      openTokenSelector,
      reducedMotion,
      visibility,
    ],
  );
  const renderHeaderRight = useCallback(
    () => <FavoriteButton coin={route.params.coin} iconSize="$6" />,
    [route.params.coin],
  );
  const renderHeaderLeft = useCallback(
    () =>
      isBesideList ? (
        <NavCloseButton onPress={closePair} />
      ) : (
        <NavBackButton onPress={closePair} />
      ),
    [closePair, isBesideList],
  );
  const exitSimpleMode = isModal ? navigation.popStack : navigation.popToTop;
  useEffect(() => {
    if (!focused || isSimpleMode) return;
    if (!simpleAvailable) {
      exitSimpleMode();
      return;
    }
    let active = true;
    void perpsCustomSettingsAtom.ready().then(async () => {
      const saved = await perpsCustomSettingsAtom.get();
      if (active && saved.mobileTradingMode !== 'simple') exitSimpleMode();
    });
    return () => {
      active = false;
    };
  }, [exitSimpleMode, focused, isSimpleMode, simpleAvailable]);
  return (
    <Page backgroundColor={simplePageBackground}>
      <Page.Header
        headerStyle={headerStyle}
        headerContainerBackgroundColor={headerBackgroundColor}
        title={parseDexCoin(route.params.coin).displayName}
        headerTitle={renderHeaderTitle}
        headerRight={renderHeaderRight}
        {...(closePair ? { headerLeft: renderHeaderLeft } : undefined)}
      />
      <Page.Body mt={headerInset}>
        <ScrollView
          testID="perps-simple-market-scroll"
          contentContainerStyle={{
            padding: 20,
            paddingTop: 12,
            gap: 24,
          }}
          onScroll={handleScroll}
          scrollEventThrottle={16}
        >
          {marketFocus.failed ? (
            <Button
              testID="perps-simple-market-retry"
              loading={marketFocus.isSwitching}
              onPress={marketFocus.retry}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          ) : null}
          <SimpleMarketQuotes
            key={`quotes-${route.params.coin}`}
            coin={route.params.coin}
            assetId={instrument.assetId}
            valid={valid}
            focused={focused}
            quote={visibility.quote}
            onPriceLayout={handlePriceLayout}
            onSectionLayout={handleSectionLayout}
          />
          <MemoSimpleMarketPortfolio
            key={route.params.coin}
            coin={route.params.coin}
            assetId={valid ? instrument.assetId : undefined}
            position={currentPosition}
            positionAccountAddress={positionAccountAddress}
            entry={route.params}
            initialTab={route.params.initialPortfolioTab}
          />
          <MemoSimpleOrderBook
            coin={route.params.coin}
            focused={focused}
            valid={valid}
          />
          <SimpleMarketInfo
            key={`info-${route.params.coin}`}
            coin={route.params.coin}
          />
          <MemoSimpleTradeHistory
            key={`history-${route.params.coin}`}
            coin={route.params.coin}
          />
        </ScrollView>
      </Page.Body>
      <SimpleMarketFooter
        coin={route.params.coin}
        currentPosition={currentPosition}
        positionAccountAddress={positionAccountAddress}
        valid={valid}
        submitting={submitting}
        simplePageBackground={simplePageBackground}
      />
    </Page>
  );
}
export default function PerpSimpleMarket() {
  // The column beside the list reuses the route. Each coin starts at its own
  // chart.
  const route = useRoute<ISimpleMarketRoute>();
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpsProviderMirror>
        <SimpleMarketContent key={route.params.coin} route={route} />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}
