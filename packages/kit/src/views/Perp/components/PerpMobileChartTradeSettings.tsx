import { useIntl } from 'react-intl';

import { useMedia } from '@onekeyhq/components';
import {
  SettingsCheckboxRow,
  SettingsGroup,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsPrimitives';
import type { ITradingViewMobileChartSettingsHostContent } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewMobileChartSettingsHostContext';
import { TradingViewMobileChartSettingsSwitchRow } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewMobileChartSettingsDialogContent';
import {
  getPerpsChartTradeSettings,
  setPerpsChartLinesSetting,
  setPerpsChartTradeSetting,
} from '@onekeyhq/kit/src/utils/perpsChartTradeSettings';
import type { IPerpsChartTradeSettingKey } from '@onekeyhq/kit/src/utils/perpsChartTradeSettings';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PerpTestIDs } from '../testIDs';

import { PERP_CHART_TRADE_SETTING_LABELS } from './PerpChartTradeSettingsPopover';

// Mobile charts take no orders, and one switch covers the liquidation line
// with the positions and orders.
const SETTING_KEYS = [
  'showTradeMarks',
  'showChartLines',
] as const satisfies readonly IPerpsChartTradeSettingKey[];

function useTradeSettingOptions() {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const [customSettings, setCustomSettings] = usePerpsCustomSettingsAtom();
  const settings = getPerpsChartTradeSettings(customSettings);
  return SETTING_KEYS.map((key) => ({
    key,
    label: intl.formatMessage({ id: PERP_CHART_TRADE_SETTING_LABELS[key] }),
    value: settings[key],
    onChange: (value: boolean) => {
      void setCustomSettings((prev) =>
        key === 'showChartLines'
          ? setPerpsChartLinesSetting(prev, value, {
              // The layouts whose chart reads the liquidation line's own value.
              hasLiquidationLineSwitch: gtMd && !platformEnv.isNative,
            })
          : setPerpsChartTradeSetting(prev, key, value),
      );
    },
  }));
}

function PerpMobileChartTradeSettingsGroup() {
  const intl = useIntl();
  const options = useTradeSettingOptions();
  return (
    <SettingsGroup
      title={intl.formatMessage({
        id: ETranslations.perps_chart_trade_display__title,
      })}
    >
      {options.map(({ key, label, value, onChange }) => (
        <SettingsCheckboxRow
          key={key}
          testID={key}
          label={label}
          value={value}
          disabled={false}
          onChange={onChange}
        />
      ))}
    </SettingsGroup>
  );
}

function PerpMobileChartTradeSettingsRows() {
  const options = useTradeSettingOptions();
  return (
    <>
      {options.map(({ key, label, value, onChange }) => (
        <TradingViewMobileChartSettingsSwitchRow
          key={key}
          testID={PerpTestIDs.ChartTradeSettingsOption(key)}
          label={label}
          value={value}
          onChange={onChange}
        />
      ))}
    </>
  );
}

/**
 * What the account's trading shows on the chart, for the mobile chart
 * settings. Desktop layouts have these switches in the chart's control row.
 */
export const PERP_MOBILE_CHART_TRADE_SETTINGS: ITradingViewMobileChartSettingsHostContent =
  {
    pageGroups: <PerpMobileChartTradeSettingsGroup />,
    dialogRows: <PerpMobileChartTradeSettingsRows />,
  };
