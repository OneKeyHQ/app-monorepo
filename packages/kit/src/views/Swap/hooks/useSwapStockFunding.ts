import { useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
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

export function useSwapStockFunding(params?: ISwapInitParams) {
  const { stockFunding, stockFundingTopUp, importToToken, fromAmount } =
    params ?? {};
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

  useEffect(() => {
    if (!stockFunding || !importToToken || !store) return;
    let cancelled = false;
    const setSourceLoading = (loading: boolean) =>
      store.set(swapStockFundingSourceLoadingAtom(), loading);
    // Set synchronously: the token selector preload, an effect later in the
    // same commit, reads it to stay out of this lookup's way.
    setSourceLoading(!fromSelectionChanged.current);
    const unsubscribe = store.sub(swapSelectFromTokenAtom(), () => {
      fromSelectionChanged.current = true;
      setSourceLoading(false);
    });
    void (async () => {
      const { serviceSwap } = backgroundApiProxy;
      const token = stockFundingTopUp
        ? await serviceSwap.getStockTopUpSourceToken({
            stockFunding,
            toToken: importToToken,
            neededUsd: fromAmount,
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
        // A cancelled run was already cleared, and a newer run may own it now.
        if (!cancelled) setSourceLoading(false);
      });
    return () => {
      cancelled = true;
      unsubscribe();
      setSourceLoading(false);
    };
  }, [
    stockFunding,
    stockFundingTopUp,
    importToToken,
    fromAmount,
    store,
    getSelectedAccount,
    selectFromToken,
    checkRiskToken,
  ]);
}
