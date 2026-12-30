import { useCallback, useLayoutEffect, useState } from 'react';

import { Badge, Icon, SizableText, Stack, XStack } from '@onekeyhq/components';

import { SwapSmoothReveal } from './SwapSmoothReveal';

import type { LayoutChangeEvent } from 'react-native';

export function SwapSavingsReveal({
  text,
  refreshing,
  desktopModal,
}: {
  text?: string;
  refreshing: boolean;
  desktopModal: boolean;
}) {
  // Keep only the measured size. Neither the DOM nor accessibility should
  // contain a previous quote's amount while the next one is pending.
  const [height, setHeight] = useState(0);
  const [occupied, setOccupied] = useState(false);
  useLayoutEffect(() => {
    if (!refreshing) setOccupied(!!text);
  }, [refreshing, text]);

  const onBadgeLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const nextHeight = nativeEvent.layout.height;
    if (nextHeight > 0) setHeight(nextHeight);
  }, []);

  const content = text ? (
    <Badge
      badgeSize="sm"
      badgeType="success"
      alignSelf="center"
      gap="$1.5"
      onLayout={onBadgeLayout}
    >
      <Icon name="PartyCelebrateSolid" size="$3" color="$iconSuccess" />
      <SizableText
        size="$bodySmMedium"
        color="$textSuccess"
        flexShrink={1}
        minWidth={0}
        textAlign="center"
      >
        {text}
      </SizableText>
    </Badge>
  ) : (
    <Stack height={height} />
  );

  return (
    <SwapSmoothReveal
      keepMounted
      visible={!!text || (refreshing && occupied)}
      parentGap={8}
      gapSide={desktopModal ? 'bottom' : 'top'}
    >
      {desktopModal ? (
        <XStack width="100%" justifyContent="flex-end">
          {content}
        </XStack>
      ) : (
        content
      )}
    </SwapSmoothReveal>
  );
}
