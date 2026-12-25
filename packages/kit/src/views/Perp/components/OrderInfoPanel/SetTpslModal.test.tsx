/** @jest-environment jsdom */
import { createContext, useContext } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { createStore } from 'jotai';
import { IntlProvider, createIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import { beginPerpsPositionSession } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import deMessages from '@onekeyhq/shared/src/locale/json/de.json';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { TpslInput } from '../TradingPanel/inputs/TpslInput';

import SetTpslModal, { showSetTpslDialog } from './SetTpslModal';

let mockDialog: { renderContent: ReactNode; onCloseStart?: () => void };
const mockAccountAddress = '0x1111111111111111111111111111111111111111';
let mockActiveOwner = mockAccountAddress;
type IMockRouteListener = (event: {
  data?: { closing: boolean };
  defaultPrevented?: boolean;
}) => void;
const mockRouteEvents = new Map<string, IMockRouteListener>();
const mockNavigation = {
  goBack: jest.fn(),
  addListener: (name: string, listener: IMockRouteListener) => {
    mockRouteEvents.set(name, listener);
    return () => mockRouteEvents.delete(name);
  },
};
let mockRoute = {
  coin: 'ETH',
  tradingUiMode: undefined as 'simple' | 'pro' | undefined,
  assetId: 1,
  szDecimals: 4,
  expectedAccountAddress: mockAccountAddress,
};
const mockGetSymbolMeta = jest.fn<Promise<{ assetId: number }>, []>();
const mockRefreshing = createContext(false);
const mockSelectionMatched = createContext(true);
const mockMidPrice = createContext('1830');
const mockPositionSize = createContext('1');
const mockOpenOrders = createContext<IPerpsFrontendOrder[]>([]);
const mockSetPositionTpsl = jest.fn();
const mockGetOrderSigner = jest.fn();
const mockCancel = jest.fn();
const mockEnsureTradingEnabled = jest.fn<Promise<void>, []>();

function mockContainer({ children }: PropsWithChildren) {
  return children;
}

function mockInput({
  value,
  placeholder,
  onChangeText,
}: {
  value: string;
  placeholder: string;
  onChangeText: (text: string) => void;
}) {
  return (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChangeText(event.target.value)}
    />
  );
}

// Exercise the device keypad even though Jest resolves .web.tsx first.
jest.mock('@onekeyhq/kit/src/components/AmountInput/KeypadInput', () =>
  jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AmountInput/KeypadInput')
  >('@onekeyhq/kit/src/components/AmountInput/KeypadInput.tsx'),
);

jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: 800, width: 390 }),
}));

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (params: typeof mockDialog) => {
      mockDialog = params;
      return { close: jest.fn() };
    },
  },
  Page: Object.assign(mockContainer, {
    Header: () => null,
    Body: mockContainer,
    Footer: mockContainer,
  }),
  ScrollView: mockContainer,
  useDialogSheetLayout: () => ({ isSheet: false, bodyHeight: 0 }),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  XStack: mockContainer,
  YStack: mockContainer,
  SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
  Divider: () => null,
  Toast: { error: jest.fn() },
  Checkbox: ({ onChange }: { onChange: (checked: boolean) => void }) => (
    <input
      type="checkbox"
      onChange={(event) => onChange(event.target.checked)}
    />
  ),
  getFontSize: () => 16,
  useMedia: () => ({ gtMd: true }),
  Button: ({
    children,
    disabled,
    onPress,
    height,
    minWidth,
  }: PropsWithChildren<{
    disabled?: boolean;
    onPress?: () => void;
    height?: number;
    minWidth?: number;
  }>) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onPress}
      style={{ height, minWidth }}
    >
      {children}
    </button>
  ),
  Input: mockInput,
  Stack: mockContainer,
  Icon: () => null,
  getSharedInputStyles: () => ({}),
  AutoSizeInput: mockInput,
}));
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockRoute }),
  useNavigation: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceHyperliquid: { getSymbolMeta: () => mockGetSymbolMeta() } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: {
      setPositionTpsl: mockSetPositionTpsl,
      getOrderSigner: mockGetOrderSigner,
      cancelOrder: mockCancel,
    },
  }),
  usePerpsActiveOpenOrdersAtom: () => [
    {
      accountAddress: mockAccountAddress,
      openOrdersByCoin: { ETH: useContext(mockOpenOrders) },
    },
  ],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockActiveOwner }],
}));
const mockUsePositions = function usePositions() {
  return [
    {
      position: {
        coin: 'ETH',
        entryPx: '1830',
        szi: useContext(mockPositionSize),
        leverage: { value: 22 },
      },
    },
  ];
};
jest.mock('../../hooks/usePerpsAccountScopedCacheAddress', () => ({
  usePerpsAccountSelectionState: () => ({
    isAccountSelectionResolved: !useContext(mockRefreshing),
    isAccountSelectionMatched: useContext(mockSelectionMatched),
  }),
}));
jest.mock('../../hooks/usePerpsAccountScopedActivePositions', () => ({
  usePerpsAccountScopedPositionsState: () => ({
    activePositions: mockUsePositions(),
    accountAddress: mockActiveOwner,
  }),
}));
jest.mock('../../hooks/usePerpsMidPrice', () => ({
  usePerpsMidPrice: () => ({ mid: useContext(mockMidPrice) }),
}));
jest.mock('../../hooks/useEnableTradingWithDepositFallback', () => ({
  useEnsureTradingEnabled: () => mockEnsureTradingEnabled,
}));
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: mockContainer,
}));
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: mockContainer,
}));
jest.mock('../TradingGuardWrapper', () => ({
  TradingGuardWrapper: mockContainer,
}));
jest.mock('../TradingPanel/inputs/TradingFormInput', () => ({
  TradingFormInput: ({
    value,
    onChange,
    keypadShortcuts,
  }: {
    value: string;
    onChange: (text: string) => void;
    keypadShortcuts?: unknown[];
  }) => (
    <input
      aria-label="Partial amount"
      data-shortcut-count={keypadShortcuts?.length ?? 0}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
jest.mock('../PerpsSlider', () => ({ PerpsSlider: () => null }));

function modalAtMid(
  mid: string,
  {
    positionSize = '1',
    orders = [],
    locale = 'en',
  }: {
    positionSize?: string;
    orders?: IPerpsFrontendOrder[];
    locale?: 'en' | 'de';
  } = {},
) {
  const messages: Record<string, string> =
    locale === 'de' ? deMessages : enMessages;
  return (
    <IntlProvider locale={locale} messages={messages}>
      <mockMidPrice.Provider value={mid}>
        <mockPositionSize.Provider value={positionSize}>
          <mockOpenOrders.Provider value={orders}>
            <SetTpslModal />
          </mockOpenOrders.Provider>
        </mockPositionSize.Provider>
      </mockMidPrice.Provider>
    </IntlProvider>
  );
}

describe('position TP/SL confirmation', () => {
  beforeEach(() => {
    mockRoute.tradingUiMode = undefined;
    mockSetPositionTpsl.mockClear();
    jest.mocked(Toast.error).mockClear();
  });

  it('cannot edit the incoming same-coin position after metadata resolves for the outgoing row', async () => {
    const { useHyperliquidActions } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
    const { ProviderJotaiContextHyperliquid } =
      await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms');
    const store = createStore();
    const { result } = renderHook(useHyperliquidActions, {
      wrapper: ({ children }: PropsWithChildren) => (
        <ProviderJotaiContextHyperliquid store={store}>
          {children}
        </ProviderJotaiContextHyperliquid>
      ),
    });
    const metadata = Promise.withResolvers<{ assetId: number }>();
    mockGetSymbolMeta.mockReturnValueOnce(metadata.promise);
    const originalRoute = mockRoute;
    const row = { coin: 'ETH', szi: '1', entryPx: '1830' } as Parameters<
      typeof result.current.current.showSetPositionTpslUI
    >[0]['position'];
    const navigation = {
      pushModal: (
        _route: unknown,
        { params }: { params: typeof mockRoute },
      ) => {
        mockRoute = params;
      },
    };
    try {
      const pending = result.current.current.showSetPositionTpslUI({
        position: row,
        expectedAccountAddress: mockAccountAddress,
        isMobile: true,
        onShowDialog: jest.fn(),
        navigation: navigation as unknown as Parameters<
          typeof result.current.current.showSetPositionTpslUI
        >[0]['navigation'],
      });
      mockActiveOwner = '0x2222222222222222222222222222222222222222';
      metadata.resolve({ assetId: 1 });
      await pending;
      expect(mockRoute).toMatchObject({
        coin: 'ETH',
        expectedAccountAddress: mockAccountAddress,
      });
      render(modalAtMid('1830'));
      const preset = screen.queryByRole('button', { name: '+10%' });
      if (preset) {
        fireEvent.click(preset);
        await act(async () =>
          fireEvent.click(
            screen.getByRole('button', { name: 'Confirm Order' }),
          ),
        );
      }
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      expect(screen.queryByPlaceholderText('TP Price')).toBeNull();
    } finally {
      mockActiveOwner = mockAccountAddress;
      mockRoute = originalRoute;
    }
  });

  it('keeps fractional keypad edits until submission and caps the partial size', async () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      render(modalAtMid('1830', { positionSize: '20' }));
      fireEvent.click(screen.getByRole('button', { name: '+10%' }));
      fireEvent.click(screen.getByRole('checkbox'));
      const amount = screen.getByLabelText<HTMLInputElement>('Partial amount');
      expect(amount.dataset.shortcutCount).toBe('0');
      fireEvent.change(amount, { target: { value: '21' } });
      expect(amount.value).toBe('20');
      fireEvent.change(amount, { target: { value: '' } });
      for (const digit of '1.50') {
        fireEvent.change(amount, { target: { value: amount.value + digit } });
      }
      expect(amount.value).toBe('1.50');
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      await waitFor(() =>
        expect(mockSetPositionTpsl).toHaveBeenCalledWith(
          expect.objectContaining({ positionSize: '1.5' }),
        ),
      );
    } finally {
      native.restore();
    }
  });

  it('keeps the partial amount shortcuts in simple mode', () => {
    mockRoute.tradingUiMode = 'simple';
    render(modalAtMid('1830'));
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByLabelText('Partial amount').dataset.shortcutCount).toBe(
      '3',
    );
  });

  it('drops a TP/SL confirmation started before the native app backgrounded', async () => {
    const native = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      render(modalAtMid('1830'));
      fireEvent.click(screen.getByRole('button', { name: '+10%' }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
        beginPerpsPositionSession();
      });
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    } finally {
      platformEnv.isNative = native;
    }
  });

  it('blocks a pending TP/SL confirmation as soon as dialog dismissal starts', async () => {
    const enabling = Promise.withResolvers<void>();
    mockEnsureTradingEnabled.mockReturnValueOnce(enabling.promise);
    showSetTpslDialog({
      ...mockRoute,
      intl: createIntl({ locale: 'en', messages: enMessages }),
    });
    const { renderContent, onCloseStart } = mockDialog;
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <mockMidPrice.Provider value="1830">
          {renderContent}
        </mockMidPrice.Provider>
      </IntlProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '+10%' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    onCloseStart?.();
    await act(async () => enabling.resolve());
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it.each(['beforeRemove', 'transitionStart'])(
    'drops a pending routed TP/SL confirmation on %s before unmount',
    async (event) => {
      const enabling = Promise.withResolvers<void>();
      mockEnsureTradingEnabled.mockReturnValueOnce(enabling.promise);
      const view = render(modalAtMid('1830'));
      fireEvent.click(screen.getByRole('button', { name: '+10%' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      mockRouteEvents.get(event)?.({
        defaultPrevented: false,
        data: { closing: true },
      });
      await act(async () => enabling.resolve());
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      expect(Toast.error).toHaveBeenCalledTimes(1);
      view.unmount();
      expect(mockRouteEvents.size).toBe(0);
    },
  );

  it('keeps routed TP/SL eligible after cancelled navigation', async () => {
    render(modalAtMid('1830'));
    const event = { defaultPrevented: false };
    mockRouteEvents.get('beforeRemove')?.(event);
    event.defaultPrevented = true;
    mockRouteEvents.get('transitionStart')?.({ data: { closing: true } });
    mockRouteEvents.get('gestureCancel')?.({});
    fireEvent.click(screen.getByRole('button', { name: '+10%' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    });
    expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
  });

  it('reports a confirmation interrupted while enabling trading and allows a fresh retry', async () => {
    const enabling = Promise.withResolvers<void>();
    mockEnsureTradingEnabled.mockReturnValueOnce(enabling.promise);
    const modal = (refreshing: boolean) => (
      <mockRefreshing.Provider value={refreshing}>
        {modalAtMid('1830')}
      </mockRefreshing.Provider>
    );
    const view = render(modal(false));
    fireEvent.click(screen.getByRole('button', { name: '+10%' }));
    const confirm = () => screen.getByRole('button', { name: 'Confirm Order' });
    fireEvent.click(confirm());
    view.rerender(modal(true));
    await act(async () => enabling.resolve());
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({
      title: enMessages['perp.position_tp_sl'],
      message: enMessages['perp.status_failed'],
    });
    view.rerender(modal(false));
    await act(async () => {
      fireEvent.click(confirm());
    });
    expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it('rechecks the mid when a confirmation is already pending', async () => {
    const { rerender } = render(modalAtMid('1830'));
    fireEvent.click(screen.getByRole('button', { name: '+10%' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    rerender(modalAtMid('1850'));

    await waitFor(() =>
      expect(Toast.error).toHaveBeenCalledWith({
        title: 'TP trigger price must be above the mid price',
      }),
    );
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
  });

  it.each([
    { positionSize: '1', mid: '1820', trigger: '1825', direction: 'below' },
    { positionSize: '-1', mid: '1840', trigger: '1835', direction: 'above' },
  ])(
    'explains negative TP P&L inline without blocking position $positionSize',
    async ({ positionSize, mid, trigger, direction }) => {
      render(modalAtMid(mid, { positionSize }));
      const input = screen.getByPlaceholderText('TP Price');
      fireEvent.change(input, { target: { value: trigger } });
      const hint = `The trigger price is ${direction} the entry price. Closing the position is still expected to result in a loss.`;
      expect(screen.getByText('-$5.00')).toBeTruthy();
      expect(screen.getByText(hint)).toBeTruthy();
      const confirm = screen.getByRole('button', { name: 'Confirm Order' });
      expect(confirm.hasAttribute('disabled')).toBe(false);
      fireEvent.click(confirm);
      await waitFor(() => expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1));
      expect(mockSetPositionTpsl).toHaveBeenCalledWith(
        expect.objectContaining({
          isBuy: positionSize === '1',
          tpTriggerPx: trigger,
          slTriggerPx: undefined,
        }),
      );
      fireEvent.change(input, { target: { value: '1830' } });
      expect(screen.queryByText(hint, { exact: false })).toBeNull();
    },
  );

  it.each([
    { positionSize: '1', mid: '1820', trigger: '1835' },
    { positionSize: '-1', mid: '1840', trigger: '1825' },
    { positionSize: '1', mid: '1820', trigger: '1830' },
    { positionSize: '-1', mid: '1840', trigger: '1830' },
    { positionSize: '1', mid: '1820', trigger: '1815' },
    { positionSize: '-1', mid: '1840', trigger: '1845' },
    { positionSize: '1', mid: '1820', trigger: '' },
    { positionSize: '-1', mid: '1840', trigger: '' },
  ])(
    'omits the loss hint for profitable, break-even, invalid or empty TP $trigger on position $positionSize',
    ({ positionSize, mid, trigger }) => {
      render(modalAtMid(mid, { positionSize }));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: trigger },
      });
      expect(
        screen.queryByText(
          /Closing the position is still expected to result in a loss/,
        ),
      ).toBeNull();
    },
  );

  it.each(['long', 'short'] as const)(
    'shows the inline loss hint in the compact input layout for %s',
    (side) => {
      const messages: Record<string, string> = enMessages;
      render(
        <IntlProvider locale="en" messages={messages}>
          <TpslInput
            price="1830"
            side={side}
            szDecimals={4}
            tpsl={{ tpPrice: side === 'long' ? '1825' : '1835', slPrice: '' }}
            onChange={jest.fn()}
            amount="1"
            ifOnDialog
            isMobile
          />
        </IntlProvider>,
      );
      const direction = side === 'long' ? 'below' : 'above';
      expect(screen.getByText('-$5.00')).toBeTruthy();
      expect(
        screen.getByText(
          `The trigger price is ${direction} the entry price. Closing the position is still expected to result in a loss.`,
        ),
      ).toBeTruthy();
    },
  );

  const tpOrder: IPerpsFrontendOrder = {
    coin: 'ETH',
    side: 'A',
    limitPx: '1850',
    sz: '0',
    origSz: '0',
    oid: 1,
    cloid: null,
    timestamp: 1,
    orderType: 'Take Profit Market',
    isTrigger: true,
    triggerCondition: 'Price above 1850',
    triggerPx: '1850',
    isPositionTpsl: true,
    reduceOnly: true,
    children: [],
    tif: 'Gtc',
  };

  it.each([
    { mode: 'simple', height: '32px', minWidth: '68px' },
    { mode: 'pro', height: '24px', minWidth: '56px' },
  ] as const)(
    'sizes the cancel button for $mode mode',
    ({ mode, height, minWidth }) => {
      mockRoute.tradingUiMode = mode;
      render(modalAtMid('1830', { orders: [tpOrder] }));
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      expect(cancel.style.height).toBe(height);
      expect(cancel.style.minWidth).toBe(minWidth);
    },
  );

  it.each([
    { mode: 'simple', profit: '+$10.00', loss: '-$17.50' },
    { mode: 'pro', profit: '$40.00', loss: '-$60.00' },
  ] as const)(
    'estimates existing partial market TP and limit SL in $mode mode',
    ({ mode, profit, loss }) => {
      mockRoute.tradingUiMode = mode;
      const partial = { ...tpOrder, origSz: '1', sz: '0.5' };
      render(
        modalAtMid('1830', {
          positionSize: '2',
          orders: [
            partial,
            {
              ...partial,
              oid: 2,
              orderType: 'Stop Limit',
              triggerCondition: 'Price below 1800',
              triggerPx: '1800',
              limitPx: '1795',
            },
          ],
        }),
      );
      expect(screen.getByText(profit)).toBeTruthy();
      expect(screen.getByText(loss)).toBeTruthy();
    },
  );

  it('keeps Cancel available when a simple order has no reliable estimate', () => {
    mockRoute.tradingUiMode = 'simple';
    render(modalAtMid('1830', { positionSize: '-1', orders: [tpOrder] }));
    expect(screen.getByText('1850')).toBeTruthy();
    expect(screen.queryByText('-$20.00')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('keeps the same position visible but blocks submit and cancel during a refresh', async () => {
    const modal = (refreshing: boolean) => (
      <mockRefreshing.Provider value={refreshing}>
        {modalAtMid('1830', { orders: [tpOrder] })}
      </mockRefreshing.Provider>
    );
    mockCancel.mockClear();
    const view = render(modal(false));
    const cancel = () => screen.getByRole('button', { name: 'Cancel' });
    const confirm = () => screen.getByRole('button', { name: 'Confirm Order' });
    fireEvent.click(screen.getByRole('button', { name: '-10%' }));
    expect(confirm().hasAttribute('disabled')).toBe(false);
    view.rerender(modal(true));
    expect(cancel().hasAttribute('disabled')).toBe(true);
    expect(confirm().hasAttribute('disabled')).toBe(true);
    fireEvent.click(cancel());
    fireEvent.click(confirm());
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    expect(mockCancel).not.toHaveBeenCalled();
    view.rerender(modal(false));
    expect(confirm().hasAttribute('disabled')).toBe(false);
    const metadata = Promise.withResolvers<{ assetId: number }>();
    mockGetOrderSigner.mockReturnValue({ accountId: 'wallet', mode: 'agent' });
    mockGetSymbolMeta.mockReturnValueOnce(metadata.promise);
    await act(async () => {
      fireEvent.click(cancel());
    });
    view.rerender(modal(true));
    await act(async () => metadata.resolve({ assetId: 1 }));
    expect(mockCancel).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({
      title: enMessages.perp_simple_failed_cancel_order__msg,
    });
    try {
      mockActiveOwner = '0x2222222222222222222222222222222222222222';
      view.rerender(modal(true));
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Confirm Order' }),
      ).toBeNull();
    } finally {
      mockActiveOwner = mockAccountAddress;
    }
  });

  it('dismisses TP/SL when the wallet selection changes before the live owner updates', () => {
    const modal = (matched: boolean) => (
      <mockSelectionMatched.Provider value={matched}>
        <mockRefreshing.Provider value>
          {modalAtMid('1830', { orders: [tpOrder] })}
        </mockRefreshing.Provider>
      </mockSelectionMatched.Provider>
    );
    const view = render(modal(true));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    view.rerender(modal(false));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm Order' })).toBeNull();
  });

  it('drops a routed TP cancellation when the page is removed during metadata lookup', async () => {
    const metadata = Promise.withResolvers<{ assetId: number }>();
    mockGetSymbolMeta.mockReturnValueOnce(metadata.promise);
    mockGetOrderSigner.mockReturnValue({ accountId: 'wallet', mode: 'agent' });
    mockCancel.mockClear();
    render(modalAtMid('1830', { orders: [tpOrder] }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    mockRouteEvents.get('beforeRemove')?.({ defaultPrevented: false });
    await act(async () => metadata.resolve({ assetId: 1 }));
    expect(mockCancel).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(1);
  });

  it('keeps the TP cancellation signer while looking up market metadata', async () => {
    const signer = { accountId: 'wallet', mode: 'agent' };
    mockGetOrderSigner.mockReturnValue(signer);
    mockGetSymbolMeta.mockImplementationOnce(async () => {
      mockGetOrderSigner.mockReturnValue({ ...signer, mode: 'main' });
      return { assetId: 1 };
    });
    render(modalAtMid('1830', { orders: [tpOrder] }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    });
    expect(mockCancel).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedAccountAddress: mockAccountAddress,
        expectedSigner: signer,
        orders: [{ assetId: 1, oid: 1 }],
      }),
    );
  });

  it.each([
    { positionSize: '1', kind: 'tp', triggerPx: '1850', relation: 'above' },
    { positionSize: '1', kind: 'sl', triggerPx: '1800', relation: 'below' },
    { positionSize: '-1', kind: 'tp', triggerPx: '1800', relation: 'below' },
    { positionSize: '-1', kind: 'sl', triggerPx: '1850', relation: 'above' },
  ])(
    'keeps the existing $kind trigger direction when position $positionSize flips before orders update',
    ({ positionSize, kind, triggerPx, relation }) => {
      const order: IPerpsFrontendOrder = {
        coin: 'ETH',
        side: positionSize === '1' ? 'A' : 'B',
        limitPx: triggerPx,
        sz: '0',
        origSz: '0',
        oid: 1,
        cloid: null,
        timestamp: 1,
        orderType: kind === 'tp' ? 'Take Profit Market' : 'Stop Market',
        isTrigger: true,
        triggerCondition: `Price ${relation} ${triggerPx}`,
        triggerPx,
        isPositionTpsl: true,
        reduceOnly: true,
        children: [],
        tif: 'Gtc',
      };
      const { rerender } = render(
        modalAtMid('1830', { positionSize, orders: [order] }),
      );
      expect(screen.getByText(`Price ${relation}`)).toBeTruthy();

      const flippedSize = positionSize === '1' ? '-1' : '1';
      rerender(
        modalAtMid('1830', { positionSize: flippedSize, orders: [order] }),
      );
      expect(screen.getByText(`Price ${relation}`)).toBeTruthy();
      expect(screen.getByText(triggerPx)).toBeTruthy();

      const replacement: IPerpsFrontendOrder = {
        ...order,
        oid: 2,
        side: order.side === 'A' ? 'B' : 'A',
        triggerCondition: '',
        triggerPx: relation === 'above' ? '1790' : '1860',
      };
      rerender(
        modalAtMid('1830', {
          positionSize: flippedSize,
          orders: [replacement],
        }),
      );
      expect(
        screen.getByText(`Price ${relation === 'above' ? 'below' : 'above'}`),
      ).toBeTruthy();
      expect(screen.getByText(replacement.triggerPx)).toBeTruthy();
      expect(screen.queryByText(triggerPx)).toBeNull();
    },
  );

  it.each([
    {
      positionSize: '1',
      preset: '-10%',
      mid: '1800',
      kind: 'SL',
      dir: 'unter',
    },
    {
      positionSize: '-1',
      preset: '+10%',
      mid: '1800',
      kind: 'TP',
      dir: 'unter',
    },
    { positionSize: '1', preset: '+10%', mid: '1850', kind: 'TP', dir: 'über' },
    {
      positionSize: '-1',
      preset: '-10%',
      mid: '1850',
      kind: 'SL',
      dir: 'über',
    },
  ])(
    'renders German $kind validation with $dir for position $positionSize',
    ({ positionSize, preset, mid, kind, dir }) => {
      render(modalAtMid(mid, { positionSize, locale: 'de' }));
      fireEvent.click(screen.getByRole('button', { name: preset }));
      expect(
        screen.getByText(
          // cspell:disable-next-line
          `Der ${kind}-Auslösepreis muss ${dir} dem Mittelpreis liegen`,
        ),
      ).toBeTruthy();
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['1850', 'TP trigger price must be above the mid price'],
    ['1801.9', 'SL trigger price must be below the mid price'],
  ])(
    'blocks submission when the mid moves to %s past a trigger',
    (mid, error) => {
      const { rerender } = render(modalAtMid('1830'));
      fireEvent.click(screen.getByRole('button', { name: '+10%' }));
      fireEvent.click(screen.getByRole('button', { name: '-10%' }));
      const confirm = screen.getByRole('button', { name: 'Confirm Order' });
      expect(confirm.hasAttribute('disabled')).toBe(false);

      rerender(modalAtMid(mid));
      expect(screen.getByText(error)).toBeTruthy();
      expect(confirm.hasAttribute('disabled')).toBe(true);
      fireEvent.click(confirm);
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      leg: 'TP',
      preset: '+10%',
      emptyField: 'SL Price',
      tpTriggerPx: '1838.3',
      slTriggerPx: undefined,
    },
    {
      leg: 'SL',
      preset: '-10%',
      emptyField: 'TP Price',
      tpTriggerPx: undefined,
      slTriggerPx: '1821.7',
    },
  ])(
    'submits only the $leg trigger',
    async ({ preset, emptyField, tpTriggerPx, slTriggerPx }) => {
      render(modalAtMid('1830'));
      const confirm = screen.getByRole('button', { name: 'Confirm Order' });
      expect(confirm.hasAttribute('disabled')).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: preset }));
      expect(
        screen.getByPlaceholderText<HTMLInputElement>(emptyField).value,
      ).toBe('');
      expect(confirm.hasAttribute('disabled')).toBe(false);
      fireEvent.click(confirm);
      await waitFor(() => expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1));
      expect(mockSetPositionTpsl).toHaveBeenCalledWith({
        assetId: 1,
        expectedAccountAddress: mockAccountAddress,
        isBuy: true,
        positionSize: '0',
        tpTriggerPx,
        slTriggerPx,
      });
    },
  );
});
