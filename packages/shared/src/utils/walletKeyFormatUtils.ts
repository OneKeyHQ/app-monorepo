import { sha256 } from '@noble/hashes/sha256';
import bs58 from 'bs58';

// cspell:ignore yprv zprv tprv uprv vprv Ltpv Mtpv dgpv Ltub nsec npub suiprivkey Digi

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
// name).
export const XRP_PRIVATE_KEY = /^00[0-9a-f]{64}$/i;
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
export function isBase58Of64Bytes(text: string): boolean {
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

// A private key in an export format that no public value shares. Raw hex, the
// XRP form and base58 of 64 bytes are not here: a transaction id or a signature
// can have those shapes, so each caller decides about them.
export function isExportedPrivateKey(text: string): boolean {
  return (
    EXTENDED_PRIVATE_KEY.test(text) ||
    CARDANO_EXTENDED_PRIVATE_KEY.test(text) ||
    AIP80_PRIVATE_KEY.test(text) ||
    NOSTR_PRIVATE_KEY.test(text) ||
    SUI_PRIVATE_KEY.test(text) ||
    STELLAR_SECRET_SEED.test(text) ||
    isWifPrivateKey(text) ||
    isFilecoinExportedKey(text)
  );
}
