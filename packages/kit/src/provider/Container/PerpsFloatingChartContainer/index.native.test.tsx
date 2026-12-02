/** @jest-environment jsdom */

import { act, cleanup, render, waitFor } from '@testing-library/react';

import type {
  IFloatingChartAppearance,
  IFloatingChartState,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';

import { PerpsFloatingChartContainer } from './index.native';

let mockState: IFloatingChartState = { isOpen: false };
let mockAppearance = { locale: 'en' } as IFloatingChartAppearance;
let mockIsSplitView = false;
let mockRestore: ((coin: string) => void) | undefined;
const mockStateListeners = new Set<() => void>();
const mockUpdate = jest.fn(async (_value: IFloatingChartAppearance) => {});
const mockOpenPerpsChartPage = jest.fn<
  Promise<void>,
  [{ coin: string; getIsSplitView: () => boolean }]
>(async () => undefined);

jest.mock('@onekeyhq/components', () => ({
  useIsSplitView: () => mockIsSplitView,
}));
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
    mockIsSplitView = false;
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

  it('opens the chart page when the user returns from the window', async () => {
    const { rerender, unmount } = render(<PerpsFloatingChartContainer />);
    // The window has closed by then.
    mockRestore?.('xyz:NVDA');
    await waitFor(() =>
      expect(mockOpenPerpsChartPage).toHaveBeenCalledTimes(1),
    );
    const [{ coin, getIsSplitView }] = mockOpenPerpsChartPage.mock.calls[0];
    expect(coin).toBe('xyz:NVDA');
    expect(getIsSplitView()).toBe(false);

    // The layout as it is when the page is about to open.
    mockIsSplitView = true;
    rerender(<PerpsFloatingChartContainer />);
    expect(getIsSplitView()).toBe(true);

    unmount();
    expect(mockRestore).toBeUndefined();
  });
});
