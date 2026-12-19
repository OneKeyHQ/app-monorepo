import BigNumber from 'bignumber.js';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import {
  getStockFundingStablecoinFamily,
  isStockPayTokenSymbol,
} from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import { isValidTokenDecimals } from '@onekeyhq/shared/src/utils/swapTwapUtils';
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

export type ISwapStockFundingAccount = NonNullable<
  ISwapInitParams['stockFunding']
>;

export function hasStockFundingAccount(account: ISwapStockFundingAccount) {
  return Boolean(
    account.accountKey &&
    (account.indexedAccountId || account.otherWalletTypeAccountId),
  );
}

// Bridging takes a fee out of what arrives. Asking for exactly the missing
// amount would land a few cents short of the order the user typed.
const STOCK_FUNDING_AMOUNT_BUFFER = 1.02;

// What a stock buy still needs on top of the pay balance, with room for the
// bridge fee. Undefined when no amount is typed, the balance has not loaded,
// or the balance already covers it: the funding flow then starts empty.
export function buildSwapStockFundingAmount({
  amount,
  balance,
  usdPrice = '1',
}: {
  amount?: string;
  balance?: string;
  usdPrice?: string;
}) {
  if (!amount || !balance) return undefined;
  const balanceBN = new BigNumber(balance);
  const missing = new BigNumber(amount).minus(balanceBN);
  if (balanceBN.lt(0) || !missing.gt(0)) return undefined;
  const usd = missing.times(usdPrice);
  if (!usd.isFinite() || !usd.gt(0)) return undefined;
  return usd
    .times(STOCK_FUNDING_AMOUNT_BUFFER)
    .decimalPlaces(2, BigNumber.ROUND_UP)
    .toFixed();
}

// A native amount longer than this reads as noise in the From field.
const STOCK_FUNDING_NATIVE_PREFILL_DECIMALS = 6;

// Divide in whole source units to avoid rounding an intermediate token amount.
const WholeSourceUnits = BigNumber.clone({
  DECIMAL_PLACES: 0,
  ROUNDING_MODE: BigNumber.ROUND_UP,
});

function getFundingUsdPrice(
  token: Pick<ISwapToken, 'isNative' | 'symbol'>,
  price?: string,
) {
  const value = new BigNumber(price ?? '');
  if (value.isFinite() && value.gt(0)) return price;
  return !token.isNative && getStockFundingStablecoinFamily(token.symbol)
    ? '1'
    : undefined;
}

// TWAP requests and native sources are valued in USD. Stock entries with a
// non-native source already request its amount in token units.
export function resolveSwapStockFundingPrefill({
  amount,
  sourceBalance,
  pricedSource,
  reserveGas,
}: {
  amount?: string;
  sourceBalance?: string;
  pricedSource?: Pick<ISwapToken, 'price' | 'decimals' | 'isNative' | 'symbol'>;
  reserveGas?: number;
}) {
  const amountBN = new BigNumber(amount ?? '');
  if (!amountBN.isFinite() || !amountBN.gt(0)) return undefined;
  const balanceBN = new BigNumber(sourceBalance ?? '');
  if (!pricedSource) {
    if (balanceBN.isFinite() && balanceBN.gt(0) && balanceBN.lt(amountBN)) {
      return balanceBN.toFixed();
    }
    return amountBN.toFixed();
  }
  const { isNative } = pricedSource;
  if (!isValidTokenDecimals(pricedSource.decimals)) return undefined;
  const price = getFundingUsdPrice(pricedSource, pricedSource.price);
  if (!price || !balanceBN.isFinite()) {
    return undefined;
  }
  const decimals = isNative
    ? Math.min(pricedSource.decimals, STOCK_FUNDING_NATIVE_PREFILL_DECIMALS)
    : pricedSource.decimals;
  const maxAmount = isNative
    ? resolveSwapMaxAmountWithGasReserve({
        balance: balanceBN,
        reserveGas,
        decimals,
      }).maxAmount
    : balanceBN.decimalPlaces(decimals, BigNumber.ROUND_DOWN);
  // Nothing spendable: the swap's own insufficient balance state says so.
  if (!maxAmount.gt(0)) return undefined;
  const units = new WholeSourceUnits(amountBN).shiftedBy(decimals).div(price);
  return BigNumber.min(units.shiftedBy(-decimals), maxAmount).toFixed();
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
    !hasStockFundingAccount(account)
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
  if (payToken.isNative || !hasStockFundingAccount(account)) {
    return undefined;
  }
  const fromAmount = buildSwapStockFundingAmount({
    amount: deficit,
    balance: pendingAmount ?? '0',
    usdPrice: getFundingUsdPrice(payToken, payTokenUsdPrice) ?? '',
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
  toAddress,
  recipient,
}: {
  params?: ISwapInitParams;
  swapType: ESwapTabSwitchType;
  toToken?: ISwapToken;
  toAddress?: string;
  recipient: { enabled?: boolean; address?: string };
}) {
  if (!params?.stockFundingTopUp) return true;
  if (!params.importToToken) return false;
  const target = params.stockFunding?.twapTarget;
  if (target && !equalsIgnoreCase(toAddress, target.address)) return false;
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
