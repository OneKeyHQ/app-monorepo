// PROTO(wide-sidebar) — the wallet's account against the one an open site is connected with, by the app's own rule
// (serviceDApp.isSameConnectedAccount), and moving that site to the wallet's, by the steps of the app's own "Switch to
// …?" (DAppConnection/hooks/useDappAccountSwitch.ts, which only the extension shows today). To be used inside the
// wallet's own account scope.
import { useEffect, useMemo, useState } from 'react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EAlignPrimaryAccountMode } from '@onekeyhq/shared/types/dappConnection';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '../../states/jotai/contexts/accountSelector';
import { jotaiContextStore } from '../../states/jotai/utils/jotaiContextStore';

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

// One account for all sites (the app's "Always use wallet account"): the wallet's decides, and a site is kept on it. The
// other way, each site is on its own ("Independent mode").
export function useKeptTogether() {
  const [{ alignPrimaryAccountMode }] = useSettingsPersistAtom();
  return (
    alignPrimaryAccountMode === EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount
  );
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
    (networkUtils.isBTCNetwork(connected.networkId) ||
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

const accountFor = (
  origin: string,
  { selectedAccount: home, account }: IWalletAccount,
  networkId?: string,
) => {
  const isOthersWallet = accountUtils.isOthersWallet({
    walletId: home.walletId ?? '',
  });
  return backgroundApiProxy.serviceDApp.getDappConnectNetworkAccount({
    origin,
    indexedAccountId: home.indexedAccountId,
    accountId: isOthersWallet ? home.othersWalletAccountId : account?.id,
    networkId,
    isOthersWallet,
    deriveType: home.deriveType ?? 'default',
  });
};

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

// Before a site is given another account, whatever shows the old one lets go of it, as when the app itself does this:
// held on to, the old one is taken for a new choice and written back. Its selector goes a few renders later, and only a
// new selector reads what was stored.
export async function letGo(origin: string) {
  appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
    state: 'switching',
  });
  for (let tries = 0; tries < 20; tries += 1) {
    // eslint-disable-next-line no-await-in-loop
    await pause(25);
    const selector = jotaiContextStore.getStore({
      storeName: EJotaiContextStoreNames.accountSelector,
      accountSelectorInfo: {
        sceneName: EAccountSelectorSceneName.discover,
        sceneUrl: origin,
        enabledNum: [],
      },
    });
    if (!selector) return;
  }
}

export const readAgain = () =>
  appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
    state: 'completed',
  });

// Resolves to whether the site was moved: not when the wallet's account has no address on the network the site is on. One
// of a wallet still to be backed up goes along, as the app hands it over too once the site asks; it is held back there
// when something is to be signed.
export async function moveSite(
  origin: string,
  wallet: IWalletAccount,
  connected: IConnectionAccountInfoWithNum,
) {
  const { serviceDApp } = backgroundApiProxy;
  const { selectedAccount: home } = wallet;
  const walletId = home.walletId ?? '';
  const isOthersWallet = accountUtils.isOthersWallet({ walletId });
  const next = await accountFor(origin, wallet, connected.networkId);
  if (!next) return false;
  await letGo(origin);
  await serviceDApp.updateConnectionSession({
    origin,
    accountSelectorNum: connected.num,
    updatedAccountInfo: {
      walletId,
      indexedAccountId: home.indexedAccountId ?? '',
      othersWalletAccountId: isOthersWallet ? next.id : undefined,
      networkId: connected.networkId ?? '',
      deriveType: networkUtils.isBTCNetwork(connected.networkId)
        ? connected.deriveType
        : home.deriveType,
      networkImpl: connected.networkImpl,
      accountId: next.id,
      address: next.address,
      num: connected.num,
      focusedWallet: home.focusedWallet,
    },
    storageType: connected.storageType,
  });
  readAgain();
  void serviceDApp.notifyDAppAccountsChanged(origin);
  return true;
}
