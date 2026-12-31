// By name, address or wallet, over all of them but the hidden wallets that are closed: finding an account in one would say
// what is in it. On all networks an account has many addresses, only asked for once something is typed.
import { useMemo } from 'react';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';

import { searchIn } from './search';

import type { IFound, IGroup } from './types';

// Shorter than this an address is not looked for.
const LEAST = 3;

export function useSearch(
  groups: IGroup[] | undefined,
  query: string,
  isOpen: (group: IGroup) => boolean,
): IFound[] | undefined {
  const typed = query.trim().toLowerCase();
  const asks = typed.length >= LEAST;
  // Told apart by the accounts in them, so one added while this is open is found as well.
  const held = groups
    ?.map(({ id, people }) => [id, ...people.map(({ key }) => key)].join())
    .join(';');
  const { result: addresses } = usePromiseResult(
    async () => {
      if (!asks || !groups) return undefined;
      const maps = await Promise.all(
        groups
          .filter(({ others, people }) => !others && people.length)
          .map(({ wallet, people }) =>
            backgroundApiProxy.serviceAccountSelector.buildAccountAddressMap({
              focusedWallet: wallet.id,
              indexedAccountIds: people.map(({ key }) => key),
            }),
          ),
      );
      return Object.assign({}, ...maps) as Record<string, string[]>;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [asks, held],
    { checkIsFocused: false },
  );
  // It keeps them while nothing it goes by changed: every move of the pointer draws the list again.
  const open = groups
    ?.filter((group) => isOpen(group))
    .map(({ id }) => id)
    .join();
  return useMemo(
    () => (typed ? searchIn(groups, typed, addresses, isOpen) : groups),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, typed, addresses, open],
  );
}
