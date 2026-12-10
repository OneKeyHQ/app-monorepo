import BigNumber from 'bignumber.js';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import type { ISwapStockFundingAccount } from './swapStockFundedNetworks';

// Bridging takes a fee out of what arrives. Asking for exactly the missing
// amount would land a few cents short of the order the user typed.
const STOCK_FUNDING_AMOUNT_BUFFER = 1.01;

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

// Route for the cross-chain funding swap: To is the pay token to top up, From
// is filled in by the modal from the account's other-chain stable coins.
export function buildSwapStockFundingRoute({
  account,
  token,
  fromAmount,
  closeModalAfterSwapBroadcast,
}: {
  account: ISwapStockFundingAccount;
  token: ISwapToken;
  fromAmount?: string;
  closeModalAfterSwapBroadcast?: boolean;
}) {
  return [
    EModalRoutes.SwapModal,
    {
      screen: EModalSwapRoutes.SwapStockFunding,
      params: {
        stockFunding: account,
        importAccountKey: account.accountKey || undefined,
        importToToken: token,
        swapTabSwitchType: ESwapTabSwitchType.SWAP,
        swapSource: ESwapSource.MARKET,
        clearInputAmounts: true,
        ...(fromAmount ? { fromAmount } : {}),
        ...(closeModalAfterSwapBroadcast
          ? { closeModalAfterSwapBroadcast }
          : {}),
      },
    },
  ] as const;
}
