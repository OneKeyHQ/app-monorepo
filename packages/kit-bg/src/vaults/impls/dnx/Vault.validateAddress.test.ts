/* eslint-disable import/first */
jest.mock('../../../dbs/local/localDbInstance');

import { cnFastHash, encodeVarInt } from './utils';
import VaultDnx from './Vault';

/*
yarn jest packages/kit-bg/src/vaults/impls/dnx/Vault.validateAddress.test.ts
*/

const ED_PUBLIC_KEY =
  '9cc26ec7b1ca4dbf3c9588534c6e7e2a537fab3f60f1d2d50c0e7a9bce413b73';

function cryptoNoteEncode(hex: string): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const bytes = Buffer.from(hex, 'hex');
  const widths = [0, 2, 3, 5, 6, 7, 9, 10, 11];
  const encoded: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8) {
    const block = bytes.subarray(offset, offset + 8);
    let value = BigInt(`0x${block.toString('hex')}`);
    let text = '';
    while (value > 0n) {
      text = alphabet[Number(value % 58n)] + text;
      value /= 58n;
    }
    encoded.push(text.padStart(widths[block.length], '1'));
  }
  return encoded.join('');
}

function buildDnxAddress(prefixCode: number, paymentIdHex = ''): string {
  const body = `${encodeVarInt(prefixCode)}${ED_PUBLIC_KEY}${ED_PUBLIC_KEY}${paymentIdHex}`;
  return cryptoNoteEncode(body + cnFastHash(body).slice(2, 10));
}

describe('VaultDnx.validateAddress local format guard', () => {
  function createVault() {
    const serverValidateAddress = jest.fn(
      async (_params: { networkId: string; address: string }) => ({
        data: { data: { isValid: true } },
      }),
    );
    const vault = Object.assign(Object.create(VaultDnx.prototype) as VaultDnx, {
      networkId: 'dnx--0',
      backgroundApi: {
        serviceValidator: { serverValidateAddress },
      },
      _validateAddressCache: async (address: string) => {
        const res = await serverValidateAddress({
          networkId: 'dnx--0',
          address,
        });
        if (res.data.data.isValid) {
          return {
            normalizedAddress: address,
            displayAddress: address,
            isValid: true,
          };
        }
        return {
          normalizedAddress: '',
          displayAddress: '',
          isValid: false,
        };
      },
    });
    return { vault, serverValidateAddress };
  }

  const validStandardAddress = buildDnxAddress(185);
  const unsupportedIntegratedAddress = buildDnxAddress(29, '0123456789abcdef');
  const unsupportedSubaddress = buildDnxAddress(52);
  const badChecksumAddress = `${validStandardAddress.slice(0, -1)}${
    validStandardAddress.endsWith('1') ? '2' : '1'
  }`;
  const wrongPrefixAddress = buildDnxAddress(18);

  it.each([
    ['empty string', ''],
    ['word list', `${'abandon '.repeat(11)}about`],
    ['WIF key', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['32-byte hex', `0x${'0'.repeat(63)}1`],
    ['64-byte base58', '4'.repeat(87)],
    ['plain text', 'not-a-dnx-address'],
    ['bad checksum', badChecksumAddress],
    ['wrong prefix', wrongPrefixAddress],
    ['unsupported integrated prefix', unsupportedIntegratedAddress],
    ['unsupported subaddress prefix', unsupportedSubaddress],
  ])(
    'rejects %s locally without calling serverValidateAddress',
    async (_, address) => {
      const { vault, serverValidateAddress } = createVault();
      await expect(vault.validateAddress(address)).resolves.toEqual({
        normalizedAddress: '',
        displayAddress: '',
        isValid: false,
      });
      expect(serverValidateAddress).not.toHaveBeenCalled();
    },
  );

  it('forwards locally valid standard address to serverValidateAddress', async () => {
    const { vault, serverValidateAddress } = createVault();
    await expect(vault.validateAddress(validStandardAddress)).resolves.toEqual({
      normalizedAddress: validStandardAddress,
      displayAddress: validStandardAddress,
      isValid: true,
    });
    expect(serverValidateAddress).toHaveBeenCalledWith({
      networkId: 'dnx--0',
      address: validStandardAddress,
    });
  });
});
