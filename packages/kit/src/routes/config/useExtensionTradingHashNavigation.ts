import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { findFocusedRoute, getActionFromState } from '@react-navigation/core';
import { CommonActions, StackActions } from '@react-navigation/native';

import { rootNavigationRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabEarnRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  getExpandTabHashPath,
  isExpandTabTradingPath,
  registerExpandedTabCandidate,
} from '@onekeyhq/shared/src/utils/extensionExpandTabLookup';
import {
  getEarnExpandTabRequest,
  getWalletExpandTabIdentity,
  isWalletExpandTabTarget,
  walletExpandTabRoutes,
} from '@onekeyhq/shared/src/utils/extensionExpandTabTargets';

import { getStateFromPath } from './getStateFromPath';

import type { LinkingOptions } from '@react-navigation/native';

function getActiveMainTabs() {
  const navigation = rootNavigationRef.current;
  if (!navigation?.isReady()) return undefined;
  const root = navigation.getRootState();
  const main = root?.routes[0];
  const active = root?.routes[root.index]?.name;
  if (
    main?.name === ERootRoutes.Main &&
    (active === ERootRoutes.Main || active === ERootRoutes.Modal)
  ) {
    return main.state;
  }
  return undefined;
}

function getMountedEarnHandoff() {
  const tabs = getActiveMainTabs();
  const tab = tabs?.routes[tabs.index ?? 0];
  const stack = tab?.state;
  if (tab?.name !== ETabRoutes.Earn || !stack?.key) return undefined;
  const index = stack.index ?? 0;
  const current = stack.routes[index];
  const onPositions = current?.name === ETabEarnRoutes.EarnPositions;
  const route = onPositions ? stack.routes[index - 1] : current;
  if (!route?.path) return undefined;

  // The original path remains on the mounted route when EarnHome clears its
  // consumed params and an offers modal or portfolio changes the visible URL.
  const request = getEarnExpandTabRequest(route.path);
  if (!request) return undefined;
  let expected = ETabEarnRoutes.EarnHome;
  if (request.path.startsWith('/earn/')) {
    expected = ETabEarnRoutes.EarnProtocolDetailsShare;
  } else if (request.path.startsWith('/borrow/')) {
    expected = ETabEarnRoutes.BorrowReserveDetailsShare;
  }
  if (
    route.name !== expected ||
    (onPositions && request.params.get('tab') !== 'portfolio')
  )
    return undefined;
  return { route, request, stackKey: stack.key, onPositions };
}

function readExpandedTabCandidate() {
  const { hash } = globalThis.location;
  const path = getExpandTabHashPath(hash);
  const trading = isExpandTabTradingPath(path);
  const atRoot = !hash || hash === '#/';
  const navigation = rootNavigationRef.current;
  if (!navigation?.isReady()) return trading ? 'trading' : undefined;

  const root = navigation.getRootState();
  const mainTabs = getActiveMainTabs();
  if (!trading && mainTabs) {
    const route = findFocusedRoute(mainTabs);
    for (const candidate of Object.keys(walletExpandTabRoutes)) {
      if (
        isWalletExpandTabTarget(candidate) &&
        route?.name === walletExpandTabRoutes[candidate] &&
        (atRoot || path === `/${candidate}` || path.startsWith('/modal/'))
      ) {
        const identity = getWalletExpandTabIdentity(route.params ?? {});
        return identity === undefined ? undefined : { candidate, identity };
      }
    }
    const earn = getMountedEarnHandoff();
    if (earn)
      return { candidate: 'earn' as const, identity: earn.request.identity };
  }
  if (root?.routes.length !== 1 || root.routes[0]?.name !== ERootRoutes.Main) {
    return undefined;
  }
  const route = navigation.getCurrentRoute()?.name;
  if (
    (trading || atRoot) &&
    (route === ETabMarketRoutes.TabMarket ||
      route === ETabRoutes.Perp ||
      route === ETabRoutes.WebviewPerpTrade)
  ) {
    return 'trading';
  }
  if (route === ETabHomeRoutes.TabHome) {
    if (trading) return 'trading';
    if (atRoot) return 'idle';
  }
  return undefined;
}

function getEarnHandoffToReplay(hash: string) {
  const incoming = getEarnExpandTabRequest(hash.slice(1));
  if (!incoming) return undefined;
  const mounted = getMountedEarnHandoff();
  if (!mounted || mounted.request.identity !== incoming.identity)
    return undefined;
  const current = mounted.route.params as { openAt?: unknown } | undefined;
  return incoming.openAt === Number(current?.openAt) ? undefined : mounted;
}

function replayEarnHandoff(
  hash: string,
  config: NonNullable<
    LinkingOptions<Record<string, object | undefined>>['config']
  >,
) {
  const handoff = getEarnHandoffToReplay(hash);
  if (!handoff) return;
  const { route, stackKey, onPositions } = handoff;
  const state = getStateFromPath(hash.slice(1), config);
  const target = state && findFocusedRoute(state);
  const params = target?.params;
  if (target?.name !== route.name || !params) return;

  rootNavigationRef.current?.dispatch({
    ...(onPositions
      ? StackActions.popTo(ETabEarnRoutes.EarnHome, params)
      : CommonActions.setParams(params)),
    source: route.key,
    target: stackKey,
  });
}

export function useExtensionTradingHashNavigation(
  config: LinkingOptions<Record<string, object | undefined>>['config'],
  initialSyncComplete: RefObject<boolean>,
) {
  const scheduleSync = useRef<() => void>(undefined);

  useEffect(() => {
    if (platformEnv.isExtensionUiExpandTab) {
      return registerExpandedTabCandidate(readExpandedTabCandidate);
    }
  }, []);

  useEffect(() => {
    if (!platformEnv.isExtensionUiExpandTab || !config) return;

    let disposed = false;
    let scheduled = false;
    const sync = () => {
      if (scheduled) return;
      scheduled = true;
      // Run after React Navigation's mount effects and coalesce the initial
      // check, onReady and hashchange if they arrive in the same turn.
      queueMicrotask(() => {
        scheduled = false;
        const navigation = rootNavigationRef.current;
        if (disposed || !navigation?.isReady()) return;

        initialSyncComplete.current = true;
        const { hash } = globalThis.location;
        const path = getExpandTabHashPath(hash);
        if (!isExpandTabTradingPath(path)) {
          replayEarnHandoff(hash, config);
          return;
        }
        if (readExpandedTabCandidate() !== 'trading') {
          return;
        }

        const state = getStateFromPath(path, config);
        if (!state) return;
        const target = findFocusedRoute(state);
        const current = navigation.getCurrentRoute();
        if (
          !target ||
          target.name === ERootRoutes.NotFound ||
          target.name === current?.name
        ) {
          return;
        }
        const action = getActionFromState(state, config);
        if (action) navigation.dispatch(action);
      });
    };
    const handlePopState = (event: PopStateEvent) => {
      const historyState: unknown = event.state;
      if (
        (historyState === null || historyState === undefined) &&
        getEarnHandoffToReplay(globalThis.location.hash)
      ) {
        // A new fragment can fire popstate before hashchange. Keep Linking's
        // history handler from resetting the navigator for this same route.
        event.stopImmediatePropagation();
        sync();
      }
    };

    scheduleSync.current = sync;
    globalThis.addEventListener('popstate', handlePopState, true);
    globalThis.addEventListener('hashchange', sync);
    sync();
    return () => {
      disposed = true;
      scheduleSync.current = undefined;
      globalThis.removeEventListener('popstate', handlePopState, true);
      globalThis.removeEventListener('hashchange', sync);
    };
  }, [config, initialSyncComplete]);

  return useCallback(() => scheduleSync.current?.(), []);
}
