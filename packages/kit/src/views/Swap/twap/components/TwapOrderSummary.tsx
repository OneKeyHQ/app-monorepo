import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import { Badge, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  isSwapTwapCancelling,
  sanitizeSwapTwapLogoUri,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { SwapTxHistoryAvatar } from '../../components/SwapTxHistoryAvatar';
import {
  formatTwapAtomAmount,
  getTwapOrderStatusBadgeConfig,
  isTwapOrderAtomAmount,
} from '../utils/twapDisplayUtils';

function formatOrderAmount(atoms: string, decimals: number) {
  return isTwapOrderAtomAmount(atoms)
    ? formatTwapAtomAmount(atoms, decimals)
    : undefined;
}

function TwapOrderAmount({
  atoms,
  token,
  size,
  received = false,
}: {
  atoms: string;
  token: Pick<ISwapTwapLocalOrder['fromToken'], 'symbol' | 'decimals'>;
  size: '$bodySm' | '$bodyMd' | '$bodyMdMedium' | '$bodyLgMedium';
  received?: boolean;
}) {
  const amount = formatOrderAmount(atoms, token.decimals);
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
    <XStack maxWidth="100%" gap="$1" justifyContent="flex-end">
      <SizableText {...textProps} flexShrink={1}>
        {showSign ? `${sign}${amount}` : (amount ?? '–')}
      </SizableText>
      <SizableText
        {...textProps}
        flexShrink={0}
        maxWidth="$16"
        $gtMd={{ maxWidth: '$24' }}
      >
        {token.symbol}
      </SizableText>
    </XStack>
  );
}

function TwapOpenOrderAmounts({
  order,
  state,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
}) {
  const intl = useIntl();
  const { decimals, symbol } = order.fromToken;
  const sold = formatOrderAmount(state.executedSellAmount, decimals);
  const total = formatOrderAmount(state.totalSellAmount, decimals);
  const planned = `${total ?? '–'} ${symbol}`;
  const hasSold = sold !== undefined && sold !== '0';

  return (
    <YStack gap="$0.5" alignItems="flex-end" maxWidth="50%">
      {hasSold ? (
        <TwapOrderAmount
          atoms={state.executedBuyAmount}
          token={order.toToken}
          size="$bodyMdMedium"
          received
        />
      ) : null}
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        textAlign="right"
        numberOfLines={2}
      >
        {hasSold
          ? intl.formatMessage(
              { id: ETranslations.swap_twap_history_sold_none__desc },
              { sold, total: planned },
            )
          : intl.formatMessage(
              { id: ETranslations.swap_twap_planned_sell__desc },
              { amount: planned },
            )}
      </SizableText>
    </YStack>
  );
}

export function TwapOrderSummary({
  order,
  state,
  variant,
  skippedParts = 0,
  networkAction,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
  variant: 'open' | 'history' | 'detail';
  skippedParts?: number;
  networkAction?: ReactElement;
}) {
  const intl = useIntl();
  const isDetail = variant === 'detail';
  const titleSize = isDetail ? '$bodyLgMedium' : '$bodyMdMedium';
  const subtitleSize = isDetail ? '$bodyMd' : '$bodySm';
  const badgeConfig =
    variant === 'history' || (variant === 'open' && isSwapTwapCancelling(order))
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

  return (
    <XStack alignItems="center" gap={isDetail ? '$3' : '$1.5'}>
      <XStack
        alignItems="center"
        gap={isDetail ? '$8' : '$6'}
        $platform-web={{ gap: isDetail ? '$8' : '$7' }}
        flex={1}
        minWidth={0}
      >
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
        <YStack gap="$0.5" flex={1} minWidth={0}>
          <XStack alignItems="center" gap="$1">
            <XStack gap="$1" flexShrink={1} minWidth={0}>
              <SizableText size={titleSize} numberOfLines={1} flexShrink={1}>
                {order.fromToken.symbol}
              </SizableText>
              <SizableText size={titleSize}>→</SizableText>
              <SizableText size={titleSize} numberOfLines={1} flexShrink={1}>
                {order.toToken.symbol}
              </SizableText>
            </XStack>
            {statusBadge}
          </XStack>
          <XStack alignItems="center" gap="$1.5">
            <SizableText
              size={subtitleSize}
              color="$textSubdued"
              numberOfLines={1}
              flexShrink={1}
            >
              {skippedParts > 0
                ? `${networkName} · ${intl.formatMessage(
                    { id: ETranslations.swap_twap_skipped_count__desc },
                    { count: skippedParts },
                  )}`
                : networkName}
            </SizableText>
            {networkAction}
          </XStack>
        </YStack>
      </XStack>
      {variant === 'open' ? (
        <TwapOpenOrderAmounts order={order} state={state} />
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
