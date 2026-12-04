import bs58 from 'bs58';

import {
  isWalletSecretSearchInput,
  isWalletSecretTokenSearchInput,
} from './walletSecretSearchUtils';

/*
yarn jest packages/kit-bg/src/utils/walletSecretSearchUtils.test.ts
*/

// cspell:ignore yprv zprv tprv uprv vprv zpub

// Public test vectors only: the BIP39 reference phrases, and the secp256k1
// private key 1 in each format.
const MNEMONIC_12 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const MNEMONIC_12_OTHER =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';
const MNEMONIC_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';
const HEX_KEY = `${'0'.repeat(63)}1`;
const HEX_KEY_0X = `0x${HEX_KEY}`;
const WIF_UNCOMPRESSED = '5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf';
const WIF_COMPRESSED = 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn';
const HEX_128 = `${'0'.repeat(127)}1`;
// BIP32 test vector 1: the master extended private key and its public key.
const XPRV =
  'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi';
const XPUB =
  'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
// The size of a Solana exported key (seed and public key), built from filler
// bytes: only the decoded length is checked.
const base58OfBytes = (length: number, fill: number) =>
  bs58.encode(Buffer.alloc(length, fill));
const SOLANA_KEY = base58OfBytes(64, 0xff);
const SOLANA_KEY_LEADING_ZEROS = bs58.encode(
  Buffer.concat([Buffer.alloc(31), Buffer.from([1]), Buffer.alloc(32, 2)]),
);

const APTOS = 'aptos--1';
const STARKNET = 'starknet--mainnet';
const NEAR = 'near--0';
const SUI = 'sui--mainnet';
const ETH = 'evm--1';
const ALL_NETWORKS = 'onekeyall--0';

describe('isWalletSecretSearchInput', () => {
  it.each([
    ['12-word phrase', MNEMONIC_12],
    ['another 12-word phrase', MNEMONIC_12_OTHER],
    ['24-word phrase', MNEMONIC_24],
    ['phrase in upper case', MNEMONIC_12.toUpperCase()],
    ['phrase across lines', MNEMONIC_12.split(' ').join('\n')],
    ['phrase with commas', MNEMONIC_12.split(' ').join(', ')],
    ['phrase with spaces around it', `  ${MNEMONIC_24}\n`],
    ['phrase after a label', `my recovery phrase: ${MNEMONIC_12}`],
    ['phrase before other text', `${MNEMONIC_12_OTHER} (ledger)`],
    ['phrase in quotes', `"${MNEMONIC_12}"`],
    [
      'numbered phrase',
      MNEMONIC_12.split(' ')
        .map((word, index) => `${index + 1}. ${word}`)
        .join('\n'),
    ],
  ])('withholds a %s', (_, input) => {
    expect(isWalletSecretSearchInput(input)).toBe(true);
  });

  it.each([
    ['raw hex key', HEX_KEY],
    ['0x hex key', HEX_KEY_0X],
    ['uncompressed WIF key', WIF_UNCOMPRESSED],
    ['compressed WIF key', WIF_COMPRESSED],
    ['128 hex key', HEX_128],
    ['key with spaces around it', ` ${HEX_KEY_0X}\n`],
    ['key after a label', `private key: ${WIF_COMPRESSED}`],
    ['key in quotes', `"${HEX_KEY_0X}"`],
    ['key in a JSON field', `{"privateKey":"${HEX_KEY}"}`],
    ['key in an env line', `PRIVATE_KEY=${HEX_KEY_0X}`],
    ['key after a label without a space', `privateKey=${HEX_KEY}`],
    ['WIF key in quotes', `'${WIF_COMPRESSED}'`],
    ['extended private key', XPRV],
    ...['yprv', 'zprv', 'tprv', 'uprv', 'vprv'].map((prefix) => [
      `${prefix} extended private key`,
      `${prefix}${XPRV.slice(4)}`,
    ]),
    ['Solana exported key', SOLANA_KEY],
    ['Solana exported key with leading zero bytes', SOLANA_KEY_LEADING_ZEROS],
    ['Solana exported key after a label', `secret key: ${SOLANA_KEY}`],
    // A transaction hash has the shape of a raw key, and no search takes one.
    ['transaction hash', `0x${'1234567890abcdef'.repeat(4)}`],
  ])('withholds a %s', (_, input) => {
    expect(isWalletSecretSearchInput(input)).toBe(true);
  });

  it.each([
    ['empty text', ''],
    ['a ticker', 'btc'],
    ['ordinary words', 'how to add a custom network'],
    ['words from the BIP39 list', 'bridge swap token'],
    ['11 words of a phrase', MNEMONIC_12.split(' ').slice(0, 11).join(' ')],
    // A valid phrase needs its checksum word.
    ['12 words with a wrong checksum', Array(12).fill('abandon').join(' ')],
    [
      '13 ordinary words',
      'what should you check when your token swap order does not arrive today',
    ],
    ['an EVM address', '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e'],
    ['a BTC address', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
    ['a Solana address', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
    ['a Solana address of the longest size', base58OfBytes(32, 0xff)],
    ['the Solana system program', '1'.repeat(32)],
    // The length of an exported key in characters, but 63 bytes.
    ['base58 of 63 bytes', base58OfBytes(63, 0xff)],
    ['base58 of 65 bytes', base58OfBytes(65, 0xff)],
    ['an extended public key', XPUB],
    ['a zpub', `zpub${XPUB.slice(4)}`],
    ['an extended private key cut short', XPRV.slice(0, 100)],
    ['a Tron address', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'],
    [
      'a Sui coin type',
      '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    ],
    ['a TON raw address', `0:${HEX_KEY}`],
    ['an IBC denom', `ibc/${HEX_KEY.toUpperCase()}`],
    ['63 hex characters', `0x${'0'.repeat(62)}1`],
    ['a domain name', 'vitalik.eth'],
    ['a URL', 'https://app.uniswap.org/swap'],
    ['an address in quotes', '"0x63ac73816EeB38514DaE6c46008baf55f1c59C9e"'],
  ])('searches %s', (_, input) => {
    expect(isWalletSecretSearchInput(input)).toBe(false);
  });

  it('searches undefined input', () => {
    expect(isWalletSecretSearchInput(undefined)).toBe(false);
  });

  describe('allowHex64', () => {
    it.each([
      ['raw hex', HEX_KEY],
      ['0x hex', HEX_KEY_0X],
    ])('lets a %s string through', (_, input) => {
      expect(isWalletSecretSearchInput(input, { allowHex64: true })).toBe(
        false,
      );
    });

    it.each([
      ['recovery phrase', MNEMONIC_12],
      ['WIF key', WIF_COMPRESSED],
      ['128 hex key', HEX_128],
      ['extended private key', XPRV],
      ['Solana exported key', SOLANA_KEY],
      ['WIF key next to a hex string', `${HEX_KEY_0X} ${WIF_UNCOMPRESSED}`],
    ])('still withholds a %s', (_, input) => {
      expect(isWalletSecretSearchInput(input, { allowHex64: true })).toBe(true);
    });
  });
});

describe('isWalletSecretTokenSearchInput', () => {
  it.each([
    ['Aptos', APTOS, HEX_KEY_0X],
    ['Starknet', STARKNET, HEX_KEY_0X],
    ['NEAR', NEAR, HEX_KEY],
  ])('sends a token address on %s', (_, networkId, keywords) => {
    expect(isWalletSecretTokenSearchInput({ keywords, networkId })).toBe(false);
  });

  it.each([
    ['all networks', ALL_NETWORKS, HEX_KEY_0X],
    ['no network', undefined, HEX_KEY_0X],
    ['Ethereum', ETH, HEX_KEY_0X],
    ['Ethereum, raw hex', ETH, HEX_KEY],
    ['Sui', SUI, HEX_KEY_0X],
    // Not the token address format of that network.
    ['Aptos, raw hex', APTOS, HEX_KEY],
    ['NEAR, 0x hex', NEAR, HEX_KEY_0X],
    ['Aptos, with a label', APTOS, `key ${HEX_KEY_0X}`],
  ])('withholds 32-byte hex on %s', (_, networkId, keywords) => {
    expect(isWalletSecretTokenSearchInput({ keywords, networkId })).toBe(true);
  });

  it.each([
    ['recovery phrase', MNEMONIC_12],
    ['WIF key', WIF_COMPRESSED],
    ['128 hex key', HEX_128],
    ['extended private key', XPRV],
    ['Solana exported key', SOLANA_KEY],
  ])('withholds a %s on Aptos', (_, keywords) => {
    expect(isWalletSecretTokenSearchInput({ keywords, networkId: APTOS })).toBe(
      true,
    );
  });

  it.each([
    ['a symbol', 'usdt', ALL_NETWORKS],
    ['an EVM contract', '0xdAC17F958D2ee523a2206206994597C13D831ec7', ETH],
    ['no keywords', undefined, APTOS],
  ])('sends %s', (_, keywords, networkId) => {
    expect(isWalletSecretTokenSearchInput({ keywords, networkId })).toBe(false);
  });

  // A caller may rewrite the typed text before it searches: the token
  // selector strips a network name.
  describe('typedKeywords', () => {
    it('withholds rewritten text whose typed form is a recovery phrase', () => {
      const words = MNEMONIC_12.split(' ');
      expect(
        isWalletSecretTokenSearchInput({
          keywords: words.slice(0, 11).join(' '),
          networkId: ETH,
          typedKeywords: MNEMONIC_12,
        }),
      ).toBe(true);
    });

    it('sends rewritten ordinary text', () => {
      expect(
        isWalletSecretTokenSearchInput({
          keywords: 'usdt',
          networkId: ETH,
          typedKeywords: 'usdt ethereum',
        }),
      ).toBe(false);
    });

    it('sends a 32-byte hex token address typed with its network name', () => {
      expect(
        isWalletSecretTokenSearchInput({
          keywords: HEX_KEY_0X,
          networkId: APTOS,
          typedKeywords: `aptos ${HEX_KEY_0X}`,
        }),
      ).toBe(false);
      expect(
        isWalletSecretTokenSearchInput({
          keywords: HEX_KEY_0X,
          networkId: ETH,
          typedKeywords: `ethereum ${HEX_KEY_0X}`,
        }),
      ).toBe(true);
    });
  });
});
