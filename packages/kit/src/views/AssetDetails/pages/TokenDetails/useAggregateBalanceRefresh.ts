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
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import { useTokenDetailsContext } from './TokenDetailsContext';

// Keeps the member balances of an aggregate token current while its Overview
// tab is shown. A member's own tab learns about new or settled transactions
// from its history list; the Overview has none, so it reads the account's All
// Networks history, as the wallet home does, and reads the balance of every
// member that history reports as changed.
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
  const { updateTokenDetails, requestBalanceRefresh, tokenAccountMap } =
    useTokenDetailsContext();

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
      const changedMembers = tokens.flatMap((token) => {
        const networkId = token.networkId ?? '';
        const member = {
          // An address created on this page is only in the page's own map.
          accountId:
            token.accountId ||
            tokenAccountMap[`${networkId}_${token.address}`] ||
            '',
          networkId,
        };
        return accountsWithChangedTxs.some(
          (changed) =>
            changed.accountId === member.accountId &&
            changed.networkId === member.networkId,
        )
          ? [{ member, address: token.address }]
          : [];
      });
      await Promise.all(
        changedMembers.map(async ({ member, address }) => {
          // The member's tab shows the balance it read itself.
          requestBalanceRefresh(member);
          const [data] =
            await backgroundApiProxy.serviceToken.fetchTokensDetails({
              ...member,
              contractList: [address],
            });
          if (data) {
            updateTokenDetails({ ...member, isInit: true, data });
          }
        }),
      );
    },
    [
      accountId,
      tokens,
      tokenAccountMap,
      isAllNetworks,
      requestBalanceRefresh,
      updateTokenDetails,
    ],
    {
      pollingInterval: POLLING_INTERVAL_FOR_HISTORY,
      debounced: POLLING_DEBOUNCE_INTERVAL,
      overrideIsFocused: (isPageFocused) => isPageFocused && isActive,
      // A failed read is tried again at the next interval.
      keepResultIfError: true,
    },
  );
}
