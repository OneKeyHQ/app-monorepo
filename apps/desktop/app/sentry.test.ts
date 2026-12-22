import { initSentry } from './sentry';

type IBreadcrumb = {
  category: string;
  message: string;
  data: Record<string, unknown>;
};
type ISentryOptions = { beforeBreadcrumb: (item: IBreadcrumb) => IBreadcrumb };

const mockInit = jest.fn<void, [ISentryOptions]>();

jest.mock('electron', () => ({ app: { isPackaged: true } }));
jest.mock('electron-is-dev', () => ({ __esModule: true, default: false }));
jest.mock('electron-log/main', () => ({
  __esModule: true,
  default: { info: jest.fn() },
}));
jest.mock('@sentry/electron/main', () => ({
  init: (options: ISentryOptions) => mockInit(options),
  setTag: jest.fn(),
}));

// The first Ethereum transaction: public.
const HASH =
  '0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060';

test('a breadcrumb of the main process keeps the scheme, host and path of a page address, and no title', () => {
  initSentry();
  const { beforeBreadcrumb } = mockInit.mock.calls[0][0];
  const kept = beforeBreadcrumb({
    category: 'electron',
    message: 'renderer.dom-ready',
    data: {
      id: 2,
      url: `https://name:${HASH}@www.google.com/search?q=${HASH}#${HASH}`,
      title: `${HASH} - Google Search`,
    },
  });
  expect(kept).toEqual({
    category: 'electron',
    message: 'renderer.dom-ready',
    data: { id: 2, url: 'https://www.google.com/search' },
  });
});
