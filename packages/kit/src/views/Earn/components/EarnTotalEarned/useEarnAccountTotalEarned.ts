import type { IAccountSelectorActiveAccountInfo } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';

import { usePortfolioEarnings } from '../../hooks/usePortfolioEarnings';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

/**
 * Total earned (PORT-01) for the account the portfolio reads, on every
 * network, as the home's hero and the legacy native overview show it. The
 * account's figures come only once the server counts every position (state
 * C); until then totalEarned is undefined and the 24h estimate stays
 * (states A and B)
 */
export function useEarnAccountTotalEarned(
  activeAccount: Pick<
    IAccountSelectorActiveAccountInfo,
    'account' | 'indexedAccount'
  >,
  options?: { enabled?: boolean },
) {
  const indexedAccountId =
    activeAccount.account?.indexedAccountId || activeAccount.indexedAccount?.id;
  const { account, refresh } = usePortfolioEarnings({
    // The ids the portfolio reads with (useEarnPortfolio)
    accountId: activeAccount.account?.id,
    networkId: getNetworkIdsMap().onekeyall,
    indexedAccountId,
    accountScope: earnPortfolioAccountScope({
      account: activeAccount.account,
      indexedAccountId,
    }),
    enabled: options?.enabled,
  });
  return { totalEarned: account, refreshTotalEarned: refresh };
}
