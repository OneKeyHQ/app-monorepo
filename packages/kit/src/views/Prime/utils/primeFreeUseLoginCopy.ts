import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import type {
  IPrimeFreeTrialFeatureId,
  IPrimeFreeTrialPublicConfig,
} from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

// Title of the sign-in dialog a free use entry opens. One key per feature, so
// every language can name it in its own grammar.
export const PRIME_FREE_USE_LOGIN_TITLE: Record<
  IPrimeFreeTrialFeatureId,
  ETranslations
> = {
  [EPrimeFeatures.AddressRiskCheck]:
    ETranslations.prime_free_use_try_address_risk_check__title,
  [EPrimeFeatures.BulkSend]: ETranslations.prime_free_use_try_bulk_send__title,
  [EPrimeFeatures.BulkCopyAddresses]:
    ETranslations.prime_free_use_try_bulk_copy_addresses__title,
  [EPrimeFeatures.BulkRevoke]:
    ETranslations.prime_free_use_try_bulk_revoke__title,
  [EPrimeFeatures.DAppTranslate]:
    ETranslations.prime_free_use_try_ai_translate__title,
};

// Subtitle message and its values: the monthly count of a count feature, or
// the version without a count (translate is metered in tokens, or the public
// config is unknown). Both end with a <link> to Prime.
export function getPrimeFreeUseLoginSubtitle({
  featureId,
  config,
}: {
  featureId: IPrimeFreeTrialFeatureId;
  config: IPrimeFreeTrialPublicConfig | undefined;
}): { id: ETranslations; count?: number } {
  const feature = config?.features.find((item) => item.featureId === featureId);
  if (feature?.unit === 'count' && feature.monthlyQuota > 0) {
    return {
      id: ETranslations.prime_free_use_login_monthly_uses__desc,
      count: feature.monthlyQuota,
    };
  }
  return { id: ETranslations.prime_free_use_login__desc };
}
