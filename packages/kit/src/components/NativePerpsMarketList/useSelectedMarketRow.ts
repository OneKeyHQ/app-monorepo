import { createContext, useContext, useMemo } from 'react';

import { useTheme } from '@onekeyhq/components';

import type { MarketRow } from '@onekeyfe/react-native-native-list';

// The key of the row whose detail is open beside the lists below. It stays
// highlighted there.
export const SelectedMarketRowContext = createContext<string | undefined>(
  undefined,
);

export function useSelectedMarketRow(
  rows: readonly MarketRow[],
): readonly MarketRow[] {
  const selectedKey = useContext(SelectedMarketRowContext);
  const activeBackground = useTheme().bgActive.val;
  const hasSelectedRow =
    Boolean(selectedKey) && rows.some((row) => row.key === selectedKey);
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
