import BigNumber from 'bignumber.js';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  ArbitrumUSDC,
  BaseUSDC,
  EthereumUSDC,
  SuiUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type {
  IEarnCatalogItem,
  IEarnCatalogOffer,
  IEarnHolding,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import {
  getEarnProviderDisplayName,
  normalizeToEarnProvider,
} from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { getMarketOfferLabels } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { hasPositiveBorrowBalance } from '../../../Borrow/components/borrowBalance.utils';
import { canEarnHoldingPayFor } from '../../protocols';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';
import { getEarnYearlyEstimate } from '../../utils/availableAssetsUtils';
import { buildUSDaiStrategyOfferKey } from '../../utils/usdAiOtherStrategy';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopHoldRow,
  IEarnDesktopTokenOffer,
} from './earnDesktopHome.utils';
import type { IEarnDesktopSortState } from './EarnDesktopSortLabel';
import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

export type ICatalogNetworks = Map<string, { name: string; logoURI: string }>;
export type IDesktopCatalogRow = {
  currency: string;
  item: IEarnCatalogItem;
  asset: IEarnAvailableAsset;
  offers: IEarnDesktopHoldOffer[];
};

export function catalogRateValue(rate?: IEarnCatalogOffer['rate']) {
  return rate?.kind === 'points' ? '0' : rate?.value;
}

export function compareCatalogValues(
  a: string | undefined | null,
  b: string | undefined | null,
  descending: boolean,
) {
  if (typeof a !== 'string' || typeof b !== 'string')
    return Number(typeof a !== 'string') - Number(typeof b !== 'string');
  return (new BigNumber(a).comparedTo(b) ?? 0) * (descending ? -1 : 1);
}

// Directory IDs may be reused. Pin the actual target independently of the
// rate, display metadata and key format used by the current layout.
export function buildDepositRoute(
  target: {
    networkId: string;
    symbol: string;
    provider: string;
  } & (
    | { kind: 'protocol'; vault?: string }
    | { kind: 'lending'; marketAddress: string; reserveAddress: string }
  ),
) {
  const { kind, networkId, symbol } = target;
  return JSON.stringify([
    kind,
    networkId,
    symbol.toLowerCase(),
    kind === 'protocol'
      ? target.provider.toLowerCase()
      : buildBorrowMarketKey(target),
    normalizeTokenContractAddress({
      networkId,
      contractAddress:
        kind === 'protocol' ? (target.vault ?? '') : target.reserveAddress,
    }),
  ]);
}

export function getDepositRoute(
  offer: IEarnDesktopHoldOffer | IEarnDesktopTokenOffer,
  fallbackSymbol = '',
) {
  return offer.kind === 'protocol'
    ? buildDepositRoute({
        kind: offer.kind,
        networkId: offer.item.network.networkId,
        symbol: offer.item.symbol || fallbackSymbol,
        provider: offer.item.provider.name,
        vault: offer.item.provider.vault,
      })
    : buildDepositRoute({
        kind: offer.kind,
        networkId: offer.offer.market.networkId,
        provider: offer.offer.market.provider,
        marketAddress: offer.offer.market.marketAddress,
        symbol: offer.offer.symbol,
        reserveAddress: offer.offer.reserveAddress,
      });
}

export function getCatalogDepositRoute(
  offer?: IEarnDesktopHoldOffer | IEarnDesktopTokenOffer,
) {
  return offer?.catalogOffer ? getDepositRoute(offer) : undefined;
}

export function isCatalogEntryAvailable(offer: IEarnCatalogOffer) {
  if (offer.disable !== undefined) return !offer.disable;
  return Boolean(
    offer.actionType &&
    offer.actions.includes(offer.kind === 'protocol' ? 'deposit' : 'supply'),
  );
}

/**
 * An option closed to deposits whose positions are still taken out (Lido,
 * Babylon). The catalog says so in the offer's actions, the protocols list in
 * its group. A catalog offer closed for another reason (paused, a region) is
 * put in that group too (asDesktopOffer), so for those the group says nothing
 * (OK-69151)
 */
export function isWithdrawOnlyOffer(offer: {
  item: { provider: Pick<IStakeProtocolListItem['provider'], 'group'> };
  catalogOffer?: Pick<IEarnCatalogOffer, 'actions'>;
}) {
  return offer.catalogOffer
    ? offer.catalogOffer.actions.includes('withdrawOnly')
    : offer.item.provider.group === EStakeProtocolGroupEnum.WithdrawOnly;
}

/**
 * What an offer's rate cell says in place of its rate: Redeemable, or
 * Withdrawal only for one closed to deposits (OK-69151)
 */
export function getOfferRateLabel(
  offer: IEarnDesktopTokenOffer,
): 'redeem' | 'withdrawOnly' | undefined {
  if (offer.kind !== 'protocol') {
    return undefined;
  }
  if (offer.item.aprInfo?.button?.type === 'redeem') {
    return 'redeem';
  }
  return isWithdrawOnlyOffer(offer) ? 'withdrawOnly' : undefined;
}

/**
 * A token's offers in the order its picked header asks for. By rate, an offer
 * that says something in place of its rate comes after the rates shown,
 * either way
 */
export function sortTokenOffers(
  offers: IEarnDesktopTokenOffer[],
  { key, direction }: IEarnDesktopSortState<'apr' | 'tvl'>,
  isCatalog: boolean,
) {
  const hidesRate = (offer: IEarnDesktopTokenOffer) =>
    key === 'apr' && getOfferRateLabel(offer) !== undefined;
  if (isCatalog) {
    const value = (offer: IEarnDesktopTokenOffer) => {
      if (hidesRate(offer)) {
        return undefined;
      }
      return key === 'apr'
        ? catalogRateValue(offer.catalogOffer?.rate)
        : offer.catalogOffer?.tvlFiatValue;
    };
    return offers.toSorted((a, b) =>
      compareCatalogValues(value(a), value(b), direction === 'desc'),
    );
  }
  const sign = direction === 'desc' ? -1 : 1;
  return offers.toSorted(
    (a, b) =>
      Number(hidesRate(a)) - Number(hidesRate(b)) || sign * (a[key] - b[key]),
  );
}

function asDesktopOffer(
  offer: IEarnCatalogOffer,
  asset: Pick<IEarnHolding, 'symbol' | 'logoURI' | 'assetId' | 'category'>,
  fixed: boolean,
  networks: ICatalogNetworks,
  currency: string,
): IEarnDesktopHoldOffer {
  const { networkId, provider, token, rate, withdrawal } = offer;
  const symbol = offer.symbol ?? token.symbol ?? asset.symbol;
  const meta = networks.get(networkId);
  const network = {
    networkId,
    name: offer.networkName || meta?.name || networkId,
    logoURI: offer.networkLogoURI || meta?.logoURI || '',
  };
  const common = {
    key: offer.offerId,
    apr: Number(rate?.value ?? 0),
    catalogOffer: offer,
    catalogCurrency: currency,
    catalogAsset: { assetId: asset.assetId, category: asset.category },
  };
  if (offer.kind === 'lending') {
    const market = {
      provider,
      networkId,
      marketAddress: offer.marketAddress,
      logoURI: offer.logoURI,
      name: offer.marketName,
      network,
    };
    const { marketLabel: displayLabel, marketPair } =
      getMarketOfferLabels(market);
    return {
      ...common,
      kind: 'lending',
      isFixedRate: false,
      offer: {
        key: offer.offerId,
        market,
        marketLabel: offer.marketName,
        displayLabel,
        marketPair,
        reserveAddress: offer.reserveAddress,
        symbol,
        logoURI: token.logoURI ?? asset.logoURI,
        tokenAddress: token.address,
        apy: rate?.value ?? '',
      },
    };
  }
  const available = isCatalogEntryAvailable(offer);
  // The legacy row renderer expects a protocol summary. Only the selected
  // account's manage page may supply real transaction limits and fees.
  const item: IStakeProtocolListItem = {
    network,
    symbol,
    isEarning: false,
    aprInfo: offer.aprInfo,
    provider: {
      name: provider,
      logoURI: offer.logoURI,
      vault: offer.vault,
      vaultName: offer.vaultName,
      badges: offer.bonusLabel
        ? [
            {
              tagKey: 'earn_bonus',
              tag: offer.bonusLabel,
              badgeType: 'success',
            },
          ]
        : undefined,
      category: fixed ? 'fixedRate' : 'simpleEarn',
      group: available
        ? EStakeProtocolGroupEnum.Available
        : EStakeProtocolGroupEnum.WithdrawOnly,
      aprWithoutFee: rate?.value,
      rewardUnit: rate?.kind === 'apr' ? 'APR' : 'APY',
      withdrawal:
        withdrawal.find(
          (path) => path.kind !== 'instant' && path.waitSeconds,
        ) ?? withdrawal[0],
      website: '',
      poolFee: '',
      totalStaked: '',
      totalStakedFiatValue: '',
      totalFiatValue: offer.tvlFiatValue ?? '',
      minStakeAmount: '',
      maxStakeAmount: '',
      alerts: [],
      buttonStake: available,
      buttonUnstake: offer.actions.includes('redeem'),
    },
  };
  return { ...common, kind: 'protocol', isFixedRate: fixed, item };
}
// Keep the desktop spelling out of the phone protocol search and route names.
export function getCatalogProviderName(provider: string, label?: string) {
  const name = getEarnProviderDisplayName(provider);
  if (name === EEarnProviderEnum.EtherFi) return 'ether.fi';
  return label || name;
}

export function getCatalogMaturity(offer?: IEarnCatalogOffer) {
  return offer?.kind === 'protocol' && offer.maturityAt
    ? formatDate(new Date(offer.maturityAt), { hideTimeForever: true })
    : undefined;
}
export function getCatalogAsset(
  item: IEarnCatalogItem | IEarnHolding,
): IEarnAvailableAsset {
  const holding = 'protocols' in item;
  const offers = holding ? item.protocols : item.offers;
  const rate = holding ? item.apy : (item.rateRange?.max ?? '');
  const bonus = offers.find((o) => o.bonusLabel)?.bonusLabel;
  return {
    name: holding ? item.symbol : item.name || item.symbol,
    symbol: item.symbol,
    logoURI: item.logoURI,
    apr: rate,
    aprWithoutFee: rate,
    aprInfo: item.aprInfo,
    rewardUnit: !holding && item.rateRange?.kind === 'apr' ? 'APR' : 'APY',
    tags: [],
    badges: bonus
      ? [{ tagKey: 'earn_bonus', tag: bonus, badgeType: 'success' }]
      : undefined,
    protocols: offers.map((offer) => ({
      networkId: offer.networkId,
      provider: offer.provider,
      vault: offer.kind === 'protocol' ? offer.vault : undefined,
    })),
  };
}
export function projectCatalog(
  item: IEarnCatalogItem,
  networks: ICatalogNetworks,
  currency: string,
): IDesktopCatalogRow {
  return {
    item,
    currency,
    asset: getCatalogAsset(item),
    offers: item.offers.map((offer) =>
      asDesktopOffer(
        offer,
        item,
        item.productType === 'fixed',
        networks,
        currency,
      ),
    ),
  };
}

const isArbitrumUSDaiOffer = (offer: IEarnDesktopHoldOffer) =>
  offer.kind === 'protocol' &&
  normalizeToEarnProvider(offer.item.provider.name) ===
    EEarnProviderEnum.USDai &&
  offer.item.network.networkId === getNetworkIdsMap().arbitrum;

const CANONICAL_USDC_BY_NETWORK: ReadonlyArray<readonly [string, string]> = [
  ['evm--1', EthereumUSDC],
  ['evm--56', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'],
  ['evm--137', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
  ['evm--42161', ArbitrumUSDC],
  ['evm--8453', BaseUSDC],
  ['evm--999', '0xb88339cb7199b77e23db6e890353e22632ba630f'],
  ['sol--101', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
  ['sui--mainnet', SuiUSDC],
];

function hasCanonicalUsdcContract(row: IDesktopCatalogRow): boolean {
  return row.item.offers.some((offer) => {
    const normalized = normalizeTokenContractAddress({
      networkId: offer.networkId,
      contractAddress: offer.token.address,
    });
    if (!normalized) return false;
    return CANONICAL_USDC_BY_NETWORK.some(
      ([netId, contract]) =>
        netId === offer.networkId &&
        normalizeTokenContractAddress({
          networkId: netId,
          contractAddress: contract,
        }) === normalized,
    );
  });
}

function pickCanonicalFlexibleUsdcRow(
  rows: readonly IDesktopCatalogRow[],
): IDesktopCatalogRow | undefined {
  const flexibleUsdcRows = rows.filter(
    (row) =>
      row.item.productType === 'flexible' &&
      row.item.symbol.toUpperCase() === 'USDC',
  );
  return (
    flexibleUsdcRows.find(hasCanonicalUsdcContract) ??
    flexibleUsdcRows.find((row) => row.item.assetId === 'usdc')
  );
}

function catalogOfferPositionKey(offer: IEarnCatalogOffer): string {
  const ref = offer.positionRef ?? offer;
  if ('reserveAddress' in ref) {
    return JSON.stringify([
      buildBorrowMarketKey(ref),
      normalizeTaskAccountAddress(ref.networkId, ref.reserveAddress),
    ]);
  }
  return JSON.stringify([
    ref.provider.toLowerCase(),
    ref.networkId,
    ref.symbol.toLowerCase(),
    normalizeTaskAccountAddress(ref.networkId, ref.vault) ?? '',
  ]);
}

function formatCatalogPercentage(value: string): string {
  const num = new BigNumber(value);
  if (num.gt(0) && num.lt(0.01)) {
    return '<0.01%';
  }
  return `${num.toFixed(2)}%`;
}

function summarizeProjectedCatalogItem(
  baseItem: IEarnCatalogItem,
  offers: readonly IEarnDesktopHoldOffer[],
): IEarnCatalogItem {
  const catalogOffers = offers.flatMap((entry) =>
    entry.catalogOffer ? [entry.catalogOffer] : [],
  );
  const availableOffers = catalogOffers.filter(isCatalogEntryAvailable);
  const rateSourceOffers = availableOffers.length
    ? availableOffers
    : catalogOffers;
  const numericalRates = rateSourceOffers.flatMap(({ rate }) =>
    !rate || rate.kind === 'points' ? [] : [rate],
  );
  let rateRange: IEarnCatalogItem['rateRange'] = null;
  let aprInfo: IEarnCatalogItem['aprInfo'];
  if (numericalRates.length) {
    const firstKind = numericalRates[0].kind;
    const values = numericalRates.map((rate) => new BigNumber(rate.value));
    const min = BigNumber.min(...values).toFixed();
    const max = BigNumber.max(...values).toFixed();
    const kind = numericalRates.some((rate) => rate.kind !== firstKind)
      ? 'mixed'
      : firstKind;
    rateRange = { kind, min, max };
    const isHighlighted = rateSourceOffers.some(({ aprInfo: info }) =>
      Boolean(info?.highlight),
    );
    const minText = formatCatalogPercentage(min);
    const maxText = formatCatalogPercentage(max);
    const text = minText === maxText ? maxText : `${minText} - ${maxText}`;
    const normal = isHighlighted
      ? { text, color: '$textSuccess' as const }
      : { text };
    aprInfo = { normal, ...(isHighlighted ? { highlight: normal } : {}) };
  } else {
    const points = rateSourceOffers.find(({ rate }) => rate?.kind === 'points');
    if (points) {
      rateRange = { kind: 'points', min: '0', max: '0' };
      aprInfo = points.aprInfo;
    }
  }

  const orderedForTvl = [...catalogOffers].toSorted(
    (a, b) => Number(Boolean(a.positionRef)) - Number(Boolean(b.positionRef)),
  );
  const positions = new Map<string, string | null>();
  for (const offer of orderedForTvl) {
    const key = catalogOfferPositionKey(offer);
    if (!positions.has(key) || positions.get(key) === null) {
      positions.set(key, offer.tvlFiatValue);
    }
  }
  let tvlFiatValue: string | null = null;
  if (positions.size > 0) {
    let total = new BigNumber(0);
    let hasMissing = false;
    for (const value of positions.values()) {
      if (value === null) {
        hasMissing = true;
        break;
      }
      total = total.plus(value);
    }
    tvlFiatValue = hasMissing ? null : total.toFixed();
  }

  return {
    ...baseItem,
    rateRange,
    aprInfo,
    tvlFiatValue,
  };
}

export function appendCatalogStrategies(
  rows: IDesktopCatalogRow[],
  fallbackRows?: IDesktopCatalogRow[],
): IDesktopCatalogRow[] {
  const strategySourceRows = rows.filter(
    (row) =>
      row.item.productType === 'flexible' &&
      row.item.symbol.toUpperCase() === 'USDAI',
  );
  const strategyCandidates = strategySourceRows.flatMap((row) =>
    row.offers.filter(
      (offer) =>
        isArbitrumUSDaiOffer(offer) &&
        offer.catalogOffer &&
        isCatalogEntryAvailable(offer.catalogOffer),
    ),
  );
  if (!strategyCandidates.length) return rows;
  const strategyProtocols = strategyCandidates.map((offer) => ({
    networkId:
      offer.kind === 'protocol'
        ? offer.item.network.networkId
        : offer.offer.market.networkId,
    provider:
      offer.kind === 'protocol'
        ? offer.item.provider.name
        : offer.offer.market.provider,
    vault: offer.kind === 'protocol' ? offer.item.provider.vault : undefined,
  }));
  const projectOntoUsdc = (row: IDesktopCatalogRow) =>
    strategyCandidates.map(
      (offer): IEarnDesktopHoldOffer => ({
        ...offer,
        key: buildUSDaiStrategyOfferKey(offer.key),
        strategyKind: 'usdai-usdc',
        catalogAsset: {
          assetId: row.item.assetId,
          category: row.item.category,
        },
      }),
    );
  const targetRow = pickCanonicalFlexibleUsdcRow(rows);
  if (targetRow) {
    return rows.map((row) => {
      if (row !== targetRow || row.offers.some(isArbitrumUSDaiOffer)) {
        return row;
      }
      const combinedOffers = [...row.offers, ...projectOntoUsdc(row)].toSorted(
        (a, b) =>
          compareCatalogValues(
            catalogRateValue(a.catalogOffer?.rate),
            catalogRateValue(b.catalogOffer?.rate),
            true,
          ),
      );
      const updatedItem = summarizeProjectedCatalogItem(
        row.item,
        combinedOffers,
      );
      const baseAsset = getCatalogAsset(updatedItem);
      const hasArbitrumProtocol = baseAsset.protocols.some(
        (item) => item.networkId === getNetworkIdsMap().arbitrum,
      );
      return {
        ...row,
        item: updatedItem,
        asset: hasArbitrumProtocol
          ? baseAsset
          : {
              ...baseAsset,
              protocols: [...baseAsset.protocols, ...strategyProtocols],
            },
        offers: combinedOffers,
      };
    });
  }
  if (fallbackRows?.length) {
    const templateUsdcRow = pickCanonicalFlexibleUsdcRow(fallbackRows);
    const sourceRow = strategySourceRows[0];
    if (templateUsdcRow && sourceRow) {
      const projectedOffers = projectOntoUsdc(templateUsdcRow).toSorted(
        (a, b) =>
          compareCatalogValues(
            catalogRateValue(a.catalogOffer?.rate),
            catalogRateValue(b.catalogOffer?.rate),
            true,
          ),
      );
      const synthesizedItem = summarizeProjectedCatalogItem(
        { ...templateUsdcRow.item, offers: [] },
        projectedOffers,
      );
      return [
        ...rows,
        {
          currency: sourceRow.currency,
          item: synthesizedItem,
          asset: {
            ...getCatalogAsset(synthesizedItem),
            protocols: strategyProtocols,
          },
          offers: projectedOffers,
        },
      ];
    }
  }
  return rows;
}
// A holding's recommendation moved to an offer it can pay for: that offer's
// rate, and what the balance earns a year at it. Points or a rate not known
// write no percentage and earn no figure a year
function recommendOffer(
  item: IEarnHolding,
  offer: IEarnHolding['protocols'][number],
): IEarnHolding {
  const rate = offer.rate?.kind === 'points' ? undefined : offer.rate?.value;
  return {
    ...item,
    preferredOfferId: offer.offerId,
    apy: rate ?? '0',
    aprInfo: offer.aprInfo ?? {
      normal: {
        text: rate === undefined ? '—' : `${new BigNumber(rate).toFixed(2)}%`,
      },
    },
    annualEarningsFiatValue:
      getEarnYearlyEstimate({
        fiatValue: item.balanceFiatValue,
        apr: Number(rate ?? 0),
      }) ?? '0',
  };
}

export function projectHolding(
  item: IEarnHolding,
  currency: string,
): IEarnDesktopHoldRow | undefined {
  const preferred = item.protocols.find(
    (o) => o.offerId === item.preferredOfferId,
  );
  if (!preferred) throw new OneKeyLocalError('Missing preferred holding offer');
  // The row recommends an offer the token pays for from where it is held: the
  // server's, else the best rate that can be paid. Where none can, the token
  // has no row (OK-68935)
  const heldNetworkIds = item.networks.map((network) => network.networkId);
  const recommended = canEarnHoldingPayFor(preferred, heldNetworkIds)
    ? preferred
    : item.protocols
        .filter((o) => !o.disable && canEarnHoldingPayFor(o, heldNetworkIds))
        .toSorted((a, b) =>
          compareCatalogValues(
            catalogRateValue(a.rate),
            catalogRateValue(b.rate),
            true,
          ),
        )[0];
  if (!recommended) return undefined;
  const recommendation =
    recommended === preferred ? item : recommendOffer(item, recommended);
  // A recommendation moved leads the offers: the row takes its bonus mark
  // from the first one
  const protocols =
    recommended === preferred
      ? item.protocols
      : [recommended, ...item.protocols.filter((o) => o !== recommended)];
  const networks = new Map<string, { name: string; logoURI: string }>();
  const offers = protocols.map((offer) =>
    asDesktopOffer(
      offer,
      item,
      offer.productType === 'fixed',
      networks,
      currency,
    ),
  );
  return {
    key: item.assetId,
    asset: getCatalogAsset(recommendation),
    offers,
    recommendation: { item: recommendation, currency },
    amount: item.balance,
    fiatValueUsd: currency.toLowerCase() === 'usd' ? item.balanceFiatValue : '',
    networkIds: heldNetworkIds,
    token: {
      $key: item.assetId,
      networkId: recommended.networkId,
      decimals: recommended.token.decimals,
      symbol: item.symbol,
      name: item.symbol,
      logoURI: item.logoURI,
      address: recommended.token.address,
      isNative: recommended.token.address === '',
    },
  };
}

export function getCatalogSupplyDeposit(
  market: IEarnDesktopAccountMarket | undefined,
  networkId: string,
  reserveAddress: string,
) {
  if (
    !market?.reserves ||
    market.accountDataUnavailable ||
    market.accountIdentityUnverified
  )
    return undefined;
  const address = normalizeTaskAccountAddress(networkId, reserveAddress);
  const supply = market.reserves.supplied?.assets?.find(
    (asset) =>
      normalizeTaskAccountAddress(networkId, asset.reserveAddress) === address,
  );
  if (!supply) return 0;
  const value = Number(supply.suppliedAmount.fiatValue ?? Number.NaN);
  if (hasPositiveBorrowBalance(supply.suppliedAmount) && !(value > 0))
    return undefined;
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function getCatalogDeposits(
  item: IEarnCatalogItem,
  markets: IEarnDesktopAccountMarket[],
  getReadState?: (
    provider: string,
    networkId: string,
    symbol: string,
    vault?: string,
  ) => number | 'pending' | 'failed',
) {
  const byOffer = new Map<string, number>();
  const counted = new Set<string>();
  let total = new BigNumber(0);
  item.offers.forEach((offer) => {
    const ref = offer.positionRef ?? offer;
    const { provider, networkId } = ref;
    let key: string;
    let value: number | undefined;
    if ('reserveAddress' in ref) {
      const marketKey = buildBorrowMarketKey(ref);
      const market = markets.find(
        (entry) => buildBorrowMarketKey(entry.market) === marketKey,
      );
      value = getCatalogSupplyDeposit(market, networkId, ref.reserveAddress);
      if (value === undefined) return;
      const address = normalizeTaskAccountAddress(
        networkId,
        ref.reserveAddress,
      );
      key = JSON.stringify([marketKey, address]);
    } else {
      key = JSON.stringify([
        provider.toLowerCase(),
        networkId,
        ref.symbol.toLowerCase(),
        normalizeTaskAccountAddress(networkId, ref.vault) ?? '',
      ]);
      const state = getReadState?.(provider, networkId, ref.symbol, ref.vault);
      if (typeof state !== 'number') return;
      value = state;
    }
    if (!Number.isFinite(value)) return;
    byOffer.set(offer.offerId, value);
    if (!counted.has(key)) {
      counted.add(key);
      total = total.plus(value);
    }
  });
  return {
    byOffer,
    total: total.toNumber(),
    complete: byOffer.size === item.offers.length,
  };
}
