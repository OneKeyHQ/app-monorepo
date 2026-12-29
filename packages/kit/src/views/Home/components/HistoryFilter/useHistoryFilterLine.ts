import { useCallback, useState } from 'react';

// The line holding the chips and the search. "Clear" removes itself, so it
// hands focus to the first chip on this line first.
export function useHistoryFilterLine() {
  const [line, setLine] = useState<HTMLElement | null>(null);
  const lineRef = useCallback((node: unknown) => {
    setLine(node instanceof HTMLElement ? node : null);
  }, []);
  const focusFirstChip = useCallback(() => {
    line?.querySelector('button')?.focus();
  }, [line]);
  return { lineRef, focusFirstChip };
}

// A chip of the row in view: the pinned copy while it shows, since the
// original under the tab bar is inert then. Used when what held focus (a menu
// row, the empty screen's button) is about to go away.
export function focusHistoryFilterChip(testID = 'history-filter-type') {
  const chips = document.querySelectorAll<HTMLElement>(
    `[data-testid="${testID}"]`,
  );
  [...chips].find((chip) => !chip.closest('[inert]'))?.focus();
}
