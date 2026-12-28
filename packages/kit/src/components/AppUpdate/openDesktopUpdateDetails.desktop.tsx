import { Suspense, lazy, useEffect } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';

import { Dialog, Spinner, Toast } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import {
  appIsLocked,
  useAppIsLockedAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import { registerDesktopUpdateDialogEscape } from './desktopUpdateDialogEscape.desktop';
import {
  hasBlockingUpdateOverlay,
  tryOpenUpdateDetails,
} from './updateDetailsHost';
import { useAppUpdateInfo } from './useAppUpdate';

import type { IOpenDesktopUpdateDetailsOptions } from './openDesktopUpdateDetails';

export type { IOpenDesktopUpdateDetailsOptions };

const OVERLAY_EXIT_WAIT_MS = 160;

const LazyDetails = lazy(async () => {
  const { UpdateCapsule } =
    await import('../TabPageHeader/components/UpdateCapsule.desktop');
  return { default: UpdateCapsule };
});

function UpdateMenuDetails({ close }: { close: () => Promise<void> }) {
  const { data, onViewReleaseInfo, onUpdateActionWithInfo } =
    useAppUpdateInfo();
  const [isLocked] = useAppIsLockedAtom();
  const shouldClose =
    isLocked ||
    data.status === EAppUpdateStatus.done ||
    data.updateStrategy === EUpdateStrategy.force;
  useEffect(() => {
    if (shouldClose) void close();
  }, [close, shouldClose]);
  if (shouldClose) return null;
  return (
    <Suspense fallback={<Spinner />}>
      <LazyDetails
        data={data}
        showUpdate
        detailsOnly
        onManualInstall={() => {
          void close()
            .then(async () => {
              const live =
                await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
              if (
                live.status !== EAppUpdateStatus.manualInstall ||
                updateIntent(live) !== updateIntent(data) ||
                (await appIsLocked.get()) ||
                hasBlockingUpdateOverlay(true)
              )
                return;
              await onUpdateActionWithInfo(live);
            })
            .catch(() =>
              defaultLogger.update.app.log(
                'desktopUpdateDetails manual-install-failed',
              ),
            );
        }}
        onWhatsNew={() => {
          void close().then(onViewReleaseInfo);
        }}
      />
    </Suspense>
  );
}

let activeDialog: { close: () => Promise<void> } | undefined;
let opening = false;

function waitForBlockingOverlayToClear(): Promise<boolean> {
  if (!hasBlockingUpdateOverlay(false)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (cleared: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      unsubscribe?.();
      resolve(cleared);
    };
    timer = setTimeout(() => finish(false), OVERLAY_EXIT_WAIT_MS);
    if (typeof overlayStore.subscribe === 'function') {
      unsubscribe = overlayStore.subscribe(() => {
        if (!hasBlockingUpdateOverlay(false)) {
          finish(true);
        }
      });
    }
  });
}

export function isDesktopUpdateDetailsOpen(): boolean {
  return Boolean(activeDialog || opening);
}

export async function closeDesktopUpdateDetails(): Promise<void> {
  await activeDialog?.close();
}

export async function openDesktopUpdateDetails(
  target: IAppUpdateInfo,
  options: IOpenDesktopUpdateDetailsOptions,
): Promise<boolean> {
  const log = (result: string) => {
    defaultLogger.update.app.log(
      `desktopUpdateDetails source=${options.source ?? 'unknown'} status=${target.status} result=${result}`,
    );
  };
  if (isDesktopUpdateDetailsOpen() || options.isLocked) {
    log(options.isLocked ? 'locked' : 'already-open');
    return false;
  }

  opening = true;
  let stage = 'lock-check';
  const previousFocus =
    typeof document === 'undefined' ? null : document.activeElement;
  const offerToHost = () => {
    stage = 'host';
    return tryOpenUpdateDetails(target, !options.onlyIfHostUnavailable);
  };
  const blocked = () => {
    stage = 'overlay';
    if (!hasBlockingUpdateOverlay(true)) return false;
    log('protected-overlay');
    Toast.message({
      title: options.formatMessage({
        id: ETranslations.app_update_finish_first__msg,
      }),
    });
    return true;
  };
  try {
    if (await appIsLocked.get()) {
      log('locked');
      return false;
    }
    if (options.canPresent && !(await options.canPresent())) return false;
    if (blocked()) return false;
    if (offerToHost()) {
      log(options.onlyIfHostUnavailable ? 'host-available' : 'host-opened');
      return true;
    }
    if (options.waitForOverlayExit && hasBlockingUpdateOverlay(false)) {
      stage = 'overlay-wait';
      log(
        (await waitForBlockingOverlayToClear())
          ? 'overlay-cleared'
          : 'overlay-timeout',
      );
      stage = 'lock-check';
      if (await appIsLocked.get()) {
        log('locked');
        return false;
      }
      if (options.canPresent && !(await options.canPresent())) return false;
      if (blocked()) return false;
      if (offerToHost()) {
        log(options.onlyIfHostUnavailable ? 'host-available' : 'host-opened');
        return true;
      }
    }

    stage = 'dialog-create';
    let instance: IDialogInstance | undefined;
    let removeEscape: (() => void) | undefined;
    let closing: Promise<void> | undefined;
    const owner = {
      close: async () => {
        if (activeDialog !== owner || !instance) return;
        try {
          closing ??= Promise.resolve(instance.close());
          await closing;
        } catch {
          closing = undefined;
          log('dialog-close-failed');
        }
      },
    };
    activeDialog = owner;
    const onClose = () => {
      if (activeDialog !== owner) return;
      activeDialog = undefined;
      removeEscape?.();
      requestAnimationFrame(() => {
        if (
          !activeDialog &&
          !opening &&
          !hasBlockingUpdateOverlay(true) &&
          previousFocus instanceof HTMLElement &&
          previousFocus.isConnected &&
          !previousFocus.closest('[inert]')
        ) {
          previousFocus.focus();
        }
      });
    };
    try {
      instance = Dialog.show({
        testID: 'desktop-update-details-dialog',
        title: options.formatMessage({
          id: ETranslations.app_update_details__title,
        }),
        showFooter: false,
        dismissOnOverlayPress: true,
        renderContent: <UpdateMenuDetails close={owner.close} />,
        onClose,
      });
      if (activeDialog === owner) {
        removeEscape = registerDesktopUpdateDialogEscape(instance, (isTop) => {
          void (async () => {
            try {
              if (!(await appIsLocked.get()) && isTop()) await owner.close();
            } catch {
              log('escape-lock-check-failed');
            }
          })();
        });
      }
    } catch (error) {
      if (activeDialog === owner) activeDialog = undefined;
      removeEscape?.();
      throw error;
    }
    log('fallback-dialog');
    return true;
  } catch {
    log(`${stage}-failed`);
    return false;
  } finally {
    opening = false;
  }
}

export async function __resetDesktopUpdateDetailsForTests(): Promise<void> {
  await closeDesktopUpdateDetails();
}
