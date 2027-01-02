/** @jest-environment jsdom */

import { useCallback } from 'react';
import type { ChangeEvent, KeyboardEvent } from 'react';

import { SearchBar } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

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
  }: {
    value?: string;
    onChangeText?: (text: string) => void;
    onCompositionStart?: () => void;
    onCompositionEnd?: (event: unknown) => void;
    onSubmitEditing?: (event: unknown) => void;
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
      <input
        aria-label="SearchBar"
        value={value ?? ''}
        onChange={handleChange}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        onKeyDown={handleKeyDown}
      />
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
});
