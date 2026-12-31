// cspell:ignore cmdk
// Which wallets of a device show their accounts. A hidden wallet starts closed; what someone opened or closed stays so while
// the picker is up.
import { useState } from 'react';
import type { RefObject } from 'react';

import { holdsCurrent, isHiddenWallet } from './walletKind';

import type { IGroup } from './types';

// Low in the list, its first few accounts come up with it.
const BRING = 3;

export const startsShut = (group: IGroup) =>
  isHiddenWallet(group) && !holdsCurrent(group);

export function useFold(root: RefObject<HTMLDivElement | null>) {
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  // A hidden wallet is only searched, and only says what it holds, once it was shown: before that, finding an account in it
  // would say what is there.
  const [shown, setShown] = useState<string[]>([]);
  const isOpen = (group: IGroup) => turned[group.id] ?? !startsShut(group);
  const wasShown = (group: IGroup) =>
    shown.includes(group.id) || holdsCurrent(group);
  const turn = (group: IGroup) => {
    const next = !isOpen(group);
    setTurned((was) => ({ ...was, [group.id]: next }));
    if (!next) return;
    setShown((was) => [...was, group.id]);
    requestAnimationFrame(() => {
      const rows = root.current?.querySelectorAll(
        `[data-section="${group.id}"] [cmdk-item]`,
      );
      rows?.[Math.min(BRING, rows.length - 1)]?.scrollIntoView({
        block: 'nearest',
      });
    });
  };
  return { isOpen, turn, wasShown, shown };
}
export type IFold = ReturnType<typeof useFold>;
