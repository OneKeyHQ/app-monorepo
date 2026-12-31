/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { AppDialog, DialogFoot } from './AppDialog';

let mockDismiss: ((reason: 'back' | 'backdrop') => void) | undefined;
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: (props: {
    children: ReactNode;
    onRequestDismiss: (reason: 'back' | 'backdrop') => void;
  }) => {
    mockDismiss = props.onRequestDismiss;
    return props.children;
  },
}));

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe = jest.fn();

    unobserve = jest.fn();

    disconnect = jest.fn();
  };
});

const onClose = jest.fn();
const onSkip = jest.fn();
const WAITING = { onSkip };
beforeEach(() => jest.clearAllMocks());

it('has at its foot what is given for it in the middle of its content', () => {
  const { container, getByText } = render(
    <AppDialog title="Rename" isOpen onClose={onClose}>
      <DialogFoot>Save</DialogFoot>
    </AppDialog>,
  );
  expect(getByText('Save')).toBe(container.querySelector('footer'));
});

it('does not let a foot be lost outside of it', () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => render(<DialogFoot>Save</DialogFoot>)).toThrow('DialogFoot');
  error.mockRestore();
});

it('is left by Escape, not by a click beside it', () => {
  render(
    <AppDialog title="Rename" isOpen onClose={onClose}>
      Name
    </AppDialog>,
  );
  mockDismiss?.('backdrop');
  expect(onClose).not.toHaveBeenCalled();
  mockDismiss?.('back');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it.each(['back', 'backdrop'] as const)(
  'skips the wait by either, and is not left by it: %s',
  (reason) => {
    render(
      <AppDialog title="Rename" isOpen onClose={onClose} waiting={WAITING}>
        Name
      </AppDialog>,
    );
    mockDismiss?.(reason);
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  },
);
