import { Skeleton, XStack, YStack } from '@onekeyhq/components';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';

import { useIsEarnWindowColumns } from '../../hooks/useEarnLayout';

import {
  EARN_COLUMN_OFFER_HEIGHT,
  EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH,
} from './earnRouterModalSize';

// Kept independent of the form modules so showing the fallback does not
// load the chunks it is waiting for.
export function EarnActionSkeleton() {
  return (
    <YStack
      testID="earn-loading-action"
      aria-hidden
      px="$5"
      pt="$5"
      pb="$3"
      flexShrink={0}
    >
      <Skeleton w="100%" h={50} radius="round" />
    </YStack>
  );
}

export function EarnAmountSkeleton() {
  return (
    <YStack h={112} bg="$bgSubdued" borderRadius="$3" px={14} pt={12}>
      <Skeleton w={56} h={16} />
      <XStack mt={16} ai="center" jc="space-between" gap="$2">
        <Skeleton w={96} h={28} />
        <Skeleton w={116} h={28} radius="round" />
      </XStack>
      <XStack mt={18} jc="space-between" gap="$2">
        <Skeleton w={44} h={12} />
        <Skeleton w={76} h={12} />
      </XStack>
    </YStack>
  );
}

export function EarnSummarySkeleton() {
  return (
    <YStack testID="earn-loading-summary" aria-hidden px="$3.5" gap="$2">
      <Skeleton w={133} h={16} />
      <Skeleton w={96} h={32} />
      <XStack mt="$2" jc="space-between">
        <Skeleton.BodyMd w={112} />
        <Skeleton.BodyMd w={64} />
      </XStack>
    </YStack>
  );
}

export function EarnPositionSkeleton() {
  return (
    <YStack
      testID="earn-loading-position"
      aria-hidden
      mt="$3"
      h={60}
      bg="$bgSubdued"
      borderRadius="$3"
      px="$3.5"
      gap="$2"
      jc="center"
    >
      <Skeleton w={60} h={12} />
      <Skeleton w={100} h={16} />
    </YStack>
  );
}

export function EarnWindowSkeleton() {
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.ManagePosition | EModalStakingRoutes.EarnLoanRouter
  >();
  const columns = useIsEarnWindowColumns();
  const loan = route.name === EModalStakingRoutes.EarnLoanRouter;
  if (!columns) return null;
  if (loan) {
    if (route.params && 'wide' in route.params && route.params.wide === false)
      return null;
  } else {
    const offers =
      route.params && 'earnOffers' in route.params
        ? route.params.earnOffers
        : undefined;
    if (!offers?.wide || offers.narrow) return null;
  }
  return <EarnWindowPlaceholder loan={loan} reservesHeader />;
}

// The lazy screen still has the navigator's shorter default header. Once
// mounted, the account check runs beneath the actual header.
export function EarnWindowPlaceholder({
  loan = false,
  reservesHeader = false,
}: {
  loan?: boolean;
  reservesHeader?: boolean;
}) {
  return (
    <XStack
      testID="earn-modal-pending"
      pt={reservesHeader ? '$3' : undefined}
      aria-hidden
      flex={1}
      minHeight={0}
      overflow="hidden"
    >
      <YStack flex={1} minWidth={0}>
        <YStack
          flex={1}
          minHeight={0}
          overflow="hidden"
          px="$5"
          pt="$2.5"
          gap="$4"
        >
          <EarnAmountSkeleton />
          {loan ? <EarnAmountSkeleton /> : null}
          <EarnSummarySkeleton />
        </YStack>
        <YStack px="$5">
          <EarnPositionSkeleton />
        </YStack>
        <EarnActionSkeleton />
      </YStack>
      <YStack
        w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
        pt="$2.5"
        pr="$5"
        gap="$1.5"
      >
        <EarnOfferCardsSkeleton />
      </YStack>
    </XStack>
  );
}

// The offers' column while they load
export function EarnOfferCardsSkeleton() {
  return (
    <YStack gap="$1.5">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <XStack
          key={index}
          testID={`earn-offer-loading-card-${index}`}
          aria-hidden
          h={EARN_COLUMN_OFFER_HEIGHT}
          w="100%"
          px="$4"
          gap="$3"
          ai="center"
          bg="$bgSubdued"
          borderRadius="$3"
        >
          <Skeleton w={36} h={36} borderRadius={10} />
          <YStack flex={1} gap="$2" minWidth={0}>
            <Skeleton w={120} maxWidth="100%" h={16} />
            <Skeleton w={160} maxWidth="100%" h={12} />
          </YStack>
          <YStack mr="$9" gap="$2" ai="flex-end" flexShrink={0}>
            <Skeleton w={64} h={16} />
            <Skeleton w={80} h={12} />
          </YStack>
        </XStack>
      ))}
    </YStack>
  );
}
