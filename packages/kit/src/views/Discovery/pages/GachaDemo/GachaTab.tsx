import { SizableText, XStack } from '@onekeyhq/components';

export function GachaTab({
  label,
  selected,
  testID,
  onPress,
}: {
  label: string;
  selected: boolean;
  testID: string;
  onPress: () => void;
}) {
  return (
    <XStack
      testID={testID}
      minHeight={44}
      ai="center"
      accessible
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <SizableText
        size="$headingLg"
        fontWeight={selected ? '600' : '500'}
        color={selected ? '$text' : '$textSubdued'}
      >
        {label}
      </SizableText>
    </XStack>
  );
}
