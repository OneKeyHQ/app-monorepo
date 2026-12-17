import {
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAssetItem,
  KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  computeNativeMaxSweepAmount,
  computeRequiredEmergencyNativeGasAmount,
  sortChainMigrationItems,
} from './keylessMigrationHelpers';
import ServiceKeylessMigration from './ServiceKeylessMigration';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod: () => () => undefined,
  backgroundMethodForDev: () => () => undefined,
}));

const mockAtomState: { value: unknown } = { value: undefined };

jest.mock('../../states/jotai/atoms/keyless', () => ({
  INITIAL_KEYLESS_MIGRATION_PROGRESS: {
    phase: 'idle',
    scanScannedCount: 0,
    scanTotalCount: 0,
    totalCount: 0,
    completedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    skippedCount: 0,
    items: [],
  },
  keylessMigrationProgressAtom: {
    get: jest.fn(async () => mockAtomState.value),
    set: jest.fn(async (val: unknown) => {
      mockAtomState.value = val;
    }),
  },
}));

function makeAsset(
  overrides: Partial<IKeylessMigrationAssetItem>,
): IKeylessMigrationAssetItem {
  return {
    id: overrides.id ?? 'evm--1::hd-keyless-1--m/44/60/0/0/0::native',
    networkId: overrides.networkId ?? 'evm--1',
    networkName: overrides.networkName ?? 'Ethereum',
    sourceWalletId: overrides.sourceWalletId ?? 'hd-keyless-1',
    sourceAccountId:
      overrides.sourceAccountId ?? "hd-keyless-1--m/44'/60'/0'/0/0",
    sourceAccountName: overrides.sourceAccountName ?? 'Account #1',
    sourceAddress: overrides.sourceAddress ?? '0xSourceAddress',
    tokenAddress: overrides.tokenAddress ?? '',
    symbol: overrides.symbol ?? 'ETH',
    name: overrides.name ?? 'Ethereum',
    decimals: overrides.decimals ?? 18,
    balance: overrides.balance ?? '1',
    balanceParsed: overrides.balanceParsed ?? '1',
    fiatValue: overrides.fiatValue ?? '3000',
    isNative: overrides.isNative ?? true,
    isNativeMaxSweep: overrides.isNativeMaxSweep ?? true,
    status: overrides.status ?? EKeylessMigrationItemStatus.Ready,
    payer: overrides.payer ?? 'user',
    ...overrides,
  };
}

function createMockBackgroundApi(overrides?: Record<string, unknown>) {
  const buildUnsignedTx = jest.fn(
    async ({
      transfersInfo,
      prevNonce,
    }: {
      transfersInfo?: Array<{
        from?: string;
        to?: string;
        amount?: string;
        tokenInfo?: { address?: string };
      }>;
      prevNonce?: number;
    }) => ({
      encodedTx: {
        from: transfersInfo?.[0]?.from,
        to: transfersInfo?.[0]?.to,
        value: transfersInfo?.[0]?.amount,
        tokenAddress: transfersInfo?.[0]?.tokenInfo?.address,
        nonce: typeof prevNonce === 'number' ? prevNonce + 1 : 0,
      },
      nonce: typeof prevNonce === 'number' ? prevNonce + 1 : 0,
    }),
  );

  const estimateFee = jest.fn(async (_params?: Record<string, unknown>) => ({
    common: {
      baseFee: '0',
      feeDecimals: 9,
      feeSymbol: 'Gwei',
      nativeDecimals: 18,
      nativeSymbol: 'ETH',
    },
    gas: [
      {
        gasPrice: '20',
        gasLimit: '50000',
        gasLimitForDisplay: '50000',
      },
    ],
    payer: 'user',
  }));

  const signAndSendTransaction = jest.fn(
    async (_params?: Record<string, unknown>) => ({
      txid: '0xmocktxhash',
    }),
  );

  const promptPasswordVerifyByAccount = jest.fn(async () => ({
    password: 'secret-password',
    deviceParams: undefined,
  }));

  const fetchAccountTokens = jest.fn(async () => ({
    tokens: {
      data: [
        {
          isNative: true,
          address: '',
          symbol: 'ETH',
          decimals: 18,
        },
      ],
      map: {
        '': {
          balance: '0.5',
          balanceParsed: '0.5',
          fiatValue: '1500',
        },
      },
    },
  }));

  return {
    serviceAccount: {
      getWallet: jest.fn(async ({ walletId }: { walletId: string }) => ({
        id: walletId,
        name: walletId === 'hd-keyless-1' ? 'My Keyless' : 'My HD Wallet',
      })),
      getIndexedAccountsOfWallet: jest.fn(async () => ({
        accounts: [{ id: 'hd-2--0', name: 'Account #1' }],
      })),
      getNetworkAccount: jest.fn(
        async ({ networkId }: { networkId: string }) => ({
          id: `hd-2--${networkId}`,
          address: `0xTarget_${networkId}`,
        }),
      ),
      getSingletonAccountsOfWallet: jest.fn(async () => ({ accounts: [] })),
    },
    serviceAllNetwork: {
      getAllNetworkAccountsWithEnabledNetworks: jest.fn(async () => ({
        accountsInfo: [],
      })),
    },
    serviceToken: {
      fetchAccountTokens,
    },
    servicePrime: {
      isLoggedIn: jest.fn(async () => true),
    },
    serviceGas: {
      estimateFee,
    },
    serviceSend: {
      buildUnsignedTx,
      signAndSendTransaction,
    },
    servicePassword: {
      promptPasswordVerifyByAccount,
    },
    ...overrides,
  };
}

describe('ServiceKeylessMigration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAtomState.value = undefined;
  });

  it('sorts [ETH, USDT, USDC] on the same chain as [USDT, USDC, ETH(Max)]', () => {
    const eth = makeAsset({
      id: 'eth',
      symbol: 'ETH',
      isNative: true,
      fiatValue: '3000',
    });
    const usdc = makeAsset({
      id: 'usdc',
      symbol: 'USDC',
      tokenAddress: '0xusdc',
      isNative: false,
      fiatValue: '200',
    });
    const usdt = makeAsset({
      id: 'usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      isNative: false,
      fiatValue: '500',
    });

    const sorted = sortChainMigrationItems([eth, usdc, usdt]);
    expect(sorted.map((i) => i.symbol)).toEqual(['USDT', 'USDC', 'ETH']);
    expect(sorted[0].isNativeMaxSweep).toBe(false);
    expect(sorted[1].isNativeMaxSweep).toBe(false);
    expect(sorted[2].isNativeMaxSweep).toBe(true);
  });

  it('enforces self-pay first when native gas is sufficient and never requests subsidy', async () => {
    const bgApi = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const eth = makeAsset({
      id: 'evm--1::acc1::native',
      symbol: 'ETH',
      balanceParsed: '0.5',
      fiatValue: '1500',
      isNative: true,
      isNativeMaxSweep: true,
    });

    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [eth, usdt],
      targetWalletId: 'hd-2',
    });

    expect(plan.requiresOneKeyIdLoginForSubsidy).toBe(false);
    expect(plan.chains[0].items.map((i) => i.symbol)).toEqual(['USDT', 'ETH']);
    expect(plan.chains[0].items[0].payer).toBe('user');
    expect(plan.chains[0].items[0].status).toBe(
      EKeylessMigrationItemStatus.Ready,
    );
    expect(
      bgApi.serviceGas.estimateFee.mock.calls.every(
        ([callArgs]) => callArgs?.gasAccountEnabled === false,
      ),
    ).toBe(true);
  });

  it('flags requiresOneKeyIdLoginForSubsidy when native gas is insufficient and user is logged out', async () => {
    const bgApi = createMockBackgroundApi({
      servicePrime: {
        isLoggedIn: jest.fn(async () => false),
      },
    });
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });

    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [usdt],
      targetWalletId: 'hd-2',
    });

    expect(plan.requiresOneKeyIdLoginForSubsidy).toBe(true);
    expect(plan.insufficientGasChainCount).toBe(1);
    expect(plan.chains[0].insufficientGas).toBe(true);
    expect(plan.chains[0].items[0].status).toBe(
      EKeylessMigrationItemStatus.InsufficientGas,
    );
    expect(
      Number(plan.chains[0].requiredEmergencyNativeGasAmount),
    ).toBeGreaterThan(0);
  });

  it('requests keylessMigration subsidy when logged in and native gas is insufficient, and falls back to emergency gas when denied', async () => {
    const bgApiApproved = createMockBackgroundApi();
    bgApiApproved.serviceGas.estimateFee.mockImplementation(
      async (params?: Record<string, unknown>) => {
        if (params?.gasAccountEnabled) {
          return {
            common: {
              baseFee: '0',
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
            },
            gas: [
              {
                gasPrice: '20',
                gasLimit: '50000',
                gasLimitForDisplay: '50000',
              },
            ],
            payer: 'gasAccount',
            gasAccountEligible: true,
            gasAccountQuote: {
              quoteId: 'quote-123',
              maxFee: '0.002',
              expiresAt: '2099-01-01T00:00:00Z',
            },
          } as never;
        }
        return {
          common: {
            baseFee: '0',
            feeDecimals: 9,
            feeSymbol: 'Gwei',
            nativeDecimals: 18,
            nativeSymbol: 'ETH',
          },
          gas: [
            {
              gasPrice: '20',
              gasLimit: '50000',
              gasLimitForDisplay: '50000',
            },
          ],
          payer: 'user',
        };
      },
    );

    const serviceApproved = new ServiceKeylessMigration({
      backgroundApi: bgApiApproved,
    });
    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '250',
      fiatValue: '250',
      isNative: false,
      isNativeMaxSweep: false,
    });

    const approvedPlan = await serviceApproved.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [usdt],
      targetWalletId: 'hd-2',
    });

    expect(bgApiApproved.serviceGas.estimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        gasAccountEnabled: true,
        scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
      }),
    );
    expect(approvedPlan.chains[0].usesSubsidy).toBe(true);
    expect(approvedPlan.chains[0].items[0].payer).toBe('gasAccount');
    expect(approvedPlan.chains[0].items[0].status).toBe(
      EKeylessMigrationItemStatus.Ready,
    );

    const bgApiDenied = createMockBackgroundApi();
    const serviceDenied = new ServiceKeylessMigration({
      backgroundApi: bgApiDenied,
    });
    const deniedPlan = await serviceDenied.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [usdt],
      targetWalletId: 'hd-2',
    });

    expect(deniedPlan.chains[0].insufficientGas).toBe(true);
    expect(deniedPlan.chains[0].items[0].status).toBe(
      EKeylessMigrationItemStatus.InsufficientGas,
    );
    expect(deniedPlan.chains[0].items[0].sourceAddress).toBe('0xSourceAddress');
    expect(
      Number(deniedPlan.chains[0].items[0].requiredEmergencyNativeGasAmount),
    ).toBeGreaterThan(0);
  });

  it('respects includeNativeGasSweep=false by retaining native ETH while transferring tokens', async () => {
    const bgApi = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const eth = makeAsset({
      id: 'evm--1::acc1::native',
      symbol: 'ETH',
      balanceParsed: '0.5',
      fiatValue: '1500',
      isNative: true,
      isNativeMaxSweep: true,
    });

    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [eth, usdt],
      targetWalletId: 'hd-2',
    });

    const progress = await service.executeMigrationPlan({
      planId: plan.planId,
      includeNativeGasSweep: false,
    });

    expect(progress.phase).toBe(EKeylessMigrationPhase.Completed);
    expect(
      bgApi.servicePassword.promptPasswordVerifyByAccount,
    ).toHaveBeenCalledTimes(1);
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
    const usdtRes = progress.items.find((i) => i.symbol === 'USDT');
    const ethRes = progress.items.find((i) => i.symbol === 'ETH');
    expect(usdtRes?.status).toBe(EKeylessMigrationItemStatus.Succeeded);
    expect(ethRes?.status).toBe(EKeylessMigrationItemStatus.Skipped);
  });

  it('auto-skips native ETH(Max) when a preceding token transfer fails on the same chain', async () => {
    const bgApi = createMockBackgroundApi();
    bgApi.serviceSend.signAndSendTransaction.mockRejectedValueOnce(
      new Error('RPC broadcast failed'),
    );
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const eth = makeAsset({
      id: 'evm--1::acc1::native',
      symbol: 'ETH',
      balanceParsed: '0.5',
      fiatValue: '1500',
      isNative: true,
      isNativeMaxSweep: true,
    });

    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [eth, usdt],
      targetWalletId: 'hd-2',
    });

    const progress = await service.executeMigrationPlan({
      planId: plan.planId,
      includeNativeGasSweep: true,
    });

    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
    const usdtRes = progress.items.find((i) => i.symbol === 'USDT');
    const ethRes = progress.items.find((i) => i.symbol === 'ETH');
    expect(usdtRes?.status).toBe(EKeylessMigrationItemStatus.Failed);
    expect(ethRes?.status).toBe(EKeylessMigrationItemStatus.Skipped);
  });

  it('recomputes native Max sweep from latest balance after preceding tokens succeed and prompts password once', async () => {
    const bgApi = createMockBackgroundApi();
    bgApi.serviceToken.fetchAccountTokens.mockResolvedValue({
      tokens: {
        data: [
          {
            isNative: true,
            address: '',
            symbol: 'ETH',
            decimals: 18,
          },
        ],
        map: {
          '': {
            balance: '0.49',
            balanceParsed: '0.49',
            fiatValue: '1470',
          },
        },
      },
    });

    const capturedCredentials: Array<{ password?: string }> = [];
    bgApi.serviceSend.signAndSendTransaction.mockImplementation(
      async (params?: Record<string, unknown>) => {
        const credentials = params?.prefetchedCredentials as
          | { password?: string }
          | undefined;
        if (credentials) {
          capturedCredentials.push(credentials);
        }
        return { txid: '0xtx' };
      },
    );

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: '0xusdt',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const eth = makeAsset({
      id: 'evm--1::acc1::native',
      symbol: 'ETH',
      balanceParsed: '0.5',
      fiatValue: '1500',
      isNative: true,
      isNativeMaxSweep: true,
    });

    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [eth, usdt],
      targetWalletId: 'hd-2',
    });

    const progress = await service.executeMigrationPlan({
      planId: plan.planId,
      includeNativeGasSweep: true,
    });

    expect(
      bgApi.servicePassword.promptPasswordVerifyByAccount,
    ).toHaveBeenCalledTimes(1);
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
    expect(
      progress.items.every(
        (i) => i.status === EKeylessMigrationItemStatus.Succeeded,
      ),
    ).toBe(true);

    const ethRes = progress.items.find((i) => i.symbol === 'ETH');
    expect(ethRes?.balanceParsed).toBe('0.489');
    // Verify in-memory password credential was scrubbed in `finally`.
    expect(capturedCredentials.length).toBe(2);
    expect(capturedCredentials[0]?.password).toBe('');
  });

  it('rejects Keyless, Watching, and Bot wallets as migration targets', async () => {
    const bgApi = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    await expect(
      service.resolveTargetRecipients({
        sourceAssets: [],
        targetWalletId: 'hd-keyless-2',
      }),
    ).rejects.toThrow(/Invalid target wallet/);

    await expect(
      service.resolveTargetRecipients({
        sourceAssets: [],
        targetWalletId: 'watching',
      }),
    ).rejects.toThrow(/Invalid target wallet/);

    await expect(
      service.resolveTargetRecipients({
        sourceAssets: [],
        targetWalletId: 'bot-1',
      }),
    ).rejects.toThrow(/Invalid target wallet/);
  });

  it('computes helper math accurately for emergency gas and native max sweep', () => {
    expect(
      computeRequiredEmergencyNativeGasAmount({
        estimatedTotalGasNative: '0.01',
        currentNativeBalance: '0.002',
        decimals: 6,
      }),
    ).toBe('0.0092');

    expect(
      computeNativeMaxSweepAmount({
        latestNativeBalance: '0.5',
        estimatedFeeNative: '0.0015',
        decimals: 6,
      }),
    ).toBe('0.4985');
  });
});
