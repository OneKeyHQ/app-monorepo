/* cspell:ignore Infini */
import type { IDesktopDeepLinkAcknowledgement } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { createDeepLinkHandler } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { createDeepLinkInbox } from '@onekeyhq/desktop/app/libs/deepLinkInbox';
import deepLinkBackgroundApi from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { reportInstallAttribution } from '@onekeyhq/kit/src/components/LastActivityTracker/installAttribution';
import { connectWalletConnectToDapp as walletConnectPair } from '@onekeyhq/kit/src/components/WalletConnect/connectWalletConnectToDapp';
import { whenAppUnlocked } from '@onekeyhq/kit/src/utils/passwordUtils';
import { urlAccountNavigation } from '@onekeyhq/kit/src/views/Home/pages/urlAccount/urlAccountUtils';
import { showRedemptionCenterDialog } from '@onekeyhq/kit/src/views/Redemption/components';
import {
  closeWcPayDialog,
  getWcPayDialogState,
  openWcPayDialog,
  setWcPayDialogGuarded,
  subscribeWcPayDialog,
} from '@onekeyhq/kit/src/views/WalletConnectPay/dialog/wcPayDialogStore';
import { openWebView as openWebViewOverlay } from '@onekeyhq/kit/src/views/WebView/utils/webViewNavigation';
import { perpsCommonConfigPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { EOneKeyDeepLinkPath } from '@onekeyhq/shared/src/consts/deeplinkConsts';
import { InvalidAddress, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EMarketHomeEntrySource,
  resetMarketHomeEntryState,
  takeMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  ETabSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  handleDeepLinkUrl,
  isSupportedColdStartDeepLinkUrl,
  registerDeepLinking,
} from '..';
import { registerHandler } from '../handler';
import { registerHandler as registerDesktopHandler } from '../handler.desktop';
import { handleMarketWidgetLink } from '../marketWidgetLink';
import {
  handleReferralLandingUrl,
  navigateToReferralLanding,
} from '../referralLandingLink';

jest.mock('expo-linking', () => ({
  parse: jest.fn((url: string) => {
    const parsedUrl = new URL(url);
    return {
      hostname: parsedUrl.hostname,
      path: parsedUrl.pathname,
      queryParams: Object.fromEntries(parsedUrl.searchParams.entries()),
      scheme: parsedUrl.protocol.slice(0, -1),
    };
  }),
}));

jest.mock('@onekeyhq/shared/src/utils/cacheUtils', () => ({
  // presetNetworks (reached through earnUtils) wraps its lists in memoFn
  memoFn: (fn: unknown) => fn,
  memoizee: (fn: unknown) => fn,
}));

jest.mock('../marketWidgetLink', () => ({
  handleMarketWidgetLink: jest.fn(async () => undefined),
}));

jest.mock('../handler', () => ({ registerHandler: jest.fn() }));

jest.mock(
  '../../../../components/WalletConnect/connectWalletConnectToDapp',
  () => ({
    connectWalletConnectToDapp: jest.fn(async () => undefined),
  }),
);

jest.mock('../../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDevSetting: {
      getDevSetting: jest.fn(async () => ({ settings: {} })),
    },
    servicePrime: {
      isLoggedIn: jest.fn(async () => false),
    },
    walletConnect: {
      connectToDapp: jest.fn(),
    },
    serviceWalletConnectPay: {
      isPaymentLink: jest.fn(async () => false),
      supportsDurableProgress: jest.fn(async () => true),
    },
  },
}));

// keep the components package out of this suite's import graph; only Toast
// is consumed by the deeplink module (explicit pay refusal)
let mockRootNavigationState: unknown;
jest.mock('@onekeyhq/components', () => ({
  Toast: {
    error: jest.fn(),
  },
  rootNavigationRef: {
    current: { getRootState: () => mockRootNavigationState },
  },
}));

jest.mock('../../../../views/Home/pages/urlAccount/urlAccountUtils', () => ({
  urlAccountNavigation: {
    pushUrlAccountPageFromDeeplink: jest.fn(),
  },
}));

jest.mock('../../../../views/Market/marketUtils', () => ({
  marketNavigation: {
    pushDetailPageFromDeeplink: jest.fn(),
  },
}));

jest.mock('../../../../views/Earn/earnUtils', () => ({
  EarnNavigation: {
    pushToEarnProtocolDetailsShare: jest.fn(),
  },
}));

jest.mock('../../../../views/WebView/utils/webViewNavigation', () => ({
  openWebView: jest.fn(),
}));

jest.mock(
  '@onekeyhq/kit/src/components/LastActivityTracker/installAttribution',
  () => ({
    reportInstallAttribution: jest.fn(async () => {}),
  }),
);

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsCommonConfigPersistAtom: {
    get: jest.fn(),
  },
}));

// the pay deep link waits for unlock before opening the dialog; resolved
// immediately by default, individual tests swap in a deferred promise
jest.mock('../../../../utils/passwordUtils', () => ({
  whenAppUnlocked: jest.fn(async () => {}),
}));

jest.mock('../../../../views/Redemption/components', () => ({
  showRedemptionCenterDialog: jest.fn(),
}));

jest.mock('../referralLandingLink', () => ({
  handleReferralLandingUrl: jest.fn(async () => false),
  isValidReferralCode: jest.fn(
    (code: unknown) =>
      typeof code === 'string' && /^[a-zA-Z0-9_-]{1,32}$/u.test(code),
  ),
  navigateToReferralLanding: jest.fn(async () => true),
  parseReferralLandingUrl: jest.fn(() => undefined),
}));

const mockedHandleReferralLandingUrl =
  handleReferralLandingUrl as jest.MockedFunction<
    typeof handleReferralLandingUrl
  >;
const mockedNavigateToReferralLanding =
  navigateToReferralLanding as jest.MockedFunction<
    typeof navigateToReferralLanding
  >;
const mockedPerpsCommonConfigGet =
  perpsCommonConfigPersistAtom.get as jest.MockedFunction<
    typeof perpsCommonConfigPersistAtom.get
  >;

async function flushAsyncTasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function deliverDesktopDeepLink(url: string) {
  registerDeepLinking();
  const handle = jest.mocked(registerHandler).mock.lastCall?.[0];
  if (!handle)
    throw new OneKeyLocalError('Desktop deep link handler is unavailable');
  return handle({ url });
}

describe('desktop route completion', () => {
  const originalDesktop = platformEnv.isDesktop;
  const originalNavigation = appGlobals.$rootAppNavigation;
  const originalNavigationRef = appGlobals.$navigationRef;
  const isReady = jest.fn(() => false);
  beforeEach(() => {
    platformEnv.isDesktop = true;
    appGlobals.$rootAppNavigation = undefined;
    isReady.mockReturnValue(false);
    appGlobals.$navigationRef = {
      current: { isReady },
    } as unknown as typeof appGlobals.$navigationRef;
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    platformEnv.isDesktop = originalDesktop;
    appGlobals.$rootAppNavigation = originalNavigation;
    appGlobals.$navigationRef = originalNavigationRef;
  });

  it.each([
    'https://app.onekey.so/market',
    `onekey-wallet://${EOneKeyDeepLinkPath.prime_dashboard}`,
  ])(
    'keeps %s pending while desktop navigation is unavailable',
    async (url) => {
      const navigate = jest.fn();
      const pushModal = jest.fn();
      const done = jest.fn();
      const routing = Promise.resolve(deliverDesktopDeepLink(url)).then(done);
      appGlobals.$rootAppNavigation = {
        navigate,
        pushModal,
      } as unknown as typeof appGlobals.$rootAppNavigation;
      await jest.advanceTimersByTimeAsync(1499);
      expect(done).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(pushModal).not.toHaveBeenCalled();
      isReady.mockReturnValue(true);
      await jest.advanceTimersByTimeAsync(1);
      await routing;
      expect(navigate.mock.calls.length + pushModal.mock.calls.length).toBe(1);
      expect(done).toHaveBeenCalledTimes(1);
    },
  );

  it('reports exhausted navigation retries as a retryable routing failure', async () => {
    const routing = deliverDesktopDeepLink('https://app.onekey.so/market');
    await Promise.all([
      expect(routing).rejects.toThrow('Deep link navigation is unavailable'),
      jest.advanceTimersByTimeAsync(16_500),
    ]);
  });

  it('discards voucher links during reset and opens a fresh voucher once after completion', async () => {
    const oldCode = 'reset-fixture';
    const newCode = 'fresh-fixture';
    const voucher = (code: string) =>
      `onekey-wallet://${EOneKeyDeepLinkPath.redeem_bitcoin_voucher}?code=${code}`;
    const unlock = Promise.withResolvers<void>();
    const waitForUnlock = Promise.withResolvers<void>();
    jest.mocked(whenAppUnlocked).mockImplementationOnce(async () => {
      waitForUnlock.resolve();
      await unlock.promise;
    });
    jest.mocked(showRedemptionCenterDialog).mockClear();
    appGlobals.$rootAppNavigation = {} as typeof appGlobals.$rootAppNavigation;
    isReady.mockReturnValue(true);

    const acknowledge = jest.fn<
      void,
      [number, IDesktopDeepLinkAcknowledgement]
    >();
    const inbox = createDeepLinkInbox(acknowledge);
    const links = createDeepLinkHandler({
      getReadyWindow: () => ({
        webContents: { id: 1, send: (_channel, data) => inbox.receive(data) },
      }),
      logger: { info: jest.fn(), warn: jest.fn() },
      showMainWindow: jest.fn(),
    });
    acknowledge.mockImplementation((id, kind) =>
      links.acknowledge(1, id, kind, true),
    );
    inbox.subscribeForCompletion(({ deliveryId, url }) => {
      if (!url) return;
      void Promise.resolve(deliverDesktopDeepLink(url)).then(() => {
        inbox.acknowledge(deliveryId);
      });
    });

    links.handleDeepLinkUrl(null, voucher(oldCode));
    await jest.advanceTimersByTimeAsync(0);
    await waitForUnlock.promise;
    resetUtils.startResetting();
    try {
      inbox.discardThrough(links.beginAppReset('reset-fixture') ?? 0);
      links.handleDeepLinkUrl(null, voucher('during-reset'));
      unlock.resolve();
      await jest.advanceTimersByTimeAsync(0);
      expect(inbox.peek()).toEqual([]);
      expect(showRedemptionCenterDialog).not.toHaveBeenCalled();
      links.finishAppReset('reset-fixture');
    } finally {
      unlock.resolve();
      resetUtils.endResetting();
    }

    links.handleDeepLinkUrl(null, voucher(newCode));
    await jest.advanceTimersByTimeAsync(0);
    links.resetWindowDocument(1);
    links.deliver();
    await jest.advanceTimersByTimeAsync(0);
    expect(inbox.peek()).toEqual([]);
    expect(jest.mocked(showRedemptionCenterDialog).mock.calls).toEqual([
      [{ initialCode: newCode, source: 'deeplink' }],
    ]);
  });

  it.each([
    [
      'expired',
      'Expired. pair() URI has expired. Please try again with a new connection URI.',
    ],
    [
      'already used',
      `Pairing already exists: ${'a'.repeat(64)}. Please try again with a new connection URI.`,
    ],
  ])(
    'consumes a pairing failure for an %s WalletConnect URI without logging it',
    async (_reason, message) => {
      const url = 'wc:pairing-fixture@2?relay-protocol=irn&symKey=fixture';
      const pair = jest.mocked(walletConnectPair);
      pair.mockClear();
      pair.mockRejectedValueOnce(new Error(message));
      const log = jest.spyOn(defaultLogger.app.error, 'log').mockReturnValue({
        errorMessage: '',
        stacktrace: '',
      });
      try {
        await expect(deliverDesktopDeepLink(url)).resolves.toBeUndefined();
        expect(pair.mock.calls).toEqual([[url]]);
        expect(log.mock.calls).toEqual([
          ['WalletConnect deep link pairing failed'],
        ]);
      } finally {
        log.mockRestore();
      }
    },
  );

  const pairingTopic = 'a'.repeat(64);
  const malformedUri = 'wc://[invalid?relay-protocol=irn&symKey=fixture';

  it.each([
    [
      'missing symKey',
      `wc:${pairingTopic}@2?relay-protocol=irn`,
      'Missing or invalid. pair() uri#symKey',
    ],
    [
      'missing relay-protocol',
      `wc:${pairingTopic}@2?symKey=fixture`,
      'Missing or invalid. pair() uri#relay-protocol',
    ],
    [
      'malformed URL',
      malformedUri,
      `Missing or invalid. pair() uri: ${malformedUri}`,
    ],
  ])(
    'acknowledges a wrapped WalletConnect URI with %s across registration and reload',
    async (_reason, uri, message) => {
      const url = `onekey-wallet://wc?uri=${encodeURIComponent(uri)}`;
      const pair = jest.mocked(walletConnectPair);
      pair.mockClear();
      pair.mockRejectedValueOnce(new Error(message));
      const log = jest.spyOn(defaultLogger.app.error, 'log').mockReturnValue({
        errorMessage: '',
        stacktrace: '',
      });
      const saved = {
        ONEKEY_DESKTOP_DEEP_LINKS_GETTER:
          globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER,
        ONEKEY_DESKTOP_DEEP_LINKS_ACK: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK,
        ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE:
          globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE,
      };
      const windowId = 1;
      const acknowledge = jest.fn<
        void,
        [number, IDesktopDeepLinkAcknowledgement]
      >();
      let inbox = createDeepLinkInbox(acknowledge);
      const handler = createDeepLinkHandler({
        getReadyWindow: () => ({
          webContents: {
            id: windowId,
            send: (_channel, data) => inbox.receive(data),
          },
        }),
        logger: { info: jest.fn(), warn: jest.fn() },
        showMainWindow: jest.fn(),
      });
      acknowledge.mockImplementation((id, kind) =>
        handler.acknowledge(windowId, id, kind, false),
      );
      const registerDocument = () => {
        Object.assign(globalThis, {
          ONEKEY_DESKTOP_DEEP_LINKS_GETTER: inbox.peek,
          ONEKEY_DESKTOP_DEEP_LINKS_ACK: inbox.acknowledge,
          ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE: inbox.subscribeForCompletion,
        });
        jest
          .mocked(registerHandler)
          .mockImplementationOnce(registerDesktopHandler);
        registerDeepLinking();
      };

      try {
        registerDocument();
        handler.handleDeepLinkUrl(null, url);
        await jest.advanceTimersByTimeAsync(0);
        expect(acknowledge.mock.calls).toEqual([[1, 'completed']]);
        expect(inbox.peek()).toEqual([]);

        registerDocument();
        inbox = createDeepLinkInbox(acknowledge);
        registerDocument();
        handler.resetWindowDocument(windowId);
        handler.deliver();
        await jest.advanceTimersByTimeAsync(0);
        expect(inbox.peek()).toEqual([]);
        expect(pair.mock.calls).toEqual([[uri]]);
        expect(acknowledge.mock.calls).toEqual([[1, 'completed']]);
        expect(log.mock.calls).toEqual([
          ['WalletConnect deep link pairing failed'],
        ]);
      } finally {
        Object.assign(globalThis, saved);
        log.mockRestore();
      }
    },
  );

  it('consumes an account route failure after navigation is ready', async () => {
    const url = `onekey-wallet://${EOneKeyDeepLinkPath.url_account}?networkCode=eth&address=fixture`;
    appGlobals.$rootAppNavigation = {} as typeof appGlobals.$rootAppNavigation;
    isReady.mockReturnValue(true);
    const push = jest.spyOn(
      urlAccountNavigation,
      'pushUrlAccountPageFromDeeplink',
    );
    push.mockRejectedValueOnce(new InvalidAddress());
    const log = jest.spyOn(defaultLogger.app.error, 'log').mockReturnValue({
      errorMessage: '',
      stacktrace: '',
    });
    try {
      await expect(deliverDesktopDeepLink(url)).resolves.toBeUndefined();
      expect(log.mock.calls).toEqual([['Account deep link processing failed']]);
    } finally {
      log.mockRestore();
    }
  });

  it.each(['Relay unavailable', 'web3Wallet is not initialized'])(
    'keeps retryable pairing failures pending (%s)',
    async (message) => {
      const url = 'wc:retry-fixture@2?relay-protocol=irn&symKey=fixture';
      const pair = jest.mocked(walletConnectPair);
      const failure = new Error(message);
      pair.mockRejectedValueOnce(failure);
      await expect(deliverDesktopDeepLink(url)).rejects.toBe(failure);
      await expect(deliverDesktopDeepLink(url)).resolves.toBeUndefined();
    },
  );

  it('stops routing after the Prime dashboard handoff', async () => {
    const url = `onekey-wallet://${EOneKeyDeepLinkPath.prime_dashboard}`;
    const pushModal = jest.fn();
    const settings = jest.spyOn(
      deepLinkBackgroundApi.serviceDevSetting,
      'getDevSetting',
    );
    const payment = jest.spyOn(
      deepLinkBackgroundApi.serviceWalletConnectPay,
      'isPaymentLink',
    );
    settings.mockClear();
    payment.mockClear();
    appGlobals.$rootAppNavigation = {
      pushModal,
    } as unknown as typeof appGlobals.$rootAppNavigation;
    isReady.mockReturnValue(true);

    await deliverDesktopDeepLink(url);
    expect(pushModal).toHaveBeenCalledTimes(1);
    expect(settings).not.toHaveBeenCalled();
    expect(payment).not.toHaveBeenCalled();
  });

  it('keeps a failed Prime dashboard handoff pending for window recovery', async () => {
    const url = `onekey-wallet://${EOneKeyDeepLinkPath.prime_dashboard}`;
    const handoffError = new Error('Prime dashboard could not open');
    appGlobals.$rootAppNavigation = {
      pushModal: jest.fn(() => {
        throw handoffError;
      }),
    } as unknown as typeof appGlobals.$rootAppNavigation;
    isReady.mockReturnValue(true);

    await expect(deliverDesktopDeepLink(url)).rejects.toBe(handoffError);
  });

  it('handles routing failures for desktop callers outside the delivery bridge', async () => {
    const log = jest
      .spyOn(defaultLogger.app.error, 'log')
      .mockReturnValue({ errorMessage: '', stacktrace: '' });
    try {
      const url = 'https://app.onekey.so/market';
      expect(handleDeepLinkUrl({ url })).toBeUndefined();
      await jest.advanceTimersByTimeAsync(16_500);
      expect(log.mock.calls).toEqual([['Deep link processing failed']]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('handleDeepLinkUrl', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes a widget editor link through the same unlock and request guard', async () => {
    const originalIsNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      handleDeepLinkUrl({
        url: 'onekey-wallet://market_widget_config?profileId=4bdfeb88-a55d-4a91-bedb-df13acfaea39',
      });
      await flushAsyncTasks();
      expect(handleMarketWidgetLink).toHaveBeenCalledWith({
        target: {
          kind: 'editor',
          profileId: '4bdfeb88-a55d-4a91-bedb-df13acfaea39',
        },
        shouldContinue: expect.any(Function),
      });
      const [{ shouldContinue }] = jest.mocked(handleMarketWidgetLink).mock
        .calls[0];
      handleDeepLinkUrl({
        url: 'onekey-wallet://market_widget?assetId=bitcoin',
      });
      expect(shouldContinue()).toBe(false);
      await flushAsyncTasks();
    } finally {
      platformEnv.isNative = originalIsNative;
    }
  });

  it('routes native widget links to their typed handler before legacy parsing', async () => {
    const originalIsNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      handleDeepLinkUrl({
        url: 'onekey-wallet://market_widget?assetId=bitcoin',
      });
      await flushAsyncTasks();
      expect(handleMarketWidgetLink).toHaveBeenCalledWith({
        target: { kind: 'asset', assetId: 'bitcoin' },
        shouldContinue: expect.any(Function),
      });
      const [{ shouldContinue }] = jest.mocked(handleMarketWidgetLink).mock
        .calls[0];
      expect(shouldContinue()).toBe(true);
      handleDeepLinkUrl({ url: 'https://app.onekey.so/market' });
      expect(shouldContinue()).toBe(false);
      await flushAsyncTasks();
    } finally {
      platformEnv.isNative = originalIsNative;
    }
  });

  it('ignores duplicate widget identity parameters instead of accepting the last value', async () => {
    const originalIsNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      handleDeepLinkUrl({
        url: 'onekey-wallet://market_widget?assetId=bitcoin&assetId=ethereum',
      });
      await flushAsyncTasks();
      expect(handleMarketWidgetLink).not.toHaveBeenCalled();
    } finally {
      platformEnv.isNative = originalIsNative;
    }
  });

  it('routes invited_by_friend app deep links through the referral request guard immediately', async () => {
    handleDeepLinkUrl({
      url: 'onekey-wallet://invited_by_friend?code=OLD&page=perps',
    });
    handleDeepLinkUrl({
      url: 'onekey-wallet://invited_by_friend?code=NEW&page=perps',
    });
    await flushAsyncTasks();

    expect(mockedHandleReferralLandingUrl).toHaveBeenCalledTimes(2);
    expect(mockedNavigateToReferralLanding).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        code: 'OLD',
        fromDeepLink: true,
        page: 'perps',
      }),
    );
    expect(mockedNavigateToReferralLanding).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        code: 'NEW',
        fromDeepLink: true,
        page: 'perps',
      }),
    );
  });

  it.each([
    'onekey-wallet://invited_by_friend',
    'onekey-wallet://invited_by_friend?code=',
    'onekey-wallet://invited_by_friend?code=INVALID%21',
    `onekey-wallet://invited_by_friend?code=${'A'.repeat(33)}`,
  ])('skips invalid invited_by_friend app deep link code: %s', async (url) => {
    handleDeepLinkUrl({ url });
    await flushAsyncTasks();

    expect(mockedNavigateToReferralLanding).not.toHaveBeenCalled();
  });

  it('rejects deep links containing unsafe characters across all platforms', async () => {
    const unsafeUrls = [
      'onekey-wallet://invited_by_friend?code=VALID" --switch',
      'onekey-wallet://invited_by_friend?code=VALID with space',
      'onekey-wallet://invited_by_friend?code=VALID\u0000null',
      'onekey-wallet://invited_by_friend?code=VALID\r\ninject',
    ];
    for (const url of unsafeUrls) {
      handleDeepLinkUrl({ url });
    }
    await flushAsyncTasks();

    expect(mockedHandleReferralLandingUrl).not.toHaveBeenCalled();
    expect(mockedNavigateToReferralLanding).not.toHaveBeenCalled();
  });

  it.each([
    'onekey-wallet://wc?uri=https%3A%2F%2Fevil.example',
    'onekey-wallet://wc?uri=wc%3A123%402%22--inject',
    'onekey-wallet://wc?uri=wc%3A123%402%20space',
  ])(
    'rejects WalletConnect deep links with non-wc scheme or decoded unsafe characters in uri: %s',
    async (url) => {
      const originalRootAppNavigation = appGlobals.$rootAppNavigation;
      appGlobals.$rootAppNavigation = {
        navigate: jest.fn(),
      } as unknown as typeof appGlobals.$rootAppNavigation;
      try {
        const { connectWalletConnectToDapp } = jest.requireMock(
          '../../../../components/WalletConnect/connectWalletConnectToDapp',
        ) as { connectWalletConnectToDapp: jest.Mock };
        handleDeepLinkUrl({ url });
        await flushAsyncTasks();
        await flushAsyncTasks();

        expect(connectWalletConnectToDapp).not.toHaveBeenCalled();
      } finally {
        appGlobals.$rootAppNavigation = originalRootAppNavigation;
      }
    },
  );

  it('does not log raw deep-link URLs or query parameters such as symKey to console or UTM analytics', async () => {
    const consoleLogSpy = jest
      .spyOn(console, 'log')
      .mockImplementation(() => {});
    const utmReportSpy = jest
      .spyOn(defaultLogger.app.router, 'utmParamsCaptured')
      .mockImplementation((params) => params);
    const originalRootAppNavigation = appGlobals.$rootAppNavigation;
    appGlobals.$rootAppNavigation = {
      navigate: jest.fn(),
    } as unknown as typeof appGlobals.$rootAppNavigation;
    try {
      // oxlint-disable-next-line @cspell/spellchecker
      const wcLink =
        'wc:eb16df1f-1d3b-4018-9d18-28ef610cc1a4@2?relay-protocol=irn&symKey=secretSymKeyDevLog123&utm_source=dapp';
      handleDeepLinkUrl({ url: wcLink });
      await flushAsyncTasks();
      await flushAsyncTasks();

      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain(
        'secretSymKeyDevLog123',
      );
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain(
        'eb16df1f-1d3b-4018-9d18-28ef610cc1a4',
      );
      expect(JSON.stringify(consoleLogSpy.mock.calls)).not.toContain(wcLink);
      expect(utmReportSpy).not.toHaveBeenCalled();
    } finally {
      consoleLogSpy.mockRestore();
      utmReportSpy.mockRestore();
      appGlobals.$rootAppNavigation = originalRootAppNavigation;
    }
  });
});

describe('disabled webview deep links', () => {
  const navigate = jest.fn();
  const originalRootAppNavigation = appGlobals.$rootAppNavigation;
  const url = 'onekey-wallet://webview?url=https%3A%2F%2Fonekey.so';

  beforeEach(() => {
    jest.clearAllMocks();
    appGlobals.$rootAppNavigation = {
      navigate,
    } as unknown as typeof appGlobals.$rootAppNavigation;
  });

  afterEach(() => {
    appGlobals.$rootAppNavigation = originalRootAppNavigation;
  });

  it.each([
    { url },
    { url, isColdStartup: true },
    { url: '', argv: [url] },
    { url: `${url}&title=OneKey&hideHeader=1&showAddressBar=0` },
  ])('does not open a webpage for %j', async (data) => {
    handleDeepLinkUrl(data);
    await flushAsyncTasks();

    expect(openWebViewOverlay).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('stocks / perps universal links', () => {
  const navigate = jest.fn();
  const switchTabAsync = jest.fn(async () => {});
  const originalRootAppNavigation = appGlobals.$rootAppNavigation;

  beforeEach(() => {
    jest.clearAllMocks();
    appGlobals.$rootAppNavigation = {
      navigate,
      switchTabAsync,
    } as unknown as typeof appGlobals.$rootAppNavigation;
    mockedPerpsCommonConfigGet.mockResolvedValue({
      perpConfigCommon: {},
      perpConfigLoaded: true,
    });
  });

  afterEach(() => {
    appGlobals.$rootAppNavigation = originalRootAppNavigation;
  });

  it.each([
    'https://stocks.onekey.so/',
    'https://stocks.onekeytest.com/any/path',
    'https://app.onekey.so/swap?tab=stock',
    'https://app.onekeytest.com/swap/?tab=STOCK',
  ])('routes stock universal link to the Swap stock tab: %s', async (url) => {
    handleDeepLinkUrl({ url });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Swap,
      params: {
        screen: ETabSwapRoutes.TabSwap,
        params: {
          tab: 'stock',
          swapPrefill: undefined,
          swapTabNavigationId: expect.any(String),
        },
      },
    });
    expect(switchTabAsync).not.toHaveBeenCalled();
  });

  it.each([
    'https://perps.onekey.so/',
    'https://perps.onekeytest.com/some/path',
    'https://app.onekey.so/perps',
    'https://app.onekeytest.com/perps/',
  ])('routes perps universal link to the native Perps tab: %s', async (url) => {
    handleDeepLinkUrl({ url });
    await flushAsyncTasks();

    expect(switchTabAsync).toHaveBeenCalledWith(ETabRoutes.Perp);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(['https://swap.onekey.so/', 'https://swap.onekey.so/any/path'])(
    'routes swap universal link to the Swap tab home: %s',
    async (url) => {
      handleDeepLinkUrl({ url });
      await flushAsyncTasks();

      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Swap,
        params: {
          screen: ETabSwapRoutes.TabSwap,
          params: {
            tab: 'swap',
            swapPrefill: undefined,
            swapTabNavigationId: expect.any(String),
          },
        },
      });
      expect(switchTabAsync).not.toHaveBeenCalled();
    },
  );

  it.each([
    'https://app.onekey.so/market',
    'https://app.onekeytest.com/market/',
    'https://app.onekey.so/clip/market?click_id=0123456789ABCDEFGHIJKL',
  ])('routes market universal link to the Market tab home: %s', async (url) => {
    resetMarketHomeEntryState();
    handleDeepLinkUrl({ url });
    await flushAsyncTasks();

    expect(takeMarketHomeEntry()).toBe(EMarketHomeEntrySource.Deeplink);

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.TabMarket,
      },
    });
    expect(switchTabAsync).not.toHaveBeenCalled();
  });

  it('does not mark a deep link entry when the Market home is already focused', async () => {
    resetMarketHomeEntryState();
    mockRootNavigationState = {
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [
              {
                name: ETabRoutes.Market,
                state: {
                  index: 0,
                  routes: [{ name: ETabMarketRoutes.TabMarket }],
                },
              },
            ],
          },
        },
      ],
    };
    try {
      handleDeepLinkUrl({ url: 'https://app.onekey.so/market' });
      await flushAsyncTasks();

      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: { screen: ETabMarketRoutes.TabMarket },
      });
      expect(takeMarketHomeEntry()).toBeUndefined();
    } finally {
      mockRootNavigationState = undefined;
    }
  });

  it('routes market universal link to the standalone Market tab on native', async () => {
    const originalIsNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      handleDeepLinkUrl({ url: 'https://app.onekey.so/market' });
      await flushAsyncTasks();

      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.TabMarket,
        },
      });
    } finally {
      platformEnv.isNative = originalIsNative;
    }
  });

  it('consumes App Clip attribution for a direct universal-link handoff on iOS', async () => {
    const originalIsNativeIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    try {
      handleDeepLinkUrl({
        url: 'https://app.onekey.so/clip/market?click_id=ABCDEFGHIJKL0123456789&utm_campaign=direct',
      });
      await flushAsyncTasks();

      expect(reportInstallAttribution).toHaveBeenCalledTimes(1);
    } finally {
      platformEnv.isNativeIOS = originalIsNativeIOS;
    }
  });

  it.each(['/clip/web', '/clip/web/summer'])(
    'rejects the removed App Clip WebView universal link: %s',
    async (path) => {
      const originalIsNativeIOS = platformEnv.isNativeIOS;
      platformEnv.isNativeIOS = true;
      try {
        handleDeepLinkUrl({
          url: `https://app.onekey.so${path}?web_url=${encodeURIComponent(
            'https://app.onekey.so/campaign/summer',
          )}`,
        });
        await flushAsyncTasks();

        expect(navigate).not.toHaveBeenCalled();
        expect(openWebViewOverlay).not.toHaveBeenCalled();
        expect(reportInstallAttribution).not.toHaveBeenCalled();
      } finally {
        platformEnv.isNativeIOS = originalIsNativeIOS;
      }
    },
  );

  it('routes an App Clip selection to the existing market detail page', async () => {
    handleDeepLinkUrl({
      url: 'https://app.onekey.so/clip/market?network=eth&address=0x1234&is_native=false',
    });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          tokenAddress: '0x1234',
          network: 'eth',
          isNative: false,
        },
      },
    });
  });

  it('preserves a Cosmos IBC denomination in an App Clip handoff', async () => {
    const ibcDenom = `ibc/${'A'.repeat(64)}`;
    handleDeepLinkUrl({
      url: `https://app.onekey.so/clip/market?network=cosmos--osmosis-1&address=${encodeURIComponent(
        ibcDenom,
      )}&is_native=false`,
    });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          tokenAddress: ibcDenom,
          network: 'cosmos--osmosis-1',
          isNative: false,
        },
      },
    });
  });

  it('preserves a Cosmos factory denomination in an App Clip handoff', async () => {
    const factoryDenom = 'factory/osmo1creator/subdenom';
    handleDeepLinkUrl({
      url: `https://app.onekey.so/clip/market?network=cosmos--osmosis-1&address=${encodeURIComponent(
        factoryDenom,
      )}&is_native=false`,
    });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          tokenAddress: factoryDenom,
          network: 'cosmos--osmosis-1',
          isNative: false,
        },
      },
    });
  });

  it('unwraps a validated App Clip custom-scheme market handoff', async () => {
    const originalIsNativeIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    const canonicalUrl =
      'https://app.onekey.so/clip/market?network=evm--56&address=0x1234&is_native=false&symbol=QUQ&click_id=0123456789ABCDEFGHIJKL';
    try {
      handleDeepLinkUrl({
        url: `onekey-wallet://app-clip?url=${encodeURIComponent(canonicalUrl)}`,
      });
      await flushAsyncTasks();

      expect(reportInstallAttribution).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.MarketDetailV2,
          params: {
            tokenAddress: '0x1234',
            network: 'evm--56',
            isNative: false,
          },
        },
      });
    } finally {
      platformEnv.isNativeIOS = originalIsNativeIOS;
    }
  });

  it('preserves an empty native-token address in an App Clip handoff', async () => {
    const canonicalUrl =
      'https://app.onekey.so/clip/market?network=btc--0&address=&is_native=true&symbol=BTC';
    handleDeepLinkUrl({
      url: `onekey-wallet://app-clip?url=${encodeURIComponent(canonicalUrl)}`,
    });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          tokenAddress: '',
          network: 'btc--0',
          isNative: true,
        },
      },
    });
  });

  it.each([
    'https://evil.example/clip/market?network=eth&address=0x1234',
    'https://app.onekey.so/settings',
    'https://app.onekey.so/clip/web?web_url=https%3A%2F%2Fapp.onekey.so%2Fcampaign',
    'https://app.onekey.so/clip/web/summer?web_url=https%3A%2F%2Fapp.onekey.so%2Fcampaign',
    'not-a-url',
  ])(
    'rejects an invalid App Clip custom-scheme handoff: %s',
    async (canonicalUrl) => {
      const { openWebView } = jest.requireMock(
        '../../../../views/WebView/utils/webViewNavigation',
      );
      handleDeepLinkUrl({
        url: `onekey-wallet://app-clip?url=${encodeURIComponent(canonicalUrl)}`,
      });
      await flushAsyncTasks();

      expect(navigate).not.toHaveBeenCalled();
      expect(openWebView).not.toHaveBeenCalled();
    },
  );

  it('does not consume App Clip attribution for an invalid custom-scheme handoff', async () => {
    const originalIsNativeIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    try {
      const canonicalUrl =
        'https://evil.example/clip/market?network=eth&address=0x1234';
      handleDeepLinkUrl({
        url: `onekey-wallet://app-clip?url=${encodeURIComponent(canonicalUrl)}`,
      });
      await flushAsyncTasks();

      expect(reportInstallAttribution).not.toHaveBeenCalled();
    } finally {
      platformEnv.isNativeIOS = originalIsNativeIOS;
    }
  });

  it('falls back to market home for invalid App Clip market detail params', async () => {
    handleDeepLinkUrl({
      url: 'https://app.onekey.so/clip/market?network=eth&address=https%3A%2F%2Fevil.example',
    });
    await flushAsyncTasks();

    expect(navigate).toHaveBeenCalledWith(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: {
        screen: ETabMarketRoutes.TabMarket,
      },
    });
  });

  it('routes earn detail universal link to EarnProtocolDetailsShare with vault', async () => {
    const { EarnNavigation } = jest.requireMock(
      '../../../../views/Earn/earnUtils',
    );
    handleDeepLinkUrl({
      url: 'https://app.onekeytest.com/earn/ethereum/USDT/spark?vault=0xe2e7a17dff93280dec073c995595155283e3c372',
    });
    await flushAsyncTasks();

    expect(EarnNavigation.pushToEarnProtocolDetailsShare).toHaveBeenCalledWith(
      expect.anything(),
      {
        network: 'ethereum',
        symbol: 'USDT',
        provider: 'spark',
        vault: '0xe2e7a17dff93280dec073c995595155283e3c372',
      },
    );
  });

  it('carries campaign attribution from the earn universal link', async () => {
    const { EarnNavigation } = jest.requireMock(
      '../../../../views/Earn/earnUtils',
    );
    handleDeepLinkUrl({
      url: 'https://app.onekey.so/earn/bsc/USDT/unitas?vault=0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae&utm_source=twitter&utm_medium=kol&utm_campaign=unitas_launch_1103',
    });
    await flushAsyncTasks();

    expect(EarnNavigation.pushToEarnProtocolDetailsShare).toHaveBeenCalledWith(
      expect.anything(),
      {
        network: 'bsc',
        symbol: 'USDT',
        provider: 'unitas',
        vault: '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae',
        utmSource: 'twitter',
        utmMedium: 'kol',
        utmCampaign: 'unitas_launch_1103',
      },
    );
  });

  it('drops malformed campaign params from the earn universal link', async () => {
    const { EarnNavigation } = jest.requireMock(
      '../../../../views/Earn/earnUtils',
    );
    handleDeepLinkUrl({
      url: 'https://app.onekey.so/earn/bsc/USDT/unitas?utm_source=onekey_app&utm_medium=with%20space&utm_campaign=',
    });
    await flushAsyncTasks();

    expect(EarnNavigation.pushToEarnProtocolDetailsShare).toHaveBeenCalledWith(
      expect.anything(),
      {
        network: 'bsc',
        symbol: 'USDT',
        provider: 'unitas',
        vault: undefined,
        utmSource: 'onekey_app',
      },
    );
  });

  it('routes earn detail universal link without vault', async () => {
    const { EarnNavigation } = jest.requireMock(
      '../../../../views/Earn/earnUtils',
    );
    handleDeepLinkUrl({
      url: 'https://app.onekey.so/earn/ethereum/USDC/spark',
    });
    await flushAsyncTasks();

    expect(EarnNavigation.pushToEarnProtocolDetailsShare).toHaveBeenCalledWith(
      expect.anything(),
      {
        network: 'ethereum',
        symbol: 'USDC',
        provider: 'spark',
        vault: undefined,
      },
    );
  });

  it('ignores incomplete earn universal link', async () => {
    const { EarnNavigation } = jest.requireMock(
      '../../../../views/Earn/earnUtils',
    );
    handleDeepLinkUrl({ url: 'https://app.onekey.so/earn/ethereum' });
    await flushAsyncTasks();

    expect(
      EarnNavigation.pushToEarnProtocolDetailsShare,
    ).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('routes perps universal link to the web Perps tab when usePerpWeb is on', async () => {
    mockedPerpsCommonConfigGet.mockResolvedValue({
      perpConfigCommon: { usePerpWeb: true },
      perpConfigLoaded: true,
    });

    handleDeepLinkUrl({ url: 'https://perps.onekey.so/?web=1' });
    await flushAsyncTasks();

    expect(switchTabAsync).toHaveBeenCalledWith(ETabRoutes.WebviewPerpTrade);
  });

  it('skips perps navigation when the loaded config disables perps', async () => {
    mockedPerpsCommonConfigGet.mockResolvedValue({
      perpConfigCommon: { disablePerp: true },
      perpConfigLoaded: true,
    });

    handleDeepLinkUrl({ url: 'https://perps.onekeytest.com/?disabled=1' });
    await flushAsyncTasks();

    expect(switchTabAsync).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('still opens perps while the remote config has not loaded', async () => {
    mockedPerpsCommonConfigGet.mockResolvedValue({
      perpConfigCommon: { disablePerp: true },
      perpConfigLoaded: false,
    });

    handleDeepLinkUrl({ url: 'https://perps.onekey.so/?loading=1' });
    await flushAsyncTasks();

    expect(switchTabAsync).toHaveBeenCalledWith(ETabRoutes.Perp);
  });

  it.each([
    'https://app.onekey.so/swap',
    'https://app.onekey.so/swap?tab=bridge',
    'https://app.onekey.so/settings',
    'https://app.onekey.so/market/tokens/btc',
    'https://evil.example/swap?tab=stock',
    'https://stocks.evil.example/',
    'https://swap.onekeytest.com/',
    'http://stocks.onekey.so/',
    'http://swap.onekey.so/',
  ])('ignores non stocks/perps universal link: %s', async (url) => {
    handleDeepLinkUrl({ url });
    await flushAsyncTasks();

    expect(navigate).not.toHaveBeenCalled();
    expect(switchTabAsync).not.toHaveBeenCalled();
  });
});

describe('prime_subscription deep link', () => {
  const pushModal = jest.fn();
  const originalRootAppNavigation = appGlobals.$rootAppNavigation;
  const backgroundApiProxy = jest.requireMock(
    '../../../../background/instance/backgroundApiProxy',
  ).default as {
    servicePrime: { isLoggedIn: jest.Mock };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    appGlobals.$rootAppNavigation = {
      pushModal,
    } as unknown as typeof appGlobals.$rootAppNavigation;
    backgroundApiProxy.servicePrime.isLoggedIn.mockResolvedValue(false);
  });

  afterEach(() => {
    appGlobals.$rootAppNavigation = originalRootAppNavigation;
  });

  it('opens Prime dashboard when the OneKey ID session is missing', async () => {
    handleDeepLinkUrl({
      url: `onekey-wallet://${EOneKeyDeepLinkPath.prime_subscription}`,
    });
    await flushAsyncTasks();
    await flushAsyncTasks();

    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.PrimeModal, {
      screen: EPrimePages.PrimeDashboard,
      params: { fromDeepLink: true },
    });
  });

  it.each([
    'https://app.onekey.so/prime/subscription',
    'https://app.onekeytest.com/prime/subscription',
  ])(
    'does not treat the web landing URL as an app deep link: %s',
    async (url) => {
      handleDeepLinkUrl({ url });
      await flushAsyncTasks();
      await flushAsyncTasks();

      expect(pushModal).not.toHaveBeenCalled();
    },
  );

  it('opens the Infini subscription page when already logged in', async () => {
    backgroundApiProxy.servicePrime.isLoggedIn.mockResolvedValue(true);

    handleDeepLinkUrl({
      url: `onekey-wallet://${EOneKeyDeepLinkPath.prime_subscription}`,
    });
    await flushAsyncTasks();
    await flushAsyncTasks();

    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.PrimeModal, {
      screen: EPrimePages.PrimeInfiniSubscription,
    });
  });
});

describe('prime_dashboard deep link', () => {
  const pushModal = jest.fn();
  const pushFullModal = jest.fn();
  const originalRootAppNavigation = appGlobals.$rootAppNavigation;
  const backgroundApiProxy = jest.requireMock(
    '../../../../background/instance/backgroundApiProxy',
  ).default as {
    servicePrime: { isLoggedIn: jest.Mock };
  };
  const mockedWhenAppUnlocked = (
    jest.requireMock('../../../../utils/passwordUtils') as {
      whenAppUnlocked: jest.Mock;
    }
  ).whenAppUnlocked;
  const primeDashboardDeepLink = `onekey-wallet://${EOneKeyDeepLinkPath.prime_dashboard}`;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedWhenAppUnlocked.mockImplementation(async () => {});
    appGlobals.$rootAppNavigation = {
      pushModal,
      pushFullModal,
    } as unknown as typeof appGlobals.$rootAppNavigation;
  });

  afterEach(() => {
    mockedWhenAppUnlocked.mockImplementation(async () => {});
    appGlobals.$rootAppNavigation = originalRootAppNavigation;
  });

  it.each([false, true])(
    'opens the plain Prime dashboard as a modal (logged in: %s)',
    async (isLoggedIn) => {
      backgroundApiProxy.servicePrime.isLoggedIn.mockResolvedValue(isLoggedIn);

      handleDeepLinkUrl({ url: primeDashboardDeepLink });
      await flushAsyncTasks();
      await flushAsyncTasks();

      expect(pushModal).toHaveBeenCalledTimes(1);
      // No fromDeepLink: that flag hands logged-out users on to Infini.
      expect(pushModal).toHaveBeenCalledWith(EModalRoutes.PrimeModal, {
        screen: EPrimePages.PrimeDashboard,
      });
      // A full-screen modal would open under an already open modal on iOS.
      expect(pushFullModal).not.toHaveBeenCalled();
    },
  );

  it('waits for app unlock before opening the dashboard', async () => {
    let resolveUnlock: () => void = () => {};
    mockedWhenAppUnlocked.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveUnlock = resolve;
        }),
    );

    handleDeepLinkUrl({ url: primeDashboardDeepLink });
    await flushAsyncTasks();
    await flushAsyncTasks();
    expect(pushModal).not.toHaveBeenCalled();

    resolveUnlock();
    await flushAsyncTasks();
    expect(pushModal).toHaveBeenCalledWith(EModalRoutes.PrimeModal, {
      screen: EPrimePages.PrimeDashboard,
    });
  });

  it.each([
    'https://app.onekey.so/prime/dashboard',
    'https://app.onekeytest.com/prime/dashboard',
  ])(
    'does not treat the web landing URL as an app deep link: %s',
    async (url) => {
      handleDeepLinkUrl({ url });
      await flushAsyncTasks();
      await flushAsyncTasks();

      expect(pushFullModal).not.toHaveBeenCalled();
      expect(pushModal).not.toHaveBeenCalled();
    },
  );

  it('claims a cold-start launch for the app deep link only', () => {
    expect(isSupportedColdStartDeepLinkUrl(primeDashboardDeepLink)).toBe(true);
    expect(
      isSupportedColdStartDeepLinkUrl('https://app.onekey.so/prime/dashboard'),
    ).toBe(false);
    expect(
      isSupportedColdStartDeepLinkUrl(
        'https://app.onekeytest.com/prime/dashboard',
      ),
    ).toBe(false);
  });
});

describe('walletconnect pay deep links', () => {
  // oxlint-disable-next-line @cspell/spellchecker
  const payUrl = 'wc:pay-1@2?relay-protocol=irn&symKey=abc';
  const originalRootAppNavigation = appGlobals.$rootAppNavigation;
  const mockedBackgroundApiProxy = (
    jest.requireMock('../../../../background/instance/backgroundApiProxy') as {
      default: {
        walletConnect: { connectToDapp: jest.Mock };
        serviceWalletConnectPay: {
          isPaymentLink: jest.Mock;
          supportsDurableProgress: jest.Mock;
        };
      };
    }
  ).default;
  const mockedIsPaymentLink =
    mockedBackgroundApiProxy.serviceWalletConnectPay.isPaymentLink;
  const mockedSupportsDurableProgress =
    mockedBackgroundApiProxy.serviceWalletConnectPay.supportsDurableProgress;
  const mockedConnectToDapp =
    mockedBackgroundApiProxy.walletConnect.connectToDapp;
  const mockedWhenAppUnlocked = (
    jest.requireMock('../../../../utils/passwordUtils') as {
      whenAppUnlocked: jest.Mock;
    }
  ).whenAppUnlocked;

  // deep chains of awaits need more microtask turns than flushAsyncTasks runs
  async function flushDeepAsyncTasks() {
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockedIsPaymentLink.mockResolvedValue(true);
    mockedSupportsDurableProgress.mockResolvedValue(true);
    // clearAllMocks keeps implementations; restore the immediate-unlock
    // default in case a test swapped in a deferred promise
    mockedWhenAppUnlocked.mockImplementation(async () => {});
    appGlobals.$rootAppNavigation = undefined;
    closeWcPayDialog();
  });

  afterEach(() => {
    jest.useRealTimers();
    appGlobals.$rootAppNavigation = originalRootAppNavigation;
    closeWcPayDialog();
  });

  it('opens the pay dialog for a recognized pay link', async () => {
    handleDeepLinkUrl({ url: payUrl });
    await flushDeepAsyncTasks();

    expect(getWcPayDialogState()).toMatchObject({
      isOpen: true,
      paymentLink: payUrl,
    });
  });

  it('opens the pay dialog for a direct https payment link', async () => {
    // not a wc:-scheme URI, so only the bg isPaymentLink verdict routes it
    const httpsPayUrl = 'https://pay.walletconnect.com/?pid=pay_123';

    handleDeepLinkUrl({ url: httpsPayUrl });
    await flushDeepAsyncTasks();

    expect(mockedIsPaymentLink).toHaveBeenCalledWith({ uri: httpsPayUrl });
    expect(getWcPayDialogState()).toMatchObject({
      isOpen: true,
      paymentLink: httpsPayUrl,
    });
  });

  it('refuses the pay link with an explicit toast when durable progress is unsupported', async () => {
    mockedSupportsDurableProgress.mockResolvedValue(false);

    handleDeepLinkUrl({ url: payUrl });
    await flushDeepAsyncTasks();

    expect(getWcPayDialogState().isOpen).toBe(false);
    // the recognized pay URI must be consumed here, never handed to dapp
    // pairing (pair() rejects pay URIs silently)
    expect(mockedConnectToDapp).not.toHaveBeenCalled();
    const { Toast } = jest.requireMock('@onekeyhq/components') as {
      Toast: { error: jest.Mock };
    };
    expect(Toast.error).toHaveBeenCalled();
  });

  it('opens the pay dialog even before root navigation exists (cold start)', async () => {
    // cold start: the link arrives before $rootAppNavigation is assigned.
    // The dialog store holds state, not a navigation call, so nothing is
    // dropped — the container renders from the store once it mounts.
    expect(appGlobals.$rootAppNavigation).toBeUndefined();

    handleDeepLinkUrl({ url: payUrl });
    await flushDeepAsyncTasks();

    expect(getWcPayDialogState()).toMatchObject({
      isOpen: true,
      paymentLink: payUrl,
    });
  });

  it('waits for app unlock before opening the pay dialog', async () => {
    // a payment never opens over a locked app: the link waits for unlock
    let resolveUnlock: () => void = () => {};
    mockedWhenAppUnlocked.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveUnlock = resolve;
        }),
    );

    handleDeepLinkUrl({ url: payUrl });
    await flushDeepAsyncTasks();
    expect(getWcPayDialogState().isOpen).toBe(false);

    resolveUnlock();
    await flushDeepAsyncTasks();
    expect(getWcPayDialogState()).toMatchObject({
      isOpen: true,
      paymentLink: payUrl,
    });
  });

  it('keeps desktop payment delivery pending until the unlocked dialog opens', async () => {
    const originalDesktop = platformEnv.isDesktop;
    const unlock = Promise.withResolvers<void>();
    mockedWhenAppUnlocked.mockReturnValue(unlock.promise);
    platformEnv.isDesktop = true;
    try {
      const completed = jest.fn();
      const routing = Promise.resolve(deliverDesktopDeepLink(payUrl)).then(
        completed,
      );
      await flushDeepAsyncTasks();
      expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(1);
      expect(completed).not.toHaveBeenCalled();
      expect(getWcPayDialogState().isOpen).toBe(false);

      unlock.resolve();
      await routing;
      expect(getWcPayDialogState().isOpen).toBe(true);
      expect(completed).toHaveBeenCalledTimes(1);
    } finally {
      platformEnv.isDesktop = originalDesktop;
    }
  });

  function createDesktopPaymentDelivery() {
    const originalDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    const saved = {
      ONEKEY_DESKTOP_DEEP_LINKS_GETTER:
        globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER,
      ONEKEY_DESKTOP_DEEP_LINKS_ACK: globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK,
      ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE:
        globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE,
    };
    const acknowledge = jest.fn<
      void,
      [number, IDesktopDeepLinkAcknowledgement]
    >();
    let inbox = createDeepLinkInbox(acknowledge);
    const links = createDeepLinkHandler({
      getReadyWindow: () => ({
        webContents: { id: 1, send: (_channel, data) => inbox.receive(data) },
      }),
      logger: { info: jest.fn(), warn: jest.fn() },
      showMainWindow: jest.fn(),
    });
    acknowledge.mockImplementation((id, kind) =>
      links.acknowledge(1, id, kind, true),
    );
    const registerDocument = () => {
      Object.assign(globalThis, {
        ONEKEY_DESKTOP_DEEP_LINKS_GETTER: inbox.peek,
        ONEKEY_DESKTOP_DEEP_LINKS_ACK: inbox.acknowledge,
        ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE: inbox.subscribeForCompletion,
      });
      jest
        .mocked(registerHandler)
        .mockImplementationOnce(registerDesktopHandler);
      registerDeepLinking();
    };
    return {
      acknowledge,
      links,
      registerDocument,
      getInbox: () => inbox,
      replaceDocument: () => {
        inbox = createDeepLinkInbox(acknowledge);
        registerDocument();
        links.resetWindowDocument(1);
      },
      restore: () => {
        Object.assign(globalThis, saved);
        platformEnv.isDesktop = originalDesktop;
      },
    };
  }

  it.each(['same link', 'different links', 'first delivery evicted'] as const)(
    'waits for unlock and acknowledges current desktop deliveries separately for %s',
    async (scenario) => {
      jest.useFakeTimers();
      const fixture = createDesktopPaymentDelivery();
      const { acknowledge, links, getInbox, registerDocument } = fixture;
      const unlock = Promise.withResolvers<void>();
      mockedWhenAppUnlocked.mockReturnValue(unlock.promise);
      const otherPayUrl = 'wc:pay-2@2?relay-protocol=irn&symKey=def';
      const nextUrl = scenario === 'different links' ? otherPayUrl : payUrl;
      mockedIsPaymentLink.mockImplementation(
        async ({ uri }: { uri: string }) =>
          uri === payUrl || uri === otherPayUrl,
      );
      const dialogChanged = jest.fn();
      const unsubscribe = subscribeWcPayDialog(dialogChanged);
      try {
        registerDocument();
        links.handleDeepLinkUrl(null, payUrl);
        links.handleDeepLinkUrl(null, nextUrl);
        await jest.advanceTimersByTimeAsync(0);
        const opens = scenario === 'different links' ? 2 : 1;
        expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(opens);
        expect(
          getInbox()
            .peek()
            .map(({ deliveryId }) => deliveryId),
        ).toEqual([1, 2]);
        expect(acknowledge).not.toHaveBeenCalled();
        expect(dialogChanged).not.toHaveBeenCalled();

        if (scenario === 'first delivery evicted') {
          for (let i = 0; i < 4; i += 1) {
            links.handleDeepLinkUrl(null, `onekey-wallet://invalidated-${i}`);
          }
          await jest.advanceTimersByTimeAsync(0);
          expect(
            getInbox()
              .peek()
              .map(({ deliveryId }) => deliveryId),
          ).toEqual([2]);
          acknowledge.mockClear();
        }
        unlock.resolve();
        await jest.advanceTimersByTimeAsync(0);
        expect(dialogChanged).toHaveBeenCalledTimes(opens);
        expect(getWcPayDialogState()).toMatchObject({
          isOpen: true,
          paymentLink: nextUrl,
        });
        expect(acknowledge.mock.calls).toEqual(
          scenario === 'first delivery evicted'
            ? [[2, 'completed']]
            : [
                [1, 'completed'],
                [2, 'completed'],
              ],
        );
        expect(getInbox().peek()).toEqual([]);

        if (scenario === 'same link') {
          closeWcPayDialog();
          dialogChanged.mockClear();
          links.handleDeepLinkUrl(null, payUrl);
          await jest.advanceTimersByTimeAsync(0);
          expect(dialogChanged).toHaveBeenCalledTimes(1);
          expect(acknowledge).toHaveBeenLastCalledWith(3, 'completed');
        }
      } finally {
        unlock.resolve();
        unsubscribe();
        fixture.restore();
      }
    },
  );

  it('reopens a desktop payment after a shared attempt fails', async () => {
    jest.useFakeTimers();
    const fixture = createDesktopPaymentDelivery();
    const { acknowledge, links, registerDocument } = fixture;
    const unlock = Promise.withResolvers<void>();
    const retryUnlock = Promise.withResolvers<void>();
    mockedWhenAppUnlocked
      .mockReturnValueOnce(unlock.promise)
      .mockReturnValueOnce(retryUnlock.promise);
    const dialogChanged = jest.fn();
    const unsubscribe = subscribeWcPayDialog(dialogChanged);
    try {
      registerDocument();
      links.handleDeepLinkUrl(null, payUrl);
      links.handleDeepLinkUrl(null, payUrl);
      await jest.advanceTimersByTimeAsync(0);
      expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(1);
      unlock.reject(new OneKeyLocalError('Unlock unavailable'));
      await jest.advanceTimersByTimeAsync(0);
      expect(acknowledge).not.toHaveBeenCalled();
      expect(dialogChanged).not.toHaveBeenCalled();

      fixture.replaceDocument();
      links.deliver();
      await jest.advanceTimersByTimeAsync(0);
      expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(2);
      retryUnlock.resolve();
      await jest.advanceTimersByTimeAsync(0);
      expect(dialogChanged).toHaveBeenCalledTimes(1);
      expect(acknowledge.mock.calls).toEqual([
        [3, 'completed'],
        [4, 'completed'],
      ]);
      expect(fixture.getInbox().peek()).toEqual([]);
    } finally {
      unlock.resolve();
      retryUnlock.resolve();
      unsubscribe();
      fixture.restore();
    }
  });

  it('shares payment recognition and the capability check across locked desktop deliveries', async () => {
    jest.useFakeTimers();
    const fixture = createDesktopPaymentDelivery();
    const { acknowledge, links, registerDocument } = fixture;
    const unlock = Promise.withResolvers<void>();
    const slowCapability = Promise.withResolvers<boolean>();
    mockedWhenAppUnlocked.mockReturnValue(unlock.promise);
    mockedSupportsDurableProgress
      .mockResolvedValueOnce(true)
      .mockReturnValueOnce(slowCapability.promise);
    const dialogChanged = jest.fn();
    const unsubscribe = subscribeWcPayDialog(dialogChanged);
    try {
      registerDocument();
      links.handleDeepLinkUrl(null, payUrl);
      await jest.advanceTimersByTimeAsync(0);
      links.handleDeepLinkUrl(null, payUrl);
      await jest.advanceTimersByTimeAsync(0);
      expect(acknowledge).not.toHaveBeenCalled();

      unlock.resolve();
      await jest.advanceTimersByTimeAsync(150);
      slowCapability.resolve(true);
      await jest.advanceTimersByTimeAsync(0);
      expect(dialogChanged).toHaveBeenCalledTimes(1);
      expect(mockedIsPaymentLink).toHaveBeenCalledTimes(1);
      expect(mockedSupportsDurableProgress).toHaveBeenCalledTimes(1);
      expect(acknowledge.mock.calls).toEqual([
        [1, 'completed'],
        [2, 'completed'],
      ]);
      expect(fixture.getInbox().peek()).toEqual([]);
    } finally {
      mockedSupportsDurableProgress.mockReset().mockResolvedValue(true);
      unlock.resolve();
      slowCapability.resolve(true);
      unsubscribe();
      fixture.restore();
    }
  });

  it.each(['reset', 'eviction', 'new document'] as const)(
    'drops a locked desktop payment after %s and opens a fresh delivery of the same URL once',
    async (invalidation) => {
      jest.useFakeTimers();
      const fixture = createDesktopPaymentDelivery();
      const { acknowledge, links, getInbox, registerDocument } = fixture;
      const oldUnlock = Promise.withResolvers<void>();
      const freshUnlock = Promise.withResolvers<void>();
      mockedWhenAppUnlocked
        .mockReturnValueOnce(oldUnlock.promise)
        .mockReturnValueOnce(freshUnlock.promise);
      mockedIsPaymentLink.mockImplementation(
        async ({ uri }: { uri: string }) => uri === payUrl,
      );
      const dialogChanged = jest.fn();
      const unsubscribe = subscribeWcPayDialog(dialogChanged);
      try {
        registerDocument();
        links.handleDeepLinkUrl(null, payUrl);
        await jest.advanceTimersByTimeAsync(0);
        expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(1);
        expect(
          getInbox()
            .peek()
            .map(({ deliveryId }) => deliveryId),
        ).toEqual([1]);
        expect(acknowledge).not.toHaveBeenCalled();

        if (invalidation === 'reset') {
          resetUtils.startResetting();
          getInbox().discardThrough(links.beginAppReset('reset-fixture') ?? 0);
          links.finishAppReset('reset-fixture');
          resetUtils.endResetting();
        } else if (invalidation === 'eviction') {
          for (let i = 0; i < 5; i += 1) {
            links.handleDeepLinkUrl(null, `onekey-wallet://fixture-${i}`);
          }
          await jest.advanceTimersByTimeAsync(0);
        } else {
          fixture.replaceDocument();
        }

        if (invalidation === 'new document') links.deliver();
        else links.handleDeepLinkUrl(null, payUrl);
        await jest.advanceTimersByTimeAsync(0);
        expect(mockedWhenAppUnlocked).toHaveBeenCalledTimes(2);
        const fresh = getInbox()
          .peek()
          .find(({ url }) => url === payUrl);
        expect(fresh?.deliveryId).toBe(invalidation === 'eviction' ? 7 : 2);

        oldUnlock.resolve();
        await jest.advanceTimersByTimeAsync(0);
        expect(dialogChanged).not.toHaveBeenCalled();
        expect(getWcPayDialogState().isOpen).toBe(false);
        expect(getInbox().peek()).toEqual([fresh]);
        expect(acknowledge.mock.calls.map(([id]) => id)).not.toContain(1);

        freshUnlock.resolve();
        await jest.advanceTimersByTimeAsync(0);
        expect(dialogChanged).toHaveBeenCalledTimes(1);
        expect(getWcPayDialogState()).toMatchObject({
          isOpen: true,
          paymentLink: payUrl,
        });
        expect(acknowledge).toHaveBeenLastCalledWith(
          fresh?.deliveryId,
          'completed',
        );
        expect(getInbox().peek()).toEqual([]);
      } finally {
        oldUnlock.resolve();
        freshUnlock.resolve();
        unsubscribe();
        fixture.restore();
      }
    },
  );

  it('refuses a second pay link while the flow is entry-guarded', async () => {
    // an in-flight, non-dismissible payment sets the entry guard; a new
    // deep link must not remount the flow, and the refusal is surfaced
    openWcPayDialog({ paymentLink: 'link-in-flight' });
    setWcPayDialogGuarded(true);

    handleDeepLinkUrl({ url: payUrl });
    await flushDeepAsyncTasks();

    expect(getWcPayDialogState()).toMatchObject({
      isOpen: true,
      paymentLink: 'link-in-flight',
    });
    const { Toast } = jest.requireMock('@onekeyhq/components') as {
      Toast: { error: jest.Mock };
    };
    expect(Toast.error).toHaveBeenCalled();
  });
});
