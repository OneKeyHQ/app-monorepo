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

// Only 0x-prefixed input is raw data. Text made of hex digits alone, such as
// "666", is a UTF-8 message unless the recipient takes raw data only.
export function parseSendTxMessage({
  message,
  isHexOnly,
}: {
  message: string;
  isHexOnly?: boolean;
}): ISendTxMessage {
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
