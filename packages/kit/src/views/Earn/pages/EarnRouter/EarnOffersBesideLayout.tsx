import { useContext, useRef, useState } from 'react';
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
import { EarnSheetPhoneLayout } from './phone/EarnSheetPhoneLayout';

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
        <YStack pt={top} pb={loan ? '$3' : undefined} pr="$5">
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
  beside = true,
  phone = false,
  top = '$2.5',
}: {
  header?: ReactNode;
  form: ReactNode;
  facts?: ReactNode;
  column: ReactNode;
  loan?: boolean;
  beside?: boolean;
  phone?: boolean;
  top?: '$2' | '$2.5';
}) {
  // Keep a single React parent chain as the window crosses breakpoints.
  const placement = useContext(EarnFormActionPlacementContext);
  const flex = beside ? 1 : undefined;
  return (
    <YStack
      testID={beside ? 'earn-window-columns' : undefined}
      flex={flex}
      minHeight={0}
    >
      {header}
      <XStack
        testID={loan ? 'earn-loan-router' : undefined}
        flex={flex}
        pb={beside && !loan ? '$3' : undefined}
        minHeight={0}
        ai="stretch"
      >
        <YStack
          w={beside ? undefined : '100%'}
          flex={flex}
          minWidth={0}
          minHeight={0}
          zIndex={1}
        >
          <EarnColumnActionHost>
            <ScrollView
              testID="earn-form-scroll"
              flex={flex}
              scrollEnabled={beside}
              minHeight={0}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <EarnFormActionPlacementContext.Provider
                value={
                  beside ? EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH : placement
                }
              >
                <EarnSheetPhoneLayout
                  active={phone}
                  form={form}
                  strip={phone ? facts : undefined}
                />
              </EarnFormActionPlacementContext.Provider>
            </ScrollView>
            {beside && facts ? (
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
        {beside ? (
          <RoutesColumn loan={loan} top={top}>
            {column}
          </RoutesColumn>
        ) : null}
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
