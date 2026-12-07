import { memo } from 'react';

import { SizableText, XStack } from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';

export const MobileTabBarItem = memo(
  ({
    label,
    labelSize = '$headingXs',
    isFocused,
    onPress,
    testID,
  }: {
    label: string;
    labelSize?: ISizableTextProps['size'];
    isFocused: boolean;
    onPress: () => void;
    testID?: string;
  }) => (
    <XStack
      testID={testID}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      py="$2"
      borderBottomWidth={1.5}
      borderBottomColor={isFocused ? '$borderActive' : 'transparent'}
      onPress={onPress}
      cursor="pointer"
    >
      <SizableText
        size={labelSize}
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

MobileTabBarItem.displayName = 'MobileTabBarItem';
