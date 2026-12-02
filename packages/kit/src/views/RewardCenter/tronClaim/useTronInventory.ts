import { useCallback, useEffect, useRef } from 'react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../../hooks/usePromiseResult';

import { getMsUntilTronClaimReset } from './tronIssuanceState';
import { readTronPool, rememberTronPool } from './tronPoolCache';

import type { ITronClaimOwner } from './tronIssuanceState';

// What `/api/tronRent/isReceived` answers for one address.
type ITronInventoryResponse = {
  totalReceivedLimit: number;
  remaining: number;
  isReceived: boolean;
  monthIPLimit: number;
  monthIPRemain: number;
  monthLimit: number;
  monthRemain: number;
  error?: string;
  success: boolean;
};

// What a confirmed claim changes in the inventory of the claiming address.
function applyTronClaim<T extends ITronInventoryResponse>(inventory: T): T {
  return {
    ...inventory,
    isReceived: true,
    remaining: Math.max(0, inventory.remaining - 1),
    monthRemain: Math.max(0, inventory.monthRemain - 1),
    monthIPRemain: Math.max(0, inventory.monthIPRemain - 1),
  };
}

// The free-claim inventory of the resolved address: today's shared pool, and
// the claim state and monthly quota of the address itself.
export function useTronInventory({
  account,
  network,
  claimSource,
  isTargetResolved,
  poolNetworkId,
}: {
  account: INetworkAccount | undefined;
  network: IServerNetwork | undefined;
  claimSource: string;
  isTargetResolved: boolean;
  poolNetworkId: string;
}) {
  // Reads that were sent and have not been answered yet. A claim that lands
  // in the meantime makes their answer out of date.
  const readsInFlightRef = useRef(0);

  const {
    result: lastRead,
    setResult: setLastRead,
    isLoading,
    run: refresh,
  } = usePromiseResult(
    async () => {
      if (!account || !network) {
        return;
      }

      // Every outcome names the account it belongs to, a failure included.
      // That is how the view tells "the request for this account has come
      // back" from "nothing has been asked for this account yet": the second
      // must read as loading, or the no-inventory state and its retry button
      // flash for a frame on every account change.
      const owner = { accountId: account.id, networkId: network.id };
      const start = Date.now();

      readsInFlightRef.current += 1;
      try {
        const resp =
          await backgroundApiProxy.serviceAccountProfile.sendProxyRequestWithTrxRes<ITronInventoryResponse>(
            {
              networkId: network.id,
              body: {
                method: 'post',
                url: '/api/tronRent/isReceived',
                data: {
                  fromAddress: account.address,
                  sourceFlag: claimSource,
                },
                params: {},
              },
            },
          );

        const end = Date.now();
        if (end - start < 800) {
          await timerUtils.wait(800 - (end - start));
        }
        if (!resp || resp.success === false) {
          defaultLogger.reward.subsidy.tronInventoryReadFailed({
            networkId: network.id,
            isRejectedByBody: true,
          });
          return { ...owner, failed: true as const };
        }
        return { ...resp, ...owner };
      } catch (error) {
        // The proxy has already reported the error to the user.
        defaultLogger.reward.subsidy.tronInventoryReadFailed({
          networkId: network.id,
          isRejectedByBody: false,
          error,
        });
        return { ...owner, failed: true as const };
      } finally {
        readsInFlightRef.current -= 1;
      }
    },
    [account, claimSource, network],
    {
      watchLoading: true,
      revalidateOnFocus: true,
      undefinedResultIfError: true,
    },
  );

  // The read of an earlier address says nothing about this one.
  const settledRead =
    lastRead &&
    lastRead.accountId === account?.id &&
    lastRead.networkId === network?.id
      ? lastRead
      : undefined;
  const inventory =
    settledRead && !('failed' in settledRead) ? settledRead : undefined;

  // Loading covers three stretches: the selected account is being resolved,
  // its request has not started yet, and the request is in flight. Without
  // the first two the view would flash its "no inventory", "add account" and
  // retry states for a frame before the request begins.
  const isPending =
    isLoading ||
    !isTargetResolved ||
    Boolean(account && network && !settledRead);

  useEffect(() => {
    if (inventory) {
      rememberTronPool(inventory.networkId, {
        remaining: inventory.remaining,
        total: inventory.totalReceivedLimit,
      });
    }
  }, [inventory]);
  const pool = inventory
    ? { remaining: inventory.remaining, total: inventory.totalReceivedLimit }
    : readTronPool(poolNetworkId);

  // An inventory on screen is read again when its claim day ends.
  useEffect(() => {
    if (!inventory) return;
    const timer = setTimeout(() => {
      defaultLogger.reward.subsidy.tronClaimDayReset({
        reason: 'inventoryTimer',
        hadInventory: true,
      });
      void refresh();
    }, getMsUntilTronClaimReset(Date.now()));
    return () => clearTimeout(timer);
  }, [inventory, refresh]);

  // Writes a confirmed claim of `owner` into its inventory, when that is the
  // one on record.
  const applyConfirmedClaim = useCallback(
    (owner: ITronClaimOwner) => {
      setLastRead((current) =>
        current &&
        !('failed' in current) &&
        current.accountId === owner.accountId &&
        current.networkId === owner.networkId
          ? applyTronClaim(current)
          : current,
      );
    },
    [setLastRead],
  );

  const hasReadInFlight = useCallback(() => readsInFlightRef.current > 0, []);

  return {
    inventory,
    pool,
    isLoading,
    isPending,
    refresh,
    applyConfirmedClaim,
    hasReadInFlight,
  };
}
