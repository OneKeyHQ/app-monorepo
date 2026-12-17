import type { ReactNode } from 'react';

import { AmountInput } from '.';

import { render } from '@testing-library/react-native';

type ISelectionEvent = {
  nativeEvent: { selection: { start: number; end: number } };
};

let mockIsAndroid = true;
let mockInputProps: {
  selection?: { start: number; end: number };
  onSelectionChange?: (event: ISelectionEvent) => void;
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
