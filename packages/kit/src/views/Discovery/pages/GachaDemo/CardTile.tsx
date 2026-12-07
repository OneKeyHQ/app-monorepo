import { memo, useState } from 'react';

import { Image, SizableText, XStack, YStack } from '@onekeyhq/components';

import { showCardDetails } from './CardDetails';
import { formatUsdCents } from './catalog';
import { UsdtAmount } from './UsdtAmount';

import type { IDemoDraw } from './catalog';

export const CardTile = memo(function CardTile({
  card,
  width = '100%',
  onPress,
  status,
}: {
  card: IDemoDraw['card'];
  width?: `${number}%`;
  onPress?: () => void;
  status?: string;
}) {
  const [portraitScanUri, setPortraitScanUri] = useState<string>();
  return (
    <YStack
      testID={`gacha-card-${card.tokenId}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`查看 ${card.name} 详情`}
      onPress={onPress ?? (() => showCardDetails(card))}
      pressStyle={{ opacity: 0.8 }}
      width={width}
      borderRadius="$5"
      overflow="hidden"
      bg="$bg"
      $theme-dark={{ bg: '$bgSubdued' }}
    >
      <YStack width="100%" aspectRatio={1} bg="#151515" jc="center">
        <Image
          width="100%"
          height={portraitScanUri === card.frontImageUrl ? '80%' : '100%'}
          source={{ uri: card.frontImageUrl }}
          contentFit="contain"
          accessibilityLabel={card.name}
          onLoad={({ source }) => {
            // Square studio renders already include space around the card.
            if (source.width > 0 && source.height > source.width)
              setPortraitScanUri(card.frontImageUrl);
          }}
        />
      </YStack>
      <YStack flex={1} jc="space-between" p="$3" gap="$2">
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {card.name}
        </SizableText>
        <YStack>
          <XStack height="$4" ai="center" jc="space-between" columnGap="$1">
            {card.buybackBaseValueInUsd ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                回购基准值
              </SizableText>
            ) : null}
            {status ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {status}
              </SizableText>
            ) : null}
          </XStack>
          <YStack height="$6" jc="center">
            {card.buybackBaseValueInUsd ? (
              <UsdtAmount
                size="$headingMd"
                numberOfLines={1}
                amount={formatUsdCents(card.buybackBaseValueInUsd)}
              />
            ) : null}
          </YStack>
        </YStack>
      </YStack>
    </YStack>
  );
});
