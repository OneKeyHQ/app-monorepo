import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import type { IPrimeFreeTrialPublicConfig } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

import { getPrimeFreeUseLoginSubtitle } from './primeFreeUseLoginCopy';

describe('getPrimeFreeUseLoginSubtitle', () => {
  const config: IPrimeFreeTrialPublicConfig = {
    enabled: true,
    features: [
      { featureId: EPrimeFeatures.BulkSend, unit: 'count', monthlyQuota: 1 },
      {
        featureId: EPrimeFeatures.DAppTranslate,
        unit: 'token',
        monthlyQuota: 10_000,
      },
    ],
  };

  it('names the monthly uses of a count feature', () => {
    expect(
      getPrimeFreeUseLoginSubtitle({
        featureId: EPrimeFeatures.BulkSend,
        config,
      }),
    ).toEqual({
      id: ETranslations.prime_free_use_login_monthly_uses__desc,
      count: 1,
    });
  });

  it('drops the count for tokens or an unknown config', () => {
    const withoutCount = { id: ETranslations.prime_free_use_login__desc };
    expect(
      getPrimeFreeUseLoginSubtitle({
        featureId: EPrimeFeatures.DAppTranslate,
        config,
      }),
    ).toEqual(withoutCount);
    expect(
      getPrimeFreeUseLoginSubtitle({
        featureId: EPrimeFeatures.BulkSend,
        config: undefined,
      }),
    ).toEqual(withoutCount);
  });
});
