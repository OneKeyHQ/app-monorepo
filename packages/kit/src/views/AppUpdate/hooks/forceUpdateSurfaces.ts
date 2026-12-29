import { rootNavigationRef } from '@onekeyhq/components';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  EAppUpdateRoutes,
  EModalRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

export type IMountedForceUpdateListener = {
  isForceUpdate: boolean;
  routeKey?: string;
  onRemoteResponse: (response: IAppUpdateInfo) => void;
  onContactSupport: () => void;
};

export const mountedForceUpdateListeners =
  new Set<IMountedForceUpdateListener>();

type IForceUpdateRoute = {
  key?: string;
  name: string;
  params?: unknown;
  state?: {
    index?: number;
    routes: readonly IForceUpdateRoute[];
  };
};

function getChildRoute(
  route: IForceUpdateRoute,
): IForceUpdateRoute | undefined {
  if (route.state) {
    return route.state.routes[route.state.index ?? 0];
  }
  const target = route.params as
    | { screen?: string; params?: unknown }
    | undefined;
  return target?.screen
    ? { name: target.screen, params: target.params }
    : undefined;
}

export function isForceUpdateUiActive() {
  const mounted = Array.from(mountedForceUpdateListeners);
  if (mounted.some((listener) => listener.isForceUpdate)) return true;

  // A lazy screen can be reset before it mounts. Once mounted, its live
  // whitelist decision takes precedence over the original route params.
  const routes = rootNavigationRef?.current?.getRootState()?.routes;
  return (
    routes?.some((root) => {
      if (
        root.name !== ERootRoutes.Modal &&
        root.name !== ERootRoutes.iOSFullScreen
      ) {
        return false;
      }
      const modal = getChildRoute(root);
      if (modal?.name !== EModalRoutes.AppUpdateModal) return false;
      const page = getChildRoute(modal);
      if (
        page?.name !== EAppUpdateRoutes.UpdatePreview &&
        page?.name !== EAppUpdateRoutes.DownloadVerify
      ) {
        return false;
      }
      return (
        (page.params as { isForceUpdate?: boolean } | undefined)
          ?.isForceUpdate === true &&
        !mounted.some((listener) => page.key && listener.routeKey === page.key)
      );
    }) ?? false
  );
}
