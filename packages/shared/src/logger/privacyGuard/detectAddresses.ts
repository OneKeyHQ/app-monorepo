import { sha256 } from '@noble/hashes/sha256';
import bs58 from 'bs58';

import { isPublicContractField } from './publicFields';
import { ELogPrivacyKind } from './types';

import type { ILogTextContext, ISensitiveSpan } from './types';

// cspell:ignore bitcoincash bchtest ecash kaspa kaspatest nexa cfx cfxtest

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const XRP_ALPHABET =
  'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';

function decodeBase58(text: string): Uint8Array | undefined {
  try {
    return bs58.decode(text);
  } catch {
    return undefined;
  }
}

function hasBase58Checksum(text: string): boolean {
  const bytes = decodeBase58(text);
  // One or two version bytes, a 20-byte hash and a 4-byte checksum.
  if (!bytes || bytes.length < 25 || bytes.length > 26) {
    return false;
  }
  const payload = bytes.subarray(0, bytes.length - 4);
  const checksum = sha256(sha256(payload));
  return bytes
    .subarray(bytes.length - 4)
    .every((byte, index) => byte === checksum[index]);
}

function fromXrpAlphabet(text: string): string {
  return Array.from(
    text,
    (char) => BASE58_ALPHABET[XRP_ALPHABET.indexOf(char)] ?? '0',
  ).join('');
}

// Addresses written with letters and digits only. The shortest have 25.
const ADDRESS_RUN = /[0-9A-Za-z]{25,}/g;
const MAX_ADDRESS_LENGTH = 200;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const ADDRESS_SHAPES = [
  // EVM, and Starknet without leading zeros. An address of 64 digits has the
  // shape of a private key, and findKeys decides about it.
  /^0x(?:[0-9a-f]{40}|[0-9a-f]{50,63})$/i,
  // Bech32 on any chain: bc1…, ltc1…, cosmos1…, addr1…, stake1….
  /^[a-z]{1,20}1[02-9ac-hj-np-z]{38,}$/i,
  // Bitcoin Cash and Kaspa style, without the prefix.
  /^[qp][02-9ac-hj-np-z]{41}$/i,
  // A Stellar account, an Algorand address.
  /^[GM][A-Z2-7]{55}$/,
  /^[A-Z2-7]{58}$/,
  // Filecoin.
  /^[ft](?:[123][a-z2-7]{39,84}|410f[a-z2-7]{39})$/,
  // Tron as hex.
  /^41[0-9a-f]{40}$/i,
  /^BFC[0-9a-f]{64,68}$/i,
  // Monero, and Cardano addresses of the Byron era.
  /^[48][1-9A-HJ-NP-Za-km-z]{94}$/,
  /^(?:Ae2|Ddz)[1-9A-HJ-NP-Za-km-z]{50,110}$/,
];

// The zero address, precompiles and the placeholder for a native token.
const WELL_KNOWN_ADDRESS = /^0x(?:0{30,}[0-9a-f]{0,34}|e{40})$/i;

function isAddress(run: string): boolean {
  if (run.length > MAX_ADDRESS_LENGTH || WELL_KNOWN_ADDRESS.test(run)) {
    return false;
  }
  if (ADDRESS_SHAPES.some((shape) => shape.test(run))) {
    return true;
  }
  if (run.length > 48 || !BASE58.test(run)) {
    return false;
  }
  if (run.length <= 36) {
    // Bitcoin family, Tron, XRP.
    return (
      hasBase58Checksum(run) ||
      (run.startsWith('r') && hasBase58Checksum(fromXrpAlphabet(run)))
    );
  }
  // Solana has 32 bytes, Alephium 33, Polkadot 35 or 36.
  const length = decodeBase58(run)?.length ?? 0;
  return length === 32 || length === 33 || length === 35 || length === 36;
}

// Addresses that hold other characters too.
const PREFIXED_ADDRESSES = [
  /(?:bitcoincash|bchtest|ecash|kaspa|kaspatest|nexa):[02-9ac-hj-np-z]{40,}/gi,
  /cfx(?:test)?:(?:type\.\w+:)?[a-z0-9]{42}(?![a-z0-9])/gi,
  // TON.
  /(?:0|-1):[0-9a-f]{64}(?![0-9a-z])/gi,
];
// The other form of a TON address has exactly 48 characters. No lookbehind is
// used for the character before it: older Safari rejects the whole bundle.
const TON_ADDRESS = /(?:^|--|[^\w-])([EUk0]Q[\w-]{46})(?=--|[^\w-]|$)/g;

// The page or explorer link of a token: `/market/token/eth/0x…`, `/token/0x…`.
const TOKEN_PATH = /\/tokens?\/(?:[\w-]{1,30}\/)?$/i;
// The account of an account page: `/url-account/eth/<account>`. It is private by
// its place, also when it is a name. `--` stands for no account.
const ACCOUNT_PATH =
  /\/url-account\/[^\s/?#"'<>\\]+\/(?!--(?:[\s/?#"'<>\\]|$)|\[redacted )([^\s/?#"'<>\\]+)/g;
// A Sui or Aptos coin type: 0x…::module::NAME.
const MOVE_TYPE = /^::[A-Za-z_]/;

export function findWalletAddresses(
  text: string,
  context: ILogTextContext,
): ISensitiveSpan[] {
  if (isPublicContractField(context.event, context.field)) {
    return [];
  }
  const spans: ISensitiveSpan[] = [];
  const add = (start: number, value: string) => {
    const end = start + value.length;
    if (
      !TOKEN_PATH.test(text.slice(Math.max(0, start - 40), start)) &&
      !MOVE_TYPE.test(text.slice(end, end + 3))
    ) {
      spans.push({ start, end, kind: ELogPrivacyKind.walletAddress });
    }
  };
  for (const match of text.matchAll(ADDRESS_RUN)) {
    if (isAddress(match[0])) {
      add(match.index, match[0]);
    }
  }
  for (const match of text.matchAll(ACCOUNT_PATH)) {
    add(match.index + match[0].length - match[1].length, match[1]);
  }
  for (const match of text.matchAll(TON_ADDRESS)) {
    add(match.index + match[0].length - match[1].length, match[1]);
  }
  for (const pattern of PREFIXED_ADDRESSES) {
    for (const match of text.matchAll(pattern)) {
      add(match.index, match[0]);
    }
  }
  return spans;
}
