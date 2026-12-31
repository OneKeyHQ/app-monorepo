/** @jest-environment jsdom */
import { createRef } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { PasscodeField } from './PasscodeField';

const finger = { label: 'Touch ID', onClick: jest.fn() };
const send = { label: 'Unlock' };

it('is used as an input is', () => {
  const ref = createRef<HTMLInputElement>();
  const onChange = jest.fn();
  const { getByLabelText } = render(
    <PasscodeField
      ref={ref}
      label="Passcode"
      name="passcode"
      onChange={onChange}
    />,
  );
  const input = getByLabelText('Passcode') as HTMLInputElement;
  expect(ref.current).toBe(input);
  expect(input.name).toBe('passcode');
  fireEvent.change(input, { target: { value: 'typed' } });
  expect(onChange).toHaveBeenCalledTimes(1);
});

it('has an arrow, which sends the form it is in, only when it is given one', () => {
  const onSubmit = jest.fn((event: React.FormEvent) => event.preventDefault());
  const element = (withArrow: boolean) => (
    <form onSubmit={onSubmit}>
      <PasscodeField
        label="Passcode"
        state="typed"
        send={withArrow ? send : undefined}
      />
    </form>
  );
  const { getByLabelText, queryByLabelText, rerender } = render(element(false));
  expect(queryByLabelText('Unlock')).toBeNull();
  getByLabelText('Show passcode');
  rerender(element(true));
  fireEvent.click(getByLabelText('Unlock'));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it.each([
  ['finger', 'Passcode'],
  ['asking', 'Touch ID'],
  ['typed', 'Passcode'],
  ['checking', 'Passcode'],
  ['done', 'Touch ID'],
] as const)('hints at what it waits for: %s', (state, hint) => {
  const element = (withFinger: boolean) => (
    <PasscodeField
      label="Passcode"
      state={state}
      finger={withFinger ? finger : undefined}
    />
  );
  const { container, rerender } = render(element(true));
  const input = container.querySelector('input');
  expect(input?.placeholder).toBe(hint);
  rerender(element(false));
  expect(input?.placeholder).toBe('Passcode');
});

it('says what is wrong as its description', () => {
  const { getByLabelText, getByText } = render(
    <PasscodeField label="Passcode" aria-invalid said="Not that one" />,
  );
  const input = getByLabelText('Passcode');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toBe(
    getByText('Not that one').id,
  );
});
