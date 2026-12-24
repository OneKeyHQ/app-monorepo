import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import ServiceAccount from './ServiceAccount';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

const mockGetWalletSafe = jest.fn();
const mockUpdateWalletOrder = jest.fn();
jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getWalletSafe: (params: unknown): unknown => mockGetWalletSafe(params),
    updateWalletOrder: (params: unknown): unknown =>
      mockUpdateWalletOrder(params),
  },
}));

// The order the database returns: a hidden wallet carries that of its parent.
const parentOrder = 2;
const buildWallet = (
  id: string,
  walletNo: number,
  { saved, state }: { saved?: number; state?: string } = {},
) => {
  const ownOrder = saved ?? walletNo;
  return {
    id,
    type: id.split('-')[0],
    associatedDevice: id.split('-')[1],
    passphraseState: state,
    walletNo,
    walletOrderSaved: saved,
    walletOrder: state ? parentOrder + ownOrder / 1_000_000 : ownOrder,
  } as IDBWallet;
};
const wallets = [
  buildWallet('hd-1', 1),
  buildWallet('hw-one', parentOrder),
  buildWallet('hw-one-a', 3, { state: 'a' }),
  buildWallet('hw-one-b', 4, { state: 'b' }),
  buildWallet('hw-one-c', 5, { state: 'c', saved: 3.5 }),
  buildWallet('hw-two', 6, { saved: 1.5 }),
  buildWallet('hw-two-d', 7, { state: 'd' }),
  buildWallet('qr-one-e', 8, { state: 'e' }),
];

describe('insertWalletOrder', () => {
  const service = Object.create(ServiceAccount.prototype) as ServiceAccount;
  const insert = (target: string, start?: string, end?: string) =>
    service.insertWalletOrder({
      targetWalletId: target,
      startWalletId: start,
      endWalletId: end,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetWalletSafe.mockImplementation(
      async ({ walletId }: { walletId: string }) =>
        wallets.find(({ id }) => id === walletId),
    );
  });

  it.each([
    ['first', 'hw-one-b', undefined, 'hw-one-a', 1.5],
    ['between', 'hw-one-b', 'hw-one-a', 'hw-one-c', 3.25],
    ['last', 'hw-one-a', 'hw-one-b', undefined, 4.5],
  ])(
    'saves the place of a hidden wallet in its group: %s',
    async (_, target, start, end, walletOrder) => {
      await insert(target, start, end);
      expect(mockUpdateWalletOrder).toHaveBeenCalledWith({
        walletId: target,
        walletOrder,
      });
    },
  );

  it.each([
    ['first', 'hd-1', undefined, 'hw-two', 0.75],
    ['between', 'hd-1', 'hw-two', 'hw-one', 1.75],
    ['last', 'hw-two', 'hw-one', undefined, 2.5],
  ])(
    'saves the place of any other wallet in the list: %s',
    async (_, target, start, end, walletOrder) => {
      await insert(target, start, end);
      expect(mockUpdateWalletOrder).toHaveBeenCalledWith({
        walletId: target,
        walletOrder,
      });
    },
  );

  it.each([
    ['another hardware wallet', 'hw-one-a', undefined, 'hw-two-d'],
    ['the QR wallet of the same device', 'hw-one-a', 'qr-one-e', undefined],
    ['its hardware wallet', 'hw-one-a', 'hw-one', 'hw-one-b'],
    ['no group', 'hd-1', 'hw-one-a', undefined],
  ])(
    'refuses a place next to a wallet of %s',
    async (_, target, start, end) => {
      await expect(insert(target, start, end)).rejects.toThrow(
        'insertWalletOrder ERROR',
      );
      expect(mockUpdateWalletOrder).not.toHaveBeenCalled();
    },
  );
});
