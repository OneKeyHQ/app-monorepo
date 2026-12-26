import { web3Errors } from '@onekeyfe/cross-inpage-provider-errors';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IConnectionAccountInfo } from '@onekeyhq/shared/types/dappConnection';

import { settle, setupSites, track } from './DecryptApproval.testUtils';
import ProviderApiNostr from './ProviderApiNostr';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod: () => () => undefined,
  providerApiMethod: () => () => undefined,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { discovery: { dapp: { dappRequest: jest.fn() } } },
}));
jest.mock('./backgroundProviders', () => ({ providerApiLoaders: {} }));

const chat = 'https://chat.example';
const mail = 'https://mail.example';
const friend = '02'.repeat(32);

function buildAccount(walletId: string, index: number): IConnectionAccountInfo {
  return {
    walletId,
    focusedWallet: walletId,
    indexedAccountId: `${walletId}--${index}`,
    othersWalletAccountId: undefined,
    networkId: 'nostr--0',
    deriveType: 'default',
    networkImpl: 'nostr',
    accountId: `${walletId}--m/44'/1237'/${index}'/0/0`,
    address: `npub-${walletId}-${index}`,
  };
}

const first = buildAccount('hd-1', 0);
const second = buildAccount('hd-1', 1);
const hardware = buildAccount('hw-1', 0);

function setup() {
  const sites = setupSites('nostr');
  const decrypt = jest.fn(
    async ({
      accountId,
      ciphertext,
    }: {
      accountId: string;
      ciphertext: string;
    }) => {
      if (ciphertext === 'broken') {
        throw new OneKeyLocalError('bad message');
      }
      return { data: `${ciphertext} read by ${accountId}` };
    },
  );
  const backgroundApi = {
    ...sites.backgroundApi,
    serviceNostr: {
      decrypt,
      encrypt: async () => ({ data: 'encrypted' }),
      saveEncryptedData: async () => undefined,
      getAutoSignStatus: async () => false,
    },
  };
  let provider = new ProviderApiNostr({ backgroundApi });

  const ask = (origin: string, ciphertext: string) =>
    track(
      provider.decrypt({
        origin,
        scope: 'nostr',
        data: { method: 'decrypt', params: { pubkey: friend, ciphertext } },
      }),
    );

  return {
    ...sites,
    decrypt,
    getProvider: () => provider,
    ask,
    askMany: (origin: string, count: number) =>
      Array.from({ length: count }, (_, i) => ask(origin, `message ${i}`)),
    // The next message is decrypted only when the test says so, and the
    // others wait for it.
    holdNext: () => {
      let finish: () => void = () => undefined;
      decrypt.mockImplementationOnce(async ({ ciphertext }) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return { data: ciphertext };
      });
      return async () => {
        finish();
        await settle();
      };
    },
    restart: () => {
      provider = new ProviderApiNostr({ backgroundApi });
    },
  };
}

const read = (ciphertext: string, account = first) => ({
  data: `${ciphertext} read by ${account.accountId}`,
});
const refused = expect.objectContaining({ code: 4001 }) as unknown;
const unauthorized = expect.objectContaining({ code: 4100 }) as unknown;

afterEach(() => jest.restoreAllMocks());

describe('messages for a connected site, app unlocked', () => {
  test('are decrypted after a yes, which is remembered for the site', async () => {
    const { connect, ask, pages, decrypt, yes, restart } = setup();
    await connect(chat, first);

    const message = ask(chat, 'hello');
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      origin: chat,
      screens: ['DAppConnectionModal', 'NostrSignEventModal'],
      params: {
        pubkey: friend,
        ciphertext: 'hello',
        walletId: first.walletId,
        accountId: first.accountId,
        networkId: first.networkId,
        unlockOnly: false,
      },
    });
    expect(decrypt).not.toHaveBeenCalled();
    expect(message).toEqual({});

    await yes(pages[0]);
    expect(message).toEqual(read('hello'));

    restart();
    const next = ask(chat, 'again');
    await settle();
    expect(next).toEqual(read('again'));
    expect(pages).toHaveLength(1);
  });

  test('need one answer when many are asked for at once', async () => {
    const { connect, askMany, pages, decrypt, yes } = setup();
    await connect(chat, first);

    const messages = askMany(chat, 50);
    await settle();
    expect(pages).toHaveLength(1);

    await yes(pages[0]);

    expect(messages).toEqual(messages.map((_, i) => read(`message ${i}`)));
    expect(decrypt).toHaveBeenCalledTimes(50);
    expect(pages).toHaveLength(1);
  });

  test('are decrypted one after the other', async () => {
    const { connect, askMany, pages, decrypt, yes } = setup();
    await connect(chat, first);
    let running = 0;
    const seen: number[] = [];
    decrypt.mockImplementation(async ({ ciphertext }) => {
      running += 1;
      seen.push(running);
      await settle();
      running -= 1;
      return { data: ciphertext };
    });

    const messages = askMany(chat, 3);
    await settle();
    await yes(pages[0]);
    await settle();
    await settle();
    await settle();

    expect(messages).toEqual(
      messages.map((_, i) => ({ data: `message ${i}` })),
    );
    expect(seen).toEqual([1, 1, 1]);
  });

  test('are asked for one by one while the box is not ticked', async () => {
    const { connect, askMany, pages, yes } = setup();
    await connect(chat, first);

    const messages = askMany(chat, 3);
    await settle();
    await yes(pages[0], false);
    expect(messages).toEqual([read('message 0'), {}, {}]);
    expect(pages).toHaveLength(2);
    expect(pages[1].params.ciphertext).toBe('message 1');

    await yes(pages[1]);
    expect(messages).toEqual([
      read('message 0'),
      read('message 1'),
      read('message 2'),
    ]);
    expect(pages).toHaveLength(2);
  });

  test('are all refused by one no, which is not kept', async () => {
    const { connect, ask, askMany, pages, decrypt, no, wait } = setup();
    await connect(chat, first);

    const messages = askMany(chat, 50);
    await settle();
    await no(pages[0]);
    expect(messages).toEqual(messages.map(() => refused));

    wait(4999);
    const soon = ask(chat, 'soon');
    await settle();
    expect(soon).toEqual(refused);
    expect(pages).toHaveLength(1);

    wait(1);
    const later = ask(chat, 'later');
    await settle();
    expect(later).toEqual({});
    expect(pages).toHaveLength(2);
    expect(decrypt).not.toHaveBeenCalled();
  });

  test('are asked for with another account right after a no', async () => {
    const { connect, ask, pages, no, yes } = setup();
    await connect(chat, first);
    const message = ask(chat, 'hello');
    await settle();
    await no(pages[0]);
    expect(message).toEqual(refused);

    await connect(chat, second);
    const other = ask(chat, 'hello');
    await settle();
    expect(other).toEqual({});
    expect(pages).toHaveLength(2);
    expect(pages[1].params.accountId).toBe(second.accountId);
    await yes(pages[1]);
    expect(other).toEqual(read('hello', second));

    await connect(chat, first);
    const back = ask(chat, 'hello');
    await settle();
    expect(back).toEqual(refused);
    expect(pages).toHaveLength(2);
  });

  test('of another site or account are asked for again, and not after coming back', async () => {
    const { connect, ask, pages, yes, no } = setup();
    await connect(chat, first);
    await connect(mail, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);

    const otherSite = ask(mail, 'hello');
    await settle();
    expect(pages).toHaveLength(2);
    expect(pages[1]).toMatchObject({ origin: mail });
    await no(pages[1]);
    expect(otherSite).toEqual(refused);

    await connect(chat, second);
    const otherAccount = ask(chat, 'hello');
    await settle();
    expect(pages).toHaveLength(3);
    expect(pages[2]).toMatchObject({
      origin: chat,
      params: { accountId: second.accountId },
    });
    await no(pages[2]);
    expect(otherAccount).toEqual(refused);

    await connect(chat, first);
    const back = ask(chat, 'back');
    await settle();
    expect(back).toEqual(read('back'));
    expect(pages).toHaveLength(3);
  });

  test('are asked for again after the site was disconnected', async () => {
    const { connect, disconnect, ask, pages, yes } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);

    await disconnect(chat);
    const disconnected = ask(chat, 'hello');
    await settle();
    expect(disconnected).toEqual(unauthorized);

    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    expect(pages).toHaveLength(2);
  });

  test('that still wait are not decrypted once the site is disconnected', async () => {
    const { connect, disconnect, askMany, pages, decrypt, yes } = setup();
    await connect(chat, first);
    decrypt.mockImplementation(async ({ ciphertext }) => {
      if (ciphertext === 'message 1') {
        await disconnect(chat);
      }
      return { data: ciphertext };
    });

    const messages = askMany(chat, 4);
    await settle();
    await yes(pages[0]);

    expect(messages).toEqual([
      { data: 'message 0' },
      { data: 'message 1' },
      unauthorized,
      unauthorized,
    ]);
  });

  test('are turned away when the yes comes after the disconnect', async () => {
    const { connect, disconnect, ask, pages, decrypt, yes } = setup();
    await connect(chat, first);
    const message = ask(chat, 'hello');
    await settle();
    await disconnect(chat);
    await yes(pages[0]);
    expect(message).toEqual(unauthorized);
    expect(decrypt).not.toHaveBeenCalled();

    await connect(chat, first);
    ask(chat, 'again');
    await settle();
    expect(pages).toHaveLength(2);
  });

  test('are turned away when the site is disconnected after the yes and before their turn', async () => {
    const { connect, disconnect, ask, holdNext, pages, yes } = setup();
    await connect(mail, first);
    ask(mail, 'hello');
    await settle();
    await yes(pages[0]);
    await connect(chat, first);
    const message = ask(chat, 'hello');
    await settle();

    const finish = holdNext();
    const running = ask(mail, 'long');
    await settle();
    await yes(pages[1], false);
    expect(message).toEqual({});
    await disconnect(chat);
    await finish();

    expect(running).toEqual({ data: 'long' });
    expect(message).toEqual(unauthorized);
  });

  test('are asked for again when the account changed while the page was open', async () => {
    const { connect, ask, pages, decrypt, yes } = setup();
    await connect(chat, first);
    const message = ask(chat, 'hello');
    await settle();
    await connect(chat, second);
    await yes(pages[0]);

    expect(message).toEqual({});
    expect(decrypt).not.toHaveBeenCalled();
    expect(pages).toHaveLength(2);
    expect(pages[1].params).toMatchObject({
      accountId: second.accountId,
      unlockOnly: false,
    });
    await yes(pages[1], false);
    expect(message).toEqual(read('hello', second));
  });

  test('that can not be decrypted fail alone', async () => {
    const { connect, ask, pages, yes } = setup();
    await connect(chat, first);

    const broken = ask(chat, 'broken');
    const good = ask(chat, 'good');
    await settle();
    await yes(pages[0]);

    expect(broken).toMatchObject({ message: 'bad message' });
    expect(broken).not.toEqual(refused);
    expect(good).toEqual(read('good'));
    expect(pages).toHaveLength(1);
  });

  test('are not refused by a page that expired', async () => {
    const { connect, askMany, pages, yes } = setup();
    await connect(chat, first);
    const messages = askMany(chat, 2);
    await settle();
    pages[0].fail(web3Errors.provider.requestTimeout());
    await settle();

    expect(messages[0]).toMatchObject({ code: 4500 });
    expect(pages).toHaveLength(2);
    await yes(pages[1]);
    expect(messages[1]).toEqual(read('message 1'));
  });

  test('do not wait for a page that asks to sign', async () => {
    const { connect, ask, pages, yes, getProvider } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);

    const event = { kind: 1, content: 'note', tags: [], created_at: 1 };
    void getProvider().signEvent({
      origin: chat,
      scope: 'nostr',
      data: { method: 'signEvent', params: { event } },
    });
    await settle();
    expect(pages).toHaveLength(2);
    expect(pages[1].params).toMatchObject({ event });

    const message = ask(chat, 'while the page is open');
    await settle();
    expect(message).toEqual(read('while the page is open'));
    expect(pages).toHaveLength(2);
  });

  test('are not written to the console', async () => {
    const { connect, ask, pages, yes } = setup();
    const log = jest.spyOn(console, 'log');
    await connect(chat, first);
    const message = ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    expect(message).toEqual(read('hello'));
    expect(JSON.stringify(log.mock.calls)).not.toContain(message.data);
  });

  test('do not wait for an open question of another site', async () => {
    const { connect, ask, pages, yes } = setup();
    await connect(chat, first);
    await connect(mail, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);

    const waiting = ask(mail, 'hello');
    await settle();
    expect(pages).toHaveLength(2);
    const allowed = ask(chat, 'again');
    await settle();

    expect(allowed).toEqual(read('again'));
    expect(waiting).toEqual({});
  });
});

describe('messages for a connected site, app locked', () => {
  test('need the passcode and the question', async () => {
    const { app, connect, ask, pages, yes, lock } = setup();
    await connect(chat, first);
    lock();

    const message = ask(chat, 'hello');
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0].params.unlockOnly).toBe(false);

    app.password = 'cached';
    app.isLocked = false;
    await yes(pages[0]);
    expect(message).toEqual(read('hello'));
  });

  test('need only the passcode, once, when the site has the permission', async () => {
    const { connect, ask, askMany, pages, yes, lock, unlock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const messages = askMany(chat, 50);
    await settle();
    expect(messages).toEqual(messages.map(() => ({})));
    expect(pages).toHaveLength(2);
    expect(pages[1].params.unlockOnly).toBe(true);

    await unlock(pages[1]);
    expect(messages).toEqual(messages.map((_, i) => read(`message ${i}`)));
    expect(pages).toHaveLength(2);
  });

  test('are refused together when the passcode is not entered, and the permission stays', async () => {
    const { connect, ask, askMany, pages, yes, no, lock, unlock, wait } =
      setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const messages = askMany(chat, 50);
    await settle();
    await no(pages[1]);
    expect(messages).toEqual(messages.map(() => refused));
    expect(pages).toHaveLength(2);

    wait(5000);
    const later = ask(chat, 'later');
    await settle();
    expect(pages[2].params.unlockOnly).toBe(true);
    await unlock(pages[2]);
    expect(later).toEqual(read('later'));
  });

  test('are refused for a while after a missing passcode, also when the app is unlocked elsewhere', async () => {
    const { app, connect, ask, pages, yes, no, lock, wait } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();
    ask(chat, 'again');
    await settle();
    await no(pages[1]);

    app.password = 'cached';
    app.isLocked = false;
    const soon = ask(chat, 'soon');
    await settle();
    expect(soon).toEqual(refused);

    wait(5000);
    const later = ask(chat, 'later');
    await settle();
    expect(later).toEqual(read('later'));
    expect(pages).toHaveLength(2);
  });

  // The page stays open after the unlock when there is a warning about the site.
  test.each([
    ['kept', 'cached'],
    ['not kept', undefined],
  ])(
    'are refused together by a no after the unlock, which ends the permission, passcode %s',
    async (_name, password) => {
      const { app, connect, ask, askMany, pages, decrypt, ...user } = setup();
      await connect(chat, first);
      ask(chat, 'hello');
      await settle();
      await user.yes(pages[0]);
      decrypt.mockClear();
      user.lock();

      const messages = askMany(chat, 5);
      await settle();
      app.password = password;
      app.isLocked = false;
      messages.push(ask(chat, 'while the page is open'));
      await settle();
      expect(messages).toEqual(messages.map(() => ({})));
      await user.no(pages[1]);
      messages.push(ask(chat, 'right after the no'));
      await settle();
      expect(messages).toEqual(messages.map(() => refused));
      expect(decrypt).not.toHaveBeenCalled();
      expect(pages).toHaveLength(2);

      user.wait(5000);
      ask(chat, 'later');
      await settle();
      expect(pages).toHaveLength(3);
      expect(pages[2].params.unlockOnly).toBe(false);
    },
  );

  test('are refused after a missing passcode, also when the page asked for another account', async () => {
    const { connect, ask, pages, app, yes, no, lock, wait } = setup();
    await connect(chat, second);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();
    ask(chat, 'while locked');
    await settle();
    await no(pages[1]);

    app.password = 'cached';
    app.isLocked = false;
    await connect(chat, first);
    const message = ask(chat, 'right after it');
    await settle();
    expect(pages[2].params.accountId).toBe(first.accountId);
    await connect(chat, second);
    await yes(pages[2]);
    expect(message).toEqual(refused);

    wait(5000);
    const later = ask(chat, 'later');
    await settle();
    expect(later).toEqual(read('later', second));
    expect(pages).toHaveLength(3);
  });

  test('that come while the page is open wait for its answer', async () => {
    const { app, connect, ask, pages, yes, lock, unlock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();
    const message = ask(chat, 'again');
    await settle();

    app.password = 'cached';
    app.isLocked = false;
    const next = ask(chat, 'next');
    await settle();
    expect(next).toEqual({});
    await unlock(pages[1]);
    expect(message).toEqual(read('again'));
    expect(next).toEqual(read('next'));
    expect(pages).toHaveLength(2);
  });

  test('go on after the unlock without looking for the passcode again', async () => {
    const { connect, ask, pages, yes, lock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const message = ask(chat, 'again');
    await settle();
    await yes(pages[1]);

    expect(message).toEqual(read('again'));
    expect(pages).toHaveLength(2);
  });

  test('are turned away when the site was disconnected in the meantime', async () => {
    const { connect, disconnect, ask, pages, yes, lock, unlock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const message = ask(chat, 'again');
    await settle();
    await disconnect(chat);
    await unlock(pages[1]);

    expect(message).toEqual(unauthorized);
    expect(pages).toHaveLength(2);
  });

  // A message that has the permission and the passcode, but not its turn yet.
  async function waitForTurn() {
    const sites = setup();
    const { app, connect, ask, holdNext, pages, yes, lock, unlock } = sites;
    await connect(chat, first);
    await connect(mail, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    ask(mail, 'hello');
    await settle();
    await yes(pages[1]);
    lock();

    const message = ask(chat, 'again');
    await settle();
    app.password = 'cached';
    app.isLocked = false;
    const finish = holdNext();
    ask(mail, 'long');
    await settle();
    await unlock(pages[2]);
    expect(message).toEqual({});
    return { ...sites, message, finish };
  }

  test('are turned away when the site is disconnected before their turn', async () => {
    const { disconnect, message, finish, pages } = await waitForTurn();
    await disconnect(chat);
    await finish();

    expect(message).toEqual(unauthorized);
    expect(pages).toHaveLength(3);
  });

  test('are asked for when the site was connected anew before their turn', async () => {
    const { connect, disconnect, message, finish, pages, yes } =
      await waitForTurn();
    await disconnect(chat);
    await connect(chat, first);
    await finish();

    expect(message).toEqual({});
    expect(pages).toHaveLength(4);
    expect(pages[3].params.unlockOnly).toBe(false);
    await yes(pages[3]);
    expect(message).toEqual(read('again'));
  });

  test('are asked for when the site was connected anew in the meantime', async () => {
    const { connect, disconnect, ask, pages, yes, lock, unlock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const message = ask(chat, 'again');
    await settle();
    await disconnect(chat);
    await connect(chat, first);
    await unlock(pages[1]);

    expect(message).toEqual({});
    expect(pages).toHaveLength(3);
    expect(pages[2].params.unlockOnly).toBe(false);
  });
});

describe('messages of a hardware wallet', () => {
  test('are asked for once, without a passcode', async () => {
    const { app, connect, ask, pages, yes } = setup();
    await connect(chat, hardware);
    app.password = undefined;

    const message = ask(chat, 'hello');
    await settle();
    expect(pages).toHaveLength(1);
    expect(pages[0].params.unlockOnly).toBe(false);
    await yes(pages[0]);
    expect(message).toEqual(read('hello', hardware));

    const next = ask(chat, 'again');
    await settle();
    expect(next).toEqual(read('again', hardware));
    expect(pages).toHaveLength(1);
  });

  test('need the passcode when the site went back to another wallet', async () => {
    const { connect, ask, pages, decrypt, app, yes, unlock } = setup();
    await connect(chat, first);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    await connect(chat, hardware);
    app.password = undefined;
    const message = ask(chat, 'again');
    await settle();
    expect(pages[1].params.accountId).toBe(hardware.accountId);

    await connect(chat, first);
    await yes(pages[1]);
    expect(message).toEqual({});
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(pages).toHaveLength(3);
    expect(pages[2].params).toMatchObject({
      accountId: first.accountId,
      unlockOnly: true,
    });
    await unlock(pages[2]);
    expect(message).toEqual(read('again'));
  });

  test('wait for the unlock of the app', async () => {
    const { connect, ask, pages, yes, lock, unlock } = setup();
    await connect(chat, hardware);
    ask(chat, 'hello');
    await settle();
    await yes(pages[0]);
    lock();

    const message = ask(chat, 'again');
    await settle();
    expect(message).toEqual({});
    expect(pages[1].params.unlockOnly).toBe(true);
    await unlock(pages[1]);
    expect(message).toEqual(read('again', hardware));
  });
});

describe('requests that open no question about messages', () => {
  test('a site that is not connected is turned away', async () => {
    const { ask, pages } = setup();
    const answers = [ask(chat, 'hello'), ask(chat, '')];
    await settle();
    expect(answers).toEqual([unauthorized, unauthorized]);
    expect(pages).toHaveLength(0);
  });

  test('a request without a message is invalid', async () => {
    const { connect, ask, pages } = setup();
    await connect(chat, first);
    const message = ask(chat, '');
    await settle();
    expect(message.code).toBe(web3Errors.rpc.invalidInput().code);
    expect(pages).toHaveLength(0);
  });

  test('the public key and encrypting are answered right away', async () => {
    const { connect, getProvider, pages } = setup();
    await connect(chat, first);
    const request = { origin: chat, scope: 'nostr' as const };

    await expect(getProvider().getPublicKey(request)).resolves.toBe(
      '01'.repeat(32),
    );
    await expect(
      getProvider().encrypt({
        ...request,
        data: {
          method: 'encrypt',
          params: { pubkey: friend, plaintext: 'hi' },
        },
      }),
    ).resolves.toBe('encrypted');
    expect(pages).toHaveLength(0);
  });
});
