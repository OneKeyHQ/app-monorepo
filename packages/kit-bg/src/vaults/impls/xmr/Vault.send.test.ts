// cspell:ignore piconero randMult
/* eslint-disable import/first */

jest.mock('../../../dbs/local/localDbInstance');

import type { IXmrRuntimeApi } from '@onekeyhq/core/src/chains/xmr/sdkXmrRuntime';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { setLocalWalletRemoteConfigs } from '../../localWallet/remoteConfig';
import { getViewingKeyFingerprint } from '../../localWallet/viewingKeyFingerprint';

import Vault from './Vault';

import type { IEncodedTxXmr } from './types';

// The send path's handoffs (fee carrier, broadcast payload, confirmed amount);
// the cryptography is tested in the Rust runtime.

const ACCOUNT_ID = "hd-1--m/44'/128'/0'";
const VIEWING_KEY = 'aa:bb';
const VK_FP = getViewingKeyFingerprint({
  networkId: 'xmr--0',
  viewingKey: VIEWING_KEY,
});
const privacyChainKeys = {
  getKey: async () => ({
    networkId: 'xmr--0',
    vkFp: VK_FP,
    sealed: { format: 'plain', value: VIEWING_KEY },
  }),
};
const PRIMARY =
  '468bCTr2Sa9AR2hJ4aBuQu4JkQtLWx6qe6NZWxW7wkcCVG7rLxNagUPdcsB4DJZi3t5TY8grqUfmaW38vHxQimo9SV2g7TZ';
const RECIPIENT =
  '4AdUndXHHZ6cfufTMvppY6JwXNouMBzSkbLYfpAV5Usx3skxNgYeYTRj5UzqtReoS44qo9mtmXCqY45DJ852K5Jv2684Rge';

type IFakeRuntime = IXmrRuntimeApi & {
  prepared: {
    maxSend: boolean;
    recipientsJson: string;
  }[];
};

const LIVE_TIP = 3_767_827;
const PRIVACY_EPOCH = '01'.repeat(8);

function createVault(options?: {
  prepare?: (args: { maxSend: boolean }) => Record<string, unknown>;
  broadcast?: () => Promise<string>;
  recordXmrSent?: () => Promise<void>;
}) {
  const prepared: IFakeRuntime['prepared'] = [];
  const state = {
    intent: 'on',
    epoch: PRIVACY_EPOCH,
    appliedEpoch: PRIVACY_EPOCH,
  };
  const addSwapHistoryItem = jest.fn(async () => ({ durable: true }));

  const runtime = {
    prepared,
    listAccounts: () =>
      JSON.stringify({ items: [{ accountId: 7, uuid: VK_FP }] }),
    chainTip: async () => JSON.stringify({ height: 3_767_827 }),
    prepareTransaction: async (
      _accountId: string,
      recipientsJson: string,
      maxSend: boolean,
    ) => {
      prepared.push({ maxSend, recipientsJson });
      const requested = (
        JSON.parse(recipientsJson) as { amountAtomic: string }[]
      )[0].amountAtomic;
      return JSON.stringify({
        signableHex: 'aabb',
        feeAtomic: '30000000',
        amountAtomic: maxSend ? '970000000' : requested,
        changeAtomic: maxSend ? '0' : '5000000',
        inputCount: 2,
        ...options?.prepare?.({ maxSend }),
      });
    },
    verifyTransaction: jest.fn(async () => undefined),
    verifySignedTransaction: jest.fn(async () => 'deadbeef'),
    broadcastTransaction:
      options?.broadcast ??
      (async () => JSON.stringify({ txid: 'deadbeef', sizeBytes: 1500 })),
  } as unknown as IFakeRuntime;

  const vault = Object.assign(Object.create(Vault.prototype) as Vault, {
    accountId: ACCOUNT_ID,
    networkId: 'xmr--0',
    backgroundApi: {
      serviceCustomRpc: {
        ensureLocalWalletRemoteConfigLoaded: jest.fn(async () => undefined),
      },
      serviceSwap: { addSwapHistoryItem },
      simpleDb: {
        privacyChainKeys,
        privacyChainState: { getXmrAccountState: async () => ({ ...state }) },
        privacyChainXmrSent: {
          recordXmrSent: jest.fn(
            options?.recordXmrSent ?? (async () => undefined),
          ),
        },
      },
      serviceToken: {
        getNativeToken: async () => ({
          address: '',
          name: 'Monero',
          symbol: 'XMR',
          logoURI: '',
        }),
      },
    },
  });

  jest.spyOn(vault, 'getXmrRuntimeApi').mockResolvedValue(runtime);
  jest.spyOn(vault, 'getLocalWalletCapability').mockReturnValue({
    syncPolicy: { sendMaxBlocksLeft: 100 },
    getSyncProgress: async () => ({
      isBackfillComplete: true,
      backfillScannedHeight: LIVE_TIP,
      backfillTargetHeight: LIVE_TIP,
      tipScannedHeight: LIVE_TIP,
      chainTip: LIVE_TIP,
      tipLag: 0,
    }),
  } as never);
  jest.spyOn(vault, 'getAccount').mockResolvedValue({
    address: PRIMARY,
  } as never);
  jest.spyOn(vault, 'getNetwork').mockResolvedValue({
    decimals: 12,
    symbol: 'XMR',
    isTestnet: false,
    feeMeta: { decimals: 12, symbol: 'XMR' },
  } as never);
  jest.spyOn(vault, 'validateAddress').mockImplementation(async (address) => ({
    isValid: address.startsWith('4'),
    normalizedAddress: address,
    displayAddress: address,
  }));
  jest
    .spyOn(vault, 'buildTxTransferAssetAction')
    .mockImplementation(async ({ transfers }) => ({ transfers }) as never);

  return { vault, runtime, state, addSwapHistoryItem };
}

afterEach(() => {
  jest.restoreAllMocks();
  setLocalWalletRemoteConfigs({});
});

describe('xmr send: building', () => {
  it('uses localized insufficient balance copy when unlocked funds are insufficient', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(runtime, 'prepareTransaction').mockRejectedValue(
      new Error(
        JSON.stringify({
          code: 'TRANSACTION_BUILD_ERROR',
          params: { reason: 'insufficientUnlockedFunds' },
        }),
      ),
    );
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [
          { from: PRIMARY, to: RECIPIENT, amount: '0.00000000054724' },
        ],
        transferPayload: { isMaxSend: true },
      } as never),
    ).rejects.toMatchObject({
      key: ETranslations.send_error_insufficient_balance,
      info: { token: 'XMR' },
      message: ETranslations.send_error_insufficient_balance,
    });
  });

  it('maps runtime not-enough-funds details and tiny zero amounts to user-facing errors', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(runtime, 'prepareTransaction').mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          code: 'TRANSACTION_BUILD_ERROR',
          params: {},
          detail: 'not enough funds (inputs 547, necessary_fee 30000000)',
        }),
      ),
    );
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [
          { from: PRIMARY, to: RECIPIENT, amount: '0.00000000054724' },
        ],
        transferPayload: { isMaxSend: true },
      } as never),
    ).rejects.toMatchObject({
      key: ETranslations.send_error_insufficient_balance,
      info: { token: 'XMR' },
      message: ETranslations.send_error_insufficient_balance,
    });

    jest.spyOn(runtime, 'prepareTransaction').mockRejectedValueOnce(
      new Error(
        JSON.stringify({
          code: 'INVALID_REQUEST',
          params: {
            field: 'recipient.amountAtomic',
            reason: 'mustBePositive',
          },
        }),
      ),
    );
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [
          { from: PRIMARY, to: RECIPIENT, amount: '0.0000000000005' },
        ],
        transferPayload: { isMaxSend: true },
      } as never),
    ).rejects.toMatchObject({
      key: ETranslations.send_amount_too_small,
      message: ETranslations.send_amount_too_small,
    });
  });

  it('words a runtime Worker that never started', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(runtime, 'prepareTransaction').mockRejectedValue(
      Object.assign(new Error('xmr worker: handshake timed out'), {
        data: { privacyChainRuntimeFailure: 'handshake' },
      }),
    );
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_runtime_unavailable__msg);
  });

  it('refuses a recipient that is not a Monero address on this network', async () => {
    const { vault } = createVault();
    await expect(
      vault.buildEncodedTx({
        transfersInfo: [{ from: PRIMARY, to: '9notmainnet', amount: '1' }],
      } as never),
    ).rejects.toThrow(/address_invalid|Invalid address/);
  });

  it.each([{ memo: '=:ETH.ETH:0xabc' }, { opReturn: '=:ETH.ETH:0xabc' }])(
    'refuses a swap route instruction it cannot carry (%o)',
    async (instruction) => {
      const { vault } = createVault();
      await expect(
        vault.buildEncodedTx({
          transfersInfo: [
            { from: PRIMARY, to: RECIPIENT, amount: '1', ...instruction },
          ],
        } as never),
      ).rejects.toThrow(/route instructions are not supported/);
    },
  );

  it('refuses a batch rather than silently sending only the first transfer', async () => {
    const { vault } = createVault();
    await expect(
      vault.buildEncodedTx({
        transfersInfo: [
          { from: PRIMARY, to: RECIPIENT, amount: '1' },
          { from: PRIMARY, to: RECIPIENT, amount: '2' },
        ],
      } as never),
    ).rejects.toThrow(/Batch transfer/);
  });

  it('carries the amount as an integer string of piconero', async () => {
    const { vault } = createVault();
    const encodedTx = await vault.buildEncodedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
    } as never);
    expect(encodedTx.amountAtomic).toBe('100000000');
  });
});

// Cake Wallet refuses to build while 100 or more blocks are left to scan.
describe('xmr send waits for the wallet to catch up', () => {
  it('loads a persisted server disable before building from a caught-up scan', async () => {
    const { vault, runtime } = createVault();
    jest
      .mocked(
        vault.backgroundApi.serviceCustomRpc
          .ensureLocalWalletRemoteConfigLoaded,
      )
      .mockImplementation(async () => {
        setLocalWalletRemoteConfigs({ 'xmr--0': { privacyDisabled: true } });
      });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).rejects.toThrow(ETranslations.global_not_available);
    expect(runtime.prepared).toHaveLength(0);
  });

  function withProgress(
    vault: Vault,
    {
      backfill = 0,
      tipLag,
      displayTip = LIVE_TIP,
      scanning = true,
    }: {
      backfill?: number;
      tipLag: number;
      displayTip?: number;
      scanning?: boolean;
    },
  ) {
    jest.spyOn(vault, 'getLocalWalletCapability').mockReturnValue({
      syncPolicy: { sendMaxBlocksLeft: 100 },
      getSyncProgress: async () =>
        scanning
          ? {
              isBackfillComplete: backfill === 0,
              backfillScannedHeight: 2_000_000 - backfill,
              backfillTargetHeight: 2_000_000,
              tipScannedHeight: displayTip - tipLag,
              chainTip: displayTip,
              tipLag,
            }
          : undefined,
    } as never);
  }

  // Scanning off still leaves the account's outputs in the runtime, frozen
  // at the height it stopped; building from them would pick spent ones.
  it('refuses while scanning is off', async () => {
    const { vault } = createVault();
    withProgress(vault, { tipLag: 0, scanning: false });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).rejects.toMatchObject({ code: 'XMR_NOT_SYNCED' });
  });

  // A paused chain stops refreshing the display tip, so progress reads
  // "caught up" against a tip that is long past.
  it('measures the lag against the live tip, not the display tip', async () => {
    const { vault } = createVault();
    withProgress(vault, { tipLag: 0, displayTip: LIVE_TIP - 500 });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).rejects.toMatchObject({ code: 'XMR_NOT_SYNCED' });
  });

  it('refuses while far behind the node', async () => {
    const { vault } = createVault();
    withProgress(vault, { tipLag: 150 });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).rejects.toMatchObject({ code: 'XMR_NOT_SYNCED' });
  });

  it('counts unfinished backfill together with the tip lag', async () => {
    const { vault } = createVault();
    withProgress(vault, { backfill: 60, tipLag: 40 });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).rejects.toMatchObject({ code: 'XMR_NOT_SYNCED' });
  });

  it('checks a rebuild from a saved request too', async () => {
    const { vault, runtime } = createVault();
    const first = (
      await vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never)
    ).encodedTx as IEncodedTxXmr;
    withProgress(vault, { tipLag: 150 });
    await expect(
      vault.buildUnsignedTx({ encodedTx: first } as never),
    ).rejects.toMatchObject({ code: 'XMR_NOT_SYNCED' });
    expect(runtime.prepared).toHaveLength(1);
  });

  it('builds once fewer than 100 blocks are left', async () => {
    const { vault } = createVault();
    withProgress(vault, { tipLag: 50 });
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.0001' }],
      } as never),
    ).resolves.toMatchObject({ encodedTx: { amountAtomic: '100000000' } });
  });
});

describe('xmr send: the fee comes from the built transaction', () => {
  it('attaches the runtime fee and the built transaction', async () => {
    const { vault, runtime } = createVault();
    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
    } as never);
    const encodedTx = unsignedTx.encodedTx as IEncodedTxXmr;

    expect(encodedTx.feeAtomic).toBe('30000000');
    expect(encodedTx.signableHex).toBe('aabb');
    expect(encodedTx.inputCount).toBe(2);
    expect(encodedTx.chainTip).toBe(3_767_827);
    expect(runtime.verifyTransaction).not.toHaveBeenCalled();
  });

  it('reports that fee and nothing else, rather than estimating one', async () => {
    const { vault } = createVault();
    const fee = await vault.estimateFee({
      encodedTx: { feeAtomic: '30000000' } as IEncodedTxXmr,
    } as never);
    expect(fee.data.data.feeUTXO?.[0].feeValue).toBe('0.00003');
  });

  it('refuses to report a fee before the transaction exists', async () => {
    const { vault } = createVault();
    await expect(
      vault.estimateFee({ encodedTx: { amountAtomic: '1' } } as never),
    ).rejects.toThrow(/not been built/);
  });

  it('shows the fee and amount on the decoded transaction', async () => {
    const { vault } = createVault();
    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
    } as never);
    const decoded = await vault.buildDecodedTx({ unsignedTx } as never);
    expect(decoded.totalFeeInNative).toBe('0.00003');
    expect(decoded.nativeAmountValue).toBe('1000000000');
  });

  it('snapshots the confirmed payment before awaiting metadata', async () => {
    const { vault } = createVault();
    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
    } as never);
    const encodedTx = unsignedTx.encodedTx as IEncodedTxXmr;
    const pending = vault.buildDecodedTx({ unsignedTx });
    encodedTx.to = 'changed-recipient';
    encodedTx.amount = '2';
    encodedTx.amountAtomic = '2000000000000';
    const decoded = await pending;
    expect(decoded.nativeAmountValue).toBe('1000000000');
    expect(decoded.to).toBe(RECIPIENT);
    expect(decoded.encodedTx).not.toBe(encodedTx);
  });
});

describe('xmr send: max', () => {
  it('takes the resolved amount back from the runtime', async () => {
    const { vault, runtime } = createVault();
    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '1' }],
      transferPayload: { isMaxSend: true },
    } as never);
    const encodedTx = unsignedTx.encodedTx as IEncodedTxXmr;

    expect(runtime.prepared[0].maxSend).toBe(true);
    expect(encodedTx.amountAtomic).toBe('970000000');
    expect(encodedTx.amount).toBe('0.00097');
  });
});

const broadcastEncodedTx: IEncodedTxXmr = {
  privacyEpoch: PRIVACY_EPOCH,
  from: PRIMARY,
  to: RECIPIENT,
  amount: '1',
  amountAtomic: '1000000000000',
  feeAtomic: '30000000',
  changeAtomic: '500000000000',
  inputCount: 2,
  priority: 'normal',
  signableHex: 'aabb',
  chainTip: LIVE_TIP,
};

describe('xmr swap: preview Max', () => {
  it('returns the amount after the local fee and no transaction plan', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
    await expect(vault.previewSwapMaxAmount(PRIMARY)).resolves.toBe('0.00097');
    expect(runtime.prepared).toEqual([
      {
        maxSend: true,
        recipientsJson: stringUtils.stableStringify([
          { address: PRIMARY, amountAtomic: '0' },
        ]),
      },
    ]);
    expect(runtime.verifyTransaction).not.toHaveBeenCalled();
  });

  it('refuses a different account address or a pending send before planning', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(true);
    await expect(vault.previewSwapMaxAmount(RECIPIENT)).rejects.toThrow(
      ETranslations.privacy_error_review_expired__msg,
    );
    await expect(vault.previewSwapMaxAmount(PRIMARY)).rejects.toThrow(
      ETranslations.privacy_error_pending_send__msg,
    );
    expect(runtime.prepared).toEqual([]);
  });

  it.each([{ feeAtomic: '0' }, { changeAtomic: '1' }])(
    'rejects a preview with inconsistent fee or change: %j',
    async (fields) => {
      const { vault } = createVault({ prepare: () => fields });
      jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
      await expect(vault.previewSwapMaxAmount(PRIMARY)).rejects.toThrow(
        ETranslations.privacy_error_build_failed__msg,
      );
    },
  );
});

describe('xmr swap: check an exact payment before review', () => {
  it('prepares the fixed amount without returning a transaction', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
    await expect(
      vault.checkSwapPaymentWithFee(PRIMARY, '970000000'),
    ).resolves.toBeUndefined();
    expect(runtime.prepared).toEqual([
      {
        maxSend: false,
        recipientsJson: stringUtils.stableStringify([
          { address: PRIMARY, amountAtomic: '970000000' },
        ]),
      },
    ]);
    expect(runtime.verifyTransaction).not.toHaveBeenCalled();
  });

  it('reports insufficient balance when the exact payment leaves too little for the fee', async () => {
    const { vault, runtime } = createVault();
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
    jest.spyOn(runtime, 'prepareTransaction').mockRejectedValue(
      new Error(
        JSON.stringify({
          code: 'TRANSACTION_BUILD_ERROR',
          params: { reason: 'insufficientUnlockedFunds' },
        }),
      ),
    );
    await expect(
      vault.checkSwapPaymentWithFee(PRIMARY, '999999999'),
    ).rejects.toMatchObject({
      key: ETranslations.send_error_insufficient_balance,
    });
  });
});

describe('xmr send: broadcast', () => {
  it('refuses a swap whose order expires while the signed transaction is verified', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime } = createVault({ broadcast });
    jest
      .mocked(runtime.verifySignedTransaction)
      .mockImplementation(async () => {
        now.mockReturnValue(2000);
        return 'deadbeef';
      });
    await expect(
      vault.broadcastTransaction({
        reviewQuoteValidUntil: 2000,
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toMatchObject({
      data: { definitelyNotSubmitted: true },
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it.each(['accepted', undefined] as const)(
    'records a swap before returning a successful broadcast (%s)',
    async (broadcast) => {
      const { vault, addSwapHistoryItem } = createVault({
        broadcast: async () => JSON.stringify({ txid: 'deadbeef', broadcast }),
      });
      jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
      const pendingHistoryItem = {
        status: ESwapTxHistoryStatus.PENDING,
        txInfo: {
          sender: PRIMARY,
          receiver: RECIPIENT,
          gasFeeFiatValue: '0.01',
        },
        swapInfo: { orderId: 'service-order' },
        ctx: { rocketXOrderId: 'provider-order' },
      };
      await expect(
        vault.broadcastTransaction({
          signedTx: {
            txid: 'deadbeef',
            rawTx: '00ff',
            encodedTx: broadcastEncodedTx,
            swapInfo: { xmrPendingHistoryItem: pendingHistoryItem },
          },
        } as never),
      ).resolves.toMatchObject({ txid: 'deadbeef' });
      expect(addSwapHistoryItem).toHaveBeenCalledWith({
        ...pendingHistoryItem,
        txInfo: {
          ...pendingHistoryItem.txInfo,
          txId: 'deadbeef',
          gasFeeInNative: '0.00003',
        },
        date: { created: expect.any(Number), updated: expect.any(Number) },
      });
    },
  );

  it('refuses to fund a swap if another send is now pending', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault } = createVault({ broadcast });
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(true);
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
          swapInfo: {},
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_pending_send__msg);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('blocks a saved send after the server disables privacy', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault } = createVault({ broadcast });
    setLocalWalletRemoteConfigs({ 'xmr--0': { privacyDisabled: true } });
    await expect(
      vault.buildUnsignedTx({ encodedTx: broadcastEncodedTx } as never),
    ).rejects.toThrow(ETranslations.global_not_available);
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow(ETranslations.global_not_available);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('rejects a reviewed draft after a same-value delete and re-enable', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, state } = createVault({ broadcast });
    state.epoch = '02'.repeat(8);
    state.appliedEpoch = state.epoch;
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_review_expired__msg);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('cannot prepare or broadcast while the saved target is awaiting runtime preparation', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime, state } = createVault({ broadcast });
    state.appliedEpoch = '03'.repeat(8);
    await expect(
      vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_review_expired__msg);
    expect(runtime.prepared).toHaveLength(0);
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_review_expired__msg);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('does not broadcast when signed transaction verification fails', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime } = createVault({ broadcast });
    jest
      .mocked(runtime.verifySignedTransaction)
      .mockRejectedValue(new Error('signed output mismatch'));
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow('signed output mismatch');
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('does not broadcast when the verified transaction id differs', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime } = createVault({ broadcast });
    jest.mocked(runtime.verifySignedTransaction).mockResolvedValue('cafebabe');
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow('unexpected transaction id before broadcast');
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('does not broadcast through an older runtime without signed verification', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime } = createVault({ broadcast });
    Reflect.deleteProperty(runtime, 'verifySignedTransaction');
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
        },
      } as never),
    ).rejects.toThrow();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('rejects malformed bookkeeping amounts before verifying or broadcasting', async () => {
    const broadcast = jest.fn(async () => JSON.stringify({ txid: 'deadbeef' }));
    const { vault, runtime } = createVault({ broadcast });
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: { ...broadcastEncodedTx, changeAtomic: '01' },
        },
      } as never),
    ).rejects.toThrow('invalid transaction review');
    expect(runtime.verifySignedTransaction).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('rebuilds from scratch when the review is opened again', async () => {
    const { vault, runtime } = createVault();
    const first = (
      await vault.buildUnsignedTx({
        transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
      } as never)
    ).encodedTx as IEncodedTxXmr;

    await vault.buildUnsignedTx({
      encodedTx: first,
    } as never);

    expect(runtime.prepared).toHaveLength(2);
  });

  // A lost reply may mean the node has it; releasing inputs could double spend.
  it('reports an unknown outcome when the broadcast call itself is lost', async () => {
    const { vault } = createVault({
      broadcast: () => Promise.reject(new Error('socket closed')),
    });
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: {
            ...broadcastEncodedTx,
            signableHex: 'aabb',
            chainTip: 3_767_827,
          } as IEncodedTxXmr,
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_broadcast_unknown__msg);
  });

  // Fails like BTC; the message asks to check history, where the runtime
  // keeps the tx pending under the recipient recorded at signing.
  it('fails on an unknown network outcome', async () => {
    const { vault } = createVault({
      broadcast: async () =>
        JSON.stringify({
          txid: 'deadbeef',
          sizeBytes: 1500,
          broadcast: 'unknown',
          error: { code: 'NETWORK_ERROR' },
        }),
    });
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: {
            ...broadcastEncodedTx,
            signableHex: 'aabb',
            chainTip: 3_767_827,
          } as IEncodedTxXmr,
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_broadcast_unknown__msg);
  });

  it.each([
    [
      'unknown outcome',
      async () => JSON.stringify({ txid: 'deadbeef', broadcast: 'unknown' }),
    ],
    ['lost worker reply', () => Promise.reject(new Error('socket closed'))],
  ])('persists a pending swap order on %s', async (_outcome, broadcast) => {
    const { vault, addSwapHistoryItem } = createVault({
      broadcast,
    });
    jest.spyOn(vault, 'xmrHasPendingSend').mockResolvedValue(false);
    const pendingHistoryItem = {
      status: ESwapTxHistoryStatus.PENDING,
      txInfo: { sender: PRIMARY, receiver: RECIPIENT },
      swapInfo: { orderId: 'service-order' },
      ctx: { rocketXOrderId: 'provider-order' },
    };
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: broadcastEncodedTx,
          swapInfo: { xmrPendingHistoryItem: pendingHistoryItem },
        },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_broadcast_unknown__msg);
    expect(addSwapHistoryItem).toHaveBeenCalledWith({
      ...pendingHistoryItem,
      txInfo: {
        ...pendingHistoryItem.txInfo,
        txId: 'deadbeef',
        gasFeeInNative: '0.00003',
      },
      date: { created: expect.any(Number), updated: expect.any(Number) },
    });
  });

  // The pending row needs the amount, and the total its change (wallet2
  // counts it, locked, until the send is mined).
  it('hands the runtime amount plus fee and the change for the pending row', async () => {
    const broadcast = jest.fn(async () =>
      JSON.stringify({ txid: 'deadbeef', sizeBytes: 1500 }),
    );
    const { vault, runtime } = createVault({ broadcast });
    await vault.broadcastTransaction({
      signedTx: {
        txid: 'deadbeef',
        rawTx: '00ff',
        encodedTx: {
          ...broadcastEncodedTx,
          signableHex: 'aabb',
          chainTip: 3_767_827,
          amountAtomic: '1000000000000',
          feeAtomic: '30000000',
          changeAtomic: '500000000000',
        } as IEncodedTxXmr,
      },
    } as never);
    const reviewJson = stringUtils.stableStringify({
      network: 'mainnet',
      fromAddress: PRIMARY,
      toAddress: RECIPIENT,
      amountAtomic: '1000000000000',
      feeAtomic: '30000000',
      changeAtomic: '500000000000',
      isMaxSend: false,
    });
    expect(runtime.verifySignedTransaction).toHaveBeenCalledWith(
      'aabb',
      reviewJson,
      '00ff',
    );
    expect(
      jest.mocked(runtime.verifySignedTransaction).mock.invocationCallOrder[0],
    ).toBeLessThan(broadcast.mock.invocationCallOrder[0]);
    expect(broadcast).toHaveBeenCalledWith(
      expect.anything(),
      '00ff',
      '3767827',
      '1000030000000',
      '500000000000',
      'aabb',
      reviewJson,
    );
  });

  it('rejects a broadcast that returns a different transaction id', async () => {
    const { vault } = createVault({
      broadcast: async () => JSON.stringify({ txid: 'cafebabe' }),
    });
    await expect(
      vault.broadcastTransaction({
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: {
            ...broadcastEncodedTx,
            signableHex: 'aabb',
            chainTip: 3_767_827,
          } as IEncodedTxXmr,
        },
      } as never),
    ).rejects.toThrow(/unexpected transaction id/);
  });

  // Recorded at signing; a broadcast never rewrites the record.
  it('leaves the sent record alone', async () => {
    const { vault } = createVault();
    await vault.broadcastTransaction({
      signedTx: {
        txid: 'deadbeef',
        rawTx: '00ff',
        encodedTx: broadcastEncodedTx,
      },
    } as never);
    expect(
      vault.backgroundApi.simpleDb.privacyChainXmrSent.recordXmrSent,
    ).not.toHaveBeenCalled();
  });

  // customRpcEnabled routes a saved node's sends here; the base class would
  // throw NotImplemented.
  it('broadcasts through the runtime when a custom node is set', async () => {
    const broadcast = jest.fn(async () =>
      JSON.stringify({ txid: 'deadbeef', sizeBytes: 1500 }),
    );
    const { vault } = createVault({ broadcast });
    await expect(
      vault.broadcastTransactionFromCustomRpc({
        customRpcInfo: { rpc: 'https://node.example' },
        signedTx: {
          txid: 'deadbeef',
          rawTx: '00ff',
          encodedTx: {
            ...broadcastEncodedTx,
            to: RECIPIENT,
            signableHex: 'aabb',
            chainTip: 3_767_827,
          } as IEncodedTxXmr,
        },
      } as never),
    ).resolves.toMatchObject({ txid: 'deadbeef' });
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it('refuses to broadcast something that was never prepared', async () => {
    const { vault } = createVault();
    await expect(
      vault.broadcastTransaction({
        signedTx: { txid: '', rawTx: '00ff', encodedTx: {} },
      } as never),
    ).rejects.toThrow(ETranslations.privacy_error_review_expired__msg);
  });
});

describe('xmr send: signing records the send', () => {
  const TX_KEYS = { txKey: '22'.repeat(32), additionalTxKeys: [] };

  function withKeyring(vault: Vault, xmrSentTxKeys: unknown = TX_KEYS) {
    const signTransaction = jest.fn(async () => ({
      txid: 'deadbeef',
      rawTx: '00ff',
      encodedTx: broadcastEncodedTx,
      xmrSentTxKeys,
    }));
    Object.assign(vault, { keyring: { signTransaction } });
    return signTransaction;
  }

  const sign = (vault: Vault) =>
    vault.signTransaction({
      unsignedTx: { encodedTx: broadcastEncodedTx },
    } as never);

  it('refuses the old confirmation page before asking the keyring to sign', async () => {
    const { vault } = createVault();
    const signTransaction = withKeyring(vault);
    setLocalWalletRemoteConfigs({ 'xmr--0': { privacyDisabled: true } });
    await expect(sign(vault)).rejects.toThrow(
      ETranslations.global_not_available,
    );
    expect(signTransaction).not.toHaveBeenCalled();
  });

  // The chain never names the recipient; this record is the only place it lives.
  it('records who was paid and the tx keys before returning the signed tx', async () => {
    const { vault } = createVault();
    withKeyring(vault);
    const signed = await sign(vault);

    expect(
      vault.backgroundApi.simpleDb.privacyChainXmrSent.recordXmrSent,
    ).toHaveBeenCalledWith({
      accountId: ACCOUNT_ID,
      txid: 'deadbeef',
      recipient: RECIPIENT,
      amountAtomic: '1000000000000',
      feeAtomic: '30000000',
      txKeys: TX_KEYS,
    });
    // The signed tx reaches the UI and the broadcast retry store.
    expect(signed).not.toHaveProperty('xmrSentTxKeys');
    expect(signed).toMatchObject({ txid: 'deadbeef', rawTx: '00ff' });
  });

  it('records a device send with its sealed keys', async () => {
    const device = {
      salt: '11'.repeat(32),
      randMult: '12'.repeat(32),
      txEncKeys: 'ab'.repeat(76),
      txPrefixHash: '56'.repeat(32),
    };
    const { vault } = createVault();
    withKeyring(vault, { device });
    await expect(sign(vault)).resolves.not.toHaveProperty('xmrSentTxKeys');
    expect(
      vault.backgroundApi.simpleDb.privacyChainXmrSent.recordXmrSent,
    ).toHaveBeenCalledWith(expect.objectContaining({ txKeys: { device } }));
  });

  // Nothing has left the device yet; a send without its record must not go on.
  it('fails when the record cannot be written', async () => {
    const { vault } = createVault({
      recordXmrSent: () => Promise.reject(new Error('disk full')),
    });
    withKeyring(vault);
    await expect(sign(vault)).rejects.toThrow('disk full');
  });

  it('writes nothing once the review expired', async () => {
    const { vault, state } = createVault();
    withKeyring(vault);
    state.epoch = '02'.repeat(8);
    await expect(sign(vault)).rejects.toThrow(
      ETranslations.privacy_error_review_expired__msg,
    );
    expect(
      vault.backgroundApi.simpleDb.privacyChainXmrSent.recordXmrSent,
    ).not.toHaveBeenCalled();
  });
});

describe('xmr send: nothing is adjustable after review', () => {
  // `signableHex` is the transaction; a later fee/amount edit would diverge from it.
  it('returns the reviewed transaction unchanged', async () => {
    const { vault } = createVault();
    const unsignedTx = await vault.buildUnsignedTx({
      transfersInfo: [{ from: PRIMARY, to: RECIPIENT, amount: '0.001' }],
    } as never);
    await expect(
      vault.updateUnsignedTx({
        unsignedTx,
        feeInfo: { feeUTXO: { feeValue: '99' } },
      } as never),
    ).resolves.toBe(unsignedTx);
  });
});
