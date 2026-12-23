/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import { PerpTickerBarDesktop } from './PerpTickerBarDesktop';

let mockFrontTab = ETabRoutes.Perp;
const mockNavigationListeners = new Set<() => void>();
const mockInstrument = { mode: 'perp', coin: 'BTC' };
const mockAssetCtx = {
  coin: 'BTC',
  assetId: 0,
  ctx: { markPrice: '60000', fundingRate: '0.0000125' },
};

jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Button: Box,
    DashText: Box,
    DebugRenderTracker: Box,
    Divider: Box,
    IconButton: Box,
    ScrollView: Box,
    SizableText: Box,
    SkeletonContainer: Box,
    XStack: Box,
    YStack: Box,
    Tooltip: ({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        {renderTrigger}
        {renderContent}
      </>
    ),
    useClipboard: () => ({}),
    rootNavigationRef: {
      current: {
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { index: 0, routes: [{ name: mockFrontTab }] },
            },
          ],
        }),
        addListener: (_event: string, listener: () => void) => {
          mockNavigationListeners.add(listener);
          return () => mockNavigationListeners.delete(listener);
        },
      },
    },
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [mockInstrument],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsAllAssetCtxsAtom: () => [{ assetCtxsByDex: [] }],
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAssetAtom: () => [mockAssetCtx],
  usePerpsActiveAssetCtxAtom: () => [mockAssetCtx],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({
  useSpotActiveAssetAtom: () => [undefined],
  useSpotActiveAssetCtxAtom: () => [undefined],
  useSpotExternalMarketCapsAtom: () => [{}],
}));
jest.mock('../../hooks', () => ({
  ...jest.requireActual<typeof import('../../hooks/useFundingCountdown')>(
    '../../hooks/useFundingCountdown',
  ),
  usePerpSession: () => ({ currentToken: 'BTC' }),
}));
jest.mock('../../hooks/usePerpLatestTrade', () => ({
  usePerpLatestTrade: () => ({}),
}));
jest.mock('../../hooks/usePerpMarketForeground', () => ({
  usePerpMarketForeground: () => true,
}));
jest.mock('../../hooks/useShowPortfolio', () => ({
  useShowPortfolio: () => ({}),
}));
jest.mock('../../hooks/useSpotMetaMaps', () => ({
  useSpotMetaMaps: () => ({ tokenContractMap: {} }),
}));
jest.mock('../TokenSelector/PerpTokenSelector', () => ({
  PerpTokenSelector: () => null,
}));
jest.mock('../TokenSelector/PerpTokenSelectorRow', () => ({
  FavoriteButton: () => null,
}));

it('stops the funding countdowns while another tab is in front', () => {
  jest.useFakeTimers({ now: new Date('2026-12-11T10:59:50Z') });
  const showTab = (tab: ETabRoutes) =>
    act(() => {
      mockFrontTab = tab;
      mockNavigationListeners.forEach((listener) => listener());
    });
  const view = render(<PerpTickerBarDesktop />);
  // Beside the rate, and in its tooltip.
  expect(view.getAllByText(/00:10/)).toHaveLength(2);

  showTab(ETabRoutes.Home);
  act(() => jest.advanceTimersByTime(3000));
  expect(view.getAllByText(/00:10/)).toHaveLength(2);

  showTab(ETabRoutes.Perp);
  expect(view.getAllByText(/00:07/)).toHaveLength(2);
  jest.useRealTimers();
});
