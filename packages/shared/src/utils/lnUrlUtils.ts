import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import * as secp256k1 from '@noble/secp256k1';
import { bech32 } from 'bech32';
import BigNumber from 'bignumber.js';

import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

export function bech32Decode(
  input: string,
  encoding: BufferEncoding = 'utf-8',
) {
  const { words: data } = bech32.decode(input, 2000);
  const byteData = bech32.fromWords(data);
  return Buffer.from(byteData).toString(encoding);
}

const parseLightingAddress = (emailAddress: string) => {
  if (
    emailAddress.match(
      /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-_0-9]+\.)+[a-zA-Z]{2,}))$/,
    )
  ) {
    let [name, host] = emailAddress.split('@');
    // remove invisible characters %EF%B8%8F
    name = name.replace(/[^ -~]+/g, '');
    host = host.replace(/[^ -~]+/g, '');

    // oxlint-disable-next-line @cspell/spellchecker
    return `https://${host}/.well-known/lnurlp/${name}`;
  }
  return null;
};

const _parseLnurl = (lnurl: string) => {
  try {
    const decodedUrl = bech32Decode(lnurl);
    return new URL(decodedUrl);
  } catch (e) {
    console.info('ignoring bech32 parsing error', e);
  }

  const urlFromAddress = parseLightingAddress(lnurl);
  if (urlFromAddress) {
    return new URL(urlFromAddress);
  }

  return new URL(`https://${lnurl.replace(/^lnurl[pwc]/i, '')}`);
};

export const isLightningAddress = (address?: string) => {
  if (!address) return false;
  return Boolean(parseLightingAddress(address));
};

export const findLnurl = memoizee(
  (text: string) => {
    const trimmedText = text.trim();
    let match;

    // protocol scheme
    match = trimmedText.match(/lnurl[pwc]:(\S+)/i);
    if (match) {
      return match[1];
    }

    // bech32
    match = trimmedText.match(/(lnurl[a-zA-HJ-NP-Z0-9]+)/i);
    if (match) {
      return match[1];
    }

    return null;
  },
  {
    maxAge: timerUtils.getTimeDurationMs({ seconds: 10 }),
  },
);

// BOLT 11 recommends `lightning:` as the URI prefix of an invoice. It says not
// to use `lightning://`, which some generators emit anyway.
const LIGHTNING_URI_SCHEME = /^lightning:(\/\/)?/i;
// QR codes carry bech32 in upper case. A bech32 string is either all lower or
// all upper case, so a mixed case one is left as is for the decoder to reject.
const UPPER_CASE_BECH32 = /^LN[0-9A-Z]+$/;

export const hasLightningUriScheme = (input: string) =>
  LIGHTNING_URI_SCHEME.test(input.trim());

// Reduces what a user scans or pastes to the bare invoice, LNURL or lightning
// address it carries.
export const normalizeLightningInput = (input: string): string => {
  const payload = input.trim().replace(LIGHTNING_URI_SCHEME, '');
  return UPPER_CASE_BECH32.test(payload) ? payload.toLowerCase() : payload;
};

// The whole sats an invoice's amount shows as on the send page. Self-custody
// Lightning pays the exact millisatoshis and rounds the shown amount up, so an
// invoice below 1 sat still has one; custodial Lightning rounds down.
export function getInvoiceAmountSats({
  satoshis,
  millisatoshis,
  roundUp,
}: {
  satoshis?: number | null;
  millisatoshis?: string | null;
  roundUp: boolean;
}): number | undefined {
  const exact = new BigNumber(millisatoshis ?? NaN);
  if (roundUp && exact.gt(0)) {
    return exact.div(1000).integerValue(BigNumber.ROUND_CEIL).toNumber();
  }
  return (
    satoshis ??
    (millisatoshis ? Math.floor(Number(millisatoshis) / 1000) : undefined)
  );
}

export interface ILightningInvoiceLocalDecoded {
  network: 'mainnet' | 'testnet';
  paymentRequest: string;
  paymentHash: string;
  payeeNodeKey: string;
  millisatoshis: string | null;
}

const BOLT11_SIGNATURE_WORDS = 104;
const BOLT11_TIMESTAMP_WORDS = 7;
const BOLT11_MAX_MILLISATOSHIS = BigInt('2100000000000000000');
const BOLT11_HRP_PATTERN = /^ln(bc|tb)(?:([1-9]\d*)([munp]?))?$/;
const BOLT11_MULTIPLIERS: Record<string, bigint> = {
  '': BigInt('100000000000'),
  m: BigInt('100000000'),
  u: BigInt('100000'),
  n: BigInt('100'),
};

function wordsToBytes(words: number[], trim: boolean): Uint8Array {
  let acc = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const word of words) {
    acc = (acc << 5) | word;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  if (!trim && bits > 0) bytes.push((acc << (8 - bits)) & 0xff);
  return Uint8Array.from(bytes);
}

function parseBolt11Amount(digits?: string, multiplier?: string) {
  if (!digits) return null;
  const value = BigInt(digits);
  if (multiplier === 'p' && value % BigInt(10) !== BigInt(0)) return undefined;
  const amount =
    multiplier === 'p'
      ? value / BigInt(10)
      : value * (BOLT11_MULTIPLIERS[multiplier ?? ''] ?? BigInt(0));
  return amount > BigInt(0) && amount <= BOLT11_MAX_MILLISATOSHIS
    ? amount.toString()
    : undefined;
}

export function decodeLightningInvoice(
  address: string,
): ILightningInvoiceLocalDecoded | undefined {
  if (!/^ln(?:bc|tb)[0-9a-z]+$/i.test(address)) return undefined;
  const decoded = bech32.decodeUnsafe(address, address.length);
  const hrp = decoded ? BOLT11_HRP_PATTERN.exec(decoded.prefix) : null;
  if (
    !decoded ||
    !hrp ||
    decoded.words.length < BOLT11_TIMESTAMP_WORDS + BOLT11_SIGNATURE_WORDS
  ) {
    return undefined;
  }
  const millisatoshis = parseBolt11Amount(hrp[2], hrp[3]);
  const dataWords = decoded.words.slice(0, -BOLT11_SIGNATURE_WORDS);
  const sigBytes = wordsToBytes(
    decoded.words.slice(-BOLT11_SIGNATURE_WORDS),
    true,
  );
  if (
    millisatoshis === undefined ||
    sigBytes.length !== 65 ||
    sigBytes[64] > 3
  ) {
    return undefined;
  }

  let paymentHash: string | undefined;
  let explicitPayeeNodeKey: string | undefined;
  let descriptionTags = 0;
  let paymentSecretTags = 0;

  for (let offset = BOLT11_TIMESTAMP_WORDS; offset < dataWords.length;) {
    if (offset + 3 > dataWords.length) return undefined;
    const tagCode = dataWords[offset];
    const tagLength = (dataWords[offset + 1] << 5) | dataWords[offset + 2];
    offset += 3;
    if (offset + tagLength > dataWords.length) return undefined;
    const tagWords = dataWords.slice(offset, offset + tagLength);
    offset += tagLength;

    if (tagCode === 1) {
      if (tagLength !== 52 || paymentHash !== undefined) return undefined;
      paymentHash = bytesToHex(wordsToBytes(tagWords, true));
    } else if (tagCode === 16) {
      if (tagLength !== 52 || paymentSecretTags > 0) return undefined;
      paymentSecretTags += 1;
    } else if (tagCode === 19) {
      if (tagLength !== 53 || explicitPayeeNodeKey !== undefined) {
        return undefined;
      }
      explicitPayeeNodeKey = bytesToHex(wordsToBytes(tagWords, true));
    } else if (tagCode === 13) {
      descriptionTags += 1;
    } else if (tagCode === 23) {
      if (tagLength !== 52) return undefined;
      descriptionTags += 1;
    }
  }
  if (!paymentHash || paymentSecretTags !== 1 || descriptionTags !== 1) {
    return undefined;
  }

  const dataBytes = wordsToBytes(dataWords, false);
  const preimage = new Uint8Array(decoded.prefix.length + dataBytes.length);
  for (let i = 0; i < decoded.prefix.length; i += 1) {
    preimage[i] = decoded.prefix.charCodeAt(i);
  }
  preimage.set(dataBytes, decoded.prefix.length);
  const msgHash = sha256(preimage);
  const compactSig = sigBytes.subarray(0, 64);

  let recoveredPubKey: Uint8Array | undefined;
  try {
    recoveredPubKey = secp256k1.recoverPublicKey(
      msgHash,
      compactSig,
      sigBytes[64],
      true,
    );
  } catch {
    return undefined;
  }
  if (
    !recoveredPubKey ||
    !secp256k1.verify(compactSig, msgHash, recoveredPubKey, { strict: false })
  ) {
    return undefined;
  }
  const payeeNodeKey = bytesToHex(recoveredPubKey);
  if (explicitPayeeNodeKey && explicitPayeeNodeKey !== payeeNodeKey) {
    return undefined;
  }
  return {
    network: hrp[1] === 'tb' ? 'testnet' : 'mainnet',
    paymentRequest: address.toLowerCase(),
    paymentHash,
    payeeNodeKey,
    millisatoshis,
  };
}

export function getLightningInvoiceNetwork(
  address: string,
): 'mainnet' | 'testnet' | undefined {
  return decodeLightningInvoice(address)?.network;
}

export function isLnurlCode(address: string): boolean {
  if (/^lnurl[pwc]:\S+$/i.test(address)) return true;
  if (!/^lnurl1[0-9a-z]+$/i.test(address)) return false;
  const decoded = bech32.decodeUnsafe(address, 2000);
  return decoded?.prefix === 'lnurl' && decoded.words.length > 0;
}
