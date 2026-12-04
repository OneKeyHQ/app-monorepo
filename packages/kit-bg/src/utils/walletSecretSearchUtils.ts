import { validateMnemonic } from '@onekeyhq/core/src/secret/bip39';
import {
  checkPrivateKey,
  isHex64KeyFormat,
} from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import { isHex64TokenAddressOnNetwork } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';

// Every BIP39 phrase length, longest first.
const MNEMONIC_WORD_COUNTS = [24, 21, 18, 15, 12];
// English BIP39 words are 3 to 8 lowercase letters. Only runs of such words
// are validated, so long ordinary text costs no hashing.
const MNEMONIC_WORD_SHAPE = /^[a-z]{3,8}$/;
// What can stand around a pasted key: spaces, quotes, brackets, `KEY=`. A
// colon or a slash is not one: a Sui coin type (0x…::module::NAME), a TON raw
// address (0:…) and an IBC denom (ibc/…) hold 32-byte hex and are public.
const KEY_SEPARATORS = /[\s,;="'`()[\]{}<>]+/;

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
 * private key in a format `checkPrivateKey` knows. A search request must not
 * carry such text to a server, and the text must never be logged.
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
      .some(
        (part) =>
          checkPrivateKey(part) && !(allowHex64 && isHex64KeyFormat(part)),
      ) || containsMnemonic(input)
  );
}

// Token search scoped to one network whose token addresses are 32-byte hex
// still sends such a keyword: there it is how a token is found by contract.
export function isWalletSecretTokenSearchInput({
  keywords,
  networkId,
}: {
  keywords: string | undefined;
  networkId: string | undefined;
}): boolean {
  return isWalletSecretSearchInput(keywords, {
    allowHex64: isHex64TokenAddressOnNetwork({ networkId, keywords }),
  });
}
