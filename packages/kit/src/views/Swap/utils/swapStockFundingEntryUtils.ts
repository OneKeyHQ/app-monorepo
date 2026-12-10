import BigNumber from 'bignumber.js';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import { isStockPayTokenSymbol } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import type { ISwapStockFundingAccount } from './swapStockFundedNetworks';

// Bridging takes a fee out of what arrives. Asking for exactly the missing
// amount would land a few cents short of the order the user typed.
const STOCK_FUNDING_AMOUNT_BUFFER = 1.02;

// What a stock buy still needs on top of the pay balance, with room for the
// bridge fee. Undefined when no amount is typed, the balance has not loaded,
// or the balance already covers it: the funding flow then starts empty.
export function buildSwapStockFundingAmount({
  amount,
  balance,
}: {
  amount?: string;
  balance?: string;
}) {
  if (!amount || !balance) return undefined;
  const amountBN = new BigNumber(amount);
  const balanceBN = new BigNumber(balance);
  if (!amountBN.isFinite() || !balanceBN.isFinite() || balanceBN.lt(0)) {
    return undefined;
  }
  const missing = amountBN.minus(balanceBN);
  if (!missing.gt(0)) return undefined;
  return missing
    .times(STOCK_FUNDING_AMOUNT_BUFFER)
    .decimalPlaces(2, BigNumber.ROUND_UP)
    .toFixed();
}

// The requested amount, held to what the funding source actually has.
export function resolveSwapStockFundingPrefill({
  amount,
  sourceBalance,
}: {
  amount?: string;
  sourceBalance?: string;
}) {
  const amountBN = new BigNumber(amount ?? '');
  if (!amountBN.isFinite() || !amountBN.gt(0)) return undefined;
  const balanceBN = new BigNumber(sourceBalance ?? '');
  if (balanceBN.isFinite() && balanceBN.gt(0) && balanceBN.lt(amountBN)) {
    return balanceBN.toFixed();
  }
  return amountBN.toFixed();
}

// What the deposit page needs to offer a swap into the pay token: only a
// stock buy paid with a stable coin, from an account the funding lookup can
// scan. Anything else opens the deposit page as it always was.
export function buildSwapStockTopUpRequest({
  account,
  swapType,
  payToken,
  buyToken,
  amount,
  balance,
}: {
  account: ISwapStockFundingAccount;
  swapType?: ESwapTabSwitchType;
  payToken?: ISwapToken;
  buyToken?: ISwapToken;
  amount?: string;
  balance?: string;
}): IReceiveStockTopUpParams | undefined {
  if (
    swapType !== ESwapTabSwitchType.STOCK ||
    !payToken ||
    payToken.isStock ||
    payToken.isNative ||
    !buyToken?.isStock ||
    !isStockPayTokenSymbol(payToken.symbol) ||
    !account.accountKey ||
    (!account.indexedAccountId && !account.otherWalletTypeAccountId)
  ) {
    return undefined;
  }
  const fromAmount = buildSwapStockFundingAmount({ amount, balance });
  return {
    stockFunding: account,
    payToken,
    ...(fromAmount ? { fromAmount } : {}),
  };
}

// Route for the cross-chain swap the deposit page offers: To is the pay token
// to top up, From is the source the page already found, and the Stocks and
// Pro tabs stay out of a swap that has one job.
export function buildSwapStockTopUpRoute({
  request,
  fromToken,
  onSwapBroadcast,
}: {
  request: IReceiveStockTopUpParams;
  fromToken: ISwapToken;
  onSwapBroadcast?: () => void;
}) {
  return [
    EModalRoutes.SwapModal,
    {
      screen: EModalSwapRoutes.SwapStockFunding,
      params: {
        stockFunding: request.stockFunding,
        stockFundingFromToken: fromToken,
        importAccountKey: request.stockFunding.accountKey || undefined,
        importToToken: request.payToken,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.MARKET,
        clearInputAmounts: true,
        hideStockAndProTabs: true,
        closeModalAfterSwapBroadcast: true,
        ...(request.fromAmount ? { fromAmount: request.fromAmount } : {}),
        ...(onSwapBroadcast ? { onSwapBroadcast } : {}),
      },
    },
  ] as const;
}
