import { useEffect } from 'react';

import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import launchOptionsManager from '@onekeyhq/shared/src/modules/LaunchOptionsManager';
import { notifyIntercomOpenFailed } from '@onekeyhq/shared/src/modules3rdParty/intercom/openFailure';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { onVisibilityStateChange } from '@onekeyhq/shared/src/utils/appVisibility';
import notificationsUtils, {
  type INavigateToNotificationDetailParams,
  normalizeNotificationMode,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  ENotificationPushMessageMode,
  type INotificationPushMessageInfo,
  type IPendingNotificationClick,
} from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { isVersionCompatible } from '../../../hooks/useVersionCompatible';
import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { isForceUpdateUiActive } from '../../../views/AppUpdate/hooks/forceUpdateSurfaces';
import { openIntercomFromNotification } from '../../../views/Intercom/client';
import { ColdStartByNotification } from '../ColdStartByNotification';

const RETRY_DELAYS_MS = [0, 250, 1000, 3000];

async function retryNotificationDelivery(
  source: 'launch' | 'foreground',
  deliver: () => Promise<void>,
  isActive: () => boolean = () => true,
) {
  for (const delay of RETRY_DELAYS_MS) {
    if (delay) {
      await timerUtils.wait(delay);
    }
    if (!isActive()) {
      return false;
    }
    try {
      await deliver();
      return true;
    } catch {
      defaultLogger.notification.common.notificationClicked(
        source,
        delay === RETRY_DELAYS_MS.at(-1) ? 'retryExhausted' : 'retry',
      );
    }
  }
  return false;
}

async function readLaunchNotification() {
  const { launchNotification, localLaunchNotification } =
    ColdStartByNotification;
  if (launchNotification) {
    const options = launchNotification;
    const notificationId =
      options.params?.msgId ||
      options.msgId ||
      options._j_msgid?.toString() ||
      '';
    const message: INotificationPushMessageInfo = {
      pushSource: 'jpush',
      title: options.aps?.alert?.title || '',
      content: options.aps?.alert?.body || '',
      badge: options.aps?.badge?.toString() || '',
      extras: { ...options, msgId: notificationId },
    };
    return { notificationId, message };
  }

  const launchOptions = localLaunchNotification
    ? undefined
    : await launchOptionsManager.getLaunchOptions();
  const message =
    localLaunchNotification ??
    launchOptions?.localNotification?.userInfo ??
    launchOptions?.remoteNotification?.userInfo;
  if (message) {
    return {
      message,
      notificationId:
        message.extras?.params?.msgId ||
        message.extras?.msgId ||
        localLaunchNotification?.notificationId ||
        '',
    };
  }
}

function navigateNotificationClick({
  message,
  notificationId,
  isForegroundDelivery,
  recordClick,
  openSupportConversation,
}: {
  message: INotificationPushMessageInfo | undefined;
  notificationId: string;
  isForegroundDelivery?: boolean;
  recordClick?: boolean;
  openSupportConversation?: INavigateToNotificationDetailParams['openSupportConversation'];
}) {
  return notificationsUtils.navigateToNotificationDetail({
    message,
    isFromNotificationClick: true,
    notificationId,
    notificationAccountId: message?.extras?.params?.accountId,
    mode: message?.extras?.mode,
    payload: message?.extras?.payload,
    isForegroundDelivery,
    ...(recordClick === undefined ? {} : { recordClick }),
    openSupportConversation,
  });
}

function canOpenNotification(
  message: INotificationPushMessageInfo | undefined,
  source: 'launch' | 'foreground',
) {
  if (travelModeManager.isMaskingDataSync()) return false;

  const version = message?.extras?.miniBundlerVersion;
  try {
    if (isVersionCompatible(version)) return true;
  } catch {
    // The version comes from a push payload and can be malformed.
    defaultLogger.notification.common.notificationClicked(
      source,
      'versionCheckFailed',
    );
    return false;
  }
  if (!isForceUpdateUiActive()) {
    appEventBus.emit(EAppEventBusNames.ShowFallbackUpdateDialog, { version });
  }
  return false;
}

function startLaunchNotification() {
  ColdStartByNotification.initialNotificationTask ??= retryNotificationDelivery(
    'launch',
    async () => {
      if (travelModeManager.isMaskingDataSync()) {
        return;
      }
      const launch = await readLaunchNotification();
      if (!launch || travelModeManager.isMaskingDataSync()) {
        return;
      }
      const { message, notificationId } = launch;
      // iOS checks the version and waits for unlock at delivery, so a provider
      // replay and the launch option go through the same guards.
      if (!notificationId || !platformEnv.isNativeIOS) {
        if (!canOpenNotification(message, 'launch')) {
          return;
        }
        await whenAppUnlocked();
        if (travelModeManager.isMaskingDataSync()) {
          return;
        }
      }
      if (notificationId) {
        await backgroundApiProxy.serviceNotification.handleColdStartByNotification(
          {
            notificationId,
            params: {
              notificationId,
              title: message.title || '',
              description: message.content || '',
              icon: message.extras?.image,
              remotePushMessageInfo: message,
            },
          },
        );
        if (platformEnv.isNativeIOS) {
          requestForegroundDrain();
        }
      } else if (!isForceUpdateUiActive()) {
        await navigateNotificationClick(launch);
      }
    },
  ).then((done) => {
    if (done) {
      ColdStartByNotification.launchNotification = null;
      ColdStartByNotification.localLaunchNotification = null;
    } else {
      ColdStartByNotification.initialNotificationTask = undefined;
    }
    return done;
  });
  return ColdStartByNotification.initialNotificationTask;
}

type IForegroundRegistration = {
  signal: AbortSignal;
};
let foregroundRegistration: IForegroundRegistration | undefined;
let foregroundDrain: Promise<void> | undefined;
let foregroundWakePending = false;
type IForegroundResult = {
  handled: boolean;
  failed?: true;
  blockedByForceUpdate?: true;
};
type IForegroundClickState = {
  deliveryId: string;
  tracked: boolean;
  result?: IForegroundResult;
};

// A lost confirmation response may leave the same delivery at the head of
// BG's queue. Keep its analytics and UI result across container remounts.
let foregroundClickState: IForegroundClickState | undefined;

async function applyForegroundClick(
  click: IPendingNotificationClick,
  state: IForegroundClickState,
  registration: IForegroundRegistration,
  isActive: () => boolean,
): Promise<IForegroundResult | undefined> {
  const { message } = click;
  let handled: boolean | undefined;
  let blockedByForceUpdate = false;
  const canPresent = () => {
    blockedByForceUpdate ||= isForceUpdateUiActive();
    return !blockedByForceUpdate;
  };
  let supportOpenFailure: { autoToast: boolean } | undefined;
  const completed = await retryNotificationDelivery(
    'foreground',
    async () => {
      if (!canPresent() || !canOpenNotification(message, 'foreground')) {
        handled = false;
        return;
      }
      await whenAppUnlocked(registration.signal);
      if (isActive()) {
        if (!canPresent()) {
          handled = false;
          return;
        }
        const recordClick = !state.tracked;
        state.tracked = true;
        handled = await navigateNotificationClick({
          ...click,
          isForegroundDelivery: true,
          recordClick,
          openSupportConversation: async (conversationId) => {
            try {
              return await openIntercomFromNotification(
                conversationId,
                canPresent,
              );
            } catch (error) {
              // Keep toast deduplication without retaining the original error for logging.
              supportOpenFailure = {
                autoToast:
                  supportOpenFailure?.autoToast ||
                  Boolean((error as IOneKeyError | undefined)?.autoToast),
              };
              throw error;
            }
          },
        });
        if (!handled) canPresent();
      }
    },
    isActive,
  );
  if (handled === undefined && !isActive()) {
    return undefined;
  }
  if (blockedByForceUpdate) {
    return { handled: false, blockedByForceUpdate: true };
  }
  if (completed) {
    return { handled: handled === true };
  }
  if (supportOpenFailure) {
    notifyIntercomOpenFailed({
      message: 'Support notification could not be opened',
      autoToast: supportOpenFailure.autoToast,
    });
  } else if (
    normalizeNotificationMode(message?.extras?.mode) ===
    ENotificationPushMessageMode.page
  ) {
    appEventBus.emit(EAppEventBusNames.ShowFallbackUpdateDialog, {
      version: null,
    });
  }
  return { handled: false, failed: true };
}

async function drainForegroundClicks(registration: IForegroundRegistration) {
  const service = backgroundApiProxy.serviceNotification;
  const isActive = () =>
    foregroundRegistration === registration &&
    !travelModeManager.isMaskingDataSync();
  while (isActive()) {
    const click: IPendingNotificationClick | undefined =
      await service.getPendingNotificationClick();
    if (!click || !isActive()) {
      return;
    }

    const { deliveryId } = click;
    if (foregroundClickState?.deliveryId !== deliveryId) {
      foregroundClickState = { deliveryId, tracked: false };
    }
    const state = foregroundClickState;
    state.result ??= await applyForegroundClick(
      click,
      state,
      registration,
      isActive,
    );
    if (!state.result || travelModeManager.isMaskingDataSync()) {
      return;
    }
    await service.confirmNotificationClick({ deliveryId, ...state.result });
  }
}

function requestForegroundDrain() {
  foregroundWakePending = true;
  startForegroundDrain();
}

function startForegroundDrain() {
  const registration = foregroundRegistration;
  if (
    !registration ||
    foregroundDrain ||
    !foregroundWakePending ||
    travelModeManager.isMaskingDataSync()
  ) {
    return;
  }
  foregroundWakePending = false;
  foregroundDrain = retryNotificationDelivery(
    'foreground',
    () => drainForegroundClicks(registration),
    () =>
      foregroundRegistration === registration &&
      !travelModeManager.isMaskingDataSync(),
  )
    .then(() => undefined)
    .finally(() => {
      foregroundDrain = undefined;
      startForegroundDrain();
    });
}

export const useInitialNotification = () => {
  useEffect(() => {
    const unlockWait = new AbortController();
    const registration = { signal: unlockWait.signal };
    const useForegroundDelivery = platformEnv.isNativeIOS;
    const unsubscribeVisibility = useForegroundDelivery
      ? onVisibilityStateChange((visible) => {
          if (visible && foregroundRegistration === registration) {
            if (!travelModeManager.isMaskingDataSync()) {
              void startLaunchNotification();
            }
            requestForegroundDrain();
          }
        })
      : undefined;
    if (useForegroundDelivery) {
      // BG wakes signal queued work and can come from the launch submission itself.
      appEventBus.on(
        EAppEventBusNames.PendingNotificationClick,
        requestForegroundDrain,
      );
    }
    const timer = setTimeout(() => {
      void startLaunchNotification();
      if (useForegroundDelivery) {
        foregroundRegistration = registration;
        requestForegroundDrain();
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      unsubscribeVisibility?.();
      if (useForegroundDelivery) {
        appEventBus.off(
          EAppEventBusNames.PendingNotificationClick,
          requestForegroundDrain,
        );
      }
      if (foregroundRegistration === registration) {
        foregroundRegistration = undefined;
      }
      unlockWait.abort();
    };
  }, []);
};
