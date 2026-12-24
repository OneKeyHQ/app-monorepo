/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';

import { useEarnAmountKeypad } from './useEarnAmountKeypad';

import type { GestureResponderEvent } from 'react-native';

let mockBoxTouchStart: ((event: GestureResponderEvent) => void) | undefined;
const mockKeypad = jest.fn<null, [Record<string, unknown>]>(() => null);

jest.mock('react-native', () => ({ BackHandler: {} }));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({
    children,
    onTouchStart,
  }: {
    children?: ReactNode;
    onTouchStart?: typeof mockBoxTouchStart;
  }) => {
    mockBoxTouchStart = onTouchStart;
    return <div>{children}</div>;
  },
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({
    trigger,
    children,
  }: {
    trigger: number;
    children?: ReactNode;
  }) => (
    <div data-testid="shake" data-trigger={trigger}>
      {children}
    </div>
  ),
}));
jest.mock('./EarnAmountKeypad', () => ({
  EarnAmountKeypad: (props: Record<string, unknown>) => mockKeypad(props),
}));

const onChange = jest.fn();
const onSelectStage = jest.fn();
const renderKeypad = (isInAppKeypad = true) =>
  renderHook(
    ({ disabled }: { disabled: boolean }) =>
      useEarnAmountKeypad({
        isInAppKeypad,
        testIDPrefix: 'amount',
        value: '1.5',
        maxDecimals: 6,
        balance: '10',
        tokenSymbol: 'USDC',
        disabled,
        onChange,
        onSelectStage,
      }),
    { initialProps: { disabled: false } },
  );
const touch = (timestamp: number) =>
  ({ nativeEvent: { timestamp } }) as GestureResponderEvent;
const drawBox = (hook: ReturnType<typeof renderKeypad>) =>
  hook.result.current.renderAmountBox(<span>amount box</span>);

beforeEach(() => {
  mockBoxTouchStart = undefined;
  mockKeypad.mockClear();
});

it('is up while the amount has the focus, and down again as the form locks', () => {
  const hook = renderKeypad();
  expect(hook.result.current.keypadRaised).toBe(false);
  act(() => hook.result.current.inputProps?.onKeypadFocusChange(true));
  expect(hook.result.current.keypadRaised).toBe(true);
  hook.rerender({ disabled: true });
  expect(hook.result.current.keypadRaised).toBe(false);
});

it('types on the editor the amount shows, with the form’s own figures', () => {
  const hook = renderKeypad();
  render(hook.result.current.keypad ?? <i />);
  const { inputProps } = hook.result.current;
  expect(inputProps?.inAppKeypad).toBe(true);
  expect(inputProps?.keypad.maxDecimals).toBe(6);
  expect(mockKeypad).toHaveBeenCalledWith(
    expect.objectContaining({
      editor: inputProps?.keypad.editor,
      testIDPrefix: 'amount',
      value: '1.5',
      maxDecimals: 6,
      balance: '10',
      tokenSymbol: 'USDC',
      disabled: false,
      onChange,
      onSelectStage,
    }),
  );
});

it('stays up on a touch on the amount and goes down on one beside it', () => {
  const hook = renderKeypad();
  const blur = jest.fn();
  const field = hook.result.current.inputProps?.keypad.editor.fieldRef;
  if (field) field.current = { focus: jest.fn(), blur };
  act(() => hook.result.current.inputProps?.onKeypadFocusChange(true));
  render(<>{drawBox(hook)}</>);

  // It bubbles from the amount up to the form
  mockBoxTouchStart?.(touch(1));
  hook.result.current.onFormTouchStart?.(touch(1));
  expect(blur).not.toHaveBeenCalled();
  hook.result.current.onFormTouchStart?.(touch(2));
  expect(blur).toHaveBeenCalledTimes(1);
});

it('shakes the amount as the keypad refuses a key', () => {
  const hook = renderKeypad();
  render(hook.result.current.keypad ?? <i />);
  const { onReject } = mockKeypad.mock.calls[0][0] as { onReject: () => void };
  const view = render(<>{drawBox(hook)}</>);
  expect(screen.getByTestId('shake').dataset.trigger).toBe('0');
  act(onReject);
  view.rerender(<>{drawBox(hook)}</>);
  expect(screen.getByTestId('shake').dataset.trigger).toBe('1');
});

it('leaves the amount as it is where the form keeps the system keyboard', () => {
  const hook = renderKeypad(false);
  expect(hook.result.current.inputProps).toBeUndefined();
  expect(hook.result.current.keypad).toBeUndefined();
  render(<>{drawBox(hook)}</>);
  expect(screen.getByText('amount box')).toBeTruthy();
  expect(screen.queryByTestId('shake')).toBeNull();
});
