import { createIntl } from 'react-intl';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';
import ruCatalog from '@onekeyhq/shared/src/locale/json/ru.json';
import zhCatalog from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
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

// The screenshot and Core Text fixtures below use the shipping font.
// Jest normally substitutes Inter regardless of the installed font files.
jest.mock('@onekeyhq/components/src/hocs/Provider/fonts/brandFont', () => ({
  ...jest.requireActual<object>(
    '@onekeyhq/components/src/hocs/Provider/fonts/brandFont',
  ),
  BRAND_FONT_SOURCE: 'private',
}));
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

function transferOf(tx: IAccountHistoryTx) {
  const transfer = tx.decodedTx.actions[0].assetTransfer;
  if (!transfer) throw new OneKeyLocalError('Expected transfer in fixture');
  return transfer;
}

function row(
  history: IAccountHistoryTx,
  receiveHistory = true,
  compactReceipt = true,
  receiptWidth = 390,
) {
  return buildHistoryActivityRow({
    history,
    intl,
    tableLayout: false,
    receiveHistory,
    compactReceipt,
    receiptWidth,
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

  it.each(['0', undefined])(
    'distinguishes no price (%s) from a tiny quoted value',
    (price) => {
      const unknown = incoming('unknown', { price });
      expect(row(unknown).title).toBe(enCatalog.prime_payment_confirmed__label);
      expect(row(unknown).amounts[0].tone).toBe('primary');
      expect(row(unknown).amounts[1]).toEqual({
        key: 'secondary',
        tone: 'secondary',
        text: enCatalog['wallet.price_unavailable'],
      });
      expect(row(unknown, false).amounts[1]?.text).not.toBe(
        enCatalog['wallet.price_unavailable'],
      );
      const tiny = incoming('quoted', { amount: '0.001' });
      expect(row(tiny).amounts[1]).toEqual(row(tiny, false).amounts[1]);
      expect(row(tiny).amounts[0].tone).toBe('positive');
      unknown.decodedTx.riskyLevel = TX_RISKY_LEVEL_SCAM;
      expect(row(unknown).title).toBe(enCatalog['global.receive']);
    },
  );
});

describe('Unpriced receipts in network history', () => {
  const confirmed = enCatalog.prime_payment_confirmed__label;
  const networkRow = (history: IAccountHistoryTx) =>
    buildHistoryActivityRow({
      history,
      intl,
      receiveHistory: true,
      compactReceipt: true,
      receiptWidth: 390,
      getUnpricedTokenTitle: (id: string) =>
        id === 'official' ? undefined : 'Verify token',
      tableLayout: false,
      currency: '$',
      hideValue: false,
    }).row;

  it.each([
    ['09', '0xfa4e000000000000000000000000000000000000', '0'],
    [
      'N20 without cached config',
      '0xdac17f958d2ee523a2206206994597c13d831ec7',
      undefined,
    ],
  ] as const)(
    '%s asks to check identity without changing the transfer',
    (_, contract, price) => {
      const tx = incoming(contract, { price, amount: '100', symbol: 'USDT' });
      tx.decodedTx.networkId = 'evm--1';
      const [receipt] = filterReceiveHistory([tx], {
        ...scope,
        networkId: 'evm--1',
      });
      const result = networkRow(receipt);
      expect(result.title).toBe('Verify token');
      expect(result.amounts).toEqual(row(receipt).amounts);
      expect(result.amounts[0]).toMatchObject({
        text: '+100 USDT',
        tone: 'primary',
      });
      expect(result.amounts[1].text).toBe(
        enCatalog['wallet.price_unavailable'],
      );
      expect(tx.decodedTx.status).toBe(EDecodedTxStatus.Confirmed);
      expect(row(tx, false).title).toBe(enCatalog['global.receive']);
    },
  );

  it('keeps N20 confirmed when viewing the specific USDT contract', () => {
    const tokenIdOnNetwork = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const tx = incoming(tokenIdOnNetwork, { price: undefined, amount: '100' });
    tx.decodedTx.networkId = 'evm--1';
    const [receipt] = filterReceiveHistory([tx], {
      ...scope,
      networkId: 'evm--1',
      tokenIdOnNetwork,
    });
    expect(row(receipt).title).toBe(confirmed);
  });

  it('preserves known contracts, native assets, priced assets and contract-scoped KUSDT', () => {
    expect(networkRow(incoming('official', { price: undefined })).title).toBe(
      confirmed,
    );
    expect(networkRow(incoming('', { price: '0' })).title).toBe(confirmed);
    expect(
      networkRow(incoming('coin', { price: '0', isNative: true })).title,
    ).toBe(confirmed);
    expect(networkRow(incoming()).title).toBe(confirmed);
    const tx = incoming('KUSDT', { symbol: 'KUSDT', price: undefined });
    tx.decodedTx.networkId = 'kaspa--kaspa';
    const [receipt] = filterReceiveHistory([tx], {
      ...scope,
      networkId: tx.decodedTx.networkId,
      tokenIdOnNetwork: 'KUSDT',
    });
    expect(row(receipt).title).toBe(confirmed);
    expect(networkRow(receipt).title).toBe('Verify token');
  });

  it('preserves pending, risk badges and multi-asset summaries', () => {
    const pending = incoming('token', { price: '0' });
    pending.decodedTx.status = EDecodedTxStatus.Pending;
    const risky = incoming('token', { price: '0' });
    risky.decodedTx.riskyLevel = TX_RISKY_LEVEL_SCAM;
    const multi = incoming('token', { price: '0' });
    transferOf(multi).receives.push({
      ...transferOf(multi).receives[0],
      symbol: 'USDC',
      tokenIdOnNetwork: 'second',
    });
    expect(networkRow(pending).title).toBe(enCatalog['global.confirming']);
    expect(networkRow(risky).badges).toContainEqual(
      expect.objectContaining({ key: 'risk' }),
    );
    expect(networkRow(multi).title).toBe(confirmed);
    for (const tx of [pending, risky, multi]) {
      expect(networkRow(tx)).toEqual(row(tx));
    }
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
    expect(russian.title).toBe(ruCatalog['global.confirming']);
    expect(russian.style?.title?.lines).toBe(2);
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

describe('Receipt amounts and direction', () => {
  it.each(['0.470229', '0.52797'])(
    'excludes Cardano contract calls paying %s ADA without type or input ownership',
    (amount) => {
      const tx = incoming('policyAGIX', {
        symbol: 'AGIX',
        amount: '200.0000003',
      });
      tx.decodedTx.networkId = 'ada--0';
      tx.decodedTx.payload = undefined;
      const leg = transferOf(tx);
      leg.sends.push({
        ...leg.receives[0],
        isNative: true,
        symbol: 'ADA',
        tokenIdOnNetwork: '',
        amount,
      });
      const ada = { ...scope, networkId: 'ada--0', isUtxo: true };
      expect(filterReceiveHistory([tx], ada)).toEqual([]);
      expect(
        filterReceiveHistory([tx], { ...ada, tokenIdOnNetwork: 'policyAGIX' }),
      ).toEqual([]);
    },
  );

  it('counts a signed Alephium token spend in a contract interaction', () => {
    const tx = incoming('', { symbol: 'ALPH', amount: '7.836815424011296294' });
    tx.decodedTx.networkId = 'alph--mainnet';
    tx.decodedTx.payload = undefined;
    const leg = transferOf(tx);
    leg.sends.push({
      ...leg.receives[0],
      isNative: false,
      symbol: 'USDC',
      tokenIdOnNetwork: 'usdc',
      amount: '-0.39689',
    });
    expect(
      filterReceiveHistory([tx], { ...scope, networkId: 'alph--mainnet' }),
    ).toEqual([]);
  });

  it('uses the absolute value of an incidental spend for comparison', () => {
    const tx = incoming();
    const leg = transferOf(tx);
    leg.sends.push({
      ...leg.receives[0],
      tokenIdOnNetwork: 'other',
      amount: '-21',
    });
    expect(filterReceiveHistory([tx], scope)).toEqual([]);
  });

  it.each(['KUSDT', ''])(
    'counts a Kaspa self-transfer despite isOwn=false (%s)',
    (contract) => {
      const tx = incoming(contract, { isOwn: false, from: 'kaspa:wallet' });
      tx.decodedTx.networkId = 'kaspa--kaspa';
      tx.decodedTx.owner = 'kaspa:wallet';
      const leg = transferOf(tx);
      leg.sends.push({ ...leg.receives[0] });
      const kaspa = { ...scope, networkId: 'kaspa--kaspa' };
      expect(filterReceiveHistory([tx], kaspa)).toEqual([]);
      leg.sends[0].from = 'kaspa:payer';
      expect(filterReceiveHistory([tx], kaspa)).toHaveLength(1);
    },
  );

  it('accepts Kaspa tokens despite the UTXO-only ownership flag', () => {
    const tx = incoming('KUSDT', {
      isOwn: false,
      amount: '2',
      symbol: 'KUSDT',
    });
    tx.decodedTx.networkId = 'kaspa--kaspa';
    const kaspa = { ...scope, networkId: tx.decodedTx.networkId };
    expect(filterReceiveHistory([tx], kaspa)).toEqual([tx]);
    const [receipt] = filterReceiveHistory([tx], {
      ...kaspa,
      tokenIdOnNetwork: 'KUSDT',
    });
    expect(row(receipt).amounts[0].text).toBe('+2 KUSDT');
  });
  it.each(['combined', 'split', 'multiple'])(
    'uses the matching Cardano outputs, not nativeAmount (%s)',
    (shape) => {
      const tx = incoming('policyT', {
        symbol: 'T',
        isOwn: true,
        amount: shape === 'multiple' ? '0.004' : '0.01',
      });
      const leg = transferOf(tx);
      const ada = {
        ...leg.receives[0],
        isNative: true,
        tokenIdOnNetwork: '',
        symbol: 'ADA',
        amount: '2',
      };
      if (shape === 'multiple')
        leg.receives.push({ ...leg.receives[0], amount: '0.006' });
      if (shape !== 'split') leg.receives.unshift(ada);
      leg.sends.push({ ...ada, isOwn: false, amount: '50' });
      tx.decodedTx.networkId = 'ada--0';
      tx.decodedTx.nativeAmount = '2';
      const adaScope = { ...scope, networkId: 'ada--0', isUtxo: true };
      const amount = (id: string) => {
        const [history] = filterReceiveHistory([tx], {
          ...adaScope,
          tokenIdOnNetwork: id,
        });
        return buildHistoryActivityRow({
          history,
          intl,
          receiveHistory: true,
          tableLayout: false,
          isUTXO: true,
          hideValue: false,
          currency: '$',
        }).row.amounts[0].text;
      };
      expect(amount('policyT')).toBe('+0.01 T');
      if (shape !== 'split') expect(amount('')).toBe('+2 ADA');
      expect(leg.sends).toHaveLength(1);
    },
  );
  it.each(['0', '-1', 'NaN', 'Infinity'])(
    'rejects invalid matching amounts (%s) after projecting assets',
    (amount) => {
      const tx = incoming(token.tokenIdOnNetwork, { amount });
      tx.decodedTx.actions.push(...incoming('other').decodedTx.actions);
      expect(filterReceiveHistory([tx], token)).toEqual([]);
    },
  );
  it.each(['zero', 'other owner', 'incidental fee'])(
    'ignores %s sends and renders only the incoming amount',
    (kind) => {
      const tx = incoming();
      const leg = transferOf(tx);
      leg.sends.push({
        ...leg.receives[0],
        isOwn: kind !== 'other owner',
        amount: kind === 'zero' ? '0' : '0.01',
        ...(kind === 'incidental fee'
          ? { isNative: true, tokenIdOnNetwork: '', symbol: 'ETH' }
          : {}),
      });
      const [receipt] = filterReceiveHistory([tx], token);
      expect(receipt).toBeDefined();
      expect(row(receipt).amounts[0].text).toBe('+20 USDT');
      expect(row(receipt).amounts[1]?.text).not.toContain('ETH');
      expect(leg.sends).toHaveLength(1);
    },
  );
  it('treats untyped UTXO receipts as incoming only without wallet inputs', () => {
    const tx = incoming('', { isOwn: true });
    const leg = transferOf(tx);
    tx.decodedTx.payload = undefined;
    leg.sends.push({ ...leg.receives[0], isOwn: false });
    const utxo = { ...scope, isUtxo: true };
    expect(filterReceiveHistory([tx], utxo)).toHaveLength(1);
    leg.sends[0].isOwn = true;
    expect(filterReceiveHistory([tx], utxo)).toHaveLength(0);
  });
  it.each(['isInternalStaking', 'isInternalSwap', 'private'] as const)(
    'excludes %s even with only a positive receive',
    (kind) => {
      const tx = incoming();
      const leg = transferOf(tx);
      if (kind === 'private')
        tx.decodedTx.payload = {
          type: EOnChainHistoryTxType.PrivateSend,
          label: '',
          value: '',
        };
      else leg[kind] = true;
      expect(filterReceiveHistory([tx], scope)).toEqual([]);
    },
  );
  it.each([
    ['0x1234567890abcdef1234567890abcdef12345678', '123456…5678'],
    ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'qar0sr…5mdq'],
    [
      'kaspa:qpzpfwcsqsxhxwup26r55fd0ghqlhyugz8cp6y3wxuddc02vcxtjg75pspnwz',
      'qpzpfw…pnwz',
    ],
    [
      'addr1q8000tck7hjxnx9ze097pzehrvd89r4us9jysh5nfknagez9m7r3tt2yacq0qchafrc60tt2npt7lp4t8hrdapjjum8sqkndnk',
      'q8000t…ndnk',
    ],
    ['TQfaewy876543210123456789043J49Z', 'TQfaew…J49Z'],
  ])(
    'keeps the identifying part of %s in compact receipt rows',
    (from, expected) => {
      const tx = incoming(token.tokenIdOnNetwork, { from });
      expect(row(tx).description).toContain(expected);
      const narrow = row(tx, true, true, 350);
      expect(narrow.description).toContain(
        expected.slice(0, 4) + expected.slice(-5),
      );
      expect(row(tx, true, false).description).toContain(from.slice(0, 8));
      expect(row(tx, false).description).toContain(from.slice(0, 8));
    },
  );
  it('moves the address below the time for six-digit KAS at 350pt', () => {
    const tx = incoming('', {
      from: 'kaspa:qpaapewalletwtt5',
      amount: '199998',
      symbol: 'KAS',
    });
    const narrow = row(tx, true, true, 350);
    expect(narrow.description).toBe('qpaa…wtt5');
    expect(narrow.title).toMatch(/\d\d:\d\d:\d\d$/);
  });
  it.each([350, 390])(
    'leaves room for the seconds and payer suffix beside a long amount at %i',
    (width) => {
      const tx = incoming(token.tokenIdOnNetwork, {
        from: 'TQfaewy876543210123456789043J49Z',
        amount: '199998.1234',
      });
      const result = row(tx, true, true, width);
      expect(result.description).toBe('TQfa…J49Z');
      expect(result.title).toMatch(/\d\d:\d\d:\d\d$/);
      expect(result.style?.title?.lines).toBeGreaterThan(1);
    },
  );
});

it.each(['web', 'desktop'])(
  'keeps the compact %s receipt on one line where iOS wraps the payer',
  (platform) => {
    const { isWeb, isDesktop } = platformEnv;
    try {
      platformEnv.isWeb = platform === 'web';
      platformEnv.isDesktop = platform === 'desktop';
      const tx = incoming('USDC', {
        from: '0x7b0d131234567890abcdef1234567890abcda044',
        amount: '72.6647',
        symbol: 'USDC',
      });
      tx.decodedTx.updatedAt = new Date(2027, 0, 1, 9, 16, 45).getTime();
      const receipt = row(tx, true, true, 375);
      expect(receipt.description).toBe('09:16:45 • 7b0d…a044');
      expect(receipt.style?.title?.lines).toBe(1);
    } finally {
      platformEnv.isWeb = isWeb;
      platformEnv.isDesktop = isDesktop;
    }
  },
);

describe('iOS receive history layout', () => {
  const { isNative, isNativeIOS } = platformEnv;
  const zh = createIntl({ locale: 'zh-CN', messages: zhCatalog });
  const payer = '0x7b0d131234567890abcdef1234567890abcda044';
  beforeEach(() => {
    platformEnv.isNative = true;
    platformEnv.isNativeIOS = true;
  });
  afterEach(() => {
    platformEnv.isNative = isNative;
    platformEnv.isNativeIOS = isNativeIOS;
  });

  it.each([
    // iPhone SE and iPhone 17. A long Base58 payer may only fit after
    // shortening the prefix, even when the same amount fits next to hex.
    [375, '09:16:45', '72.6647', 'USDC', payer],
    [375, '09:09:48', '219.6488', 'ETH', payer],
    [375, '08:59:48', '72.6647', 'USDC', 'WenV2m012345678901234567890S2mY'],
    [375, '08:57:46', '485.7659', 'SOL', '3ukWHc012345678901234567890MWtu'],
    [402, '17:05:44', '342.5478', 'USDC', 'uWmWGd0123456789012345678904WWN'],
    [402, '17:06:45', '454.0372', 'USDC', '3hKW5d012345678901234567890SWdn'],
    [402, '09:14:43', '12.3456', 'wmWETH', payer],
    [402, '09:14:43', '12.3456', 'mmBTC', payer],
    [402, '09:14:43', '219.6488', '马斯克', payer],
    [402, '09:14:43', '76.8109', '🚀MOON', payer],
    [402, '09:14:43', '219.6488', '🐸PEPE', payer],
  ] as const)(
    'keeps the full symbol on %ipt at %s for +%s %s',
    (width, time, amount, symbol, from) => {
      const tx = incoming(symbol, { from, amount, symbol });
      tx.decodedTx.updatedAt = new Date(`2027-01-01T${time}`).getTime();
      const receipt = row(tx, true, true, width);
      expect(receipt.amounts[0].text).toBe(`+${amount} ${symbol}`);
      expect(receipt.description?.endsWith(from.slice(-4))).toBe(true);
      if (receipt.style?.title?.lines === 1) {
        expect(amount === '454.0372' || symbol === 'mmBTC').toBe(true);
        expect(receipt.description).toMatch(/ • .{4}….{4}$/);
      } else {
        expect(receipt.title).toContain(`\n${time}`);
        expect(receipt.style?.primaryAmount).toMatchObject({
          fontSize: 14,
          lines: 2,
        });
      }
    },
  );

  it.each([
    ['1234567.1234', 'USDC'],
    ['10344533.7835', 'CMD'],
    ['31226.2234', 'wstETH'],
  ])(
    'uses the existing two-line amount if +%s %s exceeds half a row with no payer',
    (amount, symbol) => {
      const tx = incoming(symbol, { from: '', amount, symbol });
      const receipt = row(tx, true, true, 375);
      expect(receipt.style?.primaryAmount).toMatchObject({
        fontSize: 14,
        lines: 2,
      });
      expect(receipt.height).toBeGreaterThanOrEqual(2 * 8 + 2 * 24 + 20);
      expect(receipt.description).toMatch(/^\d\d:\d\d:\d\d$/);
      for (const normal of [row(tx, false), row(tx, true, false)]) {
        expect(normal.style?.primaryAmount?.lines).toBeUndefined();
        expect(normal.height).toBeUndefined();
      }
    },
  );

  it('fits both columns in compact rows at common iPhone widths', () => {
    // Independent Core Text measurements of the app font, in points.
    // Left: Regular 14, including the time and the 4/6-character address.
    const payers = [
      ['09:09:48', '0x7b0d13', 'a044', 145.18, 157.906],
      ['09:16:45', '0xff75aB', '0123', 127.344, 143.682],
      ['12:34:56', '0xBEef04', '93fa', 129.64, 147.574],
      ['17:06:45', '3hKW5d', 'SWdn', 147.63, 165.312],
      ['17:05:44', 'uWmWGd', '4WWN', 162.624, 182.49],
      ['08:57:46', '3ukWHc', 'MWtu', 150.85, 169.708],
      ['08:59:48', 'WenV2m', 'S2mY', 148.316, 169.834],
      ['03:08:19', 'TQfacG', 'J49Z', 133.826, 151.942],
      ['11:11:11', 'TRnmcb', 'Bx3w', 123.998, 140.098],
      ['23:55:59', 'TMTb4Y', '7MaC', 146.79, 162.162],
    ] as const;
    // Right: "+1 SYMBOL" in Medium 16, plus the extra width of
    // each formatted number relative to "1" with tabular digits.
    const symbols = {
      USDC: 67.152,
      USDT: 63.952,
      ETH: 53.568,
      SOL: 54.56,
      TRX: 52.336,
      CMD: 60.336,
      wstETH: 79.104,
    };
    const values = [
      ['1', 0],
      ['12.34', 33.84],
      ['72.6647', 54],
      ['454.0372', 64.08],
      ['1234.5678', 77.6],
      ['12345.6789', 87.68],
    ] as const;
    const clipped: string[] = [];
    for (const [time, head, tail, short, long] of payers) {
      // cspell:ignore ABCDEFGHJKLMNPQ
      const from = `${head}123456789ABCDEFGHJKLMNPQ${tail}`;
      for (const [symbol, base] of Object.entries(symbols)) {
        for (const [amount, extra] of values) {
          const tx = incoming(symbol, { from, amount, symbol });
          tx.decodedTx.updatedAt = new Date(`2027-01-01T${time}`).getTime();
          for (const width of [375, 390, 393, 402, 430]) {
            const receipt = row(tx, true, true, width);
            const space = width - 2 * 20 - 40 - 2 * 12;
            const right = Math.ceil(base + extra);
            if (amount === '1') expect(receipt.style?.title?.lines).toBe(1);
            if (receipt.style?.title?.lines === 1) {
              const left = receipt.description?.includes(head.slice(-6))
                ? long
                : short;
              if (Math.ceil(left) + right > space)
                clipped.push(
                  `${width} ${receipt.description} ${receipt.amounts[0].text}`,
                );
            }
          }
        }
      }
    }
    expect(clipped).toEqual([]);
  });

  it.each([
    // Number of title lines at 375, 390 and 402pt. The extra line holds
    // the time so the payer can move below it without clipping the symbol.
    ['219.6488', 'CMD', [2, 1, 1]],
    ['176.9172', 'CMD', [2, 1, 1]],
    ['21.6488', 'WMMW', [2, 2, 1]],
    ['219.6488', 'ETH', [2, 1, 1]],
    ['1.25', 'ETH', [1, 1, 1]],
    ['5', 'USDC', [1, 1, 1]],
    ['12.345', 'USDC', [1, 1, 1]],
    ['10344533.7835', 'CMD', [2, 2, 2]],
  ] as const)(
    'fits +%s %s beside the payer when possible',
    (amount, symbol, lines) => {
      const history = incoming(symbol === 'ETH' ? '' : symbol, {
        from: payer,
        amount,
        symbol,
        price: symbol === 'CMD' ? undefined : '1',
      });
      history.decodedTx.updatedAt = new Date(2027, 0, 1, 9, 9, 48).getTime();
      [375, 390, 402].forEach((receiptWidth, i) => {
        const receipt = buildHistoryActivityRow({
          history,
          intl: zh,
          tableLayout: false,
          receiveHistory: true,
          compactReceipt: true,
          receiptWidth,
          currency: '$',
          hideValue: false,
        }).row;
        expect(receipt.amounts[0].text.replace(/,/g, '')).toBe(
          `+${amount} ${symbol}`,
        );
        expect(receipt.style?.title?.lines).toBe(lines[i]);
        expect(receipt.description).toMatch(/7b0d(13)?…a044$/);
        expect(lines[i] === 2 ? receipt.title : receipt.description).toMatch(
          /\d\d:\d\d:\d\d/,
        );
      });
    },
  );

  it.each([375, 390, 402])(
    'keeps the full amount in the model without a payer at %ipt',
    (width) => {
      const tx = incoming('CMD', {
        from: '',
        amount: '10344533.7835',
        symbol: 'CMD',
        price: undefined,
      });
      const receipt = row(tx, true, true, width);
      expect(receipt.amounts[0].text).toBe('+10,344,533.7835 CMD');
      expect(receipt.description).toMatch(/^\d\d:\d\d:\d\d$/);
    },
  );
});

describe('Android receive history layout', () => {
  const { isNative, isNativeAndroid } = platformEnv;
  beforeEach(() => {
    platformEnv.isNative = true;
    platformEnv.isNativeAndroid = true;
  });
  afterEach(() => {
    platformEnv.isNative = isNative;
    platformEnv.isNativeAndroid = isNativeAndroid;
  });

  const eth = (amount: string) =>
    incoming('', {
      from: '0x08f3811234567890abcdef1234567890abcdb67b',
      symbol: 'ETH',
      amount,
      price: '1616',
    });

  it.each([
    [EDecodedTxStatus.Confirmed, '0.00001', 1],
    [EDecodedTxStatus.Pending, '0.00001', 2],
    [EDecodedTxStatus.Confirmed, '12345.6789', 2],
    [EDecodedTxStatus.Pending, '12345.6789', 3],
  ] as const)('fits %s %s ETH at 360dp', (status, amount, lines) => {
    const tx = eth(amount);
    tx.decodedTx.status = status;
    const receipt = row(tx, true, true, 360);
    const style = receipt.style;
    expect(style?.title?.lines).toBe(lines);
    expect(receipt.description).toMatch(/08f3…b67b$/);
    expect(amount === '0.00001' ? receipt.description : receipt.title).toMatch(
      /\d\d:\d\d:\d\d/,
    );
    // NativeListScale shrinks ordinary fixed heights below 400dp but
    // explicit padding and line heights always use raw density.
    expect(receipt.heightRounding).toBe('nearest');
    const left =
      lines * (style?.title?.lineHeight ?? 0) +
      (style?.description?.lineHeight ?? 0);
    const right =
      (style?.primaryAmount?.lines ?? 1) *
        (style?.primaryAmount?.lineHeight ?? 0) +
      (style?.secondaryAmount?.lineHeight ?? 0);
    expect(receipt.height).toBe(
      2 * (style?.verticalPadding ?? 0) + Math.max(left, right),
    );
    expect(style?.primaryAmount?.fontSize).toBeDefined();
    expect(style?.secondaryAmount?.fontSize).toBe(14);
  });

  it('keeps explicit amount sizes on receipts only, even on wider Android lists', () => {
    const tx = eth('0.00001');
    expect(row(tx, true, false).style?.primaryAmount?.fontSize).toBe(16);
    expect(row(tx, true, false).style?.secondaryAmount?.fontSize).toBe(14);
    expect(row(tx, false).style?.primaryAmount?.fontSize).toBeUndefined();
    expect(row(tx, false).heightRounding).toBeUndefined();
  });

  it('keeps the Android layout for wide symbols at 375dp', () => {
    const tx = incoming('WMMW', {
      from: '0x7b0d131234567890abcdef1234567890abcda044',
      amount: '21.6488',
      symbol: 'WMMW',
    });
    const receipt = row(tx, true, true, 375);
    expect(receipt.style?.title?.lines).toBe(1);
    expect(receipt.description).toMatch(/\d\d:\d\d:\d\d • 7b0d…a044$/);
  });
});
