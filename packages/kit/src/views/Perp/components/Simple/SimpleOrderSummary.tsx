import { useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useVisibleImpression } from '@onekeyhq/kit/src/hooks/useVisibleImpression';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getHyperliquidTokenImageUris,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IHex } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { simplePrice } from '../../utils/simpleDisplay';

import { SimpleLeverageBadge } from './SimpleLeverageBadge';
import { NativeOrderVisibilityContext } from './SimpleOrderList';
import { simplePerpsCardStyle, simplePerpsDividerStyle } from './simpleStyles';
import { SimpleValue } from './SimpleValue';

import type { ISimpleOrderSummaryData } from '../../utils/simpleOrderSummary';
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native';

function VisibleOrderMarketLabel({
  address,
  coin,
  children,
  layout,
}: {
  address: IHex;
  coin: string;
  children: ReactNode;
  layout?: LayoutRectangle;
}) {
  const [seen] = useState(() => new Set<string>());
  const [visible, setVisible] = useState(false);
  const observe = useContext(NativeOrderVisibilityContext);
  useEffect(() => {
    if (observe && layout && !visible)
      return observe(layout, () => setVisible(true));
  }, [observe, layout, visible]);
  const ref = useVisibleImpression({
    impressionKey: visible || platformEnv.isNative ? undefined : coin,
    seen,
    onShown: () => setVisible(true),
  });
  const { result } = usePromiseResult(
    async () =>
      visible
        ? backgroundApiProxy.serviceHyperliquid.getOrderDisplayLeverage({
            user: address,
            coin,
          })
        : undefined,
    [address, coin, visible],
    { undefinedResultIfError: true },
  );
  useEffect(() => {
    if (!visible || typeof result === 'number') return;
    // Retry missing data only if the row is still visible in the next window.
    const timer = setTimeout(
      () => {
        seen.clear();
        setVisible(false);
      },
      timerUtils.getTimeDurationMs({ minute: 1 }),
    );
    return () => clearTimeout(timer);
  }, [result, seen, visible]);
  return (
    <XStack
      ref={ref}
      collapsable={false}
      gap="$1.5"
      alignItems="center"
      flex={1}
      minWidth={0}
    >
      {children}
      {typeof result === 'number' ? (
        <SimpleLeverageBadge leverage={result} />
      ) : null}
    </XStack>
  );
}

export function SimpleOrderSummary({
  coin,
  side,
  reduceOnly,
  orderType,
  size,
  price,
  onPress,
  details,
  actions,
  hideValue = false,
  leverage,
  accountAddress,
}: ISimpleOrderSummaryData & {
  onPress?: () => void;
  details?: { label: string; value: string }[];
  actions?: ReactNode;
  hideValue?: boolean;
  leverage?: number;
  accountAddress: IHex | null;
}) {
  const intl = useIntl();
  const priceDisplay = price ? simplePrice(price) : '--';
  const typeLabels: Record<string, ETranslations> = {
    Market: ETranslations.perp_position_market,
    Limit: ETranslations.perp_position_limit,
    'Stop Market': ETranslations.perp_order_stop_market,
    'Stop Limit': ETranslations.perp_order_stop_limit,
    'Take Profit Market': ETranslations.perp_order_tp_market,
    'Take Profit Limit': ETranslations.perp_order_tp_limit,
  };
  let sideLabel =
    side === 'B'
      ? ETranslations.perp_trade_long
      : ETranslations.perp_trade_short;
  if (reduceOnly) {
    sideLabel =
      side === 'B'
        ? ETranslations.perp_order_close_short
        : ETranslations.perp_order_close_long;
  }
  const typeLabel = typeLabels[orderType];
  const isFocused = useIsFocused();
  const [layout, setLayout] = useState<LayoutRectangle>();
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setLayout(event.nativeEvent.layout);
  }, []);
  const marketName = (
    <SizableText
      size={details ? '$bodyLgMedium' : '$bodyMdMedium'}
      numberOfLines={1}
      flexShrink={1}
    >
      {parseDexCoin(coin).displayName}
    </SizableText>
  );
  return (
    <YStack
      testID={`perps-simple-order-${coin}`}
      onLayout={
        platformEnv.isNative && leverage === undefined && accountAddress
          ? onLayout
          : undefined
      }
      minHeight={details ? undefined : 72}
      justifyContent={details ? undefined : 'center'}
      mx="$0"
      my="$0"
      p={details ? '$5' : '$4'}
      {...simplePerpsCardStyle}
      borderRadius="$6"
      gap={details ? '$4' : '$3'}
      onPress={onPress}
      hoverStyle={onPress ? { bg: '$bgHover' } : undefined}
      pressStyle={onPress ? { bg: '$bgActive' } : undefined}
      accessibilityRole={onPress ? 'button' : undefined}
      cursor={!platformEnv.isNativeAndroid && onPress ? 'pointer' : undefined}
    >
      <XStack width="100%" gap="$2.5" alignItems="center">
        <Token
          size="lg"
          borderRadius="$full"
          tokenImageUris={getHyperliquidTokenImageUris(coin)}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0} gap="$1">
          <XStack gap="$2" alignItems="baseline" justifyContent="space-between">
            {leverage === undefined && accountAddress && isFocused ? (
              <VisibleOrderMarketLabel
                key={`${accountAddress}:${coin}`}
                layout={layout}
                address={accountAddress}
                coin={coin}
              >
                {marketName}
              </VisibleOrderMarketLabel>
            ) : (
              <XStack gap="$1.5" alignItems="center" flex={1} minWidth={0}>
                {marketName}
                {leverage !== undefined ? (
                  <SimpleLeverageBadge leverage={leverage} />
                ) : null}
              </XStack>
            )}
            <SizableText
              size={details ? '$bodyLgMedium' : '$bodyMdMedium'}
              flexShrink={0}
            >
              {hideValue ? '****' : priceDisplay}
            </SizableText>
          </XStack>
          <XStack gap="$2" justifyContent="space-between" alignItems="baseline">
            <XStack
              gap="$1.5"
              flexWrap="wrap"
              alignItems="baseline"
              flex={1}
              minWidth={0}
            >
              <SizableText
                size="$bodySm"
                color={side === 'B' ? '$textSuccess' : '$textCritical'}
              >
                {intl.formatMessage({ id: sideLabel })}
              </SizableText>
              <SizableText size="$bodySm" color="$textDisabled">
                |
              </SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {typeLabel ? intl.formatMessage({ id: typeLabel }) : orderType}
              </SizableText>
            </XStack>
            <XStack gap="$1" alignItems="baseline" flexShrink={0}>
              {hideValue || size === '--' ? (
                <SizableText size="$bodySm" color="$textSubdued">
                  {hideValue ? '****' : '--'}
                </SizableText>
              ) : (
                <NumberSizeableText
                  size="$bodySm"
                  color="$textSubdued"
                  formatter="balance"
                >
                  {size}
                </NumberSizeableText>
              )}
              {size !== '--' ? (
                <SizableText size="$bodySm" color="$textSubdued">
                  {parseDexCoin(coin).displayName}
                </SizableText>
              ) : null}
            </XStack>
          </XStack>
        </YStack>
      </XStack>
      {details ? (
        <>
          <YStack height={1} {...simplePerpsDividerStyle} mx="$-5" />
          <YStack gap="$1">
            {details.map((detail) => (
              <SimpleValue
                key={detail.label}
                label={detail.label}
                value={hideValue ? '****' : detail.value}
                compact
              />
            ))}
          </YStack>
        </>
      ) : null}
      {actions}
    </YStack>
  );
}
