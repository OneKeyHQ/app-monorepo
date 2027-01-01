import { createIntl } from 'react-intl';

import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
import ruCatalog from '@onekeyhq/shared/src/locale/json/ru.json';
import { TX_RISKY_LEVEL_SCAM } from '@onekeyhq/shared/src/walletConnect/constant';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import {
  EDecodedTxActionType,
  EDecodedTxStatus,
  type IDecodedTxTransferInfo,
} from '@onekeyhq/shared/types/tx';

import { buildHistoryActivityRow } from '../../Home/components/HomeHistoryListView/historyActivityRows';

import { filterReceiveHistory } from './receiveHistory';

jest.mock('@onekeyhq/kit/src/components/AddressInfo', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({}));
jest.mock('@onekeyhq/kit/src/components/TxAction/TxActionCommon', () => ({}));
jest.mock('@onekeyhq/kit/src/components/TxAction/TxActionSwapInfo', () => ({}));
jest.mock('@onekeyhq/kit/src/views/ApproveEditor', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/HistoryDetails/components/TxDetailsInfoItem',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

const intl = createIntl({
  locale: 'en-US',
  messages: enCatalog,
  onError: () => {},
});
const scope = {
  accountId: 'watch',
  networkId: 'tron--0x2b6653dc',
  isUtxo: false,
};
const token = { ...scope, tokenIdOnNetwork: 'TRXToken' };

function incoming(
  contract = token.tokenIdOnNetwork,
  override?: Partial<IDecodedTxTransferInfo>,
) {
  const asset = {
    from: 'sender',
    to: 'wallet',
    tokenIdOnNetwork: contract,
    amount: '20',
    symbol: 'USDT',
    icon: '',
    price: '1',
    isNative: !contract,
    ...override,
  };
  return {
    id: 'tx',
    decodedTx: {
      accountId: scope.accountId,
      networkId: scope.networkId,
      txid: 'tx',
      updatedAt: 1_800_000_000_000,
      status: EDecodedTxStatus.Confirmed,
      payload: { type: EOnChainHistoryTxType.Receive },
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: asset.from,
            to: asset.to,
            sends: [],
            receives: [asset],
          },
        },
      ],
    },
  } as unknown as IAccountHistoryTx;
}

function row(history: IAccountHistoryTx, receiveHistory = true) {
  return buildHistoryActivityRow({
    history,
    intl,
    tableLayout: false,
    receiveHistory,
    currency: '$',
    hideValue: false,
  }).row;
}

describe('Receive history', () => {
  it('ignores mismatched owners, networks and same-symbol contracts', () => {
    const valid = incoming();
    const other = incoming();
    other.decodedTx.accountId = 'other';
    const wrongChain = incoming();
    wrongChain.decodedTx.networkId = 'evm--1';
    const sameSymbol = incoming('trxToken');
    const native = incoming('');
    const txs = [other, wrongChain, valid, sameSymbol, native];
    expect(filterReceiveHistory(txs, token)).toEqual([valid]);
    expect(filterReceiveHistory(txs, scope)).toEqual([
      valid,
      sameSymbol,
      native,
    ]);
    expect(
      filterReceiveHistory(txs, { ...scope, tokenIdOnNetwork: '' }),
    ).toEqual([native]);
    expect(filterReceiveHistory([], scope)).toEqual([]);
  });

  it('matches EVM addresses regardless of checksum case but excludes sends and change', () => {
    const evm = incoming('0xAbCd');
    evm.decodedTx.networkId = 'evm--1';
    expect(
      filterReceiveHistory([evm], {
        ...scope,
        networkId: 'evm--1',
        tokenIdOnNetwork: '0xabcd',
      }),
    ).toEqual([evm]);
    const sent = incoming('');
    const transfer = sent.decodedTx.actions[0].assetTransfer;
    transfer?.sends.push({ ...transfer.receives[0], amount: '22' });
    sent.decodedTx.payload = {
      type: EOnChainHistoryTxType.Send,
      label: '',
      value: '2',
    };
    expect(filterReceiveHistory([sent], { ...scope, isUtxo: true })).toEqual(
      [],
    );
    expect(filterReceiveHistory([sent], scope)).toEqual([]);
  });

  it('checks the rendered transfer, ignoring change and outputs owned by others', () => {
    const valid = incoming('');
    const change = incoming('', { isChange: true });
    const other = incoming('', { isOwn: false });
    expect(
      filterReceiveHistory([valid, change, other], { ...scope, isUtxo: true }),
    ).toEqual([valid]);
    const different = incoming();
    different.decodedTx.outputActions = incoming('another').decodedTx.actions;
    expect(filterReceiveHistory([different], token)).toEqual([]);
  });

  it('keeps pending visibly separate, including a pending display status, and omits failures', () => {
    const pending = incoming();
    pending.decodedTx.status = EDecodedTxStatus.Pending;
    const unsettled = incoming();
    unsettled.displayStatus = EDecodedTxStatus.Pending;
    const failed = incoming();
    failed.decodedTx.status = EDecodedTxStatus.Failed;
    expect(filterReceiveHistory([failed, pending, unsettled], token)).toEqual([
      pending,
      unsettled,
    ]);
    for (const tx of [pending, unsettled]) {
      expect(row(tx).title).toBe(enCatalog['global.confirming']);
      expect(row(tx).amounts[0].tone).toBe('primary');
    }
    expect(row(pending, false).amounts[0].tone).toBe('positive');
    expect(row(incoming()).title).toBe(
      enCatalog.prime_payment_confirmed__label,
    );
    expect(row(incoming()).amounts[0].tone).toBe('positive');
  });

  it('retains the risk badge and removes positive emphasis when spam is not hidden', () => {
    const risky = incoming();
    risky.decodedTx.riskyLevel = TX_RISKY_LEVEL_SCAM;
    expect(row(risky).badges).toContainEqual(
      expect.objectContaining({ key: 'risk', tone: 'danger' }),
    );
    expect(row(risky).title).toBe(enCatalog['global.receive']);
    expect(row(risky).amounts[0].tone).toBe('primary');
  });

  it('does not emphasize unpriced tokens as confirmed payments', () => {
    const unknown = incoming('unknown', { price: '0' });
    expect(row(unknown).title).toBe(enCatalog['global.receive']);
    expect(row(unknown).amounts[0].tone).toBe('primary');
  });
});

describe('Receipt regression cases', () => {
  it.each(['Disperse', 'Execute', 'Send'])(
    'keeps incoming %s after confirmation, irrespective of its label',
    (type) => {
      const tx = incoming();
      tx.decodedTx.payload = {
        type: type as EOnChainHistoryTxType,
        value: '',
        label: type,
      };
      const transfer = tx.decodedTx.actions[0].assetTransfer;
      if (transfer) transfer.label = type;
      const pending = {
        ...tx,
        decodedTx: { ...tx.decodedTx, status: EDecodedTxStatus.Pending },
      };
      expect(filterReceiveHistory([pending], token)).toHaveLength(1);
      const [confirmed] = filterReceiveHistory([tx], token);
      expect(confirmed).toBeDefined();
      expect(row(confirmed).title).toBe(
        enCatalog.prime_payment_confirmed__label,
      );
    },
  );
  it('reads every action, renders the selected asset and rejects a send anywhere', () => {
    const tx = incoming('other', { symbol: 'USDC', amount: '5' });
    tx.decodedTx.actions.push(...incoming().decodedTx.actions);
    const [received] = filterReceiveHistory([tx], token);
    expect(received).toBeDefined();
    expect(row(received).amounts[0].text).toBe('+20 USDT');
    expect(tx.decodedTx.actions[0].assetTransfer?.receives[0].symbol).toBe(
      'USDC',
    );
    const sent = incoming().decodedTx.actions[0];
    const transfer = sent.assetTransfer;
    if (transfer) transfer.sends = transfer.receives.splice(0);
    tx.decodedTx.actions.push(sent);
    expect(filterReceiveHistory([tx], scope)).toHaveLength(0);
  });
  it('excludes non-UTXO mixed transfers, private transfers and failed statuses', () => {
    const privateTx = incoming();
    privateTx.decodedTx.extraInfo = {
      privacy: { kind: 'transfer', poolAddress: '0x1' },
    };
    const mixed = incoming();
    const transfer = mixed.decodedTx.actions[0].assetTransfer;
    if (transfer)
      transfer.sends = [
        { ...transfer.receives[0], tokenIdOnNetwork: 'another' },
      ];
    const failed = [
      EDecodedTxStatus.Failed,
      EDecodedTxStatus.Removed,
      EDecodedTxStatus.Dropped,
    ].map((status) => {
      const tx = incoming();
      tx.decodedTx.status = status;
      return tx;
    });
    expect(filterReceiveHistory([...failed, mixed, privateTx], token)).toEqual(
      [],
    );
  });
  it('keeps only owned UTXO income and excludes self transfers and change', () => {
    const tx = incoming('', { isOwn: true });
    const transfer = tx.decodedTx.actions[0].assetTransfer;
    const btc = { ...scope, isUtxo: true };
    if (transfer) transfer.sends = [{ ...transfer.receives[0], isOwn: false }];
    expect(filterReceiveHistory([tx], btc)).toHaveLength(1);
    if (transfer) transfer.sends[0].isOwn = true;
    expect(filterReceiveHistory([tx], btc)).toHaveLength(0);
  });
  it('uses one unsigned neutral pending amount without affecting ordinary history', () => {
    const tx = incoming();
    tx.decodedTx.status = EDecodedTxStatus.Pending;
    expect(row(tx).amounts[0]).toMatchObject({
      text: '20 USDT',
      tone: 'primary',
    });
    expect(row(tx, false).amounts[0]).toMatchObject({
      text: '+20 USDT',
      tone: 'positive',
    });
  });
  it('fits the pending state in narrow Russian rows', () => {
    const tx = incoming();
    tx.decodedTx.status = EDecodedTxStatus.Pending;
    const ru = createIntl({
      locale: 'ru',
      messages: ruCatalog,
      onError: () => {},
    });
    const russian = buildHistoryActivityRow({
      history: tx,
      intl: ru,
      tableLayout: false,
      receiveHistory: true,
      currency: '$',
      hideValue: false,
    }).row;
    expect(russian.title).toBe(ruCatalog['global.pending']);
  });
  it('distinguishes equal payments from the same sender within a minute', () => {
    const a = incoming();
    const b = incoming();
    b.id = 'tx2';
    b.decodedTx.txid = 'tx2';
    b.decodedTx.updatedAt = (a.decodedTx.updatedAt ?? 0) + 1000;
    expect(filterReceiveHistory([a, b], token)).toHaveLength(2);
    expect(row(a).description).not.toBe(row(b).description);
  });
});
