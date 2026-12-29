// A card cell's amounts: each amount, and under it what it is worth, so what a
// value adds up can be read off its row. Most valuable first; amounts wrap
// rather than being cut off, which would read as another number. Web only.
import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack } from '@onekeyhq/components';
import { ProtocolValueCell } from '@onekeyhq/kit/src/components/DeFi/ProtocolValueCell';
import { isProtocolAssetValueUnavailable } from '@onekeyhq/kit/src/components/DeFi/protocolValueUtils';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IDeFiAsset } from '@onekeyhq/shared/types/defi';

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];
// Beyond three, the rest open on demand.
const MAX_LINES = 3;

export function ProtocolCardAmounts({
  assets,
  withSymbol,
  withValue,
  currencySymbol,
  priceUnavailableLabel,
}: {
  assets: IDeFiAsset[];
  withSymbol: boolean;
  withValue: boolean;
  currencySymbol: string;
  priceUnavailableLabel: string;
}) {
  const intl = useIntl();
  const [isExpanded, setIsExpanded] = useState(false);
  const sorted = useMemo(
    () => assets.toSorted((a, b) => b.value - a.value),
    [assets],
  );
  const hiddenCount = assets.length - MAX_LINES;
  const visible =
    hiddenCount > 0 && !isExpanded ? sorted.slice(0, MAX_LINES) : sorted;
  return (
    <YStack alignItems="flex-start" flexShrink={1} minWidth={0} gap="$2">
      {visible.map((asset, index) => (
        <YStack
          key={`${asset.address}-${String(index)}`}
          alignItems="flex-start"
          minWidth={0}
        >
          <NumberSizeableTextWrapper
            hideValue
            size="$bodyMd"
            formatter="balance"
            formatterOptions={
              withSymbol ? { tokenSymbol: asset.symbol } : undefined
            }
            fontVariant={TABULAR_NUMS}
          >
            {asset.amount}
          </NumberSizeableTextWrapper>
          {withValue ? (
            <ProtocolValueCell
              value={asset.value}
              currencySymbol={currencySymbol}
              priceUnavailableLabel={priceUnavailableLabel}
              isUnavailable={isProtocolAssetValueUnavailable(asset)}
              size="$bodySm"
              color="$textSubdued"
              numberOfLines={1}
              fontVariant={TABULAR_NUMS}
            />
          ) : null}
        </YStack>
      ))}
      {hiddenCount > 0 ? (
        <button
          type="button"
          data-defi-card-more-assets=""
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          <SizableText size="$bodySm" color="$textSubdued">
            {isExpanded
              ? intl.formatMessage({ id: ETranslations.global_show_less })
              : `+${hiddenCount}`}
          </SizableText>
        </button>
      ) : null}
    </YStack>
  );
}
