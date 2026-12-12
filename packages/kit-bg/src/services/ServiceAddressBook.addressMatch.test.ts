import ServiceAddressBook, { isContactAddress } from './ServiceAddressBook';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

const SOL_CONTACT = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
// The same letters in another case: 32 other bytes, so another account.
const SOL_OTHER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgASU';
// A key that happens to be written in one case throughout: base58 all the
// same, and its capitals are 32 other bytes.
const SOL_LOWER_CONTACT = '2bcdefghjkmnpqrstuvwxyz23456789abcdefghjkmnp';
const EVM_CONTACT = '0x52908400098527886E0F7030069857D2E4169EE7';
const BTC_CONTACT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

function setup() {
  const items = [
    { id: 'sol', name: 'Sol', networkId: 'sol--101', address: SOL_CONTACT },
    {
      id: 'sol-lower',
      name: 'Sol lower',
      networkId: 'sol--101',
      address: SOL_LOWER_CONTACT,
    },
    { id: 'evm', name: 'Evm', networkId: 'evm--1', address: EVM_CONTACT },
    { id: 'btc', name: 'Btc', networkId: 'btc--0', address: BTC_CONTACT },
  ];
  return new ServiceAddressBook({
    backgroundApi: {
      simpleDb: { addressBook: { getItems: async () => items } },
    },
  });
}

describe('ServiceAddressBook address match', () => {
  it('names a Solana contact only for its own public key', async () => {
    const service = setup();
    expect(SOL_OTHER.toLowerCase()).toBe(SOL_CONTACT.toLowerCase());
    const vouch = (address: string, networkId?: string) =>
      service.findItem({ networkId, address, strictAddressMatch: true });
    await expect(vouch(SOL_CONTACT, 'sol--101')).resolves.toMatchObject({
      id: 'sol',
    });
    await expect(vouch(SOL_OTHER, 'sol--101')).resolves.toBeUndefined();
    await expect(vouch(SOL_OTHER)).resolves.toBeUndefined();
  });

  it('names a Solana contact written in one case only for its own public key', async () => {
    const service = setup();
    const vouch = (address: string, networkId?: string) =>
      service.findItem({ networkId, address, strictAddressMatch: true });
    await expect(vouch(SOL_LOWER_CONTACT, 'sol--101')).resolves.toMatchObject({
      id: 'sol-lower',
    });
    await expect(
      vouch(SOL_LOWER_CONTACT.toUpperCase(), 'sol--101'),
    ).resolves.toBeUndefined();
    // The saved record's network decides, also when the caller names none.
    await expect(
      vouch(SOL_LOWER_CONTACT.toUpperCase()),
    ).resolves.toBeUndefined();
  });

  it('still takes an address that differs in case alone for the saved record, as the sync key does', async () => {
    const service = setup();
    // Saved as a second contact it would share the first one's sync key, and
    // only one of the two would be restored on another device.
    await expect(
      service.findItem({ address: SOL_OTHER }),
    ).resolves.toMatchObject({ id: 'sol' });
    await expect(
      service.findItem({ networkImpl: 'sol', address: SOL_OTHER }),
    ).resolves.toMatchObject({ id: 'sol' });
  });

  it('still finds a hex address written in another case', async () => {
    const service = setup();
    await expect(
      service.findItem({
        address: EVM_CONTACT.toLowerCase(),
        strictAddressMatch: true,
      }),
    ).resolves.toMatchObject({ id: 'evm' });
    await expect(
      service.findItem({
        address: EVM_CONTACT.replace('0x', '0X'),
        strictAddressMatch: true,
      }),
    ).resolves.toMatchObject({ id: 'evm' });
  });

  it('still finds a bech32 address written in capitals, as a QR code writes it', async () => {
    const service = setup();
    await expect(
      service.findItem({
        networkId: 'btc--0',
        address: BTC_CONTACT.toUpperCase(),
        strictAddressMatch: true,
      }),
    ).resolves.toMatchObject({ id: 'btc' });
  });

  it('folds case only where the encoding of the saved network carries none', () => {
    const same = (networkId: string, saved: string, address: string) =>
      isContactAddress({ networkId, address: saved }, address);
    expect(
      same(
        'tron--0x2b6653dc',
        'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
        'tqn9y2khesljw1chvwfmsmerdow5kcblse',
      ),
    ).toBe(false);
    expect(same('evm--1', 'abcDEF', 'ABCdef')).toBe(false);
    // Bech32 by its checksum, in either case and in no mix of the two.
    expect(same('btc--0', BTC_CONTACT, BTC_CONTACT.toUpperCase())).toBe(true);
    expect(same('btc--0', BTC_CONTACT.toUpperCase(), BTC_CONTACT)).toBe(true);
    expect(
      same('btc--0', BTC_CONTACT, BTC_CONTACT.replace('bc1q', 'bc1Q')),
    ).toBe(false);
    // One case throughout is not enough on a network that writes bech32
    // either: the text has to be bech32.
    expect(same('btc--0', 'abcdefgh', 'ABCDEFGH')).toBe(false);
    // Nor is bech32 text on a network that does not write addresses in it.
    expect(same('sol--101', BTC_CONTACT, BTC_CONTACT.toUpperCase())).toBe(
      false,
    );
  });

  it('still finds a prefixed base32 address written in capitals, as its network takes it', () => {
    const same = (networkId: string, saved: string, address: string) =>
      isContactAddress({ networkId, address: saved }, address);
    const nexa = 'nexa:nqtsq5g50nmzhzsnzjc9ncjaq6jyrcpd43z962rjffhrvpe0';
    const bch = 'bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a';
    const kaspa =
      'kaspa:qz6ey0j433zey0txecm7e4as4q44jnafqxtclxj5xfl3559lft0p78rdmumy9';
    const cfx = 'cfx:aarc9abycue0hhzgyrr53m6cxedgccrmmyybjgh4xg';
    for (const [networkId, address] of [
      ['nexa--0', nexa],
      ['bch--0', bch],
      ['kaspa--kaspa', kaspa],
      ['cfx--1029', cfx],
    ]) {
      expect(same(networkId, address, address.toUpperCase())).toBe(true);
      expect(same(networkId, address.toUpperCase(), address)).toBe(true);
    }
    // No mix of the two cases is an address there.
    expect(same('nexa--0', nexa, nexa.replace('nqtsq', 'nQtsq'))).toBe(false);
    // A base58 legacy address carries no prefix, and its case is part of it.
    expect(
      same(
        'bch--0',
        '1bpei6dfdaufd7gtittlsdbeyjvcoavggu',
        '1BPEI6DFDAUFD7GTITTLSDBEYJVCOAVGGU',
      ),
    ).toBe(false);
    // Nor does the prefixed form fold on a network that does not write it.
    expect(same('sol--101', nexa, nexa.toUpperCase())).toBe(false);
  });

  it('still finds an SCDO address written in another case, as its network takes it', () => {
    const same = (networkId: string, saved: string, address: string) =>
      isContactAddress({ networkId, address: saved }, address);
    // Shard and `S` ahead of hex without the 0x, no checksum in the case of its letters.
    const scdo = `1S01${'ab12cd34e'.repeat(4)}f1`;
    expect(same('scdo--net1', scdo, scdo.toLowerCase())).toBe(true);
    expect(same('scdo--net1', scdo.toUpperCase(), scdo)).toBe(true);
    // Another address is another address, whatever its case.
    expect(same('scdo--net1', scdo, scdo.replace('ab12', 'ab13'))).toBe(false);
    // Nor does that form fold on a network that does not write it.
    expect(same('sol--101', scdo, scdo.toLowerCase())).toBe(false);
  });

  it("still finds TON's raw hex form written in capitals, and no other form of it", () => {
    const same = (saved: string, address: string) =>
      isContactAddress({ networkId: 'ton--mainnet', address: saved }, address);
    const raw = `0:${'ab12cd34'.repeat(8)}`;
    expect(same(raw, raw.toUpperCase())).toBe(true);
    // The base64 form is case-sensitive.
    expect(
      same(
        'uqbvhlzfvzdr1xanwvkpe8uvnvh2rftwlq3lcvjxbwanqtv3',
        'UQBVHLZFVZDR1XANWVKPE8UVNVH2RFTWLQ3LCVJXBWANQTV3',
      ),
    ).toBe(false);
  });
});
