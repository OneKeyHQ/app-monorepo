import { Suspense, lazy, useEffect } from 'react';

import { Dialog, Spinner, Toast } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import {
  appIsLocked,
  useAppIsLockedAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import { registerDesktopUpdateDialogEscape } from './desktopUpdateDialogEscape.desktop';
import {
  hasBlockingUpdateOverlay,
  tryOpenUpdateDetails,
} from './updateDetailsHost';
import {
  canShowDesktopPackageDetails,
  capsuleRouteFacts,
} from './updateStrategy';
import { useAppUpdateInfo } from './useAppUpdate';

import type { IOpenDesktopUpdateDetailsOptions } from './openDesktopUpdateDetails';

export type { IOpenDesktopUpdateDetailsOptions };

// Navigation modals are absent from overlayStore and cover the header for
// the 250 ms pop transition. Allow one final layout before retrying the host.
const OVERLAY_EXIT_WAIT_MS = 300;

const LazyDetails = lazy(async () => {
  const { UpdateCapsule } =
    await import('../TabPageHeader/components/UpdateCapsule.desktop');
  return { default: UpdateCapsule };
});

function UpdateMenuDetails({ close }: { close: () => Promise<void> }) {
  const { data, onViewReleaseInfo, onUpdateActionWithInfo } =
    useAppUpdateInfo();
  const [isLocked] = useAppIsLockedAtom();
  const { shouldClose, visible } = Machine.flow(
    'CapsuleDialog',
    {
      locked: isLocked,
      done: data.status === EAppUpdateStatus.done,
      forced: data.updateStrategy === EUpdateStrategy.force,
      manual: data.status === EAppUpdateStatus.manualInstall,
      details: canShowDesktopPackageDetails(data, true),
    },
    {
      Close: () => ({ shouldClose: true, visible: false }),
      Force: () => ({ shouldClose: false, visible: false }),
      Display: () => ({ shouldClose: false, visible: true }),
    },
  );
  useEffect(() => {
    if (shouldClose) void close();
  }, [close, shouldClose]);
  // The foreground observer owns dismissal and the locked replacement.
  if (!visible) return null;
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
let opening: AbortController | undefined;

export async function isDesktopUpdatePreviewBlocked(): Promise<boolean> {
  return (await appIsLocked.get()) || hasBlockingUpdateOverlay(true);
}

export function isDesktopUpdateDetailsOpen(): boolean {
  return Boolean(activeDialog || opening);
}

export async function closeDesktopUpdateDetails(): Promise<void> {
  opening?.abort();
  await activeDialog?.close();
}

export async function openUpdatePreviewLink(
  formatMessage: IOpenDesktopUpdateDetailsOptions['formatMessage'],
  preview: () => void,
): Promise<void> {
  const service = backgroundApiProxy.serviceAppUpdate;
  const cached = await service.getUpdateInfo();
  const showPreview = async () => {
    if (!(await isDesktopUpdatePreviewBlocked())) preview();
  };
  // The standard preview refreshes on mount. A link that skips it must
  // perform the same release check before selecting an installer.
  const live = await Machine.flow(
    'CapsuleRoute',
    capsuleRouteFacts(cached, false, cached.status),
    {
      Standard: showPreview,
      Capsule: () =>
        service.fetchAppUpdateInfo(true).catch(() => {
          defaultLogger.update.app.log(
            'desktopUpdateDetails link-refresh-failed',
          );
          return service.getUpdateInfo();
        }),
    },
  );
  if (!live || live.status === EAppUpdateStatus.done) return;
  if (live.updateStrategy === EUpdateStrategy.force) {
    // Only an active optional shell reaches this refresh. A mandatory
    // bundle still needs the standard preview unless details are open.
    await Machine.flow(
      'CapsuleForce',
      {
        forced: true,
        open: isDesktopUpdateDetailsOpen(),
        shell: getUpdateFileType(live) === EUpdateFileType.appShell,
        active: true,
        wasForced: false,
        replacing: false,
      },
      { true: () => undefined, false: showPreview },
    );
    return;
  }
  await Machine.flow(
    'CapsuleRoute',
    capsuleRouteFacts(live, false, live.status),
    {
      Standard: showPreview,
      Capsule: async () => {
        await openDesktopUpdateDetails(live, {
          source: 'preview',
          formatMessage,
          waitForOverlayExit: true,
        });
      },
    },
  );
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

  const request = new AbortController();
  opening = request;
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
    for (const retry of [false, true]) {
      if (retry) {
        if (!options.waitForOverlayExit) break;
        stage = 'overlay-wait';
        await new Promise<void>((resolve) =>
          setTimeout(resolve, OVERLAY_EXIT_WAIT_MS),
        );
        stage = 'lock-check';
      }
      if (await appIsLocked.get()) {
        log('locked');
        return false;
      }
      if (options.canPresent) {
        if (!(await options.canPresent())) return false;
        // The release read can outlive an unlock session.
        if (await appIsLocked.get()) return false;
      }
      if (request.signal.aborted || blocked()) return false;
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
    opening = undefined;
  }
}

export async function __resetDesktopUpdateDetailsForTests(): Promise<void> {
  await closeDesktopUpdateDetails();
}
