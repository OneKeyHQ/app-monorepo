import { memo, useCallback, useMemo, useRef, useState } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { Stack } from '@onekeyhq/components';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  RECENT_TRADES_ROW_HEIGHT,
  RECENT_TRADE_EXPLORER_ACTION,
  buildRecentTradeRow,
  buildRecentTradesNativeSnapshot,
  getRecentTradeExplorerUrl,
  getRecentTradeKey,
  getRecentTradeSlotIndex,
  getRecentTradeSlotKey,
  getRecentTradesColumnWidths,
} from './recentTradeRows';

import type { IRecentTradesNativeRowsProps } from './RecentTradesNativeRows.types';
import type {
  DataRow,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent } from 'react-native';

export const RECENT_TRADES_NATIVE_ROWS_SUPPORTED = true;

// Rows are drawn natively inside the page's scroll view. NativeList has no
// insert patch, so a new trade at the top would replace the whole snapshot on
// every push (about as slow as the React rows). Rows are keyed by position
// instead: a push shifts values through fixed slots and sends value patches.
function RecentTradesNativeRowsView({
  trades,
  priceDecimals,
  szDecimals,
}: IRecentTradesNativeRowsProps) {
  const intl = useIntl();
  const theme = useNativeListTheme();
  const listRef = useRef<NativeListRef>(null);
  const [width, setWidth] = useState(0);
  const widths = useMemo(() => getRecentTradesColumnWidths(width), [width]);
  const explorerLabel = intl.formatMessage({
    id: ETranslations.settings_view_transaction_in_explorer,
  });

  // A trade's row content never changes once built, so it stays cached until
  // the shared precision, the size precision or the layout changes.
  const rowCache = useMemo(() => {
    noop(priceDecimals, szDecimals, widths, explorerLabel);
    return new Map<string, DataRow>();
  }, [explorerLabel, priceDecimals, szDecimals, widths]);

  const rows = useMemo(() => {
    const tradeKeys = new Set<string>();
    const nextRows = trades.map((trade, index) => {
      const tradeKey = getRecentTradeKey(trade);
      tradeKeys.add(tradeKey);
      let row = rowCache.get(tradeKey);
      if (!row) {
        row = buildRecentTradeRow({
          trade,
          priceDecimals,
          szDecimals,
          widths,
          explorerLabel,
        });
        rowCache.set(tradeKey, row);
      }
      return { ...row, key: getRecentTradeSlotKey(index) };
    });
    // Drop trades that left the list so the cache stays at its size.
    if (rowCache.size > nextRows.length) {
      for (const key of rowCache.keys()) {
        if (!tradeKeys.has(key)) rowCache.delete(key);
      }
    }
    return nextRows;
  }, [explorerLabel, priceDecimals, rowCache, szDecimals, trades, widths]);

  const snapshot = useMemo(
    () => buildRecentTradesNativeSnapshot({ rows, theme }),
    [rows, theme],
  );
  const nativeSnapshot = useNativeListSnapshot({ snapshot, listRef });

  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey !== RECENT_TRADE_EXPLORER_ACTION) return;
      const trade = trades[getRecentTradeSlotIndex(event.rowKey)];
      const url = trade ? getRecentTradeExplorerUrl(trade.hash) : undefined;
      if (url) openUrlExternal(url);
    },
    [trades],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0) setWidth(nextWidth);
  }, []);

  return (
    <Stack
      width="100%"
      height={trades.length * RECENT_TRADES_ROW_HEIGHT}
      onLayout={handleLayout}
      testID="perp-recent-trades-native-list"
    >
      {width > 0 ? (
        <NativeList
          ref={listRef}
          style={{ flex: 1 }}
          snapshot={nativeSnapshot}
          scrollEnabled={false}
          onRowAction={handleRowAction}
        />
      ) : null}
    </Stack>
  );
}

export const RecentTradesNativeRows = memo(RecentTradesNativeRowsView);
