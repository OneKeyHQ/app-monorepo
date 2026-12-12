import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { IPrimeCardCheckoutMode } from '../hooks/primeCardCheckoutMode';

const mockGetMode = jest.fn<Promise<IPrimeCardCheckoutMode>, []>();
const mockLoadCurrentStripe = jest.fn<void, []>();
const mockStripeHost = globalThis as { Stripe?: unknown };
const mockLoadOrder: string[] = [];

jest.mock('../hooks/primeCardCheckoutMode', () => ({
  getPrimeCardCheckoutMode: () => mockGetMode(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/stripe-v3', () => {
  mockLoadCurrentStripe();
  return {};
});
jest.mock('./stripePaymentElementHealth', () => ({
  instrumentStripePaymentElementHealth: jest.fn(),
}));
jest.mock('@revenuecat/purchases-js', () => {
  mockLoadOrder.push('revenuecat');
  return {
    Purchases: { setLogLevel: jest.fn() },
    LogLevel: { Verbose: 'verbose' },
  };
});

describe('Prime Stripe.js version loading', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    delete mockStripeHost.Stripe;
    mockLoadOrder.length = 0;
    mockGetMode.mockResolvedValue('embedded');
    mockLoadCurrentStripe.mockImplementation(() => {
      mockLoadOrder.push('current');
      mockStripeHost.Stripe = jest.fn();
    });
  });

  afterEach(() => {
    delete mockStripeHost.Stripe;
  });

  it('loads the vendored Stripe.js before RevenueCat by default', async () => {
    const loader = await import('./purchasesSdkWebLoader');
    await loader.loadPurchasesSdkWebForEmbeddedPurchase();
    await loader.loadPurchasesSdkWebForEmbeddedPurchase();
    expect(mockLoadOrder).toEqual(['current', 'revenuecat']);
    expect(mockLoadCurrentStripe).toHaveBeenCalledTimes(1);
  });

  it('skips Stripe.js when forced hosted checkout is enabled', async () => {
    mockGetMode.mockResolvedValue('hostedLink');
    const loader = await import('./purchasesSdkWebLoader');
    await loader.loadPurchasesSdkWeb();
    expect(mockLoadOrder).toEqual(['revenuecat']);
    expect(mockLoadCurrentStripe).not.toHaveBeenCalled();
  });

  it('keeps RevenueCat usable when Stripe.js fails and reports the normal fallback error', async () => {
    mockLoadCurrentStripe.mockImplementation(() => {
      throw new OneKeyLocalError('Stripe.js failed to load');
    });
    const loader = await import('./purchasesSdkWebLoader');
    await expect(loader.loadPurchasesSdkWeb()).resolves.toBeDefined();
    await expect(
      loader.loadPurchasesSdkWebForEmbeddedPurchase(),
    ).rejects.toThrow(loader.PRIME_EMBEDDED_CHECKOUT_UNAVAILABLE_MESSAGE);
  });
});
