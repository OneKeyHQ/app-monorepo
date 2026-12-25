import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import type { IMarketPriceSource } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

export function resolveDisplayedStockPriceMode({
  stockId,
  isStockDetailError,
  storedPriceMode,
}: {
  stockId?: string;
  isStockDetailError?: boolean;
  storedPriceMode: IMarketPriceSource;
}): IMarketPriceSource {
  return !stockId || isStockDetailError ? 'token' : storedPriceMode;
}

export function useStockPriceSourceState({
  stockId,
  stockDetail,
  isStockDetailError,
  isMarketStatusFresh = true,
}: {
  stockId?: string;
  stockDetail?: { marketStatus?: { isOpen?: boolean } } | null;
  isStockDetailError?: boolean;
  // False while the status comes from a cache that may predate this session.
  isMarketStatusFresh?: boolean;
}) {
  const [selection, setSelection] = useState<{
    stockId?: string;
    source?: IMarketPriceSource;
  }>({ stockId });
  if (selection.stockId !== stockId) setSelection({ stockId });
  const currentSelection =
    selection.stockId === stockId ? selection.source : undefined;
  const isOpen = stockDetail?.marketStatus?.isOpen;
  const hasMarketStatus = typeof isOpen === 'boolean' && !isStockDetailError;
  const defaultSource = hasMarketStatus && isOpen ? 'share' : 'token';
  const source = currentSelection ?? defaultSource;

  useLayoutEffect(() => {
    // Lock the first fresh default. Quote polling must preserve manual choices,
    // while a cached status only previews the default until the response lands.
    if (
      stockId &&
      hasMarketStatus &&
      isMarketStatusFresh &&
      !currentSelection
    ) {
      setSelection({ stockId, source: defaultSource });
    }
  }, [
    stockId,
    hasMarketStatus,
    isMarketStatusFresh,
    currentSelection,
    defaultSource,
  ]);

  const handlePriceModeChange = useCallback(
    (nextSource: IMarketPriceSource) => {
      if (stockId) setSelection({ stockId, source: nextSource });
    },
    [stockId],
  );

  return useMemo(
    () => ({
      priceMode: resolveDisplayedStockPriceMode({
        stockId,
        isStockDetailError,
        storedPriceMode: source,
      }),
      handlePriceModeChange,
      sharePriceAvailable: Boolean(stockId) && !isStockDetailError,
      isPriceSourceReady:
        !stockId ||
        Boolean(
          currentSelection ||
          hasMarketStatus ||
          stockDetail ||
          isStockDetailError,
        ),
    }),
    [
      stockId,
      isStockDetailError,
      source,
      handlePriceModeChange,
      currentSelection,
      hasMarketStatus,
      stockDetail,
    ],
  );
}
