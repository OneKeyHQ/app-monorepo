import type { IBadgeType } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPrizeClaimStatus } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type { IPrizeClaimRecord } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import type { IPrizeDemoCopy } from './demoCopy';
import type { IntlShape } from 'react-intl';

export interface IPrizeStatusConfig {
  label: string;
  badgeType: IBadgeType;
  description: string;
}

export function getPrizeStatusConfig(
  record: IPrizeClaimRecord,
  copy: IPrizeDemoCopy,
  intl: IntlShape,
): IPrizeStatusConfig {
  switch (record.status) {
    case EPrizeClaimStatus.Shipped:
      return {
        label: copy('statusShipped'),
        badgeType: 'success',
        description: copy('statusShippedDesc'),
      };
    case EPrizeClaimStatus.Completed:
      return {
        label: copy('statusCompleted'),
        badgeType: 'success',
        description: copy('statusCompletedDesc'),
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
        label: copy('statusSubmitted'),
        badgeType: 'info',
        description:
          record.prize.kind === 'physical'
            ? copy('statusSubmittedDesc')
            : copy('statusInfoSubmittedDesc'),
      };
  }
}
