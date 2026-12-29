import { useIntl } from 'react-intl';

import type { INoticeProps } from '@onekeyhq/components';
import { Notice } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

function DAppSignMessageAlert({
  signMessageAlertProps,
}: {
  signMessageAlertProps?: INoticeProps;
}) {
  const intl = useIntl();
  return (
    <Notice
      fullBleed
      {...(signMessageAlertProps ?? {
        type: 'critical',
        title: intl.formatMessage({ id: ETranslations.dapp_connect_risk_sign }),
      })}
    />
  );
}

export { DAppSignMessageAlert };
