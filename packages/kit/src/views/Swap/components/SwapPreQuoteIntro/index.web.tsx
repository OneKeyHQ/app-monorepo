import { memo } from 'react';

import { YStack } from '@onekeyhq/components';

import { IntroCard } from './introParts.web';
import { SwapFlowIntro } from './SwapFlowIntro.web';
import { TwapChartIntro } from './TwapChartIntro.web';

import type { ITwapPreQuoteIntroProps } from './types';

// The Swap & Bridge provider panel before there is a quote; the panel draws
// the frame around it.
export const SwapPreQuoteIntro = memo(function SwapPreQuoteIntro() {
  return (
    <IntroCard>
      <SwapFlowIntro />
    </IntroCard>
  );
});

// The right column of the desktop TWAP tab before there is a quote, when
// there are no orders to list. The card sets its own height, which shrinks
// while it is collapsed.
export const TwapPreQuoteIntro = memo(function TwapPreQuoteIntro(
  props: ITwapPreQuoteIntroProps,
) {
  return (
    <YStack testID="swap-twap-intro-panel" borderRadius="$6" bg="$bgSubdued">
      <IntroCard>
        <TwapChartIntro {...props} />
      </IntroCard>
    </YStack>
  );
});
