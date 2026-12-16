import { memo } from 'react';

import { YStack } from '@onekeyhq/components';

import { SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE } from '../../utils/swapDesktopCardShadow';

import { IntroCard } from './introParts.web';
import { SwapFlowIntro } from './SwapFlowIntro.web';
import { TwapChartIntro } from './TwapChartIntro.web';

import type { IPreQuoteIntroProps, ITwapPreQuoteIntroProps } from './types';

// The Swap & Bridge provider panel before there is a quote; the panel draws
// the frame around it, the one the form has.
export const SwapPreQuoteIntro = memo(function SwapPreQuoteIntro(
  props: IPreQuoteIntroProps,
) {
  return (
    <IntroCard>
      <SwapFlowIntro {...props} />
    </IntroCard>
  );
});

// The right column of the desktop TWAP tab before there is a quote, when
// there are no orders to list, in the frame the form and the orders panel
// have. The card sets its own height, which shrinks while it is collapsed.
export const TwapPreQuoteIntro = memo(function TwapPreQuoteIntro(
  props: ITwapPreQuoteIntroProps,
) {
  return (
    <YStack
      testID="swap-twap-intro-panel"
      borderRadius="$6"
      borderWidth={1}
      borderColor="$borderSubdued"
      $platform-web={SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
    >
      <IntroCard>
        <TwapChartIntro {...props} />
      </IntroCard>
    </YStack>
  );
});
