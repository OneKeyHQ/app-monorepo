import { useCallback, useMemo, useSyncExternalStore } from 'react';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  selectedAccountsAtom,
  useAccountSelectorContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { getExternalAccountIdentity } from './externalWalletOwnerRegistry';

type IAccountSelectorStore = NonNullable<
  ReturnType<typeof useAccountSelectorContextData>['store']
>;

type IEarnSelectorSnapshot = {
  selected: IAccountSelectorSelectedAccount | undefined;
  active: IAccountSelectorActiveAccountInfo | undefined;
  key: string;
  ownerKey: string;
  selectionKey: string;
};

type IEarnSelectorTracker = {
  read: () => IEarnSelectorSnapshot;
  subscribe: (listener: () => void) => () => void;
  getVersion: () => number;
  getOwnerVersion: () => number;
  getSelectionVersion: () => number;
  isSubscribed: () => boolean;
};

function createSelectorTracker(
  store: IAccountSelectorStore,
): IEarnSelectorTracker {
  const read = (): IEarnSelectorSnapshot => {
    const selected: IAccountSelectorSelectedAccount | undefined = store.get(
      selectedAccountsAtom(),
    )[0];
    const active = store.get(activeAccountsAtom())[0];
    const externalAccountId = selected?.othersWalletAccountId;
    const externalIdentity =
      externalAccountId &&
      accountUtils.isExternalAccount({ accountId: externalAccountId })
        ? getExternalAccountIdentity(active?.dbAccount, externalAccountId)
        : undefined;
    const selectionKey = JSON.stringify([
      selected?.walletId,
      selected?.indexedAccountId,
      selected?.othersWalletAccountId,
    ]);
    const ownerKey = JSON.stringify([
      selected?.walletId,
      selected?.indexedAccountId,
      selected?.othersWalletAccountId,
      active?.wallet?.id,
      active?.indexedAccount?.id,
      active?.dbAccount?.id,
      active?.account?.id,
      active?.account?.address,
      externalIdentity,
    ]);
    const key = JSON.stringify([
      ownerKey,
      selected?.networkId,
      selected?.deriveType,
      active?.ready,
      active?.deriveType,
      store.get(activeAccountEpochAtom())[0],
    ]);
    return { selected, active, key, ownerKey, selectionKey };
  };
  let last = read();
  let version = 0;
  let ownerVersion = 0;
  let selectionVersion = 0;
  let subscribed = false;
  const refresh = () => {
    const next = read();
    if (next.ownerKey !== last.ownerKey) ownerVersion += 1;
    if (next.selectionKey !== last.selectionKey) selectionVersion += 1;
    if (next.key !== last.key) version += 1;
    last = next;
  };
  const subscribe = (listener: () => void) => {
    subscribed = true;
    const onChange = () => {
      const before = version;
      refresh();
      if (before !== version) listener();
    };
    const stops = [
      store.sub(selectedAccountsAtom(), onChange),
      store.sub(activeAccountsAtom(), onChange),
      store.sub(activeAccountEpochAtom(), onChange),
    ];
    onChange();
    return () => {
      subscribed = false;
      version += 1;
      ownerVersion += 1;
      selectionVersion += 1;
      stops.forEach((stop) => stop());
    };
  };
  return {
    read,
    subscribe,
    getVersion: () => version,
    getOwnerVersion: () => ownerVersion,
    getSelectionVersion: () => selectionVersion,
    isSubscribed: () => subscribed,
  };
}

// A native screen outside an account selector has no selection to follow:
// every check passes, as native's checks did before they ran there
const NO_SELECTION: IEarnSelectorSnapshot = {
  selected: undefined,
  active: undefined,
  key: '',
  ownerKey: '',
  selectionKey: '',
};
const noSelectorTracker: IEarnSelectorTracker = {
  read: () => NO_SELECTION,
  subscribe: () => () => undefined,
  getVersion: () => 0,
  getOwnerVersion: () => 0,
  getSelectionVersion: () => 0,
  isSubscribed: () => true,
};
const stopNothing = () => undefined;

export function useEarnSelectorRevision() {
  const { store } = useAccountSelectorContextData();
  if (!store && !platformEnv.isNative)
    throw new OneKeyLocalError('Account selector store not initialized');
  const tracker = useMemo(
    () => (store ? createSelectorTracker(store) : noSelectorTracker),
    [store],
  );
  const version = useSyncExternalStore(
    tracker.subscribe,
    tracker.getVersion,
    tracker.getVersion,
  );
  const ownerVersion = tracker.getOwnerVersion();
  const selectionVersion = tracker.getSelectionVersion();
  const captured = tracker.read();
  const { selected, active } = captured;
  const isAligned =
    !selected?.indexedAccountId && !selected?.othersWalletAccountId
      ? true
      : Boolean(
          active?.ready &&
          selected.walletId === active.wallet?.id &&
          (selected.indexedAccountId
            ? active.indexedAccount?.id === selected.indexedAccountId
            : (active.dbAccount?.id ?? active.account?.id) ===
              selected.othersWalletAccountId),
        );
  const isOwnerCurrent = useCallback(
    () =>
      tracker.isSubscribed() &&
      tracker.getOwnerVersion() === ownerVersion &&
      tracker.read().ownerKey === captured.ownerKey,
    [captured.ownerKey, ownerVersion, tracker],
  );
  const isCurrent = useCallback(
    () =>
      isOwnerCurrent() &&
      tracker.getVersion() === version &&
      tracker.read().key === captured.key,
    [captured.key, isOwnerCurrent, tracker, version],
  );
  const isSelectionCurrent = useCallback(
    () =>
      tracker.isSubscribed() &&
      tracker.getSelectionVersion() === selectionVersion &&
      tracker.read().selectionKey === captured.selectionKey,
    [captured.selectionKey, selectionVersion, tracker],
  );
  const subscribeToChanges = useCallback(
    (listener: () => void) => {
      if (!store) return stopNothing;
      const stops = [
        store.sub(selectedAccountsAtom(), listener),
        store.sub(activeAccountsAtom(), listener),
        store.sub(activeAccountEpochAtom(), listener),
      ];
      return () => stops.forEach((stop) => stop());
    },
    [store],
  );
  return {
    captured,
    read: tracker.read,
    version,
    isAligned,
    isCurrent,
    isOwnerCurrent,
    isSelectionCurrent,
    subscribeToChanges,
  };
}
