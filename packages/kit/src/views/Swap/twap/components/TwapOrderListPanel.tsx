import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  Empty,
  Notice,
  Progress,
  ScrollView,
  SegmentControl,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { getSwapTwapOrderProgress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { ESwapTwapOrderStatus } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';
import {
  formatTwapAtomAmount,
  formatTwapEndedDate,
  getTwapOrderStatusBadgeConfig,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

import type { ITwapNextPartWarning } from '../utils/twapDisplayUtils';

type ITwapOrderPanelTab = 'open' | 'history';

function TabPill({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Stack
      px="$2.5"
      py="$1"
      borderRadius="$3"
      bg={selected ? '$bgStrong' : undefined}
      cursor="pointer"
      userSelect="none"
      hoverStyle={selected ? undefined : { bg: '$bgHover' }}
      pressStyle={selected ? undefined : { bg: '$bgActive' }}
      onPress={onPress}
    >
      <SizableText
        size="$headingMd"
        color={selected ? '$text' : '$textSubdued'}
      >
        {label}
      </SizableText>
    </Stack>
  );
}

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
  const state = useMemo(() => resolveTwapEffectiveOrderState(order), [order]);
  const progress = useMemo(() => getSwapTwapOrderProgress(state), [state]);
  const badgeConfig = getTwapOrderStatusBadgeConfig(state.status);

  const progressPercent = useMemo(() => {
    if (state.numberOfParts <= 0) return 0;
    const completed = state.filledParts + progress.skippedParts;
    return Math.min(100, Math.round((completed / state.numberOfParts) * 100));
  }, [progress.skippedParts, state.filledParts, state.numberOfParts]);

  const subtitleText = useMemo(() => {
    const partText = intl.formatMessage(
      { id: ETranslations.swap_twap_part_progress__desc },
      {
        current: progress.currentPartIndex,
        total: state.numberOfParts,
      },
    );
    const leftFormatted = formatTwapAtomAmount(
      progress.unsoldSellAmount,
      order.fromToken.decimals,
      6,
    );
    const leftText = intl.formatMessage(
      { id: ETranslations.swap_twap_amount_left__desc },
      { amount: `${leftFormatted} ${order.fromToken.symbol}` },
    );
    if (progress.skippedParts > 0) {
      const skippedText = intl.formatMessage(
        { id: ETranslations.swap_twap_skipped_count__desc },
        { count: progress.skippedParts },
      );
      return `${partText} · ${skippedText} · ${leftText}`;
    }
    return `${partText} · ${leftText}`;
  }, [
    intl,
    order.fromToken.decimals,
    order.fromToken.symbol,
    progress.currentPartIndex,
    progress.skippedParts,
    progress.unsoldSellAmount,
    state.numberOfParts,
  ]);

  return (
    <YStack
      px="$4"
      py="$3.5"
      gap="$2.5"
      borderRadius="$3"
      borderWidth={1}
      borderColor="$borderSubdued"
      bg="$bg"
      cursor="pointer"
      userSelect="none"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={() => onPress(order)}
    >
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <YStack gap="$0.5" flex={1}>
          <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
            {`${order.fromToken.symbol} → ${order.toToken.symbol}`}
          </SizableText>
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {subtitleText}
          </SizableText>
        </YStack>
        <Badge badgeSize="sm" badgeType={badgeConfig.badgeType}>
          {intl.formatMessage({ id: badgeConfig.labelKey })}
        </Badge>
      </XStack>

      <Progress value={progressPercent} size="small" />

      {warning ? (
        <Notice
          type="warning"
          title={intl.formatMessage(
            {
              id:
                warning.kind === 'balance'
                  ? ETranslations.swap_twap_insufficient_balance_for_part__title
                  : ETranslations.swap_twap_insufficient_allowance_for_part__title,
            },
            {
              token: order.fromToken.symbol,
              number: warning.partNumber,
            },
          )}
          description={intl.formatMessage(
            {
              id:
                warning.kind === 'balance'
                  ? ETranslations.swap_twap_insufficient_balance_for_part__desc
                  : ETranslations.swap_twap_insufficient_allowance_for_part__desc,
            },
            {
              amount: warning.deficitDisplayAmount,
              time: warning.timeText,
            },
          )}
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
  const intl = useIntl();
  const state = useMemo(() => resolveTwapEffectiveOrderState(order), [order]);
  const badgeConfig = getTwapOrderStatusBadgeConfig(state.status);

  const soldSummaryText = useMemo(() => {
    const soldAtoms = new BigNumber(state.executedSellAmount || '0');
    const soldFormatted = formatTwapAtomAmount(
      state.executedSellAmount,
      order.fromToken.decimals,
      6,
    );
    const totalFormatted = formatTwapAtomAmount(
      state.totalSellAmount,
      order.fromToken.decimals,
      6,
    );
    const receivedFormatted = formatTwapAtomAmount(
      state.executedBuyAmount,
      order.toToken.decimals,
      6,
    );

    if (!soldAtoms.isFinite() || soldAtoms.lte(0)) {
      return intl.formatMessage(
        { id: ETranslations.swap_twap_history_sold_none__desc },
        {
          sold: '0',
          total: `${totalFormatted} ${order.fromToken.symbol}`,
        },
      );
    }
    if (state.status === ESwapTwapOrderStatus.FILLED) {
      return intl.formatMessage(
        { id: ETranslations.swap_twap_history_sold__desc },
        {
          sold: `${soldFormatted} ${order.fromToken.symbol}`,
          received: `${receivedFormatted} ${order.toToken.symbol}`,
        },
      );
    }
    return intl.formatMessage(
      { id: ETranslations.swap_twap_history_sold_partial__desc },
      {
        sold: soldFormatted,
        total: `${totalFormatted} ${order.fromToken.symbol}`,
        received: `${receivedFormatted} ${order.toToken.symbol}`,
      },
    );
  }, [
    intl,
    order.fromToken.decimals,
    order.fromToken.symbol,
    order.toToken.decimals,
    order.toToken.symbol,
    state.executedBuyAmount,
    state.executedSellAmount,
    state.status,
    state.totalSellAmount,
  ]);

  const endTimeText = useMemo(
    () => formatTwapEndedDate(state.endTime),
    [state.endTime],
  );

  return (
    <YStack
      px="$4"
      py="$3.5"
      borderRadius="$3"
      borderWidth={1}
      borderColor="$borderSubdued"
      bg="$bg"
      cursor="pointer"
      userSelect="none"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={() => onPress(order)}
    >
      <XStack alignItems="center" justifyContent="space-between" gap="$2">
        <YStack gap="$0.5" flex={1}>
          <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
            {`${order.fromToken.symbol} → ${order.toToken.symbol}`}
          </SizableText>
          <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
            {soldSummaryText}
          </SizableText>
        </YStack>
        <YStack gap="$0.5" alignItems="flex-end" flexShrink={0}>
          <Badge badgeSize="sm" badgeType={badgeConfig.badgeType}>
            {intl.formatMessage({ id: badgeConfig.labelKey })}
          </Badge>
          <SizableText size="$bodySm" color="$textSubdued">
            {endTimeText}
          </SizableText>
        </YStack>
      </XStack>
    </YStack>
  );
});

function TwapOrdersEmpty() {
  const intl = useIntl();
  return (
    <Empty
      illustration="Orders"
      title={intl.formatMessage({
        id: ETranslations.Limit_order_history_empty,
      })}
      description={intl.formatMessage({
        id: ETranslations.Limit_order_history_empty_content,
      })}
    />
  );
}

export const TwapOrderList = memo(function TwapOrderList({
  type,
  orders,
  warningsByOrderId,
  onOrderPress,
}: {
  type: ITwapOrderPanelTab;
  orders: ISwapTwapLocalOrder[];
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder) => void;
}) {
  if (!orders.length) {
    return (
      <YStack py="$8" alignItems="center" justifyContent="center">
        <TwapOrdersEmpty />
      </YStack>
    );
  }

  return (
    <YStack gap="$3">
      {orders.map((order) =>
        type === 'open' ? (
          <TwapOpenOrderCard
            key={order.id}
            order={order}
            warning={warningsByOrderId?.[order.id]}
            onPress={onOrderPress}
          />
        ) : (
          <TwapHistoryOrderCard
            key={order.id}
            order={order}
            onPress={onOrderPress}
          />
        ),
      )}
    </YStack>
  );
});

// Order history dialog body. Same layout as the Limit order dialog
// (LimitOrderListModal): full-width segment control and no outer card, so
// switching the dialog's order type does not change its frame.
export const TwapOrderListDialogBody = memo(function TwapOrderListDialogBody({
  openOrders,
  historyOrders,
  warningsByOrderId,
  onOrderPress,
}: {
  openOrders: ISwapTwapLocalOrder[];
  historyOrders: ISwapTwapLocalOrder[];
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder) => void;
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
            value: 'open',
          },
          {
            label: intl.formatMessage({
              id: ETranslations.Limit_order_history,
            }),
            value: 'history',
          },
        ]}
        onChange={(value) => setActiveTab(value as ITwapOrderPanelTab)}
        value={activeTab}
      />
      {/* The Limit dialog shows its empty state without extra padding. */}
      {orders.length ? (
        <ScrollView flex={1} showsVerticalScrollIndicator={false}>
          <TwapOrderList
            type={activeTab}
            orders={orders}
            warningsByOrderId={warningsByOrderId}
            onOrderPress={onOrderPress}
          />
        </ScrollView>
      ) : (
        <TwapOrdersEmpty />
      )}
    </YStack>
  );
});

export const TwapDesktopOrderPanel = memo(function TwapDesktopOrderPanel({
  openOrders,
  historyOrders,
  warningsByOrderId,
  onOrderPress,
  defaultTab = 'open',
  borderless,
}: {
  openOrders: ISwapTwapLocalOrder[];
  historyOrders: ISwapTwapLocalOrder[];
  warningsByOrderId?: Record<string, ITwapNextPartWarning | undefined>;
  onOrderPress: (order: ISwapTwapLocalOrder) => void;
  defaultTab?: ITwapOrderPanelTab;
  // Beside the form on a landscape tablet. No border or padding: the tabs and
  // orders line up with the page's columns and the tabs sit level with the
  // page's own. It takes the height of its slot instead of its own bounds.
  borderless?: boolean;
}) {
  const intl = useIntl();
  const [activeTab, setActiveTab] = useState<ITwapOrderPanelTab>(defaultTab);

  const switchToOpenTab = useCallback(() => {
    setActiveTab('open');
  }, []);

  useEffect(() => {
    appEventBus.on(
      EAppEventBusNames.SwapLimitOrderBuildSuccess,
      switchToOpenTab,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapLimitOrderBuildSuccess,
        switchToOpenTab,
      );
    };
  }, [switchToOpenTab]);

  const items = activeTab === 'open' ? openOrders : historyOrders;

  return (
    <YStack
      px={borderless ? '$0' : '$5'}
      pt={borderless ? '$0' : '$5'}
      pb="$5"
      gap="$3"
      borderRadius="$5"
      borderWidth={borderless ? 0 : 1}
      borderColor="$borderSubdued"
      flex={borderless ? 1 : undefined}
      minHeight={362}
      maxHeight={borderless ? undefined : 654}
      elevationAndroid={borderless ? undefined : '$1'}
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={borderless ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
    >
      <XStack gap="$1" alignItems="center">
        <TabPill
          label={intl.formatMessage({ id: ETranslations.Limit_open_order })}
          selected={activeTab === 'open'}
          onPress={() => setActiveTab('open')}
        />
        <TabPill
          label={intl.formatMessage({ id: ETranslations.Limit_order_history })}
          selected={activeTab === 'history'}
          onPress={() => setActiveTab('history')}
        />
      </XStack>
      <ScrollView
        flex={1}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        <TwapOrderList
          type={activeTab}
          orders={items}
          warningsByOrderId={warningsByOrderId}
          onOrderPress={onOrderPress}
        />
      </ScrollView>
    </YStack>
  );
});
