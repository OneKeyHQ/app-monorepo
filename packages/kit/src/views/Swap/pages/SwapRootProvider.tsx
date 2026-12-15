import { memo, useEffect, useMemo, useRef } from 'react';

import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  ProviderJotaiContextSwap,
  useSwapDefaultConfigStatusAtom,
  useSwapFromTokenAmountAtom,
  useSwapInitialSelectedTokensSyncedAtom,
  useSwapNetworkConfigStatusAtom,
  useSwapNetworksAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedTokensColdStartContextAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap/atoms';
import { getSwapTokenSelectorStore } from '../../../states/jotai/contexts/swap/tokenSelectorData';
import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';
import { useJotaiContextRootStore } from '../../../states/jotai/utils/useJotaiContextRootStore';
import {
  SWAP_COLD_START_HOME_SCENE_NAME,
  buildSwapAutomaticDefaultTokenContext,
  buildSwapDefaultSelectedTokensFromHomeAccount,
  getSwapSelectedTokensContextForAnotherHomeOwner,
  isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount,
  shouldHandleSwapColdStartHomeAccountUpdate,
  shouldPreserveSwapUserInputAmountOnAccountSwitch,
  shouldPreserveSwapUserInputOnAccountSwitch,
} from '../utils/swapColdStartTokenCacheUtils';
import { isUnsupportedHomeSwapNetwork } from '../utils/swapHomePairUtils';
import { hydrateSwapDefaultTokensFromGlobalHomeSnapshot } from '../utils/swapRootColdStartUtils';
import {
  isSwapSharedPairStore,
  linkSwapStoreToSharedPair,
} from '../utils/swapSharedPairUtils';
import { getVisibleSwapTabSwitchType } from '../utils/swapTypeUtils';

export { hydrateSwapDefaultTokensFromGlobalHomeSnapshot } from '../utils/swapRootColdStartUtils';

function SwapTokenSelectorColdStartCacheSync() {
  // Initialize the single data owner before boot snapshots are released.
  getSwapTokenSelectorStore();
  return null;
}

function SwapColdStartCacheSync({
  isHomeColumn = false,
}: {
  isHomeColumn?: boolean;
}) {
  const [defaultConfigStatus] = useSwapDefaultConfigStatusAtom();
  const [networkConfigStatus] = useSwapNetworkConfigStatusAtom();
  const networkConfigStatusRef = useRef(networkConfigStatus);
  networkConfigStatusRef.current = networkConfigStatus;
  const [swapNetworks] = useSwapNetworksAtom();
  const swapNetworksRef = useRef(swapNetworks);
  swapNetworksRef.current = swapNetworks;
  const [swapTypeSwitch, setSwapTypeSwitch] = useSwapTypeSwitchAtom();
  const [swapFromToken, setSwapFromToken] = useSwapSelectFromTokenAtom();
  const [swapToToken, setSwapToToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const [initialSelectedTokensSynced, setInitialSelectedTokensSynced] =
    useSwapInitialSelectedTokensSyncedAtom();
  const [selectedTokensColdStartContext, setSelectedTokensColdStartContext] =
    useSwapSelectedTokensColdStartContextAtom();
  const selectedTokensColdStartContextRef = useRef(
    selectedTokensColdStartContext,
  );
  selectedTokensColdStartContextRef.current = selectedTokensColdStartContext;
  const initialSelectedTokensSyncedRef = useRef(initialSelectedTokensSynced);
  initialSelectedTokensSyncedRef.current = initialSelectedTokensSynced;
  const swapTypeSwitchRef = useRef(swapTypeSwitch);
  swapTypeSwitchRef.current = swapTypeSwitch;
  const swapFromTokenRef = useRef(swapFromToken);
  swapFromTokenRef.current = swapFromToken;
  const swapToTokenRef = useRef(swapToToken);
  swapToTokenRef.current = swapToToken;
  const fromTokenAmountRef = useRef(fromTokenAmount);
  fromTokenAmountRef.current = fromTokenAmount;
  const toTokenAmountRef = useRef(toTokenAmount);
  toTokenAmountRef.current = toTokenAmount;

  useEffect(() => {
    const markInitialSelectedTokensSynced = () => {
      if (initialSelectedTokensSyncedRef.current) {
        return;
      }
      initialSelectedTokensSyncedRef.current = true;
      setInitialSelectedTokensSynced(true);
    };

    const clearSelectedTokens = (pending = false) => {
      setSwapFromToken(undefined);
      setSwapToToken(undefined);
      setSelectedTokensColdStartContext(undefined);
      if (pending) {
        initialSelectedTokensSyncedRef.current = false;
        setInitialSelectedTokensSynced(false);
      } else {
        markInitialSelectedTokensSynced();
      }
    };

    const setDefaultSelectedTokensFromHomeAccount = (
      selectedAccount?: IAccountSelectorSelectedAccount,
      isNewIntent = false,
    ) => {
      const configStatus =
        isNewIntent && networkConfigStatusRef.current === 'success'
          ? 'success'
          : defaultConfigStatus;
      const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
        defaultConfigStatus: configStatus,
        homeSelectedAccount: selectedAccount,
        swapType: swapTypeSwitchRef.current,
        swapNetworks: swapNetworksRef.current,
      });
      if (!defaultTokens) {
        if (
          configStatus !== 'pending' &&
          swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP
        ) {
          const context = buildSwapAutomaticDefaultTokenContext({
            homeSelectedAccount: selectedAccount,
            swapType: ESwapTabSwitchType.SWAP,
          });
          if (context) {
            setSwapFromToken(undefined);
            setSwapToToken(undefined);
            setSelectedTokensColdStartContext(context);
            markInitialSelectedTokensSynced();
            return true;
          }
        }
        return false;
      }

      setSwapFromToken(defaultTokens.fromToken);
      setSwapToToken(defaultTokens.toToken);
      setSelectedTokensColdStartContext(defaultTokens.context);
      setSwapTypeSwitch(
        getVisibleSwapTabSwitchType(defaultTokens.swapType) ??
          defaultTokens.swapType,
      );
      return true;
    };

    const handleHomeSelectedAccountUpdate = (eventPayload: {
      selectedAccount?: IAccountSelectorSelectedAccount;
      selectedAccountUpdatedAt?: number;
      sceneName: EAccountSelectorSceneName;
      num: number;
    }) => {
      if (
        eventPayload.sceneName === EAccountSelectorSceneName.swap &&
        eventPayload.num === 0
      ) {
        setSelectedTokensColdStartContext((context) =>
          // Storage replay and older saves do not represent a new selection.
          // Aligning the account to an automatic pair also keeps its seed.
          context?.defaultTokenSeed &&
          eventPayload.selectedAccountUpdatedAt !== undefined &&
          eventPayload.selectedAccountUpdatedAt >= context.updatedAt &&
          !isSwapSelectedTokensColdStartContextMatchedWithSelectedAccount({
            cachedContext: context,
            selectedAccount: eventPayload.selectedAccount,
          })
            ? { ...context, defaultTokenSeed: undefined }
            : context,
        );
        return;
      }
      if (
        eventPayload.sceneName !== SWAP_COLD_START_HOME_SCENE_NAME ||
        eventPayload.num !== 0
      ) {
        return;
      }
      if (
        shouldPreserveSwapUserInputAmountOnAccountSwitch({
          fromTokenAmount: fromTokenAmountRef.current,
          toTokenAmount: toTokenAmountRef.current,
        })
      ) {
        markInitialSelectedTokensSynced();
        return;
      }
      if (
        shouldPreserveSwapUserInputOnAccountSwitch({
          fromTokenAmount: fromTokenAmountRef.current,
          hasSelectedTokens: Boolean(
            swapFromTokenRef.current || swapToTokenRef.current,
          ),
          toTokenAmount: toTokenAmountRef.current,
        })
      ) {
        markInitialSelectedTokensSynced();
        return;
      }
      const hasSelectedTokens = Boolean(
        swapFromTokenRef.current || swapToTokenRef.current,
      );
      // The Home column resolves compatibility when its network-keyed form
      // mounts. A synchronous reset here would blank the outgoing pair first.
      if (
        isHomeColumn &&
        hasSelectedTokens &&
        isUnsupportedHomeSwapNetwork(
          eventPayload.selectedAccount?.networkId,
          swapNetworksRef.current,
        )
      ) {
        return;
      }
      if (
        shouldHandleSwapColdStartHomeAccountUpdate({
          cachedContext: selectedTokensColdStartContextRef.current,
          eventPayload,
          hasSelectedTokens,
          initialSelectedTokensSynced: initialSelectedTokensSyncedRef.current,
          swapType: swapTypeSwitchRef.current,
        })
      ) {
        if (swapTypeSwitchRef.current === ESwapTabSwitchType.STOCK) {
          markInitialSelectedTokensSynced();
          return;
        }
        if (
          !setDefaultSelectedTokensFromHomeAccount(
            eventPayload.selectedAccount,
            initialSelectedTokensSyncedRef.current ||
              eventPayload.selectedAccountUpdatedAt !== undefined,
          )
        ) {
          if (defaultConfigStatus === 'pending') {
            if (swapTypeSwitchRef.current === ESwapTabSwitchType.SWAP) {
              clearSelectedTokens(true);
            }
            return;
          }
          clearSelectedTokens();
        }
      } else if (hasSelectedTokens && !initialSelectedTokensSyncedRef.current) {
        // A restored pair stays through another Home account. Until the page
        // mounts and takes over, record that account as its owner here, or the
        // next launch reads the pair as another account's and drops it.
        const nextOwnerContext =
          getSwapSelectedTokensContextForAnotherHomeOwner({
            cachedContext: selectedTokensColdStartContextRef.current,
            selectedAccount: eventPayload.selectedAccount,
          });
        if (nextOwnerContext) {
          selectedTokensColdStartContextRef.current = nextOwnerContext;
          setSelectedTokensColdStartContext(nextOwnerContext);
        }
      }
    };

    appEventBus.on(
      EAppEventBusNames.AccountSelectorSelectedAccountUpdate,
      handleHomeSelectedAccountUpdate,
    );

    // The event is not guaranteed to arrive. saveToStorage short circuits when
    // the record on disk already matches, which is the normal case whenever
    // another runtime or scene wrote it first - on extension the popup and the
    // side panel are separate runtimes, and the popup dies without a
    // beforeunload. Read Home again when configuration settles so a deferred
    // default selection does not depend on receiving another account event.
    let isActive = true;
    void import('../utils/swapHomeSelectedAccountUtils')
      .then(({ getLatestHomeSelectedAccount }) =>
        getLatestHomeSelectedAccount(),
      )
      .then((homeSelectedAccount) => {
        if (!isActive) {
          return;
        }
        handleHomeSelectedAccountUpdate({
          num: 0,
          sceneName: SWAP_COLD_START_HOME_SCENE_NAME,
          selectedAccount: homeSelectedAccount,
        });
      })
      .catch(() => undefined);

    return () => {
      isActive = false;
      appEventBus.off(
        EAppEventBusNames.AccountSelectorSelectedAccountUpdate,
        handleHomeSelectedAccountUpdate,
      );
    };
  }, [
    defaultConfigStatus,
    isHomeColumn,
    setInitialSelectedTokensSynced,
    setSelectedTokensColdStartContext,
    setSwapFromToken,
    setSwapToToken,
    setSwapTypeSwitch,
  ]);

  return null;
}

export function useSwapContextStoreInitData(
  storeName: EJotaiContextStoreNames,
) {
  const data = useMemo(
    () => ({
      storeName,
    }),
    [storeName],
  );
  return data;
}

// The Trade tab and the Home trade column show one Swap & Bridge pair: while
// its store is in use, each hands its pair changes to the other.
function useSwapSharedPairLink(
  store: ReturnType<typeof useJotaiContextRootStore>,
  storeName: EJotaiContextStoreNames,
) {
  useEffect(() => {
    if (!isSwapSharedPairStore(storeName)) {
      return undefined;
    }
    return linkSwapStoreToSharedPair({ store, storeName });
  }, [store, storeName]);
}

export const SwapRootProvider = memo(() => {
  const data = useSwapContextStoreInitData(EJotaiContextStoreNames.swap);
  const store = useJotaiContextRootStore(data);
  const hasHydratedDefaultsRef = useRef(false);
  if (!hasHydratedDefaultsRef.current) {
    hasHydratedDefaultsRef.current = true;
    jotaiContextStore.prepareStoreForImmediateUse(data);
    hydrateSwapDefaultTokensFromGlobalHomeSnapshot(store);
  }
  useSwapSharedPairLink(store, EJotaiContextStoreNames.swap);
  return (
    <ProviderJotaiContextSwap store={store}>
      <SwapColdStartCacheSync />
      <SwapTokenSelectorColdStartCacheSync />
    </ProviderJotaiContextSwap>
  );
});
SwapRootProvider.displayName = 'SwapRootProvider';

export const SwapModalRootProvider = memo(
  ({
    storeName = EJotaiContextStoreNames.swapModal,
  }: {
    storeName?: EJotaiContextStoreNames;
  }) => {
    const data = useSwapContextStoreInitData(storeName);
    const store = useJotaiContextRootStore(data);
    useSwapSharedPairLink(store, storeName);
    return (
      <ProviderJotaiContextSwap store={store}>
        <SwapColdStartCacheSync
          isHomeColumn={
            storeName === EJotaiContextStoreNames.swapHomeTradePanel
          }
        />
        <SwapTokenSelectorColdStartCacheSync />
      </ProviderJotaiContextSwap>
    );
  },
);
SwapModalRootProvider.displayName = 'SwapModalRootProvider';
