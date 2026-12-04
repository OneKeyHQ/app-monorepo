import bs58 from 'bs58';

import { validateMnemonic } from '@onekeyhq/core/src/secret/bip39';
import {
  checkPrivateKey,
  isHex64KeyFormat,
} from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import { isHex64TokenAddressOnNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';

// cspell:ignore yprv zprv tprv uprv vprv

// Every BIP39 phrase length, longest first.
const MNEMONIC_WORD_COUNTS = [24, 21, 18, 15, 12];
// English BIP39 words are 3 to 8 lowercase letters. Only runs of such words
// are validated, so long ordinary text costs no hashing.
const MNEMONIC_WORD_SHAPE = /^[a-z]{3,8}$/;
// What can stand around a pasted key: spaces, quotes, brackets, `KEY=`. A
// colon or a slash is not one: a Sui coin type (0x…::module::NAME), a TON raw
// address (0:…) and an IBC denom (ibc/…) hold 32-byte hex and are public.
const KEY_SEPARATORS = /[\s,;="'`()[\]{}<>]+/;

// BTC-family extended private keys: xprv, yprv, zprv and the testnet tprv,
// uprv, vprv. The public forms (xpub, …) do not match.
const EXTENDED_PRIVATE_KEY = /^[xyztuv]prv[1-9A-HJ-NP-Za-km-z]{107,108}$/;
const BASE58_OF_64_BYTES_SHAPE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

// A Solana private key as wallets export it: base58 of the 64-byte seed and
// public key. A Solana address is 32 bytes.
function isBase58Of64Bytes(text: string): boolean {
  if (!BASE58_OF_64_BYTES_SHAPE.test(text)) {
    return false;
  }
  try {
    return bs58.decode(text).length === 64;
  } catch {
    return false;
  }
}

function isPrivateKey(text: string, allowHex64: boolean): boolean {
  if (checkPrivateKey(text)) {
    return !(allowHex64 && isHex64KeyFormat(text));
  }
  return EXTENDED_PRIVATE_KEY.test(text) || isBase58Of64Bytes(text);
}

function hasMnemonicInRun(run: string[]): boolean {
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
// label, in upper case, across lines, or as a numbered list.
function containsMnemonic(input: string): boolean {
  const words = input.toLowerCase().match(/[a-z]+/g) ?? [];
  let runStart = 0;
  for (let index = 0; index <= words.length; index += 1) {
    if (index === words.length || !MNEMONIC_WORD_SHAPE.test(words[index])) {
      if (hasMnemonicInRun(words.slice(runStart, index))) {
        return true;
      }
      runStart = index + 1;
    }
  }
  return false;
}

/**
 * Whether search text holds a wallet credential: a valid recovery phrase, or a
 * private key in a format `checkPrivateKey` knows, as an extended private key,
 * or as a Solana export. A search request must not carry such text to a
 * server, and the text must never be logged.
 *
 * `allowHex64` is for a caller that knows a 32-byte hex string is a public
 * identifier: a token's own contract address, or an address from a link. Other
 * key formats and recovery phrases stay blocked.
 */
export function isWalletSecretSearchInput(
  input: string | undefined,
  options?: { allowHex64?: boolean },
): boolean {
  if (typeof input !== 'string' || !input) {
    return false;
  }
  const allowHex64 = options?.allowHex64 === true;
  return (
    input
      .split(KEY_SEPARATORS)
      .some((part) => isPrivateKey(part, allowHex64)) || containsMnemonic(input)
  );
}

// Token search scoped to one network whose token addresses are 32-byte hex
// still sends such a keyword: there it is how a token is found by contract.
// `typedKeywords` is the text before a caller rewrote it into `keywords`:
// stripping a network name can leave most of a recovery phrase.
export function isWalletSecretTokenSearchInput({
  keywords,
  networkId,
  typedKeywords,
}: {
  keywords?: string;
  networkId?: string;
  typedKeywords?: string;
}): boolean {
  const options = {
    allowHex64: isHex64TokenAddressOnNetwork({ networkId, keywords }),
  };
  return (
    isWalletSecretSearchInput(keywords, options) ||
    isWalletSecretSearchInput(typedKeywords, options)
  );
}
