import { useCallback, useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IBatchCheckWalletV2Item } from '@onekeyhq/shared/src/referralCode/type';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';

import { lookupReferralCodeWallet } from './useGetReferralCodeWalletInfo';

import type { IReferralCodeWalletInfo } from './types';
import type { IReferralCodeWalletLookup } from './useGetReferralCodeWalletInfo';

// Upper bound on sending queued creation records before the bind check, so an
// unreachable server does not keep the wallet list loading.
const CREATION_RECORDS_TIMEOUT_MS = 5000;

type IWalletWithValidInfo = {
  wallet: IDBWallet;
  walletInfo: IReferralCodeWalletInfo;
};

export type IWalletReferralBindListStatus =
  | 'bound'
  | 'bindable'
  | 'expired'
  | 'unknown'
  // Third-party hardware without a first EVM address: listed, but it cannot
  // bind until that address is created.
  | 'noAddress';

export type IWalletWithCheckedBindStatus = {
  wallet: IDBWallet;
  // The account the status was checked for; binding signs with it.
  walletInfo: IReferralCodeWalletInfo;
  isBound: boolean;
  bindable?: boolean;
  reason?: string;
  status: Exclude<IWalletReferralBindListStatus, 'noAddress'>;
};

export type IWalletWithReferralBindStatus =
  | IWalletWithCheckedBindStatus
  | {
      wallet: IDBWallet;
      walletInfo?: undefined;
      isBound: false;
      status: 'noAddress';
    };

function getWalletReferralBindListStatus({
  isBound,
  bindable,
  reason,
}: {
  isBound: boolean;
  bindable?: boolean;
  reason?: string;
}): IWalletWithCheckedBindStatus['status'] {
  if (isBound) {
    return 'bound';
  }
  if (reason === 'exceeded_bind_window') {
    return 'expired';
  }
  if (bindable !== true) {
    return 'unknown';
  }
  return 'bindable';
}

function getNormalizedAddress({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}) {
  return (
    normalizeTokenContractAddress({
      networkId,
      contractAddress: address,
    }) || address
  );
}

type IWalletsWithBoundStatusResult = {
  walletsWithStatus: IWalletWithReferralBindStatus[] | undefined;
  // The wallet list, or the account of at least one wallet that can take a
  // code, could not be read. Such a wallet is left out of the list, so an
  // empty or all-unavailable list does not mean there is nothing to bind.
  isWalletReadFailed: boolean;
};

export function useFetchWalletsWithBoundStatus() {
  const fetchWalletsWithBoundStatus = useCallback(async (): Promise<{
    walletsWithStatus: IWalletWithReferralBindStatus[];
    isWalletReadFailed: boolean;
  }> => {
    const { wallets } = await backgroundApiProxy.serviceAccount.getWallets({
      nestedHiddenWallets: false,
    });

    // Filter valid wallets (HD and hardware wallets, including Ledger, Trezor
    // and Keystone; hidden wallets excluded). A mocked wallet is the empty
    // standard parent a hidden-only hardware setup leaves behind: it has no
    // accounts and cannot create one, like the wallet menu and the
    // creation-record migration treat it.
    const baseValidWallets = wallets.filter(
      (w) =>
        (accountUtils.isHdWallet({ walletId: w.id }) ||
          accountUtils.isHwWallet({ walletId: w.id })) &&
        !w.isMocked &&
        !accountUtils.isHwHiddenWallet({ wallet: w }),
    );

    // Exclude deactivated Bot Wallets — referral binding requires receiving
    // signed messages and is not allowed on deactivated wallets.
    const deactivationFlags = await Promise.all(
      baseValidWallets.map(async (w) => {
        if (!accountUtils.isBotWallet({ walletId: w.id })) {
          return false;
        }
        return backgroundApiProxy.serviceAccount.isBotWalletDeactivated({
          walletId: w.id,
        });
      }),
    );
    const validWallets = baseValidWallets.filter(
      (_, index) => !deactivationFlags[index],
    );

    // Early return if no valid wallets
    if (validWallets.length === 0) {
      return { walletsWithStatus: [], isWalletReadFailed: false };
    }

    const lookups: { wallet: IDBWallet; lookup: IReferralCodeWalletLookup }[] =
      await Promise.all(
        validWallets.map(async (w) => ({
          wallet: w,
          lookup: await lookupReferralCodeWallet(w.id),
        })),
      );
    const walletsWithInfo: IWalletWithValidInfo[] = lookups.flatMap(
      ({ wallet, lookup }) =>
        lookup.status === 'ready'
          ? [{ wallet, walletInfo: lookup.walletInfo }]
          : [],
    );
    // A wallet without an EVM address is listed as such, not as a failed read.
    const isWalletReadFailed = lookups.some(
      ({ lookup }) => lookup.status === 'unavailable',
    );
    // Keeps the wallet list order; wallets without a checked status drop out.
    const toListOrder = (checked: IWalletWithCheckedBindStatus[]) =>
      lookups.flatMap(({ wallet, lookup }): IWalletWithReferralBindStatus[] => {
        if (lookup.status === 'noAddress') {
          return [{ wallet, isBound: false, status: 'noAddress' }];
        }
        return checked.filter((item) => item.wallet.id === wallet.id);
      });

    if (walletsWithInfo.length === 0) {
      return { walletsWithStatus: toListOrder([]), isWalletReadFailed };
    }

    // Build batch check items with normalized addresses
    const batchCheckItems = walletsWithInfo.map((item) => ({
      address: getNormalizedAddress(item.walletInfo),
      networkId: item.walletInfo.networkId,
    }));

    // The server judges the bind window by the wallets' creation times: joins
    // the startup migration, or sends what is still queued (an address added
    // outside the bind dialog).
    await resolveBeforeTimeout(
      backgroundApiProxy.serviceReferralCode
        .migrateCreationRecordsIfNeeded()
        .catch(() => undefined),
      CREATION_RECORDS_TIMEOUT_MS,
    );

    // The V2 API is authoritative because it carries both bound and bind-window status.
    let batchV2Result: Record<string, IBatchCheckWalletV2Item> = {};
    let didFetchStatus = false;
    try {
      batchV2Result =
        await backgroundApiProxy.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2(
          batchCheckItems,
        );
      didFetchStatus = true;
    } catch {
      // Treat missing V2 status as unknown instead of using legacy local state.
    }

    // Build UI-only status; do not update local binding data here.
    const walletsWithBoundStatus = await Promise.all(
      walletsWithInfo.map(async (item) => {
        const normalizedAddress = getNormalizedAddress(item.walletInfo);
        const v2Item =
          batchV2Result[`${item.walletInfo.networkId}:${normalizedAddress}`];
        if (!didFetchStatus || !v2Item) {
          const fallbackStatus: IWalletWithCheckedBindStatus = {
            wallet: item.wallet,
            walletInfo: item.walletInfo,
            isBound: false,
            status: 'unknown',
          };
          return fallbackStatus;
        }

        const isBound = Boolean(
          v2Item.bound || v2Item.reason === 'already_bound',
        );
        const isExpired = v2Item.reason === 'exceeded_bind_window';
        const bindable = !isBound && !isExpired;
        const bindWindowReason = isBound ? undefined : v2Item.reason;

        const itemResult: IWalletWithCheckedBindStatus = {
          wallet: item.wallet,
          walletInfo: item.walletInfo,
          isBound,
          bindable,
          reason: bindWindowReason,
          status: getWalletReferralBindListStatus({
            isBound,
            bindable,
            reason: bindWindowReason,
          }),
        };
        return itemResult;
      }),
    );
    return {
      walletsWithStatus: toListOrder(walletsWithBoundStatus),
      isWalletReadFailed,
    };
  }, []);

  // A failed read must end the loading state: rethrowing would keep the
  // result undefined, which callers can only show as loading. A refresh that
  // fails keeps the list already loaded, so callers that ignore the flag
  // (the manual invite-code dialog) are not left without wallets.
  // Only the latest read may become the list kept: an older read that
  // settles late must not bring back wallets a newer one dropped.
  const keptRef = useRef<{
    readId: number;
    list: IWalletWithReferralBindStatus[] | undefined;
  }>({ readId: 0, list: undefined });
  const fetchWalletsOrReadFailure =
    useCallback(async (): Promise<IWalletsWithBoundStatusResult> => {
      keptRef.current.readId += 1;
      const { readId } = keptRef.current;
      try {
        const loaded = await fetchWalletsWithBoundStatus();
        if (readId === keptRef.current.readId) {
          keptRef.current.list = loaded.walletsWithStatus;
        }
        return loaded;
      } catch {
        return {
          walletsWithStatus: keptRef.current.list,
          isWalletReadFailed: true,
        };
      }
    }, [fetchWalletsWithBoundStatus]);

  const {
    result,
    isLoading,
    run: refreshWalletsWithStatus,
  } = usePromiseResult(fetchWalletsOrReadFailure, [fetchWalletsOrReadFailure]);
  const walletsWithStatus = result?.walletsWithStatus;
  const isWalletReadFailed = result?.isWalletReadFailed ?? false;

  // Bot wallet activate/deactivate emits WalletUpdate; refresh so the
  // referral binding picker excludes/includes the wallet without requiring
  // a navigation reload.
  useEffect(() => {
    appEventBus.on(EAppEventBusNames.WalletUpdate, refreshWalletsWithStatus);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, refreshWalletsWithStatus);
    };
  }, [refreshWalletsWithStatus]);

  return {
    walletsWithStatus,
    isWalletReadFailed,
    isLoading,
    refreshWalletsWithStatus,
  };
}
