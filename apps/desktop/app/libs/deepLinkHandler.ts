import { ipcMessageKeys } from '../config';

import { findAllowedDeepLinkArg, isAllowedDeepLinkUrl } from './deepLink';

type ILoggerLike = {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
};

type ISecondInstanceWindowLike = {
  isMinimized: () => boolean;
  restore: () => void;
};

export type IDesktopOpenUrlEventData = {
  url?: string;
  argv?: string[];
  isColdStartup?: boolean;
  platform?: string;
};

export type IDeepLinkEventLike = {
  preventDefault: () => void;
};

export type IDesktopDeepLinkDelivery = IDesktopOpenUrlEventData & {
  deliveryId: number;
};

export function createDeepLinkHandler(deps: {
  logger: ILoggerLike;
  getReadyWindow: () =>
    | {
        webContents: {
          id: number;
          send: (channel: string, data: IDesktopDeepLinkDelivery) => void;
        };
      }
    | undefined;
  showMainWindow: () => void;
}) {
  const pending: {
    data: IDesktopDeepLinkDelivery;
    windowId?: number;
  }[] = [];
  let nextId = 0;

  const deliver = () => {
    const window = deps.getReadyWindow();
    if (!window) return;
    const queued = pending.filter(({ windowId }) => windowId === undefined);
    if (!queued.length) return;
    deps.showMainWindow();
    for (const entry of queued) {
      entry.windowId = window.webContents.id;
      try {
        window.webContents.send(ipcMessageKeys.EVENT_OPEN_URL, entry.data);
      } catch {
        entry.windowId = undefined;
        deps.logger.warn(
          '[DeepLink] Wallet window could not receive queued links',
        );
        break;
      }
    }
  };

  return {
    handleDeepLinkUrl: (
      event: IDeepLinkEventLike | null,
      url: string,
      argv?: string[],
      isColdStartup?: boolean,
    ) => {
      if (!url || !isAllowedDeepLinkUrl(url)) {
        deps.logger.warn(
          '[DeepLink] Rejected URL with unknown or unsafe scheme',
        );
        return;
      }

      // Original argv and deep-link contents must stay out of the logs.
      nextId += 1;
      pending.push({
        data: {
          deliveryId: nextId,
          url,
          argv: argv ? [url] : undefined,
          isColdStartup,
          platform: process.platform,
        },
      });
      if (pending.length > 5) pending.shift();
      event?.preventDefault();
      deliver();
    },
    deliver,
    acknowledge(windowId: number, deliveryId: unknown) {
      const index = pending.findIndex(
        (entry) =>
          entry.windowId === windowId && entry.data.deliveryId === deliveryId,
      );
      if (index !== -1) pending.splice(index, 1);
    },
    retireWindow(windowId: number, retry: boolean) {
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        if (pending[i].windowId === windowId) {
          if (retry) pending[i].windowId = undefined;
          else pending.splice(i, 1);
        }
      }
    },
  };
}

export function createSecondInstanceHandler(deps: {
  logger: ILoggerLike;
  getPlatform: () => NodeJS.Platform;
  getSafelyMainWindow: () => ISecondInstanceWindowLike | undefined;
  showMainWindow: () => void;
  handleDeepLinkUrl: (
    event: null,
    url: string,
    argv: string[],
    isColdStartup: boolean,
  ) => void;
}) {
  return function handleSecondInstance(event: unknown, argv: string[]) {
    const deeplinkingUrl = findAllowedDeepLinkArg(argv);
    // Omit raw `argv` and `deeplinkingUrl` from logs so sensitive deep-link
    // parameters (e.g. WalletConnect `symKey` or voucher codes) are not persisted.
    deps.logger.info('Second instance launched, focusing existing window', {
      platform: deps.getPlatform(),
      hasDeepLink: Boolean(deeplinkingUrl),
    });

    const safelyMainWindow = deps.getSafelyMainWindow();
    if (safelyMainWindow) {
      // Restore window if minimized
      if (safelyMainWindow.isMinimized()) {
        safelyMainWindow.restore();
      }
    }
    if (deeplinkingUrl) {
      deps.handleDeepLinkUrl(null, deeplinkingUrl, argv, false);
    } else if (safelyMainWindow) {
      deps.showMainWindow();
    }
  };
}
