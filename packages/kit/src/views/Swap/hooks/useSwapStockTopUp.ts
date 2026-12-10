import { useCallback, useEffect } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  swapActiveSelectedFromTokenBalanceAtom,
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapTypeSwitchAtom,
  useSwapContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { buildSwapStockTopUpRequest } from '../utils/swapStockFundingEntryUtils';

import { getTokenIdentityKey } from './swapStockChannelUtils';
import { useSwapStockFundingAccount } from './useSwapStockFundedNetworks';

// The background keeps a holdings scan for 60 seconds. Asking again a little
// sooner keeps it warm for as long as the top-up is on offer.
const STOCK_TOP_UP_SOURCE_REFRESH_MS = 50 * 1000;

/**
 * For the deposit entries of a stock buy (useSwapDepositEntryPress): answers,
 * at press time, what the deposit page needs to also offer a swap into the
 * pay token. The form is read from the store when asked, so the entries that
 * hold this do not re-render on every keystroke.
 */
export function useSwapStockTopUpRequest() {
  const { store } = useSwapContextData();
  const account = useSwapStockFundingAccount();
  return useCallback((): IReceiveStockTopUpParams | undefined => {
    if (!store) return undefined;
    return buildSwapStockTopUpRequest({
      account,
      swapType: store.get(swapTypeSwitchAtom()),
      payToken: store.get(swapSelectFromTokenAtom()),
      buyToken: store.get(swapSelectToTokenAtom()),
      amount: store.get(swapFromTokenAmountAtom()).value,
      balance: store.get(swapActiveSelectedFromTokenBalanceAtom()),
    });
  }, [account, store]);
}

/**
 * Finding where a top-up can come from scans the account's holdings on every
 * network, which takes seconds cold. Asking while the button already reads
 * "top up" lets the deposit page show its swap option as soon as it opens.
 */
export function useSwapStockTopUpSourcePrewarm({
  enabled,
  payToken,
}: {
  enabled: boolean;
  payToken?: ISwapToken;
}) {
  const account = useSwapStockFundingAccount();
  const payTokenKey = getTokenIdentityKey(payToken);
  useEffect(() => {
    if (
      !enabled ||
      !payToken ||
      !account.accountKey ||
      (!account.indexedAccountId && !account.otherWalletTypeAccountId)
    ) {
      return;
    }
    const ask = () => {
      void backgroundApiProxy.serviceSwap
        .getStockFundingFromToken({
          stockFunding: account,
          toToken: payToken,
          largestFirst: true,
        })
        .catch(() => undefined);
    };
    ask();
    const timer = setInterval(ask, STOCK_TOP_UP_SOURCE_REFRESH_MS);
    return () => clearInterval(timer);
    // payToken is tracked through its identity key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, enabled, payTokenKey]);
}
