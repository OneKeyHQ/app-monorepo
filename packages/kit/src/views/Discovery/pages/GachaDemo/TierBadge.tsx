import { memo } from 'react';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import type { IColorTokens } from '@onekeyhq/components';

const tierColors: Partial<
  Record<string, { icon: IColorTokens; bg: IColorTokens }>
> = {
  TOP: { icon: '$iconCaution', bg: '$bgCaution' },
  S: { icon: '$iconSuccess', bg: '$bgSuccess' },
  A: { icon: '$purple10', bg: '$purple3' },
  B: { icon: '$iconInfo', bg: '$bgInfo' },
  C: { icon: '$iconSubdued', bg: '$bgStrong' },
};

export const TierBadge = memo(function TierBadge({
  tier,
  inline = false,
}: {
  tier: string;
  inline?: boolean;
}) {
  const colors = tierColors[tier.toUpperCase()];
  return (
    <XStack
      ai="center"
      alignSelf={inline ? 'flex-start' : undefined}
      gap="$1"
      bg={inline ? undefined : (colors?.bg ?? '$bgSubdued')}
      px={inline ? undefined : '$1.5'}
      py={inline ? undefined : '$0.5'}
      borderRadius="$1"
    >
      <Icon
        name="DiamondSolid"
        size="$3.5"
        color={colors?.icon ?? '$iconSubdued'}
      />
      <SizableText size={inline ? '$headingSm' : '$bodySmMedium'} color="$text">
        等级 {tier.toLowerCase() === 'legendary' ? '传说' : tier}
      </SizableText>
    </XStack>
  );
});
