/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { PerpsFloatingChartContainer } from '.';

import { act, cleanup, render, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IFloatingChartAppearance,
  IFloatingChartHost,
  IFloatingChartState,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';

let mockState: IFloatingChartState = { isOpen: false };
let mockAppearance = { locale: 'en' } as IFloatingChartAppearance;
let mockIsSplitDetailActive = false;
let mockSyncLoadFails = false;
let mockWindowLoadFails = false;
let mockIsLocked = false;
let mockRestore: ((coin: string) => void) | undefined;
const mockStateListeners = new Set<() => void>();
const mockUpdate = jest.fn(async (_value: IFloatingChartAppearance) => {});
const mockClose = jest.fn(async () => {});
const mockOpenPerpsChartPage = jest.fn<
  Promise<void>,
  [{ coin: string; getIsSplitDetailActive: () => boolean }]
>(async () => undefined);

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockIsLocked],
}));
jest.mock('@onekeyhq/components', () => ({
  useIsSplitDetailActive: () => mockIsSplitDetailActive,
}));
jest.mock('../../../components/ErrorBoundary', () => {
  // Without the error reporting.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Component } = require('react') as typeof import('react');
  class ErrorBoundarySimple extends Component<
    { children: ReactNode; fallback: ReactNode },
    { failed: boolean }
  > {
    override state = { failed: false };

    static getDerivedStateFromError() {
      return { failed: true };
    }

    override render() {
      return this.state.failed ? this.props.fallback : this.props.children;
    }
  }
  return { ErrorBoundarySimple };
});
jest.mock(
  '../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync',
  () => {
    const actual = jest.requireActual<
      typeof import('../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync')
    >('../../../views/Perp/components/FloatingChart/PerpsFloatingChartSync');
    return {
      get PerpsFloatingChartSync() {
        // As a chunk that fails to load.
        if (mockSyncLoadFails) {
          throw new OneKeyLocalError('Loading chunk failed');
        }
        return actual.PerpsFloatingChartSync;
      },
    };
  },
);
jest.mock(
  '../../../views/Perp/components/FloatingChart/PerpsFloatingChartWindow',
  () => ({
    get PerpsFloatingChartWindow() {
      // As a chunk that fails to load.
      if (mockWindowLoadFails) {
        throw new OneKeyLocalError('Loading chunk failed');
      }
      return ({ coin, host }: { coin: string; host: IFloatingChartHost }) => (
        <span>
          chart of {coin} as {host.title}
        </span>
      );
    },
  }),
);
jest.mock('@onekeyhq/shared/src/modules/FloatingChart', () => ({
  __esModule: true,
  default: {
    getState: () => mockState,
    subscribe: (listener: () => void) => {
      mockStateListeners.add(listener);
      return () => mockStateListeners.delete(listener);
    },
    onRestore: (listener: (coin: string) => void) => {
      mockRestore = listener;
      return () => {
        mockRestore = undefined;
      };
    },
    update: (value: IFloatingChartAppearance) => mockUpdate(value),
    close: () => mockClose(),
  },
}));
jest.mock(
  '../../../views/Perp/components/FloatingChart/usePerpsFloatingChartAppearance',
  () => ({ usePerpsFloatingChartAppearance: () => mockAppearance }),
);
jest.mock('../../../views/Perp/utils/openPerpsChartPage', () => ({
  openPerpsChartPage: (...args: Parameters<typeof mockOpenPerpsChartPage>) =>
    mockOpenPerpsChartPage(...args),
}));

function setState(state: IFloatingChartState) {
  act(() => {
    mockState = state;
    mockStateListeners.forEach((listener) => listener());
  });
}

describe('floating chart root container', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState = { isOpen: false };
    mockAppearance = { locale: 'en' } as IFloatingChartAppearance;
    mockIsSplitDetailActive = false;
    mockSyncLoadFails = false;
    mockWindowLoadFails = false;
    mockIsLocked = false;
  });
  afterEach(cleanup);

  it('keeps an open window in the current look', async () => {
    const { rerender } = render(<PerpsFloatingChartContainer />);
    expect(mockUpdate).not.toHaveBeenCalled();

    setState({ isOpen: true, coin: 'BTC' });
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));

    const next = { locale: 'zh-CN' } as IFloatingChartAppearance;
    mockAppearance = next;
    rerender(<PerpsFloatingChartContainer />);
    await waitFor(() => expect(mockUpdate).toHaveBeenLastCalledWith(next));

    setState({ isOpen: false });
    mockAppearance = { locale: 'ja' } as IFloatingChartAppearance;
    rerender(<PerpsFloatingChartContainer />);
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it('renders the chart for a window of the app page', async () => {
    const host = {
      window: {} as Window,
      title: 'BTC-USDC',
      titleBarShowsTitle: false,
    };
    const { container } = render(<PerpsFloatingChartContainer />);
    setState({ isOpen: true, coin: 'BTC', host });
    await waitFor(() =>
      expect(container.textContent).toBe('chart of BTC as BTC-USDC'),
    );
    // The chart is the app's, in its look already.
    expect(mockUpdate).not.toHaveBeenCalled();

    // The window moves to another token.
    setState({
      isOpen: true,
      coin: 'ETH',
      host: { ...host, title: 'ETH-USDC' },
    });
    expect(container.textContent).toBe('chart of ETH as ETH-USDC');

    setState({ isOpen: false });
    expect(container.textContent).toBe('');
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('closes a window it cannot render the chart into', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      mockWindowLoadFails = true;
      const host = {
        window: {} as Window,
        title: 'BTC-USDC',
        titleBarShowsTitle: false,
      };
      const { container } = render(
        <>
          <PerpsFloatingChartContainer />
          <span>app</span>
        </>,
      );
      setState({ isOpen: true, coin: 'BTC', host });
      await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
      expect(container.textContent).toBe('app');

      // The next window loads the chart again.
      setState({ isOpen: false });
      mockWindowLoadFails = false;
      setState({ isOpen: true, coin: 'BTC', host });
      await waitFor(() =>
        expect(container.textContent).toBe('chart of BTC as BTC-USDCapp'),
      );
      expect(mockClose).toHaveBeenCalledTimes(1);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('closes a window of the app page as the app locks', async () => {
    const host = {
      window: {} as Window,
      title: 'BTC-USDC',
      titleBarShowsTitle: false,
    };
    const { container, rerender } = render(<PerpsFloatingChartContainer />);
    setState({ isOpen: true, coin: 'BTC', host });
    await waitFor(() =>
      expect(container.textContent).toBe('chart of BTC as BTC-USDC'),
    );
    expect(mockClose).not.toHaveBeenCalled();

    mockIsLocked = true;
    rerender(<PerpsFloatingChartContainer />);
    // Nothing of the account shows meanwhile.
    expect(container.textContent).toBe('');
    await waitFor(() => expect(mockClose).toHaveBeenCalledTimes(1));
  });

  it('leaves a window the platform draws open as the app locks', async () => {
    mockIsLocked = true;
    render(<PerpsFloatingChartContainer />);
    setState({ isOpen: true, coin: 'BTC' });
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('opens the chart page when the user returns from the window', async () => {
    const { rerender, unmount } = render(<PerpsFloatingChartContainer />);
    // The window has closed by then.
    mockRestore?.('xyz:NVDA');
    await waitFor(() =>
      expect(mockOpenPerpsChartPage).toHaveBeenCalledTimes(1),
    );
    const [{ coin, getIsSplitDetailActive }] =
      mockOpenPerpsChartPage.mock.calls[0];
    expect(coin).toBe('xyz:NVDA');
    expect(getIsSplitDetailActive()).toBe(false);

    // The layout as it is when the page is about to open.
    mockIsSplitDetailActive = true;
    rerender(<PerpsFloatingChartContainer />);
    expect(getIsSplitDetailActive()).toBe(true);

    unmount();
    expect(mockRestore).toBeUndefined();
  });

  it('keeps the app up when the window cannot be kept in its look', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      mockSyncLoadFails = true;
      const { container } = render(
        <>
          <PerpsFloatingChartContainer />
          <span>app</span>
        </>,
      );
      setState({ isOpen: true, coin: 'BTC' });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(container.textContent).toBe('app');
      expect(mockUpdate).not.toHaveBeenCalled();

      // The next window loads it again.
      setState({ isOpen: false });
      mockSyncLoadFails = false;
      setState({ isOpen: true, coin: 'BTC' });
      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    } finally {
      consoleError.mockRestore();
    }
  });
});
