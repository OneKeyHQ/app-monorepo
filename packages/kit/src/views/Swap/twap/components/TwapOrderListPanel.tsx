import { memo, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Heading,
  Notice,
  ScrollView,
  SegmentControl,
  Spinner,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getSwapTwapProgressPercent } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { SwapOrdersEmpty } from '../../components/SwapOrdersEmpty';
import { SwapOrderTabsPanel } from '../../components/SwapOrderTabsPanel';
import { logTwapOrderAction } from '../utils/twapAnalytics';
import {
  formatTwapNextPartWarning,
  groupTwapOrdersByDay,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

import { TwapOpenOrderProgress } from './TwapOpenOrderProgress';
import { TwapOrderSummary } from './TwapOrderSummary';

import type { ISwapRateTab } from '../../components/SwapOrderTabsPanel';
import type { ITwapNextPartWarning } from '../utils/twapDisplayUtils';

type ITwapOrderPanelTab = 'open' | 'history';

const TwapOpenOrderCard = memo(function TwapOpenOrderCard({
  order,
  warning,
  onPress,
}: {
  order: ISwapTwapLocalOrder;
  warning?: ITwapNextPartWarning;
  onPress: (order: ISwapTwapLocalOrder) => void;
}) {
  const intl = useIntl();
  const { sm } = useMedia();
  const state = useMemo(() => resolveTwapEffectiveOrderState(order), [order]);
  const progressPercent = getSwapTwapProgressPercent(state);

  return (
    <YStack
      testID="swap-twap-open-order-card"
      px={sm ? '$3' : '$4'}
      py="$3.5"
      gap="$2.5"
      borderRadius="$3"
      bg="$bgSubdued"
      cursor="pointer"
      userSelect="none"
      hoverStyle={{ bg: '$bgStrongHover' }}
      pressStyle={{ bg: '$bgStrongActive' }}
      onPress={() => onPress(order)}
    >
      <TwapOrderSummary
        order={order}
        state={state}
        variant="open"
        compact={sm}
      />

      <TwapOpenOrderProgress value={progressPercent} />

      {warning ? (
        <Notice
          type="warning"
          {...formatTwapNextPartWarning({
            intl,
            warning,
            tokenSymbol: order.fromToken.symbol,
          })}
        />
      ) : null}
    </YStack>
  );
});

const TwapHistoryOrderCard = memo(function TwapHistoryOrderCard({
  order,
  onPress,
}: {
  order: ISwapTwapLocalOrder;
  onPress: (order: ISwapTwapLocalOrder) => void;
}) {
  const state = useMemo(() => resolveTwapEffectiveOrderState(order), [order]);
  return (
    <YStack
      py="$3"
      $platform-web={{ px: '$3' }}
      borderRadius="$3"
      bg="$bg"
      cursor="pointer"
      userSelect="none"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={() => onPress(order)}
    >
      <TwapOrderSummary order={order} state={state} variant="history" />
    </YStack>
  );
});

export const TwapOrderList = memo(function TwapOrderList({
  type,
  orders,
  loading,
  onRetry,
  warningsByOrderId,
  onOrderPress,
}: {
  type: ITwapOrderPanelTab;
  orders: ISwapTwapLocalOrder[];
  loading: boolean;
  onRetry?: () => void;
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder) => void;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const groups = useMemo(() => groupTwapOrdersByDay(orders), [orders]);
  if (!orders.length) {
    if (!loading && onRetry) {
      return (
        <YStack py="$8" alignItems="center">
          <Button
            size="small"
            variant="secondary"
            testID="twap-orders-retry"
            onPress={onRetry}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </YStack>
      );
    }
    if (!gtMd && !loading) return <SwapOrdersEmpty />;
    return (
      <YStack py="$8" alignItems="center" justifyContent="center">
        {loading ? <Spinner /> : <SwapOrdersEmpty />}
      </YStack>
    );
  }

  return (
    <YStack gap="$5">
      {groups.map((group) => (
        <YStack key={group.title} gap="$3">
          <Heading size="$headingXs" color="$textSubdued">
            {group.title}
          </Heading>
          {type === 'history' ? (
            <YStack>
              {group.orders.map((order) => (
                <TwapHistoryOrderCard
                  key={order.id}
                  order={order}
                  onPress={onOrderPress}
                />
              ))}
            </YStack>
          ) : (
            group.orders.map((order) => (
              <TwapOpenOrderCard
                key={order.id}
                order={order}
                warning={warningsByOrderId?.[order.id]}
                onPress={onOrderPress}
              />
            ))
          )}
        </YStack>
      ))}
    </YStack>
  );
});

// Order history dialog body. Same layout as the Limit order dialog
// (LimitOrderListModal): full-width segment control and no outer card, so
// switching the dialog's order type does not change its frame.
export const TwapOrderListDialogBody = memo(function TwapOrderListDialogBody({
  openOrders,
  historyOrders,
  loading,
  onRetry,
  warningsByOrderId,
  onOrderPress,
}: {
  openOrders: ISwapTwapLocalOrder[];
  historyOrders: ISwapTwapLocalOrder[];
  loading: boolean;
  onRetry?: () => void;
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder, onViewHistory: () => void) => void;
}) {
  const intl = useIntl();
  const [activeTab, setActiveTab] = useState<ITwapOrderPanelTab>('open');
  const orders = activeTab === 'open' ? openOrders : historyOrders;

  return (
    <YStack px="$4" pt="$2" gap="$4" flex={1}>
      <SegmentControl
        w="100%"
        fullWidth
        options={[
          {
            label: intl.formatMessage({ id: ETranslations.Limit_open_order }),
            testID: 'twap-dialog-tab-open',
            value: 'open',
          },
          {
            label: intl.formatMessage({
              id: ETranslations.Limit_order_history,
            }),
            testID: 'twap-dialog-tab-history',
            value: 'history',
          },
        ]}
        onChange={(value) => {
          if (
            (value === 'open' || value === 'history') &&
            value !== activeTab
          ) {
            logTwapOrderAction({
              action: 'switchTab',
              source: 'historyDialog',
              tab: value,
            });
            setActiveTab(value);
          }
        }}
        value={activeTab}
      />
      {/* The Limit dialog shows its empty state without extra padding. */}
      {orders.length || loading || onRetry ? (
        <ScrollView flex={1} showsVerticalScrollIndicator={false}>
          <TwapOrderList
            type={activeTab}
            orders={orders}
            loading={loading}
            onRetry={onRetry}
            warningsByOrderId={warningsByOrderId}
            onOrderPress={(order) =>
              onOrderPress(order, () => setActiveTab('history'))
            }
          />
        </ScrollView>
      ) : (
        <SwapOrdersEmpty />
      )}
    </YStack>
  );
});

export const TwapDesktopOrderPanel = memo(function TwapDesktopOrderPanel({
  openOrders,
  historyOrders,
  loading,
  onRetry,
  warningsByOrderId,
  onOrderPress,
  borderless,
  rateTab,
}: {
  openOrders: ISwapTwapLocalOrder[];
  historyOrders: ISwapTwapLocalOrder[];
  loading: boolean;
  onRetry?: () => void;
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder) => void;
  borderless?: boolean;
  rateTab?: ISwapRateTab;
}) {
  return (
    <SwapOrderTabsPanel borderless={borderless} rateTab={rateTab}>
      {(activeTab) => (
        <ScrollView
          flex={1}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <TwapOrderList
            type={activeTab}
            loading={loading}
            onRetry={onRetry}
            orders={activeTab === 'open' ? openOrders : historyOrders}
            warningsByOrderId={warningsByOrderId}
            onOrderPress={onOrderPress}
          />
        </ScrollView>
      )}
    </SwapOrderTabsPanel>
  );
});
