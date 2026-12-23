import type { PropsWithChildren } from 'react';
import { createElement } from 'react';

import memoizee from 'memoizee';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  // eslint-disable-next-line @typescript-eslint/no-restricted-imports
  atom,
  createJotaiContext,
} from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
import type { IJotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/createJotaiContext';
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
  Provider: ProviderMarketShared,
  contextAtom,
  contextAtomComputed,
  contextAtomMethod,
} = createJotaiContext();
// What one token page shows and requests. A context of its own, so that a page
// can bring its own store where several token pages stay mounted.
const {
  Provider: ProviderMarketDetail,
  contextAtom: detailAtom,
  contextAtomComputed: detailAtomComputed,
  contextAtomMethod: detailAtomMethod,
  useContextData: useMarketV2ContextData,
} = createJotaiContext();
export { contextAtomMethod, detailAtomMethod, useMarketV2ContextData };

export function ProviderJotaiContextMarketV2({
  store,
  detailStore = store,
  children,
}: PropsWithChildren<{
  store?: IJotaiContextStore;
  detailStore?: IJotaiContextStore;
}>) {
  return createElement(
    ProviderMarketShared,
    { store },
    createElement(ProviderMarketDetail, { store: detailStore }, children),
  );
}

export const { atom: basicMarketWatchListV2Atom, useContextAtom } =
  contextAtom<IMarketWatchListDataV2>({ data: [] });

export const {
  atom: marketV2StorageReadyAtom,
  use: useMarketV2StorageReadyAtom,
} = contextAtom<boolean>(false);

export const { atom: marketWatchListV2RefreshRequestIdAtom } =
  contextAtom<number>(0);

// Token Detail Atoms
export const { atom: tokenDetailAtom, use: useTokenDetailAtom } = detailAtom<
  IMarketTokenDetail | undefined
>(undefined);

export const { atom: tokenDetailSymbolAtom, use: useTokenDetailSymbolAtom } =
  detailAtomComputed((get) => get(tokenDetailAtom())?.symbol);

export const { atom: tokenDetailPreviewAtom, use: useTokenDetailPreviewAtom } =
  detailAtom<IMarketTokenDetailPreview | undefined>(undefined);

export const { atom: tokenDetailLoadingAtom, use: useTokenDetailLoadingAtom } =
  detailAtom<boolean>(false);

export const { atom: tokenDetailRequestIdAtom } = detailAtom<number>(0);

// Which SWR scope the detail in `tokenDetailAtom` belongs to. The scope
// carries the currency and locale, so the same token in another language is a
// different scope and its cached copy still has to be seeded.
export const { atom: tokenDetailSwrScopeAtom } = detailAtom<string | undefined>(
  undefined,
);

export const {
  atom: tokenDetailWebsocketAtom,
  use: useTokenDetailWebsocketAtom,
} = detailAtom<IMarketTokenDetailWebsocket | undefined>(undefined);

export const { atom: perpsInfoAtom, use: usePerpsInfoAtom } = detailAtom<
  IMarketPerpsInfo | undefined
>(undefined);

export const { atom: marketPerpsResolutionAtom } = detailAtom<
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
  detailAtom<string>('');

export const { atom: networkIdAtom, use: useNetworkIdAtom } =
  detailAtom<string>('');

export const {
  atom: marketPerpsInfoStatusAtom,
  use: useMarketPerpsInfoStatusAtom,
} = detailAtomComputed((get) => {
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
  detailAtom<boolean>(false);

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
export const marketWatchListV2Atom = memoizee(() =>
  atom(
    (get) => ({
      ...get(basicMarketWatchListV2Atom()),
      isMounted: get(marketV2StorageReadyAtom()),
    }),
    (get, set, arg: any) => {
      if (arg === INIT) {
        const requestId = get(marketWatchListV2RefreshRequestIdAtom()) + 1;
        set(marketWatchListV2RefreshRequestIdAtom(), requestId);
        void backgroundApiProxy.serviceMarketV2
          .getMarketWatchListV2()
          .then((data) => {
            const isCurrent =
              get(marketWatchListV2RefreshRequestIdAtom()) === requestId;
            if (isCurrent || !get(marketV2StorageReadyAtom())) {
              set(basicMarketWatchListV2Atom(), data);
              if (!get(marketV2StorageReadyAtom())) {
                set(marketV2StorageReadyAtom(), true);
              }
            }
          })
          .catch((error) => {
            console.error('Failed to fetch initial watchlist data:', error);
            // Still set as ready even if failed, to avoid hanging the UI
            if (!get(marketV2StorageReadyAtom())) {
              set(marketV2StorageReadyAtom(), true);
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
};

// Subscribing to this primitive boolean keeps marketWatchListV2Atom mounted so
// Jotai's standard onMount(INIT) runs, without re-rendering callers on data edits.
export const {
  atom: marketWatchListV2MountedAtom,
  use: useMarketWatchListV2MountedAtom,
} = contextAtomComputed((get) => get(marketWatchListV2Atom()).isMounted);

export const useMarketWatchListV2Atom = () =>
  useContextAtom(marketWatchListV2Atom());
