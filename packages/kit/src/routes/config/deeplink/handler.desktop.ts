import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import type {
  IDesktopDeepLinkDelivery,
  IDesktopOpenUrlEventData,
} from '@onekeyhq/desktop/app/libs/deepLinkHandler';

import type { IRegisterHandler } from './handler.type';

let previousUnsubscribe: (() => void) | null = null;

export const registerHandler: IRegisterHandler = (
  handleDeepLinkUrl: (e: IDesktopOpenUrlEventData) => void,
) => {
  // Unsubscribe previous listener to prevent duplicate handling on re-registration
  previousUnsubscribe?.();

  const desktopLinkingHandler = (data: IDesktopOpenUrlEventData) => {
    handleDeepLinkUrl(data);
  };

  previousUnsubscribe = globalThis.desktopApi.addIpcEventListener(
    ipcMessageKeys.EVENT_OPEN_URL,
    desktopLinkingHandler,
  );

  // Process any cached deep links from cold startup
  const cachedDeepLinks: (IDesktopOpenUrlEventData &
    Partial<IDesktopDeepLinkDelivery>)[] =
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER?.() ??
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS ??
    [];
  const acknowledge = globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK;
  if (!acknowledge) globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR?.();
  if (globalThis.ONEKEY_DESKTOP_DEEP_LINKS) {
    globalThis.ONEKEY_DESKTOP_DEEP_LINKS = [];
  }
  for (const data of cachedDeepLinks) {
    handleDeepLinkUrl(data);
    if (typeof data.deliveryId === 'number') acknowledge?.(data.deliveryId);
  }
};
