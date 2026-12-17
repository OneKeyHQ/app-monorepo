import {
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IImageProps, IStackProps } from '@onekeyhq/components';
import type { IPrizeItem } from '@onekeyhq/shared/src/referralCode/prizeClaim';

/** A prize photo on a tile, so transparent and white images read alike. */
export function PrizeImage({
  uri,
  size,
  ...rest
}: { uri: string; size: IImageProps['size'] } & IStackProps) {
  return (
    <Stack
      w={size}
      h={size}
      flexShrink={0}
      bg="$bgStrong"
      borderRadius="$2"
      overflow="hidden"
      ai="center"
      jc="center"
      {...rest}
    >
      <Image
        size={size}
        resizeMode="contain"
        source={{ uri }}
        fallback={<Icon name="GiftOutline" color="$iconSubdued" />}
      />
    </Stack>
  );
}

/** Image, name and description of a physical prize. */
export function PrizeCard({ prize }: { prize: IPrizeItem }) {
  if (prize.kind !== 'physical') return null;
  return (
    <XStack bg="$bgSubdued" borderRadius="$3" p="$3" gap="$3" ai="center">
      {prize.imageUrl ? (
        <PrizeImage uri={prize.imageUrl} size="$16" bg="$bgApp" />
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
