import { isEarnMsTimestamp } from '@onekeyhq/kit-bg/src/services/utils/portfolioEarningsValidate';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

/**
 * "Est. 2 Dec": the day a stake still activating starts earning (B1), or the
 * day a requested withdrawal frees up (G1.9). Apart from the animated reveal,
 * so lists and forms can show it without loading reanimated
 */
export function estimatedDateLabel(
  intl: IntlShape,
  at: number,
): string | undefined {
  if (!isEarnMsTimestamp(at)) {
    return undefined;
  }
  return intl.formatMessage(
    { id: ETranslations.perp_unifold_estimated_time__value },
    { time: intl.formatDate(new Date(at), { day: 'numeric', month: 'short' }) },
  );
}
