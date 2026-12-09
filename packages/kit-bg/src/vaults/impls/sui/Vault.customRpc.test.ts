import { fromBase64, toBase64 } from '@mysten/sui/utils';

import Vault from './Vault';

import type { SuiGrpcClient } from '@mysten/sui/grpc';

function createVault() {
  const vault = Object.create(Vault.prototype) as Vault;
  vault.networkId = 'sui--mainnet';
  vault.accountId = 'acc-1';
  jest.spyOn(vault, 'getNetwork').mockResolvedValue({
    decimals: 9,
    symbol: 'SUI',
  } as Awaited<ReturnType<Vault['getNetwork']>>);
  jest
    .spyOn(vault, 'getAccountAddress')
    .mockResolvedValue(`0x${'1'.repeat(64)}`);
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
});
