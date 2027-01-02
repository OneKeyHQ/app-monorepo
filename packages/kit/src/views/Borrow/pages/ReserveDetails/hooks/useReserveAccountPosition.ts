import { useCallback, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { isBorrowReservesPayloadUsable } from '@onekeyhq/shared/src/utils/borrowMarketsResponse';
import type {
  IBorrowBalance,
  IBorrowReserveItem,
  IBorrowToken,
} from '@onekeyhq/shared/types/staking';

import { MORPHO_MARKET_PROVIDER } from '../../../borrowMarketDisplayName';
import { hasPositiveBorrowBalance } from '../../../components/borrowBalance.utils';
import {
  getBorrowAssetByReserveAddress,
  getBorrowReserveTokenByAddress,
} from '../../../components/borrowReserve.utils';

import { usePendingReserveRead } from './usePendingReserveRead';

// One line of the page's Your position (12-04): the token, what is held of
// it and, for a supply, the rate it earns
export type IReservePositionRow = {
  token: IBorrowToken;
  balance: IBorrowBalance;
  apy?: string;
};

// What the account supplies as collateral in the market, the largest first, or
// the only collateral it takes: the Loans window starts its pair on it (P293)
export type IReserveMarketCollateral = {
  symbol: string;
  reserveAddress: string;
  contractAddress: string;
};

const fiatOf = (balance?: Partial<IBorrowBalance>) => {
  const value = new BigNumber(balance?.fiatValue ?? '');
  return value.isFinite() ? value : new BigNumber(0);
};

/**
 * What the account holds of the reserve, from the market's own list (the
 * Borrow page's My Supply and My Borrow): whether and how much it supplies
 * and borrows of it, whether it owes anything in the market (the Health
 * Factor applies) and what it supplies there as collateral. A failed read
 * keeps the last one for the same account
 */
export function useReserveAccountPosition({
  accountId,
  accountAddress,
  networkId,
  provider,
  marketAddress,
  reserveAddress,
  enabled = true,
  resolveTokenMetadata = false,
}: {
  accountId?: string;
  accountAddress?: string;
  networkId: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  enabled?: boolean;
  resolveTokenMetadata?: boolean;
}) {
  const currency = useCurrency();
  const scopeKey = JSON.stringify([
    currency.id,
    accountId ?? '',
    normalizeTaskAccountAddress(networkId, accountAddress) ?? '',
    networkId,
    provider,
    marketAddress,
  ]);
  const { read, pending } = usePendingReserveRead<IBorrowReserveItem>();
  const lastReadRef = useRef<{
    scopeKey: string;
    reserves: IBorrowReserveItem | undefined;
  }>(undefined);
  const currentScopeRef = useRef(scopeKey);
  currentScopeRef.current = scopeKey;
  const requestSequenceRef = useRef(0);

  const { result, run } = usePromiseResult(
    async () => {
      requestSequenceRef.current += 1;
      const sequence = requestSequenceRef.current;
      const isPublicMorphoPairRead =
        provider === MORPHO_MARKET_PROVIDER && !accountId && !accountAddress;
      if (
        !enabled ||
        (!isPublicMorphoPairRead && (!accountId || !accountAddress))
      ) {
        return { scopeKey, reserves: undefined };
      }
      // A partial market can identify the reserve for sharing, but only a
      // complete snapshot may supply balances or confirm an empty position.
      const failedRead = (metadata?: IBorrowReserveItem) => ({
        scopeKey,
        reserves:
          lastReadRef.current?.scopeKey === scopeKey
            ? lastReadRef.current.reserves
            : undefined,
        metadata,
        failed: true,
      });
      try {
        const reserves = await read(scopeKey, () =>
          backgroundApiProxy.serviceStaking.getBorrowReserves({
            networkId,
            provider,
            marketAddress,
            ...(accountId && accountAddress
              ? { accountId, expectedAccountAddress: accountAddress }
              : {}),
          }),
        );
        if (!isBorrowReservesPayloadUsable(reserves)) return failedRead();
        if (
          reserves.supplied.hasDroppedAssets ||
          reserves.borrowed.hasDroppedAssets
        ) {
          return failedRead(reserves);
        }
        if (
          currentScopeRef.current === scopeKey &&
          requestSequenceRef.current === sequence
        ) {
          lastReadRef.current = { scopeKey, reserves };
        }
        return { scopeKey, reserves, failed: false };
      } catch {
        return failedRead();
      }
    },
    [
      accountId,
      accountAddress,
      enabled,
      read,
      marketAddress,
      networkId,
      provider,
      scopeKey,
    ],
    { revalidateOnFocus: true },
  );

  const isReady = Boolean(
    result?.scopeKey === scopeKey &&
    (!accountId || (accountAddress && result.reserves)),
  );
  const reserves = isReady ? result?.reserves : undefined;
  const tokenSource =
    result?.scopeKey === scopeKey && 'metadata' in result
      ? (result.metadata ?? reserves)
      : reserves;
  const isError = Boolean(
    enabled && result?.scopeKey === scopeKey && result.failed,
  );

  const position = useMemo(() => {
    const supplied = getBorrowAssetByReserveAddress({
      assets: reserves?.supplied?.assets,
      reserveAddress,
    });
    const borrowed = getBorrowAssetByReserveAddress({
      assets: reserves?.borrowed?.assets,
      reserveAddress,
    });
    const hasSupplied = hasPositiveBorrowBalance(supplied?.suppliedAmount);
    const hasBorrowed = hasPositiveBorrowBalance(borrowed?.borrowedAmount);
    // Another token than this one: the loan is this token
    const collateral = (reserves?.supplied?.assets ?? [])
      .filter(
        (asset) =>
          asset !== supplied &&
          hasPositiveBorrowBalance(asset.suppliedAmount) &&
          asset.usageAsCollateral !== false &&
          asset.canBeCollateral !== false,
      )
      .toSorted(
        (a, b) =>
          fiatOf(b.suppliedAmount).comparedTo(fiatOf(a.suppliedAmount)) ?? 0,
      )[0];
    const suppliedRow: IReservePositionRow | undefined =
      supplied && hasSupplied
        ? {
            token: supplied.token,
            balance: supplied.suppliedAmount,
            apy: supplied.apyDetail?.apy,
          }
        : undefined;
    const borrowedRow: IReservePositionRow | undefined =
      borrowed && hasBorrowed
        ? { token: borrowed.token, balance: borrowed.borrowedAmount }
        : undefined;
    // A Morpho market takes one collateral, supplied there yet or not
    const supplySelf = getBorrowAssetByReserveAddress({
      assets: reserves?.supply?.assets,
      reserveAddress,
    });
    const [onlyCollateral, otherCollateral] =
      provider === MORPHO_MARKET_PROVIDER
        ? (reserves?.supply?.assets ?? []).filter(
            (asset) => asset.canBeCollateral && asset !== supplySelf,
          )
        : [];
    const pairCollateral =
      collateral ?? (otherCollateral ? undefined : onlyCollateral);
    const marketCollateral: IReserveMarketCollateral | undefined =
      pairCollateral
        ? {
            symbol: pairCollateral.token.symbol,
            reserveAddress: pairCollateral.reserveAddress,
            contractAddress: pairCollateral.token.address,
          }
        : undefined;
    return {
      reserveToken:
        resolveTokenMetadata && tokenSource
          ? getBorrowReserveTokenByAddress({
              reserves: tokenSource,
              reserveAddress,
            })
          : undefined,
      hasSupplied,
      hasBorrowed,
      supplied: suppliedRow,
      borrowed: borrowedRow,
      hasMarketDebt: (reserves?.borrowed?.assets ?? []).some((asset) =>
        hasPositiveBorrowBalance(asset.borrowedAmount),
      ),
      marketCollateral,
    };
  }, [provider, reserveAddress, reserves, resolveTokenMetadata, tokenSource]);

  const refresh = useCallback(async () => {
    pending.clear();
    await run({ alwaysSetState: true });
  }, [pending, run]);

  return { ...position, isReady, isError, scopeKey, refresh };
}
