/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/SignatureConfirm/components/SignatureConfirmPage/SignGuardNextRequest.test.tsx

In a row of requests the next one comes into the same sheet: the one before
fades out where it stands and takes no tap, then the next is drawn. Once the
one before is gone it must not be taken for leaving again, or the next is
never drawn.
*/
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { SIGN_GUARD_FADE_OUT, SignGuardNextRequest } from './SignGuardPush';

// The opacities the view was sent to, in order.
const mockOpacities: number[] = [];

jest.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-native-reanimated', () => {
  const View = ({
    children,
    pointerEvents,
  }: {
    children?: ReactNode;
    pointerEvents?: string;
  }) => (
    <div data-testid="request" data-pointer-events={pointerEvents}>
      {children}
    </div>
  );
  const curve = (t: number) => t;
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  // The view's opacity starts at 1 and its shift at 0; only the opacity is followed.
  const sharedValue = (initial: number) => {
    let current = initial;
    return {
      get value() {
        return current;
      },
      set value(next: number) {
        current = next;
        if (initial === 1) {
          mockOpacities.push(next);
        }
      },
    };
  };
  return {
    __esModule: true,
    default: { View },
    Easing: { bezier: () => curve, linear: curve },
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => false,
    // One value for the life of the view, as the real one is.
    useSharedValue: (initial: number) => useRef(sharedValue(initial)).current,
    withDelay: (_: number, value: number) => value,
    // Where each ends up.
    withSequence: (...values: number[]) => values[values.length - 1],
    withTiming: (value: number) => value,
  };
});
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('./SignatureConfirmHeaderTitle', () => ({
  SIGNATURE_CONFIRM_TITLE_ALIGN: 'left',
}));
jest.mock('./SignatureConfirmRow', () => ({}));
jest.mock('./signGuardCard', () => ({}));
jest.mock('./SignGuardWords', () => ({
  SIGN_GUARD_EASE_OUT: (t: number) => t,
  SIGN_GUARD_MOTION: { reducedMs: 100 },
}));

const FADE_OUT_MS = SIGN_GUARD_FADE_OUT.duration;

function request(position: number, content: string, isReading = false) {
  return (
    <SignGuardNextRequest position={position} isReading={isReading}>
      <span>{content}</span>
    </SignGuardNextRequest>
  );
}

function drawn() {
  const view = screen.getByTestId('request');
  return {
    content: view.textContent,
    takesTaps: view.getAttribute('data-pointer-events') === 'auto',
  };
}

function wait(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

describe('SignGuardNextRequest', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockOpacities.length = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps the one before drawn, taking no tap, while it fades out', () => {
    const { rerender } = render(request(0, 'first'));
    expect(drawn()).toEqual({ content: 'first', takesTaps: true });

    rerender(request(1, 'second'));

    expect(drawn()).toEqual({ content: 'first', takesTaps: false });
    expect(mockOpacities).toEqual([0]);
  });

  it('draws the next request once the one before has faded out', () => {
    const { rerender } = render(request(0, 'first'));
    rerender(request(1, 'second'));

    wait(FADE_OUT_MS);

    expect(drawn()).toEqual({ content: 'second', takesTaps: true });
    // Out, then in: it does not go on fading out what is already gone.
    expect(mockOpacities).toEqual([0, 1]);
    wait(FADE_OUT_MS * 10);
    expect(drawn()).toEqual({ content: 'second', takesTaps: true });
    expect(mockOpacities).toEqual([0, 1]);
  });

  it('draws the next request as it is read, after the fade', () => {
    const { rerender } = render(request(0, 'first'));
    rerender(request(1, 'reading the second', true));
    wait(FADE_OUT_MS);
    expect(drawn()).toEqual({ content: 'reading the second', takesTaps: true });

    rerender(request(1, 'second'));

    expect(drawn()).toEqual({ content: 'second', takesTaps: true });
    expect(mockOpacities).toEqual([0, 1]);
  });

  it('ends on the last request when the row moves on twice during one fade', () => {
    const { rerender } = render(request(0, 'first'));
    rerender(request(1, 'second'));
    wait(FADE_OUT_MS / 2);
    rerender(request(2, 'third'));
    expect(drawn()).toEqual({ content: 'first', takesTaps: false });

    wait(FADE_OUT_MS);

    expect(drawn()).toEqual({ content: 'third', takesTaps: true });
  });

  it('fades the second out for the third when the row moves on again', () => {
    const { rerender } = render(request(0, 'first'));
    rerender(request(1, 'second'));
    wait(FADE_OUT_MS);

    rerender(request(2, 'third'));
    expect(drawn()).toEqual({ content: 'second', takesTaps: false });
    wait(FADE_OUT_MS);

    expect(drawn()).toEqual({ content: 'third', takesTaps: true });
    expect(mockOpacities).toEqual([0, 1, 0, 1]);
  });

  it('changes what a request shows in place, with no fade, when the row does not move', () => {
    const { rerender } = render(request(0, 'first'));

    rerender(request(0, 'first, read'));

    expect(drawn()).toEqual({ content: 'first, read', takesTaps: true });
    expect(mockOpacities).toEqual([]);
  });
});
