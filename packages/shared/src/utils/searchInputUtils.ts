import wordList from 'bip39/src/wordlists/english.json';

import {
  IMPL_ADA,
  IMPL_ALLNETWORKS,
  IMPL_APTOS,
  IMPL_CKB,
  IMPL_NEAR,
  IMPL_STARKNET,
  SEPERATOR,
} from '../engine/engineConsts';

// cspell:ignore tpv dgpv nsec privkey

// More list words in a row than this are not a search. Ordinary text rarely has
// five (about 0.5% of the sentences in the app's own English copy).
const MAX_LIST_WORDS_IN_A_ROW = 4;
// The path of a link can be a title, so a link may have more.
const MAX_LIST_WORDS_IN_A_ROW_IN_LINK = 10;
// Nor are 11 words in a row of which any 8 are on the list, which allows for
// three misspelled ones.
const LIST_WORDS_WINDOW = 11;
const MIN_LIST_WORDS_IN_WINDOW = 8;
// Nor is text of only short words, this many or more: the lists of other
// languages are not bundled here.
const MIN_SHORT_WORDS = 11;
// Runs of letters: Latin, Hangul, Hiragana and Han.
const WORDS =
  /[a-z\u00df-\u024f]+|[\uac00-\ud7a3]+|[\u3041-\u3096]+|[\u3400-\u9fff]+/g;
// What stands between the words of a text. Digits do not: they split an address
// into short runs of letters too.
const WORD_SEPARATORS =
  /[^0-9a-z\u00df-\u024f\uac00-\ud7a3\u3041-\u3096\u3400-\u9fff]+/;
// Nine letters only with a final vowel, as on the Italian list: in other
// languages many ordinary words are that long.
const SHORT_WORD =
  /^(?:[a-z\u00df-\u024f]{3,8}|[a-z]{8}[aeio]|[\uac00-\ud7a3\u3041-\u3096]{2,8})$/;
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
// 32 bytes in hex, also with the leading zeros after 0x left out.
const HEX_32_BYTES = /^(?:0x[0-9a-f]{41,64}|[0-9a-f]{64})$/i;
// An address of this form can have letters only, in which words are found.
const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;
const BASE58_64_BYTES = /^[1-9A-HJ-NP-Za-km-z]{85,88}$/;
// Values known by their length and alphabet only. Addresses in these alphabets
// have other lengths, except 32-byte hex.
const PLAIN_VALUES = [
  HEX_32_BYTES,
  BASE58_64_BYTES,
  // 32 bytes after a type byte, 64 bytes or more, and hex of a JSON object that
  // is longer than a hash.
  /^(?:(?:00|ed)[0-9a-f]{64}|(?:0x)?(?:[0-9a-f]{128,}|7b22[0-9a-f]{62,}))$/i,
  // Base58 of 32 bytes with a version and a checksum.
  /^[1-9A-HJ-NP-Za-km-z]{51,52}$/,
  // Base32 with a version and a checksum.
  /^S[A-Z2-7]{55}$/,
];
// A Move type (0x…::module::NAME), an IBC denom and a TON raw address.
const PUBLIC_FORMS =
  /0x[0-9a-f]+::\w+|\bibc\/[0-9a-f]{64}\b|(?:^|\s)(?:0|-1):[0-9a-f]{64}\b/gi;
// One link or host, a name or an IP address, with or without a scheme.
const LINK =
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:(?:[\w-]+\.)+[a-z][a-z0-9-]+|(?:\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:.]+\]|localhost)(?::\d+)?(?:[/?#]\S*)?$/i;
// A wrapped value has whole lines of at least this length.
const MIN_WRAPPED_LINE_LENGTH = 16;
const INVISIBLE_CHARACTERS =
  /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

let listWords: Set<string> | undefined;

function isJoinedWordList(text: string): boolean {
  if (text.length < MIN_JOINED_LENGTH) {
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
  const isListed: boolean[] = [];
  let inARow = 0;
  let inWindow = 0;
  for (const word of words) {
    const listed = listWords.has(word) || SINGLE_HAN.test(word);
    isListed.push(listed);
    inARow = listed ? inARow + 1 : 0;
    inWindow += listed ? 1 : 0;
    if (isListed[isListed.length - 1 - LIST_WORDS_WINDOW]) {
      inWindow -= 1;
    }
    if (
      inARow > max ||
      (!isLink &&
        isListed.length >= LIST_WORDS_WINDOW &&
        inWindow >= MIN_LIST_WORDS_IN_WINDOW)
    ) {
      return true;
    }
  }
  return !isLink && words.some(isJoinedWordList);
}

function isUnsearchableText(text: string): boolean {
  const isLink = LINK.test(text);
  // Letters only, so numbering, punctuation and line breaks do not matter.
  const lowerCaseText = text.toLowerCase();
  const words =
    lowerCaseText.replace(ORDINALS_AND_DATES, ' ').match(WORDS) ?? [];
  if (isWordList(words, isLink) || BYTE_LIST.test(text)) {
    return true;
  }

  const values = text.replace(PUBLIC_FORMS, ' ').split(/[^0-9a-z]+/i);
  if (values.some((value) => PREFIXED_VALUE.test(value))) {
    return true;
  }
  if (isLink) {
    return false;
  }
  if (
    words.length >= MIN_SHORT_WORDS &&
    lowerCaseText.split(WORD_SEPARATORS).length >= MIN_SHORT_WORDS &&
    words.every((word) => SHORT_WORD.test(word))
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
    lines.slice(0, -1).every((line) => line.length >= MIN_WRAPPED_LINE_LENGTH)
  ) {
    values.push(lines.join(''));
  }
  return values.some(
    (value) =>
      PREFIXED_VALUE.test(value) ||
      PLAIN_VALUES.some((pattern) => pattern.test(value)),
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
    return /^0x/i.test(hex);
  }
  const [impl] = networkId.split(SEPERATOR);
  return (
    impl === IMPL_ALLNETWORKS || Boolean(HEX_32_CONTRACT_FORMS[impl]?.test(hex))
  );
}

function normalizeText(input: string | undefined): string | undefined {
  return input?.normalize('NFKC').trim();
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
): boolean {
  const text = normalizeText(input);
  if (!text || EVM_ADDRESS.test(text)) {
    return true;
  }
  const isHex = HEX_32_BYTES.test(text);
  if (isHex || BASE58_64_BYTES.test(text)) {
    switch (use) {
      case ESearchTextUse.Local:
        return true;
      case ESearchTextUse.Address:
        return isHex;
      case ESearchTextUse.Token:
        return isHex && canBeTokenContract(text, networkId);
      default:
        return false;
    }
  }
  // A Cardano asset unit of 33 bytes can start like a key with a type byte.
  if (
    use === ESearchTextUse.Token &&
    networkId?.split(SEPERATOR)[0] === IMPL_ADA &&
    /^(?:00|ed)[0-9a-f]{64}$/i.test(text)
  ) {
    return true;
  }
  // An invisible character can stand inside a word or between two.
  return !['', ' '].some((replacement) =>
    isUnsearchableText(text.replace(INVISIBLE_CHARACTERS, replacement).trim()),
  );
}
