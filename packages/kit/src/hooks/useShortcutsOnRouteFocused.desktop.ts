import { useCallback, useContext } from 'react';

import { NavigationRouteContext } from '@react-navigation/core';

import { useShortcuts } from '@onekeyhq/components';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

export const useShortcutsOnRouteFocused = (
  shortcutKey: EShortcutEvents,
  onShortcuts: () => void,
) => {
  const routeKey = useContext(NavigationRouteContext)?.key;
  const handleShortcuts = useCallback(() => onShortcuts(), [onShortcuts]);
  useShortcuts(shortcutKey, handleShortcuts, routeKey);
};
