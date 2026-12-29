import pLimit from 'p-limit';

import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';

export type IPortfolioFetchRequest = {
  accountId: string;
  accountAddress: string;
  networkId: string;
  provider: string;
  symbol: string;
  publicKey?: string;
  vault?: string;
  ptAddress?: string;
};

export type IEarnPortfolioBatchTaskGroup = {
  provider: string;
  networkId: string;
  accountAddress: string;
  publicKey?: string;
  requestsByKey: Map<string, IPortfolioFetchRequest>;
  requestKeysBySymbol: Map<string, Set<string>>;
};

export const createEarnPortfolioRequestKey = (
  request: Pick<
    IPortfolioFetchRequest,
    'provider' | 'symbol' | 'vault' | 'networkId'
  >,
) => {
  const vault = networkUtils.isEvmNetwork({ networkId: request.networkId })
    ? normalizeTokenContractAddress({
        networkId: request.networkId,
        contractAddress: request.vault,
      })
    : request.vault;
  const { provider, symbol } = getEarnProtocol(
    request.provider,
  ).resolvePortfolioRequestIdentity({
    provider: request.provider,
    symbol: request.symbol,
    vault,
  });
  return `${provider}_${symbol}_${vault || ''}_${request.networkId}`;
};

export const shouldUseEarnPortfolioBatchFetch = ({
  enableBatch,
  ptAddress,
}: {
  enableBatch?: boolean;
  ptAddress?: string;
}) => Boolean(enableBatch && !ptAddress);

export const addRequestToEarnPortfolioBatchGroup = ({
  group,
  key,
  request,
}: {
  group: IEarnPortfolioBatchTaskGroup;
  key: string;
  request: IPortfolioFetchRequest;
}) => {
  group.requestsByKey.set(key, request);

  const existingKeys = group.requestKeysBySymbol.get(request.symbol);
  if (existingKeys) {
    existingKeys.add(key);
    return;
  }

  group.requestKeysBySymbol.set(request.symbol, new Set([key]));
};

export const matchEarnPortfolioBatchRequest = ({
  group,
  symbol,
  vault,
  symbolIsAuthoritative = true,
}: {
  group: IEarnPortfolioBatchTaskGroup;
  symbol: string;
  vault?: string;
  symbolIsAuthoritative?: boolean;
}) => {
  if (!symbolIsAuthoritative && !vault) {
    return undefined;
  }
  if (vault && !symbolIsAuthoritative) {
    const vaultKey = createEarnPortfolioRequestKey({
      provider: group.provider,
      symbol: '',
      vault,
      networkId: group.networkId,
    });
    const candidates = Array.from(group.requestsByKey.values()).filter(
      (request) =>
        request.vault &&
        createEarnPortfolioRequestKey({ ...request, symbol: '' }) === vaultKey,
    );
    return candidates.length === 1 ? candidates[0] : undefined;
  }
  const exactKey = createEarnPortfolioRequestKey({
    provider: group.provider,
    symbol,
    vault,
    networkId: group.networkId,
  });
  const exactRequest = group.requestsByKey.get(exactKey);
  if (exactRequest) {
    return exactRequest;
  }

  // A returned vault is authoritative; never assign a different vault's result.
  if (vault) {
    return undefined;
  }

  const symbolKeys = group.requestKeysBySymbol.get(symbol);
  if (symbolKeys?.size === 1) {
    const [matchedKey] = symbolKeys;
    if (matchedKey) {
      return group.requestsByKey.get(matchedKey);
    }
  }

  return undefined;
};

export const buildEarnPortfolioBatchGroups = ({
  requests,
}: {
  requests: IPortfolioFetchRequest[];
}) => {
  const groups = new Map<string, IEarnPortfolioBatchTaskGroup>();

  requests.forEach((request) => {
    const key = createEarnPortfolioRequestKey(request);
    const groupKey = [
      request.provider,
      request.networkId,
      request.accountAddress,
      request.publicKey || '',
    ].join('_');

    const existingGroup = groups.get(groupKey);
    if (existingGroup) {
      addRequestToEarnPortfolioBatchGroup({
        group: existingGroup,
        key,
        request,
      });
      return;
    }

    const nextGroup: IEarnPortfolioBatchTaskGroup = {
      provider: request.provider,
      networkId: request.networkId,
      accountAddress: request.accountAddress,
      publicKey: request.publicKey,
      requestsByKey: new Map(),
      requestKeysBySymbol: new Map(),
    };
    addRequestToEarnPortfolioBatchGroup({
      group: nextGroup,
      key,
      request,
    });
    groups.set(groupKey, nextGroup);
  });

  return {
    batchGroups: Array.from(groups.values()),
  };
};

/** Choose the source when a slot is released so slow requests cannot fill every slot ahead of the other source. */
export async function runEarnPortfolioReads({
  singleReads,
  batchReads,
  balanceSources,
}: {
  singleReads: (() => Promise<void>)[];
  batchReads: (() => Promise<void>)[];
  balanceSources: boolean;
}) {
  const limit = pLimit(6);
  if (!balanceSources) {
    await Promise.all(
      [...singleReads, ...batchReads].map((read) => limit(read)),
    );
    return;
  }
  const singles = { reads: singleReads, next: 0, active: 0 };
  const batches = { reads: batchReads, next: 0, active: 0 };
  const runNext = async () => {
    const queue =
      batches.next < batches.reads.length &&
      (singles.next === singles.reads.length ||
        batches.active <= singles.active)
        ? batches
        : singles;
    const read = queue.reads[queue.next];
    queue.next += 1;
    queue.active += 1;
    try {
      await read();
    } finally {
      queue.active -= 1;
    }
  };
  await Promise.all(
    Array.from({ length: singleReads.length + batchReads.length }, () =>
      limit(runNext),
    ),
  );
}
