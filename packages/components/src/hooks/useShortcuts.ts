import { useEffect } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { createHeldFlagStore } from '@onekeyhq/shared/src/utils/createHeldFlagStore';

/** Oldest first. `runShortcut` in kit decides which of them a key reaches. */
export const shortcutHandlers = new Set<{
  eventName: EShortcutEvents | undefined;
  callback: (event: EShortcutEvents) => void;
  routeKey: string | undefined;
}>();

/** Held while something outside the overlay store covers the whole page. */
export const shortcutBlocker = createHeldFlagStore();

export const useShortcuts = (
  eventName: EShortcutEvents | undefined,
  callback: (event: EShortcutEvents) => void,
  /** The page that answers. Without one the app does, on every page. */
  routeKey?: string,
) => {
  useEffect(() => {
    if (platformEnv.isDesktop) {
      const handler = { eventName, callback, routeKey };
      shortcutHandlers.add(handler);
      return () => {
        shortcutHandlers.delete(handler);
      };
    }
  }, [callback, eventName, routeKey]);
};
