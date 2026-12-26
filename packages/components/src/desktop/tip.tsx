// What names a button that shows no label: the tooltip of ui/, with the shortcut in its keys.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { flushSync } from 'react-dom';

import { shortcutsMap } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { registerOpenTooltip } from '../actions/Tooltip/tooltipRegistry';

import { Kbd, KbdGroup } from './ui/kbd';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './ui/tooltip';

// The first waits a moment; while one is open, or right after it closed, the next opens at once.
const DELAY_MS = 300;

// What scrolls takes its button from under the pointer, so its tip goes at once, before it is seen moving along or past the
// edge of what holds it; and none opens on what only passes by.
const PASSING_MS = 150;
let scrolledAt = -Infinity;
const onScroll = new Set<() => void>();
document.addEventListener(
  'scroll',
  () => {
    scrolledAt = performance.now();
    if (onScroll.size) flushSync(() => onScroll.forEach((close) => close()));
  },
  { capture: true, passive: true },
);

export function TipGroup({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delay={DELAY_MS} timeout={DELAY_MS}>
      {children}
    </TooltipProvider>
  );
}

export function Keys({
  keys,
  className,
}: {
  keys: string[];
  className?: string;
}) {
  return (
    <KbdGroup className={className}>
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}

// Around the button itself. A label only: the pointer goes through it, so it never holds itself open.
export function Tip({
  label,
  shortcut,
  side,
  disabled = false,
  children,
}: {
  label: string;
  shortcut?: EShortcutEvents | string[];
  side: 'top' | 'bottom' | 'right';
  disabled?: boolean;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  // Gone without its way out, which would still move with the button.
  const [isGone, setIsGone] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => {
      setOpen(false);
      setIsGone(true);
    };
    onScroll.add(close);
    return () => {
      onScroll.delete(close);
    };
  }, [open]);
  // The app closes every tooltip when a window opens under a pointer that has not moved.
  useEffect(
    () => (open ? registerOpenTooltip(() => setOpen(false)) : undefined),
    [open],
  );
  const onOpenChange = useCallback(
    (next: boolean, { reason }: { reason: string }) => {
      const isPassing = performance.now() - scrolledAt < PASSING_MS;
      if (next && reason === 'trigger-hover' && isPassing) return;
      if (next) setIsGone(false);
      setOpen(next);
    },
    [],
  );
  const keys =
    typeof shortcut === 'string' ? shortcutsMap[shortcut].keys : shortcut;
  return (
    <Tooltip
      open={open}
      onOpenChange={onOpenChange}
      disabled={disabled}
      disableHoverablePopup
    >
      <TooltipTrigger render={children} />
      {/* Along a row of buttons the tip changes place without playing its entrance again. */}
      {isGone ? null : (
        <TooltipContent side={side} className="tw:data-instant:animate-none!">
          {label}
          {keys?.length ? <Keys keys={keys} /> : null}
        </TooltipContent>
      )}
    </Tooltip>
  );
}
