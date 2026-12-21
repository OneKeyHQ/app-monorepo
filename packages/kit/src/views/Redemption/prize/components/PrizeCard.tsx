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

/**
 * A prize photo on a soft tile. The tile shows through transparent images,
 * and the inset keeps the product off the edges.
 */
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
      bg="$bgSubdued"
      borderRadius="$3"
      borderCurve="continuous"
      overflow="hidden"
      p="$1.5"
      {...rest}
    >
      <Image
        w="100%"
        h="100%"
        resizeMode="contain"
        source={{ uri }}
        fallback={
          <Stack flex={1} ai="center" jc="center">
            <Icon name="GiftOutline" color="$iconSubdued" />
          </Stack>
        }
      />
    </Stack>
  );
}

/**
 * What the code is for, at the top of the claim and success pages: the prize
 * photo and name when there is one, then the intro text.
 */
export function PrizeSummary({
  prize,
  description,
}: {
  prize: IPrizeItem;
  description?: string;
}) {
  // Info-only items have a name and intro too, just no image.
  const hasName = Boolean(prize.name);
  const imageUrl = prize.kind === 'physical' ? prize.imageUrl : undefined;
  if (!imageUrl && !hasName && !description) return null;
  return (
    <XStack gap="$4" ai="center">
      {imageUrl ? <PrizeImage uri={imageUrl} size="$20" /> : null}
      {hasName || description ? (
        <YStack flex={1} gap="$1">
          {hasName ? (
            <SizableText size="$headingMd">{prize.name}</SizableText>
          ) : null}
          {description ? (
            <SizableText size="$bodyMd" color="$textSubdued">
              {description}
            </SizableText>
          ) : null}
        </YStack>
      ) : null}
    </XStack>
  );
}

/**
 * Recipient, phone and address read as one shipping label, the way a parcel
 * shows them; the rest stay label/value rows.
 */
export function ShippingLabel({
  name,
  phone,
  address,
}: {
  name?: string;
  phone?: string;
  address?: string;
}) {
  return (
    <YStack gap="$1">
      {name || phone ? (
        <XStack gap="$3" flexWrap="wrap" ai="baseline">
          {name ? <SizableText size="$bodyLgMedium">{name}</SizableText> : null}
          {phone ? <SizableText size="$bodyMd">{phone}</SizableText> : null}
        </XStack>
      ) : null}
      {address ? <SizableText size="$bodyMd">{address}</SizableText> : null}
    </YStack>
  );
}
