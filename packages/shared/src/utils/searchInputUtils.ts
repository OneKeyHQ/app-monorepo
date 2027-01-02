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
const MIN_LIST_WORDS_IN_LINK_WINDOW = 10;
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
// Latin word lists reach 9 letters (Italian BIP39) and up to 12 in other lists.
const SHORT_WORD =
  /^(?:[a-z\u00df-\u024f]{3,12}|[\uac00-\ud7a3\u3041-\u3096]{2,8})$/;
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
// Cardano 33-byte asset unit starting with 00 or ed.
const ADA_PREFIXED_ASSET_UNIT = /^(?:00|ed)[0-9a-f]{64}$/i;
// Values that can appear as transaction hashes/signatures inside explorer URLs.
const TX_HASH_VALUES = [HEX_32_BYTES, BASE58_64_BYTES];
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
const PLAIN_VALUES = [...TX_HASH_VALUES, ...NON_TX_PLAIN_VALUES];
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
    if (isListed[isListed.length - 1 - LIST_WORDS_WINDOW]) {
      inWindow -= 1;
    }
    if (
      inARow > max ||
      (isListed.length >= LIST_WORDS_WINDOW && inWindow >= minInWindow)
    ) {
      return true;
    }
  }
  return !isLink && words.some(isJoinedWordList);
}

function hasShortWordList(words: string[]): boolean {
  if (words.length < MIN_SHORT_WORDS) {
    return false;
  }
  const isShort: boolean[] = [];
  let inARow = 0;
  let inWindow = 0;
  for (const word of words) {
    const matched = SHORT_WORD.test(word);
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
    isWordList(words, isLink) ||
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
    ADA_PREFIXED_ASSET_UNIT.test(text)
  ) {
    return true;
  }
  // An invisible character can stand inside a word or between two.
  return !['', ' '].some((replacement) =>
    isUnsearchableText(text.replace(INVISIBLE_CHARACTERS, replacement).trim()),
  );
}
