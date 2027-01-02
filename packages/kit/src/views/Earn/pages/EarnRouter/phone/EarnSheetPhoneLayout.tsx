import type { ReactNode } from 'react';

import { YStack } from '@onekeyhq/components';
import { useIsKeyboardOrKeypadShown } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';

import { EarnPhoneContentWidthContext } from './earnSheetPageContext';

// Wide native screens (tablets, unfolded phones, a phone on its side) keep
// the phone design at this width, centered (12-06 Q6); a phone upright is
// narrower and fills the screen
export const EARN_PHONE_MAX_CONTENT_WIDTH = 640;

export function EarnPhoneContent({
  children,
  active = true,
}: {
  children: ReactNode;
  active?: boolean;
}) {
  const width = active ? EARN_PHONE_MAX_CONTENT_WIDTH : undefined;
  return (
    <EarnPhoneContentWidthContext.Provider value={width}>
      <YStack w="100%" maxWidth={width} alignSelf="center">
        {children}
      </YStack>
    </EarnPhoneContentWidthContext.Provider>
  );
}

function EarnPhoneStrip({ children }: { children: ReactNode }) {
  const isKeyboardShown = useIsKeyboardOrKeypadShown();
  return isKeyboardShown ? null : (
    <YStack testID="earn-phone-strip" px="$5" pb="$5">
      {children}
    </YStack>
  );
}

/**
 * The Earn panel in the phone design (P410): the form (Pay with, the offer's
 * card under the amount, the result and its Details), then the offer's
 * strip, which gives way to the keyboard (P491). The fee row, the ways and
 * the button stay in the page's footer, pinned to the bottom, where the
 * keyboard covers them
 */
export function EarnSheetPhoneLayout({
  form,
  strip,
  active = true,
}: {
  active?: boolean;
  form: ReactNode;
  strip?: ReactNode;
}) {
  return (
    <EarnPhoneContent active={active}>
      {form}
      {strip ? <EarnPhoneStrip>{strip}</EarnPhoneStrip> : null}
    </EarnPhoneContent>
  );
}
