/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import { TokenSecurityAlert } from './TokenSecurityAlert';

const mockUseTokenSecurity = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const View = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Badge: View,
    Button: View,
    Dialog: { show: jest.fn() },
    Divider: () => null,
    Icon: () => null,
    SizableText: View,
    Stack: View,
    XStack: View,
    // Deep `@onekeyhq/components/...` imports resolve to this same mock.
    NATIVE_HIT_SLOP: undefined,
  };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({ tokenAddress: '0xroute', networkId: 'evm--1' }),
}));
jest.mock('./components', () => ({
  TokenSecurityAlertDialogContent: () => null,
}));
jest.mock('./hooks', () => ({
  useTokenSecurity: (params: unknown) => {
    mockUseTokenSecurity(params);
    return {
      securityData: { honeypot: {} },
      securityStatus: 'risk',
      riskCount: 2,
      cautionCount: 1,
    };
  },
}));

it('requests the report while hidden and draws it once shown', () => {
  const { rerender } = render(<TokenSecurityAlert hidden />);

  expect(mockUseTokenSecurity).toHaveBeenCalledWith({
    tokenAddress: '0xroute',
    networkId: 'evm--1',
  });
  expect(screen.queryByText('3')).toBeNull();

  rerender(<TokenSecurityAlert />);

  expect(screen.getByText('3')).toBeTruthy();
});
