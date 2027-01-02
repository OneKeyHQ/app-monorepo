import { useCallback } from 'react';

import { type IntlShape, useIntl } from 'react-intl';

import { Dialog, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { PrimeLoginDialogCancelError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';

import { getKeylessMigrationCopy } from './keylessSunsetCopy';

export function requestMigrationSubsidyChoice(
  intl: IntlShape,
): Promise<'login' | 'selfPay' | undefined> {
  const copy = getKeylessMigrationCopy(intl.locale).preTransfer;
  return new Promise((resolve) => {
    Dialog.show({
      title: copy.loginGateTitle,
      description: copy.loginGateDesc,
      showExitButton: true,
      onConfirmText: intl.formatMessage({
        id: ETranslations.sign_in_to_onekey_id__title,
      }),
      onCancelText: copy.loginGateSkip,
      confirmButtonProps: {
        flexBasis: 'auto',
        testID: 'keyless-preview-login-btn',
      },
      cancelButtonProps: {
        flexBasis: 'auto',
        testID: 'keyless-preview-self-pay-btn',
      },
      footerProps: { flexWrap: 'wrap-reverse' },
      // Wait for dismissal before opening auth. Only the explicit secondary
      // action opts into paying fees, never the close icon or system back.
      onClose: (extra) => {
        if (extra?.flag === 'confirm') resolve('login');
        else if (extra?.flag === 'cancel') resolve('selfPay');
        else resolve(undefined);
      },
    });
  });
}

export function useMigrationSubsidyLogin() {
  const { loginOneKeyId } = useOneKeyAuth();
  const { locale } = useIntl();
  return useCallback(
    async (planId: string) => {
      defaultLogger.wallet.keylessMigration.previewUserAction({
        planId,
        action: 'loginSubsidy',
      });
      try {
        await loginOneKeyId();
        if (await backgroundApiProxy.servicePrime.isLoggedIn()) return true;
      } catch (error) {
        if (error instanceof PrimeLoginDialogCancelError) return false;
        defaultLogger.wallet.keylessMigration.previewUserAction({
          planId,
          action: 'loginSubsidyFailed',
          ...buildKeylessMigrationLogError(error),
        });
      }
      Toast.error({
        title: getKeylessMigrationCopy(locale).preview.signInFailed,
      });
      return false;
    },
    [locale, loginOneKeyId],
  );
}
