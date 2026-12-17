import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';

import { formatHistoryFilterRange } from './useHistoryPeriods';

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector',
  () => ({}),
);
jest.mock('./HistoryFilterContext', () => ({}));

describe('formatHistoryFilterRange', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 15, 12));
    jest.spyOn(appLocale, 'getLocale').mockReturnValue('zh-CN');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('names the year at both ends of a range that runs into this year (OK-69561)', () => {
    expect(
      formatHistoryFilterRange(
        { start: new Date(2025, 10, 1), end: new Date(2026, 11, 1) },
        ' – ',
      ),
    ).toBe('2025/11/01 – 2026/12/01');
  });

  it('drops the year when both ends fall in this year', () => {
    expect(
      formatHistoryFilterRange(
        { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) },
        ' – ',
      ),
    ).toBe('11/01 – 12/01');
  });

  it('keeps the year at both ends of a range in an earlier year', () => {
    expect(
      formatHistoryFilterRange(
        { start: new Date(2024, 11, 1), end: new Date(2025, 0, 31) },
        '–',
      ),
    ).toBe('2024/12/01–2025/01/31');
    expect(
      formatHistoryFilterRange(
        { start: new Date(2025, 2, 1), end: new Date(2025, 2, 9) },
        '–',
      ),
    ).toBe('2025/03/01–2025/03/09');
  });

  it('reads a range without an end as a single day', () => {
    expect(
      formatHistoryFilterRange(
        { start: new Date(2025, 10, 1), end: null },
        '–',
      ),
    ).toBe('2025/11/01–2025/11/01');
    expect(formatHistoryFilterRange({ start: null, end: null }, '–')).toBe('');
  });
});
