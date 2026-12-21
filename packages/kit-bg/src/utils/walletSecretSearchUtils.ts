import { hmac } from '@noble/hashes/hmac';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { wordlists } from 'bip39';
import bs58 from 'bs58';

import { validateMnemonic } from '@onekeyhq/core/src/secret/bip39';
import {
  checkPrivateKey,
  isHex64KeyFormat,
} from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

import { SLIP39_WORD_LIST } from './slip39WordList';

// cspell:ignore yprv zprv tprv uprv vprv Ltpv Mtpv dgpv Ltub nsec npub suiprivkey Digi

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

// The formats below are the ones the import flow reads a private key in
// (networkDetectUtils), kept to those no public value can take. An unpadded
// Starknet key (0x and fewer than 64 hex) is left out for that reason: an
// unpadded address has the same form.

// BTC-family extended private keys: xprv, yprv, zprv, the testnet tprv, uprv,
// vprv, and the Litecoin (Ltpv, Mtpv) and Dogecoin (dgpv) ones. The public
// forms (xpub, Ltub, …) do not match.
const EXTENDED_PRIVATE_KEY =
  /^(?:[xyztuv]prv|Ltpv|Mtpv|dgpv)[1-9A-HJ-NP-Za-km-z]{107,108}$/;
// A Cardano extended private key: Bech32 with the prefix xprv, which may also
// be written in upper case. The public forms start with xpub1 or addr1.
const CARDANO_EXTENDED_PRIVATE_KEY = /^xprv1[0-9a-z]{150,}$/i;
// An XRP Ledger private key as wallets export it: 00, then the 32-byte key in
// hex. A public key of that length starts with 02, 03 or ED. A Cardano asset
// unit can have this form (a policy id that starts with 00 and a 5-byte
// name), which `allowXrpKeyForm` is for.
const XRP_PRIVATE_KEY = /^00[0-9a-f]{64}$/i;
// A Stellar secret seed: 56 base32 characters starting with S. An account id
// starts with G, a contract id with C.
const STELLAR_SECRET_SEED = /^S[A-Z2-7]{55}$/;
// The hex of a small JSON object, the form of a Filecoin key (below). The
// shortest holds an empty PrivateKey field, 17 bytes.
const HEX_OF_SMALL_JSON = /^(?:0x)?(?:[0-9a-f]{2}){17,400}$/i;
const BASE58_OF_64_BYTES_SHAPE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
// An Aptos private key in the AIP-80 form, as wallets export it: the curve
// name, `-priv-`, then the 32-byte key in hex.
const AIP80_PRIVATE_KEY = /^(?:ed25519|secp256k1)-priv-(?:0x)?[0-9a-f]{64}$/i;
// A Nostr private key as the app exports it (NIP-19): Bech32 of the 32-byte
// key with the prefix nsec. A public key has the prefix npub.
const NOSTR_PRIVATE_KEY = /^nsec1[02-9ac-hj-np-z]{58}$/i;
// A Sui private key as Sui wallets export it: Bech32 of a scheme flag byte and
// the 32-byte key, with the prefix suiprivkey. No public value has the prefix.
const SUI_PRIVATE_KEY = /^suiprivkey1[02-9ac-hj-np-z]{59}$/i;
// A WIF private key: Base58Check of a version byte, the 32-byte key, and 01
// for a compressed key. The version bytes are those of every network
// sdkBtc/networks.ts defines: 0x80 Bitcoin and the networks that share it,
// 0xef the Bitcoin testnets, 0xb0 Litecoin and DigiByte, 0x9e Dogecoin, 0xcc
// Dash. An address or an extended key has another length, and the checksum
// rules out other text of this one.
const WIF_VERSION_BYTES = new Set([0x80, 0xef, 0xb0, 0x9e, 0xcc]);
const WIF_SHAPE = /^[1-9A-HJ-NP-Za-km-z]{51,52}$/;
const WIF_KEY_BYTES = 33;
const WIF_COMPRESSED_KEY_BYTES = 34;
const BASE58_CHECKSUM_BYTES = 4;

function isWifPrivateKey(text: string): boolean {
  if (!WIF_SHAPE.test(text)) {
    return false;
  }
  let bytes: Uint8Array;
  try {
    bytes = bs58.decode(text);
  } catch {
    return false;
  }
  const payloadLength = bytes.length - BASE58_CHECKSUM_BYTES;
  const isKeyPayload =
    payloadLength === WIF_KEY_BYTES ||
    (payloadLength === WIF_COMPRESSED_KEY_BYTES &&
      bytes[payloadLength - 1] === 1);
  if (!isKeyPayload || !WIF_VERSION_BYTES.has(bytes[0])) {
    return false;
  }
  const checksum = sha256(sha256(bytes.subarray(0, payloadLength)));
  for (let index = 0; index < BASE58_CHECKSUM_BYTES; index += 1) {
    if (checksum[index] !== bytes[payloadLength + index]) {
      return false;
    }
  }
  return true;
}

// A Solana private key as wallets export it: base58 of the 64-byte seed and
// public key. A NEAR export is the same after an `ed25519:` prefix. An address
// or a public key is 32 bytes.
function isBase58Of64Bytes(text: string): boolean {
  const payload = text.replace(/^ed25519:/, '');
  if (!BASE58_OF_64_BYTES_SHAPE.test(payload)) {
    return false;
  }
  try {
    return bs58.decode(payload).length === 64;
  } catch {
    return false;
  }
}

// A Filecoin private key as Lotus and wallets export it: the hex of a JSON
// object with a PrivateKey field. Other hex of that length (a signature, a raw
// transaction) is not JSON.
function isFilecoinExportedKey(text: string): boolean {
  if (!HEX_OF_SMALL_JSON.test(text)) {
    return false;
  }
  try {
    const decoded: unknown = JSON.parse(
      Buffer.from(text.replace(/^0x/i, ''), 'hex').toString(),
    );
    return (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof (decoded as { PrivateKey?: unknown }).PrivateKey === 'string'
    );
  } catch {
    return false;
  }
}

type IAllowedKeyForms = { hex64: boolean; xrpKeyForm: boolean };

function isPrivateKey(text: string, allowed: IAllowedKeyForms): boolean {
  if (checkPrivateKey(text)) {
    return !(allowed.hex64 && isHex64KeyFormat(text));
  }
  if (XRP_PRIVATE_KEY.test(text)) {
    return !allowed.xrpKeyForm;
  }
  return (
    EXTENDED_PRIVATE_KEY.test(text) ||
    CARDANO_EXTENDED_PRIVATE_KEY.test(text) ||
    AIP80_PRIVATE_KEY.test(text) ||
    NOSTR_PRIVATE_KEY.test(text) ||
    SUI_PRIVATE_KEY.test(text) ||
    STELLAR_SECRET_SEED.test(text) ||
    isWifPrivateKey(text) ||
    isBase58Of64Bytes(text) ||
    isFilecoinExportedKey(text)
  );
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
// bits a word: 20 words for a 128-bit secret, 33 for a 256-bit one. The last
// three are an RS1024 checksum of the others, computed after a customization
// string that the extendable flag selects, a bit of the second word. A share
// is read up to the length of a 512-bit secret.
const SLIP39_MIN_WORDS = 20;
const SLIP39_MAX_WORDS = 59;
const SLIP39_EXTENDABLE_FLAG = 0x10;
// Seven words are not the share value, which is whole bytes padded to whole
// words with at most 8 bits.
const isSlip39ShareLength = (wordCount: number) =>
  wordCount >= SLIP39_MIN_WORDS && ((wordCount - 7) * 10) % 16 <= 8;
const RS1024_GENERATOR = [
  0xe0_e0_40, 0x1_c1_c0_80, 0x3_83_81_00, 0x7_07_02_00, 0xe_0e_00_09,
  0x1c_0c_24_12, 0x38_08_6c_24, 0x30_90_fc_48, 0x21_b1_f8_90, 0x3_f3_f1_20,
];
function rs1024Step(checksum: number, value: number): number {
  const top = checksum >> 20;
  let next = ((checksum & 0xf_ff_ff) << 10) ^ value;
  for (let bit = 0; bit < RS1024_GENERATOR.length; bit += 1) {
    if ((top >> bit) & 1) {
      next ^= RS1024_GENERATOR[bit];
    }
  }
  return next;
}
// The checksum after a customization string, where the words of a share go on.
const rs1024After = (customization: string) =>
  Array.from(customization).reduce(
    (checksum, character) => rs1024Step(checksum, character.charCodeAt(0)),
    1,
  );
const RS1024_AFTER_SHAMIR = rs1024After('shamir');
const RS1024_AFTER_SHAMIR_EXTENDABLE = rs1024After('shamir_extendable');

// The place of each word on the SLIP-39 list, built on first use.
let slip39WordIndexes: Map<string, number> | undefined;
function getSlip39WordIndex(word: string): number | undefined {
  slip39WordIndexes ??= new Map(
    SLIP39_WORD_LIST.split(' ').map((listWord, index) => [listWord, index]),
  );
  return slip39WordIndexes.get(word);
}

// Every share is list words only, so a word off the list ends a run, and each
// place in a run is read once as the start of a share of every length: one
// step a word. A share with a wrong or missing word fails the checksum.
function containsSlip39Share(words: string[]): boolean {
  let run: number[] = [];
  for (let index = 0; index <= words.length; index += 1) {
    const listIndex =
      index < words.length ? getSlip39WordIndex(words[index]) : undefined;
    if (listIndex !== undefined) {
      run.push(listIndex);
    } else {
      for (let start = 0; start + SLIP39_MIN_WORDS <= run.length; start += 1) {
        let checksum =
          run[start + 1] & SLIP39_EXTENDABLE_FLAG
            ? RS1024_AFTER_SHAMIR_EXTENDABLE
            : RS1024_AFTER_SHAMIR;
        const end = Math.min(run.length, start + SLIP39_MAX_WORDS);
        for (let last = start; last < end; last += 1) {
          checksum = rs1024Step(checksum, run[last]);
          if (checksum === 1 && isSlip39ShareLength(last - start + 1)) {
            return true;
          }
        }
      }
      run = [];
    }
  }
  return false;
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
  if (containsSlip39Share(words)) {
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
 * Filecoin, Algorand). A SLIP-39 share counts as a recovery phrase.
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
