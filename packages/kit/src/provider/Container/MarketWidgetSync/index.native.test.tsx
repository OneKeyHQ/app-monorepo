/** @jest-environment jsdom */

import { act, cleanup, render, waitFor } from '@testing-library/react';

import type { IMarketWidgetChartMode } from '@onekeyhq/shared/src/modules/MarketWidget/types';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import { MarketWidgetSync } from './index.native';

const mockSetConfiguration = jest.fn(async (_value: unknown) => undefined);
const mockEmitToSelf = jest.fn();
const mockSetChartMode = jest.fn(
  async (_mode: IMarketWidgetChartMode) => undefined,
);
const mockGetNativeTokenAddress = jest.fn(async (_value: unknown) => '0xeeee');
let mockWatchlist: IMarketWatchListItemV2[] = [];
const mockReadWatchlist = jest.fn(async () => ({ data: mockWatchlist }));
let mockSupported = true;
let mockStockSupported = true;
let mockMasked = false;
let mockChartMode: IMarketWidgetChartMode = 'simple';
let mockWatchlistChanged: (() => void) | undefined;
let mockAppStateChanged: ((state: string) => void) | undefined;

jest.mock('react-intl', () => ({ useIntl: () => ({ locale: 'zh-CN' }) }));
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_name: string, callback: (state: string) => void) => {
      mockAppStateChanged = callback;
      return {
        remove: () => {
          mockAppStateChanged = undefined;
        },
      };
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketDetailChartDisplayModePersistAtom: () => [{ mode: mockChartMode }],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MarketWatchListV2Changed: 'watchlist',
    MarketWidgetConfigurationSynced: 'widget-configuration-synced',
  },
  appEventBus: {
    on: (_name: string, callback: () => void) => {
      mockWatchlistChanged = callback;
    },
    off: () => {
      mockWatchlistChanged = undefined;
    },
    emitToSelf: (event: unknown) => {
      mockEmitToSelf(event);
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/modules/MarketWidget', () => ({
  __esModule: true,
  default: {
    isSupported: () => mockSupported,
    supportsStockAssets: () => mockStockSupported,
    setConfiguration: (value: unknown) => mockSetConfiguration(value),
    setChartMode: (mode: IMarketWidgetChartMode) => mockSetChartMode(mode),
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    ready: Promise.resolve(),
    isMaskingDataSync: () => mockMasked,
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      getMarketWatchListV2: () => mockReadWatchlist(),
      setMarketWidgetConfiguration: (value: unknown) =>
        mockSetConfiguration(value),
    },
    serviceToken: {
      getNativeTokenAddress: (value: unknown) =>
        mockGetNativeTokenAddress(value),
    },
  },
}));

describe('native market widget sync host', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSupported = true;
    mockStockSupported = true;
    mockMasked = false;
    mockChartMode = 'simple';
    mockWatchlist = [
      { chainId: 'evm--1', contractAddress: '', isNative: true },
    ];
  });
  afterEach(cleanup);

  it('syncs the selected chart mode to the native widget on mount and on change', async () => {
    const { rerender } = render(<MarketWidgetSync />);
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockSetChartMode).toHaveBeenNthCalledWith(1, 'simple');

    mockChartMode = 'pro';
    rerender(<MarketWidgetSync />);
    expect(mockSetChartMode).toHaveBeenNthCalledWith(2, 'pro');
  });

  it.each([true, false])(
    'syncs mixed favorites only to stock-capable binaries: %s',
    async (supported) => {
      mockStockSupported = supported;
      mockWatchlist = [
        { assetId: 'btc', chainId: '', contractAddress: '' },
        { stockId: 'NVDA', chainId: '', contractAddress: '' },
        { perpsCoin: 'ETH', chainId: '', contractAddress: '' },
      ];
      render(<MarketWidgetSync />);
      await waitFor(() =>
        expect(mockSetConfiguration).toHaveBeenCalledTimes(1),
      );
      expect(mockSetConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          assets: [
            { kind: 'asset', assetId: 'btc', symbol: '', name: '' },
            ...(supported
              ? [{ kind: 'stock', stockId: 'NVDA', symbol: 'NVDA', name: '' }]
              : []),
          ],
        }),
      );
    },
  );

  it('syncs public identities on mount, watchlist changes, and foreground', async () => {
    render(<MarketWidgetSync />);
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockSetConfiguration).toHaveBeenLastCalledWith({
      schemaVersion: 1,
      locale: 'zh-CN',
      greenUp: true,
      privacyMasked: false,
      assets: [
        {
          kind: 'token',
          chainId: 'evm--1',
          contractAddress: '',
          requestTokenAddress: '0xeeee',
          isNative: true,
          symbol: '',
          name: '',
        },
      ],
    });
    expect(mockGetNativeTokenAddress).toHaveBeenCalledWith({
      networkId: 'evm--1',
    });
    mockWatchlist = [{ assetId: 'bitcoin', chainId: '', contractAddress: '' }];
    act(() => mockWatchlistChanged?.());
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(2));
    mockWatchlist = [];
    act(() => mockAppStateChanged?.('active'));
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(3));
    expect(mockSetConfiguration).toHaveBeenLastCalledWith(
      expect.objectContaining({ assets: [], privacyMasked: false }),
    );
  });

  it('writes all favorites when one native address lookup fails', async () => {
    mockGetNativeTokenAddress.mockRejectedValueOnce(new Error('Lookup failed'));
    mockWatchlist = [
      { chainId: 'evm--1', contractAddress: '', isNative: true },
      { chainId: 'evm--56', contractAddress: '', isNative: true },
      { assetId: 'bitcoin', chainId: '', contractAddress: '' },
    ];

    render(<MarketWidgetSync />);

    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockSetConfiguration).toHaveBeenCalledWith(
      expect.objectContaining({
        assets: [
          expect.objectContaining({
            chainId: 'evm--1',
            requestTokenAddress: '',
          }),
          expect.objectContaining({
            chainId: 'evm--56',
            requestTokenAddress: '0xeeee',
          }),
          expect.objectContaining({ assetId: 'bitcoin' }),
        ],
      }),
    );
  });

  it('does not query background services on older binaries without the native module', async () => {
    mockSupported = false;
    render(<MarketWidgetSync />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockReadWatchlist).not.toHaveBeenCalled();
    expect(mockSetConfiguration).not.toHaveBeenCalled();
  });

  it('notifies the editor only after the native configuration is written', async () => {
    let finishWrite = () => {};
    mockSetConfiguration.mockReturnValueOnce(
      new Promise<undefined>((resolve) => {
        finishWrite = () => resolve(undefined);
      }),
    );
    render(<MarketWidgetSync />);
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockEmitToSelf).not.toHaveBeenCalled();
    await act(async () => finishWrite());
    expect(mockEmitToSelf).toHaveBeenCalledWith({
      type: 'widget-configuration-synced',
      payload: undefined,
      isRemote: false,
    });
  });

  it('clears exported identities in the masked runtime without reading the real watchlist', async () => {
    mockMasked = true;
    render(<MarketWidgetSync />);
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockReadWatchlist).not.toHaveBeenCalled();
    expect(mockSetConfiguration).toHaveBeenLastCalledWith(
      expect.objectContaining({ assets: [], privacyMasked: true }),
    );
  });

  it('distinguishes an empty watchlist from a masked runtime on foreground sync', async () => {
    mockWatchlist = [];
    render(<MarketWidgetSync />);
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(1));
    expect(mockSetConfiguration).toHaveBeenLastCalledWith(
      expect.objectContaining({ assets: [], privacyMasked: false }),
    );

    mockMasked = true;
    act(() => mockAppStateChanged?.('active'));
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(2));
    expect(mockReadWatchlist).toHaveBeenCalledTimes(1);
    expect(mockSetConfiguration).toHaveBeenLastCalledWith(
      expect.objectContaining({ assets: [], privacyMasked: true }),
    );

    mockMasked = false;
    act(() => mockAppStateChanged?.('active'));
    await waitFor(() => expect(mockSetConfiguration).toHaveBeenCalledTimes(3));
    expect(mockReadWatchlist).toHaveBeenCalledTimes(2);
    expect(mockSetConfiguration).toHaveBeenLastCalledWith(
      expect.objectContaining({ assets: [], privacyMasked: false }),
    );
  });
});
