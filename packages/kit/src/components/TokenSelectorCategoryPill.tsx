import { memo, useCallback } from 'react';

import { SizableText, XStack } from '@onekeyhq/components';

export const TokenSelectorCategoryPill = memo(
  ({
    id,
    name,
    isFocused,
    onPress,
    testID,
  }: {
    id: string;
    name: string;
    isFocused: boolean;
    onPress: (id: string) => void;
    testID?: string;
  }) => {
    const handlePress = useCallback(() => onPress(id), [id, onPress]);
    return (
      <XStack
        testID={testID}
        role="button"
        aria-pressed={isFocused}
        tabIndex={0}
        borderWidth={0}
        focusVisibleStyle={{
          outlineWidth: 2,
          outlineColor: '$focusRing',
          outlineStyle: 'solid',
        }}
        alignItems="center"
        justifyContent="center"
        px="$2.5"
        py="$1.5"
        borderRadius="$full"
        userSelect="none"
        cursor="pointer"
        backgroundColor={isFocused ? '$bgActive' : '$transparent'}
        onPress={handlePress}
      >
        <SizableText
          numberOfLines={1}
          size="$bodySmMedium"
          color={isFocused ? '$text' : '$textSubdued'}
        >
          {name}
        </SizableText>
      </XStack>
    );
  },
);
TokenSelectorCategoryPill.displayName = 'TokenSelectorCategoryPill';
