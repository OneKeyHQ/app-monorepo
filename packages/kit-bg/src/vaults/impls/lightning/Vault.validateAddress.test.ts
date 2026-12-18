import { bech32 } from 'bech32';

import {
  InvalidLightningPaymentRequest,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import {
  INVOICE,
  LNURL,
  TESTNET_INVOICE,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';
import type { IInvoiceDecodedResponse } from '@onekeyhq/shared/types/lightning';

import LightningVault from './Vault';

const PAYMENT_HASH =
  '0001020304050607080900010203040506070809000102030405060708090102';
const PAYEE_NODE_KEY =
  '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad';

function makeDecodedResponse(
  overrides: Partial<IInvoiceDecodedResponse> = {},
): IInvoiceDecodedResponse {
  return {
    paymentRequest: INVOICE,
    satoshis: null,
    millisatoshis: null,
    payeeNodeKey: PAYEE_NODE_KEY,
    tags: [{ tagName: 'payment_hash', data: PAYMENT_HASH }],
    tagsObject: { payment_hash: PAYMENT_HASH },
    ...overrides,
  };
}

function vaultDecodingWith(decode: jest.Mock, isTestnet = false) {
  return Object.assign(Object.create(LightningVault.prototype), {
    _decodedInvoiceCache: decode,
    getNetwork: async () => ({ isTestnet }),
  }) as LightningVault;
}

function vaultWithClient(decodedInvoice: jest.Mock, isTestnet = false) {
  const vault = new LightningVault({
    networkId: isTestnet ? 'tlightning--0' : 'lightning--0',
    accountId: 'account',
    walletId: 'wallet',
  } as unknown as ConstructorParameters<typeof LightningVault>[0]);
  vault.getNetwork = jest.fn(async () => ({
    isTestnet,
  })) as unknown as LightningVault['getNetwork'];
  vault.getClient = jest.fn(async () => ({
    decodedInvoice,
  })) as unknown as LightningVault['getClient'];
  return vault;
}

describe('LightningVault.validateAddress', () => {
  it.each([
    ['a bare invoice', INVOICE],
    ['lightning:<invoice>', `lightning:${INVOICE}`],
    ['an upper case QR code', `lightning:${INVOICE}`.toUpperCase()],
  ])('validates %s as the bare invoice', async (_label, input) => {
    const decode = jest.fn(async () => ({}));
    await expect(
      vaultDecodingWith(decode).validateAddress(input),
    ).resolves.toEqual({
      isValid: true,
      normalizedAddress: INVOICE,
      displayAddress: INVOICE,
    });
    expect(decode).toHaveBeenCalledWith(INVOICE);
  });

  it.each([
    LNURL,
    `lightning:${LNURL.toUpperCase()}`,
    'alice@example.com',
    'lightning:lnurlalice@example.com',
    'lnurlp://example.com/pay',
    'lightning:hello',
    bech32.encode('lnbc', Array<number>(120).fill(0), 2000),
  ])('rejects %s before contacting the decoder', async (input) => {
    const decode = jest.fn();
    await expect(
      vaultDecodingWith(decode).validateAddress(input),
    ).rejects.toBeInstanceOf(InvalidLightningPaymentRequest);
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects an invoice on the opposite Lightning network before the remote decode', async () => {
    const decode = jest.fn();
    await expect(
      vaultDecodingWith(decode, true).validateAddress(INVOICE),
    ).rejects.toBeInstanceOf(InvalidLightningPaymentRequest);
    expect(decode).not.toHaveBeenCalled();
  });

  it('still rejects what the decoder rejects', async () => {
    const decode = jest.fn(async () => {
      throw new OneKeyLocalError('not an invoice');
    });
    await expect(
      vaultDecodingWith(decode).validateAddress(INVOICE),
    ).rejects.toBeInstanceOf(InvalidLightningPaymentRequest);
    expect(decode).toHaveBeenCalledWith(INVOICE);
  });
});

describe('LightningVault._decodedInvoiceCache', () => {
  it('accepts matching decoded responses for zero-amount mainnet and fixed-amount testnet invoices', async () => {
    const mainnetResponse = makeDecodedResponse();
    const mainnetClient = jest.fn(async () => mainnetResponse);
    await expect(
      vaultWithClient(mainnetClient, false)._decodedInvoiceCache(
        `lightning:${INVOICE.toUpperCase()}`,
      ),
    ).resolves.toEqual(mainnetResponse);
    expect(mainnetClient).toHaveBeenCalledWith(INVOICE);

    const testnetResponse = makeDecodedResponse({
      paymentRequest: TESTNET_INVOICE,
      satoshis: 2_000_000,
      millisatoshis: '2000000000',
    });
    const testnetClient = jest.fn(async () => testnetResponse);
    await expect(
      vaultWithClient(testnetClient, true)._decodedInvoiceCache(
        TESTNET_INVOICE,
      ),
    ).resolves.toEqual(testnetResponse);
  });

  it.each([
    [
      'different paymentRequest',
      false,
      INVOICE,
      makeDecodedResponse({ paymentRequest: TESTNET_INVOICE }),
    ],
    [
      'different payment_hash tag',
      false,
      INVOICE,
      makeDecodedResponse({
        tags: [{ tagName: 'payment_hash', data: 'ff'.repeat(32) }],
      }),
    ],
    [
      'different payeeNodeKey',
      false,
      INVOICE,
      makeDecodedResponse({ payeeNodeKey: `02${'11'.repeat(32)}` }),
    ],
    [
      'injected amount on zero-amount invoice',
      false,
      INVOICE,
      makeDecodedResponse({ satoshis: 1000, millisatoshis: '1000000' }),
    ],
    [
      'altered millisatoshis on fixed-amount invoice',
      true,
      TESTNET_INVOICE,
      makeDecodedResponse({
        paymentRequest: TESTNET_INVOICE,
        satoshis: 2_000_000,
        millisatoshis: '9999999000',
      }),
    ],
    [
      'altered satoshis on fixed-amount invoice',
      true,
      TESTNET_INVOICE,
      makeDecodedResponse({
        paymentRequest: TESTNET_INVOICE,
        satoshis: 9_999_999,
        millisatoshis: '2000000000',
      }),
    ],
  ])(
    'rejects a compromised decoder response with %s',
    async (_label, isTestnet, input, spoofed) => {
      const decode = jest.fn(async () => spoofed);
      await expect(
        vaultWithClient(decode, isTestnet)._decodedInvoiceCache(input),
      ).rejects.toBeInstanceOf(InvalidLightningPaymentRequest);
    },
  );
});
