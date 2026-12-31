// Adding to a wallet: the next account of its own, or for the ones that are not a wallet, the app's page for it.
import { useRef, useState } from 'react';

import { useAddAccount } from '../../views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails/hooks/useAddAccount';

import { sayError } from './sayError';
import { LATE_MS } from './usePlace';

import type { IGroup } from './types';
import type { IPlace } from './usePlace';

export function useAdd({ group, place }: { group: IGroup; place: IPlace }) {
  const { others, wallet, device } = group;
  const { handleAddAccount, canAddAccount } = useAddAccount({
    num: place.num,
    isOthersUniversal: others,
    focusedWalletInfo: { wallet, device },
  });
  // Shown only once it takes a moment, but one at a time from the press on.
  const [adding, setAdding] = useState(false);
  const isAdding = useRef(false);
  const add = async () => {
    if (others) {
      place.leave(() => void handleAddAccount());
      return;
    }
    if (isAdding.current) return;
    isAdding.current = true;
    const late = setTimeout(() => setAdding(true), LATE_MS);
    try {
      await handleAddAccount();
    } catch (error) {
      sayError(error);
    } finally {
      clearTimeout(late);
      isAdding.current = false;
      setAdding(false);
    }
  };
  return { add: canAddAccount || others ? add : undefined, adding };
}
