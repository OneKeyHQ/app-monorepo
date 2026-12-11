/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';

import { PerpChartTradeSettingsPopover } from './PerpChartTradeSettingsPopover';

let mockSettings: Partial<IPerpsCustomSettings> = {};
const mockSetSettings = jest.fn(
  (update: (current: typeof mockSettings) => typeof mockSettings) => {
    mockSettings = update(mockSettings);
  },
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Checkbox: ({
    label,
    onChange,
    testID,
    value,
  }: {
    label: string;
    onChange: (value: boolean) => void;
    testID: string;
    value: boolean;
  }) => (
    <button
      aria-pressed={value}
      data-testid={testID}
      onClick={() => onChange(!value)}
      type="button"
    >
      {label}
    </button>
  ),
  Divider: () => <hr />,
  IconButton: ({ testID, title }: { testID: string; title: string }) => (
    <button data-testid={testID} type="button">
      {title}
    </button>
  ),
  Popover: ({
    renderContent,
    renderTrigger,
  }: {
    renderContent: ReactNode;
    renderTrigger: ReactNode;
  }) => (
    <div>
      {renderTrigger}
      {renderContent}
    </div>
  ),
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
}));

const OPTION_KEYS = [
  'showTradeMarks',
  'showChartLines',
  'showLiquidationLine',
  'enableChartQuickOrder',
];

function getOption(key: string) {
  return screen.getByTestId(PerpTestIDs.ChartTradeSettingsOption(key));
}

function getCheckedOptions() {
  return OPTION_KEYS.filter(
    (key) =>
      screen
        .queryByTestId(PerpTestIDs.ChartTradeSettingsOption(key))
        ?.getAttribute('aria-pressed') === 'true',
  );
}

describe('Perps chart trade settings popover', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings = {};
  });

  it('lists the four switches, all on until one is turned off', () => {
    render(<PerpChartTradeSettingsPopover showQuickOrder />);

    expect(
      screen.getByTestId(PerpTestIDs.ChartTradeSettingsTrigger).textContent,
    ).toBe(ETranslations.perps_chart_trade_display__title);
    expect(
      screen
        .getAllByRole('button', { pressed: true })
        .map((item) => [item.getAttribute('data-testid'), item.textContent]),
    ).toEqual([
      [
        PerpTestIDs.ChartTradeSettingsOption('showTradeMarks'),
        ETranslations.perps_chart_buys_sells__title,
      ],
      [
        PerpTestIDs.ChartTradeSettingsOption('showChartLines'),
        ETranslations.perps_chart_positions_orders__title,
      ],
      [
        PerpTestIDs.ChartTradeSettingsOption('showLiquidationLine'),
        ETranslations.perps_chart_liquidation_line__title,
      ],
      [
        PerpTestIDs.ChartTradeSettingsOption('enableChartQuickOrder'),
        ETranslations.perps_chart_quick_order__title,
      ],
    ]);
  });

  it('leaves quick order out where the chart takes no orders', () => {
    render(<PerpChartTradeSettingsPopover showQuickOrder={false} />);

    expect(getCheckedOptions()).toEqual([
      'showTradeMarks',
      'showChartLines',
      'showLiquidationLine',
    ]);
    expect(
      screen.queryByTestId(
        PerpTestIDs.ChartTradeSettingsOption('enableChartQuickOrder'),
      ),
    ).toBeNull();
  });

  it('shows the saved settings', () => {
    mockSettings = {
      showTradeMarks: false,
      showChartLines: false,
      enableChartQuickOrder: false,
    };
    render(<PerpChartTradeSettingsPopover showQuickOrder />);

    // The liquidation line has no value of its own yet and follows the lines.
    expect(getCheckedOptions()).toEqual([]);
  });

  // The mocked atom notifies nobody, so each change is read by a new render.
  it.each(OPTION_KEYS)('saves a change of %s alone', (key) => {
    const first = render(<PerpChartTradeSettingsPopover showQuickOrder />);
    fireEvent.click(getOption(key));
    first.unmount();

    const second = render(<PerpChartTradeSettingsPopover showQuickOrder />);
    expect(getCheckedOptions()).toEqual(
      OPTION_KEYS.filter((item) => item !== key),
    );
    fireEvent.click(getOption(key));
    second.unmount();

    render(<PerpChartTradeSettingsPopover showQuickOrder />);
    expect(getCheckedOptions()).toEqual(OPTION_KEYS);
  });
});
