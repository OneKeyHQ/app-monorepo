import { memo, useLayoutEffect, useRef, useState } from 'react';

import { YStack } from '@onekeyhq/components';

import { SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE } from '../../utils/swapDesktopCardShadow';

import { IntroCard, usePrefersReducedMotion } from './introParts.web';
import { useStageSize } from './introStage.web';
import { SwapFlowIntro } from './SwapFlowIntro.web';
import { TwapChartIntro } from './TwapChartIntro.web';

import type { ISwapPreQuoteIntroProps, ITwapPreQuoteIntroProps } from './types';

// The quotes come in from above and push the intro down and out, in one quick
// move over the same distance. The intro is gone before the quotes are all
// there, so their texts do not show through each other.
const PUSH_TIMING = {
  duration: 320,
  easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
};
const PUSH_DISTANCE = 48;
const PUSH_OUT: Keyframe[] = [
  { opacity: 1, transform: 'none' },
  { opacity: 0, offset: 0.65 },
  { opacity: 0, transform: `translateY(${PUSH_DISTANCE}px)` },
];
const PUSH_IN: Keyframe[] = [
  { opacity: 0, transform: `translateY(${-PUSH_DISTANCE}px)` },
  { opacity: 0, offset: 0.35 },
  { opacity: 1, transform: 'none' },
];

const COLUMN_STYLE = { display: 'flex', flexDirection: 'column' } as const;
const FILL_STYLE = { ...COLUMN_STYLE, flex: '1 1 auto' } as const;
// Laid over the panel, which by now holds the quotes.
const LEAVING_STYLE = {
  ...COLUMN_STYLE,
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
} as const;

// Moves the intro out as the quotes come in, and back in as they go.
function useIntroPush({
  host,
  height,
  comesBack,
  leaving,
  onLeft,
}: {
  // The element that moves, two levels into the panel, and its height.
  host: HTMLElement | null;
  height: number;
  comesBack: boolean;
  leaving: boolean;
  onLeft: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const outRef = useRef<Animation | undefined>(undefined);
  const inRef = useRef<Animation[]>([]);
  const heightRef = useRef(height);
  useLayoutEffect(() => {
    if (!leaving) {
      heightRef.current = height;
    }
  }, [height, leaving]);
  useLayoutEffect(() => {
    if (host && comesBack && !reduced) {
      host.animate(PUSH_OUT, { ...PUSH_TIMING, direction: 'reverse' });
    }
  }, [comesBack, host, reduced]);
  useLayoutEffect(() => {
    if (!leaving) {
      // The amount was cleared before the intro was gone: it turns around. One
      // that has not moved yet stays; reversed there, it would jump to its end.
      const out = outRef.current;
      if (out && Number(out.currentTime) > 0) {
        out.reverse();
      } else {
        out?.cancel();
        outRef.current = undefined;
      }
      inRef.current.forEach((animation) => animation.cancel());
      inRef.current = [];
      return;
    }
    const layer = host?.parentElement;
    const panel = layer?.parentElement;
    if (!host || !panel || reduced) {
      onLeft();
      return;
    }
    inRef.current = Array.from(panel.children)
      .filter((child) => child !== layer)
      .map((child) => child.animate(PUSH_IN, PUSH_TIMING));
    // The list is taller from the start; its frame eases there too.
    const frame = panel.offsetHeight - panel.clientHeight;
    inRef.current.push(
      panel.animate(
        [{ minHeight: `${heightRef.current + frame}px` }, {}],
        PUSH_TIMING,
      ),
    );
    if (outRef.current) {
      outRef.current.reverse();
      return;
    }
    const out = host.animate(PUSH_OUT, { ...PUSH_TIMING, fill: 'forwards' });
    outRef.current = out;
    out.onfinish = () => {
      if (out.playbackRate > 0) {
        onLeft();
      } else {
        out.cancel();
        outRef.current = undefined;
      }
    };
  }, [host, leaving, onLeft, reduced]);
}

// The Swap & Bridge provider panel before there is a quote; the panel draws
// the frame around it, the one the form has.
export const SwapPreQuoteIntro = memo(function SwapPreQuoteIntro({
  autoPlay,
  leaving,
  onLeft,
}: ISwapPreQuoteIntroProps) {
  const { host, setHost, height } = useStageSize();
  // Read as the card mounts: it takes over from quotes when it does not play.
  const [comesBack] = useState(!autoPlay);
  useIntroPush({ host, height, comesBack, leaving, onLeft });
  return (
    <div style={leaving ? LEAVING_STYLE : FILL_STYLE} aria-hidden={leaving}>
      <div
        ref={setHost}
        // While it leaves, it keeps the height it had beside the form.
        style={
          leaving ? { ...COLUMN_STYLE, flex: `0 0 ${height}px` } : FILL_STYLE
        }
      >
        <IntroCard>
          <SwapFlowIntro autoPlay={autoPlay} />
        </IntroCard>
      </div>
    </div>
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
