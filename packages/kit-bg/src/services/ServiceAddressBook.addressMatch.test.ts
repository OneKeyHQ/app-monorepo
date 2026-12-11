import ServiceAddressBook, { isSameAddressText } from './ServiceAddressBook';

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
const EVM_CONTACT = '0x52908400098527886E0F7030069857D2E4169EE7';
const BTC_CONTACT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

function setup() {
  const items = [
    { id: 'sol', name: 'Sol', networkId: 'sol--101', address: SOL_CONTACT },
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

  it('folds case for neither a mixed-case string nor one that only looks like hex', () => {
    expect(
      isSameAddressText(
        'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
        'tqn9y2khesljw1chvwfmsmerdow5kcblse',
      ),
    ).toBe(false);
    expect(isSameAddressText('abcDEF', 'ABCdef')).toBe(false);
  });
});
