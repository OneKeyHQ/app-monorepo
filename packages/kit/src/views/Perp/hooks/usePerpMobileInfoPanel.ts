import { useCallback, useEffect, useState } from 'react';

import type { IModalNavigationProp } from '@onekeyhq/components';
import { useMobileTradingTabs } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { usePerpsPendingInfoPanelTabAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { useHyperliquidActions } from '../../../states/jotai/contexts/hyperliquid';
import { useTradeRouteViewStateAtom } from '../../../states/jotai/contexts/hyperliquid/atoms';
import {
  ETabName,
  type IPerpMobileInfoTab,
  getMobileInfoPanelTab,
} from '../layouts/perpMobileTabName';

// Selection, refresh and history entry shared by the scroll and pager
// layouts, so both follow the same route state, pending tab and app events.
export function usePerpMobileInfoPanel(bottomInset = 0) {
  const navigation =
    useAppNavigation<IModalNavigationProp<IModalPerpParamList>>();
  const actions = useHyperliquidActions();
  const [tradeRouteViewState] = useTradeRouteViewStateAtom();
  const [pendingInfoPanelTab, setPendingInfoPanelTab] =
    usePerpsPendingInfoPanelTabAtom();
  const { activeTab, setActiveTab, pagerProps } =
    useMobileTradingTabs<IPerpMobileInfoTab>(
      getMobileInfoPanelTab(tradeRouteViewState.infoPanelTab),
      bottomInset,
    );
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setActiveTab(getMobileInfoPanelTab(tradeRouteViewState.infoPanelTab));
  }, [tradeRouteViewState.infoPanelTab, setActiveTab]);

  useEffect(() => {
    if (!pendingInfoPanelTab) {
      return;
    }
    setActiveTab(
      pendingInfoPanelTab === 'Balances'
        ? ETabName.Balances
        : ETabName.Positions,
    );
    actions.current.setTradeRouteViewState({
      infoPanelTab: pendingInfoPanelTab,
    });
    void setPendingInfoPanelTab(undefined);
  }, [actions, pendingInfoPanelTab, setPendingInfoPanelTab, setActiveTab]);

  useEffect(() => {
    const handler = (payload: { tab: 'Positions' | 'Balances' }) => {
      setActiveTab(
        payload.tab === 'Balances' ? ETabName.Balances : ETabName.Positions,
      );
      actions.current.setTradeRouteViewState({ infoPanelTab: payload.tab });
    };
    appEventBus.on(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    };
  }, [actions, setActiveTab]);

  const handleTabChange = useCallback(
    (tab: IPerpMobileInfoTab) => {
      setActiveTab(tab);
      actions.current.setTradeRouteViewState({ infoPanelTab: tab });
    },
    [actions, setActiveTab],
  );

  const handleViewTpslOrders = useCallback(() => {
    handleTabChange(ETabName.OpenOrders);
  }, [handleTabChange]);

  const handleViewTradesHistory = useCallback(() => {
    navigation.pushModal(EModalRoutes.PerpModal, {
      screen: EModalPerpRoutes.PerpTradersHistoryList,
    });
  }, [navigation]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await actions.current.refreshAllPerpsData();
      await actions.current.loadTwapData();
    } finally {
      setRefreshing(false);
    }
  }, [actions]);

  return {
    activeTab,
    pagerProps,
    refreshing,
    handleTabChange,
    handleViewTpslOrders,
    handleViewTradesHistory,
    handleRefresh,
  };
}
