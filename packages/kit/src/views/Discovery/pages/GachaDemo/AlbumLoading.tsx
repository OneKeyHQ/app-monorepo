import { XStack, YStack } from '@onekeyhq/components';

import { PackSkeleton } from './PackSkeleton';

export function AlbumLoading({ activities = false }: { activities?: boolean }) {
  return (
    <YStack
      flex={1}
      overflow="hidden"
      p="$5"
      accessibilityState={{ busy: true }}
      accessibilityLabel={activities ? '正在加载活动记录' : '正在加载收藏卡片'}
    >
      {activities ? (
        <XStack ai="center" gap="$3">
          <YStack flex={1} gap="$3">
            <PackSkeleton width="$14" height="$4" />
            <PackSkeleton width="85%" height="$4" />
          </YStack>
          <PackSkeleton width={64} height={88} borderRadius="$2" />
        </XStack>
      ) : (
        <XStack jc="space-between">
          {[0, 1].map((column) => (
            <YStack key={column} width="48%" gap="$3">
              <YStack width="100%" aspectRatio={1}>
                <PackSkeleton width="100%" height="100%" borderRadius="$5" />
              </YStack>
              <PackSkeleton width="85%" height="$4" />
            </YStack>
          ))}
        </XStack>
      )}
    </YStack>
  );
}
