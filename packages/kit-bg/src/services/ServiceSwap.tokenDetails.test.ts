import axios from 'axios';

import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { ESwapDirectionType } from '@onekeyhq/shared/types/swap/types';

import ServiceSwap from './ServiceSwap';

describe('ServiceSwap token detail errors', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  beforeEach(() => {
    jest.spyOn(travelModeManager, 'isActive').mockResolvedValue(false);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  it.each([false, true])(
    'retains request errors only when requested (%s)',
    async (throwOnError) => {
      const service = new ServiceSwap({ backgroundApi: {} });
      const error = {
        className: 'OneKeyServerApiError',
        message: 'Token detail unavailable',
      };
      jest.spyOn(service, 'getClient').mockRejectedValueOnce(error);
      const operation = service.fetchSwapTokenDetails({
        networkId: 'evm--1',
        contractAddress: '0xtoken',
        throwOnError,
      });
      if (throwOnError) {
        await expect(operation).rejects.toBe(error);
      } else {
        await expect(operation).resolves.toEqual([]);
      }
    },
  );
  it.each([
    [
      'sol--101',
      'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      false,
      undefined,
    ],
    [
      'sol--101',
      'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      true,
      undefined,
    ],
    [
      'ton--mainnet',
      'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
      false,
      undefined,
    ],
    [
      'ton--mainnet',
      'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs',
      true,
      undefined,
    ],
    ['evm--56', '0xabcdef', false, undefined],
    ['evm--56', '0xabcdef', true, undefined],
    ['evm--56', '0xabcdef', true, '1'],
  ] as const)(
    'rechecks Wallet amount metadata (%s, %s, account %s, Swap multiplier %s)',
    async (networkId, contractAddress, withAccount, swapMultiplier) => {
      const accountAddress = 'account-address';
      const accountId = 'account-id';
      const info = {
        address: contractAddress,
        networkId,
        decimals: 8,
        balanceMultiplier: '1.001701196801074',
      };
      const fetchTokenInfoOnly = jest.fn().mockResolvedValue({ info });
      const fetchTokensDetails = jest.fn().mockResolvedValue([
        {
          info,
          balanceParsed: '10',
          balanceMultiplier: info.balanceMultiplier,
        },
      ]);
      const service = new ServiceSwap({
        backgroundApi: {
          serviceToken: { fetchTokenInfoOnly, fetchTokensDetails },
          serviceAccount: {
            getAccountAddressForApi: jest
              .fn()
              .mockResolvedValue(accountAddress),
            getAccountXpub: jest.fn().mockResolvedValue(undefined),
          },
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceSetting: {
            getEffectiveInscriptionProtection: jest
              .fn()
              .mockResolvedValue(false),
          },
        },
      });
      const client = axios.create();
      const swapToken = {
        networkId,
        contractAddress,
        decimals: 8,
        balanceParsed: '10.01701196801074',
        balanceMultiplier: swapMultiplier,
      };
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: [swapToken] } });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      await expect(
        service.fetchSwapTokenDetails({
          networkId,
          contractAddress,
          ...(withAccount ? { accountAddress, accountId } : {}),
          ...(networkId === 'evm--56'
            ? { requireFreshBalanceMultiplier: true }
            : { balanceMultiplier: '1' }),
          throwOnError: true,
        }),
      ).resolves.toEqual([
        {
          ...swapToken,
          balanceMultiplier: info.balanceMultiplier,
          balanceParsed: withAccount ? '10' : undefined,
        },
      ]);
      if (withAccount) {
        expect(fetchTokenInfoOnly).not.toHaveBeenCalled();
        expect(fetchTokensDetails).toHaveBeenCalledWith({
          accountId,
          networkId,
          contractList: [contractAddress],
          expectedAccountAddress: accountAddress,
          withFrozenBalance: true,
          withCheckInscription: false,
        });
      } else {
        expect(fetchTokenInfoOnly).toHaveBeenCalledWith({
          networkId,
          tokenAddress: contractAddress,
          forceRefresh: true,
        });
        expect(fetchTokensDetails).not.toHaveBeenCalled();
      }
      expect(get.mock.calls[0][1]?.params).not.toHaveProperty(
        'balanceMultiplier',
      );
      expect(get.mock.calls[0][1]?.params).not.toHaveProperty(
        'requireFreshBalanceMultiplier',
      );
    },
  );
  it.each([
    ['10', '1.6', false],
    [undefined, '1.6', false],
    ['10', '1', true],
    ['10', '0', true],
    ['10', undefined, true],
  ] as const)(
    'validates the Wallet raw balance and multiplier (balance %s, multiplier %s, fresh %s)',
    async (
      walletRawBalance,
      walletMultiplier,
      requireFreshBalanceMultiplier,
    ) => {
      const networkId = 'evm--56';
      const contractAddress = '0xabcdef';
      const accountAddress = '0xaccount';
      const accountId = 'account';
      const fetchTokensDetails = jest.fn().mockResolvedValue([
        {
          info: { networkId, address: contractAddress, decimals: 18 },
          balanceParsed: walletRawBalance,
          balanceMultiplier: walletMultiplier,
        },
      ]);
      const service = new ServiceSwap({
        backgroundApi: {
          serviceToken: { fetchTokensDetails },
          serviceAccount: {
            getAccountAddressForApi: jest
              .fn()
              .mockResolvedValue(accountAddress),
            getAccountXpub: jest.fn().mockResolvedValue(undefined),
          },
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceSetting: {
            getEffectiveInscriptionProtection: jest
              .fn()
              .mockResolvedValue(false),
          },
        },
      });
      const client = axios.create();
      const swapToken = {
        networkId,
        contractAddress,
        decimals: 18,
        balanceParsed: '15',
      };
      const get = jest
        .spyOn(client, 'get')
        .mockResolvedValue({ data: { data: [swapToken] } });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const operation = service.fetchSwapTokenDetails({
        networkId,
        contractAddress,
        accountId,
        accountAddress,
        balanceMultiplier: '1.5',
        requireFreshBalanceMultiplier,
        throwOnError: true,
      });

      if (walletRawBalance === undefined) {
        await expect(operation).rejects.toThrow(
          'Scaled token balance is unavailable',
        );
      } else if (walletMultiplier === undefined || walletMultiplier === '0') {
        await expect(operation).rejects.toThrow(
          'Swap token balance multiplier is invalid',
        );
      } else {
        await expect(operation).resolves.toEqual([
          {
            ...swapToken,
            balanceParsed: '10',
            balanceMultiplier: walletMultiplier,
          },
        ]);
      }
      expect(fetchTokensDetails).toHaveBeenCalledWith({
        accountId,
        networkId,
        contractList: [contractAddress],
        expectedAccountAddress: accountAddress,
        withFrozenBalance: true,
        withCheckInscription: false,
      });
      expect(get.mock.calls[0][1]?.params).not.toHaveProperty(
        'balanceMultiplier',
      );
    },
  );

  describe('Wallet lookup timing', () => {
    const accountAddress = 'account-address';
    const accountId = 'account-id';
    const setup = (
      swapToken: {
        networkId: string;
        contractAddress: string;
        decimals: number;
      },
      extraParams: { skipWalletEnrichment?: boolean } = {},
    ) => {
      const fetchTokensDetails = jest.fn().mockResolvedValue([
        {
          info: {
            address: swapToken.contractAddress,
            networkId: swapToken.networkId,
            decimals: swapToken.decimals,
          },
          balanceParsed: '10',
          balanceMultiplier: '1.5',
        },
      ]);
      const service = new ServiceSwap({
        backgroundApi: {
          serviceToken: { fetchTokensDetails },
          serviceAccount: {
            getAccountAddressForApi: jest
              .fn()
              .mockResolvedValue(accountAddress),
            getAccountXpub: jest.fn().mockResolvedValue(undefined),
          },
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceSetting: {
            getEffectiveInscriptionProtection: jest
              .fn()
              .mockResolvedValue(false),
          },
        },
      });
      const client = axios.create();
      let answerSwap: (() => void) | undefined;
      let failSwap: ((error: Error) => void) | undefined;
      let swapRequested: (() => void) | undefined;
      const swapRequest = new Promise<void>((resolve) => {
        swapRequested = resolve;
      });
      jest.spyOn(client, 'get').mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            answerSwap = () => resolve({ data: { data: [swapToken] } });
            failSwap = reject;
            swapRequested?.();
          }),
      );
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const operation = service.fetchSwapTokenDetails({
        networkId: swapToken.networkId,
        contractAddress: swapToken.contractAddress,
        accountAddress,
        accountId,
        ...extraParams,
      });
      return {
        fetchTokensDetails,
        operation,
        swapRequest,
        answerSwap: () => answerSwap?.(),
        failSwap: (error: Error) => failSwap?.(error),
      };
    };
    const solToken = {
      networkId: 'sol--101',
      contractAddress: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
      decimals: 8,
    };

    it('asks Wallet for a Solana token before Swap has answered, and only once', async () => {
      const { fetchTokensDetails, operation, swapRequest, answerSwap } =
        setup(solToken);
      await swapRequest;
      expect(fetchTokensDetails).toHaveBeenCalledTimes(1);
      answerSwap();
      await expect(operation).resolves.toEqual([
        { ...solToken, balanceParsed: '10', balanceMultiplier: '1.5' },
      ]);
      expect(fetchTokensDetails).toHaveBeenCalledTimes(1);
    });

    it('does not ask Wallet about an EVM token that carries no multiplier', async () => {
      const evmToken = {
        networkId: 'evm--56',
        contractAddress: '0xabcdef',
        decimals: 18,
      };
      const { fetchTokensDetails, operation, swapRequest, answerSwap } =
        setup(evmToken);
      await swapRequest;
      answerSwap();
      await expect(operation).resolves.toEqual([evmToken]);
      expect(fetchTokensDetails).not.toHaveBeenCalled();
    });

    it('does not ask Wallet early when skipWalletEnrichment is true', async () => {
      const { fetchTokensDetails, operation, swapRequest, answerSwap } = setup(
        solToken,
        { skipWalletEnrichment: true },
      );
      await swapRequest;
      expect(fetchTokensDetails).not.toHaveBeenCalled();
      answerSwap();
      await expect(operation).resolves.toEqual([solToken]);
      expect(fetchTokensDetails).not.toHaveBeenCalled();
    });

    it('reports no detail when Swap fails after the Wallet lookup started', async () => {
      const { fetchTokensDetails, operation, swapRequest, failSwap } =
        setup(solToken);
      fetchTokensDetails.mockRejectedValue(new Error('Wallet unavailable'));
      await swapRequest;
      failSwap(new Error('Swap unavailable'));
      await expect(operation).resolves.toEqual([]);
    });

    it('skips the parallel Wallet lookup when a newer same-direction request canceled it during preparation', async () => {
      const fetchTokensDetails = jest.fn().mockResolvedValue([
        {
          info: {
            address: 'second-mint',
            networkId: 'sol--101',
            decimals: 8,
          },
          balanceParsed: '10',
          balanceMultiplier: '1.5',
        },
      ]);
      const service = new ServiceSwap({
        backgroundApi: {
          serviceToken: { fetchTokensDetails },
          serviceAccount: {
            getAccountAddressForApi: jest
              .fn()
              .mockResolvedValue(accountAddress),
            getAccountXpub: jest.fn().mockResolvedValue(undefined),
          },
          serviceAccountProfile: {
            _getWalletTypeHeader: jest.fn().mockResolvedValue({}),
          },
          serviceSetting: {
            getEffectiveInscriptionProtection: jest
              .fn()
              .mockResolvedValue(false),
          },
        },
      });
      const dispatchedContracts: string[] = [];
      const client = axios.create({
        adapter: async (config) => {
          if (config.signal?.aborted) {
            throw new axios.CanceledError('canceled');
          }
          const contract = String(
            (config.params as { contractAddress?: string })?.contractAddress ??
              '',
          );
          dispatchedContracts.push(contract);
          return {
            data: {
              data: [
                {
                  networkId: 'sol--101',
                  contractAddress: contract,
                  decimals: 8,
                },
              ],
            },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
          };
        },
      });
      jest.spyOn(service, 'getClient').mockResolvedValue(client);
      const load = (contractAddress: string) =>
        service.fetchSwapTokenDetails({
          networkId: 'sol--101',
          contractAddress,
          direction: ESwapDirectionType.FROM,
          accountId,
          accountAddress,
        });

      const [first, second] = await Promise.all([
        load('first-mint'),
        load('second-mint'),
      ]);
      expect(first).toEqual([]);
      expect(second).toEqual([
        {
          networkId: 'sol--101',
          contractAddress: 'second-mint',
          decimals: 8,
          balanceParsed: '10',
          balanceMultiplier: '1.5',
        },
      ]);
      expect(dispatchedContracts).toEqual(['second-mint']);
      expect(fetchTokensDetails).toHaveBeenCalledTimes(1);
      expect(fetchTokensDetails).toHaveBeenCalledWith(
        expect.objectContaining({ contractList: ['second-mint'] }),
      );
    });
  });
});
