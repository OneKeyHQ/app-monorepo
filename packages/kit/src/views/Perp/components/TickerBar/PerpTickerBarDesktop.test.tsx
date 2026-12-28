/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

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
  const { useState } = jest.requireActual<typeof import('react')>('react');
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
    Tooltip: function Tooltip({
      renderTrigger,
      renderContent,
    }: {
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) {
      const [open, setOpen] = useState(false);
      return (
        <div
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
        >
          {renderTrigger}
          {open ? renderContent : null}
        </div>
      );
    },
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

it('shares the funding clock with a tooltip opened between ticks and pauses off tab', () => {
  jest.useFakeTimers({ now: new Date('2026-12-11T10:59:50Z') });
  const timers: Pick<Window, 'setInterval' | 'clearInterval'> = globalThis;
  const start = jest.spyOn(timers, 'setInterval');
  const stop = jest.spyOn(timers, 'clearInterval');
  const liveClocks = () =>
    start.mock.results.filter(
      ({ value }, index) =>
        start.mock.calls[index][1] === 1000 &&
        !stop.mock.calls.some(([id]) => id === value),
    ).length;
  const showTab = (tab: ETabRoutes) =>
    act(() => {
      mockFrontTab = tab;
      mockNavigationListeners.forEach((listener) => listener());
    });
  const view = render(<PerpTickerBarDesktop />);
  const trigger = view.getByText('00:10');
  expect(liveClocks()).toBe(1);
  act(() => jest.advanceTimersByTime(500));
  fireEvent.mouseEnter(trigger);
  expect(view.getAllByText(/00:10/)).toHaveLength(2);
  expect(liveClocks()).toBe(1);

  showTab(ETabRoutes.Home);
  expect(liveClocks()).toBe(0);
  act(() => jest.advanceTimersByTime(2500));
  expect(view.getAllByText(/00:10/)).toHaveLength(2);

  showTab(ETabRoutes.Perp);
  expect(view.getAllByText(/00:07/)).toHaveLength(2);
  fireEvent.mouseLeave(trigger);
  expect(liveClocks()).toBe(1);
  act(() => jest.advanceTimersByTime(1000));
  expect(trigger.textContent).toBe('00:06');
  view.unmount();
  expect(liveClocks()).toBe(0);
  jest.restoreAllMocks();
  jest.useRealTimers();
});
