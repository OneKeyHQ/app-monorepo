/*
yarn jest packages/kit-bg/src/vaults/impls/xrp/Vault.test.ts

Covers the XRP LastLedgerSequence lifecycle around signing and pending history
(OK-70011): the stamp a tx is built with, the re-stamp right before signing,
the history record of the payload that was signed, and the dropped detection
for pending txs whose LastLedgerSequence passed without the ledger including
them, which the node has to prove for every ledger up to that one.
*/
import type { IEncodedTxXrp } from '@onekeyhq/core/src/chains/xrp/types';
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import type { IProxyRequestItem } from '@onekeyhq/shared/types/proxy';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

// eslint-disable-next-line import/first
import XrpVault from './Vault';

const NETWORK_ID = 'xrp--0';
const SENDER = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const RECIPIENT = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';

// A tx stamped for ledger 90000050 that reaches the node when ledger
// 90000084 is already validated: 34 ledgers too late.
const STALE_LAST_LEDGER_SEQUENCE = 90_000_050;
const VALIDATED_LEDGER_INDEX = 90_000_084;
const FRESH_LAST_LEDGER_SEQUENCE = VALIDATED_LEDGER_INDEX + 50;

type IProxyRequest = { networkId: string; body: IProxyRequestItem[] };

// The vault only reaches the network through the wallet proxy, so the proxy
// is the one boundary stubbed here. Each call takes the next queued answer.
function buildVault(...proxyAnswers: (unknown[] | Error)[]) {
  const vault = Object.create(XrpVault.prototype) as XrpVault;
  vault.networkId = NETWORK_ID;
  const sendProxyRequest = jest.fn<Promise<unknown[]>, [IProxyRequest]>();
  for (const answer of proxyAnswers) {
    if (answer instanceof Error) {
      sendProxyRequest.mockRejectedValueOnce(answer);
    } else {
      sendProxyRequest.mockResolvedValueOnce(answer);
    }
  }
  vault.backgroundApi = {
    serviceAccountProfile: { sendProxyRequest },
    // The wallet account a history tx is saved for.
    serviceAccount: {
      getAccountAddressForApi: async () => SENDER,
      getAccountXpub: async () => undefined,
    },
  } as unknown as XrpVault['backgroundApi'];
  return { vault, sendProxyRequest };
}

function buildEncodedTx(overrides: Partial<IEncodedTxXrp> = {}): IEncodedTxXrp {
  return {
    TransactionType: 'Payment',
    Account: SENDER,
    Amount: '1500000',
    Destination: RECIPIENT,
    Fee: '12',
    Flags: 0,
    Sequence: 88_000_001,
    LastLedgerSequence: STALE_LAST_LEDGER_SEQUENCE,
    ...overrides,
  };
}

// What the vault returns for a payment it built from transfersInfo.
function buildUnsignedTx(encodedTx: IEncodedTxXrp): IUnsignedTxPro {
  return {
    encodedTx,
    uuid: 'uuid-1',
    transfersInfo: [{ from: SENDER, to: RECIPIENT, amount: '1.5' }],
  } as IUnsignedTxPro;
}

// A payload a caller handed in ready-made, e.g. a swap provider's xrpTxData:
// it reaches the vault with no transfersInfo.
function buildCallerSuppliedUnsignedTx(
  encodedTx: IEncodedTxXrp,
): IUnsignedTxPro {
  return { encodedTx, uuid: 'uuid-1', swapInfo: {} } as IUnsignedTxPro;
}

// `signer` is the wallet account the send was saved for, which is the
// account whose key signed it.
function buildPendingTx({
  txid,
  encodedTx = buildEncodedTx(),
  signer = SENDER,
}: {
  txid: string;
  encodedTx?: IEncodedTxXrp;
  signer?: string;
}): IAccountHistoryTx {
  return {
    id: `${NETWORK_ID}_${txid}`,
    isLocalCreated: true,
    decodedTx: {
      txid,
      encodedTx,
      signer,
      status: EDecodedTxStatus.Pending,
      networkId: NETWORK_ID,
      accountId: 'hd-1--0',
    },
  } as unknown as IAccountHistoryTx;
}

const ledgerIndexRequest: IProxyRequest = {
  networkId: NETWORK_ID,
  body: [{ route: 'rpc', params: { method: 'getLedgerIndex', params: [] } }],
};

// Two questions per tx: the account as of the ledger before the searched
// range, then the tx itself within the range.
function expiryProofRequest(
  ...txs: { txid: string; lastLedgerSequence: number }[]
): IProxyRequest {
  return {
    networkId: NETWORK_ID,
    body: txs.flatMap(({ txid, lastLedgerSequence }) =>
      [
        {
          command: 'account_info',
          account: SENDER,
          ledger_index: lastLedgerSequence - 50,
        },
        {
          command: 'tx',
          transaction: txid,
          min_ledger: lastLedgerSequence - 49,
          max_ledger: lastLedgerSequence,
        },
      ].map((request) => ({
        route: 'rpc',
        params: { method: 'request', params: [request] },
      })),
    ),
  };
}

// What the proxy hands back for `account_info` as of a past ledger. The
// fixture tx spends Sequence 88000001.
const sequenceUnused = {
  result: {
    account_data: { Sequence: 88_000_001 },
    validated: true,
    status: 'success',
  },
};
const sequenceUsed = {
  result: {
    account_data: { Sequence: 88_000_002 },
    validated: true,
    status: 'success',
  },
};
const sequenceNotValidated = {
  result: {
    account_data: { Sequence: 88_000_001 },
    validated: false,
    status: 'success',
  },
};
const accountMissing = {
  result: { error: 'actNotFound', validated: true, status: 'error' },
};
const ledgerMissing = { result: { error: 'lgrNotFound', status: 'error' } };

// What the proxy hands back for a rippled `tx` lookup.
const neverIncluded = {
  result: { error: 'txnNotFound', searched_all: true, status: 'error' },
};
const notFoundWithGaps = {
  result: { error: 'txnNotFound', searched_all: false, status: 'error' },
};
const notFoundWithoutRange = {
  result: { error: 'txnNotFound', status: 'error' },
};
const included = {
  result: { hash: 'TX-INCLUDED', validated: true, status: 'success' },
};

describe('XrpVault.buildEncodedTx', () => {
  it('stamps LastLedgerSequence 50 ledgers past the validated ledger', async () => {
    const { vault, sendProxyRequest } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [buildEncodedTx({ LastLedgerSequence: FRESH_LAST_LEDGER_SEQUENCE })],
    );
    vault.getAccount = (async () => ({
      address: SENDER,
    })) as unknown as XrpVault['getAccount'];

    await vault.buildEncodedTx({
      transfersInfo: [
        { from: SENDER, to: RECIPIENT, amount: '1.5' },
      ] as Parameters<XrpVault['buildEncodedTx']>[0]['transfersInfo'],
    });

    expect(sendProxyRequest).toHaveBeenNthCalledWith(1, ledgerIndexRequest);
    const autofillRequest = sendProxyRequest.mock.calls[1][0];
    expect(autofillRequest.body[0].params.method).toBe('autofill');
    expect(autofillRequest.body[0].params.params[0]).toMatchObject({
      Amount: '1500000',
      Destination: RECIPIENT,
      LastLedgerSequence: FRESH_LAST_LEDGER_SEQUENCE,
    });
  });
});

describe('XrpVault.refreshUnsignedTxBeforeSign', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('re-stamps a stale LastLedgerSequence from the validated ledger', async () => {
    const { vault, sendProxyRequest } = buildVault([VALIDATED_LEDGER_INDEX]);
    const encodedTx = buildEncodedTx({ DestinationTag: 7 });
    const unsignedTx = buildUnsignedTx(encodedTx);

    const refreshed = await vault.refreshUnsignedTxBeforeSign(unsignedTx);

    expect(sendProxyRequest).toHaveBeenCalledWith(ledgerIndexRequest);
    expect(refreshed.encodedTx).toEqual({
      ...encodedTx,
      LastLedgerSequence: FRESH_LAST_LEDGER_SEQUENCE,
    });
    expect(refreshed.uuid).toBe('uuid-1');
    // The caller keeps its own copy for a later retry.
    expect(encodedTx.LastLedgerSequence).toBe(STALE_LAST_LEDGER_SEQUENCE);
  });

  it('keeps a LastLedgerSequence that already outlasts the fresh one', async () => {
    const { vault } = buildVault([VALIDATED_LEDGER_INDEX]);
    const unsignedTx = buildUnsignedTx(
      buildEncodedTx({ LastLedgerSequence: FRESH_LAST_LEDGER_SEQUENCE + 500 }),
    );

    expect(await vault.refreshUnsignedTxBeforeSign(unsignedTx)).toBe(
      unsignedTx,
    );
  });

  it('keeps the stale LastLedgerSequence of a payload the caller supplied and asks nothing', async () => {
    const { vault, sendProxyRequest } = buildVault([VALIDATED_LEDGER_INDEX]);
    const unsignedTx = buildCallerSuppliedUnsignedTx(buildEncodedTx());

    expect(await vault.refreshUnsignedTxBeforeSign(unsignedTx)).toBe(
      unsignedTx,
    );
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('leaves a tx without LastLedgerSequence untouched and asks nothing', async () => {
    const { vault, sendProxyRequest } = buildVault();
    const unsignedTx = buildUnsignedTx(
      buildEncodedTx({ LastLedgerSequence: undefined }),
    );

    expect(await vault.refreshUnsignedTxBeforeSign(unsignedTx)).toBe(
      unsignedTx,
    );
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('falls back to the original tx when the ledger lookup fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { vault } = buildVault(new Error('proxy down'));
    const unsignedTx = buildUnsignedTx(buildEncodedTx());

    expect(await vault.refreshUnsignedTxBeforeSign(unsignedTx)).toBe(
      unsignedTx,
    );
  });

  it('falls back to the original tx when the ledger index is malformed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { vault } = buildVault([{ unexpected: true }]);
    const unsignedTx = buildUnsignedTx(buildEncodedTx());

    expect(await vault.refreshUnsignedTxBeforeSign(unsignedTx)).toBe(
      unsignedTx,
    );
  });
});

describe('XrpVault.buildHistoryTx', () => {
  function buildDecodedTx(encodedTx: IEncodedTxXrp) {
    return {
      txid: 'TX-HISTORY',
      encodedTx,
      status: EDecodedTxStatus.Pending,
      networkId: NETWORK_ID,
      accountId: 'hd-1--0',
    } as unknown as Parameters<XrpVault['buildHistoryTx']>[0]['decodedTx'];
  }

  it('persists the re-stamped payload the keyring signed', async () => {
    const { vault } = buildVault([VALIDATED_LEDGER_INDEX]);
    const original = buildEncodedTx();
    const refreshed = await vault.refreshUnsignedTxBeforeSign(
      buildUnsignedTx(original),
    );
    const signedTx: ISignedTxPro = {
      txid: 'TX-HISTORY',
      rawTx: '1200',
      encodedTx: refreshed.encodedTx,
    };

    const historyTx = await vault.buildHistoryTx({
      decodedTx: buildDecodedTx(original),
      signedTx,
      isSigner: true,
      isLocalCreated: true,
    });

    expect(
      (historyTx.decodedTx.encodedTx as IEncodedTxXrp).LastLedgerSequence,
    ).toBe(FRESH_LAST_LEDGER_SEQUENCE);
  });

  it('keeps the decoded payload when the signed tx carries none', async () => {
    const { vault } = buildVault();
    const original = buildEncodedTx();

    const historyTx = await vault.buildHistoryTx({
      decodedTx: buildDecodedTx(original),
      signedTx: { txid: 'TX-HISTORY', rawTx: '1200', encodedTx: null },
      isSigner: true,
      isLocalCreated: true,
    });

    expect(historyTx.decodedTx.encodedTx).toBe(original);
  });

  // getDroppedPendingTxs only judges a tx whose payload account is the saved
  // signer, so a send saved here has to carry the wallet account as signer.
  it('saves a send that getDroppedPendingTxs can judge', async () => {
    const { vault } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, neverIncluded],
    );
    const encodedTx = buildEncodedTx();

    const historyTx = await vault.buildHistoryTx({
      decodedTx: buildDecodedTx(encodedTx),
      signedTx: { txid: 'TX-HISTORY', rawTx: '1200', encodedTx },
      isSigner: true,
      isLocalCreated: true,
    });

    expect(historyTx.decodedTx.signer).toBe(SENDER);
    expect(
      await vault.getDroppedPendingTxs({ pendingTxs: [historyTx] }),
    ).toEqual([historyTx]);
  });
});

describe('XrpVault.getDroppedPendingTxs', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('drops an expired pending tx the ledger never included', async () => {
    const { vault, sendProxyRequest } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, neverIncluded],
    );
    const expired = buildPendingTx({ txid: 'TX-EXPIRED' });

    const dropped = await vault.getDroppedPendingTxs({ pendingTxs: [expired] });

    expect(sendProxyRequest).toHaveBeenNthCalledWith(1, ledgerIndexRequest);
    expect(sendProxyRequest).toHaveBeenNthCalledWith(
      2,
      expiryProofRequest({
        txid: 'TX-EXPIRED',
        lastLedgerSequence: STALE_LAST_LEDGER_SEQUENCE,
      }),
    );
    expect(dropped).toEqual([expired]);
  });

  it('keeps a pending tx whose LastLedgerSequence has not passed, without looking it up', async () => {
    const { vault, sendProxyRequest } = buildVault([VALIDATED_LEDGER_INDEX]);
    const inFlight = buildPendingTx({
      txid: 'TX-IN-FLIGHT',
      encodedTx: buildEncodedTx({ LastLedgerSequence: VALIDATED_LEDGER_INDEX }),
    });

    const dropped = await vault.getDroppedPendingTxs({
      pendingTxs: [inFlight],
    });

    expect(dropped).toEqual([]);
    expect(sendProxyRequest).toHaveBeenCalledTimes(1);
  });

  it('keeps an expired pending tx the ledger did include', async () => {
    const { vault } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, included],
    );

    const dropped = await vault.getDroppedPendingTxs({
      pendingTxs: [buildPendingTx({ txid: 'TX-INCLUDED' })],
    });

    expect(dropped).toEqual([]);
  });

  it.each([
    [
      'the node is missing some ledgers of the range',
      sequenceUnused,
      notFoundWithGaps,
    ],
    [
      'the node does not say what it searched',
      sequenceUnused,
      notFoundWithoutRange,
    ],
    ['the lookup answer is malformed', sequenceUnused, { unexpected: true }],
    // A payload whose builder gave it a longer life than the range can have
    // settled in a ledger before it, where a node that no longer holds that
    // ledger finds nothing.
    [
      'its sequence was spent before the searched range',
      sequenceUsed,
      neverIncluded,
    ],
    [
      'the account did not exist before the searched range',
      accountMissing,
      neverIncluded,
    ],
    [
      'the node no longer holds the ledger before the range',
      ledgerMissing,
      neverIncluded,
    ],
    [
      'the account state is not from a validated ledger',
      sequenceNotValidated,
      neverIncluded,
    ],
    ['the account answer is malformed', { unexpected: true }, neverIncluded],
  ])(
    'keeps an expired pending tx when %s',
    async (_description, accountAnswer, lookupAnswer) => {
      const { vault } = buildVault(
        [VALIDATED_LEDGER_INDEX],
        [accountAnswer, lookupAnswer],
      );

      const dropped = await vault.getDroppedPendingTxs({
        pendingTxs: [buildPendingTx({ txid: 'TX-UNSURE' })],
      });

      expect(dropped).toEqual([]);
    },
  );

  it('looks up every expired tx in one request and keeps the answers aligned', async () => {
    const { vault, sendProxyRequest } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, included, sequenceUnused, neverIncluded],
    );
    const landed = buildPendingTx({ txid: 'TX-LANDED' });
    const inFlight = buildPendingTx({
      txid: 'TX-IN-FLIGHT',
      encodedTx: buildEncodedTx({
        LastLedgerSequence: FRESH_LAST_LEDGER_SEQUENCE,
      }),
    });
    const expired = buildPendingTx({
      txid: 'TX-EXPIRED',
      encodedTx: buildEncodedTx({
        LastLedgerSequence: STALE_LAST_LEDGER_SEQUENCE - 5,
      }),
    });

    const dropped = await vault.getDroppedPendingTxs({
      pendingTxs: [landed, inFlight, expired],
    });

    expect(sendProxyRequest).toHaveBeenNthCalledWith(
      2,
      expiryProofRequest(
        {
          txid: 'TX-LANDED',
          lastLedgerSequence: STALE_LAST_LEDGER_SEQUENCE,
        },
        {
          txid: 'TX-EXPIRED',
          lastLedgerSequence: STALE_LAST_LEDGER_SEQUENCE - 5,
        },
      ),
    );
    expect(dropped).toEqual([expired]);
  });

  it('asks nothing for pending txs that carry no LastLedgerSequence, sequence or txid', async () => {
    const { vault, sendProxyRequest } = buildVault();

    const dropped = await vault.getDroppedPendingTxs({
      pendingTxs: [
        buildPendingTx({
          txid: 'TX-NO-EXPIRY',
          encodedTx: buildEncodedTx({ LastLedgerSequence: undefined }),
        }),
        buildPendingTx({ txid: '' }),
        // A tx that spends a ticket carries Sequence 0.
        buildPendingTx({
          txid: 'TX-TICKET',
          encodedTx: buildEncodedTx({ Sequence: 0 }),
        }),
        // null, not undefined: undefined would take the fixture's default.
        buildPendingTx({
          txid: 'TX-NO-PAYLOAD',
          encodedTx: null as unknown as IEncodedTxXrp,
        }),
      ],
    });

    expect(dropped).toEqual([]);
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  // A hardware keyring signs with the wallet path whatever Account a
  // caller-supplied payload names, so the Sequence of that account says
  // nothing about the tx that was signed.
  it('asks nothing for a pending tx whose payload names an account other than its signer', async () => {
    const { vault, sendProxyRequest } = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, neverIncluded, sequenceUnused, neverIncluded],
    );

    const dropped = await vault.getDroppedPendingTxs({
      pendingTxs: [
        buildPendingTx({
          txid: 'TX-OTHER-ACCOUNT',
          encodedTx: buildEncodedTx({ Account: RECIPIENT }),
        }),
        buildPendingTx({ txid: 'TX-NO-SIGNER', signer: '' }),
      ],
    });

    expect(dropped).toEqual([]);
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('keeps every pending tx when a request fails or answers short', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const pendingTxs = [
      buildPendingTx({ txid: 'TX-A' }),
      buildPendingTx({ txid: 'TX-B' }),
    ];
    const ledgerLookupDown = buildVault(new Error('proxy down'));
    const txLookupDown = buildVault(
      [VALIDATED_LEDGER_INDEX],
      new Error('proxy down'),
    );
    const shortAnswer = buildVault(
      [VALIDATED_LEDGER_INDEX],
      [sequenceUnused, neverIncluded, sequenceUnused],
    );

    expect(
      await ledgerLookupDown.vault.getDroppedPendingTxs({ pendingTxs }),
    ).toEqual([]);
    expect(
      await txLookupDown.vault.getDroppedPendingTxs({ pendingTxs }),
    ).toEqual([]);
    expect(
      await shortAnswer.vault.getDroppedPendingTxs({ pendingTxs }),
    ).toEqual([]);
  });
});
