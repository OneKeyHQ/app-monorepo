import BigNumber from 'bignumber.js';

import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_INTERVAL_SECONDS,
  SWAP_TWAP_MIN_PARTS,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
  SWAP_TWAP_PROVIDER,
} from '../../types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '../../types/swap/types';
import { OneKeyLocalError } from '../errors';

import type {
  ISwapCowTwapQuoteCtx,
  ISwapTwapAllowanceResult,
  ISwapTwapApprovedInfo,
  ISwapTwapFundingWindow,
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
  ISwapTwapOrderState,
  ISwapTwapQuoteResult,
} from '../../types/swap/twapTypes';
import type { IQuoteTip, ISwapToken } from '../../types/swap/types';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export function isSwapTwapOwnerAddress(address: unknown): address is string {
  return typeof address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(address);
}

export const SWAP_TWAP_INTERVAL_PRESETS_SECONDS = [
  15 * MINUTE,
  HOUR,
  4 * HOUR,
  DAY,
  WEEK,
] as const;

export const SWAP_TWAP_DEFAULT_INTERVAL_SECONDS = HOUR;
export const SWAP_TWAP_DEFAULT_PARTS = 6;

export interface ISwapTwapProtectionTier {
  defaultPercent: number;
  confirmAbovePercent: number;
}

// Figma C2: default and confirmation thresholds depend on total duration.
// Durations over one month are not specified; they keep the last tier.
export function getSwapTwapProtectionTier(
  totalDurationSeconds: number,
): ISwapTwapProtectionTier {
  if (totalDurationSeconds <= DAY) {
    return { defaultPercent: 5, confirmAbovePercent: 15 };
  }
  if (totalDurationSeconds <= WEEK) {
    return { defaultPercent: 10, confirmAbovePercent: 25 };
  }
  return { defaultPercent: 15, confirmAbovePercent: 40 };
}

export function getSwapTwapTotalDurationSeconds({
  numberOfParts,
  intervalSeconds,
}: {
  numberOfParts: number;
  intervalSeconds: number;
}) {
  return numberOfParts * intervalSeconds;
}

export type ISwapTwapDurationUnit = 'minute' | 'hour' | 'day' | 'week';

// Largest whole unit that fits, with at most one decimal (e.g. 1.5 hours).
// Callers localize the unit; anything under a minute is shown in minutes.
export function getSwapTwapDuration(seconds: number): {
  count: string;
  unit: ISwapTwapDurationUnit;
} {
  const units: [number, ISwapTwapDurationUnit][] = [
    [WEEK, 'week'],
    [DAY, 'day'],
    [HOUR, 'hour'],
  ];
  const safeSeconds = Math.max(0, seconds);
  const [size, unit] = units.find(([unitSize]) => safeSeconds >= unitSize) ?? [
    MINUTE,
    'minute',
  ];
  return {
    count: new BigNumber(safeSeconds)
      .dividedBy(size)
      .decimalPlaces(1, BigNumber.ROUND_HALF_UP)
      .toFixed(),
    unit,
  };
}

export function isSwapTwapProtectionPercentInRange(percent: number) {
  return (
    Number.isFinite(percent) &&
    percent >= SWAP_TWAP_MIN_PROTECTION_PERCENT &&
    percent <= SWAP_TWAP_MAX_PROTECTION_PERCENT
  );
}

export function clampSwapTwapProtectionPercent(percent: number) {
  return Math.max(
    SWAP_TWAP_MIN_PROTECTION_PERCENT,
    Math.min(SWAP_TWAP_MAX_PROTECTION_PERCENT, Number(percent.toFixed(2))),
  );
}

export enum ESwapTwapFormError {
  NONE = 'none',
  ENTER_AMOUNT = 'enter_amount',
  INSUFFICIENT_BALANCE = 'insufficient_balance',
  PART_TOO_SMALL = 'part_too_small',
  PARTS_INVALID = 'parts_invalid',
  INTERVAL_INVALID = 'interval_invalid',
  PROTECTION_INVALID = 'protection_invalid',
  PROTECTION_NOT_CONFIRMED = 'protection_not_confirmed',
}

export function isTwapPartTooSmallMessage(rawMessage?: string) {
  const message = (rawMessage ?? '').toLowerCase();
  return (
    message.includes('part_amount_too_small') ||
    message.includes('part amount too small') ||
    message.includes('sellamountdoesnotcoverfee') ||
    message.includes('sell amount does not cover fee') ||
    message.includes('provider_min_amount_required') ||
    message.includes('min amount requires') ||
    message.includes('minimum sell size') ||
    message.includes('each part must be at least') ||
    message.includes('最低金额要求') ||
    message.includes('最小卖出金额') ||
    message.includes('每份至少')
  );
}

// Per-part minimum sell size is enforced by `/swap/v1/quote` on the server;
// local validation only checks wallet balance and schedule/protection inputs.
export function validateSwapTwapForm({
  fromAmount,
  balance,
  numberOfParts,
  intervalSeconds,
  priceProtectionPercent,
  priceProtectionConfirmed,
}: {
  fromAmount: string;
  balance?: string;
  numberOfParts: number;
  intervalSeconds: number;
  priceProtectionPercent: number;
  priceProtectionConfirmed: boolean;
}): ESwapTwapFormError {
  const amount = new BigNumber(fromAmount);
  if (!amount.isFinite() || amount.lte(0)) {
    return ESwapTwapFormError.ENTER_AMOUNT;
  }
  const balanceBN = new BigNumber(balance ?? '');
  if (balanceBN.isFinite() && amount.gt(balanceBN)) {
    return ESwapTwapFormError.INSUFFICIENT_BALANCE;
  }
  if (
    !Number.isInteger(numberOfParts) ||
    numberOfParts < SWAP_TWAP_MIN_PARTS ||
    numberOfParts > SWAP_TWAP_MAX_PARTS
  ) {
    return ESwapTwapFormError.PARTS_INVALID;
  }
  if (
    !Number.isInteger(intervalSeconds) ||
    intervalSeconds < SWAP_TWAP_MIN_INTERVAL_SECONDS
  ) {
    return ESwapTwapFormError.INTERVAL_INVALID;
  }
  if (!isSwapTwapProtectionPercentInRange(priceProtectionPercent)) {
    return ESwapTwapFormError.PROTECTION_INVALID;
  }
  const tier = getSwapTwapProtectionTier(
    getSwapTwapTotalDurationSeconds({ numberOfParts, intervalSeconds }),
  );
  if (
    priceProtectionPercent > tier.confirmAbovePercent &&
    !priceProtectionConfirmed
  ) {
    return ESwapTwapFormError.PROTECTION_NOT_CONFIRMED;
  }
  return ESwapTwapFormError.NONE;
}

// The price cap fixed at creation: the worst rate a part may fill at, in
// `fromToken per toToken` (e.g. `1 WBTC <= 116,025 USDC`).
export function getSwapTwapPriceCap({
  cowTwap,
  fromDecimals,
  toDecimals,
}: {
  cowTwap: Pick<ISwapCowTwapQuoteCtx, 'partSellAmount' | 'minPartLimit'>;
  fromDecimals: number;
  toDecimals: number;
}) {
  const sell = new BigNumber(cowTwap.partSellAmount).shiftedBy(-fromDecimals);
  const minBuy = new BigNumber(cowTwap.minPartLimit).shiftedBy(-toDecimals);
  if (!sell.isFinite() || !minBuy.isFinite() || minBuy.lte(0)) {
    return undefined;
  }
  return sell.dividedBy(minBuy).toFixed();
}

// The server's rule for `cowTwap.minPartLimit`: the quoted total less the
// protection percent, split over the parts and rounded up, in atoms. The total
// is the quote's `toAmount`, the one the user reviews.
export function getSwapTwapMinPartLimit({
  toAmount,
  toDecimals,
  priceProtectionPercent,
  numberOfParts,
}: {
  toAmount: string;
  toDecimals: number;
  priceProtectionPercent: number;
  numberOfParts: number;
}) {
  return new BigNumber(toAmount)
    .shiftedBy(toDecimals)
    .multipliedBy(new BigNumber(100).minus(priceProtectionPercent))
    .dividedBy(new BigNumber(100).multipliedBy(numberOfParts))
    .integerValue(BigNumber.ROUND_CEIL)
    .toFixed();
}

// Only the amount and the number of parts move a TWAP price, so a new interval
// or protection percent can be written into the quote the user already has.
// Review and the contract check read the parsed copy and build-tx sends the raw
// one, so both change together. Returns undefined when the server has to be
// asked again: the answer is an error, has no schedule, or its minimum per part
// does not follow the formula above.
export function applySwapTwapTerms({
  quote,
  quotedPercent,
  intervalSeconds,
  priceProtectionPercent,
  minPartLimit: target,
}: {
  quote: ISwapTwapQuoteResult;
  // Protection percent the quote was requested with.
  quotedPercent: number;
  intervalSeconds: number;
  priceProtectionPercent: number;
  // Minimum buy atoms calculated directly from a manually entered rate.
  minPartLimit?: string;
}): ISwapTwapQuoteResult | undefined {
  const { quoteResultCtx, raw } = quote;
  const cowTwap = quoteResultCtx?.cowTwap;
  const rawCtx = raw.quoteResultCtx;
  if (
    !isSwapTwapProtectionPercentInRange(priceProtectionPercent) ||
    quote.errorMessage ||
    !cowTwap ||
    !isRecord(rawCtx) ||
    !isRecord(rawCtx.cowTwap)
  ) {
    return undefined;
  }
  let { minPartLimit } = cowTwap;
  if (priceProtectionPercent !== quotedPercent || target !== undefined) {
    const limitAt = (percent: number) =>
      getSwapTwapMinPartLimit({
        toAmount: quote.toAmount ?? '',
        toDecimals: quote.toTokenInfo.decimals,
        priceProtectionPercent: percent,
        numberOfParts: cowTwap.numberOfParts,
      });
    if (limitAt(quotedPercent) !== minPartLimit) {
      return undefined;
    }
    const percentLimit = limitAt(priceProtectionPercent);
    if (target !== undefined) {
      // A fixed rate may be stricter than the rounded percent, but must
      // stay inside the same bounds the transaction builder verifies.
      const amount = new BigNumber(target);
      if (
        !/^[1-9]\d*$/.test(target) ||
        !amount.gte(percentLimit) ||
        !amount.lte(limitAt(0))
      ) {
        return undefined;
      }
    }
    minPartLimit = target ?? percentLimit;
  }
  const terms = { timeBetweenParts: intervalSeconds, minPartLimit };
  return {
    ...quote,
    quoteResultCtx: { ...quoteResultCtx, cowTwap: { ...cowTwap, ...terms } },
    raw: {
      ...raw,
      quoteResultCtx: {
        ...rawCtx,
        cowTwap: { ...rawCtx.cowTwap, ...terms },
      },
    },
  };
}

export function isSwapTwapOrderEnded(status?: ESwapTwapOrderStatus) {
  return Boolean(status && status !== ESwapTwapOrderStatus.OPEN);
}

// A successful cancellation is independent of the indexed fill outcome.
export function isSwapTwapCancelling(order: ISwapTwapLocalOrder) {
  return (
    !isSwapTwapOrderEnded(order.lastState?.status) &&
    (order.manualCancel === true || Boolean(order.cancelTxId))
  );
}

export function isSwapTwapHistoryOrder(order: ISwapTwapLocalOrder) {
  return (
    order.manualCancel === true || isSwapTwapOrderEnded(order.lastState?.status)
  );
}

// An indexed order may end before its first part is posted. Only prune stale
// open records with no evidence of activity.
export function shouldListSwapTwapOrder(order: ISwapTwapLocalOrder) {
  if (isSwapTwapCancelling(order)) return true;
  const state = order.lastState;
  if (
    state?.status !== ESwapTwapOrderStatus.OPEN ||
    order.everActiveOnChain ||
    state.active === true
  ) {
    return true;
  }
  if (state.filledParts > 0) {
    return true;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!state.endTime || nowSec < state.endTime) {
    return true;
  }
  if (state.hasPartActivity !== undefined) return state.hasPartActivity;
  return state.parts.some(
    (part) =>
      Boolean(part.orderUid) ||
      part.status === ESwapTwapPartStatus.OPEN ||
      part.status === ESwapTwapPartStatus.FILLED ||
      part.status === ESwapTwapPartStatus.PENDING,
  );
}

export function getSwapTwapFundingWindows(state: ISwapTwapOrderState) {
  return (
    state.fundingWindows ??
    state.parts.filter(
      (part) =>
        part.status === ESwapTwapPartStatus.PENDING ||
        part.status === ESwapTwapPartStatus.OPEN,
    )
  );
}

export function getSwapTwapSkippedParts(state: ISwapTwapOrderState) {
  if (state.skippedParts !== undefined) return state.skippedParts;
  return state.parts.reduce(
    (count, part) =>
      part.status === ESwapTwapPartStatus.SKIPPED ? count + 1 : count,
    0,
  );
}

export function getSwapTwapProgressPercent(
  state: ISwapTwapOrderState,
  skippedParts = getSwapTwapSkippedParts(state),
) {
  const { status, filledParts, numberOfParts } = state;
  // Skipped windows advance a live schedule, but only fills count at the end.
  const completed =
    filledParts + (isSwapTwapOrderEnded(status) ? 0 : skippedParts);
  return numberOfParts > 0
    ? Math.min(100, Math.round((completed * 100) / numberOfParts))
    : 0;
}

export function getSwapTwapOrderProgress(state: ISwapTwapOrderState) {
  const skippedParts = getSwapTwapSkippedParts(state);
  // Older lists may have neither windows nor individual part statuses.
  const windows = state.fundingWindows;
  const aggregateOnly =
    !windows &&
    !state.parts.length &&
    state.status === ESwapTwapOrderStatus.OPEN;
  const remainingParts = aggregateOnly
    ? Math.max(0, state.numberOfParts - state.filledParts - skippedParts)
    : getSwapTwapFundingWindows(state).length;
  const nextPendingPart = windows
    ? windows[0]
    : state.parts.find((part) => part.status === ESwapTwapPartStatus.PENDING);
  const currentPart = windows
    ? windows[0]
    : (state.parts.find((part) => part.status === ESwapTwapPartStatus.OPEN) ??
      nextPendingPart);
  const totalBN = new BigNumber(state.totalSellAmount);
  const executedBN = new BigNumber(state.executedSellAmount);
  const safeExecuted =
    executedBN.isFinite() && executedBN.gt(0) ? executedBN : new BigNumber(0);
  const unsoldSellAmount = (
    totalBN.isFinite() && totalBN.gt(0)
      ? BigNumber.min(totalBN, BigNumber.max(totalBN.minus(safeExecuted), 0))
      : new BigNumber(0)
  ).toFixed(0);
  return {
    skippedParts,
    remainingParts,
    currentPartIndex:
      currentPart?.index ??
      (aggregateOnly
        ? Math.min(state.filledParts + skippedParts + 1, state.numberOfParts)
        : state.numberOfParts),
    nextPartTime: nextPendingPart?.validFrom,
    unsoldSellAmount,
  };
}

function getOrderUnsoldDecimalAmount(order: ISwapTwapLocalOrder): BigNumber {
  if (order.lastState) {
    const { unsoldSellAmount } = getSwapTwapOrderProgress(order.lastState);
    return new BigNumber(unsoldSellAmount).shiftedBy(-order.fromToken.decimals);
  }
  const fallback = new BigNumber(order.fromTokenAmount);
  return fallback.isFinite() && fallback.gt(0) ? fallback : new BigNumber(0);
}

/**
 * What an approval for this order has to cover: all parts it has not sold yet.
 * Undefined when the order no longer needs one.
 */
export function getSwapTwapTopUpAmount(
  order: ISwapTwapLocalOrder,
): string | undefined {
  const { lastState: state } = order;
  if (!state || isSwapTwapHistoryOrder(order) || order.cancelTxId) {
    return undefined;
  }
  const { unsoldSellAmount } = getSwapTwapOrderProgress(state);
  return BigNumber.max(unsoldSellAmount, state.partSellAmount)
    .shiftedBy(-order.fromToken.decimals)
    .toFixed();
}

// Allowance that the other open TWAP orders on the same token and network still
// need. A new approval must include it, because those orders share one allowance.
export function getSwapTwapRetainedAllowance({
  orders,
  excludeOrderId,
  userAddress,
  spender = COMPOSABLE_COW_POLLER_ADDRESS,
  networkId,
  tokenAddress,
}: {
  orders: ISwapTwapLocalOrder[];
  excludeOrderId?: string;
  userAddress: string;
  spender?: string;
  networkId: string;
  tokenAddress: string;
}) {
  const normalizedToken = tokenAddress.toLowerCase();
  const owner = userAddress.toLowerCase();
  const target = spender.toLowerCase();
  const retained = orders.reduce((sum, item) => {
    if (
      (excludeOrderId && item.id === excludeOrderId) ||
      item.networkId !== networkId ||
      item.userAddress.toLowerCase() !== owner ||
      (item.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS).toLowerCase() !==
        target ||
      item.isBroadcasted === false ||
      item.createTxStatus === ESwapTxHistoryStatus.FAILED ||
      item.fromToken.contractAddress.toLowerCase() !== normalizedToken ||
      isSwapTwapHistoryOrder(item)
    ) {
      return sum;
    }
    return sum.plus(getOrderUnsoldDecimalAmount(item));
  }, new BigNumber(0));
  return retained.gt(0) ? retained.toFixed() : '0';
}

export function getSwapTwapOrderRetainedAllowance(
  order: ISwapTwapLocalOrder,
  orders: ISwapTwapLocalOrder[],
) {
  return order.fromToken.isNative
    ? '0'
    : getSwapTwapRetainedAllowance({
        orders,
        excludeOrderId: order.id,
        networkId: order.networkId,
        userAddress: order.userAddress,
        tokenAddress: order.fromToken.contractAddress,
        spender: order.allowanceTarget,
      });
}

// Figma B4a–B4d: Trade Again prefills unsold amount and unfilled parts (min 2),
// or the original total and parts when the order filled completely.
export function getSwapTwapTradeAgainPrefill(order: ISwapTwapLocalOrder) {
  const { lastState: state, timeBetweenParts, priceProtectionPercent } = order;
  const remaining = state && state.status !== ESwapTwapOrderStatus.FILLED;
  const numberOfParts = Math.min(
    SWAP_TWAP_MAX_PARTS,
    Math.max(
      SWAP_TWAP_MIN_PARTS,
      remaining ? state.numberOfParts - state.filledParts : order.numberOfParts,
    ),
  );
  const unsold = remaining ? getOrderUnsoldDecimalAmount(order) : undefined;
  // Older list snapshots persisted atomic amounts in the decimal input field.
  const total = state
    ? new BigNumber(state.totalSellAmount)
        .shiftedBy(-order.fromToken.decimals)
        .toFixed()
    : order.fromTokenAmount;
  const knownProtection =
    priceProtectionPercent && priceProtectionPercent > 0
      ? clampSwapTwapProtectionPercent(priceProtectionPercent)
      : undefined;
  return {
    fromToken: order.fromToken,
    toToken: order.toToken,
    fromTokenAmount: unsold?.gt(0) ? unsold.toFixed() : total,
    numberOfParts,
    timeBetweenParts,
    priceProtectionEdited: knownProtection !== undefined,
    priceProtectionPercent:
      knownProtection ??
      getSwapTwapProtectionTier(
        getSwapTwapTotalDurationSeconds({
          numberOfParts,
          intervalSeconds: timeBetweenParts,
        }),
      ).defaultPercent,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isTwapOrderAtomAmount(value: unknown): value is string {
  return typeof value === 'string' && /^\d+$/.test(value);
}

function isTwapFundingWindow(value: unknown): value is ISwapTwapFundingWindow {
  return (
    isRecord(value) &&
    typeof value.index === 'number' &&
    Number.isSafeInteger(value.index) &&
    value.index > 0 &&
    typeof value.validFrom === 'number' &&
    Number.isSafeInteger(value.validFrom) &&
    value.validFrom > 0 &&
    typeof value.validTo === 'number' &&
    Number.isSafeInteger(value.validTo) &&
    value.validTo > value.validFrom &&
    isTwapOrderAtomAmount(value.sellAmount) &&
    isTwapOrderAtomAmount(value.executedSellAmount)
  );
}

export function isTwapFundingWindows(
  value: unknown,
  count: number,
): value is ISwapTwapFundingWindow[] {
  if (!Array.isArray(value) || value.length > count) return false;
  const indices = new Set<number>();
  for (const entry of value) {
    if (
      !isTwapFundingWindow(entry) ||
      entry.index > count ||
      indices.has(entry.index)
    )
      return false;
    indices.add(entry.index);
  }
  return true;
}

// A detail must contain each index exactly once. Only the UI may synthesize "open".
export function isTwapOrderDetail(value: unknown): value is {
  userAddress: string;
  cowTwapHash: string;
  numberOfParts: number;
  parts: ISwapTwapOrderPart[];
} {
  if (
    !isRecord(value) ||
    value.twapState ||
    typeof value.userAddress !== 'string' ||
    typeof value.cowTwapHash !== 'string' ||
    !isTwapOrderAtomAmount(value.fromAmount) ||
    !isTwapOrderAtomAmount(value.executedSellAmount) ||
    new BigNumber(value.executedSellAmount).gt(value.fromAmount) ||
    !isTwapOrderAtomAmount(value.executedBuyAmount) ||
    !isTwapOrderAtomAmount(value.partSellAmount) ||
    !Array.isArray(value.parts)
  )
    return false;
  const { parts } = value;
  if (
    parts.length !== value.numberOfParts ||
    !parts.length ||
    parts.length > SWAP_TWAP_MAX_PARTS
  )
    return false;
  return (
    isTwapFundingWindows(parts, parts.length) &&
    parts.every(
      (part: unknown) =>
        isRecord(part) &&
        Object.values(ESwapTwapPartStatus).some(
          (status) =>
            status !== ESwapTwapPartStatus.OPEN && part.status === status,
        ) &&
        isTwapOrderAtomAmount(part.buyAmount) &&
        isTwapOrderAtomAmount(part.executedBuyAmount) &&
        typeof part.orderUid === 'string',
    )
  );
}

function readString(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function parseCowTwap(value: unknown): ISwapCowTwapQuoteCtx | undefined {
  if (!isRecord(value)) return undefined;
  const numberOfParts = value.numberOfParts;
  const timeBetweenParts = value.timeBetweenParts;
  const partSellAmount = readString(value.partSellAmount);
  const minPartLimit = readString(value.minPartLimit);
  const totalSellAmount = readString(value.totalSellAmount);
  const appDataHash = readString(value.appDataHash);
  const fullAppData = readString(value.fullAppData);
  if (
    typeof numberOfParts !== 'number' ||
    typeof timeBetweenParts !== 'number' ||
    !partSellAmount ||
    !minPartLimit ||
    !totalSellAmount ||
    !appDataHash ||
    fullAppData === undefined
  ) {
    return undefined;
  }
  return {
    numberOfParts,
    timeBetweenParts,
    partSellAmount,
    minPartLimit,
    totalSellAmount,
    appDataHash,
    fullAppData,
  };
}

function parseAllowanceResult(
  value: unknown,
): ISwapTwapAllowanceResult | undefined {
  if (!isRecord(value)) return undefined;
  const allowanceTarget = readString(value.allowanceTarget);
  const amount = readString(value.amount);
  if (!allowanceTarget || !amount) return undefined;
  return {
    allowanceTarget,
    amount,
    shouldResetApprove:
      typeof value.shouldResetApprove === 'boolean'
        ? value.shouldResetApprove
        : undefined,
  };
}

function parseApprovedInfo(value: unknown): ISwapTwapApprovedInfo | undefined {
  if (!isRecord(value) || typeof value.isApproved !== 'boolean') {
    return undefined;
  }
  return {
    isApproved: value.isApproved,
    allowanceTarget: readString(value.allowanceTarget),
    amount: readString(value.amount),
  };
}

function parseQuoteShowTip(value: unknown): IQuoteTip | undefined {
  if (!isRecord(value)) return undefined;
  return value as unknown as IQuoteTip;
}

// An ERC-20 states its decimals as a uint8. Amounts are shifted by them, which
// throws for a fraction and writes out every digit for a huge value.
export function isValidTokenDecimals(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 255
  );
}

const COW_TWAP_EVENT_ID_PATTERN = /^\d{60,78}$/;

export function normalizeSwapTwapCowEventId(
  value: unknown,
): string | undefined {
  return typeof value === 'string' && COW_TWAP_EVENT_ID_PATTERN.test(value)
    ? value
    : undefined;
}

// Only open complete provider links. Never turn a transaction hash or a
// supplied URL prefix into a destination on the device.
export function getTwapExplorerUrl(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    hasUnsafeUrlChar(value)
  )
    return undefined;
  return /^https:\/\/explorer\.cow\.fi\/(?:[a-z0-9-]+\/)?twap\/\d+$/u.test(
    value,
  )
    ? value
    : undefined;
}

const TRUSTED_TWAP_LOGO_HOSTS = new Set([
  'onekey-asset.com',
  'uni.onekey-asset.com',
  'uni-test.onekey-asset.com',
  'common.onekey-asset.com',
  'asset.onekey-asset.com',
  'app-assets.onekey.so',
]);
const TRUSTED_TWAP_LOGO_MAX_LENGTH = 2048;

function hasUnsafeUrlChar(value: string) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // Reject ASCII control chars, whitespace, DEL, and backslashes.
    if (code <= 0x20 || code === 0x7f || code === 0x5c) {
      return true;
    }
  }
  return false;
}

/**
 * Allow TWAP token logos only from explicitly trusted OneKey HTTPS static
 * asset hosts so order payloads cannot trigger requests or OAuth redirects
 * to arbitrary third-party hosts.
 */
export function sanitizeSwapTwapLogoUri(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > TRUSTED_TWAP_LOGO_MAX_LENGTH ||
    hasUnsafeUrlChar(value)
  ) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.port !== ''
  ) {
    return undefined;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!TRUSTED_TWAP_LOGO_HOSTS.has(hostname)) {
    return undefined;
  }
  return parsed.toString();
}

function sanitizeTwapTokenImageUris<T extends ISwapToken>(token: T): T {
  if (!isRecord(token)) return token;
  return {
    ...token,
    logoURI: sanitizeSwapTwapLogoUri(token.logoURI),
    networkLogoURI: sanitizeSwapTwapLogoUri(token.networkLogoURI),
  };
}

/**
 * Strip untrusted image URLs from every token, network, and provider field on
 * a TWAP order before any view or follow-up flow consumes it.
 */
export function sanitizeSwapTwapOrderImageUris(
  order: ISwapTwapLocalOrder,
): ISwapTwapLocalOrder {
  const { lastState } = order;
  return {
    ...order,
    fromToken: sanitizeTwapTokenImageUris(order.fromToken),
    toToken: sanitizeTwapTokenImageUris(order.toToken),
    providerLogo: sanitizeSwapTwapLogoUri(order.providerLogo),
    lastState: lastState
      ? {
          ...lastState,
          fromTokenInfo: lastState.fromTokenInfo
            ? {
                ...lastState.fromTokenInfo,
                logoURI: sanitizeSwapTwapLogoUri(
                  lastState.fromTokenInfo.logoURI,
                ),
              }
            : undefined,
          toTokenInfo: lastState.toTokenInfo
            ? {
                ...lastState.toTokenInfo,
                logoURI: sanitizeSwapTwapLogoUri(lastState.toTokenInfo.logoURI),
              }
            : undefined,
        }
      : undefined,
  };
}

/** A listed order's token, or undefined when it cannot be read. */
export function parseTwapOrderToken(value: unknown): ISwapToken | undefined {
  if (!isRecord(value) || !isValidTokenDecimals(value.decimals)) {
    return undefined;
  }
  // A native token may come without an address.
  const contractAddress = value.contractAddress ?? '';
  if (typeof contractAddress !== 'string') return undefined;
  return sanitizeTwapTokenImageUris({
    ...(value as unknown as ISwapToken),
    contractAddress,
  });
}

function parseToken(value: unknown): ISwapToken | undefined {
  if (!isRecord(value)) return undefined;
  const networkId = readString(value.networkId);
  const contractAddress = readString(value.contractAddress);
  const symbol = readString(value.symbol);
  if (
    !networkId ||
    contractAddress === undefined ||
    !symbol ||
    !isValidTokenDecimals(value.decimals)
  ) {
    return undefined;
  }
  return value as unknown as ISwapToken;
}

// Keep the raw provider item from quote/events for build-tx.
export function parseSwapTwapQuote(
  raw: Record<string, unknown>,
): ISwapTwapQuoteResult | undefined {
  const info = isRecord(raw.info) ? raw.info : {};
  const quoteResultCtx = isRecord(raw.quoteResultCtx)
    ? raw.quoteResultCtx
    : undefined;
  const fromTokenInfo = parseToken(raw.fromTokenInfo);
  const toTokenInfo = parseToken(raw.toTokenInfo);
  if (!fromTokenInfo || !toTokenInfo) return undefined;
  return {
    quoteId: readString(raw.quoteId),
    provider: readString(info.provider) ?? '',
    providerName: readString(info.providerName),
    providerLogo: readString(info.providerLogo),
    fromTokenInfo,
    toTokenInfo,
    fromAmount: readString(raw.fromAmount),
    toAmount: readString(raw.toAmount),
    instantRate: readString(raw.instantRate),
    errorMessage: readString(raw.errorMessage),
    shouldWrappedToken: parseToken(raw.shouldWrappedToken),
    allowanceResult: parseAllowanceResult(raw.allowanceResult),
    approvedInfo: parseApprovedInfo(raw.approvedInfo),
    quoteShowTip: parseQuoteShowTip(raw.quoteShowTip),
    quoteResultCtx: quoteResultCtx
      ? {
          ...quoteResultCtx,
          cowTwap: parseCowTwap(quoteResultCtx.cowTwap),
          cowSwapQuoteToAmount: readString(quoteResultCtx.cowSwapQuoteToAmount),
          cowSwapQuoteFromAmount: readString(
            quoteResultCtx.cowSwapQuoteFromAmount,
          ),
          cowSwapFeeAmount: readString(quoteResultCtx.cowSwapFeeAmount),
        }
      : undefined,
    raw,
  };
}

// TwapActionSection shows its localized rate-unavailable notice for a key,
// without exposing internal parser diagnostics in the description.
function twapQuoteStreamError() {
  return new OneKeyLocalError({
    message: 'twap_quote_unavailable',
    autoToast: false,
  });
}

function parseTwapEvent(frame: string) {
  const payload = frame
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5))
    .join('\n');
  if (!payload) return undefined;
  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    throw twapQuoteStreamError();
  }
  if (!isRecord(event)) {
    throw twapQuoteStreamError();
  }
  return event;
}

// TWAP has a single provider. The server closes its SSE response after the
// quote (or a zero-provider event), so each request owns its complete stream.
export function parseSwapTwapQuoteEvents(
  raw: unknown,
): ISwapTwapQuoteResult | { errorMessage: string } | undefined {
  if (typeof raw !== 'string') {
    throw twapQuoteStreamError();
  }
  const frames = raw.replace(/\r\n?/g, '\n').split(/\n\n+/);
  if (frames.pop()?.trim()) {
    throw twapQuoteStreamError();
  }
  let noRoutes = false;
  let fallback: ISwapTwapQuoteResult | undefined;
  let rejection: string | undefined;
  for (const frame of frames) {
    const event = parseTwapEvent(frame);
    rejection ||= readString(event?.errorMessage)?.trim();
    if (event?.totalQuoteCount === 0) noRoutes = true;
    const items: unknown[] = Array.isArray(event?.data) ? event.data : [];
    for (const item of items) {
      if (
        isRecord(item) &&
        isRecord(item.info) &&
        item.info.provider === SWAP_TWAP_PROVIDER
      ) {
        const quote = parseSwapTwapQuote(item);
        if (
          quote?.errorMessage ||
          (quote?.shouldWrappedToken && !quote.toAmount)
        ) {
          fallback = quote;
        } else if (quote?.toAmount && quote.quoteResultCtx?.cowTwap) {
          const amount = new BigNumber(quote.toAmount);
          if (amount.isFinite() && amount.gt(0)) return quote;
        }
      }
    }
  }
  if (fallback) return fallback;
  if (rejection) return { errorMessage: rejection };
  if (noRoutes) return undefined;
  throw twapQuoteStreamError();
}
