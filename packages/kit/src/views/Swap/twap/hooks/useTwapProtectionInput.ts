import { useCallback, useEffect } from 'react';

import BigNumber from 'bignumber.js';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import {
  useSwapTwapProtectionDraftAtom,
  useSwapTwapRateInvertedAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { truncateDecimalPlaces } from '../../utils/utils';
import {
  getTwapPairKey,
  getTwapProtectionRateText,
  getTwapProtectionReference,
  isTwapRateToBase,
  resolveTwapChartProtection,
  validateTwapRateTarget,
} from '../utils/twapDisplayUtils';

import type { ITwapProtectionRate } from '../utils/twapDisplayUtils';

type IProtectionField = 'rate' | 'percent';
type IProtectionError =
  | ReturnType<typeof validateTwapRateTarget>['error']
  | 'tooLow'
  | 'tooHigh'
  | 'nonPositive'
  | 'incomplete';

function getInputError(
  field: IProtectionField,
  text: string,
): IProtectionError {
  const value = new BigNumber(text);
  if (!value.isFinite()) return 'incomplete';
  if (field === 'rate') return value.lte(0) ? 'nonPositive' : undefined;
  if (value.lt(SWAP_TWAP_MIN_PROTECTION_PERCENT)) return 'tooLow';
  if (value.gt(SWAP_TWAP_MAX_PROTECTION_PERCENT)) return 'tooHigh';
  return undefined;
}

function formatProtectionRate(
  target: ITwapProtectionRate,
  toIsBase: boolean,
  invalid: boolean,
) {
  // Preserve the distinction between an out-of-range inverse and a valid boundary.
  return getTwapProtectionRateText(
    target,
    toIsBase,
    invalid ? new BigNumber(target.rate).precision() + 1 : undefined,
  );
}

function resolveProtectionView({
  draft,
  protectionRate,
  priceProtectionPercent,
  context,
  bound,
  toIsBase,
}: {
  draft: ReturnType<typeof useSwapTwapProtectionDraftAtom>[0];
  protectionRate?: ITwapProtectionRate;
  priceProtectionPercent: number;
  context?: Parameters<typeof getTwapProtectionReference>[0];
  bound: ReturnType<typeof resolveTwapChartProtection>;
  toIsBase: boolean;
}) {
  const rawError = draft && getInputError(draft.field, draft.text);
  const rateDraft =
    draft?.field === 'rate' && !draft.displayOnly ? draft : undefined;
  const rateEditable = !!context && !!getTwapProtectionReference(context);
  // Deleting the input must not turn an invalid locked reciprocal into a
  // rounded, apparently valid value that the user cannot re-enter.
  const locked =
    protectionRate && context && rateEditable
      ? validateTwapRateTarget({ ...context, ...protectionRate })
      : undefined;
  let validation = locked;
  if (rateDraft) {
    validation =
      context && rateEditable && !rawError
        ? validateTwapRateTarget({
            ...context,
            rate: rateDraft.text,
            toIsBase: rateDraft.toIsBase,
          })
        : undefined;
  }
  const inputError = rawError ?? validation?.error;
  const fixedRate =
    protectionRate &&
    formatProtectionRate(protectionRate, toIsBase, !!locked?.error);
  const displayedRate =
    fixedRate ??
    bound?.priceText ??
    (bound ? new BigNumber(bound.price).precision(8).toFixed() : '');
  const targetPercent = validation?.target?.priceProtectionPercent;
  const nextRate =
    rateDraft && targetPercent !== undefined
      ? new BigNumber(rateDraft.text).toFixed()
      : undefined;
  const pendingRate =
    nextRate !== protectionRate?.rate ||
    rateDraft?.toIsBase !== protectionRate?.toIsBase
      ? nextRate
      : undefined;
  const invalid =
    !!inputError || pendingRate !== undefined || (!!rateDraft && !rateEditable);
  let percentText =
    protectionRate && !bound ? '' : String(priceProtectionPercent);
  if (
    draft?.field === 'percent' &&
    (!draft.displayOnly ||
      (!invalid && new BigNumber(draft.text).eq(priceProtectionPercent)))
  ) {
    percentText = draft.text;
  } else if (invalid) {
    percentText = validation?.previewPercent ?? '';
  }

  let protection = invalid ? undefined : bound;
  if (protection?.estimated && fixedRate) {
    protection = {
      estimated: true,
      price: Number(fixedRate),
      priceText: fixedRate,
    };
  }
  let rate = displayedRate;
  if (
    draft?.field === 'rate' &&
    draft.displayOnly &&
    draft.toIsBase === toIsBase &&
    new BigNumber(draft.text).eq(displayedRate)
  ) {
    rate = draft.text;
  } else if (rateDraft) {
    if (rateDraft.toIsBase === toIsBase) {
      rate = rateDraft.text;
    } else {
      rate =
        rawError === 'incomplete'
          ? ''
          : formatProtectionRate(
              { rate: rateDraft.text, toIsBase: rateDraft.toIsBase },
              toIsBase,
              !!validation?.error,
            );
    }
  } else if (draft && !draft.displayOnly && invalid) {
    rate = '';
  }

  return {
    rateDraft,
    targetPercent,
    pendingRate,
    rateEditable,
    displayedRate,
    invalid,
    inputError,
    invalidTarget: !!locked?.error,
    percentText,
    protection,
    rate,
  };
}

export function useTwapProtectionInput({
  fromToken,
  toToken,
  fromAmount,
  quote,
  displayQuote,
  referenceQuote = quote,
  protectionQuotePending = false,
  protectionRate,
  priceProtectionPercent,
  onPriceProtectionChange,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount: string;
  quote?: ISwapTwapQuoteResult;
  displayQuote?: ISwapTwapQuoteResult;
  referenceQuote?: ISwapTwapQuoteResult;
  protectionQuotePending?: boolean;
  protectionRate?: ITwapProtectionRate;
  priceProtectionPercent: number;
  onPriceProtectionChange: (
    percent: number,
    edited?: boolean,
    target?: ITwapProtectionRate,
  ) => void;
}) {
  const [inverted, setInverted] = useSwapTwapRateInvertedAtom();
  const toIsBase =
    !!fromToken &&
    !!toToken &&
    isTwapRateToBase({ fromToken, toToken, inverted });
  const context =
    fromToken && toToken
      ? { fromToken, toToken, fromAmount, quote: referenceQuote, toIsBase }
      : undefined;
  const bound =
    context &&
    resolveTwapChartProtection({ ...context, quote, priceProtectionPercent });
  const [storedDraft, setDraft] = useSwapTwapProtectionDraftAtom();
  const pairKey = getTwapPairKey(fromToken, toToken);
  const draft = storedDraft?.pairKey === pairKey ? storedDraft : undefined;
  const resetDraft = useCallback(() => setDraft(undefined), [setDraft]);
  useEffect(() => {
    if (storedDraft && !draft) resetDraft();
  }, [storedDraft, draft, resetDraft]);

  const view = resolveProtectionView({
    draft,
    protectionRate,
    priceProtectionPercent,
    context,
    bound,
    toIsBase,
  });
  const {
    rateDraft,
    pendingRate,
    targetPercent,
    rateEditable,
    invalid,
    inputError,
    rate,
    percentText,
  } = view;
  // Never enable Review on the previous quote while committing a recovered rate.
  useEffect(() => {
    if (pendingRate !== undefined && rateDraft && targetPercent !== undefined) {
      onPriceProtectionChange(targetPercent, true, {
        rate: pendingRate,
        toIsBase: rateDraft.toIsBase,
      });
      if (rateDraft.blurred) resetDraft();
    }
  }, [
    pendingRate,
    rateDraft,
    targetPercent,
    onPriceProtectionChange,
    resetDraft,
  ]);
  const settled = useDebounce(draft, 300);
  const loading = draft && !draft.blurred && draft !== settled;
  const change = (field: IProtectionField, raw: string) => {
    const trimmed = raw.trim().replace(/^[−－]/, '-');
    // A pasted grouped integer can look like a decimal with three places.
    // Keep the previous terms instead of guessing the scale of a price.
    if (
      field === 'rate' &&
      /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(trimmed) &&
      trimmed === formatLocalizedNumberString(trimmed.replace(/[.,]/, '')) &&
      !rate.startsWith(trimmed.slice(0, -3))
    ) {
      resetDraft();
      return;
    }
    let text = trimmed.replace(',', '.');
    if (!/^-?\d*\.?\d*$/.test(text)) {
      resetDraft();
      return;
    }
    let displayOnly: boolean;
    if (field === 'percent') {
      text = truncateDecimalPlaces(text, 2) ?? text;
      // A repeated digit can be ignored, but clearing a pending preview is an edit.
      if (text && text === percentText) return;
      // A percentage from an unavailable quote cannot identify an equivalent
      // edit. Re-entering it explicitly replaces the old fixed rate.
      displayOnly =
        !view.invalidTarget &&
        (!protectionRate || !!bound) &&
        new BigNumber(text).eq(priceProtectionPercent);
      if (!displayOnly && !getInputError(field, text)) {
        onPriceProtectionChange(Number(text), true);
      }
    } else {
      if (!rateEditable) return;
      // Reformatting a rounded inverse must never replace the exact target,
      // even after a poll pushes the target outside the permitted range.
      displayOnly = new BigNumber(text).eq(view.displayedRate);
    }
    setDraft({ field, text, toIsBase, pairKey, displayOnly });
  };

  // Mirror the previous same-pair quote while a new amount is pending.
  // This value is for display only, never a reference for the new order.
  const showPreviousPercent =
    protectionQuotePending &&
    !!protectionRate &&
    !!displayQuote?.toAmount &&
    displayQuote.fromAmount !== fromAmount &&
    !draft;
  return {
    toIsBase,
    reverse: () => setInverted((prev) => !prev),
    protection: view.protection,
    rateEditable,
    rate,
    percent: showPreviousPercent ? String(priceProtectionPercent) : percentText,
    invalid,
    visibleError:
      loading ||
      inputError === 'incomplete' ||
      (draft?.text === '0.' && !draft.blurred)
        ? undefined
        : inputError,
    loadingRate:
      (!!loading && draft.field === 'percent') ||
      (protectionQuotePending &&
        !protectionRate &&
        draft?.field !== 'rate' &&
        !invalid),
    loadingPercent:
      (!!loading && draft.field === 'rate') ||
      (protectionQuotePending &&
        !!protectionRate &&
        !showPreviousPercent &&
        draft?.field !== 'percent'),
    change,
    blur: (field: IProtectionField) => {
      setDraft((current) => {
        if (current?.field !== field) return current;
        if (current.displayOnly || !invalid || inputError === 'incomplete')
          return undefined;
        return { ...current, blurred: true };
      });
    },
  };
}
