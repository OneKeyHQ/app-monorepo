import { initSentry } from '.';

/*
yarn jest packages/shared/src/modules3rdParty/sentry/index.test.ts
*/

type IBreadcrumb = { category?: string; data?: Record<string, unknown> };
type IWebSentryOptions = {
  beforeBreadcrumb: (breadcrumb: IBreadcrumb) => IBreadcrumb;
};

const mockInit = jest.fn<void, [IWebSentryOptions]>();

jest.mock('@sentry/react', () => ({
  init: (options: IWebSentryOptions) => mockInit(options),
  addEventProcessor: jest.fn(),
  breadcrumbsIntegration: jest.fn(() => 'breadcrumbs'),
  browserApiErrorsIntegration: jest.fn(() => 'browserApiErrors'),
  captureException: jest.fn(),
  makeBrowserOfflineTransport: jest.fn(() => 'transport'),
  makeFetchTransport: jest.fn(),
  setUser: jest.fn(),
  withErrorBoundary: jest.fn(),
  withProfiler: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/webEmebd/postMessage', () => ({
  EWebEmbedPostMessageType: {},
  postMessage: jest.fn(),
}));

describe('initSentry on web', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    Object.assign(process.env, { NODE_ENV: originalNodeEnv });
  });

  it('records a contract lookup without its 32-byte hex, and still drops the checkout query', () => {
    Object.assign(process.env, { NODE_ENV: 'production' });
    initSentry();
    const [{ beforeBreadcrumb }] = mockInit.mock.calls[0];
    // secp256k1 private key 1: as text it has the form of a token contract.
    const hex64 = `0x${'0'.repeat(63)}1`;

    expect(
      beforeBreadcrumb({
        category: 'xhr',
        data: {
          url: `https://swap.onekey.so/swap/v1/token/detail?networkId=aptos--1&contractAddress=${hex64}`,
        },
      }).data,
    ).toEqual({
      url: 'https://swap.onekey.so/swap/v1/token/detail?networkId=aptos--1&contractAddress=****',
    });
    expect(
      beforeBreadcrumb({
        category: 'navigation',
        data: { from: '/swap', to: '/prime/purchase-complete?app_user_id=u' },
      }).data,
    ).toEqual({ from: '/swap', to: '/prime/purchase-complete' });
  });
});
