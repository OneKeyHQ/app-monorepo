/** @jest-environment jsdom */
import { useCallback, useState } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { useWebAmountEditing } from './useWebAmountEditing';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

function Field({
  initial,
  locked = false,
  refuse = false,
}: {
  initial: string;
  locked?: boolean;
  refuse?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const ref = useWebAmountEditing({
    value,
    editable: !locked,
    maxDecimals: 2,
    trimExcessZeros: true,
    onChangeText(next) {
      if (refuse) return false;
      setValue(next);
      return true;
    },
  });
  const change = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      setValue(event.target.value),
    [],
  );
  return (
    <div ref={ref}>
      <input readOnly={locked} value={value} onChange={change} />
    </div>
  );
}

function paste(input: HTMLInputElement, text: string) {
  return fireEvent.paste(input, { clipboardData: { getData: () => text } });
}

function read(input: HTMLInputElement) {
  return [input.value, input.selectionStart, input.selectionEnd];
}

it('undoes and redoes a formatted replacement with its selection', () => {
  const view = render(<Field initial="123" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(0, 3);
  expect(paste(input, '456.7800')).toBe(false);
  expect(read(input)).toEqual(['456.78', 6, 6]);
  fireEvent.keyDown(input, { key: 'z', ctrlKey: true });
  expect(read(input)).toEqual(['123', 0, 3]);
  fireEvent.keyDown(input, { key: 'Z', metaKey: true, shiftKey: true });
  expect(read(input)).toEqual(['456.78', 6, 6]);
});

it('preserves the original range when a paste exceeds precision or the form refuses it', () => {
  const view = render(<Field initial="123.45" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(4, 6);
  expect(paste(input, '4510')).toBe(false);
  expect(paste(input, '-5')).toBe(false);
  view.rerender(<Field initial="123.45" refuse />);
  expect(paste(input, '600')).toBe(false);
  expect(read(input)).toEqual(['123.45', 4, 6]);
  view.rerender(<Field initial="123.45" />);
  paste(input, '600');
  expect(read(input)).toEqual(['123.60', 6, 6]);
});

it('leaves ordinary browser edits and unfinished composition alone', () => {
  const view = render(<Field initial="12" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(1, 1);
  const before = (data: string, isComposing = false) =>
    fireEvent(
      input,
      new InputEvent('beforeinput', {
        data,
        isComposing,
        inputType: 'insertText',
        cancelable: true,
        bubbles: true,
      }),
    );
  expect(before('9')).toBe(true);
  expect(paste(input, '34')).toBe(true);
  expect(before('。', true)).toBe(true);
  expect(read(input)).toEqual(['12', 1, 1]);
  expect(before(',')).toBe(false);
  expect(read(input)).toEqual(['1.2', 2, 2]);
  view.rerender(<Field initial="12" locked />);
  expect(fireEvent.keyDown(input, { key: 'z', ctrlKey: true })).toBe(true);
  expect(read(input)).toEqual(['1.2', 2, 2]);
});
