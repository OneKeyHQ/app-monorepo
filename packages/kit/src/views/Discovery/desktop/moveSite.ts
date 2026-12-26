// Moving a site to the wallet's account, by the steps of the app's own "Switch to …?" (DAppConnection's
// useDappAccountSwitch, which only the extension shows).
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { WALLET_TYPE_HD } from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';

import type { IWalletAccount } from './relation';

// Why a site stays where it is.
export type IMoved = 'moved' | 'no-address' | 'not-backed-up';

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

// Before a site is given another account, whatever shows the old one lets go of it, as when the app itself does this:
// held on to, the old one is taken for a new choice and written back. Its selector goes a few renders later, and only a
// new selector reads what was stored.
export async function letGo(origin: string) {
  appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
    state: 'switching',
  });
  for (let tries = 0; tries < 20; tries += 1) {
    // eslint-disable-next-line no-await-in-loop
    await timerUtils.wait(25);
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

export async function moveSite(
  origin: string,
  wallet: IWalletAccount,
  connected: IConnectionAccountInfoWithNum,
): Promise<IMoved> {
  const { serviceDApp } = backgroundApiProxy;
  const { selectedAccount: home } = wallet;
  const walletId = home.walletId ?? '';
  // A site is not given an address of a wallet still to be backed up, as wherever else it is given another (OK-63750). The
  // app's own check asks for the backup in a window of its own, which picking an account in the sidebar is not to do.
  if (wallet.wallet?.type === WALLET_TYPE_HD && !wallet.wallet.backuped) {
    return 'not-backed-up';
  }
  const next = await accountFor(origin, wallet, connected.networkId);
  if (
    !next?.id ||
    !(
      next.address ||
      networkUtils.isLightningNetworkByNetworkId(connected.networkId)
    )
  ) {
    return 'no-address';
  }
  await letGo(origin);
  try {
    await serviceDApp.updateConnectionSession({
      origin,
      accountSelectorNum: connected.num,
      updatedAccountInfo: {
        walletId,
        indexedAccountId: home.indexedAccountId ?? '',
        othersWalletAccountId: accountUtils.isOthersWallet({ walletId })
          ? next.id
          : undefined,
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
  } finally {
    // What let go stays empty until it is told to read, also when nothing was written.
    readAgain();
  }
  void serviceDApp.notifyDAppAccountsChanged(origin);
  return 'moved';
}
