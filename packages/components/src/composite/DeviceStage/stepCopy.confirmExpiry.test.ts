import { ETranslations } from '@onekeyhq/shared/src/locale';

import { getConfirmSecondsLeft, resolveConfirmExpiryText } from './stepCopy';

import type { IntlShape } from 'react-intl';

// Enough of an intl to answer formatMessage with the id and its values.
const intl = {
  formatMessage: ({ id }: { id: string }, values?: Record<string, number>) =>
    `<${id}${values ? `:${JSON.stringify(values)}` : ''}>`,
} as unknown as IntlShape;

describe('DeviceStage confirm countdown (S6.6)', () => {
  it.each([
    [30_000, 30],
    [29_001, 30],
    [29_000, 29],
    [400, 1],
    [0, 0],
    [-5000, 0],
  ])('rounds %d ms left up to %d whole seconds', (msLeft, seconds) => {
    expect(getConfirmSecondsLeft(1_000_000 + msLeft, 1_000_000)).toBe(seconds);
  });

  it('counts the seconds down while there are any', () => {
    expect(resolveConfirmExpiryText(intl, 24)).toBe(
      `<${ETranslations.device_stage_expires_in_seconds__desc}:{"count":24}>`,
    );
  });

  it('says it expired at 0', () => {
    expect(resolveConfirmExpiryText(intl, 0)).toBe(
      `<${ETranslations.device_stage_expired__desc}>`,
    );
  });
});
