import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  NumberSizeableText,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { TokenTagsPopover } from '@onekeyhq/kit/src/views/Market/components/TokenTagsPopover';
import { SelectorAmountCell } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/selectorTable';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  formatTokenSymbolForDisplay,
  getTokenPriceChangeStyle,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IUniversalSearchV2MarketToken } from '@onekeyhq/shared/types/search';

import { UniversalSearchTestIDs } from '../testIDs';

import { formatContractAddress } from './SearchResultItems/utils/contractAddress';

// The feed sends '-', an empty string or nothing where it has no figure.
function parseFigure(value?: string) {
  const figure = value ? Number(value) : NaN;
  return Number.isFinite(figure) ? figure : undefined;
}

/**
 * The token a searched contract address belongs to, with its key figures and
 * a button into its Market detail page, where it is traded.
 */
export function UniversalSearchTokenCard({
  item,
  onPress,
  tableLayout,
}: {
  item: IUniversalSearchV2MarketToken;
  onPress: (item: IUniversalSearchV2MarketToken) => void;
  tableLayout?: boolean;
}) {
  const intl = useIntl();
  const { payload } = item;
  const symbol = formatTokenSymbolForDisplay(payload.symbol);
  const name = payload.name?.trim();
  const price = parseFigure(payload.price);
  const priceChange = parseFigure(payload.priceChange24hPercent);
  const liquidity = parseFigure(payload.liquidity);
  const { changeColor, showPlusMinusSigns } = getTokenPriceChangeStyle({
    priceChange: priceChange ?? 0,
  });
  const handlePress = useCallback(() => onPress(item), [item, onPress]);

  const figures = [
    {
      key: 'marketCap',
      label: intl.formatMessage({ id: ETranslations.global_market_cap }),
      value: parseFigure(payload.marketCap),
    },
    {
      key: 'liquidity',
      label: intl.formatMessage({ id: ETranslations.global_liquidity }),
      value: liquidity,
    },
    {
      key: 'volume',
      label: intl.formatMessage(
        { id: ETranslations.market_volume_in_range },
        { range: '24h' },
      ),
      value: parseFigure(payload.volume24h) ?? parseFigure(payload.volume_24h),
    },
  ];

  // Nothing can be traded without liquidity, so the button only offers a look.
  const button = (
    <Button
      testID={UniversalSearchTestIDs.tokenCardBtn}
      variant={liquidity ? 'primary' : 'secondary'}
      size={tableLayout ? 'small' : 'medium'}
      onPress={handlePress}
    >
      {intl.formatMessage({
        id: liquidity ? ETranslations.global_trade : ETranslations.global_view,
      })}
    </Button>
  );

  return (
    <YStack
      testID={UniversalSearchTestIDs.tokenCard}
      mx="$5"
      mt="$1"
      mb="$2"
      p="$4"
      gap="$4"
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      cursor="default"
      hoverStyle={{ bg: '$bgHover' }}
      pressStyle={{ bg: '$bgActive' }}
      onPress={handlePress}
    >
      <XStack alignItems="center" gap="$3">
        <Token
          size="lg"
          tokenImageUri={payload.logoUrl}
          tokenImageUris={payload.logoUrls}
          symbol={symbol}
          networkId={payload.network}
          showNetworkIcon
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0}>
          <XStack alignItems="center" gap="$1" minWidth={0}>
            <SizableText size="$headingMd" numberOfLines={1} flexShrink={1}>
              {symbol}
            </SizableText>
            <TokenTagsPopover
              communityRecognized={payload.communityRecognized}
              stock={payload.stock}
            />
          </XStack>
          <XStack alignItems="center" gap="$1.5" minWidth={0}>
            {name ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {name}
              </SizableText>
            ) : null}
            <SizableText size="$bodySm" color="$textDisabled" flexShrink={0}>
              {formatContractAddress(payload.address)}
            </SizableText>
          </XStack>
        </YStack>
        <YStack alignItems="flex-end" flexShrink={0}>
          {price === undefined ? (
            <SizableText size="$bodyLgMedium" color="$textSubdued">
              --
            </SizableText>
          ) : (
            <NumberSizeableText
              size="$bodyLgMedium"
              formatter="price"
              formatterOptions={{ currency: '$' }}
            >
              {payload.price}
            </NumberSizeableText>
          )}
          {priceChange === undefined ? (
            <SizableText size="$bodySmMedium" color="$textSubdued">
              --
            </SizableText>
          ) : (
            <NumberSizeableText
              size="$bodySmMedium"
              color={changeColor}
              formatter="priceChangeCapped"
              formatterOptions={{ showPlusMinusSigns }}
            >
              {payload.priceChange24hPercent}
            </NumberSizeableText>
          )}
        </YStack>
        {tableLayout ? <Stack ml="$3">{button}</Stack> : null}
      </XStack>
      {tableLayout ? (
        <XStack gap="$4">
          {figures.map(({ key, label, value }) => (
            <YStack key={key} flex={1} flexBasis={0} minWidth={0}>
              <SizableText size="$bodySm" color="$textSubdued">
                {label}
              </SizableText>
              <SelectorAmountCell value={value} />
            </YStack>
          ))}
        </XStack>
      ) : (
        <>
          <YStack gap="$2">
            {figures.map(({ key, label, value }) => (
              <XStack key={key} justifyContent="space-between" gap="$4">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {label}
                </SizableText>
                <SelectorAmountCell value={value} />
              </XStack>
            ))}
          </YStack>
          {button}
        </>
      )}
    </YStack>
  );
}
