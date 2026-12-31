/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';

import { homesOf } from './homes';
import { List } from './List';
import { AccountPickerTestIDs } from './testIDs';

import type { IMenus } from './Menus';
import type { IGroup, IPerson } from './types';

const mockPick = jest.fn();
const mockReload = jest.fn(async () => undefined);
let mockGroups: IGroup[] = [];
const mockHomes = (groups: IGroup[]) => homesOf(groups, 'Standard wallet');

// The whole of the components package is one mock in tests: the desktop's own are put back, as they are.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>('../../../../components/src/desktop/Glyph'),
  ...jest.requireActual<object>('../../../../components/src/desktop/tokens'),
  ...jest.requireActual<object>('../../../../components/src/desktop/ui/button'),
  ...jest.requireActual<object>(
    '../../../../components/src/desktop/ui/command',
  ),
  ...jest.requireActual<object>('../../../../components/src/desktop/ui/empty'),
  ...jest.requireActual<object>(
    '../../../../components/src/desktop/ui/spinner',
  ),
  ...jest.requireActual<object>(
    '../../../../components/src/desktop/ui/skeleton',
  ),
  Tip: ({ children }: { children: unknown }) => children,
}));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {},
    serviceAccountSelector: { buildAccountAddressMap: async () => ({}) },
  },
}));
jest.mock('../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('../../hooks/useHardwareWalletConnectStatus', () => ({
  useHardwareWalletConnectStatus: () => ({ isWalletConnected: () => false }),
}));
jest.mock('../AccountAvatar', () => ({ AccountAvatar: () => null }));
jest.mock('../WalletAvatar', () => ({ WalletAvatar: () => null }));
jest.mock('./marks', () => ({ useMarks: () => ({ said: [], marks: null }) }));
jest.mock('./Notices', () => ({
  Notices: () => (
    <button type="button" data-testid="notice">
      Back up
    </button>
  ),
}));
jest.mock('./Purpose', () => ({
  Purpose: () => null,
  useIsForOne: () => false,
}));
jest.mock('./Menus', () => ({
  askKeyOf: () => 'asked',
  spotAt: jest.fn(),
}));
jest.mock('./useAddStandard', () => ({ useAddStandard: () => jest.fn() }));
jest.mock('./Add', () => ({
  AddBeside: () => null,
  AddButton: () => null,
}));
jest.mock('./AddToDevice', () => ({ AddToDevice: () => null }));
jest.mock('./words', () => ({
  useWords: () => ({
    accounts: 'Accounts',
    wallets: 'Wallets',
    search: 'Search',
    noMatch: (typed: string) => `None for ${typed}`,
    openHidden: 'Open a hidden wallet',
    noWallets: 'No wallets yet',
    notRead: 'Could not be read',
    retry: 'Retry',
    moreFor: (name: string) => `More: ${name}`,
    createAddressFor: (name: string) => `Create: ${name}`,
  }),
}));
jest.mock('./usePlace', () => ({
  usePlace: () => {
    const homes = mockHomes(mockGroups);
    const groups = homes?.flatMap(({ wallets }) => wallets);
    return {
      homes,
      groups,
      current: groups
        ?.flatMap(({ people }) => people)
        .find(({ current }) => current),
      editable: true,
      pick: mockPick,
      reload: mockReload,
    };
  },
}));

const personOf = (key: string, name: string, current = false) =>
  ({ key, name, current, address: '' }) as IPerson;
const groupOf = (id: string, name: string, people: IPerson[], more = {}) =>
  ({
    id,
    name,
    people,
    wallet: { id, type: id.split('-')[0], backuped: true },
    ...more,
  }) as unknown as IGroup;
const DEVICE = groupOf('hw-1', 'OneKey Pro', [personOf('p1', 'Main')]);
const HIDDEN = groupOf('hw-1-a', 'Holidays', [personOf('h1', 'Secret')], {
  wallet: { id: 'hw-1-a', type: 'hw', passphraseState: 'state' },
  parent: DEVICE.wallet,
});
const APP = groupOf('hd-1', 'Wallet 1', [
  personOf('a1', 'Trading'),
  personOf('a2', 'Savings', true),
  personOf('a3', 'Family'),
]);

const row = (key: string) =>
  screen.queryByTestId(AccountPickerTestIDs.account(key));
const field = () => screen.getByTestId(AccountPickerTestIDs.search);
const inHand = () =>
  document
    .querySelector('[data-people] [cmdk-item][data-selected="true"]')
    ?.getAttribute('data-value');
const settle = () => act(() => jest.advanceTimersByTimeAsync(100));
const press = async (key: string) => {
  fireEvent.keyDown(field(), { key });
  await settle();
};
const type = async (value: string) => {
  fireEvent.change(field(), { target: { value } });
  await settle();
};
const open = async (...groups: IGroup[]) => {
  mockGroups = groups;
  render(
    <List
      className=""
      params={{ num: 0, editable: true }}
      menus={{} as IMenus}
      close={jest.fn()}
    />,
  );
  await settle();
};

describe('the account picker', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
    Element.prototype.scrollTo = jest.fn() as Element['scrollTo'];
    Element.prototype.getAnimations = () => [];
    globalThis.matchMedia = (() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof matchMedia;
    const Observer = class {
      observe = jest.fn();

      unobserve = jest.fn();

      disconnect = jest.fn();
    };
    globalThis.ResizeObserver =
      Observer as unknown as typeof globalThis.ResizeObserver;
    globalThis.IntersectionObserver =
      Observer as unknown as typeof globalThis.IntersectionObserver;
  });
  beforeEach(() => {
    jest.useFakeTimers();
    mockPick.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('opens on the account in use, with the keyboard in the search', async () => {
    await open(DEVICE, HIDDEN, APP);
    expect(inHand()).toBe('a2');
    expect(row('a2')?.getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute('aria-activedescendant')).toBe(row('a2')?.id);
    // Only the wallet it is in.
    expect(row('p1')).toBeNull();
  });

  it('goes through the accounts and picks one by the keyboard', async () => {
    await open(DEVICE, APP);
    await press('ArrowDown');
    expect(inHand()).toBe('a3');
    await press('Home');
    expect(inHand()).toBe('a1');
    await press('Enter');
    expect(mockPick).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'a1' }),
    );
  });

  it('goes to the wallets and back, and picks nothing on the way', async () => {
    await open(DEVICE, APP);
    await press('ArrowLeft');
    await press('ArrowUp');
    expect(row('p1')).not.toBeNull();
    expect(row('a2')).toBeNull();
    expect(mockPick).not.toHaveBeenCalled();
    await press('ArrowRight');
    expect(inHand()).toBe('p1');
  });

  it('keeps a hidden wallet closed until it is opened', async () => {
    await open(DEVICE, HIDDEN);
    expect(row('h1')).toBeNull();
    await type('secret');
    expect(row('h1')).toBeNull();
    expect(screen.queryByText('Open a hidden wallet')).not.toBeNull();
    await type('holi');
    await press('Enter');
    expect(row('h1')).not.toBeNull();
    await type('secret');
    expect(row('h1')).not.toBeNull();
  });

  it('finds accounts in all the wallets, the first one in hand', async () => {
    await open(DEVICE, APP);
    await type('main');
    expect(inHand()).toBe('p1');
    expect(row('a2')).toBeNull();
    await press('Enter');
    expect(mockPick).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'p1' }),
    );
    await type('zzz');
    expect(screen.queryAllByText('None for zzz')).not.toHaveLength(0);
    await type('');
    expect(inHand()).toBe('a2');
  });

  it('says so when there is no wallet', async () => {
    mockGroups = [];
    await open();
    expect(screen.queryByText('No wallets yet')).not.toBeNull();
  });

  it('says which wallet could not be read, and reads it again', async () => {
    await open(APP, groupOf('hd-2', 'Broken', [], { failed: true }));
    expect(row('a1')).not.toBeNull();
    await press('ArrowLeft');
    await press('ArrowDown');
    expect(screen.queryByText('Could not be read')).not.toBeNull();
    fireEvent.click(screen.getByText('Retry'));
    await settle();
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('leaves Enter on a button to that button', async () => {
    await open(APP);
    fireEvent.keyDown(screen.getByTestId('notice'), { key: 'Enter' });
    await settle();
    expect(mockPick).not.toHaveBeenCalled();
  });

  it('is heard: what the lists are, and that nothing was found', async () => {
    await open(APP);
    expect(
      screen
        .getAllByRole('listbox')
        .map((list) => list.getAttribute('aria-label')),
    ).toEqual(['Wallets', 'Accounts']);
    const status = screen
      .getAllByRole('status')
      .find((one) => !one.textContent);
    await type('zzz');
    expect(status?.textContent).toBe('None for zzz');
  });
});
