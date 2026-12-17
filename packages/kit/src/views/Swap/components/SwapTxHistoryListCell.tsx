import type { ReactNode } from 'react';
import { useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Badge,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getSwapHistoryPreviewBadgeKind } from '@onekeyhq/shared/src/utils/swapHistoryPreviewUtils';
import {
  getSwapHistoryDisplayFromAmount,
  getSwapHistoryDisplayToAmount,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  ESwapExtraStatus,
  ESwapLimitOrderStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchLimitOrderRes,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';

import { Token } from '../../../components/Token';
import { getSwapHistoryStatusTextProps } from '../utils/utils';

import { getLimitOrderDisplayAmounts } from './LimitOrderCard.utils';
import { SwapHistoryPendingDot } from './SwapHistoryPendingDot';

interface ISwapTxHistoryListCellProps {
  item: ISwapTxHistory;
  onClickCell: () => void;
  previewMode?: boolean;
}

export const SwapTxHistoryAvatar = ({
  fromUri,
  toUri,
  fromSymbol,
  toSymbol,
}: {
  fromUri: string;
  toUri: string;
  fromSymbol?: string;
  toSymbol?: string;
}) => (
  <XStack w="$10" h="$10" userSelect="none" alignItems="center" py="$1">
    <YStack
      borderWidth={2}
      borderRadius="$full"
      borderColor="$bg"
      bg="$bgSubdued"
    >
      <Token w="$8" h="$8" tokenImageUri={fromUri} symbol={fromSymbol} />
    </YStack>
    <YStack
      borderWidth={2}
      borderRadius="$full"
      borderColor="$bg"
      ml="$-3.5"
      bg="$bgSubdued"
    >
      <Token w="$8" h="$8" tokenImageUri={toUri} symbol={toSymbol} />
    </YStack>
  </XStack>
);

// One finished or pending order: its pair, kind, state and amounts.
const SwapHistoryRow = ({
  fromToken,
  toToken,
  title,
  badge,
  subContent,
  fromAmount,
  toAmount,
  isUnfilled,
  onPress,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  title: string;
  badge: ReactNode;
  subContent: string;
  fromAmount?: string;
  toAmount?: string;
  // Nothing was paid or received: the amounts are only what the order asked for.
  isUnfilled?: boolean;
  onPress: () => void;
}) => {
  const toColor = isUnfilled ? '$text' : '$textSuccess';
  return (
    <XStack flex={1} px="$3">
      <XStack
        testID="swap-history-item"
        px="$2"
        py="$2.5"
        flex={1}
        onPress={onPress}
        userSelect="none"
        justifyContent="space-between"
        hoverStyle={{
          bg: '$bgHover',
        }}
        pressStyle={{
          bg: '$bgActive',
        }}
        borderRadius="$3"
        alignItems="center"
        cursor="pointer"
      >
        <XStack alignItems="center" gap="$8">
          <SwapTxHistoryAvatar
            fromUri={fromToken?.logoURI ?? ''}
            toUri={toToken?.logoURI ?? ''}
            fromSymbol={fromToken?.symbol}
            toSymbol={toToken?.symbol}
          />
          <YStack>
            <XStack alignItems="center" gap="$1.5">
              <SizableText
                size="$bodyMdMedium"
                flexShrink={1}
                numberOfLines={1}
                pointerEvents="none"
              >
                {title}
              </SizableText>
              {badge}
            </XStack>
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              flexShrink={1}
              numberOfLines={1}
              pointerEvents="none"
            >
              {subContent}
            </SizableText>
          </YStack>
        </XStack>
        <YStack alignItems="flex-end" flexShrink={0}>
          <SizableText
            size="$bodyMdMedium"
            color={toColor}
            textAlign="right"
            pointerEvents="none"
          >
            {isUnfilled ? null : '+'}
            <NumberSizeableText
              size="$bodyMdMedium"
              color={toColor}
              formatter="balance"
              pointerEvents="none"
            >
              {toAmount ?? '--'}
            </NumberSizeableText>{' '}
            <SizableText
              size="$bodyMdMedium"
              color={toColor}
              pointerEvents="none"
            >
              {toToken?.symbol ?? ''}
            </SizableText>
          </SizableText>
          <SizableText
            size="$bodySm"
            color="$textSubdued"
            textAlign="right"
            pointerEvents="none"
          >
            {isUnfilled ? null : '-'}
            <NumberSizeableText
              size="$bodySm"
              color="$textSubdued"
              formatter="balance"
              pointerEvents="none"
            >
              {fromAmount}
            </NumberSizeableText>{' '}
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              pointerEvents="none"
            >
              {fromToken?.symbol ?? ''}
            </SizableText>
          </SizableText>
        </YStack>
      </XStack>
    </XStack>
  );
};

// A filled order shows no badge, as a finished trade doesn't.
const LIMIT_ORDER_BADGES: Partial<
  Record<
    ESwapLimitOrderStatus,
    { type: 'warning' | 'critical' | 'success'; labelId: ETranslations }
  >
> = {
  [ESwapLimitOrderStatus.CANCELLED]: {
    type: 'warning',
    labelId: ETranslations.Limit_order_status_cancelled,
  },
  [ESwapLimitOrderStatus.EXPIRED]: {
    type: 'critical',
    labelId: ETranslations.limit_order_expired,
  },
  [ESwapLimitOrderStatus.PARTIALLY_FILLED]: {
    type: 'success',
    labelId: ETranslations.Limit_order_history_status_partially_filled,
  },
};

const SwapTxHistoryListCell = ({
  item,
  onClickCell,
  previewMode,
}: ISwapTxHistoryListCellProps) => {
  const intl = useIntl();
  const statusBadge = useMemo(() => {
    // The preview cell renders previewBadge instead, so skip building this badge
    // in preview mode.
    if (previewMode) {
      return null;
    }
    if (item.extraStatus === ESwapExtraStatus.HOLD) {
      return (
        <Badge badgeType="warning" badgeSize="lg">
          {intl.formatMessage({
            id: ETranslations.swap_ch_status_hold,
          })}
        </Badge>
      );
    }
    if (item.status === ESwapTxHistoryStatus.FAILED) {
      return (
        <Badge badgeType="critical" badgeSize="lg" borderRadius="$4">
          <SizableText size="$bodySm" color="$textCritical">
            {intl.formatMessage({
              id: ETranslations.swap_history_status_failed,
            })}
          </SizableText>
        </Badge>
      );
    }
    if (item.status === ESwapTxHistoryStatus.EXPIRED) {
      const { key, color } = getSwapHistoryStatusTextProps(item.status);
      return (
        <Badge badgeType="critical" badgeSize="lg" borderRadius="$4">
          <SizableText size="$bodySm" color={color}>
            {intl.formatMessage({ id: key })}
          </SizableText>
        </Badge>
      );
    }
    if (item.status === ESwapTxHistoryStatus.REFUNDED) {
      const { key } = getSwapHistoryStatusTextProps(item.status);
      return (
        <Badge badgeType="success" badgeSize="lg">
          {intl.formatMessage({ id: key })}
        </Badge>
      );
    }
    if (item.status === ESwapTxHistoryStatus.CANCELED) {
      return (
        <Badge badgeType="warning" badgeSize="lg">
          {intl.formatMessage({
            id: ETranslations.swap_history_status_canceled,
          })}
        </Badge>
      );
    }
    if (item.status === ESwapTxHistoryStatus.CANCELING) {
      return (
        <Badge badgeType="warning" badgeSize="lg">
          {intl.formatMessage({
            id: ETranslations.swap_history_status_cancelling,
          })}
        </Badge>
      );
    }
    return null;
  }, [intl, item.extraStatus, item.status, previewMode]);

  const previewBadge = useMemo(() => {
    if (!previewMode) {
      return null;
    }
    const kind = getSwapHistoryPreviewBadgeKind(item);
    if (kind === 'none') {
      return null;
    }
    if (kind === 'hold') {
      return (
        <Badge badgeType="warning" badgeSize="sm">
          {intl.formatMessage({ id: ETranslations.swap_ch_status_hold })}
        </Badge>
      );
    }
    if (kind === 'pending') {
      return (
        <Badge badgeType="info" badgeSize="sm">
          <XStack alignItems="center" gap="$1">
            <SwapHistoryPendingDot />
            <Badge.Text>
              {intl.formatMessage({
                id: ETranslations.swap_history_status_pending,
              })}
            </Badge.Text>
          </XStack>
        </Badge>
      );
    }
    if (kind === 'failed' || kind === 'expired') {
      const { key } = getSwapHistoryStatusTextProps(item.status);
      return (
        <Badge badgeType="critical" badgeSize="sm">
          {intl.formatMessage({ id: key })}
        </Badge>
      );
    }
    if (kind === 'refunded') {
      const { key } = getSwapHistoryStatusTextProps(item.status);
      return (
        <Badge badgeType="success" badgeSize="sm">
          {intl.formatMessage({ id: key })}
        </Badge>
      );
    }
    return (
      <Badge badgeType="default" badgeSize="sm">
        {intl.formatMessage({ id: ETranslations.swap_history_status_canceled })}
      </Badge>
    );
  }, [previewMode, item, intl]);

  const subContent = useMemo(() => {
    const isBridge =
      item.baseInfo?.fromNetwork?.networkId !==
      item.baseInfo?.toNetwork?.networkId;

    const fromNetworkName = item.baseInfo.fromNetwork?.name ?? '';
    const toNetworkName = item.baseInfo.toNetwork?.name ?? '';

    const chainDisplay = isBridge
      ? `${fromNetworkName} to ${toNetworkName}`
      : fromNetworkName;

    return chainDisplay;
  }, [
    item.baseInfo.fromNetwork?.networkId,
    item.baseInfo.fromNetwork?.name,
    item.baseInfo.toNetwork?.networkId,
    item.baseInfo.toNetwork?.name,
  ]);

  const title = useMemo(() => {
    // Stock trades are labelled Buy/Sell instead of Swap/Bridge: receiving the
    // stock token (toToken.isStock) is a Buy, paying with it (fromToken.isStock)
    // is a Sell.
    const fromStock = Boolean(item.baseInfo?.fromToken?.isStock);
    const toStock = Boolean(item.baseInfo?.toToken?.isStock);
    if (fromStock || toStock) {
      return intl.formatMessage({
        id: toStock ? ETranslations.global_buy : ETranslations.global_sell,
      });
    }

    // Determine if this is a bridge or swap transaction
    const isBridge =
      item.baseInfo?.fromNetwork?.networkId !==
      item.baseInfo?.toNetwork?.networkId;

    return intl.formatMessage({
      id: isBridge
        ? ETranslations.swap_page_bridge
        : ETranslations.swap_page_swap,
    });
  }, [
    intl,
    item.baseInfo?.fromToken?.isStock,
    item.baseInfo?.toToken?.isStock,
    item.baseInfo.fromNetwork?.networkId,
    item.baseInfo.toNetwork?.networkId,
  ]);
  const fromTokenAmountFinal = useMemo(() => {
    const extraAmount = item.swapInfo.otherFeeInfos?.find((extraItem) =>
      equalTokenNoCaseSensitive({
        token1: extraItem.token,
        token2: item.baseInfo.fromToken,
      }),
    )?.amount;
    const rawAmount = new BigNumber(item.baseInfo.fromAmount)
      .plus(extraAmount ?? 0)
      .toFixed();
    return getSwapHistoryDisplayFromAmount(item, rawAmount);
  }, [item]);
  return (
    <SwapHistoryRow
      fromToken={item.baseInfo.fromToken}
      toToken={item.baseInfo.toToken}
      title={title}
      badge={previewMode ? previewBadge : statusBadge}
      subContent={subContent}
      fromAmount={fromTokenAmountFinal}
      toAmount={getSwapHistoryDisplayToAmount(item)}
      onPress={onClickCell}
    />
  );
};

// A finished limit order as a row among the trades.
export const SwapLimitOrderHistoryListCell = ({
  item,
  onClickCell,
}: {
  item: IFetchLimitOrderRes;
  onClickCell: () => void;
}) => {
  const intl = useIntl();
  const { isExecuted, displayFromAmount, displayToAmount } =
    getLimitOrderDisplayAmounts(item);
  const badge = LIMIT_ORDER_BADGES[item.status];
  return (
    <SwapHistoryRow
      fromToken={item.fromTokenInfo}
      toToken={item.toTokenInfo}
      title={intl.formatMessage({ id: ETranslations.swap_page_limit })}
      badge={
        badge ? (
          <Badge badgeType={badge.type} badgeSize="lg">
            {intl.formatMessage({ id: badge.labelId })}
          </Badge>
        ) : null
      }
      subContent={networkUtils.getLocalNetworkInfo(item.networkId)?.name ?? ''}
      fromAmount={displayFromAmount.toFixed()}
      toAmount={displayToAmount.toFixed()}
      isUnfilled={
        !isExecuted &&
        (item.status === ESwapLimitOrderStatus.CANCELLED ||
          item.status === ESwapLimitOrderStatus.EXPIRED)
      }
      onPress={onClickCell}
    />
  );
};

export default SwapTxHistoryListCell;
