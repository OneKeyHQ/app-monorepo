import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import {
  useHyperliquidActions,
  useOrderBookTickOptionsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { getPerpsOrderBookTickOptionsWithCache } from '@onekeyhq/shared/src/utils/perpsOrderBookTickOptionsCache';
import {
  getDisplayPriceScaleDecimals,
  resolveOrderBookSizeDecimals,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IBookLevel } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  type ITickParam,
  buildReferenceTickOptions,
  buildTickOptions,
  getDefaultTickOption,
  getOrderBookSubscriptionTickLabel,
  getTickOptionsDataDuringTransition,
  selectTickOption,
  shouldSeedOrderBookTickOption,
} from './tickSizeUtils';

interface ITickOptionsResult {
  tickOptions: ITickParam[];
  defaultTickOption: ITickParam;
  selectedTickOption: ITickParam;
  setSelectedTickOption: (option: ITickParam) => void;
  priceDecimals: number;
  sizeDecimals: number;
}

const emptyTickOption: ITickParam = {
  targetTick: 0,
  nSigFigs: null,
  apiTick: 0,
  exact: true,
  multiplier: 1,
  label: '',
  value: '',
};

export function useTickOptions({
  symbol,
  bids,
  asks,
  referencePrice,
  szDecimals,
  isSpot,
}: {
  symbol?: string;
  bids: IBookLevel[];
  asks: IBookLevel[];
  referencePrice?: string;
  szDecimals?: number;
  isSpot: boolean;
}): ITickOptionsResult {
  // Use ref to cache tick options calculation results by symbol
  const tickOptionsCache = useRef<{
    symbol: string;
    tickOptions: ITickParam[];
    defaultTickOption: ITickParam;
    priceDecimals: number;
    isFallback?: boolean;
  } | null>(null);

  const [persistedTickOptions] = useOrderBookTickOptionsAtom();
  const persistedTickOptionsForRender = useMemo(
    () => getPerpsOrderBookTickOptionsWithCache(persistedTickOptions),
    [persistedTickOptions],
  );
  const actions = useHyperliquidActions();

  // Seeding makes the first write authoritative, so a seed that lands before
  // the stored preferences finish loading would permanently replace the user's
  // choice rather than transiently shadow it.
  const [hasLoadedPersistedTickOptions, setHasLoadedPersistedTickOptions] =
    useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await actions.current.ensureOrderBookTickOptionsLoaded();
      if (!cancelled) {
        setHasLoadedPersistedTickOptions(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [actions]);

  const marketPrice =
    (szDecimals !== undefined && referencePrice) ||
    bids[0]?.px ||
    asks[0]?.px ||
    '0';
  const tickOptionsData = useMemo(() => {
    if (!symbol) return null;

    const cached =
      tickOptionsCache.current?.symbol === symbol
        ? tickOptionsCache.current
        : null;
    if (marketPrice === '0') {
      return getTickOptionsDataDuringTransition({
        symbol,
        hasMarketData: false,
        cached,
      });
    }

    const marketTickOptionsData = buildReferenceTickOptions({
      symbol,
      price: marketPrice,
      szDecimals,
      isSpot,
    });
    if (marketTickOptionsData) {
      tickOptionsCache.current = marketTickOptionsData;
      return marketTickOptionsData;
    }

    const priceDecimals = getDisplayPriceScaleDecimals(marketPrice);

    if (
      cached &&
      (!cached.isFallback || priceDecimals <= cached.priceDecimals)
    ) {
      return cached;
    }

    // Handle edge case: when priceDecimals = 0, use 1 as base decimal
    const decimalsArg =
      priceDecimals === 0
        ? 0
        : new BigNumber(10).pow(-priceDecimals).toNumber();
    const tickOptions = buildTickOptions(parseFloat(marketPrice), decimalsArg);

    // Use selected option or default
    const defaultTickOption = getDefaultTickOption(tickOptions);
    const tickLabelDecimals =
      new BigNumber(defaultTickOption.label).decimalPlaces() ?? 0;

    // Derived without szDecimals, so it uses a different multiplier set than
    // buildReferenceTickOptions and can label the same tick with a different
    // nSigFigs. Tagged so a later reference list can displace it (OK-59102).
    const result = {
      symbol,
      tickOptions,
      defaultTickOption,
      priceDecimals: Math.max(priceDecimals, tickLabelDecimals),
      isFallback: true,
    };

    // Cache the result
    tickOptionsCache.current = result;

    return result;
  }, [isSpot, marketPrice, symbol, szDecimals]);

  const sizeDecimals = useMemo(() => {
    return resolveOrderBookSizeDecimals({
      bids,
      asks,
      szDecimals,
    });
  }, [asks, bids, szDecimals]);

  const baseTickOptionsData = useMemo(() => {
    // Fallback when no data available
    if (!tickOptionsData) {
      return {
        tickOptions: [],
        defaultTickOption: emptyTickOption,
        priceDecimals: 0,
      };
    }

    return tickOptionsData;
  }, [tickOptionsData]);
  const selectedTickOption = useMemo(() => {
    const saved = symbol ? persistedTickOptionsForRender[symbol] : undefined;
    // Until a live price can remap the subscription, cached rows still use
    // the saved precision, even if the old label belongs to another price band.
    if (saved && (!referencePrice || szDecimals === undefined)) {
      const value = getOrderBookSubscriptionTickLabel({
        price: marketPrice,
        szDecimals,
        isSpot,
        options: saved,
      });
      if (value) {
        const selected = selectTickOption(baseTickOptionsData, {
          ...saved,
          value,
        });
        // A cached mantissa can produce a step absent from the current menu.
        // Label those rows with their actual step without adding a preference.
        if (
          selected.value === value &&
          selected.nSigFigs === saved.nSigFigs &&
          (selected.mantissa ?? null) === (saved.mantissa ?? null)
        )
          return selected;
        return {
          ...selected,
          label: value,
          value,
          nSigFigs: saved.nSigFigs ?? null,
          mantissa: saved.mantissa ?? undefined,
          targetTick: Number(value),
          apiTick: Number(value),
          exact: true,
        };
      }
    }
    return selectTickOption(baseTickOptionsData, saved);
  }, [
    baseTickOptionsData,
    persistedTickOptionsForRender,
    symbol,
    referencePrice,
    marketPrice,
    szDecimals,
    isSpot,
  ]);

  useEffect(() => {
    if (!symbol) return;

    // Seed-only writer. The persisted tick option is a user preference, so an
    // order book adopts it and never writes a derived correction back: two
    // books whose instance-local lists disagree on nSigFigs for the same value
    // would otherwise overwrite each other without ever converging (OK-59102).
    if (
      !shouldSeedOrderBookTickOption({
        isReady: Boolean(tickOptionsData),
        // Read off the data rather than inferred from szDecimals: the
        // transition branch can hand back a cached fallback list after
        // szDecimals has arrived.
        isFallbackList: Boolean(tickOptionsData?.isFallback),
        hasLoadedPersistedOptions: hasLoadedPersistedTickOptions,
        hasPersistedOption: Boolean(persistedTickOptionsForRender[symbol]),
      })
    ) {
      return;
    }

    void actions.current.setOrderBookTickOption({
      symbol,
      option: {
        value: selectedTickOption.value,
        nSigFigs: selectedTickOption.nSigFigs ?? null,
        mantissa: selectedTickOption.mantissa ?? null,
      },
      source: 'seed',
    });
  }, [
    symbol,
    hasLoadedPersistedTickOptions,
    persistedTickOptionsForRender,
    selectedTickOption,
    tickOptionsData,
    actions,
  ]);

  const handleSelectTickOption = useCallback(
    (option: ITickParam) => {
      if (!symbol) return;
      const saved = persistedTickOptionsForRender[symbol];
      if (
        option.value === saved?.value &&
        option.nSigFigs === saved.nSigFigs &&
        (option.mantissa ?? null) === (saved.mantissa ?? null)
      ) {
        return;
      }

      void actions.current.setOrderBookTickOption({
        symbol,
        option: {
          value: option.value,
          nSigFigs: option.nSigFigs ?? null,
          mantissa: option.mantissa ?? null,
        },
      });
    },
    [actions, persistedTickOptionsForRender, symbol],
  );

  return useMemo(() => {
    return {
      tickOptions: baseTickOptionsData.tickOptions,
      defaultTickOption: baseTickOptionsData.defaultTickOption,
      selectedTickOption,
      setSelectedTickOption: handleSelectTickOption,
      priceDecimals: baseTickOptionsData.priceDecimals,
      sizeDecimals,
    };
  }, [
    baseTickOptionsData,
    selectedTickOption,
    handleSelectTickOption,
    sizeDecimals,
  ]);
}
