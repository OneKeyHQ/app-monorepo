import { useEffect, useState, useSyncExternalStore } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';

import { getDesktopGuideScope, getEarnGuideNetworkId } from './earnGuide.utils';
import {
  getExternalGuideScopeSnapshot,
  subscribeExternalGuideScope,
  verifyExternalGuideScope,
} from './externalGuideScopeRegistry';

export type IEarnDesktopGuideScopeParams = {
  accountId?: string;
  indexedAccountId?: string;
};

type IResolvedAddress = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  accountId: string;
  address: string;
};

export function useEarnDesktopGuideScope({
  accountId,
  indexedAccountId,
}: IEarnDesktopGuideScopeParams) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { generation } = useSyncExternalStore(
    subscribeExternalGuideScope,
    getExternalGuideScopeSnapshot,
    getExternalGuideScopeSnapshot,
  );
  const external = Boolean(
    !indexedAccountId &&
    accountId &&
    accountUtils.isExternalAccount({ accountId }),
  );
  const key = JSON.stringify([
    accountId,
    indexedAccountId,
    selectedAccount.indexedAccountId,
    selectedAccount.othersWalletAccountId,
    activeAccount.account?.id,
    activeAccount.account?.address,
    activeAccount.ready,
    external ? generation : undefined,
  ]);
  const owner = useCommittedEarnScopeGuard(key);
  const [resolved, setResolved] = useState<IResolvedAddress>();

  useEffect(() => {
    if (
      !external ||
      !accountId ||
      !activeAccount.ready ||
      activeAccount.account?.id !== accountId ||
      selectedAccount.othersWalletAccountId !== accountId
    )
      return undefined;
    const isCurrent = owner.capture();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resolve = async () => {
      try {
        const account = await backgroundApiProxy.serviceStaking.getEarnAccount({
          accountId,
          networkId: getEarnGuideNetworkId(),
        });
        const result = getDesktopGuideScope({
          accountId,
          baseAccountId: account?.accountId,
          baseAddress: account?.accountAddress,
        });
        if (
          !stopped &&
          isCurrent() &&
          !result.isPending &&
          verifyExternalGuideScope(generation, result.scope) &&
          account?.accountAddress
        ) {
          setResolved({ owner, accountId, address: account.accountAddress });
          return;
        }
      } catch {
        // A failed lookup remains pending and retries without using old data.
      }
      if (!stopped && isCurrent())
        timer = setTimeout(() => void resolve(), 8000);
    };
    void resolve();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    accountId,
    activeAccount.account?.id,
    activeAccount.ready,
    external,
    generation,
    owner,
    selectedAccount.othersWalletAccountId,
  ]);

  const current = resolved?.owner === owner ? resolved : undefined;
  return getDesktopGuideScope({
    accountId,
    indexedAccountId,
    baseAccountId: current?.accountId,
    baseAddress: current?.address,
    accountLoading: external && !current,
  });
}
