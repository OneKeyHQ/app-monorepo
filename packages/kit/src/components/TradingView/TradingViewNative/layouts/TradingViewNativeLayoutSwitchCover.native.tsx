import { Stack } from '@onekeyhq/components';

import { TradingViewChartLoadingMask } from '../../TradingViewChartLoadingMask';

/** The charts as they were on screen; the apps keep none. */
export type ITradingViewNativeChartsPicture = never;

export function copyTradingViewNativeChartsPicture(
  _charts: unknown,
): ITradingViewNativeChartsPicture | null {
  return null;
}

/** Stands in for the page's charts while a layout opens. */
export function TradingViewNativeLayoutSwitchCover(_props: {
  onChartsBack?: () => void;
  picture: ITradingViewNativeChartsPicture | null;
}) {
  return (
    <Stack
      flex={1}
      width="100%"
      height="100%"
      minHeight={0}
      position="relative"
      testID="trading-view-native-layout-loading"
    >
      <TradingViewChartLoadingMask />
    </Stack>
  );
}
