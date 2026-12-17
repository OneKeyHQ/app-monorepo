import { AuthenticationType } from 'expo-local-authentication';

import type { IKeyOfIcons } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { biologyAuthUtils } from '@onekeyhq/kit-bg/src/services/ServicePassword/biologyAuthUtils';
import {
  useAppIsLockedAtom,
  usePasswordPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

// The confirm button names what asks after the tap (S4.1): the device, for a hardware wallet; the face, finger or
// passkey, when a software wallet's password isn't remembered and the app asks for it that way. Nothing when nothing
// asks, and nothing for the password itself: a lock would read as "locked".
export function useConfirmGlyph({
  accountId,
  isEnabled,
}: {
  accountId: string;
  isEnabled: boolean;
}): IKeyOfIcons | undefined {
  const isHardware =
    accountUtils.isHwAccount({ accountId }) ||
    accountUtils.isQrAccount({ accountId });
  const isSoftware =
    accountUtils.isHdAccount({ accountId }) ||
    accountUtils.isImportedAccount({ accountId });
  const [{ isBiologyAuthSwitchOn, protectCreateTransaction }] =
    useSettingsPersistAtom();
  const [{ webAuthCredentialId }] = usePasswordPersistAtom();
  // Unlocking remembers the password again.
  const [isLocked] = useAppIsLockedAtom();
  const { result: biometricGlyph } = usePromiseResult<IKeyOfIcons | undefined>(
    async () => {
      if (!isEnabled || !isSoftware || !isBiologyAuthSwitchOn || isLocked) {
        return undefined;
      }
      const isRemembered =
        !protectCreateTransaction &&
        (await backgroundApiProxy.servicePassword.hasCachedPassword());
      if (isRemembered) {
        return undefined;
      }
      // The browser's passkey stands in for the face or finger where there is no such sensor (as the password prompt).
      if (!platformEnv.isNative && webAuthCredentialId) {
        return platformEnv.isExtension ? 'PassKeySolid' : 'TouchIdOutline';
      }
      if (!(await biologyAuthUtils.isSupportBiologyAuth())) {
        return undefined;
      }
      if (platformEnv.isDesktopWin) {
        return 'WindowsHelloOutline';
      }
      if (platformEnv.isNative) {
        const authTypes = await biologyAuthUtils.getBiologyAuthType();
        if (
          authTypes.includes(AuthenticationType.FACIAL_RECOGNITION) ||
          authTypes.includes(AuthenticationType.IRIS)
        ) {
          return 'FaceIdOutline';
        }
      }
      return 'TouchIdOutline';
    },
    [
      isBiologyAuthSwitchOn,
      isEnabled,
      isLocked,
      isSoftware,
      protectCreateTransaction,
      webAuthCredentialId,
    ],
    { initResult: undefined, revalidateOnFocus: true },
  );
  if (!isEnabled) {
    return undefined;
  }
  return isHardware ? 'OnekeyDeviceCustom' : biometricGlyph;
}
