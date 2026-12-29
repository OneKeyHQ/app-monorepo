import { Transaction } from '@mysten/sui/transactions';
import { SUI_TYPE_ARG, normalizeSuiAddress, toBase64 } from '@mysten/sui/utils';

import type { IEncodedTxSui } from '@onekeyhq/core/src/chains/sui/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  calculateFeeForSend,
  calculateSignerRequiredNativeBalance,
} from '@onekeyhq/shared/src/utils/feeUtils';

import { KeyringHardware } from '../vaults/impls/sui/KeyringHardware';
import { prepareSuiSignOnly } from '../vaults/impls/sui/sdkSui/utils';
import Vault from '../vaults/impls/sui/Vault';

import ProviderApiSui from './ProviderApiSui';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  providerApiMethod: () => () => undefined,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { discovery: { dapp: { dappRequest: jest.fn() } } },
}));
jest.mock('./backgroundProviders', () => ({ providerApiLoaders: {} }));
jest.mock('../vaults/factory', () => ({ vaultFactory: {} }));
jest.mock('../vaults/base/VaultBase', () => ({ VaultBase: jest.fn() }));
jest.mock('../vaults/base/KeyringHardwareBase', () => ({
  KeyringHardwareBase: jest.fn(),
}));
jest.mock('../vaults/impls/sui/KeyringExternal', () => ({}));
jest.mock('../vaults/impls/sui/KeyringHd', () => ({}));
jest.mock('../vaults/impls/sui/KeyringImported', () => ({}));
jest.mock('../vaults/impls/sui/KeyringWatching', () => ({}));
jest.mock('@onekeyhq/core/src/instance/coreChainApi', () => ({}));

const member = normalizeSuiAddress('0x1');
const sender = normalizeSuiAddress('0x2');
const recipient = normalizeSuiAddress('0x3');
const path = "m/44'/784'/0'/0'/0'";
const pub = '11'.repeat(32);
const account = {
  address: member,
  pub,
  path,
  addressDetail: { normalizedAddress: member },
};
const request = { origin: 'https://proposal.example' };
const accountInfo = {
  networkId: 'sui--mainnet',
  accountId: 'hw-fixture',
  address: member,
};

function proposal(owner = sender) {
  const tx = new Transaction();
  tx.setSender(sender);
  tx.setGasOwner(owner);
  tx.setGasPrice(1000);
  tx.setGasBudget(12_345_678);
  tx.setGasPayment([]);
  tx.setExpiration({
    ValidDuring: {
      minEpoch: '40',
      maxEpoch: '41',
      minTimestamp: null,
      maxTimestamp: null,
      nonce: 7,
      chain: '1'.repeat(32),
    },
  });
  const coin = tx.moveCall({
    target: '0x2::coin::redeem_funds',
    typeArguments: [SUI_TYPE_ARG],
    arguments: [tx.withdrawal({ amount: '123000000' })],
  });
  tx.transferObjects([coin], recipient);
  return tx;
}

function harness(balanceCheck?: { balance: string; nativeTransfer: string }) {
  const dryRun = jest.fn().mockResolvedValue({
    $kind: 'Transaction',
    gasPaymentMocked: false,
    Transaction: {
      status: { success: true },
      balanceChanges: [
        {
          address: sender,
          coinType: SUI_TYPE_ARG,
          amount: '-123000000',
        },
        {
          address: recipient,
          coinType: SUI_TYPE_ARG,
          amount: '123000000',
        },
      ],
    },
  });
  const getToken = jest.fn(async () => ({ decimals: 9, symbol: 'SUI' }));
  const estimateFeeByApi = jest.fn();
  const buildAction = jest
    .fn<Promise<object>, Parameters<Vault['buildTxTransferAssetAction']>>()
    .mockResolvedValue({});
  const vault: Vault = Object.assign(Object.create(Vault.prototype), {
    getAccount: async () => account,
    getNetwork: async () => ({ symbol: 'SUI', decimals: 9 }),
    getClient: async () => ({
      simulateTransaction: dryRun,
      core: { simulateTransaction: dryRun },
    }),
    backgroundApi: {
      serviceCustomRpc: { getCustomRpcForNetwork: async () => undefined },
      serviceToken: { getToken },
    },
    estimateFeeByApi,
    buildTxTransferAssetAction: buildAction,
  });
  const device = jest.fn().mockResolvedValue({
    success: true,
    payload: { signature: 'ab'.repeat(64) },
  });
  const keyring: KeyringHardware = Object.assign(
    Object.create(KeyringHardware.prototype),
    {
      vault,
      getHardwareSDKInstance: async () => ({ suiSignTransaction: device }),
    },
  );
  const confirm = jest.fn(
    async ({
      encodedTx,
      signOnly,
    }: {
      encodedTx: IEncodedTxSui;
      signOnly?: boolean;
    }) => {
      expect(signOnly).toBe(true);
      const unsignedTx = await vault.buildUnsignedTx({ encodedTx });
      const result = await vault.estimateFee({
        ...accountInfo,
        accountAddress: member,
        encodedTx,
      });
      const {
        feeBudget,
        feeSymbol,
        feeDecimals,
        nativeSymbol,
        nativeDecimals,
      } = result.data.data;
      const common = { feeSymbol, feeDecimals, nativeSymbol, nativeDecimals };
      expect(feeBudget?.[0]?.proposalBudgetPayer).toBe(
        Transaction.from(encodedTx.rawTx).getData().gasData.owner === member
          ? 'signer'
          : 'other',
      );
      expect(
        calculateFeeForSend({
          feeInfo: { common, feeBudget: feeBudget?.[0] },
          nativeTokenPrice: 1,
        }).totalNativeForDisplay,
      ).toBe('0.012345678');
      if (balanceCheck) {
        const required = calculateSignerRequiredNativeBalance({
          suiProposal: feeBudget?.[0],
          totalFee: '0.012345678',
          transfer: balanceCheck.nativeTransfer,
          extraFee: 0,
        });
        if (required.gt(balanceCheck.balance))
          throw new OneKeyLocalError('Insufficient native balance');
      }
      await vault.buildDecodedTx({ unsignedTx });
      const updated = await vault.updateUnsignedTx({
        unsignedTx,
        feeInfo: { common, feeBudget: { budget: '1', gasPrice: '1' } },
      });
      expect(updated).toEqual(unsignedTx);
      return keyring.signTransaction({
        unsignedTx: updated,
        deviceParams: { dbDevice: { connectId: 'mock', deviceId: 'fixture' } },
      } as Parameters<typeof keyring.signTransaction>[0]);
    },
  );
  const provider = new ProviderApiSui({
    backgroundApi: {
      serviceDApp: {
        openSignAndSendTransactionModal: confirm,
        dAppGetConnectedAccountsInfo: async () => [{ account, accountInfo }],
      },
    },
  });
  const params = (transaction: string) => ({
    transaction,
    chain: 'sui:mainnet' as const,
    account: {
      address: member,
      publicKey: new Uint8Array(32),
      chains: [] as const,
      features: [] as const,
    },
  });
  return {
    provider,
    params,
    vault,
    confirm,
    dryRun,
    device,
    estimateFeeByApi,
    buildAction,
    getToken,
  };
}

it.each(['json', 'bcs'])(
  'confirms the original %s FundsWithdrawal proposal',
  async (format) => {
    const h = harness();
    const tx = proposal(format === 'json' ? sender : member);
    const bytes = await tx.build();
    const input = format === 'json' ? await tx.toJSON() : toBase64(bytes);
    const signed = await h.provider.signTransaction(request, h.params(input));
    expect(signed.bytes).toBe(toBase64(bytes));
    expect(h.dryRun).toHaveBeenCalledWith({
      transaction: bytes,
      doGasSelection: false,
    });
    expect(h.estimateFeeByApi).not.toHaveBeenCalled();
    expect(h.buildAction).toHaveBeenCalledWith(
      expect.objectContaining({
        from: sender,
        to: recipient,
        directionAccountAddress: sender,
        transfers: [
          expect.objectContaining({ amount: '0.123', to: recipient }),
        ],
      }),
    );
    expect(h.device).toHaveBeenCalledTimes(1);
    expect(h.device).toHaveBeenCalledWith('mock', 'fixture', {
      path,
      rawTx: `0x000000${Buffer.from(bytes).toString('hex')}`,
    });
    expect(
      Buffer.from(signed.signature, 'base64').subarray(-32).toString('hex'),
    ).toBe(pub);
  },
);

// Canonical bytes produced independently with @mysten/sui 2.28.0.
const validityProposalBcs =
  'AAACAgDA1FQHAAAAAAAHAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIDc3VpA1NVSQAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIEY29pbgxyZWRlZW1fZnVuZHMBBwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACA3N1aQNTVUkAAQEAAAEBAgAAAQEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALoAwAAAAAAAE5hvAAAAAAAAwEoAAAAAAAAAAEpAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwAAAAEoAAAAAAAAAAMCAAAABAAAAEMAAAA=';

it.each(['json', 'bcs'])(
  'preserves the original %s Validity proposal and its allowed proposers',
  async (format) => {
    const h = harness();
    const data = JSON.parse(await proposal().toJSON()) as {
      digest?: string;
      expiration: { ValidDuring: Record<string, unknown> };
    };
    // A dApp may supply a fully resolved v2 JSON transaction without a digest.
    delete data.digest;
    const json = JSON.stringify({
      ...data,
      expiration: {
        Validity: {
          ...data.expiration.ValidDuring,
          allowedProposers: { epoch: '40', proposers: [2, 4, 67] },
        },
      },
    });
    const input = format === 'json' ? json : validityProposalBcs;
    const signed = await h.provider.signTransaction(request, h.params(input));
    const bytes = Buffer.from(validityProposalBcs, 'base64');
    expect(h.dryRun).toHaveBeenCalledWith({
      transaction: new Uint8Array(bytes),
      doGasSelection: false,
    });
    expect(h.estimateFeeByApi).not.toHaveBeenCalled();
    expect(h.device).toHaveBeenCalledTimes(1);
    expect(h.device).toHaveBeenCalledWith('mock', 'fixture', {
      path,
      rawTx: `0x000000${bytes.toString('hex')}`,
    });
    expect(signed.bytes).toBe(validityProposalBcs);
  },
);

it('propagates simulation failure and cancellation before device signing', async () => {
  const h = harness();
  const input = h.params(await proposal().toJSON());
  h.dryRun.mockResolvedValueOnce({
    $kind: 'FailedTransaction',
    FailedTransaction: {
      status: { success: false, error: { message: 'expired' } },
    },
  });
  await expect(h.provider.signTransaction(request, input)).rejects.toThrow(
    'expired',
  );
  h.dryRun.mockResolvedValueOnce({
    $kind: 'Transaction',
    gasPaymentMocked: true,
  });
  await expect(h.provider.signTransaction(request, input)).rejects.toThrow(
    'mocked gas payment',
  );
  h.confirm.mockRejectedValueOnce(new Error('cancelled'));
  await expect(h.provider.signTransaction(request, input)).rejects.toThrow(
    'cancelled',
  );
  await expect(
    h.provider.signTransaction(request, {
      ...input,
      account: { ...input.account, address: sender },
    }),
  ).rejects.toMatchObject({ code: 4100 });
  expect(h.device).not.toHaveBeenCalled();
  expect(h.estimateFeeByApi).not.toHaveBeenCalled();
});

function sponsoredObjectTransfer() {
  const tx = new Transaction();
  tx.setSender(member);
  tx.setGasOwner(sender);
  tx.setGasPrice(1000);
  tx.setGasBudget(12_345_678);
  tx.setGasPayment([{ objectId: '0x4', version: '1', digest: '1'.repeat(32) }]);
  tx.transferObjects(
    [
      tx.objectRef({
        objectId: '0x5',
        version: '1',
        digest: '1'.repeat(32),
      }),
    ],
    recipient,
  );
  return tx;
}

it.each(['0', '1'])(
  'signs an object transfer with sponsored gas and a sender balance of %s SUI',
  async (balance) => {
    const h = harness({ balance, nativeTransfer: '0' });
    const tx = sponsoredObjectTransfer();
    const bytes = await tx.build();
    h.dryRun.mockResolvedValue({
      $kind: 'Transaction',
      gasPaymentMocked: false,
      Transaction: { status: { success: true }, balanceChanges: [] },
    });
    const signed = await h.provider.signTransaction(
      request,
      h.params(await tx.toJSON()),
    );
    expect(h.estimateFeeByApi).not.toHaveBeenCalled();
    expect(h.dryRun).toHaveBeenCalledWith({
      transaction: bytes,
      doGasSelection: false,
    });
    expect(signed.bytes).toBe(toBase64(bytes));
    expect(h.device).toHaveBeenCalledWith('mock', 'fixture', {
      path,
      rawTx: `0x000000${Buffer.from(bytes).toString('hex')}`,
    });
  },
);

it('still requires the sponsored sender to cover the native principal', async () => {
  const h = harness({ balance: '0', nativeTransfer: '0.123' });
  const tx = proposal(sender);
  tx.setSender(member);
  await expect(
    h.provider.signTransaction(request, h.params(await tx.toJSON())),
  ).rejects.toThrow('Insufficient native balance');
  expect(h.device).not.toHaveBeenCalled();
});

it('checks a self-funded sender against the gas cost on the normal fee path', async () => {
  const tx = sponsoredObjectTransfer();
  tx.setGasOwner(member);
  expect(
    (await prepareSuiSignOnly(await tx.toJSON(), member)).fixedProposal,
  ).toBeUndefined();
  expect(
    calculateSignerRequiredNativeBalance({
      totalFee: '0.012345678',
      transfer: 0,
      extraFee: 0,
    }).gt(0),
  ).toBe(true);
});

it('preserves regular estimation for the same sender and unresolved gas', async () => {
  const h = harness();
  const incomplete = new Transaction();
  incomplete.setSender(sender);
  const input = await proposal().toJSON();
  for (const encodedTx of [
    await prepareSuiSignOnly(input, '0x2'),
    await prepareSuiSignOnly(await incomplete.toJSON(), member),
    await prepareSuiSignOnly('invalid', member),
  ]) {
    expect(encodedTx.fixedProposal).toBeUndefined();
    await h.vault.estimateFee({
      ...accountInfo,
      accountAddress: member,
      encodedTx,
    });
  }
  expect(h.estimateFeeByApi).toHaveBeenCalledTimes(3);
  const execute = { ...h.params(input), fixedProposal: true };
  h.confirm.mockRejectedValueOnce(new Error('stop at review'));
  await expect(
    h.provider.signAndExecuteTransaction(request, execute),
  ).rejects.toThrow('stop at review');
  expect(h.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ encodedTx: { rawTx: input, sender: member } }),
  );
});

it('rejects trailing BCS data and leaves missing gas payment unresolved', async () => {
  const tx = proposal();
  const bytes = await tx.build();
  await expect(
    prepareSuiSignOnly(toBase64(Uint8Array.from([...bytes, 0])), member),
  ).rejects.toThrow('Invalid Sui transaction bytes');
  const json = tx.getData();
  json.gasData.payment = null;
  await expect(
    prepareSuiSignOnly(JSON.stringify(json), member),
  ).resolves.toEqual({
    rawTx: JSON.stringify(json),
    sender: member,
  });
});

it('preserves fixed multisig JSON proposals when gasData.owner is implicitly null', async () => {
  const h = harness({ balance: '0', nativeTransfer: '0' });
  const tx = new Transaction();
  tx.setSender(sender);
  tx.setGasPrice(1000);
  tx.setGasBudget(12_345_678);
  tx.setGasPayment([{ objectId: '0x4', version: '1', digest: '1'.repeat(32) }]);
  tx.transferObjects([tx.gas], recipient);
  const rawJson = await tx.toJSON();
  const parsedData = Transaction.from(rawJson).getData();
  expect(parsedData.gasData.owner).toBeNull();
  const bytes = await tx.build();

  const encoded = await prepareSuiSignOnly(rawJson, member);
  expect(encoded.fixedProposal).toBe(true);

  const signed = await h.provider.signTransaction(request, h.params(rawJson));
  expect(h.estimateFeeByApi).not.toHaveBeenCalled();
  expect(h.dryRun).toHaveBeenCalledWith({
    transaction: bytes,
    doGasSelection: false,
  });
  expect(signed.bytes).toBe(toBase64(bytes));
  expect(h.device).toHaveBeenCalledWith('mock', 'fixture', {
    path,
    rawTx: `0x000000${Buffer.from(bytes).toString('hex')}`,
  });
});

it('attributes fixedProposal ContractInteraction action.from to the proposal sender', async () => {
  const h = harness();
  const tx = new Transaction();
  tx.setSender(sender);
  tx.setGasPrice(1000);
  tx.setGasBudget(12_345_678);
  tx.setGasPayment([{ objectId: '0x4', version: '1', digest: '1'.repeat(32) }]);
  tx.moveCall({
    target: '0x999::dex::swap',
    arguments: [],
  });
  const encodedTx = await prepareSuiSignOnly(await tx.toJSON(), member);
  expect(encodedTx.fixedProposal).toBe(true);

  const decoded = await h.vault.buildDecodedTx({
    unsignedTx: { encodedTx },
  });
  expect(decoded.actions[0]).toMatchObject({
    type: 'FUNCTION_CALL',
    functionCall: {
      from: sender,
      to: normalizeSuiAddress('0x999'),
      functionName: 'dex::swap',
    },
  });
});

it.each([
  ['indexed split output', sender, sender, false, true, '0.0001'],
  ['whole split result', sender, sender, false, true, '0.0001'],
  ['other recipient', recipient, sender, false, true, undefined],
  ['sponsored gas', sender, recipient, false, true, undefined],
  ['extra command', sender, sender, true, true, undefined],
  ['failed simulation', sender, sender, false, false, undefined],
] as const)(
  'decodes the display amount for %s',
  async (scenario, to, gasOwner, extraCommand, success, expected) => {
    const h = harness();
    h.getToken.mockResolvedValue({ decimals: 6, symbol: 'USDT' });
    const tx = new Transaction();
    tx.setSender(sender);
    tx.setGasOwner(gasOwner);
    tx.setGasPrice(100);
    tx.setGasBudget(1_188_000);
    tx.setGasPayment([
      { objectId: '0x4', version: '1', digest: '1'.repeat(32) },
    ]);
    const split = tx.splitCoins(tx.gas, [tx.pure.u64(100_000)]);
    tx.transferObjects(
      [scenario === 'whole split result' ? split : split[0]],
      to,
    );
    if (extraCommand) {
      tx.transferObjects([tx.gas], to);
    }
    const encodedTx = await prepareSuiSignOnly(
      toBase64(await tx.build()),
      member,
    );
    h.dryRun.mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        status: { success },
        balanceChanges: [
          { address: sender, coinType: SUI_TYPE_ARG, amount: '-1088099' },
        ],
      },
    });
    await h.vault.buildDecodedTx({ unsignedTx: { encodedTx } });
    const transfer = h.buildAction.mock.calls[0][0].transfers[0];
    expect(transfer.amount).toBe('0');
    expect(transfer.selfTransferDisplayAmount).toBe(expected);
    if (expected !== undefined) {
      expect(transfer).toMatchObject({
        symbol: 'SUI',
        name: 'SUI',
        tokenIdOnNetwork: SUI_TYPE_ARG,
        isNative: true,
      });
      expect(h.getToken).not.toHaveBeenCalled();
    }
  },
);

it.each(['1000', '123000000', '130000000'])(
  'shows the signed principal when the recipient also pays %s MIST in gas',
  async (gas) => {
    const h = harness();
    const tx = proposal(recipient);
    tx.setGasBudget(200_000_000);
    const bytes = await tx.build();
    const netCredit = 123_000_000n - BigInt(gas);
    h.dryRun.mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        status: { success: true },
        balanceChanges: [
          { address: sender, coinType: SUI_TYPE_ARG, amount: '-123000000' },
          ...(netCredit === 0n
            ? []
            : [
                {
                  address: recipient,
                  coinType: SUI_TYPE_ARG,
                  amount: String(netCredit),
                },
              ]),
        ],
        effects: {
          gasUsed: {
            computationCost: gas,
            storageCost: '0',
            storageRebate: '0',
          },
        },
        objectTypes: {},
      },
    });
    const encodedTx = await prepareSuiSignOnly(toBase64(bytes), member);
    h.buildAction.mockResolvedValue({ type: 'ASSET_TRANSFER' });
    const decoded = await h.vault.buildDecodedTx({ unsignedTx: { encodedTx } });
    expect(h.dryRun).toHaveBeenCalledWith({
      transaction: bytes,
      doGasSelection: false,
      include: { balanceChanges: true, effects: true, objectTypes: true },
    });
    expect(h.buildAction).toHaveBeenCalledWith(
      expect.objectContaining({
        transfers: [
          expect.objectContaining({
            from: sender,
            to: recipient,
            amount: '0.123',
            isNative: true,
            symbol: 'SUI',
          }),
        ],
      }),
    );
    expect(decoded.actions[0].type).toBe('ASSET_TRANSFER');
  },
);

it.each([
  ['0x9::art::Painting', 'UNKNOWN'],
  [undefined, 'UNKNOWN'],
  ['0x2::coin::Coin<0x2::sui::SUI>', 'ASSET_TRANSFER'],
])(
  'uses a limited local preview for a mixed proposal unless the direct object is a coin (%s)',
  async (objectType, expectedAction) => {
    const h = harness();
    const tx = proposal();
    const objectId = normalizeSuiAddress('0xab');
    tx.transferObjects(
      [tx.objectRef({ objectId, version: '1', digest: '1'.repeat(32) })],
      recipient,
    );
    h.buildAction.mockResolvedValue({
      type: 'ASSET_TRANSFER',
      assetTransfer: { nativeAmount: '0.123' },
    });
    h.dryRun.mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        status: { success: true },
        balanceChanges: [
          { address: sender, coinType: SUI_TYPE_ARG, amount: '-123001000' },
          { address: recipient, coinType: SUI_TYPE_ARG, amount: '123000000' },
        ],
        objectTypes: objectType ? { [objectId]: objectType } : {},
      },
    });
    const encodedTx = await prepareSuiSignOnly(
      toBase64(await tx.build()),
      member,
    );
    const decoded = await h.vault.buildDecodedTx({ unsignedTx: { encodedTx } });
    expect(decoded.actions[0].type).toBe(expectedAction);
    expect(Boolean(decoded.showRawTxOnConfirm)).toBe(
      expectedAction === 'UNKNOWN',
    );
    if (expectedAction === 'UNKNOWN') {
      expect(decoded.nativeAmount).toBe('0.123');
      expect(decoded.isLocalParsed).toBeUndefined();
    }
  },
);
