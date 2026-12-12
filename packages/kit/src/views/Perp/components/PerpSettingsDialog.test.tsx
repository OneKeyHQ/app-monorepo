/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  PerpSettingsPopover,
  showPerpSettingsDialog,
} from './PerpSettingsDialog';

const mockDialogShow = jest.fn();
let mockIsNative = false;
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
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDev: false,
    get isNative() {
      return mockIsNative;
    },
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Dialog: {
      show: (options: unknown) => {
        mockDialogShow(options);
      },
    },
    ESwitchSize: { small: 'small' },
    Icon: () => null,
    Popover: ({
      renderContent,
    }: {
      renderContent: (props: { closePopover: () => void }) => ReactNode;
    }) => <div>{renderContent({ closePopover: jest.fn() })}</div>,
    SizableText: Container,
    Switch: ({
      value,
      onChange,
    }: {
      value: boolean;
      onChange: (value: boolean) => void;
    }) => (
      <input
        type="checkbox"
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
    ),
    Toast: { error: jest.fn(), loading: jest.fn(), success: jest.fn() },
    XStack: Container,
    YStack: Container,
    runAfterActionListClose: jest.fn(),
    useMedia: () => mockMedia,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children, title }: { children?: ReactNode; title: string }) => (
    <div data-testid={title}>
      {title}
      {children}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsAbstractionModeAtom: () => [undefined],
  usePerpsActiveAccountAtom: () => [{}],
  usePerpsActiveAccountStatusAtom: () => [{}],
  usePerpsCommonConfigPersistAtom: () => [{}],
  usePerpsCustomSettingsAtom: () => [mockSettings, mockSetSettings],
  usePerpsLayoutStateAtom: () => [{}, jest.fn()],
  usePerpsSpotDustingAtom: () => [undefined],
}));
jest.mock('../hooks/useShowGuide', () => ({
  useShowGuide: () => ({ showGuide: jest.fn() }),
}));
jest.mock('../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('./PerpLayoutSettings', () => ({
  PerpLayoutSettingsContent: () => null,
  PerpLayoutSettingsEntry: () => null,
  PerpPositionActionsSettingsContent: () => null,
  showPerpLayoutSettingsDialog: jest.fn(),
}));
jest.mock('./PerpMenu', () => ({
  PerpMenu: ({ settingsContent }: { settingsContent: ReactNode }) =>
    settingsContent,
}));
jest.mock('./PerpsActivityCenterAction', () => ({
  PerpsActivityCenterContent: () => null,
}));

const CHART_SWITCH_TITLES = [
  ETranslations.perps_settings_shows_buy_sell_title,
  ETranslations.perps_settings_shows_positions_title,
];

function renderMobileDialog() {
  showPerpSettingsDialog({
    title: 'More',
    onOpenPortfolio: jest.fn(),
    onOpenReferral: jest.fn(),
  });
  const [{ renderContent }] = mockDialogShow.mock.calls[0] as [
    { renderContent: ReactNode },
  ];
  render(renderContent);
}

describe('Perps settings menu chart switches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsNative = false;
    mockMedia = { gtMd: false };
    mockSettings = {};
  });

  // The chart's own menu has them there (PerpChartTradeSettingsPopover).
  it('leaves them out of the desktop layout menu', () => {
    mockMedia = { gtMd: true };
    render(
      <PerpSettingsPopover renderTrigger={null} onOpenReferral={jest.fn()} />,
    );

    for (const title of CHART_SWITCH_TITLES) {
      expect(screen.queryByTestId(title)).toBeNull();
    }
    expect(screen.getByTestId(ETranslations.perp_setting_title)).toBeTruthy();
    expect(
      screen.getByTestId(
        ETranslations.perp_animate_new_order_book_levels__title,
      ),
    ).toBeTruthy();
  });

  // The chart's own settings have them there (PerpMobileChartTradeSettings).
  it.each([
    ['phone', false],
    ['tablet', true],
  ])('leaves them out of the %s app menu', (_, gtMd) => {
    mockIsNative = true;
    mockMedia = { gtMd };
    renderMobileDialog();

    for (const title of CHART_SWITCH_TITLES) {
      expect(screen.queryByTestId(title)).toBeNull();
    }
    expect(screen.getByTestId(ETranslations.perp_setting_title)).toBeTruthy();
    expect(
      screen.getByTestId(ETranslations.perp_spot_dusting__title),
    ).toBeTruthy();
  });

  it('keeps their saved values when the app menu changes order confirmation', () => {
    mockIsNative = true;
    mockSettings = {
      skipOrderConfirm: false,
      showTradeMarks: false,
      showChartLines: false,
    };
    renderMobileDialog();

    fireEvent.click(
      within(screen.getByTestId(ETranslations.perp_setting_title)).getByRole(
        'checkbox',
      ),
    );

    expect(mockSettings).toEqual({
      skipOrderConfirm: true,
      showTradeMarks: false,
      showChartLines: false,
    });
  });

  // The TradingView chart has no settings there to hold them.
  it('keeps them in the narrow web menu', () => {
    renderMobileDialog();

    for (const title of CHART_SWITCH_TITLES) {
      expect(
        within(screen.getByTestId(title)).getByRole('checkbox'),
      ).toHaveProperty('checked', true);
    }
  });

  it('turns positions, orders and the liquidation line off together', () => {
    renderMobileDialog();

    fireEvent.click(
      within(
        screen.getByTestId(ETranslations.perps_settings_shows_positions_title),
      ).getByRole('checkbox'),
    );

    // Not pinned on: the liquidation line follows this switch here.
    expect(mockSettings).toEqual({ showChartLines: false });
  });

  it('turns buy and sell marks off', () => {
    renderMobileDialog();

    fireEvent.click(
      within(
        screen.getByTestId(ETranslations.perps_settings_shows_buy_sell_title),
      ).getByRole('checkbox'),
    );

    expect(mockSettings).toEqual({ showTradeMarks: false });
  });
});
