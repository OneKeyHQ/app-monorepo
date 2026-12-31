// Which wallets a referral code can still be entered for: once each, and in the first 14 days. Its server knows, and is
// asked for all of them at once as the picker opens. A menu only has the item where the answer is there already, so none
// changes while it is open.
import { useEffect } from 'react';

import { useFetchWalletsWithBoundStatus } from '../../views/ReferFriends/hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

const takers = new Set<string>();
export const takesReferral = (walletId: string) => takers.has(walletId);
// One was entered, for this wallet or another: the window lets that be chosen.
export const forgetReferrals = () => takers.clear();

export function AskReferrals() {
  const { walletsWithStatus } = useFetchWalletsWithBoundStatus();
  useEffect(() => {
    walletsWithStatus?.forEach(({ wallet, status }) => {
      if (status === 'bindable') takers.add(wallet.id);
      // Not reached, the server has said nothing new.
      else if (status !== 'unknown') takers.delete(wallet.id);
    });
  }, [walletsWithStatus]);
  return null;
}
