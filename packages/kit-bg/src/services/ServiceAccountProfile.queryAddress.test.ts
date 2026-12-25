/*
yarn jest packages/kit-bg/src/services/ServiceAccountProfile.queryAddress.test.ts

Latency guard for the recipient AddressInput:

`queryAddress` used to run `/wallet/v1/account/validate-address` and
`/wallet/v1/account/badges` strictly one after the other, so the input spinner
lasted the sum of both round trips (~1.1 s observed). Once the local validator
accepts the input, the badges request no longer depends on the server
validation result, so it is started speculatively and awaited later. These
tests pin that ordering and the cases where speculation must NOT fire.
*/

// --- mocks MUST be defined before the import of ServiceAccountProfile below ---

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {},
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { formatMessage: (m: { id: string }) => m.id } },
}));

jest.mock('@onekeyhq/shared/src/request/utils', () => ({
  parseRPCResponse: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/errors', () => ({
  OneKeyLocalError: Error,
}));

jest.mock('@onekeyhq/shared/src/utils/cexDepositSupportUtils', () => ({
  mergeCexSupportedInfo: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/promiseUtils', () => ({
  promiseAllSettledEnhanced: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isAllNetwork: ({ networkId }: { networkId: string }) =>
      networkId === 'onekeyall--0',
    isEvmNetwork: ({ networkId }: { networkId: string }) =>
      networkId.startsWith('evm--'),
    isBTCNetwork: () => false,
    isLightningNetworkByNetworkId: (networkId: string) =>
      networkId === 'lightning--0',
  },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    isOwnAccount: () => false,
    isWatchingAccount: () => false,
    isOthersAccount: () => false,
    isSimilarAddress: () => false,
  },
}));

jest.mock('../vaults/localWallet/isLocalWalletNetwork', () => ({
  isLocalWalletNetwork: async ({ networkId }: { networkId: string }) =>
    networkId === 'zec--0',
  isAddressWithheldFromBackend: async () => false,
}));
const mockGetChainOnlyVault = jest.fn<Promise<unknown>, [unknown]>();
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getChainOnlyVault: (params: unknown) => mockGetChainOnlyVault(params),
  },
}));

jest.mock('../vaults/impls/btc/sdkBtc/findAddressUtils', () => ({
  mergeClaimedUtxos: jest.fn(),
}));

jest.mock('../states/jotai/atoms', () => ({
  activeAccountValueAtom: { get: jest.fn(), set: jest.fn() },
  currencyPersistAtom: { get: jest.fn() },
}));

jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {},
}));

/* eslint-disable import/first, import/order */
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAddressInteractionStatus,
  EServerInteractedStatus,
} from '@onekeyhq/shared/types/address';
import type { IServerAccountBadgeResp } from '@onekeyhq/shared/types/address';

import { RECENT_RECIPIENTS_BUCKET_CAP } from '../dbs/simple/entity/SimpleDbEntityRecentRecipients';

import ServiceAccountProfile from './ServiceAccountProfile';

/* eslint-enable import/first, import/order */

const NETWORK_ID = 'evm--1';
const ACCOUNT_ID = "hd-1--m/44'/60'/0'/0/0";
const SENDER = '0x1111111111111111111111111111111111111111';
const RECIPIENT = '0xF501EECfc96Aa9f9393BbEDf4f324bf33d4ABafa';

const VALIDATE_PATH = '/wallet/v1/account/validate-address';
const BADGES_PATH = '/wallet/v1/account/badges';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Let every already-queued microtask (and the ones they queue) settle.
async function flushMicrotasks() {
  for (let i = 0; i < 20; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

// Node only emits `unhandledRejection` after the microtask queue drains and
// control returns to the event loop, so assertions on it need a macrotask
// boundary, not just microtask flushes.
async function flushMacrotask() {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function makeService({
  localValid = true,
  badgesResp = {
    interacted: EServerInteractedStatus.TRUE,
    badges: [{ type: 'success', label: 'ok' }],
  },
  getAccount,
}: {
  localValid?: boolean;
  badgesResp?: Partial<IServerAccountBadgeResp>;
  getAccount?: jest.Mock;
} = {}) {
  const validate = deferred<'valid' | 'invalid'>();
  const clientGet = jest.fn(async (path: string) => {
    if (path === BADGES_PATH) {
      return { data: { data: badgesResp } };
    }
    throw new OneKeyLocalError(`unexpected GET ${path}`);
  });

  const backgroundApi = {
    serviceValidator: {
      localValidateAddress: jest.fn(async () => ({
        isValid: localValid,
        displayAddress: localValid ? RECIPIENT : '',
        normalizedAddress: localValid ? RECIPIENT : '',
      })),
      // Stands in for the server round trip; the test decides when it settles.
      validateAddress: jest.fn(() => validate.promise),
    },
    serviceNetwork: {
      isCustomNetwork: jest.fn(async () => false),
    },
    serviceAccount: {
      getAccount:
        getAccount ??
        jest.fn(async () => ({ address: SENDER, id: ACCOUNT_ID })),
      safeGetAccountXpubsForAllDeriveTypes: jest.fn(async () => []),
      getAccountNameFromAddress: jest.fn(async () => []),
    },
    serviceAddressBook: {
      findItem: jest.fn(async () => undefined),
      getItemsByNetwork: jest.fn(async () => []),
    },
    serviceHistory: {
      fetchTransferRecipients: jest.fn(async () => ({ data: [] })),
      getAccountsLocalHistoryTxs: jest.fn(async () => []),
    },
    serviceSignatureConfirm: {
      getRecentRecipients: jest.fn(
        async (): Promise<{ address: string; updatedAt: number }[]> => [],
      ),
    },
    serviceSetting: {
      getIsEnableTransferAllowList: jest.fn(async () => false),
    },
  };

  const service = new ServiceAccountProfile({ backgroundApi } as any);
  (service as any).getClient = jest.fn(async () => ({ get: clientGet }));

  return { service, backgroundApi, clientGet, validate };
}

const baseArgs = {
  networkId: NETWORK_ID,
  address: RECIPIENT,
  accountId: ACCOUNT_ID,
  enableAddressBook: true,
  enableWalletName: true,
  enableAddressInteractionStatus: true,
  enableAddressContract: true,
};

it.each(['satoshi@example.com', 'lightning:lnurlp://example.com/pay'])(
  'rejects %s before address validation and badge requests',
  async (address) => {
    const { service, backgroundApi, clientGet } = makeService();
    await expect(
      service.queryAddress({
        ...baseArgs,
        networkId: 'lightning--0',
        address,
      }),
    ).resolves.toEqual({ input: address, validStatus: 'invalid' });
    expect(
      backgroundApi.serviceValidator.validateAddress,
    ).not.toHaveBeenCalled();
    expect(clientGet).not.toHaveBeenCalled();
  },
);

describe('ServiceAccountProfile.queryAddress request overlap', () => {
  it('starts combined validation while local normalization is still pending', async () => {
    const { service, backgroundApi, validate } = makeService();
    const normalization = deferred<{
      isValid: boolean;
      displayAddress: string;
      normalizedAddress: string;
    }>();
    backgroundApi.serviceValidator.localValidateAddress.mockImplementation(
      () => normalization.promise,
    );
    const pending = service.queryAddress({ ...baseArgs, networkId: 'zec--0' });
    await flushMicrotasks();
    expect(
      backgroundApi.serviceValidator.validateAddress,
    ).toHaveBeenCalledTimes(1);
    validate.resolve('valid');
    normalization.resolve({
      isValid: true,
      displayAddress: RECIPIENT,
      normalizedAddress: RECIPIENT,
    });
    await expect(pending).resolves.toMatchObject({ validStatus: 'valid' });
  });

  it.each([true, false])(
    'preserves receiver risk badges without disclosing the wallet in private lookups (speculative: %s)',
    async (localValid) => {
      const { service, clientGet, validate, backgroundApi } = makeService({
        localValid,
        badgesResp: { isScam: true, isContract: true },
      });
      const pending = service.queryAddress({
        ...baseArgs,
        networkId: 'starknet--mainnet',
        recipientOnlyBadges: true,
      });
      await flushMicrotasks();
      expect(clientGet).toHaveBeenCalledTimes(localValid ? 1 : 0);
      validate.resolve('valid');
      const result = await pending;
      expect(result.isScam).toBe(true);
      expect(result.isContract).toBe(true);
      expect(result.addressInteractionStatus).toBeUndefined();
      expect(clientGet).toHaveBeenCalledTimes(1);
      expect(clientGet).toHaveBeenCalledWith(BADGES_PATH, {
        params: expect.objectContaining({
          toAddress: RECIPIENT,
          fromAddress: undefined,
          xpub: undefined,
        }),
      });
      expect(backgroundApi.serviceAccount.getAccount).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceAccount.safeGetAccountXpubsForAllDeriveTypes,
      ).not.toHaveBeenCalled();
    },
  );

  it('keeps other chains validation after local address normalization', async () => {
    const { service, backgroundApi, validate } = makeService();
    const normalizedAddress = 'normalized-recipient';
    backgroundApi.serviceValidator.localValidateAddress.mockResolvedValue({
      isValid: true,
      displayAddress: normalizedAddress,
      normalizedAddress,
    });
    const pending = service.queryAddress(baseArgs);
    await flushMicrotasks();
    expect(backgroundApi.serviceValidator.validateAddress).toHaveBeenCalledWith(
      {
        networkId: NETWORK_ID,
        address: normalizedAddress,
      },
    );
    validate.resolve('valid');
    await expect(pending).resolves.toMatchObject({ validStatus: 'valid' });
  });

  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on('unhandledRejection', onUnhandled);
  });

  afterEach(() => {
    process.off('unhandledRejection', onUnhandled);
  });

  it('starts the badges request before server validation settles', async () => {
    const { service, backgroundApi, clientGet, validate } = makeService();

    const pending = service.queryAddress(baseArgs);
    await flushMicrotasks();

    // Server validation is still in flight...
    expect(
      backgroundApi.serviceValidator.validateAddress,
    ).toHaveBeenCalledTimes(1);
    // ...and the badges request must already be on the wire.
    expect(clientGet.mock.calls.map(([path]) => path)).toContain(BADGES_PATH);

    validate.resolve('valid');
    const result = await pending;

    expect(result.validStatus).toBe('valid');
    expect(result.addressBadges).toEqual([{ type: 'success', label: 'ok' }]);
    expect(result.addressInteractionStatus).toBe(
      EAddressInteractionStatus.INTERACTED,
    );
    // The speculative response is reused; no second badges round trip.
    expect(
      clientGet.mock.calls.filter(([path]) => path === BADGES_PATH),
    ).toHaveLength(1);
    expect(clientGet.mock.calls.map(([path]) => path)).not.toContain(
      VALIDATE_PATH,
    );
  });

  it('drops the speculative badges result when server validation rejects the address', async () => {
    const { service, clientGet, validate } = makeService();

    const pending = service.queryAddress(baseArgs);
    await flushMicrotasks();
    validate.resolve('invalid');
    const result = await pending;

    expect(result.validStatus).toBe('invalid');
    expect(result.addressBadges).toBeUndefined();
    expect(result.addressInteractionStatus).toBeUndefined();
    // Speculation is allowed to have fired; it just must not leak into result.
    expect(
      clientGet.mock.calls.filter(([path]) => path === BADGES_PATH).length,
    ).toBeLessThanOrEqual(1);
  });

  it('does not surface an unhandled rejection when the unused speculative request fails', async () => {
    const getAccount = jest.fn(async () => {
      throw new OneKeyLocalError('db unavailable');
    });
    const { service, validate } = makeService({ getAccount });

    const pending = service.queryAddress(baseArgs);
    await flushMicrotasks();
    validate.resolve('invalid');
    const result = await pending;
    // A rejection only becomes "unhandled" once Node reaches the event loop.
    await flushMacrotask();

    expect(result.validStatus).toBe('invalid');
    expect(unhandled).toHaveLength(0);
  });

  it('does not fire badges speculatively for input the local validator rejects', async () => {
    const { service, clientGet, validate } = makeService({ localValid: false });

    const pending = service.queryAddress(baseArgs);
    await flushMicrotasks();

    expect(clientGet).not.toHaveBeenCalled();

    validate.resolve('invalid');
    const result = await pending;
    expect(result.validStatus).toBe('invalid');
    expect(clientGet).not.toHaveBeenCalled();
  });

  it('does not fire badges when neither contract nor interaction checks are enabled', async () => {
    const { service, clientGet, validate } = makeService();

    const pending = service.queryAddress({
      ...baseArgs,
      enableAddressContract: false,
      enableAddressInteractionStatus: false,
    });
    await flushMicrotasks();
    validate.resolve('valid');
    await pending;

    expect(clientGet).not.toHaveBeenCalled();
  });
});

// The badges API answers UNKNOWN on chains the server does not index (OK-36177).
describe('ServiceAccountProfile.queryAddress interaction from local recipients', () => {
  async function queryStatus({
    networkId = 'xrp--0',
    interacted = EServerInteractedStatus.UNKNOWN,
    recipients = [RECIPIENT],
    recipientsError,
  }: {
    networkId?: string;
    interacted?: EServerInteractedStatus;
    recipients?: string[];
    recipientsError?: Error;
  } = {}) {
    const { service, backgroundApi } = makeService({
      badgesResp: { interacted },
    });
    const { getRecentRecipients } = backgroundApi.serviceSignatureConfirm;
    if (recipientsError) {
      getRecentRecipients.mockRejectedValue(recipientsError);
    } else {
      getRecentRecipients.mockResolvedValue(
        recipients.map((address) => ({ address, updatedAt: 1 })),
      );
    }
    const result = await service.queryAddress({
      ...baseArgs,
      networkId,
      skipValidateAddress: true,
    });
    return { status: result.addressInteractionStatus, getRecentRecipients };
  }

  it('reports an address paid from this device as interacted', async () => {
    const { status, getRecentRecipients } = await queryStatus();

    expect(status).toBe(EAddressInteractionStatus.INTERACTED);
    // Every stored recipient counts, not only the ones the Recent list shows.
    expect(getRecentRecipients).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      networkId: 'xrp--0',
      limit: RECENT_RECIPIENTS_BUCKET_CAP,
    });
  });

  it.each([
    ['was never paid', []],
    ['differs only in case', [RECIPIENT.toLowerCase()]],
  ])('stays unknown for an address that %s', async (_, recipients) => {
    const { status } = await queryStatus({ recipients });

    expect(status).toBe(EAddressInteractionStatus.UNKNOWN);
  });

  it('stays unknown when the local recipients cannot be read', async () => {
    const { status } = await queryStatus({
      recipientsError: new OneKeyLocalError('db unavailable'),
    });

    expect(status).toBe(EAddressInteractionStatus.UNKNOWN);
  });

  it.each([
    [
      'a first transfer on an indexed chain',
      'tron--0x2b6653dc',
      EServerInteractedStatus.FALSE,
      EAddressInteractionStatus.NOT_INTERACTED,
    ],
    [
      'a known recipient on an indexed chain',
      'tron--0x2b6653dc',
      EServerInteractedStatus.TRUE,
      EAddressInteractionStatus.INTERACTED,
    ],
    [
      'EVM, which has its own fallback',
      'evm--1',
      EServerInteractedStatus.UNKNOWN,
      EAddressInteractionStatus.UNKNOWN,
    ],
    [
      'Lightning, which has no address book',
      'lightning--0',
      EServerInteractedStatus.UNKNOWN,
      EAddressInteractionStatus.UNKNOWN,
    ],
  ])(
    'keeps the current answer for %s',
    async (_, networkId, interacted, expected) => {
      const { status, getRecentRecipients } = await queryStatus({
        networkId,
        interacted,
      });

      expect(status).toBe(expected);
      expect(getRecentRecipients).not.toHaveBeenCalled();
    },
  );
});

// History reads back a private payment as the receiver it paid, not the address saved in the book.
describe('ServiceAccountProfile.queryAddress address book on a privacy chain', () => {
  const saved = {
    id: 'alice',
    name: 'Alice',
    address: 'u1-saved-full',
    networkId: 'zec--0',
  };

  it.each([
    ['names an entry holding the paid receiver', true, 'Alice'],
    ['leaves another recipient unnamed', false, undefined],
  ])('%s', async (_, sameRecipient, name) => {
    // A rejecting local check leaves the input as it is.
    const { service, backgroundApi } = makeService({ localValid: false });
    backgroundApi.serviceAddressBook.getItemsByNetwork.mockImplementation(
      async () => [saved] as never[],
    );
    mockGetChainOnlyVault.mockResolvedValue({
      getLocalWalletCapability: () => ({
        isSameRecipient: (a: string, b: string) =>
          sameRecipient && a === saved.address && b === 'u1-paid-receiver',
      }),
    });

    const result = await service.queryAddress({
      networkId: 'zec--0',
      address: 'u1-paid-receiver',
      enableAddressBook: true,
      skipValidateAddress: true,
    });

    if (name === undefined) {
      expect(result.addressBookName).toBeUndefined();
    } else {
      expect(result.addressBookName).toMatch(new RegExp(` / ${name}$`));
    }
    expect(
      backgroundApi.serviceAddressBook.getItemsByNetwork,
    ).toHaveBeenCalledWith({ networkId: 'zec--0' });
  });

  it('never matches loosely on other chains', async () => {
    const { service, backgroundApi } = makeService();
    mockGetChainOnlyVault.mockClear();

    await service.queryAddress({
      ...baseArgs,
      enableAddressInteractionStatus: false,
      enableAddressContract: false,
      skipValidateAddress: true,
    });

    expect(mockGetChainOnlyVault).not.toHaveBeenCalled();
    expect(
      backgroundApi.serviceAddressBook.getItemsByNetwork,
    ).not.toHaveBeenCalled();
  });

  it('batches labels and distinguishes failed lookups from unlabeled addresses', async () => {
    const { service } = makeService();
    type IPromiseUtils =
      typeof import('@onekeyhq/shared/src/utils/promiseUtils');
    const promiseUtilsPath = '@onekeyhq/shared/src/utils/promiseUtils';
    const actualPromiseUtils =
      jest.requireActual<IPromiseUtils>(promiseUtilsPath);
    const mockedPromiseUtils =
      jest.requireMock<IPromiseUtils>(promiseUtilsPath);
    jest
      .mocked(mockedPromiseUtils.promiseAllSettledEnhanced)
      .mockImplementationOnce(actualPromiseUtils.promiseAllSettledEnhanced);
    jest
      .spyOn(service, 'queryAddress')
      .mockImplementation(async ({ address }) => {
        if (address === '0x4') throw new OneKeyLocalError('lookup failed');
        return {
          input: address,
          addressBookName: address === '0x1' ? 'Book / Alice' : undefined,
          walletAccountName:
            address === '0x2' ? 'Wallet 1 / Account 1' : undefined,
        };
      });

    const labels = await service.queryAddressLabelsBatch({
      targets: [
        { key: 'evm--1_0x1', networkId: 'evm--1', address: '0x1' },
        { key: 'evm--1_0x2', networkId: 'evm--1', address: '0x2' },
        { key: 'evm--1_0x3', networkId: 'evm--1', address: '0x3' },
        { key: 'evm--1_0x4', networkId: 'evm--1', address: '0x4' },
      ],
    });

    expect(labels).toEqual({
      'evm--1_0x1': 'Book / Alice',
      'evm--1_0x2': 'Wallet 1 / Account 1',
      'evm--1_0x3': null,
    });
    expect(labels).not.toHaveProperty('evm--1_0x4');
  });
});
