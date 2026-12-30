// cspell:ignore financials
import { useCallback, useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  DelayedFreeze,
  Skeleton,
  Tab,
  XStack,
  YStack,
  getTokenValue,
} from '@onekeyhq/components';
import { useAppPager } from '@onekeyhq/kit/src/components/AppPager/context';
import type { IAppPagerTabBarProps } from '@onekeyhq/kit/src/components/AppPager/types';
import { MOBILE_TRADING_TAB_BAR_PROPS } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { useTradingTabStyle } from '@onekeyhq/kit/src/components/useTradingTabStyle';
import {
  MARKET_TAB_INSET,
  MarketMobileTabs,
} from '@onekeyhq/kit/src/views/Market/components/MarketMobileTabs';
import { isHoldersTabSupported } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  NUMBER_FORMATTER,
  formatDisplayNumber,
} from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';
import type { IMarketAccountPortfolioItem } from '@onekeyhq/shared/types/marketV2';

import { useStockDetail } from '../../../hooks/StockDetailContext';
import { useMarketDetailPositionTab } from '../../../hooks/useMarketDetailPositionTab';
import { useTokenDetail } from '../../../hooks/useTokenDetail';
import { shouldHideStockFinancials } from '../../StockFinancials/financialChartData';
import { useStockFinancialLabels } from '../../StockFinancials/stockFinancialLabels';
import { useStockFinancials } from '../../StockFinancials/useStockFinancials';
import { LiquidityPoolsTab } from '../../TokenLiquidityPools/LiquidityPoolsTab';
import { Holders } from '../components/Holders';
import { HoldersLayoutProvider } from '../components/Holders/HoldersLayoutContext';
import { Portfolio } from '../components/Portfolio';
import {
  TransactionsHistory,
  TransactionsSkeleton,
} from '../components/TransactionsHistory';
import { useBottomTabAnalytics } from '../hooks/useBottomTabAnalytics';

import { MarketDetailPager } from './MarketDetailPager';
import {
  MobileStockFinancialsPanel,
  MobileStockOverviewPanel,
  MobileTopCoinsOverviewPanel,
  MobileTrendingOverviewPanel,
} from './MobileDetailOverviewPanels';
import { StickyHeader } from './StickyHeader';

import type { IMarketMobileDetailKind } from '../../../utils/marketMobileDetailKind';

const MARKET_DETAIL_TAB_BAR_HEIGHT = 45;

function getStickyHeaderHeight(tabKey: string) {
  // Reserve the destination's column header before the native pager displays its list.
  return tabKey === 'transactions' ||
    tabKey === 'portfolio' ||
    tabKey === 'holders'
    ? MARKET_DETAIL_TAB_BAR_HEIGHT + 44
    : MARKET_DETAIL_TAB_BAR_HEIGHT;
}

function WebInformationTabsHeader({
  holdersTabLabel,
  holdersTabName,
  detailKind,
  tabNames,
  indexDecimal,
  focusedTab,
  onTabPress,
}: IAppPagerTabBarProps & {
  holdersTabLabel: string;
  holdersTabName: string;
  detailKind: IMarketMobileDetailKind;
}) {
  const { focusedName } = useAppPager();

  const handleTabPress = useCallback(
    (tabName: string) => {
      // Prevent default "press active tab to collapse header" behavior.
      if (tabName === focusedTab.value) {
        return;
      }
      onTabPress?.(tabName);
    },
    [focusedTab, onTabPress],
  );
  return (
    <YStack
      bg="$bgApp"
      pointerEvents="box-none"
      position="sticky"
      top={0}
      zIndex={10}
    >
      <MarketMobileTabs
        height={MARKET_DETAIL_TAB_BAR_HEIGHT}
        tabNames={tabNames}
        indexDecimal={indexDecimal}
        selectedTab={focusedName}
        testIDPrefix="market-detail-information-tab"
        getLabel={(name) => (name === holdersTabName ? holdersTabLabel : name)}
        onTabPress={handleTabPress}
      />
      <StickyHeader detailKind={detailKind} />
    </YStack>
  );
}

// Stands in for the tab bar, its column header and the first rows while the
// token's network is unknown, using the same line boxes so nothing moves when
// the real tabs mount.
function PendingInformationTabs() {
  return (
    <YStack bg="$bgApp">
      <XStack h={MARKET_DETAIL_TAB_BAR_HEIGHT} pl="$5" gap="$4" ai="center">
        <Skeleton width="$20" height={18} borderRadius="$1" />
        <Skeleton width="$18" height={18} borderRadius="$1" />
        <Skeleton width="$16" height={18} borderRadius="$1" />
      </XStack>
      <XStack px="$5" pt="$3" pb="$1" jc="space-between" ai="center">
        <Skeleton width="$20" height={16} borderRadius="$1" />
        <Skeleton width="$12" height={16} borderRadius="$1" />
        <Skeleton width="$16" height={16} borderRadius="$1" />
      </XStack>
      <TransactionsSkeleton />
    </YStack>
  );
}

export function MobileInformationTabs({
  initialHeaderHeight,
  renderHeader,
  pendingHeader,
  portfolioData,
  accountAddress,
  hasPortfolioAccount,
  isRefreshing,
  isPortfolioPending,
  isPortfolioFailed,
  tokenLogoUrl,
  scrollEnabled = true,
  freezeContent = false,
  detailKind = 'trending',
  showTrendingOverview = true,
  marketAssetDetail,
  isMarketAssetDetailLoading,
  tokenIdentity,
}: {
  initialHeaderHeight?: number;
  renderHeader: () => ReactElement | null;
  // Shown in place of the tabs until the token's network is known.
  pendingHeader?: ReactNode;
  portfolioData: IMarketAccountPortfolioItem[];
  accountAddress?: string;
  hasPortfolioAccount?: boolean;
  isRefreshing?: boolean;
  // The first holdings result for this token is not back yet.
  isPortfolioPending?: boolean;
  isPortfolioFailed?: boolean;
  tokenLogoUrl?: string;
  scrollEnabled?: boolean;
  freezeContent?: boolean;
  detailKind?: IMarketMobileDetailKind;
  showTrendingOverview?: boolean;
  marketAssetDetail?: IMarketAssetDetailData;
  isMarketAssetDetailLoading?: boolean;
  // The layout's resolved token identity. The store receives the same values
  // one commit later; reading them here first would mount the pending header
  // for a frame and then remount the chart inside the pager.
  tokenIdentity?: {
    networkId: string;
    tokenAddress: string;
    isNative: boolean;
  };
}) {
  const intl = useIntl();
  const tokenDetailState = useTokenDetail();
  const { tokenDetail, isStockToken } = tokenDetailState;
  const networkId = tokenIdentity?.networkId ?? tokenDetailState.networkId;
  const tokenAddress =
    tokenIdentity?.tokenAddress ?? tokenDetailState.tokenAddress;
  const isNative = tokenIdentity?.isNative ?? tokenDetailState.isNative;
  const isTokenPending = tokenDetailState.isLoading && !tokenDetail;
  const liquidityTokenAddress =
    tokenAddress ||
    (tokenDetail?.networkId === networkId ? tokenDetail?.address : undefined) ||
    '';
  const { stockId } = useStockDetail();
  const financials = useStockFinancials(
    detailKind === 'stock' ? stockId : undefined,
  );
  const financialLabels = useStockFinancialLabels();
  const hideFinancials = shouldHideStockFinancials(financials, financialLabels);

  const holdersTabName = intl.formatMessage({
    id: ETranslations.dexmarket_holders,
  });
  const holdersTabLabel = useMemo(() => {
    const baseTitle = holdersTabName;
    const holders = tokenDetail?.holders;
    if (holders !== undefined && holders > 0) {
      const displayValue = String(
        formatDisplayNumber(NUMBER_FORMATTER.marketCap(String(holders))),
      );
      return `${baseTitle} (${displayValue})`;
    }
    return baseTitle;
  }, [holdersTabName, tokenDetail?.holders]);

  const isBTCNetwork = networkUtils.isBTCNetwork(networkId);

  const tabs = useMemo(() => {
    const overviewName = intl.formatMessage({
      id: ETranslations.global_overview,
    });
    const portfolioTab = (
      <Tab
        key="portfolio"
        name={intl.formatMessage({
          id: ETranslations.dexmarket_details_myposition,
        })}
      >
        <DelayedFreeze freeze={freezeContent}>
          <Portfolio
            isStock={detailKind === 'stock' || isStockToken}
            portfolioData={portfolioData}
            hasAccount={hasPortfolioAccount}
            isRefreshing={!!isRefreshing}
            isPending={isPortfolioPending}
            isFailed={isPortfolioFailed}
            accountAddress={accountAddress}
            tokenLogoUrl={tokenLogoUrl}
            isMarketDetail
            scrollEnabled={scrollEnabled}
          />
        </DelayedFreeze>
      </Tab>
    );

    if (detailKind === 'topCoin') {
      return [
        <Tab key="overview" name={overviewName}>
          <DelayedFreeze freeze={freezeContent}>
            <MobileTopCoinsOverviewPanel
              scrollEnabled={scrollEnabled}
              assetDetail={marketAssetDetail}
              isAssetDetailLoading={isMarketAssetDetailLoading}
            />
          </DelayedFreeze>
        </Tab>,
        portfolioTab,
      ];
    }

    if (detailKind === 'stock') {
      return [
        <Tab key="overview" name={overviewName}>
          <DelayedFreeze freeze={freezeContent}>
            <MobileStockOverviewPanel scrollEnabled={scrollEnabled} />
          </DelayedFreeze>
        </Tab>,
        stockId && !hideFinancials ? (
          <Tab
            key="financials"
            name={intl.formatMessage({
              id: ETranslations.market_stock_financials__title,
            })}
          >
            <DelayedFreeze freeze={freezeContent}>
              <MobileStockFinancialsPanel
                scrollEnabled={scrollEnabled}
                stockId={stockId}
                financials={financials}
              />
            </DelayedFreeze>
          </Tab>
        ) : null,
        portfolioTab,
      ].filter(Boolean);
    }

    // The footer summarizes the current token. The portfolio tab still lists
    // every position row.
    const shouldShowHoldersTab = !isNative && isHoldersTabSupported(networkId);
    const shouldShowTransactionsTab = !isBTCNetwork;
    const shouldShowLiquidityPoolsTab = !isNative && !isStockToken;

    return [
      showTrendingOverview && (
        <Tab key="overview" name={overviewName}>
          <DelayedFreeze freeze={freezeContent}>
            <MobileTrendingOverviewPanel scrollEnabled={scrollEnabled} />
          </DelayedFreeze>
        </Tab>
      ),
      shouldShowTransactionsTab && (
        <Tab
          key="transactions"
          name={intl.formatMessage({
            id: ETranslations.dexmarket_details_transactions,
          })}
        >
          <DelayedFreeze freeze={freezeContent}>
            <TransactionsHistory
              tokenAddress={tokenAddress}
              networkId={networkId}
              scrollEnabled={scrollEnabled}
            />
          </DelayedFreeze>
        </Tab>
      ),
      portfolioTab,
      shouldShowLiquidityPoolsTab && (
        <Tab
          key="liquidityPools"
          name={intl.formatMessage({
            id: ETranslations.global_liquidity,
          })}
        >
          <DelayedFreeze freeze={freezeContent}>
            <LiquidityPoolsTab
              networkId={networkId}
              tokenAddress={liquidityTokenAddress}
              isTokenPending={isTokenPending}
              scrollEnabled={scrollEnabled}
            />
          </DelayedFreeze>
        </Tab>
      ),
      shouldShowHoldersTab && (
        <Tab key="holders" name={holdersTabName}>
          <DelayedFreeze freeze={freezeContent}>
            <Holders
              tokenAddress={tokenAddress}
              networkId={networkId}
              scrollEnabled={scrollEnabled}
            />
          </DelayedFreeze>
        </Tab>
      ),
    ].filter(Boolean);
  }, [
    intl,
    tokenAddress,
    networkId,
    holdersTabName,
    accountAddress,
    portfolioData,
    hasPortfolioAccount,
    isRefreshing,
    isPortfolioPending,
    isPortfolioFailed,
    isTokenPending,
    liquidityTokenAddress,
    isNative,
    isBTCNetwork,
    tokenLogoUrl,
    isStockToken,
    scrollEnabled,
    freezeContent,
    detailKind,
    showTrendingOverview,
    marketAssetDetail,
    isMarketAssetDetailLoading,
    stockId,
    financials,
    hideFinancials,
  ]);

  const tabKeys = useMemo(() => tabs.map((tab) => String(tab.key)), [tabs]);
  const { handleTabChange: trackTabChange } = useBottomTabAnalytics(tabKeys);
  const { preferPosition, recordTabChange } = useMarketDetailPositionTab();
  const positionTabName = intl.formatMessage({
    id: ETranslations.dexmarket_details_myposition,
  });
  const handleTabChange = useCallback(
    (data: { index: number; tabName: string }) => {
      recordTabChange(tabKeys[data.index] === 'portfolio');
      trackTabChange(data);
    },
    [tabKeys, recordTabChange, trackTabChange],
  );

  const tabStyle = useTradingTabStyle(
    MARKET_DETAIL_TAB_BAR_HEIGHT,
    MARKET_TAB_INSET,
  );
  const nativeTabBar = useMemo(() => {
    if (!platformEnv.isNative) return undefined;
    return {
      controlled: true,
      style: {
        ...tabStyle,
        // Match the old label's trailing padding and center it above the
        // 1.5pt underline and 1pt divider, within the same 45pt touch target.
        itemSpacing: getTokenValue('$0.5', 'space'),
        labelOffsetY: -1.25,
      },
      items: tabs.map((tab, index) => {
        const key = String(tab.key);
        const title = key === 'holders' ? holdersTabLabel : tab.props.name;
        return {
          key,
          title,
          accessibilityLabel: title,
          testID: `market-detail-information-tab-${index}`,
        };
      }),
    };
  }, [holdersTabLabel, tabStyle, tabs]);

  const renderTabBar = useCallback(
    (props: IAppPagerTabBarProps) =>
      platformEnv.isNative ? (
        <YStack bg="$bgApp" pointerEvents="box-none">
          {/* Native overlays the sticky slot. Keep its divider above the table columns. */}
          <YStack
            {...MOBILE_TRADING_TAB_BAR_PROPS}
            height={MARKET_DETAIL_TAB_BAR_HEIGHT}
            pointerEvents="none"
          />
          <StickyHeader detailKind={detailKind} />
        </YStack>
      ) : (
        <WebInformationTabsHeader
          {...props}
          holdersTabName={holdersTabName}
          holdersTabLabel={holdersTabLabel}
          detailKind={detailKind}
        />
      ),
    [detailKind, holdersTabLabel, holdersTabName],
  );

  // Reset pager offsets when switching tokens. Stock network
  // hydration and financial tab availability must not remount the chart.
  const tokenKey =
    detailKind === 'stock'
      ? `stock:${stockId ?? ''}`
      : `${networkId}:${tokenAddress}:${isNative ? 'native' : 'token'}`;
  const tabsKey = useMemo(
    () =>
      platformEnv.isNative || detailKind === 'stock'
        ? tokenKey
        : `${tokenKey}:${tabKeys.join('-')}`,
    [detailKind, tabKeys, tokenKey],
  );

  // Stock tabs are independent of the selected token network. Other tab sets
  // wait for it so their header does not remount when the network resolves.
  if (!networkId && detailKind !== 'stock') {
    return pendingHeader ? (
      <YStack>
        {pendingHeader}
        <PendingInformationTabs />
      </YStack>
    ) : null;
  }

  const initialStickyHeight = getStickyHeaderHeight(
    preferPosition ? 'portfolio' : tabKeys[0],
  );
  return (
    <HoldersLayoutProvider>
      <MarketDetailPager
        key={tabsKey}
        initialHeaderHeight={initialHeaderHeight}
        initialStickyHeaderHeight={
          initialHeaderHeight === undefined ? undefined : initialStickyHeight
        }
        getStickyHeaderHeight={
          platformEnv.isNative ? getStickyHeaderHeight : undefined
        }
        scrollEnabled={scrollEnabled}
        renderHeader={renderHeader}
        renderTabBar={renderTabBar}
        nativeTabBar={nativeTabBar}
        // Opens on My position when that was the last tab picked on any detail
        // page; read once when the tabs mount.
        initialTabName={preferPosition ? positionTabName : undefined}
        onTabChange={handleTabChange}
      >
        {tabs}
      </MarketDetailPager>
    </HoldersLayoutProvider>
  );
}
