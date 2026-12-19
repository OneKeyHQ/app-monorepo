import { useEffect, useMemo, useState } from 'react';

import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';

import { buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount } from '../utils/swapColdStartTokenCacheUtils';
import {
  STOCK_FUNDED_NETWORKS_WAIT_MS,
  buildSwapStockFundedNetworkLookup,
  peekStockFundedNetworkIds,
  refreshStockFundedNetworkIds,
} from '../utils/swapStockFundedNetworks';

import type { ISwapStockFundingAccount } from '../utils/swapStockFundingEntryUtils';

// The account stock funding and funded-network lookups are keyed on: the
// selected account of the surrounding account selector.
export function useSwapStockFundingAccount(): ISwapStockFundingAccount {
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const accountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  const indexedAccountId = selectedAccount?.indexedAccountId;
  const otherWalletTypeAccountId = selectedAccount?.othersWalletAccountId;
  return useMemo(
    () => ({
      accountKey: accountKey ?? '',
      indexedAccountId,
      otherWalletTypeAccountId,
    }),
    [accountKey, indexedAccountId, otherWalletTypeAccountId],
  );
}

/**
 * Where the selected account can already pay for a stock, for the default
 * variant choice. `fundedNetworkIds` is undefined until an answer exists;
 * `isSettled` turns true once it does or once the wait is over, which is the
 * moment a default may be decided for good.
 */
export function useSwapStockFundedNetworks({
  networkIds,
  enabled = true,
}: {
  networkIds: string[];
  enabled?: boolean;
}) {
  const account = useSwapStockFundingAccount();
  const networkIdsKey = networkIds.join(',');
  const scope = `${account.accountKey}|${networkIdsKey}`;
  const lookup = useMemo(
    () => buildSwapStockFundedNetworkLookup(account),
    [account],
  );
  // Bumped when the answer for `scope` lands or its wait runs out.
  const [settled, setSettled] = useState({ scope: '' });
  // Variants on a single network leave nothing for balances to decide.
  const active = enabled && networkIds.length > 1;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    // A new object each time: the identity re-reads the cache below.
    const settle = () => {
      if (!cancelled) setSettled({ scope });
    };
    const timer = setTimeout(settle, STOCK_FUNDED_NETWORKS_WAIT_MS);
    void refreshStockFundedNetworkIds({ account, networkIds }).then(() => {
      clearTimeout(timer);
      settle();
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // networkIds is tracked through its joined key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, active, scope]);

  const fundedNetworkIds = useMemo(
    () =>
      active
        ? peekStockFundedNetworkIds({
            account,
            networkIds,
            // Once the wait for this scope is over, what is there decides.
            afterWait: settled.scope === scope,
          })
        : undefined,
    // `settled` re-reads the cache once a request has stored its answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, active, scope, settled],
  );

  return {
    lookup,
    fundedNetworkIds,
    isSettled: !active || Boolean(fundedNetworkIds) || settled.scope === scope,
  };
}
