import { useIntl } from 'react-intl';

import { Alert } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function PrivacyRegionNotice({
  feature,
  status,
  isChecking,
  onRedetect,
}: {
  feature: 'swap' | 'send';
  status: 'restricted' | 'failed';
  isChecking: boolean;
  onRedetect: () => Promise<void>;
}) {
  const intl = useIntl();
  const restrictionDescription =
    feature === 'swap'
      ? ETranslations.trade_privacy_mode_region_restricted__desc
      : ETranslations.private_send_region_restricted__desc;

  return (
    <Alert
      testID={`${feature}-privacy-region-notice`}
      type="warning"
      description={intl.formatMessage({
        id:
          status === 'restricted'
            ? restrictionDescription
            : ETranslations.global_network_error,
      })}
      action={{
        primary: intl.formatMessage({ id: ETranslations.redetect__action }),
        primaryTestID: `${feature}-privacy-region-redetect`,
        isPrimaryLoading: isChecking,
        isPrimaryDisabled: isChecking,
        onPrimaryPress: () => void onRedetect(),
      }}
    />
  );
}
