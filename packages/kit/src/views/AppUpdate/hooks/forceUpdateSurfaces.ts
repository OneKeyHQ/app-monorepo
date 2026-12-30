import { rootNavigationRef } from '@onekeyhq/components';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  EAppUpdateRoutes,
  EModalRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import { createHeldFlagStore } from '@onekeyhq/shared/src/utils/createHeldFlagStore';

import type { NavigationState } from '@react-navigation/core';

const downloadTransition = createHeldFlagStore();
export const holdForceUpdateForDownload = downloadTransition.acquire;

export type IMountedForceUpdateListener = {
  isForceUpdate: boolean;
  routeKey?: string;
  onRemoteResponse: (response: IAppUpdateInfo) => void;
  onContactSupport: () => void;
};

export const mountedForceUpdateListeners =
  new Set<IMountedForceUpdateListener>();

type IRoute = Partial<NavigationState['routes'][number]>;

function getChildRoute({ state, params }: IRoute): IRoute | undefined {
  if (state) return state.routes[state.index ?? 0];
  const target = params as { screen?: string; params?: object } | undefined;
  return target?.screen
    ? { name: target.screen, params: target.params }
    : undefined;
}

export function isForceUpdateUiActive() {
  if (downloadTransition.isHeld()) return true;
  const mounted = Array.from(mountedForceUpdateListeners);
  if (mounted.some((listener) => listener.isForceUpdate)) return true;

  // A lazy screen can be reset before it mounts. Once mounted, its live
  // whitelist decision takes precedence over the original route params.
  const routes = rootNavigationRef?.current?.getRootState()?.routes ?? [];
  return routes.some((root) => {
    const { name } = root;
    if (name !== ERootRoutes.Modal && name !== ERootRoutes.iOSFullScreen) {
      return false;
    }
    const modal = getChildRoute(root);
    if (modal?.name !== EModalRoutes.AppUpdateModal) return false;
    const page = getChildRoute(modal);
    if (!page) return false;
    const { name: screen, key, params } = page;
    const isUpdatePage =
      screen === EAppUpdateRoutes.UpdatePreview ||
      screen === EAppUpdateRoutes.DownloadVerify;
    return (
      isUpdatePage &&
      (params as { isForceUpdate?: boolean } | undefined)?.isForceUpdate ===
        true &&
      !mounted.some((listener) => key && listener.routeKey === key)
    );
  });
}
