import wordLists from 'bip39/src/wordlists/english.json';

import { checkPrivateKey } from '../../utils/privateKeyFormatUtils';
import { SLIP39_WORD_LIST } from '../../utils/slip39WordList';
import {
  XRP_PRIVATE_KEY,
  isBase58Of64Bytes,
  isExportedPrivateKey,
} from '../../utils/walletKeyFormatUtils';

import {
  isAddressField,
  isHashField,
  isPublicContractField,
} from './publicFields';
import { ELogPrivacyKind } from './types';

import type { ILogTextContext, ISensitiveSpan } from './types';

// cspell:ignore Ypub Zpub Upub Vpub Ltub Mtub dgub xpub1 Yprv Zprv Uprv Vprv

// ---------------------------------------------------------------------------
// Recovery phrases
// ---------------------------------------------------------------------------

// The shortest phrase is 12 words. With its last word missing and one more
// misspelled, 11 words are left and 10 of them are on the list, so this is
// looked for instead of a valid checksum. Ordinary text has far fewer list
// words side by side.
const PHRASE_WINDOW = 11;
const PHRASE_WINDOW_LIST_WORDS = 10;
// A shorter run without a gap counts too, unless it repeats a few words.
const PHRASE_RUN = 8;
const PHRASE_RUN_DISTINCT_WORDS = 6;
// Eight words of three letters with spaces between them.
const PHRASE_MIN_LENGTH = 31;

let bip39Words: Set<string> | undefined;
let slip39Words: Set<string> | undefined;

// The label of each word in serialized data: `{"index":1,"word":"…"}`.
const JSON_KEY = /\\*["'][\w$-]{1,40}\\*["']\s*:/g;
// A line break or tab written as an escape would join the word after it.
const ESCAPED_WHITESPACE = /\\+[nrt]/g;

function hasPhraseWords(text: string): boolean {
  const words = text.match(/[A-Za-z]+/g);
  if (!words || words.length < PHRASE_RUN) {
    return false;
  }
  bip39Words ??= new Set(wordLists);
  slip39Words ??= new Set(SLIP39_WORD_LIST.split(' '));
  // Whether each of the last PHRASE_WINDOW words is on the list, as bits.
  let windowBits = 0;
  let listWordsInWindow = 0;
  let bip39Run = 0;
  let slip39Run = 0;
  for (let index = 0; index < words.length; index += 1) {
    const rawWord = words[index];
    // List words have 3 to 8 letters.
    const word =
      rawWord.length >= 3 && rawWord.length <= 8 ? rawWord.toLowerCase() : '';
    const isBip39Word = word !== '' && bip39Words.has(word);
    // eslint-disable-next-line no-bitwise
    listWordsInWindow -= (windowBits >> (PHRASE_WINDOW - 1)) & 1;
    // eslint-disable-next-line no-bitwise
    windowBits = (windowBits << 1) & ((1 << PHRASE_WINDOW) - 1);
    if (isBip39Word) {
      // eslint-disable-next-line no-bitwise
      windowBits |= 1;
      listWordsInWindow += 1;
    }
    bip39Run = isBip39Word ? bip39Run + 1 : 0;
    slip39Run = word !== '' && slip39Words.has(word) ? slip39Run + 1 : 0;
    if (listWordsInWindow >= PHRASE_WINDOW_LIST_WORDS) {
      return true;
    }
    if (bip39Run >= PHRASE_RUN || slip39Run >= PHRASE_RUN) {
      const run = words.slice(index + 1 - PHRASE_RUN, index + 1);
      if (
        new Set(run.map((item) => item.toLowerCase())).size >=
        PHRASE_RUN_DISTINCT_WORDS
      ) {
        return true;
      }
    }
  }
  return false;
}

export function containsRecoveryPhrase(text: string): boolean {
  if (text.length < PHRASE_MIN_LENGTH) {
    return false;
  }
  if (text.includes('"') || text.includes("'")) {
    const withoutLabels = text.replace(JSON_KEY, ' ');
    if (withoutLabels !== text && hasPhraseWords(withoutLabels)) {
      return true;
    }
  }
  return hasPhraseWords(text);
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

// The shortest key format below has 51 characters.
const LONG_RUN = /[0-9A-Za-z]{50,}/g;
const MAX_KEY_LENGTH = 1000;

const EXTENDED_PUBLIC_KEY =
  /^(?:[xyztuvYZUV]pub|Ltub|Mtub|dgub)[1-9A-HJ-NP-Za-km-z]{100,112}$/;
const CARDANO_EXTENDED_PUBLIC_KEY = /^xpub1[0-9a-z]{90,}$/i;
// The multisig forms, which the key import does not read.
const MULTISIG_EXTENDED_PRIVATE_KEY =
  /^[YZUV]prv[1-9A-HJ-NP-Za-km-z]{107,108}$/;

const HEX_32_OR_64_BYTES = /^(?:0x)?(?:[0-9a-f]{64}|[0-9a-f]{128})$/i;

// What a transaction id or checksum in a sentence, a URL or serialized data
// follows: `txid: …`, `hash=…`, `/tx/…`, `"sha256":"…"`, `transaction …`.
const HASH_LABEL =
  /(?:hash(?:es)?|txids?|sha-?(?:256|512)|signature|checksum|digest|(?:^|[^a-z])(?:tx|block|transactions?)(?: ?id)?)[\s"'\\:=#([/]*$/i;
const ADDRESS_LABEL = /(?:address|owner|(?:^|[^a-z])account)[\s"'\\:=([]*$/i;
// `watching--637--0x…`, an account id.
const ACCOUNT_ID_PREFIX = /--\w+--$/;
const LABEL_LENGTH = 40;

// A transaction id, a signature or an address on some chains has the shape of a
// private key, and nothing in the value tells them apart. So it is treated as a
// key unless the place it is logged in says what it is.
function isVouchedFor({
  text,
  start,
  end,
  context,
}: {
  text: string;
  start: number;
  end: number;
  context: ILogTextContext;
}): boolean {
  const value = text.slice(start, end);
  if (!/[a-z]/i.test(value.replace(/^0x/i, ''))) {
    // A long number.
    return true;
  }
  // A whole id, or one with an output index (`<txid>:0`), not a sentence.
  if (isHashField(context.field) && !/\s/.test(text)) {
    return true;
  }
  const before = text.slice(Math.max(0, start - LABEL_LENGTH), start);
  if (HASH_LABEL.test(before)) {
    return true;
  }
  // An IBC denom.
  if (/(?:^|[^a-z])ibc\/$/i.test(before)) {
    return true;
  }
  if (!/^0x/i.test(value)) {
    // A TON address, which the address check reads.
    return /(?:^|[^0-9a-z])(?:0|-1):$/i.test(before);
  }
  // A Sui or Aptos type: 0x…::module::NAME.
  if (/^::[A-Za-z_]/.test(text.slice(end, end + 3))) {
    return true;
  }
  if (isPublicContractField(context.event, context.field)) {
    return true;
  }
  return (
    context.destination === 'local' &&
    (isAddressField(context.field) ||
      ADDRESS_LABEL.test(before) ||
      ACCOUNT_ID_PREFIX.test(before))
  );
}

function getKeyKind(
  run: string,
  isPublic: () => boolean,
): ELogPrivacyKind | undefined {
  if (run.length > MAX_KEY_LENGTH) {
    return undefined;
  }
  if (EXTENDED_PUBLIC_KEY.test(run) || CARDANO_EXTENDED_PUBLIC_KEY.test(run)) {
    return ELogPrivacyKind.extendedPublicKey;
  }
  if (
    HEX_32_OR_64_BYTES.test(run) ||
    XRP_PRIVATE_KEY.test(run) ||
    isBase58Of64Bytes(run)
  ) {
    return isPublic() ? undefined : ELogPrivacyKind.hexKey;
  }
  if (
    checkPrivateKey(run) ||
    isExportedPrivateKey(run) ||
    MULTISIG_EXTENDED_PRIVATE_KEY.test(run)
  ) {
    return ELogPrivacyKind.privateKey;
  }
  return undefined;
}

export function findKeys(
  text: string,
  context: ILogTextContext,
): ISensitiveSpan[] {
  const spans: ISensitiveSpan[] = [];
  for (const match of text.matchAll(LONG_RUN)) {
    const start = match.index;
    const end = start + match[0].length;
    const isAptosExport = text
      .slice(Math.max(0, start - 6), start)
      .endsWith('-priv-');
    const kind = getKeyKind(
      match[0],
      () => !isAptosExport && isVouchedFor({ text, start, end, context }),
    );
    if (kind) {
      spans.push({ start, end, kind });
    }
  }
  return spans;
}

// A key printed in groups of one length: `00:01:…`, `0001 0203 …`, or in two
// halves. Only a run that adds up to exactly 32 or 64 bytes counts. The push
// registration id is printed in groups on purpose (see JPushScene).
const PUSH_ID_LABEL = /registerID[^:]{0,20}:\s*$/i;
export function containsGroupedKey(text: string): boolean {
  if (text.length < 65) {
    return false;
  }
  let run = '';
  let runStart = 0;
  let groups = 0;
  let groupLength = 0;
  const isKeyRun = () =>
    groups > 1 &&
    (run.length === 64 || run.length === 128) &&
    /[a-f]/i.test(run) &&
    !PUSH_ID_LABEL.test(
      text.slice(Math.max(0, runStart - LABEL_LENGTH), runStart),
    );
  for (const match of text.matchAll(/[0-9A-Za-z]+/g)) {
    const group = match[0].replace(/^0x/i, '');
    const isGroup = group.length <= 64 && /^(?:[0-9a-f]{2})+$/i.test(group);
    if (isGroup && group.length === groupLength && run.length <= 128) {
      run += group;
      groups += 1;
    } else {
      if (isKeyRun()) {
        return true;
      }
      run = isGroup ? group : '';
      runStart = match.index;
      groups = 1;
      groupLength = isGroup ? group.length : 0;
    }
  }
  return isKeyRun();
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

const URL_USER_INFO = /:\/\/([^\s/?#"'<>\\]{1,500})@/g;
const URL_CREDENTIAL_PARAM =
  /[?&#;](?:api[-_]?key|(?:access|auth|refresh|id|session)[-_]?token|token|auth|secret|client[-_]?secret|password|passwd|pwd|private[-_]?key|mnemonic|seed|jwt)=([^&\s#"'<>\\]{16,2000})/gi;
// The key of an RPC provider: https://host/v3/<key>.
const URL_CREDENTIAL_PATH = /\/v\d\/([\w-]{24,200})(?![\w-])/g;
const PROVIDER_KEY = /^(?=.*\d)(?=.*[a-z])[\w-]+$/i;
const CONTRACT_SHAPE = /^0x[0-9a-f]{40,64}$/i;

export function findUrlCredentials(text: string): ISensitiveSpan[] {
  const spans: ISensitiveSpan[] = [];
  const add = (pattern: RegExp, isCredential: (value: string) => boolean) => {
    for (const match of text.matchAll(pattern)) {
      if (isCredential(match[1])) {
        const start = match.index + match[0].lastIndexOf(match[1]);
        spans.push({
          start,
          end: start + match[1].length,
          kind: ELogPrivacyKind.urlCredential,
        });
      }
    }
  };
  if (text.includes('://')) {
    add(URL_USER_INFO, () => true);
  }
  // The rest is also read in a URL that lost its scheme.
  if (!text.includes('/') && !text.includes('=')) {
    return spans;
  }
  // `token=` can also name a token contract.
  add(URL_CREDENTIAL_PARAM, (value) => !CONTRACT_SHAPE.test(value));
  add(
    URL_CREDENTIAL_PATH,
    (value) => PROVIDER_KEY.test(value) && !CONTRACT_SHAPE.test(value),
  );
  return spans;
}

// ---------------------------------------------------------------------------
// Other ways to write the same text
// ---------------------------------------------------------------------------

// Listed, because Hermes has no reliable \p{…} support.
const INVISIBLE_CHARACTERS =
  /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;

// The text with escapes, percent-encoding, full-width letters and invisible
// characters read as what they stand for. Empty for plain text.
export function getTextVariants(text: string): string[] {
  const variants = new Set<string>();
  let plain = text;
  if (plain.includes('\\')) {
    plain = plain.replace(ESCAPED_WHITESPACE, ' ');
    variants.add(plain);
  }
  // Twice, for text that was encoded twice.
  for (let round = 0; round < 2 && /%[0-7][0-9a-f]/i.test(plain); round += 1) {
    plain = plain.replace(/%([0-7][0-9a-f])/gi, (_, code: string) =>
      String.fromCharCode(parseInt(code, 16)),
    );
    variants.add(plain);
  }
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(plain)) {
    try {
      plain = plain.normalize('NFKC');
    } catch {
      // Read as written.
    }
    variants.add(plain.replace(INVISIBLE_CHARACTERS, ''));
    variants.add(plain.replace(INVISIBLE_CHARACTERS, ' '));
  }
  variants.delete(text);
  return [...variants];
}
