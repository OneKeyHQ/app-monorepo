/** @jest-environment jsdom */
import { useCallback, useState } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { sanitizeAmountInputText } from './amountInputTextUtils';
import { useWebAmountEditing } from './useWebAmountEditing';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

function Field({
  initial,
  locked = false,
  refuse = false,
  round = false,
}: {
  initial: string;
  locked?: boolean;
  refuse?: boolean;
  round?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const { container, handleText } = useWebAmountEditing({
    value,
    editable: !locked,
    maxDecimals: round ? undefined : 2,
    trimExcessZeros: true,
    onChangeText(next) {
      const sanitized = sanitizeAmountInputText(next);
      if (refuse || sanitized === undefined) return false;
      setValue(round ? sanitized.replace(/(\.\d\d)\d+$/, '$1') : sanitized);
      return true;
    },
  });
  const change = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      handleText(event.target.value),
    [handleText],
  );
  return (
    <div ref={container}>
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

function insert(input: HTMLInputElement, data: string) {
  const { value, selectionStart, selectionEnd } = input;
  const start = selectionStart ?? 0;
  const next =
    value.slice(0, start) + data + value.slice(selectionEnd ?? start);
  const allowed = fireEvent(
    input,
    new InputEvent('beforeinput', {
      data,
      inputType: 'insertText',
      cancelable: true,
      bubbles: true,
    }),
  );
  if (allowed)
    fireEvent.input(input, {
      target: {
        value: next,
        selectionStart: start + data.length,
        selectionEnd: start + data.length,
      },
    });
}

function shortcut(input: HTMLInputElement, key: string) {
  return fireEvent.keyDown(input, { ctrlKey: true, key });
}

it('restores a rejected ordinary edit without advancing the selection', () => {
  const view = render(<Field initial="123456789012" refuse />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(3, 3);
  insert(input, '9');
  expect(read(input)).toEqual(['123456789012', 3, 3]);
  input.setSelectionRange(2, 3);
  expect(paste(input, '99')).toBe(true);
  fireEvent.input(input, { target: { value: '1299456789012' } });
  expect(read(input)).toEqual(['123456789012', 2, 3]);
});

it('tracks consecutive normalized pastes and supports Ctrl+Y across both', () => {
  const view = render(<Field initial="5" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1000 USDC');
  input.select();
  paste(input, '2000 USDC');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['1000', 0, 4]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1000', 4, 4]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['2000', 4, 4]);
});

it('keeps browser typing on both sides of a replacement and clears redo on a new edit', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  insert(input, '5');
  expect(shortcut(input, 'z')).toBe(true);
  input.select();
  paste(input, '1000 USDC');
  insert(input, '7');
  insert(input, '5');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['1000', 4, 4]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['', 0, 0]);
  shortcut(input, 'y');
  shortcut(input, 'y');
  shortcut(input, 'y');
  expect(read(input)).toEqual(['100075', 6, 6]);
  shortcut(input, 'z');
  insert(input, '2');
  shortcut(input, 'y');
  expect(read(input)).toEqual(['10002', 5, 5]);
});

it('uses the rounded amount accepted by the form for undo and redo', () => {
  const view = render(<Field initial="5" round />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1,234.5678');
  expect(read(input)).toEqual(['1234.56', 7, 7]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1234.56', 7, 7]);
});

function browserHistory(
  input: HTMLInputElement,
  inputType: 'historyUndo' | 'historyRedo',
  value: string,
) {
  expect(
    fireEvent(
      input,
      new InputEvent('beforeinput', {
        inputType,
        cancelable: true,
        bubbles: true,
      }),
    ),
  ).toBe(true);
  fireEvent.input(input, { inputType, target: { value } });
}

it('retains the original edit across browser undo, redo and a formatted paste', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  insert(input, '5');
  browserHistory(input, 'historyUndo', '');
  browserHistory(input, 'historyRedo', '5');
  input.select();
  paste(input, '1000 USDC');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['', 0, 0]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['5', 1, 1]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1000', 4, 4]);
});

it('keeps earlier edits when a formatted paste replaces browser redo', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  insert(input, '5');
  input.setSelectionRange(0, 0);
  insert(input, '4');
  browserHistory(input, 'historyUndo', '5');
  input.select();
  paste(input, '1000 USDC');
  shortcut(input, 'z');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['', 0, 0]);
  shortcut(input, 'y');
  shortcut(input, 'y');
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1000', 4, 4]);
});

it('tracks an input-only browser undo that splits a typing group', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  insert(input, '5');
  insert(input, '6');
  fireEvent.input(input, { inputType: 'historyUndo', target: { value: '5' } });
  input.select();
  paste(input, '1000 USDC');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['', 0, 0]);
});

it('preserves a correction undone and redone by the browser as one step after paste', () => {
  const view = render(<Field initial="12" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(2, 2);
  insert(input, '3');
  fireEvent(
    input,
    new InputEvent('beforeinput', {
      inputType: 'deleteContentBackward',
      cancelable: true,
      bubbles: true,
    }),
  );
  fireEvent.input(input, { target: { value: '12' } });
  insert(input, '4');
  fireEvent.input(input, {
    inputType: 'historyUndo',
    target: { value: '123', selectionStart: 2, selectionEnd: 3 },
  });
  browserHistory(input, 'historyRedo', '124');

  input.select();
  paste(input, '1000 USDC');
  shortcut(input, 'z');
  expect(read(input)).toEqual(['124', 0, 3]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['123', 2, 3]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['12', 2, 2]);
  shortcut(input, 'y');
  shortcut(input, 'y');
  expect(read(input)).toEqual(['124', 3, 3]);
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1000', 4, 4]);
});

it.each(['，', '。'])(
  'pastes %s as a decimal separator and preserves the caret',
  (separator) => {
    const view = render(<Field initial="" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    expect(paste(input, `${separator}5`)).toBe(false);
    expect(read(input)).toEqual(['0.5', 3, 3]);
    input.select();
    expect(paste(input, `1${separator}5`)).toBe(false);
    expect(read(input)).toEqual(['1.5', 3, 3]);
    input.setSelectionRange(1, 2);
    paste(input, `${separator}2`);
    expect(read(input)).toEqual(['1.25', 3, 3]);
  },
);

it.each([
  ['', '0.5'],
  ['12', '12.5'],
])(
  'pastes a leading comma fraction after "%s" in English',
  (initial, expected) => {
    const view = render(<Field initial={initial} />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(initial.length, initial.length);
    expect(paste(input, ',5')).toBe(false);
    expect(read(input)).toEqual([expected, expected.length, expected.length]);
  },
);

it('interprets one comma as decimal before applying precision', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  paste(input, '1,5');
  expect(read(input)).toEqual(['1.5', 3, 3]);
  input.select();
  paste(input, ',5,000');
  expect(read(input)).toEqual(['1.5', 0, 3]);
  paste(input, '1,234');
  expect(read(input)).toEqual(['1.5', 0, 3]);
});

it('keeps zero-prefixed comma fractions subject to the field precision', () => {
  const view = render(<Field initial="" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  paste(input, '0,125');
  expect(read(input)).toEqual(['', 0, 0]);
  paste(input, '0,50');
  expect(read(input)).toEqual(['0.50', 4, 4]);
});

it.each(['，1,234', '。1,234', ' ，1,234', '0,125,000'])(
  'keeps the amount and selection on ambiguous paste %s',
  (text) => {
    const view = render(<Field initial="123" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(1, 2);
    paste(input, text);
    expect(read(input)).toEqual(['123', 1, 2]);
  },
);

it('keeps undo and redo while locking the same draft', () => {
  const view = render(<Field initial="5" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1,000,000');
  const lock = () => {
    view.rerender(<Field initial="5" locked />);
    expect(shortcut(input, 'z')).toBe(true);
    view.rerender(<Field initial="5" />);
  };
  lock();
  shortcut(input, 'z');
  expect(read(input)).toEqual(['5', 0, 1]);
  lock();
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1000000', 7, 7]);
});

it.each([
  ['7', '10000007'],
  ['7,5', '10000007.5'],
])(
  'keeps one composition step through %s after a normalized paste',
  (final, expected) => {
    const view = render(<Field initial="5" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.select();
    paste(input, '1,000,000');
    fireEvent.compositionStart(input);
    for (const data of ['6', final]) {
      const event = new InputEvent('beforeinput', {
        data,
        inputType: 'insertCompositionText',
        isComposing: true,
        cancelable: false,
        bubbles: true,
      });
      expect(fireEvent(input, event)).toBe(true);
      fireEvent.input(input, {
        data,
        isComposing: true,
        inputType: 'insertCompositionText',
        target: { value: `1000000${data}` },
      });
    }
    fireEvent.compositionEnd(input, { data: final });
    expect(input.value).toBe(expected);
    shortcut(input, 'z');
    expect(read(input)).toEqual(['1000000', 7, 7]);
    shortcut(input, 'z');
    expect(read(input)).toEqual(['5', 0, 1]);
    shortcut(input, 'y');
    shortcut(input, 'y');
    expect(read(input)).toEqual([expected, expected.length, expected.length]);
  },
);

it('keeps earlier edits when a browser edit cannot be cancelled', () => {
  const view = render(<Field initial="5" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1,000,000');
  fireEvent(
    input,
    new InputEvent('beforeinput', {
      inputType: 'insertReplacementText',
      bubbles: true,
      cancelable: false,
    }),
  );
  fireEvent.input(input, { target: { value: '10000007' } });
  shortcut(input, 'z');
  expect(input.value).toBe('1000000');
  shortcut(input, 'z');
  expect(input.value).toBe('5');
});

it.each([false, true])(
  'collapses a selection after rounding to the current value (render %s)',
  async (renderAgain) => {
    const view = render(<Field initial="1234.56" round />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.select();
    expect(paste(input, '1,234.569')).toBe(false);
    if (renderAgain) view.rerender(<Field initial="1234.56" round />);
    await Promise.resolve();
    expect(read(input)).toEqual(['1234.56', 7, 7]);
    shortcut(input, 'z');
    expect(read(input)).toEqual(['1234.56', 7, 7]);
  },
);

it('keeps an explicitly refused rounded edit selected', async () => {
  const view = render(<Field initial="1234.56" round refuse />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1,234.569');
  await Promise.resolve();
  expect(read(input)).toEqual(['1234.56', 0, 7]);
});

it.each(['.', ','])(
  'pastes %s after an integer like the decimal key',
  (mark) => {
    const view = render(<Field initial="5" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(1, 1);
    if (paste(input, mark))
      fireEvent.input(input, { target: { value: `5${mark}` } });
    expect(read(input)).toEqual(['5.', 2, 2]);
  },
);
