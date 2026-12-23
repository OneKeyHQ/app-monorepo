import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import { Badge, SizableText, XStack, YStack } from '@onekeyhq/components';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { sanitizeSwapTwapLogoUri } from '@onekeyhq/shared/src/utils/swapTwapUtils';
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
  const amount = isTwapOrderAtomAmount(atoms)
    ? formatTwapAtomAmount(atoms, token.decimals)
    : undefined;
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

export function TwapOrderSummary({
  order,
  state,
  variant,
  networkAction,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
  variant: 'open' | 'history' | 'detail';
  networkAction?: ReactElement;
}) {
  const intl = useIntl();
  const isDetail = variant === 'detail';
  const titleSize = isDetail ? '$bodyLgMedium' : '$bodyMdMedium';
  const subtitleSize = isDetail ? '$bodyMd' : '$bodySm';
  const badgeConfig = isDetail
    ? undefined
    : getTwapOrderStatusBadgeConfig(state.status, order);
  const networkName =
    networkUtils.getLocalNetworkInfo(order.networkId)?.name ?? order.networkId;
  const statusBadge = badgeConfig ? (
    <Badge
      badgeSize="sm"
      badgeType={badgeConfig.badgeType}
      px={variant === 'open' ? '$2' : '$1.5'}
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
            {variant === 'history' ? statusBadge : null}
          </XStack>
          <XStack alignItems="center" gap="$1.5">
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
        </YStack>
      </XStack>
      {variant === 'open' ? (
        statusBadge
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
