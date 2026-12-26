import type { ReactNode } from 'react';

import { ScrollView, YStack } from '@onekeyhq/components';

import { useScrollEdgeFade } from './useScrollEdgeFade';

/**
 * A phone-width row of pills that scrolls sideways, edge to edge: an edge with
 * pills past it fades out into the page
 */
export function EarnDesktopPillScroller({
  children,
  gap,
}: {
  children: ReactNode;
  gap?: '$2';
}) {
  const { fadeStyle, scrollProps } = useScrollEdgeFade('horizontal');
  return (
    <YStack mx="$-5" w="100%" flexGrow={1} style={fadeStyle}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        w="100%"
        contentContainerStyle={{ px: '$5', gap }}
        {...scrollProps}
      >
        {children}
      </ScrollView>
    </YStack>
  );
}
