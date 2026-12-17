import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIntl } from 'react-intl';
import { Dimensions, type LayoutChangeEvent } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';

import {
  Button,
  GlassButtonCapsule,
  Icon,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  XStack,
  YStack,
  useInPagePane,
  usePageWidth,
  useSafeAreaInsets,
  useTabSceneWindow,
} from '@onekeyhq/components';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerChange,
  IAppPagerPage,
  IAppPagerRef,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { useMobileTradingTabs } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { TradingModeBadge } from '@onekeyhq/kit/src/components/TradingModeBadge';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import { useTradingViewNativeSubIndicatorCount } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings';
import { useActiveTradeInstrumentAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import { PerpDexBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import {
  EModalPerpRoutes,
  type IModalPerpParamList,
} from '@onekeyhq/shared/src/routes/perp';
import {
  createHideTabBarOwnerId,
  releaseHideTabBar,
  requestHideTabBar,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { FOLDABLE_IPHONE_TITLE_ITEM_WIDTH } from '../../../components/TabPageHeader/headerLayout';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useAppRoute } from '../../../hooks/useAppRoute';
import { PerpFundingChart } from '../components/MarketDetail/PerpFundingChart';
import { PerpMarketIntroContent } from '../components/MarketDetail/PerpMarketIntroContent';
import { PerpCandles } from '../components/PerpCandles';
import PerpMarketFooter from '../components/PerpMarketFooter';
import { PerpOrderBook } from '../components/PerpOrderBook';
import {
  PERP_MARKET_TAB_BAR_METRICS,
  PerpPagerTabBarDivider,
  getPerpPagerStickyHeight,
  usePerpPagerNativeTabBarStyle,
} from '../components/perpPagerNativeTabBar';
import { PerpRecentTrades } from '../components/PerpRecentTrades';
import { MobilePerpMarketHeader } from '../components/TickerBar/MobilePerpMarketHeader';
import { FavoriteButton } from '../components/TokenSelector/PerpTokenSelectorRow';
import { useActiveTradeDisplay } from '../hooks/useActiveTradeDisplay';
import { usePerpResolvedMarketDetail } from '../hooks/usePerpMarketDetail';
import { usePerpMarketTabList } from '../hooks/usePerpMarketTabList';
import { usePrewarmPerpsTokenSelectorImages } from '../hooks/usePrewarmPerpsTokenSelectorImages';
import { PerpsAccountSelectorProviderMirror } from '../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../PerpsProviderMirror';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../utils/mobileLayoutTrace';
import {
  type IMobilePerpMarketTab,
  getMobilePerpMarketChartHeight,
  getMobilePerpMarketPageScrollState,
} from '../utils/mobilePerpMarketScrollState';
import { preloadPerpsMobileTokenSelectorPage } from '../utils/preloadPerpsTokenSelector';

import type { IMobilePerpMarketPageProps } from './MobilePerpMarketRoute';
import type { NativeStackHeaderItem } from '@react-navigation/native-stack';

// Native sub-indicator panes extend the chart downward; the price pane keeps
// its height.
function useMobilePerpChartLayout() {
  const [{ chartMode = 'native' }] = usePerpsCustomSettingsAtom();
  const subIndicatorCount = useTradingViewNativeSubIndicatorCount('perps');
  const growsWithSubIndicators = platformEnv.isNative && chartMode === 'native';
  return {
    chartHeight: getMobilePerpMarketChartHeight({
      isNativeChart: chartMode === 'native',
      isNative: Boolean(platformEnv.isNative),
      subIndicatorCount,
    }),
    growsWithSubIndicators,
  };
}

const MARKET_LABELS: Record<IMobilePerpMarketTab, ETranslations> = {
  orderbook: ETranslations.market_chart,
  info: ETranslations.global_info,
  funding: ETranslations.settings_data,
};
const MARKET_TABS = Object.keys(MARKET_LABELS) as IMobilePerpMarketTab[];
const SPOT_TABS = MARKET_TABS.filter((key) => key !== 'funding');

function MobilePerpMarketPageContent({
  children,
  useIntrinsicHeight,
}: {
  children: ReactNode;
  useIntrinsicHeight: boolean;
}) {
  if (useIntrinsicHeight) {
    return <YStack>{children}</YStack>;
  }

  return (
    <ScrollView flex={1} minHeight={0} showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

const renderMarketPagerTabBarDivider = () => (
  <PerpPagerTabBarDivider metrics={PERP_MARKET_TAB_BAR_METRICS} />
);
const getMarketPagerStickyHeight = () =>
  getPerpPagerStickyHeight(PERP_MARKET_TAB_BAR_METRICS);

const MOBILE_MARKET_BOOK_TABS = [
  {
    key: 'orderBook',
    testID: 'perp-market-order-book-tab',
    title: ETranslations.perps_order_book,
  },
  {
    key: 'trades',
    testID: 'perp-market-recent-trades-tab',
    title: ETranslations.swap_page_recent_trade,
  },
  {
    key: 'depth',
    testID: 'perp-market-depth-tab',
    title: ETranslations.perp_depth_chart__title,
  },
] as const;

function MobilePerpMarketBookPanel({
  coin,
  isChartActive,
  usesNativePager,
}: {
  coin: string;
  isChartActive: boolean;
  usesNativePager: boolean;
}) {
  const intl = useIntl();
  const [activeTab, setActiveTab] =
    useState<(typeof MOBILE_MARKET_BOOK_TABS)[number]['key']>('orderBook');
  const [openedTradesCoin, setOpenedTradesCoin] = useState<string>();
  const tradesSelected = activeTab === 'trades';
  const tradesActive = tradesSelected && isChartActive;
  // Keep the native scroller's content height during swipes, but pause the feed.
  const tradesVisible = tradesSelected && (isChartActive || usesNativePager);
  const tabList = usePerpMarketTabList(activeTab, MOBILE_MARKET_BOOK_TABS);
  useEffect(() => {
    setOpenedTradesCoin((opened) =>
      tradesActive || opened === coin ? coin : undefined,
    );
  }, [coin, tradesActive]);
  const [orderBookHeight, setOrderBookHeight] = useState(0);
  const handleOrderBookLayout = useCallback((event: LayoutChangeEvent) => {
    setOrderBookHeight(event.nativeEvent.layout.height);
  }, []);

  return (
    <YStack
      bg="$bgApp"
      aria-hidden={!isChartActive}
      accessibilityElementsHidden={!isChartActive}
      importantForAccessibility={isChartActive ? 'auto' : 'no-hide-descendants'}
      {...(platformEnv.isNative ? {} : { inert: !isChartActive })}
    >
      <XStack role="tablist" px="$4" py="$1.5" gap="$1">
        {MOBILE_MARKET_BOOK_TABS.map((item) => {
          const { key, testID } = item;
          const selected = activeTab === key;
          const label = intl.formatMessage({ id: item.title });
          return (
            <Button
              key={key}
              testID={testID}
              role="tab"
              {...(platformEnv.isNative ? {} : tabList.getButtonProps(key))}
              aria-label={label}
              aria-selected={selected}
              size="small"
              variant="tertiary"
              h={28}
              minWidth={0}
              flexShrink={1}
              mx="$0"
              my="$0"
              px="$2.5"
              py="$0"
              textEllipsis
              bg={selected ? '$bgActive' : '$transparent'}
              color={selected ? '$text' : '$textSubdued'}
              onPress={() => setActiveTab(key)}
            >
              {label}
            </Button>
          );
        })}
      </XStack>
      <YStack
        {...tabList.getPanelProps('trades')}
        display={tradesSelected ? 'flex' : 'none'}
      >
        {tradesActive || openedTradesCoin === coin ? (
          <PerpRecentTrades
            key={coin}
            inline
            visible={tradesVisible}
            active={tradesActive}
            loadingMinHeight={orderBookHeight}
          />
        ) : null}
      </YStack>
      <YStack
        {...tabList.getPanelProps('orderBook')}
        display={activeTab === 'orderBook' ? 'flex' : 'none'}
      >
        {activeTab === 'orderBook' ? (
          <YStack onLayout={handleOrderBookLayout}>
            <PerpOrderBook entry="perpMobileMarket" />
          </YStack>
        ) : null}
      </YStack>
      <YStack
        {...tabList.getPanelProps('depth')}
        display={activeTab === 'depth' ? 'flex' : 'none'}
      >
        <PerpOrderBook
          depthChart
          depthChartShowHeader={false}
          depthChartVisible={activeTab === 'depth' && isChartActive}
          entry="perpMobileMarket"
        />
      </YStack>
    </YStack>
  );
}

// An Info or Data page in the native pager. It scrolls on its own, so each
// page keeps its scroll position across swipes.
function MobilePerpMarketScrollPage({
  tab,
  children,
}: {
  tab: IMobilePerpMarketTab;
  children: ReactNode;
}) {
  return (
    <NativeScroller
      pagerScrollKey={tab}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </NativeScroller>
  );
}

function MobilePerpCandlesHeader({
  children,
  isInteractionOverlayOpen,
  onInteractionOverlayOpenChange,
  pagerScrollKey,
}: {
  children: ReactNode;
  isInteractionOverlayOpen: boolean;
  onInteractionOverlayOpenChange: (isOpen: boolean) => void;
  pagerScrollKey?: string;
}) {
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const { chartHeight, growsWithSubIndicators } = useMobilePerpChartLayout();
  useEffect(
    () => () => {
      onInteractionOverlayOpenChange(false);
    },
    [onInteractionOverlayOpenChange],
  );
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
        tracePerpsMobileLayout('mobileMarket.candlesHeader.layout', {
          rect,
          chartHeight,
        });
        layoutRef.current = rect;
      }
    },
    [chartHeight],
  );

  return (
    <NativeScroller
      testID="perps-market-chart-scroll"
      pagerScrollKey={pagerScrollKey}
      style={{ flex: 1 }}
      scrollEnabled={!isInteractionOverlayOpen}
      showsVerticalScrollIndicator={false}
    >
      <YStack onLayout={handleLayout}>
        <MobilePerpMarketHeader />
        <YStack h={chartHeight} overflow="hidden">
          <PerpCandles
            onInteractionOverlayOpenChange={onInteractionOverlayOpenChange}
            nativeChartGrowsWithSubIndicators={growsWithSubIndicators}
          />
        </YStack>
      </YStack>
      {children}
    </NativeScroller>
  );
}

function MobilePerpCandlesStatic({
  onInteractionOverlayOpenChange,
}: {
  onInteractionOverlayOpenChange?: (isOpen: boolean) => void;
}) {
  const layoutRef = useRef<IPerpsMobileLayoutTraceRect | undefined>(undefined);
  const { chartHeight, growsWithSubIndicators } = useMobilePerpChartLayout();
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const rect = getPerpsMobileLayoutTraceRect(event);
    if (isPerpsMobileLayoutTraceRectChanged(layoutRef.current, rect)) {
      tracePerpsMobileLayout('mobileMarket.candlesStatic.layout', { rect });
      layoutRef.current = rect;
    }
  }, []);
  useEffect(
    () => () => {
      onInteractionOverlayOpenChange?.(false);
    },
    [onInteractionOverlayOpenChange],
  );

  return (
    <YStack onLayout={handleLayout}>
      <MobilePerpMarketHeader />
      {/* Explicit height, not `flex={1} minHeight`: the parent height is
          indefinite here, so `flex-basis: 0%` resolves the chart box to its
          content in WebKit (Safari collapses it and leaves the reserved space
          blank) while Blink grows it to the min-height. */}
      <YStack h={chartHeight} overflow="hidden">
        <PerpCandles
          onInteractionOverlayOpenChange={onInteractionOverlayOpenChange}
          nativeChartGrowsWithSubIndicators={growsWithSubIndicators}
        />
      </YStack>
    </YStack>
  );
}

function MobilePerpMarket({
  inPageHeaderGeometry,
}: IMobilePerpMarketPageProps) {
  const route = useAppRoute<
    IModalPerpParamList,
    EModalPerpRoutes.MobilePerpMarket
  >();
  const initialTab = route.params?.initialTab ?? 'orderbook';
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const { baseName, dexLabel, displayName, mode } = useActiveTradeDisplay();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { activeTab, setActiveTab, pagerProps } =
    useMobileTradingTabs<IMobilePerpMarketTab>(initialTab);
  const [hasInfoTabMounted, setHasInfoTabMounted] = useState(
    initialTab === 'info',
  );
  const [hasFundingTabMounted, setHasFundingTabMounted] = useState(
    initialTab === 'funding',
  );
  const [
    isTradingViewInteractionOverlayOpen,
    setIsTradingViewInteractionOverlayOpen,
  ] = useState(false);
  const pageWidth = usePageWidth();
  const [containerWidth, setContainerWidth] = useState(0);
  const layoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  // A tablet's landscape chart column beside the Perps form.
  const isChartPane = useInPagePane() === 'secondary';
  const { width: windowWidth } = useTabSceneWindow();
  const effectivePageWidth = useMemo(() => {
    // Known up front, so the page resizes together with the column, not again
    // after measuring it.
    if (isChartPane) return getInPageColumnWidths(windowWidth).rightWidth;
    if (containerWidth > 0) {
      return containerWidth;
    }
    if (typeof pageWidth === 'number' && pageWidth > 0) {
      return pageWidth;
    }
    return Dimensions.get('window').width;
  }, [containerWidth, isChartPane, pageWidth, windowWidth]);
  const marketDetailDisplayName = mode === 'spot' ? baseName : displayName;
  const tabs = mode === 'perp' ? MARKET_TABS : SPOT_TABS;
  const resolvedMarketDetail = usePerpResolvedMarketDetail({
    coin: activeTradeInstrument.coin,
    displayName: marketDetailDisplayName,
  });
  const prewarmTokenSelectorImages = usePrewarmPerpsTokenSelectorImages();
  // The native iOS 26 header is transparent; reserve its height only when
  // the page is not rendering its own header.
  const headerHeight = useHeaderHeight();

  const onPressTokenSelector = useCallback(() => {
    void Promise.all([
      preloadPerpsMobileTokenSelectorPage(),
      prewarmTokenSelectorImages(),
    ]).catch(() => {
      defaultLogger.app.error.log('Failed to preload the Perps token selector');
    });
    navigation.pushModal(EModalRoutes.PerpModal, {
      screen: EModalPerpRoutes.MobileTokenSelector,
    });
  }, [navigation, prewarmTokenSelectorImages]);

  const [devSettings] = useDevSettingsPersistAtom();
  // Native phones page with AppPager: swipe between tabs and let each page
  // scroll on its own. Web and a tablet's chart column keep the measured
  // horizontal ScrollView below.
  const usesNativePager =
    Boolean(platformEnv.isNative) &&
    !isChartPane &&
    !(devSettings.enabled && devSettings.settings?.usePerpsLegacyMobileLayout);
  const { top: safeAreaTop } = useSafeAreaInsets();
  const isTitleInLeftItem = isFoldableIPhone();
  const usesInPageHeader = Boolean(inPageHeaderGeometry);
  const useIntrinsicPagerHeight = !platformEnv.isNativeIOS && !isChartPane;
  const handleInteractionOverlayOpenChange = useCallback((isOpen: boolean) => {
    setIsTradingViewInteractionOverlayOpen(isOpen);
  }, []);

  const renderHeaderTitle = useCallback(() => {
    let pairLabel: string;
    if (mode === 'spot') {
      pairLabel = displayName || '--';
    } else if (displayName) {
      pairLabel = `${displayName}USDC`;
    } else {
      pairLabel = '--';
    }
    // Keep the title separate from the back button's glass capsule.
    return (
      <XStack
        alignItems="center"
        gap="$2"
        {...(usesInPageHeader ? { minWidth: 0, flexShrink: 1 } : {})}
        onPress={isChartPane ? undefined : onPressTokenSelector}
        hoverStyle={isChartPane ? undefined : { opacity: 0.8 }}
        pressStyle={isChartPane ? undefined : { opacity: 0.6 }}
        cursor="default"
      >
        <SizableText
          size="$headingMd"
          {...(usesInPageHeader ? { numberOfLines: 1, flexShrink: 1 } : {})}
        >
          {pairLabel}
        </SizableText>
        <TradingModeBadge isSpot={mode === 'spot'} px="$1.5" />
        <PerpDexBadge dexLabel={dexLabel} interactive={isChartPane} />
        {isChartPane ? null : (
          <Icon name="ChevronDownSmallOutline" size="$4" color="$iconSubdued" />
        )}
      </XStack>
    );
  }, [
    dexLabel,
    displayName,
    isChartPane,
    mode,
    onPressTokenSelector,
    usesInPageHeader,
  ]);
  useEffect(() => {
    // Beside the form the page shares the tab with it, so the tab bar stays.
    if (isChartPane) return;
    const ownerId = createHideTabBarOwnerId('perp-market');
    requestHideTabBar(ownerId);

    return () => {
      releaseHideTabBar(ownerId);
    };
  }, [isChartPane]);

  const selectTab = useCallback(
    (tab: IMobilePerpMarketTab) => {
      setActiveTab(tab);
      if (tab === 'info') {
        setHasInfoTabMounted(true);
      }
      if (tab === 'funding') {
        setHasFundingTabMounted(true);
      }
    },
    [setActiveTab],
  );

  const handlePagerTabChange = useCallback(
    ({ tabName }: IAppPagerChange) => {
      const tab = tabs.find((key) => key === tabName);
      if (tab) {
        selectTab(tab);
      }
    },
    [tabs, selectTab],
  );

  useEffect(() => {
    if (mode !== 'perp' && activeTab === 'funding') {
      setActiveTab('orderbook');
    }
  }, [activeTab, mode, setActiveTab]);

  const handleContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      const nextWidth = Math.round(event.nativeEvent.layout.width);
      if (nextWidth > 0) {
        setContainerWidth((prevWidth) =>
          prevWidth === nextWidth ? prevWidth : nextWidth,
        );
      }
      if (
        isPerpsMobileLayoutTraceRectChanged(
          layoutRectsRef.current.container,
          rect,
        )
      ) {
        tracePerpsMobileLayout('mobileMarket.container.layout', {
          rect,
          activeTab,
          effectivePageWidth,
          platform: platformEnv.isNativeIOS ? 'ios' : 'native',
        });
        layoutRectsRef.current.container = rect;
      }
    },
    [activeTab, effectivePageWidth],
  );

  const handleTraceLayout = useCallback(
    (name: string, event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (
        isPerpsMobileLayoutTraceRectChanged(layoutRectsRef.current[name], rect)
      ) {
        tracePerpsMobileLayout(`mobileMarket.${name}.layout`, {
          rect,
          activeTab,
          effectivePageWidth,
          hasInfoTabMounted,
          hasFundingTabMounted,
        });
        layoutRectsRef.current[name] = rect;
      }
    },
    [activeTab, effectivePageWidth, hasFundingTabMounted, hasInfoTabMounted],
  );

  useEffect(() => {
    tracePerpsMobileLayout('mobileMarket.state', {
      activeTab,
      hasFundingTabMounted,
      hasInfoTabMounted,
      effectivePageWidth,
      activeCoin: activeTradeInstrument.coin,
      mode,
      marketDetailDisplayName,
      isNativeIOS: platformEnv.isNativeIOS,
    });
  }, [
    activeTab,
    activeTradeInstrument.coin,
    effectivePageWidth,
    hasFundingTabMounted,
    hasInfoTabMounted,
    marketDetailDisplayName,
    mode,
  ]);

  const renderHeaderRight = useCallback(
    () => (
      <FavoriteButton
        coin={activeTradeInstrument.coin}
        iconSize="$5"
        isSpot={mode === 'spot'}
      />
    ),
    [activeTradeInstrument.coin, mode],
  );
  // For a header the page draws: the native bar brings its own glass.
  const renderGlassHeaderRight = useCallback(
    () => (
      <GlassButtonCapsule circular>
        <XStack w="$9" h="$9" alignItems="center" justifyContent="center">
          {renderHeaderRight()}
        </XStack>
      </GlassButtonCapsule>
    ),
    [renderHeaderRight],
  );

  const buildHeaderLeftItems = useCallback(
    (): NativeStackHeaderItem[] => [
      {
        type: 'button',
        label: intl.formatMessage({ id: ETranslations.global_back }),
        accessibilityLabel: intl.formatMessage({
          id: ETranslations.global_back,
        }),
        icon: { type: 'sfSymbol', name: 'chevron.backward' },
        identifier: 'perp-market-back',
        onPress: () => navigation.pop(),
      },
      {
        type: 'custom' as const,
        element: (
          <XStack width={FOLDABLE_IPHONE_TITLE_ITEM_WIDTH}>
            {renderHeaderTitle()}
          </XStack>
        ),
        hidesSharedBackground: true,
      },
    ],
    [intl, navigation, renderHeaderTitle],
  );

  // Page-owned headers replace the native bar. The chart column keeps its
  // inline controls because it is not rendered as a navigator screen.
  const pageHeader = useMemo(() => {
    if (usesInPageHeader) return null;
    return isChartPane ? (
      <Page.Header headerShown={false} />
    ) : (
      <Page.Header
        headerShown
        headerRight={renderHeaderRight}
        {...(isTitleInLeftItem
          ? {
              headerTitle: '',
              unstable_headerLeftItems: buildHeaderLeftItems,
            }
          : { headerTitle: renderHeaderTitle })}
      />
    );
  }, [
    buildHeaderLeftItems,
    isChartPane,
    isTitleInLeftItem,
    renderHeaderTitle,
    renderHeaderRight,
    usesInPageHeader,
  ]);
  const inlineHeader = useMemo(
    () =>
      isChartPane ? (
        <XStack
          px="$4"
          // The chart column's glass buttons are as tall as the bar that the
          // portrait page draws, so it takes the same insets.
          pt={safeAreaTop}
          pb={10}
          alignItems="center"
          justifyContent="space-between"
          bg="$bgApp"
        >
          {renderHeaderTitle()}
          {renderGlassHeaderRight()}
        </XStack>
      ) : null,
    [isChartPane, renderGlassHeaderRight, renderHeaderTitle, safeAreaTop],
  );

  useEffect(() => {
    setIsTradingViewInteractionOverlayOpen(false);
  }, [activeTradeInstrument.coin, activeTradeInstrument.mode]);

  const marketHeaderContent = useMemo(
    () => (
      <MobilePerpCandlesStatic
        onInteractionOverlayOpenChange={handleInteractionOverlayOpenChange}
      />
    ),
    [handleInteractionOverlayOpenChange],
  );

  const isChartActive = activeTab === 'orderbook';
  const showMarketBookTabs =
    mode === 'perp' &&
    (platformEnv.isNative || platformEnv.isWeb) &&
    !shouldRedirectOnboardingToTravelMode();
  const orderBookContent = useMemo(
    () =>
      showMarketBookTabs ? (
        <MobilePerpMarketBookPanel
          coin={activeTradeInstrument.coin}
          isChartActive={isChartActive}
          usesNativePager={usesNativePager}
        />
      ) : (
        <YStack bg="$bgApp">
          <PerpOrderBook entry="perpMobileMarket" />
        </YStack>
      ),
    [
      activeTradeInstrument.coin,
      isChartActive,
      showMarketBookTabs,
      usesNativePager,
    ],
  );
  const infoContent = useMemo(
    () => (
      <PerpMarketIntroContent
        coin={activeTradeInstrument.coin}
        displayName={marketDetailDisplayName}
        enabled={usesNativePager || hasInfoTabMounted}
        resolvedMarketDetail={resolvedMarketDetail}
      />
    ),
    [
      activeTradeInstrument.coin,
      hasInfoTabMounted,
      marketDetailDisplayName,
      resolvedMarketDetail,
      usesNativePager,
    ],
  );
  const fundingContent = useMemo(
    () =>
      hasFundingTabMounted && mode === 'perp' ? (
        <PerpFundingChart
          key={activeTradeInstrument.coin}
          coin={activeTradeInstrument.coin}
          isActive={activeTab === 'funding'}
          variant="mobile"
        />
      ) : null,
    [activeTab, activeTradeInstrument.coin, hasFundingTabMounted, mode],
  );

  const pagerPages = useMemo<IAppPagerPage[]>(() => {
    if (!usesNativePager) return [];
    return tabs.map((key) => {
      let children: ReactNode;
      if (key === 'orderbook') {
        children = (
          <MobilePerpCandlesHeader
            pagerScrollKey={key}
            isInteractionOverlayOpen={isTradingViewInteractionOverlayOpen}
            onInteractionOverlayOpenChange={handleInteractionOverlayOpenChange}
          >
            {orderBookContent}
          </MobilePerpCandlesHeader>
        );
      } else {
        const content = key === 'info' ? infoContent : fundingContent;
        const isActive = activeTab === key;
        children = (
          <MobilePerpMarketScrollPage tab={key}>
            <YStack
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
              pointerEvents={isActive ? 'auto' : 'none'}
              accessibilityElementsHidden={!isActive}
              importantForAccessibility={
                isActive ? 'auto' : 'no-hide-descendants'
              }
            >
              {content ?? <Spinner py="$10" />}
            </YStack>
          </MobilePerpMarketScrollPage>
        );
      }
      return { key, name: key, nativeOwnsScroll: true, children };
    });
  }, [
    activeTab,
    fundingContent,
    handleInteractionOverlayOpenChange,
    infoContent,
    isTradingViewInteractionOverlayOpen,
    tabs,
    orderBookContent,
    usesNativePager,
  ]);
  // The tab list changes with the market mode; a stale selection falls back
  // to the chart page when the pager remounts.
  const pagerInitialTab = tabs.includes(activeTab) ? activeTab : 'orderbook';
  const pagerTabBarStyle = usePerpPagerNativeTabBarStyle(
    PERP_MARKET_TAB_BAR_METRICS,
  );
  const pagerRef = useRef<IAppPagerRef>(null);
  // Native draws the tabs and the underline that follows the swipe. It is
  // controlled like the Pro tab bar: a press is routed through the pager.
  const pagerNativeTabBar = useMemo(
    () => ({
      controlled: true,
      selectedKey: pagerInitialTab,
      items: tabs.map((key) => ({
        key,
        title: intl.formatMessage({ id: MARKET_LABELS[key] }),
      })),
      style: pagerTabBarStyle,
    }),
    [intl, tabs, pagerInitialTab, pagerTabBarStyle],
  );
  const handlePagerNativeTabPress = useCallback(
    ({ nativeEvent }: { nativeEvent: { key: string } }) => {
      pagerRef.current?.jumpToTab(nativeEvent.key);
    },
    [],
  );

  const pageFooter = useMemo(() => <PerpMarketFooter />, []);
  const { pageScrollContainerEnabled, pageNativeScrollEnabled } =
    getMobilePerpMarketPageScrollState({
      isInteractionOverlayOpen: isTradingViewInteractionOverlayOpen,
      isNativeIOS: Boolean(platformEnv.isNativeIOS),
    });
  const pageScrollProps = useMemo(
    () => ({
      showsVerticalScrollIndicator: false,
      scrollEnabled: pageNativeScrollEnabled,
    }),
    [pageNativeScrollEnabled],
  );

  return (
    <Page
      // The chart column has a height for its chart to fill.
      scrollEnabled={
        !usesNativePager && !isChartPane && pageScrollContainerEnabled
      }
      scrollProps={pageScrollProps}
    >
      {pageHeader}
      {inPageHeaderGeometry ? (
        <XStack
          testID="perp-market-in-page-header"
          alignItems="center"
          width={inPageHeaderGeometry.width}
          px="$4"
          pt={inPageHeaderGeometry.top}
          pb={10}
          gap="$3"
        >
          {/* The route owns the back button, including while this module loads. */}
          <XStack w="$11" h="$11" />
          <XStack flex={1} minWidth={0} justifyContent="center">
            {renderHeaderTitle()}
          </XStack>
          {renderGlassHeaderRight()}
        </XStack>
      ) : null}
      <Page.Body p="$0">
        {inlineHeader}
        <YStack
          flex={1}
          bg="$bgApp"
          onLayout={handleContainerLayout}
          pt={
            !isChartPane && !usesInPageHeader && platformEnv.isNativeIOS26Plus
              ? headerHeight
              : 0
          }
        >
          {usesNativePager ? (
            <AppPager
              ref={pagerRef}
              // Spot markets have no Data page; remount when the page set changes.
              key={mode}
              testID="perp-market-pager"
              pages={pagerPages}
              initialTabName={pagerInitialTab}
              renderTabBar={renderMarketPagerTabBarDivider}
              getStickyHeaderHeight={getMarketPagerStickyHeight}
              nativeTabBar={pagerNativeTabBar}
              onNativeTabPress={handlePagerNativeTabPress}
              onTabChange={handlePagerTabChange}
              // Chart crosshair and drawing gestures own horizontal drags.
              disableScroll={
                isChartActive && isTradingViewInteractionOverlayOpen
              }
            />
          ) : (
            <TradingTabs
              tabs={tabs}
              getLabel={(key) => intl.formatMessage({ id: MARKET_LABELS[key] })}
              activeTab={activeTab}
              barHeight={34}
              onTabChange={selectTab}
              autoHeight={useIntrinsicPagerHeight ? pagerProps : undefined}
              swipeEnabled={!isTradingViewInteractionOverlayOpen}
            >
              {(tab, visible) => {
                if (tab === 'info' || tab === 'funding') {
                  if (
                    !visible &&
                    !(tab === 'info' ? hasInfoTabMounted : hasFundingTabMounted)
                  )
                    return null;
                  return (
                    <MobilePerpMarketPageContent
                      useIntrinsicHeight={useIntrinsicPagerHeight}
                    >
                      {tab === 'info' ? (
                        <PerpMarketIntroContent
                          coin={activeTradeInstrument.coin}
                          displayName={marketDetailDisplayName}
                          enabled={hasInfoTabMounted || visible}
                          resolvedMarketDetail={resolvedMarketDetail}
                        />
                      ) : (
                        <PerpFundingChart
                          key={activeTradeInstrument.coin}
                          coin={activeTradeInstrument.coin}
                          isActive={activeTab === 'funding'}
                          variant="mobile"
                        />
                      )}
                    </MobilePerpMarketPageContent>
                  );
                }
                return (
                  <YStack
                    flex={useIntrinsicPagerHeight ? undefined : 1}
                    minHeight={0}
                    {...(isChartPane ? { overflow: 'hidden' } : null)}
                    onLayout={(event) =>
                      handleTraceLayout('orderbookPage', event)
                    }
                  >
                    {/* eslint-disable-next-line no-nested-ternary */}
                    {isChartPane ? (
                      <YStack flex={1}>
                        <MobilePerpMarketHeader />
                        <YStack flex={1} overflow="hidden">
                          <PerpCandles
                            onInteractionOverlayOpenChange={
                              handleInteractionOverlayOpenChange
                            }
                          />
                        </YStack>
                      </YStack>
                    ) : platformEnv.isNativeIOS ? (
                      <MobilePerpCandlesHeader
                        isInteractionOverlayOpen={
                          isTradingViewInteractionOverlayOpen
                        }
                        onInteractionOverlayOpenChange={
                          handleInteractionOverlayOpenChange
                        }
                      >
                        {orderBookContent}
                      </MobilePerpCandlesHeader>
                    ) : (
                      <YStack>
                        {marketHeaderContent}
                        {orderBookContent}
                      </YStack>
                    )}
                  </YStack>
                );
              }}
            </TradingTabs>
          )}
        </YStack>
      </Page.Body>
      {isChartPane ? null : pageFooter}
    </Page>
  );
}

function MobilePerpMarketWithProvider(props: IMobilePerpMarketPageProps) {
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpsProviderMirror>
        <MobilePerpMarket {...props} />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}

export default MobilePerpMarketWithProvider;
