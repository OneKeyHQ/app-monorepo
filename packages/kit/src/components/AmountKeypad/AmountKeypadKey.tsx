import { memo } from 'react';

import { Icon, SizableText, Stack } from '@onekeyhq/components';

import { AMOUNT_KEYPAD_KEY_HEIGHT } from './AmountKeypadKey.types';

import type { IAmountKeypadKeyProps } from './AmountKeypadKey.types';

// Web keeps the plain press: tamagui's web build fires onLongPress from the
// same click as onPress, so there's no long-press clear here.
export const AmountKeypadKey = memo(function AmountKeypadKey({
  value,
  label,
  separator,
  size,
  disabled,
  dimmed,
  onPress,
}: IAmountKeypadKeyProps) {
  return (
    <Stack
      testID={`amount-keypad-key-${value === '.' ? 'decimal' : value}`}
      flex={1}
      height={AMOUNT_KEYPAD_KEY_HEIGHT[size]}
      p="$1"
      borderRadius="$full"
      disabled={disabled}
      role="button"
      aria-label={label}
      aria-disabled={disabled}
      hoverStyle={disabled ? undefined : { bg: '$bgHover' }}
      pressStyle={disabled ? undefined : { bg: '$bgActive' }}
      onPress={() => onPress(value)}
    >
      <Stack flex={1} alignItems="center" justifyContent="center">
        <Stack opacity={dimmed ? 0.3 : 1} pointerEvents="none">
          {value === 'backspace' ? (
            <Icon name="ChevronLeftOutline" size="$6" color="$text" />
          ) : (
            <SizableText
              size={size === 'compact' ? '$headingXl' : '$heading2xl'}
              fontWeight="500"
            >
              {value === '.' ? separator : value}
            </SizableText>
          )}
        </Stack>
      </Stack>
    </Stack>
  );
});
