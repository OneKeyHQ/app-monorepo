import { useEffect, useMemo, useRef } from 'react';

import { useIsFocused, useNavigation } from '@react-navigation/native';

import { useMedia } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebouncedCallback } from '@onekeyhq/kit/src/hooks/useDebounce';
import {
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { capturePerpsInstrumentChangeGuard } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions';
import { perpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useSpotActiveAssetCtxAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/spot';
import { PERPS_ROUTE_PATH } from '@onekeyhq/shared/src/consts/perp';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  getDocumentTitle,
  setDocumentTitle,
} from '@onekeyhq/shared/src/utils/documentTitleUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  getDexIndexByCoin,
  isPerpsUniverseCacheComplete,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { useActiveTradeDisplay } from '../hooks/useActiveTradeDisplay';
import { usePerpsActiveAssetCtxDisplay } from '../hooks/usePerpsActiveAssetCtxDisplay';
import { isPerpsSimpleModeAvailable } from '../hooks/usePerpsTradingUiMode';

import {
  decodeCoinFromUrl,
  encodeCoinForUrl,
  findSpotUniverseByUrlToken,
} from './usePerpTokenUrlSync.utils';

// React Navigation replaces history.state with { id } on route changes.
// Keep one synchronized URL per recent browser entry, scoped to this page load.
const syncedUrls = new LRUCache<
  string,
  { url: string; coin: string; mode: 'perp' | 'spot' }
>({ max: 100 });

function getHistoryEntryId(): string {
  const state = globalThis.history.state as { id?: string } | null;
  if (state?.id) return state.id;
  // On first paint the navigator may not have recorded this entry yet.
  const id = generateUUID();
  globalThis.history.replaceState({ ...state, id }, '');
  return id;
}

function currentPerpsUrl() {
  const { pathname, search } = globalThis.location;
  return pathname.replace(/\/$/, '') === PERPS_ROUTE_PATH
    ? pathname + search
    : undefined;
}

async function resolvePerpCoinFromUrl(urlToken: string): Promise<string> {
  const { coin, isAmbiguousLegacyGuess, unverifiedFallbackCoin } =
    decodeCoinFromUrl(urlToken);
  const service = backgroundApiProxy.serviceHyperliquid;
  try {
    let { universesByDex } = await service.getTradingUniverse();
    if (!isAmbiguousLegacyGuess) {
      // A fresh install has no contract metadata yet. Join cold start's
      // single-flight refresh before asking the UI to switch to the contract.
      if (!universesByDex[getDexIndexByCoin(coin)]?.length)
        await service.refreshTradingMeta();
      return coin;
    }
    if (!isPerpsUniverseCacheComplete(universesByDex)) {
      await service.refreshTradingMeta();
      ({ universesByDex } = await service.getTradingUniverse());
    }
    if (!isPerpsUniverseCacheComplete(universesByDex))
      return unverifiedFallbackCoin;
    return universesByDex.some((assets) =>
      assets?.some((asset) => asset.name === coin),
    )
      ? coin
      : urlToken.toUpperCase();
  } catch {
    return unverifiedFallbackCoin;
  }
}

async function resolveSpotInstrumentFromUrl(urlToken: string): Promise<{
  coin: string;
  spotUniverse?: ISpotUniverse;
} | null> {
  // Cold-start deep links can hit before SimpleDb has spot meta cached;
  // mirror usePerpsFavorites' refresh-then-retry so the URL isn't dropped.
  let { universes } = await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
  if (!universes?.length) {
    await backgroundApiProxy.serviceHyperliquid.refreshSpotMeta();
    const res = await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
    universes = res.universes;
  }
  if (!universes?.length) return null;

  const match = findSpotUniverseByUrlToken(universes, urlToken);
  return match ? { coin: match.name, spotUniverse: match } : null;
}

async function getInstrumentFromUrl(
  urlToken: string,
  mode: 'perp' | 'spot',
): Promise<{
  coin: string;
  mode: 'perp' | 'spot';
  spotUniverse?: ISpotUniverse;
} | null> {
  try {
    if (mode === 'spot') {
      const resolved = await resolveSpotInstrumentFromUrl(urlToken);
      return resolved ? { ...resolved, mode } : null;
    }

    return {
      coin: await resolvePerpCoinFromUrl(urlToken),
      mode,
    };
  } catch {
    return null;
  }
}

async function hasUrlMarketMetadata(coin: string, mode: 'spot' | 'perp') {
  const service = backgroundApiProxy.serviceHyperliquid;
  try {
    if (mode === 'spot')
      return !!(await service.getSpotMeta()).universes?.length;
    const { universesByDex } = await service.getTradingUniverse();
    return !!universesByDex[getDexIndexByCoin(coin)]?.length;
  } catch {
    return false;
  }
}

function buildPerpsUrl(params: {
  coin: string;
  mode: 'perp' | 'spot';
  spotUniverse?: ISpotUniverse;
}): string | undefined {
  try {
    const encoded = encodeCoinForUrl(params);
    if (!encoded) return;
    const searchParams = new URLSearchParams();
    if (params.mode === 'spot') {
      searchParams.set('mode', 'spot');
    }
    searchParams.set('token', encoded);
    return `${PERPS_ROUTE_PATH}?${searchParams.toString()}`;
  } catch {
    // ignore
  }
}

function isValidPrice(price: string): boolean {
  if (!price || price === '0') return false;
  const priceNum = parseFloat(price);
  return Number.isFinite(priceNum) && priceNum > 0;
}

export function usePerpTokenUrlSync(): void {
  const isFocused = useIsFocused();
  const { isFocused: isRouteFocused } = useNavigation();
  const { pushModal } = useAppNavigation();
  const { gtMd } = useMedia();
  const actions = useHyperliquidActions();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const screenRef = useRef({ gtMd, pushModal, activeTradeInstrument });
  screenRef.current = { gtMd, pushModal, activeTradeInstrument };
  const { displayName } = useActiveTradeDisplay();
  const { assetCtx: activeAssetCtxDisplay } = usePerpsActiveAssetCtxDisplay(
    activeTradeInstrument.mode === 'perp' ? activeTradeInstrument.coin : '',
  );
  const [activeSpotAssetCtx] = useSpotActiveAssetCtxAtom();
  const canSyncUrl = useRef<() => boolean>(() => false);
  const pendingBrowserVisit = useRef(true);
  const originalTitleRef = useRef<string>('');
  const symbolDisplay = useMemo(() => displayName || '', [displayName]);

  const markPrice = useMemo(() => {
    const price =
      activeTradeInstrument.mode === 'spot'
        ? activeSpotAssetCtx?.ctx?.markPrice || ''
        : activeAssetCtxDisplay?.ctx?.markPrice || '';
    return isValidPrice(price) ? price : '';
  }, [
    activeAssetCtxDisplay?.ctx?.markPrice,
    activeSpotAssetCtx?.ctx?.markPrice,
    activeTradeInstrument.mode,
  ]);

  const updateTitle = (price: string) => {
    if (!isFocused) return;

    try {
      if (!price || !symbolDisplay) {
        setDocumentTitle(originalTitleRef.current);
        return;
      }
      setDocumentTitle(`${price} | ${symbolDisplay} | OneKey`);
    } catch {
      // ignore
    }
  };

  const debouncedUpdateTitle = useDebouncedCallback(updateTitle, 200);

  useEffect(() => {
    let generation = 0;
    let onlineEvents = 0;
    let retryOnOnline: (() => void) | undefined;
    const onOnline = () => {
      onlineEvents += 1;
      retryOnOnline?.();
    };
    const applyUrl = async (retryGuard?: () => boolean) => {
      generation += 1;
      const request = generation;
      if (!pendingBrowserVisit.current || !isRouteFocused()) return;
      retryOnOnline = undefined;
      const url = currentPerpsUrl();
      const query = new URLSearchParams(globalThis.location.search);
      const token = query.get('token')?.trim();
      const isCurrent = () =>
        request === generation &&
        isRouteFocused() &&
        currentPerpsUrl() === url &&
        (retryGuard?.() ?? true);
      const synced = url ? syncedUrls.get(getHistoryEntryId()) : undefined;
      const active = screenRef.current.activeTradeInstrument;
      if (
        !url ||
        !token ||
        (synced?.url === url &&
          synced.coin === active.coin &&
          synced.mode === active.mode)
      ) {
        pendingBrowserVisit.current = false;
        canSyncUrl.current = () => true;
        return;
      }

      const onlineAtStart = onlineEvents;
      const mode = query.get('mode') === 'spot' ? 'spot' : 'perp';
      let isInstrumentCurrent = capturePerpsInstrumentChangeGuard();
      canSyncUrl.current = () => !isInstrumentCurrent();
      let preserveUrl = false;
      try {
        const instrument = await getInstrumentFromUrl(token, mode);
        if (!isCurrent() || !isInstrumentCurrent()) return;
        let switched = false;
        if (instrument) {
          isInstrumentCurrent = capturePerpsInstrumentChangeGuard(instrument);
          switched = await actions.current.switchTradeInstrument(instrument);
        }
        if (!isCurrent() || !isInstrumentCurrent()) return;
        if (!switched || !instrument) {
          // A loaded DEX rules out an unknown coin. Only a missing market list
          // can become resolvable when this browser comes back online.
          const hasMetadata = await hasUrlMarketMetadata(
            instrument?.coin ?? token,
            mode,
          );
          if (hasMetadata || !isCurrent() || !isInstrumentCurrent()) return;
          preserveUrl = true;
          retryOnOnline = () => {
            retryOnOnline = undefined;
            if (!isCurrent() || !isInstrumentCurrent()) return;
            pendingBrowserVisit.current = true;
            handleUrl(isInstrumentCurrent);
          };
          if (onlineEvents !== onlineAtStart) retryOnOnline();
          return;
        }
        await perpsCustomSettingsAtom.ready();
        const { mobileTradingMode } = await perpsCustomSettingsAtom.get();
        const simple =
          mobileTradingMode === 'simple' &&
          isPerpsSimpleModeAvailable(screenRef.current.gtMd);
        if (!isCurrent() || !isInstrumentCurrent()) return;
        const entryId = getHistoryEntryId();
        pendingBrowserVisit.current = false;
        if (simple && instrument.mode === 'spot') {
          defaultLogger.perp.common.perpTradingModeSwitch({
            fromMode: 'simple',
            toMode: 'pro',
            source: 'spotEntry',
          });
          await perpsCustomSettingsAtom.set((previous) => ({
            ...previous,
            mobileTradingMode: 'pro',
          }));
        } else if (simple) {
          screenRef.current.pushModal(EModalRoutes.PerpModal, {
            screen: EModalPerpRoutes.MobilePerpSimpleMarket,
            params: { coin: instrument.coin },
          });
        }
        syncedUrls.set(entryId, {
          url,
          coin: instrument.coin,
          mode: instrument.mode,
        });
      } catch (error) {
        preserveUrl = true;
        throw error;
      } finally {
        if (request === generation) {
          pendingBrowserVisit.current = false;
          canSyncUrl.current = preserveUrl
            ? () => !isInstrumentCurrent()
            : () => true;
        }
      }
    };
    function handleUrl(retryGuard?: () => boolean) {
      void applyUrl(retryGuard).catch((error) => {
        defaultLogger.app.error.log(
          `Failed to open Perps URL: ${String(error)}`,
        );
      });
    }
    // Closing a modal focuses this page before history.go() has restored its
    // entry. Only a first visit or a real browser traversal supplies a URL.
    if (isFocused) {
      originalTitleRef.current ||= getDocumentTitle();
      handleUrl();
    }
    const onPopState = () => {
      pendingBrowserVisit.current = true;
      handleUrl();
    };
    globalThis.addEventListener('popstate', onPopState);
    globalThis.addEventListener('online', onOnline);
    return () => {
      generation += 1;
      globalThis.removeEventListener('popstate', onPopState);
      globalThis.removeEventListener('online', onOnline);
    };
  }, [isFocused, isRouteFocused, actions]);

  useEffect(() => {
    if (!canSyncUrl.current() || !isFocused) return;

    const currentToken = activeTradeInstrument?.coin?.trim();
    if (!currentToken) return;

    // Spot needs the universe to derive the readable label; defer until it
    // arrives so the URL doesn't briefly flash the raw "@149" form.
    if (
      activeTradeInstrument.mode === 'spot' &&
      !activeTradeInstrument.universe
    ) {
      return;
    }

    const url = buildPerpsUrl({
      coin: currentToken,
      mode: activeTradeInstrument.mode,
      spotUniverse:
        activeTradeInstrument.mode === 'spot'
          ? activeTradeInstrument.universe
          : undefined,
    });
    if (!url) return;
    const previousUrl = currentPerpsUrl();
    if (!previousUrl) return;
    const timeout = setTimeout(() => {
      if (
        !isRouteFocused() ||
        !canSyncUrl.current() ||
        currentPerpsUrl() !== previousUrl
      )
        return;
      try {
        const entryId = getHistoryEntryId();
        globalThis.history.replaceState(globalThis.history.state, '', url);
        syncedUrls.set(entryId, {
          url,
          coin: currentToken,
          mode: activeTradeInstrument.mode,
        });
      } catch {
        // The address bar is optional when browser history writes are restricted.
      }
    }, 0);
    return () => clearTimeout(timeout);
  }, [activeTradeInstrument, isFocused, isRouteFocused]);

  useEffect(() => {
    if (!canSyncUrl.current() || !isFocused) return;
    debouncedUpdateTitle(markPrice);

    // Navigation owns the next screen's title; only cancel pending price updates.
    return () => debouncedUpdateTitle.cancel();
  }, [markPrice, symbolDisplay, debouncedUpdateTitle, isFocused]);
}
