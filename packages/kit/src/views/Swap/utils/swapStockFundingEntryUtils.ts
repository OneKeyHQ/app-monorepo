import BigNumber from 'bignumber.js';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import { isStockPayTokenSymbol } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  ISwapInitParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { resolveSwapMaxAmountWithGasReserve } from './swapAmountUtils';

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

// A native amount longer than this reads as noise in the From field.
const STOCK_FUNDING_NATIVE_PREFILL_DECIMALS = 6;

// The requested amount, held to what the funding source actually has. It is
// asked for in the pay token, a stable coin: another stable coin fills it one
// for one, a native token at its price and never into what it keeps for fees.
export function resolveSwapStockFundingPrefill({
  amount,
  sourceBalance,
  native,
}: {
  amount?: string;
  sourceBalance?: string;
  native?: { price?: string; decimals: number; reserveGas?: number };
}) {
  const amountBN = new BigNumber(amount ?? '');
  if (!amountBN.isFinite() || !amountBN.gt(0)) return undefined;
  const balanceBN = new BigNumber(sourceBalance ?? '');
  if (!native) {
    if (balanceBN.isFinite() && balanceBN.gt(0) && balanceBN.lt(amountBN)) {
      return balanceBN.toFixed();
    }
    return amountBN.toFixed();
  }
  const price = new BigNumber(native.price ?? '');
  if (!price.isFinite() || !price.gt(0) || !balanceBN.isFinite()) {
    return undefined;
  }
  const decimals = Math.min(
    native.decimals,
    STOCK_FUNDING_NATIVE_PREFILL_DECIMALS,
  );
  const { maxAmount } = resolveSwapMaxAmountWithGasReserve({
    balance: balanceBN,
    reserveGas: native.reserveGas,
    decimals,
  });
  // Nothing spendable: the swap's own insufficient balance state says so.
  if (!maxAmount.gt(0)) return undefined;
  return BigNumber.min(
    amountBN.div(price).decimalPlaces(decimals, BigNumber.ROUND_UP),
    maxAmount,
  ).toFixed();
}

// What the deposit page needs to offer a swap into the pay token: only a
// stock buy paid with a stable coin, from an account the funding lookup can
// scan. Anything else opens the plain deposit page.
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

// The same offer for a TWAP order short of the token it sells. Whatever that
// token is, the swap never starts from what the order buys, so topping up does
// not sell back what is being bought.
export function buildSwapTwapTopUpRequest({
  account,
  payToken,
  buyToken,
  deficit,
  pendingAmount,
  payTokenUsdPrice,
}: {
  account: ISwapStockFundingAccount;
  payToken: ISwapToken;
  buyToken: ISwapToken;
  // The order shortfall uses confirmed funds. Pending transfers only reduce the prefill.
  deficit?: string;
  pendingAmount?: string;
  payTokenUsdPrice?: string;
}): IReceiveStockTopUpParams | undefined {
  if (
    payToken.isNative ||
    !account.accountKey ||
    (!account.indexedAccountId && !account.otherWalletTypeAccountId)
  ) {
    return undefined;
  }
  // The swap asks for the shortfall in dollars. A stable coin whose price has
  // not loaded yet is still worth about a dollar.
  const price =
    payTokenUsdPrice ??
    (isStockPayTokenSymbol(payToken.symbol) ? '1' : undefined);
  const fromAmount = buildSwapStockFundingAmount({
    amount: new BigNumber(deficit ?? '').times(price ?? '').toFixed(),
    balance: new BigNumber(pendingAmount ?? '0').times(price ?? '').toFixed(),
  });
  return {
    stockFunding: account,
    payToken,
    buyToken,
    ...(fromAmount ? { fromAmount } : {}),
  };
}

// For the swap a stock buy's deposit page opens: whether the form still swaps
// into the pay token it was opened for, to the account that buys. The token
// selectors, the flip, a history order and a custom recipient can all change
// that, and then a broadcast is an ordinary trade, not the top-up the opener
// is waiting for.
//
// `params` are the ones the swap was opened with: a history replay brings its
// own tokens and must not redefine the target.
export function isSwapStockTopUpOnTarget({
  params,
  swapType,
  toToken,
  recipient,
}: {
  params?: ISwapInitParams;
  swapType: ESwapTabSwitchType;
  toToken?: ISwapToken;
  recipient: { enabled?: boolean; address?: string };
}) {
  if (!params?.stockFundingTopUp) return true;
  if (!params.importToToken) return false;
  // The funding swap starts with the recipient switch off; an address picked
  // since may send the pay token to another wallet.
  if (recipient.address && recipient.enabled !== false) return false;
  return (
    // A source on another network puts the form on Bridge.
    [ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE].includes(swapType) &&
    equalTokenNoCaseSensitive({
      token1: toToken,
      token2: params.importToToken,
    })
  );
}

// Route for the swap the deposit page offers: To is the pay token to top up,
// From is found by the swap itself in the top-up source order, and the
// Stocks and Pro tabs stay out of a swap that has one job.
export function buildSwapStockTopUpRoute({
  request,
  onSwapBroadcast,
}: {
  request: IReceiveStockTopUpParams;
  onSwapBroadcast?: () => void;
}) {
  return [
    EModalRoutes.SwapModal,
    {
      screen: EModalSwapRoutes.SwapStockFunding,
      params: {
        stockFunding: request.stockFunding,
        stockFundingTopUp: true,
        stockFundingBuyToken: request.buyToken,
        importAccountKey: request.stockFunding.accountKey,
        importToToken: request.payToken,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.MARKET,
        clearInputAmounts: true,
        swapBridgeOnly: true,
        closeModalAfterSwapBroadcast: true,
        fromAmount: request.fromAmount,
        onSwapBroadcast,
      },
    },
  ] as const;
}
