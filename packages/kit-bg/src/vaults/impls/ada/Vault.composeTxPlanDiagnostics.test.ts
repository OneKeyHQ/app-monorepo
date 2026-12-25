import {
  LowerTransactionAmountError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { stringifyFunc } from '@onekeyhq/shared/src/logger/stringifyFunc';
import {
  attachAdaRemoteErrorDiagnostics,
  extractAdaRemoteErrorDiagnostics,
  summarizeAdaUtxosForDiagnostics,
} from '@onekeyhq/shared/src/utils/adaComposeTxPlanDiagnostics';

const mockComposeTxPlan = jest.fn();
const mockLogAdaComposeTxPlanFailed = jest.fn();

jest.mock('@onekeyhq/core/src/chains/ada/sdkAda', () => ({
  decodePrivateKeyByXprv: jest.fn(),
  validBootstrapAddress: jest.fn(() => false),
  validShelleyAddress: jest.fn(() => true),
}));

jest.mock('./sdkAda', () => ({
  __esModule: true,
  default: {
    getCardanoApi: jest.fn(async () => ({
      composeTxPlan: mockComposeTxPlan,
    })),
  },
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

// Import after mocks are registered.
// eslint-disable-next-line import/first
import VaultAda from './Vault';

const SAMPLE_ADDR =
  'addr1q82v99wa542hsqq0hhamqggug3ufu2m55uxxykjtcqhex7cvyqggp5jwmj4ulfaagtcda4q4sjsdc47rxpc3ycx68lfqr9akvn';
const SAMPLE_CHANGE_ADDR =
  'addr1q8fvl2rrcf3tm6y92p8j7dqduqqyv48mluj3fz96t74my2gvyqggp5jwmj4ulfaagtcda4q4sjsdc47rxpc3ycx68lfqmhc6lf';
const SAMPLE_STAKE_ADDR =
  'stake1u82v99wa542hsqq0hhamqggug3ufu2m55uxxykjtcqhex7cs2m7r4';
const SAMPLE_XPUB =
  'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
const SAMPLE_POLICY_ID =
  '29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c6';
const SAMPLE_TX_HASH =
  '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';

function createVault(utxos: Record<string, unknown>[]) {
  const vault = Object.create(VaultAda.prototype) as VaultAda;
  jest.spyOn(vault, 'getAccount').mockResolvedValue({
    address: SAMPLE_ADDR,
    path: "m/1852'/1815'/0'",
    addresses: {
      '0/0': SAMPLE_ADDR,
      '2/0': SAMPLE_STAKE_ADDR,
    },
    xpub: SAMPLE_XPUB,
  } as any);
  jest.spyOn(vault, 'getNetwork').mockResolvedValue({
    decimals: 6,
    feeMeta: { decimals: 6 },
  } as any);
  vault._collectUTXOsInfoByApi = jest.fn().mockResolvedValue(utxos) as any;
  return vault;
}

describe('VaultAda composeTxPlan failure diagnostics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the encoded tx without logging failure when composeTxPlan succeeds', async () => {
    const vault = createVault([
      {
        tx_hash: SAMPLE_TX_HASH,
        output_index: 0,
        address: SAMPLE_ADDR,
        datum_hash: null,
        amount: [{ unit: 'lovelace', quantity: '19799097' }],
      },
    ]);
    mockComposeTxPlan.mockResolvedValue({
      fee: '165457',
      inputs: [],
      outputs: [],
      totalSpent: '19799097',
      tx: { body: 'aa', hash: 'bb', size: 100 },
    });

    const result = await vault.buildEncodedTx({
      transfersInfo: [
        {
          from: SAMPLE_ADDR,
          to: SAMPLE_CHANGE_ADDR,
          amount: '10',
        },
      ],
      transferPayload: {
        amountToSend: '10',
        isMaxSend: false,
        isNFT: false,
        originalRecipient: SAMPLE_CHANGE_ADDR,
      },
    });

    expect(result.fee).toBe('165457');
    expect(result.totalFeeInNative).toBe('0.165457');
    expect(mockLogAdaComposeTxPlanFailed).not.toHaveBeenCalled();
  });

  it.each([
    { code: 'UTXO_VALUE_TOO_SMALL', message: 'UTxO value too small' },
    { code: 'UTXO_BALANCE_INSUFFICIENT', message: 'UTxO balance insufficient' },
    { message: 'UTXO_VALUE_TOO_SMALL' },
    { message: 'UTXO_BALANCE_INSUFFICIENT' },
  ])(
    'preserves LowerTransactionAmountError mapping for %j',
    async (businessError) => {
      const vault = createVault([
        {
          tx_hash: SAMPLE_TX_HASH,
          output_index: 0,
          address: SAMPLE_ADDR,
          datum_hash: null,
          amount: [{ unit: 'lovelace', quantity: '1000000' }],
        },
      ]);
      mockComposeTxPlan.mockRejectedValue(businessError);

      await expect(
        vault.buildEncodedTx({
          transfersInfo: [
            {
              from: SAMPLE_ADDR,
              to: SAMPLE_CHANGE_ADDR,
              amount: '10',
            },
          ],
          transferPayload: {
            amountToSend: '10',
            isMaxSend: true,
            isNFT: false,
            originalRecipient: SAMPLE_CHANGE_ADDR,
          },
        }),
      ).rejects.toBeInstanceOf(LowerTransactionAmountError);

      expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledTimes(1);
    },
  );

  it('logs sanitized diagnostics and preserves WKWebView remoteStack on abort errors', async () => {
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
    const vault = createVault(utxos);

    const webViewError = new Error('abort');
    webViewError.stack = [
      `Error: abort ${SAMPLE_ADDR}`,
      `wasm2js_trap@http://127.0.0.1/web-embed/main.js:1:100`,
      `$1234@http://127.0.0.1/web-embed/main.js:1:200 ${SAMPLE_TX_HASH}`,
      `$5678@http://127.0.0.1/web-embed/main.js:1:300 ${SAMPLE_XPUB}`,
      `$9012@http://127.0.0.1/web-embed/main.js:1:400 ${SAMPLE_POLICY_ID}`,
      `composeTxPlan@http://127.0.0.1/web-embed/main.js:1:500`,
    ].join('\n');
    attachAdaRemoteErrorDiagnostics(webViewError);

    // Simulate the mobile dual-thread background rehydration boundary.
    const bgError = new Error(webViewError.message) as Error & {
      payload?: unknown;
    };
    bgError.name = 'OneKeyLocalError';
    bgError.payload = extractAdaRemoteErrorDiagnostics(webViewError);
    mockComposeTxPlan.mockRejectedValue(bgError);

    await expect(
      vault.buildEncodedTx({
        transfersInfo: [
          {
            from: SAMPLE_ADDR,
            to: SAMPLE_CHANGE_ADDR,
            amount: '19.799097',
          },
        ],
        transferPayload: {
          amountToSend: '19.799097',
          isMaxSend: true,
          isNFT: false,
          originalRecipient: SAMPLE_CHANGE_ADDR,
        },
      }),
    ).rejects.toBe(bgError);

    expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledTimes(1);
    const logged = mockLogAdaComposeTxPlanFailed.mock.calls[0][0];

    expect(logged).toMatchObject({
      isMaxSend: true,
      isNativeTransfer: true,
      requestedAmount: '19799097',
      utxoCount: 12,
      minUtxoLovelace: '1000000',
      maxUtxoLovelace: '2100000',
      totalAssetKinds: 1,
      datumHashUtxoCount: 0,
      errorName: 'Error',
      errorMessage: 'abort',
    });
    expect(typeof logged.elapsedMs).toBe('number');
    expect(logged.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(logged.utxoShapes).toHaveLength(10);
    expect(logged.remoteStack).toContain('wasm2js_trap');
    expect(logged.remoteStack).toContain('$1234');
    expect(logged.localStack).toBeTruthy();

    // Ensure production stringifyFunc keeps both plain-string stacks intact
    // under the 3000-char limit and leaks no sensitive identifiers.
    const serialized = stringifyFunc(logged);
    expect(serialized.length).toBeLessThan(3000);
    expect(serialized).toContain('wasm2js_trap');
    expect(serialized).toContain('$1234');
    expect(serialized).toContain('localStack');
    expect(serialized).not.toContain(SAMPLE_ADDR);
    expect(serialized).not.toContain(SAMPLE_CHANGE_ADDR);
    expect(serialized).not.toContain(SAMPLE_STAKE_ADDR);
    expect(serialized).not.toContain(SAMPLE_TX_HASH);
    expect(serialized).not.toContain(SAMPLE_XPUB);
    expect(serialized).not.toContain(SAMPLE_POLICY_ID);
  });

  it('counts datum_hash UTXOs and asset kinds without exposing hashes or units', () => {
    const summary = summarizeAdaUtxosForDiagnostics([
      {
        amount: [
          { unit: 'lovelace', quantity: '2000000' },
          { unit: `${SAMPLE_POLICY_ID}4d494e`, quantity: '10' },
        ],
        datum_hash: 'deadbeef',
        output_index: 0,
      },
      {
        amount: [{ unit: 'lovelace', quantity: '3500000' }],
        datum_hash: null,
        output_index: 1,
      },
    ]);

    expect(summary).toEqual({
      utxoCount: 2,
      totalLovelace: '5500000',
      minUtxoLovelace: '2000000',
      maxUtxoLovelace: '3500000',
      totalAssetKinds: 1,
      datumHashUtxoCount: 1,
      utxoShapes: [
        {
          lovelace: '2000000',
          assetCount: 1,
          hasDatumHash: true,
          outputIndexType: 'number',
        },
        {
          lovelace: '3500000',
          assetCount: 0,
          hasDatumHash: false,
          outputIndexType: 'number',
        },
      ],
    });
  });

  it('does not mask the original error if local logging throws', async () => {
    const vault = createVault([
      {
        tx_hash: SAMPLE_TX_HASH,
        output_index: 0,
        address: SAMPLE_ADDR,
        datum_hash: null,
        amount: [{ unit: 'lovelace', quantity: '5000000' }],
      },
    ]);
    const originalError = new Error('abort');
    mockComposeTxPlan.mockRejectedValue(originalError);
    mockLogAdaComposeTxPlanFailed.mockImplementationOnce(() => {
      throw new OneKeyLocalError('logger failure');
    });

    await expect(
      vault.buildEncodedTx({
        transfersInfo: [
          {
            from: SAMPLE_ADDR,
            to: SAMPLE_CHANGE_ADDR,
            amount: '5',
          },
        ],
      }),
    ).rejects.toBe(originalError);
  });
});
