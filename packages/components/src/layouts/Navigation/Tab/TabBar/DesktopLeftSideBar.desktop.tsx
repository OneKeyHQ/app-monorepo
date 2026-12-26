// PROTO(wide-sidebar) — dev-only mount for the wide sidebar of the exploration space. Delete this file with
// packages/kit/src/components/ProtoWideSidebar; the shipped sidebar stays in DesktopLeftSideBar.tsx.
import type { ComponentProps, ComponentType } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { DesktopLeftSideBar as CurrentSideBar } from './DesktopLeftSideBar.tsx';

type IProps = ComponentProps<typeof CurrentSideBar>;

export function DesktopLeftSideBar(props: IProps) {
  const Proto = platformEnv.isDev
    ? (globalThis as { $$protoWideSidebar?: ComponentType<IProps> })
        .$$protoWideSidebar
    : undefined;
  return Proto ? <Proto {...props} /> : <CurrentSideBar {...props} />;
}
