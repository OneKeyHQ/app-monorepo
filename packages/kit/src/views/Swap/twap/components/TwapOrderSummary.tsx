import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import { Badge, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  isSwapTwapCancelling,
  sanitizeSwapTwapLogoUri,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  type ISwapTwapLocalOrder,
  type ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { SwapTxHistoryAvatar } from '../../components/SwapTxHistoryAvatar';
import {
  formatTwapOrderAmount,
  getTwapOrderStatusBadgeConfig,
} from '../utils/twapDisplayUtils';

import type { IntlShape } from 'react-intl';

function TwapOrderAmount({
  atoms,
  token,
  size,
  received = false,
  compact = false,
}: {
  atoms: string;
  token: Pick<ISwapTwapLocalOrder['fromToken'], 'symbol' | 'decimals'>;
  size: '$bodySm' | '$bodyMd' | '$bodyMdMedium' | '$bodyLgMedium';
  received?: boolean;
  compact?: boolean;
}) {
  const amount = formatTwapOrderAmount(atoms, token.decimals, compact);
  const showSign = amount !== undefined && amount !== '0';
  const sign = received ? '+' : '-';
  const textProps = {
    size,
    color: received && showSign ? '$textSuccess' : '$textSubdued',
    numberOfLines: 1,
    ellipsizeMode: 'tail',
    textAlign: 'right',
  } as const;
  return (
    <XStack
      maxWidth={compact ? '56%' : '100%'}
      flexShrink={compact ? 1 : 0}
      gap="$1"
      justifyContent="flex-end"
    >
      <SizableText
        {...textProps}
        flexShrink={compact ? 0 : 1}
        maxWidth={compact ? '75%' : undefined}
      >
        {showSign ? `${sign}${amount}` : (amount ?? '–')}
      </SizableText>
      <SizableText
        {...textProps}
        flexShrink={compact ? 1 : 0}
        ellipsizeMode={compact ? 'middle' : 'tail'}
        maxWidth="$16"
        $gtMd={{ maxWidth: '$24' }}
      >
        {token.symbol}
      </SizableText>
    </XStack>
  );
}

function getOpenOrderAmounts(
  intl: IntlShape,
  order: ISwapTwapLocalOrder,
  state: ISwapTwapOrderState,
  compact: boolean,
) {
  const { decimals, symbol } = order.fromToken;
  const sold = formatTwapOrderAmount(
    state.executedSellAmount,
    decimals,
    compact,
  );
  const total = formatTwapOrderAmount(state.totalSellAmount, decimals, compact);
  const planned = `${total ?? '–'} ${symbol}`;
  const hasFill = state.filledParts > 0 || (sold !== undefined && sold !== '0');

  const received = hasFill ? (
    <TwapOrderAmount
      atoms={state.executedBuyAmount}
      token={order.toToken}
      size="$bodyMdMedium"
      received
      compact={compact}
    />
  ) : null;
  const sale = (
    <SizableText
      size="$bodySm"
      color="$textSubdued"
      textAlign="right"
      maxWidth={compact ? '75%' : '100%'}
      numberOfLines={compact ? 1 : 2}
    >
      {hasFill
        ? intl.formatMessage(
            { id: ETranslations.swap_twap_history_sold_none__desc },
            { sold: sold ?? '–', total: planned },
          )
        : intl.formatMessage(
            { id: ETranslations.swap_twap_planned_sell__desc },
            { amount: planned },
          )}
    </SizableText>
  );
  return { received, sale };
}

export function TwapOrderSummary({
  order,
  state,
  variant,
  compact = false,
  networkAction,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
  variant: 'open' | 'history' | 'detail';
  compact?: boolean;
  networkAction?: ReactElement;
}) {
  const intl = useIntl();
  const isDetail = variant === 'detail';
  const titleSize = isDetail ? '$bodyLgMedium' : '$bodyMdMedium';
  const subtitleSize = isDetail ? '$bodyMd' : '$bodySm';
  const badgeConfig =
    (variant === 'history' && state.status !== ESwapTwapOrderStatus.FILLED) ||
    (variant === 'open' && isSwapTwapCancelling(order))
      ? getTwapOrderStatusBadgeConfig(state.status, order)
      : undefined;
  const networkName =
    networkUtils.getLocalNetworkInfo(order.networkId)?.name ?? order.networkId;
  const statusBadge = badgeConfig ? (
    <Badge
      badgeSize="sm"
      badgeType={badgeConfig.badgeType}
      px="$1.5"
      flexShrink={0}
      maxWidth="50%"
    >
      <Badge.Text numberOfLines={1} ellipsizeMode="tail" flexShrink={1}>
        {intl.formatMessage({ id: badgeConfig.labelKey })}
      </Badge.Text>
    </Badge>
  ) : null;

  const avatar = (
    <SwapTxHistoryAvatar
      fromUri={
        sanitizeSwapTwapLogoUri(state.fromTokenInfo?.logoURI) ||
        sanitizeSwapTwapLogoUri(order.fromToken.logoURI) ||
        ''
      }
      toUri={
        sanitizeSwapTwapLogoUri(state.toTokenInfo?.logoURI) ||
        sanitizeSwapTwapLogoUri(order.toToken.logoURI) ||
        ''
      }
      fromSymbol={order.fromToken.symbol}
      toSymbol={order.toToken.symbol}
    />
  );
  const from = order.fromToken.symbol;
  const to = order.toToken.symbol;
  const renderSymbol = (symbol: string, other: string) => (
    <SizableText
      size={titleSize}
      numberOfLines={1}
      ellipsizeMode={compact ? 'middle' : 'tail'}
      flexShrink={compact && symbol.length <= 5 && other.length > 5 ? 0 : 1}
    >
      {symbol}
    </SizableText>
  );
  const pair = (
    <XStack
      alignItems="center"
      gap="$1"
      flexShrink={1}
      minWidth={compact ? '$24' : 0}
    >
      <XStack gap={compact ? '$0.5' : '$1'} flexShrink={1} minWidth={0}>
        {renderSymbol(from, to)}
        <SizableText size={titleSize}>→</SizableText>
        {renderSymbol(to, from)}
      </XStack>
      {statusBadge}
    </XStack>
  );
  const network = (
    <XStack alignItems="center" gap="$1.5" flexShrink={1} minWidth={0}>
      <SizableText
        size={subtitleSize}
        color="$textSubdued"
        numberOfLines={1}
        flexShrink={1}
      >
        {networkName}
      </SizableText>
      {networkAction}
    </XStack>
  );
  const openAmounts =
    variant === 'open'
      ? getOpenOrderAmounts(intl, order, state, compact)
      : undefined;

  // Size the two lines independently so a long sale doesn't squeeze the pair.
  if (compact && openAmounts) {
    return (
      <XStack alignItems="center" gap="$6" $platform-web={{ gap: '$7' }}>
        {avatar}
        <YStack gap="$0.5" flex={1} minWidth={0}>
          <XStack alignItems="center" justifyContent="space-between" gap="$1.5">
            {pair}
            {openAmounts.received}
          </XStack>
          <XStack alignItems="center" justifyContent="space-between" gap="$1.5">
            {network}
            {openAmounts.sale}
          </XStack>
        </YStack>
      </XStack>
    );
  }

  return (
    <XStack alignItems="center" gap={isDetail ? '$3' : '$1.5'}>
      <XStack
        alignItems="center"
        gap={isDetail ? '$8' : '$6'}
        $platform-web={{ gap: isDetail ? '$8' : '$7' }}
        flex={1}
        minWidth={0}
      >
        {avatar}
        <YStack gap="$0.5" flex={1} minWidth={0}>
          {pair}
          {network}
        </YStack>
      </XStack>
      {openAmounts ? (
        <YStack gap="$0.5" alignItems="flex-end" maxWidth="50%">
          {openAmounts.received}
          {openAmounts.sale}
        </YStack>
      ) : (
        <YStack
          gap="$0.5"
          alignItems="flex-end"
          maxWidth={isDetail ? '46%' : '36%'}
        >
          <TwapOrderAmount
            atoms={state.executedBuyAmount}
            token={order.toToken}
            size={titleSize}
            received
          />
          <TwapOrderAmount
            atoms={state.executedSellAmount}
            token={order.fromToken}
            size={subtitleSize}
          />
        </YStack>
      )}
    </XStack>
  );
}
