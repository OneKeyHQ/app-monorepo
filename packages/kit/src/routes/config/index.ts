/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { useMemo, useRef } from 'react';

import { getPathFromState as getPathFromStateDefault } from '@react-navigation/core';
import { createURL } from 'expo-linking';
import { useIntl } from 'react-intl';

import {
  type INavigationContainerProps,
  rootNavigationRef,
  useRouterEventsRef,
} from '@onekeyhq/components';
import { OAUTH_CALLBACK_WEB_PATH } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalStakingRoutes,
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  ETabSwapRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  getExpandTabHashPath,
  isExpandTabTradingPath,
} from '@onekeyhq/shared/src/utils/extensionExpandTabLookup';
import { getEarnExpandTabRequest } from '@onekeyhq/shared/src/utils/extensionExpandTabTargets';
import { getExtensionIndexHtml } from '@onekeyhq/shared/src/utils/extUtils';
import { marketTokenPreviewRouteConfig } from '@onekeyhq/shared/src/utils/marketTokenPreviewRoute';
import type { IScreenPathConfig } from '@onekeyhq/shared/src/utils/routeUtils';
import { buildAllowList } from '@onekeyhq/shared/src/utils/routeUtils';

import { usePerpTabConfig } from '../../hooks/usePerpTabConfig';
import { rootRouter, useRootRouter } from '../router';

import {
  getColdStartOnboardingInitialState,
  isColdStartOnboardingRoute,
  useColdStart,
} from './coldStartOnboardingState';
import { registerDeepLinking } from './deeplink';
import { earnManagePositionRouteConfig } from './earnManagePositionRoute';
import { getStateFromPath } from './getStateFromPath';
import { captureAndReportLoggerUtmParamsFromUrl } from './loggerUtmParams';
import { getUrlAccountHistoryBackRouteKey } from './urlAccountHistory';
import { useExtensionTradingHashNavigation } from './useExtensionTradingHashNavigation';
import {
  clearWebRouteNotFoundState,
  getWebDappAllowListRule,
  getWebDappUrlFallback,
  normalizeMarketTokenDetailPath,
  shouldPreserveUnmatchedWebUrl,
  syncWebRouteNotFoundState,
} from './webDappUrlFallback';

import type { LinkingOptions } from '@react-navigation/native';

const routerPrefix = createURL('/');

interface IScreenRouterConfig {
  name: string;
  rewrite?: string;
  exact?: boolean;
  children?: IScreenRouterConfig[] | null;
}

const tabRouteNames: ReadonlySet<string> = new Set(Object.values(ETabRoutes));

const resolveScreens = (routes: IScreenRouterConfig[]) =>
  routes
    ? routes.reduce((prev, route) => {
        prev[route.name] = {
          path: route.rewrite ? route.rewrite : route.name,
          exact: !!route.exact,
          ...([
            ETabMarketRoutes.MarketDetailV2,
            ETabMarketRoutes.MarketNativeDetail,
          ].some((name) => name === route.name)
            ? marketTokenPreviewRouteConfig
            : undefined),
          ...(route.name === EModalStakingRoutes.ManagePosition
            ? earnManagePositionRouteConfig
            : undefined),
          ...(route.name === ETabSwapRoutes.TabSwap
            ? {
                // React Navigation omits stringified undefined query params.
                stringify: {
                  swapPrefill: () => 'undefined',
                  swapTabNavigationId: () => 'undefined',
                },
                parse: {
                  swapPrefill: () => undefined,
                  swapTabNavigationId: () => undefined,
                },
              }
            : undefined),
        };
        const config = Array.isArray(route.children)
          ? route.children
          : undefined;
        if (config) {
          prev[route.name].screens = resolveScreens(config);
          if (config.length > 0 && tabRouteNames.has(route.name)) {
            prev[route.name].initialRouteName = config[0].name;
          }
        }

        return prev;
      }, {} as IScreenPathConfig)
    : undefined;
const extHtmlFileUrl = `/${getExtensionIndexHtml()}`;
const ROOT_PATH = platformEnv.isExtension ? extHtmlFileUrl : '/';

const MODAL_PATH = `/${ERootRoutes.Modal}`;
const FULL_SCREEN_MODAL_PATH = `/${ERootRoutes.iOSFullScreen}`;
const FULL_SCREEN_PUSH_PATH = `/${ERootRoutes.FullScreenPush}`;

// Compare ignoring trailing slashes: the Supabase redirect lands on
// '/oauth_callback_web/?code=...' while getPathFromState later re-syncs the
// URL without the trailing slash.
const OAUTH_CALLBACK_WEB_PATH_NORMALIZED = OAUTH_CALLBACK_WEB_PATH.replace(
  /\/+$/,
  '',
);
const isOAuthCallbackWebPath = (path: string) => {
  const pathPart = path.split('?')[0] || '';
  return pathPart.replace(/\/+$/, '') === OAUTH_CALLBACK_WEB_PATH_NORMALIZED;
};

const onGetStateFromPath = (path: string, options?: any) => {
  captureAndReportLoggerUtmParamsFromUrl(path);
  if (platformEnv.isWeb) {
    captureAndReportLoggerUtmParamsFromUrl(globalThis.location.href);
  }
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('getStateFromPath', `path="${path}"`);
  }
  // OAuth popup callback (web): resolve the path as-is so the redirect query
  // (?code=...&onekey_oauth_state=...) is never touched by the referral `?r=`
  // or WebDappMode landing rewrites below — the opener window polls
  // popup.location.href to read the authorization code.
  if (platformEnv.isWeb && isOAuthCallbackWebPath(path)) {
    return getStateFromPath(path, options);
  }
  // Web platform: rewrite ?r= referral parameter to /r/{code}/app/{page} format
  if (platformEnv.isWeb) {
    const [pathPart, queryPart] = path.split('?');
    if (queryPart) {
      const searchParams = new URLSearchParams(queryPart);
      const referralCode = searchParams.get('r');
      if (referralCode) {
        const pagePath = pathPart.replace(/^\//, '').replace(/\/$/, '');
        const rewrittenPath = pagePath
          ? `/r/${referralCode}/app/${pagePath}`
          : `/r/${referralCode}/app`;
        return getStateFromPath(rewrittenPath, options);
      }
    }
  }
  // WebDappMode: rewrite "/" to "/market" so Market tab is the landing page
  if (platformEnv.isWebDappMode && (path === '/' || path === '')) {
    const result = getStateFromPath('/market', options);
    if (process.env.NODE_ENV !== 'production') {
      const mainState = result?.routes?.[0]?.state;
      debugLandingLog(
        'getStateFromPath result',
        `rewrite "/" -> "/market", tabRoutes=${JSON.stringify(mainState?.routes?.map((r: any) => r.name))}, stateIndex=${mainState?.index}`,
      );
    }
    return result;
  }
  const result = getStateFromPath(path, options);
  if (platformEnv.isWeb) {
    syncWebRouteNotFoundState({ path, state: result });
  }
  if (process.env.NODE_ENV !== 'production') {
    const mainState = result?.routes?.[0]?.state;
    debugLandingLog(
      'getStateFromPath result',
      `path="${path}", tabRoutes=${JSON.stringify(mainState?.routes?.map((r: any) => r.name))}, stateIndex=${mainState?.index}`,
    );
  }
  return result;
};

const useBuildLinking = () => {
  const initialExpandTabHashSyncComplete = useRef(false);
  const routes = useRootRouter();
  const { perpDisabled, perpTabShowWeb } = usePerpTabConfig();
  const linking = useMemo<
    LinkingOptions<Record<string, object | undefined>>
  >(() => {
    const screenHierarchyConfig = resolveScreens(routes);
    if (!screenHierarchyConfig) {
      return {
        prefixes: [routerPrefix],
        enabled: platformEnv.isExtensionUiExpandTab ? false : undefined,
      };
    }
    const allowList = buildAllowList(
      screenHierarchyConfig || {},
      perpDisabled,
      perpTabShowWeb,
    );
    const allowListKeys = Object.keys(allowList);
    return {
      enabled: true,

      // ****** Dangerously, DO NOT add any prefix here, it will expose all route url to deeplink ******
      // prefixes: [routerPrefix, ONEKEY_APP_DEEP_LINK, WALLET_CONNECT_DEEP_LINK],
      prefixes: [],

      getStateFromPath: onGetStateFromPath,
      getHistoryBackRouteKey: platformEnv.isExtensionUiExpandTab
        ? getUrlAccountHistoryBackRouteKey
        : undefined,
      /**
       * Only change url at whitelist routes, or return home page
       */
      getPathFromState(state, options) {
        if (
          platformEnv.isExtensionUiExpandTab &&
          !initialExpandTabHashSyncComplete.current
        ) {
          const { hash } = globalThis.location;
          if (
            isExpandTabTradingPath(getExpandTabHashPath(hash)) ||
            getEarnExpandTabRequest(hash.slice(1))
          ) {
            // Linking can sync the initial navigation state before onReady.
            // Keep a newer handoff hash available for the startup check.
            return `${extHtmlFileUrl}${hash}`;
          }
        }
        // OAuth popup callback (web): while the popup sits on
        // OAUTH_CALLBACK_WEB_PATH with a `?code=` query, never let any
        // navigation-state change (e.g. an auto-opened modal) rewrite the
        // browser URL — the opener window polls popup.location.href to read
        // the authorization code and closes the popup itself. The normal case
        // is already covered by the OAuthCallbackWeb allowList rule; this is
        // a guard against unrelated state changes racing the poller.
        if (
          platformEnv.isWeb &&
          isOAuthCallbackWebPath(globalThis.location?.pathname || '') &&
          (globalThis.location?.search || '').includes('code=')
        ) {
          return `${globalThis.location.pathname}${globalThis.location.search}`;
        }
        // Safari invokes the App Clip with the original page URL. Keep the
        // exact short-link parameters while the web landing page is focused.
        if (
          platformEnv.isWeb &&
          globalThis.location?.pathname === '/clip/market' &&
          state.routes[state.index ?? state.routes.length - 1]?.name ===
            ERootRoutes.AppClipMarketWeb
        ) {
          return `${globalThis.location.pathname}${globalThis.location.search}`;
        }
        const defaultPath = normalizeMarketTokenDetailPath(
          getPathFromStateDefault(state, options),
        );
        const defaultPathWithoutQuery = (defaultPath.split('?')[0] || '')
          .replace(FULL_SCREEN_MODAL_PATH, MODAL_PATH)
          .replace(FULL_SCREEN_PUSH_PATH, MODAL_PATH);

        const rule = getWebDappAllowListRule({
          allowList,
          allowListKeys,
          path: defaultPathWithoutQuery,
        });

        if (process.env.NODE_ENV !== 'production') {
          const mainRoute = state?.routes?.[state?.index ?? 0];
          const tabState = mainRoute?.state;
          const tabIndex = tabState?.index ?? 0;
          // eslint-disable-next-line @typescript-eslint/no-shadow
          const tabRouteNames =
            tabState?.routeNames ?? tabState?.routes?.map((r: any) => r.name);
          const activeTab = tabRouteNames?.[tabIndex];
          const tabHistory = (tabState as any)?.history?.map(
            (h: any) => h.key?.split('-')?.[0] || h.type,
          );
          debugLandingLog(
            'getPathFromState',
            `defaultPath="${defaultPath}", matched=${!!rule?.showUrl}, activeTab=${activeTab}, tabIndex=${tabIndex}, tabRoutes=${JSON.stringify(tabRouteNames)}, tabHistory=${JSON.stringify(tabHistory)}`,
          );
        }

        if (!rule?.showUrl) {
          if (
            platformEnv.isWeb &&
            shouldPreserveUnmatchedWebUrl({
              currentPath: globalThis.location?.pathname,
              unmatchedPath: (globalThis as Record<string, unknown>)
                .__onekeyWebUnmatchedPath as string | undefined,
            })
          ) {
            return `${globalThis.location.pathname}${globalThis.location.search || ''}`;
          }
          if (platformEnv.isWebDappMode) {
            return getWebDappUrlFallback({
              allowList,
              allowListKeys,
              currentPath: globalThis.location?.pathname,
              currentSearch: globalThis.location?.search,
            });
          }
          return ROOT_PATH;
        }

        if (platformEnv.isWeb) {
          clearWebRouteNotFoundState();
        }

        const newPath = rule?.showParams
          ? defaultPath
          : defaultPathWithoutQuery;
        // keep manifest url with html file
        if (platformEnv.isExtension) {
          /*
          check chrome.webRequest.onBeforeRequest
           /ui-expand-tab.html/#/   not working for Windows Chrome
           /ui-expand-tab.html#/    works fine
          */
          if (newPath === '/' && globalThis.location.href.endsWith('#/')) {
            // fix the scenarios of /#, #/, and /#/
            return extHtmlFileUrl;
          }
          return `${extHtmlFileUrl}#${newPath}`;
        }

        return newPath;
      },
      config: {
        initialRouteName: ERootRoutes.Main,
        screens: {
          ...screenHierarchyConfig,
          // custom route with path params needs to be defined at last
          NotFound: '*',
        },
      },
    };
  }, [perpDisabled, perpTabShowWeb, routes]);

  const onReady = useExtensionTradingHashNavigation(
    linking.config,
    initialExpandTabHashSyncComplete,
  );
  return { linking, onReady };
};

const TAB_TITLE_TRANSLATION_MAP: Record<ETabRoutes, ETranslations | null> = {
  [ETabRoutes.Home]: null,
  [ETabRoutes.Market]: ETranslations.global_market,
  [ETabRoutes.Discovery]: ETranslations.global_discover,
  [ETabRoutes.Earn]: ETranslations.global_earn,
  [ETabRoutes.Swap]: ETranslations.global_trade,
  [ETabRoutes.Perp]: ETranslations.global_perp,
  [ETabRoutes.WebviewPerpTrade]: ETranslations.global_perp,
  [ETabRoutes.MultiTabBrowser]: ETranslations.global_browser,
  [ETabRoutes.Developer]: ETranslations.global_homescreen,
  [ETabRoutes.DeviceManagement]: ETranslations.global_homescreen,
  [ETabRoutes.ReferFriends]: ETranslations.sidebar_refer_a_friend,
  [ETabRoutes.BulkSend]: null,
  [ETabRoutes.SubPage]: null,
};

export const useRouterConfig = (seedColdStartOnboarding = false) => {
  const routerRef = useRouterEventsRef();
  const dispatchColdStart = useColdStart()?.dispatch;
  const { linking, onReady } = useBuildLinking();
  const intl = useIntl();

  return useMemo(() => {
    // Execute it before component mount.
    registerDeepLinking();
    return {
      routerConfig: rootRouter,
      containerProps: {
        onReady: platformEnv.isExtensionUiExpandTab ? onReady : undefined,
        documentTitle: {
          // The document title is the browser tab label on web only. On
          // desktop it becomes the native window title and on the extension
          // the popup title, so those keep the static title from the HTML
          // shell instead. See utils/documentTitleUtils.
          enabled: platformEnv.isWeb,
          formatter: (_options, _route) => {
            if (!platformEnv.isWebDappMode) {
              return 'OneKey';
            }

            const state = rootNavigationRef.current?.getRootState();
            if (!state) {
              return 'OneKey';
            }

            const rootState = state?.routes.find(
              ({ name }) => name === ERootRoutes.Main,
            )?.state;

            if (!rootState) {
              return 'OneKey';
            }

            const currentTabName = rootState?.routeNames
              ? (rootState?.routeNames?.[rootState?.index || 0] as ETabRoutes)
              : (rootState?.routes[0].name as ETabRoutes);

            const translationKey = TAB_TITLE_TRANSLATION_MAP[currentTabName];
            const tabTitle = translationKey
              ? intl.formatMessage({ id: translationKey })
              : '';

            return tabTitle ? `OneKey - ${tabTitle}` : 'OneKey';
          },
        },
        onStateChange: (state) => {
          if (
            seedColdStartOnboarding &&
            state &&
            !isColdStartOnboardingRoute(state.routes[state.index])
          ) {
            dispatchColdStart?.({
              type: 'interrupted',
              entry: 'launch-intent',
            });
          }
          if (process.env.NODE_ENV !== 'production') {
            const mainRoute = state?.routes?.[state?.index ?? 0];
            const tabState = mainRoute?.state;
            if (tabState) {
              const tabIndex = tabState?.index ?? 0;
              const activeTabName = (tabState?.routeNames ??
                tabState?.routes?.map((r: any) => r.name))?.[tabIndex];
              if (activeTabName === ETabRoutes.Home) {
                debugLandingLog(
                  'onStateChange',
                  `activeTab=${activeTabName}, tabIndex=${tabIndex}`,
                );
              }
            }
          }
          // Log navigation state changes for tab switch + push debugging
          if (platformEnv.isNative) {
            const mainRoute = state?.routes?.[state?.index ?? 0];
            const tabState = mainRoute?.state;
            if (tabState) {
              const tabIndex = tabState?.index ?? 0;
              const activeTab = tabState?.routes?.[tabIndex];
              const stackState = activeTab?.state;
              const topRoute =
                stackState?.routes?.[(stackState?.routes?.length ?? 1) - 1];
              if (
                activeTab?.name === ETabRoutes.Home &&
                stackState &&
                (stackState?.routes?.length ?? 0) > 1
              ) {
                defaultLogger.app.router.navStateChange({
                  tab: activeTab?.name,
                  stackDepth: stackState?.routes?.length ?? 0,
                  topRoute: topRoute?.name,
                });
              }
            }
          }
          routerRef.current.forEach((cb) => cb?.(state));
        },
        linking,
        initialState: seedColdStartOnboarding
          ? getColdStartOnboardingInitialState()
          : undefined,
      } as INavigationContainerProps,
    };
  }, [
    linking,
    onReady,
    routerRef,
    intl,
    seedColdStartOnboarding,
    dispatchColdStart,
  ]);
};
