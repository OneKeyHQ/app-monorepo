import { NativeModules } from 'react-native';

import platformEnv from '../../platformEnv';

import floatingChart from './index.native';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
} from './types';

const mockListeners = new Map<string, (event: unknown) => void>();
const mockAddListener = jest.fn(
  (event: string, listener: (event: unknown) => void) => {
    mockListeners.set(event, listener);
  },
);
let mockMasked = false;
let mockRuntimeState = 'active';

jest.mock('react-native', () => ({
  NativeModules: {},
  NativeEventEmitter: class {
    addListener(event: string, listener: (event: unknown) => void) {
      mockAddListener(event, listener);
    }
  },
}));
jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: { isNativeBackgroundThread: false },
}));
jest.mock('../../travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: () => mockMasked,
    getRuntimeStateSync: () => mockRuntimeState,
  },
}));

const instrument: IFloatingChartInstrument = {
  coin: 'BTC',
  title: 'BTCUSDC',
  badge: 'Perp',
  interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
};
const appearance: IFloatingChartAppearance = {
  colors: {
    background: '#ffffff',
    text: '#000000',
    textSubdued: '#666666',
    badgeBackground: '#eeeeee',
    border: '#dddddd',
    positive: '#00aa00',
    negative: '#aa0000',
    candleUp: '#00aa00',
    candleDown: '#aa0000',
    wickUp: '#00aa00',
    wickDown: '#aa0000',
    priceLineUp: '#00aa00',
    priceLineDown: '#aa0000',
  },
  fonts: { regular: 'Regular', medium: 'Medium', semibold: 'SemiBold' },
  labels: { price: 'Price', close: 'Close', open: 'Open' },
  locale: 'en',
};

const nativeModule = {
  isSupported: true,
  open: jest.fn(async () => undefined),
  update: jest.fn(async () => undefined),
  close: jest.fn(async () => undefined),
};

function emit(event: 'StateChange' | 'Restore', body: unknown) {
  mockListeners.get(`OneKeyFloatingChart${event}`)?.(body);
}

describe('floating chart native module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMasked = false;
    mockRuntimeState = 'active';
    platformEnv.isNativeBackgroundThread = false;
    NativeModules.OneKeyFloatingChart = { ...nativeModule };
  });

  it('is unsupported where the window cannot be opened', async () => {
    expect(floatingChart.isSupported()).toBe(true);

    NativeModules.OneKeyFloatingChart = {
      ...nativeModule,
      isSupported: false,
    };
    expect(floatingChart.isSupported()).toBe(false);

    NativeModules.OneKeyFloatingChart = { ...nativeModule };
    mockMasked = true;
    expect(floatingChart.isSupported()).toBe(false);

    mockMasked = false;
    // A Travel Mode change, until the app restarts into it or recovers.
    for (const runtimeState of ['activating', 'transition-recovery']) {
      mockRuntimeState = runtimeState;
      expect(floatingChart.isSupported()).toBe(false);
    }
    mockRuntimeState = 'inactive';
    expect(floatingChart.isSupported()).toBe(true);

    platformEnv.isNativeBackgroundThread = true;
    expect(floatingChart.isSupported()).toBe(false);

    platformEnv.isNativeBackgroundThread = false;
    // A binary from before the module, with this JS from a hot update.
    delete NativeModules.OneKeyFloatingChart;
    expect(floatingChart.isSupported()).toBe(false);
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'unavailable',
    );
    await expect(floatingChart.update(appearance)).resolves.toBeUndefined();
    await expect(floatingChart.close()).resolves.toBeUndefined();
  });

  it('asks for the permission only where the platform has one', async () => {
    await expect(floatingChart.hasPermission()).resolves.toBe(true);

    const requestPermission = jest
      .fn<Promise<boolean>, []>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    NativeModules.OneKeyFloatingChart = {
      ...nativeModule,
      hasPermission: async () => false,
      requestPermission,
    };
    await expect(floatingChart.hasPermission()).resolves.toBe(false);
    await expect(floatingChart.requestPermission()).resolves.toBe(false);
    await expect(floatingChart.requestPermission()).resolves.toBe(true);
  });

  it('hands the window what to show and follows its state', async () => {
    const onState = jest.fn();
    const onRestore = jest.fn();
    const unsubscribe = floatingChart.subscribe(onState);
    const removeRestore = floatingChart.onRestore(onRestore);

    await floatingChart.open(instrument, appearance);
    expect(nativeModule.open).toHaveBeenCalledWith(
      JSON.stringify({ instrument, appearance }),
    );
    expect(floatingChart.getState()).toEqual({ isOpen: false });

    emit('StateChange', { isOpen: true, coin: 'BTC' });
    const opened = floatingChart.getState();
    expect(opened).toEqual({
      isOpen: true,
      coin: 'BTC',
      interval: instrument.interval,
    });
    // Stable between events, as a store snapshot has to be.
    expect(floatingChart.getState()).toBe(opened);
    expect(onState).toHaveBeenCalledTimes(1);

    await floatingChart.open({ ...instrument, coin: 'ETH' }, appearance);
    emit('StateChange', { isOpen: true, coin: 'ETH' });
    expect(floatingChart.getState()).toMatchObject({
      isOpen: true,
      coin: 'ETH',
    });
    // One listener for each event, however often the window is opened.
    expect(mockAddListener.mock.calls.length).toBeLessThanOrEqual(2);

    emit('StateChange', { isOpen: false });
    emit('Restore', { coin: 'ETH' });
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(onRestore).toHaveBeenCalledWith('ETH');

    unsubscribe();
    removeRestore();
    emit('StateChange', { isOpen: true, coin: 'BTC' });
    emit('Restore', { coin: 'BTC' });
    expect(onState).toHaveBeenCalledTimes(3);
    expect(onRestore).toHaveBeenCalledTimes(1);
  });

  it('tells the interval the open window was last given', async () => {
    await floatingChart.open(instrument, appearance);
    emit('StateChange', { isOpen: true, coin: 'BTC' });
    expect(floatingChart.getState()).toEqual({
      isOpen: true,
      coin: 'BTC',
      interval: instrument.interval,
    });

    // Two moves in a row: the window tells of the first after the second.
    const daily = { label: '1D', source: '1d', sourceSeconds: 86_400 };
    const fourHours = { label: '4H', source: '4h', sourceSeconds: 14_400 };
    await floatingChart.open(
      { ...instrument, coin: 'ETH', interval: daily },
      appearance,
    );
    await floatingChart.open(
      { ...instrument, coin: 'SOL', interval: fourHours },
      appearance,
    );
    // The second move's interval, not the first's: the window is on its way
    // to it.
    emit('StateChange', { isOpen: true, coin: 'ETH' });
    expect(floatingChart.getState()).toEqual({
      isOpen: true,
      coin: 'ETH',
      interval: fourHours,
    });
    emit('StateChange', { isOpen: true, coin: 'SOL' });
    expect(floatingChart.getState()).toEqual({
      isOpen: true,
      coin: 'SOL',
      interval: fourHours,
    });

    emit('StateChange', { isOpen: false });
    expect(floatingChart.getState()).toEqual({ isOpen: false });
  });

  it('keeps a return until the UI that answers it is up', async () => {
    await floatingChart.open(instrument, appearance);
    emit('Restore', { coin: 'BTC' });
    emit('Restore', { coin: 'ETH' });
    const onRestore = jest.fn();
    const removeRestore = floatingChart.onRestore(onRestore);
    expect(onRestore.mock.calls).toEqual([['ETH']]);
    removeRestore();

    const onLaterRestore = jest.fn();
    floatingChart.onRestore(onLaterRestore)();
    expect(onLaterRestore).not.toHaveBeenCalled();
  });

  it('restyles and closes the window', async () => {
    await floatingChart.update(appearance);
    expect(nativeModule.update).toHaveBeenCalledWith(
      JSON.stringify(appearance),
    );
    await floatingChart.close();
    expect(nativeModule.close).toHaveBeenCalledTimes(1);
  });

  it('closes the window from the background runtime, for Travel Mode', async () => {
    platformEnv.isNativeBackgroundThread = true;
    await floatingChart.close();
    expect(nativeModule.close).toHaveBeenCalledTimes(1);
    await floatingChart.update(appearance);
    expect(nativeModule.update).not.toHaveBeenCalled();
  });
});
