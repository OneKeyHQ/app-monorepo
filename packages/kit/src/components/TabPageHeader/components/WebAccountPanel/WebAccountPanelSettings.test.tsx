/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { WebAccountPanelSettings } from './WebAccountPanelSettings';

let mockMedia = { gtMd: false };
let mockSettings: Partial<IPerpsCustomSettings> = {};
const mockSetSettings = jest.fn(
  (update: (current: typeof mockSettings) => typeof mockSettings) => {
    mockSettings = update(mockSettings);
  },
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Dialog: { show: jest.fn() },
    Divider: () => null,
    ESwitchSize: { small: 'small' },
    Icon: () => null,
    SELECT_SEARCHABLE_PANEL_HEIGHT: 0,
    SegmentControl: () => null,
    Select: () => null,
    SizableText: Container,
    Stack: Container,
    Switch: ({
      testID,
      value,
      onChange,
    }: {
      testID: string;
      value: boolean;
      onChange: (value: boolean) => void;
    }) => (
      <input
        type="checkbox"
        data-testid={testID}
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
    ),
    Toast: { error: jest.fn(), loading: jest.fn(), success: jest.fn() },
    Tooltip: () => null,
    XStack: Container,
    YStack: Container,
    useMedia: () => mockMedia,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/MultipleClickStack', () => ({
  MultipleClickStack: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useCurrencySections', () => ({
  useCurrencySections: () => [],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/views/Setting/hooks/useLanguageSelector', () => ({
  useLanguageSelector: () => ({ options: [], value: '', onChange: jest.fn() }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{}],
  usePerpsActiveAccountStatusAtom: () => [{}],
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
  usePerpsLayoutStateAtom: () => [{}, jest.fn()],
  usePerpsSpotDustingAtom: () => [undefined],
  useSettingsPersistAtom: () => [{ theme: 'system', currencyInfo: { id: '' } }],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { emit: jest.fn() },
}));
jest.mock('./atoms/WebAccountPanelListItem', () => ({
  WebAccountPanelListItem: ({ renderRight }: { renderRight?: ReactNode }) => (
    <div>{renderRight}</div>
  ),
}));
jest.mock('./atoms/WebAccountPanelSectionTitle', () => ({
  WebAccountPanelSectionTitle: () => null,
}));

const TRADE_MARKS = 'web-account-panel-settings-show-trade-marks';
const CHART_LINES = 'web-account-panel-settings-show-chart-lines';

describe('Web account panel Perps chart switches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMedia = { gtMd: false };
    mockSettings = {};
  });

  // The chart's own menu has them there (PerpChartTradeSettingsPopover).
  it('leaves them out in the desktop layout', () => {
    mockMedia = { gtMd: true };
    render(<WebAccountPanelSettings onRequestClose={jest.fn()} />);

    expect(screen.queryByTestId(TRADE_MARKS)).toBeNull();
    expect(screen.queryByTestId(CHART_LINES)).toBeNull();
    expect(
      screen.getByTestId('web-account-panel-settings-skip-order-confirm'),
    ).toBeTruthy();
    expect(
      screen.getByTestId(
        'web-account-panel-settings-animate-new-order-book-levels',
      ),
    ).toBeTruthy();
  });

  it('keeps them where the chart has no menu', () => {
    render(<WebAccountPanelSettings onRequestClose={jest.fn()} />);

    expect(screen.getByTestId(TRADE_MARKS)).toHaveProperty('checked', true);
    expect(screen.getByTestId(CHART_LINES)).toHaveProperty('checked', true);

    fireEvent.click(screen.getByTestId(CHART_LINES));
    // Not pinned on: the liquidation line follows this switch here.
    expect(mockSettings).toEqual({ showChartLines: false });

    fireEvent.click(screen.getByTestId(TRADE_MARKS));
    expect(mockSettings).toEqual({
      showChartLines: false,
      showTradeMarks: false,
    });
  });
});
