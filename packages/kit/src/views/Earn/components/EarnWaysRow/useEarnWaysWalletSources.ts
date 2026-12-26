import { usePayTokens } from '../../pages/EarnRouter/EarnRouterPayWith';

import type { IEarnWayNeed, IEarnWaySource } from './earnWays.types';

/**
 * What the wallet holds on every network, as Pay with lists it, for a form
 * with no such list of its own: what the Receive window's swap row spends
 */
export function useEarnWaysWalletSources({
  need,
  enabled,
}: {
  need: IEarnWayNeed | undefined;
  enabled: boolean;
}): IEarnWaySource[] {
  const { heldTokens } = usePayTokens({
    accountId: need?.accountId ?? '',
    indexedAccountId: need?.indexedAccountId,
    networkId: need?.networkId ?? '',
    depositSymbol: need?.token.symbol ?? '',
    depositToken: need?.token,
    enabled,
    acrossNetworks: true,
  });
  return heldTokens;
}
