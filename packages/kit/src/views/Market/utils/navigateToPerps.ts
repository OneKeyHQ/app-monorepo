import { Semaphore } from 'async-mutex';

import {
  Toast,
  getIsInPageTwoColumn,
  isNativeTablet,
  rootNavigationRef,
  switchTabAsync,
} from '@onekeyhq/components';
import type useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { preloadModalNavigator } from '@onekeyhq/kit/src/routes/LazyRootNavigators';
import { isPerpsSimpleModeEnabled } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { openPerpPairBesideList } from '@onekeyhq/kit/src/views/Perp/PerpTabLayout/perpTabLayoutState';
import { MobilePerpSimpleMarketPage } from '@onekeyhq/kit/src/views/Perp/router/simplePerpPages';
import { WEBVIEW_PERP_TRADE_INITIAL_WAIT_MS } from '@onekeyhq/shared/src/consts/perp';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import type { IWebviewPerpTradeParamList } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { dismissDiscoveryMarketDetailForTrade } from '../utils/marketDetailNavigation';

import type { NavigatorScreenParams } from '@react-navigation/native';
import type { IntlShape } from 'react-intl';

// Await writes and their rollback before allowing another entry to write.
// A request ID alone cannot prevent an older RPC from overwriting a newer one.
const perpsNavigationMutex = new Semaphore(1);

function getTabLocation() {
  const root = rootNavigationRef.current?.getRootState();
  const top = root?.routes[root.index ?? 0];
  const main =
    top?.name === ERootRoutes.Main
      ? top
      : root?.routes.find((route) => route.name === ERootRoutes.Main);
  const tabs = main?.state;
  return { top, main, tab: tabs?.routes[tabs.index ?? 0]?.name };
}

type IPerpsRouteWaitResult = 'ready' | 'cancelled' | 'timeout';

function waitForPerpsRoute(
  isReady: () => boolean,
  stillLeaving: () => boolean,
): Promise<IPerpsRouteWaitResult> {
  return new Promise((resolve) => {
    let finished = false;
    const cleanup: {
      unsubscribe?: () => void;
      timeout?: ReturnType<typeof setTimeout>;
    } = {};
    const finish = (result: IPerpsRouteWaitResult) => {
      if (finished) return;
      finished = true;
      cleanup.unsubscribe?.();
      clearTimeout(cleanup.timeout);
      resolve(result);
    };
    const check = (atDeadline = false) => {
      if (isReady()) {
        finish('ready');
      } else if (!stillLeaving()) {
        finish('cancelled');
      } else if (atDeadline) {
        finish('timeout');
      }
    };
    cleanup.unsubscribe = rootNavigationRef.current?.addListener('state', () =>
      check(),
    );
    // A new request can supersede this one without a navigation event.
    cleanup.timeout = setTimeout(() => check(true), 1500);
    check();
  });
}

export async function navigateToPerps({
  coin,
  dismissOverlays,
  requestId,
  entryRouteKey,
  closingSelectorKey,
  isCurrentRequest,
  isCurrentNavigation,
  navigation,
  source,
  perpTabShowWeb,
  intl,
}: {
  coin: string | undefined;
  dismissOverlays?: boolean;
  requestId: string;
  entryRouteKey?: string;
  closingSelectorKey?: string;
  isCurrentRequest: () => boolean;
  isCurrentNavigation: () => boolean;
  navigation: ReturnType<typeof useAppNavigation>;
  source?: EPerpPageEnterSource;
  perpTabShowWeb: boolean | undefined;
  intl: IntlShape;
}) {
  const targetTab = perpTabShowWeb
    ? ETabRoutes.WebviewPerpTrade
    : ETabRoutes.Perp;
  const logTimeout = (stage: 'selector' | 'easy-tab') => {
    if (isCurrentRequest()) {
      defaultLogger.app.error.log(
        `Perps route timeout stage=${stage} targetTab=${targetTab} twoColumn=${getIsInPageTwoColumn()}`,
      );
    }
  };
  if (closingSelectorKey) {
    // popStack can return while the selector still owns focus.
    const result = await waitForPerpsRoute(
      isCurrentNavigation,
      () =>
        isCurrentRequest() &&
        rootNavigationRef.current?.getCurrentRoute()?.key ===
          closingSelectorKey,
    );
    if (result === 'timeout') logTimeout('selector');
    if (result !== 'ready') return;
  }
  return perpsNavigationMutex.runExclusive(async () => {
    if (!isCurrentNavigation()) return;
    if (!coin) {
      setPerpPageEnterSource(source ?? EPerpPageEnterSource.MarketList);
      await switchTabAsync(targetTab, { shouldContinue: isCurrentRequest });
      return isCurrentRequest();
    }
    const simpleMode = !perpTabShowWeb && (await isPerpsSimpleModeEnabled());
    if (!isCurrentNavigation()) return;
    // On a phone the simple mode's pair is a modal of its own, which opens over
    // the page the user is on: closing it returns there. A notification comes
    // from no page and brings up the Perps tab first.
    const keepsCurrentPage =
      simpleMode &&
      !isNativeTablet() &&
      source !== EPerpPageEnterSource.Notification;
    if (simpleMode) {
      // Both the modal navigator and its screen are lazy on first entry.
      // Warm them during target preparation without blocking navigation.
      if (!getIsInPageTwoColumn()) {
        void preloadModalNavigator().catch(() => undefined);
      }
      void MobilePerpSimpleMarketPage.preload().catch(() => undefined);
    }
    // Prepare the target before mounting the tab. Web Perps requires this
    // target; native Perps can fall back to changing the active asset below.
    let proxy:
      | (typeof import('@onekeyhq/kit/src/background/instance/backgroundApiProxy'))['default']
      | undefined;
    let preparationStarted = false;
    const clearPreparedTarget = async () => {
      if (!proxy || !preparationStarted) return;
      try {
        if (perpTabShowWeb) {
          await proxy.serviceWebviewPerp.clearTradeTarget({ requestId });
        } else {
          await proxy.serviceHyperliquid.clearPendingInitialTradeInstrument({
            requestId,
          });
        }
      } catch (error) {
        defaultLogger.app.error.log(
          `Failed to clear cancelled Perps target: ${String(error)}`,
        );
      }
    };
    try {
      proxy = (
        await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy')
      ).default;
      if (!isCurrentNavigation()) return;
      preparationStarted = true;
      if (perpTabShowWeb) {
        await proxy.serviceWebviewPerp.setTradeTarget({
          coin,
          requestId,
        });
      } else {
        await proxy.serviceHyperliquid.setPendingInitialTradeInstrument({
          coin,
          mode: 'perp',
          requestId,
        });
      }
    } catch (error) {
      await clearPreparedTarget();
      if (!isCurrentNavigation()) return;
      if (perpTabShowWeb) {
        // Keep the requested contract intact and make preparation failures visible.
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          }),
        });
        defaultLogger.app.error.log(
          `Failed to prepare web Perps target: ${String(error)}`,
        );
        return;
      }
    }
    if (!isCurrentNavigation()) {
      await clearPreparedTarget();
      return;
    }
    const webTradeParams: NavigatorScreenParams<IWebviewPerpTradeParamList> = {
      screen: ETabRoutes.WebviewPerpTrade,
      params: {
        tradeRequest: {
          requestId,
          expiresAt: Date.now() + WEBVIEW_PERP_TRADE_INITIAL_WAIT_MS,
        },
      },
    };
    let navigationCommitted = false;
    try {
      if (entryRouteKey && !dismissOverlays && !keepsCurrentPage) {
        const result = perpTabShowWeb
          ? dismissDiscoveryMarketDetailForTrade(
              entryRouteKey,
              targetTab,
              webTradeParams,
            )
          : dismissDiscoveryMarketDetailForTrade(entryRouteKey, targetTab);
        if (result === 'cancelled') return;
      }
      setPerpPageEnterSource(source ?? EPerpPageEnterSource.MarketList);
      if (perpTabShowWeb) {
        if (dismissOverlays) {
          await switchTabAsync(ETabRoutes.WebviewPerpTrade, {
            params: webTradeParams,
            shouldContinue: isCurrentRequest,
          });
          if (!isCurrentRequest()) return;
        } else {
          navigation.switchTab(ETabRoutes.WebviewPerpTrade, webTradeParams);
        }
        const committed = await proxy?.serviceWebviewPerp.commitTradeTarget({
          requestId,
        });
        if (!committed) {
          throw new OneKeyLocalError('Web Perps target was not committed');
        }
        navigationCommitted = true;
        return true;
      }
      // A modal detail can cover the source tab until switchTab pops it.
      const origin = simpleMode ? getTabLocation() : undefined;
      const shownTab = keepsCurrentPage
        ? ((origin?.tab as ETabRoutes | undefined) ?? targetTab)
        : targetTab;
      if (dismissOverlays) {
        await switchTabAsync(shownTab, {
          shouldContinue: isCurrentRequest,
        });
        if (!isCurrentRequest()) return;
      } else if (!keepsCurrentPage) {
        navigation.switchTab(targetTab);
      }
      navigationCommitted = true;
      const isCurrentTarget = () => {
        const { top, tab } = getTabLocation();
        return (
          isCurrentRequest() &&
          top?.name === ERootRoutes.Main &&
          (!origin?.main || top.key === origin.main.key) &&
          tab === shownTab
        );
      };
      // The focused Simple detail owns the switch and cancels it on blur.
      // Avoid a competing switch and three background calls before it opens.
      if (simpleMode) {
        // Popping the entry modal can expose Main before its tabs mount.
        // A different modal or a user-selected tab cancels the request.
        if ((dismissOverlays || !keepsCurrentPage) && !isCurrentTarget()) {
          const result = await waitForPerpsRoute(isCurrentTarget, () => {
            if (!isCurrentRequest() || !origin) return false;
            const { top, main, tab } = getTabLocation();
            if (!main || main.key !== origin.main?.key) return false;
            if (top?.name === ERootRoutes.Main)
              return !tab || tab === origin.tab;
            return (
              !!top?.key && top.key === origin.top?.key && isCurrentNavigation()
            );
          });
          if (result === 'timeout') logTimeout('easy-tab');
          if (result !== 'ready' || !isCurrentTarget()) {
            await clearPreparedTarget();
            return;
          }
        }
        const details = {
          screen: EModalPerpRoutes.MobilePerpSimpleMarket,
          params: { coin },
        } as const;
        if (getIsInPageTwoColumn()) {
          openPerpPairBesideList(details.params);
        } else if (dismissOverlays) {
          // Search and notification overlays have already left the stack.
          rootNavigationRef.current?.navigate(ERootRoutes.Modal, {
            screen: EModalRoutes.PerpModal,
            params: details,
          });
        } else {
          navigation.pushModal(EModalRoutes.PerpModal, details);
        }
        return true;
      }
      if (!proxy) return;
      const { capturePerpsInstrumentChangeGuard } =
        await import('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions');
      const isInstrumentCurrent = capturePerpsInstrumentChangeGuard({
        mode: 'perp',
        coin,
      });
      const previousTarget =
        await proxy.serviceHyperliquid.getActiveTradeInstrumentTarget();
      if (!isCurrentTarget() || !isInstrumentCurrent()) {
        await clearPreparedTarget();
        return;
      }
      await proxy.serviceHyperliquid.changeActiveAsset({ coin });
      const target =
        await proxy.serviceHyperliquid.getActiveTradeInstrumentTarget();
      const unchangedSpotTarget =
        previousTarget.mode === 'spot' &&
        target.mode === 'spot' &&
        previousTarget.spotAsset?.coin === target.spotAsset?.coin;
      if (
        !isCurrentRequest() ||
        target.perpAsset?.coin !== coin ||
        (target.mode !== 'perp' && !(unchangedSpotTarget && isCurrentTarget()))
      )
        return;
      if (!isInstrumentCurrent()) return;
      // A modal cancels the page push, but a committed BG target still needs
      // its UI context aligned. Never restore a superseded instrument.
      appEventBus.emit(EAppEventBusNames.PerpSwitchActiveInstrument, {
        mode: 'perp',
        coin,
      });
      if (!isCurrentTarget()) return;
      return true;
    } catch (error) {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.global_unknown_error_retry_message,
        }),
      });
      defaultLogger.app.error.log(
        `Failed to complete Perps navigation: ${String(error)}`,
      );
    } finally {
      if (!navigationCommitted) await clearPreparedTarget();
    }
  });
}
