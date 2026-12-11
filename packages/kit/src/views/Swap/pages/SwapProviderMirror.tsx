import { type PropsWithChildren, type RefObject, memo, useRef } from 'react';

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
  type ISwapInputAmountDraft,
  ProviderJotaiContextSwap,
  buildSwapInputAmountDraft,
  getSwapTypeSwitchActionAtom,
  swapBalanceDisplayCacheAtom,
  swapDefaultConfigStatusAtom,
  swapFromTokenAmountAtom,
  swapInitialSelectedTokensSyncedAtom,
  swapInputAmountDraftsAtom,
  swapManualSelectQuoteProvidersAtom,
  swapNetworks,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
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
import {
  buildSwapDefaultSelectedTokensForAccountKey,
  shouldPreserveSwapUserInputOnAccountSwitch,
} from '../utils/swapColdStartTokenCacheUtils';
import { shouldClearSwapSelectedTokensBeforeHomeAccountSync } from '../utils/swapDefaultTokenSeedUtils';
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
  store.set(swapSelectedFromTokenBalanceAtom(), '');
  store.set(swapSelectedToTokenBalanceAtom(), '');
  store.set(swapFromTokenAmountAtom(), { value: '', isInput: false });
  store.set(swapToTokenAmountAtom(), { value: '', isInput: false });
  store.set(swapManualSelectQuoteProvidersAtom(), undefined);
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

// Another account starts the draft over: what was typed and what was read
// for the previous account goes. The pair stays, as that is what the user is
// trading, and from here on it is the new account's.
function resetSwapDraftForOwner(store: ISwapContextStore, ownerKey: string) {
  clearSwapDraftInputs(store);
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

// Another Home network starts the draft from that network's default pair,
// whether the pair it replaces was a default or the user's own choice. The
// pair is set here when the default config is at hand, so the form does not
// mount empty and wait for it.
function resetSwapDraftForNetwork(
  store: ISwapContextStore,
  { ownerKey, networkId }: { ownerKey: string; networkId: string },
) {
  clearSwapDraftInputs(store);
  const defaultTokens = buildSwapDefaultSelectedTokensForAccountKey({
    accountKey: ownerKey,
    homeNetworkId: networkId,
    swapType: ESwapTabSwitchType.SWAP,
    swapNetworks: store.get(swapNetworks()),
    defaultConfigStatus: store.get(swapDefaultConfigStatusAtom()),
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
      // The account the form's draft belongs to: another account starts the
      // draft over, keeping its pair, before any entry seeding.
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
    const hasCheckedDraftOwnerRef = useRef(false);
    if (!hasCheckedDraftOwnerRef.current) {
      hasCheckedDraftOwnerRef.current = true;
      let startsFromNetworkDefault = false;
      if (draftOwnerKey !== undefined) {
        const previousOwner = draftOwnerByStore.get(storeName);
        const previousNetworkId = draftNetworkByStore.get(storeName);
        if (
          draftNetworkId !== undefined &&
          previousNetworkId !== undefined &&
          previousNetworkId !== draftNetworkId
        ) {
          resetSwapDraftForNetwork(store, {
            ownerKey: draftOwnerKey,
            networkId: draftNetworkId,
          });
          startsFromNetworkDefault = true;
        } else if (
          previousOwner !== undefined &&
          previousOwner !== draftOwnerKey
        ) {
          resetSwapDraftForOwner(store, draftOwnerKey);
        }
        draftOwnerByStore.set(storeName, draftOwnerKey);
        if (draftNetworkId !== undefined) {
          draftNetworkByStore.set(storeName, draftNetworkId);
        }
      }
      if (startsFromNetworkDefault) {
        // Another Home network outranks the shared pair, also for a column
        // that was hidden while Home moved on and comes back on a new store:
        // the network's default pair becomes the shared pair once it is in.
        startSwapStoreFromOwnPair({ store, storeName });
      } else {
        // The Trade tab and the Home trade column show one pair. A form whose
        // store is new starts from it; entry seeding below still has the last
        // word.
        adoptSwapSharedPairBeforeLink({
          store,
          storeName,
          ownerKey: draftOwnerKey,
        });
      }
    }
    const hasInitializedSelectedTokensRef = useRef(false);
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
