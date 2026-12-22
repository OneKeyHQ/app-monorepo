import memoizee from 'memoizee';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  // eslint-disable-next-line @typescript-eslint/no-restricted-imports
  atom,
  createJotaiContext,
} from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import {
  EAmountEnterType,
  ESlippageSetting,
} from '@onekeyhq/shared/src/logger/scopes/dex/types';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketWatchListDataV2 } from '@onekeyhq/shared/types/market';
import type {
  IMarketPerpsInfo,
  IMarketTokenDetail,
  IMarketTokenDetailPreview,
  IMarketTokenDetailWebsocket,
} from '@onekeyhq/shared/types/marketV2';

import type { IMarketSelectedDeriveType } from './marketDeriveType';

const {
  Provider: ProviderJotaiContextMarketV2,
  contextAtom,
  contextAtomComputed,
  contextAtomMethod,
  useContextData: useMarketV2ContextData,
} = createJotaiContext();
export {
  ProviderJotaiContextMarketV2,
  contextAtomMethod,
  useMarketV2ContextData,
};

export const { atom: basicMarketWatchListV2Atom, useContextAtom } =
  contextAtom<IMarketWatchListDataV2>({ data: [] });

export const {
  atom: marketV2StorageReadyAtom,
  use: useMarketV2StorageReadyAtom,
} = contextAtom<boolean>(false);

export const { atom: marketWatchListV2RefreshRequestIdAtom } =
  contextAtom<number>(0);

export interface IMarketWatchListV2HydrationState {
  inFlight: {
    requestId: number;
    promise: Promise<IMarketWatchListDataV2>;
  } | null;
  needsResyncOnMount: boolean;
}

export const { atom: marketWatchListV2HydrationAtom } =
  contextAtom<IMarketWatchListV2HydrationState>({
    inFlight: null,
    needsResyncOnMount: false,
  });

// Token Detail Atoms
export const { atom: tokenDetailAtom, use: useTokenDetailAtom } = contextAtom<
  IMarketTokenDetail | undefined
>(undefined);

export const { atom: tokenDetailSymbolAtom, use: useTokenDetailSymbolAtom } =
  contextAtomComputed((get) => get(tokenDetailAtom())?.symbol);

export const { atom: tokenDetailPreviewAtom, use: useTokenDetailPreviewAtom } =
  contextAtom<IMarketTokenDetailPreview | undefined>(undefined);

export const { atom: tokenDetailLoadingAtom, use: useTokenDetailLoadingAtom } =
  contextAtom<boolean>(false);

export const { atom: tokenDetailRequestIdAtom } = contextAtom<number>(0);

// Which SWR scope the detail in `tokenDetailAtom` belongs to. The scope
// carries the currency and locale, so the same token in another language is a
// different scope and its cached copy still has to be seeded.
export const { atom: tokenDetailSwrScopeAtom } = contextAtom<
  string | undefined
>(undefined);

export const {
  atom: tokenDetailWebsocketAtom,
  use: useTokenDetailWebsocketAtom,
} = contextAtom<IMarketTokenDetailWebsocket | undefined>(undefined);

export const { atom: perpsInfoAtom, use: usePerpsInfoAtom } = contextAtom<
  IMarketPerpsInfo | undefined
>(undefined);

export const { atom: marketPerpsResolutionAtom } = contextAtom<
  | {
      networkId: string;
      tokenAddress: string;
      requestId: number;
      lookupRequestId?: number;
      status: 'pending' | 'resolved' | 'error';
    }
  | undefined
>(undefined);

export const { atom: tokenAddressAtom, use: useTokenAddressAtom } =
  contextAtom<string>('');

export const { atom: networkIdAtom, use: useNetworkIdAtom } =
  contextAtom<string>('');

export const {
  atom: marketPerpsInfoStatusAtom,
  use: useMarketPerpsInfoStatusAtom,
} = contextAtomComputed((get) => {
  const resolution = get(marketPerpsResolutionAtom());
  const detail = get(tokenDetailAtom());
  const hasRetainedDetail =
    resolution &&
    resolution.status !== 'pending' &&
    Boolean(detail) &&
    equalTokenNoCaseSensitive({
      token1: {
        networkId: detail?.networkId,
        contractAddress: detail?.address,
      },
      token2: {
        networkId: resolution.networkId,
        contractAddress: resolution.tokenAddress,
      },
    });
  return resolution &&
    equalTokenNoCaseSensitive({
      token1: {
        networkId: resolution.networkId,
        contractAddress: resolution.tokenAddress,
      },
      token2: {
        networkId: get(networkIdAtom()),
        contractAddress: get(tokenAddressAtom()),
      },
    }) &&
    (resolution?.requestId === get(tokenDetailRequestIdAtom()) ||
      hasRetainedDetail)
    ? resolution.status
    : 'pending';
});

export const { atom: isNativeAtom, use: useIsNativeAtom } =
  contextAtom<boolean>(false);

export const { atom: showWatchlistOnlyAtom, use: useShowWatchlistOnlyAtom } =
  contextAtom<boolean>(false);

export interface IMarketTransactionsRealtimePauseState {
  isPaused: boolean;
  bufferedCount: number;
  hasBufferOverflow: boolean;
  flushBufferedTransactions?: () => void;
  resumeRealtimeUpdates?: () => void;
  scrollTransactionsToTop?: () => void;
  handleRealtimePauseHoverIn?: () => void;
  handleRealtimePauseHoverOut?: () => void;
}

export const EMPTY_MARKET_TRANSACTIONS_REALTIME_PAUSE_STATE: IMarketTransactionsRealtimePauseState =
  {
    isPaused: false,
    bufferedCount: 0,
    hasBufferOverflow: false,
  };

export const {
  atom: marketTransactionsRealtimePauseAtom,
  use: useMarketTransactionsRealtimePauseAtom,
} = contextAtom<IMarketTransactionsRealtimePauseState>(
  EMPTY_MARKET_TRANSACTIONS_REALTIME_PAUSE_STATE,
);

// Market Detail selected derive type, scoped to the network where it was selected.
export const { atom: selectedDeriveTypeAtom, use: useSelectedDeriveTypeAtom } =
  contextAtom<IMarketSelectedDeriveType | undefined>(undefined);

// Empty string means not initialized yet, will be set by MarketHomeV2
export const { atom: selectedNetworkIdAtom, use: useSelectedNetworkIdAtom } =
  contextAtom<string>('');

// SwapPanel Analytics Atoms
export interface ISwapAnalyticsState {
  amountEnterType: EAmountEnterType;
  slippageSetting: ESlippageSetting;
}

const initialSwapAnalyticsState: ISwapAnalyticsState = {
  amountEnterType: EAmountEnterType.Manual,
  slippageSetting: ESlippageSetting.Auto,
};

export const { atom: swapAnalyticsAtom, use: useSwapAnalyticsAtom } =
  contextAtom<ISwapAnalyticsState>(initialSwapAnalyticsState);

const INIT = Symbol('INIT');
const UNMOUNT = Symbol('UNMOUNT');
export const marketWatchListV2Atom = memoizee(() =>
  atom(
    (get) => ({
      ...get(basicMarketWatchListV2Atom()),
      isMounted: get(marketV2StorageReadyAtom()),
    }),
    (get, set, arg: any) => {
      if (arg === UNMOUNT) {
        const hydration = get(marketWatchListV2HydrationAtom());
        if (!hydration.needsResyncOnMount) {
          set(marketWatchListV2HydrationAtom(), {
            ...hydration,
            needsResyncOnMount: true,
          });
        }
        return;
      }
      if (arg === INIT) {
        const hydration = get(marketWatchListV2HydrationAtom());
        const isReady = get(marketV2StorageReadyAtom());
        if (isReady && !hydration.needsResyncOnMount) {
          return;
        }
        const currentRequestId = get(marketWatchListV2RefreshRequestIdAtom());
        if (
          hydration.inFlight &&
          hydration.inFlight.requestId === currentRequestId
        ) {
          if (hydration.needsResyncOnMount) {
            set(marketWatchListV2HydrationAtom(), {
              ...hydration,
              needsResyncOnMount: false,
            });
          }
          void hydration.inFlight.promise.catch(() => {
            if (
              !get(marketV2StorageReadyAtom()) &&
              get(marketWatchListV2RefreshRequestIdAtom()) === currentRequestId
            ) {
              set(marketV2StorageReadyAtom(), true);
            }
          });
          return;
        }
        const requestId = isReady ? currentRequestId + 1 : currentRequestId;
        if (requestId !== currentRequestId) {
          set(marketWatchListV2RefreshRequestIdAtom(), requestId);
        }
        const promise =
          backgroundApiProxy.serviceMarketV2.getMarketWatchListV2();
        set(marketWatchListV2HydrationAtom(), {
          inFlight: { requestId, promise },
          needsResyncOnMount: false,
        });
        void promise
          .then((data) => {
            if (get(marketWatchListV2RefreshRequestIdAtom()) === requestId) {
              set(basicMarketWatchListV2Atom(), data);
              if (!get(marketV2StorageReadyAtom())) {
                set(marketV2StorageReadyAtom(), true);
              }
            }
          })
          .catch((error) => {
            console.error('Failed to fetch initial watchlist data:', error);
            // Still set as ready even if failed, to avoid hanging the UI
            if (
              !get(marketV2StorageReadyAtom()) &&
              get(marketWatchListV2RefreshRequestIdAtom()) === requestId
            ) {
              set(marketV2StorageReadyAtom(), true);
            }
          })
          .finally(() => {
            const latestHydration = get(marketWatchListV2HydrationAtom());
            if (latestHydration.inFlight?.promise === promise) {
              set(marketWatchListV2HydrationAtom(), {
                ...latestHydration,
                inFlight: null,
              });
            }
          });
      } else {
        set(basicMarketWatchListV2Atom(), arg);
      }
    },
  ),
);

marketWatchListV2Atom().onMount = (setAtom) => {
  setAtom(INIT);
  return () => {
    setAtom(UNMOUNT);
  };
};

export const useMarketWatchListV2Atom = () =>
  useContextAtom(marketWatchListV2Atom());
