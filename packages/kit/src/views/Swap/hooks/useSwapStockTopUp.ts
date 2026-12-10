import { useCallback, useEffect } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  swapActiveSelectedFromTokenBalanceAtom,
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapToAnotherAccountAddressAtom,
  swapTypeSwitchAtom,
  useSwapContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  ISwapInitParams,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';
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
 * For the swap a stock buy's deposit page opens: whether the form still swaps
 * into the pay token it was opened for, to the account that buys. The token
 * selectors, the flip, a history order and a custom recipient can all change
 * that, and then a broadcast is an ordinary trade, not the top-up the opener
 * is waiting for.
 *
 * Takes the params the swap was opened with: a history replay brings its own
 * tokens and must not redefine the target.
 */
export function useSwapStockTopUpTargetCheck(params?: ISwapInitParams) {
  const { store } = useSwapContextData();
  const isTopUp = Boolean(params?.stockFundingTopUp);
  const target = params?.importToToken;
  return useCallback(() => {
    if (!isTopUp) return true;
    if (!store || !target) return false;
    // The funding swap starts with the recipient switch off; an address picked
    // since may send the pay token to another wallet.
    const recipient = store.get(swapToAnotherAccountAddressAtom());
    if (recipient.address && recipient.enabled !== false) return false;
    return (
      // A source on another network puts the form on Bridge.
      [ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE].includes(
        store.get(swapTypeSwitchAtom()),
      ) &&
      equalTokenNoCaseSensitive({
        token1: store.get(swapSelectToTokenAtom()),
        token2: target,
      })
    );
  }, [isTopUp, store, target]);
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
