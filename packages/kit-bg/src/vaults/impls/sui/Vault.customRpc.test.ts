import { Transaction, coinWithBalance } from '@mysten/sui/transactions';
import { SUI_TYPE_ARG, normalizeSuiAddress, toBase64 } from '@mysten/sui/utils';

import { MigrationInterrupted } from '../../../services/ServiceKeylessMigration/migrationSendGuard';

import Vault from './Vault';

import type { IOneKeySuiClient } from './sdkSui/ClientSui';
import type { SuiGrpcClient } from '@mysten/sui/grpc';

function createVault() {
  const vault = Object.create(Vault.prototype) as Vault;
  vault.networkId = 'sui--mainnet';
  vault.accountId = 'acc-1';
  jest.spyOn(vault, 'getNetwork').mockResolvedValue({
    decimals: 9,
    symbol: 'SUI',
  } as Awaited<ReturnType<Vault['getNetwork']>>);
  jest.spyOn(vault, 'getNetworkChainId').mockResolvedValue('mainnet');
  jest
    .spyOn(vault, 'getAccountAddress')
    .mockResolvedValue(normalizeSuiAddress('0x1'));
  jest.spyOn(vault, 'getAccount').mockResolvedValue({
    address: normalizeSuiAddress('0x1'),
  } as Awaited<ReturnType<Vault['getAccount']>>);
  return vault;
}

const rpcUrl = 'https://rpc.example.com';
const senderAddress = normalizeSuiAddress('0x1');
const signedBytes = Uint8Array.of(1, 2, 3, 4, 5);
const broadcastRequest = {
  accountId: 'acc-1',
  networkId: 'sui--mainnet',
  accountAddress: senderAddress,
  signedTx: {
    txid: '',
    rawTx: toBase64(signedBytes),
    signature: 'mock-signature',
    publicKey: '0x1234',
    encodedTx: { rawTx: '{}', sender: senderAddress },
  },
  customRpcInfo: {
    rpc: rpcUrl,
    enabled: true,
    networkId: 'sui--mainnet',
    updatedAt: 0,
    isCustomNetwork: false,
  },
};

function mockServiceInfo(
  vault: Vault,
  info: { chain?: string; chainId?: string; checkpointHeight: bigint },
) {
  const getServiceInfo = jest.fn().mockResolvedValue({ response: info });
  jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue({
    ledgerService: { getServiceInfo },
  } as unknown as SuiGrpcClient);
  return getServiceInfo;
}

it('preserves a migration interruption during Sui broadcast preparation', async () => {
  const vault = createVault();
  const interruption = new MigrationInterrupted();
  Object.assign(vault, {
    backgroundApi: {
      serviceSend: {
        broadcastTransaction: jest.fn().mockRejectedValue(interruption),
      },
    },
  });
  await expect(vault.broadcastTransaction(broadcastRequest)).rejects.toBe(
    interruption,
  );
});

describe('Sui Vault custom RPC (gRPC)', () => {
  it('measures custom RPC status using gRPC ledgerService.getServiceInfo', async () => {
    const vault = createVault();
    const getServiceInfo = mockServiceInfo(vault, {
      checkpointHeight: 349_662_205n,
    });
    const status = await vault.getCustomRpcEndpointStatus({ rpcUrl });
    expect(getServiceInfo).toHaveBeenCalledTimes(1);
    expect(status.bestBlockNumber).toBe(349_662_205);
    expect(status.responseTime).toBeGreaterThanOrEqual(0);
  });

  it.each(['Transaction', 'FailedTransaction'] as const)(
    'broadcasts once and returns the digest for %s',
    async (kind) => {
      const vault = createVault();
      const digest = 'custom-rpc-digest';
      const status =
        kind === 'Transaction'
          ? { success: true, error: null }
          : { success: false, error: { message: 'MoveAbort' } };
      const executeTransaction = jest
        .fn()
        .mockResolvedValue({ $kind: kind, [kind]: { digest, status } });
      jest
        .spyOn(vault, 'getCustomRpcClient')
        .mockResolvedValue({ executeTransaction } as unknown as SuiGrpcClient);
      const result =
        await vault.broadcastTransactionFromCustomRpc(broadcastRequest);
      expect(result.txid).toBe(digest);
      expect(executeTransaction).toHaveBeenCalledTimes(1);
      expect(executeTransaction).toHaveBeenCalledWith({
        transaction: signedBytes,
        signatures: ['mock-signature'],
        include: { effects: true },
      });
    },
  );

  it('surfaces insufficient gas errors when custom RPC rejects execution without a digest', async () => {
    const vault = createVault();
    const executeTransaction = jest
      .fn()
      .mockRejectedValue(new Error('Insufficient gas: balance too low'));
    jest
      .spyOn(vault, 'getCustomRpcClient')
      .mockResolvedValue({ executeTransaction } as unknown as SuiGrpcClient);
    await expect(
      vault.broadcastTransactionFromCustomRpc(broadcastRequest),
    ).rejects.toThrow('msg__broadcast_tx_Insufficient_fee');
    expect(executeTransaction).toHaveBeenCalledTimes(1);
  });

  it('delegates regular estimateFee to estimateFeeByApi (custom RPC only handles status & broadcast)', async () => {
    const vault = createVault();
    const apiResponse = {
      data: {
        data: {
          isEIP1559: false,
          feeDecimals: 9,
          nativeDecimals: 9,
          feeSymbol: 'SUI',
          nativeSymbol: 'SUI',
          feeBudget: [{ budget: '1000000', gasPrice: '1000' }],
        },
      },
    } as Awaited<ReturnType<Vault['estimateFeeByApi']>>;
    const estimateFeeByApi = jest
      .spyOn(vault, 'estimateFeeByApi')
      .mockResolvedValue(apiResponse);
    const getClient = jest.spyOn(vault, 'getClient');
    const getCustomRpcClient = jest.spyOn(vault, 'getCustomRpcClient');

    const result = await vault.estimateFee({
      networkId: 'sui--mainnet',
      accountId: 'acc-1',
      accountAddress: `0x${'1'.repeat(64)}`,
      encodedTx: {
        rawTx: '{}',
        sender: `0x${'1'.repeat(64)}`,
      },
    });

    expect(result).toBe(apiResponse);
    expect(estimateFeeByApi).toHaveBeenCalledTimes(1);
    expect(getClient).not.toHaveBeenCalled();
    expect(getCustomRpcClient).not.toHaveBeenCalled();
  });

  it.each([
    ['mismatched chain name', 'mainnet', { chain: 'testnet' }, false],
    ['missing chain identity', 'mainnet', {}, false],
    [
      'testnet genesis',
      'mainnet',
      { chainId: '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD' },
      false,
    ],
    [
      'mainnet genesis',
      'mainnet',
      { chainId: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S' },
      true,
    ],
    [
      'unknown devnet name',
      'devnet',
      {
        chain: 'unknown',
        chainId: '2BhtWzQZYPHGDqmkFFW6s1emDnM9CPnhJpGV5Kfci9bt',
      },
      true,
    ],
  ] as const)('validates %s on %s', async (_, chain, info, valid) => {
    const vault = createVault();
    jest.spyOn(vault, 'getNetworkChainId').mockResolvedValue(chain);
    mockServiceInfo(vault, { ...info, checkpointHeight: 123n });
    const status = vault.getCustomRpcEndpointStatus({
      rpcUrl,
      validateChainId: true,
    });
    if (valid)
      await expect(status).resolves.toMatchObject({ bestBlockNumber: 123 });
    else await expect(status).rejects.toThrow('Invalid chainId');
  });

  it('uses the testnet flag for an unrecognized network chain ID', async () => {
    const vault = createVault();
    jest.spyOn(vault, 'getNetworkChainId').mockResolvedValueOnce('custom-test');
    jest.spyOn(vault, 'getNetwork').mockResolvedValueOnce({
      decimals: 9,
      symbol: 'SUI',
      isTestnet: true,
    } as Awaited<ReturnType<Vault['getNetwork']>>);
    await expect(vault.getSuiClientNetwork()).resolves.toBe('testnet');
  });

  it('serializes SIP-58 FundsWithdrawal transactions as v2 JSON in buildOkxSwapEncodedTx and buildInternalDappEncodedTx', async () => {
    const vault = createVault();
    jest
      .spyOn(vault, 'getClient')
      .mockResolvedValue({} as unknown as IOneKeySuiClient);
    const sender = normalizeSuiAddress('0x1');
    const recipient = normalizeSuiAddress('0x2');
    const tx = new Transaction();
    tx.setSender(sender);
    const withdrawal = tx.withdrawal({ amount: 1000, type: SUI_TYPE_ARG });
    const bal = tx.moveCall({
      target: '0x2::balance::redeem_funds',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [withdrawal],
    });
    tx.moveCall({
      target: '0x2::balance::send_funds',
      typeArguments: [SUI_TYPE_ARG],
      arguments: [bal, tx.pure.address(recipient)],
    });

    const okxEncoded = await vault.buildOkxSwapEncodedTx({
      okxTx: {
        from: '0x1',
        data: await tx.toJSON(),
      },
    } as unknown as Parameters<Vault['buildOkxSwapEncodedTx']>[0]);
    expect(JSON.parse(okxEncoded.rawTx)).toMatchObject({ version: 2 });

    await expect(
      vault.buildOkxSwapEncodedTx({
        okxTx: {
          from: undefined,
          data: await tx.toJSON(),
        },
      } as unknown as Parameters<Vault['buildOkxSwapEncodedTx']>[0]),
    ).rejects.toThrow('Invalid from address');

    const kindBytes = await tx.build({ onlyTransactionKind: true });
    const internalEncoded = await vault.buildInternalDappEncodedTx({
      internalDappTx: toBase64(kindBytes),
      internalDappType: 'earn',
    } as unknown as Parameters<Vault['buildInternalDappEncodedTx']>[0]);
    expect(JSON.parse(internalEncoded.rawTx)).toMatchObject({
      version: 2,
      sender,
    });
  });

  it('rejects a Sui Max payment selecting only 256 of 257 one-SUI coins', async () => {
    const vault = createVault();
    const to = normalizeSuiAddress('0x2');
    const tx = new Transaction();
    tx.setSender(senderAddress);
    tx.transferObjects([tx.gas], to);
    tx.setGasPayment(
      Array.from({ length: 256 }, (_, i) => ({
        objectId: normalizeSuiAddress(i.toString(16)),
        version: '1',
        digest: '1'.repeat(32),
      })),
    );
    const debit = {
      address: senderAddress,
      coinType: SUI_TYPE_ARG,
      amount: '-256000000000',
    };
    const simulateTransaction = jest.fn().mockResolvedValue({
      Transaction: { status: { success: true }, balanceChanges: [debit] },
    });
    jest.spyOn(vault, 'getClient').mockResolvedValue({
      core: { simulateTransaction },
    } as unknown as IOneKeySuiClient);
    await expect(
      vault.updateUnsignedTx({
        unsignedTx: {
          encodedTx: { rawTx: await tx.toJSON(), sender: senderAddress },
          transfersInfo: [{ from: senderAddress, to, amount: '256.9' }],
        },
        approvedGrossBalance: '257',
        feeInfo: {
          common: {
            feeDecimals: 9,
            feeSymbol: 'SUI',
            nativeDecimals: 9,
            nativeSymbol: 'SUI',
          },
          feeBudget: { budget: '100000000', gasPrice: '1000' },
        },
      }),
    ).rejects.toMatchObject({ data: { failureReason: 'amountChanged' } });
  });

  it('resolves senderless CoinWithBalance intents before estimateFeeByApi, updateUnsignedTx, and buildOkxSwapEncodedTx', async () => {
    const vault = createVault();
    const sender = normalizeSuiAddress('0x1');
    const recipient = normalizeSuiAddress('0x2');
    const mockClient = {
      core: {
        getBalance: jest.fn().mockResolvedValue({
          balance: {
            coinType: SUI_TYPE_ARG,
            balance: '10000000000',
            coinBalance: '10000000000',
            addressBalance: '0',
          },
        }),
        listCoins: jest.fn().mockResolvedValue({
          objects: [
            {
              objectId: normalizeSuiAddress('0x9'),
              version: '1',
              digest: '1'.repeat(32),
              balance: '10000000000',
            },
          ],
          hasNextPage: false,
          cursor: null,
        }),
      },
    } as unknown as IOneKeySuiClient;
    jest.spyOn(vault, 'getClient').mockResolvedValue(mockClient);

    const intentTx = new Transaction();
    const coin = intentTx.add(
      coinWithBalance({ type: SUI_TYPE_ARG, balance: 1_000_000n }),
    );
    intentTx.transferObjects([coin], recipient);
    const unresolvedIntentJson = await intentTx.toJSON({
      supportedIntents: ['CoinWithBalance'],
    });
    expect(unresolvedIntentJson).toContain('CoinWithBalance');

    // 1. estimateFee resolves intents locally before calling backend estimateFeeByApi
    const estimateFeeByApi = jest
      .spyOn(vault, 'estimateFeeByApi')
      .mockResolvedValue({} as Awaited<ReturnType<Vault['estimateFeeByApi']>>);
    await vault.estimateFee({
      networkId: 'sui--mainnet',
      accountId: 'acc-1',
      accountAddress: sender,
      encodedTx: {
        rawTx: unresolvedIntentJson,
        sender,
      },
    });
    const sentEncodedTx = estimateFeeByApi.mock.calls[0][0].encodedTx as {
      rawTx: string;
    };
    expect(sentEncodedTx.rawTx).not.toContain('CoinWithBalance');
    expect(JSON.parse(sentEncodedTx.rawTx)).toMatchObject({
      version: 2,
      sender,
    });

    // 2. updateUnsignedTx sets sender before toJSON so CoinWithBalance resolves cleanly
    const updated = await vault.updateUnsignedTx({
      unsignedTx: {
        encodedTx: {
          rawTx: unresolvedIntentJson,
          sender,
        },
      },
      feeInfo: {
        feeBudget: {
          budget: '5000000',
          gasPrice: '1000',
        },
      },
    } as unknown as Parameters<Vault['updateUnsignedTx']>[0]);
    const updatedRawTx = (updated.encodedTx as { rawTx: string }).rawTx;
    expect(updatedRawTx).not.toContain('CoinWithBalance');
    expect(JSON.parse(updatedRawTx)).toMatchObject({
      version: 2,
      sender,
      gasData: { budget: '5000000', price: '1000' },
    });

    // 3. buildOkxSwapEncodedTx passes client & sets sender so CoinWithBalance resolves
    const okxEncoded = await vault.buildOkxSwapEncodedTx({
      okxTx: {
        from: sender,
        data: unresolvedIntentJson,
      },
    } as unknown as Parameters<Vault['buildOkxSwapEncodedTx']>[0]);
    expect(okxEncoded.rawTx).not.toContain('CoinWithBalance');
    expect(JSON.parse(okxEncoded.rawTx)).toMatchObject({
      version: 2,
      sender,
    });
  });

  it('floors over-precision decimal amounts in buildEncodedTx before converting to BigInt', async () => {
    const vault = createVault();
    const mockClient = {
      getBalance: jest.fn().mockResolvedValue({
        balance: {
          coinType: SUI_TYPE_ARG,
          balance: '10000000000',
          coinBalance: '10000000000',
          addressBalance: '0',
        },
      }),
      core: {
        getBalance: jest.fn().mockResolvedValue({
          balance: {
            coinType: SUI_TYPE_ARG,
            balance: '10000000000',
            coinBalance: '10000000000',
            addressBalance: '0',
          },
        }),
        listCoins: jest.fn().mockResolvedValue({
          objects: [
            {
              objectId: normalizeSuiAddress('0x9'),
              version: '1',
              digest: '1'.repeat(32),
              balance: '10000000000',
            },
          ],
          hasNextPage: false,
          cursor: null,
        }),
        resolveTransactionPlugin:
          () => async (_d: unknown, _o: unknown, next: () => Promise<void>) =>
            next(),
      },
    } as unknown as IOneKeySuiClient;
    jest.spyOn(vault, 'getClient').mockResolvedValue(mockClient);

    const encoded = await vault.buildEncodedTx({
      transfersInfo: [
        {
          from: normalizeSuiAddress('0x1'),
          to: normalizeSuiAddress('0x2'),
          amount: '1.123456789999',
          tokenInfo: {
            address: SUI_TYPE_ARG,
            decimals: 9,
          },
        },
      ],
    } as unknown as Parameters<Vault['buildEncodedTx']>[0]);
    expect(JSON.parse(encoded.rawTx)).toMatchObject({ version: 2 });
  });
});
