import axios from 'axios';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  settingsAtomInitialValue,
  settingsPersistAtom,
} from '../states/jotai/atoms/settings';

import ServiceStaking from './ServiceStaking';

const request = {
  accountId: 'external--wc--session--0',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: '0xmarket',
};

describe('account-scoped borrow reads', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shares a recent public display snapshot but lets explicit reads go to the server', async () => {
    jest
      .spyOn(settingsPersistAtom, 'get')
      .mockResolvedValue(settingsAtomInitialValue);
    const client = axios.create();
    const amount = { text: '0' };
    const reserves = {
      overview: { netWorth: amount, netApy: amount },
      supply: { assets: [] },
      borrow: { assets: [] },
      supplied: {
        assets: [],
        suppliedBalance: { title: amount },
        suppliedApy: { title: amount },
      },
      borrowed: {
        assets: [],
        borrowedBalance: { title: amount },
        borrowedApy: { title: amount },
      },
    };
    const get = jest
      .spyOn(client, 'get')
      .mockResolvedValue({ data: { data: reserves } });
    const service = new ServiceStaking({ backgroundApi: {} });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const market = {
      networkId: request.networkId,
      provider: request.provider,
      marketAddress: request.marketAddress,
    };
    const display = { ...market, shareDisplayRead: true };
    await expect(
      Promise.all([
        service.getBorrowReserves(display),
        service.getBorrowReserves(display),
      ]),
    ).resolves.toEqual([reserves, reserves]);
    await expect(service.getBorrowReserves(display)).resolves.toEqual(reserves);
    expect(get).toHaveBeenCalledTimes(1);
    await service.getBorrowReserves(market);
    await service.getBorrowReserves({ ...display, marketAddress: '0xsecond' });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('refreshes past an older account read and shares the newly started read', async () => {
    jest
      .spyOn(settingsPersistAtom, 'get')
      .mockResolvedValue(settingsAtomInitialValue);
    const now = jest.spyOn(performance, 'now').mockReturnValue(1000);
    const client = axios.create();
    const older = Promise.withResolvers<{
      data: { data: { source: string } };
    }>();
    const fresh = Promise.withResolvers<{
      data: { data: { source: string } };
    }>();
    const olderStarted = Promise.withResolvers<void>();
    const freshStarted = Promise.withResolvers<void>();
    const get = jest
      .spyOn(client, 'get')
      .mockImplementationOnce(() => {
        olderStarted.resolve();
        return older.promise;
      })
      .mockImplementationOnce(() => {
        freshStarted.resolve();
        return fresh.promise;
      });
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: { getAccountAddressForApi: async () => '0xOwner' },
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    const params = {
      ...request,
      expectedAccountAddress: '0xowner',
      shareDisplayRead: true,
    };
    const earlier = service.getBorrowReserves(params);
    await olderStarted.promise;
    now.mockReturnValue(1001);
    const concurrent = service.getBorrowReserves({
      ...params,
      minDisplayReadAt: 1001,
    });
    await freshStarted.promise;
    const manual = service.getBorrowReserves({
      ...params,
      minDisplayReadAt: 1001,
    });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(get).toHaveBeenCalledTimes(2);
    fresh.resolve({ data: { data: { source: 'fresh' } } });
    older.resolve({ data: { data: { source: 'older' } } });
    await expect(Promise.all([earlier, manual, concurrent])).resolves.toEqual([
      { source: 'older' },
      { source: 'fresh' },
      { source: 'fresh' },
    ]);
  });

  it('does not certify an empty Earn portfolio when a compatible account address is missing', async () => {
    const eth = {
      networkId: 'evm--1',
      accountId: request.accountId,
      apiAddress: '',
    };
    const getAllNetworkAccounts = jest
      .fn()
      .mockResolvedValue({ accountsInfo: [eth] });
    const service = new ServiceStaking({
      backgroundApi: { serviceAllNetwork: { getAllNetworkAccounts } },
    });
    const scope = { accountId: request.accountId, networkId: 'evm--1' };
    await expect(service.getEarnAvailableAccounts(scope)).resolves.toEqual([
      eth,
    ]);
    await expect(
      service.getEarnAvailableAccounts({ ...scope, requireComplete: true }),
    ).rejects.toThrow('Earn account address is unavailable');
    expect(getAllNetworkAccounts).toHaveBeenLastCalledWith(
      expect.objectContaining({ requireComplete: true, skipCache: true }),
    );
    // memoizee removes a rejected promise on the next turn.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    getAllNetworkAccounts.mockResolvedValue({ accountsInfo: [] });
    await expect(
      service.getEarnAvailableAccounts({ ...scope, requireComplete: true }),
    ).resolves.toEqual([]);
  });

  it.each(['reserves', 'health'] as const)(
    'rejects a changed address before the %s request',
    async (kind) => {
      const client = axios.create();
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: {} } });
      const getAccountAddressForApi = jest.fn(async () => '0xOther');
      const service = new ServiceStaking({
        backgroundApi: { serviceAccount: { getAccountAddressForApi } },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const params = { ...request, expectedAccountAddress: '0xOwner' };
      await expect(
        kind === 'reserves'
          ? service.getBorrowReserves(params)
          : service.getBorrowHealthFactor(params),
      ).rejects.toThrow('Borrow account changed');
      expect(get).not.toHaveBeenCalled();
    },
  );

  it.each(['reserves', 'health'] as const)(
    'sends only the verified address to the %s endpoint',
    async (kind) => {
      const client = axios.create();
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: {} } });
      const getAccountAddressForApi = jest.fn(async () => '0xOwner');
      const service = new ServiceStaking({
        backgroundApi: { serviceAccount: { getAccountAddressForApi } },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const params = { ...request, expectedAccountAddress: '0xowner' };
      if (kind === 'reserves') await service.getBorrowReserves(params);
      else await service.getBorrowHealthFactor(params);
      expect(get).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          params: expect.objectContaining({ accountAddress: '0xOwner' }),
        }),
      );
      expect(get).toHaveBeenCalledWith(expect.any(String), {
        params: expect.not.objectContaining({
          expectedAccountAddress: expect.anything(),
        }),
      });
      expect(get).toHaveBeenCalledWith(expect.any(String), {
        params: expect.not.objectContaining({ accountId: expect.anything() }),
      });
    },
  );

  it.each(['reserves', 'health'] as const)(
    'treats case-sensitive Solana addresses as different for %s',
    async (kind) => {
      const client = axios.create();
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: {} } });
      const getAccountAddressForApi = jest.fn(async () => 'addressA');
      const service = new ServiceStaking({
        backgroundApi: { serviceAccount: { getAccountAddressForApi } },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const params = {
        ...request,
        networkId: 'sol--101',
        expectedAccountAddress: 'AddressA',
      };
      await expect(
        kind === 'reserves'
          ? service.getBorrowReserves(params)
          : service.getBorrowHealthFactor(params),
      ).rejects.toThrow('Borrow account changed');
      expect(get).not.toHaveBeenCalled();
    },
  );
});

describe('recovering an Earn swap broadcast', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it('restores a destination only after verifying its account and accepted transaction', async () => {
    const candidate = {
      attemptId: 'attempt',
      source: { scope: 'source', txId: 'swap' },
      recovery: {
        uuid: 'deposit-uuid',
        accountId: 'account',
        networkId: 'evm--1',
        accountAddress: '0xabc',
      },
    };
    const funding = {
      status: 'unknown' as const,
      destinationRecovery: candidate.recovery,
    };
    const getFunding = jest.fn(async () => funding);
    const getDestinationRecoveryCandidate = jest.fn(async () => candidate);
    const recoverDestinationFunding = jest.fn(async () => ({
      applied: true,
      funding: { status: 'submitted', txId: 'deposit-tx' },
    }));
    const getAccountAddressForApi = jest.fn().mockResolvedValue('0xABC');
    const resolveBroadcastAcceptanceFactByUuid = jest
      .fn()
      .mockResolvedValueOnce({ status: 'unknown' })
      .mockResolvedValue({
        status: 'accepted',
        uuid: 'deposit-uuid',
        accountId: 'account',
        networkId: 'evm--1',
        txid: 'deposit-tx',
      });
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: { getAccountAddressForApi },
        serviceSend: { resolveBroadcastAcceptanceFactByUuid },
      },
    });
    Reflect.set(service, 'earnFunding', {
      getFunding,
      getDestinationRecoveryCandidate,
      recoverDestinationFunding,
    });
    await expect(
      service.recoverEarnFundingDestination('destination'),
    ).resolves.toEqual(funding);
    expect(recoverDestinationFunding).not.toHaveBeenCalled();
    getAccountAddressForApi
      .mockResolvedValueOnce('0xabc')
      .mockResolvedValueOnce('0xother');
    await expect(
      service.recoverEarnFundingDestination('destination'),
    ).resolves.toEqual(funding);
    expect(recoverDestinationFunding).not.toHaveBeenCalled();
    await service.recoverEarnFundingDestination('destination');
    expect(recoverDestinationFunding).toHaveBeenCalledWith(
      'destination',
      candidate,
      'deposit-tx',
    );
  });

  it('does not infer an external destination from the wallet-reported hash', async () => {
    const candidate = {
      attemptId: 'attempt',
      source: { scope: 'source', txId: 'swap' },
      recovery: {
        uuid: 'deposit-uuid',
        accountId: 'external--wc--topic--evm',
        networkId: 'evm--1',
        accountAddress: '0xabc',
      },
    };
    const funding = {
      status: 'unknown' as const,
      destinationRecovery: candidate.recovery,
    };
    const getFunding = jest.fn(async () => funding);
    const getDestinationRecoveryCandidate = jest.fn(async () => candidate);
    const recoverDestinationFunding = jest.fn();
    const resolveBroadcastAcceptanceFactByUuid = jest.fn();
    const service = new ServiceStaking({
      backgroundApi: { serviceSend: { resolveBroadcastAcceptanceFactByUuid } },
    });
    Reflect.set(service, 'earnFunding', {
      getFunding,
      getDestinationRecoveryCandidate,
      recoverDestinationFunding,
    });
    await expect(
      service.recoverEarnFundingDestination('destination'),
    ).resolves.toEqual(funding);
    expect(resolveBroadcastAcceptanceFactByUuid).not.toHaveBeenCalled();
    expect(recoverDestinationFunding).not.toHaveBeenCalled();
  });

  it('promotes only a persisted accepted fact for the stored UUID and account', async () => {
    const funding = {
      status: 'unknown' as const,
      swapTxUuid: 'swap-uuid',
      swapRecovery: {
        sender: { accountId: 'account', networkId: 'evm--1', address: '0xabc' },
      },
    };
    const getFunding = jest.fn(async () => funding);
    const recoverSwapFunding = jest.fn(async () => ({
      applied: true,
      funding: { status: 'submitted', txId: 'tx' },
    }));
    const resolveBroadcastAcceptanceFactByUuid = jest
      .fn()
      .mockResolvedValueOnce({ status: 'unknown' })
      .mockResolvedValueOnce({
        status: 'accepted',
        uuid: 'swap-uuid',
        accountId: 'account',
        networkId: 'evm--1',
        txid: 'tx',
      });
    const service = new ServiceStaking({
      backgroundApi: {
        serviceSend: { resolveBroadcastAcceptanceFactByUuid },
        serviceAccount: {
          getAccountAddressForApi: jest.fn(async () => '0xabc'),
        },
      },
    });
    Reflect.set(service, 'earnFunding', { getFunding, recoverSwapFunding });
    await expect(service.recoverEarnSwapFunding('scope')).resolves.toEqual(
      funding,
    );
    expect(recoverSwapFunding).not.toHaveBeenCalled();
    await service.recoverEarnSwapFunding('scope');
    expect(resolveBroadcastAcceptanceFactByUuid).toHaveBeenCalledWith({
      uuid: 'swap-uuid',
      accountId: 'account',
      networkId: 'evm--1',
      expectedAccountAddress: '0xabc',
    });
    expect(recoverSwapFunding).toHaveBeenCalledWith(
      'scope',
      'swap-uuid',
      'tx',
      undefined,
    );
  });

  it('announces persisted funding changes across Web tabs without an open Earn view', async () => {
    const previous = globalThis.BroadcastChannel;
    const platform = jest.replaceProperty(platformEnv, 'isWeb', true);
    const post = jest.fn();
    const close = jest.fn();
    class Channel {
      postMessage = post;
      close = close;
    }
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      value: Channel,
    });
    try {
      const service = new ServiceStaking({ backgroundApi: {} });
      Reflect.set(service, 'earnFunding', {
        changeFunding: jest.fn(async () => ({ applied: true, funding: null })),
      });
      await service.changeEarnFunding('scope', {
        type: 'claim',
        attemptId: 'attempt',
      });
      expect(post).toHaveBeenCalledWith('changed');
      expect(close).toHaveBeenCalled();
    } finally {
      platform.restore();
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        configurable: true,
        value: previous,
      });
    }
  });
});
