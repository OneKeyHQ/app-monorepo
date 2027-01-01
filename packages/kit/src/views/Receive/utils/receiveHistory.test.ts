import { createIntl } from 'react-intl';

import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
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
    expect(filterReceiveHistory(txs, token, intl)).toEqual([valid]);
    expect(filterReceiveHistory(txs, scope, intl)).toEqual([
      valid,
      sameSymbol,
      native,
    ]);
    expect(
      filterReceiveHistory(txs, { ...scope, tokenIdOnNetwork: '' }, intl),
    ).toEqual([native]);
    expect(filterReceiveHistory([], scope, intl)).toEqual([]);
  });

  it('matches EVM addresses regardless of checksum case but excludes sends and change', () => {
    const evm = incoming('0xAbCd');
    evm.decodedTx.networkId = 'evm--1';
    expect(
      filterReceiveHistory(
        [evm],
        { ...scope, networkId: 'evm--1', tokenIdOnNetwork: '0xabcd' },
        intl,
      ),
    ).toEqual([evm]);
    const sent = incoming('');
    const transfer = sent.decodedTx.actions[0].assetTransfer;
    transfer?.sends.push({ ...transfer.receives[0], amount: '22' });
    sent.decodedTx.payload = {
      type: EOnChainHistoryTxType.Send,
      label: '',
      value: '2',
    };
    expect(
      filterReceiveHistory([sent], { ...scope, isUtxo: true }, intl),
    ).toEqual([]);
    expect(filterReceiveHistory([sent], scope, intl)).toEqual([]);
  });

  it('checks the rendered transfer, ignoring change and outputs owned by others', () => {
    const valid = incoming('');
    const change = incoming('', { isChange: true });
    const other = incoming('', { isOwn: false });
    expect(
      filterReceiveHistory(
        [valid, change, other],
        { ...scope, isUtxo: true },
        intl,
      ),
    ).toEqual([valid]);
    const different = incoming();
    different.decodedTx.outputActions = incoming('another').decodedTx.actions;
    expect(filterReceiveHistory([different], token, intl)).toEqual([]);
  });

  it('keeps pending visibly separate, including a pending display status, and omits failures', () => {
    const pending = incoming();
    pending.decodedTx.status = EDecodedTxStatus.Pending;
    const unsettled = incoming();
    unsettled.displayStatus = EDecodedTxStatus.Pending;
    const failed = incoming();
    failed.decodedTx.status = EDecodedTxStatus.Failed;
    expect(
      filterReceiveHistory([failed, pending, unsettled], token, intl),
    ).toEqual([pending, unsettled]);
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
