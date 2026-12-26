// PROTO(unlock) — the mark, dev-only (12-25): OneKey keeping it shut. So it has the outline of the app's icon on the
// Mac, stands on both leaves where they meet, and goes with the lower one as it is. It is gray, as what is asked for is what
// one should look at first, with our 1 and o cut in. What material there is, is on the two things that have a job: the edge
// and the key.
import type { ReactNode } from 'react';

export const SIZE = 80;
// One pixel of the screen, in the drawing's own 100.
const PX = 100 / SIZE;
// The Mac icon's outline, measured off the app's own, and its key as large as there.
export const BODY =
  'M25 0H75C90.5 0 100 9.5 100 25V75C100 90.5 90.5 100 75 100H25C9.5 100 0 90.5 0 75V25C0 9.5 9.5 0 25 0Z';
const KEY_AT = 'translate(-5.5 -5.5) scale(3.977)';
const KEY = [
  'M15.2158 5.91748H11.3336L10.6526 7.97694H12.8088V12.315H15.2158V5.91748Z',
  'M18.3825 17.5652C18.3825 20.0104 16.4003 21.9926 13.9551 21.9926C11.5098 21.9926 9.52759 20.0104 9.52759 17.5652C9.52759 15.1199 11.5098 13.1377 13.9551 13.1377C16.4003 13.1377 18.3825 15.1199 18.3825 17.5652ZM16.3725 17.5652C16.3725 18.9003 15.2902 19.9826 13.9551 19.9826C12.6199 19.9826 11.5376 18.9003 11.5376 17.5652C11.5376 16.23 12.6199 15.1477 13.9551 15.1477C15.2902 15.1477 16.3725 16.23 16.3725 17.5652Z',
].join('');

const shade = (id: string) => (
  <linearGradient id={`unl-t-${id}`} x2="0" y2="1">
    <stop offset={0} stopColor={`var(--t-${id}-1)`} />
    <stop offset={1} stopColor={`var(--t-${id}-2)`} />
  </linearGradient>
);

export function Mark({ light }: { light: ReactNode }) {
  return (
    <>
      <span className="unl-seam" />
      <span className="unl-mark">
        <i />
        <svg viewBox="0 0 100 100" aria-hidden>
          <defs>
            {shade('edge')}
            {shade('face')}
            <clipPath id="unl-t-body">
              <path d={BODY} />
            </clipPath>
            <clipPath id="unl-t-key">
              <path d={KEY} clipRule="evenodd" transform={KEY_AT} />
            </clipPath>
            <filter
              id="unl-t-soft"
              x="-20%"
              y="-20%"
              width="140%"
              height="140%"
            >
              <feGaussianBlur stdDeviation={0.35 * PX} />
            </filter>
          </defs>
          <path d={BODY} fill="var(--t-flat)" />
          <path d={BODY} fill="url(#unl-t-face)" opacity={0.4} />
          {/* Light on the upper edge, shade under the lower one. */}
          <path
            d={BODY}
            clipPath="url(#unl-t-body)"
            fill="none"
            stroke="url(#unl-t-edge)"
            strokeWidth={1.8 * PX}
          />
          {light}
          <g opacity={0.8} transform={`translate(0 ${0.75 * PX})`}>
            <path
              d={KEY}
              fill="var(--t-lip)"
              fillRule="evenodd"
              transform={KEY_AT}
            />
          </g>
          <path
            d={KEY}
            fill="var(--t-key)"
            fillRule="evenodd"
            transform={KEY_AT}
          />
          <g clipPath="url(#unl-t-key)" opacity={0.8}>
            {/* What is above it, shading the inside. */}
            <g filter="url(#unl-t-soft)" transform={`translate(0 ${PX})`}>
              <path
                d={`M-9 -9H37V37H-9Z${KEY}`}
                fill="var(--t-cast)"
                fillRule="evenodd"
                transform={KEY_AT}
              />
            </g>
          </g>
        </svg>
      </span>
    </>
  );
}

export const MARK_CSS = `
.unl { --t-flat: #fff; --t-face-1: #fff; --t-face-2: #e4e4e4; --t-edge-1: #fff; --t-edge-2: #cfcfcf; --t-key: #9a9a9a; --t-lip: #fff; --t-cast: rgb(0 0 0 / 0.55); --t-gap: rgb(0 0 0 / 0.16); }
/* In the dark the shade stops well short of the tile's own color, or it eats the upper edge and the mark looks printed. */
.t_dark .unl { --t-flat: #373737; --t-face-1: #444; --t-face-2: #282828; --t-edge-1: #636363; --t-edge-2: #1c1c1c; --t-key: #a2a2a2; --t-lip: rgb(255 255 255 / 0.24); --t-cast: rgb(0 0 0 / 0.52); --t-gap: #000; }
.unl-mark { position: absolute; left: 50%; top: 0; width: ${SIZE}px; height: ${SIZE}px; translate: -50% -50%; }
.unl-mark svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
/* It lies on them. */
.unl-mark i { position: absolute; inset: 1px; border-radius: 26%; opacity: 0.8; box-shadow: 0 0.5px 1px rgb(0 0 0 / 0.22), 0 2px 4px rgb(0 0 0 / 0.1), 0 6px 14px -2px rgb(0 0 0 / 0.1); }
.t_dark .unl-mark i { box-shadow: 0 0.5px 1px rgb(0 0 0 / 0.8), 0 2px 5px rgb(0 0 0 / 0.45), 0 8px 18px -2px rgb(0 0 0 / 0.4); }
/* Where it holds the leaves together the gap is darkest: no light gets under it. */
.unl-seam { position: absolute; left: 50%; top: -0.5px; width: ${SIZE + 28}px; height: 0.5px; translate: -50% 0; background: linear-gradient(90deg, transparent, var(--t-gap) 14px, var(--t-gap) calc(100% - 14px), transparent); }
.unl[data-opening] .unl-seam { opacity: 0; transition: opacity 120ms ease-out; }
`;
