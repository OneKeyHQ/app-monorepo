import type { MarketBadgeModel } from '@onekeyfe/react-native-native-list';

// The 24/7 mark after the stock name in NativeList rows, drawn from the
// shared icon registry so web, iOS and Android render the same glyph.
export const MARKET_STOCK_ALWAYS_OPEN_ICON_NAME = 'Clock247Outline';
export const MARKET_STOCK_ALWAYS_OPEN_ICON_SIZE = 14;
export const MARKET_STOCK_ALWAYS_OPEN_LABEL = '24/7';

export function buildMarketStockAlwaysOpenBadge({
  key,
  tintColor,
}: {
  key: string;
  tintColor: string;
}): MarketBadgeModel {
  return {
    key,
    iconName: MARKET_STOCK_ALWAYS_OPEN_ICON_NAME,
    iconSize: MARKET_STOCK_ALWAYS_OPEN_ICON_SIZE,
    tintColor,
    style: { height: MARKET_STOCK_ALWAYS_OPEN_ICON_SIZE },
    accessibilityLabel: MARKET_STOCK_ALWAYS_OPEN_LABEL,
  };
}
