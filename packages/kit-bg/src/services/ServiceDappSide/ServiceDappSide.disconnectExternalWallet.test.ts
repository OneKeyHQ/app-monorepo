/* eslint-disable import/first */

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('../../connectors/externalWalletFactory', () => ({
  __esModule: true,
  default: {},
}));

let mockDisconnectedAccountIdsState: Record<string, boolean> = {};

jest.mock('../../states/jotai/atoms/account', () => ({
  externalWalletDisconnectedAccountIdsAtom: {
    get: jest.fn(async () => mockDisconnectedAccountIdsState),
    set: jest.fn(
      async (
        next:
          | Record<string, boolean>
          | ((prev: Record<string, boolean>) => Record<string, boolean>),
      ) => {
        mockDisconnectedAccountIdsState =
          typeof next === 'function'
            ? next(mockDisconnectedAccountIdsState)
            : next;
      },
    ),
  },
}));

import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { IMPL_EVM } from '@onekeyhq/shared/src/engine/engineConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { externalWalletDisconnectedAccountIdsAtom } from '../../states/jotai/atoms/account';

import ServiceDappSide from './ServiceDappSide';

import type { IDBExternalAccount } from '../../dbs/local/types';

const firstAddress = '0x1111111111111111111111111111111111111111';
const secondAddress = '0x2222222222222222222222222222222222222222';
const thirdAddress = '0x3333333333333333333333333333333333333333';

function buildExternalAccount(
  id = 'external--test-account',
): IDBExternalAccount {
  return {
    address: '',
    addresses: {},
    coinType: '',
    connectedAddresses: {
      [IMPL_EVM]: `${firstAddress},${secondAddress}`,
      [PERPS_NETWORK_ID]: firstAddress,
      'evm--1': thirdAddress,
    },
    connectionInfoRaw: undefined,
    id,
    impl: IMPL_EVM,
    name: 'External Account',
    path: '',
    pub: '',
    selectedAddress: {},
    type: 'variant',
  } as IDBExternalAccount;
}

describe('ServiceDappSide.disconnectExternalWallet', () => {
  const originalIsWebDappMode = platformEnv.isWebDappMode;

  beforeEach(async () => {
    await externalWalletDisconnectedAccountIdsAtom.set({});
  });

  afterEach(async () => {
    platformEnv.isWebDappMode = originalIsWebDappMode;
    await externalWalletDisconnectedAccountIdsAtom.set({});
    jest.clearAllMocks();
  });

  it('removes the disconnected external account and cleans Agent credentials in Web DApp mode', async () => {
    platformEnv.isWebDappMode = true;
    const removeHyperLiquidAgentCredentialsByUserAddresses = jest
      .fn()
      .mockResolvedValue(2);
    const account = buildExternalAccount();
    const serviceRef: { current?: ServiceDappSide } = {};
    const removeAccount = jest.fn().mockImplementation(async () => {
      // Simulate re-entrant disconnectExternalWallet call triggered by ServiceAccount.removeAccount.
      await serviceRef.current?.disconnectExternalWallet({
        account,
        skipRemoveAccount: true,
      });
    });
    const service = new ServiceDappSide({
      backgroundApi: {
        serviceAccount: {
          getDBAccount: jest.fn().mockResolvedValue(account),
          removeHyperLiquidAgentCredentialsByUserAddresses,
          removeAccount,
        },
      },
    });
    serviceRef.current = service;

    const onDisconnect = jest.fn();
    const other = jest.fn();
    const stop = service.onAccountDisconnect(account.id, onDisconnect);
    const stopOther = service.onAccountDisconnect('another-account', other);
    const disconnect = service.disconnectExternalWallet({
      account: undefined,
      accountId: account.id,
    });
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(removeAccount).not.toHaveBeenCalled();
    const during = jest.fn();
    const stopDuring = service.onAccountDisconnect(account.id, during);
    expect(during).toHaveBeenCalledTimes(1);
    await disconnect;
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    stop();
    stopOther();
    stopDuring();

    expect(
      removeHyperLiquidAgentCredentialsByUserAddresses,
    ).toHaveBeenCalledTimes(1);
    expect(
      removeHyperLiquidAgentCredentialsByUserAddresses,
    ).toHaveBeenCalledWith({
      userAddresses: [firstAddress, secondAddress, thirdAddress],
    });
    expect(removeAccount).toHaveBeenCalledTimes(1);
    expect(removeAccount).toHaveBeenCalledWith({ account });
    expect(await externalWalletDisconnectedAccountIdsAtom.get()).toEqual({});
  });

  it('does not call removeAccount again when skipRemoveAccount is true in Web DApp mode', async () => {
    platformEnv.isWebDappMode = true;
    const removeHyperLiquidAgentCredentialsByUserAddresses = jest
      .fn()
      .mockResolvedValue(1);
    const removeAccount = jest.fn();
    const account = buildExternalAccount();
    const service = new ServiceDappSide({
      backgroundApi: {
        serviceAccount: {
          getDBAccount: jest.fn().mockResolvedValue(account),
          removeHyperLiquidAgentCredentialsByUserAddresses,
          removeAccount,
        },
      },
    });

    await service.disconnectExternalWallet({
      account,
      skipRemoveAccount: true,
    });

    expect(
      removeHyperLiquidAgentCredentialsByUserAddresses,
    ).toHaveBeenCalledTimes(1);
    expect(removeAccount).not.toHaveBeenCalled();
  });

  it('keeps the account and marks only the disconnected accountId in Wallet mode', async () => {
    platformEnv.isWebDappMode = false;
    const removeHyperLiquidAgentCredentialsByUserAddresses = jest.fn();
    const removeAccount = jest.fn();
    const disconnectedAccount = buildExternalAccount(
      'external--60--eip6963--io.metamask',
    );
    const otherAccount = buildExternalAccount(
      'external--60--eip6963--so.onekey.app.wallet',
    );
    const service = new ServiceDappSide({
      backgroundApi: {
        serviceAccount: {
          getDBAccount: jest.fn().mockResolvedValue(disconnectedAccount),
          removeHyperLiquidAgentCredentialsByUserAddresses,
          removeAccount,
        },
      },
    });

    await service.disconnectExternalWallet({
      account: disconnectedAccount,
    });

    expect(
      removeHyperLiquidAgentCredentialsByUserAddresses,
    ).not.toHaveBeenCalled();
    expect(removeAccount).not.toHaveBeenCalled();
    expect(await externalWalletDisconnectedAccountIdsAtom.get()).toEqual({
      [disconnectedAccount.id]: true,
    });
    expect(
      (await externalWalletDisconnectedAccountIdsAtom.get())[otherAccount.id],
    ).toBeUndefined();
  });

  it('clears the disconnected marker when an account is manually removed in Wallet mode', async () => {
    platformEnv.isWebDappMode = false;
    const account = buildExternalAccount('external--60--eip6963--io.metamask');
    await externalWalletDisconnectedAccountIdsAtom.set({
      [account.id]: true,
    });
    const service = new ServiceDappSide({
      backgroundApi: {
        serviceAccount: {
          getDBAccount: jest.fn(),
          removeHyperLiquidAgentCredentialsByUserAddresses: jest.fn(),
          removeAccount: jest.fn(),
        },
      },
    });

    await service.disconnectExternalWallet({
      account,
      skipRemoveAccount: true,
    });

    expect(await externalWalletDisconnectedAccountIdsAtom.get()).toEqual({});
  });
});
