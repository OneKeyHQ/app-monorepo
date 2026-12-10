import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isStockTokenVariantTradable } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import type { IMarketStockTokenVariant } from '@onekeyhq/shared/types/marketV2';
import type { ISwapInitParams } from '@onekeyhq/shared/types/swap/types';

export type ISwapStockFundingAccount = NonNullable<
  ISwapInitParams['stockFunding']
>;

// Answers a default-variant choice needs about where the account can already
// pay. `peek` is what is known right now; `resolve` waits a bounded time for
// an answer nobody has asked for yet.
export type ISwapStockFundedNetworkLookup = {
  peek: (networkIds: string[]) => ReadonlySet<string> | undefined;
  resolve: (networkIds: string[]) => Promise<ReadonlySet<string> | undefined>;
};

// How long a default choice may wait for a first answer. Past it the choice
// is made without balances and is not revisited.
export const STOCK_FUNDED_NETWORKS_WAIT_MS = 3000;

// A known answer keeps deciding defaults while a newer one loads, so entering
// a stock never waits twice in one app run. Refreshed in the background once
// it is this old.
const STOCK_FUNDED_NETWORKS_REFRESH_MS = 60 * 1000;
const STOCK_FUNDED_NETWORKS_MAX_ACCOUNTS = 5;

type IFundedNetworkEntry = { funded: boolean; updatedAt: number };

const fundedNetworksByAccount = new Map<
  string,
  Map<string, IFundedNetworkEntry>
>();
const pendingRequests = new Map<string, Promise<void>>();

function hasStockFundingAccount(account: ISwapStockFundingAccount) {
  return Boolean(
    account.accountKey &&
    (account.indexedAccountId || account.otherWalletTypeAccountId),
  );
}

// Who pays for a stock, whichever network the account selector sits on. The
// account key ends in a derive type that follows the selected network, so
// comparing keys would read a network change as another account.
export function getSwapStockFundingOwnerKey(account: ISwapStockFundingAccount) {
  return account.indexedAccountId ?? account.otherWalletTypeAccountId ?? '';
}

function normalizeNetworkIds(networkIds: string[]) {
  return Array.from(new Set(networkIds.filter(Boolean))).toSorted();
}

export function getTradableStockVariantNetworkIds(
  variants: IMarketStockTokenVariant[],
) {
  return normalizeNetworkIds(
    variants.filter(isStockTokenVariantTradable).map((item) => item.networkId),
  );
}

// The funded networks among those asked about, or undefined while any of them
// has never been answered for this account.
export function peekStockFundedNetworkIds({
  account,
  networkIds,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
}): ReadonlySet<string> | undefined {
  const ids = normalizeNetworkIds(networkIds);
  // Without an account nothing is funded, and that is already final.
  if (!hasStockFundingAccount(account) || !ids.length) return new Set();
  const entries = fundedNetworksByAccount.get(account.accountKey);
  if (!entries || ids.some((id) => !entries.has(id))) return undefined;
  return new Set(ids.filter((id) => entries.get(id)?.funded));
}

function storeStockFundedNetworks({
  accountKey,
  networkIds,
  fundedNetworkIds,
}: {
  accountKey: string;
  networkIds: string[];
  fundedNetworkIds: string[];
}) {
  const entries = fundedNetworksByAccount.get(accountKey) ?? new Map();
  // Re-insert so the map keeps the most recently answered account last.
  fundedNetworksByAccount.delete(accountKey);
  fundedNetworksByAccount.set(accountKey, entries);
  const updatedAt = Date.now();
  const funded = new Set(fundedNetworkIds);
  networkIds.forEach((id) => {
    entries.set(id, { funded: funded.has(id), updatedAt });
  });
  while (fundedNetworksByAccount.size > STOCK_FUNDED_NETWORKS_MAX_ACCOUNTS) {
    const oldest = fundedNetworksByAccount.keys().next().value;
    if (oldest === undefined) break;
    fundedNetworksByAccount.delete(oldest);
  }
}

// Asks the background about the networks that have no answer yet or whose
// answer has aged. Concurrent callers for the same question share a request.
export function refreshStockFundedNetworkIds({
  account,
  networkIds,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
}): Promise<void> {
  if (!hasStockFundingAccount(account)) return Promise.resolve();
  const entries = fundedNetworksByAccount.get(account.accountKey);
  const now = Date.now();
  const staleIds = normalizeNetworkIds(networkIds).filter((id) => {
    const entry = entries?.get(id);
    return !entry || now - entry.updatedAt >= STOCK_FUNDED_NETWORKS_REFRESH_MS;
  });
  if (!staleIds.length) return Promise.resolve();
  const requestKey = `${account.accountKey}|${staleIds.join(',')}`;
  const pending = pendingRequests.get(requestKey);
  if (pending) return pending;
  const request = backgroundApiProxy.serviceSwap
    .getStockFundedPayNetworkIds({
      stockFunding: account,
      networkIds: staleIds,
    })
    .then((fundedNetworkIds) => {
      storeStockFundedNetworks({
        accountKey: account.accountKey,
        networkIds: staleIds,
        fundedNetworkIds,
      });
    })
    // A failed request leaves the question open for the next entry.
    .catch(() => undefined)
    .finally(() => {
      if (pendingRequests.get(requestKey) === request) {
        pendingRequests.delete(requestKey);
      }
    });
  pendingRequests.set(requestKey, request);
  return request;
}

// What is known now when there is an answer, otherwise the first answer if it
// arrives within the wait. Undefined means "decide without balances".
export async function resolveStockFundedNetworkIds({
  account,
  networkIds,
  waitMs = STOCK_FUNDED_NETWORKS_WAIT_MS,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
  waitMs?: number;
}): Promise<ReadonlySet<string> | undefined> {
  const refresh = refreshStockFundedNetworkIds({ account, networkIds });
  const known = peekStockFundedNetworkIds({ account, networkIds });
  if (known) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    refresh,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    }),
  ]);
  clearTimeout(timer);
  return peekStockFundedNetworkIds({ account, networkIds });
}

export function buildSwapStockFundedNetworkLookup(
  account: ISwapStockFundingAccount,
): ISwapStockFundedNetworkLookup {
  return {
    peek: (networkIds) => peekStockFundedNetworkIds({ account, networkIds }),
    resolve: (networkIds) =>
      resolveStockFundedNetworkIds({ account, networkIds }),
  };
}

export function resetStockFundedNetworksForTest() {
  fundedNetworksByAccount.clear();
  pendingRequests.clear();
}
