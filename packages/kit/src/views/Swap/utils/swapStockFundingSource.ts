import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { getTokenIdentityKey } from '../hooks/swapStockChannelUtils';

import type { ISwapStockFundingAccount } from './swapStockFundedNetworks';

// Finding the stable coin that can fund a pay token scans the account's
// holdings on every network, which takes several seconds cold, and the
// background keeps a scan for a minute only. The last answer is kept here so
// the top-up button and the funding swap it opens both act on it at once
// instead of each waiting for a scan of their own.
type IStockFundingSourceEntry = { token?: ISwapToken; updatedAt: number };

// How old a remembered source may be and still open the funding swap with.
// The source only decides which token From starts on; its balance and quote
// are loaded fresh by the swap itself.
export const STOCK_FUNDING_SOURCE_REUSE_MS = 3 * 60 * 1000;
const STOCK_FUNDING_SOURCE_MAX_ENTRIES = 20;

const sources = new Map<string, IStockFundingSourceEntry>();
const pendingRequests = new Map<string, Promise<ISwapToken | undefined>>();

type IStockFundingSourceQuery = {
  account: ISwapStockFundingAccount;
  toToken: ISwapToken;
};

function getStockFundingSourceKey({
  account,
  toToken,
}: IStockFundingSourceQuery) {
  return `${account.accountKey}|${getTokenIdentityKey(toToken)}`;
}

// The last answer for this account and pay token: `token` is undefined when
// the account had nothing to fund it with. Undefined when never answered.
export function peekStockFundingSource(
  query: IStockFundingSourceQuery,
): IStockFundingSourceEntry | undefined {
  return sources.get(getStockFundingSourceKey(query));
}

// Asks the background and remembers the answer. Concurrent callers share one
// request; a failure rejects and leaves the last answer in place.
export function refreshStockFundingSource(
  query: IStockFundingSourceQuery,
): Promise<ISwapToken | undefined> {
  const key = getStockFundingSourceKey(query);
  const pending = pendingRequests.get(key);
  if (pending) return pending;
  const request = backgroundApiProxy.serviceSwap
    .getStockFundingFromToken({
      stockFunding: query.account,
      toToken: query.toToken,
    })
    .then((token) => {
      // Re-insert so the map keeps the most recently answered entry last.
      sources.delete(key);
      sources.set(key, { token, updatedAt: Date.now() });
      while (sources.size > STOCK_FUNDING_SOURCE_MAX_ENTRIES) {
        const oldest = sources.keys().next().value;
        if (oldest === undefined) break;
        sources.delete(oldest);
      }
      return token;
    })
    .finally(() => {
      if (pendingRequests.get(key) === request) pendingRequests.delete(key);
    });
  pendingRequests.set(key, request);
  return request;
}

// The source to start the funding swap on: a recently remembered one when
// there is one, otherwise a fresh answer. A remembered "nothing" is asked
// again, since funds may have arrived since.
export function resolveStockFundingSource(
  query: IStockFundingSourceQuery,
): Promise<ISwapToken | undefined> {
  const known = peekStockFundingSource(query);
  if (
    known?.token &&
    Date.now() - known.updatedAt <= STOCK_FUNDING_SOURCE_REUSE_MS
  ) {
    return Promise.resolve(known.token);
  }
  return refreshStockFundingSource(query);
}

export function resetStockFundingSourcesForTest() {
  sources.clear();
  pendingRequests.clear();
}
