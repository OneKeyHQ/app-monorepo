import { Icon } from '@onekeyhq/components';

// The 24/7 mark beside the stock symbol in the stock lists.
export function MarketStockAlwaysOpenIcon() {
  return (
    <Icon
      name="Clock247Outline"
      size="$3.5"
      color="$iconSuccess"
      flexShrink={0}
      accessibilityLabel="24/7"
    />
  );
}
