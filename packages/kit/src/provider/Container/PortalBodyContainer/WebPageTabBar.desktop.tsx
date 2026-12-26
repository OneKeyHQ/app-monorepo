import type { ReactElement } from 'react';

import type { IDesktopSidebarProps } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopLeftSideBar.desktop';

import { Sidebar } from '../../../components/DesktopFrame/Sidebar';
// PROTO(wide-sidebar) — dev-only; remove with packages/kit/src/components/ProtoWideSidebar.
// oxlint-disable-next-line import-js/order
import { ProtoSidebar } from '../../../components/ProtoWideSidebar';

const Frame = ProtoSidebar ?? Sidebar;
// /PROTO(wide-sidebar)

// The desktop app's sidebar, which needs what only this package has: the components package hands this element what its
// sidebar is given (its DesktopLeftSideBar.desktop.tsx). The browser's tabs, for which it is named, are in the browser's
// own bar there (views/Discovery/desktop).
export function WebPageTabBar({
  sidebar,
}: {
  isExpanded?: boolean;
  sidebar?: IDesktopSidebarProps;
}): ReactElement | null {
  return sidebar ? <Frame {...sidebar} /> : null;
}
