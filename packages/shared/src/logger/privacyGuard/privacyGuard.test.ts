import { LogPrivacyError, guardLogPayload, guardLogText } from '.';

import { sha256 } from '@noble/hashes/sha256';
import wordList from 'bip39/src/wordlists/english.json';
import bs58 from 'bs58';

import { OneKeyLocalError } from '../../errors';
import { SLIP39_WORD_LIST } from '../../utils/slip39WordList';
import { getDappUrlForLog } from '../scopes/discovery/dappLogText';
import { stringifyFunc } from '../stringifyFunc';

import { sanitizeLogPayload } from './sanitize';

import type { ILogPrivacyDestination } from './types';

// cspell:disable

// Every key and address here is derived from a fixed public string when the
// test runs. No wallet uses them. The phrases are public test vectors.
const hash = (name: string) =>
  Buffer.from(sha256(`onekey log guard test ${name}`));
const base58Check = (payload: Buffer) =>
  bs58.encode(
    Buffer.concat([
      payload,
      Buffer.from(sha256(sha256(payload))).subarray(0, 4),
    ]),
  );
const extendedKey = (version: string, name: string) =>
  base58Check(
    Buffer.concat([
      Buffer.from(version, 'hex'),
      Buffer.alloc(9),
      hash(`${name} chain code`),
      Buffer.from([0]),
      hash(name),
    ]),
  );
const fromAlphabet = (alphabet: string, name: string, length: number) =>
  Array.from({ length }, (_, index) => {
    const byte = hash(`${name} ${Math.floor(index / 32)}`)[index % 32];
    return alphabet[byte % 32];
  }).join('');
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BITCOIN_BASE58 =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const XRP_BASE58 = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';

const HEX_KEY = hash('key').toString('hex');
const HEX_TX_ID = hash('transaction').toString('hex');
const BASE58_64_BYTES = bs58.encode(Buffer.concat([hash('s1'), hash('s2')]));
const XPUB = extendedKey('0488b21e', 'xpub');
const EVM_ADDRESS = `0x${hash('wallet').toString('hex').slice(0, 40)}`;
const CONTRACT = `0x${hash('token').toString('hex').slice(0, 40)}`;
const MOVE_ADDRESS = `0x${hash('move').toString('hex')}`;
const SOLANA_ADDRESS = bs58.encode(hash('solana'));

const PRIVATE_KEYS: Record<string, string> = {
  'hex': HEX_KEY,
  'hex with 0x': `0x${HEX_KEY}`,
  'upper case hex': HEX_KEY.toUpperCase(),
  '64-byte hex': `${HEX_KEY}${hash('key 2').toString('hex')}`,
  'XRP hex': `00${HEX_KEY}`,
  'WIF': base58Check(
    Buffer.concat([Buffer.from([0x80]), hash('wif'), Buffer.from([1])]),
  ),
  'Dogecoin WIF': base58Check(
    Buffer.concat([Buffer.from([0x9e]), hash('wif'), Buffer.from([1])]),
  ),
  'xprv': extendedKey('0488ade4', 'xprv'),
  'zprv': extendedKey('04b2430c', 'zprv'),
  'Zprv': extendedKey('02aa7a99', 'Zprv'),
  'Cardano xprv': `xprv1${fromAlphabet(BECH32, 'cardano', 160)}`,
  'Solana': BASE58_64_BYTES,
  'NEAR': `ed25519:${BASE58_64_BYTES}`,
  'Stellar': `S${fromAlphabet(BASE32, 'stellar', 55)}`,
  'Aptos AIP-80': `ed25519-priv-0x${HEX_KEY}`,
  'Nostr': `nsec1${fromAlphabet(BECH32, 'nostr', 58)}`,
  'Sui': `suiprivkey1${fromAlphabet(BECH32, 'sui', 59)}`,
  'Filecoin': Buffer.from(
    JSON.stringify({ Type: 'secp256k1', PrivateKey: 'dGhyb3dhd2F5' }),
  ).toString('hex'),
};

const EXTENDED_PUBLIC_KEYS: Record<string, string> = {
  'xpub': XPUB,
  'ypub': extendedKey('049d7cb2', 'ypub'),
  'zpub': extendedKey('04b24746', 'zpub'),
  'Ltub': extendedKey('019da462', 'Ltub'),
  'dgub': extendedKey('02facafd', 'dgub'),
  'Cardano xpub': `xpub1${fromAlphabet(BECH32, 'cardano pub', 108)}`,
};

const WALLET_ADDRESSES: Record<string, string> = {
  'EVM': EVM_ADDRESS,
  'Bitcoin': base58Check(
    Buffer.concat([Buffer.from([0]), hash('btc').subarray(0, 20)]),
  ),
  'Bitcoin SegWit': `bc1q${fromAlphabet(BECH32, 'segwit', 38)}`,
  'Tron': base58Check(
    Buffer.concat([Buffer.from([0x41]), hash('tron').subarray(0, 20)]),
  ),
  'XRP': Array.from(
    base58Check(Buffer.concat([Buffer.from([0]), hash('xrp').subarray(0, 20)])),
    (char) => XRP_BASE58[BITCOIN_BASE58.indexOf(char)],
  ).join(''),
  'Solana': SOLANA_ADDRESS,
  'Cosmos': `cosmos1${fromAlphabet(BECH32, 'cosmos', 38)}`,
  'Cardano': `addr1${fromAlphabet(BECH32, 'cardano', 98)}`,
  'TON': `EQ${Buffer.concat([hash('ton'), hash('ton 2')])
    .toString('base64url')
    .slice(0, 46)}`,
  'Kaspa': `kaspa:q${fromAlphabet(BECH32, 'kaspa', 60)}`,
  'Bitcoin Cash': `bitcoincash:q${fromAlphabet(BECH32, 'bch', 41)}`,
  'Stellar': `G${fromAlphabet(BASE32, 'stellar', 55)}`,
  'Algorand': fromAlphabet(BASE32, 'algorand', 58),
  'Polkadot': bs58.encode(
    Buffer.concat([Buffer.from([0]), hash('dot'), Buffer.from([1, 2])]),
  ),
};

const PHRASE_12 =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';
const PHRASE_24 =
  'hamster diagram private dutch cause delay private meat slide toddler razor book happy fancy gospel tennis maple dilemma loan word shrug inflict delay length';
const PHRASE_REPEATED = `${'abandon '.repeat(11)}about`;
const WORDS_12 = PHRASE_12.split(' ');
const SLIP39_SHARE = SLIP39_WORD_LIST.split(' ')
  .filter((_, index) => index % 50 === 3)
  .slice(0, 20)
  .join(' ');

function kindsIn(
  payload: unknown[] | object,
  destination: ILogPrivacyDestination = 'local',
  event = 'testEvent',
) {
  const { findings } = sanitizeLogPayload(payload, { destination, event });
  return Array.from(new Set(findings.map(({ kind }) => String(kind))));
}

function maskedText(
  payload: unknown[] | object,
  destination: ILogPrivacyDestination = 'local',
) {
  const safe = sanitizeLogPayload(payload, {
    destination,
    event: 'testEvent',
  }).payload;
  // The way each destination writes it.
  return destination === 'local' && Array.isArray(safe)
    ? stringifyFunc(...(safe as unknown[]))
    : JSON.stringify(safe);
}

describe('recovery phrases', () => {
  it.each<[string, string]>([
    ['12 words', PHRASE_12],
    ['24 words', PHRASE_24],
    ['one word repeated', PHRASE_REPEATED],
    ['extra spaces', `  ${WORDS_12.join('    ')}  `],
    ['line breaks', WORDS_12.join('\r\n')],
    ['tabs and commas', WORDS_12.join(',\t')],
    [
      'mixed case',
      WORDS_12.map((w, i) => (i % 2 ? w.toUpperCase() : w)).join(' '),
    ],
    ['numbering', WORDS_12.map((w, i) => `${i + 1}. ${w}`).join('\n')],
    [
      'numbering without a space',
      WORDS_12.map((w, i) => `${i + 1}${w}`).join(' '),
    ],
    ['surrounding text', `my wallet backup is ${PHRASE_12} please keep it`],
    ['the last word missing', WORDS_12.slice(0, 11).join(' ')],
    ['the first word missing', WORDS_12.slice(1).join(' ')],
    ['URL encoding', encodeURIComponent(PHRASE_12)],
    ['double URL encoding', encodeURIComponent(encodeURIComponent(PHRASE_12))],
    ['a search URL', `https://example.com/?q=${WORDS_12.join('+')}`],
    ['serialized data', JSON.stringify({ text: WORDS_12.join('\n') })],
    [
      'serialized words',
      JSON.stringify(WORDS_12.map((word, id) => ({ id, value: word }))),
    ],
    [
      'words serialized many times',
      Array.from({ length: 5 }).reduce<string>(
        (text) => JSON.stringify(text),
        JSON.stringify(WORDS_12.map((word, id) => ({ id, value: word }))),
      ),
    ],
    [
      'line breaks serialized many times',
      Array.from({ length: 5 }).reduce<string>(
        (text) => JSON.stringify(text),
        WORDS_12.join('\n'),
      ),
    ],
    [
      'full-width letters',
      Array.from(PHRASE_12, (char) =>
        char === ' '
          ? '\u3000'
          : String.fromCharCode(char.charCodeAt(0) + 0xfe_e0),
      ).join(''),
    ],
    ['zero-width characters', WORDS_12.join('\u200b')],
    ['a SLIP-39 share', SLIP39_SHARE],
  ])('masks %s', (_, text) => {
    expect(kindsIn([text])).toEqual(['recovery phrase']);
    expect(maskedText([text])).toBe('["[redacted recovery phrase]"]');
  });

  it('masks a phrase with any one word misspelled', () => {
    for (let index = 0; index < WORDS_12.length; index += 1) {
      const words = WORDS_12.slice();
      words[index] = `${words[index]}x`;
      expect(kindsIn([words.join(' ')])).toEqual(['recovery phrase']);
    }
  });

  it('masks 11 of 12 words with one of them misspelled', () => {
    for (let index = 0; index < 11; index += 1) {
      const words = WORDS_12.slice(0, 11);
      words[index] = 'zzzz';
      expect(kindsIn([words.join(' ')])).toEqual(['recovery phrase']);
    }
  });

  it('masks random phrases of every length', () => {
    for (const count of [12, 15, 18, 21, 24]) {
      for (let round = 0; round < 20; round += 1) {
        const words = Array.from({ length: count }, (_, index) => {
          const bytes = hash(`phrase ${count} ${round} ${index}`);
          return wordList[bytes.readUInt16BE(0) % 2048];
        });
        expect(kindsIn([words.join(' ')])).toEqual(['recovery phrase']);
        expect(kindsIn([words.slice(0, -1).join(' ')])).toEqual([
          'recovery phrase',
        ]);
      }
    }
  });

  it.each<[string, object]>([
    ['a list', { step: 'check', words: WORDS_12 }],
    [
      'a list of objects',
      { words: WORDS_12.map((word, index) => ({ index, word })) },
    ],
    [
      'groups of words',
      { rows: [0, 4, 8].map((i) => WORDS_12.slice(i, i + 4)) },
    ],
    [
      'one field per word',
      { form: Object.fromEntries(WORDS_12.map((w, i) => [`word${i}`, w])) },
    ],
  ])('masks a phrase in %s and keeps the other fields', (_, value) => {
    const payload = { ...value, networkId: 'evm--1' };
    expect(kindsIn(payload)).toEqual(['recovery phrase']);
    const text = maskedText(payload);
    expect(text).toContain('evm--1');
    expect(WORDS_12.some((word) => text.includes(word))).toBe(false);
  });

  const splitWords = (words: string[], sizes: number[]) => {
    let start = 0;
    return sizes.map((size) => {
      start += size;
      return words.slice(start - size, start);
    });
  };
  it.each<[string, string, number[]]>([
    ['10, 7 and 7 words', PHRASE_24, [10, 7, 7]],
    ['7, 10 and 7 words', PHRASE_24, [7, 10, 7]],
    ['18 and 6 words', PHRASE_24, [18, 6]],
    ['8 and 4 words', PHRASE_12, [8, 4]],
    ['1 and 11 words', PHRASE_12, [1, 11]],
  ])('masks every part of a phrase split into %s', (_, phrase, sizes) => {
    const words = phrase.split(' ');
    const rows = splitWords(words, sizes);
    for (const payload of [
      { rows, networkId: 'evm--1' },
      { rows: rows.map((row) => row.join(' ')), networkId: 'evm--1' },
      {
        form: Object.fromEntries(rows.map((row, i) => [`part${i}`, row])),
        networkId: 'evm--1',
      },
    ]) {
      for (const destination of ['local', 'server'] as const) {
        const text = maskedText(payload, destination);
        expect(text).toContain('evm--1');
        expect(
          words.filter((word) => new RegExp(`\\b${word}\\b`).test(text)),
        ).toEqual([]);
      }
    }
  });

  it('keeps the fields beside a phrase', () => {
    for (const text of [PHRASE_12, WORDS_12]) {
      const payload = { pageName: 'TokenDetails', text, tab: 'Portfolios' };
      expect(maskedText(payload, 'server')).toBe(
        '{"pageName":"TokenDetails","text":"[redacted recovery phrase]","tab":"Portfolios"}',
      );
    }
  });

  it.each([0, 5, 11])('masks a misspelled word %i of a split phrase', (at) => {
    const words = WORDS_12.slice();
    words[at] = 'zzyzx';
    const form = Object.fromEntries(words.map((w, i) => [`word${i}`, w]));
    for (const destination of ['local', 'server'] as const) {
      expect(maskedText({ pageName: 'TokenDetails', words }, destination)).toBe(
        '{"pageName":"TokenDetails","words":"[redacted recovery phrase]"}',
      );
      for (const payload of [
        { form, pageName: 'TokenDetails' },
        { list: words.map((word) => ({ word })), pageName: 'TokenDetails' },
      ]) {
        const text = maskedText(payload, destination);
        expect(text).not.toContain('zzyzx');
        expect(text).toContain('TokenDetails');
      }
    }
  });

  it('leaves no half of a phrase split over the parts of an error', () => {
    const halves = splitWords(WORDS_12, [6, 6]).map((half) => half.join(' '));
    const inOneError = Object.assign(new Error('failed'), {
      data: halves[0],
      cause: ['n/a', 'n/a'],
      info: halves[1],
    });
    for (const payload of [
      [inOneError],
      [{ error: inOneError }],
      halves.map((half) => new Error(half)),
      halves.map((half) => new TypeError(half)),
      [{ errors: halves.map((half) => new OneKeyLocalError(half)) }],
    ]) {
      for (const destination of ['local', 'server'] as const) {
        const { payload: safe } = sanitizeLogPayload(payload, {
          destination,
          event: 'e',
        });
        for (const text of [stringifyFunc(...safe), JSON.stringify(safe)]) {
          expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
        }
      }
    }
    expect(maskedText([new Error(halves[0]), new Error(halves[1])])).toContain(
      '"message":"[redacted recovery phrase]","name":"Error"',
    );
  });

  it('masks a phrase in rows with other data past the depth limit', () => {
    const list = WORDS_12.map((word) => ({ word, metadata: {} }));
    for (let depth = 0; depth < 10; depth += 1) {
      let payload: object = { list };
      for (let level = 0; level < depth; level += 1) {
        payload = { payload };
      }
      const text = maskedText(payload, 'server');
      expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
    }
  });

  it('masks a phrase split over the name and message of an error', () => {
    const [name, message] = splitWords(WORDS_12, [6, 6]).map((half) =>
      half.join(' '),
    );
    const error = Object.defineProperty(new Error(message), 'name', {
      value: name,
    });
    const text = maskedText([error]);
    expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
  });

  // A known false alarm. An error is read in two forms, and a rule that leaves
  // out what is in both would also leave out parts of a phrase.
  it('masks list words that the two forms of an error repeat', () => {
    const named = { name: 'Network Error', code: 42 };
    const text = 'Please check account balance';
    const plain = Object.assign(new Error(text), named);
    const withToJson = Object.assign(new Error(text), {
      name: named.name,
      toJSON: () => named,
    });
    const name = 'Transport Exception';
    const message = `${text} again`;
    const repeated = Object.assign(new Error(message), {
      name,
      toJSON: () => ({ name, message, code: 42 }),
    });
    for (const error of [plain, withToJson, repeated]) {
      for (const destination of ['local', 'server'] as const) {
        for (const payload of [[error], [{ error }]]) {
          expect(kindsIn(payload, destination)).toEqual(['recovery phrase']);
          expect(maskedText(payload, destination)).not.toContain(text);
        }
      }
    }
  });

  it('passes an error with other words between its list words', () => {
    // Only the name of the error itself is its name.
    const withDetails = Object.assign(
      new TypeError('Please check account balance'),
      {
        details: { name: 'TypeError', action: 'Please verify network address' },
      },
    );
    // Each form has only one of the two texts.
    const message = 'Transport Exception';
    const withOtherJson = Object.assign(new Error(message), {
      data: 'Please check account balance',
      toJSON: () => ({ message, action: 'Please verify network address' }),
    });
    for (const error of [withDetails, withOtherJson]) {
      for (const destination of ['local', 'server'] as const) {
        expect(kindsIn([error], destination)).toEqual([]);
        expect(kindsIn([{ error }], destination)).toEqual([]);
      }
    }
  });

  it.each<[string, string, number[], ILogPrivacyDestination]>([
    ['two errors, local', PHRASE_12, [6, 6], 'local'],
    ['two errors, server', PHRASE_12, [6, 6], 'server'],
    ['four errors, local', PHRASE_24, [6, 6, 6, 6], 'local'],
    ['four errors, server', PHRASE_24, [6, 6, 6, 6], 'server'],
  ])('masks a phrase split over %s', (_, phrase, sizes, destination) => {
    const words = phrase.split(' ');
    const errors = splitWords(words, sizes).map((part) =>
      Object.assign(new Error('Request failed'), {
        data: part.join(' '),
        status: 'xmlhttp failed',
      }),
    );
    const text = maskedText(errors, destination);
    expect(words.filter((word) => text.includes(word))).toEqual([]);
  });

  it('masks a phrase split over two errors, one of them with a cause', () => {
    const [first, second] = splitWords(WORDS_12, [6, 6]).map((half) =>
      half.join(' '),
    );
    const text = maskedText([
      new Error(first, { cause: 'xmlhttp failed again' }),
      Object.assign(new Error(''), { data: second }),
    ]);
    expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
  });

  it('masks a phrase split over a field of an error and the next error', () => {
    const [first, second] = splitWords(WORDS_12, [6, 6]).map((half) =>
      half.join(' '),
    );
    const name = 'Transport Exception';
    const inRecord = { error: Object.assign(new Error(name), { key: first }) };
    const withCause = Object.assign(new Error(undefined, { cause: name }), {
      data: first,
    });
    const inName = Object.assign(new Error('n/a'), { name: first });
    inName.message = '';
    for (const error of [inRecord, withCause, inName]) {
      for (const destination of ['local', 'server'] as const) {
        const next = Object.assign(new Error(second), { name });
        const text = maskedText([error, next], destination);
        expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
      }
    }
  });

  it('masks a phrase split over the fields of one error', () => {
    const [first, second] = splitWords(WORDS_12, [6, 6]).map((half) =>
      half.join(' '),
    );
    const [before, one, same, after] = splitWords(
      PHRASE_REPEATED.split(' '),
      [5, 1, 1, 5],
    ).map((part) => part.join(' '));
    for (const fields of [
      // Words of the other word list.
      { prefix: first, name: 'Database Failure', suffix: second },
      // Two fields that are shown with one path.
      { before, 'form.word': one, form: { word: same }, after },
    ]) {
      const error = Object.assign(new Error('n/a'), fields);
      for (const destination of ['local', 'server'] as const) {
        const text = maskedText([{ error }], destination);
        expect(text).not.toMatch(/legal|yellow|abandon|about/);
      }
    }
  });

  it('masks a phrase in the pattern of a RegExp', () => {
    const { payload, findings } = sanitizeLogPayload(
      [new RegExp(PHRASE_12, 'i'), /^ok$/g],
      { destination: 'local', event: 'testEvent' },
    );
    expect(findings).toHaveLength(1);
    expect(String(payload[0])).not.toMatch(/legal|yellow/);
    expect(payload[1]).toEqual(/^ok$/g);
  });

  it('masks a phrase split over the names of two errors', () => {
    const errors = splitWords(WORDS_12, [6, 6]).map((half) =>
      Object.assign(new Error('Transport Exception'), { name: half.join(' ') }),
    );
    for (const destination of ['local', 'server'] as const) {
      for (const payload of [errors, [{ errors }]]) {
        const text = maskedText(payload, destination);
        expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
      }
    }
    // The fields of an error argument are printed, and errors in them as JSON.
    const outer = Object.defineProperty(new Error('n/a'), 'data', {
      value: errors,
    });
    expect(
      WORDS_12.filter((word) => maskedText([outer]).includes(word)),
    ).toEqual([]);
  });

  it('masks a phrase split over the JSON fields of an error, name included', () => {
    const [details, name] = splitWords(WORDS_12, [6, 6]).map((half) =>
      half.join(' '),
    );
    const error = Object.assign(new Error('n/a'), { details, name });
    for (const destination of ['local', 'server'] as const) {
      const text = maskedText([{ error }], destination);
      expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
    }
  });

  it('masks a phrase split over two errors with names of their own', () => {
    const errors = splitWords(WORDS_12, [6, 6]).map((half) =>
      Object.assign(new Error(half.join(' ')), { name: 'Transport Exception' }),
    );
    for (const payload of [errors, [{ errors }]]) {
      const text = maskedText(payload);
      expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
    }
  });

  it('leaves no half of a phrase beside text that is left out', () => {
    const halves = splitWords(WORDS_12, [6, 6]).map((half) => half.join(' '));
    const filler = Array.from({ length: 12 }, () => '- '.repeat(4000));
    const list = [...filler, '- '.repeat(1980), ...halves];
    const nodes = Array.from({ length: 2999 }, (_, index) => index);
    for (const payload of [
      { list, tab: 'home' },
      { nodes, last: halves[0], more: halves[1] },
    ]) {
      const result = sanitizeLogPayload(payload, {
        destination: 'server',
        event: 'e',
      });
      const text = JSON.stringify(result.payload);
      expect(WORDS_12.filter((word) => text.includes(word))).toEqual([]);
      expect(text).toContain('omitted');
      expect(result.findings).toEqual([]);
    }
  });

  it('does not look for a phrase in text that is left out', () => {
    const rows = splitWords(WORDS_12, [4, 4, 4]).map((row) => row.join(' '));
    const list = [
      ...Array.from({ length: 340 }, () => 'a '.repeat(150)),
      ...rows,
    ];
    const { payload, findings } = sanitizeLogPayload(
      { list },
      { destination: 'server', event: 'e' },
    );
    expect(findings).toEqual([]);
    expect(payload.list.slice(-3)).toEqual(
      rows.map(() => '[omitted: too large to check]'),
    );
  });

  it('masks a list of numbered words', () => {
    const payload = { list: WORDS_12.map((word, i) => `${i + 1}. ${word}`) };
    expect(maskedText(payload)).toBe('{"list":"[redacted recovery phrase]"}');
  });

  it('masks a phrase given as separate arguments', () => {
    expect(
      sanitizeLogPayload(WORDS_12, { destination: 'local', event: 'e' })
        .payload,
    ).toEqual(['[redacted recovery phrase]']);
  });
});

describe('keys', () => {
  it.each(Object.entries(PRIVATE_KEYS))('masks a private key: %s', (_, key) => {
    for (const payload of [
      [key],
      { value: key },
      { a: { b: [{ c: key }] } },
      [`import failed for ${key}, try again`],
      [`privateKey=${key}`],
      [JSON.stringify({ privateKey: key })],
      [new OneKeyLocalError(`bad key ${key}`)],
    ]) {
      const kinds = kindsIn(payload);
      expect(['private key', 'possible private key']).toContain(kinds[0]);
      expect(maskedText(payload)).not.toContain(key.slice(-40));
    }
  });

  it.each(Object.entries(EXTENDED_PUBLIC_KEYS))(
    'masks an extended public key: %s',
    (_, key) => {
      expect(kindsIn([key])).toEqual(['extended public key']);
      expect(kindsIn([`wpkh([d34db33f/84h/0h/0h]${key}/0/*)`])).toEqual([
        'extended public key',
      ]);
      expect(kindsIn({ accountId: `watching--0--${key}--P2WPKH` })).toEqual([
        'extended public key',
      ]);
    },
  );

  it('masks a key printed in groups or as bytes', () => {
    const pairs = HEX_KEY.match(/../g) ?? [];
    expect(kindsIn([pairs.join(':')])).toEqual(['possible private key']);
    expect(kindsIn([pairs.map((pair) => `0x${pair}`).join(', ')])).toEqual([
      'possible private key',
    ]);
    expect(kindsIn([`${HEX_KEY.slice(0, 32)}\n${HEX_KEY.slice(32)}`])).toEqual([
      'possible private key',
    ]);
    expect(kindsIn({ seed: hash('key') })).toEqual(['raw key bytes']);
    expect(kindsIn({ seed: Array.from(hash('key')) })).toEqual([
      'raw key bytes',
    ]);
    expect(kindsIn({ seed: new Uint8Array(hash('key')) })).toEqual([
      'raw key bytes',
    ]);
  });

  it('masks a key used as a field name', () => {
    const payload = { cache: { [XPUB]: 1 } };
    expect(kindsIn(payload)).toEqual(['extended public key']);
    expect(maskedText(payload)).not.toContain(XPUB);
  });

  it('masks a key that lies across the cut of a long text', () => {
    for (let lead = 7800; lead < 8100; lead += 7) {
      const text = `${'log '.repeat(lead / 4)}${XPUB} ${'end '.repeat(900)}`;
      expect(guardLogText(text, 'server')).not.toContain(XPUB.slice(0, 12));
    }
  });
});

describe('64-character hex', () => {
  it.each<[string, unknown[] | object]>([
    ['a field named for a transaction id', { txid: HEX_TX_ID }],
    ['a list of transaction ids', { txids: [HEX_TX_ID, `0x${HEX_TX_ID}`] }],
    ['an output', { selectedUtxoKeys: [`${HEX_TX_ID}:0`] }],
    ['a field named for a hash', { swapTxHash: `0x${HEX_TX_ID}` }],
    ['a checksum', { sha256: HEX_TX_ID, diffSha256: HEX_TX_ID }],
    ['a signature', { signature: BASE58_64_BYTES }],
    ['a label in a sentence', [`broadcast done, txid: ${HEX_TX_ID}`]],
    ['serialized data', [JSON.stringify({ txHash: HEX_TX_ID })]],
    ['an explorer link', [`https://example.com/tx/0x${HEX_TX_ID}`]],
    ['a Solana transaction', { txid: BASE58_64_BYTES }],
    ['a coin type', { type: `${MOVE_ADDRESS}::coin::USDC` }],
    ['an IBC denom', { denom: `ibc/${HEX_TX_ID.toUpperCase()}` }],
    ['a contract field with 0x', { tokenAddress: MOVE_ADDRESS }],
    ['a hash field with digits only', { txid: `0x${'12345678'.repeat(8)}` }],
    ['zero', { value: `0x${'0'.repeat(64)}` }],
    ['a long number', { amount: '1234567890'.repeat(6).padEnd(64, '0') }],
  ])('passes %s', (_, payload) => {
    expect(kindsIn(payload, 'local')).toEqual([]);
    expect(kindsIn(payload, 'server')).toEqual([]);
  });

  it.each<[string, unknown[] | object]>([
    ['no field name', [HEX_KEY]],
    ['a general field name', { value: HEX_KEY }],
    ['a contract field without 0x', { tokenAddress: HEX_KEY }],
    ['a sentence in a hash field', { txHash: `cannot sign with ${HEX_KEY}` }],
    ['base58 of 64 bytes', { value: BASE58_64_BYTES }],
    // No letter after 0x, as in private key 1.
    ['digits only after 0x', { privateKey: `0x${'0'.repeat(63)}1` }],
    ['digits only after 0x in a text', [`key 0x${'12345678'.repeat(8)}`]],
  ])('masks it with %s', (_, payload) => {
    expect(kindsIn(payload)).toEqual(['possible private key']);
  });

  it('passes an address of a Move chain in a local log only', () => {
    for (const payload of [
      { address: MOVE_ADDRESS },
      { accountId: `watching--637--${MOVE_ADDRESS}` },
    ]) {
      expect(kindsIn(payload, 'local')).toEqual([]);
      expect(kindsIn(payload, 'server')).toHaveLength(1);
    }
  });
});

describe('URL credentials', () => {
  it.each<[string, string, string]>([
    ['https://user:pa55@node.example.com/rpc', 'pa55', 'node.example.com/rpc'],
    ['wss://token123@node.example.com', 'token123', 'node.example.com'],
    [
      'request to https://a:b@c@host.example failed',
      'b@c',
      'host.example failed',
    ],
    [
      'https://example.com/a?apiKey=abcdefgh12345678&x=1',
      'abcdefgh12345678',
      '&x=1',
    ],
    [
      'https://mainnet.example.com/v3/0123456789abcdef0123456789abcdef',
      '0123456789abcdef',
      'mainnet.example.com/v3/',
    ],
  ])('masks the credential in %s', (url, credential, kept) => {
    for (const payload of [[url], { rpc: { url } }, [new Error(url)]]) {
      expect(kindsIn(payload)).toEqual(['URL credential']);
      expect(maskedText(payload)).not.toContain(credential);
      expect(maskedText(payload)).toContain(kept);
    }
  });
});

describe('URL credential parameters', () => {
  it.each<[string, string, string]>([
    [
      'https://example.com/login?user=7&password=hunter2&x=1',
      'https://example.com/login?user=7&password=hunter2&x=1',
      'hunter2',
    ],
    [
      'https://example.com/?client_secret=s3&x=1',
      'https://example.com/?client_secret=s3&x=1',
      's3',
    ],
    [
      'https://example.com/#access_token=abc&x=1',
      'https://example.com/#access_token=abc&x=1',
      'abc',
    ],
    [
      'a long password',
      `https://example.com/?pwd=${'Ab1-'.repeat(700)}&x=1`,
      'Ab1-',
    ],
    [
      'a long token',
      `https://example.com/?token=${'Ab1-'.repeat(700)}&x=1`,
      'Ab1-',
    ],
    [
      'a long user name',
      `https://${'Ab1-'.repeat(300)}@example.com/?x=1`,
      'Ab1-',
    ],
    ['password=hunter2&x=1', 'password=hunter2&x=1', 'hunter2'],
    [
      'login failed: pwd=hunter2 x=1',
      'login failed: pwd=hunter2 x=1',
      'hunter2',
    ],
    ['?pwd=abc&x=1', '?pwd=abc&x=1', 'abc'],
    ['%3Fpwd%3Dabc', '%3Fpwd%3Dabc', 'abc'],
  ])('masks the whole value in %s', (_, text, value) => {
    for (const destination of ['local', 'server'] as const) {
      const masked = guardLogText(text, destination);
      expect(masked).toContain('[redacted URL credential]');
      expect(masked).not.toContain(value);
      expect(masked.endsWith(text.includes('x=1') ? 'x=1' : ']')).toBe(true);
      expect(guardLogText(masked, destination)).toBe(masked);
    }
  });

  it.each([
    'https://example.com/swap?token=USDC&seed=42',
    'https://example.com/?password=&x=1',
    'https://example.com/?secret=undefined',
  ])('passes %s', (text) => {
    expect(kindsIn([text], 'server')).toEqual([]);
  });
});

describe('URL credentials without a scheme', () => {
  it.each([
    'node.example.com/v3/0123456789abcdef0123456789abcdef',
    '/rpc?apiKey=abcdefgh12345678',
    '?pwd=abcdefgh12345678',
  ])('masks the credential in %s', (url) => {
    expect(kindsIn([url])).toEqual(['URL credential']);
    expect(maskedText([url])).not.toMatch(/abcdef/);
  });

  it('masks it in the URL of an opened page', () => {
    const key = '0123456789abcdef0123456789abcdef';
    expect(getDappUrlForLog(`https://node.example.com/v3/${key}`)).toBe(
      'node.example.com/v3/[redacted URL credential]',
    );
  });
});

describe('wallet addresses', () => {
  it.each(Object.entries(WALLET_ADDRESSES))(
    'masks it for the server only: %s',
    (_, address) => {
      for (const payload of [
        { value: address },
        [`no account for ${address}.`],
        { error: new OneKeyLocalError(`bad ${address}`) },
        { [address]: 1 },
        { accountId: `external--60--${address}` },
      ]) {
        expect(kindsIn(payload, 'server')).toEqual(['wallet address']);
        expect(maskedText(payload, 'server')).not.toContain(address);
        expect(kindsIn(payload, 'local')).toEqual([]);
      }
    },
  );

  it('passes a contract address in a listed field', () => {
    for (const address of [CONTRACT, SOLANA_ADDRESS, MOVE_ADDRESS]) {
      expect(kindsIn({ tokenAddress: address }, 'server')).toEqual([]);
      expect(
        kindsIn({ token: { contractAddress: address } }, 'server'),
      ).toEqual([]);
      expect(
        kindsIn({ itemId: address }, 'server', 'universalSearchClick'),
      ).toEqual([]);
    }
    expect(kindsIn({ itemId: CONTRACT }, 'server')).toEqual(['wallet address']);
  });

  it('passes the token page and masks the account page', () => {
    const page = 'https://app.example.com';
    expect(
      kindsIn({ currentUrl: `${page}/market/token/eth/${CONTRACT}` }, 'server'),
    ).toEqual([]);
    expect(
      kindsIn(
        { currentUrl: `${page}/url-account/eth/${EVM_ADDRESS}` },
        'server',
      ),
    ).toEqual(['wallet address']);
  });

  it.each(['alice.near', 'alice.eth', `0x${'0'.repeat(30)}${'12'.repeat(5)}`])(
    'masks the account of an account page by its place: %s',
    (account) => {
      const page = 'https://localhost/url-account/eth';
      for (const url of [
        `${page}/${account}?tab=1`,
        encodeURIComponent(`${page}/${account}`),
      ]) {
        const payload = { properties: { $referrer: url } };
        expect(kindsIn(payload, 'server')).toEqual(['wallet address']);
        expect(maskedText(payload, 'server')).not.toContain(account);
        expect(kindsIn(payload, 'local')).toEqual([]);
      }
      const masked = guardLogText(`${page}/${account}?tab=1`, 'server');
      expect(masked).toBe(`${page}/[redacted wallet address]?tab=1`);
      expect(guardLogText(masked, 'server')).toBe(masked);
      expect(guardLogText(`${page}/--`, 'server')).toBe(`${page}/--`);
    },
  );

  it('still masks a key in a listed field', () => {
    expect(kindsIn({ tokenAddress: XPUB }, 'server')).toEqual([
      'extended public key',
    ]);
    expect(
      kindsIn({ copiedContent: PHRASE_12 }, 'server', 'dexCopyCA'),
    ).toEqual(['recovery phrase']);
  });
});

describe('ordinary content', () => {
  const ordinary: [string, unknown[] | object][] = [
    [
      'token symbols',
      {
        from: 'USDC',
        to: 'WETH',
        list: [
          'BTC',
          'ETH',
          'SOL',
          'DOGE',
          'PEPE',
          'LINK',
          'UNI',
          'AAVE',
          'ARB',
          'OP',
          'TON',
          'TRX',
        ],
      },
    ],
    [
      'network ids',
      { networkId: 'evm--1', impl: 'tbtc--0', path: "m/84'/0'/0'/0/0" },
    ],
    [
      'native token placeholders',
      { a: `0x${'0'.repeat(40)}`, b: `0x${'eE'.repeat(20)}` },
    ],
    [
      'long numbers',
      {
        value:
          '115792089237316195423570985008687907853269984665640564039457584007913129639935',
        time: 1_798_761_600_000,
      },
    ],
    [
      'a UUID',
      {
        id: '0193f0c4-5b1e-7c3a-9a53-2f6d1b7e4c11',
        $insertId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      },
    ],
    ['a commit', { githubSHA: '51c79d408f0a5e0b4c9ff1e2d3c4b5a697887766' }],
    [
      'a sentence',
      [
        'The transaction could not be sent because the network fee is higher than the balance of the account. Please try again later or choose another network to continue.',
      ],
    ],
    [
      'a sentence of common words',
      [
        'You can use this card at any store that will accept it and then pay the same price there',
      ],
    ],
    [
      'an API path',
      {
        url: 'https://wallet.example.com/swap/v1/quote?fromTokenAmount=100&slippage=0.5',
      },
    ],
    ['a stack', [new Error('Request failed with status code 500').stack ?? '']],
    [
      'a file name',
      { file: 'main.0123456789abcdef0123.bundle.js', locale: 'zh-CN' },
    ],
    [
      'a push id',
      [
        'JPush registerID (strip spaces): '.concat(
          HEX_TX_ID.replace(/(.{8})/g, '$1 ').trimEnd(),
        ),
      ],
    ],
    [
      'empty values',
      { a: null, b: undefined, c: '', d: [], e: {}, f: 0, g: false },
    ],
  ];
  it.each(ordinary)('passes %s unchanged', (_, payload) => {
    for (const destination of ['local', 'server'] as const) {
      const result = sanitizeLogPayload(payload, { destination, event: 'e' });
      expect(result.findings).toEqual([]);
      expect(result.payload).toEqual(payload);
      expect(JSON.stringify(result.payload)).toBe(JSON.stringify(payload));
    }
  });
});

describe('the form a payload is logged in', () => {
  const createValues = (value: string) => ({
    map: new Map([['My savings', value]]),
    set: new Set(['My savings', value]),
    date: new Date(0),
    pattern: /a/,
    error: Object.assign(new Error(value, { cause: { note: 'extra' } }), {
      code: 7,
    }),
    request: { toJSON: () => ({ id: 1 }) },
    list: [undefined, null, 1],
    none: undefined,
  });

  it.each(['plain', XPUB])('adds nothing to a request: %s', (value) => {
    const payload = createValues(value);
    const safe = sanitizeLogPayload(payload, {
      destination: 'server',
      event: 'e',
    }).payload;
    expect(JSON.stringify(safe)).toBe(JSON.stringify(payload));
  });

  it('adds nothing to a local log when it masks', () => {
    const payload = createValues(XPUB);
    const safe = sanitizeLogPayload(payload, {
      destination: 'local',
      event: 'e',
    }).payload;
    expect(JSON.stringify(safe)).toBe(JSON.stringify(payload));
    // The console prints the entries.
    expect(safe.map).toEqual(
      new Map([['My savings', '[redacted extended public key]']]),
    );
    expect(safe.set).toEqual(
      new Set(['My savings', '[redacted extended public key]']),
    );
  });

  it('keeps the printed fields of a masked error only', () => {
    const error = Object.assign(
      new Error(`no ${XPUB}`, { cause: { note: 'extra' } }),
      { code: 7, errors: ['extra'] },
    );
    const printed = {
      name: 'Error',
      code: 7,
      message: 'no [redacted extended public key]',
    };
    for (const payload of [[error], [[error]]]) {
      const text = maskedText(payload);
      expect(text).not.toContain(XPUB);
      const [logged] = (JSON.parse(text) as unknown[]).flat();
      expect(logged).toEqual({ ...printed, stack: expect.any(String) });
    }
  });

  it('copies all of a server payload, so later changes are not sent', () => {
    const payload = {
      order: { items: [{ note: 'a' }], at: new Date(0) },
      request: { toJSON: () => payload.order },
    };
    const safe = sanitizeLogPayload(payload, {
      destination: 'server',
      event: 'e',
    }).payload;
    const before = JSON.stringify(safe);
    payload.order.items[0].note = XPUB;
    payload.order.items.push({ note: XPUB });
    payload.order.at.setTime(1);
    expect(JSON.stringify(safe)).toBe(before);
  });

  it('prints a clean error as without the check', () => {
    const error = Object.assign(new OneKeyLocalError('failed'), { code: 7 });
    const [safe] = sanitizeLogPayload([error], {
      destination: 'local',
      event: 'e',
    }).payload;
    expect(safe).toBeInstanceOf(Error);
    expect(stringifyFunc(safe)).toBe(stringifyFunc(error));
    expect(stringifyFunc({ safe })).toBe(stringifyFunc({ safe: error }));
  });

  it('logs the values it checked when a later read gives others', () => {
    for (const destination of ['local', 'server'] as const) {
      let reads = 0;
      const next = () => {
        reads += 1;
        return `read ${reads}`;
      };
      const createPayload = () => [
        {
          record: {
            get value() {
              return next();
            },
          },
          json: { toJSON: () => ({ value: next() }) },
          error: Object.assign(new Error('failed'), {
            toJSON: () => ({ value: next() }),
          }),
        },
        Object.defineProperty(new Error('failed'), 'code', { get: next }),
      ];
      const safe = sanitizeLogPayload(createPayload(), {
        destination,
        event: 'e',
      }).payload;
      const readsInCheck = reads;
      const text = stringifyFunc(...safe);
      expect(stringifyFunc(...safe)).toBe(text);
      expect(text).toContain('read 1');
      expect(reads).toBe(readsInCheck);
    }
  });

  it('reads no more of a long list than it logs', () => {
    for (const destination of ['local', 'server'] as const) {
      let reads = 0;
      const list = new Proxy([`a ${XPUB}`], {
        get(target, key) {
          if (key === 'length') {
            return 1_000_000;
          }
          if (typeof key === 'string' && /^\d+$/.test(key)) {
            reads += 1;
            return target[0];
          }
          return Reflect.get(target, key) as unknown;
        },
        has: () => true,
      });
      let steps = 0;
      const set = new Set<number>();
      set[Symbol.iterator] = function* iterate() {
        for (; steps < 1_000_000; steps += 1) {
          yield steps;
        }
        return undefined;
      };
      for (const payload of [{ list }, { set }]) {
        sanitizeLogPayload(payload, { destination, event: 'e' });
      }
      expect(reads).toBeLessThan(10_000);
      expect(steps).toBeLessThan(10_000);
    }
  });
});

describe('guardLogPayload', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = previousNodeEnv;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  const options = { destination: 'server' as const, event: 'swapQuote' };

  it('throws in tests and names the event, field and remedy, not the value', () => {
    let message = '';
    try {
      guardLogPayload({ error: { message: `no ${EVM_ADDRESS}` } }, options);
    } catch (error) {
      expect(error).toBeInstanceOf(LogPrivacyError);
      message = (error as Error).message;
    }
    expect(message).toContain('"swapQuote"');
    expect(message).toContain('"error.message"');
    expect(message).toContain('wallet address');
    expect(message).toContain('Log the network id');
    expect(message).not.toContain(EVM_ADDRESS.slice(2, 12));
  });

  it('does not print a private field name', () => {
    expect(() => guardLogPayload({ [EVM_ADDRESS]: XPUB }, options)).toThrow(
      LogPrivacyError,
    );
    try {
      guardLogPayload({ [EVM_ADDRESS]: XPUB }, options);
    } catch (error) {
      expect((error as Error).message).not.toContain(EVM_ADDRESS);
      expect((error as Error).message).not.toContain(XPUB);
    }
  });

  it('reports once in development, without the value, and masks it', () => {
    process.env.NODE_ENV = 'development';
    jest.useFakeTimers();
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    const payload = { from: EVM_ADDRESS, networkId: 'evm--1' };
    for (let round = 0; round < 3; round += 1) {
      expect(guardLogPayload(payload, options)).toEqual({
        from: '[redacted wallet address]',
        networkId: 'evm--1',
      });
    }
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(String(consoleError.mock.calls[0][0])).not.toContain(EVM_ADDRESS);
    expect(() => jest.runAllTimers()).toThrow(LogPrivacyError);
  });

  it('only masks in production, and leaves the input as it is', () => {
    process.env.NODE_ENV = 'production';
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    const payload = { message: `x ${EVM_ADDRESS}`, count: 2 };
    expect(guardLogPayload(payload, options)).toEqual({
      message: 'x [redacted wallet address]',
      count: 2,
    });
    expect(payload.message).toContain(EVM_ADDRESS);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('masks an error in a local log and adds nothing to a request', () => {
    process.env.NODE_ENV = 'production';
    const error = new Error(`x ${XPUB}`);
    const [local] = guardLogPayload([error], {
      ...options,
      destination: 'local',
    });
    expect(local.message).toBe('x [redacted extended public key]');
    expect(JSON.stringify(guardLogPayload({ error, count: 2 }, options))).toBe(
      '{"error":{},"count":2}',
    );
  });

  it('never throws in production, and never lets an unread value through', () => {
    process.env.NODE_ENV = 'production';
    const circular: Record<string, unknown> = { name: 'a' };
    circular.self = circular;
    const unreadable = {
      get secret() {
        throw new OneKeyLocalError('no');
      },
    };
    let deep: Record<string, unknown> = { key: XPUB };
    for (let depth = 0; depth < 50; depth += 1) {
      deep = { deep };
    }
    const proxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new OneKeyLocalError('no');
        },
      },
    );
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    for (const payload of [
      revoked,
      { revoked },
      { circular },
      { unreadable },
      { deep },
      { proxy },
      proxy,
      { list: Array.from({ length: 20_000 }, () => `a ${XPUB}`) },
      { text: '\uD800'.repeat(30) },
      { fn: () => 1, symbol: Symbol('a'), big: 10n },
      Object.create(null) as object,
    ]) {
      const safe = guardLogPayload(payload, options);
      expect(safe).toBeDefined();
    }
    expect(JSON.stringify(guardLogPayload({ deep }, options))).not.toContain(
      XPUB,
    );
  });

  it.each<[string, () => Error]>([
    [
      'a custom field',
      () => Object.assign(new Error('failed'), { details: { key: XPUB } }),
    ],
    [
      'the JSON form, as of a request error',
      () =>
        Object.assign(new Error('failed'), {
          toJSON: () => ({ message: 'failed', config: { data: XPUB } }),
        }),
    ],
    ['the cause', () => new Error('failed', { cause: new Error(XPUB) })],
  ])('reads %s of an error', (_, createError) => {
    process.env.NODE_ENV = 'production';
    for (const destination of ['local', 'server'] as const) {
      for (const payload of [{ error: createError() }, [createError()]]) {
        const result = sanitizeLogPayload(payload, { destination, event: 'e' });
        expect(result.findings.map(({ kind }) => String(kind))).toContain(
          'extended public key',
        );
        const [error] = Object.values(result.payload) as Error[];
        expect(JSON.stringify(error)).not.toContain(XPUB);
        expect(error).not.toHaveProperty('cause.message', XPUB);
      }
    }
  });

  it('masks the same text again without a change', () => {
    const text = guardLogText(`${EVM_ADDRESS} ${XPUB}`, 'server');
    expect(text).toBe(
      '[redacted wallet address] [redacted extended public key]',
    );
    expect(guardLogText(text, 'server')).toBe(text);
  });

  it('reads a long field name once, not for each word', () => {
    const key = `${'9'.repeat(1000)}a`;
    const start = performance.now();
    guardLogPayload(
      { [key]: Array.from({ length: 1000 }, () => 'aa bb cc') },
      { destination: 'server', event: 'e' },
    );
    expect(performance.now() - start).toBeLessThan(500);
  });

  it.each([2000, 4000, 8000])(
    'reads a quote and %i backslashes in linear time',
    (size) => {
      const text = `"${'\\'.repeat(size)}`;
      const start = performance.now();
      // The same number of characters for each size.
      for (let run = 0; run < 160_000 / size; run += 1) {
        guardLogText(text, 'server');
      }
      expect(performance.now() - start).toBeLessThan(200);
    },
  );

  it('reads long hostile text in linear time', () => {
    for (const text of [
      'a'.repeat(500_000),
      '://'.repeat(100_000),
      'abandon '.repeat(60_000),
      '\\"'.repeat(200_000),
      '0x'.repeat(200_000),
      '/v1/'.repeat(100_000),
      '-'.repeat(400_000),
    ]) {
      const start = performance.now();
      guardLogText(text, 'server');
      expect(performance.now() - start).toBeLessThan(500);
    }
  });
});
