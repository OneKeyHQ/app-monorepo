import type { IPrizeClaimField } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import { cleanPhoneInput, isValidPrizePhone, parsePrizePhone } from './phone';
import { toSubmitAnswers } from './submit';

const PHONE_FIELD: IPrizeClaimField = {
  key: 'phone',
  type: 'phone',
  label: 'Phone',
  required: true,
};

// The input stores the text as typed; parsing cleans it.
function submitted(country: string, dialCode: string, typed: string) {
  const answers = { phone: { country, dialCode, number: typed } };
  return toSubmitAnswers([PHONE_FIELD], answers).phone;
}

describe('prize claim phone numbers', () => {
  it.each([
    ['GB drops the trunk 0', 'GB', '+44', '07911 123456', '+447911123456'],
    ['HU drops the trunk 06', 'HU', '+36', '06 1 234 5678', '+3612345678'],
    ['RU drops the trunk 8', 'RU', '+7', '8 912 345 67 89', '+79123456789'],
    ['CN drops a leading 0', 'CN', '+86', '013800001111', '+8613800001111'],
    ['IT keeps its significant 0', 'IT', '+39', '0612345678', '+390612345678'],
    [
      'CN accepts the country code typed in front',
      'CN',
      '+86',
      '8613800001111',
      '+8613800001111',
    ],
    [
      'DE keeps a pasted +49 number as is',
      'DE',
      '+49',
      '+49 151 23456789',
      '+4915123456789',
    ],
    ['XK parses with its own plan', 'XK', '+383', '44123456', '+38344123456'],
  ])('%s', (_name, country, dialCode, typed, e164) => {
    const parsed = parsePrizePhone({ country, dialCode, number: typed });
    expect(parsed?.number).toBe(e164);
    expect(parsed?.isPossible()).toBe(true);
    expect(submitted(country, dialCode, typed)).toBe(e164);
  });

  it.each([
    ['an extra 00 read as another country', 'CN', '+86', '0013800001111'],
    ['an extra 0 in front of an IT number', 'IT', '+39', '00612345678'],
    ['a pasted number from another country', 'US', '+1', '+44 7911 123456'],
    ['all zeros', 'US', '+1', '0000000000'],
    ['more than 15 E.164 digits', 'DE', '+49', '0301234567890123'],
    ['no dial code', 'CN', '', '13800001111'],
    ['mixed full-width digits', 'DE', '+49', '030 123４45678'],
    ['mixed Arabic-Indic digits', 'DE', '+49', '030 123٤45678'],
    ['mixed Thai digits', 'DE', '+49', '030 123๔45678'],
    ['mixed Tamil digits', 'DE', '+49', '030 123௪45678'],
    ['mixed superscript digit', 'DE', '+49', '030 123⁴45678'],
  ])('rejects %s', (_name, country, dialCode, typed) => {
    expect(
      parsePrizePhone({ country, dialCode, number: typed }),
    ).toBeUndefined();
    expect(submitted(country, dialCode, typed)).toBeUndefined();
  });

  it.each([
    ['tel:+49 30 12345678', '+493012345678'],
    ['Tel: (+49) 30 12345678', '+493012345678'],
    ['+49 30 12345678 extension 9', '+493012345678'],
    ['+49 30 12345678 ext. 9', '+493012345678'],
    ['+49 30 12345678 x9', '+493012345678'],
    ['030 12345678#9', '03012345678'],
    ['030 12345678;ext=9', '03012345678'],
    ['030 12345678,9', '03012345678'],
    ['Tel/Fax 030 12345678', '03012345678'],
    ['030 12345678, ext. 9', '03012345678'],
    ['030 12345678-x9', '03012345678'],
    ['+49 30 12345678 (ext. 9)', '+493012345678'],
    ['+49 30 12345678 ext: 9', '+493012345678'],
    ['+49 30 12345678 extension: 9', '+493012345678'],
    ['Tel:\n+49 30 12345678 x9', '+493012345678'],
    ['Tel/Fax 030 12345678 x9', '03012345678'],
  ])('reads the main number from %s', (typed, cleaned) => {
    expect(cleanPhoneInput(typed)).toBe(cleaned);
    expect(submitted('DE', '+49', typed)).toBe('+493012345678');
  });

  it('drops an extension after a run of pause commas', () => {
    expect(cleanPhoneInput('+1 415 555 0123,,123456')).toBe('+14155550123');
    expect(submitted('US', '+1', '+1 415 555 0123,,123456')).toBe(
      '+14155550123',
    );
  });

  it('keeps # and , that separate digit groups', () => {
    expect(cleanPhoneInput('030,1234,5678')).toBe('03012345678');
    expect(cleanPhoneInput('030#1234#5678')).toBe('03012345678');
  });

  it('reads an extension typed key by key once it is complete', () => {
    const typed = '03012345678x9';
    // Every intermediate value is what the input holds while typing.
    for (let i = 11; i <= typed.length; i += 1) {
      expect(submitted('DE', '+49', typed.slice(0, i))).toBe('+493012345678');
    }
  });

  it('ignores a stray letter instead of cutting the number', () => {
    expect(cleanPhoneInput('138a00001111')).toBe('13800001111');
  });

  it('keeps a leading + only at the start', () => {
    expect(cleanPhoneInput(' +44 (0) 7911-123456')).toBe('+4407911123456');
    expect(cleanPhoneInput('138 0000+1111')).toBe('13800001111');
  });
});

describe('isValidPrizePhone', () => {
  const isValid = (country: string, dialCode: string, typed: string) => {
    const parsed = parsePrizePhone({ country, dialCode, number: typed });
    return Boolean(parsed && isValidPrizePhone(parsed));
  };

  it.each([
    ['US area code starting with 0', 'US', '+1', '0000000001'],
    ['US area code starting with 1', 'US', '+1', '1111111111'],
    ['US exchange starting with 1', 'US', '+1', '2021550147'],
    ['US reserved area code 211', 'US', '+1', '2115550147'],
    ['US reserved area code 911', 'US', '+1', '9115550147'],
    ['HK number of the right length only', 'HK', '+852', '00000001'],
    ['GB number of the right length only', 'GB', '+44', '1111111111'],
  ])('rejects %s', (_name, country, dialCode, typed) => {
    expect(isValid(country, dialCode, typed)).toBe(false);
  });

  it.each([
    ['US', 'US', '+1', '2025550147'],
    ['US with the country code typed in front', 'US', '+1', '12025550147'],
    ['CA', 'CA', '+1', '4165550147'],
    ['CN', 'CN', '+86', '13800001111'],
    ['CN newer 19x range', 'CN', '+86', '19200001111'],
    ['HK newer 7x range', 'HK', '+852', '70123456'],
    ['JP mobile', 'JP', '+81', '090-1234-5678'],
    ['JP landline', 'JP', '+81', '03-1234-5678'],
    // CDC's public line: N11 exchanges are in use on toll-free numbers.
    ['US toll-free with an N11 exchange', 'US', '+1', '8003113435'],
  ])('accepts %s', (_name, country, dialCode, typed) => {
    expect(isValid(country, dialCode, typed)).toBe(true);
  });

  it('accepts a +1 area code the library does not know', () => {
    const phone = { country: 'US', dialCode: '+1', number: '2215550147' };
    // If this fails, the library learned 221: pick another unknown code.
    expect(parsePrizePhone(phone)?.isValid()).toBe(false);
    expect(isValid('US', '+1', phone.number)).toBe(true);
  });
});
