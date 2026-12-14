import { memo, useState } from 'react';

import { SizableText, XStack, YStack } from '@onekeyhq/components';

import { showCardDetails } from './CardDetails';
import { formatUsdCents } from './catalog';
import { CroppedCardImage } from './CroppedCardImage';
import { UsdtAmount } from './UsdtAmount';

import type { IDemoDraw } from './catalog';

export const CardTile = memo(function CardTile({
  card,
  width = '100%',
  onPress,
  status,
  rixPriceInUsd,
}: {
  card: IDemoDraw['card'];
  width?: `${number}%`;
  onPress?: () => void;
  status?: 'IN_WALLET' | 'AWAITING_DELIVERY' | 'IN_BUYBACK_WINDOW';
  rixPriceInUsd?: string | null;
}) {
  const [artworkWidth, setArtworkWidth] = useState(0);
  const held = status === 'IN_WALLET';
  const value = held ? rixPriceInUsd : card.buybackBaseValueInUsd;
  const valuationLabel = status ? '参考估值' : '回购基准值';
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
      <YStack
        width="100%"
        aspectRatio={1}
        bg="$bgSubdued"
        ai="center"
        jc="center"
        onLayout={({ nativeEvent }) =>
          setArtworkWidth(nativeEvent.layout.width)
        }
      >
        {artworkWidth > 0 ? (
          <CroppedCardImage
            uri={card.frontImageUrl}
            maxWidth={artworkWidth * 0.8}
            maxHeight={artworkWidth * 0.8}
            accessibilityLabel={card.name}
          />
        ) : null}
      </YStack>
      <YStack flex={1} jc="space-between" p="$3" gap="$2">
        <SizableText size="$bodyMdMedium" numberOfLines={1}>
          {card.name}
        </SizableText>
        <YStack>
          <XStack height="$4" ai="center" jc="space-between" columnGap="$1">
            {status || value ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {value ? valuationLabel : '暂无估值'}
              </SizableText>
            ) : null}
            {status && !held ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {status === 'IN_BUYBACK_WINDOW' ? '回购期内' : '等待转入钱包'}
              </SizableText>
            ) : null}
          </XStack>
          <YStack height="$6" jc="center">
            {held && value ? (
              <SizableText
                size="$headingMd"
                numberOfLines={1}
                fontVariant={['tabular-nums']}
              >
                ${formatUsdCents(value)}
              </SizableText>
            ) : null}
            {!held && card.buybackBaseValueInUsd ? (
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
