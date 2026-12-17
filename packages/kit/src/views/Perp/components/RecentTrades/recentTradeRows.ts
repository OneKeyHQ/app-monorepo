import BigNumber from 'bignumber.js';

import { s } from '@onekeyhq/components/src/utils/scale';
import { HYPER_LIQUID_ORIGIN } from '@onekeyhq/shared/src/consts/perp';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IRecentTrade } from '@onekeyhq/shared/types/hyperliquid/sdk';

import type {
  DataColumn,
  DataRow,
  NativeListSnapshot,
  NativeListTheme,
} from '@onekeyfe/react-native-native-list';

const EXPLORER_ACTION_PREFIX = 'explorer:';
// Matches the inline React row: px $5 and a 24px row.
export const RECENT_TRADES_HORIZONTAL_PADDING = s(20);
export const RECENT_TRADES_ROW_HEIGHT = 24;

export function getRecentTradeKey(trade: IRecentTrade) {
  return `${trade.time}:${trade.tid}`;
}

const SLOT_KEY_PREFIX = 'slot-';

export function getRecentTradeSlotKey(index: number) {
  return `${SLOT_KEY_PREFIX}${index}`;
}

function isRecentTradeHash(hash: string | undefined): hash is string {
  return hash?.length === 66 && /^0x[0-9a-f]{64}$/i.test(hash);
}

export function getRecentTradeExplorerUrl(hash: string | undefined) {
  return isRecentTradeHash(hash)
    ? `${HYPER_LIQUID_ORIGIN}/explorer/tx/${hash}`
    : undefined;
}

export function getRecentTradeExplorerActionUrl(actionKey: string | undefined) {
  return actionKey?.startsWith(EXPLORER_ACTION_PREFIX)
    ? getRecentTradeExplorerUrl(actionKey.slice(EXPLORER_ACTION_PREFIX.length))
    : undefined;
}

// Column shares of the inline React row: time 40%, price 24%, size 36%.
export function getRecentTradesColumnWidths(listWidth: number) {
  const content = Math.max(0, listWidth - 2 * RECENT_TRADES_HORIZONTAL_PADDING);
  const time = Math.floor(content * 0.4);
  const price = Math.floor(content * 0.24);
  return { time, price, size: content - time - price };
}

export type IRecentTradesColumnWidths = ReturnType<
  typeof getRecentTradesColumnWidths
>;

export function buildRecentTradeRow({
  trade,
  priceDecimals,
  szDecimals,
  widths,
  explorerLabel,
  sideLabel,
}: {
  trade: IRecentTrade;
  priceDecimals: number;
  szDecimals?: number;
  widths: IRecentTradesColumnWidths;
  explorerLabel: string;
  sideLabel: string;
}): DataRow {
  const price = formatLocalizedNumberString(
    new BigNumber(trade.px).toFixed(priceDecimals),
  );
  const size = formatLocalizedNumberString(
    szDecimals === undefined
      ? trade.sz
      : new BigNumber(trade.sz).toFixed(szDecimals),
  );
  const time = formatTime(new Date(trade.time), {
    formatTemplate: 'HH:mm:ss',
  });
  const timeColumn: DataColumn = { key: 'time', text: time };
  const priceColumn: DataColumn = {
    key: 'price',
    text: price,
    tone: trade.side === 'B' ? 'positive' : 'negative',
  };
  const sizeColumn: DataColumn = {
    key: 'size',
    text: size,
    alignment: 'end',
  };
  const hasExplorer = isRecentTradeHash(trade.hash);
  return {
    type: 'dataRow',
    key: getRecentTradeKey(trade),
    height: RECENT_TRADES_ROW_HEIGHT,
    separator: false,
    // Only the explorer icon is interactive, as in the React row.
    pressDisabled: true,
    accessibilityLabel: `${time} ${sideLabel} ${price} ${size}`,
    columns: [timeColumn, priceColumn, sizeColumn],
    tableColumns: [
      {
        ...timeColumn,
        width: widths.time,
        ...(hasExplorer
          ? {
              actions: [
                {
                  name: 'OpenOutline',
                  actionKey: `${EXPLORER_ACTION_PREFIX}${trade.hash}`,
                  accessibilityLabel: `${time} · ${explorerLabel}`,
                },
              ],
              actionPlacement: 'inline' as const,
            }
          : {}),
      },
      { ...priceColumn, width: widths.price },
      { ...sizeColumn, width: widths.size },
    ],
    style: {
      horizontalPadding: RECENT_TRADES_HORIZONTAL_PADDING,
      verticalPadding: 0,
      columnGap: 0,
      columns: {
        fontSize: 12,
        lineHeight: 16,
        fontWeight: 'regular',
        tabularNumbers: true,
      },
    },
  };
}

export function buildRecentTradesNativeSnapshot({
  rows,
  theme,
}: {
  rows: DataRow[];
  theme: NativeListTheme;
}): NativeListSnapshot {
  return {
    schemaVersion: 1,
    generation: 1,
    layout: { kind: 'linear' },
    selection: { mode: 'none', selectedKeys: [] },
    theme,
    rows,
  };
}
