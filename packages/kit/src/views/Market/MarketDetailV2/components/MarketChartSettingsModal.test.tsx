/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import type { ITradingViewChartSettingsValue } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import type { ITradingViewChartSettingsProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewChartSettings';
import {
  type ITradingViewNativeChartSettings,
  createTradingViewNativeChartSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import MarketChartSettingsModal, {
  showMarketChartSettingsDialog,
} from './MarketChartSettingsModal';

type IChartSettingsUpdater = (
  currentSettings: ITradingViewNativeChartSettings,
) => ITradingViewNativeChartSettings;
type IChartSourceRowProps = {
  chartMode: 'native' | 'tradingView';
  isDisabled: boolean;
  onChartSwitch: () => void;
};
type IGetNativeSettingsParams = {
  currentSettings: ITradingViewNativeChartSettings;
  value: ITradingViewChartSettingsValue;
};

const mockTradingViewChartSettings = jest.fn<
  null,
  [ITradingViewChartSettingsProps]
>(() => null);
const mockSetChartSettings = jest.fn<Promise<void>, [IChartSettingsUpdater]>();
const mockGetTradingViewNativeChartSettings = jest.fn<
  ITradingViewNativeChartSettings,
  [IGetNativeSettingsParams]
>();
const mockPanelValue = {} as ITradingViewChartSettingsValue;
const mockCloseDialog = jest.fn();
const mockShowTradingViewChartSettingsDialog = jest.fn<
  void,
  [{ renderContent: (closeDialog: () => void) => ReactNode }]
>();
let mockIsMobileLayout = false;
let mockIsNative = false;
let mockIsNativeIOSPad = false;
let mockChartSettings = createTradingViewNativeChartSettings();
const mockNavigationPop = jest.fn();
const mockChartSourceRow = jest.fn<null, [IChartSourceRowProps]>(() => null);
let mockRouteParams:
  | {
      showPreviousClose?: boolean;
      showNavigationButtons?: boolean;
      showChartType?: boolean;
      chartMode?: 'native' | 'tradingView';
      isChartSwitchDisabled?: boolean;
      onChartSwitch?: () => void;
      hostGroups?: ReactNode;
    }
  | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Page = ({ children }: { children?: ReactNode }) => <>{children}</>;
  Page.Header = () => null;
  Page.Body = ({ children }: { children?: ReactNode }) => <>{children}</>;

  return {
    Page,
    useMedia: () => ({ md: mockIsMobileLayout }),
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return mockIsNative;
    },
    get isNativeIOSPad() {
      return mockIsNativeIOSPad;
    },
  },
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings',
  () => ({
    TradingViewChartSettings: (props: ITradingViewChartSettingsProps) =>
      mockTradingViewChartSettings(props),
    showTradingViewChartSettingsDialog: (options: {
      renderContent: (closeDialog: () => void) => ReactNode;
    }) => mockShowTradingViewChartSettingsDialog(options),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartSettingsAdapter',
  () => ({
    getTradingViewChartSettingsValue: () => mockPanelValue,
    getTradingViewNativeChartSettings: (params: IGetNativeSettingsParams) =>
      mockGetTradingViewNativeChartSettings(params),
  }),
);

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockNavigationPop,
}));

jest.mock('./MarketChartSourceSettingsRow', () => ({
  MarketChartSourceSettingsRow: (props: IChartSourceRowProps) =>
    mockChartSourceRow(props),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketTradingViewChartSettingsPersistAtom: () => [
    mockChartSettings,
    mockSetChartSettings,
  ],
}));

describe('MarketChartSettingsModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMobileLayout = false;
    mockIsNative = false;
    mockIsNativeIOSPad = false;
    mockRouteParams = undefined;
    mockChartSettings = createTradingViewNativeChartSettings();
    mockSetChartSettings.mockImplementation((update) => {
      mockChartSettings = update(mockChartSettings);
      return Promise.resolve();
    });
    mockGetTradingViewNativeChartSettings.mockImplementation(
      ({ currentSettings }) => currentSettings,
    );
  });

  it('persists desktop changes only after confirmation', async () => {
    render(<MarketChartSettingsModal />);

    const props = mockTradingViewChartSettings.mock.calls[0][0];
    expect(props.mobileLayout).toBe(false);
    expect(props.showChartType).toBe(false);
    expect(props.onChange).toBeUndefined();
    expect(props.hiddenAppearanceSectionIds).toEqual(['events']);
    expect(props.hiddenOptionIds).toEqual([
      'countdown',
      'depth',
      'futureEvents',
      'pastEvents',
      'clickInteraction',
      'vibration',
      'previousClose',
      'navigationButtons',
    ]);

    await act(async () => {
      await props.onConfirm?.(mockPanelValue);
    });

    expect(mockSetChartSettings).toHaveBeenCalledTimes(1);
    expect(mockGetTradingViewNativeChartSettings).toHaveBeenCalledWith({
      currentSettings: mockChartSettings,
      value: mockPanelValue,
    });
  });

  it('saves pending edits, then leaves settings before switching', async () => {
    mockIsMobileLayout = true;
    const handleChartSwitch = jest.fn();
    const confirmDraft = jest.fn(() => Promise.resolve(true));
    mockRouteParams = {
      chartMode: 'native',
      isChartSwitchDisabled: true,
      onChartSwitch: handleChartSwitch,
    };
    render(<MarketChartSettingsModal />);

    const row =
      mockTradingViewChartSettings.mock.calls[0][0].renderChartDisplayLeadingRow?.(
        {
          confirmDraft,
        },
      ) as ReactElement<IChartSourceRowProps>;
    expect(row.props).toEqual(
      expect.objectContaining({ chartMode: 'native', isDisabled: true }),
    );

    await act(async () => {
      row.props.onChartSwitch();
    });

    expect(confirmDraft).toHaveBeenCalledTimes(1);
    expect(mockNavigationPop).toHaveBeenCalledTimes(1);
    expect(handleChartSwitch).toHaveBeenCalledTimes(1);
    expect(confirmDraft.mock.invocationCallOrder[0]).toBeLessThan(
      mockNavigationPop.mock.invocationCallOrder[0],
    );
    expect(mockNavigationPop.mock.invocationCallOrder[0]).toBeLessThan(
      handleChartSwitch.mock.invocationCallOrder[0],
    );
  });

  it('stays on settings when pending edits fail to save', async () => {
    mockIsMobileLayout = false;
    const handleChartSwitch = jest.fn();
    mockRouteParams = {
      chartMode: 'native',
      onChartSwitch: handleChartSwitch,
    };
    render(<MarketChartSettingsModal />);

    const row =
      mockTradingViewChartSettings.mock.calls[0][0].renderChartDisplayLeadingRow?.(
        {
          confirmDraft: () => Promise.resolve(false),
        },
      ) as ReactElement<IChartSourceRowProps>;

    await act(async () => {
      row.props.onChartSwitch();
    });

    expect(mockNavigationPop).not.toHaveBeenCalled();
    expect(handleChartSwitch).not.toHaveBeenCalled();
  });

  it('keeps chart style on wide native screens opened from the chart', () => {
    mockIsMobileLayout = false;
    mockRouteParams = { showChartType: true };
    render(<MarketChartSettingsModal />);

    const props = mockTradingViewChartSettings.mock.calls[0][0];
    expect(props.mobileLayout).toBe(false);
    expect(props.showChartType).toBe(true);
  });

  it('passes the host page groups to the settings', () => {
    const hostGroups = <div />;
    mockIsMobileLayout = true;
    mockRouteParams = { hostGroups };
    render(<MarketChartSettingsModal />);

    expect(mockTradingViewChartSettings.mock.calls[0][0].hostGroups).toBe(
      hostGroups,
    );
  });

  it('omits the chart switch when the chart cannot switch source', () => {
    mockIsMobileLayout = true;
    render(<MarketChartSettingsModal />);

    expect(
      mockTradingViewChartSettings.mock.calls[0][0]
        .renderChartDisplayLeadingRow,
    ).toBeUndefined();
  });

  it('persists mobile changes immediately when no footer is rendered', () => {
    mockIsMobileLayout = true;
    render(<MarketChartSettingsModal />);

    const props = mockTradingViewChartSettings.mock.calls[0][0];
    expect(props.mobileLayout).toBe(true);
    expect(props.showChartType).toBe(true);

    act(() => {
      props.onChange?.(mockPanelValue);
    });

    expect(mockSetChartSettings).toHaveBeenCalledTimes(1);
  });

  it('keeps dialog edits in a draft and saves them only on confirmation', async () => {
    showMarketChartSettingsDialog();
    render(
      mockShowTradingViewChartSettingsDialog.mock.calls[0][0].renderContent(
        mockCloseDialog,
      ),
    );

    const props = mockTradingViewChartSettings.mock.calls[0][0];
    expect(props.usePageFooter).toBe(false);
    expect(props.mobileLayout).toBe(false);
    expect(props.onChange).toBeUndefined();
    expect(props.hiddenOptionIds).toContain('clickInteraction');
    expect(props.hiddenOptionIds).toContain('vibration');
    expect(props.hiddenOptionIds).toContain('previousClose');
    expect(props.hiddenOptionIds).toContain('navigationButtons');

    act(() => {
      props.onCancel?.();
    });
    expect(mockCloseDialog).toHaveBeenCalledTimes(1);
    expect(mockSetChartSettings).not.toHaveBeenCalled();

    await act(async () => {
      await props.onConfirm?.(mockPanelValue);
      await props.onConfirmSuccess?.();
    });
    expect(mockSetChartSettings).toHaveBeenCalledTimes(1);
    expect(mockGetTradingViewNativeChartSettings).toHaveBeenCalledWith({
      currentSettings: mockChartSettings,
      value: mockPanelValue,
    });
    expect(mockCloseDialog).toHaveBeenCalledTimes(2);
  });

  it("keeps an open dialog on the chart's current sections", () => {
    const extraSections = [
      {
        id: 'own',
        icon: 'AlignLeftOutline' as const,
        label: 'Own',
        Component: () => null,
      },
    ];
    let sections: typeof extraSections | undefined = extraSections;
    const listeners = new Set<() => void>();
    const setSections = (next: typeof sections) => {
      sections = next;
      listeners.forEach((onChange) => onChange());
    };
    showMarketChartSettingsDialog({
      extraSections: {
        getSnapshot: () => sections,
        subscribe: (onChange) => {
          listeners.add(onChange);
          return () => {
            listeners.delete(onChange);
          };
        },
      },
    });
    render(
      mockShowTradingViewChartSettingsDialog.mock.calls[0][0].renderContent(
        mockCloseDialog,
      ),
    );
    const getShownSections = () =>
      mockTradingViewChartSettings.mock.calls.at(-1)?.[0].extraSections;
    expect(getShownSections()).toBe(extraSections);

    // The chart stops offering its section while the dialog is open.
    act(() => setSections(undefined));
    expect(getShownSections()).toBeUndefined();

    act(() => setSections(extraSections));
    expect(getShownSections()).toBe(extraSections);
  });

  it('exposes the implemented click interaction only on native platforms', () => {
    mockIsNative = true;
    render(<MarketChartSettingsModal />);

    expect(
      mockTradingViewChartSettings.mock.calls[0][0].hiddenOptionIds,
    ).toEqual([
      'countdown',
      'depth',
      'futureEvents',
      'pastEvents',
      'previousClose',
      'navigationButtons',
    ]);
  });

  it('offers vibration on phones only, not on iPads', () => {
    mockIsNative = true;
    mockIsNativeIOSPad = true;
    render(<MarketChartSettingsModal />);

    const hiddenOptionIds =
      mockTradingViewChartSettings.mock.calls[0][0].hiddenOptionIds;
    expect(hiddenOptionIds).toContain('vibration');
    // An iPad still takes taps.
    expect(hiddenOptionIds).not.toContain('clickInteraction');
  });

  it('offers navigation buttons only when the chart opts in', () => {
    mockIsNative = true;
    mockIsMobileLayout = true;
    mockRouteParams = { showNavigationButtons: true };
    render(<MarketChartSettingsModal />);
    expect(
      mockTradingViewChartSettings.mock.calls.at(-1)?.[0].hiddenOptionIds,
    ).not.toContain('navigationButtons');

    showMarketChartSettingsDialog({ showNavigationButtons: true });
    render(
      mockShowTradingViewChartSettingsDialog.mock.calls[0][0].renderContent(
        mockCloseDialog,
      ),
    );

    expect(
      mockTradingViewChartSettings.mock.calls.at(-1)?.[0].hiddenOptionIds,
    ).not.toContain('navigationButtons');
  });

  it('offers Prev close only when the chart opts in', () => {
    mockRouteParams = { showPreviousClose: true };
    render(<MarketChartSettingsModal />);

    expect(
      mockTradingViewChartSettings.mock.calls[0][0].hiddenOptionIds,
    ).not.toContain('previousClose');

    showMarketChartSettingsDialog({ showPreviousClose: true });
    render(
      mockShowTradingViewChartSettingsDialog.mock.calls[0][0].renderContent(
        mockCloseDialog,
      ),
    );

    expect(
      mockTradingViewChartSettings.mock.calls.at(-1)?.[0].hiddenOptionIds,
    ).not.toContain('previousClose');
  });
});
