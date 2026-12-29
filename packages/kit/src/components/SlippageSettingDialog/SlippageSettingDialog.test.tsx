/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Keyboard } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ESwapSlippageSegmentKey } from '@onekeyhq/shared/types/swap/types';

import SlippageSettingDialog from './SlippageSettingDialog';

type IChildren = { children: ReactNode };

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  YStack: ({
    children,
    'aria-hidden': hidden,
    ml,
    pointerEvents,
  }: IChildren & {
    'aria-hidden'?: boolean;
    ml?: string;
    pointerEvents?: 'auto' | 'none';
  }) => (
    <div aria-hidden={hidden} style={{ marginLeft: ml, pointerEvents }}>
      {children}
    </div>
  ),
  XStack: ({ children }: IChildren) => <div>{children}</div>,
  SizableText: ({ children }: IChildren) => <span>{children}</span>,
  SegmentControl: ({
    options,
    onChange,
  }: {
    options: { value: string }[];
    onChange: (value: string) => void;
  }) =>
    options.map(({ value }) => (
      <button key={value} type="button" onClick={() => onChange(value)}>
        {value}
      </button>
    )),
  Keyboard: { dismiss: jest.fn() },
  Input: ({
    onChangeText,
    keyboardType,
    value,
    disabled,
    autoFocus,
  }: {
    value: string;
    autoFocus: boolean;
    disabled: boolean;
    keyboardType: string;
    onChangeText: (value: string) => void;
  }) => (
    <input
      value={value}
      disabled={disabled}
      autoFocus={autoFocus}
      data-keyboard={keyboardType}
      onChange={(event) => onChangeText(event.target.value)}
    />
  ),
  Button: ({ children, onPress }: IChildren & { onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  Divider: () => null,
  Dialog: {
    Footer: ({
      confirmButtonProps,
      onConfirm,
    }: {
      confirmButtonProps: { disabled: boolean };
      onConfirm: (opts: { close: () => void }) => void;
    }) => (
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={() => onConfirm({ close: jest.fn() })}
      >
        Save
      </button>
    ),
  },
}));

const props = {
  swapSlippage: { key: ESwapSlippageSegmentKey.AUTO, value: 1 },
  autoValue: 1,
  onSave: jest.fn(),
  isMEV: false,
};

function tap(text: string) {
  fireEvent.click(screen.getByText(text));
}

function renderSheet(compact = false) {
  const onSave = jest.fn();
  render(
    <SlippageSettingDialog
      {...props}
      sheetLayout={{ compact }}
      isMEV
      onSave={onSave}
    />,
  );
  tap('Custom');
  return onSave;
}

const getDescription = () =>
  screen.getByText(ETranslations.slippage_tolerance_description).parentElement;
const edit = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });

describe('SlippageSettingDialog', () => {
  it.each([false, true])(
    'focuses Custom and keeps the Auto description in layout (compact=%s)',
    (compact) => {
      renderSheet(compact);
      const input = screen.getByRole('textbox');
      expect(document.activeElement).toBe(input);
      expect(input.dataset.keyboard).toBe('decimal-pad');
      const description = getDescription();
      expect(description?.getAttribute('aria-hidden')).toBe('true');
      edit('10');
      const cell = screen.getByText(/warning_message_1/).parentElement;
      expect(cell?.previousElementSibling).toBe(description);
      expect(cell?.style.marginLeft).toBe('-100%');
      expect(cell?.contains(screen.getByText('0.5%'))).toBe(!compact);
      tap('0.5%');
      expect(screen.queryByText(/warning_message_1/)).toBeNull();
      expect(screen.getByDisplayValue('0.5')).toBe(input);
      tap('Auto');
      expect(description?.getAttribute('aria-hidden')).toBe('false');
      expect(screen.queryByRole('button', { name: '0.5%' })).toBeNull();
      expect(screen.getByDisplayValue('1')).toBeTruthy();
    },
  );

  it.each([false, true])(
    'keeps the editor attached while dismissing and remounts it to focus (compact=%s)',
    (compact) => {
      const dismiss = jest.mocked(Keyboard.dismiss);
      dismiss.mockClear();
      renderSheet(compact);
      const editor = screen.getByRole('textbox');
      expect(dismiss).not.toHaveBeenCalled();
      dismiss.mockImplementationOnce(() => {
        expect(screen.getByRole('textbox')).toBe(editor);
        expect(editor.hasAttribute('disabled')).toBe(true);
      });
      tap('Auto');
      expect(dismiss).toHaveBeenCalledTimes(1);
      tap('Custom');
      expect(screen.getByRole('textbox')).not.toBe(editor);
      expect(screen.getByRole('textbox')).toBe(document.activeElement);
    },
  );

  it.each([false, true])(
    'ignores pending native edits after returning to Auto (compact=%s)',
    (compact) => {
      const onSave = renderSheet(compact);
      edit('10');
      act(() => {
        tap('Auto');
        edit('12');
      });
      expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(true);
      edit('51');
      expect(screen.getByDisplayValue('1')).toBeTruthy();
      edit('12');
      tap('Save');
      expect(onSave).toHaveBeenCalledWith(
        props.swapSlippage,
        expect.any(Function),
      );
    },
  );

  it('keeps stacked presets mounted but inaccessible in Auto', () => {
    render(
      <SlippageSettingDialog {...props} sheetLayout={{ compact: false }} />,
    );
    const preset = screen.getByText('0.5%');
    expect(screen.queryByRole('button', { name: '0.5%' })).toBeNull();
    expect(
      preset.closest<HTMLElement>('[aria-hidden="true"]')?.style.pointerEvents,
    ).toBe('none');
    fireEvent.click(preset);
    expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(true);
    tap('Custom');
    expect(screen.getByRole('button', { name: '0.5%' })).toBe(preset);
    tap('Auto');
    expect(screen.getByRole('textbox').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('0.5%')).toBe(preset);
    expect(screen.queryByRole('button', { name: '0.5%' })).toBeNull();
  });

  it.each([false, true])(
    'honors the last selection when presses are batched (compact=%s)',
    (compact) => {
      const onSave = renderSheet(compact);
      edit('51');
      const editor = screen.getByRole('textbox');
      editor.blur();
      act(() => {
        tap('Auto');
        tap('Custom');
      });
      expect(screen.getByRole('textbox')).not.toBe(editor);
      expect(screen.getByDisplayValue('1')).toBe(document.activeElement);
      tap('Save');
      expect(onSave).toHaveBeenLastCalledWith(
        { key: ESwapSlippageSegmentKey.CUSTOM, value: 1 },
        expect.any(Function),
      );
      tap('Auto');
      const auto = screen.getByRole('textbox');
      act(() => {
        tap('Custom');
        tap('Auto');
      });
      expect(screen.getByRole('textbox')).toBe(auto);
      tap('Save');
      expect(onSave).toHaveBeenLastCalledWith(
        props.swapSlippage,
        expect.any(Function),
      );
    },
  );

  it('reserves space on opening directly in Custom without an empty warning row', () => {
    render(
      <SlippageSettingDialog
        {...props}
        sheetLayout={{ compact: true }}
        swapSlippage={{ key: ESwapSlippageSegmentKey.CUSTOM, value: 0.5 }}
      />,
    );
    expect(screen.getByDisplayValue('0.5')).toBe(document.activeElement);
    const description = getDescription();
    expect(description?.getAttribute('aria-hidden')).toBe('true');
    expect(description?.nextElementSibling).toBeNull();
    edit('51');
    expect(description?.nextElementSibling).toBe(
      screen.getByText(/error_message/).parentElement,
    );
  });

  it('saves the visible edit or preset immediately, even for the original preset', () => {
    const onSave = renderSheet();
    edit('0.');
    expect(screen.getByDisplayValue('0.')).toBeTruthy();
    edit('0.1');
    tap('1 %');
    expect(screen.getByDisplayValue('1')).toBeTruthy();
    tap('Save');
    expect(onSave).toHaveBeenCalledWith(
      { key: ESwapSlippageSegmentKey.CUSTOM, value: 1 },
      expect.any(Function),
    );
    edit('0.05');
    tap('Custom');
    expect(screen.getByText(/warning_message_2/)).toBeTruthy();
    tap('Save');
    expect(onSave).toHaveBeenLastCalledWith(
      { key: ESwapSlippageSegmentKey.CUSTOM, value: 0.05 },
      expect.any(Function),
    );
  });

  it('disables Save for invalid input and resets validation when switching modes', () => {
    renderSheet(true);
    for (const value of ['', '51']) {
      edit(value);
      expect(screen.getByText(/error_message/)).toBeTruthy();
      expect(screen.getByText('Save').hasAttribute('disabled')).toBe(true);
    }
    tap('Auto');
    tap('Custom');
    expect(screen.getByDisplayValue('1')).toBe(document.activeElement);
    expect(screen.getByText('Save').hasAttribute('disabled')).toBe(false);
  });

  it('keeps Auto selected after a rapid edit and switch', () => {
    jest.useFakeTimers();
    try {
      renderSheet();
      edit('10');
      tap('Auto');
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(screen.queryByRole('button', { name: '0.5%' })).toBeNull();
      expect(screen.getByDisplayValue('1')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps presets next to the input for other callers', () => {
    render(<SlippageSettingDialog {...props} />);
    tap('Custom');
    expect(screen.getByRole('textbox').parentElement).toBe(
      screen.getByText('0.5%').parentElement?.parentElement,
    );
  });
});
