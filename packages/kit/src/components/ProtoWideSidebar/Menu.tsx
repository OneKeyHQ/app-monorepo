// PROTO(wide-sidebar) — the sidebar's right-click menus: shadcn's context menu, as it comes (12-23).
import { Fragment, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';

import type { IActionListSection } from '@onekeyhq/components';

import { Glyph } from './Glyph';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from './shadcn/ui/context-menu';

import type { IGlyph } from './glyphs';

// The app's icon names to the sidebar's own set.
const ICONS: Record<string, IGlyph> = {
  PinOutline: 'pin',
  PinSolid: 'unpin',
  EditOutline: 'pencil',
  ArrowLeftOutline: 'back',
  CrossedSmallOutline: 'close',
  CrossedLargeOutline: 'closeAll',
};

// What the row under the pointer asked for. The row hears the right-click first, the area around it right after, in the
// same event.
let asked: IActionListSection[] | undefined;

export function openMenu(
  event: ReactMouseEvent,
  sections: IActionListSection[],
) {
  event.preventDefault();
  asked = sections;
}

export function MenuArea({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [sections, setSections] = useState<IActionListSection[]>([]);
  // Renaming takes the focus itself; anything else gives it back to where it was.
  const picked = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    globalThis.addEventListener('blur', close);
    return () => globalThis.removeEventListener('blur', close);
  }, [open]);
  return (
    <ContextMenu open={open} onOpenChange={setOpen}>
      <ContextMenuTrigger
        className={className}
        onContextMenu={(event) => {
          if (!asked) {
            event.preventBaseUIHandler();
            return;
          }
          picked.current = false;
          setSections(asked);
          asked = undefined;
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="tw:w-52"
        finalFocus={() => !picked.current}
      >
        {sections.map(({ items }, index) => (
          // eslint-disable-next-line react/no-array-index-key
          <Fragment key={index}>
            {index > 0 ? <ContextMenuSeparator /> : null}
            <ContextMenuGroup>
              {items.map(({ label, icon, destructive, disabled, onPress }) => (
                <ContextMenuItem
                  key={String(label)}
                  variant={destructive ? 'destructive' : 'default'}
                  disabled={disabled}
                  onClick={() => {
                    picked.current = true;
                    void onPress?.(() => undefined);
                  }}
                >
                  <Glyph name={ICONS[String(icon)] ?? 'more'} />
                  <span className="tw:truncate">{label}</span>
                </ContextMenuItem>
              ))}
            </ContextMenuGroup>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}
