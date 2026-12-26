// PROTO(wide-sidebar) — what the row of browser tabs is drawn from, with none of the browser in it (12-25): the order, the
// site's icon and the field a tab is renamed in. The rules and the real tabs are in Tabs.tsx.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import { Glyph } from './Glyph';

// Where everything sits, by id: the pinned ones, and the rest after them. A drag is previewed by moving one id.
export type IModel = { tiles: string[]; open: string[] };
type IZone = 'tiles' | 'list';
export type ITarget = { zone: IZone; index: number };
export const titleOf = (tab: IWebTab) =>
  tab.customTitle || tab.title || tab.url || '';

export function moveInModel(
  model: IModel,
  id: string,
  target?: ITarget,
): IModel {
  if (!target) return model;
  const strip = (ids: string[]) => ids.filter((item) => item !== id);
  const insert = (ids: string[]) => {
    const next = [...ids];
    next.splice(Math.min(target.index, next.length), 0, id);
    return next;
  };
  const next: IModel = {
    tiles: strip(model.tiles),
    open: strip(model.open),
  };
  if (target.zone === 'tiles') next.tiles = insert(next.tiles);
  if (target.zone === 'list') next.open = insert(next.open);
  return next;
}

// The site's own icon; a globe until it is there, and when it has none or it fails to load, so its place is never empty.
export function Favicon({ src }: { src?: string }) {
  const [shown, setShown] = useState<string>();
  const ref = useRef<HTMLImageElement>(null);
  // One already in the cache is there from the first frame.
  useLayoutEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setShown(src);
  }, [src]);
  const ready = Boolean(src) && shown === src;
  return (
    <>
      {ready ? null : <Glyph name="globe" />}
      {src ? (
        <img
          ref={ref}
          className="ws-favicon"
          src={src}
          alt=""
          hidden={!ready}
          draggable={false}
          onLoad={() => setShown(src)}
        />
      ) : null}
    </>
  );
}

// In-place rename: the name stays where it is and gets selected; Enter keeps it, Escape or an empty name
// leaves it as it was.
export function RenameField({
  title,
  onDone,
}: {
  title: string;
  onDone: (title?: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  // Focused with the name selected at once, and again once whatever asked for it (a menu closing) has settled, in case
  // that took the focus back.
  useEffect(() => {
    const take = () => {
      const el = ref.current;
      if (!el || document.activeElement === el) return;
      el.focus();
      // From its end back, so a name too long for the field stays at its start.
      el.setSelectionRange(0, el.value.length, 'backward');
      el.scrollLeft = 0;
    };
    take();
    const timer = setTimeout(take, 80);
    return () => clearTimeout(timer);
  }, []);
  const finish = (value?: string) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      ref={ref}
      className="ws-rename"
      defaultValue={title}
      aria-label="Name"
      spellCheck={false}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') finish(event.currentTarget.value);
        if (event.key === 'Escape') finish();
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
