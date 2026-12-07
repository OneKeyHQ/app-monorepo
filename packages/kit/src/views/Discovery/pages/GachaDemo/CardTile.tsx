import { memo } from 'react';

import { Image, SizableText, YStack } from '@onekeyhq/components';

import { showCardDetails } from './CardDetails';
import { formatUsdCents } from './catalog';

import type { IDemoDraw } from './catalog';

export const CardTile = memo(function CardTile({
  card,
  inGrid = false,
}: {
  card: IDemoDraw['card'];
  inGrid?: boolean;
}) {
  return (
    <YStack
      testID={`gacha-card-${card.tokenId}`}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`查看 ${card.name} 详情`}
      onPress={() => showCardDetails(card)}
      pressStyle={{ opacity: 0.8 }}
      width={inGrid ? '48.5%' : '100%'}
      borderRadius={inGrid ? '$5' : '$3'}
      overflow="hidden"
      bg="$bg"
      $theme-dark={{ bg: '$bgSubdued' }}
    >
      <Image
        width="100%"
        aspectRatio={0.94}
        source={card.frontImageUrl}
        contentFit="contain"
        accessibilityLabel={card.name}
      />
      <YStack flex={1} jc="space-between" p="$3" gap="$2">
        <SizableText size="$bodyMdMedium" numberOfLines={2}>
          {card.name}
        </SizableText>
        <YStack>
          <SizableText size="$bodyXs" color="$textSubdued">
            回购基准值
          </SizableText>
          <SizableText size="$headingMd">
            {formatUsdCents(card.buybackBaseValueInUsd)}
          </SizableText>
        </YStack>
      </YStack>
    </YStack>
  );
});
