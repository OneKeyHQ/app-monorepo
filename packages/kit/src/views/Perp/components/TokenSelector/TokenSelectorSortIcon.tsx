import { Icon, YStack } from '@onekeyhq/components';
import type { IPerpTokenSortDirection } from '@onekeyhq/shared/types/hyperliquid';

export function TokenSelectorSortIcon({
  direction,
  alignEnd,
}: {
  direction?: IPerpTokenSortDirection;
  alignEnd?: boolean;
}) {
  return (
    <YStack
      width="$3.5"
      height="$3.5"
      flexShrink={0}
      // The 14px triangle icon has 4px of whitespace on either side.
      mr={alignEnd ? -4 : undefined}
    >
      <Icon
        position="absolute"
        top={-2}
        name="ChevronTriangleUpSmallSolid"
        size="$3.5"
        color={direction === 'asc' ? '$icon' : '$iconSubdued'}
      />
      <Icon
        position="absolute"
        bottom={-2}
        name="ChevronTriangleDownSmallSolid"
        size="$3.5"
        color={direction === 'desc' ? '$icon' : '$iconSubdued'}
      />
    </YStack>
  );
}
