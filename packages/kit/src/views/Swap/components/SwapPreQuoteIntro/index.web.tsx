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
// there are no orders to list.
export const TwapPreQuoteIntro = memo(function TwapPreQuoteIntro(
  props: ITwapPreQuoteIntroProps,
) {
  return (
    <YStack
      testID="swap-twap-intro-panel"
      minHeight={480}
      borderRadius="$6"
      bg="$bgSubdued"
    >
      <IntroCard>
        <TwapChartIntro {...props} />
      </IntroCard>
    </YStack>
  );
});
