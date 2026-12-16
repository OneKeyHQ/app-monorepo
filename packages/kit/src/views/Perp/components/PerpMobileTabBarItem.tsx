import { memo } from 'react';

import { SizableText, XStack } from '@onekeyhq/components';

import type { LayoutChangeEvent } from 'react-native';

export const PERP_MOBILE_TAB_INDICATOR_HEIGHT = 1.5;

export const PerpMobileTabBarItem = memo(
  ({
    label,
    isFocused,
    onPress,
    testID,
    hidesIndicator,
    onLayout,
  }: {
    label: string;
    isFocused: boolean;
    onPress: () => void;
    testID?: string;
    // The pager draws one sliding underline for the whole row instead.
    hidesIndicator?: boolean;
    onLayout?: (event: LayoutChangeEvent) => void;
  }) => (
    <XStack
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      py="$2"
      borderBottomWidth={PERP_MOBILE_TAB_INDICATOR_HEIGHT}
      borderBottomColor={
        isFocused && !hidesIndicator ? '$borderActive' : 'transparent'
      }
      onPress={onPress}
      onLayout={onLayout}
      cursor="pointer"
    >
      <SizableText
        size="$headingXs"
        textTransform="none"
        letterSpacing={0}
        color={isFocused ? '$text' : '$textSubdued'}
        pr="$0.5"
      >
        {label}
      </SizableText>
    </XStack>
  ),
);

PerpMobileTabBarItem.displayName = 'PerpMobileTabBarItem';
