import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  type IDebugRenderTrackerProps,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { MobileTradingTabEmpty } from '@onekeyhq/kit/src/components/MobileTradingTabEmpty';
import {
  type IPerpsActiveTwapOrder,
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
  useTradeRouteViewStateAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  useOrderFilterByCurrentTokenAtom,
  usePerpsActiveOpenOrdersAtom,
  usePerpsActiveTwapOrdersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpsActiveAccountAtom,
  useSpotActiveOpenOrdersAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getActiveTwapRuntimeStatus } from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { usePerpsAccountScopedActiveTwapOrders } from '../../../hooks/usePerpsAccountScopedActiveTwapOrders';
import { usePerpsAccountScopedCacheAddress } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { useIsPerpTabInFront } from '../../../PerpTabLayout/perpTabLayoutState';
import {
  getPerpsAccountScopedListData,
  isPerpsAccountScopedDataReady,
} from '../../../utils/accountScopedData';
import { PERP_TEXT_ACTION_HOVER_STYLE } from '../../../utils/styleUtils';
import { showCancelAllOrdersDialog } from '../CancelAllOrdersModal';
import { MobileOpenOrdersListHeader } from '../Components/MobileOpenOrdersListHeader';
import { MobileTwapOpenOrdersRow } from '../Components/MobileTwapOpenOrdersRow';
import { OpenOrdersRow } from '../Components/OpenOrdersRow';
import { OrderInfoSubTabs } from '../Components/OrderInfoSubTabs';
import { useOpenOrderActions } from '../hooks/useOpenOrderActions';
import { canChasePerpsOrder } from '../utils';

import { CommonTableListView, type IColumnConfig } from './CommonTableListView';
import { shouldRenderMobileOpenOrdersNativeTree } from './mobileOpenOrdersVisibility';

interface IPerpOpenOrdersListProps {
  isMobile?: boolean;
  isPanelActive?: boolean;
  keepMounted?: boolean;
  disableListScroll?: boolean;
}

type IOpenOrdersSubTab = 'basic' | 'twap';
type IOpenOrdersDisplayRow =
  | {
      type: 'single';
      order: IPerpsFrontendOrder;
    }
  | {
      type: 'twap';
      order: IPerpsActiveTwapOrder;
    };

function getMobileOrderKey(item: IOpenOrdersDisplayRow) {
  return item.type === 'twap'
    ? `twap:${item.order.twapId}`
    : `order:${item.order.oid}`;
}

function useOpenOrdersColumnsConfig({
  actionColumnWidth,
  openOrdersLength,
  enableCancelAll,
  scopedAccountAddress,
}: {
  actionColumnWidth: number;
  openOrdersLength: number;
  enableCancelAll: boolean;
  scopedAccountAddress?: string | null;
}) {
  const intl = useIntl();

  return useMemo(
    (): IColumnConfig[] => [
      {
        key: 'time',
        title: intl.formatMessage({ id: ETranslations.perp_open_orders_time }),
        minWidth: 100,
        align: 'left',
      },
      {
        key: 'asset',
        title: intl.formatMessage({
          id: ETranslations.perp_token_selector_asset,
        }),
        width: 80,
        align: 'left',
      },
      {
        key: 'type',
        title: intl.formatMessage({ id: ETranslations.perp_open_orders_type }),
        minWidth: 120,
        align: 'left',
        flex: 1,
      },
      {
        key: 'size',
        title: intl.formatMessage({ id: ETranslations.perp_open_orders_size }),
        minWidth: 100,
        align: 'left',
        flex: 1,
      },
      {
        key: 'originalSize',
        title: intl.formatMessage({
          id: ETranslations.perp_open_orders_original_size,
        }),
        minWidth: 100,
        align: 'left',
        flex: 1,
      },
      {
        key: 'value',
        title: intl.formatMessage({ id: ETranslations.perp_open_orders_value }),
        minWidth: 100,
        flex: 1,
        align: 'left',
      },
      {
        key: 'executePrice',
        title: intl.formatMessage({
          id: ETranslations.perp_open_orders_execute_price,
        }),
        minWidth: 100,
        flex: 1,
        align: 'left',
      },
      {
        key: 'reduceOnly',
        title: intl.formatMessage({
          id: ETranslations.perps_reduce_only,
        }),
        minWidth: 100,
        flex: 1,
        align: 'left',
      },
      {
        key: 'triggerCondition',
        title: intl.formatMessage({
          id: ETranslations.perp_open_orders_trigger_condition,
        }),
        minWidth: 160,
        flex: 1,
        align: 'left',
      },
      {
        key: 'TPSL',
        title: intl.formatMessage({
          id: ETranslations.perp_position_tp_sl,
        }),
        minWidth: 140,
        flex: 1,
        align: 'left',
      },
      {
        key: 'cancel',
        title: intl.formatMessage({
          id: ETranslations.perp_open_orders_cancel_all,
        }),
        width: actionColumnWidth,
        align: 'right',
        flex: 1,
        fixed: true,
        ...(enableCancelAll &&
          openOrdersLength > 0 && {
            headerHoverStyle: PERP_TEXT_ACTION_HOVER_STYLE,
            onPress: () =>
              showCancelAllOrdersDialog(undefined, scopedAccountAddress),
          }),
      },
    ],
    [
      actionColumnWidth,
      enableCancelAll,
      intl,
      openOrdersLength,
      scopedAccountAddress,
    ],
  );
}

function PerpOpenOrdersList({
  isMobile,
  isPanelActive,
  keepMounted,
  disableListScroll,
}: IPerpOpenOrdersListProps) {
  const intl = useIntl();
  const isTabInFront = useIsPerpTabInFront();
  const [tradeRouteViewState] = useTradeRouteViewStateAtom();
  const [activeOpenOrdersSubTab, setActiveOpenOrdersSubTab] =
    useState<IOpenOrdersSubTab>(
      tradeRouteViewState.openOrdersSubTab ?? 'basic',
    );
  const [perpOpenOrdersState] = usePerpsActiveOpenOrdersAtom();
  const [spotOpenOrdersState] = useSpotActiveOpenOrdersAtom();
  const [twapOrdersState] = usePerpsActiveTwapOrdersAtom();
  const [currentUser] = usePerpsActiveAccountAtom();
  const accountScopedAddress = usePerpsAccountScopedCacheAddress();
  const [filterByCurrentToken] = useOrderFilterByCurrentTokenAtom();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const actions = useHyperliquidActions();
  const [currentListPage, setCurrentListPage] = useState(1);
  const {
    canMutateScopedOrders,
    chasingOrderIds,
    handleCancelOrder,
    handleCancelTwapOrder,
    handleChaseOrderPress,
  } = useOpenOrderActions(accountScopedAddress);
  const scopedPerpOpenOrders = useMemo(
    () =>
      getPerpsAccountScopedListData({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: perpOpenOrdersState.accountAddress,
        data: perpOpenOrdersState.openOrders,
      }),
    [
      accountScopedAddress,
      perpOpenOrdersState.accountAddress,
      perpOpenOrdersState.openOrders,
    ],
  );
  const scopedSpotOpenOrders = useMemo(
    () =>
      getPerpsAccountScopedListData({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: spotOpenOrdersState.accountAddress,
        data: spotOpenOrdersState.openOrders,
      }),
    [
      accountScopedAddress,
      spotOpenOrdersState.accountAddress,
      spotOpenOrdersState.openOrders,
    ],
  );
  const {
    twapOrders: scopedTwapOrders,
    activeRuntimeInfoById: activeTwapRuntimeInfoByKey,
  } = usePerpsAccountScopedActiveTwapOrders(accountScopedAddress);
  const openOrders = useMemo(
    () =>
      [...scopedPerpOpenOrders, ...scopedSpotOpenOrders].toSorted(
        (a, b) => b.timestamp - a.timestamp,
      ),
    [scopedPerpOpenOrders, scopedSpotOpenOrders],
  );
  const perpOpenOrdersReady = isPerpsAccountScopedDataReady({
    activeAccountAddress: accountScopedAddress,
    dataAccountAddress: perpOpenOrdersState.accountAddress,
  });
  const spotOpenOrdersReady = isPerpsAccountScopedDataReady({
    activeAccountAddress: accountScopedAddress,
    dataAccountAddress: spotOpenOrdersState.accountAddress,
  });
  const twapOrdersReady = isPerpsAccountScopedDataReady({
    activeAccountAddress: accountScopedAddress,
    dataAccountAddress: twapOrdersState.accountAddress,
  });
  const isTwapSubTabActive = isMobile && activeOpenOrdersSubTab === 'twap';
  const listLoading = Boolean(
    accountScopedAddress &&
    ((isTwapSubTabActive &&
      scopedTwapOrders.length === 0 &&
      !twapOrdersReady) ||
      (!isTwapSubTabActive &&
        openOrders.length === 0 &&
        (!perpOpenOrdersReady || !spotOpenOrdersReady))),
  );

  useEffect(() => {
    setCurrentListPage(1);
    if (isMobile) {
      void actions.current.loadTwapData();
    }
  }, [actions, currentUser?.accountAddress, isMobile]);
  useEffect(() => {
    if (isMobile) {
      setCurrentListPage(1);
    }
  }, [filterByCurrentToken, isMobile]);
  useEffect(() => {
    if (isMobile && filterByCurrentToken) {
      setCurrentListPage(1);
    }
  }, [activeTradeInstrument?.coin, isMobile, filterByCurrentToken]);
  useEffect(() => {
    if (isMobile) {
      setCurrentListPage(1);
    }
  }, [activeOpenOrdersSubTab, isMobile]);

  const filteredOrders = useMemo(() => {
    if (!isMobile || !filterByCurrentToken || !activeTradeInstrument?.coin) {
      return openOrders;
    }
    return openOrders.filter(
      (order) => order.coin === activeTradeInstrument.coin,
    );
  }, [openOrders, isMobile, filterByCurrentToken, activeTradeInstrument]);

  const filteredTwapOrders = useMemo(() => {
    if (!isMobile) {
      return [];
    }
    if (!filterByCurrentToken || !activeTradeInstrument?.coin) {
      return scopedTwapOrders;
    }
    return scopedTwapOrders.filter(
      (order) => order.state.coin === activeTradeInstrument.coin,
    );
  }, [activeTradeInstrument, filterByCurrentToken, isMobile, scopedTwapOrders]);

  const openOrdersSubTabs = useMemo<
    {
      key: IOpenOrdersSubTab;
      label: string;
    }[]
  >(() => {
    const basicCount =
      filteredOrders.length > 0 ? ` (${filteredOrders.length})` : '';
    const twapCount =
      filteredTwapOrders.length > 0 ? ` (${filteredTwapOrders.length})` : '';
    return [
      {
        key: 'basic',
        label: `${intl.formatMessage({
          id: ETranslations.perp_basic_order__title,
        })}${basicCount}`,
      },
      {
        key: 'twap',
        label: `${intl.formatMessage({
          id: ETranslations.perp_twap_orders__title,
        })}${twapCount}`,
      },
    ];
  }, [filteredOrders.length, filteredTwapOrders.length, intl]);

  const displayRows = useMemo<IOpenOrdersDisplayRow[]>(() => {
    const shouldShowBasicOrders =
      !isMobile || activeOpenOrdersSubTab === 'basic';
    const shouldShowTwapOrders = isMobile && activeOpenOrdersSubTab === 'twap';

    return [
      ...(shouldShowBasicOrders
        ? filteredOrders.map(
            (order): IOpenOrdersDisplayRow => ({
              type: 'single',
              order,
            }),
          )
        : []),
      ...(shouldShowTwapOrders
        ? filteredTwapOrders.map(
            (order): IOpenOrdersDisplayRow => ({
              type: 'twap',
              order,
            }),
          )
        : []),
    ];
  }, [activeOpenOrdersSubTab, filteredOrders, filteredTwapOrders, isMobile]);

  const pageSize = isMobile ? 20 : 40;
  const totalPages = Math.max(1, Math.ceil(displayRows.length / pageSize));
  useEffect(() => {
    setCurrentListPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const hasChaseAction = displayRows.some(
    (row) =>
      row.type === 'single' &&
      canMutateScopedOrders &&
      canChasePerpsOrder(row.order),
  );
  const actionMeasurementKey = `${intl.locale}:${hasChaseAction}`;
  const [actionMeasurement, setActionMeasurement] = useState({
    key: '',
    width: 80,
  });
  const actionColumnWidth =
    actionMeasurement.key === actionMeasurementKey
      ? actionMeasurement.width
      : 80;

  const columnsConfig = useOpenOrdersColumnsConfig({
    actionColumnWidth,
    openOrdersLength: openOrders.length,
    enableCancelAll: canMutateScopedOrders,
    scopedAccountAddress: accountScopedAddress,
  });

  const totalMinWidth = useMemo(
    () =>
      columnsConfig.reduce(
        (sum, col) => sum + (col.width || col.minWidth || 0),
        0,
      ),
    [columnsConfig],
  );
  const renderOrderRow = (
    item: IOpenOrdersDisplayRow,
    _index: number,
    renderMode?: 'full' | 'left' | 'right',
    isHovered?: boolean,
    onHoverChange?: (index: number | null) => void,
  ) => {
    if (item.type === 'twap') {
      const runtimeInfo = activeTwapRuntimeInfoByKey.get(item.order.twapId);
      const status = getActiveTwapRuntimeStatus({
        reportedStatus: runtimeInfo?.reportedStatus,
        triggerPrice: item.order.state.trigger?.px,
        executedSize: item.order.state.executedSz,
      });
      return (
        <MobileTwapOpenOrdersRow
          isPanelActive={isTabInFront && isPanelActive !== false}
          order={item.order}
          status={status}
          activatedAt={
            status === 'activated' ? runtimeInfo?.activatedAt : undefined
          }
          onCancelOrder={() => void handleCancelTwapOrder(item.order)}
        />
      );
    }
    return (
      <OpenOrdersRow
        order={item.order}
        isMobile={isMobile}
        cellMinWidth={totalMinWidth}
        columnConfigs={columnsConfig}
        handleCancelOrder={() => void handleCancelOrder(item.order)}
        handleChaseOrder={() => void handleChaseOrderPress(item.order)}
        canChaseOrder={canMutateScopedOrders && canChasePerpsOrder(item.order)}
        isChasingOrder={chasingOrderIds.has(item.order.oid)}
        index={_index}
        renderMode={renderMode}
        isHovered={isHovered}
        onHoverChange={onHoverChange}
      />
    );
  };
  const mobileHeaderTotalOrderCount =
    activeOpenOrdersSubTab === 'twap'
      ? scopedTwapOrders.length
      : openOrders.length;
  const mobileListHeader = isMobile ? (
    <YStack>
      <OrderInfoSubTabs
        tabs={openOrdersSubTabs}
        activeTab={activeOpenOrdersSubTab}
        onChange={(tab) => {
          setActiveOpenOrdersSubTab(tab);
          actions.current.setTradeRouteViewState({ openOrdersSubTab: tab });
        }}
        variant="pill"
      />
      {/* Keep the filter checkbox visible after "hide other pairs" filters
          the current sub-tab to an empty list. */}
      <MobileOpenOrdersListHeader
        totalOrderCount={mobileHeaderTotalOrderCount}
        cancelableOrderCount={
          canMutateScopedOrders && activeOpenOrdersSubTab === 'basic'
            ? filteredOrders.length
            : 0
        }
        scopedAccountAddress={accountScopedAddress}
      />
    </YStack>
  ) : null;
  const listEmptyComponent = isMobile ? (
    <MobileTradingTabEmpty
      title={intl.formatMessage({ id: ETranslations.perp_open_order_empty })}
    />
  ) : undefined;
  const listViewDebugRenderTrackerProps = useMemo(
    (): IDebugRenderTrackerProps => ({
      name: 'PerpOpenOrdersList',
      position: 'top-left',
    }),
    [],
  );

  if (
    !keepMounted &&
    !shouldRenderMobileOpenOrdersNativeTree({
      isNative: Boolean(platformEnv.isNative),
      isMobile,
      isPanelActive,
    })
  ) {
    return null;
  }

  return (
    <YStack flex={1}>
      {!isMobile && platformEnv.isRuntimeBrowser ? (
        <YStack
          key={actionMeasurementKey}
          position="absolute"
          opacity={0}
          pointerEvents="none"
          aria-hidden
          alignItems="flex-start"
          $platform-web={{ width: 'max-content' }}
          onLayout={(event) => {
            const width = Math.ceil(event.nativeEvent.layout.width);
            if (width > 0) {
              setActionMeasurement((previous) =>
                previous.key === actionMeasurementKey &&
                previous.width === width
                  ? previous
                  : { key: actionMeasurementKey, width },
              );
            }
          }}
        >
          {/* Measure the actions independently of transient request state. */}
          <XStack gap="$3" alignItems="center">
            {hasChaseAction ? (
              <SizableText size="$bodySmMedium">
                {intl.formatMessage({ id: ETranslations.chase__action })}
              </SizableText>
            ) : null}
            <SizableText size="$bodySmMedium">
              {intl.formatMessage({
                id: ETranslations.perp_open_orders_cancel,
              })}
            </SizableText>
          </XStack>
          <SizableText size="$bodySmMedium" fontWeight={600}>
            {intl.formatMessage({
              id: ETranslations.perp_open_orders_cancel_all,
            })}
          </SizableText>
        </YStack>
      ) : null}
      <CommonTableListView
        listViewDebugRenderTrackerProps={listViewDebugRenderTrackerProps}
        disableListScroll={disableListScroll}
        enablePagination
        pageSize={pageSize}
        paginationToBottom={isMobile}
        currentListPage={currentListPage}
        setCurrentListPage={setCurrentListPage}
        columns={columnsConfig}
        minTableWidth={totalMinWidth}
        data={displayRows}
        keyExtractor={isMobile ? getMobileOrderKey : undefined}
        isMobile={isMobile}
        renderRow={renderOrderRow}
        listLoading={listLoading}
        emptyMessage={intl.formatMessage({
          id: ETranslations.perp_open_order_empty,
        })}
        emptySubMessage={intl.formatMessage({
          id: ETranslations.perp_open_order_empty_desc,
        })}
        ListEmptyComponent={listEmptyComponent}
        ListHeaderComponent={mobileListHeader}
      />
    </YStack>
  );
}

export { PerpOpenOrdersList };
