// The browser's tabs in a row, with Chrome's habits where a row needs them. Pinned tabs are their icon alone; tabs give up
// width before the row scrolls; closing with the pointer leaves the widths alone until it goes, so the next × is where the
// last one was; a middle click closes. For the keyboard the row is one stop: the arrows move in it, Enter opens and Delete
// closes. What the tabs are and do is in useTabs.ts.
import { useLayoutEffect, useRef, useState } from 'react';
import type {
  FocusEvent,
  KeyboardEvent,
  ReactNode,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';

import { useIntl } from 'react-intl';

import { SizableText } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tool } from '@onekeyhq/components/src/desktop/parts';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { useCut } from '@onekeyhq/components/src/desktop/useCut';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import { SLIDE, isStill, useStripDrag } from './tabDrag';
import { MenuArea } from './TabMenu';
import { Favicon, RenameField, titleOf } from './tabModel';
import { DesktopBrowserTestIDs } from './testIDs';

import type { IMenuItem } from './TabMenu';
import type { ITabs } from './useTabs';

type IStripTabs = Pick<
  ITabs,
  'byId' | 'model' | 'openTab' | 'closeTab' | 'commit' | 'rename'
>;

type IPart = {
  lifted: boolean;
  onGrab: (event: ReactPointerEvent<HTMLElement>, id: string) => void;
};

function Name({ children }: { children: ReactNode }) {
  return (
    <SizableText
      className="ws-label"
      size="$bodyMd"
      color="inherit"
      numberOfLines={1}
      flex={1}
      userSelect="none"
    >
      {children}
    </SizableText>
  );
}

function StripTab({
  tab,
  active,
  pinned,
  stop,
  lifted,
  renaming,
  onOpen,
  onGrab,
  onClose,
  onRename,
  onRenamed,
}: IPart & {
  tab: IWebTab;
  renaming: boolean;
  onOpen: (id: string) => void;
  onRename: (id: string) => void;
  onRenamed: (title?: string) => void;
  active: boolean;
  // The tab the Tab key comes to.
  stop: boolean;
  pinned?: boolean;
  onClose: (id: string) => void;
}) {
  const title = titleOf(tab);
  const { cut, ref } = useCut<HTMLButtonElement>(
    '.ws-label',
    title,
    renaming,
    pinned,
  );
  const icon = (
    <span className="ws-ico">
      <Favicon src={tab.favicon} />
    </span>
  );
  let body: ReactNode;
  if (renaming) {
    body = (
      <div className="ws-row ws-tab-main" data-renaming="">
        {icon}
        <RenameField title={title} onDone={onRenamed} />
      </div>
    );
  } else {
    body = (
      <>
        <Tip label={title} side="bottom" disabled={lifted || !(pinned || cut)}>
          <button
            ref={ref}
            type="button"
            className="ws-row ws-tab-main"
            data-active={active ? '' : undefined}
            role="tab"
            aria-selected={active}
            aria-keyshortcuts={pinned ? undefined : 'Delete'}
            tabIndex={stop ? 0 : -1}
            aria-label={pinned ? title : undefined}
            data-cut={cut ? '' : undefined}
            onClick={() => onOpen(tab.id)}
            onDoubleClick={pinned ? undefined : () => onRename(tab.id)}
            data-testid={DesktopBrowserTestIDs.tab(tab.id)}
          >
            {icon}
            {pinned ? null : <Name>{title}</Name>}
          </button>
        </Tip>
        {pinned ? null : (
          <button
            type="button"
            className="ws-tab-close"
            tabIndex={-1}
            aria-label={`Close ${title}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onClose(tab.id)}
          >
            <Glyph name="close" />
          </button>
        )}
      </>
    );
  }
  return (
    <div
      className="ws-tab st-tab"
      data-st-id={tab.id}
      data-active={active ? '' : undefined}
      data-pin={pinned && !renaming ? '' : undefined}
      data-lifted={lifted ? '' : undefined}
      onPointerDown={(event) => {
        if (!renaming) onGrab(event, tab.id);
      }}
      onAuxClick={(event) => {
        if (event.button === 1) onClose(tab.id);
      }}
    >
      <div className="st-lift">{body}</div>
    </div>
  );
}

// The start page, as the tab it is; it stands after the others, where the site opened from it will be.
function StartTab({
  title,
  active,
  stop,
  onOpen,
  onClose,
}: {
  title: string;
  active: boolean;
  stop: boolean;
  onOpen: () => void;
  onClose?: () => void;
}) {
  const { cut, ref } = useCut<HTMLButtonElement>('.ws-label', title);
  return (
    <div
      className="ws-tab st-tab"
      data-st-start=""
      data-active={active ? '' : undefined}
      onAuxClick={(event) => {
        if (event.button === 1) onClose?.();
      }}
    >
      <div className="st-lift">
        <button
          ref={ref}
          data-cut={cut ? '' : undefined}
          type="button"
          className="ws-row ws-tab-main"
          data-active={active ? '' : undefined}
          role="tab"
          aria-selected={active}
          aria-keyshortcuts={onClose ? 'Delete' : undefined}
          tabIndex={stop ? 0 : -1}
          data-testid={DesktopBrowserTestIDs.startTab}
          onClick={onOpen}
        >
          <span className="ws-ico">
            <Glyph name="browser" />
          </span>
          <Name>{title}</Name>
        </button>
        {onClose ? (
          <button
            type="button"
            className="ws-tab-close"
            tabIndex={-1}
            aria-label={`Close ${title}`}
            onClick={onClose}
          >
            <Glyph name="close" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function NewTab({ onPress }: { onPress: () => void }) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.explore_new_tab });
  return (
    <Tool
      glyph="plus"
      label={label}
      className="st-new"
      data-testid={DesktopBrowserTestIDs.newTab}
      onClick={onPress}
    />
  );
}

// The widths held while tabs were being closed: they grow together into the room there is, not in one jump.
function letWidthsGo(strip: HTMLElement) {
  if (!strip.style.getPropertyValue('--st-max')) return;
  const all = [...strip.querySelectorAll<HTMLElement>('.st-tab')];
  const before = all.map((tab) => tab.offsetWidth);
  strip.style.removeProperty('--st-max');
  if (isStill()) return;
  const after = all.map((tab) => tab.offsetWidth);
  all.forEach((tab, at) => {
    if (before[at] === after[at]) return;
    tab.animate(
      [{ maxWidth: `${before[at]}px` }, { maxWidth: `${after[at]}px` }],
      SLIDE,
    );
  });
}

const START = 'start';
const tabsIn = (strip?: HTMLElement | null) => [
  ...(strip?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
];
const slotIn = (target: EventTarget) =>
  (target as HTMLElement).closest<HTMLElement>('.st-tab');

// The keys of a row of tabs. The arrows only move, as in Chrome: opening on the way would load every site passed.
function onStripKey(event: KeyboardEvent<HTMLElement>) {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  const tab = event.target as HTMLElement;
  if (tab.role !== 'tab' || altKey || ctrlKey || metaKey || shiftKey) return;
  const all = tabsIn(event.currentTarget);
  const at = all.indexOf(tab);
  const to = {
    ArrowLeft: all.at(at - 1),
    ArrowRight: all[(at + 1) % all.length],
    Home: all[0],
    End: all.at(-1),
  }[key];
  if (to) to.focus();
  else if (key === 'Delete' || key === 'Backspace') {
    slotIn(tab)?.querySelector<HTMLElement>('.ws-tab-close')?.click();
  } else return;
  event.preventDefault();
}

// Which tab the Tab key comes to: the open one, or the one the arrows went to. A tab closed from the keyboard hands the
// focus on: to the tab that opens in its place, or if it wasn't the open one, to the one that stands there now.
function useStripFocus(
  scroller: RefObject<HTMLDivElement | null>,
  openKey: string | undefined,
  keys: string[],
) {
  const [on, setOn] = useState<string>();
  const held = useRef<{ el: HTMLElement; at: number; open: boolean }>(
    undefined,
  );
  useLayoutEffect(() => {
    const was = held.current;
    if (!was) return;
    const all = tabsIn(scroller.current);
    if (was.el.isConnected) {
      was.at = all.findIndex((tab) => slotIn(tab) === was.el);
      return;
    }
    held.current = undefined;
    if (document.activeElement !== document.body) return;
    const open = all.find((tab) => tab.ariaSelected === 'true');
    ((was.open ? open : undefined) ?? all[was.at] ?? all.at(-1))?.focus();
  });
  return {
    stop: on && keys.includes(on) ? on : openKey,
    closing: () => {
      if (held.current) {
        held.current.open = held.current.el.hasAttribute('data-active');
      }
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const el = slotIn(event.target);
      if (!el) return;
      setOn(el.dataset.stId ?? START);
      // Not after a click: a ring on the next tab would be for nobody.
      held.current = event.target.matches(':focus-visible')
        ? { el, at: 0, open: false }
        : undefined;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      setOn(undefined);
      held.current = undefined;
    },
  };
}

export function TabStrip({
  tabs,
  menuOf,
  activeId,
  onNew,
  start,
}: {
  tabs: IStripTabs;
  // What a right click on a tab offers, given what starts its renaming.
  menuOf: (id: string, rename: () => void) => IMenuItem[][];
  // The site on screen; none on the start page.
  activeId?: string;
  // The +: a start tab, or the address search when that is already open.
  onNew: () => void;
  start: {
    title: string;
    shown: boolean;
    open: boolean;
    onOpen: () => void;
    onClose?: () => void;
  };
}) {
  const intl = useIntl();
  const scroller = useRef<HTMLDivElement>(null);
  const { view, dragId, startDrag, note } = useStripDrag(
    tabs.model,
    tabs.commit,
    scroller,
  );
  const { byId } = tabs;
  const count = view.pinned.length + view.open.length;
  const [renaming, setRenaming] = useState<string>();
  const onRenamed = (title?: string) => {
    const name = title?.trim();
    if (renaming && name) tabs.rename(renaming, name);
    setRenaming(undefined);
  };

  // The open tab is always in sight.
  const openKey = start.open ? START : activeId;
  const { stop, closing, onFocus, onBlur } = useStripFocus(scroller, openKey, [
    ...view.pinned,
    ...view.open,
    ...(start.shown ? [START] : []),
  ]);
  useLayoutEffect(() => {
    scroller.current
      ?.querySelector('.st-tab[data-active]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [openKey, count]);
  // The fades at the two ends are there only while something is out of sight (as the sidebar's list).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const check = () => {
      el.toggleAttribute('data-fits', el.scrollWidth <= el.clientWidth + 1);
      note();
    };
    const observer = new ResizeObserver(check);
    observer.observe(el);
    [...el.children].forEach((child) => observer.observe(child));
    check();
    return () => observer.disconnect();
  }, [note, count, start.shown, view]);

  const close = (id: string) => {
    closing();
    const el = scroller.current?.querySelector<HTMLElement>(
      `[data-st-id="${id}"]`,
    );
    // Only for a pointer that is there: it is its leaving that lets the widths go.
    if (el && scroller.current?.matches(':hover')) {
      scroller.current.style.setProperty('--st-max', `${el.offsetWidth}px`);
    }
    tabs.closeTab(id);
  };

  const drawTab = (id: string, pinned?: boolean) => {
    const tab = byId.get(id);
    if (!tab) return null;
    const active = id === activeId;
    return (
      <StripTab
        key={id}
        tab={tab}
        renaming={renaming === id}
        onOpen={tabs.openTab}
        onRename={setRenaming}
        onRenamed={onRenamed}
        active={active}
        stop={stop === id}
        lifted={dragId === id}
        onGrab={startDrag}
        onClose={close}
        pinned={pinned}
      />
    );
  };
  return (
    <MenuArea
      className="st-strip"
      itemsAt={(target) => {
        const id = target.closest<HTMLElement>('[data-st-id]')?.dataset.stId;
        return id && id !== renaming
          ? menuOf(id, () => setRenaming(id))
          : undefined;
      }}
    >
      <div
        ref={scroller}
        className="st-scroll"
        data-testid={DesktopBrowserTestIDs.strip}
        role="tablist"
        tabIndex={-1}
        aria-label={intl.formatMessage({ id: ETranslations.global_browser })}
        onKeyDown={onStripKey}
        onFocus={onFocus}
        onBlur={onBlur}
        onPointerLeave={(event) => letWidthsGo(event.currentTarget)}
        // A wheel that only goes up and down moves the row too.
        onWheel={(event) => {
          if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {view.pinned.map((id) => drawTab(id, true))}
        {view.pinned.length > 0 && (view.open.length > 0 || start.shown) ? (
          <span className="st-divider" aria-hidden />
        ) : null}
        {view.open.map((id) => drawTab(id))}
        {start.shown ? (
          <StartTab
            title={start.title}
            active={start.open}
            stop={stop === START}
            onOpen={start.onOpen}
            onClose={
              start.onClose
                ? () => {
                    closing();
                    start.onClose?.();
                  }
                : undefined
            }
          />
        ) : null}
      </div>
      <NewTab onPress={onNew} />
    </MenuArea>
  );
}
