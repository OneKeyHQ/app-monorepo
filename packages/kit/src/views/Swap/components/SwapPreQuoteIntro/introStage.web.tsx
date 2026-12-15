// The animated stage of the pre-quote intro cards: an SVG drawn by a frame
// loop, with a clock that plays the demo once or eases to a pinned moment
// while a step or a part of it is pointed at.
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { SizableText, YStack, useTheme } from '@onekeyhq/components';

const JUMP_MS = 1600;
const DIP_OUT_MS = 150;
const DIP_IN_MS = 260;
const DISSOLVE_MS = 300;
const STILL_ATTR = 'data-stage-still';

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const progress = (t: number, start: number, duration: number) =>
  clamp01((t - start) / duration);
export const blend = (from: number, to: number, v: number) =>
  from + (to - from) * v;
export const easeOutCubic = (v: number) => 1 - (1 - v) ** 3;
export const easeInOutCubic = (v: number) =>
  v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2;
// Up and back down, with a soft tail: a swell for something that just landed.
export const swell = (v: number) =>
  v <= 0 || v >= 1 ? 0 : Math.sin(Math.PI * v) * (1 - v);
export const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
const fmtOpacity = (n: number) => clamp01(n).toFixed(3);

// ---------------------------------------------------------------------------
// The frame loop writes straight to the SVG; each value is written only when
// it changes. React never sets these attributes, so the two do not collide.

const written = new WeakMap<Element, Map<string, string>>();
// Values actually written, so the loop can tell a frame that changed nothing.
let writeCount = 0;

function cacheOf(el: Element) {
  let cache = written.get(el);
  if (!cache) {
    cache = new Map();
    written.set(el, cache);
  }
  return cache;
}

export function writeAttr(
  el: Element | null | undefined,
  name: string,
  value: string,
) {
  if (!el) {
    return;
  }
  const cache = cacheOf(el);
  if (cache.get(`a:${name}`) === value) {
    return;
  }
  cache.set(`a:${name}`, value);
  el.setAttribute(name, value);
  writeCount += 1;
}

export function writeStyle(
  el: HTMLElement | SVGElement | null | undefined,
  prop: string,
  value: string,
) {
  if (!el) {
    return;
  }
  const cache = cacheOf(el);
  if (cache.get(`s:${prop}`) === value) {
    return;
  }
  cache.set(`s:${prop}`, value);
  el.style.setProperty(prop, value);
  writeCount += 1;
}

// SVG takes opacity as an attribute; the HTML notes over the stage need it
// as a style.
export const writeOpacity = (el: Element | null | undefined, value: number) => {
  if (el instanceof HTMLElement) {
    writeStyle(el, 'opacity', fmtOpacity(value));
  } else {
    writeAttr(el, 'opacity', fmtOpacity(value));
  }
};

export const writeAt = (
  el: Element | null | undefined,
  x: number,
  y: number,
  scale = 1,
) =>
  writeAttr(
    el,
    'transform',
    scale === 1
      ? `translate(${fmt(x)} ${fmt(y)})`
      : `translate(${fmt(x)} ${fmt(y)}) scale(${fmt(scale)})`,
  );

// The SVG takes plain colors. The card has a fill of its own, so the stage
// panel takes the page color to stand out from it.
export function useStageColors() {
  const theme = useTheme();
  return useMemo(
    () => ({
      bg: String(theme.bg.get()),
      panel: String(theme.bgApp.get()),
      line: String(theme.neutral5.get()),
      lineStrong: String(theme.neutral8.get()),
      text: String(theme.text.get()),
      iconMuted: String(theme.iconDisabled.get()),
      success: String(theme.iconSuccess.get()),
      onSuccess: String(theme.textOnColor.get()),
      caution: String(theme.iconCaution.get()),
    }),
    [theme],
  );
}

export type IStageColors = ReturnType<typeof useStageColors>;

export function useStageWidth() {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!host) {
      return undefined;
    }
    const update = () =>
      setWidth(Math.round(host.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [host]);
  return { host, setHost, width };
}

// ---------------------------------------------------------------------------
// Clock: plays the demo once and rests on its last moment. While something is
// pointed at it eases to a pinned moment, and back to the rest afterwards.
// Far moves cut straight to the moment instead of racing through, and a still
// of the old one fades out over the stage, so it never goes blank.

// Why the stage is fading out: to play the demo again from its start, or,
// when pointed at during that, to go to a pinned moment instead.
type IJumpKind = 'pin' | 'replay';

export interface IStageClock {
  t: number;
  dip: number;
  dipPhase: 'none' | 'out' | 'in';
  dipStart: number;
  dipTarget: number;
  jumpKind: IJumpKind;
  last: number;
  phase: number;
  // Whether the demo is still on its one run.
  playing: boolean;
  // The replay count the clock has caught up with.
  replay: number;
  // Values that ease toward their goals, e.g. how lit a mark is.
  amounts: Record<string, number>;
}

function createClock(): IStageClock {
  return {
    t: 0,
    dip: 1,
    dipPhase: 'none',
    dipStart: 0,
    dipTarget: 0,
    jumpKind: 'pin',
    last: 0,
    phase: -1,
    playing: true,
    replay: 0,
    amounts: {},
  };
}

function beginJump(
  clock: IStageClock,
  target: number,
  now: number,
  kind: IJumpKind,
) {
  clock.dipPhase = 'out';
  clock.dipStart = now;
  clock.dipTarget = target;
  clock.jumpKind = kind;
}

interface IClockInput {
  pinTarget: number | undefined;
  // The last moment of the run, where the demo rests.
  restT: number;
  reduced: boolean;
  // Goes up by one to play the demo again from its start.
  replay: number;
  goals: Record<string, number>;
}

// Eases toward a moment close by. A far one it cuts to, and says so.
function easeTo(clock: IStageClock, target: number, dt: number) {
  const diff = target - clock.t;
  if (Math.abs(diff) > JUMP_MS) {
    clock.t = target;
    return true;
  }
  clock.t += diff * (1 - Math.exp(-dt / 130));
  return false;
}

// Moves the clock on by a frame. Returns whether it cut to a far moment, for
// the stage to cover the cut.
function stepClock(
  clock: IStageClock,
  now: number,
  { pinTarget, restT, reduced, replay, goals }: IClockInput,
): boolean {
  const dt = clock.last ? Math.min(64, now - clock.last) : 16;
  clock.last = now;
  const follow = reduced ? 1 : 1 - Math.exp(-dt / 110);
  Object.entries(goals).forEach(([key, goal]) => {
    const current = clock.amounts[key] ?? goal;
    clock.amounts[key] = current + (goal - current) * follow;
  });
  if (replay !== clock.replay) {
    clock.replay = replay;
    clock.playing = !reduced;
    if (!reduced) {
      beginJump(clock, 0, now, 'replay');
      return false;
    }
  }
  if (clock.dipPhase === 'out') {
    if (clock.jumpKind === 'pin' && pinTarget === undefined) {
      // Let go before the jump: fade back in without moving.
      clock.dipPhase = 'in';
      clock.dipStart = now - clock.dip * DIP_IN_MS;
      return false;
    }
    if (pinTarget !== undefined) {
      clock.dipTarget = pinTarget;
      clock.jumpKind = 'pin';
    }
    const p = clamp01((now - clock.dipStart) / DIP_OUT_MS);
    clock.dip = 1 - easeInOutCubic(p);
    if (p >= 1) {
      clock.t = clock.dipTarget;
      if (clock.jumpKind === 'replay') {
        // The run fades itself in from its start.
        clock.dipPhase = 'none';
        clock.dip = 1;
      } else {
        clock.dipPhase = 'in';
        clock.dipStart = now;
      }
    }
    return false;
  }
  if (clock.dipPhase === 'in') {
    const p = clamp01((now - clock.dipStart) / DIP_IN_MS);
    clock.dip = easeInOutCubic(p);
    if (p >= 1) {
      clock.dipPhase = 'none';
      clock.dip = 1;
    }
    return false;
  }
  if (pinTarget !== undefined) {
    if (reduced) {
      clock.t = pinTarget;
      return false;
    }
    return easeTo(clock, pinTarget, dt);
  }
  if (reduced) {
    clock.t = restT;
    return false;
  }
  if (clock.playing) {
    // A pin met on the run hands back where it left the clock, and the run
    // goes on from there.
    clock.t = Math.min(restT, clock.t + dt);
    if (clock.t >= restT) {
      clock.playing = false;
    }
    return false;
  }
  return easeTo(clock, restT, dt);
}

// ---------------------------------------------------------------------------
// Stills: when the clock cuts, a copy of the stage as it was is laid over it
// and fades out, so the old moment dissolves into the new one.

interface IStageStill {
  el: HTMLElement;
  start: number;
}

let stillCount = 0;

function addStill(host: HTMLElement, stills: IStageStill[], now: number) {
  const still = host.cloneNode(true) as HTMLElement;
  // The stills already over the stage fade on their own.
  still.querySelectorAll(`[${STILL_ATTR}]`).forEach((node) => node.remove());
  // Its own ids, so its clip paths stay as they were rather than follow the
  // live stage's.
  stillCount += 1;
  const renamed = new Map<string, string>();
  still.querySelectorAll('[id]').forEach((node) => {
    const id = `${node.id}-still${stillCount}`;
    renamed.set(node.id, id);
    node.setAttribute('id', id);
  });
  [still, ...Array.from(still.querySelectorAll('*'))].forEach((node) => {
    node.removeAttribute('data-testid');
    Array.from(node.attributes)
      .filter((attr) => attr.value.includes('url(#'))
      .forEach((attr) => {
        node.setAttribute(
          attr.name,
          attr.value.replace(
            /url\(#([^)]+)\)/g,
            (_ref, id: string) => `url(#${renamed.get(id) ?? id})`,
          ),
        );
      });
  });
  still.setAttribute(STILL_ATTR, '');
  still.setAttribute('aria-hidden', 'true');
  still.setAttribute('inert', '');
  still.style.setProperty('position', 'absolute');
  still.style.setProperty('left', '0px');
  still.style.setProperty('top', '0px');
  still.style.setProperty('width', '100%');
  still.style.setProperty('height', '100%');
  still.style.setProperty('pointer-events', 'none');
  // Under the stills already fading, which show older moments.
  host.insertBefore(still, stills[stills.length - 1]?.el ?? null);
  stills.push({ el: still, start: now });
}

function fadeStills(stills: IStageStill[], now: number) {
  const done = stills.filter((still) => {
    const p = clamp01((now - still.start) / DISSOLVE_MS);
    still.el.style.setProperty('opacity', fmtOpacity(1 - easeInOutCubic(p)));
    return p >= 1;
  });
  done.forEach((still) => {
    still.el.remove();
    stills.splice(stills.indexOf(still), 1);
  });
}

interface IStageInput<TScene> extends IClockInput {
  scene: TScene | undefined;
  // The stage's element, copied for the stills.
  host: HTMLElement | null;
  onPhase: (phase: number) => void;
}

// Frames in a row that change nothing before the loop stops asking for more.
// Every render of the stage (a hover, a replay, a resize) starts it again, so
// a stage at rest takes no frames.
const IDLE_FRAMES = 30;

// Runs the clock every frame and hands it to draw, which writes the SVG and
// returns which caption the moment belongs to.
export function useStageLoop<TScene>(
  input: IStageInput<TScene>,
  draw: (scene: TScene, clock: IStageClock) => number,
) {
  const [clock] = useState(createClock);
  const [live] = useState<{
    current?: IStageInput<TScene>;
    wake?: () => void;
  }>(() => ({}));
  useEffect(() => {
    live.current = input;
    live.wake?.();
  }, [live, input]);
  useEffect(() => {
    let frame = 0;
    let idleFrames = 0;
    const stills: IStageStill[] = [];
    const tick = (now: number) => {
      frame = 0;
      const current = live.current;
      if (!current?.scene) {
        return;
      }
      const writesBefore = writeCount;
      const cut = stepClock(clock, now, current);
      // Copied before the draw, while the stage still shows the old moment.
      if (cut && current.host) {
        addStill(current.host, stills, now);
      }
      const phase = draw(current.scene, clock);
      fadeStills(stills, now);
      if (phase !== clock.phase) {
        clock.phase = phase;
        current.onPhase(phase);
      }
      // The run, or an ease that has yet to arrive, moves the clock on even
      // through moments that look the same.
      const running =
        clock.playing && !current.reduced && current.pinTarget === undefined;
      const arrived =
        Math.abs((current.pinTarget ?? current.restT) - clock.t) < 0.5 &&
        Object.entries(current.goals).every(
          ([key, goal]) =>
            Math.abs((clock.amounts[key] ?? goal) - goal) < 0.001,
        );
      const busy =
        writeCount !== writesBefore ||
        stills.length > 0 ||
        clock.dipPhase !== 'none' ||
        running ||
        !arrived;
      idleFrames = busy ? 0 : idleFrames + 1;
      if (idleFrames < IDLE_FRAMES) {
        frame = requestAnimationFrame(tick);
      }
    };
    live.wake = () => {
      idleFrames = 0;
      if (!frame) {
        // The time spent idle is no part of any motion.
        clock.last = 0;
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      live.wake = undefined;
      cancelAnimationFrame(frame);
      stills.forEach((still) => still.el.remove());
    };
  }, [clock, live, draw]);
}

// Fades the drawing in as the run starts.
export function runFade(t: number) {
  return progress(t, 0, 280);
}

// ---------------------------------------------------------------------------
// View pieces

// A slot in a top corner of the stage. With a ref the frame loop fades it,
// so it starts hidden.
export function StageCorner({
  side,
  cornerRef,
  children,
}: {
  side: 'left' | 'right';
  cornerRef?: (el: HTMLDivElement | null) => void;
  children: ReactNode;
}) {
  return (
    <div
      ref={cornerRef}
      style={{
        position: 'absolute',
        top: 8,
        ...(side === 'left' ? { left: 10 } : { right: 10 }),
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        opacity: cornerRef ? 0 : 1,
      }}
    >
      {children}
    </div>
  );
}

export function PanelRect({
  width,
  height,
  colors,
}: {
  width: number;
  height: number;
  colors: IStageColors;
}) {
  return (
    <rect
      x={0}
      y={0}
      width={width}
      height={height}
      rx={16}
      style={{ fill: colors.panel }}
    />
  );
}

export function IntroTitle({ lines }: { lines: string[] }) {
  return (
    <YStack>
      {lines.map((line) => (
        <SizableText key={line} size="$heading2xl">
          {line}
        </SizableText>
      ))}
    </YStack>
  );
}

export interface ICaption {
  title: string;
  desc: string;
}
