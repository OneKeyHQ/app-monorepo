/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PERP_MOBILE_CHART_TRADE_SETTINGS } from './PerpMobileChartTradeSettings';

type IOptionProps = {
  label: string;
  onChange: (value: boolean) => void;
  testID: string;
  value: boolean;
};

let mockSettings: Partial<IPerpsCustomSettings> = {};
let mockIsDesktopLayout = false;
const mockSetSettings = jest.fn(
  (update: (current: typeof mockSettings) => typeof mockSettings) => {
    mockSettings = update(mockSettings);
  },
);

function MockOption({ label, onChange, testID, value }: IOptionProps) {
  return (
    <button
      aria-pressed={value}
      data-testid={testID}
      onClick={() => onChange(!value)}
      type="button"
    >
      {label}
    </button>
  );
}

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ gtMd: mockIsDesktopLayout }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsPrimitives',
  () => ({
    SettingsCheckboxRow: (props: IOptionProps) => <MockOption {...props} />,
    SettingsGroup: ({
      children,
      title,
    }: {
      children: ReactNode;
      title: string;
    }) => <section aria-label={title}>{children}</section>,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewMobileChartSettingsDialogContent',
  () => ({
    TradingViewMobileChartSettingsSwitchRow: (props: IOptionProps) => (
      <MockOption {...props} />
    ),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
}));

const { pageGroups, dialogRows } = PERP_MOBILE_CHART_TRADE_SETTINGS;

function getOptions() {
  return screen
    .getAllByRole('button')
    .map((item) => [item.textContent, item.getAttribute('aria-pressed')]);
}

describe('Perps mobile chart trade settings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings = {};
    mockIsDesktopLayout = false;
  });

  it('groups the two display switches on the settings page', () => {
    render(pageGroups);

    expect(
      screen.getByRole('region', {
        name: ETranslations.perps_chart_trade_display__title,
      }),
    ).toBeTruthy();
    expect(getOptions()).toEqual([
      [ETranslations.perps_chart_buys_sells__title, 'true'],
      [ETranslations.perps_chart_positions_orders__title, 'true'],
    ]);
  });

  it.each([
    ['settings page', pageGroups],
    ['quick settings dialog', dialogRows],
  ])('shows the saved settings in the %s', (_, content) => {
    mockSettings = { showTradeMarks: false, showChartLines: true };
    render(content);

    expect(getOptions()).toEqual([
      [ETranslations.perps_chart_buys_sells__title, 'false'],
      [ETranslations.perps_chart_positions_orders__title, 'true'],
    ]);
  });

  it.each([
    ['settings page', pageGroups],
    ['quick settings dialog', dialogRows],
  ])('saves the buys and sells switch from the %s', (_, content) => {
    mockSettings = { showChartLines: false };
    render(content);

    fireEvent.click(
      screen.getByText(ETranslations.perps_chart_buys_sells__title),
    );

    expect(mockSettings).toEqual({
      showTradeMarks: false,
      showChartLines: false,
    });
  });

  it('leaves the liquidation line following positions and orders', () => {
    // A value set with the desktop layout's own switch.
    mockSettings = { showLiquidationLine: false };
    render(pageGroups);

    fireEvent.click(
      screen.getByText(ETranslations.perps_chart_positions_orders__title),
    );

    expect(mockSettings).toEqual({
      showChartLines: false,
      showLiquidationLine: false,
    });
  });

  it('keeps the liquidation line as shown where it has its own switch', () => {
    mockIsDesktopLayout = true;
    render(pageGroups);

    fireEvent.click(
      screen.getByText(ETranslations.perps_chart_positions_orders__title),
    );

    expect(mockSettings).toEqual({
      showChartLines: false,
      showLiquidationLine: true,
    });
  });
});
