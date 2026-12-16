import BigNumber from 'bignumber.js';

import type { IEarnPortfolioReadFailures } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IEarnAvailableAssetV2 } from '@onekeyhq/shared/types/earn';
import type {
  IEarnPortfolioPosition,
  IEarnPortfolioPositionsResponse,
} from '@onekeyhq/shared/types/earn/portfolioPositions';

/** Pure helpers of useEarnPortfolioPositions: request planning and merging. */

export type IPositionsRequest = {
  key: string;
  accountId: string;
  accountAddress: string;
  networkId: string;
  provider: string;
  publicKey?: string;
};

type IEarnAccountParams = {
  networkId: string;
  accountAddress: string;
  publicKey?: string;
};

/** The cache key of one positions scope, as the page and the detail page both write it. */
export function positionsScopeKey({
  networkId,
  provider,
  accountAddress,
  publicKey,
}: IEarnAccountParams & { provider: string }): string {
  return [networkId, provider, accountAddress, publicKey ?? ''].join('_');
}

/**
 * One request per (account, network, provider) the wallet can hold on: the
 * scope of POST /earn/v1/portfolio/positions. Shared home reads also need
 * airdrop-only sources, even after principal has been withdrawn.
 */
export function buildPositionsRequests({
  accountId,
  assets,
  accounts,
  includeAirdrops = false,
}: {
  includeAirdrops?: boolean;
  accountId: string;
  assets: IEarnAvailableAssetV2[];
  accounts: IEarnAccountParams[];
}): IPositionsRequest[] {
  const requests = new Map<string, IPositionsRequest>();
  accounts.forEach((account) => {
    assets.forEach((asset) => {
      if (
        (asset.type !== 'normal' &&
          !(includeAirdrops && asset.type === 'airdrop')) ||
        asset.networkId !== account.networkId
      ) {
        return;
      }
      const key = positionsScopeKey({ ...account, provider: asset.provider });
      if (requests.has(key)) {
        return;
      }
      requests.set(key, {
        key,
        accountId,
        accountAddress: account.accountAddress,
        networkId: account.networkId,
        provider: asset.provider,
        ...(account.publicKey ? { publicKey: account.publicKey } : {}),
      });
    });
  });
  return Array.from(requests.values());
}

export const EMPTY_POSITIONS_RESPONSE: IEarnPortfolioPositionsResponse = {
  positions: {},
  protocolSummaries: [],
  errors: [],
};

function isFailedVault(
  networkId: string,
  position: IEarnPortfolioPosition,
  response: IEarnPortfolioPositionsResponse,
) {
  return response.errors.some(
    (error) =>
      sameKey(error.symbol, position.earn.symbol) &&
      (networkUtils.isEvmNetwork({ networkId })
        ? sameKey(error.vault, position.earn.vault)
        : (error.vault ?? '') === (position.earn.vault ?? '')),
  );
}

export function hasReadOnlyPrincipal(
  positions: ReadonlySet<IEarnPortfolioPosition>,
): boolean {
  for (const position of positions) {
    if (
      position.assets.some(
        (asset) =>
          !asset.excludedFromTotals &&
          asset.category !== 'reward' &&
          (asset.value > 0 || new BigNumber(asset.amount).gt(0)),
      )
    )
      return true;
  }
  return false;
}

/** Keep source identity so the view can keep values without enabling a cached action. */
export function getReadOnlyPortfolioPositions(
  byScope: Record<string, IEarnPortfolioPositionsResponse>,
  failures?: IEarnPortfolioReadFailures,
): ReadonlySet<IEarnPortfolioPosition> {
  const unavailable = new Set(failures?.scopes);
  const readOnly = new Set<IEarnPortfolioPosition>();
  Object.entries(byScope).forEach(([key, response]) => {
    const wholeScope = failures?.discovery || unavailable.has(key);
    if (!wholeScope && !response.errors.length) return;
    Object.entries(response.positions).forEach(([networkId, positions]) => {
      positions.forEach((position) => {
        if (wholeScope || isFailedVault(networkId, position, response))
          readOnly.add(position);
      });
    });
  });
  return readOnly;
}

/**
 * A scope response with the vaults whose read failed (`errors`) filled in
 * from what the scope showed before: a vault that fails to read keeps its
 * last positions on the page and in the cache instead of vanishing until
 * it reads again. Its protocol summary comes along when the new response
 * lost it with the vault.
 */
export function keepFailedVaultPositions({
  previous,
  response,
}: {
  previous: IEarnPortfolioPositionsResponse;
  response: IEarnPortfolioPositionsResponse;
}): IEarnPortfolioPositionsResponse {
  if (!response.errors.length) {
    return response;
  }
  const kept = Object.entries(previous.positions).flatMap(
    ([networkId, positions]) =>
      positions
        .filter((position) => isFailedVault(networkId, position, response))
        .map((position) => [networkId, position] as const),
  );
  if (!kept.length) {
    return response;
  }
  // A partial response does not identify whether principal, rewards or an
  // individual withdrawal failed. Keep one complete generation per vault.
  const positions = { ...response.positions };
  const identity = (networkId: string, item: IEarnPortfolioPosition) => {
    const evm = networkUtils.isEvmNetwork({ networkId });
    const vault = item.earn.vault ?? '';
    return JSON.stringify([
      networkId,
      item.earn.symbol.toLowerCase(),
      evm ? vault.toLowerCase() : vault,
    ]);
  };
  const keptKeys = new Set(
    kept.map(([network, item]) => identity(network, item)),
  );
  for (const [network, items] of Object.entries(positions)) {
    positions[network] = items.filter(
      (item) => !keptKeys.has(identity(network, item)),
    );
  }
  kept.forEach(([networkId, position]) => {
    positions[networkId] = [...(positions[networkId] ?? []), position];
  });
  const keptProtocols = new Set(kept.map(([, position]) => position.protocol));
  const present = new Set(
    response.protocolSummaries.map((summary) => summary.protocol),
  );
  const protocolSummaries = [
    ...response.protocolSummaries,
    ...previous.protocolSummaries.filter(
      (summary) =>
        keptProtocols.has(summary.protocol) && !present.has(summary.protocol),
    ),
  ];
  return { ...response, positions, protocolSummaries };
}

/** The per-scope responses as one wallet response, positions still keyed by network. */
export function mergePortfolioPositionsResponses(
  responses: IEarnPortfolioPositionsResponse[],
): IEarnPortfolioPositionsResponse {
  const merged: IEarnPortfolioPositionsResponse = {
    positions: {},
    protocolSummaries: [],
    errors: [],
  };
  responses.forEach((response) => {
    Object.entries(response.positions).forEach(([networkId, positions]) => {
      (merged.positions[networkId] ??= []).push(...positions);
    });
    merged.protocolSummaries.push(...response.protocolSummaries);
    merged.errors.push(...response.errors);
  });
  return merged;
}

/** The holding a detail page shows: the target its Manage button names. */
export type IEarnHoldingIdentity = {
  networkId: string;
  provider: string;
  symbol: string;
  vault?: string;
};

function sameKey(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
}

/**
 * The server positions of one holding, picked out of positions responses by
 * the detail page it manages. Symbol and vault compare without case: a
 * share link and the protocol list may spell an address differently.
 */
export function holdingPositionsOf(
  responses: IEarnPortfolioPositionsResponse[],
  identity: IEarnHoldingIdentity,
): IEarnPortfolioPosition[] {
  return responses.flatMap((response) =>
    Object.values(response.positions)
      .flat()
      .filter(({ earn: { manage } }) => {
        return (
          manage.networkId === identity.networkId &&
          sameKey(manage.provider, identity.provider) &&
          sameKey(manage.symbol, identity.symbol) &&
          sameKey(manage.vault, identity.vault)
        );
      }),
  );
}
