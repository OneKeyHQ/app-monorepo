import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { wordlists } from 'bip39';
import bs58 from 'bs58';

import { tonValidateMnemonicFn } from '@onekeyhq/core/src/secret/ton-mnemonic';

import { SLIP39_WORD_LIST } from './slip39WordList';
import {
  isTonRecoveryPhraseWords,
  isWalletSecretSearchInput,
  walletSecretLabelReaderForTest,
} from './walletSecretSearchUtils';

// Counts the hashing of the TON check; the function itself is the real one.
jest.mock('@noble/hashes/pbkdf2', () => {
  const actual = jest.requireActual<typeof import('@noble/hashes/pbkdf2')>(
    '@noble/hashes/pbkdf2',
  );
  return { ...actual, pbkdf2: jest.fn(actual.pbkdf2) };
});

/*
yarn jest packages/kit-bg/src/utils/walletSecretSearchUtils.test.ts
*/

// cspell:ignore yprv zprv tprv uprv vprv zpub Ltpv Mtpv dgpv Ltub dgub nsec npub suiprivkey wpkh eykt Kvdp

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
// AIP-80, the form Aptos wallets export a private key in.
const AIP80_ED25519_KEY = `ed25519-priv-${HEX_KEY_0X}`;
const AIP80_SECP256K1_KEY = `secp256k1-priv-${HEX_KEY_0X}`;
// Formats checked by their form alone are built from filler characters.
const CARDANO_XPRV = `xprv1${'q'.repeat(160)}`;
const STELLAR_SEED = `S${'A'.repeat(55)}`;
const XRP_KEY = `00${HEX_KEY}`;
// A Cardano asset unit: a 28-byte policy id that starts with 00, then a
// 5-byte name. It has the form of an exported XRP Ledger key.
const CARDANO_UNIT_IN_XRP_KEY_FORM = `00${'ab'.repeat(27)}${Buffer.from(
  'HOSKY',
).toString('hex')}`;
// A Filecoin key as Lotus exports it: hex of a JSON object.
const hexOfJson = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('hex');
const FILECOIN_KEY = hexOfJson({
  Type: 'secp256k1',
  PrivateKey: Buffer.from(HEX_KEY, 'hex').toString('base64'),
});
const FILECOIN_BLS_KEY = hexOfJson({
  Type: 'bls',
  PrivateKey: Buffer.from(HEX_KEY, 'hex').toString('base64'),
});
// The Algorand phrase of the all-zero key, a published test vector.
const ALGORAND_KEY_WORDS = Array(24).fill('abandon').join(' ');
const ALGORAND_PHRASE = `${ALGORAND_KEY_WORDS} invest`;
// TON phrases built from filler words: 23 times the first list word, then a
// word that makes TON's check pass (`clean`, `wood`) or fail (`clerk`). None
// holds a BIP39 phrase or an Algorand key.
const TON_FILLER_WORDS = Array<string>(23).fill('abandon');
const TON_PHRASE = [...TON_FILLER_WORDS, 'clean'].join(' ');
const TON_PHRASE_OTHER = [...TON_FILLER_WORDS, 'wood'].join(' ');
const TON_PHRASE_NEAR_MISS = [...TON_FILLER_WORDS, 'clerk'].join(' ');
// The same on the last list word, for a phrase among other list words: 24
// list words that end in one of the first eight are an Algorand key.
const TON_PHRASE_ON_LAST_WORD = [
  ...Array<string>(23).fill('zoo'),
  'proud',
].join(' ');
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
// The same key as WIF on the other networks the app supports, uncompressed
// and compressed, and its addresses there.
const LITECOIN_WIF = '6u823ozcyt2rjPH8Z2ErsSXJB5PPQwK7VVTwwN4mxLBFrao69XQ';
const LITECOIN_WIF_COMPRESSED =
  'T33ydQRKp4FCW5LCLLUB7deioUMoveiwekdwUwyfRDeGZm76aUjV';
const DOGECOIN_WIF = '6J8csdv3eDrnJcpSEb4shfjMh2JTiG9MKzC1Yfge4Y4GyUsjdM6';
const DOGECOIN_WIF_COMPRESSED =
  'QNcdLVw8fHkixm6NNyN6nVwxKek4u7qrioRbQmjxac5TVoTtZuot';
const TESTNET_WIF = '91avARGdfge8E4tZfYLoxeJ5sGBdNJQH4kvjJoQFacbgwmaKkrx';
const TESTNET_WIF_COMPRESSED =
  'cMahea7zqjxrtgAbB7LSGbcQUr1uX1ojuat9jZodMN87JcbXMTcA';
const LITECOIN_ADDRESS = 'LVuDpNCSSj6pQ7t9Pv6d6sUkLKoqDEVUnJ';
const DOGECOIN_ADDRESS = 'DFpN6QqFfUm3gKNaxN6tNcab1FArL9cZLE';
const TESTNET_ADDRESS = 'mrCDrCybB6J1vRfbwM5hemdJz73FwDBC8r';
// The same key as a Nostr private key (NIP-19), and its public key.
const NOSTR_KEY =
  'nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqsmhltgl';
const NOSTR_PUBLIC_KEY =
  'npub10xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqpkge6d';
// Key 1 as Sui wallets export it: Bech32 of the ed25519 flag and the key.
const SUI_KEY =
  'suiprivkey1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqz82yw0d';
// Key 1 as a Dash WIF (version byte 0xcc), and the Dash address of key 1.
const DASH_WIF = '7qYrzJZWqnyCWMYswFcqaRJypGdVceudXPSxmZKsngN7fyo7aAV';
const DASH_WIF_COMPRESSED =
  'XBHddvWWiMu3nZhhpTXBQWJMmdz5JNKJD85b9fgKAckCT2coW3Y4';
const DASH_ADDRESS = 'XmN7PQYWKn5MJFna5fRYgP6mxT2F7xpekE';

const groupsOf = (text: string, size: number) =>
  text.match(new RegExp(`.{${size}}`, 'g')) ?? [];
// The full-width form of every ASCII character, as some keyboards type it.
const toFullWidth = (text: string) =>
  text.replace(/[!-~]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) + 0xfe_e0),
  );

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
    ['Algorand phrase', ALGORAND_PHRASE],
    ['Algorand phrase after a label', `algo key: ${ALGORAND_PHRASE}`],
    ['Algorand phrase across lines', ALGORAND_PHRASE.split(' ').join('\n')],
    // The first 24 words hold the whole key; the 25th only checks them.
    ['Algorand phrase without its last word', ALGORAND_KEY_WORDS],
    ['Algorand phrase with a wrong last word', `${ALGORAND_KEY_WORDS} zoo`],
    [
      'numbered phrase',
      MNEMONIC_12.split(' ')
        .map((word, index) => `${index + 1}. ${word}`)
        .join('\n'),
    ],
    ['TON phrase', TON_PHRASE],
    ['another TON phrase', TON_PHRASE_OTHER],
    ['TON phrase in upper case', TON_PHRASE.toUpperCase()],
    ['TON phrase across lines', TON_PHRASE.split(' ').join('\n')],
    ['TON phrase after a label', `ton wallet: ${TON_PHRASE}`],
    // The label's words are on the list too, so the phrase is one of four
    // windows.
    [
      'TON phrase after list words',
      `private seed phrase ${TON_PHRASE_ON_LAST_WORD}`,
    ],
    [
      'TON phrase before list words',
      `${TON_PHRASE_ON_LAST_WORD} private seed phrase`,
    ],
    ['TON phrase in quotes', `"${TON_PHRASE}"`],
    [
      'numbered TON phrase',
      TON_PHRASE.split(' ')
        .map((word, index) => `${index + 1}. ${word}`)
        .join('\n'),
    ],
    [
      'phrase numbered on one line',
      MNEMONIC_12.split(' ')
        .map((word, index) => `${index + 1}. ${word}`)
        .join(' '),
    ],
    [
      'phrase numbered with parentheses',
      MNEMONIC_12_OTHER.split(' ')
        .map((word, index) => `${index + 1}) ${word}`)
        .join('\n'),
    ],
    [
      'phrase as a list with dashes',
      MNEMONIC_12.split(' ')
        .map((word) => `- ${word}`)
        .join('\n'),
    ],
    [
      'phrase with bullets',
      MNEMONIC_12_OTHER.split(' ')
        .map((word) => `\u2022 ${word}`)
        .join(' '),
    ],
    [
      'phrase in mixed case',
      MNEMONIC_12_OTHER.split(' ')
        .map((word, index) =>
          index % 2
            ? word.toUpperCase()
            : `${word[0].toUpperCase()}${word.slice(1)}`,
        )
        .join(' '),
    ],
    ['phrase in full-width letters', toFullWidth(MNEMONIC_12_OTHER)],
    [
      'phrase with a zero-width joiner in a word',
      MNEMONIC_12.replace('about', 'ab\u200dout'),
    ],
    // Invisible characters between the words.
    [
      'phrase with zero-width spaces between its words',
      MNEMONIC_12.split(' ').join('\u200b'),
    ],
    [
      'phrase with word joiners between its words',
      MNEMONIC_12_OTHER.split(' ').join('\u2060'),
    ],
    [
      'phrase with soft hyphens between its words',
      MNEMONIC_24.split(' ').join('\u00ad'),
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
    ['key after a label and a space', `PRIVATE_KEY =${HEX_KEY_0X}`],
    ['key after a label, spaces around the sign', `PRIVATE_KEY = ${HEX_KEY}`],
    [
      'key after a label, space after the sign',
      `PRIVATE_KEY= ${WIF_COMPRESSED}`,
    ],
    ['key after a bare sign', `=${WIF_COMPRESSED}`],
    ['key after a dotted label', `wallet.key=${HEX_KEY}`],
    ['WIF key in quotes', `'${WIF_COMPRESSED}'`],
    ['extended private key', XPRV],
    ...['yprv', 'zprv', 'tprv', 'uprv', 'vprv'].map((prefix) => [
      `${prefix} extended private key`,
      `${prefix}${XPRV.slice(4)}`,
    ]),
    ...['Ltpv', 'Mtpv', 'dgpv'].map((prefix) => [
      `${prefix} extended private key`,
      `${prefix}${XPRV.slice(4)}`,
    ]),
    ['Cardano extended private key', CARDANO_XPRV],
    ['Cardano extended private key after a label', `xprv: ${CARDANO_XPRV}`],
    ['XRP private key', XRP_KEY],
    ['XRP private key with hex letters', `00${'AB'.repeat(32)}`],
    ['XRP private key in an env line', `XRP_SECRET=${XRP_KEY}`],
    // Search text in that form is withheld also when it is a Cardano asset
    // unit: nothing in the text tells the two apart.
    ['Cardano asset unit in the XRP key form', CARDANO_UNIT_IN_XRP_KEY_FORM],
    ['Stellar secret seed', STELLAR_SEED],
    ['Stellar secret seed in quotes', `"${STELLAR_SEED}"`],
    ['Filecoin exported key', FILECOIN_KEY],
    ['Filecoin exported key with 0x', `0x${FILECOIN_KEY}`],
    ['Filecoin exported key in upper case', FILECOIN_KEY.toUpperCase()],
    // The shortest export: a BLS key, 74 bytes of JSON.
    ['Filecoin exported BLS key', FILECOIN_BLS_KEY],
    ['hex key with an upper-case 0X', `0X${HEX_KEY}`],
    ['AIP-80 key with an upper-case 0X', `ed25519-priv-0X${HEX_KEY}`],
    ['Solana exported key', SOLANA_KEY],
    ['Solana exported key with leading zero bytes', SOLANA_KEY_LEADING_ZEROS],
    ['Solana exported key after a label', `secret key: ${SOLANA_KEY}`],
    ['NEAR exported key', `ed25519:${SOLANA_KEY}`],
    ['Aptos AIP-80 key', AIP80_ED25519_KEY],
    ['Aptos AIP-80 secp256k1 key', AIP80_SECP256K1_KEY],
    ['AIP-80 key in upper-case hex', `ed25519-priv-0x${'AB'.repeat(32)}`],
    ['AIP-80 key without 0x', `ed25519-priv-${HEX_KEY}`],
    ['AIP-80 key after a label', `aptos key: ${AIP80_ED25519_KEY}`],
    ['AIP-80 key in quotes', `"${AIP80_SECP256K1_KEY}"`],
    ['AIP-80 key in a JSON field', `{"privateKey":"${AIP80_ED25519_KEY}"}`],
    ['AIP-80 key in an env line', `APTOS_PRIVATE_KEY=${AIP80_ED25519_KEY}`],
    [
      'AIP-80 key after a label, spaces around the sign',
      `PRIVATE_KEY = ${AIP80_SECP256K1_KEY}`,
    ],
    ['Litecoin WIF key', LITECOIN_WIF],
    ['compressed Litecoin WIF key', LITECOIN_WIF_COMPRESSED],
    ['Dogecoin WIF key', DOGECOIN_WIF],
    ['compressed Dogecoin WIF key', DOGECOIN_WIF_COMPRESSED],
    ['testnet WIF key', TESTNET_WIF],
    ['compressed testnet WIF key', TESTNET_WIF_COMPRESSED],
    ['Litecoin WIF key in an env line', `LTC_KEY=${LITECOIN_WIF_COMPRESSED}`],
    ['Nostr private key', NOSTR_KEY],
    ['Nostr private key in upper case', NOSTR_KEY.toUpperCase()],
    ['Nostr private key after a label', `nostr key: ${NOSTR_KEY}`],
    // A label and a colon with no space between them
    ['key after a label and a colon', `privateKey:${HEX_KEY_0X}`],
    ['WIF key after a label and a colon', `PRIVATE_KEY:${WIF_COMPRESSED}`],
    ['key after a dotted label and a colon', `wallet.key:${HEX_KEY}`],
    ['key after a label, space before the colon', `privateKey :${HEX_KEY}`],
    ['key after a bare colon', `:${WIF_UNCOMPRESSED}`],
    ['key in an object without quotes', `{privateKey:${HEX_KEY_0X}}`],
    ['key after a quoted label', `"privateKey":${HEX_KEY_0X}`],
    ['key after a single-quoted label', `'privateKey':'${HEX_KEY}'`],
    ['key in a JSON field, space after the colon', `{"key": "${HEX_KEY}"}`],
    ['AIP-80 key after a label and a colon', `aptos:${AIP80_ED25519_KEY}`],
    ['Solana exported key after a label and a colon', `secret:${SOLANA_KEY}`],
    ['Nostr private key after a label and a colon', `nsec:${NOSTR_KEY}`],
    [
      'Litecoin WIF key in a JSON field',
      `{"privateKey":"${LITECOIN_WIF_COMPRESSED}"}`,
    ],
    ['XRP private key after a label and a colon', `xrp:${XRP_KEY}`],
    ['Stellar secret seed after a label and a colon', `seed:${STELLAR_SEED}`],
    ['key after a label and a colon in an env line', `KEY=hex:${HEX_KEY}`],
    // Text a link check cannot encode is still read in pieces.
    ['key next to a lone surrogate', `x\uD83D=${HEX_KEY_0X}`],
    // A transaction hash has the shape of a raw key, and no search takes one.
    ['transaction hash', `0x${'1234567890abcdef'.repeat(4)}`],
    ['Sui private key', SUI_KEY],
    ['Sui private key in upper case', SUI_KEY.toUpperCase()],
    ['Sui private key after a label and a colon', `sui:${SUI_KEY}`],
    // Every character other than an ASCII letter or digit separates, except
    // those of a format or of a link.
    ['key in typographic quotes', `“${HEX_KEY_0X}”`],
    ['WIF key in single typographic quotes', `‘${WIF_COMPRESSED}’`],
    ['Stellar secret seed in guillemets', `«${STELLAR_SEED}»`],
    ['WIF key in corner brackets', `「${WIF_COMPRESSED}」`],
    ['key in full-width parentheses', `（${HEX_KEY}）`],
    ['key after a label and a full-width colon', `私钥：${HEX_KEY_0X}`],
    ['key right after a label in another script', `私钥${HEX_KEY_0X}`],
    ['key and a full-width comma', `${HEX_KEY}，`],
    ['key and a full stop', `private key: ${HEX_KEY}.`],
    ['WIF key and an exclamation mark', `my key is ${WIF_COMPRESSED}!`],
    ['key and a question mark', `is this a key ${HEX_KEY_0X}?`],
    ['Solana exported key and an ellipsis', `${SOLANA_KEY}…`],
    ['Nostr private key and three dots', `${NOSTR_KEY}...`],
    ['key and an ideographic full stop', `${HEX_KEY}。`],
    ['Aptos AIP-80 key and a full stop', `${AIP80_ED25519_KEY}.`],
    ['NEAR exported key in typographic quotes', `“ed25519:${SOLANA_KEY}”`],
    ['key after a zero-width space', `privateKey:​${HEX_KEY}`],
    ['key after a label and an underscore', `PRIVATE_KEY_${HEX_KEY}`],
    ['WIF key after a pipe', `key|${WIF_COMPRESSED}`],
    ['Cardano extended private key in upper case', CARDANO_XPRV.toUpperCase()],
    ['Dash WIF key', DASH_WIF],
    ['compressed Dash WIF key', DASH_WIF_COMPRESSED],
    // Several labels in a row, and labels with digits, `_` or `.` in them.
    ['key after two labels', `wallet:privateKey:${HEX_KEY_0X}`],
    ['key after a numbered label', `key_1:${HEX_KEY_0X}`],
    ['WIF key after a numbered label', `PRIVATE_KEY_2:${WIF_COMPRESSED}`],
    ['key after a dotted numbered label', `wallet.0:${HEX_KEY}`],
    // A key in a path, such as an output descriptor.
    ['BTC extended private key in a descriptor', `wpkh(${XPRV}/84h/0h/0h/0/*)`],
    ['WIF key after a slash', `keys/${WIF_COMPRESSED}`],
    // Hex written in groups.
    ['key in bytes with colons', groupsOf(HEX_KEY, 2).join(':')],
    ['key in bytes with spaces', groupsOf(HEX_KEY_0X.slice(2), 2).join(' ')],
    ['key in groups of four', `0x${groupsOf(HEX_KEY, 4).join(' ')}`],
    [
      'key as a list of bytes',
      `{${groupsOf(HEX_KEY, 2)
        .map((byte) => `0x${byte}`)
        .join(', ')}}`,
    ],
    ['128 hex key in groups of eight', groupsOf(HEX_128, 8).join(' ')],
    ['key in halves on two lines', groupsOf(HEX_KEY, 32).join('\n')],
    ['key in bytes after a label', `key: ${groupsOf(HEX_KEY, 2).join(':')}`],
    // Read in a plain form: full-width characters, invisible characters.
    ['key in full-width characters', toFullWidth(HEX_KEY_0X)],
    ['WIF key in full-width characters', toFullWidth(WIF_COMPRESSED)],
    [
      'key with a zero-width space in it',
      `${HEX_KEY_0X.slice(0, 30)}\u200b${HEX_KEY_0X.slice(30)}`,
    ],
    [
      'WIF key with a soft hyphen in it',
      `${WIF_COMPRESSED.slice(0, 20)}\u00ad${WIF_COMPRESSED.slice(20)}`,
    ],
    ['key after a byte order mark', `\ufeff${HEX_KEY}`],
    [
      'key after a numbered label and a full-width colon',
      `key_1\uff1a${HEX_KEY}`,
    ],
    ['key after a word and a zero-width space', `key\u200b${HEX_KEY}`],
    ['key after a word and a byte order mark', `key\ufeff${HEX_KEY}`],
    // A hyphen or a colon next to a key, and an address before one.
    ['key after a hyphenated label', `private-key-${HEX_KEY}`],
    ['0x key after a numbered hyphenated label', `key-1-${HEX_KEY_0X}`],
    ['WIF key after a hyphenated label', `btc-wif-${WIF_COMPRESSED}`],
    ['key and a colon', `${HEX_KEY_0X}:`],
    ['key after a label of 100 letters', `${'a'.repeat(100)}:${HEX_KEY}`],
    [
      'key after a long hyphenated label',
      `${'field-'.repeat(20)}key-${HEX_KEY_0X}`,
    ],
    ['key after labels with a double colon between', `a-::key:${HEX_KEY}`],
    [
      'key after an address and a colon',
      `0x63ac73816EeB38514DaE6c46008baf55f1c59C9e:${HEX_KEY_0X}`,
    ],
    ['XRP key in a path', `keys/${XRP_KEY}`],
    // A word joined to the end of a key.
    ['key and a word after a colon', `${HEX_KEY}:memo`],
    [
      'key and an address after a colon',
      `${HEX_KEY_0X}:0x63ac73816EeB38514DaE6c46008baf55f1c59C9e`,
    ],
    ['WIF key and a word after a hyphen', `${WIF_COMPRESSED}-wallet`],
    ['WIF key after a label, a word after it', `key: ${WIF_COMPRESSED}-wallet`],
    [
      'key after a hyphenated label, a word after it',
      `private-key-${HEX_KEY}:memo`,
    ],
    ['AIP-80 key and a word after a colon', `${AIP80_ED25519_KEY}:memo`],
    // Words joined after a key by a hyphen and then a colon.
    ['key, a word after a hyphen and a colon', `${HEX_KEY}-wallet:backup`],
    [
      '0x key, a word after a hyphen and a colon',
      `${HEX_KEY_0X}-wallet:backup`,
    ],
    [
      'WIF key, a word after a hyphen and a colon',
      `${WIF_COMPRESSED}-wallet:backup`,
    ],
    [
      'key after a label, a word after a hyphen and a colon',
      `key: ${HEX_KEY}-wallet:backup`,
    ],
    ['key, a letter after a hyphen and a colon', `${HEX_KEY}-a:b`],
    ['key, a digit after a hyphen and a colon', `${HEX_KEY}-1:2`],
    ['key, a word after a hyphen and two colons', `${HEX_KEY}-wallet:backup:x`],
    ['key between hyphenated words', `a-${HEX_KEY}-wallet:backup`],
    ['WIF key, two words after hyphens and a colon', `${WIF_COMPRESSED}-a-b:c`],
    [
      'AIP-80 key, a word after a hyphen and a colon',
      `${AIP80_ED25519_KEY}-wallet:backup`,
    ],
    [
      'AIP-80 key after a hyphenated label, a word after a hyphen and a colon',
      `private-key-${AIP80_ED25519_KEY}-wallet:memo`,
    ],
    // A key first in a path, or after an empty segment.
    ['key and a slash', `${HEX_KEY}/`],
    ['key after a slash', `/${HEX_KEY_0X}`],
    ['key after two slashes', `a//${HEX_KEY_0X}`],
    // A digit and a colon before a key, other than a TON raw address.
    ['key after a digit and a colon', `1:${HEX_KEY}`],
    ['0x key after a digit and a colon', `1:${HEX_KEY_0X}`],
    ['WIF key after a number and a colon', `12:${WIF_COMPRESSED}`],
    ['WIF key after a zero and a colon', `0:${WIF_COMPRESSED}`],
    ['WIF key after a label and -1:', `key:-1:${WIF_COMPRESSED}`],
    // Read like the bare 32-byte hex in them.
    ['transaction output (txid:index)', `${'9f'.repeat(32)}:0`],
    ['an Aptos CAIP account id', `aptos:1:0x${'0'.repeat(63)}1`],
    // A key in bytes beside other bytes across a spaced link character.
    [
      'key in bytes, a slash and other bytes',
      `${groupsOf(HEX_KEY, 2).join(':')} / ab:cd:ef:01`,
    ],
    [
      'other bytes, a slash and a key in bytes',
      `ab:cd / ${groupsOf(HEX_KEY, 2).join(':')}`,
    ],
    [
      'key in bytes, an ampersand and other bytes',
      `${groupsOf(HEX_KEY, 2).join(':')} & ab:cd`,
    ],
    [
      'key in groups of four, an equals sign and more groups',
      `${groupsOf(HEX_KEY, 4).join(' ')} = abcd ef01`,
    ],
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
    ['a NEAR public key', `ed25519:${base58OfBytes(32, 0xff)}`],
    ['an extended public key', XPUB],
    ['a zpub', `zpub${XPUB.slice(4)}`],
    ['an extended private key cut short', XPRV.slice(0, 100)],
    ['a Litecoin extended public key', `Ltub${XPUB.slice(4)}`],
    ['a Dogecoin extended public key', `dgub${XPUB.slice(4)}`],
    ['a Cardano extended public key', `xpub1${'q'.repeat(160)}`],
    ['a Cardano extended private key cut short', CARDANO_XPRV.slice(0, 100)],
    ['a Cardano address', `addr1${'q'.repeat(98)}`],
    // 33 bytes in hex are a public key when they start with 02, 03 or ED.
    ['a compressed public key', `02${HEX_KEY}`],
    ['another compressed public key', `03${'AB'.repeat(32)}`],
    ['an XRP Ledger ed25519 public key', `ED${'AB'.repeat(32)}`],
    ['an XRP private key cut short', XRP_KEY.slice(0, 65)],
    ['a Stellar account id', `G${'A'.repeat(55)}`],
    ['a Stellar contract id', `C${'A'.repeat(55)}`],
    ['a Stellar secret seed cut short', STELLAR_SEED.slice(0, 55)],
    ['a Stellar secret seed in lower case', STELLAR_SEED.toLowerCase()],
    ['160 hex characters that are no JSON', 'ab'.repeat(80)],
    [
      'hex of JSON without a private key',
      hexOfJson({ Type: 'secp256k1', PublicKey: 'A'.repeat(60) }),
    ],
    // An Algorand key is 24 list words that hold 32 bytes and no more.
    [
      '24 list words that hold more than a key',
      Array(24).fill('zoo').join(' '),
    ],
    ['23 list words', Array(23).fill('abandon').join(' ')],
    // A TON phrase needs TON's check to pass.
    ['24 list words that fail the TON check', TON_PHRASE_NEAR_MISS],
    ['a TON phrase without its last word', TON_FILLER_WORDS.join(' ')],
    [
      'a TON phrase with a word outside the list in it',
      TON_PHRASE.replace('abandon abandon clean', 'abandon onekey clean'),
    ],
    [
      '25 words with one outside the list',
      `${Array(23).fill('abandon').join(' ')} onekey invest`,
    ],
    ['a Tron address', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'],
    [
      'a Sui coin type',
      '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    ],
    ['a TON raw address', `0:${HEX_KEY}`],
    ['an IBC denom', `ibc/${HEX_KEY.toUpperCase()}`],
    ['63 hex characters', `0x${'0'.repeat(62)}1`],
    ['a short Aptos address', '0x1'],
    ['an Aptos coin type', '0x1::aptos_coin::AptosCoin'],
    ['an AIP-80 prefix alone', 'ed25519-priv-'],
    ['an AIP-80 key cut short', `ed25519-priv-0x${'0'.repeat(62)}1`],
    ['an AIP-80 key with a character too many', `${AIP80_ED25519_KEY}0`],
    ['a domain name', 'vitalik.eth'],
    ['a URL', 'https://app.uniswap.org/swap'],
    ['an assignment without a key', 'slippage=0.5'],
    // Links the app itself builds for a transaction (useReplaceTx).
    [
      'a link with a transaction id in its query',
      `https://www.f2pool.com/user/tx-acc?from=onekey&txid=${HEX_KEY}`,
    ],
    [
      'a link without a scheme with a transaction id',
      `www.f2pool.com/user/tx-acc?query=${HEX_KEY}`,
    ],
    ['a link to a transaction', `https://mempool.space/tx/${HEX_KEY}`],
    ['an explorer search link', `https://etherscan.io/search?q=${HEX_KEY_0X}`],
    ['an address in quotes', '"0x63ac73816EeB38514DaE6c46008baf55f1c59C9e"'],
    ['a Litecoin address', LITECOIN_ADDRESS],
    ['a Dogecoin address', DOGECOIN_ADDRESS],
    ['a testnet address', TESTNET_ADDRESS],
    // The form of a WIF key, but its checksum does not hold.
    [
      'a Litecoin WIF key with one character changed',
      `${LITECOIN_WIF_COMPRESSED.slice(0, -1)}W`,
    ],
    ['a Nostr public key', NOSTR_PUBLIC_KEY],
    ['a Nostr private key cut short', NOSTR_KEY.slice(0, 62)],
    ['an address after a label and a colon', `address:${LITECOIN_ADDRESS}`],
    ['a TON masterchain raw address', `-1:${HEX_KEY}`],
    ['a Move type with a named address', 'std::string::String'],
    ['a chain id', 'eip155:1'],
    ['a time of day', '12:30'],
    ['a lone surrogate after a label', 'PRIVATE_KEY=\uD83D'],
    ['a Sui private key cut short', SUI_KEY.slice(0, -1)],
    ['a link and a full stop', `https://mempool.space/tx/${HEX_KEY}.`],
    [
      'a link in typographic quotes',
      `“https://etherscan.io/search?q=${HEX_KEY_0X}”`,
    ],
    [
      'a Sui coin type and a full stop',
      '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC.',
    ],
    ['a TON raw address in corner brackets', `「0:${HEX_KEY}」`],
    ['an IBC denom in typographic quotes', `“ibc/${HEX_KEY.toUpperCase()}”`],
    [
      'an address and a full stop',
      'send it to 0x63ac73816EeB38514DaE6c46008baf55f1c59C9e.',
    ],
    [
      'a NEAR public key and a full stop',
      `ed25519:${base58OfBytes(32, 0xff)}.`,
    ],
    ['a question in another script', '比特币价格？'],
    ['a Dash address', DASH_ADDRESS],
    [
      'a Dash WIF key with one character changed',
      `${DASH_WIF_COMPRESSED.slice(0, -1)}5`,
    ],
    [
      'a CAIP account id',
      'eip155:1:0x63ac73816EeB38514DaE6c46008baf55f1c59C9e',
    ],
    ['a TON raw address after a label', `ton:0:${HEX_KEY}`],
    ['a full IPv6 address', '2001:0db8:85a3:0000:0000:8a2e:0370:7334'],
    ['a time with seconds', '12:30:45'],
    ['a date and a time', '2026-12-16 12:30:45'],
    ['words that are hex', 'dead beef cafe babe face fade'],
    ['a list of numbers', '10, 20, 30, 40, 50'],
    // 33 bytes: a public key, also when printed in bytes.
    ['a public key in bytes', groupsOf(`02${HEX_KEY}`, 2).join(':')],
    [
      'an uncompressed public key in bytes',
      groupsOf(`04${HEX_128}`, 2).join(':'),
    ],
    ['an IBC denom after a label', `denom:ibc/${HEX_KEY.toUpperCase()}`],
    ['a factory denom', 'factory/osmo1abc/uatom'],
    ['a Dash address in full-width characters', toFullWidth(DASH_ADDRESS)],
  ])('searches %s', (_, input) => {
    expect(isWalletSecretSearchInput(input)).toBe(false);
  });

  it('searches undefined input', () => {
    expect(isWalletSecretSearchInput(undefined)).toBe(false);
  });

  describe('TON phrase check', () => {
    const hashing = jest.mocked(pbkdf2);
    const listWords = wordlists.english;
    // A phrase no other test has checked, so its result is not remembered yet.
    const freshWords = (word: string) => [
      ...Array<string>(23).fill(word),
      'zoo',
    ];

    beforeEach(() => hashing.mockClear());

    // Every eighth list word after the filler words, and every eighth before
    // them: 512 phrases, of which TON's check passes three. The timeout allows
    // for a slow runner.
    it('agrees with the import flow on which words are a TON phrase', async () => {
      const samples = listWords
        .filter((_, index) => index % 8 === 0)
        .flatMap((word) => [
          [...TON_FILLER_WORDS, word],
          [word, ...TON_FILLER_WORDS],
        ]);
      const expected = await Promise.all(
        samples.map((words) => tonValidateMnemonicFn(words)),
      );
      expect(samples.map(isTonRecoveryPhraseWords)).toEqual(expected);
      expect(expected.filter(Boolean)).toHaveLength(3);
      // Like the import flow, it takes list words only.
      const offList = [...Array<string>(23).fill('abandon'), 'onekey'];
      await expect(tonValidateMnemonicFn(offList)).resolves.toBe(false);
      hashing.mockClear();
      expect(isTonRecoveryPhraseWords(offList)).toBe(false);
      expect(hashing).not.toHaveBeenCalled();
      await expect(
        Promise.all(
          [
            TON_PHRASE,
            TON_PHRASE_OTHER,
            TON_PHRASE_ON_LAST_WORD,
            TON_PHRASE_NEAR_MISS,
          ].map((phrase) => tonValidateMnemonicFn(phrase.split(' '))),
        ),
      ).resolves.toEqual([true, true, true, false]);
    }, 30_000);

    it('hashes no text without 24 list words in a row', () => {
      const inputs = [
        'how to add a custom network',
        MNEMONIC_12,
        MNEMONIC_24,
        ALGORAND_PHRASE,
        TON_FILLER_WORDS.join(' '),
        `${TON_FILLER_WORDS.join(' ')} onekey clean`,
        Array(40).fill('what should you check when your swap').join(' '),
      ];
      inputs.forEach((input) => isWalletSecretSearchInput(input));
      expect(hashing).not.toHaveBeenCalled();
    });

    it('hashes the same words once', () => {
      const input = freshWords('able').join(' ');
      expect(isWalletSecretSearchInput(input)).toBe(false);
      expect(hashing).toHaveBeenCalledTimes(1);
      expect(isWalletSecretSearchInput(`  ${input.toUpperCase()}\n`)).toBe(
        false,
      );
      expect(isWalletSecretSearchInput(input)).toBe(false);
      expect(hashing).toHaveBeenCalledTimes(1);
    });

    it('checks every window of 31 list words in a row', () => {
      // Eight windows, each with other words.
      const words = [
        ...listWords.slice(100, 108),
        ...Array<string>(23).fill('zoo'),
      ];
      expect(isWalletSecretSearchInput(words.join(' '))).toBe(false);
      expect(hashing).toHaveBeenCalledTimes(8);
      // A phrase in the last of them is found.
      hashing.mockClear();
      expect(
        isWalletSecretSearchInput(
          [
            ...listWords.slice(400, 407),
            ...TON_PHRASE_ON_LAST_WORD.split(' '),
          ].join(' '),
        ),
      ).toBe(true);
      expect(hashing).toHaveBeenCalledTimes(8);
    });

    it('withholds more list words in a row than it checks, without hashing', () => {
      // Nine windows: the same one nine times, then nine different ones.
      expect(isWalletSecretSearchInput(Array(32).fill('zoo').join(' '))).toBe(
        true,
      );
      expect(
        isWalletSecretSearchInput(
          [...listWords.slice(100, 108), ...Array<string>(24).fill('zoo')].join(
            ' ',
          ),
        ),
      ).toBe(true);
      // Nine windows in two runs of list words.
      expect(
        isWalletSecretSearchInput(
          `${Array(27).fill('zoo').join(' ')} onekey ${Array(28)
            .fill('zoo')
            .join(' ')}`,
        ),
      ).toBe(true);
      expect(hashing).not.toHaveBeenCalled();
    });
  });

  describe('long paste', () => {
    // 3,250 words of 3 to 8 letters, some of them on the BIP39 list.
    const ORDINARY_PASTE = Array(250)
      .fill(
        'what should you check when your token swap order does not arrive today',
      )
      .join(' ');

    // Every lookup of a word on the list one by one, as a window check makes.
    const countLookUps = (input: string) => {
      const lookUps = jest.spyOn(wordlists.english, 'indexOf');
      try {
        return {
          result: isWalletSecretSearchInput(input),
          lookUps: lookUps.mock.calls.length,
        };
      } finally {
        lookUps.mockRestore();
      }
    };

    it('checks no window of ordinary words', () => {
      expect(countLookUps(ORDINARY_PASTE)).toEqual({
        result: false,
        lookUps: 0,
      });
    });

    it('withholds a long run of list words without checking its windows', () => {
      expect(countLookUps(Array(3000).fill('zoo').join(' '))).toEqual({
        result: true,
        lookUps: 0,
      });
    });

    it('still finds a phrase in a long paste', () => {
      expect(
        isWalletSecretSearchInput(
          `${ORDINARY_PASTE}\n${MNEMONIC_12}\n${ORDINARY_PASTE}`,
        ),
      ).toBe(true);
      expect(
        isWalletSecretSearchInput(`${ORDINARY_PASTE} ${ALGORAND_PHRASE}`),
      ).toBe(true);
      expect(
        isWalletSecretSearchInput(`${ORDINARY_PASTE} ${HEX_KEY_0X}.`),
      ).toBe(true);
    });
  });

  // Every label form and separator around every key format, and around public
  // values. The key, label length and phrase matrices were also run on
  // 79bcfef896, 0ec5f3d811, f5bb61dc27, 7e7fe5824b, 93314ebc61, f375871e85 and
  // de2c6e0543: everything those withheld is still withheld.
  describe('label and separator matrix', () => {
    const LABELS = [
      '',
      'key',
      'privateKey',
      'PRIVATE_KEY',
      'key1',
      'key_1',
      'KEY_2',
      'wallet.key',
      'wallet.0',
      'account_1.key',
      'private-key',
      'key-1',
      'wallet:privateKey',
      'a.b_c-d:e',
      '"privateKey"',
      "'key'",
      // Long labels, read in one go.
      'a'.repeat(100),
      `${'field-'.repeat(20)}key`,
      // Invisible characters inside a label.
      'private\u200bKey',
      'PRIVATE\u00ad_KEY',
      'key\u2060_1',
      '\ufeffkey',
    ];
    const SEPARATORS: [string, string][] = [
      [':', ''],
      [': ', ''],
      [' :', ''],
      [' : ', ''],
      ['=', ''],
      [' = ', ''],
      [':"', '"'],
      ['="', '"'],
      [": '", "'"],
      ['\uff1a', ''],
      [' ', ''],
      ['\n', ''],
      ['\t', ''],
      [': ', '.'],
      ['=', ','],
      [' ', '!'],
      [' - ', ''],
      [' ', ':'],
      [': ', '-'],
    ];
    // A hyphen or an invisible character between a label and a key. Public
    // values are not read with these: a word joined to a value reads as a
    // label (`key-0:…` before a TON raw address), as it did before.
    const KEY_ONLY_SEPARATORS: [string, string][] = [
      ['-', ''],
      ['\u200b', ''],
      [':\u200b', ''],
      [' \u200b', ''],
      ['\u200c', ''],
      ['\u2060', ''],
      ['\ufeff', ''],
      ['\u00ad', ''],
      ['\u200e', ''],
      // A word joined to the end of a key, and a slash before or after it.
      [':', ':memo'],
      ['=', '-wallet'],
      ['-', '-wallet:backup'],
      [': ', '/'],
      [' /', ''],
    ];
    const inMatrix = (
      value: string,
      separators: [string, string][] = SEPARATORS,
      labels: string[] = LABELS,
    ) =>
      labels.flatMap((label) =>
        separators.map(([open, close]) => `${label}${open}${value}${close}`),
      );
    // Two 32-hex values joined by a link character: with no space they are
    // ids in a link and stay searchable, with a space they are read as a key
    // in halves, whatever they are.
    const ID_A = 'a1'.repeat(16);
    const ID_B = 'b2'.repeat(16);
    const LINK_JOINS = ['/', '#', '&', '=', '?', '@'];
    const KEY_IN_BYTES = groupsOf(HEX_KEY, 2).join(':');

    const KEYS: [string, string][] = [
      ['a hex', HEX_KEY],
      ['a 0x hex', HEX_KEY_0X],
      ['a 0X hex', `0X${HEX_KEY}`],
      ['a WIF', WIF_UNCOMPRESSED],
      ['a compressed WIF', WIF_COMPRESSED],
      ['a Litecoin WIF', LITECOIN_WIF_COMPRESSED],
      ['a Dogecoin WIF', DOGECOIN_WIF],
      ['a testnet WIF', TESTNET_WIF_COMPRESSED],
      ['a Dash WIF', DASH_WIF_COMPRESSED],
      ['a 128 hex', HEX_128],
      ['an extended private', XPRV],
      ['a Cardano extended private', CARDANO_XPRV],
      ['an XRP', XRP_KEY],
      ['a Stellar', STELLAR_SEED],
      ['a Filecoin', FILECOIN_KEY],
      ['a Solana', SOLANA_KEY],
      ['a NEAR', `ed25519:${SOLANA_KEY}`],
      ['an AIP-80', AIP80_ED25519_KEY],
      ['an AIP-80 secp256k1', AIP80_SECP256K1_KEY],
      ['a Nostr', NOSTR_KEY],
      ['a Sui', SUI_KEY],
      ...LINK_JOINS.flatMap((join): [string, string][] =>
        [` ${join} `, ` ${join}`, `${join} `].flatMap(
          (spaced): [string, string][] => [
            [`a hex in halves with "${spaced}"`, `${ID_A}${spaced}${ID_B}`],
            // Hex of the same group width beside a key in bytes.
            [
              `a hex in bytes, then "${spaced}" and other bytes,`,
              `${KEY_IN_BYTES}${spaced}ab:cd:ef:01`,
            ],
            [
              `a hex in bytes, after other bytes and "${spaced}",`,
              `ab:cd${spaced}${KEY_IN_BYTES}`,
            ],
          ],
        ),
      ),
    ];
    it.each(KEYS)(
      'withholds %s key after every label and separator',
      (_, key) => {
        expect(
          inMatrix(key, [...SEPARATORS, ...KEY_ONLY_SEPARATORS]).filter(
            (input) => !isWalletSecretSearchInput(input),
          ),
        ).toEqual([]);
      },
    );

    // Labels of 1 to 1,000 characters: letters, hyphenated words, and a
    // digit before words.
    const sized = (pattern: string, length: number) =>
      pattern
        .repeat(Math.ceil(length / pattern.length))
        .slice(0, length)
        .replace(/-$/, 'k');
    const LENGTH_LABELS = [1, 63, 64, 65, 128, 1000].flatMap((length) => [
      sized('privateKey', length),
      sized('private-key-', length),
      sized('1-private-key-', length),
    ]);
    it.each(KEYS)('withholds %s key after labels of every length', (_, key) => {
      expect(
        inMatrix(
          key,
          [...SEPARATORS, ...KEY_ONLY_SEPARATORS],
          LENGTH_LABELS,
        ).filter((input) => !isWalletSecretSearchInput(input)),
      ).toEqual([]);
    });

    const WORD_SEPARATORS = [
      ' ',
      '\n',
      '\u3000',
      '\u200b',
      '\u200c',
      '\u200d',
      '\u2060',
      '\ufeff',
      '\u00ad',
      '\u200e',
      ' \u200b',
      '\u200b\n',
    ];
    const PHRASE_LABELS = ['', 'seed: ', 'mnemonic=', 'seed\u200b: ', '1. '];
    it.each([
      ['a BIP39', MNEMONIC_12],
      ['a 24-word BIP39', MNEMONIC_24],
      ['a TON', TON_PHRASE],
      ['an Algorand', ALGORAND_PHRASE],
    ])(
      'withholds %s phrase with every word separator and label',
      (_, phrase) => {
        const inputs = PHRASE_LABELS.flatMap((label) =>
          WORD_SEPARATORS.map(
            (separator) => `${label}${phrase.split(' ').join(separator)}`,
          ),
        );
        expect(
          inputs.filter((input) => !isWalletSecretSearchInput(input)),
        ).toEqual([]);
      },
    );

    it.each([
      ['an EVM address', '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e'],
      ['a BTC address', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
      ['a Litecoin address', LITECOIN_ADDRESS],
      ['a Dash address', DASH_ADDRESS],
      ['a Solana address', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
      ['a TON raw address', `0:${HEX_KEY}`],
      ['a TON masterchain raw address', `-1:${HEX_KEY}`],
      [
        'a Sui coin type',
        '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
      ],
      ['an IBC denom', `ibc/${HEX_KEY.toUpperCase()}`],
      ['an extended public key', XPUB],
      ['a Nostr public key', NOSTR_PUBLIC_KEY],
      ['a NEAR public key', `ed25519:${base58OfBytes(32, 0xff)}`],
      ['a Stellar account id', `G${'A'.repeat(55)}`],
      ['a Tron address', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'],
      ...LINK_JOINS.map((join): [string, string] => [
        `two ids joined by "${join}"`,
        `${ID_A}${join}${ID_B}`,
      ]),
    ])('searches %s after every label and separator', (_, value) => {
      expect(
        inMatrix(value).filter((input) => isWalletSecretSearchInput(input)),
      ).toEqual([]);
    });
  });

  // Public values that stay searchable, kept against the rules that read
  // labels, hex in groups and invisible characters. Also run on 79bcfef896,
  // 0ec5f3d811, f5bb61dc27, 7e7fe5824b, 93314ebc61, f375871e85 and de2c6e0543.
  describe('public values', () => {
    const TX_HASH = `0x${'9f'.repeat(32)}`;
    const SIGNATURE = base58OfBytes(64, 0x11);
    const PAGE_ID = 'a1'.repeat(16);
    const BLOCK_ID = 'b2'.repeat(16);
    const VIEW_ID = 'c3'.repeat(16);
    const EVM_ADDRESS = '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e';
    const EVM_ADDRESS_2 = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
    const SOLANA_ADDRESS = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

    it.each([
      // Explorer links with transaction hashes and signatures.
      ['an Etherscan transaction link', `https://etherscan.io/tx/${TX_HASH}`],
      [
        'an Aptos explorer transaction link',
        `https://explorer.aptoslabs.com/txn/${TX_HASH}?network=mainnet`,
      ],
      [
        'a mempool transaction link',
        `https://mempool.space/tx/${TX_HASH.slice(2)}`,
      ],
      [
        'a Tronscan transaction link',
        `https://tronscan.org/#/transaction/${TX_HASH.slice(2)}`,
      ],
      ['a Solscan transaction link', `https://solscan.io/tx/${SIGNATURE}`],
      [
        'a Solana explorer link with a cluster',
        `https://explorer.solana.com/tx/${SIGNATURE}?cluster=devnet`,
      ],
      // Links with two or more hex ids.
      [
        'a Notion block link',
        `https://www.notion.so/Team-Page-${PAGE_ID}#${BLOCK_ID}`,
      ],
      [
        'a Notion link without a scheme',
        `notion.so/team/Page-${PAGE_ID}#${BLOCK_ID}`,
      ],
      [
        'a Notion database view link',
        `https://www.notion.so/${PAGE_ID}?v=${VIEW_ID}&p=${BLOCK_ID}`,
      ],
      [
        'a link with two ids in its path',
        `https://app.example.com/${PAGE_ID}/${BLOCK_ID}`,
      ],
      ['two ids in a query string', `page=${PAGE_ID}&block=${BLOCK_ID}`],
      [
        'a GitHub compare link',
        `https://github.com/OneKeyHQ/app-monorepo/compare/${'d4'.repeat(20)}...${'e5'.repeat(20)}`,
      ],
      // CAIP ids.
      ['a CAIP-10 account id', `eip155:1:${EVM_ADDRESS}`],
      ['a CAIP-19 asset id', `eip155:1/erc20:${EVM_ADDRESS_2}`],
      ['a CAIP-2 Bitcoin chain id', 'bip122:000000000019d6689c085ae165831e93'],
      [
        'a CAIP-10 Solana account id',
        `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:${SOLANA_ADDRESS}`,
      ],
      // TON raw addresses.
      ['a TON raw address', `0:${TX_HASH.slice(2)}`],
      ['a TON masterchain raw address', `-1:${TX_HASH.slice(2)}`],
      ['a TON raw address after a network', `ton:-1:${TX_HASH.slice(2)}`],
      // Move types.
      ['a Sui coin type', '0x2::sui::SUI'],
      ['a Sui coin type with a long address', `${TX_HASH}::usdc::USDC`],
      ['an Aptos coin type', '0x1::aptos_coin::AptosCoin'],
      ['an Aptos coin type with a long address', `${TX_HASH}::coin::T`],
      // Addresses and address pairs.
      ['an EVM address', EVM_ADDRESS],
      ['an EVM address and a colon', `${EVM_ADDRESS}:`],
      ['two EVM addresses with a colon', `${EVM_ADDRESS}:${EVM_ADDRESS_2}`],
      ['two EVM addresses with a hyphen', `${EVM_ADDRESS}-${EVM_ADDRESS_2}`],
      ['two EVM addresses with a comma', `${EVM_ADDRESS},${EVM_ADDRESS_2}`],
      ['two BTC addresses with a colon', `${BTC_ADDRESS}:${BTC_ADDRESS}`],
      [
        'a Solana address after a hyphenated label',
        `sol-address-${SOLANA_ADDRESS}`,
      ],
      ['a Dash address after a hyphenated label', `dash-${DASH_ADDRESS}`],
      // IPv6, dates, times and ids.
      ['an IPv6 address', '2001:0db8:85a3:0000:0000:8a2e:0370:7334'],
      ['a short IPv6 address', 'fe80::1ff:fe23:4567:890a'],
      ['an IPv6 address with a port', '[2001:db8::1]:8080'],
      ['the IPv6 loopback', '::1'],
      ['a date', '2026-12-16'],
      ['a date and time', '2026-12-16T06:30:00Z'],
      ['a time', '06:30:00'],
      ['a UUID', '123e4567-e89b-12d3-a456-426614174000'],
      // 32-byte hex after a path segment.
      ['a transaction path', `tx/${TX_HASH}`],
      ['a transaction path from the root', `/tx/${TX_HASH}`],
      ['an IBC denom', `ibc/${TX_HASH.slice(2).toUpperCase()}`],
      ['a TON raw address after a label', `ton:0:${TX_HASH.slice(2)}`],
      [
        'a public key in bytes beside other bytes',
        `${groupsOf(`02${TX_HASH.slice(2)}`, 2).join(':')} / ab:cd`,
      ],
    ])('searches %s', (_, input) => {
      expect(isWalletSecretSearchInput(input)).toBe(false);
    });

    // The ids above sit in links; a key in halves is typed with spaces.
    it.each([
      [
        'a key in halves with a slash',
        `private key: ${groupsOf(HEX_KEY, 32).join(' / ')}`,
      ],
      ['a key in halves with an ampersand', groupsOf(HEX_KEY, 32).join(' & ')],
      [
        'a key in halves with an equals sign',
        groupsOf(HEX_KEY_0X.slice(2), 32).join(' = '),
      ],
      [
        'a key in halves with a slash after it',
        groupsOf(HEX_KEY, 32).join('/ '),
      ],
    ])('withholds %s', (_, input) => {
      expect(isWalletSecretSearchInput(input)).toBe(true);
    });
  });

  // The label reader against a simple one that reads each label from the
  // start again. That one is quadratic on a long run of words, so the inputs
  // are short: labels, hyphens, colons, separators, keys and public values in
  // a seeded random order.
  describe('label reader', () => {
    const { hasKeyAfterLabels, isPrivateKey } = walletSecretLabelReaderForTest;
    const REFERENCE_LABEL =
      /^(?:(?!0:[0-9a-f]{64}(?![0-9a-z]))(?:[A-Za-z0-9][\w.-]*)?:(?!:)|[A-Za-z0-9][\w.]*-)/i;
    // Colons and hyphens before a word, but not the hyphen of a TON raw
    // address (`-1:` and 64 hex).
    const REFERENCE_LEAD = /^[:-]*?(?=-1:[0-9a-f]{64}(?![0-9a-z]))|^[:-]+/i;
    const referenceHasKeyAfterLabels = (
      piece: string,
      isKey: (text: string) => boolean,
    ) => {
      let rest = piece.replace(/[:-]+$/, '');
      for (;;) {
        rest = rest.replace(REFERENCE_LEAD, '');
        if (isKey(rest)) {
          return true;
        }
        const label = REFERENCE_LABEL.exec(rest);
        if (label === null) {
          return false;
        }
        // The body of a colon label is read again by its hyphens.
        const body = label[0].slice(0, -1);
        if (
          label[0].endsWith(':')
            ? referenceHasKeyAfterLabels(body, isKey)
            : isKey(body)
        ) {
          return true;
        }
        rest = rest.slice(label[0].length);
      }
    };

    const WORDS =
      'a key privateKey PRIVATE_KEY key1 wallet.0 x 0x 0xab 0X1f 1 0 12 ed25519 ton'
        .split(' ')
        .concat('');
    const JOINS = '- -- : :: ::: -: :- . _ = /'.split(' ').concat(' ', '');
    const VALUES = [
      HEX_KEY,
      HEX_KEY_0X,
      WIF_COMPRESSED,
      XRP_KEY,
      AIP80_ED25519_KEY,
      SUI_KEY,
      NOSTR_KEY,
      STELLAR_SEED,
      '0x63ac73816EeB38514DaE6c46008baf55f1c59C9e',
      `0:${HEX_KEY}`,
      `-1:${HEX_KEY}`,
      '0x2::sui::SUI',
      'fe80::1',
      NOSTR_PUBLIC_KEY,
    ];
    // mulberry32
    const randomFrom = (seed: number) => {
      let state = seed;
      return () => {
        state = (state + 0x6d_2b_79_f5) | 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
      };
    };
    const random = randomFrom(20_261_216);
    const pick = (list: string[]) => list[Math.floor(random() * list.length)];
    const times = (most: number, part: () => string) =>
      Array.from({ length: Math.floor(random() * (most + 1)) }, part).join('');
    // Up to six labels, a key or a public value, and what may follow it.
    const INPUTS = Array.from(
      { length: 4000 },
      () =>
        `${times(6, () => `${pick(WORDS)}${pick(JOINS)}`)}${pick(VALUES)}${times(
          2,
          () => pick([...JOINS, ...WORDS]),
        )}`,
    );
    // Any yes-or-no check on the text after the labels, so the two readers
    // are compared on every step, not only where a key is.
    const hashCheck = (seed: number) => (text: string) => {
      let hash = seed;
      for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 16_777_619);
      }
      return (hash >>> 0) % 5 === 0;
    };

    it.each([
      [
        'the key check',
        (text: string) =>
          isPrivateKey(text, { hex64: false, xrpKeyForm: false }),
      ],
      [
        'the key check with 32-byte hex allowed',
        (text: string) => isPrivateKey(text, { hex64: true, xrpKeyForm: true }),
      ],
      ['a hash of the text', hashCheck(1)],
      ['another hash of the text', hashCheck(2)],
    ])('reads what the simple reader reads, with %s', (_, isKey) => {
      const results = INPUTS.map((input) => [
        hasKeyAfterLabels(input, isKey),
        referenceHasKeyAfterLabels(input, isKey),
      ]);
      expect(
        INPUTS.filter(
          (_input, index) => results[index][0] !== results[index][1],
        ).slice(0, 5),
      ).toEqual([]);
      // Each answer comes up a hundred times or more.
      const found = results.filter(([result]) => result).length;
      expect(found).toBeGreaterThanOrEqual(100);
      expect(INPUTS.length - found).toBeGreaterThanOrEqual(100);
    });
  });

  describe('allowHex64', () => {
    it.each([
      ['raw hex', HEX_KEY],
      ['0x hex', HEX_KEY_0X],
      ['0X hex', `0X${HEX_KEY}`],
      // The address of the APT fungible asset, 0xa, in its long form.
      ['plain Aptos address', `0x${'0'.repeat(63)}a`],
      ['hex string after a label and a colon', `contract:${HEX_KEY_0X}`],
      ['hex string in bytes', groupsOf(HEX_KEY, 2).join(':')],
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
      ['Aptos AIP-80 key', AIP80_ED25519_KEY],
      ['Aptos AIP-80 secp256k1 key', AIP80_SECP256K1_KEY],
      ['Cardano extended private key', CARDANO_XPRV],
      ['XRP private key', XRP_KEY],
      ['Stellar secret seed', STELLAR_SEED],
      ['Filecoin exported key', FILECOIN_KEY],
      ['Filecoin exported BLS key', FILECOIN_BLS_KEY],
      ['Algorand phrase', ALGORAND_PHRASE],
      ['WIF key next to a hex string', `${HEX_KEY_0X} ${WIF_UNCOMPRESSED}`],
      ['Litecoin WIF key', LITECOIN_WIF_COMPRESSED],
      ['Nostr private key', NOSTR_KEY],
      ['WIF key after a label and a colon', `key:${WIF_COMPRESSED}`],
      ['Sui private key', SUI_KEY],
      ['Dash WIF key', DASH_WIF_COMPRESSED],
      ['WIF key in a descriptor', `pkh(${WIF_COMPRESSED})`],
      [
        'AIP-80 key after a hyphenated label, a word after a colon',
        `private-key-${AIP80_ED25519_KEY}:memo`,
      ],
      [
        'WIF key, a word after a hyphen and a colon',
        `${WIF_COMPRESSED}-wallet:backup`,
      ],
    ])('still withholds a %s', (_, input) => {
      expect(isWalletSecretSearchInput(input, { allowHex64: true })).toBe(true);
    });
  });

  describe('allowXrpKeyForm', () => {
    it.each([
      ['Cardano asset unit in that form', CARDANO_UNIT_IN_XRP_KEY_FORM],
      ['unit in upper case', CARDANO_UNIT_IN_XRP_KEY_FORM.toUpperCase()],
      ['unit in a path', `assets/${CARDANO_UNIT_IN_XRP_KEY_FORM}`],
    ])('lets a %s through', (_, input) => {
      expect(isWalletSecretSearchInput(input, { allowXrpKeyForm: true })).toBe(
        false,
      );
    });

    it.each([
      ['recovery phrase', MNEMONIC_12],
      ['32-byte hex key', HEX_KEY],
      ['32-byte hex key with 0x', HEX_KEY_0X],
      ['WIF key', WIF_COMPRESSED],
      ['128 hex key', HEX_128],
      ['extended private key', XPRV],
      ['Aptos AIP-80 key', AIP80_ED25519_KEY],
      ['Stellar secret seed', STELLAR_SEED],
      ['WIF key next to a unit', `${XRP_KEY} ${WIF_UNCOMPRESSED}`],
    ])('still withholds a %s', (_, input) => {
      expect(isWalletSecretSearchInput(input, { allowXrpKeyForm: true })).toBe(
        true,
      );
    });
  });

  describe('localhost URLs', () => {
    // Every character percent-encoded.
    const percentEncoded = (text: string) =>
      text
        .split('')
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join('');

    it.each([
      ['recovery phrase after a colon', `localhost: ${MNEMONIC_12}`],
      ['recovery phrase in the path', `localhost/${MNEMONIC_12}`],
      ['key alone in the path', `http://localhost/${HEX_KEY}`],
      ['key with 0x right after the host', `localhost/${HEX_KEY_0X}`],
      ['key after a path segment', `localhost:3000/tx/${HEX_KEY_0X}`],
      ['key in the query', `localhost:3000/?key=${HEX_KEY}`],
      ['key in the fragment', `127.0.0.1:8080/#/tx/${HEX_KEY}`],
      ['key on the IPv6 loopback', `http://[::1]:3000/tx/${HEX_KEY}`],
      ['percent-encoded phrase', `localhost/${percentEncoded(MNEMONIC_12)}`],
      ['percent-encoded key', `localhost/${percentEncoded(HEX_KEY_0X)}`],
      [
        'key behind percent-encoding that is no valid UTF-8',
        `localhost/?k=%FF%20%30%78${HEX_KEY}`,
      ],
      [
        'key after a full-width host',
        `${toFullWidth('localhost')}/${HEX_KEY_0X}`,
      ],
      ['key before a `..` segment', `localhost/${HEX_KEY_0X}/..`],
      [
        'key before `..` segments of a longer path',
        `http://localhost:3000/tx/${HEX_KEY_0X}/../..`,
      ],
      [
        'key in the query of a link-shaped part',
        `127.0.0.1/example.com?k=${HEX_KEY}`,
      ],
      [
        'key in the fragment of a link-shaped part',
        `http://127.0.0.1:8080/a/example.com#${HEX_KEY_0X}`,
      ],
      [
        'key percent-encoded twice',
        `localhost/${percentEncoded(percentEncoded(HEX_KEY_0X))}`,
      ],
      [
        'key percent-encoded three times',
        `localhost/${percentEncoded(percentEncoded(percentEncoded(HEX_KEY_0X)))}`,
      ],
      ['key after a backslash', `localhost\\${HEX_KEY_0X}`],
      [
        'percent-encoded WIF key before a full-width `..` segment',
        `http://localhost:3000/${percentEncoded(WIF_COMPRESSED)}/${toFullWidth('..')}/view`,
      ],
      ['key as the user name', `http://${HEX_KEY}@127.0.0.1/`],
      ['key as the password', `http://user:${HEX_KEY}@localhost/`],
      [
        'key before a `..` segment on 127.0.0.1',
        `http://127.0.0.1:3000/${HEX_KEY}/..`,
      ],
      [
        'key before an encoded `..` segment',
        `http://127.0.0.1:3000/${HEX_KEY}/%2e%2e`,
      ],
      [
        'key in the query of a page',
        `http://127.0.0.1:3000/index.html?key=${HEX_KEY}`,
      ],
      [
        'key in the fragment of a page',
        `http://127.0.0.1:3000/index.html#${HEX_KEY}`,
      ],
      [
        'percent-encoded key in groups of four',
        `localhost:3000/?k=${percentEncoded(groupsOf(HEX_KEY, 4).join(' '))}`,
      ],
    ])('withholds a %s', (_, input) => {
      expect(isWalletSecretSearchInput(input)).toBe(true);
    });

    it.each([
      // Search text.
      'how to stake eth',
      'bitcoin price',
      'uniswap',
      // Other hosts: 32-byte hex after a path segment, in a query or in a
      // fragment of a link reads as a public value, such as a transaction id.
      `https://etherscan.io/tx/${HEX_KEY_0X}`,
      `example.com/tx/${HEX_KEY_0X}`,
      `https://example.com/tx?hash=${HEX_KEY_0X}`,
      `https://example.com/#/tx/${HEX_KEY_0X}`,
      `https://example.com/a/../tx?hash=${HEX_KEY_0X}`,
      // Localhost input without a credential.
      'localhost:3000',
      'localhost: how to stake eth',
      'http://localhost:3000/swap?from=eth&to=btc',
      'localhost:3000/#/dapp/uniswap',
      '127.0.0.1:8080/api/v1?limit=20',
      'http://[::1]:3000/',
      'localhost:3000/app/../swap?from=eth&to=btc',
      '127.0.0.1:8080/example.com?ref=home',
      `localhost:3000/${percentEncoded('how to stake eth')}`,
      // Two 16-byte IDs side by side are no key.
      `localhost:3000/assets/${'a1'.repeat(16)}/${'b2'.repeat(16)}`,
    ])('keeps searching %s', (input) => {
      expect(isWalletSecretSearchInput(input)).toBe(false);
    });
  });

  // Official SLIP-39 test vectors (trezor/python-shamir-mnemonic vectors.json):
  // 1 and 20, 42 and 44 with the extendable flag, 39 and 40.
  describe('SLIP-39 shares', () => {
    const SHARE_20 =
      'duckling enlarge academic academic agency result length solution fridge kidney coal piece deal husband erode duke ajar critical decision keyboard';
    const SHARE_33 =
      'theory painting academic academic armed sweater year military elder discuss acne wildlife boring employer fused large satoshi bundle carbon diagnose anatomy hamster leaves tracks paces beyond phantom capital marvel lips brave detect luck';
    const SHARE_20_EXTENDABLE =
      'testify swimming academic academic column loyalty smear include exotic bedroom exotic wrist lobe cover grief golden smart junior estimate learn';
    const SHARE_33_EXTENDABLE =
      'impulse calcium academic academic alcohol sugar lyrics pajamas column facility finance tension extend space birthday rainbow swimming purple syndrome facility trial warn duration snapshot shadow hormone rhyme public spine counter easy hawk album';
    const WORDS_19 =
      'junk necklace academic academic acne isolate join hesitate lunar roster dough calcium chemical ladybug amount mobile glasses verify cylinder';
    const WORDS_21 =
      'fraction necklace academic academic award teammate mouse regular testify coding building member verdict purchase blind camera duration email prepare spirit quarter';
    const wordsOf = (share: string) => share.split(' ');
    const without = (share: string, index: number) =>
      wordsOf(share).toSpliced(index, 1).join(' ');

    it.each([
      ['20-word', SHARE_20],
      ['33-word', SHARE_33],
      ['20-word extendable', SHARE_20_EXTENDABLE],
      ['33-word extendable', SHARE_33_EXTENDABLE],
    ])('withholds a %s share however it is written', (_, share) => {
      const labels = ['', 'Share 1 of 3: ', 'shamir backup=', '"', '1. '];
      const separators = [' ', '\n', ', ', '\u3000', '\u200b', '\u00ad', '-'];
      const inputs = [
        ...labels.flatMap((label) =>
          separators.map(
            (separator) => `${label}${wordsOf(share).join(separator)}`,
          ),
        ),
        share.toUpperCase(),
        toFullWidth(share),
        share.replace('academic', 'aca\u200ddemic'),
        wordsOf(share)
          .map((word, index) => `${index + 1}) ${word}`)
          .join('\n'),
        // Words of the list around it, and other shares, one with a wrong word.
        `secret phrase ${share} group member`,
        `${SHARE_33}\n${share}`,
        `1: ${without(share, 0)} acid\n2: ${share}`,
        `localhost/${share}`,
      ];
      expect(
        inputs.filter((input) => !isWalletSecretSearchInput(input)),
      ).toEqual([]);
    });

    it.each([
      // Vectors 2 and 21.
      ['a wrong last word', SHARE_20.replace(/keyboard$/, 'kidney')],
      ['a wrong last word of 33', SHARE_33.replace(/luck$/, 'lunar')],
      ['a wrong word', SHARE_20.replace('agency', 'agree')],
      ['a word off the list', SHARE_33.replace('satoshi', 'onekey')],
      ['two words swapped', SHARE_20.replace('coal piece', 'piece coal')],
      ['its first word missing', without(SHARE_20, 0)],
      ['a word missing', without(SHARE_33_EXTENDABLE, 16)],
      ['its last word missing', without(SHARE_20_EXTENDABLE, 19)],
      ['19 words', WORDS_19],
      ['a length the standard rules out', WORDS_21],
      // List words that are no share.
      ['one word 40 times', Array(40).fill('academic').join(' ')],
      ['half of another', `${SHARE_33.slice(0, 109)} ${SHARE_20.slice(64)}`],
      ['its words in another order', wordsOf(SHARE_33).toSorted().join(' ')],
    ])('searches a share with %s', (_, input) => {
      expect(isWalletSecretSearchInput(input)).toBe(false);
      expect(isWalletSecretSearchInput(`backup:\n${input}`)).toBe(false);
    });

    // Shares of every length, built from filler words with the checksum the
    // standard defines (rs1024_create_checksum), computed apart from the check.
    const LIST = SLIP39_WORD_LIST.split(' ');
    const GENERATOR = [
      0xe0_e0_40, 0x1_c1_c0_80, 0x3_83_81_00, 0x7_07_02_00, 0xe_0e_00_09,
      0x1c_0c_24_12, 0x38_08_6c_24, 0x30_90_fc_48, 0x21_b1_f8_90, 0x3_f3_f1_20,
    ];
    const polymod = (values: number[]) =>
      values.reduce((checksum, value) => {
        const top = checksum >> 20;
        return GENERATOR.reduce(
          (next, term, bit) => ((top >> bit) & 1 ? next ^ term : next),
          ((checksum & 0xf_ff_ff) << 10) ^ value,
        );
      }, 1);
    const withChecksum = (data: number[], extendable: boolean) => {
      const customization = Array.from(
        extendable ? 'shamir_extendable' : 'shamir',
        (character) => character.charCodeAt(0),
      );
      const checksum = polymod([...customization, ...data, 0, 0, 0]) ^ 1;
      return [...data, checksum >> 20, (checksum >> 10) & 1023, checksum & 1023]
        .map((index) => LIST[index])
        .join(' ');
    };
    const dataOf = (share: string) =>
      wordsOf(share)
        .slice(0, -3)
        .map((word) => LIST.indexOf(word));

    it.each([false, true])(
      'reads every length of a 128 to 512-bit secret, extendable: %s',
      (extendable) => {
        const vector = extendable ? SHARE_33_EXTENDABLE : SHARE_20;
        expect(withChecksum(dataOf(vector), extendable)).toBe(vector);
        // The flag selects the customization string: the other one is no share.
        expect(
          isWalletSecretSearchInput(withChecksum(dataOf(vector), !extendable)),
        ).toBe(false);
        const lengths = Array.from({ length: 50 }, (_, index) => index + 15);
        const fillerShare = (length: number) =>
          withChecksum(
            Array.from({ length: length - 3 }, (_, index) =>
              index === 1 ? Number(extendable) * 16 : (index * 37) % 1024,
            ),
            extendable,
          );
        expect(
          lengths.filter((length) =>
            isWalletSecretSearchInput(fillerShare(length)),
          ),
        ).toEqual([
          20, 22, 23, 25, 27, 28, 30, 31, 33, 35, 36, 38, 39, 41, 43, 44, 46,
          47, 49, 51, 52, 54, 55, 57, 59,
        ]);
      },
    );
  });
});
