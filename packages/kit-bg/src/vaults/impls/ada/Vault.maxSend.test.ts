import {
  LowerTransactionAmountError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';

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
    getCardanoApi: jest.fn(async () => ({
      composeTxPlan: mockComposeTxPlan,
    })),
  },
}));

jest.mock('./sdkAda/ClientAda', () => ({
  ClientAda: jest.fn().mockImplementation(() => ({
    submitTx: mockSubmitTx,
  })),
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
const SAMPLE_TO_ADDR =
  'addr1q8fvl2rrcf3tm6y92p8j7dqduqqyv48mluj3fz96t74my2gvyqggp5jwmj4ulfaagtcda4q4sjsdc47rxpc3ycx68lfqmhc6lf';
const SAMPLE_STAKE_ADDR =
  'stake1u82v99wa542hsqq0hhamqggug3ufu2m55uxxykjtcqhex7cs2m7r4';
const VALID_HEX_XPUB = 'a'.repeat(128);
const SAMPLE_TX_HASH = '1'.repeat(64);
const SAMPLE_POLICY_ID =
  '29d222ce763455e3d7a09a665ce554f00ac89d2e99a1a83d267170c6';

function createVault(options?: {
  xpub?: string;
  utxos?: Record<string, unknown>[];
}) {
  const vault = Object.create(VaultAda.prototype) as VaultAda;
  jest.spyOn(vault, 'getAccount').mockResolvedValue({
    address: SAMPLE_ADDR,
    path: "m/1852'/1815'/0'",
    addresses: {
      '0/0': SAMPLE_ADDR,
      '2/0': SAMPLE_STAKE_ADDR,
    },
    xpub: options?.xpub !== undefined ? options.xpub : VALID_HEX_XPUB,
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

describe('VaultAda native MAX send & error/cache guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes setMax: true with amount: undefined on native ADA MAX when xpub is a 128-hex key', async () => {
    const vault = createVault();
    mockComposeTxPlan.mockResolvedValue({
      type: 'final',
      max: '19633640',
      fee: '165457',
      inputs: [
        {
          address: SAMPLE_ADDR,
          amount: [{ unit: 'lovelace', quantity: '19799097' }],
        },
      ],
      outputs: [
        {
          address: SAMPLE_TO_ADDR,
          amount: '19633640',
          assets: [],
        },
      ],
      totalSpent: '19799097',
      tx: { body: 'aa', hash: 'bb', size: 100 },
    });

    const result = await vault.buildEncodedTx({
      transfersInfo: [
        {
          from: SAMPLE_ADDR,
          to: SAMPLE_TO_ADDR,
          amount: '19.799097',
        },
      ],
      transferPayload: {
        amountToSend: '19.799097',
        isMaxSend: true,
        isNFT: false,
        originalRecipient: SAMPLE_TO_ADDR,
      },
    });

    expect(mockComposeTxPlan).toHaveBeenCalledTimes(1);
    const outputsArg = mockComposeTxPlan.mock.calls[0][4];
    expect(outputsArg).toEqual([
      {
        address: SAMPLE_TO_ADDR,
        amount: undefined,
        assets: [],
        setMax: true,
      },
    ]);
    expect(result.fee).toBe('165457');
    expect(result.totalFeeInNative).toBe('0.165457');
  });

  it('falls back without setMax when xpub is missing or not 128 hex chars', async () => {
    for (const invalidXpub of ['', 'xpub661MyMwAqRbcFtXg', 'a'.repeat(64)]) {
      jest.clearAllMocks();
      const vault = createVault({ xpub: invalidXpub });
      mockComposeTxPlan.mockResolvedValue({
        type: 'final',
        fee: '165457',
        inputs: [],
        outputs: [
          {
            address: SAMPLE_TO_ADDR,
            amount: '19633640',
            assets: [],
          },
        ],
        totalSpent: '19799097',
        tx: { body: 'aa', hash: 'bb', size: 100 },
      });

      await vault.buildEncodedTx({
        transfersInfo: [
          {
            from: SAMPLE_ADDR,
            to: SAMPLE_TO_ADDR,
            amount: '19.799097',
          },
        ],
        transferPayload: {
          amountToSend: '19.799097',
          isMaxSend: true,
          isNFT: false,
          originalRecipient: SAMPLE_TO_ADDR,
        },
      });

      const outputsArg = mockComposeTxPlan.mock.calls[0][4];
      expect(outputsArg).toEqual([
        {
          address: SAMPLE_TO_ADDR,
          amount: '19799097',
          assets: [],
        },
      ]);
    }
  });

  it('does not pass setMax: true for Cardano native token MAX sends', async () => {
    const vault = createVault();
    mockComposeTxPlan.mockResolvedValue({
      type: 'final',
      fee: '172233',
      inputs: [],
      outputs: [],
      totalSpent: '1323003',
      tx: { body: 'aa', hash: 'bb', size: 100 },
    });

    await vault.buildEncodedTx({
      transfersInfo: [
        {
          from: SAMPLE_ADDR,
          to: SAMPLE_TO_ADDR,
          amount: '573761',
          tokenInfo: {
            address: `${SAMPLE_POLICY_ID}4d494e`,
            decimals: 0,
            isNative: false,
            name: 'MIN',
            symbol: 'MIN',
          },
        },
      ],
      transferPayload: {
        amountToSend: '573761',
        isMaxSend: true,
        isNFT: false,
        originalRecipient: SAMPLE_TO_ADDR,
      },
    });

    const outputsArg = mockComposeTxPlan.mock.calls[0][4];
    expect(outputsArg).toEqual([
      {
        address: SAMPLE_TO_ADDR,
        amount: undefined,
        assets: [
          {
            quantity: '573761',
            unit: `${SAMPLE_POLICY_ID}4d494e`,
          },
        ],
      },
    ]);
  });

  it.each([
    [
      'zero max and zero recipient output',
      {
        type: 'final',
        max: '0',
        fee: '1138000',
        inputs: [
          {
            address: SAMPLE_ADDR,
            amount: [{ unit: 'lovelace', quantity: '1138000' }],
          },
        ],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '0', assets: [] }],
        totalSpent: '1138000',
        tx: { body: 'aa', hash: 'bb', size: 100 },
      },
    ],
    [
      'missing non-change recipient output',
      {
        type: 'final',
        max: '1000000',
        fee: '165457',
        inputs: [
          {
            address: SAMPLE_ADDR,
            amount: [{ unit: 'lovelace', quantity: '1165457' }],
          },
        ],
        outputs: [
          {
            address: SAMPLE_ADDR,
            amount: '1000000',
            assets: [],
            isChange: true,
          },
        ],
        totalSpent: '1165457',
        tx: { body: 'aa', hash: 'bb', size: 100 },
      },
    ],
    [
      'nonfinal plan',
      {
        type: 'nonfinal',
        max: '1000000',
        fee: '165457',
        inputs: [],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '1000000', assets: [] }],
        totalSpent: '1165457',
        tx: { body: 'aa', hash: 'bb', size: 100 },
      },
    ],
    [
      'unbalanced lovelace totals',
      {
        type: 'final',
        max: '1000000',
        fee: '165457',
        inputs: [
          {
            address: SAMPLE_ADDR,
            amount: [{ unit: 'lovelace', quantity: '1100000' }],
          },
        ],
        outputs: [{ address: SAMPLE_TO_ADDR, amount: '1000000', assets: [] }],
        totalSpent: '1165457',
        tx: { body: 'aa', hash: 'bb', size: 100 },
      },
    ],
  ])(
    'throws LowerTransactionAmountError on invalid setMax plan (%s)',
    async (_label, invalidPlan) => {
      const vault = createVault();
      mockComposeTxPlan.mockResolvedValue(invalidPlan);

      await expect(
        vault.buildEncodedTx({
          transfersInfo: [
            {
              from: SAMPLE_ADDR,
              to: SAMPLE_TO_ADDR,
              amount: '1.138',
            },
          ],
          transferPayload: {
            amountToSend: '1.138',
            isMaxSend: true,
            isNFT: false,
            originalRecipient: SAMPLE_TO_ADDR,
          },
        }),
      ).rejects.toBeInstanceOf(LowerTransactionAmountError);
    },
  );

  it.each([
    [
      'mobile RPC-stripped UTxO value too small message',
      new OneKeyLocalError('UTxO value too small'),
    ],
    [
      'mobile RPC-stripped UTxO balance insufficient message',
      new OneKeyLocalError('UTxO balance insufficient'),
    ],
    [
      'mobile diagnostics payload remoteErrorCode UTXO_BALANCE_INSUFFICIENT',
      Object.assign(new OneKeyLocalError('bridge error'), {
        payload: { remoteErrorCode: 'UTXO_BALANCE_INSUFFICIENT' },
      }),
    ],
    [
      'mobile diagnostics payload remoteErrorCode UTXO_VALUE_TOO_SMALL',
      Object.assign(new OneKeyLocalError('bridge error'), {
        payload: { remoteErrorCode: 'UTXO_VALUE_TOO_SMALL' },
      }),
    ],
  ])(
    'maps %s to LowerTransactionAmountError and preserves requestedAmount in diagnostics',
    async (_label, error) => {
      const vault = createVault();
      mockComposeTxPlan.mockRejectedValue(error);

      await expect(
        vault.buildEncodedTx({
          transfersInfo: [
            {
              from: SAMPLE_ADDR,
              to: SAMPLE_TO_ADDR,
              amount: '19.799097',
            },
          ],
          transferPayload: {
            amountToSend: '19.799097',
            isMaxSend: true,
            isNFT: false,
            originalRecipient: SAMPLE_TO_ADDR,
          },
        }),
      ).rejects.toBeInstanceOf(LowerTransactionAmountError);

      expect(mockLogAdaComposeTxPlanFailed).toHaveBeenCalledWith(
        expect.objectContaining({
          isMaxSend: true,
          isNativeTransfer: true,
          requestedAmount: '19799097',
        }),
      );
    },
  );

  it('clears the 30s UTXO memo cache after broadcastTransaction (success and failure)', async () => {
    const broadcastMock = jest.fn().mockResolvedValue('txid-1');
    const vault = new VaultAda({
      networkId: 'ada--0',
      accountId: 'hw-test--0',
      backgroundApi: {
        serviceSend: {
          broadcastTransaction: broadcastMock,
        },
      } as any,
    });
    const clearSpy = jest.spyOn(vault._collectUTXOsInfoByApi, 'clear');

    await vault.broadcastTransaction({
      networkId: 'ada--0',
      accountId: 'hw-test--0',
      accountAddress: SAMPLE_ADDR,
      signedTx: { txid: 'txid-1', rawTx: 'deadbeef' } as any,
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);

    broadcastMock.mockRejectedValueOnce(new OneKeyLocalError('rpc fail'));
    await expect(
      vault.broadcastTransaction({
        networkId: 'ada--0',
        accountId: 'hw-test--0',
        accountAddress: SAMPLE_ADDR,
        signedTx: { txid: 'txid-2', rawTx: 'deadbeef' } as any,
      }),
    ).rejects.toThrow('rpc fail');
    expect(clearSpy).toHaveBeenCalledTimes(2);
  });

  it('clears the 30s UTXO memo cache after broadcastTransactionFromCustomRpc (success and failure)', async () => {
    const vault = new VaultAda({
      networkId: 'ada--0',
      accountId: 'hw-test--0',
      backgroundApi: {} as any,
    });
    const clearSpy = jest.spyOn(vault._collectUTXOsInfoByApi, 'clear');

    mockSubmitTx.mockResolvedValueOnce(undefined);
    await vault.broadcastTransactionFromCustomRpc({
      networkId: 'ada--0',
      accountId: 'hw-test--0',
      accountAddress: SAMPLE_ADDR,
      customRpcInfo: { rpc: 'https://custom.cardano.rpc' } as any,
      signedTx: { txid: 'txid-1', rawTx: 'deadbeef' } as any,
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);

    mockSubmitTx.mockRejectedValueOnce(new OneKeyLocalError('submit fail'));
    await expect(
      vault.broadcastTransactionFromCustomRpc({
        networkId: 'ada--0',
        accountId: 'hw-test--0',
        accountAddress: SAMPLE_ADDR,
        customRpcInfo: { rpc: 'https://custom.cardano.rpc' } as any,
        signedTx: { txid: 'txid-2', rawTx: 'deadbeef' } as any,
      }),
    ).rejects.toThrow('submit fail');
    expect(clearSpy).toHaveBeenCalledTimes(2);
  });
});
