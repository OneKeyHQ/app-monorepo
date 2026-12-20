import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { isStockTokenVariantTradable } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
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

// How long an answer may decide a default on its own. Past it the next entry
// waits for a fresh one, as a first entry does, and falls back to the aged
// answer only when that does not arrive in time.
const STOCK_FUNDED_NETWORKS_REFRESH_MS = 60 * 1000;
const STOCK_FUNDED_NETWORKS_MAX_ACCOUNTS = 5;

type IFundedNetworkEntry = { funded: boolean; updatedAt: number };

const fundedNetworksByAccount = new Map<
  string,
  Map<string, IFundedNetworkEntry>
>();
const pendingRequests = new Map<string, Promise<void>>();

export function hasStockFundingAccount(account: ISwapStockFundingAccount) {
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
// has no answer for this account that is recent enough to decide with.
// `afterWait` is for when the wait for fresh answers is over: answers past
// that age count too, and a network still without one counts as not funded,
// so a slow network does not hide what the others already said. Undefined
// then means no network has an answer at all.
export function peekStockFundedNetworkIds({
  account,
  networkIds,
  afterWait = false,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
  afterWait?: boolean;
}): ReadonlySet<string> | undefined {
  const ids = normalizeNetworkIds(networkIds);
  // Without an account nothing is funded, and with fewer than two networks
  // balances cannot change the pick: both are already final.
  if (!hasStockFundingAccount(account) || ids.length < 2) return new Set();
  const entries = fundedNetworksByAccount.get(account.accountKey);
  const now = Date.now();
  const isKnown = (id: string) => {
    const entry = entries?.get(id);
    return Boolean(
      entry &&
      (afterWait || now - entry.updatedAt < STOCK_FUNDED_NETWORKS_REFRESH_MS),
    );
  };
  const knownIds = ids.filter(isKnown);
  if (afterWait ? !knownIds.length : knownIds.length < ids.length) {
    return undefined;
  }
  return new Set(knownIds.filter((id) => entries?.get(id)?.funded));
}

function storeStockFundedNetworks({
  accountKey,
  networkIds,
  fundedNetworkIds,
  failedNetworkIds,
}: {
  accountKey: string;
  networkIds: string[];
  fundedNetworkIds: string[];
  failedNetworkIds: string[];
}) {
  const entries = fundedNetworksByAccount.get(accountKey) ?? new Map();
  // Re-insert so the map keeps the most recently answered account last.
  fundedNetworksByAccount.delete(accountKey);
  fundedNetworksByAccount.set(accountKey, entries);
  const updatedAt = Date.now();
  const funded = new Set(fundedNetworkIds);
  const failed = new Set(failedNetworkIds);
  networkIds.forEach((id) => {
    // A lookup that failed says nothing new. A network known to be funded
    // keeps that answer at its age, as the fallback once the wait is over;
    // one never seen funded reads as not funded.
    if (failed.has(id) && entries.get(id)?.funded) return;
    entries.set(id, { funded: funded.has(id), updatedAt });
  });
  while (fundedNetworksByAccount.size > STOCK_FUNDED_NETWORKS_MAX_ACCOUNTS) {
    const oldest = fundedNetworksByAccount.keys().next().value;
    if (oldest === undefined) break;
    fundedNetworksByAccount.delete(oldest);
  }
}

// One request per network: each answer is stored as it lands, whatever the
// other networks take. Concurrent callers for a network share its request.
function requestStockFundedNetwork(
  account: ISwapStockFundingAccount,
  networkId: string,
): Promise<void> {
  const requestKey = `${account.accountKey}|${networkId}`;
  const pending = pendingRequests.get(requestKey);
  if (pending) return pending;
  const networkIds = [networkId];
  const request = backgroundApiProxy.serviceSwap
    .getStockFundedPayNetworkIds({ stockFunding: account, networkIds })
    .then(({ fundedNetworkIds, failedNetworkIds }) => {
      storeStockFundedNetworks({
        accountKey: account.accountKey,
        networkIds,
        fundedNetworkIds,
        failedNetworkIds,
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

// Asks the background about the networks that have no answer yet or whose
// answer has aged, and resolves once all of them have answered.
export function refreshStockFundedNetworkIds({
  account,
  networkIds,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
}): Promise<void> {
  const ids = normalizeNetworkIds(networkIds);
  // Nothing to ask: see peekStockFundedNetworkIds.
  if (!hasStockFundingAccount(account) || ids.length < 2) {
    return Promise.resolve();
  }
  const entries = fundedNetworksByAccount.get(account.accountKey);
  const now = Date.now();
  const staleIds = ids.filter((id) => {
    const entry = entries?.get(id);
    return !entry || now - entry.updatedAt >= STOCK_FUNDED_NETWORKS_REFRESH_MS;
  });
  return Promise.all(
    staleIds.map((id) => requestStockFundedNetwork(account, id)),
  ).then(() => undefined);
}

// What is known now when the answer is recent, otherwise the next answer if
// it arrives within the wait, otherwise what the networks that did answer
// say, aged answers included. Undefined means "decide without balances".
export async function resolveStockFundedNetworkIds({
  account,
  networkIds,
}: {
  account: ISwapStockFundingAccount;
  networkIds: string[];
}): Promise<ReadonlySet<string> | undefined> {
  const refresh = refreshStockFundedNetworkIds({ account, networkIds });
  const known = peekStockFundedNetworkIds({ account, networkIds });
  if (known) return known;
  await resolveBeforeTimeout(refresh, STOCK_FUNDED_NETWORKS_WAIT_MS);
  return peekStockFundedNetworkIds({ account, networkIds, afterWait: true });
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
