import { get } from 'http';

import {
  KEYLESS_SUPABASE_PROJECT_URL,
  OAUTH_CALLBACK_DESKTOP_PATH,
  SUPABASE_PROJECT_URL,
} from '@onekeyhq/shared/src/consts/authConsts';

import {
  openOAuthBrowser,
  startOAuthServer,
  stopOAuthServer,
} from './oauthLocalServer';

const mockOpenExternal = jest.fn<Promise<void>, [string]>(async () => {});

jest.mock('electron', () => ({
  app: { getApplicationNameForProtocol: jest.fn() },
  shell: { openExternal: (url: string) => mockOpenExternal(url) },
}));
jest.mock('../../i18n', () => ({ getLocale: () => 'en' }));
jest.mock('child_process', () => ({ spawn: jest.fn() }));
beforeEach(() => jest.clearAllMocks());

test.each([SUPABASE_PROJECT_URL, KEYLESS_SUPABASE_PROJECT_URL])(
  'opens the configured OAuth origin %s',
  async (origin) => {
    const url = `${origin}/auth/v1/authorize?provider=google&redirect_to=http%3A%2F%2F127.0.0.1%3A1234`;
    await openOAuthBrowser(url);
    expect(mockOpenExternal).toHaveBeenCalledWith(url);
  },
);

test.each([
  'file:///tmp/fixture',
  'mailto:fixture@example.test',
  // eslint-disable-next-line no-script-url -- Exercise rejection of executable protocols.
  'javascript:alert(1)',
  'ms-settings:privacy',
  'http://auth.onekey.so/auth/v1/authorize',
  'https://auth.onekey.so.evil.test/',
  'https://auth.onekey.so@evil.test/',
  'https://evil.test/',
  'https://auth.onekey.so:444/',
  'https://user:pass@auth.onekey.so/',
  `${SUPABASE_PROJECT_URL}/auth/v1/authorize?q=" --gpu-launcher=calc`,
  `${SUPABASE_PROJECT_URL}/auth/v1/authorize?q=raw space`,
  'not a URL',
])('rejects %s without opening an external program', async (url) => {
  await expect(openOAuthBrowser(url)).rejects.toThrow();
  expect(mockOpenExternal).not.toHaveBeenCalled();
});

test('rejects OAuth URLs containing ASCII control characters', async () => {
  await expect(
    openOAuthBrowser(`${SUPABASE_PROJECT_URL}/auth/v1/authorize\u0000`),
  ).rejects.toThrow();
  await expect(
    openOAuthBrowser(`${SUPABASE_PROJECT_URL}/auth/v1/authorize\r\n`),
  ).rejects.toThrow();
  expect(mockOpenExternal).not.toHaveBeenCalled();
});

describe('desktop OAuth completion redirect', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick'] });
  });

  afterEach(async () => {
    await stopOAuthServer();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test.each([
    [false, 'https://login.onekey.so/?locale=en'],
    [true, 'https://login.onekeytest.com/?locale=en'],
  ])('test endpoint %s redirects to %s', async (useTestEndpoint, expected) => {
    const { port } = await startOAuthServer(useTestEndpoint);
    const result = await new Promise<{
      status: number | undefined;
      location: string | undefined;
    }>((resolve, reject) => {
      get(
        `http://127.0.0.1:${port}${OAUTH_CALLBACK_DESKTOP_PATH}?code=fixture&state=fixture`,
        { agent: false },
        (response) => {
          response.on('error', reject);
          response.on('end', () =>
            resolve({
              status: response.statusCode,
              location: response.headers.location,
            }),
          );
          response.resume();
        },
      ).on('error', reject);
    });
    expect(result).toEqual({ status: 302, location: expected });
  });
});
