/** @jest-environment jsdom */
import { useCallback, useState } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { exceedsEditPrecision, formatAmountInput } from './amountEditor';
import { sanitizeAmountInputText } from './amountInputTextUtils';
import { useWebAmountEditing } from './useWebAmountEditing';

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));

function Field({
  initial,
  keyboardType,
  maxDecimals = 2,
  locked = false,
  refuse = false,
  round = false,
  commitIdenticalPaste,
  onCommit,
}: {
  initial: string;
  keyboardType?: 'number-pad' | 'decimal-pad';
  maxDecimals?: number;
  locked?: boolean;
  refuse?: boolean;
  round?: boolean;
  commitIdenticalPaste?: boolean;
  onCommit?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const { container, handleText } = useWebAmountEditing({
    value: formatAmountInput(value),
    editable: !locked,
    keyboardType,
    maxDecimals: round ? undefined : maxDecimals,
    trimExcessZeros: true,
    commitIdenticalPaste,
    onChangeText(next) {
      const sanitized = sanitizeAmountInputText(next);
      if (
        refuse ||
        sanitized === undefined ||
        (!round && exceedsEditPrecision(value, sanitized, maxDecimals))
      )
        return false;
      onCommit?.(sanitized);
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
      <input
        readOnly={locked}
        value={formatAmountInput(value)}
        onChange={change}
      />
    </div>
  );
}

function paste(input: HTMLInputElement, text: string) {
  return fireEvent.paste(input, { clipboardData: { getData: () => text } });
}

function read(input: HTMLInputElement) {
  return [input.value, input.selectionStart, input.selectionEnd];
}

it('commits an identical Send paste once and keeps undo and redo intact', () => {
  const onCommit = jest.fn();
  const view = render(
    <Field initial="8" commitIdenticalPaste onCommit={onCommit} />,
  );
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '1,250');
  input.select();
  onCommit.mockClear();
  expect(paste(input, '1250')).toBe(false);
  expect(onCommit.mock.calls).toEqual([['1250']]);
  expect(read(input)).toEqual(['1250', 4, 4]);
  shortcut(input, 'z');
  expect(read(input)).toEqual(['8', 0, 1]);
  input.select();
  paste(input, '8');
  shortcut(input, 'y');
  expect(read(input)).toEqual(['1250', 4, 4]);
});

it('commits a localized Send replacement but ignores rejected and grouping-only pastes', () => {
  const previous = appLocale.intl.locale;
  appLocale.intl.locale = 'de';
  try {
    const onCommit = jest.fn();
    const view = render(
      <Field initial="1.25" commitIdenticalPaste onCommit={onCommit} />,
    );
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(4, 4);
    paste(input, '.');
    input.select();
    paste(input, '1,259');
    expect(onCommit).not.toHaveBeenCalled();
    expect(read(input)).toEqual(['1,25', 0, 4]);
    paste(input, '1,2500');
    expect(onCommit.mock.calls).toEqual([['1.25']]);
    expect(read(input)).toEqual(['1,25', 4, 4]);
  } finally {
    appLocale.intl.locale = previous;
  }
});

it('leaves identical pastes silent by default and keeps rejected replacements selected', () => {
  const onCommit = jest.fn();
  const view = render(<Field initial="125" onCommit={onCommit} />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.select();
  paste(input, '125');
  expect(onCommit).not.toHaveBeenCalled();
  expect(read(input)).toEqual(['125', 3, 3]);
  view.rerender(<Field initial="125" commitIdenticalPaste refuse />);
  input.setSelectionRange(1, 2);
  paste(input, '2');
  expect(read(input)).toEqual(['125', 1, 2]);
});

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
  insert(input, '.');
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

it.each([
  ['de', '.', ','],
  ['en-US', ',', '.'],
  ['fr-FR', '.', ','],
])(
  'treats either typed decimal key as a decimal in %s',
  (locale, other, local) => {
    const previous = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      const onCommit = jest.fn();
      const input = render(<Field initial="5" onCommit={onCommit} />).getByRole(
        'textbox',
      ) as HTMLInputElement;
      input.setSelectionRange(1, 1);
      for (const key of [other, '1', '2']) insert(input, key);
      expect(read(input)).toEqual([`5${local}12`, 4, 4]);
      expect(onCommit).toHaveBeenLastCalledWith('5.12');
      insert(input, local);
      insert(input, '3');
      expect(read(input)).toEqual([`5${local}12`, 4, 4]);
      input.setSelectionRange(1, 2);
      insert(input, other);
      expect(read(input)).toEqual([`5${local}12`, 2, 2]);
      shortcut(input, 'z');
      expect(input.value).toBe(`5${local}`);
      shortcut(input, 'y');
      expect(input.value).toBe(`5${local}12`);
      input.select();
      paste(input, `5${other}12`);
      expect(input.value).toBe(locale === 'fr-FR' ? '5,12' : '512');
    } finally {
      appLocale.intl.locale = previous;
    }
  },
);

it.each([true, false])(
  'normalizes a non-cancelable decimal key (beforeinput=%s)',
  (before) => {
    const input = render(<Field initial="5" />).getByRole(
      'textbox',
    ) as HTMLInputElement;
    input.setSelectionRange(1, 1);
    const event = { inputType: 'insertText', data: ',', bubbles: true };
    if (before) fireEvent(input, new InputEvent('beforeinput', event));
    fireEvent.input(input, { ...event, target: { value: '5,' } });
    expect(read(input)).toEqual(['5.', 2, 2]);
  },
);

function forwardDelete(input: HTMLInputElement) {
  return fireEvent(
    input,
    new InputEvent('beforeinput', {
      inputType: 'deleteContentForward',
      cancelable: true,
      bubbles: true,
    }),
  );
}

it.each([
  ['102', 0, 0, '2'],
  ['12003', 0, 2, '3'],
  ['0.05', 1, 1, '5'],
] as const)(
  'normalizes forward deletion in %s and restores the original selection on undo',
  (initial, start, end, expected) => {
    const view = render(<Field initial={initial} />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(start, end);
    expect(forwardDelete(input)).toBe(false);
    expect(read(input)).toEqual([expected, 0, 0]);
    shortcut(input, 'z');
    expect(read(input)).toEqual([initial, start, end]);
    shortcut(input, 'y');
    expect(read(input)).toEqual([expected, 0, 0]);
  },
);

it('keeps Delete at the end inert and leaves ordinary forward deletions to the browser', () => {
  const view = render(<Field initial="102" />);
  const input = view.getByRole('textbox') as HTMLInputElement;
  input.setSelectionRange(3, 3);
  forwardDelete(input);
  expect(read(input)).toEqual(['102', 3, 3]);
  input.setSelectionRange(1, 1);
  expect(forwardDelete(input)).toBe(true);
  input.select();
  expect(paste(input, '02')).toBe(false);
  expect(read(input)).toEqual(['102', 0, 3]);
});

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
  paste(input, '1,000');
  input.select();
  paste(input, '2,000');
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
  paste(input, '1,000');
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
  paste(input, '1,000');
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
  paste(input, '1,000');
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
  paste(input, '1,000');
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
  paste(input, '1,000');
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

it.each([
  '，',
  '。',
  '，1,234',
  '。1,234',
  ' ，1,234',
  '5.125。',
  '1,250 USDC',
])('keeps the selection on invalid paste %s', (text) => {
  const input = render(<Field initial="123" />).getByRole(
    'textbox',
  ) as HTMLInputElement;
  input.setSelectionRange(1, 2);
  paste(input, text);
  expect(read(input)).toEqual(['123', 1, 2]);
});
it.each([
  ['', '5'],
  ['12', '125'],
])(
  'ignores a leading grouping comma after %s in English',
  (initial, expected) => {
    const input = render(<Field initial={initial} />).getByRole(
      'textbox',
    ) as HTMLInputElement;
    input.setSelectionRange(initial.length, initial.length);
    paste(input, ',5');
    expect(read(input)).toEqual([expected, expected.length, expected.length]);
  },
);
it('strips only English grouping and rejects leading zeros in complete amounts', () => {
  const input = render(<Field initial="86" />).getByRole(
    'textbox',
  ) as HTMLInputElement;
  for (const invalid of ['0,125', '0,50', '0,125,000']) {
    input.select();
    paste(input, invalid);
    expect(read(input)).toEqual(['86', 0, 2]);
  }
  for (const [raw, value] of [
    ['1,5', '15'],
    [',5,000', '5000'],
    ['1,234', '1234'],
  ]) {
    input.select();
    paste(input, raw);
    expect(read(input)).toEqual([value, value.length, value.length]);
  }
});
it('keeps localized editable text through a grouped paste, typing, undo and redo', () => {
  const { locale } = appLocale.intl;
  try {
    appLocale.intl.locale = 'de';
    const input = render(<Field initial="1.2" />).getByRole(
      'textbox',
    ) as HTMLInputElement;
    expect(input.value).toBe('1,2');
    input.select();
    paste(input, '1.250,5');
    expect(read(input)).toEqual(['1250,5', 6, 6]);
    insert(input, '6');
    expect(read(input)).toEqual(['1250,56', 7, 7]);
    shortcut(input, 'z');
    shortcut(input, 'z');
    expect(read(input)).toEqual(['1,2', 0, 3]);
    shortcut(input, 'y');
    expect(read(input)).toEqual(['1250,5', 6, 6]);
  } finally {
    appLocale.intl.locale = locale;
  }
});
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
  ['7,5', '100000075'],
  ['7.5', '10000007.5'],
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
  'distinguishes the local decimal key from a group mark after 5 (%s)',
  (mark) => {
    const view = render(<Field initial="5" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.setSelectionRange(1, 1);
    if (paste(input, mark))
      fireEvent.input(input, { target: { value: `5${mark}` } });
    expect(read(input)).toEqual(mark === '.' ? ['5.', 2, 2] : ['5', 1, 1]);
  },
);

it('never replays a localized undo entry after switching regions', () => {
  const original = appLocale.intl.locale;
  try {
    const view = render(<Field initial="1.25" />);
    const input = view.getByRole('textbox') as HTMLInputElement;
    input.select();
    paste(input, '1,250');
    expect(input.value).toBe('1250');
    appLocale.intl.locale = 'de';
    view.rerender(<Field initial="1.25" />);
    shortcut(input, 'z');
    expect(input.value).toBe('1250');
  } finally {
    appLocale.intl.locale = original;
  }
});

it.each(['en-US', 'de'])(
  'rejects non-digits before parsing a number-pad paste in %s',
  (locale) => {
    const previous = appLocale.intl.locale;
    appLocale.intl.locale = locale;
    try {
      const onCommit = jest.fn();
      const view = render(
        <Field initial="123" keyboardType="number-pad" onCommit={onCommit} />,
      );
      const input = view.getByRole('textbox') as HTMLInputElement;
      input.setSelectionRange(1, 2);
      for (const text of [
        '1,5',
        '1.5',
        '1,000',
        '1.000',
        '1 000',
        '.',
        ',',
        '-1',
        '12 sats',
      ]) {
        expect(paste(input, text)).toBe(false);
        expect(read(input)).toEqual(['123', 1, 2]);
      }
      insert(input, ',');
      insert(input, '.');
      expect(read(input)).toEqual(['123', 1, 2]);
      expect(onCommit).not.toHaveBeenCalled();
      // Unmodified digits use the browser's normal paste and input events.
      expect(paste(input, '05')).toBe(true);
      fireEvent.input(input, { target: { value: '1053' } });
      expect(input.value).toBe('1053');
      view.rerender(
        <Field initial="123" keyboardType="decimal-pad" onCommit={onCommit} />,
      );
      input.select();
      for (const key of '1.5') insert(input, key);
      expect(onCommit).toHaveBeenLastCalledWith('1.5');
    } finally {
      appLocale.intl.locale = previous;
    }
  },
);

it.each([
  { data: ',', before: true },
  { data: ',', before: false },
  { data: '.', before: true },
  { data: '.', before: false },
])(
  'places the caret after a leading $data when beforeinput is not cancelable or missing ($before)',
  ({ data, before }) => {
    const input = render(<Field initial="12" maxDecimals={3} />).getByRole(
      'textbox',
    ) as HTMLInputElement;
    input.setSelectionRange(0, 0);
    const event = { inputType: 'insertText', data, bubbles: true };
    if (before) fireEvent(input, new InputEvent('beforeinput', event));
    input.setRangeText(data, 0, 0);
    input.setSelectionRange(1, 1);
    fireEvent.input(input, event);
    expect(read(input)).toEqual(['0.12', 2, 2]);
    shortcut(input, 'z');
    expect(read(input)).toEqual(['12', 0, 0]);
    shortcut(input, 'y');
    expect(read(input)).toEqual(['0.12', 2, 2]);
    insert(input, '5');
    expect(input.value).toBe('0.512');
  },
);

it.each([
  ['en-US', '.', false],
  ['de', '.', false],
  ['en-US', ',', true],
  ['de', ',', true],
] as const)(
  'consumes an identical decimal replacement in %s (%s, beforeinput=%s)',
  (locale, mark, before) => {
    const previous = appLocale.intl.locale;
    try {
      appLocale.intl.locale = locale;
      const input = render(<Field initial="0.12" />).getByRole(
        'textbox',
      ) as HTMLInputElement;
      const original = input.value;
      input.setSelectionRange(0, 2);
      for (const data of [mark, '5', '7']) {
        const event = { inputType: 'insertText', data, bubbles: true };
        if (before && data === mark)
          fireEvent(input, new InputEvent('beforeinput', event));
        const caret = (input.selectionStart ?? 0) + data.length;
        input.setRangeText(data);
        // jsdom places the caret at the end of the field, unlike Chrome.
        input.setSelectionRange(caret, caret);
        fireEvent.input(input, event);
        expect(read(input)).toEqual([original, 2, 2]);
      }
    } finally {
      appLocale.intl.locale = previous;
    }
  },
);
