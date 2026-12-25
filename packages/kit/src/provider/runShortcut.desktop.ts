import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import { findFocusedRoute } from '@react-navigation/core';

import {
  closeRoutesAboveMain,
  getActiveTab,
  hasOverlayAboveMain,
  rootNavigationRef,
  shortcutBlocker,
  shortcutHandlers,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EAccountManagerStacksRoutes,
  EChainSelectorPages,
  EDiscoveryModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { confirmCloseDirtyFormIfNeeded } from '../routes/config/deeplink/referralLandingOverlayGuard';
import { webviewRefs } from '../views/Discovery/utils/explorerUtils';
import { isSupportPanelFocused } from '../views/Intercom/client/supportPanel';

import type { NavigationState } from '@react-navigation/core';

// The keys that are not simply on their way somewhere.
const KINDS: Partial<Record<EShortcutEvents, 'page' | 'site' | 'selector'>> = {
  // For the page in front. Behind a window they rest and the window stays: the
  // person does not see what they would change.
  [EShortcutEvents.GoBackHistory]: 'page',
  [EShortcutEvents.GoForwardHistory]: 'page',
  [EShortcutEvents.SearchInPage]: 'page',
  [EShortcutEvents.CopyAddressOrUrl]: 'page',
  [EShortcutEvents.AddOrRemoveBookmark]: 'page',
  [EShortcutEvents.PinOrUnpinTab]: 'page',
  [EShortcutEvents.ChangeCurrentTabUrl]: 'page',
  // For the site in a browser tab, elsewhere for the app itself.
  [EShortcutEvents.CloseTab]: 'site',
  [EShortcutEvents.Refresh]: 'site',
  // Not every page has one.
  [EShortcutEvents.AccountSelector]: 'selector',
  [EShortcutEvents.NetworkSelector]: 'selector',
};

// Which key opens a page. With that page in front it has nothing left to do.
const OPENED_BY: Partial<Record<string, EShortcutEvents>> = {
  [EUniversalSearchPages.UniversalSearch]: EShortcutEvents.UniversalSearch,
  [EDiscoveryModalRoutes.SearchModal]: EShortcutEvents.NewTab,
  [EDiscoveryModalRoutes.HistoryListModal]: EShortcutEvents.ViewHistory,
  [EDiscoveryModalRoutes.BookmarkListModal]: EShortcutEvents.ViewBookmark,
  [EAccountManagerStacksRoutes.AccountSelectorStack]:
    EShortcutEvents.AccountSelector,
  [EChainSelectorPages.AccountChainSelector]: EShortcutEvents.NetworkSelector,
  [EChainSelectorPages.UnifiedNetworkSelector]: EShortcutEvents.NetworkSelector,
};

// Only the browser answers these, while it is the tab in front.
const BROWSER_KEYS = new Set([
  EShortcutEvents.NewTab,
  EShortcutEvents.ReOpenLastClosedTab,
  EShortcutEvents.ViewHistory,
  EShortcutEvents.ViewBookmark,
]);

// Whether a browser tab shows a site. A new tab page has none, and the sites of
// the other tabs are hidden.
const isSiteShown = () =>
  Object.values(webviewRefs).some(
    ({ innerRef }) =>
      !!(innerRef as unknown as Element | null)?.getClientRects().length,
  );

// By a dialog of any kind, the lock screen, the guide or a hardware wallet.
const isPageCovered = () =>
  !!overlayStore.getBlockingTop() || shortcutBlocker.isHeld();

/** Closes what is open above the tabs, then goes on, unless a page stays. */
export async function closeWindowsThen(goOn: () => void) {
  if (isPageCovered()) return;
  if (hasOverlayAboveMain() && !(await confirmCloseDirtyFormIfNeeded())) return;
  if (closeRoutesAboveMain()) goOn();
}

type IRootRoute = NavigationState['routes'][number] | undefined;

// Who answers a key with `route` in front: its page, and with Main the app.
function getAnswers(event: EShortcutEvents, route: IRootRoute) {
  const page = route && findFocusedRoute({ routes: [route] });
  const answers = [...shortcutHandlers].filter(
    ({ eventName, routeKey }) =>
      (eventName ?? event) === event &&
      (routeKey ? routeKey === page?.key : route?.name === ERootRoutes.Main),
  );
  // A page can have several of these: one opens.
  return KINDS[event] === 'selector'
    ? answers.filter(({ eventName }) => eventName).slice(0, 1)
    : answers;
}

/** What a shortcut of the desktop app does, whatever is open. */
export function runShortcut(event: EShortcutEvents) {
  const state = rootNavigationRef.current?.getRootState();
  if (!state) return;
  if (event === EShortcutEvents.TabDeveloper && !platformEnv.isDev) return;

  const front = state.routes[state.index];
  const main = state.routes.find(({ name }) => name === ERootRoutes.Main);
  const answer = (route: IRootRoute) =>
    getAnswers(event, route).forEach(({ callback }) => callback(event));

  const kind = KINDS[event];
  const tab = getActiveTab();
  const isInBrowserTab = tab === ETabRoutes.MultiTabBrowser;
  const hasSite = isInBrowserTab && isSiteShown();
  const isOnSite =
    event === EShortcutEvents.Refresh
      ? hasSite || tab === ETabRoutes.WebviewPerpTrade
      : isInBrowserTab;
  if (kind === 'site' && !isOnSite) {
    // In every state: they hide or quit the app, or reload it when it hangs.
    answer(main);
    return;
  }

  if (isPageCovered() || (kind && isSupportPanelFocused())) return;

  if (getAnswers(event, front).length) {
    answer(front);
    return;
  }
  const isOwnPage = OPENED_BY[findFocusedRoute(state)?.name ?? ''] === event;
  if (kind === 'page' || isOwnPage || !getAnswers(event, main).length) return;
  // A window stays when nothing would follow. Cmd+T is for the start page.
  const isInBrowser = isInBrowserTab || tab === ETabRoutes.Discovery;
  if (BROWSER_KEYS.has(event) && !isInBrowser) return;
  if (event === EShortcutEvents.NewTab && hasSite) return;
  void closeWindowsThen(() => {
    // The window was what Cmd+W closed: the tab behind it stays.
    if (event !== EShortcutEvents.CloseTab) answer(main);
  });
}
