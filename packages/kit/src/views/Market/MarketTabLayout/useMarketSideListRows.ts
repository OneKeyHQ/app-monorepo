import type { IResponsiveMarketRow } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import { useSelectedMarketRow } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useSelectedMarketRow';

import { useMarketSideList } from './MarketTwoColumnContext';

export function useMarketSideListRows(
  rows: IResponsiveMarketRow[],
): IResponsiveMarketRow[] {
  return useSelectedMarketRow(rows, useMarketSideList()?.selectedRowKey);
}
