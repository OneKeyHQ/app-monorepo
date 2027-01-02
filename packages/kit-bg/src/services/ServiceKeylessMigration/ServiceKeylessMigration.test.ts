import { Transaction } from '@mysten/sui/transactions';

import type { IEncodedTxBtc } from '@onekeyhq/core/src/chains/btc/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { buildKeylessMigrationLogError } from '@onekeyhq/shared/src/logger/scopes/wallet/scenes/keylessMigration';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EKeylessMigrationConfirmationError,
  EKeylessMigrationItemStatus,
  EKeylessMigrationPhase,
  type IKeylessMigrationAssetItem,
  KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
} from '@onekeyhq/shared/types/keylessMigration';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { EDBAccountType } from '../../dbs/local/consts';
import { keylessMigrationProgressAtom } from '../../states/jotai/atoms/keyless';
import AptosVault from '../../vaults/impls/aptos/Vault';
import EvmVault from '../../vaults/impls/evm/Vault';
import {
  BN,
  nearApiJs,
  serializeTransaction,
} from '../../vaults/impls/near/utils';
import suiSettings from '../../vaults/impls/sui/settings';
import TonVault from '../../vaults/impls/ton/Vault';

import {
  computeNativeMaxSweepAmount,
  computeRequiredEmergencyNativeGasAmount,
  estimateNativeFeeFromUnit,
  extractDefaultFeeInfoUnit,
  sortChainMigrationItems,
  summarizeProgressCounts,
} from './keylessMigrationHelpers';
import { MigrationBroadcastProtection } from './migrationBroadcastProtection';
import { markMigrationUncertain } from './migrationSendGuard';
import { waitForTokenReceipts } from './migrationSweepChecks';
import ServiceKeylessMigration from './ServiceKeylessMigration';

import type { IUpdateUnsignedTxParams } from '../../vaults/types';

// Loading the vault must not open IndexedDB in the test process.
jest.mock('../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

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

const mockSourceAddress = `0x${'Ab'.repeat(20)}`;
const mockTargetAddress = `0x${'Cd'.repeat(20)}`;
const mockTokenAddress = `0x${'A'.padStart(40, '0')}`;
const mockOtherTokenAddress = `0x${'B'.padStart(40, '0')}`;

function mockAddress(index: number) {
  return `0x${index.toString(16).padStart(40, '0')}`;
}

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
    sourceAddress: overrides.sourceAddress ?? mockSourceAddress,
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

function mockTxid(index: number) {
  return `0x${index.toString(16).padStart(64, '0')}`;
}

type IMockRpcRequest = {
  networkId: string;
  request:
    | {
        method:
          | 'eth_getTransactionReceipt'
          | 'eth_getBalance'
          | 'eth_blockNumber';
        params: string[];
      }
    | { method: 'eth_call'; params: [{ to: string; data: string }, string] };
};

type IMockRpcResult =
  | {
      transactionHash?: string;
      status?: string;
      blockNumber?: string;
      logs?: unknown[];
    }
  | string
  | null;

function mockTransferLog(address = mockTokenAddress) {
  return {
    address: address.toLowerCase(),
    topics: [
      '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
      `0x${mockSourceAddress.slice(2).toLowerCase().padStart(64, '0')}`,
      `0x${mockTargetAddress.slice(2).toLowerCase().padStart(64, '0')}`,
    ],
    data: mockTxid(1),
  };
}

function mockReceipt(transactionHash: string, status = '0x1') {
  return {
    transactionHash,
    status,
    blockNumber: '0x64',
    logs:
      status === '0x1'
        ? [mockTransferLog(), mockTransferLog(mockOtherTokenAddress)]
        : [],
  };
}

// The preset-network proxy can return promises inside its result array.
async function mockMigrationRpc({
  request,
}: IMockRpcRequest): Promise<Promise<IMockRpcResult>[]> {
  if (request.method === 'eth_getTransactionReceipt') {
    return [Promise.resolve(mockReceipt(request.params[0]))];
  }
  if (request.method === 'eth_blockNumber') {
    return [Promise.resolve('0x65')];
  }
  if (request.method === 'eth_call') {
    return [Promise.resolve(mockTxid(0))];
  }
  if (request.method === 'eth_getBalance') {
    return [Promise.resolve('0x6ccd46763f10000')]; // 0.49 ETH
  }
  throw new OneKeyLocalError('Unexpected migration RPC method');
}

function confirmedReceipts() {
  return {
    serviceDApp: { proxyRPCCall: jest.fn(mockMigrationRpc) },
    serviceHistory: {
      fetchTxDetails: jest.fn(
        async ({ networkId, txid }: { networkId: string; txid: string }) => ({
          data: {
            networkId,
            tx: txid,
            status: EOnChainHistoryTxStatus.Success,
          },
        }),
      ),
    },
  };
}

async function suiTransfer(budget = '1000000', price = '1000') {
  const tx = new Transaction();
  tx.setGasPrice(BigInt(price));
  tx.setGasBudget(BigInt(budget));
  return { encodedTx: { rawTx: await tx.toJSON(), sender: '0x1' } };
}

function decodedTonTransfer(amount: string) {
  return {
    actions: [
      {
        assetTransfer: {
          sends: [
            { isNative: false, amount: '100' },
            { isNative: true, amount },
          ],
        },
      },
    ],
  };
}

function createMockBackgroundApi(overrides?: Record<string, unknown>) {
  const buildUnsignedTx = jest.fn(
    async ({
      networkId,
      transfersInfo,
      prevNonce,
    }: {
      networkId?: string;
      transfersInfo?: Array<{
        from?: string;
        to?: string;
        amount?: string;
        tokenInfo?: { address?: string };
      }>;
      prevNonce?: number;
    }) => ({
      ...(networkId === 'sol--101'
        ? { solanaCreateTokenAccountRent: '0' }
        : undefined),
      encodedTx: {
        from: transfersInfo?.[0]?.from,
        to: transfersInfo?.[0]?.to,
        value: transfersInfo?.[0]?.amount,
        tokenAddress: transfersInfo?.[0]?.tokenInfo?.address,
        nonce: typeof prevNonce === 'number' ? prevNonce + 1 : undefined,
      },
      nonce: typeof prevNonce === 'number' ? prevNonce + 1 : undefined,
    }),
  );

  const estimateFee = jest.fn(async (params?: Record<string, unknown>) => {
    const aptos = params?.networkId === 'aptos--1';
    const solana = params?.networkId === 'sol--101';
    const gasLimit = aptos ? '1000' : '50000';
    return {
      common: {
        baseFee: '0',
        feeDecimals: aptos ? 8 : 9,
        feeSymbol: aptos ? 'APT' : 'Gwei',
        nativeDecimals: aptos ? 8 : 18,
        nativeSymbol: aptos ? 'APT' : 'ETH',
        ...(solana ? { nativeSymbol: 'SOL', nativeDecimals: 9 } : undefined),
      },
      ...(solana ? { feeSol: [{ computeUnitPrice: '2500' }] } : undefined),
      gas: solana
        ? []
        : [
            {
              gasPrice: aptos ? '0.000001' : '20',
              gasLimit,
              gasLimitForDisplay: gasLimit,
            },
          ],
      payer: 'user',
    };
  });

  let txIndex = 0;
  const signAndSendTransaction = jest.fn(
    async (_params?: Record<string, unknown>) => {
      txIndex += 1;
      return { txid: mockTxid(txIndex) };
    },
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
      getWallets: jest.fn(async () => ({
        wallets: [
          'hd-2',
          'hd-3',
          'hw-2',
          'hd-keyless-2',
          'watching',
          'bot-1',
        ].map((id) => ({ id })),
      })),
      getAccountAddressForApi: jest.fn(async () => mockSourceAddress),
      getWallet: jest.fn(async ({ walletId }: { walletId: string }) => ({
        id: walletId,
        name: walletId === 'hd-keyless-1' ? 'My Keyless' : 'My HD Wallet',
      })),
      getIndexedAccountsOfWallet: jest.fn(
        async ({ walletId }: { walletId: string }) => ({
          accounts: [{ id: `${walletId}--0`, name: 'Account #1' }],
        }),
      ),
      getNetworkAccount: jest.fn(
        async ({ networkId }: { networkId: string }) => ({
          id: `hd-2--${networkId}`,
          address: networkId.startsWith('evm--')
            ? mockTargetAddress
            : `0xTarget_${networkId}`,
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
    ...confirmedReceipts(),
    servicePrime: {
      isLoggedIn: jest.fn(async () => true),
    },
    serviceGas: {
      estimateFee,
      buildEstimateFeeParams: async () => ({
        estimateFeeParams: {
          estimateFeeParamsSol: {
            baseFee: '5000',
            computeUnitLimit: '200000',
            computeUnitPriceDecimals: 6,
            computeUnitPriceInTx: '2500',
          },
        },
      }),
    },
    serviceNetwork: {
      getVaultSettings: jest.fn(
        async ({ networkId }: { networkId: string }) => ({
          nonceRequired: networkId === 'aptos--1',
        }),
      ),
    },
    serviceSend: {
      buildUnsignedTx,
      updateUnsignedTx: jest.fn(
        async ({ unsignedTx, nonceInfo }: IUpdateUnsignedTxParams) => ({
          ...unsignedTx,
          ...(nonceInfo ? { nonce: nonceInfo.nonce } : undefined),
        }),
      ),
      getNextNonce: jest.fn(async () => 0),
      signAndSendTransaction,
      reconcileMigrationBroadcast: jest.fn(),
    },
    servicePassword: {
      promptPasswordVerifyByAccount,
    },
    ...overrides,
  };
}

function createBtcSweepFixture() {
  const btcNetworkId = 'btc--0';
  const btcApi = createMockBackgroundApi({
    serviceGas: {
      estimateFee: jest.fn(async () => ({
        common: {
          feeDecimals: 0,
          feeSymbol: 'sat',
          nativeDecimals: 8,
          nativeSymbol: 'BTC',
          nativeTokenPrice: 60_000,
        },
        feeUTXO: [{ feeRate: '10' }, { feeRate: '20' }],
        payer: 'user',
      })),
    },
  });
  btcApi.serviceToken.fetchAccountTokens.mockResolvedValue({
    tokens: {
      data: [{ isNative: true, address: '', symbol: 'BTC', decimals: 8 }],
      map: {
        '': { balance: '0.01', balanceParsed: '0.01', fiatValue: '600' },
      },
    },
  });
  const encodedTx: IEncodedTxBtc = {
    txSize: 141,
    fee: '2820',
    inputsForCoinSelect: [],
    outputsForCoinSelect: [],
    inputs: [
      {
        txid: 'utxo1',
        vout: 0,
        value: '1000000',
        address: 'source',
        path: '',
      },
    ],
    outputs: [{ address: '0xTarget_btc--0', value: '997180' }],
  };
  Object.assign(btcApi.serviceSend, {
    buildUnsignedTx: jest.fn(async () => ({
      txSize: encodedTx.txSize,
      encodedTx,
    })),
  });
  const btcAsset = makeAsset({
    id: 'BTC',
    networkId: btcNetworkId,
    symbol: 'BTC',
    decimals: 8,
    balanceParsed: '0.01',
    fiatValue: '600',
  });
  return { btcApi, btcAsset, btcNetworkId, encodedTx };
}

// Drive the same two explicit actions as a user. The service never dispatches
// a native sweep from the token run or from the token retry command.
type ITestBatch = {
  planId: string;
  selectedItemIds?: string[];
  signOnly?: boolean;
  includeNativeGasSweep: boolean;
};

async function approveNative(
  service: ServiceKeylessMigration,
  params: ITestBatch,
  selectedItemIds: string[],
) {
  const { planId } = params;
  const signOnly = params.signOnly !== false;
  // Execution scenarios model a successful review followed by a fresh,
  // potentially different receipt at signing. Review tests call the service directly.
  const { serviceDApp, serviceHistory } = service.backgroundApi;
  Object.assign(service.backgroundApi, confirmedReceipts());
  const review = await service
    .prepareMigrationNativeReview({ planId, signOnly, selectedItemIds })
    .finally(() => {
      Object.assign(service.backgroundApi, { serviceDApp, serviceHistory });
    });
  expect(review.send.map((row) => row.id)).toEqual(selectedItemIds);
  return service.executeMigrationPlan({
    planId,
    signOnly,
    selectedItemIds,
    includeNativeGasSweep: true,
    nativeConfirmation: { reviewId: review.id, checks: review.required },
  });
}

async function approveSelection(
  service: ServiceKeylessMigration,
  params: ITestBatch,
) {
  const plan = await service.getMigrationPlan(params);
  if (!plan) throw new OneKeyLocalError('missing plan');
  const previous = await service.getMigrationProgress();
  if (
    previous?.planId === params.planId &&
    previous.phase === EKeylessMigrationPhase.Paused
  ) {
    return service.executeMigrationPlan({
      ...params,
      includeNativeGasSweep: !!previous.includeNativeGasSweep,
      selectedItemIds: previous.runItemIds,
    });
  }
  const selected = plan.items.filter(
    (item) =>
      item.status === EKeylessMigrationItemStatus.Ready &&
      (!params.selectedItemIds || params.selectedItemIds.includes(item.id)),
  );
  const hasTokens = selected.some((item) => !item.isNative);
  let result;
  if (hasTokens) {
    const ids = selected.map((row) => row.id);
    result = await service.executeMigrationPlan({
      ...params,
      includeNativeGasSweep: false,
      selectedItemIds: ids,
      approvedRiskIds: ids,
    });
    if (
      result.phase !== EKeylessMigrationPhase.Completed ||
      !params.includeNativeGasSweep
    )
      return result;
  }
  const failures =
    result?.items.filter(
      (row) => row.status === EKeylessMigrationItemStatus.Failed,
    ) ?? [];
  const coins = selected.filter(
    (row) =>
      row.isNative &&
      !failures.some(
        (failed) =>
          failed.sourceAddress === row.sourceAddress &&
          failed.networkId === row.networkId,
      ),
  );
  if (coins.length && params.includeNativeGasSweep)
    return approveNative(
      service,
      params,
      coins.map((row) => row.id),
    );
  if (!result) throw new OneKeyLocalError('nothing to approve');
  return result;
}

async function retryTokens(
  service: ServiceKeylessMigration,
  params: ITestBatch,
) {
  const previous = await service.getMigrationProgress();
  const ids = previous.items
    .filter(
      (row) =>
        !row.isNative && row.status === EKeylessMigrationItemStatus.Failed,
    )
    .map((row) => row.id);
  return service.retryFailedItems({
    planId: params.planId,
    signOnly: previous.signOnly,
    includeNativeGasSweep: false,
    selectedItemIds: ids,
    approvedRiskIds: ids,
  });
}

describe('ServiceKeylessMigration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
    mockAtomState.value = undefined;
  });

  afterEach(() => {
    jest.restoreAllMocks();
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

  it('asks for sponsorship on tokens and native assets with the current EVM nonce unless the user opts out', async () => {
    const estimateFee = jest.fn(
      async ({ gasAccountEnabled }: { gasAccountEnabled?: boolean }) => ({
        common: {
          baseFee: '10',
          feeDecimals: 9,
          feeSymbol: 'Gwei',
          nativeDecimals: 18,
          nativeSymbol: 'ETH',
          nativeTokenPrice: 3000,
        },
        gas: [
          { gasPrice: '10', gasLimit: '21000' },
          { gasPrice: '20', gasLimit: '21000' },
          { gasPrice: '30', gasLimit: '21000' },
        ],
        payer: gasAccountEnabled ? 'gasAccount' : 'user',
        gasAccountQuote: gasAccountEnabled
          ? {
              quoteId: 'quote-priority-1',
              maxFee: '0.002',
              expiresAt: Date.now() + 60_000,
            }
          : undefined,
      }),
    );
    const bgApi = createMockBackgroundApi({
      serviceGas: { estimateFee },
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

    expect(plan.isFeeEstimated).toBe(true);
    expect(plan.requiresOneKeyIdLoginForSubsidy).toBe(false);
    expect(plan.chains[0].usesSubsidy).toBe(true);
    expect(plan.chains[0].items.map((i) => i.symbol)).toEqual(['USDT', 'ETH']);
    expect(plan.chains[0].items.map((item) => item.payer)).toEqual([
      'gasAccount',
      'gasAccount',
    ]);
    expect(bgApi.serviceSend.getNextNonce).toHaveBeenCalledTimes(1);
    expect(estimateFee).toHaveBeenCalledTimes(2);
    for (const [request] of estimateFee.mock.calls) {
      expect(request).toMatchObject({
        gasAccountEnabled: true,
        lockedUserNonce: 0,
        scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
      });
    }

    // When skipSubsidy=true, all items skip subsidy and estimate with gasAccountEnabled: false.
    estimateFee.mockClear();
    const selfPayPlan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [eth, usdt],
      targetWalletId: 'hd-2',
      skipSubsidy: true,
    });
    expect(selfPayPlan.skipSubsidy).toBe(true);
    expect(selfPayPlan.chains[0].usesSubsidy).toBe(false);
    expect(selfPayPlan.chains[0].items[0].payer).toBe('user');
    expect(
      estimateFee.mock.calls.every(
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
    expect(deniedPlan.chains[0].items[0].sourceAddress).toBe(mockSourceAddress);
    expect(
      Number(deniedPlan.chains[0].items[0].requiredEmergencyNativeGasAmount),
    ).toBeGreaterThan(0);
  });

  describe('migration transaction preparation', () => {
    const wallets = { sourceWalletId: 'hd-keyless-1', targetWalletId: 'hd-2' };
    const native = makeAsset({ sourceAddress: `0x${'11'.repeat(20)}` });
    const token = makeAsset({
      ...native,
      id: 'token',
      tokenAddress: `0x${'33'.repeat(20)}`,
      isNative: false,
      isNativeMaxSweep: false,
      decimals: 6,
      symbol: 'USDT',
    });

    function setupEvm(eip1559 = false) {
      // Exercise the same encoding and fee/nonce updates as a real transfer.
      // All account, network and signing calls stay local to the fixture.
      const vault = Object.create(EvmVault.prototype) as EvmVault;
      Object.assign(vault, {
        networkId: native.networkId,
        getNetwork: async () => ({ decimals: 18 }),
        getNetworkChainId: async () => '0x1',
      });
      const api = createMockBackgroundApi();
      api.serviceAccount.getAccountAddressForApi.mockResolvedValue(
        native.sourceAddress,
      );
      api.serviceAccount.getNetworkAccount.mockResolvedValue({
        id: 'target',
        address: `0x${'22'.repeat(20)}`,
      });
      const send = {
        ...api.serviceSend,
        buildUnsignedTx: jest.fn(vault.buildUnsignedTx.bind(vault)),
        updateUnsignedTx: jest.fn(vault.updateUnsignedTx.bind(vault)),
      };
      send.getNextNonce.mockResolvedValue(7);
      const service = new ServiceKeylessMigration({
        backgroundApi: {
          ...api,
          serviceSend: send,
          serviceGas: {
            estimateFee: async () => {
              const fee = await api.serviceGas.estimateFee();
              if (!eip1559) return fee;
              return {
                common: fee.common,
                gasEIP1559: [
                  {
                    gasLimit: '50000',
                    baseFeePerGas: '10',
                    maxFeePerGas: '20',
                    maxPriorityFeePerGas: '1',
                  },
                ],
              };
            },
          },
        },
      });
      return { service, send };
    }

    it('builds native EVM transfers with token metadata for estimation, balance recheck and signing', async () => {
      const { service, send } = setupEvm();
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [native],
      });
      expect(plan.items[0].status).toBe(EKeylessMigrationItemStatus.Ready);
      const result = await approveSelection(service, {
        planId: plan.planId,
        includeNativeGasSweep: true,
      });
      expect(result).toMatchObject({ succeededCount: 1, skippedCount: 0 });
      expect(send.buildUnsignedTx).toHaveBeenCalledTimes(4);
      for (const [request] of send.buildUnsignedTx.mock.calls) {
        expect(request.transfersInfo?.[0].tokenInfo).toMatchObject({
          isNative: true,
          decimals: 18,
          symbol: 'ETH',
        });
      }
    });

    it.each([
      { networkId: 'sol--101', symbol: 'SOL', decimals: 9 },
      { networkId: 'tron--0x2b6653dc', symbol: 'TRX', decimals: 6 },
    ])(
      'supplies native metadata at every build on $networkId',
      async ({ networkId, symbol, decimals }) => {
        const api = createMockBackgroundApi();
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const { planId } = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: [makeAsset({ networkId, symbol, decimals })],
        });
        await approveSelection(service, {
          planId,
          includeNativeGasSweep: true,
        });
        expect(api.serviceSend.buildUnsignedTx).toHaveBeenCalledTimes(4);
        expect(api.serviceSend.getNextNonce).not.toHaveBeenCalled();
        expect(
          api.serviceGas.estimateFee.mock.calls.map(([params]) => params),
        ).toMatchObject(
          Array.from({ length: 3 }, () => ({
            gasAccountEnabled: true,
            scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
          })),
        );
        expect(api.serviceSend.updateUnsignedTx).toHaveBeenCalledWith(
          expect.objectContaining({ networkId, feeInfo: expect.anything() }),
        );
        for (const [request] of api.serviceSend.buildUnsignedTx.mock.calls) {
          expect(request.transfersInfo?.[0].tokenInfo).toMatchObject({
            isNative: true,
            symbol,
            decimals,
          });
        }
      },
    );

    it.each([
      { signOnly: true, eip1559: false },
      { signOnly: true, eip1559: true },
      { signOnly: false, eip1559: false },
      { signOnly: false, eip1559: true },
    ])(
      'attaches the EVM network nonce and fees before signing (signOnly=$signOnly, eip1559=$eip1559)',
      async ({ signOnly, eip1559 }) => {
        const { service, send } = setupEvm(eip1559);
        const { planId } = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: [
            token,
            { ...token, id: 'second', tokenAddress: `0x${'44'.repeat(20)}` },
            native,
          ],
        });
        await approveSelection(service, {
          planId,
          includeNativeGasSweep: true,
          signOnly,
        });
        expect(send.getNextNonce).toHaveBeenCalledWith(
          expect.objectContaining({
            networkId: token.networkId,
            accountId: token.sourceAccountId,
            accountAddress: token.sourceAddress,
          }),
        );
        const fees = eip1559
          ? { maxFeePerGas: '0x4a817c800', maxPriorityFeePerGas: '0x3b9aca00' }
          : { gasPrice: '0x4a817c800' };
        expect(
          send.signAndSendTransaction.mock.calls.map(([request]) => request),
        ).toMatchObject(
          [7, 8, 9].map((nonce) => ({
            signOnly,
            requireBroadcast: !signOnly,
            unsignedTx: {
              nonce,
              encodedTx: { nonce, gasLimit: '0xc350', ...fees },
            },
          })),
        );
      },
    );

    it('refreshes the pending nonce between broadcasts in the same account', async () => {
      const { service, send } = setupEvm();
      // The preview shares one nonce read. Both pre-sign calls and the
      // intervening native amount review must get a fresh nonce.
      send.getNextNonce
        .mockResolvedValueOnce(7)
        .mockResolvedValueOnce(7)
        .mockResolvedValueOnce(8)
        .mockResolvedValueOnce(11);
      const { planId } = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [token, native],
      });
      await approveSelection(service, {
        planId,
        includeNativeGasSweep: true,
        signOnly: false,
      });
      expect(
        send.signAndSendTransaction.mock.calls.map(
          ([request]) => request?.unsignedTx,
        ),
      ).toMatchObject([{ nonce: 7 }, { nonce: 11 }]);
    });

    it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
      'does not sign when the network returns an invalid nonce (%s)',
      async (nonce) => {
        const api = createMockBackgroundApi();
        api.serviceSend.getNextNonce.mockResolvedValue(nonce);
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const { planId } = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: [token, native],
        });
        const result = await approveSelection(service, {
          planId,
          includeNativeGasSweep: true,
        });
        expect(result).toMatchObject({ failedCount: 1, skippedCount: 1 });
        expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
      },
    );

    it('rejects an EVM base fee without a gas or EIP-1559 quote', async () => {
      const api = createMockBackgroundApi({
        serviceGas: {
          estimateFee: async () => ({
            common: {
              baseFee: '10',
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
            },
          }),
        },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [native],
      });
      expect(plan.items[0].status).toBe(
        EKeylessMigrationItemStatus.FeeEstimateFailed,
      );
      expect(plan.items[0].estimatedFeeNative).toBeUndefined();
    });

    it('fails without signing the cached amount when the native balance recheck throws', async () => {
      const api = createMockBackgroundApi();
      api.serviceToken.fetchAccountTokens.mockRejectedValueOnce(
        new OneKeyLocalError('balance unavailable'),
      );
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [native],
      });
      const result = await service.prepareMigrationNativeReview({
        planId,
        signOnly: true,
        selectedItemIds: [native.id],
      });
      expect(result.send).toHaveLength(0);
      expect(result.blocked[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.Skipped,
        nativeSkipReason: 'nativeBalanceUnavailable',
      });
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    });

    it.each(['0.012', '0'])(
      'rechecks a small native balance of %s by token $key instead of using the cached balance',
      async (balanceParsed) => {
        const api = createMockBackgroundApi({
          serviceToken: {
            fetchAccountTokens: jest.fn(async () => ({
              tokens: { data: [], map: {} },
              smallBalanceTokens: {
                data: [{ isNative: true, address: '', $key: 'native-small' }],
                map: { 'native-small': { balanceParsed } },
              },
            })),
          },
        });
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const { planId } = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: [native],
        });
        if (balanceParsed === '0') {
          const result = await service.prepareMigrationNativeReview({
            planId,
            signOnly: true,
            selectedItemIds: [native.id],
          });
          expect(result.send).toHaveLength(0);
          expect(result.blocked[0]).toMatchObject({
            status: EKeylessMigrationItemStatus.NativeGasReserved,
            nativeSkipReason: 'nativeBalanceBelowFee',
          });
          expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
          expect(api.serviceSend.buildUnsignedTx).toHaveBeenCalledTimes(1);
        } else {
          const result = await approveNative(
            service,
            { planId, includeNativeGasSweep: true },
            [native.id],
          );
          expect(result.items[0]).toMatchObject({
            status: EKeylessMigrationItemStatus.Signed,
            balanceParsed: '0.011',
          });
          expect(
            api.serviceSend.buildUnsignedTx.mock.calls.at(-1)?.[0]
              .transfersInfo?.[0].amount,
          ).toBe('0.011');
        }
      },
    );

    it('reserves the native sweep before execution when a token lacks gas', async () => {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [token, { ...native, balanceParsed: '0.0001' }],
      });
      expect(plan.items.map(({ status }) => status)).toEqual([
        EKeylessMigrationItemStatus.InsufficientGas,
        EKeylessMigrationItemStatus.NativeGasReserved,
      ]);
      expect(plan).toMatchObject({
        readyItemCount: 0,
        hasNativeGasItems: false,
      });
      await expect(
        service.executeMigrationPlan({
          planId: plan.planId,
          selectedItemIds: plan.items.map((row) => row.id),
          includeNativeGasSweep: false,
        }),
      ).rejects.toThrow('Invalid migration selection');
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).not.toHaveBeenCalled();
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    });
  });

  describe('token confirmations before a native sweep', () => {
    const token = makeAsset({
      id: 'token',
      tokenAddress: mockTokenAddress,
      symbol: 'USDT',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const secondToken = {
      ...token,
      id: 'second-token',
      tokenAddress: mockOtherTokenAddress,
      fiatValue: '10',
    };
    const native = makeAsset({ id: 'native' });
    const otherNetwork = {
      ...native,
      id: 'other-network',
      networkId: 'evm--10',
    };
    const otherAccount = {
      ...native,
      id: 'other-account',
      sourceAccountId: "hd-keyless-1--m/44'/60'/0'/0/1",
      sourceAddress: '0xOtherAccount',
    };

    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    async function setup(
      sourceAssets = [token, native],
      api = createMockBackgroundApi(),
    ) {
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.buildMigrationPlan({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        sourceAssets,
      });
      return {
        service,
        params: { planId, includeNativeGasSweep: true, signOnly: false },
        send: api.serviceSend.signAndSendTransaction,
        fetchTokens: api.serviceToken.fetchAccountTokens,
        rpc: api.serviceDApp.proxyRPCCall,
        history: api.serviceHistory.fetchTxDetails,
        reconcile: api.serviceSend.reconcileMigrationBroadcast,
        getAddress: api.serviceAccount.getAccountAddressForApi,
      };
    }

    it.each(['ada--0', 'zec--0'])(
      'requests native Max on every %s build and checks the final vault debit',
      async (networkId) => {
        const api = createMockBackgroundApi();
        const debit = { nativeAmount: '0.47', totalFeeInNative: '0.001' };
        const buildDecodedTx = jest.fn().mockResolvedValue(debit);
        Object.assign(api.serviceSend, { buildDecodedTx });
        const { service, params, send } = await setup(
          [{ ...native, networkId }],
          api,
        );
        // A new deposit between the quote and final selection exceeds approval.
        if (networkId === 'zec--0')
          buildDecodedTx
            .mockResolvedValueOnce(debit)
            .mockResolvedValueOnce(debit)
            .mockResolvedValue({ ...debit, nativeAmount: '0.5' });
        const result = await approveNative(service, params, [native.id]);
        const builds = api.serviceSend.buildUnsignedTx.mock.calls;
        expect(builds).toHaveLength(4);
        for (const [request] of builds)
          expect(request).toMatchObject({
            transferPayload: { isMaxSend: true },
          });
        expect(result.items[0]).toMatchObject({
          balanceParsed: debit.nativeAmount,
          approvedGrossBalance: '0.471',
        });
        expect(send).toHaveBeenCalledTimes(networkId === 'zec--0' ? 0 : 1);
      },
    );

    it('quotes and signs Sui Max with the default coin type and the signed gas budget', async () => {
      const fee = { budget: '1000000', gasPrice: '1000' };
      const estimateFee = jest.fn().mockResolvedValue({
        common: { nativeSymbol: 'SUI', nativeDecimals: 9, feeDecimals: 9 },
        feeBudget: [fee],
      });
      const api = createMockBackgroundApi({ serviceGas: { estimateFee } });
      api.serviceNetwork.getVaultSettings.mockResolvedValue(suiSettings);
      api.serviceSend.updateUnsignedTx.mockImplementation(() => suiTransfer());
      const coin = { ...native, networkId: 'sui--mainnet', decimals: 9 };
      const { service, params, send } = await setup([coin], api);
      await approveNative(service, params, [coin.id]);
      const { buildUnsignedTx, updateUnsignedTx } = api.serviceSend;
      for (const [request] of buildUnsignedTx.mock.calls)
        expect(request.transfersInfo?.[0].tokenInfo?.address).toBe(
          suiSettings.networkInfo.default.nativeTokenAddress,
        );
      const updates = updateUnsignedTx.mock.calls.map(([call]) => call);
      expect(
        updates
          .map((call) => call.nativeAmountInfo?.maxSendAmount)
          .filter(Boolean),
      ).toEqual(['1', '0.5', '0.5', '0.499']);
      expect(updates.at(-1)).toMatchObject({
        feeInfo: { feeBudget: fee },
        approvedGrossBalance: '0.5',
      });
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each([
      {
        networkId: 'aptos--1',
        Vault: AptosVault,
        expected: [{ gas_unit_price: '100', max_gas_amount: '1000' }],
      },
      {
        networkId: 'ton--mainnet',
        Vault: TonVault,
        expected: [{ sequenceNo: 7 }, { sequenceNo: 8 }],
      },
    ])(
      'applies the quoted gas or sequential nonce on $networkId',
      async ({ networkId, Vault, expected }) => {
        const api = createMockBackgroundApi();
        const vault = Object.create(Vault.prototype) as AptosVault | TonVault;
        if (networkId === 'ton--mainnet')
          Object.assign(api.serviceSend, {
            buildDecodedTx: async () => decodedTonTransfer('0.05'),
          });
        api.serviceNetwork.getVaultSettings.mockResolvedValue({
          nonceRequired: true,
        });
        api.serviceSend.getNextNonce.mockResolvedValue(7);
        api.serviceSend.updateUnsignedTx.mockImplementation(
          vault.updateUnsignedTx.bind(vault),
        );
        const { service, params, send } = await setup(
          [...[token, secondToken].slice(0, expected.length), native].map(
            (row) => ({ ...row, networkId }),
          ),
          api,
        );
        expect(api.serviceSend.updateUnsignedTx).toHaveBeenCalledWith(
          expect.objectContaining({
            feeInfo: expect.anything(),
            nonceInfo: { nonce: 7 },
          }),
        );
        await approveSelection(service, {
          ...params,
          includeNativeGasSweep: false,
        });
        expect(send.mock.calls.map(([args]) => args?.unsignedTx)).toMatchObject(
          expected.map((encodedTx) => ({ encodedTx })),
        );
      },
    );

    const aptos = 'aptos--1';
    const cosmos = 'cosmos--cosmoshub-4';
    const sequencedAssets = [aptos, cosmos].flatMap((networkId) =>
      [token, secondToken, native].map((row) => ({
        ...row,
        id: networkId + row.id,
        networkId,
      })),
    );

    it('rejects Aptos gas above the frozen cap when the quote misstates native decimals', async () => {
      const api = createMockBackgroundApi();
      const vault = Object.create(AptosVault.prototype) as AptosVault;
      api.serviceSend.updateUnsignedTx.mockImplementation(
        vault.updateUnsignedTx.bind(vault),
      );
      const { service, params, send } = await setup(
        [token, native].map((row) => ({ ...row, networkId: aptos })),
        api,
      );
      const quote = await api.serviceGas.estimateFee({ networkId: aptos });
      quote.common.nativeDecimals = 9;
      quote.gas[0].gasPrice = '0.000002';
      api.serviceGas.estimateFee.mockResolvedValue(quote);
      const result = await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      expect(result.items.find((row) => !row.isNative)).toMatchObject({
        approvedMaxFeeNative: '0.00125',
        failureReason: 'higher',
      });
      expect(send).not.toHaveBeenCalled();
    });

    it('waits per source before rebuilding, then retries only the blocked transfer', async () => {
      const api = createMockBackgroundApi();
      const { service, params, send, history, reconcile } = await setup(
        sequencedAssets,
        api,
      );
      const builds = api.serviceSend.buildUnsignedTx.mockClear();
      const sent = () => send.mock.calls.map(([args]) => args?.networkId);
      const pending = new Set([aptos, cosmos]);
      history.mockImplementation(async ({ networkId, txid }) => ({
        data: {
          networkId,
          tx: txid,
          status: pending.has(networkId)
            ? EOnChainHistoryTxStatus.Pending
            : EOnChainHistoryTxStatus.Success,
        },
      }));
      const request = { ...params, includeNativeGasSweep: false };
      const run = approveSelection(service, request);
      await jest.advanceTimersByTimeAsync(0);
      expect(sent()).toEqual([aptos, cosmos]);
      expect(builds).toHaveBeenCalledTimes(4); // One estimate and one build per source.
      pending.delete(cosmos);
      await jest.advanceTimersByTimeAsync(3000);
      expect(sent()).toEqual([aptos, cosmos, cosmos]);
      await jest.advanceTimersByTimeAsync(12_000);
      const result = await run;
      expect(
        result.items.find((row) => row.id === aptos + secondToken.id),
      ).toMatchObject({
        status: EKeylessMigrationItemStatus.Failed,
        failureReason: 'priorTokenPending',
      });
      pending.clear();
      api.serviceSend.getNextNonce.mockResolvedValue(1);
      await retryTokens(service, request);
      expect(sent()).toEqual([aptos, cosmos, cosmos, aptos]);
      expect(reconcile).not.toHaveBeenCalled();
    });

    function sequenceApi() {
      const api = createMockBackgroundApi();
      api.serviceSend.getNextNonce.mockResolvedValue(7);
      api.serviceSend.buildUnsignedTx.mockImplementation(
        async ({ networkId }) =>
          ({
            encodedTx:
              networkId === aptos
                ? { sender: 'source' }
                : { mode: 'amino', signDoc: { sequence: '7' } },
          }) as never,
      );
      return api;
    }

    it('advances simulated Aptos and Cosmos signing sequences without a broadcast receipt', async () => {
      const { service, params, send, history } = await setup(
        sequencedAssets,
        sequenceApi(),
      );
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
        signOnly: true,
      });
      expect(send.mock.calls.map(([args]) => args?.unsignedTx)).toMatchObject([
        { encodedTx: { sequence_number: '7' } },
        { encodedTx: { sequence_number: '8' } },
        { encodedTx: { signDoc: { sequence: '7' } } },
        { encodedTx: { signDoc: { sequence: '8' } } },
      ]);
      expect(history).not.toHaveBeenCalled();
    });

    it('waits for the account after a receipt and rejects a stale final Cosmos sequence', async () => {
      const api = sequenceApi();
      const { service, params, send, history } = await setup(
        sequencedAssets,
        api,
      );
      const run = approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      await jest.advanceTimersByTimeAsync(15_000);
      const held = await run;
      expect(
        held.items.filter((row) => row.failureReason === 'priorTokenPending'),
      ).toHaveLength(2);
      expect(history).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledTimes(2);
      api.serviceSend.getNextNonce.mockResolvedValue(8);
      const result = await retryTokens(service, params);
      expect(send.mock.calls.map(([args]) => args?.unsignedTx)).toMatchObject([
        { encodedTx: { sequence_number: '7' } },
        { encodedTx: { signDoc: { sequence: '7' } } },
        { encodedTx: { sequence_number: '8' } },
      ]);
      expect(
        result.items.find((row) => row.id === cosmos + secondToken.id)
          ?.failureReason,
      ).toBe('priorTokenPending');
    });

    it('leaves room for another Aptos source while twelve historical receipts hang across resume', async () => {
      const { service, history } = await setup();
      const slow = Array.from({ length: 12 }, (_, i) => ({
        ...token,
        networkId: aptos,
        txid: mockTxid(i),
      }));
      const quick = {
        ...slow[0],
        sourceAddress: otherAccount.sourceAddress,
        sourceAccountId: otherAccount.sourceAccountId,
        txid: mockTxid(13),
      };
      const read = history.getMockImplementation()!;
      const hung = Promise.withResolvers<Awaited<ReturnType<typeof history>>>();
      history.mockImplementation((args) =>
        args.txid === quick.txid ? read(args) : hung.promise,
      );
      const poll = (rows: typeof slow, signal = new AbortController().signal) =>
        waitForTokenReceipts(
          service.backgroundApi,
          rows,
          signal,
          async () => true,
        );
      const pause = new AbortController();
      const first = poll(slow, pause.signal);
      pause.abort();
      await first;
      const resumed = Promise.all([poll(slow), poll([quick])]);
      await jest.advanceTimersByTimeAsync(15_000);
      const [blocked, confirmed] = await resumed;
      expect(blocked).toBeFalsy();
      expect(confirmed).toBe(true);
      const reads = history.mock.calls.map(([args]) => args.txid);
      expect(new Set(reads).size).toBe(reads.length);
      expect(reads.length).toBeLessThan(PROMISE_CONCURRENCY_LIMIT);
      hung.resolve(await read({ networkId: aptos, txid: mockTxid(1) }));
    });

    function sequenceTargets(
      sourceAssets = [token, secondToken, native].map((row) => ({
        ...row,
        networkId: aptos,
      })),
      api = sequenceApi(),
    ) {
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const send = api.serviceSend.signAndSendTransaction;
      const open = async (
        targetWalletId: string,
        targetIndexedAccountId = `${targetWalletId}--0`,
        selectedItemIds = [token.id, secondToken.id, native.id],
      ) => {
        api.serviceAccount.getIndexedAccountsOfWallet.mockResolvedValue({
          accounts: [{ id: targetIndexedAccountId, name: 'Account' }],
        });
        const { planId } = await service.prepareScannedAssetPreview({
          sourceWalletId: token.sourceWalletId,
          targetWalletId,
          targetIndexedAccountId,
          sourceAssets,
        });
        const request = {
          planId,
          signOnly: false,
          includeNativeGasSweep: false,
          selectedItemIds,
        };
        await service.selectMigrationItems(request);
        await service.estimateMigrationPlanFees({ planId });
        return { ...request, approvedRiskIds: [token.id, secondToken.id] };
      };
      return { api, service, send, open };
    }

    it('keeps the highest used sequence across wallets, accounts, returning to a target and reopening', async () => {
      const { api, service, send, open } = sequenceTargets();
      const transfer = async (wallet: string, id: string, account?: string) => {
        const run = service.executeMigrationPlan(
          await open(wallet, account, [id]),
        );
        await jest.advanceTimersByTimeAsync(15_000);
        return (await run).items.find((row) => row.id === id);
      };
      const pending = { failureReason: 'priorTokenPending' };
      await transfer('hd-2', token.id);
      expect(await transfer('hd-3', token.id)).toMatchObject(pending);
      expect(await transfer('hd-2', token.id, 'hd-2--1')).toMatchObject(
        pending,
      );
      api.serviceSend.getNextNonce.mockResolvedValue(8);
      await transfer('hd-3', token.id);
      expect(await transfer('hd-2', secondToken.id)).toMatchObject(pending);
      await service.resetIdleProgressIfNotExecuting();
      expect(await transfer('hd-2', token.id)).toMatchObject(pending);
      expect(send.mock.calls.map(([args]) => args?.unsignedTx)).toMatchObject([
        { encodedTx: { sequence_number: '7' } },
        { encodedTx: { sequence_number: '8' } },
      ]);
    });

    it('protects blank txids and rechecks the source after NotBroadcast on another target', async () => {
      const { api, service, send, open } = sequenceTargets();
      send.mockResolvedValueOnce({ txid: ' ' });
      const first = await service.executeMigrationPlan(await open('hd-2'));
      expect(
        first.items
          .filter((row) => !row.isNative)
          .map((row) => row.failureReason),
      ).toEqual(['uncertain', 'priorTokenPending']);
      expect(send).toHaveBeenCalledTimes(1);
      const other = await open('hd-3');
      api.serviceSend.reconcileMigrationBroadcast.mockResolvedValue({
        status: 'notBroadcast',
      });
      await service.prepareMigrationNativeReview({
        ...other,
        selectedItemIds: [native.id],
      });
      await service.executeMigrationPlan({
        ...other,
        selectedItemIds: [token.id],
      });
      expect(send).toHaveBeenCalledTimes(2);
      const history = api.serviceHistory.fetchTxDetails;
      const read = history.getMockImplementation()!;
      history.mockRejectedValue(new Error('pending'));
      const original = await open('hd-2');
      const retry = service.executeMigrationPlan({
        ...original,
        selectedItemIds: [token.id],
      });
      await jest.advanceTimersByTimeAsync(15_000);
      const result = await retry;
      expect(history).toHaveBeenCalled();
      expect(
        result.items.find((row) => row.id === token.id)?.failureReason,
      ).toBe('priorTokenPending');
      expect(send).toHaveBeenCalledTimes(2);
      history.mockClear().mockImplementation(read);
      const confirmed = retryTokens(service, original);
      await jest.advanceTimersByTimeAsync(15_000);
      expect(
        (await confirmed).items.find((row) => row.id === token.id),
      ).toMatchObject({ failureReason: 'priorTokenPending' });
      expect(history).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(2);
    });

    it.each(['retry', 'reopen'])(
      'releases the receipt slot when an account sequence read hangs before %s',
      async (action) => {
        const api = sequenceApi();
        const { service, params, send, history } = await setup(
          sequencedAssets.filter((row) => row.networkId === aptos),
          api,
        );
        const hung = Promise.withResolvers<number>();
        const next = api.serviceSend.getNextNonce
          .mockResolvedValueOnce(7)
          .mockReturnValueOnce(hung.promise)
          .mockResolvedValue(8);
        const run = approveSelection(service, {
          ...params,
          includeNativeGasSweep: false,
        });
        await jest.advanceTimersByTimeAsync(15_000);
        expect(
          (await run).items.find((row) => row.id === aptos + secondToken.id),
        ).toMatchObject({ failureReason: 'priorTokenPending' });
        expect(history).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(1);
        history.mockClear();
        next.mockClear();
        if (action === 'retry') {
          const retry = retryTokens(service, params);
          await jest.advanceTimersByTimeAsync(15_000);
          expect((await retry).failedCount).toBe(0);
          expect(history).toHaveBeenCalledTimes(1);
          expect(next).toHaveBeenCalled();
        } else {
          await service.resetIdleProgressIfNotExecuting();
          const { planId } = await service.buildMigrationPlan({
            sourceWalletId: native.sourceWalletId,
            targetWalletId: 'hd-2',
            sourceAssets: [{ ...native, networkId: aptos }],
          });
          const selected = { ...params, planId, selectedItemIds: [native.id] };
          const review = await service.prepareMigrationNativeReview(selected);
          expect(history).toHaveBeenCalledTimes(1);
          const sweep = service.executeMigrationPlan({
            ...selected,
            nativeConfirmation: {
              reviewId: review.id,
              checks: review.required,
            },
          });
          await jest.advanceTimersByTimeAsync(18_000);
          expect((await sweep).succeededCount).toBe(1);
          expect(history).toHaveBeenCalledTimes(2);
        }
        expect(send.mock.calls.map(([args]) => args?.unsignedTx)).toMatchObject(
          [
            { encodedTx: { sequence_number: '7' } },
            { encodedTx: { sequence_number: '8' } },
          ],
        );
        hung.resolve(7);
      },
    );

    it('sets the DOT nonce before the fee update that refreshes its era', async () => {
      const api = createMockBackgroundApi();
      api.serviceNetwork.getVaultSettings.mockResolvedValue({
        nonceRequired: true,
      });
      const { service, params } = await setup(
        [{ ...native, networkId: 'dot--asset-hub' }],
        api,
      );
      await approveSelection(service, params);
      const [[nonce], [fee]] =
        api.serviceSend.updateUnsignedTx.mock.calls.slice(-2);
      expect(nonce.nonceInfo).toEqual({ nonce: 0 });
      expect(fee.nonceInfo).toBeUndefined();
      expect(fee.unsignedTx.nonce).toBe(0);
      expect(fee.feeInfo).toBeDefined();
    });

    it.each(['pause', 'cancel'])(
      'interrupts Step 7 on %s without waiting for the native balance and ignores the late response',
      async (action) => {
        const api = createMockBackgroundApi();
        const { service, params, send, fetchTokens } = await setup(
          [native],
          api,
        );
        const value = await fetchTokens();
        const pending = Promise.withResolvers<typeof value>();
        fetchTokens.mockClear().mockReturnValueOnce(pending.promise);
        api.serviceGas.estimateFee.mockClear();
        const interrupted = jest.fn();
        const request = { ...params, selectedItemIds: [native.id] };
        const preparing = service
          .prepareMigrationNativeReview(request)
          .catch(interrupted);
        await jest.advanceTimersByTimeAsync(0);
        expect(fetchTokens).toHaveBeenCalledTimes(1);
        if (action === 'pause') await service.pauseMigration(params);
        else await service.cancelMigration(params);
        await jest.advanceTimersByTimeAsync(0);
        expect(interrupted).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Migration selection changed' }),
        );
        await preparing;
        expect(api.serviceGas.estimateFee).not.toHaveBeenCalled();
        const fresh = await service.prepareMigrationNativeReview(request);
        pending.resolve(value);
        await jest.advanceTimersByTimeAsync(0);
        expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
        expect(send).not.toHaveBeenCalled();
        await service.executeMigrationPlan({
          ...request,
          nativeConfirmation: { reviewId: fresh.id, checks: fresh.required },
        });
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('reports unreadable and missing native balances before estimating any fees', async () => {
      const api = createMockBackgroundApi();
      const { service, params, fetchTokens } = await setup(
        [native, otherNetwork],
        api,
      );
      const missing = await fetchTokens();
      Reflect.deleteProperty(missing.tokens.map[''], 'balanceParsed');
      fetchTokens
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(missing);
      api.serviceGas.estimateFee.mockClear();
      const review = await service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [native.id, otherNetwork.id],
      });
      expect(review.blocked.map((item) => item.nativeSkipReason)).toEqual([
        'nativeBalanceUnavailable',
        'nativeBalanceUnavailable',
      ]);
      expect(api.serviceGas.estimateFee).not.toHaveBeenCalled();
    });

    it('only interrupts the Step 7 request that the closing page started', async () => {
      const { service, params, fetchTokens, send } = await setup([native]);
      const balance = await fetchTokens();
      const pending = Promise.withResolvers<typeof balance>();
      fetchTokens.mockClear().mockReturnValueOnce(pending.promise);
      const interrupted = jest.fn();
      const preparing = service
        .prepareMigrationNativeReview({
          ...params,
          reviewRequestId: 'current',
          selectedItemIds: [native.id],
        })
        .catch(interrupted);
      await jest.advanceTimersByTimeAsync(0);
      expect(fetchTokens).toHaveBeenCalledTimes(1);
      await service.pauseMigration({ ...params, reviewRequestId: 'previous' });
      await jest.advanceTimersByTimeAsync(0);
      expect(interrupted).not.toHaveBeenCalled();
      await service.pauseMigration({ ...params, reviewRequestId: 'current' });
      await jest.advanceTimersByTimeAsync(0);
      expect(interrupted).toHaveBeenCalledTimes(1);
      await preparing;
      pending.resolve(balance);
      await jest.advanceTimersByTimeAsync(0);
      expect(send).not.toHaveBeenCalled();
    });

    it.each(['broadcast', 'notBroadcast'])(
      'protects a lost native sweep across targets until its original UUID settles (%s)',
      async (status) => {
        const { api, service, open, send } = sequenceTargets();
        const ids = [native.id];
        send.mockResolvedValueOnce({ txid: '' });
        await approveNative(service, await open('hd-2', undefined, ids), ids);
        const next = await open('hd-3', undefined, ids);
        const review = () => service.prepareMigrationNativeReview(next);
        const reconcile = api.serviceSend.reconcileMigrationBroadcast;
        reconcile.mockResolvedValueOnce({ status: 'unknown' });
        expect((await review()).blocked[0]?.nativeSkipReason).toBe(
          'priorNativeUnresolved',
        );
        expect(reconcile.mock.calls[0][0].uuid).toBe(
          (send.mock.calls[0][0]?.unsignedTx as { uuid: string }).uuid,
        );
        if (status === 'notBroadcast') {
          reconcile.mockResolvedValueOnce({ status });
          await approveNative(service, next, ids);
          expect(send).toHaveBeenCalledTimes(2);
          return;
        }
        reconcile.mockResolvedValueOnce({ status, txid: mockTxid(8) });
        api.serviceHistory.fetchTxDetails
          .mockRejectedValueOnce(new Error('pending'))
          .mockImplementationOnce(async ({ networkId, txid }) => ({
            data: {
              networkId,
              tx: txid,
              status: EOnChainHistoryTxStatus.Success,
              sends: [
                { from: native.sourceAddress, isNative: true, token: '' },
              ],
            },
          }));
        expect((await review()).blocked[0]?.nativeSkipReason).toBe(
          'priorNativePending',
        );
        expect(await review()).toMatchObject({
          send: [],
          reconciled: [
            {
              txid: mockTxid(8),
              isNative: true,
              isNativeMaxSweep: true,
              excludedFromRun: true,
            },
          ],
        });
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('does not sign twice for two account IDs sharing one native balance', async () => {
      const alias = {
        ...otherAccount,
        sourceAddress: native.sourceAddress.toLowerCase(),
        // The two indexer reads may be at different heights in one scan.
        balanceParsed: '0.25',
      };
      const { service, params, send, fetchTokens } = await setup([
        native,
        alias,
      ]);
      const run = await approveNative(service, params, [native.id, alias.id]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(run.retainedNative?.[0]?.nativeSkipReason).toBe(
        'priorNativePending',
      );
      const stale = await fetchTokens();
      stale.tokens.map[''].balanceParsed = alias.balanceParsed;
      fetchTokens.mockResolvedValue(stale);
      const followup = await service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [alias.id],
      });
      expect(followup.send).toEqual([]);
      expect(followup.reconciled).toMatchObject([
        { id: alias.id, txid: mockTxid(1) },
      ]);
    });

    it('recognizes the actual gross debit when the balance fell between approval and signing', async () => {
      const { service, params, send, fetchTokens } = await setup([native]);
      const selectedItemIds = [native.id];
      const review = await service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds,
      });
      expect(review.send[0].approvedGrossBalance).toBe('0.5');
      const latest = await fetchTokens();
      latest.tokens.map[''].balanceParsed = '0.4';
      fetchTokens.mockResolvedValue(latest);
      const run = await service.executeMigrationPlan({
        ...params,
        selectedItemIds,
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      });
      expect(run.items[0].balanceParsed).toBe('0.399');
      const { planId } = await service.buildMigrationPlan({
        sourceWalletId: native.sourceWalletId,
        targetWalletId: 'hd-3',
        sourceAssets: [{ ...native, balanceParsed: '0.4' }],
      });
      expect(
        await service.prepareMigrationNativeReview({
          planId,
          selectedItemIds,
          signOnly: false,
        }),
      ).toMatchObject({ send: [], reconciled: [{ txid: mockTxid(1) }] });
      expect(send).toHaveBeenCalledTimes(1);
    });

    async function reviewAfterSweep(
      coin: IKeylessMigrationAssetItem,
      rows = [coin],
      api = createMockBackgroundApi(),
    ) {
      const { service, params, send, rpc, history } = await setup([coin], api);
      await approveNative(service, params, [coin.id]);
      const { planId } = await service.buildMigrationPlan({
        sourceWalletId: coin.sourceWalletId,
        targetWalletId: 'hd-3',
        sourceAssets: rows,
      });
      const selectedItemIds = rows.map((row) => row.id);
      const review = (ids = selectedItemIds) =>
        service.prepareMigrationNativeReview({
          planId,
          signOnly: false,
          selectedItemIds: ids,
        });
      return { review, send, rpc, history, service, planId };
    }

    it('identifies a pending prior native sweep without blaming token transfers', async () => {
      const { review, rpc, send } = await reviewAfterSweep(native);
      rpc.mockResolvedValueOnce([Promise.resolve(null)]);
      expect(await review()).toMatchObject({
        send: [],
        blocked: [{ nativeSkipReason: 'priorNativePending' }],
      });
      expect((await review()).reconciled).toMatchObject([{ id: native.id }]);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each([true, false])(
      'settles all account IDs from one prior native receipt across targets (select both=%s)',
      async (both) => {
        const alias = {
          ...otherAccount,
          sourceAddress: native.sourceAddress.toLowerCase(),
        };
        const rows = [native, alias];
        const { review, rpc, send } = await reviewAfterSweep(native, rows);
        rpc
          .mockImplementationOnce(mockMigrationRpc)
          .mockResolvedValue([Promise.resolve(null)]);
        expect(await review(both ? undefined : [native.id])).toMatchObject({
          send: [],
          blocked: [],
          reconciled: rows.map(({ id, sourceAccountId }) => ({
            id,
            sourceAccountId,
            status: EKeylessMigrationItemStatus.Succeeded,
            txid: mockTxid(1),
            excludedFromRun: true,
          })),
        });
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(1);
        await expect(review([alias.id])).rejects.toThrow(
          'Invalid migration selection',
        );
      },
    );

    it.each(['old only', 'old first', 'new first'])(
      'reconciles only the stale alias when a shared source has a new deposit (%s)',
      async (order) => {
        const api = createMockBackgroundApi();
        const old = { ...native, balanceParsed: '0.5' };
        const fresh = {
          ...otherAccount,
          sourceAddress: native.sourceAddress.toLowerCase(),
          balanceParsed: '0.2',
        };
        const rows = order === 'new first' ? [fresh, old] : [old, fresh];
        const { review, send, service, planId } = await reviewAfterSweep(
          old,
          rows,
          api,
        );
        const balance = await api.serviceToken.fetchAccountTokens();
        balance.tokens.map[''].balanceParsed = '0.2';
        api.serviceToken.fetchAccountTokens.mockResolvedValue(balance);
        const selection =
          order === 'old only' ? [old.id] : rows.map((row) => row.id);
        const first = await review(selection);
        expect(first.reconciled?.map((row) => row.id)).toEqual([old.id]);
        expect(first.send.map((row) => row.id)).toEqual(
          order === 'old only' ? [] : [fresh.id],
        );
        const next = await review([fresh.id]);
        expect(next.reconciled).toBeUndefined();
        expect(next.send).toMatchObject([
          { id: fresh.id, approvedGrossBalance: '0.2' },
        ]);
        const result = await service.executeMigrationPlan({
          planId,
          signOnly: false,
          selectedItemIds: [fresh.id],
          includeNativeGasSweep: true,
          nativeConfirmation: { reviewId: next.id, checks: next.required },
        });
        expect(result.items.find((row) => row.id === fresh.id)).toMatchObject({
          status: EKeylessMigrationItemStatus.Succeeded,
          balanceParsed: '0.199',
          txid: mockTxid(2),
        });
        expect(send).toHaveBeenCalledTimes(2);
      },
    );

    it('matches a settled native sweep by network and address across wallet IDs', () => {
      const ledger = new MigrationBroadcastProtection();
      const settled = { ...native, txid: mockTxid(1) };
      ledger.recordConfirmedSweep(settled);
      expect(
        ledger.confirmedSweep({ ...native, sourceWalletId: 'hd-keyless-2' }),
      ).toBe(settled);
      expect(ledger.confirmedSweep(otherNetwork)).toBeUndefined();
    });

    it('keeps a settled native sweep on returning to the original target', async () => {
      const alias = { ...otherAccount, sourceAddress: native.sourceAddress };
      const { service, api, open, send } = sequenceTargets(
        [native, alias],
        createMockBackgroundApi(),
      );
      const first = await open('hd-2', undefined, [native.id]);
      await approveNative(service, first, [native.id]);
      const other = await open('hd-3', undefined, [native.id, alias.id]);
      expect(
        (await service.prepareMigrationNativeReview(other)).reconciled,
      ).toHaveLength(2);
      const back = await open('hd-2', undefined, [alias.id]);
      expect(await service.prepareMigrationNativeReview(back)).toMatchObject({
        send: [],
        blocked: [],
        reconciled: [
          { id: alias.id, txid: mockTxid(1), excludedFromRun: true },
        ],
      });
      expect(api.serviceDApp.proxyRPCCall).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each([
      { target: 'hd-2', cached: true },
      { target: 'hd-2', cached: false },
      { target: 'hd-3', cached: false },
    ])(
      'reviews a new native deposit after a successful sweep when rescanning for $target (cached=$cached)',
      async ({ target, cached }) => {
        const coin = { ...native, balanceParsed: '0.5' };
        const api = createMockBackgroundApi();
        const { service, open, send } = sequenceTargets([coin], api);
        const ids = [coin.id];
        const first = await open('hd-2', undefined, ids);
        await approveNative(service, first, ids);
        if (cached) {
          // Also exercise the cached receipt, and the original session's history.
          const stale = await open('hd-3', undefined, ids);
          expect(
            await service.prepareMigrationNativeReview(stale),
          ).toMatchObject({
            send: [],
            reconciled: [{ id: coin.id, txid: mockTxid(1) }],
          });
        }
        const balance = await api.serviceToken.fetchAccountTokens();
        coin.balance = '200000000000000000';
        coin.balanceParsed = '0.2';
        balance.tokens.map[''].balance = coin.balance;
        balance.tokens.map[''].balanceParsed = coin.balanceParsed;
        api.serviceToken.fetchAccountTokens.mockResolvedValue(balance);
        const next = await open(target, undefined, ids);
        const review = await service.prepareMigrationNativeReview(next);
        expect(review.send).toMatchObject([
          { id: coin.id, approvedGrossBalance: '0.2', balanceParsed: '0.199' },
        ]);
        expect(review.reconciled).toBeUndefined();
        expect(send).toHaveBeenCalledTimes(1);
        const result = await service.executeMigrationPlan({
          ...next,
          includeNativeGasSweep: true,
          nativeConfirmation: { reviewId: review.id, checks: review.required },
        });
        expect(result.items).toMatchObject([
          { id: coin.id, txid: mockTxid(2) },
        ]);
        expect(send).toHaveBeenCalledTimes(2);
        const stale = await open(
          target === 'hd-2' ? 'hd-3' : 'hd-2',
          undefined,
          ids,
        );
        expect(await service.prepareMigrationNativeReview(stale)).toMatchObject(
          {
            send: [],
            reconciled: [{ id: coin.id, txid: mockTxid(2) }],
          },
        );
      },
    );

    it('does not show a stale gross balance in the retained native fee preview or refresh', async () => {
      const coin = { ...native, balanceParsed: '0.5' };
      const sourceAssets = [coin];
      const api = createMockBackgroundApi();
      const { service, open, send } = sequenceTargets(sourceAssets, api);
      const first = await open('hd-2', undefined, [coin.id]);
      await approveNative(service, first, [coin.id]);
      const response = await api.serviceToken.fetchAccountTokens();
      coin.balanceParsed = '0.2';
      sourceAssets.push(token);
      response.tokens.map[''].balanceParsed = '0.2';
      api.serviceToken.fetchAccountTokens.mockResolvedValue(response);
      const batch = await open('hd-3', undefined, [token.id, coin.id]);
      const result = await service.executeMigrationPlan(batch);
      expect(result.retainedNative).toMatchObject([{ id: coin.id }]);
      const params = {
        planId: batch.planId,
        signOnly: false,
        selectedItemIds: [coin.id],
      };
      const risk = await service.prepareMigrationNativeReview({
        ...params,
        risksOnly: true,
      });
      expect(risk.send.map((row) => row.id)).toEqual([coin.id]);
      await service.selectMigrationItems({
        ...params,
        nativeConfirmation: { reviewId: risk.id, checks: risk.required },
      });
      response.tokens.map[''].balanceParsed = '0.5';
      const fees = await service.estimateMigrationPlanFees(params);
      expect(fees?.readyItemCount).toBe(0);
      expect(fees?.items[0].approvedGrossBalance).toBeUndefined();
      expect(fees?.items[0].nativeSkipReason).toBe('nativeBalanceUnavailable');
      response.tokens.map[''].balanceParsed = '0.199';
      const valid = await service.refreshMigrationPlanQuotes(params);
      expect(valid?.items[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.Ready,
        approvedGrossBalance: '0.199',
      });
      response.tokens.map[''].balanceParsed = '0.5';
      const stale = await service.refreshMigrationPlanQuotes(params);
      expect(stale?.readyItemCount).toBe(0);
      expect(stale?.items[0].approvedGrossBalance).toBeUndefined();
      expect(send).toHaveBeenCalledTimes(2);
    });

    function rescanNative(networkId: string) {
      const api = createMockBackgroundApi();
      const { sourceWalletId, sourceAccountId, sourceAddress } = native;
      Object.assign(api.serviceAllNetwork, {
        getAllNetworkAccountsWithEnabledNetworks: async () => ({
          accountsInfo: [
            {
              networkId,
              accountId: sourceAccountId,
              apiAddress: sourceAddress,
            },
          ],
        }),
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const scan = () =>
        service.scanSourceWalletAssets({
          sourceWalletId,
          skipAutoCreateMissingAccounts: true,
        });
      return {
        api,
        service,
        scan,
        sourceWalletId,
        sourceAddress,
        sourceAccountId,
      };
    }

    async function rescanAfterEvmSweeps(deposited = true) {
      const { api, service, scan, sourceWalletId } = rescanNative('evm--1');
      const response = await api.serviceToken.fetchAccountTokens();
      api.serviceToken.fetchAccountTokens.mockResolvedValue(response);
      const sweep = async (targetWalletId: string, amount: string) => {
        response.tokens.map[''].balanceParsed = amount;
        const { assets } = await scan();
        const { planId } = await service.buildMigrationPlan({
          sourceWalletId,
          targetWalletId,
          sourceAssets: assets,
        });
        await approveNative(
          service,
          { planId, signOnly: false, includeNativeGasSweep: true },
          assets.map((row) => row.id),
        );
      };
      await sweep('hd-2', '0.5');
      await sweep('hd-3', '0.2');
      const rpc = api.serviceDApp.proxyRPCCall.mockClear();
      let live = deposited ? '0x6f05b59d3b20000' : '0x0';
      rpc.mockImplementation(async (args) =>
        args.request.method === 'eth_getBalance'
          ? [Promise.resolve(live)]
          : mockMigrationRpc(args),
      );
      response.tokens.map[''].balanceParsed = '0.5000';
      const { assets } = await scan();
      return {
        api,
        service,
        rpc,
        sourceWalletId,
        assets,
        emptyAccount: () => {
          live = '0x0';
        },
      };
    }

    it.each([
      'before scan',
      'before review',
      'before signing',
      'during the final build',
      'never',
    ])(
      'rechecks earlier sweep amounts after 0.5 and 0.2 ETH across targets (emptied %s)',
      async (when) => {
        const { api, service, rpc, sourceWalletId, assets, emptyAccount } =
          await rescanAfterEvmSweeps(when !== 'before scan');
        const { planId } = await service.buildMigrationPlan({
          sourceWalletId,
          targetWalletId: 'hd-2',
          sourceAssets: assets,
        });
        const third = {
          planId,
          selectedItemIds: assets.map((row) => row.id),
          signOnly: false,
          includeNativeGasSweep: true,
        };
        if (when === 'before review') emptyAccount();
        const review = await service.prepareMigrationNativeReview(third);
        if (when === 'before signing') emptyAccount();
        if (when === 'during the final build') {
          const update =
            api.serviceSend.updateUnsignedTx.getMockImplementation()!;
          api.serviceSend.updateUnsignedTx.mockImplementationOnce(
            async (args) => {
              emptyAccount();
              return update(args);
            },
          );
        }
        if (review.send.length) {
          const result = await service.executeMigrationPlan({
            ...third,
            nativeConfirmation: {
              reviewId: review.id,
              checks: review.required,
            },
          });
          if (when !== 'never') {
            expect(result.retainedNative).toMatchObject([
              { nativeSkipReason: 'nativeBalanceUnavailable' },
            ]);
            expect(
              result.retainedNative?.[0].approvedGrossBalance,
            ).toBeUndefined();
          }
        }
        expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(
          when === 'never' ? 3 : 2,
        );
        expect(review.send).toHaveLength(
          when === 'before scan' || when === 'before review' ? 0 : 1,
        );
        expect(rpc.mock.calls.map(([call]) => call.request.method)).toContain(
          'eth_getBalance',
        );
        expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(2)]);
      },
    );

    async function reserveReplenishedNative() {
      const { api, service, sourceWalletId, assets, emptyAccount, rpc } =
        await rescanAfterEvmSweeps();
      const { planId } = await service.prepareScannedAssetPreview({
        sourceWalletId,
        targetWalletId: 'hd-2',
        sourceAssets: [...assets, token],
      });
      const selectedItemIds = assets.map((row) => row.id);
      const params = { planId, signOnly: false, selectedItemIds };
      const batch = {
        ...params,
        selectedItemIds: [...selectedItemIds, token.id],
      };
      await service.selectMigrationItems(batch);
      await service.estimateMigrationPlanFees(batch);
      const run = await service.executeMigrationPlan({
        ...batch,
        approvedRiskIds: [token.id],
        includeNativeGasSweep: false,
      });
      expect(run.retainedNative).toHaveLength(1);
      return { api, service, params, emptyAccount, rpc };
    }

    it.each([false, true])(
      'rechecks a standalone native fee refresh after confirming the prior sweep (showProgress=%s)',
      async (showProgress) => {
        const { api, service, sourceWalletId, assets, emptyAccount } =
          await rescanAfterEvmSweeps();
        const { planId } = await service.buildMigrationPlan({
          sourceWalletId,
          targetWalletId: 'hd-2',
          sourceAssets: assets,
        });
        const review = await service.prepareMigrationNativeReview({
          planId,
          signOnly: false,
          selectedItemIds: assets.map((row) => row.id),
        });
        expect(review.send[0].approvedGrossBalance).toBe('0.5');
        emptyAccount();
        const fees = await service.refreshMigrationPlanQuotes({
          planId,
          signOnly: false,
          showProgress,
        });
        expect(fees?.readyItemCount).toBe(0);
        expect(fees?.items[0].approvedGrossBalance).toBeUndefined();
        expect(fees?.items[0].balanceParsed).toBe('0');
        expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
      },
    );

    it('rejects a post-build RPC head behind the latest token receipt', async () => {
      const { api, service, params, rpc } = await reserveReplenishedNative();
      const review = await service.prepareMigrationNativeReview(params);
      expect(review.send).toHaveLength(1);
      const read = rpc.getMockImplementation()!;
      let heads = 0;
      rpc.mockImplementation(async (args) => {
        const { method, params: values } = args.request;
        if (method === 'eth_getTransactionReceipt' && values[0] === mockTxid(3))
          return [
            Promise.resolve({ ...mockReceipt(values[0]), blockNumber: '0x65' }),
          ];
        if (method === 'eth_blockNumber') {
          heads += 1;
          return [Promise.resolve(heads === 1 ? '0x65' : '0x64')];
        }
        return read(args);
      });
      const result = await service.executeMigrationPlan({
        ...params,
        includeNativeGasSweep: true,
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      });
      expect(heads).toBe(2);
      expect(result.retainedNative).toMatchObject([
        { nativeSkipReason: 'nativeBalanceUnavailable' },
      ]);
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(3);
    });

    it('clears the approved amount when the token receipt balance is already zero before building', async () => {
      const { api, service, params, emptyAccount } =
        await reserveReplenishedNative();
      const review = await service.prepareMigrationNativeReview(params);
      expect(review.send[0].approvedGrossBalance).toBe('0.5');
      emptyAccount();
      const result = await service.executeMigrationPlan({
        ...params,
        includeNativeGasSweep: true,
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      });
      expect(result.retainedNative?.[0].approvedGrossBalance).toBeUndefined();
      expect(result.retainedNative?.[0].balanceParsed).toBe('0');
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(3);
    });

    it.each([
      'risk preview',
      'fee estimate',
      'silent refresh',
      'progress refresh',
    ])(
      'excludes a replenished balance spent before the retained native %s',
      async (when) => {
        const { api, service, params, emptyAccount, rpc } =
          await reserveReplenishedNative();
        if (when === 'risk preview') emptyAccount();
        const review = await service.prepareMigrationNativeReview({
          ...params,
          risksOnly: true,
        });
        if (when === 'risk preview') {
          expect(review.send).toEqual([]);
          expect(review.blocked).toMatchObject([
            {
              nativeSkipReason: 'nativeBalanceUnavailable',
              balanceParsed: '0',
              fiatValue: '0',
            },
          ]);
          expect(review.blocked[0].approvedGrossBalance).toBeUndefined();
          expect(
            await service.getMigrationPlan({
              planId: params.planId,
              nativeReviewId: review.id,
            }),
          ).toBeUndefined();
        } else {
          expect(review.send).toHaveLength(1);
          await service.selectMigrationItems({
            ...params,
            nativeConfirmation: {
              reviewId: review.id,
              checks: review.required,
            },
          });
          if (when === 'fee estimate') emptyAccount();
          let fees = await service.estimateMigrationPlanFees(params);
          if (when !== 'fee estimate') {
            expect(fees?.readyItemCount).toBe(1);
            expect(fees?.items[0].approvedGrossBalance).toBe('0.5');
            emptyAccount();
            fees = await service.refreshMigrationPlanQuotes({
              ...params,
              showProgress: when === 'progress refresh',
            });
          }
          expect(fees?.readyItemCount).toBe(0);
          expect(fees?.items[0].approvedGrossBalance).toBeUndefined();
          expect(fees?.items[0]).toMatchObject({
            nativeSkipReason: 'nativeBalanceUnavailable',
            balanceParsed: '0',
            fiatValue: '0',
          });
          rpc.mockImplementation(async (args) =>
            args.request.method === 'eth_getBalance'
              ? [Promise.resolve('0x6f05b59d3b20000')]
              : mockMigrationRpc(args),
          );
          const retry = await service.refreshMigrationPlanQuotes(params);
          expect(retry?.readyItemCount).toBe(1);
          expect(retry?.items[0].approvedGrossBalance).toBe('0.5');
        }
        expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(3);
      },
    );

    it.each([
      { networkId: 'evm--1', replenished: true, credits: [] },
      { networkId: 'evm--1', replenished: false, credits: [] },
      { networkId: aptos, replenished: true, credits: ['0.5'] },
      { networkId: aptos, replenished: false, credits: [] },
      { networkId: aptos, replenished: false, credits: ['0.01'] },
      {
        networkId: aptos,
        replenished: false,
        credits: ['0.01'],
        scanned: '0.2',
      },
      { networkId: aptos, replenished: true, credits: ['0.2'], scanned: '0.2' },
      {
        networkId: aptos,
        replenished: false,
        credits: ['0.01'],
        scanned: '0.2',
        recovered: true,
      },
      {
        networkId: aptos,
        replenished: true,
        credits: ['0.2'],
        scanned: '0.2',
        recovered: true,
      },
      { networkId: aptos, replenished: true, credits: ['0.25', '0.25'] },
      { networkId: aptos, replenished: false, credits: ['0.25'] },
      {
        networkId: aptos,
        replenished: false,
        credits: ['0.6'],
        debit: '0.1',
        fee: '0.001',
      },
      {
        networkId: aptos,
        replenished: true,
        credits: ['0.601'],
        debit: '0.1',
        fee: '0.001',
      },
      {
        networkId: aptos,
        replenished: false,
        credits: ['0.5'],
        debit: '0.489',
        fee: '0.001',
        failed: true,
      },
      {
        networkId: aptos,
        replenished: true,
        credits: ['0.501'],
        debit: '0.489',
        fee: '0.001',
        failed: true,
      },
      {
        networkId: aptos,
        replenished: false,
        credits: ['0.5'],
        debit: '0.489',
        fee: '0.001',
        spent: 'after scan',
      },
      {
        networkId: aptos,
        replenished: true,
        credits: ['0.5'],
        debit: '0.489',
        fee: '0.001',
        spent: 'after review',
      },
    ])(
      'requires evidence after the old receipt for a rescan on $networkId ($credits replenished=$replenished balance=$scanned recovered=$recovered failed=$failed spent=$spent)',
      async ({
        networkId,
        replenished,
        credits,
        debit,
        fee,
        scanned = '0.5',
        recovered = false,
        failed = false,
        spent,
      }) => {
        const {
          api,
          service,
          scan,
          sourceWalletId,
          sourceAddress,
          sourceAccountId,
        } = rescanNative(networkId);
        const first = await scan();
        const selectedItemIds = first.assets.map((row) => row.id);
        expect(selectedItemIds).toHaveLength(1);
        const plan = await service.buildMigrationPlan({
          sourceWalletId,
          targetWalletId: 'hd-2',
          sourceAssets: first.assets,
        });
        if (recovered) {
          api.serviceSend.signAndSendTransaction.mockResolvedValueOnce({
            txid: '',
          });
          api.serviceSend.reconcileMigrationBroadcast.mockResolvedValueOnce({
            status: 'broadcast',
            txid: mockTxid(1),
          });
        }
        await approveNative(
          service,
          {
            planId: plan.planId,
            signOnly: false,
            includeNativeGasSweep: true,
          },
          selectedItemIds,
        );
        api.serviceDApp.proxyRPCCall.mockImplementation(async (args) =>
          args.request.method === 'eth_getBalance'
            ? [Promise.resolve(replenished ? '0x6f05b59d3b20000' : '0x0')]
            : mockMigrationRpc(args),
        );
        const confirmed = {
          networkId,
          accountId: sourceAccountId,
          status: EDecodedTxStatus.Confirmed,
        };
        const receipt = (index: number, amount: string) => ({
          decodedTx: {
            ...confirmed,
            txid: mockTxid(index),
            updatedAt: index === 0 ? 99 : 100 + index,
            actions: [
              {
                assetTransfer: {
                  receives: [{ to: sourceAddress, isNative: true, amount }],
                },
              },
            ],
          },
        });
        const deposits = credits.map((value, index) =>
          receipt(index + 2, value),
        );
        let hasDebit = !!debit && !spent;
        Object.assign(api.serviceHistory, {
          fetchAccountOnChainHistory: async () => ({
            txs: [
              null,
              {
                decodedTx: {
                  ...confirmed,
                  txid: mockTxid(1),
                  updatedAt: 100,
                  actions: [],
                },
              },
              receipt(0, '0.5'), // Before the sweep.
              ...deposits,
              ...deposits, // Duplicate records cannot double the confirmed credit.
              ...(hasDebit
                ? [
                    {
                      decodedTx: {
                        ...confirmed,
                        status: failed
                          ? EDecodedTxStatus.Failed
                          : EDecodedTxStatus.Confirmed,
                        txid: mockTxid(9),
                        updatedAt: 109,
                        signer: sourceAddress,
                        totalFeeInNative: fee,
                        actions: [
                          {
                            assetTransfer: {
                              sends: [
                                {
                                  from: sourceAddress,
                                  isNative: true,
                                  amount: debit,
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ]
                : []),
            ],
          }),
        });
        const response = await api.serviceToken.fetchAccountTokens();
        response.tokens.map[''].balanceParsed = scanned;
        api.serviceToken.fetchAccountTokens.mockResolvedValue(response);
        const next = await service.buildMigrationPlan({
          sourceWalletId,
          targetWalletId: replenished && !recovered ? 'hd-2' : 'hd-3',
          sourceAssets: (await scan()).assets,
        });
        if (spent === 'after scan') hasDebit = true;
        const request = {
          planId: next.planId,
          selectedItemIds,
          signOnly: false,
        };
        const review = await service.prepareMigrationNativeReview(request);
        if (replenished) {
          expect(review.send).toMatchObject([
            { approvedGrossBalance: scanned },
          ]);
          expect(review.reconciled).toBeUndefined();
          if (spent === 'after review') {
            hasDebit = true;
            const result = await service.executeMigrationPlan({
              ...request,
              includeNativeGasSweep: true,
              nativeConfirmation: {
                reviewId: review.id,
                checks: review.required,
              },
            });
            expect(result.retainedNative).toMatchObject([
              { nativeSkipReason: 'nativeBalanceUnavailable' },
            ]);
          }
        } else {
          expect(review.send).toEqual([]);
          if (scanned === '0.5' && !spent) {
            expect(review.reconciled).toMatchObject([{ txid: mockTxid(1) }]);
          } else {
            expect(review.blocked).toMatchObject([
              { nativeSkipReason: 'nativeBalanceUnavailable' },
            ]);
          }
        }
        expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
      },
    );

    async function checkChangeInput(networkId: string, decimals: number) {
      const btc = networkId === 'btc--0' ? createBtcSweepFixture() : undefined;
      const coin = btc?.btcAsset ?? { ...native, networkId, decimals };
      const api = btc?.btcApi ?? createMockBackgroundApi();
      Object.assign(api.serviceSend, {
        buildDecodedTx: async () => ({
          nativeAmount: '0.499',
          totalFeeInNative: '0.001',
        }),
      });
      const { review, history, send } = await reviewAfterSweep(
        coin,
        [coin],
        api,
      );
      const receipt = (from: string, isOwn: boolean) => ({
        data: {
          networkId: coin.networkId,
          tx: mockTxid(1),
          status: EOnChainHistoryTxStatus.Success,
          sends: [{ from, isOwn, isNative: true, token: '' }],
        },
      });
      history
        .mockResolvedValueOnce(receipt('external', false))
        .mockResolvedValueOnce(receipt('change', true));
      expect((await review()).blocked[0]?.nativeSkipReason).toBe(
        'priorNativeUnresolved',
      );
      expect(await review()).toMatchObject({
        send: [],
        blocked: [],
        reconciled: [{ id: coin.id, txid: mockTxid(1) }],
      });
      expect(send).toHaveBeenCalledTimes(1);
    }

    it('accepts an owned BTC change input but holds an external input', async () => {
      await checkChangeInput('btc--0', 8);
    });

    it('checks ownership of ADA and ZEC change inputs', async () => {
      await checkChangeInput('ada--0', 6);
      await checkChangeInput('zec--0', 8);
    });

    it('interrupts Step 7 while reconciling an earlier native broadcast without accepting a late verdict', async () => {
      const { service, params, send, reconcile } = await setup([native]);
      send.mockImplementationOnce(async (args) => {
        markMigrationUncertain(String(args?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      await approveNative(service, params, [native.id]);
      const gate = Promise.withResolvers<{ status: string; txid: string }>();
      reconcile.mockReturnValueOnce(gate.promise);
      const request = { ...params, selectedItemIds: [native.id] };
      const interrupted = jest.fn();
      const preparing = service
        .prepareMigrationNativeReview(request)
        .catch(interrupted);
      await jest.advanceTimersByTimeAsync(0);
      expect(reconcile).toHaveBeenCalledTimes(1);
      await service.cancelMigration(params);
      await jest.advanceTimersByTimeAsync(0);
      expect(interrupted).toHaveBeenCalledTimes(1);
      gate.resolve({ status: 'broadcast', txid: mockTxid(8) });
      await preparing;
      reconcile.mockResolvedValueOnce({ status: 'unknown' });
      const fresh = await service.prepareMigrationNativeReview(request);
      expect(fresh.send).toEqual([]);
      expect(fresh.blocked[0].failureReason).toBe('uncertain');
      expect(reconcile).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('keeps an uncertain transfer out of ordinary failure consent, scoped by network and source, until its original record is resolved', async () => {
      const { service, params, send, rpc, reconcile } = await setup([
        token,
        native,
        otherNetwork,
        otherAccount,
      ]);
      send.mockImplementationOnce(async (args) => {
        markMigrationUncertain(String(args?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      const first = await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      expect(first.items[0].failureReason).toBe('uncertain');
      const request = {
        ...params,
        selectedItemIds: [native.id, otherNetwork.id, otherAccount.id],
      };
      reconcile.mockResolvedValue({ status: 'unknown' });
      const review = await service.prepareMigrationNativeReview(request);
      expect(review.failed).toHaveLength(0);
      expect(review.blocked).toMatchObject([
        { id: native.id, nativeSkipReason: 'priorTokenUnresolved' },
      ]);
      await expect(
        service.executeMigrationPlan({
          ...request,
          nativeConfirmation: {
            reviewId: review.id,
            checks: [...review.required, 'failed'],
          },
        }),
      ).rejects.toThrow();
      await service.executeMigrationPlan({
        ...request,
        selectedItemIds: review.send.map((row) => row.id),
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      });
      expect(send).toHaveBeenCalledTimes(3);
      expect(rpc).not.toHaveBeenCalled();
      reconcile.mockResolvedValue({ status: 'broadcast', txid: mockTxid(8) });
      const result = await approveNative(service, params, [native.id]);
      expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(8)]);
      expect(result.succeededCount).toBe(4);
      expect(send).toHaveBeenCalledTimes(4);
    });

    it('does not extend consent for an existing failed token to one that reverts after approval', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        secondToken,
        native,
      ]);
      send.mockRejectedValueOnce(new OneKeyLocalError('Rejected'));
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const request = { ...params, selectedItemIds: [native.id] };
      const review = await service.prepareMigrationNativeReview(request);
      expect(review.failed).toHaveLength(1);
      const execution = {
        ...request,
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      };
      rpc.mockResolvedValueOnce([
        Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
      ]);
      const blocked = await service.executeMigrationPlan(execution);
      expect(blocked.retainedNative).toMatchObject([
        { id: native.id, nativeSkipReason: 'priorTokenTransferFailed' },
      ]);
      expect(blocked.failedCount).toBe(2);
      expect(send).toHaveBeenCalledTimes(2);
      await expect(service.executeMigrationPlan(execution)).rejects.toThrow();
      const next = await service.prepareMigrationNativeReview(request);
      expect(next.failed).toHaveLength(2);
      await service.executeMigrationPlan({
        ...request,
        nativeConfirmation: { reviewId: next.id, checks: next.required },
      });
      expect(send).toHaveBeenCalledTimes(3);
    });

    it('polls across chains during serial signing and spends only one 15s idle budget on remaining groups', async () => {
      const fast = { ...otherNetwork, id: 'fast', networkId: 'evm--137' };
      const assets = [
        token,
        native,
        { ...token, id: 't2', networkId: otherNetwork.networkId },
        otherNetwork,
        fast,
      ];
      const { service, params, send, rpc } = await setup(assets);
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      send.mockClear();
      const slowSign = Promise.withResolvers<{ txid: string }>();
      send.mockReturnValueOnce(slowSign.promise);
      rpc.mockResolvedValue([Promise.resolve(null)]);
      const execution = approveNative(service, params, [
        native.id,
        otherNetwork.id,
        fast.id,
      ]);
      await jest.advanceTimersByTimeAsync(0);
      expect(new Set(rpc.mock.calls.map(([call]) => call.networkId))).toEqual(
        new Set(['evm--1', 'evm--10']),
      );
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]?.networkId).toBe(fast.networkId);
      await jest.advanceTimersByTimeAsync(18_000);
      expect(rpc.mock.calls.length).toBeGreaterThan(4);
      expect(send).toHaveBeenCalledTimes(1);
      slowSign.resolve({ txid: mockTxid(15) });
      await jest.advanceTimersByTimeAsync(14_999);
      expect((await service.getMigrationProgress()).phase).toBe(
        EKeylessMigrationPhase.Executing,
      );
      await jest.advanceTimersByTimeAsync(1);
      const result = await execution;
      expect(result.failedCount).toBe(0);
      expect(result.retainedNative).toHaveLength(2);
      expect(send).toHaveBeenCalledTimes(1);
      const calls = rpc.mock.calls.length;
      await jest.advanceTimersByTimeAsync(9000);
      expect(rpc).toHaveBeenCalledTimes(calls);
    });

    it('starts a ready chain while another RPC hangs and defers the next signature until the first completes', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        native,
        { ...token, id: 't2', networkId: otherNetwork.networkId },
        otherNetwork,
      ]);
      const first = await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const hash = first.items.find((row) => row.id === token.id)!.txid!;
      const hung = Promise.withResolvers<IMockRpcResult>();
      const signing = Promise.withResolvers<{ txid: string }>();
      rpc.mockImplementation((call) =>
        call.request.params[0] === hash
          ? Promise.resolve([hung.promise])
          : mockMigrationRpc(call),
      );
      send.mockClear().mockReturnValueOnce(signing.promise);
      const result = approveNative(service, params, [
        native.id,
        otherNetwork.id,
      ]);
      await jest.advanceTimersByTimeAsync(0);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]?.networkId).toBe(otherNetwork.networkId);
      hung.resolve(mockReceipt(hash));
      await jest.advanceTimersByTimeAsync(0);
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        rpc.mock.calls.filter(
          ([{ request }]) => request.method === 'eth_getBalance',
        ),
      ).toHaveLength(1);
      signing.resolve({ txid: mockTxid(8) });
      expect((await result).succeededCount).toBe(4);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0]?.networkId).toBe(native.networkId);
    });

    it.each([false, true])(
      'starts another chain immediately with a full pool of stalled tokens (multiple addresses: %s)',
      async (multiple) => {
        const accounts = multiple
          ? Array.from({ length: PROMISE_CONCURRENCY_LIMIT }, (_, i) => ({
              ...native,
              id: `native-${i}`,
              sourceAccountId: `${native.sourceAccountId}-${i}`,
              sourceAddress: mockAddress(100 + i),
            }))
          : [native];
        const stalled = Array.from(
          { length: PROMISE_CONCURRENCY_LIMIT },
          (_, i) => ({
            ...token,
            id: `slow-${i}`,
            tokenAddress: mockAddress(200 + i),
            sourceAccountId: accounts[i % accounts.length].sourceAccountId,
            sourceAddress: accounts[i % accounts.length].sourceAddress,
          }),
        );
        const { service, params, send, rpc } = await setup([
          ...stalled,
          ...accounts,
          { ...token, id: 'fast', networkId: otherNetwork.networkId },
          otherNetwork,
        ]);
        const first = await approveSelection(service, {
          ...params,
          includeNativeGasSweep: false,
        });
        expect(first.succeededCount).toBe(stalled.length + 1);
        const hung = Promise.withResolvers<IMockRpcResult>();
        rpc.mockImplementation((call) =>
          call.networkId === native.networkId
            ? Promise.resolve([hung.promise])
            : mockMigrationRpc(call),
        );
        send.mockClear();
        const result = approveNative(service, params, [
          ...accounts.map((coin) => coin.id),
          otherNetwork.id,
        ]);
        await jest.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0]?.networkId).toBe(otherNetwork.networkId);
        await jest.advanceTimersByTimeAsync(15_000);
        expect((await result).retainedNative).toMatchObject(
          accounts.map(({ id }) => ({
            id,
            nativeSkipReason: 'priorTokenPending',
          })),
        );
        hung.resolve(null);
      },
    );

    it.each([
      { count: 1, pendingFirst: false },
      { count: 60, pendingFirst: false },
      { count: 60, pendingFirst: true },
    ])(
      'fairly rechecks a pending fast chain at 3s with $count hung receipts (slow chain starts pending: $pendingFirst)',
      async ({ count, pendingFirst }) => {
        const slow = Array.from({ length: count }, (_, i) => ({
          ...token,
          id: `stalled-${i}`,
          tokenAddress: mockAddress(200 + i),
        }));
        const { service, params, rpc, send } = await setup([
          ...slow,
          native,
          { ...token, id: 'quick', networkId: otherNetwork.networkId },
          otherNetwork,
        ]);
        const submitted = await approveSelection(service, {
          ...params,
          includeNativeGasSweep: false,
        });
        expect(submitted.succeededCount).toBe(count + 1);
        send.mockClear();
        const times: number[] = [];
        let current = 0;
        let peak = 0;
        let slowStartsPending = pendingFirst;
        const hung = Promise.withResolvers<IMockRpcResult>();
        const start = Date.now();
        rpc.mockImplementation(async (call) => {
          if (call.request.method !== 'eth_getTransactionReceipt')
            return mockMigrationRpc(call);
          if (slowStartsPending && call.networkId === native.networkId) {
            slowStartsPending = false;
            return [Promise.resolve(null)];
          }
          current += 1;
          peak = Math.max(peak, current);
          if (call.networkId === native.networkId)
            return [
              hung.promise.finally(() => {
                current -= 1;
              }),
            ];
          times.push(Date.now() - start);
          current -= 1;
          if (times.length === 1) return [Promise.resolve(null)];
          return mockMigrationRpc(call);
        });
        const execution = approveNative(service, params, [
          native.id,
          otherNetwork.id,
        ]);
        await jest.advanceTimersByTimeAsync(2999);
        expect(times).toEqual([0]);
        expect(send).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        const rechecks = [...times];
        await jest.advanceTimersByTimeAsync(12_000);
        const final = await execution;
        expect(rechecks).toEqual([0, 3000]);
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0]?.networkId).toBe(otherNetwork.networkId);
        expect(final.retainedNative).toMatchObject([
          { id: native.id, nativeSkipReason: 'priorTokenPending' },
        ]);
        expect(peak).toBeLessThanOrEqual(PROMISE_CONCURRENCY_LIMIT);
        expect(Date.now() - start).toBe(15_000);
        // A second attempt must not allocate a second pool of hung requests.
        const again = service.prepareMigrationNativeReview({
          ...params,
          selectedItemIds: [native.id],
        });
        await jest.advanceTimersByTimeAsync(15_000);
        expect((await again).blocked[0].nativeSkipReason).toBe(
          'priorTokenPending',
        );
        expect(peak).toBeLessThanOrEqual(PROMISE_CONCURRENCY_LIMIT);
        hung.resolve(null);
        await jest.advanceTimersByTimeAsync(3000);
        expect(current).toBe(0);
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('admits another network’s UUID in the same review as a backlog of hanging lookups', async () => {
      const lost = Array.from(
        { length: PROMISE_CONCURRENCY_LIMIT + 3 },
        (_, index) => ({
          ...token,
          id: `lost-${index}`,
          tokenAddress: `0xLost${index}`,
        }),
      );
      const { service, params, send, reconcile } = await setup([
        ...lost,
        native,
        { ...token, id: 'fast', networkId: otherNetwork.networkId },
        otherNetwork,
      ]);
      send.mockImplementation(async (args) => {
        markMigrationUncertain(String(args?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const hung = Promise.withResolvers<{ status: string }>();
      reconcile.mockImplementation(
        async ({ networkId }: { networkId: string }) =>
          networkId === otherNetwork.networkId
            ? { status: 'notBroadcast' }
            : hung.promise,
      );
      const checking = service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [native.id, otherNetwork.id],
      });
      await jest.advanceTimersByTimeAsync(3000);
      const review = await checking;
      expect(review.send.map((row) => row.id)).toEqual([otherNetwork.id]);
      expect(review.blocked).toMatchObject([
        { id: native.id, nativeSkipReason: 'priorTokenUnresolved' },
      ]);
      expect(reconcile).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
      hung.resolve({ status: 'unknown' });
      await jest.advanceTimersByTimeAsync(0);
      expect(reconcile).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
    });

    it('shares the physical limit between outstanding UUID checks and receipts, then drains after settlement', async () => {
      const lost = Array.from(
        { length: PROMISE_CONCURRENCY_LIMIT + 3 },
        (_, i) => ({
          ...token,
          id: `lost-${i}`,
          tokenAddress: `0xLost${i}`,
        }),
      );
      const { service, params, rpc, send, reconcile } = await setup([
        ...lost,
        native,
        { ...token, id: 'quick', networkId: otherNetwork.networkId },
        { ...secondToken, id: 'quick-2', networkId: otherNetwork.networkId },
        otherNetwork,
      ]);
      const realSend = send.getMockImplementation()!;
      send.mockImplementation(async (args) => {
        if (args?.networkId === otherNetwork.networkId) return realSend(args);
        markMigrationUncertain(String(args?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const hung = Promise.withResolvers<{ status: string }>();
      reconcile.mockReturnValue(hung.promise);
      const review = () =>
        service.prepareMigrationNativeReview({
          ...params,
          selectedItemIds: [native.id],
        });
      const blocked = review();
      await jest.advanceTimersByTimeAsync(3000);
      expect((await blocked).blocked[0].nativeSkipReason).toBe(
        'priorTokenUnresolved',
      );
      const inFlight = reconcile.mock.calls.length;
      expect(inFlight).toBe(PROMISE_CONCURRENCY_LIMIT - 1);
      send.mockClear();
      const firstReceipt = Promise.withResolvers<IMockRpcResult>();
      const hashes: string[] = [];
      rpc.mockImplementation(async (call) => {
        if (call.request.method === 'eth_getTransactionReceipt') {
          hashes.push(call.request.params[0]);
          if (hashes.length === 1) return [firstReceipt.promise];
        }
        return mockMigrationRpc(call);
      });
      const execution = approveNative(service, params, [otherNetwork.id]);
      await jest.advanceTimersByTimeAsync(0);
      // There is only one slot left. The second receipt must wait for it.
      expect(hashes).toHaveLength(1);
      expect(send).not.toHaveBeenCalled();
      firstReceipt.resolve(mockReceipt(hashes[0]));
      await execution;
      expect(new Set(hashes).size).toBe(2);
      expect(send).toHaveBeenCalledTimes(1);
      hung.resolve({ status: 'unknown' });
      await jest.advanceTimersByTimeAsync(0);
      expect(reconcile).toHaveBeenCalledTimes(inFlight);
      reconcile.mockClear().mockResolvedValue({ status: 'notBroadcast' });
      expect((await review()).send.map((coin) => coin.id)).toEqual([native.id]);
      expect(reconcile).toHaveBeenCalledTimes(lost.length);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('keeps a slot for another network in the next batch after a slow chain poll hangs', async () => {
      const stalled = Array.from({ length: 60 }, (_, index) => ({
        ...token,
        id: `stalled-${index}`,
        tokenAddress: mockAddress(200 + index),
      }));
      const { service, params, rpc, send } = await setup([
        ...stalled,
        native,
        { ...token, id: 'quick', networkId: otherNetwork.networkId },
        otherNetwork,
      ]);
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const hung = Promise.withResolvers<IMockRpcResult>();
      const quickReads = jest.fn();
      let slowReads = 0;
      rpc.mockImplementation(async (call) => {
        if (call.request.method !== 'eth_getTransactionReceipt')
          return mockMigrationRpc(call);
        if (call.networkId === native.networkId) {
          slowReads += 1;
          return [slowReads === 1 ? Promise.resolve(null) : hung.promise];
        }
        quickReads();
        return mockMigrationRpc(call);
      });
      send.mockClear();
      const first = approveNative(service, params, [native.id]);
      await jest.advanceTimersByTimeAsync(15_000);
      expect((await first).retainedNative).toContainEqual(
        expect.objectContaining({
          id: native.id,
          nativeSkipReason: 'priorTokenPending',
        }),
      );
      const later = approveNative(service, params, [otherNetwork.id]);
      await jest.advanceTimersByTimeAsync(0);
      expect(quickReads).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]?.networkId).toBe(otherNetwork.networkId);
      expect(slowReads - 1).toBeLessThan(PROMISE_CONCURRENCY_LIMIT);
      expect((await later).retainedNative?.map((coin) => coin.id)).toEqual([
        native.id,
      ]);
      hung.resolve(null);
      await jest.advanceTimersByTimeAsync(15_000);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each(['sol--101', 'tron--0x2b6653dc', 'aptos--1'])(
      'checks a pending %s transaction before re-reading its balance and sending Max',
      async (networkId) => {
        const { service, params, history, fetchTokens, send, rpc } =
          await setup([token, native].map((row) => ({ ...row, networkId })));
        history.mockImplementationOnce(async ({ txid }) => ({
          data: {
            networkId,
            tx: txid,
            status: EOnChainHistoryTxStatus.Pending,
          },
        }));
        const execution = approveSelection(service, params);
        await jest.advanceTimersByTimeAsync(0);
        expect(history).toHaveBeenCalledWith(
          expect.objectContaining({
            networkId,
            accountId: token.sourceAccountId,
            txid: mockTxid(1),
            expectedAccountAddress: token.sourceAddress,
          }),
        );
        expect(send).toHaveBeenCalledTimes(1);
        expect(fetchTokens).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(3000);
        const result = await execution;
        expect(result.retainedNative).toHaveLength(0);
        expect(history).toHaveBeenCalledTimes(2);
        expect(fetchTokens.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
          history.mock.invocationCallOrder.at(-1)!,
        );
        expect(send.mock.invocationCallOrder[1]).toBeGreaterThan(
          fetchTokens.mock.invocationCallOrder.at(-1)!,
        );
        expect(rpc).not.toHaveBeenCalled();
      },
    );

    it.each([
      'failed',
      'wrong chain',
      'wrong transaction',
      'unsupported',
      'unreachable',
    ])(
      'retains the native coin on non-EVM %s results and never retries a broadcast token automatically',
      async (outcome) => {
        const networkId = 'sol--101';
        const { service, params, history, send } = await setup(
          [token, native].map((row) => ({ ...row, networkId })),
        );
        let status = EOnChainHistoryTxStatus.Success;
        let hold = 'priorTokenUnavailable';
        if (outcome === 'failed') {
          status = EOnChainHistoryTxStatus.Failed;
          hold = 'priorTokenTransferFailed';
        }
        if (outcome === 'unsupported')
          status = 'unknown' as EOnChainHistoryTxStatus;
        if (outcome === 'unreachable') {
          hold = 'priorTokenPending';
          history.mockRejectedValue(new OneKeyLocalError('Unavailable'));
        } else {
          history.mockImplementation(async ({ txid }) => ({
            data: {
              networkId: outcome === 'wrong chain' ? 'evm--1' : networkId,
              tx: outcome === 'wrong transaction' ? mockTxid(8) : txid,
              status,
            },
          }));
        }
        const execution = approveSelection(service, params);
        await jest.advanceTimersByTimeAsync(15_000);
        const result = await execution;
        expect(result.retainedNative).toMatchObject([
          {
            status: EKeylessMigrationItemStatus.Skipped,
            nativeSkipReason: hold,
          },
        ]);
        expect(result.failedCount).toBe(outcome === 'failed' ? 1 : 0);
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    const solOwner = '8qbHbw2BbbTHBW1sbeqakYXVKRQM8Ne7pLK7m6CVfeR';
    const solMint = 'CktRuQ2mttgRGkXJtyksdKHjUdc2C4TgDzyB98oEzy8';
    const splAta = 'BKbxqhBJfLZNgac5dEUesF1V5xRZSzxDkcpQBAy4c8sw';
    const token2022Ata = 'DB2rSUqWCtYs8BwzuLqJZK1DfqQ22eeudg4LBS1X6Urh';
    it.each([
      {
        chain: 'tron--0x2b6653dc',
        from: 'another',
        sender: 'another',
        allow: false,
      },
      { chain: 'sol--101', from: 'another', sender: 'another', allow: false },
      { chain: 'aptos--1', from: 'another', sender: 'another', allow: false },
      {
        chain: 'tron--0x2b6653dc',
        from: 'sponsor',
        sender: 'owner',
        allow: true,
      },
      {
        chain: 'sol--101',
        from: 'owner',
        sender: splAta,
        allow: true,
      },
      {
        chain: 'sol--101',
        from: 'owner',
        sender: 'token-account',
        allow: false,
      },
      { chain: 'sol--101', from: 'sponsor', sender: 'owner', allow: true },
      // SPL Token and Token-2022 associated accounts of the same owner/mint.
      {
        chain: 'sol--101',
        from: 'sponsor',
        sender: splAta,
        allow: true,
      },
      {
        chain: 'sol--101',
        from: 'sponsor',
        sender: token2022Ata,
        allow: true,
      },
    ])(
      'checks non-EVM source identity on $chain for $from / $sender',
      async ({ chain, from, sender, allow }) => {
        const owner = solOwner;
        const mint = solMint;
        const { service, params, history, send } = await setup(
          [{ ...token, tokenAddress: mint }, native].map((row) => ({
            ...row,
            sourceAddress: owner,
            networkId: chain,
          })),
        );
        history.mockImplementation(async ({ networkId, txid }) => ({
          data: {
            networkId,
            tx: txid,
            status: EOnChainHistoryTxStatus.Success,
            from: from === 'owner' ? owner : from,
            sends: [{ from: sender === 'owner' ? owner : sender, token: mint }],
          },
        }));
        const result = await approveSelection(service, params);
        expect(send).toHaveBeenCalledTimes(allow ? 2 : 1);
        expect(result.retainedNative).toMatchObject(
          allow
            ? []
            : [{ id: native.id, nativeSkipReason: 'priorTokenUnavailable' }],
        );
        expect(result.failedCount).toBe(0);
      },
    );

    describe.each(['tron--0x2b6653dc', 'sol--101', 'aptos--1'])(
      'mixed receipt on %s',
      (networkId) => {
        it.each([
          { extra: 'native', allow: false },
          { extra: 'other token', allow: false },
          { extra: 'native with token id', allow: false },
          { extra: 'unidentified', allow: false },
          { extra: 'payer is owner', allow: false },
          { extra: 'missing target', allow: false },
          { extra: 'sponsored', allow: true },
          ...(networkId === 'sol--101'
            ? [
                { extra: 'SPL', allow: true },
                { extra: 'Token-2022', allow: true },
                { extra: 'unrelated ATA', allow: false },
              ]
            : []),
        ])(
          'isolates the target transfer with $extra',
          async ({ extra, allow }) => {
            const { service, params, history, send } = await setup(
              [{ ...token, tokenAddress: solMint }, native].map((row) => ({
                ...row,
                sourceAddress: solOwner,
                networkId,
              })),
            );
            const validSources: Record<string, string> = {
              sponsored: solOwner,
              SPL: splAta,
              'Token-2022': token2022Ata,
            };
            const unrelated = {
              token:
                extra === 'native with token id'
                  ? solMint
                  : solMint.toLowerCase(),
              isNative: extra.startsWith('native'),
              from: extra === 'unrelated ATA' ? splAta : solOwner,
            };
            if (extra === 'native' || extra === 'unidentified')
              unrelated.token = '';
            if (allow) unrelated.from = 'other-owner';
            const target = {
              token: solMint,
              isNative: false,
              from: validSources[extra] ?? 'other-owner',
            };
            history.mockImplementation(async ({ txid }) => ({
              data: {
                networkId,
                tx: txid,
                status: EOnChainHistoryTxStatus.Success,
                from: extra === 'payer is owner' ? solOwner : 'sponsor',
                sends:
                  extra === 'missing target'
                    ? [unrelated]
                    : [unrelated, target],
              },
            }));
            const result = await approveSelection(service, params);
            expect(send).toHaveBeenCalledTimes(allow ? 2 : 1);
            expect(result.retainedNative).toMatchObject(
              allow
                ? []
                : [
                    {
                      id: native.id,
                      nativeSkipReason: 'priorTokenUnavailable',
                    },
                  ],
            );
            expect(result.failedCount).toBe(0);
          },
        );
      },
    );

    it.each(['gasAccount', 'tronRentalOffer'])(
      'requires a successful token receipt before sweeping with %s',
      async (kind) => {
        const api = createMockBackgroundApi();
        const fees = await api.serviceGas.estimateFee();
        const tron = kind === 'tronRentalOffer';
        const networkId = tron ? 'tron--0x2b6653dc' : native.networkId;
        api.serviceGas.estimateFee.mockImplementation(async () =>
          tron
            ? {
                ...fees,
                common: {
                  ...fees.common,
                  feeDecimals: 6,
                  nativeDecimals: 6,
                  nativeSymbol: 'TRX',
                  feeSymbol: 'TRX',
                },
                gas: [],
                feeTron: [{ originalFee: 100_000 }],
                tronResourceRental: {},
              }
            : {
                ...fees,
                payer: 'gasAccount',
                gasAccountQuote: {
                  quoteId: 'ticket',
                  maxFee: '0.003',
                  expiresAt: Date.now() + 60_000,
                },
              },
        );
        const { service, params, rpc, history, send } = await setup(
          [token, native].map((row) => ({ ...row, networkId })),
          api,
        );
        if (tron)
          history.mockResolvedValue({
            data: {
              networkId,
              tx: mockTxid(1),
              status: EOnChainHistoryTxStatus.Failed,
            },
          });
        else
          rpc.mockResolvedValueOnce([
            Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
          ]);
        const result = await approveSelection(service, params);
        expect(result.items[0]).toMatchObject(
          tron
            ? { payer: 'user', estimatedFeeNative: '0.1' }
            : { payer: 'gasAccount' },
        );
        expect(tron ? history : rpc).toHaveBeenCalledTimes(1);
        expect(result.retainedNative).toMatchObject([
          { nativeSkipReason: 'priorTokenTransferFailed' },
        ]);
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('keeps a newly failed token blocked across pause and resume even if another failure was approved', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        secondToken,
        native,
        otherNetwork,
      ]);
      send.mockRejectedValueOnce(new OneKeyLocalError('Rejected'));
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const signing = Promise.withResolvers<{ txid: string }>();
      send.mockReturnValueOnce(signing.promise);
      rpc.mockResolvedValueOnce([
        Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
      ]);
      const executing = approveNative(service, params, [
        native.id,
        otherNetwork.id,
      ]);
      await jest.advanceTimersByTimeAsync(0);
      expect(send).toHaveBeenCalledTimes(3);
      await service.pauseMigration(params);
      signing.resolve({ txid: mockTxid(3) });
      const paused = await executing;
      expect(paused.phase).toBe(EKeylessMigrationPhase.Paused);
      const resumed = await service.executeMigrationPlan({
        ...params,
        selectedItemIds: paused.runItemIds,
      });
      expect(resumed.retainedNative).toMatchObject([
        { id: native.id, nativeSkipReason: 'priorTokenTransferFailed' },
      ]);
      expect(resumed.failedCount).toBe(2);
      expect(send).toHaveBeenCalledTimes(3);
    });

    it('uses a slow receipt within the shared deadline and does not reset the timeout after a group finishes', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        native,
        { ...token, id: 't2', networkId: otherNetwork.networkId },
        otherNetwork,
      ]);
      const first = await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const hash = first.items.find((row) => row.id === token.id)!.txid!;
      const slow = Promise.withResolvers<IMockRpcResult>();
      rpc.mockImplementation(async (call) => {
        if (call.request.method !== 'eth_getTransactionReceipt')
          return mockMigrationRpc(call);
        return [
          call.networkId === native.networkId
            ? slow.promise
            : Promise.resolve(null),
        ];
      });
      const log = jest.spyOn(
        defaultLogger.wallet.keylessMigration,
        'sweepConfirmationFinished',
      );
      try {
        const execution = approveNative(service, params, [
          native.id,
          otherNetwork.id,
        ]);
        await jest.advanceTimersByTimeAsync(9000);
        expect(send).toHaveBeenCalledTimes(2);
        slow.resolve(mockReceipt(hash));
        await jest.advanceTimersByTimeAsync(5999);
        expect(log.mock.calls).toEqual([
          [expect.objectContaining({ stage: 'review', held: 0 })],
        ]);
        expect(send).toHaveBeenCalledTimes(3);
        await jest.advanceTimersByTimeAsync(1);
        const result = await execution;
        expect(result.retainedNative).toMatchObject([
          { id: otherNetwork.id, nativeSkipReason: 'priorTokenPending' },
        ]);
        expect(log.mock.calls).toEqual([
          [expect.objectContaining({ stage: 'review', held: 0 })],
          [
            {
              planId: params.planId,
              stage: 'execution',
              status: 'completed',
              checked: 2,
              held: 1,
              reverted: 0,
              durationMs: 15_000,
            },
          ],
        ]);
      } finally {
        log.mockRestore();
      }
    });

    it('logs only this interrupted batch’s retained coins after another coin is submitted', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        native,
        otherNetwork,
        otherAccount,
      ]);
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const log = jest.spyOn(
        defaultLogger.wallet.keylessMigration,
        'sweepConfirmationFinished',
      );
      const gate = Promise.withResolvers<IMockRpcResult>();
      rpc.mockResolvedValueOnce([gate.promise]);
      send.mockClear();
      const execution = approveNative(service, params, [
        native.id,
        otherNetwork.id,
      ]);
      await jest.advanceTimersByTimeAsync(0);
      expect(send).toHaveBeenCalledTimes(1);
      await service.pauseMigration(params);
      const stopped = await execution;
      expect(new Set(stopped.retainedNative?.map((row) => row.id))).toEqual(
        new Set([native.id, otherAccount.id]),
      );
      expect(log).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          stage: 'execution',
          status: 'interrupted',
          checked: 2,
          held: 1,
        }),
      );
      gate.resolve(mockReceipt(mockTxid(1)));
      await jest.advanceTimersByTimeAsync(15_000);
      expect(send).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledTimes(2);
    });

    it.each(['pause', 'cancel'])(
      'immediately stops a pending non-EVM history read on %s and ignores its late result',
      async (action) => {
        const networkId = 'sol--101';
        const { service, params, send, history } = await setup(
          [token, native].map((row) => ({ ...row, networkId })),
        );
        const gate =
          Promise.withResolvers<Awaited<ReturnType<typeof history>>>();
        history.mockReturnValueOnce(gate.promise);
        const log = jest.spyOn(
          defaultLogger.wallet.keylessMigration,
          'sweepConfirmationFinished',
        );
        const execution = approveSelection(service, params);
        await jest.advanceTimersByTimeAsync(0);
        expect(history).toHaveBeenCalledTimes(1);
        if (action === 'pause') await service.pauseMigration(params);
        else await service.cancelMigration(params);
        const stopped = await execution;
        expect(stopped.retainedNative?.map((item) => item.id)).toEqual([
          native.id,
        ]);
        expect(log).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            stage: 'execution',
            status: 'interrupted',
            checked: 1,
            held: 1,
          }),
        );
        expect(stopped.phase).toBe(
          action === 'pause'
            ? EKeylessMigrationPhase.Paused
            : EKeylessMigrationPhase.Cancelled,
        );
        gate.resolve({
          data: {
            networkId,
            tx: mockTxid(1),
            status: EOnChainHistoryTxStatus.Failed,
          },
        });
        await jest.advanceTimersByTimeAsync(20_000);
        expect(history).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(1);
        expect((await service.getMigrationProgress()).failedCount).toBe(0);
      },
    );

    it.each([
      ['pause', 'fee'],
      ['cancel', 'fee'],
      ['pause', 'build'],
      ['cancel', 'build'],
    ])(
      'stops on %s during the final native %s request, even if the read outlives a resume',
      async (action, step) => {
        const api = createMockBackgroundApi();
        const { service, params, send } = await setup([native], api);
        const request = { ...params, selectedItemIds: [native.id] };
        const review = await service.prepareMigrationNativeReview(request);
        const gate = Promise.withResolvers<void>();
        const { estimateFee } = api.serviceGas;
        const { buildUnsignedTx, updateUnsignedTx } = api.serviceSend;
        const started = jest.fn();
        if (step === 'fee') {
          const fee = await estimateFee();
          estimateFee.mockImplementationOnce(async () => {
            started();
            await gate.promise;
            return fee;
          });
        } else {
          const build = buildUnsignedTx.getMockImplementation()!;
          // The fee estimator also builds a transaction before the final build.
          buildUnsignedTx
            .mockImplementationOnce(build)
            .mockImplementationOnce(async (args) => {
              started();
              await gate.promise;
              return build(args);
            });
        }
        const finished = jest.fn();
        const execution = service
          .executeMigrationPlan({
            ...request,
            nativeConfirmation: {
              reviewId: review.id,
              checks: review.required,
            },
          })
          .then(finished);
        await jest.advanceTimersByTimeAsync(0);
        expect(started).toHaveBeenCalledTimes(1);
        if (action === 'pause') await service.pauseMigration(params);
        else await service.cancelMigration(params);
        await jest.advanceTimersByTimeAsync(0);
        expect(finished).toHaveBeenCalledWith(
          expect.objectContaining({
            phase:
              action === 'pause'
                ? EKeylessMigrationPhase.Paused
                : EKeylessMigrationPhase.Cancelled,
          }),
        );
        await execution;
        expect(send).not.toHaveBeenCalled();
        if (action === 'pause') await service.executeMigrationPlan(request);
        const sent = action === 'pause' ? 1 : 0;
        expect(send).toHaveBeenCalledTimes(sent);
        gate.resolve();
        await jest.advanceTimersByTimeAsync(0);
        expect(updateUnsignedTx).toHaveBeenCalledTimes(sent);
        expect(send).toHaveBeenCalledTimes(sent);
      },
    );

    it.each([
      {
        evidence: 'a matching Transfer',
        logs: [mockTransferLog()],
        balance: undefined,
        allow: true,
      },
      {
        evidence: 'no logs and a zero balance',
        logs: [],
        balance: mockTxid(0),
        allow: true,
      },
      {
        evidence: 'no logs and an unchanged balance',
        logs: [],
        balance: mockTxid(10),
        allow: false,
      },
      {
        evidence: 'an unavailable balance',
        logs: undefined,
        balance: undefined,
        allow: false,
      },
      {
        evidence: 'an empty call result',
        logs: [],
        balance: '0x',
        allow: false,
      },
    ])(
      'checks ERC-20 sweep evidence for a successful receipt with $evidence',
      async ({ logs, balance, allow }) => {
        const { service, params, rpc, send } = await setup([
          { ...token, balance: '10', balanceParsed: '10', decimals: 0 },
          native,
        ]);
        rpc.mockImplementation(async (call) => {
          const { method, params: values } = call.request;
          if (method === 'eth_getTransactionReceipt')
            return [Promise.resolve({ ...mockReceipt(values[0]), logs })];
          if (method === 'eth_call') {
            if (balance === undefined)
              throw new OneKeyLocalError('RPC unavailable');
            return [Promise.resolve(balance)];
          }
          return mockMigrationRpc(call);
        });

        const result = await approveSelection(service, params);
        const calls = rpc.mock.calls.filter(
          ([{ request }]) => request.method === 'eth_call',
        );
        expect(calls).toHaveLength(logs?.length ? 0 : 1);
        if (!logs?.length) {
          expect(calls[0][0].request.params).toEqual([
            {
              to: token.tokenAddress,
              data: `0x70a08231${mockSourceAddress.slice(2).toLowerCase().padStart(64, '0')}`,
            },
            '0x64',
          ]);
        }
        expect(result.failedCount).toBe(0);
        expect(result.items[0]).toMatchObject({
          id: token.id,
          status: EKeylessMigrationItemStatus.Succeeded,
          txid: mockTxid(1),
        });
        expect(send).toHaveBeenCalledTimes(allow ? 2 : 1);
        if (allow) {
          expect(result.succeededCount).toBe(2);
        } else {
          expect(result.retainedNative).toMatchObject([
            { id: native.id, nativeSkipReason: 'priorTokenUnavailable' },
          ]);
          const review = await service.prepareMigrationNativeReview({
            ...params,
            selectedItemIds: [native.id],
          });
          expect(review).toMatchObject({
            send: [],
            failed: [],
            blocked: [{ nativeSkipReason: 'priorTokenUnavailable' }],
          });
          expect(send).toHaveBeenCalledTimes(1);
        }
      },
    );

    it('rejects unrelated, removed, malformed and zero-value ERC-20 logs as sweep evidence', async () => {
      const { service, params, rpc, send } = await setup();
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      const log = mockTransferLog();
      const [topic, from, to] = log.topics;
      const logs = [
        null,
        mockTransferLog(mockOtherTokenAddress),
        { ...log, topics: [mockTxid(1), from, to] },
        { ...log, topics: [topic, to, to] },
        { ...log, topics: [topic, from, from] },
        { ...log, topics: [topic, from, to, mockTxid(1)] },
        { ...log, data: mockTxid(0) },
        { ...log, data: '0x1' },
        { ...log, removed: true },
        { ...log, transactionHash: mockTxid(2) },
      ];
      rpc
        .mockResolvedValueOnce([
          Promise.resolve({ ...mockReceipt(mockTxid(1)), logs }),
        ])
        .mockResolvedValueOnce([Promise.resolve(mockTxid(1))]);
      const review = await service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [native.id],
      });
      expect(review).toMatchObject({
        send: [],
        failed: [],
        blocked: [{ nativeSkipReason: 'priorTokenUnavailable' }],
      });
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('keeps an unverified token on hold alongside a different token that reverted', async () => {
      const { service, params, rpc, send } = await setup([
        token,
        secondToken,
        native,
      ]);
      rpc.mockImplementation(async ({ request }) => {
        if (request.method === 'eth_call')
          return [Promise.resolve(mockTxid(1))];
        if (request.method !== 'eth_getTransactionReceipt')
          throw new OneKeyLocalError('Unexpected balance read');
        const [txid] = request.params;
        const status = txid === mockTxid(1) ? '0x1' : '0x0';
        return [Promise.resolve({ ...mockReceipt(txid, status), logs: [] })];
      });
      const result = await approveSelection(service, params);
      expect(result).toMatchObject({
        failedCount: 1,
        items: [
          { id: token.id, status: EKeylessMigrationItemStatus.Succeeded },
          {
            id: secondToken.id,
            errorMessage: EKeylessMigrationConfirmationError.Reverted,
          },
          { id: native.id, nativeSkipReason: 'priorTokenUnavailable' },
        ],
      });
      const review = await service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [native.id],
      });
      expect(review.send).toEqual([]);
      expect(review.blocked[0].nativeSkipReason).toBe('priorTokenUnavailable');
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('sends all tokens first and only uses the confirmed balance after every matching receipt succeeds', async () => {
      const { service, params, send, rpc, fetchTokens, getAddress } =
        await setup([token, secondToken, native]);
      rpc.mockResolvedValueOnce([Promise.resolve(null)]);
      const execution = approveSelection(service, params);
      await jest.advanceTimersByTimeAsync(0);
      expect(send).toHaveBeenCalledTimes(2);
      expect(rpc.mock.invocationCallOrder[0]).toBeGreaterThan(
        send.mock.invocationCallOrder[1],
      );
      expect((await service.getMigrationProgress()).items[2].status).toBe(
        EKeylessMigrationItemStatus.Confirming,
      );
      expect(
        rpc.mock.calls.every(
          ([{ request }]) => request.method === 'eth_getTransactionReceipt',
        ),
      ).toBe(true);
      const initialChecks = rpc.mock.calls.length;
      await jest.advanceTimersByTimeAsync(2999);
      expect(rpc).toHaveBeenCalledTimes(initialChecks);
      await jest.advanceTimersByTimeAsync(1);
      const result = await execution;
      expect(result.succeededCount).toBe(3);
      expect(send).toHaveBeenCalledTimes(3);
      const receipts = rpc.mock.calls.filter(
        ([{ request }]) => request.method === 'eth_getTransactionReceipt',
      );
      expect(receipts.map(([{ request }]) => request.params[0])).toEqual(
        expect.arrayContaining([mockTxid(1), mockTxid(2)]),
      );
      expect(rpc).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkId: native.networkId,
          request: expect.objectContaining({
            method: 'eth_getBalance',
            params: [native.sourceAddress, '0x65'],
          }),
        }),
      );
      const readBalance = rpc.mock.invocationCallOrder.at(-1)!;
      expect(getAddress.mock.invocationCallOrder[0]).toBeLessThan(readBalance);
      expect(getAddress.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
        readBalance,
      );
      expect(fetchTokens).toHaveBeenCalledTimes(1);
      expect(result.items[2].balanceParsed).toBe('0.489');
    });

    it.each([
      {
        mode: 'simulation',
        assets: [token, native],
        signOnly: true,
        sweep: true,
      },
      { mode: 'native only', assets: [native], signOnly: false, sweep: true },
      {
        mode: 'retained native',
        assets: [token, native],
        signOnly: false,
        sweep: false,
      },
      {
        mode: 'non-EVM',
        assets: [token, native].map((asset) => ({
          ...asset,
          networkId: 'sol--101',
        })),
        signOnly: false,
        sweep: true,
      },
    ])(
      'does not request EVM receipts for $mode',
      async ({ assets, signOnly, sweep }) => {
        const { service, params, rpc, fetchTokens, history } =
          await setup(assets);
        const result = await approveSelection(service, {
          ...params,
          signOnly,
          includeNativeGasSweep: sweep,
        });
        expect(result.succeededCount).toBe(sweep ? assets.length : 1);
        expect(rpc).not.toHaveBeenCalled();
        expect(history).toHaveBeenCalledTimes(
          assets[0].networkId === 'sol--101' ? 1 : 0,
        );
        expect(fetchTokens).toHaveBeenCalledTimes(sweep ? 2 : 0);
      },
    );

    it('keeps a pending token blocking its source even if a sibling reverts', async () => {
      const { service, params, rpc, send } = await setup([
        token,
        secondToken,
        native,
        otherNetwork,
      ]);
      await approveSelection(service, {
        ...params,
        includeNativeGasSweep: false,
      });
      rpc
        .mockResolvedValueOnce([
          Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
        ])
        .mockResolvedValue([Promise.resolve(null)]);
      const emit = jest.spyOn(appEventBus, 'emit');
      const checking = service.prepareMigrationNativeReview({
        ...params,
        selectedItemIds: [native.id, otherNetwork.id],
        reviewRequestId: 'mixed',
      });
      await jest.advanceTimersByTimeAsync(15_000);
      expect(await checking).toMatchObject({
        send: [{ id: otherNetwork.id }],
        blocked: [{ id: native.id, nativeSkipReason: 'priorTokenPending' }],
        failed: [],
      });
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.KeylessMigrationTokenConfirmations,
        { reviewRequestId: 'mixed', remaining: 1 },
      );
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('logs a held sweep when the final balance is unavailable after all receipts succeeded', async () => {
      const { service, params, rpc, send } = await setup();
      rpc.mockImplementation(async (call) => {
        if (call.request.method === 'eth_getBalance')
          throw new OneKeyLocalError('balance unavailable');
        return mockMigrationRpc(call);
      });
      const log = jest.spyOn(
        defaultLogger.wallet.keylessMigration,
        'sweepConfirmationFinished',
      );
      try {
        const final = await approveSelection(service, params);
        expect(final.retainedNative).toMatchObject([
          { nativeSkipReason: 'nativeBalanceUnavailable' },
        ]);
        expect(send).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ stage: 'execution', held: 1, checked: 1 }),
        );
      } finally {
        log.mockRestore();
      }
    });

    it('retains gas after a revert, lets other groups finish, and retries only the reverted token and its sweep', async () => {
      const { service, params, send, rpc } = await setup([
        token,
        secondToken,
        native,
        otherNetwork,
        otherAccount,
      ]);
      rpc.mockImplementation(async (call) =>
        call.request.params[0] === mockTxid(2)
          ? [Promise.resolve(mockReceipt(mockTxid(2), '0x0'))]
          : mockMigrationRpc(call),
      );
      const result = await approveSelection(service, params);
      expect(result).toMatchObject({
        succeededCount: 3,
        failedCount: 1,
        skippedCount: 1,
        items: [
          { id: token.id, status: EKeylessMigrationItemStatus.Succeeded },
          {
            id: secondToken.id,
            status: EKeylessMigrationItemStatus.Failed,
            errorMessage: EKeylessMigrationConfirmationError.Reverted,
          },
          {
            id: native.id,
            status: EKeylessMigrationItemStatus.Skipped,
            nativeSkipReason: 'priorTokenTransferFailed',
          },
          {
            id: otherNetwork.id,
            status: EKeylessMigrationItemStatus.Succeeded,
          },
          {
            id: otherAccount.id,
            status: EKeylessMigrationItemStatus.Succeeded,
          },
        ],
      });
      expect(send).toHaveBeenCalledTimes(4);
      expect(
        rpc.mock.calls.every(
          ([{ request }]) => request.method === 'eth_getTransactionReceipt',
        ),
      ).toBe(true);
      const tokenResult = await retryTokens(service, params);
      expect(tokenResult.succeededCount).toBe(4);
      expect(send).toHaveBeenCalledTimes(5);
      const retry = await approveNative(service, params, [native.id]);
      expect(retry.succeededCount).toBe(5);
      expect(
        send.mock.calls.slice(4).map(([call]) => call?.unsignedTx),
      ).toMatchObject([
        { encodedTx: { tokenAddress: secondToken.tokenAddress } },
        { encodedTx: { tokenAddress: native.tokenAddress } },
      ]);
    });

    it.each([
      { reason: 'timeout', receipt: null },
      { reason: 'unreachable RPC', receipt: null },
      { reason: 'hanging RPC', receipt: null },
      { reason: 'mismatched transaction', receipt: mockReceipt(mockTxid(9)) },
      {
        reason: 'missing hash',
        receipt: { status: '0x1', blockNumber: '0x64' },
      },
      {
        reason: 'missing block',
        receipt: { transactionHash: mockTxid(1), status: '0x1' },
      },
      { reason: 'invalid status', receipt: mockReceipt(mockTxid(1), '0x2') },
    ])(
      'keeps the broadcast token on $reason and retries the sweep without resending the token',
      async ({ receipt, reason }) => {
        const { service, params, send, rpc } = await setup([
          token,
          native,
          otherNetwork,
        ]);
        const pending = Promise.withResolvers<IMockRpcResult>();
        const log = jest.spyOn(
          defaultLogger.wallet.keylessMigration,
          'evmReceiptRpcFailed',
        );
        if (reason === 'hanging RPC') {
          rpc.mockResolvedValue([pending.promise]);
        } else if (reason === 'unreachable RPC') {
          rpc.mockRejectedValue(
            Object.assign(new Error(`RPC failed for ${native.sourceAddress}`), {
              name: native.sourceAddress,
              code: 'ETIMEDOUT',
              response: { params: [mockTxid(1)] },
            }),
          );
        } else {
          rpc.mockResolvedValue([Promise.resolve(receipt)]);
        }
        const execution = approveSelection(service, params);
        if (receipt === null) {
          await jest.advanceTimersByTimeAsync(14_999);
          expect(send).toHaveBeenCalledTimes(2);
          expect((await service.getMigrationProgress()).items[1].status).toBe(
            EKeylessMigrationItemStatus.Confirming,
          );
          await jest.advanceTimersByTimeAsync(1);
        }
        const result = await execution;
        if (reason === 'hanging RPC') {
          pending.resolve(mockReceipt(mockTxid(1)));
          await jest.advanceTimersByTimeAsync(3000);
        }
        if (receipt) expect(rpc).toHaveBeenCalledTimes(1);
        if (reason === 'unreachable RPC') {
          expect(rpc.mock.calls.length).toBeGreaterThan(1);
          expect(log.mock.calls).toStrictEqual([
            [
              {
                networkId: native.networkId,
                errorName: '[redacted]',
                errorCode: 'ETIMEDOUT',
              },
            ],
          ]);
        } else {
          expect(log).not.toHaveBeenCalled();
        }
        expect(result.items).toMatchObject([
          {
            id: token.id,
            status: EKeylessMigrationItemStatus.Succeeded,
            txid: mockTxid(1),
          },
          {
            id: native.id,
            status: EKeylessMigrationItemStatus.Skipped,
            nativeSkipReason: receipt
              ? 'priorTokenUnavailable'
              : 'priorTokenPending',
            errorMessage: receipt
              ? EKeylessMigrationConfirmationError.Unavailable
              : EKeylessMigrationConfirmationError.Timeout,
          },
          {
            id: otherNetwork.id,
            status: EKeylessMigrationItemStatus.Succeeded,
          },
        ]);
        expect(result.failedCount).toBe(0);
        expect(result.retainedNative).toEqual([
          expect.objectContaining({
            id: native.id,
            status: EKeylessMigrationItemStatus.Skipped,
            nativeSkipReason: receipt
              ? 'priorTokenUnavailable'
              : 'priorTokenPending',
          }),
        ]);
        expect(send).toHaveBeenCalledTimes(2);
        expect(
          rpc.mock.calls.every(
            ([{ request }]) => request.method === 'eth_getTransactionReceipt',
          ),
        ).toBe(true);
        rpc.mockClear().mockImplementation(mockMigrationRpc);
        const retry = await approveNative(service, params, [native.id]);
        expect(retry.succeededCount).toBe(3);
        expect(send).toHaveBeenCalledTimes(3);
        expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(1)]);
      },
    );

    it.each([
      'missing txid',
      'unavailable latest balance',
      'lagging node',
      'changed address before read',
      'changed address after read',
    ])('does not sweep on %s', async (reason) => {
      const { service, params, send, rpc, fetchTokens, getAddress } =
        await setup();
      if (reason === 'missing txid') {
        send.mockResolvedValueOnce({ txid: '' });
      } else if (reason === 'lagging node') {
        rpc
          .mockResolvedValueOnce([Promise.resolve(mockReceipt(mockTxid(1)))])
          .mockResolvedValueOnce([Promise.resolve('0x63')]);
      } else if (reason === 'changed address before read') {
        getAddress.mockResolvedValue('0xOtherAccount');
      } else if (reason === 'changed address after read') {
        getAddress
          .mockResolvedValueOnce(native.sourceAddress)
          .mockResolvedValue('0xOtherAccount');
      } else {
        rpc
          .mockResolvedValueOnce([Promise.resolve(mockReceipt(mockTxid(1)))])
          .mockResolvedValueOnce([Promise.resolve('0x65')])
          .mockRejectedValueOnce(new OneKeyLocalError('RPC unavailable'));
      }
      const result = await approveSelection(service, params);
      if (reason === 'missing txid') {
        expect(result.items[0].failureReason).toBe('uncertain');
        expect(result.retainedNative?.[0].nativeSkipReason).toBe(
          'priorTokenUnresolved',
        );
        expect(send).toHaveBeenCalledTimes(1);
        return;
      }
      expect(result.items.map(({ status }) => status)).toEqual([
        EKeylessMigrationItemStatus.Succeeded,
        EKeylessMigrationItemStatus.Skipped,
      ]);
      expect(result.items[1].errorMessage).toBe(
        EKeylessMigrationConfirmationError.BalanceUnavailable,
      );
      expect(send).toHaveBeenCalledTimes(1);
      expect(fetchTokens).toHaveBeenCalledTimes(1);
    });

    it.each(['pause', 'cancel'])(
      'does not sweep when the user requests %s while waiting',
      async (action) => {
        const { service, params, send, rpc } = await setup();
        const pending = Promise.withResolvers<IMockRpcResult>();
        rpc.mockResolvedValueOnce([pending.promise]);
        const execution = approveSelection(service, params);
        await jest.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenCalledTimes(1);
        if (action === 'pause') await service.pauseMigration(params);
        else await service.cancelMigration(params);
        const result = await execution;
        pending.resolve(mockReceipt(mockTxid(1)));
        await jest.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenCalledTimes(1);
        if (action === 'pause') {
          expect(result.phase).toBe(EKeylessMigrationPhase.Paused);
          expect(result.items[1].status).toBe(
            EKeylessMigrationItemStatus.Ready,
          );
          const resumed = await approveSelection(service, params);
          expect(resumed.succeededCount).toBe(2);
          expect(rpc.mock.calls[1][0].request.params).toEqual([mockTxid(1)]);
          expect(send).toHaveBeenCalledTimes(2);
        } else {
          expect(result.phase).toBe(EKeylessMigrationPhase.Cancelled);
          expect(result.items[1].status).toBe(
            EKeylessMigrationItemStatus.Skipped,
          );
        }
      },
    );
  });

  describe('sequential execution', () => {
    async function setupQueue(nativeOnly = false) {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.buildMigrationPlan({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        sourceAssets: [
          makeAsset({
            id: 'token',
            tokenAddress: mockTokenAddress,
            isNative: false,
            isNativeMaxSweep: false,
            symbol: 'USDT',
            ...(nativeOnly
              ? {
                  id: 'third-network',
                  networkId: 'evm--137',
                  isNative: true,
                  isNativeMaxSweep: true,
                  tokenAddress: '',
                  symbol: 'POL',
                }
              : {}),
          }),
          makeAsset({ id: 'native' }),
          makeAsset({ id: 'second-network', networkId: 'evm--10' }),
        ],
      });
      jest.mocked(keylessMigrationProgressAtom.set).mockClear();
      return {
        api,
        service,
        send: api.serviceSend.signAndSendTransaction,
        params: { planId, includeNativeGasSweep: true },
      };
    }

    it('defaults to signing only, discards local hashes and never enters broadcasting, even on retry', async () => {
      const { api, service, send, params } = await setupQueue();
      send.mockRejectedValueOnce(new OneKeyLocalError('Signing failed'));
      const result = await approveSelection(service, params);
      expect(result).toMatchObject({
        signOnly: true,
        succeededCount: 1,
        failedCount: 1,
        skippedCount: 1,
      });
      const tokenResult = await retryTokens(service, params);
      expect(tokenResult.succeededCount).toBe(2);
      const retry = await approveNative(service, params, ['native']);
      expect(retry).toMatchObject({ signOnly: true, succeededCount: 3 });
      expect(send).toHaveBeenCalledTimes(4);
      for (const [request] of send.mock.calls) {
        expect(request).toMatchObject({
          signOnly: true,
          requireBroadcast: false,
        });
        expect(request?.gasAccountUiState).toBeUndefined();
      }
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).toHaveBeenCalledTimes(4);
      const frames = jest
        .mocked(keylessMigrationProgressAtom.set)
        .mock.calls.map(([frame]) => frame);
      expect(frames).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            items: expect.arrayContaining([
              expect.objectContaining({
                status: EKeylessMigrationItemStatus.Signing,
              }),
            ]),
          }),
        ]),
      );
      for (const frame of frames) {
        expect(frame).not.toHaveProperty(
          'items',
          expect.arrayContaining([
            expect.objectContaining({
              status: EKeylessMigrationItemStatus.Broadcasting,
            }),
          ]),
        );
      }
      expect(JSON.stringify(frames)).not.toContain(mockTxid(1));
      expect(
        retry.items.every(
          (item) =>
            item.status === EKeylessMigrationItemStatus.Signed && !item.txid,
        ),
      ).toBe(true);
      await expect(
        service.executeMigrationPlan({ ...params, signOnly: false }),
      ).rejects.toThrow('mode');
    });

    it.each([true, false])(
      'processes just one transfer at a time across networks (signOnly=%s)',
      async (signOnly) => {
        const { service, send, params } = await setupQueue();
        let inFlight = 0;
        let peak = 0;
        send.mockImplementation(async () => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inFlight -= 1;
          return { txid: mockTxid(9) };
        });
        const result = await approveSelection(service, {
          ...params,
          signOnly,
        });
        expect(peak).toBe(1);
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({ signOnly, requireBroadcast: !signOnly }),
        );
        // A real native sweep on Ethereum must first check its token. The
        // other chain is ready immediately. Keep the list in review order.
        expect(
          result.runItemIds?.map(
            (id) => result.items.find((item) => item.id === id)?.networkId,
          ),
        ).toEqual(signOnly ? ['evm--10', 'evm--1'] : ['evm--1', 'evm--10']);
        expect(send.mock.calls.map(([request]) => request?.networkId)).toEqual([
          'evm--1',
          'evm--10',
          'evm--1',
        ]);
        expect(result.succeededCount).toBe(3);
        for (const item of result.items) {
          expect(item.txid).toBe(signOnly ? undefined : mockTxid(9));
          expect(item.status).toBe(
            signOnly
              ? EKeylessMigrationItemStatus.Signed
              : EKeylessMigrationItemStatus.Succeeded,
          );
        }
      },
    );

    it('pauses between items, clears credentials and resumes without signing completed items again', async () => {
      const { api, service, send, params } = await setupQueue(true);
      send.mockImplementationOnce(async () => {
        await service.pauseMigration({ planId: params.planId });
        return { txid: '0xtest' };
      });
      const paused = await approveSelection(service, params);
      expect(paused).toMatchObject({
        phase: EKeylessMigrationPhase.Paused,
        signOnly: true,
        completedCount: 1,
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]?.prefetchedCredentials).toMatchObject({
        password: '',
      });
      await service.resetIdleProgressIfNotExecuting();
      await expect(service.getMigrationProgress()).resolves.toMatchObject({
        phase: EKeylessMigrationPhase.Paused,
        signOnly: true,
      });
      await expect(retryTokens(service, params)).rejects.toThrow(
        'already executing',
      );
      await expect(service.estimateMigrationPlanFees(params)).rejects.toThrow(
        'in progress',
      );
      const result = await approveSelection(service, params);
      expect(result).toMatchObject({
        phase: EKeylessMigrationPhase.Completed,
        signOnly: true,
        succeededCount: 3,
      });
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledTimes(3);
      expect(
        send.mock.calls.map(([request]) => request?.unsignedTx),
      ).toMatchObject([{ nonce: 0 }, { nonce: 0 }, { nonce: 0 }]);
    });

    it('re-estimates after a simulation and signs fresh transactions for an explicit real transfer', async () => {
      const { service, api, send, params } = await setupQueue();
      await approveSelection(service, params);
      expect(send).toHaveBeenCalledTimes(3);
      const fresh = await service.estimateMigrationPlanFees(params);
      expect(fresh?.items.map((item) => item.status)).toEqual([
        EKeylessMigrationItemStatus.Ready,
        EKeylessMigrationItemStatus.Ready,
        EKeylessMigrationItemStatus.Ready,
      ]);
      expect(send).toHaveBeenCalledTimes(3);
      const real = await approveSelection(service, {
        ...params,
        signOnly: false,
      });
      expect(real).toMatchObject({ signOnly: false, succeededCount: 3 });
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).toHaveBeenCalledTimes(4);
      expect(send.mock.calls.map(([request]) => request?.signOnly)).toEqual([
        true,
        true,
        true,
        false,
        false,
        false,
      ]);
      expect(send.mock.calls[3][0]?.unsignedTx).not.toBe(
        send.mock.calls[0][0]?.unsignedTx,
      );
      expect(send.mock.calls[3][0]?.unsignedTx).toMatchObject({ nonce: 0 });
    });

    it.each([0, 9])(
      'retries before an already processed row without reusing a nonce (next=%i)',
      async (next) => {
        const api = createMockBackgroundApi();
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const tokens = ['first', 'second', 'third'].map((id, index) =>
          makeAsset({
            id,
            tokenAddress: mockAddress(index + 1),
            symbol: id,
            fiatValue: String(30 - index),
            isNative: false,
            isNativeMaxSweep: false,
          }),
        );
        const { planId } = await service.buildMigrationPlan({
          sourceWalletId: 'hd-keyless-1',
          sourceAssets: [...tokens, makeAsset({})],
          targetWalletId: 'hd-2',
        });
        const send = api.serviceSend.signAndSendTransaction;
        send
          .mockResolvedValueOnce({ txid: mockTxid(9) })
          .mockRejectedValueOnce(new OneKeyLocalError('Signing declined'));
        const params = { planId, includeNativeGasSweep: true, signOnly: false };
        const result = await approveSelection(service, params);
        expect(result).toMatchObject({
          succeededCount: 2,
          failedCount: 1,
          skippedCount: 1,
        });
        api.serviceSend.getNextNonce.mockResolvedValueOnce(next);
        const tokenResult = await retryTokens(service, params);
        expect(tokenResult.succeededCount).toBe(3);
        const retry = await approveNative(
          service,
          params,
          tokenResult.retainedNative!.map((item) => item.id),
        );
        expect(retry.succeededCount).toBe(4);
        expect(
          send.mock.calls.map(([request]) => request?.unsignedTx),
        ).toMatchObject([
          { nonce: 0 },
          { nonce: 1 },
          { nonce: 1 },
          { nonce: Math.max(2, next) },
          { nonce: Math.max(2, next) + 1 },
        ]);
      },
    );

    it('never retries a cancelled native sweep alongside a failed in-flight token', async () => {
      const { service, send, params } = await setupQueue();
      send.mockImplementationOnce(async () => {
        await service.cancelMigration({ planId: params.planId });
        throw new OneKeyLocalError('Signing failed');
      });
      const cancelled = await approveSelection(service, {
        ...params,
        signOnly: false,
      });
      expect(cancelled).toMatchObject({
        phase: EKeylessMigrationPhase.Cancelled,
        failedCount: 1,
        skippedCount: 2,
      });
      const retried = await retryTokens(service, params);
      expect(retried).toMatchObject({
        signOnly: false,
        succeededCount: 1,
        skippedCount: 2,
      });
      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenLastCalledWith(
        expect.objectContaining({
          unsignedTx: expect.objectContaining({
            encodedTx: expect.objectContaining({
              tokenAddress: mockTokenAddress,
            }),
          }),
        }),
      );
    });

    it('stops other networks after cancelling an in-flight transfer and keeps the original mode', async () => {
      const { service, send, params } = await setupQueue();
      send.mockImplementationOnce(async () => {
        await service.cancelMigration({ planId: params.planId });
        return { txid: '0xtest' };
      });
      const result = await approveSelection(service, {
        ...params,
        signOnly: false,
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        phase: EKeylessMigrationPhase.Cancelled,
        signOnly: false,
        succeededCount: 1,
        skippedCount: 2,
      });
    });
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

    const progress = await approveSelection(service, {
      planId: plan.planId,
      signOnly: false,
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
    expect(ethRes?.nativeSkipReason).toBe('keptByUser');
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

    const progress = await approveSelection(service, {
      planId: plan.planId,
      signOnly: false,
      includeNativeGasSweep: true,
    });

    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
    const usdtRes = progress.items.find((i) => i.symbol === 'USDT');
    const ethRes = progress.items.find((i) => i.symbol === 'ETH');
    expect(usdtRes?.status).toBe(EKeylessMigrationItemStatus.Failed);
    expect(ethRes?.status).toBe(EKeylessMigrationItemStatus.Skipped);
    expect(ethRes?.nativeSkipReason).toBe('keptByUser');

    const retried = await retryTokens(service, {
      planId: plan.planId,
      includeNativeGasSweep: true,
    });
    const retriedNative = retried.items.find((item) => item.isNativeMaxSweep);
    expect(retried.signOnly).toBe(false);
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({ signOnly: false }),
    );
    expect(retriedNative?.status).toBe(EKeylessMigrationItemStatus.Skipped);
    expect(retriedNative?.nativeSkipReason).toBe('keptByUser');
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
  });

  it('explains why the native transfer is skipped when the fee consumes the balance', async () => {
    const bgApi = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [makeAsset({})],
      targetWalletId: 'hd-2',
    });
    const latest = await bgApi.serviceToken.fetchAccountTokens();
    latest.tokens.map[''].balanceParsed = '0.001';
    bgApi.serviceToken.fetchAccountTokens.mockResolvedValueOnce(latest);
    const progress = await service.prepareMigrationNativeReview({
      planId: plan.planId,
      signOnly: true,
      selectedItemIds: [plan.items[0].id],
    });
    expect(progress.send).toHaveLength(0);
    expect(progress.blocked[0]).toMatchObject({
      status: EKeylessMigrationItemStatus.NativeGasReserved,
      nativeSkipReason: 'nativeBalanceBelowFee',
    });
    expect(bgApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it('recomputes native Max sweep from latest balance after preceding tokens succeed and authenticates the native batch separately', async () => {
    const bgApi = createMockBackgroundApi();

    const capturedCredentials: Array<{ password?: string }> = [];
    bgApi.serviceSend.signAndSendTransaction.mockImplementation(
      async (params?: Record<string, unknown>) => {
        const credentials = params?.prefetchedCredentials as
          | { password?: string }
          | undefined;
        if (credentials) {
          capturedCredentials.push(credentials);
        }
        return { txid: mockTxid(capturedCredentials.length) };
      },
    );

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const usdt = makeAsset({
      id: 'evm--1::acc1::usdt',
      symbol: 'USDT',
      tokenAddress: mockTokenAddress,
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

    const progress = await approveSelection(service, {
      planId: plan.planId,
      signOnly: false,
      includeNativeGasSweep: true,
    });

    expect(
      bgApi.servicePassword.promptPasswordVerifyByAccount,
    ).toHaveBeenCalledTimes(2);
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
    expect(
      progress.items.every(
        (i) => i.status === EKeylessMigrationItemStatus.Succeeded,
      ),
    ).toBe(true);

    const ethRes = progress.items.find((i) => i.symbol === 'ETH');
    expect(bgApi.serviceToken.fetchAccountTokens).toHaveBeenCalledTimes(1);
    expect(ethRes?.balanceParsed).toBe('0.489');
    expect(ethRes?.fiatValue).toBe('1467');
    // Verify in-memory password credential was scrubbed in `finally`.
    expect(capturedCredentials.length).toBe(2);
    expect(capturedCredentials[0]?.password).toBe('');
  });

  describe('local migration sources', () => {
    const sourceWalletId = 'hd-1';
    const sourceAccountId = "hd-1--m/44'/60'/0'/0/0";
    const targetWalletId = 'hd-2';

    function setup(local: boolean) {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', local);
      const bg = createMockBackgroundApi();
      return {
        bg,
        service: new ServiceKeylessMigration({ backgroundApi: bg }),
      };
    }

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it.each(['hd-1', 'hw-1', 'qr-1'])(
      'scans, previews, estimates and signs with the selected local %s account',
      async (walletId) => {
        const { bg, service } = setup(true);
        const accountId = `${walletId}--m/44'/60'/0'/0/0`;
        const indexedId = `${walletId}--0`;
        bg.serviceAccount.getIndexedAccountsOfWallet.mockResolvedValueOnce({
          accounts: [{ id: indexedId, name: 'Account #1' }],
        });
        bg.serviceAccount.getNetworkAccount.mockResolvedValueOnce({
          id: accountId,
          address: '0xSource',
        });
        const scan = await service.scanSourceWalletAssets({
          sourceWalletId: walletId,
          sourceIndexedAccountIds: [indexedId],
          networkIds: ['evm--1'],
        });
        const expected = [
          { sourceWalletId: walletId, sourceAccountId: accountId },
        ];
        expect(scan.assets).toMatchObject(expected);
        const { planId } = await service.prepareScannedAssetPreview({
          sourceWalletId: walletId,
          targetWalletId,
        });
        const plan = await service.estimateMigrationPlanFees({ planId });
        expect(plan?.items).toMatchObject(expected);
        await approveSelection(service, {
          planId,
          includeNativeGasSweep: true,
        });
        const source = expect.objectContaining({ accountId });
        expect(
          bg.servicePassword.promptPasswordVerifyByAccount,
        ).toHaveBeenCalledWith(source);
        expect(bg.serviceSend.signAndSendTransaction).toHaveBeenCalledWith(
          source,
        );
      },
    );

    it('scans only the selected imported accounts and their compatible networks without deriving addresses', async () => {
      const { bg } = setup(true);
      const imported = {
        id: 'imported--60--selected',
        name: 'Imported',
        address: '0xSource',
        impl: 'evm',
        networks: ['evm--1'],
      };
      const getSingletonAccountsOfWallet = jest.fn(async () => ({
        accounts: [
          imported,
          {
            ...imported,
            id: 'imported--501--other',
            impl: 'sol',
            networks: ['sol--101'],
          },
        ],
      }));
      const getAllNetworkAccounts = jest.fn(async () => ({
        accountsInfo: [
          {
            networkId: 'evm--1',
            accountId: imported.id,
            dbAccount: imported,
            apiAddress: imported.address,
          },
          {
            networkId: 'evm--1',
            accountId: 'imported--60--stale',
            apiAddress: '0xStale',
          },
          {
            networkId: 'evm--56',
            accountId: imported.id,
            apiAddress: imported.address,
          },
        ],
      }));
      const service = new ServiceKeylessMigration({
        backgroundApi: {
          ...bg,
          serviceAccount: {
            ...bg.serviceAccount,
            getWalletSafe: bg.serviceAccount.getWallet,
            getSingletonAccountsOfWallet,
          },
          serviceAllNetwork: { ...bg.serviceAllNetwork, getAllNetworkAccounts },
          serviceNetwork: {
            getChainSelectorNetworksCompatibleWithAccountId: async () => ({
              mainnetItems: ['evm--1', 'evm--56', 'sol--101'].map((id) => ({
                id,
                name: id,
              })),
            }),
          },
        },
      });
      const params = {
        sourceWalletId: 'imported',
        sourceIndexedAccountIds: [imported.id],
      };
      const networks = await service.getScanNetworkOptions(params);
      expect(networks.map(({ id }) => id)).toEqual(['evm--1']);
      const scan = await service.scanSourceWalletAssets({
        ...params,
        networkIds: ['evm--1', 'evm--56'],
      });
      expect(keylessMigrationProgressAtom.set).toHaveBeenCalledWith(
        expect.objectContaining({
          phase: EKeylessMigrationPhase.Scanning,
          scanCurrentIndexedAccountId: undefined,
          scanCurrentImportedAddress: imported.address,
          scanCurrentNetworkId: 'evm--1',
        }),
      );
      expect(bg.serviceToken.fetchAccountTokens).toHaveBeenCalledTimes(1);
      expect(
        bg.serviceAccount.getIndexedAccountsOfWallet,
      ).not.toHaveBeenCalled();
      expect(bg.serviceAccount.getNetworkAccount).not.toHaveBeenCalled();
      expect(getAllNetworkAccounts).toHaveBeenCalledTimes(1);
      expect(getAllNetworkAccounts).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: imported.id }),
      );
      expect(bg.serviceToken.fetchAccountTokens).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: imported.id,
          indexedAccountId: undefined,
        }),
      );
      expect(scan.assets).toMatchObject([
        { sourceWalletId: 'imported', sourceAccountId: imported.id },
      ]);
      const { planId } = await service.prepareScannedAssetPreview({
        sourceWalletId: 'imported',
        targetWalletId,
      });
      const plan = await service.estimateMigrationPlanFees({ planId });
      expect(plan?.items).toMatchObject([
        { sourceWalletId: 'imported', sourceAccountId: imported.id },
      ]);
      await approveSelection(service, {
        planId,
        includeNativeGasSweep: true,
        signOnly: true,
      });
      expect(bg.serviceSend.signAndSendTransaction).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: imported.id, signOnly: true }),
      );
      const addresses = await service.checkMissingMigrationAddresses({
        ...params,
        targetWalletId,
        networkIds: ['evm--1'],
      });
      expect(addresses.source).toMatchObject({
        selectedAccountCount: 1,
        missingPairCount: 0,
        existingAddressCount: 1,
        existingNetworkCount: 1,
      });
    });

    it('requests a server subsidy for local HD token transfers without native gas', async () => {
      const { bg, service } = setup(true);
      const token = makeAsset({
        sourceWalletId,
        sourceAccountId,
        tokenAddress: '0xToken',
        isNative: false,
        isNativeMaxSweep: false,
      });
      const plan = await service.buildMigrationPlan({
        sourceWalletId,
        targetWalletId,
        sourceAssets: [token],
        skipSubsidy: false,
      });
      expect(plan.requiresOneKeyIdLoginForSubsidy).toBe(false);
      expect(bg.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
      const [quote] = bg.serviceGas.estimateFee.mock.calls[0];
      expect(quote?.gasAccountEnabled).toBe(true);
      expect(quote?.scenario).toBe(KEYLESS_MIGRATION_SUBSIDY_SCENARIO);
    });

    it('rechecks HD wallet eligibility before deriving addresses or scanning', async () => {
      const { bg, service } = setup(true);
      const wallet = {
        id: sourceWalletId,
        name: 'Unavailable',
        isMocked: true,
      };
      bg.serviceAccount.getWallet.mockResolvedValue(wallet);
      await expect(
        service.completeMissingAddressesForWallet({
          walletId: sourceWalletId,
          role: 'source',
          networkIds: ['evm--1'],
        }),
      ).rejects.toThrow('Invalid migration source wallet');
      await expect(
        service.scanSourceWalletAssets({ sourceWalletId }),
      ).rejects.toThrow('Invalid migration source wallet');
      expect(bg.serviceToken.fetchAccountTokens).not.toHaveBeenCalled();
    });

    it.each([
      [false, 'hd-1'],
      [true, 'hd-bot--hd-keyless-1--0'],
      [false, 'hw-1'],
      [false, 'qr-1'],
      [false, 'imported'],
      [true, 'external'],
      [true, 'watching'],
    ] as const)(
      'rejects disallowed sources (local=%s, wallet=%s)',
      async (local, walletId) => {
        const { service } = setup(local);
        const params = {
          sourceWalletId: walletId,
          targetWalletId,
          sourceAssets: [
            makeAsset({
              sourceWalletId: walletId,
              sourceAccountId: `${walletId}--m/44'/60'/0'/0/0`,
            }),
          ],
        };
        await expect(service.scanSourceWalletAssets(params)).rejects.toThrow(
          OneKeyLocalError,
        );
        await expect(
          service.prepareScannedAssetPreview(params),
        ).rejects.toThrow(OneKeyLocalError);
        await expect(service.buildMigrationPlan(params)).rejects.toThrow(
          OneKeyLocalError,
        );
      },
    );

    it.each([
      [sourceWalletId, sourceWalletId, sourceAccountId],
      [targetWalletId, 'hd-3', sourceAccountId],
      [targetWalletId, sourceWalletId, "hd-3--m/44'/60'/0'/0/0"],
    ])(
      'rejects same-wallet transfers and stale sources (target=%s, asset wallet=%s, account=%s)',
      async (target, walletId, accountId) => {
        const { bg, service } = setup(true);
        const params = {
          sourceWalletId,
          targetWalletId: target,
          sourceAssets: [
            makeAsset({ sourceWalletId: walletId, sourceAccountId: accountId }),
          ],
        };
        await expect(
          service.prepareScannedAssetPreview(params),
        ).rejects.toThrow(OneKeyLocalError);
        await expect(service.buildMigrationPlan(params)).rejects.toThrow(
          OneKeyLocalError,
        );
        expect(bg.serviceSend.buildUnsignedTx).not.toHaveBeenCalled();
      },
    );
  });

  it('explains a missing destination account in the scanned preview', async () => {
    const bg = createMockBackgroundApi();
    bg.serviceAccount.getIndexedAccountsOfWallet.mockResolvedValue({
      accounts: [],
    });
    const service = new ServiceKeylessMigration({ backgroundApi: bg });
    const plan = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [makeAsset({})],
    });
    expect(plan.items[0]).toMatchObject({
      status: EKeylessMigrationItemStatus.UnsupportedTarget,
      unsupportedTargetReason: 'missingTargetIndexedAccount',
    });
    expect(bg.serviceGas.estimateFee).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'incompatibleNetwork'],
    [false, 'unavailableAfterDerivation'],
  ] as const)(
    'only reports incompatible networks on explicit confirmation (%s)',
    async (incompatible, reason) => {
      const base = createMockBackgroundApi();
      const bg = createMockBackgroundApi({
        serviceAccount: {
          ...base.serviceAccount,
          getNetworkAccount: jest.fn(async () => undefined),
        },
        serviceNetwork: {
          getNetworkIdsCompatibleWithWalletId: jest.fn(async () => {
            if (!incompatible)
              throw new OneKeyLocalError('Compatibility unavailable');
            return { networkIdsIncompatible: ['evm--1'] };
          }),
        },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: bg });
      const plan = await service.prepareScannedAssetPreview({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        sourceAssets: [makeAsset({})],
      });
      expect(plan.chains[0].items[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.UnsupportedTarget,
        unsupportedTargetReason: reason,
      });
      expect(bg.serviceGas.estimateFee).not.toHaveBeenCalled();
    },
  );

  it('lists only visible targets and rechecks a newly hidden wallet before deriving recipients', async () => {
    const api = createMockBackgroundApi();
    const visible = { id: 'hd-2', isTemp: false };
    const wallets = [
      { id: 'hw-1', isTemp: true },
      { id: 'hw-2', isMocked: true },
      { id: 'hw-3', deprecated: true },
      { id: 'hw-4', hideImmediately: true },
      visible,
    ];
    Object.assign(api.serviceAccount, {
      getAllWallets: async () => ({ wallets }),
    });
    api.serviceAccount.getWallets.mockResolvedValue({ wallets });
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    expect(await service.getEligibleTargetWallets()).toEqual([visible]);
    expect(api.serviceAccount.getWallets).toHaveBeenCalledWith({
      ignoreEmptySingletonWalletAccounts: true,
    });
    visible.isTemp = true;
    await expect(
      service.resolveTargetRecipients({
        targetWalletId: visible.id,
        sourceAssets: [makeAsset({})],
      }),
    ).rejects.toThrow(/Invalid target wallet/);
    expect(api.serviceAccount.getNetworkAccount).not.toHaveBeenCalled();
  });

  it('rejects a foreign indexed account before resolving the target address', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    await expect(
      service.prepareScannedAssetPreview({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        targetIndexedAccountId: 'hw-1--0',
        sourceAssets: [makeAsset({})],
      }),
    ).rejects.toThrow(OneKeyLocalError);
    expect(api.serviceAccount.getNetworkAccount).not.toHaveBeenCalled();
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

  it('lists compatible mainnet scan options with enabled networks first', async () => {
    const bgApi = createMockBackgroundApi({
      serviceNetwork: {
        getChainSelectorNetworksCompatibleWithAccountId: jest.fn(async () => ({
          mainnetItems: [
            { id: 'lightning--0', name: 'Lightning Network', isTestnet: false },
            {
              id: 'evm--10',
              name: 'Optimism',
              shortname: 'OP',
              isTestnet: false,
            },
            {
              id: 'evm--1',
              name: 'Ethereum',
              shortname: 'ETH',
              isTestnet: false,
            },
            {
              id: 'sol--101',
              name: 'Solana',
              shortname: 'SOL',
              isTestnet: false,
            },
          ],
        })),
      },
      serviceAllNetwork: {
        getEnabledNetworksCompatibleWithWalletId: jest.fn(async () => [
          { id: 'lightning--0', name: 'Lightning Network' },
          { id: 'evm--1', name: 'Ethereum', shortname: 'ETH' },
          { id: 'sol--101', name: 'Solana', shortname: 'SOL' },
        ]),
      },
    });
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });

    const options = await service.getScanNetworkOptions({
      sourceWalletId: 'hd-keyless-1',
    });

    expect(options.map((item) => [item.id, item.enabledByDefault])).toEqual([
      ['evm--1', true],
      ['sol--101', true],
      ['evm--10', false],
    ]);
  });

  it('omits Lightning from default and explicit scans without removing on-chain Bitcoin', async () => {
    const accountsInfo = ['btc--0', 'lightning--0', 'tlightning--0'].map(
      (networkId) => ({
        networkId,
        accountId: `hd-keyless-1--${networkId}`,
        apiAddress: 'source',
      }),
    );
    const bg = createMockBackgroundApi({
      serviceAllNetwork: {
        getEnabledNetworksCompatibleWithWalletId: jest.fn(async () =>
          accountsInfo.map(({ networkId }) => ({ id: networkId })),
        ),
        getAllNetworkAccountsWithEnabledNetworks: jest.fn(async () => ({
          accountsInfo,
        })),
      },
    });
    const service = new ServiceKeylessMigration({ backgroundApi: bg });
    const source = { sourceWalletId: 'hd-keyless-1' };
    expect(await service.getScanNetworkOptions(source)).toMatchObject([
      { id: 'btc--0' },
    ]);
    const scan = await service.scanSourceWalletAssets(source);
    expect(scan.assets.map((item) => item.networkId)).toEqual(['btc--0']);
    expect(scan.scanTotalCount).toBe(1);
    const excludedOnly = await service.scanSourceWalletAssets({
      ...source,
      networkIds: ['lightning--0', 'tlightning--0'],
    });
    expect(excludedOnly.scanTotalCount).toBe(0);
    expect(excludedOnly.remainingNetworkIds).toEqual([]);
    expect(bg.serviceToken.fetchAccountTokens).toHaveBeenCalledTimes(1);
    expect(bg.serviceAccount.getNetworkAccount).not.toHaveBeenCalled();
  });

  it('never resolves a hardware Lightning account when Next receives an old scan or a plan is rebuilt', async () => {
    const bg = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: bg });
    const params = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hw-2',
      targetIndexedAccountId: 'hw-2--0',
      sourceAssets: ['lightning--0', 'tlightning--0', 'evm--1'].map(
        (networkId) => makeAsset({ id: networkId, networkId }),
      ),
    };
    const preview = await service.prepareScannedAssetPreview(params);
    expect(
      bg.serviceAccount.getNetworkAccount.mock.calls.map(
        ([{ networkId }]) => networkId,
      ),
    ).toEqual(['evm--1']);
    expect(preview.items.map((item) => item.networkId)).toEqual(['evm--1']);
    const recipients = await service.resolveTargetRecipients(params);
    expect(Object.keys(recipients)).toEqual(['evm--1']);
    const plan = await service.buildMigrationPlan(params);
    expect(plan.items.map((item) => item.networkId)).toEqual(['evm--1']);
    expect(bg.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
    expect(
      bg.serviceAccount.getNetworkAccount.mock.calls.every(
        ([{ networkId }]) => networkId === 'evm--1',
      ),
    ).toBe(true);
  });

  it('scans accounts strictly one by one on selected networks and includes $key + smallBalanceTokens', async () => {
    const callOrder: string[] = [];
    const fetchAccountTokens = jest.fn(
      async ({
        accountId,
        networkId,
      }: {
        accountId: string;
        networkId: string;
      }) => {
        callOrder.push(`${accountId}::${networkId}`);
        if (accountId === 'accA--evm1') {
          return {
            tokens: {
              data: [
                {
                  $key: 'evm--1_own_native',
                  isNative: true,
                  address: '',
                  symbol: 'ETH',
                  decimals: 18,
                },
              ],
              map: {
                'evm--1_own_native': {
                  balance: '1',
                  balanceParsed: '1',
                  fiatValue: '3000',
                },
              },
            },
            smallBalanceTokens: {
              data: [
                {
                  $key: 'evm--1_own_0xsmall',
                  isNative: false,
                  address: '0xsmall',
                  symbol: 'DUST',
                  decimals: 6,
                },
              ],
              map: {
                'evm--1_own_0xsmall': {
                  balance: '2',
                  balanceParsed: '2',
                  fiatValue: '0.5',
                },
              },
            },
          };
        }
        return { tokens: { data: [], map: {} } };
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'My Keyless',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', name: 'Account #1', idHash: 'hash-0' },
            { id: 'hd-keyless-1--1', name: 'Account #2', idHash: 'hash-1' },
          ],
        })),
        getNetworkAccount: jest.fn(
          async ({
            indexedAccountId,
            networkId,
          }: {
            indexedAccountId: string;
            networkId: string;
          }) => ({
            id: `${indexedAccountId === 'hd-keyless-1--0' ? 'accA' : 'accB'}--${networkId}`,
            address: `0xDerived_${indexedAccountId}_${networkId}`,
          }),
        ),
        getSingletonAccountsOfWallet: jest.fn(async () => ({ accounts: [] })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'evm--1', name: 'Ethereum', logoURI: 'https://eth.png' },
            { id: 'evm--10', name: 'Optimism', logoURI: 'https://op.png' },
          ],
        })),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(
          async ({ accountId }: { accountId: string }) => ({
            accountsInfo:
              accountId === 'hd-keyless-1--0'
                ? [
                    {
                      accountId: 'accA--evm1',
                      networkId: 'evm--1',
                      dbAccount: { id: 'accA--evm1', address: '0xA_eth' },
                    },
                    {
                      accountId: 'accA--bsc',
                      networkId: 'evm--56',
                      dbAccount: { id: 'accA--bsc', address: '0xA_bsc' },
                    },
                  ]
                : [
                    {
                      accountId: 'accB--evm1',
                      networkId: 'evm--1',
                      dbAccount: { id: 'accB--evm1', address: '0xB_eth' },
                    },
                  ],
          }),
        ),
        getAllNetworkAccountsWithEnabledNetworks: jest.fn(async () => ({
          accountsInfo: [],
        })),
      },
      serviceToken: {
        fetchAccountTokens,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const result = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1', 'evm--10'],
    });

    const frames = jest.mocked(keylessMigrationProgressAtom.set).mock.calls;
    for (const [frame] of frames) {
      expect(frame).not.toHaveProperty('scanCurrentImportedAddress');
    }
    for (const index of [0, 1]) {
      expect(frames).toContainEqual([
        expect.objectContaining({
          phase: EKeylessMigrationPhase.Scanning,
          scanCurrentIndexedAccountId: `hd-keyless-1--${index}`,
          scanCurrentAccountIdHash: `hash-${index}`,
          scanCurrentAccountName: `Account #${index + 1}`,
          scanCurrentNetworkId: 'evm--1',
          scanCurrentNetworkName: 'Ethereum',
          scanCurrentNetworkLogoURI: 'https://eth.png',
          scanScannedCount: index * 2,
          items: index ? result.assets : [],
        }),
      ]);
    }
    // Account A scans both selected networks before Account B begins; unselected evm--56 is skipped.
    expect(callOrder).toEqual([
      'accA--evm1::evm--1',
      'accA--evm--10::evm--10',
      'accB--evm1::evm--1',
      'accB--evm--10::evm--10',
    ]);
    // Must not pass isAllNetworks: true (which throws if Home is on a single network); uses saveToLocal: false.
    expect(fetchAccountTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        saveToLocal: false,
      }),
    );
    expect(
      fetchAccountTokens.mock.calls.every(
        ([callArgs]) => !('isAllNetworks' in (callArgs as object)),
      ),
    ).toBe(true);
    // Both $key-indexed native token and smallBalanceToken are discovered with resolved networkName.
    expect(
      result.assets.map((a) => [a.symbol, a.networkName, a.balanceParsed]),
    ).toEqual([
      ['ETH', 'Ethereum', '1'],
      ['DUST', 'Ethereum', '2'],
    ]);
  });

  it('stops immediately with partial per-chain assets without waiting for hanging chains or next account', async () => {
    const called: string[] = [];
    let resolveFirstChainSettled!: () => void;
    const firstChainSettled = new Promise<void>((resolve) => {
      resolveFirstChainSettled = resolve;
    });

    const fetchAccountTokens = jest.fn(
      async ({
        accountId,
        networkId,
      }: {
        accountId: string;
        networkId: string;
      }) => {
        called.push(`${accountId}::${networkId}`);
        if (networkId === 'evm--1') {
          setTimeout(() => resolveFirstChainSettled(), 0);
          return {
            tokens: {
              data: [
                {
                  $key: 'evm--1_own_native',
                  isNative: true,
                  address: '',
                  symbol: 'ETH',
                  decimals: 18,
                },
              ],
              map: {
                'evm--1_own_native': {
                  balance: '0.8',
                  balanceParsed: '0.8',
                  fiatValue: '2400',
                },
              },
            },
          };
        }
        // Simulate a hanging/slow RPC chain on the same account that never resolves.
        return new Promise<never>(() => undefined);
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'My Keyless',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', name: 'Account #1', idHash: 'hash-0' },
            { id: 'hd-keyless-1--1', name: 'Account #2' },
          ],
        })),
        getNetworkAccount: jest.fn(),
        getSingletonAccountsOfWallet: jest.fn(async () => ({ accounts: [] })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'evm--1', name: 'Ethereum' },
            { id: 'evm--10', name: 'Optimism', logoURI: 'https://op.png' },
          ],
        })),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(
          async ({ accountId }: { accountId: string }) => ({
            accountsInfo:
              accountId === 'hd-keyless-1--0'
                ? [
                    {
                      accountId: 'accA--evm1',
                      networkId: 'evm--1',
                      dbAccount: { id: 'accA--evm1', address: '0xA_eth' },
                    },
                    {
                      accountId: 'accA--evm10',
                      networkId: 'evm--10',
                      dbAccount: { id: 'accA--evm10', address: '0xA_op' },
                    },
                  ]
                : [
                    {
                      accountId: 'accB--evm1',
                      networkId: 'evm--1',
                      dbAccount: { id: 'accB--evm1', address: '0xB_eth' },
                    },
                  ],
          }),
        ),
        getAllNetworkAccountsWithEnabledNetworks: jest.fn(async () => ({
          accountsInfo: [],
        })),
      },
      serviceToken: {
        fetchAccountTokens,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const scanPromise = service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1', 'evm--10'],
    });

    await firstChainSettled;
    // Let the microtask writing discoveredAssets finish, then trigger partial stop.
    await Promise.resolve();
    await Promise.resolve();
    expect(await service.getMigrationProgress()).toMatchObject({
      phase: EKeylessMigrationPhase.Scanning,
      scanCurrentIndexedAccountId: 'hd-keyless-1--0',
      scanCurrentAccountIdHash: 'hash-0',
      scanCurrentAccountName: 'Account #1',
      scanCurrentNetworkId: 'evm--10',
      scanCurrentNetworkName: 'Optimism',
      scanCurrentNetworkLogoURI: 'https://op.png',
      scanPendingCount: 2,
      items: [{ symbol: 'ETH', balanceParsed: '0.8' }],
    });
    await service.stopScanWithPartialResults();

    const result = await scanPromise;
    expect(result.isPartial).toBe(true);
    expect(result.scannedCount).toBe(1);
    expect(result.scanTotalCount).toBe(3);
    expect(result.remainingNetworkIds).toEqual(['evm--10', 'evm--1']);
    expect(result.assets.map((a) => [a.symbol, a.balanceParsed])).toEqual([
      ['ETH', '0.8'],
    ]);
    // Both chains for Account A started concurrently, while Account B never started.
    expect(called).toEqual(['accA--evm1::evm--1', 'accA--evm10::evm--10']);
  });

  it('sorts cached-balance networks first in getScanNetworkOptions and surfaces failedScans', async () => {
    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'My Keyless',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [{ id: 'hd-keyless-1--0', name: 'Account #1' }],
        })),
        getNetworkAccount: jest.fn(),
        getSingletonAccountsOfWallet: jest.fn(async () => ({ accounts: [] })),
      },
      serviceNetwork: {
        getChainSelectorNetworksCompatibleWithAccountId: jest.fn(async () => ({
          mainnetItems: [
            {
              id: 'evm--1',
              name: 'Ethereum',
              shortname: 'ETH',
              isTestnet: false,
            },
            {
              id: 'evm--10',
              name: 'Optimism',
              shortname: 'OP',
              isTestnet: false,
            },
            {
              id: 'sol--101',
              name: 'Solana',
              shortname: 'SOL',
              isTestnet: false,
            },
          ],
        })),
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'evm--1', name: 'Ethereum' },
            { id: 'evm--10', name: 'Optimism' },
          ],
        })),
      },
      serviceAllNetwork: {
        getEnabledNetworksCompatibleWithWalletId: jest.fn(async () => [
          { id: 'evm--1', name: 'Ethereum', shortname: 'ETH' },
        ]),
        getAllNetworkAccounts: jest.fn(async () => ({
          accountsInfo: [
            {
              accountId: 'accA--evm1',
              networkId: 'evm--1',
              dbAccount: { id: 'accA--evm1', address: '0xA_eth' },
            },
            {
              accountId: 'accA--evm10',
              networkId: 'evm--10',
              dbAccount: { id: 'accA--evm10', address: '0xA_op' },
            },
          ],
        })),
        getAllNetworkAccountsWithEnabledNetworks: jest.fn(async () => ({
          accountsInfo: [],
        })),
      },
      simpleDb: {
        localTokens: {
          getRawData: jest.fn(async () => {
            const cacheKey = accountUtils.buildAccountLocalAssetsKey({
              networkId: 'evm--10',
              accountAddress: '0xA_op',
            });
            return {
              tokenListValue: {
                [cacheKey]: '125.5',
              },
              tokenListHasAssets: {
                [cacheKey]: true,
              },
            };
          }),
        },
      },
      serviceToken: {
        fetchAccountTokens: jest.fn(
          async ({ networkId }: { networkId: string }) => {
            if (networkId === 'evm--10') {
              throw new OneKeyLocalError('RPC timeout');
            }
            return { tokens: { data: [], map: {} } };
          },
        ),
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const options = await service.getScanNetworkOptions({
      sourceWalletId: 'hd-keyless-1',
    });
    expect(options[0]).toMatchObject({
      id: 'evm--10',
      hasCachedBalance: true,
      cachedFiatValue: '125.50',
      enabledByDefault: true,
    });

    const scanRes = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1', 'evm--10'],
    });
    expect(scanRes.failedScans).toEqual([
      expect.objectContaining({
        networkId: 'evm--10',
        networkName: 'Optimism',
        errorMessage: 'RPC timeout',
      }),
    ]);
    expect(scanRes.remainingNetworkIds).toEqual([]);
  });

  it('auto-derives missing selected network addresses on source accounts before scanning', async () => {
    const derivedSourceNetworks = new Set<string>();
    const startBatchCreateAccountsFlowForAllNetwork = jest.fn(
      async ({
        customNetworks,
      }: {
        customNetworks?: Array<{ networkId: string; indexes?: number[] }>;
      }) => {
        for (const item of customNetworks ?? []) {
          derivedSourceNetworks.add(item.networkId);
        }
        return { addedAccounts: [], failedAccounts: [] };
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'Keyless Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', index: 0, name: 'Account #1' },
            { id: 'hd-keyless-1--2', index: 2, name: 'Account #3' },
          ],
        })),
        getNetworkAccount: jest.fn(
          async ({
            indexedAccountId,
            networkId,
          }: {
            indexedAccountId: string;
            networkId: string;
          }) => {
            if (!derivedSourceNetworks.has(networkId)) {
              throw new OneKeyLocalError('account not derived yet');
            }
            return {
              id: `${indexedAccountId}-${networkId}`,
              name: indexedAccountId,
              address: `sol-addr-${indexedAccountId}`,
            };
          },
        ),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(async () => ({ accountsInfo: [] })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [{ id: 'sol--101', name: 'Solana', logoURI: '' }],
        })),
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsCompatible: ['sol--101'],
        })),
      },
      serviceBatchCreateAccount: {
        startBatchCreateAccountsFlowForAllNetwork,
      },
      serviceToken: {
        fetchAccountTokens: jest.fn(
          async ({ accountAddress }: { accountAddress: string }) => ({
            tokens: {
              data: [
                {
                  $key: `sol-${accountAddress}`,
                  address: '',
                  symbol: 'SOL',
                  name: 'Solana',
                  decimals: 9,
                  isNative: true,
                },
              ],
              map: {
                [`sol-${accountAddress}`]: {
                  balance: '1.5',
                  balanceParsed: '1.5',
                  fiatValue: '200',
                },
              },
            },
          }),
        ),
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const scanRes = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--2'],
      networkIds: ['sol--101'],
    });

    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledTimes(1);
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-keyless-1',
        fromIndex: 0,
        toIndex: 2,
        excludedIndexes: { '1': true },
        saveToDb: true,
        includingDefaultNetworks: false,
        isAutoCreateMultiNetwork: true,
        customNetworks: [
          { networkId: 'sol--101', deriveType: 'default', indexes: [0, 2] },
        ],
      }),
    );
    expect(scanRes.assets).toHaveLength(2);
    expect(scanRes.assets.map((a) => a.sourceAddress)).toEqual([
      'sol-addr-hd-keyless-1--0',
      'sol-addr-hd-keyless-1--2',
    ]);
  });

  it('auto-derives missing target network addresses in resolveTargetRecipients', async () => {
    const derivedTargetNetworks = new Set<string>(['evm--1']);
    const startBatchCreateAccountsFlowForAllNetwork = jest.fn(
      async ({
        customNetworks,
      }: {
        customNetworks?: Array<{ networkId: string }>;
      }) => {
        for (const item of customNetworks ?? []) {
          derivedTargetNetworks.add(item.networkId);
        }
        return { addedAccounts: [], failedAccounts: [] };
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallets: async () => ({
          wallets: [{ id: 'hd-2', name: 'Target HD' }],
        }),
        getIndexedAccountsOfWallet: async () => ({
          accounts: [{ id: 'hd-2--1' }],
        }),
        getNetworkAccount: jest.fn(
          async ({
            indexedAccountId,
            networkId,
          }: {
            indexedAccountId: string;
            networkId: string;
          }) => {
            if (!derivedTargetNetworks.has(networkId)) {
              throw new OneKeyLocalError('target network not derived');
            }
            return {
              id: `${indexedAccountId}-${networkId}`,
              address: `target-${networkId}-addr`,
            };
          },
        ),
      },
      serviceNetwork: {
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsCompatible: ['evm--1', 'sol--101'],
        })),
      },
      serviceBatchCreateAccount: {
        startBatchCreateAccountsFlowForAllNetwork,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const recipients = await service.resolveTargetRecipients({
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      sourceAssets: [
        {
          id: 'evm-item',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          sourceWalletId: 'hd-keyless-1',
          sourceAccountId: 'hd-keyless-1--0-evm',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xsrc',
          tokenAddress: '',
          symbol: 'ETH',
          name: 'Ether',
          decimals: 18,
          isNative: true,
          isNativeMaxSweep: true,
          balance: '1',
          balanceParsed: '1',
          fiatValue: '3000',
          status: EKeylessMigrationItemStatus.Ready,
          payer: 'user',
        },
        {
          id: 'sol-item',
          networkId: 'sol--101',
          networkName: 'Solana',
          sourceWalletId: 'hd-keyless-1',
          sourceAccountId: 'hd-keyless-1--0-sol',
          sourceAccountName: 'Account #1',
          sourceAddress: 'sol-src',
          tokenAddress: '',
          symbol: 'SOL',
          name: 'Solana',
          decimals: 9,
          isNative: true,
          isNativeMaxSweep: true,
          balance: '2',
          balanceParsed: '2',
          fiatValue: '300',
          status: EKeylessMigrationItemStatus.Ready,
          payer: 'user',
        },
      ],
    });

    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledTimes(1);
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-2',
        fromIndex: 1,
        toIndex: 1,
        excludedIndexes: {},
        saveToDb: true,
        includingDefaultNetworks: false,
        isAutoCreateMultiNetwork: true,
        customNetworks: [
          { networkId: 'sol--101', deriveType: 'default', indexes: [1] },
        ],
      }),
    );
    expect(recipients['evm--1']).toMatchObject({
      unsupported: false,
      address: 'target-evm--1-addr',
    });
    expect(recipients['sol--101']).toMatchObject({
      unsupported: false,
      address: 'target-sol--101-addr',
    });
  });

  it('counts distinct covered networks separately for each wallet across accounts and repeated network IDs', async () => {
    const service = new ServiceKeylessMigration({
      backgroundApi: createMockBackgroundApi({
        serviceAccount: {
          getWalletSafe: async ({ walletId }: { walletId: string }) => ({
            id: walletId,
          }),
          getIndexedAccountsOfWallet: async ({
            walletId,
          }: {
            walletId: string;
          }) => ({
            accounts: [0, 1].map((index) => ({
              id: `${walletId}--${index}`,
              index,
            })),
          }),
          getNetworkAccount: async () => undefined,
        },
        serviceAllNetwork: {
          getAllNetworkAccounts: async ({
            accountId,
          }: {
            accountId: string;
          }) => ({
            accountsInfo: (accountId === 'hd-keyless-1--0'
              ? ['evm--1', 'evm--10']
              : ['evm--1']
            ).map((networkId) => ({
              accountId,
              networkId,
              apiAddress: '0xSource',
            })),
          }),
        },
      }),
    });
    const summary = await service.checkMissingMigrationAddresses({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
      networkIds: ['evm--1', 'evm--10', 'evm--1'],
    });
    expect(summary.source).toMatchObject({
      existingAddressCount: 3,
      existingNetworkCount: 2,
      missingNetworkIds: ['evm--10'],
    });
    expect(summary.target).toMatchObject({
      existingAddressCount: 1,
      existingNetworkCount: 1,
      missingNetworkIds: ['evm--10'],
    });
  });

  it('checkMissingMigrationAddresses reports missing networks for both source and target, and completeMissingAddressesForWallet creates them with UI progress', async () => {
    const derived = new Set<string>([
      'hd-keyless-1--0::evm--1',
      'hd-2--0::evm--1',
    ]);

    const startBatchCreateAccountsFlowForAllNetwork = jest.fn(
      async ({
        walletId,
        customNetworks,
      }: {
        walletId: string;
        customNetworks: Array<{ networkId: string; indexes: number[] }>;
      }) => {
        const addedAccounts: Array<{
          networkId: string;
          deriveType: 'default';
        }> = [];
        for (const item of customNetworks) {
          for (const idx of item.indexes) {
            derived.add(`${walletId}--${idx}::${item.networkId}`);
          }
          addedAccounts.push({
            networkId: item.networkId,
            deriveType: 'default',
          });
        }
        return { addedAccounts, failedAccounts: [] };
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          name: walletId === 'hd-keyless-1' ? 'Keyless Wallet' : 'My HD Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(
          async ({ walletId }: { walletId: string }) => ({
            accounts:
              walletId === 'hd-keyless-1'
                ? [{ id: 'hd-keyless-1--0', index: 0, name: 'Account #1' }]
                : [{ id: 'hd-2--0', index: 0, name: 'Account #1' }],
          }),
        ),
        getNetworkAccount: jest.fn(
          async ({
            indexedAccountId,
            networkId,
          }: {
            indexedAccountId: string;
            networkId: string;
          }) => {
            if (derived.has(`${indexedAccountId}::${networkId}`)) {
              return {
                id: `${indexedAccountId}-${networkId}`,
                address: `addr-${indexedAccountId}-${networkId}`,
              };
            }
            return undefined;
          },
        ),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(
          async ({ accountId }: { accountId: string }) => ({
            accountsInfo: [
              {
                accountId: `${accountId}-evm--1`,
                networkId: 'evm--1',
                dbAccount: {
                  id: `${accountId}-evm--1`,
                  address: `addr-${accountId}-evm--1`,
                },
              },
            ],
          }),
        ),
      },
      serviceNetwork: {
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsCompatible: ['evm--1', 'sol--101', 'tron--0x2b6653dc'],
        })),
      },
      serviceBatchCreateAccount: {
        startBatchCreateAccountsFlowForAllNetwork,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const summary = await service.checkMissingMigrationAddresses({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      networkIds: ['evm--1', 'sol--101', 'tron--0x2b6653dc'],
    });

    expect(summary.hasMissing).toBe(true);
    expect(summary.source?.missingNetworkIds).toEqual([
      'sol--101',
      'tron--0x2b6653dc',
    ]);
    expect(summary.source?.selectedAccountCount).toBe(1);
    expect(summary.source?.existingAddressCount).toBe(1);
    expect(summary.target?.missingNetworkIds).toEqual([
      'sol--101',
      'tron--0x2b6653dc',
    ]);
    expect(summary.target?.selectedAccountCount).toBe(1);
    expect(summary.target?.targetAccountId).toBe('hd-2--0');
    expect(summary.target?.accountName).toBe('Account #1');
    expect(summary.totalMissingPairCount).toBe(4);

    const srcResult = await service.completeMissingAddressesForWallet({
      walletId: 'hd-keyless-1',
      role: 'source',
      indexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['sol--101', 'tron--0x2b6653dc'],
    });
    expect(srcResult.failedCount).toBe(0);
    expect(srcResult.remainingMissingNetworkIds).toEqual([]);
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-keyless-1',
        showUIProgress: true,
      }),
    );

    const afterSummary = await service.checkMissingMigrationAddresses({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      networkIds: ['evm--1', 'sol--101', 'tron--0x2b6653dc'],
    });
    expect(afterSummary.hasMissing).toBe(true);
    expect(afterSummary.source).toMatchObject({
      walletId: 'hd-keyless-1',
      walletName: 'Keyless Wallet',
      selectedAccountCount: 1,
      missingAccountCount: 0,
      missingNetworkIds: [],
      missingPairCount: 0,
      existingAddressCount: 3,
      existingNetworkCount: 3,
    });
    expect(afterSummary.target?.existingNetworkCount).toBe(1);
    expect(afterSummary.target?.missingNetworkIds).toEqual([
      'sol--101',
      'tron--0x2b6653dc',
    ]);
  });

  it('getWalletAccountOptions sums local cached all-network fiat balance from simpleDb.accountValue without network requests', async () => {
    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', index: 0, name: 'Account #1' },
            { id: 'hd-keyless-1--1', index: 1, name: 'Account #2' },
          ],
        })),
        getAccountsInSameIndexedAccountId: jest.fn(
          async ({ indexedAccountId }: { indexedAccountId: string }) => ({
            accounts:
              indexedAccountId === 'hd-keyless-1--0'
                ? [
                    { id: 'evm-0', address: '0xabc' },
                    { id: 'sol-0', address: 'Sol_Address_0' },
                  ]
                : [{ id: 'evm-1', address: '0xdef' }],
          }),
        ),
      },
      simpleDb: {
        accountValue: {
          getRawData: jest.fn(async () => ({
            byAddress: {},
            allByAddress: {
              '0xabc': {
                currency: 'usd',
                value: { 'evm--1': '100.5', 'evm--10': '20.25' },
              },
              sol_address_0: {
                currency: 'usd',
                value: { 'sol--101': '9.25' },
              },
            },
          })),
        },
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const options = await service.getWalletAccountOptions({
      walletId: 'hd-keyless-1',
    });

    expect(options).toEqual([
      expect.objectContaining({
        id: 'hd-keyless-1--0',
        name: 'Account #1',
        cachedTotalFiatValueUsd: '130',
      }),
      expect.objectContaining({
        id: 'hd-keyless-1--1',
        name: 'Account #2',
        cachedTotalFiatValueUsd: undefined,
      }),
    ]);
  });

  it('recognizes EDBAccountType.VARIANT via pub (cosmos/dot) and addresses fallback (HW cfx/fil), and deduplicates cosmos/dot batch creation by impl', async () => {
    const cosmosTemplate = "m/44'/118'/0'/0/$$INDEX$$";
    const cfxTemplate = "m/44'/503'/0'/0/$$INDEX$$";
    const srcCosmosId = accountUtils.buildHDAccountId({
      walletId: 'hd-keyless-1',
      networkImpl: 'cosmos',
      index: 0,
      template: cosmosTemplate,
      isUtxo: false,
    });
    const hwCfxId = accountUtils.buildHDAccountId({
      walletId: 'hw-2',
      networkImpl: 'cfx',
      index: 1,
      template: cfxTemplate,
      isUtxo: false,
    });
    const hwCosmosId = accountUtils.buildHDAccountId({
      walletId: 'hw-2',
      networkImpl: 'cosmos',
      index: 1,
      template: cosmosTemplate,
      isUtxo: false,
    });

    const startBatchCreateAccountsFlowForAllNetwork = jest.fn(async () => ({
      addedAccounts: [],
      failedAccounts: [],
    }));

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          name: walletId === 'hd-keyless-1' ? 'Keyless Wallet' : 'My HW Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(
          async ({ walletId }: { walletId: string }) => ({
            accounts:
              walletId === 'hd-keyless-1'
                ? [
                    {
                      id: 'hd-keyless-1--0',
                      index: 0,
                      name: 'Account #1',
                      idHash: 'hash-src-0',
                    },
                    {
                      id: 'hd-keyless-1--1',
                      index: 1,
                      name: 'Account #2',
                      idHash: 'hash-src-1',
                    },
                  ]
                : [
                    {
                      id: 'hw-2--1',
                      index: 1,
                      name: 'Hardware Vault',
                      idHash: 'hash-hw-1',
                    },
                  ],
          }),
        ),
        getAccountsInSameIndexedAccountId: jest.fn(
          async ({ indexedAccountId }: { indexedAccountId: string }) => {
            if (indexedAccountId === 'hd-keyless-1--0') {
              return {
                accounts: [
                  {
                    id: srcCosmosId,
                    type: EDBAccountType.VARIANT,
                    impl: 'cosmos',
                    pub: '02abcdef1234567890',
                    address: '',
                    // Only 1 network key in addresses (LocalDbBase overwrites instead of merging);
                    // pub alone must satisfy BOTH cosmos--cosmoshub-4 and cosmos--osmosis-1.
                    addresses: {
                      'cosmos--cosmoshub-4': 'cosmos1src0hub',
                    },
                  },
                ],
              };
            }
            if (indexedAccountId === 'hw-2--1') {
              return {
                accounts: [
                  // HW cfx account: pub is empty, addresses['cfx--1029'] is present -> NOT missing
                  {
                    id: hwCfxId,
                    type: EDBAccountType.VARIANT,
                    impl: 'cfx',
                    pub: '',
                    address: '',
                    addresses: {
                      'cfx--1029':
                        'cfx:aak2rra2njvd77ezwjvx04kkds9fzagfe6ku8scz91',
                    },
                  },
                  // Empty VARIANT account with neither pub nor addresses -> MUST be flagged missing
                  {
                    id: hwCosmosId,
                    type: EDBAccountType.VARIANT,
                    impl: 'cosmos',
                    pub: '',
                    address: '',
                    addresses: {},
                  },
                ],
              };
            }
            return { accounts: [] };
          },
        ),
      },
      serviceNetwork: {
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsCompatible: [
            'cosmos--cosmoshub-4',
            'cosmos--osmosis-1',
            'cfx--1029',
          ],
        })),
        getVaultSettings: jest.fn(
          async ({ networkId }: { networkId: string }) => ({
            impl: networkId.startsWith('cfx') ? 'cfx' : 'cosmos',
            isUtxo: false,
            softwareAccountDisabled: false,
            hardwareAccountEnabled: true,
            qrAccountEnabled: true,
          }),
        ),
        getDeriveInfoOfNetwork: jest.fn(
          async ({ networkId }: { networkId: string }) => ({
            template: networkId.startsWith('cfx')
              ? cfxTemplate
              : cosmosTemplate,
          }),
        ),
      },
      serviceBatchCreateAccount: {
        startBatchCreateAccountsFlowForAllNetwork,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const summary = await service.checkMissingMigrationAddresses({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      targetWalletId: 'hw-2',
      targetIndexedAccountId: 'hw-2--1',
      networkIds: ['cosmos--cosmoshub-4', 'cosmos--osmosis-1', 'cfx--1029'],
    });

    expect(summary.hasMissing).toBe(true);
    // Source account 0 has cosmos pub -> NOT missing cosmos--cosmoshub-4 or cosmos--osmosis-1 (only missing cfx--1029).
    // Source account 1 has no accounts -> missing all 3 -> total 4 missing pairs.
    expect(summary.source).toMatchObject({
      walletId: 'hd-keyless-1',
      selectedAccountCount: 2,
      missingAccountCount: 2,
      missingPairCount: 4,
      existingAddressCount: 2,
      existingNetworkCount: 2,
    });
    expect(summary.source?.targetAccountId).toBeUndefined();
    // HW target has cfx--1029 via addresses fallback (NOT missing), but cosmos record has empty pub & addresses -> missing both cosmos chains.
    expect(summary.target).toMatchObject({
      walletId: 'hw-2',
      selectedAccountCount: 1,
      targetAccountId: 'hw-2--1',
      accountName: 'Hardware Vault',
      accountIdHash: 'hash-hw-1',
      existingAddressCount: 1,
      existingNetworkCount: 1,
      missingNetworkIds: ['cosmos--cosmoshub-4', 'cosmos--osmosis-1'],
      missingPairCount: 2,
    });

    // Batch-creating both missing cosmos networks must deduplicate to a single representative cosmos entry.
    await service.completeMissingAddressesForWallet({
      walletId: 'hw-2',
      role: 'target',
      indexedAccountIds: ['hw-2--1'],
      networkIds: ['cosmos--cosmoshub-4', 'cosmos--osmosis-1'],
    });
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledTimes(1);
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hw-2',
        customNetworks: [
          {
            networkId: 'cosmos--cosmoshub-4',
            deriveType: 'default',
            indexes: [1],
          },
        ],
      }),
    );
  });

  it('reads local cached balances for EDBAccountType.VARIANT via getAccountAddressInfoForApi concurrently across multiple accounts even when addresses map omits sub-chain', async () => {
    const hubAddr0 = 'cosmos1variantHubAddr0';
    const osmoAddr0 = 'osmo1variantOsmoAddr0';
    const hubAddr1 = 'cosmos1variantHubAddr1';
    const osmoAddr1 = 'osmo1variantOsmoAddr1';
    const hubAllKey0 = accountUtils.buildAccountLocalAssetsKey({
      accountAddress: hubAddr0,
    });
    const osmoAllKey0 = accountUtils.buildAccountLocalAssetsKey({
      accountAddress: osmoAddr0,
    });
    const hubAllKey1 = accountUtils.buildAccountLocalAssetsKey({
      accountAddress: hubAddr1,
    });
    const osmoAllKey1 = accountUtils.buildAccountLocalAssetsKey({
      accountAddress: osmoAddr1,
    });
    const osmoTokenKey0 = accountUtils.buildAccountLocalAssetsKey({
      networkId: 'cosmos--osmosis-1',
      accountAddress: osmoAddr0,
    });

    const getEnabledNetworksCompatibleWithWalletId = jest.fn(async () => [
      { id: 'cosmos--cosmoshub-4', name: 'Cosmos', shortname: 'ATOM' },
      { id: 'cosmos--osmosis-1', name: 'Osmosis', shortname: 'OSMO' },
    ]);

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', index: 0, name: 'Account #1' },
            { id: 'hd-keyless-1--1', index: 1, name: 'Account #2' },
          ],
        })),
        getAccountsInSameIndexedAccountId: jest.fn(
          async ({ indexedAccountId }: { indexedAccountId: string }) => {
            const isFirst = indexedAccountId === 'hd-keyless-1--0';
            return {
              accounts: [
                {
                  id: isFirst
                    ? "hd-keyless-1--m/44'/118'/0'/0/0"
                    : "hd-keyless-1--m/44'/118'/0'/0/1",
                  type: EDBAccountType.VARIANT,
                  impl: 'cosmos',
                  pub: isFirst ? '02abcdef1234567890' : '03abcdef1234567891',
                  address: '',
                  // Only cosmoshub-4 is in DB addresses; osmosis-1 is derived live via getAccountAddressInfoForApi.
                  addresses: {
                    'cosmos--cosmoshub-4': isFirst ? hubAddr0 : hubAddr1,
                  },
                },
              ],
            };
          },
        ),
        getAccountAddressInfoForApi: jest.fn(
          async ({
            accountId,
            networkId,
          }: {
            accountId: string;
            networkId: string;
          }) => {
            const isFirst = accountId.endsWith('/0');
            if (networkId === 'cosmos--osmosis-1') {
              return { address: isFirst ? osmoAddr0 : osmoAddr1 };
            }
            return { address: isFirst ? hubAddr0 : hubAddr1 };
          },
        ),
      },
      serviceNetwork: {
        getChainSelectorNetworksCompatibleWithAccountId: jest.fn(async () => ({
          mainnetItems: [
            {
              id: 'cosmos--cosmoshub-4',
              name: 'Cosmos',
              shortname: 'ATOM',
              isTestnet: false,
            },
            {
              id: 'cosmos--osmosis-1',
              name: 'Osmosis',
              shortname: 'OSMO',
              isTestnet: false,
            },
          ],
        })),
      },
      serviceAllNetwork: {
        getEnabledNetworksCompatibleWithWalletId,
      },
      simpleDb: {
        accountValue: {
          getRawData: jest.fn(async () => ({
            byAddress: {},
            allByAddress: {
              [hubAllKey0]: {
                currency: 'usd',
                value: { 'cosmos--cosmoshub-4': '42.5' },
              },
              [osmoAllKey0]: {
                currency: 'usd',
                value: { 'cosmos--osmosis-1': '17.5' },
              },
              [hubAllKey1]: {
                currency: 'usd',
                value: { 'cosmos--cosmoshub-4': '10' },
              },
              [osmoAllKey1]: {
                currency: 'usd',
                value: { 'cosmos--osmosis-1': '25' },
              },
            },
          })),
        },
        localTokens: {
          getRawData: jest.fn(async () => ({
            tokenListValue: {
              [osmoTokenKey0]: '17.5',
            },
            tokenListHasAssets: {
              [osmoTokenKey0]: true,
            },
          })),
        },
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const accountOptions = await service.getWalletAccountOptions({
      walletId: 'hd-keyless-1',
    });
    expect(accountOptions).toEqual([
      expect.objectContaining({
        id: 'hd-keyless-1--0',
        cachedTotalFiatValueUsd: '60',
      }),
      expect.objectContaining({
        id: 'hd-keyless-1--1',
        cachedTotalFiatValueUsd: '35',
      }),
    ]);
    // Concurrent accounts share the single cached enabled-networks lookup promise.
    expect(getEnabledNetworksCompatibleWithWalletId).toHaveBeenCalledTimes(1);

    const networkOptions = await service.getScanNetworkOptions({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
    });
    expect(networkOptions[0]).toMatchObject({
      id: 'cosmos--osmosis-1',
      hasCachedBalance: true,
      cachedFiatValue: '17.50',
      enabledByDefault: true,
    });
  });

  it('redacts migration error names and string codes without losing stable categories or numeric codes', () => {
    const address = '0x1234567890abcdef1234567890abcdef12345678';
    for (const field of ['className', 'name']) {
      const result = buildKeylessMigrationLogError({
        [field]: `RPC ${address} password=example-password`,
        code: `E_SEND ${address} access_token=example-credential`,
        message: 'Transfer rejected',
      });
      for (const text of [result.errorName, result.errorCode]) {
        expect(String(text)).not.toContain(address);
        expect(String(text)).not.toContain('example-');
      }
    }
    // An arbitrary provider value can look like a short error identifier.
    for (const value of [address, 'example-secret-value', 'hd-keyless-1']) {
      expect(
        buildKeylessMigrationLogError({ name: value, code: value }),
      ).toMatchObject({
        errorName: '[redacted]',
        errorCode: '[redacted]',
      });
    }
    expect(
      buildKeylessMigrationLogError({ name: 'AxiosError', code: '-32000' }),
    ).toMatchObject({
      errorName: 'AxiosError',
      errorCode: '-32000',
    });
    expect(
      buildKeylessMigrationLogError({ name: 'TypeError', code: 'ERR_NETWORK' }),
    ).toMatchObject({ errorName: 'TypeError', errorCode: 'ERR_NETWORK' });
    expect(
      buildKeylessMigrationLogError({
        className: 'OneKeyLocalError',
        code: -32_000,
      }),
    ).toMatchObject({ errorName: 'OneKeyLocalError', errorCode: -32_000 });
  });

  it('redacts sensitive addresses/walletIds in log errors and caps scanEntryFailed log volume', async () => {
    const redacted = buildKeylessMigrationLogError(
      new Error(
        'RPC failed for hd-keyless-1 0x1234567890abcdef1234567890abcdef12345678',
      ),
    );
    expect(redacted.errorMessage).not.toContain('hd-keyless-1');
    expect(redacted.errorMessage).not.toContain(
      '0x1234567890abcdef1234567890abcdef12345678',
    );
    expect(redacted.errorMessage).toContain('[wallet-id]');
    expect(redacted.errorMessage).toContain('[address]');

    const scanEntryFailedSpy = jest.spyOn(
      defaultLogger.wallet.keylessMigration,
      'scanEntryFailed',
    );
    const networkIds = Array.from({ length: 10 }, (_, i) => `evm--${i + 1}`);
    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'Keyless Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [{ id: 'hd-keyless-1--0', index: 0, name: 'Account #1' }],
        })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: networkIds.map((id) => ({ id, name: id })),
        })),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(async () => ({
          accountsInfo: networkIds.map((id) => ({
            accountId: `acc-${id}`,
            networkId: id,
            apiAddress: `0x11111111_${id}`,
            dbAccount: { id: `acc-${id}`, address: `0x11111111_${id}` },
          })),
        })),
      },
      serviceToken: {
        fetchAccountTokens: jest.fn(async () => {
          throw new OneKeyLocalError('RPC unavailable');
        }),
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const res = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds,
      skipAutoCreateMissingAccounts: true,
    });

    expect(res.failedScans).toHaveLength(10);
    // Capped at SCAN_ENTRY_FAIL_LOG_CAP (8) even when 10 distinct networks fail.
    expect(scanEntryFailedSpy).toHaveBeenCalledTimes(8);
    scanEntryFailedSpy.mockRestore();
  });

  it('aggregates DeFi (live batch & onekeyall fallback), Hyperliquid Perps, and NFT non-direct holdings across all selected source accounts', async () => {
    const fetchAccountDeFiPositionsBatch = jest.fn(
      async ({
        indexedAccountId,
        networkIds,
      }: {
        indexedAccountId?: string;
        networkIds: string[];
      }) =>
        networkIds.map((networkId) => ({
          networkId,
          overview: {
            netWorth: indexedAccountId === 'hd-keyless-1--0' ? 100.25 : 49.75,
            positionCount: indexedAccountId === 'hd-keyless-1--0' ? 2 : 1,
          },
          protocols: [],
        })),
    );
    const fetchAccountEquity = jest.fn(
      async ({ address }: { address: string }) => ({
        accountValue: address === '0x1111111111' ? '200.5' : '79.5',
      }),
    );
    const fetchAccountNFTs = jest.fn(
      async ({ accountId }: { accountId: string }) => ({
        data: accountId.startsWith('acc0')
          ? [{ id: 'nft-1' }, { id: 'nft-2' }]
          : [{ id: 'nft-3' }, { id: 'nft-4' }, { id: 'nft-5' }],
      }),
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'Keyless Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            { id: 'hd-keyless-1--0', index: 0, name: 'Account #1' },
            { id: 'hd-keyless-1--1', index: 1, name: 'Account #2' },
          ],
        })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'evm--1', name: 'Ethereum' },
            { id: 'cosmos--cosmoshub-4', name: 'Cosmos' },
          ],
        })),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(
          async ({ accountId }: { accountId: string }) => ({
            accountsInfo:
              accountId === 'hd-keyless-1--0'
                ? [
                    {
                      accountId: 'acc0-evm',
                      networkId: 'evm--1',
                      apiAddress: '0x1111111111',
                      dbAccount: { id: 'acc0-evm', address: '0x1111111111' },
                    },
                    {
                      accountId: 'acc0-cosmos',
                      networkId: 'cosmos--cosmoshub-4',
                      apiAddress: 'cosmos1acc0',
                      dbAccount: { id: 'acc0-cosmos', address: '' },
                    },
                  ]
                : [
                    {
                      accountId: 'acc1-evm',
                      networkId: 'evm--1',
                      apiAddress: '0x2222222222',
                      dbAccount: { id: 'acc1-evm', address: '0x2222222222' },
                    },
                    {
                      accountId: 'acc1-cosmos',
                      networkId: 'cosmos--cosmoshub-4',
                      apiAddress: 'cosmos1acc1',
                      dbAccount: { id: 'acc1-cosmos', address: '' },
                    },
                  ],
          }),
        ),
      },
      serviceToken: {
        fetchAccountTokens: jest.fn(async () => ({
          tokens: { data: [], map: {} },
        })),
      },
      serviceDeFi: {
        fetchAccountDeFiPositionsBatch,
      },
      serviceHyperliquid: {
        fetchAccountEquity,
      },
      serviceNFT: {
        fetchAccountNFTs,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const result = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1', 'cosmos--cosmoshub-4'],
      skipAutoCreateMissingAccounts: true,
    });

    // Both accounts probed via live DeFi batch, Perps, and NFT (excluding non-DeFi/non-NFT cosmos--cosmoshub-4).
    expect(fetchAccountDeFiPositionsBatch).toHaveBeenCalledTimes(2);
    expect(fetchAccountDeFiPositionsBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        networkIds: ['evm--1'],
        saveToLocal: false,
        abortable: false,
      }),
    );
    expect(fetchAccountEquity).toHaveBeenCalledTimes(2);
    expect(fetchAccountNFTs).toHaveBeenCalledTimes(2);
    expect(fetchAccountNFTs).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        saveToLocal: false,
      }),
    );
    expect(result.nonDirectHoldings).toEqual({
      defiFiatValue: '150.00',
      defiPositionCount: 3,
      perpsEquityUsd: '280.00',
      nftCount: 5,
      hasAny: true,
    });

    // Fallback path when fetchAccountDeFiPositionsBatch is unavailable must pass onekeyall networkId.
    const getAccountTotalDeFiNetWorth = jest.fn(async () => ({
      hasCache: true,
      netWorth: '12.5',
      networkIds: ['evm--1'],
    }));
    const fallbackService = new ServiceKeylessMigration({
      backgroundApi: {
        ...bgApi,
        serviceDeFi: { getAccountTotalDeFiNetWorth },
      },
    });
    const fallbackRes = await fallbackService.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1'],
      skipAutoCreateMissingAccounts: true,
    });
    expect(getAccountTotalDeFiNetWorth).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'onekeyall--0',
        targetCurrency: 'usd',
      }),
    );
    expect(fallbackRes.nonDirectHoldings.defiFiatValue).toBe('25.00');
  });

  describe('continuing a partially scanned network', () => {
    const [funded, failed, empty, next, last] = Array.from(
      { length: 5 },
      (_, index) => `hd-keyless-1--${index}`,
    );
    const network = 'evm--1';
    const otherNetwork = 'evm--10';

    async function startPartialScan({
      retryFails = false,
      includeFiltered = false,
      hasDefi = false,
    } = {}) {
      const api = createMockBackgroundApi();
      const fetchAccountEquity = jest.fn(async () => '0');
      const fetchAccountDeFiPositionsBatch = jest.fn(
        async ({ networkIds }: { networkIds: string[] }) =>
          hasDefi && networkIds.includes(otherNetwork)
            ? [{ overview: { netWorth: '15', positionCount: 1 } }]
            : [],
      );
      const source = {
        sourceWalletId: 'hd-keyless-1',
        skipAutoCreateMissingAccounts: true,
      };
      const queries: string[][] = [];
      const publish = jest.mocked(keylessMigrationProgressAtom.set);
      const progressSteps = () => {
        const steps: number[] = [];
        for (const [frame] of publish.mock.calls) {
          if (!frame || typeof frame !== 'object') {
            throw new OneKeyLocalError('Expected a progress snapshot');
          }
          expect(frame.scanTotalCount).toBe(6);
          if (steps.at(-1) !== frame.scanScannedCount) {
            steps.push(frame.scanScannedCount);
          }
        }
        return steps;
      };
      let stopAt: string | undefined = next;
      let firstRun = true;
      const service = new ServiceKeylessMigration({
        backgroundApi: {
          ...api,
          serviceHyperliquid: { fetchAccountEquity },
          serviceDeFi: { fetchAccountDeFiPositionsBatch },
          serviceAccount: {
            ...api.serviceAccount,
            getIndexedAccountsOfWallet: async () => ({
              accounts: [funded, failed, empty, next, last].map((id) => ({
                id,
              })),
            }),
            getNetworkAccount: async () => undefined,
          },
          serviceAllNetwork: {
            getAllNetworkAccounts: async ({
              accountId,
            }: {
              accountId: string;
            }) => ({
              accountsInfo: (accountId === funded
                ? [network, otherNetwork]
                : [network]
              ).map((networkId) => ({
                accountId,
                networkId,
                apiAddress: '0xSource',
              })),
            }),
          },
          serviceToken: {
            fetchAccountTokens: async ({
              accountId,
              networkId,
            }: {
              accountId: string;
              networkId: string;
            }) => {
              queries.push([accountId, networkId]);
              if (accountId === stopAt) {
                await service.stopScanWithPartialResults();
              }
              if (
                (firstRun || retryFails) &&
                (accountId === failed || networkId === otherNetwork)
              ) {
                throw new OneKeyLocalError('RPC error');
              }
              if (accountId === empty) return { tokens: { data: [] } };
              if (includeFiltered) {
                return {
                  ...(await api.serviceToken.fetchAccountTokens()),
                  riskTokens: {
                    data: [{ address: '0xspam', symbol: 'SPAM' }],
                    map: { '0xspam': { balanceParsed: '7' } },
                  },
                };
              }
              return api.serviceToken.fetchAccountTokens();
            },
          },
        },
      });
      const initial = await service.scanSourceWalletAssets({
        ...source,
        networkIds: [network, otherNetwork],
      });
      expect(initial).toMatchObject({
        scannedCount: 4,
        scanTotalCount: 6,
        remainingNetworkIds: [network],
        assets: [{ sourceAccountId: funded }],
        failedScans: [
          { accountId: funded, networkId: otherNetwork },
          { accountId: failed, networkId: network },
        ],
      });
      expect(initial.networkIssues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            networkId: network,
            failed: true,
            remaining: true,
          }),
          expect.objectContaining({
            networkId: otherNetwork,
            failed: true,
            remaining: false,
          }),
        ]),
      );
      expect(initial.networkIssues).toHaveLength(2);
      // An empty balance is successful. Both failed requests are processed,
      // but neither advances the displayed count.
      expect(progressSteps()).toEqual([0, 1, 2]);
      expect(mockAtomState.value).toMatchObject({
        phase: EKeylessMigrationPhase.Ready,
        scanScannedCount: 2,
        scanTotalCount: 6,
      });
      firstRun = false;

      const scan = async (
        options: {
          scanMode?: 'remaining' | 'retry';
          mergeWithPreviousScan?: boolean;
        },
        stopAtId?: string,
      ) => {
        stopAt = stopAtId;
        queries.length = 0;
        publish.mockClear();
        const result = await service.scanSourceWalletAssets({
          ...source,
          networkIds: options.scanMode ? [network] : [network, otherNetwork],
          ...options,
        });
        return {
          queries: [...queries],
          firstFrame: publish.mock.calls[0][0],
          progress: progressSteps(),
          lastFrame: mockAtomState.value,
          result,
        };
      };
      return {
        initial,
        scan,
        fetchAccountEquity,
        fetchAccountDeFiPositionsBatch,
      };
    }

    it.each([true, false])(
      'checks holdings on finished networks when continuing a partial scan (merge=%s)',
      async (mergeWithPreviousScan) => {
        const { scan, fetchAccountDeFiPositionsBatch } = await startPartialScan(
          {
            hasDefi: true,
          },
        );
        expect(fetchAccountDeFiPositionsBatch).not.toHaveBeenCalled();
        const { queries, result } = await scan({
          scanMode: 'remaining',
          mergeWithPreviousScan,
        });
        expect(queries).toEqual([
          [next, network],
          [last, network],
        ]);
        expect(result.nonDirectHoldings).toMatchObject({
          defiPositionCount: 1,
          defiFiatValue: '15.00',
        });
      },
    );

    it('retains distinct filtered tokens across stops, remaining scans and retries', async () => {
      const { initial, scan } = await startPartialScan({
        includeFiltered: true,
      });
      const check = (result: typeof initial, accounts: string[]) => {
        expect(result.filteredRiskyCount).toBe(accounts.length);
        expect(result.filteredRiskyTokens?.map((token) => token.id)).toEqual(
          accounts.map((account) => `${network}::${account}::0xspam`),
        );
        expect(result.assets.every((item) => item.symbol === 'ETH')).toBe(true);
      };
      const remaining = {
        scanMode: 'remaining',
        mergeWithPreviousScan: true,
      } as const;
      const retry = { scanMode: 'retry', mergeWithPreviousScan: true } as const;
      check(initial, [funded]);
      const stopped = await scan(remaining, last);
      expect(stopped.result.isPartial).toBe(true);
      check(stopped.result, [funded, next]);
      check((await scan(retry)).result, [funded, next, failed]);
      check((await scan(remaining)).result, [funded, next, failed, last]);
      check((await scan(retry)).result, [funded, next, failed, last]);
    });

    it('resumes only unprocessed account/network pairs from the prior count after each stop', async () => {
      const { initial, scan } = await startPartialScan();
      const options = {
        scanMode: 'remaining',
        mergeWithPreviousScan: true,
      } as const;
      const partial = await scan(options, last);
      expect(partial).toMatchObject({
        queries: [
          [next, network],
          [last, network],
        ],
        firstFrame: {
          phase: EKeylessMigrationPhase.Scanning,
          scanScannedCount: 2,
          scanTotalCount: 6,
          scanPendingCount: 2,
          items: initial.assets,
        },
        progress: [2, 3],
        lastFrame: {
          phase: EKeylessMigrationPhase.Ready,
          scanScannedCount: 3,
          scanTotalCount: 6,
        },
        result: {
          scannedCount: 5,
          scanTotalCount: 6,
          failedScans: initial.failedScans,
          remainingNetworkIds: [network],
          assets: [{ sourceAccountId: funded }, { sourceAccountId: next }],
        },
      });
      const completed = await scan(options);
      expect(completed).toMatchObject({
        queries: [[last, network]],
        firstFrame: {
          scanScannedCount: 3,
          scanTotalCount: 6,
          scanPendingCount: 1,
          items: partial.result.assets,
        },
        progress: [3, 4],
        lastFrame: { scanScannedCount: 4, scanTotalCount: 6 },
        result: {
          scannedCount: 6,
          scanTotalCount: 6,
          isPartial: false,
          remainingNetworkIds: [],
          failedScans: initial.failedScans,
          assets: [
            { sourceAccountId: funded },
            { sourceAccountId: next },
            { sourceAccountId: last },
          ],
        },
      });
    });

    it('keeps unresolved failures after a transfer without carrying over balances or holdings', async () => {
      const { initial, scan, fetchAccountEquity } = await startPartialScan({
        retryFails: true,
      });
      // A stopped initial scan skips the holdings check. Make the old warning
      // observable by completing a failed retry before the transfer.
      fetchAccountEquity.mockResolvedValue('42');
      const beforeTransfer = await scan({
        scanMode: 'retry',
        mergeWithPreviousScan: true,
      });
      expect(beforeTransfer.result.nonDirectHoldings.hasAny).toBe(true);
      fetchAccountEquity.mockResolvedValue('0');
      const completed = await scan({ scanMode: 'remaining' });
      expect(completed).toMatchObject({
        queries: [
          [next, network],
          [last, network],
        ],
        firstFrame: {
          phase: EKeylessMigrationPhase.Scanning,
          scanScannedCount: 2,
          scanTotalCount: 6,
          scanPendingCount: 2,
          items: [],
        },
        progress: [2, 3, 4],
        lastFrame: { scanScannedCount: 4, scanTotalCount: 6 },
        result: {
          scannedCount: 6,
          scanTotalCount: 6,
          isPartial: false,
          remainingNetworkIds: [],
          failedScans: initial.failedScans,
          nonDirectHoldings: { hasAny: false },
          assets: [{ sourceAccountId: next }, { sourceAccountId: last }],
        },
      });
    });

    it('advances the original success count only for recovered pairs and leaves unprocessed pairs pending', async () => {
      const { initial, scan } = await startPartialScan();
      const retry = await scan({
        scanMode: 'retry',
        mergeWithPreviousScan: true,
      });
      expect(retry).toMatchObject({
        queries: [[failed, network]],
        firstFrame: {
          phase: EKeylessMigrationPhase.Scanning,
          scanScannedCount: 2,
          scanTotalCount: 6,
          scanPendingCount: 1,
          items: initial.assets,
        },
        progress: [2, 3],
        lastFrame: { scanScannedCount: 3, scanTotalCount: 6 },
        result: {
          scannedCount: 4,
          scanTotalCount: 6,
          isPartial: true,
          remainingNetworkIds: [network],
          failedScans: [{ accountId: funded, networkId: otherNetwork }],
          networkIssues: expect.arrayContaining([
            expect.objectContaining({
              networkId: network,
              failed: false,
              remaining: true,
            }),
            expect.objectContaining({
              networkId: otherNetwork,
              failed: true,
              remaining: false,
            }),
          ]),
          assets: [{ sourceAccountId: funded }, { sourceAccountId: failed }],
        },
      });
    });

    it('does not advance the success count when the retry also fails', async () => {
      const { initial, scan } = await startPartialScan({ retryFails: true });
      const retry = await scan({
        scanMode: 'retry',
        mergeWithPreviousScan: true,
      });
      expect(retry).toMatchObject({
        queries: [[failed, network]],
        progress: [2],
        lastFrame: { scanScannedCount: 2, scanTotalCount: 6 },
        result: {
          scannedCount: 4,
          scanTotalCount: 6,
          remainingNetworkIds: [network],
          failedScans: initial.failedScans,
          assets: initial.assets,
        },
      });
      // The current batch is done even though the success count is still 2/6.
      expect(keylessMigrationProgressAtom.set).toHaveBeenCalledWith(
        expect.objectContaining({
          phase: EKeylessMigrationPhase.Scanning,
          scanPendingCount: 0,
          scanScannedCount: 2,
        }),
      );
    });

    it('restarts the full selection at zero and clears old scan results', async () => {
      const { scan } = await startPartialScan();
      const fresh = await scan({});
      expect(fresh).toMatchObject({
        firstFrame: {
          phase: EKeylessMigrationPhase.Scanning,
          scanScannedCount: 0,
          scanTotalCount: 6,
          scanPendingCount: 6,
          items: [],
        },
        progress: [0, 1, 2, 3, 4, 5, 6],
        lastFrame: { scanScannedCount: 6, scanTotalCount: 6 },
        result: {
          scannedCount: 6,
          scanTotalCount: 6,
          remainingNetworkIds: [],
          failedScans: [],
          networkIssues: [],
        },
      });
      expect(fresh.queries).toHaveLength(6);
    });
  });

  it('counts overlapping retries once and retains pending accounts across repeated stops', async () => {
    const networkIds = ['evm--1', 'evm--10', 'evm--50'];
    const source = {
      sourceWalletId: 'hd-keyless-1',
      networkIds,
      skipAutoCreateMissingAccounts: true,
    };
    const firstId = 'hd-keyless-1--0';
    const secondId = 'hd-keyless-1--1';
    const failedNetworks = new Set(['evm--10', 'evm--50']);
    let stopAtSecondAccount = true;
    let progressAtStop: unknown;
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({
      backgroundApi: {
        ...api,
        serviceAccount: {
          ...api.serviceAccount,
          getIndexedAccountsOfWallet: async () => ({
            accounts: [{ id: firstId }, { id: secondId }],
          }),
        },
        serviceAllNetwork: {
          getAllNetworkAccounts: async ({
            accountId,
          }: {
            accountId: string;
          }) => ({
            accountsInfo: networkIds.map((networkId) => ({
              accountId,
              networkId,
              apiAddress: '0xSource',
            })),
          }),
        },
        serviceToken: {
          fetchAccountTokens: async ({
            accountId,
            networkId,
          }: {
            accountId: string;
            networkId: string;
          }) => {
            if (accountId === secondId && stopAtSecondAccount) {
              progressAtStop = mockAtomState.value;
              await service.stopScanWithPartialResults();
            }
            if (failedNetworks.has(networkId)) {
              throw new OneKeyLocalError('RPC error');
            }
            return api.serviceToken.fetchAccountTokens();
          },
        },
        serviceHyperliquid: { fetchAccountEquity: async () => '42' },
      },
    });
    const first = await service.scanSourceWalletAssets(source);
    expect(first).toMatchObject({
      scannedCount: 3,
      scanTotalCount: 6,
      remainingNetworkIds: networkIds,
    });
    expect(first.assets).toHaveLength(1);

    failedNetworks.delete('evm--10');
    const retry = {
      ...source,
      networkIds: ['evm--10'],
      mergeWithPreviousScan: true,
    };
    const stopped = await service.scanSourceWalletAssets(retry);
    expect(stopped).toMatchObject({
      scannedCount: 3,
      scanTotalCount: 6,
      remainingNetworkIds: networkIds,
      failedScans: [{ accountId: firstId, networkId: 'evm--50' }],
    });
    expect(stopped.assets).toHaveLength(2);
    expect(progressAtStop).toMatchObject({ items: stopped.assets });

    // Completing a network for one account cannot mark another as scanned.
    const subset = await service.scanSourceWalletAssets({
      ...retry,
      sourceIndexedAccountIds: [firstId],
    });
    expect(subset).toMatchObject({
      scannedCount: 3,
      remainingNetworkIds: networkIds,
      nonDirectHoldings: { hasAny: true, perpsEquityUsd: '42.00' },
    });

    failedNetworks.add('evm--1');
    const interrupted = await service.scanSourceWalletAssets({
      ...retry,
      networkIds: ['evm--1'],
    });
    expect(interrupted.assets).toEqual(subset.assets);
    expect(interrupted.failedScans?.map((failed) => failed.networkId)).toEqual([
      'evm--50',
      'evm--1',
    ]);
    expect(interrupted.nonDirectHoldings).toEqual(subset.nonDirectHoldings);
    expect(interrupted.scannedCount).toBe(3);

    stopAtSecondAccount = false;
    failedNetworks.clear();
    const completed = await service.scanSourceWalletAssets({
      ...source,
      mergeWithPreviousScan: true,
    });
    expect(completed).toMatchObject({
      isPartial: false,
      scannedCount: 6,
      scanTotalCount: 6,
      remainingNetworkIds: [],
      failedScans: [],
    });
    expect(completed.assets).toHaveLength(6);

    const fresh = await service.scanSourceWalletAssets({
      ...source,
      networkIds: ['evm--1'],
    });
    expect(fresh).toMatchObject({ scannedCount: 2, scanTotalCount: 2 });
    expect(fresh.assets).toHaveLength(2);
  });

  it('distinguishes an address lookup failure from a wallet with no scannable address', async () => {
    const getAllNetworkAccountsWithEnabledNetworks = jest
      .fn()
      .mockRejectedValueOnce(new Error('Lookup failed'))
      .mockResolvedValueOnce({ accountsInfo: [] });
    const service = new ServiceKeylessMigration({
      backgroundApi: createMockBackgroundApi({
        serviceAllNetwork: { getAllNetworkAccountsWithEnabledNetworks },
      }),
    });
    const params = { sourceWalletId: 'hd-keyless-1' };
    await expect(service.scanSourceWalletAssets(params)).rejects.toThrow(
      'Migration address lookup failed',
    );
    await expect(service.scanSourceWalletAssets(params)).resolves.toMatchObject(
      { assets: [], failedScans: [], scannedCount: 0, scanTotalCount: 0 },
    );
  });

  it.each([
    { label: 'absent', balance: undefined, failed: true, assets: 0 },
    { label: 'unreadable', balance: 'NaN', failed: true, assets: 0 },
    { label: 'zero', balance: '0', failed: false, assets: 0 },
    {
      label: 'positive without a fiat price',
      balance: '5',
      failed: false,
      assets: 1,
    },
  ])(
    'reports token balance accurately ($label)',
    async ({ balance, failed, assets }) => {
      const service = new ServiceKeylessMigration({
        backgroundApi: createMockBackgroundApi({
          serviceAllNetwork: {
            getAllNetworkAccountsWithEnabledNetworks: async () => ({
              accountsInfo: [
                {
                  networkId: 'evm--1',
                  accountId: 'acc0',
                  apiAddress: '0xSource',
                },
              ],
            }),
          },
          serviceToken: {
            fetchAccountTokens: async () => ({
              tokens: {
                data: [{ address: '0xtoken', symbol: 'TEST', $key: 'price' }],
                map:
                  balance === undefined
                    ? {}
                    : { price: { balanceParsed: balance } },
              },
            }),
          },
        }),
      });
      const result = await service.scanSourceWalletAssets({
        sourceWalletId: 'hd-keyless-1',
      });
      expect(result.scannedCount).toBe(1);
      expect(result.failedScans).toHaveLength(failed ? 1 : 0);
      expect(result.assets).toHaveLength(assets);
    },
  );

  it('deduplicates positive filtered tokens from both risk feeds and keeps them out of the transfer list', async () => {
    const networkLogoURI = 'https://example.invalid/eth.png';
    const logoURI = 'https://example.invalid/drop.png';
    const highRisk = {
      address: '0xdrop',
      symbol: 'DROP',
      name: 'Drop',
      logoURI,
      riskLevel: 3,
      $key: 'drop-price',
    };
    const service = new ServiceKeylessMigration({
      backgroundApi: createMockBackgroundApi({
        serviceNetwork: {
          getAllNetworks: async () => ({
            networks: [
              { id: 'evm--1', name: 'Ethereum', logoURI: networkLogoURI },
            ],
          }),
        },
        serviceAllNetwork: {
          getAllNetworkAccounts: async () => ({
            accountsInfo: [
              { accountId: 'acc', networkId: 'evm--1', apiAddress: '0xFrom' },
            ],
          }),
        },
        serviceToken: {
          fetchAccountTokens: async () => ({
            tokens: {
              data: [
                { address: '0xok', riskLevel: 2, symbol: 'OK' },
                { address: '0xspam', symbol: 'SPAM' },
                highRisk,
              ],
              map: {
                '0xok': { balanceParsed: '1', fiatValue: '5' },
                '0xspam': { balanceParsed: '2' },
                'drop-price': { balanceParsed: '0.5', fiatValue: '4.25' },
              },
            },
            smallBalanceTokens: { data: [highRisk], map: {} },
            riskTokens: {
              data: [
                { address: '0xspam', symbol: 'SPAM' },
                { address: '0xspam', symbol: 'SPAM' },
                { address: '0xzero' },
                { address: '0xnegative' },
                { address: '0xbad' },
              ],
              map: {
                '0xspam': { balanceParsed: '2' },
                '0xzero': { balanceParsed: '0' },
                '0xnegative': { balanceParsed: '-1' },
                '0xbad': { balanceParsed: 'NaN' },
              },
            },
          }),
        },
      }),
    });
    const result = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1'],
      skipAutoCreateMissingAccounts: true,
    });
    expect(result.assets.map((item) => item.symbol)).toEqual(['OK']);
    expect(result.filteredRiskyCount).toBe(2);
    expect(result.filteredRiskyTokens).toHaveLength(2);
    expect(result.filteredRiskyTokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'evm--1::acc::0xspam',
          tokenAddress: '0xspam',
          symbol: 'SPAM',
          balanceParsed: '2',
        }),
        expect.objectContaining({
          id: 'evm--1::acc::0xdrop',
          networkId: 'evm--1',
          networkName: 'Ethereum',
          networkLogoURI,
          sourceAccountId: 'acc',
          sourceAccountName: 'Account #1',
          sourceAddress: '0xFrom',
          tokenAddress: '0xdrop',
          symbol: 'DROP',
          name: 'Drop',
          logoURI,
          balanceParsed: '0.5',
          fiatValue: '4.25',
        }),
      ]),
    );
  });

  describe('scan token identity', () => {
    const mixed = '0xAbCdEf0123456789AbCdEf0123456789AbCdEf01';
    const lower = mixed.toLowerCase();

    function setup(networkId = 'evm--1') {
      const fetchAccountTokens = jest.fn();
      const service = new ServiceKeylessMigration({
        backgroundApi: createMockBackgroundApi({
          serviceToken: { fetchAccountTokens },
          serviceAllNetwork: {
            getAllNetworkAccounts: async () => ({
              accountsInfo: [
                { accountId: 'acc', networkId, apiAddress: '0xFrom' },
              ],
            }),
          },
        }),
      });
      const scan = (mode?: 'merge' | 'retry') =>
        service.scanSourceWalletAssets({
          sourceWalletId: 'hd-keyless-1',
          networkIds: [networkId],
          skipAutoCreateMissingAccounts: true,
          mergeWithPreviousScan: !!mode,
          scanMode: mode === 'retry' ? 'retry' : undefined,
        });
      return { fetchAccountTokens, scan };
    }

    function tokenGroup(address: string, riskLevel = 0) {
      return {
        data: [{ address, symbol: 'SAME', riskLevel }],
        map: { [address]: { balanceParsed: '3' } },
      };
    }

    it('keeps a missing token balance retryable even with a funded native coin', async () => {
      const { fetchAccountTokens, scan } = setup();
      const incomplete = {
        tokens: {
          data: [
            { address: '', isNative: true },
            { address: mixed, $key: 'missing' },
          ],
          map: { '': { balanceParsed: '1', fiatValue: '100' } },
        },
      };
      fetchAccountTokens
        .mockResolvedValueOnce(incomplete)
        .mockResolvedValueOnce(incomplete)
        .mockResolvedValueOnce({
          ...incomplete,
          smallBalanceTokens: {
            data: [{ address: lower, $key: 'valid' }],
            map: { valid: { balanceParsed: '2' } },
          },
        });
      const first = await scan();
      const retry = await scan('retry');
      for (const result of [first, retry]) {
        expect(result).toMatchObject({
          failedScans: [
            {
              accountId: 'acc',
              networkId: 'evm--1',
              errorMessage: 'Token balance unavailable',
            },
          ],
          networkIssues: [{ networkId: 'evm--1', failed: true }],
          assets: [],
        });
      }
      expect(mockAtomState.value).toMatchObject({ scanScannedCount: 0 });
      expect(await scan('retry')).toMatchObject({
        failedScans: [],
        assets: [
          { isNative: true },
          { tokenAddress: lower, balanceParsed: '2' },
        ],
      });
      expect(fetchAccountTokens).toHaveBeenCalledTimes(3);
    });

    it.each(['first', 'last'])(
      'accepts a duplicate with a valid zero balance %s',
      async (order) => {
        const { fetchAccountTokens, scan } = setup();
        const data = [
          { address: mixed, $key: 'zero' },
          { address: lower, $key: 'missing' },
        ];
        fetchAccountTokens.mockResolvedValueOnce({
          tokens: {
            data: order === 'first' ? data : data.toReversed(),
            map: { zero: { balanceParsed: '0' } },
          },
        });
        expect(await scan()).toMatchObject({ assets: [], failedScans: [] });
      },
    );

    it('uses the valid balance when the same key is malformed in the other bucket', async () => {
      const { fetchAccountTokens, scan } = setup();
      fetchAccountTokens.mockResolvedValueOnce({
        tokens: {
          data: [{ address: mixed }],
          map: { [mixed]: { balanceParsed: 'NaN' } },
        },
        smallBalanceTokens: tokenGroup(mixed),
      });
      expect(await scan()).toMatchObject({
        assets: [{ tokenAddress: mixed, balanceParsed: '3' }],
        failedScans: [],
      });
    });

    it.each([
      { primary: 'native', nativeFirst: false },
      { primary: 'absent', nativeFirst: false },
      { primary: 'zero', nativeFirst: false },
      { primary: 'unavailable', nativeFirst: false },
      { primary: 'unpriced', nativeFirst: true },
      { primary: 'unpriced', nativeFirst: false },
      { primary: 'missing valuation', nativeFirst: true },
      { primary: 'native', nativeFirst: true },
    ] as const)(
      'counts Arc shared balances once with a $primary primary (native first: $nativeFirst)',
      async ({ primary, nativeFirst }) => {
        const { fetchAccountTokens, scan } = setup('evm--5042');
        const address = '0x3600000000000000000000000000000000000000';
        const usdc = {
          address,
          symbol: 'USDC',
          decimals: 6,
          sharedBalanceExcluded: true,
          sharedBalanceWith: '',
        };
        const erc20 = {
          data: [usdc],
          map: {
            [address]: {
              balance: '100000000',
              balanceParsed: '100',
              price: 1,
              fiatValue: '100',
            },
          },
        };
        const funded = {
          balance: '100000000000000000000',
          balanceParsed: '100',
        };
        const native = {
          data:
            primary === 'absent'
              ? []
              : [{ address: '', symbol: 'USDC', isNative: true, decimals: 18 }],
          map: {
            native: { '': { ...funded, price: 0.99, fiatValue: '99' } },
            unpriced: { '': { ...funded, price: 0, fiatValue: '0' } },
            'missing valuation': { '': funded },
            zero: { '': { balanceParsed: '0' } },
            unavailable: {},
            absent: {},
          }[primary],
        };
        fetchAccountTokens.mockResolvedValueOnce({
          tokens: nativeFirst ? native : erc20,
          smallBalanceTokens: nativeFirst ? erc20 : native,
        });
        const result = await scan();
        const isNative = ['native', 'unpriced', 'missing valuation'].includes(
          primary,
        );
        const fiatValue = primary === 'native' ? '99' : '100';
        expect(result).toMatchObject({
          totalFiatValue: `${fiatValue}.00`,
          failedScans: [],
          assets: [
            {
              tokenAddress: isNative ? '' : address,
              isNative,
              isNativeMaxSweep: isNative,
              balance: isNative ? funded.balance : '100000000',
              balanceParsed: '100',
              fiatValue,
              decimals: isNative ? 18 : 6,
            },
          ],
        });
      },
    );

    it.each([0, 3])(
      'matches EVM risk addresses across feeds exactly once (ordinary risk level %i)',
      async (riskLevel) => {
        const { fetchAccountTokens, scan } = setup();
        fetchAccountTokens.mockResolvedValueOnce({
          tokens: tokenGroup(lower, riskLevel),
          riskTokens: tokenGroup(mixed),
        });
        const result = await scan();
        expect(result.assets).toEqual([]);
        expect(result.filteredRiskyCount).toBe(1);
        expect(result.filteredRiskyTokens).toMatchObject([
          {
            id: `evm--1::acc::${lower}`,
            tokenAddress: mixed,
            balanceParsed: '3',
          },
        ]);
        expect(mockAtomState.value).toMatchObject({ items: [] });
      },
    );

    it('applies a small-balance risk flag to an ordinary EVM token even without a risk-feed balance', async () => {
      const { fetchAccountTokens, scan } = setup('evm--10');
      fetchAccountTokens.mockResolvedValueOnce({
        tokens: tokenGroup(mixed),
        smallBalanceTokens: {
          data: [{ address: lower, riskLevel: 3 }],
          map: {},
        },
      });
      expect(await scan()).toMatchObject({
        assets: [],
        filteredRiskyCount: 1,
        filteredRiskyTokens: [
          { id: `evm--10::acc::${lower}`, balanceParsed: '3' },
        ],
      });
    });

    it('uses the canonical EVM balance key without rewriting contract addresses', async () => {
      const { fetchAccountTokens, scan } = setup();
      fetchAccountTokens.mockResolvedValueOnce({
        tokens: { data: [], map: {} },
        riskTokens: {
          data: [{ address: mixed, symbol: 'SAME' }],
          map: { [lower]: { balanceParsed: '3' } },
        },
      });
      expect(await scan()).toMatchObject({
        filteredRiskyCount: 1,
        filteredRiskyTokens: [{ tokenAddress: mixed, balanceParsed: '3' }],
      });
    });

    it.each(['sol--101', 'tron--0x2b6653dc'])(
      'keeps distinct case-sensitive contracts on %s',
      async (networkId) => {
        const { fetchAccountTokens, scan } = setup(networkId);
        fetchAccountTokens.mockResolvedValueOnce({
          tokens: tokenGroup('TaBc123'),
          riskTokens: tokenGroup('Tabc123'),
        });
        expect(await scan()).toMatchObject({
          assets: [{ tokenAddress: 'TaBc123' }],
          filteredRiskyCount: 1,
          filteredRiskyTokens: [{ tokenAddress: 'Tabc123' }],
        });
      },
    );

    it.each([
      {
        label: 'no risk balance map',
        response: {
          tokens: { data: [{ address: '0xunknown' }], map: {} },
          riskTokens: { data: [{ address: lower }] },
        },
      },
      {
        label: 'no ordinary token list',
        response: { riskTokens: { data: [{ address: lower }], map: {} } },
      },
      {
        label: 'only a risk level and no balances',
        response: {
          tokens: {
            data: [{ address: '0xunknown' }, { address: lower, riskLevel: 3 }],
            map: {},
          },
        },
      },
    ])(
      'blocks a prior balance with $label while retaining retry eligibility',
      async ({ response }) => {
        const { fetchAccountTokens, scan } = setup();
        fetchAccountTokens
          .mockResolvedValueOnce({ tokens: tokenGroup(lower) })
          .mockResolvedValueOnce(response)
          .mockRejectedValueOnce(new OneKeyLocalError('RPC error'));
        expect((await scan()).assets).toHaveLength(1);
        const partial = await scan('merge');
        const retry = await scan('retry');
        for (const result of [partial, retry]) {
          expect(result).toMatchObject({
            assets: [],
            failedScans: [{ networkId: 'evm--1' }],
            filteredRiskyCount: 0,
            filteredRiskyTokens: [],
          });
        }
        expect(fetchAccountTokens).toHaveBeenCalledTimes(3);
      },
    );

    it.each([
      { label: 'positive', balance: '3', count: 1 },
      { label: 'missing', balance: undefined, count: 0 },
      { label: 'invalid', balance: 'NaN', count: 0 },
      { label: 'zero', balance: '0', count: 0 },
    ])(
      'drops only the newly risky asset on incomplete scans and retries with a $label risk balance',
      async ({ balance, count }) => {
        const { fetchAccountTokens, scan } = setup();
        const safe = tokenGroup('0xkeep');
        const initial = tokenGroup(mixed);
        const incomplete = (address: string) => ({
          tokens: { data: [{ address: '0xunknown' }], map: {} },
          riskTokens: {
            data: [{ address, symbol: 'SAME' }],
            map:
              balance === undefined
                ? {}
                : { [address]: { balanceParsed: balance } },
          },
        });
        fetchAccountTokens
          .mockResolvedValueOnce({
            tokens: {
              data: [...initial.data, ...safe.data],
              map: { ...initial.map, ...safe.map },
            },
          })
          .mockResolvedValueOnce(incomplete(lower))
          .mockResolvedValueOnce(incomplete(mixed));
        const first = await scan();
        expect(first.assets.map((item) => item.tokenAddress)).toEqual([
          mixed,
          '0xkeep',
        ]);
        const partial = await scan('merge');
        const retry = await scan('retry');
        for (const result of [partial, retry]) {
          expect(result).toMatchObject({
            assets: [{ tokenAddress: '0xkeep' }],
            failedScans: [{ networkId: 'evm--1' }],
            filteredRiskyCount: count,
          });
          expect(result.filteredRiskyTokens).toHaveLength(count);
          if (count) {
            expect(result.filteredRiskyTokens).toMatchObject([
              { id: `evm--1::acc::${lower}`, balanceParsed: '3' },
            ]);
          }
        }
        expect(mockAtomState.value).toMatchObject({
          items: [{ tokenAddress: '0xkeep' }],
        });
      },
    );
  });

  it('keeps filtered token counts per address when retrying empty or unavailable balance queries', async () => {
    const token = { address: '0xrisky', riskLevel: 3 };
    const riskyTokens = {
      data: [token],
      map: { '0xrisky': { balanceParsed: '1' } },
    };
    const fetchAccountTokens = jest
      .fn()
      .mockResolvedValueOnce({
        tokens: riskyTokens,
        smallBalanceTokens: riskyTokens,
        riskTokens: {
          data: [token, { address: '0xother' }, { address: '0xempty' }],
          map: {
            ...riskyTokens.map,
            '0xother': { balanceParsed: '0.01' },
            '0xempty': { balanceParsed: '0' },
          },
        },
      })
      .mockResolvedValueOnce({
        tokens: { data: [{ address: '0xunavailable' }], map: {} },
        riskTokens: riskyTokens,
      })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ tokens: { data: [] } })
      .mockResolvedValueOnce({ tokens: { data: [] } });
    const service = new ServiceKeylessMigration({
      backgroundApi: createMockBackgroundApi({
        serviceToken: { fetchAccountTokens },
        serviceAllNetwork: {
          getAllNetworkAccounts: async () => ({
            accountsInfo: ['evm--1', 'evm--10'].map((networkId) => ({
              accountId: networkId,
              networkId,
              apiAddress: '0xSource',
            })),
          }),
        },
      }),
    });
    const source = {
      sourceWalletId: 'hd-keyless-1',
      skipAutoCreateMissingAccounts: true,
    };
    const initial = await service.scanSourceWalletAssets({
      ...source,
      networkIds: ['evm--1', 'evm--10'],
    });
    expect(initial).toMatchObject({
      assets: [],
      filteredRiskyCount: 3,
      filteredRiskyTokens: expect.arrayContaining([
        expect.objectContaining({
          networkId: 'evm--1',
          tokenAddress: '0xrisky',
          balanceParsed: '1',
        }),
        expect.objectContaining({
          networkId: 'evm--10',
          tokenAddress: '0xrisky',
          balanceParsed: '1',
        }),
        expect.objectContaining({
          tokenAddress: '0xother',
          balanceParsed: '0.01',
        }),
      ]),
      scannedCount: 2,
      scanTotalCount: 2,
      failedScans: [{ networkId: 'evm--10' }],
    });
    const retryOptions = {
      ...source,
      networkIds: ['evm--10'],
      scanMode: 'retry' as const,
      mergeWithPreviousScan: true,
    };
    const failedRetry = await service.scanSourceWalletAssets(retryOptions);
    expect(failedRetry).toMatchObject({
      filteredRiskyCount: 3,
      filteredRiskyTokens: initial.filteredRiskyTokens,
      failedScans: [{ networkId: 'evm--10' }],
    });
    const retry = await service.scanSourceWalletAssets(retryOptions);
    expect(retry).toMatchObject({
      assets: [],
      failedScans: [],
      filteredRiskyCount: 2,
      filteredRiskyTokens: initial.filteredRiskyTokens?.filter(
        (item) => item.networkId === 'evm--1',
      ),
    });
    const refreshed = await service.scanSourceWalletAssets({
      ...source,
      networkIds: ['evm--1'],
      mergeWithPreviousScan: true,
    });
    expect(refreshed).toMatchObject({
      assets: [],
      failedScans: [],
      filteredRiskyCount: 0,
      filteredRiskyTokens: [],
    });
    expect(fetchAccountTokens).toHaveBeenCalledTimes(5);
  });

  it('merges previously scanned assets and clears recovered failedScans when mergeWithPreviousScan is true', async () => {
    let retryRound = false;
    const fetchAccountTokens = jest.fn(
      async ({ networkId }: { networkId: string }) => {
        if (networkId === 'evm--1') {
          return {
            tokens: {
              data: [
                {
                  $key: 'evm--1_native',
                  isNative: true,
                  address: '',
                  symbol: 'ETH',
                  decimals: 18,
                },
              ],
              map: {
                'evm--1_native': {
                  balance: '1',
                  balanceParsed: '1',
                  fiatValue: '3000',
                },
              },
            },
          };
        }
        if (networkId === 'evm--10') {
          if (!retryRound) {
            throw new OneKeyLocalError('Temporary RPC error');
          }
          return {
            tokens: {
              data: [
                {
                  $key: 'evm--10_op',
                  isNative: false,
                  address: '0xop',
                  symbol: 'OP',
                  decimals: 18,
                },
              ],
              map: {
                'evm--10_op': {
                  balance: '10',
                  balanceParsed: '10',
                  fiatValue: '20',
                },
              },
            },
          };
        }
        throw new OneKeyLocalError('Persistent upstream error');
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'Keyless Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [{ id: 'hd-keyless-1--0', index: 0, name: 'Account #1' }],
        })),
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'evm--1', name: 'Ethereum' },
            { id: 'evm--10', name: 'Optimism' },
            { id: 'evm--50', name: 'XDC Network' },
          ],
        })),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts: jest.fn(async () => ({
          accountsInfo: [
            {
              accountId: 'acc0-evm1',
              networkId: 'evm--1',
              apiAddress: '0x1111111111',
              dbAccount: { id: 'acc0-evm1', address: '0x1111111111' },
            },
            {
              accountId: 'acc0-evm10',
              networkId: 'evm--10',
              apiAddress: '0x1111111111',
              dbAccount: { id: 'acc0-evm10', address: '0x1111111111' },
            },
            {
              accountId: 'acc0-evm50',
              networkId: 'evm--50',
              apiAddress: '0x1111111111',
              dbAccount: { id: 'acc0-evm50', address: '0x1111111111' },
            },
          ],
        })),
      },
      serviceToken: {
        fetchAccountTokens,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const first = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--1', 'evm--10', 'evm--50'],
      skipAutoCreateMissingAccounts: true,
    });
    expect(first.assets.map((a) => a.symbol)).toEqual(['ETH']);
    expect(first.failedScans?.map((f) => f.networkId)).toEqual([
      'evm--10',
      'evm--50',
    ]);

    retryRound = true;
    const merged = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      networkIds: ['evm--10', 'evm--50'],
      skipAutoCreateMissingAccounts: true,
      mergeWithPreviousScan: true,
    });

    // Preserves previously discovered ETH, adds recovered OP, removes evm--10 from failedScans.
    expect(merged.assets.map((a) => a.symbol)).toEqual(['ETH', 'OP']);
    expect(merged.failedScans?.map((f) => f.networkId)).toEqual(['evm--50']);
  });

  it('populates sourceAccountCount and targetAccount metadata on buildMigrationPlan and refreshes subsidy in place via refreshMigrationPlanSubsidy', async () => {
    let loggedIn = false;
    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallets: async () => ({ wallets: [{ id: 'hd-2' }] }),
        getWallet: jest.fn(async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          name: walletId === 'hd-keyless-1' ? 'My Keyless' : 'My HD Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [
            {
              id: 'hd-2--1',
              index: 1,
              name: 'Receiving Vault',
              idHash: 'hash-dst-1',
            },
          ],
        })),
        getNetworkAccount: jest.fn(
          async ({ networkId }: { networkId: string }) => ({
            id: `hd-2--${networkId}`,
            address: `0xTarget_${networkId}`,
          }),
        ),
        getSingletonAccountsOfWallet: jest.fn(async () => ({ accounts: [] })),
      },
      servicePrime: {
        isLoggedIn: jest.fn(async () => loggedIn),
      },
    });
    bgApi.serviceGas.estimateFee.mockImplementation(
      async (params?: Record<string, unknown>) => {
        if (params?.gasAccountEnabled && loggedIn) {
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
              quoteId: 'quote-refresh-1',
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

    const initialPlan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAccountCount: 3,
      sourceAssets: [usdt],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--1',
    });

    expect(initialPlan.sourceAccountCount).toBe(3);
    expect(initialPlan.targetAccountId).toBe('hd-2--1');
    expect(initialPlan.targetAccountName).toBe('Receiving Vault');
    expect(initialPlan.targetAccountIdHash).toBe('hash-dst-1');
    expect(initialPlan.requiresOneKeyIdLoginForSubsidy).toBe(true);
    expect(initialPlan.chains[0].usesSubsidy).toBe(false);

    // After OneKey ID sign-in, refreshMigrationPlanSubsidy re-quotes in place reusing the same planId.
    loggedIn = true;
    const refreshed = await service.refreshMigrationPlanSubsidy({
      planId: initialPlan.planId,
    });
    expect(refreshed).toBeDefined();
    expect(refreshed?.planId).toBe(initialPlan.planId);
    expect(refreshed?.requiresOneKeyIdLoginForSubsidy).toBe(false);
    expect(refreshed?.chains[0].usesSubsidy).toBe(true);
    expect(
      refreshed?.items[0].requiredEmergencyNativeGasAmount,
    ).toBeUndefined();
    expect(refreshed?.sourceAccountCount).toBe(3);
    expect(refreshed?.targetAccountName).toBe('Receiving Vault');
    const fetchedByOriginalId = await service.getMigrationPlan({
      planId: initialPlan.planId,
    });
    expect(fetchedByOriginalId?.chains[0].usesSubsidy).toBe(true);
  });

  it('expands all deriveTypes for mergeDeriveAssetsEnabled chains only on source (never target) in Step 5 missing check and batch creation', async () => {
    const btcDeriveMap = {
      default: {
        label: 'Nested SegWit',
        template: "m/49'/0'/$$INDEX$$'/0/0",
      },
      BIP84: {
        label: 'Native SegWit',
        template: "m/84'/0'/$$INDEX$$'/0/0",
      },
      BIP86: {
        label: 'Taproot',
        template: "m/86'/0'/$$INDEX$$'/0/0",
      },
      BIP44: {
        label: 'Legacy',
        template: "m/44'/0'/$$INDEX$$'/0/0",
      },
    };
    const btcDefaultSrcId = accountUtils.buildHDAccountId({
      walletId: 'hd-keyless-1',
      networkImpl: 'btc',
      index: 0,
      template: btcDeriveMap.default.template,
      isUtxo: true,
    });
    const startBatchCreateAccountsFlowForAllNetwork = jest.fn(async () => ({
      addedAccounts: [],
      failedAccounts: [],
    }));

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          name: walletId === 'hd-keyless-1' ? 'Keyless' : 'Target HD',
        })),
        getIndexedAccountsOfWallet: jest.fn(
          async ({ walletId }: { walletId: string }) => ({
            accounts: [
              {
                id: `${walletId}--0`,
                index: 0,
                name: 'Account #1',
              },
            ],
          }),
        ),
        getAccountsInSameIndexedAccountId: jest.fn(
          async ({ indexedAccountId }: { indexedAccountId: string }) => {
            if (indexedAccountId === 'hd-keyless-1--0') {
              return {
                accounts: [
                  {
                    id: btcDefaultSrcId,
                    type: EDBAccountType.UTXO,
                    impl: 'btc',
                    address: '3SourceNestedSegWitAddress',
                  },
                ],
              };
            }
            return { accounts: [] };
          },
        ),
      },
      serviceNetwork: {
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsCompatible: ['btc--0'],
        })),
        getVaultSettings: jest.fn(async () => ({
          impl: 'btc',
          isUtxo: true,
          mergeDeriveAssetsEnabled: true,
          softwareAccountDisabled: false,
          hardwareAccountEnabled: true,
          qrAccountEnabled: true,
          accountDeriveInfo: btcDeriveMap,
        })),
        getDeriveInfoMapOfNetwork: jest.fn(async () => btcDeriveMap),
        getDeriveInfoOfNetwork: jest.fn(async () => btcDeriveMap.default),
      },
      serviceBatchCreateAccount: {
        startBatchCreateAccountsFlowForAllNetwork,
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const summary = await service.checkMissingMigrationAddresses({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      networkIds: ['btc--0'],
    });

    // Source already has default, so it is missing the other 3 BTC deriveTypes;
    // missingNetworkIds must stay deduplicated to ['btc--0'].
    expect(summary.hasMissing).toBe(true);
    expect(summary.source).toMatchObject({
      walletId: 'hd-keyless-1',
      missingNetworkIds: ['btc--0'],
      missingPairCount: 3,
      existingAddressCount: 1,
      existingNetworkCount: 1,
    });
    // Target only checks default -> 1 missing pair.
    expect(summary.target).toMatchObject({
      walletId: 'hd-2',
      missingNetworkIds: ['btc--0'],
      missingPairCount: 1,
      existingNetworkCount: 0,
    });

    // Source batch-create sends all 3 missing deriveTypes.
    await service.completeMissingAddressesForWallet({
      walletId: 'hd-keyless-1',
      role: 'source',
      indexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['btc--0'],
    });
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-keyless-1',
        customNetworks: expect.arrayContaining([
          { networkId: 'btc--0', deriveType: 'BIP84', indexes: [0] },
          { networkId: 'btc--0', deriveType: 'BIP86', indexes: [0] },
          { networkId: 'btc--0', deriveType: 'BIP44', indexes: [0] },
        ]),
      }),
    );

    // Target batch-create only sends default.
    startBatchCreateAccountsFlowForAllNetwork.mockClear();
    await service.completeMissingAddressesForWallet({
      walletId: 'hd-2',
      role: 'target',
      indexedAccountIds: ['hd-2--0'],
      networkIds: ['btc--0'],
    });
    expect(startBatchCreateAccountsFlowForAllNetwork).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'hd-2',
        customNetworks: [
          { networkId: 'btc--0', deriveType: 'default', indexes: [0] },
        ],
      }),
    );
  });

  it('keeps account names intact and only labels non-default Bitcoin address formats', async () => {
    const btcDeriveMap = {
      default: {
        label: 'Nested SegWit',
        template: "m/49'/0'/$$INDEX$$'/0/0",
      },
      BIP86: {
        label: 'Taproot',
        template: "m/86'/0'/$$INDEX$$'/0/0",
      },
    };
    const getAllNetworkAccounts = jest.fn(async () => ({
      accountsInfo: [
        {
          accountId: 'acc-btc-default',
          networkId: 'btc--0',
          apiAddress: '3SourceDefault',
          deriveType: 'default',
          deriveInfo: { label: 'Nested SegWit' },
          dbAccount: {
            id: 'acc-btc-default',
            name: 'Account #1',
            address: '3SourceDefault',
          },
        },
        {
          accountId: 'acc-kaspa-official',
          networkId: 'kaspa--mainnet',
          apiAddress: 'kaspa:official001',
          deriveType: 'kaspaOfficial',
          deriveInfo: { label: 'Kaspa Official' },
          dbAccount: {
            id: 'acc-kaspa-official',
            name: 'Account #1',
            address: 'kaspa:official001',
          },
        },
      ],
    }));

    const getNetworkAccount = jest.fn(
      async ({
        networkId,
        deriveType,
      }: {
        networkId: string;
        deriveType: string;
      }) => {
        if (networkId === 'btc--0' && deriveType === 'BIP86') {
          return {
            id: 'acc-btc-taproot',
            name: 'Account #1',
            address: 'bc1pTaprootSource',
          };
        }
        return undefined;
      },
    );

    const bgApi = createMockBackgroundApi({
      serviceAccount: {
        getWallet: jest.fn(async () => ({
          id: 'hd-keyless-1',
          name: 'Keyless Wallet',
        })),
        getIndexedAccountsOfWallet: jest.fn(async () => ({
          accounts: [{ id: 'hd-keyless-1--0', index: 0, name: 'Account #1' }],
        })),
        getNetworkAccount,
      },
      serviceNetwork: {
        getAllNetworks: jest.fn(async () => ({
          networks: [
            { id: 'btc--0', name: 'Bitcoin', shortname: 'BTC' },
            { id: 'kaspa--mainnet', name: 'Kaspa', shortname: 'KAS' },
          ],
        })),
        getVaultSettings: jest.fn(
          async ({ networkId }: { networkId: string }) => {
            if (networkId === 'btc--0') {
              return {
                impl: 'btc',
                isUtxo: true,
                mergeDeriveAssetsEnabled: true,
                accountDeriveInfo: btcDeriveMap,
              };
            }
            return {
              impl: 'kaspa',
              isUtxo: true,
              mergeDeriveAssetsEnabled: false,
            };
          },
        ),
        getDeriveInfoMapOfNetwork: jest.fn(async () => btcDeriveMap),
      },
      serviceAllNetwork: {
        getAllNetworkAccounts,
      },
      serviceToken: {
        fetchAccountTokens: jest.fn(
          async ({
            expectedAccountAddress,
          }: {
            expectedAccountAddress: string;
          }) => {
            const key = `native-${expectedAccountAddress}`;
            const isKaspa = expectedAccountAddress.startsWith('kaspa:');
            return {
              tokens: {
                data: [
                  {
                    $key: key,
                    address: '',
                    symbol: isKaspa ? 'KAS' : 'BTC',
                    name: isKaspa ? 'Kaspa' : 'Bitcoin',
                    decimals: 8,
                    isNative: true,
                    riskLevel: 0,
                  },
                ],
                map: {
                  [key]: {
                    balance: '1',
                    balanceParsed: '1',
                    fiatValue: '100',
                  },
                },
              },
            };
          },
        ),
      },
    });

    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const scanResult = await service.scanSourceWalletAssets({
      sourceWalletId: 'hd-keyless-1',
      sourceIndexedAccountIds: ['hd-keyless-1--0'],
      networkIds: ['btc--0', 'kaspa--mainnet'],
      skipAutoCreateMissingAccounts: true,
    });

    expect(getAllNetworkAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
        includingNotEqualGlobalDeriveTypeAccount: true,
      }),
    );
    expect(getNetworkAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'btc--0',
        deriveType: 'BIP86',
      }),
    );
    expect(scanResult.assets).toHaveLength(3);
    expect(scanResult.assets.map((a) => a.sourceAccountName)).toEqual([
      'Account #1',
      'Account #1',
      'Account #1',
    ]);
    expect(scanResult.assets.filter((a) => a.sourceDeriveLabel)).toEqual([
      expect.objectContaining({
        networkId: 'btc--0',
        sourceDeriveLabel: 'Taproot',
      }),
    ]);
  });

  it('retains the original destination issues on retry without trying to transfer those assets', async () => {
    const base = createMockBackgroundApi();
    const api = createMockBackgroundApi({
      serviceAccount: {
        ...base.serviceAccount,
        getNetworkAccount: jest.fn(
          async ({ networkId }: { networkId: string }) =>
            networkId === 'evm--1'
              ? base.serviceAccount.getNetworkAccount({ networkId })
              : undefined,
        ),
      },
      serviceNetwork: {
        getNetworkIdsCompatibleWithWalletId: jest.fn(async () => ({
          networkIdsIncompatible: ['evm--10'],
        })),
      },
    });
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      skipAutoCreateMissingAccounts: true,
      sourceAssets: [
        makeAsset({ id: 'selected' }),
        makeAsset({
          id: 'unsupported',
          networkId: 'evm--10',
          networkName: 'Optimism',
        }),
        makeAsset({
          id: 'missing',
          networkId: 'evm--137',
          networkName: 'Polygon',
        }),
      ],
    });
    await service.selectMigrationItems({
      planId,
      selectedItemIds: ['selected'],
    });
    await service.estimateMigrationPlanFees({ planId, skipSubsidy: true });
    const send = api.serviceSend.signAndSendTransaction;
    send.mockRejectedValueOnce(new OneKeyLocalError('Signing failed'));
    const params = { planId, includeNativeGasSweep: true };
    const result = await approveSelection(service, params);
    expect(result).toMatchObject({
      totalCount: 1,
      failedCount: 1,
      skippedCount: 0,
    });
    expect(result.review?.assets).toHaveLength(2);
    expect(result.review?.assets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'unsupported',
          unsupportedTargetReason: 'incompatibleNetwork',
        }),
        expect.objectContaining({
          id: 'missing',
          unsupportedTargetReason: 'skippedAutoCreateMissingAccounts',
        }),
      ]),
    );
    const retried = await approveNative(service, params, ['selected']);
    expect(retried).toMatchObject({
      totalCount: 1,
      succeededCount: 1,
      failedCount: 0,
    });
    expect(retried.review).toEqual(result.review);
    expect(retried.items.map((item) => item.id)).toEqual(['selected']);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('only estimates and executes the selected tokens but keeps native gas and the complete preview', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const native = makeAsset({});
    const token = makeAsset({
      id: 'token',
      tokenAddress: '0xabc',
      symbol: 'ABC',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const dust = {
      ...token,
      id: 'dust',
      tokenAddress: '0xdef',
      fiatValue: '0.02',
    };
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: native.sourceWalletId,
      targetWalletId: 'hd-2',
      sourceAssets: [native, token, dust],
      networkIssues: [
        {
          networkId: 'evm--10',
          networkName: 'Optimism',
          failed: false,
          remaining: true,
        },
      ],
      nonDirectHoldings: {
        hasAny: true,
        defiPositionCount: 0,
        defiFiatValue: '0',
        perpsEquityUsd: '0',
        nftCount: 3,
      },
      skipAutoCreateMissingAccounts: true,
    });
    for (const ids of [[], ['unknown']]) {
      // eslint-disable-next-line no-await-in-loop
      await expect(
        service.selectMigrationItems({ planId, selectedItemIds: ids }),
      ).rejects.toThrow();
    }
    await service.selectMigrationItems({ planId, selectedItemIds: [token.id] });
    const estimated = await service.estimateMigrationPlanFees({
      planId,
      skipSubsidy: true,
    });
    expect(estimated?.items.map((i) => i.id)).toEqual([token.id]);
    expect(estimated?.hasNativeGasItems).toBe(false);
    expect(estimated?.insufficientGasChainCount).toBe(0);
    expect(estimated?.chains[0].nativeBalance).toBe('1');
    expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
    const preview = await service.getMigrationPlan({
      planId,
      forPreview: true,
    });
    expect(preview?.items).toHaveLength(3);
    expect(preview?.excludedItemIds).toEqual(
      expect.arrayContaining([native.id, dust.id]),
    );
    await service.selectMigrationItems({
      planId,
      selectedItemIds: [token.id, native.id],
    });
    expect(
      (await service.getMigrationPlan({ planId }))?.hasNativeGasItems,
    ).toBe(true);
    await service.selectMigrationItems({ planId, selectedItemIds: [token.id] });
    const refreshed = await service.refreshMigrationPlanAfterGasTopUp({
      planId,
      networkId: native.networkId,
    });
    expect(refreshed?.items.map((i) => i.id)).toEqual([token.id]);
    const result = await approveSelection(service, {
      planId,
      includeNativeGasSweep: true,
    });
    expect(result.items.map((i) => i.id)).toEqual([token.id]);
    expect(result.review?.assets.map((i) => i.id).toSorted()).toEqual(
      [dust.id, native.id].toSorted(),
    );
    expect(result.review?.networks).toMatchObject([
      { networkId: 'evm--10', remaining: true },
    ]);
    expect(result.review?.holdings?.nftCount).toBe(3);
    expect(mockAtomState.value).toMatchObject({ review: result.review });
    expect(result.totalCount).toBe(1);
    expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
  });

  describe('per-item fee estimation', () => {
    const wallets = { sourceWalletId: 'hd-keyless-1', targetWalletId: 'hd-2' };
    const sourceIndexedAccountId = 'hd-keyless-1--0';
    const native = makeAsset({ id: 'native', sourceIndexedAccountId });
    const token = makeAsset({
      id: 'token',
      tokenAddress: '0xabc',
      symbol: 'ABC',
      fiatValue: '5000',
      sourceIndexedAccountId,
      isNative: false,
      isNativeMaxSweep: false,
    });
    const next = {
      ...token,
      id: 'next',
      tokenAddress: '0xdef',
      fiatValue: '1',
    };

    function estimationFrames() {
      return jest
        .mocked(keylessMigrationProgressAtom.set)
        .mock.calls.flatMap(([frame]) =>
          frame &&
          typeof frame === 'object' &&
          frame.phase === EKeylessMigrationPhase.Estimating
            ? [frame]
            : [],
        );
    }

    it('shares the scan concurrency limit across networks and refills slots in display order', async () => {
      const limit = PROMISE_CONCURRENCY_LIMIT;
      const tail = Array.from({ length: limit }, (_, i) => ({
        ...token,
        id: `tail-${i}`,
        tokenAddress: `0x10${i}`,
        networkId: 'evm--10',
        fiatValue: String(100 - i),
      }));
      const otherAccount = {
        ...token,
        id: 'other',
        sourceIndexedAccountId: 'hd-keyless-1--1',
        sourceAccountId: "hd-keyless-1--m/44'/60'/1'/0/0",
        sourceAddress: '0xOther',
        tokenAddress: '0x456',
        fiatValue: '10000',
      };
      const otherAddress = {
        ...token,
        id: 'other-address',
        sourceAccountId: "hd-keyless-1--m/44'/60'/0'/0/1",
        sourceAddress: '0xSecondAddress',
        tokenAddress: '0x789',
      };
      // The smaller network comes first in the input. On the larger network
      // the first account stays first even though the second has more value.
      const ordered = [
        token,
        next,
        otherAddress,
        otherAccount,
        ...tail,
        native,
      ];
      const ids = ordered.map((item) => item.id);
      const gates = ordered.map(() => Promise.withResolvers<void>());
      const started: string[] = [];
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({
        backgroundApi: {
          ...api,
          serviceGas: {
            estimateFee: async ({
              encodedTx,
            }: {
              encodedTx: { tokenAddress?: string };
            }) => {
              const index = ordered.findIndex(
                (item) => item.tokenAddress === (encodedTx.tokenAddress ?? ''),
              );
              started.push(ids[index]);
              await gates[index].promise;
              if (ids[index] === next.id) {
                throw new OneKeyLocalError('quote failed');
              }
              return api.serviceGas.estimateFee();
            },
          },
        },
      });
      const pending = service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [
          ...tail.toReversed(),
          next,
          otherAccount,
          otherAddress,
          native,
          token,
        ],
        skipSubsidy: true,
      });
      const snapshot = async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
        return { started: [...started], frame: estimationFrames().at(-1) };
      };
      const initial = await snapshot();
      // Finish the second request first. Its failure must not stall the queue.
      gates[1].resolve();
      const afterFailure = await snapshot();
      gates[0].resolve();
      const afterSuccess = await snapshot();
      for (const gate of gates) gate.resolve();
      const plan = await pending;
      expect(initial.started).toEqual(ids.slice(0, limit));
      expect(initial.frame).toMatchObject({
        activeItemIds: initial.started,
        currentItemId: token.id,
        completedCount: 0,
      });
      expect(afterFailure.started).toEqual(ids.slice(0, limit + 1));
      expect(afterFailure.frame).toMatchObject({
        activeItemIds: afterFailure.started.filter((id) => id !== next.id),
        currentItemId: token.id,
        completedCount: 1,
        failedCount: 1,
        items: [
          {
            id: next.id,
            status: EKeylessMigrationItemStatus.FeeEstimateFailed,
          },
        ],
      });
      expect(afterSuccess.started).toEqual(ids.slice(0, limit + 2));
      expect(afterSuccess.frame).toMatchObject({
        currentItemId: otherAddress.id,
        completedCount: 2,
        items: [{ id: token.id }, { id: next.id }],
      });
      expect(started).toEqual(ids);
      const frames = estimationFrames();
      for (const frame of frames) {
        const active = frame.activeItemIds ?? [];
        expect(active.length).toBeLessThanOrEqual(limit);
        expect(frame.currentItemId).toBe(active[0]);
        expect(frame.items).toHaveLength(frame.completedCount);
        expect(frame.items.some((item) => active.includes(item.id))).toBe(
          false,
        );
      }
      expect(frames.at(-1)).toMatchObject({
        planId: plan.planId,
        totalCount: ids.length,
        completedCount: ids.length,
        failedCount: 1,
        activeItemIds: [],
      });
    });

    it('counts each selected asset once when a subsidy probe falls back to self-pay', async () => {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.prepareScannedAssetPreview({
        ...wallets,
        sourceAssets: [native, next, token],
      });
      await service.selectMigrationItems({
        planId,
        selectedItemIds: [token.id, next.id],
      });
      api.serviceGas.estimateFee.mockRejectedValueOnce(
        new OneKeyLocalError('subsidy unavailable'),
      );
      const plan = await service.estimateMigrationPlanFees({ planId });
      const requests = api.serviceGas.estimateFee.mock.calls;
      expect(requests).toHaveLength(3);
      expect(
        requests.filter(([quote]) => quote?.gasAccountEnabled),
      ).toHaveLength(2);
      expect(
        requests.filter(([quote]) => !quote?.gasAccountEnabled),
      ).toMatchObject([[{ encodedTx: { tokenAddress: token.tokenAddress } }]]);
      expect(plan?.readyItemCount).toBe(2);
      const frames = estimationFrames();
      expect(frames[0]).toMatchObject({
        planId,
        totalCount: 2,
        completedCount: 0,
        activeItemIds: [token.id, next.id],
        items: [],
      });
      expect(frames.at(-1)).toMatchObject({
        planId,
        totalCount: 2,
        completedCount: 2,
        activeItemIds: [],
        items: [
          { id: token.id, payer: 'user', estimatedFeeNative: '0.001' },
          { id: next.id },
        ],
      });
      expect(frames.at(-1)?.currentItemId).toBeUndefined();
      expect(mockAtomState.value).toMatchObject({
        planId,
        phase: EKeylessMigrationPhase.Ready,
      });
    });

    it.each(['resume', 'cancel'] as const)(
      'does not start more fee requests after a pause and handles %s',
      async (action) => {
        const api = createMockBackgroundApi();
        const fee = await api.serviceGas.estimateFee();
        const gate = Promise.withResolvers<void>();
        const request = api.serviceGas.estimateFee
          .mockClear()
          .mockImplementation(async () => {
            await gate.promise;
            return fee;
          });
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const sourceAssets = Array.from(
          { length: PROMISE_CONCURRENCY_LIMIT + 3 },
          (_, index) => ({
            ...token,
            id: `asset-${index}`,
            tokenAddress: `0x11${index}`,
          }),
        );
        const { planId } = await service.prepareScannedAssetPreview({
          ...wallets,
          sourceAssets,
        });
        const pending = service.estimateMigrationPlanFees({ planId });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(request).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
        const { estimateId } = await service.getMigrationProgress();
        expect(estimateId).toBeTruthy();
        const job = { planId, estimateId: estimateId ?? '' };
        await service.controlMigrationEstimate({ ...job, action: 'pause' });
        gate.resolve();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(request).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
        await service.controlMigrationEstimate({
          ...job,
          estimateId: 'stale',
          action: 'resume',
        });
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(request).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
        const completion = pending.catch((error: unknown) => error);
        await service.controlMigrationEstimate({ ...job, action });
        const outcome = await completion;
        if (action === 'resume') {
          expect(outcome).toMatchObject({ isFeeEstimated: true });
          expect(request).toHaveBeenCalledTimes(sourceAssets.length);
        } else {
          expect(outcome).toBeInstanceOf(OneKeyLocalError);
          expect(request).toHaveBeenCalledTimes(PROMISE_CONCURRENCY_LIMIT);
          await service.selectMigrationItems({
            planId,
            selectedItemIds: [sourceAssets[0].id],
          });
          const second = await service.estimateMigrationPlanFees({ planId });
          expect(second?.items).toHaveLength(1);
        }
      },
    );

    it('discards an in-flight estimate when the selection changes', async () => {
      const api = createMockBackgroundApi();
      const started = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      api.serviceGas.estimateFee.mockImplementationOnce(async () => {
        started.resolve();
        await release.promise;
        return createMockBackgroundApi().serviceGas.estimateFee();
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.prepareScannedAssetPreview({
        ...wallets,
        sourceAssets: [token, native],
      });
      const pending = service.estimateMigrationPlanFees({ planId });
      await started.promise;
      expect(mockAtomState.value).toMatchObject({
        planId,
        phase: EKeylessMigrationPhase.Estimating,
        currentItemId: token.id,
      });
      await service.selectMigrationItems({
        planId,
        selectedItemIds: [native.id],
      });
      const current = await service.estimateMigrationPlanFees({ planId });
      expect(current?.items).toMatchObject([{ id: native.id }]);
      jest.mocked(keylessMigrationProgressAtom.set).mockClear();
      release.resolve();
      await expect(pending).rejects.toThrow(OneKeyLocalError);
      expect(keylessMigrationProgressAtom.set).not.toHaveBeenCalled();
      expect(await service.getMigrationPlan({ planId })).toEqual(current);
    });

    it('counts unavailable destinations without requesting fees', async () => {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const { planId } = await service.prepareScannedAssetPreview({
        ...wallets,
        sourceAssets: [token],
      });
      api.serviceAccount.getNetworkAccount.mockRejectedValueOnce(
        new OneKeyLocalError('unavailable'),
      );
      await service.estimateMigrationPlanFees({ planId });
      expect(estimationFrames().at(-1)).toMatchObject({
        planId,
        totalCount: 1,
        completedCount: 1,
        items: [
          {
            id: token.id,
            status: EKeylessMigrationItemStatus.UnsupportedTarget,
          },
        ],
      });
      expect(api.serviceGas.estimateFee).not.toHaveBeenCalled();
    });

    it('keeps a failed estimate distinct from insufficient gas on the same chain', async () => {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      api.serviceGas.estimateFee.mockRejectedValueOnce(
        new OneKeyLocalError('quote failed'),
      );
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [token, next],
        skipSubsidy: true,
      });
      expect(plan.items).toMatchObject([
        { id: token.id, status: EKeylessMigrationItemStatus.FeeEstimateFailed },
        { id: next.id, status: EKeylessMigrationItemStatus.InsufficientGas },
      ]);
      expect(plan.items[0].requiredEmergencyNativeGasAmount).toBeUndefined();
      expect(plan.items[1].requiredEmergencyNativeGasAmount).toBeDefined();
      expect(estimationFrames().at(-1)).toMatchObject({
        planId: plan.planId,
        totalCount: 2,
        completedCount: 2,
        items: [
          {
            id: token.id,
            status: EKeylessMigrationItemStatus.FeeEstimateFailed,
          },
          { id: next.id },
        ],
      });
    });

    it('reserves native gas and only sends and retries the token with a valid quote', async () => {
      const api = createMockBackgroundApi();
      api.serviceSend.buildUnsignedTx.mockRejectedValueOnce(
        new OneKeyLocalError('build failed'),
      );
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [token, native, next],
      });
      expect(plan.hasNativeGasItems).toBe(false);
      expect(plan.readyItemCount).toBe(1);
      expect(plan.items).toMatchObject([
        { id: token.id, status: EKeylessMigrationItemStatus.FeeEstimateFailed },
        { id: next.id, status: EKeylessMigrationItemStatus.Ready },
        {
          id: native.id,
          status: EKeylessMigrationItemStatus.NativeGasReserved,
        },
      ]);
      expect(estimationFrames().at(-1)).toMatchObject({
        failedCount: 1,
        skippedCount: 1,
        succeededCount: 1,
      });
      const params = { planId: plan.planId, includeNativeGasSweep: true };
      api.serviceSend.signAndSendTransaction.mockRejectedValueOnce(
        new OneKeyLocalError('broadcast failed'),
      );
      const sent = await approveSelection(service, params);
      expect(sent).toMatchObject({
        failedCount: 1,
        skippedCount: 2,
        completedCount: 3,
      });
      const retried = await retryTokens(service, params);
      expect(retried).toMatchObject({
        succeededCount: 1,
        failedCount: 0,
        skippedCount: 2,
      });
      const signed = api.serviceSend.signAndSendTransaction.mock.calls;
      expect(signed).toHaveLength(2);
      for (const [request] of signed) {
        expect(request).toMatchObject({
          unsignedTx: { encodedTx: { tokenAddress: next.tokenAddress } },
        });
      }
    });

    it('only reserves gas for the source account and network of the failed token', async () => {
      const api = createMockBackgroundApi();
      api.serviceSend.buildUnsignedTx.mockRejectedValueOnce(
        new OneKeyLocalError('build failed'),
      );
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [
          token,
          native,
          { ...native, id: 'other-network', networkId: 'evm--10' },
          {
            ...native,
            id: 'other-address',
            sourceAccountId: "hd-keyless-1--m/44'/60'/0'/0/1",
            sourceAddress: '0xSecondAddress',
          },
        ],
      });
      expect(plan.hasNativeGasItems).toBe(true);
      const result = await approveSelection(service, {
        planId: plan.planId,
        signOnly: false,
        includeNativeGasSweep: true,
      });
      expect(result).toMatchObject({
        succeededCount: 2,
        failedCount: 0,
        skippedCount: 2,
        items: [
          {
            id: token.id,
            status: EKeylessMigrationItemStatus.FeeEstimateFailed,
          },
          {
            id: native.id,
            status: EKeylessMigrationItemStatus.NativeGasReserved,
          },
          {
            id: 'other-network',
            status: EKeylessMigrationItemStatus.Succeeded,
          },
          {
            id: 'other-address',
            status: EKeylessMigrationItemStatus.Succeeded,
          },
        ],
      });
    });

    it('skips all failed quotes without authentication and permits fresh estimates', async () => {
      const api = createMockBackgroundApi();
      api.serviceGas.estimateFee
        .mockRejectedValueOnce(new OneKeyLocalError('subsidy failed'))
        .mockRejectedValueOnce(new OneKeyLocalError('quote failed'));
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [native],
      });
      await expect(
        service.prepareMigrationNativeReview({
          planId: plan.planId,
          signOnly: true,
          selectedItemIds: [native.id],
        }),
      ).rejects.toThrow('Invalid migration selection');
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).not.toHaveBeenCalled();
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
      const recovered = await service.estimateMigrationPlanFees({
        planId: plan.planId,
      });
      expect(recovered?.readyItemCount).toBe(1);
    });

    it('requires transaction size for UTXO rates but not for absolute fees', () => {
      const common = {
        feeDecimals: 0,
        feeSymbol: 'sat',
        nativeDecimals: 8,
        nativeSymbol: 'BTC',
      };
      const rate = { common, feeUTXO: { feeRate: '2' } };
      expect(() => estimateNativeFeeFromUnit(rate)).toThrow(OneKeyLocalError);
      expect(estimateNativeFeeFromUnit(rate, 200)).toBe('0.000004');
      expect(
        estimateNativeFeeFromUnit({ common, feeUTXO: { feeValue: '300' } }),
      ).toBe('0.000003');
    });

    it('calculates Solana base and compute fees using the unsigned transaction', async () => {
      const networkId = 'sol--101';
      const buildEstimateFeeParams = jest.fn(async () => ({
        estimateFeeParams: {
          estimateFeeParamsSol: {
            computeUnitLimit: '200000',
            computeUnitPriceDecimals: 6,
            baseFee: '5000',
          },
        },
      }));
      const api = createMockBackgroundApi({
        serviceGas: {
          buildEstimateFeeParams,
          estimateFee: async () => ({
            common: { feeDecimals: 0, nativeDecimals: 9, nativeSymbol: 'SOL' },
            feeSol: [{ computeUnitPrice: '10' }],
          }),
        },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const params = { ...wallets, sourceAssets: [{ ...native, networkId }] };
      const plan = await service.buildMigrationPlan(params);
      expect(buildEstimateFeeParams).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId,
          accountId: native.sourceAccountId,
          encodedTx: expect.anything(),
        }),
      );
      expect(plan.items[0].estimatedFeeNative).toBe('0.000005002');
      buildEstimateFeeParams.mockRejectedValueOnce(
        new OneKeyLocalError('missing compute limit'),
      );
      const failed = await service.buildMigrationPlan(params);
      expect(failed.items[0].status).toBe(
        EKeylessMigrationItemStatus.FeeEstimateFailed,
      );
    });

    const tronOffer = {
      common: {
        baseFee: '0',
        feeDecimals: 6,
        feeSymbol: 'TRX',
        nativeDecimals: 6,
        nativeSymbol: 'TRX',
        nativeTokenPrice: 0.2,
      },
      feeTron: [{ originalFee: 13_500_000 }],
      tronResourceRental: { free: true },
    };
    const tronAssets = [
      token,
      { ...native, symbol: 'TRX', balanceParsed: '20' },
    ].map((row) => ({ ...row, networkId: 'tron--0x2b6653dc', decimals: 6 }));

    it('uses the higher of the quoted TRX fee and the full burn cost for a TRON resource offer', async () => {
      let baseFee = '3';
      const api = createMockBackgroundApi({
        serviceGas: {
          estimateFee: async () => ({
            ...tronOffer,
            common: { ...tronOffer.common, baseFee },
          }),
        },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const params = { ...wallets, sourceAssets: [tronAssets[0]] };
      const plan = await service.buildMigrationPlan(params);
      expect(plan.items[0].usesTronEnergySubsidy).not.toBe(true);
      expect(plan.chains[0].estimatedTotalGasNative).toBe('13.5');
      expect(plan.items[0].status).toBe(
        EKeylessMigrationItemStatus.InsufficientGas,
      );
      baseFee = '15';
      const higher = await service.buildMigrationPlan(params);
      expect(higher.chains[0].estimatedTotalGasNative).toBe('15');
    });

    it('quotes the TRX burn cost for an unconfirmed zero-fee rental offer', async () => {
      const api = createMockBackgroundApi({
        serviceGas: { estimateFee: async () => tronOffer },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: tronAssets,
      });
      expect(plan.items[0]).toMatchObject({
        payer: 'user',
        status: EKeylessMigrationItemStatus.Ready,
        estimatedFeeNative: '13.5',
        estimatedFeeFiat: '2.7',
        approvedMaxFeeNative: '16.875',
      });
      expect(plan.items[0].usesTronEnergySubsidy).toBeFalsy();
      expect(plan.items[0].sponsoredFee).toBeUndefined();
      expect(plan.chains[0]).toMatchObject({
        estimatedTotalGasNative: '13.5',
        usesSubsidy: false,
      });
    });

    it.each([
      { baseFee: '0', cap: '0', reason: 'subsidy' },
      { baseFee: '3', cap: '3.75', reason: 'higher' },
    ])(
      'blocks a TRON rental offer after $baseFee TRX approval on both send and retry',
      async ({ baseFee, cap, reason }) => {
        const offer = {
          ...tronOffer,
          common: { ...tronOffer.common, baseFee },
        };
        const estimateFee = jest
          .fn()
          .mockResolvedValue({ ...offer, tronResourceRental: undefined });
        const api = createMockBackgroundApi({ serviceGas: { estimateFee } });
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const plan = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: tronAssets,
        });
        expect(plan.items[0].approvedMaxFeeNative).toBe(cap);
        estimateFee.mockResolvedValue(offer);
        const request = {
          planId: plan.planId,
          selectedItemIds: [token.id],
          includeNativeGasSweep: false,
          signOnly: false,
        };
        const result = await service.executeMigrationPlan(request);
        expect(result.items[0].failureReason).toBe(reason);
        const retry = await service.retryFailedItems(request);
        expect(retry.items[0].failureReason).toBe(reason);
        expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
      },
    );

    it('accepts a free TRON transfer when the original fee was nonzero', async () => {
      const api = createMockBackgroundApi({
        serviceGas: {
          estimateFee: async () => ({
            ...tronOffer,
            tronResourceRental: undefined,
          }),
        },
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        ...wallets,
        sourceAssets: [tronAssets[0]],
        skipSubsidy: true,
      });
      expect(plan.items[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.Ready,
        estimatedFeeNative: '0',
        estimatedFeeSymbol: 'TRX',
      });
      expect(plan.insufficientGasChainCount).toBe(0);
    });

    it.each([undefined, 'invalid', '-1', '0'])(
      'distinguishes missing or malformed prices from an explicit free quote (%s)',
      async (gasPrice) => {
        const api = createMockBackgroundApi({
          serviceGas: {
            estimateFee: async () => ({
              common: {
                feeDecimals: 9,
                nativeDecimals: 18,
                nativeSymbol: 'ETH',
              },
              gas:
                gasPrice === undefined ? [] : [{ gasPrice, gasLimit: '50000' }],
            }),
          },
        });
        const service = new ServiceKeylessMigration({ backgroundApi: api });
        const plan = await service.buildMigrationPlan({
          ...wallets,
          sourceAssets: [native],
        });
        const [item] = plan.items;
        if (gasPrice === '0') {
          expect(item.status).toBe(EKeylessMigrationItemStatus.Ready);
          expect(item.estimatedFeeNative).toBe('0');
        } else {
          expect(item.status).toBe(
            EKeylessMigrationItemStatus.FeeEstimateFailed,
          );
          expect(item.estimatedFeeNative).toBeUndefined();
          expect(item.estimatedFeeFiat).toBeUndefined();
        }
      },
    );
  });

  it('summarizeProgressCounts counts UnsupportedTarget and InsufficientGas items as skipped', () => {
    const counts = summarizeProgressCounts([
      makeAsset({ id: 'a', status: EKeylessMigrationItemStatus.Succeeded }),
      makeAsset({ id: 'b', status: EKeylessMigrationItemStatus.Failed }),
      makeAsset({ id: 'c', status: EKeylessMigrationItemStatus.Skipped }),
      makeAsset({
        id: 'd',
        status: EKeylessMigrationItemStatus.UnsupportedTarget,
      }),
      makeAsset({
        id: 'e',
        status: EKeylessMigrationItemStatus.InsufficientGas,
      }),
      makeAsset({ id: 'f', status: EKeylessMigrationItemStatus.Ready }),
    ]);
    expect(counts).toEqual({
      totalCount: 6,
      completedCount: 5,
      succeededCount: 1,
      failedCount: 1,
      skippedCount: 3,
    });
  });

  it('extractDefaultFeeInfoUnit handles Fast user-paid, 5-tier/4-tier EIP-1559 normalization, Tron index 0, and sponsored standard tier', () => {
    const common = {
      baseFee: '10',
      feeDecimals: 9,
      feeSymbol: 'Gwei',
      nativeDecimals: 18,
      nativeSymbol: 'ETH',
      nativeTokenPrice: 3000,
    };
    const makeEip = (maxFeePerGas: string) => ({
      baseFeePerGas: '10',
      maxFeePerGas,
      maxPriorityFeePerGas: '2',
      gasLimit: '21000',
      gasLimitForDisplay: '21000',
    });

    // 3-tier user-paid -> Fast (index 2), Tron -> index 0
    const multiPreset = extractDefaultFeeInfoUnit({
      common,
      gas: [
        { gasPrice: '10', gasLimit: '21000' },
        { gasPrice: '20', gasLimit: '21000' },
        { gasPrice: '35', gasLimit: '21000' },
      ],
      gasEIP1559: [makeEip('15'), makeEip('25'), makeEip('45')],
      feeUTXO: [
        { feeRate: '5', feeValue: '1000' },
        { feeRate: '12', feeValue: '2400' },
        { feeRate: '28', feeValue: '5600' },
      ],
      feeTron: [
        {
          accountInfo: {
            energyTotal: 0,
            energyUsed: 0,
            freeEnergyTotal: 0,
            freeEnergyUsed: 0,
          },
          requiredBandwidth: 268,
          requiredEnergy: 65_000,
          originalFee: 13.5,
          balances: {},
          tokenPrices: {},
          info: {
            orderPrice: 0,
            prices: {},
            ratio: '1',
            pledgeMinute: 10,
            payCoinAmt: 0,
            payCoinCode: 'TRX',
            extraTrxNum: 0,
            purchaseTRXFee: 0,
            exchangeFee: 0,
          },
        },
        {
          accountInfo: {
            energyTotal: 0,
            energyUsed: 0,
            freeEnergyTotal: 0,
            freeEnergyUsed: 0,
          },
          requiredBandwidth: 268,
          requiredEnergy: 65_000,
          originalFee: 99,
          balances: {},
          tokenPrices: {},
          info: {
            orderPrice: 0,
            prices: {},
            ratio: '1',
            pledgeMinute: 10,
            payCoinAmt: 0,
            payCoinCode: 'TRX',
            extraTrxNum: 0,
            purchaseTRXFee: 0,
            exchangeFee: 0,
          },
        },
      ],
    });
    expect(multiPreset?.gas?.gasPrice).toBe('35');
    expect(multiPreset?.gasEIP1559?.maxFeePerGas).toBe('45');
    expect(multiPreset?.feeUTXO?.feeRate).toBe('28');
    expect(multiPreset?.feeTron?.originalFee).toBe(13.5);

    // 5-tier EIP-1559 -> user-paid picks index 4, sponsored picks index 2
    const fiveTier = {
      common,
      gasEIP1559: [
        makeEip('10'),
        makeEip('18'),
        makeEip('25'),
        makeEip('35'),
        makeEip('50'),
      ],
    };
    expect(extractDefaultFeeInfoUnit(fiveTier)?.gasEIP1559?.maxFeePerGas).toBe(
      '50',
    );
    expect(
      extractDefaultFeeInfoUnit(fiveTier, { sponsored: true })?.gasEIP1559
        ?.maxFeePerGas,
    ).toBe('25');

    // 4-tier non-5 EIP-1559 -> user-paid caps to index 2 (not non-standard index 3)
    const fourTier = {
      common,
      gasEIP1559: [makeEip('10'), makeEip('20'), makeEip('30'), makeEip('99')],
    };
    expect(extractDefaultFeeInfoUnit(fourTier)?.gasEIP1559?.maxFeePerGas).toBe(
      '30',
    );

    // Sponsored 3-tier gas & UTXO -> picks standard index 1
    const sponsoredPreset = extractDefaultFeeInfoUnit(
      {
        common,
        gas: [
          { gasPrice: '10', gasLimit: '21000' },
          { gasPrice: '20', gasLimit: '21000' },
          { gasPrice: '35', gasLimit: '21000' },
        ],
        feeUTXO: [
          { feeRate: '5', feeValue: '1000' },
          { feeRate: '12', feeValue: '2400' },
          { feeRate: '28', feeValue: '5600' },
        ],
      },
      { sponsored: true },
    );
    expect(sponsoredPreset?.gas?.gasPrice).toBe('20');
    expect(sponsoredPreset?.feeUTXO?.feeRate).toBe('12');

    // Single-tier fallback -> index 0
    const singlePreset = extractDefaultFeeInfoUnit({
      common,
      gas: [{ gasPrice: '18', gasLimit: '21000' }],
    });
    expect(singlePreset?.gas?.gasPrice).toBe('18');
  });

  it('checks native balances concurrently with a bounded window and preserves selection order', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const sourceAssets = Array.from(
      { length: PROMISE_CONCURRENCY_LIMIT + 2 },
      (_, n) =>
        makeAsset({
          id: `native-${n}`,
          sourceAddress: `source-${n}`,
          sourceAccountId: `hd-keyless-1--${n}`,
          balanceParsed: '0.5',
          fiatValue: '1500',
        }),
    );
    const { planId } = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets,
    });
    const selectedItemIds = sourceAssets.map((row) => row.id);
    const fetch = api.serviceToken.fetchAccountTokens;
    const balance = await fetch();
    const stall = Promise.withResolvers<void>();
    fetch
      .mockClear()
      .mockImplementationOnce(async () => {
        await stall.promise;
        return balance;
      })
      .mockRejectedValueOnce(new OneKeyLocalError('unavailable'));
    const pending = service.prepareMigrationNativeReview({
      planId,
      signOnly: true,
      selectedItemIds,
    });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    const reached = fetch.mock.calls.length;
    stall.resolve();
    const review = await pending;
    expect(reached).toBe(sourceAssets.length);
    expect(review.send.map((row) => row.id)).toEqual(
      selectedItemIds.filter((id) => id !== 'native-1'),
    );
    expect(review.blocked.map((row) => row.id)).toEqual(['native-1']);
    expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it('refreshes a native subsidy through approval and signs only the final quote at its locked nonce', async () => {
    const api = createMockBackgroundApi();
    const fees = await api.serviceGas.estimateFee();
    const estimate = api.serviceGas.estimateFee.mockClear();
    estimate.mockImplementation(async () => ({
      ...fees,
      payer: 'gasAccount',
      gasAccountQuote: {
        quoteId: `native-${estimate.mock.calls.length}`,
        maxFee: '0.003',
        expiresAt: Date.now() + 60_000,
      },
    }));
    api.serviceSend.getNextNonce
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(5);
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [
        makeAsset({ id: 'n', balanceParsed: '0.5', fiatValue: '1500' }),
      ],
      targetWalletId: 'hd-2',
    });
    expect(plan.items[0]).toMatchObject({
      payer: 'gasAccount',
      approvedMaxFeeNative: '0',
    });
    expect(plan.items[0]).not.toHaveProperty('gasAccountQuote');
    await approveNative(
      service,
      { planId: plan.planId, signOnly: false, includeNativeGasSweep: true },
      ['n'],
    );
    expect(estimate.mock.calls.map(([request]) => request)).toMatchObject(
      [3, 4, 5].map((lockedUserNonce) => ({
        gasAccountEnabled: true,
        scenario: KEYLESS_MIGRATION_SUBSIDY_SCENARIO,
        lockedUserNonce,
        encodedTx: { value: '0.5' },
      })),
    );
    expect(api.serviceSend.getNextNonce).toHaveBeenCalledTimes(3);
    expect(
      api.serviceSend.signAndSendTransaction.mock.calls[0]?.[0],
    ).toMatchObject({
      unsignedTx: { nonce: 5, encodedTx: { value: '0.5' } },
      useDefaultRpc: true,
      gasAccountUiState: {
        lockedUserNonce: 5,
        selectedPayer: 'gasAccount',
        gasAccountQuote: { quoteId: 'native-3' },
        idempotencyKey: 'gas-account:native-3',
      },
    });
  });

  it('uses the normal self-pay native amount when the subsidy endpoint fails at each step', async () => {
    const api = createMockBackgroundApi();
    const fees = await api.serviceGas.estimateFee();
    const estimate = api.serviceGas.estimateFee.mockClear();
    estimate.mockImplementation(async (params) => {
      if (params?.gasAccountEnabled)
        throw new OneKeyLocalError('subsidy unavailable');
      return fees;
    });
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [
        makeAsset({ id: 'n', balanceParsed: '0.5', fiatValue: '1500' }),
      ],
      targetWalletId: 'hd-2',
    });
    expect(plan.items[0]).toMatchObject({ payer: 'user' });
    await approveNative(
      service,
      { planId: plan.planId, signOnly: false, includeNativeGasSweep: true },
      ['n'],
    );
    expect(
      estimate.mock.calls.map(([request]) => request?.gasAccountEnabled),
    ).toEqual([true, false, true, false, true, false]);
    expect(
      api.serviceSend.signAndSendTransaction.mock.calls[0]?.[0],
    ).toMatchObject({
      unsignedTx: { encodedTx: { value: '0.499' } },
      gasAccountUiState: undefined,
    });
  });

  it.each([
    ['seconds', 's', true],
    ['milliseconds', 'ms', true],
    ['ISO date', 'iso', true],
    ['expired seconds', 'expired', false],
    ['expired milliseconds', 'past', false],
    ['missing expiration', 'missing', false],
    ['invalid expiration', 'invalid', false],
  ] as const)(
    'checks the fresh subsidy expiry before signing (%s)',
    async (_, format, valid) => {
      const api = createMockBackgroundApi();
      const fees = await api.serviceGas.estimateFee();
      const estimate = api.serviceGas.estimateFee.mockClear();
      const now = Date.now();
      const expiry = {
        s: String(Math.floor(now / 1000) + 60),
        ms: String(now + 60_000),
        iso: new Date(now + 60_000).toISOString(),
        expired: String(Math.floor(now / 1000) - 60),
        past: String(now - 60_000),
        missing: undefined,
        invalid: 'not-a-time',
      };
      const quote = (expiresAt?: string) => ({
        ...fees,
        payer: 'gasAccount',
        gasAccountQuote: { quoteId: 'fresh', expiresAt, maxFee: '0.003' },
      });
      estimate
        .mockResolvedValueOnce(quote(expiry.ms))
        .mockResolvedValueOnce(quote(expiry[format]));
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const plan = await service.buildMigrationPlan({
        sourceWalletId: 'hd-keyless-1',
        targetWalletId: 'hd-2',
        signOnly: true,
        sourceAssets: [
          makeAsset({
            id: 'token',
            tokenAddress: '0xToken',
            isNative: false,
            isNativeMaxSweep: false,
          }),
        ],
      });
      const result = await approveSelection(service, {
        planId: plan.planId,
        signOnly: true,
        includeNativeGasSweep: false,
      });
      expect(
        estimate.mock.calls.map(([req]) => req?.gasAccountEnabled),
      ).toEqual([true, true]);
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(
        valid ? 1 : 0,
      );
      expect(result.items[0].failureReason).toBe(valid ? undefined : 'subsidy');
    },
  );

  it('does not sign a self-paid native sweep when the confirmed subsidy disappears at recheck', async () => {
    const api = createMockBackgroundApi();
    const selfPay = await api.serviceGas.estimateFee();
    const estimate = api.serviceGas.estimateFee.mockClear();
    const subsidized = {
      ...selfPay,
      payer: 'gasAccount',
      gasAccountQuote: {
        quoteId: 'native-sponsored',
        expiresAt: Date.now() + 60_000,
        maxFee: '0.003',
      },
    };
    estimate
      .mockResolvedValueOnce(subsidized)
      .mockResolvedValueOnce(subsidized)
      .mockRejectedValueOnce(new OneKeyLocalError('subsidy unavailable'))
      .mockResolvedValueOnce(selfPay);
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const { planId } = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [makeAsset({ id: 'n' })],
    });
    const result = await approveNative(
      service,
      { planId, signOnly: false, includeNativeGasSweep: true },
      ['n'],
    );
    expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    expect(result.items).toMatchObject([
      {
        id: 'n',
        status: EKeylessMigrationItemStatus.Failed,
        failureReason: 'subsidy',
      },
    ]);
  });

  it('passes selectedPayer=gasAccount, idempotencyKey, and standard sponsored feeInfo when broadcasting Gas Account subsidized transfer', async () => {
    const bgApi = createMockBackgroundApi({
      servicePrime: {
        isLoggedIn: jest.fn(async () => true),
      },
      serviceGas: {
        estimateFee: jest.fn(
          async ({ gasAccountEnabled }: { gasAccountEnabled?: boolean }) => ({
            common: {
              baseFee: '10',
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
              nativeTokenPrice: 3000,
            },
            gas: [
              { gasPrice: '10', gasLimit: '210000' },
              { gasPrice: '20', gasLimit: '210000' },
              { gasPrice: '50', gasLimit: '210000' },
            ],
            payer: gasAccountEnabled ? 'gasAccount' : 'user',
            gasAccountQuote: gasAccountEnabled
              ? {
                  quoteId: 'quote-sponsored-42',
                  maxFee: '0.005',
                  expiresAt: Date.now() + 60_000,
                }
              : undefined,
          }),
        ),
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
      targetIndexedAccountId: 'hd-2--0',
    });

    expect(plan.chains[0].usesSubsidy).toBe(true);
    expect(plan.items[0]).not.toHaveProperty('gasAccountQuote');
    expect(plan.chains[0].items[0]).not.toHaveProperty('gasAccountQuote');
    const frames = jest
      .mocked(keylessMigrationProgressAtom.set)
      .mock.calls.flatMap(([frame]) =>
        frame && typeof frame === 'object' && frame.items.length ? [frame] : [],
      );
    expect(new Set(frames.map((frame) => frame.phase))).toEqual(
      new Set([
        EKeylessMigrationPhase.Estimating,
        EKeylessMigrationPhase.Ready,
      ]),
    );
    for (const { items } of frames) {
      expect(items[0]).toMatchObject({
        id: usdt.id,
        payer: 'gasAccount',
        sponsoredFee: { native: '0.00420001', fiat: '12.60003' },
      });
      expect(items[0]).not.toHaveProperty('gasAccountQuote');
    }
    await approveSelection(service, {
      planId: plan.planId,
      signOnly: false,
      includeNativeGasSweep: false,
    });

    const sponsoredFee = expect.objectContaining({
      feeInfo: expect.objectContaining({
        gas: expect.objectContaining({ gasPrice: '20' }),
      }),
    });
    expect(bgApi.serviceSend.buildUnsignedTx).toHaveBeenLastCalledWith(
      sponsoredFee,
    );
    expect(bgApi.serviceSend.updateUnsignedTx).toHaveBeenLastCalledWith(
      sponsoredFee,
    );
    expect(bgApi.serviceSend.signAndSendTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        gasAccountUiState: expect.objectContaining({
          payer: 'gasAccount',
          selectedPayer: 'gasAccount',
          gasAccountEligible: true,
          idempotencyKey: 'gas-account:quote-sponsored-42',
        }),
      }),
    );
  });

  it('prepareScannedAssetPreview runs 0 fee estimations with isFeeEstimated=false, estimateMigrationPlanFees estimates once, and refreshMigrationPlanAfterGasTopUp refreshes only the topped-up chain', async () => {
    const buildUnsignedTx = jest.fn(async () => ({ encodedTx: { raw: true } }));
    const estimateFee = jest.fn(async () => ({
      common: {
        baseFee: '10',
        feeDecimals: 9,
        feeSymbol: 'Gwei',
        nativeDecimals: 18,
        nativeSymbol: 'ETH',
        nativeTokenPrice: 3000,
      },
      gas: [{ gasPrice: '100', gasLimit: '210000' }],
      payer: 'user',
    }));
    const fetchAccountTokens = jest.fn(async () => ({
      tokens: {
        data: [
          {
            $key: 'eth-native',
            address: '',
            symbol: 'ETH',
            name: 'Ethereum',
            decimals: 18,
            isNative: true,
          },
        ],
        map: {
          'eth-native': {
            balance: '0.1',
            balanceParsed: '0.1',
            fiatValue: '300',
          },
        },
      },
    }));

    const bgApi = createMockBackgroundApi({
      servicePrime: { isLoggedIn: jest.fn(async () => false) },
      serviceSend: { buildUnsignedTx },
      serviceGas: { estimateFee },
      serviceToken: { fetchAccountTokens },
      serviceAccount: {
        getWallets: async () => ({ wallets: [{ id: 'hd-2' }] }),
        getWallet: jest.fn(async ({ walletId }: { walletId: string }) => ({
          id: walletId,
          name: walletId === 'hd-keyless-1' ? 'Keyless Wallet' : 'Target HD',
          backuped: true,
        })),
        getIndexedAccountsOfWallet: jest.fn(
          async ({ walletId }: { walletId: string }) => ({
            accounts: [{ id: `${walletId}--0`, index: 0, name: 'Account #1' }],
          }),
        ),
        getNetworkAccount: jest.fn(
          async ({ networkId }: { networkId: string }) => {
            if (networkId === 'cosmos--juno-1') {
              return undefined;
            }
            return { id: 'dst-evm-0', address: '0xTargetAddr' };
          },
        ),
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
    const juno = makeAsset({
      id: 'cosmos--juno-1::acc1::native',
      networkId: 'cosmos--juno-1',
      networkName: 'Juno',
      symbol: 'JUNO',
      name: 'Juno',
      balanceParsed: '10',
      fiatValue: '5',
      isNative: true,
      isNativeMaxSweep: true,
    });

    const preview = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [usdt, juno],
      targetWalletId: 'hd-2',
      targetIndexedAccountId: 'hd-2--0',
      skipAutoCreateMissingAccounts: true,
    });

    expect(preview.isFeeEstimated).toBe(false);
    expect(buildUnsignedTx).not.toHaveBeenCalled();
    expect(estimateFee).not.toHaveBeenCalled();
    expect(preview.unsupportedChainCount).toBe(1);
    expect(
      preview.items.find((item) => item.id === juno.id)
        ?.unsupportedTargetReason,
    ).toBe('skippedAutoCreateMissingAccounts');
    expect(
      preview.items.find((item) => item.id === usdt.id)
        ?.unsupportedTargetReason,
    ).toBeUndefined();
    expect(preview.insufficientGasChainCount).toBe(0);

    // Step 7 estimates fees once reusing the same planId -> USDT has 0 native gas so InsufficientGas.
    const estimated = await service.estimateMigrationPlanFees({
      planId: preview.planId,
      skipSubsidy: true,
    });
    expect(estimated?.planId).toBe(preview.planId);
    expect(estimated?.isFeeEstimated).toBe(true);
    expect(estimated?.insufficientGasChainCount).toBe(1);
    expect(
      estimated?.items.find((i) => i.id === usdt.id)?.estimatedFeeFiat,
    ).toBe('63.00003');
    expect(estimateFee).toHaveBeenCalledTimes(1);

    // User tops up emergency gas on evm--1 -> targeted refresh updates native balance & clears InsufficientGas.
    const refreshed = await service.refreshMigrationPlanAfterGasTopUp({
      planId: preview.planId,
      networkId: 'evm--1',
      sourceAccountId: usdt.sourceAccountId,
    });
    expect(fetchAccountTokens).toHaveBeenCalledTimes(1);
    expect(refreshed?.insufficientGasChainCount).toBe(0);
    expect(refreshed?.items.find((i) => i.id === usdt.id)?.status).toBe(
      EKeylessMigrationItemStatus.Ready,
    );
  });

  it('uses feeResp.common.nativeDecimals and nativeSymbol on zero-native-balance chains (e.g. TRON 6 decimals)', async () => {
    const bgApi = createMockBackgroundApi({
      servicePrime: { isLoggedIn: jest.fn(async () => false) },
      serviceGas: {
        estimateFee: jest.fn(async () => ({
          common: {
            baseFee: '0',
            feeDecimals: 6,
            feeSymbol: 'TRX',
            nativeDecimals: 6,
            nativeSymbol: 'TRX',
            nativeTokenPrice: 0.2,
          },
          gas: [{ gasPrice: '1333333', gasLimit: '10' }],
          payer: 'user',
        })),
      },
    });
    const service = new ServiceKeylessMigration({ backgroundApi: bgApi });
    const tronUsdt = makeAsset({
      id: 'tron--0x2b6653dc::acc1::usdt',
      networkId: 'tron--0x2b6653dc',
      networkName: 'TRON',
      symbol: 'USDT',
      tokenAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      balanceParsed: '100',
      fiatValue: '100',
      isNative: false,
      isNativeMaxSweep: false,
    });
    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      sourceAssets: [tronUsdt],
      targetWalletId: 'hd-2',
    });
    expect(plan.chains[0].nativeSymbol).toBe('TRX');
    expect(plan.chains[0].insufficientGas).toBe(true);
    const emergencyAmt = plan.chains[0].requiredEmergencyNativeGasAmount ?? '';
    const decimalPart = emergencyAmt.split('.')[1] ?? '';
    expect(decimalPart.length).toBeLessThanOrEqual(6);
  });
});

describe('migration session safety', () => {
  const asset = (id: string) =>
    makeAsset({
      id,
      symbol: id,
      tokenAddress: `0x${id.padStart(40, '0')}`,
      isNative: false,
      isNativeMaxSweep: false,
      fiatValue: '10',
    });
  async function preview() {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('A'), asset('B'), makeAsset({ id: 'ETH' })],
    });
    async function estimate(selectedItemIds: string[]) {
      await service.selectMigrationItems({ planId, selectedItemIds });
      return service.estimateMigrationPlanFees({ planId });
    }
    const request = {
      planId,
      includeNativeGasSweep: false,
      signOnly: false,
      selectedItemIds: ['A', 'B'],
      approvedRiskIds: ['A', 'B'],
    };
    return {
      api,
      service,
      send: api.serviceSend.signAndSendTransaction,
      estimate,
      request,
    };
  }
  it('sends only sanitized error metadata to the migration execution failure logger', async () => {
    const { service, estimate, send, request } = await preview();
    await estimate(['A', 'ETH']);
    const address = '0x1234567890abcdef1234567890abcdef12345678';
    send.mockRejectedValueOnce(
      Object.assign(
        new Error(`RPC rejected ${address} password=example-value`),
        {
          name: `provider-${address}`,
          code: 'authorization=example-value',
        },
      ),
    );
    const log = jest.spyOn(
      defaultLogger.wallet.keylessMigration,
      'executionItemFailed',
    );
    try {
      const result = await service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['A'],
      });
      expect(result.failedCount).toBe(1);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          errorName: '[redacted]',
          errorCode: '[redacted]',
          errorMessage: 'RPC rejected [address] password=[redacted]',
        }),
      );
    } finally {
      log.mockRestore();
    }
  });

  describe('continuing a reserved sweep', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    async function reserve() {
      const flow = await preview();
      const { service, request, estimate, api } = flow;
      const selectedItemIds = ['A', 'ETH'];
      await estimate(selectedItemIds);
      const review = () =>
        service.prepareMigrationNativeReview({
          planId: request.planId,
          signOnly: false,
          risksOnly: true,
          selectedItemIds: ['ETH'],
        });
      const getRequest = (approval: Awaited<ReturnType<typeof review>>) => ({
        planId: request.planId,
        signOnly: false,
        includeNativeGasSweep: true,
        selectedItemIds: ['ETH'],
        nativeConfirmation: {
          reviewId: approval.id,
          checks: approval.required,
        },
      });
      async function choose(approval: Awaited<ReturnType<typeof review>>) {
        const selected = getRequest(approval);
        await service.selectMigrationItems(selected);
        await service.estimateMigrationPlanFees(selected);
        return selected;
      }
      return {
        ...flow,
        review,
        choose,
        getRequest,
        rpc: api.serviceDApp.proxyRPCCall,
        runTokens: () =>
          service.executeMigrationPlan({ ...request, selectedItemIds }),
      };
    }

    it.each(['pause', 'cancel'])(
      'ignores late receipts after %s during Continue',
      async (action) => {
        const { service, send, runTokens, review, rpc, request } =
          await reserve();
        await runTokens();
        const gate = Promise.withResolvers<IMockRpcResult>();
        rpc.mockResolvedValueOnce([gate.promise]);
        const interrupted = jest.fn();
        const checking = review().catch(interrupted);
        await jest.advanceTimersByTimeAsync(0);
        expect(rpc).toHaveBeenCalledTimes(1);
        if (action === 'pause') await service.pauseMigration(request);
        else await service.cancelMigration(request);
        await jest.advanceTimersByTimeAsync(0);
        expect(interrupted).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Migration selection changed' }),
        );
        gate.resolve(mockReceipt(mockTxid(1), '0x0'));
        await checking;
        expect((await service.getMigrationProgress()).failedCount).toBe(0);
        expect((await review()).failed).toEqual([]);
        expect(send).toHaveBeenCalledTimes(1);
      },
    );

    it('waits for a pending receipt to confirm before offering the native coin', async () => {
      const { review, runTokens, rpc } = await reserve();
      await runTokens();
      rpc.mockResolvedValueOnce([Promise.resolve(null)]);
      const log = jest.spyOn(
        defaultLogger.wallet.keylessMigration,
        'sweepConfirmationFinished',
      );
      try {
        const checking = review();
        await jest.advanceTimersByTimeAsync(2999);
        expect(log).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
        const first = await checking;
        expect(rpc).toHaveBeenCalledTimes(2);
        expect(first.send).toHaveLength(1);
        expect(first.blocked).toEqual([]);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ stage: 'review', checked: 1, held: 0 }),
        );
      } finally {
        log.mockRestore();
      }
    });

    it('requires consent for a token that reverts while waiting on Continue', async () => {
      const { runTokens, review, rpc, send } = await reserve();
      await runTokens();
      rpc
        .mockResolvedValueOnce([Promise.resolve(null)])
        .mockResolvedValueOnce([
          Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
        ]);
      const checking = review();
      await jest.advanceTimersByTimeAsync(3000);
      const approval = await checking;
      expect(approval.send).toMatchObject([{ id: 'ETH' }]);
      expect(approval.failed).toMatchObject([{ id: 'A' }]);
      expect(approval.required).toContain('failed');
      expect(send).toHaveBeenCalledTimes(1);
    });

    it.each(['success', 'reverted'])(
      'rechecks a timed-out transfer on Continue, without refreshing quotes or signing until explicit consent (%s)',
      async (outcome) => {
        const {
          service,
          send,
          api,
          runTokens,
          review,
          choose,
          rpc,
          getRequest,
          request,
        } = await reserve();
        await runTokens();
        const selection = await choose(await review());
        rpc.mockResolvedValue([Promise.resolve(null)]);
        const pending = service.executeMigrationPlan(selection);
        await jest.advanceTimersByTimeAsync(15_000);
        const held = await pending;
        expect(held.failedCount).toBe(0);
        expect(held.retainedNative).toMatchObject([
          { id: 'ETH', nativeSkipReason: 'priorTokenPending' },
        ]);
        api.serviceGas.estimateFee.mockClear();
        rpc.mockClear();
        const checking = review();
        await jest.advanceTimersByTimeAsync(15_000);
        const again = await checking;
        expect(again.send).toEqual([]);
        expect(again.blocked).toMatchObject([
          { id: 'ETH', nativeSkipReason: 'priorTokenPending' },
        ]);
        expect(rpc).toHaveBeenCalledTimes(5);
        await expect(
          service.selectMigrationItems(getRequest(again)),
        ).rejects.toThrow();
        expect(send).toHaveBeenCalledTimes(1);
        rpc.mockClear().mockImplementation(mockMigrationRpc);
        if (outcome === 'reverted')
          rpc.mockResolvedValueOnce([
            Promise.resolve(mockReceipt(mockTxid(1), '0x0')),
          ]);
        const fresh = await review();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(api.serviceGas.estimateFee).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledTimes(1);
        expect(fresh.send.map((row) => row.id)).toEqual(['ETH']);
        expect(fresh.omitted.map((row) => row.id)).toEqual(['B']);
        const inventory = await service.getMigrationPlan({
          planId: request.planId,
          nativeReviewId: fresh.id,
        });
        expect(inventory?.items.map((row) => row.id)).toEqual(['ETH']);
        if (outcome === 'reverted') {
          expect(fresh.failed.map((row) => row.id)).toEqual(['A']);
          const missing = getRequest(fresh);
          missing.nativeConfirmation.checks = fresh.required.filter(
            (key) => key !== 'failed',
          );
          await expect(service.selectMigrationItems(missing)).rejects.toThrow();
          expect((await service.getMigrationProgress()).failedCount).toBe(1);
        } else expect(fresh.failed).toEqual([]);
        const result = await service.executeMigrationPlan(await choose(fresh));
        expect(result.retainedNative).toEqual([]);
        expect(result.succeededCount).toBe(outcome === 'success' ? 2 : 1);
        expect(send).toHaveBeenCalledTimes(2);
      },
    );

    it.each(['notBroadcast', 'broadcast', 'reverted'])(
      'rechecks a lost response on Continue without signing the token again (%s)',
      async (outcome) => {
        const { service, api, send, runTokens, review, rpc, choose } =
          await reserve();
        send.mockImplementationOnce(async (args) => {
          markMigrationUncertain(String(args?.migrationRunId));
          throw new OneKeyLocalError('lost response');
        });
        expect((await runTokens()).retainedNative).toMatchObject([
          { id: 'ETH', nativeSkipReason: 'priorTokenUnresolved' },
        ]);
        const verify = api.serviceSend.reconcileMigrationBroadcast;
        const status = outcome === 'reverted' ? 'broadcast' : outcome;
        verify
          .mockResolvedValueOnce({ status: 'unknown' })
          .mockResolvedValueOnce({ status, txid: mockTxid(99) });
        const unresolved = await review();
        expect(unresolved.send).toEqual([]);
        expect(unresolved.required).not.toContain('failed');
        expect(
          (await service.getMigrationProgress()).retainedNative,
        ).toMatchObject([
          { id: 'ETH', nativeSkipReason: 'priorTokenUnresolved' },
        ]);
        if (outcome === 'reverted')
          rpc.mockResolvedValueOnce([
            Promise.resolve(mockReceipt(mockTxid(99), '0x0')),
          ]);
        const settled = await review();
        expect(verify).toHaveBeenCalledTimes(2);
        if (outcome === 'reverted') {
          expect(settled.reconciled).toMatchObject([
            { id: 'A', status: EKeylessMigrationItemStatus.Failed },
          ]);
          expect(settled.required).toContain('failed');
        } else if (status === 'broadcast') {
          expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(99)]);
          expect(settled.failed).toEqual([]);
        } else {
          expect(settled.required).toContain('failed');
          expect(settled.failed[0].failureReason).toBeUndefined();
          expect(
            (await service.getMigrationProgress()).items.find(
              (row) => row.id === 'A',
            )?.failureReason,
          ).toBeUndefined();
        }
        expect(send).toHaveBeenCalledTimes(1);
        await service.executeMigrationPlan(await choose(settled));
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0]?.unsignedTx).toMatchObject({
          encodedTx: { tokenAddress: '' },
        });
      },
    );
  });

  it('reviews and sweeps retained coins across two scans without losing earlier omitted tokens', async () => {
    const { service, estimate, request, send } = await preview();
    const first = { ...request, selectedItemIds: ['A', 'ETH'] };
    await estimate(first.selectedItemIds);
    await service.executeMigrationPlan(first);

    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('C'), makeAsset({ id: 'OP' })].map((row) => ({
        ...row,
        networkId: 'evm--10',
      })),
    });
    const second = { ...request, planId, selectedItemIds: ['C', 'OP'] };
    await service.estimateMigrationPlanFees({ planId });
    const result = await approveSelection(service, second);
    const selectedItemIds = ['ETH', 'OP'];
    expect(result.retainedNative?.map((row) => row.id)).toEqual(
      selectedItemIds,
    );
    const selection = { planId, signOnly: false, selectedItemIds };
    const review = await service.prepareMigrationNativeReview({
      ...selection,
      risksOnly: true,
    });
    const inventory = await service.getMigrationPlan({
      planId,
      nativeReviewId: review.id,
    });
    expect(inventory?.items.map((row) => row.id).toSorted()).toEqual(
      selectedItemIds,
    );
    expect(review.omitted.map((row) => row.id)).toEqual(['B']);
    expect(review.required).toContain('omitted');
    const sweep = {
      ...selection,
      includeNativeGasSweep: true,
      nativeConfirmation: { reviewId: review.id, checks: review.required },
    };
    await service.selectMigrationItems(sweep);
    await service.estimateMigrationPlanFees({ planId });
    const refreshed = await service.refreshMigrationPlanQuotes({ planId });
    expect(refreshed?.readyItemCount).toBe(2);
    const sent = await service.executeMigrationPlan(sweep);
    expect(sent.retainedNative).toEqual([]);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('keeps native review separate from the full preview and signs only the final checked subset', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const coins = ['ETH', 'OP', 'BASE'].map((id, index) =>
      makeAsset({
        id,
        networkId: `evm--${[1, 10, 8453][index]}`,
        balanceParsed: '0.5',
        fiatValue: '1500',
      }),
    );
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('A'), asset('B'), ...coins],
    });
    const signOnly = false;
    const selectedItemIds = ['A', 'ETH', 'OP', 'BASE'];
    await service.selectMigrationItems({ planId, selectedItemIds, signOnly });
    await service.estimateMigrationPlanFees({ planId, signOnly });
    const first = await service.executeMigrationPlan({
      planId,
      selectedItemIds,
      signOnly,
      includeNativeGasSweep: false,
      approvedRiskIds: ['A'],
    });
    expect(first.retainedNative).toHaveLength(3);
    const quote = api.serviceGas.estimateFee.mockClear();
    const balances = api.serviceToken.fetchAccountTokens.mockClear();
    const send = api.serviceSend.signAndSendTransaction.mockClear();
    const risk = await service.prepareMigrationNativeReview({
      planId,
      signOnly,
      selectedItemIds: coins.map((row) => row.id),
      risksOnly: true,
    });
    expect(risk.omitted.map((row) => row.id)).toEqual(['B']);
    expect(quote).not.toHaveBeenCalled();
    expect(balances).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const nativeConfirmation = { reviewId: risk.id, checks: risk.required };
    const nativeRequest = {
      planId,
      signOnly,
      includeNativeGasSweep: true,
      nativeConfirmation,
      selectedItemIds: ['ETH', 'BASE'],
    };
    await expect(service.executeMigrationPlan(nativeRequest)).rejects.toThrow();
    const getPreview = () =>
      service.getMigrationPlan({
        planId,
        forPreview: true,
        nativeReviewId: risk.id,
      });
    expect((await getPreview())?.items.map((row) => row.id).toSorted()).toEqual(
      ['BASE', 'ETH', 'OP'],
    );
    await expect(
      service.selectMigrationItems({
        ...nativeRequest,
        selectedItemIds: ['B'],
      }),
    ).rejects.toThrow();
    await expect(
      service.selectMigrationItems({
        ...nativeRequest,
        nativeConfirmation: { ...nativeConfirmation, checks: [] },
      }),
    ).rejects.toThrow();
    await service.selectMigrationItems(nativeRequest);
    expect((await getPreview())?.excludedItemIds).toEqual(['OP']);
    const full = await service.getMigrationPlan({ planId, forPreview: true });
    expect(full?.excludedItemIds).toEqual(['B']);
    expect(full?.items).toHaveLength(5);
    const fees = await service.estimateMigrationPlanFees({ planId, signOnly });
    expect(fees?.items.map((row) => row.id).toSorted()).toEqual([
      'BASE',
      'ETH',
    ]);
    expect(quote).toHaveBeenCalledTimes(2);
    expect(balances).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
    await expect(
      service.executeMigrationPlan({
        ...nativeRequest,
        selectedItemIds: ['OP'],
      }),
    ).rejects.toThrow();
    await expect(
      service.executeMigrationPlan({ ...nativeRequest, signOnly: true }),
    ).rejects.toThrow();
    const cancelled = Object.assign(new Error('Dismissed'), {
      className: 'PasswordPromptDialogCancel',
    });
    api.servicePassword.promptPasswordVerifyByAccount.mockRejectedValueOnce(
      cancelled,
    );
    await expect(
      service.executeMigrationPlan({
        ...nativeRequest,
        startRequestId: 'native-cancelled',
        selectedItemIds: ['ETH'],
      }),
    ).rejects.toBe(cancelled);
    expect(send).not.toHaveBeenCalled();
    expect((await getPreview())?.excludedItemIds).toEqual(['OP']);
    const next = await service.executeMigrationPlan({
      ...nativeRequest,
      startRequestId: 'native-authorized',
      selectedItemIds: ['ETH'],
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      networkId: 'evm--1',
      signOnly: false,
    });
    expect(next.retainedNative?.map((row) => row.id).toSorted()).toEqual([
      'BASE',
      'OP',
    ]);
    expect(
      next.items
        .filter((row) => row.status === EKeylessMigrationItemStatus.Succeeded)
        .map((row) => row.id)
        .toSorted(),
    ).toEqual(['A', 'ETH']);
    await expect(
      service.executeMigrationPlan({
        ...nativeRequest,
        selectedItemIds: ['BASE'],
      }),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
    // Reopening a consumed preview must not let a later batch reuse consent.
    await expect(
      service.selectMigrationItems({
        ...nativeRequest,
        selectedItemIds: ['BASE'],
      }),
    ).rejects.toThrow();
    const later = await service.prepareMigrationNativeReview({
      planId,
      signOnly,
      risksOnly: true,
      selectedItemIds: ['BASE', 'OP'],
    });
    expect(later.id).not.toBe(nativeConfirmation.reviewId);
    expect(later.omitted).toEqual([]);
    expect(later.send.map((row) => row.id).toSorted()).toEqual(['BASE', 'OP']);
    expect(
      (
        await service.getMigrationPlan({
          planId,
          forPreview: true,
          nativeReviewId: later.id,
        })
      )?.previousItems,
    ).toHaveLength(2);
  });
  it('applies explicit self-payment to this selection only and rechecks subsidy for the next batch', async () => {
    const { service, api, request } = await preview();
    const { planId } = request;
    const selectedItemIds = ['A'];
    await service.selectMigrationItems({
      planId,
      selectedItemIds,
      skipSubsidy: true,
    });
    expect((await service.getMigrationPlan({ planId }))?.skipSubsidy).toBe(
      true,
    );
    expect(
      (await service.getMigrationPlan({ planId, forPreview: true }))
        ?.skipSubsidy,
    ).toBeFalsy();
    const selfPaid = await service.estimateMigrationPlanFees({ planId });
    expect(selfPaid?.skipSubsidy).toBe(true);
    expect(api.servicePrime.isLoggedIn).not.toHaveBeenCalled();

    await service.selectMigrationItems({ planId, selectedItemIds });
    const checked = await service.estimateMigrationPlanFees({ planId });
    expect(checked?.skipSubsidy).toBe(false);
    expect(api.servicePrime.isLoggedIn).toHaveBeenCalledTimes(1);
  });

  it('re-estimates only the requested failed row and keeps other quotes and the complete plan', async () => {
    const { service, api, estimate, request, send } = await preview();
    const { estimateFee } = api.serviceGas;
    api.servicePrime.isLoggedIn.mockResolvedValue(false);
    estimateFee.mockRejectedValueOnce(new Error('RPC unavailable'));
    const before = await estimate(['A', 'B', 'ETH']);
    expect(before?.items[0].status).toBe(
      EKeylessMigrationItemStatus.FeeEstimateFailed,
    );
    expect(before?.items[2].status).toBe(
      EKeylessMigrationItemStatus.NativeGasReserved,
    );
    await service.rememberMigrationFeeChoices({
      planId: request.planId,
      signOnly: false,
      ids: ['B'],
      checked: false,
    });
    const preset = await estimateFee();
    estimateFee.mockClear().mockResolvedValueOnce({
      ...preset,
      gas: [{ ...preset.gas[0], gasPrice: '40' }],
    });
    api.serviceSend.buildUnsignedTx.mockClear();
    jest.mocked(keylessMigrationProgressAtom.set).mockClear();
    const recheck = (retryItemIds: string[]) =>
      service.estimateMigrationPlanFees({
        planId: request.planId,
        retryItemIds,
      });
    for (const ids of [[], ['A', 'A'], ['A', 'missing'], ['B']]) {
      // eslint-disable-next-line no-await-in-loop
      await expect(recheck(ids)).rejects.toThrow();
    }
    expect(estimateFee).not.toHaveBeenCalled();
    const after = await recheck(['A']);
    expect(estimateFee).toHaveBeenCalledTimes(1);
    expect(api.serviceSend.buildUnsignedTx).toHaveBeenCalledTimes(1);
    expect(estimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        encodedTx: expect.objectContaining({
          tokenAddress: asset('A').tokenAddress,
        }),
      }),
    );
    expect(after?.items.map(({ id }) => id)).toEqual(['A', 'B', 'ETH']);
    expect(after?.items[0].estimatedFeeNative).toBe('0.002');
    expect(after?.items[1]).toEqual(before?.items[1]);
    expect(after?.items[2].status).toBe(EKeylessMigrationItemStatus.Ready);
    expect(after?.chains[0].estimatedTotalGasNative).toBe('0.003');
    expect(after?.feeChoices).toContainEqual({ id: 'B', checked: false });
    expect(keylessMigrationProgressAtom.set).toHaveBeenCalledWith(
      expect.objectContaining({
        phase: EKeylessMigrationPhase.Estimating,
        totalCount: 1,
        activeItemIds: ['A'],
      }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('refreshes only the funded network and source account without adding its new native balance to the transfer', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const a = asset('A');
    const b = { ...asset('B'), networkId: 'evm--10' };
    const c = {
      ...asset('C'),
      sourceAccountId: "hd-keyless-1--m/44'/60'/0'/0/1",
      sourceAddress: '0xOther',
    };
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [a, b, c],
    });
    await service.selectMigrationItems({
      planId,
      selectedItemIds: ['A', 'B', 'C'],
    });
    const before = await service.estimateMigrationPlanFees({
      planId,
      skipSubsidy: true,
    });
    const { estimateFee } = api.serviceGas;
    expect(estimateFee).toHaveBeenCalledTimes(3);
    estimateFee.mockClear();
    const refresh = (sourceAddress: string) =>
      service.refreshMigrationPlanAfterGasTopUp({
        planId,
        networkId: a.networkId,
        sourceAccountId: a.sourceAccountId,
        sourceAddress,
      });
    await refresh(c.sourceAddress);
    expect(api.serviceToken.fetchAccountTokens).not.toHaveBeenCalled();
    expect(estimateFee).not.toHaveBeenCalled();
    const after = await refresh(a.sourceAddress);
    expect(api.serviceToken.fetchAccountTokens).toHaveBeenCalledTimes(1);
    expect(estimateFee).toHaveBeenCalledTimes(1);
    expect(estimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        encodedTx: expect.objectContaining({ tokenAddress: a.tokenAddress }),
      }),
    );
    expect(after?.items.map((item) => item.id)).toEqual(['A', 'B', 'C']);
    expect(after?.items.slice(1)).toEqual(before?.items.slice(1));
    expect(after?.chains[0].nativeBalance).toBe('0.5');
    expect(after?.items[0].status).toBe(EKeylessMigrationItemStatus.Ready);
    expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  describe('network fee top-ups', () => {
    beforeEach(() => {
      jest.replaceProperty(platformEnv, 'isLocalDevelopmentBuild', true);
    });
    afterEach(() => jest.restoreAllMocks());
    async function setup(initial?: string, signOnly = false) {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const native = makeAsset({ id: 'ETH', balanceParsed: initial });
      const a = asset('A');
      const b = asset('B');
      const other = { ...asset('C'), networkId: 'evm--10' };
      const { planId } = await service.prepareScannedAssetPreview({
        sourceWalletId: a.sourceWalletId,
        targetWalletId: 'hd-2',
        sourceAssets: initial ? [a, b, native, other] : [a, b, other],
      });
      const fetch = api.serviceToken.fetchAccountTokens;
      const snapshot = await fetch();
      fetch.mockClear();
      const deposit = (balance: string) => {
        snapshot.tokens.map[''] = {
          balance,
          balanceParsed: balance,
          fiatValue: '3',
        };
        fetch.mockResolvedValue(snapshot);
      };
      const select = async (selectedItemIds: string[]) => {
        await service.selectMigrationItems({
          planId,
          selectedItemIds,
          signOnly,
        });
        return service.estimateMigrationPlanFees({
          planId,
          signOnly,
          skipSubsidy: true,
        });
      };
      const refresh = () =>
        service.refreshMigrationPlanAfterGasTopUp({
          planId,
          networkId: a.networkId,
          sourceAccountId: a.sourceAccountId,
          sourceAddress: a.sourceAddress,
        });
      const send = (selectedItemIds: string[]) =>
        service.executeMigrationPlan({
          planId,
          selectedItemIds,
          signOnly,
          approvedRiskIds: selectedItemIds,
          includeNativeGasSweep: false,
        });
      return { api, fetch, select, deposit, refresh, send, service, planId };
    }

    it('does not lend the first address balance to another address under the same account', async () => {
      const api = createMockBackgroundApi();
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const a = asset('A');
      const b = { ...asset('B'), sourceAddress: '0xSecondSource' };
      const native = makeAsset({ id: 'ETH', balanceParsed: '0.01' });
      const { planId } = await service.prepareScannedAssetPreview({
        sourceWalletId: a.sourceWalletId,
        targetWalletId: 'hd-2',
        sourceAssets: [a, b, native],
      });
      const plan = await service.estimateMigrationPlanFees({
        planId,
        skipSubsidy: true,
      });
      expect(plan?.chains).toHaveLength(2);
      expect(plan?.items.find((row) => row.id === 'A')?.status).toBe(
        EKeylessMigrationItemStatus.Ready,
      );
      expect(plan?.items.find((row) => row.id === 'B')?.status).toBe(
        EKeylessMigrationItemStatus.InsufficientGas,
      );
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    });

    it('refreshes only the checked network fee sources together without re-quoting unchecked tokens', async () => {
      const { api, fetch, select, deposit, service, planId } = await setup();
      await select(['A', 'B', 'C']);
      deposit('0.001');
      api.serviceGas.estimateFee.mockClear();
      const after = await service.refreshMigrationPlanAfterGasTopUp({
        planId,
        itemIds: ['A', 'C'],
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(2);
      expect(after?.items.map((item) => item.id)).toEqual(['A', 'B', 'C']);
      expect(after?.chains.map((chain) => chain.nativeBalance)).toEqual([
        '0.001',
        '0.001',
      ]);
      expect(after?.items.find((row) => row.id === 'A')?.status).toBe(
        EKeylessMigrationItemStatus.Ready,
      );
      expect(after?.items.find((row) => row.id === 'C')?.status).toBe(
        EKeylessMigrationItemStatus.Ready,
      );
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    });

    it('reads the latest balance and fee for one low native coin without adding tokens to the queue', async () => {
      const { api, fetch, select, deposit, service, planId } =
        await setup('0.001');
      const first = await select(['A', 'ETH', 'C']);
      expect(first?.items.find((r) => r.id === 'ETH')?.nativeSkipReason).toBe(
        'nativeBalanceBelowFee',
      );
      deposit('0.1');
      api.serviceGas.estimateFee.mockClear();
      const next = await service.refreshMigrationPlanAfterGasTopUp({
        planId,
        itemIds: ['ETH'],
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
      const coin = next?.items.find((r) => r.id === 'ETH');
      expect(coin?.nativeSkipReason).toBeUndefined();
      expect(coin?.balanceParsed).toBe('0.1');
      expect(next?.items.map((r) => r.id)).toEqual(
        first?.items.map((r) => r.id),
      );
    });

    it('rechecks only reselected sources after an external deposit and never selects new native funds', async () => {
      const { api, fetch, select, deposit, send } = await setup();
      const first = await select(['A', 'B', 'C']);
      expect(first?.insufficientGasChainCount).toBe(2);
      expect(fetch).not.toHaveBeenCalled();
      fetch.mockRejectedValueOnce(new Error('Balance offline'));
      expect((await select(['B']))?.readyItemCount).toBe(0);
      deposit('0.0009');
      expect((await select(['B']))?.readyItemCount).toBe(0);
      deposit('0.001');
      api.serviceGas.estimateFee.mockClear();
      const again = await select(['B']);
      expect(again?.items).toMatchObject([
        { id: 'B', status: EKeylessMigrationItemStatus.Ready },
      ]);
      expect(again?.chains[0].nativeBalance).toBe('0.001');
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(fetch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          networkId: 'evm--1',
          expectedAccountAddress: mockSourceAddress,
          isManualRefresh: true,
        }),
      );
      expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
      expect((await send(['B'])).succeededCount).toBe(1);
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])(
      'lets a balance failure retry after one more fee arrives, signOnly=%s',
      async (signOnly) => {
        const { api, select, deposit, send } = await setup('0.001', signOnly);
        await select(['A', 'B']);
        const first = await send(['A', 'B']);
        expect(first.items).toContainEqual(
          expect.objectContaining({ id: 'B', failureReason: 'balance' }),
        );
        deposit(signOnly ? '0.001' : '0');
        expect((await select(['B']))?.readyItemCount).toBe(0);
        // A simulated transfer did not reduce the wallet's real balance.
        deposit(signOnly ? '0.002' : '0.001');
        const funded = await select(['B']);
        expect(funded?.chains[0].nativeBalance).toBe('0.001');
        expect(funded?.items).toMatchObject([
          { id: 'B', status: EKeylessMigrationItemStatus.Ready },
        ]);
        expect((await send(['B'])).succeededCount).toBe(2);
        expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
        await expect(select(['A'])).rejects.toThrow(
          'Invalid migration selection',
        );
      },
    );

    it('rechecks the cumulative fee even if the old balance covers each asset individually', async () => {
      const { fetch, select, deposit, send, api } = await setup('0.001');
      const first = await select(['A', 'B']);
      expect(first?.chains[0].insufficientGas).toBe(true);
      expect(first?.readyItemCount).toBe(2);
      deposit('0.002');
      const funded = await select(['A', 'B']);
      expect(funded?.chains[0]).toMatchObject({
        nativeBalance: '0.002',
        insufficientGas: false,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect((await send(['A', 'B'])).succeededCount).toBe(2);
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
    });

    it('does not restore already spent funds on repeated refreshes while the indexer is behind', async () => {
      const { api, select, send, deposit, refresh } = await setup('0.001');
      await select(['A', 'B']);
      await send(['A']);
      deposit('0.001');
      const rpc = api.serviceDApp.proxyRPCCall;
      rpc.mockImplementation(async (call) =>
        call.request.method === 'eth_getBalance'
          ? [Promise.resolve('0x0')]
          : mockMigrationRpc(call),
      );
      expect((await select(['B']))?.readyItemCount).toBe(0);
      expect((await refresh())?.readyItemCount).toBe(0);
      rpc.mockImplementation(mockMigrationRpc);
      expect((await refresh())?.readyItemCount).toBe(1);
      expect((await send(['B'])).succeededCount).toBe(2);
    });

    it('ignores a late balance reply after switching the selected source', async () => {
      const { service, planId, api, fetch, select, refresh } = await setup();
      await select(['A']);
      const reply = await fetch();
      const started = Promise.withResolvers<void>();
      const pending = Promise.withResolvers<typeof reply>();
      fetch.mockImplementationOnce(async () => {
        started.resolve();
        return pending.promise;
      });
      const old = refresh();
      await started.promise;
      await service.selectMigrationItems({ planId, selectedItemIds: ['C'] });
      pending.resolve(reply);
      await expect(old).rejects.toThrow('Migration selection changed');
      const current = await service.getMigrationPlan({ planId });
      expect(current?.items.map(({ id }) => id)).toEqual(['C']);
      expect(current?.chains[0].nativeBalance).toBe('0');
      expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    });

    it('keeps a pending transfer reserved when the top-up refresh still reports the old balance', async () => {
      const { api, select, send, deposit, refresh } = await setup('0.001');
      await select(['A', 'B']);
      await send(['A']);
      deposit('0.001');
      const rpc = api.serviceDApp.proxyRPCCall;
      rpc.mockResolvedValue([Promise.resolve(null)]);
      expect((await select(['B']))?.readyItemCount).toBe(0);
      expect((await refresh())?.readyItemCount).toBe(0);
      rpc.mockImplementation(mockMigrationRpc);
      expect((await refresh())?.readyItemCount).toBe(1);
      expect((await send(['B'])).succeededCount).toBe(2);
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps unrelated failed estimates failed and never expands a single retry after another failure', async () => {
    const { service, api, estimate, request } = await preview();
    const { estimateFee } = api.serviceGas;
    api.servicePrime.isLoggedIn.mockResolvedValue(false);
    estimateFee.mockRejectedValue(new Error('No quote'));
    await estimate(['A', 'B']);
    estimateFee.mockClear();
    const quote = await service.estimateMigrationPlanFees({
      planId: request.planId,
      retryItemIds: ['B'],
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);
    expect(quote?.items.map((row) => row.status)).toEqual([
      EKeylessMigrationItemStatus.FeeEstimateFailed,
      EKeylessMigrationItemStatus.FeeEstimateFailed,
    ]);
  });

  it.each(['pause', 'cancel'])(
    'checks %s again after publishing signing progress',
    async (action) => {
      const { service, send, estimate, request } = await preview();
      await estimate(request.selectedItemIds);
      let interrupted = false;
      const publish = jest.mocked(keylessMigrationProgressAtom.set);
      const previous = publish.getMockImplementation();
      publish.mockImplementation(async (frame) => {
        mockAtomState.value = frame;
        if (
          typeof frame !== 'function' &&
          !interrupted &&
          frame.items.some(
            (item) => item.status === EKeylessMigrationItemStatus.Signing,
          )
        ) {
          interrupted = true;
          if (action === 'pause') await service.pauseMigration(request);
          else await service.cancelMigration(request);
        }
      });
      try {
        const progress = await service.executeMigrationPlan(request);
        expect(interrupted).toBe(true);
        expect(send).not.toHaveBeenCalled();
        expect(progress.phase).toBe(
          action === 'pause'
            ? EKeylessMigrationPhase.Paused
            : EKeylessMigrationPhase.Cancelled,
        );
      } finally {
        if (previous) publish.mockImplementation(previous);
      }
    },
  );
  it('keeps manual fee choices in their own mode when reselecting before the first run', async () => {
    const { service, estimate, request } = await preview();
    await estimate(request.selectedItemIds);
    const choice = { id: 'A', checked: true };
    await service.rememberMigrationFeeChoices({
      planId: request.planId,
      signOnly: true,
      ids: ['A'],
      checked: true,
    });
    const again = await estimate(request.selectedItemIds);
    expect(again).toMatchObject({ signOnly: true, feeChoices: [choice] });
    const live = await service.getMigrationPlan({
      planId: request.planId,
      signOnly: false,
    });
    expect(live).toMatchObject({ signOnly: false, feeChoices: [] });
  });
  it('separates the fee budget and submitted history when changing mode', async () => {
    const { service, estimate, request } = await preview();
    await estimate(request.selectedItemIds);
    await service.executeMigrationPlan({
      ...request,
      selectedItemIds: ['A'],
      signOnly: false,
    });
    const live = await estimate(['B']);
    expect(live?.previousItems?.map((r) => r.id)).toEqual(['A']);
    const simulated = await service.estimateMigrationPlanFees({
      planId: request.planId,
      signOnly: true,
    });
    expect(simulated).toMatchObject({ signOnly: true, previousItems: [] });
    expect(Number(simulated?.chains[0].nativeBalance)).toBeGreaterThan(
      Number(live?.chains[0].nativeBalance),
    );
    const restored = await service.estimateMigrationPlanFees({
      planId: request.planId,
      signOnly: false,
    });
    expect(restored?.chains[0].nativeBalance).toBe(
      live?.chains[0].nativeBalance,
    );
    expect(restored?.previousItems).toEqual(live?.previousItems);
  });
  it('allows a newly reviewed native amount after an unambiguous signing rejection', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(['ETH']);
    const native = {
      ...request,
      selectedItemIds: ['ETH'],
      includeNativeGasSweep: true,
    };
    const run = async () => {
      const review = await service.prepareMigrationNativeReview(native);
      expect(review.send).toHaveLength(1);
      return service.executeMigrationPlan({
        ...native,
        nativeConfirmation: { reviewId: review.id, checks: review.required },
      });
    };
    send.mockRejectedValueOnce(new Error('signing rejected'));
    const failed = await run();
    expect(failed.retainedNative?.[0].id).toBe('ETH');
    const fetch = api.serviceToken.fetchAccountTokens;
    const balance = await fetch();
    balance.tokens.map[''].balanceParsed = '0.4';
    balance.tokens.map[''].balance = '0.4';
    fetch.mockResolvedValue(balance);
    const result = await run();
    expect(send).toHaveBeenCalledTimes(2);
    expect(result.succeededCount).toBe(1);
    expect(result.retainedNative).toEqual([]);
  });
  it('retains submitted rows across selections and rejects attempts to select them again', async () => {
    const { service, send, estimate, request } = await preview();
    await estimate(['A']);
    await service.executeMigrationPlan({ ...request, selectedItemIds: ['A'] });
    await expect(estimate(['A'])).rejects.toThrow();
    await estimate(['B']);
    const result = await service.executeMigrationPlan({
      ...request,
      selectedItemIds: ['B'],
    });
    expect(
      result.items
        .filter((item) => item.status === EKeylessMigrationItemStatus.Succeeded)
        .map((item) => item.id)
        .toSorted(),
    ).toEqual(['A', 'B']);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('keeps a distinct UUID per transfer and reuses it on manual retry and reselection', async () => {
    const { service, send, estimate, request, api } = await preview();
    await estimate(request.selectedItemIds);
    api.serviceGas.estimateFee.mockClear();
    send.mockRejectedValue(new Error('timeout'));
    await service.executeMigrationPlan(request);
    expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(2);
    const ids = () =>
      send.mock.calls.map(
        ([args]) => (args?.unsignedTx as { uuid?: string }).uuid,
      );
    const [first, second] = ids();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
    await service.retryFailedItems({ ...request, selectedItemIds: ['A'] });
    expect(ids()).toEqual([first, second, first]);
    await estimate(['A']);
    await service.executeMigrationPlan({ ...request, selectedItemIds: ['A'] });
    expect(ids()).toEqual([first, second, first, first]);
  });
  it.each(['broadcast', 'unknown', 'notBroadcast', 'unavailable'])(
    'checks a lost broadcast before rebuilding on user retry (%s)',
    async (status) => {
      const { service, api, send, estimate, request } = await preview();
      await estimate(request.selectedItemIds);
      send.mockImplementationOnce(async (params) => {
        markMigrationUncertain(String(params?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      const first = await service.executeMigrationPlan(request);
      expect(first.items.find((row) => row.id === 'A')).toMatchObject({
        failureReason: 'uncertain',
        status: EKeylessMigrationItemStatus.Failed,
      });
      expect(first.items.find((row) => row.id === 'B')?.status).toBe(
        EKeylessMigrationItemStatus.Succeeded,
      );
      const check = api.serviceSend.reconcileMigrationBroadcast;
      expect(check).not.toHaveBeenCalled();
      const original = (send.mock.calls[0][0]?.unsignedTx as { uuid: string })
        .uuid;
      api.serviceGas.estimateFee.mockClear();
      api.serviceSend.buildUnsignedTx.mockClear();
      if (status === 'unavailable')
        check.mockRejectedValue(new Error('offline'));
      else check.mockResolvedValue({ status, txid: mockTxid(8) });
      const result = await service.retryFailedItems({
        ...request,
        selectedItemIds: ['A'],
      });
      expect(check).toHaveBeenCalledWith(
        expect.objectContaining({ uuid: original }),
      );
      const row = result.items.find((item) => item.id === 'A');
      if (status === 'notBroadcast') {
        expect(send).toHaveBeenCalledTimes(3);
        expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
        expect(row?.status).toBe(EKeylessMigrationItemStatus.Succeeded);
      } else {
        expect(send).toHaveBeenCalledTimes(2);
        expect(api.serviceGas.estimateFee).not.toHaveBeenCalled();
        expect(api.serviceSend.buildUnsignedTx).not.toHaveBeenCalled();
        if (status === 'broadcast')
          expect(row).toMatchObject({
            status: EKeylessMigrationItemStatus.Succeeded,
            txid: mockTxid(8),
          });
        else
          expect(row).toMatchObject({
            status: EKeylessMigrationItemStatus.Failed,
            failureReason: 'uncertain',
          });
      }
    },
  );
  async function reopenWithToken(
    change: string,
    tokens = ['A'],
    txid?: string,
  ) {
    const { service, api, send, estimate, request } = await preview();
    const selectedItemIds = [...tokens, 'ETH'];
    await estimate(selectedItemIds);
    for (const token of tokens) {
      if (txid) send.mockResolvedValueOnce({ txid });
      else
        send.mockImplementationOnce(async (args) => {
          markMigrationUncertain(String(args?.migrationRunId));
          throw new OneKeyLocalError(`lost response for ${token}`);
        });
    }
    const first = await service.executeMigrationPlan({
      ...request,
      selectedItemIds,
    });
    if (!txid)
      expect(first.retainedNative?.[0].nativeSkipReason).toBe(
        'priorTokenUnresolved',
      );
    const original = (send.mock.calls[0][0]?.unsignedTx as { uuid: string })
      .uuid;
    const reconcile = api.serviceSend.reconcileMigrationBroadcast;
    reconcile.mockResolvedValue({ status: 'unknown' });
    const open = async (
      mode: string,
      source: Partial<IKeylessMigrationAssetItem> = {},
    ) => {
      if (mode === 'reopen') await service.resetIdleProgressIfNotExecuting();
      const targetWalletId = mode === 'wallet' ? 'hd-3' : 'hd-2';
      const targetIndexedAccountId = mode === 'account' ? 'hd-2--1' : undefined;
      api.serviceAccount.getIndexedAccountsOfWallet.mockResolvedValue({
        accounts: [
          {
            id: targetIndexedAccountId ?? `${targetWalletId}--0`,
            name: 'Account',
          },
        ],
      });
      const coin = makeAsset({
        id: 'ETH',
        sourceAddress: mockSourceAddress.toLowerCase(),
        ...source,
      });
      const { planId } = await service.prepareScannedAssetPreview({
        sourceWalletId: coin.sourceWalletId,
        targetWalletId,
        targetIndexedAccountId,
        sourceAssets: [coin],
      });
      const plan = await service.getMigrationPlan({ planId, forPreview: true });
      const selected = { planId, signOnly: false, selectedItemIds: ['ETH'] };
      await service.selectMigrationItems(selected);
      await service.estimateMigrationPlanFees({ planId });
      return {
        plan,
        selected,
        review: () => service.prepareMigrationNativeReview(selected),
      };
    };
    const active = await open(change);
    return { service, api, send, original, reconcile, open, ...active };
  }

  it.each(['wallet', 'account', 'reopen', 'rescan'])(
    'protects the original source across %s without inheriting the old target approval',
    async (change) => {
      const { service, send, original, reconcile, plan, selected, review } =
        await reopenWithToken(change);
      if (change !== 'rescan') {
        expect(plan?.previousItems).toEqual([]);
        expect(plan?.retainedNative).toEqual([]);
        expect(plan?.feeChoices).toEqual([]);
      }
      const blocked = await review();
      expect(reconcile).toHaveBeenCalledTimes(1);
      expect(reconcile).toHaveBeenCalledWith(
        expect.objectContaining({ uuid: original, networkId: 'evm--1' }),
      );
      expect(blocked.send).toEqual([]);
      expect(blocked.blocked[0]).toMatchObject({
        id: 'ETH',
        nativeSkipReason: 'priorTokenUnresolved',
      });
      await expect(
        service.executeMigrationPlan({
          ...selected,
          includeNativeGasSweep: true,
          nativeConfirmation: {
            reviewId: blocked.id,
            checks: ['external', 'networkFee', 'failed', 'omitted'],
          },
        }),
      ).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
      reconcile.mockResolvedValueOnce({ status: 'notBroadcast' });
      const cleared = await review();
      expect(cleared.send.map(({ id }) => id)).toEqual(['ETH']);
      if (change !== 'rescan') expect(cleared.failed).toEqual([]);
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['rescan', 'wallet'])(
    'shares a single physical UUID lookup across 12 timed-out reviews after %s',
    async (mode) => {
      const { reconcile, review, send, open, original } =
        await reopenWithToken(mode);
      const hung = Promise.withResolvers<{ status: string }>();
      reconcile.mockReturnValue(hung.promise);
      jest.useFakeTimers();
      try {
        const timedOutReview = async () => {
          const checking = review();
          await jest.advanceTimersByTimeAsync(3000);
          const blocked = await checking;
          expect(blocked.send).toHaveLength(0);
          expect(blocked.blocked[0].nativeSkipReason).toBe(
            'priorTokenUnresolved',
          );
        };
        for (let round = 0; round < 12; round += 1) {
          // Each user action follows the previous review's deadline.
          // eslint-disable-next-line no-await-in-loop
          await timedOutReview();
        }
        expect(reconcile).toHaveBeenCalledTimes(1);
        expect(reconcile).toHaveBeenCalledWith(
          expect.objectContaining({ uuid: original }),
        );
        const next = await open('reopen');
        const latest = next.review();
        await jest.advanceTimersByTimeAsync(0);
        expect(reconcile).toHaveBeenCalledTimes(1);
        hung.resolve({ status: 'notBroadcast' });
        expect((await latest).send.map((row) => row.id)).toEqual(['ETH']);
        expect(reconcile).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledTimes(1);
      } finally {
        hung.resolve({ status: 'unknown' });
        jest.useRealTimers();
      }
    },
  );

  it('requires a separate definitive verdict per broadcast UUID at the same source', async () => {
    const { send, reconcile, review, open, original } = await reopenWithToken(
      'wallet',
      ['A', 'B'],
    );
    const other = (send.mock.calls[1][0]?.unsignedTx as { uuid: string }).uuid;
    expect(other).not.toBe(original);
    reconcile.mockImplementation(async ({ uuid }: { uuid: string }) => ({
      status: uuid === original ? 'notBroadcast' : 'unknown',
    }));
    expect((await review()).send).toHaveLength(0);
    expect(reconcile).toHaveBeenCalledTimes(2);
    const next = await open('reopen');
    reconcile.mockClear().mockResolvedValueOnce({ status: 'notBroadcast' });
    expect((await next.review()).send).toHaveLength(1);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledWith(
      expect.objectContaining({ uuid: other }),
    );
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      sourceWalletId: 'hd-keyless-2',
      sourceAccountId: "hd-keyless-2--m/44'/60'/0'/0/0",
    },
    { networkId: 'evm--10' },
    {
      sourceAddress: '0xOtherAddress',
      sourceAccountId: "hd-keyless-1--m/44'/60'/0'/0/1",
    },
  ])(
    'keeps unrelated sources independent of a lost response (%j)',
    async (source) => {
      const { open, reconcile } = await reopenWithToken('wallet');
      const unrelated = await open('wallet', source);
      expect((await unrelated.review()).send).toHaveLength(1);
      expect(reconcile).not.toHaveBeenCalled();
      const sameSource = await open('wallet');
      expect((await sameSource.review()).send).toHaveLength(0);
      expect(reconcile).toHaveBeenCalledTimes(1);
    },
  );

  it('does not replace a submitted token with a revert from a previous target', async () => {
    const { service, api, send, reconcile } = await reopenWithToken('wallet');
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-3',
      sourceAssets: [asset('A'), makeAsset({ id: 'ETH' })],
    });
    const selected = { planId, signOnly: false, selectedItemIds: ['A', 'ETH'] };
    await service.selectMigrationItems(selected);
    await service.estimateMigrationPlanFees({ planId });
    const submitted = await service.executeMigrationPlan({
      ...selected,
      includeNativeGasSweep: false,
      approvedRiskIds: ['A'],
    });
    const current = submitted.items.find(({ id }) => id === 'A');
    expect(current?.status).toBe(EKeylessMigrationItemStatus.Succeeded);
    const earlier = mockTxid(8);
    reconcile.mockResolvedValueOnce({ status: 'broadcast', txid: earlier });
    api.serviceDApp.proxyRPCCall.mockImplementation(async (call) =>
      call.request.params[0] === earlier
        ? [Promise.resolve(mockReceipt(earlier, '0x0'))]
        : mockMigrationRpc(call),
    );
    const result = await approveNative(
      service,
      { ...selected, includeNativeGasSweep: true },
      ['ETH'],
    );
    expect(result.retainedNative?.[0].nativeSkipReason).toBe(
      'priorTokenTransferFailed',
    );
    expect(result.items.find(({ id }) => id === 'A')).toMatchObject({
      status: EKeylessMigrationItemStatus.Succeeded,
      txid: current?.txid,
    });
    const review = await service.prepareMigrationNativeReview({
      planId,
      signOnly: false,
      selectedItemIds: ['ETH'],
    });
    expect(review.failed).toMatchObject([{ txid: earlier }]);
    expect(review.required).toContain('failed');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each(['recovered', 'acknowledged'])(
    'holds a pending %s broadcast across targets and a reopen until its receipt succeeds',
    async (kind) => {
      const txid = kind === 'acknowledged' ? mockTxid(8) : undefined;
      const { service, api, send, reconcile, review, open } =
        await reopenWithToken('wallet', ['A'], txid);
      reconcile.mockResolvedValueOnce({
        status: 'broadcast',
        txid: mockTxid(8),
      });
      const rpc = api.serviceDApp.proxyRPCCall;
      rpc.mockResolvedValue([Promise.resolve(null)]);
      jest.useFakeTimers();
      try {
        const checking = review();
        await jest.advanceTimersByTimeAsync(15_000);
        expect(await checking).toMatchObject({
          send: [],
          blocked: [{ id: 'ETH', nativeSkipReason: 'priorTokenPending' }],
        });
        expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(8)]);
        expect(send).toHaveBeenCalledTimes(1);
        const next = await open('reopen');
        rpc.mockClear().mockImplementation(mockMigrationRpc);
        const fresh = await next.review();
        await service.executeMigrationPlan({
          ...next.selected,
          includeNativeGasSweep: true,
          nativeConfirmation: { reviewId: fresh.id, checks: fresh.required },
        });
        expect(rpc.mock.calls[0][0].request.params).toEqual([mockTxid(8)]);
        expect(send).toHaveBeenCalledTimes(2);
        expect(reconcile).toHaveBeenCalledTimes(txid ? 0 : 1);
        rpc.mockClear();
        const reopened = await (await open('reopen')).review();
        // Only the new native sweep is outstanding. The token already settled.
        expect(rpc.mock.calls.map(([call]) => call.request.params)).toEqual([
          [mockTxid(1)],
        ]);
        expect(reopened.send).toEqual([]);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('settles a foreign revert without granting retry to the new target', async () => {
    const txid = mockTxid(8);
    const { api, review, open } = await reopenWithToken('account', ['A'], txid);
    const rpc = api.serviceDApp.proxyRPCCall;
    rpc.mockResolvedValue([Promise.resolve(mockReceipt(txid, '0x0'))]);
    const { failed, required } = await review();
    expect(required).toContain('failed');
    expect(failed).toMatchObject([{ txid, excludedFromRun: true }]);
    expect(failed[0].targetAddress).toBeUndefined();
    rpc.mockClear();
    await (await open('reopen')).review();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keeps the same source and target history when refreshing a scan inside the migration', async () => {
    const { service, send, estimate, request } = await preview();
    await estimate(['A', 'B']);
    send.mockRejectedValueOnce(new OneKeyLocalError('declined'));
    await service.executeMigrationPlan(request);
    const scan = {
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('A'), asset('B'), makeAsset({ id: 'ETH' })],
    };
    const next = await service.prepareScannedAssetPreview(scan);
    const plan = await service.getMigrationPlan({
      planId: next.planId,
      forPreview: true,
    });
    expect(plan?.previousItems?.map((row) => row.id)).toEqual(['A', 'B']);
    await expect(
      service.selectMigrationItems({
        planId: next.planId,
        selectedItemIds: ['B'],
      }),
    ).rejects.toThrow('Invalid migration selection');
    const other = await service.prepareScannedAssetPreview({
      ...scan,
      targetWalletId: 'hd-3',
    });
    const unrelated = await service.getMigrationPlan({ planId: other.planId });
    expect(unrelated?.previousItems).toEqual([]);
    await service.resetIdleProgressIfNotExecuting();
    const fresh = await service.prepareScannedAssetPreview(scan);
    expect(
      (await service.getMigrationPlan({ planId: fresh.planId }))?.previousItems,
    ).toEqual([]);
  });

  it.each([
    ['0.00125', false],
    ['0.00150', true],
  ] as const)(
    'enforces the explicitly confirmed %s cap when 0.00120 is re-estimated at 0.00140 just before signing',
    async (cap, accepted) => {
      const { service, api, estimate, request, send } = await preview();
      await estimate(['ETH']);
      const fees = api.serviceGas.estimateFee;
      const base = await fees();
      const native = {
        ...request,
        includeNativeGasSweep: true,
        selectedItemIds: ['ETH'],
      };
      const first = await service.prepareMigrationNativeReview(native);
      expect(first.send[0].approvedMaxFeeNative).toBe('0.00125');
      fees.mockResolvedValueOnce({
        ...base,
        gas: [{ ...base.gas[0], gasPrice: '24' }],
      });
      const fresh = await service.prepareMigrationNativeReview(native);
      expect(fresh.send[0]).toMatchObject({
        estimatedFeeNative: '0.0012',
        approvedMaxFeeNative: '0.0015',
      });
      fees.mockResolvedValueOnce({
        ...base,
        gas: [{ ...base.gas[0], gasPrice: '28' }],
      });
      const result = await service.executeMigrationPlan({
        ...native,
        nativeConfirmation: { reviewId: fresh.id, checks: fresh.required },
        approvedFeeCaps: { ETH: { maxFeeNative: cap, sponsored: false } },
      });
      expect(send).toHaveBeenCalledTimes(accepted ? 1 : 0);
      expect(result.items.find((row) => row.id === 'ETH')).toMatchObject(
        accepted
          ? {
              status: EKeylessMigrationItemStatus.Succeeded,
              estimatedFeeNative: '0.0014',
            }
          : {
              status: EKeylessMigrationItemStatus.Failed,
              failureReason: 'higher',
            },
      );
    },
  );

  it('retains a failed native-only transfer and requires a new approval before trying it again', async () => {
    const { service, send, estimate, request } = await preview();
    await estimate(['ETH']);
    send.mockRejectedValueOnce(new OneKeyLocalError('declined'));
    const first = await approveNative(service, request, ['ETH']);
    expect(first.retainedNative).toEqual([
      expect.objectContaining({
        id: 'ETH',
        status: EKeylessMigrationItemStatus.Failed,
      }),
    ]);
    await expect(
      service.retryFailedItems({ ...request, selectedItemIds: ['ETH'] }),
    ).rejects.toThrow();
    await expect(
      service.executeMigrationPlan({
        ...request,
        includeNativeGasSweep: true,
        selectedItemIds: ['ETH'],
      }),
    ).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
    const last = await approveNative(service, request, ['ETH']);
    expect(last.retainedNative).toHaveLength(0);
    expect(last.succeededCount).toBe(1);
  });
  it('requires another review after a fee lookup fails right before signing', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(request.selectedItemIds);
    // Both the subsidy request and the normal self-pay fallback are unavailable.
    api.serviceGas.estimateFee
      .mockRejectedValueOnce(new OneKeyLocalError('offline'))
      .mockRejectedValueOnce(new OneKeyLocalError('offline'));
    const result = await service.executeMigrationPlan(request);
    expect(result.items.find((r) => r.id === 'A')).toMatchObject({
      status: EKeylessMigrationItemStatus.Failed,
      failureReason: 'quote',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('only acknowledges a start after password verification and lets the user try again', async () => {
    const { service, estimate, api, request, send } = await preview();
    await estimate(request.selectedItemIds);
    const prompt = api.servicePassword.promptPasswordVerifyByAccount;
    const publish = jest.mocked(keylessMigrationProgressAtom.set);
    publish.mockClear();
    const cancelled = Object.assign(new Error('Dismissed'), {
      className: 'PasswordPromptDialogCancel',
    });
    prompt.mockRejectedValueOnce(cancelled);
    await expect(
      service.executeMigrationPlan({ ...request, startRequestId: 'cancelled' }),
    ).rejects.toBe(cancelled);
    expect(send).not.toHaveBeenCalled();
    expect((await service.getMigrationProgress()).phase).toBe(
      EKeylessMigrationPhase.Cancelled,
    );
    const result = await service.executeMigrationPlan({
      ...request,
      startRequestId: 'approved',
    });
    const frames = publish.mock.calls.flatMap(([frame]) =>
      typeof frame === 'function' ? [] : [frame],
    );
    const acknowledged = frames.filter((frame) => frame.authorizedRequestId);
    expect(acknowledged[0]).toMatchObject({
      phase: EKeylessMigrationPhase.Executing,
      authorizedRequestId: 'approved',
      completedCount: 0,
    });
    expect(
      acknowledged.every((frame) => frame.authorizedRequestId === 'approved'),
    ).toBe(true);
    expect(result.authorizedRequestId).toBe('approved');
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    'only withdraws the matching password request before signing (same request=%s)',
    async (same) => {
      const { service, estimate, request, send, api } = await preview();
      await estimate(request.selectedItemIds);
      const prompt = api.servicePassword.promptPasswordVerifyByAccount;
      const original = prompt.getMockImplementation()!;
      prompt.mockImplementationOnce(async () => {
        await service.cancelMigration({
          planId: request.planId,
          startRequestId: same ? 'current' : 'previous',
        });
        return original();
      });
      const result = await service.executeMigrationPlan({
        ...request,
        startRequestId: 'current',
      });
      expect(result.phase).toBe(
        same
          ? EKeylessMigrationPhase.Cancelled
          : EKeylessMigrationPhase.Completed,
      );
      expect(result.authorizedRequestId).toBe(same ? undefined : 'current');
      expect(send).toHaveBeenCalledTimes(same ? 0 : 2);
    },
  );

  it('retains the partial scan scope through selection, estimation, pause and resume', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const scanScope = {
      networkIds: ['evm--1', 'evm--10'],
      remainingNetworkIds: ['evm--10'],
      sourceIndexedAccountIds: ['hd-keyless-1--0', 'hd-keyless-1--1'],
      skipAutoCreateMissingAccounts: true,
    };
    const { planId } = await service.prepareScannedAssetPreview({
      ...scanScope,
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('A'), asset('B'), makeAsset({ id: 'ETH' })],
    });
    const request = {
      planId,
      selectedItemIds: ['A', 'B'],
      approvedRiskIds: ['A', 'B'],
      includeNativeGasSweep: false,
      signOnly: false,
    };
    await service.selectMigrationItems(request);
    await service.estimateMigrationPlanFees({ planId });
    expect((await service.getMigrationPlan({ planId }))?.scanScope).toEqual(
      scanScope,
    );
    api.serviceSend.signAndSendTransaction.mockImplementationOnce(async () => {
      await service.pauseMigration({ planId });
      return { txid: mockTxid(1) };
    });
    await service.executeMigrationPlan(request);
    expect(await service.getMigrationProgress()).toMatchObject({
      phase: EKeylessMigrationPhase.Paused,
      planId,
      scanScope,
    });
    expect(await service.executeMigrationPlan(request)).toMatchObject({
      phase: EKeylessMigrationPhase.Completed,
      planId,
      scanScope,
      succeededCount: 2,
    });
  });

  it('does not let a new start silently resume a paused transfer with the same selection', async () => {
    const { service, api, request, estimate, send } = await preview();
    await estimate(request.selectedItemIds);
    const prompt = api.servicePassword.promptPasswordVerifyByAccount;
    const original = prompt.getMockImplementation()!;
    prompt.mockImplementationOnce(async () => {
      await service.pauseMigration(request);
      return original();
    });
    const paused = await service.executeMigrationPlan(request);
    expect(paused.phase).toBe(EKeylessMigrationPhase.Paused);
    await expect(
      service.executeMigrationPlan({ ...request, startRequestId: 'new-start' }),
    ).rejects.toThrow();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    await expect(service.executeMigrationPlan(request)).resolves.toMatchObject({
      succeededCount: 2,
    });
  });

  it('does not commit a cancelled start to the ledger or lock the development mode', async () => {
    const env = jest.replaceProperty(
      platformEnv,
      'isLocalDevelopmentBuild',
      true,
    );
    try {
      const { service, api, request, estimate, send } = await preview();
      const selectedItemIds = [...request.selectedItemIds, 'ETH'];
      await estimate(selectedItemIds);
      api.servicePassword.promptPasswordVerifyByAccount.mockRejectedValueOnce(
        new Error('cancel'),
      );
      await expect(
        service.executeMigrationPlan({
          ...request,
          selectedItemIds,
          signOnly: true,
          startRequestId: 'abandoned',
        }),
      ).rejects.toThrow('cancel');
      expect(send).not.toHaveBeenCalled();
      const plan = await service.getMigrationPlan({
        planId: request.planId,
        signOnly: true,
      });
      expect(plan?.retainedNative).toEqual([]);
      expect(plan?.isFeeEstimated).toBe(true);
      const result = await service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['B'],
        startRequestId: 'next',
      });
      expect(result.authorizedRequestId).toBe('next');
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        api.servicePassword.promptPasswordVerifyByAccount,
      ).toHaveBeenCalledTimes(2);
    } finally {
      env.restore();
    }
  });

  it('leaves the preflight state when an initial execution fails validation', async () => {
    const { service, estimate, request, send, api } = await preview();
    await estimate(['A']);
    await expect(
      service.executeMigrationPlan({ ...request, selectedItemIds: ['B'] }),
    ).rejects.toThrow();
    const progress = await service.getMigrationProgress();
    expect(progress.phase).toBe(EKeylessMigrationPhase.Failed);
    expect(progress.items).toHaveLength(0);
    expect(
      api.servicePassword.promptPasswordVerifyByAccount,
    ).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    await expect(
      service.executeMigrationPlan({ ...request, selectedItemIds: ['A'] }),
    ).resolves.toMatchObject({ succeededCount: 1 });
  });
  it('allows another selection when a pause arrives as the final result is published', async () => {
    const { service, estimate, request } = await preview();
    await estimate(['A']);
    const publish = jest.mocked(keylessMigrationProgressAtom.set);
    const previous = publish.getMockImplementation();
    publish.mockImplementation(async (frame) => {
      mockAtomState.value = frame;
      if (
        typeof frame !== 'function' &&
        frame.phase === EKeylessMigrationPhase.Completed
      )
        await service.pauseMigration(request);
    });
    try {
      await service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['A'],
      });
      await expect(estimate(['B'])).resolves.toMatchObject({
        isFeeEstimated: true,
      });
    } finally {
      if (previous) publish.mockImplementation(previous);
    }
  });
  it('preserves a reserved native transfer on auth cancellation and clears the pending pause', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(['ETH']);
    const native = {
      ...request,
      selectedItemIds: ['ETH'],
      includeNativeGasSweep: true,
    };
    const approval = await service.prepareMigrationNativeReview(native);
    api.servicePassword.promptPasswordVerifyByAccount.mockImplementationOnce(
      async () => {
        await service.pauseMigration(native);
        throw new OneKeyLocalError('cancel');
      },
    );
    await expect(
      service.executeMigrationPlan({
        ...native,
        nativeConfirmation: {
          reviewId: approval.id,
          checks: approval.required,
        },
      }),
    ).rejects.toThrow('cancel');
    const ended = await service.getMigrationProgress();
    expect(ended.phase).toBe(EKeylessMigrationPhase.Cancelled);
    expect(ended.retainedNative?.map((item) => item.id)).toEqual(['ETH']);
    expect(send).not.toHaveBeenCalled();
    await expect(estimate(['A'])).resolves.toMatchObject({
      isFeeEstimated: true,
    });
  });
  it('returns the reserved native transfer on auth cancellation even without pausing', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(['ETH']);
    const native = {
      ...request,
      selectedItemIds: ['ETH'],
      includeNativeGasSweep: true,
    };
    const approval = await service.prepareMigrationNativeReview(native);
    api.servicePassword.promptPasswordVerifyByAccount.mockRejectedValueOnce(
      new Error('cancel'),
    );
    await expect(
      service.executeMigrationPlan({
        ...native,
        nativeConfirmation: {
          reviewId: approval.id,
          checks: approval.required,
        },
      }),
    ).rejects.toThrow('cancel');
    const ended = await service.getMigrationProgress();
    expect(ended.retainedNative?.map((item) => item.id)).toEqual(['ETH']);
    expect(send).not.toHaveBeenCalled();
  });
  it.each(['broadcast', 'unknown', 'notBroadcast'])(
    'checks a lost native broadcast before reading a possibly empty balance (%s)',
    async (status) => {
      const { service, api, send, estimate, request } = await preview();
      await estimate(['ETH']);
      const native = {
        ...request,
        selectedItemIds: ['ETH'],
        includeNativeGasSweep: true,
      };
      const approval = await service.prepareMigrationNativeReview(native);
      send.mockImplementationOnce(async (params) => {
        markMigrationUncertain(String(params?.migrationRunId));
        throw new OneKeyLocalError('lost response');
      });
      const first = await service.executeMigrationPlan({
        ...native,
        nativeConfirmation: {
          reviewId: approval.id,
          checks: approval.required,
        },
      });
      expect(first.retainedNative?.[0].failureReason).toBe('uncertain');
      const check = api.serviceSend.reconcileMigrationBroadcast;
      expect(check).not.toHaveBeenCalled();
      api.serviceSend.buildUnsignedTx.mockClear();
      check.mockResolvedValue({ status, txid: mockTxid(9) });
      const second = await service.prepareMigrationNativeReview(native);
      expect(check).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(1);
      if (status === 'notBroadcast') {
        expect(second.send).toHaveLength(1);
        expect(second.id).not.toBe(approval.id);
      } else {
        expect(api.serviceSend.buildUnsignedTx).not.toHaveBeenCalled();
        expect(second.send).toHaveLength(0);
        if (status === 'broadcast') {
          const latest = await service.getMigrationProgress();
          expect(latest.retainedNative).toEqual([]);
          expect(latest.items.find((item) => item.id === 'ETH')).toMatchObject({
            status: EKeylessMigrationItemStatus.Succeeded,
            txid: mockTxid(9),
          });
        } else expect(second.blocked[0]?.failureReason).toBe('uncertain');
      }
    },
  );
  it('does not erase failures when a user cancels retry authentication', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(request.selectedItemIds);
    send.mockRejectedValue(new Error('not submitted'));
    await service.executeMigrationPlan(request);
    api.servicePassword.promptPasswordVerifyByAccount.mockRejectedValueOnce(
      new Error('cancel'),
    );
    await expect(
      service.retryFailedItems({ ...request, selectedItemIds: ['B'] }),
    ).rejects.toThrow('cancel');
    const snapshot = await service.getMigrationProgress();
    expect(snapshot.failedCount).toBe(2);
    expect(snapshot.items.find((r) => r.id === 'B')?.errorMessage).toBe(
      'not submitted',
    );
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('never includes retained native coins in a retry and rejects empty or unrelated retries', async () => {
    const { service, send, estimate, request } = await preview();
    await estimate([...request.selectedItemIds, 'ETH']);
    send.mockRejectedValueOnce(new Error('declined'));
    await service.executeMigrationPlan(request);
    await expect(
      service.retryFailedItems({ ...request, selectedItemIds: [] }),
    ).rejects.toThrow();
    await expect(
      service.retryFailedItems({ ...request, selectedItemIds: ['B'] }),
    ).rejects.toThrow();
    await expect(
      service.retryFailedItems({ ...request, selectedItemIds: ['ETH'] }),
    ).rejects.toThrow();
    send.mockClear();
    await service.retryFailedItems({ ...request, selectedItemIds: ['A'] });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]?.unsignedTx).toMatchObject({
      encodedTx: { tokenAddress: asset('A').tokenAddress },
    });
  });
  it.each([0, 120_000])(
    're-estimates each token immediately before signing even without a manual refresh (quote age %d ms)',
    async (age) => {
      const { service, api, estimate, request, send } = await preview();
      const plan = await estimate(request.selectedItemIds);
      const fee = api.serviceGas.estimateFee;
      const base = await fee.mock.results[0].value;
      fee.mockClear();
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue((plan?.feeEstimatedAt ?? Date.now()) + age);
      try {
        fee
          .mockResolvedValueOnce({
            ...base,
            gas: [{ ...base.gas[0], gasPrice: '24' }],
          })
          .mockResolvedValueOnce({
            ...base,
            gas: [{ ...base.gas[0], gasPrice: '60' }],
          });
        const result = await service.executeMigrationPlan(request);
        expect(fee).toHaveBeenCalledTimes(2);
        expect(send).toHaveBeenCalledTimes(1);
        expect(fee.mock.invocationCallOrder[0]).toBeLessThan(
          send.mock.invocationCallOrder[0],
        );
        expect(send.mock.invocationCallOrder[0]).toBeLessThan(
          fee.mock.invocationCallOrder[1],
        );
        expect(send.mock.calls[0][0]?.unsignedTx).toMatchObject({
          encodedTx: { tokenAddress: asset('A').tokenAddress },
        });
        expect(result.items.find((row) => row.id === 'A')).toMatchObject({
          status: EKeylessMigrationItemStatus.Succeeded,
          estimatedFeeNative: '0.0012',
          approvedMaxFeeNative: '0.00125',
        });
        expect(result.items.find((row) => row.id === 'B')).toMatchObject({
          status: EKeylessMigrationItemStatus.Failed,
          failureReason: 'higher',
        });
      } finally {
        now.mockRestore();
      }
    },
  );

  it('does not silently accept a more expensive quote for a token, and continues the batch', async () => {
    const { service, send, estimate, request, api } = await preview();
    await estimate(request.selectedItemIds);
    const quote = await api.serviceGas.estimateFee();
    api.serviceGas.estimateFee.mockResolvedValueOnce({
      ...quote,
      gas: [{ ...quote.gas[0], gasPrice: '60' }],
    });
    const result = await service.executeMigrationPlan(request);
    expect(result.items.find((item) => item.id === 'A')?.status).toBe(
      EKeylessMigrationItemStatus.Failed,
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]?.unsignedTx).toMatchObject({
      encodedTx: { tokenAddress: asset('B').tokenAddress },
    });
  });

  it('allows slight fee increases within approvedMaxFeeNative and rejects tampered client approvedFeeCaps', async () => {
    const { service, send, estimate, request, api } = await preview();
    const estimated = await estimate(['A']);
    const itemA = estimated?.items.find((row) => row.id === 'A');
    expect(itemA?.approvedMaxFeeNative).toBe('0.00125');

    // Client cap higher than backend frozen cap must be rejected before auth/signing.
    await expect(
      service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['A'],
        approvedFeeCaps: {
          A: { maxFeeNative: '0.002', sponsored: false },
        },
      }),
    ).rejects.toThrow('Approved fee cap exceeded');
    // Client claiming sponsored=true on a self-paid item must be rejected.
    await expect(
      service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['A'],
        approvedFeeCaps: {
          A: { maxFeeNative: '0', sponsored: true },
        },
      }),
    ).rejects.toThrow('Fee sponsorship changed');
    expect(send).not.toHaveBeenCalled();

    // +20% increase (gasPrice 20 -> 24, fee 0.001 -> 0.0012 <= 0.00125) succeeds.
    const quote = await api.serviceGas.estimateFee();
    api.serviceGas.estimateFee.mockResolvedValueOnce({
      ...quote,
      gas: [{ ...quote.gas[0], gasPrice: '24' }],
    });
    const ok = await service.executeMigrationPlan({
      ...request,
      selectedItemIds: ['A'],
      approvedFeeCaps: {
        A: { maxFeeNative: '0.00125', sponsored: false },
      },
    });
    expect(ok.succeededCount).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('freezes planned gas of a higher-fee failed high-value token so low-value tokens cannot drain scarce gas, while sponsored tokens still proceed', async () => {
    const api = createMockBackgroundApi();
    const high = makeAsset({
      id: 'HIGH',
      symbol: 'HIGH',
      tokenAddress: '0xHIGH',
      isNative: false,
      isNativeMaxSweep: false,
      fiatValue: '5000',
    });
    const low = makeAsset({
      id: 'LOW',
      symbol: 'LOW',
      tokenAddress: '0xLOW',
      isNative: false,
      isNativeMaxSweep: false,
      fiatValue: '10',
    });
    const sponsored = makeAsset({
      id: 'FREE',
      symbol: 'FREE',
      tokenAddress: '0xFREE',
      isNative: false,
      isNativeMaxSweep: false,
      fiatValue: '5',
    });
    const native = makeAsset({ id: 'ETH', balanceParsed: '0.001' });

    api.serviceGas.estimateFee.mockImplementation(
      async (params?: Record<string, unknown>) => {
        const tx = params?.encodedTx as { tokenAddress?: string } | undefined;
        if (tx?.tokenAddress === '0xFREE' && params?.gasAccountEnabled) {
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
                gasPrice: '16',
                gasLimit: '50000',
                gasLimitForDisplay: '50000',
              },
            ],
            payer: 'gasAccount',
            gasAccountQuote: {
              quoteId: 'q-free',
              maxFee: '1000000000000000',
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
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
            nativeTokenPrice: 3000,
          },
          gas: [
            { gasPrice: '16', gasLimit: '50000', gasLimitForDisplay: '50000' },
          ],
          payer: 'user',
        };
      },
    );

    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [high, low, sponsored, native],
    });
    await service.selectMigrationItems({
      planId,
      selectedItemIds: ['HIGH', 'LOW', 'FREE'],
    });
    await service.estimateMigrationPlanFees({ planId });

    // During execution, HIGH spikes to gasPrice=60 (0.003 ETH > cap) -> fails with 'higher' and freezes its 0.0008 ETH planned gas.
    const baseImpl = api.serviceGas.estimateFee.getMockImplementation();
    let highExecSeen = false;
    api.serviceGas.estimateFee.mockImplementation(
      async (params?: Record<string, unknown>) => {
        const tx = params?.encodedTx as { tokenAddress?: string } | undefined;
        if (tx?.tokenAddress === '0xHIGH' && !highExecSeen) {
          highExecSeen = true;
          return {
            common: {
              baseFee: '0',
              feeDecimals: 9,
              feeSymbol: 'Gwei',
              nativeDecimals: 18,
              nativeSymbol: 'ETH',
              nativeTokenPrice: 3000,
            },
            gas: [
              {
                gasPrice: '60',
                gasLimit: '50000',
                gasLimitForDisplay: '50000',
              },
            ],
            payer: 'user',
          };
        }
        return baseImpl!(params);
      },
    );

    const res = await service.executeMigrationPlan({
      planId,
      includeNativeGasSweep: false,
      signOnly: false,
      selectedItemIds: ['HIGH', 'LOW', 'FREE'],
    });
    expect(res.items.find((r) => r.id === 'HIGH')).toMatchObject({
      status: EKeylessMigrationItemStatus.Failed,
      failureReason: 'higher',
    });
    expect(res.items.find((r) => r.id === 'LOW')).toMatchObject({
      status: EKeylessMigrationItemStatus.Failed,
      failureReason: 'balance',
    });
    expect(res.items.find((r) => r.id === 'FREE')).toMatchObject({
      status: EKeylessMigrationItemStatus.Succeeded,
    });
  });

  it('sweeps full remaining native balance when fee drops without false amountChanged, while blocking newly arrived external deposits', async () => {
    const { service, api, send, estimate, request } = await preview();
    await estimate(['ETH']);
    const nativeReq = {
      ...request,
      selectedItemIds: ['ETH'],
      includeNativeGasSweep: true,
    };
    const review = await service.prepareMigrationNativeReview(nativeReq);
    // Initial live balance is 0.5 ETH, fee is 0.001 ETH -> reviewed net amount is 0.499 ETH, approvedGrossBalance is 0.5 ETH.
    expect(review.send[0]).toMatchObject({
      balanceParsed: '0.499',
      approvedGrossBalance: '0.5',
    });

    // Case A: Fee drops in half (gasPrice 20 -> 10, fee 0.001 -> 0.0005), gross balance stays 0.5 -> sweeps 0.4995 ETH cleanly!
    const quote = await api.serviceGas.estimateFee();
    api.serviceGas.estimateFee.mockResolvedValueOnce({
      ...quote,
      gas: [{ ...quote.gas[0], gasPrice: '10' }],
    });
    const swept = await service.executeMigrationPlan({
      ...nativeReq,
      nativeConfirmation: { reviewId: review.id, checks: review.required },
    });
    expect(swept.succeededCount).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]?.unsignedTx).toMatchObject({
      encodedTx: { value: '0.4995' },
    });

    // Case B: New plan where external deposit raises gross balance from 0.5 to 0.55 after review -> blocked as 'amountChanged'.
    const secondPreview = await preview();
    await secondPreview.estimate(['ETH']);
    const secondReq = {
      ...secondPreview.request,
      selectedItemIds: ['ETH'],
      includeNativeGasSweep: true,
    };
    const secondReview =
      await secondPreview.service.prepareMigrationNativeReview(secondReq);
    const snapshot = await secondPreview.api.serviceToken.fetchAccountTokens();
    snapshot.tokens.map[''] = {
      balance: '0.55',
      balanceParsed: '0.55',
      fiatValue: '1650',
    };
    secondPreview.api.serviceToken.fetchAccountTokens.mockResolvedValue(
      snapshot,
    );
    const blocked = await secondPreview.service.executeMigrationPlan({
      ...secondReq,
      nativeConfirmation: {
        reviewId: secondReview.id,
        checks: secondReview.required,
      },
    });
    expect(blocked.failedCount).toBe(1);
    expect(blocked.retainedNative?.[0]?.failureReason).toBe('amountChanged');
    expect(secondPreview.send).not.toHaveBeenCalled();
  });

  it('eliminates EVM over-reserved gas false negatives via confirmed receipt balance recheck and normalizes broadcast balance errors', async () => {
    const api = createMockBackgroundApi();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    // Source has 0.0015 ETH; both A and B estimate maxFee = 0.001 ETH.
    // On-chain receipt for A actually consumes only 0.0004 ETH -> confirmed balance is 0.0011 ETH (< 0.0015 ETH, >= 0.001 ETH).
    api.serviceDApp.proxyRPCCall.mockImplementation(
      async ({ request }: IMockRpcRequest) => {
        if (request.method === 'eth_getTransactionReceipt') {
          return [Promise.resolve(mockReceipt(request.params[0]))];
        }
        if (request.method === 'eth_blockNumber') {
          return [Promise.resolve('0x65')];
        }
        if (request.method === 'eth_getBalance') {
          return [Promise.resolve('0x3e871b540c000')]; // 0.0011 ETH in wei
        }
        throw new OneKeyLocalError('Unexpected RPC');
      },
    );
    const { planId } = await service.prepareScannedAssetPreview({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [
        asset('A'),
        asset('B'),
        makeAsset({ id: 'ETH', balanceParsed: '0.0015' }),
      ],
    });
    await service.selectMigrationItems({
      planId,
      selectedItemIds: ['A', 'B'],
    });
    await service.estimateMigrationPlanFees({ planId, skipSubsidy: true });

    // B succeeds thanks to confirmed balance recheck; simulate node insufficient funds on a third run to verify 'balance' normalization.
    const first = await service.executeMigrationPlan({
      planId,
      includeNativeGasSweep: false,
      signOnly: false,
      selectedItemIds: ['A', 'B'],
      approvedRiskIds: ['A', 'B'],
    });
    expect(first.succeededCount).toBe(2);

    const secondApi = createMockBackgroundApi();
    secondApi.serviceSend.signAndSendTransaction.mockRejectedValueOnce(
      new Error('insufficient funds for gas * price + value'),
    );
    const secondService = new ServiceKeylessMigration({
      backgroundApi: secondApi,
    });
    const p2 = await secondService.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [asset('A'), makeAsset({ id: 'ETH', balanceParsed: '1' })],
      skipSubsidy: true,
    });
    const failedSend = await secondService.executeMigrationPlan({
      planId: p2.planId,
      includeNativeGasSweep: false,
      signOnly: false,
      selectedItemIds: ['A'],
      approvedRiskIds: ['A'],
    });
    expect(failedSend.items.find((r) => r.id === 'A')).toMatchObject({
      status: EKeylessMigrationItemStatus.Failed,
      failureReason: 'balance',
    });
  });

  function nativeFeeApi(symbol: string, decimals: number) {
    return createMockBackgroundApi({
      serviceGas: {
        estimateFee: async () => ({
          common: {
            baseFee: '0.001',
            nativeSymbol: symbol,
            nativeDecimals: decimals,
            feeDecimals: decimals,
          },
          payer: 'user',
        }),
      },
    });
  }

  async function tokenTransfer(
    networkId: string,
    api: ReturnType<typeof createMockBackgroundApi>,
    {
      balance = '1',
      tokenAddress = 'contract',
      decimals = 9,
      skipSubsidy = true,
    } = {},
  ) {
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const plan = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      skipSubsidy,
      sourceAssets: [
        { ...asset('A'), networkId, tokenAddress },
        makeAsset({
          id: 'native',
          networkId,
          balanceParsed: balance,
          decimals,
        }),
      ],
    });
    const request = {
      planId: plan.planId,
      includeNativeGasSweep: false,
      selectedItemIds: ['A'],
      approvedRiskIds: ['A'],
      signOnly: false,
    };
    return {
      plan,
      send: api.serviceSend.signAndSendTransaction,
      run: () => service.executeMigrationPlan(request),
      retry: () => retryTokens(service, request),
    };
  }

  function nearTransfer(storage: string) {
    const { transactions, utils } = nearApiJs;
    const tx = transactions.createTransaction(
      'sender.near',
      utils.key_pair.PublicKey.from('ed25519:11111111111111111111111111111111'),
      'token.near',
      1,
      [
        transactions.functionCall(
          'storage_deposit',
          {},
          new BN(1),
          new BN(storage),
        ),
        transactions.functionCall('ft_transfer', {}, new BN(1), new BN(1)),
      ],
      new Uint8Array(32),
    );
    return { encodedTx: serializeTransaction(tx) };
  }

  it.each([
    {
      networkId: 'near--0',
      fixed: '0.012500000000000000000001',
      total: '0.013500000000000000000001',
      max: '0.013750000000000000000001',
      decimals: 24,
    },
    {
      networkId: 'ton--mainnet',
      fixed: '0.05',
      total: '0.051',
      max: '0.05125',
      decimals: 9,
    },
  ])(
    'includes the $networkId attached native outflow in approval, funding and retry',
    async ({ networkId, fixed, total, max, decimals }) => {
      const near = networkId === 'near--0';
      const api = nativeFeeApi(near ? 'NEAR' : 'TON', decimals);
      const decode = jest.fn().mockResolvedValue(decodedTonTransfer(fixed));
      Object.assign(api.serviceSend, { buildDecodedTx: decode });
      const normal = () => nearTransfer('12500000000000000000000');
      const update = api.serviceSend.updateUnsignedTx;
      if (near) update.mockImplementation(async () => normal());
      const low = await tokenTransfer(networkId, api, {
        balance: fixed,
        decimals,
      });
      expect(low.plan.chains[0]).toMatchObject({
        insufficientGas: true,
        estimatedTotalGasNative: total,
      });
      expect(low.plan.items[0].status).toBe(
        EKeylessMigrationItemStatus.InsufficientGas,
      );
      const { plan, run, retry, send } = await tokenTransfer(networkId, api, {
        decimals,
      });
      expect(plan.items[0]).toMatchObject({
        estimatedFeeNative: total,
        fixedFeeNative: fixed,
        approvedMaxFeeNative: max,
      });
      if (near) {
        update
          .mockResolvedValueOnce(normal())
          .mockResolvedValueOnce(nearTransfer('25000000000000000000000'))
          .mockResolvedValueOnce(normal())
          .mockResolvedValueOnce({ encodedTx: 'invalid' });
      } else {
        decode
          .mockResolvedValueOnce(decodedTonTransfer(fixed))
          .mockResolvedValueOnce(decodedTonTransfer('0.06'))
          .mockResolvedValueOnce(decodedTonTransfer(fixed))
          .mockResolvedValueOnce({ actions: [] });
      }
      expect((await run()).items[0].failureReason).toBe('higher');
      expect((await retry()).failedCount).toBe(1);
      expect(send).not.toHaveBeenCalled();
      expect((await retry()).succeededCount).toBe(1);
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['near--0', 'ton--mainnet'])(
    'keeps the $networkId deposit visible when offered gas sponsorship',
    async (networkId) => {
      const near = networkId === 'near--0';
      const decimals = near ? 24 : 9;
      const api = nativeFeeApi(near ? 'NEAR' : 'TON', decimals);
      const selfPay = await api.serviceGas.estimateFee();
      Object.assign(api.serviceGas, {
        estimateFee: async ({
          gasAccountEnabled,
        }: {
          gasAccountEnabled: boolean;
        }) =>
          gasAccountEnabled
            ? {
                ...selfPay,
                payer: 'gasAccount',
                gasAccountQuote: { quoteId: 'sponsored' },
              }
            : selfPay,
      });
      if (near) {
        api.serviceSend.updateUnsignedTx.mockImplementation(async () =>
          nearTransfer('0'),
        );
      } else {
        Object.assign(api.serviceSend, {
          buildDecodedTx: async () => decodedTonTransfer('0.05'),
        });
      }
      const { plan, run, send } = await tokenTransfer(networkId, api, {
        skipSubsidy: false,
        decimals,
      });
      expect(plan.items[0]).toMatchObject({
        payer: 'user',
        estimatedFeeNative: near ? '0.001000000000000000000001' : '0.051',
      });
      expect((await run()).succeededCount).toBe(1);
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it('reserves the attached TON for a failed Jetton retry before funding the next token', async () => {
    const networkId = 'ton--mainnet';
    const api = nativeFeeApi('TON', 9);
    const decode = jest.fn().mockResolvedValue(decodedTonTransfer('0.05'));
    Object.assign(api.serviceSend, { buildDecodedTx: decode });
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const { planId } = await service.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      skipSubsidy: true,
      sourceAssets: [
        { ...asset('A'), networkId },
        { ...asset('B'), networkId },
        makeAsset({ networkId, balanceParsed: '0.102', decimals: 9 }),
      ],
    });
    decode
      .mockResolvedValueOnce(decodedTonTransfer('0.05'))
      .mockResolvedValueOnce(decodedTonTransfer('0.06'))
      .mockResolvedValueOnce(decodedTonTransfer('0.05'))
      // Below B's frozen cap, but consumes part of A's reserved 0.051 TON.
      .mockResolvedValueOnce(decodedTonTransfer('0.0501'));
    const result = await approveSelection(service, {
      planId,
      signOnly: false,
      includeNativeGasSweep: false,
    });
    expect(
      result.items
        .filter((row) => !row.isNative)
        .map((row) => row.failureReason),
    ).toEqual(['higher', 'balance']);
    expect(api.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  const sponsoredNetworks = [
    { networkId: 'sui--mainnet', symbol: 'SUI', decimals: 9, fee: '0.001' },
    { networkId: 'stellar--mainnet', symbol: 'XLM', decimals: 7, fee: '0.001' },
    { networkId: 'sol--101', symbol: 'SOL', decimals: 9, fee: '0.0000055' },
  ];

  function sponsoredApi({
    symbol,
    decimals,
    fee,
  }: (typeof sponsoredNetworks)[number]) {
    const api = createMockBackgroundApi();
    const sponsorship = {
      quoteId: 'approved',
      maxFee: '0.003',
      expiresAt: String(Date.now() + 60_000),
    };
    Object.assign(api.serviceGas, {
      estimateFee: async () => ({
        common: {
          nativeSymbol: symbol,
          feeSymbol: symbol,
          nativeDecimals: decimals,
          feeDecimals: decimals,
          baseFee: symbol === 'XLM' ? fee : '0',
        },
        feeSol: symbol === 'SOL' ? [{ computeUnitPrice: '2500' }] : undefined,
        feeBudget:
          symbol === 'SUI'
            ? [{ budget: '1000000', gasPrice: '1000' }]
            : undefined,
        payer: 'gasAccount',
        gasAccountQuote: { ...sponsorship },
      }),
    });
    if (symbol === 'SUI') {
      api.serviceNetwork.getVaultSettings.mockResolvedValue(suiSettings);
      api.serviceSend.updateUnsignedTx.mockImplementation(() => suiTransfer());
    } else if (symbol === 'XLM') {
      Object.assign(api.serviceSend, {
        buildDecodedTx: async () => ({ totalFeeInNative: fee }),
      });
    }
    return { api, sponsorship };
  }

  it.each(sponsoredNetworks)(
    'checks the sponsored final fee separately from the zero user cap for $symbol on send and retry',
    async (network) => {
      const { api, sponsorship } = sponsoredApi(network);
      const transfer = () =>
        tokenTransfer(network.networkId, api, {
          skipSubsidy: false,
          decimals: network.decimals,
          balance: '0',
        });
      const { plan, run, send } = await transfer();
      expect(plan.items[0]).toMatchObject({
        payer: 'gasAccount',
        approvedMaxFeeNative: '0',
      });
      expect((await run()).succeededCount).toBe(1);
      expect(send.mock.calls[0][0]?.gasAccountUiState).toMatchObject({
        selectedPayer: 'gasAccount',
        gasAccountQuote: { quoteId: 'approved' },
      });
      const next = await transfer();
      sponsorship.maxFee = '0.000001';
      expect((await next.run()).items[0].failureReason).toBe('higher');
      expect((await next.retry()).items[0].failureReason).toBe('higher');
      expect(send).toHaveBeenCalledTimes(1);
      sponsorship.maxFee = network.fee;
      sponsorship.quoteId = 'retry';
      const retry = await next.retry();
      expect(retry.items[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.Succeeded,
        approvedMaxFeeNative: '0',
        sponsoredFee: { native: network.fee },
      });
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0]?.gasAccountUiState).toMatchObject({
        gasAccountQuote: { quoteId: 'retry' },
      });
    },
  );

  it('checks the final sponsored SPL priority fee even when the rate service only quotes the base fee', async () => {
    const { api } = sponsoredApi(sponsoredNetworks[2]);
    const quote = await api.serviceGas.estimateFee();
    const normal = await api.serviceGas.buildEstimateFeeParams();
    let price = '20000000';
    Object.assign(api.serviceGas, {
      estimateFee: async () => ({
        ...quote,
        common: { ...quote.common, baseFee: '0.000005' },
        feeSol: undefined,
      }),
      buildEstimateFeeParams: async () => ({
        estimateFeeParams: {
          estimateFeeParamsSol: {
            ...normal.estimateFeeParams.estimateFeeParamsSol,
            computeUnitPriceInTx: price,
          },
        },
      }),
    });
    const { run, retry, send } = await tokenTransfer('sol--101', api, {
      skipSubsidy: false,
    });
    expect((await run()).items[0].failureReason).toBe('higher');
    expect(send).not.toHaveBeenCalled();
    price = '2500';
    expect((await retry()).items[0]).toMatchObject({
      status: EKeylessMigrationItemStatus.Succeeded,
      sponsoredFee: { native: '0.0000055' },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('rejects a sponsored SPL rent increase even when the network fee fits the sponsor quote', async () => {
    const { api } = sponsoredApi(sponsoredNetworks[2]);
    const { run, send } = await tokenTransfer('sol--101', api, {
      skipSubsidy: false,
    });
    api.serviceSend.updateUnsignedTx
      .mockImplementationOnce(async ({ unsignedTx }) => unsignedTx)
      .mockImplementationOnce(async ({ unsignedTx }) => ({
        ...unsignedTx,
        solanaCreateTokenAccountRent: '0.002',
      }));
    expect((await run()).items[0].failureReason).toBe('higher');
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects invalid or expired sponsorship and checks the final sponsored XLM sweep against the sponsor cap', async () => {
    const { api, sponsorship } = sponsoredApi(sponsoredNetworks[1]);
    const { run, retry, send } = await tokenTransfer('stellar--mainnet', api, {
      skipSubsidy: false,
      decimals: 7,
    });
    sponsorship.maxFee = 'invalid';
    expect((await run()).failedCount).toBe(1);
    sponsorship.maxFee = '0.003';
    sponsorship.expiresAt = '1';
    expect((await retry()).items[0].failureReason).toBe('subsidy');
    expect(send).not.toHaveBeenCalled();
    sponsorship.expiresAt = String(Date.now() + 60_000);
    Object.assign(api.serviceSend, {
      buildDecodedTx: async () => ({ totalFeeInNative: '0.0030001' }),
    });
    expect((await retry()).items[0].failureReason).toBe('higher');
    expect(send).not.toHaveBeenCalled();
    const service = new ServiceKeylessMigration({ backgroundApi: api });
    const coin = makeAsset({ networkId: 'stellar--mainnet', decimals: 7 });
    const { planId } = await service.buildMigrationPlan({
      sourceWalletId: coin.sourceWalletId,
      targetWalletId: 'hd-2',
      sourceAssets: [coin],
    });
    Object.assign(api.serviceSend, {
      buildDecodedTx: async () => ({ totalFeeInNative: '0.002' }),
    });
    const result = await approveNative(
      service,
      { planId, signOnly: false, includeNativeGasSweep: true },
      [coin.id],
    );
    expect(result.succeededCount).toBe(1);
    expect(result.items[0]).toMatchObject({
      balanceParsed: '0.5',
      approvedGrossBalance: '0.5',
      approvedMaxFeeNative: '0',
      sponsoredFee: { native: '0.002' },
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each(['USD:issuer', 'C-SOROBAN'])(
    'checks the final Stellar XDR fee for %s on submission and retry',
    async (tokenAddress) => {
      const api = nativeFeeApi('XLM', 7);
      const decode = jest
        .fn()
        .mockResolvedValueOnce({ totalFeeInNative: '0.001251' })
        .mockResolvedValueOnce({})
        .mockResolvedValue({ totalFeeInNative: '0.00125' });
      Object.assign(api.serviceSend, { buildDecodedTx: decode });
      const { run, retry, send } = await tokenTransfer(
        'stellar--mainnet',
        api,
        {
          tokenAddress,
          decimals: 7,
        },
      );
      expect((await run()).items[0]).toMatchObject({
        failureReason: 'higher',
        approvedMaxFeeNative: '0.00125',
      });
      expect((await retry()).failedCount).toBe(1);
      expect(send).not.toHaveBeenCalled();
      expect((await retry()).items[0]).toMatchObject({
        status: EKeylessMigrationItemStatus.Succeeded,
        estimatedFeeNative: '0.00125',
        approvedMaxFeeNative: '0.00125',
      });
      expect(decode).toHaveBeenCalledTimes(3);
      expect(decode.mock.calls[2][0]).not.toHaveProperty('feeInfo');
      expect(decode.mock.calls[2][0].unsignedTx).toBe(
        send.mock.calls[0][0]?.unsignedTx,
      );
    },
  );

  it.each(['0.002', '0.0011', 'NaN', '-1', undefined, '0.001', '0.0009'])(
    'checks the final XLM sweep fee (%s) before signing',
    async (totalFeeInNative) => {
      const api = nativeFeeApi('XLM', 7);
      Object.assign(api.serviceSend, {
        buildDecodedTx: async () => ({ totalFeeInNative }),
      });
      const service = new ServiceKeylessMigration({ backgroundApi: api });
      const coin = makeAsset({ networkId: 'stellar--mainnet', decimals: 7 });
      const { planId } = await service.buildMigrationPlan({
        sourceWalletId: coin.sourceWalletId,
        targetWalletId: 'hd-2',
        sourceAssets: [coin],
      });
      await approveNative(
        service,
        { planId, includeNativeGasSweep: true, signOnly: false },
        [coin.id],
      );
      // Even a fee below the cap cannot put the total above the reviewed balance.
      expect(api.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(
        totalFeeInNative === '0.001' || totalFeeInNative === '0.0009' ? 1 : 0,
      );
    },
  );

  it('requires an explicit Sui token gas budget in the plan, on send and on retry', async () => {
    const common = {
      nativeDecimals: 9,
      feeDecimals: 9,
      nativeSymbol: 'SUI',
      baseFee: '0.00001',
    };
    const estimateFee = jest.fn().mockResolvedValue({ common });
    const api = createMockBackgroundApi({ serviceGas: { estimateFee } });
    api.serviceNetwork.getVaultSettings.mockResolvedValue(suiSettings);
    const transfer = () => tokenTransfer('sui--mainnet', api);
    expect((await transfer()).plan.items[0].status).toBe(
      EKeylessMigrationItemStatus.FeeEstimateFailed,
    );
    estimateFee.mockResolvedValue({
      common,
      feeBudget: [{ budget: '1000000', gasPrice: '1000' }],
    });
    const { run, retry, send, plan } = await transfer();
    expect(plan.items[0]).toMatchObject({
      estimatedFeeNative: '0.001',
      approvedMaxFeeNative: '0.00125',
    });
    expect(plan.chains[0].estimatedTotalGasNative).toBe('0.001');
    estimateFee.mockResolvedValueOnce({ common }).mockResolvedValueOnce({
      common,
      feeBudget: [{ budget: '1000000', gasPrice: '0' }],
    });
    expect((await run()).items[0].failureReason).toBe('quote');
    expect((await retry()).items[0].failureReason).toBe('quote');
    estimateFee.mockResolvedValueOnce({
      common,
      feeBudget: [{ budget: '1250001', gasPrice: '1000' }],
    });
    expect((await retry()).items[0].failureReason).toBe('higher');
    expect(send).not.toHaveBeenCalled();
    api.serviceSend.updateUnsignedTx.mockImplementation(() => suiTransfer());
    expect((await retry()).succeededCount).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['1000001', '1000'],
    ['1000000', '1001'],
    ['2000000', '1000'],
  ])(
    'rejects final Sui token gas settings that differ from the quote (%s, %s)',
    async (budget, price) => {
      const api = createMockBackgroundApi({
        serviceGas: {
          estimateFee: async () => ({
            common: { nativeDecimals: 9, feeDecimals: 9, nativeSymbol: 'SUI' },
            feeBudget: [{ budget: '1000000', gasPrice: '1000' }],
          }),
        },
      });
      api.serviceNetwork.getVaultSettings.mockResolvedValue(suiSettings);
      const { run, retry, send } = await tokenTransfer('sui--mainnet', api);
      api.serviceSend.updateUnsignedTx
        .mockImplementationOnce(() => suiTransfer())
        .mockImplementationOnce(() => suiTransfer(budget, price));
      expect((await run()).failedCount).toBe(1);
      // A rebuilt transaction without gas settings must not reach the signer either.
      expect((await retry()).failedCount).toBe(1);
      expect(send).not.toHaveBeenCalled();
    },
  );

  async function setupSolana(
    rent?: string,
    balance = '0.1',
    { second = false, price = 200, value = '10' } = {},
  ) {
    const solNetworkId = 'sol--101';
    const rates = { price, computeUnitPrice: '2500' };
    const buildEstimateFeeParams = jest.fn(
      async (): Promise<unknown> => ({
        estimateFeeParams: {
          estimateFeeParamsSol: {
            computeUnitLimit: '200000',
            computeUnitPriceDecimals: 6,
            computeUnitPriceInTx: rates.computeUnitPrice,
            baseFee: '5000',
          },
        },
      }),
    );
    const solApi = createMockBackgroundApi({
      serviceGas: {
        buildEstimateFeeParams,
        estimateFee: jest.fn(async () => ({
          common: {
            feeDecimals: 0,
            nativeDecimals: 9,
            nativeSymbol: 'SOL',
            nativeTokenPrice: rates.price,
          },
          feeSol: [{ computeUnitPrice: rates.computeUnitPrice }],
          payer: 'user',
        })),
      },
    });
    const build = solApi.serviceSend.buildUnsignedTx;
    const tx = (amount?: string) =>
      ({
        encodedTx: { program: 'spl-token' },
        solanaCreateTokenAccountRent: amount,
      }) as never;
    build.mockImplementation(async () => tx(rent));
    const finalRent = (amount?: string) =>
      build.mockResolvedValueOnce(tx(rent)).mockResolvedValueOnce(tx(amount));
    const solService = new ServiceKeylessMigration({ backgroundApi: solApi });
    const splToken = makeAsset({
      id: 'SPL',
      networkId: solNetworkId,
      symbol: 'BONK',
      tokenAddress: 'BonkMint111',
      decimals: 5,
      fiatValue: value,
      isNative: false,
      isNativeMaxSweep: false,
    });
    const solNative = makeAsset({
      id: 'SOL',
      networkId: solNetworkId,
      symbol: 'SOL',
      decimals: 9,
      balanceParsed: balance,
    });
    const sourceAssets = [splToken, solNative];
    if (second) {
      sourceAssets.push({
        ...splToken,
        id: 'B',
        tokenAddress: 'OtherMint',
        fiatValue: '1',
      });
    }
    const solPlan = await solService.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets,
      skipSubsidy: true,
    });
    const params = {
      planId: solPlan.planId,
      includeNativeGasSweep: false,
      signOnly: false,
    };
    return {
      solNetworkId,
      solApi,
      solService,
      solPlan,
      params,
      rates,
      finalRent,
      buildEstimateFeeParams,
    };
  }

  it('does not accept an SPL base fee alone during estimation, execution or retry', async () => {
    const baseOnly = {
      common: {
        baseFee: '0.000005',
        feeDecimals: 0,
        nativeDecimals: 9,
        nativeSymbol: 'SOL',
      },
    };
    const api = createMockBackgroundApi({
      serviceGas: { estimateFee: async () => baseOnly },
    });
    const { plan } = await tokenTransfer('sol--101', api);
    expect(plan.items[0].status).toBe(
      EKeylessMigrationItemStatus.FeeEstimateFailed,
    );
    const { solService, solApi, params } = await setupSolana('0');
    Object.assign(solApi.serviceGas, { estimateFee: async () => baseOnly });
    expect(
      (await approveSelection(solService, params)).items[0].failureReason,
    ).toBe('quote');
    expect((await retryTokens(solService, params)).items[0].failureReason).toBe(
      'quote',
    );
    expect(solApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it.each([
    { computeUnitPriceInTx: '5000000' },
    { computeUnitPriceInTx: undefined },
    { computeUnitLimit: '0' },
    { computeUnitLimit: '1400000', computeUnitPriceInTx: '500000' },
    { baseFee: '600000' },
    { baseFee: '' },
  ])(
    'verifies final SPL compute and base fees on send and retry (%j)',
    async (change) => {
      const { solApi, solService, params, buildEstimateFeeParams } =
        await setupSolana('0.002');
      const normal = buildEstimateFeeParams.getMockImplementation()!;
      const final = {
        estimateFeeParams: {
          estimateFeeParamsSol: {
            computeUnitPriceInTx: '2500',
            computeUnitPriceDecimals: 6,
            computeUnitLimit: '200000',
            baseFee: '5000',
            ...change,
          },
        },
      };
      for (const attempt of [approveSelection, retryTokens]) {
        buildEstimateFeeParams
          .mockImplementationOnce(normal)
          .mockResolvedValueOnce(final);
        // eslint-disable-next-line no-await-in-loop
        expect((await attempt(solService, params)).failedCount).toBe(1);
      }
      expect(solApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    { maxFeeNative: '0.0020055', signed: false },
    { maxFeeNative: '0.002005501', signed: true },
  ])(
    'rounds the final SPL priority fee up before checking the approved total of $maxFeeNative SOL',
    async ({ maxFeeNative, signed }) => {
      const { solApi, solService, params, buildEstimateFeeParams } =
        await setupSolana('0.002');
      const normal = buildEstimateFeeParams.getMockImplementation()!;
      // 200,000 units at 2,501 micro-lamports cost 501 lamports, plus base and rent.
      buildEstimateFeeParams
        .mockImplementationOnce(normal)
        .mockResolvedValueOnce({
          estimateFeeParams: {
            estimateFeeParamsSol: {
              computeUnitPriceInTx: '2501',
              computeUnitPriceDecimals: 6,
              computeUnitLimit: '200000',
              baseFee: '5000',
            },
          },
        });
      const result = await solService.executeMigrationPlan({
        ...params,
        selectedItemIds: ['SPL'],
        approvedFeeCaps: { SPL: { sponsored: false, maxFeeNative } },
      });
      expect(result.items[0]).toMatchObject(
        signed
          ? {
              estimatedFeeNative: '0.002005501',
              approvedMaxFeeNative: maxFeeNative,
            }
          : { failureReason: 'higher' },
      );
      expect(solApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(
        signed ? 1 : 0,
      );
    },
  );

  it('rejects an SPL quote when ATA rent is unknown', async () => {
    const { solPlan } = await setupSolana();
    expect(solPlan.items.find((row) => row.id === 'SPL')).toMatchObject({
      status: EKeylessMigrationItemStatus.FeeEstimateFailed,
      failureReason: 'quote',
    });
  });

  it.each([
    { rent: '0.002', balance: '0.1', reason: 'higher' },
    { rent: '0.0002', balance: '0.0001', reason: 'balance' },
  ])(
    'blocks newly required ATA rent ($reason) at final build and unknown rent on retry',
    async ({ rent, balance, reason }) => {
      const { solApi, solService, params, finalRent } = await setupSolana(
        '0',
        balance,
      );
      finalRent(rent);
      finalRent(undefined);
      const first = await approveSelection(solService, params);
      expect(first.items.find((row) => row.id === 'SPL')?.failureReason).toBe(
        reason,
      );
      const retry = await retryTokens(solService, params);
      expect(retry.items.find((row) => row.id === 'SPL')?.failureReason).toBe(
        'higher',
      );
      expect(solApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    },
  );

  it.each(['pause', 'throw', 'empty'])(
    'preserves the failed SPL fee reservation on %s',
    async (mode) => {
      const {
        solApi,
        solService,
        params,
        rates,
        finalRent,
        buildEstimateFeeParams,
      } = await setupSolana('0', '0.000011', { second: true });
      const normal = buildEstimateFeeParams.getMockImplementation()!;
      if (mode !== 'pause') {
        buildEstimateFeeParams.mockImplementationOnce(normal);
        if (mode === 'throw')
          buildEstimateFeeParams.mockRejectedValueOnce(new Error('RPC'));
        else buildEstimateFeeParams.mockResolvedValueOnce({});
      }
      const build = solApi.serviceSend.buildUnsignedTx.getMockImplementation()!;
      finalRent(mode === 'pause' ? '0.00203928' : '0').mockImplementationOnce(
        async (args) => {
          rates.computeUnitPrice = '5000';
          if (mode === 'pause') await solService.pauseMigration(params);
          return build(args);
        },
      );
      let result = await approveSelection(solService, params);
      if (mode === 'pause') {
        expect(result.phase).toBe(EKeylessMigrationPhase.Paused);
        result = await approveSelection(solService, params);
      }
      expect(
        result.items
          .filter((row) => !row.isNative)
          .map((row) => row.failureReason),
      ).toEqual(['higher', 'balance']);
      expect(solApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    },
  );

  it('rechecks SPL economics when final rent is within the frozen cap', async () => {
    const { solApi, solService, params, rates, finalRent } = await setupSolana(
      '0',
      '0.1',
      { price: 45, value: '0.101' },
    );
    rates.price = 51;
    finalRent('0.00203928');
    const result = await solService.executeMigrationPlan({
      ...params,
      selectedItemIds: ['SPL'],
    });
    expect(result.items.find((row) => row.id === 'SPL')).toMatchObject({
      approvedMaxFeeNative: '0.002227722',
      failureReason: 'uneconomic',
    });
    expect(solApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it('includes Solana ATA rent without scaling fixed rent in approved cap, attaches non-EVM feeInfo via updateUnsignedTx, and enforces UTXO SendMax + dust threshold', async () => {
    const { solNetworkId, solApi, solService, solPlan } =
      await setupSolana('0.002');
    const quotedSpl = solPlan.items.find((r) => r.id === 'SPL');
    // Total fee = 0.0000055 + 0.002 = 0.0020055 SOL ($0.4011); fixed rent 0.002 is NOT scaled by 25%, only variable $0.0011 gets +$0.10 floor -> $0.5011 (0.0025055 SOL).
    expect(quotedSpl).toMatchObject({
      estimatedFeeNative: '0.0020055',
      fixedFeeNative: '0.002',
      estimatedFeeFiat: '0.4011',
      approvedMaxFeeNative: '0.0025055',
      approvedMaxFeeFiat: '0.5011',
    });
    solApi.serviceSend.updateUnsignedTx.mockClear();
    const solExec = await solService.executeMigrationPlan({
      planId: solPlan.planId,
      includeNativeGasSweep: false,
      signOnly: false,
      selectedItemIds: ['SPL'],
    });
    expect(solExec.succeededCount).toBe(1);
    expect(solApi.serviceSend.updateUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: solNetworkId,
        feeInfo: expect.objectContaining({
          feeSol: { computeUnitPrice: '2500' },
        }),
      }),
    );

    // 2. BTC UTXO SendMax gross amount + dust limit check
    expect(
      computeNativeMaxSweepAmount({
        latestNativeBalance: '0.00000900',
        estimatedFeeNative: '0.00000400',
        decimals: 8,
        networkId: 'btc--0',
        isUtxo: true,
      }),
    ).toBe('0'); // 500 sats < 546 sats dust threshold
    expect(
      computeNativeMaxSweepAmount({
        latestNativeBalance: '0.00001000',
        estimatedFeeNative: '0.00000400',
        decimals: 8,
        networkId: 'btc--0',
        isUtxo: true,
      }),
    ).toBe('0.000006'); // 600 sats >= 546 sats

    const { btcApi, btcNetworkId, sweep } = await prepareBtcSweep();
    const btcExec = await sweep();
    expect(btcExec.succeededCount).toBe(1);
    expect(btcApi.serviceSend.buildUnsignedTx).toHaveBeenLastCalledWith(
      expect.objectContaining({
        transfersInfo: [expect.objectContaining({ amount: '0.01' })],
      }),
    );
    expect(btcApi.serviceSend.updateUnsignedTx).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: btcNetworkId,
        feeInfo: expect.objectContaining({ feeUTXO: { feeRate: '20' } }),
      }),
    );
  });

  async function prepareBtcSweep(feeValue?: string) {
    const { btcApi, btcAsset, btcNetworkId, encodedTx } =
      createBtcSweepFixture();
    if (feeValue) {
      const { common } = await btcApi.serviceGas.estimateFee();
      Object.assign(btcApi.serviceGas, {
        estimateFee: async () => ({
          common,
          feeUTXO: [{ feeRate: '20', feeValue }],
          payer: 'user',
        }),
      });
    }
    const btcService = new ServiceKeylessMigration({ backgroundApi: btcApi });
    const btcPlan = await btcService.buildMigrationPlan({
      sourceWalletId: 'hd-keyless-1',
      targetWalletId: 'hd-2',
      sourceAssets: [btcAsset],
      skipSubsidy: true,
    });
    btcApi.serviceSend.buildUnsignedTx.mockClear();
    btcApi.serviceSend.updateUnsignedTx.mockClear();
    const btcReview = await btcService.prepareMigrationNativeReview({
      planId: btcPlan.planId,
      signOnly: false,
      selectedItemIds: ['BTC'],
    });
    const sweep = () =>
      btcService.executeMigrationPlan({
        planId: btcPlan.planId,
        signOnly: false,
        includeNativeGasSweep: true,
        selectedItemIds: ['BTC'],
        nativeConfirmation: {
          reviewId: btcReview.id,
          checks: btcReview.required,
        },
      });
    return { btcApi, btcNetworkId, encodedTx, sweep, btcReview };
  }

  it.each(['2819', '2821'])(
    'uses the BTC selector fee when feeValue is %s but feeRate charges 2820 sats',
    async (feeValue) => {
      const { btcApi, btcReview, sweep } = await prepareBtcSweep(feeValue);
      expect(btcReview.send[0]).toMatchObject({
        estimatedFeeNative: '0.0000282',
        balanceParsed: '0.0099718',
      });
      expect((await sweep()).succeededCount).toBe(1);
      expect(btcApi.serviceSend.signAndSendTransaction).toHaveBeenCalledTimes(
        1,
      );
    },
  );

  it('refuses a BTC miner fee above the frozen cap despite an unchanged feeValue', async () => {
    const { btcApi, encodedTx, sweep } = await prepareBtcSweep('2819');
    btcApi.serviceSend.updateUnsignedTx
      .mockImplementationOnce(async ({ unsignedTx }) => unsignedTx)
      .mockResolvedValueOnce({
        encodedTx: {
          ...encodedTx,
          outputs: [{ ...encodedTx.outputs[0], value: '990000' }],
        },
      });
    const result = await sweep();
    expect(result.retainedNative?.[0]?.failureReason).toBe('higher');
    expect(btcApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it('rejects the final BTC SendMax debit when a new UTXO turns Max into a fixed payment', async () => {
    const { btcApi, encodedTx, sweep } = await prepareBtcSweep();
    // The pre-sign quote is unchanged. The final selector pays the gross
    // amount and charges another 2,820 sats after returning change.
    btcApi.serviceSend.updateUnsignedTx
      .mockImplementationOnce(async ({ unsignedTx }) => unsignedTx)
      .mockResolvedValueOnce({
        encodedTx: {
          ...encodedTx,
          inputs: [
            ...encodedTx.inputs,
            { ...encodedTx.inputs[0], txid: 'utxo2', value: '10000' },
          ],
          outputs: [
            { ...encodedTx.outputs[0], value: '1000000' },
            { address: 'change', value: '7180', payload: { isChange: true } },
          ],
        },
      });
    const result = await sweep();
    expect(btcApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    expect(result.retainedNative?.[0]?.failureReason).toBe('amountChanged');
  });

  it('rejects a BTC sweep with only a base fee at signing', async () => {
    const { btcApi, sweep } = await prepareBtcSweep();
    const { common } = await btcApi.serviceGas.estimateFee();
    btcApi.serviceGas.estimateFee.mockResolvedValue({
      common: { ...common, baseFee: '2820' },
      payer: 'user',
      gas: [],
    });
    const result = await sweep();
    expect(btcApi.serviceSend.signAndSendTransaction).not.toHaveBeenCalled();
    expect(result.retainedNative?.[0]?.failureReason).toBe('quote');
  });

  it('publishes live estimate progress for a user-requested refresh of just the specified items', async () => {
    const { service, api, estimate, request } = await preview();
    await estimate(['A', 'B']);
    const fee = await api.serviceGas.estimateFee();
    api.serviceGas.estimateFee.mockClear();
    const quote = Promise.withResolvers<typeof fee>();
    const started = Promise.withResolvers<void>();
    api.serviceGas.estimateFee.mockImplementationOnce(() => {
      started.resolve();
      return quote.promise;
    });
    const updating = service.refreshMigrationPlanQuotes({
      planId: request.planId,
      itemIds: ['B'],
      signOnly: false,
      showProgress: true,
    });
    await started.promise;
    const snapshot = mockAtomState.value;
    quote.resolve({ ...fee, gas: [{ ...fee.gas[0], gasPrice: '30' }] });
    const updated = await updating;
    expect(snapshot).toMatchObject({
      phase: EKeylessMigrationPhase.Estimating,
      planId: request.planId,
      totalCount: 1,
      activeItemIds: ['B'],
      completedCount: 0,
      estimateId: expect.any(String),
    });
    expect(api.serviceGas.estimateFee).toHaveBeenCalledTimes(1);
    expect(
      updated?.items.find((item) => item.id === 'A')?.estimatedFeeNative,
    ).toBe('0.001');
    expect(
      updated?.items.find((item) => item.id === 'B')?.estimatedFeeNative,
    ).toBe('0.0015');
    expect(mockAtomState.value).toMatchObject({
      phase: EKeylessMigrationPhase.Ready,
    });
  });

  it('supports silent non-blocking refreshMigrationPlanQuotes and immediately preempts in-flight refresh on execution or cancellation', async () => {
    const { service, api, estimate, request } = await preview();
    await estimate(['A', 'B']);
    const phases: string[] = [];
    const publish = jest.mocked(keylessMigrationProgressAtom.set);
    const prevPublish = publish.getMockImplementation();
    publish.mockImplementation(async (val) => {
      mockAtomState.value = val;
      if (
        typeof val !== 'function' &&
        val &&
        typeof val === 'object' &&
        'phase' in val
      ) {
        phases.push(String((val as { phase: string }).phase));
      }
    });

    try {
      const baseQuote = await api.serviceGas.estimateFee();
      api.serviceGas.estimateFee.mockResolvedValueOnce({
        ...baseQuote,
        gas: [{ ...baseQuote.gas[0], gasPrice: '30' }],
      });
      const refreshed = await service.refreshMigrationPlanQuotes({
        planId: request.planId,
        itemIds: ['A'],
        signOnly: false,
      });
      expect(phases).not.toContain(EKeylessMigrationPhase.Estimating);
      expect(
        refreshed?.items.find((r) => r.id === 'A')?.estimatedFeeNative,
      ).toBe('0.0015');
      expect(
        refreshed?.items.find((r) => r.id === 'B')?.estimatedFeeNative,
      ).toBe('0.001');
      expect(refreshed?.feeEstimatedAt).toEqual(expect.any(Number));

      // In-flight silent refresh is immediately preempted when executeMigrationPlan starts.
      let releaseSlowQuote: (() => void) | undefined;
      const slowQuoteStarted = new Promise<void>((resolveStarted) => {
        api.serviceGas.estimateFee.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              releaseSlowQuote = () => resolve(baseQuote);
              resolveStarted();
            }),
        );
      });
      const inFlightRefresh = service.refreshMigrationPlanQuotes({
        planId: request.planId,
        itemIds: ['B'],
        signOnly: false,
      });
      await slowQuoteStarted;
      const execPromise = service.executeMigrationPlan({
        ...request,
        selectedItemIds: ['A', 'B'],
      });
      const [preemptedResult, execResult] = await Promise.all([
        inFlightRefresh,
        execPromise,
      ]);
      releaseSlowQuote?.();
      expect(preemptedResult).toBeUndefined();
      expect(execResult.succeededCount).toBe(2);
    } finally {
      if (prevPublish) publish.mockImplementation(prevPublish);
    }
  });
});
