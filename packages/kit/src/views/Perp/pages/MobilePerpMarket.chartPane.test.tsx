/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';

import { perpChartFullscreenStore } from '../PerpTabLayout/perpTabLayoutState';

import MobilePerpMarket from './MobilePerpMarket';

const WINDOW_WIDTH = 1372;
let mockPane: 'primary' | 'secondary' | undefined;

jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 1372, height: 896 }) },
  useWindowDimensions: () => ({ width: 1372, height: 896 }),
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
  const Press = ({
    testID,
    onPress,
  }: {
    testID?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {testID}
    </button>
  );
  return {
    Button: Box,
    GlassButtonCapsule: ({ children }: PropsWithChildren) => (
      <div data-testid="glass">{children}</div>
    ),
    Icon: () => null,
    IconButton: Press,
    NavBackButton: ({ onPress }: { onPress?: () => void }) => (
      <Press testID="nav-header-back" onPress={onPress} />
    ),
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    ScrollView: () => null,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    getIsInPageTwoColumn: () => true,
    rootNavigationRef: { current: null },
    useInPagePane: () => mockPane,
    useIsSplitDetailActive: () => mockPane === 'secondary',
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

beforeEach(() => {
  mockPane = 'secondary';
  act(() => perpChartFullscreenStore.setFullscreen(false));
});

describe('the chart column of the iPad Perps tab', () => {
  it('goes back to the form beside it from the whole window', () => {
    act(() => perpChartFullscreenStore.setFullscreen(true));
    const isFullscreen = renderHook(perpChartFullscreenStore.useIsFullscreen);
    const { getByTestId, rerender, queryByTestId } = render(
      <MobilePerpMarket columnWidth={WINDOW_WIDTH} />,
    );

    fireEvent.click(getByTestId('nav-header-back'));
    expect(isFullscreen.result.current).toBe(false);

    // The column is still wide while it slides back: a second tap must not
    // widen it again, and the button stays until the column is narrow.
    fireEvent.click(getByTestId('nav-header-back'));
    expect(isFullscreen.result.current).toBe(false);

    rerender(<MobilePerpMarket columnWidth={WINDOW_WIDTH / 2} />);
    expect(queryByTestId('nav-header-back')).toBeNull();
  });

  it('has the buttons of a native header', () => {
    const { getByTestId } = render(
      <MobilePerpMarket columnWidth={WINDOW_WIDTH} />,
    );
    for (const button of ['nav-header-back', 'favorite']) {
      expect(getByTestId(button).closest('[data-testid="glass"]')).toBeTruthy();
    }
  });

  it('has only the favorite button beside the form', () => {
    const { queryByTestId, queryAllByRole } = render(
      <MobilePerpMarket columnWidth={WINDOW_WIDTH / 2} />,
    );
    expect(queryByTestId('favorite')).not.toBeNull();
    // The form's chart button widens the chart.
    expect(queryAllByRole('button')).toEqual([]);
  });
});
