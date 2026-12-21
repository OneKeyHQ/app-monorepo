import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';

import { useIsFocused, useNavigation } from '@react-navigation/core';
import { BigNumber } from 'bignumber.js';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  Select,
  SizableText,
  Skeleton,
  SkeletonContainer,
  XStack,
  YStack,
  getIsInPageTwoColumn,
  useInPagePane,
  useTheme,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountSelectorTrigger } from '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger';
import { LightweightChart } from '@onekeyhq/kit/src/components/LightweightChart';
import { getChartColorWithAlpha } from '@onekeyhq/kit/src/components/LightweightChart/utils/chartColor';
import { RollingNumberText } from '@onekeyhq/kit/src/components/RollingNumberText';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsActiveOpenOrdersAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  EJotaiContextStoreNames,
  settingsValuePersistAtom,
  usePerpTokenSelectorTabsAtom,
  usePerpsActiveAccountAtom,
  usePerpsComputedAccountValueAtom,
  usePerpsCustomSettingsAtom,
  useSettingsValuePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { IPerpSimplePortfolioTab } from '@onekeyhq/shared/src/routes/perp';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpsAssetPosition,
  IPerpsUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import { MarketWatchListProviderMirrorV2 } from '../../Market/MarketWatchListProviderMirrorV2';
import { BatchedPerpRows } from '../components/BatchedPerpRows';
import { PerpActionButton } from '../components/PerpActionButton';
import { getPortfolioPeriodSummary } from '../components/Portfolio/portfolioStats';
import { SimpleMarketCategories } from '../components/Simple/SimpleMarketCategories';
import { SimpleMarketList } from '../components/Simple/SimpleMarketList';
import { SimpleNetworkAlert } from '../components/Simple/SimpleNetworkAlert';
import { SimpleOrderList } from '../components/Simple/SimpleOrderList';
import { SimpleOrderSummary } from '../components/Simple/SimpleOrderSummary';
import { SimplePortfolioTabs } from '../components/Simple/SimplePortfolioTabs';
import { SimplePositionSummary } from '../components/Simple/SimplePositionCard';
import { simplePerpsCardStyle } from '../components/Simple/simpleStyles';
import { SimpleTwapEntry } from '../components/Simple/SimpleTwapEntry';
import { SimpleValue } from '../components/Simple/SimpleValue';
import { useSimpleMarketFavorites } from '../components/Simple/useSimpleMarketFavorites';
import { usePerpsAccountDisplayState } from '../hooks/usePerpsAccountDisplayState';
import { usePerpsAccountScopedPositionsState } from '../hooks/usePerpsAccountScopedActivePositions';
import { usePerpsAccountScopedActiveTwapOrders } from '../hooks/usePerpsAccountScopedActiveTwapOrders';
import {
  usePerpsAccountScopedCacheAddress,
  usePerpsAccountSelectionState,
} from '../hooks/usePerpsAccountScopedCacheAddress';
import { useShowDepositWithdrawModal } from '../hooks/useShowDepositWithdrawModal';
import { useShowPortfolio } from '../hooks/useShowPortfolio';
import { openPerpPairBesideList } from '../PerpTabLayout/perpTabLayoutState';
import {
  getPerpsAccountScopedListData,
  isPerpsAccountAddressMatched,
} from '../utils/accountScopedData';
import { loadPerpsCachedData } from '../utils/perpsCachedData';
import { simpleUsd } from '../utils/simpleDisplay';
import { getSimpleOrderSummary } from '../utils/simpleOrderSummary';
import {
  buildSimplePerpMarketTabs,
  getPerpTokenSelectorDynamicTabItems,
} from '../utils/tokenSelectorTabs';

import type { IPortfolioTimePeriod } from '../components/Portfolio/portfolioStats';

const PORTFOLIO_PERIOD_OPTIONS: {
  label: ETranslations;
  value: IPortfolioTimePeriod;
}[] = [
  { label: ETranslations.perp_portfolio_period_1d, value: 'day' },
  { label: ETranslations.perp_portfolio_period_1w, value: 'week' },
  { label: ETranslations.perp_portfolio_period_1m, value: 'month' },
  { label: ETranslations.perp_portfolio_period_all, value: 'allTime' },
];

const ACCOUNT_SUMMARY_HEIGHT = 80;
const SIMPLE_MARKETS_CACHE_KEY = 'perpsSimpleMarkets:v1';

// Revalidation and alias polling can return identical data in new objects.
function useStableMarketData<T>(value: T) {
  const previous = useRef(value);
  const stable = useMemo(
    () => (isEqual(previous.current, value) ? previous.current : value),
    [value],
  );
  useEffect(() => {
    previous.current = stable;
  }, [stable]);
  return stable;
}

// Clearing positions on background can otherwise mount all orders behind the
// detail, then remount every position just as its action buttons become ready.
const SimpleHomePortfolio = memo(
  function SimpleHomePortfolio({
    isHomeFocused,
    ...props
  }: ComponentProps<typeof SimplePortfolioTabs> & { isHomeFocused: boolean }) {
    return isHomeFocused ? <SimplePortfolioTabs {...props} /> : null;
  },
  (_, next) => !next.isHomeFocused,
);

const SimpleHomePositionRow = memo(
  function SimpleHomePositionRow({
    item,
    assetId,
    accountAddress,
    onOpen,
  }: {
    item: IPerpsAssetPosition;
    assetId?: number;
    accountAddress?: string;
    onOpen: (coin: string) => void;
  }) {
    return (
      <SimplePositionSummary
        item={item}
        assetId={assetId}
        accountAddress={accountAddress}
        onPress={() => onOpen(item.position.coin)}
      />
    );
  },
  (prev, next) => {
    const a = prev.item.position;
    const b = next.item.position;
    return (
      prev.onOpen === next.onOpen &&
      prev.assetId === next.assetId &&
      prev.accountAddress === next.accountAddress &&
      a.coin === b.coin &&
      a.szi === b.szi &&
      a.positionValue === b.positionValue &&
      a.liquidationPx === b.liquidationPx &&
      a.leverage.type === b.leverage.type &&
      a.leverage.value === b.leverage.value &&
      a.unrealizedPnl === b.unrealizedPnl &&
      a.returnOnEquity === b.returnOnEquity
    );
  },
);

const SimpleHomeOrderRow = memo(function SimpleHomeOrderRow({
  onOpen,
  ...props
}: ComponentProps<typeof SimpleOrderSummary> & {
  onOpen: (coin: string, tab: IPerpSimplePortfolioTab) => void;
}) {
  return (
    <SimpleOrderSummary
      {...props}
      onPress={() => onOpen(props.coin, 'orders')}
    />
  );
});

const SimplePositionRows = memo(function SimplePositionRows({
  positions,
  marketsByCoin,
  accountAddress,
  onOpen,
}: {
  positions: IPerpsAssetPosition[];
  marketsByCoin: ReadonlyMap<string, IPerpsUniverse>;
  accountAddress?: string;
  onOpen: (coin: string) => void;
}) {
  return (
    <BatchedPerpRows>
      {positions.map((item) => (
        <SimpleHomePositionRow
          key={item.position.coin}
          item={item}
          assetId={marketsByCoin.get(item.position.coin)?.assetId}
          accountAddress={accountAddress}
          onOpen={onOpen}
        />
      ))}
    </BatchedPerpRows>
  );
});

function SimpleAccountValueChart({
  data,
  isLoading,
  height,
}: {
  data?: [number, number][];
  isLoading: boolean;
  height: number;
}) {
  const theme = useTheme();
  const chartColor = theme.bgAccent.val;
  if (!data?.length) {
    return isLoading ? <Skeleton height={height} width="100%" /> : null;
  }

  return (
    <YStack gap="$1" pointerEvents="none">
      <LightweightChart
        data={data}
        height={height}
        seriesType="dotted-area"
        lineColor={chartColor}
        secondaryLineData={data}
        secondaryLineColor={chartColor}
        secondaryLineWidth={3}
        topColor={getChartColorWithAlpha(chartColor, 0.1)}
        bottomColor={getChartColorWithAlpha(chartColor, 0)}
        lineWidth={3}
        showTimeScale={false}
        showPriceScale={false}
        showLastPointMarker={false}
        pulseLastPoint={false}
      />
    </YStack>
  );
}

function PerpSimpleLayoutContent() {
  const intl = useIntl();
  const [{ hideValue }] = useSettingsValuePersistAtom();
  const toggleAssetVisibility = useCallback(async () => {
    const settings = await settingsValuePersistAtom.get();
    await settingsValuePersistAtom.set({ hideValue: !settings.hideValue });
  }, []);
  const navigation = useAppNavigation();
  const isBesideDetail = useInPagePane() === 'primary';
  const { showAccountSelector } = useAccountSelectorTrigger({
    num: 0,
    showConnectWalletModalInDappMode: true,
  });
  const { isFocused } = useNavigation();
  const isHomeFocused = useIsFocused();
  const actions = useHyperliquidActions();
  const [refreshing, setRefreshing] = useState(false);
  const refreshInProgressRef = useRef(false);
  const [accountSummaryHeight, setAccountSummaryHeight] = useState(
    ACCOUNT_SUMMARY_HEIGHT,
  );
  const [account] = usePerpsActiveAccountAtom();
  const { isAccountSelectionResolved, isAccountSelectionPending } =
    usePerpsAccountSelectionState();
  const address = isAccountSelectionResolved ? account.accountAddress : null;
  const hasAccount = Boolean(address);
  const [timePeriod, setTimePeriod] = useState<IPortfolioTimePeriod>('week');
  const { showPortfolio } = useShowPortfolio({
    initialTimePeriod: timePeriod,
    initialChartType: 'accountValue',
  });
  const accountHistoryCacheKey = address
    ? `perpsSimplePortfolio:v3:${address.toLowerCase()}`
    : undefined;
  const {
    result: accountHistory,
    isLoading: isAccountHistoryLoading,
    run: refreshAccountHistory,
  } = usePromiseResult(
    async () => {
      if (!address) return undefined;
      return loadPerpsCachedData(accountHistoryCacheKey, async () => {
        const portfolioData =
          await backgroundApiProxy.serviceHyperliquid.getPortfolioHistory({
            address,
          });
        return { address, portfolioData };
      });
    },
    [address, accountHistoryCacheKey],
    {
      watchLoading: true,
      pollingInterval: 60_000,
      undefinedResultIfError: true,
      swrKey: accountHistoryCacheKey,
    },
  );
  const currentAccountHistory = useMemo(() => {
    if (!address || accountHistory?.address !== address) return undefined;
    return getPortfolioPeriodSummary(accountHistory.portfolioData, timePeriod);
  }, [accountHistory, address, timePeriod]);
  const pnl = currentAccountHistory?.pnl;
  let pnlColor: '$textSubdued' | '$textSuccess' | '$textCritical' =
    '$textSubdued';
  if (pnl !== undefined && pnl > 0) pnlColor = '$textSuccess';
  if (pnl !== undefined && pnl < 0) pnlColor = '$textCritical';
  const [value] = usePerpsComputedAccountValueAtom();
  const { displayReady, snapshotEntry, selectedWalletAccount } =
    usePerpsAccountDisplayState();
  const accountScopedAddress = usePerpsAccountScopedCacheAddress();
  const selectedAccount = selectedWalletAccount.ready
    ? selectedWalletAccount.account
    : undefined;
  // A connected wallet gets a scoped address only after Perps catches up. Its
  // saved total can already match the wallet's own address on a cold start.
  const savedTotalAddress =
    accountScopedAddress ??
    (selectedAccount?.id &&
    accountUtils.isExternalAccount({ accountId: selectedAccount.id })
      ? selectedAccount.address
      : undefined);
  const savedAccountValue =
    typeof snapshotEntry?.hasOutcomeBalances === 'boolean' &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: savedTotalAddress,
      dataAccountAddress: snapshotEntry.account.accountAddress,
    })
      ? snapshotEntry.accountValue
      : undefined;
  const { activePositions: livePositions, accountAddress: positionOwner } =
    usePerpsAccountScopedPositionsState();
  // Backgrounding clears positions until a fresh snapshot arrives. Keep showing
  // the same account's last rows meanwhile; the detail still waits for the live
  // position before offering any action.
  const lastOwnedPositions = useRef<
    { owner: string; positions: IPerpsAssetPosition[] } | undefined
  >(undefined);
  useEffect(() => {
    if (positionOwner) {
      lastOwnedPositions.current = {
        owner: positionOwner,
        positions: livePositions,
      };
    }
  }, [livePositions, positionOwner]);
  const positions = useMemo(() => {
    const last = lastOwnedPositions.current;
    return !positionOwner &&
      last &&
      (isAccountSelectionPending || hasAccount) &&
      isPerpsAccountAddressMatched({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: last.owner,
      })
      ? last.positions
      : livePositions;
  }, [
    accountScopedAddress,
    hasAccount,
    isAccountSelectionPending,
    livePositions,
    positionOwner,
  ]);
  const hasPositionSnapshot =
    Boolean(positionOwner) || positions !== livePositions;
  const leverageByCoin = useMemo(
    () =>
      new Map(
        positions.map(({ position }) => [
          position.coin,
          position.leverage.value,
        ]),
      ),
    [positions],
  );
  const [perpOrders] = usePerpsActiveOpenOrdersAtom();
  const { twapOrders } =
    usePerpsAccountScopedActiveTwapOrders(accountScopedAddress);
  const openOrders = getPerpsAccountScopedListData({
    activeAccountAddress: accountScopedAddress,
    dataAccountAddress: perpOrders.accountAddress,
    data: perpOrders.openOrders.filter(
      (order) => !isSpotInstrument(order.coin),
    ),
  });
  const activeTwapOrders = twapOrders.filter(
    (order) => !isSpotInstrument(order.state.coin),
  );
  const favorites = useSimpleMarketFavorites();
  const { coins } = favorites;
  const [dynamicTabs] = usePerpTokenSelectorTabsAtom();
  const { result: fetchedAliases } = usePromiseResult(
    () => backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases(),
    [],
    { pollingInterval: 30_000 },
  );
  const [activeMarketTab, setActiveMarketTab] = useState('perps');
  const { showDepositWithdrawModal, isDepositDisabled } =
    useShowDepositWithdrawModal('accountPanel');
  const {
    result: fetchedMarkets,
    isLoading,
    run: refreshMarkets,
  } = usePromiseResult(
    () =>
      loadPerpsCachedData(SIMPLE_MARKETS_CACHE_KEY, async () => {
        const service = backgroundApiProxy.serviceHyperliquid;
        const result = await service.refreshTradingMeta().then(
          () => service.getTradingUniverse(),
          async (error: unknown) => {
            const cached = await service.getTradingUniverse();
            if (!cached.universesByDex.some((items) => items.length))
              throw error;
            return cached;
          },
        );
        return (
          result.universesByDex
            ?.flat()
            .filter((market) => !market.isDelisted) ?? []
        );
      }),
    [],
    {
      watchLoading: true,
      undefinedResultIfError: true,
      revalidateOnReconnect: true,
      swrKey: SIMPLE_MARKETS_CACHE_KEY,
      swrShouldPersist: (result) => result.length > 0,
    },
  );
  const markets = useStableMarketData(fetchedMarkets);
  const tokenSearchAliases = useStableMarketData(fetchedAliases);
  const handleRefresh = useCallback(async () => {
    if (refreshInProgressRef.current) return;
    refreshInProgressRef.current = true;
    setRefreshing(true);
    try {
      await Promise.all([
        actions.current.refreshAllPerpsData(),
        actions.current.loadTwapData(),
        refreshAccountHistory(),
        refreshMarkets(),
      ]);
    } catch (error) {
      errorToastUtils.toastIfError(error);
    } finally {
      refreshInProgressRef.current = false;
      setRefreshing(false);
    }
  }, [actions, refreshAccountHistory, refreshMarkets]);
  const categoryTabs = useMemo(() => {
    return buildSimplePerpMarketTabs({
      serverTabs: dynamicTabs,
      availableTokenNames: markets?.map((market) => market.name),
      fixedTabNames: {
        favorites: intl.formatMessage({ id: ETranslations.global_watchlist }),
        all: intl.formatMessage({ id: ETranslations.global_all }),
        perps: intl.formatMessage({
          id: ETranslations.perps_token_selector_perps,
        }),
        spot: intl.formatMessage({ id: ETranslations.dexmarket_spot }),
      },
    });
  }, [dynamicTabs, intl, markets]);
  const selectedMarketTab =
    categoryTabs.find((tab) => tab.tabId === activeMarketTab) ??
    categoryTabs.find((tab) => tab.tabId === 'perps') ??
    categoryTabs[0];
  useEffect(() => {
    if (!isHomeFocused) return;
    const currentActions = actions.current;
    currentActions.markAllAssetCtxsRequired();
    return () => {
      currentActions.markAllAssetCtxsNotRequired();
    };
  }, [actions, isHomeFocused]);
  const marketsByCoin = useMemo(
    () => new Map(markets?.map((market) => [market.name, market])),
    [markets],
  );
  const favoriteMarkets = useMemo(() => {
    return Array.from(coins).flatMap((coin) => {
      const market = marketsByCoin.get(coin);
      return market ? [market] : [];
    });
  }, [coins, marketsByCoin]);
  const marketCategories = useMemo(() => {
    const items = (markets ?? []).map((market) => ({
      tokenName: market.name,
      market,
    }));
    return categoryTabs.map((tab) => {
      let categoryMarkets: IPerpsUniverse[];
      if (tab.tabId === 'perps') categoryMarkets = markets ?? [];
      else if (tab.tabId === 'favorites') categoryMarkets = favoriteMarkets;
      else {
        categoryMarkets = getPerpTokenSelectorDynamicTabItems({
          items,
          tokens: tab.tokens,
        }).map((item) => item.market);
      }
      return { id: tab.tabId, markets: categoryMarkets };
    });
  }, [categoryTabs, favoriteMarkets, markets]);
  const [{ simpleMarketChartMode }] = usePerpsCustomSettingsAtom();
  const open = useCallback(
    (coin: string, initialPortfolioTab?: IPerpSimplePortfolioTab) => {
      if (!isFocused()) return;
      try {
        if (simpleMarketChartMode !== 'candles') {
          void import('../utils/simpleChartHistory')
            .then(({ getFreshHistory, fetchHistory }) =>
              getFreshHistory(coin, '1D')
                ? undefined
                : fetchHistory(coin, '1D'),
            )
            .catch(() => undefined);
        }
        // The focused destination owns market loading and cancellation. Opening
        // its shell must not wait for background metadata or subscription work.
        const params = { coin, initialPortfolioTab };
        if (getIsInPageTwoColumn()) {
          openPerpPairBesideList(params);
        } else {
          navigation.pushModal(EModalRoutes.PerpModal, {
            screen: EModalPerpRoutes.MobilePerpSimpleMarket,
            params,
          });
        }
      } catch (error) {
        errorToastUtils.toastIfError(error);
      }
    },
    [isFocused, navigation, simpleMarketChartMode],
  );
  const isBalancePending =
    isAccountSelectionPending || (hasAccount && value?.isLoading !== false);
  // Like the Pro header, show the saved value for this account until the live balance is ready.
  const snapshotAccountValue =
    isBalancePending || (hasAccount && !displayReady.summaryReady)
      ? savedAccountValue
      : undefined;
  const isEmptyAccount =
    hasAccount &&
    !isBalancePending &&
    !value?.hasOutcomeBalances &&
    value?.accountValue !== undefined &&
    new BigNumber(value.accountValue).lte(0);
  const positionCount =
    accountScopedAddress && !hasPositionSnapshot ? undefined : positions.length;
  const orderCount = openOrders.length + activeTwapOrders.length;
  // All active TWAPs share one entry row.
  const orderRowCount = openOrders.length + (activeTwapOrders.length ? 1 : 0);
  // Without known positions, SimplePortfolioTabs shows only orders.
  // A saved balance alone doesn't imply any open positions.
  let previewRowCount = 0;
  if (
    hasAccount ||
    (isAccountSelectionPending && savedAccountValue !== undefined)
  ) {
    previewRowCount = Math.min(
      positionCount || (isEmptyAccount ? 0 : orderRowCount),
      6,
    );
  }
  const accountValue = simpleUsd(
    snapshotAccountValue ?? (hasAccount ? value?.accountValue : undefined),
  );
  const pnlAmount = hasAccount ? simpleUsd(pnl) : '--';
  const pnlPercent =
    hasAccount && currentAccountHistory?.pnlPercent !== undefined
      ? `${currentAccountHistory.pnlPercent > 0 ? '+' : ''}${currentAccountHistory.pnlPercent.toFixed(2)}%`
      : undefined;
  const pnlDisplay = pnlPercent ? `${pnlAmount} (${pnlPercent})` : pnlAmount;
  const availableUsdc = hasAccount ? simpleUsd(value?.availableUsdc) : '--';
  // The hook starts with undefined loading state before its first effect runs.
  const isMarketsPending = !markets && isLoading !== false;
  const marketEmptyState = useMemo(
    () => (
      <YStack gap="$3">
        {!markets && isLoading === false ? (
          <Button
            testID="PerpSimpleLayout-7"
            minHeight={48}
            size="large"
            onPress={refreshMarkets}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        ) : null}
        {markets ? (
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            textAlign="center"
            py="$6"
          >
            {intl.formatMessage({ id: ETranslations.global_no_data })}
          </SizableText>
        ) : null}
      </YStack>
    ),
    [markets, isLoading, refreshMarkets, intl],
  );
  // Market can select this pre-mounted tab and open a detail in the same
  // frame. Don't build every native category behind it. Once shown, keep the
  // lists mounted to preserve their scroll positions across later visits.
  const [hasShownHome, setHasShownHome] = useState(
    !platformEnv.isNative || isBesideDetail,
  );
  useEffect(() => {
    if (hasShownHome || !isHomeFocused) return;
    const frame = requestAnimationFrame(() => {
      if (isFocused()) setHasShownHome(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [hasShownHome, isFocused, isHomeFocused]);
  if (!hasShownHome && !isBesideDetail && !isHomeFocused) return null;
  return (
    <SimpleMarketList
      hasShownHome={hasShownHome || isBesideDetail}
      favorites={favorites}
      categories={marketCategories}
      selectedCategoryId={selectedMarketTab.tabId}
      isHomeFocused={isHomeFocused}
      tokenSearchAliases={tokenSearchAliases}
      onOpen={open}
      onCategoryChange={setActiveMarketTab}
      refreshing={refreshing}
      onRefresh={handleRefresh}
      renderOverview={(preview) => (
        <YStack p="$5" pb="$1" gap="$6">
          <SimpleNetworkAlert />
          <YStack
            gap="$4"
            px="$5"
            py="$4"
            {...simplePerpsCardStyle}
            borderRadius="$6"
          >
            <XStack alignItems="stretch" gap="$4">
              <YStack flex={1} minWidth={0} gap="$1">
                <YStack
                  gap="$1"
                  // Reserve both PnL lines before the period selector wraps.
                  minHeight={
                    platformEnv.isNative ? ACCOUNT_SUMMARY_HEIGHT : undefined
                  }
                  onLayout={(event) => {
                    const height = Math.ceil(event.nativeEvent.layout.height);
                    if (height > 0) setAccountSummaryHeight(height);
                  }}
                >
                  <XStack
                    testID="perps-simple-toggle-assets"
                    alignSelf="flex-start"
                    maxWidth="100%"
                    minWidth={0}
                    borderRadius="$3"
                    px="$1"
                    py="$0.5"
                    mx="$-1"
                    my="$-0.5"
                    focusable={!preview}
                    accessibilityRole="button"
                    accessibilityLabel={intl.formatMessage({
                      id: hideValue
                        ? ETranslations.perp_simple_show_assets__action
                        : ETranslations.perp_simple_hide_assets__action,
                    })}
                    hoverStyle={{ bg: '$bgHover' }}
                    pressStyle={{ bg: '$bgActive' }}
                    focusVisibleStyle={{
                      outlineColor: '$focusRing',
                      outlineWidth: 2,
                      outlineOffset: 0,
                      outlineStyle: 'solid',
                    }}
                    onPress={preview ? undefined : toggleAssetVisibility}
                  >
                    <SkeletonContainer
                      isLoading={
                        !hideValue &&
                        isBalancePending &&
                        snapshotAccountValue === undefined
                      }
                      width="$24"
                      height="$8"
                    >
                      <RollingNumberText
                        animated={!preview}
                        key={address}
                        size="$heading4xl"
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        flexShrink={1}
                      >
                        {hideValue ? '****' : accountValue}
                      </RollingNumberText>
                    </SkeletonContainer>
                  </XStack>
                  <XStack gap="$1" alignItems="center" flexWrap="wrap">
                    <SkeletonContainer
                      isLoading={
                        !hideValue &&
                        (isAccountSelectionPending ||
                          (hasAccount &&
                            isAccountHistoryLoading !== false &&
                            !currentAccountHistory))
                      }
                      width="$12"
                      height="$3"
                    >
                      <RollingNumberText
                        animated={!preview}
                        key={address}
                        size={
                          !hideValue && pnlAmount.length > 10
                            ? '$bodyXsMedium'
                            : '$bodySmMedium'
                        }
                        color={hideValue ? '$textSubdued' : pnlColor}
                        numberOfLines={1}
                        flexShrink={1}
                        adjustsFontSizeToFit
                      >
                        {hideValue ? '****' : pnlDisplay}
                      </RollingNumberText>
                    </SkeletonContainer>
                    <Select
                      testID="perps-simple-pnl-period"
                      title={intl.formatMessage({
                        id: ETranslations.global_time_range,
                      })}
                      items={PORTFOLIO_PERIOD_OPTIONS.map(
                        ({ label, value: period }) => ({
                          label: intl.formatMessage({ id: label }),
                          value: period,
                        }),
                      )}
                      value={timePeriod}
                      onChange={setTimePeriod}
                      placement="bottom-start"
                      floatingPanelProps={{ width: 160 }}
                      renderTrigger={({ onPress, label }) => (
                        <XStack
                          testID="perps-simple-pnl-period-trigger"
                          alignItems="center"
                          gap="$1"
                          borderRadius="$1"
                          px="$0.5"
                          py="$1"
                          my="$-1"
                          onPress={onPress}
                          cursor="pointer"
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`${label} ${intl.formatMessage({ id: ETranslations.perp_position_pnl_mobile })}`}
                          hoverStyle={{ bg: '$bgHover' }}
                          pressStyle={{ bg: '$bgActive' }}
                        >
                          <SizableText size="$bodyXs" color="$textSubdued">
                            {label}{' '}
                            {intl.formatMessage({
                              id: ETranslations.perp_position_pnl_mobile,
                            })}
                          </SizableText>
                          <Icon
                            name="ChevronTriangleDownSmallSolid"
                            size="$3"
                            color="$iconSubdued"
                          />
                        </XStack>
                      )}
                    />
                  </XStack>
                </YStack>
              </YStack>
              <YStack width="38%" minWidth={0} gap="$1">
                {preview ? <Skeleton flex={1} width="100%" /> : null}
                {!preview && address ? (
                  <Button
                    testID="perps-simple-account-chart"
                    width="100%"
                    alignSelf="flex-end"
                    minWidth={0}
                    flex={1}
                    minHeight={0}
                    mx="$0"
                    my="$0"
                    px="$0"
                    py="$0"
                    borderRadius="$2"
                    overflow="hidden"
                    variant="tertiary"
                    childrenAsText={false}
                    accessibilityLabel={intl.formatMessage({
                      id: ETranslations.global_portfolio,
                    })}
                    hoverStyle={{ bg: 'transparent' }}
                    pressStyle={{ bg: 'transparent' }}
                    onPress={showPortfolio}
                  >
                    <YStack
                      position="absolute"
                      top={0}
                      bottom={0}
                      left={0}
                      right={0}
                      pointerEvents="none"
                    >
                      <SimpleAccountValueChart
                        key={address}
                        data={currentAccountHistory?.chart}
                        isLoading={Boolean(isAccountHistoryLoading)}
                        height={accountSummaryHeight}
                      />
                    </YStack>
                  </Button>
                ) : null}
              </YStack>
            </XStack>
            <SimpleValue
              testID="perps-simple-available-balance"
              compact
              label={`${intl.formatMessage({
                id: ETranslations.perp_available_balance,
              })} (USDC)`}
              value={hideValue ? '****' : availableUsdc}
              loading={
                !hideValue &&
                (isAccountSelectionPending ||
                  (hasAccount && value?.availableUsdc === undefined))
              }
            />
            {preview ? (
              <XStack gap="$3">
                <Skeleton flex={1} height={48} radius="round" />
                <Skeleton flex={1} height={48} radius="round" />
              </XStack>
            ) : (
              <XStack gap="$3">
                <PerpActionButton
                  testID={
                    account.accountAddress
                      ? 'PerpSimpleLayout-1'
                      : 'perps-simple-connect-wallet'
                  }
                  flex={1}
                  size="medium"
                  minHeight={48}
                  borderRadius="$full"
                  variant="accent"
                  loading={isAccountSelectionPending}
                  disabled={
                    isAccountSelectionPending ||
                    (hasAccount && isDepositDisabled)
                  }
                  onPress={
                    account.accountAddress
                      ? () => showDepositWithdrawModal('deposit')
                      : showAccountSelector
                  }
                >
                  {intl.formatMessage({
                    id: account.accountAddress
                      ? ETranslations.perp_trade_deposit
                      : ETranslations.global_connect_wallet,
                  })}
                </PerpActionButton>
                {hasAccount && !isEmptyAccount ? (
                  <Button
                    testID="PerpSimpleLayout-2"
                    flex={1}
                    size="medium"
                    minHeight={48}
                    borderRadius="$full"
                    variant="secondary"
                    disabled={accountUtils.isWatchingAccount({
                      accountId: account.accountId ?? '',
                    })}
                    onPress={() => showDepositWithdrawModal('withdraw')}
                  >
                    {intl.formatMessage({
                      id: ETranslations.perp_trade_withdraw,
                    })}
                  </Button>
                ) : null}
              </XStack>
            )}
          </YStack>
          {preview && previewRowCount > 0 ? (
            <YStack gap="$3">
              <YStack height={44} justifyContent="center">
                <Skeleton height="$4" width="$24" />
              </YStack>
              {Array.from({ length: previewRowCount }, (_, index) => (
                <Skeleton key={index} height={72} borderRadius="$6" />
              ))}
            </YStack>
          ) : null}
          {!preview ? (
            <>
              <SimpleHomePortfolio
                key={accountScopedAddress}
                isHomeFocused={isHomeFocused}
                positionCount={positionCount}
                orderCount={orderCount}
                testIDPrefix="perps-simple"
              >
                {(activePortfolioTab) => (
                  <>
                    {activePortfolioTab === 'orders' ? (
                      <SimpleOrderList>
                        <BatchedPerpRows>
                          {openOrders.map((order) => (
                            <SimpleHomeOrderRow
                              key={order.oid}
                              {...getSimpleOrderSummary(order)}
                              accountAddress={accountScopedAddress}
                              leverage={leverageByCoin.get(order.coin)}
                              hideValue={hideValue}
                              onOpen={open}
                            />
                          ))}
                        </BatchedPerpRows>
                        <SimpleTwapEntry count={activeTwapOrders.length} />
                      </SimpleOrderList>
                    ) : null}
                    {activePortfolioTab === 'positions' &&
                    positions.length > 0 ? (
                      <SimplePositionRows
                        positions={positions}
                        marketsByCoin={marketsByCoin}
                        accountAddress={positionOwner}
                        onOpen={open}
                      />
                    ) : null}
                  </>
                )}
              </SimpleHomePortfolio>
              <SizableText size="$headingLg">
                {intl.formatMessage({ id: ETranslations.explore_explore })}
              </SizableText>
            </>
          ) : null}
        </YStack>
      )}
      renderCategories={(onSelect, indexDecimal) => (
        <SimpleMarketCategories
          tabs={categoryTabs}
          isLoading={dynamicTabs === null}
          selectedId={selectedMarketTab.tabId}
          onSelect={onSelect}
          indexDecimal={indexDecimal}
        />
      )}
      emptyState={isMarketsPending ? undefined : marketEmptyState}
    />
  );
}

export default function PerpSimpleLayout() {
  return (
    <MarketWatchListProviderMirrorV2
      storeName={EJotaiContextStoreNames.marketWatchListV2}
    >
      <PerpSimpleLayoutContent />
    </MarketWatchListProviderMirrorV2>
  );
}
