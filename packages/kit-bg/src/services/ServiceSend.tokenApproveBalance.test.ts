/*
yarn jest packages/kit-bg/src/services/ServiceSend.tokenApproveBalance.test.ts

An approval's Wallet balance read on chain (OK-69386): a failed read leaves
the choice out and is logged with a reason of the app's own, never the node's
message, which can carry the account's address; a chain without the read
logs nothing.
*/
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { NotImplemented } from '@onekeyhq/shared/src/errors';

import { vaultFactory } from '../vaults/factory';

import ServiceSend from './ServiceSend';

jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn(),
}));

jest.mock('p-retry', () => ({
  __esModule: true,
  default: (fn: () => Promise<unknown>) => fn(),
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));

const mockLogReadFailed = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    transaction: {
      send: {
        tokenApproveBalanceReadFailed: (...args: unknown[]) => {
          mockLogReadFailed(...args);
        },
      },
    },
  },
}));

const networkId = 'evm--1';
const params = {
  accountId: 'account',
  networkId,
  unsignedTx: {
    encodedTx: { from: '0xowner', to: '0xtoken' },
  } as unknown as IUnsignedTxPro,
};

function makeService(read: jest.Mock) {
  jest
    .mocked(vaultFactory.getVault)
    .mockResolvedValue({ getTokenApproveBalanceOnChain: read } as never);
  return new ServiceSend({ backgroundApi: {} as never });
}

beforeEach(() => {
  mockLogReadFailed.mockClear();
});

it('hands back what the chain holds', async () => {
  const service = makeService(jest.fn().mockResolvedValue('5'));
  await expect(service.getTokenApproveBalanceOnChain(params)).resolves.toBe(
    '5',
  );
  expect(mockLogReadFailed).not.toHaveBeenCalled();
});

it('logs a failed read with a reason of its own, never the node’s message', async () => {
  const service = makeService(
    jest
      .fn()
      .mockRejectedValue(
        new Error(
          'execution reverted for 0x1111111111111111111111111111111111111111',
        ),
      ),
  );
  await expect(
    service.getTokenApproveBalanceOnChain(params),
  ).resolves.toBeUndefined();
  expect(mockLogReadFailed.mock.calls).toEqual([
    [{ network: networkId, reason: 'rpcReadFailed' }],
  ]);
});

it('logs nothing for a chain without the read', async () => {
  const service = makeService(
    jest.fn().mockRejectedValue(new NotImplemented()),
  );
  await expect(
    service.getTokenApproveBalanceOnChain(params),
  ).resolves.toBeUndefined();
  expect(mockLogReadFailed).not.toHaveBeenCalled();
});
