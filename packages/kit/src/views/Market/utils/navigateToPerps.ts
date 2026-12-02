import { Semaphore } from 'async-mutex';

import { Toast, rootNavigationRef, switchTabAsync } from '@onekeyhq/components';
import type useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { isPerpsSimpleModeEnabled } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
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

function waitForPerpsEntryRoute({
  closingSelectorKey,
  isCurrentNavigation,
  isCurrentRequest,
}: {
  closingSelectorKey: string;
  isCurrentNavigation: () => boolean;
  isCurrentRequest: () => boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let finished = false;
    const cleanup: {
      unsubscribe?: () => void;
      timeout?: ReturnType<typeof setTimeout>;
    } = {};
    const finish = (ready: boolean) => {
      if (finished) return;
      finished = true;
      cleanup.unsubscribe?.();
      clearTimeout(cleanup.timeout);
      resolve(ready);
    };
    const check = () => {
      if (!isCurrentRequest()) {
        finish(false);
      } else if (isCurrentNavigation()) {
        finish(true);
      } else if (
        rootNavigationRef.current?.getCurrentRoute()?.key !== closingSelectorKey
      ) {
        finish(false);
      }
    };
    // The selector can remain focused after popStack. Observe its actual exit
    // before validating the captured detail or writing a background target.
    cleanup.unsubscribe = rootNavigationRef.current?.addListener(
      'state',
      check,
    );
    cleanup.timeout = setTimeout(() => finish(false), 1500);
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
  gtMd,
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
  gtMd: boolean;
  intl: IntlShape;
}) {
  if (closingSelectorKey) {
    const ready = await waitForPerpsEntryRoute({
      closingSelectorKey,
      isCurrentNavigation,
      isCurrentRequest,
    });
    if (!ready) return;
  }
  return perpsNavigationMutex.runExclusive(async () => {
    if (!isCurrentNavigation()) return;
    const targetTab = perpTabShowWeb
      ? ETabRoutes.WebviewPerpTrade
      : ETabRoutes.Perp;
    if (!coin) {
      setPerpPageEnterSource(source ?? EPerpPageEnterSource.MarketList);
      await switchTabAsync(targetTab, { shouldContinue: isCurrentRequest });
      return isCurrentRequest();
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
      if (entryRouteKey && !dismissOverlays) {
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
      if (dismissOverlays) {
        await switchTabAsync(targetTab, {
          shouldContinue: isCurrentRequest,
        });
        if (!isCurrentRequest()) return;
      } else {
        navigation.switchTab(targetTab);
      }
      navigationCommitted = true;
      const isCurrentTarget = () => {
        const root = rootNavigationRef.current?.getRootState();
        const top = root?.routes[root.index ?? 0];
        const tabs = top?.state;
        // Lazy tab mounting replaces the focused leaf key, but preserves the
        // selected tab. A different tab or an overlay cancels this entry.
        return (
          isCurrentRequest() &&
          top?.name === ERootRoutes.Main &&
          tabs?.routes[tabs.index ?? 0]?.name === targetTab
        );
      };
      if (!proxy) return;
      try {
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
          (target.mode !== 'perp' &&
            !(unchangedSpotTarget && isCurrentTarget()))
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
        if (await isPerpsSimpleModeEnabled(gtMd)) {
          if (!isCurrentTarget() || !isInstrumentCurrent()) return;
          const details = {
            screen: EModalPerpRoutes.MobilePerpSimpleMarket,
            params: { coin },
          } as const;
          if (dismissOverlays) {
            // Search and notification overlays have already left the stack.
            rootNavigationRef.current?.navigate(ERootRoutes.Modal, {
              screen: EModalRoutes.PerpModal,
              params: details,
            });
          } else {
            navigation.pushModal(EModalRoutes.PerpModal, details);
          }
        }
        return true;
      } catch (error) {
        defaultLogger.app.error.log(
          `Failed to change active asset: ${String(error)}`,
        );
        throw error;
      }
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
