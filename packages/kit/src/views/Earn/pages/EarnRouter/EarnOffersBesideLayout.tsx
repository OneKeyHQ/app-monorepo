import type { ReactNode } from 'react';

import { Page, Skeleton, XStack, YStack } from '@onekeyhq/components';

import { EarnFormFooter } from '../../../Staking/components/EarnFormFooter';
import {
  EARN_PICK_ROW_GAP,
  EarnPickCheck,
} from '../../components/desktopHome/EarnDesktopPickRow';
import {
  EarnWindowFormColumn,
  EarnWindowListColumn,
} from '../../components/desktopHome/EarnWindowColumns';

import { EARN_OFFER_ROW_HEIGHT } from './EarnOfferPickRow';

// The form's place and the offers' column, as they will land, filling the
// window's fixed size. Both start right under the header, the offers level
// with the amount box, and end at the button's bottom edge. Each column
// scrolls by itself: the offers move under the pointer while the form and its
// button stay
export function EarnOffersBesideLayout({
  header,
  form,
  facts,
  column,
}: {
  header?: ReactNode;
  form: ReactNode;
  // The picked offer's facts, over the form's button
  facts?: ReactNode;
  column: ReactNode;
}) {
  return (
    <YStack flex={1}>
      {header}
      <XStack flex={1} ai="stretch">
        <EarnWindowFormColumn strip={facts}>{form}</EarnWindowFormColumn>
        <EarnWindowListColumn testID="earn-offer-routes-column">
          {column}
        </EarnWindowListColumn>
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
          {/* The offer's strip and the button under it, 12 px over the
              window's edge, as the form's own foot has them (D207) */}
          <YStack aria-hidden px="$5" pt="$3" pb="$3" gap="$5">
            <Skeleton w="100%" h={60} borderRadius={12} />
            <Skeleton w="100%" h={50} borderRadius={25} />
          </YStack>
        </Page.Footer>
      )}
    </YStack>
  );
}

// The offers' column while they load: rows where the offers' own will be
export function EarnOfferRowsSkeleton() {
  return (
    <YStack gap={EARN_PICK_ROW_GAP}>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <XStack
          key={index}
          testID={`earn-offer-loading-card-${index}`}
          aria-hidden
          h={EARN_OFFER_ROW_HEIGHT}
          px="$3"
          gap="$3"
          ai="center"
        >
          <Skeleton w={32} h={32} borderRadius={8} />
          <YStack flex={1} gap="$2" minWidth={0}>
            <Skeleton w={96} maxWidth="100%" h={16} />
            <Skeleton w={128} maxWidth="100%" h={12} />
          </YStack>
          <YStack gap="$2" ai="flex-end" flexShrink={0}>
            <Skeleton w={72} h={16} />
            <Skeleton w={88} h={12} />
          </YStack>
          <EarnPickCheck isPicked={false} />
        </XStack>
      ))}
    </YStack>
  );
}
