/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { GroupRow } from './GroupRow';

type IBox = {
  children?: ReactNode;
  testID?: string;
  'aria-hidden'?: boolean;
};
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children, testID, 'aria-hidden': ariaHidden }: IBox) => (
    <div data-testid={testID} aria-hidden={ariaHidden}>
      {children}
    </div>
  );
  const Nothing = () => null;
  return {
    Badge: Object.assign(Box, { Text: Box }),
    HeightTransition: ({
      children,
      hide,
      duration,
    }: {
      children?: ReactNode;
      hide?: boolean;
      duration?: number;
    }) => (
      <div
        data-testid="fold"
        data-hide={String(Boolean(hide))}
        data-duration={duration}
      >
        {children}
      </div>
    ),
    Icon: Nothing,
    SizableText: ({ children }: IBox) => <span>{children}</span>,
    View: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => 'smooth' },
  useReducedMotion: () => false,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingActivityIndicator',
  () => ({ PendingIndicator: () => null }),
);
jest.mock('../../../components/desktopHome/earnDesktopColorEase', () => ({
  ANIMATE_ONLY_BG_COLOR: [],
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../../hooks/useEarnLayout', () => ({
  useIsEarnDesktopDesign: () => true,
}));
jest.mock('./portfolioPhoneDesign', () => ({
  usePortfolioPhoneDesign: () => false,
}));
jest.mock('./portfolioTableLayout', () => ({
  usePortfolioTableLayout: () => true,
}));

const group = (expanded: boolean) => (
  <GroupRow name="Pendle" total="$1.84" expanded={expanded} onToggle={() => {}}>
    <span key="a">position</span>
  </GroupRow>
);
const fold = () => screen.getByTestId('fold');

describe("a group's fold (OK-69811)", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows its cards when opened again while it shuts', () => {
    const { rerender } = render(group(true));
    expect(fold().dataset.hide).toBe('false');
    rerender(group(false));
    // Shutting: still drawn, on its way out over the fold's 200 ms
    expect(fold().dataset.hide).toBe('true');
    expect(fold().dataset.duration).toBe('200');
    expect(screen.getByText('position')).toBeTruthy();
    // Opened again inside the window an exit animation used to hold
    act(() => jest.advanceTimersByTime(230));
    rerender(group(true));
    expect(fold().dataset.hide).toBe('false');
    expect(fold().dataset.duration).toBe('250');
    expect(screen.getByText('position').closest('[aria-hidden="true"]')).toBe(
      null,
    );
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByText('position')).toBeTruthy();
  });

  it('keeps no room for its cards once shut', () => {
    const { rerender } = render(group(true));
    rerender(group(false));
    act(() => jest.advanceTimersByTime(260));
    expect(screen.queryByText('position')).toBeNull();
    expect(fold().dataset.hide).toBe('true');
  });
});
