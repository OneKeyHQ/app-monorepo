import BigNumber from 'bignumber.js';

import type { IEarnPortfolioReadScope } from '@onekeyhq/kit/src/states/jotai/contexts/earn';
import type {
  IEarnPortfolioPosition,
  IEarnPortfolioPositionsResponse,
  IEarnPositionRewardAsset,
} from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IEarnPortfolioAirdropAsset,
  IEarnPortfolioAsset,
  IEarnPortfolioInvestment,
} from '@onekeyhq/shared/types/staking';

import { getPortfolioEarnings24h } from '../pages/EarnPositions/mobile/earnLendingPositions';
import { hasReadOnlyPrincipal } from '../pages/EarnPositions/mobile/earnPortfolioPositions.utils';
import {
  toInvestmentAsset,
  toPositionRewardClaim,
} from '../pages/EarnPositions/mobile/myPortfolio.utils';
import { normalizeTaskAccountAddress } from '../tasks/taskAddress';

import type { IUseEarnPortfolioReturn } from './useEarnPortfolio';
import type { IEarnDesktopTileRow } from '../components/desktopHome/earnDesktopHome.utils';
import type { IEarnClaimableReward } from '../pages/EarnPositions/mobile/earnPositionModel';
import type { IEarnPositionClaim } from '../pages/EarnPositions/mobile/myPortfolio.utils';
import type { useEarnPortfolioPositions } from '../pages/EarnPositions/mobile/useEarnPortfolioPositions';

type IPositionsRead = ReturnType<typeof useEarnPortfolioPositions>;

function isAirdropClaim(
  claim: IEarnPositionClaim,
): claim is Extract<IEarnPositionClaim, { asset: IEarnPortfolioAirdropAsset }> {
  return 'airdropAssets' in claim.asset;
}

function canClaim(
  reward: IEarnPositionRewardAsset,
): reward is IEarnClaimableReward {
  const button = reward.claim?.button;
  return (
    reward.status !== 'pending' &&
    reward.claim?.row.kind !== 'pendingReward' &&
    !!button &&
    button.type !== 'listaCheck' &&
    !('disabled' in button && button.disabled)
  );
}

function homeClaim(
  position: IEarnPortfolioPosition,
  reward: IEarnClaimableReward,
  index: number,
): IEarnDesktopTileRow {
  const claim = toPositionRewardClaim(position, reward);
  const { manage } = position.earn;
  return {
    key: JSON.stringify([
      position.owner,
      position.networkId,
      position.groupId,
      reward.address,
      reward.symbol,
      index,
    ]),
    kind: 'reward',
    amount: reward.amount,
    symbol: reward.symbol,
    logoURI: reward.meta?.logoUrl,
    networkId: manage.networkId,
    fiatValue: reward.value,
    title: reward.claim.row.title,
    description: reward.claim.row.description,
    isPending: false,
    action: isAirdropClaim(claim)
      ? { source: 'airdrop', ...claim, claimSourceIdentity: manage }
      : { source: 'asset', ...claim },
  };
}

export function getPositionPrincipal(position: IEarnPortfolioPosition) {
  const principal = position.assets.filter(
    (asset) => !asset.excludedFromTotals && asset.category !== 'reward',
  );
  if (!principal.length) return undefined;
  let value = new BigNumber(0);
  let unpriced = false;
  for (const asset of principal) {
    if (Number.isFinite(asset.value) && asset.value > 0)
      value = value.plus(asset.value);
    else if (new BigNumber(asset.amount).gt(0)) unpriced = true;
  }
  const isWithdrawal = position.earn.airdropRows?.some(
    (row) => row.kind === 'claimablePrincipal' || row.kind === 'unstaking',
  );
  return { value, unpriced, isWithdrawal };
}

// Home still consumes per-investment rows. Principal is split across positions,
// but every split repeats its original investment and must not repeat its yield.
export function projectHomePositions(
  response: IEarnPortfolioPositionsResponse,
  readOnlyPositions: ReadonlySet<IEarnPortfolioPosition>,
) {
  const investments: IEarnPortfolioInvestment[] = [];
  const positionClaims: IEarnDesktopTileRow[] = [];
  const countedInvestments = new Set<string>();
  const deposits = new Map<string, IEarnPortfolioAsset>();
  let hasUnpricedPrincipal = false;
  let earnTotalFiatValue = new BigNumber(0);
  Object.values(response.positions)
    .flat()
    .forEach((position) => {
      if (readOnlyPositions.has(position)) return;
      const { earn, owner, networkId } = position;
      const { manage, investment } = earn;
      position.rewards.forEach((reward, index) => {
        if (canClaim(reward))
          positionClaims.push(homeClaim(position, reward, index));
      });
      const principal = getPositionPrincipal(position);
      if (!principal) return;
      const { value, isWithdrawal } = principal;
      if (principal.unpriced) hasUnpricedPrincipal = true;
      earnTotalFiatValue = earnTotalFiatValue.plus(value);
      const offerKey = JSON.stringify([
        networkId,
        manage.provider,
        manage.symbol,
        normalizeTaskAccountAddress(networkId, manage.vault) ?? '',
      ]);
      const key = JSON.stringify([
        normalizeTaskAccountAddress(networkId, owner),
        offerKey,
      ]);
      const isFirst = !isWithdrawal && !countedInvestments.has(key);
      if (isFirst) countedInvestments.add(key);
      const asset = toInvestmentAsset(position);
      asset.token.info.symbol = manage.symbol;
      asset.metadata.protocol.vault = manage.vault;
      // A position can include rewards in the original investment total. Match
      // the offer to its principal only, across splits and account addresses.
      const existing = deposits.get(offerKey);
      if (!isWithdrawal) {
        if (existing)
          existing.metadata.fiatValue = value
            .plus(existing.metadata.fiatValue ?? 0)
            .toFixed();
        else {
          asset.metadata.fiatValue = value.toFixed();
          deposits.set(offerKey, asset);
        }
      }
      const summary = response.protocolSummaries.find(
        (item) =>
          item.protocol === position.protocol &&
          item.networkIds.includes(networkId),
      );
      investments.push({
        protocol: {
          ...asset.metadata.protocol,
          providerDetail: {
            code: position.protocol,
            name: position.protocolName,
            logoURI:
              summary?.protocolLogo ||
              position.protocolLogo ||
              earn.providerLogoURI ||
              '',
          },
        },
        network: earn.network,
        totalFiatValue: value.toFixed(),
        earnings24hFiatValue: isFirst ? investment.earnings24hFiatValue : '0',
        assets: !isWithdrawal && !existing ? [asset] : [],
        airdropAssets: [],
      });
    });
  const earnings = getPortfolioEarnings24h(response, [], readOnlyPositions);
  return {
    investments,
    reportedPositions: Object.values(response.positions)
      .flat()
      .filter((position) => !readOnlyPositions.has(position)),
    positionClaims: positionClaims.toSorted(
      (a, b) => b.fiatValue - a.fiatValue,
    ),
    hasRetainedPrincipal: hasReadOnlyPrincipal(readOnlyPositions),
    hasUnpricedPrincipal,
    earnTotalFiatValue,
    earnTotalEarnings24hFiatValue: new BigNumber(earnings ?? 0),
    hasUnavailableEarnings: earnings === undefined,
  };
}

export function homePositionReadState({
  allowMissingVault = false,
  requests,
  failures,
  results,
  isLoading,
}: Pick<IPositionsRead, 'failures' | 'results' | 'isLoading'> & {
  requests?: IEarnPortfolioReadScope[];
  allowMissingVault?: boolean;
}): NonNullable<IUseEarnPortfolioReturn['positionReadState']> {
  return (provider, networkId, symbol, vault) => {
    if (failures?.discovery) return 'failed';
    const scopes = requests?.filter(
      (request) =>
        request.networkId === networkId &&
        request.provider.toLowerCase() === provider.toLowerCase(),
    );
    if (!scopes?.length) return isLoading ? 'pending' : 'failed';
    const target = normalizeTaskAccountAddress(networkId, vault) ?? '';
    let value = new BigNumber(0);
    let noVault = new BigNumber(0);
    let hasNamedVault = false;
    for (const { key } of scopes) {
      if (failures?.scopes.includes(key)) return 'failed';
      const result = results[key];
      if (!result) return 'pending';
      if (
        result.errors.some(
          (error) =>
            error.symbol.toLowerCase() === symbol.toLowerCase() &&
            (!vault ||
              !error.vault ||
              normalizeTaskAccountAddress(networkId, error.vault) ===
                normalizeTaskAccountAddress(networkId, vault)),
        )
      )
        return 'failed';
      for (const position of result.positions[networkId] ?? []) {
        const { manage } = position.earn;
        if (
          manage.networkId === networkId &&
          manage.provider.toLowerCase() === provider.toLowerCase() &&
          manage.symbol.toLowerCase() === symbol.toLowerCase()
        ) {
          const address =
            normalizeTaskAccountAddress(networkId, manage.vault) ?? '';
          if (address) hasNamedVault = true;
          const matches =
            address === target || (allowMissingVault && (!address || !target));
          const principal = matches
            ? getPositionPrincipal(position)
            : undefined;
          if (principal && !principal.isWithdrawal) {
            if (principal.unpriced) return 'failed';
            if (target && !address) noVault = noVault.plus(principal.value);
            else value = value.plus(principal.value);
          }
        }
      }
    }
    // Match the phone offer list's missing-vault rule. Catalog references
    // are exact, including when the reference names no vault.
    if (allowMissingVault && target && !hasNamedVault)
      return noVault.toNumber();
    return value.toNumber();
  };
}
