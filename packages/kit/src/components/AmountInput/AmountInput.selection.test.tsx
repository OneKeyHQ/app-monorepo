import type { ReactNode } from 'react';

import { AmountInput } from '.';

import { act, render } from '@testing-library/react-native';

type ISelectionEvent = {
  nativeEvent: { selection: { start: number; end: number } };
};

let mockIsAndroid = true;
let mockInputProps: {
  value?: string;
  onChangeText?: (text: string) => void;
  selection?: { start: number; end: number };
  onSelectionChange?: (event: ISelectionEvent) => void;
  onFocus?: (event: unknown) => void;
  onBlur?: (event: unknown) => void;
} = {};

// Every '@onekeyhq/components/...' path maps to one Jest module, so the
// shared input styles are mocked here as well
jest.mock('@onekeyhq/components', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    getSharedInputStyles: () => ({}),
    Icon: () => null,
    Image: () => null,
    Input: (props: typeof mockInputProps) => {
      mockInputProps = props;
      return null;
    },
    NumberSizeableText: () => null,
    Popover: Pass,
    SizableText: Pass,
    Skeleton: () => null,
    Stack: Pass,
    XStack: Pass,
    getFontSize: () => 32,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('../LetterAvatar', () => ({ LetterAvatar: () => null }));
jest.mock('../SpinningIcon', () => ({ SpinningIcon: () => null }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    get isNativeAndroid() {
      return mockIsAndroid;
    },
  },
}));

const selectAll: ISelectionEvent = {
  nativeEvent: { selection: { start: 0, end: 2 } },
};

it('keeps the Android balance labels under the same parent as the action returns', () => {
  mockIsAndroid = true;
  const onPress = jest.fn();
  const input = (actionLoading: boolean) => (
    <AmountInput
      value="12"
      onChange={jest.fn()}
      balanceProps={{ value: '20', testID: 'balance', actionLoading, onPress }}
    />
  );
  const view = render(input(true));
  const balance = () => view.UNSAFE_root.findByProps({ testID: 'balance' });
  expect(balance().props.collapsable).toBe(false);
  expect(balance().props.onPress).toBeUndefined();
  view.rerender(input(false));
  expect(balance().props.collapsable).toBe(false);
  expect(balance().props.onPress).toBe(onPress);
});

// A field that tracks the Android selection itself still tells its owner:
// the in-app keypad's field moves the caret back to the amount's end with it
describe('AmountInput selection', () => {
  beforeEach(() => {
    mockInputProps = {};
  });

  it('passes the selection on to its owner on Android, as it tracks it', () => {
    mockIsAndroid = true;
    const onSelectionChange = jest.fn();
    render(
      <AmountInput
        value="12"
        onChange={jest.fn()}
        inputProps={{ onSelectionChange }}
      />,
    );
    mockInputProps.onSelectionChange?.(selectAll);
    expect(onSelectionChange).toHaveBeenCalledWith(selectAll);
  });

  it('does not replay a previous Android caret over an externally filled amount', () => {
    mockIsAndroid = true;
    const input = (value: string) => (
      <AmountInput useNativeSelection value={value} onChange={jest.fn()} />
    );
    const view = render(input('1'));
    act(() => mockInputProps.onFocus?.({}));
    view.rerender(input('1.332284673677352793'));
    expect(mockInputProps.selection).toBeUndefined();
  });

  it('leaves the selection to its owner elsewhere', () => {
    mockIsAndroid = false;
    const onSelectionChange = jest.fn();
    render(
      <AmountInput
        value="12"
        onChange={jest.fn()}
        inputProps={{ onSelectionChange }}
      />,
    );
    expect(mockInputProps.onSelectionChange).toBe(onSelectionChange);
  });
});

// OK-69770: the in-app keypad sets the amount from code and types at its end. The field holds the Android caret, and
// one held for an earlier amount stayed put: at the start of an empty amount while the digits went in after it.
describe('AmountInput caret under the in-app keypad on Android', () => {
  const keypadInput = { showSoftInputOnFocus: false };
  const caretAt = (start: number, end = start) => ({ start, end });

  beforeEach(() => {
    mockIsAndroid = true;
    mockInputProps = {};
  });

  it('follows the amount the keys type to its end', () => {
    const { rerender } = render(
      <AmountInput value="" onChange={jest.fn()} inputProps={keypadInput} />,
    );
    act(() => mockInputProps.onFocus?.({}));
    expect(mockInputProps.selection).toEqual(caretAt(0));
    for (const amount of ['2', '25', '256', '25.', '25.6']) {
      rerender(
        <AmountInput
          value={amount}
          onChange={jest.fn()}
          inputProps={keypadInput}
        />,
      );
      expect(mockInputProps.selection).toEqual(caretAt(amount.length));
    }
  });

  it('leaves a caret the person places until the keys change the amount', () => {
    const { rerender } = render(
      <AmountInput value="25" onChange={jest.fn()} inputProps={keypadInput} />,
    );
    act(() => mockInputProps.onFocus?.({}));
    act(() =>
      mockInputProps.onSelectionChange?.({
        nativeEvent: { selection: caretAt(0, 1) },
      }),
    );
    expect(mockInputProps.selection).toEqual(caretAt(0, 1));
    rerender(
      <AmountInput value="256" onChange={jest.fn()} inputProps={keypadInput} />,
    );
    expect(mockInputProps.selection).toEqual(caretAt(3));
  });

  it('puts a field it lets go of back at the start', () => {
    const { rerender } = render(
      <AmountInput value="25" onChange={jest.fn()} inputProps={keypadInput} />,
    );
    act(() => mockInputProps.onFocus?.({}));
    act(() => mockInputProps.onBlur?.({}));
    rerender(
      <AmountInput value="256" onChange={jest.fn()} inputProps={keypadInput} />,
    );
    expect(mockInputProps.selection).toEqual(caretAt(0));
  });

  it('leaves the caret where the system keyboard puts it', () => {
    const { rerender } = render(
      <AmountInput value="25" onChange={jest.fn()} />,
    );
    act(() => mockInputProps.onFocus?.({}));
    act(() =>
      mockInputProps.onSelectionChange?.({
        nativeEvent: { selection: caretAt(1) },
      }),
    );
    rerender(<AmountInput value="215" onChange={jest.fn()} />);
    expect(mockInputProps.selection).toEqual(caretAt(1));
  });
});

it('keeps the native system field on the original text callback', () => {
  const onChange = jest.fn();
  render(<AmountInput value="1.25" onChange={onChange} />);
  expect(mockInputProps.value).toBe('1.25');
  expect(mockInputProps.onChangeText).toBe(onChange);
});
