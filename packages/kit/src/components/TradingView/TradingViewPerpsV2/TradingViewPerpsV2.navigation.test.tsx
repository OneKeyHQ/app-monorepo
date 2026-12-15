/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import type { IDialogInstance } from '@onekeyhq/components';
import { showOrderChangeConfirmDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/OrderChangeConfirmModal';
import { showSetTpslDialog } from '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/SetTpslModal';
import { showLimitOrderDialog } from '@onekeyhq/kit/src/views/Perp/components/TradingPanel/panels/LimitOrderForm';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { TradingViewPerpsV2 } from './TradingViewPerpsV2';

import type { useChartLines } from './hooks';
import type { useChartOrderLineActions } from './hooks/useChartOrderLineActions';
import type { usePerpsTradingViewMessageHandler } from './messageHandlers';
import type { ITVLine } from './types';
import type { IWebViewProps } from '../../WebView';
import type { TradingViewV2ChartControlsContainer } from '../TradingViewV2/components/TradingViewV2ChartControls';
import type { WebViewNavigationEvent } from 'react-native-webview/lib/WebViewTypes';

const mockWebViewProps = jest.fn<void, [IWebViewProps]>();
const mockMessageHandlerProps = jest.fn<
  void,
  Parameters<typeof usePerpsTradingViewMessageHandler>
>();
const mockSentLines = new Map<string, ITVLine>();
const mockChartLines = jest.fn<
  ReturnType<typeof useChartLines>,
  Parameters<typeof useChartLines>
>(() => ({
  hasAccountLinesRef: { current: false },
  sentLinesRef: { current: mockSentLines },
  sendLinesSync: jest.fn(),
  sendLinesClear: jest.fn(),
}));
const mockOrderLineActionsProps = jest.fn<
  void,
  Parameters<typeof useChartOrderLineActions>
>();
const mockIsConfirmationOpen = jest.fn(() => false);
const mockGetSymbolMeta = jest.fn<Promise<unknown>, [{ coin: string }]>();
const mockResetControls = jest.fn();
const mockControls = jest.fn<
  void,
  [ComponentProps<typeof TradingViewV2ChartControlsContainer>]
>();
let mockControlsConfig: ComponentProps<
  typeof TradingViewV2ChartControlsContainer
>['nativeChartControlsConfig'] = null;
const mockIndicatorQuickBar = jest.fn(() => null);
const mockSetMounted = jest.fn();
const mockEnsureTradingEnabled = jest.fn(async () => undefined);
const mockActions = {
  getChartOrder: jest.fn(async () => ({
    coin: 'BTC',
    oid: 7,
    side: 'A',
    limitPx: '84000',
    sz: '1',
    origSz: '1',
    orderType: 'Limit',
    tif: 'Gtc',
    isTrigger: false,
    isPositionTpsl: false,
    reduceOnly: false,
    triggerPx: '0',
    triggerCondition: 'N/A',
    timestamp: 0,
    children: [],
    cloid: null,
  })),
  cancelChartOrder: jest.fn(async () => undefined),
  amendChartOrder: jest.fn(async () => undefined),
};
const mockSourcePage = { hostKey: 'main', ownerKey: 'perps' };

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  useOverlayPageScope: () => mockSourcePage,
}));

jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Stack: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', null, children),
    useTheme: () => ({ bgApp: { val: '#fff' } }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingviewPriceScale: async () => 100,
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perps' }],
  useHyperliquidActions: () => ({ current: mockActions }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCandlesWebviewMountedAtom: () => [{}, mockSetMounted],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/OrderChangeConfirmModal',
  () => ({ showOrderChangeConfirmDialog: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/OrderInfoPanel/SetTpslModal',
  () => ({ showSetTpslDialog: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/TradingPanel/panels/LimitOrderForm',
  () => ({ showLimitOrderDialog: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/useEnableTradingWithDepositFallback',
  () => ({ useEnsureTradingEnabled: () => mockEnsureTradingEnabled }),
);
jest.mock('../../../hooks/useNetworkRestore', () => ({
  useNetworkRestore: () => ({ restoreNonce: 0 }),
}));
jest.mock('../../../hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('../../WebView', () => ({
  __esModule: true,
  default: (props: IWebViewProps) => {
    mockWebViewProps(props);
    return null;
  },
}));
jest.mock('../hooks', () => ({
  syncTradingViewTheme: jest.fn(),
  useNavigationHandler: () => ({ handleNavigation: jest.fn() }),
  useTradingViewUrl: () => ({
    finalUrl: 'https://chart.test',
    timezone: 'UTC',
  }),
}));
jest.mock('../TradingViewChartLoadingMask', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TradingViewChartLoadingMask: () =>
      React.createElement('div', { 'data-testid': 'loading-mask' }),
  };
});
jest.mock('../TradingViewV2/components/TradingViewV2ChartControls', () => ({
  TradingViewV2ChartControlsContainer: (
    props: ComponentProps<typeof TradingViewV2ChartControlsContainer>,
  ) => {
    mockControls(props);
    return null;
  },
  TradingViewNativeIndicatorQuickBar: () => mockIndicatorQuickBar(),
  useShowNativeIndicatorsDialog: () => jest.fn(),
}));
jest.mock('./hooks', () => ({
  useChartLines: (...args: Parameters<typeof useChartLines>) =>
    mockChartLines(...args),
  useTradeUpdates: () => ({}),
}));
// Tests that go through the order confirmation use the real hook. It runs in
// every render either way, so the chart's hooks keep their order.
let mockUseActualOrderLineActions = false;
jest.mock('./hooks/useChartOrderLineActions', () => {
  const actual = jest.requireActual<
    typeof import('./hooks/useChartOrderLineActions')
  >('./hooks/useChartOrderLineActions');
  return {
    useChartOrderLineActions: (
      ...args: Parameters<typeof useChartOrderLineActions>
    ) => {
      mockOrderLineActionsProps(...args);
      const actualActions = actual.useChartOrderLineActions(...args);
      if (mockUseActualOrderLineActions) return actualActions;
      return {
        onOrderCancel: jest.fn(),
        onOrderPriceUpdate: jest.fn(),
        isConfirmationOpen: () => mockIsConfirmationOpen(),
      };
    },
  };
});
jest.mock('./hooks/usePerpsNativeChartControls', () => ({
  usePerpsNativeChartControls: () => ({
    reset: mockResetControls,
    controlsProps: { nativeChartControlsConfig: mockControlsConfig },
    isRestoringInterval: false,
  }),
}));
jest.mock('./messageHandlers', () => ({
  usePerpsTradingViewMessageHandler: (
    ...args: Parameters<typeof usePerpsTradingViewMessageHandler>
  ) => {
    mockMessageHandlerProps(...args);
    return { customReceiveHandler: jest.fn() };
  },
}));

function markChartReady() {
  act(() => {
    mockMessageHandlerProps.mock.calls.at(-1)?.[0].onChartLinesReady?.({});
  });
}

function emitNativeLoadStart(loading: boolean) {
  act(() => {
    mockWebViewProps.mock.calls.at(-1)?.[0].onLoadStart?.({
      nativeEvent: { loading, url: 'https://chart.test?symbol=ETH' },
    } as WebViewNavigationEvent);
  });
}

describe('Perps chart navigation readiness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseActualOrderLineActions = false;
    mockSentLines.clear();
    platformEnv.isNativeAndroid = true;
    mockControlsConfig = null;
    mockIsConfirmationOpen.mockReturnValue(false);
    mockGetSymbolMeta.mockResolvedValue({
      assetId: 0,
      universe: { szDecimals: 5 },
    });
  });

  it.each([true, false])(
    'integrates controls and indicators for native=%s',
    (isNative) => {
      const nativePlatform = jest.replaceProperty(
        platformEnv,
        'isNative',
        isNative,
      );
      const onChartSwitch = jest.fn();
      try {
        render(
          <TradingViewPerpsV2
            symbol="BTC"
            userAddress={undefined}
            enableNativeChartControls
            onChartSwitch={onChartSwitch}
          />,
        );
        expect(mockControls.mock.lastCall?.[0]).toMatchObject({
          layoutMode: isNative ? 'mobile' : 'desktop',
          enableNativeChartSettings: isNative,
          intervalControlMode: isNative ? 'dialog' : 'popover',
          onChartSwitch,
        });
        expect(mockIndicatorQuickBar).not.toHaveBeenCalled();
        expect(mockControls.mock.lastCall?.[0].isControlsReady).toBe(false);
        expect(
          mockControls.mock.lastCall?.[0].mobileToolbarExtra,
        ).toBeUndefined();
        markChartReady();
        expect(mockIndicatorQuickBar.mock.calls.length > 0).toBe(isNative);
      } finally {
        nativePlatform.restore();
      }
    },
  );

  it('adds the page control to the toolbar once the controls are ready', () => {
    mockControlsConfig = {
      activeChartType: 1,
      chartTypes: [],
      indicators: [],
    };
    const control = <span />;
    render(
      <TradingViewPerpsV2
        symbol="BTC"
        userAddress={undefined}
        enableNativeChartControls
        mobileToolbarExtra={control}
      />,
    );
    // The loading chart's settings are there until then.
    expect(mockControls.mock.lastCall?.[0].mobileToolbarExtra).toBeUndefined();
    markChartReady();
    expect(mockControls.mock.lastCall?.[0].mobileToolbarExtra).toBe(control);
  });

  it('keeps the Android chart and order lines ready after a same-document URL update', () => {
    render(<TradingViewPerpsV2 symbol="BTC" userAddress={undefined} />);
    markChartReady();
    expect(screen.queryByTestId('loading-mask')).toBeNull();

    emitNativeLoadStart(false);

    expect(screen.queryByTestId('loading-mask')).toBeNull();
    expect(mockChartLines.mock.calls.at(-1)?.[0].isReady).toBe(true);
    expect(mockResetControls).not.toHaveBeenCalled();
  });

  it('waits for fresh chart readiness after a real Android page load', () => {
    render(<TradingViewPerpsV2 symbol="BTC" userAddress={undefined} />);
    markChartReady();

    emitNativeLoadStart(true);

    expect(screen.getByTestId('loading-mask')).toBeTruthy();
    expect(mockChartLines.mock.calls.at(-1)?.[0].isReady).toBe(false);
    expect(mockResetControls).toHaveBeenCalledTimes(1);
    markChartReady();
    expect(screen.queryByTestId('loading-mask')).toBeNull();
    expect(mockChartLines.mock.calls.at(-1)?.[0].isReady).toBe(true);
  });

  it.each([
    { isMainFrame: true, isInPlace: true, shouldReset: false },
    { isMainFrame: false, isInPlace: false, shouldReset: false },
    { isMainFrame: true, isInPlace: false, shouldReset: true },
  ])('handles desktop navigation $isMainFrame/$isInPlace', (navigation) => {
    platformEnv.isNativeAndroid = false;
    render(<TradingViewPerpsV2 symbol="BTC" userAddress={undefined} />);
    markChartReady();

    act(() => {
      mockWebViewProps.mock.calls.at(-1)?.[0].onDidStartNavigation?.(
        Object.assign(new Event('did-start-navigation'), {
          isMainFrame: navigation.isMainFrame,
          isInPlace: navigation.isInPlace,
          url: 'https://chart.test',
          frameProcessId: 1,
          frameRoutingId: 1,
        }),
      );
    });

    expect(Boolean(screen.queryByTestId('loading-mask'))).toBe(
      navigation.shouldReset,
    );
    expect(mockChartLines.mock.calls.at(-1)?.[0].isReady).toBe(
      !navigation.shouldReset,
    );
    expect(mockResetControls).toHaveBeenCalledTimes(
      navigation.shouldReset ? 1 : 0,
    );
  });

  it('captures the page source only when opening a chart limit order', async () => {
    render(
      <TradingViewPerpsV2
        symbol="BTC"
        userAddress={undefined}
        enablePerpsTradingUi
      />,
    );
    await act(async () => {
      mockMessageHandlerProps.mock.calls.at(-1)?.[0].onChartOrderIntent?.({
        intent: 'limitEntry',
        symbol: 'BTC',
        price: '83000',
      });
      await Promise.resolve();
    });
    expect(showLimitOrderDialog).toHaveBeenCalledWith(
      expect.objectContaining({ sourcePage: mockSourcePage }),
    );
  });

  describe('chart intents and the order confirmation', () => {
    const confirmation = {
      close: jest.fn<Promise<void>, []>(() => Promise.resolve()),
      getForm: () => undefined,
      isExist: () => true,
    };
    const tpslIntent = {
      intent: 'positionTpSl',
      symbol: 'BTC',
      price: '83000',
      tpsl: 'sl',
    } as const;
    const limitIntent = {
      intent: 'limitEntry',
      symbol: 'BTC',
      price: '83000',
    } as const;

    function renderChartWithConfirmation() {
      render(
        <TradingViewPerpsV2
          symbol="BTC"
          userAddress="0xa"
          enablePerpsTradingUi
        />,
      );
      const dialogRef = mockOrderLineActionsProps.mock.calls.at(-1)?.[0]
        .dialogRef as { current: IDialogInstance | null };
      dialogRef.current = confirmation;
      mockIsConfirmationOpen.mockReturnValue(true);
      return dialogRef;
    }

    // The handler answers nothing; its lookup settles within a macrotask.
    async function settleIntents() {
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    }

    async function sendIntent(payload: typeof tpslIntent | typeof limitIntent) {
      act(() => {
        mockMessageHandlerProps.mock.calls
          .at(-1)?.[0]
          .onChartOrderIntent?.(payload);
      });
      await settleIntents();
    }

    it('keeps the confirmation when a TP/SL lookup finishes while it is open', async () => {
      let finishLookup: (meta: unknown) => void = () => undefined;
      mockGetSymbolMeta.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishLookup = resolve;
          }),
      );
      render(
        <TradingViewPerpsV2
          symbol="BTC"
          userAddress="0xa"
          enablePerpsTradingUi
        />,
      );
      const dialogRef = mockOrderLineActionsProps.mock.calls.at(-1)?.[0]
        .dialogRef as { current: IDialogInstance | null };
      await sendIntent(tpslIntent);
      // The confirmation opens while the TP/SL lookup is still running.
      dialogRef.current = confirmation;
      mockIsConfirmationOpen.mockReturnValue(true);
      finishLookup({ assetId: 0, universe: { szDecimals: 5 } });
      await settleIntents();
      expect(mockGetSymbolMeta).toHaveBeenCalledTimes(1);

      expect(showSetTpslDialog).not.toHaveBeenCalled();
      expect(confirmation.close).not.toHaveBeenCalled();
      expect(dialogRef.current).toBe(confirmation);
    });

    it('keeps the confirmation when a limit entry arrives while it is open', async () => {
      const dialogRef = renderChartWithConfirmation();

      await sendIntent(limitIntent);

      expect(showLimitOrderDialog).not.toHaveBeenCalled();
      expect(confirmation.close).not.toHaveBeenCalled();
      expect(dialogRef.current).toBe(confirmation);
    });

    it.each([limitIntent, tpslIntent])(
      'opens the $intent form once the confirmation is gone',
      async (payload) => {
        renderChartWithConfirmation();
        await sendIntent(payload);
        mockIsConfirmationOpen.mockReturnValue(false);

        await sendIntent(payload);

        expect(
          payload.intent === 'limitEntry'
            ? showLimitOrderDialog
            : showSetTpslDialog,
        ).toHaveBeenCalledTimes(1);
      },
    );
  });

  it.each(['account change', 'symbol change', 'unmount'])(
    'closes an order dialog that has not mounted yet on %s',
    (change) => {
      const { rerender, unmount } = render(
        <TradingViewPerpsV2
          symbol="BTC"
          userAddress="0xa"
          enablePerpsTradingUi
        />,
      );
      // A dialog reads as open (isExist) only once it has mounted.
      const close = jest.fn<Promise<void>, []>(() => Promise.resolve());
      const dialogRef = mockOrderLineActionsProps.mock.calls.at(-1)?.[0]
        .dialogRef as { current: IDialogInstance | null };
      dialogRef.current = {
        close,
        getForm: () => undefined,
        isExist: () => false,
      };
      if (change === 'unmount') {
        unmount();
      } else {
        rerender(
          <TradingViewPerpsV2
            symbol={change === 'symbol change' ? 'ETH' : 'BTC'}
            userAddress={change === 'account change' ? '0xb' : '0xa'}
            enablePerpsTradingUi
          />,
        );
      }
      expect(close).toHaveBeenCalledTimes(1);
      expect(dialogRef.current).toBeNull();
    },
  );

  it.each([
    { name: 'a trading chart', enablePerpsTradingUi: true, times: 1 },
    { name: 'a read-only chart', enablePerpsTradingUi: false, times: 0 },
  ])(
    'acts on the order requests of $name $times time(s)',
    async ({ enablePerpsTradingUi, times }) => {
      mockUseActualOrderLineActions = true;
      mockSentLines.set('line', {
        id: 'line',
        symbol: 'BTC',
        kind: 'order',
        price: '84000',
        editable: true,
        meta: { orderId: '7', coin: 'BTC', orderType: 'Limit' },
        version: 1,
      });
      render(
        <TradingViewPerpsV2
          symbol="BTC"
          userAddress="0xa"
          enablePerpsTradingUi={enablePerpsTradingUi}
        />,
      );
      const handlers = mockMessageHandlerProps.mock.calls.at(-1)?.[0];
      const order = { lineId: 'line', symbol: 'BTC', orderId: '7' };
      // A change runs once the user accepts its confirmation, and the next
      // one is asked for after that.
      async function requestAndConfirm(request: () => void) {
        await act(async () => {
          request();
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
        });
        await act(async () => {
          await jest
            .mocked(showOrderChangeConfirmDialog)
            .mock.lastCall?.[0].onConfirm(() => true);
        });
      }
      await requestAndConfirm(() => {
        handlers?.onChartOrderIntent?.({
          intent: 'limitEntry',
          symbol: 'BTC',
          price: '83000',
        });
        handlers?.onOrderCancel?.(order);
      });
      await requestAndConfirm(() => {
        handlers?.onOrderPriceUpdate?.({
          ...order,
          requestId: 'request',
          price: '83000',
          stage: 'modify',
          source: 'tv_drag',
          timestamp: 0,
        });
      });
      expect(showLimitOrderDialog).toHaveBeenCalledTimes(times);
      expect(showOrderChangeConfirmDialog).toHaveBeenCalledTimes(2 * times);
      expect(mockActions.cancelChartOrder).toHaveBeenCalledTimes(times);
      expect(mockActions.amendChartOrder).toHaveBeenCalledTimes(times);
      // Only a confirmed change asks to enable trading.
      expect(mockEnsureTradingEnabled).toHaveBeenCalledTimes(2 * times);
    },
  );
});
