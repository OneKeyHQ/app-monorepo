/** @jest-environment jsdom */
/* oxlint-disable jsx-a11y/no-static-element-interactions */

import { useCallback, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { SegmentControl } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isRuntimeBrowser: true, isNative: false },
}));
jest.mock('../../primitives', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = React.forwardRef(function MockBox(
    {
      children,
      onPress,
      onKeyDown,
      role,
      tabIndex,
      'aria-pressed': pressed,
      'aria-disabled': disabled,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
      role?: 'button';
      tabIndex?: number;
      'aria-pressed'?: boolean;
      'aria-disabled'?: boolean;
    },
    ref: React.ForwardedRef<HTMLDivElement>,
  ) {
    return (
      <div
        ref={ref}
        role={role}
        tabIndex={tabIndex}
        aria-pressed={pressed}
        aria-disabled={disabled}
        onClick={onPress}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    );
  });
  return { XStack: Box, YStack: Box, SizableText: Box };
});

const options = [
  { label: '1W', value: '1w' },
  { label: '1M', value: '1m' },
];
const disabledOptions = [{ label: 'Unavailable', value: '1w', disabled: true }];

function ControlledRanges({ expose }: { expose: boolean }) {
  const [value, setValue] = useState('1w');
  const handleChange = useCallback((next: string | number) => {
    setValue(String(next));
  }, []);
  return (
    <SegmentControl
      options={options}
      value={value}
      onChange={handleChange}
      exposePressedState={expose}
    />
  );
}

it('exposes controlled pressed state and supports keyboard selection when opted in', () => {
  render(<ControlledRanges expose />);
  const week = screen.getByRole('button', { name: '1W' });
  const month = screen.getByRole('button', { name: '1M' });
  expect(week.getAttribute('aria-pressed')).toBe('true');
  expect(month.getAttribute('aria-pressed')).toBe('false');
  fireEvent.keyDown(month, { key: ' ' });
  expect(week.getAttribute('aria-pressed')).toBe('false');
  expect(month.getAttribute('aria-pressed')).toBe('true');
  fireEvent.keyDown(week, { key: 'Enter' });
  expect(week.getAttribute('aria-pressed')).toBe('true');
});

it('leaves existing controls unchanged when not opted in', () => {
  const { container } = render(<ControlledRanges expose={false} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(container.querySelector('[tabindex]')).toBeNull();
  fireEvent.keyDown(screen.getByText('1M'), { key: 'Enter' });
  expect(container.querySelector('[aria-pressed]')).toBeNull();
});

it.each([true, false])(
  'does not activate a disabled option (pressed state %s)',
  (exposePressedState) => {
    const onChange = jest.fn();
    render(
      <SegmentControl
        options={disabledOptions}
        value="1m"
        onChange={onChange}
        exposePressedState={exposePressedState}
      />,
    );
    const item = screen.getByText('Unavailable').parentElement;
    expect(item).not.toBeNull();
    if (!item) {
      throw new OneKeyLocalError('Expected the segment to wrap its label');
    }
    expect(item.getAttribute('aria-disabled')).toBe(
      exposePressedState ? 'true' : null,
    );
    expect(item.getAttribute('tabindex')).toBeNull();
    fireEvent.click(item);
    fireEvent.keyDown(item, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  },
);
