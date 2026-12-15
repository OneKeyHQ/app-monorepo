import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  type ISwapSelectedTokensColdStartContext,
  isSwapColdStartAllNetworkContextNetworkId,
} from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  type ISwapTokenPair,
  sanitizeSwapProSelectTokenSnapshot,
  swapLastNonLimitSelectedTokensAtom,
  swapManualSelectQuoteProvidersAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapSelectedFromTokenBalanceAtom,
  swapSelectedToTokenBalanceAtom,
  swapSelectedTokenBalanceMetaAtom,
  swapSelectedTokensColdStartContextAtom,
  swapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap/atoms';

import { getVisibleSwapTabSwitchType } from './swapTypeUtils';

import type { IJotaiContextStore } from '../../../states/jotai/utils/createJotaiContext';

// The Trade tab and the Home trade column show one Swap & Bridge pair. Each
// keeps its own store, so a pair change in one is handed to the other here.
// Amounts, quotes and the Limit and Stocks pairs stay with their own form.

export type ISwapSharedPair = {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  context?: ISwapSelectedTokensColdStartContext;
  sourceStoreName: EJotaiContextStoreNames;
};

type ISwapPairTokens = Pick<ISwapSharedPair, 'fromToken' | 'toToken'>;

const sharedPairStoreNames = new Set<EJotaiContextStoreNames>([
  EJotaiContextStoreNames.swap,
  EJotaiContextStoreNames.swapHomeTradePanel,
]);

let sharedPair: ISwapSharedPair | undefined;
// A shared pair can be cleared while the Home column is hidden. Keep
// the most recent complete pair without account-specific data.
let lastCompletePair: (ISwapTokenPair & { accountKey?: string }) | undefined;

export function getLastCompleteSwapPair() {
  return lastCompletePair;
}

const sharedPairListeners = new Set<(pair: ISwapSharedPair) => void>();

export function isSwapSharedPairStore(storeName: EJotaiContextStoreNames) {
  return sharedPairStoreNames.has(storeName);
}

export function getSwapSharedPair() {
  return sharedPair;
}

export function resetSwapSharedPair() {
  lastCompletePair = undefined;
  sharedPair = undefined;
  sharedPairListeners.clear();
}

function isSameSwapToken(tokenA?: ISwapToken, tokenB?: ISwapToken) {
  if (!tokenA || !tokenB) {
    return !tokenA && !tokenB;
  }
  return equalTokenNoCaseSensitive({ token1: tokenA, token2: tokenB });
}

export function isSameSwapPair(pairA: ISwapPairTokens, pairB: ISwapPairTokens) {
  return (
    isSameSwapToken(pairA.fromToken, pairB.fromToken) &&
    isSameSwapToken(pairA.toToken, pairB.toToken)
  );
}

function isSwapAndBridgeType(swapType: ESwapTabSwitchType) {
  return getVisibleSwapTabSwitchType(swapType) === ESwapTabSwitchType.SWAP;
}

// An empty form is waiting for its default pair, and a stock pair belongs to
// the Stocks tab: neither is a pair to hand over.
export function isSwapPairShareable({
  swapType,
  fromToken,
  toToken,
}: ISwapPairTokens & { swapType: ESwapTabSwitchType }) {
  return (
    isSwapAndBridgeType(swapType) &&
    Boolean(fromToken || toToken) &&
    !fromToken?.isStock &&
    !toToken?.isStock
  );
}

function publishSwapSharedPair(pair: ISwapSharedPair) {
  const samePair = sharedPair && isSameSwapPair(sharedPair, pair);
  // Token details can replace a default logo after selection. Keep the
  // displayed icons through a Home remount without notifying the Trade tab.
  if (
    pair.fromToken &&
    pair.toToken &&
    (!samePair ||
      pair.sourceStoreName === EJotaiContextStoreNames.swapHomeTradePanel)
  ) {
    lastCompletePair = {
      accountKey: pair.context?.accountKey,
      fromToken: sanitizeSwapProSelectTokenSnapshot(pair.fromToken),
      toToken: sanitizeSwapProSelectTokenSnapshot(pair.toToken),
    };
  }
  if (samePair) return;
  sharedPair = pair;
  sharedPairListeners.forEach((listener) => listener(pair));
}

function readSwapStorePair(store: IJotaiContextStore) {
  return {
    swapType: store.get(swapTypeSwitchAtom()),
    fromToken: store.get(swapSelectFromTokenAtom()),
    toToken: store.get(swapSelectToTokenAtom()),
    context: store.get(swapSelectedTokensColdStartContextAtom()),
  };
}

// The context names the network of the pay token (or all networks). A form
// brings it in line with a new pay token only after the tokens are in, which
// can be after the pair was handed on (flipping a cross-chain pair). The other
// store gets no later correction: its form may not be mounted, and a context
// on another network than the pay token reads as a leftover pair, both for the
// form and for the next launch. So the context that goes with the pair names
// the pay token's network already, as the form is about to write it.
function getSwapPairContextForPayToken({
  fromToken,
  context,
}: Pick<ISwapSharedPair, 'fromToken' | 'context'>) {
  const networkId = fromToken?.networkId;
  if (
    !context ||
    !networkId ||
    context.networkId === networkId ||
    isSwapColdStartAllNetworkContextNetworkId(context.networkId)
  ) {
    return context;
  }
  return { ...context, networkId };
}

// The balance on screen was read for the token that leaves, and so was the
// record of whose balance it is. Both go, as when the form drops a token itself
// (resetSwapTokenData).
function clearSwapStoreTokenBalance(
  store: IJotaiContextStore,
  direction: ESwapDirectionType,
) {
  store.set(
    direction === ESwapDirectionType.FROM
      ? swapSelectedFromTokenBalanceAtom()
      : swapSelectedToTokenBalanceAtom(),
    '',
  );
  store.set(swapSelectedTokenBalanceMetaAtom(), {
    ...store.get(swapSelectedTokenBalanceMetaAtom()),
    [direction]: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  });
}

// Returns whether the store's own pair changed.
function adoptSwapSharedPairIntoStore({
  store,
  pair,
  ownerKey,
}: {
  store: IJotaiContextStore;
  pair: ISwapSharedPair;
  ownerKey?: string;
}) {
  const own = readSwapStorePair(store);
  if (!isSwapAndBridgeType(own.swapType)) {
    // On Limit or Stocks the tokens on screen are that tab's. The pair waits
    // where the tab switch looks for the one to bring back.
    store.set(swapLastNonLimitSelectedTokensAtom(), {
      fromToken: pair.fromToken,
      toToken: pair.toToken,
    });
    return false;
  }
  if (isSameSwapPair(own, pair)) {
    return false;
  }
  store.set(swapManualSelectQuoteProvidersAtom(), undefined);
  if (!isSameSwapToken(own.fromToken, pair.fromToken)) {
    store.set(swapSelectFromTokenAtom(), pair.fromToken);
    clearSwapStoreTokenBalance(store, ESwapDirectionType.FROM);
  }
  if (!isSameSwapToken(own.toToken, pair.toToken)) {
    store.set(swapSelectToTokenAtom(), pair.toToken);
    clearSwapStoreTokenBalance(store, ESwapDirectionType.TO);
  }
  // A pair that comes without a record of whose it is would be read as
  // nobody's and dropped by the form's next Home account check. It is the
  // account's this form already shows.
  const accountKey = own.context?.accountKey ?? ownerKey;
  const networkId = pair.fromToken?.networkId ?? pair.toToken?.networkId;
  let context = pair.context ? { ...pair.context } : undefined;
  if (!context && accountKey && networkId) {
    context = {
      accountKey,
      networkId,
      swapType: ESwapTabSwitchType.SWAP,
      updatedAt: Date.now(),
    };
  }
  store.set(swapSelectedTokensColdStartContextAtom(), context);
  return true;
}

// The Home column takes whatever pair is shared: its store is made anew each
// time the column appears, and the shared pair is what the user last saw there.
// The Trade tab takes only a pair that came from the column, never its own
// earlier one back, so it behaves as before wherever there is no column.
function canSwapStoreAdoptSharedPair(
  storeName: EJotaiContextStoreNames,
  pair: ISwapSharedPair,
) {
  return (
    storeName === EJotaiContextStoreNames.swapHomeTradePanel ||
    pair.sourceStoreName !== storeName
  );
}

const linkedStores = new WeakSet<IJotaiContextStore>();

// Stores whose form has just started over from a pair of its own (the Home
// column on another Home network loads that network's default pair). Such a
// form hands its pair on instead of taking the shared one, also when the pair
// is still loading at the moment its store is linked.
const storesStartingFromOwnPair = new WeakSet<IJotaiContextStore>();

export function startSwapStoreFromOwnPair({
  store,
  storeName,
}: {
  store: IJotaiContextStore;
  storeName: EJotaiContextStoreNames;
}) {
  // A linked store already hands on every pair it gets.
  if (isSwapSharedPairStore(storeName) && !linkedStores.has(store)) {
    storesStartingFromOwnPair.add(store);
  }
}

// For a form that renders before its store is linked: it starts from the
// shared pair instead of loading a pair of its own first and swapping it a
// moment later. Once the store is linked, the pair reaches it as it changes.
export function adoptSwapSharedPairBeforeLink({
  store,
  storeName,
  ownerKey,
}: {
  store: IJotaiContextStore;
  storeName: EJotaiContextStoreNames;
  ownerKey?: string;
}) {
  if (
    !sharedPair ||
    !isSwapSharedPairStore(storeName) ||
    linkedStores.has(store) ||
    storesStartingFromOwnPair.has(store) ||
    !canSwapStoreAdoptSharedPair(storeName, sharedPair)
  ) {
    return;
  }
  adoptSwapSharedPairIntoStore({ store, pair: sharedPair, ownerKey });
}

export function linkSwapStoreToSharedPair({
  store,
  storeName,
}: {
  store: IJotaiContextStore;
  storeName: EJotaiContextStoreNames;
}) {
  let isLinked = true;
  let isAdopting = false;
  let isPublishScheduled = false;

  const publishOwnPair = () => {
    isPublishScheduled = false;
    if (!isLinked) {
      return;
    }
    const { swapType, fromToken, toToken, context } = readSwapStorePair(store);
    if (!isSwapPairShareable({ swapType, fromToken, toToken })) {
      // A pair this form shared and then emptied is not there to take anymore.
      if (
        isSwapAndBridgeType(swapType) &&
        !fromToken &&
        !toToken &&
        sharedPair?.sourceStoreName === storeName
      ) {
        sharedPair = undefined;
      }
      return;
    }
    publishSwapSharedPair({
      fromToken,
      toToken,
      context: getSwapPairContextForPayToken({ fromToken, context }),
      sourceStoreName: storeName,
    });
  };

  // A pair change sets the two tokens and the context one after another; the
  // other form takes them up together, once they are all in place.
  const scheduleOwnPairPublish = () => {
    if (isAdopting || isPublishScheduled) {
      return;
    }
    isPublishScheduled = true;
    queueMicrotask(publishOwnPair);
  };

  const adoptSharedPair = (pair: ISwapSharedPair) => {
    isAdopting = true;
    try {
      adoptSwapSharedPairIntoStore({ store, pair });
    } finally {
      isAdopting = false;
    }
  };

  const handleSharedPair = (pair: ISwapSharedPair) => {
    if (pair.sourceStoreName !== storeName) {
      adoptSharedPair(pair);
    }
  };

  const unsubscribes = [
    store.sub(swapSelectFromTokenAtom(), scheduleOwnPairPublish),
    store.sub(swapSelectToTokenAtom(), scheduleOwnPairPublish),
    store.sub(swapTypeSwitchAtom(), scheduleOwnPairPublish),
  ];
  if (storeName === EJotaiContextStoreNames.swapHomeTradePanel) {
    // Account changes can leave both tokens untouched. Refresh only the
    // matching Home snapshot, without publishing a change to the Trade tab.
    const syncRetainedOwner = () => {
      if (isAdopting || !lastCompletePair) return;
      const current = readSwapStorePair(store);
      const accountKey = current.context?.accountKey;
      if (
        accountKey &&
        accountKey !== lastCompletePair.accountKey &&
        isSwapPairShareable(current) &&
        isSameSwapPair(current, lastCompletePair)
      ) {
        lastCompletePair = { ...lastCompletePair, accountKey };
      }
    };
    // The owner may already have changed before the store was linked.
    syncRetainedOwner();
    unsubscribes.push(
      store.sub(swapSelectedTokensColdStartContextAtom(), syncRetainedOwner),
    );
  }
  sharedPairListeners.add(handleSharedPair);
  linkedStores.add(store);

  // A form that appears while a pair is already shared takes that pair. The
  // Trade tab can also open with a pair the user just chose elsewhere (an
  // entry that came with tokens): that one is the newer choice and becomes the
  // shared pair.
  const own = readSwapStorePair(store);
  const hasOwnChosenPair =
    isSwapPairShareable(own) &&
    Boolean(own.context) &&
    !own.context?.defaultTokenSeed;
  const startsFromOwnPair = storesStartingFromOwnPair.delete(store);
  if (
    !startsFromOwnPair &&
    sharedPair &&
    canSwapStoreAdoptSharedPair(storeName, sharedPair) &&
    (storeName === EJotaiContextStoreNames.swapHomeTradePanel ||
      !hasOwnChosenPair)
  ) {
    adoptSharedPair(sharedPair);
  } else {
    publishOwnPair();
  }

  return () => {
    isLinked = false;
    linkedStores.delete(store);
    sharedPairListeners.delete(handleSharedPair);
    unsubscribes.forEach((unsubscribe) => unsubscribe());
  };
}
