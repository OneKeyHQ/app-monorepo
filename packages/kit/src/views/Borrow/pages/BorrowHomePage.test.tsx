/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

// The page the phone apps load: Jest's web preset would pick the .web one
import BorrowHomePage from './BorrowHomePage.tsx';

let mockIsLoansPhase = false;
const mockNavigation = { name: 'navigation' };
const mockPopToEarnHome = jest.fn(
  async (_navigation: unknown, _params?: unknown) => undefined,
);

function MockPassThrough({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

jest.mock('../../Earn/earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) => phase === 'loans' && mockIsLoansPhase,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../Earn/earnUtils', () => ({
  EarnNavigation: {
    popToEarnHome: (navigation: unknown, params?: unknown) =>
      mockPopToEarnHome(navigation, params),
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@react-navigation/elements', () => ({
  useHeaderHeight: () => 0,
}));
jest.mock('@onekeyhq/components', () => ({
  HeaderIconButton: () => null,
  Page: Object.assign(
    ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    {
      Header: () => null,
      Body: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    },
  ),
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) => (
    <MockPassThrough>{children}</MockPassThrough>
  ),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
}));
jest.mock('../../../hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: {} }),
}));
jest.mock('../../Earn/components/ScopedEarnWindowReturn', () => ({
  ScopedEarnWindowReturn: () => null,
}));
jest.mock('../../Earn/EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children?: ReactNode }) => (
    <MockPassThrough>{children}</MockPassThrough>
  ),
}));
jest.mock('../../Earn/hooks/useHeaderHeightCacheKey', () => ({
  useHeaderHeightCacheKey: () => 'header',
}));
jest.mock('../../Earn/hooks/useNativeStackHeaderHeightEstimate', () => ({
  useNativeStackHeaderHeightEstimate: () => 0,
}));
jest.mock('../../Earn/hooks/useSettledHeaderHeight', () => ({
  useSettledHeaderHeight: () => ({ paddingTop: 0, isSettled: true }),
}));
jest.mock('../../Earn/hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxsByInfo: () => ({ filteredTxs: [] }),
}));
jest.mock('../../Staking/utils/utils', () => ({
  isBorrowTag: () => false,
}));
jest.mock('./BorrowHome', () => ({
  BorrowHome: () => <div data-testid="borrow-home" />,
}));

afterEach(() => {
  mockIsLoansPhase = false;
  jest.clearAllMocks();
});

describe('BorrowHomePage', () => {
  it('keeps the Borrow page on the phone apps before the Loans phase', () => {
    const view = render(<BorrowHomePage />);

    expect(view.getByTestId('borrow-home')).toBeTruthy();
    expect(mockPopToEarnHome).not.toHaveBeenCalled();
  });

  it("lands on the home's Loans tab once the Loans phase retires it", () => {
    mockIsLoansPhase = true;
    const view = render(<BorrowHomePage />);

    expect(view.queryByTestId('borrow-home')).toBeNull();
    expect(mockPopToEarnHome).toHaveBeenCalledTimes(1);
    expect(mockPopToEarnHome).toHaveBeenCalledWith(mockNavigation, {
      mode: 'borrow',
    });
  });
});
