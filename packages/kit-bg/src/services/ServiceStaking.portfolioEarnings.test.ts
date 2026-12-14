import axios, { AxiosError, AxiosHeaders } from 'axios';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';
import type { IEarnPositionKey } from '@onekeyhq/shared/types/earn/portfolioEarnings';
import type { IEarnClientFeatures } from '@onekeyhq/shared/types/setting';

import {
  devSettingsPersistAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { jotaiDefaultStore } from '../states/jotai/utils/jotaiDefaultStore';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

const START = 1_765_000_000_000;
const ACCOUNTS = [
  { networkId: 'evm--1', accountAddress: '0xAbC' },
  { networkId: 'sol--101', accountAddress: 'SoLaDdReSs', publicKey: 'pub' },
];
const ALL_OFF: IEarnClientFeatures = {
  portfolioEarnings: false,
  sponsorEligibility: false,
  apyHistoryRange: false,
  withdrawWaysPreview: false,
};

const fiat = (value: string) => ({ fiatValue: value, fiatValueUsd: value });
const accountPeriod = (value: string) => ({
  total: fiat(value),
  yield: fiat(value),
  rewards: fiat('0'),
  loanInterest: fiat('0'),
});

function earnings(currency = 'usd', total = '3.5') {
  return {
    methodVersion: 1,
    asOf: START,
    currency,
    fxMethod: 'daily',
    account: {
      periods: {
        '7d': accountPeriod('0.1'),
        '30d': accountPeriod('0.5'),
        '365d': accountPeriod('3'),
        all: accountPeriod(total),
      },
      sources: ['yield'],
      ratePerDay: fiat('0.01'),
      complete: true,
    },
    positions: [],
    coverage: [],
    errors: [],
  };
}

function httpResponse(data: unknown): AxiosResponse<unknown> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

const ok = (data: unknown) => httpResponse({ code: 0, message: '', data });

function httpError(status: number) {
  return new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    ...httpResponse({ message: 'Not Found' }),
    status,
  });
}

function serverError(errorCode: string, retryAfterMs?: number) {
  return new OneKeyServerApiError({
    autoToast: true,
    message: errorCode,
    code: 40_000,
    httpStatusCode: 200,
    data: {
      code: 40_000,
      message: errorCode,
      data: { errorCode, retryAfterMs },
    },
  });
}

let now = START;

// Lets every pending step run, timers included, until the check holds
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

function createHarness(features: Partial<IEarnClientFeatures> = {}) {
  const getEarnClientFeatures = jest.fn(async () => ({
    ...ALL_OFF,
    portfolioEarnings: true,
    ...features,
  }));
  const getWalletTypeHeader = jest.fn(async () => ({
    'X-OneKey-Wallet-Type': 'hd',
  }));
  const service = new ServiceStaking({
    backgroundApi: {
      serviceSetting: { getEarnClientFeatures },
      serviceAccountProfile: { _getWalletTypeHeader: getWalletTypeHeader },
    },
  });
  const client = axios.create();
  const post = jest.spyOn(client, 'post');
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  const accounts = jest
    .spyOn(service, 'getEarnAvailableAccountsParams')
    .mockResolvedValue(ACCOUNTS);
  return { service, post, accounts, getEarnClientFeatures };
}

function setCurrency(id: string) {
  jest.spyOn(settingsPersistAtom, 'get').mockResolvedValue({
    ...jotaiDefaultStore.get(settingsPersistAtom.atom()),
    currencyInfo: { id, symbol: id },
  });
}

const scope = { accountId: 'hd-1--0', networkId: 'evm--1' };

describe('ServiceStaking.getPortfolioEarnings', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;
  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  beforeEach(() => {
    now = START;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest
      .spyOn(devSettingsPersistAtom, 'get')
      .mockResolvedValue({ enabled: false, settings: {} });
    setCurrency('usd');
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends nothing while the remote switch is off', async () => {
    const { service, post, accounts } = createHarness({
      portfolioEarnings: false,
    });
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    expect(accounts).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('asks with every Earn account, then holds the answer for a minute', async () => {
    const { service, post, accounts } = createHarness();
    post.mockResolvedValue(ok(earnings()));
    const first = await service.getPortfolioEarnings(scope);
    expect(first?.account?.periods.all.total.fiatValue).toBe('3.5');
    expect(accounts).toHaveBeenCalledWith({
      ...scope,
      indexedAccountId: undefined,
      requireComplete: true,
    });
    expect(post).toHaveBeenCalledWith(
      '/earn/v1/portfolio/earnings',
      { accounts: ACCOUNTS },
      { headers: { 'X-OneKey-Wallet-Type': 'hd' } },
    );
    now += 59_000;
    await expect(service.getPortfolioEarnings(scope)).resolves.toBe(first);
    expect(post).toHaveBeenCalledTimes(1);
    now += 2000;
    post.mockResolvedValue(ok(earnings('usd', '3.6')));
    const next = await service.getPortfolioEarnings(scope);
    expect(next?.account?.periods.all.total.fiatValue).toBe('3.6');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('shares one request and lets a settled order refresh within the minute', async () => {
    const { service, post } = createHarness();
    post.mockResolvedValue(ok(earnings()));
    const [a, b] = await Promise.all([
      service.getPortfolioEarnings(scope),
      service.getPortfolioEarnings(scope),
    ]);
    expect(a).toBe(b);
    expect(post).toHaveBeenCalledTimes(1);
    now += 5000;
    post.mockResolvedValue(ok(earnings('usd', '3.7')));
    const refreshed = await service.getPortfolioEarnings({
      ...scope,
      refresh: true,
    });
    expect(refreshed?.account?.periods.all.total.fiatValue).toBe('3.7');
    expect(post).toHaveBeenLastCalledWith(
      '/earn/v1/portfolio/earnings',
      { accounts: ACCOUNTS, refresh: true },
      expect.anything(),
    );
  });

  it('keeps the last good answer when a request fails or is malformed', async () => {
    const { service, post } = createHarness();
    post.mockResolvedValueOnce(ok(earnings()));
    const good = await service.getPortfolioEarnings(scope);
    now += 61_000;
    post.mockRejectedValueOnce(new Error('offline'));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBe(good);
    now += 61_000;
    // A top level it cannot read: an asOf in seconds
    post.mockResolvedValueOnce(ok({ ...earnings(), asOf: 1_765_000_000 }));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBe(good);
    now += 61_000;
    // Figures in a currency other than the one asked for
    post.mockResolvedValueOnce(ok(earnings('eur')));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBe(good);
    expect(post).toHaveBeenCalledTimes(4);
  });

  it('asks again for another currency at once', async () => {
    const { service, post } = createHarness();
    post.mockResolvedValueOnce(ok(earnings()));
    await service.getPortfolioEarnings(scope);
    setCurrency('eur');
    post.mockResolvedValueOnce(ok(earnings('EUR')));
    const euros = await service.getPortfolioEarnings(scope);
    expect(euros?.currency).toBe('EUR');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('shares a refresh, but not a plain request that may predate the order', async () => {
    const { service, post } = createHarness();
    const answers: Array<(value: AxiosResponse<unknown>) => void> = [];
    post.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const plain = service.getPortfolioEarnings(scope);
    await until(() => post.mock.calls.length === 1);
    const refreshes = [
      service.getPortfolioEarnings({ ...scope, refresh: true }),
      service.getPortfolioEarnings({ ...scope, refresh: true }),
    ];
    await until(() => post.mock.calls.length === 2);
    answers[1](ok(earnings('usd', '3.7')));
    answers[0](ok(earnings()));
    const [first, second] = await Promise.all(refreshes);
    expect(first).toBe(second);
    expect(first?.account?.periods.all.total.fiatValue).toBe('3.7');
    // The older answer never replaces the newer one
    await expect(plain).resolves.toBe(first);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual({
      accounts: ACCOUNTS,
      refresh: true,
    });
  });

  it('waits out RATE_LIMITED, even for a refresh', async () => {
    const { service, post } = createHarness();
    post.mockRejectedValueOnce(serverError('RATE_LIMITED', 120_000));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    now += 61_000;
    await service.getPortfolioEarnings({ ...scope, refresh: true });
    expect(post).toHaveBeenCalledTimes(1);
    now += 60_000;
    post.mockResolvedValueOnce(ok(earnings()));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeDefined();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an HTTP 400', () => httpError(400)],
    ['INVALID_REQUEST', () => serverError('INVALID_REQUEST')],
    ['TOO_MANY_ACCOUNTS', () => serverError('TOO_MANY_ACCOUNTS')],
    ['TOO_MANY_POSITIONS', () => serverError('TOO_MANY_POSITIONS')],
  ])('fails only that request after %s', async (_, error) => {
    const { service, post, getEarnClientFeatures } = createHarness();
    post.mockRejectedValueOnce(error());
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    now += 61_000;
    post.mockResolvedValueOnce(ok(earnings()));
    const next = await service.getPortfolioEarnings(scope);
    expect(next?.account?.periods.all.total.fiatValue).toBe('3.5');
    expect(post).toHaveBeenCalledTimes(2);
    expect(getEarnClientFeatures).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good answer when a later request is turned down', async () => {
    const { service, post } = createHarness();
    post.mockResolvedValueOnce(ok(earnings()));
    const good = await service.getPortfolioEarnings(scope);
    now += 61_000;
    post.mockRejectedValueOnce(serverError('TOO_MANY_ACCOUNTS'));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBe(good);
    post.mockResolvedValueOnce(ok(earnings('usd', '3.7')));
    const refreshed = await service.getPortfolioEarnings({
      ...scope,
      refresh: true,
    });
    expect(refreshed?.account?.periods.all.total.fiatValue).toBe('3.7');
    expect(post).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['an HTTP 404', () => httpError(404)],
    ['an HTTP 501', () => httpError(501)],
  ])('stays off for the session after %s', async (_, error) => {
    const { service, post, getEarnClientFeatures } = createHarness();
    post.mockRejectedValueOnce(error());
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    now += 3_600_000;
    await expect(
      service.getPortfolioEarnings({ ...scope, refresh: true }),
    ).resolves.toBeUndefined();
    expect(post).toHaveBeenCalledTimes(1);
    expect(getEarnClientFeatures).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when an Earn network has no address yet', async () => {
    const { service, post, accounts } = createHarness();
    accounts.mockRejectedValueOnce(
      new OneKeyLocalError('Earn account address is unavailable'),
    );
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });

  it("asks a page's positions with their own account only", async () => {
    const { service, post, accounts } = createHarness();
    post.mockResolvedValue(ok(earnings()));
    const vault: IEarnPositionKey = {
      networkId: 'evm--1',
      accountAddress: '0xABC',
      provider: 'Morpho',
      symbol: 'USDC',
      vault: '0xVaUlT',
      category: 'yield',
    };
    await service.getPortfolioEarnings({
      ...scope,
      networkIds: ['evm--1', 'evm--1'],
      positions: [vault, { ...vault, accountAddress: '0xabc' }],
    });
    expect(accounts).toHaveBeenCalledWith(
      expect.objectContaining({ requireComplete: false }),
    );
    expect(post).toHaveBeenCalledWith(
      '/earn/v1/portfolio/earnings',
      {
        accounts: [ACCOUNTS[0]],
        networkIds: ['evm--1'],
        positions: [
          {
            networkId: 'evm--1',
            accountAddress: '0xabc',
            provider: 'morpho',
            symbol: 'USDC',
            vault: '0xvault',
            category: 'yield',
          },
        ],
        include: ['positions'],
      },
      expect.anything(),
    );
    await service.getPortfolioEarnings({
      ...scope,
      positions: [{ ...vault, accountAddress: '0xdef' }],
    });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('honours the developer force switch only in developer mode', async () => {
    const { service, post } = createHarness({ portfolioEarnings: false });
    post.mockResolvedValue(ok(earnings()));
    const settings = {
      enableTestEndpoint: false,
      forceEarnClientFeatures: true,
    };
    jest
      .spyOn(devSettingsPersistAtom, 'get')
      .mockResolvedValue({ enabled: false, settings });
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    jest
      .spyOn(devSettingsPersistAtom, 'get')
      .mockResolvedValue({ enabled: true, settings });
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeDefined();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('lets the developer force switch past the session breaker', async () => {
    const { service, post } = createHarness();
    post.mockRejectedValueOnce(httpError(404));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    jest.spyOn(devSettingsPersistAtom, 'get').mockResolvedValue({
      enabled: true,
      settings: { forceEarnClientFeatures: true },
    });
    post.mockResolvedValueOnce(ok(earnings()));
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeDefined();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('forgets what it held once the switch turns off', async () => {
    const { service, post, getEarnClientFeatures } = createHarness();
    post.mockResolvedValue(ok(earnings()));
    await service.getPortfolioEarnings(scope);
    getEarnClientFeatures.mockResolvedValueOnce(ALL_OFF);
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeUndefined();
    await expect(service.getPortfolioEarnings(scope)).resolves.toBeDefined();
    expect(post).toHaveBeenCalledTimes(2);
  });
});
