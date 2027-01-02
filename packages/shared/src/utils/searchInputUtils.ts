import wordList from 'bip39/src/wordlists/english.json';

import {
  IMPL_ADA,
  IMPL_APTOS,
  IMPL_CKB,
  IMPL_NEAR,
  IMPL_STARKNET,
  SEPERATOR,
} from '../engine/engineConsts';

// cspell:ignore tpv dgpv nsec privkey drep

// More list words in a row than this are not a search. Ordinary text rarely has
// five (about 0.5% of the sentences in the app's own English copy).
const MAX_LIST_WORDS_IN_A_ROW = 4;
// The path of a link can be a title, so a link may have more.
const MAX_LIST_WORDS_IN_A_ROW_IN_LINK = 10;
// Nor are 11 words in a row of which any 8 are on the list, which allows for
// three misspelled ones.
const LIST_WORDS_WINDOW = 11;
const MIN_LIST_WORDS_IN_WINDOW = 8;
// For links, allow up to 10 consecutive list words (e.g. a long article slug),
// while still rejecting a 12-word phrase with a typo in the path or query.
const LIST_WORDS_LINK_WINDOW = 12;
const MIN_LIST_WORDS_IN_LINK_WINDOW = 11;
// Nor is text of mostly word-list-length words: the lists of other languages
// are not bundled here.
const MIN_SHORT_WORDS = 11;
const SHORT_WORDS_WINDOW = 12;
const MIN_SHORT_WORDS_IN_WINDOW = 11;
// Runs of letters: Latin, Hangul, Hiragana and Han.
const WORDS =
  /[a-z\u00df-\u024f]+|[\uac00-\ud7a3]+|[\u3041-\u3096]+|[\u3400-\u9fff]+/g;
// What stands between the words of a text. Digits do not: they split an address
// into short runs of letters too.
const WORD_SEPARATORS =
  /[^0-9a-z\u00df-\u024f\uac00-\ud7a3\u3041-\u3096\u3400-\u9fff]+/;
// Nine letters only with a final vowel, as on the Italian BIP39 list (all
// other NFKC BIP39 Latin lists and SLIP-39 are 3-8 letters).
const SHORT_WORD =
  /^(?:[a-z\u00df-\u024f]{3,8}|[a-z]{8}[aeio]|[\uac00-\ud7a3\u3041-\u3096]{2,8})$/;
// Closed-class prose function words (articles, pronouns, auxiliaries,
// prepositions, conjunctions, adverbs) with zero overlap against all
// non-English BIP39 lists and SLIP-39, preventing natural-language questions
// from matching the generic word-length window heuristic. English BIP39 is
// matched directly via `listWords`.
// cspell:ignore dont cant wont doesnt didnt isnt arent cómo para como unos unas
// cspell:ignore desde hacia esta estos estas puede puedo pueden está están
// cspell:ignore tiene tienen todos della delle dello degli dalla nella mio mia
// cspell:ignore miei tuo tua suo sua questo questa questi senza dopo può posso
// cspell:ignore sulla anche più pour avec dans une qui pas mon ton tes sont
// cspell:ignore comme sans après avant vers chez comment pourquoi votre notre
// cspell:ignore leurs cette ces tout tous très être avoir peut und der die das
// cspell:ignore den dem ein eine einen einem einer mit von für nicht ist sind
// cspell:ignore auf aus wie ich mein meine oder aber wenn weil nach vor über
// cspell:ignore unter durch ohne kann wird com uma não mas sem seu sua seus
// cspell:ignore suas meu minha onde quando porque pode tem
const PROSE_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'your',
  'has',
  'had',
  'was',
  'were',
  'been',
  'would',
  'could',
  'might',
  'must',
  'shall',
  'why',
  'how',
  'which',
  'who',
  'whose',
  'whom',
  'their',
  'them',
  'these',
  'those',
  'does',
  'did',
  'not',
  'but',
  'are',
  'our',
  'across',
  'like',
  'about',
  'above',
  'below',
  'under',
  'over',
  'among',
  'around',
  'onto',
  'upon',
  'toward',
  'towards',
  'until',
  'unless',
  'although',
  'though',
  'however',
  'instead',
  'whether',
  'neither',
  'every',
  'other',
  'another',
  'several',
  'still',
  'never',
  'also',
  'only',
  'just',
  'even',
  'more',
  'such',
  'onekey',
  'then',
  'here',
  'once',
  'well',
  'ever',
  'outside',
  'after',
  'without',
  'through',
  'cannot',
  'than',
  'some',
  'many',
  'each',
  'while',
  'since',
  'during',
  'against',
  'within',
  'having',
  'using',
  'trying',
  'getting',
  'this',
  'will',
  'what',
  'when',
  'where',
  'there',
  'they',
  'into',
  'before',
  'because',
  'between',
  'please',
  'any',
  'its',
  'her',
  'his',
  'him',
  'she',
  'you',
  'can',
  'dont',
  'cant',
  'wont',
  'doesnt',
  'didnt',
  'isnt',
  'arent',
  'para',
  'como',
  'cómo',
  'con',
  'por',
  'una',
  'unos',
  'unas',
  'los',
  'las',
  'del',
  'que',
  'qué',
  'sin',
  'mis',
  'sus',
  'desde',
  'hacia',
  'entre',
  'esta',
  'estos',
  'estas',
  'puede',
  'puedo',
  'pueden',
  'son',
  'está',
  'están',
  'tiene',
  'tienen',
  'más',
  'muy',
  'todos',
  'per',
  'che',
  'gli',
  'dei',
  'della',
  'delle',
  'dello',
  'degli',
  'dal',
  'dalla',
  'nel',
  'nella',
  'non',
  'come',
  'mio',
  'mia',
  'miei',
  'tuo',
  'tua',
  'suo',
  'sua',
  'questo',
  'questa',
  'questi',
  'senza',
  'dopo',
  'può',
  'posso',
  'sul',
  'sulla',
  'tra',
  'fra',
  'anche',
  'più',
  'pour',
  'avec',
  'dans',
  'une',
  'des',
  'les',
  'qui',
  'pas',
  'par',
  'mon',
  'ton',
  'tes',
  'est',
  'sont',
  'comme',
  'sans',
  'après',
  'avant',
  'vers',
  'chez',
  'comment',
  'pourquoi',
  'votre',
  'notre',
  'leurs',
  'cette',
  'ces',
  'tout',
  'tous',
  'plus',
  'très',
  'être',
  'avoir',
  'peut',
  'und',
  'der',
  'die',
  'das',
  'den',
  'dem',
  'ein',
  'eine',
  'einen',
  'einem',
  'einer',
  'mit',
  'von',
  'für',
  'nicht',
  'ist',
  'sind',
  'auf',
  'aus',
  'wie',
  'ich',
  'mein',
  'meine',
  'oder',
  'aber',
  'wenn',
  'weil',
  'nach',
  'vor',
  'über',
  'unter',
  'durch',
  'ohne',
  'kann',
  'wird',
  'com',
  'uma',
  'das',
  'não',
  'mas',
  'sem',
  'seu',
  'sua',
  'seus',
  'suas',
  'meu',
  'minha',
  'onde',
  'quando',
  'porque',
  'pode',
  'tem',
]);
// Chinese text has no spaces, so single characters apart are a list as well.
const SINGLE_HAN = /^[\u3400-\u9fff]$/;
// A list whose separators are lost is at least this long, and list words make
// up half of it or more. An address can have as many letters in a row.
const MIN_JOINED_LENGTH = 36;
// Numbers of a list, and dates and times: 2025年1月1日.
const ORDINALS_AND_DATES = /\d(?:(?:st|nd|rd|th)\b|[年月日号號时時点點分秒])/g;

// 32 numbers or more that each fit in a byte.
const BYTE_LIST =
  /(?:\b(?:25[0-5]|2[0-4]\d|[01]?\d\d|\d)[^0-9a-z]+){31}(?:25[0-5]|2[0-4]\d|[01]?\d\d|\d)\b/i;

// Values with a prefix of their own, matched without regard to case. They are
// longer than an address that happens to start the same way.
const PREFIXED_VALUE =
  /^(?:[xyztuv]prv|[lm]tpv|dgpv|nsec1|[a-z]*privkey1)[0-9a-z]{55,}$/i;
// Bech32 private keys containing underscores (Cardano CIP-1852 / CIP-0005),
// matched before splitting on non-alphanumeric characters.
const UNDERSCORE_PREFIXED_VALUE =
  /\b(?:ed25519e?|root|acct|addr|stake|drep|policy|cc_(?:cold|hot))_x?sk1[02-9ac-hj-np-z]{50,}\b/i;
// PEM private key header/footer markers.
const PEM_PRIVATE_KEY_MARKER =
  /-----(?:BEGIN|END) (?:[A-Z0-9-]+ ){0,4}PRIVATE KEY(?: BLOCK)?-----/i;
// 20-byte EVM address embedded in text, excluded from word-list heuristics.
const EVM_ADDRESS_IN_TEXT = /\b0x[0-9a-f]{40}\b/gi;
// 32 bytes in hex, also with the leading zeros after 0x left out.
const HEX_32_BYTES = /^(?:0x[0-9a-f]{41,64}|[0-9a-f]{64})$/i;
// An address of this form can have letters only, in which words are found.
const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;
const BASE58_64_BYTES = /^[1-9A-HJ-NP-Za-km-z]{85,88}$/;
// Filecoin protocol-3 (BLS) address: `f3`/`t3` + 84 lowercase Base32 chars
// encoding 48-byte BLS pubkey + 4-byte BLAKE2b-32 checksum.
const FILECOIN_BLS_ADDRESS = /^[ft]3[a-z2-7]{84}$/;
const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
// RFC 7693 BLAKE2b initialization vector (32-bit little-endian word pairs).
const BLAKE2B_IV = new Uint32Array([
  0xf3_bc_c9_08, 0x6a_09_e6_67, 0x84_ca_a7_3b, 0xbb_67_ae_85, 0xfe_94_f8_2b,
  0x3c_6e_f3_72, 0x5f_1d_36_f1, 0xa5_4f_f5_3a, 0xad_e6_82_d1, 0x51_0e_52_7f,
  0x2b_3e_6c_1f, 0x9b_05_68_8c, 0xfb_41_bd_6b, 0x1f_83_d9_ab, 0x13_7e_21_79,
  0x5b_e0_cd_19,
]);
const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

/* eslint-disable no-bitwise */
// Single-block (<=128B) RFC 7693 BLAKE2b with 4-byte digest for Filecoin
// address checksum verification without pulling extra startup bundle deps.
function blake2b4SingleBlock(input: Uint8Array): Uint8Array {
  const m = new Uint32Array(32);
  for (let i = 0; i < input.length; i += 1) {
    m[i >> 2] |= input[i] << ((i & 3) * 8);
  }
  const h = new Uint32Array(BLAKE2B_IV);
  // Parameter block: digestLength=4, fanout=1, depth=1 -> 0x01010004.
  h[0] ^= 0x01_01_00_04;

  const v = new Uint32Array(32);
  v.set(h, 0);
  v.set(BLAKE2B_IV, 16);
  v[24] ^= input.length;
  v[28] = ~v[28];
  v[29] = ~v[29];

  const add64 = (
    aLo: number,
    aHi: number,
    bLo: number,
    bHi: number,
  ): [number, number] => {
    const lo = (aLo + bLo) >>> 0;
    const hi = (aHi + bHi + (lo < aLo >>> 0 ? 1 : 0)) >>> 0;
    return [lo, hi];
  };
  const mix = (
    a: number,
    b: number,
    c: number,
    d: number,
    xLo: number,
    xHi: number,
    yLo: number,
    yHi: number,
  ) => {
    const ai = a * 2;
    const bi = b * 2;
    const ci = c * 2;
    const di = d * 2;
    let [aLo, aHi] = add64(v[ai], v[ai + 1], v[bi], v[bi + 1]);
    [aLo, aHi] = add64(aLo, aHi, xLo, xHi);
    v[ai] = aLo;
    v[ai + 1] = aHi;

    let tLo = v[di] ^ aLo;
    let tHi = v[di + 1] ^ aHi;
    v[di] = tHi;
    v[di + 1] = tLo;

    let [cLo, cHi] = add64(v[ci], v[ci + 1], v[di], v[di + 1]);
    v[ci] = cLo;
    v[ci + 1] = cHi;

    tLo = v[bi] ^ cLo;
    tHi = v[bi + 1] ^ cHi;
    v[bi] = (tLo >>> 24) | (tHi << 8);
    v[bi + 1] = (tHi >>> 24) | (tLo << 8);

    [aLo, aHi] = add64(v[ai], v[ai + 1], v[bi], v[bi + 1]);
    [aLo, aHi] = add64(aLo, aHi, yLo, yHi);
    v[ai] = aLo;
    v[ai + 1] = aHi;

    tLo = v[di] ^ aLo;
    tHi = v[di + 1] ^ aHi;
    v[di] = (tLo >>> 16) | (tHi << 16);
    v[di + 1] = (tHi >>> 16) | (tLo << 16);

    [cLo, cHi] = add64(v[ci], v[ci + 1], v[di], v[di + 1]);
    v[ci] = cLo;
    v[ci + 1] = cHi;

    tLo = v[bi] ^ cLo;
    tHi = v[bi + 1] ^ cHi;
    v[bi] = (tLo << 1) | (tHi >>> 31);
    v[bi + 1] = (tHi << 1) | (tLo >>> 31);
  };

  for (let r = 0; r < 12; r += 1) {
    const s = BLAKE2B_SIGMA[r % 10];
    mix(
      0,
      4,
      8,
      12,
      m[s[0] * 2],
      m[s[0] * 2 + 1],
      m[s[1] * 2],
      m[s[1] * 2 + 1],
    );
    mix(
      1,
      5,
      9,
      13,
      m[s[2] * 2],
      m[s[2] * 2 + 1],
      m[s[3] * 2],
      m[s[3] * 2 + 1],
    );
    mix(
      2,
      6,
      10,
      14,
      m[s[4] * 2],
      m[s[4] * 2 + 1],
      m[s[5] * 2],
      m[s[5] * 2 + 1],
    );
    mix(
      3,
      7,
      11,
      15,
      m[s[6] * 2],
      m[s[6] * 2 + 1],
      m[s[7] * 2],
      m[s[7] * 2 + 1],
    );
    mix(
      0,
      5,
      10,
      15,
      m[s[8] * 2],
      m[s[8] * 2 + 1],
      m[s[9] * 2],
      m[s[9] * 2 + 1],
    );
    mix(
      1,
      6,
      11,
      12,
      m[s[10] * 2],
      m[s[10] * 2 + 1],
      m[s[11] * 2],
      m[s[11] * 2 + 1],
    );
    mix(
      2,
      7,
      8,
      13,
      m[s[12] * 2],
      m[s[12] * 2 + 1],
      m[s[13] * 2],
      m[s[13] * 2 + 1],
    );
    mix(
      3,
      4,
      9,
      14,
      m[s[14] * 2],
      m[s[14] * 2 + 1],
      m[s[15] * 2],
      m[s[15] * 2 + 1],
    );
  }
  const out0 = (h[0] ^ v[0] ^ v[16]) >>> 0;
  return new Uint8Array([
    out0 & 0xff,
    (out0 >>> 8) & 0xff,
    (out0 >>> 16) & 0xff,
    (out0 >>> 24) & 0xff,
  ]);
}

function isValidFilecoinBlsAddress(text: string): boolean {
  if (!FILECOIN_BLS_ADDRESS.test(text)) {
    return false;
  }
  const decoded = new Uint8Array(52);
  let bits = 0;
  let value = 0;
  let outIndex = 0;
  for (let i = 2; i < text.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(text[i]);
    if (idx < 0) {
      return false;
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      decoded[outIndex] = (value >>> bits) & 0xff;
      outIndex += 1;
    }
  }
  // Canonical RFC 4648 base32 requires zero trailing padding bits.
  if (outIndex !== 52 || (value & ((1 << bits) - 1)) !== 0) {
    return false;
  }
  const payload = new Uint8Array(49);
  payload[0] = 3;
  payload.set(decoded.subarray(0, 48), 1);
  const checksum = blake2b4SingleBlock(payload);
  for (let i = 0; i < 4; i += 1) {
    if (checksum[i] !== decoded[48 + i]) {
      return false;
    }
  }
  return true;
}
/* eslint-enable no-bitwise */

function isBase58Of64Bytes(value: string): boolean {
  return BASE58_64_BYTES.test(value) && !isValidFilecoinBlsAddress(value);
}

// Cardano 33-byte asset unit starting with 00 or ed.
const ADA_PREFIXED_ASSET_UNIT = /^(?:00|ed)[0-9a-f]{64}$/i;
// Encoded key formats that are never transaction hashes and are rejected even
// when embedded in a URL.
const NON_TX_PLAIN_VALUES = [
  // 32 bytes after a type byte, 64 bytes or more, and hex of a JSON object that
  // is longer than a hash.
  /^(?:(?:00|ed)[0-9a-f]{64}|(?:0x)?(?:[0-9a-f]{128,}|7b22[0-9a-f]{62,}))$/i,
  // Base58 of 32 bytes with a version and a checksum.
  /^[1-9A-HJ-NP-Za-km-z]{51,52}$/,
  // BIP-38 encrypted key (58-char Base58 starting with 6P; mixed case avoids
  // matching uppercase 58-char Base32 addresses).
  /^6P(?=[1-9A-HJ-NP-Za-km-z]*[a-km-z])[1-9A-HJ-NP-Za-km-z]{56}$/,
  // Base32 with a version and a checksum.
  /^S[A-Z2-7]{55}$/,
];
// Tight Base64 patterns for 32-byte (44 chars, `=` pad), 64-byte (88 chars,
// `==` pad) and ASN.1 DER private key headers; avoids 48-char TON addresses
// and normal long words.
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;
const BASE64_64_BYTES = /^[A-Za-z0-9+/]{85}[AQgw]==$/;
// cspell:ignore MC4CAQAwBQYDK2VwBCIE MFMCAQEwBQYDK2VwBCIE MIGEAgEAMBAGByqGSM49AgEG MHQCAQEE
const BASE64_DER_PRIVATE_KEY =
  /^(?:MC4CAQAwBQYDK2VwBCIE|MFMCAQEwBQYDK2VwBCIE|MIGEAgEAMBAGByqGSM49AgEG|MHQCAQEE)[A-Za-z0-9+/]{24,}={0,2}$/;
// A Move type (0x…::module::NAME), an IBC denom and a TON raw address.
const PUBLIC_FORMS =
  /0x[0-9a-f]+::\w+|\bibc\/[0-9a-f]{64}\b|(?:^|\s)(?:0|-1):[0-9a-f]{64}\b/gi;
// One link or host, a name or an IP address, with or without a scheme.
// Constrain label length (RFC 1035), label count and TLD format.
const LINK =
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:(?:[a-z0-9_-]{1,63}\.){1,5}(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})|(?:\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:.]+\]|localhost)(?::\d+)?(?:[/?#]\S*)?$/i;
// A wrapped value has whole lines of at least this length.
const MIN_WRAPPED_LINE_LENGTH = 16;
const INVISIBLE_CHARACTERS =
  /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

let listWords: Set<string> | undefined;

function isJoinedWordList(text: string): boolean {
  if (
    text.length < MIN_JOINED_LENGTH ||
    // Pure hex runs (with optional leading `x` from `0x`) are not joined word
    // lists; 32B/33B/64B+ hex values are handled separately.
    !/[g-z\u00df-\u024f]/.test(text.replace(/^x/, ''))
  ) {
    return false;
  }
  // The most letters that list words cover up to each position.
  const covered = [0];
  for (let end = 1; end <= text.length; end += 1) {
    covered[end] = covered[end - 1];
    for (let length = 3; length <= Math.min(8, end); length += 1) {
      if (listWords?.has(text.slice(end - length, end))) {
        covered[end] = Math.max(covered[end], covered[end - length] + length);
      }
    }
  }
  return covered[text.length] * 2 >= text.length;
}

function isWordList(words: string[], isLink: boolean): boolean {
  listWords ??= new Set(wordList);
  const max = isLink
    ? MAX_LIST_WORDS_IN_A_ROW_IN_LINK
    : MAX_LIST_WORDS_IN_A_ROW;
  const windowSize = isLink ? LIST_WORDS_LINK_WINDOW : LIST_WORDS_WINDOW;
  const minInWindow = isLink
    ? MIN_LIST_WORDS_IN_LINK_WINDOW
    : MIN_LIST_WORDS_IN_WINDOW;
  const isListed: boolean[] = [];
  let inARow = 0;
  let inWindow = 0;
  for (const word of words) {
    const listed = listWords.has(word) || SINGLE_HAN.test(word);
    isListed.push(listed);
    inARow = listed ? inARow + 1 : 0;
    inWindow += listed ? 1 : 0;
    if (isListed[isListed.length - 1 - windowSize]) {
      inWindow -= 1;
    }
    if (
      inARow > max ||
      (isListed.length >= windowSize && inWindow >= minInWindow)
    ) {
      return true;
    }
  }
  return !isLink && words.some(isJoinedWordList);
}

function hasLinkWordList(lowerCaseText: string): boolean {
  const withoutScheme = lowerCaseText.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const pathStart = withoutScheme.search(/[/?#]/);
  const parts =
    pathStart < 0
      ? [withoutScheme]
      : [withoutScheme.slice(0, pathStart), withoutScheme.slice(pathStart)];
  return parts.some((part) => {
    const partWords = part.replace(ORDINALS_AND_DATES, ' ').match(WORDS) ?? [];
    return isWordList(partWords, true);
  });
}

function hasShortWordList(words: string[]): boolean {
  if (words.length < MIN_SHORT_WORDS) {
    return false;
  }
  const isShort: boolean[] = [];
  let inARow = 0;
  let inWindow = 0;
  for (const word of words) {
    const matched = SHORT_WORD.test(word) && !PROSE_STOP_WORDS.has(word);
    isShort.push(matched);
    inARow = matched ? inARow + 1 : 0;
    inWindow += matched ? 1 : 0;
    if (isShort[isShort.length - 1 - SHORT_WORDS_WINDOW]) {
      inWindow -= 1;
    }
    if (
      inARow >= MIN_SHORT_WORDS ||
      (isShort.length >= SHORT_WORDS_WINDOW &&
        inWindow >= MIN_SHORT_WORDS_IN_WINDOW)
    ) {
      return true;
    }
  }
  return false;
}

function isKeystoreJson(text: string): boolean {
  if (!text.includes('{')) {
    return false;
  }
  // Substrate / Polkadot keystore JSON structure.
  if (
    /"encoded"\s*:\s*"[^"]{16,}"/.test(text) &&
    /"encoding"\s*:\s*\{/.test(text) &&
    /"(?:content|type)"\s*:/.test(text)
  ) {
    return true;
  }
  // Ethereum / Web3 keystore JSON structure.
  if (
    /"crypto"\s*:\s*\{/i.test(text) &&
    /"ciphertext"\s*:\s*"[0-9a-f]{32,}"/i.test(text)
  ) {
    return true;
  }
  return false;
}

function hasBase64EncodedKey(text: string): boolean {
  for (const rawToken of text.split(/[^A-Za-z0-9+/=_-]+/)) {
    const eqIndex = rawToken.indexOf('=');
    const token =
      eqIndex >= 0 && eqIndex < rawToken.length - 2
        ? rawToken.slice(eqIndex + 1)
        : rawToken;
    if (token.length < 44) {
      // eslint-disable-next-line no-continue
      continue;
    }
    if (
      BASE64_DER_PRIVATE_KEY.test(token) ||
      ((BASE64_32_BYTES.test(token) || BASE64_64_BYTES.test(token)) &&
        /[A-Z0-9+/]/.test(token))
    ) {
      return true;
    }
  }
  return false;
}

function isUnsearchableText(text: string): boolean {
  const isLink = LINK.test(text);
  // Letters only, so numbering, punctuation and line breaks do not matter.
  // Exclude 20-byte EVM addresses and public forms from word-list heuristics.
  const lowerCaseText = text
    .replace(PUBLIC_FORMS, ' ')
    .replace(EVM_ADDRESS_IN_TEXT, ' ')
    .toLowerCase();
  const words =
    lowerCaseText.replace(ORDINALS_AND_DATES, ' ').match(WORDS) ?? [];
  if (
    (isLink ? hasLinkWordList(lowerCaseText) : isWordList(words, false)) ||
    BYTE_LIST.test(text) ||
    UNDERSCORE_PREFIXED_VALUE.test(text) ||
    PEM_PRIVATE_KEY_MARKER.test(text) ||
    isKeystoreJson(text) ||
    hasBase64EncodedKey(text)
  ) {
    return true;
  }

  const values = text.replace(PUBLIC_FORMS, ' ').split(/[^0-9a-z]+/i);
  if (
    values.some(
      (value) =>
        PREFIXED_VALUE.test(value) ||
        NON_TX_PLAIN_VALUES.some((pattern) => pattern.test(value)),
    )
  ) {
    return true;
  }
  if (isLink) {
    return false;
  }
  if (
    lowerCaseText.split(WORD_SEPARATORS).length >= MIN_SHORT_WORDS &&
    hasShortWordList(words)
  ) {
    return true;
  }
  // Hex written in groups, and a value wrapped over lines.
  const groups = values.map((value) => value.replace(/^0x/i, ''));
  if (/^[0-9a-f]{64}$/i.test(groups.join(''))) {
    return true;
  }
  const lines = text.split(/\s+/);
  if (
    lines.length > 1 &&
    lines.slice(0, -1).every((line) => line.length >= MIN_WRAPPED_LINE_LENGTH)
  ) {
    const joinedLines = lines.join('');
    if (
      UNDERSCORE_PREFIXED_VALUE.test(joinedLines) ||
      hasBase64EncodedKey(joinedLines)
    ) {
      return true;
    }
    values.push(joinedLines);
  }
  return values.some(
    (value) =>
      PREFIXED_VALUE.test(value) ||
      HEX_32_BYTES.test(value) ||
      isBase58Of64Bytes(value) ||
      NON_TX_PLAIN_VALUES.some((pattern) => pattern.test(value)),
  );
}

// Networks where a token contract can be 32 bytes in hex, and the form it has
// there: an Aptos fungible asset, a Starknet token and the type args of a
// Nervos token; a NEAR implicit account and a Cardano asset unit.
const HEX_32_CONTRACT_FORMS: Record<string, RegExp | undefined> = {
  [IMPL_APTOS]: /^0x/i,
  [IMPL_STARKNET]: /^0x/i,
  [IMPL_CKB]: /^0x/i,
  [IMPL_NEAR]: /^[0-9a-f]{64}$/i,
  [IMPL_ADA]: /^[0-9a-f]{64}$/i,
};

function canBeTokenContract(hex: string, networkId?: string): boolean {
  if (!networkId) {
    return false;
  }
  const [impl] = networkId.split(SEPERATOR);
  return Boolean(HEX_32_CONTRACT_FORMS[impl]?.test(hex));
}

function normalizeText(input: string | undefined): string | undefined {
  return input?.normalize('NFKC').trim();
}

/**
 * Whether the text is a network-specific token contract format (32-byte hex on
 * Aptos/Starknet/CKB/NEAR/Cardano, or a 33-byte 00/ed-prefixed Cardano asset
 * unit) that is only searchable when scoped to that network.
 */
export function isNetworkScopedTokenContract(
  input: string | undefined,
  networkId?: string,
): boolean {
  const text = normalizeText(input);
  if (!text || !networkId) {
    return false;
  }
  if (HEX_32_BYTES.test(text)) {
    return canBeTokenContract(text, networkId);
  }
  return (
    networkId.split(SEPERATOR)[0] === IMPL_ADA &&
    ADA_PREFIXED_ASSET_UNIT.test(text)
  );
}

/**
 * Whether a search page looks this text up only when the user asks for it:
 * 32 bytes in hex, which have several meanings.
 */
export function isLookedUpOnRequest(input: string | undefined): boolean {
  return HEX_32_BYTES.test(normalizeText(input) ?? '');
}

/** What typed text is used for. */
export enum ESearchTextUse {
  /** Matched or shown in the app; no request, log or storage has the text. */
  Local = 'local',
  /** Looked up as words, logged or saved. */
  Name = 'name',
  /** Looked up as an address. */
  Address = 'address',
  /** Looked up as a token name or contract. */
  Token = 'token',
}

/**
 * Whether text typed into a search box may have this use. A run of word-list
 * words or a long encoded value is no search and has none. 32 bytes in hex and
 * 64 bytes in base58 have several meanings, so on their own they go only where
 * an address or a contract of that form is resolved. This is for typed text,
 * not for an address or a contract that code supplies.
 */
export function canUseSearchText(
  input: string | undefined,
  use: ESearchTextUse,
  // The network of a token search; left out where the search has none.
  networkId?: string,
  // Set true only for an explicit user-triggered lookup of an ambiguous
  // 32-byte 0x-prefixed hex value without a single target network.
  options?: { allowExplicitHexLookup?: boolean },
): boolean {
  const text = normalizeText(input);
  if (!text || EVM_ADDRESS.test(text)) {
    return true;
  }
  // Checksum-valid 86-char Filecoin f3/t3 BLS addresses may fall inside the
  // Base58 alphabet when they contain no lowercase 'l'; allow them directly.
  if (isValidFilecoinBlsAddress(text)) {
    return true;
  }
  const isHex = HEX_32_BYTES.test(text);
  if (isHex || isBase58Of64Bytes(text)) {
    switch (use) {
      case ESearchTextUse.Local:
        return true;
      case ESearchTextUse.Address:
        return isHex;
      case ESearchTextUse.Token:
        return (
          isHex &&
          (canBeTokenContract(text, networkId) ||
            (Boolean(options?.allowExplicitHexLookup) &&
              !networkId &&
              /^0x/i.test(text)))
        );
      default:
        return false;
    }
  }
  // A Cardano asset unit of 33 bytes can start like a key with a type byte.
  if (
    use === ESearchTextUse.Token &&
    networkId?.split(SEPERATOR)[0] === IMPL_ADA &&
    ADA_PREFIXED_ASSET_UNIT.test(text)
  ) {
    return true;
  }
  // An invisible character can stand inside a word or between two.
  return !['', ' '].some((replacement) =>
    isUnsearchableText(text.replace(INVISIBLE_CHARACTERS, replacement).trim()),
  );
}

export const testUtils = {
  getProseStopWords: (): readonly string[] =>
    Object.freeze([...PROSE_STOP_WORDS]),
};
