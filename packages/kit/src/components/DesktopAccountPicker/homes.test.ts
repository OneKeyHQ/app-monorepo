import { homesOf } from './homes';
import { hasMenu, isHiddenWallet, whereOf } from './walletKind';

import type { IGroup } from './types';

const device = {
  id: 'hw-1',
  name: 'OneKey Pro',
  wallet: { id: 'hw-1', type: 'hw' },
  people: [],
} as unknown as IGroup;
const hidden = {
  id: 'hw-1-a',
  name: 'Hidden Wallet #1',
  wallet: { id: 'hw-1-a', type: 'hw', passphraseState: 'state' },
  parent: device.wallet,
  people: [],
} as unknown as IGroup;
const app = {
  id: 'hd-1',
  name: 'Wallet 1',
  wallet: { id: 'hd-1', type: 'hd' },
  people: [],
} as unknown as IGroup;
const homes = (...groups: IGroup[]) => homesOf(groups, 'Standard wallet') ?? [];

describe('homesOf', () => {
  it('is nothing while the wallets are not read', () => {
    expect(homesOf(undefined, 'Standard wallet')).toBeUndefined();
  });

  it('takes a device with one wallet for that wallet', () => {
    const [one, two] = homes(device, app);
    expect(one).toMatchObject({ name: 'OneKey Pro', isDevice: false });
    expect(one.wallets).toEqual([device]);
    expect(two).toMatchObject({ name: 'Wallet 1', isDevice: false });
  });

  it('gives the standard wallet a name of its own beside a hidden one', () => {
    expect(isHiddenWallet(hidden)).toBe(true);
    const [one, ...rest] = homes(device, hidden);
    expect(rest).toEqual([]);
    expect(one.isDevice).toBe(true);
    expect(one.wallets.map(whereOf)).toEqual([
      'OneKey Pro · Standard wallet',
      'OneKey Pro · Hidden Wallet #1',
    ]);
    // The device has the standard one's menu.
    expect(one.wallets.map(hasMenu)).toEqual([false, true]);
  });

  it('leaves out a standard wallet that was never made', () => {
    const [one] = homes({ ...device, missing: true }, hidden);
    expect(one.wallets.map(({ name }) => name)).toEqual(['Hidden Wallet #1']);
  });
});
