import { memo } from 'react';

import { useIntl } from 'react-intl';

import {
  Checkbox,
  Divider,
  IconButton,
  Popover,
  YStack,
} from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import {
  getPerpsChartTradeSettings,
  setPerpsChartTradeSetting,
} from '@onekeyhq/kit/src/utils/perpsChartTradeSettings';
import type { IPerpsChartTradeSettingKey } from '@onekeyhq/kit/src/utils/perpsChartTradeSettings';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';

export const PERP_CHART_TRADE_SETTING_LABELS: Record<
  IPerpsChartTradeSettingKey,
  ETranslations
> = {
  showTradeMarks: ETranslations.perps_chart_buys_sells__title,
  showChartLines: ETranslations.perps_chart_positions_orders__title,
  showLiquidationLine: ETranslations.perps_chart_liquidation_line__title,
  enableChartQuickOrder: ETranslations.perps_chart_quick_order__title,
};

const DISPLAY_SETTING_KEYS = [
  'showTradeMarks',
  'showChartLines',
  'showLiquidationLine',
] as const satisfies readonly IPerpsChartTradeSettingKey[];

function PerpChartTradeSettingsOptions({
  showQuickOrder,
}: {
  showQuickOrder: boolean;
}) {
  const intl = useIntl();
  const [customSettings, setCustomSettings] = usePerpsCustomSettingsAtom();
  const settings = getPerpsChartTradeSettings(customSettings);
  const renderOption = (key: IPerpsChartTradeSettingKey) => (
    <Checkbox
      key={key}
      testID={PerpTestIDs.ChartTradeSettingsOption(key)}
      label={intl.formatMessage({ id: PERP_CHART_TRADE_SETTING_LABELS[key] })}
      value={settings[key]}
      onChange={(checked) => {
        void setCustomSettings((prev) =>
          setPerpsChartTradeSetting(prev, key, Boolean(checked)),
        );
      }}
      labelProps={{ variant: '$bodyMd' }}
      containerProps={{
        px: '$2',
        py: '$1.5',
        alignItems: 'center',
        borderRadius: '$2',
        cursor: 'pointer',
        hoverStyle: { bg: '$bgHover' },
      }}
    />
  );
  return (
    <YStack p="$2" minWidth={180}>
      {DISPLAY_SETTING_KEYS.map(renderOption)}
      {showQuickOrder ? (
        <>
          <Divider my="$1" />
          {renderOption('enableChartQuickOrder')}
        </>
      ) : null}
    </YStack>
  );
}

/**
 * What the account's trading shows on the chart, and whether the chart takes
 * orders. `showQuickOrder` is off where the switch does not cover the chart's
 * order entries.
 */
export const PerpChartTradeSettingsPopover = memo(
  ({ showQuickOrder }: { showQuickOrder: boolean }) => {
    const intl = useIntl();
    const title = intl.formatMessage({
      id: ETranslations.perps_chart_trade_display__title,
    });
    return (
      <Popover
        title={title}
        showHeader={false}
        placement="bottom-start"
        floatingPanelProps={{ width: 'auto' }}
        renderTrigger={
          <IconButton
            testID={PerpTestIDs.ChartTradeSettingsTrigger}
            size="small"
            variant="tertiary"
            icon="ChecklistOutline"
            iconSize="$5"
            title={title}
            {...HEADER_ICON_BUTTON_STYLE_PROPS}
          />
        }
        renderContent={
          <PerpChartTradeSettingsOptions showQuickOrder={showQuickOrder} />
        }
      />
    );
  },
);

PerpChartTradeSettingsPopover.displayName = 'PerpChartTradeSettingsPopover';
