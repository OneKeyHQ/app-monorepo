import { useCallback, useRef } from 'react';

import { isEqual } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ContextJotaiActionsBase } from '@onekeyhq/kit/src/states/jotai/utils/ContextJotaiActionsBase';
import { memoFn } from '@onekeyhq/shared/src/utils/cacheUtils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type {
  EAvailableAssetsTypeEnum,
  IEarnPermitCache,
  IEarnPermitCacheKey,
} from '@onekeyhq/shared/types/earn';
import type {
  IAvailableAsset,
  IEarnAccountTokenResponse,
  IEarnAtomData,
  IRecommendAsset,
} from '@onekeyhq/shared/types/staking';

import {
  contextAtomMethod,
  earnAssetRequestsAtom,
  earnAtom,
  earnLoadingStatesAtom,
  earnPermitCacheAtom,
} from './atoms';

export const homeResettingFlags: Record<string, number> = {};

class ContextJotaiActionsEarn extends ContextJotaiActionsBase {
  syncToDb = contextAtomMethod((get, set, payload: IEarnAtomData) => {
    const atom = earnAtom();
    if (!get(atom).isMounted) {
      return;
    }
    const data = {
      ...get(atom),
      ...payload,
    };
    void this.syncToJotai.call(set, data);
    void backgroundApiProxy.simpleDb.earn.setRawData(data);
  });

  syncToJotai = contextAtomMethod((get, set, payload: IEarnAtomData) => {
    const atom = earnAtom();
    if (!get(atom).isMounted) {
      return;
    }
    set(atom, payload);
  });

  getAvailableAssetsByType = contextAtomMethod(
    (get, set, type: EAvailableAssetsTypeEnum) => {
      const { availableAssetsByType } = get(earnAtom());
      return availableAssetsByType?.[type] || [];
    },
  );

  updateAvailableAssetsByType = contextAtomMethod(
    (
      get,
      set,
      type: EAvailableAssetsTypeEnum,
      availableAssets: IAvailableAsset[],
    ) => {
      const earnData = get(earnAtom());
      // A refetch usually answers with the list already stored. Writing it
      // again would hand every reader of the atom a new object and re-render
      // the Earn pages, and save the same data
      if (isEqual(earnData.availableAssetsByType?.[type], availableAssets)) {
        return;
      }
      this.syncToDb.call(set, {
        availableAssetsByType: {
          ...earnData.availableAssetsByType,
          [type]: availableAssets,
        },
      });
    },
  );

  readDesktopAssetCategory = contextAtomMethod(
    (
      get,
      set,
      type: EAvailableAssetsTypeEnum,
      mode: 'initial' | 'refresh' | 'retry',
    ) => {
      const data = get(earnAtom());
      const requests = earnAssetRequestsAtom();
      const old = get(requests)[type];
      if (old?.pending) return old.pending;
      const firstRead = data.availableAssetsByType?.[type] === undefined;
      if (
        !data.isMounted ||
        (mode === 'initial' && old && (old.failed || !firstRead)) ||
        (mode === 'retry' && !old?.failed)
      ) {
        return Promise.resolve();
      }
      const loadingKey = `availableAssets-${type}`;
      const pending = Promise.resolve().then(async () => {
        let assets: IAvailableAsset[];
        try {
          assets = await backgroundApiProxy.serviceStaking.getAvailableAssets({
            type,
          });
        } catch {
          set(requests, { ...get(requests), [type]: { failed: true } });
          if (firstRead) this.setLoadingState.call(set, loadingKey, false);
          return;
        }
        this.updateAvailableAssetsByType.call(set, type, assets);
        set(requests, { ...get(requests), [type]: { failed: false } });
        if (firstRead) this.setLoadingState.call(set, loadingKey, false);
      });
      set(requests, {
        ...get(requests),
        [type]: { pending, failed: old?.failed ?? false },
      });
      if (firstRead) this.setLoadingState.call(set, loadingKey, true);
      return pending;
    },
  );

  getEarnAccount = contextAtomMethod((get, set, key: string) => {
    const { earnAccount } = get(earnAtom());
    return earnAccount?.[key];
  });

  updateEarnAccounts = contextAtomMethod(
    (
      get,
      set,
      {
        key,
        earnAccount,
      }: {
        key: string;
        earnAccount: IEarnAccountTokenResponse;
      },
    ) => {
      const earnData = get(earnAtom());
      this.syncToDb.call(set, {
        earnAccount: {
          ...earnData.earnAccount,
          [key]: earnAccount,
        },
      });
    },
  );

  getPermitCache = contextAtomMethod(
    (get, set, keyPayload: IEarnPermitCacheKey) => {
      // EtherFi uses token-level EIP-2612 nonces, which can change in another
      // flow even when this amount and spender are unchanged.
      if (
        earnUtils.isEtherFiProvider({ providerName: keyPayload.providerName })
      ) {
        return null;
      }
      const permitCaches = get(earnPermitCacheAtom());
      const key = earnUtils.getEarnPermitCacheKey(keyPayload);

      const cache = permitCaches[key];
      if (!cache) {
        return null;
      }

      const now = Date.now();
      if (now < cache.expiredAt) {
        return cache;
      }

      // Remove expired cache
      set(earnPermitCacheAtom(), (prev) => {
        const newCache = { ...prev };
        delete newCache[key];
        return newCache;
      });
      return null;
    },
  );

  updatePermitCache = contextAtomMethod((_, set, payload: IEarnPermitCache) => {
    if (earnUtils.isEtherFiProvider({ providerName: payload.providerName })) {
      return;
    }
    const key = earnUtils.getEarnPermitCacheKey(payload);
    set(earnPermitCacheAtom(), (prev: Record<string, IEarnPermitCache>) => ({
      ...prev,
      [key]: payload,
    }));
  });

  removePermitCache = contextAtomMethod(
    (
      _,
      set,
      keyPayload: IEarnPermitCacheKey & {
        expectedSignature?: string;
        expectedAccountAddress?: string;
      },
    ) => {
      const key = earnUtils.getEarnPermitCacheKey(keyPayload);
      set(earnPermitCacheAtom(), (prev: Record<string, IEarnPermitCache>) => {
        const current = prev[key];
        if (
          keyPayload.expectedSignature !== undefined &&
          current?.signature !== keyPayload.expectedSignature
        )
          return prev;
        if (keyPayload.expectedAccountAddress !== undefined) {
          if (!current?.accountAddress) return prev;
          const same = networkUtils.isEvmNetwork({
            networkId: keyPayload.networkId,
          })
            ? current.accountAddress.toLowerCase() ===
              keyPayload.expectedAccountAddress.toLowerCase()
            : current.accountAddress === keyPayload.expectedAccountAddress;
          if (!same) return prev;
        }
        const newCache = { ...prev };
        delete newCache[key];
        return newCache;
      });
    },
  );

  resetEarnCacheData = contextAtomMethod((_, set) => {
    this.syncToDb.call(set, {
      availableAssetsByType: {},
      earnAccount: {},
    });
  });

  triggerRefresh = contextAtomMethod((get, set) => {
    const earnData = get(earnAtom());
    this.syncToDb.call(set, {
      refreshTrigger: Number(earnData.refreshTrigger || 0) + 1,
    });
  });

  setLoadingState = contextAtomMethod(
    (get, set, key: string, isLoading: boolean) => {
      const loadingStates = get(earnLoadingStatesAtom());
      set(earnLoadingStatesAtom(), {
        ...loadingStates,
        [key]: isLoading,
      });
    },
  );

  getLoadingState = contextAtomMethod((get, set, key: string) => {
    const loadingStates = get(earnLoadingStatesAtom());
    return loadingStates[key] || false;
  });

  isDataIncomplete = contextAtomMethod((get, set, key: string) => {
    const loadingStates = get(earnLoadingStatesAtom());
    return loadingStates[key] || false;
  });

  getRecommendedTokens = contextAtomMethod((get, _set) => {
    const { recommendedTokens } = get(earnAtom());
    return recommendedTokens || [];
  });

  updateRecommendedTokens = contextAtomMethod(
    (get, set, tokens: IRecommendAsset[], scope: string) => {
      this.syncToDb.call(set, {
        recommendedTokens: tokens,
        recommendedTokensScope: scope,
      });
    },
  );
}

const createActions = memoFn(() => new ContextJotaiActionsEarn());

export function useEarnActions() {
  const actions = createActions();
  const getAvailableAssetsByType = actions.getAvailableAssetsByType.use();
  const readDesktopAssetCategory = actions.readDesktopAssetCategory.use();
  const updateAvailableAssetsByType = actions.updateAvailableAssetsByType.use();
  const updateEarnAccounts = actions.updateEarnAccounts.use();
  const getEarnAccount = actions.getEarnAccount.use();
  const getPermitCache = actions.getPermitCache.use();
  const updatePermitCache = actions.updatePermitCache.use();
  const removePermitCache = actions.removePermitCache.use();
  const triggerRefresh = actions.triggerRefresh.use();
  const setLoadingState = actions.setLoadingState.use();
  const getLoadingState = actions.getLoadingState.use();
  const isDataIncomplete = actions.isDataIncomplete.use();

  const buildEarnAccountsKey = useCallback(
    (params: {
      accountId?: string;
      indexAccountId?: string;
      networkId: string;
    }) => earnUtils.buildEarnAccountKey(params),
    [],
  );

  const getRecommendedTokens = actions.getRecommendedTokens.use();
  const updateRecommendedTokens = actions.updateRecommendedTokens.use();

  return useRef({
    getAvailableAssetsByType,
    readDesktopAssetCategory,
    updateAvailableAssetsByType,
    buildEarnAccountsKey,
    updateEarnAccounts,
    getEarnAccount,
    getPermitCache,
    updatePermitCache,
    removePermitCache,
    triggerRefresh,
    setLoadingState,
    getLoadingState,
    isDataIncomplete,
    getRecommendedTokens,
    updateRecommendedTokens,
  });
}
