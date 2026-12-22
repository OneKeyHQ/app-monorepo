import { useMemo } from 'react';

import type { IStackNavigationOptions } from '@onekeyhq/components';
import type { IRootStackNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { OAUTH_CALLBACK_WEB_PATH } from '@onekeyhq/shared/src/consts/authConsts';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';

import {
  ConfirmSheetNavigator,
  FullScreenPushNavigator,
  IOSFullScreenNavigator,
  ModalNavigator,
  OnboardingNavigator,
  TradingViewNativeFullscreenPage,
  WebViewNavigator,
} from './LazyRootNavigators';
import {
  fullModalRouterPathConfig,
  fullScreenPushRouterPathConfig,
  modalRouterPathConfig,
  onboardingRouterV2PathConfig,
  webViewRouterPathConfig,
} from './routerPathConfig';
import { TabNavigator } from './Tab/Navigator';
import { useTabRouterConfig } from './Tab/router';
import { withOverlayPageHost } from './withOverlayPageHost';

const buildPermissionRouter = () => {
  const PromptWebDeviceAccessPage = LazyLoad(
    () =>
      import('@onekeyhq/kit/src/views/Permission/PromptWebDeviceAccessPage'),
  );
  return [
    platformEnv.isExtension
      ? {
          name: ERootRoutes.PermissionWebDevice,
          component: PromptWebDeviceAccessPage,
          rewrite: '/permission/web-device',
          exact: true,
        }
      : undefined,
  ].filter(Boolean);
};

// Web-only real route for the OAuth popup redirect. Supabase redirects the
// popup to `${origin}${OAUTH_CALLBACK_WEB_PATH}?code=...`; without a matching
// route the path falls into the `NotFound: '*'` wildcard and getPathFromState
// rewrites the URL to '/', stripping `?code=` before the opener window can
// poll it. Keep this off extension/desktop/native to avoid widening their
// deeplink/routing surface.
const buildOAuthCallbackWebRouter = () => {
  const OAuthCallbackWebPage = LazyLoad(
    () => import('@onekeyhq/kit/src/views/OAuthCallbackWeb'),
  );
  return [
    platformEnv.isWeb
      ? {
          name: ERootRoutes.OAuthCallbackWeb,
          component: OAuthCallbackWebPage,
          rewrite: OAUTH_CALLBACK_WEB_PATH,
          exact: true,
        }
      : undefined,
  ].filter(Boolean);
};

const buildAppClipMarketWebRouter = () => {
  const AppClipMarketWebPage = LazyLoad(
    () => import('@onekeyhq/kit/src/views/AppClipMarketWeb'),
  );
  return platformEnv.isWeb
    ? [
        {
          name: ERootRoutes.AppClipMarketWeb,
          component: AppClipMarketWebPage,
          rewrite: '/clip/market',
          exact: true,
        },
      ]
    : [];
};

export const rootRouter: IRootStackNavigatorConfig<ERootRoutes, any>[] = [
  {
    name: ERootRoutes.Main,
    component: withOverlayPageHost(TabNavigator),
    initialRoute: true,
  },
  {
    name: ERootRoutes.Onboarding,
    component: withOverlayPageHost(OnboardingNavigator),
    type: 'onboarding',
  },
  {
    name: ERootRoutes.Modal,
    component: withOverlayPageHost(ModalNavigator),
    type: 'modal',
    options: ({ route }): IStackNavigationOptions =>
      platformEnv.isNativeIOS &&
      !platformEnv.isNativeIOSPad &&
      !isFoldableIPhone() &&
      route.params?.tradingViewFullscreen === true
        ? { orientation: 'landscape' }
        : {},
  },
  {
    name: ERootRoutes.iOSFullScreen,
    component: withOverlayPageHost(IOSFullScreenNavigator),
    type: 'iOSFullScreen',
  },
  {
    name: ERootRoutes.FullScreenPush,
    component: withOverlayPageHost(FullScreenPushNavigator),
    type: 'fullScreenPush',
  },
  {
    name: ERootRoutes.WebView,
    component: withOverlayPageHost(WebViewNavigator),
    type: 'webView',
  },
  // Registered on every iOS device: the background picks it for iPhone only, and a route it can't find would strand the
  // request.
  ...(platformEnv.isNativeIOS || platformEnv.isNativeAndroid
    ? [
        {
          name: ERootRoutes.ConfirmSheet,
          component: withOverlayPageHost(ConfirmSheetNavigator),
          options: (): IStackNavigationOptions =>
            platformEnv.isNativeAndroid
              ? {
                  // Over the page it opens on; the route draws its own sheet and moves it itself.
                  headerShown: false,
                  presentation: 'transparentModal',
                  animation: 'none',
                  gestureEnabled: false,
                  contentStyle: { backgroundColor: 'transparent' },
                }
              : {
                  // A form sheet that fits its content: iOS 26 floats it, inset from the screen's edges; the page sets
                  // the height.
                  headerShown: false,
                  // The root stack opens its routes without animation: the sheet rises and leaves as the system's, its
                  // dimming with it, and grows to its content within that rise.
                  animation: 'slide_from_bottom',
                  presentation: 'formSheet',
                  sheetAllowedDetents: 'fitToContents',
                  sheetGrabberVisible: true,
                  sheetExpandsWhenScrolledToEdge: false,
                },
        },
      ]
    : []),
  ...(platformEnv.isNativeIOS
    ? [
        {
          name: ERootRoutes.WalletConnectApproval,
          component: withOverlayPageHost(IOSFullScreenNavigator),
          type: 'iOSFullScreenModal' as const,
        },
        {
          name: ERootRoutes.TradingViewNativeFullscreen,
          component: TradingViewNativeFullscreenPage,
          options: (): IStackNavigationOptions => ({
            headerShown: false,
            // Keep the detail's native views laid out beneath the opaque chart.
            presentation: 'transparentModal',
            animation: 'none',
            orientation:
              platformEnv.isNativeIOSPad || isFoldableIPhone()
                ? 'default'
                : 'landscape',
            orientationAnimated: false,
            contentReady: false,
            gestureEnabled: false,
          }),
        },
      ]
    : []),
  ...buildPermissionRouter(),
  ...buildOAuthCallbackWebRouter(),
  ...buildAppClipMarketWebRouter(),
];

// Web linking needs the wildcard route to survive root stack rehydration.
if (platformEnv.isDev || platformEnv.isWeb) {
  const NotFound = LazyLoad(() => import('../components/NotFound'));
  rootRouter.push({
    name: ERootRoutes.NotFound,
    component: NotFound,
  });
}

export const useRootRouter = () => {
  const tabRouter = useTabRouterConfig();
  return useMemo(
    () => [
      {
        name: ERootRoutes.Main,
        children: tabRouter,
      },
      {
        name: ERootRoutes.Onboarding,
        children: onboardingRouterV2PathConfig,
      },
      {
        name: ERootRoutes.Modal,
        children: modalRouterPathConfig,
      },
      {
        name: ERootRoutes.iOSFullScreen,
        children: fullModalRouterPathConfig,
      },
      {
        name: ERootRoutes.FullScreenPush,
        children: fullScreenPushRouterPathConfig,
      },
      {
        name: ERootRoutes.WebView,
        children: webViewRouterPathConfig,
      },

      ...buildPermissionRouter(),
      ...buildOAuthCallbackWebRouter(),
      ...buildAppClipMarketWebRouter(),
    ],
    [tabRouter],
  );
};
