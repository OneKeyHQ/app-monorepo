import { bcs } from '@mysten/sui/bcs';
import { TransactionError } from '@mysten/sui/client';
import { Transaction } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
  toBase64,
} from '@mysten/sui/utils';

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

  it('rejects protocol-relative, traversal, or unexpected origins/paths in Wallet proxy fetch', async () => {
    const requestMock = jest.fn();
    const axiosClient = { request: requestMock } as unknown as AxiosInstance;
    const scopedFetch = createGrpcWebAxiosFetch(axiosClient, {
      expectedOrigin: 'https://wallet.onekeycn.com',
      expectedPathPrefix: '/wallet/v1/proxy/sui/grpc/sui--mainnet/',
    });

    await expect(
      scopedFetch(
        'https://evil.example/wallet/v1/proxy/sui/grpc/sui--mainnet/sui.rpc.v2.LedgerService/GetServiceInfo',
      ),
    ).rejects.toThrow('Unexpected Sui Wallet proxy request origin');
    await expect(
      scopedFetch('//evil.example/wallet/v1/proxy/sui/grpc/sui--mainnet/foo'),
    ).rejects.toThrow('Invalid Sui Wallet proxy request URL');
    await expect(
      scopedFetch(
        'https://wallet.onekeycn.com/wallet/v1/proxy/sui/grpc/sui--mainnet/../../other',
      ),
    ).rejects.toThrow('Unexpected Sui Wallet proxy request path');
    expect(requestMock).not.toHaveBeenCalled();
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

  it('blocks custom RPC transport fetch calls aimed at unconfigured origins or paths', async () => {
    const fakeFetch = jest.fn();
    const client = createSuiGrpcCustomRpcClient({
      network: 'mainnet',
      rpcUrl: 'https://sui.provider.example/v1',
      fetchFn: fakeFetch as unknown as typeof fetch,
    });
    const transportFetch = (
      client.ledgerService as unknown as {
        _transport: {
          mergeOptions: (o: Record<string, unknown>) => { fetch: typeof fetch };
        };
      }
    )._transport.mergeOptions({}).fetch;

    await expect(
      transportFetch(
        'https://evil.example/v1/sui.rpc.v2.LedgerService/GetServiceInfo',
      ),
    ).rejects.toThrow('Unexpected Sui custom RPC request destination');
    await expect(
      transportFetch(
        'https://sui.provider.example/other/sui.rpc.v2.LedgerService/GetServiceInfo',
      ),
    ).rejects.toThrow('Unexpected Sui custom RPC request destination');
    expect(fakeFetch).not.toHaveBeenCalled();
  });
});

describe('waitPendingTransaction (gRPC)', () => {
  const sender = normalizeSuiAddress('0x1');
  const recipient = normalizeSuiAddress('0x2');
  const digest = 'test-digest';
  const execution = {
    digest,
    sender,
    signatures: ['AQID', 'BAUG'],
    epoch: '50',
    timestampMs: 1_700_000_000_000,
    checkpoint: '123',
    status: { success: true, error: null },
    effects: {
      lamportVersion: '11',
      transactionDigest: digest,
      changedObjects: [],
      unchangedConsensusObjects: [],
      dependencies: [],
      gasObject: null,
      gasUsed: {
        computationCost: '10',
        storageCost: '20',
        storageRebate: '5',
        nonRefundableStorageFee: '0',
      },
      bcs: Uint8Array.of(9, 8, 7),
    },
    transaction: {
      sender,
      kind: { $kind: 'ProgrammableTransaction' },
      gasData: { owner: sender, price: '100', budget: '100000', payment: [] },
      inputs: [],
      commands: [],
    },
  };

  it('retries a missing digest and returns signed BCS, legacy inputs, event encoding, and block metadata', async () => {
    // Canonical TransactionData from Mysten's transfer-sui compatibility fixture.
    const bytes = fromBase64(
      'AAACAAjoAwAAAAAAAAAgHDjjzm9OVNA1wm1hJs9ikazAiJrZGhdwvIvjsX+MrPkCAgABAQAAAQEDAAAAAAEBACbmn4jreDzaBgRbKUhAEhWGG2xLb4ha5jPNpBrbVjdzAdulnTT7BDmGGoVSA2J0xpfl//LbiNzQ3a/Ix2AET39MAgAAAAAAAAAgEIkfLSBtCDltFbWxGcbNEY5ZpuPdVxZBZHBI0aesvfAm5p+I63g82gYEWylIQBIVhhtsS2+IWuYzzaQa21Y3c+gDAAAAAAAAAOH1BQAAAAAA',
    );
    const getTransaction = jest
      .fn()
      .mockRejectedValueOnce(new TransactionError('notFound', digest))
      .mockResolvedValueOnce({
        Transaction: {
          ...execution,
          bcs: bytes,
          transaction: {
            ...Transaction.from(bytes).getData(),
            kind: execution.transaction.kind,
          },
          balanceChanges: [
            { coinType: SUI_TYPE_ARG, address: recipient, amount: '1000' },
          ],
          events: [
            {
              sender,
              packageId: '0x2',
              module: 'coin',
              eventType: '0x2::coin::MintEvent',
              json: { amount: '1000' },
              bcs: Uint8Array.of(1, 2, 3),
            },
          ],
        },
      });
    const tx = await waitPendingTransaction(
      { getTransaction } as unknown as IOneKeySuiClient,
      digest,
      {
        showInput: true,
        showRawInput: true,
        showEvents: true,
        showBalanceChanges: true,
        showRawEffects: true,
      },
    );
    expect(getTransaction).toHaveBeenCalledTimes(2);
    expect(getTransaction).toHaveBeenLastCalledWith({
      digest,
      include: {
        effects: true,
        transaction: true,
        bcs: true,
        balanceChanges: true,
        events: true,
      },
    });
    expect(tx).toMatchObject({
      digest,
      checkpoint: '123',
      timestampMs: '1700000000000',
      effects: { status: { status: 'success' }, transactionDigest: digest },
      rawEffects: [9, 8, 7],
      balanceChanges: [{ owner: { AddressOwner: recipient }, amount: '1000' }],
      transaction: {
        data: {
          transaction: {
            inputs: expect.arrayContaining([
              { type: 'pure', valueType: 'u64', value: '1000' },
            ]),
            transactions: expect.arrayContaining([
              { SplitCoins: ['GasCoin', [{ Input: 0 }]] },
              { TransferObjects: [[{ NestedResult: [0, 0] }], { Input: 1 }] },
            ]),
          },
        },
        txSignatures: execution.signatures,
      },
      events: [
        {
          transactionModule: 'coin',
          type: '0x2::coin::MintEvent',
          bcs: 'AQID',
          bcsEncoding: 'base64',
          timestampMs: '1700000000000',
        },
      ],
    });
    const [signed] = bcs.SenderSignedData.parse(fromBase64(tx.rawTransaction!));
    expect(signed.txSignatures).toEqual(execution.signatures);
    expect(
      toBase64(
        bcs.TransactionData.serialize(signed.intentMessage.value).toBytes(),
      ),
    ).toEqual(toBase64(bytes));
  });

  it('keeps the finalized receipt when signed input is unavailable', async () => {
    const getTransaction = jest
      .fn()
      .mockResolvedValue({ Transaction: { ...execution, signatures: [] } });
    const tx = await waitPendingTransaction(
      { getTransaction } as unknown as IOneKeySuiClient,
      digest,
      { showRawInput: true },
    );
    expect(tx.effects?.status.status).toBe('success');
    expect(tx.rawTransaction).toBeUndefined();
    expect(tx.errors).toHaveLength(1);
    expect(getTransaction).toHaveBeenCalledTimes(1);
  });

  it('uses removal references and separates unwrapped-then-deleted objects', async () => {
    const removed = (id: string, inputState: string, idOperation: string) => ({
      objectId: normalizeSuiAddress(id),
      inputState,
      idOperation,
      inputVersion: '5',
      inputDigest: 'old-live-digest',
      outputState: 'DoesNotExist',
      outputVersion: null,
      outputDigest: null,
    });
    const getTransaction = jest.fn().mockResolvedValue({
      Transaction: {
        ...execution,
        effects: {
          ...execution.effects,
          changedObjects: [
            removed('0xa', 'Exists', 'Deleted'),
            removed('0xb', 'DoesNotExist', 'Deleted'),
            removed('0xc', 'Exists', 'None'),
          ],
        },
      },
    });
    const tx = await waitPendingTransaction(
      { getTransaction } as unknown as IOneKeySuiClient,
      digest,
    );
    expect(tx.effects?.deleted).toHaveLength(1);
    expect(tx.effects?.deleted?.[0]).toMatchObject({
      objectId: normalizeSuiAddress('0xa'),
      version: 11,
    });
    const tombstone = tx.effects?.deleted?.[0].digest;
    expect(tombstone).not.toBe('old-live-digest');
    expect(tx.effects?.unwrappedThenDeleted?.[0]).toMatchObject({
      objectId: normalizeSuiAddress('0xb'),
      version: 11,
      digest: tombstone,
    });
    expect(tx.effects?.wrapped?.[0]).toMatchObject({
      objectId: normalizeSuiAddress('0xc'),
      version: 11,
    });
    expect(tx.effects?.wrapped?.[0].digest).not.toBe(tombstone);
  });

  it.each([1, 2])(
    'reports only unambiguous module names when publishing %i packages',
    async (count) => {
      // Minimal Move module headers with the self-module names "first" and "second".
      const packages = [
        {
          id: normalizeSuiAddress('0xa'),
          bytecode: 'oRzrCwYAAAACAQACBwIGAAAFZmlyc3QA',
        },
        {
          id: normalizeSuiAddress('0xb'),
          bytecode: 'oRzrCwYAAAACAQACBwIHAAAGc2Vjb25kAA==',
        },
      ].slice(0, count);
      const getTransaction = jest.fn().mockResolvedValue({
        Transaction: {
          ...execution,
          objectTypes: { [recipient]: '0x2::m::Asset' },
          effects: {
            ...execution.effects,
            changedObjects: [
              {
                inputState: 'DoesNotExist',
                outputState: 'ObjectWrite',
                idOperation: 'Created',
                objectId: recipient,
                outputVersion: '1',
                outputDigest: 'digest-asset',
                outputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              },
              ...packages.map(({ id }) => ({
                inputState: 'DoesNotExist',
                outputState: 'PackageWrite',
                idOperation: 'Created',
                objectId: id,
                outputVersion: '1',
                outputDigest: id,
              })),
            ],
          },
          transaction: {
            ...execution.transaction,
            commands: packages.map(({ bytecode }) => ({
              $kind: 'Publish',
              Publish: { modules: [bytecode], dependencies: [] },
            })),
          },
        },
      });
      const client = { getTransaction } as unknown as IOneKeySuiClient;
      const tx = await waitPendingTransaction(client, digest, {
        showObjectChanges: true,
      });
      expect(getTransaction).toHaveBeenCalledTimes(1);
      expect(
        tx.effects?.created?.map(({ reference }) => reference.objectId),
      ).toContain(recipient);
      expect(tx.objectChanges).toContainEqual(
        expect.objectContaining({ type: 'created', objectId: recipient }),
      );
      const published = tx.objectChanges?.filter(
        (change) => change.type === 'published',
      );
      if (count === 1) {
        expect(published).toEqual([
          {
            type: 'published',
            packageId: packages[0].id,
            version: '1',
            digest: packages[0].id,
            modules: ['first'],
          },
        ]);
        expect(tx.errors).toBeUndefined();
      } else {
        expect(published).toEqual([]);
        expect(tx.errors).toHaveLength(1);
      }
    },
  );

  it('classifies existing objects whose owner changed as transferred with recipient while keeping same-owner writes mutated', async () => {
    const transferredId = normalizeSuiAddress('0x101');
    const mutatedId = normalizeSuiAddress('0x102');
    const getTransaction = jest.fn().mockResolvedValue({
      Transaction: {
        ...execution,
        objectTypes: {
          [transferredId]: '0x2::nft::Item',
          [mutatedId]: '0x2::nft::Item',
        },
        effects: {
          ...execution.effects,
          changedObjects: [
            {
              inputState: 'Exists',
              outputState: 'ObjectWrite',
              idOperation: 'None',
              objectId: transferredId,
              inputVersion: '4',
              inputDigest: 'digest-in-1',
              inputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              outputVersion: '5',
              outputDigest: 'digest-out-1',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: recipient },
            },
            {
              inputState: 'Exists',
              outputState: 'ObjectWrite',
              idOperation: 'None',
              objectId: mutatedId,
              inputVersion: '6',
              inputDigest: 'digest-in-2',
              inputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
              outputVersion: '7',
              outputDigest: 'digest-out-2',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: sender },
            },
          ],
        },
      },
    });
    const tx = await waitPendingTransaction(
      { getTransaction } as unknown as IOneKeySuiClient,
      digest,
      { showObjectChanges: true },
    );
    expect(tx.objectChanges).toEqual([
      {
        type: 'transferred',
        sender,
        recipient: { AddressOwner: recipient },
        objectType: '0x2::nft::Item',
        objectId: transferredId,
        version: '5',
        digest: 'digest-out-1',
      },
      {
        type: 'mutated',
        sender,
        owner: { AddressOwner: sender },
        objectType: '0x2::nft::Item',
        objectId: mutatedId,
        version: '7',
        previousVersion: '6',
        digest: 'digest-out-2',
      },
    ]);
  });

  it('returns a finalized failure immediately with the original raw effects', async () => {
    const getTransaction = jest.fn().mockResolvedValue({
      FailedTransaction: {
        ...execution,
        status: {
          success: false,
          error: { $kind: 'Unknown', message: 'MoveAbort' },
        },
      },
    });
    const tx = await waitPendingTransaction(
      { getTransaction } as unknown as IOneKeySuiClient,
      digest,
      { showRawEffects: true },
    );
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(tx.effects?.status).toEqual({
      status: 'failure',
      error: 'MoveAbort',
    });
    expect(tx.rawEffects).toEqual([9, 8, 7]);
  });
});
