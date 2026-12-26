// The bar of the browser: its tabs in the window's top row, and the open tab's address under them. It takes the place of
// the page's own bar (components' HeaderView.desktop.tsx), on a website and on the start page.
import { useIntl } from 'react-intl';

import { Page } from '@onekeyhq/components';
import { WINDOW_BUTTONS } from '@onekeyhq/components/src/desktop/windowButtons';
import { DesktopDragZoneBox } from '@onekeyhq/components/src/layouts/DesktopDragZoneBox';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { PAGE_TOOLS } from '../../../components/DesktopFrame/pageTools';
import { withBrowserProvider } from '../pages/Browser/WithBrowserProvider';

import { StartBar } from './parts';
import { SiteBar } from './SiteBar';
import { isBlankStart } from './tabRules';
import { TabStrip } from './TabStrip';
import { useAskAddress } from './useAskAddress';
import { useTabMenu, useTabs } from './useTabs';

function BrowserBarView({ isStartPage }: { isStartPage?: boolean }) {
  const intl = useIntl();
  const tabs = useTabs();
  const menuOf = useTabMenu(tabs);
  const { byId, model, blank, activeTabId, openTab, openStartTab, closeTab } =
    tabs;
  const active = isStartPage ? undefined : byId.get(activeTabId ?? '');
  const site = isBlankStart(active) ? undefined : active;
  const ask = useAskAddress(blank);
  const last = model.open.at(-1) ?? model.pinned.at(-1);
  return (
    <DesktopDragZoneBox>
      <div className="ws-browser" data-site={site ? '' : undefined}>
        <header className="ws-bar st-head" data-line="" style={WINDOW_BUTTONS}>
          <TabStrip
            tabs={tabs}
            menuOf={menuOf}
            activeId={site?.id}
            onNew={site ? openStartTab : ask}
            start={{
              title: intl.formatMessage({
                id: ETranslations.browser_start_tab,
              }),
              shown: !site || Boolean(blank),
              open: !site,
              onOpen: openStartTab,
              // The last tab has nothing to give way to.
              onClose:
                blank && last
                  ? () => {
                      if (!site) openTab(last);
                      closeTab(blank.id);
                    }
                  : undefined,
            }}
          />
        </header>
        <div className="ws-bar st-address" data-line="">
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
      </div>
    </DesktopDragZoneBox>
  );
}

const BrowserBar = withBrowserProvider(BrowserBarView);
const onSite = () => <BrowserBar />;
const onStartPage = () => <BrowserBar isStartPage />;

export const BrowserHeader = ({ isStartPage }: { isStartPage?: boolean }) => (
  <Page.Header headerShown header={isStartPage ? onStartPage : onSite} />
);
