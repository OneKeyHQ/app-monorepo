import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import { EModalSettingRoutes } from '@onekeyhq/shared/src/routes/setting';
import {
  hasNotificationToggleSettings,
  isNotificationCategorySettings,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  ENotificationPermission,
  ENotificationPermissionRecoverySource,
  type INotificationPermissionDetail,
  type INotificationPushSettingsPatch,
} from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';

import type { IAppNavigation } from '../hooks/useAppNavigation';

export type IOsNotificationPermissionAction =
  | 'none'
  | 'request'
  | 'openSettings';

// Native iOS and Android show the system prompt while status is still
// undetermined (iOS notDetermined; Android DENIED + canAskAgain, mapped to
// default). After a terminal deny, the prompt never returns and Settings is
// the only recovery path. Non-native platforms keep Test / existing flows.
export function resolveOsNotificationPermissionAction({
  permission,
  isNative,
}: {
  permission: INotificationPermissionDetail | undefined;
  isNative: boolean;
}): IOsNotificationPermissionAction {
  if (!isNative) {
    return 'none';
  }
  if (!permission?.isSupported) {
    return 'none';
  }
  if (permission.permission === ENotificationPermission.granted) {
    return 'none';
  }
  if (permission.permission === ENotificationPermission.denied) {
    return 'openSettings';
  }
  return 'request';
}

// Native first paint has `permission === undefined`. Treating that as `'none'`
// flashes Test before Enable / Go to Settings. Stay pending until the read
// finishes (`isLoading === false`) or a payload arrives. Non-native platforms
// keep Test and skip this state machine.
export function isOsNotificationPermissionPending({
  permission,
  isLoading,
  isNative,
}: {
  permission: INotificationPermissionDetail | undefined;
  isLoading: boolean | undefined;
  isNative: boolean;
}): boolean {
  if (!isNative) {
    return false;
  }
  return permission === undefined && isLoading !== false;
}

export async function getOsNotificationPermissionSafe(): Promise<
  INotificationPermissionDetail | undefined
> {
  if (!platformEnv.isNative) {
    return undefined;
  }
  try {
    return await backgroundApiProxy.serviceNotification.getPermissionWithoutLog();
  } catch {
    // Native/provider permission reads can throw when the module is unavailable.
    return undefined;
  }
}

function currentOsPermissionAction(
  permission: INotificationPermissionDetail | undefined,
): IOsNotificationPermissionAction {
  return resolveOsNotificationPermissionAction({
    permission,
    isNative: !!platformEnv.isNative,
  });
}

// Do not reuse enableNotificationPermissions() here: after a fresh deny it
// immediately opens Settings. Undetermined should only request permission.
export async function recoverOsNotificationPermission(
  knownPermission?: INotificationPermissionDetail,
): Promise<INotificationPermissionDetail | undefined> {
  const permission =
    knownPermission ?? (await getOsNotificationPermissionSafe());
  const action = currentOsPermissionAction(permission);
  if (action === 'none') {
    return permission;
  }
  try {
    let nextPermission: INotificationPermissionDetail | undefined;
    if (action === 'request') {
      nextPermission =
        await backgroundApiProxy.serviceNotification.requestPermission();
    } else {
      await backgroundApiProxy.serviceNotification.openPermissionSettings();
      nextPermission = await getOsNotificationPermissionSafe();
    }
    if (nextPermission?.permission === ENotificationPermission.granted) {
      try {
        await backgroundApiProxy.serviceNotification.checkNotificationPermissionRecovery(
          {
            ignoreCooldown: true,
            source: ENotificationPermissionRecoverySource.settings,
          },
        );
      } catch {
        // Registration check is best-effort; keep the granted OS result.
      }
    }
    return nextPermission;
  } catch {
    // requestPermission / openPermissionSettings can throw from the native module.
    return permission;
  }
}

export async function canSendOsNotificationTest(): Promise<boolean> {
  const permission = await getOsNotificationPermissionSafe();
  if (currentOsPermissionAction(permission) === 'none') {
    return true;
  }
  const recovered = await recoverOsNotificationPermission(permission);
  return recovered?.permission === ENotificationPermission.granted;
}

// The category switch a feature's pushes depend on, on a switchesVersion 2+
// server (an older one has no per-feature switch to check).
export type INotificationFeatureCategory = Exclude<
  keyof INotificationPushSettingsPatch,
  'pushEnabled'
>;

// Notifications are considered "fully enabled" only when the OneKey master
// switch (pushEnabled) is on AND the system permission is granted. Either one
// missing means the user could silently miss feature push alerts.
export async function isNotificationFullyEnabled({
  category,
}: {
  category?: INotificationFeatureCategory;
} = {}): Promise<boolean> {
  // Web dapp mode has no push capability; mirror NotificationEnableAlert and skip.
  if (platformEnv.isWebDappMode) {
    return true;
  }
  const serverSettings =
    await backgroundApiProxy.serviceNotification.fetchServerNotificationSettingsWithCache();
  if (!serverSettings?.pushEnabled) {
    return false;
  }
  if (
    category &&
    isNotificationCategorySettings(serverSettings) &&
    serverSettings[category] === false
  ) {
    return false;
  }
  // The desktop provider cannot resolve the real OS permission (neither the
  // main nor the render process reports it reliably, so it hardcodes
  // `default`; see NotificationProvider.desktop.ts). Gating on it there would
  // keep this check false forever, so the master switch alone decides on
  // desktop; other platforms report a real value and keep the gate.
  if (platformEnv.isDesktop) {
    return true;
  }
  const permission =
    await backgroundApiProxy.serviceNotification.getPermission();
  if (
    permission.isSupported &&
    permission.permission !== ENotificationPermission.granted
  ) {
    return false;
  }
  return true;
}

// Best-effort notification enablement shared by feature reminders (KYT dialog,
// export history banner). A failure here must not surface as an unhandled
// rejection or interrupt the caller's feature flow.
export async function enableNotificationsBestEffort({
  navigation,
  category,
  stayOnCurrentPage = false,
  shouldContinue = () => true,
}: {
  navigation: IAppNavigation;
  // Also turned on, so the feature's pushes are not left disabled.
  category?: INotificationFeatureCategory;
  stayOnCurrentPage?: boolean;
  shouldContinue?: () => boolean;
}): Promise<void> {
  try {
    // 1) Turn on the OneKey notification master switch if it is off.
    const serverSettings =
      await backgroundApiProxy.serviceNotification.fetchServerNotificationSettingsWithCache();
    if (!shouldContinue()) {
      return;
    }
    if (isNotificationCategorySettings(serverSettings)) {
      // A switchesVersion 2+ server takes a partial write and starts an
      // empty config with every category on, so only the switches that are
      // off are sent, even before the client is registered.
      const patch: INotificationPushSettingsPatch = {};
      if (!serverSettings.pushEnabled) {
        patch.pushEnabled = true;
      }
      if (category && serverSettings[category] === false) {
        patch[category] = true;
      }
      if (Object.keys(patch).length > 0) {
        await backgroundApiProxy.serviceNotification.patchServerNotificationSettings(
          patch,
        );
      }
    } else {
      // An older server replaces the entire config object on
      // `/notification/v1/config/update`, so we may only merge-submit when
      // we already hold a complete server settings object. When it is
      // missing or empty (new user / empty server config), spreading it
      // would POST a bare `{ pushEnabled: true }` and silently wipe other
      // notification defaults (account activity, price alerts, etc.). In
      // that case mirror NotificationEnableAlert and route to the
      // notification SETTINGS page: it owns the master-switch semantics for
      // an empty config and chains into the OS-permission guide on its own,
      // whereas the guide page alone only requests the OS permission and
      // never enables the server-side pushEnabled switch.
      // An unregistered client still gets `maxAccount`, so look for switches.
      if (!hasNotificationToggleSettings(serverSettings)) {
        if (stayOnCurrentPage) {
          // A gift remains claimed even when notification setup must be
          // deferred.
          return;
        }
        await timerUtils.wait(300);
        navigation.pushModal(EModalRoutes.SettingModal, {
          screen: EModalSettingRoutes.SettingNotifications,
        });
        return;
      }
      if (!serverSettings.pushEnabled) {
        await backgroundApiProxy.serviceNotification.updateServerNotificationSettings(
          {
            ...serverSettings,
            pushEnabled: true,
          },
        );
      }
    }
    if (!shouldContinue()) {
      return;
    }
    // 2) If the system permission is still missing, route to the existing
    // notification permission guide page. Desktop cannot resolve the real OS
    // permission (see isNotificationFullyEnabled above), so the gate would
    // stay open forever and push the guide on every enable; the master
    // switch alone decides there. Wait for any in-progress dismiss
    // animation before pushing the modal, matching the NotificationsSettings
    // flow.
    if (platformEnv.isDesktop) {
      return;
    }
    const permission =
      await backgroundApiProxy.serviceNotification.getPermission();
    if (
      shouldContinue() &&
      permission.isSupported &&
      permission.permission !== ENotificationPermission.granted
    ) {
      if (stayOnCurrentPage) {
        // Do not send gift recipients to Settings after a denied OS request.
        // The success page remains visible and KYT stays enabled.
        await backgroundApiProxy.serviceNotification.requestPermission();
        return;
      }
      await timerUtils.wait(300);
      navigation.pushModal(EModalRoutes.NotificationsModal, {
        screen: EModalNotificationsRoutes.NotificationIntroduction,
      });
    }
  } catch {
    // Best-effort notification enablement; swallow failures.
  }
}
