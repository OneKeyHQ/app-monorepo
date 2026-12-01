import { useCallback, useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  usePerpsTradingViewChartSettingsPersistAtom,
  usePerpsTradingViewIndicatorSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IPerpsChartWindowSyncPatch } from '@onekeyhq/shared/src/types/desktop/perpsChartWindow';
import {
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { usePerpsNativeChartMetadata } from '../../hooks/usePerpsNativeChartMetadata';
import { PerpTestIDs } from '../../testIDs';

import { usePerpsChartWindowState } from './usePerpsChartWindowState';

/**
 * Opens the trade token's chart in a window that stays above every other
 * window, the other apps' included, or closes the window already showing it.
 */
export function PerpFloatingChartButton() {
  const intl = useIntl();
  const { coin, displayName, mode, rawBaseName } = useActiveTradeDisplay();
  const { priceDecimalPlaces } = usePerpsNativeChartMetadata();
  const theme = useThemeVariant();
  const locale = useLocaleVariant();
  const [chartSettings] = usePerpsTradingViewChartSettingsPersistAtom();
  const [indicatorSettings] = usePerpsTradingViewIndicatorSettingsPersistAtom();
  const windowState = usePerpsChartWindowState();
  const isShowingCoin = windowState.isOpen && windowState.coin === coin;

  // What an open window follows of the app, whichever token it shows.
  const appPatch = useMemo<IPerpsChartWindowSyncPatch>(
    () => ({ theme, locale, chartSettings, indicatorSettings }),
    [chartSettings, indicatorSettings, locale, theme],
  );
  useEffect(() => {
    if (windowState.isOpen) {
      globalThis.desktopApi?.syncPerpsChartWindow?.(appPatch);
    }
  }, [appPatch, windowState.isOpen]);

  const handlePress = useCallback(() => {
    if (isShowingCoin) {
      globalThis.desktopApi?.closePerpsChartWindow?.();
      return;
    }
    if (priceDecimalPlaces === undefined) return;
    globalThis.desktopApi?.openPerpsChartWindow?.({
      ...appPatch,
      coin,
      displayName: mode === 'spot' ? displayName : `${displayName}USDC`,
      tokenImageUris:
        mode === 'spot'
          ? [getHyperliquidTokenImageUrl(rawBaseName)]
          : getHyperliquidTokenImageUris(coin),
      priceDecimalPlaces,
    });
  }, [
    appPatch,
    coin,
    displayName,
    isShowingCoin,
    mode,
    priceDecimalPlaces,
    rawBaseName,
  ]);

  if (!globalThis.desktopApi?.openPerpsChartWindow) return null;

  return (
    <IconButton
      testID={PerpTestIDs.FloatingChartButton}
      size="small"
      variant="tertiary"
      icon={isShowingCoin ? 'PictureInPictureSolid' : 'PictureInPictureOutline'}
      iconSize="$5"
      title={intl.formatMessage({
        id: ETranslations.perp_chart_floating_window__title,
      })}
      // The window cannot look the token's price precision up on its own.
      disabled={!coin || priceDecimalPlaces === undefined}
      onPress={handlePress}
      {...HEADER_ICON_BUTTON_STYLE_PROPS}
      {...(isShowingCoin ? { iconProps: { color: '$icon' } } : {})}
    />
  );
}
