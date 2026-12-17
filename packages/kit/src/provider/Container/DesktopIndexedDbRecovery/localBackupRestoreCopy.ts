import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

export function getLocalBackupRestoreCopy(intl: IntlShape) {
  return {
    button: intl.formatMessage({
      id: ETranslations.local_backup_restore__action,
      defaultMessage: 'Restore from local backup',
    }),
    title: intl.formatMessage({
      id: ETranslations.local_backup_restore__title,
      defaultMessage: 'Restore wallet from this backup?',
    }),
    description: intl.formatMessage({
      id: ETranslations.local_backup_restore__desc,
      defaultMessage:
        'OneKey will import the backup and restart. If your wallet is password-protected, you’ll need the original password to unlock it.',
    }),
    confirm: intl.formatMessage({
      id: ETranslations.global_restore,
      defaultMessage: 'Restore',
    }),
    error: intl.formatMessage({
      id: ETranslations.local_backup_restore_failed__msg,
      defaultMessage: 'Couldn’t finish restoring the wallet',
    }),
  };
}
