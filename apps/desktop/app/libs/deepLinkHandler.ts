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

export type IDesktopDeepLinkAcknowledgement = 'completed' | 'legacy-handoff';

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
  let pending: {
    data: IDesktopOpenUrlEventData;
    windowId?: number;
    deliveryId?: number;
    legacyHandoff?: boolean;
  }[] = [];
  let nextId = 0;
  let resetCutoff = 0;
  let resetOperationId: string | undefined;

  const discard = () => {
    pending.length = 0;
    resetCutoff = nextId;
    return resetCutoff;
  };

  const deliver = () => {
    if (resetOperationId) return;
    const window = deps.getReadyWindow();
    if (!window) return;
    const queued = pending.filter(({ deliveryId }) => deliveryId === undefined);
    if (!queued.length) return;
    deps.showMainWindow();
    for (const entry of queued) {
      nextId += 1;
      const deliveryId = nextId;
      entry.windowId = window.webContents.id;
      entry.deliveryId = deliveryId;
      try {
        window.webContents.send(ipcMessageKeys.EVENT_OPEN_URL, {
          ...entry.data,
          deliveryId,
        });
      } catch {
        entry.windowId = undefined;
        entry.deliveryId = undefined;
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

      event?.preventDefault();
      if (resetOperationId) return;

      // Original argv and deep-link contents must stay out of the logs.
      pending.push({
        data: {
          url,
          argv: argv ? [url] : undefined,
          isColdStartup,
          platform: process.platform,
        },
      });
      if (pending.length > 5) pending.shift();
      deliver();
    },
    deliver,
    discardForAppReset: discard,
    getResetOperationId: () => resetOperationId,
    getResetCutoff: () => resetCutoff,
    beginAppReset(operationId: string) {
      if (resetOperationId && resetOperationId !== operationId) return;
      resetOperationId = operationId;
      return discard();
    },
    finishAppReset(operationId: string) {
      if (resetOperationId !== operationId) return;
      const cutoff = discard();
      resetOperationId = undefined;
      return cutoff;
    },
    acknowledge(
      windowId: number,
      deliveryId: unknown,
      kind: unknown,
      bootSucceeded: boolean,
    ) {
      if (
        typeof deliveryId !== 'number' ||
        (kind !== 'completed' && kind !== 'legacy-handoff')
      ) {
        return;
      }
      const index = pending.findIndex(
        (entry) =>
          entry.windowId === windowId && entry.deliveryId === deliveryId,
      );
      if (index === -1) return;
      if (kind === 'legacy-handoff' && !bootSucceeded) {
        // Older bundles only confirm handoff. Keep a recovery copy until
        // this document finishes booting.
        pending[index].legacyHandoff = true;
      } else {
        pending.splice(index, 1);
      }
    },
    completeLegacyHandoffs(windowId: number) {
      pending = pending.filter(
        (entry) => entry.windowId !== windowId || !entry.legacyHandoff,
      );
    },
    resetWindowDocument(windowId: number) {
      for (const entry of pending) {
        if (entry.windowId === windowId) {
          entry.deliveryId = undefined;
          entry.legacyHandoff = undefined;
        }
      }
    },
    retireWindow(windowId: number, retry: boolean) {
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        if (pending[i].windowId === windowId) {
          if (retry) {
            pending[i].windowId = undefined;
            pending[i].deliveryId = undefined;
            pending[i].legacyHandoff = undefined;
          } else {
            pending.splice(i, 1);
          }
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
