import wordList from 'bip39/src/wordlists/english.json';

// cspell:ignore tpv dgpv nsec privkey

// This many list words in a row are not a search. Ordinary text rarely has
// five (about 0.5% of the sentences in the app's own English copy, nearly all
// of them longer than a search), and a list of 11 words or more still has five
// in a row with any one of them misspelled.
const MAX_LIST_WORDS_IN_A_ROW = 4;
// The path of a link can be a title, so a link may have more.
const MAX_LIST_WORDS_IN_A_ROW_IN_LINK = 10;
// Text of this many short words and nothing else is not a search either,
// whether or not the words are on the list.
const MIN_SHORT_WORDS = 12;
const SHORT_WORD = /^[a-z]{3,8}$/;

// Values with a prefix of their own, matched without regard to case.
const PREFIXED_VALUE =
  /^(?:[xyztuv]prv|[lm]tpv|dgpv|nsec1|[a-z]*privkey1)[0-9a-z]{20,}$/i;
// Values known by their length and alphabet only. Addresses in these alphabets
// have other lengths, except 32-byte hex: nothing tells the uses of that form
// apart, so it is not searched unless PUBLIC_FORMS or a link names its use.
const PLAIN_VALUES = [
  // 32 bytes, also with the leading zeros after 0x left out.
  /^(?:0x[0-9a-f]{41,64}|[0-9a-f]{64})$/i,
  // 32 bytes after a type byte, 64 bytes or more, and hex of a JSON object.
  /^(?:(?:00|ed)[0-9a-f]{64}|(?:0x)?(?:[0-9a-f]{128,}|7b22[0-9a-f]{26,}))$/i,
  // Base58 of 32 bytes with a version and a checksum, and of 64 bytes.
  /^(?:[1-9A-HJ-NP-Za-km-z]{51,52}|[1-9A-HJ-NP-Za-km-z]{85,88})$/,
  // Base32 with a version and a checksum.
  /^S[A-Z2-7]{55}$/,
];
// A Move type (0x…::module::NAME), an IBC denom and a TON raw address.
const PUBLIC_FORMS =
  /0x[0-9a-f]+::\w+|\bibc\/[0-9a-f]{64}\b|(?:^|\s)(?:0|-1):[0-9a-f]{64}\b/gi;
// One link or host name, with or without a scheme.
const LINK =
  /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[\w-]+\.)+[a-z][a-z0-9-]+(?::\d+)?(?:[/?#]\S*)?$/i;
// A wrapped value has whole lines of at least this length.
const MIN_WRAPPED_LINE_LENGTH = 16;
const INVISIBLE_CHARACTERS =
  /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

let listWords: Set<string> | undefined;

function hasTooManyListWords(words: string[], max: number): boolean {
  listWords ??= new Set(wordList);
  let inARow = 0;
  for (const word of words) {
    inARow = listWords.has(word) ? inARow + 1 : 0;
    if (inARow > max) {
      return true;
    }
  }
  return false;
}

function isUnsearchableText(text: string): boolean {
  const isLink = LINK.test(text);
  // Letters only, so numbering, punctuation and line breaks do not matter.
  const words =
    text
      .toLowerCase()
      .replace(/\d+(?:st|nd|rd|th)\b/g, ' ')
      .match(/[a-z]+/g) ?? [];
  if (
    hasTooManyListWords(
      words,
      isLink ? MAX_LIST_WORDS_IN_A_ROW_IN_LINK : MAX_LIST_WORDS_IN_A_ROW,
    ) ||
    (!isLink &&
      words.length >= MIN_SHORT_WORDS &&
      words.every((word) => SHORT_WORD.test(word)))
  ) {
    return true;
  }

  const values = text.replace(PUBLIC_FORMS, ' ').split(/[^0-9a-z]+/i);
  if (values.some((value) => PREFIXED_VALUE.test(value))) {
    return true;
  }
  if (isLink) {
    return false;
  }
  // Hex written in groups, and a value wrapped over lines.
  if (/^[0-9a-f]{64}$/i.test(values.join(''))) {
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

/**
 * Whether text typed into a search box is something other than a search: a run
 * of word-list words, or a long encoded value. Such text is not searched,
 * logged or saved. It is for typed text only, not for an address or a contract
 * that code supplies.
 */
export function isUnsearchableInput(input: string | undefined): boolean {
  const text = input?.normalize('NFKC').trim();
  if (!text) {
    return false;
  }
  // An invisible character can stand inside a word or between two.
  return ['', ' '].some((replacement) =>
    isUnsearchableText(text.replace(INVISIBLE_CHARACTERS, replacement).trim()),
  );
}
