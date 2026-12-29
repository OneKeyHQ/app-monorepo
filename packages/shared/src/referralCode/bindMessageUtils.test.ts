import { getReferralBindMessageMismatch } from './bindMessageUtils';

// The address of the publicly known private key 1.
const ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const CODE = 'VIP999';

// A message of the rebate service (test environment, 2026-12-23), with the 0x
// the client puts in front of it.
const SERVICE_MESSAGE =
  '0x0a4f6e656b65792077616e747320796f7520746f207369676e20696e207769746820796f7572206163636f756e743a0a3078376535663435353230393161363931323564356466636237623863323635393032393339356264660a0a42696e642063757272656e742077616c6c657420746f20696e7669746520636f64653a205649503939390a0a4e6f6e63653a2034396432653030383930306533333538356332353533343664653165653965340a4973737565642041743a20323032362d31322d32335430323a32383a35322e3733315a0a';

const TEXT = `
Onekey wants you to sign in with your account:
0x7e5f4552091a69125d5dfcb7b8c2659029395bdf

Bind current wallet to invite code: VIP999

Nonce: 49d2e008900e33585c255346de1ee9e4
Issued At: 2026-12-23T02:28:52.731Z
`;

const toHex = (text: string) => `0x${Buffer.from(text).toString('hex')}`;

function getMismatch(message: string, params?: { referralCode?: string }) {
  return getReferralBindMessageMismatch({
    message,
    address: ADDRESS,
    referralCode: CODE,
    ...params,
  });
}

describe('getReferralBindMessageMismatch', () => {
  it('finds none in the message of the rebate service', () => {
    expect(toHex(TEXT)).toBe(SERVICE_MESSAGE);
    expect(getMismatch(SERVICE_MESSAGE)).toBeUndefined();
    expect(getMismatch(TEXT)).toBeUndefined();
  });

  it('ignores the letter case of the address and the code', () => {
    const text = TEXT.replace(ADDRESS.toLowerCase(), ADDRESS);
    expect(getMismatch(text, { referralCode: 'vip999' })).toBeUndefined();
  });

  it.each([
    ['another address', TEXT.replace('0x7e5f', '0x7e5e'), 'address'],
    ['another code', TEXT.replace(CODE, 'VIP998'), 'code'],
    ['a longer code', TEXT.replace(CODE, `${CODE}0`), 'code'],
    ['a line before the text', `Hello${TEXT}`, 'format'],
    ['a line after the text', `${TEXT}Hello`, 'format'],
    ['a line inside the text', TEXT.replace('\n\nN', '\nHello\n\nN'), 'format'],
    ['more after the code', TEXT.replace(CODE, `${CODE} Hello`), 'format'],
    ['more after the nonce', TEXT.replace('\nI', ' Hello\nI'), 'format'],
    ['more after the time', TEXT.replace('Z\n', 'Z Hello\n'), 'format'],
    ['no address', TEXT.replace(ADDRESS.toLowerCase(), ''), 'format'],
    ['another text', `Sign in\n${ADDRESS}\n${CODE}`, 'format'],
    ['no text', '', 'format'],
  ])('reports %s', (_name, message, reason) => {
    expect(getMismatch(message)).toBe(reason);
    expect(getMismatch(toHex(message))).toBe(reason);
  });

  it.each([
    ['bytes that are not text', `0x${'ab'.repeat(32)}`],
    // Signed as these characters, not as the bytes they stand for.
    ['hex without 0x', SERVICE_MESSAGE.slice(2)],
    // Signed with a leading 0, so every byte differs.
    ['hex with half a byte more', `${SERVICE_MESSAGE}0`],
    // Reads as the text, but is signed as a single byte.
    ['a list with the text in it', [TEXT] as unknown as string],
  ])('reports %s', (_name, message) => {
    expect(getMismatch(message)).toBe('format');
  });
});
