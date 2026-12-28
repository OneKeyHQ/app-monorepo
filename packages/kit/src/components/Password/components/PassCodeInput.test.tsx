/**
 * @jest-environment jsdom
 */

import { createRef } from 'react';
import type { ReactNode } from 'react';

import assert from 'node:assert/strict';

import { act, render } from '@testing-library/react';

import PassCodeInput, { AUTO_FOCUS_DELAY_MS } from './PassCodeInput';

interface ICaptured {
  field: {
    value: string;
    editable?: boolean;
    onChangeText: (text: string) => void;
  };
  cellSetValue: (text: string) => void;
}
interface ICodeFieldMock {
  __captured: ICaptured;
  __focus: jest.Mock;
}

jest.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  Text: ({ children }: { children?: ReactNode }) => children ?? null,
}));

// CodeField renders a hidden TextInput plus one cell per digit. The suite only
// needs the props PassCodeInput hands it: the value it displays, the text
// handler, and the cell-tap setter from useClearByFocusCell.
jest.mock('react-native-confirmation-code-field', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const capture = {} as ICaptured;
  const focus = jest.fn();
  return {
    __captured: capture,
    __focus: focus,
    CodeField: forwardRef<{ focus: () => void }, ICaptured['field']>(
      (props, ref) => {
        capture.field = props;
        useImperativeHandle(ref, () => ({ focus }));
        return null;
      },
    ),
    useClearByFocusCell: ({
      setValue,
    }: {
      value: string;
      setValue: (text: string) => void;
    }) => {
      capture.cellSetValue = setValue;
      return [{}, () => () => undefined];
    },
  };
});

jest.mock('@onekeyhq/components', () => ({
  YStack: () => null,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false, isNativeIOS: false },
}));

const { __captured: captured, __focus: focus } =
  jest.requireMock<ICodeFieldMock>('react-native-confirmation-code-field');

describe('PassCodeInput', () => {
  it('keeps showing the caller value when the caller rejects an edit', () => {
    const onPinCodeChange = jest.fn();
    render(
      <PassCodeInput
        value="12"
        cellCount={4}
        onPinCodeChange={onPinCodeChange}
      />,
    );

    // The caller ignores this edit (e.g. a cooldown) and keeps value="12".
    act(() => captured.field.onChangeText('123'));

    expect(onPinCodeChange).toHaveBeenCalledWith('123');
    assert.equal(captured.field.value, '12');
  });

  it('shows the new value once the caller accepts it', () => {
    const { rerender } = render(<PassCodeInput value="12" cellCount={4} />);

    rerender(<PassCodeInput value="123" cellCount={4} />);
    assert.equal(captured.field.value, '123');

    // Parents reset the field (error retry, navigating back) through value.
    rerender(<PassCodeInput value="" cellCount={4} />);
    assert.equal(captured.field.value, '');
  });

  it('strips non-digits and completes at the configured cell count', () => {
    const onPinCodeChange = jest.fn();
    const onComplete = jest.fn();
    render(
      <PassCodeInput
        cellCount={4}
        onPinCodeChange={onPinCodeChange}
        onComplete={onComplete}
      />,
    );

    act(() => captured.field.onChangeText('12a3'));
    expect(onPinCodeChange).toHaveBeenLastCalledWith('123');
    expect(onComplete).not.toHaveBeenCalled();
    assert.equal(captured.field.value, '123');

    act(() => captured.field.onChangeText('1234'));
    expect(onComplete).toHaveBeenCalledTimes(1);
    assert.equal(captured.field.value, '1234');
  });

  it('reports a cell tap that truncates the code', () => {
    const onPinCodeChange = jest.fn();
    render(
      <PassCodeInput
        value="1234"
        cellCount={4}
        onPinCodeChange={onPinCodeChange}
      />,
    );

    act(() => captured.cellSetValue('12'));

    expect(onPinCodeChange).toHaveBeenCalledWith('12');
  });

  it('ignores a cell tap that leaves the code unchanged', () => {
    const onPinCodeChange = jest.fn();
    render(
      <PassCodeInput
        value="1234"
        cellCount={4}
        onPinCodeChange={onPinCodeChange}
      />,
    );

    act(() => captured.cellSetValue('1234'));

    expect(onPinCodeChange).not.toHaveBeenCalled();
  });

  it('ignores cell taps while the field is not editable', () => {
    const onPinCodeChange = jest.fn();
    render(
      <PassCodeInput
        value="1234"
        cellCount={4}
        editable={false}
        onPinCodeChange={onPinCodeChange}
      />,
    );

    act(() => captured.cellSetValue('12'));

    expect(onPinCodeChange).not.toHaveBeenCalled();
    assert.equal(captured.field.value, '1234');
  });

  it('locks queued text, cell taps and imperative focus during opt-in loading', () => {
    const onPinCodeChange = jest.fn();
    const onComplete = jest.fn();
    const ref = createRef<{ focus: () => void }>();
    focus.mockClear();
    const { rerender } = render(
      <PassCodeInput
        ref={ref}
        value="123"
        cellCount={4}
        editable
        lockWhileDisabled
        onPinCodeChange={onPinCodeChange}
        onComplete={onComplete}
      />,
    );
    rerender(
      <PassCodeInput
        ref={ref}
        value="123"
        cellCount={4}
        editable={false}
        lockWhileDisabled
        onPinCodeChange={onPinCodeChange}
        onComplete={onComplete}
      />,
    );
    act(() => {
      captured.field.onChangeText('1234');
      captured.cellSetValue('1');
      ref.current?.focus();
    });
    expect(onPinCodeChange).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    assert.equal(captured.field.value, '123');

    rerender(
      <PassCodeInput
        ref={ref}
        value="123"
        cellCount={4}
        editable
        lockWhileDisabled
        onPinCodeChange={onPinCodeChange}
        onComplete={onComplete}
      />,
    );
    act(() => {
      captured.field.onChangeText('1234');
      ref.current?.focus();
    });
    expect(onPinCodeChange).toHaveBeenCalledWith('1234');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('cancels pending autofocus and validation focus even after fast retry unlock', () => {
    jest.useFakeTimers();
    focus.mockClear();
    try {
      const { rerender } = render(
        <PassCodeInput
          editable
          autoFocus
          clearCodeAndFocus
          lockWhileDisabled
        />,
      );
      rerender(
        <PassCodeInput
          editable={false}
          autoFocus
          clearCodeAndFocus
          lockWhileDisabled
        />,
      );
      // The operation fails before either scheduled focus fires.
      rerender(
        <PassCodeInput
          editable
          autoFocus
          clearCodeAndFocus
          lockWhileDisabled
        />,
      );
      act(() => {
        jest.advanceTimersByTime(AUTO_FOCUS_DELAY_MS);
      });
      expect(focus).not.toHaveBeenCalled();

      // A fresh focus request after the failure still works.
      rerender(<PassCodeInput editable lockWhileDisabled />);
      rerender(<PassCodeInput editable autoFocus lockWhileDisabled />);
      act(() => {
        jest.advanceTimersByTime(AUTO_FOCUS_DELAY_MS);
      });
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
