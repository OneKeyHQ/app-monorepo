import type { ComponentProps } from 'react';

import { Icon, SizableText, XStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  POINTER_ROW_BLEED_PROPS,
  PRESSABLE_SURFACE_PROPS,
} from './useInviteCardStyle';

type ITitleSize = '$bodyMd' | '$bodyLgMedium' | '$headingLg' | '$heading2xl';

// Line heights of the sizes above, to grow a single line to a 44pt target.
const LINE_HEIGHT: Record<ITitleSize, number> = {
  '$bodyMd': 20,
  '$bodyLgMedium': 24,
  '$headingLg': 24,
  '$heading2xl': 32,
};

const CHEVRON_SIZE: Record<ITitleSize, '$4' | '$5' | '$6'> = {
  '$bodyMd': '$4',
  '$bodyLgMedium': '$5',
  '$headingLg': '$5',
  '$heading2xl': '$6',
};

const TOUCH_TARGET = 44;
// Pointer layouts only need room for the hover surface around the text.
const POINTER_PAD = 4;

// Tamagui does not turn the React Native accessibility props into DOM ones,
// so each platform gets the ones it reads; the browser also gets the keyboard
// activation a <button> would have. Without a label, the name comes from the
// pressable's own text (a title with its amount, say).
export function getTitleLinkA11yProps({
  label,
  hint,
  onPress,
}: {
  label?: string;
  hint: string;
  onPress: () => void;
}) {
  if (platformEnv.isRuntimeBrowser) {
    return {
      role: 'button' as const,
      tabIndex: 0,
      'aria-label': label,
      onKeyDown: (event: { key: string; preventDefault: () => void }) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onPress();
        }
      },
    };
  }
  return {
    accessibilityRole: 'button' as const,
    accessibilityLabel: label,
    accessibilityHint: hint,
  };
}

// A label and the chevron that marks it as the way into its page. Kept apart
// from the press handling so a larger pressable block can show it too.
export function TitleWithChevron({
  label,
  size,
  color,
  textAlign,
}: {
  label: string;
  size: ITitleSize;
  color?: '$text' | '$textSubdued';
  textAlign?: 'center';
}) {
  const chevron = (
    <Icon
      name="ChevronRightSmallOutline"
      size={CHEVRON_SIZE[size]}
      color="$iconSubdued"
      flexShrink={0}
    />
  );
  if (textAlign === 'center') {
    // A centered headline may wrap; the chevron sits inside the text so it
    // follows the last word instead of hanging beside the block.
    return (
      <SizableText size={size} color={color} textAlign="center">
        {label}
        <Icon
          name="ChevronRightSmallOutline"
          size={CHEVRON_SIZE[size]}
          color="$iconSubdued"
          // The web Icon is a flex container; keep it inline with the text.
          display={platformEnv.isNative ? undefined : 'inline-flex'}
          // Native lays inline views on the line box; web on the baseline.
          transform={[{ translateY: platformEnv.isNative ? 0 : 4 }]}
        />
      </SizableText>
    );
  }
  return (
    <XStack ai="center" gap="$0.5" minWidth={0} flexShrink={1}>
      <SizableText size={size} color={color} numberOfLines={1} flexShrink={1}>
        {label}
      </SizableText>
      {chevron}
    </XStack>
  );
}

// A card title that opens the page behind it (payout history, referral list,
// invite codes). The hover and press surface bleeds past the text so the
// title stays aligned with the card. On touch the press area grows to 44pt
// with negative margins, so the layout keeps the text's own height; `touch`
// picks how much of the growth goes above the text when a neighbor below is
// close ('top': all of it, or a number of points).
export function CardTitleLink({
  label,
  hint,
  size,
  color,
  textAlign,
  touch = 'both',
  onPress,
  testID,
  ...stackProps
}: {
  label: string;
  // Names the destination for screen readers, since the title names the card.
  hint: string;
  size: ITitleSize;
  color?: '$text' | '$textSubdued';
  textAlign?: 'center';
  touch?: 'both' | 'top' | number;
  onPress: () => void;
  testID: string;
} & Omit<ComponentProps<typeof XStack>, 'children' | 'onPress'>) {
  const grow = platformEnv.isNative
    ? Math.max(0, TOUCH_TARGET - LINE_HEIGHT[size])
    : POINTER_PAD * 2;
  let top = grow / 2;
  if (platformEnv.isNative && touch !== 'both') {
    top = touch === 'top' ? grow : Math.min(grow, touch);
  }
  const bottom = grow - top;
  return (
    <XStack
      testID={testID}
      alignSelf={textAlign === 'center' ? 'center' : 'flex-start'}
      maxWidth="100%"
      ai="center"
      borderRadius="$2"
      {...PRESSABLE_SURFACE_PROPS}
      {...POINTER_ROW_BLEED_PROPS}
      pt={top}
      pb={bottom}
      mt={-top}
      mb={-bottom}
      {...getTitleLinkA11yProps({ label, hint, onPress })}
      onPress={onPress}
      {...stackProps}
    >
      <TitleWithChevron
        label={label}
        size={size}
        color={color}
        textAlign={textAlign}
      />
    </XStack>
  );
}
