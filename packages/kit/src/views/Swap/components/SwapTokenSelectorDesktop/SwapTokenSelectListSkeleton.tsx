import { Skeleton, YStack } from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';

const TOKEN_SELECTOR_LOADING_ROW_COUNT = 5;

function SwapTokenSelectListSkeletonItem() {
  return (
    <ListItem>
      <Skeleton w="$10" h="$10" radius="round" />
      <YStack>
        <YStack py="$1">
          <Skeleton h="$4" w="$32" />
        </YStack>
        <YStack py="$1">
          <Skeleton h="$3" w="$24" />
        </YStack>
      </YStack>
    </ListItem>
  );
}

export function SwapTokenSelectListSkeleton() {
  return (
    <>
      {Array.from({ length: TOKEN_SELECTOR_LOADING_ROW_COUNT }).map(
        (_, index) => (
          <SwapTokenSelectListSkeletonItem
            key={`swap-token-select-skeleton-${index}`}
          />
        ),
      )}
    </>
  );
}
