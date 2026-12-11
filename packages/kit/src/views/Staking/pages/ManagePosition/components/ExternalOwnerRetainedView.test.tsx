/** @jest-environment jsdom */
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ExternalOwnerRetainedView } from './ExternalOwnerRetainedView';

jest.mock('@onekeyhq/components', () => ({
  YStack: ({
    children,
    display,
    pointerEvents,
    'aria-hidden': ariaHidden,
  }: {
    children: ReactNode;
    display: 'none' | 'flex';
    pointerEvents: 'none' | 'auto';
    'aria-hidden': boolean;
  }) => (
    <div style={{ display, pointerEvents }} aria-hidden={ariaHidden}>
      {children}
    </div>
  ),
}));

const mockUnmount = jest.fn<void, []>();
function Form() {
  const [amount, setAmount] = useState('');
  useEffect(() => () => mockUnmount(), []);
  return (
    <input
      aria-label="amount"
      value={amount}
      onChange={(e) => setAmount(e.target.value)}
    />
  );
}

beforeEach(() => mockUnmount.mockClear());

it('hides the retained form without unmounting while the same owner is checked', () => {
  const view = render(
    <ExternalOwnerRetainedView scopeKey="market" ownerToken="a" pending={false}>
      <Form />
    </ExternalOwnerRetainedView>,
  );
  const input = screen.getByRole('textbox') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '2' } });
  view.rerender(
    <ExternalOwnerRetainedView scopeKey="market" pending>
      <div>Checking owner</div>
    </ExternalOwnerRetainedView>,
  );
  expect(screen.getByText('Checking owner')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(mockUnmount).not.toHaveBeenCalled();
  view.rerender(
    <ExternalOwnerRetainedView scopeKey="market" ownerToken="a" pending={false}>
      <Form />
    </ExternalOwnerRetainedView>,
  );
  expect(screen.getByRole('textbox')).toBe(input);
  expect(input.value).toBe('2');
  expect(mockUnmount).not.toHaveBeenCalled();
});

it('does not carry the old owner input into a different verified owner', () => {
  const view = render(
    <ExternalOwnerRetainedView scopeKey="market" ownerToken="a" pending={false}>
      <Form />
    </ExternalOwnerRetainedView>,
  );
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '2' } });
  view.rerender(
    <ExternalOwnerRetainedView scopeKey="market" pending>
      <div>Checking owner</div>
    </ExternalOwnerRetainedView>,
  );
  view.rerender(
    <ExternalOwnerRetainedView scopeKey="market" ownerToken="b" pending={false}>
      <Form />
    </ExternalOwnerRetainedView>,
  );
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
  expect(mockUnmount).toHaveBeenCalledTimes(1);
});

it('does not retain a form when the market scope changes', () => {
  const view = render(
    <ExternalOwnerRetainedView
      scopeKey="market-a"
      ownerToken="a"
      pending={false}
    >
      <Form />
    </ExternalOwnerRetainedView>,
  );
  view.rerender(
    <ExternalOwnerRetainedView scopeKey="market-b" pending>
      <div>Checking owner</div>
    </ExternalOwnerRetainedView>,
  );
  expect(mockUnmount).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('textbox', { hidden: true })).toBeNull();
});

it('does not mount a second transaction form while an existing form is hidden', () => {
  const view = render(
    <ExternalOwnerRetainedView scopeKey="market" ownerToken="a" pending={false}>
      <Form />
    </ExternalOwnerRetainedView>,
  );
  view.rerender(
    <ExternalOwnerRetainedView
      scopeKey="market"
      pending
      pendingContent={<div>Checking owner</div>}
    >
      <Form />
    </ExternalOwnerRetainedView>,
  );
  expect(screen.getAllByRole('textbox', { hidden: true })).toHaveLength(1);
  expect(screen.getByText('Checking owner')).toBeTruthy();
  expect(mockUnmount).not.toHaveBeenCalled();
});
