import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import {
  ESwitchSize,
  SizableText,
  Stack,
  Switch,
  XStack,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';

import type { IPrivateSendSwitchProps } from './PrivateSendSwitch.types';

// Turning private send on or off moves the switch into the other mode's
// card, which mounts a new one: a keyboard toggle hands its focus over.
let refocusAfterKeyboardToggle = false;

// The private send switch on the amount card (web and desktop). The whole
// row toggles it, and the switch only mirrors the mode, so a click on the
// switch itself doesn't count twice. The switch keeps keyboard focus; the
// shared Switch ignores Space and Enter on web, so the row takes them.
// Hovering the row darkens its label: the label is part of the control.
export function PrivateSendSwitch({
  checked,
  label,
  onChange,
}: IPrivateSendSwitchProps) {
  const rowRef = useRef<IElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  useEffect(() => {
    if (!refocusAfterKeyboardToggle) return;
    refocusAfterKeyboardToggle = false;
    const row = rowRef.current;
    if (typeof HTMLElement === 'undefined' || !(row instanceof HTMLElement)) {
      return;
    }
    row
      .querySelector<HTMLElement>('[role="switch"]')
      ?.focus({ preventScroll: true });
  }, []);

  return (
    <XStack
      ref={rowRef}
      alignItems="center"
      gap="$2"
      flexShrink={0}
      userSelect="none"
      // 8px of room before the label, and 8px more hit area on the other
      // sides (40px tall) without moving the row: at the card's end it
      // reaches into the card's padding
      pl="$2"
      pr="$2"
      mr="$-2"
      py="$2"
      my="$-2"
      onPress={() => onChange(!checked)}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      {...{
        onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          refocusAfterKeyboardToggle = true;
          onChange(!checked);
        },
      }}
    >
      <SizableText
        size="$bodyMd"
        color={isHovered ? '$text' : '$textSubdued'}
        numberOfLines={1}
        style={{ transition: 'color 150ms ease-out' }}
      >
        {label}
      </SizableText>
      <Stack pointerEvents="none">
        <Switch
          testID="send-private-mode-switch"
          size={ESwitchSize.small}
          value={checked}
          aria-label={label}
        />
      </Stack>
    </XStack>
  );
}
