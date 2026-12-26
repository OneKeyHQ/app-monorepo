// PROTO(wide-sidebar) — the tools to check the window's real frame with (../DesktopFrame), dev-only: its structure lines, the
// page of components, and a switch between the two ways accounts go together. The window without them: run
// `localStorage.$$ws_prototypes = 'off'` in the console and reload.
// Imported once from PortalBodyContainer/WebPageTabBar.desktop.tsx.
// To remove: delete this folder, and that import.
import { useLayoutEffect } from 'react';

import type { IDesktopSidebarProps } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopLeftSideBar.desktop';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { openedOn } from '../DesktopFrame/places';
import { Sidebar } from '../DesktopFrame/Sidebar';

import { DevTabs } from './DevTabs';
import { Lines, LinesPanel } from './Lines';
import { ModePicker } from './ModePicker';
import { Sink } from './sink';
import { useProto } from './store';
import { putStyles } from './styles';

import type { IPlaceRoute } from '../DesktopFrame/places';
import type { ISidebarParts } from '../DesktopFrame/Sidebar';

// Over the page: the page of components, or only the lines.
const BROWSER = new Set<string>([
  ETabRoutes.Discovery,
  ETabRoutes.MultiTabBrowser,
]);
function OverPage({ route }: { route: IPlaceRoute }) {
  const { sink } = useProto();
  if (sink) return <Sink />;
  const isBrowser = !openedOn(route) && BROWSER.has(route.name);
  return (
    <div className="ws-page" data-browser={isBrowser ? '' : undefined}>
      <Lines group="page" />
    </div>
  );
}

function Beside({ route }: { route: IPlaceRoute }) {
  return (
    <>
      <span className="ws-blank-anchor">
        <OverPage route={route} />
      </span>
      <Lines group="header" />
      <LinesPanel />
      <ModePicker route={route} />
    </>
  );
}

function Over() {
  return (
    <>
      <DevTabs />
      <Lines group="sidebar" />
    </>
  );
}

const PARTS: ISidebarParts = {
  Over,
  Beside,
};

function Host(props: IDesktopSidebarProps) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-ws', true);
    return () => root.removeAttribute('data-ws');
  }, []);
  return <Sidebar {...props} parts={PARTS} />;
}

const isOn =
  platformEnv.isDev &&
  platformEnv.isDesktop &&
  localStorage.getItem('$$ws_prototypes') !== 'off';
if (isOn) {
  putStyles();
}

export const ProtoSidebar = isOn ? Host : undefined;
