/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { useSwapXmrPaymentCheck } from './useSwapXmrPaymentCheck';

const mockCheck = jest.fn<Promise<void>, [unknown]>();
const insufficient = new OneKeyLocalError({
  key: ETranslations.send_error_insufficient_balance,
});

jest.mock('@onekeyhq/components', () => {
  const defer = {
    promise: Promise.resolve(),
    resolve: jest.fn(),
    reset: jest.fn(),
  };
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: () => defer,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      checkXmrSwapPaymentWithFee: (params: unknown) => mockCheck(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

const payment = {
  networkId: 'xmr--0',
  accountId: 'xmr-test-account',
  fromAddress: 'xmr-test-address',
  amount: '0.1618',
  balance: '0.16182025',
};

beforeEach(() => mockCheck.mockReset());

it('checks fees before the user acts and replaces the result when the amount changes', async () => {
  mockCheck
    .mockRejectedValueOnce(insufficient)
    .mockResolvedValueOnce(undefined);
  const { result, rerender } = renderHook(useSwapXmrPaymentCheck, {
    initialProps: payment,
  });
  expect(result.current).toBe('checking');
  await waitFor(() => expect(result.current).toBe('insufficient'));
  expect(mockCheck).toHaveBeenCalledWith({
    networkId: payment.networkId,
    accountId: payment.accountId,
    fromAddress: payment.fromAddress,
    amountAtomic: '161800000000',
  });
  rerender({ ...payment, amount: '0.15' });
  expect(result.current).toBe('checking');
  await waitFor(() => expect(result.current).toBe('sufficient'));
});

it('ignores an insufficient response from the previous account', async () => {
  let finishPrevious: (() => void) | undefined;
  mockCheck
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          finishPrevious = () => reject(insufficient);
        }),
    )
    .mockResolvedValueOnce(undefined);
  const { result, rerender } = renderHook(useSwapXmrPaymentCheck, {
    initialProps: payment,
  });
  await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
  rerender({ ...payment, accountId: 'other-account' });
  await act(async () => finishPrevious?.());
  expect(result.current).toBe('checking');
  await waitFor(() => expect(result.current).toBe('sufficient'));
});

it('checks a trailing decimal without rechecking the same atomic amount', async () => {
  mockCheck.mockRejectedValueOnce(insufficient);
  const { result, rerender } = renderHook(useSwapXmrPaymentCheck, {
    initialProps: { ...payment, amount: '1.', balance: '1.000000000001' },
  });
  await waitFor(() => expect(result.current).toBe('insufficient'));
  expect(mockCheck).toHaveBeenCalledWith(
    expect.objectContaining({ amountAtomic: '1000000000000' }),
  );
  rerender({ ...payment, amount: '1', balance: '1.000000000001' });
  expect(result.current).toBe('insufficient');
  expect(mockCheck).toHaveBeenCalledTimes(1);
});
