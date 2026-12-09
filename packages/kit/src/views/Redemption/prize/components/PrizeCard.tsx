import { Image, SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IPrizeItem } from '@onekeyhq/shared/src/referralCode/prizeClaim';

/** Image, name and description of a physical prize. */
export function PrizeCard({ prize }: { prize: IPrizeItem }) {
  if (prize.kind !== 'physical') return null;
  return (
    <XStack bg="$bgSubdued" borderRadius="$3" p="$3" gap="$3" ai="center">
      {prize.imageUrl ? (
        <Image
          size="$16"
          borderRadius="$2"
          bg="$bgApp"
          resizeMode="contain"
          source={{ uri: prize.imageUrl }}
        />
      ) : null}
      <YStack flex={1} gap="$1">
        <SizableText size="$bodyLgMedium">{prize.name}</SizableText>
        {prize.description ? (
          <SizableText size="$bodyMd" color="$textSubdued">
            {prize.description}
          </SizableText>
        ) : null}
      </YStack>
    </XStack>
  );
}
