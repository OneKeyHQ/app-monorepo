import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useAccountSelectorContextData,
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import {
  disproveExternalWalletOwner,
  getExternalAccountIdentity,
  getExternalWalletRevision,
  invalidateExternalWalletOwner,
  isExternalWalletOwnerTrusted,
  rememberExternalWalletOwner,
  subscribeExternalWalletOwner,
} from './externalWalletOwnerRegistry';
import { useEarnSelectorRevision } from './useEarnSelectorRevision';

function useSelectorWalletOwner(accountId?: string) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const actions = useAccountSelectorActions();
  const { read, isAligned, isSelectionCurrent, subscribeToChanges } =
    useEarnSelectorRevision();
  const external = Boolean(
    accountId && accountUtils.isExternalAccount({ accountId }),
  );
  const readRevision = useCallback(
    () => (external ? getExternalWalletRevision(accountId) : '0|0'),
    [accountId, external],
  );
  const revision = useSyncExternalStore(
    subscribeExternalWalletOwner,
    readRevision,
    readRevision,
  );
  const selectorIdentity =
    external && accountId
      ? getExternalAccountIdentity(activeAccount.dbAccount, accountId)
      : undefined;
  // The owner is the selected wallet and what it holds. The network the
  // header shows and the chain the wallet is on are not part of it, so
  // switching either keeps the owner, and the forms and drafts keyed by it
  const identityKey = JSON.stringify([accountId, selectorIdentity]);
  // Each account update checks the owner again behind the one on screen
  const requestKey = JSON.stringify([identityKey, revision]);
  const isOwnerSelected = useCallback(() => {
    if (!accountId || !selectorIdentity) return false;
    const { selected, active } = read();
    return (
      selected?.othersWalletAccountId === accountId &&
      getExternalAccountIdentity(active?.dbAccount, accountId) ===
        selectorIdentity
    );
  }, [accountId, read, selectorIdentity]);
  const retryRef = useRef<
    { key: string; promise: Promise<boolean> } | undefined
  >(undefined);
  const [result, setResult] = useState<{
    identityKey: string;
    ownerToken: string;
  }>();
  const [errorKey, setErrorKey] = useState<string>();
  // Renders again when a check elsewhere finds the wallet holding another
  // identity, or finds this one again
  const readTrusted = useCallback(
    () =>
      Boolean(
        accountId &&
        selectorIdentity &&
        result &&
        isExternalWalletOwnerTrusted(
          accountId,
          selectorIdentity,
          result.ownerToken,
        ),
      ),
    [accountId, result, selectorIdentity],
  );
  useSyncExternalStore(subscribeExternalWalletOwner, readTrusted, readTrusted);
  const ownerAlive = useRef(false);
  const capabilityListeners = useRef(new Set<() => void>());
  useEffect(() => {
    ownerAlive.current = true;
    const listeners = capabilityListeners.current;
    return () => {
      ownerAlive.current = false;
      listeners.forEach((listener) => listener());
    };
  }, []);
  useEffect(() => {
    if (
      !external ||
      !accountId ||
      !selectorIdentity ||
      !isAligned ||
      selectedAccount.othersWalletAccountId !== accountId
    ) {
      if (!external) return undefined;
      const timer = setTimeout(() => setErrorKey(requestKey), 8000);
      return () => clearTimeout(timer);
    }
    let stopped = false;
    let loggedResolveFailure = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resolve = async () => {
      let differs = false;
      try {
        const account = await backgroundApiProxy.serviceAccount.getDBAccount({
          accountId,
        });
        const identity = getExternalAccountIdentity(account, accountId);
        if (
          !stopped &&
          identity === selectorIdentity &&
          isOwnerSelected() &&
          readRevision() === revision
        ) {
          setResult({
            identityKey,
            ownerToken: rememberExternalWalletOwner(
              accountId,
              selectorIdentity,
            ),
          });
          return;
        }
        differs = identity !== selectorIdentity;
      } catch (error) {
        // An unavailable database leaves the owner as it was, for a retry
        if (!loggedResolveFailure) {
          loggedResolveFailure = true;
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'earn',
              step: 'verifyExternalWalletOwner',
              reason: 'resolveFailed',
            },
            error,
          );
        }
      }
      if (!stopped && isOwnerSelected() && readRevision() === revision) {
        // The wallet holds something other than the selector shows: the
        // owner on screen is not the wallet's any more
        if (differs) {
          disproveExternalWalletOwner(accountId, selectorIdentity);
          setResult((current) =>
            current?.identityKey === identityKey ? undefined : current,
          );
        }
        setErrorKey(requestKey);
        timer = setTimeout(() => void resolve(), 8000);
      }
    };
    void resolve();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    accountId,
    external,
    identityKey,
    isAligned,
    isOwnerSelected,
    readRevision,
    requestKey,
    revision,
    selectedAccount.othersWalletAccountId,
    selectorIdentity,
  ]);
  const isCurrent = useCallback(
    () =>
      !external ||
      Boolean(
        ownerAlive.current &&
        accountId &&
        selectorIdentity &&
        result?.identityKey === identityKey &&
        isExternalWalletOwnerTrusted(
          accountId,
          selectorIdentity,
          result.ownerToken,
        ) &&
        isOwnerSelected(),
      ),
    [
      accountId,
      external,
      identityKey,
      isOwnerSelected,
      result,
      selectorIdentity,
    ],
  );
  const verifyCurrent = useCallback(async () => {
    if (!external) return true;
    if (!accountId || !selectorIdentity || !isCurrent()) return false;
    try {
      const account = await backgroundApiProxy.serviceAccount.getDBAccount({
        accountId,
      });
      if (!isCurrent()) return false;
      if (getExternalAccountIdentity(account, accountId) === selectorIdentity)
        return true;
    } catch (error) {
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'earn',
          step: 'verifyExternalWalletOwner',
          reason: 'verifyFailed',
        },
        error,
      );
      if (!isCurrent()) return false;
      // An unreadable database proves nothing: check again, keep the owner
      invalidateExternalWalletOwner(accountId);
      return false;
    }
    disproveExternalWalletOwner(accountId, selectorIdentity);
    invalidateExternalWalletOwner(accountId);
    return false;
  }, [accountId, external, isCurrent, selectorIdentity]);
  const subscribe = useCallback(
    (listener: () => void) => {
      capabilityListeners.current.add(listener);
      const stopSelector = subscribeToChanges(listener);
      const stopOwner = subscribeExternalWalletOwner(listener);
      return () => {
        stopSelector();
        stopOwner();
        capabilityListeners.current.delete(listener);
      };
    },
    [subscribeToChanges],
  );
  const retry = useCallback(() => {
    if (
      !external ||
      !accountId ||
      !isSelectionCurrent() ||
      selectedAccount.othersWalletAccountId !== accountId
    )
      return Promise.resolve(false);
    if (retryRef.current?.key === requestKey) return retryRef.current.promise;
    const promise = (async () => {
      try {
        await actions.current.reloadActiveAccountInfo({
          num: 0,
          selectedAccount,
          forceReload: true,
          shouldReload: isSelectionCurrent,
        });
        if (!isSelectionCurrent()) return false;
        invalidateExternalWalletOwner(accountId);
        return true;
      } catch (error) {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'earn',
            step: 'verifyExternalWalletOwner',
            reason: 'retryFailed',
          },
          error,
        );
        return false;
      }
    })();
    retryRef.current = { key: requestKey, promise };
    void promise.then(() => {
      if (retryRef.current?.promise === promise) retryRef.current = undefined;
    });
    return promise;
  }, [
    accountId,
    actions,
    external,
    isSelectionCurrent,
    requestKey,
    selectedAccount,
  ]);
  const verified = external && isCurrent();
  const ownerToken = verified ? result?.ownerToken : undefined;
  return {
    ownerToken,
    // What reads and drafts key by: the verified owner, which a routine
    // check of the same owner keeps
    validationRevision: ownerToken ?? '',
    sharedRevision: ownerToken ?? '',
    isReady: isCurrent(),
    hasError: external && !verified && errorKey === requestKey,
    isCurrent,
    verifyCurrent,
    subscribe,
    retry,
  };
}

type IVerifiedExternalWalletOwner = ReturnType<typeof useSelectorWalletOwner>;

// Native's answer before these checks ran there: nothing to verify, every
// check passes
const UNVERIFIED_OWNER: IVerifiedExternalWalletOwner = {
  ownerToken: undefined,
  validationRevision: '',
  sharedRevision: '',
  isReady: true,
  hasError: false,
  isCurrent: () => true,
  verifyCurrent: async () => true,
  subscribe: () => () => undefined,
  retry: async () => false,
};

function useOwnerWithoutSelector(
  _accountId?: string,
): IVerifiedExternalWalletOwner {
  return UNVERIFIED_OWNER;
}

export function useVerifiedExternalWalletOwner(
  accountId?: string,
): IVerifiedExternalWalletOwner {
  const { store } = useAccountSelectorContextData();
  // The checks read the account selector, whose hooks need its store. A
  // native screen outside one keeps native's earlier answer; the web still
  // fails loudly there. A mounted screen never gains or loses its selector,
  // so the hook picked here is the same on every render
  const useOwner =
    !store && platformEnv.isNative
      ? useOwnerWithoutSelector
      : useSelectorWalletOwner;
  return useOwner(accountId);
}
