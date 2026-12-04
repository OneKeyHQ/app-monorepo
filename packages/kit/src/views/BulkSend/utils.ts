import BigNumber from 'bignumber.js';
import { isEmpty } from 'lodash';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type {
  ITransferInfo,
  IVaultSettings,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IFetchAccountDetailsResp } from '@onekeyhq/shared/types/address';
import {
  EAmountInputMode,
  EIntervalMode,
  type IAmountInputError,
  type IAmountInputValues,
  type IIntervalSettings,
  type ITransferInfoErrors,
} from '@onekeyhq/shared/types/bulkSend';
import type { IFeeInfoUnit, IFeesInfoUnit } from '@onekeyhq/shared/types/fee';
import type { IToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import type { IntlShape } from 'react-intl';

export const BULK_SEND_INTERVAL_MAX_SECONDS = 600;

export const DEFAULT_INTERVAL_SETTINGS: IIntervalSettings = {
  mode: EIntervalMode.Specified,
  minSeconds: '5',
  maxSeconds: '30',
};

export function filterIntegerInput(text: string): string {
  return text.replace(/[^0-9]/g, '');
}

// Filter input to only allow numbers and decimal point
export function filterNumericInput(text: string): string {
  if (!text) {
    return '';
  }

  // Remove all characters except digits and decimal point
  let filtered = text.replace(/[^0-9.]/g, '');
  // Ensure only one decimal point
  const parts = filtered.split('.');
  if (parts.length > 2) {
    filtered = `${parts[0]}.${parts.slice(1).join('')}`;
  }

  // Normalize decimal inputs like ".5" to "0.5"
  if (filtered.startsWith('.')) {
    filtered = `0${filtered}`;
  }

  return filtered;
}

export function calculateIsAmountValid({
  amountInputMode,
  amountInputErrors,
  amountInputValues,
  transferInfoErrors,
}: {
  amountInputMode: EAmountInputMode;
  amountInputErrors: IAmountInputError;
  amountInputValues: IAmountInputValues;
  transferInfoErrors?: ITransferInfoErrors;
}): boolean {
  switch (amountInputMode) {
    case EAmountInputMode.Specified: {
      // Max mode is always valid (send full balance per sender)
      if (amountInputValues.isMaxMode) {
        return true;
      }
      const specifiedAmountBN = new BigNumber(
        amountInputValues.specifiedAmount || '0',
      );
      return (
        !amountInputErrors.specifiedAmount &&
        amountInputValues.specifiedAmount !== '' &&
        !specifiedAmountBN.isZero() &&
        !specifiedAmountBN.isNaN()
      );
    }
    case EAmountInputMode.Range:
      // Min is optional, see getBulkSendEffectiveRangeMin
      return !amountInputErrors.rangeError && amountInputValues.rangeMax !== '';
    case EAmountInputMode.Custom:
      if (transferInfoErrors) {
        return isEmpty(transferInfoErrors);
      }
      return true;
    default:
      return true;
  }
}

export function calculateTotalAmounts({
  transfersInfo,
  tokenPrice,
}: {
  transfersInfo: ITransferInfo[];
  tokenPrice: number | undefined;
}): { totalTokenAmount: string; totalFiatAmount: string } {
  let total = new BigNumber(0);
  for (const transfer of transfersInfo) {
    const amount = new BigNumber(transfer.amount || '0');
    if (!amount.isNaN()) {
      total = total.plus(amount);
    }
  }
  const fiat =
    tokenPrice && !total.isZero() ? total.times(tokenPrice).toFixed() : '0';
  return {
    totalTokenAmount: total.isZero() ? '0' : total.toFixed(),
    totalFiatAmount: fiat,
  };
}

// A tx that an earlier attempt broadcast and that stays listed only so that
// the next attempt finishes its record. A retry does not pay it again: its
// transfers, its fee and its token account rent are no part of what the
// review shows.
export function isBulkSendReplayOnlyTx({
  unsignedTx,
  replayOnlyTxUuids,
}: {
  unsignedTx: Pick<IUnsignedTxPro, 'uuid'>;
  replayOnlyTxUuids: string[] | undefined;
}): boolean {
  return Boolean(
    unsignedTx.uuid && replayOnlyTxUuids?.includes(unsignedTx.uuid),
  );
}

// Fee entries are matched to the tx list by index, and a retry estimates
// only the txs it still sends. This spreads the entries of those txs
// (`payableEntries`, in tx order) back over the whole list; a tx the retry
// only records gets the entry `getReplayOnlyEntry` gives it.
export function alignBulkSendFeeEntries<T>({
  unsignedTxs,
  replayOnlyTxUuids,
  payableEntries,
  getReplayOnlyEntry,
}: {
  unsignedTxs: IUnsignedTxPro[];
  replayOnlyTxUuids: string[] | undefined;
  payableEntries: T[];
  getReplayOnlyEntry: (unsignedTx: IUnsignedTxPro) => T;
}): T[] {
  let payableIndex = 0;
  return unsignedTxs.map((unsignedTx) => {
    if (isBulkSendReplayOnlyTx({ unsignedTx, replayOnlyTxUuids })) {
      return getReplayOnlyEntry(unsignedTx);
    }
    const entry = payableEntries[payableIndex];
    payableIndex += 1;
    return entry;
  });
}

// Transfers a retry still has to pay. A partial send drops the txs that went
// out from the tx list, and a tx that was broadcast but is not recorded yet
// stays in it only so that the next attempt finishes its record
// (`sentTxUuids`): neither is paid again. The summary (amount, sender,
// recipients) follows the rest.
// Returns `transfersInfo` itself while the txs to pay cover all of it, or
// when a tx does not say which transfers it carries.
export function getBulkSendRemainingTransfers({
  transfersInfo,
  unsignedTxs,
  sentTxUuids,
}: {
  transfersInfo: ITransferInfo[];
  unsignedTxs: IUnsignedTxPro[];
  sentTxUuids?: string[];
}): ITransferInfo[] {
  const transferTxs = unsignedTxs.filter((tx) => !tx.approveInfo);
  if (
    transferTxs.length === 0 ||
    transferTxs.some((tx) => !tx.transfersInfo?.length)
  ) {
    return transfersInfo;
  }
  const remaining = transferTxs
    .filter(
      (unsignedTx) =>
        !isBulkSendReplayOnlyTx({ unsignedTx, replayOnlyTxUuids: sentTxUuids }),
    )
    .flatMap((tx) => tx.transfersInfo ?? []);
  return remaining.length < transfersInfo.length ? remaining : transfersInfo;
}

// Totals of the transfers left after a partial send. The fiat total keeps
// the price the page was opened with: it shrinks by the share of the token
// amount that is left.
export function getBulkSendRemainingTotals({
  transfersInfo,
  remainingTransfersInfo,
  totalTokenAmount,
  totalFiatAmount,
}: {
  transfersInfo: ITransferInfo[];
  remainingTransfersInfo: ITransferInfo[];
  totalTokenAmount: string;
  totalFiatAmount: string;
}): { totalTokenAmount: string; totalFiatAmount: string } {
  if (remainingTransfersInfo === transfersInfo) {
    return { totalTokenAmount, totalFiatAmount };
  }
  let remaining = new BigNumber(0);
  for (const transfer of remainingTransfersInfo) {
    // A submitted transfer of a scaled-UI token carries the raw amount and
    // its multiplier; the totals are on the display basis.
    const amount = new BigNumber(
      tokenRebaseUtils.applyBalanceMultiplier({
        amount: transfer.amount,
        balanceMultiplier: tokenRebaseUtils.pickBalanceMultiplier(
          transfer.tokenInfo,
        ),
      }) || '0',
    );
    if (amount.isFinite()) {
      remaining = remaining.plus(amount);
    }
  }
  const total = new BigNumber(totalTokenAmount);
  const fiat = new BigNumber(totalFiatAmount);
  return {
    totalTokenAmount: remaining.toFixed(),
    totalFiatAmount:
      total.isFinite() && total.gt(0) && fiat.isFinite()
        ? fiat.times(remaining).div(total).toFixed()
        : totalFiatAmount,
  };
}

export function isBulkSendTokenDetailsMatched(
  {
    networkId,
    tokenInfo,
  }: {
    networkId?: string;
    tokenInfo?: IToken;
  },
  tokenDetails?: { info: IToken } & Partial<ITokenFiat>,
): tokenDetails is { info: IToken } & Partial<ITokenFiat> {
  if (!tokenInfo || !tokenDetails?.info) {
    return false;
  }

  const expectedNetworkId = tokenInfo.networkId ?? networkId;
  const currentNetworkId = tokenDetails.info.networkId ?? networkId;

  if (!expectedNetworkId || !currentNetworkId) {
    return false;
  }

  if (expectedNetworkId !== currentNetworkId) {
    return false;
  }

  if (tokenInfo.isNative && tokenDetails.info.isNative) {
    return true;
  }

  return equalTokenNoCaseSensitive({
    token1: {
      networkId: expectedNetworkId,
      contractAddress: tokenInfo.address,
    },
    token2: {
      networkId: currentNetworkId,
      contractAddress: tokenDetails.info.address,
    },
  });
}

// Check if any sender's aggregated transfer amount exceeds their balance.
// For duplicate senders, sums all transfer amounts for the same address.
export function checkSenderInsufficientBalance({
  transfersInfo,
  senderBalances,
}: {
  transfersInfo: ITransferInfo[];
  senderBalances: Record<string, string>;
}): boolean {
  const aggregated = new Map<string, BigNumber>();
  for (const transfer of transfersInfo) {
    if (transfer.amount && transfer.amount !== '') {
      const amount = new BigNumber(transfer.amount);
      if (!amount.isNaN()) {
        const existing = aggregated.get(transfer.from);
        aggregated.set(
          transfer.from,
          existing ? existing.plus(amount) : amount,
        );
      }
    }
  }
  for (const [address, totalAmount] of aggregated) {
    const balance = senderBalances[address];
    if (balance !== undefined && totalAmount.gt(balance)) {
      return true;
    }
  }
  return false;
}

export function getBulkSendMinTransferAmount({
  vaultSettings,
  isNative,
}: {
  vaultSettings?: Pick<
    IVaultSettings,
    'minTransferAmount' | 'nativeMinTransferAmount'
  > | null;
  isNative?: boolean;
}): string {
  if (!vaultSettings) {
    return '0';
  }

  return isNative
    ? (vaultSettings.nativeMinTransferAmount ??
        vaultSettings.minTransferAmount ??
        '0')
    : (vaultSettings.minTransferAmount ?? '0');
}

function getTokenMinAmount(tokenDecimals?: number): string {
  if (tokenDecimals === undefined || tokenDecimals === null) {
    return '0';
  }

  return new BigNumber(1).shiftedBy(-tokenDecimals).toFixed();
}

export function getBulkSendMinTransferDisplayAmount({
  minTransferAmount,
  tokenDecimals,
}: {
  minTransferAmount?: string;
  tokenDecimals?: number;
}): string {
  return BigNumber.max(
    getTokenMinAmount(tokenDecimals),
    minTransferAmount ?? '0',
  ).toFixed();
}

// An empty range min means "as low as the chain allows": the chain minimum
// transfer amount, or the smallest token unit when the chain defines none.
// ManyToOne / ManyToMany start with both range inputs empty and the "0"
// placeholder reads as an already-filled min, so only the max is required.
export function getBulkSendEffectiveRangeMin({
  rangeMin,
  minTransferAmount,
  tokenDecimals,
}: {
  rangeMin: string;
  minTransferAmount?: string;
  tokenDecimals?: number;
}): string {
  if (rangeMin !== '') {
    return rangeMin;
  }

  return getBulkSendMinTransferDisplayAmount({
    minTransferAmount,
    tokenDecimals,
  });
}

export function formatIntervalSecondsRange({
  minSeconds,
  maxSeconds,
  intl,
}: {
  minSeconds?: string;
  maxSeconds?: string;
  intl: IntlShape;
}) {
  const min = minSeconds || '0';
  const max = maxSeconds || '0';

  return intl.formatMessage(
    {
      id: ETranslations.earn_number_seconds,
    },
    {
      number: `${min} - ${max}`,
    },
  );
}

export function validateIntervalSettings(
  { mode, minSeconds, maxSeconds }: IIntervalSettings,
  intl: IntlShape,
): string | undefined {
  if (mode !== EIntervalMode.Specified) {
    return undefined;
  }

  const minBN = new BigNumber(minSeconds || '0');
  const maxBN = new BigNumber(maxSeconds || '0');

  if (
    (minSeconds !== '' &&
      (minBN.isNaN() || minBN.isGreaterThan(BULK_SEND_INTERVAL_MAX_SECONDS))) ||
    (maxSeconds !== '' &&
      (maxBN.isNaN() || maxBN.isGreaterThan(BULK_SEND_INTERVAL_MAX_SECONDS)))
  ) {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_proper_range,
    });
  }

  if (minSeconds === '') {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_min_required,
    });
  }

  if (maxSeconds === '') {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_max_required,
    });
  }

  if (maxBN.isLessThanOrEqualTo(0)) {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_max_zero,
    });
  }

  if (minBN.isGreaterThanOrEqualTo(maxBN)) {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_max_less_than_min,
    });
  }

  return undefined;
}

/**
 * Gets the number of decimal places in a numeric string.
 */
function getDecimalPlaces(value: string): number {
  const parts = value.split('.');
  return parts.length > 1 ? parts[1].length : 0;
}

const MAX_INPUT_DECIMALS = 4;
const SIGNIFICANT_FIGURES = 3;

/**
 * Formats a BigNumber value with appropriate decimal places.
 * - Follows input precision when reasonable
 * - Uses significant figures for very small values to avoid showing 0.00
 * - Caps at token decimals
 */
function formatWithSmartDecimals(
  value: BigNumber,
  inputDecimals: number,
  tokenDecimals: number,
): string {
  if (value.isZero()) {
    return '0';
  }

  const absValue = value.abs();

  // For values >= 1, use input decimals (capped)
  if (absValue.gte(1)) {
    const decimals = Math.min(
      inputDecimals <= MAX_INPUT_DECIMALS ? inputDecimals : MAX_INPUT_DECIMALS,
      tokenDecimals,
    );
    return value.toFixed(decimals, BigNumber.ROUND_DOWN);
  }

  // For values < 1, ensure we show meaningful digits
  // Calculate minimum decimals needed for significant figures
  const log10 = Math.floor(Math.log10(absValue.toNumber()));
  const minDecimalsForSigFigs = -log10 + SIGNIFICANT_FIGURES - 1;

  let finalDecimals: number;
  if (inputDecimals <= MAX_INPUT_DECIMALS) {
    // Use the larger of: input decimals or minimum needed for sig figs
    finalDecimals = Math.max(inputDecimals, minDecimalsForSigFigs);
  } else {
    // Input is too long, just use sig figs
    finalDecimals = minDecimalsForSigFigs;
  }

  return value.toFixed(
    Math.min(finalDecimals, tokenDecimals),
    BigNumber.ROUND_DOWN,
  );
}

// Display rounding goes down, which must not drop an amount below a lower
// bound it met before rounding: chain minimum 5.46 with an integer max would
// format 5.68 as "5". Such an amount keeps the bound's own precision instead,
// capped at what the token can represent.
function keepAtOrAboveBound({
  amount,
  formatted,
  bound,
  tokenDecimals,
}: {
  amount: BigNumber;
  formatted: string;
  bound: BigNumber;
  tokenDecimals: number;
}): string {
  if (amount.isLessThan(bound) || bound.isLessThanOrEqualTo(formatted)) {
    return formatted;
  }

  const decimals = Math.min(bound.decimalPlaces() ?? 0, tokenDecimals);
  const kept = amount.decimalPlaces(decimals, BigNumber.ROUND_DOWN);
  if (kept.isGreaterThanOrEqualTo(bound)) {
    return kept.toFixed();
  }

  // The bound is finer than the token's precision, so rounding down cannot
  // reach it. Take the first sendable value at or above it.
  return amount.decimalPlaces(decimals, BigNumber.ROUND_UP).toFixed();
}

/**
 * Generates random amounts for each transfer within the specified range.
 * An empty rangeMin falls back to getBulkSendEffectiveRangeMin.
 *
 * @param balance - Optional array of balance constraints:
 *   - If not provided: only generate amounts within [rangeMin, rangeMax]
 *   - If length === 1: total sum of all amounts cannot exceed balance[0]
 *   - If length === transfersInfo.length: each amount must be within [rangeMin, rangeMax]
 *     AND not exceed the corresponding balance[i]
 *   - If length > 1 but !== transfersInfo.length: throws an error
 *
 * Generated values will have smart decimal places based on value magnitude:
 * larger values get fewer decimals, smaller values get more.
 */
export function generateRandomAmountsFromRange({
  transfersInfo,
  rangeMin,
  rangeMax,
  balance,
  decimals,
  minTransferAmount,
}: {
  transfersInfo: ITransferInfo[];
  rangeMin: string;
  rangeMax: string;
  balance?: string[];
  decimals: number;
  minTransferAmount?: string;
}): string[] {
  const min = new BigNumber(
    getBulkSendEffectiveRangeMin({
      rangeMin,
      minTransferAmount,
      tokenDecimals: decimals,
    }),
  );
  let max = new BigNumber(rangeMax);
  const chainMin = new BigNumber(
    getBulkSendMinTransferDisplayAmount({
      minTransferAmount,
      tokenDecimals: decimals,
    }),
  );
  const count = transfersInfo.length;

  if (min.isNaN() || max.isNaN() || count === 0) {
    return [];
  }

  // Get input decimal places as minimum precision floor. Uses the raw inputs
  // so a fallback min does not change how amounts are formatted; the few
  // amounts that rounding would drop below a bound go through
  // keepAtOrAboveBound.
  const minDecimals = getDecimalPlaces(rangeMin);
  const maxDecimals = getDecimalPlaces(rangeMax);
  const inputDecimals = Math.max(minDecimals, maxDecimals);

  // Validate balance array length
  if (balance !== undefined && balance.length > 1 && balance.length !== count) {
    throw new OneKeyLocalError(
      `Balance array length (${balance.length}) must equal transfersInfo length (${count}) when providing multiple balances`,
    );
  }

  // When single balance constraint exists, use balance/count as effective max
  // This ensures total amount won't exceed balance without needing excessive scaling
  let totalBalanceBN: BigNumber | undefined;
  if (balance !== undefined && balance.length === 1) {
    totalBalanceBN = new BigNumber(balance[0]);
    if (!totalBalanceBN.isNaN()) {
      // When balance is zero, all amounts must be zero
      if (totalBalanceBN.isZero()) {
        return transfersInfo.map(() => '0');
      }
      const avgBalancePerTransfer = totalBalanceBN.dividedBy(count);
      // Use the smaller of: user's max or average balance per transfer
      if (max.isGreaterThan(avgBalancePerTransfer)) {
        max = avgBalancePerTransfer;
      }
    }
  }

  // Generate random amounts within [min, max]
  const randomAmounts: BigNumber[] = [];
  for (let i = 0; i < count; i += 1) {
    const random = Math.random();
    let amount = min.plus(max.minus(min).times(random));

    // Case 2: Per-transfer balance constraint
    if (balance !== undefined && balance.length > 1) {
      const perTransferBalance = new BigNumber(balance[i]);
      if (!perTransferBalance.isNaN()) {
        // Clamp to min of (max, perTransferBalance)
        const effectiveMax = BigNumber.min(max, perTransferBalance);
        // If effectiveMax < min, use effectiveMax (best effort)
        if (effectiveMax.isLessThan(min)) {
          amount = effectiveMax;
        } else {
          // Regenerate within [min, effectiveMax]
          amount = min.plus(effectiveMax.minus(min).times(random));
        }
      }
    }

    randomAmounts.push(amount);
  }

  // Case 1: Single total balance constraint - scale down if total exceeds balance
  if (totalBalanceBN && !totalBalanceBN.isNaN()) {
    // Calculate total
    let total = randomAmounts.reduce(
      (sum, amt) => sum.plus(amt),
      new BigNumber(0),
    );

    // If total exceeds balance, scale down proportionally
    if (total.isGreaterThan(totalBalanceBN)) {
      const scaleFactor = totalBalanceBN.dividedBy(total);
      for (let i = 0; i < randomAmounts.length; i += 1) {
        let scaled = randomAmounts[i].times(scaleFactor);
        // Ensure scaled amount is at least min (if possible)
        if (scaled.isLessThan(min)) {
          scaled = min;
        }
        // Ensure scaled amount doesn't exceed max
        if (scaled.isGreaterThan(max)) {
          scaled = max;
        }
        randomAmounts[i] = scaled;
      }

      // Recalculate total after clamping
      total = randomAmounts.reduce(
        (sum, amt) => sum.plus(amt),
        new BigNumber(0),
      );

      // If still over balance after clamping, reduce amounts starting from largest
      if (total.isGreaterThan(totalBalanceBN)) {
        const excess = total.minus(totalBalanceBN);
        // Sort indices by amount descending
        const indices = randomAmounts
          .map((_, idx) => idx)
          .toSorted((a, b) => randomAmounts[b].comparedTo(randomAmounts[a]));

        let remaining = excess;
        for (const idx of indices) {
          if (remaining.isLessThanOrEqualTo(0)) break;
          const current = randomAmounts[idx];
          const canReduce = current.minus(min);
          if (canReduce.isGreaterThan(0)) {
            const reduction = BigNumber.min(canReduce, remaining);
            randomAmounts[idx] = current.minus(reduction);
            remaining = remaining.minus(reduction);
          }
        }
      }
    }
  }

  // Format amounts with smart decimals
  const formattedAmounts = randomAmounts.map((amount) =>
    keepAtOrAboveBound({
      amount,
      formatted: formatWithSmartDecimals(amount, inputDecimals, decimals),
      // A balance-capped amount can sit below the range min, but it still has
      // to clear the chain minimum.
      bound: amount.isLessThan(min) ? chainMin : min,
      tokenDecimals: decimals,
    }),
  );

  // Final check: ensure formatted total doesn't exceed balance due to rounding
  if (totalBalanceBN && !totalBalanceBN.isNaN()) {
    const formattedTotal = formattedAmounts.reduce(
      (sum, amt) => sum.plus(amt),
      new BigNumber(0),
    );

    if (formattedTotal.isGreaterThan(totalBalanceBN)) {
      // Find the largest amount and reduce it to compensate for rounding error
      const excess = formattedTotal.minus(totalBalanceBN);
      let maxIdx = 0;
      let maxVal = new BigNumber(formattedAmounts[0]);
      for (let i = 1; i < formattedAmounts.length; i += 1) {
        const val = new BigNumber(formattedAmounts[i]);
        if (val.isGreaterThan(maxVal)) {
          maxVal = val;
          maxIdx = i;
        }
      }
      // Reduce the largest amount by the excess, respecting min
      const adjusted = maxVal.minus(excess);
      if (adjusted.gte(min)) {
        formattedAmounts[maxIdx] = adjusted.toFixed(
          decimals,
          BigNumber.ROUND_DOWN,
        );
      }
    }
  }

  return formattedAmounts;
}

export function generateAmountsFromSpecifiedAmount({
  specifiedAmount,
  transfersInfo,
}: {
  specifiedAmount: string;
  transfersInfo: ITransferInfo[];
}): string[] {
  return transfersInfo.map(() => specifiedAmount);
}

/**
 * Validates a range amount input.
 * Returns an error message if validation fails, undefined otherwise.
 *
 * @param transferCount - How many transfers share `balance` (OneToMany). Omit
 *   it when `balance` belongs to a single sender.
 */
export function validateRangeInput({
  rangeMin,
  rangeMax,
  balance,
  transferCount,
  minTransferAmount,
  tokenSymbol,
  tokenDecimals,
  intl,
}: {
  rangeMin: string;
  rangeMax: string;
  balance?: string;
  transferCount?: number;
  minTransferAmount?: string;
  tokenSymbol?: string;
  tokenDecimals?: number;
  intl: IntlShape;
}): string | undefined {
  const minBN = new BigNumber(
    getBulkSendEffectiveRangeMin({
      rangeMin,
      minTransferAmount,
      tokenDecimals,
    }),
  );
  const maxBN = new BigNumber(rangeMax || '0');

  // Balance checks only when balance is provided
  if (balance !== undefined) {
    const balanceBN = new BigNumber(balance);

    // When balance is zero, no valid non-zero range can be generated
    if (balanceBN.isZero()) {
      return intl.formatMessage({
        id: ETranslations.swap_page_button_insufficient_balance,
      });
    }

    // Only check if min exceeds balance (min must be achievable)
    // max > balance is allowed - generation logic will use balance/count as effective max
    if (minBN.isGreaterThan(balanceBN)) {
      return intl.formatMessage({
        id: ETranslations.swap_page_button_insufficient_balance,
      });
    }

    // A shared balance is split across every transfer, and generation caps
    // each amount at balance / transferCount. That cap must not land below
    // what the chain accepts for a single transfer.
    const chainMinBN = new BigNumber(
      getBulkSendMinTransferDisplayAmount({ minTransferAmount, tokenDecimals }),
    );
    if (
      transferCount &&
      chainMinBN.times(transferCount).isGreaterThan(balanceBN)
    ) {
      return intl.formatMessage({
        id: ETranslations.swap_page_button_insufficient_balance,
      });
    }
  }

  // Check if the range starts below chain minimum transfer amount. An empty
  // min already sits on that minimum, so the max is what can fall below it.
  if (minTransferAmount) {
    const minTransferBN = new BigNumber(minTransferAmount);
    const lowestEnteredBound = rangeMin !== '' ? rangeMin : rangeMax;
    const lowestEnteredBoundBN = new BigNumber(lowestEnteredBound);
    if (
      !minTransferBN.isZero() &&
      lowestEnteredBound !== '' &&
      !lowestEnteredBoundBN.isNaN() &&
      lowestEnteredBoundBN.isLessThan(minTransferBN)
    ) {
      const minTransferDisplayAmount = getBulkSendMinTransferDisplayAmount({
        minTransferAmount,
        tokenDecimals,
      });
      return intl.formatMessage(
        { id: ETranslations.send_error_minimum_amount },
        { amount: minTransferDisplayAmount, token: tokenSymbol ?? '' },
      );
    }
  }

  // Check if min >= max (invalid range)
  if (rangeMax !== '' && minBN.isGreaterThanOrEqualTo(maxBN)) {
    return intl.formatMessage({
      id: ETranslations.wallet_bulk_send_error_proper_range,
    });
  }

  return undefined;
}

// Bulk send offers 3 fee presets; keep low/medium/high of a 5-level response
export function normalizeGasEIP1559Presets(
  presets?: IFeesInfoUnit['gasEIP1559'],
): IFeesInfoUnit['gasEIP1559'] {
  if (!presets) return undefined;
  if (presets.length === 5) {
    return [presets[0], presets[2], presets[4]];
  }
  return presets.length > 3 ? presets.slice(0, 3) : presets;
}

// What a fee estimate says about one tx of a split bulk send. An EVM tx
// has its own gas limit under prices shared by the list; the estimate of a
// TRON tx is its own as a whole (its fee is common.baseFee).
export type IBulkSendPerTxFeeInfo = {
  gas?: IFeesInfoUnit['gas'];
  gasEIP1559?: IFeesInfoUnit['gasEIP1559'];
  common?: IFeesInfoUnit['common'];
  feeTron?: IFeesInfoUnit['feeTron'];
};

export function getBulkSendPerTxFeeInfo(
  fee: IFeesInfoUnit,
): IBulkSendPerTxFeeInfo {
  return fee.feeTron
    ? { common: fee.common, feeTron: fee.feeTron }
    : { gas: fee.gas, gasEIP1559: fee.gasEIP1559 };
}

// The fee info of one tx: the selected preset with what was estimated for
// this tx in place of what was estimated for the first one.
export function applyBulkSendPerTxFeeInfo({
  feeInfo,
  perTxFee,
  presetIndex,
}: {
  feeInfo: IFeeInfoUnit;
  perTxFee: IBulkSendPerTxFeeInfo;
  presetIndex: number;
}): IFeeInfoUnit {
  if (perTxFee.feeTron) {
    return {
      ...feeInfo,
      common: perTxFee.common ?? feeInfo.common,
      feeTron: perTxFee.feeTron[presetIndex],
    };
  }
  return {
    ...feeInfo,
    gas: perTxFee.gas?.[presetIndex],
    gasEIP1559: perTxFee.gasEIP1559?.[presetIndex],
  };
}

// Solana rents at the pre-SIMD-0437 rate (6960 lamports/byte): a token account
// and a bare system account. Rent is read from the chain; these only cover a
// failed lookup, where the old, higher rate errs on the safe side. The size of
// a Token-2022 account is unknown by then, so the token account is priced at
// the largest one a known mint can require (195 bytes; a legacy one is 165).
const SOL_FALLBACK_TOKEN_ACCOUNT_RENT = '0.00224808';
const SOL_FALLBACK_ACCOUNT_RESERVE = '0.00089088';

function isPositiveAmount(value: string | undefined): value is string {
  const amount = new BigNumber(value ?? '');
  return amount.isFinite() && amount.gt(0);
}

// Total rent for the token accounts a Solana bulk send creates. Each transaction
// carries the rent read from the chain when it was built; if any of them could
// not be read, the whole batch is priced at the legacy rent per new account.
// `replayOnlyTxUuids`: txs a retry only finishes recording. They create no
// account, so their rent is left out, and nothing is charged once no other
// tx is left.
export function getBulkSendSolanaAtaRent({
  unsignedTxs,
  ataCount,
  replayOnlyTxUuids,
}: {
  unsignedTxs: Pick<
    IUnsignedTxPro,
    'solanaCreateTokenAccountRent' | 'uuid' | 'transfersInfo'
  >[];
  ataCount?: number;
  replayOnlyTxUuids?: string[];
}): string | undefined {
  if (!ataCount || ataCount <= 0) return undefined;

  const payableTxs = unsignedTxs.filter(
    (unsignedTx) => !isBulkSendReplayOnlyTx({ unsignedTx, replayOnlyTxUuids }),
  );
  const isPartial = payableTxs.length < unsignedTxs.length;
  if (isPartial && payableTxs.length === 0) return undefined;

  const rents = payableTxs.map(
    (tx) => new BigNumber(tx.solanaCreateTokenAccountRent ?? ''),
  );
  if (rents.length && rents.every((rent) => rent.isFinite() && rent.gte(0))) {
    return BigNumber.sum(...rents).toFixed();
  }
  // Without the rent of each tx, the txs left create at most one account
  // per recipient they still pay.
  const payableRecipientCount = payableTxs.reduce(
    (count, tx) => count + (tx.transfersInfo?.length ?? 0),
    0,
  );
  const fallbackAtaCount =
    isPartial && payableRecipientCount > 0
      ? Math.min(ataCount, payableRecipientCount)
      : ataCount;
  return new BigNumber(SOL_FALLBACK_TOKEN_ACCOUNT_RENT)
    .times(fallbackAtaCount)
    .toFixed();
}

// SOL the sender must keep after a bulk send so its account stays rent exempt.
export function getBulkSendSolanaAccountReserve(
  accountReserve: string | undefined,
): string {
  return isPositiveAmount(accountReserve)
    ? accountReserve
    : SOL_FALLBACK_ACCOUNT_RESERVE;
}

// The sender's SOL balance and the reserve it must keep, from account details
// fetched with withFrozenBalance: the API reports the rent-exempt reserve as
// frozen, `balance` net of it, and the total alongside.
export function getBulkSendSolanaBalance(
  accountDetails:
    | Pick<
        IFetchAccountDetailsResp,
        'balanceParsed' | 'frozenBalanceParsed' | 'totalBalanceParsed'
      >
    | undefined,
): { solBalance: string; solAccountReserve: string } {
  const frozen = accountDetails?.frozenBalanceParsed;
  const total = new BigNumber(accountDetails?.totalBalanceParsed ?? '');
  let balance = new BigNumber(accountDetails?.balanceParsed ?? 0);
  if (total.isFinite()) {
    balance = total;
  } else if (isPositiveAmount(frozen)) {
    balance = balance.plus(frozen);
  }
  return {
    solBalance: balance.isFinite() ? balance.toFixed() : '0',
    solAccountReserve: getBulkSendSolanaAccountReserve(frozen),
  };
}
