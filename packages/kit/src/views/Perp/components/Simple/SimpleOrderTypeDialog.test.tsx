/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';
import { Provider, atom, createStore, useAtomValue } from 'jotai';
import { createIntl } from 'react-intl';

const intl = createIntl({ locale: 'en', onError: () => {} });
let content: ReactNode;
let pressKey: (key: string) => void;
const close = jest.fn();
const Box = ({
  children,
  testID,
  onPress,
  disabled,
}: PropsWithChildren<{
  testID?: string;
  onPress?: () => void;
  disabled?: boolean;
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
    <div data-testid={testID}>{children}</div>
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
  '@onekeyhq/components': {
    Button: Box,
    Input: Box,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useDialogInstance: () => ({ close }),
    Dialog: {
      show: ({ renderContent }: { renderContent: ReactNode }) => {
        content = renderContent;
        return { close };
      },
    },
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true },
  },
  '../PerpsNativeAmountKeypad': {
    PerpsNativeAmountKeypad: ({
      onKeyPress,
    }: {
      onKeyPress: (key: string) => void;
    }) => {
      pressKey = onKeyPress;
      return null;
    },
  },
};
Object.entries(mocks).forEach(([path, mock]) => jest.doMock(path, () => mock));
const { showSimpleOrderTypeDialog } = jest.requireActual<
  typeof import('./SimpleOrderTypeDialog')
>('./SimpleOrderTypeDialog');
it.each([
  ['1', '2', '10012'],
  ['backspace', 'backspace', '1'],
  ['.', '2', '100.2'],
])('retains batched native keypad events %s %s', (first, second, expected) => {
  const onConfirm = jest.fn();
  showSimpleOrderTypeDialog(
    {
      value: { type: 'limit', price: '100' },
      side: 'long',
      coin: 'BTC',
      szDecimals: 2,
      onConfirm,
    },
    intl,
  );
  const { getByTestId } = render(<>{content}</>);
  act(() => {
    pressKey(first);
    pressKey(second);
  });
  fireEvent.click(getByTestId('perps-simple-order-type-confirm'));
  expect(onConfirm).toHaveBeenCalledWith({ type: 'limit', price: expected });
});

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
    expect(view.getByText('99')).toBeTruthy();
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
