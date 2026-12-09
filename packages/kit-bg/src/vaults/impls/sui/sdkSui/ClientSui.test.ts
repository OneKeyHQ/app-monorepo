import { TransactionError } from '@mysten/sui/client';
import { SUI_TYPE_ARG } from '@mysten/sui/utils';

import {
  createGrpcWebAxiosFetch,
  createGrpcWebCompatibleFetch,
  createOneKeySuiProxyClient,
  createSuiGrpcCustomRpcClient,
} from './ClientSui';
import { waitPendingTransaction } from './utils';

import type { IOneKeySuiClient } from './ClientSui';
import type { AxiosInstance } from 'axios';

describe('createGrpcWebAxiosFetch & createOneKeySuiProxyClient', () => {
  it('routes gRPC-Web text requests through Wallet axios client with relative path and raw text handling', async () => {
    const requestMock = jest.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {
        'content-type': 'application/grpc-web-text+proto',
      },
      data: 'AAAAAAA=',
    }));
    const axiosClient = { request: requestMock } as unknown as AxiosInstance;

    const wrappedFetch = createGrpcWebAxiosFetch(axiosClient);
    const response = await wrappedFetch(
      'https://wallet.onekeycn.com/wallet/v1/proxy/sui/grpc/sui--mainnet/sui.rpc.v2.LedgerService/GetServiceInfo',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/grpc-web-text',
          accept: 'application/grpc-web-text',
          'x-sui-client-protocol-version': '141',
        },
        body: 'AAAAAAA=',
      },
    );

    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/wallet/v1/proxy/sui/grpc/sui--mainnet/sui.rpc.v2.LedgerService/GetServiceInfo',
        method: 'POST',
        data: 'AAAAAAA=',
        responseType: 'text',
        headers: expect.objectContaining({
          'content-type': 'application/grpc-web-text',
          accept: 'application/grpc-web-text',
          'x-sui-client-protocol-version': '141',
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(
      'application/grpc-web-text+proto',
    );

    const chunks: Uint8Array[] = [];
    const iterable = response.body as unknown as AsyncIterable<Uint8Array>;
    for await (const chunk of iterable) {
      chunks.push(chunk);
    }
    expect(Buffer.concat(chunks).toString('ascii')).toBe('AAAAAAA=');
  });

  it('constructs a SuiGrpcClient pointed at OneKey Wallet gRPC proxy', () => {
    const axiosClient = { request: jest.fn() } as unknown as AxiosInstance;
    const client = createOneKeySuiProxyClient({
      network: 'mainnet',
      walletOrigin: 'https://wallet.onekeycn.com/',
      networkId: 'sui--mainnet',
      axiosClient,
    });
    expect(client.network).toBe('mainnet');
    expect(typeof client.ledgerService.getServiceInfo).toBe('function');
    expect(typeof client.getBalance).toBe('function');
  });
});

describe('createGrpcWebCompatibleFetch & custom RPC client', () => {
  it('wraps responses lacking a ReadableStream body into an async iterable for React Native', async () => {
    const payload = new Uint8Array([0, 0, 0, 0, 2, 10, 20]);
    const mockFetch = jest.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.signal).toBeUndefined();
        return {
          status: 200,
          statusText: 'OK',
          headers: new Headers({
            'content-type': 'application/grpc-web+proto',
          }),
          type: 'default',
          body: null,
          arrayBuffer: async () => payload.buffer,
        } as unknown as Response;
      },
    ) as unknown as typeof fetch;

    const wrappedFetch = createGrpcWebCompatibleFetch(mockFetch);
    const response = await wrappedFetch('https://fullnode.mainnet.sui.io:443', {
      method: 'POST',
      signal: null,
    });

    expect(response.status).toBe(200);
    const chunks: Uint8Array[] = [];
    const iterable = response.body as unknown as AsyncIterable<Uint8Array>;
    for await (const chunk of iterable) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([payload]);
  });

  it('constructs a SuiGrpcClient for custom RPC endpoints', () => {
    const client = createSuiGrpcCustomRpcClient({
      network: 'mainnet',
      rpcUrl: 'https://fullnode.mainnet.sui.io:443',
    });
    expect(client.network).toBe('mainnet');
    expect(typeof client.ledgerService.getServiceInfo).toBe('function');
    expect(typeof client.executeTransaction).toBe('function');
  });
});

describe('waitPendingTransaction (gRPC)', () => {
  it('retries TransactionError(notFound) and maps gRPC transaction result to block response', async () => {
    const getTransaction = jest
      .fn()
      .mockRejectedValueOnce(new TransactionError('notFound', 'digest-1'))
      .mockResolvedValueOnce({
        $kind: 'Transaction',
        Transaction: {
          digest: 'digest-1',
          sender: `0x${'1'.repeat(64)}`,
          signatures: [],
          epoch: '1329',
          timestampMs: 1_700_000_000_000,
          checkpoint: '12345',
          status: { success: true, error: null },
          effects: {
            bcs: new Uint8Array([9, 8, 7]),
            gasUsed: {
              computationCost: '100',
              storageCost: '200',
              storageRebate: '50',
              nonRefundableStorageFee: '0',
            },
          },
          balanceChanges: [
            {
              coinType: SUI_TYPE_ARG,
              address: `0x${'2'.repeat(64)}`,
              amount: '1000',
            },
          ],
        },
      });

    const client = { getTransaction } as unknown as IOneKeySuiClient;
    const tx = await waitPendingTransaction(
      client,
      'digest-1',
      { showRawEffects: true, showBalanceChanges: true },
      true,
      3,
    );

    expect(getTransaction).toHaveBeenCalledTimes(2);
    expect(tx).toEqual({
      digest: 'digest-1',
      effects: {
        status: { status: 'success' },
        gasUsed: {
          computationCost: '100',
          storageCost: '200',
          storageRebate: '50',
          nonRefundableStorageFee: '0',
        },
        transactionDigest: 'digest-1',
      },
      rawEffects: [9, 8, 7],
      balanceChanges: [
        {
          owner: { AddressOwner: `0x${'2'.repeat(64)}` },
          coinType: SUI_TYPE_ARG,
          amount: '1000',
        },
      ],
      timestampMs: '1700000000000',
      checkpoint: '12345',
    });
  });
});
