import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import type {
  IEarnCatalogItem,
  IEarnCatalogOffer,
  IEarnHolding,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { hasPositiveBorrowBalance } from '../../../Borrow/components/borrowBalance.utils';
import { takesEarnPayWith } from '../../protocols';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';
import { getEarnYearlyEstimate } from '../../utils/availableAssetsUtils';

import type {
  IEarnDesktopHoldOffer,
  IEarnDesktopHoldRow,
  IEarnDesktopTokenOffer,
} from './earnDesktopHome.utils';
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
    return {
      ...common,
      kind: 'lending',
      isFixedRate: false,
      offer: {
        key: offer.offerId,
        market,
        marketLabel: offer.marketName,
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
/**
 * Whether a held token pays for an offer: held on the offer's network, or
 * brought there by Pay with first. A market's form (Pendle) takes no Pay with,
 * so only a balance on its own network pays for it (OK-68935)
 */
function canHoldingPayFor(
  offer: { networkId: string; provider: string },
  heldNetworkIds: readonly string[],
) {
  return (
    heldNetworkIds.includes(offer.networkId) || takesEarnPayWith(offer.provider)
  );
}

// A holding's recommendation moved to an offer it can pay for: that offer's
// rate, and what the balance earns a year at it
function recommendOffer(
  item: IEarnHolding,
  offer: IEarnHolding['protocols'][number],
): IEarnHolding {
  const rate = catalogRateValue(offer.rate) ?? '0';
  return {
    ...item,
    preferredOfferId: offer.offerId,
    apy: rate,
    aprInfo: offer.aprInfo ?? {
      normal: { text: `${new BigNumber(rate).toFixed(2)}%` },
    },
    annualEarningsFiatValue:
      getEarnYearlyEstimate({
        fiatValue: item.balanceFiatValue,
        apr: Number(rate),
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
  const recommended = canHoldingPayFor(preferred, heldNetworkIds)
    ? preferred
    : item.protocols
        .filter((o) => !o.disable && canHoldingPayFor(o, heldNetworkIds))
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
