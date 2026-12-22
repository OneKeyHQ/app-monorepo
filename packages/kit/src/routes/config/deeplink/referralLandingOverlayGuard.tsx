import { CommonActions } from '@react-navigation/native';
import { isEqual } from 'lodash';

import {
  Dialog,
  Toast,
  closeAllDialogInstances,
  getDialogInstances,
  getFormInstances,
  rootNavigationRef,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

const REFERRAL_BIND_BLOCKED_TOAST_DURATION = 60 * 60 * 1000;
// While the toast waits, overlays closed by the user (not through its action)
// are noticed on this interval. Dialogs have no close event to listen to.
const REFERRAL_OVERLAY_WATCH_INTERVAL = 300;
// Overlays must stay closed for this many checks in a row, so a modal that is
// being replaced by another one does not let the binding through.
const REFERRAL_OVERLAY_CLOSED_CHECKS = 2;
const REFERRAL_BLOCKING_ROOT_ROUTE_NAMES = new Set<string>([
  ERootRoutes.Modal,
  ERootRoutes.iOSFullScreen,
  // A confirmation's own sheet on a phone: closing it answers the request.
  ERootRoutes.ConfirmSheet,
  ERootRoutes.WalletConnectApproval,
  ERootRoutes.FullScreenPush,
  ERootRoutes.WebView,
  ERootRoutes.Onboarding,
  ERootRoutes.PermissionWebDevice,
]);

let referralBlockingToast: ReturnType<typeof Toast.message> | undefined;
let referralBlockingToastToken = 0;

type IReferralBlockingRootRouteSnapshot = {
  fallbackId: string;
  key?: string;
};

export type IReferralBlockingOverlayContinueParams = {
  shouldContinue: () => boolean;
};

function isReferralBlockingRootRouteName(routeName?: string) {
  return !!routeName && REFERRAL_BLOCKING_ROOT_ROUTE_NAMES.has(routeName);
}

function isReferralBlockingRootOverlayOpen() {
  const rootState = rootNavigationRef.current?.getRootState();
  if (!rootState) {
    return false;
  }

  const hasMainRoute = rootState.routes.some(
    (route) => route.name === ERootRoutes.Main,
  );
  const currentRoute = rootState.routes[rootState.index ?? 0];

  return hasMainRoute && isReferralBlockingRootRouteName(currentRoute?.name);
}

function getReferralBlockingRootRouteSnapshots() {
  const rootState = rootNavigationRef.current?.getRootState();
  if (!rootState) {
    return [];
  }

  const hasMainRoute = rootState.routes.some(
    (route) => route.name === ERootRoutes.Main,
  );
  if (!hasMainRoute) {
    return [];
  }

  return rootState.routes.flatMap((route, index) => {
    if (!isReferralBlockingRootRouteName(route.name)) {
      return [];
    }
    return [
      {
        fallbackId: `${index}:${route.name}`,
        key: route.key,
      },
    ];
  });
}

function hasOpenDialogInstance() {
  return getDialogInstances().some((instance) => instance.isExist());
}

function hasDirtyFormInstance() {
  const formInstances = getFormInstances();
  const formInstance = formInstances[formInstances.length - 1];
  return (
    !!formInstance &&
    !isEqual(formInstance.formState.defaultValues, formInstance.getValues())
  );
}

export function hasReferralBlockingOverlayOpen() {
  return isReferralBlockingRootOverlayOpen() || hasOpenDialogInstance();
}

function resetReferralBlockingRootOverlays(
  snapshots: IReferralBlockingRootRouteSnapshot[],
) {
  if (!snapshots.length) {
    return;
  }
  const rootState = rootNavigationRef.current?.getRootState();
  if (!rootState) {
    return;
  }

  const snapshotKeys = new Set(
    snapshots.map((snapshot) => snapshot.key).filter(Boolean),
  );
  const snapshotFallbackIds = new Set(
    snapshots.map((snapshot) => snapshot.fallbackId),
  );
  const routes = rootState.routes.filter((route, index) => {
    if (!isReferralBlockingRootRouteName(route.name)) {
      return true;
    }
    if (route.key && snapshotKeys.has(route.key)) {
      return false;
    }
    if (!route.key && snapshotFallbackIds.has(`${index}:${route.name}`)) {
      return false;
    }
    return true;
  });
  if (routes.length === rootState.routes.length || routes.length === 0) {
    return;
  }

  rootNavigationRef.current?.dispatch(
    CommonActions.reset({
      ...rootState,
      routes,
      index: routes.length - 1,
    }),
  );
}

function confirmCloseDirtyFormIfNeeded() {
  if (!hasDirtyFormInstance()) {
    return Promise.resolve(true);
  }

  return new Promise<boolean>((resolve) => {
    let isSettled = false;
    const resolveOnce = (result: boolean) => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      resolve(result);
    };

    Dialog.show({
      // eslint-disable-next-line onekey/no-app-locale-main-thread -- deep-link overlay guard can run outside React render.
      title: appLocale.intl.formatMessage({
        id: ETranslations.global_close,
      }),
      // eslint-disable-next-line onekey/no-app-locale-main-thread -- deep-link overlay guard can run outside React render.
      description: appLocale.intl.formatMessage({
        id: ETranslations.global_close_confirm_description,
      }),
      showCancelButton: true,
      showFooter: true,
      showConfirmButton: true,
      onCancel: () => {
        resolveOnce(false);
      },
      onConfirm: () => {
        resolveOnce(true);
      },
      onClose: (extra) => {
        if (extra?.flag !== 'confirm') {
          resolveOnce(false);
        }
      },
    });
  });
}

async function closeReferralBlockingOverlays({
  shouldContinue,
}: {
  shouldContinue: () => boolean;
}) {
  const rootRouteSnapshots = getReferralBlockingRootRouteSnapshots();
  if (!(await confirmCloseDirtyFormIfNeeded()) || !shouldContinue()) {
    return false;
  }
  await closeAllDialogInstances();
  if (!shouldContinue()) {
    return false;
  }
  resetReferralBlockingRootOverlays(rootRouteSnapshots);
  await timerUtils.wait(100);
  return shouldContinue() && !hasReferralBlockingOverlayOpen();
}

export function showReferralBlockingOverlayToast({
  onContinue,
  shouldContinue,
  onComplete,
  onFailure,
}: {
  shouldContinue?: () => boolean;
  onComplete?: () => void;
  onFailure?: (error: unknown) => void;
  onContinue: (
    params: IReferralBlockingOverlayContinueParams,
  ) => void | Promise<void>;
}) {
  referralBlockingToastToken += 1;
  const currentToken = referralBlockingToastToken;

  if (!hasReferralBlockingOverlayOpen()) {
    void referralBlockingToast?.close();
    referralBlockingToast = undefined;
    return false;
  }

  void referralBlockingToast?.close();
  let isHandlingContinue = false;
  let overlayWatchTimer: ReturnType<typeof setInterval> | undefined;
  const currentToastRef: {
    current?: ReturnType<typeof Toast.message>;
  } = {};
  const closeCurrentToast = () => {
    void currentToastRef.current?.close();
  };
  const stopOverlayWatch = () => {
    if (overlayWatchTimer !== undefined) {
      clearInterval(overlayWatchTimer);
      overlayWatchTimer = undefined;
    }
  };
  const canContinue = () =>
    currentToken === referralBlockingToastToken && (shouldContinue?.() ?? true);
  // `closeOverlays`: the toast action closes what is still open first; when
  // the user already closed everything, the binding goes straight on.
  const continueBinding = ({ closeOverlays }: { closeOverlays: boolean }) => {
    if (isHandlingContinue) {
      return;
    }
    stopOverlayWatch();
    if (!canContinue()) {
      closeCurrentToast();
      return;
    }
    isHandlingContinue = true;
    closeCurrentToast();
    void (async () => {
      try {
        const isReady = closeOverlays
          ? await closeReferralBlockingOverlays({
              shouldContinue: canContinue,
            })
          : canContinue() && !hasReferralBlockingOverlayOpen();
        if (isReady) {
          await onContinue({ shouldContinue: canContinue });
        }
        onComplete?.();
      } catch (error) {
        onFailure?.(error);
        defaultLogger.app.error.log('Failed to continue referral binding');
      } finally {
        isHandlingContinue = false;
      }
    })();
  };

  currentToastRef.current = Toast.message({
    duration: REFERRAL_BIND_BLOCKED_TOAST_DURATION,
    // eslint-disable-next-line onekey/no-app-locale-main-thread -- deep-link overlay guard can run outside React render.
    title: appLocale.intl.formatMessage({
      id: ETranslations.referral_close_current_popup_title,
    }),
    // eslint-disable-next-line onekey/no-app-locale-main-thread -- deep-link overlay guard can run outside React render.
    message: appLocale.intl.formatMessage({
      id: ETranslations.referral_close_current_popup_desc,
    }),
    onClose: () => {
      // Dismissed, replaced by a newer referral, or closed to continue.
      stopOverlayWatch();
      if (!isHandlingContinue) onComplete?.();
      if (
        currentToken === referralBlockingToastToken &&
        referralBlockingToast === currentToastRef.current
      ) {
        referralBlockingToast = undefined;
      }
    },
    // On tablets too: the toast stays up for an hour, and short of closing
    // every overlay by hand this action is the way on to the binding.
    actions: {
      testID: 'referral-bind-close-current-window-toast-btn',
      variant: 'primary',
      // eslint-disable-next-line onekey/no-app-locale-main-thread -- deep-link overlay guard can run outside React render.
      label: appLocale.intl.formatMessage({
        id: ETranslations.explore_close_all,
      }),
      onPress: () => {
        continueBinding({ closeOverlays: true });
      },
    },
  });
  referralBlockingToast = currentToastRef.current;

  // OK-68819: closing the overlays by hand also lets the binding go on.
  let closedChecks = 0;
  overlayWatchTimer = setInterval(() => {
    if (!canContinue()) {
      stopOverlayWatch();
      closeCurrentToast();
      return;
    }
    closedChecks = hasReferralBlockingOverlayOpen() ? 0 : closedChecks + 1;
    if (closedChecks >= REFERRAL_OVERLAY_CLOSED_CHECKS) {
      continueBinding({ closeOverlays: false });
    }
  }, REFERRAL_OVERLAY_WATCH_INTERVAL);

  return true;
}
