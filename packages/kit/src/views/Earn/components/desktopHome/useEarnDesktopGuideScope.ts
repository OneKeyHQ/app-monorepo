import { useEffect, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useCommittedEarnScopeGuard } from '../../../Staking/hooks/useCommittedEarnScopeGuard';
import { getExternalAccountIdentity } from '../../hooks/externalWalletOwnerRegistry';

import { getDesktopGuideScope, getEarnGuideNetworkId } from './earnGuide.utils';

export type IEarnDesktopGuideScopeParams = {
  accountId?: string;
  indexedAccountId?: string;
};

type IResolvedAddress = {
  owner: ReturnType<typeof useCommittedEarnScopeGuard>;
  accountId: string;
  address?: string;
};

export function useEarnDesktopGuideScope({
  accountId,
  indexedAccountId,
}: IEarnDesktopGuideScopeParams) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const external = Boolean(
    !indexedAccountId &&
    accountId &&
    accountUtils.isExternalAccount({ accountId }),
  );
  // The Base address follows what the wallet holds, not the chain it is on
  const identity =
    external && accountId
      ? getExternalAccountIdentity(activeAccount.dbAccount, accountId)
      : undefined;
  const key = JSON.stringify([
    accountId,
    indexedAccountId,
    selectedAccount.indexedAccountId,
    selectedAccount.othersWalletAccountId,
    activeAccount.account?.id,
    activeAccount.account?.address,
    activeAccount.ready,
    identity,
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
        // A wallet with no Base address (Phantom) has its answer too: the
        // guide stays away, and nothing is asked again
        if (!stopped && isCurrent())
          setResolved({
            owner,
            accountId,
            address:
              account?.accountId === accountId
                ? account.accountAddress
                : undefined,
          });
        return;
      } catch {
        // A failed lookup remains pending and is asked again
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
