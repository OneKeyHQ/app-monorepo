/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import ClaimPage from '.';

import { render, screen } from '@testing-library/react';

type IPageProps = {
  children?: ReactNode;
  scrollEnabled?: boolean;
  scrollProps?: { keyboardShouldPersistTaps?: string };
};

let mockPageProps: IPageProps | undefined;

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
jest.mock('../../components/UniversalClaim', () => ({
  UniversalClaim: () => <span>claim form</span>,
}));
jest.mock('../../hooks/useProviderLabel', () => ({
  useProviderLabel: () => 'Lido',
}));
jest.mock('../../hooks/useUniversalHooks', () => ({
  useUniversalClaim: () => jest.fn(),
}));

// OK-70031: the keyboard covers the Claim button. Only a page that scrolls
// closes it on a tap beside the form and shows what it covers
it('scrolls, a press on the form going through while the keyboard is up', () => {
  render(<ClaimPage />);
  expect(screen.getByText('claim form')).toBeTruthy();
  expect(mockPageProps?.scrollEnabled).toBe(true);
  expect(mockPageProps?.scrollProps?.keyboardShouldPersistTaps).toBe('handled');
});
