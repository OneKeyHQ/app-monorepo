import BigNumber from 'bignumber.js';

import type {
  IEarnInvestmentItemV2,
  IEarnPortfolioInvestment,
} from '@onekeyhq/shared/types/staking';

export function hasUnpricedInvestmentPrincipal(
  investment: Pick<IEarnInvestmentItemV2, 'totalFiatValue' | 'assets'>,
) {
  const total = new BigNumber(investment.totalFiatValue ?? '');
  if (total.isFinite() && !total.isZero()) return false;
  return investment.assets.some((asset) =>
    [...(asset.assetsStatus ?? []), ...(asset.rewardAssets ?? [])].some(
      (row) => {
        if (
          row.kind !== 'active' &&
          row.kind !== 'pendingActivation' &&
          row.kind !== 'unstaking' &&
          row.kind !== 'claimablePrincipal'
        )
          return false;
        const amount = new BigNumber(row.amount ?? '');
        return amount.isFinite() && amount.gt(0);
      },
    ),
  );
}

export type IEarnPortfolioInvestmentSource = 'normal' | 'airdrop';

export interface IEarnPortfolioInvestmentFetchResult {
  key: string;
  source: IEarnPortfolioInvestmentSource;
  investment?: IEarnPortfolioInvestment;
  remove?: boolean;
}

const addValue = (left: string | undefined, right: string | undefined) =>
  new BigNumber(left || '0').plus(new BigNumber(right || '0')).toFixed();

export const hasEarnPortfolioAirdropAssets = (
  investment: IEarnPortfolioInvestment | undefined,
) =>
  Boolean(
    investment?.airdropAssets.some(
      (asset) => (asset.airdropAssets?.length ?? 0) > 0,
    ),
  );

export const mergeEarnPortfolioInvestments = (
  existing: IEarnPortfolioInvestment,
  incoming: IEarnPortfolioInvestment,
): IEarnPortfolioInvestment => ({
  ...existing,
  assets: [...existing.assets, ...incoming.assets],
  airdropAssets: [...existing.airdropAssets, ...incoming.airdropAssets],
  totalFiatValue: addValue(existing.totalFiatValue, incoming.totalFiatValue),
  earnings24hFiatValue: addValue(
    existing.earnings24hFiatValue,
    incoming.earnings24hFiatValue,
  ),
  totalFiatValueUsd: addValue(
    existing.totalFiatValueUsd,
    incoming.totalFiatValueUsd,
  ),
  ...(existing.airdropFiatValue !== undefined ||
  incoming.airdropFiatValue !== undefined
    ? {
        airdropFiatValue: addValue(
          existing.airdropFiatValue,
          incoming.airdropFiatValue,
        ),
      }
    : {}),
  ...(existing.rewardsFiatValue !== undefined ||
  incoming.rewardsFiatValue !== undefined
    ? {
        rewardsFiatValue: addValue(
          existing.rewardsFiatValue,
          incoming.rewardsFiatValue,
        ),
      }
    : {}),
});

const clearNormalInvestment = (
  investment: IEarnPortfolioInvestment,
): IEarnPortfolioInvestment => {
  const { netPnl, netPnlFiatValue, rewardsFiatValue, ...rest } = investment;
  return {
    ...rest,
    assets: [],
    totalFiatValue: '0',
    totalFiatValueUsd: '0',
    earnings24hFiatValue: '0',
  };
};

const clearAirdropInvestment = (
  investment: IEarnPortfolioInvestment,
): IEarnPortfolioInvestment => {
  const { airdropFiatValue, ...rest } = investment;
  return { ...rest, airdropAssets: [] };
};

const hasEarnPortfolioNormalPosition = (
  investment: IEarnPortfolioInvestment,
) => {
  const principal = new BigNumber(investment.totalFiatValue);
  return (
    investment.assets.length > 0 || (principal.isFinite() && principal.gt(0))
  );
};

export const removeEarnPortfolioInvestmentSource = ({
  requestMap,
  key,
  source,
}: {
  requestMap: Map<string, IEarnPortfolioInvestment>;
  key: string;
  source: IEarnPortfolioInvestmentSource;
}) => {
  const existing = requestMap.get(key);
  if (!existing) {
    return;
  }

  const nextInvestment =
    source === 'normal'
      ? clearNormalInvestment(existing)
      : clearAirdropInvestment(existing);

  if (
    hasEarnPortfolioNormalPosition(nextInvestment) ||
    hasEarnPortfolioAirdropAssets(nextInvestment)
  ) {
    requestMap.set(key, nextInvestment);
    return;
  }

  requestMap.delete(key);
};

const mergeNormalInvestment = ({
  existing,
  incoming,
  hasUpdatedNormal,
  preserveExistingAirdrop,
}: {
  existing: IEarnPortfolioInvestment | undefined;
  incoming: IEarnPortfolioInvestment;
  hasUpdatedNormal: boolean;
  preserveExistingAirdrop: boolean;
}) => {
  if (!existing) {
    return incoming;
  }

  if (hasUpdatedNormal) {
    return mergeEarnPortfolioInvestments(existing, incoming);
  }

  if (!preserveExistingAirdrop) {
    return incoming;
  }

  return {
    ...incoming,
    airdropAssets: existing.airdropAssets,
    ...(existing.airdropFiatValue !== undefined
      ? { airdropFiatValue: existing.airdropFiatValue }
      : undefined),
  };
};

const mergeAirdropInvestment = ({
  existing,
  incoming,
  hasUpdatedAirdrop,
}: {
  existing: IEarnPortfolioInvestment | undefined;
  incoming: IEarnPortfolioInvestment;
  hasUpdatedAirdrop: boolean;
}) => {
  if (!existing) {
    return incoming;
  }

  return {
    ...existing,
    airdropAssets: [
      ...(hasUpdatedAirdrop ? existing.airdropAssets : []),
      ...incoming.airdropAssets,
    ],
    airdropFiatValue: hasUpdatedAirdrop
      ? addValue(existing.airdropFiatValue, incoming.airdropFiatValue)
      : incoming.airdropFiatValue,
  };
};

export const applyEarnPortfolioFetchResult = ({
  requestMap,
  result,
  normalKeysUpdatedInSession,
  airdropKeysUpdatedInSession,
  preserveExistingAirdropOnNormalUpdate = false,
  preserveAirdropOnNormalRemove = false,
}: {
  requestMap: Map<string, IEarnPortfolioInvestment>;
  result: IEarnPortfolioInvestmentFetchResult;
  normalKeysUpdatedInSession: Set<string>;
  airdropKeysUpdatedInSession: Set<string>;
  preserveExistingAirdropOnNormalUpdate?: boolean;
  preserveAirdropOnNormalRemove?: boolean;
}) => {
  const sourceUpdatedKeys =
    result.source === 'normal'
      ? normalKeysUpdatedInSession
      : airdropKeysUpdatedInSession;
  const hasUpdatedSource = sourceUpdatedKeys.has(result.key);
  const existing = requestMap.get(result.key);

  if (result.remove) {
    sourceUpdatedKeys.add(result.key);

    if (result.source === 'airdrop') {
      removeEarnPortfolioInvestmentSource({
        requestMap,
        key: result.key,
        source: result.source,
      });
    } else if (
      preserveAirdropOnNormalRemove &&
      existing &&
      hasEarnPortfolioAirdropAssets(existing)
    ) {
      requestMap.set(result.key, clearNormalInvestment(existing));
    } else {
      requestMap.delete(result.key);
    }

    return true;
  }

  if (!result.investment) {
    return false;
  }

  sourceUpdatedKeys.add(result.key);
  requestMap.set(
    result.key,
    result.source === 'normal'
      ? mergeNormalInvestment({
          existing,
          incoming: result.investment,
          hasUpdatedNormal: hasUpdatedSource,
          preserveExistingAirdrop: preserveExistingAirdropOnNormalUpdate,
        })
      : mergeAirdropInvestment({
          existing,
          incoming: result.investment,
          hasUpdatedAirdrop: hasUpdatedSource,
        }),
  );

  return true;
};
