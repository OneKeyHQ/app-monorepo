import { formatEarnMaturity } from './earnMaturity';

describe('formatEarnMaturity', () => {
  it("shows the server's English maturity as the app shows a date", () => {
    expect(formatEarnMaturity('30 Nov 2027', 'zh-CN')).toBe('2027/11/30');
    expect(formatEarnMaturity('28 Feb 2027', 'en')).toBe('02/28/2027');
    expect(formatEarnMaturity('1 May 2027', 'de')).toBe('01.05.2027');
  });

  it('keeps the calendar day it names', () => {
    expect(formatEarnMaturity('31 Aug 2027', 'zh-CN')).toBe('2027/08/31');
    expect(formatEarnMaturity(' 31 May 2027 ', 'zh-CN')).toBe('2027/05/31');
  });

  it('shows any other wording as sent', () => {
    expect(formatEarnMaturity('31 Feb 2027', 'zh-CN')).toBe('31 Feb 2027');
    expect(formatEarnMaturity('30 Foo 2027', 'zh-CN')).toBe('30 Foo 2027');
    expect(formatEarnMaturity('2027-11-30', 'zh-CN')).toBe('2027-11-30');
    expect(formatEarnMaturity('PT-USDe 27NOV2025', 'zh-CN')).toBe(
      'PT-USDe 27NOV2025',
    );
  });
});
