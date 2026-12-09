import { Transaction, coinWithBalance } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
  toBase64,
} from '@mysten/sui/utils';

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

describe('Sui Vault custom RPC (gRPC)', () => {
  it('measures custom RPC status using gRPC ledgerService.getServiceInfo', async () => {
    const vault = createVault();
    const mockGrpcClient = {
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: { checkpointHeight: 349_662_205n },
        }),
      },
    } as unknown as SuiGrpcClient;
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue(mockGrpcClient);

    const status = await vault.getCustomRpcEndpointStatus({
      rpcUrl: 'https://fullnode.mainnet.sui.io:443',
    });

    expect(status.bestBlockNumber).toBe(349_662_205);
    expect(status.responseTime).toBeGreaterThanOrEqual(0);
  });

  it('broadcasts signed transaction via gRPC executeTransaction', async () => {
    const vault = createVault();
    const txBytes = new Uint8Array([1, 2, 3, 4, 5]);
    const executeTransaction = jest.fn().mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        digest: 'custom-rpc-digest',
        status: { success: true, error: null },
      },
    });
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue({
      executeTransaction,
    } as unknown as SuiGrpcClient);

    const signedTx = {
      txid: '',
      rawTx: toBase64(txBytes),
      signature: 'mock-signature',
      publicKey: '0x1234',
      encodedTx: {
        rawTx: '{}',
        sender: `0x${'1'.repeat(64)}`,
      },
    };

    const result = await vault.broadcastTransactionFromCustomRpc({
      accountId: 'acc-1',
      networkId: 'sui--mainnet',
      accountAddress: `0x${'1'.repeat(64)}`,
      signedTx,
      customRpcInfo: {
        rpc: 'https://fullnode.mainnet.sui.io:443',
        enabled: true,
        networkId: 'sui--mainnet',
        updatedAt: 0,
        isCustomNetwork: false,
      },
    });

    expect(result.txid).toBe('custom-rpc-digest');
    expect(executeTransaction).toHaveBeenCalledWith({
      transaction: fromBase64(signedTx.rawTx),
      signatures: ['mock-signature'],
      include: { effects: true },
    });
  });

  it('returns digest when custom RPC reports a finalized on-chain FailedTransaction', async () => {
    const vault = createVault();
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue({
      executeTransaction: jest.fn().mockResolvedValue({
        $kind: 'FailedTransaction',
        FailedTransaction: {
          digest: 'failed-digest',
          status: {
            success: false,
            error: {
              $kind: 'Unknown',
              message: 'MoveAbort',
              Unknown: null,
            },
          },
        },
      }),
    } as unknown as SuiGrpcClient);

    const result = await vault.broadcastTransactionFromCustomRpc({
      accountId: 'acc-1',
      networkId: 'sui--mainnet',
      accountAddress: `0x${'1'.repeat(64)}`,
      signedTx: {
        txid: '',
        rawTx: toBase64(new Uint8Array([1])),
        signature: 'mock-signature',
        publicKey: '0x1234',
        encodedTx: {
          rawTx: '{}',
          sender: `0x${'1'.repeat(64)}`,
        },
      },
      customRpcInfo: {
        rpc: 'https://fullnode.mainnet.sui.io:443',
        enabled: true,
        networkId: 'sui--mainnet',
        updatedAt: 0,
        isCustomNetwork: false,
      },
    });

    expect(result.txid).toBe('failed-digest');
  });

  it('surfaces insufficient gas errors when custom RPC rejects execution without a digest', async () => {
    const vault = createVault();
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue({
      executeTransaction: jest
        .fn()
        .mockRejectedValue(new Error('Insufficient gas: balance too low')),
    } as unknown as SuiGrpcClient);

    await expect(
      vault.broadcastTransactionFromCustomRpc({
        accountId: 'acc-1',
        networkId: 'sui--mainnet',
        accountAddress: `0x${'1'.repeat(64)}`,
        signedTx: {
          txid: '',
          rawTx: toBase64(new Uint8Array([1])),
          signature: 'mock-signature',
          publicKey: '0x1234',
          encodedTx: {
            rawTx: '{}',
            sender: `0x${'1'.repeat(64)}`,
          },
        },
        customRpcInfo: {
          rpc: 'https://fullnode.mainnet.sui.io:443',
          enabled: true,
          networkId: 'sui--mainnet',
          updatedAt: 0,
          isCustomNetwork: false,
        },
      }),
    ).rejects.toThrow('msg__broadcast_tx_Insufficient_fee');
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

  it('rejects mismatched Sui chain when validateChainId is enabled on custom RPC status check', async () => {
    const vault = createVault();
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValue({
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: { chain: 'testnet', checkpointHeight: 123n },
        }),
      },
    } as unknown as SuiGrpcClient);

    await expect(
      vault.getCustomRpcEndpointStatus({
        rpcUrl: 'https://fullnode.testnet.sui.io:443',
        validateChainId: true,
      }),
    ).rejects.toThrow('Invalid chainId');
  });

  it('validates custom RPC chainId fail-closed on missing chain, accepts genesis chainId, and allows devnet unknown', async () => {
    const vault = createVault();

    // Missing both chain and chainId fails closed on mainnet
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValueOnce({
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: { checkpointHeight: 123n },
        }),
      },
    } as unknown as SuiGrpcClient);
    await expect(
      vault.getCustomRpcEndpointStatus({
        rpcUrl: 'https://unknown.example.com:443',
        validateChainId: true,
      }),
    ).rejects.toThrow('Invalid chainId');

    // Testnet genesis digest without chain name fails closed on mainnet
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValueOnce({
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: {
            chainId: '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD',
            checkpointHeight: 123n,
          },
        }),
      },
    } as unknown as SuiGrpcClient);
    await expect(
      vault.getCustomRpcEndpointStatus({
        rpcUrl: 'https://fullnode.testnet.sui.io:443',
        validateChainId: true,
      }),
    ).rejects.toThrow('Invalid chainId');

    // Mainnet genesis digest alone succeeds on mainnet
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValueOnce({
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: {
            chainId: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',
            checkpointHeight: 456n,
          },
        }),
      },
    } as unknown as SuiGrpcClient);
    await expect(
      vault.getCustomRpcEndpointStatus({
        rpcUrl: 'https://fullnode.mainnet.sui.io:443',
        validateChainId: true,
      }),
    ).resolves.toMatchObject({ bestBlockNumber: 456 });

    // Official devnet returns chain: 'unknown' and should be accepted on devnet
    jest.spyOn(vault, 'getNetworkChainId').mockResolvedValueOnce('devnet');
    jest.spyOn(vault, 'getCustomRpcClient').mockResolvedValueOnce({
      ledgerService: {
        getServiceInfo: jest.fn().mockResolvedValue({
          response: {
            chain: 'unknown',
            chainId: '2BhtWzQZYPHGDqmkFFW6s1emDnM9CPnhJpGV5Kfci9bt',
            checkpointHeight: 789n,
          },
        }),
      },
    } as unknown as SuiGrpcClient);
    await expect(
      vault.getCustomRpcEndpointStatus({
        rpcUrl: 'https://fullnode.devnet.sui.io:443',
        validateChainId: true,
      }),
    ).resolves.toMatchObject({ bestBlockNumber: 789 });

    // Unrecognized chainId falls back to isTestnet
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
