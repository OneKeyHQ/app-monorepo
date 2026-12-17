import type { IRecentTrade } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  buildRecentTradeRow,
  getRecentTradeExplorerActionUrl,
  getRecentTradeExplorerUrl,
  getRecentTradeKey,
  getRecentTradeSlotKey,
  getRecentTradesColumnWidths,
} from './recentTradeRows';

const HASH: IRecentTrade['hash'] = `0x${'ab'.repeat(32)}`;

function trade(overrides: Partial<IRecentTrade> = {}): IRecentTrade {
  return {
    coin: 'BTC',
    side: 'B',
    px: '45293.5',
    sz: '0.0027',
    time: 1_765_800_000_000,
    hash: HASH,
    tid: 1,
    ...overrides,
  } as IRecentTrade;
}

describe('recent trade native rows', () => {
  it('splits the content width like the inline React row', () => {
    const widths = getRecentTradesColumnWidths(402);
    expect(widths.time + widths.price + widths.size).toBe(402 - 40);
    expect(widths.time).toBe(Math.floor(362 * 0.4));
    expect(widths.price).toBe(Math.floor(362 * 0.24));
    expect(getRecentTradesColumnWidths(0)).toEqual({
      time: 0,
      price: 0,
      size: 0,
    });
  });

  it('keys rows by position', () => {
    expect(getRecentTradeSlotKey(7)).toBe('slot-7');
  });

  it('links only well-formed transaction hashes', () => {
    expect(getRecentTradeExplorerUrl(HASH)).toContain(`/explorer/tx/${HASH}`);
    expect(getRecentTradeExplorerUrl('0x123')).toBeUndefined();
    expect(getRecentTradeExplorerUrl(undefined)).toBeUndefined();
  });

  it('resolves a queued action to the clicked trade after the slot changes', () => {
    const buildSlot = (entry: IRecentTrade) => ({
      ...buildRecentTradeRow({
        trade: entry,
        priceDecimals: 2,
        widths: getRecentTradesColumnWidths(402),
        explorerLabel: 'View in explorer',
        sideLabel: entry.side === 'B' ? 'Buy' : 'Sell',
      }),
      key: getRecentTradeSlotKey(0),
    });
    const clicked = buildSlot(trade());
    const nextHash = `0x${'cd'.repeat(32)}` as IRecentTrade['hash'];
    const replacement = buildSlot(
      trade({ coin: 'ETH', side: 'A', hash: nextHash }),
    );
    const getAction = (row: typeof clicked) =>
      row.tableColumns?.[0].actions?.[0].actionKey;
    expect(replacement.key).toBe(clicked.key);
    expect(getRecentTradeExplorerActionUrl(getAction(clicked))).toBe(
      getRecentTradeExplorerUrl(HASH),
    );
    expect(getRecentTradeExplorerActionUrl(getAction(replacement))).toBe(
      getRecentTradeExplorerUrl(nextHash),
    );
    expect(replacement.accessibilityLabel).toContain('Sell');
  });

  it.each([
    undefined,
    'press',
    'explorer:0x0',
    `other:${HASH}`,
    `explorer:${HASH}\n`,
  ])('drops invalid actions (%s)', (action) => {
    expect(getRecentTradeExplorerActionUrl(action)).toBeUndefined();
  });

  it('formats a buy with shared price precision and an explorer action', () => {
    const row = buildRecentTradeRow({
      trade: trade(),
      priceDecimals: 2,
      szDecimals: 5,
      widths: getRecentTradesColumnWidths(402),
      explorerLabel: 'View in explorer',
      sideLabel: 'Buy',
    });
    expect(row.key).toBe(getRecentTradeKey(trade()));
    const [time, price, size] = row.tableColumns ?? [];
    expect(price).toMatchObject({ text: '45,293.50', tone: 'positive' });
    expect(size).toMatchObject({ text: '0.00270', alignment: 'end' });
    expect(time.actions).toEqual([
      expect.objectContaining({
        name: 'OpenOutline',
        actionKey: `explorer:${HASH}`,
      }),
    ]);
    expect(row.pressDisabled).toBe(true);
    expect(row.accessibilityLabel).toContain('Buy 45,293.50 0.00270');
    expect(time.actions?.[0].accessibilityLabel).toContain('View in explorer');
    expect(row.accessibilityLabel).not.toContain('View in explorer');
  });

  it('marks a sell and drops the action without a valid hash', () => {
    const row = buildRecentTradeRow({
      trade: trade({ side: 'A', hash: '0x0' as IRecentTrade['hash'] }),
      priceDecimals: 0,
      widths: getRecentTradesColumnWidths(402),
      explorerLabel: 'View in explorer',
      sideLabel: '卖出',
    });
    const [time, price, size] = row.tableColumns ?? [];
    expect(price).toMatchObject({ text: '45,294', tone: 'negative' });
    expect(size.text).toBe('0.0027');
    expect(time.actions).toBeUndefined();
    expect(row.accessibilityLabel).toContain('卖出 45,294 0.0027');
  });
});
