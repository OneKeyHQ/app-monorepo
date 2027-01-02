import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import type { IPerpsDepositToken } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { isPerpsDirectDepositToken } from '../../../hooks/usePerpDepositUtils';

type IAmountUnit = 'token' | 'usd';
type IDepositShortcut = 'max' | 'partial';

export function usePerpsAmountInput({
  unit,
  tokenPrice,
  tokenDecimals = 6,
  resetKey,
}: {
  unit: IAmountUnit;
  tokenPrice?: string;
  tokenDecimals?: number;
  resetKey?: string;
}) {
  // Only edits replace the source. Rounded display values must never become
  // the input to the next conversion or change the quoted token amount.
  const [source, setSource] = useState<{
    amount: string;
    unit: IAmountUnit;
    resetKey?: string;
    usdShortcut?: IDepositShortcut;
    usdDraft?: string;
  }>({ amount: '', unit, resetKey });
  const setAmount = useCallback(
    (amount: string) => setSource({ amount, unit, resetKey }),
    [unit, resetKey],
  );
  const priceBN = useMemo(() => new BigNumber(tokenPrice || '0'), [tokenPrice]);
  const setDepositShortcutAmount = useCallback(
    (
      quantity: BigNumber,
      token: Pick<
        IPerpsDepositToken,
        'networkId' | 'contractAddress' | 'price'
      >,
      shortcut: IDepositShortcut = 'max',
    ) => {
      if (isPerpsDirectDepositToken(token)) {
        // Without a price, a USD shortcut has no display value and would hide a token source.
        if (unit === 'usd' && !priceBN.gt(0)) {
          return;
        }
        // Rounding a 5 USDC share to USD cents can put it below the minimum.
        setSource({
          amount: quantity.toFixed(),
          unit: 'token',
          resetKey,
          usdShortcut: unit === 'usd' ? shortcut : undefined,
        });
        return;
      }
      const price = token.price ? new BigNumber(token.price) : priceBN;
      const amount =
        unit === 'usd' && price.gt(0)
          ? quantity.multipliedBy(price).decimalPlaces(2, BigNumber.ROUND_DOWN)
          : quantity;
      setAmount(amount.toFixed());
    },
    [priceBN, resetKey, setAmount, unit],
  );
  const sourceAmountBN = useMemo(
    () => new BigNumber(source.amount || '0'),
    [source.amount],
  );
  const tokenAmountBN = useMemo(() => {
    if (source.unit === 'token') return sourceAmountBN;
    return priceBN.gt(0) ? sourceAmountBN.dividedBy(priceBN) : new BigNumber(0);
  }, [priceBN, source.unit, sourceAmountBN]);
  const tokenAmount = useMemo(
    () =>
      tokenAmountBN.isFinite() && tokenAmountBN.gt(0)
        ? tokenAmountBN
            .decimalPlaces(tokenDecimals, BigNumber.ROUND_DOWN)
            .toFixed()
        : '',
    [tokenAmountBN, tokenDecimals],
  );
  const getDisplayAmount = useCallback(
    (displayUnit: IAmountUnit, decimals = tokenDecimals) => {
      if (displayUnit === source.unit || !sourceAmountBN.gt(0)) {
        return source.amount;
      }
      if (!priceBN.gt(0)) {
        return displayUnit === 'usd' ? (source.usdDraft ?? '') : '';
      }
      if (displayUnit === 'usd') {
        const usd = sourceAmountBN
          .multipliedBy(priceBN)
          .decimalPlaces(2, BigNumber.ROUND_HALF_UP);
        // Keep Max at two decimals. Partial shares leave room for more digits.
        return source.usdShortcut === 'partial'
          ? usd.toFixed()
          : usd.toFixed(2);
      }
      return tokenAmountBN
        .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
        .toFixed();
    },
    [priceBN, source, sourceAmountBN, tokenAmountBN, tokenDecimals],
  );

  const amount = getDisplayAmount(unit);
  // Reset before effects can interpret the previous token's amount as this one.
  if (source.resetKey !== resetKey) {
    setSource({ amount: '', unit, resetKey });
  } else if (
    unit === 'usd' &&
    source.unit === 'token' &&
    priceBN.gt(0) &&
    source.usdDraft !== amount
  ) {
    // Only the USD field needs a fallback. Transfers keep the exact token amount.
    setSource({ ...source, usdDraft: amount });
  }

  return {
    amount,
    convertedAmount: getDisplayAmount(
      unit === 'usd' ? 'token' : 'usd',
      Math.min(tokenDecimals, 8),
    ),
    setAmount,
    setDepositShortcutAmount,
    source,
    tokenAmountBN,
    tokenAmount,
  };
}

export function usePerpsDepositQuoteAmount(
  amount: string,
  tokenIdentity: string | undefined,
) {
  const input = useMemo(
    () => ({ amount, tokenIdentity }),
    [amount, tokenIdentity],
  );
  const debouncedInput = useDebounce(input, 800);
  return debouncedInput.tokenIdentity === tokenIdentity &&
    debouncedInput.amount === amount
    ? debouncedInput.amount
    : '';
}
