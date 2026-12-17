import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { YStack } from '@onekeyhq/components';
import type { IYStackProps } from '@onekeyhq/components';

import { SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE } from '../../utils/swapDesktopCardShadow';

import { usePrefersReducedMotion } from './introParts.web';
import { useStageSize } from './introStage.web';
import { SwapFlowIntro } from './SwapFlowIntro.web';
import { TwapChartIntro } from './TwapChartIntro.web';

import type { ISwapPreQuoteIntroProps, ITwapPreQuoteIntroProps } from './types';

// The quotes come in from above and push the intro down and out, in one quick
// move over the same distance. The intro is all but gone before the quotes
// show, so their texts do not show through each other.
const PUSH_TIMING = {
  duration: 320,
  easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
};
const PUSH_DISTANCE = 48;
const PUSH_OUT: Keyframe[] = [
  { opacity: 1, transform: 'none' },
  { opacity: 0, offset: 0.58 },
  { opacity: 0, transform: `translateY(${PUSH_DISTANCE}px)` },
];
const PUSH_IN: Keyframe[] = [
  { opacity: 0, transform: `translateY(${-PUSH_DISTANCE}px)` },
  { opacity: 0, offset: 0.45 },
  { opacity: 1, transform: 'none' },
];

const COLUMN_STYLE = { display: 'flex', flexDirection: 'column' } as const;
const FILL_STYLE = { ...COLUMN_STYLE, flex: '1 1 auto' } as const;
// Laid over the card that took its place.
const LEAVING_STYLE = {
  ...COLUMN_STYLE,
  position: 'absolute',
  inset: 0,
} as const;

type IFindPanel = (layer: HTMLElement) => Element | null;

// Moves the intro out as the quotes come in, and back in as they go.
function useIntroPush({
  host,
  height,
  comesBack,
  leaving,
  onLeft,
  findPanel,
}: {
  // The element that moves, and its height.
  host: HTMLElement | null;
  height: number;
  comesBack: boolean;
  leaving: boolean;
  onLeft: () => void;
  findPanel: IFindPanel;
}) {
  const reduced = usePrefersReducedMotion();
  // The push out, forwards as the intro leaves and backwards as it comes back.
  const outRef = useRef<Animation | undefined>(undefined);
  const inRef = useRef<Animation[]>([]);
  const heightRef = useRef(height);
  useLayoutEffect(() => {
    if (!leaving) {
      heightRef.current = height;
    }
  }, [height, leaving]);
  const pushOut = useCallback(
    (element: HTMLElement) => {
      const out = element.animate(PUSH_OUT, {
        ...PUSH_TIMING,
        fill: 'forwards',
      });
      outRef.current = out;
      out.onfinish = () => {
        if (out.playbackRate > 0) {
          onLeft();
        } else {
          out.cancel();
          outRef.current = undefined;
        }
      };
      return out;
    },
    [onLeft],
  );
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
    const panel = layer ? findPanel(layer) : null;
    if (!host || !(panel instanceof HTMLElement) || reduced) {
      onLeft();
      return;
    }
    // The frame eases from the intro's height to its own, and cuts the two off
    // while one pushes the other out.
    const frame = panel.offsetHeight - panel.clientHeight;
    const size = (px: number): Keyframe => ({
      height: `${px}px`,
      minHeight: `${px}px`,
      overflow: 'hidden',
    });
    inRef.current = [
      panel.animate(
        [size(heightRef.current + frame), size(panel.offsetHeight)],
        PUSH_TIMING,
      ),
      ...Array.from(panel.children)
        .filter((child) => child !== layer)
        .map((child) => child.animate(PUSH_IN, PUSH_TIMING)),
    ];
    const out = outRef.current;
    if (!out) {
      pushOut(host);
    } else if (Number(out.currentTime) < PUSH_TIMING.duration) {
      out.reverse();
    } else {
      // It has not started to come back; reversed there, it would jump to the
      // intro in full.
      onLeft();
    }
  }, [findPanel, host, leaving, onLeft, pushOut, reduced]);
  // After the effect above, which would take it for a push out to turn around.
  useLayoutEffect(() => {
    if (host && comesBack && !reduced) {
      pushOut(host).reverse();
    }
  }, [comesBack, host, pushOut, reduced]);
}

function PushedLayer({
  autoPlay,
  leaving,
  onLeft,
  findPanel,
  children,
}: {
  autoPlay: boolean;
  leaving: boolean;
  onLeft: () => void;
  findPanel: IFindPanel;
  children: ReactNode;
}) {
  const { host, setHost, height } = useStageSize();
  // Read as the card mounts: it takes over from quotes when it does not play.
  const [comesBack] = useState(!autoPlay);
  useIntroPush({ host, height, comesBack, leaving, onLeft, findPanel });
  return (
    <div style={leaving ? LEAVING_STYLE : FILL_STYLE} inert={leaving}>
      <div
        ref={setHost}
        // While it leaves, it keeps the height it had.
        style={
          leaving ? { ...COLUMN_STYLE, flex: `0 0 ${height}px` } : FILL_STYLE
        }
      >
        {children}
      </div>
    </div>
  );
}

// Keeps the intro a moment longer than it is shown, while it is pushed out.
// Its demo plays as the card opens, but not when it takes over from a quote:
// the user is then in the middle of the form.
export function usePushedIntro(shown: boolean) {
  const [left, setLeft] = useState(!shown);
  if (shown && left) {
    setLeft(false);
  }
  const onLeft = useCallback(() => setLeft(true), []);
  const quoteShown = useRef(false);
  if (!shown) {
    quoteShown.current = true;
  }
  return {
    mounted: shown || !left,
    autoPlay: !quoteShown.current,
    leaving: !shown,
    onLeft,
  };
}

// The Swap & Bridge provider panel before there is a quote; the panel draws
// the frame around it, the one the form has.
const findProviderPanel: IFindPanel = (layer) => layer.parentElement;

export const SwapPreQuoteIntro = memo(function SwapPreQuoteIntro({
  shown,
}: ISwapPreQuoteIntroProps) {
  const { mounted, ...push } = usePushedIntro(shown);
  return mounted ? (
    <PushedLayer {...push} findPanel={findProviderPanel}>
      <SwapFlowIntro autoPlay={push.autoPlay} />
    </PushedLayer>
  ) : null;
});

// The right column of the desktop TWAP tab before there is an amount, when
// there are no orders to list. It has a frame of its own, the one the form
// has; the schedule that takes its place comes right before it, in its own.
const findSchedule: IFindPanel = (layer) =>
  layer.parentElement?.previousElementSibling ?? null;
const TWAP_FRAME: IYStackProps = {
  borderColor: '$borderSubdued',
  '$platform-web': SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
};
// Leaves the schedule's frame to be seen, and keeps the room of its own border.
const TWAP_FRAME_LEAVING: IYStackProps = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  borderColor: '$transparent',
  pointerEvents: 'none',
};

export const TwapPreQuoteIntro = memo(function TwapPreQuoteIntro({
  shown,
  ...order
}: ITwapPreQuoteIntroProps) {
  const { mounted, ...push } = usePushedIntro(shown);
  return mounted ? (
    <YStack
      testID="swap-twap-intro-panel"
      borderRadius="$6"
      borderWidth={1}
      {...(push.leaving ? TWAP_FRAME_LEAVING : TWAP_FRAME)}
    >
      <PushedLayer {...push} findPanel={findSchedule}>
        <TwapChartIntro autoPlay={push.autoPlay} {...order} />
      </PushedLayer>
    </YStack>
  ) : null;
});
