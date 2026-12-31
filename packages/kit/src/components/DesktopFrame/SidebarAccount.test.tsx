/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';

import { SidebarAccount } from './SidebarAccount';

import type { IDesktopAccountPickerProps } from '../DesktopAccountPicker';

let mockPicker: IDesktopAccountPickerProps | undefined;
let mockSite: { origin: string; host: string } | undefined;
let mockKept = true;
let mockSeen: object[] = [];
let mockNetwork: object = { id: 'onekeyall--0', isAllNetworks: true };
const mockMove = jest.fn();
const mockStays = jest.fn();

jest.mock('@onekeyhq/components', () => ({}));
jest.mock('../DesktopAccountPicker', () => ({
  DesktopAccountPicker: (props: IDesktopAccountPickerProps) => {
    mockPicker = props;
    return null;
  },
  DesktopAccountPickerTrigger: () => null,
}));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getDeriveInfoItemsOfNetwork: async () => [
        { value: 'BIP84', label: 'Native SegWit' },
      ],
    },
  },
}));
jest.mock('../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      ready: true,
      wallet: { id: 'hd-1', name: 'Wallet 1' },
      account: { id: 'a1' },
      accountName: 'Account #1',
      network: mockNetwork,
    },
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { hasNoUsableWallet: () => false },
}));
jest.mock('../../views/Discovery/desktop/moveSite', () => ({
  moveSite: (...args: unknown[]) => mockMove(...args) as unknown,
}));
jest.mock('../../views/Discovery/desktop/relation', () => ({
  useKeptTogether: () => mockKept,
  useWalletAccount: () => ({ name: 'Account #1' }),
}));
jest.mock('../../views/Discovery/desktop/SiteFollows', () => ({
  SiteFollows: () => null,
  sayItStays: (...args: unknown[]) => mockStays(...args) as unknown,
}));
jest.mock('../../views/Discovery/desktop/useOpenSite', () => ({
  useOpenSite: () => mockSite,
}));
jest.mock('../../views/Discovery/desktop/useSiteAccounts', () => ({
  lastSeenAccounts: () => mockSeen,
}));
jest.mock('../../views/Discovery/pages/Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (view: unknown) => view,
}));
jest.mock('../../views/Onboarding/hooks/useToOnBoardingPage', () => ({
  useToOnBoardingPage: () => jest.fn(),
}));
jest.mock('../AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: unknown }) =>
    children,
}));
jest.mock('./places', () => ({ openedOn: () => undefined }));
jest.mock('./WhoAvatar', () => ({ WhoAvatar: () => null }));

const LIDO = { origin: 'https://lido.fi', host: 'lido.fi' };
const ONE = { num: 0, networkId: 'btc--0', deriveType: 'BIP86' };
const open = (name: ETabRoutes = ETabRoutes.MultiTabBrowser) => {
  render(<SidebarAccount route={{ name } as never} />);
  act(() => mockPicker?.onOpenChange?.(true));
  return mockPicker;
};

describe('SidebarAccount', () => {
  beforeEach(() => {
    mockSite = LIDO;
    mockKept = true;
    mockSeen = [ONE];
    mockNetwork = { id: 'onekeyall--0', isAllNetworks: true };
    mockMove.mockReset();
    mockStays.mockReset();
  });

  it('lists the wallet’s own accounts, whatever the site is on', () => {
    expect(open()).toMatchObject({
      num: 0,
      editable: true,
      linkNetwork: false,
      linkNetworkId: undefined,
    });
  });

  it('is on one network where the wallet or the page is', () => {
    mockNetwork = { id: 'evm--1' };
    expect(open()).toMatchObject({
      linkNetwork: true,
      linkNetworkId: 'evm--1',
    });
    expect(open(ETabRoutes.Perp)?.linkNetworkId).not.toBe('evm--1');
  });

  it('has the site over the accounts only where it goes along', () => {
    expect(open()?.site).toMatchObject({
      origin: LIDO.origin,
      networkId: 'btc--0',
      deriveType: 'BIP86',
    });
    // On several chains a site keeps its own.
    mockSeen = [ONE, { ...ONE, num: 1 }];
    expect(open()?.site).toBeUndefined();
    mockSeen = [];
    expect(open()?.site).toBeUndefined();
    mockSeen = [ONE];
    mockKept = false;
    expect(open()?.site).toBeUndefined();
    mockKept = true;
    mockSite = undefined;
    expect(open()?.site).toBeUndefined();
  });

  it('says why where the site cannot have that kind of address', async () => {
    const site = open()?.site;
    mockMove.mockResolvedValueOnce('moved');
    expect(await site?.changeType('BIP84')).toBe(true);
    expect(mockMove).toHaveBeenCalledWith(
      LIDO.origin,
      expect.anything(),
      ONE,
      'BIP84',
    );
    expect(mockStays).not.toHaveBeenCalled();
    mockMove.mockResolvedValueOnce('no-address');
    expect(await site?.changeType('BIP84')).toBe(false);
    expect(mockStays).toHaveBeenCalledWith(
      'lido.fi',
      expect.anything(),
      ONE,
      'no-address',
      'Native SegWit',
    );
  });
});
