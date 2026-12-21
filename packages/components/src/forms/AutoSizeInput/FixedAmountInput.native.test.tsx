/** @jest-environment jsdom */
import { useState } from 'react';

import { act, render, renderHook } from '@testing-library/react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { useAmountEditor } from './useAmountEditor';

import type { AutoSizeInputProps } from '@onekeyfe/react-native-auto-size-input';

let mockField: AutoSizeInputProps;
const mockWarning = jest.fn();
jest.mock('@onekeyfe/react-native-auto-size-input', () => ({
  AutoSizeInputView: (props: AutoSizeInputProps) => {
    mockField = props;
    return null;
  },
}));
jest.mock('react-native-nitro-modules', () => ({
  callback: (fn: unknown) => fn,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNative: true,
  isNativeIOS: true,
}));
jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: 390 }),
}));
jest.mock('../../primitives/Haptics', () => ({
  Haptics: {
    warning: () => {
      mockWarning();
    },
  },
}));
jest.mock('../../primitives/Stack', () => ({
  Stack: ({
    children,
    ref,
  }: React.PropsWithChildren<{ ref?: React.Ref<HTMLDivElement> }>) => (
    <div ref={ref}>{children}</div>
  ),
}));
jest.mock('../../primitives/SizeableText', () => ({ SizableText: 'span' }));
jest.mock('../../hooks/useStyle', () => ({
  useMedia: () => ({ md: true }),
  useThemeName: () => 'light',
  useTheme: () => ({
    text: { val: '#111111' },
    textDisabled: { val: '#888888' },
    bgPrimaryActive: { val: '#00cc99' },
    transparent: { val: '#00000000' },
  }),
}));
jest.mock('../../hocs/Provider/fonts/brandFont', () => ({
  BRAND_FONT_NATIVE_FAMILY: { semibold: 'System', medium: 'System' },
}));
jest.mock('../../utils/webFontFamily', () => ({ webFontFamily: 'System' }));
jest.mock('./AutoSizeInput', () =>
  jest.requireActual<typeof import('./AutoSizeInput.native')>(
    './AutoSizeInput.native',
  ),
);
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));
const { AutoSizeInput } =
  jest.requireActual<typeof import('./index')>('./index');

function Field({
  initial = '12345',
  autoFocus = false,
  editable = true,
  onFocus,
  onBlur,
}: {
  initial?: string;
  autoFocus?: boolean;
  editable?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const editor = useAmountEditor(value);
  return (
    <AutoSizeInput
      editor={editor}
      autoSize={false}
      animated={false}
      maxDecimals={2}
      onFocus={onFocus}
      onBlur={onBlur}
      value={value}
      onChangeText={setValue}
      autoFocus={autoFocus}
      editable={editable}
      fontSize={28}
      height={40}
      placeholder="0.0"
    />
  );
}

it('keeps the form in charge of focus with fixed instant digits', () => {
  const onFocus = jest.fn();
  const onBlur = jest.fn();
  const view = render(<Field onFocus={onFocus} onBlur={onBlur} />);
  expect(mockField.keypadAutoFocus).toBe(false);
  expect(mockField.keypadState?.animated).toBe(false);
  expect(mockField.fontSize).toBe(28);
  expect(mockField.minFontSize).toBe(28);
  expect(mockField.contentAutoWidth).toBe(false);
  act(() => mockField.onFocus?.());
  act(() => mockField.onBlur?.());
  expect(onFocus).toHaveBeenCalledTimes(1);
  expect(onBlur).toHaveBeenCalledTimes(1);
  view.rerender(<Field autoFocus />);
  expect(mockField.keypadAutoFocus).toBe(true);
});

it.each(['right', 'center'] as const)(
  'preserves %s alignment and measures the native keypad host',
  (textAlign) => {
    const { result } = renderHook(() => useAmountEditor('123'));
    const focus = jest.fn();
    render(
      <AutoSizeInput
        autoSize={false}
        animated={false}
        autoFocus={false}
        value="123"
        editor={result.current}
        onKeypadFocus={focus}
        textAlign={textAlign}
        fontSize={16}
        fontWeight="400"
      />,
    );
    expect(mockField).toMatchObject({
      textAlign,
      fontSize: 16,
      minFontSize: 16,
      fontWeight: '400',
      keypadAutoFocus: false,
      keypadState: { animated: false },
    });
    act(() => mockField.onFocus?.());
    expect(focus).toHaveBeenCalledWith(expect.any(HTMLDivElement));
  },
);

it('edits a selected range and preserves pasted zeros and caret position', () => {
  render(<Field />);
  act(() => mockField.onKeypadSelection?.('12345', 2, 3));
  act(() => mockField.onKeypadInput?.('09', true));
  expect(mockField.keypadState).toMatchObject({
    value: '120945',
    caret: 4,
    animated: false,
  });
  act(() => mockField.onKeypadInput?.('', false));
  expect(mockField.keypadState).toMatchObject({ value: '12045', caret: 3 });
  act(() => mockField.onKeypadInput?.('.', false));
  expect(mockField.keypadState).toMatchObject({ value: '120.45', caret: 4 });
  act(() => mockField.onKeypadInput?.('8', false));
  expect(mockWarning).toHaveBeenCalled();
  expect(mockField.keypadState).toMatchObject({ value: '120.45', caret: 4 });
});

it('rejects invalid paste and ignores external edits on locked forms', () => {
  const view = render(<Field />);
  act(() => mockField.onKeypadInput?.('-1', true));
  expect(mockField.keypadState?.value).toBe('12345');
  view.rerender(<Field editable={false} />);
  act(() => mockField.onKeypadInput?.('8', false));
  expect(mockField.keypadState?.value).toBe('12345');
});

it('lets a full-precision Max delete one digit at a time before starting over', () => {
  render(<Field initial="12.3456" />);
  act(() => mockField.onKeypadInput?.('', false));
  expect(mockField.keypadState).toMatchObject({ value: '12.345', caret: 6 });
  act(() => mockField.onKeypadInput?.('8', false));
  expect(mockField.keypadState).toMatchObject({ value: '8', caret: 1 });
});

it('expires queued input and selection on lock and unmount, but not on accepted echoes', () => {
  const change = jest.fn();
  const { result: editor, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    { initialProps: '123' },
  );
  const field = (value: string, editable = true) => (
    <AutoSizeInput
      value={value}
      editable={editable}
      editor={editor.current}
      onChangeText={change}
      fontSize={28}
      autoSize={false}
    />
  );
  const view = render(field('123'));
  const send = mockField.onKeypadInput;
  act(() => send?.('4', false));
  rerender('1234');
  view.rerender(field('1234'));
  act(() => send?.('5', false));
  expect(change.mock.calls).toEqual([['1234'], ['12345']]);
  rerender('12345');
  view.rerender(field('12345'));
  const select = mockField.onKeypadSelection;
  view.rerender(field('12345', false));
  act(() => send?.('9', false));
  view.rerender(field('12345'));
  act(() => {
    send?.('8', true);
    select?.('12345', 0, 5);
  });
  expect(change).toHaveBeenCalledTimes(2);
  const next = mockField.onKeypadInput;
  act(() => next?.('6', false));
  expect(change).toHaveBeenLastCalledWith('123456');
  view.unmount();
  act(() => {
    next?.('7', false);
    next?.('8', true);
  });
  expect(change).toHaveBeenCalledTimes(3);
});

it('uses the same paste grammar with the native system keyboard', () => {
  const change = jest.fn();
  render(
    <AutoSizeInput value="86" onChangeText={change} fontSize={28} editable />,
  );
  for (const text of [
    '5.125。',
    '5,125',
    '1,234.56',
    '1.234,56',
    '-5',
    '1.2.3',
    '5 USDC ≈ $5',
    '',
  ]) {
    const changeText = mockField.onChangeText;
    act(() => changeText?.(text));
  }
  expect(change.mock.calls).toEqual([['5125'], ['1234.56'], ['1.23456'], ['']]);
});

it('keeps German text localized across native selection and repeated edits', () => {
  const { locale } = appLocale.intl;
  try {
    appLocale.intl.locale = 'de';
    render(<Field initial="5.1" />);
    expect(mockField.keypadState?.value).toBe('5,1');
    act(() => mockField.onKeypadSelection?.('5,1', 2, 3));
    act(() => mockField.onKeypadInput?.('23', true));
    expect(mockField.keypadState).toMatchObject({ value: '5,23', caret: 4 });
    act(() => mockField.onKeypadSelection?.('5,23', 0, 4));
    act(() => mockField.onKeypadInput?.('1.250', true));
    expect(mockField.keypadState).toMatchObject({ value: '1250', caret: 4 });
    act(() => mockField.onKeypadInput?.(',', false));
    expect(mockField.keypadState?.value).toBe('1250,');
  } finally {
    appLocale.intl.locale = locale;
  }
});

it.each([false, true])(
  'validates canonical amounts before the public callback (custom keypad: %s)',
  (custom) => {
    const original = appLocale.intl.locale;
    try {
      appLocale.intl.locale = 'de';
      const onChange = jest.fn();
      const validator = jest.fn((value: string) => value !== '9.9');
      const { result } = renderHook(() => useAmountEditor('86'));
      render(
        <AutoSizeInput
          value="86"
          fontSize={28}
          editable
          editor={custom ? result.current : undefined}
          validator={validator}
          maxDecimals={2}
          onChangeText={onChange}
        />,
      );
      const replace = (raw: string) =>
        act(() => {
          if (custom) {
            mockField.onKeypadSelection?.('86', 0, 2);
            mockField.onKeypadInput?.(raw, true);
          } else mockField.onChangeText?.(raw);
        });
      replace('5,125');
      replace('1.250 USDC');
      replace('-5');
      expect(validator).not.toHaveBeenCalled();
      replace('9,9');
      expect(validator).toHaveBeenCalledWith('9.9');
      expect(onChange).not.toHaveBeenCalled();
      replace('1,2');
      expect(validator).toHaveBeenLastCalledWith('1.2');
      expect(onChange.mock.calls).toEqual([['1.2']]);
    } finally {
      appLocale.intl.locale = original;
    }
  },
);

it('shows the next keypad edit after a German iOS paste and the write-back timer', () => {
  const { locale } = appLocale.intl;
  jest.useFakeTimers();
  try {
    appLocale.intl.locale = 'de';
    render(<Field initial="" />);
    act(() => mockField.onKeypadInput?.('1,25', true));
    expect(mockField.keypadState?.value).toBe('1,25');
    act(() => {
      jest.runOnlyPendingTimers();
    });
    act(() => mockField.onKeypadInput?.('', false));
    expect(mockField.keypadState?.value).toBe('1,2');
    act(() => mockField.onKeypadInput?.('8', false));
    expect(mockField.keypadState?.value).toBe('1,28');
  } finally {
    appLocale.intl.locale = locale;
    jest.useRealTimers();
  }
});

it('keeps the latest controlled iOS value after a grouped system paste', () => {
  const { locale } = appLocale.intl;
  jest.useFakeTimers();
  try {
    appLocale.intl.locale = 'de';
    const change = jest.fn();
    const field = (value: string) => (
      <AutoSizeInput value={value} fontSize={28} onChangeText={change} />
    );
    const { rerender } = render(field(''));
    act(() => mockField.onChangeText?.('1.234,5'));
    expect(change).toHaveBeenCalledWith('1234.5');
    rerender(field('1234.5'));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    rerender(field('42.5'));
    expect(mockField.text).toBe('42,5');
    const rejectEdit = (invalid: string) => {
      act(() => mockField.onChangeText?.(invalid));
      act(() => {
        jest.runOnlyPendingTimers();
      });
      expect(mockField.text).toBe('42,5');
    };
    rejectEdit('-1');
    rejectEdit('1,2,3');
    rejectEdit('42,5 USDC');
    expect(change).toHaveBeenCalledTimes(1);
  } finally {
    appLocale.intl.locale = locale;
    jest.useRealTimers();
  }
});

it('validates raw number-pad system edits before removing separators', () => {
  const change = jest.fn();
  render(
    <AutoSizeInput
      value="12"
      keyboardType="number-pad"
      onChangeText={change}
    />,
  );
  act(() => {
    for (const text of ['1,5', '1,000', '1.0', '1 000', '12.']) {
      mockField.onChangeText?.(text);
    }
  });
  expect(change).not.toHaveBeenCalled();
  act(() => mockField.onChangeText?.('15'));
  act(() => mockField.onChangeText?.(''));
  expect(change.mock.calls).toEqual([['15'], ['']]);
});

it('rejects raw separators before external keypad dispatch and expires edits on a unit switch', () => {
  const input = jest.fn();
  const { result } = renderHook(() => useAmountEditor('12'));
  const field = (keyboardType: 'number-pad' | 'decimal-pad') => (
    <AutoSizeInput
      value="12"
      editable={false}
      editor={result.current}
      keyboardType={keyboardType}
      onExternalInput={input}
    />
  );
  const view = render(field('decimal-pad'));
  const previous = mockField.onKeypadInput;
  view.rerender(field('number-pad'));
  act(() => {
    previous?.('1,5', true);
    mockField.onKeypadSelection?.('12', 0, 1);
    for (const text of ['1,5', '1.0', '1,000', ',', '.'])
      mockField.onKeypadInput?.(text, true);
    mockField.onKeypadInput?.('.', false);
    mockField.onKeypadInput?.(',', false);
  });
  expect(input).not.toHaveBeenCalled();
  act(() => {
    mockField.onKeypadInput?.('15', true);
    mockField.onKeypadInput?.('', false);
  });
  expect(input.mock.calls).toEqual([
    [{ type: 'paste', text: '15' }],
    [{ type: 'key', key: 'backspace' }],
  ]);
  view.rerender(field('decimal-pad'));
  act(() => mockField.onKeypadInput?.('1.5', true));
  expect(input).toHaveBeenLastCalledWith({ type: 'paste', text: '1.5' });
});

it.each([
  ['de', '5.12', '5,12'],
  ['en-US', '5,12', '5.12'],
] as const)(
  'distinguishes hardware keys from paste in %s',
  (locale, typed, display) => {
    const previous = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      render(<Field initial="" />);
      for (const key of typed) {
        const send = mockField.onKeypadInput;
        act(() => send?.(key, false));
      }
      expect(mockField.keypadState?.value).toBe(display);
      act(() => mockField.onKeypadSelection?.(display, 0, display.length));
      act(() => mockField.onKeypadInput?.(typed, true));
      expect(mockField.keypadState?.value).toBe('512');
    } finally {
      appLocale.intl.locale = previous;
    }
  },
);

it.each([
  ['en-US', '102', '02', '2'],
  ['en-US', '12000', '000', '0'],
  ['de', '1002.5', '002,5', '2.5'],
  ['de', '0.05', '005', '5'],
] as const)(
  'normalizes a system deletion from %s %s to %s',
  (locale, value, text, expected) => {
    const previous = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      const change = jest.fn();
      render(<AutoSizeInput value={value} onChangeText={change} />);
      act(() => mockField.onChangeText?.(text));
      expect(change.mock.calls).toEqual([[expected]]);
    } finally {
      appLocale.intl.locale = previous;
    }
  },
);

it('keeps new leading zeros invalid even when removing grouping would mimic a deletion', () => {
  const change = jest.fn();
  render(<AutoSizeInput value="1002" onChangeText={change} />);
  for (const text of ['03', '0,02', '00002', '00.2']) {
    const send = mockField.onChangeText;
    act(() => send?.(text));
  }
  expect(change).not.toHaveBeenCalled();
});
