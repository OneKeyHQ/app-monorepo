import { useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useSwapTwapRateInvertedAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  getTwapProtectionRateText,
  isTwapRateToBase,
  resolveTwapChartProtection,
  validateTwapRateTarget,
} from '../utils/twapDisplayUtils';

import type { ITwapProtectionRate } from '../utils/twapDisplayUtils';

type IProtectionField = 'rate' | 'percent';
type IProtectionError = ReturnType<typeof validateTwapRateTarget>['error'];

function parsePercent(text: string) {
  if (!/^\d*(?:\.\d{0,2})?$/.test(text)) return undefined;
  const percent = Number(text);
  return percent >= SWAP_TWAP_MIN_PROTECTION_PERCENT &&
    percent <= SWAP_TWAP_MAX_PROTECTION_PERCENT
    ? percent
    : undefined;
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
  const targetError =
    protectionRate && context && (referenceQuote?.toAmount || bound?.estimated)
      ? validateTwapRateTarget({ ...context, ...protectionRate }).error
      : undefined;
  const [draft, setDraft] = useState<{
    field: IProtectionField;
    text: string;
    error: IProtectionError;
    blurred?: boolean;
  }>();
  const settled = useDebounce(draft, 300);
  useEffect(() => {
    setDraft(undefined);
  }, [
    fromToken?.networkId,
    fromToken?.contractAddress,
    toToken?.networkId,
    toToken?.contractAddress,
    fromAmount,
    toIsBase,
  ]);

  const change = (field: IProtectionField, raw: string) => {
    const text = raw.trim().replace(',', '.');
    if (!/^\d*\.?\d*$/.test(text)) return;
    let percent: number | undefined;
    let target: ITwapProtectionRate | undefined;
    let error: IProtectionError = 'range';
    if (field === 'percent') {
      percent = parsePercent(text);
      if (percent !== undefined) error = undefined;
    } else if (context) {
      const result = validateTwapRateTarget({ ...context, rate: text });
      error = result.error;
      percent = result.target?.priceProtectionPercent;
      if (percent !== undefined) {
        target = { rate: new BigNumber(text).toFixed(), toIsBase };
      }
    }
    setDraft({ field, text, error });
    if (percent !== undefined) onPriceProtectionChange(percent, true, target);
  };

  const error = draft?.error ?? targetError;
  const invalid = !!error;
  const loading = draft && !draft.blurred && (draft !== settled || invalid);
  let rate = fixedRate ?? '';
  let percent =
    invalid || (fixedRate && !bound) ? '' : String(priceProtectionPercent);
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
    percent = draft.text;
    if (invalid) rate = '';
  } else if (draft) {
    rate = draft.text;
  }

  return {
    toIsBase,
    reverse: () => setInverted((prev) => !prev),
    protection,
    rateEditable: !!bound || !!referenceQuote?.toAmount,
    rate,
    percent,
    invalid,
    visibleError: !draft || draft.blurred ? error : undefined,
    loadingRate: !!loading && draft.field === 'percent',
    loadingPercent: !!loading && draft.field === 'rate',
    change,
    blur: () => {
      if (draft?.error && draft.text && draft.text !== '.') {
        setDraft({ ...draft, blurred: true });
      } else {
        setDraft(undefined);
      }
    },
  };
}
