/** @jest-environment jsdom */

import { useContext } from 'react';
import type { PropsWithChildren } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import { EModalMarketRoutes } from '@onekeyhq/kit/src/views/Market/router/types';
import type { IInterfaceOrientation } from '@onekeyhq/shared/src/modules/InterfaceOrientation';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';

import { TradingViewNativeChartActiveContext } from './TradingViewNativeChartActiveContext';
import { TradingViewNativeChartReadyContext } from './TradingViewNativeChartReadyContext';
import { useIsTradingViewNativeFullscreenActive } from './tradingViewNativeFullscreenState';
import { TradingViewNativeFullscreenTrailingInsetContext } from './TradingViewNativeFullscreenTrailingInsetContext';
import {
  TradingViewNativeFullscreenPage,
  TradingViewNativePresentation,
  pushTradingViewNativeFullscreenModal,
} from './TradingViewNativePresentation.ios';

import type { LayoutChangeEvent } from 'react-native';
import type { Edge } from 'react-native-safe-area-context';

let mockPageLayout: ((event: LayoutChangeEvent) => void) | undefined;
let mockChartReady: (() => void) | undefined;
let mockIsFocused = true;
let mockIsNativeIOSPad = false;
let mockIsFoldableIPhone = false;
let mockInterfaceOrientation: IInterfaceOrientation = 'portrait';
const mockOrientationListeners = new Set<() => void>();
const mockDispatch = jest.fn();
const mockBootRecoveryLayoutHandler = jest.fn();
const mockUseIOSBootRecoveryMainUILayout = jest.fn<
  typeof mockBootRecoveryLayoutHandler | undefined,
  [{ source: string; enabled?: boolean; canReport?: boolean }]
>(() => mockBootRecoveryLayoutHandler);
const mockPageNavigation = {
  setOptions: jest.fn(),
};
const mockRootState = {
  key: 'root',
  index: 1,
  routes: [
    { key: 'main', name: 'main', params: undefined },
    {
      key: 'fullscreen',
      name: ERootRoutes.TradingViewNativeFullscreen,
      params: { presentationId: '' },
    },
  ],
};

jest.mock('@react-navigation/native', () => ({
  CommonActions: { goBack: () => ({ type: 'GO_BACK' }) },
  StackActions: {
    push: (name: string, params: { presentationId: string }) => ({
      type: 'PUSH',
      payload: { name, params },
    }),
  },
  useIsFocused: () => mockIsFocused,
  useRoute: () => mockRootState.routes[1],
  useNavigation: () => mockPageNavigation,
}));
jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () => ({
    useIOSBootRecoveryMainUILayout: (params: {
      source: string;
      enabled?: boolean;
      canReport?: boolean;
    }) => mockUseIOSBootRecoveryMainUILayout(params),
  }),
);
jest.mock('@onekeyhq/components', () => ({
  Stack: ({
    children,
    onLayout,
  }: PropsWithChildren<{ onLayout?: typeof mockPageLayout }>) => {
    mockPageLayout = onLayout;
    return <div>{children}</div>;
  },
  rootNavigationRef: {
    current: {
      dispatch: (...args: unknown[]) => {
        mockDispatch(...args);
      },
      getState: () => mockRootState,
    },
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone',
  () => ({
    isFoldableIPhone: () => mockIsFoldableIPhone,
  }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOSPad() {
      return mockIsNativeIOSPad;
    },
  },
}));
jest.mock('react-native', () => ({
  StatusBar: () => null,
  useWindowDimensions: () => ({ width: 402, height: 874 }),
}));
jest.mock('@onekeyhq/shared/src/modules/InterfaceOrientation', () => {
  const { useSyncExternalStore } =
    jest.requireActual<typeof import('react')>('react');
  const subscribe = (listener: () => void) => {
    mockOrientationListeners.add(listener);
    return () => {
      mockOrientationListeners.delete(listener);
    };
  };
  return {
    useInterfaceOrientation: () =>
      useSyncExternalStore(subscribe, () => mockInterfaceOrientation),
  };
});
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => (
    <div>{children}</div>
  ),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 62, bottom: 20, left: 62 }),
  SafeAreaProvider: ({ children }: PropsWithChildren) => <div>{children}</div>,
  SafeAreaView: ({
    children,
    edges = ['top', 'right', 'bottom', 'left'],
  }: PropsWithChildren<{ edges?: Edge[] }>) => (
    <div
      data-testid="safe-area"
      style={{
        paddingTop: edges.includes('top') ? 62 : 0,
        paddingRight: edges.includes('right') ? 62 : 0,
        paddingBottom: edges.includes('bottom') ? 20 : 0,
        paddingLeft: edges.includes('left') ? 62 : 0,
      }}
    >
      {children}
    </div>
  ),
}));

beforeEach(() => {
  mockIsFocused = true;
  mockIsNativeIOSPad = false;
  mockIsFoldableIPhone = false;
  mockInterfaceOrientation = 'portrait';
  mockOrientationListeners.clear();
  mockDispatch.mockReset();
  mockBootRecoveryLayoutHandler.mockClear();
  mockUseIOSBootRecoveryMainUILayout.mockClear();
  mockChartReady = undefined;
  mockPageNavigation.setOptions.mockClear();
  mockDispatch.mockImplementation((action) => {
    if (
      action.type === 'PUSH' &&
      action.payload.name === ERootRoutes.TradingViewNativeFullscreen
    ) {
      mockRootState.routes[1].params = action.payload.params;
    }
  });
});
afterEach(cleanup);

function Chart({ label }: { label: string }) {
  const isActive = useContext(TradingViewNativeChartActiveContext);
  mockChartReady = useContext(TradingViewNativeChartReadyContext);
  return <span data-active={isActive}>{label}</span>;
}

function layout(width: number, height: number) {
  act(() => {
    mockPageLayout?.({
      nativeEvent: { layout: { x: 0, y: 0, width, height } },
    } as LayoutChangeEvent);
  });
}

function FullscreenActiveProbe() {
  return <i>{String(useIsTradingViewNativeFullscreenActive())}</i>;
}

function TrailingInsetProbe() {
  return <b>{useContext(TradingViewNativeFullscreenTrailingInsetContext)}</b>;
}

function renderTrailingInsetPage() {
  render(
    <TradingViewNativePresentation isFullscreen>
      <TrailingInsetProbe />
    </TradingViewNativePresentation>,
  );
  const page = render(<TradingViewNativeFullscreenPage />);
  layout(874, 402);
  return page;
}

function rotate(orientation: IInterfaceOrientation) {
  act(() => {
    mockInterfaceOrientation = orientation;
    mockOrientationListeners.forEach((listener) => listener());
  });
}

it('reports fullscreen from the open request until the native page is gone', () => {
  const probe = render(<FullscreenActiveProbe />);
  const chart = (isFullscreen: boolean) => (
    <TradingViewNativePresentation isFullscreen={isFullscreen}>
      <Chart label="Chart" />
    </TradingViewNativePresentation>
  );
  const owner = render(chart(false));
  expect(probe.container.textContent).toBe('false');
  owner.rerender(chart(true));
  // Set with the push itself, before the native page lays out or rotates.
  expect(probe.container.textContent).toBe('true');
  const page = render(<TradingViewNativeFullscreenPage />);
  layout(874, 402);
  owner.rerender(chart(false));
  layout(402, 874);
  expect(probe.container.textContent).toBe('true');
  page.unmount();
  expect(probe.container.textContent).toBe('false');
});

it('keeps reporting fullscreen while the page outlives its owner', () => {
  const probe = render(<FullscreenActiveProbe />);
  const owner = render(
    <TradingViewNativePresentation isFullscreen>
      <Chart label="Chart" />
    </TradingViewNativePresentation>,
  );
  const page = render(<TradingViewNativeFullscreenPage />);
  owner.unmount();
  expect(mockDispatch).toHaveBeenLastCalledWith({
    type: 'GO_BACK',
    source: 'fullscreen',
    target: 'root',
  });
  // The native page is still dismissing over the detail.
  expect(probe.container.textContent).toBe('true');
  page.unmount();
  expect(probe.container.textContent).toBe('false');
});

it.each([
  { isPad: false, topPadding: '0px' },
  { isPad: true, topPadding: '62px' },
])(
  'handles a retained portrait top inset without losing cutout protection (iPad: $isPad)',
  ({ isPad, topPadding }) => {
    mockIsNativeIOSPad = isPad;
    render(
      <TradingViewNativePresentation isFullscreen>
        <Chart label="Chart" />
      </TradingViewNativePresentation>,
    );
    const page = render(<TradingViewNativeFullscreenPage />);
    layout(874, 402);
    const safeArea = page.getByTestId('safe-area');
    expect(safeArea.style.paddingTop).toBe(topPadding);
    expect(safeArea.style.paddingRight).toBe('62px');
    expect(safeArea.style.paddingBottom).toBe('20px');
    expect(safeArea.style.paddingLeft).toBe('62px');
  },
);

it('opens and closes in the current orientation on foldable iPhones', () => {
  mockIsFoldableIPhone = true;
  const chart = (isFullscreen: boolean) => (
    <TradingViewNativePresentation isFullscreen={isFullscreen}>
      <Chart label="Chart" />
    </TradingViewNativePresentation>
  );
  const owner = render(chart(true));
  render(<TradingViewNativeFullscreenPage />);
  layout(669, 951);
  act(() => {
    mockChartReady?.();
    mockChartReady?.();
  });
  expect(mockPageNavigation.setOptions).toHaveBeenCalledTimes(1);
  expect(mockPageNavigation.setOptions).toHaveBeenCalledWith({
    contentReady: true,
  });
  owner.rerender(chart(false));
  expect(mockPageNavigation.setOptions).not.toHaveBeenCalledWith(
    expect.objectContaining({ orientation: 'portrait' }),
  );
  expect(mockDispatch).toHaveBeenLastCalledWith({
    type: 'GO_BACK',
    source: 'fullscreen',
    target: 'root',
  });
});

it('keeps the inline canvas mounted while the native page receives updates', () => {
  const onClose = jest.fn();
  const chart = (isFullscreen: boolean, label: string) => (
    <TradingViewNativePresentation
      isFullscreen={isFullscreen}
      onRequestClose={onClose}
    >
      <Chart label={label} />
    </TradingViewNativePresentation>
  );
  const owner = render(chart(false, '10'));
  const inlineCanvas = owner.container.querySelector('span');
  owner.rerender(chart(true, '11'));
  const page = render(<TradingViewNativeFullscreenPage />);
  expect(owner.container.textContent).toBe('10');
  expect(inlineCanvas?.dataset.active).toBe('false');
  expect(page.container.textContent).toBe('11');
  expect(mockPageNavigation.setOptions).not.toHaveBeenCalled();
  layout(402, 874);
  expect(mockChartReady).toBeUndefined();
  layout(874, 402);
  expect(mockPageNavigation.setOptions).not.toHaveBeenCalled();
  act(() => {
    mockChartReady?.();
    mockChartReady?.();
  });
  expect(mockPageNavigation.setOptions).toHaveBeenCalledTimes(1);
  expect(mockPageNavigation.setOptions).toHaveBeenCalledWith({
    contentReady: true,
  });

  owner.rerender(chart(true, '12'));
  expect(page.container.textContent).toBe('12');
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  page.unmount();
  expect(onClose).toHaveBeenCalledTimes(1);
  owner.rerender(chart(false, '12'));
  expect(owner.container.querySelector('span')).toBe(inlineCanvas);
  expect(inlineCanvas?.dataset.active).toBe('true');
  expect(owner.container.textContent).toBe('12');
});

it('closes only the owned native page when the chart owner unmounts', () => {
  const owner = render(
    <TradingViewNativePresentation isFullscreen>
      Chart
    </TradingViewNativePresentation>,
  );
  owner.unmount();
  expect(mockDispatch).toHaveBeenLastCalledWith({
    type: 'GO_BACK',
    source: 'fullscreen',
    target: 'root',
  });
});

it('opens indicator settings above the fullscreen chart without closing it', () => {
  const onClose = jest.fn();
  render(
    <TradingViewNativePresentation isFullscreen onRequestClose={onClose}>
      Chart
    </TradingViewNativePresentation>,
  );
  const page = render(<TradingViewNativeFullscreenPage />);
  act(() => {
    pushTradingViewNativeFullscreenModal(EModalRoutes.MarketModal, {
      screen: EModalMarketRoutes.MarketIndicatorSettings,
      params: { storageNamespace: 'market', indicatorId: 'RSI' },
    });
  });
  expect(mockDispatch).toHaveBeenLastCalledWith({
    type: 'PUSH',
    payload: {
      name: ERootRoutes.Modal,
      params: {
        screen: EModalRoutes.MarketModal,
        params: {
          screen: EModalMarketRoutes.MarketIndicatorSettings,
          params: { storageNamespace: 'market', indicatorId: 'RSI' },
        },
        tradingViewFullscreen: true,
      },
    },
    source: 'fullscreen',
    target: 'root',
  });
  expect(page.container.textContent).toBe('Chart');
  expect(onClose).not.toHaveBeenCalled();
  expect(mockPageNavigation.setOptions).not.toHaveBeenCalled();
});

it.each([true, false])(
  'waits for portrait before closing (initial layout: %s)',
  (hasInitialLayout) => {
    const chart = (isFullscreen: boolean) => (
      <TradingViewNativePresentation isFullscreen={isFullscreen}>
        <Chart label="Chart" />
      </TradingViewNativePresentation>
    );
    const owner = render(chart(true));
    const page = render(<TradingViewNativeFullscreenPage />);
    if (hasInitialLayout) layout(874, 402);
    const lateChartReady = mockChartReady;
    owner.rerender(chart(false));
    expect(mockPageNavigation.setOptions).toHaveBeenCalledWith({
      contentReady: false,
      orientation: 'portrait',
    });
    act(() => lateChartReady?.());
    expect(mockPageNavigation.setOptions).not.toHaveBeenCalledWith({
      contentReady: true,
    });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(page.container.textContent).toBe('Chart');
    expect(page.container.querySelector('span')?.dataset.active).toBe('false');
    layout(0, 0);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    layout(402, 874);
    expect(mockDispatch).toHaveBeenLastCalledWith({
      type: 'GO_BACK',
      source: 'fullscreen',
      target: 'root',
    });
  },
);

it('lets edge controls reach the right edge once the window turns landscape right', () => {
  const page = renderTrailingInsetPage();
  expect(page.container.textContent).toBe('0');
  rotate('landscapeRight');
  expect(page.container.textContent).toBe('62');
});

it('keeps the right inset while the sensor housing is on the right', () => {
  const page = renderTrailingInsetPage();
  rotate('landscapeRight');
  expect(page.container.textContent).toBe('62');
  // Turning the phone over brings the sensor housing to the right edge.
  rotate('landscapeLeft');
  expect(page.container.textContent).toBe('0');
  rotate('landscapeRight');
  expect(page.container.textContent).toBe('62');
});

it('keeps the right inset when the orientation is unknown', () => {
  // e.g. a native shell without the orientation API, or iOS before 16
  const page = renderTrailingInsetPage();
  rotate('unknown');
  expect(page.container.textContent).toBe('0');
});

it('reads the orientation of a page mounted after the rotation', () => {
  mockInterfaceOrientation = 'landscapeRight';
  const page = renderTrailingInsetPage();
  expect(page.container.textContent).toBe('62');
});

it.each([
  { isPad: true, isFoldable: false },
  { isPad: false, isFoldable: true },
])(
  'extends only on regular iPhones, not here (iPad: $isPad, iPhone Duo: $isFoldable)',
  ({ isPad, isFoldable }) => {
    mockIsNativeIOSPad = isPad;
    mockIsFoldableIPhone = isFoldable;
    const page = renderTrailingInsetPage();
    rotate('landscapeRight');
    expect(page.container.textContent).toBe('0');
  },
);

it('registers iOS boot recovery readiness only once fullscreen chart is ready and focused, and revokes on blur/hidden/exit', () => {
  const host = render(
    <TradingViewNativePresentation isFullscreen>
      <Chart label="chart" />
    </TradingViewNativePresentation>,
  );
  const page = render(<TradingViewNativeFullscreenPage />);

  // Before landscape layout and chart readiness: tracked, not yet healthy.
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: false,
  });

  // Landscape layout alone (loading placeholder, chart not yet ready) must not report healthy.
  layout(874, 402);
  expect(mockBootRecoveryLayoutHandler).toHaveBeenCalledTimes(1);
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: false,
  });

  // Actual chart becomes ready: now reports healthy.
  act(() => {
    mockChartReady?.();
  });
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: true,
  });

  // Blur (e.g. modal pushed on top): revokes readiness.
  mockIsFocused = false;
  page.rerender(<TradingViewNativeFullscreenPage />);
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: false,
  });

  // Refocus: restores readiness.
  mockIsFocused = true;
  page.rerender(<TradingViewNativeFullscreenPage />);
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: true,
  });

  // Zero-size / hidden layout: revokes readiness.
  layout(0, 0);
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: false,
  });

  // Restored landscape layout: restores readiness.
  layout(874, 402);
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: true,
    canReport: true,
  });

  // Closing/exiting fullscreen: disables tracking and revokes readiness.
  host.rerender(
    <TradingViewNativePresentation isFullscreen={false}>
      <Chart label="chart" />
    </TradingViewNativePresentation>,
  );
  expect(mockUseIOSBootRecoveryMainUILayout).toHaveBeenLastCalledWith({
    source: 'TradingViewNativeFullscreenPage',
    enabled: false,
    canReport: false,
  });
});
