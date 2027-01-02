import type { IKeyOfIcons } from '@onekeyhq/components';
import { Icon, SizableText, Stack, YStack } from '@onekeyhq/components';

const PRESS_STYLE = { opacity: 0.6 } as const;
const ICON_HOVER_STYLE = { bg: '$bgStrongHover' } as const;
const FOCUS_RING = {
  outlineColor: '$focusRing',
  outlineStyle: 'solid',
  outlineWidth: 2,
} as const;

// Sized like DiscoveryItemCard, which shows a site's logo by its address and
// cannot take an icon.
export function RecentFeatureItem({
  icon,
  title,
  shortTitle,
  testID,
  onPress,
}: {
  icon: IKeyOfIcons;
  title: string;
  shortTitle?: string;
  testID: string;
  onPress: () => void;
}) {
  return (
    <YStack
      testID={testID}
      group
      role="button"
      // The full name, also where the one below is shorter or cut.
      aria-label={title}
      tabIndex={0}
      width="25%"
      py="$1"
      gap="$2"
      alignItems="center"
      borderRadius="$3"
      borderCurve="continuous"
      userSelect="none"
      cursor="pointer"
      pressStyle={PRESS_STYLE}
      focusVisibleStyle={FOCUS_RING}
      onPress={onPress}
    >
      <Stack
        width="$12"
        height="$12"
        borderRadius="$full"
        bg="$bgStrong"
        alignItems="center"
        justifyContent="center"
        $group-hover={ICON_HOVER_STYLE}
      >
        <Icon name={icon} size="$6" color="$icon" />
      </Stack>
      <SizableText
        size="$bodySmMedium"
        width="100%"
        px="$1"
        textAlign="center"
        numberOfLines={2}
      >
        {shortTitle ?? title}
      </SizableText>
    </YStack>
  );
}
