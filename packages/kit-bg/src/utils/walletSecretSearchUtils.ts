import { hmac } from '@noble/hashes/hmac';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { wordlists } from 'bip39';

import { validateMnemonic } from '@onekeyhq/core/src/secret/bip39';
import {
  checkPrivateKey,
  isHex64KeyFormat,
} from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import { SLIP39_WORD_LIST } from '@onekeyhq/shared/src/utils/slip39WordList';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import {
  XRP_PRIVATE_KEY,
  isBase58Of64Bytes,
  isExportedPrivateKey,
} from '@onekeyhq/shared/src/utils/walletKeyFormatUtils';

// Every BIP39 phrase length, longest first.
const MNEMONIC_WORD_COUNTS = [24, 21, 18, 15, 12];
// Text is read in parts. Every character that is not an ASCII letter or digit
// separates them: any space, control character, punctuation mark or symbol,
// and letters of other scripts, which no format below has. Kept are the
// characters a format below, or a public value of the same shape, is written
// with:
// - `:` NEAR keys (ed25519:…), TON raw addresses (0:…, -1:…), Sui and Aptos
//   types (0x…::module::NAME); a label before one is read below
// - `-` Aptos AIP-80 keys (ed25519-priv-…), TON raw addresses (-1:…)
// - `/` an IBC denom (ibc/…), which holds 32-byte hex
// and the other characters of a link (LINK_CHARACTERS), so a link is read
// whole.
const KEY_SEPARATORS = /[^0-9A-Za-z:\-/.?#@!$&*+=%_~]+/;
// No format below has one of these, so outside a link they separate too: a key
// followed by a full stop, after `KEY=`, or in `KEY_<key>` is read alone. In a
// link they do not: a transaction id in its query (…?txid=…) is public.
const LINK_CHARACTERS = /[.?#@!$&*+=%_~]+/;

type IAllowedKeyForms = { hex64: boolean; xrpKeyForm: boolean };

function isPrivateKey(text: string, allowed: IAllowedKeyForms): boolean {
  if (checkPrivateKey(text)) {
    return !(allowed.hex64 && isHex64KeyFormat(text));
  }
  if (XRP_PRIVATE_KEY.test(text)) {
    return !allowed.xrpKeyForm;
  }
  return isExportedPrivateKey(text) || isBase58Of64Bytes(text);
}

// What the browser would open as a link, by the check its address bar uses.
// Text it cannot encode (a lone surrogate) is no link, so it is still read in
// pieces below.
function isLink(text: string): boolean {
  try {
    return uriUtils.validateUrl(text) !== uriUtils.buildGoogleSearchUrl(text);
  } catch {
    return false;
  }
}

// A label and a colon before a key: a word (`privateKey:`, `key-1:`, `1:`, an
// 0x address and its key), or nothing, which is what is left of a quoted label
// ("privateKey":0x…). A double colon is part of a public value, a Sui or Aptos
// type (0x…::module::NAME), and so is `0:` or `-1:` before 64 hex, a TON raw
// address.
const TON_RAW_ADDRESS = /^(?:0|-1):[0-9a-f]{64}(?![0-9a-z])/i;
const LABEL_BEFORE_COLON =
  /^(?!0:[0-9a-f]{64}(?![0-9a-z]))(?:[A-Za-z0-9][\w.-]*)?:(?!:)/i;
// A word and a hyphen before a key (`private-key-`, `key-1-`).
const LABEL_BEFORE_HYPHEN = /^[A-Za-z0-9][\w.]*-/;

// `KEY:value` is read after the label, and after each label of several in a
// row (`wallet:privateKey:…`). A colon or hyphen at either end of a key is not
// part of it (`0x…:`), nor is a word joined to its end by one (`…-wallet`).
function hasKeyAfterLabels(
  piece: string,
  isKey: (text: string) => boolean,
): boolean {
  let rest = piece.replace(/[:-]+$/, '');
  // A word is read up to the end of its run of word characters, hyphens and
  // dots. The words after its hyphens end at the same place, so once one has
  // no label colon there, none of them is read for one again until a colon is
  // passed, and a long run is read once.
  let colonMayEndLabel = true;
  for (;;) {
    const lead = /^[:-]+/.exec(rest);
    if (lead !== null) {
      // The hyphen of `-1:` stays with its TON raw address.
      const kept = TON_RAW_ADDRESS.test(rest.slice(lead[0].length - 1)) ? 1 : 0;
      colonMayEndLabel ||= lead[0].includes(':');
      rest = rest.slice(lead[0].length - kept);
    }
    if (isKey(rest)) {
      return true;
    }
    const colonLabel: RegExpExecArray | null = colonMayEndLabel
      ? LABEL_BEFORE_COLON.exec(rest)
      : null;
    const label = colonLabel ?? LABEL_BEFORE_HYPHEN.exec(rest);
    if (label === null) {
      return false;
    }
    // A key with a word joined to its end (`…:memo`, `…-wallet`) reads as a
    // label, so the label is checked too. A colon label is read again by its
    // hyphens (`private-key-…:memo`, `…-wallet:backup`); it holds no colon, so
    // this reads each character once more at most.
    const body = label[0].slice(0, -1);
    if (colonLabel === null ? isKey(body) : hasKeyAfterLabels(body, isKey)) {
      return true;
    }
    colonMayEndLabel =
      colonLabel !== null || (colonMayEndLabel && !/^[A-Za-z0-9]/.test(rest));
    rest = rest.slice(label[0].length);
  }
}

function isPrivateKeyAfterLabels(
  piece: string,
  allowed: IAllowedKeyForms,
): boolean {
  return hasKeyAfterLabels(piece, (text) => isPrivateKey(text, allowed));
}

// For the tests, which compare the label reader with a simpler one.
export const walletSecretLabelReaderForTest = {
  hasKeyAfterLabels,
  isPrivateKey,
};

const SPLITS_FURTHER = /[.?#@!$&*+=%_~/]/;

// A part is read whole first, so a label keeps its `_`, `.` or digits
// (`key_1:…`, `wallet.0:…`). A part that is no link is then also read split at
// LINK_CHARACTERS (`KEY=value`, a key and a full stop) and at `/`.
function containsPrivateKey(part: string, allowed: IAllowedKeyForms): boolean {
  // In a path, 32-byte hex after a segment can be public (ibc/…, tx/…). First
  // in a path or after an empty segment it is not, nor is any other key.
  const inPath: IAllowedKeyForms = { ...allowed, hex64: true };
  if (isPrivateKeyAfterLabels(part, allowed)) {
    return true;
  }
  if (!SPLITS_FURTHER.test(part) || isLink(part)) {
    return false;
  }
  return part
    .split(LINK_CHARACTERS)
    .some(
      (piece) =>
        isPrivateKeyAfterLabels(piece, allowed) ||
        (piece.includes('/') &&
          piece
            .split('/')
            .some((segment, index, segments) =>
              isPrivateKeyAfterLabels(
                segment,
                index > 0 && segments[index - 1] !== '' ? inPath : allowed,
              ),
            )),
    );
}

// Hex written in groups, as some tools print a key: `00:01:…`, `0001 0203 …`,
// `0x00, 0x01, …`, or in two halves on two lines. A run of groups of one length
// (2 to 32 hex) is read as one string, so words and numbers that happen to be
// hex do not join up, and a longer value printed in bytes (a public key) is not
// read in pieces. Link characters with no space around them end a run: a link
// holds ids side by side (a Notion page and block) that are no key. With a
// space the run goes on across them (`<half> / <half>`), and the groups on
// each side are also read alone.
const HEX_GROUP_SEPARATORS = /[^0-9a-z/|]+/i;
const HEX_GROUP = /^[0-9a-f]{2,32}$/i;
function containsGroupedHexKey(
  text: string,
  allowed: IAllowedKeyForms,
): boolean {
  let run = '';
  let side = '';
  let groupLength = 0;
  // Two groups or more: one alone is read with the other parts.
  const isKeyRun = (value: string) =>
    value.length > groupLength && isPrivateKey(value, allowed);
  const groups = text
    .replace(/[^0-9a-z]+/gi, (separator) => {
      if (!/[/?#&=@]/.test(separator)) {
        return ' ';
      }
      return /\s/.test(separator) ? ' | ' : ' / ';
    })
    .split(HEX_GROUP_SEPARATORS)
    .map((group) => group.replace(/^0x/i, ''));
  return [...groups, ''].some((group) => {
    if (group === '|') {
      const found = isKeyRun(side);
      side = '';
      return found;
    }
    const isGroup = HEX_GROUP.test(group);
    if (isGroup && (!run || group.length === groupLength)) {
      run += group;
      side += group;
      groupLength = group.length;
      return false;
    }
    const found = isKeyRun(run) || (side !== run && isKeyRun(side));
    run = isGroup ? group : '';
    side = run;
    groupLength = group.length;
    return found;
  });
}

// Invisible format characters (Unicode category Cf): soft hyphens, zero-width
// spaces and joiners, direction marks, the byte order mark, tags. Listed,
// because Hermes has no reliable \p{…} support.
const INVISIBLE_FORMAT_CHARACTERS =
  /[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]|\uDB40[\uDC01\uDC20-\uDC7F]/g;

// For the checks only: full-width and other compatibility forms read as plain
// letters, digits and punctuation. Text with invisible characters is read
// twice: without them, for one inside a key or a word, and with a space for
// each, for one between words or before a key. The search text itself is not
// changed.
function getTextsToCheck(input: string): string[] {
  let text = input;
  try {
    text = input.normalize('NFKC');
  } catch {
    // Read as typed.
  }
  const joined = text.replace(INVISIBLE_FORMAT_CHARACTERS, '');
  return joined === text
    ? [text]
    : [joined, text.replace(INVISIBLE_FORMAT_CHARACTERS, ' ')];
}

// Percent-encoded bytes read as the text they encode, decoded again while that
// changes the text, 3 rounds at most. In a run that is no valid UTF-8, the
// ASCII characters are still decoded, and the other bytes are kept encoded.
const PERCENT_DECODE_ROUNDS = 3;
function decodePercentEncoding(text: string): string {
  let decoded = text;
  for (let round = 0; round < PERCENT_DECODE_ROUNDS; round += 1) {
    const next = decoded.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run.replace(/%[0-7][0-9A-Fa-f]/g, (byte) =>
          String.fromCharCode(parseInt(byte.slice(1), 16)),
        );
      }
    });
    if (next === decoded) {
      break;
    }
    decoded = next;
  }
  return decoded;
}

// Text with a localhost host is also read in parts, as typed: percent-encoding
// decoded, and split at every URL delimiter. It is not parsed as a URL, so no
// segment is dropped the way a parser drops `..`, and no part reads as a link:
// 32-byte hex anywhere in it counts as a key, a transaction hash included,
// while in the whole text it reads as part of a link.
function getLocalhostUrlParts(text: string): string[] | undefined {
  if (!uriUtils.isLocalhostUrl(text)) {
    return undefined;
  }
  return decodePercentEncoding(text).split(/[/\\?#&=@.]/);
}

// The place of each word on the BIP39 list, built on first use.
let bip39WordIndexes: Map<string, number> | undefined;
function getBip39WordIndex(word: string): number | undefined {
  bip39WordIndexes ??= new Map(
    wordlists.english.map((listWord, index) => [listWord, index] as const),
  );
  return bip39WordIndexes.get(word);
}

function isBip39ListWord(word: string): boolean {
  return getBip39WordIndex(word) !== undefined;
}

// An Algorand private key as wallets export it is 25 words of the BIP39 list.
// The first 24 hold the whole 32-byte key, 11 bits a word, lowest first, and
// the last only checks them. So 24 list words that hold 32 bytes and no more
// are a key, with or without a valid last word.
const ALGORAND_KEY_WORD_COUNT = 24;
// 2^256, written without `**`: a compiled Math.pow rejects a BigInt.
const ALGORAND_KEY_LIMIT = BigInt(`0x1${'0'.repeat(64)}`);
function isAlgorandKeyWords(words: string[]): boolean {
  let bits = 0n;
  for (let i = ALGORAND_KEY_WORD_COUNT - 1; i >= 0; i -= 1) {
    const index = getBip39WordIndex(words[i]);
    if (index === undefined) {
      return false;
    }
    bits = bits * 2048n + BigInt(index);
  }
  return bits < ALGORAND_KEY_LIMIT;
}

// A TON recovery phrase is 24 words of the BIP39 list that pass TON's own
// check in place of the BIP39 checksum: HMAC-SHA512 keyed with the phrase,
// then PBKDF2-SHA512 of that with 390 rounds, starts with a zero byte. That is
// what `tonValidateMnemonic` computes. It is computed here because that
// function is async and runs in a WebView on iOS and Android, and a search
// must not wait for one. TON wallets export 24 words, so no other length is
// checked.
const TON_PHRASE_WORD_COUNT = 24;
const TON_PHRASE_CHECK_SALT = 'TON seed version';
const TON_PHRASE_CHECK_ROUNDS = 390;
// The check takes about a millisecond with a JIT and far longer without one
// (iOS, Android). Text with more candidate windows than this is withheld
// unchecked: that many list words in a row are no search query.
const TON_PHRASE_MAX_CHECKED_WINDOWS = 8;
// One search asks several services about the same text. A result is kept
// under a digest of the words: never under the words, nor under the HMAC, from
// which the key is derived.
const TON_PHRASE_CHECK_MEMO_SIZE = 32;
const tonPhraseCheckMemo = new Map<string, boolean>();

export function isTonRecoveryPhraseWords(words: string[]): boolean {
  if (words.length !== TON_PHRASE_WORD_COUNT || !words.every(isBip39ListWord)) {
    return false;
  }
  const phrase = utf8ToBytes(words.join(' '));
  const digest = bytesToHex(sha256(phrase));
  const known = tonPhraseCheckMemo.get(digest);
  if (known !== undefined) {
    return known;
  }
  const seed = pbkdf2(
    sha512,
    hmac(sha512, phrase, new Uint8Array(0)),
    TON_PHRASE_CHECK_SALT,
    { c: TON_PHRASE_CHECK_ROUNDS, dkLen: 64 },
  );
  const isPhrase = seed[0] === 0;
  if (tonPhraseCheckMemo.size >= TON_PHRASE_CHECK_MEMO_SIZE) {
    // A Map lists its keys oldest first.
    const oldest = tonPhraseCheckMemo.keys().next().value;
    if (oldest !== undefined) {
      tonPhraseCheckMemo.delete(oldest);
    }
  }
  tonPhraseCheckMemo.set(digest, isPhrase);
  return isPhrase;
}

// What the TON check is run on: the windows of 24 words that are all on the
// list. Ordinary text has none, so it costs no hashing. Collects no more than
// one window past the number that is checked.
function addTonPhraseCandidates(run: string[], candidates: string[][]) {
  let listWordsInARow = 0;
  for (
    let index = 0;
    index < run.length && candidates.length <= TON_PHRASE_MAX_CHECKED_WINDOWS;
    index += 1
  ) {
    listWordsInARow = isBip39ListWord(run[index]) ? listWordsInARow + 1 : 0;
    if (listWordsInARow >= TON_PHRASE_WORD_COUNT) {
      candidates.push(run.slice(index + 1 - TON_PHRASE_WORD_COUNT, index + 1));
    }
  }
}

// A SLIP-39 share (Shamir backup) is 20 words or more of the SLIP-39 list, ten
// bits a word. Its last three words are only a checksum, so a share with a
// wrong or missing word, or one typed only part of the way, gives away as much
// as its words hold. Text is therefore withheld for the run alone, whatever its
// length or checksum: this many list words in a row. Ordinary text has no such
// run.
const SLIP39_WORDS_IN_A_ROW = 8;

let slip39Words: Set<string> | undefined;
function isSlip39ListWord(word: string): boolean {
  slip39Words ??= new Set(SLIP39_WORD_LIST.split(' '));
  return slip39Words.has(word);
}

// A word off the list ends a run.
function containsSlip39Words(words: string[]): boolean {
  let wordsInARow = 0;
  return words.some((word) => {
    wordsInARow = isSlip39ListWord(word) ? wordsInARow + 1 : 0;
    return wordsInARow >= SLIP39_WORDS_IN_A_ROW;
  });
}

function hasMnemonicInRun(run: string[]): boolean {
  for (
    let start = 0;
    start + ALGORAND_KEY_WORD_COUNT <= run.length;
    start += 1
  ) {
    if (isAlgorandKeyWords(run.slice(start, start + ALGORAND_KEY_WORD_COUNT))) {
      return true;
    }
  }
  return MNEMONIC_WORD_COUNTS.some((count) => {
    for (let start = 0; start + count <= run.length; start += 1) {
      if (validateMnemonic(run.slice(start, start + count).join(' '))) {
        return true;
      }
    }
    return false;
  });
}

// Reads the words alone, so a phrase still counts when it is pasted with a
// label, in upper case, across lines, or as a numbered list. Every phrase is
// list words only, so a word off the list ends a run, and ordinary text costs
// no check of a window.
function containsMnemonic(input: string): boolean {
  const words = input.toLowerCase().match(/[a-z]+/g) ?? [];
  if (containsSlip39Words(words)) {
    return true;
  }
  const tonPhraseCandidates: string[][] = [];
  let runStart = 0;
  for (let index = 0; index <= words.length; index += 1) {
    if (index === words.length || !isBip39ListWord(words[index])) {
      const run = words.slice(runStart, index);
      // More windows than the TON check takes are withheld whatever they hold,
      // so they are not checked one by one either.
      addTonPhraseCandidates(run, tonPhraseCandidates);
      if (tonPhraseCandidates.length > TON_PHRASE_MAX_CHECKED_WINDOWS) {
        return true;
      }
      if (hasMnemonicInRun(run)) {
        return true;
      }
      runStart = index + 1;
    }
  }
  // Last: the one check that hashes for long, and only what is left over.
  return tonPhraseCandidates.some(isTonRecoveryPhraseWords);
}

/**
 * Whether search text holds a wallet credential: a valid recovery phrase
 * (BIP39, or the 24 words of a TON wallet), or a private key in a format
 * `checkPrivateKey` knows or in one of the export formats above (extended
 * private keys, WIF, Solana, NEAR, Aptos AIP-80, Nostr, Sui, XRP, Stellar,
 * Filecoin, Algorand). Eight or more words in a row from the SLIP-39 list count
 * as a recovery phrase too: a share (Shamir backup), or enough of one.
 * A search request must not carry such text to a server, and the text must
 * never be logged.
 *
 * 32-byte hex is also a public format (an Aptos or Starknet address, a NEAR
 * implicit account, a transaction hash), and nothing tells the two apart, so
 * typed text of that shape is withheld on every network. `allowHex64` is for
 * code that supplies such a string itself, never for typed text: a token's own
 * contract address, or the address of an account link. `allowXrpKeyForm` is
 * for the contract field of the Add Token form on Cardano, where 00 and 64 hex
 * is an asset unit. Other key formats and recovery phrases stay blocked.
 *
 * Text with a localhost host is also read in its parts, decoded, where 32-byte
 * hex in any place counts as a key.
 */
export function isWalletSecretSearchInput(
  input: string | undefined,
  options?: { allowHex64?: boolean; allowXrpKeyForm?: boolean },
): boolean {
  if (typeof input !== 'string' || !input) {
    return false;
  }
  const allowed: IAllowedKeyForms = {
    hex64: options?.allowHex64 === true,
    xrpKeyForm: options?.allowXrpKeyForm === true,
  };
  const holdsKeyOrPhrase = (text: string) =>
    text
      .split(KEY_SEPARATORS)
      .some((part) => containsPrivateKey(part, allowed)) ||
    containsMnemonic(text);
  const holdsGroupedHexKey = (text: string) =>
    containsGroupedHexKey(text, allowed);
  return getTextsToCheck(input).some((text) => {
    if (holdsKeyOrPhrase(text) || holdsGroupedHexKey(text)) {
      return true;
    }
    const localhostUrlParts = getLocalhostUrlParts(text);
    if (!localhostUrlParts) {
      return false;
    }
    // Hex groups are joined only within one part, so two IDs side by side,
    // such as in `/assets/<id>/<id>`, do not read as one key.
    return (
      getTextsToCheck(localhostUrlParts.join(' ')).some(holdsKeyOrPhrase) ||
      localhostUrlParts.some((part) =>
        getTextsToCheck(part).some(holdsGroupedHexKey),
      )
    );
  });
}
