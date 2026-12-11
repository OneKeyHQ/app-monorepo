import { useEffect } from 'react';

import { useIntl } from 'react-intl';
import { AppState } from 'react-native';

import { useMarketDetailChartDisplayModePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import marketWidget from '@onekeyhq/shared/src/modules/MarketWidget';
import { logMarketWidgetEvent } from '@onekeyhq/shared/src/modules/MarketWidget/diagnostics';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import {
  buildMarketWidgetAssets,
  createMarketWidgetConfigurationSync,
} from '@onekeyhq/shared/src/utils/marketWidgetUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

const configurationSync = createMarketWidgetConfigurationSync({
  write: async (configuration) => {
    logMarketWidgetEvent('configuration.sync_started', {
      assetCount: configuration.assets.length,
      privacyMasked: configuration.privacyMasked,
    });
    await backgroundApiProxy.serviceMarketV2.setMarketWidgetConfiguration(
      configuration,
    );
    logMarketWidgetEvent('configuration.sync_succeeded');
    appEventBus.emitToSelf({
      type: EAppEventBusNames.MarketWidgetConfigurationSynced,
      payload: undefined,
      isRemote: false,
    });
  },
  onError: () => logMarketWidgetEvent('configuration.sync_failed'),
});

export function MarketWidgetSync() {
  const { locale } = useIntl();
  const [{ mode }] = useMarketDetailChartDisplayModePersistAtom();

  useEffect(() => {
    void marketWidget.setChartMode?.(mode).catch((error: unknown) => {
      logMarketWidgetEvent('chart_mode.sync_failed', {}, undefined, error);
    });
  }, [mode]);

  useEffect(() => {
    if (!marketWidget.isSupported()) return undefined;
    const sync = () => {
      void configurationSync.request(async () => {
        await travelModeManager.ready;
        const privacyMasked = travelModeManager.isMaskingDataSync();
        const watchlist = privacyMasked
          ? []
          : (await backgroundApiProxy.serviceMarketV2.getMarketWatchListV2())
              .data;
        const assets = buildMarketWidgetAssets(watchlist, {
          includeStocks: marketWidget.supportsStockAssets(),
          maxAssets: marketWidget.supportsAssetSearch?.()
            ? Number.POSITIVE_INFINITY
            : undefined,
        });
        await Promise.all(
          assets.map(async (asset) => {
            if (
              asset.kind === 'token' &&
              asset.isNative &&
              !asset.contractAddress
            ) {
              try {
                asset.requestTokenAddress =
                  await backgroundApiProxy.serviceToken.getNativeTokenAddress({
                    networkId: asset.chainId,
                  });
              } catch (error: unknown) {
                // Keep the favorite and its original address if enrichment fails.
                logMarketWidgetEvent(
                  'configuration.native_address_failed',
                  {},
                  undefined,
                  error,
                );
              }
            }
          }),
        );
        return {
          schemaVersion: 1,
          assets,
          greenUp: true,
          locale,
          privacyMasked,
        };
      });
    };
    sync();
    appEventBus.on(EAppEventBusNames.MarketWatchListV2Changed, sync);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => {
      appEventBus.off(EAppEventBusNames.MarketWatchListV2Changed, sync);
      subscription.remove();
      configurationSync.cancel();
    };
  }, [locale]);
  return null;
}
