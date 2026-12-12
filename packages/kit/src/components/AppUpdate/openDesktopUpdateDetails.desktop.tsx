import { Suspense, lazy, useEffect } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';

import {
  Dialog,
  Spinner,
  Toast,
  getDialogInstances,
} from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import {
  appIsLocked,
  useAppIsLockedAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';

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
  const { data, onViewReleaseInfo } = useAppUpdateInfo();
  const [isLocked] = useAppIsLockedAtom();
  useEffect(() => {
    if (
      isLocked ||
      data.status === EAppUpdateStatus.done ||
      data.updateStrategy === EUpdateStrategy.force
    ) {
      void close();
    }
  }, [close, data.status, data.updateStrategy, isLocked]);
  return (
    <Suspense fallback={<Spinner />}>
      <LazyDetails
        data={data}
        showUpdate
        detailsOnly
        onWhatsNew={() => {
          void close().then(onViewReleaseInfo);
        }}
      />
    </Suspense>
  );
}

let activeDialog: IDialogInstance | undefined;
let opening = false;
let suppressEscapeKeyUp = false;
let escapeKeyDownListener: ((event: KeyboardEvent) => void) | undefined;
let escapeKeyUpListener: ((event: KeyboardEvent) => void) | undefined;
let blurListener: (() => void) | undefined;

function detachKeyDown() {
  if (escapeKeyDownListener) {
    globalThis.removeEventListener('keydown', escapeKeyDownListener, true);
    escapeKeyDownListener = undefined;
  }
}

function detachKeyUpAndBlur() {
  suppressEscapeKeyUp = false;
  if (escapeKeyUpListener) {
    globalThis.removeEventListener('keyup', escapeKeyUpListener, true);
    escapeKeyUpListener = undefined;
  }
  if (blurListener) {
    globalThis.removeEventListener('blur', blurListener);
    blurListener = undefined;
  }
}

function attachEscapeListeners() {
  detachKeyDown();
  detachKeyUpAndBlur();

  const onBlur = () => {
    if (!activeDialog) {
      detachKeyUpAndBlur();
    } else {
      suppressEscapeKeyUp = false;
    }
  };

  const onEscapeKeyUp = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !suppressEscapeKeyUp) return;
    suppressEscapeKeyUp = false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!activeDialog) {
      detachKeyUpAndBlur();
    }
  };

  const onEscapeKeyDown = (event: KeyboardEvent) => {
    const current = activeDialog;
    if (
      event.key !== 'Escape' ||
      event.isComposing ||
      event.keyCode === 229 ||
      !current ||
      hasBlockingUpdateOverlay(true) ||
      getDialogInstances()
        .filter((instance) => instance.isExist())
        .at(-1) !== current
    ) {
      return;
    }
    suppressEscapeKeyUp = true;
    event.preventDefault();
    event.stopImmediatePropagation();
    void current.close();
  };

  escapeKeyDownListener = onEscapeKeyDown;
  escapeKeyUpListener = onEscapeKeyUp;
  blurListener = onBlur;
  globalThis.addEventListener('keydown', onEscapeKeyDown, true);
  globalThis.addEventListener('keyup', onEscapeKeyUp, true);
  globalThis.addEventListener('blur', onBlur);
}

function waitForBlockingOverlayToClear(): Promise<void> {
  if (!hasBlockingUpdateOverlay(false)) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      unsubscribe?.();
      resolve();
    };
    timer = setTimeout(finish, OVERLAY_EXIT_WAIT_MS);
    if (typeof overlayStore.subscribe === 'function') {
      unsubscribe = overlayStore.subscribe(() => {
        if (!hasBlockingUpdateOverlay(false)) {
          finish();
        }
      });
    }
  });
}

export function isDesktopUpdateDetailsOpen(): boolean {
  if (activeDialog && !activeDialog.isExist()) {
    activeDialog = undefined;
    detachKeyDown();
    if (!suppressEscapeKeyUp) {
      detachKeyUpAndBlur();
    }
  }
  return Boolean(activeDialog);
}

export async function closeDesktopUpdateDetails(): Promise<void> {
  const current = activeDialog;
  if (current) {
    await current.close();
  }
}

export async function openDesktopUpdateDetails(
  target: IAppUpdateInfo,
  options: IOpenDesktopUpdateDetailsOptions,
): Promise<boolean> {
  if (opening || isDesktopUpdateDetailsOpen() || options.isLocked) {
    return false;
  }
  opening = true;
  const previousFocus =
    typeof document !== 'undefined' ? document.activeElement : null;
  try {
    if (await appIsLocked.get()) {
      return false;
    }
    if (hasBlockingUpdateOverlay(true)) {
      Toast.message({
        title: options.formatMessage({
          id: ETranslations.app_update_finish_first__msg,
        }),
      });
      return false;
    }
    if (tryOpenUpdateDetails(target)) {
      return true;
    }
    if (options.waitForOverlayExit && hasBlockingUpdateOverlay(false)) {
      await waitForBlockingOverlayToClear();
      if (activeDialog || (await appIsLocked.get())) {
        return false;
      }
      if (hasBlockingUpdateOverlay(true)) {
        Toast.message({
          title: options.formatMessage({
            id: ETranslations.app_update_finish_first__msg,
          }),
        });
        return false;
      }
      if (tryOpenUpdateDetails(target)) {
        return true;
      }
    }

    const close = async () => {
      await activeDialog?.close();
    };
    attachEscapeListeners();
    activeDialog = Dialog.show({
      testID: 'desktop-update-details-dialog',
      title: options.formatMessage({
        id: ETranslations.app_update_details__title,
      }),
      showFooter: false,
      dismissOnOverlayPress: true,
      renderContent: <UpdateMenuDetails close={close} />,
      onClose: () => {
        activeDialog = undefined;
        detachKeyDown();
        if (!suppressEscapeKeyUp) {
          detachKeyUpAndBlur();
        }
        requestAnimationFrame(() => {
          if (
            !activeDialog &&
            !hasBlockingUpdateOverlay(true) &&
            previousFocus instanceof HTMLElement &&
            previousFocus.isConnected &&
            !previousFocus.closest('[inert]')
          ) {
            previousFocus.focus();
          }
        });
      },
    });
    return true;
  } finally {
    opening = false;
  }
}

export async function __resetDesktopUpdateDetailsForTests(): Promise<void> {
  opening = false;
  await closeDesktopUpdateDetails();
  activeDialog = undefined;
  detachKeyDown();
  detachKeyUpAndBlur();
}
