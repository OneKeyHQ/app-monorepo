/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { Overview } from './Overview';

import type { IEarnAccountTotalEarned } from '../hooks/usePortfolioEarnings';

let mockTotalEarned: IEarnAccountTotalEarned | undefined;
let mockIsFocused = true;
let mockPhoneHomeOn = false;
const mockRefreshTotalEarned = jest.fn(async () => undefined);

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    IconButton: ({
      testID,
      icon,
      onPress,
    }: {
      testID?: string;
      icon?: string;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-icon={icon}
        aria-label={icon}
        onClick={onPress}
      />
    ),
    NumberSizeableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    SizableText: ({
      children,
      testID,
      color,
    }: {
      children?: ReactNode;
      testID?: string;
      color?: string;
    }) => (
      <span data-testid={testID} data-color={color}>
        {children}
      </span>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: 'hd-1--m/44/60/0', indexedAccountId: 'hd-1--0' },
      indexedAccount: { id: 'hd-1--0' },
    },
  }),
}));
jest.mock('../../../states/jotai/contexts/earn', () => ({
  useEarnAtom: () => [{ earnAccount: {} }],
}));
jest.mock('../hooks/useEarnAccountKey', () => ({
  useEarnAccountKey: () => 'hd-1--0',
}));
jest.mock('../utils/portfolioAccountScope', () => ({
  earnPortfolioDataScope: () => 'scope',
  getScopedPortfolioEarnAccount: () => ({
    totalFiatValue: '30.45',
    earnings24h: '0.0034',
  }),
}));
jest.mock('../earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) => phase === 'home' && mockPhoneHomeOn,
}));
jest.mock('./EarnTotalEarned/useEarnAccountTotalEarned', () => ({
  useEarnAccountTotalEarned: (
    _activeAccount?: unknown,
    options?: { enabled?: boolean },
  ) => ({
    totalEarned: options?.enabled === false ? undefined : mockTotalEarned,
    refreshTotalEarned:
      options?.enabled === false
        ? async () => undefined
        : mockRefreshTotalEarned,
  }),
}));
jest.mock('./EarnTotalEarned/EarnAccountTotalEarned', () => ({
  EarnAccountTotalEarnedLine: ({
    totalEarned,
    paused,
  }: {
    totalEarned: { value: string };
    paused?: boolean;
  }) => (
    <span data-testid="total-earned-line" data-paused={String(paused)}>
      {totalEarned.value}
    </span>
  ),
}));

const totalEarned = {
  value: '1.553180214377',
  ratePerDay: '0.01',
  asOf: 1,
} as unknown as IEarnAccountTotalEarned;

beforeEach(() => {
  mockTotalEarned = undefined;
  mockIsFocused = true;
  mockPhoneHomeOn = false;
  mockRefreshTotalEarned.mockClear();
});

describe('Overview (legacy native home)', () => {
  it('keeps 24h earnings while the phone home phase is off', () => {
    mockTotalEarned = totalEarned;
    const onRefresh = jest.fn();
    render(<Overview isLoading={false} onRefresh={onRefresh} />);
    const earnings = screen.getByTestId('earn-overview-24h-earnings');
    expect(earnings.textContent).toBe('+$0.0034');
    expect(earnings.dataset.color).toBe('$textSuccess');
    expect(screen.getByText(ETranslations.earn_24h_earnings)).toBeTruthy();
    expect(screen.queryByTestId('total-earned-line')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'RefreshCcwOutline' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(mockRefreshTotalEarned).not.toHaveBeenCalled();
  });

  describe('when the phone home phase is enabled', () => {
    beforeEach(() => {
      mockPhoneHomeOn = true;
    });

    it('keeps the 24h estimate until the server counts every position', () => {
      render(<Overview isLoading={false} onRefresh={jest.fn()} />);
      const earnings = screen.getByTestId('earn-overview-24h-earnings');
      expect(earnings.textContent).toBe('+$0.0034');
      expect(earnings.dataset.color).toBe('$textSuccess');
      expect(screen.getByText(ETranslations.earn_24h_earnings)).toBeTruthy();
      expect(screen.queryByTestId('total-earned-line')).toBeNull();
    });

    it('puts Total earned in its place once it does, with no 24h figure', () => {
      mockTotalEarned = totalEarned;
      render(<Overview isLoading={false} onRefresh={jest.fn()} />);
      const line = screen.getByTestId('total-earned-line');
      expect(line.textContent).toBe('1.553180214377');
      expect(line.dataset.paused).toBe('false');
      expect(screen.queryByTestId('earn-overview-24h-earnings')).toBeNull();
      expect(screen.queryByText(ETranslations.earn_24h_earnings)).toBeNull();
    });

    it('stops the figure counting while the page is left', () => {
      mockTotalEarned = totalEarned;
      mockIsFocused = false;
      render(<Overview isLoading={false} onRefresh={jest.fn()} />);
      expect(screen.getByTestId('total-earned-line').dataset.paused).toBe(
        'true',
      );
    });

    it('reads Total earned again with the portfolio on refresh', () => {
      mockTotalEarned = totalEarned;
      const onRefresh = jest.fn();
      render(<Overview isLoading={false} onRefresh={onRefresh} />);
      fireEvent.click(screen.getByTestId('earn-icon-btn'));
      expect(onRefresh).toHaveBeenCalledTimes(1);
      expect(mockRefreshTotalEarned).toHaveBeenCalledTimes(1);
    });
  });
});
