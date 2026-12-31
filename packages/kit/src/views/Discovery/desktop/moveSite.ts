// Moving a site to the wallet's account, by the steps of the app's own "Switch to …?" (DAppConnection's
// useDappAccountSwitch, which only the extension shows).
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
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

const accountFor = async (
  origin: string,
  { selectedAccount: home, account }: IWalletAccount,
  deriveType: IAccountDeriveTypes,
  networkId?: string,
  isAsked?: boolean,
) => {
  const isOthersWallet = accountUtils.isOthersWallet({
    walletId: home.walletId ?? '',
  });
  // On Bitcoin the app only ever looks for the kind of address the site has already.
  if (isAsked && networkId && home.indexedAccountId) {
    try {
      return await backgroundApiProxy.serviceAccount.getNetworkAccount({
        accountId: undefined,
        indexedAccountId: home.indexedAccountId,
        networkId,
        deriveType,
      });
    } catch {
      // It has none of that kind.
      return null;
    }
  }
  return backgroundApiProxy.serviceDApp.getDappConnectNetworkAccount({
    origin,
    indexedAccountId: home.indexedAccountId,
    accountId: isOthersWallet ? home.othersWalletAccountId : account?.id,
    networkId,
    isOthersWallet,
    deriveType,
  });
};

// The app's default there, as where it lines a site up itself (alignPrimaryAccountToHomeAccount): on another network, or
// on all of them, the wallet's own is not about the site's. On Bitcoin a site keeps the one it has.
const typeFor = async ({
  networkId = '',
  deriveType,
}: IConnectionAccountInfoWithNum): Promise<IAccountDeriveTypes> =>
  deriveType && networkUtils.isBTCNetwork(networkId)
    ? deriveType
    : backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
        networkId,
      });

// Before a site is given another account, whatever shows the old one lets go of it, as when the app itself does this:
// held on to, the old one is taken for a new choice and written back. Its selector goes a few renders later, and only a
// new selector reads what was stored.
async function letGo(origin: string) {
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

const readAgain = () =>
  appEventBus.emit(EAppEventBusNames.OnSwitchDAppNetwork, {
    state: 'completed',
  });

export async function moveSite(
  origin: string,
  wallet: IWalletAccount,
  connected: IConnectionAccountInfoWithNum,
  // Another kind of address, asked for.
  asked?: IAccountDeriveTypes,
): Promise<IMoved> {
  const { serviceDApp } = backgroundApiProxy;
  const { selectedAccount: home } = wallet;
  const walletId = home.walletId ?? '';
  // A site is not given an address of a wallet still to be backed up, as wherever else it is given another (OK-63750). The
  // app's own check asks for the backup in a window of its own, which picking an account in the sidebar is not to do.
  if (wallet.wallet?.type === WALLET_TYPE_HD && !wallet.wallet.backuped) {
    return 'not-backed-up';
  }
  const deriveType = asked ?? (await typeFor(connected));
  const next = await accountFor(
    origin,
    wallet,
    deriveType,
    connected.networkId,
    Boolean(asked),
  );
  if (
    !next?.id ||
    !(
      next.address ||
      networkUtils.isLightningNetworkByNetworkId(connected.networkId)
    )
  ) {
    return 'no-address';
  }
  if (asked) {
    // Before the site is told: the app puts a site back on its default. The wallet goes along by itself.
    await backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork({
      networkId: connected.networkId ?? '',
      deriveType,
    });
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
        deriveType,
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
