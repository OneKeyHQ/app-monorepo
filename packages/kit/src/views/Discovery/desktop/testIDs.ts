import { DiscoveryTestIDs } from '../testIDs';

export const DesktopBrowserTestIDs = {
  strip: 'browser-tab-strip',
  tab: (id: string) => `browser-tab-${id}`,
  startTab: 'browser-start-tab',
  newTab: DiscoveryTestIDs.newTabButton,
  menuItem: (name: string) => `browser-tab-menu-${name}`,
  back: DiscoveryTestIDs.browserBackButton,
  forward: DiscoveryTestIDs.browserForwardButton,
  refresh: DiscoveryTestIDs.browserRefreshButton,
  address: 'browser-bar-address',
  risk: 'browser-bar-site-info',
  disconnect: 'action-list-item-disconnect',
  network: 'browser-bar-site-network',
  account: 'browser-bar-site-account',
  accounts: 'browser-bar-site-accounts',
  siteMenu: 'browser-bar-site-menu',
  viewInWallet: 'browser-bar-view-in-wallet',
  switchAccount: 'browser-bar-switch-account',
  translate: 'browser-bar-translate',
  bookmark: 'action-header-item-bookmark',
} as const;
