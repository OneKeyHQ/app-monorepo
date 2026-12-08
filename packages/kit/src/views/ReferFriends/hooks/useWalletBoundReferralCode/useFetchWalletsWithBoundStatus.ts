import { useCallback, useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { getVendorProfile } from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import type { IBatchCheckWalletV2Item } from '@onekeyhq/shared/src/referralCode/type';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';

import { useGetReferralCodeWalletInfo } from './useGetReferralCodeWalletInfo';

import type { IReferralCodeWalletInfo } from './types';

type IWalletWithWalletInfo = {
  wallet: IDBWallet;
  walletInfo: IReferralCodeWalletInfo | null;
};

type IWalletWithValidInfo = {
  wallet: IDBWallet;
  walletInfo: IReferralCodeWalletInfo;
};

export type IWalletReferralBindListStatus =
  | 'bound'
  | 'bindable'
  | 'expired'
  | 'unknown';

export type IWalletWithReferralBindStatus = {
  wallet: IDBWallet;
  // The account the status was checked for; binding signs with it.
  walletInfo: IReferralCodeWalletInfo;
  isBound: boolean;
  bindable?: boolean;
  reason?: string;
  status: IWalletReferralBindListStatus;
};

function getWalletReferralBindListStatus({
  isBound,
  bindable,
  reason,
}: {
  isBound: boolean;
  bindable?: boolean;
  reason?: string;
}): IWalletReferralBindListStatus {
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
  const getReferralCodeWalletInfo = useGetReferralCodeWalletInfo();

  const fetchWalletsWithBoundStatus = useCallback(async (): Promise<{
    walletsWithStatus: IWalletWithReferralBindStatus[];
    isWalletReadFailed: boolean;
  }> => {
    const { wallets } = await backgroundApiProxy.serviceAccount.getWallets({
      nestedHiddenWallets: false,
    });

    // Filter valid wallets (HD and OneKey hardware wallets).
    const baseValidWallets = wallets.filter(
      (w) =>
        (accountUtils.isHdWallet({ walletId: w.id }) ||
          accountUtils.isHwWallet({ walletId: w.id })) &&
        !accountUtils.isHwHiddenWallet({ wallet: w }) &&
        !getVendorProfile(w.associatedDeviceInfo?.vendor).isThirdParty,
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

    // Get wallet info for each valid wallet
    const walletInfos: IWalletWithWalletInfo[] = await Promise.all(
      validWallets.map(async (w) => {
        const info = await getReferralCodeWalletInfo(w.id);
        return { wallet: w, walletInfo: info };
      }),
    );

    // Filter wallets with valid info
    const walletsWithInfo = walletInfos.filter(
      (item): item is IWalletWithValidInfo => item.walletInfo !== null,
    );
    const isWalletReadFailed = walletsWithInfo.length < walletInfos.length;

    if (walletsWithInfo.length === 0) {
      return { walletsWithStatus: [], isWalletReadFailed };
    }

    // Build batch check items with normalized addresses
    const batchCheckItems = walletsWithInfo.map((item) => ({
      address: getNormalizedAddress(item.walletInfo),
      networkId: item.walletInfo.networkId,
    }));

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
          const fallbackStatus: IWalletWithReferralBindStatus = {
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

        const itemResult: IWalletWithReferralBindStatus = {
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
    return { walletsWithStatus: walletsWithBoundStatus, isWalletReadFailed };
  }, [getReferralCodeWalletInfo]);

  // A failed read must end the loading state: rethrowing would keep the
  // result undefined, which callers can only show as loading. A refresh that
  // fails keeps the list already loaded, so callers that ignore the flag
  // (the manual invite-code dialog) are not left without wallets.
  const lastLoadedRef = useRef<IWalletWithReferralBindStatus[] | undefined>(
    undefined,
  );
  // Only the latest read may become the list kept: an older read that
  // settles late must not bring back wallets a newer one dropped.
  const latestReadIdRef = useRef(0);
  const fetchWalletsOrReadFailure =
    useCallback(async (): Promise<IWalletsWithBoundStatusResult> => {
      latestReadIdRef.current += 1;
      const readId = latestReadIdRef.current;
      try {
        const loaded = await fetchWalletsWithBoundStatus();
        if (readId === latestReadIdRef.current) {
          lastLoadedRef.current = loaded.walletsWithStatus;
        }
        return loaded;
      } catch {
        return {
          walletsWithStatus: lastLoadedRef.current,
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
