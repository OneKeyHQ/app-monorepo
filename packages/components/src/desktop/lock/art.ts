// The picture on the lock screen: a door of two leaves that meet across the window. The upper one is frosted glass and lets
// the air through at the hour it is; the lower one is solid, and the mark stands on the seam and goes with it. What is behind
// the glass is drawn here and is never the app: real balances are under it.
// Its colors, material and drawing are the picture's own, so they are here and not in tokens.ts. Strings only, no React: the
// window's preload paints the door from the same ones before the app is there (firstFrame.ts).
import type { IHour } from './hours';

// How long one hour takes to melt into the next.
export const MELT = 500;

// The mark: the outline of the app's icon on the Mac, gray, as what is asked for is what one should look at first, with our
// 1 and o cut in. What material there is, is on the two things that have a job: the edge and the key.
export const MARK_SIZE = 80;
// One pixel of the screen, in the drawing's own 100.
const PX = 100 / MARK_SIZE;
// The icon's outline, and its key as large as there.
const BODY =
  'M25 0H75C90.5 0 100 9.5 100 25V75C100 90.5 90.5 100 75 100H25C9.5 100 0 90.5 0 75V25C0 9.5 9.5 0 25 0Z';
const KEY_AT = 'translate(-5.5 -5.5) scale(3.977)';
const KEY = [
  'M15.2158 5.91748H11.3336L10.6526 7.97694H12.8088V12.315H15.2158V5.91748Z',
  'M18.3825 17.5652C18.3825 20.0104 16.4003 21.9926 13.9551 21.9926C11.5098 21.9926 9.52759 20.0104 9.52759 17.5652C9.52759 15.1199 11.5098 13.1377 13.9551 13.1377C16.4003 13.1377 18.3825 15.1199 18.3825 17.5652ZM16.3725 17.5652C16.3725 18.9003 15.2902 19.9826 13.9551 19.9826C12.6199 19.9826 11.5376 18.9003 11.5376 17.5652C11.5376 16.23 12.6199 15.1477 13.9551 15.1477C15.2902 15.1477 16.3725 16.23 16.3725 17.5652Z',
].join('');

const shade = (id: string) =>
  `<linearGradient id="unl-t-${id}" x2="0" y2="1"><stop offset="0" stop-color="var(--t-${id}-1)"></stop><stop offset="1" stop-color="var(--t-${id}-2)"></stop></linearGradient>`;
// Light on the upper edge, shade under the lower one.
export const MARK_FACE = `<defs>${shade('edge')}${shade('face')}<clipPath id="unl-t-body"><path d="${BODY}"></path></clipPath><clipPath id="unl-t-key"><path d="${KEY}" clip-rule="evenodd" transform="${KEY_AT}"></path></clipPath><filter id="unl-t-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${0.35 * PX}"></feGaussianBlur></filter></defs><path d="${BODY}" fill="var(--t-flat)"></path><path d="${BODY}" fill="url(#unl-t-face)" opacity="0.4"></path><path d="${BODY}" clip-path="url(#unl-t-body)" fill="none" stroke="url(#unl-t-edge)" stroke-width="${1.8 * PX}"></path>`;
// The last of it is what is above the key, shading its inside.
export const MARK_KEY = `<g opacity="0.8" transform="translate(0 ${0.75 * PX})"><path d="${KEY}" fill="var(--t-lip)" fill-rule="evenodd" transform="${KEY_AT}"></path></g><path d="${KEY}" fill="var(--t-key)" fill-rule="evenodd" transform="${KEY_AT}"></path><g clip-path="url(#unl-t-key)" opacity="0.8"><g filter="url(#unl-t-soft)" transform="translate(0 ${PX})"><path d="M-9 -9H37V37H-9Z${KEY}" fill="var(--t-cast)" fill-rule="evenodd" transform="${KEY_AT}"></path></g></g>`;

// The mark stands on the horizon, so it is in that light as well: its upper edge takes the color of the air, and its face a
// little of it, gone before the middle. The key is not lit: it stays gray.
const falling = (part: 'face' | 'edge', id: number) =>
  `<linearGradient id="unl-c-${part}-${id}" x2="0" y2="1">${[
    1, 0.55, 0.22, 0.05, 0,
  ]
    .map(
      (much, step) =>
        `<stop offset="${step * (part === 'face' ? 0.14 : 0.1)}" class="unl-c-${part}" stop-opacity="${much}"></stop>`,
    )
    .join('')}</linearGradient>`;
export const markLight = (id: number) =>
  `${falling('face', id)}${falling('edge', id)}<path d="${BODY}" fill="url(#unl-c-face-${id})" class="unl-c-on-face"></path><path d="${BODY}" clip-path="url(#unl-t-body)" fill="none" stroke="url(#unl-c-edge-${id})" stroke-width="${1.8 * PX}" class="unl-c-on-edge"></path>`;

export const AIR =
  '<b class="unl-pane-sun"></b><b class="unl-pane-far"></b><b class="unl-pane-near"></b>';

const LEAVES_CSS = `
/* The wall: two greys a step apart. */
.unl { --unl-wall: #f8f8f8; --unl-wall-2: #f1f1f1; }
.t_dark .unl { --unl-wall: #1a1a1a; --unl-wall-2: #242424; }
/* The leaves. */
.unl-leaf { position: absolute; left: 0; right: 0; will-change: transform; transition: transform var(--ws-ms-lock-open) var(--ws-ease-lock); }
.unl-upper { top: 0; height: 40%; background: var(--unl-wall-2); }
.unl-lower { top: 40%; bottom: 0; background: var(--unl-wall); }
/* Where they meet: not a line between two flat colors. The one with the mark is
   in front, its edge is clean, and its shade falls on the other: 1px of it close, and gone in seven. */
.unl-upper::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 9px; pointer-events: none; background: linear-gradient(to top, rgb(0 0 0 / 0.086), rgb(0 0 0 / 0.07) 1px, rgb(0 0 0 / 0.028) 1px, rgb(0 0 0 / 0.02) 2px, rgb(0 0 0 / 0.009) 3px, rgb(0 0 0 / 0.004) 5px, transparent 7px); }
.t_dark .unl-upper::after { background: linear-gradient(to top, rgb(0 0 0 / 0.62), rgb(0 0 0 / 0.54) 1px, rgb(0 0 0 / 0.26) 1px, rgb(0 0 0 / 0.19) 2px, rgb(0 0 0 / 0.1) 3.5px, rgb(0 0 0 / 0.04) 6px, transparent 9px); }
.t_dark .unl-lower { box-shadow: inset 0 0.5px rgb(255 255 255 / 0.07); }
/* It is the other one's: as that leaves, so does it. */
.unl[data-opening] .unl-upper::after { opacity: 0; transition: opacity 160ms ease-out; }
.unl[data-opening] .unl-upper { transform: translateY(-101%); }
.unl[data-opening] .unl-lower { transform: translateY(calc(100% + 80px)); }
/* They are nearer than the page, and it is in their shade until they have gone. */
.unl[data-opening] .unl-leaf { box-shadow: 0 0 70px rgb(0 0 0 / 0.07); }

@media (prefers-reduced-motion: reduce) {
  .unl-leaf { transition: opacity var(--ws-ms-lock-open-still) ease-out; }
  .unl[data-opening] .unl-leaf { transform: none; opacity: 0; }
}
`;

const MARK_CSS = `
.unl { --t-flat: #fff; --t-face-1: #fff; --t-face-2: #e4e4e4; --t-edge-1: #fff; --t-edge-2: #cfcfcf; --t-key: #9a9a9a; --t-lip: #fff; --t-cast: rgb(0 0 0 / 0.55); --t-gap: rgb(0 0 0 / 0.16); }
/* In the dark the shade stops well short of the tile's own color, or it eats the upper edge and the mark looks printed. */
.t_dark .unl { --t-flat: #373737; --t-face-1: #444; --t-face-2: #282828; --t-edge-1: #636363; --t-edge-2: #1c1c1c; --t-key: #a2a2a2; --t-lip: rgb(255 255 255 / 0.24); --t-cast: rgb(0 0 0 / 0.52); --t-gap: #000; }
.unl-mark { position: absolute; left: 50%; top: 0; width: ${MARK_SIZE}px; height: ${MARK_SIZE}px; translate: -50% -50%; }
.unl-mark svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
/* It lies on them. */
.unl-mark i { position: absolute; inset: 1px; border-radius: 26%; opacity: 0.8; box-shadow: 0 0.5px 1px rgb(0 0 0 / 0.22), 0 2px 4px rgb(0 0 0 / 0.1), 0 6px 14px -2px rgb(0 0 0 / 0.1); }
.t_dark .unl-mark i { box-shadow: 0 0.5px 1px rgb(0 0 0 / 0.8), 0 2px 5px rgb(0 0 0 / 0.45), 0 8px 18px -2px rgb(0 0 0 / 0.4); }
/* Where it holds the leaves together the gap is darkest: no light gets under it. */
.unl-seam { position: absolute; left: 50%; top: -0.5px; width: ${MARK_SIZE + 28}px; height: 0.5px; translate: -50% 0; background: linear-gradient(90deg, transparent, var(--t-gap) 14px, var(--t-gap) calc(100% - 14px), transparent); }
.unl[data-opening] .unl-seam { opacity: 0; transition: opacity 120ms ease-out; }
`;

const at = (hour: IHour) => `.unl-at[data-hour="${hour}"]`;
// --a1 to --a4 is the air from the top down to the line; --sun its light, how much of it and where; --c what the clouds take
// of it. Through a pale glass a dark sky goes gray: there the night is indigo.
const HOURS_CSS = `
${at('dawn')} { --a1: #a9c4e4; --a2: #cfdaec; --a3: #f1dcd9; --a4: #fdeadb; --sun: 255 233 196; --lit: 1; --x: 24%; --y: 86%; --c: 255 244 236; }
${at('day')} { --a1: #6faae4; --a2: #a3cbf1; --a3: #d3e8f9; --a4: #eef7fd; --sun: 255 255 255; --lit: 0.8; --x: 66%; --y: 30%; --c: 255 255 255; }
${at('dusk')} { --a1: #6b7fb8; --a2: #a99cc6; --a3: #ecb6a6; --a4: #ffd3a6; --sun: 255 220 164; --lit: 1; --x: 77%; --y: 84%; --c: 255 206 186; }
${at('night')} { --a1: #3f51a0; --a2: #6a7cc4; --a3: #a3b0e0; --a4: #ccd4f0; --sun: 246 247 255; --lit: 0.85; --x: 71%; --y: 34%; --c: 196 206 240; }
.t_dark ${at('dawn')} { --a1: #141d33; --a2: #2d3652; --a3: #6d5663; --a4: #b98773; --sun: 240 190 150; --lit: 0.72; --c: 196 140 120; }
.t_dark ${at('day')} { --a1: #122b45; --a2: #254c6b; --a3: #4f7c97; --a4: #82a8b9; --sun: 206 230 238; --lit: 0.5; --c: 132 172 194; }
.t_dark ${at('dusk')} { --a1: #131730; --a2: #332c4e; --a3: #7f4c4f; --a4: #cf8759; --sun: 246 178 112; --lit: 0.72; --c: 190 108 88; }
.t_dark ${at('night')} { --a1: #070b1c; --a2: #111a38; --a3: #223158; --a4: #40527e; --sun: 186 200 236; --lit: 0.5; --c: 64 84 132; }
`;

// One stretch of sky is one and a half windows long and follows on itself, so the wind can blow the one way for good.
const STRETCH = 1.5;
type IWash = [w: number, h: number, x: number, y: number, a: number];
const washes = (...all: IWash[]) =>
  all
    .flatMap(([w, h, x, y, a]) =>
      [-100, 0, 100]
        .map((by) => x + by)
        // The part of one that is over the end is at the start as well.
        .filter((left) => left + w > 0 && left - w < 100)
        .map(
          (left) =>
            `radial-gradient(${w}% ${h}% at ${left}% ${y}%, rgb(var(--c) / ${a}), rgb(var(--c) / ${(a * 0.62).toFixed(3)}) 38%, rgb(var(--c) / ${(a * 0.2).toFixed(3)}) 72%, transparent)`,
        ),
    )
    .join(', ');

const PANE_CSS = `
/* How much of what is behind the glass comes through, and how much of its light the ground takes. */
.unl { --g-sky: 0.45; --g-fall: 0.5; }
.unl-pane { position: absolute; inset: 0; overflow: hidden; pointer-events: none; opacity: var(--g-sky); }
/* Each hour is whole and opaque behind the glass, so the new one coming up over the old is a dissolve and nothing else. */
.unl-air { position: absolute; inset: 0; background: linear-gradient(var(--a1), var(--a2) 48%, var(--a3) 84%, var(--a4)); }
.unl-air[data-next] { animation: unl-g-melt ${MELT}ms linear both; }
.unl-ground, .unl-caught, .unl-words { transition: opacity ${MELT}ms linear; }
.unl-ground[data-over], .unl-caught[data-over], .unl .unl-words[data-over] { opacity: 0; }
/* These can be sent away before they have come, so they turn round from where they are. */
@starting-style { .unl-ground[data-next], .unl-caught[data-next] { opacity: 0; } }
@keyframes unl-g-melt { from { opacity: 0; } }
.unl-pane b { position: absolute; }
.unl-pane-sun { left: var(--x); top: var(--y); width: 760px; height: 760px; margin: -380px; background: radial-gradient(closest-side, rgb(var(--sun) / calc(var(--lit) * 0.920)) 0%, rgb(var(--sun) / calc(var(--lit) * 0.782)) 8%, rgb(var(--sun) / calc(var(--lit) * 0.522)) 16%, rgb(var(--sun) / calc(var(--lit) * 0.299)) 26%, rgb(var(--sun) / calc(var(--lit) * 0.163)) 38%, rgb(var(--sun) / calc(var(--lit) * 0.068)) 52%, rgb(var(--sun) / calc(var(--lit) * 0.018)) 68%, rgb(var(--sun) / calc(var(--lit) * 0.003)) 84%, transparent); }
/* The clouds are washes with no edge to them, and stay that: given a shape they were seen to move, but were no longer that sky,
   and it was too much. Of a window of 1200 the near ones go 20 a second and the far ones 12. The wind never
   turns, and is on its way from the first frame. */
.unl-pane-far, .unl-pane-near { inset: 0 auto 0 0; width: ${STRETCH * 200}%; background-size: 50% 100%; will-change: transform; animation: unl-g-drift 150s linear infinite; }
.unl-pane-far { background-image: ${washes([23.2, 15, 14, 58, 0.42], [18.56, 11, 38.75, 72, 0.4], [15.47, 9, 58.85, 52, 0.34], [18, 12, 85, 64, 0.36])}; }
.unl-pane-near { animation-duration: 90s; background-image: ${washes([29.39, 22, 7.81, 34, 0.4], [26.29, 18, 38.75, 20, 0.34], [23.2, 20, 69.68, 84, 0.36])}; }
@keyframes unl-g-drift { from { transform: translateX(-50%); } to { transform: translateX(0); } }
.unl-pane[data-rest] b { animation-play-state: paused; }
/* The glass itself: a grain that catches the light. */
/* cspell:disable-next-line */
.unl-upper::before { content: ''; position: absolute; inset: 0; z-index: 1; pointer-events: none; opacity: 0.075; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E"); }

/* The ground is solid, but it is under that sky: a little of its light falls on it, most below the sun, and has gone before
   what is asked. */
/* Of the color the air has at the line, and under a low sun of the sun's. */
.unl-ground, .unl-caught { --g-ground: var(--a4); --g-pool: var(--a4); }
:is(.unl-ground, .unl-caught):is([data-hour="dawn"], [data-hour="dusk"]) { --g-pool: color-mix(in srgb, rgb(var(--sun)) 55%, var(--a4)); }
:is(.unl-ground, .unl-caught)[data-hour="day"] { --g-ground: color-mix(in srgb, var(--a3) 60%, var(--a4)); --g-pool: var(--g-ground); }
.unl-ground { position: absolute; inset: 0 0 auto; height: 96px; pointer-events: none; background: radial-gradient(26% 100% at var(--x) 0, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.55)) 0%, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.418)) 14%, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.275)) 30%, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.149)) 48%, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.061)) 66%, rgb(from var(--g-pool) r g b / calc(var(--g-fall) * 0.017)) 84%, transparent), linear-gradient(rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.5)) 0%, rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.38)) 14%, rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.25)) 30%, rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.135)) 48%, rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.055)) 66%, rgb(from var(--g-ground) r g b / calc(var(--g-fall) * 0.015)) 84%, transparent) 0 0 / 100% 72px no-repeat; }

.unl-c-face { stop-color: var(--g-ground); }
.unl-c-edge { stop-color: var(--g-pool); }
.unl-c-on-face { opacity: calc(var(--g-fall) * 0.4); }
/* On white it is a shade and not a light, so there is less of it. */
.unl-c-on-edge { opacity: calc(var(--g-fall) * 0.7); }
.t_dark .unl-c-on-edge { opacity: calc(var(--g-fall) * 1.1); }

/* On the glass, not behind it: it is as sharp as the lock, in the darkest color of the air it is about. */
@property --w { syntax: '<number>'; inherits: true; initial-value: 1; }
/* On Windows and Linux the window's own buttons are in that corner, so it goes under them. */
.unl-words { position: absolute; z-index: 2; top: max(24px, env(titlebar-area-height, 0px) + 12px); right: 32px; overflow: visible; pointer-events: none; fill: none; stroke: color-mix(in oklch, var(--a1) 40%, #20285c); stroke-linecap: round; stroke-linejoin: round; }
.t_dark .unl-words { stroke: color-mix(in oklch, var(--a4) 45%, #fff); opacity: 0.85; }
/* --w is how far the pen has come, for all of it at once: so it starts and ends gently and never stops at a letter. */
.unl-words path { --on: calc((var(--w) - var(--from)) / var(--span)); stroke-dasharray: 1 2; stroke-dashoffset: calc(1 - clamp(0, var(--on), 1)); opacity: clamp(0, var(--on) * 9999, 1); }
.unl-words { animation: unl-g-write var(--g-pace) cubic-bezier(0.42, 0.08, 0.38, 1) 350ms both; }
/* The pen waits until the one before has gone. */
.unl-words[data-next] { animation-delay: ${MELT}ms; }
/* Unlocked before it is done, it goes as far as it is: the leaves have the frames to themselves. */
.unl[data-opening] .unl-words { animation-play-state: paused; }
@keyframes unl-g-write { from { --w: 0; } to { --w: 1; } }

@media (prefers-reduced-motion: reduce) { .unl-pane b, .unl-words, .unl-words[data-next] { animation: none; } }
`;

export const ART_CSS = LEAVES_CSS + MARK_CSS + HOURS_CSS + PANE_CSS;
