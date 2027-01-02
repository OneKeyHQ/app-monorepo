import { mnemonicToSeedSync, validateMnemonic } from 'bip39';
import wordList from 'bip39/src/wordlists/english.json';

import { getNetworkIdsMap } from '../config/networkIds';

import {
  ESearchTextUse,
  canUseSearchText,
  isLookedUpOnRequest,
  isNetworkScopedTokenContract,
} from './searchInputUtils';

/*
yarn jest packages/shared/src/utils/searchInputUtils.test.ts
*/

// cspell:ignore abierto abaco abeille nsec suiprivkey BQYDK BCIE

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

// Numbers in the form of an exported key.
const BYTES = Array.from({ length: 64 }, (_, index) => (index * 37) % 256);

const USES = Object.values(ESearchTextUse);

// Text either has every use or, as a list or an encoded value, none.
function isUnsearchableInput(text: string | undefined): boolean {
  const uses = USES.filter((use) => canUseSearchText(text, use));
  expect([0, USES.length]).toContain(uses.length);
  return uses.length === 0;
}

describe('canUseSearchText', () => {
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

  it('is true for 11 or 12 words with any two or three of them misspelled', () => {
    for (const count of [11, 12]) {
      for (let a = 0; a < count; a += 1) {
        for (let b = a + 1; b < count; b += 1) {
          for (let c = b; c < count; c += 1) {
            const typed = words.slice(0, count);
            for (const index of new Set([a, b, c])) {
              typed[index] = `${typed[index]}xxxxxx`;
            }
            expect([typed, isUnsearchableInput(typed.join(' '))]).toEqual([
              typed,
              true,
            ]);
          }
        }
      }
    }
  });

  const misspelled =
    'legal winner thank year wave sausagge worth usefull legal winner thank yellow';
  const spanish = `${'ábaco '.repeat(11)}abierto`;
  const chinese = `${'的 '.repeat(11)}在`;
  it.each([
    ['one misspelled word', PHRASE_12_MIXED.replace('sausage', 'sausagge')],
    ['two misspelled words', misspelled],
    ['two misspelled words of 11', misspelled.replace(' yellow', '')],
    ['another last word', PHRASE_12_MIXED.replace('yellow', 'zoo')],
    ['lost line breaks', words.map((w, i) => `${i + 1}. ${w}`).join('')],
    ['lost separators', words.join('')],
    ['lost separators and misspelled words', misspelled.replaceAll(' ', '')],
    [
      'capitals only',
      words.map((w) => w[0].toUpperCase() + w.slice(1)).join(''),
    ],
    ['Chinese', chinese],
    ['11 Chinese characters', chinese.replace(' 在', '')],
    ['Chinese with full-width commas', chinese.split(' ').join('，')],
    ['Spanish', spanish],
    ['11 Spanish words', spanish.replace(' abierto', '')],
    ['decomposed Spanish', spanish.normalize('NFD')],
    ['Italian', `${'avvolgere '.repeat(11)}abaco`],
    ['French', `${'abaisser '.repeat(11)}abeille`],
    ['Korean', `${'가격 '.repeat(11)}가능`],
    ['decomposed Korean', `${'가격 '.repeat(11)}가능`.normalize('NFD')],
    ['Japanese', `${'あいこくしん　'.repeat(11)}あおぞら`],
    [
      'Italian with 9-letter words',
      'avvolgere brillante cartolina cellulare centesimo costruire domenica elegante famiglia generale iniziale lontano',
    ],
    [
      'Italian with label and connector word',
      'my words: avvolgere brillante cartolina cellulare centesimo di costruire domenica elegante famiglia generale iniziale',
    ],
    [
      'Czech BIP39',
      'abdikace abeceda adrese agenda agresor ahoj akce akord akrobat aktovka aktivita akustika',
    ],
    [
      'Portuguese BIP39',
      'abacate abaixo abalar abater abduzir abelha aberto abismo abotoar abranger abrir absurdo',
    ],
    [
      'SLIP-39 8-letter word list',
      'academic activity adequate advocate aircraft aluminum ambition analysis ancestor aviation behavior birthday blessing boundary bracelet briefing building capacity category champion',
    ],
    ['SLIP-39 with label', `share 1: ${SHARE_20}`],
    ['SLIP-39 with one typo', SHARE_20.replace('solution', 'solutioon')],
    [
      'dotted 12-word phrase with one typo',
      'legal.winner.thank.year.wave.sausagge.worth.useful.legal.winner.thank.yellow',
    ],
    [
      'URL path containing 12-word phrase with one typo',
      'https://example.com/legal-winner-thank-year-wave-sausagge-worth-useful-legal-winner-thank-yellow',
    ],
  ])('is true for a list with %s', (_, text) => {
    expect(isUnsearchableInput(text)).toBe(true);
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
    ['hex of 64 bytes', 'ab'.repeat(64)],
    ['compressed WIF', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['WIF', '5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf'],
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
    [
      'hex of a JSON object',
      Buffer.from(JSON.stringify({ key: HEX_32 })).toString('hex'),
    ],
    ['Cardano CIP-1852 ed25519_sk1', `ed25519_sk1${'q'.repeat(58)}`],
    ['Cardano CIP-1852 ed25519e_sk1', `ed25519e_sk1${'q'.repeat(109)}`],
    ['Cardano CIP-1852 root_xsk1', `root_xsk1${'q'.repeat(160)}`],
    ['Cardano CIP-1852 acct_xsk1', `acct_xsk1${'q'.repeat(160)}`],
    [
      'BIP-38 encrypted key',
      '6PRVWUbkzzsbcVac2qwfssoUJAN1Xhrg6bNk8J7Nzm5H7kxEbn2Nh2ZoGg',
    ],
    ['Base64 32-byte key', Buffer.from(HEX_32, 'hex').toString('base64')],
    [
      'Base64 64-byte key',
      Buffer.from(`${HEX_32}${HEX_32}`, 'hex').toString('base64'),
    ],
    ['Base64 PKCS8 DER private key', `MC4CAQAwBQYDK2VwBCIE${'A'.repeat(44)}`],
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

  // A hash, an address or a signature in one of these forms.
  const networkIds = getNetworkIdsMap();
  const { Local, Address, Token } = ESearchTextUse;
  const plain: [string, string, ESearchTextUse[]][] = [
    ['hex of 32 bytes', HEX_32, [Local, Address]],
    ['hex of 32 bytes with 0x', `0x${HEX_32}`, [Local, Address]],
    ['upper-case hex', `0X${'AB'.repeat(32)}`, [Local, Address]],
    ['hex without leading zeros', `0x${'ab'.repeat(31)}`, [Local, Address]],
    ['base58 of 64 bytes', BASE58_64_BYTES, [Local]],
  ];

  it.each(plain)('limits the uses of %s on its own', (_, value, expected) => {
    for (const text of [value, ` ${value}\n`]) {
      expect(USES.filter((use) => canUseSearchText(text, use))).toEqual(
        expected,
      );
    }
  });

  it('allows 0x 32-byte hex for unspecified-network Token use only on explicit lookup', () => {
    expect(canUseSearchText(`0x${HEX_32}`, Token)).toBe(false);
    expect(
      canUseSearchText(`0x${HEX_32}`, Token, undefined, {
        allowExplicitHexLookup: true,
      }),
    ).toBe(true);
    expect(
      canUseSearchText(HEX_32, Token, undefined, {
        allowExplicitHexLookup: true,
      }),
    ).toBe(false);
    expect(
      canUseSearchText(`0x${HEX_32}`, Token, networkIds.onekeyall, {
        allowExplicitHexLookup: true,
      }),
    ).toBe(false);
    expect(
      canUseSearchText(`0x${HEX_32}`, Token, networkIds.eth, {
        allowExplicitHexLookup: true,
      }),
    ).toBe(false);
  });

  it('allows checksum-valid 86-char l-free Filecoin f3/t3 BLS addresses while rejecting invalid lookalikes', () => {
    const validF3 =
      'f37aerukz4jvpg7aerukz4jvpg64ebskr3jrow474qugzmhvhf6ydrqkj2jnog27upucy4fu7e6udbo6jxzhfq';
    const validT3 =
      't3c4udsss3nr6y5h5qyhjoh5afcyttqsk2nn6i3hvpydi6f4yecutdoscznj5yzhnox7iod4qdcqstmnxf75bq';
    for (const validAddr of [validF3, validT3]) {
      expect(validAddr).toHaveLength(86);
      expect(/^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(validAddr)).toBe(true);
      expect(isUnsearchableInput(validAddr)).toBe(false);
    }
    const corruptedChecksum = `${validF3.slice(0, 20)}b${validF3.slice(21)}`;
    const corruptedPad = `${validF3.slice(0, -1)}b`;
    const fakeLookalike = `f3${'a'.repeat(84)}`;
    for (const invalidAddr of [
      corruptedChecksum,
      corruptedPad,
      fakeLookalike,
    ]) {
      expect(USES.filter((use) => canUseSearchText(invalidAddr, use))).toEqual([
        Local,
      ]);
    }
  });

  it.each(plain)('is looked up on request for %s', (name, value) => {
    expect(isLookedUpOnRequest(` ${value}\n`)).toBe(name.includes('hex'));
    expect(isLookedUpOnRequest(`key ${value}`)).toBe(false);
  });

  it.each(plain)('is unsearchable for %s with other text', (_, value) => {
    for (const text of [
      `privateKey:${value}`,
      `private key ${value}`,
      `Private Key: ${value}`,
      `"${value}"`,
      `KEY=${value}`,
      `{"key":"${value}"}`,
      `\u200b${value}\u200b`,
      `密钥：${value}。`,
      `${value} ${value}`,
    ]) {
      expect([text, isUnsearchableInput(text)]).toEqual([text, true]);
    }
  });

  it.each([
    [networkIds.onekeyall, false, false],
    [networkIds.apt, true, false],
    ['starknet--mainnet', true, false],
    ['nervos--mainnet', true, false],
    ['near--0', false, true],
    ['ada--0', false, true],
    [networkIds.eth, false, false],
    [networkIds.btc, false, false],
    [networkIds.sol, false, false],
    ['sui--mainnet', false, false],
  ])(
    'looks up a token by hex of 32 bytes on %s: with 0x %s, without %s',
    (networkId, prefixed, bare) => {
      expect(canUseSearchText(`0x${HEX_32}`, Token, networkId)).toBe(prefixed);
      expect(canUseSearchText(HEX_32, Token, networkId)).toBe(bare);
      expect(isNetworkScopedTokenContract(`0x${HEX_32}`, networkId)).toBe(
        prefixed,
      );
      expect(isNetworkScopedTokenContract(HEX_32, networkId)).toBe(bare);
      expect(canUseSearchText(BASE58_64_BYTES, Token, networkId)).toBe(false);
      expect(canUseSearchText('usdc', Token, networkId)).toBe(true);
      expect(canUseSearchText(PHRASE_12, Token, networkId)).toBe(false);
    },
  );

  it.each(['00', 'ed', 'ED'])(
    'looks up hex of 33 bytes with %s as a token on Cardano only',
    (firstByte) => {
      const assetUnit = `${firstByte}${'ab'.repeat(32)}`;
      const usesOn = (networkId?: string) =>
        USES.filter((use) => canUseSearchText(assetUnit, use, networkId));
      expect(usesOn('ada--0')).toEqual([Token]);
      for (const networkId of [
        undefined,
        networkIds.onekeyall,
        networkIds.eth,
        networkIds.apt,
        'near--0',
      ]) {
        expect([networkId, usesOn(networkId)]).toEqual([networkId, []]);
      }
      expect(canUseSearchText(`key ${assetUnit}`, Token, 'ada--0')).toBe(false);
    },
  );

  it.each([
    ['hex in groups', HEX_32.match(/.{8}/g)?.join(' ') ?? ''],
    ['hex in groups with 0x', `0x${HEX_32.match(/.{8}/g)?.join(' ') ?? ''}`],
    ['hex bytes', HEX_32.match(/../g)?.join(':') ?? ''],
    ['hex bytes with 0x', `[0x${HEX_32.match(/../g)?.join(', 0x') ?? ''}]`],
    ['a list of 32 bytes', JSON.stringify(BYTES.slice(0, 32))],
    ['a list of 64 bytes', JSON.stringify(BYTES)],
    ['a list of bytes on lines', JSON.stringify(BYTES, null, 2)],
    [
      'a list of bytes padded to two digits',
      BYTES.map((byte) => String(byte % 100).padStart(2, '0')).join(' '),
    ],
    [
      'a list of bytes padded to three digits',
      BYTES.map((byte) => String(byte).padStart(3, '0')).join(' '),
    ],
    ['bytes with a label', `secretKey: Uint8Array(64) [ ${BYTES.join(', ')} ]`],
    ['hex on two lines', `${HEX_32.slice(0, 32)}\n${HEX_32.slice(32)}`],
    [
      'base58 on two lines',
      `${BASE58_64_BYTES.slice(0, 44)}\n${BASE58_64_BYTES.slice(44)}`,
    ],
    ['a key in a link', `https://example.com/?k=xprv${'9s21ZrQH'.repeat(13)}`],
    [
      'WIF as fake TLD',
      'mykey.KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
    ],
    [
      'WIF in link query',
      'https://example.com/?k=KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn',
    ],
    ['Stellar key as fake TLD', `key.S${'A'.repeat(55)}`],
    ['Stellar key in link query', `https://example.com/?k=S${'A'.repeat(55)}`],
    ['64-hex as fake TLD', `key.${'ab'.repeat(32)}`],
    ['64-hex as subdomain label', `0x${HEX_32}.eth`],
    ['64-byte hex in link query', `https://example.com/?k=${'ab'.repeat(64)}`],
    [
      'JSON hex in link query',
      `https://example.com/?k=${Buffer.from(JSON.stringify({ key: HEX_32 })).toString('hex')}`,
    ],
    [
      'Base64 32-byte key in link query',
      `https://example.com/?k=${Buffer.from(HEX_32, 'hex').toString('base64')}`,
    ],
    [
      'PEM private key header',
      '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEI...\n-----END PRIVATE KEY-----',
    ],
    ['PEM EC private key footer', '-----END EC PRIVATE KEY-----'],
    ['PEM PGP private key marker', '-----BEGIN PGP PRIVATE KEY BLOCK-----'],
    [
      'Substrate keystore JSON',
      JSON.stringify({
        encoded: 'c3Vic3RyYXRlLWtleXN0b3JlLXBheWxvYWQ=',
        encoding: {
          content: ['pkcs8', 'sr25519'],
          type: ['scrypt', 'xsalsa20-poly1305'],
          version: '3',
        },
        address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      }),
    ],
    [
      'Ethereum keystore JSON',
      JSON.stringify({
        version: 3,
        crypto: {
          ciphertext: 'ab'.repeat(32),
          cipher: 'aes-128-ctr',
        },
      }),
    ],
  ])('is true for %s', (_, text) => {
    expect(isUnsearchableInput(text)).toBe(true);
  });

  it('allows 10 words of the list in a row in a link, but not 11', () => {
    const link = (count: number) =>
      `https://example.com/${words.slice(0, count).join('-')}`;
    expect(isUnsearchableInput(link(10))).toBe(false);
    expect(isUnsearchableInput(link(11))).toBe(true);
  });

  it.each([
    ['numbers', `${'11 '.repeat(26)}${'Q'.repeat(65)}`],
    ['digits', '1'.repeat(40_000)],
    ['lowercase letters', 'a'.repeat(40_000)],
    ['uppercase letters', 'A'.repeat(40_000)],
  ])('checks a long text of %s in a short time', (_, text) => {
    const startedAt = performance.now();
    canUseSearchText(text, Token);
    expect(performance.now() - startedAt).toBeLessThan(500);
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
    '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
    '0x0000DeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD',
    '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    '0x1add2bad3bed4cab5dad6face7fade8feed90000',
    'ethereum 0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
    `0x7b22${'0'.repeat(36)}`,
    '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr',
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
    'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id/sDs',
    'UQBxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id-sDs',
    // Uppercase 58-char Algorand Base32 address starting with 6P (must not match BIP-38)
    `6P${'A'.repeat(56)}`,
    // Cardano public keys (pk/xvk, not sk/xsk)
    `ed25519_pk1${'q'.repeat(58)}`,
    `root_xvk1${'q'.repeat(109)}`,
    // The same forms with letters only
    `EQ${'CxEmUtQJKFnGfaROTKOtlZbDiiXkCixRvNwIdsDs'.padEnd(46, 'Qz')}`,
    `G${'AAZITCRTYOJHCTJCAQSYCJWJHIAJTGKINERLBNVKOCCWN'.padEnd(55, 'QZ')}`,
    'EPjFWddAufqSSqeMqNxzybapCGwEGGkZwyTDtvQzKxJh',
    '2t9TWRjEJsYBhEfRGVrZowJaEWKXAyeeTaYfqvYyTDTc',
    '163wQwgZPZNuSGQgibqDAVLUuQfpUHsHKvZTLYzGBs8F3WzP',
    // The same forms with many short runs of letters, or the prefix of a key
    'stake1uxfuc05php7dmvw5pvvd8nvcn32afshq7xacr6xdhdj0dhc9wpgda',
    'GOH2YNXFV3IVPQ4WKS6CJOJ5UZPHZZ7UUKR5IQCJ4WOGR33ESDCO5KHG',
    'TPRVRwJFaKCJK8EkxNitL1WhPGDUs6YX4H',
    'YPRVDSQHOKZNE7FU7UT5TWSGBJDRUUQMEOK6WGYBJUWWJ7PWVS2V47QTZI',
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
    `https://etherscan.io/search?q=0x${'ab'.repeat(32)}`,
    `https://solscan.io/tx/${BASE58_64_BYTES}`,
    `http://127.0.0.1:4000/tx/0x${'ab'.repeat(32)}`,
    `10.0.0.5/tx/${BASE58_64_BYTES}`,
    `http://[::1]:4000/tx/0x${'ab'.repeat(32)}`,
    `localhost:4000/tx/0x${'ab'.repeat(32)}`,
    // Links and hosts
    'uniswap.org',
    'https://app.uniswap.org/swap?chain=mainnet',
    'https://medium.com/how-to-stake-your-first-coin-and-earn-more',
    'https://xn--bcher-kva.example/path',
    'https://example.com/?veryLongParameterNameThatIsExactly43CharsLongA=value',
    'localhost:3000',
    'vitalik.eth',
    'vitalik.x',
    // Long normal single words
    'WrappedStakedEthereumToken',
    'SuperLongMemeTokenNameForTesting',
    // Several words, in the list or not
    'how to stake eth',
    'how to buy bitcoin with credit card',
    'how to buy bitcoin with card',
    'connect hardware wallet to phone',
    'forgot my pin code',
    'what is the gas fee on arbitrum',
    'swap token',
    'liquid staking pool',
    'my transaction is still pending after two hours',
    'why is my balance not showing in the app after update',
    'test bitcoin addresses, public keys and message signing with different paths',
    'Does OneKey support Bitcoin native SegWit withdrawals across major exchanges like Binance?',
    'does onekey support bitcoin native segwit withdrawals across major exchanges like binance',
    'Does OneKey support Bitcoin native SegWit send across major chains like Polygon?',
    'does onekey support bitcoin native segwit send across major chains like polygon',
    'check ethereum gas fee limits before sending usdc across base optimism arbitrum',
    'compare onekey classic pro touch hardware wallets battery screen bluetooth specs',
    'why did my tron usdt transfer fail with out of energy error message',
    'what happens when importing existing bitcoin taproot addresses onto new device',
    'can i stake solana or ethereum directly using ledger or onekey hardware wallet',
    'why is my balance still not updating after switching rpc node on arbitrum',
    // Numbers, but no list of bytes
    '1, 2, 3, 5, 8, 13, 21, 34',
    JSON.stringify(BYTES.map((byte) => byte + 1000)),
    // Other scripts
    '比特币',
    '如何质押以太坊',
    '助记词 备份',
    '如何备份助记词',
    '怎么把比特币转到交易所呢',
    '为什么我的钱包余额不显示',
    '硬件钱包丢了以后怎么恢复',
    'USDT 转 TRC20 的 手续费 是 多少',
    '比特币价格 2024年1月1日0点 对比 2025年1月1日0点',
    '2025年1月1日0点0分 比特币价格',
    // Eight words of the list, but not in a text of eleven
    [...words.slice(0, 4), 'usdc', ...words.slice(4, 8)].join(' '),
    'cómo puedo recuperar el acceso a mi cuenta de la cartera',
    'can you help recover missing transactions after switching networks and accounts',
    'how to transfer usdt from ethereum mainnet to arbitrum one wallet safely',
    'my hardware wallet screen is frozen when signing ethereum smart contract transaction',
    'why does hardware wallet fail when confirming swap transaction with custom nonce',
    'could someone explain how staking rewards are calculated across different validator pools',
    'where should users check pending bridge transfers that have not arrived yet',
    'please tell me why token prices are different between wallet home and swap',
    'como transferir usdt desde binance smart chain hacia ethereum sin perder fondos',
    'come trasferire ethereum dal portafoglio hardware al mio conto personale oggi',
    'comment transférer des jetons ethereum vers mon portefeuille matériel sécurisé rapidement',
    'wie kann ich meine kryptowährungen sicher von einer börse übertragen ohne fehler',
    '비트코인 지갑 만드는 방법',
    'ビットコイン 価格',
    'как купить биткоин',
    'как перевести биткоин с аппаратного кошелька на биржу без комиссии',
    '🚀 moon',
  ])('is false for %p', (text) => {
    expect(isUnsearchableInput(text)).toBe(false);
  });
});
