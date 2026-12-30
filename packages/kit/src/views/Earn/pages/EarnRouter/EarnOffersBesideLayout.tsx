import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ScrollView, Skeleton, XStack, YStack } from '@onekeyhq/components';

import {
  EarnColumnActionHost,
  EarnColumnActions,
} from '../../../Staking/components/EarnColumnActions';
import {
  EarnFormActionPlacementContext,
  EarnFormFooter,
} from '../../../Staking/components/EarnFormFooter';

import { EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH } from './earnRouterModalSize';
import {
  EarnActionSkeleton,
  EarnAmountSkeleton,
  EarnSummarySkeleton,
} from './EarnWindowSkeleton';

export const EARN_COLUMN_FADE = 24;
const bottomMask = `linear-gradient(to bottom, #000 calc(100% - ${EARN_COLUMN_FADE}px), transparent)`;

function RoutesColumn({
  children,
  loan,
  top,
}: {
  children: ReactNode;
  loan: boolean;
  top: '$2' | '$2.5';
}) {
  const metrics = useRef({ height: 0, content: 0, offset: 0 });
  const [fade, setFade] = useState(false);
  const update = () => {
    const { height, content, offset } = metrics.current;
    setFade(height > 0 && offset + height < content - 1);
  };
  return (
    <YStack
      w={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
      flexShrink={0}
      mb="$3"
      minHeight={0}
      style={
        fade
          ? { WebkitMaskImage: bottomMask, maskImage: bottomMask }
          : undefined
      }
    >
      <ScrollView
        testID={loan ? 'earn-loan-routes-column' : 'earn-offer-routes-column'}
        flex={1}
        scrollEventThrottle={16}
        onLayout={(event) => {
          metrics.current.height = event.nativeEvent.layout.height;
          update();
        }}
        onContentSizeChange={(_, height) => {
          metrics.current.content = height;
          update();
        }}
        onScroll={(event) => {
          metrics.current.offset = event.nativeEvent.contentOffset.y;
          update();
        }}
      >
        <YStack pt={top} pb="$3" pr="$5">
          {children}
        </YStack>
      </ScrollView>
    </YStack>
  );
}

// The form and routes scroll independently. Only the left column reserves
// space for the position and actions, including when the form is loading.
export function EarnOffersBesideLayout({
  header,
  form,
  facts,
  column,
  loan = false,
  top = '$2.5',
}: {
  header?: ReactNode;
  form: ReactNode;
  facts?: ReactNode;
  column: ReactNode;
  loan?: boolean;
  top?: '$2' | '$2.5';
}) {
  return (
    <YStack testID="earn-window-columns" flex={1} minHeight={0}>
      {header}
      <XStack
        testID={loan ? 'earn-loan-router' : undefined}
        flex={1}
        minHeight={0}
        ai="stretch"
      >
        <YStack flex={1} minWidth={0} minHeight={0} zIndex={1}>
          <EarnColumnActionHost>
            <ScrollView
              testID="earn-form-scroll"
              flex={1}
              minHeight={0}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <EarnFormActionPlacementContext.Provider
                value={EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH}
              >
                {form}
              </EarnFormActionPlacementContext.Provider>
            </ScrollView>
            {facts ? (
              <YStack
                testID="earn-column-position"
                px="$5"
                pt="$3"
                flexShrink={0}
              >
                {facts}
              </YStack>
            ) : null}
          </EarnColumnActionHost>
        </YStack>
        <RoutesColumn loan={loan} top={top}>
          {column}
        </RoutesColumn>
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
    <YStack
      testID={
        confirmText ? 'earn-offer-waiting-choice' : 'earn-offer-loading-form'
      }
      px="$5"
      pt="$2.5"
    >
      <YStack aria-hidden>
        <EarnAmountSkeleton />
        <YStack mt={56}>
          {confirmText ? (
            <YStack px={14}>
              <Skeleton w={133} h={16} />
              <Skeleton mt={8} w={96} h={32} />
            </YStack>
          ) : (
            <EarnSummarySkeleton />
          )}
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
        <EarnColumnActions>
          <EarnActionSkeleton />
        </EarnColumnActions>
      )}
    </YStack>
  );
}
