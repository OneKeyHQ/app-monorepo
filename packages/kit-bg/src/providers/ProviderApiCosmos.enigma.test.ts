import { x25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';

import VaultCosmos from '../vaults/impls/cosmos/Vault';

import { settle, setupSites, track } from './DecryptApproval.testUtils';
import ProviderApiCosmos from './ProviderApiCosmos';

const mockGetVault = jest.fn();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod: () => () => undefined,
  permissionRequired: () => () => undefined,
  providerApiMethod: () => () => undefined,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { discovery: { dapp: { dappRequest: jest.fn() } } },
}));
jest.mock('./backgroundProviders', () => ({ providerApiLoaders: {} }));
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: async (params: unknown) => mockGetVault(params) as unknown,
  },
}));

const swap = 'https://swap.example';
const wallet = 'https://wallet.example';
const chainId = 'secret-4';
const codeHash = 'ab'.repeat(32);
const networkKey = x25519.getPublicKey(new Uint8Array(32).fill(7));

function buildAccount(
  walletId: string,
  index: number,
  networkId = 'cosmos--secret-4',
): IConnectionAccountInfo {
  return {
    walletId,
    focusedWallet: walletId,
    indexedAccountId: `${walletId}--${index}`,
    othersWalletAccountId: undefined,
    networkId,
    deriveType: 'default',
    networkImpl: 'cosmos',
    accountId: `${walletId}--m/44'/118'/0'/0/${index}`,
    address: `address-${walletId}-${index}`,
  };
}

const first = buildAccount('hd-1', 0);
const second = buildAccount('hd-1', 1);
const hardware = buildAccount('hw-1', 0);

function setup() {
  const sites = setupSites('cosmos');
  const vaults = new Map<string, VaultCosmos>();
  mockGetVault.mockImplementation(
    ({ accountId, networkId }: { accountId: string; networkId: string }) => {
      const key = `${networkId} ${accountId}`;
      const vault =
        vaults.get(key) ??
        (Object.create(VaultCosmos.prototype) as VaultCosmos);
      vaults.set(key, vault);
      return Object.assign(vault, {
        networkId,
        accountId,
        // Only wallets that hold the private key can derive the seed.
        keyring: accountId.startsWith('hw-')
          ? {}
          : {
              getEnigmaSeed: async ({ password }: { password: string }) => {
                if (password !== 'cached') {
                  throw new OneKeyLocalError('wrong passcode');
                }
                return new Uint8Array(32).fill(Number(accountId.slice(-1)) + 1);
              },
            },
        backgroundApi: {
          simpleDb: { customRpc: { getCustomRpcForNetwork: async () => {} } },
          serviceAccountProfile: {
            sendProxyRequest: async () => [
              { key: Buffer.from(networkKey).toString('base64') },
            ],
          },
        },
      });
    },
  );
  const provider = new ProviderApiCosmos({
    backgroundApi: {
      ...sites.backgroundApi,
      serviceAccount: {
        getAccount: async ({ accountId }: { accountId: string }) => ({
          id: accountId,
        }),
      },
    },
  });

  const from = (origin: string) => ({ origin, scope: 'cosmos' as const });
  const publicKey = (origin: string) =>
    track(provider.getEnigmaPubKey(from(origin), { chainId }));
  const encrypt = (origin: string, msg: object) =>
    track(
      provider.enigmaEncrypt(from(origin), {
        chainId,
        contractCodeHash: codeHash,
        msg,
      }),
    );
  const decrypt = (origin: string, encrypted = '') =>
    track(
      provider
        .enigmaDecrypt(from(origin), {
          chainId,
          nonce: encrypted.slice(0, 64),
          ciphertext: encrypted.slice(128),
        })
        .then((hex) => Buffer.from(hexToBytes(hex)).toString()),
    );
  const transactionKey = (origin: string, nonce = '05'.repeat(32)) =>
    track(provider.enigmaGetTxEncryptionKey(from(origin), { chainId, nonce }));

  return {
    ...sites,
    publicKey,
    encrypt,
    decrypt,
    transactionKey,
    // What a contract returns for this message.
    seal: async (origin: string, msg: object) => {
      const encrypted = encrypt(origin, msg);
      await settle();
      return encrypted.data;
    },
  };
}

const text = (msg: object) => ({ data: `${codeHash}${JSON.stringify(msg)}` });
const publicKeyOf = (index: number) => ({
  data: bytesToHex(x25519.getPublicKey(new Uint8Array(32).fill(index + 1))),
});
const someKey = {
  data: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown as string,
};
const refused = expect.objectContaining({ code: 4001 }) as unknown;
const unauthorized = expect.objectContaining({ code: 4100 }) as unknown;

afterEach(() => jest.restoreAllMocks());

describe('Secret Network for a connected site, app unlocked', () => {
  test('messages are decrypted after a yes, which is remembered for the site', async () => {
    const { connect, seal, decrypt, transactionKey, pages, yes } = setup();
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    expect(pages).toHaveLength(0);

    const message = decrypt(swap, balance);
    await settle();
    expect(message).toEqual({});
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      origin: swap,
      screens: ['DAppConnectionModal', 'CosmosEnigmaUnlockModal'],
      params: {
        walletId: first.walletId,
        accountId: first.accountId,
        networkId: first.networkId,
        isDecrypt: true,
        unlockOnly: false,
      },
    });
    await yes(pages[0]);
    expect(message).toEqual(text({ balance: 1 }));

    const next = decrypt(swap, balance);
    const key = transactionKey(swap);
    await settle();
    expect(next).toEqual(text({ balance: 1 }));
    expect(key).toEqual(someKey);
    expect(pages).toHaveLength(1);
  });

  test('the key of a transaction needs the same yes', async () => {
    const { connect, seal, decrypt, transactionKey, pages, yes } = setup();
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });

    const key = transactionKey(swap);
    await settle();
    expect(key).toEqual({});
    expect(pages).toHaveLength(1);
    expect(pages[0].params).toMatchObject({
      isDecrypt: true,
      unlockOnly: false,
    });
    await yes(pages[0], false);
    expect(key).toEqual(someKey);

    const message = decrypt(swap, balance);
    await settle();
    expect(message).toEqual({});
    expect(pages).toHaveLength(2);
    await yes(pages[1]);
    expect(message).toEqual(text({ balance: 1 }));
  });

  test('one answer is enough for many messages at once', async () => {
    const { connect, seal, decrypt, pages, yes } = setup();
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });

    const messages = Array.from({ length: 50 }, () => decrypt(swap, balance));
    await settle();
    expect(pages).toHaveLength(1);
    await yes(pages[0]);
    expect(messages).toEqual(messages.map(() => text({ balance: 1 })));
    expect(pages).toHaveLength(1);
  });

  test('one no refuses all of them, and nothing else', async () => {
    const { connect, seal, decrypt, transactionKey, publicKey, pages, no } =
      setup();
    await connect(swap, first);
    await connect(wallet, first);
    const balance = await seal(swap, { balance: 1 });

    const messages = Array.from({ length: 50 }, () => decrypt(swap, balance));
    const key = transactionKey(swap);
    await settle();
    await no(pages[0]);
    expect(messages).toEqual(messages.map(() => refused));
    expect(key).toEqual(refused);
    expect(pages).toHaveLength(1);

    const known = publicKey(swap);
    const encrypted = await seal(swap, { balance: 2 });
    expect(known).toEqual(publicKeyOf(0));
    expect(encrypted).toBeDefined();
    decrypt(wallet, balance);
    await settle();
    expect(pages).toHaveLength(2);
    expect(pages[1].origin).toBe(wallet);
  });

  test('the public key and encrypting are answered right away', async () => {
    const { connect, seal, publicKey, pages } = setup();
    await connect(swap, first);
    const key = publicKey(swap);
    const encrypted = await seal(swap, { balance: 1 });

    expect(key).toEqual(publicKeyOf(0));
    expect(encrypted?.slice(64, 128)).toBe(publicKeyOf(0).data);
    expect(pages).toHaveLength(0);
  });

  test('the public key does not wait for an open question', async () => {
    const { connect, seal, decrypt, publicKey, pages } = setup();
    await connect(swap, first);
    const message = decrypt(swap, await seal(swap, { balance: 1 }));
    await settle();
    expect(pages).toHaveLength(1);

    const key = publicKey(swap);
    await settle();
    expect(key).toEqual(publicKeyOf(0));
    expect(message).toEqual({});
  });

  test('another account and a new connection are asked for again', async () => {
    const { connect, disconnect, seal, decrypt, pages, yes } = setup();
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    decrypt(swap, balance);
    await settle();
    await yes(pages[0]);

    await connect(swap, second);
    const other = await seal(swap, { balance: 2 });
    const otherAccount = decrypt(swap, other);
    await settle();
    expect(otherAccount).toEqual({});
    expect(pages).toHaveLength(2);
    expect(pages[1].params.accountId).toBe(second.accountId);
    await yes(pages[1], false);
    expect(otherAccount).toEqual(text({ balance: 2 }));

    await connect(swap, first);
    const back = decrypt(swap, balance);
    await settle();
    expect(back).toEqual(text({ balance: 1 }));
    expect(pages).toHaveLength(2);

    await disconnect(swap);
    const disconnected = decrypt(swap, balance);
    await settle();
    expect(disconnected).toEqual(unauthorized);

    await connect(swap, first);
    const connectedAgain = decrypt(swap, balance);
    await settle();
    expect(connectedAgain).toEqual({});
    expect(pages).toHaveLength(3);
  });

  test('a site connected on another network of Cosmos is remembered as well', async () => {
    const { connect, seal, decrypt, pages, yes } = setup();
    await connect(swap, buildAccount('hd-1', 0, 'cosmos--osmosis-1'));
    const balance = await seal(swap, { balance: 1 });

    decrypt(swap, balance);
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0].params).toMatchObject({
      accountId: first.accountId,
      networkId: 'cosmos--secret-4',
    });
    await yes(pages[0]);

    const next = decrypt(swap, balance);
    await settle();
    expect(next).toEqual(text({ balance: 1 }));
    expect(pages).toHaveLength(1);
  });
});

describe('Secret Network for a connected site, app locked', () => {
  test('the public key and encrypting need only the passcode, which is no yes to decrypting', async () => {
    const { connect, encrypt, decrypt, publicKey, pages, lock, unlock } =
      setup();
    await connect(swap, first);
    lock();

    const key = publicKey(swap);
    const encrypted = encrypt(swap, { balance: 1 });
    await settle();
    expect(key).toEqual({});
    expect(encrypted).toEqual({});
    expect(pages).toHaveLength(1);
    expect(pages[0].params).toMatchObject({
      isDecrypt: false,
      unlockOnly: true,
    });

    await unlock(pages[0]);
    expect(key).toEqual(publicKeyOf(0));
    expect(encrypted.data).toBeDefined();
    expect(pages).toHaveLength(1);

    const message = decrypt(swap, encrypted.data);
    await settle();
    expect(message).toEqual({});
    expect(pages).toHaveLength(2);
    expect(pages[1].params.unlockOnly).toBe(false);
  });

  test('a missing passcode refuses all requests that need only that', async () => {
    const { connect, encrypt, publicKey, pages, lock, no, wait } = setup();
    await connect(swap, first);
    lock();

    const keys = Array.from({ length: 10 }, () => publicKey(swap));
    const encrypted = encrypt(swap, { balance: 1 });
    await settle();
    await no(pages[0]);
    expect([...keys, encrypted]).toEqual(
      [...keys, encrypted].map(() => refused),
    );
    expect(pages).toHaveLength(1);

    wait(5000);
    const later = publicKey(swap);
    await settle();
    expect(later).toEqual({});
    expect(pages).toHaveLength(2);
  });

  test('a no after the unlock refuses all of them, and ends the permission', async () => {
    const { app, connect, seal, decrypt, publicKey, ...rest } = setup();
    const { pages, yes, no, lock } = rest;
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    decrypt(swap, balance);
    await settle();
    await yes(pages[0]);
    lock();

    const keys = Array.from({ length: 3 }, () => publicKey(swap));
    await settle();
    app.password = 'cached';
    app.isLocked = false;
    await no(pages[1]);
    expect(keys).toEqual(keys.map(() => refused));
    expect(pages).toHaveLength(2);

    const message = decrypt(swap, balance);
    await settle();
    expect(message).toEqual({});
    expect(pages).toHaveLength(3);
    expect(pages[2].params.unlockOnly).toBe(false);
  });

  // The page stays open after the unlock when there is a warning about the site.
  test('messages wait for the page of the other requests', async () => {
    const { app, connect, seal, decrypt, publicKey, ...rest } = setup();
    const { transactionKey, pages, yes, no, lock, unlock } = rest;
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    decrypt(swap, balance);
    await settle();
    await yes(pages[0]);
    const askBehindThePage = async () => {
      lock();
      const key = publicKey(swap);
      await settle();
      app.password = 'cached';
      app.isLocked = false;
      const messages = [decrypt(swap, balance), transactionKey(swap)];
      await settle();
      expect(messages).toEqual([{}, {}]);
      return { key, messages };
    };

    const accepted = await askBehindThePage();
    await unlock(pages[1]);
    expect(accepted.key).toEqual(publicKeyOf(0));
    expect(accepted.messages).toEqual([text({ balance: 1 }), someKey]);
    expect(pages).toHaveLength(2);

    const declined = await askBehindThePage();
    await no(pages[2]);
    expect(declined.key).toEqual(refused);
    expect(declined.messages).toEqual([{}, {}]);
    expect(pages).toHaveLength(4);
    expect(pages[3].params.unlockOnly).toBe(false);
  });

  test('a no to the question leaves the passcode to the other requests', async () => {
    const { connect, seal, decrypt, encrypt, publicKey, ...rest } = setup();
    const { app, pages, no, unlock } = rest;
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    app.password = undefined;

    const messages = Array.from({ length: 10 }, () => decrypt(swap, balance));
    await settle();
    const key = publicKey(swap);
    const encrypted = encrypt(swap, { balance: 2 });
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0].params.unlockOnly).toBe(false);
    await no(pages[0]);
    expect(messages).toEqual(messages.map(() => refused));
    expect(key).toEqual({});
    expect(pages).toHaveLength(2);
    expect(pages[1].params).toMatchObject({
      isDecrypt: false,
      unlockOnly: true,
    });

    await unlock(pages[1]);
    expect(key).toEqual(publicKeyOf(0));
    expect(encrypted.data).toBeDefined();
    expect(pages).toHaveLength(2);
  });

  test('messages need the question too, until the site has the permission', async () => {
    const { app, connect, seal, decrypt, pages, yes, lock, unlock } = setup();
    await connect(swap, first);
    const balance = await seal(swap, { balance: 1 });
    lock();

    const message = decrypt(swap, balance);
    await settle();
    expect(pages[0].params.unlockOnly).toBe(false);
    app.password = 'cached';
    app.isLocked = false;
    await yes(pages[0]);
    expect(message).toEqual(text({ balance: 1 }));

    lock();
    const next = decrypt(swap, balance);
    await settle();
    expect(next).toEqual({});
    expect(pages[1].params).toMatchObject({
      isDecrypt: true,
      unlockOnly: true,
    });
    await unlock(pages[1]);
    expect(next).toEqual(text({ balance: 1 }));
    expect(pages).toHaveLength(2);
  });
});

describe('Secret Network without a page', () => {
  test('a site that is not connected is turned away', async () => {
    const { publicKey, encrypt, decrypt, transactionKey, pages } = setup();
    const answers = [
      publicKey(swap),
      encrypt(swap, {}),
      decrypt(swap),
      transactionKey(swap),
    ];
    await settle();
    expect(answers).toEqual(answers.map(() => unauthorized));
    expect(pages).toHaveLength(0);
  });

  test('a wallet that does not support it says so', async () => {
    const { connect, publicKey, encrypt, decrypt, transactionKey, pages } =
      setup();
    await connect(swap, hardware);
    const answers = [
      publicKey(swap),
      encrypt(swap, {}),
      decrypt(swap),
      transactionKey(swap),
    ];
    await settle();
    expect(answers).toEqual(
      answers.map(() => ({
        code: expect.anything() as unknown,
        message: 'Enigma encryption is not supported for this wallet type',
      })),
    );
    expect(pages).toHaveLength(0);
  });
});
