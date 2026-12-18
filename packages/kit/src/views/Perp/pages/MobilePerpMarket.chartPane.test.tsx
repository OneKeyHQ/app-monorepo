/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { fireEvent, render } from '@testing-library/react';

import type { ITradingTabsProps } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { tracePerpsMobileLayout } from '../utils/mobileLayoutTrace';

import MobilePerpMarket from './MobilePerpMarket';

jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: 1372, height: 896 }),
  Dimensions: { get: () => ({ width: 1372, height: 896 }) },
}));
jest.mock('react-native-pager-view', () => ({
  __esModule: true,
  default: () => null,
  NativeScroller: ({ children }: PropsWithChildren) => children,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { createAnimatedComponent: (component: unknown) => component },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => children ?? null;
  return {
    useTabSceneWindow: () => ({ width: 1372, height: 896 }),
    Button: Box,
    GlassButtonCapsule: ({ children }: PropsWithChildren) => (
      <div data-testid="glass">{children}</div>
    ),
    Icon: () => null,
    Page: Object.assign(
      ({
        children,
        scrollEnabled,
      }: PropsWithChildren<{ scrollEnabled?: boolean }>) => (
        <div data-testid="page" data-scrolls={scrollEnabled}>
          {children}
        </div>
      ),
      {
        Header: () => null,
        Body: Box,
      },
    ),
    ScrollView: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useInPagePane: () => 'secondary',
    useScrollContentTabBarOffset: () => 0,
    usePageWidth: () => 1372,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  };
});
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: ({
    children,
    activeTab,
    onTabChange,
    swipeEnabled,
  }: ITradingTabsProps<string>) => (
    <div data-testid="pager" data-swipe={swipeEnabled}>
      {children('orderbook', activeTab === 'orderbook')}
      <button type="button" onClick={() => onTabChange('info')}>
        Info
      </button>
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/AppPager', () => ({}));
jest.mock('@onekeyhq/kit/src/components/TradingModeBadge', () => ({
  TradingModeBadge: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings',
  () => ({ useTradingViewNativeSubIndicatorCount: () => 0 }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp', coin: 'ETH' }],
}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({
  shouldRedirectOnboardingToTravelMode: () => false,
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{}],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../hooks/useAppRoute', () => ({ useAppRoute: () => ({}) }));
jest.mock('../../../components/TabPageHeader/headerLayout', () => ({}));
jest.mock('../components/MarketDetail/PerpFundingChart', () => ({}));
jest.mock('../components/MarketDetail/PerpMarketIntroContent', () => ({}));
jest.mock('../components/PerpCandles', () => ({
  PerpCandles: ({
    onInteractionOverlayOpenChange,
  }: {
    onInteractionOverlayOpenChange: (open: boolean) => void;
  }) => (
    <button type="button" onClick={() => onInteractionOverlayOpenChange(true)}>
      Draw
    </button>
  ),
}));
jest.mock('../components/PerpMarketFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../components/PerpOrderBook', () => ({}));
jest.mock('../components/PerpRecentTrades', () => ({}));
jest.mock('../components/perpPagerNativeTabBar', () => ({
  usePerpPagerNativeTabBarStyle: () => undefined,
}));
jest.mock('../components/TickerBar/MobilePerpMarketHeader', () => ({
  MobilePerpMarketHeader: () => null,
}));
jest.mock('../components/TokenSelector/PerpTokenSelectorRow', () => ({
  FavoriteButton: () => <div data-testid="favorite" />,
}));
jest.mock('../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({ displayName: 'ETH', mode: 'perp' }),
}));
jest.mock('../hooks/usePerpMarketDetail', () => ({
  usePerpResolvedMarketDetail: () => ({}),
}));
jest.mock('../hooks/usePerpMarketTabList', () => ({
  usePerpMarketTabList: () => [],
}));
jest.mock('../hooks/usePrewarmPerpsTokenSelectorImages', () => ({
  usePrewarmPerpsTokenSelectorImages: () => jest.fn(),
}));
jest.mock('../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: PropsWithChildren) =>
    children,
}));
jest.mock('../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../utils/mobileLayoutTrace', () => ({
  tracePerpsMobileLayout: jest.fn(),
}));
jest.mock('../utils/preloadPerpsTokenSelector', () => ({}));

describe('the chart column of the Perps tab', () => {
  it('releases the swipe lock when leaving a chart with a drawing tool selected', () => {
    const view = render(<MobilePerpMarket />);
    fireEvent.click(view.getByText('Draw'));
    expect(view.getByTestId('pager').dataset.swipe).toBe('false');
    fireEvent.click(view.getByText('Info'));
    expect(view.getByTestId('pager').dataset.swipe).toBe('true');
  });

  it('has only the favorite button, in the glass of a native header', () => {
    const { getByTestId } = render(<MobilePerpMarket />);
    expect(
      getByTestId('favorite').closest('[data-testid="glass"]'),
    ).toBeTruthy();
  });

  it('is as wide as its column from the start, without measuring it', () => {
    render(<MobilePerpMarket />);
    expect(jest.mocked(tracePerpsMobileLayout).mock.calls).toContainEqual([
      expect.anything(),
      expect.objectContaining({ effectivePageWidth: 686 }),
    ]);
  });

  // A page that scrolls is as tall as its content, and the chart fills what is
  // left of the column: in a scrolling page that is nothing.
  it('fills its column on Android instead of scrolling past it', () => {
    const restore = jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    const { getByTestId } = render(<MobilePerpMarket />);
    restore.restore();
    expect(getByTestId('page').dataset.scrolls).toBe('false');
  });
});
