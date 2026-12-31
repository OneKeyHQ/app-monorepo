/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { SiteAccounts } from './SiteAccounts';
import { DesktopBrowserTestIDs } from './testIDs';

import type { IDesktopAccountPickerProps } from '../../../components/DesktopAccountPicker';

type IOne = { num: number; indexedAccountId: string; networkId: string };
let mockPicker: IDesktopAccountPickerProps | undefined;
let mockMode: 'kept' | 'apart' = 'kept';
let mockAccounts: IOne[] = [];
let mockSame = false;
const mockToWallet = jest.fn();

function mockPass({ children }: { children?: ReactNode }) {
  return children;
}
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
// The whole of the components package is one mock in tests.
jest.mock('@onekeyhq/components', () => ({
  Glyph: () => null,
  Tip: mockPass,
  useCut: () => ({ cut: false, ref: { current: null } }),
  Popover: ({
    renderTrigger,
    renderContent,
  }: {
    renderTrigger: ReactNode;
    renderContent: ReactNode;
  }) => (
    <>
      {renderTrigger}
      {renderContent}
    </>
  ),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDApp: { findInjectedAccountByOrigin: async () => mockAccounts },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: mockPass,
}));
jest.mock(
  '../../../components/AccountSelector/hooks/useNetworkSelectorTrigger',
  () => ({ useNetworkSelectorTrigger: () => ({ activeAccount: {} }) }),
);
jest.mock('../../../components/DesktopAccountPicker', () => ({
  DesktopAccountPicker: (props: IDesktopAccountPickerProps) => {
    mockPicker = props;
    return props.children;
  },
  DesktopAccountPickerTrigger: () => null,
}));
jest.mock('../../../components/DesktopFrame/frame', () => ({
  useFrame: () => ({ collapsed: false }),
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { ready: true, accountName: 'Account #2' },
  }),
}));
jest.mock('../../DAppConnection/hooks/useHandleAccountChanged', () => ({
  useHandleDiscoveryAccountChanged: jest.fn(),
}));
jest.mock('../components/HeaderRightToolBar', () => ({
  ConnectedAccountSelectorMirror: mockPass,
}));
jest.mock('../components/SyncDappAccountToHomeProvider', () => ({
  SyncDappAccountToHomeProvider: () => null,
  useSyncDappAccountToHomeAccount: () => ({
    syncDappAccountToWallet: mockToWallet,
  }),
}));
jest.mock('../hooks/useDAppNotifyChanges', () => ({
  useShouldUpdateConnectedAccount: () => ({
    handleAccountInfoChanged: jest.fn(),
  }),
}));
jest.mock('./parts', () => ({
  Chip: ({ children }: { children: ReactNode }) => children,
  ChipAccount: () => null,
  ChipName: () => null,
  ChipNetwork: () => null,
  ChipStack: () => null,
}));
jest.mock('./relation', () => ({
  isWallets: () => mockSame,
  peopleIn: () => 2,
  useKeptApart: () => mockMode === 'apart',
  useKeptTogether: () => mockMode === 'kept',
  useLasting: (different: boolean) => different,
  useNow: (stored: IOne) => stored,
  useWalletAccount: () => ({}),
}));
jest.mock('./SiteMenu', () => ({
  SiteMenu: ({ change }: { change: (close: () => void) => ReactNode }) =>
    change(jest.fn()),
  SiteMenuItem: ({
    onClick,
    'data-testid': testID,
  }: {
    onClick: () => void;
    'data-testid': string;
  }) => (
    <button type="button" data-testid={testID} onClick={onClick}>
      Switch
    </button>
  ),
}));
jest.mock('./SitePanel', () => {
  const List = ({
    accounts,
    onPick,
  }: {
    accounts: IOne[];
    onPick: (one: IOne) => void;
  }) =>
    accounts.map((one) => (
      <button
        key={one.num}
        type="button"
        data-testid={`pick-${one.num}`}
        onClick={() => onPick(one)}
      >
        Pick
      </button>
    ));
  return { SiteAccountList: List, SitePanel: List };
});
jest.mock('./useSiteAccounts', () => ({
  useSiteAccounts: () => ({ accounts: mockAccounts, refresh: jest.fn() }),
}));

const ETH = { num: 0, indexedAccountId: 'hd-1--1', networkId: 'evm--1' };
const SOL = { num: 3, indexedAccountId: 'hd-1--2', networkId: 'sol--101' };
const open = () =>
  render(<SiteAccounts origin="https://lido.fi" host="lido.fi" />);
const picked = (indexedAccountId: string, num = 0) =>
  act(async () => {
    appEventBus.emit(EAppEventBusNames.ConfirmAccountSelected, {
      num,
      indexedAccountId,
    } as never);
  });

describe('SiteAccounts', () => {
  beforeEach(() => {
    mockPicker = undefined;
    mockMode = 'kept';
    mockAccounts = [ETH];
    mockSame = false;
    mockToWallet.mockReset();
  });

  it('lists what the site can use, only to choose from', () => {
    open();
    expect(mockPicker).toMatchObject({
      num: 0,
      linkNetwork: true,
      hideNonBackedUpWallet: true,
      open: false,
    });
    expect(mockPicker?.editable).toBeUndefined();
  });

  it('takes the wallet along when the account in use at the site is picked there', async () => {
    open();
    // Picked anywhere else, as in the sidebar.
    await picked(ETH.indexedAccountId);
    expect(mockToWallet).not.toHaveBeenCalled();
    act(() => mockPicker?.onOpenChange?.(true));
    await picked('hd-1--9');
    expect(mockToWallet).not.toHaveBeenCalled();
    await picked(ETH.indexedAccountId);
    expect(mockToWallet).toHaveBeenCalledWith({ dAppAccountInfos: [ETH] });
    mockToWallet.mockReset();
    act(() => mockPicker?.onOpenChange?.(false));
    await picked(ETH.indexedAccountId);
    expect(mockToWallet).not.toHaveBeenCalled();
  });

  it('opens from the menu where the site is on its own account', () => {
    mockMode = 'apart';
    open();
    expect(mockPicker?.open).toBe(false);
    fireEvent.click(screen.getByTestId(DesktopBrowserTestIDs.switchAccount));
    expect(mockPicker).toMatchObject({ num: 0, open: true });
    act(() => mockPicker?.onOpenChange?.(false));
    expect(mockPicker?.open).toBe(false);
  });

  it.each(['kept', 'apart'] as const)(
    'is for the one of several that was pressed: %s',
    (mode) => {
      mockMode = mode;
      mockAccounts = [ETH, SOL];
      open();
      expect(mockPicker).toBeUndefined();
      fireEvent.click(screen.getByTestId('pick-3'));
      expect(mockPicker).toMatchObject({ num: 3, open: true });
    },
  );
});
