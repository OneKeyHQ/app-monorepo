const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  buildDesktopWebviewPreload,
} = require('./build-desktop-webview-preload');

const source = buildDesktopWebviewPreload('globalThis.providerLoaded = true;');
const page = 'https://login.onekeytest.com/captcha#requestId=current';

function loadPreload(url = page, isMainFrame = true, preload = source) {
  const exposed = {};
  const sendToHost = jest.fn();
  const on = jest.fn();
  const location = { href: url, origin: new URL(url).origin };
  // Electron returns the same module object for every require('electron').
  const electron = {
    contextBridge: {
      exposeInMainWorld: (key, value) => {
        exposed[key] = value;
      },
    },
    ipcRenderer: { sendToHost, on },
    webFrame: { executeJavaScript: () => Promise.resolve() },
  };
  const context = vm.createContext({
    URL,
    URLSearchParams,
    location,
    process: { isMainFrame },
    require: (name) => {
      if (name !== 'electron') throw new Error(`Unexpected import: ${name}`);
      return electron;
    },
  });
  vm.runInContext(preload, context);
  return { exposed, sendToHost, on, location, context };
}

const message = {
  type: 'onekey-test-captcha',
  requestId: 'current',
  status: 'success',
  token: 'verified-token',
};

test('the built guest preload exposes only CAPTCHA messaging on a trusted page', () => {
  const { exposed, sendToHost, context } = loadPreload();
  expect(Object.keys(exposed)).toEqual(['ReactNativeWebView']);
  expect(context.providerLoaded).toBeUndefined();
  exposed.ReactNativeWebView.postMessage(JSON.stringify(message));
  expect(sendToHost).toHaveBeenCalledWith('onekey:captcha-result', {
    url: page,
    message,
  });
});

test('invalid, oversized and stale messages cannot reach the host', () => {
  const { exposed, sendToHost, location } = loadPreload();
  const post = exposed.ReactNativeWebView.postMessage;
  post(message);
  post('invalid JSON');
  post('x'.repeat(4097));
  post(JSON.stringify({ ...message, requestId: 'stale' }));
  post(JSON.stringify({ ...message, token: '' }));
  post(JSON.stringify({ ...message, status: 'unknown' }));
  location.href = 'https://untrusted.example/captcha#requestId=current';
  post(JSON.stringify(message));
  expect(sendToHost).not.toHaveBeenCalled();
});

test.each([
  'https://login.onekeytest.com.attacker.example/captcha#requestId=current',
  'http://login.onekeytest.com/captcha#requestId=current',
  'https://login.onekeytest.com/other#requestId=current',
  'https://untrusted.example/captcha#requestId=current',
])(
  'does not expose the CAPTCHA bridge outside its exact allowlist: %s',
  (url) => {
    const { exposed, context } = loadPreload(url);
    expect(exposed).toEqual({});
    expect(context.providerLoaded).toBe(true);
  },
);

test.each([
  [page, false],
  ['https://login.onekeytest.com/captcha', true],
])(
  'does not inject either bridge into ineligible CAPTCHA documents',
  (url, main) => {
    const { exposed, context } = loadPreload(url, main);
    expect(exposed).toEqual({});
    expect(context.providerLoaded).toBeUndefined();
  },
);

test('preserves the existing provider preload on ordinary DApps', () => {
  const { context } = loadPreload('https://app.uniswap.org');
  expect(context.providerLoaded).toBe(true);
});

const providerSource = fs.readFileSync(
  path.join(
    __dirname,
    '../../node_modules/@onekeyfe/cross-inpage-provider-injected/dist/injected/injectedDesktopPreload.js',
  ),
  'utf8',
);

function loadProviderPreload() {
  return loadPreload(
    'https://app.example/swap',
    true,
    buildDesktopWebviewPreload(providerSource),
  );
}

test('the provider preload attaches the sending document origin to host messages', () => {
  const { exposed, sendToHost, location } = loadProviderPreload();
  const bridge = exposed.__onekeyDesktopBridge;
  const data = JSON.stringify({ origin: 'https://other.example' });

  bridge.sendToHost('bridge-channel', data, 'https://other.example');
  location.href = 'https://next.example/';
  location.origin = 'https://next.example';
  bridge.sendToHost('bridge-channel', data);

  expect(sendToHost.mock.calls).toEqual([
    ['bridge-channel', data, 'https://app.example'],
    ['bridge-channel', data, 'https://next.example'],
  ]);
});

test.each([
  ['delivers a host message for the open site', ['https://app.example'], 1],
  [
    'does not deliver a host message for another site',
    ['https://b.example'],
    0,
  ],
  ['delivers a host message without a site', [], 1],
])('%s', (_name, target, deliveries) => {
  const { exposed, on } = loadProviderPreload();
  const received = jest.fn();
  exposed.__onekeyDesktopBridge.onHostMessage(received);
  const [channel, listener] = on.mock.calls[0];

  listener({}, 'host-data', ...target);

  expect(channel).toBe('JsBridgeDesktopHostToInjected');
  expect(received.mock.calls).toEqual(
    Array.from({ length: deliveries }, () => ['host-data']),
  );
});
