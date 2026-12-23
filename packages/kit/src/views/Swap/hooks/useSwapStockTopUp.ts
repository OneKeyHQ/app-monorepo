import { useCallback, useEffect } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  swapActiveSelectedFromTokenBalanceAtom,
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapTypeSwitchAtom,
  useSwapContextData,
  useSwapSelectToTokenAtom,
  useSwapToAnotherAccountAddressAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import type {
  ISwapInitParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';
import { hasStockFundingAccount } from '../utils/swapStockFundedNetworks';
import {
  buildSwapStockTopUpRequest,
  isSwapStockTopUpOnTarget,
} from '../utils/swapStockFundingEntryUtils';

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
    // A buy made inside the funding swap shares that swap's form: a top-up
    // from there would open the same swap over the buy it is meant to fund.
    if (
      store ===
      jotaiContextStore.getStore({
        storeName: EJotaiContextStoreNames.swapStockFunding,
      })
    ) {
      return undefined;
    }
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
 * Whether the swap a stock buy's deposit page opened is still that top-up
 * (isSwapStockTopUpOnTarget), judged while the form is shown. A successful
 * trade clears the form, recipient switch included, before its broadcast is
 * reported, so reading the form then would be too late: the caller closes
 * over this value, and the review captures that closure when it is confirmed.
 */
export function useSwapStockTopUpOnTarget(
  params?: ISwapInitParams,
  toAddress?: string,
) {
  const [swapType] = useSwapTypeSwitchAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [recipient] = useSwapToAnotherAccountAddressAtom();
  return isSwapStockTopUpOnTarget({
    params,
    swapType,
    toToken,
    toAddress,
    recipient,
  });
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
