import floatingChart from './index.web';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
} from './types';

const mockShow = jest.fn();
const mockDispose = jest.fn();
const mockMount = jest.fn((_window: unknown, _config: unknown) => ({
  show: mockShow,
  dispose: mockDispose,
}));
let mockMasked = false;

jest.mock('./web/floatingChartWindow', () => ({
  mountFloatingChartWindow: (window: unknown, config: unknown) =>
    mockMount(window, config),
}));
jest.mock('../../travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => mockMasked },
}));

class FakeWindow {
  private readonly listeners = new Map<string, () => void>();

  close = jest.fn(() => this.fire('pagehide'));

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }

  fire(type: string) {
    const listener = this.listeners.get(type);
    this.listeners.delete(type);
    listener?.();
  }
}

const instrument: IFloatingChartInstrument = {
  coin: 'BTC',
  title: 'BTCUSDC',
  badge: 'Perp',
  interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
};
const appearance = { locale: 'en-US' } as IFloatingChartAppearance;

type IGlobalWithPictureInPicture = typeof globalThis & {
  documentPictureInPicture?: { requestWindow: jest.Mock };
};

const flush = async () => {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
};

describe('floating chart on the web', () => {
  const global = globalThis as IGlobalWithPictureInPicture;
  let windows: FakeWindow[];
  let requestWindow: jest.Mock;

  beforeEach(async () => {
    // Closes what the previous case left open, before counting calls.
    await floatingChart.close();
    jest.clearAllMocks();
    mockMasked = false;
    windows = [];
    requestWindow = jest.fn(async () => {
      const pipWindow = new FakeWindow();
      windows.push(pipWindow);
      return pipWindow;
    });
    global.documentPictureInPicture = { requestWindow };
  });

  afterAll(() => {
    delete global.documentPictureInPicture;
  });

  it('needs Document Picture-in-Picture outside Travel Mode', async () => {
    expect(floatingChart.isSupported()).toBe(true);
    await expect(floatingChart.hasPermission()).resolves.toBe(true);
    mockMasked = true;
    expect(floatingChart.isSupported()).toBe(false);
    mockMasked = false;
    delete global.documentPictureInPicture;
    expect(floatingChart.isSupported()).toBe(false);
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'unavailable',
    );
  });

  it('opens one window and moves it between tokens', async () => {
    const onState = jest.fn();
    const unsubscribe = floatingChart.subscribe(onState);
    await floatingChart.open(instrument, appearance);
    await flush();
    expect(requestWindow).toHaveBeenCalledWith({ width: 240, height: 367 });
    expect(floatingChart.getState()).toEqual({ isOpen: true, coin: 'BTC' });
    expect(mockMount).toHaveBeenCalledWith(windows[0], {
      instrument,
      appearance,
    });

    const eth = { ...instrument, coin: 'ETH', title: 'ETHUSDC' };
    await floatingChart.open(eth, appearance);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenLastCalledWith({ instrument: eth, appearance });
    expect(floatingChart.getState()).toEqual({ isOpen: true, coin: 'ETH' });

    const dark = { locale: 'en-US', colors: {} } as IFloatingChartAppearance;
    await floatingChart.update(dark);
    expect(mockShow).toHaveBeenLastCalledWith({
      instrument: eth,
      appearance: dark,
    });
    unsubscribe();
  });

  it('follows the window closing from its own controls', async () => {
    await floatingChart.open(instrument, appearance);
    await flush();
    windows[0].fire('pagehide');
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(mockDispose).toHaveBeenCalledTimes(1);
    // An update for the closed window goes nowhere.
    await floatingChart.update(appearance);
    expect(mockShow).not.toHaveBeenCalled();

    await floatingChart.open(instrument, appearance);
    await flush();
    expect(requestWindow).toHaveBeenCalledTimes(2);
    await floatingChart.close();
    expect(windows[1].close).toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
  });

  it('stays closed when the browser refuses the window', async () => {
    requestWindow.mockRejectedValueOnce(new Error('NotAllowedError'));
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'NotAllowedError',
    );
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(mockMount).not.toHaveBeenCalled();
  });

  it('does not draw into a window closed while it loaded', async () => {
    const opened = floatingChart.open(instrument, appearance);
    await Promise.resolve();
    await Promise.resolve();
    windows[0]?.fire('pagehide');
    await opened;
    await flush();
    expect(mockMount).not.toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
  });
});
