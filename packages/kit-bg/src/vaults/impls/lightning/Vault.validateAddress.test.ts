import {
  InvalidLightningPaymentRequest,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import {
  INVOICE,
  LNURL,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import LightningVault from './Vault';

function vaultDecodingWith(decode: jest.Mock, isTestnet = false) {
  return Object.assign(Object.create(LightningVault.prototype), {
    _decodedInvoiceCache: decode,
    getNetwork: async () => ({ isTestnet }),
  }) as LightningVault;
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
