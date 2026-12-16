/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { tracePerpsMobileLayout } from '../utils/mobileLayoutTrace';

import MobilePerpMarket from './MobilePerpMarket';

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 1372, height: 896 }) },
}));
jest.mock('react-native-pager-view', () => ({
  NativeScroller: ({ children }: PropsWithChildren) => children,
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
    Page: Object.assign(Box, {
      Header: () => null,
      Body: ({
        children,
        minHeight,
      }: PropsWithChildren<{ minHeight?: number }>) => (
        <div data-testid="body" data-min-height={minHeight}>
          {children}
        </div>
      ),
    }),
    ScrollView: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useInPagePane: () => 'secondary',
    useIsSplitDetailActive: () => true,
    usePageWidth: () => 1372,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  };
});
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
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../hooks/useAppRoute', () => ({ useAppRoute: () => ({}) }));
jest.mock('../../../components/TabPageHeader/headerLayout', () => ({}));
jest.mock('../components/MarketDetail/PerpFundingChart', () => ({}));
jest.mock('../components/MarketDetail/PerpMarketIntroContent', () => ({}));
jest.mock('../components/PerpCandles', () => ({}));
jest.mock('../components/PerpMarketFooter', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../components/PerpOrderBook', () => ({}));
jest.mock('../components/PerpRecentTrades', () => ({}));
jest.mock('../components/TickerBar/MobilePerpMarketHeader', () => ({}));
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
  it('has only the favorite button, in the glass of a native header', () => {
    const { getByTestId, queryAllByRole } = render(<MobilePerpMarket />);
    expect(
      getByTestId('favorite').closest('[data-testid="glass"]'),
    ).toBeTruthy();
    // The form's chart button opens the chart's own page.
    expect(queryAllByRole('button')).toEqual([]);
  });

  it('is as wide as its column from the start, without measuring it', () => {
    render(<MobilePerpMarket />);
    expect(jest.mocked(tracePerpsMobileLayout).mock.calls).toContainEqual([
      expect.anything(),
      expect.objectContaining({ effectivePageWidth: 686 }),
    ]);
  });

  it('is as tall as its column on Android, not as the window behind the tab bar', () => {
    const restore = jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    const { getByTestId } = render(<MobilePerpMarket />);
    restore.restore();
    expect(getByTestId('body').dataset.minHeight).toBeUndefined();
  });
});
