import { mnemonicToSeedSync, validateMnemonic } from 'bip39';
import wordList from 'bip39/src/wordlists/english.json';

import { isUnsearchableInput } from './searchInputUtils';

/*
yarn jest packages/shared/src/utils/searchInputUtils.test.ts
*/

// Public test vectors only: BIP39 and SLIP-39 reference phrases, private key 1
// in its usual encodings, and strings with the form of a key but no meaning.
const PHRASE_12 = `${'abandon '.repeat(11)}about`;
const PHRASE_12_MIXED =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';
const PHRASES: [string, string][] = [
  ['12 words', PHRASE_12],
  ['12 different words', PHRASE_12_MIXED],
  ['15 words', `${'abandon '.repeat(14)}address`],
  ['18 words', `${'abandon '.repeat(17)}agent`],
  ['21 words', `${'abandon '.repeat(20)}admit`],
  ['24 words', `${'abandon '.repeat(23)}art`],
  ['25 words', `${'abandon '.repeat(24)}invest`],
];
const SHARE_20 =
  'duckling enlarge academic academic agency result length solution fridge kidney coal piece deal husband erode duke ajar critical decision keyboard';
const HEX_32 = `${'0'.repeat(63)}1`;
const BASE58_64_BYTES = '4'.repeat(87);

describe('isUnsearchableInput', () => {
  it('uses valid reference phrases', () => {
    expect(validateMnemonic(PHRASE_12)).toBe(true);
    expect(validateMnemonic(PHRASE_12_MIXED)).toBe(true);
    expect(mnemonicToSeedSync(PHRASE_12)).toHaveLength(64);
  });

  it.each(PHRASES)('is true for %s of the list', (_, text) => {
    expect(isUnsearchableInput(text)).toBe(true);
  });

  const words = PHRASE_12_MIXED.split(' ');
  it.each([
    ['extra spaces', `  ${words.join('   ')} `],
    ['line breaks', words.join('\n')],
    ['Windows line breaks and tabs', words.join('\r\n\t')],
    ['mixed case', words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')],
    ['upper case', PHRASE_12_MIXED.toUpperCase()],
    ['numbers', words.map((w, i) => `${i + 1}. ${w}`).join(' ')],
    ['numbers without spaces', words.map((w, i) => `${i + 1}${w}`).join(' ')],
    ['numbered lines', words.map((w, i) => `${i + 1}) ${w}`).join('\n')],
    ['ordinals', words.map((w, i) => `${i + 1}th ${w}`).join(' ')],
    ['commas', words.join(', ')],
    ['quotes', JSON.stringify(words)],
    ['a label', `my words: ${PHRASE_12_MIXED}`],
    ['full-width spaces', words.join('\u3000')],
    ['zero-width spaces', words.join('\u200b')],
    ['a zero-width space in a word', `le\u200bgal ${words.slice(1).join(' ')}`],
  ])('is true for a list with %s', (_, text) => {
    expect(isUnsearchableInput(text)).toBe(true);
  });

  it('is true from the fifth word on while a list is typed', () => {
    const results = words.map((_, index) =>
      isUnsearchableInput(words.slice(0, index + 1).join(' ')),
    );
    expect(results).toEqual(words.map((_, index) => index >= 4));
  });

  it('is true for 11 or 12 words with any one of them misspelled', () => {
    for (const count of [11, 12]) {
      for (let index = 0; index < count; index += 1) {
        const typed = words.slice(0, count);
        typed[index] = `${typed[index]}x`;
        expect([typed, isUnsearchableInput(typed.join(' '))]).toEqual([
          typed,
          true,
        ]);
      }
    }
  });

  it('is true for every word of the list', () => {
    for (let index = 0; index + 12 <= wordList.length; index += 12) {
      expect(
        isUnsearchableInput(wordList.slice(index, index + 12).join(' ')),
      ).toBe(true);
    }
  });

  it('is true for a list of 20 words from another word list', () => {
    expect(isUnsearchableInput(SHARE_20)).toBe(true);
  });

  const values: [string, string][] = [
    ['hex of 32 bytes', HEX_32],
    ['hex of 32 bytes with 0x', `0x${HEX_32}`],
    ['upper-case hex of 32 bytes', `0X${'AB'.repeat(32)}`],
    ['hex of 64 bytes', 'ab'.repeat(64)],
    ['compressed WIF', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['WIF', '5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf'],
    ['base58 of 64 bytes', BASE58_64_BYTES],
    ['ed25519 with base58 of 64 bytes', `ed25519:${BASE58_64_BYTES}`],
    ...['xprv', 'yprv', 'zprv', 'tprv', 'uprv', 'vprv', 'Ltpv', 'dgpv'].map(
      (prefix): [string, string] => [
        prefix,
        `${prefix}${'9s21ZrQH'.repeat(13)}`,
      ],
    ),
    ['nsec1', `nsec1${'q'.repeat(58)}`],
    ['suiprivkey1', `suiprivkey1${'q'.repeat(59)}`],
    ['ed25519-priv', `ed25519-priv-0x${HEX_32}`],
    ['base32 with S', `S${'A'.repeat(55)}`],
    ['hex of 33 bytes with 00', `00${HEX_32}`],
  ];

  it.each(values)('is true for %s', (_, value) => {
    for (const text of [
      value,
      ` ${value}\n`,
      `"${value}"`,
      `key: ${value}`,
      `KEY=${value}`,
      `{"key":"${value}"}`,
      `\u200b${value}\u200b`,
      `密钥：${value}。`,
    ]) {
      expect([text, isUnsearchableInput(text)]).toEqual([text, true]);
    }
  });

  it.each([
    ['hex in groups', HEX_32.match(/.{8}/g)?.join(' ') ?? ''],
    ['hex bytes', HEX_32.match(/../g)?.join(':') ?? ''],
    ['hex on two lines', `${HEX_32.slice(0, 32)}\n${HEX_32.slice(32)}`],
    [
      'base58 on two lines',
      `${BASE58_64_BYTES.slice(0, 44)}\n${BASE58_64_BYTES.slice(44)}`,
    ],
    ['a key in a link', `https://example.com/?k=xprv${'9s21ZrQH'.repeat(13)}`],
  ])('is true for %s', (_, text) => {
    expect(isUnsearchableInput(text)).toBe(true);
  });

  it.each([
    undefined,
    '',
    '   ',
    // Names and symbols
    'usdc',
    'BTC',
    '$PEPE',
    'wrapped bitcoin',
    'Lido Staked Ether',
    'USD Coin (Bridged)',
    'BTC/USDT',
    '1inch',
    // Addresses
    '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
    `0:${'ab'.repeat(32)}`,
    'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
    'addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x',
    `ed25519:${'4'.repeat(44)}`,
    // Contracts with a 32-byte part whose form names their use
    `0x${'ab'.repeat(32)}::usdc::USDC`,
    `ibc/${'AB'.repeat(32)}`,
    // Extended public key
    'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8',
    // Transaction hash in a link
    `https://etherscan.io/tx/0x${'ab'.repeat(32)}`,
    `https://solscan.io/tx/${BASE58_64_BYTES}`,
    // Links and hosts
    'uniswap.org',
    'https://app.uniswap.org/swap?chain=mainnet',
    'https://medium.com/how-to-stake-your-first-coin-and-earn-more',
    'localhost:3000',
    'vitalik.eth',
    // Several words, in the list or not
    'how to stake eth',
    'how to buy bitcoin with credit card',
    'connect hardware wallet to phone',
    'forgot my pin code',
    'what is the gas fee on arbitrum',
    'swap token',
    'liquid staking pool',
    'my transaction is still pending after two hours',
    'why is my balance not showing in the app after update',
    // Other scripts
    '比特币',
    '如何质押以太坊',
    '助记词 备份',
    'ビットコイン 価格',
    'как купить биткоин',
    '🚀 moon',
  ])('is false for %p', (text) => {
    expect(isUnsearchableInput(text)).toBe(false);
  });
});
