import { useCallback, useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useSwapTwapRateInvertedAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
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

function percentError(text: string): IProtectionError {
  const value = new BigNumber(text);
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
  const fixedRate =
    protectionRate && getTwapProtectionRateText(protectionRate, toIsBase);
  const rateEditable = !!context && !!getTwapProtectionReference(context);
  const targetValidation =
    protectionRate && context && rateEditable
      ? validateTwapRateTarget({ ...context, ...protectionRate })
      : undefined;
  const [draft, setDraft] = useState<{
    field: IProtectionField;
    text: string;
    error: IProtectionError;
    previewPercent?: string;
    blurred?: boolean;
    toIsBase: boolean;
  }>();
  const settled = useDebounce(draft, 300);
  const pairKey = getTwapPairKey(fromToken, toToken);
  const resetDraft = useCallback(() => setDraft(undefined), []);
  useEffect(resetDraft, [pairKey, resetDraft]);

  const inputError = draft?.error ?? targetValidation?.error;
  const invalid = !!inputError;
  let percentText = fixedRate && !bound ? '' : String(priceProtectionPercent);
  if (draft?.field === 'percent') {
    percentText = draft.text;
  } else if (invalid) {
    const preview = draft?.error
      ? draft.previewPercent
      : targetValidation?.previewPercent;
    percentText = rateEditable ? (preview ?? '') : '';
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
    let percent: number | undefined;
    let previewPercent: string | undefined;
    let target: ITwapProtectionRate | undefined;
    let error: IProtectionError;
    if (!text || text === '.' || text === '-' || text === '-.') {
      error = 'incomplete';
    } else if (field === 'percent') {
      text = truncateDecimalPlaces(text, 2) ?? text;
      // An ignored digit must not clear a fixed rate or reset risk confirmation.
      if (text === percentText) return;
      error = percentError(text);
      if (!error) percent = Number(text);
    } else if (new BigNumber(text).lte(0)) {
      error = 'nonPositive';
    } else if (context && rateEditable) {
      const result = validateTwapRateTarget({ ...context, rate: text });
      error = result.error;
      previewPercent = result.previewPercent;
      percent = result.target?.priceProtectionPercent;
      if (percent !== undefined) {
        target = { rate: new BigNumber(text).toFixed(), toIsBase };
      }
    } else {
      // A native text event may arrive just after the quote was invalidated.
      return;
    }
    setDraft({ field, text, error, previewPercent, toIsBase });
    if (percent !== undefined) onPriceProtectionChange(percent, true, target);
  };

  const loading = draft && !draft.blurred && draft !== settled;
  let rate = fixedRate ?? '';
  let protection = invalid ? undefined : bound;
  if (protection?.estimated && fixedRate) {
    protection = {
      estimated: true,
      price: Number(fixedRate),
      priceText: fixedRate,
    };
  }
  if (!fixedRate && protection) {
    rate =
      protection.priceText ??
      new BigNumber(protection.price).precision(8).toFixed();
  }
  if (draft?.field === 'percent') {
    if (invalid) rate = '';
  } else if (draft) {
    // Reversing the display must not accept an invalid draft or reuse the previous bound.
    if (draft.toIsBase === toIsBase) {
      rate = draft.text;
    } else if (draft.error) {
      rate = new BigNumber(draft.text).gt(0)
        ? getTwapProtectionRateText(
            { rate: draft.text, toIsBase: draft.toIsBase },
            toIsBase,
          )
        : '';
    }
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
        if (!current.error || current.error === 'incomplete') return undefined;
        return { ...current, blurred: true };
      });
    },
  };
}
