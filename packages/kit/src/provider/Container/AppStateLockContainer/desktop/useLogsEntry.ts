import { useRef } from 'react';

import { useIntl } from 'react-intl';

import biologyAuth from '@onekeyhq/shared/src/biologyAuth';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const CLICKS = 10;

// The way in for whoever is locked out and is asked for the logs, as on the shipped lock (AppStateLock.tsx): ten clicks on
// the mark, and Touch ID where there is one.
export function useLogsEntry() {
  const intl = useIntl();
  const clicksRef = useRef(0);
  const isAskingRef = useRef(false);
  const sendLogs = async () => {
    if (isAskingRef.current) return;
    isAskingRef.current = true;
    try {
      if (
        (await biologyAuth.isSupportBiologyAuth()) &&
        !(await biologyAuth.biologyAuthenticate()).success
      )
        return;
      const { showExportLogsDialog } =
        await import('@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/showExportLogsDialog');
      showExportLogsDialog({
        title: intl.formatMessage({
          id: ETranslations.settings_upload_state_logs,
        }),
        inAppStateLock: true,
      });
    } finally {
      isAskingRef.current = false;
    }
  };
  return () => {
    clicksRef.current += 1;
    if (clicksRef.current < CLICKS) return;
    clicksRef.current = 0;
    void sendLogs();
  };
}
