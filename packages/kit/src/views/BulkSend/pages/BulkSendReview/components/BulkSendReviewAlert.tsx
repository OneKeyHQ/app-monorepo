import { useIntl } from 'react-intl';

import { Notice } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';

import { useBulkSendReviewContext } from './Context';

type IProps = {
  onRetry: () => void;
};

function BulkSendReviewAlert({ onRetry }: IProps) {
  const intl = useIntl();
  const { feeState } = useBulkSendReviewContext();
  const { feeStatus, errMessage } = feeState;

  if (!errMessage) {
    return null;
  }

  return (
    <Notice
      type="critical"
      announce
      title={errMessage}
      action={{
        primary: intl.formatMessage({
          id: ETranslations.global_retry,
        }),
        isPrimaryLoading: feeStatus === ESendFeeStatus.Loading,
        isPrimaryDisabled: feeStatus === ESendFeeStatus.Loading,
        onPrimaryPress: onRetry,
      }}
    />
  );
}

export default BulkSendReviewAlert;
