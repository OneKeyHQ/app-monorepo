import { useCallback } from 'react';

import { useShortcuts } from '@onekeyhq/components';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { isSupportPanelFocused } from '../views/Intercom/client/supportPanel';

import { useRouteIsFocused } from './useRouteIsFocused';

export const useShortcutsOnRouteFocused = (
  shortcutKey: EShortcutEvents,
  onShortcuts: () => void,
) => {
  const isFocus = useRouteIsFocused();
  const handleShortcuts = useCallback(() => {
    if (isFocus && !isSupportPanelFocused()) {
      onShortcuts();
    }
  }, [isFocus, onShortcuts]);
  useShortcuts(shortcutKey, handleShortcuts);
};
