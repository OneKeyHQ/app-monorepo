import BigNumber from 'bignumber.js';

import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

export function isEarnDepositOffer(item: IStakeProtocolListItem) {
  return (
    item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly &&
    item.aprInfo?.button?.type !== 'redeem' &&
    parseAprPercentValue(item.provider.aprWithoutFee) > 0
  );
}

// The best rate a token's offers taking deposits pay; 0 when none does, as
// withdraw-only and redeem rows promise no yield
export function getEarnDepositOffersMaxApr(
  items: IStakeProtocolListItem[],
): number {
  return items.reduce(
    (maxApr, item) =>
      isEarnDepositOffer(item)
        ? Math.max(maxApr, parseAprPercentValue(item.provider.aprWithoutFee))
        : maxApr,
    0,
  );
}

// What a token's Earn entry outside Earn opens (the token page's block,
// Market's Earn action), on every platform since Phase 1: the Earn panel on
// the first offer taking deposits. With none, the only protocol's vault page
// (Babylon's withdrawals keep working there), or the protocol list
export type IEarnTokenEntry =
  | { kind: 'panel'; networkId: string }
  | { kind: 'vault'; protocol: IStakeProtocolListItem }
  | { kind: 'list' };

export function getEarnTokenEntry({
  protocolList,
  networkId,
}: {
  // The token's protocols, withdraw-only ones included
  protocolList: IStakeProtocolListItem[];
  // The network the panel opens on; the deposit offer's otherwise
  networkId?: string;
}): IEarnTokenEntry {
  const depositOffer = protocolList.find(isEarnDepositOffer);
  if (depositOffer) {
    return {
      kind: 'panel',
      networkId: networkId ?? depositOffer.network.networkId,
    };
  }
  if (protocolList.length === 1) {
    return { kind: 'vault', protocol: protocolList[0] };
  }
  return { kind: 'list' };
}

// What a balance earns in a year at a rate in percent, the way the home's
// "Earns on your holding" rows estimate it; nothing without a positive
// balance and rate
export function getEarnYearlyEstimate({
  fiatValue,
  apr,
}: {
  fiatValue?: string;
  apr: number;
}): string | undefined {
  const value = new BigNumber(fiatValue ?? NaN);
  if (!value.isFinite() || value.lte(0) || !Number.isFinite(apr) || apr <= 0) {
    return undefined;
  }
  return value.times(apr).div(100).toFixed();
}

const liquidityUnitMultiplierMap: Record<string, number> = {
  k: 10 ** 3,
  m: 10 ** 6,
  b: 10 ** 9,
  t: 10 ** 12,
};

// Reserve limits need the whole amount. A dash means unknown. Display
// lists below also sort free-form labels and use zero for missing values.
export function parseReserveLiquidity(value?: string): number | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().replace(/^[$¥￥£\u20A0-\u20C0]\s*/, '');
  const match =
    /^(-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?)([kmbt%])?$/i.exec(
      text,
    );
  if (!match) return undefined;

  const amount = Number(match[1].replaceAll(',', ''));
  // Preserve zero in legacy formats, including -0 and 0%. A nonzero
  // percentage cannot express how much the market has left to lend.
  if (amount === 0) return 0;
  const unit = match[2]?.toLowerCase();
  if (amount < 0 || unit === '%') return undefined;
  const liquidity = unit ? amount * liquidityUnitMultiplierMap[unit] : amount;
  return Number.isFinite(liquidity) ? liquidity : undefined;
}

export function parseFormattedLiquidityValue(value?: string): number {
  if (!value) {
    return 0;
  }

  const match = value.replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)([kmbt])?/i);
  if (!match) {
    return 0;
  }

  const parsedValue = Number(match[1]);
  if (!Number.isFinite(parsedValue)) {
    return 0;
  }

  const unit = match[2]?.toLowerCase();
  const multiplier = unit ? (liquidityUnitMultiplierMap[unit] ?? 1) : 1;

  return parsedValue * multiplier;
}

// Parse an APR/APY display string into a sortable number. Server copy may be
// a single value ("2.93"), a percent ("2.93%"), or a range
// ("2.00% - 2.67% APR") — Number() on those returns NaN, which made every
// sort value 0 and left the list order unchanged (walkthrough r3 issue 3).
// Use the maximum number in the string so range copy sorts by its upper bound.
export function parseAprPercentValue(value?: string): number {
  if (!value) {
    return 0;
  }
  const matches = value.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) {
    return 0;
  }
  return Math.max(...matches.map(Number).filter(Number.isFinite), 0);
}

// OK-59854: the server splits protocols into disjoint categories, so
// `simpleEarn` on its own drops every native-staking asset (SOL/BTC/ETH/APT/
// POL/ATOM live under `staking`). Both surfaces that present "tokens you can
// earn on" need the union; a symbol offered by both categories keeps its
// simple-earn entry, which carries the richer protocol list.
export function mergeSimpleEarnWithStakingAssets(
  simpleEarnAssets: IEarnAvailableAsset[],
  stakingAssets: IEarnAvailableAsset[],
): IEarnAvailableAsset[] {
  const simpleEarnSymbols = new Set(
    simpleEarnAssets.map((asset) => asset.symbol),
  );
  return [
    ...simpleEarnAssets,
    ...stakingAssets.filter((asset) => !simpleEarnSymbols.has(asset.symbol)),
  ];
}
