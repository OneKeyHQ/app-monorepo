import { Fragment, memo, useCallback, useMemo, useRef } from 'react';

import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  Empty,
  Heading,
  SectionList,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { MobileTradingTabEmpty } from '@onekeyhq/kit/src/components/MobileTradingTabEmpty';
import { NotificationEnableAlert } from '@onekeyhq/kit/src/components/NotificationEnableAlert';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useInAppNotificationAtom,
  useNotificationsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type {
  IFetchLimitOrderRes,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import SwapTxHistoryListCell, {
  SwapLimitOrderHistoryListCell,
} from '../../components/SwapTxHistoryListCell';
import { useSwapLimitOrdersLocalDataVisibility } from '../../hooks/useSwapLocalDataVisibility';
import { useSwapMarketHistoryList } from '../../hooks/useSwapMarketHistoryList';
import {
  SWAP_HISTORY_PENDING_STATUSES,
  filterSwapMarketHistoryItems,
  isLimitOrderHistoryItem,
  isStockSwapHistoryItem,
  mixSwapHistoryWithLimitOrders,
} from '../../utils/swapMarketHistory';

import SwapHistoryClearButton from './SwapHistoryClearButton';
import { useSwapHistoryTradeAgainHandler } from './SwapHistoryTradeAgainContext';

import type { ISwapHistoryClearScope } from './SwapHistoryClearButton';

interface ISectionData {
  title: string;
  status?: ESwapTxHistoryStatus;
  data: (ISwapTxHistory | IFetchLimitOrderRes)[];
}

function getHistoryRowKey(
  item: ISwapTxHistory | IFetchLimitOrderRes,
  index: number,
) {
  if (isLimitOrderHistoryItem(item)) return `limit-${item.orderId}`;
  if (item.swapInfo.orderId) return `swap-${item.swapInfo.orderId}`;
  if (item.txInfo.orderId) return `provider-${item.txInfo.orderId}`;
  // Trades without order IDs can share a transaction or creation time.
  return `trade-${item.txInfo.txId || item.date.created}-${index}`;
}

interface ISwapMarketHistoryListProps {
  onTradeAgain?: IModalSwapParamList[EModalSwapRoutes.SwapHistoryDetail]['onTradeAgain'];
  showType?: 'swap' | 'bridge';
  isEmbeddedTab?: boolean;
  protocol?: EProtocolOfExchange;
  // Lists finished limit orders among the trades and opens the pressed one.
  onLimitOrderPress?: (item: IFetchLimitOrderRes) => void;
  // Shows a Clear button for this history on the right of the FIRST section
  // header (the latest date / pending row), so it shares the date's row
  // instead of taking a dedicated line above the list.
  clearScope?: ISwapHistoryClearScope;
}

const SwapMarketHistoryList = ({
  onTradeAgain: onTradeAgainProp,
  showType,
  isEmbeddedTab,
  protocol,
  onLimitOrderPress,
  clearScope,
}: ISwapMarketHistoryListProps) => {
  const intl = useIntl();
  const { bottom } = useSafeAreaInsets();
  const [{ swapHistoryAlertDismissed }] = useNotificationsAtom();
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const onTradeAgainFromContext = useSwapHistoryTradeAgainHandler();
  const onTradeAgain = onTradeAgainProp ?? onTradeAgainFromContext;
  // The Stock tab pulls from the whole market (SWAP) bucket and then keeps only
  // stock items, because stock-pending updates may not carry protocol === STOCK.
  // Every other protocol filters as-is. Compute it once so the refresh key and
  // the section filter below stay in sync.
  const effectiveProtocol =
    protocol === EProtocolOfExchange.STOCK
      ? EProtocolOfExchange.SWAP
      : protocol;
  const { swapTxHistoryList, isLoading } =
    useSwapMarketHistoryList(effectiveProtocol);
  const [{ swapLimitOrders, swapLimitOrdersAccountIdKey }] =
    useInAppNotificationAtom();
  const { shouldShowSwapLimitOrders } = useSwapLimitOrdersLocalDataVisibility(
    swapLimitOrdersAccountIdKey,
  );
  const shownLimitOrders =
    onLimitOrderPress && shouldShowSwapLimitOrders
      ? swapLimitOrders
      : undefined;
  // Writes to the app-wide atom hand over a new orders array even when the
  // orders are unchanged. Keep the last array until they differ, so such a
  // write does not rebuild every trade.
  const limitOrdersRef = useRef(shownLimitOrders);
  if (!isEqual(limitOrdersRef.current, shownLimitOrders)) {
    limitOrdersRef.current = shownLimitOrders;
  }
  const limitOrders = limitOrdersRef.current;
  const sectionData = useMemo(() => {
    let filterData = filterSwapMarketHistoryItems({
      items: swapTxHistoryList ?? [],
      protocol: effectiveProtocol,
    });
    // Stock tab keeps only stock; everything else (the Swap & Bridge tab and
    // callers with no explicit protocol, e.g. Swap Pro) excludes stock so it
    // shows swap/bridge trades only. Stock is detected via the reliable
    // token-level isStock flag.
    if (protocol === EProtocolOfExchange.STOCK) {
      filterData = filterData.filter(isStockSwapHistoryItem);
    } else {
      filterData = filterData.filter((item) => !isStockSwapHistoryItem(item));
    }
    if (showType === 'bridge') {
      filterData = filterData.filter(
        (item) =>
          item.baseInfo?.fromNetwork?.networkId !==
          item.baseInfo?.toNetwork?.networkId,
      );
    } else if (showType === 'swap') {
      filterData = filterData.filter(
        (item) =>
          item.baseInfo?.fromNetwork?.networkId ===
          item.baseInfo?.toNetwork?.networkId,
      );
    }
    const pendingData =
      filterData?.filter((item) =>
        SWAP_HISTORY_PENDING_STATUSES.includes(item.status),
      ) ?? [];
    const otherData =
      filterData?.filter(
        (item) => !SWAP_HISTORY_PENDING_STATUSES.includes(item.status),
      ) ?? [];
    const groupByDay = (
      limitOrders
        ? mixSwapHistoryWithLimitOrders(otherData, limitOrders)
        : otherData
    ).reduce<Record<string, ISectionData['data']>>((acc, item) => {
      const date = new Date(
        isLimitOrderHistoryItem(item) ? item.createdAt : item.date.created,
      );
      const monthDay = formatDate(date, {
        hideTimeForever: true,
      });

      if (!acc[monthDay]) {
        acc[monthDay] = [];
      }

      acc[monthDay].push(item);

      return acc;
    }, {});

    let result: ISectionData[] = Object.entries(groupByDay).map(
      ([title, data]) => ({
        title,
        data,
      }),
    );
    if (pendingData.length > 0) {
      result = [
        {
          title: intl.formatMessage({
            id: ETranslations.swap_history_status_pending,
          }),
          status: ESwapTxHistoryStatus.PENDING,
          data: pendingData,
        },
        ...result,
      ];
    }
    return result;
  }, [
    effectiveProtocol,
    intl,
    limitOrders,
    protocol,
    showType,
    swapTxHistoryList,
  ]);

  const renderItem = useCallback(
    ({ item }: { item: ISwapTxHistory | IFetchLimitOrderRes }) =>
      isLimitOrderHistoryItem(item) ? (
        <SwapLimitOrderHistoryListCell
          item={item}
          onClickCell={() => onLimitOrderPress?.(item)}
        />
      ) : (
        <SwapTxHistoryListCell
          item={item}
          onClickCell={() => {
            if (isEmbeddedTab) {
              navigation.pushModal(EModalRoutes.SwapModal, {
                screen: EModalSwapRoutes.SwapHistoryDetail,
                params: {
                  txHistoryOrderId: item.swapInfo.orderId,
                  txHistoryList: [...(swapTxHistoryList ?? [])],
                  onTradeAgain,
                },
              });
            } else {
              navigation.push(EModalSwapRoutes.SwapHistoryDetail, {
                txHistoryOrderId: item.swapInfo.orderId,
                txHistoryList: [...(swapTxHistoryList ?? [])],
                onTradeAgain,
              });
            }
          }}
        />
      ),
    [
      navigation,
      isEmbeddedTab,
      onLimitOrderPress,
      onTradeAgain,
      swapTxHistoryList,
    ],
  );
  // Clearing removes trades only, so it needs one: limit orders come from the
  // provider.
  const hasTrades = sectionData.some(({ data }) =>
    data.some((item) => !isLimitOrderHistoryItem(item)),
  );
  const emptyTitle = intl.formatMessage({
    id: ETranslations.global_no_results,
  });
  const inline = isEmbeddedTab && platformEnv.isNativeIOS;
  // The app-wide atoms read above also change for reasons unrelated to this
  // list. Build the rows again only when what they show changes: a full
  // history is 300 trades, all laid out inside the page.
  const historyList = useMemo(() => {
    const renderSectionHeader = ({ section }: { section: ISectionData }) => {
      const { title, status } = section;
      // Section titles are unique (per-day dates + a single "Pending"), so
      // match by title rather than object identity, which can change when
      // sectionData is rebuilt.
      const isFirstSection = sectionData[0]?.title === title;
      return (
        <XStack
          px="$6"
          py="$2"
          gap="$3"
          alignItems="center"
          justifyContent="space-between"
        >
          <XStack gap="$3" alignItems="center" flex={1} minWidth={0}>
            {status === ESwapTxHistoryStatus.PENDING ? (
              <Stack
                w="$2"
                h="$2"
                backgroundColor="$textInfo"
                borderRadius="$full"
              />
            ) : null}
            <Heading
              size="$headingXs"
              color={
                status === ESwapTxHistoryStatus.PENDING
                  ? '$textInfo'
                  : '$textSubdued'
              }
            >
              {title}
            </Heading>
          </XStack>
          {isFirstSection && hasTrades && clearScope ? (
            <SwapHistoryClearButton scope={clearScope} triggerVariant="icon" />
          ) : null}
        </XStack>
      );
    };
    const listKey = `swap-history-${swapHistoryAlertDismissed ? 'dismissed' : 'shown'}`;
    const header =
      sectionData.length > 0 && !showType ? (
        <NotificationEnableAlert scene="swapHistory" />
      ) : null;
    const footer = <Stack h={bottom || '$2'} />;

    // The outer trade form owns vertical drags on iOS. Its scroll events
    // cannot advance the render window of a disabled nested FlashList.
    if (inline) {
      return (
        <YStack key={listKey} flex={1} py={8}>
          {header}
          <YStack gap="$5">
            {sectionData.map((section) => (
              <YStack key={section.title}>
                {renderSectionHeader({ section })}
                {section.data.map((item, index) => (
                  <Fragment key={getHistoryRowKey(item, index)}>
                    {renderItem({ item })}
                  </Fragment>
                ))}
              </YStack>
            ))}
          </YStack>
          {footer}
        </YStack>
      );
    }
    return (
      <SectionList
        key={listKey}
        renderItem={renderItem}
        sections={sectionData}
        py={8}
        renderSectionHeader={renderSectionHeader}
        estimatedItemSize="$10"
        ListHeaderComponent={header}
        ListEmptyComponent={<Empty illustration="Orders" title={emptyTitle} />}
        ListFooterComponent={footer}
      />
    );
  }, [
    bottom,
    clearScope,
    emptyTitle,
    hasTrades,
    inline,
    renderItem,
    sectionData,
    showType,
    swapHistoryAlertDismissed,
  ]);
  if (isLoading && !swapTxHistoryList?.length) {
    return (
      <YStack flex={1}>
        {Array.from({ length: 5 }, (_, index) => (
          <ListItem key={index}>
            <Skeleton w="$10" h="$10" radius="round" />
            <YStack>
              <YStack py="$1">
                <Skeleton h="$4" w="$32" />
              </YStack>
              <YStack py="$1">
                <Skeleton h="$3" w="$24" />
              </YStack>
            </YStack>
          </ListItem>
        ))}
      </YStack>
    );
  }
  if (isEmbeddedTab && !sectionData.length) {
    return <MobileTradingTabEmpty title={emptyTitle} />;
  }
  return historyList;
};

export default memo(SwapMarketHistoryList);
