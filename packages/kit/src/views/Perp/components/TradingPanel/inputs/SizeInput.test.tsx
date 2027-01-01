/* eslint-disable import/first */

import { useState } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/react-native';
import BigNumber from 'bignumber.js';
import { withTiming } from 'react-native-reanimated';

import { Button, Dialog, YStack } from '@onekeyhq/components';
import type { IAutoSizeInputProps } from '@onekeyhq/components';
import type { IPerpsActiveAssetAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  TWAP_MIN_ORDER_NOTIONAL,
  isTwapTotalNotionalValid,
} from '@onekeyhq/shared/src/utils/hyperliquidTwapUtils';
import { validateSizeInput } from '@onekeyhq/shared/src/utils/perpsUtils';
import { EPerpsSizeInputMode } from '@onekeyhq/shared/types/hyperliquid';

import { PerpTestIDs } from '../../../testIDs';
import { PerpKeyboardAwareDialogContent } from '../../PerpKeyboardAwareDialogContent';

import { PriceInput } from './PriceInput';
import { type ISizeInputMinimumOrderAction, SizeInput } from './SizeInput';
import { getSizeKeypadShortcuts } from './sizeKeypadShortcuts';
import { TpslInput } from './TpslInput';
import { TradingFormInput } from './TradingFormInput';
import { TradingFormKeypad } from './TradingFormKeypad.native';
import { TradingIntegerInput } from './TradingIntegerInput';
import { TradingKeypadContext, createTradingKeypad } from './tradingKeypad';

import type { IntlShape } from 'react-intl';
import type {
  GestureResponderEvent,
  ScrollViewInstance,
  ViewProps,
} from 'react-native';

const mockSetTradingPreferences = jest.fn();
let mockWindowHeight = 800;
let mockNarrowScreen = true;
let mockRouteFocused = true;
let mockReducedMotion = false;
let mockSheetBodyHeight = 0;
let mockSizeInputUnit: 'usd' | 'token' | 'margin' = 'usd';

jest.mock('react-intl', () => {
  const intl = {
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      `${id}:${values?.amount ?? ''}`,
  };
  return { useIntl: () => intl };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getActiveAssetDataByCoin: async () => ({
        coin: 'ETH',
        user: '0x123',
        markPx: '100',
        maxTradeSzs: ['2', '2'],
      }),
      getSymbolMeta: async () => ({
        coin: 'ETH',
        assetId: 1,
        universe: { szDecimals: 4 },
      }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useConnectionStateAtom: () => [{ isConnected: true }],
  useHyperliquidActions: () => ({ current: {} }),
  usePerpsAllMidsAtom: () => [{ mids: { ETH: '100' } }],
}));
jest.mock('../../../hooks/useCoinOrderBookTop', () => ({
  useCoinOrderBookTop: () => ({}),
}));
jest.mock('../../../hooks/useEnableTradingWithDepositFallback', () => ({
  useEnsureTradingEnabled: () => jest.fn(),
}));
jest.mock('../../../hooks/usePerpsAccountScopedActivePositions', () => ({
  usePerpsAccountScopedActivePositions: () => [
    { position: { coin: 'ETH', szi: '1' } },
  ],
}));
jest.mock('../../../hooks/usePerpsCrossAvailableAfterMaintenance', () => ({
  usePerpsCrossAvailableAfterMaintenance: () => undefined,
}));
jest.mock('../../TradingGuardWrapper', () => ({
  TradingGuardWrapper: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0x123' }],
  usePerpsTradingPreferencesAtom: () => [
    { sizeInputUnit: mockSizeInputUnit },
    mockSetTradingPreferences,
  ],
}));

jest.mock('../selectors/SizeInputModeSelector', () => ({
  SizeInputModeSelector: () => null,
}));

jest.mock('./TradingFormKeypad', () =>
  jest.requireActual<typeof import('./TradingFormKeypad.native')>(
    './TradingFormKeypad.native',
  ),
);

// Exercise the device keypad even though Jest resolves .web.tsx first.
jest.mock('@onekeyhq/kit/src/components/AmountInput/KeypadInput', () =>
  jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AmountInput/KeypadInput')
  >('@onekeyhq/kit/src/components/AmountInput/KeypadInput.tsx'),
);

jest.mock('react-native', () => ({
  StyleSheet: {
    flatten: (style: unknown) => style,
    create: (styles: unknown) => styles,
  },
  View: 'View',
  useWindowDimensions: () => ({ height: mockWindowHeight }),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  LayoutAnimationConfig: 'View',
  Easing: { bezier: (...points: number[]) => points },
  runOnJS: (fn: unknown) => fn,
  useAnimatedStyle: (style: () => unknown) => style(),
  useReducedMotion: () => mockReducedMotion,
  useSharedValue: (value: number) =>
    jest.requireActual<typeof import('react')>('react').useRef({ value })
      .current,
  withTiming: jest.fn(
    (
      value: number,
      config?: { duration?: number },
      onEnd?: (finished: boolean) => void,
    ) => {
      if (onEnd && config?.duration) {
        setTimeout(() => onEnd(true), config.duration);
      } else {
        onEnd?.(true);
      }
      return value;
    },
  ),
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: 'View',
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: 'View',
}));
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocused,
}));
jest.mock('@onekeyhq/kit/src/utils/motionTokens', () => ({}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AmountKeypad/AmountKeypadPanel')
  >('@onekeyhq/kit/src/components/AmountKeypad/AmountKeypadPanel'),
  AmountKeypadKeys: 'View',
}));

jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/kit/src/hooks/useFixedColumnShadow', () => ({
  useFixedColumnShadow: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/components/FixedColumnShadowOverlay', () => ({}));
jest.mock('../../OrderInfoPanel/List/PerpTableScrollView', () => ({}));
jest.mock('../../OrderInfoPanel/Components/PerpDesktopEmptyState', () => ({}));
jest.mock('../../OrderInfoPanel/utils', () => ({}));
jest.mock('../../BatchedPerpRows', () => ({}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: jest.fn(),
    Form: 'View',
    FormField: 'View',
    Footer: ({ extraContent }: { extraContent?: ReactNode }) => (
      <YStack testID="page-footer">{extraContent}</YStack>
    ),
  },
  ButtonGroup: Object.assign(({ children }: PropsWithChildren) => children, {
    Item: 'View',
  }),
  DebugRenderTracker: 'View',
  Icon: 'View',
  Divider: 'View',
  Stack: 'View',
  ImperativeOverlayMountBody: 'View',
  ScrollView: 'ScrollView',
  useDialogSheetLayout: () => ({
    isSheet: true,
    maxHeight: 736,
    bodyHeight: mockSheetBodyHeight,
  }),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  useKeyboardHeight: () => 0,
  useMedia: () => ({ md: mockNarrowScreen, gtMd: !mockNarrowScreen }),
  getFontSize: () => 14,
  SegmentSlider: (props: { onChange: (percent: number) => void }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('View', { ...props, testID: 'size-slider' });
  },
  Button: 'Text',
  DashText: 'Text',
  NumberSizeableText: 'Text',
  Checkbox: 'View',
  ButtonPressHapticProvider: 'View',
  ImpactFeedbackStyle: { Light: 'light' },
  BRAND_FONT_NATIVE_FAMILY: { regular: 'Inter' },
  Input: 'TextInput',
  InputAddOnItem: ({ renderContent }: { renderContent: ReactNode }) => (
    <YStack testID="input-add-on">{renderContent}</YStack>
  ),
  getSharedInputStyles: () => ({}),
  AutoSizeInput: (props: IAutoSizeInputProps) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { editor, value, onFocus, onKeypadFocus } = props;
    return React.createElement('TextInput', {
      ...props,
      onFocus: (event: Parameters<NonNullable<typeof onFocus>>[0]) => {
        if (editor)
          editor.fieldRef.current =
            event.currentTarget as typeof editor.fieldRef.current;
        if (typeof event.currentTarget !== 'number')
          onKeypadFocus?.(event.currentTarget);
        onFocus?.(event);
      },
      onSelectionChange: ({
        nativeEvent,
      }: {
        nativeEvent: { selection: { start: number; end: number } };
      }) => editor?.onSelection({ value, ...nativeEvent.selection }),
    });
  },
  SizableText: 'Text',
  XStack: 'View',
  YStack: 'View',
}));

describe('SizeInput minimum order action', () => {
  beforeEach(() => {
    mockSizeInputUnit = 'usd';
  });

  it.each([
    ['usd', '$100.69'],
    ['token', '1.26 HYPE'],
    ['margin', '$5.04'],
  ] as const)(
    'fills a valid TWAP minimum from the %s shortcut',
    (inputMode, expectedLabel) => {
      mockSizeInputUnit = inputMode;
      const onChange = jest.fn<void, [string]>();
      const minimumOrderActionRef: {
        current: ISizeInputMinimumOrderAction | undefined;
      } = { current: undefined };

      render(
        <SizeInput
          value=""
          side="long"
          symbol="HYPE"
          onChange={onChange}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="79.905"
          sizeInputMode={EPerpsSizeInputMode.MANUAL}
          sliderPercent={0}
          leverage={20}
          minimumOrderNotional={TWAP_MIN_ORDER_NOTIONAL}
          minimumOrderActionRef={minimumOrderActionRef}
        />,
      );

      expect(minimumOrderActionRef.current?.amountLabel).toBe(expectedLabel);
      act(() => minimumOrderActionRef.current?.onPress());
      expect(onChange).toHaveBeenCalledWith('1.26');
      expect(
        isTwapTotalNotionalValid({
          size: onChange.mock.calls[0][0],
          price: '79.905',
          szDecimals: 2,
        }),
      ).toBe(true);
    },
  );

  it.each([
    ['usd', 'usd', '$10.50', '10.50', '0.00021'],
    ['token', 'token', '0.00021 BTC', '0.00021', '0.00021'],
    ['token', 'usd', '0.00021 BTC', '10.50', '0.00021'],
    ['usd', 'margin', '$10.50', '1.00', '0.0002'],
  ] as const)(
    'fills the BBO shortcut advertised in %s into the active %s field',
    (inputMode, activeMode, label, value, size) => {
      mockSizeInputUnit = inputMode;
      const onChange = jest.fn();
      const minimumOrderActionRef: {
        current: ISizeInputMinimumOrderAction | undefined;
      } = { current: undefined };
      const input = () => (
        <SizeInput
          testID="size"
          value=""
          side="long"
          symbol="BTC"
          onChange={onChange}
          onBboUsdAmountChange={jest.fn()}
          activeAsset={{ universe: { szDecimals: 5 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="50000"
          sizeInputMode={EPerpsSizeInputMode.MANUAL}
          sliderPercent={0}
          leverage={10}
          minimumOrderActionRef={minimumOrderActionRef}
        />
      );
      const view = render(input());
      const action = minimumOrderActionRef.current?.forPrice?.(
        new BigNumber(49_999),
      );
      expect(action?.amountLabel).toBe(label);
      expect(onChange).not.toHaveBeenCalled();
      mockSizeInputUnit = activeMode;
      view.rerender(input());
      act(() => action?.onPress());
      expect(view.getByTestId('size').props.value).toBe(value);
      expect(onChange).toHaveBeenCalledWith(size);
    },
  );

  it('clears a BBO draft after submission even when the reference side rounded to zero', () => {
    const onChange = jest.fn();
    const onBboUsdAmountChange = jest.fn();
    const input = (amount?: string) => (
      <SizeInput
        testID="size"
        value=""
        side="long"
        symbol="ETH"
        onChange={onChange}
        bboUsdAmount={amount}
        onBboUsdAmountChange={onBboUsdAmountChange}
        activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
        isAssetCtxReady
        referencePrice="1001"
        sizeInputMode={EPerpsSizeInputMode.MANUAL}
        sliderPercent={0}
        leverage={10}
      />
    );
    const view = render(input());
    fireEvent.changeText(view.getByTestId('size'), '10');
    expect(onChange).toHaveBeenCalledWith('');
    expect(onBboUsdAmountChange).toHaveBeenLastCalledWith('10');
    view.rerender(input('10'));
    expect(view.getByTestId('size').props.value).toBe('10');
    view.rerender(input());
    expect(view.getByTestId('size').props.value).toBe('');
  });

  it('switches a slider value to the precision-safe minimum manual value', () => {
    const onChange = jest.fn();
    const onRequestManualMode = jest.fn();
    const minimumOrderActionRef: {
      current: ISizeInputMinimumOrderAction | undefined;
    } = { current: undefined };

    render(
      <SizeInput
        value=""
        side="long"
        symbol="NVDA"
        onChange={onChange}
        activeAsset={
          {
            universe: { szDecimals: 1 },
          } as IPerpsActiveAssetAtom
        }
        isAssetCtxReady
        referencePrice="3.39"
        sizeInputMode={EPerpsSizeInputMode.SLIDER}
        sliderPercent={11}
        onRequestManualMode={onRequestManualMode}
        leverage={20}
        minimumOrderActionRef={minimumOrderActionRef}
      />,
    );

    expect(minimumOrderActionRef.current?.amountLabel).toBe('$10.17');

    act(() => minimumOrderActionRef.current?.onPress());

    expect(onRequestManualMode).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('3');
  });
});

function touch(timestamp: number, pageY = 100) {
  const point = { timestamp, pageX: 50, pageY };
  return {
    nativeEvent: { ...point, touches: [point] },
  } as unknown as GestureResponderEvent;
}

describe('Perps professional order keypad', () => {
  afterEach(() => {
    jest.useRealTimers();
    mockWindowHeight = 800;
    mockSheetBodyHeight = 0;
    mockRouteFocused = true;
    mockReducedMotion = false;
  });

  it('keeps the add-position TP field focused while the sheet fits the keypad', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      mockSheetBodyHeight = 650;
      const view = render(
        <PerpKeyboardAwareDialogContent>
          <TradingFormInput
            ifOnDialog
            testID="tp"
            value="10"
            label="TP"
            onChange={jest.fn()}
          />
        </PerpKeyboardAwareDialogContent>,
      );
      const body = view.root;
      fireEvent(body, 'layout', { nativeEvent: { layout: { height: 580 } } });
      expect(body.props.maxHeight).toBe(666);
      const input = view.getByTestId('tp');
      expect(
        within(view.getByTestId('input-add-on')).getByText('TP'),
      ).toBeTruthy();
      expect(input.props.textAlign).toBe('right');
      const blur = jest.fn();
      fireEvent(input, 'focus', { currentTarget: { blur } });
      // The dialog can resize before its content receives the new layout.
      mockSheetBodyHeight = 736;
      fireEvent(body, 'layout', { nativeEvent: { layout: { height: 600 } } });
      expect(body.props.maxHeight).toBe(666);
      fireEvent(body, 'layout', { nativeEvent: { layout: { height: 666 } } });
      fireEvent.press(input);
      expect(body.props.maxHeight).toBe(666);
      expect(view.getByTestId('tp')).toBe(input);
      expect(view.getByTestId('perp-trading-keypad').props.size).toBe(
        'default',
      );
      expect(blur).not.toHaveBeenCalled();
    } finally {
      native.restore();
    }
  });

  it('keeps the iOS TP/SL page keypad visible but inert between fields', () => {
    jest.useFakeTimers();
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', true);
    try {
      const change = jest.fn();
      const view = render(
        <PerpKeyboardAwareDialogContent inPage>
          <TpslInput
            ifOnDialog
            price="100"
            side="long"
            szDecimals={2}
            leverage={2}
            tpsl={{ tpPrice: '', slPrice: '' }}
            onChange={change}
          />
          <YStack testID="outside" />
        </PerpKeyboardAwareDialogContent>,
      );
      const [price, percent] = view.getAllByTestId(
        'perp-tpsl-input-with-done-input',
      );
      const outside = view.getByTestId('outside');
      const keys = 'perp-trading-keypad';
      const host = { currentTarget: { blur: jest.fn() } };
      fireEvent(price, 'focus', host);
      const oldKeys = view.getByTestId(keys);
      const queuedKey = oldKeys.props.onKeyPress as (key: string) => void;
      fireEvent(percent, 'touchStart', touch(1));
      fireEvent(price, 'blur');
      act(() => jest.advanceTimersByTime(67));
      expect(view.getByTestId(keys, { includeHiddenElements: true })).toBe(
        oldKeys,
      );
      expect(view.queryByTestId(keys)).toBeNull();
      act(() => queuedKey('1'));
      expect(change).not.toHaveBeenCalled();

      fireEvent(percent, 'focus', host);
      act(() => jest.advanceTimersByTime(100));
      fireEvent(view.getByTestId(keys), 'keyPress', '5');
      expect(change).toHaveBeenLastCalledWith({
        tpPrice: '102.5',
        slPrice: '',
      });
      fireEvent(percent, 'blur');
      fireEvent(price, 'focus', host);
      act(() => queuedKey('1'));
      expect(change).toHaveBeenCalledTimes(1);

      fireEvent(outside, 'touchStart', touch(2));
      fireEvent(price, 'blur');
      fireEvent(outside, 'touchEnd', touch(3));
      expect(
        view.queryByTestId(keys, { includeHiddenElements: true }),
      ).toBeNull();
      fireEvent(price, 'focus', host);
      fireEvent(price, 'blur');
      act(() => jest.advanceTimersByTime(100));
      expect(
        view.queryByTestId(keys, { includeHiddenElements: true }),
      ).toBeNull();
    } finally {
      ios.restore();
      native.restore();
    }
  });

  it('keeps the leverage keypad open through focus and scrolling until an outside tap ends', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      const blur = jest.fn();
      const view = render(
        <PerpKeyboardAwareDialogContent>
          <TradingIntegerInput testID="leverage" value="3" />
          <YStack testID="outside" />
        </PerpKeyboardAwareDialogContent>,
      );
      const input = view.getByTestId('leverage');
      const outside = view.getByTestId('outside');
      fireEvent(input, 'touchStart', touch(1));
      fireEvent(input, 'focus', { currentTarget: { blur } });
      fireEvent(input, 'touchEnd', touch(2));
      fireEvent.press(input);
      expect(blur).not.toHaveBeenCalled();
      expect(view.getByTestId('perp-trading-keypad')).toBeTruthy();
      fireEvent(outside, 'touchStart', touch(3));
      fireEvent(outside, 'scrollBeginDrag');
      fireEvent(outside, 'touchEnd', touch(4));
      expect(blur).not.toHaveBeenCalled();
      fireEvent(outside, 'touchStart', touch(5));
      fireEvent(outside, 'touchEnd', touch(6, 148));
      expect(blur).not.toHaveBeenCalled();
      fireEvent(outside, 'touchStart', touch(7));
      fireEvent(outside, 'touchCancel');
      fireEvent(outside, 'touchEnd', touch(8));
      expect(view.getByTestId('perp-trading-keypad')).toBeTruthy();
      fireEvent(outside, 'touchStart', touch(9));
      expect(blur).not.toHaveBeenCalled();
      fireEvent(outside, 'touchEnd', touch(10, 102));
      expect(blur).toHaveBeenCalledTimes(1);
      expect(view.queryByTestId('perp-trading-keypad')).toBeNull();
    } finally {
      native.restore();
    }
  });

  it.each([true, false])(
    'keeps full-size integer keys on short screens (inline=%s)',
    (inline) => {
      mockWindowHeight = 568;
      const keypad = createTradingKeypad({ current: null });
      const view = render(
        <TradingKeypadContext.Provider value={keypad}>
          <TradingIntegerInput testID="leverage" value="31" />
          <TradingFormKeypad inline={inline} keypad={keypad} />
        </TradingKeypadContext.Provider>,
      );
      fireEvent(view.getByTestId('leverage'), 'focus', {
        currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
      });
      expect(view.getByTestId('perp-trading-keypad').props).toMatchObject({
        size: 'default',
        showDecimal: false,
      });
    },
  );

  it('replaces the selected fraction with zero even when the prefix stays zero', () => {
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormInput
          isMobile
          testID="amount"
          label="Amount"
          value="0.5"
          onChange={onChange}
        />
      </TradingKeypadContext.Provider>,
    );
    const amount = view.getByTestId('amount');
    fireEvent(amount, 'focus', { currentTarget: { blur: jest.fn() } });
    fireEvent(amount, 'selectionChange', {
      nativeEvent: { selection: { start: 1, end: 1 } },
    });
    act(() => keypad.getField()?.onKeyPress('0'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent(amount, 'selectionChange', {
      nativeEvent: { selection: { start: 1, end: 3 } },
    });
    act(() => keypad.getField()?.onKeyPress('0'));
    expect(onChange).toHaveBeenCalledWith('0');
  });

  it('rejects old keypad and native callbacks after returning to the same field', () => {
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormInput
          isMobile
          testID="price"
          label="Price"
          value="12"
          onChange={onChange}
        />
        <TradingFormInput
          isMobile
          testID="size"
          label="Size"
          value="12"
          onChange={onChange}
        />
      </TradingKeypadContext.Provider>,
    );
    const price = view.getByTestId('price');
    const focus = { currentTarget: { blur: jest.fn() } };
    const firstInput: IAutoSizeInputProps['onExternalInput'] =
      price.props.onExternalInput;
    fireEvent(price, 'focus', focus);
    act(() => firstInput?.({ type: 'paste', text: '8' }));
    expect(onChange).toHaveBeenCalledWith('128');
    onChange.mockClear();
    const oldKeys = keypad.getField();
    const oldInput: IAutoSizeInputProps['onExternalInput'] =
      price.props.onExternalInput;
    expect(oldInput).toBeDefined();
    fireEvent(view.getByTestId('size'), 'focus', focus);
    fireEvent(price, 'blur');
    fireEvent(price, 'focus', focus);
    act(() => {
      firstInput?.({ type: 'paste', text: '8' });
      oldInput?.({ type: 'paste', text: '3' });
      oldInput?.({ type: 'key', key: '4' });
      oldKeys?.onKeyPress('5');
      oldKeys?.onClear();
    });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent(price, 'externalInput', { type: 'paste', text: '6' });
    expect(onChange).toHaveBeenCalledWith('126');
    const current = keypad.getField();
    fireEvent(price, 'focus', focus);
    act(() => current?.onKeyPress('7'));
    expect(onChange).toHaveBeenLastCalledWith('127');
  });

  it('applies consecutive keys before the controlled value rerenders', () => {
    const keypad = createTradingKeypad({ current: null });
    function AmountField() {
      const [amount, setAmount] = useState('1');
      return (
        <TradingFormInput
          isMobile
          testID="amount"
          label="Amount"
          value={amount}
          onChange={setAmount}
        />
      );
    }
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <AmountField />
      </TradingKeypadContext.Provider>,
    );
    const amount = view.getByTestId('amount');
    fireEvent(amount, 'focus', { currentTarget: { blur: jest.fn() } });
    act(() => {
      const field = keypad.getField();
      field?.onKeyPress('2');
      field?.onKeyPress('3');
    });
    expect(amount.props.value).toBe('123');
  });

  it.each([true, false])(
    'keeps the caret after a rejected key (explicit rejection=%s)',
    (explicitRejection) => {
      const keypad = createTradingKeypad({ current: null });
      function AmountField() {
        const [amount, setAmount] = useState('12.34');
        return (
          <TradingFormInput
            isMobile
            testID="amount"
            label="Amount"
            value={amount}
            onChange={(text) => {
              if (!validateSizeInput(text, 2)) {
                return explicitRejection ? false : undefined;
              }
              setAmount(text);
            }}
          />
        );
      }
      const view = render(
        <TradingKeypadContext.Provider value={keypad}>
          <AmountField />
        </TradingKeypadContext.Provider>,
      );
      const amount = view.getByTestId('amount');
      fireEvent(amount, 'focus', { currentTarget: { blur: jest.fn() } });
      fireEvent(amount, 'selectionChange', {
        nativeEvent: { selection: { start: 4, end: 4 } },
      });
      act(() => keypad.getField()?.onKeyPress('5'));
      expect(amount.props.value).toBe('12.34');
      expect(amount.props.autoSize).toBe(false);
      act(() => keypad.getField()?.onKeyPress('backspace'));
      expect(amount.props.value).toBe('12.4');
    },
  );

  it('edits the scale price at the caret and hands focus to the integer count', () => {
    const keypad = createTradingKeypad({ current: null });
    const countChanged = jest.fn();
    function ScaleFields() {
      const [price, setPrice] = useState('12.34');
      return (
        <TradingKeypadContext.Provider value={keypad}>
          <PriceInput
            isMobile
            value={price}
            onChange={setPrice}
            placeholder="Upper price"
          />
          <TradingFormInput
            isMobile
            testID="count"
            keyboardType="numeric"
            label="Count"
            value="5"
            onChange={countChanged}
          />
        </TradingKeypadContext.Provider>
      );
    }
    const view = render(<ScaleFields />);
    const price = view.getByPlaceholderText('Upper price');
    const count = view.getByTestId('count');
    expect(price.props.editor).toBeDefined();
    expect(price.props).toMatchObject({
      autoSize: false,
      animated: false,
      autoFocus: false,
    });
    const blur = jest.fn();
    fireEvent(price, 'focus', { currentTarget: { blur } });
    expect(keypad.getField()?.hasDecimal).toBe(true);
    fireEvent(price, 'selectionChange', {
      nativeEvent: { selection: { start: 1, end: 2 } },
    });
    act(() => keypad.getField()?.onKeyPress('9'));
    expect(price.props.value).toBe('19.34');
    act(() => keypad.getField()?.onKeyPress('8'));
    expect(price.props.value).toBe('198.34');
    act(() => keypad.getField()?.onKeyPress('7'));
    expect(price.props.value).toBe('198.34');
    act(() => keypad.getField()?.onKeyPress('backspace'));
    expect(price.props.value).toBe('19.34');
    act(() => keypad.getField()?.onClear());
    expect(price.props.value).toBe('');
    const oldField = keypad.getField();
    fireEvent(count, 'focus', { currentTarget: { blur } });
    fireEvent(price, 'blur');
    expect(keypad.getField()?.showDecimal).toBe(false);
    act(() => oldField?.onKeyPress('1'));
    expect(price.props.value).toBe('');
    act(() => keypad.getField()?.onKeyPress('.'));
    expect(countChanged).not.toHaveBeenCalled();
    act(() => keypad.getField()?.onKeyPress('0'));
    expect(countChanged).toHaveBeenCalledWith('50');
    act(() => {
      keypad.scrollProps.onTouchStart(touch(1));
      keypad.scrollProps.onScrollBeginDrag();
      keypad.scrollProps.onTouchEnd(touch(2));
    });
    expect(blur).not.toHaveBeenCalled();
    act(() => keypad.getField()?.onKeyPress('1'));
    expect(countChanged).toHaveBeenCalledWith('51');
  });

  it('limits position shortcuts to whole lots and delegates percentages to the slider', () => {
    const intl = { formatMessage: () => 'Min' } as unknown as IntlShape;
    const onAmountChange = jest.fn();
    const onPercent = jest.fn();
    const options = {
      intl,
      onAmountChange,
      onPercent,
      maxAmount: new BigNumber('0.00003'),
    };
    const shortcuts = getSizeKeypadShortcuts({ ...options, decimals: 5 });
    expect(shortcuts.map((item) => item.label)).toEqual(['Min', '50%', '100%']);
    const oneLot = getSizeKeypadShortcuts({
      ...options,
      decimals: 5,
      maxAmount: new BigNumber('0.00001'),
    });
    expect(oneLot.map((item) => item.disabled)).toEqual([false, true, false]);
    oneLot[1].onPress();
    expect(onPercent).not.toHaveBeenCalled();
    shortcuts[0].onPress();
    expect(onAmountChange).toHaveBeenCalledWith('0.00001');
    shortcuts[1].onPress();
    expect(onPercent).toHaveBeenCalledWith(50);
    shortcuts[2].onPress();
    expect(onPercent).toHaveBeenLastCalledWith(100);
    expect(
      getSizeKeypadShortcuts({ ...options, decimals: undefined }).every(
        (item) => item.disabled,
      ),
    ).toBe(true);
  });

  it('rounds margin presets down to cents without exceeding the available amount', () => {
    const intl = { formatMessage: () => 'Min' } as unknown as IntlShape;
    const onAmountChange = jest.fn();
    const options = { intl, onAmountChange, decimals: 2 };
    const shortcuts = getSizeKeypadShortcuts({
      ...options,
      maxAmount: new BigNumber('1.039'),
    });
    shortcuts.forEach((item) => item.onPress());
    expect(onAmountChange.mock.calls).toEqual([['0.01'], ['0.51'], ['1.03']]);
    expect(
      getSizeKeypadShortcuts({
        ...options,
        maxAmount: new BigNumber('0.009'),
      }).every((item) => item.disabled),
    ).toBe(true);
  });

  it.each([
    { platform: 'native', native: true, narrow: false, disabled: true },
    { platform: 'narrow web', native: false, narrow: true, disabled: true },
    { platform: 'wide web', native: false, narrow: false, disabled: false },
  ])(
    'updates Add Position confirmation on $platform as size changes',
    async ({ native: isNative, narrow, disabled }) => {
      const { default: AddPositionForm } = jest.requireActual<
        typeof import('../../OrderInfoPanel/AddPositionModal')
      >('../../OrderInfoPanel/AddPositionModal.tsx');
      const native = jest.replaceProperty(platformEnv, 'isNative', isNative);
      mockNarrowScreen = narrow;
      mockSizeInputUnit = 'usd';
      try {
        const view = render(
          <AddPositionForm
            coin="ETH"
            accountAddress="0x123"
            isBuy
            onClose={jest.fn()}
          />,
        );
        const confirm = () =>
          view.getByTestId(PerpTestIDs.AddPositionConfirmButton);
        const slider = view.getByTestId('size-slider');
        await waitFor(() => expect(slider.props.disabled).toBe(false));
        expect(confirm().props.disabled).toBe(disabled);
        if (isNative) {
          fireEvent(
            view.getByTestId(PerpTestIDs.AddPositionAmountInput),
            'focus',
            {
              currentTarget: { blur: jest.fn() },
            },
          );
          const keys = view.getByTestId('perp-trading-keypad');
          fireEvent(keys, 'keyPress', '0');
          expect(confirm().props.disabled).toBe(disabled);
          fireEvent(keys, 'keyPress', '2');
          expect(confirm().props.disabled).toBe(false);
          fireEvent(keys, 'clear');
          expect(confirm().props.disabled).toBe(disabled);
        }
        fireEvent(slider, 'change', 50);
        expect(confirm().props.disabled).toBe(false);
        fireEvent(slider, 'change', 0);
        expect(confirm().props.disabled).toBe(disabled);
      } finally {
        mockNarrowScreen = true;
        native.restore();
      }
    },
  );

  it('pins only the current dialog action above the keys while editing on a short screen', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    mockWindowHeight = 568;
    const submit = jest.fn<void, [string]>();
    const blur = jest.fn();
    function OrderDialog() {
      const [amount, setAmount] = useState('');
      const action = (
        <Button
          testID="confirm"
          disabled={!amount}
          onPress={() => submit(amount)}
        >
          Confirm
        </Button>
      );
      return (
        <PerpKeyboardAwareDialogContent keypadAction={action}>
          {(pinned) => (
            <YStack testID="form">
              <TradingFormInput
                testID="amount"
                label="Amount"
                value={amount}
                ifOnDialog
                onChange={setAmount}
                keypadShortcuts={[
                  { label: '50%', testID: 'half', onPress: jest.fn() },
                ]}
              />
              <TradingIntegerInput testID="leverage" value="3" />
              {!pinned ? action : null}
            </YStack>
          )}
        </PerpKeyboardAwareDialogContent>
      );
    }
    try {
      const view = render(<OrderDialog />);
      const form = within(view.getByTestId('form'));
      expect(form.getByTestId('confirm')).toBeTruthy();
      const input = view.getByTestId('amount');
      fireEvent(input, 'focus', { currentTarget: { blur } });
      expect(form.queryByTestId('confirm')).toBeNull();
      expect(view.getByTestId('confirm').props.disabled).toBe(true);
      expect(view.queryByTestId('half')).toBeNull();
      fireEvent(view.getByTestId('perp-trading-keypad'), 'keyPress', '7');
      expect(view.queryByTestId('perp-trading-keypad-done')).toBeNull();
      expect(view.getByTestId('amount')).toBe(input);
      expect(submit).not.toHaveBeenCalled();
      fireEvent.press(view.getByTestId('confirm'));
      expect(submit).toHaveBeenCalledWith('7');
      const other = view.getByTestId('leverage');
      fireEvent(other, 'focus', { currentTarget: { blur } });
      expect(view.getByTestId('perp-trading-keypad').props.showDecimal).toBe(
        false,
      );
      expect(form.queryByTestId('confirm')).toBeNull();
      fireEvent(other, 'touchStart', touch(1));
      fireEvent(other, 'touchEnd', touch(2));
      fireEvent(view.getByTestId('form'), 'touchStart', touch(3));
      fireEvent(view.getByTestId('form'), 'touchEnd', touch(4));
      expect(blur).toHaveBeenCalledTimes(1);
      expect(view.queryByTestId('perp-trading-keypad')).toBeNull();
      expect(form.getByTestId('confirm')).toBeTruthy();
      expect(input.props.value).toBe('7');
      expect(submit).toHaveBeenCalledTimes(1);
    } finally {
      native.restore();
    }
  });

  it('keeps the size shortcuts and Done on an inline keypad without a pinned action', async () => {
    mockSizeInputUnit = 'usd';
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const onPercent = jest.fn();
    const minimumOrderActionRef: {
      current: ISizeInputMinimumOrderAction | undefined;
    } = { current: undefined };
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} inline />
        <SizeInput
          testID="size"
          ifOnDialog
          onSliderPercentChange={onPercent}
          minimumOrderActionRef={minimumOrderActionRef}
          value=""
          side="long"
          symbol="HYPE"
          onChange={onChange}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="79.905"
          sizeInputMode={EPerpsSizeInputMode.MANUAL}
          sliderPercent={0}
          leverage={20}
        />
      </TradingKeypadContext.Provider>,
    );
    fireEvent(view.getByTestId('size'), 'focus', {
      currentTarget: { blur: jest.fn() },
    });
    expect(view.getByTestId('perp-trading-keypad').props.size).toBe('default');
    expect(view.queryByTestId('perp-trading-keypad-panel')).toBeNull();
    const minimum = view.getByTestId('perp-size-input-minimum-action');
    expect(minimum.props.size).toBe('large');
    expect(keypad.getField()?.shortcuts?.map((item) => item.label)).toEqual([
      minimum.props.children,
      '50%',
      '100%',
    ]);
    expect(view.queryByTestId('perp-trading-keypad-collapse')).toBeNull();
    fireEvent.press(view.getByText('50%'));
    expect(onPercent).toHaveBeenCalledWith(50);
    fireEvent.press(minimum);
    expect(onChange).toHaveBeenCalledWith('0.13');
    expect(view.queryByText('50%')).toBeNull();
    expect((await view.findByText('global.done:')).props.size).toBe('large');
    onChange.mockClear();
    act(() => minimumOrderActionRef.current?.onPress());
    expect(onChange).toHaveBeenCalledWith('0.13');
  });

  it('shows the minimum and two percentage buttons only on the active size field', () => {
    jest.useFakeTimers();
    mockSizeInputUnit = 'usd';
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const onSliderPercentChange = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        <SizeInput
          testID="size"
          isMobile
          value=""
          side="long"
          symbol="HYPE"
          onChange={onChange}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="79.905"
          sizeInputMode={EPerpsSizeInputMode.MANUAL}
          sliderPercent={0}
          onSliderPercentChange={onSliderPercentChange}
          leverage={20}
          minimumOrderNotional={TWAP_MIN_ORDER_NOTIONAL}
        />
        <TradingFormInput
          isMobile
          testID="price"
          label="Price"
          value=""
          onChange={jest.fn()}
        />
      </TradingKeypadContext.Provider>,
    );
    const reveal = jest.spyOn(keypad, 'reveal');
    fireEvent(view.getByTestId('size'), 'focus', {
      currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
    });
    const panel = view.getByTestId('perp-trading-keypad-panel');
    expect(withTiming).not.toHaveBeenCalled();
    fireEvent(panel, 'layout', { nativeEvent: { layout: { height: 320 } } });
    expect(withTiming).toHaveBeenCalledWith(1, {
      duration: 250,
      easing: [0.32, 0.72, 0, 1],
    });
    expect(reveal).toHaveBeenCalledWith(keypad.getActiveId(), 480);
    const minimum = view.getByTestId('perp-size-input-minimum-action');
    expect(minimum.props.children).toContain('dexmarket.custom_filters_min');
    expect(keypad.getField()?.shortcuts?.map((item) => item.label)).toEqual([
      minimum.props.children,
      '50%',
      '100%',
    ]);
    for (const percent of [50, 100]) {
      fireEvent.press(view.getByText(`${percent}%`));
      expect(onSliderPercentChange).toHaveBeenLastCalledWith(percent);
    }
    expect(onChange).not.toHaveBeenCalled();
    expect(view.queryByTestId('perp-is-keyboard-shown-btn')).toBeNull();
    fireEvent.press(minimum);
    expect(onChange).toHaveBeenCalledWith('1.26');
    fireEvent(view.getByTestId('price'), 'focus', {
      currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
    });
    expect(view.queryByTestId('perp-size-input-minimum-action')).toBeNull();
    expect(view.queryByText('25%')).toBeNull();
    expect(view.queryByTestId('perp-is-keyboard-shown-btn')).toBeNull();
    expect(view.getByTestId('perp-trading-keypad')).toBeTruthy();
    // Done takes the quick amounts' row, so the panel is as tall as before.
    // It answers a moment later, so a double tap can't press it.
    expect(
      view.getByTestId('perp-trading-keypad-done', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    expect(reveal).toHaveBeenCalledTimes(2);
    expect(reveal).toHaveBeenLastCalledWith(keypad.getActiveId(), 480);
    expect(withTiming).toHaveBeenCalledTimes(1);
    fireEvent(view.getByTestId('size'), 'focus', {
      currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
    });
    fireEvent(view.getByTestId('size'), 'touchStart', touch(1));
    act(() => {
      keypad.scrollProps.onTouchStart(touch(1));
      keypad.scrollProps.onTouchEnd(touch(2));
    });
    expect(view.getByTestId('perp-trading-keypad')).toBeTruthy();
    act(() => keypad.scrollProps.onTouchStart(touch(3)));
    expect(view.getByTestId('perp-trading-keypad')).toBeTruthy();
    act(() => keypad.scrollProps.onTouchEnd(touch(4)));
    expect(keypad.getField()).toBeUndefined();
    act(() => jest.advanceTimersByTime(300));
    expect(view.queryByTestId('perp-trading-keypad')).toBeNull();
  });

  it('switches from shortcuts to Done on input, restores them on clear and dismisses without changing the size', async () => {
    jest.useFakeTimers();
    mockSizeInputUnit = 'token';
    const keypad = createTradingKeypad({ current: null });
    const blur = jest.fn();
    function OrderSize() {
      const [percent, setPercent] = useState(0);
      const [amount, setAmount] = useState('');
      return (
        <SizeInput
          testID="size"
          isMobile
          value={amount}
          side="long"
          symbol="HYPE"
          onChange={setAmount}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="79.905"
          sizeInputMode={
            percent ? EPerpsSizeInputMode.SLIDER : EPerpsSizeInputMode.MANUAL
          }
          sliderPercent={percent}
          onSliderPercentChange={setPercent}
          leverage={20}
        />
      );
    }
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <OrderSize />
        <TradingFormKeypad keypad={keypad} />
      </TradingKeypadContext.Provider>,
    );
    const input = view.getByTestId('size');
    fireEvent(input, 'focus', {
      currentTarget: { blur, measureInWindow: jest.fn() },
    });
    fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
      nativeEvent: { layout: { height: 364 } },
    });
    expect(view.getByText('50%').props.size).toBe('large');
    expect(view.queryByText('25%')).toBeNull();
    act(() => keypad.getField()?.onKeyPress('7'));
    expect(input.props.value).toBe('7');
    expect(view.queryByText('50%')).toBeNull();
    expect(await view.findByText('global.done:')).toBeTruthy();
    act(() => keypad.getField()?.onClear());
    expect(view.queryByText('global.done:')).toBeNull();
    fireEvent.press(view.getByText('100%'));
    expect(input.props.value).toBe('100%');
    fireEvent.press(await view.findByText('global.done:'));
    expect(blur).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(300));
    expect(view.queryByTestId('perp-trading-keypad')).toBeNull();
    expect(input.props.value).toBe('100%');
  });

  it('puts the page keypad down from a field that is still empty', () => {
    jest.useFakeTimers();
    mockSizeInputUnit = 'usd';
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const blur = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        <SizeInput
          testID="size"
          isMobile
          value=""
          side="long"
          symbol="HYPE"
          onChange={onChange}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice="79.905"
          sizeInputMode={EPerpsSizeInputMode.MANUAL}
          sliderPercent={0}
          onSliderPercentChange={onChange}
          leverage={20}
        />
        <TradingFormInput
          isMobile
          testID="price"
          label="Price"
          value=""
          onChange={onChange}
        />
      </TradingKeypadContext.Provider>,
    );
    // The size keeps its quick amounts and gets a button beside them; a price
    // has none, so Done is there from the start
    for (const [field, exit, other] of [
      ['size', 'perp-trading-keypad-collapse', 'perp-trading-keypad-done'],
      ['price', 'perp-trading-keypad-done', 'perp-trading-keypad-collapse'],
    ]) {
      blur.mockClear();
      fireEvent(view.getByTestId(field), 'focus', {
        currentTarget: { blur, measureInWindow: jest.fn() },
      });
      fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
        nativeEvent: { layout: { height: 364 } },
      });
      expect(view.queryByTestId(other)).toBeNull();
      fireEvent.press(view.getByTestId(exit));
      expect(blur).toHaveBeenCalledTimes(1);
      expect(keypad.getField()).toBeUndefined();
      act(() => jest.advanceTimersByTime(300));
      expect(view.queryByTestId('perp-trading-keypad-panel')).toBeNull();
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('slides the page keypad away with its last keys, which type nothing on the way', () => {
    jest.useFakeTimers();
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const form = () => (
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        <TradingFormInput
          isMobile
          testID="price"
          label="Price"
          value="42"
          onChange={onChange}
        />
      </TradingKeypadContext.Provider>
    );
    const view = render(form());
    const panel = () => view.queryByTestId('perp-trading-keypad-panel');
    const pressKey = () =>
      fireEvent(
        view.getByTestId('perp-trading-keypad', {
          includeHiddenElements: true,
        }),
        'keyPress',
        '1',
      );
    // Of a touch, VoiceOver and TalkBack
    const expectKeysInReach = (inReach: boolean) => {
      const { props } = panel()?.children[0] as { props: ViewProps };
      expect([
        props.pointerEvents,
        props.accessibilityElementsHidden,
        props.importantForAccessibility,
      ]).toEqual(
        inReach
          ? ['auto', false, 'auto']
          : ['none', true, 'no-hide-descendants'],
      );
    };
    const raise = () => {
      fireEvent(view.getByTestId('price'), 'focus', {
        currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
      });
      fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
        nativeEvent: { layout: { height: 364 } },
      });
    };
    raise();
    expectKeysInReach(true);

    fireEvent.press(view.getByTestId('perp-trading-keypad-done'));
    expectKeysInReach(false);
    act(() => jest.advanceTimersByTime(50));
    expect(withTiming).toHaveBeenLastCalledWith(
      0,
      { duration: 200, easing: [0.32, 0.72, 0, 1] },
      expect.any(Function),
    );
    pressKey();
    expect(onChange).not.toHaveBeenCalled();

    // Back in the field before it is gone: it comes up again, and stays
    raise();
    expectKeysInReach(true);
    act(() => jest.advanceTimersByTime(1000));
    pressKey();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Another page over this one puts it down too
    mockRouteFocused = false;
    view.rerender(form());
    expectKeysInReach(false);
    act(() => jest.advanceTimersByTime(300));
    expect(keypad.getField()).toBeUndefined();
    expect(panel()).toBeNull();
  });

  it.each([false, true])(
    'takes a second tap on Done in place of what is under it (reduced motion: %s)',
    (reducedMotion) => {
      jest.useFakeTimers();
      mockReducedMotion = reducedMotion;
      const keypad = createTradingKeypad({ current: null });
      const view = render(
        <TradingKeypadContext.Provider value={keypad}>
          <TradingFormKeypad keypad={keypad} />
          <TradingFormInput
            isMobile
            testID="price"
            label="Price"
            value="42"
            onChange={jest.fn()}
          />
        </TradingKeypadContext.Provider>,
      );
      fireEvent(view.getByTestId('price'), 'focus', {
        currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
      });
      fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
        nativeEvent: { layout: { height: 364 } },
      });
      fireEvent.press(view.getByTestId('perp-trading-keypad-done'));

      // The keys are gone from Done's place long before this
      act(() => jest.advanceTimersByTime(299));
      const panel = view.getByTestId('perp-trading-keypad-panel');
      // Not moved with the keys, not let through, and a view of its own
      expect(panel.props.style).toEqual({
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
      });
      expect(panel.props.pointerEvents).toBeUndefined();
      expect(panel.props.collapsable).toBe(false);

      act(() => jest.advanceTimersByTime(1));
      expect(view.queryByTestId('perp-trading-keypad-panel')).toBeNull();
    },
  );

  it('goes once the slide of its latest closing is over, however late that is', () => {
    jest.useFakeTimers();
    const keypad = createTradingKeypad({ current: null });
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        <TradingFormInput
          isMobile
          testID="price"
          label="Price"
          value="42"
          onChange={jest.fn()}
        />
      </TradingKeypadContext.Provider>,
    );
    const panel = () => view.queryByTestId('perp-trading-keypad-panel');
    const raise = () => {
      fireEvent(view.getByTestId('price'), 'focus', {
        currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
      });
      fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
        nativeEvent: { layout: { height: 364 } },
      });
    };
    // Closes it, and returns what tells it that the slide has ended
    const close = () => {
      let endSlide: ((finished?: boolean) => void) | undefined;
      jest
        .mocked(withTiming)
        .mockImplementationOnce((value, _config, onEnd) => {
          endSlide = onEnd;
          return value;
        });
      fireEvent.press(view.getByTestId('perp-trading-keypad-done'));
      act(() => jest.advanceTimersByTime(50));
      return () => act(() => endSlide?.(true));
    };
    raise();
    const endFirst = close();
    act(() => jest.advanceTimersByTime(5000));
    expect(panel()).toBeTruthy();

    // Raised and closed again: the first slide's end comes too late to count
    raise();
    const endSecond = close();
    endFirst();
    act(() => jest.advanceTimersByTime(5000));
    expect(panel()).toBeTruthy();
    endSecond();
    act(() => jest.advanceTimersByTime(50));
    expect(panel()).toBeNull();
  });

  it('keeps the page keypad up while the focus moves to another field', () => {
    jest.useFakeTimers();
    const keypad = createTradingKeypad({ current: null });
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        {['price', 'trigger'].map((id) => (
          <TradingFormInput
            key={id}
            isMobile
            testID={id}
            label={id}
            value="42"
            onChange={jest.fn()}
          />
        ))}
      </TradingKeypadContext.Provider>,
    );
    const focus = (id: string) =>
      fireEvent(view.getByTestId(id), 'focus', {
        currentTarget: { blur: jest.fn(), measureInWindow: jest.fn() },
      });
    focus('price');
    fireEvent(view.getByTestId('perp-trading-keypad-panel'), 'layout', {
      nativeEvent: { layout: { height: 364 } },
    });
    const lowered = () =>
      jest.mocked(withTiming).mock.calls.some(([to]) => to === 0);

    // The device blurs one field before it focuses the next
    jest.mocked(withTiming).mockClear();
    fireEvent(view.getByTestId('price'), 'blur');
    expect(keypad.getField()).toBeUndefined();
    focus('trigger');
    act(() => jest.advanceTimersByTime(1000));
    expect(lowered()).toBe(false);
    expect(view.getByTestId('perp-trading-keypad-panel')).toBeTruthy();

    // With none to take over, it goes down
    fireEvent(view.getByTestId('trigger'), 'blur');
    act(() => jest.advanceTimersByTime(300));
    expect(lowered()).toBe(true);
    expect(view.queryByTestId('perp-trading-keypad-panel')).toBeNull();
  });

  it('replaces a percentage on the first manual key and respects disabled shortcuts', () => {
    mockSizeInputUnit = 'token';
    const keypad = createTradingKeypad({ current: null });
    const onChange = jest.fn();
    const onSliderPercentChange = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormKeypad keypad={keypad} />
        <SizeInput
          testID="size"
          isMobile
          value=""
          side="short"
          symbol="HYPE"
          onChange={onChange}
          activeAsset={{ universe: { szDecimals: 2 } } as IPerpsActiveAssetAtom}
          isAssetCtxReady
          referencePrice=""
          sizeInputMode={EPerpsSizeInputMode.SLIDER}
          sliderPercent={50}
          onSliderPercentChange={onSliderPercentChange}
          sliderDisabled
          leverage={20}
        />
      </TradingKeypadContext.Provider>,
    );
    const input = view.getByTestId('size');
    fireEvent(input, 'focus', { currentTarget: { blur: jest.fn() } });
    expect(input.props.value).toBe('50%');
    expect(view.getByText('global.done:')).toBeTruthy();
    expect(keypad.getField()?.shortcuts?.every((item) => item.disabled)).toBe(
      true,
    );
    act(() => keypad.getField()?.shortcuts?.[2].onPress());
    expect(onSliderPercentChange).not.toHaveBeenCalled();
    act(() => keypad.getField()?.onKeyPress('7'));
    expect(onChange).toHaveBeenLastCalledWith('7');
    act(() => keypad.getField()?.onKeyPress('backspace'));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('uses the localized selection for a trigger price and enforces price precision', () => {
    const previous = appLocale.intl.locale;
    try {
      appLocale.intl.locale = 'de';
      const keypad = createTradingKeypad({ current: null });
      const change = jest.fn();
      const view = render(
        <TradingKeypadContext.Provider value={keypad}>
          <TpslInput
            ifOnDialog
            price="100"
            side="long"
            szDecimals={2}
            leverage={2}
            tpsl={{ tpPrice: '112', slPrice: '' }}
            onChange={change}
          />
        </TradingKeypadContext.Provider>,
      );
      const [trigger, percent] = view.getAllByTestId(
        'perp-tpsl-input-with-done-input',
      );
      expect(percent.props.textAlign).toBe('right');
      fireEvent(trigger, 'focus', { currentTarget: { blur: jest.fn() } });
      fireEvent(trigger, 'selectionChange', {
        nativeEvent: { selection: { start: 1, end: 2 } },
      });
      fireEvent(trigger, 'externalInput', { type: 'paste', text: '0,123456' });
      expect(change).not.toHaveBeenCalled();
      fireEvent(trigger, 'externalInput', { type: 'paste', text: '0,5' });
      expect(change).toHaveBeenLastCalledWith({
        tpPrice: '10.52',
        slPrice: '',
      });
      act(() => keypad.getField()?.onKeyPress('8'));
      expect(change).toHaveBeenLastCalledWith({
        tpPrice: '10.582',
        slPrice: '',
      });
    } finally {
      appLocale.intl.locale = previous;
    }
  });

  it('keeps unscoped and disabled fields on their original keyboard', () => {
    const keypad = createTradingKeypad({ current: null });
    const props = {
      label: 'Price',
      value: '',
      onChange: jest.fn(),
      isMobile: true,
    };
    const view = render(
      <>
        <TradingFormInput testID="web" {...props} />
        <TradingKeypadContext.Provider value={keypad}>
          <TradingFormInput testID="disabled" disabled {...props} />
        </TradingKeypadContext.Provider>
      </>,
    );
    for (const id of ['web', 'disabled']) {
      expect(view.getByTestId(id).props.editor).toBeUndefined();
      expect(view.getByTestId(id).props.keyboardType).toBe('decimal-pad');
    }
  });

  it('reveals a dialog field after the viewport shrinks and ignores late measurements', () => {
    const scrollTo = jest.fn();
    const scroll = {
      getInnerViewRef: () => ({}),
      scrollTop: 20,
      scrollTo,
    } as unknown as ScrollViewInstance;
    const keypad = createTradingKeypad({ current: scroll });
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TradingFormInput
          ifOnDialog
          testID="amount"
          label="Amount"
          value=""
          onChange={jest.fn()}
        />
      </TradingKeypadContext.Provider>,
    );
    let measure: (x: number, y: number, w: number, h: number) => void =
      jest.fn();
    fireEvent(view.getByTestId('amount'), 'focus', {
      currentTarget: {
        blur: jest.fn(),
        measureLayout: (_node: unknown, callback: typeof measure) => {
          measure = callback;
        },
      },
    });
    const id = keypad.getActiveId() ?? '';
    keypad.revealInDialog(id, 340);
    measure(0, 250, 200, 32);
    expect(scrollTo).not.toHaveBeenCalled();
    keypad.revealInDialog(id, 180);
    measure(0, 250, 200, 32);
    expect(scrollTo).toHaveBeenCalledWith({ y: 114, animated: true });
    keypad.revealInDialog(id, 180);
    keypad.dismiss();
    measure(0, 280, 200, 32);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('places the page number keypad after the dialog actions', () => {
    const native = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      const { CommonTableListView } = jest.requireActual<
        typeof import('../../OrderInfoPanel/List/CommonTableListView')
      >('../../OrderInfoPanel/List/CommonTableListView');
      const list = render(
        <CommonTableListView
          isMobile
          disableListScroll
          columns={[]}
          data={[1, 2]}
          pageSize={1}
          currentListPage={1}
          renderRow={() => <YStack />}
        />,
      );
      fireEvent.press(list.getByTestId('perp-pagination-page-number'));
      const options = jest.mocked(Dialog.show).mock.calls.at(-1)?.[0];
      const dialog = render(<>{options?.renderContent}</>);
      fireEvent(dialog.getByTestId('perp-pagination-page-input'), 'focus', {
        currentTarget: { blur: jest.fn() },
      });
      const keys = dialog.getByTestId('perp-trading-keypad');
      expect(keys.props.showDecimal).toBe(false);
      expect(
        dialog
          .getByTestId('page-footer')
          .findByProps({ testID: 'perp-trading-keypad' }),
      ).toBeTruthy();
    } finally {
      native.restore();
    }
  });

  it('keeps Mid only in the limit input and switches to integer keys for pagination', () => {
    const keypad = createTradingKeypad({ current: null });
    const mid = jest.fn();
    const change = jest.fn();
    function PageField() {
      const [page, setPage] = useState('2');
      return (
        <TradingIntegerInput
          testID="page"
          value={page}
          maxLength={2}
          onChange={(text) => {
            change(text);
            setPage(text);
          }}
        />
      );
    }
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <PriceInput
          ifOnDialog
          placeholder="Limit"
          value="42"
          onChange={jest.fn()}
          onUseMidPrice={mid}
        />
        <PageField />
        <TradingFormKeypad inline keypad={keypad} />
      </TradingKeypadContext.Provider>,
    );
    const price = view.getByPlaceholderText('Limit');
    expect(price.props.editor).toBeDefined();
    expect(price.props).toMatchObject({
      autoSize: false,
      animated: false,
      autoFocus: false,
    });
    fireEvent(price, 'focus', { currentTarget: { blur: jest.fn() } });
    expect(view.getByTestId('perp-trading-keypad').props.size).toBe('default');
    expect(view.queryByTestId('perp-is-keyboard-shown-btn')).toBeNull();
    expect(view.queryByTestId('perp-keypad-mid')).toBeNull();
    expect(view.queryByTestId('perp-trading-keypad-done')).toBeNull();
    expect(keypad.getField()?.shortcuts).toBeUndefined();

    const page = view.getByTestId('page');
    fireEvent(page, 'focus', { currentTarget: { blur: jest.fn() } });
    expect(view.getByTestId('perp-trading-keypad').props.showDecimal).toBe(
      false,
    );
    expect(view.queryByTestId('perp-keypad-mid')).toBeNull();
    expect(view.queryByTestId('perp-is-keyboard-shown-btn')).toBeNull();
    act(() => keypad.getField()?.onKeyPress('1'));
    expect(change).toHaveBeenCalledWith('21');
    fireEvent(page, 'selectionChange', {
      nativeEvent: { selection: { start: 0, end: 2 } },
    });
    fireEvent(page, 'externalInput', { type: 'paste', text: '1.2' });
    fireEvent(page, 'externalInput', { type: 'paste', text: '123' });
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent(page, 'selectionChange', {
      nativeEvent: { selection: { start: 2, end: 2 } },
    });
    act(() => keypad.getField()?.onKeyPress('3'));
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent.press(view.getByText('Mid'));
    expect(mid).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(keypad.getField()).toBeUndefined();
  });

  it.each(['long', 'short'] as const)(
    'keeps TP positive and SL negative on the %s keypad',
    (side) => {
      const keypad = createTradingKeypad({ current: null });
      const change = jest.fn();
      const view = render(
        <TradingKeypadContext.Provider value={keypad}>
          <TpslInput
            ifOnDialog
            price="100"
            side={side}
            szDecimals={2}
            leverage={2}
            tpsl={{ tpPrice: '', slPrice: '' }}
            onChange={change}
          />
          <TradingFormKeypad inline keypad={keypad} />
        </TradingKeypadContext.Provider>,
      );
      const [, tp, , sl] = view.getAllByTestId(
        'perp-tpsl-input-with-done-input',
      );
      const tpPrice = side === 'long' ? '102.5' : '97.5';
      const slPrice = side === 'long' ? '97.5' : '102.5';
      fireEvent(tp, 'focus', { currentTarget: { blur: jest.fn() } });
      expect(keypad.getField()?.shortcuts).toBeUndefined();
      act(() => keypad.getField()?.onKeyPress('5'));
      expect(view.UNSAFE_getByProps({ name: 'PlusSmallOutline' })).toBeTruthy();
      expect(change).toHaveBeenLastCalledWith({ tpPrice, slPrice: '' });
      fireEvent(sl, 'focus', { currentTarget: { blur: jest.fn() } });
      expect(keypad.getField()?.shortcuts).toBeUndefined();
      act(() => keypad.getField()?.onKeyPress('5'));
      expect(
        view.UNSAFE_getByProps({ name: 'MinusSmallOutline' }),
      ).toBeTruthy();
      expect(change).toHaveBeenLastCalledWith({ tpPrice, slPrice });

      const pasteReturn = (input: typeof tp, text: string) => {
        fireEvent(input, 'focus', { currentTarget: { blur: jest.fn() } });
        fireEvent(input, 'selectionChange', {
          nativeEvent: {
            selection: { start: 0, end: input.props.value.length },
          },
        });
        fireEvent(input, 'externalInput', { type: 'paste', text });
      };
      pasteReturn(tp, '-10');
      pasteReturn(sl, '+10');
      expect(change).toHaveBeenCalledTimes(2);
      pasteReturn(tp, '+10');
      pasteReturn(sl, '-10');
      expect(tp.props.value).toBe('10');
      expect(sl.props.value).toBe('10');
      expect(change).toHaveBeenLastCalledWith({
        tpPrice: side === 'long' ? '105' : '95',
        slPrice: side === 'long' ? '95' : '105',
      });
      act(() => keypad.getField()?.onClear());
      expect(sl.props.value).toBe('');
      expect(
        view.UNSAFE_getByProps({ name: 'MinusSmallOutline' }),
      ).toBeTruthy();
    },
  );

  it('keeps manual trigger prices without mislabeling opposite returns', () => {
    const keypad = createTradingKeypad({ current: null });
    const change = jest.fn();
    const view = render(
      <TradingKeypadContext.Provider value={keypad}>
        <TpslInput
          ifOnDialog
          price="100"
          side="long"
          szDecimals={2}
          tpsl={{ tpPrice: '95', slPrice: '105' }}
          onChange={change}
        />
      </TradingKeypadContext.Provider>,
    );
    const [tpPrice, tp, slPrice, sl] = view.getAllByTestId(
      'perp-tpsl-input-with-done-input',
    );
    expect(tpPrice.props.value).toBe('95');
    expect(slPrice.props.value).toBe('105');
    expect(tp.props.value).toBe('');
    expect(sl.props.value).toBe('');
    expect(change).not.toHaveBeenCalled();
    fireEvent.press(view.getByTestId('perp-tp-roe-5'));
    fireEvent.press(view.getByTestId('perp-sl-roe-5'));
    expect(change).toHaveBeenLastCalledWith({ tpPrice: '105', slPrice: '95' });
  });
});
