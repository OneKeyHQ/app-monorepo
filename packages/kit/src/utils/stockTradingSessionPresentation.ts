import type { IColorTokens } from '@onekeyhq/components';

export type IStockTradingSessionColorKey =
  | 'preMarket'
  | 'regular'
  | 'postMarket'
  | 'overnight'
  | 'closed'
  | 'halted';

/**
 * Text color of each US trading session, shared by the market-status chip
 * (PerpsBadges), the trading-hours panel and the stock chart's hover card so
 * one session reads the same everywhere. Each extended session has its own
 * hue, following TradingView's pre / regular / post / overnight palette
 * (orange, green, blue, purple). Post-market uses `$textInfo` because
 * `$iconInfo` drops to a dimmer step in dark mode.
 */
export const STOCK_TRADING_SESSION_COLORS: Record<
  IStockTradingSessionColorKey,
  IColorTokens
> = {
  preMarket: '$orange11',
  regular: '$textSuccess',
  postMarket: '$textInfo',
  overnight: '$purple11',
  closed: '$textSubdued',
  halted: '$textCritical',
};
