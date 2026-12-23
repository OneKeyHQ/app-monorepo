/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import ClaimPage from '.';

import { render, screen } from '@testing-library/react';

type IPageProps = {
  children?: ReactNode;
  scrollEnabled?: boolean;
  scrollProps?: {
    keyboardShouldPersistTaps?: string;
    onTouchStart?: (event: unknown) => void;
    onScrollBeginDrag?: () => void;
  };
};

let mockPageProps: IPageProps | undefined;
const mockFormTouch = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Page: Object.assign(
      (props: IPageProps) => {
        mockPageProps = props;
        return <div>{props.children}</div>;
      },
      { Header: () => null, Body: Box },
    ),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: { accountId: 'account-a', networkId: 'evm--1' },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  getEarnAnalyticsLayout: () => 'phone',
  useIsEarnDesktopDesign: () => false,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);
jest.mock('../../components/UniversalClaim', () => {
  const { useContext, useEffect } =
    jest.requireActual<typeof import('react')>('react');
  const { EarnFormPageTouchContext } = jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise')
  >('@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise');
  return {
    UniversalClaim: () => {
      // As the form does while its keypad is up
      const pageTouchTarget = useContext(EarnFormPageTouchContext);
      useEffect(() => {
        if (pageTouchTarget) pageTouchTarget.current = mockFormTouch;
      }, [pageTouchTarget]);
      return <span>claim form</span>;
    },
  };
});
jest.mock('../../hooks/useProviderLabel', () => ({
  useProviderLabel: () => 'Lido',
}));
jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalClaim: () => jest.fn(),
}));

// OK-70031: the keypad covers the Claim button. Only a page that scrolls shows
// what it covers, and only one that hands its touches to the form puts it away
// on a tap beside it or a drag
it('scrolls, and hands the form the touches that land beside it and the drags', () => {
  render(<ClaimPage />);
  expect(screen.getByText('claim form')).toBeTruthy();
  expect(mockPageProps?.scrollEnabled).toBe(true);
  expect(mockPageProps?.scrollProps?.keyboardShouldPersistTaps).toBe('handled');
  const touch = { nativeEvent: { timestamp: 1 } };
  mockPageProps?.scrollProps?.onTouchStart?.(touch);
  expect(mockFormTouch).toHaveBeenCalledWith(touch);
  mockPageProps?.scrollProps?.onScrollBeginDrag?.();
  expect(mockFormTouch).toHaveBeenLastCalledWith();
});
