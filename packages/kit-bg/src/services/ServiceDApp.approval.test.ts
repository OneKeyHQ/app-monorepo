/* eslint-disable import/first */

const mockSettingsPersistAtomGet = jest.fn();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  permissionRequired: () => () => undefined,
  providerApiMethod: () => () => undefined,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  const noopLogger: unknown = new Proxy(jest.fn(), {
    apply: () => undefined,
    get: () => noopLogger,
  });
  return { defaultLogger: noopLogger };
});

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../providers/backgroundProviders', () => ({
  providerApiLoaders: {},
}));

jest.mock('../states/jotai/atoms', () => ({
  settingsPersistAtom: {
    get: (...args: unknown[]): unknown =>
      mockSettingsPersistAtomGet(...args) as unknown,
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: {},
}));

import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  EAlignPrimaryAccountMode,
  type IConnectionAccountInfo,
} from '@onekeyhq/shared/types/dappConnection';

import { SimpleDbEntityAccountSelector } from '../dbs/simple/entity/SimpleDbEntityAccountSelector';
import { SimpleDbEntityDappConnection } from '../dbs/simple/entity/SimpleDbEntityDappConnection';
import ProviderApiEthereum from '../providers/ProviderApiEthereum';

import ServiceDApp from './ServiceDApp';

import type { IAccountSelectorSelectedAccount } from '../dbs/simple/entity/SimpleDbEntityAccountSelector';

type IDeferred = {
  promise: Promise<void>;
  resolve: () => void;
};

function createDeferred(): IDeferred {
  let resolvePromise: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve: () => resolvePromise?.(),
  };
}

function createStorageHarness() {
  const values = new Map<string, unknown>();
  let nextWriteGate:
    | {
        entityKey: string;
        release: IDeferred;
        started: IDeferred;
      }
    | undefined;
  const storage = {
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    removeItem: jest.fn(async (key: string) => {
      values.delete(key);
    }),
    setItem: jest.fn(async (key: string, value: unknown) => {
      values.set(key, value);
      const gate = nextWriteGate;
      if (gate?.entityKey === key) {
        nextWriteGate = undefined;
        gate.started.resolve();
        await gate.release.promise;
      }
    }),
  };
  return {
    gateNextWrite(entityKey: string) {
      const gate = {
        entityKey,
        release: createDeferred(),
        started: createDeferred(),
      };
      nextWriteGate = gate;
      return gate;
    },
    storage,
  };
}

function buildSelectedAccount(walletSuffix: string) {
  const walletId = `hd-${walletSuffix}`;
  return {
    deriveType: 'default',
    focusedWallet: walletId,
    indexedAccountId: `${walletId}--0`,
    networkId: 'evm--1',
    othersWalletAccountId: undefined,
    walletId,
  } satisfies IAccountSelectorSelectedAccount;
}

function fixtureEvmAddress(walletSuffix: string) {
  const hex = Buffer.from(walletSuffix).toString('hex');
  return `0x${hex.slice(-38).padStart(38, '0')}ab`;
}

function buildConnectionAccount(walletSuffix: string): IConnectionAccountInfo {
  const selectedAccount = buildSelectedAccount(walletSuffix);
  return {
    accountId: `${selectedAccount.walletId}--m/44'/60'/0'/0/0`,
    address: fixtureEvmAddress(walletSuffix),
    deriveType: 'default',
    focusedWallet: selectedAccount.focusedWallet,
    indexedAccountId: selectedAccount.indexedAccountId,
    networkId: 'evm--1',
    networkImpl: 'evm',
    othersWalletAccountId: selectedAccount.othersWalletAccountId,
    walletId: selectedAccount.walletId ?? '',
  };
}

function createHarness({
  alignPrimaryAccountMode = EAlignPrimaryAccountMode.Independent,
}: {
  alignPrimaryAccountMode?: EAlignPrimaryAccountMode;
} = {}) {
  const storageHarness = createStorageHarness();
  const accountSelector = new SimpleDbEntityAccountSelector();
  const dappConnection = new SimpleDbEntityDappConnection();
  accountSelector.appStorage =
    storageHarness.storage as unknown as typeof accountSelector.appStorage;
  dappConnection.appStorage =
    storageHarness.storage as unknown as typeof dappConnection.appStorage;

  let callbackPending = true;
  let accountAvailable = true;
  let resolveObserver: ((data: unknown) => void) | undefined;
  const resolveCallback = jest.fn(
    ({ data }: { id: number | string; data: unknown }) => {
      if (!callbackPending) {
        return false;
      }
      callbackPending = false;
      resolveObserver?.(data);
      return Boolean(data);
    },
  );
  const addConnectedSite = jest.fn(async () => undefined);
  const walletConnectDisconnect = jest.fn(async () => undefined);
  const getAccount = jest.fn(
    async ({ accountId }: { accountId: string; networkId: string }) => {
      if (!accountAvailable) {
        throw new OneKeyLocalError('account unavailable');
      }
      const walletSuffix = accountId.slice('hd-'.length).split('--m/')[0];
      return {
        address: fixtureEvmAddress(walletSuffix),
        id: accountId,
      };
    },
  );
  const backgroundApi = {
    providers: {},
    serviceAccount: {
      getKeylessWallet: jest.fn(async () => ({
        keylessDetailsInfo: {
          keylessProvider: EOAuthSocialLoginProvider.Google,
        },
      })),
      getAccount,
    },
    serviceDiscovery: {
      buildWebsiteIconUrl: jest.fn(async () => 'https://icon.test/icon.png'),
    },
    serviceAccountSelector: {
      buildActiveAccountInfoFromSelectedAccount: jest.fn(
        async ({
          selectedAccount,
        }: {
          selectedAccount: IConnectionAccountInfo;
        }) => ({
          selectedAccount,
          activeAccount: {
            account: {
              id: selectedAccount.accountId,
              address: 'osmo1current',
              impl: 'cosmos',
            },
          },
        }),
      ),
    },
    serviceNetwork: {
      containsNetwork: jest.fn(async () => true),
      updateRecentNetwork: jest.fn(async () => undefined),
      getNetwork: jest.fn(async () => ({ impl: 'cosmos' })),
      getNetworkIdsByImpls: jest.fn(async () => ({
        networkIds: ['evm--1'],
      })),
    },
    servicePromise: {
      hasCallback: jest.fn(() => callbackPending),
      resolveCallbackSync: resolveCallback,
    },
    serviceSignature: {
      addConnectedSite,
    },
    serviceWalletConnect: {
      walletConnectDisconnect,
    },
    simpleDb: {
      accountSelector,
      dappConnection,
    },
  };
  const service = new ServiceDApp({ backgroundApi });
  jest
    .spyOn(service, 'notifyDAppAccountsChangedAfterConnected')
    .mockResolvedValue(undefined);
  mockSettingsPersistAtomGet.mockImplementation(async () => ({
    alignPrimaryAccountMode,
  }));
  return {
    accountSelector,
    addConnectedSite,
    dappConnection,
    getAccount,
    resolveCallback,
    service,
    setAccountAvailable(value: boolean) {
      accountAvailable = value;
    },
    setCallbackPending(value: boolean) {
      callbackPending = value;
    },
    setResolveObserver(observer: (data: unknown) => void) {
      resolveObserver = observer;
    },
    storageHarness,
    walletConnectDisconnect,
  };
}

function expectNoApprovalSideEffects({
  addConnectedSite,
  emitSpy,
  resolveCallback,
  walletConnectDisconnect,
}: {
  addConnectedSite: jest.Mock;
  emitSpy: jest.SpyInstance;
  resolveCallback: jest.Mock;
  walletConnectDisconnect: jest.Mock;
}) {
  expect(resolveCallback).not.toHaveBeenCalled();
  expect(addConnectedSite).not.toHaveBeenCalled();
  expect(walletConnectDisconnect).not.toHaveBeenCalled();
  expect(emitSpy).not.toHaveBeenCalledWith(
    EAppEventBusNames.DAppConnectUpdate,
    undefined,
  );
  expect(emitSpy).not.toHaveBeenCalledWith(
    EAppEventBusNames.SyncDappAccountToHomeAccount,
    expect.anything(),
  );
}

describe('ServiceDApp connection approval transaction', () => {
  let emitSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    emitSpy = jest.spyOn(appEventBus, 'emit').mockImplementation(() => false);
  });

  afterEach(() => {
    emitSpy.mockRestore();
    jest.useRealTimers();
  });

  it.each([
    ['reused EVM ID', 'evm--1', 'evm', fixtureEvmAddress('different'), false],
    [
      'EVM checksum casing',
      'evm--1',
      'evm',
      fixtureEvmAddress('active').replace(/ab$/, 'AB'),
      true,
    ],
    ['missing address', 'evm--1', 'evm', '', false],
    ['invalid address', 'evm--1', 'evm', '0x-invalid', false],
    ['case-sensitive address', 'sol--101', 'sol', 'FixturE', false],
  ] as const)(
    'binds the connection to the approved address (%s)',
    async (_scenario, networkId, networkImpl, currentAddress, authorized) => {
      const harness = createHarness();
      const approved = {
        ...buildConnectionAccount('active'),
        networkId,
        networkImpl,
        address:
          networkImpl === 'sol' ? 'Fixture' : fixtureEvmAddress('active'),
      };
      const origin = 'https://address-binding.test';
      await harness.dappConnection.upsertConnection({
        accountsInfo: [approved],
        origin,
        storageType: 'injectedProvider',
      });
      harness.getAccount.mockResolvedValue({
        id: approved.accountId,
        address: currentAddress,
      });

      const resolved = await harness.service.getConnectedAccounts({
        origin,
        options: { networkImpl },
      });
      if (authorized) {
        expect(resolved).toEqual([
          {
            account: { id: approved.accountId, address: currentAddress },
            accountInfo: { ...approved, num: 0 },
          },
        ]);
      } else {
        expect(resolved).toBeNull();
      }
    },
  );

  it.each([false, true])(
    'checks mixed keyless approvals against resolved accounts (stale: %s)',
    async (stale) => {
      const harness = createHarness();
      const keyless = buildConnectionAccount('keyless-1');
      const valid = buildConnectionAccount('other');
      const origin = 'https://mixed-keyless.test';
      await harness.dappConnection.upsertConnection({
        accountsInfo: [valid, keyless],
        origin,
        storageType: 'injectedProvider',
      });
      const keylessAddress = stale
        ? fixtureEvmAddress('stale')
        : keyless.address;
      harness.getAccount.mockImplementation(async ({ accountId }) => ({
        id: accountId,
        address: accountId === valid.accountId ? valid.address : keylessAddress,
      }));
      const provider = new ProviderApiEthereum({
        backgroundApi: { serviceDApp: harness.service },
      });
      await expect(
        harness.service.isOriginAuthorizedKeylessProvider({
          origin,
          scope: provider.providerName,
          provider: EOAuthSocialLoginProvider.Google,
        }),
      ).resolves.toBe(!stale);
    },
  );

  it('switches Cosmos addresses only for accounts with valid original approvals', async () => {
    jest.useFakeTimers();
    const harness = createHarness();
    const origin = 'https://network-switch.test';
    const oldNetworkId = 'cosmos--cosmoshub-4';
    const newNetworkId = 'cosmos--osmosis-1';
    const account = {
      ...buildConnectionAccount('hub'),
      networkImpl: 'cosmos',
      networkId: oldNetworkId,
      address: 'cosmos1original',
    };
    const other = {
      ...buildConnectionAccount('stale'),
      networkImpl: 'cosmos',
      networkId: oldNetworkId,
      address: 'cosmos1stale',
    };
    await harness.dappConnection.upsertConnection({
      origin,
      accountsInfo: [account, other],
      storageType: 'injectedProvider',
    });
    harness.getAccount.mockImplementation(async ({ accountId, networkId }) => {
      const address =
        networkId === oldNetworkId ? account.address : 'osmo1current';
      return {
        id: accountId,
        address: accountId === other.accountId ? 'cosmos1replacement' : address,
      };
    });
    const params = { origin, options: { networkImpl: 'cosmos' } };
    await harness.service.switchConnectedNetwork({
      ...params,
      oldNetworkId,
      newNetworkId,
    });
    const raw = (await harness.dappConnection.getRawData())?.data
      .injectedProvider[origin];
    expect(Object.values(raw?.connectionMap ?? {})).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          networkId: newNetworkId,
          address: 'osmo1current',
          accountId: account.accountId,
        }),
        expect.objectContaining({
          networkId: oldNetworkId,
          address: other.address,
          accountId: other.accountId,
        }),
      ]),
    );
    expect(raw?.addressMap.osmo1current).toHaveLength(1);
    expect(raw?.addressMap[account.address]).toBeUndefined();
    await expect(
      harness.service.getConnectedAccountsInfo(params),
    ).resolves.toEqual([
      expect.objectContaining({
        accountId: account.accountId,
        address: 'osmo1current',
      }),
    ]);
  });

  it('requires fresh Ethereum approval when a restored ID belongs to another address', async () => {
    const harness = createHarness();
    const approved = buildConnectionAccount('reused');
    const origin = 'https://provider-reapproval.test';
    await harness.dappConnection.upsertConnection({
      accountsInfo: [approved],
      origin,
      storageType: 'injectedProvider',
    });
    harness.getAccount.mockResolvedValue({
      id: approved.accountId,
      address: fixtureEvmAddress('new-wallet'),
    });
    jest
      .spyOn(harness.service, 'tryOpenExistingExtensionWindow')
      .mockImplementation(() => undefined);
    const openConfirmation = jest
      .spyOn(harness.service, 'openConnectionModal')
      .mockResolvedValue(undefined);
    const provider = new ProviderApiEthereum({
      backgroundApi: { serviceDApp: harness.service },
    });
    const request = { origin, scope: provider.providerName };
    await expect(provider.eth_accounts(request)).resolves.toEqual([]);
    await expect(provider.eth_requestAccounts(request)).resolves.toEqual([]);
    expect(openConfirmation).toHaveBeenCalledTimes(1);
    expect(openConfirmation).toHaveBeenCalledWith(request);
  });

  it('keeps valid approvals when another account ID in the session is reused', async () => {
    const harness = createHarness();
    const stale = buildConnectionAccount('reused');
    const valid = buildConnectionAccount('valid');
    const origin = 'https://mixed-approval.test';
    await harness.dappConnection.upsertConnection({
      accountsInfo: [stale, valid],
      origin,
      storageType: 'injectedProvider',
    });
    harness.getAccount.mockResolvedValueOnce({
      id: stale.accountId,
      address: fixtureEvmAddress('replacement'),
    });
    const resolved = await harness.service.getConnectedAccounts({
      origin,
      options: { networkImpl: 'evm' },
    });
    expect(resolved).toEqual([
      expect.objectContaining({
        accountInfo: expect.objectContaining({ accountId: valid.accountId }),
      }),
    ]);
  });

  it('checks the original approval before changing the followed Home account', async () => {
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const approved = buildConnectionAccount('reused');
    const origin = 'https://follow-home.test';
    await harness.dappConnection.upsertConnection({
      accountsInfo: [approved],
      origin,
      storageType: 'injectedProvider',
    });
    harness.getAccount.mockResolvedValue({
      id: approved.accountId,
      address: fixtureEvmAddress('replacement'),
    });
    const compare = jest.spyOn(harness.service, 'isSameConnectedAccount');
    await expect(
      harness.service.getConnectedAccounts({
        origin,
        options: { networkImpl: 'evm' },
      }),
    ).resolves.toBeNull();
    expect(compare).not.toHaveBeenCalled();
  });

  it('emits the previous Home selection as the UI compare-and-swap baseline', async () => {
    const origin = 'https://home-ui-cas.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const alignedHome = buildSelectedAccount('aligned-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockResolvedValue(alignedHome);
    jest.clearAllMocks();

    await harness.service.syncDappAccountIfPrimaryMode({ origin });

    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.SyncDappAccountToHomeAccount,
      {
        expectedSelectedAccount: previousHome,
        selectedAccount: alignedHome,
      },
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });
  });

  it('does not let public DApp alignment supersede a newer Home intent', async () => {
    const origin = 'https://public-home-intent.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const alignedHome = buildSelectedAccount('aligned-home');
    const explicitHome = buildSelectedAccount('explicit-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    const buildStarted = createDeferred();
    const releaseBuild = createDeferred();
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockImplementation(async () => {
        buildStarted.resolve();
        await releaseBuild.promise;
        return alignedHome;
      });
    jest.clearAllMocks();

    const alignment = harness.service.syncDappAccountIfPrimaryMode({ origin });
    await buildStarted.promise;
    const explicitIntentEpoch =
      await harness.accountSelector.recordSelectedAccountIntent({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
        selectedAccount: explicitHome,
      });
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: explicitHome,
      selectionIntentEpoch: explicitIntentEpoch,
    });
    releaseBuild.resolve();
    await alignment;

    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(explicitHome);
    expect(emitSpy).not.toHaveBeenCalledWith(
      EAppEventBusNames.SyncDappAccountToHomeAccount,
      expect.anything(),
    );
  });

  it('releases primary alignment processing after account lookup rejects', async () => {
    const origin = 'https://primary-alignment-retry.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const connectedAccountInfo = buildConnectionAccount('connected');
    jest
      .spyOn(harness.service, 'findInjectedAccountByOrigin')
      .mockRejectedValueOnce(new Error('account lookup failed'));

    await expect(
      harness.service.syncDappAccountIfPrimaryMode({ origin }),
    ).rejects.toThrow('account lookup failed');

    await expect(
      harness.service.getAlignPrimaryAccountProcessing(),
    ).resolves.toBe(false);
    const compareSpy = jest
      .spyOn(harness.service, 'isSameConnectedAccount')
      .mockResolvedValue(true);
    await expect(
      harness.service.alignPrimaryAccountToHomeAccount({
        connectedAccountInfo,
        origin,
        storageType: 'injectedProvider',
      }),
    ).resolves.toEqual(connectedAccountInfo);
    expect(compareSpy).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'approves after only panel focus changed (JSON transport: %s)',
    async (jsonTransport) => {
      const origin = `https://focus-only-${jsonTransport}.test`;
      const harness = createHarness();
      const expectedSelectedAccount = buildSelectedAccount('active');
      await harness.service.recordConnectionSelectionIntent({
        accountSelectorNum: 0,
        origin,
        selectedAccount: {
          ...expectedSelectedAccount,
          focusedWallet: 'hd-browsed',
        },
      });
      const accountInfo = buildConnectionAccount('active');

      await expect(
        harness.service.approveConnectionSession({
          accountInfo,
          accountSelectorNum: 0,
          approvalId: `approval-focus-only-${jsonTransport}`,
          expectedSelectedAccount: jsonTransport
            ? (JSON.parse(
                JSON.stringify(expectedSelectedAccount),
              ) as IAccountSelectorSelectedAccount)
            : expectedSelectedAccount,
          mode: 'save',
          origin,
          requestId: 100,
        }),
      ).resolves.toEqual({ approved: true });
      expect(harness.resolveCallback).toHaveBeenCalledWith({
        id: 100,
        data: accountInfo,
      });
    },
  );

  it.each(['intent', 'autosave'] as const)(
    'does not cancel an in-flight approval for a focus-only %s',
    async (source) => {
      const origin = `https://pending-focus-${source}.test`;
      const harness = createHarness();
      const expectedSelectedAccount = buildSelectedAccount('active');
      const accountInfo = buildConnectionAccount('active');
      const gate = harness.storageHarness.gateNextWrite(
        harness.dappConnection.entityKey,
      );
      const approval = harness.service.approveConnectionSession({
        accountInfo,
        accountSelectorNum: 0,
        approvalId: `approval-pending-focus-${source}`,
        expectedSelectedAccount,
        mode: 'save',
        origin,
        requestId: 100,
      });
      await gate.started.promise;
      const focusedSelection = {
        ...expectedSelectedAccount,
        focusedWallet: 'hd-browsed',
      };
      if (source === 'intent') {
        await harness.service.recordConnectionSelectionIntent({
          accountSelectorNum: 0,
          origin,
          selectedAccount: focusedSelection,
        });
      } else {
        await harness.accountSelector.saveSelectedAccount({
          num: 0,
          sceneName: EAccountSelectorSceneName.discover,
          sceneUrl: origin,
          selectedAccount: focusedSelection,
        });
      }
      gate.release.resolve();

      await expect(approval).resolves.toEqual({ approved: true });
      expect(harness.resolveCallback).toHaveBeenCalledWith({
        id: 100,
        data: accountInfo,
      });
    },
  );

  it('still cancels an approval when the active selection changes and changes back', async () => {
    const origin = 'https://selection-aba.test';
    const harness = createHarness();
    const expectedSelectedAccount = buildSelectedAccount('active');
    const gate = harness.storageHarness.gateNextWrite(
      harness.dappConnection.entityKey,
    );
    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('active'),
      accountSelectorNum: 0,
      approvalId: 'approval-selection-aba',
      expectedSelectedAccount,
      mode: 'save',
      origin,
      requestId: 100,
    });
    await gate.started.promise;
    for (const selectedAccount of [
      buildSelectedAccount('other'),
      expectedSelectedAccount,
    ]) {
      await harness.service.recordConnectionSelectionIntent({
        accountSelectorNum: 0,
        origin,
        selectedAccount,
      });
    }
    gate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rejects an older renderer snapshot when a newer cross-runtime selection intent arrived first', async () => {
    const origin = 'https://cross-renderer-order.test';
    const harness = createHarness();
    await harness.service.recordConnectionSelectionIntent({
      accountSelectorNum: 0,
      origin,
      selectedAccount: buildSelectedAccount('newer-b'),
    });

    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('older-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-cross-renderer-order',
        expectedSelectedAccount: buildSelectedAccount('older-a'),
        mode: 'save',
        origin,
        requestId: 100,
      }),
    ).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });

    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back when a non-persisted discover selection publishes a newer write intent during session I/O', async () => {
    const origin = 'https://selection-intent.test';
    const accountInfo = buildConnectionAccount('approval-a');
    const harness = createHarness();
    const writeGate = harness.storageHarness.gateNextWrite(
      harness.dappConnection.entityKey,
    );

    const approval = harness.service.approveConnectionSession({
      accountInfo,
      accountSelectorNum: 0,
      approvalId: 'approval-selection-intent',
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 101,
    });
    await writeGate.started.promise;

    await expect(
      harness.accountSelector.saveSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.discover,
        sceneUrl: origin,
        selectedAccount: buildSelectedAccount('newer-b'),
      }),
    ).resolves.toEqual({ persisted: false });
    writeGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back when the modal invalidates the same raw selection after observing no account', async () => {
    const origin = 'https://addressless-observation.test';
    const harness = createHarness();
    const writeGate = harness.storageHarness.gateNextWrite(
      harness.dappConnection.entityKey,
    );
    const approvalId = 'approval-addressless-observation';

    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('approval-a'),
      accountSelectorNum: 0,
      approvalId,
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 102,
    });
    await writeGate.started.promise;
    await harness.service.invalidateConnectionApproval({ approvalId });
    writeGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('drains a delayed addressless invalidation before the final publish', async () => {
    const origin = 'https://delayed-addressless-invalidation.test';
    const approvalId = 'approval-delayed-addressless-invalidation';
    const harness = createHarness();
    let lookupCount = 0;
    harness.getAccount.mockImplementation(
      async ({ accountId }: { accountId: string; networkId: string }) => {
        lookupCount += 1;
        if (lookupCount === 2) {
          setTimeout(() => {
            void harness.service.invalidateConnectionApproval({ approvalId });
          }, 0);
        }
        const walletSuffix = accountId.slice('hd-'.length).split('--m/')[0];
        return { address: fixtureEvmAddress(walletSuffix), id: accountId };
      },
    );
    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('approval-a'),
      accountSelectorNum: 0,
      approvalId,
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 110,
    });

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back when the account disappears during session I/O even without modal invalidation', async () => {
    const origin = 'https://account-removed.test';
    const harness = createHarness();
    const writeGate = harness.storageHarness.gateNextWrite(
      harness.dappConnection.entityKey,
    );

    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('approval-a'),
      accountSelectorNum: 0,
      approvalId: 'approval-account-removed',
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 104,
    });
    await writeGate.started.promise;
    harness.setAccountAvailable(false);
    writeGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('commits, resolves, and emits without disconnecting a same-origin WalletConnect session', async () => {
    const origin = 'https://stable-approval.test';
    const harness = createHarness();
    const accountInfo = buildConnectionAccount('approval-a');
    const walletConnectAccount = buildConnectionAccount('wallet-connect-old');
    await harness.dappConnection.upsertConnection({
      accountsInfo: [walletConnectAccount],
      origin,
      storageType: 'walletConnect',
      walletConnectTopic: 'old-wallet-connect-topic',
    });
    jest.clearAllMocks();
    harness.addConnectedSite.mockRejectedValueOnce(
      new Error('site history unavailable'),
    );
    harness.setResolveObserver(() => {
      expect(
        harness.dappConnection.cachedRawData?.data.injectedProvider[origin]
          ?.connectionMap[0],
      ).toEqual(accountInfo);
    });
    await expect(
      harness.service.approveConnectionSession({
        accountInfo,
        accountSelectorNum: 0,
        approvalId: 'approval-stable',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 103,
      }),
    ).resolves.toEqual({ approved: true });

    const rawData = await harness.dappConnection.getRawData();
    expect(rawData?.data.injectedProvider[origin]?.connectionMap[0]).toEqual(
      accountInfo,
    );
    expect(
      rawData?.data.walletConnect['old-wallet-connect-topic'],
    ).toMatchObject({
      connectionMap: { 1000: walletConnectAccount },
      walletConnectTopic: 'old-wallet-connect-topic',
    });
    expect(harness.resolveCallback).toHaveBeenCalledWith({
      data: accountInfo,
      id: 103,
    });
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.DAppConnectUpdate,
      undefined,
    );
    expect(harness.addConnectedSite).toHaveBeenCalledWith({
      items: [{ address: accountInfo.address, networkId: 'evm--1' }],
      url: origin,
    });
    expect(harness.walletConnectDisconnect).not.toHaveBeenCalled();
  });

  it('preserves a legacy URL-keyed WalletConnect session during injected approval', async () => {
    const origin = 'https://legacy-wallet-connect.test';
    const harness = createHarness();
    const walletConnectAccount = buildConnectionAccount(
      'wallet-connect-legacy',
    );
    await harness.dappConnection.upsertConnection({
      accountsInfo: [walletConnectAccount],
      origin,
      storageType: 'walletConnect',
      walletConnectTopic: 'legacy-topic',
    });
    await harness.dappConnection.setRawData((rawData) => {
      if (!rawData) throw new OneKeyLocalError('missing fixture');
      const legacy = rawData.data.walletConnect['legacy-topic'];
      return {
        data: {
          ...rawData.data,
          walletConnect: { [origin]: legacy },
        },
      };
    });
    jest.clearAllMocks();
    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('approval-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-legacy-wallet-connect',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 108,
      }),
    ).resolves.toEqual({ approved: true });

    expect(
      await harness.dappConnection.getWalletConnectConnection('legacy-topic'),
    ).toMatchObject({
      connectionMap: { 1000: walletConnectAccount },
      walletConnectTopic: 'legacy-topic',
    });
    expect(harness.walletConnectDisconnect).not.toHaveBeenCalled();
  });

  it('preserves both same-origin WalletConnect topics across injected approval', async () => {
    const origin = 'https://wallet-connect-multiple.test';
    const harness = createHarness();
    const oldAccount = buildConnectionAccount('wallet-connect-old');
    const newAccount = buildConnectionAccount('wallet-connect-new');
    for (const [topic, account] of [
      ['old-topic', oldAccount],
      ['new-topic', newAccount],
    ] as const) {
      await harness.dappConnection.upsertConnection({
        accountsInfo: [account],
        origin,
        storageType: 'walletConnect',
        walletConnectTopic: topic,
      });
    }
    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('approval-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-multiple-wallet-connect',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 109,
      }),
    ).resolves.toEqual({ approved: true });

    const rawData = await harness.dappConnection.getRawData();
    expect(Object.keys(rawData?.data.walletConnect ?? {}).toSorted()).toEqual([
      'new-topic',
      'old-topic',
    ]);
    expect(rawData?.data.walletConnect['old-topic'].connectionMap).toEqual({
      1000: oldAccount,
    });
    expect(rawData?.data.walletConnect['new-topic'].connectionMap).toEqual({
      1000: newAccount,
    });
    expect(harness.walletConnectDisconnect).not.toHaveBeenCalled();
  });

  it('keeps injected and old WalletConnect state when saving a new same-origin topic', async () => {
    const origin = 'https://wallet-connect-reconnect.test';
    const harness = createHarness();
    const injectedAccount = buildConnectionAccount('injected-old');
    const oldWalletConnectAccount =
      buildConnectionAccount('wallet-connect-old');
    const newWalletConnectAccount =
      buildConnectionAccount('wallet-connect-new');
    await harness.dappConnection.upsertConnection({
      accountsInfo: [injectedAccount],
      origin,
      storageType: 'injectedProvider',
    });
    await harness.dappConnection.upsertConnection({
      accountsInfo: [oldWalletConnectAccount],
      origin,
      storageType: 'walletConnect',
      walletConnectTopic: 'old-wallet-connect-topic',
    });
    jest.clearAllMocks();

    await harness.service.saveConnectionSession({
      accountsInfo: [newWalletConnectAccount],
      origin,
      storageType: 'walletConnect',
      walletConnectTopic: 'new-wallet-connect-topic',
    });
    const rawData = await harness.dappConnection.getRawData();
    expect(rawData?.data.injectedProvider[origin].connectionMap).toEqual({
      0: injectedAccount,
    });
    expect(
      rawData?.data.walletConnect['old-wallet-connect-topic'].connectionMap,
    ).toEqual({ 1000: oldWalletConnectAccount });
    expect(
      rawData?.data.walletConnect['new-wallet-connect-topic'].connectionMap,
    ).toEqual({ 1000: newWalletConnectAccount });
    expect(harness.walletConnectDisconnect).not.toHaveBeenCalled();
  });

  it('restores the staged DApp session when guarded Home preparation throws', async () => {
    const origin = 'https://home-prepare-error.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockRejectedValueOnce(new Error('home preparation failed'));

    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('approval-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-home-prepare-error',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 105,
      }),
    ).rejects.toThrow('home preparation failed');

    await expect(
      harness.service.getAlignPrimaryAccountProcessing(),
    ).resolves.toBe(false);
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back Home and DApp when the account disappears during Home storage I/O', async () => {
    const origin = 'https://account-removed-during-home.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const nextHome = buildSelectedAccount('next-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockResolvedValue(nextHome);
    jest.clearAllMocks();
    const homeWriteGate = harness.storageHarness.gateNextWrite(
      harness.accountSelector.entityKey,
    );

    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('approval-a'),
      accountSelectorNum: 0,
      approvalId: 'approval-account-removed-during-home',
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 106,
    });
    await homeWriteGate.started.promise;
    harness.setAccountAvailable(false);
    homeWriteGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(previousHome);
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('does not mint an internal Home intent over a newer explicit user intent', async () => {
    const origin = 'https://newer-home-intent.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const alignedHome = buildSelectedAccount('aligned-home');
    const explicitHome = buildSelectedAccount('explicit-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockResolvedValue(alignedHome);
    jest.clearAllMocks();
    const dappWriteGate = harness.storageHarness.gateNextWrite(
      harness.dappConnection.entityKey,
    );

    const approval = harness.service.approveConnectionSession({
      accountInfo: buildConnectionAccount('approval-a'),
      accountSelectorNum: 0,
      approvalId: 'approval-newer-home-intent',
      expectedSelectedAccount: buildSelectedAccount('approval-a'),
      mode: 'save',
      origin,
      requestId: 107,
    });
    await dappWriteGate.started.promise;
    const explicitIntentEpoch =
      await harness.accountSelector.recordSelectedAccountIntent({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
        selectedAccount: explicitHome,
      });
    const explicitSave = harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: explicitHome,
      selectionIntentEpoch: explicitIntentEpoch,
    });
    dappWriteGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'selection-changed',
    });
    await expect(explicitSave).resolves.toEqual({ persisted: true });
    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(explicitHome);
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back both Home preselection and the DApp session when the request settles during Home storage I/O', async () => {
    const origin = 'https://cancel-during-home-sync.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousConnection = buildConnectionAccount('previous-dapp');
    const nextConnection = buildConnectionAccount('next-dapp');
    const concurrentConnection = buildConnectionAccount('concurrent-dapp');
    const previousHome = buildSelectedAccount('previous-home');
    await harness.dappConnection.upsertConnection({
      accountsInfo: [previousConnection],
      origin,
      storageType: 'injectedProvider',
    });
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest.clearAllMocks();
    const homeWriteGate = harness.storageHarness.gateNextWrite(
      harness.accountSelector.entityKey,
    );

    const approval = harness.service.approveConnectionSession({
      accountInfo: nextConnection,
      accountSelectorNum: 0,
      approvalId: 'approval-cancel-during-home',
      expectedSelectedAccount: buildSelectedAccount('next-dapp'),
      mode: 'update',
      origin,
      preselectKeylessProvider: EOAuthSocialLoginProvider.Google,
      requestId: 104,
    });
    await homeWriteGate.started.promise;
    const concurrentWrite = harness.dappConnection.upsertConnection({
      accountsInfo: [concurrentConnection],
      origin,
      storageType: 'injectedProvider',
    });
    await expect(harness.dappConnection.getRawData()).resolves.toMatchObject({
      data: {
        injectedProvider: {
          [origin]: {
            connectionMap: { 0: previousConnection },
          },
        },
      },
    });
    harness.setCallbackPending(false);
    homeWriteGate.release.resolve();

    await expect(approval).resolves.toEqual({
      approved: false,
      reason: 'request-settled',
    });
    await concurrentWrite;
    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(previousHome);
    const rawData = await harness.dappConnection.getRawData();
    expect(rawData?.data.injectedProvider[origin]?.connectionMap[0]).toEqual(
      previousConnection,
    );
    expect(rawData?.data.injectedProvider[origin]?.connectionMap[1]).toEqual(
      concurrentConnection,
    );
    expect(
      Object.values(
        rawData?.data.injectedProvider[origin]?.connectionMap ?? {},
      ),
    ).not.toContainEqual(nextConnection);
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('rolls back Home when the request settles after Home persistence', async () => {
    const origin = 'https://cancel-after-home-sync.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const alignedHome = buildSelectedAccount('aligned-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockResolvedValue(alignedHome);
    const saveSelectedAccountIfCurrent =
      harness.accountSelector.saveSelectedAccountIfCurrent.bind(
        harness.accountSelector,
      );
    jest
      .spyOn(harness.accountSelector, 'saveSelectedAccountIfCurrent')
      .mockImplementation(async (...args) => {
        const result = await saveSelectedAccountIfCurrent(...args);
        if (result.persisted) {
          harness.setCallbackPending(false);
        }
        return result;
      });
    jest.clearAllMocks();

    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('approval-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-cancel-after-home',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 111,
      }),
    ).resolves.toEqual({
      approved: false,
      reason: 'request-settled',
    });

    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(previousHome);
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });

  it('does not roll back Home over a newer user intent after approval preselection', async () => {
    const origin = 'https://newer-home-intent-after-preselection.test';
    const harness = createHarness({
      alignPrimaryAccountMode: EAlignPrimaryAccountMode.AlwaysUsePrimaryAccount,
    });
    const previousHome = buildSelectedAccount('previous-home');
    const alignedHome = buildSelectedAccount('aligned-home');
    const explicitHome = buildSelectedAccount('explicit-home');
    await harness.accountSelector.saveSelectedAccount({
      num: 0,
      sceneName: EAccountSelectorSceneName.home,
      selectedAccount: previousHome,
    });
    jest
      .spyOn(harness.service, 'buildHomeSelectedAccountByDappAccount')
      .mockResolvedValue(alignedHome);
    const saveSelectedAccountIfCurrent =
      harness.accountSelector.saveSelectedAccountIfCurrent.bind(
        harness.accountSelector,
      );
    let explicitIntentEpoch: number | undefined;
    jest
      .spyOn(harness.accountSelector, 'saveSelectedAccountIfCurrent')
      .mockImplementation(async (...args) => {
        const result = await saveSelectedAccountIfCurrent(...args);
        if (result.persisted) {
          explicitIntentEpoch =
            await harness.accountSelector.recordSelectedAccountIntent({
              num: 0,
              sceneName: EAccountSelectorSceneName.home,
              selectedAccount: explicitHome,
            });
          harness.setCallbackPending(false);
        }
        return result;
      });
    jest.clearAllMocks();

    await expect(
      harness.service.approveConnectionSession({
        accountInfo: buildConnectionAccount('approval-a'),
        accountSelectorNum: 0,
        approvalId: 'approval-newer-home-after-preselection',
        expectedSelectedAccount: buildSelectedAccount('approval-a'),
        mode: 'save',
        origin,
        requestId: 112,
      }),
    ).resolves.toEqual({
      approved: false,
      reason: 'request-settled',
    });
    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(alignedHome);

    expect(explicitIntentEpoch).toBeDefined();
    await expect(
      harness.accountSelector.saveSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
        selectedAccount: explicitHome,
        selectionIntentEpoch: explicitIntentEpoch,
      }),
    ).resolves.toEqual({ persisted: true });
    await expect(
      harness.accountSelector.getSelectedAccount({
        num: 0,
        sceneName: EAccountSelectorSceneName.home,
      }),
    ).resolves.toEqual(explicitHome);
    await expect(harness.dappConnection.getRawData()).resolves.toBeNull();
    expectNoApprovalSideEffects({ ...harness, emitSpy });
  });
});
