import {
  Illustration,
  LottieView,
  SizableText,
  YStack,
} from '@onekeyhq/components';

// Body of a risk check that has no result yet: an animation while checking,
// an illustration when it failed.
export function RiskCheckStatusView({
  isFailed,
  title,
  description,
}: {
  isFailed: boolean;
  title: string;
  description: string;
}) {
  return (
    <YStack
      minHeight={320}
      flex={1}
      alignItems="center"
      justifyContent="center"
      gap="$5"
      px="$5"
      py="$8"
    >
      {isFailed ? (
        <Illustration size={110} name="XMark" />
      ) : (
        <LottieView
          source={require('@onekeyhq/kit/assets/animations/swap_order_pending.json')}
          width={110}
          height={110}
          autoPlay
          loop
        />
      )}
      <YStack gap="$2" alignItems="center" maxWidth={360}>
        <SizableText size="$headingLg" textAlign="center">
          {title}
        </SizableText>
        <SizableText size="$bodyLg" textAlign="center" color="$textSubdued">
          {description}
        </SizableText>
      </YStack>
    </YStack>
  );
}
