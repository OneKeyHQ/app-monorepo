import BigNumber from 'bignumber.js';

import { EHyperLiquidAbstractionMode } from '../../types/hyperliquid/types';
import {
  PERPS_HL_PORTFOLIO_ACTIVE_MAX_AGE_MS,
  PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_AGE_MS,
} from '../consts/perpCache';

import {
  buildPreferredSpotUniverseByBaseNameMap,
  calculateSpotBalancesTotalUsd,
} from './perpsUtils';

import type {
  IHyperliquidPerpPositionSnapshot,
  IHyperliquidPortfolioSnapshot,
  IHyperliquidSpotBalanceSnapshot,
} from '../../types/hyperliquid/portfolio';
import type {
  IClearinghouseStateResponse,
  ISpotBalance,
  ISpotClearinghouseStateResponse,
  ISpotMetaAndAssetCtxsResponse,
} from '../../types/hyperliquid/sdk';

const USDC = 'USDC';
const CLEARINGHOUSE_SUMMARY_FIELDS = [
  'accountValue',
  'totalNtlPos',
  'totalRawUsd',
  'totalMarginUsed',
] as const;

type IClearinghouseSummary = IClearinghouseStateResponse['marginSummary'];
type IPerpAssetPosition = IClearinghouseStateResponse['assetPositions'][number];
type IRawSpotBalance = ISpotClearinghouseStateResponse['balances'][number];

function isSupportedSpotBalance(
  balance: IRawSpotBalance,
): balance is ISpotBalance {
  return 'token' in balance;
}

export interface IAggregateClearinghouseStateInput {
  dex?: string;
  state: IClearinghouseStateResponse | undefined | null;
}

function safeBN(v: string | number | undefined | null): BigNumber {
  const bn = new BigNumber(v ?? 0);
  return bn.isFinite() ? bn : new BigNumber(0);
}

function createEmptyClearinghouseSummary(): IClearinghouseSummary {
  return {
    accountValue: '0',
    totalNtlPos: '0',
    totalRawUsd: '0',
    totalMarginUsed: '0',
  };
}

function addClearinghouseSummary(
  target: IClearinghouseSummary,
  source: IClearinghouseSummary | undefined,
) {
  CLEARINGHOUSE_SUMMARY_FIELDS.forEach((field) => {
    target[field] = safeBN(target[field])
      .plus(safeBN(source?.[field]))
      .toFixed();
  });
}

function getDexPrefixedCoin(coin: string, dex: string | undefined): string {
  const normalizedDex = dex?.trim();
  if (!normalizedDex || coin.includes(':')) {
    return coin;
  }
  return `${normalizedDex}:${coin}`;
}

export function aggregateClearinghouseStates(
  inputs: IAggregateClearinghouseStateInput[],
): IClearinghouseStateResponse | undefined {
  if (inputs.length === 0) {
    return undefined;
  }

  const validInputs = inputs.filter(
    (
      input,
    ): input is {
      dex?: string;
      state: IClearinghouseStateResponse;
    } => Boolean(input.state),
  );
  if (validInputs.length === 0) {
    return undefined;
  }

  const marginSummary = createEmptyClearinghouseSummary();
  const crossMarginSummary = createEmptyClearinghouseSummary();
  const assetPositions: IClearinghouseStateResponse['assetPositions'] = [];
  let crossMaintenanceMarginUsed = new BigNumber(0);
  let withdrawable = new BigNumber(0);
  let time = 0;

  validInputs.forEach(({ dex, state }) => {
    addClearinghouseSummary(marginSummary, state.marginSummary);
    addClearinghouseSummary(crossMarginSummary, state.crossMarginSummary);
    crossMaintenanceMarginUsed = crossMaintenanceMarginUsed.plus(
      safeBN(state.crossMaintenanceMarginUsed),
    );
    withdrawable = withdrawable.plus(safeBN(state.withdrawable));
    time = Math.max(time, state.time ?? 0);

    assetPositions.push(
      ...(state.assetPositions ?? []).map((assetPosition) => {
        const coin = assetPosition.position.coin;
        const prefixedCoin = getDexPrefixedCoin(coin, dex);
        if (prefixedCoin === coin) {
          return assetPosition;
        }
        return {
          ...assetPosition,
          position: {
            ...assetPosition.position,
            coin: prefixedCoin,
          },
        };
      }),
    );
  });

  return {
    ...validInputs[0].state,
    marginSummary,
    crossMarginSummary,
    crossMaintenanceMarginUsed: crossMaintenanceMarginUsed.toFixed(),
    withdrawable: withdrawable.toFixed(),
    assetPositions,
    time,
  };
}

export function buildSpotTokenUsdPrices(
  spotUniverses: { name: string; baseName: string; quoteName: string }[],
  getMark: (pair: string) => string | undefined,
): Record<string, string> {
  const preferred = buildPreferredSpotUniverseByBaseNameMap(spotUniverses);
  const prices: Record<string, string> = { [USDC]: '1' };
  Object.values(preferred).forEach(({ name, baseName, quoteName }) => {
    if (baseName === USDC) return;
    let conversion: string | undefined = '1';
    if (quoteName !== USDC) {
      const quoteMarket = preferred[quoteName];
      if (quoteMarket?.quoteName !== USDC) return;
      conversion = getMark(quoteMarket.name);
    }
    const mark = getMark(name);
    if (mark !== undefined && conversion !== undefined) {
      const usd = new BigNumber(mark).times(conversion);
      if (usd.isFinite() && usd.gte(0)) prices[baseName] = usd.toFixed();
    }
  });
  return prices;
}

export function buildSpotPriceMap(
  metaAndCtxs: ISpotMetaAndAssetCtxsResponse,
): Record<string, string> {
  const [meta, ctxs] = metaAndCtxs ?? [];
  if (!meta?.universe || !meta?.tokens || !Array.isArray(ctxs))
    return { [USDC]: '1' };
  const tokens = new Map(meta.tokens.map((token) => [token.index, token.name]));
  const spotUniverses = meta.universe.flatMap((pair) => {
    const baseName = tokens.get(pair.tokens[0]);
    const quoteName = tokens.get(pair.tokens[1]);
    return baseName && quoteName
      ? [{ name: pair.name, baseName, quoteName }]
      : [];
  });
  const marks = new Map(ctxs.map((ctx) => [ctx.coin, ctx.markPx]));
  const priceMap = buildSpotTokenUsdPrices(spotUniverses, (pair) =>
    marks.get(pair),
  );
  for (const ctx of ctxs) {
    if (ctx.coin.startsWith('#')) priceMap[ctx.coin] = ctx.markPx;
  }
  return priceMap;
}

export function spotBalancesNeedPriceRefresh(
  balances: ReadonlyArray<{ coin: string; total: string }> | undefined,
): boolean {
  return Boolean(
    balances?.some((b) => b.coin !== USDC && !safeBN(b.total).isZero()),
  );
}

export function hasSpotOutcomeBalances(
  balances: ReadonlyArray<{ coin: string; total: string }> | undefined,
) {
  return Boolean(
    balances?.some(
      (balance) =>
        balance.coin.startsWith('+') && !safeBN(balance.total).isZero(),
    ),
  );
}

export function spotNeedsPrices(
  spot: ISpotClearinghouseStateResponse | undefined,
): boolean {
  return spotBalancesNeedPriceRefresh(spot?.balances);
}

export function getHyperliquidPortfolioSnapshotMaxAge(
  snapshot: Pick<
    IHyperliquidPortfolioSnapshot,
    'isDegraded' | 'perpPositions' | 'spotBalances' | 'hasOutcomeBalances'
  >,
): number {
  if (
    snapshot.isDegraded ||
    snapshot.hasOutcomeBalances ||
    snapshot.perpPositions.length > 0 ||
    spotBalancesNeedPriceRefresh(snapshot.spotBalances)
  ) {
    // Degraded snapshots should recover quickly; marked-to-market snapshots move with price.
    return PERPS_HL_PORTFOLIO_ACTIVE_MAX_AGE_MS;
  }
  return PERPS_HL_PORTFOLIO_SNAPSHOT_MAX_AGE_MS;
}

export function isHyperliquidPortfolioSnapshotFresh(
  snapshot: Pick<
    IHyperliquidPortfolioSnapshot,
    | 'fetchedAt'
    | 'isDegraded'
    | 'perpPositions'
    | 'spotBalances'
    | 'hasOutcomeBalances'
  >,
  now = Date.now(),
): boolean {
  return (
    now - snapshot.fetchedAt <= getHyperliquidPortfolioSnapshotMaxAge(snapshot)
  );
}

export function isUnifiedPortfolioMode(
  mode: EHyperLiquidAbstractionMode | string | undefined,
) {
  return (
    mode === EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT ||
    mode === EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN
  );
}

export function getActivePerpAssetPositions(
  positions: IPerpAssetPosition[] | undefined | null,
): IPerpAssetPosition[] {
  return (positions ?? []).filter((position) =>
    safeBN(position.position?.szi).abs().gt(0),
  );
}

export function getActivePerpPositionsUnrealizedPnl(
  positions: IPerpAssetPosition[] | undefined | null,
): string {
  return getActivePerpAssetPositions(positions)
    .reduce(
      (sum, position) => sum.plus(safeBN(position.position?.unrealizedPnl)),
      new BigNumber(0),
    )
    .toFixed();
}

export function getIsolatedPerpPositionsMarginUsed(
  positions: IPerpAssetPosition[] | undefined | null,
): string {
  return getActivePerpAssetPositions(positions)
    .filter((position) => position.position?.leverage?.type === 'isolated')
    .reduce(
      (sum, position) => sum.plus(safeBN(position.position?.marginUsed)),
      new BigNumber(0),
    )
    .toFixed();
}

function mergeNonUnifiedPerpsUsdcBalance({
  balances,
  perpsTotalRawUsd,
  perpsWithdrawable,
}: {
  balances: ISpotBalance[];
  perpsTotalRawUsd: string;
  perpsWithdrawable: string;
}): ISpotBalance[] {
  const perpsUsdcTotalBN = safeBN(perpsTotalRawUsd);
  if (perpsUsdcTotalBN.lte(0)) {
    return balances;
  }

  const perpsUsdcHoldBN = BigNumber.max(
    perpsUsdcTotalBN.minus(safeBN(perpsWithdrawable)),
    0,
  );
  let merged = false;
  const nextBalances = balances.map((balance) => {
    if (balance.token !== 0) {
      return balance;
    }
    merged = true;
    const total = safeBN(balance.total).plus(perpsUsdcTotalBN).toFixed();
    return {
      ...balance,
      coin: USDC,
      total,
      hold: safeBN(balance.hold).plus(perpsUsdcHoldBN).toFixed(),
      entryNtl: total,
    };
  });

  if (merged) {
    return nextBalances;
  }
  return [
    ...nextBalances,
    {
      coin: USDC,
      token: 0,
      total: perpsUsdcTotalBN.toFixed(),
      hold: perpsUsdcHoldBN.toFixed(),
      entryNtl: perpsUsdcTotalBN.toFixed(),
    },
  ];
}

export function assembleHyperliquidSnapshot(args: {
  address: string;
  clearinghouse: IClearinghouseStateResponse | undefined;
  spot: ISpotClearinghouseStateResponse | undefined;
  priceMap: Record<string, string>;
  fallbackOutcomes?: ReadonlySet<number>;
  getSpotUniverseName?: (coin: string) => string | undefined;
  abstractionMode?: EHyperLiquidAbstractionMode | string | undefined;
  isDegraded?: boolean;
  now: number;
}): IHyperliquidPortfolioSnapshot {
  const {
    clearinghouse,
    spot,
    priceMap,
    fallbackOutcomes,
    getSpotUniverseName,
    now,
  } = args;
  const address = (args.address || '').toLowerCase();
  const clearinghouseAccountValue =
    clearinghouse?.marginSummary?.accountValue ?? '0';
  const clearinghouseTotalRawUsd =
    clearinghouse?.marginSummary?.totalRawUsd ?? '0';
  const totalMarginUsed = clearinghouse?.marginSummary?.totalMarginUsed ?? '0';

  const activeAssetPositions = getActivePerpAssetPositions(
    clearinghouse?.assetPositions,
  );
  const perpPositions: IHyperliquidPerpPositionSnapshot[] =
    activeAssetPositions.map((p) => ({
      coin: p.position.coin,
      szi: p.position.szi,
      entryPx: p.position.entryPx,
      positionValue: p.position.positionValue,
      unrealizedPnl: p.position.unrealizedPnl,
      returnOnEquity: p.position.returnOnEquity,
      liquidationPx: p.position.liquidationPx,
      marginUsed: p.position.marginUsed,
      leverageType: p.position.leverage.type,
      leverageValue: p.position.leverage.value,
      cumFundingSinceOpen: p.position.cumFunding.sinceOpen,
    }));
  const totalUnrealizedPnl = getActivePerpPositionsUnrealizedPnl(
    clearinghouse?.assetPositions,
  );

  let degraded = Boolean(args.isDegraded);
  const getMarkPrice = (coin: string) => priceMap[coin];
  const isUnified = isUnifiedPortfolioMode(args.abstractionMode);
  const allSpotBalances = spot?.balances ?? [];
  const rawSpotBalances = allSpotBalances.filter(isSupportedSpotBalance);
  const hasOutcomeBalances = hasSpotOutcomeBalances(allSpotBalances);
  // Keep raw spot balances for totals; the merged USDC row is display-only
  // because non-unified clearinghouse accountValue already includes perps USDC.
  const displaySpotBalances = isUnified
    ? rawSpotBalances
    : mergeNonUnifiedPerpsUsdcBalance({
        balances: rawSpotBalances,
        perpsTotalRawUsd: clearinghouseTotalRawUsd,
        perpsWithdrawable: clearinghouse?.withdrawable ?? '0',
      });
  const spotTotal = calculateSpotBalancesTotalUsd({
    balances: allSpotBalances,
    fallbackOutcomes,
    getMarkPrice,
  });
  if (spotTotal.missingPriceCoins.length > 0) {
    degraded = true;
  }
  const spotBalances: IHyperliquidSpotBalanceSnapshot[] =
    displaySpotBalances.map((b) => {
      const rawPrice = b.coin === USDC ? '1' : getMarkPrice(b.coin);
      const priceBN =
        rawPrice !== undefined ? new BigNumber(rawPrice) : undefined;
      const priceUsable =
        priceBN !== undefined && priceBN.isFinite() && priceBN.gte(0);
      const totalBN = safeBN(b.total);
      const valueUsd = priceUsable
        ? totalBN.times(priceBN).toFixed()
        : undefined;
      if (!priceUsable && totalBN.gt(0)) degraded = true;
      return {
        coin: b.coin,
        spotUniverseName: getSpotUniverseName?.(b.coin),
        token: b.token,
        total: b.total,
        hold: b.hold,
        entryNtl: b.entryNtl,
        priceUsd: priceUsable ? rawPrice : undefined,
        valueUsd,
      };
    });

  const spotTotalUsd = spotTotal.totalUsd;
  const usdcBalance = rawSpotBalances.find((b) => b.token === 0);
  const accountValue = isUnified ? spotTotalUsd : clearinghouseAccountValue;
  const withdrawable = isUnified
    ? safeBN(usdcBalance?.total).minus(safeBN(usdcBalance?.hold)).toFixed()
    : (clearinghouse?.withdrawable ?? '0');
  const netWorthUsd = isUnified
    ? spotTotalUsd
    : safeBN(clearinghouseAccountValue).plus(spotTotalUsd).toFixed();
  const hasPerp =
    safeBN(clearinghouseAccountValue).gt(0) || perpPositions.length > 0;
  const hasSpot = spotBalances.some((b) => !safeBN(b.total).isZero());

  return {
    address,
    isEmpty: !degraded && !hasPerp && !hasSpot && !hasOutcomeBalances,
    accountValue,
    withdrawable,
    totalMarginUsed,
    totalUnrealizedPnl,
    perpPositions,
    spotBalances,
    spotTotalUsd,
    hasOutcomeBalances,
    // Equity needs spot balances in every mode and all clearinghouses only in non-unified modes.
    hasCompleteNetWorth: Boolean(
      spot && (isUnified || (clearinghouse && !args.isDegraded)),
    ),
    netWorthUsd,
    abstractionMode: args.abstractionMode,
    source: 'rest',
    isDegraded: degraded,
    summaryUpdatedAt: now,
    spotUpdatedAt: now,
    priceCachedAt: now,
    fetchedAt: now,
  };
}
