import { isWalletSecretSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';

import {
  getInputTextsToCheck,
  hasWalletSecretInBrowserInput,
} from './browserInputCredentialCheck';

/*
yarn jest packages/kit/src/views/Discovery/utils/browserInputCredentialCheck.test.ts
*/

// Public test vectors: the BIP39 phrase of all-zero entropy, and private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `${'0'.repeat(63)}1`;

const mockIsWalletSecretSearchInput = jest.fn(async (input: string) =>
  isWalletSecretSearchInput(input),
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      isWalletSecretSearchInput: (input: string) =>
        mockIsWalletSecretSearchInput(input),
    },
  },
}));

const options = { allowLocalhostUrl: false };
const isWithheld = (input: string) =>
  hasWalletSecretInBrowserInput(getInputTextsToCheck(input, options));

describe('getInputTextsToCheck', () => {
  it('checks web search text as typed', () => {
    expect(getInputTextsToCheck('how to stake eth', options)).toEqual([
      'how to stake eth',
    ]);
  });

  it('checks nothing for a URL that is not local', () => {
    expect(getInputTextsToCheck('https://example.com/page', options)).toEqual(
      [],
    );
  });

  it.each([
    'localhost:3000',
    'localhost: how to stake eth',
    `localhost: ${TEST_MNEMONIC}`,
  ])('checks localhost input as typed: %s', (input) => {
    expect(getInputTextsToCheck(input, options)).toEqual([input]);
  });

  it('checks localhost input with the dev setting on as well', () => {
    expect(
      getInputTextsToCheck('localhost:3000', { allowLocalhostUrl: true }),
    ).toEqual(['localhost:3000']);
  });

  it('adds the decoded path, query and fragment of a localhost URL', () => {
    const input = 'localhost:3000/a%20b/%63?q=c%2Fd#e%20f';
    expect(getInputTextsToCheck(input, options)).toEqual([
      input,
      '/a b/c?q=c/d#e f',
    ]);
  });

  it('decodes the ASCII characters of percent-encoding that is no valid UTF-8', () => {
    const input = 'http://127.0.0.1/%E0%A4%41%62/%FF';
    expect(getInputTextsToCheck(input, options)).toEqual([
      input,
      '/%E0%A4Ab/%FF',
    ]);
  });
});

describe('hasWalletSecretInBrowserInput', () => {
  beforeEach(() => {
    mockIsWalletSecretSearchInput.mockClear();
  });

  it.each([
    `localhost: ${TEST_MNEMONIC}`,
    `localhost/${TEST_MNEMONIC}`,
    `http://localhost/${TEST_HEX_KEY}`,
    `localhost/0x${TEST_HEX_KEY}`,
    `localhost:3000/?key=${TEST_HEX_KEY}`,
    `127.0.0.1:8080/#${TEST_HEX_KEY}`,
    `localhost/${TEST_MNEMONIC.replace(/ /g, '%20')}`,
    `localhost/?k=%FF%20%30%78${TEST_HEX_KEY}`,
  ])('withholds localhost input that holds a credential: %s', async (input) => {
    await expect(isWithheld(input)).resolves.toBe(true);
  });

  it('finds a key alone in a localhost path only by the decoded path', async () => {
    const input = `http://localhost/${TEST_HEX_KEY}`;
    expect(isWalletSecretSearchInput(input)).toBe(false);
    await expect(isWithheld(input)).resolves.toBe(true);
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(
      `/${TEST_HEX_KEY}`,
    );
  });

  it.each([
    'localhost:3000',
    'localhost: how to stake eth',
    'http://localhost:3000/swap?from=eth&to=btc',
    // After a path segment, 32-byte hex reads as a public value.
    `localhost:3000/tx/0x${TEST_HEX_KEY}`,
  ])('opens localhost input without a credential: %s', async (input) => {
    await expect(isWithheld(input)).resolves.toBe(false);
  });

  it('withholds web search text that is a credential', async () => {
    await expect(isWithheld(TEST_MNEMONIC)).resolves.toBe(true);
    await expect(isWithheld('how to stake eth')).resolves.toBe(false);
  });
});
