import { YStack } from '@onekeyhq/components';
import {
  type IMobileTradingTabProgress,
  MOBILE_TRADING_TAB_BAR_PROPS,
  MobileTradingTabBar,
  MobileTradingTabBarItem,
} from '@onekeyhq/kit/src/components/MobileTradingTabBar';

export const MARKET_TAB_INSET = '$5';

export function MarketMobileTabs({
  tabNames,
  indexDecimal,
  selectedTab,
  onTabPress,
  getLabel,
  testIDPrefix,
  height,
  nativeOverlay = false,
}: {
  tabNames: string[];
  indexDecimal?: IMobileTradingTabProgress['indexDecimal'];
  selectedTab: string;
  onTabPress: (name: string) => void;
  getLabel?: (name: string) => string;
  testIDPrefix: string;
  height: number;
  nativeOverlay?: boolean;
}) {
  return (
    <YStack {...MOBILE_TRADING_TAB_BAR_PROPS} height={height} flexShrink={0}>
      {nativeOverlay ? null : (
        <MobileTradingTabBar
          selectedItemId={selectedTab}
          progress={indexDecimal ? { tabs: tabNames, indexDecimal } : undefined}
          inset={MARKET_TAB_INSET}
        >
          {tabNames.map((name, index) => (
            <MobileTradingTabBarItem
              key={name}
              id={name}
              testID={`${testIDPrefix}-${index}`}
              label={getLabel?.(name) ?? name}
              height={height - 1}
              isFocused={name === selectedTab}
              onPress={() => onTabPress(name)}
            />
          ))}
        </MobileTradingTabBar>
      )}
    </YStack>
  );
}
