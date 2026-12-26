// The right-click menu of the browser's tabs: shadcn's context menu, as it comes.
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/context-menu';

export type IMenuItem = {
  label: string;
  glyph: IGlyph;
  destructive?: boolean;
  onPress: () => void;
  testID?: string;
};

export function MenuArea({
  className,
  itemsAt,
  children,
}: {
  className: string;
  // In groups, for what is under the pointer; nothing there, no menu.
  itemsAt: (target: Element) => IMenuItem[][] | undefined;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<IMenuItem[][]>([]);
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
          const items = itemsAt(event.target as Element);
          if (!items?.length) {
            event.preventBaseUIHandler();
            return;
          }
          picked.current = false;
          setGroups(items);
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="tw:w-52"
        finalFocus={() => !picked.current}
      >
        {groups.map((items, index) => (
          <Fragment key={items[0].label}>
            {index > 0 ? <ContextMenuSeparator /> : null}
            <ContextMenuGroup>
              {items.map(({ label, glyph, destructive, onPress, testID }) => (
                <ContextMenuItem
                  key={label}
                  variant={destructive ? 'destructive' : 'default'}
                  data-testid={testID}
                  onClick={() => {
                    picked.current = true;
                    onPress();
                  }}
                >
                  <Glyph name={glyph} />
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
