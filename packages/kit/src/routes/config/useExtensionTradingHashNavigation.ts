import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { findFocusedRoute, getActionFromState } from '@react-navigation/core';
import { CommonActions, StackActions } from '@react-navigation/native';

import { rootNavigationRef } from '@onekeyhq/components';
import {
  EARN_HOME_HANDOFF_IDENTITY,
  getEarnHomeOffersRequest,
} from '@onekeyhq/kit/src/views/Earn/EarnHome.utils';
import { USD_AI_USDC_PAY_KEY } from '@onekeyhq/kit/src/views/Earn/utils/usdAiOtherStrategy';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalStakingRoutes,
  ERootRoutes,
  ETabEarnRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  type IModalStakingParamList,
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

import type { LinkingOptions, NavigationState } from '@react-navigation/native';

function getActiveMainTabs(root: NavigationState | undefined) {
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

function matchesActiveEarnOffers(
  modal: NavigationState['routes'][number]['state'],
  request: NonNullable<ReturnType<typeof getEarnExpandTabRequest>>,
) {
  const staking =
    modal?.index === undefined ? undefined : modal.routes[modal.index];
  if (staking?.name !== EModalRoutes.StakingModal) return false;
  const stack = staking.state;
  const leaf =
    stack?.index === undefined ? undefined : stack.routes[stack.index];
  if (leaf?.name !== EModalStakingRoutes.ManagePosition || leaf.state) {
    return false;
  }

  const requested = getEarnHomeOffersRequest({
    ...Object.fromEntries(request.params),
    openAt: request.openAt,
  });
  const params = leaf.params as
    | IModalStakingParamList[EModalStakingRoutes.ManagePosition]
    | undefined;
  const offers = params?.earnOffers;
  return (
    requested !== undefined &&
    params?.tab === 'deposit' &&
    params.provider === '' &&
    !!offers &&
    typeof offers === 'object' &&
    !Array.isArray(offers) &&
    params.symbol === requested.symbol &&
    params.networkId === requested.networkId &&
    params.tokenImageUri === requested.logoURI &&
    offers.offerKey === requested.offerKey &&
    (offers.allNetworks ?? false) === requested.allNetworks &&
    (offers.guide ?? false) === (requested.guide ?? false) &&
    offers.payKey === (requested.payUsdc ? USD_AI_USDC_PAY_KEY : undefined) &&
    !offers.offerOnly &&
    !offers.assetClass &&
    !offers.assetPick &&
    !offers.draftOwner &&
    !offers.fromVaultPage &&
    params.utm?.utmSource === requested.utm?.utmSource &&
    params.utm?.utmMedium === requested.utm?.utmMedium &&
    params.utm?.utmCampaign === requested.utm?.utmCampaign
  );
}

function getMountedEarnHandoff(root: NavigationState | undefined) {
  const tabs = getActiveMainTabs(root);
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
  const active = root?.routes[root.index];
  const canReuse =
    active?.name === ERootRoutes.Main ||
    (request.path === '/defi' &&
      !onPositions &&
      matchesActiveEarnOffers(active?.state, request));
  return { route, request, stackKey: stack.key, onPositions, canReuse };
}

function readExpandedTabCandidate() {
  const { hash } = globalThis.location;
  const path = getExpandTabHashPath(hash);
  const trading = isExpandTabTradingPath(path);
  const atRoot = !hash || hash === '#/';
  const navigation = rootNavigationRef.current;
  if (!navigation?.isReady()) return trading ? 'trading' : undefined;

  const root = navigation.getRootState();
  const mainTabs = getActiveMainTabs(root);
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
    const earn = getMountedEarnHandoff(root);
    if (earn?.canReuse)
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

function getMountedEarnHandoffForHash(hash: string) {
  const incoming = getEarnExpandTabRequest(hash.slice(1));
  const navigation = rootNavigationRef.current;
  if (!incoming || !navigation?.isReady()) return undefined;
  const mounted = getMountedEarnHandoff(navigation.getRootState());
  if (!mounted || mounted.request.identity !== incoming.identity)
    return undefined;
  const current = mounted.route.params as { openAt?: unknown } | undefined;
  return {
    ...mounted,
    isNewRequest: incoming.openAt !== Number(current?.openAt),
  };
}

function replayEarnHandoff(
  hash: string,
  config: NonNullable<
    LinkingOptions<Record<string, object | undefined>>['config']
  >,
) {
  const handoff = getMountedEarnHandoffForHash(hash);
  if (!handoff?.canReuse || !handoff.isNewRequest) return;
  const { route, request, stackKey, onPositions } = handoff;
  const state = getStateFromPath(hash.slice(1), config);
  const target = state && findFocusedRoute(state);
  const params = target?.params;
  if (target?.name !== route.name || !params) return;

  // The mounted home may still have params from an in-app breadcrumb.
  const setParams =
    request.identity === EARN_HOME_HANDOFF_IDENTITY
      ? CommonActions.replaceParams
      : CommonActions.setParams;
  rootNavigationRef.current?.dispatch({
    ...(onPositions
      ? StackActions.popTo(ETabEarnRoutes.EarnHome, params)
      : setParams(params)),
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
        getMountedEarnHandoffForHash(globalThis.location.hash)
      ) {
        // A fragment can arrive after the foreground changes. Let only the
        // replay check handle it so Linking cannot reset the mounted form.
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
