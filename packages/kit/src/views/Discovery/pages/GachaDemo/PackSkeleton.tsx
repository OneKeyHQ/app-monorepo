import { useReducedMotion } from 'react-native-reanimated';

import { Skeleton, Stack } from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';

export function PackSkeleton({
  borderRadius = '$2',
  ...size
}: Pick<IStackProps, 'width' | 'height' | 'borderRadius'>) {
  const reducedMotion = useReducedMotion();
  return (
    <Stack {...size} borderRadius={borderRadius} overflow="hidden" bg="$gray5">
      {reducedMotion ? null : (
        <Skeleton width="100%" height="100%" radius="square" opacity={0.2} />
      )}
    </Stack>
  );
}
