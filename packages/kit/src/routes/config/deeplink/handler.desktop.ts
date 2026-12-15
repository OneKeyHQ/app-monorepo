import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import type { IDesktopDeepLinkDelivery } from '@onekeyhq/desktop/app/libs/deepLinkHandler';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import type { IRegisterHandler } from './handler.type';

let previousUnsubscribe: (() => void) | undefined;
const processing = new Set<number>();

export const registerHandler: IRegisterHandler = (handleDeepLinkUrl) => {
  previousUnsubscribe?.();
  const subscribe = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE;
  const acknowledge = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK;

  const handle = async (data: Partial<IDesktopDeepLinkDelivery>) => {
    const { deliveryId } = data;
    if (typeof deliveryId === 'number') {
      if (processing.has(deliveryId)) return;
      processing.add(deliveryId);
    }
    try {
      await handleDeepLinkUrl(data);
      if (typeof deliveryId === 'number') acknowledge?.(deliveryId);
    } catch {
      // Leave retryable failures in main's inbox for the next document.
      defaultLogger.app.error.log('Desktop deep link processing failed');
    } finally {
      if (typeof deliveryId === 'number') processing.delete(deliveryId);
    }
  };
  const listener = (data: Partial<IDesktopDeepLinkDelivery>) => {
    void handle(data);
  };

  previousUnsubscribe =
    subscribe && acknowledge
      ? subscribe(listener)
      : globalThis.desktopApi.addIpcEventListener(
          ipcMessageKeys.EVENT_OPEN_URL,
          listener,
        );

  const cachedDeepLinks: Partial<IDesktopDeepLinkDelivery>[] =
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER?.() ??
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS ??
    [];
  if (!acknowledge) globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR?.();
  if (globalThis.ONEKEY_DESKTOP_DEEP_LINKS) {
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS = [];
  }
  for (const data of cachedDeepLinks) listener(data);
};
