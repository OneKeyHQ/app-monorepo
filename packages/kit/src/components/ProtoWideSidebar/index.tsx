// PROTO(wide-sidebar) — exploration space, dev-only. The wide sidebar is settled (12-21) and shows here without a
// Current | New switch; today's sidebar stays the shipped one until the team has seen the new one.
// Imported once from PortalBodyContainer/WebPageTabBar.desktop.tsx.
// To remove: delete this folder, that import, TabBar/DesktopLeftSideBar.desktop.tsx and the app.ts blocks.
import { useLayoutEffect } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { takeSearch } from './search';
import { Sidebar } from './Sidebar';
import { applyCssVars } from './store';
import { putStyles } from './styles';

import type { ISidebarProps } from './Sidebar';

function Host(props: ISidebarProps) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-ws', true);
    return () => root.removeAttribute('data-ws');
  }, []);
  return <Sidebar {...props} />;
}

if (platformEnv.isDev && platformEnv.isDesktop) {
  (globalThis as { $$protoWideSidebar?: typeof Host }).$$protoWideSidebar =
    Host;
  putStyles();
  applyCssVars();
  takeSearch();
}
