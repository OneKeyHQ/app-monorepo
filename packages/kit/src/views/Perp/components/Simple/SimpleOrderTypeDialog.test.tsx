/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
// oxlint-disable-next-line no-restricted-imports -- Test creates isolated Jotai atoms for store fixtures.
import { Provider, atom, createStore, useAtomValue } from 'jotai';
import { createIntl } from 'react-intl';

import type {
  IAutoSizeInputProps,
  IDialogShowProps,
} from '@onekeyhq/components';
import { formatAmountInput } from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

const intl = createIntl({ locale: 'en', onError: () => {} });
let content: ReactNode;
let pressKey: (key: string) => void;
let keysHaveDecimal: boolean | undefined;
let keysSize: string | undefined;
let isTabletWindow = false;
let windowHeight = 874;
let inputProps: IAutoSizeInputProps | undefined;
const close = jest.fn();
const dialogInstance = {
  close,
  preventClose: jest.fn(),
  getForm: () => undefined,
  isExist: () => true,
};
const showDialog = jest.fn((props: IDialogShowProps) => {
  content = props.renderContent;
  return { close };
});
const Box = ({
  children,
  testID,
  onPress,
  disabled,
  'aria-hidden': hidden,
}: PropsWithChildren<{
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
  'aria-hidden'?: boolean;
}>) =>
  onPress ? (
    <button
      type="button"
      data-testid={testID}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ) : (
    <div data-testid={testID} aria-hidden={hidden}>
      {children}
    </div>
  );
const quotes = atom<Record<string, string>>({});
const store = createStore();
const mocks = {
  '../../PerpsProviderMirror': {
    PerpsProviderMirror: ({ children }: PropsWithChildren) => (
      <Provider store={store}>{children}</Provider>
    ),
  },
  '../../hooks/useTradingPrice': {
    useTradingPrice: ({ perpCoin }: { perpCoin: string }) => ({
      midPrice: useAtomValue(quotes)[perpCoin],
    }),
  },
  'react-intl': { useIntl: () => intl },
  'react-native': {
    useWindowDimensions: () => ({ width: 1133, height: windowHeight }),
  },
  '@onekeyhq/components': {
    useIsTabletWindow: () => isTabletWindow,
    Button: Box,
    AutoSizeInput: (props: IAutoSizeInputProps) => {
      inputProps = props;
      const { editor, value, onChangeText } = props;
      return (
        <input
          value={formatAmountInput(value)}
          onChange={(event) => {
            editor?.onSelection({ value, start: 0, end: value.length });
            editor?.applyPaste(value, event.currentTarget.value, {
              accept: (next) => onChangeText?.(next) !== false,
            });
          }}
          onSelect={({ currentTarget }) =>
            editor?.onSelection({
              value,
              start: currentTarget.selectionStart ?? 0,
              end: currentTarget.selectionEnd ?? 0,
            })
          }
        />
      );
    },
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    Dialog: {
      show: showDialog,
      Footer: ({
        cancelButtonProps,
        confirmButtonProps,
        onConfirm,
      }: IDialogShowProps) => (
        <>
          <Box testID={cancelButtonProps?.testID} onPress={close} />
          <Box
            testID={confirmButtonProps?.testID}
            disabled={confirmButtonProps?.disabled}
            onPress={() => onConfirm?.(dialogInstance)}
          />
        </>
      ),
    },
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true, isNativeAndroid: false },
  },
  '@onekeyhq/kit/src/components/AmountKeypad': {
    AmountKeypadKeys: ({
      onKeyPress,
      hasDecimal,
      size,
    }: {
      onKeyPress: (key: string) => void;
      hasDecimal?: boolean;
      size?: string;
    }) => {
      keysSize = size;
      pressKey = onKeyPress;
      keysHaveDecimal = hasDecimal;
      return null;
    },
  },
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { showSimpleOrderTypeDialog } = jest.requireActual<
  typeof import('./SimpleOrderTypeDialog')
>('./SimpleOrderTypeDialog');

it('keeps the actions pinned and discards the edited price when cancelled', () => {
  const props = {
    value: { type: 'limit' as const, price: '87' },
    side: 'long' as const,
    coin: 'BTC',
    szDecimals: 2,
    onConfirm: jest.fn(),
  };
  showSimpleOrderTypeDialog(props, intl);
  expect(showDialog).toHaveBeenLastCalledWith(
    expect.objectContaining({
      boundedSheetLayout: true,
      fixedHeaderFooterHeight: 'auto',
      sheetDragArea: 'header',
    }),
  );
  const view = render(<>{content}</>);
  act(() => pressKey('9'));
  expect(view.getByDisplayValue('9')).toBeTruthy();
  fireEvent.click(view.getByTestId('perps-simple-order-type-cancel'));
  expect(close).toHaveBeenCalled();
  expect(props.onConfirm).not.toHaveBeenCalled();
  view.unmount();
  showSimpleOrderTypeDialog(props, intl);
  expect(render(<>{content}</>).getByDisplayValue('87')).toBeTruthy();
});

it.each([
  { type: 'market' as const, price: '', firstKey: '4', expected: '42' },
  { type: 'limit' as const, price: '87', firstKey: '.', expected: '0.2' },
])(
  'enters a new price from the $type order without appending to a default',
  ({ type, price, firstKey, expected }) => {
    const onConfirm = jest.fn();
    store.set(quotes, { BTC: '125' });
    showSimpleOrderTypeDialog(
      {
        value: { type, price },
        side: 'long',
        coin: 'BTC',
        szDecimals: 2,
        onConfirm,
      },
      intl,
    );
    const view = render(<>{content}</>);
    fireEvent.click(view.getByTestId('perps-simple-order-type-limit'));
    const confirm = view.getByTestId('perps-simple-order-type-confirm');
    expect(confirm.hasAttribute('disabled')).toBe(!price);
    act(() => {
      pressKey(firstKey);
      pressKey('2');
    });
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith({ type: 'limit', price: expected });
  },
);

it.each(['', '125'])(
  'updates limit presets after opening with quote %s and retains the entered price when it disappears',
  (openingQuote) => {
    const onConfirm = jest.fn();
    store.set(quotes, { BTC: openingQuote, ETH: '3000' });
    const props = {
      value: { type: 'limit' as const, price: '87' },
      side: 'long' as const,
      coin: 'BTC',
      szDecimals: 2,
      onConfirm,
    };
    showSimpleOrderTypeDialog(props, intl);
    const view = render(<>{content}</>);
    const preset = view.getByTestId('perps-simple-price-preset-1');
    expect(preset.hasAttribute('disabled')).toBe(!openingQuote);
    act(() => store.set(quotes, { BTC: '100' }));
    expect(preset.hasAttribute('disabled')).toBe(false);
    fireEvent.click(preset);
    expect(view.getByDisplayValue('99')).toBeTruthy();
    act(() => {
      pressKey('backspace');
      pressKey('7');
    });
    act(() => store.set(quotes, { ETH: '3000' }));
    expect(preset.hasAttribute('disabled')).toBe(true);
    fireEvent.click(preset);
    fireEvent.click(view.getByTestId('perps-simple-order-type-confirm'));
    expect(onConfirm).toHaveBeenCalledWith({ type: 'limit', price: '97' });
  },
);

it('edits at the native caret and replaces or deletes the selected range', () => {
  showSimpleOrderTypeDialog(
    {
      value: { type: 'limit', price: '12.34' },
      side: 'long',
      coin: 'BTC',
      szDecimals: 2,
      onConfirm: jest.fn(),
    },
    intl,
  );
  render(<>{content}</>);
  const input = screen.getByRole<HTMLInputElement>('textbox');
  const select = (start: number, end: number) => {
    input.setSelectionRange(start, end);
    fireEvent.select(input);
  };
  select(1, 1);
  expect(keysHaveDecimal).toBe(true);
  act(() => pressKey('.'));
  expect(input.value).toBe('12.34');
  act(() => pressKey('8'));
  expect(input.value).toBe('182.34');
  select(1, 4);
  // The selection holds the only decimal point, so a new one may replace it
  expect(keysHaveDecimal).toBe(false);
  act(() => pressKey('.'));
  expect(input.value).toBe('1.34');
  select(0, 2);
  act(() => pressKey('backspace'));
  expect(input.value).toBe('34');
});

it('raises neither the system keyboard nor the iPad shortcut bar', () => {
  showSimpleOrderTypeDialog(
    {
      value: { type: 'limit', price: '87' },
      side: 'long',
      coin: 'BTC',
      szDecimals: 2,
      onConfirm: jest.fn(),
    },
    intl,
  );
  render(<>{content}</>);
  expect(inputProps?.editor?.selection).toEqual({ start: 0, end: 2 });
  expect(inputProps).toMatchObject({
    autoSize: false,
    animated: false,
    autoFocus: true,
  });
  act(() => pressKey('9'));
  expect(inputProps?.value).toBe('9');
});

it.each([
  ['an iPad mini in landscape', true, 744, 'compact'],
  ['a taller iPad window', true, 834, 'default'],
  ['a phone', false, 667, 'default'],
])('fits the keys of %s', (_, isPad, height, size) => {
  isTabletWindow = isPad;
  windowHeight = height;
  showSimpleOrderTypeDialog(
    {
      value: { type: 'limit', price: '87' },
      side: 'long',
      coin: 'BTC',
      szDecimals: 2,
      onConfirm: jest.fn(),
    },
    intl,
  );
  render(<>{content}</>);
  expect(keysSize).toBe(size);
});

afterEach(() => {
  isTabletWindow = false;
  windowHeight = 874;
  mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = false;
});

it.each([false, true])(
  'only reserves the corrected limit price error line on Android (android=%s)',
  (android) => {
    mocks['@onekeyhq/shared/src/platformEnv'].default.isNativeAndroid = android;
    showSimpleOrderTypeDialog(
      {
        value: { type: 'limit', price: '87' },
        side: 'long',
        coin: 'BTC',
        szDecimals: 2,
        onConfirm: jest.fn(),
      },
      intl,
    );
    render(<>{content}</>);
    const input = screen.getByRole('textbox');
    const confirm = screen.getByTestId('perps-simple-order-type-confirm');
    fireEvent.change(input, { target: { value: '0.00' } });
    const message = input.parentElement?.nextElementSibling;
    expect(message?.textContent).toBeTruthy();
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.change(input, { target: { value: '80' } });
    if (android) {
      expect(input.parentElement?.nextElementSibling).toBe(message);
      expect(message?.getAttribute('aria-hidden')).toBe('true');
    } else {
      expect(message?.isConnected).toBe(false);
    }
    expect(confirm.hasAttribute('disabled')).toBe(false);
  },
);

it.each([
  ['en-US', '5125', '1.23456', '1234.56', '5.125'],
  ['de', '5,125', '1234,56', '1,23456', '5125'],
] as const)(
  'interprets localized limit prices in %s before validation',
  (locale, comma, european, american, dot) => {
    const original = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      showSimpleOrderTypeDialog(
        {
          value: { type: 'limit', price: '87' },
          side: 'long',
          coin: 'BTC',
          szDecimals: 2,
          onConfirm: jest.fn(),
        },
        intl,
      );
      render(<>{content}</>);
      const input = screen.getByRole<HTMLInputElement>('textbox');
      for (const [value, expected] of [
        ['5.125。', '87'],
        ['5,125', comma],
        ['1.234,56', european],
        ['1,234.56', american],
        ['5.125', dot],
        ['1,250 USDC', dot],
      ]) {
        fireEvent.change(input, { target: { value } });
        expect(input.value).toBe(expected);
      }
    } finally {
      appLocale.intl.locale = original;
    }
  },
);
