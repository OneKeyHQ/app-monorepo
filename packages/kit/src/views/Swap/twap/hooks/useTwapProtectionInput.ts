import { useCallback, useEffect } from 'react';

import BigNumber from 'bignumber.js';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import {
  useSwapTwapProtectionDraftAtom,
  useSwapTwapRateInvertedAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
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

export function useTwapProtectionInput({
  fromToken,
  toToken,
  fromAmount,
  quote,
  referenceQuote = quote,
  protectionRate,
  priceProtectionPercent,
  onPriceProtectionChange,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount: string;
  quote?: ISwapTwapQuoteResult;
  referenceQuote?: ISwapTwapQuoteResult;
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

  const rawError = draft && getInputError(draft.field, draft.text);
  const rateDraft = draft?.field === 'rate' ? draft : undefined;
  const requested = rateDraft
    ? { rate: rateDraft.text, toIsBase: rateDraft.toIsBase }
    : protectionRate;
  const rateEditable = !!context && !!getTwapProtectionReference(context);
  // An out-of-range rate can become valid after a quote refresh (and vice versa).
  const validation =
    requested && context && rateEditable && !rawError
      ? validateTwapRateTarget({ ...context, ...requested })
      : undefined;
  const inputError = rawError ?? validation?.error;
  const targetPercent = validation?.target?.priceProtectionPercent;
  const nextRate =
    rateDraft && targetPercent !== undefined
      ? new BigNumber(rateDraft.text).toFixed()
      : undefined;
  const pendingRate =
    nextRate !== undefined &&
    (nextRate !== protectionRate?.rate ||
      rateDraft?.toIsBase !== protectionRate?.toIsBase);
  // Never enable Review on the previous quote while committing a recovered rate.
  useEffect(() => {
    if (pendingRate && rateDraft && targetPercent !== undefined) {
      onPriceProtectionChange(targetPercent, true, {
        rate: nextRate,
        toIsBase: rateDraft.toIsBase,
      });
      if (rateDraft.blurred) resetDraft();
    }
  }, [
    pendingRate,
    nextRate,
    rateDraft,
    targetPercent,
    onPriceProtectionChange,
    resetDraft,
  ]);
  const invalid = !!inputError || pendingRate || (!!rateDraft && !rateEditable);
  let percentText =
    protectionRate && !bound ? '' : String(priceProtectionPercent);
  if (draft?.field === 'percent') {
    percentText = draft.text;
  } else if (invalid) {
    percentText = validation?.previewPercent ?? '';
  }

  const change = (field: IProtectionField, raw: string) => {
    let text = raw
      .trim()
      .replace(',', '.')
      .replace(/^[−－]/, '-');
    if (!/^-?\d*\.?\d*$/.test(text)) {
      resetDraft();
      return;
    }
    if (field === 'percent') {
      text = truncateDecimalPlaces(text, 2) ?? text;
      // An ignored digit must not clear a fixed rate or reset risk confirmation.
      if (text === percentText) return;
      if (!getInputError(field, text)) {
        onPriceProtectionChange(Number(text), true);
      }
    } else if (!rateEditable) {
      return;
    }
    setDraft({ field, text, toIsBase, pairKey });
  };

  const settled = useDebounce(draft, 300);
  const loading = draft && !draft.blurred && draft !== settled;
  const fixedRate =
    protectionRate && getTwapProtectionRateText(protectionRate, toIsBase);
  let protection = invalid ? undefined : bound;
  if (protection?.estimated && fixedRate) {
    protection = {
      estimated: true,
      price: Number(fixedRate),
      priceText: fixedRate,
    };
  }
  let rate = fixedRate ?? '';
  if (rateDraft) {
    if (rateDraft.toIsBase === toIsBase) {
      rate = rateDraft.text;
    } else {
      rate = rawError
        ? ''
        : getTwapProtectionRateText(
            { rate: rateDraft.text, toIsBase: rateDraft.toIsBase },
            toIsBase,
          );
    }
  } else if (draft && invalid) {
    rate = '';
  } else if (!fixedRate && protection) {
    rate =
      protection.priceText ??
      new BigNumber(protection.price).precision(8).toFixed();
  }

  return {
    toIsBase,
    reverse: () => setInverted((prev) => !prev),
    protection,
    rateEditable,
    resetDraft,
    rate,
    percent: percentText,
    invalid,
    visibleError:
      loading ||
      inputError === 'incomplete' ||
      (draft?.text === '0.' && !draft.blurred)
        ? undefined
        : inputError,
    loadingRate: !!loading && draft.field === 'percent',
    loadingPercent: !!loading && draft.field === 'rate',
    change,
    blur: (field: IProtectionField) => {
      setDraft((current) => {
        if (current?.field !== field) return current;
        if (!invalid || inputError === 'incomplete') return undefined;
        return { ...current, blurred: true };
      });
    },
  };
}
