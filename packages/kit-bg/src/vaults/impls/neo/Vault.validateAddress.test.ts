import { InvalidAddress } from '@onekeyhq/shared/src/errors';

import Vault from './Vault';

const VALID_NEO_N3_ADDRESS = 'NMvJnCSNXCXNdAdy5PC9XYQdQ61pW7ieb1';
const TRON_BASE58_ADDRESS = 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1';
const BTC_P2PKH_ADDRESS = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const NEO_LEGACY_ADDRESS = 'AK2nJJpJr6o664CWJKi1QRXjqeic2zRp8y';

function createVault() {
  return Object.create(Vault.prototype) as Vault;
}

describe('Neo N3 Vault.validateAddress', () => {
  it('accepts a valid Neo N3 address (version 53)', async () => {
    await expect(
      createVault().validateAddress(VALID_NEO_N3_ADDRESS),
    ).resolves.toEqual({
      isValid: true,
      normalizedAddress: VALID_NEO_N3_ADDRESS,
      displayAddress: VALID_NEO_N3_ADDRESS,
    });
  });

  it.each([
    ['Tron Base58Check address', TRON_BASE58_ADDRESS],
    ['Bitcoin P2PKH Base58Check address', BTC_P2PKH_ADDRESS],
    ['Neo Legacy Base58Check address', NEO_LEGACY_ADDRESS],
  ])('rejects %s (%s)', async (_label, address) => {
    await expect(createVault().validateAddress(address)).rejects.toThrow(
      InvalidAddress,
    );
  });
});
