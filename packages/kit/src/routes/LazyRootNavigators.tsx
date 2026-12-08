import { View } from 'react-native';

import LazyLoad from '@onekeyhq/shared/src/lazyLoad';

// The confirm sheet fits its content. The first time it opens, before its navigator has loaded, this holds it at the
// height it opens at (OPENING_HEIGHT in ConfirmSheetHeight) rather than the screen's, so it eases only once (S1.1).
const CONFIRM_SHEET_OPENING_STYLE = { height: 296 };

// Keep lazy component identities outside the route configuration module so
// refreshing its non-component dependencies cannot remount active navigators.
export const ModalNavigator = LazyLoad(async () => {
  const { ModalNavigator: Component } = await import('./Modal/Navigator');
  return { default: Component };
});

export const preloadModalNavigator = () => ModalNavigator.preload();

export const IOSFullScreenNavigator = LazyLoad(async () => {
  const { IOSFullScreenNavigator: Component } =
    await import('./Modal/Navigator');
  return { default: Component };
});

export const ConfirmSheetNavigator = LazyLoad(
  async () => {
    const { ConfirmSheetNavigator: Component } =
      await import('./Modal/Navigator');
    return { default: Component };
  },
  undefined,
  <View style={CONFIRM_SHEET_OPENING_STYLE} />,
);

export const FullScreenPushNavigator = LazyLoad(async () => {
  const { FullScreenPushNavigator: Component } =
    await import('./Modal/Navigator');
  return { default: Component };
});

export const OnboardingNavigator = LazyLoad(async () => {
  const { OnboardingNavigator: Component } = await import('./Modal/Navigator');
  return { default: Component };
});

export const WebViewNavigator = LazyLoad(async () => {
  const { WebViewNavigator: Component } = await import('./WebView/Navigator');
  return { default: Component };
});

export const TradingViewNativeFullscreenPage = LazyLoad(async () => {
  const { TradingViewNativeFullscreenPage: Component } =
    await import('../components/TradingView/TradingViewNative/TradingViewNativePresentation');
  return { default: Component };
});
