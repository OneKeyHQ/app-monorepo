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

import { hasStockFundingAccount } from '../utils/swapStockFundedNetworks';
import { buildSwapStockTopUpRequest } from '../utils/swapStockFundingEntryUtils';

import { getTokenIdentityKey } from './swapStockChannelUtils';
import { useSwapStockFundingAccount } from './useSwapStockFundedNetworks';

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
 * network, which takes seconds cold. Asking once the button reads "top up"
 * gives the swap behind the deposit page a head start; the deposit page asks
 * again when it opens.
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
    if (!enabled || !payToken || !hasStockFundingAccount(account)) return;
    void backgroundApiProxy.serviceSwap
      .getStockTopUpSourceToken({ stockFunding: account, toToken: payToken })
      .catch(() => undefined);
    // payToken is tracked through its identity key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, enabled, payTokenKey]);
}
