import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Badge,
  Icon,
  SizableText,
  Tab,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { TabBar, TabBarItem } from '@onekeyhq/components/src/composite/TabBar';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type { IAppPagerTabBarProps } from '@onekeyhq/kit/src/components/AppPager/types';
import { useMarketTransactionsRealtimePauseAtom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { isHoldersTabSupported } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  NUMBER_FORMATTER,
  formatDisplayNumber,
} from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketAccountPortfolioItem } from '@onekeyhq/shared/types/marketV2';

import { useMarketDetailPositionTab } from '../../../hooks/useMarketDetailPositionTab';
import { useTokenDetail } from '../../../hooks/useTokenDetail';
import { TokenLiquidityPools } from '../../TokenLiquidityPools';
import { Holders } from '../components/Holders';
import { HoldersLayoutProvider } from '../components/Holders/HoldersLayoutContext';
import { Portfolio } from '../components/Portfolio';
import { TransactionsHistory } from '../components/TransactionsHistory';
import { MAX_BUFFERED_TRANSACTIONS } from '../components/TransactionsHistory/hooks/transactionBufferUtils';
import { useBottomTabAnalytics } from '../hooks/useBottomTabAnalytics';

import { MarketDetailScrollView } from './MarketDetailScrollView';
import { StickyHeader } from './StickyHeader';

function UpdatesArrowIcon() {
  return <Icon name="ArrowTopSolid" size="$3.5" color="$iconInverse" />;
}

function DesktopInformationTabsHeader({
  holdersTabLabel,
  holdersTabName,
  ...props
}: IAppPagerTabBarProps & {
  holdersTabLabel: string;
  holdersTabName: string;
}) {
  const [realtimePauseState] = useMarketTransactionsRealtimePauseAtom();
  const intl = useIntl();
  const hasBufferedUpdates =
    realtimePauseState.isPaused && realtimePauseState.bufferedCount > 0;
  const updatesAmount = realtimePauseState.hasBufferOverflow
    ? `${MAX_BUFFERED_TRANSACTIONS}+`
    : String(realtimePauseState.bufferedCount);
  const updatesText = intl.formatMessage(
    { id: ETranslations.marketdex_new_updates },
    { amount: updatesAmount },
  );
  const { resumeRealtimeUpdates, scrollTransactionsToTop } = realtimePauseState;
  const handleUpdatesPress = useCallback(() => {
    resumeRealtimeUpdates?.();
    scrollTransactionsToTop?.();
  }, [resumeRealtimeUpdates, scrollTransactionsToTop]);
  const renderTabBarItem = useCallback(
    (itemProps: React.ComponentProps<typeof TabBarItem>, index: number) => (
      <TabBarItem
        key={itemProps.name}
        {...itemProps}
        testID={`market-detail-information-tab-${index}`}
        label={
          itemProps.name === holdersTabName ? holdersTabLabel : itemProps.name
        }
      />
    ),
    [holdersTabLabel, holdersTabName],
  );

  return (
    <YStack
      className="market-transactions-sticky-header"
      bg="$bgApp"
      pointerEvents="box-none"
      position={'sticky' as any}
      top={0}
      zIndex={10}
      overflow="visible"
    >
      {/* Figma 25593:18628: the TabBar's defaults already match the redesigned
          tabs ($bodyLgMedium text, 2px active indicator on the item) — only the
          full-width divider under the row is off spec. */}
      <TabBar {...props} divider={false} renderItem={renderTabBarItem} />
      {realtimePauseState.isPaused ? (
        <Badge
          position="absolute"
          right="$4"
          top={12}
          zIndex={30}
          badgeType="warning"
          badgeSize="sm"
          gap="$1.5"
          justifyContent="center"
          pointerEvents="none"
        >
          <Icon name="PauseOutline" size="$4" color="$iconCaution" />
          <Badge.Text>
            {intl.formatMessage({ id: ETranslations.marketdex_paused })}
          </Badge.Text>
        </Badge>
      ) : null}
      <StickyHeader />
      {hasBufferedUpdates ? (
        <XStack
          position="absolute"
          left={0}
          right={0}
          bottom={-30}
          zIndex={20}
          justifyContent="center"
          pointerEvents="box-none"
        >
          <XStack
            px="$3"
            py="$1"
            gap="$1"
            alignItems="center"
            borderRadius="$full"
            bg="$bgInverse"
            elevation={8}
            shadowColor="black"
            shadowOffset={{ width: 0, height: 4 }}
            shadowOpacity={0.2}
            shadowRadius={12}
            cursor="pointer"
            hoverStyle={{ opacity: 0.9 }}
            pressStyle={{ opacity: 0.8 }}
            pointerEvents="auto"
            onMouseEnter={realtimePauseState.handleRealtimePauseHoverIn}
            onMouseLeave={realtimePauseState.handleRealtimePauseHoverOut}
            onPress={handleUpdatesPress}
          >
            <UpdatesArrowIcon />
            <SizableText size="$bodySmMedium" color="$textInverse">
              {updatesText}
            </SizableText>
          </XStack>
        </XStack>
      ) : null}
    </YStack>
  );
}

interface IDesktopInformationTabsProps {
  scrollHost?: HTMLElement | null;
  portfolioData: IMarketAccountPortfolioItem[];
  accountAddress?: string;
  isRefreshing?: boolean;
  // The first holdings result for this token is not back yet.
  isPortfolioPending?: boolean;
  isPortfolioFailed?: boolean;
  isBTCNetwork?: boolean;
  tokenLogoUrl?: string;
}

export function DesktopInformationTabs({
  scrollHost,
  portfolioData,
  accountAddress,
  isRefreshing,
  isPortfolioPending,
  isPortfolioFailed,
  isBTCNetwork,
  tokenLogoUrl,
}: IDesktopInformationTabsProps) {
  const intl = useIntl();
  const { tokenAddress, networkId, tokenDetail, isNative, isStockToken } =
    useTokenDetail();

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

  const tabs = useMemo(() => {
    // Check if current network supports holders tab (not available for native tokens)
    const shouldShowHoldersTab = !isNative && isHoldersTabSupported(networkId);
    // BTC network doesn't show transactions tab
    const shouldShowTransactionsTab = !isBTCNetwork;
    const shouldShowLiquidityPoolsTab = !isNative && !isStockToken;

    const items = [
      shouldShowTransactionsTab && (
        <Tab
          key="transactions"
          name={intl.formatMessage({
            id: ETranslations.dexmarket_details_transactions,
          })}
        >
          <TransactionsHistory
            tokenAddress={tokenAddress}
            networkId={networkId}
          />
        </Tab>
      ),
      <Tab
        key="portfolio"
        name={intl.formatMessage({
          id: ETranslations.dexmarket_details_myposition,
        })}
      >
        <Portfolio
          isStock={isStockToken}
          portfolioData={portfolioData}
          isRefreshing={isRefreshing}
          isPending={isPortfolioPending}
          isFailed={isPortfolioFailed}
          accountAddress={accountAddress}
          tokenLogoUrl={tokenLogoUrl}
          isMarketDetail
        />
      </Tab>,
      shouldShowLiquidityPoolsTab && (
        <Tab
          key="liquidityPools"
          name={intl.formatMessage({
            id: ETranslations.global_liquidity,
          })}
        >
          <MarketDetailScrollView>
            <TokenLiquidityPools
              showTitle={false}
              variant="desktop"
              px="$0"
              pt="$0"
              pb="$4"
            />
          </MarketDetailScrollView>
        </Tab>
      ),
      shouldShowHoldersTab && (
        <Tab key="holders" name={holdersTabName}>
          <Holders tokenAddress={tokenAddress} networkId={networkId} />
        </Tab>
      ),
    ].filter(Boolean);
    return items;
  }, [
    networkId,
    accountAddress,
    intl,
    tokenAddress,
    portfolioData,
    isRefreshing,
    isPortfolioPending,
    isPortfolioFailed,
    holdersTabName,
    isNative,
    tokenLogoUrl,
    isBTCNetwork,
    isStockToken,
  ]);

  const tabKeys = useMemo(() => tabs.map((tab) => String(tab.key)), [tabs]);
  const { handleTabChange: trackTabChange } = useBottomTabAnalytics(tabKeys);
  const { preferPosition, recordTabChange } = useMarketDetailPositionTab();
  const positionTabName = intl.formatMessage({
    id: ETranslations.dexmarket_details_myposition,
  });
  const handleTabChange = useCallback(
    (data: { index: number; tabName: string }) => {
      recordTabChange(data.tabName === positionTabName);
      trackTabChange(data);
    },
    [positionTabName, recordTabChange, trackTabChange],
  );

  const renderTabBar = useCallback(
    (props: IAppPagerTabBarProps) => (
      <DesktopInformationTabsHeader
        {...props}
        holdersTabName={holdersTabName}
        holdersTabLabel={holdersTabLabel}
      />
    ),
    [holdersTabLabel, holdersTabName],
  );

  const pages = useMemo(
    () =>
      tabs.map((tab) => ({
        key: String(tab.key),
        name: tab.props.name,
        children: tab.props.children,
      })),
    [tabs],
  );

  // Generate unique key based on tabs composition
  const tabsKey = useMemo(() => tabKeys.join('-'), [tabKeys]);

  // Hide entire component if no networkId
  if (!networkId) {
    return null;
  }

  return (
    <HoldersLayoutProvider>
      <AppPager
        testID="market-detail-information-pager"
        key={tabsKey}
        renderTabBar={renderTabBar}
        // Opens on My position when that was the last tab picked on any detail
        // page; read once when the tabs mount.
        initialTabName={preferPosition ? positionTabName : undefined}
        onTabChange={handleTabChange}
        pages={pages}
        externalScrollHost={scrollHost}
        animationEnabled={false}
      />
    </HoldersLayoutProvider>
  );
}
