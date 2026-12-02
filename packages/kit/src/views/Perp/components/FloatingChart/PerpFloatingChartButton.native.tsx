import { useCallback, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import { IconButton, Toast } from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import floatingChart from '@onekeyhq/shared/src/modules/FloatingChart';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { PerpTestIDs } from '../../testIDs';

import { buildPerpsFloatingChartInstrument } from './perpsFloatingChartInstrument';
import { usePerpsFloatingChartAppearance } from './usePerpsFloatingChartAppearance';

function SupportedPerpFloatingChartButton() {
  const intl = useIntl();
  const { coin, displayName, mode } = useActiveTradeDisplay();
  const appearance = usePerpsFloatingChartAppearance();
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
      await floatingChart.open(
        buildPerpsFloatingChartInstrument({
          coin,
          displayName,
          isSpot,
          badge: intl.formatMessage({
            id: isSpot
              ? ETranslations.dexmarket_spot
              : ETranslations.perp_label_perp,
          }),
        }),
        appearance,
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
  }, [appearance, coin, displayName, intl, isShowingCoin, isSpot]);

  return (
    <IconButton
      testID={PerpTestIDs.FloatingChartButton}
      width={32}
      height={32}
      p="$1"
      size="small"
      variant="tertiary"
      icon={isShowingCoin ? 'PictureInPictureSolid' : 'PictureInPictureOutline'}
      iconSize="$5"
      accessibilityLabel={intl.formatMessage({
        id: ETranslations.perp_chart_floating_window__title,
      })}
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
 * apps, or closes the window already showing it.
 */
export function PerpFloatingChartButton() {
  return floatingChart.isSupported() ? (
    <SupportedPerpFloatingChartButton />
  ) : null;
}
