import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import type { IDesktopDeepLinkDelivery } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import {
  DEEP_LINK_NAVIGATION_RETRY_MS,
  DeepLinkNavigationUnavailable,
  getReadyDeepLinkNavigation,
} from './deepLinkNavigation';

import type { IRegisterHandler } from './handler.type';

let documentActive = true;
let currentHandler: Parameters<IRegisterHandler>[0];
let previousUnsubscribe: (() => void) | undefined;
const processing = new Set<number>();
const navigationWaits = new Set<{
  cancel: () => void;
  onRegister: () => void;
  check: () => boolean;
}>();

export const registerHandler: IRegisterHandler = (handleDeepLinkUrl) => {
  if (!documentActive) return;
  currentHandler = handleDeepLinkUrl;
  previousUnsubscribe?.();
  const subscribe = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE;
  const acknowledge = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK;
  const peek = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER;

  const leaveDocument = () => {
    documentActive = false;
    previousUnsubscribe?.();
    previousUnsubscribe = undefined;
  };
  globalThis.addEventListener?.('pagehide', leaveDocument, { once: true });

  const listener = (data: Partial<IDesktopDeepLinkDelivery>) => {
    const { deliveryId } = data;
    if (!documentActive) return;
    if (typeof deliveryId === 'number') {
      if (processing.has(deliveryId)) return;
      processing.add(deliveryId);
    }
    const isCurrentDocument = () =>
      documentActive &&
      peek === globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER &&
      acknowledge === globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK;
    const isCurrent = () =>
      isCurrentDocument() &&
      (typeof deliveryId !== 'number' ||
        !acknowledge ||
        !peek ||
        peek().some((entry) => entry.deliveryId === deliveryId));
    const finish = () => {
      if (typeof deliveryId === 'number') processing.delete(deliveryId);
    };
    const complete = () => {
      if (typeof deliveryId === 'number' && isCurrent()) {
        acknowledge?.(deliveryId);
      }
      finish();
    };
    const run = async (resume?: DeepLinkNavigationUnavailable['resume']) => {
      if (!isCurrent()) {
        finish();
        return;
      }
      try {
        if (resume) await resume(isCurrent);
        else
          await currentHandler(
            data,
            subscribe && acknowledge ? isCurrent : isCurrentDocument,
          );
        complete();
      } catch (error) {
        if (!(error instanceof DeepLinkNavigationUnavailable)) {
          // Keep unfinished handoffs pending for window recovery. Business
          // handlers consume terminal failures after starting their action.
          defaultLogger.app.error.log('Desktop deep link processing failed');
          finish();
          return;
        }
        let timer: ReturnType<typeof setTimeout>;
        const wait = {
          stop: () => {
            clearTimeout(timer);
            navigationWaits.delete(wait);
          },
          cancel: () => {
            wait.stop();
            finish();
          },
          check: () => {
            if (!isCurrent()) {
              wait.cancel();
              return false;
            }
            if (!error.isCurrent()) {
              wait.stop();
              complete();
              return false;
            }
            return true;
          },
          onRegister: () => {
            if (typeof deliveryId === 'number') wait.tryResume();
            else wait.cancel();
          },
          reschedule: () => {
            timer = setTimeout(wait.tryResume, DEEP_LINK_NAVIGATION_RETRY_MS);
          },
          tryResume: () => {
            clearTimeout(timer);
            if (!wait.check()) return;
            if (!getReadyDeepLinkNavigation()) {
              wait.reschedule();
              return;
            }
            wait.stop();
            void run(error.resume);
          },
        };
        navigationWaits.add(wait);
        if (wait.check()) wait.reschedule();
      }
    };

    // A live link can evict an older pending delivery.
    for (const wait of navigationWaits) wait.check();
    void run();
  };

  const unsubscribe =
    subscribe && acknowledge
      ? subscribe(listener)
      : globalThis.desktopApi.addIpcEventListener(
          ipcMessageKeys.EVENT_OPEN_URL,
          listener,
        );
  previousUnsubscribe = () => {
    unsubscribe();
    globalThis.removeEventListener?.('pagehide', leaveDocument);
    for (const wait of navigationWaits) {
      if (documentActive) wait.onRegister();
      else wait.cancel();
    }
  };

  const cachedDeepLinks: Partial<IDesktopDeepLinkDelivery>[] =
    peek?.() ?? globalThis.ONEKEY_DESKTOP_DEEP_LINKS ?? [];
  if (!acknowledge) globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR?.();
  if (globalThis.ONEKEY_DESKTOP_DEEP_LINKS) {
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS = [];
  }
  for (const data of cachedDeepLinks) listener(data);
};
