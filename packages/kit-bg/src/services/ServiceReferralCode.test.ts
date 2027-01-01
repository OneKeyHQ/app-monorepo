/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/unbound-method */

import axios from 'axios';
import { ethers } from 'ethers';

import { hashMessage } from '@onekeyhq/core/src/chains/evm/message';
import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import {
  OneKeyErrorPrimeLoginExceedDeviceLimit,
  OneKeyErrorPrimeLoginInvalidToken,
  OneKeyErrorPrimeUserBanned,
  OneKeyLocalError,
  OneKeyServerApiError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildLegacyWalletCreatedAtFallback } from '@onekeyhq/shared/src/referralCode/creationRecordUtils';
import type { IPerpsRecallProgress } from '@onekeyhq/shared/src/referralCode/recall';
import {
  EExportSubject,
  EExportTab,
  EExportTimeRange,
} from '@onekeyhq/shared/src/referralCode/type';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { IPrimeUserInfo } from '@onekeyhq/shared/types/prime/primeTypes';

import { SimpleDbEntityReferralCode } from '../dbs/simple/entity/SimpleDbEntityReferralCode';
import { perpsRecallProgressAtom } from '../states/jotai/atoms/perps';
import { settingsPersistAtom } from '../states/jotai/atoms/settings';

import ServiceReferralCode from './ServiceReferralCode';

import type { IReferralCodeData } from '../dbs/simple/entity/SimpleDbEntityReferralCode';

let mockPrimeUser: Pick<
  IPrimeUserInfo,
  'onekeyUserId' | 'isLoggedIn' | 'isLoggedInOnServer'
>;

beforeEach(() => {
  mockPrimeUser = {
    onekeyUserId: 'USER-A',
    isLoggedIn: true,
    isLoggedInOnServer: true,
  };
});

jest.mock('../states/jotai/atoms/prime', () => ({
  primePersistAtom: { get: async () => mockPrimeUser },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: any) => target,
  backgroundMethod: () => (_t: any, _k: string, desc: any) => desc,
  backgroundMethodForDev: () => (_t: any, _k: string, desc: any) => desc,
  checkDevOnlyPassword: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(),
    getBasicClient: jest.fn(),
  },
}));

jest.mock('../states/jotai/atoms/perps', () => ({
  perpsRecallProgressAtom: { get: jest.fn(), set: jest.fn() },
}));
jest.mock('../states/jotai/atoms/settings', () => ({
  settingsPersistAtom: { get: jest.fn() },
}));

jest.mock('../endpoints', () => ({
  getEndpointInfo: jest.fn(async () => ({
    endpoint: 'https://test.onekey.so',
  })),
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: {
    get: jest.fn(async () => ({ enabled: false, settings: {} })),
    set: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: {
      subscription: {},
    },
    referral: {
      page: {
        referralBindMessageMismatch: jest.fn(),
      },
    },
    app: {
      error: {
        log: jest.fn(),
      },
    },
  },
}));

function createWallet(
  walletId = 'hd-1',
  overrides: Record<string, unknown> = {},
) {
  return {
    id: walletId,
    name: 'Wallet 1',
    type: 'hd',
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 1,
    ...overrides,
  } as any;
}

function createService() {
  const backgroundApi: any = {
    simpleDb: {
      referralCode: {
        isCreationRecordsMigrationDone: jest.fn(),
        isExistingCreationRecordsAdded: jest.fn(async () => false),
        setWalletCreationTimes: jest.fn(),
        getDueCreationTimes: jest.fn(async () => ({})),
        setReportedCreationTimes: jest.fn(),
        getWalletReferralCode: jest.fn(),
        setWalletReferralCode: jest.fn(),
      },
    },
    serviceAccount: {
      getNetworkAccount: jest.fn(async () => ({ address: '0xcurrent' })),
      getWallets: jest.fn(),
      getWallet: jest.fn(async ({ walletId }: { walletId: string }) => ({
        id: walletId,
      })),
      // Ledger Live account #1 of a wallet.
      getDbAccountIdFromIndexedAccountId: jest.fn(
        async ({ indexedAccountId }: { indexedAccountId: string }) =>
          `${indexedAccountId.split('--')[0]}--m/44'/60'/0'/0/0--LedgerLive`,
      ),
      getDBAccountSafe: jest.fn(
        async ({ accountId }: { accountId: string }) => ({
          id: accountId,
          indexedAccountId: 'hd-1--7',
        }),
      ),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: jest.fn().mockResolvedValue('default'),
    },
    serviceSetting: {
      getCurrentLocale: jest.fn(async () => 'en'),
    },
    serviceHardware: {},
  };

  const service = new ServiceReferralCode({ backgroundApi });
  backgroundApi.serviceReferralCode = service;

  jest.spyOn(service, 'recordWalletCreation').mockResolvedValue(undefined);
  jest.spyOn(service, 'getReferralCodeWalletInfo').mockImplementation(
    async ({ walletId }: { walletId: string }) =>
      ({
        walletId,
        accountId: `${walletId}--m/44'/60'/0'/0/0`,
        address: '0xabc',
        networkId: 'evm--1',
      }) as any,
  );

  return { service, backgroundApi };
}

function createReferralCache(initial: IReferralCodeData) {
  const { service, backgroundApi } = createService();
  const entity = new SimpleDbEntityReferralCode();
  let stored: IReferralCodeData | undefined = initial;
  jest.spyOn(entity, 'getRawData').mockImplementation(async () => stored);
  jest.spyOn(entity, 'setRawData').mockImplementation(async (dataOrBuilder) => {
    stored =
      typeof dataOrBuilder === 'function'
        ? await dataOrBuilder(stored)
        : dataOrBuilder;
    return stored;
  });
  backgroundApi.simpleDb.referralCode = entity;
  return { service, entity, getStored: () => stored };
}

describe('ServiceReferralCode invite sharing URL', () => {
  it.each([
    ['onekey.so/r/ABC123', 'https://onekey.so/r/ABC123'],
    ['onekeytest.com/r/ABC123', 'https://onekeytest.com/r/ABC123'],
    [
      'onekey.so/r/ABC123?a=1&b=2#details',
      'https://onekey.so/r/ABC123?a=1&b=2#details',
    ],
    ['https://onekey.so/r/ABC123', 'https://onekey.so/r/ABC123'],
    ['https://onekeytest.com/r/ABC123', 'https://onekeytest.com/r/ABC123'],
    ['http://onekey.so/r/ABC123', 'http://onekey.so/r/ABC123'],
    ['', ''],
  ])('normalizes the sharing URL %j', async (inviteUrl, expectedUrl) => {
    const { service } = createService();
    const summary = { inviteCode: 'ABC123', inviteUrl, totalRewards: '10' };
    const get = jest.fn().mockResolvedValue({ data: { data: summary } });
    jest
      .spyOn(service, 'getOneKeyIdClient')
      .mockResolvedValue({ get } as unknown as Awaited<
        ReturnType<ServiceReferralCode['getOneKeyIdClient']>
      >);
    jest.spyOn(service, 'updateMyReferralCode').mockResolvedValue(undefined);

    await expect(service.getSummaryInfo()).resolves.toEqual({
      ...summary,
      inviteUrl: expectedUrl,
    });
    expect(summary.inviteUrl).toBe(inviteUrl);
  });
});

describe('ServiceReferralCode owned invite code', () => {
  it('only exposes the active account code through the public share reader', async () => {
    jest.useFakeTimers();
    try {
      const { service } = createReferralCache({
        myReferralCode: 'CODE-A',
        myReferralCodeUserId: 'USER-A',
      });
      await expect(service.getMyReferralCode()).resolves.toBe('CODE-A');
      mockPrimeUser = { ...mockPrimeUser, onekeyUserId: 'USER-B' };
      await expect(service.getMyReferralCode()).resolves.toBe('');
      await expect(
        service.getMyReferralCode({ onekeyUserId: 'USER-A' }),
      ).resolves.toBe('');

      mockPrimeUser = { ...mockPrimeUser, isLoggedIn: false };
      await expect(service.getMyReferralCode()).resolves.toBe('');
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('does not expose an unowned legacy code through the public share reader', async () => {
    jest.useFakeTimers();
    try {
      const { service } = createReferralCache({ myReferralCode: 'LEGACY' });
      await expect(service.getMyReferralCode()).resolves.toBe('');
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('does not reuse the previous account code when a new login has no code', async () => {
    const { service, getStored } = createReferralCache({
      myReferralCode: 'LEGACY',
    });
    await expect(service.getCachedMyReferralCode()).resolves.toBe('');

    await service.updateMyReferralCode('CODE-A', 'USER-A');
    expect(getStored()?.myReferralCodeUserId).toBe('USER-A');
    await expect(service.getCachedMyReferralCode()).resolves.toBe('CODE-A');

    mockPrimeUser = { ...mockPrimeUser, onekeyUserId: 'USER-B' };

    await expect(service.getCachedMyReferralCode()).resolves.toBe('');
    await expect(
      service.getCachedMyReferralCode({ onekeyUserId: 'USER-A' }),
    ).resolves.toBe('');
    await service.updateMyReferralCode('CODE-B', 'USER-B');
    await expect(service.getCachedMyReferralCode()).resolves.toBe('CODE-B');
  });

  it('does not expose the cache after logout', async () => {
    const { service, getStored } = createReferralCache({
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    });
    mockPrimeUser = {
      onekeyUserId: undefined,
      isLoggedIn: false,
      isLoggedInOnServer: false,
    };

    await expect(service.getCachedMyReferralCode()).resolves.toBe('');
    await service.updateMyReferralCode('UNOWNED', 'USER-A');
    expect(getStored()?.myReferralCode).toBe('CODE-A');
  });

  it('rejects a code written for a different account', async () => {
    const { service, getStored } = createReferralCache({
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    });

    await service.updateMyReferralCode('CODE-B', 'USER-B');

    expect(getStored()).toEqual({
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    });
  });

  it('checks the owner again when a delayed write enters the storage mutex', async () => {
    const { service, entity, getStored } = createReferralCache({
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    });
    const write = jest.mocked(entity.setRawData).getMockImplementation()!;
    let releaseWrite!: () => void;
    let markWriteQueued!: () => void;
    const blocked = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const queued = new Promise<void>((resolve) => {
      markWriteQueued = resolve;
    });
    jest.mocked(entity.setRawData).mockImplementationOnce(async (builder) => {
      markWriteQueued();
      await blocked;
      return write(builder);
    });

    const pending = service.updateMyReferralCode('LATE-A', 'USER-A');
    await queued;
    mockPrimeUser = { ...mockPrimeUser, onekeyUserId: 'USER-B' };
    await service.updateMyReferralCode('CODE-B', 'USER-B');
    releaseWrite();
    await pending;

    expect(getStored()).toEqual({
      myReferralCode: 'CODE-B',
      myReferralCodeUserId: 'USER-B',
    });
    await expect(service.getCachedMyReferralCode()).resolves.toBe('CODE-B');
  });

  it('discards a cache read if the account changes while storage is loading', async () => {
    const initial = {
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    };
    const { service, entity } = createReferralCache(initial);
    jest.spyOn(entity, 'getRawData').mockImplementationOnce(async () => {
      mockPrimeUser = { ...mockPrimeUser, onekeyUserId: 'USER-B' };
      return initial;
    });

    await expect(service.getCachedMyReferralCode()).resolves.toBe('');
  });

  it('does not overwrite the new account cache with a late summary response', async () => {
    const { service, getStored } = createReferralCache({
      myReferralCode: 'CODE-A',
      myReferralCodeUserId: 'USER-A',
    });
    type ISummaryResponse = { data: { data: { inviteCode: string } } };
    let resolveSummary!: (response: ISummaryResponse) => void;
    let markRequestStarted!: () => void;
    const response = new Promise<ISummaryResponse>((resolve) => {
      resolveSummary = resolve;
    });
    const requestStarted = new Promise<void>((resolve) => {
      markRequestStarted = resolve;
    });
    const get = jest.fn(() => {
      markRequestStarted();
      return response;
    });
    jest
      .spyOn(service, 'getOneKeyIdClient')
      .mockResolvedValue({ get } as unknown as Awaited<
        ReturnType<ServiceReferralCode['getOneKeyIdClient']>
      >);

    const pending = service.getSummaryInfo();
    await requestStarted;
    mockPrimeUser = { ...mockPrimeUser, onekeyUserId: 'USER-B' };
    await service.updateMyReferralCode('CODE-B', 'USER-B');
    resolveSummary({ data: { data: { inviteCode: 'LATE-A' } } });
    await pending;

    expect(getStored()?.myReferralCode).toBe('CODE-B');
    expect(getStored()?.myReferralCodeUserId).toBe('USER-B');
  });
});

describe('ServiceReferralCode Swap rebate API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses the authenticated rebate client and forwards cumulative filters', async () => {
    const { service } = createService();
    const data = { totalReward: '10' };
    const get = jest.fn().mockResolvedValue({ data: { data } });
    const getOneKeyIdClientSpy = jest
      .spyOn(service, 'getOneKeyIdClient')
      .mockResolvedValue({ get } as any);

    await expect(
      service.getSwapCumulativeRewards({
        timeRange: EExportTimeRange.ThisMonth,
        startTime: 0,
        endTime: 123,
        inviteCode: '',
      }),
    ).resolves.toBe(data);

    expect(getOneKeyIdClientSpy).toHaveBeenCalledWith(
      EServiceEndpointEnum.Rebate,
    );
    expect(get).toHaveBeenCalledWith(
      '/rebate/v1/invite/swap-cumulative-rewards',
      {
        params: {
          timeRange: EExportTimeRange.ThisMonth,
          startTime: 0,
          endTime: 123,
          inviteCode: '',
        },
      },
    );
  });

  test('mutes cumulative rewards failures while preserving the rejection', async () => {
    const { service } = createService();
    const error = Object.assign(new Error('cumulative rewards unavailable'), {
      autoToast: true,
    });
    const get = jest.fn().mockRejectedValue(error);
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ get } as any);

    await expect(service.getSwapCumulativeRewards()).rejects.toBe(error);

    expect(error.autoToast).toBe(false);
  });

  test('forwards opaque cursors and false invite filters', async () => {
    const { service } = createService();
    const data = { total: 0, cursor: null, items: [] };
    const get = jest.fn().mockResolvedValue({ data: { data } });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ get } as any);
    const cursor = 'opaque:+/%==.iv:cipher';

    await expect(
      service.getSwapInvites({
        tab: 'total',
        disableAutoToast: true,
        hideZeroVolume: false,
        cursor,
      }),
    ).resolves.toBe(data);

    expect(get).toHaveBeenCalledWith('/rebate/v1/invite/swap-invites', {
      params: {
        tab: 'total',
        hideZeroVolume: false,
        cursor,
      },
    });
  });

  test('forwards the opaque invitee ID and record status exactly', async () => {
    const { service } = createService();
    const data = { total: 0, fiatValue: '0', items: [] };
    const get = jest.fn().mockResolvedValue({ data: { data } });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ get } as any);
    const inviteeId = 'invitee:+/%==.iv:cipher';

    await expect(
      service.getSwapRecords({
        disableAutoToast: true,
        inviteeId,
        status: 'AVAILABLE',
      }),
    ).resolves.toBe(data);

    expect(get).toHaveBeenCalledWith('/rebate/v1/invite/swap-records', {
      params: {
        inviteeId,
        status: 'AVAILABLE',
      },
    });
  });

  test.each([
    {
      name: 'invite list',
      call: (service: ServiceReferralCode) =>
        service.getSwapInvites({
          tab: 'undistributed',
          disableAutoToast: true,
        }),
    },
    {
      name: 'invite records',
      call: (service: ServiceReferralCode) =>
        service.getSwapRecords({
          inviteeId: 'opaque-id',
          disableAutoToast: true,
        }),
    },
  ])('mutes $name failures when requested', async ({ call }) => {
    const { service } = createService();
    const error = Object.assign(new Error('rebate request unavailable'), {
      autoToast: true,
    });
    const get = jest.fn().mockRejectedValue(error);
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ get } as any);

    await expect(call(service)).rejects.toBe(error);

    expect(error.autoToast).toBe(false);
  });

  test('uses the unauthenticated rebate client for invitee rewards', async () => {
    const { service } = createService();
    const data = {
      totalBonus: '1',
      undistributed: '0',
      history: [],
    };
    const get = jest.fn().mockResolvedValue({ data: { data } });
    const getClientSpy = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ get } as any);
    const getOneKeyIdClientSpy = jest.spyOn(service, 'getOneKeyIdClient');

    await expect(
      service.getSwapInviteeRewards({
        walletAddress: '0xAbCdEf',
      }),
    ).resolves.toBe(data);

    expect(getClientSpy).toHaveBeenCalledWith(EServiceEndpointEnum.Rebate);
    expect(getOneKeyIdClientSpy).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith('/rebate/v1/invite/swap-invitee-rewards', {
      params: {
        walletAddress: '0xAbCdEf',
      },
    });
  });

  test('reads reward scopes without a OneKey ID login', async () => {
    const { service } = createService();
    const rewardScopes = [
      { subject: 'Swap', description: 'Swap providers' },
      { subject: 'Earn', description: 'DeFi venues' },
    ];
    const get = jest
      .fn()
      .mockResolvedValue({ data: { data: { rewardScopes } } });
    const getClientSpy = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ get } as any);
    const getOneKeyIdClientSpy = jest.spyOn(service, 'getOneKeyIdClient');

    await expect(service.getInviteRewardScopes()).resolves.toBe(rewardScopes);

    expect(getClientSpy).toHaveBeenCalledWith(EServiceEndpointEnum.Rebate);
    expect(getOneKeyIdClientSpy).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith('/rebate/v1/invite/reward-scopes');
  });

  test('recognizes the configured endpoint through the development proxy', async () => {
    const { service } = createService();
    const { endpoint } = await service.getClientEndpointInfo(
      EServiceEndpointEnum.Rebate,
    );
    const client = axios.create({
      baseURL: '/',
      headers: { 'X-OneKey-Dev-Proxy': endpoint },
    });
    const rewardScopes = [{ subject: 'Swap', description: 'Swap providers' }];
    jest.spyOn(service, 'getClient').mockResolvedValue(client);
    jest
      .spyOn(client, 'get')
      .mockResolvedValue({ data: { data: { rewardScopes } } });
    await expect(service.getInviteRewardScopes()).resolves.toBe(rewardScopes);
  });

  test('loads reward scopes at the new address and rejects an old response', async () => {
    const { service } = createService();
    let endpoint = 'https://rebate-old.example.invalid';
    jest
      .spyOn(service, 'getClientEndpointInfo')
      .mockImplementation(async (name) => ({ name, endpoint }));
    const oldClient = axios.create({ baseURL: endpoint });
    const newEndpoint = 'https://rebate-new.example.invalid/gateway';
    const newClient = axios.create({ baseURL: newEndpoint });
    const started = Promise.withResolvers<void>();
    const oldResponse = Promise.withResolvers<{
      data: { data: { rewardScopes: unknown[] } };
    }>();
    const oldGet = jest.spyOn(oldClient, 'get').mockImplementation(async () => {
      started.resolve();
      return oldResponse.promise;
    });
    const rewardScopes = [{ subject: 'Swap', description: 'Current scope' }];
    const newGet = jest
      .spyOn(newClient, 'get')
      .mockResolvedValue({ data: { data: { rewardScopes } } });
    jest
      .spyOn(service, 'getClient')
      .mockImplementation(async () =>
        endpoint === newEndpoint ? newClient : oldClient,
      );
    const old = service
      .getInviteRewardScopes()
      .catch((error: unknown) => error);
    await started.promise;
    endpoint = newEndpoint;
    await expect(service.getInviteRewardScopes()).resolves.toBe(rewardScopes);
    oldResponse.resolve({ data: { data: { rewardScopes: [] } } });
    await expect(old).resolves.toMatchObject({
      message: 'Rebate endpoint changed during reward scopes request',
    });
    await expect(service.getInviteRewardScopes()).resolves.toBe(rewardScopes);
    expect(oldGet).toHaveBeenCalledTimes(1);
    expect(newGet).toHaveBeenCalledTimes(1);
  });

  test('caches reward scopes separately for each request locale', async () => {
    const { service, backgroundApi } = createService();
    const english = [{ subject: 'Swap', description: 'en-scope' }];
    const chinese = [{ subject: 'Swap', description: 'zh-CN-scope' }];
    const client = axios.create();
    const get = jest
      .spyOn(client, 'get')
      .mockResolvedValueOnce({ data: { data: { rewardScopes: english } } })
      .mockResolvedValueOnce({ data: { data: { rewardScopes: chinese } } });
    jest.spyOn(service, 'getClient').mockResolvedValue(client);

    await expect(service.getInviteRewardScopes()).resolves.toBe(english);
    backgroundApi.serviceSetting.getCurrentLocale.mockResolvedValue('zh-CN');
    await expect(service.getInviteRewardScopes()).resolves.toBe(chinese);
    backgroundApi.serviceSetting.getCurrentLocale.mockResolvedValue('en');
    await expect(service.getInviteRewardScopes()).resolves.toBe(english);

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenNthCalledWith(2, '/rebate/v1/invite/reward-scopes');
  });

  test('does not cache reward scopes when the locale changes during a request', async () => {
    const { service, backgroundApi } = createService();
    const english = [{ subject: 'Swap', description: 'en-scope' }];
    const chinese = [{ subject: 'Swap', description: 'zh-CN-scope' }];
    type IResponse = { data: { data: { rewardScopes: typeof english } } };
    let resolveOld!: (value: IResponse) => void;
    const pendingResponse = new Promise<IResponse>((resolve) => {
      resolveOld = resolve;
    });
    const get = jest
      .fn()
      .mockReturnValueOnce(pendingResponse)
      .mockResolvedValueOnce({ data: { data: { rewardScopes: chinese } } })
      .mockResolvedValueOnce({ data: { data: { rewardScopes: english } } });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    const oldRead = service
      .getInviteRewardScopes()
      .catch((error: unknown) => error);
    backgroundApi.serviceSetting.getCurrentLocale.mockResolvedValue('zh-CN');
    await expect(service.getInviteRewardScopes()).resolves.toBe(chinese);
    resolveOld({ data: { data: { rewardScopes: english } } });
    await expect(oldRead).resolves.toMatchObject({
      message: 'Locale changed during reward scopes request',
    });
    await new Promise((resolve) => setImmediate(resolve));

    await expect(service.getInviteRewardScopes()).resolves.toBe(chinese);
    backgroundApi.serviceSetting.getCurrentLocale.mockResolvedValue('en');
    await expect(service.getInviteRewardScopes()).resolves.toBe(english);
    expect(get).toHaveBeenCalledTimes(3);
  });

  test('shares one reward scopes request and retries after a failure', async () => {
    const { service } = createService();
    const rewardScopes = [{ subject: 'Swap', description: 'Swap providers' }];
    const get = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ data: { data: { rewardScopes } } });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    // A failed request is not cached: memoizee drops it on a later tick.
    await expect(service.getInviteRewardScopes()).rejects.toThrow('offline');
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const [first, second] = await Promise.all([
      service.getInviteRewardScopes(),
      service.getInviteRewardScopes(),
    ]);
    await expect(service.getInviteRewardScopes()).resolves.toBe(rewardScopes);

    expect(first).toBe(rewardScopes);
    expect(second).toBe(rewardScopes);
    expect(get).toHaveBeenCalledTimes(2);
  });

  test('treats missing reward scopes as none', async () => {
    const { service } = createService();
    const get = jest.fn().mockResolvedValue({ data: { data: {} } });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.getInviteRewardScopes()).resolves.toEqual([]);
  });

  test('mutes reward scope failures while preserving the rejection', async () => {
    const { service } = createService();
    const error = Object.assign(new Error('reward scopes unavailable'), {
      autoToast: true,
    });
    const get = jest.fn().mockRejectedValue(error);
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.getInviteRewardScopes()).rejects.toBe(error);
    expect(error.autoToast).toBe(false);
  });

  test('mutes invitee rewards failures while preserving the rejection', async () => {
    const { service } = createService();
    const error = Object.assign(new Error('invitee rewards unavailable'), {
      autoToast: true,
    });
    const get = jest.fn().mockRejectedValue(error);
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(
      service.getSwapInviteeRewards({ walletAddress: '0xAbCdEf' }),
    ).rejects.toBe(error);

    expect(error.autoToast).toBe(false);
  });

  test('aggregates invitee rewards per module and isolates failures', async () => {
    const { service, backgroundApi } = createService();
    const perpsData = { totalBonus: '2', undistributed: '1', history: [] };
    const earnData = { distributed: [], undistributed: [] };
    jest
      .spyOn(service, 'getPerpsInviteeRewards')
      .mockResolvedValue(perpsData as any);
    jest
      .spyOn(service, 'getSwapInviteeRewards')
      .mockRejectedValue(new Error('swap unavailable'));
    backgroundApi.serviceStaking = {
      getEarnSummaryV2: jest.fn().mockResolvedValue(earnData),
    };

    await expect(
      service.getInviteeRewardsOverview({ walletAddress: '0xAbC' }),
    ).resolves.toEqual({
      perps: { status: 'success', data: perpsData },
      swap: { status: 'error' },
      earn: { status: 'success', data: earnData },
    });

    expect(service.getPerpsInviteeRewards).toHaveBeenCalledWith({
      walletAddress: '0xAbC',
    });
    expect(service.getSwapInviteeRewards).toHaveBeenCalledWith({
      walletAddress: '0xAbC',
    });
    expect(backgroundApi.serviceStaking.getEarnSummaryV2).toHaveBeenCalledWith(
      expect.objectContaining({ accountAddress: '0xAbC' }),
    );
  });

  test('resolves the current logical account EVM address from its indexed account', async () => {
    const { service, backgroundApi } = createService();
    backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork.mockResolvedValue(
      'ledgerLive',
    );
    backgroundApi.serviceAccount.getNetworkAccount.mockResolvedValue({
      address: '0xCurrent',
    });

    await expect(
      service.getCurrentEvmAccountAddress({
        accountId: "hd-1--m/501'/7'/0'",
        indexedAccountId: 'hd-1--7',
      }),
    ).resolves.toBe('0xCurrent');

    expect(
      backgroundApi.serviceAccount.getDBAccountSafe,
    ).not.toHaveBeenCalled();
    expect(
      backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork,
    ).toHaveBeenCalledWith({ networkId: 'evm--1' });
    expect(backgroundApi.serviceAccount.getNetworkAccount).toHaveBeenCalledWith(
      {
        accountId: undefined,
        indexedAccountId: 'hd-1--7',
        deriveType: 'ledgerLive',
        networkId: 'evm--1',
      },
    );
  });

  test('falls back to the DB account identity when no indexed account is provided', async () => {
    const { service, backgroundApi } = createService();
    backgroundApi.serviceAccount.getDBAccountSafe.mockResolvedValue({
      indexedAccountId: 'hd-1--8',
    });
    backgroundApi.serviceAccount.getNetworkAccount.mockResolvedValue({
      address: '0xFallback',
    });

    await expect(
      service.getCurrentEvmAccountAddress({
        accountId: "hd-1--m/44'/60'/0'/0/8",
      }),
    ).resolves.toBe('0xFallback');

    expect(backgroundApi.serviceAccount.getDBAccountSafe).toHaveBeenCalledWith({
      accountId: "hd-1--m/44'/60'/0'/0/8",
    });
    expect(backgroundApi.serviceAccount.getNetworkAccount).toHaveBeenCalledWith(
      {
        accountId: undefined,
        indexedAccountId: 'hd-1--8',
        deriveType: 'default',
        networkId: 'evm--1',
      },
    );
  });

  test('returns undefined when the current logical account has no EVM account', async () => {
    const { service, backgroundApi } = createService();
    backgroundApi.serviceAccount.getNetworkAccount.mockRejectedValue(
      new Error('EVM account unavailable'),
    );

    await expect(
      service.getCurrentEvmAccountAddress({
        indexedAccountId: 'hd-1--9',
      }),
    ).resolves.toBeUndefined();
  });

  test('returns the stored address for an Others EVM account', async () => {
    const { service, backgroundApi } = createService();
    backgroundApi.serviceAccount.getDBAccountSafe.mockResolvedValue({
      id: 'watching--evm--0xWatch',
      impl: 'evm',
      address: '0xWatch',
    });

    await expect(
      service.getCurrentEvmAccountAddress({
        accountId: 'watching--evm--0xWatch',
      }),
    ).resolves.toBe('0xWatch');

    expect(
      backgroundApi.serviceAccount.getNetworkAccount,
    ).not.toHaveBeenCalled();
  });

  test('returns undefined for a non-EVM Others account', async () => {
    const { service, backgroundApi } = createService();
    backgroundApi.serviceAccount.getDBAccountSafe.mockResolvedValue({
      id: 'watching--btc--bc1qwatch',
      impl: 'btc',
      address: 'bc1qwatch',
    });

    await expect(
      service.getCurrentEvmAccountAddress({
        accountId: 'watching--btc--bc1qwatch',
      }),
    ).resolves.toBeUndefined();

    expect(
      backgroundApi.serviceAccount.getNetworkAccount,
    ).not.toHaveBeenCalled();
  });

  test('exports Swap without transforming CSV or dropping an epoch range', async () => {
    const { service } = createService();
    const get = jest.fn().mockResolvedValue({
      data: 'Address,Period\\n0xabc,2026-07',
      headers: {
        'content-disposition': 'attachment; filename="onchain-rebate-Swap.csv"',
      },
    });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ get } as any);

    await expect(
      service.exportInviteData({
        subject: EExportSubject.Onchain,
        tab: EExportTab.Swap,
        timeRange: EExportTimeRange.All,
      }),
    ).resolves.toEqual({
      data: 'Address,Period\\n0xabc,2026-07',
      filename: 'onchain-rebate-Swap.csv',
    });
    await service.exportInviteData({
      subject: EExportSubject.Onchain,
      tab: EExportTab.Swap,
      timeRange: EExportTimeRange.All,
      startTime: 0,
      endTime: 123,
    });

    expect(get).toHaveBeenNthCalledWith(1, '/rebate/v1/invite/export', {
      params: {
        subject: EExportSubject.Onchain,
        timeRange: EExportTimeRange.All,
        tab: EExportTab.Swap,
      },
      responseType: 'text',
      autoHandleError: false,
    });
    expect(get).toHaveBeenNthCalledWith(2, '/rebate/v1/invite/export', {
      params: {
        subject: EExportSubject.Onchain,
        startTime: 0,
        endTime: 123,
        tab: EExportTab.Swap,
      },
      responseType: 'text',
      autoHandleError: false,
    });
  });
});

describe('ServiceReferralCode wallet creation records', () => {
  const CREATED_AT = '2026-04-01T00:00:00.000Z';
  const hd = createWallet('hd-1');
  const ledger = createWallet('hw-ledger', {
    type: 'hw',
    associatedDevice: 'device-ledger',
    associatedDeviceInfo: {
      vendor: 'ledger',
      createdAt: Date.parse('2026-03-01T00:00:00.000Z'),
    },
  });
  const trezorHidden = createWallet('hw-trezor-hidden', {
    type: 'hw',
    passphraseState: 'secret',
    associatedDeviceInfo: { vendor: 'trezor' },
  });

  // Runs against the real simpleDb entity, so what is due is checked end to end.
  function setup({
    wallets = [hd, ledger],
    withoutAddress = [],
    stored = {},
  }: {
    wallets?: ReturnType<typeof createWallet>[];
    withoutAddress?: string[];
    stored?: Partial<IReferralCodeData>;
  } = {}) {
    const { service, getStored } = createReferralCache({
      myReferralCode: '',
      walletCreationRecordTimestamps: Object.fromEntries(
        wallets.map((w) => [w.id, CREATED_AT]),
      ),
      ...stored,
    });
    const { serviceAccount } = service.backgroundApi as any;
    serviceAccount.getWallets.mockResolvedValue({ wallets });
    const missing = new Set(withoutAddress);
    (service.getReferralCodeWalletInfo as jest.Mock).mockImplementation(
      async ({ walletId }: { walletId: string }) =>
        missing.has(walletId)
          ? null
          : { walletId, address: `0x${walletId}`, networkId: 'evm--1' },
    );
    return {
      service,
      serviceAccount,
      send: service.recordWalletCreation as jest.Mock,
      addAddress: (walletId: string) => missing.delete(walletId),
      due: async () =>
        Object.keys(
          await service.backgroundApi.simpleDb.referralCode.getDueCreationTimes(),
        ),
      getStored,
    };
  }
  const recordOf = (walletId: string, walletCreatedAt = CREATED_AT) => ({
    address: `0x${walletId}`,
    networkId: 'evm--1',
    walletCreatedAt,
  });

  test('stays open while there are no wallets yet', async () => {
    const { service, send, getStored } = setup({ wallets: [] });

    await service.migrateCreationRecordsIfNeeded();

    expect(send).not.toHaveBeenCalled();
    expect(getStored()?.existingCreationRecordsAdded).toBeUndefined();
  });

  test('sends every existing wallet once', async () => {
    const { service, send, due } = setup();

    await service.migrateCreationRecordsIfNeeded();
    await service.migrateCreationRecordsIfNeeded();

    expect(send.mock.calls).toEqual([
      [[recordOf('hd-1'), recordOf('hw-ledger')]],
    ]);
    expect(await due()).toEqual([]);
  });

  // The previous version finished its migration, then a Ledger was added: its
  // record was never sent. The other wallets' records were.
  test('sends only third-party wallets after an upgrade with a finished migration', async () => {
    const { service, send } = setup({
      stored: { creationRecordsMigrationDone: true },
    });

    await service.migrateCreationRecordsIfNeeded();
    await service.migrateCreationRecordsIfNeeded();

    expect(send.mock.calls).toEqual([[[recordOf('hw-ledger')]]]);
  });

  // The other wallets are not sent again each launch while a Ledger waits.
  test('keeps a wallet without an EVM address due until it has one', async () => {
    const { service, send, due, addAddress } = setup({
      withoutAddress: ['hw-ledger'],
    });

    await service.migrateCreationRecordsIfNeeded();
    expect(send.mock.calls).toEqual([[[recordOf('hd-1')]]]);
    expect(await due()).toEqual(['hw-ledger']);

    addAddress('hw-ledger');
    await service.migrateCreationRecordsIfNeeded();
    expect(send).toHaveBeenLastCalledWith([recordOf('hw-ledger')]);
    expect(await due()).toEqual([]);
  });

  // The bind dialog opens after an address was added elsewhere, while the
  // startup run still waits for the server.
  test('sends what is due without waiting for a run in flight', async () => {
    const { service, send, due, addAddress } = setup({
      withoutAddress: ['hw-ledger'],
    });
    let finishStartup: () => void = () => {};
    let startupSending: () => void = () => {};
    const isStartupSending = new Promise<void>((resolve) => {
      startupSending = resolve;
    });
    send.mockImplementationOnce(() => {
      startupSending();
      return new Promise<void>((resolve) => {
        finishStartup = resolve;
      });
    });

    const startup = service.migrateCreationRecordsIfNeeded();
    await isStartupSending;
    addAddress('hw-ledger');
    await service.migrateCreationRecordsIfNeeded();

    expect(send).toHaveBeenLastCalledWith([
      recordOf('hd-1'),
      recordOf('hw-ledger'),
    ]);
    expect(await due()).toEqual([]);

    finishStartup();
    await startup;
    expect(await due()).toEqual([]);
  });

  // The bind dialog opens while a startup run is failing.
  test('adds the existing wallets even if the run in flight could not', async () => {
    const { service, serviceAccount, send } = setup({ wallets: [ledger] });
    serviceAccount.getWallets.mockRejectedValueOnce(new OneKeyLocalError('db'));

    await Promise.all([
      service.migrateCreationRecordsIfNeeded(),
      service.migrateCreationRecordsIfNeeded(),
    ]);

    expect(send.mock.calls).toEqual([[[recordOf('hw-ledger')]]]);
  });

  // Setup stores the real time while a launch is still sending an older one.
  test('keeps a wallet due if its creation time changed while sending', async () => {
    const { service, send, due } = setup({ wallets: [hd] });
    const now = '2026-05-01T00:00:00.000Z';
    send.mockImplementationOnce(async () => {
      await service.cacheWalletCreationRecordTimestamp({
        walletId: 'hd-1',
        walletCreatedAt: now,
      });
    });

    await service.migrateCreationRecordsIfNeeded();
    expect(await due()).toEqual(['hd-1']);

    await service.migrateCreationRecordsIfNeeded();
    expect(send).toHaveBeenLastCalledWith([recordOf('hd-1', now)]);
    expect(await due()).toEqual([]);
  });

  // Still being set up, hidden after a downgrade, or removed: a launch that
  // does not find it must not forget it.
  test('sends a wallet that was not listed for a while once it is again', async () => {
    const { service, serviceAccount, send, due } = setup({
      wallets: [ledger, trezorHidden],
      stored: {
        existingCreationRecordsAdded: true,
        reportedCreationTimes: { 'hw-ledger': '', 'hw-trezor-hidden': '' },
      },
    });
    serviceAccount.getWallets.mockResolvedValueOnce({ wallets: [hd] });
    await service.migrateCreationRecordsIfNeeded();
    expect(send).not.toHaveBeenCalled();

    await service.migrateCreationRecordsIfNeeded();
    expect(send.mock.calls).toEqual([[[recordOf('hw-ledger')]]]);
    expect(await due()).toEqual(['hw-trezor-hidden']);
  });

  // Setup reports a wallet added anew with the current time. A standard wallet
  // removed and added back to a kept device has the same id: it keeps its time.
  test.each([
    ['takes the new time of a wallet that was set up', undefined, false],
    ['keeps the time of a standard wallet added back', true, true],
    ['takes the new time if there is none to keep', true, false],
  ])('%s', async (_, keepExisting, isKept) => {
    const { service, send } = setup({
      wallets: [ledger],
      stored: {
        existingCreationRecordsAdded: true,
        ...(keepExisting && !isKept
          ? { walletCreationRecordTimestamps: {} }
          : {}),
      },
    });
    const now = '2026-05-01T00:00:00.000Z';

    await service.cacheWalletCreationRecordTimestamp({
      walletId: 'hw-ledger',
      walletCreatedAt: now,
      keepExisting,
    });
    await service.migrateCreationRecordsIfNeeded();

    expect(send.mock.calls).toEqual([
      [[recordOf('hw-ledger', isKept ? CREATED_AT : now)]],
    ]);
  });

  // Any vendor: once the migration is done, only what is due is retried.
  test('retries a new wallet whose record could not be sent', async () => {
    const { service, send, due } = setup({
      wallets: [hd],
      stored: {
        existingCreationRecordsAdded: true,
        walletCreationRecordTimestamps: {},
      },
    });
    send.mockRejectedValueOnce(new OneKeyLocalError('offline'));

    await service.cacheWalletCreationRecordTimestamp({
      walletId: 'hd-1',
      walletCreatedAt: '2026-05-01T00:00:00.000Z',
    });
    await expect(
      service.recordPendingWalletCreations({ walletId: 'hd-1' }),
    ).rejects.toThrow('offline');
    expect(await due()).toEqual(['hd-1']);

    await service.migrateCreationRecordsIfNeeded();
    expect(send).toHaveBeenLastCalledWith([
      recordOf('hd-1', '2026-05-01T00:00:00.000Z'),
    ]);
    expect(await due()).toEqual([]);
  });

  test.each([
    [
      'the wallet list',
      ({ serviceAccount }: ReturnType<typeof setup>) =>
        serviceAccount.getWallets.mockRejectedValueOnce(
          new OneKeyLocalError('db'),
        ),
    ],
    [
      'the account',
      ({ service }: ReturnType<typeof setup>) =>
        (service.getReferralCodeWalletInfo as jest.Mock).mockRejectedValueOnce(
          new OneKeyLocalError('db'),
        ),
    ],
  ])('keeps a requested wallet due when %s cannot be read', async (_, fail) => {
    const context = setup({
      wallets: [ledger],
      stored: {
        existingCreationRecordsAdded: true,
        reportedCreationTimes: { 'hw-ledger': '' },
      },
    });
    fail(context);

    await context.service
      .recordPendingWalletCreations({ walletId: 'hw-ledger' })
      .catch(() => undefined);

    expect(context.send).not.toHaveBeenCalled();
    expect(await context.due()).toEqual(['hw-ledger']);
  });

  test('sends only the requested wallet', async () => {
    const { service, send, due } = setup({
      stored: {
        existingCreationRecordsAdded: true,
        reportedCreationTimes: { 'hd-1': '', 'hw-ledger': '' },
      },
    });

    await service.recordPendingWalletCreations({ walletId: 'hw-ledger' });

    expect(send.mock.calls).toEqual([[[recordOf('hw-ledger')]]]);
    expect(await due()).toEqual(['hd-1']);
  });

  // Production resolves with the code, development rejects in the interceptor.
  // The server's text may hold an address: kept out of logged errors.
  test.each([
    [
      'the code',
      (post: jest.Mock) =>
        post.mockResolvedValueOnce({ data: { code: 500, message: '0xabc' } }),
    ],
    [
      'an error',
      (post: jest.Mock) =>
        post.mockRejectedValueOnce(new OneKeyLocalError('0xabc')),
    ],
  ])('keeps a record the server rejected with %s', async (_, reject) => {
    const { service, send, due } = setup({
      stored: {
        existingCreationRecordsAdded: true,
        reportedCreationTimes: { 'hw-ledger': '' },
      },
    });
    send.mockRestore();
    const post = jest.fn().mockResolvedValue({ data: { code: 0 } });
    reject(post);
    jest.spyOn(service, 'getClient').mockResolvedValue({ post } as any);

    await expect(
      service.recordPendingWalletCreations({ walletId: 'hw-ledger' }),
    ).rejects.toThrow(/^Wallet creation records were not accepted$/);
    expect(await due()).toEqual(['hw-ledger']);

    await service.migrateCreationRecordsIfNeeded();
    expect(post).toHaveBeenLastCalledWith(
      '/rebate/v1/wallet/creation-records',
      { items: [recordOf('hw-ledger')] },
      expect.anything(),
    );
    expect(await due()).toEqual([]);
  });

  test('uses when the device was added if no creation time was cached', async () => {
    const { service, send, getStored } = setup({
      wallets: [ledger],
      stored: { walletCreationRecordTimestamps: {} },
    });

    await service.migrateCreationRecordsIfNeeded();

    expect(send).toHaveBeenCalledWith([
      recordOf('hw-ledger', '2026-03-01T00:00:00.000Z'),
    ]);
    expect(getStored()?.walletCreationRecordTimestamps).toEqual({
      'hw-ledger': '2026-03-01T00:00:00.000Z',
    });
  });

  // Setup stores the real time while a launch or dialog reads the wallets.
  test('keeps the time stored by setup while the wallets are read', async () => {
    const { service, serviceAccount, send, getStored } = setup({
      wallets: [ledger],
      stored: { walletCreationRecordTimestamps: {} },
    });
    serviceAccount.getWallets.mockImplementationOnce(async () => {
      await service.cacheWalletCreationRecordTimestamp({
        walletId: 'hw-ledger',
        walletCreatedAt: CREATED_AT,
      });
      return { wallets: [ledger] };
    });

    await service.migrateCreationRecordsIfNeeded();

    expect(send.mock.calls).toEqual([[[recordOf('hw-ledger')]]]);
    expect(getStored()?.walletCreationRecordTimestamps).toEqual({
      'hw-ledger': CREATED_AT,
    });
  });

  // Only the setup of a new wallet gives a time: no guess for the others.
  test('does not send a wallet that was never given a creation time', async () => {
    const { service, send } = setup({
      stored: {
        existingCreationRecordsAdded: true,
        walletCreationRecordTimestamps: {},
      },
    });

    await service.migrateCreationRecordsIfNeeded();

    expect(send).not.toHaveBeenCalled();
  });

  test('caches a conservative legacy timestamp when no local creation time exists', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_710_000_000_000);
    const { service, send, getStored } = setup({
      wallets: [hd],
      stored: { walletCreationRecordTimestamps: {} },
    });

    await service.migrateCreationRecordsIfNeeded();

    const expectedWalletCreatedAt = buildLegacyWalletCreatedAtFallback({
      now: 1_710_000_000_000,
    });
    expect(getStored()?.walletCreationRecordTimestamps).toEqual({
      'hd-1': expectedWalletCreatedAt,
    });
    expect(send).toHaveBeenCalledWith([
      recordOf('hd-1', expectedWalletCreatedAt),
    ]);

    nowSpy.mockRestore();
  });
});

describe('ServiceReferralCode.checkWalletBindStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses V2 bound false with expired reason as unbound expired', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          'evm--1:0xabc': {
            bound: false,
            bindable: false,
            reason: 'exceeded_bind_window',
          },
        },
      },
    });
    (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
      post,
    });

    await expect(
      service.checkWalletBindStatus({
        address: '0xabc',
        networkId: 'evm--1',
      }),
    ).resolves.toEqual({
      data: false,
      bindable: false,
      reason: 'exceeded_bind_window',
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  test('uses V2 bound true as bound even with expired reason', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          'evm--1:0xabc': {
            bound: true,
            bindable: false,
            reason: 'exceeded_bind_window',
          },
        },
      },
    });
    (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
      post,
    });

    await expect(
      service.checkWalletBindStatus({
        address: '0xabc',
        networkId: 'evm--1',
      }),
    ).resolves.toEqual({
      data: true,
      bindable: false,
      reason: undefined,
    });
  });

  test('treats V2 already_bound reason as bound', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          'evm--1:0xabc': {
            bound: false,
            bindable: false,
            reason: 'already_bound',
          },
        },
      },
    });
    (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
      post,
    });

    await expect(
      service.checkWalletBindStatus({
        address: '0xabc',
        networkId: 'evm--1',
      }),
    ).resolves.toEqual({
      data: true,
      bindable: false,
      reason: undefined,
    });
  });

  test('treats V2 unbound non-expired status as bindable', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {
          'evm--1:0xabc': {
            bound: false,
            bindable: false,
          },
        },
      },
    });
    (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
      post,
    });

    await expect(
      service.checkWalletBindStatus({
        address: '0xabc',
        networkId: 'evm--1',
      }),
    ).resolves.toEqual({
      data: false,
      bindable: true,
      reason: undefined,
    });
  });

  test('throws unknown when V2 omits the wallet item', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: {
        data: {},
      },
    });
    (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
      post,
    });

    await expect(
      service.checkWalletBindStatus({
        address: '0xabc',
        networkId: 'evm--1',
      }),
    ).rejects.toThrow('Missing wallet referral bind status');
  });

  test('aborts a bounded bind-status request when its timeout expires', async () => {
    jest.useFakeTimers();
    try {
      const { service } = createService();
      const post = jest.fn(
        (
          _url: string,
          _body: unknown,
          config: { signal: AbortSignal; timeout: number },
        ) =>
          new Promise((_resolve, reject) => {
            config.signal.addEventListener('abort', () => {
              reject(new Error('request aborted'));
            });
          }),
      );
      (appApiClient.getClient as unknown as jest.Mock).mockResolvedValue({
        post,
      });

      const request = service.checkWalletBindStatus(
        {
          address: '0xabc',
          networkId: 'evm--1',
        },
        3000,
      );
      await Promise.all([
        expect(request).rejects.toThrow('request aborted'),
        jest.advanceTimersByTimeAsync(3000),
      ]);

      expect(post).toHaveBeenCalledWith(
        '/rebate/v1/wallet/batch-check-v2',
        {
          items: [
            {
              address: '0xabc',
              networkId: 'evm--1',
            },
          ],
        },
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          timeout: 3000,
        }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ServiceReferralCode.checkAndUpdateReferralCode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('revalidates locally bound wallets before returning them', async () => {
    const { service, backgroundApi } = createService();
    const boundStatus = {
      walletId: 'hd-1',
      address: '0xabc',
      networkId: 'evm--1',
      pubkey: '',
      isBound: true,
      bindable: false,
    };

    backgroundApi.simpleDb.referralCode.getWalletReferralCode.mockResolvedValue(
      boundStatus,
    );
    const checkWalletBindStatusSpy = jest
      .spyOn(service, 'checkWalletBindStatus')
      .mockResolvedValue({
        data: true,
        bindable: false,
        reason: undefined,
      });

    await expect(
      service.checkAndUpdateReferralCode({
        accountId: "hd-1--m/44'/60'/0'/0/0",
      }),
    ).resolves.toBe(boundStatus);

    expect(checkWalletBindStatusSpy).toHaveBeenCalledWith({
      address: '0xabc',
      networkId: 'evm--1',
    });
    expect(
      backgroundApi.simpleDb.referralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  test('drops stale locally bound wallets when the server no longer confirms binding', async () => {
    const { service, backgroundApi } = createService();
    const boundStatus = {
      walletId: 'hd-1',
      address: '0xabc',
      networkId: 'evm--1',
      pubkey: '',
      isBound: true,
      bindable: false,
    };

    backgroundApi.simpleDb.referralCode.getWalletReferralCode.mockResolvedValue(
      boundStatus,
    );
    const checkWalletBindStatusSpy = jest
      .spyOn(service, 'checkWalletBindStatus')
      .mockResolvedValue({
        data: false,
        bindable: false,
        reason: 'exceeded_bind_window',
      });

    await expect(
      service.checkAndUpdateReferralCode({
        accountId: "hd-1--m/44'/60'/0'/0/0",
      }),
    ).resolves.toBeUndefined();

    expect(checkWalletBindStatusSpy).toHaveBeenCalledWith({
      address: '0xabc',
      networkId: 'evm--1',
    });
    expect(
      backgroundApi.simpleDb.referralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  test('does not write local bind data when refresh sees a bound wallet', async () => {
    const { service, backgroundApi } = createService();
    const unboundStatus = {
      walletId: 'hd-1',
      address: '0xabc',
      networkId: 'evm--1',
      pubkey: '',
      isBound: false,
      bindable: true,
    };

    backgroundApi.simpleDb.referralCode.getWalletReferralCode.mockResolvedValue(
      unboundStatus,
    );
    jest.spyOn(service, 'checkWalletBindStatus').mockResolvedValue({
      data: true,
      bindable: false,
      reason: undefined,
    });

    await expect(
      service.checkAndUpdateReferralCode({
        accountId: "hd-1--m/44'/60'/0'/0/0",
      }),
    ).resolves.toBe(unboundStatus);

    expect(
      backgroundApi.simpleDb.referralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });
});

describe('ServiceReferralCode.getBoundEvmReferralCodeWalletInfo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('adds the current logical account EVM address to bound attribution', async () => {
    const { service, backgroundApi } = createService();
    const checkWalletBindStatusSpy = jest
      .spyOn(service, 'checkWalletBindStatus')
      .mockResolvedValue({
        data: true,
        bindable: false,
        reason: undefined,
      });

    await expect(
      service.getBoundEvmReferralCodeWalletInfo({
        accountId: "hd-1--m/86'/0'/7'",
      }),
    ).resolves.toEqual({
      walletId: 'hd-1',
      accountId: "hd-1--m/44'/60'/0'/0/0",
      address: '0xabc',
      networkId: 'evm--1',
      rebateAddress: '0xcurrent',
    });

    expect(service.getReferralCodeWalletInfo).toHaveBeenCalledWith({
      walletId: 'hd-1',
    });
    expect(checkWalletBindStatusSpy).toHaveBeenCalledWith({
      address: '0xabc',
      networkId: 'evm--1',
    });
    expect(
      backgroundApi.simpleDb.referralCode.getWalletReferralCode,
    ).not.toHaveBeenCalled();
    expect(backgroundApi.serviceAccount.getDBAccountSafe).toHaveBeenCalledWith({
      accountId: "hd-1--m/86'/0'/7'",
    });
    expect(
      backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork,
    ).toHaveBeenCalledWith({ networkId: 'evm--1' });
    expect(backgroundApi.serviceAccount.getNetworkAccount).toHaveBeenCalledWith(
      {
        accountId: undefined,
        indexedAccountId: 'hd-1--7',
        deriveType: 'default',
        networkId: 'evm--1',
      },
    );
  });

  test('passes the Swap request budget to the authoritative bind check', async () => {
    const { service } = createService();
    const checkWalletBindStatusSpy = jest
      .spyOn(service, 'checkWalletBindStatus')
      .mockResolvedValue({
        data: true,
        bindable: false,
        reason: undefined,
      });

    await service.getBoundEvmReferralCodeWalletInfo({
      accountId: "hd-1--m/44'/60'/0'/0/0",
      requestTimeoutMs: 3000,
    });

    expect(checkWalletBindStatusSpy).toHaveBeenCalledWith(
      {
        address: '0xabc',
        networkId: 'evm--1',
      },
      3000,
    );
  });

  test('omits the EVM attribution when the server does not confirm binding', async () => {
    const { service } = createService();
    jest.spyOn(service, 'checkWalletBindStatus').mockResolvedValue({
      data: false,
      bindable: true,
      reason: undefined,
    });

    await expect(
      service.getBoundEvmReferralCodeWalletInfo({
        accountId: "hd-1--m/44'/60'/0'/0/0",
      }),
    ).resolves.toBeUndefined();
  });

  test('keeps bound attribution when the current EVM account is unavailable', async () => {
    const { service, backgroundApi } = createService();
    jest.spyOn(service, 'checkWalletBindStatus').mockResolvedValue({
      data: true,
      bindable: false,
      reason: undefined,
    });
    backgroundApi.serviceAccount.getDBAccountSafe.mockResolvedValue(undefined);

    await expect(
      service.getBoundEvmReferralCodeWalletInfo({
        accountId: "hd-1--m/44'/60'/0'/0/7",
      }),
    ).resolves.toEqual({
      walletId: 'hd-1',
      accountId: "hd-1--m/44'/60'/0'/0/0",
      address: '0xabc',
      networkId: 'evm--1',
    });
  });

  test('skips wallets whose referral identity is not EVM', async () => {
    const { service } = createService();
    jest.spyOn(service, 'getReferralCodeWalletInfo').mockResolvedValue({
      walletId: 'hw-btc-only',
      accountId: "hw-btc-only--m/86'/0'/0'/0/0",
      address: 'bc1ptest',
      networkId: 'btc--0',
    });
    const checkWalletBindStatusSpy = jest.spyOn(
      service,
      'checkWalletBindStatus',
    );

    await expect(
      service.getBoundEvmReferralCodeWalletInfo({
        accountId: "hw-btc-only--m/86'/0'/0'/0/0",
      }),
    ).resolves.toBeUndefined();
    expect(checkWalletBindStatusSpy).not.toHaveBeenCalled();
  });
});

describe('ServiceReferralCode.getBoundReferralCodeUnsignedMessage', () => {
  async function fetchMessage(message: unknown) {
    const { service } = createService();
    const post = jest.fn(async () => ({ data: { data: { message } } }));
    jest.spyOn(service, 'getClient').mockResolvedValue({ post } as any);
    return service.getBoundReferralCodeUnsignedMessage({
      address: '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf',
      networkId: 'evm--1',
      inviteCode: 'VIP999',
    });
  }

  it('returns the message of the service', async () => {
    await expect(fetchMessage('0a4f6e65')).resolves.toBe('0a4f6e65');
  });

  it.each([
    ['a list', ['0a4f6e65']],
    ['an object', { text: '0a4f6e65' }],
    ['a number', 5],
    ['a boolean', true],
    ['null', null],
    ['nothing', undefined],
  ])('rejects %s instead of a message', async (_name, message) => {
    await expect(fetchMessage(message)).rejects.toThrow(
      'Invalid referral bind message',
    );
  });
});

describe('ServiceReferralCode.autoSignBoundReferralCodeMessageByHDWallet', () => {
  const accountId = "hd-1--m/44'/60'/0'/0/0";
  const code = 'R7EKUT';
  const text = `
Onekey wants you to sign in with your account:
0x7e5f4552091a69125d5dfcb7b8c2659029395bdf

Bind current wallet to invite code: ${code}

Nonce: 49d2e008900e33585c255346de1ee9e4
Issued At: 2026-12-23T02:28:52.731Z
`;
  const logMismatch = jest.mocked(
    defaultLogger.referral.page.referralBindMessageMismatch,
  );

  beforeEach(() => {
    logMismatch.mockClear();
  });

  async function autoSign({
    message = text as string | string[],
    type = EMessageTypesEth.PERSONAL_SIGN,
    networkId = 'evm--1',
    cachedPassword = 'cached',
  } = {}) {
    const { service, backgroundApi } = createService();
    const getAccount = jest.fn(async () => ({
      address: '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf',
    }));
    const signMessage = jest.fn(async () => '0xsigned');
    backgroundApi.serviceAccount.getAccount = getAccount;
    backgroundApi.servicePassword = {
      getCachedPassword: async () => cachedPassword,
    };
    backgroundApi.serviceSend = { signMessage };
    const unsignedMessage = {
      type,
      message:
        typeof message === 'string'
          ? `0x${Buffer.from(message).toString('hex')}`
          : message,
    } as IUnsignedMessage;
    const result = await service.autoSignBoundReferralCodeMessageByHDWallet({
      unsignedMessage,
      networkId,
      accountId,
      referralCode: code,
    });
    return { result, unsignedMessage, getAccount, signMessage };
  }

  it('signs the text that binds the account to the code', async () => {
    const { result, unsignedMessage, getAccount, signMessage } =
      await autoSign();

    expect(result).toBe('0xsigned');
    expect(getAccount).toHaveBeenCalledWith({ accountId, networkId: 'evm--1' });
    expect(signMessage).toHaveBeenCalledWith({
      unsignedMessage,
      networkId: 'evm--1',
      accountId,
    });
    // What the signer hashes is the text that was checked.
    expect(
      hashMessage({
        messageType: EMessageTypesEth.PERSONAL_SIGN,
        message: unsignedMessage.message,
      }),
    ).toBe(ethers.utils.hashMessage(text));
    expect(logMismatch).not.toHaveBeenCalled();
  });

  it.each([
    ['an extra line', { message: `${text}Hello` }, 'format'],
    [
      'another address',
      { message: text.replace('0x7e5f', '0x7e5e') },
      'address',
    ],
    ['another code', { message: text.replace(code, 'VIP999') }, 'code'],
    ['a list with the text in it', { message: [text] }, 'format'],
    ['another type', { type: EMessageTypesEth.ETH_SIGN }, 'format'],
    ['another network', { networkId: 'evm--137' }, 'format'],
  ])(
    'leaves %s to the confirmation page and logs only the reason',
    async (_name, params, reason) => {
      const { result, signMessage } = await autoSign(params);

      expect(result).toBeNull();
      expect(signMessage).not.toHaveBeenCalled();
      expect(logMismatch.mock.calls).toEqual([[{ reason }]]);
    },
  );

  it('leaves every message to the confirmation page without a cached password', async () => {
    const { result, signMessage } = await autoSign({ cachedPassword: '' });

    expect(result).toBeNull();
    expect(signMessage).not.toHaveBeenCalled();
    expect(logMismatch).not.toHaveBeenCalled();
  });
});

describe('ServiceReferralCode Perps recall progress', () => {
  function mockRecallClient(get: ReturnType<typeof axios.create>['get']) {
    const client = axios.create();
    client.get = get;
    jest.mocked(appApiClient.getBasicClient).mockResolvedValue(client);
  }

  const progress: IPerpsRecallProgress = {
    title: 'Trade more to earn 150 USDC',
    closable: true,
    reopenAfterMinutes: 30,
    blogUrl: 'https://onekey.so/blog/recall',
    activityId: 'recall-1',
    activityStatus: 'running',
    status: 'running',
    volume: '1000.25',
    totalReward: '150',
    earnedReward: '30',
    topTarget: '8000',
    current: { index: 1, target: '4000', remaining: '2999.75', reward: '45' },
    deadline: '2030-01-01T00:00:00.000Z',
    payoutStatus: 'pending',
    paidAmount: null,
    paidAt: null,
  };
  let instanceId: string;
  let snapshot: Awaited<ReturnType<typeof perpsRecallProgressAtom.get>>;
  beforeEach(() => {
    jest.clearAllMocks();
    instanceId = 'test-instance';
    snapshot = { instanceId: '', endpoint: '', locale: '', progress: null };
    jest
      .mocked(settingsPersistAtom.get)
      .mockImplementation(
        async () =>
          ({ instanceId }) as Awaited<
            ReturnType<typeof settingsPersistAtom.get>
          >,
      );
    jest
      .mocked(perpsRecallProgressAtom.get)
      .mockImplementation(async () => snapshot);
    jest
      .mocked(perpsRecallProgressAtom.set)
      .mockImplementation(async (value) => {
        snapshot = typeof value === 'function' ? value(snapshot) : value;
      });
  });

  it('uses the anonymous raw Rebate client and shares concurrent requests', async () => {
    const { service } = createService();
    instanceId = ' TEST-Instance ';

    const get = jest
      .fn()
      .mockResolvedValue({ status: 200, data: { code: 0, data: progress } });
    mockRecallClient(get);
    const results = await Promise.all([
      service.fetchPerpsRecallProgress(),
      service.fetchPerpsRecallProgress(),
    ]);
    expect(results).toEqual([progress, progress]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/rebate/v1/recall/progress', {
      params: { instanceId: 'test-instance' },
      headers: { 'x-onekey-request-locale': 'en' },
    });
    expect(appApiClient.getBasicClient).toHaveBeenCalledWith({
      name: EServiceEndpointEnum.Rebate,
      endpoint: 'https://test.onekey.so',
      autoHandleError: false,
    });
    expect(snapshot.progress).toEqual(progress);
  });

  it.each([
    { status: 204, data: '' },
    { status: 204, data: undefined },
    { status: 200, data: { code: 1, data: progress } },
    { status: 200, data: { code: 0, data: { ...progress, volume: 'NaN' } } },
    { status: 200, data: { code: 0, data: { ...progress, current: null } } },
    { status: 200, data: { code: 0, data: { ...progress, title: 123 } } },
    { status: 200, data: { code: 0, data: { ...progress, closable: 'true' } } },
    {
      status: 200,
      data: { code: 0, data: { ...progress, reopenAfterMinutes: -1 } },
    },
    {
      status: 200,
      data: { code: 0, data: { ...progress, reopenAfterMinutes: Infinity } },
    },
    {
      status: 200,
      data: { code: 0, data: { ...progress, blogUrl: 'file:///tmp/recall' } },
    },
    {
      status: 200,
      data: {
        code: 0,
        data: { ...progress, blogUrl: 'http://onekey.so/blog/recall' },
      },
    },
    {
      status: 200,
      data: { code: 0, data: { ...progress, deadline: 'invalid' } },
    },
  ])(
    'clears the promotion for empty or invalid responses: %j',
    async (response) => {
      const { service } = createService();
      snapshot = {
        instanceId,
        endpoint: 'https://test.onekey.so',
        locale: 'en',
        progress,
      };
      const get = jest.fn().mockResolvedValue(response);
      mockRecallClient(get);
      await expect(service.fetchPerpsRecallProgress()).resolves.toBeNull();
      expect(snapshot.progress).toBeNull();
    },
  );

  it('accepts achieved and finalized paid results with no current target', async () => {
    const { service } = createService();
    const final = {
      ...progress,
      activityStatus: 'ended',
      status: 'achieved',
      current: null,
      earnedReward: '150',
      payoutStatus: 'paid',
      paidAmount: '150',
      paidAt: '2030-01-02T00:00:00.000Z',
    };
    const get = jest
      .fn()
      .mockResolvedValue({ status: 200, data: { code: 0, data: final } });
    mockRecallClient(get);
    await expect(service.fetchPerpsRecallProgress()).resolves.toEqual(final);
  });

  it('keeps progress available when optional presentation values are empty', async () => {
    const { service } = createService();
    const data = {
      ...progress,
      title: null,
      blogUrl: null,
      reopenAfterMinutes: null,
    };
    mockRecallClient(
      jest.fn().mockResolvedValue({ status: 200, data: { code: 0, data } }),
    );
    await expect(service.fetchPerpsRecallProgress()).resolves.toEqual(data);
  });

  it('separates locale caches and ignores an older language response', async () => {
    const { service, backgroundApi } = createService();
    let notifyStarted: (() => void) | undefined;
    const requestStarted = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    let resolveOld: ((value: unknown) => void) | undefined;
    const oldResponse = new Promise((resolve) => {
      resolveOld = resolve;
    });
    const localized = { ...progress, title: '再交易 10K USDT，返 150 USDT' };
    const get = jest
      .fn()
      .mockImplementationOnce(() => {
        notifyStarted?.();
        return oldResponse;
      })
      .mockResolvedValue({
        status: 200,
        data: { code: 0, data: localized },
      });
    mockRecallClient(get);
    const oldRequest = service.fetchPerpsRecallProgress();
    await requestStarted;
    expect(get).toHaveBeenCalledTimes(1);
    backgroundApi.serviceSetting.getCurrentLocale.mockResolvedValue('zh-CN');
    await service.fetchPerpsRecallProgress();
    expect(get).toHaveBeenLastCalledWith('/rebate/v1/recall/progress', {
      params: { instanceId },
      headers: { 'x-onekey-request-locale': 'zh-cn' },
    });
    resolveOld?.({ status: 200, data: { code: 0, data: progress } });
    await oldRequest;
    expect(snapshot.locale).toBe('zh-cn');
    expect(snapshot.progress).toEqual(localized);
    await service.fetchPerpsRecallProgress();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('silently caches network failures and avoids requests for invalid identities', async () => {
    const { service } = createService();
    const get = jest.fn().mockRejectedValue(new Error('offline'));
    mockRecallClient(get);
    await expect(service.fetchPerpsRecallProgress()).resolves.toBeNull();
    await expect(service.fetchPerpsRecallProgress()).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
    instanceId = 'invalid identity!';
    await expect(service.fetchPerpsRecallProgress()).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('separates instance and endpoint caches', async () => {
    const { service } = createService();
    const urls: string[] = [];
    const { appApiClient: realClient } = jest.requireActual<
      typeof import('@onekeyhq/shared/src/appApiClient/appApiClient')
    >('@onekeyhq/shared/src/appApiClient/appApiClient');
    jest
      .mocked(appApiClient.getBasicClient)
      .mockImplementation(async (options) => {
        const client = await realClient.getBasicClient(options);
        client.defaults.adapter = async (config) => {
          urls.push(client.getUri(config));
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: { code: 0, data: progress },
          };
        };
        return client;
      });
    await service.fetchPerpsRecallProgress();
    instanceId = 'another-instance';
    await service.fetchPerpsRecallProgress();
    jest.spyOn(service, 'getClientEndpointInfo').mockResolvedValue({
      name: EServiceEndpointEnum.Rebate,
      endpoint: 'https://other.onekey.so',
    });
    await service.fetchPerpsRecallProgress();
    expect(urls).toEqual([
      'https://test.onekey.so/rebate/v1/recall/progress?instanceId=test-instance',
      'https://test.onekey.so/rebate/v1/recall/progress?instanceId=another-instance',
      'https://other.onekey.so/rebate/v1/recall/progress?instanceId=another-instance',
    ]);
    expect(snapshot.instanceId).toBe('another-instance');
    expect(snapshot.endpoint).toBe('https://other.onekey.so');
  });

  it('does not restore an old scope when its locale lookup finishes late', async () => {
    const { service, backgroundApi } = createService();
    let notifyStarted: (() => void) | undefined;
    const lookupStarted = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    let resolveLocale: ((value: string) => void) | undefined;
    const oldLocale = new Promise<string>((resolve) => {
      resolveLocale = resolve;
    });
    backgroundApi.serviceSetting.getCurrentLocale.mockImplementationOnce(() => {
      notifyStarted?.();
      return oldLocale;
    });
    const get = jest
      .fn()
      .mockResolvedValueOnce({ status: 204, data: '' })
      .mockResolvedValueOnce({
        status: 200,
        data: { code: 0, data: progress },
      });
    mockRecallClient(get);
    const oldRequest = service.fetchPerpsRecallProgress();
    await lookupStarted;
    instanceId = 'another-instance';
    await service.fetchPerpsRecallProgress();
    expect(snapshot.instanceId).toBe('another-instance');
    expect(snapshot.progress).toBeNull();
    resolveLocale?.('en-US');
    await oldRequest;
    expect(snapshot.instanceId).toBe('another-instance');
    expect(snapshot.progress).toBeNull();
  });

  it('does not let an old instance response overwrite the active snapshot', async () => {
    const { service } = createService();
    let notifyStarted: (() => void) | undefined;
    const requestStarted = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    let resolveOld: ((value: unknown) => void) | undefined;
    const oldResponse = new Promise((resolve) => {
      resolveOld = resolve;
    });
    const get = jest
      .fn()
      .mockImplementationOnce(() => {
        notifyStarted?.();
        return oldResponse;
      })
      .mockResolvedValueOnce({ status: 204, data: '' });
    mockRecallClient(get);
    const oldRequest = service.fetchPerpsRecallProgress();
    await requestStarted;
    expect(get).toHaveBeenCalledTimes(1);
    instanceId = 'another-instance';
    await service.fetchPerpsRecallProgress();
    resolveOld?.({ status: 200, data: { code: 0, data: progress } });
    await oldRequest;
    expect(snapshot.instanceId).toBe('another-instance');
    expect(snapshot.progress).toBeNull();
  });

  it('bypasses the 1-minute cache when force refresh is requested and accepts v2 invited state', async () => {
    const { service } = createService();
    const invited: IPerpsRecallProgress = {
      ...progress,
      status: 'invited',
      campaignType: 'new_user_b',
      joinStatus: 'invited',
      rowStatus: 'invited',
      joinDeadlineAt: '2030-01-20T00:00:00.000Z',
    };
    const joined: IPerpsRecallProgress = {
      ...progress,
      status: 'running',
      campaignType: 'new_user_b',
      joinStatus: 'joined',
      rowStatus: 'running',
      onekeyIdDisplay: 'ali***@example.com',
    };
    const get = jest
      .fn()
      .mockResolvedValueOnce({ status: 200, data: { code: 0, data: invited } })
      .mockResolvedValueOnce({ status: 200, data: { code: 0, data: joined } });
    mockRecallClient(get);

    await expect(service.fetchPerpsRecallProgress()).resolves.toEqual(invited);
    await expect(service.fetchPerpsRecallProgress()).resolves.toEqual(invited);
    expect(get).toHaveBeenCalledTimes(1);

    await expect(
      service.fetchPerpsRecallProgress({ force: true }),
    ).resolves.toEqual(joined);
    expect(get).toHaveBeenCalledTimes(2);
    expect(snapshot.progress).toEqual(joined);
  });
});

describe('ServiceReferralCode.confirmPerpsRecall', () => {
  const joinedProgress: IPerpsRecallProgress = {
    title: 'Trade more to earn 150 USDC',
    closable: true,
    reopenAfterMinutes: 30,
    blogUrl: 'https://onekey.so/blog/recall',
    activityId: 'recall-v2',
    activityStatus: 'running',
    status: 'running',
    volume: '0',
    totalReward: '150',
    earnedReward: '0',
    topTarget: '4000',
    current: { index: 0, target: '4000', remaining: '4000', reward: '150' },
    deadline: '2030-01-29T00:00:00.000Z',
    payoutStatus: 'pending',
    paidAmount: null,
    paidAt: null,
    campaignType: 'recall_a',
    joinStatus: 'joined',
    rowStatus: 'running',
    onekeyIdDisplay: 'ali***@example.com',
  };

  let snapshot: Awaited<ReturnType<typeof perpsRecallProgressAtom.get>>;

  beforeEach(() => {
    jest.clearAllMocks();
    snapshot = {
      instanceId: 'test-instance',
      endpoint: 'https://test.onekey.so',
      locale: 'en',
      progress: null,
    };
    jest
      .mocked(settingsPersistAtom.get)
      .mockResolvedValue({ instanceId: 'test-instance' } as any);
    jest
      .mocked(perpsRecallProgressAtom.get)
      .mockImplementation(async () => snapshot);
    jest
      .mocked(perpsRecallProgressAtom.set)
      .mockImplementation(async (value) => {
        snapshot = typeof value === 'function' ? value(snapshot) : value;
      });
  });

  it('posts confirm with OneKey ID auth and force-refreshes progress on success', async () => {
    const { service } = createService();
    const confirmData = {
      ok: true,
      outcome: 'joined',
      activityId: 'recall-v2',
      rosterId: 'roster-1',
      joinStatus: 'joined',
      confirmedAt: '2030-01-16T00:00:00.000Z',
    };
    const post = jest
      .fn()
      .mockResolvedValue({ status: 200, data: { code: 0, data: confirmData } });
    const get = jest.fn().mockResolvedValue({
      status: 200,
      data: { code: 0, data: joinedProgress },
    });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ post } as any);
    jest.mocked(appApiClient.getBasicClient).mockResolvedValue({ get } as any);

    await expect(
      service.confirmPerpsRecall({ activityId: 'recall-v2' }),
    ).resolves.toEqual(confirmData);
    expect(post).toHaveBeenCalledWith('/rebate/v1/recall/confirm', {
      activityId: 'recall-v2',
    });
    expect(get).toHaveBeenCalledTimes(1);
    expect(snapshot.progress).toEqual(joinedProgress);
  });

  it('force-refreshes progress when rejection indicates state or eligibility change', async () => {
    const { service } = createService();
    const rejectData = {
      ok: false,
      outcome: 'rejected',
      reason: 'join_window_expired',
      activityId: 'recall-v2',
    };
    const post = jest
      .fn()
      .mockResolvedValue({ status: 200, data: { code: 0, data: rejectData } });
    const get = jest.fn().mockResolvedValue({ status: 204, data: '' });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ post } as any);
    jest.mocked(appApiClient.getBasicClient).mockResolvedValue({ get } as any);

    await expect(
      service.confirmPerpsRecall({ activityId: 'recall-v2' }),
    ).resolves.toEqual(rejectData);
    expect(get).toHaveBeenCalledTimes(1);
    expect(snapshot.progress).toBeNull();
  });

  it('returns transient_error on network/non-Prime API/malformed failures and rethrows Prime session errors', async () => {
    const { service } = createService();
    const post = jest
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce(
        new OneKeyServerApiError({ message: 'business error', code: 100_507 }),
      )
      .mockResolvedValueOnce({
        status: 200,
        data: { code: 0, data: { bad: 1 } },
      })
      .mockRejectedValueOnce(new OneKeyErrorPrimeLoginInvalidToken())
      .mockRejectedValueOnce(new OneKeyErrorPrimeLoginExceedDeviceLimit())
      .mockRejectedValueOnce(new OneKeyErrorPrimeUserBanned());
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ post } as any);

    await expect(service.confirmPerpsRecall()).resolves.toEqual({
      ok: false,
      outcome: 'rejected',
      reason: 'transient_error',
    });
    await expect(service.confirmPerpsRecall()).resolves.toEqual({
      ok: false,
      outcome: 'rejected',
      reason: 'transient_error',
    });
    await expect(service.confirmPerpsRecall()).resolves.toEqual({
      ok: false,
      outcome: 'rejected',
      reason: 'transient_error',
    });
    await expect(service.confirmPerpsRecall()).rejects.toThrow(
      OneKeyErrorPrimeLoginInvalidToken,
    );
    await expect(service.confirmPerpsRecall()).rejects.toThrow(
      OneKeyErrorPrimeLoginExceedDeviceLimit,
    );
    await expect(service.confirmPerpsRecall()).rejects.toThrow(
      OneKeyErrorPrimeUserBanned,
    );
  });

  test('force-refreshes cached progress when confirm rejects with activity_not_found', async () => {
    snapshot = {
      ...snapshot,
      progress: {
        ...joinedProgress,
        status: 'invited',
        joinStatus: 'invited',
        rowStatus: 'invited',
      },
    };
    const { service } = createService();
    const rejectData = {
      ok: false,
      outcome: 'rejected',
      reason: 'activity_not_found',
      activityId: 'recall-v2',
    };
    const post = jest
      .fn()
      .mockResolvedValue({ status: 200, data: { code: 0, data: rejectData } });
    const get = jest.fn().mockResolvedValue({ status: 204, data: '' });
    jest.spyOn(service, 'getOneKeyIdClient').mockResolvedValue({ post } as any);
    jest.mocked(appApiClient.getBasicClient).mockResolvedValue({ get } as any);

    await expect(
      service.confirmPerpsRecall({ activityId: 'recall-v2' }),
    ).resolves.toEqual(rejectData);
    expect(get).toHaveBeenCalledTimes(1);
    expect(snapshot.progress).toBeNull();
  });
});

describe('ServiceReferralCode.lookupInviteCode', () => {
  const profile = {
    nickname: 'Y**i',
    avatar: 'https://example.com/a.png',
    code: 'VIP999',
  };

  function mockGet(
    handlers: Record<string, () => Promise<unknown>>,
  ): jest.Mock {
    return jest.fn((url: string) => handlers[url]());
  }

  test('reads validity and profile with a bounded wait', async () => {
    const { service } = createService();
    const get = mockGet({
      '/rebate/v1/invite-codes/validate': async () => ({
        data: { data: { valid: true, code: 'VIP999' } },
      }),
      '/rebate/v1/invite-codes/profile': async () => ({
        data: { data: { profile } },
      }),
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.lookupInviteCode({ code: 'VIP999' })).resolves.toEqual(
      { validity: 'valid', profile },
    );
    expect(get).toHaveBeenCalledWith('/rebate/v1/invite-codes/validate', {
      params: { code: 'VIP999' },
      timeout: 3000,
    });
    expect(get).toHaveBeenCalledWith('/rebate/v1/invite-codes/profile', {
      params: { code: 'VIP999' },
      timeout: 3000,
    });
  });

  test('reports an unknown code as invalid without a profile', async () => {
    const { service } = createService();
    const get = mockGet({
      '/rebate/v1/invite-codes/validate': async () => ({
        data: { data: { valid: false } },
      }),
      '/rebate/v1/invite-codes/profile': async () => ({
        data: { data: { profile: null } },
      }),
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.lookupInviteCode({ code: 'NOPE99' })).resolves.toEqual(
      { validity: 'invalid', profile: null },
    );
  });

  test('treats a body without a validity answer as unknown', async () => {
    const { service } = createService();
    const get = mockGet({
      '/rebate/v1/invite-codes/validate': async () => ({ data: { data: {} } }),
      '/rebate/v1/invite-codes/profile': async () => ({
        data: { data: { profile: null } },
      }),
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.lookupInviteCode({ code: 'VIP999' })).resolves.toEqual(
      { validity: 'unknown', profile: null },
    );
  });

  test('never fails: a failed check is unknown and a failed profile is null', async () => {
    const { service } = createService();
    const get = mockGet({
      '/rebate/v1/invite-codes/validate': async () => {
        throw new OneKeyLocalError('timeout');
      },
      '/rebate/v1/invite-codes/profile': async () => {
        throw new OneKeyLocalError('rate limited');
      },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ get } as any);

    await expect(service.lookupInviteCode({ code: 'VIP999' })).resolves.toEqual(
      { validity: 'unknown', profile: null },
    );
  });
});

// OK-68798: the accept-invite dialog reads the rate from the server, bounded
// and without a toast when the read fails.
describe('ServiceReferralCode.fetchLatestPostConfigQuietly', () => {
  test('reads the server config with the invite read timeout', async () => {
    const { service } = createService();
    const postConfig = { inviteeDiscount: { amount: 10, unit: '%' } };
    const fetchPostConfig = jest
      .spyOn(service, 'fetchPostConfig')
      .mockResolvedValue(postConfig as any);

    await expect(service.fetchLatestPostConfigQuietly()).resolves.toBe(
      postConfig,
    );
    expect(fetchPostConfig).toHaveBeenCalledWith({ timeout: 3000 });
  });

  test('takes a longer timeout for a read that may answer slowly', async () => {
    const { service } = createService();
    const fetchPostConfig = jest
      .spyOn(service, 'fetchPostConfig')
      .mockResolvedValue({} as any);

    await service.fetchLatestPostConfigQuietly({ timeout: 30_000 });
    expect(fetchPostConfig).toHaveBeenCalledWith({ timeout: 30_000 });
  });

  test('resolves undefined instead of rejecting when the read fails', async () => {
    const { service } = createService();
    jest
      .spyOn(service, 'fetchPostConfig')
      .mockRejectedValue(new Error('server failed'));

    await expect(
      service.fetchLatestPostConfigQuietly(),
    ).resolves.toBeUndefined();
  });
});

describe('ServiceReferralCode prize claim API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const submitParams = {
    code: 'OKG-TEST0-TEST0',
    configVersion: 9,
    answers: { recipientName: 'Test User', phone: '+8613800001111' },
    idempotencyKey: 'key-1',
  };

  test('sends the idempotency key as a header, not in the body', async () => {
    const { service } = createService();
    const data = {
      claimId: 'claim-1',
      status: 'submitted',
      submittedAt: '2026-12-18T00:00:00.000Z',
    };
    const post = jest
      .fn()
      .mockResolvedValue({ data: { code: 0, message: 'ok', data } });
    const getClientSpy = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ post } as any);

    await expect(service.submitPrizeClaim(submitParams)).resolves.toEqual({
      success: true,
      data,
    });

    expect(getClientSpy).toHaveBeenCalledWith(EServiceEndpointEnum.Rebate);
    expect(post).toHaveBeenCalledWith(
      '/rebate/v1/prize/claim/submit',
      {
        code: 'OKG-TEST0-TEST0',
        configVersion: 9,
        answers: { recipientName: 'Test User', phone: '+8613800001111' },
      },
      { autoHandleError: false, headers: { 'Idempotency-Key': 'key-1' } },
    );
  });

  test('returns a business error code as a result', async () => {
    const { service } = createService();
    const post = jest.fn().mockResolvedValue({
      data: { code: 100_703, message: 'Code used', data: null },
    });
    jest.spyOn(service, 'getClient').mockResolvedValue({ post } as any);

    await expect(service.submitPrizeClaim(submitParams)).resolves.toEqual({
      success: false,
      error: { code: 100_703, message: 'Code used' },
    });
  });

  test('keeps a business error carried by an HTTP error response', async () => {
    const { service } = createService();
    const post = jest.fn().mockRejectedValue(
      Object.assign(new Error('Request failed with status code 400'), {
        response: { data: { code: 100_707, message: 'Config changed' } },
      }),
    );
    jest.spyOn(service, 'getClient').mockResolvedValue({ post } as any);

    await expect(service.submitPrizeClaim(submitParams)).resolves.toEqual({
      success: false,
      error: { code: 100_707, message: 'Config changed' },
    });
  });

  test('turns a transport failure into an Unknown error result', async () => {
    const { service } = createService();
    const post = jest.fn().mockRejectedValue(new Error('Network Error'));
    jest.spyOn(service, 'getClient').mockResolvedValue({ post } as any);

    await expect(service.submitPrizeClaim(submitParams)).resolves.toEqual({
      success: false,
      error: { code: -1, message: 'Network Error' },
    });
  });

  test('resolves codes and lists claims through the rebate client', async () => {
    const { service } = createService();
    const resolveData = { type: 'unsupported', message: 'Not supported' };
    const post = jest.fn().mockResolvedValue({
      data: { code: 0, message: 'ok', data: resolveData },
    });
    const get = jest
      .fn()
      .mockResolvedValue({ data: { code: 0, message: 'ok', data: [] } });
    const getClientSpy = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue({ post, get } as any);

    await expect(
      service.resolveRedemptionCode({ code: 'OKX-ABCDE-FGHJK' }),
    ).resolves.toEqual({ success: true, data: resolveData });
    await expect(service.getPrizeClaims()).resolves.toEqual({
      success: true,
      data: [],
    });

    expect(post).toHaveBeenCalledWith(
      '/rebate/v1/redemption-center/code/resolve',
      { code: 'OKX-ABCDE-FGHJK' },
      { autoHandleError: false, headers: undefined },
    );
    expect(getClientSpy).toHaveBeenNthCalledWith(
      1,
      EServiceEndpointEnum.Rebate,
    );
    expect(getClientSpy).toHaveBeenNthCalledWith(
      2,
      EServiceEndpointEnum.Rebate,
    );
    expect(get).toHaveBeenCalledWith('/rebate/v1/prize/claims', {
      autoHandleError: false,
      headers: undefined,
      params: undefined,
    });
  });
});

describe('ServiceReferralCode.getReferralCodeWalletInfo for third-party hardware', () => {
  function createLookupService(wallet: Record<string, unknown>) {
    const { service, backgroundApi } = createService();
    (service.getReferralCodeWalletInfo as jest.Mock).mockRestore();
    backgroundApi.serviceAccount.getWallet = jest.fn(async () => wallet);
    backgroundApi.serviceAccount.getAccount = jest.fn(async () => ({
      address: '0xledger',
    }));
    backgroundApi.serviceHardware.isBtcOnlyWallet = jest.fn(async () => true);
    return { service, backgroundApi };
  }

  it.each(['ledger', 'trezor', 'keystone'])(
    'binds a %s wallet with its first EVM address',
    async (vendor) => {
      const { service, backgroundApi } = createLookupService({
        id: `hw-${vendor}`,
        associatedDeviceInfo: { vendor },
      });

      await expect(
        service.getReferralCodeWalletInfo({ walletId: `hw-${vendor}` }),
      ).resolves.toEqual({
        walletId: `hw-${vendor}`,
        networkId: 'evm--1',
        accountId: `hw-${vendor}--m/44'/60'/0'/0/0`,
        address: '0xledger',
      });
      // BTC-only third-party firmware has no EVM address and is skipped below,
      // instead of binding a BTC address the same seed could bind again.
      expect(
        backgroundApi.serviceHardware.isBtcOnlyWallet,
      ).not.toHaveBeenCalled();
    },
  );

  // Ledger Live account #1 has the same path and address under another id.
  it('falls back to a Ledger Live account #1', async () => {
    const { service, backgroundApi } = createLookupService({
      id: 'hw-ledger',
      associatedDeviceInfo: { vendor: 'ledger' },
    });
    const ledgerLiveId = "hw-ledger--m/44'/60'/0'/0/0--LedgerLive";
    backgroundApi.serviceAccount.getAccount.mockImplementation(
      async ({ accountId }: { accountId: string }) => {
        if (accountId !== ledgerLiveId) {
          return Promise.reject(new OneKeyLocalError('Account not found'));
        }
        return { address: '0xledger' };
      },
    );

    await expect(
      service.getReferralCodeWalletInfo({ walletId: 'hw-ledger' }),
    ).resolves.toEqual({
      walletId: 'hw-ledger',
      networkId: 'evm--1',
      accountId: ledgerLiveId,
      address: '0xledger',
    });
    expect(
      backgroundApi.serviceAccount.getDbAccountIdFromIndexedAccountId,
    ).toHaveBeenCalledWith({
      indexedAccountId: 'hw-ledger--0',
      networkId: 'evm--1',
      deriveType: 'ledgerLive',
    });
  });

  it('returns null for a third-party wallet without an EVM account', async () => {
    const { service, backgroundApi } = createLookupService({
      id: 'hw-ledger',
      associatedDeviceInfo: { vendor: 'ledger' },
    });
    backgroundApi.serviceAccount.getAccount.mockRejectedValue(
      new Error('account not found'),
    );

    await expect(
      service.getReferralCodeWalletInfo({ walletId: 'hw-ledger' }),
    ).resolves.toBeNull();
  });

  // Unchanged for OneKey: its BTC-only firmware still binds the first Taproot.
  it('keeps the first Taproot address for a OneKey BTC-only wallet', async () => {
    const { service, backgroundApi } = createLookupService({ id: 'hw-onekey' });

    await expect(
      service.getReferralCodeWalletInfo({ walletId: 'hw-onekey' }),
    ).resolves.toEqual({
      walletId: 'hw-onekey',
      networkId: 'btc--0',
      accountId: "hw-onekey--m/86'/0'/0'",
      address: '0xledger',
    });
    expect(backgroundApi.serviceHardware.isBtcOnlyWallet).toHaveBeenCalledWith({
      walletId: 'hw-onekey',
    });
  });

  it('returns null for a Trezor hidden wallet', async () => {
    const { service, backgroundApi } = createLookupService({
      id: 'hw-trezor-hidden',
      passphraseState: 'secret',
      associatedDeviceInfo: { vendor: 'trezor' },
    });

    await expect(
      service.getReferralCodeWalletInfo({ walletId: 'hw-trezor-hidden' }),
    ).resolves.toBeNull();
    expect(backgroundApi.serviceAccount.getAccount).not.toHaveBeenCalled();
  });
});
