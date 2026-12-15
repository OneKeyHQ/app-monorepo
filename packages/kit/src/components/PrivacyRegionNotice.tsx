import { useIntl } from 'react-intl';

import { Notice } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const NOTICE_COPY = {
  swap: {
    description: ETranslations.trade_privacy_mode_region_restricted__desc,
    action: ETranslations.redetect__action,
  },
  send: {
    description: ETranslations.private_send_region_restricted__desc,
    action: ETranslations.private_send_region_restricted__action,
  },
} as const;

export function PrivacyRegionNotice({
  feature,
  isChecking,
  onRedetect,
}: {
  feature: keyof typeof NOTICE_COPY;
  isChecking: boolean;
  onRedetect: () => Promise<void>;
}) {
  const intl = useIntl();
  const copy = NOTICE_COPY[feature];

  return (
    <Notice
      testID={`${feature}-privacy-region-notice`}
      type="warning"
      description={intl.formatMessage({ id: copy.description })}
      action={{
        primary: intl.formatMessage({ id: copy.action }),
        primaryTestID: `${feature}-privacy-region-redetect`,
        isPrimaryLoading: isChecking,
        isPrimaryDisabled: isChecking,
        onPrimaryPress: () => void onRedetect(),
      }}
    />
  );
}
