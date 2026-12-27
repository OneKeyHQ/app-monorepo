import { useCallback, useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  DebugRenderTracker,
  Icon,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EdgeArrowScrollView } from '@onekeyhq/kit/src/components/EdgeArrowScrollView';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsActiveOpenOrdersAtom,
  usePerpsActivePositionAtom,
  useTradeRouteViewStateAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsAbstractionModeAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountSummaryAtom,
  usePerpsPendingInfoPanelTabAtom,
  useSpotActiveOpenOrdersAtom,
  useSpotBalancesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';

import { usePerpsAccountScopedActiveTwapOrders } from '../../hooks/usePerpsAccountScopedActiveTwapOrders';
import { usePerpsAccountScopedCacheAddress } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { useShowUnifoldDepositTracker } from '../../hooks/useShowDepositWithdrawModal';
import { useTradeHistoryFilters } from '../../hooks/useTradeHistoryFilters';
import { useVisibleSpotHoldingsCount } from '../../hooks/useVisibleSpotHoldingsCount';
import { isHyperLiquidUnifiedAccountMode } from '../../utils';
import { getPerpsAccountScopedListData } from '../../utils/accountScopedData';

import { FundingHistoryFilterToolbar } from './Components/FundingHistoryFilterToolbar';
import { HideSmallSpotHoldingsCheckbox } from './Components/HideSmallSpotHoldingsCheckbox';
import { TradesHistoryFilterToolbar } from './Components/TradesHistoryFilterToolbar';
import {
  type IFundingHistoryMarketOption,
  type IFundingHistorySideFilter,
  reconcileFundingHistoryMarketOptions,
} from './fundingHistoryDisplay';
import { PerpAccountList } from './List/PerpAccountList';
import { PerpFundingHistoryList } from './List/PerpFundingHistoryList';
import { PerpOpenOrdersList } from './List/PerpOpenOrdersList';
import { PerpPositionsList } from './List/PerpPositionsList';
import { PerpTradesHistoryList } from './List/PerpTradesHistoryList';
import { PerpTwapList } from './List/PerpTwapList';
import { SpotBalanceList } from './List/SpotBalanceList';

const tabNameToTranslationKey: Partial<Record<string, ETranslations>> = {
  'Positions': ETranslations.perp_position_title,
  'Open Orders': ETranslations.perp_open_orders_title,
  'TWAP': ETranslations.perp_twap_orders__title,
  'Trades History': ETranslations.perp_trades_history_title,
  'Funding': ETranslations.perp_position_funding_2,
  'Account': ETranslations.perp_account_history,
  'Balances': ETranslations.perp_holdings_tokens,
};

const ORDER_INFO_TABS = [
  'Balances',
  'Positions',
  'Open Orders',
  'TWAP',
  'Trades History',
  'Funding',
  'Account',
] as const;

type IOrderInfoTabName = (typeof ORDER_INFO_TABS)[number];

function DesktopHoldingsTabCount({
  isHighlighted,
}: {
  isHighlighted: boolean;
}) {
  const [{ balances }] = useSpotBalancesAtom();
  const [accountSummary] = usePerpsActiveAccountSummaryAtom();
  const [currentUser] = usePerpsActiveAccountAtom();
  const [abstractionMode] = usePerpsAbstractionModeAtom();
  const isUnifiedAccountMode = isHyperLiquidUnifiedAccountMode(
    abstractionMode,
    currentUser?.accountAddress,
  );
  const hasPerpsUsdc =
    !isUnifiedAccountMode &&
    !!accountSummary?.totalRawUsd &&
    new BigNumber(accountSummary.totalRawUsd).gt(0);
  const holdingsCount = useVisibleSpotHoldingsCount({
    balances,
    hasPerpsUsdc,
  });

  if (holdingsCount <= 0) {
    return null;
  }

  return (
    <SizableText
      size="$bodyMdMedium"
      color={isHighlighted ? '$text' : '$textSubdued'}
      userSelect={platformEnv.isNative ? undefined : 'none'}
    >
      {`(${holdingsCount})`}
    </SizableText>
  );
}

function TabBarItem({
  name,
  isFocused,
  onPress,
}: {
  name: string;
  isFocused: boolean;
  onPress: (name: string) => void;
}) {
  const intl = useIntl();
  const [isHovered, setIsHovered] = useState(false);
  const handleHoverIn = useCallback(() => setIsHovered(true), []);
  const handleHoverOut = useCallback(() => setIsHovered(false), []);
  const isHighlighted = isFocused || isHovered;

  const [perpOpenOrdersState] = usePerpsActiveOpenOrdersAtom();
  const [spotOpenOrdersState] = useSpotActiveOpenOrdersAtom();
  const [positionsState] = usePerpsActivePositionAtom();
  const accountScopedAddress = usePerpsAccountScopedCacheAddress();
  const { twapOrders } =
    usePerpsAccountScopedActiveTwapOrders(accountScopedAddress);
  const currentAccountAddress = accountScopedAddress;
  const positionsLength = getPerpsAccountScopedListData({
    activeAccountAddress: currentAccountAddress,
    dataAccountAddress: positionsState.accountAddress,
    data: positionsState.activePositions,
  }).length;
  const openOrdersLength =
    getPerpsAccountScopedListData({
      activeAccountAddress: currentAccountAddress,
      dataAccountAddress: perpOpenOrdersState.accountAddress,
      data: perpOpenOrdersState.openOrders.filter(
        (order) => !isSpotInstrument(order.coin),
      ),
    }).length +
    getPerpsAccountScopedListData({
      activeAccountAddress: currentAccountAddress,
      dataAccountAddress: spotOpenOrdersState.accountAddress,
      data: spotOpenOrdersState.openOrders,
    }).length;
  const twapOrdersLength = twapOrders.length;

  const tabCount = useMemo(() => {
    if (name === 'Trades History') {
      return '';
    }
    if (name === 'Positions' && positionsLength > 0) {
      return `(${positionsLength})`;
    }
    if (name === 'Open Orders' && openOrdersLength > 0) {
      return `(${openOrdersLength})`;
    }
    if (name === 'TWAP' && twapOrdersLength > 0) {
      return `(${twapOrdersLength})`;
    }
    return '';
  }, [name, openOrdersLength, positionsLength, twapOrdersLength]);

  const translationKey = tabNameToTranslationKey[name];
  const tabTitle = translationKey
    ? intl.formatMessage({
        id: translationKey,
      })
    : name;

  const displayTitle = `${tabTitle} ${tabCount}`.trim();

  return (
    <DebugRenderTracker
      position="bottom-center"
      name={`PerpOrderInfoPanel_TabBarItem_${name}`}
    >
      <XStack
        testID={`perp-info-panel-tab-${name}`}
        py="$3"
        position="relative"
        onPress={() => onPress(name)}
        onHoverIn={handleHoverIn}
        onHoverOut={handleHoverOut}
        cursor="pointer"
      >
        <SizableText
          size="$bodyMdMedium"
          color={isHighlighted ? '$text' : '$textSubdued'}
          userSelect={platformEnv.isNative ? undefined : 'none'}
        >
          {displayTitle}
        </SizableText>
        {name === 'Balances' ? (
          <DesktopHoldingsTabCount isHighlighted={isHighlighted} />
        ) : null}
        {isFocused ? (
          <Stack
            position="absolute"
            bottom={0}
            left={0}
            right={0}
            height="$0.5"
            bg="$borderActive"
            pointerEvents="none"
          />
        ) : null}
      </XStack>
    </DebugRenderTracker>
  );
}

function PerpOrderInfoPanel({ isVisible }: { isVisible: boolean }) {
  const intl = useIntl();
  const actions = useHyperliquidActions();
  const [tradeRouteViewState] = useTradeRouteViewStateAtom();
  const [pendingInfoPanelTab, setPendingInfoPanelTab] =
    usePerpsPendingInfoPanelTabAtom();
  const initialTabName =
    tradeRouteViewState.infoPanelTab === 'Balances' ? 'Balances' : 'Positions';
  const [activeTab, setActiveTab] = useState<string>(initialTabName);
  const tradeHistoryFilters = useTradeHistoryFilters();
  const [fundingHistorySideFilter, setFundingHistorySideFilter] =
    useState<IFundingHistorySideFilter>('all');
  const [fundingHistoryMarketFilter, setFundingHistoryMarketFilter] = useState<
    string | undefined
  >();
  const [fundingHistoryMarketOptions, setFundingHistoryMarketOptions] =
    useState<IFundingHistoryMarketOption[]>([]);
  const { isUnifoldDepositTrackerAvailable, showUnifoldDepositTracker } =
    useShowUnifoldDepositTracker();
  const hasTabBarTrailingContent =
    activeTab === 'Balances' ||
    activeTab === 'Trades History' ||
    activeTab === 'Funding' ||
    (activeTab === 'Account' && isUnifoldDepositTrackerAvailable);

  useEffect(() => {
    if (
      fundingHistoryMarketFilter &&
      !fundingHistoryMarketOptions.some(
        (option) => option.coin === fundingHistoryMarketFilter,
      )
    ) {
      setFundingHistoryMarketFilter(undefined);
    }
  }, [fundingHistoryMarketFilter, fundingHistoryMarketOptions]);

  const handleFundingHistoryMarketOptionsChange = useCallback(
    (nextOptions: IFundingHistoryMarketOption[]) => {
      setFundingHistoryMarketOptions((currentOptions) =>
        reconcileFundingHistoryMarketOptions({
          currentOptions,
          nextOptions,
        }),
      );
    },
    [],
  );

  const handleShowUnifoldDepositTracker = useCallback(() => {
    void showUnifoldDepositTracker();
  }, [showUnifoldDepositTracker]);

  const handleTabPress = useCallback(
    (tabName: string) => {
      setActiveTab(tabName);
      actions.current.setTradeRouteViewState({ infoPanelTab: tabName });
      if (tabName === 'Account') {
        void backgroundApiProxy.serviceHyperliquidSubscription.enableLedgerUpdatesSubscription();
      }
    },
    [actions],
  );

  useEffect(() => {
    if (!pendingInfoPanelTab) {
      return;
    }
    setActiveTab(pendingInfoPanelTab);
    actions.current.setTradeRouteViewState({
      infoPanelTab: pendingInfoPanelTab,
    });
    void setPendingInfoPanelTab(undefined);
  }, [actions, pendingInfoPanelTab, setPendingInfoPanelTab]);

  useEffect(() => {
    const handler = (payload: { tab: 'Positions' | 'Balances' }) => {
      setActiveTab(payload.tab);
      actions.current.setTradeRouteViewState({ infoPanelTab: payload.tab });
    };
    appEventBus.on(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    };
  }, [actions]);

  const handleViewTpslOrders = useCallback(() => {
    handleTabPress('Open Orders');
  }, [handleTabPress]);

  const renderTabContent = (name: IOrderInfoTabName) => {
    switch (name) {
      case 'Balances':
        return <SpotBalanceList />;
      case 'Positions':
        return (
          <PerpPositionsList handleViewTpslOrders={handleViewTpslOrders} />
        );
      case 'Open Orders':
        return <PerpOpenOrdersList />;
      case 'TWAP':
        return <PerpTwapList isActive={isVisible && activeTab === 'TWAP'} />;
      case 'Trades History':
        return (
          <PerpTradesHistoryList
            filters={tradeHistoryFilters.filters}
            onMarketOptionsChange={tradeHistoryFilters.onMarketOptionsChange}
          />
        );
      case 'Funding':
        return (
          <PerpFundingHistoryList
            isActive={activeTab === 'Funding'}
            sideFilter={fundingHistorySideFilter}
            marketFilter={fundingHistoryMarketFilter}
            onMarketOptionsChange={handleFundingHistoryMarketOptionsChange}
          />
        );
      case 'Account':
        return <PerpAccountList isActive={activeTab === 'Account'} />;
      default:
        return null;
    }
  };

  return (
    <YStack flex={1}>
      <XStack
        alignItems="center"
        justifyContent="space-between"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
      >
        {/* Scroll instead of clipping when the pane is narrower than the tab
            list (OK-61160). */}
        <EdgeArrowScrollView
          testID="perp-info-panel-tabs-scroll"
          horizontal
          contentContainerStyle={{ px: '$4', gap: '$7' }}
          flex={1}
          minWidth={0}
          mr={hasTabBarTrailingContent ? '$3' : undefined}
          showsHorizontalScrollIndicator={false}
        >
          {ORDER_INFO_TABS.map((name) => (
            <TabBarItem
              key={name}
              name={name}
              isFocused={activeTab === name}
              onPress={handleTabPress}
            />
          ))}
        </EdgeArrowScrollView>
        {activeTab === 'Balances' ? (
          <XStack mr="$4" alignItems="center">
            <HideSmallSpotHoldingsCheckbox />
          </XStack>
        ) : null}
        {activeTab === 'Trades History' ? (
          <TradesHistoryFilterToolbar {...tradeHistoryFilters} />
        ) : null}
        {activeTab === 'Funding' ? (
          <FundingHistoryFilterToolbar
            sideFilter={fundingHistorySideFilter}
            marketFilter={fundingHistoryMarketFilter}
            marketOptions={fundingHistoryMarketOptions}
            onSideFilterChange={setFundingHistorySideFilter}
            onMarketFilterChange={setFundingHistoryMarketFilter}
          />
        ) : null}
        {activeTab === 'Account' && isUnifoldDepositTrackerAvailable ? (
          <Button
            testID="perps-account-history-deposit-tracker"
            size="small"
            variant="secondary"
            childrenAsText={false}
            borderRadius="$full"
            h={28}
            mr="$4"
            onPress={handleShowUnifoldDepositTracker}
          >
            <Icon
              name="ClockTimeHistoryOutline"
              size="$4"
              mr="$1.5"
              color="$icon"
            />
            <SizableText size="$bodySmMedium">
              {intl.formatMessage({
                id: ETranslations.perp_unifold_crypto_deposits__title,
              })}
            </SizableText>
          </Button>
        ) : null}
      </XStack>
      {/* Absolute panes: out-of-flow content cannot inflate the bounded pane. */}
      <YStack flex={1} position="relative">
        {ORDER_INFO_TABS.map((name) => (
          <Stack
            key={name}
            position="absolute"
            top={0}
            right={0}
            bottom={0}
            left={0}
            display={activeTab === name ? 'flex' : 'none'}
          >
            {renderTabContent(name)}
          </Stack>
        ))}
      </YStack>
    </YStack>
  );
}

export { PerpOrderInfoPanel };
