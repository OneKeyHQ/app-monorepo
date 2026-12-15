import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  accountSelectorStorageInitDoneAtom,
  activeAccountsAtom,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  buildJotaiContextStoreId,
  jotaiContextStore,
} from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  getJotaiContextTrackerMap,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import {
  getExternalAccountIdentity,
  isExternalWalletOwnerTrusted,
  subscribeExternalWalletOwner,
} from './hooks/externalWalletOwnerRegistry';

export type IExternalEarnReturnOwner = {
  accountId: string;
  ownerToken: string;
};

export type IExternalEarnReturnGuard = {
  isCurrent: () => boolean;
  verify: () => Promise<boolean>;
  dispose: () => void;
};

const homeStoreData = {
  storeName: EJotaiContextStoreNames.accountSelector,
  accountSelectorInfo: {
    sceneName: EAccountSelectorSceneName.home,
    sceneUrl: '',
    enabledNum: [0],
  },
};

export function createExternalEarnReturnGuard(
  owner: IExternalEarnReturnOwner,
): IExternalEarnReturnGuard | undefined {
  const store = jotaiContextStore.getStore(homeStoreData);
  if (!store) return undefined;
  const storeId = buildJotaiContextStoreId(homeStoreData);
  let valid = true;
  let disposed = false;
  const stops: Array<() => void> = [];
  const check = () => {
    if (
      !valid ||
      disposed ||
      jotaiContextStore.getStore(homeStoreData) !== store ||
      !((getJotaiContextTrackerMap()[storeId]?.count ?? 0) > 0) ||
      !store.get(accountSelectorStorageInitDoneAtom())
    )
      return false;
    const selected = store.get(selectedAccountsAtom())[0];
    const active = store.get(activeAccountsAtom())[0];
    if (
      selected?.othersWalletAccountId !== owner.accountId ||
      !active?.ready ||
      active.wallet?.id !== selected.walletId ||
      active.dbAccount?.id !== owner.accountId
    )
      return false;
    const identity = getExternalAccountIdentity(
      active.dbAccount,
      owner.accountId,
    );
    // The owner the form keys by, as the form checks it: a chain switch or a
    // routine check keeps it, another identity or a check that found one
    // does not
    return Boolean(
      identity &&
      isExternalWalletOwnerTrusted(owner.accountId, identity, owner.ownerToken),
    );
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stops.forEach((stop) => stop());
  };
  if (!check()) return undefined;
  const invalidate = () => {
    if (!check()) {
      valid = false;
      dispose();
    }
  };
  stops.push(
    store.sub(selectedAccountsAtom(), invalidate),
    store.sub(activeAccountsAtom(), invalidate),
    store.sub(accountSelectorStorageInitDoneAtom(), invalidate),
    subscribeExternalWalletOwner(invalidate),
  );
  const isCurrent = () => check();
  const verify = async () => {
    if (!check()) return false;
    try {
      const account = await backgroundApiProxy.serviceAccount.getDBAccount({
        accountId: owner.accountId,
      });
      const identity = getExternalAccountIdentity(account, owner.accountId);
      return Boolean(
        check() &&
        identity &&
        isExternalWalletOwnerTrusted(
          owner.accountId,
          identity,
          owner.ownerToken,
        ),
      );
    } catch {
      return false;
    }
  };
  return { isCurrent, verify, dispose };
}
