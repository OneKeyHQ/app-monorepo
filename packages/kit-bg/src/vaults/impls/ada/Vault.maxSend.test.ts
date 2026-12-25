import {
  LowerTransactionAmountError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { stringifyFunc } from '@onekeyhq/shared/src/logger/stringifyFunc';
import {
  attachAdaRemoteErrorDiagnostics,
  extractAdaRemoteErrorDiagnostics,
} from '@onekeyhq/shared/src/utils/adaComposeTxPlanDiagnostics';

const mockComposeTxPlan = jest.fn();
const mockLogAdaComposeTxPlanFailed = jest.fn();
const mockSubmitTx = jest.fn();

jest.mock('@onekeyhq/core/src/chains/ada/sdkAda', () => ({
  decodePrivateKeyByXprv: jest.fn(),
  validBootstrapAddress: jest.fn(() => false),
  validShelleyAddress: jest.fn(() => true),
}));
jest.mock('./sdkAda', () => ({
  __esModule: true,
  default: {
    getCardanoApi: jest.fn(async () => ({ composeTxPlan: mockComposeTxPlan })),
  },
}));
jest.mock('./sdkAda/ClientAda', () => ({
  ClientAda: jest.fn().mockImplementation(() => ({ submitTx: mockSubmitTx })),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    transaction: {
      coinSelect: {
        adaComposeTxPlanFailed: (...args: unknown[]) => {
          mockLogAdaComposeTxPlanFailed(...args);
        },
        adaEncodedTx: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isProduction: true,
    isDev: false,
    isNative: true,
    isNativeIOS: true,
    isWebEmbed: false,
  },
}));

// eslint-disable-next-line import/first
import VaultAda from './Vault';

const SAMPLE_ADDR =
  'addr1q82v99wa542hsqq0hhamqggug3ufu2m55uxxykjtcqhex7cvyqggp5jwmj4ulfaagtcda4q4sjsdc47rxpc3ycx68lfqr9akvn';
const SAMPLE_TO_ADDR =
  'addr1q8fvl2rrcf3tm6y92p8j7dqduqqyv48mluj3fz96t74my2gvyqggp5jwmj4ulfaagtcda4q4sjsdc47rxpc3ycx68lfqmhc6lf';
const SAMPLE_STAKE_ADDR =
  'stake1u82v99wa542hsqq0hhamqggug3ufu2m55uxxykjtcqhex7cs2m7r4';
const SAMPLE_BYRON_ICARUS_ADDR =
  'Ae2tdPwUPEZ5uzkzh1o2DHEQcfv3JmfwHAAapeduxqoWiupBhFQjrZvnbYJ';
const SAMPLE_BYRON_DAEDALUS_ADDR =
  'DdzFFzCqrhsf5c4N5W2n5y9u3zK7v8P4xR2m6qL9tN3bW7cX1yV8zH4kM2pQ5rS6tU9vW1xY2zA3bC4dE5fG6hJ7kL8mN9pQ';
const SAMPLE_XPUB =
  'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
const VALID_HEX_XPUB = 'a'.repeat(128);
const SAMPLE_TX_HASH = '1'.repeat(64);
const SAMPLE_POLICY_ID =
  '29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c6';

const lovelaceInput = (quantity: string) => ({
  address: SAMPLE_ADDR,
  amount: [{ unit: 'lovelace', quantity }],
});

function createVault(options?: {
  xpub?: string;
  utxos?: Record<string, unknown>[];
}) {
  const vault = Object.create(VaultAda.prototype) as VaultAda;
  jest.spyOn(vault, 'getAccount').mockResolvedValue({
    address: SAMPLE_ADDR,
    path: "m/1852'/1815'/0'",
    addresses: { '0/0': SAMPLE_ADDR, '2/0': SAMPLE_STAKE_ADDR },
    xpub: options?.xpub ?? VALID_HEX_XPUB,
  } as any);
  jest.spyOn(vault, 'getNetwork').mockResolvedValue({
    decimals: 6,
    feeMeta: { decimals: 6 },
  } as any);
  vault._collectUTXOsInfoByApi = jest.fn().mockResolvedValue(
    options?.utxos ?? [
      {
        tx_hash: SAMPLE_TX_HASH,
        output_index: 1,
        address: SAMPLE_ADDR,
        datum_hash: null,
        amount: [{ unit: 'lovelace', quantity: '19799097' }],
      },
    ],
  ) as any;
  return vault;
}

function makeParams(options?: {
  amount?: string;
  isMaxSend?: boolean;
  tokenInfo?: {
    address: string;
    decimals: number;
    isNative: boolean;
    name: string;
    symbol: string;
  };
}) {
  const amount = options?.amount ?? '19.799097';
  return {
    transfersInfo: [
      {
        from: SAMPLE_ADDR,
        to: SAMPLE_TO_ADDR,
        amount,
        ...(options?.tokenInfo ? { tokenInfo: options.tokenInfo } : undefined),
      },
    ],
    ...(options?.isMaxSend !== undefined
      ? {
          transferPayload: {
            amountToSend: amount,
            isMaxSend: options.isMaxSend,
            isNFT: false,
            originalRecipient: SAMPLE_TO_ADDR,
          },
        }
      : undefined),
  };
}

function makePlan(overrides?: Record<string, unknown>) {
  return {
    type: 'final',
    max: '19633640',
    fee: '165457',
    inputs: [lovelaceInput('19799097')],
    outputs: [{ address: SAMPLE_TO_ADDR, amount: '19633640', assets: [] }],
    totalSpent: '19799097',
    tx: { body: 'aa', hash: 'bb', size: 100 },
    ...overrides,
  };
}

const withRemoteCode = (remoteErrorCode: string) =>
  Object.assign(new OneKeyLocalError('bridge error'), {
    payload: { remoteErrorCode },
  });

describe('VaultAda MAX send, error/cache guards & diagnostics', () => {
  beforeEach(() => jest.clearAllMocks());

  it('passes setMax: true with amount: undefined on native ADA MAX without logging failure', async () => {
    const vault = createVault();
    mockComposeTxPlan.mockResolvedValue(makePlan());

    const result = await vault.buildEncodedTx(makeParams({ isMaxSend: true }));

    expect(mockComposeTxPlan).toHaveBeenCalledTimes(1);
    expect(mockComposeTxPlan.mock.calls[0][4]).toEqual([
      { address: SAMPLE_TO_ADDR, amount: undefined, assets: [], setMax: true },
    ]);
    expect(result.fee).toBe('165457');
    expect(result.totalFeeInNative).toBe('0.165457');
    expect(mockLogAdaComposeTxPlanFailed).not.toHaveBeenCalled();
  });

  it('falls back without setMax when xpub is missing or not 128 hex chars', async () => {
    for (const xpub of ['', 'xpub661MyMwAqRbcFtXg', 'a'.repeat(64)]) {
      jest.clearAllMocks();
      const vault = createVault({ xpub });
      mockComposeTxPlan.mockResolvedValue(makePlan({ inputs: [] }));
      await vault.buildEncodedTx(makeParams({ isMaxSend: true }));
      expect(mockComposeTxPlan.mock.calls[0][4]).toEqual([
        { address: SAMPLE_TO_ADDR, amount: '19799097', assets: [] },
      ]);
    }
  });

  it('does not pass setMax: true for Cardano native token MAX sends', async () => {
    const vault = createVault();
    mockComposeTxPlan.mockResolvedValue(
      makePlan({
        fee: '172233',
        inputs: [],
        outputs: [],
        totalSpent: '1323003',
      }),
    );
    await vault.buildEncodedTx(
      makeParams({
        amount: '573761',
        isMaxSend: true,
        tokenInfo: {
          address: `${SAMPLE_POLICY_ID}4d494e`,
          decimals: 0,
          isNative: false,
          name: 'MIN',
          symbol: 'MIN',
        },
      }),
    );
    expect(mockComposeTxPlan.mock.calls[0][4]).toEqual([
      {
        address: SAMPLE_TO_ADDR,
        amount: undefined,
        assets: [{ quantity: '573761', unit: `${SAMPLE_POLICY_ID}4d494e` }],
      },
    ]);
  });

  it('retries legacy path once for payable small pure-ADA max (Shelley base -> enterprise)', async () => {
    const vault = createVault({
      utxos: [
        {
          tx_hash: SAMPLE_TX_HASH,
          output_index: 0,
          address: SAMPLE_ADDR,
          datum_hash: null,
          amount: [{ unit: 'lovelace', quantity: '1100000' }],
        },
      ],
    });
    mockComposeTxPlan
      .mockResolvedValueOnce(
        makePlan({
          max: '0',
          fee: '1100000',
          inputs: [lovelaceInput('1100000')],
          outputs: [{ address: SAMPLE_TO_ADDR, amount: '0', assets: [] }],
          totalSpent: '1100000',
        }),
      )
      .mockResolvedValueOnce(
        makePlan({
          max: undefined,
          fee: '200000',
          inputs: [lovelaceInput('1100000')],
          outputs: [{ address: SAMPLE_TO_ADDR, amount: '900000', assets: [] }],
          totalSpent: '1100000',
        }),
      );

    const result = await vault.buildEncodedTx(
      makeParams({ amount: '1.1', isMaxSend: true }),
    );

    expect(mockComposeTxPlan).toHaveBeenCalledTimes(2);
    expect(mockComposeTxPlan.mock.calls[0][4]).toEqual([
      { address: SAMPLE_TO_ADDR, amount: undefined, assets: [], setMax: true },
    ]);
    expect(mockComposeTxPlan.mock.calls[1][4]).toEqual([
      { address: SAMPLE_TO_ADDR, amount: '1100000', assets: [] },
    ]);
    expect(result.fee).toBe('200000');
    expect(result.outputs).toEqual([
      { address: SAMPLE_TO_ADDR, amount: '900000', assets: [] },
    ]);
    expect(mockLogAdaComposeTxPlanFailed).not.toHaveBeenCalled();
  });

  it('throws LowerTransactionAmountError when pure-ADA legacy fallback also fails', async () => {
    const vault = createVault({
      utxos: [
        {
          tx_hash: SAMPLE_TX_HASH,
          output_index: 0,
          address: SAMPLE_ADDR,
          datum_hash: null,
          amount: [{ unit: 'lovelace', quantity: '950000' }],
        },
      ],
    });
    mockComposeTxPlan
      .mockResolvedValueOnce(
        makePlan({
          max: '0',
          fee: '950000',
          inputs: [lovelaceInput('950000')],
          outputs: [{ address: SAMPLE_TO_ADDR, amount: '0', assets: [] }],
          totalSpent: '950000',
        }),
      )
      .mockRejectedValueOnce({
        code: 'UTXO_VALUE_TOO_SMALL',
        message: 'UTxO value too small',
      });

    await expect(
      vault.buildEncodedTx(makeParams({ amount: '0.95', isMaxSend: true })),
    ).rejects.toBeInstanceOf(LowerTransactionAmountError);
    expect(mockComposeTxPlan).toHaveBeenCalledTimes(2);
    expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        isMaxSend: true,
        useSdkSetMax: false,
        totalLovelaceBucket: '<1_ada',
      }),
    );
  });

  it('does not retry legacy path on invalid setMax plan when UTXOs carry native tokens', async () => {
    const vault = createVault({
      utxos: [
        {
          tx_hash: SAMPLE_TX_HASH,
          output_index: 0,
          address: SAMPLE_ADDR,
          datum_hash: null,
          amount: [
            { unit: 'lovelace', quantity: '1500000' },
            { unit: `${SAMPLE_POLICY_ID}4d494e`, quantity: '573761' },
          ],
        },
      ],
    });
    mockComposeTxPlan.mockResolvedValueOnce(
      makePlan({
        max: '0',
        fee: '1500000',
        inputs: [lovelaceInput('1500000')],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '0', assets: [] }],
        totalSpent: '1500000',
      }),
    );

    await expect(
      vault.buildEncodedTx(makeParams({ amount: '1.5', isMaxSend: true })),
    ).rejects.toBeInstanceOf(LowerTransactionAmountError);
    expect(mockComposeTxPlan).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'zero max and zero recipient output',
      makePlan({
        max: '0',
        fee: '1138000',
        inputs: [lovelaceInput('1138000')],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '0', assets: [] }],
        totalSpent: '1138000',
      }),
    ],
    [
      'missing non-change recipient output',
      makePlan({
        max: '1000000',
        inputs: [lovelaceInput('1165457')],
        outputs: [
          {
            address: SAMPLE_ADDR,
            amount: '1000000',
            assets: [],
            isChange: true,
          },
        ],
        totalSpent: '1165457',
      }),
    ],
    [
      'nonfinal plan',
      makePlan({
        type: 'nonfinal',
        max: '1000000',
        inputs: [],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '1000000', assets: [] }],
        totalSpent: '1165457',
      }),
    ],
    [
      'unbalanced lovelace totals',
      makePlan({
        max: '1000000',
        inputs: [lovelaceInput('1100000')],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '1000000', assets: [] }],
        totalSpent: '1165457',
      }),
    ],
  ])(
    'throws LowerTransactionAmountError on invalid setMax plan (%s)',
    async (_label, invalidPlan) => {
      const vault = createVault();
      mockComposeTxPlan.mockResolvedValue(invalidPlan);
      await expect(
        vault.buildEncodedTx(makeParams({ amount: '1.138', isMaxSend: true })),
      ).rejects.toBeInstanceOf(LowerTransactionAmountError);
    },
  );

  it.each([
    [
      'code UTXO_VALUE_TOO_SMALL',
      { code: 'UTXO_VALUE_TOO_SMALL', message: 'UTxO value too small' },
    ],
    [
      'code UTXO_BALANCE_INSUFFICIENT',
      {
        code: 'UTXO_BALANCE_INSUFFICIENT',
        message: 'UTxO balance insufficient',
      },
    ],
    ['message UTXO_VALUE_TOO_SMALL', { message: 'UTXO_VALUE_TOO_SMALL' }],
    [
      'message UTXO_BALANCE_INSUFFICIENT',
      { message: 'UTXO_BALANCE_INSUFFICIENT' },
    ],
    [
      'RPC-stripped value too small',
      new OneKeyLocalError('UTxO value too small'),
    ],
    [
      'RPC-stripped balance insufficient',
      new OneKeyLocalError('UTxO balance insufficient'),
    ],
    [
      'payload UTXO_BALANCE_INSUFFICIENT',
      withRemoteCode('UTXO_BALANCE_INSUFFICIENT'),
    ],
    ['payload UTXO_VALUE_TOO_SMALL', withRemoteCode('UTXO_VALUE_TOO_SMALL')],
  ])(
    'maps %s to LowerTransactionAmountError without logging exact amounts',
    async (_label, error) => {
      const vault = createVault();
      mockComposeTxPlan.mockRejectedValue(error);
      await expect(
        vault.buildEncodedTx(makeParams({ isMaxSend: true })),
      ).rejects.toBeInstanceOf(LowerTransactionAmountError);
      expect(mockComposeTxPlan).toHaveBeenCalledTimes(1);
      expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledTimes(1);
      const logged = mockLogAdaComposeTxPlanFailed.mock.calls[0][0];
      expect(logged).toMatchObject({
        isMaxSend: true,
        useSdkSetMax: true,
        isNativeTransfer: true,
        totalLovelaceBucket: '10_to_100_ada',
      });
      expect(stringifyFunc(logged)).not.toContain('19799097');
    },
  );

  it('logs sanitized structural diagnostics (no exact amounts, incl. Byron scrubbing) and does not retry on abort', async () => {
    const utxos = Array.from({ length: 12 }, (_, idx) => ({
      tx_hash: SAMPLE_TX_HASH,
      output_index: idx,
      address: SAMPLE_ADDR,
      datum_hash: null,
      amount: [
        { unit: 'lovelace', quantity: String(1_000_000 + idx * 100_000) },
        { unit: `${SAMPLE_POLICY_ID}4d494e`, quantity: '573761' },
      ],
    }));
    const vault = createVault({ utxos });

    const webViewError = new Error('abort');
    webViewError.stack = [
      `Error: abort ${SAMPLE_ADDR} ${SAMPLE_BYRON_ICARUS_ADDR} ${SAMPLE_BYRON_DAEDALUS_ADDR}`,
      'wasm2js_trap@http://127.0.0.1/web-embed/main.js:1:100',
      `$1234@http://127.0.0.1/web-embed/main.js:1:200 ${SAMPLE_TX_HASH}`,
      `$5678@http://127.0.0.1/web-embed/main.js:1:300 ${SAMPLE_XPUB}`,
      `$9012@http://127.0.0.1/web-embed/main.js:1:400 ${SAMPLE_POLICY_ID}`,
      'composeTxPlan@http://127.0.0.1/web-embed/main.js:1:500',
    ].join('\n');
    attachAdaRemoteErrorDiagnostics(webViewError);

    const bgError = Object.assign(new Error(webViewError.message), {
      name: 'OneKeyLocalError',
      payload: extractAdaRemoteErrorDiagnostics(webViewError),
    });
    mockComposeTxPlan.mockRejectedValue(bgError);

    await expect(
      vault.buildEncodedTx(makeParams({ isMaxSend: true })),
    ).rejects.toBe(bgError);

    expect(mockComposeTxPlan).toHaveBeenCalledTimes(1);
    expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledTimes(1);
    const logged = mockLogAdaComposeTxPlanFailed.mock.calls[0][0];
    expect(logged).toMatchObject({
      isMaxSend: true,
      useSdkSetMax: true,
      isNativeTransfer: true,
      totalLovelaceBucket: '10_to_100_ada',
      utxoCount: 12,
      nativeAssetUtxoCount: 12,
      distinctAssetCount: 1,
      hasNonNumericOutputIndex: false,
      hasInvalidLovelaceQuantity: false,
      errorName: 'Error',
      errorMessage: 'abort',
    });
    expect(logged.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(logged.remoteStack).toContain('wasm2js_trap');
    expect(logged.remoteStack).toContain('$1234');
    expect(logged.localStack).toBeTruthy();

    const serialized = stringifyFunc(logged);
    expect(serialized.length).toBeLessThan(3000);
    expect(serialized).toContain('wasm2js_trap');
    expect(serialized).toContain('$1234');
    expect(serialized).toContain('localStack');
    for (const secret of [
      SAMPLE_ADDR,
      SAMPLE_TO_ADDR,
      SAMPLE_STAKE_ADDR,
      SAMPLE_BYRON_ICARUS_ADDR,
      SAMPLE_BYRON_DAEDALUS_ADDR,
      SAMPLE_TX_HASH,
      SAMPLE_XPUB,
      SAMPLE_POLICY_ID,
      '19799097',
      '18600000',
      '1000000',
      '2100000',
      '573761',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('does not mask the original error if local logging throws', async () => {
    const vault = createVault();
    const originalError = new Error('abort');
    mockComposeTxPlan.mockRejectedValue(originalError);
    mockLogAdaComposeTxPlanFailed.mockImplementationOnce(() => {
      throw new OneKeyLocalError('logger failure');
    });
    await expect(
      vault.buildEncodedTx(makeParams({ amount: '5' })),
    ).rejects.toBe(originalError);
  });

  it.each([
    'broadcastTransaction',
    'broadcastTransactionFromCustomRpc',
  ] as const)(
    'clears the 30s UTXO memo cache after %s (success and failure)',
    async (method) => {
      const broadcastMock = jest.fn().mockResolvedValue('txid-1');
      const vault = new VaultAda({
        networkId: 'ada--0',
        accountId: 'hw-test--0',
        backgroundApi: {
          serviceSend: { broadcastTransaction: broadcastMock },
        } as any,
      });
      const clearSpy = jest.spyOn(vault._collectUTXOsInfoByApi, 'clear');
      const call = (txid: string) =>
        method === 'broadcastTransaction'
          ? vault.broadcastTransaction({
              networkId: 'ada--0',
              accountId: 'hw-test--0',
              accountAddress: SAMPLE_ADDR,
              signedTx: { txid, rawTx: 'deadbeef' } as any,
            })
          : vault.broadcastTransactionFromCustomRpc({
              networkId: 'ada--0',
              accountId: 'hw-test--0',
              accountAddress: SAMPLE_ADDR,
              customRpcInfo: { rpc: 'https://custom.cardano.rpc' } as any,
              signedTx: { txid, rawTx: 'deadbeef' } as any,
            });

      const isCustomRpc = method === 'broadcastTransactionFromCustomRpc';
      const targetMock = isCustomRpc ? mockSubmitTx : broadcastMock;
      targetMock.mockResolvedValueOnce(isCustomRpc ? undefined : 'txid-1');
      await call('txid-1');
      expect(clearSpy).toHaveBeenCalledTimes(1);

      targetMock.mockRejectedValueOnce(new OneKeyLocalError('rpc fail'));
      await expect(call('txid-2')).rejects.toThrow('rpc fail');
      expect(clearSpy).toHaveBeenCalledTimes(2);
    },
  );
});
