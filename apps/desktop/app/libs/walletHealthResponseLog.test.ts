import {
  WALLET_HEALTH_CHECK_URLS,
  getWalletHealthResponseLog,
} from './walletHealthResponseLog';

const response = {
  method: 'GET',
  responseHeaders: {
    'Cf-Ray': ['230b030023ae2822-SJC'],
    'Set-Cookie': ['session=secret'],
  },
  statusCode: 403,
  url: 'https://wallet.onekeycn.com/wallet/v1/health',
  webContentsId: 7,
};

test('writes only the Ray ID and request metadata for a forbidden wallet probe', () => {
  expect(WALLET_HEALTH_CHECK_URLS).toContain(response.url);
  expect(getWalletHealthResponseLog(response, 7)).toBe(
    '[HealthCheck] event=health_check_http_response hostname=wallet.onekeycn.com method=GET decision=fetch statusCode=403 cfRay=230b030023ae2822-SJC',
  );
});

test('also records a forbidden preflight', () => {
  expect(
    getWalletHealthResponseLog({ ...response, method: 'OPTIONS' }, 7),
  ).toContain('method=OPTIONS');
});

test('skips successful or unrelated responses and empty Ray IDs', () => {
  expect(
    getWalletHealthResponseLog({ ...response, statusCode: 200 }, 7),
  ).toBeUndefined();
  expect(
    getWalletHealthResponseLog({ ...response, method: 'POST' }, 7),
  ).toBeUndefined();
  expect(getWalletHealthResponseLog(response, 8)).toBeUndefined();
  expect(getWalletHealthResponseLog(response, undefined)).toBeUndefined();
  expect(
    getWalletHealthResponseLog({ ...response, responseHeaders: undefined }, 7),
  ).toBeUndefined();
  expect(
    getWalletHealthResponseLog(
      {
        ...response,
        responseHeaders: { 'cf-ray': ['  '] },
      },
      7,
    ),
  ).toBeUndefined();
});

test('logs a nonempty Ray ID as a single field without assuming its format', () => {
  expect(
    getWalletHealthResponseLog(
      {
        ...response,
        responseHeaders: { 'cf-ray': ['  ray-v2\nidentifier  '] },
      },
      7,
    ),
  ).toContain('cfRay=ray-v2_identifier');
});
