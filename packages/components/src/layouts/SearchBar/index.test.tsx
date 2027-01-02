/** @jest-environment jsdom */

import { useCallback } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';

import { SearchBar } from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

/*
yarn jest packages/components/src/layouts/SearchBar/index.test.tsx
*/

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
  },
}));

jest.mock('../../forms/Input', () => {
  const MockInput = ({
    value,
    onChangeText,
    onCompositionStart,
    onCompositionEnd,
    onSubmitEditing,
    addOns,
  }: {
    value?: string;
    onChangeText?: (text: string) => void;
    onCompositionStart?: () => void;
    onCompositionEnd?: (event: unknown) => void;
    onSubmitEditing?: (event: unknown) => void;
    addOns?: { onPress?: () => void; testID?: string }[];
  }) => {
    const handleChange = useCallback(
      (event: ChangeEvent<HTMLInputElement>) => {
        onChangeText?.(event.target.value);
      },
      [onChangeText],
    );
    const handleKeyDown = useCallback(
      (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') {
          onSubmitEditing?.(event);
        }
      },
      [onSubmitEditing],
    );
    return (
      <div>
        <input
          aria-label="SearchBar"
          value={value ?? ''}
          onChange={handleChange}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          onKeyDown={handleKeyDown}
        />
        {addOns?.map((addOn) => (
          <button
            key={addOn.testID ?? 'addon'}
            type="button"
            data-testid={addOn.testID}
            onClick={addOn.onPress}
          >
            clear
          </button>
        ))}
      </div>
    );
  };
  return { Input: MockInput };
});

describe('SearchBar IME composition handling', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('forwards same-turn input after compositionend while still guarding confirming Enter', () => {
    const onChangeText = jest.fn();
    const onSearchTextChange = jest.fn();
    const onSubmitEditing = jest.fn();

    render(
      <SearchBar
        value=""
        onChangeText={onChangeText}
        onSearchTextChange={onSearchTextChange}
        onSubmitEditing={onSubmitEditing}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'SearchBar' });

    // Active composition suppresses onSearchTextChange.
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'bi' } });
    expect(onChangeText).toHaveBeenCalledWith('bi');
    expect(onSearchTextChange).not.toHaveBeenCalled();

    // RN-web event order: compositionend fires before the same-turn input event,
    // while the post-compositionend Enter confirm guard timer is still pending.
    fireEvent.compositionEnd(input, { target: { value: '币' } });
    expect(onSearchTextChange).toHaveBeenCalledTimes(1);
    expect(onSearchTextChange).toHaveBeenLastCalledWith('币');

    // Same-turn input event must NOT be suppressed as still composing.
    fireEvent.change(input, { target: { value: '币' } });
    expect(onChangeText).toHaveBeenLastCalledWith('币');
    expect(onSearchTextChange).toHaveBeenCalledTimes(2);
    expect(onSearchTextChange).toHaveBeenLastCalledWith('币');

    // Confirming Enter in the same turn is still guarded by isLocked().
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmitEditing).not.toHaveBeenCalled();

    // After the post-compositionend timer clears, Enter submits normally.
    jest.runOnlyPendingTimers();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmitEditing).toHaveBeenCalledTimes(1);
  });

  it.each([0, 300])(
    'keeps committed value in uncontrolled SearchBar (debounce=%dms) when compositionend has no trailing input',
    (debounceInterval) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      expect((input as HTMLInputElement).value).toBe('zhong');
      expect(onSearchTextChange).not.toHaveBeenCalled();

      // Commit IME text without any subsequent input event.
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText).toHaveBeenLastCalledWith('中');
      expect(onSearchTextChange).toHaveBeenCalledTimes(1);
      expect(onSearchTextChange).toHaveBeenLastCalledWith('中');

      // Advance past debounce timers: stale composition text must never overwrite "中".
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText).toHaveBeenLastCalledWith('中');
      expect(onSearchTextChange).toHaveBeenCalledTimes(1);
      expect(onSearchTextChange).toHaveBeenLastCalledWith('中');
    },
  );

  it.each([0, 300])(
    'keeps empty value in uncontrolled SearchBar (debounce=%dms) when compositionend cancels to empty without trailing input',
    (debounceInterval) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      expect((input as HTMLInputElement).value).toBe('zhong');
      expect(onSearchTextChange).not.toHaveBeenCalled();

      // Cancel IME composition to empty string with no trailing input event.
      fireEvent.compositionEnd(input, { target: { value: '' } });
      expect((input as HTMLInputElement).value).toBe('');
      expect(onChangeText).toHaveBeenLastCalledWith('');
      expect(onSearchTextChange).toHaveBeenCalledTimes(1);
      expect(onSearchTextChange).toHaveBeenLastCalledWith('');

      // Advance past debounce timers: stale composition text must never overwrite "".
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect((input as HTMLInputElement).value).toBe('');
      expect(onChangeText).toHaveBeenLastCalledWith('');
      expect(onSearchTextChange).toHaveBeenCalledTimes(1);
      expect(onSearchTextChange).toHaveBeenLastCalledWith('');
    },
  );

  it.each([0, 300])(
    'deduplicates same-turn echo input after compositionend commit in uncontrolled SearchBar (debounce=%dms)',
    (debounceInterval) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      // Same-turn echo input with the exact committed text.
      fireEvent.change(input, { target: { value: '中' } });

      act(() => {
        jest.advanceTimersByTime(500);
      });

      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText.mock.calls).toEqual([['中']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中']]);
    },
  );

  it.each([0, 300])(
    'deduplicates same-turn echo input after compositionend cancel in uncontrolled SearchBar (debounce=%dms)',
    (debounceInterval) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      fireEvent.compositionEnd(input, { target: { value: '' } });
      // Same-turn echo input with empty string after cancel.
      fireEvent.change(input, { target: { value: '' } });

      act(() => {
        jest.advanceTimersByTime(500);
      });

      expect((input as HTMLInputElement).value).toBe('');
      expect(onChangeText.mock.calls).toEqual([['']]);
      expect(onSearchTextChange.mock.calls).toEqual([['']]);
    },
  );

  it.each([
    [0, true],
    [0, false],
    [300, true],
    [300, false],
  ])(
    'avoids duplicate onChangeText while firing onSearchTextChange once when onChangeText already emitted finalValue during composition (debounce=%dms, trailingEcho=%s)',
    (debounceInterval, withTrailingEcho) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: '中' } });

      // Debounce elapses while composition is still active: onChangeText emits
      // "中", while onSearchTextChange stays suppressed during composition.
      act(() => {
        jest.advanceTimersByTime(debounceInterval + 50);
      });
      expect(onChangeText.mock.calls).toEqual([['中']]);
      expect(onSearchTextChange).not.toHaveBeenCalled();

      fireEvent.compositionEnd(input, { target: { value: '中' } });
      if (withTrailingEcho) {
        fireEvent.change(input, { target: { value: '中' } });
      }

      act(() => {
        jest.advanceTimersByTime(500);
      });

      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText.mock.calls).toEqual([['中']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中']]);
    },
  );

  it.each([0, 300])(
    'invalidates echo dedup immediately on different input or new compositionStart (debounce=%dms)',
    (debounceInterval) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      // Different same-turn input propagates normally.
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      fireEvent.change(input, { target: { value: '中文' } });

      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect((input as HTMLInputElement).value).toBe('中文');
      expect(onChangeText.mock.calls).toEqual([['中'], ['中文']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中'], ['中文']]);

      // New compositionStart immediately clears any pending echo marker so a
      // subsequent same-value composition commits cleanly.
      onChangeText.mockClear();
      onSearchTextChange.mockClear();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: '中' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: '中' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });

      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText.mock.calls).toEqual([['中'], ['中']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中'], ['中']]);
    },
  );

  it.each([
    [0, 'clear', true],
    [0, 'clear', false],
    [0, 'backspace', true],
    [0, 'backspace', false],
    [300, 'clear', true],
    [300, 'clear', false],
    [300, 'backspace', true],
    [300, 'backspace', false],
  ] as const)(
    'emits onChangeText and onSearchTextChange when re-committing the same value within the debounce window (debounce=%dms, reset=%s, trailingEcho=%s)',
    (debounceInterval, resetMode, withTrailingEcho) => {
      const onChangeText = jest.fn();
      const onSearchTextChange = jest.fn();

      render(
        <SearchBar
          testID="recommit"
          debounceInterval={debounceInterval}
          onChangeText={onChangeText}
          onSearchTextChange={onSearchTextChange}
        />,
      );

      const input = screen.getByRole('textbox', { name: 'SearchBar' });

      // First composition session commits "中".
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      if (withTrailingEcho) {
        fireEvent.change(input, { target: { value: '中' } });
      }
      expect(onChangeText.mock.calls).toEqual([['中']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中']]);

      onChangeText.mockClear();
      onSearchTextChange.mockClear();

      // Clear via clear button or backspace within the debounce window before
      // debounced "" has fired, then immediately start a new composition that
      // re-commits "中".
      if (resetMode === 'clear') {
        fireEvent.click(screen.getByTestId('recommit-clear'));
      } else {
        fireEvent.change(input, { target: { value: '' } });
      }
      expect((input as HTMLInputElement).value).toBe('');

      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: 'zhong' } });
      fireEvent.compositionEnd(input, { target: { value: '中' } });
      if (withTrailingEcho) {
        fireEvent.change(input, { target: { value: '中' } });
      }

      act(() => {
        jest.advanceTimersByTime(500);
      });

      expect((input as HTMLInputElement).value).toBe('中');
      expect(onChangeText.mock.calls).toEqual([['中']]);
      expect(onSearchTextChange.mock.calls).toEqual([['中']]);
    },
  );
});
