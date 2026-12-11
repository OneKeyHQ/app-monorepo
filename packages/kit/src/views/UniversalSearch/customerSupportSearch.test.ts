import { isCustomerSupportSearchQuery } from './customerSupportSearch';

describe('isCustomerSupportSearchQuery', () => {
  it.each(['客服', ' 客服 '])(
    'matches %p whatever the app language',
    (query) => {
      expect(isCustomerSupportSearchQuery(query, '客服')).toBe(true);
      expect(isCustomerSupportSearchQuery(query, 'Support')).toBe(true);
    },
  );

  it.each([
    ['support', 'Support'],
    [' SUPPORT ', 'Support'],
    ['ho tro', 'Hỗ trợ'],
    ['サポート', 'サポート'],
  ])('matches %p as the support label %p', (query, supportTitle) => {
    expect(isCustomerSupportSearchQuery(query, supportTitle)).toBe(true);
  });

  it.each(['', '  ', '客', '客服小何', '联系客服', 'sup', 'supported'])(
    'does not match %p',
    (query) => {
      expect(isCustomerSupportSearchQuery(query, 'Support')).toBe(false);
    },
  );

  it('does not match the label of another language', () => {
    expect(isCustomerSupportSearchQuery('support', '客服')).toBe(false);
  });
});
