/*
yarn jest packages/shared/src/modules3rdParty/sentry/index.webDesktop.test.ts
*/

const mockWebInit = jest.fn();
const mockDesktopInit = jest.fn();

jest.mock('@sentry/react', () => ({
  addEventProcessor: jest.fn(),
  breadcrumbsIntegration: jest.fn(() => 'breadcrumbs'),
  browserApiErrorsIntegration: jest.fn(() => 'browserApiErrors'),
  captureException: jest.fn(),
  init: mockWebInit,
  makeBrowserOfflineTransport: jest.fn(() => 'transport'),
  makeFetchTransport: jest.fn(),
  setUser: jest.fn(),
  withErrorBoundary: jest.fn(<T>(c: T) => c),
  withProfiler: jest.fn(<T>(c: T) => c),
}));

jest.mock('@sentry/electron/renderer', () => ({
  breadcrumbsIntegration: jest.fn(() => 'breadcrumbs'),
  init: mockDesktopInit,
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/webEmebd/postMessage', () => ({
  EWebEmbedPostMessageType: { CaptureException: 'CaptureException' },
  postMessage: jest.fn(),
}));

describe('Web and Desktop Sentry beforeBreadcrumb setup', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    mockWebInit.mockClear();
    mockDesktopInit.mockClear();
    process.env.NODE_ENV = 'production';
  });

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('attaches sanitizeBreadcrumbUrls and sensitive navigation scrubbing on Web', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { initSentry } = require('./index') as typeof import('./index');
    initSentry();
    expect(mockWebInit).toHaveBeenCalledTimes(1);
    const { beforeBreadcrumb } = mockWebInit.mock.calls[0][0] as {
      beforeBreadcrumb?: (breadcrumb: Record<string, unknown>) => unknown;
    };
    expect(beforeBreadcrumb).toBeDefined();
    expect(
      beforeBreadcrumb?.({
        category: 'fetch',
        data: {
          url: 'https://api.example/search?query=secret',
          'http.query': 'query=secret',
        },
      }),
    ).toEqual({
      category: 'fetch',
      data: { url: 'https://api.example/search' },
    });
    expect(
      beforeBreadcrumb?.({
        category: 'navigation',
        data: {
          from: '/prime/purchase-complete?app_user_id=user-1',
          to: `/url-account/aptos/0x${'ab'.repeat(32)}`,
        },
      }),
    ).toEqual({
      category: 'navigation',
      data: {
        from: '/prime/purchase-complete',
        to: '/url-account/aptos/****',
      },
    });
  });

  it('attaches sanitizeBreadcrumbUrls and sensitive navigation scrubbing on Desktop renderer', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { initSentry } =
      require('./index.desktop') as typeof import('./index.desktop');
    initSentry();
    expect(mockDesktopInit).toHaveBeenCalledTimes(1);
    const { beforeBreadcrumb } = mockDesktopInit.mock.calls[0][0] as {
      beforeBreadcrumb?: (breadcrumb: Record<string, unknown>) => unknown;
    };
    expect(beforeBreadcrumb).toBeDefined();
    expect(
      beforeBreadcrumb?.({
        category: 'xhr',
        data: {
          url: 'https://api.example/search?query=secret',
          'http.fragment': 'frag',
        },
      }),
    ).toEqual({
      category: 'xhr',
      data: { url: 'https://api.example/search' },
    });
    expect(
      beforeBreadcrumb?.({
        category: 'navigation',
        data: {
          from: '/prime/purchase-complete?app_user_id=user-1',
          to: `/url-account/aptos/${'ab'.repeat(32)}`,
        },
      }),
    ).toEqual({
      category: 'navigation',
      data: {
        from: '/prime/purchase-complete',
        to: '/url-account/aptos/****',
      },
    });
  });
});
