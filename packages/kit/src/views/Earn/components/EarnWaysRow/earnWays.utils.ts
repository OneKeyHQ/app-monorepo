import BigNumber from 'bignumber.js';

import {
  canConvertFiat,
  convertFiat,
} from '@onekeyhq/kit/src/utils/fiatConvert';
import { getFundingTxKey } from '@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction/useEModeFundingTx';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import {
  countLeadingZeroDecimals,
  numberFormat,
} from '@onekeyhq/shared/src/utils/numberUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import type { ICurrencyItem } from '@onekeyhq/shared/types';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';

import type {
  IEarnWay,
  IEarnWayNeed,
  IEarnWayPurpose,
  IEarnWaySource,
} from './earnWays.types';

/** A bridge or swap loses a little on the way, so an own way sends this much more. */
export const EARN_WAYS_MARGIN = 0.02;
// The least share of the need's value a same-named coin on another network
// must be worth to be bridged in its place (a lost peg or a stale price)
export const EARN_WAYS_BRIDGE_MIN_VALUE = 0.9;

// formatBalance's precision: 4 decimals, or 4 digits after the leading zeros.
const BALANCE_DIGITS = 4;

function toPositive(value: BigNumber.Value | undefined) {
  if (value === undefined || value === '') return undefined;
  const bn = new BigNumber(value);
  return bn.isFinite() && bn.gt(0) ? bn : undefined;
}

export function isEarnWayShort(amount: string | undefined): boolean {
  return toPositive(amount) !== undefined;
}

/** Whether a need is still short: its amount, or for an open need any of the coin */
export function isEarnWayNeedShort(
  need: Pick<IEarnWayNeed, 'amount' | 'held' | 'open'>,
): boolean {
  return need.open
    ? toPositive(need.held) === undefined
    : isEarnWayShort(need.amount);
}

/**
 * Rounds up to the precision the balance formatter shows, so an amount the
 * user is told to add never falls short of the real one.
 */
export function ceilEarnWayAmount(
  value: BigNumber.Value,
  decimals?: number,
): string {
  const bn = toPositive(value);
  if (!bn) return '0';
  const digits = BALANCE_DIGITS + (bn.lt(1) ? countLeadingZeroDecimals(bn) : 0);
  const places =
    typeof decimals === 'number' && decimals >= 0
      ? Math.min(digits, decimals)
      : digits;
  return bn.decimalPlaces(places, BigNumber.ROUND_UP).toFixed();
}

/** '0.00081 ETH': an amount the user has to add, rounded up. */
export function formatEarnWayAmount(
  amount: BigNumber.Value,
  token: Pick<IToken, 'symbol' | 'decimals'>,
) {
  const value = numberFormat(ceilEarnWayAmount(amount, token.decimals), {
    formatter: 'balance',
  });
  return `${value} ${token.symbol}`;
}

export function isSameEarnWayCoin(
  a: Pick<IToken, 'symbol'>,
  b: Pick<IToken, 'symbol'>,
) {
  const symbol = a.symbol?.trim().toUpperCase();
  return Boolean(symbol) && symbol === b.symbol?.trim().toUpperCase();
}

/**
 * What the amount's token lacks: the typed amount over the balance, rounded
 * up as the row shows it, or '0' when the balance covers it. Undefined while
 * either is unknown, but for `opensAtZero`: no amount yet asks for any of it.
 */
export function buildEarnBalanceNeed({
  amount,
  balance,
  opensAtZero,
  ...target
}: Omit<IEarnWayNeed, 'amount' | 'held' | 'open'> & {
  /** The typed amount, in display units */
  amount: string | undefined;
  /** The paying account's balance of the token, in display units */
  balance: string | undefined;
  /** With nothing held the token is missing before an amount is typed */
  opensAtZero?: boolean;
}): IEarnWayNeed | undefined {
  const typed = new BigNumber(amount ?? '');
  const held = new BigNumber(balance ?? '');
  if (!held.isFinite()) return undefined;
  if (opensAtZero && !toPositive(amount))
    return {
      ...target,
      amount: '0',
      held: held.toFixed(),
      // Met by the first of it that lands
      ...(held.gt(0) ? undefined : { open: true }),
    };
  if (!typed.isFinite()) return undefined;
  const missing = typed.minus(held);
  return {
    ...target,
    amount: missing.gt(0)
      ? ceilEarnWayAmount(missing, target.token.decimals)
      : '0',
    held: held.toFixed(),
  };
}

/** A quoted wait as the fee row says it: seconds under a minute, else whole minutes, rounded up. */
export function getEarnWayEta(
  seconds: number | undefined,
): { unit: 'sec' | 'min'; value: number } | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0)
    return undefined;
  if (seconds < 60) return { unit: 'sec', value: Math.ceil(seconds) };
  return { unit: 'min', value: Math.ceil(seconds / 60) };
}

/** The address Swap history reports for the token: '' for a native coin. */
export function getEarnWayTokenAddress(
  token: Pick<IToken, 'address' | 'isNative'>,
  networkId?: string,
) {
  if (token.isNative) return '';
  const raw = token.address ?? '';
  return networkId
    ? (normalizeTokenContractAddress({
        networkId,
        contractAddress: raw,
      }) ?? '')
    : raw.toLowerCase();
}

export type IEarnWaysSupport = {
  /** A swap on one network. */
  canSwapOn: (networkId: string) => boolean;
  /** A bridge, or a cross-network swap, from one network to another. */
  canBridge: (fromNetworkId: string, toNetworkId: string) => boolean;
  canBuy: boolean;
  canReceive: boolean;
};

function clampToBalance(amount: string, balance: BigNumber) {
  return balance.lt(amount) ? balance.toFixed() : amount;
}

type IEarnWayCandidate = {
  way: IEarnWay;
  /** Ranks candidates of one kind: the short network first, then the most */
  sameNetwork: boolean;
  size: BigNumber;
};

function isBetterCandidate(
  next: IEarnWayCandidate | undefined,
  current: IEarnWayCandidate | undefined,
): next is IEarnWayCandidate {
  if (!next) return false;
  if (!current) return true;
  if (next.sameNetwork !== current.sameNetwork) return next.sameNetwork;
  return next.size.gt(current.size);
}

/**
 * The ways that can cover what is short, in the row's order: the wallet's own
 * balances first (the same coin on another network is bridged, another coin
 * is swapped), then Card and Another wallet. At most one bridge and one swap:
 * the largest balance of the same coin, and another coin on the short network
 * before one elsewhere, the largest first. An open need takes a balance of any
 * size, and its ways name no amount.
 */
export function buildEarnWays({
  need,
  purpose,
  sources,
  support,
  margin = EARN_WAYS_MARGIN,
}: {
  need: IEarnWayNeed | undefined;
  purpose: IEarnWayPurpose;
  sources: IEarnWaySource[] | undefined;
  support: IEarnWaysSupport;
  margin?: number;
}): IEarnWay[] {
  if (!need) return [];
  const { networkId: needNetworkId, token: needToken } = need;
  const target = need.open
    ? undefined
    : toPositive(need.amount)?.times(1 + margin);
  if (!need.open && !target) return [];
  const needPrice = toPositive(need.priceUsd);
  const held = new BigNumber(need.held ?? '');
  const holdsSome = held.isFinite() && held.gt(0);

  const toBridge = (
    source: IEarnWaySource,
    amount: BigNumber,
  ): IEarnWayCandidate | undefined => {
    if (
      (target && amount.lt(target)) ||
      !support.canBridge(source.networkId, needNetworkId)
    )
      return undefined;
    // A coin by the same name is worth bridging only at about the need's
    // price: a worthless token named like it is no way in. Where the need's
    // price is known, the largest value goes first
    let size = amount;
    if (needPrice) {
      const price = toPositive(source.priceUsd);
      const value = price ? amount.times(price) : undefined;
      if (
        !value ||
        value.lt(
          (target ?? amount).times(needPrice).times(EARN_WAYS_BRIDGE_MIN_VALUE),
        )
      )
        return undefined;
      size = value;
    }
    return {
      sameNetwork: false,
      size,
      way: {
        key: `bridge:${source.key}`,
        kind: 'bridge',
        source,
        fromAmount:
          target &&
          clampToBalance(
            ceilEarnWayAmount(target, source.token.decimals),
            amount,
          ),
      },
    };
  };

  const toSwap = (
    source: IEarnWaySource,
    amount: BigNumber,
  ): IEarnWayCandidate | undefined => {
    const price = toPositive(source.priceUsd);
    if (!price || (target && !needPrice)) return undefined;
    const value = amount.times(price);
    const needValue = needPrice && target?.times(needPrice);
    const sameNetwork = source.networkId === needNetworkId;
    const canRun = sameNetwork
      ? // A swap on the short network pays its own fee there, in the very
        // coin that is short when the fee is what is short.
        support.canSwapOn(needNetworkId) && (purpose !== 'fee' || holdsSome)
      : support.canBridge(source.networkId, needNetworkId);
    if ((needValue && value.lt(needValue)) || !canRun) return undefined;
    return {
      sameNetwork,
      size: value,
      way: {
        key: `swap:${source.key}`,
        kind: 'swap',
        source,
        fromAmount:
          needValue &&
          clampToBalance(
            ceilEarnWayAmount(needValue.div(price), source.token.decimals),
            amount,
          ),
      },
    };
  };

  const best: { bridge?: IEarnWayCandidate; swap?: IEarnWayCandidate } = {};
  const needTokenAddress = getEarnWayTokenAddress(needToken, needNetworkId);
  (sources ?? []).forEach((source) => {
    const amount = toPositive(source.amount);
    if (!amount) return;
    const sameNetwork = source.networkId === needNetworkId;
    // The short token itself is what is short, not a way to it
    if (
      sameNetwork &&
      getEarnWayTokenAddress(source.token, source.networkId) ===
        needTokenAddress
    )
      return;
    // The same coin elsewhere is bridged; on the short network another
    // token by its name (a bridged USDC.e) is swapped
    if (!sameNetwork && isSameEarnWayCoin(source.token, needToken)) {
      const candidate = toBridge(source, amount);
      if (isBetterCandidate(candidate, best.bridge)) best.bridge = candidate;
      return;
    }
    const candidate = toSwap(source, amount);
    if (isBetterCandidate(candidate, best.swap)) best.swap = candidate;
  });
  const ways: IEarnWay[] = [];
  if (best.bridge) ways.push(best.bridge.way);
  if (best.swap) ways.push(best.swap.way);
  if (support.canBuy) ways.push({ key: 'card', kind: 'card' });
  if (support.canReceive) ways.push({ key: 'receive', kind: 'receive' });
  return ways;
}

/**
 * The swap a top-up opens: from a balance that covers the need, else from the
 * largest one Swap takes, naming no amount, else into the short coin alone
 */
export function buildEarnTopUpSwapWay({
  need,
  purpose,
  sources = [],
  support,
}: {
  need: IEarnWayNeed;
  purpose: IEarnWayPurpose;
  sources: IEarnWaySource[] | undefined;
  support: IEarnWaysSupport;
}): IEarnWay {
  const findWay = (target: IEarnWayNeed, held: IEarnWaySource[]) =>
    buildEarnWays({ need: target, purpose, sources: held, support }).find(
      (way) => way.source,
    );
  const covering = findWay(need, sources);
  if (covering) return covering;
  const getValue = ({ amount, priceUsd }: IEarnWaySource) =>
    (toPositive(amount)?.toNumber() ?? 0) *
    (toPositive(priceUsd)?.toNumber() ?? 0);
  const largest = sources
    .toSorted((a, b) => getValue(b) - getValue(a))
    .map((source) => findWay({ ...need, open: true }, [source]))
    .find((way) => way !== undefined);
  return largest ?? { key: 'swap', kind: 'swap' };
}

/**
 * A whole payment from Pay with's token on another network (12-10): all of
 * the typed amount goes to the need's network, whatever that network holds
 * already, so `amount` is the whole of it and `held` the balance it lands
 * in. Undefined while that balance is unknown
 */
export function buildEarnTransferNeed({
  amount,
  balance,
  ...target
}: Omit<IEarnWayNeed, 'amount' | 'held'> & {
  /** The typed amount, in the need token's units */
  amount: string | undefined;
  /** What the need's account holds there now, in display units */
  balance: string | undefined;
}): IEarnWayNeed | undefined {
  const whole = toPositive(amount);
  const held = new BigNumber(balance ?? '');
  if (!held.isFinite()) return undefined;
  return {
    ...target,
    amount: whole ? ceilEarnWayAmount(whole, target.token.decimals) : '0',
    held: held.toFixed(),
  };
}

/**
 * The one way a whole payment takes: exactly the typed amount of Pay with's
 * token, with no margin, bridged where it is the need's own coin and swapped
 * across otherwise, or swapped on the need's own network. None where Swap
 * can't run it or the token doesn't hold the amount
 */
export function buildEarnTransferWays({
  need,
  source,
  fromAmount,
  support,
}: {
  need: IEarnWayNeed | undefined;
  source: IEarnWaySource;
  fromAmount: string;
  support: IEarnWaysSupport;
}): IEarnWay[] {
  const sending = toPositive(fromAmount);
  const held = toPositive(source.amount);
  if (!need || !sending || !held || held.lt(sending)) return [];
  // On the need's own network it is a swap there (a protocol that runs the
  // deposit itself takes no combined order, 12-10)
  const canRun =
    source.networkId === need.networkId
      ? support.canSwapOn(need.networkId)
      : support.canBridge(source.networkId, need.networkId);
  if (!canRun) return [];
  const kind = isSameEarnWayCoin(source.token, need.token) ? 'bridge' : 'swap';
  return [
    {
      key: `${kind}:${source.key}`,
      kind,
      source,
      fromAmount: sending.toFixed(),
    },
  ];
}

/**
 * The row for an order already on its way to the short coin, e.g. a bridge
 * started before the form was closed: the way the row lists for the balance
 * it spends, or one built from that balance or from the order, put first
 * among the wallet's own ways.
 */
export function buildEarnResumedWays({
  order,
  need,
  ways,
  sources,
}: {
  order: ISwapTxHistory;
  need: IEarnWayNeed;
  ways: IEarnWay[];
  sources: IEarnWaySource[] | undefined;
}): { way: IEarnWay; ways: IEarnWay[] } {
  const { fromToken, fromAmount } = order.baseInfo;
  const fromAddress = getEarnWayTokenAddress(
    {
      address: fromToken.contractAddress,
      isNative: fromToken.isNative,
    },
    fromToken.networkId,
  );
  const isFrom = (source: IEarnWaySource) =>
    source.networkId === fromToken.networkId &&
    getEarnWayTokenAddress(source.token, source.networkId) === fromAddress;
  const listed = ways.find((way) => way.source && isFrom(way.source));
  if (listed) return { way: listed, ways };
  const source: IEarnWaySource = sources?.find(isFrom) ?? {
    key: `order:${getFundingTxKey(order)}`,
    networkId: fromToken.networkId,
    token: {
      address: fromToken.contractAddress,
      isNative: fromToken.isNative,
      symbol: fromToken.symbol,
      name: fromToken.name ?? fromToken.symbol,
      decimals: fromToken.decimals,
      logoURI: fromToken.logoURI,
      networkId: fromToken.networkId,
    },
    amount: fromAmount,
  };
  const kind = isSameEarnWayCoin(source.token, need.token) ? 'bridge' : 'swap';
  const way: IEarnWay = { key: `${kind}:${source.key}`, kind, source };
  return { way, ways: [way, ...ways] };
}

/** A price in another currency; undefined where the rates cannot convert it. */
export function convertEarnWayPrice({
  price,
  sourceCurrency,
  targetCurrency,
  currencyMap,
}: {
  price: number | string | undefined;
  sourceCurrency: string;
  targetCurrency: string;
  currencyMap: Record<string, ICurrencyItem>;
}): BigNumber | undefined {
  const value = toPositive(price);
  if (!value || sourceCurrency === targetCurrency) return value;
  if (!canConvertFiat({ sourceCurrency, targetCurrency, currencyMap }))
    return undefined;
  return toPositive(
    convertFiat({ value, sourceCurrency, targetCurrency, currencyMap }),
  );
}

/**
 * The fee in native units against what the payer holds. Undefined when it
 * cannot be told: no fee, no price, or a price in a currency the rates
 * cannot convert. A sponsored fee is never short.
 */
export function computeEarnFeeShortfall({
  feeFiatValue,
  feeCurrency,
  nativePrice,
  nativePriceCurrency,
  currencyMap,
  held,
  reservedNativeAmount,
  decimals,
  isSponsored,
}: {
  /** estimateFeeResp.feeFiatValue, in the user's currency */
  feeFiatValue: string | undefined;
  feeCurrency: string;
  nativePrice: number | string | undefined;
  /** Unset: the fee's currency */
  nativePriceCurrency?: string;
  currencyMap: Record<string, ICurrencyItem>;
  held: string | undefined;
  /** Native coin the action itself spends, e.g. a native deposit */
  reservedNativeAmount?: string;
  decimals?: number;
  isSponsored?: boolean;
}): { fee: string; shortfall: string; priceUsd?: string } | undefined {
  const fee = toPositive(feeFiatValue);
  const heldAmount = new BigNumber(held ?? '');
  const getPriceIn = (targetCurrency: string) =>
    convertEarnWayPrice({
      price: nativePrice,
      sourceCurrency: nativePriceCurrency || feeCurrency,
      targetCurrency,
      currencyMap,
    });
  const feePrice = getPriceIn(feeCurrency);
  if (!fee || !feePrice || !heldAmount.isFinite()) return undefined;
  const feeAmount = fee.div(feePrice);
  const reserved = toPositive(reservedNativeAmount) ?? new BigNumber(0);
  const missing = feeAmount.plus(reserved).minus(heldAmount);
  return {
    fee: feeAmount.toFixed(),
    shortfall:
      isSponsored || !missing.gt(0)
        ? '0'
        : ceilEarnWayAmount(missing, decimals),
    priceUsd: getPriceIn(USD_CURRENCY_ID)?.toFixed(),
  };
}

/**
 * A fee is only worth estimating for an amount the form would submit: one
 * over the balance, under the minimum or with too many decimals gets a dash.
 */
export function shouldEstimateEarnFee({
  amount,
  isInsufficientBalance,
  isAmountInvalid,
}: {
  amount: string | undefined;
  isInsufficientBalance?: boolean;
  isAmountInvalid?: boolean;
}) {
  return (
    toPositive(amount) !== undefined &&
    !isInsufficientBalance &&
    !isAmountInvalid
  );
}

export type IEarnFeeRowState =
  | 'dash'
  | 'loading'
  | 'sponsored'
  /** A bridge or swap brings the fee coin in: EarnWaysFundingValue */
  | 'funding'
  | 'short'
  /** The estimate failed: the row asks again */
  | 'failed'
  | 'amount';

/**
 * What the fee row's value shows. A sponsored fee is never short; the row is
 * never pressable in any state.
 */
export function resolveEarnFeeRowState({
  canEstimate,
  isLoading,
  feeFiatValue,
  isSponsored,
  isFunding,
  isFeeShort,
  isFailed,
}: {
  canEstimate: boolean;
  isLoading?: boolean;
  feeFiatValue: string | undefined;
  isSponsored?: boolean;
  /** The fee's ways bring its coin from a held balance (`funding`, purpose 'fee') */
  isFunding?: boolean;
  isFeeShort?: boolean;
  /** The last estimate for what is on screen failed */
  isFailed?: boolean;
}): IEarnFeeRowState {
  if (!canEstimate) return 'dash';
  if (isSponsored) return 'sponsored';
  if (isFunding) return 'funding';
  if (isFeeShort) return 'short';
  const fee = new BigNumber(feeFiatValue ?? '');
  if (fee.isFinite() && fee.gte(0)) return 'amount';
  if (isLoading) return 'loading';
  return isFailed ? 'failed' : 'dash';
}

/**
 * Whether the fee row over a window's button has anything to show: a figure,
 * one on its way, or what stands in for it (sponsored, short, a way bringing
 * its coin). Before an amount, and for one that won't be sent, it would be
 * its label over a dash: the row is left out (QA 048, 055). A zero estimate
 * counts as none, as the row draws it.
 */
export function showsEarnFeeRow({
  state,
  feeFiatValue,
}: {
  state: IEarnFeeRowState;
  feeFiatValue: string | undefined;
}) {
  if (state === 'dash') return false;
  if (state === 'amount') return Number(feeFiatValue) > 0;
  return true;
}
