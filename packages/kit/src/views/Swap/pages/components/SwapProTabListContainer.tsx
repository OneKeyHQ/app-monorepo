import type { ReactNode, Ref } from 'react';
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import { Skeleton, XStack, YStack } from '@onekeyhq/components';
import { useMobileTradingTabs } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import {
  ETabName,
  tabNameToTranslationKey,
} from '@onekeyhq/kit/src/components/tradingTabNames';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import {
  useSwapNetworksAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  hasTwapNetworkFlags,
  isSwapProModeActive,
  isSwapTwapSupportedNetwork,
} from '@onekeyhq/shared/src/utils/swapTypeUtils';
import type { IMarketBasicConfigNetwork } from '@onekeyhq/shared/types/marketV2';
import {
  ESwapProAnalyticsTab,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchLimitOrderRes,
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapProSupportNetworksTokenList } from '../../hooks/useSwapPro';
import { logTwapOrderAction } from '../../twap/utils/twapAnalytics';

import LimitOrderList from './LimitOrderList';
import SwapMarketHistoryList from './SwapMarketHistoryList';
import SwapProPositionsList from './SwapProPositionsList';

interface ISwapProTabListContainerProps {
  onTokenPress: (token: ISwapToken) => void;
  onOpenOrdersClick?: (item: IFetchLimitOrderRes) => void;
  onSearchClick?: () => void;
  supportNetworksList: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  supportNetworksReady: boolean;
  orderHistoryRef?: Ref<() => void>;
  customOpenOrdersContent?: ReactNode;
  customOrderHistoryContent?: ReactNode;
  // Lists limit orders whatever the order type: the open ones in their own
  // tab, the finished ones among the trades.
  showLimitOrders?: boolean;
}

function SwapProTabListSkeleton() {
  return (
    <YStack gap="$2" minHeight={118} p="$2">
      <XStack>
        <Skeleton w="$20" h="$8" radius="round" />
      </XStack>
      <XStack justifyContent="space-between">
        <Skeleton w="$20" h="$5" radius="round" />
        <Skeleton w="$10" h="$5" radius="round" />
      </XStack>
      <XStack justifyContent="space-between">
        <Skeleton w="$24" h="$5" radius="round" />
        <Skeleton w="$12" h="$5" radius="round" />
      </XStack>
    </YStack>
  );
}

const analyticsTabs: {
  [key in ETabName]?: {
    pro: ESwapProAnalyticsTab;
    twap: 'positions' | 'open' | 'history';
  };
} = {
  [ETabName.Positions]: {
    pro: ESwapProAnalyticsTab.POSITIONS,
    twap: 'positions',
  },
  [ETabName.SwapProOpenOrders]: {
    pro: ESwapProAnalyticsTab.OPEN_ORDERS,
    twap: 'open',
  },
  [ETabName.SwapOrderHistory]: {
    pro: ESwapProAnalyticsTab.ORDER_HISTORY,
    twap: 'history',
  },
};

const SwapProTabListContainer = memo(
  ({
    onTokenPress,
    onOpenOrdersClick,
    onSearchClick,
    supportNetworksList,
    supportNetworksReady,
    orderHistoryRef,
    customOpenOrdersContent,
    customOrderHistoryContent,
    showLimitOrders,
  }: ISwapProTabListContainerProps) => {
    const [swapTypeSwitch] = useSwapTypeSwitchAtom();
    const [swapNetworks] = useSwapNetworksAtom();
    const [shouldRenderLists, setShouldRenderLists] = useState(false);
    const {
      failedNetworkIds,
      positionRetryMode,
      positionLoadError,
      positionLoading,
      positionTokenList,
      swapProLoadSupportNetworksTokenListRun,
    } = useSwapProSupportNetworksTokenList(
      supportNetworksList,
      supportNetworksReady,
    );
    // TWAP shares the Swap positions and lists only those it can sell.
    const listedPositionTokens = useMemo(() => {
      if (
        swapTypeSwitch !== ESwapTabSwitchType.TWAP ||
        !hasTwapNetworkFlags(swapNetworks)
      ) {
        return positionTokenList;
      }
      const twapNetworkIds = new Set(
        swapNetworks
          .filter(isSwapTwapSupportedNetwork)
          .map((net) => net.networkId),
      );
      return positionTokenList.filter((token) =>
        twapNetworkIds.has(token.networkId),
      );
    }, [positionTokenList, swapNetworks, swapTypeSwitch]);
    const focusSwapPro = useMemo(
      () => isSwapProModeActive(swapTypeSwitch, platformEnv.isNative),
      [swapTypeSwitch],
    );
    const showOpenOrdersTab =
      showLimitOrders ||
      Boolean(customOpenOrdersContent) ||
      (platformEnv.isNative &&
        (swapTypeSwitch === ESwapTabSwitchType.LIMIT ||
          swapTypeSwitch === ESwapTabSwitchType.TWAP));
    const tabs = useMemo(
      () =>
        showOpenOrdersTab
          ? [
              ETabName.Positions,
              ETabName.SwapProOpenOrders,
              ETabName.SwapOrderHistory,
            ]
          : [ETabName.Positions, ETabName.SwapOrderHistory],
      [showOpenOrdersTab],
    );
    const intl = useIntl();
    const { activeTab, setActiveTab, pagerProps } =
      useMobileTradingTabs<ETabName>(ETabName.Positions);
    useImperativeHandle(
      orderHistoryRef,
      () => () => setActiveTab(ETabName.SwapOrderHistory),
      [setActiveTab],
    );
    const shouldRenderListContent = shouldRenderLists;
    const shouldRenderPositionsContent =
      shouldRenderListContent || positionTokenList.length > 0;
    // Limit shares Market's holdings. Scope only the displayed rows and errors.
    const isMobileLimit =
      !!platformEnv.isNative && swapTypeSwitch === ESwapTabSwitchType.LIMIT;
    const limitNetworkIds = useMemo(() => {
      if (!isMobileLimit) return undefined;
      const ids = new Set<string>();
      for (const { networkId, supportLimit } of swapNetworks) {
        if (supportLimit) ids.add(networkId);
      }
      return ids;
    }, [isMobileLimit, swapNetworks]);
    const displayTokens = useMemo(
      () =>
        limitNetworkIds
          ? listedPositionTokens.filter((token) =>
              limitNetworkIds.has(token.networkId),
            )
          : listedPositionTokens,
      [limitNetworkIds, listedPositionTokens],
    );
    const hasLoadError =
      positionLoadError &&
      (!limitNetworkIds ||
        !failedNetworkIds?.length ||
        failedNetworkIds.some((id) => limitNetworkIds.has(id)));
    const retryPositions = useCallback(() => {
      void swapProLoadSupportNetworksTokenListRun(supportNetworksList, {
        forceRefresh: true,
        retryMode: isMobileLimit ? ESwapTabSwitchType.LIMIT : undefined,
      });
    }, [
      isMobileLimit,
      supportNetworksList,
      swapProLoadSupportNetworksTokenListRun,
    ]);

    const handleTabPress = useCallback(
      (tab: ETabName) => {
        if (activeTab === tab) {
          return;
        }
        setActiveTab(tab);
        const selected = analyticsTabs[tab];
        if (!selected) return;
        if (swapTypeSwitch === ESwapTabSwitchType.TWAP) {
          logTwapOrderAction({
            action: 'switchTab',
            source: 'native',
            tab: selected.twap,
          });
          return;
        }
        if (!focusSwapPro) {
          return;
        }
        const fromTab = analyticsTabs[activeTab]?.pro;
        if (fromTab) {
          defaultLogger.swap.swapPro.swapProTabSwitch({
            fromTab,
            toTab: selected.pro,
          });
        }
      },
      [activeTab, focusSwapPro, setActiveTab, swapTypeSwitch],
    );

    const changeTabToLimitOrderList = useCallback(() => {
      setActiveTab(ETabName.SwapProOpenOrders);
    }, [setActiveTab]);

    // Where the Open orders tab only exists in Limit or TWAP mode, switching the
    // mode away while it is active falls back to Positions, so a valid tab stays
    // shown.
    useEffect(() => {
      if (!showOpenOrdersTab && activeTab === ETabName.SwapProOpenOrders) {
        setActiveTab(ETabName.Positions);
      }
    }, [showOpenOrdersTab, activeTab, setActiveTab]);

    useEffect(() => {
      appEventBus.off(
        EAppEventBusNames.SwapLimitOrderBuildSuccess,
        changeTabToLimitOrderList,
      );
      appEventBus.on(
        EAppEventBusNames.SwapLimitOrderBuildSuccess,
        changeTabToLimitOrderList,
      );
      return () => {
        appEventBus.off(
          EAppEventBusNames.SwapLimitOrderBuildSuccess,
          changeTabToLimitOrderList,
        );
      };
    }, [changeTabToLimitOrderList]);

    // Defer heavy list components only while initial position data is pending.
    useEffect(() => {
      const timer = setTimeout(() => {
        setShouldRenderLists(true);
      }, 200);
      return () => {
        clearTimeout(timer);
      };
    }, []);

    const renderOrderHistoryContent = () => {
      if (customOrderHistoryContent) {
        return customOrderHistoryContent;
      }
      if (shouldRenderListContent) {
        return (
          <XStack flexGrow={1} mx="$-6">
            <SwapMarketHistoryList
              isEmbeddedTab
              onLimitOrderPress={
                showLimitOrders ? onOpenOrdersClick : undefined
              }
              clearScope="swap"
            />
          </XStack>
        );
      }
      return <SwapProTabListSkeleton />;
    };

    return (
      <YStack>
        <TradingTabs
          tabs={tabs}
          autoHeight={{ ...pagerProps, pageInset: '$5' }}
          getLabel={(tab) =>
            intl.formatMessage({ id: tabNameToTranslationKey[tab] })
          }
          activeTab={activeTab}
          onTabChange={handleTabPress}
        >
          {(tab) => {
            if (tab === ETabName.SwapOrderHistory)
              return renderOrderHistoryContent();
            if (tab === ETabName.SwapProOpenOrders) {
              return (
                customOpenOrdersContent ||
                (shouldRenderListContent && onOpenOrdersClick ? (
                  <LimitOrderList
                    inline={platformEnv.isNativeIOS}
                    onClickCell={onOpenOrdersClick}
                    type="open"
                  />
                ) : (
                  <SwapProTabListSkeleton />
                ))
              );
            }
            return shouldRenderPositionsContent ? (
              <SwapProPositionsList
                onTokenPress={onTokenPress}
                onSearchClick={onSearchClick}
                positionTokenList={displayTokens}
                positionLoadError={hasLoadError}
                positionLoading={
                  positionLoading ||
                  (isMobileLimit &&
                    positionRetryMode === ESwapTabSwitchType.LIMIT)
                }
                onRetry={retryPositions}
              />
            ) : (
              <SwapProTabListSkeleton />
            );
          }}
        </TradingTabs>
      </YStack>
    );
  },
);

SwapProTabListContainer.displayName = 'SwapProTabListContainer';

export default SwapProTabListContainer;
