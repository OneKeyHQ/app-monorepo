import { LogPrivacyError } from '.';

import { sha256 } from '@noble/hashes/sha256';
import bs58 from 'bs58';

import { Analytics } from '../../analytics';
import appGlobals from '../../appGlobals';
import { OneKeyLocalError } from '../../errors';
import { EWebEmbedPostMessageType } from '../../modules3rdParty/webEmebd/postMessage';
import platformEnv from '../../platformEnv';
import { BaseScene } from '../base/baseScene';
import { LogToConsole, LogToLocal, LogToServer } from '../base/decorators';
import { loggerConfig } from '../loggerConfig';
import { DappScene } from '../scopes/discovery/scenes/dapp';
import loggerUtils from '../utils';

const mockPost = jest.fn((..._args: unknown[]) => Promise.resolve());
const mockPostMessage = jest.fn();
const mockDeviceInfo: Record<string, unknown> = {};

jest.mock('axios', () => ({
  __esModule: true,
  default: { create: () => ({ post: mockPost }) },
}));
jest.mock('../../utils/ipTableUtils', () => ({
  isSupportIpTablePlatform: () => false,
}));
jest.mock('../../analytics/deviceInfo', () => ({
  getDeviceInfo: () => Promise.resolve(mockDeviceInfo),
}));
jest.mock('../../performance/devicePerformanceTier', () => ({
  getDeviceCpuTier: () => 'high',
}));
jest.mock('../../modules3rdParty/webEmebd/postMessage', () => ({
  EWebEmbedPostMessageType: { TrackEvent: 'TrackEvent' },
  postMessage: (message: unknown) => {
    mockPostMessage(message);
  },
}));

// Derived from fixed public strings. No wallet uses them.
const hash = (name: string) =>
  Buffer.from(sha256(`onekey log guard test ${name}`));
const WALLET = `0x${hash('wallet').toString('hex').slice(0, 40)}`;
const SIGNER = `0x${hash('signer').toString('hex').slice(0, 40)}`;
const XPUB = (() => {
  const payload = Buffer.concat([
    Buffer.from('0488b21e', 'hex'),
    Buffer.alloc(9),
    hash('chain code'),
    Buffer.from([2]),
    hash('xpub'),
  ]);
  const checksum = Buffer.from(sha256(sha256(payload))).subarray(0, 4);
  return bs58.encode(Buffer.concat([payload, checksum]));
})();
const PHRASE =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';

// Scenes that log whatever they are given.
class TestScene extends BaseScene {
  @LogToServer()
  @LogToLocal()
  both(params: object) {
    return params;
  }

  @LogToServer()
  server(params: object) {
    return params;
  }

  @LogToLocal()
  local(...args: unknown[]) {
    return args;
  }

  @LogToConsole()
  console(...args: unknown[]) {
    return args;
  }

  @LogToServer({ level: 'info', enqueueImmediately: true })
  immediate(params: object) {
    return params;
  }

  @LogToServer({ level: 'info', waitForServer: true })
  confirmed(params: object) {
    return params;
  }
}

function createScene() {
  const scene = new TestScene();
  scene.scopeName = 'test';
  scene.sceneName = 'scene';
  return scene;
}

function createAnalytics() {
  const analytics = new Analytics();
  analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });
  return analytics;
}

// Runs the deferred log and the request after it.
async function flush() {
  for (let round = 0; round < 10; round += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

describe('log and analytics exits', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  let writeLog: jest.SpyInstance;

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    jest.replaceProperty(platformEnv, 'isDev', false);
    jest.replaceProperty(platformEnv, 'isE2E', false);
    jest.replaceProperty(platformEnv, 'isWebEmbed', false);
    writeLog = jest.spyOn(loggerUtils, 'consoleFunc').mockImplementation();
    mockPost.mockClear();
    mockPostMessage.mockClear();
    appGlobals.$analytics = createAnalytics();
    loggerConfig.updateRuntimeConfig({
      enabled: {},
      colorfulLog: false,
      highlightDurationGt: '100',
    });
  });

  afterEach(() => {
    process.env.NODE_ENV = previousNodeEnv;
    appGlobals.$analytics = undefined;
    jest.restoreAllMocks();
  });

  const sent = () => JSON.stringify(mockPost.mock.calls);
  const written = () => JSON.stringify(writeLog.mock.calls);

  describe('payloads that must not leave, by shape', () => {
    it.each<[string, object, string[], string[]]>([
      [
        'a phrase as search text',
        {
          source: 'wallet',
          searchText: PHRASE,
          resultCount: 2,
          exposedTypes: 'market:2',
        },
        ['winner', 'sausage'],
        ['market:2', '"resultCount":2'],
      ],
      [
        'a phrase without its last word as a token query',
        {
          query: PHRASE.split(' ').slice(0, 11).join(' '),
          activeTab: 'all',
          sortField: 'volume24h',
          walletType: 'hd',
        },
        ['winner', 'sausage'],
        ['volume24h', '"walletType":"hd"'],
      ],
      [
        'a wallet and signer address nested in order parameters',
        {
          walletType: 'hd',
          status: 'success',
          request: { orders: [], grouping: 'positionTpsl' },
          extra: {
            originalParams: {
              assetId: 1,
              expectedAccountAddress: WALLET,
              expectedSignerAddress: SIGNER,
              tpTriggerPx: '100',
            },
          },
        },
        [WALLET, SIGNER],
        ['positionTpsl', '"tpTriggerPx":"100"'],
      ],
      [
        'a wallet address beside a referral code',
        {
          referralCode: 'ABC123',
          address: WALLET,
          networkId: 'evm--1',
          source: 'dialog',
        },
        [WALLET],
        ['ABC123', 'evm--1'],
      ],
    ])('%s', async (_, payload, secrets, kept) => {
      createScene().server(payload);
      await flush();

      expect(mockPost).toHaveBeenCalledTimes(1);
      for (const secret of secrets) {
        expect(sent()).not.toContain(secret);
      }
      for (const text of kept) {
        expect(sent()).toContain(text);
      }
    });

    it('an extended public key in an error of a local log', async () => {
      createScene().local({
        networkId: 'btc--0',
        deriveType: 'BIP84',
        error: new OneKeyLocalError(`Request failed: /account?xpub=${XPUB}`),
      });
      createScene().local(new OneKeyLocalError(`no account for ${XPUB}`));
      await flush();

      expect(writeLog).toHaveBeenCalledTimes(2);
      expect(written()).not.toContain(XPUB);
      expect(written()).toContain('no account for');
      expect(written()).toContain('BIP84');
    });
  });

  it('masks for each destination on its own', async () => {
    createScene().both({ from: WALLET, text: PHRASE });
    await flush();

    expect(written()).toContain(WALLET);
    expect(sent()).not.toContain(WALLET);
    expect(written() + sent()).not.toContain('sausage');
  });

  it.each(['immediate', 'confirmed'] as const)(
    'masks an %s event',
    async (method) => {
      createScene()[method]({ from: WALLET, step: 'done' });
      await flush();

      expect(sent()).toContain('done');
      expect(sent()).not.toContain(WALLET);
    },
  );

  it('masks an event and a profile that reach Analytics directly', async () => {
    const analytics = createAnalytics();
    analytics.trackEvent('direct', { from: WALLET });
    await analytics.trackEventAsync('direct', { from: WALLET });
    analytics.updateUserProfile({ address: WALLET } as never);
    await analytics.updateUserProfileAsync({ address: WALLET } as never);
    await flush();

    expect(mockPost).toHaveBeenCalledTimes(4);
    expect(sent()).not.toContain(WALLET);
  });

  it('masks the device info added to an event and a profile', async () => {
    mockDeviceInfo.referrer = `https://site.example/address/${WALLET}`;
    try {
      const analytics = createAnalytics();
      await analytics.trackEventAsync('direct', { step: 1 });
      await analytics.updateUserProfileAsync({ walletCount: 1 });
    } finally {
      delete mockDeviceInfo.referrer;
    }

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(sent().split('site.example/address/[redacted')).toHaveLength(3);
    expect(sent()).not.toContain(WALLET);
  });

  it('sends the values it checked, not later ones', async () => {
    const order = { note: 'first' };
    const hwVendors = ['first'];
    const analytics = createAnalytics();
    analytics.trackEvent('direct', { order });
    analytics.updateUserProfile({ hwVendors });
    order.note = WALLET;
    hwVendors[0] = WALLET;
    await flush();

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(sent().split('first')).toHaveLength(3);
    expect(sent()).not.toContain(WALLET);
  });

  it('masks a short password in a URL at every analytics exit', async () => {
    const url = 'https://site.example/?password=hunter2&x=1';
    createAnalytics().trackEvent('direct', { url, step: 1 });
    await flush();
    jest.replaceProperty(platformEnv, 'isWebEmbed', true);
    createAnalytics().trackEvent('embed', { url, step: 1 });

    for (const text of [sent(), JSON.stringify(mockPostMessage.mock.calls)]) {
      expect(text).toContain('[redacted URL credential]&x=1');
      expect(text).toContain('"step":1');
      expect(text).not.toContain('hunter2');
    }
  });

  it('runs toJSON once, also when it returns its own object', async () => {
    let calls = 0;
    const value = {
      step: 'kept',
      toJSON() {
        calls += 1;
        return calls === 1 ? value : { text: PHRASE };
      },
    };
    mockPost.mockImplementationOnce((...args: unknown[]) => {
      // As the HTTP client does.
      expect(JSON.stringify(args)).toContain('"order":{"step":"kept"}');
      return Promise.resolve();
    });
    createAnalytics().trackEvent('direct', { order: value });
    await flush();

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(sent()).toContain('"order":{"step":"kept"}');
    expect(calls).toBe(1);
  });

  it('masks an event that waits for init', async () => {
    const analytics = new Analytics();
    analytics.trackEvent('early', { from: WALLET });
    expect(JSON.stringify(analytics)).not.toContain(WALLET);
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });
    await flush();

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(sent()).not.toContain(WALLET);
  });

  it('masks an event the web embed hands to its host', () => {
    jest.replaceProperty(platformEnv, 'isWebEmbed', true);
    createAnalytics().trackEvent('embed', { from: WALLET, step: 1 });

    expect(mockPostMessage).toHaveBeenCalledWith({
      type: EWebEmbedPostMessageType.TrackEvent,
      data: {
        eventName: 'embed',
        eventProps: { from: '[redacted wallet address]', step: 1 },
      },
    });
  });

  it('masks the address of an opened page without a report', async () => {
    process.env.NODE_ENV = 'test';
    const scene = new DappScene();
    scene.enterDapp({
      dappDomain: `https://explorer.example/address/${WALLET}?tab=1`,
      dappName: `Address ${WALLET} | Explorer`,
      enterMethod: 'URLEnter' as never,
    });
    await flush();

    expect(sent()).toContain('explorer.example/address/[redacted');
    expect(sent()).not.toContain(WALLET);
  });

  it('masks what the development console prints', async () => {
    process.env.NODE_ENV = 'development';
    jest.replaceProperty(platformEnv, 'isDev', true);
    loggerConfig.updateRuntimeConfig({
      enabled: { test: { scene: true } },
      colorfulLog: true,
      highlightDurationGt: '100',
    });
    // The report is thrown from a timer, which would end this test.
    jest.useFakeTimers();
    const consoleLog = jest.spyOn(console, 'log').mockImplementation();
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    createScene().console({ text: PHRASE });
    expect(() => jest.runAllTimers()).toThrow(LogPrivacyError);
    jest.runAllTimers();
    jest.useRealTimers();

    expect(consoleLog).toHaveBeenCalled();
    expect(
      JSON.stringify([consoleLog.mock.calls, consoleError.mock.calls]),
    ).not.toContain('sausage');
  });

  it('fails a test at the log call', () => {
    process.env.NODE_ENV = 'test';
    const scene = createScene();

    expect(() => scene.server({ order: { from: WALLET } })).toThrow(
      /"server", field "order\.from" holds a wallet address/,
    );
    expect(() => scene.local({ from: WALLET })).not.toThrow();
    expect(() => scene.local('typed', PHRASE)).toThrow(LogPrivacyError);
  });

  it('writes and prints only what it checked', async () => {
    jest.replaceProperty(platformEnv, 'isDev', true);
    loggerConfig.updateRuntimeConfig({
      enabled: { test: { scene: true } },
      colorfulLog: true,
      highlightDurationGt: '100',
    });
    const consoleLog = jest.spyOn(console, 'log').mockImplementation();
    let reads = 0;
    createScene().local({
      toJSON: () => {
        reads += 1;
        return { text: reads === 1 ? 'first' : PHRASE };
      },
    });
    await flush();

    for (const text of [written(), JSON.stringify(consoleLog.mock.calls)]) {
      expect(text).toContain('first');
      expect(text).not.toContain('sausage');
    }
  });

  it('never breaks the caller in production', async () => {
    const scene = createScene();
    const unreadable = {
      get value() {
        throw new OneKeyLocalError('unreadable');
      },
    };
    expect(() => scene.both({ unreadable, step: 'kept' })).not.toThrow();
    await flush();

    expect(sent()).toContain('kept');
  });
});
