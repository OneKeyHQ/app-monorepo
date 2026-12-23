import bufferUtils from '../utils/bufferUtils';
import hexUtils from '../utils/hexUtils';

export type IReferralBindMessageMismatch = 'format' | 'address' | 'code';

// The whole text the rebate service has a wallet sign to bind an invite code.
const BIND_MESSAGE_PATTERN = new RegExp(
  [
    '^\\n?Onekey wants you to sign in with your account:',
    '(0x[0-9a-fA-F]{40})',
    '',
    'Bind current wallet to invite code: ([0-9a-zA-Z]{1,30})',
    '',
    'Nonce: [0-9a-zA-Z]+',
    'Issued At: \\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z\\n?$',
  ].join('\\n'),
);

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * What differs between a message and the text that binds `address` to
 * `referralCode`. Undefined when the message is that text and nothing more.
 */
export function getReferralBindMessageMismatch({
  message,
  address,
  referralCode,
}: {
  message: string;
  address: string;
  referralCode: string;
}): IReferralBindMessageMismatch | undefined {
  // The type comes from the service unchecked. Only a string is signed as text.
  if (typeof message !== 'string') {
    return 'format';
  }
  // Read the message as personal_sign does: 0x hex stands for its bytes.
  const text = hexUtils.isHexBytesString(message)
    ? bufferUtils.hexToText(message)
    : message;
  const match = BIND_MESSAGE_PATTERN.exec(text);
  if (!match) {
    return 'format';
  }
  const [, messageAddress, messageCode] = match;
  if (!isSame(messageAddress, address)) {
    return 'address';
  }
  return isSame(messageCode, referralCode) ? undefined : 'code';
}
