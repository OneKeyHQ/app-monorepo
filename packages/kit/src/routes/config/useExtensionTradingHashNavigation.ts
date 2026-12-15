import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { findFocusedRoute, getActionFromState } from '@react-navigation/core';

import { rootNavigationRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  getExpandTabHashPath,
  isExpandTabTradingPath,
  registerExpandedTabCandidate,
} from '@onekeyhq/shared/src/utils/extensionExpandTabLookup';

import { getStateFromPath } from './getStateFromPath';

import type { LinkingOptions } from '@react-navigation/native';

function readExpandedTabCandidate() {
  const { hash } = globalThis.location;
  const trading = isExpandTabTradingPath(getExpandTabHashPath(hash));
  const atRoot = !hash || hash === '#/';
  const navigation = rootNavigationRef.current;
  if (!navigation?.isReady()) return trading ? 'trading' : undefined;

  const root = navigation.getRootState();
  const main = root?.routes[0];
  const mainState = main?.state;
  if (atRoot && main?.name === ERootRoutes.Main && mainState) {
    const route = findFocusedRoute(mainState);
    if (route && !Object.keys(route.params ?? {}).length) {
      switch (route.name) {
        case ETabHomeRoutes.TabHomeApprovalList:
          return 'approval-list';
        case ETabHomeRoutes.TabHomeBulkSendAddressesInput:
          return 'bulk-send-addresses';
        case ETabHomeRoutes.TabHomeDustSweep:
          return 'dust-sweep';
        default:
          break;
      }
    }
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
        const path = getExpandTabHashPath(globalThis.location.hash);
        if (
          !isExpandTabTradingPath(path) ||
          readExpandedTabCandidate() !== 'trading'
        ) {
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

    scheduleSync.current = sync;
    globalThis.addEventListener('hashchange', sync);
    sync();
    return () => {
      disposed = true;
      scheduleSync.current = undefined;
      globalThis.removeEventListener('hashchange', sync);
    };
  }, [config, initialSyncComplete]);

  return useCallback(() => scheduleSync.current?.(), []);
}
