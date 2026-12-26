import { memo, useMemo } from 'react';

import { Page } from '@onekeyhq/components';

import { BrowserHeader } from '../../desktop/BrowserBar';
import { useDAppNotifyChanges } from '../../hooks/useDAppNotifyChanges';
import { useActiveTabId, useWebTabs } from '../../hooks/useWebTabs';

import DesktopBrowserContent from './DesktopBrowserContent';
import { withBrowserProvider } from './WithBrowserProvider';

function DesktopBrowser() {
  const { tabs } = useWebTabs();
  const { activeTabId } = useActiveTabId();

  useDAppNotifyChanges({ tabId: activeTabId });

  // Sort tabs by id to maintain stable order and prevent re-renders
  const orderTabs = useMemo(
    () => tabs.toSorted((a, b) => a.id.localeCompare(b.id)),
    [tabs],
  );

  return (
    <Page>
      <BrowserHeader />
      <Page.Body>
        {orderTabs.map((t) => (
          <DesktopBrowserContent
            key={t.id}
            id={t.id}
            activeTabId={activeTabId}
          />
        ))}
      </Page.Body>
    </Page>
  );
}

export default memo(withBrowserProvider(DesktopBrowser));
