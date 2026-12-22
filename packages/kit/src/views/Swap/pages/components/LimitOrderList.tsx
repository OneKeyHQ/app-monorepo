import { Fragment, useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Dialog,
  SectionList,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useSwapLimitOrdersCancelingAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  useInAppNotificationAtom,
  useSwapLimitOrdersLoadingAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type {
  ESwapLimitOrderStatus,
  IFetchLimitOrderRes,
} from '@onekeyhq/shared/types/swap/types';
import { ESwapCancelLimitOrderSource } from '@onekeyhq/shared/types/swap/types';

import LimitOrderListItem from '../../components/LimitOrderListItem';
import { SwapOrdersEmpty } from '../../components/SwapOrdersEmpty';
import { useSwapBuildTx } from '../../hooks/useSwapBuiltTx';
import { useSwapLimitOrdersLocalDataVisibility } from '../../hooks/useSwapLocalDataVisibility';
import { SwapTestIDs } from '../../testIDs';
import { isSwapLimitOpenOrder } from '../../utils/swapMarketHistory';

import LimitOrderCancelDialog from './LimitOrderCancelDialog';

interface ILimitOrderListProps {
  onClickCell: (item: IFetchLimitOrderRes) => void;
  inline?: boolean;
  isLoading?: boolean;
  type: 'open' | 'history';
}

interface ISectionData {
  title: string;
  status?: ESwapLimitOrderStatus;
  data: IFetchLimitOrderRes[];
}

function renderSectionHeader({ section }: { section: ISectionData }) {
  return (
    <XStack px="$2" pb="$2" alignItems="center">
      <SizableText size="$bodyMd" color="$textSubdued">
        {section.title}
      </SizableText>
    </XStack>
  );
}

const LimitOrderList = ({
  inline = false,
  isLoading,
  type,
  onClickCell,
}: ILimitOrderListProps) => {
  const { gtMd } = useMedia();
  const intl = useIntl();
  const [cancelLoading, setCancelLoading] = useSwapLimitOrdersCancelingAtom();
  const { cancelLimitOrder } = useSwapBuildTx();
  const [{ swapLimitOrders, swapLimitOrdersAccountIdKey }] =
    useInAppNotificationAtom();
  const [swapLimitOrdersLoading] = useSwapLimitOrdersLoadingAtom();
  const { shouldShowSwapLocalData, shouldShowSwapLimitOrders } =
    useSwapLimitOrdersLocalDataVisibility(swapLimitOrdersAccountIdKey);

  const runCancel = useCallback(
    async (item: IFetchLimitOrderRes) => {
      try {
        setCancelLoading((prev) => ({
          ...prev,
          [item.orderId]: true,
        }));
        await cancelLimitOrder(item, ESwapCancelLimitOrderSource.LIST);
      } catch (error) {
        console.error(error);
      } finally {
        setCancelLoading((prev) => ({
          ...prev,
          [item.orderId]: false,
        }));
      }
    },
    [cancelLimitOrder, setCancelLoading],
  );
  const onCancel = useCallback(
    async (item: IFetchLimitOrderRes) => {
      const dialog = Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.limit_cancel_order_title,
        }),
        description: intl.formatMessage(
          {
            id: ETranslations.limit_cancel_order_content,
          },
          {
            orderID: `${item.orderId.slice(0, 6)}...${item.orderId.slice(-4)}`,
          },
        ),
        renderContent: <LimitOrderCancelDialog item={item} />,
        onConfirm: async () => {
          await dialog.close();
          await runCancel(item);
        },
        showCancelButton: true,
        showConfirmButton: true,
      });
    },
    [intl, runCancel],
  );
  const renderItem = useCallback(
    ({ item, index }: { item: IFetchLimitOrderRes; index: number }) => (
      <LimitOrderListItem
        testID={SwapTestIDs.limitOrderItem(index)}
        item={item}
        cancelLoading={cancelLoading[item.orderId]}
        onClickCell={onClickCell}
        onCancel={onCancel}
      />
    ),
    [cancelLoading, onCancel, onClickCell],
  );

  const orderData = useMemo(() => {
    if (!shouldShowSwapLimitOrders) {
      return [];
    }
    let filteredData = swapLimitOrders;
    if (type === 'open') {
      filteredData = swapLimitOrders.filter(isSwapLimitOpenOrder);
    } else {
      filteredData = swapLimitOrders.filter(
        (order) => !isSwapLimitOpenOrder(order),
      );
    }
    return (
      filteredData?.toSorted((a, b) => {
        const aDate = new BigNumber(a.createdAt).toNumber();
        const bDate = new BigNumber(b.createdAt).toNumber();
        return bDate - aDate;
      }) ?? []
    );
  }, [shouldShowSwapLimitOrders, swapLimitOrders, type]);

  const sectionData = useMemo(() => {
    const groupByDay = orderData.reduce<Record<string, IFetchLimitOrderRes[]>>(
      (acc, item) => {
        const date = new Date(item.createdAt);
        const monthDay = formatDate(date, {
          hideTimeForever: true,
          hideYear: false,
        });

        if (!acc[monthDay]) {
          acc[monthDay] = [];
        }

        acc[monthDay].push(item);

        return acc;
      },
      {},
    );

    const result: ISectionData[] = Object.entries(groupByDay).map(
      ([title, data]) => ({
        title,
        data,
      }),
    );
    return result;
  }, [orderData]);

  const loadingSkeleton = useMemo(
    () =>
      Array.from({ length: gtMd ? 4 : 3 }).map((_, index) => (
        <ListItem key={index}>
          <Skeleton w="$10" h="$10" borderRadius="$2" />
        </ListItem>
      )),
    [gtMd],
  );

  if (
    shouldShowSwapLocalData &&
    !shouldShowSwapLimitOrders &&
    (isLoading || swapLimitOrdersLoading)
  ) {
    return loadingSkeleton;
  }
  if ((inline || !gtMd) && !sectionData.length) {
    return <SwapOrdersEmpty />;
  }
  // The trade form owns vertical scrolling. Its scroll events cannot advance
  // the render window of a nested FlashList with scrolling disabled.
  if (inline) {
    return (
      <YStack gap="$5">
        {sectionData.map((section) => (
          <YStack key={section.title}>
            {renderSectionHeader({ section })}
            {section.data.map((item, index) => (
              <Fragment key={item.orderId}>
                {renderItem({ item, index })}
              </Fragment>
            ))}
          </YStack>
        ))}
      </YStack>
    );
  }
  return (
    <SectionList
      flex={1}
      nestedScrollEnabled={platformEnv.isNativeAndroid}
      borderRadius="$3"
      estimatedItemSize="$20"
      sections={sectionData}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      ListEmptyComponent={<SwapOrdersEmpty />}
    />
  );
};

export default LimitOrderList;
