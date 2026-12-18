import { CommonActions, StackActions } from '@react-navigation/native';

import { Toast, rootNavigationRef } from '@onekeyhq/components';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import marketWidget from '@onekeyhq/shared/src/modules/MarketWidget';
import { logMarketWidgetEvent } from '@onekeyhq/shared/src/modules/MarketWidget/diagnostics';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EFullScreenPushRoutes } from '@onekeyhq/shared/src/routes/fullScreenPush';
import type { IMarketTokenDetailRouteParams } from '@onekeyhq/shared/src/routes/tabMarket';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { IMarketWidgetLinkTarget } from '@onekeyhq/shared/src/utils/marketWidgetUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { preloadMarketDetailV2Page } from '../../../views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import {
  EModalMarketRoutes,
  type IModalMarketParamList,
} from '../../../views/Market/router/types';
import { prepareMarketDetailTabBarTransition } from '../../../views/Market/utils/marketDetailNavigation';
import { markMarketHomeDeeplinkEntry } from '../../../views/Market/utils/marketHomeEntryNavigation';

import { createMarketWidgetLinkHandler } from './marketWidgetLinkUtils';

type IWidgetDetail = {
  screen: ETabMarketRoutes.MarketDetailV2 | ETabMarketRoutes.MarketNativeDetail;
  params: IMarketTokenDetailRouteParams;
};

type IWidgetDestination =
  | Extract<IMarketWidgetLinkTarget, { kind: 'editor' }>
  | { kind: 'detail'; detail: IWidgetDetail }
  | { kind: 'stock'; stockId: string }
  | { kind: 'home' };

type IWidgetEditorParams =
  IModalMarketParamList[EModalMarketRoutes.MarketWidgetEditor];

function updateFocusedWidgetEditor(params: IWidgetEditorParams) {
  const root = rootNavigationRef.current;
  const rootState = root?.getRootState();
  const modal = rootState?.routes[rootState.index];
  if (!root || modal?.name !== ERootRoutes.Modal) return false;

  const modalStack = modal.state;
  const market = modalStack?.routes[modalStack.index ?? 0];
  const editorStack = market?.state;
  const editor = editorStack?.routes[editorStack.index ?? 0];
  if (
    market?.name !== EModalRoutes.MarketModal ||
    !editorStack?.key ||
    !editor?.key ||
    editor.name !== EModalMarketRoutes.MarketWidgetEditor
  ) {
    return false;
  }

  const current = editor.params as IWidgetEditorParams | undefined;
  if (
    current?.profileId !== params.profileId ||
    current?.kind !== params.kind
  ) {
    // The editor form is keyed by its widget binding, so this starts a fresh session.
    root.dispatch({
      ...CommonActions.replaceParams(params),
      source: editor.key,
      target: editorStack.key,
    });
  }
  return true;
}

function dismissAndroidMoreMenu() {
  if (!platformEnv.isNativeAndroid) return;
  const root = rootNavigationRef.current;
  const state = root?.getRootState();
  const current = state?.routes[state.index];
  const screen =
    current?.state?.routes[current.state.index ?? 0]?.name ??
    (current?.params && 'screen' in current.params
      ? current.params.screen
      : undefined);
  if (
    !state?.index ||
    current?.name !== ERootRoutes.FullScreenPush ||
    screen !== EFullScreenPushRoutes.ActionCenter
  ) {
    return;
  }
  // Main's tab navigation can be handled below this root overlay on Android.
  // Dismiss only the focused More page, preserving other root flows.
  root?.dispatch({
    ...StackActions.pop(1),
    source: current.key,
    target: state.key,
  });
}

const handleLink = createMarketWidgetLinkHandler<IWidgetDestination>({
  waitForUnlock: whenAppUnlocked,
  isReady: () =>
    Boolean(
      appGlobals.$rootAppNavigation &&
      appGlobals.$navigationRef?.current?.isReady(),
    ),
  wait: () => timerUtils.wait(20),
  isAllowed: () => !travelModeManager.isMaskingDataSync(),
  async resolve(target) {
    if (target.kind === 'home') return target;
    if (target.kind === 'stock') {
      void preloadMarketDetailV2Page({
        includeBodyModules: true,
        includeHeavyModules: true,
        isStockRoute: true,
        layout: 'mobile',
      });
      return target;
    }
    if (target.kind === 'editor') {
      logMarketWidgetEvent('link.resolve_editor', {}, target.editorSession);
      if (
        !marketWidget.supportsSettingsEditing() ||
        (platformEnv.isNativeAndroid && !target.editorSession) ||
        (platformEnv.isNativeIOS && !!target.editorSession)
      ) {
        throw new OneKeyLocalError(
          'Market widget profile editing is unavailable',
        );
      }
      if (target.editorSession)
        await marketWidget.getEditorState(target.editorSession);
      return target;
    }
    if (target.kind === 'asset') {
      void preloadMarketDetailV2Page({
        includeBodyModules: false,
        includeHeavyModules: true,
        isStockRoute: false,
        layout: 'mobile',
      });
      // Navigate immediately and let MarketDetailV2's usePendingMarketAsset
      // resolve the selected variant in-place instead of blocking cold start on
      // bg boot and the asset detail network roundtrip.
      return {
        kind: 'detail',
        detail: {
          screen: ETabMarketRoutes.MarketDetailV2,
          params: {
            network: '',
            tokenAddress: '',
            marketTokenId: target.assetId,
            marketTokenCategory: MARKET_TOP_COINS_CATEGORY_ID,
            pendingMarketAsset: {
              symbol: target.assetId.toUpperCase(),
            },
            showFavoriteButton: true,
          },
        },
      };
    }
    void preloadMarketDetailV2Page({
      includeBodyModules: true,
      includeHeavyModules: true,
      isStockRoute: false,
      layout: 'mobile',
    });
    const token = target;
    return {
      kind: 'detail',
      detail: {
        screen: ETabMarketRoutes.MarketDetailV2,
        params: {
          network:
            networkUtils.getNetworkShortCode({ networkId: token.chainId }) ||
            token.chainId,
          tokenAddress: token.contractAddress,
          isNative: token.isNative,
          ...(platformEnv.isNativeIOS && token.isNative
            ? {
                marketWidgetToken: {
                  networkId: token.chainId,
                  tokenAddress: token.contractAddress,
                  isNative: true,
                },
              }
            : {}),
          ...(platformEnv.isNativeIOS && !token.isNative
            ? { preserveTokenQuote: true }
            : {}),
          showFavoriteButton: true,
        },
      },
    };
  },
  navigate(destination) {
    const navigation = appGlobals.$rootAppNavigation;
    // Check focus before More is dismissed: dismissing it can reveal the
    // Market home, which would then look focused already.
    if (destination.kind === 'home') markMarketHomeDeeplinkEntry();
    if (destination.kind !== 'editor') dismissAndroidMoreMenu();
    if (destination.kind === 'editor') {
      logMarketWidgetEvent('link.open_editor', {}, destination.editorSession);
      if (
        destination.profileId ||
        destination.widgetKind ||
        destination.editorSession
      ) {
        const params: IWidgetEditorParams = {
          profileId: destination.profileId,
          kind: destination.widgetKind,
          editorSession: destination.editorSession,
        };
        if (platformEnv.isNativeIOS && updateFocusedWidgetEditor(params))
          return;
        navigation?.pushModal(EModalRoutes.MarketModal, {
          screen: EModalMarketRoutes.MarketWidgetEditor,
          params,
        });
      } else {
        navigation?.pushModal(EModalRoutes.MarketModal, {
          screen: EModalMarketRoutes.MarketWidgetList,
        });
      }
    } else if (destination.kind === 'stock') {
      prepareMarketDetailTabBarTransition();
      navigation?.navigate(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.MarketStockDetail,
          params: { stockId: destination.stockId },
        },
      });
    } else if (destination.kind === 'detail') {
      prepareMarketDetailTabBarTransition();
      navigation?.navigate(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: destination.detail,
      });
    } else {
      navigation?.navigate(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: { screen: ETabMarketRoutes.TabMarket },
      });
    }
  },
  onError: (error) => {
    logMarketWidgetEvent('link.failed', {}, undefined, error);
    defaultLogger.app.error.log('Market widget deep link could not be opened');
    Toast.error({
      // Deep links run outside React; this executes after the unlock gate.
      // eslint-disable-next-line onekey/no-app-locale-main-thread
      title: appLocale.intl.formatMessage({
        id: ETranslations.global_an_error_occurred,
      }),
    });
  },
});

export async function handleMarketWidgetLink({
  target,
  shouldContinue,
}: {
  target: IMarketWidgetLinkTarget;
  shouldContinue: () => boolean;
}) {
  await handleLink(target, shouldContinue);
}
