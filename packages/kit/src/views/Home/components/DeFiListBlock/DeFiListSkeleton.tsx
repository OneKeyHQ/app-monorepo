import { memo } from 'react';

import { Skeleton, XStack, YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ProtocolCardListSkeleton } from './ProtocolCard/ProtocolCardListSkeleton';

// Skeleton shapes are tuned to ProtocolCard (the tableLayout branch in
// `Protocol.tsx`) and ProtocolRow (the mobile branch). When real data lands
// the cards/rows already sit in the same boxes, so the cross-fade stays in
// place instead of reflowing the page.
const MOBILE_ROW_COUNT = 4;

// Mirrors ProtocolRow: ListItem at minHeight 60, $5 horizontal / $2
// vertical padding, lg token (~40 px), $bodyLgMedium name with $bodySm
// sub-label, and a right-aligned $bodyLgMedium net worth.
function MobileProtocolSkeleton() {
  return (
    <XStack minHeight={60} px="$5" py="$2" gap="$3" alignItems="center">
      <Skeleton width={40} height={40} radius="round" />
      <YStack flex={1} gap="$1" minWidth={0}>
        <Skeleton height={16} width="48%" radius={4} />
        <Skeleton height={12} width="28%" radius={4} />
      </YStack>
      <Skeleton height={16} width={88} radius={4} />
    </XStack>
  );
}

export type IDeFiListSkeletonProps = {
  tableLayout?: boolean;
};

function DeFiListSkeletonBase({ tableLayout }: IDeFiListSkeletonProps) {
  if (tableLayout) {
    // Outer padding is supplied by the parent RichBlock, the same wrapper the
    // loaded cards sit in, so loading and loaded branches share one inset.
    return <ProtocolCardListSkeleton />;
  }
  return (
    <YStack minHeight={platformEnv.isNativeAndroid ? 300 : undefined}>
      {Array.from({ length: MOBILE_ROW_COUNT }).map((_, i) => (
        <MobileProtocolSkeleton
          // eslint-disable-next-line react/no-array-index-key
          key={`row-${i}`}
        />
      ))}
    </YStack>
  );
}

const DeFiListSkeleton = memo(DeFiListSkeletonBase);
DeFiListSkeleton.displayName = 'DeFiListSkeleton';

export { DeFiListSkeleton };
