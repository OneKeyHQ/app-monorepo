import { Transaction } from '@mysten/sui/transactions';
import { normalizeSuiAddress } from '@mysten/sui/utils';
import { IInjectedProviderNames } from '@onekeyfe/cross-inpage-provider-types';

import { vaultFactory } from '../vaults/factory';
import Vault from '../vaults/impls/sui/Vault';

import ProviderApiSui from './ProviderApiSui';

import type { IOneKeySuiClient } from '../vaults/impls/sui/sdkSui/ClientSui';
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
    dispatch,
    openSignAndSendTransactionModal,
    openSignMessageModal,
  };
}

const legacyRequest = {
  account: { address: ADDRESS },
  chain: 'sui:mainnet',
  walletSerialize: '{}',
  blockSerialize: '{"version":2}',
  requestType: 'WaitForLocalExecution',
};

function createExecutionBridge(error?: string) {
  const digest = 'digest-exec-1';
  const execution = {
    digest,
    sender: ADDRESS,
    timestampMs: 1_700_000_000_000,
    checkpoint: '9999',
    epoch: '1340',
    signatures: ['c2lnLWJ5dGVz'],
    status: error
      ? { success: false, error: { $kind: 'Unknown', message: error } }
      : { success: true, error: null },
    effects: {
      transactionDigest: digest,
      bcs: Uint8Array.of(1, 2, 3, 4),
      gasUsed: {
        computationCost: '10',
        storageCost: '0',
        storageRebate: '0',
        nonRefundableStorageFee: '0',
      },
      lamportVersion: '1',
      changedObjects: [],
      unchangedConsensusObjects: [],
      dependencies: [],
    },
    transaction: {
      kind: { $kind: 'ProgrammableTransaction' },
      sender: ADDRESS,
      gasData: {
        owner: ADDRESS,
        price: '1000',
        budget: '1000000',
        payment: [],
      },
      inputs: [],
      commands: [],
    },
    events: [
      {
        packageId: '0x2',
        module: 'coin',
        sender: ADDRESS,
        eventType: '0x2::coin::TransferEvent',
        bcs: Uint8Array.of(7, 8, 9),
        json: {},
      },
    ],
    balanceChanges: [],
    objectTypes: {},
  };
  const kind = error ? 'FailedTransaction' : 'Transaction';
  const getTransaction = jest
    .fn()
    .mockResolvedValue({ $kind: kind, [kind]: execution });
  const vault = Object.create(Vault.prototype) as Vault;
  jest
    .spyOn(vault, 'getClient')
    .mockResolvedValue({ getTransaction } as unknown as IOneKeySuiClient);
  jest.spyOn(vaultFactory, 'getVault').mockResolvedValue(vault);
  return { ...createBridgeHarness(), getTransaction };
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
    const { dispatch, getTransaction, openSignAndSendTransactionModal } =
      createExecutionBridge();
    const tx = new Transaction();
    tx.setSender(ADDRESS);
    tx.transferObjects([tx.gas], RECIPIENT);
    const res = await dispatch('signAndExecuteTransaction', {
      transaction: await tx.toJSON(),
      account: { address: ADDRESS },
      chain: 'sui:mainnet',
    });
    expect(openSignAndSendTransactionModal).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledWith({
      digest: 'digest-exec-1',
      include: { effects: true },
    });
    expect(res).toMatchObject({
      digest: 'digest-exec-1',
      bytes: 'dHgtYnl0ZXM=',
      signature: 'c2lnLWJ5dGVz',
      rawEffects: [1, 2, 3, 4],
      effects: 'AQIDBA==',
    });
  });

  it('returns the requested legacy receipt through the JSON bridge', async () => {
    const { dispatch, getTransaction, openSignAndSendTransactionModal } =
      createExecutionBridge();
    const res = await dispatch('signAndExecuteTransactionBlock', {
      ...legacyRequest,
      options: {
        showObjectChanges: true,
        showEvents: true,
        showBalanceChanges: true,
        showInput: true,
      },
    });
    expect(openSignAndSendTransactionModal).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledWith({
      digest: 'digest-exec-1',
      include: {
        effects: true,
        transaction: true,
        objectTypes: true,
        events: true,
        balanceChanges: true,
      },
    });
    expect(res).toMatchObject({
      digest: 'digest-exec-1',
      effects: { status: { status: 'success' }, executedEpoch: '1340' },
      objectChanges: [],
      balanceChanges: [],
      transaction: { data: { sender: ADDRESS } },
      events: [
        {
          id: { txDigest: 'digest-exec-1', eventSeq: '0' },
          bcs: 'BwgJ',
          bcsEncoding: 'base64',
        },
      ],
    });
  });

  it('returns a finalized execution failure in one lookup', async () => {
    const { dispatch, getTransaction, openSignAndSendTransactionModal } =
      createExecutionBridge('MoveAbort(0x2, 1)');
    const res = await dispatch('signAndExecuteTransactionBlock', legacyRequest);
    expect(openSignAndSendTransactionModal).toHaveBeenCalledTimes(1);
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({
      digest: 'digest-exec-1',
      effects: { status: { status: 'failure', error: 'MoveAbort(0x2, 1)' } },
    });
  });
});
