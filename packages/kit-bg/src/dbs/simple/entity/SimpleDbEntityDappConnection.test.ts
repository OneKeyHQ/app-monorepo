import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';

import { SimpleDbEntityDappConnection } from './SimpleDbEntityDappConnection';

const chat = 'https://chat.example';
const mail = 'https://mail.example';

function buildAccount(
  walletId: string,
  index: number,
  networkImpl = 'nostr',
): IConnectionAccountInfo {
  return {
    walletId,
    focusedWallet: walletId,
    indexedAccountId: `${walletId}--${index}`,
    othersWalletAccountId: undefined,
    networkId: `${networkImpl}--0`,
    deriveType: 'default',
    networkImpl,
    accountId: `${walletId}--${networkImpl}/${index}`,
    address: `${networkImpl}-${walletId}-${index}`,
  };
}

const first = buildAccount('hd-1', 0);
const second = buildAccount('hd-1', 1);
const otherWallet = buildAccount('hd-2', 0);
const evm = buildAccount('hd-3', 0, 'evm');

function setup() {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  const values = new Map<string, string>();
  const storage = {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: unknown) => {
      values.set(
        key,
        typeof value === 'string' ? value : JSON.stringify(value),
      );
    },
    removeItem: async (key: string) => {
      values.delete(key);
    },
  };
  let db = new SimpleDbEntityDappConnection(storage as never);
  const connect = (origin: string, ...accountsInfo: IConnectionAccountInfo[]) =>
    db.upsertConnection({
      origin,
      accountsInfo,
      storageType: 'injectedProvider',
    });
  const switchTo = async (origin: string, account: IConnectionAccountInfo) =>
    db.updateConnectionAccountInfo({
      origin,
      accountSelectorNum: await db.getAccountSelectorNum(
        origin,
        [account.networkImpl],
        'injectedProvider',
      ),
      updatedAccountInfo: account,
      storageType: 'injectedProvider',
    });
  const allow = (origin: string, account: IConnectionAccountInfo) =>
    db.allowDecrypt({ origin, accountId: account.accountId });
  const disallow = (origin: string, account: IConnectionAccountInfo) =>
    db.disallowDecrypt({ origin, accountId: account.accountId });
  const isAllowed = (origin: string, account: IConnectionAccountInfo) =>
    db.isDecryptAllowed({ origin, accountId: account.accountId });
  return {
    connect,
    switchTo,
    allow,
    disallow,
    isAllowed,
    disconnect: (origin: string) =>
      db.deleteConnection(origin, 'injectedProvider'),
    disconnectAll: () => db.clearRawData(),
    removeWallet: (walletId: string) => db.removeWallet({ walletId }),
    removeAccount: (params: {
      accountId?: string;
      indexedAccountId?: string;
    }) => db.removeAccount(params),
    connections: async () => (await db.getRawData())?.data.injectedProvider,
    restart: () => {
      db = new SimpleDbEntityDappConnection(storage as never);
    },
  };
}

afterEach(() => jest.restoreAllMocks());

describe('decrypt permission of a connected site', () => {
  test('is given for one site and one account', async () => {
    const { connect, allow, isAllowed } = setup();
    await connect(chat, first);
    await connect(mail, first);
    expect(await isAllowed(chat, first)).toBe(false);

    await allow(chat, first);

    expect(await isAllowed(chat, first)).toBe(true);
    expect(await isAllowed(chat, second)).toBe(false);
    expect(await isAllowed(mail, first)).toBe(false);
  });

  test('stays while the account of the site is switched, and after a restart', async () => {
    const { connect, switchTo, allow, isAllowed, restart } = setup();
    await connect(chat, first);
    await allow(chat, first);

    await switchTo(chat, second);
    expect(await isAllowed(chat, first)).toBe(true);
    expect(await isAllowed(chat, second)).toBe(false);
    await allow(chat, second);
    await switchTo(chat, first);
    restart();

    expect(await isAllowed(chat, first)).toBe(true);
    expect(await isAllowed(chat, second)).toBe(true);
  });

  test('is taken back for one site and one account', async () => {
    const { connect, switchTo, allow, disallow, isAllowed, connections } =
      setup();
    await connect(chat, first);
    await connect(mail, first);
    await allow(chat, first);
    await allow(mail, first);
    // The site uses another account by now.
    await switchTo(chat, second);
    await allow(chat, second);

    await disallow(chat, first);
    expect(await isAllowed(chat, first)).toBe(false);
    expect(await isAllowed(chat, second)).toBe(true);
    expect(await isAllowed(mail, first)).toBe(true);

    await disallow('https://other.example', first);
    expect(Object.keys((await connections()) ?? {})).toEqual([chat, mail]);
  });

  test('ends when the site is disconnected', async () => {
    const { connect, allow, isAllowed, disconnect } = setup();
    await connect(chat, first);
    await connect(mail, first);
    await allow(chat, first);
    await allow(mail, first);

    await disconnect(chat);
    expect(await isAllowed(chat, first)).toBe(false);
    await connect(chat, first);

    expect(await isAllowed(chat, first)).toBe(false);
    expect(await isAllowed(mail, first)).toBe(true);
  });

  test('ends when all sites are disconnected', async () => {
    const { connect, allow, isAllowed, disconnectAll } = setup();
    await connect(chat, first);
    await allow(chat, first);

    await disconnectAll();
    await connect(chat, first);

    expect(await isAllowed(chat, first)).toBe(false);
  });

  test.each([
    ['its id', { accountId: first.accountId }],
    ['its index', { indexedAccountId: first.indexedAccountId }],
  ])('ends when the account is removed by %s', async (_name, removed) => {
    const { connect, switchTo, allow, isAllowed, removeAccount } = setup();
    await connect(chat, first);
    await allow(chat, first);
    // The site uses another account by now.
    await switchTo(chat, second);
    await allow(chat, second);
    await connect(mail, first);
    await allow(mail, first);

    await removeAccount(removed);

    expect(await isAllowed(chat, first)).toBe(false);
    expect(await isAllowed(chat, second)).toBe(true);
    expect(await isAllowed(mail, first)).toBe(false);
  });

  test('ends when the wallet is removed', async () => {
    const { connect, switchTo, allow, isAllowed, removeWallet } = setup();
    await connect(chat, first);
    await allow(chat, first);
    await switchTo(chat, otherWallet);
    await allow(chat, otherWallet);

    await removeWallet('hd-1');

    expect(await isAllowed(chat, first)).toBe(false);
    expect(await isAllowed(chat, otherWallet)).toBe(true);
  });

  test('ends with the connection of its chain while another chain stays connected', async () => {
    const { connect, switchTo, allow, isAllowed, removeWallet, connections } =
      setup();
    await connect(chat, otherWallet);
    await connect(chat, evm);
    await allow(chat, otherWallet);
    await switchTo(chat, first);

    await removeWallet('hd-1');

    expect(
      Object.keys((await connections())?.[chat].networkImplMap ?? {}),
    ).toEqual(['evm']);
    expect(await isAllowed(chat, otherWallet)).toBe(false);
  });

  test('is only kept for an account the site is connected with', async () => {
    const { connect, allow, isAllowed, connections } = setup();
    await allow(chat, first);
    expect(await isAllowed(chat, first)).toBe(false);
    expect((await connections())?.[chat]).toBeUndefined();

    await connect(chat, first);
    await allow(chat, second);

    expect(await isAllowed(chat, second)).toBe(false);
  });

  test('is not needed by connections saved without it', async () => {
    const { connect, isAllowed, removeAccount, connections } = setup();
    await connect(chat, first);
    await connect(chat, evm);
    expect((await connections())?.[chat]).not.toHaveProperty(
      'decryptAllowedAccounts',
    );

    await removeAccount({ indexedAccountId: evm.indexedAccountId });

    expect(await isAllowed(chat, first)).toBe(false);
    expect(
      Object.values((await connections())?.[chat].connectionMap ?? {}),
    ).toEqual([first]);
  });
});
