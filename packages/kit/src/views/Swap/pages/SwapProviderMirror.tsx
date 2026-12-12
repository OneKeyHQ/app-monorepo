import {
  type PropsWithChildren,
  type RefObject,
  memo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import {
  EJotaiContextStoreNames,
  settingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { isSwapSelectedTokensColdStartContextMatched } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  type ISwapInputAmountDraft,
  ProviderJotaiContextSwap,
  buildSwapInputAmountDraft,
  getInvalidateSwapSourceAccountQuoteAtom,
  getSwapTypeSwitchActionAtom,
  swapBalanceDisplayCacheAtom,
  swapDefaultConfigStatusAtom,
  swapDeferredQuoteAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapInputAmountDraftsAtom,
  swapNetworkConfigStatusAtom,
  swapNetworks,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectTokenDetailFetchingAtom,
  swapSelectTokenDetailRequestIdAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokensColdStartContextAtom,
  swapStockExecutionTokensAtom,
  swapStockSelectedTokenAtom,
  swapToAnotherAccountAddressAtom,
  swapToTokenAmountAtom,
  swapTypeSwitchAtom,
  useSwapStockSelectedTokenAtom,
} from '../../../states/jotai/contexts/swap';
import { jotaiContextStore } from '../../../states/jotai/utils/jotaiContextStore';
import { JotaiContextStoreMirrorTracker } from '../../../states/jotai/utils/JotaiContextStoreMirrorTracker';
import { updateSwapBalanceDisplayCache } from '../utils/swapBalanceDisplayCacheUtils';
import { shouldPreserveSwapUserInputOnAccountSwitch } from '../utils/swapColdStartTokenCacheUtils';
import { shouldClearSwapSelectedTokensBeforeHomeAccountSync } from '../utils/swapDefaultTokenSeedUtils';
import {
  getHomeSwapDraftPair,
  isUnsupportedHomeSwapNetwork,
} from '../utils/swapHomePairUtils';
import {
  adoptSwapSharedPairBeforeLink,
  startSwapStoreFromOwnPair,
} from '../utils/swapSharedPairUtils';
import { getVisibleSwapTabSwitchType } from '../utils/swapTypeUtils';

import {
  hydrateSwapDefaultTokensFromGlobalHomeSnapshot,
  useSwapContextStoreInitData,
} from './SwapRootProvider';

type ISwapContextStore = ReturnType<
  typeof jotaiContextStore.prepareStoreForImmediateUse
>;

// For forms whose draft belongs to one account (the Home trade column follows
// the Home account): the account each store's draft was last made for, and the
// Home network it was made on.
const draftOwnerByStore = new Map<EJotaiContextStoreNames, string>();
const draftNetworkByStore = new Map<EJotaiContextStoreNames, string>();

// What was typed, and what was read for the account and network the draft was
// made for.
function clearSwapDraftInputs(store: ISwapContextStore) {
  // A retained pair still matches a late response for the previous account.
  store.set(swapSelectTokenDetailRequestIdAtom(), ({ from, to }) => ({
    from: from + 1,
    to: to + 1,
  }));
  store.set(swapSelectTokenDetailFetchingAtom(), { from: false, to: false });
  store.set(swapSelectedFromTokenBalanceAtom(), '');
  store.set(swapSelectedToTokenBalanceAtom(), '');
  store.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
  store.set(swapToTokenAmountAtom(), { value: '', isInput: false });
  store.set(swapSelectedTokenBalanceMetaAtom(), {
    from: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
    to: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  });
  store.set(swapDeferredQuoteAtom(), undefined);
  void store.set(getInvalidateSwapSourceAccountQuoteAtom());
  store.set(swapToAnotherAccountAddressAtom(), {
    networkId: undefined,
    address: undefined,
    accountInfo: undefined,
  });
}

function clearSwapDraftPair(store: ISwapContextStore) {
  store.set(swapSelectFromTokenAtom(), undefined);
  store.set(swapSelectToTokenAtom(), undefined);
  store.set(swapSelectedTokensColdStartContextAtom(), undefined);
  store.set(swapStockSelectedTokenAtom(), undefined);
  store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  // Lets the default pair load for the form that mounts next.
  store.set(swapInitialSelectedTokensSyncedAtom(), false);
}

// On supported networks an account switch keeps the user's selection.
function resetSwapDraftForOwner(store: ISwapContextStore, ownerKey: string) {
  if (
    store.get(swapSelectFromTokenAtom()) ||
    store.get(swapSelectToTokenAtom())
  ) {
    const context = store.get(swapSelectedTokensColdStartContextAtom());
    if (context && context.accountKey !== ownerKey) {
      store.set(swapSelectedTokensColdStartContextAtom(), {
        ...context,
        accountKey: ownerKey,
      });
    }
    return;
  }
  // Nothing was selected, so the default pair loads for the new account.
  clearSwapDraftPair(store);
}

// Show a known pair immediately. A new owner must first pass the asynchronous
// account compatibility check in useSwapInit.
function resetSwapDraftForNetwork(
  store: ISwapContextStore,
  { ownerKey, networkId }: { ownerKey: string; networkId: string },
) {
  const defaultTokens = getHomeSwapDraftPair({
    accountKey: ownerKey,
    homeNetworkId: networkId,
    swapNetworks: store.get(swapNetworks()),
    defaultConfigStatus: store.get(swapDefaultConfigStatusAtom()),
    networkConfigStatus: store.get(swapNetworkConfigStatusAtom()),
  });
  if (!defaultTokens) {
    clearSwapDraftPair(store);
    return;
  }
  store.set(swapSelectFromTokenAtom(), defaultTokens.fromToken);
  store.set(swapSelectToTokenAtom(), defaultTokens.toToken);
  store.set(swapSelectedTokensColdStartContextAtom(), defaultTokens.context);
  store.set(swapStockSelectedTokenAtom(), undefined);
  store.set(
    swapTypeSwitchAtom(),
    getVisibleSwapTabSwitchType(defaultTokens.swapType) ??
      defaultTokens.swapType,
  );
}

function syncSwapDraftOwnerAndNetwork(
  store: ISwapContextStore,
  storeName: EJotaiContextStoreNames,
  ownerKey: string,
  networkId?: string,
) {
  const previousOwner = draftOwnerByStore.get(storeName);
  const previousNetwork = draftNetworkByStore.get(storeName);
  draftOwnerByStore.set(storeName, ownerKey);
  if (networkId !== undefined) draftNetworkByStore.set(storeName, networkId);

  const ownerChanged =
    previousOwner !== undefined && previousOwner !== ownerKey;
  const networkChanged =
    networkId !== undefined &&
    previousNetwork !== undefined &&
    networkId !== previousNetwork;
  if (networkChanged || ownerChanged) clearSwapDraftInputs(store);

  if (networkChanged) {
    resetSwapDraftForNetwork(store, { ownerKey, networkId });
    startSwapStoreFromOwnPair({ store, storeName });
    return;
  }
  if (
    ownerChanged &&
    store.get(swapNetworkConfigStatusAtom()) === 'success' &&
    isUnsupportedHomeSwapNetwork(networkId, store.get(swapNetworks()))
  ) {
    // The previous pair remains a candidate until the new owner passes
    // the compatibility check. Do not re-adopt it when the store links.
    clearSwapDraftPair(store);
    startSwapStoreFromOwnPair({ store, storeName });
    return;
  }
  if (ownerChanged) resetSwapDraftForOwner(store, ownerKey);
  adoptSwapSharedPairBeforeLink({ store, storeName, ownerKey });
}

function SwapProviderMirrorColdStartCacheSync() {
  useSwapStockSelectedTokenAtom();
  return null;
}

export const SwapProviderMirror = memo(
  (
    props: PropsWithChildren & {
      storeName: EJotaiContextStoreNames;
      defaultToSwapOnInit?: boolean;
      pendingSwapDraft?: RefObject<ISwapInputAmountDraft | undefined>;
      homeSelectedAccountOnInit?: IAccountSelectorSelectedAccount | null;
      // Identify account changes before seeding the incoming form.
      draftOwnerKey?: string;
      // The Home network the draft was made on: another network starts it
      // from that network's default pair.
      draftNetworkId?: string;
      initialSelectedTokensOnInit?: {
        accountKey?: string;
        fromToken?: ISwapToken;
        toToken?: ISwapToken;
        swapType?: ESwapTabSwitchType;
        inputAmountDraft?: ISwapInputAmountDraft;
        preserveInputAmounts?: boolean;
        clearInputAmounts?: boolean;
      };
    },
  ) => {
    const {
      children,
      defaultToSwapOnInit,
      draftNetworkId,
      draftOwnerKey,
      pendingSwapDraft,
      initialSelectedTokensOnInit,
      homeSelectedAccountOnInit,
      storeName,
    } = props;

    const data = useSwapContextStoreInitData(storeName);
    const store = jotaiContextStore.prepareStoreForImmediateUse(data);
    // Home reuses a store still observed by the outgoing form. Reset it
    // after that form unmounts, before the incoming form can paint or seed.
    const [draftReady, setDraftReady] = useState(draftOwnerKey === undefined);
    const hasCheckedDraftOwnerRef = useRef(false);
    useLayoutEffect(() => {
      if (hasCheckedDraftOwnerRef.current || draftOwnerKey === undefined)
        return;
      hasCheckedDraftOwnerRef.current = true;
      syncSwapDraftOwnerAndNetwork(
        store,
        storeName,
        draftOwnerKey,
        draftNetworkId,
      );
      setDraftReady(true);
    }, [draftNetworkId, draftOwnerKey, store, storeName]);

    const hasInitializedSelectedTokensRef = useRef(false);
    if (!draftReady) return null;
    if (!hasCheckedDraftOwnerRef.current) {
      hasCheckedDraftOwnerRef.current = true;
      adoptSwapSharedPairBeforeLink({ store, storeName });
    }
    if (!hasInitializedSelectedTokensRef.current) {
      if (homeSelectedAccountOnInit !== undefined) {
        const hasSelectedTokens = Boolean(
          store.get(swapSelectFromTokenAtom()) ||
          store.get(swapSelectToTokenAtom()),
        );
        if (
          store.get(swapTypeSwitchAtom()) === ESwapTabSwitchType.SWAP &&
          shouldClearSwapSelectedTokensBeforeHomeAccountSync({
            cachedContext: store.get(swapSelectedTokensColdStartContextAtom()),
            hasSelectedTokens,
            homeSelectedAccount: homeSelectedAccountOnInit ?? undefined,
            swapType: store.get(swapTypeSwitchAtom()),
            preserveSelectedTokens: shouldPreserveSwapUserInputOnAccountSwitch({
              hasSelectedTokens,
              fromTokenAmount: store.get(swapFromTokenAmountAtom()),
              toTokenAmount: store.get(swapToTokenAmountAtom()),
            }),
          })
        ) {
          store.set(swapSelectFromTokenAtom(), undefined);
          store.set(swapSelectToTokenAtom(), undefined);
          store.set(swapSelectedTokensColdStartContextAtom(), undefined);
          store.set(swapInitialSelectedTokensSyncedAtom(), false);
        }
        hasInitializedSelectedTokensRef.current = true;
      }
      if (initialSelectedTokensOnInit) {
        if (storeName === EJotaiContextStoreNames.swapStockFunding) {
          store.set(swapToAnotherAccountAddressAtom(), {
            enabled: false,
            showCustomRecipient: jotaiDefaultStore.get(settingsAtom.atom())
              .swapEnableRecipientAddress,
            address: undefined,
            networkId: undefined,
            accountInfo: undefined,
          });
        }
        const initialSwapType =
          getVisibleSwapTabSwitchType(initialSelectedTokensOnInit.swapType) ??
          ESwapTabSwitchType.SWAP;
        const entryContext =
          initialSelectedTokensOnInit.accountKey &&
          initialSelectedTokensOnInit.fromToken?.networkId
            ? {
                accountKey: initialSelectedTokensOnInit.accountKey,
                networkId: initialSelectedTokensOnInit.fromToken.networkId,
                swapType: initialSwapType,
                updatedAt: Date.now(),
              }
            : undefined;
        const cachedContext = store.get(
          swapSelectedTokensColdStartContextAtom(),
        );
        const canReuseCachedTokens =
          isSwapSelectedTokensColdStartContextMatched({
            cachedContext,
            currentContext: entryContext,
          });
        const cachedFromToken = store.get(swapSelectFromTokenAtom());
        const cachedToToken = store.get(swapSelectToTokenAtom());
        const isReusableToToken = (token?: ISwapToken) =>
          Boolean(
            canReuseCachedTokens &&
            token &&
            token.networkId ===
              initialSelectedTokensOnInit.fromToken?.networkId &&
            !equalTokenNoCaseSensitive({
              token1: token,
              token2: initialSelectedTokensOnInit.fromToken,
            }),
          );
        let initialToToken = initialSelectedTokensOnInit.toToken;
        if (!initialToToken && isReusableToToken(cachedToToken)) {
          initialToToken = cachedToToken;
        } else if (!initialToToken && isReusableToToken(cachedFromToken)) {
          initialToToken = cachedFromToken;
        }
        const initialBalanceDisplayCache = store.get(
          swapBalanceDisplayCacheAtom(),
        );
        const seededBalanceDisplayCache = [
          initialSelectedTokensOnInit.fromToken,
          initialToToken,
        ].reduce(
          (cache, token) =>
            updateSwapBalanceDisplayCache({
              accountAddress: token?.accountAddress,
              accountKey: initialSelectedTokensOnInit.accountKey,
              balance: token?.balanceParsed,
              cache,
              token,
            }),
          initialBalanceDisplayCache,
        );
        let initialStockSelectedToken: ISwapToken | undefined;
        if (initialSelectedTokensOnInit.fromToken?.isStock) {
          initialStockSelectedToken = initialSelectedTokensOnInit.fromToken;
        } else if (initialToToken?.isStock) {
          initialStockSelectedToken = initialToToken;
        }

        hasInitializedSelectedTokensRef.current = true;
        const shouldKeepFromBalance = equalTokenNoCaseSensitive({
          token1: cachedFromToken,
          token2: initialSelectedTokensOnInit.fromToken,
        });
        const shouldKeepToBalance = equalTokenNoCaseSensitive({
          token1: cachedToToken,
          token2: initialToToken,
        });
        if (
          initialSwapType === ESwapTabSwitchType.STOCK &&
          initialStockSelectedToken
        ) {
          // The stock channel prefers a settled execution pair over the seeded pair.
          store.set(swapStockExecutionTokensAtom(), undefined);
        }
        store.set(
          swapSelectFromTokenAtom(),
          initialSelectedTokensOnInit.fromToken,
        );
        store.set(swapSelectToTokenAtom(), initialToToken);
        if (!shouldKeepFromBalance) {
          store.set(
            swapSelectedFromTokenBalanceAtom(),
            initialSelectedTokensOnInit.fromToken?.balanceParsed ?? '',
          );
        }
        if (!shouldKeepToBalance) {
          store.set(
            swapSelectedToTokenBalanceAtom(),
            initialToToken?.balanceParsed ?? '',
          );
        }
        if (seededBalanceDisplayCache !== initialBalanceDisplayCache) {
          store.set(swapBalanceDisplayCacheAtom(), seededBalanceDisplayCache);
        }
        store.set(swapStockSelectedTokenAtom(), initialStockSelectedToken);
        store.set(swapSelectedTokensColdStartContextAtom(), entryContext);
        store.set(
          swapInitialSelectedTokensSyncedAtom(),
          (storeName !== EJotaiContextStoreNames.swapHomeToken &&
            storeName !== EJotaiContextStoreNames.swapHomeTradePanel) ||
            initialSwapType !== ESwapTabSwitchType.SWAP ||
            Boolean(initialStockSelectedToken) ||
            Boolean(initialToToken),
        );
        const { clearInputAmounts, preserveInputAmounts } =
          initialSelectedTokensOnInit;
        const inputAmountDraft = clearInputAmounts
          ? undefined
          : initialSelectedTokensOnInit.inputAmountDraft;
        const shouldPreserveInputAmounts =
          preserveInputAmounts &&
          !clearInputAmounts &&
          !inputAmountDraft &&
          (shouldKeepFromBalance ||
            (!cachedFromToken && !initialSelectedTokensOnInit.fromToken)) &&
          (shouldKeepToBalance || (!cachedToToken && !initialToToken)) &&
          store.get(swapTypeSwitchAtom()) === initialSwapType;
        if (!shouldPreserveInputAmounts) {
          const emptyAmount = { value: '', isInput: false };
          store.set(
            swapFromTokenAmountAtom(),
            inputAmountDraft?.fromTokenAmount ?? emptyAmount,
          );
          if (inputAmountDraft || clearInputAmounts || preserveInputAmounts) {
            store.set(
              swapToTokenAmountAtom(),
              inputAmountDraft?.toTokenAmount ?? emptyAmount,
            );
          }
        }
        if (clearInputAmounts) {
          store.set(swapInputAmountDraftsAtom(), (drafts) => ({
            ...drafts,
            [initialSwapType]: undefined,
          }));
        }
        store.set(swapTypeSwitchAtom(), initialSwapType);
      } else if (defaultToSwapOnInit) {
        if (store.get(swapTypeSwitchAtom()) === ESwapTabSwitchType.STOCK) {
          if (pendingSwapDraft) {
            const drafts = store.get(swapInputAmountDraftsAtom());
            pendingSwapDraft.current = drafts[ESwapTabSwitchType.SWAP];
            store.set(swapInputAmountDraftsAtom(), {
              ...drafts,
              [ESwapTabSwitchType.SWAP]: undefined,
            });
          }
          void store.set(
            getSwapTypeSwitchActionAtom(),
            ESwapTabSwitchType.SWAP,
            undefined,
            {
              initializeSwapDefaultsFromHome: true,
            },
          );
        } else {
          if (pendingSwapDraft) {
            pendingSwapDraft.current = buildSwapInputAmountDraft({
              fromToken: store.get(swapSelectFromTokenAtom()),
              toToken: store.get(swapSelectToTokenAtom()),
              fromTokenAmount: store.get(swapFromTokenAmountAtom()),
              toTokenAmount: store.get(swapToTokenAmountAtom()),
            });
            store.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
            store.set(swapToTokenAmountAtom(), { value: '', isInput: false });
          }
          store.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
        }
        hasInitializedSelectedTokensRef.current = true;
      } else if (storeName === EJotaiContextStoreNames.swap) {
        hasInitializedSelectedTokensRef.current =
          hydrateSwapDefaultTokensFromGlobalHomeSnapshot(store);
      }
    }

    return (
      <>
        <JotaiContextStoreMirrorTracker {...data} />
        <ProviderJotaiContextSwap store={store}>
          <SwapProviderMirrorColdStartCacheSync />
          {children}
        </ProviderJotaiContextSwap>
      </>
    );
  },
);
SwapProviderMirror.displayName = 'SwapProviderMirror';
