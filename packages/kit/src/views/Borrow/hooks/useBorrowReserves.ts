import { useEffect, useSyncExternalStore } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { isBorrowReservesPayloadUsable } from '@onekeyhq/shared/src/utils/borrowMarketsResponse';
import type {
  IBorrowReserveItem,
  IBorrowReserveRequestParams,
} from '@onekeyhq/shared/types/staking';

import { shouldInvalidateAccountScopedData } from '../../../utils/accountUpdate';

export { isBorrowReservesPayloadUsable };

const inFlightReserves = new Map<string, Promise<IBorrowReserveItem>>();
let hasRegisteredAccountInvalidation = false;
let lastAccountInvalidationAt = 0;
let accountGeneration = 0;
const accountGenerationListeners = new Set<() => void>();

class BorrowReservesRequestSupersededError extends OneKeyLocalError {
  constructor() {
    super('Borrow reserves request superseded');
  }
}

export function isBorrowReservesRequestSuperseded(error: unknown) {
  return error instanceof BorrowReservesRequestSupersededError;
}

function subscribeAccountGeneration(listener: () => void) {
  accountGenerationListeners.add(listener);
  return () => accountGenerationListeners.delete(listener);
}

function getAccountGeneration() {
  return accountGeneration;
}

export function isBorrowReservesCacheReusable(updatedAt: number) {
  return updatedAt >= lastAccountInvalidationAt;
}

// Keep a response that settles in the same millisecond as an account mutation
// at the current time. The inclusive cache boundary above accepts it without
// manufacturing a future timestamp that the display cache would reject.
export function getBorrowReservesCacheUpdatedAt() {
  return Date.now();
}

function registerAccountInvalidation() {
  if (hasRegisteredAccountInvalidation) {
    return;
  }
  hasRegisteredAccountInvalidation = true;
  const clearInFlightReserves = (payload: unknown) => {
    if (!shouldInvalidateAccountScopedData(payload)) {
      return;
    }
    inFlightReserves.clear();
    lastAccountInvalidationAt = Date.now();
    accountGeneration += 1;
    accountGenerationListeners.forEach((listener) => listener());
  };
  appEventBus.on(EAppEventBusNames.WalletClear, clearInFlightReserves);
  appEventBus.on(EAppEventBusNames.WalletRemove, clearInFlightReserves);
  appEventBus.on(EAppEventBusNames.AccountRemove, clearInFlightReserves);
  appEventBus.on(EAppEventBusNames.AccountUpdate, clearInFlightReserves);
  appEventBus.on(
    EAppEventBusNames.GlobalDeriveTypeUpdate,
    clearInFlightReserves,
  );
  appEventBus.on(
    EAppEventBusNames.NetworkDeriveTypeChanged,
    clearInFlightReserves,
  );
}

function fetchBorrowReserves(
  params: IBorrowReserveRequestParams,
  options?: { forceNew?: boolean },
) {
  registerAccountInvalidation();
  const requestKey = JSON.stringify([
    params.provider,
    params.networkId,
    params.marketAddress,
    params.accountId ?? null,
  ]);
  const existingRequest = inFlightReserves.get(requestKey);
  if (existingRequest && !options?.forceNew) {
    return existingRequest;
  }
  const requestGeneration = accountGeneration;
  const request: Promise<IBorrowReserveItem> = Promise.resolve()
    .then(() => backgroundApiProxy.serviceStaking.getBorrowReserves(params))
    .then((data) => {
      if (
        requestGeneration !== accountGeneration ||
        inFlightReserves.get(requestKey) !== request
      ) {
        throw new BorrowReservesRequestSupersededError();
      }
      if (!isBorrowReservesPayloadUsable(data)) {
        throw new OneKeyLocalError('Invalid Borrow reserves response');
      }
      return data;
    });
  inFlightReserves.set(requestKey, request);
  const clearSettledRequest = () => {
    if (inFlightReserves.get(requestKey) === request) {
      inFlightReserves.delete(requestKey);
    }
  };
  void request.then(clearSettledRequest, clearSettledRequest);
  return request;
}

export const useBorrowReserves = () => {
  useEffect(registerAccountInvalidation, []);
  const accountRevision = useSyncExternalStore(
    subscribeAccountGeneration,
    getAccountGeneration,
  );
  return { fetchReserves: fetchBorrowReserves, accountRevision };
};
