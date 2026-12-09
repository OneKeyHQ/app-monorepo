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
  getExternalAccountIdentity,
  getExternalWalletRevision,
  invalidateExternalWalletOwner,
  rememberExternalWalletOwner,
  subscribeExternalWalletOwner,
} from './externalWalletOwnerRegistry';
import { useEarnSelectorRevision } from './useEarnSelectorRevision';

function useSelectorWalletOwner(accountId?: string) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const actions = useAccountSelectorActions();
  const {
    version,
    isAligned,
    isCurrent: isSelectorCurrent,
    subscribeToChanges,
  } = useEarnSelectorRevision();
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
  const requestKey = JSON.stringify([
    accountId,
    version,
    revision,
    selectorIdentity,
  ]);
  const retryRef = useRef<
    { key: string; promise: Promise<boolean> } | undefined
  >(undefined);
  const [result, setResult] = useState<{
    requestKey: string;
    ownerToken: string;
  }>();
  const [errorKey, setErrorKey] = useState<string>();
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
      try {
        const account = await backgroundApiProxy.serviceAccount.getDBAccount({
          accountId,
        });
        if (
          !stopped &&
          getExternalAccountIdentity(account, accountId) === selectorIdentity &&
          isSelectorCurrent() &&
          readRevision() === revision
        ) {
          setResult({
            requestKey,
            ownerToken: rememberExternalWalletOwner(
              accountId,
              selectorIdentity,
            ),
          });
          return;
        }
      } catch (error) {
        // An unavailable database leaves this identity pending for retry.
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
      if (!stopped && isSelectorCurrent() && readRevision() === revision) {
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
    requestKey,
    revision,
    readRevision,
    selectedAccount.othersWalletAccountId,
    isAligned,
    isSelectorCurrent,
    selectorIdentity,
  ]);
  const isCurrent = useCallback(
    () =>
      !external ||
      Boolean(
        ownerAlive.current &&
        isAligned &&
        isSelectorCurrent() &&
        readRevision() === revision &&
        result?.requestKey === requestKey,
      ),
    [
      external,
      requestKey,
      result,
      revision,
      readRevision,
      isAligned,
      isSelectorCurrent,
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
    }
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
      !isSelectorCurrent() ||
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
          shouldReload: isSelectorCurrent,
        });
        if (!isSelectorCurrent()) return false;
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
    isSelectorCurrent,
    requestKey,
    selectedAccount,
  ]);
  return {
    ownerToken: external && isCurrent() ? result?.ownerToken : undefined,
    validationRevision: `${version}|${revision}`,
    sharedRevision: revision,
    isReady: isCurrent(),
    hasError: external && !isCurrent() && errorKey === requestKey,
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
