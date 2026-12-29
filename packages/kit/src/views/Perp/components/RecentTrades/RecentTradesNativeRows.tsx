import type { IRecentTradesNativeRowsProps } from './RecentTradesNativeRows.types';

// Web and the extension keep the React rows; only iOS and Android draw them
// natively, so this entry keeps NativeList out of the web bundles.
export const RECENT_TRADES_NATIVE_ROWS_SUPPORTED = false;

export function RecentTradesNativeRows(_props: IRecentTradesNativeRowsProps) {
  return null;
}
