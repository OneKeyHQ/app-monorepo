/** @jest-environment jsdom */
import { createContext, useContext } from 'react';
import type { PropsWithChildren } from 'react';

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

const mockAccountAddress = '0x1111111111111111111111111111111111111111';
let mockActiveOwner = mockAccountAddress;
let mockRoute = {
  coin: 'ETH',
  tradingUiMode: undefined as 'simple' | 'pro' | undefined,
  assetId: 1,
  szDecimals: 4,
  expectedAccountAddress: mockAccountAddress,
};
const mockGetSymbolMeta = jest.fn<Promise<{ assetId: number }>, []>();
const mockReferencePrice = jest.fn<Promise<string | undefined>, [string]>();
const mockMidPrice = createContext<string | undefined>('1830');
const mockPositionSize = createContext('1');
const mockOpenOrders = createContext<IPerpsFrontendOrder[]>([]);
const mockSetPositionTpsl = jest.fn();
const mockEnsureTradingEnabled = jest.fn();
const mockGetOrderSigner = jest.fn();
const mockCancel = jest.fn();
const mockShowDialog = jest.fn<
  { close: () => void },
  [{ renderContent: React.ReactElement; onCloseStart?: () => void }]
>();
const mockEvents = new EventTarget();
const mockPress = jest.fn((press: () => void) => press());
function mockStack(events: EventTarget) {
  return {
    isFocused: jest.fn(() => true),
    getParent: jest.fn(),
    addListener: (name: string, listener: EventListener) => {
      events.addEventListener(name, listener);
      return () => events.removeEventListener(name, listener);
    },
  };
}
const mockNavigation = { ...mockStack(mockEvents), goBack: jest.fn() };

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
    show: (props: Parameters<typeof mockShowDialog>[0]) =>
      mockShowDialog(props),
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
      onClick={() => onPress && mockPress(onPress)}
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
  default: {
    serviceHyperliquid: {
      getSymbolMeta: () => mockGetSymbolMeta(),
      getMarketOrderReferencePrice: (coin: string) => mockReferencePrice(coin),
    },
  },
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
  useIsPerpsAccountSelectionResolved: () => true,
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
jest.mock('../PerpsSlider', () => ({
  PerpsSlider: ({ onChange }: { onChange: (value: number) => void }) => (
    <button type="button" onClick={() => onChange(25)}>
      25% size
    </button>
  ),
}));

function modalAtMid(
  mid: string | undefined,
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
    mockReferencePrice.mockReset().mockResolvedValue(undefined);
    mockGetOrderSigner.mockReturnValue({ accountId: 'wallet', mode: 'main' });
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

  it('omits keypad shortcuts for partial amounts in simple mode', () => {
    mockRoute.tradingUiMode = 'simple';
    render(modalAtMid('1830'));
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByLabelText('Partial amount').dataset.shortcutCount).toBe(
      '0',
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

  it.each(['simple', 'pro'] as const)(
    'keeps the TP draft until the position mid is valid in %s mode',
    async (mode) => {
      mockRoute.tradingUiMode = mode;
      const { rerender } = render(modalAtMid(undefined));
      const input = screen.getByPlaceholderText<HTMLInputElement>('TP Price');
      fireEvent.change(input, { target: { value: '1840' } });
      const confirm = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Confirm Order',
      });
      await act(async () => {
        fireEvent.click(confirm);
      });
      expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
      expect(Toast.error).toHaveBeenCalledWith({ title: 'No price available' });
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      rerender(modalAtMid('1850'));
      expect(confirm.disabled).toBe(true);
      rerender(modalAtMid('1830'));
      expect(input.value).toBe('1840');
      expect(confirm.disabled).toBe(false);
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(confirm);
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
      expect(mockSetPositionTpsl).toHaveBeenCalledWith(
        expect.objectContaining({ assetId: 1, tpTriggerPx: '1840' }),
      );
    },
  );

  it.each(['simple', 'pro'] as const)(
    'checks the position quote when the live mid is missing in %s mode',
    async (mode) => {
      mockRoute.tradingUiMode = mode;
      mockReferencePrice
        .mockResolvedValueOnce('1850')
        .mockResolvedValueOnce('1830');
      render(modalAtMid(undefined));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      const submit = screen.getByRole('button', { name: 'Confirm Order' });
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue('1840')).toBeTruthy();
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
      expect(mockSetPositionTpsl).toHaveBeenCalledWith(
        expect.objectContaining({
          assetId: 1,
          tpTriggerPx: '1840',
          tradingUiMode: mode,
        }),
      );
    },
  );

  it.each(['live price', 'position', 'unmount', 'signer', 'account'])(
    'rechecks the %s after recovering a missing mid',
    async (change) => {
      const quote = Promise.withResolvers<string>();
      mockReferencePrice.mockReturnValueOnce(quote.promise);
      const { rerender, unmount } = render(modalAtMid(undefined));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      });
      expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
      if (change === 'unmount') unmount();
      else if (change === 'position') {
        rerender(modalAtMid(undefined, { positionSize: '0.5' }));
      } else if (change === 'signer' || change === 'account') {
        mockGetOrderSigner.mockReturnValue({
          accountId: change === 'account' ? 'another-wallet' : 'wallet',
          mode: change === 'signer' ? 'agent' : 'main',
        });
      } else rerender(modalAtMid('1850'));
      await act(async () => {
        quote.resolve('1830');
      });
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    },
  );

  it('resumes on the next stable mid after a brief recovery without resubmitting', async () => {
    const quote = Promise.withResolvers<string>();
    mockReferencePrice.mockReturnValueOnce(quote.promise);
    const { rerender } = render(modalAtMid(undefined));
    fireEvent.change(screen.getByPlaceholderText('TP Price'), {
      target: { value: '1840' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    });
    expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
    rerender(modalAtMid('1830'));
    rerender(modalAtMid(undefined));
    await act(async () => Promise.resolve());
    rerender(modalAtMid('1820'));
    await waitFor(() => expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1));
    expect(mockReferencePrice).toHaveBeenCalledTimes(1);
    await act(async () => {
      quote.resolve('1850');
    });
    expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
  });

  it('keeps the in-flight reference price when a live mid disappears again', async () => {
    const quote = Promise.withResolvers<string>();
    mockReferencePrice.mockReturnValueOnce(quote.promise);
    const { rerender } = render(modalAtMid(undefined));
    fireEvent.change(screen.getByPlaceholderText('TP Price'), {
      target: { value: '1840' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    });
    rerender(modalAtMid('1830'));
    rerender(modalAtMid(undefined));
    await act(async () => {
      quote.resolve('1820');
    });
    expect(mockReferencePrice).toHaveBeenCalledTimes(1);
    expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
  });

  it('keeps the original signer when a missing mid recovers during the trading check', async () => {
    const check = Promise.withResolvers<void>();
    mockEnsureTradingEnabled.mockReturnValueOnce(check.promise);
    const { rerender } = render(modalAtMid(undefined));
    fireEvent.change(screen.getByPlaceholderText('TP Price'), {
      target: { value: '1840' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    mockGetOrderSigner.mockReturnValue({ accountId: 'wallet', mode: 'agent' });
    rerender(modalAtMid('1830'));
    await act(async () => {
      check.resolve();
    });
    expect(mockReferencePrice).not.toHaveBeenCalled();
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('1840')).toBeTruthy();
    expect(Toast.error).toHaveBeenCalledWith({
      title: enMessages.active_trading_account_changed__msg,
    });
  });

  it('drops the pending quote as soon as dialog dismissal starts, before unmount', async () => {
    const quote = Promise.withResolvers<string>();
    mockReferencePrice.mockReturnValueOnce(quote.promise);
    mockShowDialog.mockReturnValueOnce({ close: jest.fn() });
    showSetTpslDialog({
      ...mockRoute,
      tradingUiMode: 'pro',
      presetTpsl: 'tp',
      presetTriggerPrice: '1840',
      intl: createIntl({ locale: 'en', messages: enMessages }),
    });
    const [{ renderContent, onCloseStart }] = mockShowDialog.mock.calls[0];
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <mockMidPrice.Provider value={undefined}>
          {renderContent}
        </mockMidPrice.Provider>
      </IntlProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    });
    expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
    await act(async () => {
      onCloseStart?.();
      quote.resolve('1830');
    });
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
  });

  it.each(['beforeRemove', 'transitionStart', 'blur'])(
    'handles %s when the live quote returns before page unmount',
    async (event) => {
      const quote = Promise.withResolvers<string>();
      mockReferencePrice.mockReturnValueOnce(quote.promise);
      mockRoute.tradingUiMode = 'simple';
      const { rerender } = render(modalAtMid(undefined));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      });
      expect(mockReferencePrice).toHaveBeenCalledTimes(1);
      await act(async () => {
        mockEvents.dispatchEvent(
          new MessageEvent(event, { data: { closing: true } }),
        );
        rerender(modalAtMid('1830'));
      });
      await act(async () => {
        quote.resolve('1830');
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(
        event === 'blur' ? 1 : 0,
      );
    },
  );

  it.each([
    ['TP Price', '1900', '0.5'],
    ['SL Price', '1840', '0.5'],
    ['Partial amount', '1840', '0.3'],
    ['slider', '1840', '0.25'],
    ['checkbox', '1840', '0'],
  ])(
    'requires a fresh confirmation only after editing %s while fetching a quote',
    async (field, tp, size) => {
      const quote = Promise.withResolvers<string>();
      mockReferencePrice
        .mockReturnValueOnce(quote.promise)
        .mockResolvedValueOnce('1830');
      render(modalAtMid(undefined));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.change(screen.getByLabelText('Partial amount'), {
        target: { value: '0.5' },
      });
      const submit = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Confirm Order',
      });
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockReferencePrice).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (field === 'checkbox') fireEvent.click(screen.getByRole('checkbox'));
        else if (field === 'slider')
          fireEvent.click(screen.getByRole('button', { name: '25% size' }));
        else if (field === 'Partial amount')
          fireEvent.change(screen.getByLabelText(field), {
            target: { value: size },
          });
        else
          fireEvent.change(screen.getByPlaceholderText(field), {
            target: { value: field === 'SL Price' ? '1780' : tp },
          });
      });
      expect(submit.disabled).toBe(false);
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(submit);
      });
      await act(async () => {
        quote.resolve('1830');
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
      expect(mockSetPositionTpsl).toHaveBeenCalledWith(
        expect.objectContaining({
          tpTriggerPx: tp,
          ...(field === 'SL Price' ? { slTriggerPx: '1780' } : {}),
          positionSize: size,
        }),
      );
    },
  );

  it.each(['close', 'edit'])(
    'ignores a deferred button callback after %s',
    async (action) => {
      render(modalAtMid('1830'));
      const input = screen.getByPlaceholderText('TP Price');
      fireEvent.change(input, { target: { value: '1840' } });
      const submit = screen.getByRole('button', { name: 'Confirm Order' });
      // Button schedules its default handler for the next turn.
      const tick = Promise.withResolvers<void>();
      mockPress.mockImplementationOnce((press) => {
        void tick.promise.then(press);
      });
      fireEvent.click(submit);
      if (action === 'edit')
        fireEvent.change(input, { target: { value: '1900' } });
      else mockEvents.dispatchEvent(new Event('beforeRemove'));
      await act(async () => {
        tick.resolve();
      });
      expect(mockSetPositionTpsl).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(
        action === 'edit' ? 1 : 0,
      );
    },
  );

  it.each(['cover', 'cancel gesture', 'reopen'])(
    'keeps the page usable after %s',
    async (action) => {
      const quote = Promise.withResolvers<string>();
      mockReferencePrice
        .mockReturnValueOnce(quote.promise)
        .mockResolvedValueOnce('1830');
      render(modalAtMid(undefined));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      const submit = screen.getByRole('button', { name: 'Confirm Order' });
      await act(async () => {
        fireEvent.click(submit);
      });
      mockNavigation.isFocused.mockReturnValueOnce(action !== 'cover');
      await act(async () => {
        mockEvents.dispatchEvent(
          new MessageEvent('transitionStart', { data: { closing: true } }),
        );
        if (action === 'cancel gesture')
          mockEvents.dispatchEvent(new Event('gestureCancel'));
        if (action === 'reopen')
          mockEvents.dispatchEvent(
            new MessageEvent('transitionStart', { data: { closing: false } }),
          );
        quote.resolve('1830');
      });
      if (action !== 'cover') {
        expect(mockSetPositionTpsl).not.toHaveBeenCalled();
        await act(async () => {
          fireEvent.click(submit);
        });
      }
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['dismiss', 'cancel gesture', 'cover'])(
    'handles an enclosing native modal transition without a page event: %s',
    async (action) => {
      const native = platformEnv.isNative;
      const outerEvents = new EventTarget();
      const outer = mockStack(outerEvents);
      const parent = mockStack(new EventTarget());
      parent.getParent.mockReturnValue(outer);
      mockNavigation.getParent.mockReturnValue(parent);
      platformEnv.isNative = true;
      try {
        const quote = Promise.withResolvers<string>();
        mockReferencePrice
          .mockReturnValueOnce(quote.promise)
          .mockResolvedValueOnce('1830');
        render(modalAtMid(undefined));
        fireEvent.click(screen.getByRole('button', { name: '+10%' }));
        const submit = screen.getByRole('button', { name: 'Confirm Order' });
        await act(async () => {
          fireEvent.click(submit);
        });
        expect(mockReferencePrice).toHaveBeenCalledTimes(1);
        // The TP/SL page is already behind a sibling in the modal.
        mockNavigation.isFocused.mockReturnValue(false);
        outer.isFocused.mockReturnValue(action !== 'cover');
        await act(async () => {
          outerEvents.dispatchEvent(
            new MessageEvent('transitionStart', { data: { closing: true } }),
          );
          if (action === 'cancel gesture')
            outerEvents.dispatchEvent(new Event('gestureCancel'));
          quote.resolve('1830');
        });
        expect(mockSetPositionTpsl).toHaveBeenCalledTimes(
          action === 'cover' ? 1 : 0,
        );
        if (action === 'cancel gesture') {
          mockNavigation.isFocused.mockReturnValue(true);
          await act(async () => {
            fireEvent.click(submit);
          });
          expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
        }
      } finally {
        platformEnv.isNative = native;
        mockNavigation.getParent.mockReset();
        mockNavigation.isFocused.mockReturnValue(true);
      }
    },
  );

  it.each([true, false])(
    'closes only once after dispatch when a back gesture is cancelled: %s',
    async (cancelled) => {
      const sent = Promise.withResolvers<void>();
      mockSetPositionTpsl.mockReturnValueOnce(sent.promise);
      mockNavigation.goBack.mockClear();
      render(modalAtMid('1830'));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
      await act(async () => {
        mockEvents.dispatchEvent(
          new MessageEvent('transitionStart', { data: { closing: true } }),
        );
        if (cancelled) mockEvents.dispatchEvent(new Event('gestureCancel'));
        sent.resolve();
      });
      expect(mockNavigation.goBack).toHaveBeenCalledTimes(cancelled ? 1 : 0);
    },
  );

  it.each(['cancel', 'covered', 'covered late', 'reject'])(
    'handles a receipt during a back gesture without resubmitting: %s',
    async (outcome) => {
      const sent = Promise.withResolvers<void>();
      mockSetPositionTpsl.mockReturnValueOnce(sent.promise);
      mockNavigation.goBack.mockClear();
      render(modalAtMid('1830'));
      fireEvent.click(screen.getByRole('button', { name: '+10%' }));
      const submit = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Confirm Order',
      });
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
      await act(async () => {
        mockEvents.dispatchEvent(
          new MessageEvent('transitionStart', { data: { closing: true } }),
        );
        if (outcome === 'covered late') {
          mockEvents.dispatchEvent(new Event('gestureCancel'));
          mockNavigation.isFocused.mockReturnValueOnce(false);
        }
        if (outcome === 'reject') sent.reject(new Error('Order rejected'));
        else sent.resolve();
      });
      expect(mockNavigation.goBack).not.toHaveBeenCalled();
      expect(submit.disabled).toBe(outcome !== 'reject');
      if (outcome !== 'covered late') {
        if (outcome === 'covered')
          mockNavigation.isFocused.mockReturnValueOnce(false);
        mockEvents.dispatchEvent(new Event('gestureCancel'));
      }
      if (outcome === 'covered' || outcome === 'covered late') {
        expect(mockNavigation.goBack).not.toHaveBeenCalled();
        mockEvents.dispatchEvent(new Event('focus'));
      }
      mockEvents.dispatchEvent(new Event('gestureCancel'));
      await act(async () => {
        fireEvent.click(submit);
      });
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(
        outcome === 'reject' ? 2 : 1,
      );
      expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    },
  );

  it('does not dispatch the previous draft after an edit during trading enablement', async () => {
    const check = Promise.withResolvers<void>();
    mockEnsureTradingEnabled.mockReturnValueOnce(check.promise);
    render(modalAtMid('1830'));
    const input = screen.getByPlaceholderText('TP Price');
    fireEvent.change(input, { target: { value: '1840' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
    await act(async () => {
      fireEvent.change(input, { target: { value: '1900' } });
      check.resolve();
    });
    expect(mockSetPositionTpsl).not.toHaveBeenCalled();
  });

  it('only sends one position order when confirmation repeats before the quote returns', async () => {
    const quote = Promise.withResolvers<string>();
    mockReferencePrice.mockReturnValue(quote.promise);
    render(modalAtMid(undefined));
    fireEvent.change(screen.getByPlaceholderText('TP Price'), {
      target: { value: '1840' },
    });
    const submit = screen.getByRole('button', { name: 'Confirm Order' });
    await act(async () => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    expect(mockReferencePrice).toHaveBeenCalledTimes(1);
    await act(async () => {
      quote.resolve('1830');
    });
    expect(mockSetPositionTpsl).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, '1830'])(
    'rechecks a lost mid during the trading check with quote %s',
    async (quote) => {
      mockReferencePrice.mockResolvedValueOnce(quote);
      const check = Promise.withResolvers<void>();
      mockEnsureTradingEnabled.mockReturnValueOnce(check.promise);
      const { rerender } = render(modalAtMid('1830'));
      fireEvent.change(screen.getByPlaceholderText('TP Price'), {
        target: { value: '1840' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Order' }));
      expect(mockEnsureTradingEnabled).toHaveReturnedWith(check.promise);
      rerender(modalAtMid(undefined));
      await act(async () => {
        check.resolve();
      });
      expect(mockReferencePrice).toHaveBeenCalledWith('ETH');
      expect(mockSetPositionTpsl).toHaveBeenCalledTimes(quote ? 1 : 0);
      expect(screen.getByDisplayValue('1840')).toBeTruthy();
    },
  );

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
    expect(mockReferencePrice).not.toHaveBeenCalled();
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
