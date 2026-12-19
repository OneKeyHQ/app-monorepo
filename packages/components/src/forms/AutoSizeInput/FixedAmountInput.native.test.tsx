/** @jest-environment jsdom */
import { useState } from 'react';

import { act, render } from '@testing-library/react';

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
jest.mock('../../primitives/Stack', () => ({ Stack: 'div' }));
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
  act(() => mockField.onKeypadInput?.(',', false));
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
