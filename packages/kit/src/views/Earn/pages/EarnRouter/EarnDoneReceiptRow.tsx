import { useReducedMotion } from 'react-native-reanimated';

import { Image, SizableText, XStack } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';

export function EarnDoneReceiptRow({
  target,
  targetLogoURI,
  amount,
  accessibilityLabel,
  animated = true,
}: {
  target?: string;
  targetLogoURI?: string;
  amount: string;
  // Read in place of the row's own text, where a sentence says it better
  accessibilityLabel?: string;
  animated?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <XStack
      testID="earn-done-receipt-row"
      role="group"
      aria-label={accessibilityLabel}
      px="$3.5"
      ai="center"
      jc="space-between"
      gap="$3"
      minHeight={24}
      {...(!animated || reduceMotion
        ? null
        : {
            transition: 'fast',
            animateOnly: ANIMATE_ONLY_OPACITY,
            enterStyle: { opacity: 0 },
          })}
    >
      <XStack ai="center" gap="$2" flex={1} minWidth={0}>
        {targetLogoURI ? (
          <Image
            w={20}
            h={20}
            borderRadius="$1"
            flexShrink={0}
            source={{ uri: targetLogoURI }}
          />
        ) : null}
        {target ? (
          <SizableText
            size="$bodyMd"
            color="$textSubdued"
            flexShrink={1}
            minWidth={0}
            wordWrap="break-word"
          >
            {target}
          </SizableText>
        ) : null}
      </XStack>
      <SizableText
        size="$bodyLgMedium"
        textAlign="right"
        flexShrink={0}
        maxWidth="58%"
        wordWrap="break-word"
      >
        {amount}
      </SizableText>
    </XStack>
  );
}
