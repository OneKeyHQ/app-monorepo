// The desktop app's sidebar needs the wallet's data, which this package cannot reach, so the element that already comes
// from there draws it (kit/src/provider/Container/PortalBodyContainer/WebPageTabBar.desktop.tsx).
import { cloneElement } from 'react';
import type { ComponentProps, ReactElement } from 'react';

import { putStyles } from '@onekeyhq/components/src/desktop/styles';

import type { DesktopLeftSideBar as SharedSideBar } from './DesktopLeftSideBar';

export type IDesktopSidebarProps = ComponentProps<typeof SharedSideBar>;

// Before anything of the frame is drawn.
putStyles();

export function DesktopLeftSideBar(props: IDesktopSidebarProps) {
  return cloneElement(
    props.webPageTabBar as ReactElement<{ sidebar?: IDesktopSidebarProps }>,
    { sidebar: props },
  );
}
