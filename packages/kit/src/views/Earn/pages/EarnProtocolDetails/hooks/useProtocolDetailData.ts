import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { keepFirstFrame } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache';
import { buildEarnRewardTokensSnapshot } from '@onekeyhq/kit/src/views/Staking/components/UniversalStake/useEarnRewardTokens';
import { useEarnAccount } from '@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount';
import {
  buildEarnProtocolInfo,
  buildEarnTokenInfo,
} from '@onekeyhq/kit/src/views/Staking/utils/utils';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isRequestCanceledError } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

export function useProtocolDetailData({
  accountId,
  networkId,
  indexedAccountId,
  symbol,
  provider,
  vault,
  includeAccountContext = false,
  validatePositionAccount = false,
  revalidateOnFocus = false,
}: {
  accountId: string;
  networkId: string;
  indexedAccountId: string | undefined;
  symbol: string;
  provider: string;
  vault: string | undefined;
  // Sends the account address with the detail request, which makes the server
  // return this account's portfolio/rewards/balance and enqueue a position
  // refresh. The phone Portfolio and the wide EtherFi campaign card consume
  // these details. The wide deposit form gets its data from /earn/v1/manage-page.
  includeAccountContext?: boolean;
  validatePositionAccount?: boolean;
  revalidateOnFocus?: boolean;
}) {
  const { locale } = useIntl();
  const { id: currencyId } = useCurrency();
  const {
    earnAccount,
    refreshAccount,
    isLoading: isAccountLoading,
  } = useEarnAccount({
    networkId,
    accountId,
    indexedAccountId,
    btcOnlyTaproot: true,
  });

  // The Pendle catalog only includes matured markets held by the queried account.
  const usesAccount = includeAccountContext || validatePositionAccount;
  const accountForValidationOnly =
    validatePositionAccount && !includeAccountContext;
  const requestAccountId = validatePositionAccount
    ? earnAccount?.accountId
    : accountId;
  const expectedAccountAddress = usesAccount
    ? earnAccount?.accountAddress || undefined
    : undefined;
  const isAccountScopePending =
    usesAccount &&
    Boolean(accountId || indexedAccountId) &&
    isAccountLoading === true &&
    !expectedAccountAddress;
  // An indexed account can keep the same ID while its derived address changes.
  // Scope both the visible result and in-flight requests to the resolved address.
  const accountScopeKey = usesAccount
    ? [
        requestAccountId,
        indexedAccountId,
        expectedAccountAddress,
        accountForValidationOnly ? 'position' : 'detail',
      ].join('|')
    : undefined;

  // One request identity per set of fetch inputs. usePromiseResult resets the
  // result the moment the swr key changes but starts the new fetch only once
  // the screen is focused again, so a page left open in another tab while the
  // account switches sits on "no result, not loading" until refocus. Tracking
  // which identity last settled (and whether it failed) lets the page tell
  // that gap apart from a fetch that really failed (OK-63175).
  const requestKey = [
    networkId,
    symbol,
    provider,
    vault ?? '',
    locale,
    currencyId,
    accountScopeKey ?? '',
  ].join('|');
  const requestKeyRef = useRef(requestKey);
  requestKeyRef.current = requestKey;
  const settledRequestKeyRef = useRef<string | undefined>(undefined);
  const failedRequestKeyRef = useRef<string | undefined>(undefined);
  const requestGenerationRef = useRef(0);

  const {
    result: detailInfo,
    isLoading: isDetailLoading,
    run,
  } = usePromiseResult(
    async () => {
      requestGenerationRef.current += 1;
      const requestGeneration = requestGenerationRef.current;
      if (isAccountScopePending) {
        return undefined;
      }
      const startedRequestKey = requestKeyRef.current;
      try {
        if (
          validatePositionAccount &&
          (!requestAccountId || !expectedAccountAddress)
        ) {
          throw new OneKeyLocalError('Earn position account is unavailable');
        }
        const result =
          await backgroundApiProxy.serviceStaking.getProtocolDetailsV2({
            networkId,
            symbol,
            provider,
            vault,
            ...(expectedAccountAddress
              ? {
                  accountId: requestAccountId,
                  indexedAccountId,
                  expectedAccountAddress,
                }
              : {}),
            ...(accountForValidationOnly
              ? { accountForValidationOnly: true }
              : {}),
          });
        if (
          requestKeyRef.current === startedRequestKey &&
          requestGenerationRef.current === requestGeneration
        ) {
          settledRequestKeyRef.current = startedRequestKey;
          failedRequestKeyRef.current = undefined;
        }
        return result;
      } catch (error) {
        const canceled = isRequestCanceledError(error);
        if (
          requestKeyRef.current === startedRequestKey &&
          requestGenerationRef.current === requestGeneration
        ) {
          settledRequestKeyRef.current = startedRequestKey;
          failedRequestKeyRef.current = startedRequestKey;
        }
        if (canceled) {
          return undefined;
        }
        throw error;
      }
    },
    // Locale and currency invalidate interceptor-owned request headers even
    // though getProtocolDetailsV2 does not receive them as explicit params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      networkId,
      symbol,
      provider,
      vault,
      locale,
      currencyId,
      accountScopeKey,
      isAccountScopePending,
      validatePositionAccount,
    ],
    {
      watchLoading: true,
      undefinedResultIfError: validatePositionAccount,
      revalidateOnFocus: revalidateOnFocus && Boolean(expectedAccountAddress),
      swrKey: swrKeys.earnProtocolDetail({
        networkId,
        symbol,
        provider,
        vault,
        locale,
        currencyId,
        accountScopeKey,
      }),
      // Account-scoped responses carry balances and rewards; keep them in
      // memory only rather than persisting them alongside the shared protocol
      // response.
      swrShouldPersist: (result) =>
        !usesAccount &&
        Boolean(result?.protocol || result?.subscriptionValue?.token),
    },
  );

  const retryDetail = useCallback(async () => {
    await refreshAccount();
    await run();
  }, [refreshAccount, run]);

  // The inline form can read this snapshot on its first render.
  const rewardTokensSnapshot = useMemo(
    () =>
      buildEarnRewardTokensSnapshot(
        { networkId, providerName: provider, symbol, vault },
        detailInfo,
      ),
    [detailInfo, networkId, provider, symbol, vault],
  );
  useLayoutEffect(() => {
    if (rewardTokensSnapshot) {
      keepFirstFrame(rewardTokensSnapshot.key, rewardTokensSnapshot.tokens);
    }
  }, [rewardTokensSnapshot]);

  // Shared with the positions card's Redeem, which reads the detail itself
  // to open the order picker.
  const tokenInfo = useMemo<IEarnTokenInfo | undefined>(
    () =>
      buildEarnTokenInfo({
        detailInfo,
        networkId,
        provider,
        vault,
        accountId: accountId ?? '',
      }),
    [detailInfo, networkId, provider, vault, accountId],
  );

  const protocolInfo = useMemo<IProtocolInfo | undefined>(
    () =>
      earnAccount
        ? buildEarnProtocolInfo({
            detailInfo,
            earnAccount,
            provider,
            symbol,
            vault,
          })
        : undefined,
    [detailInfo, earnAccount, provider, symbol, vault],
  );

  // No result yet for the current inputs and no fetch has settled for them:
  // the fetch is either in flight or waiting for focus. Reported as loading
  // so the page shows its skeleton instead of an error it cannot know about.
  const isDetailPending =
    detailInfo === undefined && settledRequestKeyRef.current !== requestKey;
  // The fetch for exactly these inputs ran and failed; a refresh clears it.
  const isError =
    detailInfo === undefined &&
    !isDetailLoading &&
    failedRequestKeyRef.current === requestKey;

  return {
    locale,
    currencyId,
    earnAccount,
    detailInfo,
    rewardTokensSnapshot,
    tokenInfo,
    protocolInfo,
    // Only include account loading if we actually have an account to load
    // Otherwise detail loading alone is enough
    isLoading:
      (accountId || indexedAccountId ? isAccountLoading : false) ||
      isDetailLoading ||
      isDetailPending,
    isError,
    refreshData: run,
    refreshAccount,
    retryDetail,
  };
}
