import { useMemo } from 'react';

import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';

import { buildStockInfoFromPublicDetail } from '../utils/stockPublicDataUtils';

import { useStockDetail } from './StockDetailContext';
import { useTokenDetail } from './useTokenDetail';

/**
 * The market status a stock price header shows: the listing's own status with
 * the issuer and pause of the token selected in the trade panel.
 */
export function useStockHeaderStatus(): IMarketStockInfo | undefined {
  const { tokenDetail } = useTokenDetail();
  const { stockDetail, selectedTokenVariant } = useStockDetail();
  return useMemo(() => {
    if (!stockDetail) return tokenDetail?.stock;
    return buildStockInfoFromPublicDetail(stockDetail, {
      source: tokenDetail?.stock?.source ?? selectedTokenVariant?.issuer,
      isPaused:
        tokenDetail?.stock?.isPaused ??
        selectedTokenVariant?.tradingHours?.isPaused,
    });
  }, [stockDetail, tokenDetail?.stock, selectedTokenVariant]);
}
