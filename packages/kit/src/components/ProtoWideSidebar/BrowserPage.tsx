// PROTO(wide-sidebar) — the Browser page as a browser of its own (12-24): its tabs take the window's top row, as Chrome's
// do, and the open tab's address goes under them. Browser in the sidebar is one page among the others: lit whatever site is
// open, and back to the tab you left. Not taken: the tabs in the sidebar as before, one row where the open tab is the address
// (Safari's compact layout), and the address on top with the tabs under it (Safari's own).
// On the start page the address is empty, so it says what it is for, in the app's own words, and opens the app's search.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

import { useIntl } from 'react-intl';

import { rootNavigationRef, useShortcuts } from '@onekeyhq/components';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EDiscoveryModalRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import useAppNavigation from '../../hooks/useAppNavigation';
import { useBrowserTabActions } from '../../states/jotai/contexts/discovery';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';
import { isSupportPanelFocused } from '../../views/Intercom/client/supportPanel';

import { BROWSER_BAR } from './head';
import { Lines } from './Lines';
import { Row, StartBar } from './parts';
import { SiteBar } from './SiteBar';
import { isBlankStart, useTabs } from './Tabs';
import { TabStrip } from './TabStrip';
import { PAGE_TOOLS } from './Tools';

export function BrowserPage({
  site,
  focused,
  windowButtons,
}: {
  // The site on screen; none on the start page.
  site?: IWebTab;
  focused?: string;
  windowButtons?: CSSProperties;
}) {
  const intl = useIntl();
  const tabs = useTabs({ focused });
  const actions = useBrowserTabActions().current;
  const blank = tabs.all.find((tab) => isBlankStart(tab));
  const open = !site;
  const shown = open || Boolean(blank);

  // The site starts under both rows.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-ws-browser', '');
    root.style.setProperty('--st-bar', `${BROWSER_BAR}px`);
    return () => {
      root.removeAttribute('data-ws-browser');
      root.style.removeProperty('--st-bar');
    };
  }, []);

  const navigation = useAppNavigation();
  const ask = () =>
    navigation.pushModal(EModalRoutes.DiscoveryModal, {
      screen: EDiscoveryModalRoutes.SearchModal,
      params: blank
        ? { useCurrentWindow: true, tabId: blank.id, url: '' }
        : undefined,
    });

  const onNew = open ? ask : tabs.openStartTab;
  // ⌘T goes straight to typing an address, over a site as well: the start tab opens, then the address search on it
  // (12-25). The + over a site only opens the tab. Not under a window such as a signature, nor while locked.
  const [isLocked] = useAppIsLockedAtom();
  const asksNext = useRef(false);
  const latest = useRef(() => {});
  latest.current = () => {
    if (!open) {
      asksNext.current = true;
      tabs.openStartTab();
    } else ask();
  };
  useShortcuts(
    EShortcutEvents.NewTab,
    useCallback(() => {
      const hasWindow =
        (rootNavigationRef.current?.getRootState()?.routes.length ?? 1) > 1;
      if (isLocked || hasWindow || isSupportPanelFocused()) return;
      latest.current();
    }, [isLocked]),
  );
  // Once the start tab is the open one, so what is chosen opens in it.
  const isOnStart = open && Boolean(blank);
  useEffect(() => {
    if (!isOnStart || !asksNext.current) return;
    asksNext.current = false;
    latest.current();
  }, [isOnStart]);

  const { model, byId } = tabs;
  const closeStart = () => {
    if (!blank) return;
    if (open) {
      // The tab before it takes over; it is always the last.
      const before = [...model.tiles, ...model.open].findLast((id) =>
        byId.has(id),
      );
      if (before) tabs.openTab(before);
    }
    void actions.closeWebTab({ tabId: blank.id, entry: 'Menu' });
  };
  return (
    <div
      className="ws-page"
      data-browser=""
      data-page={ETabRoutes.Discovery}
      data-site={site ? '' : undefined}
      data-line=""
    >
      <header
        className="ws-bar st-head"
        data-onekey-overlay-entry=""
        style={windowButtons}
      >
        <TabStrip
          tabs={tabs}
          onNew={onNew}
          activeId={site?.id}
          start={{
            title: intl.formatMessage({ id: ETranslations.browser_start_tab }),
            shown,
            open,
            onOpen: tabs.openStartTab,
            // The last tab has nothing to give way to.
            onClose: blank && tabs.count > 0 ? closeStart : undefined,
          }}
        />
      </header>
      {/* Marked like the row above: the bar drags the window, and only what is in a marked part is left out of that. Without
          it a real pointer gets to nothing in this row, though a simulated click does. */}
      <div className="ws-bar st-address" data-onekey-overlay-entry="">
        {site ? (
          <SiteBar key={site.id} tab={site} />
        ) : (
          <StartBar
            label={intl.formatMessage({
              id: ETranslations.browser_search_dapp_or_enter_url,
            })}
            onAsk={ask}
          >
            {PAGE_TOOLS[ETabRoutes.Discovery]}
          </StartBar>
        )}
      </div>
      {site ? null : <div className="ws-scroll" />}
      <Lines group="page" />
    </div>
  );
}

function BrowserRowView({
  focused,
  label = 'Browser',
}: {
  focused?: string;
  label?: string;
}) {
  // On every page, so the one that keeps the tabs' order and rules.
  const tabs = useTabs({ focused, primary: true });
  const active =
    focused === ETabRoutes.Discovery || focused === ETabRoutes.MultiTabBrowser;
  return (
    <Row
      label={label}
      glyph="browser"
      active={active}
      data-testid="ws-discovery"
      onClick={() => {
        if (active) return;
        if (tabs.byId.has(tabs.activeTabId ?? '')) {
          switchTab(ETabRoutes.MultiTabBrowser);
        } else {
          tabs.openStartTab();
        }
      }}
    />
  );
}
export const BrowserRow = withBrowserProvider(BrowserRowView);
