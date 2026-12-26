// PROTO(unlock) — the way out for someone who can't get in, as on the shipped lock (OK-56874): ten clicks on the mark send the
// logs to support. Nothing shows it, on purpose. With Touch ID it asks for that first, so nobody passing by can.
import { useRef } from 'react';
import type { PropsWithChildren } from 'react';

import { useIntl } from 'react-intl';

import biologyAuth from '@onekeyhq/shared/src/biologyAuth';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const CLICKS = 10;

export function Support({ children }: PropsWithChildren) {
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
        await import('../../views/Setting/pages/Tab/exportLogs/showExportLogsDialog');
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
  return (
    <span
      role="presentation"
      style={{ display: 'contents' }}
      onClick={() => {
        clicksRef.current += 1;
        if (clicksRef.current < CLICKS) return;
        clicksRef.current = 0;
        void sendLogs();
      }}
    >
      {children}
    </span>
  );
}
