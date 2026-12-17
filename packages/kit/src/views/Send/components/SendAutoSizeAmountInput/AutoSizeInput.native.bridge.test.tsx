/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render } from '@testing-library/react';

import type {
  IAutoSizeExternalInput,
  IAutoSizeInputProps,
} from './AutoSizeInput.types';

type IBridgeProps = {
  value: string;
  selection: { start: number; end: number };
  showSoftInputOnFocus: boolean;
  disableKeyboardShortcuts: boolean;
  selectionColor: string;
  onSelectionChange: (event: {
    nativeEvent: { selection: { start: number; end: number } };
  }) => void;
  onKeyPress: (event: { nativeEvent: { key: string } }) => void;
  onChangeText: (text: string) => void;
  onPaste?: (event: {
    nativeEvent: { items: { type: string; data: string }[] };
  }) => void;
};

type INativeProps = {
  prefixColor?: string;
  suffixColor?: string;
  suffixMarginLeft?: number;
  keypadState?: {
    value: string;
    caret: number;
    revision: number;
    animated: boolean;
  };
  onKeypadSelection: (text: string, start: number, end: number) => void;
  onKeypadInput: (text: string, paste: boolean) => void;
  hybridRef: (ref: object) => void;
};

let mockNativeProps: INativeProps;
let mockOS = 'ios';
let mockBridgeProps: IBridgeProps | undefined;
// The field's focus as Android has it, and the app's window focus listeners
type IMockField = {
  focused: boolean;
  isFocused: jest.Mock<boolean, []>;
  blur: jest.Mock<void, []>;
  focus: jest.Mock<void, []>;
};
const mockField: IMockField = {
  focused: true,
  isFocused: jest.fn(() => mockField.focused),
  blur: jest.fn(() => {
    mockField.focused = false;
  }),
  focus: jest.fn(() => {
    mockField.focused = true;
  }),
};
const mockAppStateListeners = new Map<string, Set<() => void>>();

// The invisible field is the only TextInput the read-only amount renders
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (type: string, listener: () => void) => {
      const listeners = mockAppStateListeners.get(type) ?? new Set();
      listeners.add(listener);
      mockAppStateListeners.set(type, listeners);
      return { remove: () => listeners.delete(listener) };
    },
  },
  Platform: {
    get OS() {
      return mockOS;
    },
  },
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  TextInput: (
    props: IBridgeProps & { ref?: { current: IMockField | null } },
  ) => {
    mockBridgeProps = props;
    if (props.ref) props.ref.current = mockField;
    return null;
  },
}));

function emitWindowFocus(type: 'blur' | 'focus') {
  mockAppStateListeners.get(type)?.forEach((listener) => listener());
}
jest.mock('@onekeyfe/react-native-text-input', () => ({
  __esModule: true,
  default: jest.requireMock('react-native').TextInput,
}));
jest.mock('@onekeyfe/react-native-auto-size-input', () => ({
  AutoSizeInputView: (props: INativeProps) => {
    mockNativeProps = props;
    return null;
  },
}));
jest.mock('react-native-nitro-modules', () => ({
  callback: (fn: unknown) => fn,
}));
jest.mock('@onekeyhq/components', () => ({
  EPasteEventPayloadItemType: { TextPlain: 'text/plain' },
  Stack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useThemeName: () => 'light',
}));
jest.mock('./AnimatedAmountText', () => ({
  AnimatedAmountText: ({
    renderInput,
  }: {
    renderInput?: (layout: object) => React.ReactNode;
  }) => renderInput?.({ family: 'System', size: 48, start: 60 }) ?? null,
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
  editor?: IAutoSizeInputProps['editor'],
  value = '12',
) {
  mockBridgeProps = undefined;
  return render(
    <AutoSizeInput
      value={value}
      textColor="#111111"
      placeholderColor="#888888"
      editor={editor}
      fontSize={48}
      maxFontSize={48}
      minFontSize={24}
      availableInlineWidth={300}
      inlinePrefixGapPx={0}
      inlineTokenSymbol="ETH"
      inlineSuffixGapPx={10}
      fontFamily="System"
      selectionColor="#009966"
      onChangeText={jest.fn()}
      editable={false}
      inputAnimation={inputAnimation}
      onExternalInput={onExternalInput}
    />,
  );
}

beforeEach(() => {
  mockOS = 'ios';
  mockField.focused = true;
  mockField.blur.mockClear();
  mockField.focus.mockClear();
  mockAppStateListeners.clear();
});

it('raises neither the system keyboard nor the iPad shortcut bar', () => {
  renderAmount(jest.fn(), 'instant');
  expect(mockBridgeProps?.showSoftInputOnFocus).toBe(false);
  expect(mockBridgeProps?.disableKeyboardShortcuts).toBe(true);
});

describe.each(['ios', 'android'])('%s amount editor', (os) => {
  function mountEditor(
    start: number,
    end = start,
    native = false,
    value = '12',
  ) {
    mockOS = os;
    const onSelection = jest.fn();
    const input = jest.fn();
    renderAmount(
      input,
      'typing',
      {
        revision: 2,
        selection: { start, end },
        onSelection,
        reset: jest.fn(),
        decimalSelected: false,
        applyKey: jest.fn(),
      },
      value,
    );
    act(() =>
      mockNativeProps.hybridRef(
        native ? { keypadState: mockNativeProps.keypadState } : {},
      ),
    );
    return { input, onSelection };
  }

  if (os === 'ios') {
    it.each(['', '12'])(
      'keeps paste after a Backspace at the start of "%s"',
      (value) => {
        const { input } = mountEditor(0, 0, false, value);
        act(() => {
          mockBridgeProps?.onKeyPress({ nativeEvent: { key: 'Backspace' } });
          mockBridgeProps?.onChangeText(`7${value}`);
        });
        expect(input.mock.calls).toEqual([
          [{ type: 'key', key: 'backspace' }],
          [{ type: 'paste', text: '7' }],
        ]);
      },
    );
  } else {
    it.each([
      [2, 2, '127'],
      [0, 1, '72'],
    ] as const)(
      'handles a one-digit paste once at %i..%i',
      (start, end, text) => {
        const { input } = mountEditor(start, end);
        act(() => {
          mockBridgeProps?.onPaste?.({
            nativeEvent: { items: [{ type: 'text/plain', data: '7' }] },
          });
          mockBridgeProps?.onChangeText(text);
        });
        expect(input.mock.calls).toEqual([[{ type: 'paste', text: '7' }]]);
      },
    );
  }

  it('matches the placeholder color on both native side labels only for empty keypad amounts', () => {
    mockOS = os;
    const editor = {
      revision: 1,
      selection: { start: 0, end: 0 },
      onSelection: jest.fn(),
      reset: jest.fn(),
      decimalSelected: false,
      applyKey: jest.fn(),
    };
    for (const value of ['', '0', '12']) {
      renderAmount(jest.fn(), 'typing', editor, value);
      const color = value ? '#111111' : '#888888';
      expect(mockNativeProps.prefixColor).toBe(color);
      expect(mockNativeProps.suffixColor).toBe(color);
    }
    renderAmount(undefined, undefined, undefined, '');
    expect(mockNativeProps.suffixColor).toBe('#111111');
  });

  it('uses a single native editor on supported binaries, including single digit paste', () => {
    const { input, onSelection } = mountEditor(1, 1, true);
    expect(mockBridgeProps).toBeUndefined();
    expect(mockNativeProps.suffixMarginLeft).toBe(10);
    expect(mockNativeProps.keypadState).toEqual({
      value: '12',
      caret: 1,
      revision: 2,
      animated: true,
    });
    act(() => {
      mockNativeProps.onKeypadSelection('12', 0, 1);
      mockNativeProps.onKeypadInput('4', true);
      mockNativeProps.onKeypadInput('8', false);
      mockNativeProps.onKeypadInput(',', false);
      mockNativeProps.onKeypadInput('', false);
      mockNativeProps.onKeypadInput('x', false);
    });
    expect(onSelection).toHaveBeenCalledWith(
      { value: '12', start: 0, end: 1 },
      true,
    );
    expect(input.mock.calls).toEqual([
      [{ type: 'paste', text: '4' }],
      [{ type: 'key', key: '8' }],
      [{ type: 'key', key: '.' }],
      [{ type: 'key', key: 'backspace' }],
    ]);
  });

  it('keeps the real digits and exposes the native selection without the keyboard', () => {
    const { onSelection } = mountEditor(1);
    expect(mockBridgeProps).toMatchObject({
      value: '12',
      selection: { start: 1, end: 1 },
      showSoftInputOnFocus: false,
      disableKeyboardShortcuts: true,
      selectionColor: '#009966',
    });
    const selection = { start: 0, end: 1 };
    act(() =>
      mockBridgeProps?.onSelectionChange({ nativeEvent: { selection } }),
    );
    expect(onSelection).toHaveBeenCalledWith({ value: '12', ...selection });
  });

  it('extracts just the pasted digits when replacing a selection', () => {
    const { input } = mountEditor(0, 1);
    act(() => mockBridgeProps?.onChangeText('5.672'));
    expect(input.mock.calls).toEqual([[{ type: 'paste', text: '5.67' }]]);
  });

  it('reports each physical key once in the middle of the amount', () => {
    const { input } = mountEditor(1);
    act(() => {
      if (os === 'ios')
        mockBridgeProps?.onKeyPress({ nativeEvent: { key: '5' } });
      mockBridgeProps?.onChangeText('152');
      if (os === 'ios')
        mockBridgeProps?.onKeyPress({ nativeEvent: { key: 'Backspace' } });
      mockBridgeProps?.onChangeText('2');
    });
    expect(input.mock.calls).toEqual([
      [{ type: 'key', key: '5' }],
      [{ type: 'key', key: 'backspace' }],
    ]);
  });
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

// OK-69399: back from the recent apps view, Android raised the system
// keyboard for the focused field
it('lets go of the focus while the Android window is away, and takes it back after', () => {
  mockOS = 'android';
  renderAmount(jest.fn(), 'instant');
  act(() => emitWindowFocus('blur'));
  expect(mockField.blur).toHaveBeenCalledTimes(1);
  expect(mockField.focus).not.toHaveBeenCalled();
  act(() => emitWindowFocus('focus'));
  expect(mockField.focus).toHaveBeenCalledTimes(1);
});

it('gives back no focus the field did not have when the Android window left', () => {
  mockOS = 'android';
  mockField.focused = false;
  renderAmount(jest.fn(), 'instant');
  act(() => {
    emitWindowFocus('blur');
    emitWindowFocus('focus');
  });
  expect(mockField.blur).not.toHaveBeenCalled();
  expect(mockField.focus).not.toHaveBeenCalled();
});

it('leaves the field focused on iOS as the window comes and goes', () => {
  renderAmount(jest.fn(), 'instant');
  expect(mockAppStateListeners.size).toBe(0);
});
