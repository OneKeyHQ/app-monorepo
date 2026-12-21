import type { IBadgeType } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrizeClaimStatus } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type { IPrizeClaimRecord } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import type { IntlShape } from 'react-intl';

export interface IPrizeStatusConfig {
  label: string;
  badgeType: IBadgeType;
  description: string;
}

export function getPrizeStatusConfig(
  record: IPrizeClaimRecord,
  intl: IntlShape,
): IPrizeStatusConfig {
  switch (record.status) {
    case EPrizeClaimStatus.Shipped:
      return {
        label: intl.formatMessage({
          id: ETranslations.redemption_prize_status_shipped__title,
        }),
        badgeType: 'success',
        description: intl.formatMessage({
          id: ETranslations.redemption_prize_status_shipped__desc,
        }),
      };
    case EPrizeClaimStatus.Completed:
      return {
        label: intl.formatMessage({ id: ETranslations.referral_completed }),
        badgeType: 'success',
        description: '',
      };
    case EPrizeClaimStatus.Rejected:
      return {
        // Same wording as rejected BTC rewards in the shared history list.
        label: intl.formatMessage({
          id: ETranslations.redemption_btc_status_rejected_label,
        }),
        badgeType: 'critical',
        description: record.rejectReason ?? '',
      };
    default:
      return {
        label: intl.formatMessage({
          id: ETranslations.redemption_prize_status_submitted__title,
        }),
        badgeType: 'info',
        description:
          record.prize.kind === 'physical'
            ? intl.formatMessage({
                id: ETranslations.redemption_prize_status_submitted_physical__desc,
              })
            : '',
      };
  }
}
