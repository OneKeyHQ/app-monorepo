import type { ReactNode } from 'react';

import {
  Page,
  ScrollView,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';

import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
} from '../../../Staking/components/EarnFormFooter';

import { EARN_OFFER_OPTION_HEIGHT } from './EarnOfferOptionCard';
import { EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH } from './earnRouterModalSize';

// The form's place and the offers' column, as they will land, filling the
// window's fixed size. Both start right under the header, the offers
// level with the amount box. Each column scrolls by itself: the offers
// move under the pointer while the form and its button, under it as on
// Swap, stay
export function EarnOffersBesideLayout({
  header,
  form,
  facts,
  column,
}: {
  header?: ReactNode;
  form: ReactNode;
  // The picked offer's facts sit at the bottom when the form fits.
  facts?: ReactNode;
  column: ReactNode;
}) {
  return (
    <YStack flex={1}>
      {header}
      <XStack flex={1} ai="stretch">
        <ScrollView
          flex={1}
          minWidth={0}
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <EarnFormActionPlacementContext.Provider
            value={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
          >
            {form}
          </EarnFormActionPlacementContext.Provider>
          {facts ? (
            <YStack mt="auto" flexShrink={0} px="$5" pb="$5">
              {facts}
            </YStack>
          ) : null}
        </ScrollView>
        <ScrollView
          testID="earn-offer-routes-column"
          w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
          flexGrow={0}
          flexShrink={0}
        >
          {/* The form's own top space (10 px under the header, D200), so
              the first offer meets the box */}
          <YStack pt="$2.5" pb="$5" pr="$5">
            {column}
          </YStack>
        </ScrollView>
      </XStack>
    </YStack>
  );
}

// The form beside the offers while they load, its button in the footer.
// Waiting on a choice instead (the offer asked for is gone), the button is
// the form's own, its words saying what it waits for, and a card's press
// brings the form in
export function EarnOfferFormSkeleton({
  confirmText,
}: {
  confirmText?: string;
} = {}) {
  return (
    // The form's own 10 px top, as the offers beside it take
    <YStack testID="earn-offer-loading-form" px="$5" pt="$2.5">
      {/* D207's frame, drawn to the amount box's own metrics: its 14 px
          inset and 12 px top, its lines 16 and 18 px apart */}
      <YStack aria-hidden>
        <YStack h={112} bg="$bgSubdued" borderRadius="$3" px={14} pt={12}>
          <Skeleton w={56} h={16} />
          <XStack mt={16} ai="center" jc="space-between" gap="$2">
            <Skeleton w={96} h={28} />
            <Skeleton w={116} h={28} borderRadius={14} />
          </XStack>
          <XStack mt={18} jc="space-between" gap="$2">
            <Skeleton w={44} h={12} />
            <Skeleton w={76} h={12} />
          </XStack>
        </YStack>
        <YStack mt={56} px={14}>
          <Skeleton w={133} h={16} />
          <Skeleton mt={8} w={96} h={32} />
        </YStack>
      </YStack>
      {confirmText ? (
        <EarnFormFooter
          isInModalContext
          confirmText={confirmText}
          confirmButtonProps={{
            disabled: true,
            testID: 'earn-offer-first-choice',
          }}
        />
      ) : (
        <Page.Footer>
          <XStack aria-hidden>
            {/* The form's button: 12 px over the window's edge (D207) */}
            <YStack flex={1} px="$5" pt="$3" pb="$3">
              <Skeleton w="100%" h={50} borderRadius={25} />
            </YStack>
            <YStack w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH} flexShrink={0} />
          </XStack>
        </Page.Footer>
      )}
    </YStack>
  );
}

// The offers' column while they load
export function EarnOfferCardsSkeleton() {
  return (
    <YStack gap="$2">
      {[0, 1, 2].map((index) => (
        <XStack
          key={index}
          testID={`earn-offer-loading-card-${index}`}
          aria-hidden
          h={EARN_OFFER_OPTION_HEIGHT}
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
