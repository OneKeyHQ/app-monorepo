import BigNumber from 'bignumber.js';
import { get } from 'lodash';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { swapSlippageDecimal } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

// USD.AI has a fixed cap, independent of the regular Swap auto setting.
export const USD_AI_SWAP_MAX_SLIPPAGE_PERCENT = 1;
export const USD_AI_QUOTE_DRIFT_TOLERANCE_BPS = 10;
export const USD_AI_SWAP_QUOTE_EXPIRED_MESSAGE = 'USD.AI swap quote expired';

export function isUSDaiSwapQuoteExpiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    message?: unknown;
    data?: { usdAiReason?: unknown };
  };
  return (
    candidate.data?.usdAiReason === 'quote_expired' ||
    candidate.message === USD_AI_SWAP_QUOTE_EXPIRED_MESSAGE
  );
}

export function getUSDaiSwapSlippage(
  quote: IFetchQuoteResult,
  buildSlippage?: number,
) {
  // LI.FI reuses the quoted step for stepTransaction. It uses a ratio,
  // whereas OneKey quote, build and confirmation all use percentage points.
  const ratio: unknown = get(
    quote.quoteResultCtx,
    'lifiQuoteResultCtx.stepInfo.action.slippage',
  );
  if (
    (ratio !== undefined &&
      (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 0)) ||
    (buildSlippage !== undefined &&
      (!Number.isFinite(buildSlippage) || buildSlippage < 0))
  ) {
    throw new OneKeyLocalError('Invalid USD.AI swap slippage');
  }
  const suggested = quote.autoSuggestedSlippage;
  let quoted = new BigNumber(USD_AI_SWAP_MAX_SLIPPAGE_PERCENT);
  if (typeof ratio === 'number') {
    quoted = new BigNumber(ratio).shiftedBy(2);
  } else if (typeof suggested === 'number' && suggested > 0) {
    quoted = new BigNumber(suggested);
  }
  return BigNumber.min(
    USD_AI_SWAP_MAX_SLIPPAGE_PERCENT,
    quoted,
    buildSlippage ?? USD_AI_SWAP_MAX_SLIPPAGE_PERCENT,
  )
    .decimalPlaces(swapSlippageDecimal, BigNumber.ROUND_DOWN)
    .toNumber();
}
