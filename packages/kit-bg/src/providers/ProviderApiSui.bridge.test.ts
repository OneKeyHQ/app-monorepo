import { Transaction } from '@mysten/sui/transactions';
import { SUI_TYPE_ARG, normalizeSuiAddress, toBase64 } from '@mysten/sui/utils';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import { vaultFactory } from '../vaults/factory';
import { waitPendingTransaction } from '../vaults/impls/sui/sdkSui/utils';

import ProviderApiSui from './ProviderApiSui';

import type { IOneKeySuiClient } from '../vaults/impls/sui/sdkSui/ClientSui';
import type IVaultSui from '../vaults/impls/sui/Vault';
import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

jest.mock('@onekeyhq/shared/src/background/backgroundUtils', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '@onekeyhq/shared/src/background/backgroundUtils',
  ),
  warningIfNotRunInBackground: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { discovery: { dapp: { dappRequest: jest.fn() } } },
}));

const ADDRESS = normalizeSuiAddress('0x1');
const RECIPIENT = normalizeSuiAddress('0x2');

function wireRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createBridgeHarness() {
  const openSignAndSendTransactionModal = jest.fn().mockResolvedValue({
    txid: 'digest-exec-1',
    rawTx: 'dHgtYnl0ZXM=',
    signature: 'c2lnLWJ5dGVz',
  });
  const openSignMessageModal = jest.fn().mockResolvedValue('msg-sig-1');
  const dAppGetConnectedAccountsInfo = jest.fn().mockResolvedValue([
    {
      account: {
        address: ADDRESS,
        pub: '11'.repeat(32),
        addressDetail: { normalizedAddress: ADDRESS },
      },
      accountInfo: {
        accountId: 'acc-sui-1',
        networkId: 'sui--mainnet',
        address: ADDRESS,
      },
    },
  ]);

  const backgroundApi = {
    serviceDApp: {
      dAppGetConnectedAccountsInfo,
      openSignAndSendTransactionModal,
      openSignMessageModal,
    },
  };

  const provider = new ProviderApiSui({ backgroundApi });

  const dispatch = async <T = unknown>(
    method: string,
    params: unknown,
  ): Promise<T> => {
    const payload: IJsBridgeMessagePayload = {
      origin: 'https://dapp.example',
      scope: IInjectedProviderNames.sui,
      data: wireRoundTrip({
        method,
        params,
      }),
    };
    const result = await provider.handleMethods(payload);
    return wireRoundTrip(result) as T;
  };

  return {
    provider,
    dispatch,
    openSignAndSendTransactionModal,
    openSignMessageModal,
  };
}

describe('ProviderApiSui JSBridge / CIP round-trip contract', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('handles CIP signPersonalMessage and signMessage wire payloads without raw Uint8Array', async () => {
    const { dispatch, openSignMessageModal } = createBridgeHarness();

    const personalRes = await dispatch<{ bytes: string; signature: string }>(
      'signPersonalMessage',
      {
        account: { address: ADDRESS },
        chain: 'sui:mainnet',
        walletSerialize: '{}',
        messageSerialize: '010203',
      },
    );
    expect(personalRes).toEqual({
      bytes: 'AQID',
      signature: 'msg-sig-1',
    });
    expect(openSignMessageModal).toHaveBeenCalledWith(
      expect.objectContaining({
        unsignedMessage: expect.objectContaining({
          message: '010203',
        }),
      }),
    );

    const legacyRes = await dispatch<{
      messageBytes: string;
      signature: string;
    }>('signMessage', {
      account: { address: ADDRESS },
      walletSerialize: '{}',
      messageSerialize: '010203',
    });
    expect(legacyRes).toEqual({
      messageBytes: 'AQID',
      signature: 'msg-sig-1',
    });
  });

  it('returns Wallet Standard 2.0 digest, bytes, signature, and base64 BCS effects on signAndExecuteTransaction', async () => {
    const { dispatch } = createBridgeHarness();
    const rawEffectsBytes = new Uint8Array([1, 2, 3, 4]);
    const grpcClient = {
      getTransaction: jest.fn().mockResolvedValue({
        $kind: 'Transaction',
        Transaction: {
          digest: 'digest-exec-1',
          sender: ADDRESS,
          signatures: ['c2lnLWJ5dGVz'],
          epoch: '1340',
          timestampMs: 1_700_000_000_000,
          checkpoint: '9999',
          status: { success: true, error: null },
          effects: {
            bcs: rawEffectsBytes,
            gasUsed: {
              computationCost: '100',
              storageCost: '200',
              storageRebate: '50',
              nonRefundableStorageFee: '0',
            },
            changedObjects: [],
            dependencies: [],
            eventsDigest: null,
            gasObject: null,
          },
        },
      }),
    } as unknown as IOneKeySuiClient;

    jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
      waitPendingTransaction: (
        txId: string,
        options?: Parameters<IVaultSui['waitPendingTransaction']>[1],
      ) => waitPendingTransaction(grpcClient, txId, options, true, 1),
    } as unknown as IVaultSui);

    const tx = new Transaction();
    tx.setSender(ADDRESS);
    tx.transferObjects([tx.gas], RECIPIENT);
    const res = await dispatch<{
      digest: string;
      bytes: string;
      signature: string;
      rawEffects: number[];
      effects: string;
    }>('signAndExecuteTransaction', {
      transaction: await tx.toJSON(),
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
    });

    expect(res.digest).toBe('digest-exec-1');
    expect(res.bytes).toBe('dHgtYnl0ZXM=');
    expect(res.signature).toBe('c2lnLWJ5dGVz');
    expect(res.rawEffects).toEqual([1, 2, 3, 4]);
    expect(res.effects).toBe(toBase64(rawEffectsBytes));
    expect(res.effects).toBe('AQIDBA==');
  });

  it('forwards CIP options on signAndExecuteTransactionBlock and returns JSON-safe receipt', async () => {
    const { dispatch } = createBridgeHarness();
    const createdObjId = normalizeSuiAddress('0xabc');
    const getTransaction = jest.fn().mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        digest: 'digest-exec-1',
        sender: ADDRESS,
        signatures: ['c2lnLWJ5dGVz'],
        epoch: '1341',
        timestampMs: 1_700_000_000_123,
        checkpoint: '10000',
        status: { success: true, error: null },
        effects: {
          lamportVersion: '7',
          unchangedConsensusObjects: [],
          transactionDigest: 'digest-exec-1',
          bcs: new Uint8Array([5, 6]),
          gasUsed: {
            computationCost: '10',
            storageCost: '20',
            storageRebate: '5',
            nonRefundableStorageFee: '0',
          },
          changedObjects: [
            {
              objectId: createdObjId,
              inputState: 'DoesNotExist',
              inputVersion: null,
              inputDigest: null,
              inputOwner: null,
              outputState: 'ObjectWrite',
              outputVersion: '7',
              outputDigest: 'dig-created',
              outputOwner: { $kind: 'AddressOwner', AddressOwner: ADDRESS },
              idOperation: 'Created',
            },
          ],
          dependencies: ['dep-a'],
          eventsDigest: 'ev-dig',
          gasObject: null,
        },
        balanceChanges: [
          { coinType: SUI_TYPE_ARG, address: RECIPIENT, amount: '500' },
        ],
        events: [
          {
            packageId: '0x2',
            module: 'coin',
            sender: ADDRESS,
            eventType: '0x2::coin::TransferEvent',
            bcs: new Uint8Array([7, 8, 9]),
            json: { amount: '500' },
          },
        ],
        objectTypes: {
          [createdObjId]: '0x2::coin::Coin<0x2::sui::SUI>',
        },
        transaction: {
          version: 2,
          sender: ADDRESS,
          gasData: {
            budget: '1000000',
            price: '1000',
            owner: ADDRESS,
            payment: [],
          },
          expiration: null,
          inputs: [],
          commands: [],
          kind: { $kind: 'ProgrammableTransaction' },
        },
      },
    });
    const grpcClient = { getTransaction } as unknown as IOneKeySuiClient;

    jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
      waitPendingTransaction: (
        txId: string,
        options?: Parameters<IVaultSui['waitPendingTransaction']>[1],
      ) => waitPendingTransaction(grpcClient, txId, options, true, 1),
    } as unknown as IVaultSui);

    const res = await dispatch<{
      digest: string;
      effects: { executedEpoch: string; created: unknown[] };
      events: Array<{ bcs: string; type: string; transactionModule: string }>;
      objectChanges: unknown[];
      balanceChanges: unknown[];
      transaction: { data: { sender: string } };
    }>('signAndExecuteTransactionBlock', {
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
      walletSerialize: '{}',
      blockSerialize: '{"version":2}',
      requestType: 'WaitForLocalExecution',
      options: {
        showEffects: true,
        showObjectChanges: true,
        showBalanceChanges: true,
        showEvents: true,
        showInput: true,
      },
    });

    expect(getTransaction).toHaveBeenCalledWith({
      digest: 'digest-exec-1',
      include: {
        effects: true,
        balanceChanges: true,
        events: true,
        transaction: true,
        objectTypes: true,
      },
    });
    expect(res.effects.executedEpoch).toBe('1341');
    expect(res.effects.created).toHaveLength(1);
    expect(res.events).toEqual([
      expect.objectContaining({
        id: { txDigest: 'digest-exec-1', eventSeq: '0' },
        transactionModule: 'coin',
        type: '0x2::coin::TransferEvent',
        bcs: 'BwgJ',
      }),
    ]);
    expect(res.objectChanges).toHaveLength(1);
    expect(res.balanceChanges).toHaveLength(1);
    expect(res.transaction.data.sender).toBe(ADDRESS);
  });

  it('returns finalized FailedTransaction receipt immediately without waiting for timeout', async () => {
    const { dispatch } = createBridgeHarness();
    const getTransaction = jest.fn().mockResolvedValue({
      $kind: 'FailedTransaction',
      FailedTransaction: {
        digest: 'digest-exec-1',
        sender: ADDRESS,
        signatures: ['c2lnLWJ5dGVz'],
        epoch: '1342',
        transaction: { gasData: { owner: ADDRESS } },
        timestampMs: 1_700_000_000_500,
        checkpoint: '10001',
        status: {
          success: false,
          error: { $kind: 'Unknown', message: 'MoveAbort(0x2, 1)' },
        },
        effects: {
          lamportVersion: '8',
          unchangedConsensusObjects: [],
          transactionDigest: 'digest-exec-1',
          bcs: new Uint8Array([9, 9]),
          gasUsed: {
            computationCost: '100',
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
    const grpcClient = { getTransaction } as unknown as IOneKeySuiClient;

    jest.spyOn(vaultFactory, 'getVault').mockResolvedValue({
      waitPendingTransaction: (
        txId: string,
        options?: Parameters<IVaultSui['waitPendingTransaction']>[1],
      ) => waitPendingTransaction(grpcClient, txId, options, true, 5),
    } as unknown as IVaultSui);

    const res = await dispatch<{
      digest: string;
      effects: { status: { status: string; error: string } };
    }>('signAndExecuteTransactionBlock', {
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
      walletSerialize: '{}',
      blockSerialize: '{"version":2}',
      options: { showEffects: true },
    });

    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(res.digest).toBe('digest-exec-1');
    expect(res.effects.status).toEqual({
      status: 'failure',
      error: 'MoveAbort(0x2, 1)',
    });
  });
});
