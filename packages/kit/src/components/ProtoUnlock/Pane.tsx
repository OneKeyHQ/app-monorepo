// PROTO(unlock) — what is behind the door, dev-only (12-25). There is a whole world behind it, and that is
// to be felt while it is locked; shown after, it only makes the opening longer. So the upper leaf is frosted glass: behind it is
// far air, at the hour it is, and the seam is its horizon. The lower one, with what is asked, stays solid. What is behind the
// glass is drawn here and is never the app: real balances are under it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { HAND } from './hand';
import { BODY, SIZE } from './Mark';

import type { IHour } from './hours';

// A line in the corner for what is out there, the way a Mac says hello when it is new: one line of one weight,
// joined, and one sees the pen go. The letters are ours (hand.ts). The first is how that world says good morning.
const MELT = 500;
export type IScene = { id: number; hour: IHour; isOver?: boolean };
// One hour melts into the next (for when it is locked from one into the other). The one that
// was there stays until the new one covers it.
export function useScenes(hour: IHour) {
  const [scenes, setScenes] = useState<IScene[]>([{ id: 0, hour }]);
  const last = scenes[scenes.length - 1];
  if (last.hour !== hour)
    setScenes([
      ...scenes.map((scene) => ({ ...scene, isOver: true })),
      { id: last.id + 1, hour },
    ]);
  useEffect(() => {
    if (last.id === 0) return undefined;
    const timer = setTimeout(
      () => setScenes((all) => all.filter(({ isOver }) => !isOver)),
      MELT + 100,
    );
    return () => clearTimeout(timer);
  }, [last.id]);
  return scenes;
}

const FARTHEST = Math.max(...Object.values(HAND).map(({ far }) => far));
// Of the letters: how high an x is, how thick the pen is (in the drawing's own hundredths of that), and how long the longest
// line takes to write.
const HIGH = 10;
const PEN = 14;
const PACE = 3200;
function Line({ scene }: { scene: IScene }) {
  const { hour, id, isOver } = scene;
  const { text, wide, far, strokes } = HAND[hour];
  const scale = HIGH / 100;
  return (
    <svg
      aria-hidden
      className="unl-words unl-at"
      data-hour={hour}
      data-over={isOver ? '' : undefined}
      data-next={id ? '' : undefined}
      data-words={text}
      viewBox={`${-PEN} ${-245 - PEN} ${wide + PEN * 2} ${370 + PEN * 2}`}
      width={(wide + PEN * 2) * scale}
      height={(370 + PEN * 2) * scale}
      strokeWidth={PEN}
      style={
        {
          // A short one takes less, but not as much less as it is shorter.
          '--g-pace': `${Math.round(PACE * (0.4 + (0.6 * far) / FARTHEST))}ms`,
        } as CSSProperties
      }
    >
      {strokes.map(({ d, from, span }) => (
        <path
          key={from}
          d={d}
          pathLength={1}
          style={{ '--from': from, '--span': span } as CSSProperties}
        />
      ))}
    </svg>
  );
}

type IScenes = { scenes: IScene[] };
export const Words = ({ scenes }: IScenes) =>
  scenes.map((scene) => <Line key={scene.id} scene={scene} />);

export const Ground = ({ scenes }: IScenes) =>
  scenes.map(({ id, hour, isOver }) => (
    <i
      key={id}
      className="unl-ground unl-at"
      data-hour={hour}
      data-over={isOver ? '' : undefined}
      data-next={id ? '' : undefined}
    />
  ));

// The mark stands on the horizon, so it is in that light as well: its upper edge takes the color of the air,
// and its face a little of it, gone before the middle. The key is not lit: it stays gray.
export const Caught = ({ scenes }: IScenes) =>
  scenes.map(({ id, hour, isOver }) => (
    <g
      key={id}
      className="unl-caught unl-at"
      data-hour={hour}
      data-over={isOver ? '' : undefined}
      data-next={id ? '' : undefined}
    >
      {['face', 'edge'].map((part) => (
        <linearGradient key={part} id={`unl-c-${part}-${id}`} x2="0" y2="1">
          {[1, 0.55, 0.22, 0.05, 0].map((much, step) => (
            <stop
              key={much}
              offset={step * (part === 'face' ? 0.14 : 0.1)}
              className={`unl-c-${part}`}
              stopOpacity={much}
            />
          ))}
        </linearGradient>
      ))}
      <path
        d={BODY}
        fill={`url(#unl-c-face-${id})`}
        className="unl-c-on-face"
      />
      <path
        d={BODY}
        clipPath="url(#unl-t-body)"
        fill="none"
        stroke={`url(#unl-c-edge-${id})`}
        strokeWidth={180 / SIZE}
        className="unl-c-on-edge"
      />
    </g>
  ));

function Air({ scene: { id, hour } }: { scene: IScene }) {
  const ref = useRef<HTMLDivElement>(null);
  // The clouds stay where they are: it is the light on them that changes.
  useLayoutEffect(() => {
    const before = ref.current?.previousElementSibling;
    if (!before) return;
    for (const name of ['.unl-pane-far', '.unl-pane-near']) {
      const [from] = before.querySelector(name)?.getAnimations() ?? [];
      const [to] = ref.current?.querySelector(name)?.getAnimations() ?? [];
      if (from && to) {
        to.playbackRate = from.playbackRate;
        to.currentTime = from.currentTime;
      }
    }
  }, []);
  return (
    <div
      ref={ref}
      className="unl-air unl-at"
      data-hour={hour}
      data-next={id ? '' : undefined}
    >
      <b className="unl-pane-sun" />
      <b className="unl-pane-far" />
      <b className="unl-pane-near" />
    </div>
  );
}

// While one types the wind drops: what is asked has the attention then. It drops and comes up again, it does not jump.
const CALM = 1 / 3;
const DROPS = 900;
export function Pane({ scenes }: IScenes) {
  const ref = useRef<HTMLDivElement>(null);
  // It may be locked for hours: nothing moves unless one is looking at it.
  useEffect(() => {
    const rest = () =>
      ref.current?.toggleAttribute('data-rest', !document.hasFocus());
    rest();
    globalThis.addEventListener('focus', rest);
    globalThis.addEventListener('blur', rest);
    return () => {
      globalThis.removeEventListener('focus', rest);
      globalThis.removeEventListener('blur', rest);
    };
  }, []);
  useEffect(() => {
    const lock = ref.current?.closest('.unl');
    let rate = 1;
    let to = 1;
    let frame = 0;
    const drop = (from: number, start: number) => (now: number) => {
      const done = Math.min(1, Math.max(0, (now - start) / DROPS));
      rate = from + (to - from) * done;
      ref.current
        ?.querySelectorAll('.unl-pane-far, .unl-pane-near')
        .forEach((layer) =>
          layer
            .getAnimations()
            .forEach((animation) => animation.updatePlaybackRate(rate)),
        );
      if (done < 1) frame = requestAnimationFrame(drop(from, start));
    };
    const heed = () => {
      const isTyped = [...(lock?.querySelectorAll('input') ?? [])].some(
        ({ value }) => value,
      );
      const next = isTyped ? CALM : 1;
      if (next === to) return;
      to = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(drop(rate, performance.now()));
    };
    heed();
    lock?.addEventListener('input', heed);
    return () => {
      cancelAnimationFrame(frame);
      lock?.removeEventListener('input', heed);
    };
  }, []);
  return (
    <div ref={ref} className="unl-pane">
      {scenes.map((scene) => (
        <Air key={scene.id} scene={scene} />
      ))}
    </div>
  );
}

// One stretch of sky is one and a half windows long and follows on itself, so the wind can blow the one way for good.
const STRETCH = 1.5;
type IWash = [w: number, h: number, x: number, y: number, a: number];
const washes = (...all: IWash[]) =>
  all
    .flatMap(([w, h, x, y, a]) =>
      [-100, 0, 100]
        .map((by) => x + by)
        // The part of one that is over the end is at the start as well.
        .filter((at) => at + w > 0 && at - w < 100)
        .map(
          (at) =>
            `radial-gradient(${w}% ${h}% at ${at}% ${y}%, rgb(var(--c) / ${a}), rgb(var(--c) / ${(a * 0.62).toFixed(3)}) 38%, rgb(var(--c) / ${(a * 0.2).toFixed(3)}) 72%, transparent)`,
        ),
    )
    .join(', ');

export const PANE_CSS = `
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
