import axios, { AxiosError, AxiosHeaders } from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors/errors/baseErrors';
import type { IEarnClientFeatures } from '@onekeyhq/shared/types/setting';
import type { IStakeProtocolDetails } from '@onekeyhq/shared/types/staking';

import { devSettingsPersistAtom } from '../states/jotai/atoms';

import ServiceStaking from './ServiceStaking';

import type { AxiosResponse } from 'axios';

const START = 1_765_000_000_000;
const ALL_OFF: IEarnClientFeatures = {
  portfolioEarnings: false,
  sponsorEligibility: false,
  apyHistoryRange: false,
  withdrawWaysPreview: false,
};

function httpResponse(data: unknown): AxiosResponse<unknown> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

const ok = (data: unknown, extra: Record<string, unknown> = {}) =>
  httpResponse({ code: 0, message: '', data, ...extra });

function httpError(status: number) {
  return new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    ...httpResponse('Not Found'),
    status,
  });
}

function serverError(errorCode: string) {
  return new OneKeyServerApiError({
    autoToast: false,
    message: errorCode,
    code: 40_000,
    httpStatusCode: 200,
    data: { code: 40_000, message: errorCode, data: { errorCode } },
  });
}

let now = START;

function createHarness(features: Partial<IEarnClientFeatures> = {}) {
  const getEarnClientFeatures = jest.fn(async () => ({
    ...ALL_OFF,
    ...features,
  }));
  const service = new ServiceStaking({
    backgroundApi: {
      serviceSetting: { getEarnClientFeatures },
      serviceAccount: { getAccountAddressForApi: async () => '0xowner' },
    },
  });
  const client = axios.create();
  const get = jest.spyOn(client, 'get');
  jest.spyOn(service, 'getClient').mockResolvedValue(client);
  return { service, get, getEarnClientFeatures };
}

const position = {
  networkId: 'evm--1',
  provider: 'morpho',
  symbol: 'USDC',
  vault: '0xvault',
};

describe('Earn server fields', () => {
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
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('the sponsor block of fee estimates', () => {
    const estimate = {
      networkId: 'evm--1',
      provider: 'morpho',
      symbol: 'USDC',
      action: 'stake' as const,
      amount: '1',
    };

    it('is parsed on Earn estimates, and left out when malformed', async () => {
      const { service, get } = createHarness();
      get.mockResolvedValueOnce(
        ok({
          feeFiatValue: '0.42',
          sponsor: {
            sponsored: true,
            payer: 'gasAccount',
            coversApproval: true,
            debug: 'x',
          },
        }),
      );
      await expect(service.estimateFee(estimate)).resolves.toEqual({
        feeFiatValue: '0.42',
        sponsor: { sponsored: true, payer: 'gasAccount', coversApproval: true },
      });
      get.mockResolvedValueOnce(
        ok({ sponsor: { sponsored: 'yes', payer: 'gasAccount' } }),
      );
      const malformed = await service.estimateFee(estimate);
      expect(malformed).toEqual({ feeFiatValue: '0' });
      expect(malformed).not.toHaveProperty('sponsor');
    });

    it('is parsed on borrow estimates', async () => {
      const { service, get } = createHarness();
      get.mockResolvedValueOnce(
        ok({
          feeFiatValue: '0.1',
          sponsor: { sponsored: false, payer: 'user', reason: ' member ' },
        }),
      );
      await expect(
        service.getBorrowEstimateFee({
          networkId: 'evm--1',
          provider: 'aave',
          marketAddress: '0xmarket',
          reserveAddress: '0xreserve',
          accountId: 'hd-1--0',
          action: 'supply',
          amount: '1',
        }),
      ).resolves.toEqual({
        feeFiatValue: '0.1',
        feePayerAddress: '0xowner',
        sponsor: { sponsored: false, payer: 'user', reason: 'member' },
      });
    });
  });

  describe('getSponsorEligibility', () => {
    const query = {
      networkId: 'evm--1',
      accountAddress: '0xowner',
      provider: 'morpho',
      symbol: 'USDC',
      vault: '0xvault',
      action: 'deposit' as const,
    };
    const answer = (expiresAt: number) =>
      ok({
        sponsored: true,
        payer: 'gasAccount',
        coversApproval: true,
        expiresAt,
        policyId: 'policy-1',
      });

    it('asks nothing while the remote switch is off', async () => {
      const { service, get } = createHarness();
      await expect(
        service.getSponsorEligibility(query),
      ).resolves.toBeUndefined();
      expect(get).not.toHaveBeenCalled();
    });

    it('sends only its parameters and reuses an answer at most five minutes', async () => {
      const { service, get } = createHarness({ sponsorEligibility: true });
      get.mockResolvedValue(answer(START + 3_600_000));
      await expect(service.getSponsorEligibility(query)).resolves.toEqual({
        sponsored: true,
        payer: 'gasAccount',
        coversApproval: true,
        expiresAt: START + 3_600_000,
        policyId: 'policy-1',
      });
      expect(get).toHaveBeenCalledWith('/earn/v1/sponsor/eligibility', {
        params: query,
      });
      now += 299_000;
      await service.getSponsorEligibility(query);
      expect(get).toHaveBeenCalledTimes(1);
      now += 2000;
      await service.getSponsorEligibility(query);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('reuses an answer only until it expires', async () => {
      const { service, get } = createHarness({ sponsorEligibility: true });
      get.mockResolvedValue(answer(START + 30_000));
      await service.getSponsorEligibility(query);
      now += 31_000;
      await service.getSponsorEligibility(query);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('reads an expired answer as none and asks again after a minute', async () => {
      const { service, get } = createHarness({ sponsorEligibility: true });
      get.mockResolvedValue(answer(START - 1));
      await expect(
        service.getSponsorEligibility(query),
      ).resolves.toBeUndefined();
      now += 59_000;
      await service.getSponsorEligibility(query);
      expect(get).toHaveBeenCalledTimes(1);
      now += 2000;
      await service.getSponsorEligibility(query);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('stays off for the session once the endpoint answers 404', async () => {
      const { service, get } = createHarness({ sponsorEligibility: true });
      get.mockRejectedValueOnce(httpError(404));
      await expect(
        service.getSponsorEligibility(query),
      ).resolves.toBeUndefined();
      now += 3_600_000;
      await expect(
        service.getSponsorEligibility({ ...query, action: 'withdraw' }),
      ).resolves.toBeUndefined();
      expect(get).toHaveBeenCalledTimes(1);
    });

    it('asks again a minute after a request the server turns down', async () => {
      const { service, get } = createHarness({ sponsorEligibility: true });
      get.mockRejectedValueOnce(httpError(400));
      await expect(
        service.getSponsorEligibility(query),
      ).resolves.toBeUndefined();
      now += 61_000;
      get.mockResolvedValueOnce(answer(START + 3_600_000));
      await expect(service.getSponsorEligibility(query)).resolves.toEqual(
        expect.objectContaining({ sponsored: true }),
      );
      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  describe('getWithdrawWays', () => {
    const query = { ...position, accountAddress: '0xowner' };
    const ways = [
      {
        withdrawType: 'queued',
        waitSeconds: 604_800,
        feeRate: '0',
        debug: 1,
      },
      {
        withdrawType: 'instant',
        feeRate: '0.005',
        availableLiquidity: '1200.5',
        disabled: true,
        reason: ' Not enough liquidity ',
        waitSeconds: null,
      },
    ];

    it('asks nothing while the remote switch is off', async () => {
      const { service, get } = createHarness();
      await expect(service.getWithdrawWays(query)).resolves.toBeUndefined();
      expect(get).not.toHaveBeenCalled();
    });

    it('reads every way, and holds them for a minute', async () => {
      const { service, get } = createHarness({ withdrawWaysPreview: true });
      get.mockResolvedValue(ok({ ways }));
      await expect(service.getWithdrawWays(query)).resolves.toEqual([
        { withdrawType: 'queued', waitSeconds: 604_800, feeRate: '0' },
        {
          withdrawType: 'instant',
          feeRate: '0.005',
          availableLiquidity: '1200.5',
          disabled: true,
          reason: 'Not enough liquidity',
        },
      ]);
      expect(get).toHaveBeenCalledWith('/earn/v1/withdraw/ways', {
        params: query,
      });
      now += 59_000;
      await service.getWithdrawWays(query);
      expect(get).toHaveBeenCalledTimes(1);
    });

    it('asks again a minute after a request the server turns down', async () => {
      const { service, get } = createHarness({ withdrawWaysPreview: true });
      get.mockRejectedValueOnce(serverError('INVALID_REQUEST'));
      await expect(service.getWithdrawWays(query)).resolves.toBeUndefined();
      now += 61_000;
      get.mockResolvedValueOnce(ok({ ways: [ways[0]] }));
      await expect(service.getWithdrawWays(query)).resolves.toHaveLength(1);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['no ways', []],
      ['a fee rate over 1', [{ ...ways[0], feeRate: '1.5' }]],
      ['a cancel way', [{ withdrawType: 'cancel' }]],
      ['a way twice', [ways[0], ways[0]]],
      ['a negative wait', [{ ...ways[0], waitSeconds: -1 }]],
      ['an infinite liquidity', [{ ...ways[1], availableLiquidity: '1e999' }]],
    ])('reads an answer with %s as none', async (_, list) => {
      const { service, get } = createHarness({ withdrawWaysPreview: true });
      get.mockResolvedValue(ok({ ways: list }));
      await expect(service.getWithdrawWays(query)).resolves.toBeUndefined();
    });

    it.each([
      [
        'a malformed way',
        [ways[0], { ...ways[1], feeRate: '1.5' }],
        ['queued'],
      ],
      ['a cancel way', [{ withdrawType: 'cancel' }, ways[1]], ['instant']],
      ['a type sent twice', [ways[0], ways[1], ways[0]], ['instant']],
      ['an entry that is not a way', ['queued', ways[0]], ['queued']],
    ])('drops %s and keeps the rest', async (_, list, types) => {
      const { service, get } = createHarness({ withdrawWaysPreview: true });
      get.mockResolvedValue(ok({ ways: list }));
      const read = await service.getWithdrawWays(query);
      expect(read?.map((way) => way.withdrawType)).toEqual(types);
    });

    it('reads a fee rate and liquidity in scientific notation', async () => {
      const { service, get } = createHarness({ withdrawWaysPreview: true });
      get.mockResolvedValue(
        ok({
          ways: [{ ...ways[1], feeRate: '5e-3', availableLiquidity: '1e-8' }],
        }),
      );
      await expect(service.getWithdrawWays(query)).resolves.toEqual([
        expect.objectContaining({
          feeRate: '5e-3',
          availableLiquidity: '1e-8',
        }),
      ]);
    });
  });

  describe('getApyHistoryForRange', () => {
    const items = [{ apy: '4.2', timestamp: START }];

    it('reads the full series while the remote switch is off', async () => {
      const { service, get } = createHarness();
      get.mockResolvedValue(ok(items));
      await expect(
        service.getApyHistoryForRange({
          ...position,
          provider: 'Morpho',
          range: '1w',
        }),
      ).resolves.toEqual({ items });
      expect(get).toHaveBeenCalledWith('/earn/v1/apy/history', {
        params: position,
      });
    });

    it('asks for the range and reads where a shorter history starts', async () => {
      const { service, get } = createHarness({ apyHistoryRange: true });
      get.mockResolvedValueOnce(ok(items, { from: START - 86_400_000 }));
      await expect(
        service.getApyHistoryForRange({ ...position, range: '1y' }),
      ).resolves.toEqual({ items, range: '1y', from: START - 86_400_000 });
      expect(get).toHaveBeenCalledWith('/earn/v1/apy/history', {
        params: { ...position, range: '1y' },
      });
      get.mockResolvedValueOnce(ok(items, { from: 1_765_000_000 }));
      await expect(
        service.getApyHistoryForRange({ ...position, range: '1w' }),
      ).resolves.toEqual({ items, range: '1w' });
    });

    it.each([
      ['an HTTP 400', () => httpError(400)],
      ['INVALID_REQUEST', () => serverError('INVALID_REQUEST')],
    ])(
      'falls back to the full series only for a range turned down with %s',
      async (_, error) => {
        const { service, get } = createHarness({ apyHistoryRange: true });
        get.mockRejectedValueOnce(error());
        get.mockResolvedValue(ok(items));
        await expect(
          service.getApyHistoryForRange({ ...position, range: '1h' }),
        ).resolves.toEqual({ items });
        await expect(
          service.getApyHistoryForRange({ ...position, range: '1d' }),
        ).resolves.toEqual({ items, range: '1d' });
        expect(get.mock.calls.map(([, config]) => config)).toEqual([
          { params: { ...position, range: '1h' } },
          { params: position },
          { params: { ...position, range: '1d' } },
        ]);
      },
    );

    it('falls back to the full series for the session once ranges are not served', async () => {
      const { service, get } = createHarness({ apyHistoryRange: true });
      get.mockRejectedValueOnce(httpError(404));
      get.mockResolvedValue(ok(items));
      await expect(
        service.getApyHistoryForRange({ ...position, range: '1h' }),
      ).resolves.toEqual({ items });
      await service.getApyHistoryForRange({ ...position, range: '1d' });
      expect(get.mock.calls.map(([, config]) => config)).toEqual([
        { params: { ...position, range: '1h' } },
        { params: position },
        { params: position },
      ]);
    });

    it('fails as the plain series does on any other error', async () => {
      const { service, get } = createHarness({ apyHistoryRange: true });
      get.mockRejectedValueOnce(
        new OneKeyServerApiError({
          autoToast: false,
          message: 'Server error',
          code: 500,
          httpStatusCode: 500,
        }),
      );
      await expect(
        service.getApyHistoryForRange({ ...position, range: '1h' }),
      ).rejects.toThrow('Server error');
    });
  });

  describe("borrow markets' loan pairs", () => {
    const market = (marketAddress: string, loanPairs?: unknown) => ({
      provider: 'aave',
      networkId: 'evm--1',
      marketAddress,
      name: 'Aave',
      logoURI: '',
      network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
      ...(loanPairs === undefined ? {} : { loanPairs }),
    });
    const pair = {
      collateralReserveAddress: '0xweth',
      borrowReserveAddress: '0xusdc',
      netApy: '-1.25',
      maxLtv: '0.805',
    };

    it('drops a malformed pair, and leaves them out when none is valid', async () => {
      const { service, get } = createHarness();
      get.mockResolvedValue(
        ok({
          markets: [
            market('0xa', [pair]),
            market('0xb', [pair, { ...pair, maxLtv: '1.2' }]),
            market('0xc', 'pairs'),
            market('0xd', []),
            market('0xe'),
            // Aave's ETH: a network's own coin is the empty reserve address
            market('0xf', [{ ...pair, collateralReserveAddress: '' }]),
            market('0x10', [{ ...pair, borrowReserveAddress: null }]),
            market('0x11', [
              { ...pair, netApy: '-1.25e-2', maxLtv: '8.05e-1' },
            ]),
          ],
        }),
      );
      const markets = await service.getBorrowMarketsStrict();
      expect(markets.map((item) => item.loanPairs)).toEqual([
        [pair],
        [pair],
        undefined,
        [],
        undefined,
        [{ ...pair, collateralReserveAddress: '' }],
        undefined,
        [{ ...pair, netApy: '-1.25e-2', maxLtv: '8.05e-1' }],
      ]);
      expect(markets[6]).not.toHaveProperty('loanPairs');
      expect((await service.getBorrowMarkets())[6]).not.toHaveProperty(
        'loanPairs',
      );
    });
  });

  describe("the vault page's name and facts", () => {
    const fact = (key: string, value: unknown) => ({
      key,
      title: { text: 'Withdraw' },
      value,
    });

    function readDetail(detail: Record<string, unknown>) {
      const { service } = createHarness();
      jest
        .spyOn(service, 'getProtocolDetails')
        .mockResolvedValue(detail as unknown as IStakeProtocolDetails);
      return service.getProtocolDetailsV2({
        networkId: 'evm--1',
        symbol: 'USDC',
        provider: 'spark',
      });
    }

    it('keeps a name and well-formed facts', async () => {
      const facts = [fact('withdraw', { text: 'Anytime', color: '$text' })];
      const detail = await readDetail({ vaultName: ' Spark USDC ', facts });
      expect(detail.vaultName).toBe('Spark USDC');
      expect(detail.facts).toEqual(facts);
    });

    it('leaves out a blank name and drops a malformed fact', async () => {
      const detail = await readDetail({
        vaultName: ' ',
        facts: [fact('withdraw', { text: 'Anytime' }), fact('backing', 'USDS')],
        intro: { title: { text: 'Spark' } },
      });
      expect(detail).toEqual({
        intro: { title: { text: 'Spark' } },
        facts: [fact('withdraw', { text: 'Anytime' })],
      });
    });

    it('leaves the facts out when none is well formed', async () => {
      const detail = await readDetail({
        facts: [
          fact('backing', 'USDS'),
          { key: '', title: { text: 'Backing' }, value: { text: 'USDS' } },
        ],
        intro: { title: { text: 'Spark' } },
      });
      expect(detail).toEqual({ intro: { title: { text: 'Spark' } } });
    });

    it('leaves a detail without them as it is', async () => {
      const raw = { intro: { title: { text: 'Spark' } } };
      await expect(readDetail(raw)).resolves.toBe(raw);
    });
  });
});
