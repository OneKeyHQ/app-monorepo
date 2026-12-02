import { memo, useCallback } from 'react';

import { useIntl } from 'react-intl';

import { IconButton } from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';

/**
 * Chart toolbar switch of the liquidation map. Only dev mode offers it while
 * the map draws mock data.
 */
export const PerpLiquidationMapToggle = memo(() => {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const [{ showLiquidationMap = false }, setPerpsCustomSettings] =
    usePerpsCustomSettingsAtom();
  const handlePress = useCallback(() => {
    void setPerpsCustomSettings((current) => ({
      ...current,
      showLiquidationMap: !current.showLiquidationMap,
    }));
  }, [setPerpsCustomSettings]);

  if (!devSettings.enabled) return null;
  return (
    <IconButton
      testID={PerpTestIDs.LiquidationMapToggle}
      size="small"
      variant="tertiary"
      icon="AlignLeftOutline"
      iconSize="$5"
      title={intl.formatMessage({
        id: ETranslations.perp_account_history_liquidation,
      })}
      onPress={handlePress}
      {...HEADER_ICON_BUTTON_STYLE_PROPS}
      bg={showLiquidationMap ? '$bgActive' : '$transparent'}
      aria-pressed={showLiquidationMap}
    />
  );
});
PerpLiquidationMapToggle.displayName = 'PerpLiquidationMapToggle';
