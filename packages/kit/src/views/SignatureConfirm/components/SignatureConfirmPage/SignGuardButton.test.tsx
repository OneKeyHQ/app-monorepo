/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useSignGuardButton } from './SignGuardButton';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
// The hook is under test; the drawing (Reanimated) is not.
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

const READY: IStatus = { label: 'Confirm', glyph: 'FaceIdOutline' };

function show(status: Partial<IStatus>) {
  return renderHook(() => useSignGuardButton({ ...READY, ...status })).result
    .current;
}

describe('useSignGuardButton', () => {
  it('holds SignGuard’s logo alone while the check runs, and can’t be pressed', () => {
    const { words, surface, buttonProps } = show({ isChecking: true });
    expect(words).toEqual({
      text: 'sign_guard_checking_for_risks__title',
      isLogo: true,
    });
    expect(surface).toBe('waiting');
    expect(buttonProps).toMatchObject({
      disabled: true,
      'aria-label': 'sign_guard_checking_for_risks__title',
    });
  });

  it('reads as the action at once when nothing was found, with what asks after the tap (S4.1)', () => {
    const { words, surface, buttonProps } = show({});
    expect(words).toMatchObject({ text: 'Confirm', icon: 'FaceIdOutline' });
    expect(surface).toBe('action');
    expect(buttonProps.disabled).toBe(false);
  });

  it('waits for a request of the wallet’s own under its own words, without SignGuard', () => {
    const { words, buttonProps } = show({
      isChecking: true,
      isInternalRequest: true,
    });
    expect(words.text).toBe('Confirm');
    expect(words.isLogo).toBeUndefined();
    expect(buttonProps).toMatchObject({ disabled: true, 'aria-busy': true });
  });

  it('says what it waits for when something is read again (T3.6)', () => {
    expect(
      show({ isWaiting: true, waitingLabel: 'Updating network fee' }),
    ).toMatchObject({
      surface: 'waiting',
      words: { text: 'Updating network fee' },
      buttonProps: { disabled: true },
    });
    expect(show({ isWaiting: true }).words.text).toBe('Confirm');
  });

  it('names what blocks it, without the glyph', () => {
    const { words, surface, buttonProps } = show({
      label: 'Insufficient ETH',
      isBlocked: true,
    });
    expect(words).toMatchObject({ text: 'Insufficient ETH' });
    expect(words.icon).toBeUndefined();
    expect(surface).toBe('blocked');
    expect(buttonProps.disabled).toBe(true);
  });

  it('is off until the tick, yet still reached and pressed', () => {
    const { state, surface, buttonProps } = show({ isTickMissing: true });
    expect(state).toBe('off');
    expect(surface).toBe('blocked');
    expect(buttonProps).toMatchObject({
      disabled: false,
      'aria-disabled': true,
    });
    // What blocks the request comes first: the tick alone wouldn't free it.
    expect(show({ isTickMissing: true, isBlocked: true }).state).toBe(
      'blocked',
    );
  });

  it('turns to a spinner in its own place while it sends', () => {
    const { words, surface, buttonProps } = show({ isSending: true });
    expect(words).toMatchObject({ text: 'Confirm', isBusy: true });
    expect(words.icon).toBeUndefined();
    expect(surface).toBe('action');
    expect(buttonProps).toMatchObject({ disabled: true, 'aria-busy': true });
  });

  it('is white on solid red for going ahead past a malicious finding', () => {
    expect(show({ tone: 'critical', glyph: undefined })).toMatchObject({
      surface: 'critical',
      words: { color: '$textOnColor' },
    });
    expect(
      show({ tone: 'critical', glyph: undefined, isSending: true }),
    ).toMatchObject({
      surface: 'critical',
      words: { isBusy: true, iconColor: '$iconOnColor' },
    });
  });
});
