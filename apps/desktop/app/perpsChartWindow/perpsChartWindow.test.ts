/* eslint-disable import/first */
/*
yarn jest apps/desktop/app/perpsChartWindow/perpsChartWindow.test.ts
*/

type IListener = (...args: any[]) => unknown;

interface IMockWebContents {
  id: number;
  mainFrame: { url: string };
  send: jest.Mock;
  insertCSS: jest.Mock;
  setWindowOpenHandler: jest.Mock;
  getURL: jest.Mock;
  isDestroyed: jest.Mock;
  on: jest.Mock;
  listeners: Map<string, IListener>;
}

interface IMockWindow {
  options: Record<string, unknown>;
  webContents: IMockWebContents;
  listeners: Map<string, IListener>;
  destroyed: boolean;
  destroy: jest.Mock;
  showInactive: jest.Mock;
  moveTop: jest.Mock;
  setAlwaysOnTop: jest.Mock;
  setBackgroundColor: jest.Mock;
}

const mockWindows: IMockWindow[] = [];
const mockIpcListeners = new Map<string, IListener>();
const mockIpcHandlers = new Map<string, IListener>();
let mockNextWebContentsId = 100;

jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation((options) => {
    const windowListeners = new Map<string, IListener>();
    const contentsListeners = new Map<string, IListener>();
    mockNextWebContentsId += 1;
    const win: IMockWindow = {
      options,
      listeners: windowListeners,
      destroyed: false,
      webContents: {
        id: mockNextWebContentsId,
        mainFrame: { url: 'app://chart' },
        send: jest.fn(),
        insertCSS: jest.fn(),
        setWindowOpenHandler: jest.fn(),
        getURL: jest.fn(() => 'app://chart'),
        isDestroyed: jest.fn(() => win.destroyed),
        listeners: contentsListeners,
        on: jest.fn((event: string, listener: IListener) => {
          contentsListeners.set(event, listener);
        }),
      },
      destroy: jest.fn(() => {
        win.destroyed = true;
        windowListeners.get('closed')?.();
      }),
      showInactive: jest.fn(),
      moveTop: jest.fn(),
      setAlwaysOnTop: jest.fn(),
      setBackgroundColor: jest.fn(),
    };
    Object.assign(win, {
      isDestroyed: () => win.destroyed,
      isVisible: () => true,
      getBounds: () => ({ x: 10, y: 20, width: 420, height: 300 }),
      on: (event: string, listener: IListener) => {
        windowListeners.set(event, listener);
      },
      once: (event: string, listener: IListener) => {
        windowListeners.set(event, listener);
      },
    });
    mockWindows.push(win);
    return win;
  }),
  ipcMain: {
    on: jest.fn((channel: string, listener: IListener) => {
      mockIpcListeners.set(channel, listener);
    }),
    handle: jest.fn((channel: string, listener: IListener) => {
      mockIpcHandlers.set(channel, listener);
    }),
  },
  screen: {
    getPrimaryDisplay: () => ({
      workArea: { x: 0, y: 0, width: 1440, height: 900 },
    }),
    getDisplayMatching: () => ({
      workArea: { x: 0, y: 0, width: 1440, height: 900 },
    }),
    getAllDisplays: () => [
      { workArea: { x: 0, y: 0, width: 1440, height: 900 } },
    ],
  },
}));

jest.mock('electron-log/main', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const mockSetBounds = jest.fn();
jest.mock('../libs/store', () => ({
  getPerpsChartWindowBounds: jest.fn(() => undefined),
  setPerpsChartWindowBounds: (...args: unknown[]) => {
    mockSetBounds(...args);
  },
}));

jest.mock('../libs/utils', () => ({
  getBackgroundColor: (theme: string) => `color-${theme}`,
}));

import { PERPS_CHART_WINDOW_IPC } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';
import type { IPerpsChartWindowPayload } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';

import {
  destroyPerpsChartWindow,
  initPerpsChartWindow,
} from './perpsChartWindow';

const mainFrame = { url: 'app://main' };
const mainWebContents = {
  id: 1,
  mainFrame,
  send: jest.fn(),
  isDestroyed: () => false,
};
const mainWindow = {
  webContents: mainWebContents,
  isDestroyed: () => false,
  getBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
};
const mainEvent = { sender: mainWebContents, senderFrame: mainFrame };
const strangerFrame = { url: 'app://other' };
const strangerEvent = {
  sender: { id: 77, mainFrame: strangerFrame },
  senderFrame: strangerFrame,
};
const loadUrl = jest.fn();

const payload = {
  coin: 'BTC',
  displayName: 'BTC-USDC',
  priceDecimalPlaces: 1,
  theme: 'dark',
  locale: 'en-US',
  chartSettings: {},
  indicatorSettings: {},
} as unknown as IPerpsChartWindowPayload;

const send = (channel: string, event: unknown, ...args: unknown[]) =>
  mockIpcListeners.get(channel)?.(event, ...args);
const getState = (event: unknown = mainEvent) =>
  mockIpcHandlers.get(PERPS_CHART_WINDOW_IPC.GET_STATE)?.(event);
const chartWindow = () => mockWindows[mockWindows.length - 1];
const chartEvent = () => ({
  sender: chartWindow().webContents,
  senderFrame: chartWindow().webContents.mainFrame,
});
const sentToChart = () =>
  (chartWindow().webContents.send.mock.calls as [string, unknown][]).filter(
    ([channel]) => channel === PERPS_CHART_WINDOW_IPC.UPDATE,
  );

describe('perpsChartWindow', () => {
  beforeAll(() => {
    initPerpsChartWindow({
      getMainWindow: () => mainWindow as never,
      isTrustedMainSender: (event) =>
        event.sender === (mainWebContents as never),
      loadUrl,
    });
  });

  beforeEach(() => {
    destroyPerpsChartWindow();
    mockWindows.length = 0;
    jest.clearAllMocks();
  });

  it('opens an always-on-top window for the main window only', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, strangerEvent, payload);
    expect(mockWindows).toHaveLength(0);
    expect(getState()).toEqual({ isOpen: false });

    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    expect(mockWindows).toHaveLength(1);
    expect(chartWindow().options).toMatchObject({
      alwaysOnTop: true,
      frame: false,
      backgroundColor: 'color-dark',
    });
    expect(chartWindow().setAlwaysOnTop).toHaveBeenCalledWith(true, 'floating');
    expect(loadUrl).toHaveBeenCalledTimes(1);
    expect(getState()).toEqual({ isOpen: true, coin: 'BTC' });
    expect(mainWebContents.send).toHaveBeenLastCalledWith(
      PERPS_CHART_WINDOW_IPC.STATE,
      { isOpen: true, coin: 'BTC' },
    );
  });

  it('rejects a malformed payload', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, { ...payload, coin: '' });
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, {
      ...payload,
      theme: 'pink',
    });
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, undefined);
    expect(mockWindows).toHaveLength(0);
  });

  it('holds the payload until the chart renderer announces itself', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    expect(sentToChart()).toHaveLength(0);

    // Another window cannot announce itself as the chart.
    send(PERPS_CHART_WINDOW_IPC.READY, mainEvent);
    send(PERPS_CHART_WINDOW_IPC.READY, strangerEvent);
    expect(sentToChart()).toHaveLength(0);

    send(PERPS_CHART_WINDOW_IPC.READY, chartEvent());
    expect(sentToChart()).toEqual([[PERPS_CHART_WINDOW_IPC.UPDATE, payload]]);
  });

  it('moves an open window to another token instead of opening a second one', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    send(PERPS_CHART_WINDOW_IPC.READY, chartEvent());
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, { ...payload, coin: 'ETH' });

    expect(mockWindows).toHaveLength(1);
    expect(sentToChart()).toHaveLength(2);
    expect(getState()).toEqual({ isOpen: true, coin: 'ETH' });
  });

  it('syncs app settings into an open window without changing its token', () => {
    // A sync never opens a window.
    send(PERPS_CHART_WINDOW_IPC.SYNC, mainEvent, { theme: 'light' });
    expect(mockWindows).toHaveLength(0);

    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    send(PERPS_CHART_WINDOW_IPC.READY, chartEvent());
    send(PERPS_CHART_WINDOW_IPC.SYNC, strangerEvent, { theme: 'light' });
    expect(sentToChart()).toHaveLength(1);

    send(PERPS_CHART_WINDOW_IPC.SYNC, mainEvent, {
      theme: 'light',
      coin: 'ETH',
    });
    expect(sentToChart()[1][1]).toMatchObject({ theme: 'light', coin: 'BTC' });
    expect(chartWindow().setBackgroundColor).toHaveBeenLastCalledWith(
      'color-light',
    );
  });

  it('closes from the chart window or the main window, not from others', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    send(PERPS_CHART_WINDOW_IPC.CLOSE, strangerEvent);
    expect(chartWindow().destroy).not.toHaveBeenCalled();

    send(PERPS_CHART_WINDOW_IPC.CLOSE, chartEvent());
    expect(chartWindow().destroy).toHaveBeenCalledTimes(1);
    expect(mockSetBounds).toHaveBeenCalledWith({
      x: 10,
      y: 20,
      width: 420,
      height: 300,
    });
    expect(getState()).toEqual({ isOpen: false });
    expect(mainWebContents.send).toHaveBeenLastCalledWith(
      PERPS_CHART_WINDOW_IPC.STATE,
      { isOpen: false },
    );

    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    send(PERPS_CHART_WINDOW_IPC.CLOSE, mainEvent);
    expect(getState()).toEqual({ isOpen: false });
  });

  it('answers the state to the main window only', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    expect(getState(strangerEvent)).toEqual({ isOpen: false });
    expect(getState(chartEvent())).toEqual({ isOpen: false });
  });

  it('keeps the window on its own page', () => {
    send(PERPS_CHART_WINDOW_IPC.OPEN, mainEvent, payload);
    const { webContents } = chartWindow();
    const [openHandler] = webContents.setWindowOpenHandler.mock.calls[0] as [
      () => unknown,
    ];
    expect(openHandler()).toEqual({ action: 'deny' });

    const preventDefault = jest.fn();
    webContents.listeners.get('will-navigate')?.(
      { preventDefault },
      'https://example.com',
    );
    expect(preventDefault).toHaveBeenCalledTimes(1);
    webContents.listeners.get('will-navigate')?.(
      { preventDefault },
      'app://chart',
    );
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });
});
