/**
 * @jest-environment jsdom
 */

import type { CSSProperties, ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { PerpTestIDs } from '../../testIDs';

import { PerpMarketWorkspacePanel } from './PerpMarketWorkspacePanel';

const mockChartActionPress = jest.fn();

type IMockStackProps = {
  children?: ReactNode;
  display?: CSSProperties['display'];
  onPress?: () => void;
  render?: ReactElement;
  role?: string;
  testID?: string;
};

function mockStack({
  children,
  display,
  onPress,
  role,
  testID,
}: IMockStackProps) {
  const style = display ? { display } : undefined;
  // A pressable stack, e.g. a tab, is a button as on the web.
  return onPress ? (
    <button
      data-testid={testID}
      onClick={onPress}
      role={role}
      style={style}
      type="button"
    >
      {children}
    </button>
  ) : (
    <div data-testid={testID} role={role} style={style}>
      {children}
    </div>
  );
}

jest.mock('@onekeyhq/components', () => ({
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: (props: IMockStackProps) => mockStack(props),
  YStack: (props: IMockStackProps) => mockStack(props),
  useMedia: () => ({ gtXl: true }),
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsLayoutStateAtom: () => [{}, jest.fn()],
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));

jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({
    baseName: 'BTC',
    coin: 'BTC',
    displayName: 'BTC',
    mode: 'perp',
  }),
}));

// The chart puts one view action wherever the workspace has it go.
jest.mock('../PerpCandles', () => ({
  PerpCandles: () => {
    const { useContext } = jest.requireActual<typeof import('react')>('react');
    const { TradingViewDesktopHeaderActionsContext } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext')
    >(
      '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext',
    );
    const renderHeaderActions = useContext(
      TradingViewDesktopHeaderActionsContext,
    );
    const action = (
      <button
        data-testid="chart-view-action"
        onClick={mockChartActionPress}
        type="button"
      >
        Expand
      </button>
    );
    return (
      <div data-testid="chart-row">
        {renderHeaderActions ? renderHeaderActions(action) : action}
      </div>
    );
  },
}));

jest.mock('../PerpOrderBook', () => ({ PerpOrderBook: () => null }));
jest.mock('../PerpRecentTrades', () => ({
  PerpRecentTrades: () => null,
  useRecentTradesForeground: () => true,
}));
jest.mock('./PerpFundingChart', () => ({ PerpFundingChart: () => null }));
jest.mock('./PerpMarketDetailContent', () => ({
  PERP_MARKET_INFO_TAB_KEYS: [],
  PerpMarketDetailContent: () => null,
}));

describe('chart view actions in the workspace tabs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(platformEnv, 'isNative', false);
    jest.replaceProperty(platformEnv, 'isWeb', true);
  });

  afterEach(() => jest.restoreAllMocks());

  const slot = () => screen.getByTestId(PerpTestIDs.WorkspaceChartActions);

  it('shows them at the end of the tabs row while the chart is selected', () => {
    render(<PerpMarketWorkspacePanel />);

    const action = screen.getByTestId('chart-view-action');
    expect(slot().contains(action)).toBe(true);
    expect(screen.getByTestId('chart-row').contains(action)).toBe(false);
    // After the tabs, in the same row.
    const tabList = screen.getByRole('tablist');
    expect(slot().parentElement).toBe(tabList.parentElement);
    expect(tabList.nextElementSibling).toBe(slot());
    expect(slot().style.display).toBe('flex');
    expect(slot().style.marginLeft).toBe('auto');

    fireEvent.click(action);
    expect(mockChartActionPress).toHaveBeenCalledTimes(1);
  });

  it.each(['info', 'funding'])(
    'hides them on the %s view and shows them again back on the chart',
    (view) => {
      render(<PerpMarketWorkspacePanel />);

      act(() => {
        fireEvent.click(screen.getByTestId(`perp-workspace-tab-${view}`));
      });
      expect(screen.queryByTestId('chart-view-action')).toBeNull();
      expect(slot().style.display).toBe('none');

      act(() => {
        fireEvent.click(screen.getByTestId('perp-workspace-tab-chart'));
      });
      expect(slot().contains(screen.getByTestId('chart-view-action'))).toBe(
        true,
      );
      expect(slot().style.display).toBe('flex');
    },
  );
});
