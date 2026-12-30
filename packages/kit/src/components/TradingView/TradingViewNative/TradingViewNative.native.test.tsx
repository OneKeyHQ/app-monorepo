/**
 * @jest-environment jsdom
 */

import type { ContextType } from 'react';

import { act, render, waitFor } from '@testing-library/react';

import { HeaderScrollGestureContext } from '@onekeyhq/components/src/composite/HeaderScrollGestureContext';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import { isTransientWindowRotationActive } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import { TradingViewNative } from './TradingViewNative.native';

import type { ITradingViewNativeFullscreenTransition } from './TradingViewNativeFullscreenTransitionContext';
import type {
  ITradingViewNativeProps,
  ITradingViewNativeSource,
} from './types';
import type { GestureType } from 'react-native-gesture-handler';

const mockLockAsync = jest.fn<Promise<void>, [string]>(async () => undefined);
const mockAppStateSubscriptionRemove = jest.fn();
const mockIsSpanning = jest.fn(() => false);
const mockIsNativeTablet = jest.fn(() => false);
const mockIsDualScreenDevice = jest.fn(() => false);
const mockStatusBarEntry = { hidden: true };
const mockPushStatusBarEntry = jest.fn<
  typeof mockStatusBarEntry,
  [{ hidden?: boolean }]
>(() => mockStatusBarEntry);
const mockPopStatusBarEntry = jest.fn<void, [typeof mockStatusBarEntry]>();
const mockWindowDimensions = { height: 844, width: 390 };
const mockPlatform = { Version: 36 };
const mockRootState: { index: number; routes: { name: ERootRoutes }[] } = {
  index: 0,
  routes: [{ name: ERootRoutes.TradingViewNativeFullscreen }],
};
const mockInsets = { top: 24, right: 0, bottom: 24, left: 0 };
const mockContainer = jest.fn<null, [ITradingViewNativeProps]>(() => null);
let mockTransition: ITradingViewNativeFullscreenTransition | undefined;
let mockBackSwipeEdgeWidth = 0;
let mockGestureContext:
  | ContextType<typeof HeaderScrollGestureContext>
  | undefined;
let mockAppStateChangeHandler:
  | ((nextState: 'active' | 'background' | 'inactive') => void)
  | undefined;

// Jest maps every components import to one module, the context's own path
// included, so the mock carries the context as well.
jest.mock('@onekeyhq/components', () => ({
  useTabSceneWindow: () => mockWindowDimensions,
  isNativeTablet: () => mockIsNativeTablet(),
  HeaderScrollGestureContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext({ gestures: [], excludeStartEdgeWidth: 0 }),
  rootNavigationRef: {
    current: {
      getState: () => mockRootState,
    },
  },
  useBackSwipeEdgeWidth: () => mockBackSwipeEdgeWidth,
}));

jest.mock('expo-screen-orientation', () => ({
  OrientationLock: {
    ALL: 'ALL',
    DEFAULT: 'DEFAULT',
    LANDSCAPE: 'LANDSCAPE',
    PORTRAIT_UP: 'PORTRAIT_UP',
  },
  lockAsync: (orientationLock: string) => mockLockAsync(orientationLock),
}));

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (
      _eventName: 'change',
      handler: typeof mockAppStateChangeHandler,
    ) => {
      mockAppStateChangeHandler = handler;
      return { remove: mockAppStateSubscriptionRemove };
    },
  },
  Dimensions: {
    get: () => mockWindowDimensions,
  },
  get Platform() {
    return mockPlatform;
  },
  StatusBar: {
    pushStackEntry: (props: { hidden?: boolean }) =>
      mockPushStatusBarEntry(props),
    popStackEntry: (entry: typeof mockStatusBarEntry) =>
      mockPopStatusBarEntry(entry),
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

jest.mock('react-native-reanimated', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: (value: unknown) => react.useRef({ value }).current,
  };
});

jest.mock('@onekeyhq/shared/src/modules/DualScreenInfo', () => ({
  isSpanning: () => mockIsSpanning(),
  isDualScreenDevice: () => mockIsDualScreenDevice(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNativeAndroid: true,
    isNativeIOSPad: false,
  },
}));

jest.mock('./TradingViewNativeContainer', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  const { TradingViewNativeFullscreenTransitionContext } = jest.requireActual<
    typeof import('./TradingViewNativeFullscreenTransitionContext')
  >('./TradingViewNativeFullscreenTransitionContext');
  const { HeaderScrollGestureContext: GestureContext } = jest.requireMock<
    typeof import('@onekeyhq/components/src/composite/HeaderScrollGestureContext')
  >('@onekeyhq/components/src/composite/HeaderScrollGestureContext');
  return {
    TradingViewNativeContainer: (props: ITradingViewNativeProps) => {
      mockTransition = react.useContext(
        TradingViewNativeFullscreenTransitionContext,
      );
      mockGestureContext = react.useContext(GestureContext);
      return mockContainer(props);
    },
  };
});

const source: ITradingViewNativeSource = {
  kind: 'market',
  networkId: 'evm--1',
  realtime: 'disabled',
  symbol: 'TOKEN',
  tokenAddress: '0xabc',
};

function getContainerProps() {
  return mockContainer.mock.calls.at(-1)?.[0];
}

function requestFullscreen(isFullscreen: boolean) {
  act(() => getContainerProps()?.onNativeChartFullscreenChange?.(isFullscreen));
}

function reportLayerReady() {
  act(() => mockTransition?.onLayerReady());
}

describe('TradingViewNative screen orientation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNativeAndroid = true;
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeIOSPad = false;
    mockIsSpanning.mockReturnValue(false);
    mockIsNativeTablet.mockReturnValue(false);
    mockIsDualScreenDevice.mockReturnValue(false);
    mockWindowDimensions.height = 844;
    mockWindowDimensions.width = 390;
    mockPlatform.Version = 36;
    mockRootState.index = 0;
    mockRootState.routes = [{ name: ERootRoutes.TradingViewNativeFullscreen }];
    mockInsets.top = 24;
    mockAppStateChangeHandler = undefined;
    mockTransition = undefined;
    mockBackSwipeEdgeWidth = 0;
    mockGestureContext = undefined;
    mockLockAsync.mockResolvedValue(undefined);
  });

  it('does not change orientation for a regular chart', () => {
    render(<TradingViewNative source={source} />);

    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(mockPushStatusBarEntry).not.toHaveBeenCalled();
  });

  it('preserves the caller drawing configuration', () => {
    const { rerender } = render(
      <TradingViewNative source={source} enableDrawings />,
    );
    expect(mockContainer).toHaveBeenLastCalledWith(
      expect.objectContaining({ enableDrawings: true }),
    );

    rerender(<TradingViewNative source={source} enableDrawings={false} />);
    expect(mockContainer).toHaveBeenLastCalledWith(
      expect.objectContaining({ enableDrawings: false }),
    );
  });

  it('keeps the page until the prepared layer is shown, then reports fullscreen', async () => {
    const handleFullscreenChange = jest.fn();
    const { rerender } = render(
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    requestFullscreen(true);
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);
    expect(mockTransition).toMatchObject({
      isRevealed: false,
      isLandscapeLayout: true,
      isStatusBarHidden: true,
      layerOpacity: { value: 0 },
    });
    expect(handleFullscreenChange).not.toHaveBeenCalled();
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(mockPushStatusBarEntry).not.toHaveBeenCalled();

    // The layer has drawn at the landscape size: rotate, then show it and
    // hide the status bar.
    reportLayerReady();
    expect(mockPushStatusBarEntry).not.toHaveBeenCalled();
    expect(mockLockAsync).toHaveBeenCalledWith('LANDSCAPE');
    expect(mockTransition?.layerOpacity?.value).toBe(0);
    // The host may show the layer as soon as the window is landscape.
    expect(mockTransition?.revealOnLandscape?.value).toBe(true);
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    expect(mockTransition?.layerOpacity?.value).toBe(1);
    expect(mockTransition?.revealOnLandscape?.value).toBe(false);
    expect(mockTransition?.isRevealed).toBe(true);
    expect(mockPushStatusBarEntry).toHaveBeenCalledWith({ hidden: true });

    rerender(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);
    expect(mockPushStatusBarEntry).toHaveBeenCalledTimes(1);
    expect(mockPopStatusBarEntry).not.toHaveBeenCalled();
  });

  it('restores the page before rotating back and hiding the layer', async () => {
    const handleFullscreenChange = jest.fn();
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />
    );
    const { rerender } = render(chart(false));
    requestFullscreen(true);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    rerender(chart(true));
    mockLockAsync.mockClear();

    requestFullscreen(false);
    expect(handleFullscreenChange).toHaveBeenLastCalledWith(false);
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(mockPopStatusBarEntry).toHaveBeenCalledWith(mockStatusBarEntry);

    expect(mockTransition?.layerOpacity?.value).toBe(1);

    // The owner has committed its restored page under the layer: rotate back
    // and hide the layer together.
    rerender(chart(false));
    expect(mockLockAsync).toHaveBeenCalledWith('PORTRAIT_UP');
    expect(mockTransition?.layerOpacity?.value).toBe(0);
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);

    await waitFor(() => {
      expect(getContainerProps()?.isNativeChartFullscreen).toBe(false);
    });
  });

  it('covers the rotation back when the owner leaves fullscreen on its own', async () => {
    const handleFullscreenChange = jest.fn();
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />
    );
    const { rerender } = render(chart(false));
    requestFullscreen(true);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    // The window has rotated to landscape.
    mockWindowDimensions.height = 390;
    mockWindowDimensions.width = 844;
    rerender(chart(true));
    mockLockAsync.mockClear();
    handleFullscreenChange.mockClear();

    // E.g. hardware back: the owner restores its page without the chart's
    // control. The layer stays up and hides only as the window rotates back.
    rerender(chart(false));
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);
    expect(mockTransition?.isLandscapeLayout).toBe(true);
    expect(mockPopStatusBarEntry).toHaveBeenCalledWith(mockStatusBarEntry);
    expect(mockLockAsync).toHaveBeenCalledWith('PORTRAIT_UP');
    expect(mockTransition?.layerOpacity?.value).toBe(0);
    expect(handleFullscreenChange).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(getContainerProps()?.isNativeChartFullscreen).toBe(false);
    });
  });

  it('waits for the page to lay out with the returned status bar', async () => {
    const handleFullscreenChange = jest.fn();
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />
    );
    const { rerender } = render(chart(false));
    requestFullscreen(true);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    // The hidden status bar leaves no top inset.
    mockInsets.top = 0;
    rerender(chart(true));
    mockLockAsync.mockClear();

    requestFullscreen(false);
    rerender(chart(false));
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(mockTransition?.layerOpacity?.value).toBe(1);

    mockInsets.top = 24;
    rerender(chart(false));
    expect(mockLockAsync).toHaveBeenCalledWith('PORTRAIT_UP');
    expect(mockTransition?.layerOpacity?.value).toBe(0);
  });

  it('rotates back anyway when the status bar reports no top inset', async () => {
    const handleFullscreenChange = jest.fn();
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />
    );
    const { rerender } = render(chart(false));
    requestFullscreen(true);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    mockInsets.top = 0;
    rerender(chart(true));
    mockLockAsync.mockClear();

    jest.useFakeTimers();
    try {
      requestFullscreen(false);
      rerender(chart(false));
      expect(mockLockAsync).not.toHaveBeenCalled();

      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(mockLockAsync).toHaveBeenCalledWith('PORTRAIT_UP');
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancels a requested fullscreen before its layer is shown', () => {
    const handleFullscreenChange = jest.fn();
    render(
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    requestFullscreen(true);
    requestFullscreen(false);

    expect(getContainerProps()?.isNativeChartFullscreen).toBe(false);
    expect(handleFullscreenChange).not.toHaveBeenCalled();
    expect(mockLockAsync).not.toHaveBeenCalledWith('LANDSCAPE');
  });

  it('rotates anyway when the chart never reports a drawn frame', () => {
    jest.useFakeTimers();
    try {
      render(
        <TradingViewNative
          source={source}
          onNativeChartFullscreenChange={jest.fn()}
        />,
      );
      requestFullscreen(true);
      expect(mockLockAsync).not.toHaveBeenCalled();

      act(() => {
        jest.advanceTimersByTime(2000);
      });
      expect(mockLockAsync).toHaveBeenCalledWith('LANDSCAPE');
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets the native iPhone page own orientation and dismissal', () => {
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    mockWindowDimensions.width = 844;
    mockWindowDimensions.height = 390;
    const onFullscreenChange = jest.fn();
    const { rerender } = render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={onFullscreenChange}
      />,
    );
    requestFullscreen(false);
    expect(onFullscreenChange).toHaveBeenCalledWith(false);
    rerender(<TradingViewNative source={source} />);
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(mockPushStatusBarEntry).not.toHaveBeenCalled();
  });

  it.each([
    { height: 1180, width: 820 },
    { height: 820, width: 1180 },
  ])(
    'preserves the iPad window through fullscreen at $width × $height',
    (dimensions) => {
      platformEnv.isNativeAndroid = false;
      platformEnv.isNativeIOS = true;
      platformEnv.isNativeIOSPad = true;
      Object.assign(mockWindowDimensions, dimensions);
      const { rerender, unmount } = render(
        <TradingViewNative source={source} isNativeChartFullscreen />,
      );
      rerender(<TradingViewNative source={source} />);
      rerender(<TradingViewNative source={source} isNativeChartFullscreen />);
      unmount();

      expect(mockLockAsync).not.toHaveBeenCalled();
      expect(mockPushStatusBarEntry).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'exits the visible fullscreen chart when the app leaves the foreground (iOS: %s)',
    (isIOS) => {
      platformEnv.isNativeAndroid = !isIOS;
      platformEnv.isNativeIOS = isIOS;
      const handleFullscreenChange = jest.fn();
      render(
        <TradingViewNative
          source={source}
          isNativeChartFullscreen
          onNativeChartFullscreenChange={handleFullscreenChange}
        />,
      );

      act(() => {
        mockAppStateChangeHandler?.('background');
      });

      expect(handleFullscreenChange).toHaveBeenCalledWith(false);
    },
  );

  it('keeps iOS fullscreen across backgrounding while indicator settings cover it', () => {
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    const handleFullscreenChange = jest.fn();
    render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    mockRootState.routes.push({ name: ERootRoutes.Modal });
    mockRootState.index = 1;
    act(() => {
      mockAppStateChangeHandler?.('inactive');
      mockAppStateChangeHandler?.('background');
      mockAppStateChangeHandler?.('active');
    });

    expect(handleFullscreenChange).not.toHaveBeenCalled();
    expect(getContainerProps()?.isNativeChartFullscreen).toBe(true);

    mockRootState.routes.pop();
    mockRootState.index = 0;
    act(() => mockAppStateChangeHandler?.('background'));
    expect(handleFullscreenChange).toHaveBeenCalledWith(false);
  });

  it('keeps the session when the fullscreen callback changes', () => {
    const previousHandler = jest.fn();
    const nextHandler = jest.fn();
    const { rerender } = render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={previousHandler}
      />,
    );
    reportLayerReady();

    rerender(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={nextHandler}
      />,
    );

    expect(mockLockAsync).toHaveBeenCalledTimes(1);
    expect(mockLockAsync).toHaveBeenCalledWith('LANDSCAPE');
    expect(mockAppStateSubscriptionRemove).not.toHaveBeenCalled();
    act(() => mockAppStateChangeHandler?.('background'));
    expect(nextHandler).toHaveBeenCalledWith(false);
    expect(previousHandler).not.toHaveBeenCalled();
  });

  it('keeps fullscreen during a transient inactive state', () => {
    const handleFullscreenChange = jest.fn();
    render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    act(() => {
      mockAppStateChangeHandler?.('inactive');
    });

    expect(handleFullscreenChange).not.toHaveBeenCalled();
  });

  it('exits fullscreen when the landscape lock fails', async () => {
    const handleFullscreenChange = jest.fn();
    mockLockAsync.mockRejectedValueOnce(new Error('orientation unavailable'));

    render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    reportLayerReady();

    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(false);
    });
  });

  it('uses the current unfolded Android window without requesting rotation', async () => {
    const handleFullscreenChange = jest.fn();
    mockIsSpanning.mockReturnValue(true);

    const { unmount } = render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    expect(mockTransition?.isLandscapeLayout).toBe(false);
    reportLayerReady();

    await waitFor(() => {
      expect(mockTransition?.isRevealed).toBe(true);
    });
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(handleFullscreenChange).not.toHaveBeenCalled();
    expect(mockPushStatusBarEntry).not.toHaveBeenCalled();

    unmount();

    expect(mockLockAsync).toHaveBeenLastCalledWith('DEFAULT');
  });

  it('uses the current Android landscape window without requesting rotation', async () => {
    mockWindowDimensions.height = 390;
    mockWindowDimensions.width = 844;

    const { unmount } = render(
      <TradingViewNative source={source} isNativeChartFullscreen />,
    );
    expect(mockTransition?.isLandscapeLayout).toBe(false);
    reportLayerReady();

    await waitFor(() => {
      expect(mockPushStatusBarEntry).toHaveBeenCalledWith({ hidden: true });
    });
    expect(mockLockAsync).not.toHaveBeenCalled();

    unmount();

    expect(mockLockAsync).toHaveBeenLastCalledWith('DEFAULT');
    expect(mockPopStatusBarEntry).toHaveBeenCalledWith(mockStatusBarEntry);
  });

  it('holds the window rotation until the window settles in portrait', async () => {
    const handleFullscreenChange = jest.fn();
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />
    );
    mockLockAsync.mockImplementation(async (orientationLock) => {
      const isLandscape = orientationLock === 'LANDSCAPE';
      mockWindowDimensions.height = isLandscape ? 390 : 844;
      mockWindowDimensions.width = isLandscape ? 844 : 390;
    });
    const { rerender } = render(chart(false));
    expect(isTransientWindowRotationActive()).toBe(false);

    // The page lays out in landscape from the moment the window rotates.
    requestFullscreen(true);
    expect(isTransientWindowRotationActive()).toBe(true);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    rerender(chart(true));

    requestFullscreen(false);
    rerender(chart(false));
    await waitFor(() => {
      expect(getContainerProps()?.isNativeChartFullscreen).toBe(false);
    });
    // Layouts and insets from landscape can still arrive once the window is
    // portrait.
    expect(isTransientWindowRotationActive()).toBe(true);

    await waitFor(() => {
      expect(isTransientWindowRotationActive()).toBe(false);
    });
  });

  it('releases the window rotation when the window stays landscape', () => {
    const chart = () => (
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={jest.fn()}
      />
    );
    jest.useFakeTimers();
    try {
      const { rerender } = render(chart());
      requestFullscreen(true);
      expect(isTransientWindowRotationActive()).toBe(true);

      // The session ends in a landscape window that ignores the portrait lock.
      mockWindowDimensions.height = 390;
      mockWindowDimensions.width = 844;
      rerender(chart());
      requestFullscreen(false);
      act(() => {
        jest.advanceTimersByTime(1999);
      });
      expect(isTransientWindowRotationActive()).toBe(true);

      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(isTransientWindowRotationActive()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('releases the window rotation when the chart unmounts in fullscreen', () => {
    const { unmount } = render(
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={jest.fn()}
      />,
    );
    requestFullscreen(true);
    expect(isTransientWindowRotationActive()).toBe(true);

    unmount();
    expect(isTransientWindowRotationActive()).toBe(false);
  });

  it('holds no rotation for an Android window that is already landscape', async () => {
    mockWindowDimensions.height = 390;
    mockWindowDimensions.width = 844;
    const chart = (isNativeChartFullscreen: boolean) => (
      <TradingViewNative
        source={source}
        isNativeChartFullscreen={isNativeChartFullscreen}
        onNativeChartFullscreenChange={jest.fn()}
      />
    );

    const { rerender } = render(chart(true));
    expect(isTransientWindowRotationActive()).toBe(false);
    reportLayerReady();
    await waitFor(() => {
      expect(mockTransition?.isRevealed).toBe(true);
    });
    expect(isTransientWindowRotationActive()).toBe(false);
    requestFullscreen(false);
    rerender(chart(false));

    expect(getContainerProps()?.isNativeChartFullscreen).toBe(false);
    expect(isTransientWindowRotationActive()).toBe(false);
  });

  // Android 16 and later ignores the landscape lock on these screens.
  it.each([
    ['tablet', { width: 800, height: 1280 }, { isTablet: true }],
    [
      'tablet window in split screen',
      { width: 420, height: 1280 },
      { isTablet: true },
    ],
    ['large window', { width: 673, height: 841 }, { isTablet: false }],
  ])('fills an upright %s as it is held', async (_name, size, { isTablet }) => {
    const handleFullscreenChange = jest.fn();
    mockIsNativeTablet.mockReturnValue(isTablet);
    Object.assign(mockWindowDimensions, size);

    const { unmount } = render(
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    requestFullscreen(true);
    expect(mockTransition?.isLandscapeLayout).toBe(false);
    reportLayerReady();
    await waitFor(() => {
      expect(handleFullscreenChange).toHaveBeenCalledWith(true);
    });
    expect(mockLockAsync).not.toHaveBeenCalled();
    expect(isTransientWindowRotationActive()).toBe(false);

    // Leaving full screen keeps the window free to turn with the device.
    unmount();
    expect(mockLockAsync).toHaveBeenLastCalledWith('DEFAULT');
  });

  it('turns a tablet to landscape and back where Android honors the lock', async () => {
    mockPlatform.Version = 35;
    mockIsNativeTablet.mockReturnValue(true);
    Object.assign(mockWindowDimensions, { width: 800, height: 1280 });

    const { unmount } = render(
      <TradingViewNative
        source={source}
        onNativeChartFullscreenChange={jest.fn()}
      />,
    );
    requestFullscreen(true);
    expect(mockTransition?.isLandscapeLayout).toBe(true);
    reportLayerReady();
    expect(mockLockAsync).toHaveBeenLastCalledWith('LANDSCAPE');

    // The app stays upright there, so it must not be left free to turn.
    unmount();
    expect(mockLockAsync).toHaveBeenLastCalledWith('PORTRAIT_UP');
  });

  it('locks a folded Android portrait window to landscape', async () => {
    const handleFullscreenChange = jest.fn();
    mockIsSpanning.mockReturnValue(false);
    mockIsNativeTablet.mockReturnValue(true);
    mockIsDualScreenDevice.mockReturnValue(true);
    mockWindowDimensions.height = 844;
    mockWindowDimensions.width = 390;

    render(
      <TradingViewNative
        source={source}
        isNativeChartFullscreen
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    reportLayerReady();

    expect(mockLockAsync).toHaveBeenCalledWith('LANDSCAPE');
    await waitFor(() => {
      expect(mockPushStatusBarEntry).toHaveBeenCalledWith({ hidden: true });
    });
  });
});

const pageGestures = [{}] as unknown as GestureType[];
const narrowPageEdge = { gestures: pageGestures, excludeStartEdgeWidth: 0 };
const widePageEdge = { gestures: pageGestures, excludeStartEdgeWidth: 48 };

describe('TradingViewNative swipe-back edge', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeIOS = true;
    mockBackSwipeEdgeWidth = 0;
    mockGestureContext = undefined;
  });

  it("leaves the start edge to the swipe-back of the chart's screen", () => {
    mockBackSwipeEdgeWidth = 32;
    render(<TradingViewNative source={source} />);

    expect(mockGestureContext?.excludeStartEdgeWidth).toBe(32);
  });

  it('leaves no edge on a screen without a swipe-back', () => {
    render(<TradingViewNative source={source} />);

    expect(mockGestureContext?.excludeStartEdgeWidth).toBe(0);
  });

  it('keeps the page gestures and a wider page reservation', () => {
    mockBackSwipeEdgeWidth = 32;
    const { rerender } = render(
      <HeaderScrollGestureContext.Provider value={narrowPageEdge}>
        <TradingViewNative source={source} />
      </HeaderScrollGestureContext.Provider>,
    );
    expect(mockGestureContext).toEqual({
      gestures: pageGestures,
      excludeStartEdgeWidth: 32,
    });

    rerender(
      <HeaderScrollGestureContext.Provider value={widePageEdge}>
        <TradingViewNative source={source} />
      </HeaderScrollGestureContext.Provider>,
    );
    expect(mockGestureContext).toEqual({
      gestures: pageGestures,
      excludeStartEdgeWidth: 48,
    });
  });
});
