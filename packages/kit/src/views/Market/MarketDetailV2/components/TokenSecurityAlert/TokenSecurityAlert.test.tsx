/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import { TokenSecurityAlert } from './TokenSecurityAlert';

const mockFetchSecurity = jest.fn<Promise<object>, [unknown]>();
let mockTokenDetail: object | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const View = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Icon: () => null,
    SizableText: View,
    XStack: View,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: () => ({ resolve: () => {}, reset: () => {} }),
    useNetInfo: () => ({}),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenSecurity: (params: unknown) => mockFetchSecurity(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    tokenAddress: '0xroute',
    networkId: 'evm--1',
    tokenDetail: mockTokenDetail,
  }),
}));
jest.mock('./components', () => ({
  TokenSecurityAlertDialogContent: () => null,
}));

it('requests the report while hidden, and again with the detail if that failed', async () => {
  // An abort is the one failure usePromiseResult does not rethrow.
  mockFetchSecurity.mockRejectedValueOnce(new DOMException('', 'AbortError'));
  mockFetchSecurity.mockResolvedValue({
    '0xroute': { honeypot: { riskType: 'risk' } },
  });
  const { rerender } = render(<TokenSecurityAlert hidden />);
  await act(async () => {});
  expect(mockFetchSecurity.mock.calls).toEqual([
    [{ contractAddress: '0xroute', chainId: 'evm--1' }],
  ]);

  mockTokenDetail = {};
  rerender(<TokenSecurityAlert hidden />);
  await act(async () => {});
  expect(mockFetchSecurity).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('1')).toBeNull();

  rerender(<TokenSecurityAlert />);
  expect(screen.getByText('1')).toBeTruthy();
});
