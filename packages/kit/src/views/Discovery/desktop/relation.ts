// The wallet's account against the one an open site is connected with, by the app's own rule
// (serviceDApp.isSameConnectedAccount). To be used inside the wallet's own account scope.
import { useEffect, useMemo, useState } from 'react';

import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAlignPrimaryAccountMode } from '@onekeyhq/shared/types/dappConnection';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '../../../states/jotai/contexts/accountSelector';

export function useWalletAccount() {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  return useMemo(() => {
    const { wallet, account, dbAccount, indexedAccount, accountName, network } =
      activeAccount;
    const id = indexedAccount?.id ?? account?.id;
    const selected =
      selectedAccount.indexedAccountId || selectedAccount.othersWalletAccountId;
    return {
      selectedAccount,
      wallet,
      account,
      dbAccount,
      indexedAccount,
      // Not known while the app is still loading the one that was selected.
      id: id === selected ? id : undefined,
      name: accountName || account?.name || indexedAccount?.name || '',
      walletName: wallet?.name ?? '',
      networkName: network?.name,
    };
  }, [activeAccount, selectedAccount]);
}
export type IWalletAccount = ReturnType<typeof useWalletAccount>;

// The app's "Always use wallet account": the wallet's decides, and a site is kept on it.
export function useKeptTogether() {
  const [{ alignPrimaryAccountMode }] = useSettingsPersistAtom();
  return (
    alignPrimaryAccountMode === EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
  );
}
// Its "Independent mode": the wallet and each site are on their own, and neither changes the other. The third, where the
// wallet goes along with the site, is neither.
export function useKeptApart() {
  const [{ alignPrimaryAccountMode }] = useSettingsPersistAtom();
  return alignPrimaryAccountMode === EAlignPrimaryAccountMode.Independent;
}

export function isWallets(
  connected: IConnectionAccountInfoWithNum,
  { selectedAccount: home }: IWalletAccount,
) {
  if (accountUtils.isOthersWallet({ walletId: home.walletId ?? '' })) {
    return (
      Boolean(connected.othersWalletAccountId) &&
      connected.othersWalletAccountId === home.othersWalletAccountId
    );
  }
  return (
    connected.walletId === home.walletId &&
    connected.indexedAccountId === home.indexedAccountId &&
    // The wallet's kind of address is about the network it is on, which may be another than the site's, or all of them.
    (networkUtils.isBTCNetwork(connected.networkId) ||
      connected.networkId !== home.networkId ||
      connected.deriveType === home.deriveType)
  );
}

// The site's account as it is right now, inside that site's own scope. The app does not say when an account picked at the
// site has been stored, so what was read from the store can be the one before.
export function useNow(stored: IConnectionAccountInfoWithNum) {
  const { selectedAccount } = useSelectedAccount({ num: stored.num });
  return useMemo(
    () =>
      selectedAccount.walletId
        ? {
            ...stored,
            walletId: selectedAccount.walletId,
            indexedAccountId: selectedAccount.indexedAccountId ?? '',
            othersWalletAccountId: selectedAccount.othersWalletAccountId,
            networkId: selectedAccount.networkId ?? stored.networkId,
            deriveType: selectedAccount.deriveType ?? stored.deriveType,
          }
        : stored,
    [selectedAccount, stored],
  );
}

export async function nameOf({
  indexedAccountId,
  accountId,
}: IConnectionAccountInfoWithNum) {
  const { serviceAccount } = backgroundApiProxy;
  const account = indexedAccountId
    ? await serviceAccount.getIndexedAccount({ id: indexedAccountId })
    : await serviceAccount.getDBAccount({ accountId });
  return account.name;
}

const idOf = (connected: IConnectionAccountInfoWithNum) =>
  connected.othersWalletAccountId ||
  connected.indexedAccountId ||
  connected.accountId;

export const peopleIn = (accounts: IConnectionAccountInfoWithNum[]) =>
  new Set(accounts.map(idOf)).size;

// Going to another connected tab, the wallet follows a moment after the site is known. Only a difference that lasts is
// one; being the same again shows at once.
const LASTS_MS = 400;
export function useLasting(different: boolean, key: string) {
  const [lasting, setLasting] = useState<string>();
  useEffect(() => {
    if (!different) {
      setLasting(undefined);
      return undefined;
    }
    const timer = setTimeout(() => setLasting(key), LASTS_MS);
    return () => clearTimeout(timer);
  }, [different, key]);
  return different && lasting === key;
}
