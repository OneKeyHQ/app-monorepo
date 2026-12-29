import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import BackgroundApiBase from './BackgroundApiBase';

type IBridgeState = {
  channel: 'dapp' | 'webEmbed';
  connected: boolean;
  origin?: string;
  globalOnMessageEnabled: boolean;
};

const FIRST_SITE = 'https://first.example';
const SECOND_SITE = 'https://second.example';
const connectedAccounts: Record<string, string[]> = {
  [FIRST_SITE]: ['0x1111111111111111111111111111111111111111'],
};

const runtimeGlobal = globalThis as typeof globalThis & {
  __onekeyNativeBackgroundThreadBridgeRelay?: unknown;
};

function setup(bridgeStates: IBridgeState[]) {
  const sent: unknown[] = [];
  runtimeGlobal.__onekeyNativeBackgroundThreadBridgeRelay = {
    getBridgeState: (channel: string) =>
      bridgeStates.find((state) => state.channel === channel),
    sendBridgeMessageToUi: (message: unknown) => {
      sent.push(message);
      return true;
    },
  };
  const backgroundApi = Object.create(
    BackgroundApiBase.prototype,
  ) as unknown as {
    trySendMessagesToInjectedBridge: (params: {
      scope: IInjectedProviderNames;
      data: unknown;
      targetOrigin: string;
    }) => Promise<boolean>;
  };
  const sendAccountsChanged = (targetOrigin: string) =>
    backgroundApi.trySendMessagesToInjectedBridge({
      scope: IInjectedProviderNames.ethereum,
      data: async ({ origin }: { origin: string }) => ({
        method: 'metamask_accountsChanged',
        params: connectedAccounts[origin] ?? [],
      }),
      targetOrigin,
    });
  return { sent, sendAccountsChanged };
}

const dappBridge = (origin?: string): IBridgeState => ({
  channel: 'dapp',
  connected: true,
  origin,
  globalOnMessageEnabled: true,
});

const accountsChanged = (targetOrigin: string, params: string[]) => ({
  channel: 'dapp',
  scope: 'ethereum',
  data: { method: 'metamask_accountsChanged', params },
  targetOrigin,
});

describe('page events from the native background thread', () => {
  beforeEach(() => {
    jest.replaceProperty(platformEnv, 'isNativeBackgroundThread', true);
    jest.replaceProperty(platformEnv, 'enableNativeBackgroundThread', true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete runtimeGlobal.__onekeyNativeBackgroundThreadBridgeRelay;
  });

  it('makes an event for the site it is sent to', async () => {
    // The bridge state keeps the origin of the last connect, and the page may
    // have moved on since.
    const { sent, sendAccountsChanged } = setup([dappBridge(FIRST_SITE)]);

    await expect(sendAccountsChanged(SECOND_SITE)).resolves.toBe(true);

    expect(sent).toEqual([accountsChanged(SECOND_SITE, [])]);
  });

  it('gives a connected site its accounts after another site had the bridge', async () => {
    const { sent, sendAccountsChanged } = setup([dappBridge(SECOND_SITE)]);

    await expect(sendAccountsChanged(FIRST_SITE)).resolves.toBe(true);

    expect(sent).toEqual([
      accountsChanged(FIRST_SITE, connectedAccounts[FIRST_SITE]),
    ]);
  });

  it.each([
    ['the same origin', FIRST_SITE],
    ['no origin yet', undefined],
  ])(
    'sends the accounts of the site when the bridge has %s',
    async (_, origin) => {
      const { sent, sendAccountsChanged } = setup([dappBridge(origin)]);

      await expect(sendAccountsChanged(FIRST_SITE)).resolves.toBe(true);

      expect(sent).toEqual([
        accountsChanged(FIRST_SITE, connectedAccounts[FIRST_SITE]),
      ]);
    },
  );

  it('keeps an event for later while no page is connected', async () => {
    const { sent, sendAccountsChanged } = setup([]);

    await expect(sendAccountsChanged(FIRST_SITE)).resolves.toBe(false);

    expect(sent).toEqual([]);
  });
});
