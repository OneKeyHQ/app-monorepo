/** @jest-environment jsdom */

import { useEffect, useState } from 'react';

import { act, renderHook } from '@testing-library/react';

import { useSignGuardButton } from './SignGuardButton';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
// The hook is under test; the drawing (Reanimated, the ring) is not.
jest.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => (t: number) => t },
}));
jest.mock('./SignGuardWords', () => ({
  SignGuardWords: () => null,
  useSignGuardSurfaceStyle: () => ({}),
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
  isLoading: false,
  isPastCheckLimit: false,
  isNothingFound: false,
  isSending: false,
  isBlocked: false,
  onConfirm: () => {},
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

  it('puts what asks after the tap before the action, and only on the action (S4.1)', () => {
    const { result, rerender } = render({
      ...READY,
      glyph: 'FaceIdOutline',
      isChecking: true,
    });
    // Checking carries no glyph: the light on the edge says it is SignGuard.
    expect(result.current.words.icon).toBeUndefined();
    expect(result.current.isBeamOn).toBe(true);
    rerender({ ...READY, glyph: 'FaceIdOutline' });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.words).toMatchObject({
      text: 'Confirm',
      icon: 'FaceIdOutline',
    });
    rerender({ ...READY, glyph: 'FaceIdOutline', isBlocked: true });
    expect(result.current.words.icon).toBeUndefined();
  });

  it('waits while the check runs', () => {
    const { result } = render({ ...READY, isChecking: true });
    expect(result.current.surface).toBe('waiting');
    expect(result.current.buttonProps['aria-label']).toBe(
      'sign_guard_checking_for_risks__title',
    );
  });

  it('keeps a tap made while checking and goes ahead at once when nothing is found', () => {
    const onConfirm = jest.fn();
    const { result, rerender } = render({
      ...READY,
      isChecking: true,
      onConfirm,
    });
    act(() => {
      result.current.onPress();
    });
    expect(result.current.isTapKept).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    rerender({ ...READY, isNothingFound: true, onConfirm });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(result.current.isTapKept).toBe(false);
  });

  it('turns a kept tap straight to the spinner, never through Checked or the action, and back to the action', () => {
    const seen: string[] = [];
    const { result, rerender } = renderHook(
      (props: {
        isChecking: boolean;
        isNothingFound: boolean;
        isDone: boolean;
      }) => {
        const [isSending, setIsSending] = useState(false);
        const button = useSignGuardButton({
          ...READY,
          isChecking: props.isChecking,
          isNothingFound: props.isNothingFound,
          isSending: isSending && !props.isDone,
          // As the pages do: the request says it sends in the same tick the tap goes ahead.
          onConfirm: () => setIsSending(true),
        });
        // Only what is drawn: a render thrown away for an update made while rendering never reaches the screen.
        const drawn = button.words.isBusy ? 'busy' : button.words.text;
        useEffect(() => {
          seen.push(drawn);
        }, [drawn]);
        return button;
      },
      {
        initialProps: {
          isChecking: true,
          isNothingFound: false,
          isDone: false,
        },
      },
    );
    act(() => {
      result.current.onPress();
    });
    seen.length = 0;
    rerender({ isChecking: false, isNothingFound: true, isDone: false });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((words) => words === 'busy')).toBe(true);
    // A send that fails reads as the action again, not as Checked.
    rerender({ isChecking: false, isNothingFound: true, isDone: true });
    expect(result.current.words.text).toBe('Confirm');
    expect(result.current.words.isBusy).toBeUndefined();
  });

  it('drops a kept tap when the check runs past its limit, and confirms as usual after it', () => {
    const onConfirm = jest.fn();
    const { result, rerender } = render({
      ...READY,
      isChecking: true,
      onConfirm,
    });
    act(() => {
      result.current.onPress();
    });
    rerender({ ...READY, isChecking: true, isPastCheckLimit: true, onConfirm });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(result.current.isTapKept).toBe(false);
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
    expect(result.current.surface).toBe('action');
    act(() => {
      result.current.onPress();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('still waits for the request itself past the limit', () => {
    const { result } = render({
      ...READY,
      isChecking: true,
      isLoading: true,
      isPastCheckLimit: true,
    });
    expect(result.current.buttonProps['aria-label']).toBe(
      'sign_guard_checking_for_risks__title',
    );
  });

  it('does not say Checked when the check ends after the limit', () => {
    const { result, rerender } = render({
      ...READY,
      isChecking: true,
      isPastCheckLimit: true,
    });
    rerender({ ...READY, isPastCheckLimit: true, isNothingFound: true });
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('loads a request the wallet makes itself as loading: the action greyed, no light, no check words', () => {
    const { result } = render({
      ...READY,
      isChecking: true,
      isLoading: true,
      isInternalRequest: true,
    });
    expect(result.current.surface).toBe('waiting');
    expect(result.current.words).toMatchObject({
      text: 'Confirm',
      color: '$textSubdued',
    });
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
    expect(result.current.buttonProps['aria-busy']).toBe(true);
    expect(result.current.isBeamOn).toBe(false);
    expect(result.current.isShowingCheck).toBe(false);
  });

  it("keeps no tap while the wallet's own request loads, and never says Checked after", () => {
    const onConfirm = jest.fn();
    const { result, rerender } = render({
      ...READY,
      isLoading: true,
      isInternalRequest: true,
      onConfirm,
    });
    act(() => {
      result.current.onPress();
    });
    expect(result.current.isTapKept).toBe(false);
    rerender({
      ...READY,
      isNothingFound: true,
      isInternalRequest: true,
      onConfirm,
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
    expect(result.current.surface).toBe('action');
    act(() => {
      result.current.onPress();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('says Checked for a moment when nothing is found, then reads as the action', () => {
    const { result, rerender } = render({ ...READY, isChecking: true });
    rerender({ ...READY, isNothingFound: true });
    expect(result.current.buttonProps['aria-label']).toBe(
      'security_check_checked__title',
    );
    // Checked is live: a tap confirms.
    expect(result.current.buttonProps.disabled).toBe(false);
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('goes from Checking straight to Checked, never showing the action in between', () => {
    // Only what is committed reaches the screen.
    const committed: string[] = [];
    const { rerender } = renderHook(
      (props: IStatus) => {
        const result = useSignGuardButton(props);
        const entry = `${String(result.buttonProps['aria-label'])}|${String(
          result.isBeamOn,
        )}`;
        useEffect(() => {
          committed.push(entry);
        }, [entry]);
        return result;
      },
      { initialProps: { ...READY, isChecking: true } },
    );
    rerender({ ...READY, isNothingFound: true });
    expect(committed).toEqual([
      'sign_guard_checking_for_risks__title|true',
      'security_check_checked__title|false',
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
    expect(result.current.surface).toBe('blocked');
  });

  it('shows a spinner in the middle, in place of the words, while it is sent', () => {
    const { result } = render({ ...READY, isSending: true });
    expect(result.current.words.isBusy).toBe(true);
    expect(result.current.buttonProps.loading).toBeUndefined();
    expect(result.current.buttonProps.disabled).toBe(true);
    expect(result.current.buttonProps['aria-busy']).toBe(true);
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });

  it('waits under the fee update, without the light, when only the fee is estimated again', () => {
    const { result } = render({
      ...READY,
      isNothingFound: true,
      isLoading: true,
      refreshingLabel: 'Updating network fee',
    });
    expect(result.current.buttonProps['aria-label']).toBe(
      'Updating network fee',
    );
    expect(result.current.surface).toBe('waiting');
    expect(result.current.isBeamOn).toBe(false);
  });

  it('keeps no tap while the fee updates, and says nothing when it is back', () => {
    const onConfirm = jest.fn();
    const { result, rerender } = render({
      ...READY,
      isNothingFound: true,
      onConfirm,
    });
    rerender({
      ...READY,
      isNothingFound: true,
      isLoading: true,
      refreshingLabel: 'Updating network fee',
      onConfirm,
    });
    act(() => {
      result.current.onPress();
    });
    expect(result.current.isTapKept).toBe(false);
    rerender({ ...READY, isNothingFound: true, onConfirm });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(result.current.buttonProps['aria-label']).toBe('Confirm');
  });
});
