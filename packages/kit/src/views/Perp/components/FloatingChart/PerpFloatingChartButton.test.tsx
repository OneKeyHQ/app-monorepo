/** @jest-environment jsdom */

import type { ContextType, ReactNode } from 'react';

import { act, cleanup, fireEvent, render } from '@testing-library/react';

import { TradingViewNativeMultiChartPanelContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IFloatingChartModule,
  IFloatingChartState,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';

import {
  PerpFloatingChartButton,
  PerpFloatingChartSizeContext,
} from './PerpFloatingChartButton';

let mockSupported = true;
let mockState: IFloatingChartState = { isOpen: false };
let mockTrade = { coin: 'BTC', displayName: 'BTC', mode: 'perp' };
const mockStateListeners = new Set<() => void>();
const mockHasPermission = jest.fn(async () => true);
const mockRequestPermission = jest.fn(async () => true);
const mockOpen = jest.fn<
  Promise<void>,
  Parameters<IFloatingChartModule['open']>
>(async () => undefined);
const mockClose = jest.fn(async () => undefined);
const mockToastError = jest.fn<void, [unknown]>();
const mockAppearance = { locale: 'en' };
const mockSaveInterval = jest.fn<
  Promise<void>,
  [{ interval: string; namespace: string }]
>(async () => undefined);
let mockChartMode: 'native' | 'tradingView' | undefined;

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => ({
  IconButton: ({
    accessibilityLabel,
    accessibilityState,
    disabled,
    icon,
    onPress,
  }: {
    accessibilityLabel: string;
    accessibilityState: { selected: boolean };
    disabled: boolean;
    icon: string;
    onPress: () => void;
  }): ReactNode => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      aria-pressed={accessibilityState.selected}
      data-icon={icon}
      disabled={disabled}
      onClick={onPress}
    />
  ),
  Toast: { error: (params: unknown) => mockToastError(params) },
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared',
  () => ({ HEADER_ICON_BUTTON_STYLE_PROPS: {} }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/modules/FloatingChart', () => ({
  __esModule: true,
  default: {
    isSupported: () => mockSupported,
    hasPermission: () => mockHasPermission(),
    requestPermission: () => mockRequestPermission(),
    open: (...args: Parameters<IFloatingChartModule['open']>) =>
      mockOpen(...args),
    close: () => mockClose(),
    getState: () => mockState,
    subscribe: (listener: () => void) => {
      mockStateListeners.add(listener);
      return () => mockStateListeners.delete(listener);
    },
  },
}));
jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => mockTrade,
}));
// Loaded with the opener the button shares with the token sync, whose hook
// does not run here.
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({}));
jest.mock('./usePerpsFloatingChartAppearance', () => ({
  usePerpsFloatingChartAppearance: () => mockAppearance,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{ chartMode: mockChartMode }],
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage',
  () => ({
    getTradingViewNativeIntervalStorageNamespace: (
      _source: unknown,
      namespace: string,
      panelId?: string,
    ) => (panelId ? `${namespace}:panel:${panelId}` : namespace),
    readStoredTradingViewActiveInterval: () => '3',
    // The Original chart has no 3m; the extra panel is on 4H.
    readTradingViewNativeActiveInterval: (namespace: string) =>
      namespace === 'perps:panel:panel-2' ? '240' : '15',
    saveTradingViewActiveInterval: (
      ...args: Parameters<typeof mockSaveInterval>
    ) => mockSaveInterval(...args),
  }),
);

// A split view's second panel.
const extraPanel = { panelId: 'panel-2' } as ContextType<
  typeof TradingViewNativeMultiChartPanelContext
>;

// The size of the page chart the button is in.
const getMeasuredChartSize = () => ({ width: 840, height: 550 });

function setState(state: IFloatingChartState) {
  act(() => {
    mockState = state;
    mockStateListeners.forEach((listener) => listener());
  });
}

async function press(button: HTMLElement) {
  await act(async () => {
    fireEvent.click(button);
  });
}

describe('floating chart button', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupported = true;
    mockState = { isOpen: false };
    mockTrade = { coin: 'BTC', displayName: 'BTC', mode: 'perp' };
    mockChartMode = undefined;
  });
  afterEach(cleanup);

  it('is left out where the window cannot be opened', () => {
    mockSupported = false;
    const { container } = render(<PerpFloatingChartButton />);
    expect(container.childElementCount).toBe(0);
  });

  it('opens the trade token on the interval of its chart', async () => {
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockOpen.mock.calls[0][0]).toMatchObject({
      coin: 'BTC',
      title: 'BTCUSDC',
      badge: ETranslations.perp_label_perp,
      interval: { label: '15m', source: '15m' },
    });
    expect(mockOpen.mock.calls[0][1]).toBe(mockAppearance);
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });

  it('opens the window at the size of the chart it is in', async () => {
    const { getByRole, rerender } = render(
      <PerpFloatingChartSizeContext.Provider value={getMeasuredChartSize}>
        <PerpFloatingChartButton />
      </PerpFloatingChartSizeContext.Provider>,
    );
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[0][2]).toEqual({
      chartSize: { width: 840, height: 550 },
    });

    // Outside a measured chart the window takes its own size.
    rerender(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[1][2]).toEqual({ chartSize: undefined });
  });

  it('opens on the interval of the TradingView chart in that mode', async () => {
    mockChartMode = 'tradingView';
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[0][0].interval).toMatchObject({
      label: '3m',
      source: '3m',
    });
  });

  it('opens on the interval of the split view panel it is in', async () => {
    const { getByRole } = render(
      <TradingViewNativeMultiChartPanelContext.Provider value={extraPanel}>
        <PerpFloatingChartButton />
      </TradingViewNativeMultiChartPanelContext.Provider>,
    );
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[0][0].interval).toMatchObject({
      label: '4H',
      source: '4h',
    });
  });

  it('starts the chart of the window on the interval of the chart it opens from', async () => {
    // Before the window opens, whose chart reads it as it mounts.
    mockOpen.mockImplementationOnce(async () => {
      expect(mockSaveInterval).toHaveBeenCalledTimes(1);
    });
    const { getByRole, rerender } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockSaveInterval).toHaveBeenLastCalledWith({
      interval: '15',
      namespace: 'perps:panel:floating',
    });

    rerender(
      <TradingViewNativeMultiChartPanelContext.Provider value={extraPanel}>
        <PerpFloatingChartButton />
      </TradingViewNativeMultiChartPanelContext.Provider>,
    );
    await press(getByRole('button'));
    expect(mockSaveInterval).toHaveBeenLastCalledWith({
      interval: '240',
      namespace: 'perps:panel:floating',
    });
  });

  it('starts the chart of the window on an interval only TradingView has', async () => {
    mockChartMode = 'tradingView';
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockSaveInterval).toHaveBeenLastCalledWith({
      interval: '3',
      namespace: 'perps:panel:floating',
    });
  });

  it('names a spot pair as it trades', async () => {
    mockTrade = { coin: '@107', displayName: 'HYPE/USDC', mode: 'spot' };
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[0][0]).toMatchObject({
      coin: '@107',
      title: 'HYPE/USDC',
      badge: ETranslations.dexmarket_spot,
    });
  });

  it('opens only with the permission', async () => {
    mockHasPermission.mockResolvedValue(false);
    mockRequestPermission
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
    await press(getByRole('button'));
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('closes the window on the trade token and moves one on another token', async () => {
    const { getByRole, rerender } = render(<PerpFloatingChartButton />);
    expect(getByRole('button').getAttribute('aria-pressed')).toBe('false');

    setState({ isOpen: true, coin: 'BTC' });
    expect(getByRole('button').getAttribute('aria-pressed')).toBe('true');
    expect(getByRole('button').dataset.icon).toBe('PictureInPictureSolid');

    mockTrade = { coin: 'ETH', displayName: 'ETH', mode: 'perp' };
    rerender(<PerpFloatingChartButton />);
    expect(getByRole('button').getAttribute('aria-pressed')).toBe('false');
    await press(getByRole('button'));
    expect(mockOpen.mock.calls[0][0].coin).toBe('ETH');
    expect(mockClose).not.toHaveBeenCalled();

    setState({ isOpen: true, coin: 'ETH' });
    await press(getByRole('button'));
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('says so when the window cannot be opened', async () => {
    mockOpen.mockRejectedValueOnce(new Error('no picture'));
    const { getByRole } = render(<PerpFloatingChartButton />);
    await press(getByRole('button'));
    expect(mockToastError).toHaveBeenCalledWith({
      title: ETranslations.global_an_error_occurred,
    });
  });

  it('waits for a trade token', () => {
    mockTrade = { coin: '', displayName: '', mode: 'perp' };
    const { getByRole } = render(<PerpFloatingChartButton />);
    expect(getByRole('button').hasAttribute('disabled')).toBe(true);
  });
});
