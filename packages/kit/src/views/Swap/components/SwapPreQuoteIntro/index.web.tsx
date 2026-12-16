import { memo, useState } from 'react';

import { YStack } from '@onekeyhq/components';

import { IntroCard } from './introParts.web';
import { SwapFlowIntro } from './SwapFlowIntro.web';
import { TwapChartIntro } from './TwapChartIntro.web';

import type { ISwapPreQuoteIntroProps, ITwapPreQuoteIntroProps } from './types';

// The Swap & Bridge provider panel before there is a quote; the panel draws
// the frame around it, and drops its minimum height while the card is
// collapsed.
export const SwapPreQuoteIntro = memo(function SwapPreQuoteIntro({
  onCollapsedChange,
}: ISwapPreQuoteIntroProps) {
  return (
    <IntroCard>
      <SwapFlowIntro onCollapsedChange={onCollapsedChange} />
    </IntroCard>
  );
});

// The right column of the desktop TWAP tab before there is a quote, when
// there are no orders to list. Collapsed, the card shrinks to what it shows,
// below the panel's minimum height.
export const TwapPreQuoteIntro = memo(function TwapPreQuoteIntro(
  props: ITwapPreQuoteIntroProps,
) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <YStack
      testID="swap-twap-intro-panel"
      minHeight={collapsed ? undefined : 480}
      borderRadius="$6"
      bg="$bgSubdued"
    >
      <IntroCard>
        <TwapChartIntro {...props} onCollapsedChange={setCollapsed} />
      </IntroCard>
    </YStack>
  );
});
