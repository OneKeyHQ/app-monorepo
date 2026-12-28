/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.refreshExpiringUnsignedTx.test.ts

Approvals that are revoked together are built together and signed one after
another. A TRON tx is refused by the node once it is past its expiration, so a
revoke late in the list is built again shortly before its turn.
*/
import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { TRON_TX_EXPIRATION_TIME } from '@onekeyhq/shared/src/consts/chainConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { VaultBase } from '../../base/VaultBase';
import EvmVault from '../evm/Vault';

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
const owner = 'TOwnerAddressMixedCase1111111111111';
const spender = 'TSpenderAddressMixedCase1111111111';
const token = 'TTokenAddressMixedCase111111111111';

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

// What the tx does. Building it again keeps it and gets a new txID, on a
// later ref block and expiration.
const contract = [
  {
    type: 'TriggerSmartContract',
    parameter: {
      value: {
        owner_address: owner,
        contract_address: token,
        data: 'approve-zero',
      },
    },
  },
];
const encodedTxOf = (txID: string, expiration: number) =>
  ({ txID, raw_data: { contract, expiration } }) as unknown as IEncodedTxTron;

const STALE = encodedTxOf('stale-tx-id', 1000);
const BUILT = encodedTxOf('built-tx-id', 2000);
const FRESH = encodedTxOf('fresh-tx-id', 3000);

function setup() {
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
        return [FRESH];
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
          {},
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
