import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  EPerpPageEnterSource,
  consumePerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { openPerpsChartPage } from './openPerpsChartPage';

const mockOrder: string[] = [];
const mockNavigate = jest.fn((..._args: unknown[]) => {
  mockOrder.push('navigate');
});
const mockSwitchTab = jest.fn(async (_route: string) => {
  mockOrder.push('switchTab');
});
let mockWillTransition = true;
let mockIsInPageTwoColumn = false;
let mockIsSimpleMode = false;
let mockTarget: {
  mode: 'perp' | 'spot';
  perpAsset?: { coin: string };
  spotAsset?: { coin: string };
};
let mockUnlock: (() => void) | undefined;
const mockEmit = jest.fn((..._args: unknown[]) => {
  mockOrder.push('switchInstrument');
});
const mockChangeActiveAsset = jest.fn(async (_params: { coin: string }) => {
  mockOrder.push('setInstrument');
});
const mockSetSpotAsset = jest.fn(async (_asset: { coin: string }) => {
  mockOrder.push('setInstrument');
});
const mockSetMode = jest.fn(async (_mode: 'perp' | 'spot') => undefined);

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: { navigate: (...args: unknown[]) => mockNavigate(...args) },
  },
  switchTabAsync: (route: string) => mockSwitchTab(route),
  willTabFocusTransition: () => mockWillTransition,
  getIsInPageTwoColumn: () => mockIsInPageTwoColumn,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getActiveTradeInstrumentTarget: async () => mockTarget,
      changeActiveAsset: (params: { coin: string }) =>
        mockChangeActiveAsset(params),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  spotActiveAssetAtom: {
    set: (asset: { coin: string }) => mockSetSpotAsset(asset),
  },
  tradingModeAtom: { set: (mode: 'perp' | 'spot') => mockSetMode(mode) },
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode',
  () => ({ isPerpsSimpleModeEnabled: async () => mockIsSimpleMode }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit/src/utils/passwordUtils', () => ({
  whenAppUnlocked: () =>
    new Promise<void>((resolve) => {
      mockUnlock = resolve;
    }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { PerpSwitchActiveInstrument: 'switch-instrument' },
  appEventBus: {
    emit: (...args: unknown[]) => {
      mockEmit(...args);
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: async () => undefined },
}));

const chartPage = [
  ERootRoutes.Main,
  {
    screen: ETabRoutes.Perp,
    params: { screen: EModalPerpRoutes.MobilePerpMarket, pop: true },
  },
];

async function open(coin: string, isSplitDetailActive = false) {
  const opened = openPerpsChartPage({
    coin,
    getIsSplitDetailActive: () => isSplitDetailActive,
  });
  mockUnlock?.();
  await opened;
}

describe('openPerpsChartPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOrder.length = 0;
    mockWillTransition = true;
    mockIsInPageTwoColumn = false;
    mockIsSimpleMode = false;
    mockTarget = { mode: 'perp', perpAsset: { coin: 'ETH' } };
    consumePerpPageEnterSource();
  });

  it('switches the tab and the instrument, then opens the chart', async () => {
    await open('BTC');
    expect(mockSwitchTab).toHaveBeenCalledWith(ETabRoutes.Perp);
    expect(mockEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PerpSwitchActiveInstrument,
      { mode: 'perp', coin: 'BTC' },
    );
    expect(mockNavigate).toHaveBeenCalledWith(...chartPage);
    expect(mockChangeActiveAsset).toHaveBeenCalledWith({ coin: 'BTC' });
    expect(mockSetMode).toHaveBeenCalledWith('perp');
    expect(mockOrder).toEqual([
      // Before the tab, for a trade page that only mounts with it.
      'setInstrument',
      'switchTab',
      'switchInstrument',
      'navigate',
    ]);
    expect(consumePerpPageEnterSource()).toBe(
      EPerpPageEnterSource.FloatingChart,
    );
  });

  it('waits for the user to unlock the app', async () => {
    const opened = openPerpsChartPage({
      coin: 'BTC',
      getIsSplitDetailActive: () => false,
    });
    await Promise.resolve();
    expect(mockOrder).toEqual([]);
    mockUnlock?.();
    await opened;
    expect(mockOrder).toHaveLength(4);
  });

  it('opens the chart even if the instrument could not be set', async () => {
    mockChangeActiveAsset.mockRejectedValueOnce(new Error('offline'));
    await open('BTC');
    expect(mockOrder).toEqual(['switchTab', 'switchInstrument', 'navigate']);
  });

  it('keeps the order form when the instrument is already active', async () => {
    mockTarget = {
      mode: 'spot',
      perpAsset: { coin: 'BTC' },
      spotAsset: { coin: '@107' },
    };
    await open('@107');
    expect(mockOrder).toEqual(['switchTab', 'navigate']);
    expect(mockNavigate).toHaveBeenCalledWith(...chartPage);

    // The same coin in the mode that is not traded at the moment.
    await open('BTC');
    expect(mockEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PerpSwitchActiveInstrument,
      { mode: 'perp', coin: 'BTC' },
    );
  });

  it('switches to a spot instrument', async () => {
    await open('@107');
    expect(mockSetSpotAsset).toHaveBeenCalledWith(
      expect.objectContaining({ coin: '@107' }),
    );
    expect(mockSetMode).toHaveBeenCalledWith('spot');
    expect(mockChangeActiveAsset).not.toHaveBeenCalled();
    expect(mockEmit).toHaveBeenCalledWith(
      EAppEventBusNames.PerpSwitchActiveInstrument,
      { mode: 'spot', coin: '@107' },
    );
  });

  it('pushes nothing where the chart is beside the trade page', async () => {
    await open('BTC', true);
    expect(mockOrder).toEqual([
      'setInstrument',
      'switchTab',
      'switchInstrument',
    ]);
  });

  it('pushes nothing on iPad landscape, where the Perps tab shows the chart beside the form', async () => {
    mockIsInPageTwoColumn = true;
    await open('BTC');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockOrder).toEqual([
      'setInstrument',
      'switchTab',
      'switchInstrument',
    ]);
  });

  it('opens the pair beside the list of the simple mode on iPad landscape', async () => {
    mockIsInPageTwoColumn = true;
    mockIsSimpleMode = true;
    await open('BTC');
    expect(mockNavigate.mock.calls).toEqual([
      [
        ERootRoutes.Main,
        {
          screen: ETabRoutes.Perp,
          params: {
            screen: EModalPerpRoutes.MobilePerpSimpleMarket,
            params: { coin: 'BTC' },
            initial: false,
            pop: true,
          },
        },
      ],
    ]);
  });

  it('opens the chart of a spot pair, which the simple mode has no column for', async () => {
    mockIsInPageTwoColumn = true;
    mockIsSimpleMode = true;
    await open('@107');
    expect(mockNavigate.mock.calls).toEqual([chartPage]);
  });

  it('is no page entry on the Perps tab', async () => {
    mockWillTransition = false;
    await open('BTC');
    expect(consumePerpPageEnterSource()).toBe(EPerpPageEnterSource.DirectUrl);
  });
});
