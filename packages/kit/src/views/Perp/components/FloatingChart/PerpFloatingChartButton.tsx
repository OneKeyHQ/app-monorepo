import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
} from 'react';

import { useIntl } from 'react-intl';

import { IconButton, Toast } from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { TradingViewNativeMultiChartPanelContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';
import type { IFloatingChartSize } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { PerpTestIDs } from '../../testIDs';

import {
  buildPerpsFloatingChartInstrument,
  startPerpsFloatingChartOnInterval,
} from './perpsFloatingChartInstrument';
import { startPerpsFloatingChartOnEngine } from './perpsFloatingChartMode';
import { usePerpsFloatingChartAppearance } from './usePerpsFloatingChartAppearance';
import { openPerpsFloatingChart } from './usePerpsFloatingChartTokenSync';

/**
 * The size of the chart the button is in, controls included, as the page shows
 * it. The web's and the desktop app's window opens at it.
 */
export const PerpFloatingChartSizeContext = createContext<
  (() => IFloatingChartSize | undefined) | null
>(null);

function SupportedPerpFloatingChartButton() {
  const intl = useIntl();
  const { coin, displayName, mode } = useActiveTradeDisplay();
  const [{ chartMode = 'native' }] = usePerpsCustomSettingsAtom();
  // In the split view, the selected panel's controls show the button.
  const panelId = useContext(TradingViewNativeMultiChartPanelContext)?.panelId;
  const appearance = usePerpsFloatingChartAppearance();
  const getChartSize = useContext(PerpFloatingChartSizeContext);
  const state = useSyncExternalStore(
    floatingChart.subscribe,
    floatingChart.getState,
  );
  const isShowingCoin = state.isOpen && state.coin === coin;
  const isSpot = mode === 'spot';

  const handlePress = useCallback(async () => {
    try {
      if (isShowingCoin) {
        await floatingChart.close();
        return;
      }
      if (
        !(await floatingChart.hasPermission()) &&
        !(await floatingChart.requestPermission())
      ) {
        return;
      }
      // The web's and the desktop app's window shows the app's own chart.
      if (!platformEnv.isNative) {
        startPerpsFloatingChartOnInterval({ chartMode, coin, panelId });
        startPerpsFloatingChartOnEngine(chartMode);
      }
      await openPerpsFloatingChart(
        buildPerpsFloatingChartInstrument({
          chartMode,
          coin,
          displayName,
          isSpot,
          panelId,
          badge: intl.formatMessage({
            id: isSpot
              ? ETranslations.dexmarket_spot
              : ETranslations.perp_label_perp,
          }),
        }),
        appearance,
        { chartSize: getChartSize?.() },
      );
    } catch (error) {
      defaultLogger.app.error.log(
        `Floating chart could not be opened: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.global_an_error_occurred,
        }),
      });
    }
  }, [
    appearance,
    chartMode,
    coin,
    displayName,
    getChartSize,
    intl,
    isShowingCoin,
    isSpot,
    panelId,
  ]);

  const label = intl.formatMessage({
    id: ETranslations.perp_chart_floating_window__title,
  });
  return (
    <IconButton
      testID={PerpTestIDs.FloatingChartButton}
      // As large as the settings button beside it in the mobile toolbar.
      {...(platformEnv.isNative ? { width: 32, height: 32, p: '$1' } : {})}
      size="small"
      variant="tertiary"
      icon={isShowingCoin ? 'PictureInPictureSolid' : 'PictureInPictureOutline'}
      iconSize="$5"
      accessibilityLabel={label}
      // A tooltip where there is a pointer to hover with.
      title={platformEnv.isNative ? undefined : label}
      accessibilityState={{ selected: isShowingCoin }}
      disabled={!coin}
      onPress={handlePress}
      {...HEADER_ICON_BUTTON_STYLE_PROPS}
      {...(isShowingCoin ? { iconProps: { color: '$icon' } } : {})}
    />
  );
}

/**
 * Opens the trade token's chart in a system window above the app and other
 * apps, or closes the window already showing it. Platforms without such a
 * window get no button.
 */
export function PerpFloatingChartButton() {
  return floatingChart.isSupported() ? (
    <SupportedPerpFloatingChartButton />
  ) : null;
}
