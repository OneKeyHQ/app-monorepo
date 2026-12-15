import { useMemo } from 'react';

import { useTheme } from '@onekeyhq/components';
import type { IResponsiveMarketRow } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';

import { marketSelectedRowKeyStore } from './marketTabLayoutState';
import { useIsInMarketSideList } from './MarketTwoColumnContext';

// In the iPad list beside a detail, the row of that detail stays highlighted.
export function useMarketSideListRows(
  rows: IResponsiveMarketRow[],
): IResponsiveMarketRow[] {
  const isInSideList = useIsInMarketSideList();
  const selectedKey = marketSelectedRowKeyStore.useKey();
  const activeBackground = useTheme().bgActive.val;
  const hasSelectedRow =
    isInSideList &&
    Boolean(selectedKey) &&
    rows.some((row) => row.key === selectedKey);
  return useMemo(() => {
    if (!hasSelectedRow) return rows;
    return rows.map((row) =>
      row.key === selectedKey
        ? {
            ...row,
            style: {
              ...row.style,
              container: {
                ...row.style?.container,
                backgroundColor: activeBackground,
              },
            },
          }
        : row,
    );
  }, [activeBackground, hasSelectedRow, rows, selectedKey]);
}
