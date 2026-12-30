import { memo, useCallback, useMemo, useRef, useState } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { noop } from 'lodash';
import { useIntl } from 'react-intl';
import { type LayoutChangeEvent, useWindowDimensions } from 'react-native';

import { Stack, useTheme } from '@onekeyhq/components';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  buildRecentTradeRow,
  buildRecentTradesNativeSnapshot,
  getRecentTradeExplorerActionUrl,
  getRecentTradeKey,
  getRecentTradeSlotKey,
  getRecentTradesColumnWidths,
} from './recentTradeRows';

import type { IRecentTradesNativeRowsProps } from './RecentTradesNativeRows.types';
import type {
  DataRow,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

export const RECENT_TRADES_NATIVE_ROWS_SUPPORTED = true;

// Rows are drawn and scrolled natively inside the chart book pager. NativeList
// has no insert patch, so a new trade at the top would replace the whole
// snapshot on every push (about as slow as the React rows). Rows are keyed by
// position instead: a push shifts values through fixed slots and sends value
// patches.
function RecentTradesNativeRowsView({
  trades,
  priceDecimals,
  szDecimals,
  scrollEnabled = true,
  listHeader,
  listEmpty,
  testID,
}: IRecentTradesNativeRowsProps) {
  const intl = useIntl();
  const nativeTheme = useNativeListTheme();
  const { bgAccent, bgCriticalStrong } = useTheme();
  const theme = useMemo(
    () => ({
      ...nativeTheme,
      positive: bgAccent.val,
      negative: bgCriticalStrong.val,
    }),
    [bgAccent.val, bgCriticalStrong.val, nativeTheme],
  );
  const listRef = useRef<NativeListRef>(null);
  const { width: windowWidth } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const width = measuredWidth > 0 ? measuredWidth : Math.round(windowWidth);
  const widths = useMemo(() => getRecentTradesColumnWidths(width), [width]);
  const labels = useMemo(
    () => ({
      explorer: intl.formatMessage({
        id: ETranslations.settings_view_transaction_in_explorer,
      }),
      buy: intl.formatMessage({ id: ETranslations.global_buy }),
      sell: intl.formatMessage({ id: ETranslations.global_sell }),
    }),
    [intl],
  );

  // Cache row content until its shared formatting or layout changes.
  const rowCache = useMemo(() => {
    noop(priceDecimals, szDecimals, widths, labels);
    return new Map<string, DataRow>();
  }, [labels, priceDecimals, szDecimals, widths]);

  const rows = useMemo(() => {
    if (width <= 0) return [];
    const tradeKeys = new Set<string>();
    const nextRows = trades.map((trade, index) => {
      const tradeKey = `${trade.coin}:${getRecentTradeKey(trade)}`;
      tradeKeys.add(tradeKey);
      let row = rowCache.get(tradeKey);
      if (!row) {
        row = buildRecentTradeRow({
          trade,
          priceDecimals,
          szDecimals,
          widths,
          explorerLabel: labels.explorer,
          sideLabel: trade.side === 'B' ? labels.buy : labels.sell,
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
  }, [labels, priceDecimals, rowCache, szDecimals, trades, width, widths]);

  const snapshot = useMemo(
    () => buildRecentTradesNativeSnapshot({ rows, theme }),
    [rows, theme],
  );
  const nativeSnapshot = useNativeListSnapshot({ snapshot, listRef });

  const handleRowAction = useCallback((event: RowActionEvent) => {
    const url = getRecentTradeExplorerActionUrl(event.actionKey);
    if (url) openUrlExternal(url);
  }, []);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0) setMeasuredWidth(nextWidth);
  }, []);

  return (
    <Stack
      flex={1}
      minHeight={0}
      width="100%"
      onLayout={handleLayout}
      testID={testID ?? 'perp-recent-trades-native-list'}
    >
      <NativeList
        ref={listRef}
        style={{ flex: 1 }}
        snapshot={nativeSnapshot}
        scrollEnabled={scrollEnabled}
        listHeader={listHeader}
        listEmpty={listEmpty}
        onRowAction={handleRowAction}
      />
    </Stack>
  );
}

export const RecentTradesNativeRows = memo(RecentTradesNativeRowsView);
