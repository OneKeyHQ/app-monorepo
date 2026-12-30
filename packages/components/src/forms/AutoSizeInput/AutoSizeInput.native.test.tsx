/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render, renderHook } from '@testing-library/react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { useAmountEditor } from './useAmountEditor';

import type {
  IAutoSizeExternalInput,
  IAutoSizeFieldProps,
} from './AutoSizeInput.types';
import type { AutoSizeInputProps } from '@onekeyfe/react-native-auto-size-input';

let mockNativeProps: AutoSizeInputProps;

jest.mock('@onekeyfe/react-native-auto-size-input', () => ({
  AutoSizeInputView: (props: AutoSizeInputProps) => {
    mockNativeProps = props;
    return null;
  },
}));
jest.mock('react-native-nitro-modules', () => ({
  callback: (fn: unknown) => fn,
}));
jest.mock('../../primitives/Haptics', () => ({
  Haptics: { warning: jest.fn() },
}));
jest.mock('../../hooks/useStyle', () => ({ useThemeName: () => 'light' }));
jest.mock('../../primitives/Stack', () => ({
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

const { AutoSizeInput } = jest.requireActual<
  typeof import('./AutoSizeInput.native')
>('./AutoSizeInput.native');

function Amount(props: Partial<IAutoSizeFieldProps>) {
  return (
    <AutoSizeInput
      value="12"
      textColor="#111111"
      placeholderColor="#888888"
      fontSize={48}
      fontFamily="System"
      maxFontSize={48}
      minFontSize={24}
      availableInlineWidth={300}
      inlinePrefixGapPx={0}
      inlineTokenSymbol="ETH"
      inlineSuffixGapPx={10}
      selectionColor="#009966"
      onChangeText={jest.fn()}
      onKeypadChange={jest.fn(() => true)}
      editable={false}
      {...props}
    />
  );
}

function renderAmount(props: Partial<IAutoSizeFieldProps>) {
  return render(<Amount {...props} />);
}

function mountEditor(value: string, inputAnimation?: 'typing' | 'instant') {
  const { result } = renderHook(() => useAmountEditor(value));
  const input = jest.fn((event: IAutoSizeExternalInput) =>
    event.type === 'key'
      ? result.current.applyKey(value, event.key)
      : undefined,
  );
  renderAmount({
    value,
    editor: result.current,
    onExternalInput: input,
    inputAnimation,
  });
  return input;
}

it.each([
  [false, '9'],
  [true, '879'],
])(
  'selects the opening price until the user moves the caret (moved=%s)',
  (moved, expected) => {
    const { result, rerender } = renderHook(
      (value: string) => useAmountEditor(value, { selectAll: true }),
      { initialProps: '87' },
    );
    const change = jest.fn(() => true);
    const field = (value: string) => (
      <Amount
        editor={result.current}
        value={value}
        editable
        autoSize={false}
        onKeypadChange={change}
      />
    );
    const view = render(field('87'));
    expect(mockNativeProps.keypadSelectAllOnEntry).toBe(true);
    act(() => {
      if (moved) mockNativeProps.onKeypadSelection?.('87', 2, 2);
      mockNativeProps.onKeypadInput?.('9', false);
    });
    expect(change).toHaveBeenCalledWith(expected);
    rerender(expected);
    view.rerender(field(expected));
    expect(mockNativeProps.keypadSelectAllOnEntry).toBeFalsy();
  },
);

it('does not request full selection for an empty price or a normal keypad', () => {
  const { result } = renderHook(() => useAmountEditor('', { selectAll: true }));
  renderAmount({ value: '', editor: result.current, editable: true });
  expect(mockNativeProps.keypadSelectAllOnEntry).toBeFalsy();
  mountEditor('87');
  expect(mockNativeProps.keypadSelectAllOnEntry).toBeFalsy();
});

it('forwards focus and blur for an auto-sized keypad but not a display-only amount', () => {
  const { result } = renderHook(() => useAmountEditor('12'));
  const onFocus = jest.fn();
  const onBlur = jest.fn();
  const props = { onFocus, onBlur, inputAnimation: 'instant' as const };
  const view = renderAmount({
    ...props,
    editor: result.current,
    onExternalInput: jest.fn(),
  });
  act(() => mockNativeProps.onFocus?.());
  act(() => mockNativeProps.onBlur?.());
  expect(onFocus).toHaveBeenCalledTimes(1);
  expect(onBlur).toHaveBeenCalledTimes(1);
  view.rerender(<Amount {...props} />);
  act(() => mockNativeProps.onFocus?.());
  act(() => mockNativeProps.onBlur?.());
  expect(onFocus).toHaveBeenCalledTimes(1);
  expect(onBlur).toHaveBeenCalledTimes(1);
});

it('renders native digits for a read-only order without taking keyboard input', () => {
  renderAmount({ inputAnimation: 'typing' });
  expect(mockNativeProps.keypadState).toEqual({
    value: '12',
    caret: 2,
    revision: 0,
    animated: true,
  });
  expect(mockNativeProps.editable).toBe(false);
  expect(mockNativeProps.onKeypadSelection).toBeUndefined();
  expect(mockNativeProps.onKeypadInput).toBeUndefined();
  expect(mockNativeProps.text).toBeUndefined();
});

it('keeps the ordinary controlled field separate from the keypad', () => {
  const onChangeText = jest.fn();
  renderAmount({ editable: true, inputAnimation: 'typing', onChangeText });
  expect(mockNativeProps.keypadState).toBeUndefined();
  expect(mockNativeProps.text).toBe('12');
  expect(mockNativeProps.suffixMarginLeft).toBe(2);
  act(() => mockNativeProps.onChangeText?.('123'));
  expect(onChangeText).toHaveBeenCalledWith('123');
  expect(mockNativeProps.mostRecentEventCount).toBe(1);
});

it.each(['', '12'])(
  'matches native side labels to the amount "%s"',
  (value) => {
    mountEditor(value, 'instant');
    const color = value ? '#111111' : '#888888';
    expect(mockNativeProps.prefixColor).toBe(color);
    expect(mockNativeProps.suffixColor).toBe(color);
    expect(mockNativeProps.suffixMarginLeft).toBe(10);
  },
);

it('keeps a one-digit paste after retyping the selected digit', () => {
  const input = mountEditor('12', 'typing');
  expect(mockNativeProps.editable).toBe(true);
  expect(mockNativeProps.onChangeText).toBeUndefined();
  expect(mockNativeProps.keypadState?.animated).toBe(true);
  act(() => {
    mockNativeProps.onKeypadSelection?.('12', 0, 1);
    mockNativeProps.onKeypadInput?.('1', false);
    mockNativeProps.onKeypadInput?.('7', true);
  });
  expect(input.mock.calls).toEqual([
    [{ type: 'key', key: '1' }],
    [{ type: 'paste', text: '7' }],
  ]);
});

it('drops the old native selection across Buy review even when the amount is unchanged', () => {
  const { result } = renderHook(() => useAmountEditor('12'));
  const input = jest.fn();
  const edit = () => <Amount editor={result.current} onExternalInput={input} />;
  const view = render(edit());
  act(() => mockNativeProps.onKeypadSelection?.('12', 0, 1));
  view.rerender(<Amount />);
  expect(mockNativeProps.keypadState).toBeUndefined();
  view.rerender(edit());
  expect(mockNativeProps.keypadState?.caret).toBe(2);
  act(() => {
    expect(result.current.applyKey('12', '5')).toEqual({
      status: 'accepted',
      value: '125',
    });
  });
});

it('accepts hardware keys and paste on an unanimated buy amount', () => {
  const input = mountEditor('12');
  expect(mockNativeProps.keypadState?.animated).toBe(false);
  expect(mockNativeProps.editable).toBe(true);
  act(() => {
    mockNativeProps.onKeypadInput?.(',', false);
    mockNativeProps.onKeypadInput?.('.', false);
    mockNativeProps.onKeypadInput?.('x', false);
    mockNativeProps.onKeypadInput?.('5.67', true);
  });
  expect(input.mock.calls).toEqual([
    [{ type: 'key', key: '.' }],
    [{ type: 'key', key: '.' }],
    [{ type: 'paste', text: '5.67' }],
  ]);
});

it.each([
  [1, 1, '5', '15234'],
  [2, 3, '', '124'],
  [1, 2, '', '134'],
  [0, 1, '', '234'],
] as const)(
  'applies the native range %i..%i and key "%s" in the same batch',
  (start, end, key, expected) => {
    const input = mountEditor('1234', 'typing');
    act(() => {
      mockNativeProps.onKeypadSelection?.('1234', start, end);
      mockNativeProps.onKeypadInput?.(key, false);
    });
    expect(input).toHaveBeenCalledTimes(1);
    expect(input).toHaveReturnedWith({ status: 'accepted', value: expected });
  },
);

it('ignores a queued selection from before Max replaced the amount', () => {
  const { result, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    {
      initialProps: '123',
    },
  );
  const view = renderAmount({
    value: '123',
    editor: result.current,
    editable: true,
  });
  const queued = mockNativeProps.onKeypadSelection;
  expect(queued).toBeDefined();
  act(() => queued?.('123', 1, 1));
  rerender('456');
  view.rerender(<Amount value="456" editor={result.current} editable />);
  act(() => queued?.('123', 1, 1));
  act(() => {
    expect(result.current.applyKey('456', '9')).toEqual({
      status: 'accepted',
      value: '4569',
    });
  });
});

it.each([false, true])(
  'ignores input queued before Max and accepts the next live edit (paste: %s)',
  (paste) => {
    const { result, rerender } = renderHook(
      (value: string) => useAmountEditor(value),
      { initialProps: '123' },
    );
    const onKeypadChange = jest.fn(() => true);
    const field = (value: string) => (
      <Amount
        value={value}
        editor={result.current}
        editable
        onKeypadChange={onKeypadChange}
      />
    );
    const view = render(field('123'));
    const queued = mockNativeProps.onKeypadInput;
    expect(queued).toBeDefined();
    act(() => mockNativeProps.onKeypadSelection?.('123', 1, 1));
    rerender('456');
    view.rerender(field('456'));
    act(() => queued?.('9', paste));
    expect(onKeypadChange).not.toHaveBeenCalled();
    act(() => mockNativeProps.onKeypadSelection?.('456', 1, 1));
    act(() => queued?.('9', paste));
    expect(onKeypadChange).not.toHaveBeenCalled();
    act(() => mockNativeProps.onKeypadInput?.('8', paste));
    expect(onKeypadChange).toHaveBeenCalledWith('4856');
  },
);

it('keeps queued native edits across accepted form echoes, but not Max', () => {
  const { result, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    { initialProps: '123' },
  );
  const onKeypadChange = jest.fn(() => true);
  const field = (value: string) => (
    <Amount
      value={value}
      editor={result.current}
      editable
      onKeypadChange={onKeypadChange}
    />
  );
  const view = render(field('123'));
  const queued = mockNativeProps.onKeypadInput;
  const commit = (value: string) => {
    rerender(value);
    view.rerender(field(value));
  };
  act(() => queued?.('9', false));
  expect(onKeypadChange).toHaveBeenLastCalledWith('1239');
  commit('1239');
  act(() => queued?.('8', false));
  expect(onKeypadChange).toHaveBeenLastCalledWith('12398');
  commit('12398');
  act(() => queued?.('7', true));
  expect(onKeypadChange).toHaveBeenLastCalledWith('123987');
  commit('456');
  act(() => queued?.('6', false));
  expect(onKeypadChange).toHaveBeenCalledTimes(3);
  commit('123');
  act(() => queued?.('5', false));
  expect(onKeypadChange).toHaveBeenCalledTimes(3);
  act(() => mockNativeProps.onKeypadInput?.('4', false));
  expect(onKeypadChange).toHaveBeenLastCalledWith('1234');
});

it('keeps the latest edit when the form echoes an intermediate value', () => {
  const { result, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    { initialProps: '123' },
  );
  const queued = result.current.applyKey;
  act(() => {
    queued('123', '9');
    queued('123', '8');
  });
  rerender('1239');
  act(() => {
    expect(queued('123', '7')).toEqual({ status: 'accepted', value: '123987' });
  });
});

it('discards a batched edit undone before the form changes', () => {
  const { result, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    { initialProps: '123' },
  );
  const queued = result.current.applyKey;
  act(() => {
    queued('123', '9');
    queued('123', 'backspace');
  });
  // Max happens to match the abandoned intermediate edit.
  rerender('1239');
  act(() => {
    expect(queued('123', '8')).toEqual({ status: 'rejected' });
  });
});

it('keeps queued Send keys after clearing the range and echoing the empty edit', () => {
  const { result, rerender } = renderHook(
    (value: string) => useAmountEditor(value),
    { initialProps: '1' },
  );
  const queued = result.current.applyKey;
  act(() => {
    queued(() => '1', 'backspace');
    result.current.reset();
  });
  rerender('');
  act(() => {
    expect(queued(() => '', '9')).toEqual({ status: 'accepted', value: '9' });
  });
});

it.each([
  ['en-US', '.'],
  ['de', ','],
] as const)(
  'routes only the local decimal to the keypad when pasting in %s',
  (locale, mark) => {
    const original = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      const input = mountEditor('12');
      const paste = (text: string) =>
        act(() => mockNativeProps.onKeypadInput?.(text, true));
      for (const text of ['.', ',', '。', '，']) {
        paste(text);
        expect(input).toHaveBeenLastCalledWith(
          text === mark ? { type: 'key', key: '.' } : { type: 'paste', text },
        );
      }
    } finally {
      appLocale.intl.locale = original;
    }
  },
);

it('commits an explicit Send paste over Max even when the digits stay the same', () => {
  const { result } = renderHook(() => useAmountEditor('1.23'));
  const source = () => '1.23';
  const options = {
    commitIdenticalPaste: true,
    maxDecimals: 2,
    trimExcessZeros: true,
  };
  act(() => {
    result.current.onSelection({ value: source(), start: 0, end: 4 });
    expect(result.current.applyPaste(source, '1.234', options).status).toBe(
      'rejected',
    );
    expect(result.current.applyPaste(source, '1.2300', options)).toEqual({
      status: 'accepted',
      value: '1.23',
    });
  });
  expect(result.current.selection).toEqual({ start: 4, end: 4 });
  act(() => {
    expect(result.current.applyPaste(source, ',', options).status).toBe(
      'unchanged',
    );
    result.current.onSelection({ value: source(), start: 0, end: 4 });
    expect(result.current.applyPaste(source, '1.23', options).status).toBe(
      'accepted',
    );
    result.current.onSelection({ value: source(), start: 0, end: 4 });
    expect(result.current.applyPaste(source, '1.23').status).toBe('unchanged');
  });
});

describe.each(['Send', 'Buy'])('%s native paste', (page) => {
  it.each([
    [1, 1, '9', '1923', 2],
    [1, 2, '9', '193', 2],
    [0, 3, '9', '9', 1],
    [0, 3, '1.2300', '1.23', 4],
    [1, 2, '05', '1053', 3],
  ] as const)(
    'pastes %i..%i with %s and retains the caret',
    (start, end, paste, expected, caret) => {
      const { result, rerender } = renderHook(
        (value: string) => useAmountEditor(value),
        { initialProps: '123' },
      );
      const source = page === 'Send' ? () => '123' : '123';
      act(() => {
        result.current.onSelection({ value: '123', start, end });
        expect(
          result.current.applyPaste(source, paste, {
            maxDecimals: 2,
            trimExcessZeros: true,
          }),
        ).toEqual({ status: 'accepted', value: expected });
      });
      rerender(expected);
      expect(result.current.selection).toEqual({ start: caret, end: caret });
    },
  );

  it('preserves the range when the joined amount exceeds USD precision', () => {
    const { result } = renderHook(() => useAmountEditor('1.23'));
    const source = page === 'Send' ? () => '1.23' : '1.23';
    const accept = jest.fn(() => true);
    const options = { maxDecimals: 2, trimExcessZeros: true, accept };
    act(() => {
      result.current.onSelection({ value: '1.23', start: 2, end: 3 });
      expect(result.current.applyPaste(source, '45', options)).toEqual({
        status: 'rejected',
      });
      expect(accept).not.toHaveBeenCalled();
      expect(result.current.applyPaste(source, '9', options)).toEqual({
        status: 'accepted',
        value: '1.93',
      });
    });
    expect(accept).toHaveBeenCalledWith('1.93');
  });
});

it('reads the current Send amount for a paste arriving before the next render', () => {
  const { result } = renderHook(() => useAmountEditor('123'));
  act(() => {
    result.current.onSelection({ value: '123', start: 1, end: 2 });
    expect(result.current.applyPaste(() => '', '5')).toEqual({
      status: 'accepted',
      value: '5',
    });
    expect(result.current.applyPaste(() => '5', '6')).toEqual({
      status: 'accepted',
      value: '56',
    });
  });
});
