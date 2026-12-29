import { EBinanceDepositLocalErrorCode } from '@onekeyhq/shared/src/consts/binanceDepositConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import {
  EBinanceDepositErrorCode,
  EBinanceDepositSessionStatus,
} from '@onekeyhq/shared/types/binanceDeposit';
import type {
  IBinanceDepositAsset,
  IBinanceDepositAuthorizedDestination,
  IBinanceDepositLocalSession,
} from '@onekeyhq/shared/types/binanceDeposit';

import { SimpleDbEntityBinanceDeposit } from '../../dbs/simple/entity/SimpleDbEntityBinanceDeposit';

import ServiceBinanceDeposit from './ServiceBinanceDeposit';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
}));

const mockClient = {
  post: jest.fn(),
};

jest.mock('../ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }

    async getClient() {
      return mockClient;
    }
  },
}));

const mockSecureItems = new Map<string, string>();
// Storage keys whose erasure fails, as a native keychain error would.
const mockStuckKeys = new Set<string>();
// Storage keys that cannot be read.
const mockUnreadableKeys = new Set<string>();
// Stored items that read as null, as on Android while the Keystore alias is
// unavailable.
const mockNullReadKeys = new Set<string>();
const mockSecureStorageState = {
  isPersistenceAvailable: true,
  // Whether the Keystore itself can encrypt and decrypt right now.
  isOperational: false,
  // Whether the native store can remove entries by a prefix of their names.
  // Android with a current native build only.
  hasPrefixRemoval: false,
  prefixRemovalFails: false,
};

jest.mock(
  '@onekeyhq/shared/src/storage/instance/secureStorageInstance',
  () => ({
    __esModule: true,
    default: {
      getSecureItem: async (key: string) => {
        if (mockUnreadableKeys.has(key)) {
          // eslint-disable-next-line onekey/no-raw-error
          throw new Error('keychain error');
        }
        if (mockNullReadKeys.has(key)) {
          return null;
        }
        return mockSecureItems.get(key) ?? null;
      },
      hasStoredSecureItem: async (key: string) => mockSecureItems.has(key),
      verifySecureStorageOperational: async () =>
        mockSecureStorageState.isOperational,
      removeStoredSecureItemsWithPrefix: async (keyPrefix: string) => {
        if (!mockSecureStorageState.hasPrefixRemoval) {
          return false;
        }
        if (mockSecureStorageState.prefixRemovalFails) {
          // eslint-disable-next-line onekey/no-raw-error
          throw new Error('keychain error');
        }
        // By name alone: an entry that cannot be read goes too.
        for (const key of mockSecureItems.keys()) {
          if (key.startsWith(keyPrefix)) {
            mockSecureItems.delete(key);
          }
        }
        return true;
      },
      isPersistenceAvailable: () =>
        mockSecureStorageState.isPersistenceAvailable,
      setSecureItem: async (key: string, value: string) => {
        mockSecureItems.set(key, value);
      },
      removeSecureItem: async (key: string) => {
        if (mockStuckKeys.has(key)) {
          // eslint-disable-next-line onekey/no-raw-error
          throw new Error('keychain error');
        }
        mockSecureItems.delete(key);
      },
    },
  }),
);

jest.mock('../../states/jotai/atoms', () => ({
  devSettingsPersistAtom: { get: async () => ({ enabled: false }) },
}));

// Whether the digest the signer signs covers the fields the decode reads, as
// the vault of the network says.
const mockVerifyUnsignedTxDigest = jest.fn(
  async (_unsignedTx: unknown) => true,
);

jest.mock('../../vaults/factory', () => ({
  vaultFactory: {
    getVault: async () => ({
      verifyUnsignedTxDigest: (unsignedTx: unknown) =>
        mockVerifyUnsignedTxDigest(unsignedTx),
    }),
  },
}));

// The waits between retries and between looks at a pending transfer end at
// once.
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => {
  const actual = jest.requireActual<{ default: Record<string, unknown> }>(
    '@onekeyhq/shared/src/utils/timerUtils',
  );
  return {
    __esModule: true,
    default: { ...actual.default, wait: async () => undefined },
  };
});

const LOCAL_ID = 'local-1';
const SESSION_ID = 'a'.repeat(64);
const SESSION_KEY = 'k'.repeat(43);
const SESSION_KEY_STORAGE_KEY = `onekey_bcd_sk.${LOCAL_ID}`;
const ADDRESS = '0x1111111111111111111111111111111111111111';
const SENDER = '0x9999999999999999999999999999999999999999';
const ACCOUNT_ID = 'hd-1--0';
const TX_UUID = 'tx-uuid-1';

// A decoded transaction that makes one transfer, as a vault describes it.
function transferAction({
  to = ADDRESS,
  amount,
  contractAddress,
}: {
  to?: string;
  amount: string;
  contractAddress?: string;
}) {
  const isNative = !contractAddress;
  return {
    type: 'ASSET_TRANSFER',
    assetTransfer: {
      from: SENDER,
      to,
      sends: [
        {
          from: SENDER,
          to,
          amount,
          tokenIdOnNetwork: contractAddress ?? '',
          isNative,
        },
      ],
      receives: [],
      nativeAmount: isNative ? amount : '0',
    },
  };
}

const ASSET: IBinanceDepositAsset = {
  networkId: 'evm--42161',
  cryptoCurrency: 'ETH',
  requiresAddressTag: false,
};

const DESTINATION: IBinanceDepositAuthorizedDestination = {
  networkId: ASSET.networkId,
  binanceNetwork: 'ARBITRUM',
  cryptoCurrency: ASSET.cryptoCurrency,
  address: ADDRESS,
  authorizedAt: 1,
};

function buildAuthorizedSession(
  patch: Partial<IBinanceDepositLocalSession> = {},
): IBinanceDepositLocalSession {
  return {
    localId: LOCAL_ID,
    sessionId: SESSION_ID,
    networkId: ASSET.networkId,
    cryptoCurrency: ASSET.cryptoCurrency,
    requiresAddressTag: false,
    status: EBinanceDepositSessionStatus.AUTHORIZED,
    destination: DESTINATION,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...patch,
  };
}

function buildView(patch: Record<string, unknown> = {}) {
  return {
    sessionId: SESSION_ID,
    status: EBinanceDepositSessionStatus.AUTHORIZED,
    networkId: ASSET.networkId,
    cryptoCurrency: ASSET.cryptoCurrency,
    authorizedDestination: DESTINATION,
    ...patch,
  };
}

function answer(data: unknown) {
  return { data: { code: 0, data } };
}

function refuse(code: number) {
  return { data: { code } };
}

const NEW_SESSION_ID = 'c'.repeat(64);

function initView(patch: Record<string, unknown> = {}) {
  return {
    sessionId: NEW_SESSION_ID,
    status: EBinanceDepositSessionStatus.INIT,
    networkId: ASSET.networkId,
    cryptoCurrency: ASSET.cryptoCurrency,
    link: 'https://app.binance.com/deposit?x=1',
    ...patch,
  };
}

// Stands in for the vaults: TON writes one account as EQ… or UQ… depending
// on its bounce flag.
function normalizeForTest(address: string) {
  return address.replace(/^(EQ|UQ)/, 'ton:').toLowerCase();
}

function flushAsync() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createService(
  session: IBinanceDepositLocalSession | undefined,
  {
    getBinanceSupportedAssets = jest.fn(),
    validateMemo = jest.fn(async (_params: unknown) => ({ isValid: true })),
    buildDecodedTx = jest.fn<
      Promise<{ nativeAmount?: string; actions: unknown[] }>,
      [unknown]
    >(),
    replaceTxEnabled = false,
    getLocalHistoryTxById = jest.fn(
      async (_params: { historyId: string }): Promise<unknown> => undefined,
    ),
    fetchHistoryTxDetails = jest.fn(
      async (_params: { txid: string }): Promise<unknown> => null,
    ),
    // The real entity over app storage, in place of the stand-in below.
    binanceDepositDb = undefined as unknown,
  } = {},
) {
  let stored = session;
  const binanceDeposit = {
    getSession: async () => stored,
    setSession: async (next: IBinanceDepositLocalSession | undefined) => {
      stored = next;
    },
    clearRawData: async () => {
      stored = undefined;
    },
    clearSession: async (localId?: string) => {
      if (!stored || (localId && stored.localId !== localId)) {
        return undefined;
      }
      const removed = stored;
      stored = undefined;
      return removed;
    },
    updateSession: async (
      localId: string,
      updater: (s: IBinanceDepositLocalSession) => IBinanceDepositLocalSession,
    ) => {
      if (!stored || stored.localId !== localId) {
        return undefined;
      }
      stored = updater(stored);
      return stored;
    },
  };
  const service = new ServiceBinanceDeposit({
    backgroundApi: {
      simpleDb: {
        binanceDeposit: binanceDepositDb ?? binanceDeposit,
        localHistory: { getLocalHistoryTxById },
      },
      serviceNetwork: { getVaultSettings: async () => ({ replaceTxEnabled }) },
      serviceAccount: {
        getAccountAddressForApi: async () => SENDER,
        getAccountXpub: async () => '',
      },
      serviceHistory: { fetchHistoryTxDetails },
      serviceToken: {
        _getBinanceSupportedAssetsMemo: { clear: jest.fn() },
        getBinanceSupportedAssets,
      },
      serviceSend: { validateMemo, buildDecodedTx },
      serviceValidator: {
        localValidateAddress: async ({ address }: { address: string }) => ({
          isValid: true,
          normalizedAddress: normalizeForTest(address),
          displayAddress: address,
        }),
      },
    },
  });
  return { service, getStored: () => stored };
}

function verify(
  service: ServiceBinanceDeposit,
  toAddress = ADDRESS,
): Promise<void> {
  return service.verifyBeforeSign({ localId: LOCAL_ID, toAddress });
}

describe('ServiceBinanceDeposit.discardSession', () => {
  beforeEach(() => {
    mockSecureItems.clear();
  });

  it('removes the session and its key', async () => {
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    const { service, getStored } = createService(buildAuthorizedSession());

    await service.discardSession(LOCAL_ID);

    expect(getStored()).toBeUndefined();
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
  });

  it('leaves a session that replaced the one being discarded', async () => {
    const replacement = buildAuthorizedSession({ localId: 'local-2' });
    mockSecureItems.set('onekey_bcd_sk.local-2', SESSION_KEY);
    const { service, getStored } = createService(replacement);

    await service.discardSession(LOCAL_ID);

    expect(getStored()).toBe(replacement);
    expect(mockSecureItems.has('onekey_bcd_sk.local-2')).toBe(true);
  });
});

describe('ServiceBinanceDeposit released address tag', () => {
  const XRP_ADDRESS = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
  const xrpSession = (): IBinanceDepositLocalSession => ({
    localId: LOCAL_ID,
    sessionId: SESSION_ID,
    networkId: 'xrp--0',
    cryptoCurrency: 'XRP',
    requiresAddressTag: true,
    status: EBinanceDepositSessionStatus.INIT,
    linkOpenedAt: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  const xrpView = (addressTag: string) =>
    answer({
      sessionId: SESSION_ID,
      status: EBinanceDepositSessionStatus.AUTHORIZED,
      networkId: 'xrp--0',
      cryptoCurrency: 'XRP',
      authorizedDestination: {
        networkId: 'xrp--0',
        binanceNetwork: 'XRP',
        cryptoCurrency: 'XRP',
        address: XRP_ADDRESS,
        addressTag,
        authorizedAt: 1,
      },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
  });

  it('releases a tag that passes the chain memo rule', async () => {
    const validateMemo = jest.fn(async (_params: unknown) => ({
      isValid: true,
    }));
    const { service } = createService(xrpSession(), { validateMemo });
    mockClient.post.mockResolvedValue(xrpView('123456'));

    const snapshot = await service.getSnapshot(LOCAL_ID);

    expect(validateMemo).toHaveBeenCalledWith({
      networkId: 'xrp--0',
      memo: '123456',
      tokenAddress: undefined,
    });
    expect(snapshot?.phase).toBe('authorized');
    expect(snapshot?.destination?.addressTag).toBe('123456');
  });

  it('closes the session as a conflict when the chain rejects the tag', async () => {
    const validateMemo = jest.fn(async (_params: unknown) => ({
      isValid: false,
    }));
    const { service, getStored } = createService(xrpSession(), {
      validateMemo,
    });
    mockClient.post.mockResolvedValue(xrpView('12 3'));

    const snapshot = await service.getSnapshot(LOCAL_ID);

    expect(snapshot?.phase).toBe('failed');
    expect(snapshot?.failReason).toBe('conflict');
    expect(snapshot?.destination).toBeUndefined();
    expect(getStored()?.destination).toBeUndefined();
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
  });

  it('does not release a tag that could not be checked', async () => {
    const validateMemo = jest
      .fn<Promise<{ isValid: boolean }>, [unknown]>()
      .mockRejectedValue(new Error('vault unavailable'));
    const { service } = createService(xrpSession(), { validateMemo });
    mockClient.post.mockResolvedValue(xrpView('123456'));

    const snapshot = await service.getSnapshot(LOCAL_ID);

    expect(snapshot?.failReason).toBe('conflict');
    expect(snapshot?.destination).toBeUndefined();
  });
});

describe('ServiceBinanceDeposit.verifyBeforeSign minimum', () => {
  const UNSIGNED_TX = { encodedTx: {} } as never;
  const TOKEN = '0x3333333333333333333333333333333333333333';
  const withMinimum = (patch: Partial<IBinanceDepositLocalSession> = {}) =>
    buildAuthorizedSession({
      destination: { ...DESTINATION, minAmount: '0.001' },
      ...patch,
    });
  const tokenSession = (minAmount?: string) =>
    buildAuthorizedSession({
      contractAddress: TOKEN,
      destination: { ...DESTINATION, contractAddress: TOKEN, minAmount },
    });
  const tokenView = (minAmount?: string | number) =>
    buildView({
      contractAddress: TOKEN,
      authorizedDestination: {
        ...DESTINATION,
        contractAddress: TOKEN,
        minAmount,
      },
    });
  const decodedAs = (nativeAmount: string) =>
    jest
      .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
      .mockResolvedValue({
        nativeAmount,
        actions: [transferAction({ amount: nativeAmount })],
      });
  // The prepared transaction transfers this much of the token.
  const decodedToken = (amount: string) =>
    jest
      .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
      .mockResolvedValue({
        actions: [transferAction({ amount, contractAddress: TOKEN })],
      });
  const verifyTx = (service: ServiceBinanceDeposit, amount?: string) =>
    service.verifyBeforeSign({
      localId: LOCAL_ID,
      toAddress: ADDRESS,
      accountId: ACCOUNT_ID,
      unsignedTx: UNSIGNED_TX,
      amount,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    // The server still releases the address, and names no other minimum.
    mockClient.post.mockResolvedValue(answer(buildView()));
  });

  it('stops a native transfer the prepared transaction leaves below the minimum', async () => {
    const buildDecodedTx = decodedAs('0.0009');
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx,
    });

    // The amount page held the whole balance; the transaction sends less.
    await expect(verifyTx(service, '0.0012')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });

    expect(buildDecodedTx).toHaveBeenCalledWith({
      networkId: ASSET.networkId,
      accountId: ACCOUNT_ID,
      unsignedTx: UNSIGNED_TX,
    });
    // Nothing is wrong with the address: the session stays.
    expect(getStored()?.failReason).toBeUndefined();
    expect(getStored()?.destination).toBeDefined();
  });

  it('passes when the prepared amount meets the minimum', async () => {
    const { service } = createService(withMinimum(), {
      buildDecodedTx: decodedAs('0.001'),
    });

    await expect(verifyTx(service)).resolves.toBeUndefined();

    expect(mockClient.post).toHaveBeenCalledTimes(1);
  });

  it('asks to confirm again when the prepared transaction cannot be read', async () => {
    const buildDecodedTx = jest
      .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
      .mockRejectedValue(new Error('decode failed'));
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx,
    });

    await expect(verifyTx(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(getStored()?.failReason).toBeUndefined();
  });

  it('reads the amount from the transfer action when the decode names no total', async () => {
    const decodedWithoutTotal = (amount: string) =>
      jest
        .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
        .mockResolvedValue({ actions: [transferAction({ amount })] });
    const below = createService(withMinimum(), {
      buildDecodedTx: decodedWithoutTotal('0.0009'),
    });
    await expect(verifyTx(below.service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });

    const enough = createService(withMinimum(), {
      buildDecodedTx: decodedWithoutTotal('0.0011'),
    });
    await expect(verifyTx(enough.service)).resolves.toBeUndefined();
  });

  it('asks to confirm again when the transaction makes more than one transfer', async () => {
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx: jest
        .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
        .mockResolvedValue({
          actions: [
            transferAction({ amount: '0.0006' }),
            transferAction({ amount: '0.0005' }),
          ],
        }),
    });

    await expect(verifyTx(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(getStored()?.failReason).toBeUndefined();
  });

  it('asks to confirm again when the decode could not describe the transfer', async () => {
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx: jest
        .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
        .mockResolvedValue({ actions: [{ type: 'UNKNOWN' }] }),
    });

    await expect(verifyTx(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(getStored()?.failReason).toBeUndefined();
  });

  it('holds the token amount the prepared transaction transfers against the minimum', async () => {
    mockClient.post.mockResolvedValue(answer(tokenView('5')));
    // The amount page put 5 in the transfer; the transaction sends less.
    const below = createService(tokenSession('5'), {
      buildDecodedTx: decodedToken('4.99'),
    });
    await expect(verifyTx(below.service, '5')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });
    // Nothing is wrong with the address: the session stays.
    expect(below.getStored()?.failReason).toBeUndefined();

    const enough = createService(tokenSession('5'), {
      buildDecodedTx: decodedToken('5'),
    });
    await expect(verifyTx(enough.service, '5')).resolves.toBeUndefined();
    await expect(verifyTx(enough.service)).resolves.toBeUndefined();
  });

  it('counts no more of a token amount than the amount page put in the transfer', async () => {
    mockClient.post.mockResolvedValue(answer(tokenView('5')));
    const { service } = createService(tokenSession('5'), {
      buildDecodedTx: decodedToken('6'),
    });

    await expect(verifyTx(service, '4.99')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });
  });

  it('holds a token amount without its transaction against the minimum', async () => {
    mockClient.post.mockResolvedValue(answer(tokenView('5')));
    const buildDecodedTx = decodedToken('5');
    const { service } = createService(tokenSession('5'), { buildDecodedTx });
    const verifyEarly = (amount: string) =>
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        amount,
      });

    await expect(verifyEarly('4.99')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });
    await expect(verifyEarly('5')).resolves.toBeUndefined();

    expect(buildDecodedTx).not.toHaveBeenCalled();
  });

  it('holds a token amount against a minimum the server raised, and keeps it', async () => {
    const { service, getStored } = createService(tokenSession('5'), {
      buildDecodedTx: decodedToken('8'),
    });
    mockClient.post.mockResolvedValue(answer(tokenView('8')));

    // The refusal names the minimum the amount was held against.
    await expect(verifyTx(service, '6')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
      data: { minAmount: '8' },
    });

    // The amount page reads the new minimum from here when the user goes
    // back; the address itself still stands.
    expect(getStored()?.destination?.minAmount).toBe('8');
    expect(getStored()?.destination?.address).toBe(ADDRESS);
    expect(getStored()?.failReason).toBeUndefined();
    await expect(verifyTx(service, '8')).resolves.toBeUndefined();
  });

  it('holds a native amount against a minimum the server raised', async () => {
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx: decodedAs('0.0015'),
    });
    mockClient.post.mockResolvedValue(
      answer(
        buildView({
          authorizedDestination: { ...DESTINATION, minAmount: '0.002' },
        }),
      ),
    );

    await expect(verifyTx(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });

    expect(getStored()?.destination?.minAmount).toBe('0.002');
  });

  it('holds the amount against a minimum the session did not have before', async () => {
    const { service, getStored } = createService(tokenSession(), {
      buildDecodedTx: decodedToken('6'),
    });
    mockClient.post.mockResolvedValue(answer(tokenView('8')));

    await expect(verifyTx(service, '6')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });

    expect(getStored()?.destination?.minAmount).toBe('8');
  });

  it.each([undefined, 0])(
    'keeps the stored minimum when the query returns %p for minAmount',
    async (minAmount) => {
      const { service, getStored } = createService(tokenSession('5'), {
        buildDecodedTx: decodedToken('4'),
      });
      mockClient.post.mockResolvedValue(answer(tokenView(minAmount)));

      await expect(verifyTx(service, '4')).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.BelowMinimum,
        data: { minAmount: '5' },
      });

      expect(getStored()?.destination?.minAmount).toBe('5');
    },
  );

  it('drops the minimum it holds when the answer names a zero', async () => {
    const { service, getStored } = createService(tokenSession('5'), {
      buildDecodedTx: decodedToken('4'),
    });
    mockClient.post.mockResolvedValue(answer(tokenView('0')));

    await expect(verifyTx(service, '4')).resolves.toBeUndefined();

    expect(getStored()?.destination?.minAmount).toBe('0');
  });

  it('holds what the confirm page left of a Max send, whatever the decode says', async () => {
    const verifyMax = (
      service: ServiceBinanceDeposit,
      nativeMaxSendAmount: string,
    ) =>
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        accountId: ACCOUNT_ID,
        unsignedTx: UNSIGNED_TX,
        nativeMaxSendAmount,
      });
    // A decode that still reports the amount from before the fee was out.
    const { service } = createService(withMinimum(), {
      buildDecodedTx: decodedAs('0.0012'),
    });

    await expect(verifyMax(service, '0.0009')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });
    await expect(verifyMax(service, '0.001')).resolves.toBeUndefined();
    await expect(verifyMax(service, 'abc')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
  });

  it('holds a Max send against a minimum the server lowered', async () => {
    const { service, getStored } = createService(
      buildAuthorizedSession({
        destination: { ...DESTINATION, minAmount: '0.01' },
      }),
      { buildDecodedTx: decodedAs('0.0099') },
    );
    mockClient.post.mockResolvedValue(
      answer(
        buildView({
          authorizedDestination: { ...DESTINATION, minAmount: '0.009' },
        }),
      ),
    );

    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        accountId: ACCOUNT_ID,
        unsignedTx: UNSIGNED_TX,
        nativeMaxSendAmount: '0.0099',
      }),
    ).resolves.toBeUndefined();

    expect(getStored()?.destination?.minAmount).toBe('0.009');
  });

  it('falls back to the handed amount for a native transfer without its transaction', async () => {
    const { service } = createService(withMinimum());

    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        amount: '0.0009',
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.BelowMinimum,
    });
  });

  it('checks no amount without a minimum, or with nothing to hold against it', async () => {
    const noMinimum = createService(buildAuthorizedSession(), {
      buildDecodedTx: decodedAs('0'),
    });
    await expect(verifyTx(noMinimum.service, '0')).resolves.toBeUndefined();

    const buildDecodedTx = decodedAs('0');
    const nothingHanded = createService(withMinimum(), { buildDecodedTx });
    await expect(verify(nothingHanded.service)).resolves.toBeUndefined();
    expect(buildDecodedTx).not.toHaveBeenCalled();
  });

  it('judges no amount when the server gives no verdict on the address', async () => {
    const { service, getStored } = createService(withMinimum(), {
      buildDecodedTx: decodedAs('0.0009'),
    });
    mockClient.post.mockRejectedValue(new Error('offline'));

    // Not a refusal for the amount: the address itself got no answer.
    await expect(verifyTx(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(getStored()?.failReason).toBeUndefined();
  });
});

describe('ServiceBinanceDeposit.verifyBeforeSign prepared transaction', () => {
  const XRP_ADDRESS = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
  const XRP_DESTINATION: IBinanceDepositAuthorizedDestination = {
    networkId: 'xrp--0',
    binanceNetwork: 'XRP',
    cryptoCurrency: 'XRP',
    address: XRP_ADDRESS,
    addressTag: '123456',
    authorizedAt: 1,
  };
  const TOKEN = '0x3333333333333333333333333333333333333333';
  const xrpSession = () =>
    buildAuthorizedSession({
      networkId: 'xrp--0',
      cryptoCurrency: 'XRP',
      requiresAddressTag: true,
      destination: XRP_DESTINATION,
    });
  const decoded = (action: unknown) =>
    jest
      .fn<Promise<{ nativeAmount?: string; actions: unknown[] }>, [unknown]>()
      .mockResolvedValue({ actions: [action] });
  // The amount page hands over the right recipient and the right tag every
  // time; only the transaction about to be signed differs.
  const verifyXrp = (service: ServiceBinanceDeposit, encodedTx: unknown) =>
    service.verifyBeforeSign({
      localId: LOCAL_ID,
      toAddress: XRP_ADDRESS,
      memo: '123456',
      accountId: ACCOUNT_ID,
      unsignedTx: { uuid: TX_UUID, encodedTx } as never,
      isPreSign: true,
    });
  const verifyEvm = (service: ServiceBinanceDeposit) =>
    service.verifyBeforeSign({
      localId: LOCAL_ID,
      toAddress: ADDRESS,
      accountId: ACCOUNT_ID,
      unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
      isPreSign: true,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockVerifyUnsignedTxDigest.mockResolvedValue(true);
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    mockClient.post.mockResolvedValue(
      answer(
        buildView({
          networkId: 'xrp--0',
          cryptoCurrency: 'XRP',
          authorizedDestination: XRP_DESTINATION,
        }),
      ),
    );
  });

  it('stops signing when only the tag in the prepared XRP transaction differs', async () => {
    const { service, getStored } = createService(xrpSession(), {
      buildDecodedTx: decoded(
        transferAction({ to: XRP_ADDRESS, amount: '20' }),
      ),
    });

    await expect(
      verifyXrp(service, {
        TransactionType: 'Payment',
        Destination: XRP_ADDRESS,
        DestinationTag: 123_457,
        Amount: '20000000',
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });

    // Stopped before the server is asked, and the address is not offered
    // again.
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(getStored()?.failReason).toBe('conflict');
    expect(getStored()?.destination).toBeUndefined();
  });

  it('stops signing when the prepared XRP transaction carries no tag', async () => {
    const { service, getStored } = createService(xrpSession(), {
      buildDecodedTx: decoded(
        transferAction({ to: XRP_ADDRESS, amount: '20' }),
      ),
    });

    await expect(
      verifyXrp(service, { Destination: XRP_ADDRESS, Amount: '20000000' }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(getStored()?.failReason).toBe('conflict');
  });

  it.each([123_456, '123456', '0123456'])(
    'passes a prepared XRP transaction that carries the released tag as %p',
    async (DestinationTag) => {
      const { service, getStored } = createService(xrpSession(), {
        buildDecodedTx: decoded(
          transferAction({ to: XRP_ADDRESS, amount: '20' }),
        ),
      });

      await expect(
        verifyXrp(service, { Destination: XRP_ADDRESS, DestinationTag }),
      ).resolves.toBeUndefined();
      expect(getStored()?.failReason).toBeUndefined();
    },
  );

  it('stops signing when the prepared transaction pays another recipient', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    const { service, getStored } = createService(buildAuthorizedSession(), {
      buildDecodedTx: decoded(
        transferAction({
          to: '0x2222222222222222222222222222222222222222',
          amount: '1',
        }),
      ),
    });

    await expect(verifyEvm(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(getStored()?.failReason).toBe('conflict');
  });

  it.each([
    ['the native token', transferAction({ amount: '1' })],
    [
      'another token',
      transferAction({
        amount: '1',
        contractAddress: '0x4444444444444444444444444444444444444444',
      }),
    ],
  ])(
    'stops signing when the prepared transaction sends %s instead of the asset',
    async (_name, action) => {
      const { service, getStored } = createService(
        buildAuthorizedSession({
          contractAddress: TOKEN,
          destination: { ...DESTINATION, contractAddress: TOKEN },
        }),
        { buildDecodedTx: decoded(action) },
      );

      await expect(verifyEvm(service)).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.VerifyFailed,
      });
      // Stopped by the transaction itself, before the server is asked.
      expect(mockClient.post).not.toHaveBeenCalled();
      expect(getStored()?.failReason).toBe('conflict');
    },
  );

  it('passes a prepared transfer of the asset to the released address', async () => {
    mockClient.post.mockResolvedValue(
      answer(
        buildView({
          contractAddress: TOKEN,
          authorizedDestination: { ...DESTINATION, contractAddress: TOKEN },
        }),
      ),
    );
    const { service } = createService(
      buildAuthorizedSession({
        contractAddress: TOKEN,
        destination: { ...DESTINATION, contractAddress: TOKEN },
      }),
      {
        buildDecodedTx: decoded(
          // EVM addresses compare without regard to case.
          transferAction({
            to: ADDRESS.toUpperCase().replace('0X', '0x'),
            amount: '1',
            contractAddress: TOKEN.toUpperCase().replace('0X', '0x'),
          }),
        ),
      },
    );

    await expect(verifyEvm(service)).resolves.toBeUndefined();
  });

  it('does not pass the check before signing without the prepared transaction', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    const buildDecodedTx = decoded(transferAction({ amount: '1' }));
    const { service, getStored } = createService(buildAuthorizedSession(), {
      buildDecodedTx,
    });

    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        accountId: ACCOUNT_ID,
        isPreSign: true,
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(buildDecodedTx).not.toHaveBeenCalled();
    expect(mockClient.post).not.toHaveBeenCalled();
    // Nothing is known to be wrong: the user confirms again.
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('does not pass a transaction the vault could not describe, minimum or not', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    const { service, getStored } = createService(buildAuthorizedSession(), {
      buildDecodedTx: decoded({ type: 'UNKNOWN' }),
    });

    await expect(verifyEvm(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
    expect(getStored()?.failReason).toBeUndefined();
  });

  it.each([
    ['more', '7'],
    ['less', '5.5'],
  ])(
    'stops signing when the prepared transaction sends %s than the amount approved',
    async (_name, sentAmount) => {
      const destination = {
        ...DESTINATION,
        contractAddress: TOKEN,
        minAmount: '5',
      };
      mockClient.post.mockResolvedValue(
        answer(
          buildView({
            contractAddress: TOKEN,
            authorizedDestination: destination,
          }),
        ),
      );
      const { service, getStored } = createService(
        buildAuthorizedSession({ contractAddress: TOKEN, destination }),
        {
          buildDecodedTx: decoded(
            transferAction({ amount: sentAmount, contractAddress: TOKEN }),
          ),
        },
      );
      const verifyAmount = (amount: string) =>
        service.verifyBeforeSign({
          localId: LOCAL_ID,
          toAddress: ADDRESS,
          accountId: ACCOUNT_ID,
          unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
          isPreSign: true,
          amount,
        });

      // Rebuilt after the user approved 6: the recipient is right and the
      // amount clears the minimum, but it is not the amount approved.
      await expect(verifyAmount('6')).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.VerifyFailed,
      });
      expect(mockClient.post).not.toHaveBeenCalled();
      // Nothing is wrong with the address: the session stays.
      expect(getStored()?.failReason).toBeUndefined();
      expect(getStored()?.destination).toBeDefined();

      // And the signing step does not sign what the check refused.
      await expect(
        service.assertSigningPayload({
          networkId: ASSET.networkId,
          accountId: ACCOUNT_ID,
          unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
        }),
      ).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.VerifyFailed,
      });

      await expect(verifyAmount(sentAmount)).resolves.toBeUndefined();
      await expect(
        service.assertSigningPayload({
          networkId: ASSET.networkId,
          accountId: ACCOUNT_ID,
          unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
        }),
      ).resolves.toBeUndefined();
    },
  );

  it('holds a native Max send to what the confirm page left of it', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    const { service, getStored } = createService(buildAuthorizedSession(), {
      buildDecodedTx: decoded(transferAction({ amount: '0.98' })),
    });
    const verifyMax = (nativeMaxSendAmount: string) =>
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        accountId: ACCOUNT_ID,
        unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
        isPreSign: true,
        // The whole balance, as the amount page held it before the fee.
        amount: '1',
        nativeMaxSendAmount,
      });

    await expect(verifyMax('0.99')).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(getStored()?.failReason).toBeUndefined();

    await expect(verifyMax('0.98')).resolves.toBeUndefined();
    await expect(verifyMax('0.980')).resolves.toBeUndefined();
  });

  it('does not pass a transaction whose signed digest does not cover the decoded fields', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    mockVerifyUnsignedTxDigest.mockResolvedValue(false);
    const buildDecodedTx = decoded(transferAction({ amount: '1' }));
    const { service, getStored } = createService(buildAuthorizedSession(), {
      buildDecodedTx,
    });

    // The fields read as a transfer to the released address; what the
    // signer would sign is something else.
    await expect(verifyEvm(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    expect(buildDecodedTx).not.toHaveBeenCalled();
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('does not pass the check before signing for a transaction without a uuid', async () => {
    mockClient.post.mockResolvedValue(answer(buildView()));
    const { service } = createService(buildAuthorizedSession(), {
      buildDecodedTx: decoded(transferAction({ amount: '1' })),
    });

    // The signing step could not tell which payload this check was for.
    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        accountId: ACCOUNT_ID,
        unsignedTx: { encodedTx: {} } as never,
        isPreSign: true,
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
  });

  it('does not pass a tag it cannot read back from the transaction', async () => {
    const destination = { ...DESTINATION, addressTag: '77' };
    const { service, getStored } = createService(
      buildAuthorizedSession({ destination }),
      { buildDecodedTx: decoded(transferAction({ amount: '1' })) },
    );

    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: ADDRESS,
        memo: '77',
        accountId: ACCOUNT_ID,
        unsignedTx: { uuid: TX_UUID, encodedTx: {} } as never,
        isPreSign: true,
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
    expect(getStored()?.failReason).toBeUndefined();
  });
});

describe('ServiceBinanceDeposit.verifyBeforeSign', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
  });

  it('passes when the server still releases the address the user saw', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(answer(buildView()));

    await expect(verify(service)).resolves.toBeUndefined();
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('keeps the session when no answer comes back', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockRejectedValueOnce(new Error('timeout'));

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
    expect(getStored()?.destination).toEqual(DESTINATION);
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(true);
  });

  it('keeps the session on a service error', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      refuse(EBinanceDepositErrorCode.ServiceError),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('closes a session the server no longer knows as lost, not as a conflict', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      refuse(EBinanceDepositErrorCode.InvalidParams),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.DestinationInvalid,
    });
    expect(getStored()?.failReason).toBe('session_lost');
  });

  it.each([
    [EBinanceDepositSessionStatus.EXPIRED, 'expired'],
    [EBinanceDepositSessionStatus.REJECTED, 'rejected'],
  ])(
    'closes the session as it is (%s) instead of as a conflict',
    async (status, failReason) => {
      const { service, getStored } = createService(buildAuthorizedSession());
      mockClient.post.mockResolvedValueOnce(
        answer(buildView({ status, authorizedDestination: undefined })),
      );

      await expect(verify(service)).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.DestinationInvalid,
      });
      expect(getStored()?.failReason).toBe(failReason);
    },
  );

  it('treats a changed destination as a conflict', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      answer(
        buildView({
          authorizedDestination: {
            ...DESTINATION,
            address: '0x2222222222222222222222222222222222222222',
          },
        }),
      ),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(getStored()?.failReason).toBe('conflict');
  });

  it('treats a status that went back as a conflict', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      answer(
        buildView({
          status: EBinanceDepositSessionStatus.INIT,
          authorizedDestination: undefined,
        }),
      ),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(getStored()?.failReason).toBe('conflict');
  });

  it('stops a transfer to another address before asking the server', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());

    await expect(
      verify(service, '0x3333333333333333333333333333333333333333'),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(getStored()?.failReason).toBe('conflict');
  });

  it('accepts the address re-encoded by the amount page', async () => {
    const tonAddress = 'EQBvW8Z5huBkMJYdnfAEM5JqTNkuWX3diqYENkWsIL0XggGG';
    const destination = {
      ...DESTINATION,
      networkId: 'ton--mainnet',
      address: tonAddress,
    };
    const { service, getStored } = createService(
      buildAuthorizedSession({ networkId: 'ton--mainnet', destination }),
    );
    mockClient.post.mockResolvedValueOnce(
      answer(
        buildView({
          networkId: 'ton--mainnet',
          authorizedDestination: destination,
        }),
      ),
    );

    await expect(
      verify(service, `UQ${tonAddress.slice(2)}`),
    ).resolves.toBeUndefined();
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('treats a security refusal as a conflict', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      refuse(EBinanceDepositErrorCode.SecurityConflict),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(getStored()?.failReason).toBe('conflict');
  });

  it('passes a paused deposit on as such and keeps the session', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      refuse(EBinanceDepositErrorCode.DepositDisabled),
    );

    await expect(verify(service)).rejects.toMatchObject({
      code: EBinanceDepositErrorCode.DepositDisabled,
    });
    expect(getStored()?.destination).toEqual(DESTINATION);
  });

  it('reports a session that already ended by how it ended', async () => {
    const lost = createService(
      buildAuthorizedSession({ destination: undefined, failReason: 'expired' }),
    );
    await expect(verify(lost.service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.DestinationInvalid,
    });

    const conflict = createService(
      buildAuthorizedSession({
        destination: undefined,
        failReason: 'conflict',
      }),
    );
    await expect(verify(conflict.service)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    expect(mockClient.post).not.toHaveBeenCalled();
  });
});

describe('ServiceBinanceDeposit.startSession with a released address', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
  });

  it('tells beforehand whether a start would pick up a released address', async () => {
    await expect(
      createService(buildAuthorizedSession()).service.hasResumableAddress(
        ASSET,
      ),
    ).resolves.toBe(true);
    await expect(
      createService(
        buildAuthorizedSession({
          status: EBinanceDepositSessionStatus.INIT,
          destination: undefined,
        }),
      ).service.hasResumableAddress(ASSET),
    ).resolves.toBe(false);
    await expect(
      createService(buildAuthorizedSession()).service.hasResumableAddress({
        ...ASSET,
        cryptoCurrency: 'USDC',
      }),
    ).resolves.toBe(false);
    // An address a Send page already followed is not picked up again.
    await expect(
      createService(
        buildAuthorizedSession({ destinationSeenAt: Date.now() }),
      ).service.hasResumableAddress(ASSET),
    ).resolves.toBe(false);
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it('authorizes again once a Send page has followed the released address', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValue(answer(initView()));

    // The page that shows the address follows the session.
    const followed = await service.getSnapshot(LOCAL_ID);
    expect(followed?.phase).toBe('authorized');
    expect(getStored()?.destinationSeenAt).toEqual(expect.any(Number));
    expect(mockClient.post).not.toHaveBeenCalled();

    // The user left without sending and taps the entry again: the address
    // may belong to a Binance account they no longer mean.
    const snapshot = await service.startSession(ASSET);

    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post.mock.calls[0][0]).toMatch(/\/deposit\/sessions$/);
    expect(snapshot.localId).not.toBe(LOCAL_ID);
    expect(snapshot.phase).toBe('awaiting');
    expect(snapshot.destination).toBeUndefined();
    expect(getStored()?.destination).toBeUndefined();
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
  });

  it('picks up an address released while no page was there, once', async () => {
    // The return link relaunched the app: the bind ran with no Send page.
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post
      .mockResolvedValueOnce(answer(buildView()))
      .mockResolvedValue(answer(initView()));

    // The same tap twice gets the same address, not a second authorization.
    const [first, second] = await Promise.all([
      service.startSession(ASSET),
      service.startSession(ASSET),
    ]);
    expect(first.phase).toBe('authorized');
    expect(second).toEqual(first);
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(getStored()?.destinationSeenAt).toEqual(expect.any(Number));

    // The page left before it ever followed the session; the next entry
    // still authorizes again.
    const next = await service.startSession(ASSET);

    expect(mockClient.post.mock.calls[1][0]).toMatch(/\/deposit\/sessions$/);
    expect(next.localId).not.toBe(LOCAL_ID);
    expect(next.phase).toBe('awaiting');
    expect(next.destination).toBeUndefined();
  });

  it('keeps a start for another asset apart from one that is running', async () => {
    const { service } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));

    const [first, other] = await Promise.all([
      service.startSession(ASSET),
      service.startSession({ ...ASSET, cryptoCurrency: 'USDC' }),
    ]);

    // One after the other, each with its own create.
    expect(mockClient.post).toHaveBeenCalledTimes(2);
    expect(other.localId).not.toBe(first.localId);
  });

  it('picks the address up while the server still stands by it', async () => {
    const { service } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(answer(buildView()));

    const snapshot = await service.startSession(ASSET);

    expect(snapshot.phase).toBe('authorized');
    expect(snapshot.localId).toBe(LOCAL_ID);
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post.mock.calls[0][0]).toContain('/query');
  });

  it('picks the address up when the check gets no answer', async () => {
    const { service } = createService(buildAuthorizedSession());
    mockClient.post.mockRejectedValueOnce(new Error('timeout'));

    const snapshot = await service.startSession(ASSET);

    expect(snapshot.phase).toBe('authorized');
    expect(mockClient.post).toHaveBeenCalledTimes(1);
  });

  it('goes back to Binance when the server no longer knows the session', async () => {
    const { service, getStored } = createService(buildAuthorizedSession());
    mockClient.post
      .mockResolvedValueOnce(refuse(EBinanceDepositErrorCode.InvalidParams))
      .mockResolvedValueOnce(
        answer({
          sessionId: 'b'.repeat(64),
          status: EBinanceDepositSessionStatus.INIT,
          networkId: ASSET.networkId,
          cryptoCurrency: ASSET.cryptoCurrency,
          link: 'https://app.binance.com/deposit?x=1',
        }),
      );

    const snapshot = await service.startSession(ASSET);

    expect(mockClient.post.mock.calls[1][0]).toMatch(/\/deposit\/sessions$/);
    expect(snapshot.phase).toBe('awaiting');
    expect(snapshot.localId).not.toBe(LOCAL_ID);
    expect(getStored()?.destination).toBeUndefined();
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
  });

  it('stops on a conflict instead of starting over', async () => {
    const { service } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(
      answer(
        buildView({
          authorizedDestination: {
            ...DESTINATION,
            address: '0x2222222222222222222222222222222222222222',
          },
        }),
      ),
    );

    const snapshot = await service.startSession(ASSET);

    expect(snapshot.phase).toBe('failed');
    expect(snapshot.failReason).toBe('conflict');
    expect(mockClient.post).toHaveBeenCalledTimes(1);
  });

  it('starts over when the session key is gone', async () => {
    mockSecureItems.clear();
    const { service } = createService(buildAuthorizedSession());
    mockClient.post.mockResolvedValueOnce(answer(initView()));

    const snapshot = await service.startSession(ASSET);

    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post.mock.calls[0][0]).toMatch(/\/deposit\/sessions$/);
    expect(snapshot.localId).not.toBe(LOCAL_ID);
    expect(snapshot.phase).toBe('awaiting');
  });
});

describe('ServiceBinanceDeposit creates', () => {
  const pendingSession = (createdAt = Date.now()) => ({
    localId: LOCAL_ID,
    networkId: ASSET.networkId,
    cryptoCurrency: ASSET.cryptoCurrency,
    requiresAddressTag: false,
    status: 'LOCAL_PENDING_CREATE' as const,
    createFailed: true,
    createdAt,
    updatedAt: createdAt,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
  });

  it('refuses a start on a network the deposit is not offered on', async () => {
    const { service, getStored } = createService(undefined);

    for (const networkId of ['sui--mainnet', 'dot--polkadot', 'btc--0']) {
      await expect(
        service.startSession({
          networkId,
          cryptoCurrency: 'X',
          requiresAddressTag: false,
        }),
      ).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.InvalidState,
      });
    }

    expect(mockClient.post).not.toHaveBeenCalled();
    expect(getStored()).toBeUndefined();
  });

  it('runs a retry and a start one after another', async () => {
    const { service } = createService(pendingSession());
    let respond: (value: unknown) => void = () => undefined;
    mockClient.post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          respond = resolve;
        }),
    );

    const retried = service.retryCreate(LOCAL_ID);
    const started = service.startSession(ASSET);
    await flushAsync();
    expect(mockClient.post).toHaveBeenCalledTimes(1);

    respond(answer(initView()));
    const [afterRetry, afterStart] = await Promise.all([retried, started]);

    // The start picks up the session the retry created.
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(afterRetry.status).toBe(EBinanceDepositSessionStatus.INIT);
    expect(afterStart.localId).toBe(afterRetry.localId);
  });

  it('dates the session from the create that reached the server', async () => {
    const fortyMinutesAgo = Date.now() - 40 * 60 * 1000;
    const { service, getStored } = createService(
      pendingSession(fortyMinutesAgo),
    );
    mockClient.post.mockResolvedValueOnce(answer(initView()));

    await service.retryCreate(LOCAL_ID);

    expect(getStored()?.createdAt).toBeGreaterThan(Date.now() - 5000);
  });

  it('keeps only a checked link from an INIT view', async () => {
    const initSession = buildAuthorizedSession({
      status: EBinanceDepositSessionStatus.INIT,
      destination: undefined,
    });
    const stale = createService(initSession);
    mockClient.post.mockResolvedValueOnce(
      answer(
        initView({
          sessionId: SESSION_ID,
          status: EBinanceDepositSessionStatus.CREATING,
          link: 'https://evil.example/x',
        }),
      ),
    );
    await expect(stale.service.prepareOpenLink(LOCAL_ID)).rejects.toMatchObject(
      { code: EBinanceDepositLocalErrorCode.InvalidState },
    );

    const fresh = createService(initSession);
    mockClient.post.mockResolvedValueOnce(
      answer(initView({ sessionId: SESSION_ID })),
    );
    await expect(fresh.service.prepareOpenLink(LOCAL_ID)).resolves.toEqual({
      link: 'https://app.binance.com/deposit?x=1',
    });
  });

  it('fails a list fetch without a toast', async () => {
    const { service } = createService(undefined, {
      getBinanceSupportedAssets: jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('forbidden'), { autoToast: true }),
        ),
    });

    await expect(
      service.getDepositAsset({
        networkId: ASSET.networkId,
        symbol: 'ETH',
        isNative: true,
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.RequestFailed,
      autoToast: false,
    });
  });
});

describe('ServiceBinanceDeposit returns', () => {
  const RETURN_NONCE = 'n'.repeat(43);
  const awaitingSession = (
    patch: Partial<IBinanceDepositLocalSession> = {},
  ): IBinanceDepositLocalSession =>
    buildAuthorizedSession({
      status: EBinanceDepositSessionStatus.INIT,
      destination: undefined,
      linkOpenedAt: Date.now(),
      ...patch,
    });
  const unboundView = () =>
    buildView({
      status: EBinanceDepositSessionStatus.AUTHORIZED_UNBOUND,
      authorizedDestination: undefined,
      bindDeadline: Date.now() + 10 * 60 * 1000,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
  });

  it('keeps the session after a stale return, and binds the return that belongs to it', async () => {
    const { service, getStored } = createService(awaitingSession());
    mockClient.post
      // The nonce of an older return is refused...
      .mockResolvedValueOnce(refuse(EBinanceDepositErrorCode.BindProofInvalid))
      // ...while the session itself still waits for its own return.
      .mockResolvedValueOnce(answer(unboundView()))
      .mockResolvedValueOnce(answer(buildView()));

    await service.handleDepositReturn({ returnNonce: 'o'.repeat(43) });
    await flushAsync();

    expect(mockClient.post.mock.calls[0][0]).toContain('/bind');
    expect(mockClient.post.mock.calls[1][0]).toContain('/query');
    expect(getStored()?.failReason).toBeUndefined();
    expect(getStored()?.status).toBe(
      EBinanceDepositSessionStatus.AUTHORIZED_UNBOUND,
    );
    expect(mockSecureItems.get(SESSION_KEY_STORAGE_KEY)).toBe(SESSION_KEY);

    const taken = await service.handleDepositReturn({
      returnNonce: RETURN_NONCE,
    });
    await flushAsync();

    expect(taken).toEqual({
      networkId: ASSET.networkId,
      cryptoCurrency: ASSET.cryptoCurrency,
    });
    expect(mockClient.post.mock.calls[2][0]).toContain('/bind');
    expect(mockClient.post.mock.calls[2][1]).toMatchObject({
      sessionKey: SESSION_KEY,
      returnNonce: RETURN_NONCE,
    });
    expect(getStored()?.destination).toEqual(DESTINATION);
    expect(getStored()?.failReason).toBeUndefined();
  });

  it('closes the session when the server says it ended', async () => {
    const { service, getStored } = createService(awaitingSession());
    mockClient.post
      .mockResolvedValueOnce(refuse(EBinanceDepositErrorCode.BindProofInvalid))
      .mockResolvedValueOnce(
        answer(
          buildView({
            status: EBinanceDepositSessionStatus.EXPIRED,
            authorizedDestination: undefined,
          }),
        ),
      );

    await service.handleDepositReturn({ returnNonce: RETURN_NONCE });
    await flushAsync();

    expect(getStored()?.failReason).toBe('expired');
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
    expect(mockClient.post).toHaveBeenCalledTimes(2);
  });

  it('keeps the session when the status could not be asked after a refused nonce', async () => {
    const { service, getStored } = createService(awaitingSession());
    mockClient.post
      .mockResolvedValueOnce(refuse(EBinanceDepositErrorCode.BindProofInvalid))
      .mockRejectedValueOnce(new Error('offline'));

    await service.handleDepositReturn({ returnNonce: RETURN_NONCE });
    await flushAsync();

    expect(getStored()?.failReason).toBeUndefined();
    expect(mockSecureItems.get(SESSION_KEY_STORAGE_KEY)).toBe(SESSION_KEY);
    // The refused nonce is not sent again.
    expect(mockClient.post).toHaveBeenCalledTimes(2);
  });
});

describe('ServiceBinanceDeposit.reportDeposit', () => {
  const TXID = `0x${'1'.repeat(64)}`;
  const SPEED_UP_TXID = `0x${'2'.repeat(64)}`;
  const CANCEL_TXID = `0x${'3'.repeat(64)}`;
  const historyId = (txid: string) =>
    accountUtils.buildLocalHistoryId({
      networkId: ASSET.networkId,
      accountAddress: SENDER,
      txid,
    });
  const row = (
    txid: string,
    patch: {
      status?: string;
      replacedNextId?: string;
      replacedType?: string;
      to?: string;
      actions?: unknown[];
    } = {},
  ) => ({
    id: historyId(txid),
    replacedNextId: patch.replacedNextId,
    replacedType: patch.replacedType,
    decodedTx: {
      txid,
      status: patch.status ?? 'Pending',
      actions: patch.actions ?? [
        transferAction({ to: patch.to ?? ADDRESS, amount: '1' }),
      ],
    },
  });
  // Local history as the confirm page and the speed-up flow left it.
  const historyOf = (rows: ReturnType<typeof row>[]) =>
    jest.fn(async ({ historyId: id }: { historyId: string }) =>
      rows.find((item) => item.id === id),
    );
  // The chain's answer about each hash.
  const chainSays = (statusByTxid: Record<string, '0' | '1' | '2'>) =>
    jest.fn(async ({ txid }: { txid: string }) =>
      statusByTxid[txid] ? { data: { status: statusByTxid[txid] } } : null,
    );
  const report = (service: ServiceBinanceDeposit) =>
    service.reportDeposit({
      localId: LOCAL_ID,
      txid: TXID,
      senderAddress: SENDER,
      accountId: ACCOUNT_ID,
    });
  const reportCalls = (): [string, Record<string, string>][] =>
    (mockClient.post.mock.calls as [string, Record<string, string>][]).filter(
      ([path]) => path.endsWith('/report'),
    );

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    mockClient.post.mockResolvedValue(answer({}));
  });

  it('reports the broadcast hash at once where a transaction cannot be replaced', async () => {
    const fetchHistoryTxDetails = chainSays({});
    const { service, getStored } = createService(buildAuthorizedSession(), {
      fetchHistoryTxDetails,
    });

    await report(service);
    await flushAsync();

    expect(reportCalls()).toHaveLength(1);
    expect(reportCalls()[0][1]).toEqual({
      sessionKey: SESSION_KEY,
      txHash: TXID,
      senderAddress: SENDER,
    });
    expect(fetchHistoryTxDetails).not.toHaveBeenCalled();
    expect(getStored()).toBeUndefined();
  });

  it('waits for the transfer to confirm where it can still be replaced', async () => {
    const fetchHistoryTxDetails = jest
      .fn<Promise<unknown>, [{ txid: string }]>()
      .mockResolvedValueOnce({ data: { status: '2' } })
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ data: { status: '1' } });
    const { service, getStored } = createService(buildAuthorizedSession(), {
      replaceTxEnabled: true,
      getLocalHistoryTxById: historyOf([row(TXID)]),
      fetchHistoryTxDetails,
    });

    await report(service);
    await flushAsync();

    expect(fetchHistoryTxDetails).toHaveBeenCalledTimes(3);
    expect(fetchHistoryTxDetails).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: ASSET.networkId,
      txid: TXID,
    });
    expect(reportCalls()).toHaveLength(1);
    expect(reportCalls()[0][1]).toMatchObject({ txHash: TXID });
    expect(getStored()).toBeUndefined();
  });

  it('reports the hash of the speed-up that confirmed, not the first broadcast', async () => {
    const { service, getStored } = createService(buildAuthorizedSession(), {
      replaceTxEnabled: true,
      getLocalHistoryTxById: historyOf([
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(SPEED_UP_TXID),
        }),
        row(SPEED_UP_TXID, { replacedType: 'SpeedUp' }),
      ]),
      fetchHistoryTxDetails: chainSays({ [SPEED_UP_TXID]: '1' }),
    });

    await report(service);
    await flushAsync();

    expect(reportCalls()).toHaveLength(1);
    expect(reportCalls()[0][1]).toEqual({
      sessionKey: SESSION_KEY,
      txHash: SPEED_UP_TXID,
      senderAddress: SENDER,
    });
    expect(getStored()).toBeUndefined();
  });

  it('reports the first broadcast when it lands although a speed-up was sent', async () => {
    const { service } = createService(buildAuthorizedSession(), {
      replaceTxEnabled: true,
      getLocalHistoryTxById: historyOf([
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(SPEED_UP_TXID),
        }),
        row(SPEED_UP_TXID, { replacedType: 'SpeedUp' }),
      ]),
      fetchHistoryTxDetails: chainSays({ [TXID]: '1' }),
    });

    await report(service);
    await flushAsync();

    expect(reportCalls()).toHaveLength(1);
    expect(reportCalls()[0][1]).toMatchObject({ txHash: TXID });
  });

  it('takes a confirmation local history already recorded', async () => {
    const fetchHistoryTxDetails = chainSays({});
    const { service } = createService(buildAuthorizedSession(), {
      replaceTxEnabled: true,
      getLocalHistoryTxById: historyOf([
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(SPEED_UP_TXID),
        }),
        row(SPEED_UP_TXID, { status: 'Confirmed', replacedType: 'SpeedUp' }),
      ]),
      fetchHistoryTxDetails,
    });

    await report(service);
    await flushAsync();

    expect(reportCalls()[0][1]).toMatchObject({ txHash: SPEED_UP_TXID });
    // Only the hash still open was asked about.
    expect(fetchHistoryTxDetails).toHaveBeenCalledTimes(1);
    expect(fetchHistoryTxDetails.mock.calls[0][0]).toMatchObject({
      txid: TXID,
    });
  });

  it.each([
    [
      'a cancel confirmed',
      [
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(CANCEL_TXID),
        }),
        row(CANCEL_TXID, { replacedType: 'Cancel' }),
      ],
      { [CANCEL_TXID]: '1' as const },
    ],
    [
      'the replacement pays another recipient',
      [
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(SPEED_UP_TXID),
        }),
        row(SPEED_UP_TXID, {
          replacedType: 'SpeedUp',
          to: '0x2222222222222222222222222222222222222222',
        }),
      ],
      { [SPEED_UP_TXID]: '1' as const },
    ],
    [
      'the replacement is not a transfer',
      [
        row(TXID, {
          status: 'Dropped',
          replacedNextId: historyId(SPEED_UP_TXID),
        }),
        row(SPEED_UP_TXID, {
          replacedType: 'SpeedUp',
          actions: [{ type: 'UNKNOWN' }],
        }),
      ],
      { [SPEED_UP_TXID]: '1' as const },
    ],
    ['the transfer failed on chain', [row(TXID)], { [TXID]: '0' as const }],
  ])('reports nothing when %s', async (_name, rows, statusByTxid) => {
    const { service, getStored } = createService(buildAuthorizedSession(), {
      replaceTxEnabled: true,
      getLocalHistoryTxById: historyOf(rows),
      fetchHistoryTxDetails: chainSays(statusByTxid),
    });

    await report(service);
    await flushAsync();

    expect(reportCalls()).toHaveLength(0);
    // The deposit is over either way.
    expect(getStored()).toBeUndefined();
  });

  it('reports with the key it took at the broadcast after a new deposit replaced the session', async () => {
    let confirm: (value: unknown) => void = () => undefined;
    const fetchHistoryTxDetails = jest.fn(
      (_params: { txid: string }) =>
        new Promise<unknown>((resolve) => {
          confirm = resolve;
        }),
    );
    const { service, getStored } = createService(
      buildAuthorizedSession({ destinationSeenAt: Date.now() }),
      {
        replaceTxEnabled: true,
        getLocalHistoryTxById: historyOf([row(TXID)]),
        fetchHistoryTxDetails,
      },
    );
    mockClient.post.mockResolvedValueOnce(answer(initView()));

    await report(service);
    await flushAsync();
    const next = await service.startSession(ASSET);
    expect(next.localId).not.toBe(LOCAL_ID);

    confirm({ data: { status: '1' } });
    await flushAsync();

    expect(reportCalls()).toHaveLength(1);
    expect(reportCalls()[0][0]).toContain(`/deposit/sessions/${SESSION_ID}/`);
    expect(reportCalls()[0][1]).toMatchObject({
      sessionKey: SESSION_KEY,
      txHash: TXID,
    });
    // The new deposit's session is left alone.
    expect(getStored()?.localId).toBe(next.localId);
  });
});

describe('ServiceBinanceDeposit.assertSigningPayload', () => {
  const XRP_ADDRESS = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
  const XRP_DESTINATION: IBinanceDepositAuthorizedDestination = {
    networkId: 'xrp--0',
    binanceNetwork: 'XRP',
    cryptoCurrency: 'XRP',
    address: XRP_ADDRESS,
    addressTag: '123456',
    authorizedAt: 1,
  };
  const payload = (patch: Record<string, unknown> = {}) =>
    ({
      uuid: TX_UUID,
      encodedTx: {
        Destination: XRP_ADDRESS,
        DestinationTag: 123_456,
        Amount: '20000000',
        ...patch,
      },
    }) as never;
  // The decode follows the payload it is given, as a vault's does.
  const decodeXrp = jest.fn(
    async (params: unknown): Promise<{ actions: unknown[] }> => {
      const { encodedTx } = (
        params as { unsignedTx: { encodedTx: Record<string, string> } }
      ).unsignedTx;
      return {
        actions: [
          transferAction({
            to: encodedTx.Destination,
            amount: String(Number(encodedTx.Amount) / 1_000_000),
          }),
        ],
      };
    },
  );
  // A service whose check before signing passed for `payload()`.
  const checkedService = async () => {
    const created = createService(
      buildAuthorizedSession({
        networkId: 'xrp--0',
        cryptoCurrency: 'XRP',
        requiresAddressTag: true,
        destination: XRP_DESTINATION,
      }),
      { buildDecodedTx: decodeXrp },
    );
    await created.service.verifyBeforeSign({
      localId: LOCAL_ID,
      toAddress: XRP_ADDRESS,
      memo: '123456',
      accountId: ACCOUNT_ID,
      unsignedTx: payload(),
      isPreSign: true,
    });
    return created;
  };
  const sign = (service: ServiceBinanceDeposit, unsignedTx: unknown) =>
    service.assertSigningPayload({
      networkId: 'xrp--0',
      accountId: ACCOUNT_ID,
      unsignedTx: unsignedTx as never,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockVerifyUnsignedTxDigest.mockResolvedValue(true);
    mockSecureItems.clear();
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    mockClient.post.mockResolvedValue(
      answer(
        buildView({
          networkId: 'xrp--0',
          cryptoCurrency: 'XRP',
          authorizedDestination: XRP_DESTINATION,
        }),
      ),
    );
  });

  it('lets the payload that passed the check go to the signer', async () => {
    const { service } = await checkedService();

    await expect(sign(service, payload())).resolves.toBeUndefined();
    // Fields a refresh may re-stamp are not part of the transfer.
    await expect(
      sign(service, payload({ LastLedgerSequence: 99 })),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['another tag', { DestinationTag: 123_457 }],
    ['no tag', { DestinationTag: undefined }],
    ['another recipient', { Destination: 'rAnotherRecipientAddress' }],
    ['another amount', { Amount: '19000000' }],
  ])(
    'refuses a payload that reached the signer with %s',
    async (_name, patch) => {
      const { service } = await checkedService();

      await expect(sign(service, payload(patch))).rejects.toMatchObject({
        code: EBinanceDepositLocalErrorCode.VerifyFailed,
      });
    },
  );

  it('refuses the payload when its digest no longer covers its fields', async () => {
    const { service } = await checkedService();
    mockVerifyUnsignedTxDigest.mockResolvedValue(false);

    await expect(sign(service, payload())).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
  });

  it('refuses the payload once the session no longer holds its address', async () => {
    const { service } = await checkedService();
    await service.discardSession(LOCAL_ID);

    await expect(sign(service, payload())).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
  });

  it('refuses the payload for another account or network than the one checked', async () => {
    const { service } = await checkedService();

    await expect(
      service.assertSigningPayload({
        networkId: 'xrp--0',
        accountId: 'hd-2--0',
        unsignedTx: payload(),
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
  });

  it('leaves every other transaction alone', async () => {
    const { service } = await checkedService();
    decodeXrp.mockClear();

    // Another transaction of the same account, and one without a uuid.
    await expect(
      sign(service, {
        uuid: 'another-tx',
        encodedTx: { Destination: 'rSomeoneElse', Amount: '1' },
      }),
    ).resolves.toBeUndefined();
    await expect(
      sign(service, { encodedTx: { Destination: 'rSomeoneElse' } }),
    ).resolves.toBeUndefined();
    // And any transaction when no deposit was checked.
    const idle = createService(undefined, { buildDecodedTx: decodeXrp });
    await expect(sign(idle.service, payload())).resolves.toBeUndefined();

    expect(decodeXrp).not.toHaveBeenCalled();
  });

  it('does not sign a transaction whose latest check did not pass', async () => {
    const { service } = await checkedService();
    mockClient.post.mockRejectedValue(new Error('offline'));

    // Checked again, and this time not passed: the earlier pass no longer
    // stands for the transaction.
    await expect(
      service.verifyBeforeSign({
        localId: LOCAL_ID,
        toAddress: XRP_ADDRESS,
        memo: '123456',
        accountId: ACCOUNT_ID,
        unsignedTx: payload(),
        isPreSign: true,
      }),
    ).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyUnavailable,
    });

    await expect(sign(service, payload())).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.VerifyFailed,
    });
    // Another transaction is still none of this check's business.
    await expect(
      sign(service, { uuid: 'another-tx', encodedTx: {} }),
    ).resolves.toBeUndefined();
  });
});

describe('ServiceBinanceDeposit.eraseForReset', () => {
  const KEY_INDEX_STORAGE_KEY = 'onekey_bcd_sk_index';
  const indexOf = () =>
    JSON.parse(mockSecureItems.get(KEY_INDEX_STORAGE_KEY) ?? '[]') as string[];
  const sessionKeyNames = () =>
    [...mockSecureItems.keys()].filter((key) =>
      key.startsWith('onekey_bcd_sk.'),
    );

  beforeEach(() => {
    jest.clearAllMocks();
    mockClient.post.mockReset();
    mockSecureItems.clear();
    mockStuckKeys.clear();
    mockUnreadableKeys.clear();
    mockNullReadKeys.clear();
    mockSecureStorageState.isPersistenceAvailable = true;
    mockSecureStorageState.isOperational = false;
    mockSecureStorageState.hasPrefixRemoval = false;
    mockSecureStorageState.prefixRemovalFails = false;
    jest.replaceProperty(platformEnv, 'isNative', true);
  });

  afterEach(() => {
    resetUtils.endResetting();
    jest.restoreAllMocks();
  });

  it.each([true, false])(
    'finishes while app storage refuses writes for the reset (native: %p)',
    async (isNative) => {
      jest.replaceProperty(platformEnv, 'isNative', isNative);
      // The real entity over app storage, as App Reset runs it.
      const binanceDepositDb = new SimpleDbEntityBinanceDeposit();
      await binanceDepositDb.setSession(buildAuthorizedSession());
      mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
      const { service } = createService(undefined, { binanceDepositDb });
      resetUtils.startResetting();

      // A write would be refused: the guard is on.
      await expect(
        binanceDepositDb.setSession(buildAuthorizedSession()),
      ).rejects.toThrow('Cannot perform operation while resetting');

      await expect(service.eraseForReset()).resolves.toBeUndefined();
      await expect(binanceDepositDb.getSession()).resolves.toBeUndefined();
      if (isNative) {
        expect(mockSecureItems.size).toBe(0);
      }

      // And again with nothing left, as on a device that never used the
      // deposit, or on a retry.
      await expect(service.eraseForReset()).resolves.toBeUndefined();
    },
  );

  it('stores no key once a reset is running', async () => {
    const { service, getStored } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));
    resetUtils.startResetting();

    await expect(service.startSession(ASSET)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.StorageUnavailable,
    });

    expect(mockSecureItems.size).toBe(0);
    expect(getStored()).toBeUndefined();
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it('fails the reset when the index cannot be read, and still erases the key it knows', async () => {
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    mockSecureItems.set('onekey_bcd_sk.older', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['older']));
    const { service } = createService(buildAuthorizedSession());
    mockUnreadableKeys.add(KEY_INDEX_STORAGE_KEY);

    // What the index names is not known: the reset may not pass.
    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.has(SESSION_KEY_STORAGE_KEY)).toBe(false);
    // The index is left as it was, not overwritten with less.
    expect(indexOf()).toEqual(['older']);

    mockUnreadableKeys.clear();
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('does not take an index Android cannot read right now for an empty one', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    // The index is the only reference to this key: its session never got
    // saved.
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockNullReadKeys.add(KEY_INDEX_STORAGE_KEY);
    const { service } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));

    // The reset does not pass, and the index is neither removed nor
    // overwritten.
    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    // A new deposit does not replace it either.
    await expect(service.startSession(ASSET)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.StorageUnavailable,
    });
    expect(mockSecureItems.get(KEY_INDEX_STORAGE_KEY)).toBe(
      JSON.stringify(['orphan']),
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(true);

    // Readable again: the retry erases the key the index names.
    mockNullReadKeys.clear();
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('keeps an index Android cannot decrypt while the Keystore works, and erases its keys by name on reset', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    // The index is the only reference to this key, and reads as null on
    // every read although the Keystore check passes: its alias is out for
    // now, or a phone transfer copied the item without its Keystore key.
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockNullReadKeys.add(KEY_INDEX_STORAGE_KEY);
    mockSecureStorageState.isOperational = true;
    mockSecureStorageState.hasPrefixRemoval = true;
    const { service } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));

    // A new deposit neither drops the index nor writes over it.
    await expect(service.startSession(ASSET)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.StorageUnavailable,
    });
    expect(mockSecureItems.get(KEY_INDEX_STORAGE_KEY)).toBe(
      JSON.stringify(['orphan']),
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(true);

    // The reset reaches the key without the index, and passes.
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);

    // And a deposit can start on this device again.
    mockNullReadKeys.clear();
    const snapshot = await service.startSession(ASSET);
    expect(indexOf()).toEqual([snapshot.localId]);
  });

  it('keeps the index Android cannot decrypt when the keys could not be erased by name', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockNullReadKeys.add(KEY_INDEX_STORAGE_KEY);
    mockSecureStorageState.isOperational = true;
    mockSecureStorageState.hasPrefixRemoval = true;
    mockSecureStorageState.prefixRemovalFails = true;
    const { service } = createService(undefined);

    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.get(KEY_INDEX_STORAGE_KEY)).toBe(
      JSON.stringify(['orphan']),
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(true);

    mockSecureStorageState.prefixRemovalFails = false;
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('keeps the index when its removal fails after the keys are gone, and passes on the retry', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockStuckKeys.add(KEY_INDEX_STORAGE_KEY);
    mockSecureStorageState.hasPrefixRemoval = true;
    const { service } = createService(undefined);

    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(false);
    expect(mockSecureItems.has(KEY_INDEX_STORAGE_KEY)).toBe(true);

    mockStuckKeys.clear();
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('fails the reset over an index Android cannot decrypt where the native build cannot erase by name', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockNullReadKeys.add(KEY_INDEX_STORAGE_KEY);
    mockSecureStorageState.isOperational = true;
    const { service } = createService(undefined);

    // The index is the only way to the key here, and is not dropped.
    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.get(KEY_INDEX_STORAGE_KEY)).toBe(
      JSON.stringify(['orphan']),
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(true);
  });

  it('erases by name on Android only', async () => {
    // Elsewhere the index leads to the keys, even if the store could do it.
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    mockUnreadableKeys.add(KEY_INDEX_STORAGE_KEY);
    mockSecureStorageState.hasPrefixRemoval = true;
    const { service } = createService(undefined);

    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(true);
  });

  it('reads the index again once the Android Keystore is ready', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    mockSecureItems.set('onekey_bcd_sk.orphan', SESSION_KEY);
    mockSecureItems.set(KEY_INDEX_STORAGE_KEY, JSON.stringify(['orphan']));
    const { service } = createService(undefined);
    // Null on the first read only: the Keystore was warming up.
    const get = mockSecureItems.get.bind(mockSecureItems);
    let reads = 0;
    jest.spyOn(mockSecureItems, 'get').mockImplementation((key: string) => {
      if (key === KEY_INDEX_STORAGE_KEY) {
        reads += 1;
        return reads === 1 ? undefined : get(key);
      }
      return get(key);
    });
    mockSecureStorageState.isOperational = true;

    await expect(service.eraseForReset()).resolves.toBeUndefined();

    expect(mockSecureItems.has('onekey_bcd_sk.orphan')).toBe(false);
    expect(mockSecureItems.has(KEY_INDEX_STORAGE_KEY)).toBe(false);
  });

  it('takes an index Android confirms absent for an empty one', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    const { service } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));

    await expect(service.eraseForReset()).resolves.toBeUndefined();
    const snapshot = await service.startSession(ASSET);

    expect(indexOf()).toEqual([snapshot.localId]);
  });

  it('passes the reset where secure storage is out of reach in Travel Mode', async () => {
    jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    mockSecureStorageState.isPersistenceAvailable = false;
    mockNullReadKeys.add(KEY_INDEX_STORAGE_KEY);
    const { service } = createService(undefined);

    await expect(service.eraseForReset()).resolves.toBeUndefined();
  });

  it('remembers a key it could not erase nor name for the retry in this process', async () => {
    // A key from before the index existed, and an index that takes no write.
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    mockStuckKeys.add(SESSION_KEY_STORAGE_KEY);
    const { service } = createService(buildAuthorizedSession());
    const set = mockSecureItems.set.bind(mockSecureItems);
    const setSpy = jest
      .spyOn(mockSecureItems, 'set')
      .mockImplementation((key: string, value: string) =>
        key === KEY_INDEX_STORAGE_KEY ? mockSecureItems : set(key, value),
      );

    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );
    expect(mockSecureItems.has(KEY_INDEX_STORAGE_KEY)).toBe(false);

    // The session is gone with app storage; the retry still finds the key.
    setSpy.mockRestore();
    mockStuckKeys.clear();
    await expect(service.eraseForReset()).resolves.toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('names a session key in secure storage before it stores the key', async () => {
    const { service, getStored } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));

    const snapshot = await service.startSession(ASSET);

    expect(indexOf()).toEqual([snapshot.localId]);
    expect(sessionKeyNames()).toEqual([`onekey_bcd_sk.${snapshot.localId}`]);

    // A key that is erased leaves the index with it.
    await service.discardSession(snapshot.localId);
    expect(getStored()).toBeUndefined();
    expect(sessionKeyNames()).toEqual([]);
    expect(mockSecureItems.has(KEY_INDEX_STORAGE_KEY)).toBe(false);
  });

  it('erases the key of the current session and drops the session', async () => {
    const { service, getStored } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));
    await service.startSession(ASSET);

    await expect(service.eraseForReset()).resolves.toBeUndefined();

    expect(getStored()).toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('erases a key stored before the index existed', async () => {
    // Found through the session alone.
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    const { service, getStored } = createService(buildAuthorizedSession());

    await service.eraseForReset();

    expect(getStored()).toBeUndefined();
    expect(mockSecureItems.size).toBe(0);
  });

  it('fails the reset while a key is left, and erases it on the retry', async () => {
    const { service, getStored } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));
    const { localId } = await service.startSession(ASSET);
    const keyName = `onekey_bcd_sk.${localId}`;
    mockStuckKeys.add(keyName);

    await expect(service.eraseForReset()).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );

    // The session is gone, as app storage will be; the key is still named.
    expect(getStored()).toBeUndefined();
    expect(mockSecureItems.has(keyName)).toBe(true);
    expect(indexOf()).toEqual([localId]);

    // Reset App again: nothing but the index leads to the key now.
    mockStuckKeys.clear();
    await expect(service.eraseForReset()).resolves.toBeUndefined();

    expect(mockSecureItems.size).toBe(0);
  });

  it('keeps the name of a key whose erasure failed outside a reset', async () => {
    const { service } = createService(undefined);
    mockClient.post.mockResolvedValue(answer(initView()));
    const { localId } = await service.startSession(ASSET);
    const keyName = `onekey_bcd_sk.${localId}`;
    mockStuckKeys.add(keyName);

    // The session ends; its key could not be erased with it.
    await service.discardSession(localId);
    expect(mockSecureItems.has(keyName)).toBe(true);
    expect(indexOf()).toEqual([localId]);

    // A later session adds its own name next to it.
    const next = await service.startSession(ASSET);
    expect(indexOf()).toEqual([localId, next.localId]);

    mockStuckKeys.clear();
    await service.eraseForReset();
    expect(mockSecureItems.size).toBe(0);
  });

  it('stores no key it could not name', async () => {
    const { service, getStored } = createService(undefined);
    // The index cannot be written: nothing would lead a reset to the key.
    const set = mockSecureItems.set.bind(mockSecureItems);
    jest
      .spyOn(mockSecureItems, 'set')
      .mockImplementation((key: string, value: string) =>
        key === KEY_INDEX_STORAGE_KEY ? mockSecureItems : set(key, value),
      );

    await expect(service.startSession(ASSET)).rejects.toMatchObject({
      code: EBinanceDepositLocalErrorCode.StorageUnavailable,
    });

    expect(sessionKeyNames()).toEqual([]);
    expect(getStored()).toBeUndefined();
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it('only drops the session where no key is ever stored', async () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockStuckKeys.add(SESSION_KEY_STORAGE_KEY);
    mockSecureItems.set(SESSION_KEY_STORAGE_KEY, SESSION_KEY);
    const { service, getStored } = createService(buildAuthorizedSession());

    await expect(service.eraseForReset()).resolves.toBeUndefined();

    expect(getStored()).toBeUndefined();
  });
});
