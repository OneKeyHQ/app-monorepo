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
import {
  TOKEN_SELECTOR_COLUMN_PADDING,
  TOKEN_SELECTOR_TABLE_PADDING,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/constants';
import { SelectorAmountCell } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/selectorTable';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  formatTokenSymbolForDisplay,
  getTokenPriceChangeStyle,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IUniversalSearchV2MarketToken } from '@onekeyhq/shared/types/search';

import { UniversalSearchTestIDs } from '../testIDs';

import { formatContractAddress } from './SearchResultItems/utils/contractAddress';

// Long labels give way to the token's name, as in the table below the card.
const FIGURE_LABEL_MAX_WIDTH = 96;

// The symbol's line height. Figures are centred in it, whatever their own (a
// price with a subscript is shorter), so the second lines align.
const TITLE_LINE_HEIGHT = 24;

// The feed sends '-', an empty string or nothing where it has no figure.
function parseFigure(value?: string) {
  const figure = value ? Number(value) : NaN;
  return Number.isFinite(figure) ? figure : undefined;
}

/**
 * The token a searched contract address belongs to, with its key figures and
 * a button into its Market detail page, where it is traded.
 * Mobile only: the desktop table lists it as a row with a trade button.
 */
export function UniversalSearchTokenCard({
  item,
  onPress,
  tableLayout,
}: {
  item: IUniversalSearchV2MarketToken;
  onPress: (item: IUniversalSearchV2MarketToken) => void;
  // One line, on a tablet wide enough for the table columns.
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
      // Lands the content on the page gutter, with the logo and the text on
      // the same lines as the wallet and dApp rows below.
      mx={TOKEN_SELECTOR_TABLE_PADDING}
      mb={tableLayout ? '$2' : undefined}
      px={TOKEN_SELECTOR_COLUMN_PADDING}
      py="$2"
      gap="$4"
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
            <SizableText size="$bodySm" color="$textSubdued" flexShrink={0}>
              {formatContractAddress(payload.address)}
            </SizableText>
          </XStack>
        </YStack>
        {tableLayout ? (
          <XStack gap="$6" mr="$3">
            {figures.map(({ key, label, value }) => (
              <YStack key={key} alignItems="flex-end">
                <Stack height={TITLE_LINE_HEIGHT} justifyContent="center">
                  <SelectorAmountCell value={value} />
                </Stack>
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                  maxWidth={FIGURE_LABEL_MAX_WIDTH}
                >
                  {label}
                </SizableText>
              </YStack>
            ))}
          </XStack>
        ) : null}
        <YStack alignItems="flex-end" flexShrink={0}>
          <Stack height={TITLE_LINE_HEIGHT} justifyContent="center">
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
          </Stack>
          {priceChange === undefined ? (
            <SizableText size="$bodySm" color="$textSubdued">
              --
            </SizableText>
          ) : (
            <NumberSizeableText
              size="$bodySm"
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
      {tableLayout ? null : (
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
