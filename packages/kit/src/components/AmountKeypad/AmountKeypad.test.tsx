/** @jest-environment jsdom */

import { type PropsWithChildren, useState } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import {
  Haptics,
  ImpactFeedbackStyle,
  useButtonPressHaptic,
} from '@onekeyhq/components';
import {
  useAmountEditor,
  useAmountInputEditor,
} from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';

import { AmountKeypad } from './AmountKeypad';
import { AmountKeypadPanel } from './AmountKeypadPanel';

import type { IAmountKeypadKeyProps } from './AmountKeypadKey.types';
import type { TextInputSelectionChangeEvent } from 'react-native';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    // The real zone context, so the panel's provider is what's tested
    // (relative: Jest maps every @onekeyhq/components path to its mock)
    ...jest.requireActual<
      typeof import('../../../../components/src/primitives/Button/PressHapticContext')
    >('../../../../components/src/primitives/Button/PressHapticContext'),
    Haptics: { keyboardTap: jest.fn(), impact: jest.fn(), warning: jest.fn() },
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
    Button: Box,
    XStack: Box,
    YStack: Box,
  };
});
// One plain button per key: a click is the key taken, a double click the
// hold on backspace
jest.mock('./AmountKeypadKey', () => ({
  AmountKeypadKey: ({
    value,
    disabled,
    onPress,
    onClear,
  }: IAmountKeypadKeyProps) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onPress(value)}
      onDoubleClick={onClear}
    >
      {value}
    </button>
  ),
}));
jest.mock('react-native-reanimated', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const View = ({
    children,
    pointerEvents,
    'aria-hidden': ariaHidden,
  }: PropsWithChildren<{
    pointerEvents?: string;
    'aria-hidden'?: boolean;
  }>) => (
    <div data-pointer-events={pointerEvents} aria-hidden={ariaHidden}>
      {children}
    </div>
  );
  return {
    __esModule: true,
    default: { View },
    LayoutAnimationConfig: Box,
  };
});
jest.mock('@onekeyhq/kit/src/utils/motionTokens', () => ({
  MOTION_MICRO_ENTERING: {},
  MOTION_MICRO_EXITING: {},
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    perp_simple_delete_digit__action: 'delete',
    global_clear: 'clear',
  },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false, isNativeIOS: true },
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('AmountKeypad keys', () => {
  it('ticks for every key the amount hears, a leading zero that changes nothing included', () => {
    const view = render(<AmountKeypad value="0" onChange={jest.fn()} />);
    fireEvent.click(view.getByText('0'));
    expect(Haptics.keyboardTap).toHaveBeenCalledTimes(1);
    fireEvent.click(view.getByText('7'));
    expect(Haptics.keyboardTap).toHaveBeenCalledTimes(2);
    expect(Haptics.warning).not.toHaveBeenCalled();
  });

  it('plays only the warning for a key the amount refuses', () => {
    const onReject = jest.fn();
    const view = render(
      <AmountKeypad value="1.25" maxDecimals={2} onReject={onReject} />,
    );
    fireEvent.click(view.getByText('3'));
    expect(Haptics.warning).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(Haptics.keyboardTap).not.toHaveBeenCalled();
  });

  it('answers the hold on backspace with the firmer tap', () => {
    const onChange = jest.fn();
    const view = render(<AmountKeypad value="12" onChange={onChange} />);
    fireEvent.doubleClick(view.getByText('backspace'));
    expect(Haptics.impact).toHaveBeenCalledWith(ImpactFeedbackStyle.Medium);
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('stays still while disabled', () => {
    const view = render(<AmountKeypad value="1" disabled />);
    fireEvent.click(view.getByText('5'));
    expect(Haptics.keyboardTap).not.toHaveBeenCalled();
  });

  it('keeps the decimal key for an amount the next key starts over', () => {
    const onChange = jest.fn();
    // A switch to fiat kept more decimals than the keypad takes
    const view = render(
      <AmountKeypad value="0.975" maxDecimals={2} onChange={onChange} />,
    );
    fireEvent.click(view.getByText('.'));
    expect(onChange).toHaveBeenLastCalledWith('0.');
    // At the limit the amount's own point still dims it
    view.rerender(
      <AmountKeypad value="0.97" maxDecimals={2} onChange={onChange} />,
    );
    expect((view.getByText('.') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('AmountKeypad amount', () => {
  it.each([
    ['123', 1, '1.0', '11.023'],
    ['1234', 2, '1.00', '121.0034'],
    ['12', 2, '.5', '12.5'],
    ['', 0, '.5', '0.5'],
  ] as const)(
    'inserts a decimal fragment into %s at %i',
    (value, start, pasted, expected) => {
      let editor!: ReturnType<typeof useAmountEditor>;
      function Form() {
        editor = useAmountEditor(value);
        return null;
      }
      render(<Form />);
      act(() => editor.onSelection({ value, start, end: start }));
      act(() => {
        expect(editor.applyPaste(value, pasted)).toEqual({
          status: 'accepted',
          value: expected,
        });
      });
    },
  );

  it('reads the live Send amount when backspace and a digit arrive in one batch', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    let amount = '1';
    function Form() {
      editor = useAmountEditor(amount);
      return null;
    }
    render(<Form />);
    const readAmount = () => amount;
    act(() => {
      for (const key of ['backspace', '9'] as const) {
        const edit = editor.applyKey(readAmount, key);
        if (edit.status === 'accepted') {
          if (!edit.value) editor.reset();
          amount = edit.value;
        }
      }
    });
    expect(amount).toBe('9');
  });

  it('mixes overlay keys, hardware keys and paste before a form echo', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    const accept = jest.fn(() => true);
    function Form() {
      editor = useAmountEditor('123');
      return <AmountKeypad value="123" editor={editor} onChange={accept} />;
    }
    const view = render(<Form />);
    act(() => {
      editor.onSelection({ value: '123', start: 1, end: 1 });
      view.getByText('9').click();
      editor.applyKey('123', '8', { accept });
      editor.applyPaste('123', '00', { maxDecimals: 6, accept });
      view.getByText('7').click();
    });
    expect(accept.mock.calls).toEqual([
      ['1923'],
      ['19823'],
      ['1980023'],
      ['19800723'],
    ]);
  });

  it.each([
    { acceptClear: true, expected: '9' },
    { acceptClear: false, expected: '1923' },
  ])(
    'types after a long-press clear before the form echoes it (accepted: $acceptClear)',
    ({ acceptClear, expected }) => {
      let editor!: ReturnType<typeof useAmountEditor>;
      const onChange = jest.fn((text: string) => text !== '' || acceptClear);
      function Form({ value }: { value: string }) {
        editor = useAmountEditor(value);
        return (
          <AmountKeypad value={value} editor={editor} onChange={onChange} />
        );
      }
      const view = render(<Form value="123" />);
      act(() => editor.onSelection({ value: '123', start: 1, end: 1 }));
      fireEvent.doubleClick(view.getByText('backspace'));
      fireEvent.click(view.getByText('9'));
      expect(onChange.mock.calls).toEqual([[''], [expected]]);
      view.rerender(<Form value={expected} />);
      expect(editor.caret).toBe(acceptClear ? 1 : 2);
    },
  );

  it('does not queue or move the caret for an edit refused by the form', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    const onChange = jest.fn((text: string) => text !== '1923');
    function Form() {
      editor = useAmountEditor('123');
      return <AmountKeypad value="123" editor={editor} onChange={onChange} />;
    }
    const view = render(<Form />);
    act(() => editor.onSelection({ value: '123', start: 1, end: 1 }));
    act(() => {
      expect(
        editor.applyPaste('123', '9', { maxDecimals: 6, accept: () => false }),
      ).toEqual({
        status: 'rejected',
      });
    });
    fireEvent.click(view.getByText('9'));
    expect(editor.revision).toBe(0);
    fireEvent.click(view.getByText('8'));
    expect(onChange.mock.calls).toEqual([['1923'], ['1823']]);
  });

  it('moves the native caret without a form render and collapses same-value edits', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    let renders = 0;
    const onChange = jest.fn();
    function SendAmount() {
      renders += 1;
      editor = useAmountEditor('0.5029');
      return (
        <AmountKeypad value="0.5029" editor={editor} onChange={onChange} />
      );
    }
    const view = render(<SendAmount />);
    const before = renders;
    act(() => editor.onSelection({ value: '0.5029', start: 2, end: 3 }));
    expect(renders).toBe(before);
    fireEvent.click(view.getByText('5'));
    expect(editor.revision).toBe(1);
    expect(editor.caret).toBe(3);
    act(() => editor.onSelection({ value: '0.5029', start: 1, end: 2 }));
    expect(editor.decimalSelected).toBe(true);
    fireEvent.click(view.getByText('.'));
    expect(editor.decimalSelected).toBe(false);
    expect(editor.revision).toBe(2);
    // Send clears Max on any amount change, including hardware input.
    expect(onChange).not.toHaveBeenCalled();
    act(() => editor.onSelection({ value: '0.5029', start: 3, end: 4 }));
    act(() => {
      expect(editor.applyKey('0.5029', '0').status).toBe('unchanged');
    });
    expect(editor.caret).toBe(4);
  });

  it.each([
    ['12.344', 4, 5, '4'],
    ['0.123', 0, 2, '.'],
  ] as const)(
    'keeps the full precision of Max %s on identical replacement',
    (value, start, end, key) => {
      let editor!: ReturnType<typeof useAmountEditor>;
      const onChange = jest.fn();
      function SendAmount() {
        editor = useAmountEditor(value);
        return (
          <AmountKeypad
            value={value}
            maxDecimals={2}
            editor={editor}
            onChange={onChange}
          />
        );
      }
      const view = render(<SendAmount />);
      act(() => editor.onSelection({ value, start, end }));
      fireEvent.click(view.getByText(key));
      expect(onChange).not.toHaveBeenCalled();
      expect(editor.caret).toBe(end);
      fireEvent.click(view.getByText('8'));
      expect(onChange).toHaveBeenCalledWith('8');
    },
  );

  it('collapses a normalized decimal replacement without clearing Max', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    const onChange = jest.fn();
    function SendAmount() {
      editor = useAmountEditor('0.5029');
      return (
        <AmountKeypad value="0.5029" editor={editor} onChange={onChange} />
      );
    }
    const view = render(<SendAmount />);
    act(() => editor.onSelection({ value: '0.5029', start: 0, end: 2 }));
    fireEvent.click(view.getByText('.'));
    expect(onChange).not.toHaveBeenCalled();
    expect(editor.caret).toBe(2);
    expect(editor.decimalSelected).toBe(false);
    expect(editor.revision).toBe(1);
    fireEvent.click(view.getByText('8'));
    expect(onChange).toHaveBeenCalledWith('0.85029');
  });

  it('edits at the native selection, including a range with the decimal point', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    function SendAmount() {
      const [value, setValue] = useState('0.5029');
      editor = useAmountEditor(value);
      return <AmountKeypad value={value} editor={editor} onChange={setValue} />;
    }
    const view = render(<SendAmount />);
    const tap = (key: string) => fireEvent.click(view.getByText(key));
    act(() => editor.onSelection({ value: '0.5029', start: 4, end: 4 }));
    tap('backspace');
    expect(editor.caret).toBe(3);
    act(() => {
      tap('6');
      tap('7');
    });
    expect(editor.caret).toBe(5);
    act(() => editor.onSelection({ value: '0.56729', start: 1, end: 4 }));
    expect((view.getByText('.') as HTMLButtonElement).disabled).toBe(false);
    tap('.');
    expect(editor.caret).toBe(2);
    expect((view.getByText('.') as HTMLButtonElement).disabled).toBe(true);
    act(() => editor.onSelection({ value: '0.729', start: 1, end: 2 }));
    tap('.');
    expect(editor.caret).toBe(2);
    act(() => editor.reset());
    expect(editor.caret).toBe(5);
  });

  it('ignores a native selection event for the value preceding a hardware edit', () => {
    let editor!: ReturnType<typeof useAmountEditor>;
    let edit!: () => void;
    function Field() {
      const [value, setValue] = useState('0.5029');
      editor = useAmountEditor(value);
      edit = () => {
        const result = editor.applyKey(value, '8');
        if (result.status === 'accepted') setValue(result.value);
        editor.onSelection({ value, start: 5, end: 5 });
      };
      return null;
    }
    render(<Field />);
    act(() => editor.onSelection({ value: '0.5029', start: 4, end: 4 }));
    act(() => edit());
    expect(editor.caret).toBe(5);
  });

  it('builds quick keys on what was typed while the parent shows it late', () => {
    const onChange = jest.fn();
    const view = render(<AmountKeypad value="" onChange={onChange} />);
    const tap = (key: string) => fireEvent.click(view.getByText(key));
    tap('1');
    // Before the parent shows the 1
    tap('2');
    expect(onChange).toHaveBeenLastCalledWith('12');
    // The late 1 doesn't take the keys back
    view.rerender(<AmountKeypad value="1" onChange={onChange} />);
    tap('3');
    expect(onChange).toHaveBeenLastCalledWith('123');
    view.rerender(<AmountKeypad value="123" onChange={onChange} />);
    // An amount the parent sets itself (a quick amount) wins
    view.rerender(<AmountKeypad value="0.5" onChange={onChange} />);
    tap('1');
    expect(onChange).toHaveBeenLastCalledWith('0.51');
  });
});

describe('AmountKeypadPanel slot', () => {
  function Probe({ name }: { name: string }) {
    return <span>{`${name}:${String(useButtonPressHaptic())}`}</span>;
  }

  it('gives its quick amounts and its button the light tap, not the keys', () => {
    const renderPanel = (showAction: boolean) => (
      <AmountKeypadPanel
        showAction={showAction}
        shortcuts={<Probe name="shortcut" />}
        action={<Probe name="action" />}
      >
        <Probe name="keys" />
      </AmountKeypadPanel>
    );
    const view = render(renderPanel(false));
    expect(view.getByText('shortcut:light')).toBeTruthy();
    expect(view.getByText('keys:undefined')).toBeTruthy();
    view.rerender(renderPanel(true));
    expect(view.getByText('action:light')).toBeTruthy();
  });

  it('lets a button that replaces the quick amounts take touches and screen readers only after a double tap', () => {
    jest.useFakeTimers();
    const renderPanel = (showAction: boolean) => (
      <AmountKeypadPanel
        showAction={showAction}
        shortcuts={<span>quick</span>}
        action={<span>button</span>}
      >
        <span>keys</span>
      </AmountKeypadPanel>
    );
    const touches = (view: ReturnType<typeof render>) =>
      view.getByText('button').parentElement?.dataset.pointerEvents;
    const hidden = (view: ReturnType<typeof render>) =>
      view.getByText('button').parentElement?.getAttribute('aria-hidden');
    // The button the page opens with is ready at once
    const opened = render(renderPanel(true));
    expect(touches(opened)).toBe('auto');
    expect(hidden(opened)).toBe('false');
    opened.unmount();

    const view = render(renderPanel(false));
    view.rerender(renderPanel(true));
    expect(touches(view)).toBe('none');
    expect(hidden(view)).toBe('true');
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(touches(view)).toBe('auto');
    expect(hidden(view)).toBe('false');
    jest.useRealTimers();
  });
});

it('keeps the RN caret after rapid edits, replacement, a rejected key and a preset', () => {
  let field!: ReturnType<typeof useAmountInputEditor>;
  function Form() {
    const [value, setValue] = useState('123.45');
    field = useAmountInputEditor(value);
    return (
      <>
        <output data-testid="amount">{value}</output>
        <button type="button" onClick={() => setValue('0.12')}>
          Max
        </button>
        <AmountKeypad
          editor={field.editor}
          value={value}
          maxDecimals={2}
          onChange={setValue}
        />
      </>
    );
  }
  const view = render(<Form />);
  function select(start: number, end = start) {
    act(() =>
      field.inputProps.onSelectionChange({
        nativeEvent: { selection: { start, end } },
      } as TextInputSelectionChangeEvent),
    );
  }
  select(1);
  act(() => {
    view.getByText('9').click();
    view.getByText('8').click();
  });
  expect(view.getByTestId('amount').textContent).toBe('19823.45');
  expect(field.inputProps.selection).toEqual({ start: 3, end: 3 });
  select(5, 6);
  fireEvent.click(view.getByText('.'));
  expect(field.inputProps.selection).toEqual({ start: 6, end: 6 });
  fireEvent.click(view.getByText('1'));
  expect(view.getByTestId('amount').textContent).toBe('19823.45');
  expect(field.inputProps.selection).toEqual({ start: 6, end: 6 });
  select(0, 3);
  fireEvent.click(view.getByText('Max'));
  expect(field.inputProps.selection).toEqual({ start: 4, end: 4 });
  fireEvent.click(view.getByText('backspace'));
  expect(view.getByTestId('amount').textContent).toBe('0.1');
});
