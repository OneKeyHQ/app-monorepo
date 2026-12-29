/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';

import { usePrimePaymentMethods } from './usePrimePaymentMethods.web-embed';

const mockPurchase = jest.fn<Promise<unknown>, [unknown]>();
const mockPrimeSubscribeFailed = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/shared/src/modules3rdParty/stripe-v3', () => ({}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: {
      subscription: {
        primeSubscribeFailed: (event: unknown) =>
          mockPrimeSubscribeFailed(event),
      },
    },
  },
}));

jest.mock('../purchasesSdk/purchasesSdkWebLoader', () => {
  const sdk = {
    Purchases: {
      configure: jest.fn(),
      getSharedInstance: () => ({
        getOfferings: async () => ({
          current: {
            availablePackages: [
              { rcBillingProduct: { normalPeriodDuration: 'P1M' } },
            ],
          },
        }),
        purchase: (params: unknown) => mockPurchase(params),
      }),
    },
  };
  return {
    loadPurchasesSdkWeb: async () => sdk,
    loadPurchasesSdkWebForEmbeddedPurchase: async () => sdk,
  };
});

describe('Web Embed Prime checkout', () => {
  const originalUrl = globalThis.location.href;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    globalThis.history.replaceState(
      null,
      '',
      '?apiKey=fixture-key&primeUserId=fixture-user',
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    globalThis.history.replaceState(null, '', originalUrl);
  });

  it.each([
    { reason: 'paymentFailed', errorCode: 2, message: 'Card checkout failed' },
    {
      reason: 'userCancelled',
      errorCode: 1,
      message: 'User cancelled purchase',
    },
  ])(
    'tracks $reason once and rethrows without logging to the console',
    async ({ reason, errorCode, message }) => {
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const error = Object.assign(new Error(message), { errorCode });
      mockPurchase.mockRejectedValueOnce(error);

      const { result } = renderHook(() => usePrimePaymentMethods());
      await expect(
        result.current.purchasePackageWeb?.({
          subscriptionPeriod: 'P1M',
          email: 'fixture@example.invalid',
          featureName: EPrimeFeatures.OneKeyCloud,
        }),
      ).rejects.toBe(error);

      expect(mockPrimeSubscribeFailed).toHaveBeenCalledTimes(1);
      expect(mockPrimeSubscribeFailed).toHaveBeenCalledWith({
        reason,
        errorCode: String(errorCode),
        errorMessage: message,
        paymentMethod: 'stripe',
        cardCheckoutFlow: 'embedded',
        subscriptionPeriod: 'P1M',
        featureName: EPrimeFeatures.OneKeyCloud,
      });
      expect(consoleError).not.toHaveBeenCalled();
    },
  );
});
