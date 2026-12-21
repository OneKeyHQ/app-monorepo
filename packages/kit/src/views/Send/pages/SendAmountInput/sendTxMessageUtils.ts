import hexUtils from '@onekeyhq/shared/src/utils/hexUtils';

export enum ESendTxMessageFormat {
  Empty = 'empty',
  Hex = 'hex',
  Utf8 = 'utf8',
  InvalidHex = 'invalidHex',
}

export type ISendTxMessage = {
  format: ESendTxMessageFormat;
  // Data to attach to the transaction: 0x-prefixed whole bytes, or empty.
  hexData: string;
};

const HEX_DIGITS_REGEX = /^[0-9a-f]*$/i;

const INVALID_HEX_MESSAGE: ISendTxMessage = {
  format: ESendTxMessageFormat.InvalidHex,
  hexData: '',
};

// The iOS pinyin keyboard reports text that is still being composed with
// U+2006 between its segments ("0x\u2006666" for a typed "0x666") and commits
// it without them once the input loses focus. Parse what will be committed, so
// a message reads the same before and after.
const IME_SEGMENT_SEPARATOR_REGEX = /\u2006/g;

// Only 0x-prefixed input is raw data. Text made of hex digits alone, such as
// "666", is a UTF-8 message unless the recipient takes raw data only.
export function parseSendTxMessage({
  message: input,
  isHexOnly,
}: {
  message: string;
  isHexOnly?: boolean;
}): ISendTxMessage {
  const message = input.replace(IME_SEGMENT_SEPARATOR_REGEX, '');
  if (!message) {
    return { format: ESendTxMessageFormat.Empty, hexData: '' };
  }

  if (hexUtils.hasHexPrefix(message)) {
    const digits = hexUtils.stripHexPrefix(message);
    if (HEX_DIGITS_REGEX.test(digits)) {
      if (digits.length % 2 !== 0) {
        return INVALID_HEX_MESSAGE;
      }
      return { format: ESendTxMessageFormat.Hex, hexData: `0x${digits}` };
    }
  }

  if (isHexOnly) {
    return INVALID_HEX_MESSAGE;
  }

  return {
    format: ESendTxMessageFormat.Utf8,
    hexData: hexUtils.hexlify(Buffer.from(message, 'utf-8')),
  };
}

// The other reading of a message, shown on request: raw data as the UTF-8 text
// it decodes to, text as the data it is encoded to.
export function getSendTxMessageOtherFormat({
  format,
  hexData,
}: ISendTxMessage): string {
  if (format !== ESendTxMessageFormat.Hex) return hexData;
  return Buffer.from(hexUtils.stripHexPrefix(hexData), 'hex').toString('utf-8');
}
