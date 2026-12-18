import { useCallback } from 'react';

import { useIntl } from 'react-intl';

import { Divider, Icon, SizableText, XStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';

// Only trust HTTPS report links from the backend — defense in depth against a
// tampered/compromised response opening a deep link or phishing page.
export function isRiskReportUrlAllowed(reportUrl: string | undefined) {
  return (
    Boolean(reportUrl) &&
    uriUtils.parseUrl(reportUrl ?? '')?.urlSchema === 'https'
  );
}

// Last row of a risk result card: a divider and "View report". Renders nothing
// without a trusted report link.
export function RiskCheckReportRow({
  reportUrl,
  testID,
  showDivider = true,
}: {
  reportUrl: string | undefined;
  testID: string;
  // Off when it is the only row of the card.
  showDivider?: boolean;
}) {
  const intl = useIntl();
  const canViewReport = isRiskReportUrlAllowed(reportUrl);

  const handleViewReport = useCallback(() => {
    if (!canViewReport || !reportUrl) {
      return;
    }
    // The report page is unstable in the in-app WebView, so it opens in the
    // system browser.
    openUrlExternal(reportUrl, { useSystemBrowser: true });
  }, [canViewReport, reportUrl]);

  if (!canViewReport) {
    return null;
  }

  return (
    <>
      {showDivider ? <Divider /> : null}
      <XStack
        testID={testID}
        role="button"
        px="$4"
        py="$2.5"
        ai="center"
        jc="space-between"
        gap="$2"
        userSelect="none"
        hoverStyle={{ bg: '$bgHover' }}
        pressStyle={{ bg: '$bgActive' }}
        onPress={handleViewReport}
      >
        <SizableText size="$bodyMd">
          {intl.formatMessage({
            id: ETranslations.kyt_view_report__action,
          })}
        </SizableText>
        <Icon name="ArrowTopRightOutline" size="$4" color="$iconSubdued" />
      </XStack>
    </>
  );
}
