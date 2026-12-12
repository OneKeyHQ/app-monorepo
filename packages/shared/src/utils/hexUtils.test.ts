import hexUtils from './hexUtils';

describe('hexUtils.isHexBytesString', () => {
  it.each(['0x', '0x66', '0xdeadBEEF', '0x00'])('accepts %s', (value) => {
    expect(hexUtils.isHexBytesString(value)).toBe(true);
  });

  it.each([
    ['a missing prefix', '666'],
    ['a missing prefix on whole bytes', 'deadbeef'],
    ['an odd number of digits', '0x666'],
    ['an uppercase prefix', '0X66'],
    ['a non-hex digit', '0x6g'],
    ['surrounding whitespace', '0x66 '],
    ['an empty string', ''],
  ])('rejects %s', (_label, value) => {
    expect(hexUtils.isHexBytesString(value)).toBe(false);
  });

  it('is stricter than isHexString, which adds the prefix itself', () => {
    expect(hexUtils.isHexString('666')).toBe(true);
    expect(hexUtils.isHexBytesString('666')).toBe(false);
  });
});
