// What the list stands in: beside what asked for it, as the menu of any switcher on the desktop, or in the middle of the
// window when there is nothing for it to stand beside.
import type { ReactNode, RefObject } from 'react';

import { CommandDialog } from '@onekeyhq/components/src/desktop/ui/command';
import {
  Popover,
  PopoverContent,
} from '@onekeyhq/components/src/desktop/ui/popover';

import { useWords } from './words';

type ISurface = {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
};

// Under it, or over it where there is more room; never beside it, where it would no longer line up.
const BELOW = {
  side: 'flip',
  align: 'shift',
  fallbackAxisSide: 'none',
} as const;

export function Beside({
  open,
  onOpen,
  onClose,
  anchor,
  trigger,
  align = 'start',
  alignOffset,
  list,
  children,
}: ISurface & {
  onOpen: () => void;
  anchor?: () => HTMLElement | null;
  trigger: RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  alignOffset?: number;
  list: ReactNode;
}) {
  const words = useWords();
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (next) {
          onOpen();
          return;
        }
        const { target, relatedTarget } = (details.event ?? {}) as FocusEvent;
        // An anchor closes it by itself; its trigger does so here.
        const isOnAnchor = [target, relatedTarget].some((spot) =>
          anchor?.()?.contains(spot as Node | null),
        );
        if (isOnAnchor) details.cancel();
        else onClose();
      }}
    >
      {children}
      <PopoverContent
        anchor={anchor ?? trigger}
        align={align}
        alignOffset={alignOffset}
        collisionAvoidance={BELOW}
        className="tw:w-auto tw:gap-0 tw:p-0"
        initialFocus={false}
        finalFocus={false}
        aria-label={words.accounts}
      >
        {list}
      </PopoverContent>
    </Popover>
  );
}

export function InMiddle({ open, onClose, children }: ISurface) {
  const words = useWords();
  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={words.chooseAccount}
      description={words.allWallets}
      className="tw:top-1/2 tw:w-auto tw:-translate-y-1/2 tw:sm:max-w-none"
    >
      {children}
    </CommandDialog>
  );
}
