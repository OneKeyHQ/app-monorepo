/*
yarn jest packages/kit-bg/src/services/ServiceGas.gasAccountAuth.test.ts

OK-64746: Gas Account requests must carry the OneKey ID login token so the
Wallet BFF can resolve the member identity. The token is read per request from
the current session (empty when logged out) and merged with the wallet-type
header every GA endpoint already sends.
*/
import type { IEncodedTx } from '@onekeyhq/core/src/types';

const mockGetClient: jest.Mock<Promise<unknown>, unknown[]> = jest.fn();
const mockGetOneKeyIdAuthHeaders: jest.Mock<
  Promise<Record<string, string>>,
  []
> = jest.fn();

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }

    getClient = (...args: unknown[]): Promise<unknown> =>
      mockGetClient(...args);

    getOneKeyIdAuthHeaders = (): Promise<Record<string, string>> =>
      mockGetOneKeyIdAuthHeaders();
  },
}));

jest.mock('../states/jotai/atoms/settings', () => ({
  settingsPersistAtom: { get: jest.fn() },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));

jest.mock('../vaults/impls/fil/utils', () => ({
  FIL_MIN_BASE_FEE: '100',
}));

// eslint-disable-next-line import/first
import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';
// eslint-disable-next-line import/first
import { settingsPersistAtom } from '../states/jotai/atoms/settings';
// eslint-disable-next-line import/first
import { vaultFactory } from '../vaults/factory';

// eslint-disable-next-line import/first
import ServiceGas from './ServiceGas';

const accountId = "hd-1--m/44'/60'/0'/0/0";
const networkId = 'evm--42161';
const walletTypeHeader = { 'X-OneKey-Wallet-Type': 'hd' };

function createService({ authToken }: { authToken?: string }) {
  const post = jest.fn(async () => ({
    data: {
      data: {
        isEIP1559: true,
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        result: [],
      },
    },
  }));
  mockGetClient.mockResolvedValue({ post });
  mockGetOneKeyIdAuthHeaders.mockResolvedValue(
    authToken ? { 'X-Onekey-Request-Token': authToken } : {},
  );
  const backgroundApi = {
    serviceAccountProfile: {
      _getWalletTypeHeader: jest.fn(async () => walletTypeHeader),
    },
  };
  const service = new ServiceGas({ backgroundApi });
  return { service, post, backgroundApi };
}

describe('ServiceGas gas account request auth headers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('merges the wallet-type header with the current OneKey ID token', async () => {
    const { service, backgroundApi } = createService({ authToken: 'token-a' });

    const headers = await service.getGasAccountRequestHeaders({ accountId });

    expect(headers).toEqual({
      'X-OneKey-Wallet-Type': 'hd',
      'X-Onekey-Request-Token': 'token-a',
    });
    expect(
      backgroundApi.serviceAccountProfile._getWalletTypeHeader,
    ).toHaveBeenCalledWith({ accountId });
  });

  it('sends only the wallet-type header when no OneKey ID session exists', async () => {
    const { service } = createService({});

    const headers = await service.getGasAccountRequestHeaders({ accountId });

    expect(headers).toEqual({ 'X-OneKey-Wallet-Type': 'hd' });
  });

  it('attaches the OneKey ID token to estimate-fee-batch', async () => {
    const { service, post } = createService({ authToken: 'token-a' });

    await service.batchEstimateFee({ accountId, networkId, encodedTxs: [] });

    expect(post).toHaveBeenCalledTimes(1);
    const [url, , config] = post.mock.calls[0] as unknown as [
      string,
      unknown,
      { headers: Record<string, string> },
    ];
    expect(url).toBe('/wallet/v1/account/estimate-fee-batch');
    expect(config.headers).toEqual({
      'X-OneKey-Wallet-Type': 'hd',
      'X-Onekey-Request-Token': 'token-a',
    });
  });
});

describe('ServiceGas estimateFee member-dimension passthrough', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps gasAccountSkipReason and the quote identity from the response', async () => {
    const { service } = createService({ authToken: 'token-a' });
    (settingsPersistAtom.get as unknown as jest.Mock).mockResolvedValue({});
    (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue({
      estimateFee: jest.fn(async () => ({
        data: {
          data: {
            isEIP1559: true,
            feeDecimals: 9,
            feeSymbol: 'Gwei',
            nativeDecimals: 18,
            nativeSymbol: 'ETH',
            payer: 'user',
            gasAccountEligible: false,
            gasAccountSkipReason: 'member_required',
            gasAccountQuote: {
              quoteId: 'quote-1',
              maxFee: '1',
              expiresAt: '2026-10-20T00:00:00Z',
              identity: { ownerType: 'member' },
            },
          },
        },
      })),
    });

    const result = await service.estimateFee({
      accountId,
      networkId,
      accountAddress: '0xaccount',
      encodedTx: {},
    });

    expect(result.gasAccountSkipReason).toBe('member_required');
    expect(result.gasAccountQuote?.identity?.ownerType).toBe('member');
  });
});

// MegaFuel sponsorship is retired and the client no longer restores the real
// gas price of a zeroed estimate, so such a response must fail before any
// review page or signer can use it.
describe('ServiceGas rejects a retired MegaFuel estimate', () => {
  const feeBase = {
    isEIP1559: false,
    feeDecimals: 9,
    feeSymbol: 'Gwei',
    nativeDecimals: 18,
    nativeSymbol: 'BNB',
  };
  const zeroedGas = [
    { gasPrice: '0', gasLimit: '51774', originalGasPrice: '0.05' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (settingsPersistAtom.get as unknown as jest.Mock).mockResolvedValue({});
  });

  const estimateWith = (data: Record<string, unknown>) => {
    const { service } = createService({});
    (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue({
      estimateFee: jest.fn(async () => ({
        data: { data: { ...feeBase, ...data } },
      })),
    });
    return service.estimateFee({
      accountId,
      networkId: 'evm--56',
      accountAddress: '0xaccount',
      encodedTx: {},
    });
  };

  it.each([
    ['the original price alone, without a payer', { gas: zeroedGas }],
    ['the MegaFuel payer', { gas: zeroedGas, payer: 'megafuel' }],
    [
      'the legacy eligibility block',
      { gas: zeroedGas, megafuelEligible: { sponsorable: true } },
    ],
  ])('throws on a single estimate carrying %s', async (_name, data) => {
    await expect(estimateWith(data)).rejects.toThrow(
      'Unsupported sponsored fee estimate',
    );
  });

  it('still returns an ordinary self-paid estimate', async () => {
    const result = await estimateWith({
      payer: 'user',
      gas: [{ gasPrice: '0.05', gasLimit: '51774' }],
    });

    expect(result.gas).toEqual([{ gasPrice: '0.05', gasLimit: '51774' }]);
    expect(result.payer).toBe('user');
  });

  it('throws when any leg of a batch estimate is a retired response', async () => {
    const { service, post } = createService({});
    post.mockResolvedValueOnce({
      data: {
        data: {
          ...feeBase,
          result: [
            { gas: [{ gasPrice: '0.05', gasLimit: '51774' }], gasEIP1559: [] },
            { gas: zeroedGas, gasEIP1559: [] },
          ],
        },
      },
    } as never);

    await expect(
      service.batchEstimateFee({
        accountId,
        networkId: 'evm--56',
        encodedTxs: [{}, {}] as unknown as IEncodedTx[],
      }),
    ).rejects.toThrow('Unsupported sponsored fee estimate');
  });
});

describe('ServiceGas batchEstimateFee Gas Account sequence request (OK-68612)', () => {
  const accountAddress = '0xaccount';
  const approveTx = { from: accountAddress, to: '0xtoken', nonce: '0x14b' };
  const swapTx = { from: accountAddress, to: '0xrouter', nonce: 332 };
  const sequenceParams = {
    accountId,
    networkId,
    encodedTxs: [approveTx, swapTx] as unknown as IEncodedTx[],
    accountAddress,
    gasAccountEnabled: true,
    lockedUserNonce: 331,
    scenario: 'swap' as const,
  };
  const requestBody = (post: jest.Mock) =>
    (post.mock.calls[0] as unknown as [string, Record<string, unknown>])[1];

  beforeEach(() => {
    jest.clearAllMocks();
    (settingsPersistAtom.get as unknown as jest.Mock).mockResolvedValue({});
    jest
      .spyOn(devSettingsPersistAtom, 'get')
      .mockResolvedValue({ enabled: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { enabled: false },
    { enabled: true, settings: { disableSwapGasAccountApproveSequence: true } },
  ])(
    'ignores a stale sponsorship request with background settings %j',
    async (settings) => {
      const { service, post } = createService({});
      mockGetOneKeyIdAuthHeaders.mockImplementationOnce(async () => {
        jest.mocked(devSettingsPersistAtom.get).mockResolvedValue(settings);
        return {};
      });
      await service.batchEstimateFee(sequenceParams);
      expect(requestBody(post)).toEqual({
        networkId,
        encodedTxList: [approveTx, swapTx],
      });
    },
  );

  it('sends the four Gas Account fields and integer leg nonces', async () => {
    const { service, post } = createService({ authToken: 'token-a' });

    await service.batchEstimateFee(sequenceParams);

    expect(requestBody(post)).toEqual({
      networkId,
      accountAddress,
      gasAccountEnabled: true,
      lockedUserNonce: 331,
      scenario: 'swap',
      encodedTxList: [{ ...approveTx, nonce: 331 }, swapTx],
    });
  });

  it('keeps the plain request body when sponsorship is not requested', async () => {
    const { service, post } = createService({ authToken: 'token-a' });

    await service.batchEstimateFee({
      ...sequenceParams,
      gasAccountEnabled: false,
    });

    expect(requestBody(post)).toEqual({
      networkId,
      encodedTxList: [approveTx, swapTx],
    });
    expect(settingsPersistAtom.get).not.toHaveBeenCalled();
  });

  it('sends no Gas Account field when one of the four is missing', async () => {
    const { service, post } = createService({ authToken: 'token-a' });

    await service.batchEstimateFee({
      ...sequenceParams,
      lockedUserNonce: undefined,
    });

    expect(requestBody(post)).toEqual({
      networkId,
      encodedTxList: [approveTx, swapTx],
    });
  });

  it('honors the global "use Gas Account by default" opt-out', async () => {
    const { service, post } = createService({ authToken: 'token-a' });
    (settingsPersistAtom.get as unknown as jest.Mock).mockResolvedValue({
      useGasAccountByDefault: false,
    });

    await service.batchEstimateFee(sequenceParams);

    expect(requestBody(post)).toEqual({
      networkId,
      encodedTxList: [approveTx, swapTx],
    });
  });

  it('returns the sequence quote of the first leg and the payer of each leg', async () => {
    const { service, post } = createService({ authToken: 'token-a' });
    const quote = {
      quoteId: 'quote-1',
      maxFee: '21593264648000',
      expiresAt: '2026-12-09T00:00:00Z',
      sequenceId: 'sequence-1',
      sequenceLegCount: 2,
    };
    post.mockResolvedValueOnce({
      data: {
        data: {
          isEIP1559: true,
          feeDecimals: 9,
          feeSymbol: 'Gwei',
          nativeDecimals: 18,
          nativeSymbol: 'ETH',
          result: [
            {
              gas: [],
              gasEIP1559: [],
              payer: 'gasAccount',
              gasAccountEligible: true,
              gasAccountQuote: quote,
            },
            { gas: [], gasEIP1559: [], payer: 'user' },
          ],
        },
      },
    } as never);

    const { txFees } = await service.batchEstimateFee(sequenceParams);

    expect(txFees[0].payer).toBe('gasAccount');
    expect(txFees[0].gasAccountQuote).toEqual(quote);
    expect(txFees[1].payer).toBe('user');
    expect(txFees[1].gasAccountQuote).toBeUndefined();
  });
});

describe('ServiceGas batchEstimateFee on TRON', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (settingsPersistAtom.get as unknown as jest.Mock).mockResolvedValue({});
  });

  it('hands back the summary of the whole batch', async () => {
    const { service, post } = createService({});
    const summary = {
      requiredEnergy: 67_528,
      requiredBandwidth: 690,
      originalFee: 7_442_800,
      energyDeficit: 67_528,
      bandwidthDeficit: 345,
      baseFeeAfterRental: '0',
      rentalPaymentResourcesIncluded: false,
      createOrderParams: { pledgeNum: 67_528 },
    };
    post.mockResolvedValueOnce({
      data: {
        data: {
          isEIP1559: false,
          feeDecimals: 6,
          feeSymbol: 'TRX',
          nativeDecimals: 6,
          nativeSymbol: 'TRX',
          baseFee: '7.0978',
          feeTron: [summary],
          result: [{ baseFee: '3.3764' }, { baseFee: '3.7214' }],
        },
      },
    } as never);
    const encodedTxs = [
      { txID: 'a' },
      { txID: 'b' },
    ] as unknown as IEncodedTx[];

    const result = await service.batchEstimateFee({
      accountId,
      networkId: 'tron--0x2b6653dc',
      encodedTxs,
    });

    // The plain batch request: no Gas Account field goes out for TRON.
    expect(post.mock.calls[0]).toEqual([
      '/wallet/v1/account/estimate-fee-batch',
      { networkId: 'tron--0x2b6653dc', encodedTxList: encodedTxs },
      expect.anything(),
    ]);
    expect(result.common.baseFee).toBe('7.0978');
    expect(result.feeTron).toEqual([summary]);
    expect(result.txFees).toHaveLength(2);
  });

  it('carries no batch summary for a network that has none', async () => {
    const { service } = createService({});
    const result = await service.batchEstimateFee({
      accountId,
      networkId,
      encodedTxs: [],
    });
    expect(result.feeTron).toBeUndefined();
  });
});
