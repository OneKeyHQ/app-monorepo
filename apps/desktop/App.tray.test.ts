jest.mock('./perf/installDesktopWatchdog', () => ({
  flushDesktopWatchdogBreadcrumbs: jest.fn(),
  installDesktopWatchdog: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/components/ErrorBoundary', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Tray/TrayPanel', () => ({}));
jest.mock('@onekeyhq/shared/src/locale/AppIntlProvider', () => ({}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/sentry', () => ({
  initSentry: jest.fn(),
}));
jest.mock('react-native-reanimated', () => ({
  configureReanimatedLogger: jest.fn(),
  ReanimatedLogLevel: { error: 1 },
}));

const rendererGlobals = ['location', 'document'] as const;
const originalDescriptors = rendererGlobals.map((key) =>
  Object.getOwnPropertyDescriptor(globalThis, key),
);

afterEach(() => {
  rendererGlobals.forEach((key, index) => {
    const descriptor = originalDescriptors[index];
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  });
});

it.each([
  { name: 'wallet', search: '', hasDocument: true, shouldRemove: false },
  {
    name: 'tray',
    search: '?render=tray',
    hasDocument: true,
    shouldRemove: true,
  },
  {
    name: 'tray without a document',
    search: '?render=tray',
    hasDocument: false,
    shouldRemove: false,
  },
])(
  'handles the splash at startup in $name',
  async ({ search, hasDocument, shouldRemove }) => {
    const remove = jest.fn();
    const querySelector = jest.fn(() => ({ remove }));
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { search },
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: hasDocument ? { querySelector } : undefined,
    });

    await jest.isolateModulesAsync(async () => {
      await expect(import('./App')).resolves.toHaveProperty('default');
    });

    expect(querySelector.mock.calls).toEqual(
      shouldRemove ? [['.onekey-index-html-preload-image']] : [],
    );
    expect(remove).toHaveBeenCalledTimes(shouldRemove ? 1 : 0);
  },
);
