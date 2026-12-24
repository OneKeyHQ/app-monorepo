import { useMemo, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  POLLING_DEBOUNCE_INTERVAL,
  POLLING_INTERVAL_FOR_HISTORY,
} from '@onekeyhq/shared/src/consts/walletConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { useTokenDetailsContext } from './TokenDetailsContext';

// Keeps the member balances of an aggregate token current while its Overview
// tab is shown. A member's own tab learns about new or settled transactions
// from its history list; the Overview has none, so it reads the account's All
// Networks history, as the wallet home does. Whoever sees a change, this read
// or a member's history list, asks for a balance refresh, and the Overview
// reads the balance of every member that has one outstanding.
export function useAggregateBalanceRefresh({
  accountId,
  tokens,
  isAllNetworks,
  isActive,
}: {
  accountId: string;
  tokens: IAccountToken[];
  isAllNetworks: boolean | undefined;
  // The Overview is the tab in view.
  isActive: boolean;
}) {
  const {
    balanceRefreshSeq,
    requestBalanceRefresh,
    readTokenDetails,
    tokenAccountMap,
    setTokenAccountMap,
  } = useTokenDetailsContext();

  // An address created on this page is only in the page's own map.
  const members = useMemo(
    () =>
      tokens.map((token) => {
        const networkId = token.networkId ?? '';
        const accountMapKey = `${networkId}_${token.address}`;
        return {
          tokenKey: token.$key,
          tokenAddress: token.address,
          networkId,
          accountMapKey,
          accountId: token.accountId || tokenAccountMap[accountMapKey] || '',
        };
      }),
    [tokens, tokenAccountMap],
  );

  usePromiseResult(
    async () => {
      if (!isAllNetworks) {
        return;
      }
      const { accountsWithChangedTxs } =
        await backgroundApiProxy.serviceHistory.fetchAccountHistory({
          accountId,
          networkId: getNetworkIdsMap().onekeyall,
        });
      if (!accountsWithChangedTxs.length) {
        return;
      }
      // The background has folded these changes, of every network, into local
      // history, and the wallet home's own read will not report them again.
      appEventBus.emit(EAppEventBusNames.RefreshTokenList, {
        accounts: accountsWithChangedTxs,
      });
      members.forEach((member) => {
        // A member without an account had no address when the page opened. The
        // history covers this wallet account only, so a change on that network
        // names the address created since, from Receive for example.
        const changed = accountsWithChangedTxs.find(
          (item) =>
            item.networkId === member.networkId &&
            (!member.accountId || item.accountId === member.accountId),
        );
        if (!changed) {
          return;
        }
        if (!member.accountId) {
          setTokenAccountMap((prev) => ({
            ...prev,
            [member.accountMapKey]: changed.accountId,
          }));
        }
        requestBalanceRefresh(changed);
      });
    },
    [
      accountId,
      members,
      setTokenAccountMap,
      isAllNetworks,
      requestBalanceRefresh,
    ],
    {
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      debounced: POLLING_DEBOUNCE_INTERVAL,
      overrideIsFocused: (isPageFocused) => isPageFocused && isActive,
      // A failed read is tried again at the next interval.
      keepResultIfError: true,
    },
  );

  // The refresh count each member's balance was last stored for, by token key.
  const readForSeqRef = useRef<Record<string, number>>({});
  usePromiseResult(
    async () => {
      const readForSeq = readForSeqRef.current;
      await Promise.all(
        members.map(async ({ tokenKey, ...member }) => {
          const seq =
            balanceRefreshSeq[accountUtils.buildAccountValueKey(member)] ?? 0;
          if (seq <= (readForSeq[tokenKey] ?? 0)) {
            return;
          }
          try {
            const { data, isStale } = await readTokenDetails(member);
            if (data || isStale) {
              readForSeq[tokenKey] = Math.max(seq, readForSeq[tokenKey] ?? 0);
            }
          } catch (error) {
            // Still outstanding: read again at the next interval.
            defaultLogger.app.error.log(
              `Aggregate token balance refresh failed (${member.networkId}): ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }),
      );
    },
    [members, balanceRefreshSeq, readTokenDetails],
    {
      // Only for reads that failed: history does not report a change twice.
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      // A request made while a member's tab is in view waits for the Overview.
      overrideIsFocused: (isPageFocused) => isPageFocused && isActive,
    },
  );
}
