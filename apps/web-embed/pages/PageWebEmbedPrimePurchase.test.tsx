/** @jest-environment jsdom */

import { render, waitFor } from '@testing-library/react';

import { EWebEmbedPrivateRequestMethod } from '@onekeyhq/shared/src/consts/webEmbedConsts';

import PageWebEmbedPrimePurchase from './PageWebEmbedPrimePurchase';

const mockPurchase = jest.fn<Promise<unknown>, []>();
const mockRequest = jest.fn(async () => undefined);
let mockPaymentElementState = 'ready';

jest.mock('@onekeyhq/kit/src/views/Prime/hooks/usePrimePaymentMethods', () => ({
  usePrimePaymentMethods: () => ({
    purchasePackageWeb: mockPurchase,
    webEmbedQueryParams: {
      apiKey: 'fixture-key',
      primeUserId: 'fixture-user',
      primeUserEmail: 'fixture@example.invalid',
      subscriptionPeriod: 'P1Y',
    },
  }),
}));

jest.mock('@onekeyhq/kit/src/views/Prime/purchasesSdk/purchasesSdkWebLoader');

jest.mock(
  '@onekeyhq/kit/src/views/Prime/purchasesSdk/stripePaymentElementHealth',
  () => ({
    beginStripePaymentElementAttempt: jest.fn(),
    getStripePaymentElementState: () => mockPaymentElementState,
  }),
);

describe('PageWebEmbedPrimePurchase', () => {
  const originalBridge = Object.getOwnPropertyDescriptor(globalThis, '$onekey');
  const closeRequest = {
    method: EWebEmbedPrivateRequestMethod.closeWebViewModal,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPaymentElementState = 'ready';
    Object.defineProperty(globalThis, '$onekey', {
      configurable: true,
      value: { $private: { request: mockRequest } },
    });
  });

  afterEach(() => {
    if (originalBridge) {
      Object.defineProperty(globalThis, '$onekey', originalBridge);
    } else {
      Reflect.deleteProperty(globalThis, '$onekey');
    }
  });

  it('closes a cancelled card purchase without reporting an error to the host', async () => {
    mockPurchase.mockRejectedValue(
      Object.assign(new Error('User cancelled purchase'), { errorCode: 1 }),
    );
    render(<PageWebEmbedPrimePurchase />);

    await waitFor(() => expect(mockRequest).toHaveBeenCalledWith(closeRequest));
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('still reports other card purchase errors to the host', async () => {
    mockPurchase.mockRejectedValue(new Error('Card checkout failed'));
    render(<PageWebEmbedPrimePurchase />);

    await waitFor(() => expect(mockRequest).toHaveBeenCalledWith(closeRequest));
    expect(mockRequest).toHaveBeenCalledWith({
      method: EWebEmbedPrivateRequestMethod.showToast,
      params: { title: 'Error', message: 'Card checkout failed' },
    });
  });

  it('keeps the hosted checkout fallback when the card form never loaded', async () => {
    mockPaymentElementState = 'loadError';
    mockPurchase.mockRejectedValue(
      Object.assign(new Error('User cancelled purchase'), { errorCode: 1 }),
    );
    render(<PageWebEmbedPrimePurchase />);

    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith({
        method: EWebEmbedPrivateRequestMethod.fallbackToPrimeHostedCheckout,
        params: expect.objectContaining({ trigger: 'formNotLoaded' }),
      }),
    );
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});
