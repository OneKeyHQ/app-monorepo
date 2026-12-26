// The website on screen, if it is one: not a page of the app, and not the start tab.
import { useMemo } from 'react';

import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { useActiveTabId, useWebTabs } from '../hooks/useWebTabs';

import { isBlankStart, partsOf } from './tabRules';

export function useOpenSite(focused?: string) {
  const { tabs } = useWebTabs();
  const { activeTabId } = useActiveTabId();
  const tab =
    focused === ETabRoutes.MultiTabBrowser
      ? tabs.find(({ id }) => id === activeTabId)
      : undefined;
  const { origin, host } = partsOf(isBlankStart(tab) ? '' : (tab?.url ?? ''));
  return useMemo(() => (origin ? { origin, host } : undefined), [host, origin]);
}
