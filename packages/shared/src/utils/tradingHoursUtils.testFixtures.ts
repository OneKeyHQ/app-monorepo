import type { IMarketStockTradingHours } from '../../types/marketV2';

// Server contract example: Dec 7, 2026, requested in Asia/Shanghai.
export const US_MARKET_23X5_CONFIG: IMarketStockTradingHours = {
  timeZone: 'America/New_York',
  validUntil: 1_796_695_200,
  sessions: [
    {
      key: 'preMarket',
      description: '17:00 – 22:29',
      start: 1_796_634_000,
      end: 1_796_653_800,
    },
    {
      key: 'regular',
      description: '22:30 – 04:59',
      start: 1_796_653_800,
      end: 1_796_677_200,
    },
    {
      key: 'postMarket',
      description: '05:00 – 08:59',
      start: 1_796_677_200,
      end: 1_796_691_600,
    },
    {
      key: 'closed',
      description: 'Daily break 09:00 – 10:00; weekends and US market holidays',
      start: 1_796_691_600,
      end: 1_796_695_200,
    },
    {
      key: 'overnight',
      description: '10:00 – 16:59',
      start: 1_796_608_800,
      end: 1_796_634_000,
    },
    {
      key: 'halted',
      description: 'Trading in the underlying stock is temporarily paused.',
      start: 0,
      end: 0,
    },
  ],
};
