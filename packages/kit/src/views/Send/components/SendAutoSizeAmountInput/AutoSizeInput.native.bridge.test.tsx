/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render } from '@testing-library/react';

import type { IAutoSizeExternalInput } from './AutoSizeInput.types';

type IBridgeProps = {
  onKeyPress: (event: { nativeEvent: { key: string } }) => void;
  onChangeText: (text: string) => void;
  showSoftInputOnFocus?: boolean;
  disableKeyboardShortcuts?: boolean;
};

let mockOS = 'ios';
let mockBridgeProps: IBridgeProps | undefined;

// The invisible field is the only TextInput the read-only amount renders
jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockOS;
    },
  },
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  TextInput: (props: IBridgeProps) => {
    mockBridgeProps = props;
    return null;
  },
}));
jest.mock('@onekeyfe/react-native-auto-size-input', () => ({
  AutoSizeInputView: () => null,
}));
jest.mock('react-native-nitro-modules', () => ({
  callback: (fn: unknown) => fn,
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useThemeName: () => 'light',
}));
jest.mock('./AnimatedAmountText', () => ({
  AnimatedAmountText: () => null,
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

const { AutoSizeInput } = jest.requireActual<
  typeof import('./AutoSizeInput.native')
>('./AutoSizeInput.native');

const SENTINEL = '​';

function renderAmount(
  onExternalInput?: (input: IAutoSizeExternalInput) => void,
  inputAnimation?: 'typing' | 'instant',
) {
  mockBridgeProps = undefined;
  return render(
    <AutoSizeInput
      value="12"
      fontSize={48}
      maxFontSize={48}
      minFontSize={24}
      availableInlineWidth={300}
      inlinePrefixGapPx={0}
      inlineSuffixGapPx={0}
      fontFamily="System"
      selectionColor="transparent"
      onChangeText={jest.fn()}
      editable={false}
      inputAnimation={inputAnimation}
      onExternalInput={onExternalInput}
    />,
  );
}

beforeEach(() => {
  mockOS = 'ios';
});

it('raises neither the system keyboard nor the iPad shortcut bar', () => {
  renderAmount(jest.fn(), 'instant');
  expect(mockBridgeProps?.showSoftInputOnFocus).toBe(false);
  expect(mockBridgeProps?.disableKeyboardShortcuts).toBe(true);
});

it('takes one pasted digit as a paste that replaces the amount on iOS', () => {
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => mockBridgeProps?.onChangeText(`${SENTINEL}5`));
  expect(onExternalInput).toHaveBeenCalledTimes(1);
  expect(onExternalInput).toHaveBeenCalledWith({ type: 'paste', text: '5' });
});

it('takes a hardware key on iOS as the key, once', () => {
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => {
    mockBridgeProps?.onKeyPress({ nativeEvent: { key: '5' } });
    mockBridgeProps?.onChangeText(`${SENTINEL}5`);
  });
  expect(onExternalInput).toHaveBeenCalledTimes(1);
  expect(onExternalInput).toHaveBeenCalledWith({ type: 'key', key: '5' });
});

it('still takes a lone character as typed on Android, which reports no hardware keys', () => {
  mockOS = 'android';
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => mockBridgeProps?.onChangeText(`${SENTINEL}5`));
  expect(onExternalInput).toHaveBeenCalledWith({ type: 'key', key: '5' });
});

it('takes a hardware Backspace on iOS once, and a paste right after it as a paste', () => {
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => {
    mockBridgeProps?.onKeyPress({ nativeEvent: { key: 'Backspace' } });
    // The Backspace deleted the sentinel
    mockBridgeProps?.onChangeText('');
    mockBridgeProps?.onChangeText(`${SENTINEL}5`);
  });
  expect(onExternalInput.mock.calls).toEqual([
    [{ type: 'key', key: 'backspace' }],
    [{ type: 'paste', text: '5' }],
  ]);
});

it('keeps a key that changes no amount from swallowing the paste after it', () => {
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => {
    // Enter and the arrows change no text
    mockBridgeProps?.onKeyPress({ nativeEvent: { key: 'Enter' } });
    mockBridgeProps?.onChangeText(`${SENTINEL}5`);
  });
  expect(onExternalInput.mock.calls).toEqual([[{ type: 'paste', text: '5' }]]);
});

it('takes an Android hardware Backspace once, from the text change alone', () => {
  mockOS = 'android';
  const onExternalInput = jest.fn();
  renderAmount(onExternalInput, 'instant');
  act(() => {
    mockBridgeProps?.onChangeText('');
    mockBridgeProps?.onChangeText(`${SENTINEL}0.5`);
  });
  expect(onExternalInput.mock.calls).toEqual([
    [{ type: 'key', key: 'backspace' }],
    [{ type: 'paste', text: '0.5' }],
  ]);
});

it('gives a read-only amount without the typing animation the field too', () => {
  renderAmount(jest.fn());
  expect(mockBridgeProps).toBeDefined();
  renderAmount(undefined);
  expect(mockBridgeProps).toBeUndefined();
});
