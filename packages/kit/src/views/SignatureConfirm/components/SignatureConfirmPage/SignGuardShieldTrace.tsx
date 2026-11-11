import { useEffect, useId, useRef } from 'react';

import { SIGN_GUARD_LIGHT_SHOW_AFTER_MS } from './signGuardTiming';

// The phone's light on the shield (SignGuardShieldTrace.native) on desktop, the extension and the web, drawn with SVG
// dashes over the 20 pt ShieldOutline icon's 24 grid.
const SG_BLUE = '#25A2D8';
const SG_VIOLET = '#7E1BD3';
const SIZE = 20;
const SHIELD_EDGE =
  'M12 3.15L19.3 5.57Q19.977 5.8 19.977 6.51V11.94C19.977 14.42 18.98 16.19 17.484 17.603C16.043 18.968 14.14 20.004 12 21.04C9.86 20.004 7.957 18.968 6.516 17.603C5.02 16.19 4.023 14.42 4.023 11.94V6.51Q4.023 5.8 4.7 5.57Z';
const LAP_MS = 900;
const FADE_MS = 150;
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const COMET = [
  { share: 0.08, strength: 1 },
  { share: 0.2, strength: 0.55 },
  { share: 0.36, strength: 0.22 },
];

function cancelAll(animations: Animation[]) {
  animations.forEach((animation) => animation.cancel());
}

// The outline is a path of length 1, so a streak's dash is its share, and its offset is how far it starts behind the head:
// a lap of the head takes every offset down by 1. When the check ends, the light fades from wherever its own fade had got
// to.
export function SignGuardShieldTrace({ isTracing }: { isTracing: boolean }) {
  const id = `sign-guard-shield-${useId().replace(/[^\w-]/g, '')}`;
  const cometRef = useRef<SVGGElement>(null);
  const streakRefs = useRef<(SVGPathElement | null)[]>([]);
  const laps = useRef<Animation[]>([]);
  const fades = useRef<Animation[]>([]);
  const wasTracing = useRef(false);

  useEffect(() => {
    const comet = cometRef.current;
    if (!comet) {
      return;
    }
    if (isTracing) {
      wasTracing.current = true;
      cancelAll(laps.current);
      cancelAll(fades.current);
      laps.current = COMET.flatMap(({ share }, index) => {
        const lap = streakRefs.current[index]?.animate(
          [{ strokeDashoffset: share }, { strokeDashoffset: share - 1 }],
          { duration: LAP_MS, iterations: Infinity },
        );
        return lap ? [lap] : [];
      });
      fades.current = [
        comet.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: FADE_MS,
          delay: SIGN_GUARD_LIGHT_SHOW_AFTER_MS,
          easing: EASE_OUT,
          fill: 'forwards',
        }),
      ];
      return;
    }
    if (!wasTracing.current) {
      return;
    }
    wasTracing.current = false;
    laps.current.forEach((lap) => lap.pause());
    const opacity = Number(getComputedStyle(comet).opacity);
    cancelAll(fades.current);
    fades.current = [
      comet.animate([{ opacity }, { opacity: 0 }], {
        duration: FADE_MS,
        easing: EASE_OUT,
        fill: 'forwards',
      }),
    ];
  }, [isTracing]);

  useEffect(
    () => () => {
      cancelAll(laps.current);
      cancelAll(fades.current);
    },
    [],
  );

  return (
    <svg
      aria-hidden
      width={SIZE}
      height={SIZE}
      viewBox="0 0 24 24"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        pointerEvents: 'none',
      }}
    >
      <defs>
        <linearGradient
          id={`${id}-gradient`}
          gradientUnits="userSpaceOnUse"
          x1={4}
          y1={0}
          x2={20}
          y2={0}
        >
          <stop offset="0" stopColor={SG_BLUE} />
          <stop offset="1" stopColor={SG_VIOLET} />
        </linearGradient>
      </defs>
      <g ref={cometRef} opacity={0}>
        {COMET.map(({ share, strength }, index) => (
          <path
            key={share}
            ref={(element) => {
              streakRefs.current[index] = element;
            }}
            d={SHIELD_EDGE}
            pathLength={1}
            fill="none"
            stroke={`url(#${id}-gradient)`}
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={`${share} ${1 - share}`}
            strokeDashoffset={share}
            opacity={strength}
          />
        ))}
      </g>
    </svg>
  );
}
