import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  formatKytRiskFactorEntity,
  formatKytRiskFactorName,
  formatKytRiskTagNames,
} from './kytRiskFactorUtils';

import type { IntlShape } from 'react-intl';

// Echo the translation id so tests assert which key a label maps to.
const intl = {
  formatMessage: ({ id }: { id: string }) => `t:${id}`,
} as unknown as IntlShape;

describe('formatKytRiskFactorEntity', () => {
  it.each([
    ['Theft', ETranslations.kyt_risk_entity_theft__title],
    ['Fake_Phishing', ETranslations.kyt_risk_entity_phishing__title],
    [
      'zero transfer scam',
      ETranslations.kyt_risk_entity_zero_transfer_scam__title,
    ],
    ['  OFAC Sanctions ', ETranslations.kyt_risk_entity_ofac_sanctions__title],
    [
      'Guarantee Merchant',
      ETranslations.kyt_risk_entity_guarantee_merchant__title,
    ],
    [
      'Sanctioned Entity',
      ETranslations.kyt_risk_factor_sanctioned_entity__title,
    ],
  ])('translates the generic label %j', (entity, id) => {
    expect(formatKytRiskFactorEntity({ entity, intl })).toBe(`t:${id}`);
  });

  it.each(['changenow', 'ChangeHero.io', 'Bybit Hacker', 'htx'])(
    'keeps the brand or incident name %j as is',
    (entity) => {
      expect(formatKytRiskFactorEntity({ entity, intl })).toBe(entity);
    },
  );
});

describe('formatKytRiskFactorName', () => {
  it('prefers the entity and falls back to the category', () => {
    expect(
      formatKytRiskFactorName({
        factor: { entity: 'Theft', category: 'illicit_activity' },
        intl,
      }),
    ).toBe(`t:${ETranslations.kyt_risk_entity_theft__title}`);
    expect(
      formatKytRiskFactorName({ factor: { category: 'mixer' }, intl }),
    ).toBe(`t:${ETranslations.kyt_risk_factor_mixer__title}`);
  });
});

describe('formatKytRiskTagNames', () => {
  it('keeps the category next to a named entity', () => {
    expect(
      formatKytRiskTagNames({
        factors: [
          { entity: 'Example Exchange', category: 'sanctioned_entity' },
        ],
        intl,
      }),
    ).toEqual([
      `t:${ETranslations.kyt_risk_factor_sanctioned_entity__title} · Example Exchange`,
    ]);
  });

  it('shows the category alone when the entity says the same', () => {
    expect(
      formatKytRiskTagNames({
        factors: [
          { entity: 'Sanctioned Entity', category: 'sanctioned_entity' },
          { category: 'mixer' },
          { entity: '  ', category: 'mixer' },
        ],
        intl,
      }),
    ).toEqual([
      `t:${ETranslations.kyt_risk_factor_sanctioned_entity__title}`,
      `t:${ETranslations.kyt_risk_factor_mixer__title}`,
    ]);
  });

  it('keeps distinct categories of one entity and drops repeated pairs', () => {
    expect(
      formatKytRiskTagNames({
        factors: [
          { entity: 'Example Exchange', category: 'sanctioned_entity' },
          { entity: 'Example Exchange', category: 'risk_exchange' },
          { entity: 'Example Exchange', category: 'sanctioned_entity' },
        ],
        intl,
      }),
    ).toEqual([
      `t:${ETranslations.kyt_risk_factor_sanctioned_entity__title} · Example Exchange`,
      `t:${ETranslations.kyt_risk_factor_risk_exchange__title} · Example Exchange`,
    ]);
  });
});
