import { useCallback, useEffect, useMemo, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useEarnAccount } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isBorrowReservesPayloadUsable } from '@onekeyhq/shared/src/utils/borrowMarketsResponse';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { getBorrowReserveTokenByAddress } from '../../../components/borrowReserve.utils';

import { usePendingReserveRead } from './usePendingReserveRead';

export function useReserveAccountScope({
  isModalPage,
  routeAccountId,
  routeIndexedAccountId,
}: {
  isModalPage: boolean;
  routeAccountId?: string;
  routeIndexedAccountId?: string;
}) {
  const {
    activeAccount: { indexedAccount },
  } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });

  // Only use othersWalletAccountId (external/imported/watching wallets);
  // activeAccount.account?.id is network-specific and mismatches cross-network reserves.
  const liveAccountId = selectedAccount.othersWalletAccountId || undefined;
  // When an others wallet is selected, do not fall back to async activeAccount.indexedAccount
  // while it is still clearing from a previous HD/HW selection.
  const liveIndexedAccountId = liveAccountId
    ? undefined
    : selectedAccount.indexedAccountId || indexedAccount?.id;

  const normalizedModalAccountId = routeAccountId?.trim() || undefined;
  const hasModalRouteScope =
    isModalPage && Boolean(normalizedModalAccountId || routeIndexedAccountId);

  return {
    scopedAccountId: hasModalRouteScope
      ? normalizedModalAccountId
      : liveAccountId,
    scopedIndexedAccountId: hasModalRouteScope
      ? routeIndexedAccountId
      : liveIndexedAccountId,
  };
}

export function useBorrowReserveDetailData({
  accountId,
  networkId,
  indexedAccountId,
  provider,
  marketAddress,
  reserveAddress,
  resolveTokenMetadata = false,
}: {
  accountId?: string;
  networkId: string;
  indexedAccountId?: string;
  provider: string;
  marketAddress: string;
  reserveAddress: string;
  resolveTokenMetadata?: boolean | 'public-only';
}) {
  const normalizedAccountId = accountId?.trim() || undefined;
  const currencyInfo = useCurrency();
  const {
    earnAccount,
    refreshAccount,
    isError: isAccountError,
    isLoading: isAccountLoading,
  } = useEarnAccount({
    networkId,
    accountId: normalizedAccountId,
    indexedAccountId,
  });
  // The account the market is read with: the wallet's own on the market's
  // network. The id that came with the route names the wallet, and may be
  // another network's account of it (a Solana market opened from an EVM
  // account): held to match, the two never did, the read waited for an
  // address that could not come, and "no result, not loading" was drawn as
  // an error page (QA 078). A wallet with no account there (EVM only, on a
  // Solana market) reads the market as anyone does, with no position
  const networkAccount = earnAccount?.account;
  const isRouteAccount = Boolean(
    normalizedAccountId && networkAccount?.id === normalizedAccountId,
  );
  const isWalletAccount = Boolean(
    networkAccount &&
    !isAccountLoading &&
    indexedAccountId &&
    networkAccount.indexedAccountId === indexedAccountId,
  );
  const readAccount =
    isRouteAccount || isWalletAccount ? networkAccount : undefined;
  let accountAddress: string | undefined;
  if (readAccount) {
    accountAddress = networkUtils.isLightningNetworkByNetworkId(networkId)
      ? readAccount.addressDetail.normalizedAddress
      : readAccount.address;
  }
  const readAccountId = accountAddress ? readAccount?.id : undefined;
  const accountFailed = Boolean(
    (normalizedAccountId || indexedAccountId) && isAccountError,
  );
  // Still being looked up: the read waits, to be made once, with the account
  const isAccountPending = Boolean(
    (normalizedAccountId || indexedAccountId) &&
    !readAccountId &&
    isAccountLoading,
  );
  const detailScope = JSON.stringify([
    networkId,
    provider,
    marketAddress,
    reserveAddress,
    readAccountId,
    accountAddress,
    currencyInfo.id,
  ]);

  // The last answer, to stand through a later read of the same reserve for
  // the same account that fails
  const { read: readDetail, pending } =
    usePendingReserveRead<IBorrowReserveDetail>();
  const lastReadRef = useRef<
    { details: IBorrowReserveDetail; scope: string } | undefined
  >(undefined);
  const {
    result: detailResult,
    isLoading: isDetailLoading,
    run,
  } = usePromiseResult(
    async () => {
      if (isAccountPending || accountFailed) return undefined;
      try {
        const details = await readDetail(detailScope, () =>
          backgroundApiProxy.serviceStaking.getBorrowReserveDetails({
            networkId,
            provider,
            marketAddress,
            reserveAddress,
            ...(readAccountId
              ? {
                  accountId: readAccountId,
                  expectedAccountAddress: accountAddress,
                }
              : {}),
          }),
        );
        if (!details?.supply?.apyDetail || !details.borrow?.apyDetail) {
          throw new OneKeyLocalError('Invalid Borrow reserve detail');
        }
        return { details, scope: detailScope };
      } catch {
        // A read that fails answers for its own scope: the page shows its
        // error with a way to read again. Left unanswered, the answer of the
        // account before stayed the last one, which the page took for a read
        // still on its way, and drew its skeleton for good (QA 099: back on
        // the page after switching account, the read timed out)
        return lastReadRef.current?.scope === detailScope
          ? lastReadRef.current
          : { details: undefined, scope: detailScope };
      }
    },
    [
      networkId,
      provider,
      marketAddress,
      reserveAddress,
      readAccountId,
      accountAddress,
      isAccountPending,
      readDetail,
      accountFailed,
      detailScope,
    ],
    { watchLoading: true, revalidateOnFocus: true },
  );

  const isDetailStale = detailResult?.scope !== detailScope;
  const details =
    accountFailed || isDetailStale ? undefined : detailResult?.details;
  // Cache only the result accepted by usePromiseResult. An older request
  // can still resolve after the account has changed.
  useEffect(() => {
    if (details) lastReadRef.current = { details, scope: detailScope };
  }, [details, detailScope]);

  // On the redesigned page the verified position read already includes
  // the reserve token. Share links without a wallet still need a public read.
  const reserveTokenScopeKey =
    resolveTokenMetadata &&
    !accountFailed &&
    (resolveTokenMetadata !== 'public-only' ||
      (!isAccountPending && !readAccountId))
      ? JSON.stringify([
          networkId,
          provider,
          marketAddress,
          reserveAddress,
          readAccountId,
        ])
      : undefined;

  const { result: reserveTokenResult, run: refreshReserveToken } =
    usePromiseResult(
      async () => {
        if (!reserveTokenScopeKey) {
          return undefined;
        }

        // The page has the route's own symbol and logo to fall back on
        const reserves = await backgroundApiProxy.serviceStaking
          .getBorrowReserves({
            networkId,
            provider,
            marketAddress,
            ...(readAccountId ? { accountId: readAccountId } : {}),
          })
          .catch(() => undefined);

        return {
          scopeKey: reserveTokenScopeKey,
          token: isBorrowReservesPayloadUsable(reserves)
            ? getBorrowReserveTokenByAddress({
                reserves,
                reserveAddress,
              })
            : undefined,
        };
      },
      [
        reserveTokenScopeKey,
        networkId,
        provider,
        marketAddress,
        reserveAddress,
        readAccountId,
      ],
      { revalidateOnFocus: true },
    );
  const reserveToken =
    reserveTokenScopeKey &&
    reserveTokenResult?.scopeKey === reserveTokenScopeKey
      ? reserveTokenResult.token
      : undefined;

  const refreshData = useCallback(async () => {
    pending.clear();
    if (accountFailed) {
      await refreshAccount();
      return;
    }
    await Promise.all([run(), refreshReserveToken()]);
  }, [accountFailed, pending, refreshAccount, refreshReserveToken, run]);

  const userInfo = useMemo<IBorrowReserveDetail['userInfo'] | undefined>(
    () => details?.userInfo,
    [details],
  );

  const verifiedEarnAccount = readAccount ? earnAccount : undefined;

  return {
    earnAccount: verifiedEarnAccount,
    details,
    reserveToken,
    userInfo,
    isLoading:
      !accountFailed &&
      ((normalizedAccountId || indexedAccountId ? isAccountLoading : false) ||
        isDetailLoading ||
        isDetailStale),
    refreshData,
    refreshAccount,
  };
}
