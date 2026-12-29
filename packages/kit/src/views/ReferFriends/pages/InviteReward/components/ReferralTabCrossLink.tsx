import { Icon, SizableText, XStack, YStack } from '@onekeyhq/components';

// A quiet line at the end of each tab pointing to the other one, so the two
// read as the two sides of referrals rather than two versions of one page.
export function ReferralTabCrossLink({
  prompt,
  action,
  onPress,
  testID,
  pt = '$8',
}: {
  prompt: string;
  action: string;
  onPress: () => void;
  testID: string;
  // Space above the line; the default separates it from a tab's content.
  pt?: '$8' | '$3' | '$0';
}) {
  return (
    <XStack
      px="$pagePadding"
      pt={pt}
      // In a page-filling column this pushes the line to the bottom; it
      // stays right after the content once the page scrolls.
      mt="auto"
      jc="center"
      ai="center"
      gap="$1.5"
      flexWrap="wrap"
    >
      <SizableText size="$bodyMd" color="$textSubdued">
        {prompt}
      </SizableText>
      <XStack
        testID={testID}
        ai="center"
        gap="$1"
        role="button"
        cursor="default"
        // A text link: feedback dims the text instead of filling a surface
        // around it, and the slop gives it a 44px touch target.
        hoverStyle={{ opacity: 0.8 }}
        pressStyle={{ opacity: 0.6 }}
        hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
        onPress={onPress}
      >
        <SizableText size="$bodyMdMedium" color="$textInteractive">
          {action}
        </SizableText>
        <Icon name="ArrowRightOutline" size="$4" color="$textInteractive" />
      </XStack>
    </XStack>
  );
}

// OK-66044: where the tab switch folds into the page title (compact layouts),
// the title alone is easy to miss, so the line is pinned under the page like
// the invite tab's footer button instead of waiting at the end of the scroll.
// Goes inside Page.Footer (or a direct footer), which adds the safe area.
export function ReferralTabCrossLinkFooter(
  props: Omit<Parameters<typeof ReferralTabCrossLink>[0], 'pt'>,
) {
  return (
    <YStack bg="$bgApp" pt="$3" pb="$3">
      <ReferralTabCrossLink {...props} pt="$0" />
    </YStack>
  );
}
