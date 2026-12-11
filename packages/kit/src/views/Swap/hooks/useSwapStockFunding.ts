import { useEffect, useRef } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import {
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapTypeSwitchAtom,
  useSwapActions,
  useSwapContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapInitParams } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { buildSwapSelectedTokensColdStartAccountKeyFromSelectedAccount } from '../utils/swapColdStartTokenCacheUtils';

import { useSwapTokenRiskCheck } from './useSwapTokenRiskCheck';

export function useSwapStockFunding(params?: ISwapInitParams) {
  const { stockFunding, importToToken } = params ?? {};
  const { store } = useSwapContextData();
  const { getSelectedAccount } = useAccountSelectorActions().current;
  const { selectFromToken } = useSwapActions().current;
  const checkRiskToken = useSwapTokenRiskCheck();
  const fromSelectionChanged = useRef(false);

  useEffect(() => {
    if (!stockFunding || !importToToken || !store) return;
    let cancelled = false;
    const unsubscribe = store.sub(swapSelectFromTokenAtom(), () => {
      fromSelectionChanged.current = true;
    });
    void (async () => {
      const token =
        await backgroundApiProxy.serviceSwap.getStockFundingFromToken({
          stockFunding,
          toToken: importToToken,
        });
      if (!token || (await checkRiskToken(token))) return;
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
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [
    stockFunding,
    importToToken,
    store,
    getSelectedAccount,
    selectFromToken,
    checkRiskToken,
  ]);
}
