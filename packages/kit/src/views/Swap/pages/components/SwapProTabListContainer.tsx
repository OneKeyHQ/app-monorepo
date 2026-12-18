import type { ReactNode } from 'react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { Skeleton, XStack, YStack } from '@onekeyhq/components';
import {
  useSwapProEnableCurrentSymbolAtom,
  useSwapProSelectTokenAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isSwapProModeActive } from '@onekeyhq/shared/src/utils/swapTypeUtils';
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

import { ETabName, TabBarItem } from '../../../Perp/layouts/PerpMobileLayout';
import { useSwapProSupportNetworksTokenList } from '../../hooks/useSwapPro';

import LimitOrderList from './LimitOrderList';
import SwapHistoryClearButton from './SwapHistoryClearButton';
import SwapMarketHistoryList from './SwapMarketHistoryList';
import SwapProCurrentSymbolEnable from './SwapProCurrentSymbolEnable';
import SwapProPositionsList from './SwapProPositionsList';

import type { LayoutChangeEvent } from 'react-native';

interface ISwapProTabListContainerProps {
  onTokenPress: (token: ISwapToken) => void;
  onOpenOrdersClick?: (item: IFetchLimitOrderRes) => void;
  onSearchClick?: () => void;
  supportNetworksList: (IMarketBasicConfigNetwork | ISwapNetwork)[];
  supportNetworksReady: boolean;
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

function getSwapProAnalyticsTab(tab: ETabName | string) {
  if (tab === ETabName.Positions) {
    return ESwapProAnalyticsTab.POSITIONS;
  }
  if (tab === ETabName.SwapProOpenOrders) {
    return ESwapProAnalyticsTab.OPEN_ORDERS;
  }
  if (tab === ETabName.SwapOrderHistory) {
    return ESwapProAnalyticsTab.ORDER_HISTORY;
  }
  return undefined;
}

const SwapProTabListContainer = memo(
  ({
    onTokenPress,
    onOpenOrdersClick,
    onSearchClick,
    supportNetworksList,
    supportNetworksReady,
    customOpenOrdersContent,
    customOrderHistoryContent,
    showLimitOrders,
  }: ISwapProTabListContainerProps) => {
    const [activeTab, setActiveTab] = useState<ETabName | string>(
      ETabName.Positions,
    );
    const [swapProTokenSelect] = useSwapProSelectTokenAtom();
    const [swapFromToken] = useSwapSelectFromTokenAtom();
    const [swapCurrentSymbolEnable] = useSwapProEnableCurrentSymbolAtom();
    const [swapTypeSwitch] = useSwapTypeSwitchAtom();
    const [swapToToken] = useSwapSelectToTokenAtom();
    const [shouldRenderLists, setShouldRenderLists] = useState(false);
    const [currentSymbolRowHeight, setCurrentSymbolRowHeight] = useState(0);

    const handleCurrentSymbolRowLayout = useCallback(
      (event: LayoutChangeEvent) => {
        const { height } = event.nativeEvent.layout;
        setCurrentSymbolRowHeight((prev) => (prev === height ? prev : height));
      },
      [],
    );

    const {
      positionLoadError,
      positionLoading,
      positionTokenList,
      swapProLoadSupportNetworksTokenListRun,
    } = useSwapProSupportNetworksTokenList(
      supportNetworksList,
      supportNetworksReady,
    );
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
    const filterToken = useMemo(() => {
      if (!swapCurrentSymbolEnable) {
        return undefined;
      }
      if (focusSwapPro) {
        return swapProTokenSelect ? [swapProTokenSelect] : [];
      }
      return [swapFromToken, swapToToken].filter((t) => t !== undefined);
    }, [
      swapCurrentSymbolEnable,
      focusSwapPro,
      swapFromToken,
      swapToToken,
      swapProTokenSelect,
    ]);
    const shouldRenderListContent = shouldRenderLists;
    const shouldRenderPositionsContent =
      shouldRenderListContent || positionTokenList.length > 0;
    const retryPositions = useCallback(() => {
      void swapProLoadSupportNetworksTokenListRun(supportNetworksList, {
        forceRefresh: true,
      });
    }, [supportNetworksList, swapProLoadSupportNetworksTokenListRun]);

    const handleTabPress = useCallback(
      (tab: ETabName) => {
        if (activeTab === tab) {
          return;
        }
        setActiveTab(tab);
        if (!focusSwapPro) {
          return;
        }
        const fromTab = getSwapProAnalyticsTab(activeTab);
        const toTab = getSwapProAnalyticsTab(tab);
        if (fromTab && toTab) {
          defaultLogger.swap.swapPro.swapProTabSwitch({
            fromTab,
            toTab,
          });
        }
      },
      [activeTab, focusSwapPro],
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
          <XStack mx="$-6">
            <SwapMarketHistoryList
              isPushModal
              siblingRowHeight={currentSymbolRowHeight}
              onLimitOrderPress={
                showLimitOrders ? onOpenOrdersClick : undefined
              }
              firstSectionRightAction={
                <SwapHistoryClearButton scope="swap" triggerVariant="icon" />
              }
            />
          </XStack>
        );
      }
      return <SwapProTabListSkeleton />;
    };

    return (
      <YStack>
        <XStack
          bg="$bgApp"
          borderBottomWidth="$0.5"
          borderBottomColor="$borderSubdued"
          justifyContent="space-between"
          alignItems="center"
        >
          <XStack gap="$5" bg="$bgApp">
            <TabBarItem
              name={ETabName.Positions}
              isFocused={activeTab === ETabName.Positions}
              onPress={handleTabPress}
            />
            {showOpenOrdersTab ? (
              <TabBarItem
                name={ETabName.SwapProOpenOrders}
                isFocused={activeTab === ETabName.SwapProOpenOrders}
                onPress={handleTabPress}
              />
            ) : null}
            <TabBarItem
              name={ETabName.SwapOrderHistory}
              isFocused={activeTab === ETabName.SwapOrderHistory}
              onPress={handleTabPress}
            />
          </XStack>
        </XStack>
        <YStack flex={1}>
          <YStack
            display={activeTab === ETabName.Positions ? 'flex' : 'none'}
            flex={1}
          >
            {/* Measured so the Order history empty state can line up with the
                lists that have this row above them; the row is not rendered
                there, and no other list offset changes. */}
            <YStack onLayout={handleCurrentSymbolRowLayout}>
              <SwapProCurrentSymbolEnable
                analyticsTab={
                  focusSwapPro ? ESwapProAnalyticsTab.POSITIONS : undefined
                }
              />
            </YStack>
            {shouldRenderPositionsContent ? (
              <SwapProPositionsList
                onTokenPress={onTokenPress}
                onSearchClick={onSearchClick}
                filterToken={filterToken}
                positionTokenList={positionTokenList}
                positionLoadError={positionLoadError}
                positionLoading={positionLoading}
                onRetry={retryPositions}
              />
            ) : (
              <SwapProTabListSkeleton />
            )}
          </YStack>
          {showOpenOrdersTab ? (
            <YStack
              display={
                activeTab === ETabName.SwapProOpenOrders ? 'flex' : 'none'
              }
              flex={1}
            >
              {customOpenOrdersContent ? (
                customOpenOrdersContent
              ) : (
                <>
                  <SwapProCurrentSymbolEnable
                    analyticsTab={ESwapProAnalyticsTab.OPEN_ORDERS}
                  />
                  {shouldRenderListContent && onOpenOrdersClick ? (
                    <LimitOrderList
                      onClickCell={onOpenOrdersClick}
                      type="open"
                      filterToken={filterToken}
                    />
                  ) : (
                    <SwapProTabListSkeleton />
                  )}
                </>
              )}
            </YStack>
          ) : null}
          <YStack
            display={activeTab === ETabName.SwapOrderHistory ? 'flex' : 'none'}
            flex={1}
          >
            {renderOrderHistoryContent()}
          </YStack>
        </YStack>
      </YStack>
    );
  },
);

SwapProTabListContainer.displayName = 'SwapProTabListContainer';

export default SwapProTabListContainer;
