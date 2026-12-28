import { useCallback, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { biologyAuthUtils } from '@onekeyhq/kit-bg/src/services/ServicePassword/biologyAuthUtils';
import {
  usePasswordModeAtom,
  usePasswordPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { getLocalSecretEnvelopeCredentialIssue } from '@onekeyhq/shared/src/errors/utils/localSecretEnvelopeErrorData';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  blurFocusedInput,
  dismissKeyboardWithDelay,
} from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EPasswordMode } from '@onekeyhq/shared/types/password';

import PasswordSetup from '../components/PasswordSetup';

import type { IPasswordUpdateCloseGuard } from './passwordUpdateCloseGuard';
import type { IPasswordSetupForm } from '../components/PasswordSetup';

interface IPasswordUpdateContainerProps {
  oldEncodedPassword: string;
  closeGuard?: IPasswordUpdateCloseGuard;
  onUpdateRes: (newPassword: string) => void;
}
const PasswordUpdateContainer = ({
  oldEncodedPassword,
  closeGuard,
  onUpdateRes,
}: IPasswordUpdateContainerProps) => {
  const [loading, setLoading] = useState(false);
  const updatingRef = useRef(false);
  const intl = useIntl();
  const [passwordMode] = usePasswordModeAtom();
  const [{ webAuthCredentialId }, setPasswordPersist] =
    usePasswordPersistAtom();
  const [{ isBiologyAuthSwitchOn }] = useSettingsPersistAtom();
  const onUpdatePassword = useCallback(
    async (data: IPasswordSetupForm) => {
      // PIN completion and the submit button can arrive before React rerenders.
      if (updatingRef.current || (closeGuard && !closeGuard.tryStart())) {
        return;
      }
      updatingRef.current = true;
      const { confirmPassword, confirmPassCode, passwordMode: mode } = data;
      const finalPassword =
        mode === EPasswordMode.PASSCODE ? confirmPassCode : confirmPassword;
      setLoading(true);
      try {
        let updatedPassword: string;
        try {
          if (platformEnv.isNative) {
            if (platformEnv.isNativeIOS) {
              // The system keyboard is above the global native dialog. Dismiss
              // its first responder before displaying the non-dismissible loader.
              try {
                await dismissKeyboardWithDelay();
              } catch {
                // The password inputs are RN TextInputs. Fall back to blurring
                // them if the global keyboard controller fails.
                blurFocusedInput();
                await timerUtils.wait(80);
              }
            }
            await backgroundApiProxy.serviceApp.showDialogLoading({
              title: intl.formatMessage({
                id: ETranslations.global_processing,
              }),
              showExitButton: false,
              disableSystemClose: true,
            });
          }
          const encodeNewPassword =
            await backgroundApiProxy.servicePassword.encodeSensitiveText({
              text: finalPassword,
            });
          updatedPassword =
            await backgroundApiProxy.servicePassword.updatePassword(
              oldEncodedPassword,
              encodeNewPassword,
              mode,
            );
        } finally {
          if (platformEnv.isNative) {
            try {
              await backgroundApiProxy.serviceApp.hideDialogLoading();
            } catch {
              // Native fallback: closing loading must not mask the update result.
              appEventBus.emit(EAppEventBusNames.HideDialogLoading, undefined);
            }
          }
        }
        onUpdateRes(updatedPassword);
        // Save new password to secure storage for biometric unlock on extension.
        // Clear skipPrfCache to avoid an unexpected WebAuthn prompt if this
        // dialog was opened within a promptPasswordVerify flow.
        if (platformEnv.isExtension && isBiologyAuthSwitchOn) {
          try {
            await backgroundApiProxy.servicePassword.setSkipPrfCache(false);
            const prfCredentialId =
              await biologyAuthUtils.savePasswordForPasskey(updatedPassword, {
                repairBrokenState: true,
              });
            if (prfCredentialId && prfCredentialId !== webAuthCredentialId) {
              setPasswordPersist((v) => ({
                ...v,
                webAuthCredentialId: prfCredentialId,
              }));
            }
          } catch (e) {
            console.error('Failed to save new password to secure storage:', e);
          }
        }
        Toast.success({
          title: intl.formatMessage({ id: ETranslations.auth_passcode_set }),
        });
      } catch (e) {
        console.error(e);
        if (!getLocalSecretEnvelopeCredentialIssue(e)) {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.auth_new_passcode_same_as_old,
            }),
          });
        }
      } finally {
        closeGuard?.finish();
        updatingRef.current = false;
        setLoading(false);
      }
    },
    [
      oldEncodedPassword,
      closeGuard,
      onUpdateRes,
      intl,
      isBiologyAuthSwitchOn,
      setPasswordPersist,
      webAuthCredentialId,
    ],
  );
  return (
    <PasswordSetup
      loading={loading}
      lockInputWhileLoading={platformEnv.isNativeIOS}
      passwordMode={passwordMode}
      onSetupPassword={onUpdatePassword}
      confirmBtnText={intl.formatMessage({ id: ETranslations.global_confirm })}
    />
  );
};

export default PasswordUpdateContainer;
