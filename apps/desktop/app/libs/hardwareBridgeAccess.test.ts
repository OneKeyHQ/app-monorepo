import {
  isHardwareBridgeClient,
  isHardwareBridgePortUrl,
  isHardwareBridgeUrl,
} from './hardwareBridgeAccess';

const INSTALLED_SHELL = 'file:///index.html#/perps';
const BUNDLE_SHELL = 'file:///Users/me/bundles/6.9.0/index.html';
const DEV_SHELL = 'http://localhost:3001/';

describe('who may use the hardware bridge', () => {
  it.each([
    ['the installed app', 'file://', INSTALLED_SHELL],
    ['the app on an updated bundle', 'file://', BUNDLE_SHELL],
    ['the app on the dev server', 'http://localhost:3001', DEV_SHELL],
    ['the hosted SDK page', 'https://jssdk.onekey.so', INSTALLED_SHELL],
  ])('is %s', (_name, initiatorOrigin, appShellUrl) => {
    expect(isHardwareBridgeClient({ initiatorOrigin, appShellUrl })).toBe(true);
  });

  it.each([
    ['the chart site', 'https://tradingview.onekey.so', INSTALLED_SHELL],
    ['another site in a frame', 'https://js.stripe.com', INSTALLED_SHELL],
    ['another local server', 'http://localhost:5173', DEV_SHELL],
    [
      'a local server in the installed app',
      'http://localhost:3001',
      BUNDLE_SHELL,
    ],
    ['a sandboxed frame', 'null', INSTALLED_SHELL],
    [
      'a sandboxed frame on a broken shell address',
      'null',
      'data:text/html,app',
    ],
    ['an unknown sender', undefined, INSTALLED_SHELL],
    ['an unknown sender on a broken shell address', undefined, ''],
  ])('is not %s', (_name, initiatorOrigin, appShellUrl) => {
    expect(isHardwareBridgeClient({ initiatorOrigin, appShellUrl })).toBe(
      false,
    );
  });
});

describe('hardware bridge addresses', () => {
  it.each([
    'http://localhost:21320/enumerate',
    'http://127.0.0.1:21320/',
    'http://chart.localhost:21320/enumerate',
    'http://[::1]:21320/enumerate',
    'ws://localhost:21320/',
  ])('covers every name of this machine: %s', (url) => {
    expect(isHardwareBridgePortUrl(url)).toBe(true);
  });

  it.each([
    'https://js.stripe.com/v3/',
    'http://localhost:3001/?next=http://localhost:21320/',
    'not a url',
  ])('leaves other requests alone: %s', (url) => {
    expect(isHardwareBridgePortUrl(url)).toBe(false);
    expect(isHardwareBridgeUrl(url)).toBe(false);
  });

  it('gives the SDK origin only to the addresses the app calls', () => {
    expect(isHardwareBridgeUrl('http://localhost:21320/enumerate')).toBe(true);
    expect(isHardwareBridgeUrl('http://127.0.0.1:21320/')).toBe(true);
    expect(isHardwareBridgeUrl('http://node.example:21320/rpc')).toBe(false);
  });
});
