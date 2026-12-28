// The lock's door as it looks: two leaves that meet across the window, with the mark on the seam and what is asked under it.
// What is behind it is felt while it is locked: far air, at the hour it is, whose horizon is the seam. Looks only: what locks,
// checks the passcode and opens is in kit's AppStateLockContainer.
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  ComponentProps,
  ComponentPropsWithRef,
  KeyboardEventHandler,
  ReactNode,
} from 'react';

import { Loader2Icon } from '../icons';

import { AIR, MARK_FACE, MARK_KEY, MELT, markLight } from './art';
import { HAND } from './hand';
import { hourNow } from './hours';

import type { IHour } from './hours';

// It may be locked from one hour into the next.
function useHour() {
  const [hour, setHour] = useState(hourNow);
  useEffect(() => {
    const look = () => setHour(hourNow());
    const timer = setInterval(look, 60_000);
    globalThis.addEventListener('focus', look);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener('focus', look);
    };
  }, []);
  return hour;
}

type IScene = { id: number; hour: IHour; isOver?: boolean };
// One melts into the next. The one that was there stays until the new one covers it.
function useScenes(hour: IHour) {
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

// A line in the corner for what is out there, the way a Mac says hello when it is new: one line of one weight, joined, and one
// sees the pen go. The letters are ours (hand.ts).
const FARTHEST = Math.max(...Object.values(HAND).map(({ far }) => far));
// Of the letters: how high an x is, how thick the pen is (in the drawing's own hundredths of that), and how long the longest
// line takes to write; a short one takes less, but not as much less as it is shorter.
const HIGH = 10;
const PEN = 14;
const PACE = 3200;
const LINES = Object.fromEntries(
  Object.entries(HAND).map(([hour, { text, wide, far, strokes }]) => [
    hour,
    {
      'data-words': text,
      viewBox: `${-PEN} ${-245 - PEN} ${wide + PEN * 2} ${370 + PEN * 2}`,
      width: ((wide + PEN * 2) * HIGH) / 100,
      height: ((370 + PEN * 2) * HIGH) / 100,
      strokeWidth: PEN,
      style: {
        '--g-pace': `${Math.round(PACE * (0.4 + (0.6 * far) / FARTHEST))}ms`,
      } as CSSProperties,
      children: strokes.map(({ d, from, span }) => (
        <path
          key={from}
          d={d}
          pathLength={1}
          // oxlint-disable-next-line react-perf/jsx-no-new-object-as-prop -- made once, with the module
          style={{ '--from': from, '--span': span } as CSSProperties}
        />
      )),
    },
  ]),
) as Partial<Record<IHour, ComponentProps<'svg'>>>;
const Line = ({ scene: { hour, id, isOver } }: { scene: IScene }) => (
  <svg
    aria-hidden
    className="unl-words unl-at"
    data-hour={hour}
    data-over={isOver ? '' : undefined}
    data-next={id ? '' : undefined}
    {...LINES[hour]}
  />
);

type IScenes = { scenes: IScene[] };
const Words = ({ scenes }: IScenes) =>
  scenes.map((scene) => <Line key={scene.id} scene={scene} />);

const Ground = ({ scenes }: IScenes) =>
  scenes.map(({ id, hour, isOver }) => (
    <i
      key={id}
      className="unl-ground unl-at"
      data-hour={hour}
      data-over={isOver ? '' : undefined}
      data-next={id ? '' : undefined}
    />
  ));

// The mark is OneKey keeping it shut: it stands on both leaves and goes with the lower one. Its face, then the light it is in,
// then the key cut into it.
const FACE = { __html: MARK_FACE };
const KEY = { __html: MARK_KEY };
const Light = memo(({ scene: { id, hour, isOver } }: { scene: IScene }) => {
  const light = useMemo(() => ({ __html: markLight(id) }), [id]);
  return (
    <g
      className="unl-caught unl-at"
      data-hour={hour}
      data-over={isOver ? '' : undefined}
      data-next={id ? '' : undefined}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={light}
    />
  );
});
Light.displayName = 'Light';
const Mark = ({ scenes, onClick }: IScenes & { onClick?: () => void }) => (
  <>
    <span className="unl-seam" />
    <span className="unl-mark" role="presentation" onClick={onClick}>
      <i />
      <svg viewBox="0 0 100 100" aria-hidden>
        {/* eslint-disable-next-line react/no-danger */}
        <g dangerouslySetInnerHTML={FACE} />
        {scenes.map((scene) => (
          <Light key={scene.id} scene={scene} />
        ))}
        {/* eslint-disable-next-line react/no-danger */}
        <g dangerouslySetInnerHTML={KEY} />
      </svg>
    </span>
  </>
);

const AIR_HTML = { __html: AIR };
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
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={AIR_HTML}
    />
  );
}

// While one types the wind drops: what is asked has the attention then. It drops and comes up again, it does not jump.
const CALM = 1 / 3;
const DROPS = 900;
function Pane({ scenes }: IScenes) {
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

// The box to type into while the field is on its way. What is typed, and that it was sent, stay on it (data-sent) until the
// field takes them.
const markSent: KeyboardEventHandler<HTMLInputElement> = (event) => {
  if (event.key === 'Enter') event.currentTarget.dataset.sent = '';
};
type IWaiting = { label: string; loadingLabel: string };
function Waiting({ label, loadingLabel }: IWaiting) {
  return (
    <div className="unl-waiting">
      <input
        type="password"
        autoComplete="current-password"
        spellCheck={false}
        aria-label={label}
        placeholder={label}
        onKeyDown={markSent}
      />
      {/* The one it checks with, in the same place. */}
      <span role="progressbar" aria-label={loadingLabel}>
        <Loader2Icon aria-hidden />
      </span>
    </div>
  );
}

export function Door({
  label,
  loadingLabel,
  asked,
  foot,
  onMarkClick,
  ...props
}: IWaiting & {
  asked: ReactNode;
  foot?: ReactNode;
  onMarkClick?: () => void;
} & Omit<ComponentPropsWithRef<'div'>, 'children' | 'className'>) {
  const scenes = useScenes(useHour());
  return (
    <div className="unl" {...props}>
      <div className="unl-leaf unl-upper">
        <Pane scenes={scenes} />
        <Words scenes={scenes} />
      </div>
      <div className="unl-leaf unl-lower">
        <Ground scenes={scenes} />
        <Mark scenes={scenes} onClick={onMarkClick} />
        <div className="unl-asked">
          {asked}
          <Waiting label={label} loadingLabel={loadingLabel} />
        </div>
        {foot}
      </div>
      <div className="app-region-drag unl-top" />
    </div>
  );
}
