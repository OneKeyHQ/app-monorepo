/** @jest-environment jsdom */

import { useEffect } from 'react';

import { act, renderHook } from '@testing-library/react';

import { useSignGuardButton } from './SignGuardButton';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  SizableText: () => null,
  XStack: () => null,
}));

type IStatus = Parameters<typeof useSignGuardButton>[0];

const READY: IStatus = {
  label: 'Confirm',
  isChecking: false,
  isNothingFound: false,
  isSending: false,
  isBlocked: false,
};

function render(initial: IStatus) {
  return renderHook((props: IStatus) => useSignGuardButton(props), {
    initialProps: initial,
  });
}

describe('useSignGuardButton', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('waits while the check runs', () => {
    const { result } = render({ ...READY, isChecking: true });
    expect(result.current.buttonProps.disabled).toBe(true);
    expect(result.current.buttonProps['aria-label']).toBe('global_checking');
  });

  it('says Checked for a moment when nothing is found, then reads as the action', () => {
    const { result, rerender } = render({ ...READY, isChecking: true });
    rerender({ ...READY, isNothingFound: true });
    expect(result.current.buttonProps['aria-label']).toBe(
      'security_check_checked__title',
    );
    // Checked is live: a tap confirms.
    expect(result.current.buttonProps.disabled).toBeUndefined();
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('goes from Checking straight to Checked, so the ring seals instead of fading', () => {
    // Only what is committed reaches the ring.
    const committed: string[] = [];
    const { rerender } = renderHook(
      (props: IStatus) => {
        const result = useSignGuardButton(props);
        const entry = `${String(result.buttonProps['aria-label'])}|${
          result.ringState
        }`;
        useEffect(() => {
          committed.push(entry);
        }, [entry]);
        return result;
      },
      { initialProps: { ...READY, isChecking: true } },
    );
    rerender({ ...READY, isNothingFound: true });
    expect(committed).toEqual([
      'global_checking|running',
      'security_check_checked__title|sealed',
    ]);
  });

  it('goes straight to the action when the check had other findings', () => {
    const { result, rerender } = render({ ...READY, isChecking: true });
    rerender(READY);
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('does not announce a result that was already there when the page opened', () => {
    const { result } = render({ ...READY, isNothingFound: true });
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('keeps a blocked request from going ahead', () => {
    const { result } = render({ ...READY, isBlocked: true });
    expect(result.current.buttonProps.disabled).toBe(true);
    expect(result.current.buttonProps.bg).toBe('$bgDisabled');
  });

  it('shows the action while it is sent', () => {
    const { result } = render({ ...READY, isSending: true });
    expect(result.current.buttonProps.loading).toBe(true);
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });
});
