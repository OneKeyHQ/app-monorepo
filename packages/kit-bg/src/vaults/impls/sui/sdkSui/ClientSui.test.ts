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

  it('preserves query auth parameters after appending the gRPC service/method path', async () => {
    const capturedUrls: string[] = [];
    const trailer = Buffer.from('grpc-status:0\r\n');
    const bodyBytes = Uint8Array.from([
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
      0x80,
      0x00,
      0x00,
      0x00,
      trailer.length,
      ...trailer,
    ]);
    const fakeFetch = jest.fn(async (input: RequestInfo | URL) => {
      capturedUrls.push(typeof input === 'string' ? input : input.toString());
      return {
        status: 200,
        statusText: 'OK',
        headers: new Headers({
          'content-type': 'application/grpc-web+proto',
        }),
        type: 'default',
        body: null,
        arrayBuffer: async () => bodyBytes.buffer,
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const client = createSuiGrpcCustomRpcClient({
      network: 'mainnet',
      rpcUrl: 'https://sui.provider.example/v1?api-key=secret-token',
      fetchFn: fakeFetch,
    });

    await client.ledgerService.getServiceInfo({});
    expect(capturedUrls).toEqual([
      'https://sui.provider.example/v1/sui.rpc.v2.LedgerService/GetServiceInfo?api-key=secret-token',
    ]);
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
        messageVersion: 'v1',
        executedEpoch: '1329',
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

  it('maps legacy transaction input, effects, objectChanges (including unwrapped), and events', async () => {
    const sender = `0x${'1'.repeat(64)}`;
    const recipient = `0x${'2'.repeat(64)}`;
    const createdObjId = `0x${'a'.repeat(64)}`;
    const transferredObjId = `0x${'b'.repeat(64)}`;
    const unwrappedObjId = `0x${'c'.repeat(64)}`;
    const gasObjId = `0x${'d'.repeat(64)}`;
    const getTransaction = jest.fn().mockResolvedValueOnce({
      $kind: 'Transaction',
      Transaction: {
        digest: 'digest-legacy',
        sender,
        signatures: ['sig-1'],
        epoch: '1335',
        timestampMs: 1_700_000_000_000,
        checkpoint: '12346',
        status: { success: true, error: null },
        effects: {
          bcs: null,
          gasUsed: {
            computationCost: '100',
            storageCost: '200',
            storageRebate: '50',
            nonRefundableStorageFee: '0',
          },
          gasObject: {
            objectId: gasObjId,
            inputState: 'Exists',
            inputVersion: '1',
            inputDigest: 'dig-gas-in',
            inputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
            outputState: 'ObjectWrite',
            outputVersion: '2',
            outputDigest: 'dig-gas-out',
            outputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
            idOperation: 'None',
          },
          dependencies: ['dep-1'],
          eventsDigest: 'ev-digest-1',
          changedObjects: [
            {
              objectId: createdObjId,
              inputState: 'DoesNotExist',
              inputVersion: null,
              inputDigest: null,
              inputOwner: null,
              outputState: 'ObjectWrite',
              outputVersion: '10',
              outputDigest: 'dig-created',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              idOperation: 'Created',
            },
            {
              objectId: transferredObjId,
              inputState: 'Exists',
              inputVersion: '9',
              inputDigest: 'dig-prev',
              inputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              outputState: 'ObjectWrite',
              outputVersion: '10',
              outputDigest: 'dig-xfr',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: recipient },
              idOperation: 'None',
            },
            {
              objectId: unwrappedObjId,
              inputState: 'DoesNotExist',
              inputVersion: null,
              inputDigest: null,
              inputOwner: null,
              outputState: 'ObjectWrite',
              outputVersion: '11',
              outputDigest: 'dig-unwrapped',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              idOperation: 'None',
            },
          ],
        },
        events: [
          {
            packageId: '0x2',
            module: 'coin',
            sender,
            eventType: '0x2::coin::MintEvent',
            bcs: new Uint8Array([1, 2, 3]),
            json: { amount: '100' },
          },
        ],
        objectTypes: {
          [createdObjId]: '0x2::coin::Coin<0x2::sui::SUI>',
          [transferredObjId]: '0x2::nft::Nft',
          [unwrappedObjId]: '0x2::kiosk::Item',
        },
        transaction: {
          version: 2,
          sender,
          gasData: {
            budget: '1000000',
            price: '100',
            owner: sender,
            payment: [],
          },
          expiration: null,
          inputs: [{ $kind: 'Pure', bytes: 'AA==' }],
          commands: [{ $kind: 'SplitCoins' }],
          kind: { $kind: 'ProgrammableTransaction' },
        },
      },
    });

    const client = { getTransaction } as unknown as IOneKeySuiClient;
    const tx = await waitPendingTransaction(
      client,
      'digest-legacy',
      { showInput: true, showObjectChanges: true, showEvents: true },
      true,
      2,
    );

    expect(getTransaction).toHaveBeenCalledWith({
      digest: 'digest-legacy',
      include: {
        effects: true,
        events: true,
        transaction: true,
        objectTypes: true,
      },
    });
    expect(tx?.effects).toEqual({
      messageVersion: 'v1',
      executedEpoch: '1335',
      status: { status: 'success' },
      gasUsed: {
        computationCost: '100',
        storageCost: '200',
        storageRebate: '50',
        nonRefundableStorageFee: '0',
      },
      transactionDigest: 'digest-legacy',
      gasObject: {
        owner: { AddressOwner: sender },
        reference: {
          objectId: gasObjId,
          version: '2',
          digest: 'dig-gas-out',
        },
      },
      created: [
        {
          owner: { AddressOwner: sender },
          reference: {
            objectId: createdObjId,
            version: '10',
            digest: 'dig-created',
          },
        },
      ],
      mutated: [
        {
          owner: { AddressOwner: recipient },
          reference: {
            objectId: transferredObjId,
            version: '10',
            digest: 'dig-xfr',
          },
        },
      ],
      unwrapped: [
        {
          owner: { AddressOwner: sender },
          reference: {
            objectId: unwrappedObjId,
            version: '11',
            digest: 'dig-unwrapped',
          },
        },
      ],
      dependencies: ['dep-1'],
      eventsDigest: 'ev-digest-1',
    });
    expect(tx?.events).toEqual([
      {
        id: { txDigest: 'digest-legacy', eventSeq: '0' },
        packageId: '0x2',
        transactionModule: 'coin',
        sender,
        type: '0x2::coin::MintEvent',
        parsedJson: { amount: '100' },
        bcs: 'AQID',
        timestampMs: '1700000000000',
      },
    ]);
    expect(tx?.transaction).toEqual({
      data: {
        messageVersion: 'v1',
        sender,
        gasData: {
          budget: '1000000',
          price: '100',
          owner: sender,
          payment: [],
        },
        transaction: {
          kind: 'ProgrammableTransaction',
          inputs: [{ $kind: 'Pure', bytes: 'AA==' }],
          transactions: [{ $kind: 'SplitCoins' }],
        },
      },
      txSignatures: ['sig-1'],
    });
    expect(tx?.objectChanges).toEqual([
      {
        type: 'created',
        sender,
        owner: { AddressOwner: sender },
        objectType: '0x2::coin::Coin<0x2::sui::SUI>',
        objectId: createdObjId,
        version: '10',
        digest: 'dig-created',
      },
      {
        type: 'transferred',
        sender,
        recipient: { AddressOwner: recipient },
        objectType: '0x2::nft::Nft',
        objectId: transferredObjId,
        version: '10',
        digest: 'dig-xfr',
      },
      {
        type: 'mutated',
        sender,
        owner: { AddressOwner: sender },
        objectType: '0x2::kiosk::Item',
        objectId: unwrappedObjId,
        version: '11',
        previousVersion: '',
        digest: 'dig-unwrapped',
      },
    ]);
  });

  it('returns immediately when a transaction is finalized with failure status', async () => {
    const getTransaction = jest.fn().mockResolvedValue({
      $kind: 'FailedTransaction',
      FailedTransaction: {
        digest: 'digest-failed',
        sender: `0x${'1'.repeat(64)}`,
        signatures: [],
        epoch: '1336',
        timestampMs: 1_700_000_001_000,
        checkpoint: '12347',
        status: {
          success: false,
          error: { $kind: 'Unknown', message: 'MoveAbort' },
        },
        effects: {
          bcs: new Uint8Array([1, 2]),
          gasUsed: {
            computationCost: '50',
            storageCost: '0',
            storageRebate: '0',
            nonRefundableStorageFee: '0',
          },
          changedObjects: [],
          dependencies: [],
          eventsDigest: null,
          gasObject: null,
        },
      },
    });
    const client = { getTransaction } as unknown as IOneKeySuiClient;
    const tx = await waitPendingTransaction(
      client,
      'digest-failed',
      { showRawEffects: true },
      true,
      5,
    );

    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(tx?.effects?.status).toEqual({
      status: 'failure',
      error: 'MoveAbort',
    });
    expect(tx?.rawEffects).toEqual([1, 2]);
  });
});
