/** @jest-environment jsdom */

import { act, cleanup, render, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IFloatingChartModule,
  IFloatingChartState,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  openPerpsFloatingChart,
  usePerpsFloatingChartTokenSync,
} from './usePerpsFloatingChartTokenSync';

type ITradeInstrument = {
  mode: 'perp' | 'spot';
  coin: string;
  universe?: { baseName: string; quoteName: string };
};

// What an error's text can carry, which the log must not.
const MOCK_ERROR_DETAIL = 'xyz:NVDA at https://app.example/info';

let mockState: IFloatingChartState = { isOpen: false };
let mockTradeInstrument: ITradeInstrument = { mode: 'perp', coin: 'BTC' };
// The perp the page traded last, which names it before its token is back.
let mockLastPerpCoin = 'BTC';
let mockChartMode: 'native' | 'tradingView' | undefined;
const mockStateListeners = new Set<() => void>();
const mockAppearance = { locale: 'en' };
const mockLogError = jest.fn<void, [string]>();
const mockClose = jest.fn(async () => undefined);
const mockOpen = jest.fn<
  Promise<void>,
  Parameters<IFloatingChartModule['open']>
>(async () => undefined);

function publish(state: IFloatingChartState) {
  mockState = state;
  mockStateListeners.forEach((listener) => listener());
}

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));
jest.mock('@onekeyhq/shared/src/modules/FloatingChart', () => ({
  __esModule: true,
  default: {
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
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [mockTradeInstrument],
}));
// As the trade page names its token.
jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => {
    const { coin, mode, universe } = mockTradeInstrument;
    return mode === 'spot' && universe
      ? {
          mode,
          coin,
          displayName: `${universe.baseName}/${universe.quoteName}`,
        }
      : {
          mode: 'perp',
          coin: coin || mockLastPerpCoin,
          displayName: coin || mockLastPerpCoin,
        };
  },
}));
jest.mock('./usePerpsFloatingChartAppearance', () => ({
  usePerpsFloatingChartAppearance: () => mockAppearance,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{ chartMode: mockChartMode }],
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage',
  () => ({
    getTradingViewNativeIntervalStorageNamespace: () => 'perps',
    // The page's chart is on 15m.
    readTradingViewNativeActiveInterval: () => '15',
    readStoredTradingViewActiveInterval: () => '15',
  }),
);

function TokenSync() {
  usePerpsFloatingChartTokenSync();
  return null;
}

/** The page trades another token. */
function trade(
  rerender: (ui: JSX.Element) => void,
  instrument: ITradeInstrument,
) {
  mockTradeInstrument = instrument;
  rerender(<TokenSync />);
}

/** Long enough for a move to finish, and for a rejection nobody handles. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe('floating chart on the token the page trades', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStateListeners.clear();
    mockState = { isOpen: false };
    mockTradeInstrument = { mode: 'perp', coin: 'BTC' };
    mockLastPerpCoin = 'BTC';
    mockChartMode = undefined;
    // As the window does: it shows the instrument it is moved to.
    mockOpen.mockImplementation(async (instrument) => {
      publish({ ...mockState, isOpen: true, coin: instrument.coin });
    });
  });
  afterEach(cleanup);

  it('moves the open window as the page trades another token', async () => {
    mockState = { isOpen: true, coin: 'BTC' };
    const { rerender } = render(<TokenSync />);
    await settle();
    // The window is on the page's token already.
    expect(mockOpen).not.toHaveBeenCalled();

    trade(rerender, { mode: 'perp', coin: 'xyz:NVDA' });
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    const [instrument, appearance, options] = mockOpen.mock.calls[0];
    expect(instrument).toEqual({
      coin: 'xyz:NVDA',
      title: 'xyz:NVDAUSDC',
      badge: ETranslations.perp_label_perp,
      // No interval of the window's own: the page chart's.
      interval: { label: '15m', source: '15m', sourceSeconds: 900 },
      historyBoundary: undefined,
    });
    expect(appearance).toBe(mockAppearance);
    // The window stays as large as it is.
    expect(options).toBeUndefined();

    // Once there, it is not moved again.
    await settle();
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('keeps a window the platform draws on its interval', async () => {
    const interval = { label: '4H', source: '4h', sourceSeconds: 14_400 };
    mockState = { isOpen: true, coin: 'BTC', interval };
    const { rerender } = render(<TokenSync />);
    trade(rerender, { mode: 'perp', coin: 'ETH' });
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    expect(mockOpen.mock.calls[0][0]).toMatchObject({ coin: 'ETH', interval });
  });

  it('ends on the latest token when the window tells of an earlier one late', async () => {
    const interval = { label: '4H', source: '4h', sourceSeconds: 14_400 };
    mockState = { isOpen: true, coin: 'BTC', interval };
    // A window the platform draws tells its state some time after a move.
    mockOpen.mockImplementation(async () => undefined);
    const { rerender } = render(<TokenSync />);
    trade(rerender, { mode: 'perp', coin: 'ETH' });
    trade(rerender, { mode: 'perp', coin: 'SOL' });
    await settle();
    expect(mockOpen.mock.calls.map(([{ coin }]) => coin)).toEqual([
      'ETH',
      'SOL',
    ]);

    // ETH is told while SOL is on its way: SOL is asked for once more, as it
    // was, which a window already on it takes as no change.
    act(() => publish({ isOpen: true, coin: 'ETH', interval }));
    await settle();
    act(() => publish({ isOpen: true, coin: 'SOL', interval }));
    await settle();
    expect(mockOpen.mock.calls.map(([{ coin }]) => coin)).toEqual([
      'ETH',
      'SOL',
      'SOL',
    ]);
    expect(mockOpen.mock.calls[2][0]).toEqual(mockOpen.mock.calls[1][0]);
    expect(mockState.coin).toBe('SOL');
  });

  it('opens no window as the page trades another token', async () => {
    const { rerender } = render(<TokenSync />);
    trade(rerender, { mode: 'perp', coin: 'ETH' });
    await settle();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('waits for a spot pair to have its name', async () => {
    mockState = { isOpen: true, coin: 'BTC' };
    const { rerender } = render(<TokenSync />);

    // The switch shows the pair by its id until its metadata is in.
    trade(rerender, { mode: 'spot', coin: '@107' });
    await settle();
    expect(mockOpen).not.toHaveBeenCalled();

    trade(rerender, {
      mode: 'spot',
      coin: '@107',
      universe: { baseName: 'HYPE', quoteName: 'USDC' },
    });
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    expect(mockOpen.mock.calls[0][0]).toMatchObject({
      coin: '@107',
      title: 'HYPE/USDC',
      badge: ETranslations.dexmarket_spot,
    });
  });

  it('stays on its token while the page has none of its own yet', async () => {
    // A window on a spot pair, and a page that has yet to restore its token,
    // named by the perp it traded last meanwhile.
    mockState = { isOpen: true, coin: '@107' };
    mockTradeInstrument = { mode: 'perp', coin: '' };
    mockLastPerpCoin = 'ETH';
    render(<TokenSync />);
    await settle();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('leaves a window closed that closed ahead of its move', async () => {
    mockState = { isOpen: true, coin: 'BTC' };
    const { rerender } = render(<TokenSync />);
    // Closed between the page's switch and the move, e.g. by its own button.
    mockTradeInstrument = { mode: 'perp', coin: 'ETH' };
    act(() => {
      rerender(<TokenSync />);
      mockState = { isOpen: false };
    });
    await settle();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  // The window closed while the move was on its way to it: the platform tells
  // so first, then opens a new window for the instrument. Android tells of the
  // new window before it answers the open, iOS after.
  it.each([
    ['Android', false],
    ['iOS', true],
  ])(
    'closes a window the platform opened for a move after a close (%s order)',
    async (_platform, isToldLater) => {
      mockState = { isOpen: true, coin: 'BTC' };
      mockOpen.mockImplementation(async (instrument) => {
        publish({ isOpen: false });
        const tellOpen = () => publish({ isOpen: true, coin: instrument.coin });
        if (isToldLater) setTimeout(tellOpen, 0);
        else tellOpen();
      });
      const { rerender } = render(<TokenSync />);
      trade(rerender, { mode: 'perp', coin: 'ETH' });
      await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
      await settle();
      expect(mockOpen).toHaveBeenCalledTimes(1);
    },
  );

  // As above, and the user opens the window again with the floating button
  // before the move's new window is there: both opens get the one window.
  it.each([
    ['Android', false],
    ['iOS', true],
  ])(
    'keeps a window the user opens again while a move after a close is on its way (%s order)',
    async (_platform, isToldLater) => {
      mockState = { isOpen: true, coin: 'BTC' };
      let finishMove = () => {};
      mockOpen.mockImplementationOnce(
        (instrument) =>
          new Promise<void>((resolve) => {
            publish({ isOpen: false });
            finishMove = () => {
              const tellOpen = () =>
                publish({ isOpen: true, coin: instrument.coin });
              if (isToldLater) {
                resolve();
                setTimeout(tellOpen, 0);
              } else {
                tellOpen();
                resolve();
              }
            };
          }),
      );
      const { rerender } = render(<TokenSync />);
      trade(rerender, { mode: 'perp', coin: 'ETH' });
      await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

      mockOpen.mockImplementationOnce(async () => undefined);
      const [instrument, appearance] = mockOpen.mock.calls[0];
      const reopening = openPerpsFloatingChart(instrument, appearance);
      act(() => finishMove());
      await act(() => reopening);
      await settle();
      expect(mockClose).not.toHaveBeenCalled();
      expect(mockOpen).toHaveBeenCalledTimes(2);
      expect(mockState).toEqual({ isOpen: true, coin: 'ETH' });
    },
  );

  it('leaves a window alone that closes after its move', async () => {
    mockState = { isOpen: true, coin: 'BTC' };
    const { rerender } = render(<TokenSync />);
    trade(rerender, { mode: 'perp', coin: 'ETH' });
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    await settle();
    act(() => publish({ isOpen: false }));
    await settle();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  describe('a move the window does not make', () => {
    const unhandledRejection = jest.fn();
    let platform: ReturnType<typeof jest.replaceProperty> | undefined;

    beforeEach(() => {
      platform = jest.replaceProperty(platformEnv, 'appPlatform', 'android');
      unhandledRejection.mockClear();
      process.on('unhandledRejection', unhandledRejection);
    });
    afterEach(() => {
      process.off('unhandledRejection', unhandledRejection);
      platform?.restore();
    });

    it('is logged by its kind, and the next token moves the window', async () => {
      mockState = { isOpen: true, coin: 'BTC' };
      mockOpen.mockRejectedValueOnce(
        new OneKeyLocalError(`Could not show ${MOCK_ERROR_DETAIL}`),
      );
      const { rerender } = render(<TokenSync />);
      trade(rerender, { mode: 'perp', coin: 'xyz:NVDA' });
      await waitFor(() => expect(mockLogError).toHaveBeenCalledTimes(1));
      await settle();

      expect(mockLogError).toHaveBeenCalledWith(
        'Perps floating chart did not follow the trade token on android: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
      );
      expect(unhandledRejection).not.toHaveBeenCalled();
      // Not asked again for the same token.
      expect(mockOpen).toHaveBeenCalledTimes(1);

      trade(rerender, { mode: 'perp', coin: 'ETH' });
      await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(2));
      expect(mockOpen.mock.calls[1][0].coin).toBe('ETH');
      expect(mockState.coin).toBe('ETH');
    });
  });
});
