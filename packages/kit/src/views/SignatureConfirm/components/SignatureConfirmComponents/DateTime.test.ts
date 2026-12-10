import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';

import { MAX_UINT48_STRING, formatSignatureTimeAsDate } from './DateTime';

import type { IntlShape } from 'react-intl';

jest.mock('@onekeyhq/shared/src/locale/getDefaultLocale', () => ({
  getDefaultLocale: jest.fn(() => 'en-US'),
}));

const intl = {
  formatMessage: ({ id }: { id: string }) => `text:${id}`,
} as unknown as IntlShape;

const deadline = new Date(2026, 10, 19, 8, 0, 41);

describe('formatSignatureTimeAsDate', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 10, 5, 12));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reads a time in seconds as a date and time to the minute', () => {
    const text = formatSignatureTimeAsDate({
      value: Math.floor(deadline.getTime() / 1000),
      intl,
      neverId: ETranslations.global_forever,
    });
    expect(text).toBe(formatDate(deadline, { hideSeconds: true }));
    expect(text).toContain('08:00');
    expect(text).not.toContain('08:00:41');
  });

  it('reads a time in milliseconds the same way', () => {
    expect(
      formatSignatureTimeAsDate({
        value: deadline.getTime(),
        intl,
        neverId: ETranslations.global_forever,
      }),
    ).toBe(formatDate(deadline, { hideSeconds: true }));
  });

  it('keeps a time already past as it is', () => {
    const past = new Date(2026, 9, 1, 9, 41);
    expect(
      formatSignatureTimeAsDate({
        value: Math.floor(past.getTime() / 1000),
        intl,
        neverId: ETranslations.global_forever,
      }),
    ).toBe(formatDate(past, { hideSeconds: true }));
  });

  it("says a time that never comes in the row's own word", () => {
    expect(
      formatSignatureTimeAsDate({
        value: Number(MAX_UINT48_STRING),
        intl,
        neverId: ETranslations.global_never,
      }),
    ).toBe(`text:${ETranslations.global_never}`);
  });
});
