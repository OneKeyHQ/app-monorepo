import { useMemo } from 'react';

import type { IEarnPositionTotalEarned } from '@onekeyhq/kit/src/views/Earn/hooks/usePortfolioEarnings';
import { usePortfolioEarnings } from '@onekeyhq/kit/src/views/Earn/hooks/usePortfolioEarnings';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnPositionKey } from '@onekeyhq/shared/types/earn/portfolioEarnings';

type IReserveEarningsScope = {
  networkId: string;
  // The earn account's address on the network, which owns the supply
  accountAddress?: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  symbol: string;
};

/**
 * The reserve's supply as the earnings request names it (BACKEND-REQUIREMENTS
 * §3.4): the market as its vault and, for Aave and Kamino, the reserve as
 * well. None without the account's address, which positions are joined on
 */
export function buildReserveEarningsPosition({
  networkId,
  accountAddress,
  provider,
  marketAddress,
  reserveAddress,
  symbol,
}: IReserveEarningsScope): IEarnPositionKey | undefined {
  if (!accountAddress || !provider || !marketAddress || !symbol) {
    return undefined;
  }
  const isKeyedByReserve =
    Boolean(reserveAddress) &&
    !earnUtils.isMorphoProvider({ providerName: provider });
  return {
    networkId,
    accountAddress,
    provider,
    symbol,
    vault: marketAddress,
    ...(isKeyedByReserve ? { reserveAddress } : {}),
    category: 'lending',
  };
}

/**
 * The reserve page's Total earned (RESERVE-TOTAL-EARNED): the server's figure
 * for the account's supply of this reserve, as the vault page reads its
 * holding's. Undefined keeps the 24h estimate (state A: switch off, loading,
 * failed, not covered, or nothing asked)
 */
export function useReserveTotalEarned({
  accountId,
  indexedAccountId,
  enabled,
  ...scope
}: IReserveEarningsScope & {
  accountId?: string;
  indexedAccountId?: string;
  enabled: boolean;
}): IEarnPositionTotalEarned | undefined {
  const {
    networkId,
    accountAddress,
    provider,
    marketAddress,
    reserveAddress,
    symbol,
  } = scope;
  const position = useMemo(
    () =>
      enabled
        ? buildReserveEarningsPosition({
            networkId,
            accountAddress,
            provider,
            marketAddress,
            reserveAddress,
            symbol,
          })
        : undefined,
    [
      accountAddress,
      enabled,
      marketAddress,
      networkId,
      provider,
      reserveAddress,
      symbol,
    ],
  );
  const positions = useMemo(() => (position ? [position] : []), [position]);
  const { getPosition } = usePortfolioEarnings({
    accountId,
    networkId,
    indexedAccountId,
    positions,
    enabled: positions.length > 0,
  });
  return useMemo(
    () =>
      position
        ? getPosition({
            networkId: position.networkId,
            provider: position.provider,
            vault: position.vault,
            reserveAddress: position.reserveAddress,
            symbol: position.symbol,
            category: position.category,
          })
        : undefined,
    [getPosition, position],
  );
}
