// Browser in the sidebar is one page among the others: it goes back to the tab you left, else to the start tab.
import { Row } from '@onekeyhq/components/src/desktop/parts';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { withBrowserProvider } from '../pages/Browser/WithBrowserProvider';

import { useTabs } from './useTabs';

function BrowserRowView({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  // Given what opens the browser, for when nothing else is to be shown.
  onPress: (open: () => void) => void;
}) {
  const { byId, activeTabId, openStartTab } = useTabs();
  return (
    <Row
      label={label}
      glyph="browser"
      active={active}
      data-testid={ETabRoutes.Discovery.toLowerCase()}
      onClick={() =>
        onPress(() => {
          if (byId.has(activeTabId ?? '')) {
            switchTab(ETabRoutes.MultiTabBrowser);
          } else openStartTab();
        })
      }
    />
  );
}

export const BrowserRow = withBrowserProvider(BrowserRowView);
