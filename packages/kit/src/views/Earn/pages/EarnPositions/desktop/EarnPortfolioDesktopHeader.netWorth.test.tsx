/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { EarnPortfolioDesktopHeader } from './EarnPortfolioDesktopHeader';

const mockAmountRenders = jest.fn();

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    IconButton: () => null,
    PROPORTIONAL_NUMS: ['proportional-nums'],
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Tooltip: () => null,
    XStack: Box,
    YStack: Box,
  };
});
// The amount as the wallet formats it; each render counted
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => {
    mockAmountRenders();
    return <span>{children}</span>;
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  settingsValuePersistAtom: {},
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../../components/desktopHome/earnDesktopColorEase', () => ({
  ANIMATE_ONLY_BG_COLOR: [],
}));
jest.mock('../../../components/desktopHome/EarnDesktopProtocolSplit', () => ({
  SkeletonLine: () => <span>skeleton</span>,
}));
jest.mock('../../../components/desktopHome/EarnEarnings24hLine', () => ({
  EarnEarnings24hLine: () => null,
  TEXT_BEFORE_ICON_SPACE: 2,
}));
jest.mock('../../../components/EarnTotalEarned/EarnAccountTotalEarned', () => ({
  EarnAccountTotalEarnedLine: () => null,
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockAmountRenders.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it.each([
  { layout: 'wide', phone: false },
  { layout: 'phone design', phone: true },
])(
  'holds Net Worth still to the cent between reads, $layout (PORT-22)',
  ({ phone }) => {
    render(
      <EarnPortfolioDesktopHeader
        phone={phone}
        netWorth="128.53"
        earnings24h="0.4"
        showEarnings
        isLoading={false}
      />,
    );
    const figure = screen.getByTestId('earn-my-portfolio-net-worth');
    expect(figure.textContent).toBe('128.53');
    const renders = mockAmountRenders.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(figure.textContent).toBe('128.53');
    // Nothing redraws it while time passes
    expect(mockAmountRenders).toHaveBeenCalledTimes(renders);
  },
);
