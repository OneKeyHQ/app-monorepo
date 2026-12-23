import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { INoticeTypeProps } from '@onekeyhq/components';
import { Dialog, Notice } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';

import { DAppConnectionTestIDs } from '../../testIDs';

import { DAppRiskyAlertDetail } from './DAppRiskyAlertDetail';

function showDAppRiskyAlertDetail({
  origin,
  urlSecurityInfo,
}: {
  origin: string;
  urlSecurityInfo: IHostSecurity;
}) {
  Dialog.show({
    title: origin,
    renderContent: <DAppRiskyAlertDetail urlSecurityInfo={urlSecurityInfo} />,
    showFooter: false,
  });
}

function DAppRiskyAlert({
  origin,
  urlSecurityInfo,
  hideSecurityAlert,
}: {
  origin: string;
  urlSecurityInfo?: IHostSecurity;
  hideSecurityAlert?: boolean;
}) {
  const intl = useIntl();
  const riskStyle = useMemo<INoticeTypeProps>(() => {
    const defaultStyle = { type: 'info' } as const;
    if (!urlSecurityInfo?.level) {
      return defaultStyle;
    }
    if (urlSecurityInfo?.level === EHostSecurityLevel.High) {
      return { type: 'critical' };
    }
    if (urlSecurityInfo?.level === EHostSecurityLevel.Medium) {
      return { type: 'warning' };
    }
    if (urlSecurityInfo?.level === EHostSecurityLevel.Security) {
      return {
        type: 'success',
        icon: 'BadgeVerifiedSolid',
      };
    }
    return defaultStyle;
  }, [urlSecurityInfo?.level]);

  if (
    hideSecurityAlert &&
    urlSecurityInfo?.level === EHostSecurityLevel.Security
  ) {
    return null;
  }

  if (!urlSecurityInfo?.alert) {
    return null;
  }

  if (urlSecurityInfo?.level === EHostSecurityLevel.Unknown) {
    return null;
  }

  return (
    <Notice
      testID={DAppConnectionTestIDs.RiskyAlert}
      fullBleed
      {...riskStyle}
      title={urlSecurityInfo?.alert ?? ''}
      action={
        urlSecurityInfo?.detail
          ? {
              primary: intl.formatMessage({ id: ETranslations.global_details }),
              onPrimaryPress: () => {
                showDAppRiskyAlertDetail({ origin, urlSecurityInfo });
              },
            }
          : undefined
      }
    />
  );
}

export { DAppRiskyAlert, showDAppRiskyAlertDetail };
