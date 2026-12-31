/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.refreshExpiringUnsignedTx.test.ts

Approvals that are revoked together are built together and signed one after
another. A TRON tx is refused by the node once it is past its expiration, so a
revoke late in the list is built again shortly before its turn.
*/
import TronWeb from 'tronweb';

import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_TX_EXPIRATION_TIME,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { VaultBase } from '../../base/VaultBase';
import EvmVault from '../evm/Vault';

import { encodeTronContractCallData } from './bulkSendUtils';
import VaultTron from './Vault';

import type { IApproveInfo } from '../../types';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const accountId = "hd-1--m/44'/195'/0'/0/0";
const networkId = 'tron--0x2b6653dc';
// Placeholder addresses.
const addressOf = (byte: string) =>
  TronWeb.utils.address.fromHex(`41${byte.repeat(20)}`);
const owner = addressOf('11');
const spender = addressOf('22');
const token = addressOf('33');
const stranger = addressOf('44');

const approveInfo: IApproveInfo = {
  owner,
  spender,
  amount: '0',
  tokenInfo: {
    address: token,
    decimals: 6,
    isNative: false,
    name: 'Test Token',
    symbol: 'TT',
  },
};

type ITronCall = {
  owner_address: string;
  contract_address: string;
  data: string;
  call_value?: number;
};
const approveData = (to: string, amount: string) =>
  encodeTronContractCallData({
    methodSignature: 'approve(address,uint256)',
    parameters: [
      { type: 'address', value: to },
      { type: 'uint256', value: amount },
    ],
  });

// A tx as the node hands it out: consistent in itself, so its raw_data_hex
// and txID follow its fields, also when `change` made it do something else.
// Building it again keeps what it does and gets a new txID, on a later
// expiration.
function encodedTxOf(
  expiration: number,
  change?: (call: ITronCall, rawData: { fee_limit: number }) => void,
) {
  const call: ITronCall = {
    owner_address: TronWeb.utils.address.toHex(owner),
    contract_address: TronWeb.utils.address.toHex(token),
    data: approveData(spender, '0'),
  };
  const transaction = {
    visible: false,
    txID: '',
    raw_data_hex: '',
    raw_data: {
      ref_block_bytes: '876b',
      ref_block_hash: '9da843b197f44c6c',
      expiration,
      timestamp: 1_796_199_258_952,
      fee_limit: TRON_DEFAULT_FEE_LIMIT,
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
            value: call,
          },
        },
      ],
    },
  };
  change?.(call, transaction.raw_data);
  const pb = TronWeb.utils.transaction.txJsonToPb(transaction);
  transaction.raw_data_hex = TronWeb.utils.transaction.txPbToRawDataHex(pb);
  transaction.txID = TronWeb.utils.transaction.txPbToTxID(pb).slice(2);
  return transaction as unknown as IEncodedTxTron;
}

const STALE = encodedTxOf(1_796_199_918_000);
const BUILT = encodedTxOf(1_796_199_978_000);
const FRESH = encodedTxOf(1_796_200_518_000);

function setup(fresh: IEncodedTxTron = FRESH) {
  const sendProxyRequest = jest.fn(
    async ({
      body,
    }: {
      body: { params: { method: string; params: unknown[] } }[];
    }) => {
      const { method } = body[0].params;
      if (method === 'transactionBuilder.triggerSmartContract') {
        return [{ result: { result: true }, transaction: BUILT }];
      }
      if (method === 'transactionBuilder.extendExpiration') {
        return [fresh];
      }
      throw new OneKeyLocalError(`unexpected proxy call: ${method}`);
    },
  );
  const vault = Object.assign(Object.create(VaultTron.prototype) as VaultTron, {
    accountId,
    networkId,
    backgroundApi: { serviceAccountProfile: { sendProxyRequest } },
  });
  return { vault, sendProxyRequest };
}

const revokeTx = (): IUnsignedTxPro =>
  ({
    uuid: 'revoke-uuid-1',
    accountId,
    networkId,
    indexedAccountId: 'hd-1--0',
    encodedTx: STALE,
    approveInfo,
    transfersInfo: [],
  }) as unknown as IUnsignedTxPro;

describe('VaultTron.refreshExpiringUnsignedTx', () => {
  it('builds a revoke again from its approveInfo', async () => {
    const { vault, sendProxyRequest } = setup();

    const refreshed = await vault.refreshExpiringUnsignedTx({
      unsignedTx: revokeTx(),
    });

    expect(refreshed.encodedTx).toBe(FRESH);
    const calls = sendProxyRequest.mock.calls.map(
      ([{ body }]) => body[0].params,
    );
    expect(calls).toEqual([
      {
        method: 'transactionBuilder.triggerSmartContract',
        params: [
          token,
          'approve(address,uint256)',
          { feeLimit: TRON_DEFAULT_FEE_LIMIT },
          [
            { type: 'address', value: spender },
            { type: 'uint256', value: '0x0' },
          ],
          owner,
        ],
      },
      {
        method: 'transactionBuilder.extendExpiration',
        params: [BUILT, TRON_TX_EXPIRATION_TIME],
      },
    ]);
  });

  // The uuid is what a free energy sign-in offer, the revoke list's status
  // and an earlier broadcast of this tx are found by.
  it('keeps everything else of the tx, the uuid first of all', async () => {
    const { vault } = setup();
    const unsignedTx = revokeTx();

    const refreshed = await vault.refreshExpiringUnsignedTx({ unsignedTx });

    expect(refreshed).toEqual({ ...unsignedTx, encodedTx: FRESH });
    expect(refreshed.uuid).toBe('revoke-uuid-1');
    expect(refreshed.accountId).toBe(accountId);
    expect(refreshed.networkId).toBe(networkId);
    expect(refreshed.approveInfo).toBe(approveInfo);
    // The tx that was handed in is left as it was.
    expect(unsignedTx.encodedTx).toBe(STALE);
  });

  // The wallet proxy builds the tx and a software wallet signs its txID as
  // it comes: what comes back has to be the revoke that was asked for.
  it.each<[string, string, Parameters<typeof encodedTxOf>[1]]>([
    [
      'approves another spender',
      'call data',
      (call) => {
        call.data = approveData(stranger, '0');
      },
    ],
    [
      'grants an allowance instead of taking it away',
      'call data',
      (call) => {
        call.data = approveData(spender, '1000000');
      },
    ],
    [
      'is another call on the token',
      'call data',
      (call) => {
        call.data = encodeTronContractCallData({
          methodSignature: 'transfer(address,uint256)',
          parameters: [
            { type: 'address', value: stranger },
            { type: 'uint256', value: '1000000' },
          ],
        });
      },
    ],
    [
      'calls another contract',
      'contract address',
      (call) => {
        call.contract_address = TronWeb.utils.address.toHex(stranger);
      },
    ],
    [
      'is sent by another account',
      'sender',
      (call) => {
        call.owner_address = TronWeb.utils.address.toHex(stranger);
      },
    ],
    [
      'carries TRX along',
      'amount',
      (call) => {
        call.call_value = 1_000_000;
      },
    ],
    [
      'may burn more than the fee limit that was asked for',
      'fee limit',
      (_, rawData) => {
        rawData.fee_limit = TRON_DEFAULT_FEE_LIMIT * 10;
      },
    ],
  ])('refuses a tx that %s', async (_, mismatch, change) => {
    const { vault } = setup(encodedTxOf(1_796_200_518_000, change));

    await expect(
      vault.refreshExpiringUnsignedTx({ unsignedTx: revokeTx() }),
    ).rejects.toThrow(
      `The transaction built by the server does not match the request: ${mismatch}`,
    );
  });

  it('checks an approval of the whole balance the same way', async () => {
    const maxApproveInfo = { ...approveInfo, isMax: true };
    const maxApproveTx = encodedTxOf(1_796_200_518_000, (call) => {
      call.data = approveData(spender, `0x${'f'.repeat(64)}`);
    });

    await expect(
      setup(maxApproveTx).vault.buildEncodedTx({ approveInfo: maxApproveInfo }),
    ).resolves.toBe(maxApproveTx);
    // The revoke of it is not what was asked for.
    await expect(
      setup().vault.buildEncodedTx({ approveInfo: maxApproveInfo }),
    ).rejects.toThrow('does not match the request: call data');
  });

  it('leaves a tx that is no approve as it is', async () => {
    const { vault, sendProxyRequest } = setup();
    const transferTx = {
      ...revokeTx(),
      approveInfo: undefined,
      transfersInfo: [{ from: owner, to: spender, amount: '1' }],
    } as unknown as IUnsignedTxPro;

    await expect(
      vault.refreshExpiringUnsignedTx({ unsignedTx: transferTx }),
    ).resolves.toBe(transferTx);
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('fails when the node cannot build the revoke, so the caller decides', async () => {
    const { vault, sendProxyRequest } = setup();
    sendProxyRequest.mockRejectedValueOnce(new Error('network'));

    await expect(
      vault.refreshExpiringUnsignedTx({ unsignedTx: revokeTx() }),
    ).rejects.toThrow('network');
  });

  // OK-67168: a retry of a tx whose earlier attempt was signed sends that
  // stored payload again instead of signing a second tx. A refreshed revoke
  // has another txID and still does the same, so it is such a retry and not a
  // different request.
  it('is still the same request for a retry after an earlier signed attempt', async () => {
    const { vault } = setup();
    const refreshed = await vault.refreshExpiringUnsignedTx({
      unsignedTx: revokeTx(),
    });
    const earlierSigned = {
      txid: STALE.txID,
      rawTx: JSON.stringify({ ...STALE, signature: ['sig'] }),
    } as unknown as ISignedTxPro;

    await expect(
      vault.isUnsignedTxConflictingWithSignedTx({
        unsignedTx: refreshed,
        signedTx: earlierSigned,
      }),
    ).resolves.toBe(false);
  });
});

describe('refreshExpiringUnsignedTx on networks whose txs do not expire', () => {
  it('returns the very same tx by default', async () => {
    const vault = Object.create(VaultBase.prototype) as VaultBase;
    const unsignedTx = {
      uuid: 'evm-revoke-1',
      nonce: 7,
      encodedTx: { to: '0xtoken', data: '0x095ea7b3' },
      approveInfo,
    } as unknown as IUnsignedTxPro;
    const snapshot = JSON.stringify(unsignedTx);

    await expect(vault.refreshExpiringUnsignedTx({ unsignedTx })).resolves.toBe(
      unsignedTx,
    );
    expect(JSON.stringify(unsignedTx)).toBe(snapshot);
  });

  it('is not overridden for EVM', () => {
    expect(Object.getOwnPropertyNames(EvmVault.prototype)).not.toContain(
      'refreshExpiringUnsignedTx',
    );
    expect(Object.getOwnPropertyNames(VaultBase.prototype)).toContain(
      'refreshExpiringUnsignedTx',
    );
  });
});
