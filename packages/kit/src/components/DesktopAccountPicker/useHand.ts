// cspell:ignore cmdk
// Which row is in hand, by the pointer or the keyboard: what Enter would take.
import { useRef, useState } from 'react';
import type { RefObject } from 'react';

// No account in hand. Two, as the list only lets go of the row it takes by itself when it is told something new.
const NONE = ['none', 'none:again'] as const;
export const isNone = (key: string) =>
  (NONE as readonly string[]).includes(key);

export type ISide = 'wallets' | 'accounts';

export function useHand(
  root: RefObject<HTMLDivElement | null>,
  initial: string | undefined,
) {
  // The keyboard goes through one column at a time.
  const [side, setSide] = useState<ISide>('accounts');
  const [at, setAt] = useState<string>(initial ?? NONE[0]);
  // With no account in hand Enter does nothing, rather than pick one nobody chose.
  const isFree = useRef(true);
  const free = () => {
    isFree.current = true;
    setAt((was) => (was === NONE[0] ? NONE[1] : NONE[0]));
  };
  const take = () => {
    isFree.current = false;
    setSide('accounts');
  };
  const put = (key: string, block: ScrollLogicalPosition = 'nearest') => {
    take();
    // A row that has only just come, under a value that was on already, is not marked by saying it again.
    setAt(key === at ? '' : key);
    requestAnimationFrame(() => {
      // Again: the list marks its first row itself when the one it was on goes.
      setAt(key);
      // One further down is not made yet, but its place is there.
      const spot =
        root.current?.querySelector(`[cmdk-item][data-value="${key}"]`) ??
        root.current?.querySelector(`[data-slot-id="${key}"]`);
      spot?.scrollIntoView({ block, inline: 'nearest' });
    });
  };
  // What the list itself says is in hand.
  const onValueChange = (next: string) => {
    if (isFree.current) free();
    else setAt(next);
  };
  return { side, setSide, at, setAt, free, take, put, onValueChange };
}
export type IHand = ReturnType<typeof useHand>;
