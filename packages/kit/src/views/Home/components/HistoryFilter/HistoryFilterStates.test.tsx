/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { HistoryFilterEmpty } from './HistoryFilterStates';

type IActiveAccount = {
  wallet?: { id: string };
  account?: { id: string; address: string; indexedAccountId?: string };
  indexedAccount?: { id: string };
  network?: {
    id: string;
    isAllNetworks?: boolean;
    isCustomNetwork?: boolean;
    explorerURL?: string;
  };
  vaultSettings?: {
    hideBlockExplorer?: boolean;
    mergeDeriveAssetsEnabled?: boolean;
  };
};

let mockActive: IActiveAccount = {};
const mockOpenExplorer = jest.fn();
const mockClearConditions = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    testID,
    onPress,
  }: {
    children: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
  Empty: ({
    title,
    button,
    testID,
  }: {
    title: string;
    button: ReactNode;
    testID?: string;
  }) => (
    <div data-testid={testID}>
      <span>{title}</span>
      {button}
    </div>
  ),
  NATIVE_HIT_SLOP: {},
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  Spinner: () => null,
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: mockActive }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));

jest.mock('@onekeyhq/kit/src/hooks/useBlockExplorerNavigation', () => ({
  useBlockExplorerNavigation: () => ({
    requiresNetworkSelection: false,
    openExplorer: mockOpenExplorer,
  }),
}));

jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openExplorerAddressUrl: jest.fn(),
}));

jest.mock(
  '@onekeyhq/kit/src/components/AddressTypeSelector/AddressTypeSelector',
  () => ({
    __esModule: true,
    default: ({
      renderSelectorTrigger,
    }: {
      renderSelectorTrigger: ReactNode;
    }) => (
      <div data-testid="address-type-selector">{renderSelectorTrigger}</div>
    ),
  }),
);

jest.mock('./HistoryFilterContext', () => ({
  useHistoryFilterConditions: () => ({ clearConditions: mockClearConditions }),
}));

jest.mock('./HistoryFilterControls', () => ({
  HISTORY_FILTER_FOCUS_RING: {},
}));

jest.mock('./useHistoryFilterBarVisible', () => ({
  useHistoryFilterBarVisible: () => true,
}));

jest.mock('./useHistoryFilterLine', () => ({
  focusHistoryFilterChip: jest.fn(),
}));

jest.mock('./useHistoryPeriods', () => ({
  formatHistoryFilterDate: () => '12/15',
}));

const RECENT_ONLY = 'wallet.history_footer_view_full_history_in_explorer';
const SINCE = 'history_filter_empty_since__msg';
const KASPA_ADDRESS = 'kaspa:qtest';

describe('HistoryFilterEmpty', () => {
  beforeEach(() => {
    mockOpenExplorer.mockClear();
    mockActive = {
      wallet: { id: 'watching' },
      account: { id: 'watching--kaspa', address: KASPA_ADDRESS },
      network: { id: 'kaspa--kaspa' },
      vaultSettings: {},
    };
  });

  // OK-69641: once nothing older can load, a single network ends like its
  // list: recent activity only, and the block explorer for the rest.
  it('says recent only and offers the explorer once nothing older loads', () => {
    render(<HistoryFilterEmpty recentOnly />);
    expect(screen.getByText(RECENT_ONLY)).toBeTruthy();
    expect(screen.getByTestId('history-filter-empty-clear')).toBeTruthy();
    fireEvent.click(screen.getByTestId('history-filter-empty-explorer'));
    expect(mockOpenExplorer).toHaveBeenCalledWith({
      accountId: 'watching--kaspa',
      indexedAccountId: undefined,
      networkId: 'kaspa--kaspa',
      address: KASPA_ADDRESS,
    });
  });

  it('keeps the since-date line and Load more while older pages are left', () => {
    render(
      <HistoryFilterEmpty scopeStart={Date.now()} onLoadMore={jest.fn()} />,
    );
    expect(screen.getByText(SINCE)).toBeTruthy();
    expect(screen.getByTestId('history-filter-empty-load-more')).toBeTruthy();
    expect(screen.queryByText(RECENT_ONLY)).toBeNull();
    expect(screen.queryByTestId('history-filter-empty-explorer')).toBeNull();
  });

  it('says nothing of an explorer on a network without one', () => {
    mockActive = {
      ...mockActive,
      network: { id: 'lightning--0' },
      vaultSettings: { hideBlockExplorer: true },
    };
    render(<HistoryFilterEmpty recentOnly />);
    expect(screen.queryByText(RECENT_ONLY)).toBeNull();
    expect(screen.queryByTestId('history-filter-empty-explorer')).toBeNull();
    expect(screen.getByTestId('history-filter-empty-clear')).toBeTruthy();
  });

  it('says nothing of an explorer on a custom network without its address', () => {
    mockActive = {
      ...mockActive,
      network: { id: 'evm--99999', isCustomNetwork: true, explorerURL: '' },
    };
    render(<HistoryFilterEmpty recentOnly />);
    expect(screen.queryByText(RECENT_ONLY)).toBeNull();
    expect(screen.queryByTestId('history-filter-empty-explorer')).toBeNull();
  });

  it('offers the explorer on a custom network that has its address', () => {
    mockActive = {
      ...mockActive,
      network: {
        id: 'evm--99999',
        isCustomNetwork: true,
        explorerURL: 'https://explorer.example',
      },
    };
    render(<HistoryFilterEmpty recentOnly />);
    expect(screen.getByText(RECENT_ONLY)).toBeTruthy();
    expect(screen.getByTestId('history-filter-empty-explorer')).toBeTruthy();
  });

  it('keeps All Networks on its explorer, which asks for a network', () => {
    mockActive = {
      ...mockActive,
      network: { id: 'onekeyall--0', isAllNetworks: true },
      vaultSettings: { hideBlockExplorer: true },
    };
    render(<HistoryFilterEmpty recentOnly />);
    expect(screen.getByText(RECENT_ONLY)).toBeTruthy();
    expect(screen.getByTestId('history-filter-empty-explorer')).toBeTruthy();
  });

  it('asks which address type where the history merges them', () => {
    mockActive = {
      wallet: { id: 'hd-1' },
      account: { id: 'hd-1--btc', address: 'bc1qtest' },
      indexedAccount: { id: 'hd-1--0' },
      network: { id: 'btc--0' },
      vaultSettings: { mergeDeriveAssetsEnabled: true },
    };
    render(<HistoryFilterEmpty recentOnly />);
    const selector = screen.getByTestId('address-type-selector');
    expect(
      selector.querySelector('[data-testid="history-filter-empty-explorer"]'),
    ).toBeTruthy();
  });
});
