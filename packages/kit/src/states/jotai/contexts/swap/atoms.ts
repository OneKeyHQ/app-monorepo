import { useCallback, useLayoutEffect } from 'react';

import BigNumber from 'bignumber.js';

import { ESwapDirection } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import { getTokenIdentityKey } from '@onekeyhq/kit/src/views/Swap/hooks/swapStockChannelUtils';
import {
  buildSwapIncognitoSettingsUpdate,
  buildSwapRecipientAddressSettingsUpdate,
} from '@onekeyhq/kit/src/views/Swap/utils/incognitoSettings';
import {
  type ISwapLimitPriceInput,
  type ISwapMaxAmountSnapshot,
  getScaledSwapLimitAmounts,
  getScaledSwapLimitPrice,
  getSwapDisplayAmount,
  getSwapDisplayDecimals,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  EMPTY_SWAP_BALANCE_DISPLAY_CACHE,
  type ISwapBalanceDisplayCache,
} from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceDisplayCacheUtils';
import type { ISwapDefaultConfigStatus } from '@onekeyhq/kit/src/views/Swap/utils/swapColdStartTokenCacheUtils';
import {
  EMPTY_SWAP_PRO_POSITIONS_CACHE,
  type ISwapProPositionsCache,
  type ISwapProPositionsRuntimeData,
} from '@onekeyhq/kit/src/views/Swap/utils/swapProPositionsCacheUtils';
import { isStockQuoteInputAmountMatched } from '@onekeyhq/kit/src/views/Swap/utils/swapStockTradeControl';
import { useSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { dangerAllNetworkRepresent } from '@onekeyhq/shared/src/config/presetNetworks';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ICustomPriorityFeeOverride } from '@onekeyhq/shared/src/utils/marketPresetFeeUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { clampLimitRateDecimals } from '@onekeyhq/shared/src/utils/numberUtils';
import type { ISwapSelectedTokensColdStartContext } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { sortSwapQuotes } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import {
  SWAP_TWAP_DEFAULT_INTERVAL_SECONDS,
  SWAP_TWAP_DEFAULT_PARTS,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  canNetworkEnterSwap,
  isSwapTwapSupportedNetwork,
} from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { normalizeXmrSwapToken } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketTokenDetail,
  IMarketTokenDetailWebsocket,
} from '@onekeyhq/shared/types/marketV2';
import {
  ESwapProTimeRange,
  ESwapProviderSort,
  mevSwapNetworks,
  swapProTimeRangeItems,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import {
  type ESwapDirectionType,
  ESwapNetworkFeeLevel,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapQuoteSource,
  type ESwapRateDifferenceUnit,
  type ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
  type ISwapAlertState,
  type ISwapAutoSlippageSuggestedValue,
  type ISwapLimitPriceInfo,
  type ISwapNativeTokenReserveGas,
  type ISwapNetwork,
  type ISwapPreSwapData,
  type ISwapStep,
  type ISwapTips,
  type ISwapToken,
  LIMIT_PRICE_DEFAULT_DECIMALS,
  defaultLimitExpirationTime,
} from '@onekeyhq/shared/types/swap/types';

import { createJotaiContext } from '../../utils/createJotaiContext';

import {
  type ISwapQuoteEventTotalCount,
  type ISwapQuoteSelectionIntent,
  selectSwapCurrentEventQuotes,
  selectSwapCurrentQuote,
} from './quoteProgress';

import type { IAccountSelectorActiveAccountInfo } from '../accountSelector';

const {
  Provider: ProviderJotaiContextSwap,
  contextAtom,
  contextAtomComputed,
  contextAtomMethod,
  useContextData,
} = createJotaiContext();
export {
  ProviderJotaiContextSwap,
  contextAtomMethod,
  useContextData as useSwapContextData,
};

export {
  swapAllNetworkActionLockAtom,
  swapAllNetworkTokenListMapAtom,
  swapAllNetworkTokenListStatusAtom,
  swapTokenFetchingAtom,
  swapTokenListRequestsAtom,
  swapTokenMapAtom,
  useSwapAllNetworkActionLockAtom,
  useSwapAllNetworkTokenListMapAtom,
  useSwapAllNetworkTokenListStatusAtom,
  useSwapTokenFetchingAtom,
  useSwapTokenListRequestsAtom,
  useSwapTokenMapAtom,
} from './tokenSelectorData';

export function useSwapColdStartScopeKey() {
  const { store } = useContextData();
  return (
    store as
      | {
          __ONEKEY_JOTAI_COLD_START_SCOPE_KEY__?: string;
        }
      | undefined
  )?.__ONEKEY_JOTAI_COLD_START_SCOPE_KEY__;
}

export function sanitizeSwapProSelectTokenSnapshot(
  token: ISwapToken,
): ISwapToken {
  const {
    balanceParsed,
    price,
    fiatValue,
    reservationValue,
    accountAddress,
    ...stableToken
  } = token;
  return stableToken;
}

function sanitizeSwapStockPayTokenDisplaySnapshot(
  tokens: Record<string, ISwapToken>,
) {
  return Object.fromEntries(
    Object.entries(tokens).map(([scope, token]) => [
      scope,
      sanitizeSwapProSelectTokenSnapshot(token),
    ]),
  );
}

function memoizeSnapshotTransform<Value>(transform: (value: Value) => Value) {
  let source: Value;
  let snapshot: Value;
  return (value: Value) => {
    if (value !== source) {
      source = value;
      snapshot = transform(value);
    }
    return snapshot;
  };
}

const sanitizeSwapStockSelectedTokenColdStartSnapshot =
  memoizeSnapshotTransform((token: ISwapToken | undefined) =>
    token ? sanitizeSwapProSelectTokenSnapshot(token) : undefined,
  );
const sanitizeSwapProSelectedTokenColdStartSnapshot = memoizeSnapshotTransform(
  (token: ISwapToken | undefined) =>
    token ? sanitizeSwapProSelectTokenSnapshot(token) : undefined,
);
const sanitizeSwapStockPayTokenColdStartSnapshot = memoizeSnapshotTransform(
  sanitizeSwapStockPayTokenDisplaySnapshot,
);

export type ISwapQuoteEventErrorState = {
  message: string;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromTokenAmount?: string;
  isStock?: boolean;
  isMarketOpen?: boolean;
  eventId?: string;
};

// swap mev config
export const { atom: swapMevConfigAtom, use: useSwapMevConfigAtom } =
  contextAtom<{
    swapMevNetConfig: string[];
  }>({
    swapMevNetConfig: mevSwapNetworks,
  });

// swap bridge limit switch
export const { atom: swapTypeSwitchAtom, use: useSwapTypeSwitchAtom } =
  contextAtom<ESwapTabSwitchType>(ESwapTabSwitchType.SWAP, {
    coldStartCache: true,
    coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapTypeSwitchAtom,
  });

// swap networks & tokens
export const { atom: swapNetworks, use: useSwapNetworksAtom } = contextAtom<
  ISwapNetwork[]
>([]);

// Automatic default-pair resolution settles once per entry; failed uses local defaults.
export const {
  atom: swapDefaultConfigStatusAtom,
  use: useSwapDefaultConfigStatusAtom,
} = contextAtom<ISwapDefaultConfigStatus>('pending');

// Network refreshes continue after the automatic pair has chosen local defaults.
export const {
  atom: swapNetworkConfigStatusAtom,
  use: useSwapNetworkConfigStatusAtom,
} = contextAtom<ISwapDefaultConfigStatus>('pending');

export const {
  atom: swapNetworksIncludeAllNetworkAtom,
  use: useSwapNetworksIncludeAllNetworkAtom,
} = contextAtomComputed<ISwapNetwork[]>((get) => {
  let networks = get(swapNetworks());
  const swapType = get(swapTypeSwitchAtom());
  networks = networks.filter((net) => {
    if (swapType === ESwapTabSwitchType.LIMIT) {
      return net.supportLimit;
    }
    if (swapType === ESwapTabSwitchType.TWAP) {
      return isSwapTwapSupportedNetwork(net);
    }
    if (swapType === ESwapTabSwitchType.STOCK) {
      return net.supportStock;
    }
    return canNetworkEnterSwap(net);
  });
  const allNetwork = {
    networkId: getNetworkIdsMap().onekeyall,
    name: dangerAllNetworkRepresent.name,
    symbol: dangerAllNetworkRepresent.symbol,
    logoURI: dangerAllNetworkRepresent.logoURI,
    shortcode: dangerAllNetworkRepresent.shortcode,
    isAllNetworks: true,
  };
  return [allNetwork, ...networks];
});

// swap account
const EMPTY_RECIPIENT_ADDRESS = {
  networkId: undefined,
  address: undefined,
  accountInfo: undefined,
};

export const {
  atom: swapToAnotherAccountAddressAtom,
  use: useSwapToAnotherAccountAddressAtom,
} = contextAtom<{
  // Funding owns both recipient controls; other Swap surfaces use global settings.
  enabled?: boolean;
  // An explicit Reset opts this extension window out of the shared switch
  // until it selects another recipient. An untouched window still inherits it.
  selectionId?: string | null;
  showCustomRecipient?: boolean;
  networkId: string | undefined;
  address: string | undefined;
  accountInfo: IAccountSelectorActiveAccountInfo | undefined;
}>(EMPTY_RECIPIENT_ADDRESS);

export function useSwapToAnotherAccountSwitch() {
  const [recipient, setRecipient] = useSwapToAnotherAccountAddressAtom();
  const [settings, setSettings] = useSettingsAtom();
  const enabled =
    recipient.enabled ??
    (recipient.selectionId !== null && settings.swapToAnotherAccountSwitchOn);
  const isScoped = recipient.enabled !== undefined;
  const setEnabled = useCallback(
    (value: boolean) => {
      if (isScoped) {
        setRecipient((prev) => ({ ...prev, enabled: value }));
      } else if (platformEnv.isExtensionUi) {
        // The address stays local. Selecting it again starts a new selection.
        // Automatic resets (including account sync on refocus) must only clear
        // the selection from their own window.
        const selectionId = value ? generateUUID() : recipient.selectionId;
        if (!selectionId) return;
        if (value) setRecipient((prev) => ({ ...prev, selectionId }));
        // Resolve the UI proxy on interaction. Importing it here would
        // initialize the background API for every consumer of the Swap atoms.
        const service = appGlobals.$backgroundApiProxy.serviceSwap;
        const update = value
          ? service.selectSwapRecipient(selectionId)
          : service.clearSwapRecipientSelection(selectionId);
        void update.catch(() =>
          defaultLogger.app.error.log('Failed to update Swap recipient'),
        );
      } else {
        setSettings((prev) => ({
          ...prev,
          swapToAnotherAccountSwitchOn: value,
        }));
      }
    },
    [isScoped, recipient.selectionId, setRecipient, setSettings],
  );
  const resetRecipient = useCallback(() => {
    setEnabled(false);
    setRecipient((prev) => ({
      ...prev,
      ...(platformEnv.isExtensionUi && !isScoped ? { selectionId: null } : {}),
      ...EMPTY_RECIPIENT_ADDRESS,
    }));
  }, [isScoped, setEnabled, setRecipient]);
  return [enabled, setEnabled, resetRecipient] as const;
}

export function useSwapRecipientAddressSetting() {
  const [recipient, setRecipient] = useSwapToAnotherAccountAddressAtom();
  const [settings, setSettings] = useSettingsAtom();
  const isScoped = recipient.enabled !== undefined;
  const { swapIncognitoMode } = settings;
  const visible =
    recipient.showCustomRecipient ?? settings.swapEnableRecipientAddress;
  const setVisible = useCallback(
    (value: boolean) => {
      if (isScoped) {
        setRecipient((prev) => ({
          ...prev,
          showCustomRecipient: value,
          enabled: value || swapIncognitoMode ? prev.enabled : false,
        }));
      } else {
        setSettings((prev) =>
          buildSwapRecipientAddressSettingsUpdate(prev, value),
        );
      }
    },
    [isScoped, setRecipient, setSettings, swapIncognitoMode],
  );
  return [visible, setVisible] as const;
}

export function useSwapIncognitoModeSetting() {
  const [{ swapIncognitoMode }, setSettings] = useSettingsAtom();
  const [recipient, setRecipient] = useSwapToAnotherAccountAddressAtom();
  const [swapEnableRecipientAddress] = useSwapRecipientAddressSetting();
  const [swapToAnotherAccountSwitchOn, , resetRecipient] =
    useSwapToAnotherAccountSwitch();
  // Funding owns its switch locally and extension windows share a selection
  // through the background service. Only ordinary swaps own both settings.
  const usesGlobalRecipientSwitch =
    recipient.enabled === undefined && !platformEnv.isExtensionUi;
  const setSwapIncognitoMode = useCallback(
    (value: boolean) => {
      // Native reads the old settings until the background replies. A second
      // settings write from resetRecipient would restore the old privacy flag.
      setSettings((prev) => {
        if (prev.swapIncognitoMode === value) return prev;
        return usesGlobalRecipientSwitch
          ? buildSwapIncognitoSettingsUpdate(prev, value)
          : { ...prev, swapIncognitoMode: value };
      });
      if (value || swapEnableRecipientAddress) return;
      if (usesGlobalRecipientSwitch) {
        setRecipient((prev) => ({ ...prev, ...EMPTY_RECIPIENT_ADDRESS }));
      } else {
        resetRecipient();
      }
    },
    [
      resetRecipient,
      setRecipient,
      setSettings,
      usesGlobalRecipientSwitch,
      swapEnableRecipientAddress,
    ],
  );
  return {
    swapIncognitoMode,
    setSwapIncognitoMode,
    swapEnableRecipientAddress,
    swapToAnotherAccountSwitchOn,
    recipientAddress: recipient.address,
  };
}

// swap select token
export const {
  atom: swapSelectFromTokenAtom,
  use: useSwapSelectFromTokenAtom,
} = contextAtom<ISwapToken | undefined>(undefined, {
  coldStartCache: true,
  coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectFromTokenAtom,
  coldStartCacheTransform: (token) => token && normalizeXmrSwapToken(token),
});

export const { atom: swapSelectToTokenAtom, use: useSwapSelectToTokenAtom } =
  contextAtom<ISwapToken | undefined>(undefined, {
    coldStartCache: true,
    coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectToTokenAtom,
    coldStartCacheTransform: (token) => token && normalizeXmrSwapToken(token),
  });

export type ISwapTokenPair = { fromToken: ISwapToken; toToken: ISwapToken };

export const {
  atom: swapTabPrefillEditRevisionAtom,
  use: useSwapTabPrefillEditRevisionAtom,
} = contextAtom(0);

export function useGetSwapTabPrefillEditRevision() {
  const { store } = useContextData();
  return useCallback(
    () => store?.get(swapTabPrefillEditRevisionAtom()) ?? 0,
    [store],
  );
}

// The pair last picked from the "Recent trades" chips, so an order can report
// whether it still trades that pair.
export const { atom: swapRecentTokenPairSelectionAtom } = contextAtom<
  ISwapTokenPair | undefined
>(undefined);

// Bumped by every user token pick (not by automatic syncs), so a Stock
// "Recent trades" pick still waiting on its sync knows if it was superseded.
export const { atom: swapRecentTokenPairPickGenerationAtom } =
  contextAtom<number>(0);

export const {
  atom: swapLastNonLimitSelectedTokensAtom,
  use: useSwapLastNonLimitSelectedTokensAtom,
} = contextAtom<
  | {
      sourceSwapType?: ESwapTabSwitchType;
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
    }
  | undefined
>(undefined);

// Only the Market selection restored before network support was known.
export const {
  atom: swapPendingMarketPairAtom,
  use: useSwapPendingMarketPairAtom,
} = contextAtom<
  { fromKey: string; toKey: string; editRevision: number } | undefined
>(undefined);

export const {
  atom: swapMarketPairBlockedAtom,
  use: useSwapMarketPairBlockedAtom,
} = contextAtomComputed((get) => {
  const pair = get(swapPendingMarketPairAtom());
  return Boolean(
    pair?.fromKey &&
    pair.toKey &&
    get(swapTypeSwitchAtom()) === ESwapTabSwitchType.SWAP &&
    pair.fromKey === getTokenIdentityKey(get(swapSelectFromTokenAtom())) &&
    pair.toKey === getTokenIdentityKey(get(swapSelectToTokenAtom())),
  );
});

// A Review can outlive the form that opened it. Invalidate it on the store
// transition, even if the next render already sees a supported replacement.
export function useSwapMarketReviewGuard(closeReview: () => void) {
  const { store } = useContextData();
  const isBlocked = useCallback(
    () => store?.get(swapMarketPairBlockedAtom()),
    [store],
  );
  useLayoutEffect(
    () =>
      store?.sub(swapMarketPairBlockedAtom(), () => {
        if (isBlocked()) closeReview();
      }),
    [store, isBlocked, closeReview],
  );
  return isBlocked;
}

export const {
  atom: swapStockExecutionTokenSyncIdAtom,
  use: useSwapStockExecutionTokenSyncIdAtom,
} = contextAtom<number>(0);

export const {
  atom: swapStockExecutionTokensAtom,
  use: useSwapStockExecutionTokensAtom,
} = contextAtom<
  | {
      syncId: number;
      fromToken: ISwapToken;
      toToken: ISwapToken;
    }
  | undefined
>(undefined);

export const {
  atom: swapStockSelectedTokenAtom,
  use: useSwapStockSelectedTokenAtom,
} = contextAtom<ISwapToken | undefined>(undefined, {
  // Display-only Stock identity. Ordinary Swap execution resets must not clear
  // it; realtime market/pay-token readiness still gates quote and execution.
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockSelectedTokenAtom,
  coldStartCacheTransform: sanitizeSwapStockSelectedTokenColdStartSnapshot,
});

export const {
  atom: swapSelectedTokensColdStartContextAtom,
  use: useSwapSelectedTokensColdStartContextAtom,
} = contextAtom<ISwapSelectedTokensColdStartContext | undefined>(undefined, {
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectedTokensColdStartContextAtom,
});

export const {
  atom: swapStockPayTokenPreferenceAtom,
  use: useSwapStockPayTokenPreferenceAtom,
} = contextAtom<Record<string, string>>(
  {},
  {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockPayTokenPreferenceAtom,
  },
);

export const {
  atom: swapStockPayTokenDisplayAtom,
  use: useSwapStockPayTokenDisplayAtom,
} = contextAtom<Record<string, ISwapToken>>(
  {},
  {
    // Account-scoped Stock pay-token seeds are display-only. Live speed config
    // and token details still gate selection, quote, and execution.
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockPayTokenDisplayAtom,
    coldStartCacheTransform: sanitizeSwapStockPayTokenColdStartSnapshot,
  },
);

export const {
  atom: swapBalanceDisplayCacheAtom,
  use: useSwapBalanceDisplayCacheAtom,
} = contextAtom<ISwapBalanceDisplayCache>(EMPTY_SWAP_BALANCE_DISPLAY_CACHE, {
  // Last-good, owner-scoped balance values are for first-frame display only.
  // Quote, Max, review, build, and send continue to use live balance state.
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapBalanceDisplayCacheAtom,
});

export const {
  atom: swapStockBalanceDisplayCacheAtom,
  use: useSwapStockBalanceDisplayCacheAtom,
} = contextAtom<ISwapBalanceDisplayCache>(EMPTY_SWAP_BALANCE_DISPLAY_CACHE, {
  // Stock keeps its own display cache so channel transitions can never replace
  // the ordinary Swap first-frame balance.
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockBalanceDisplayCacheAtom,
});

export const {
  atom: swapInitialSelectedTokensSyncedAtom,
  use: useSwapInitialSelectedTokensSyncedAtom,
} = contextAtom<boolean>(false);

// True while a stock funding entry is still looking up its source token, so
// the pay side stays a skeleton instead of offering an empty selector.
export const {
  atom: swapStockFundingSourceLoadingAtom,
  use: useSwapStockFundingSourceLoadingAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapSwapModalSelectFromTokenAtom,
  use: useSwapModalSelectFromTokenAtom,
} = contextAtom<ISwapToken | undefined>(undefined);

export const {
  atom: swapSwapModalSelectToTokenAtom,
  use: useSwapModalSelectToTokenAtom,
} = contextAtom<ISwapToken | undefined>(undefined);

export type ISwapTokenAmountState = {
  value: string;
  isInput: boolean;
  maxAmountSnapshot?: ISwapMaxAmountSnapshot;
};

export type ISwapInputAmountDraft = {
  fromTokenAmount: ISwapTokenAmountState;
  toTokenAmount: ISwapTokenAmountState;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
};

export const {
  atom: swapFromTokenAmountAtom,
  use: useSwapFromTokenAmountAtom,
} = contextAtom<ISwapTokenAmountState>({
  value: '',
  isInput: false,
});

export const { atom: swapToTokenAmountAtom, use: useSwapToTokenAmountAtom } =
  contextAtom<ISwapTokenAmountState>({
    value: '',
    isInput: false,
  });

export const {
  atom: swapInputAmountDraftsAtom,
  use: useSwapInputAmountDraftsAtom,
} = contextAtom<Partial<Record<ESwapTabSwitchType, ISwapInputAmountDraft>>>({});

export const {
  atom: swapSelectedFromTokenBalanceAtom,
  use: useSwapSelectedFromTokenBalanceAtom,
} = contextAtom('');

export const {
  atom: swapStockSelectedFromTokenBalanceAtom,
  use: useSwapStockSelectedFromTokenBalanceAtom,
} = contextAtom('');

export const {
  atom: swapActiveSelectedFromTokenBalanceAtom,
  use: useSwapActiveSelectedFromTokenBalanceAtom,
} = contextAtomComputed((get) =>
  get(swapTypeSwitchAtom()) === ESwapTabSwitchType.STOCK
    ? get(swapStockSelectedFromTokenBalanceAtom())
    : get(swapSelectedFromTokenBalanceAtom()),
);

export const {
  atom: swapSelectedToTokenBalanceAtom,
  use: useSwapSelectedToTokenBalanceAtom,
} = contextAtom('');

// swap quote
export const {
  atom: swapManualSelectQuoteProvidersAtom,
  use: useSwapManualSelectQuoteProvidersAtom,
} = contextAtom<ISwapQuoteSelectionIntent | undefined>(undefined);

export const { atom: swapQuoteListAtom, use: useSwapQuoteListAtom } =
  contextAtom<IFetchQuoteResult[]>([]);

export const { atom: swapProviderSortAtom, use: useSwapProviderSortAtom } =
  contextAtom<ESwapProviderSort>(ESwapProviderSort.RECOMMENDED);

export const {
  atom: swapQuoteActionLockAtom,
  use: useSwapQuoteActionLockAtom,
} = contextAtom<{
  type?: ESwapTabSwitchType;
  source?: ESwapQuoteSource;
  actionLock: boolean;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromTokenAmount?: string;
  toTokenAmount?: string;
  rawFromTokenAmount?: string;
  rawToTokenAmount?: string;
  scaledLimitPriceKey?: string;
  maxAmountSnapshot?: ISwapMaxAmountSnapshot;
  accountId?: string;
  kind?: ESwapQuoteKind;
  address?: string;
  receivingAddress?: string;
  quoteRequestId?: string;
  streamStartedAt?: number;
  manualRefresh?: boolean;
  hasMultiplierMismatch?: boolean;
  multiplierMismatch?: { from: boolean; to: boolean };
  slippageItem?: { key: ESwapSlippageSegmentKey; value: number };
  incognito?: boolean;
}>({ actionLock: false });

export type ISwapQuoteActionArgs = [
  slippageItem: { key: ESwapSlippageSegmentKey; value: number },
  address?: string,
  accountId?: string,
  blockNumber?: number,
  isAutomaticRefresh?: boolean,
  kind?: ESwapQuoteKind,
  reQuote?: boolean,
  receivingAddress?: string,
  incognito?: boolean,
  quoteOverride?: {
    fromToken: ISwapToken;
    toToken: ISwapToken;
    fromTokenAmount: string;
    toTokenAmount?: string;
    maxAmountSnapshot?: ISwapMaxAmountSnapshot;
    type: ESwapTabSwitchType;
    source?: ESwapQuoteSource;
    manualRefresh?: boolean;
    rawAmounts?: {
      fromTokenAmount: string;
      toTokenAmount?: string;
    };
  },
];

export const { atom: swapDeferredQuoteAtom, use: useSwapDeferredQuoteAtom } =
  contextAtom<
    | {
        args: ISwapQuoteActionArgs;
        type: ESwapTabSwitchType;
        fromToken: ISwapToken;
        toToken: ISwapToken;
        kind: ESwapQuoteKind;
        amount: string;
        address?: string;
        accountId?: string;
        receivingAddress?: string;
        maxAmountSnapshot?: ISwapMaxAmountSnapshot;
        usesQuoteSnapshot: boolean;
      }
    | undefined
  >(undefined);

export const {
  atom: swapQuoteIntervalCountAtom,
  use: useSwapQuoteIntervalCountAtom,
} = contextAtom<number>(0);

export const {
  atom: swapQuoteAutoRefreshTimerAtom,
  use: useSwapQuoteAutoRefreshTimerAtom,
} = contextAtom<ReturnType<typeof setTimeout> | undefined>(undefined);

export const { atom: swapWarningRequestIdAtom } = contextAtom<number>(0);

export const {
  atom: swapQuoteEventTotalCountAtom,
  use: useSwapQuoteEventTotalCountAtom,
} = contextAtom<ISwapQuoteEventTotalCount>({
  count: 0,
});

export const {
  atom: swapQuoteEventCompletedAtom,
  use: useSwapQuoteEventCompletedAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapQuoteCurrentEventProviderKeysAtom,
  use: useSwapQuoteCurrentEventProviderKeysAtom,
} = contextAtom<string[]>([]);

export const {
  atom: swapQuoteCurrentEventReceivedCountAtom,
  use: useSwapQuoteCurrentEventReceivedCountAtom,
} = contextAtom<number>(0);

export const {
  atom: swapShouldRefreshQuoteAtom,
  use: useSwapShouldRefreshQuoteAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapQuoteCurrentEventListAtom,
  use: useSwapQuoteCurrentEventListAtom,
} = contextAtomComputed<IFetchQuoteResult[]>((get) => {
  const list = get(swapQuoteListAtom());
  const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
  const currentEventProviderKeys = get(swapQuoteCurrentEventProviderKeysAtom());
  return selectSwapCurrentEventQuotes({
    quotes: list,
    quoteEventTotalCount,
    currentEventProviderKeys,
  });
});

export const {
  atom: swapSortedQuoteListAtom,
  use: useSwapSortedQuoteListAtom,
} = contextAtomComputed<IFetchQuoteResult[]>((get) => {
  const list = get(swapQuoteCurrentEventListAtom());
  const fromTokenAmount = get(swapFromTokenAmountAtom());
  const quoteActionLock = get(swapQuoteActionLockAtom());
  const sortType = get(swapProviderSortAtom());
  return sortSwapQuotes(list, {
    sort: sortType,
    fromTokenAmount:
      quoteActionLock.rawFromTokenAmount ??
      quoteActionLock.fromTokenAmount ??
      fromTokenAmount.value,
  });
});

export const {
  atom: swapQuoteCurrentSelectAtom,
  use: useSwapQuoteCurrentSelectAtom,
} = contextAtomComputed((get) => {
  if (get(swapMarketPairBlockedAtom())) return undefined;
  const list = get(swapQuoteCurrentEventListAtom());
  const fromTokenAmount = get(swapFromTokenAmountAtom());
  const toTokenAmount = get(swapToTokenAmountAtom());
  const swapTypeSwitch = get(swapTypeSwitchAtom());
  const quoteActionLock = get(swapQuoteActionLockAtom());
  const activeFromTokenAmount =
    quoteActionLock.rawFromTokenAmount ??
    quoteActionLock.fromTokenAmount ??
    fromTokenAmount.value;
  const activeToTokenAmount =
    quoteActionLock.rawToTokenAmount ??
    quoteActionLock.toTokenAmount ??
    toTokenAmount.value;
  const activeSwapType = quoteActionLock.type ?? swapTypeSwitch;
  const selectionIntent = get(swapManualSelectQuoteProvidersAtom());
  const quoteEventTotalCount = get(swapQuoteEventTotalCountAtom());
  const quoteEventCompleted = get(swapQuoteEventCompletedAtom());
  const currentEventProviderKeys = get(swapQuoteCurrentEventProviderKeysAtom());
  const recommendedSortedList = sortSwapQuotes(list, {
    sort: ESwapProviderSort.RECOMMENDED,
    fromTokenAmount: activeFromTokenAmount,
  });
  const currentEventSortedQuotes =
    activeSwapType === ESwapTabSwitchType.STOCK
      ? recommendedSortedList.filter((quote) =>
          isStockQuoteInputAmountMatched({
            quote,
            fromAmount: activeFromTokenAmount,
            toAmount: activeToTokenAmount,
          }),
        )
      : recommendedSortedList;
  return selectSwapCurrentQuote({
    currentEventSortedQuotes,
    selectionIntent: selectionIntent ?? undefined,
    quoteEventTotalCount,
    currentEventProviderKeys,
    quoteEventCompleted,
    deferNonActionableQuoteUntilEventSettled:
      activeSwapType === ESwapTabSwitchType.STOCK ||
      quoteActionLock.source === ESwapQuoteSource.MARKET,
  });
});

export const { atom: swapQuoteFetchingAtom, use: useSwapQuoteFetchingAtom } =
  contextAtom<boolean>(false);

export const {
  atom: swapSelectTokenDetailFetchingAtom,
  use: useSwapSelectTokenDetailFetchingAtom,
} = contextAtom<Record<ESwapDirectionType, boolean>>({
  from: false,
  to: false,
});

export const {
  atom: swapSelectedTokenBalanceRefreshRequestedAtom,
  use: useSwapSelectedTokenBalanceRefreshRequestedAtom,
} = contextAtom<Record<ESwapDirectionType, boolean>>({
  from: false,
  to: false,
});

export const { use: useSwapStockFromAccountRefreshAtom } = contextAtom<
  { scopeKey: string; revision: number } | undefined
>(undefined);

export const { atom: swapTokenMultiplierLookupFailureAtom } = contextAtom<
  Partial<Record<ESwapDirectionType, ISwapToken>>
>({});

function getSwapDirectionMultiplierStatus(
  get: <Value>(atom: import('jotai').Atom<Value>) => Value,
  direction: 'from' | 'to',
): 'ready' | 'checking' | 'failed' {
  const swapType = get(swapTypeSwitchAtom());
  if (
    swapType !== ESwapTabSwitchType.SWAP &&
    swapType !== ESwapTabSwitchType.BRIDGE
  ) {
    return 'ready';
  }
  const token =
    direction === 'from'
      ? get(swapSelectFromTokenAtom())
      : get(swapSelectToTokenAtom());
  if (
    !token ||
    token.isNative ||
    !tokenRebaseUtils.supportsBalanceMultiplierLookup(token)
  ) {
    return 'ready';
  }
  const requested = get(swapSelectedTokenBalanceRefreshRequestedAtom());
  const fetching = get(swapSelectTokenDetailFetchingAtom());
  if (requested[direction] || fetching[direction]) {
    return 'checking';
  }
  const failed = get(swapTokenMultiplierLookupFailureAtom());
  if (equalTokenNoCaseSensitive({ token1: token, token2: failed[direction] })) {
    return 'failed';
  }
  if (tokenRebaseUtils.needsBalanceMultiplierLookup(token)) {
    return 'checking';
  }
  return 'ready';
}

export const {
  atom: swapSelectedFromTokenMultiplierStatusAtom,
  use: useSwapSelectedFromTokenMultiplierStatusAtom,
} = contextAtomComputed<'ready' | 'checking' | 'failed'>((get) =>
  getSwapDirectionMultiplierStatus(get, 'from'),
);

export const {
  atom: swapSelectedTokenMultiplierStatusAtom,
  use: useSwapSelectedTokenMultiplierStatusAtom,
} = contextAtomComputed<'ready' | 'checking' | 'failed'>((get) => {
  const fromStatus = getSwapDirectionMultiplierStatus(get, 'from');
  const toStatus = getSwapDirectionMultiplierStatus(get, 'to');
  if (fromStatus === 'checking' || toStatus === 'checking') {
    return 'checking';
  }
  if (fromStatus === 'failed' || toStatus === 'failed') {
    return 'failed';
  }
  return 'ready';
});

// Bookkeeping for the stored From/To balance: which token + account it was
// fetched for (see buildSwapBalanceOwner in swapBalanceOwnerUtils), and whether
// the stored figure is only a fallback (the fetch failed, or the response
// carried no balance) rather than an authoritative amount; callers must not
// read such a '0' as a real zero. A reload for the same owner keeps the figure
// on screen while it refreshes; a different owner clears it so a stale number
// is never shown for the new selection, and readers ignore a figure whose
// owner is not the current selection (resolveVerifiedSwapBalance).
export interface ISwapSelectedTokenBalanceMeta {
  tokenKey?: string;
  // Lower-cased; only ever compared with itself.
  accountAddress?: string;
  // Network-agnostic account identity (wallet + indexed/db account) the figure
  // was fetched for; see buildSwapBalanceAccountIdentity. It decides before the
  // address resolves, so another account never inherits this figure while its
  // own cross-network lookup is still pending.
  accountIdentity?: string;
  unverified: boolean;
}
export const EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META: ISwapSelectedTokenBalanceMeta =
  { unverified: false };
export const {
  atom: swapSelectedTokenBalanceMetaAtom,
  use: useSwapSelectedTokenBalanceMetaAtom,
} = contextAtom<Record<ESwapDirectionType, ISwapSelectedTokenBalanceMeta>>({
  from: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
  to: EMPTY_SWAP_SELECTED_TOKEN_BALANCE_META,
});

export const { atom: swapSelectTokenDetailRequestIdAtom } = contextAtom<
  Record<ESwapDirectionType, number>
>({ from: 0, to: 0 });

export const { atom: swapSelectTokenPriceRevisionAtom } = contextAtom<
  Record<ESwapDirectionType, number>
>({ from: 0, to: 0 });

export const { atom: swapSelectTokenMultiplierRevisionAtom } = contextAtom<
  Record<ESwapDirectionType, number>
>({ from: 0, to: 0 });

export const {
  atom: swapSilenceQuoteLoading,
  use: useSwapSilenceQuoteLoading,
} = contextAtom<boolean>(false);

export const {
  atom: swapProviderSupportReceiveAddressAtom,
  use: useSwapProviderSupportReceiveAddressAtom,
} = contextAtomComputed((get) => {
  const quoteResult = get(swapQuoteCurrentSelectAtom());
  if (!quoteResult) {
    return true;
  }
  return (
    !quoteResult.unSupportReceiveAddressDifferent && !quoteResult.isWrapped
  );
});

// swap limit price rate
export const {
  atom: swapLimitPriceUseRateAtom,
  use: useSwapLimitPriceUseRateAtom,
} = contextAtom<ISwapLimitPriceInput>({
  fromToken: undefined,
  toToken: undefined,
});

export const {
  atom: limitOrderMarketPriceAtom,
  use: useLimitOrderMarketPriceAtom,
} = contextAtom<{
  fromTokenPriceInfo?: {
    tokenInfo: ISwapToken;
    price: string;
  };
  toTokenPriceInfo?: {
    tokenInfo: ISwapToken;
    price: string;
  };
}>({});

export const {
  atom: swapLimitExpirationTimeAtom,
  use: useSwapLimitExpirationTimeAtom,
} = contextAtom<{ label: string; value: string }>({
  label: '',
  value: defaultLimitExpirationTime.toString(),
});

export const {
  atom: swapLimitPriceRateReverseAtom,
  use: useSwapLimitPriceRateReverseAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapLimitPriceFromAmountAtom,
  use: useSwapLimitPriceFromAmountAtom,
} = contextAtomComputed((get) => {
  const swapType = get(swapTypeSwitchAtom());
  const toTokenAmount = get(swapToTokenAmountAtom());
  const limitPriceUseRate = get(swapLimitPriceUseRateAtom());
  if (
    limitPriceUseRate.rate &&
    limitPriceUseRate.reverseRate &&
    swapType === ESwapTabSwitchType.LIMIT
  ) {
    if (toTokenAmount.value && toTokenAmount.isInput) {
      const pair = readSwapLimitSelectedPair(get);
      const price = getScaledSwapLimitPrice(
        limitPriceUseRate,
        pair.fromToken,
        pair.toToken,
      );
      if (price && pair.fromToken && pair.toToken) {
        const amounts = getScaledSwapLimitAmounts({
          fromToken: pair.fromToken,
          toToken: pair.toToken,
          kind: ESwapQuoteKind.BUY,
          input: toTokenAmount.value,
          price,
        });
        return amounts
          ? (getSwapDisplayAmount(
              amounts.fromTokenAmount,
              pair.fromToken.balanceMultiplier,
            ) ?? '')
          : '';
      }
      const { fromToken, reverseRate } = limitPriceUseRate;
      const toAmount = new BigNumber(toTokenAmount.value);
      const fromAmountBN = new BigNumber(toAmount).multipliedBy(reverseRate);
      const fromAmount = fromAmountBN
        .decimalPlaces(
          Number(
            getSwapDisplayDecimals(
              fromToken?.decimals,
              fromToken?.balanceMultiplier,
            ) ?? LIMIT_PRICE_DEFAULT_DECIMALS,
          ),
          BigNumber.ROUND_HALF_UP,
        )
        .toFixed();
      return fromAmount;
    }
  }
  return '';
});

export const {
  atom: swapLimitPriceToAmountAtom,
  use: useSwapLimitPriceToAmountAtom,
} = contextAtomComputed((get) => {
  const swapType = get(swapTypeSwitchAtom());
  const fromTokenAmount = get(swapFromTokenAmountAtom());
  const limitPriceUseRate = get(swapLimitPriceUseRateAtom());
  if (
    limitPriceUseRate.rate &&
    limitPriceUseRate.reverseRate &&
    swapType === ESwapTabSwitchType.LIMIT
  ) {
    if (fromTokenAmount.value && fromTokenAmount.isInput) {
      const pair = readSwapLimitSelectedPair(get);
      const price = getScaledSwapLimitPrice(
        limitPriceUseRate,
        pair.fromToken,
        pair.toToken,
      );
      if (price && pair.fromToken && pair.toToken) {
        const amounts = getScaledSwapLimitAmounts({
          fromToken: pair.fromToken,
          toToken: pair.toToken,
          kind: ESwapQuoteKind.SELL,
          input: fromTokenAmount.value,
          price,
        });
        return amounts
          ? (getSwapDisplayAmount(
              amounts.toTokenAmount,
              pair.toToken.balanceMultiplier,
            ) ?? '')
          : '';
      }
      const { toToken, rate } = limitPriceUseRate;
      const fromAmount = new BigNumber(fromTokenAmount.value);
      const toAmountBN = new BigNumber(fromAmount).multipliedBy(rate);
      const toAmount = toAmountBN
        .decimalPlaces(
          Number(
            getSwapDisplayDecimals(
              toToken?.decimals,
              toToken?.balanceMultiplier,
            ) ?? LIMIT_PRICE_DEFAULT_DECIMALS,
          ),
          BigNumber.ROUND_HALF_UP,
        )
        .toFixed();
      return toAmount;
    }
  }
  return '';
});

export const {
  atom: swapLimitPartiallyFillAtom,
  use: useSwapLimitPartiallyFillAtom,
} = contextAtom<{ label: string; value: boolean }>({
  label: '',
  value: true,
});

// swap state
export const { atom: swapAlertsAtom, use: useSwapAlertsAtom } = contextAtom<{
  states: ISwapAlertState[];
  quoteId: string;
}>({ states: [], quoteId: '' });

export const {
  atom: swapQuoteEventErrorAtom,
  use: useSwapQuoteEventErrorAtom,
} = contextAtom<ISwapQuoteEventErrorState | undefined>(undefined);

export const { atom: rateDifferenceAtom, use: useRateDifferenceAtom } =
  contextAtom<{ value: string; unit: ESwapRateDifferenceUnit } | undefined>(
    undefined,
  );

// swap approve
export const {
  atom: swapQuoteApproveAllowanceUnLimitAtom,
  use: useSwapQuoteApproveAllowanceUnLimitAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapApproveAllowanceSelectOpenAtom,
  use: useSwapApproveAllowanceSelectOpenAtom,
} = contextAtom<boolean>(false);

// swap slippage
export const {
  atom: swapAutoSlippageSuggestedValueAtom,
  use: useSwapAutoSlippageSuggestedValueAtom,
} = contextAtom<ISwapAutoSlippageSuggestedValue | undefined>(undefined);

export const {
  atom: swapSlippageDialogOpeningAtom,
  use: useSwapSlippageDialogOpeningAtom,
} = contextAtom<{ status: boolean; flag?: string }>({ status: false });

// swap build_tx
export const {
  atom: swapBuildTxFetchingAtom,
  use: useSwapBuildTxFetchingAtom,
} = contextAtom<boolean>(false);

export const { atom: swapStepsAtom, use: useSwapStepsAtom } = contextAtom<{
  steps: ISwapStep[];
  preSwapData: ISwapPreSwapData;
  quoteResult?: IFetchQuoteResult;
}>({
  steps: [],
  preSwapData: {},
});

export const {
  atom: swapStepNetFeeLevelAtom,
  use: useSwapStepNetFeeLevelAtom,
} = contextAtom<{
  networkFeeLevel: ESwapNetworkFeeLevel;
  customPriorityFee?: ICustomPriorityFeeOverride;
}>({
  networkFeeLevel: ESwapNetworkFeeLevel.MEDIUM,
});

// Session-scoped slippage override sourced from Market preset. When set, takes
// precedence over the global persisted swap slippage in
// `useSwapSlippagePercentageModeInfo`. Cleanup is owned by the component that
// installed it (e.g. `useMarketPresetSwapOverridesEffect`).
export const {
  atom: swapSlippageOverrideAtom,
  use: useSwapSlippageOverrideAtom,
} = contextAtom<
  | {
      key: ESwapSlippageSegmentKey;
      value?: number;
    }
  | undefined
>(undefined);

export const {
  atom: swapSelectTokenNetworkAtom,
  use: useSwapSelectTokenNetworkAtom,
} = contextAtom<ISwapNetwork | undefined>(undefined);

export type ISwapTipsState = {
  tips?: ISwapTips;
  status: 'unknown' | 'ready' | 'empty';
  updatedAt: number;
};

// swap tips
export const { atom: swapTipsAtom, use: useSwapTipsAtom } =
  contextAtom<ISwapTipsState>(
    {
      status: 'unknown',
      updatedAt: 0,
    },
    {
      coldStartCache: true,
      coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapTipsStateAtom,
    },
  );

export const {
  atom: swapNativeTokenReserveGasAtom,
  use: useSwapNativeTokenReserveGasAtom,
} = contextAtom<ISwapNativeTokenReserveGas[]>([]);

// swap pro
export const { atom: swapProSelectTokenAtom, use: useSwapProSelectTokenAtom } =
  contextAtom<ISwapToken | undefined>(undefined, {
    coldStartCache: true,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapProSelectTokenAtom,
    coldStartCacheTransform: sanitizeSwapProSelectedTokenColdStartSnapshot,
  });

export const { atom: swapProUserSelectedTokenAtom } = contextAtom<
  ISwapToken | undefined
>(undefined);

export const { atom: swapProDirectionAtom, use: useSwapProDirectionAtom } =
  contextAtom<ESwapDirection>(ESwapDirection.BUY);

export const { atom: swapProTradeTypeAtom, use: useSwapProTradeTypeAtom } =
  contextAtom<ESwapProTradeType>(ESwapProTradeType.MARKET);

export const {
  atom: swapProInputAmountStateAtom,
  use: useSwapProInputAmountStateAtom,
} = contextAtom<ISwapTokenAmountState>({ value: '', isInput: false });

export function useSwapProInputAmountAtom() {
  const [input, setInput] = useSwapProInputAmountStateAtom();
  const setAmount = useCallback(
    (value: string, maxAmountSnapshot?: ISwapMaxAmountSnapshot) =>
      setInput({ value, isInput: true, maxAmountSnapshot }),
    [setInput],
  );
  return [input.value, setAmount, input.maxAmountSnapshot] as const;
}

export const {
  atom: swapProUseSelectBuyTokenAtom,
  use: useSwapProUseSelectBuyTokenAtom,
} = contextAtom<IToken | undefined>(undefined);

export const { atom: swapProSellToTokenAtom, use: useSwapProSellToTokenAtom } =
  contextAtom<IToken | undefined>(undefined);

export const {
  atom: swapProTokenMarketDetailInfoAtom,
  use: useSwapProTokenMarketDetailInfoAtom,
} = contextAtom<IMarketTokenDetail | undefined>(undefined);

export const {
  atom: swapProTokenDetailWebsocketAtom,
  use: useSwapProTokenDetailWebsocketAtom,
} = contextAtom<IMarketTokenDetailWebsocket | undefined>(undefined);

export const {
  atom: swapProTokenMarketDetailInfoLoadingAtom,
  use: useSwapProTokenMarketDetailInfoLoadingAtom,
} = contextAtom<boolean>(false);

const DEFAULT_TIME_RANGE = ESwapProTimeRange.TWENTY_FOUR_HOURS;
export const defaultTimeRangeItem =
  swapProTimeRangeItems.find((item) => item.value === DEFAULT_TIME_RANGE) ??
  swapProTimeRangeItems[swapProTimeRangeItems.length - 1];

export const { atom: swapProTimeRangeAtom, use: useSwapProTimeRangeAtom } =
  contextAtom<{ label: string; value: ESwapProTimeRange }>({
    label: defaultTimeRangeItem.label,
    value: defaultTimeRangeItem.value,
  });

export function buildSwapProPositionsOwnerKey({
  accountId,
  networkIdsKey,
  currencyId,
  stockOnly,
}: {
  accountId?: string;
  networkIdsKey: string;
  currencyId: string;
  stockOnly?: boolean;
}) {
  if (!accountId || !networkIdsKey || !currencyId) {
    return '';
  }
  const baseKey = `${accountId}__${networkIdsKey}__${currencyId.toLowerCase()}`;
  return stockOnly ? `${baseKey}__stock` : baseKey;
}

export const {
  atom: swapProPositionsCacheAtom,
  use: useSwapProPositionsCacheAtom,
} = contextAtom<ISwapProPositionsCache>(EMPTY_SWAP_PRO_POSITIONS_CACHE, {
  coldStartCache: true,
  coldStartCacheKey:
    CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapProPositionsCacheAtom,
});

export const {
  atom: swapProPositionsRuntimeDataAtom,
  use: useSwapProPositionsRuntimeDataAtom,
} = contextAtom<ISwapProPositionsRuntimeData>({});

export const {
  atom: swapProPositionsRequestIdAtom,
  use: useSwapProPositionsRequestIdAtom,
} = contextAtom<number>(0);

export const {
  atom: swapProPositionsRequestIdsAtom,
  use: useSwapProPositionsRequestIdsAtom,
} = contextAtom<Record<string, number>>({});

export const { atom: swapProTokenBalanceRequestIdAtom } =
  contextAtom<number>(0);

export const { atom: swapProReceiveDetailRequestsAtom } = contextAtom<
  Record<ESwapDirection, { revision: number; failedToken?: ISwapToken }>
>({
  [ESwapDirection.BUY]: { revision: 0 },
  [ESwapDirection.SELL]: { revision: 0 },
});

export const {
  atom: swapProReceiveMultiplierLookupFailedAtom,
  use: useSwapProReceiveMultiplierLookupFailedAtom,
} = contextAtomComputed((get) => {
  const direction = get(swapProDirectionAtom());
  const token = get(
    direction === ESwapDirection.BUY
      ? swapProSelectTokenAtom()
      : swapProSellToTokenAtom(),
  );
  const { failedToken } = get(swapProReceiveDetailRequestsAtom())[direction];
  return Boolean(
    token &&
    token.decimals === failedToken?.decimals &&
    equalTokenNoCaseSensitive({ token1: token, token2: failedToken }) &&
    tokenRebaseUtils.needsBalanceMultiplierLookup(token),
  );
});

export const {
  atom: swapProTokenBalanceLoadingAtom,
  use: useSwapProTokenBalanceLoadingAtom,
} = contextAtom<boolean>(false);

export const { atom: swapProTokenValueAtom, use: useSwapProTokenValueAtom } =
  contextAtom<string>('');

// Limit orders being cancelled, by order id: the same order can be listed
// twice on one page.
export const {
  atom: swapLimitOrdersCancelingAtom,
  use: useSwapLimitOrdersCancelingAtom,
} = contextAtom<Record<string, boolean>>({});

export const {
  atom: swapProLimitPriceValueAtom,
  use: useSwapProLimitPriceValueAtom,
} = contextAtom<string>('');

export const {
  atom: swapProTokenSupportLimitAtom,
  use: useSwapProTokenSupportLimitAtom,
} = contextAtomComputed((get) => {
  const swapProSelectToken = get(swapProSelectTokenAtom());
  const swapSupportNetworks = get(swapNetworks());
  const swapSupportLimitNetworks = swapSupportNetworks.filter(
    (net) => net.supportLimit,
  );
  return !!swapSupportLimitNetworks.find(
    (net) => net.networkId === swapProSelectToken?.networkId,
  );
});

export const { atom: swapProErrorAlertAtom, use: useSwapProErrorAlertAtom } =
  contextAtom<
    | { type: 'warning' | 'critical'; title: string; message?: string }
    | undefined
  >(undefined);

function readSwapLimitSelectedPair(get: import('jotai').Getter) {
  if (get(swapProTradeTypeAtom()) === ESwapProTradeType.LIMIT) {
    const selected = get(swapProSelectTokenAtom());
    return get(swapProDirectionAtom()) === ESwapDirection.BUY
      ? { fromToken: get(swapProUseSelectBuyTokenAtom()), toToken: selected }
      : { fromToken: selected, toToken: get(swapProSellToTokenAtom()) };
  }
  return {
    fromToken: get(swapSelectFromTokenAtom()),
    toToken: get(swapSelectToTokenAtom()),
  };
}

export const {
  atom: swapLimitPriceMarketPriceAtom,
  use: useSwapLimitPriceMarketPriceAtom,
} = contextAtomComputed<ISwapLimitPriceInfo>((get) => {
  const limitOrderMarketPrice = get(limitOrderMarketPriceAtom());
  const { fromTokenPriceInfo, toTokenPriceInfo } = limitOrderMarketPrice;
  const { fromToken, toToken } = readSwapLimitSelectedPair(get);
  if (
    fromTokenPriceInfo &&
    toTokenPriceInfo &&
    equalTokenNoCaseSensitive({
      token1: fromToken,
      token2: fromTokenPriceInfo.tokenInfo,
    }) &&
    equalTokenNoCaseSensitive({
      token1: toToken,
      token2: toTokenPriceInfo.tokenInfo,
    }) &&
    !checkWrappedTokenPair({
      fromToken,
      toToken,
    })
  ) {
    const fromPriceBN = new BigNumber(
      fromTokenPriceInfo.price ? fromTokenPriceInfo.price : '0',
    );
    const toPriceBN = new BigNumber(
      toTokenPriceInfo.price ? toTokenPriceInfo.price : '0',
    );
    if (fromPriceBN.isZero() || toPriceBN.isZero()) {
      return {};
    }
    // clampLimitRateDecimals keeps ultra-small market rates (many-leading-
    // zeros tokens) from collapsing to "0" at the source, which would defeat
    // every downstream consumer (percent presets, market-price display,
    // equal-market checks).
    const rate = clampLimitRateDecimals(
      fromPriceBN.div(toPriceBN),
      toTokenPriceInfo.tokenInfo.decimals,
    ).toFixed();
    const reverseRate = clampLimitRateDecimals(
      toPriceBN.div(fromPriceBN),
      fromTokenPriceInfo.tokenInfo.decimals,
    ).toFixed();
    const limitPriceMarketInfo = {
      fromToken: fromTokenPriceInfo.tokenInfo,
      toToken: toTokenPriceInfo.tokenInfo,
      rate,
      reverseRate,
      fromTokenMarketPrice: fromTokenPriceInfo.price,
      toTokenMarketPrice: toTokenPriceInfo.price,
    };
    return limitPriceMarketInfo;
  }
  return {};
});

export const {
  atom: swapTwapIntervalSecondsAtom,
  use: useSwapTwapIntervalSecondsAtom,
} = contextAtom<number>(SWAP_TWAP_DEFAULT_INTERVAL_SECONDS);

export const {
  atom: swapTwapNumberOfPartsAtom,
  use: useSwapTwapNumberOfPartsAtom,
} = contextAtom<number>(SWAP_TWAP_DEFAULT_PARTS);

export const {
  atom: swapTwapPriceProtectionPercentAtom,
  use: useSwapTwapPriceProtectionPercentAtom,
} = contextAtom<number>(5);

export const {
  atom: swapTwapProtectionRateAtom,
  use: useSwapTwapProtectionRateAtom,
} = contextAtom<
  { pairKey: string; rate: string; toIsBase: boolean } | undefined
>(undefined);

export const {
  atom: swapTwapProtectionDraftAtom,
  use: useSwapTwapProtectionDraftAtom,
} = contextAtom<
  | {
      pairKey: string;
      field: 'rate' | 'percent';
      text: string;
      toIsBase: boolean;
      displayOnly?: boolean;
      blurred?: boolean;
    }
  | undefined
>(undefined);

export const {
  atom: swapTwapPriceProtectionEditedAtom,
  use: useSwapTwapPriceProtectionEditedAtom,
} = contextAtom<boolean>(false);

export const {
  atom: swapTwapPriceProtectionConfirmedAtom,
  use: useSwapTwapPriceProtectionConfirmedAtom,
} = contextAtom<
  { orderKey: string; maxPercent: number; confirmedAtMs: number } | undefined
>(undefined);

// The detail loader is debounced, so "not fetching" also covers the time
// before either token has had its first chance to supply a price.
export const {
  atom: swapTwapSettledTokenKeysAtom,
  use: useSwapTwapSettledTokenKeysAtom,
} = contextAtom<{ visit: number; from?: string; to?: string }>({ visit: 0 });

export const {
  atom: swapTwapRateInvertedAtom,
  use: useSwapTwapRateInvertedAtom,
} = contextAtom<boolean>(false);

export const { atom: swapTwapOrdersAtom, use: useSwapTwapOrdersAtom } =
  contextAtom<ISwapTwapLocalOrder[]>([]);
