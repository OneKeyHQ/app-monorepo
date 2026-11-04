import { useEffect, useId, useRef } from 'react';

import { useReducedMotion } from 'react-native-reanimated';

import type {
  ISignGuardRingProps,
  ISignGuardRingState,
} from './SignGuardRing.native';

export type { ISignGuardRingProps, ISignGuardRingState };

// The phone's ring (SignGuardRing.native) on desktop, the extension and the web, drawn with SVG dashes.
const SG_BLUE = '#25A2D8';
const SG_VIOLET = '#7E1BD3';
const PAD = 10;
const LAP_MS = 800;
const SEAL_MS = 180;
const FADE_MS = 150;
const SHOW_AFTER_MS = 300;
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const SEAL_START = 0.03;
// A blurred halo, then a bright head and its tail fading: each streak ends at the head, its length a share of the edge.
const STREAKS = [
  { share: 0.1, strength: 0.4, strokeWidth: 6, isHalo: true },
  { share: 0.03, strength: 1, strokeWidth: 2, isHalo: false },
  { share: 0.09, strength: 0.6, strokeWidth: 2, isHalo: false },
  { share: 0.17, strength: 0.32, strokeWidth: 2, isHalo: false },
  { share: 0.28, strength: 0.14, strokeWidth: 2, isHalo: false },
];

function cancelAll(animations: Animation[]) {
  animations.forEach((animation) => animation.cancel());
}

// The edge is a path of length 1, so a streak's dash is its share, and its offset is how far it starts behind the head:
// a lap of the head takes every offset down by 1. The light is driven by Web Animations, so a check that ends reads the
// head where it is, and a check shorter than SHOW_AFTER_MS never shows it.
function SvgSignGuardRing({ width, height, state }: ISignGuardRingProps) {
  const id = `sign-guard-ring-${useId().replace(/[^\w-]/g, '')}`;
  const cometRef = useRef<SVGGElement>(null);
  const streakRefs = useRef<(SVGPathElement | null)[]>([]);
  const sealRef = useRef<SVGPathElement>(null);
  const laps = useRef<Animation[]>([]);
  const fades = useRef<Animation[]>([]);
  const previousState = useRef<ISignGuardRingState>('released');

  useEffect(() => {
    const wasRunning = previousState.current === 'running';
    previousState.current = state;
    const comet = cometRef.current;
    if (!comet) {
      return;
    }
    if (state === 'running') {
      cancelAll(laps.current);
      cancelAll(fades.current);
      laps.current = STREAKS.flatMap(({ share }, index) => {
        const lap = streakRefs.current[index]?.animate(
          [{ strokeDashoffset: share }, { strokeDashoffset: share - 1 }],
          { duration: LAP_MS, iterations: Infinity },
        );
        return lap ? [lap] : [];
      });
      fades.current = [
        comet.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: FADE_MS,
          delay: SHOW_AFTER_MS,
          easing: EASE_OUT,
          fill: 'forwards',
        }),
      ];
      return;
    }
    if (!wasRunning) {
      return;
    }
    // The head stops where it is, and the comet fades from wherever its own fade had got to.
    const lapTime = laps.current[0]?.currentTime;
    const time = typeof lapTime === 'number' ? lapTime : 0;
    laps.current.forEach((lap) => lap.pause());
    const opacity = Number(getComputedStyle(comet).opacity);
    cancelAll(fades.current);
    fades.current = [
      comet.animate([{ opacity }, { opacity: 0 }], {
        duration: FADE_MS,
        easing: EASE_OUT,
      }),
    ];
    const seal = sealRef.current;
    if (state !== 'sealed' || time < SHOW_AFTER_MS || !seal) {
      return;
    }
    // Nothing found: the light grows on from the head to close the ring, then fades.
    seal.style.strokeDashoffset = String(SEAL_START - (time % LAP_MS) / LAP_MS);
    fades.current.push(
      seal.animate(
        [
          { strokeDasharray: `${SEAL_START} ${1 - SEAL_START}` },
          { strokeDasharray: '1 0' },
        ],
        { duration: SEAL_MS, easing: EASE_OUT },
      ),
      seal.animate(
        [
          { opacity: 1 },
          {
            opacity: 1,
            offset: SEAL_MS / (SEAL_MS + FADE_MS),
            easing: EASE_OUT,
          },
          { opacity: 0 },
        ],
        { duration: SEAL_MS + FADE_MS },
      ),
    );
  }, [state]);

  useEffect(
    () => () => {
      cancelAll(laps.current);
      cancelAll(fades.current);
    },
    [],
  );

  const r = (height - 2) / 2;
  const top = PAD + 1;
  const bottom = PAD + height - 1;
  const left = PAD + 1 + r;
  const right = PAD + width - 1 - r;
  const d = `M${PAD + width / 2} ${top}H${right}A${r} ${r} 0 0 1 ${right} ${bottom}H${left}A${r} ${r} 0 0 1 ${left} ${top}Z`;
  const stroke = `url(#${id}-gradient)`;

  return (
    <svg
      aria-hidden
      width={width + 2 * PAD}
      height={height + 2 * PAD}
      style={{
        position: 'absolute',
        left: -PAD,
        top: -PAD,
        pointerEvents: 'none',
      }}
    >
      <defs>
        <linearGradient
          id={`${id}-gradient`}
          gradientUnits="userSpaceOnUse"
          x1={PAD}
          y1={0}
          x2={PAD + width}
          y2={0}
        >
          <stop offset="0" stopColor={SG_BLUE} />
          <stop offset="1" stopColor={SG_VIOLET} />
        </linearGradient>
        <filter
          id={`${id}-halo`}
          filterUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={width + 2 * PAD}
          height={height + 2 * PAD}
        >
          <feGaussianBlur stdDeviation={3} />
        </filter>
      </defs>
      <g ref={cometRef} opacity={0}>
        {STREAKS.map(({ share, strength, strokeWidth, isHalo }, index) => (
          <path
            key={share}
            ref={(element) => {
              streakRefs.current[index] = element;
            }}
            d={d}
            pathLength={1}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${share} ${1 - share}`}
            strokeDashoffset={share}
            opacity={strength}
            filter={isHalo ? `url(#${id}-halo)` : undefined}
          />
        ))}
      </g>
      <path
        ref={sealRef}
        d={d}
        pathLength={1}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray="1 0"
        opacity={0}
      />
    </svg>
  );
}

export function SignGuardRing(props: ISignGuardRingProps) {
  const reducedMotion = useReducedMotion();
  if (reducedMotion || props.width <= 0 || props.height <= 0) {
    return null;
  }
  return <SvgSignGuardRing {...props} />;
}
