import { useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useSelectedAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import {
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapStockFundingSourceLoadingAtom,
  swapTypeSwitchAtom,
  useSwapActions,
  useSwapContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapInitParams } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount } from '../utils/swapColdStartTokenCacheUtils';
import { resolveSwapStockFundingPrefill } from '../utils/swapStockFundingEntryUtils';

import { useSwapTokenRiskCheck } from './useSwapTokenRiskCheck';

// The pay side waits this long at most for the source. After that the user
// picks one, and an answer that comes later is dropped rather than filled in
// under them.
const SOURCE_LOADING_MAX_MS = 10_000;

export function useSwapStockFunding(params?: ISwapInitParams) {
  const {
    stockFunding,
    stockFundingTopUp,
    stockFundingBuyToken,
    importToToken,
    fromAmount,
  } = params ?? {};
  const { store } = useSwapContextData();
  const { getSelectedAccount } = useAccountSelectorActions().current;
  const { selectFromToken } = useSwapActions().current;
  const checkRiskToken = useSwapTokenRiskCheck();
  const fromSelectionChanged = useRef(false);
  // Seeded while rendering, like the store's other first-frame state: the
  // pay side reads it on its first frame, before any effect has run.
  const sourceLoadingSeeded = useRef(false);
  if (stockFunding && importToToken && store && !sourceLoadingSeeded.current) {
    sourceLoadingSeeded.current = true;
    store.set(swapStockFundingSourceLoadingAtom(), true);
  }
  // The source belongs to the account the opener named. While another one is
  // selected nothing is looked up; selecting it again looks it up again.
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const selectedAccountKey =
    buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
      selectedAccount,
    );
  const accountSwitched =
    Boolean(stockFunding) &&
    selectedAccountKey !== undefined &&
    selectedAccountKey !== stockFunding?.accountKey;

  // Once From changes, on this account or while another one is selected, it
  // is the user's and is never filled in.
  useEffect(() => {
    if (!stockFunding || !importToToken || !store) return;
    return store.sub(swapSelectFromTokenAtom(), () => {
      fromSelectionChanged.current = true;
      store.set(swapStockFundingSourceLoadingAtom(), false);
    });
  }, [stockFunding, importToToken, store]);

  useEffect(() => {
    if (!stockFunding || !importToToken || !store) return;
    const setSourceLoading = (loading: boolean) =>
      store.set(swapStockFundingSourceLoadingAtom(), loading);
    if (accountSwitched) {
      setSourceLoading(false);
      return;
    }
    let cancelled = false;
    // Set synchronously: the token selector preload, an effect later in the
    // same commit, reads it to stay out of this lookup's way.
    setSourceLoading(!fromSelectionChanged.current);
    let timedOut = false;
    const loadingTimer = setTimeout(() => {
      timedOut = true;
      setSourceLoading(false);
    }, SOURCE_LOADING_MAX_MS);
    void (async () => {
      const { serviceSwap } = backgroundApiProxy;
      const token = stockFundingTopUp
        ? await serviceSwap.getStockTopUpSourceToken({
            stockFunding,
            toToken: importToToken,
            neededUsd: fromAmount,
            buyToken: stockFundingBuyToken,
          })
        : await serviceSwap.getStockFundingFromToken({
            stockFunding,
            toToken: importToToken,
          });
      if (!token || (await checkRiskToken(token))) return;
      // Resolves with no reserve when the network's config cannot be read.
      const reserveGas = token.isNative
        ? (
            await serviceSwap.fetchSwapNativeTokenConfig({
              networkId: token.networkId,
            })
          ).reserveGas
        : undefined;
      if (
        cancelled ||
        timedOut ||
        fromSelectionChanged.current ||
        store.get(swapSelectFromTokenAtom()) ||
        store.get(swapTypeSwitchAtom()) !== ESwapTabSwitchType.SWAP ||
        !equalTokenNoCaseSensitive({
          token1: store.get(swapSelectToTokenAtom()),
          token2: importToToken,
        }) ||
        buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount(
          getSelectedAccount({ num: 0 }),
        ) !== stockFunding.accountKey
      ) {
        return;
      }
      // Keep the explicitly imported destination while selecting the source.
      await selectFromToken(token, true);
      // The amount the opener asked for, held to what the source has.
      // Anything typed while the source loaded wins.
      const prefill = resolveSwapStockFundingPrefill({
        amount: fromAmount,
        sourceBalance: token.balanceParsed,
        ...(token.isNative
          ? {
              native: {
                price: token.price,
                decimals: token.decimals,
                reserveGas,
              },
            }
          : {}),
      });
      if (
        prefill &&
        !cancelled &&
        !store.get(swapFromTokenAmountAtom()).value &&
        equalTokenNoCaseSensitive({
          token1: store.get(swapSelectFromTokenAtom()),
          token2: token,
        })
      ) {
        store.set(swapFromTokenAmountAtom(), { value: prefill, isInput: true });
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(loadingTimer);
        // A cancelled run was already cleared, and a newer run may own it now.
        if (!cancelled) setSourceLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(loadingTimer);
      setSourceLoading(false);
    };
  }, [
    stockFunding,
    stockFundingTopUp,
    stockFundingBuyToken,
    importToToken,
    fromAmount,
    accountSwitched,
    store,
    getSelectedAccount,
    selectFromToken,
    checkRiskToken,
  ]);
}
