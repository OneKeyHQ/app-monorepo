/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useSignGuardFooter } from './SignGuardFooter';

import type { ISignGuardVerdict } from './signGuardVerdict';

const mockHaptics = {
  warning: jest.fn<void, []>(),
  error: jest.fn<void, []>(),
};

// The footer's state is under test; its drawing is not.
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('react-native', () => ({
  AccessibilityInfo: { announceForAccessibility: jest.fn() },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {},
  Easing: { bezier: () => (t: number) => t },
}));
jest.mock('@onekeyhq/components', () => ({
  AndroidHaptics: {},
  Haptics: {
    warning: () => mockHaptics.warning(),
    error: () => mockHaptics.error(),
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({
  CONFIRM_WIDE_BUTTON: {},
}));
jest.mock('./SignGuardBorderBeam', () => ({}));
jest.mock('./SignGuardButton', () => ({}));
jest.mock('./SignGuardCardParts', () => ({}));
jest.mock('./SignGuardWords', () => ({}));

type IParams = Parameters<typeof useSignGuardFooter>[0];

const CLEAN: ISignGuardVerdict = {
  lines: [],
  isTickNeeded: false,
  hasFlaggedRow: false,
  key: 'clean',
};
const UNVERIFIED: ISignGuardVerdict = {
  ...CLEAN,
  lines: [
    {
      id: 'site-unknown',
      tone: 'neutral',
      title: 'Not verified',
      reason: 'So',
    },
  ],
  key: 'unverified',
};
const FLAGGED: ISignGuardVerdict = {
  lines: [
    { id: 'address', tone: 'critical', title: 'Scam address' },
    { id: 'site-medium', tone: 'caution', title: 'Suspicious' },
  ],
  isTickNeeded: true,
  hasFlaggedRow: true,
  key: 'flagged',
};

const CHECKING: IParams = {
  verdict: undefined,
  isPending: true,
  isLoading: false,
  requestKey: 'request-1',
  isInFront: true,
};
const ended = (verdict: ISignGuardVerdict): IParams => ({
  ...CHECKING,
  verdict,
  isPending: false,
});

function render(initialProps: IParams) {
  return renderHook((params: IParams) => useSignGuardFooter(params), {
    initialProps,
  });
}

describe('useSignGuardFooter', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('checks until the check has ended and the request has loaded', () => {
    const { result, rerender } = render(CHECKING);
    expect(result.current).toMatchObject({ isChecking: true, isCard: false });
    rerender({ ...ended(FLAGGED), isLoading: true });
    expect(result.current).toMatchObject({ isChecking: true, isCard: false });
    rerender(ended(FLAGGED));
    expect(result.current).toMatchObject({ isChecking: false, isCard: true });
  });

  it('goes straight to the action when nothing was found', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(CLEAN));
    expect(result.current).toMatchObject({
      isChecking: false,
      isWaiting: false,
      isCard: false,
      isTickNeeded: false,
      heard: [],
    });
  });

  it('grows the card once, as it lands in view', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(FLAGGED));
    expect(result.current.isGrowing).toBe(true);
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current).toMatchObject({ isCard: true, isGrowing: false });
    // Another page opened over the request and closed again leaves it as it was.
    rerender({ ...ended(FLAGGED), isInFront: false });
    rerender(ended(FLAGGED));
    expect(result.current.isGrowing).toBe(false);
  });

  it('only shows the card that lands while another page is open, or that was there from the start', () => {
    const behind = render({ ...CHECKING, isInFront: false });
    behind.rerender({ ...ended(FLAGGED), isInFront: false });
    expect(behind.result.current).toMatchObject({
      isCard: true,
      isGrowing: false,
    });
    expect(render(ended(FLAGGED)).result.current).toMatchObject({
      isCard: true,
    });
  });

  it('ignores presses for a moment where nothing is to be ticked', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(UNVERIFIED));
    expect(result.current.isGuarded).toBe(true);
    act(() => {
      jest.advanceTimersByTime(499);
    });
    expect(result.current.isGuarded).toBe(true);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.isGuarded).toBe(false);
    // Where something is, the tick keeps the press off.
    const ticked = render(CHECKING);
    ticked.rerender(ended(FLAGGED));
    expect(ticked.result.current).toMatchObject({
      isTickNeeded: true,
      isGuarded: false,
    });
  });

  it('keeps the card while the request is checked again, and takes what is found then', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(UNVERIFIED));
    rerender({ ...ended(UNVERIFIED), isPending: true });
    expect(result.current).toMatchObject({
      isChecking: false,
      isWaiting: true,
      isCard: true,
    });
    rerender(ended(FLAGGED));
    expect(result.current).toMatchObject({
      isWaiting: false,
      isRed: true,
      key: 'flagged',
    });
  });

  it('starts the next request over', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(FLAGGED));
    rerender({ ...CHECKING, requestKey: 'request-2' });
    expect(result.current).toMatchObject({
      isChecking: true,
      isCard: false,
      isTickNeeded: false,
      key: '',
    });
  });

  it('is felt and heard as it lands, once for each thing found', () => {
    const { result, rerender } = render(CHECKING);
    rerender(ended(UNVERIFIED));
    expect(result.current.heard).toEqual(['Not verified. So']);
    expect(mockHaptics.warning).not.toHaveBeenCalled();
    rerender(ended(FLAGGED));
    // The same thing, read again.
    rerender(ended({ ...FLAGGED, lines: [...FLAGGED.lines] }));
    expect(mockHaptics.error).toHaveBeenCalledTimes(1);
    expect(result.current.heard).toEqual(['Scam address', 'Suspicious']);
  });
});
