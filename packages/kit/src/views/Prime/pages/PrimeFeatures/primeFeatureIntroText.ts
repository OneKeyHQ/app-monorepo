import type { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

// `{ text }` holds English copy for a benefit whose i18n keys have not been
// released yet; it renders as-is in every locale until the keys replace it.
export type IPrimeFeatureIntroText = ETranslations | { text: string };

export function formatPrimeFeatureIntroText(
  intl: IntlShape,
  copy: IPrimeFeatureIntroText,
  values?: Record<string, string | number>,
): string {
  if (typeof copy === 'string') {
    return intl.formatMessage({ id: copy }, values);
  }
  return copy.text;
}
