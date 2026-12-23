import { NumberSizeableText, SizableText, XStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';

import { PriceChangePercentage } from '../../../components/PriceChangePercentage';
import { formatPriceChangeDisplay } from '../../utils/statValue';
import { resolveDisplayedPriceChange } from '../InformationPanel/stockMobilePriceChange';

/** "+$0.22 (+0.16%)", or nothing when the move is unknown. */
export function StockPriceChangeFigures({
  size,
  price,
  priceChangeValue,
  priceChangePercent,
  testID,
}: {
  size: ISizableTextProps['size'];
  /** Works out the amount when only the percentage is reported. */
  price?: string;
  priceChangeValue?: string;
  priceChangePercent?: string;
  testID?: string;
}) {
  if (priceChangePercent === undefined) {
    return null;
  }
  const { color } = formatPriceChangeDisplay(priceChangePercent);
  const value = resolveDisplayedPriceChange({
    price,
    priceChangePercent,
    reportedPriceChangeValue: priceChangeValue,
  })?.toFixed();
  return (
    <XStack testID={testID} alignItems="baseline" gap="$1" flexShrink={0}>
      {value ? (
        <NumberSizeableText
          size={size}
          color={color}
          formatter="price"
          formatterOptions={{ currency: '$', showPlusMinusSigns: true }}
        >
          {value}
        </NumberSizeableText>
      ) : null}
      <XStack alignItems="baseline">
        {value ? (
          <SizableText size={size} color={color}>
            (
          </SizableText>
        ) : null}
        <PriceChangePercentage size={size}>
          {priceChangePercent}
        </PriceChangePercentage>
        {value ? (
          <SizableText size={size} color={color}>
            )
          </SizableText>
        ) : null}
      </XStack>
    </XStack>
  );
}
