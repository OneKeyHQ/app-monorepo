/** @jest-environment jsdom */

import type { FocusEvent, ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import {
  useAmountEditor,
  useAmountInputEditor,
} from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { StakingAmountInput } from './StakingAmountInput';

type IAppStateHandler = () => void;
const mockAppStateHandlers = new Map<string, Set<IAppStateHandler>>();
const mockSetSelection = jest.fn();
const mockField = { setSelection: mockSetSelection };
const mockCurrentlyFocusedInput = jest.fn<unknown, []>(() => null);
const mockBlurTextInput = jest.fn();
const mockFocusTextInput = jest.fn();

function emitAppState(type: string) {
  mockAppStateHandlers.get(type)?.forEach((handler) => handler());
}

type IMockSelectionChange = (event: {
  nativeEvent: { selection: { start: number; end: number } };
}) => void;
let mockOnSelectionChange: IMockSelectionChange | undefined;

function MockAmountInput({
  inputProps,
  keypad,
}: {
  keypad?: { onFocus?: () => void; onBlur?: () => void };
  inputProps: {
    onFocus?: () => void;
    onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
    onSelectionChange?: IMockSelectionChange;
  };
}) {
  mockOnSelectionChange = inputProps.onSelectionChange;
  return (
    <input
      data-testid="amount-input"
      onFocus={keypad?.onFocus ?? inputProps.onFocus}
      onBlur={keypad?.onBlur ?? inputProps.onBlur}
    />
  );
}

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (type: string, handler: IAppStateHandler) => {
      const handlers = mockAppStateHandlers.get(type) ?? new Set();
      handlers.add(handler);
      mockAppStateHandlers.set(type, handlers);
      return { remove: () => handlers.delete(handler) };
    },
  },
  InputAccessoryView: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
  TextInput: {
    State: {
      currentlyFocusedInput: () => mockCurrentlyFocusedInput(),
      blurTextInput: (field: unknown) => {
        mockBlurTextInput(field);
      },
      focusTextInput: (field: unknown) => {
        mockFocusTextInput(field);
      },
    },
  },
}));

jest.mock('@onekeyhq/components', () => {
  function Container({ children }: { children?: ReactNode }) {
    return <div>{children}</div>;
  }
  return {
    AnimatePresence: Container,
    SizableText: Container,
    XStack: Container,
    YStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/components/AmountInput', () => ({
  AmountInput: MockAmountInput,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({
    buildKeyboardPressProps: () => ({}),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/PercentageStageOnKeyboard',
  () => ({ PercentageStageOnKeyboard: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Swap/components/SwapPercentageStageBadge',
  () => ({ __esModule: true, default: () => null }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: false,
    isNativeIOSPhone: false,
    isNativeAndroid: true,
  },
}));

let currentEditor: ReturnType<typeof useAmountInputEditor>;
function TestAmount(props: {
  inAppKeypad?: boolean;
  onKeypadFocusChange?: (focused: boolean) => void;
  onBlur?: () => void;
}) {
  currentEditor = useAmountInputEditor('12');
  return (
    <StakingAmountInput
      inputProps={props.inAppKeypad ? currentEditor.inputProps : undefined}
      title="Amount"
      value="12"
      onSelectPercentageStage={jest.fn()}
      {...props}
    />
  );
}

function renderAmount(props: Parameters<typeof TestAmount>[0]) {
  return render(<TestAmount {...props} />);
}

// OK-69465: a form whose in-app keypad comes up only for the amount follows
// the field's focus, and on Android the field never lets the window's return
// raise the system keyboard (as Send's amount, OK-69399)
describe('StakingAmountInput on the in-app keypad', () => {
  beforeEach(() => {
    mockAppStateHandlers.clear();
    mockSetSelection.mockReset();
    mockBlurTextInput.mockReset();
    mockFocusTextInput.mockReset();
    mockCurrentlyFocusedInput.mockReset().mockReturnValue(null);
    mockOnSelectionChange = undefined;
    platformEnv.isNativeAndroid = true;
  });

  function selectAmount(start: number, end: number) {
    act(() =>
      mockOnSelectionChange?.({ nativeEvent: { selection: { start, end } } }),
    );
  }

  it('lets the native field own window refocus and forwards explicit blur to the form', () => {
    const focus = jest.fn();
    const blur = jest.fn();
    function NativeForm() {
      const editor = useAmountEditor('1.0');
      return (
        <StakingAmountInput
          title="Amount"
          value="1.0"
          inAppKeypad
          keypad={{ editor, maxDecimals: 2 }}
          onKeypadFocusChange={focus}
          onBlur={blur}
          onSelectPercentageStage={jest.fn()}
        />
      );
    }
    const view = render(<NativeForm />);
    const field = view.getByTestId('amount-input');
    fireEvent.focus(field);
    expect(focus).toHaveBeenLastCalledWith(true);
    expect(mockAppStateHandlers.get('blur')?.size ?? 0).toBe(0);
    act(() => emitAppState('blur'));
    act(() => emitAppState('focus'));
    expect(blur).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(focus).toHaveBeenLastCalledWith(false);
    expect(blur).toHaveBeenCalledTimes(1);
  });

  it('replaces selected digits without forcing the caret to the end', () => {
    const view = renderAmount({ inAppKeypad: true });
    fireEvent.focus(view.getByTestId('amount-input'));
    mockCurrentlyFocusedInput.mockReturnValue(mockField);
    selectAmount(0, 2);
    expect(mockSetSelection).not.toHaveBeenCalled();
    act(() => {
      expect(currentEditor.editor.applyKey('12', '3')).toEqual({
        status: 'accepted',
        value: '3',
      });
    });
  });

  it('leaves the caret alone off focus and for the system keyboard', () => {
    mockCurrentlyFocusedInput.mockReturnValue(mockField);
    const view = renderAmount({
      inAppKeypad: true,
      onKeypadFocusChange: jest.fn(),
    });
    // A field that isn't focused (the selection a blur leaves behind)
    selectAmount(0, 0);
    expect(mockSetSelection).not.toHaveBeenCalled();
    view.unmount();

    renderAmount({});
    expect(mockOnSelectionChange).toBeUndefined();
  });

  it('reports the focus that raises and lowers the keypad', () => {
    const onKeypadFocusChange = jest.fn();
    const view = renderAmount({ inAppKeypad: true, onKeypadFocusChange });
    const input = view.getByTestId('amount-input');
    fireEvent.focus(input);
    expect(onKeypadFocusChange).toHaveBeenLastCalledWith(true);
    fireEvent.blur(input);
    expect(onKeypadFocusChange).toHaveBeenLastCalledWith(false);
  });

  it('lets go of the focus while the window is away and takes it back, keeping the keypad up', () => {
    const onKeypadFocusChange = jest.fn();
    const view = renderAmount({ inAppKeypad: true, onKeypadFocusChange });
    const input = view.getByTestId('amount-input');
    fireEvent.focus(input);
    mockCurrentlyFocusedInput.mockReturnValue(mockField);
    selectAmount(1, 1);
    onKeypadFocusChange.mockClear();

    act(() => emitAppState('blur'));
    expect(mockBlurTextInput).toHaveBeenCalledWith(mockField);
    // The blur that follows doesn't lower the keypad
    fireEvent.blur(input);
    expect(onKeypadFocusChange).not.toHaveBeenCalledWith(false);

    act(() => emitAppState('focus'));
    expect(mockFocusTextInput).toHaveBeenCalledWith(mockField);
    expect(mockSetSelection).toHaveBeenCalledWith(1, 1);
    fireEvent.focus(input);
    fireEvent.blur(input);
    // Once back, a blur lowers it again
    expect(onKeypadFocusChange).toHaveBeenLastCalledWith(false);
  });

  // The form tidies the amount on blur (1.0 → 1): the window's blur would turn
  // a 1.0 being typed into 1, and the 5 typed after coming back into 15
  it("keeps the window's blur from the form so the amount stays as typed", () => {
    const onBlur = jest.fn();
    const view = renderAmount({
      inAppKeypad: true,
      onKeypadFocusChange: jest.fn(),
      onBlur,
    });
    const input = view.getByTestId('amount-input');
    fireEvent.focus(input);
    mockCurrentlyFocusedInput.mockReturnValue(mockField);

    act(() => emitAppState('blur'));
    fireEvent.blur(input);
    expect(onBlur).not.toHaveBeenCalled();

    act(() => emitAppState('focus'));
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('leaves a field the window left without focus alone', () => {
    renderAmount({ inAppKeypad: true, onKeypadFocusChange: jest.fn() });
    act(() => emitAppState('blur'));
    act(() => emitAppState('focus'));
    expect(mockBlurTextInput).not.toHaveBeenCalled();
    expect(mockFocusTextInput).not.toHaveBeenCalled();
  });

  it('listens to the window only for the in-app keypad on Android', () => {
    renderAmount({ inAppKeypad: false });
    expect(mockAppStateHandlers.get('blur')?.size ?? 0).toBe(0);
    platformEnv.isNativeAndroid = false;
    renderAmount({ inAppKeypad: true });
    expect(mockAppStateHandlers.get('blur')?.size ?? 0).toBe(0);
  });
});
