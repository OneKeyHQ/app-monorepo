import {
  EOnChainHistoryTransferType,
  type IAccountHistoryTx,
  type IOnChainHistoryTx,
  type IOnChainHistoryTxTransfer,
} from '../../types/history';
import { EDecodedTxActionType, EDecodedTxStatus } from '../../types/tx';

import {
  convertHistoryTxsFiatCurrency,
  convertToSectionGroups,
  getHistoryTxDetailInfo,
  getOnChainHistoryTransferDisplayAddress,
  getPrivateSendHistoryDisplaySends,
  getUtxoHistoryDisplayValue,
  getUtxoHistoryOwnAddress,
  scaleFeeFiatValueToNativeFee,
} from './historyUtils';

import type { ICurrencyItem } from '../../types/currency';
import type { IDecodedTx, IDecodedTxTransferInfo } from '../../types/tx';

function transfer(
  values: Partial<IOnChainHistoryTxTransfer>,
): IOnChainHistoryTxTransfer {
  return {
    type: EOnChainHistoryTransferType.Transfer,
    from: 't-from',
    to: 't-to',
    token: '',
    key: '',
    amount: '1',
    label: 'Transfer',
    ...values,
  };
}

describe('getPrivateSendHistoryDisplaySends', () => {
  const decodedTx: IDecodedTx = {
    txid: 'btc-payment',
    owner: 'wallet',
    signer: 'wallet',
    accountId: 'btc-account',
    networkId: 'btc--0',
    status: EDecodedTxStatus.Confirmed,
    isFinal: true,
    actions: [],
    extraInfo: null,
    nativeAmount: '303.70841663',
    utxoNetAmount: '1.10000568',
    totalFeeInNative: '0.00000568',
  };
  const input: IDecodedTxTransferInfo = {
    from: 'wallet',
    to: '',
    tokenIdOnNetwork: '',
    name: 'Bitcoin',
    icon: 'btc-icon',
    symbol: 'BTC',
    isNative: true,
    isOwn: true,
    amount: '2',
    rawAmount: '2',
    price: '75600',
  };

  it('combines native BTC debits into one display payment without mutating the inputs', () => {
    const sends = [input, { ...input, from: 'other-input', amount: '3' }];
    expect(getPrivateSendHistoryDisplaySends({ decodedTx, sends })).toEqual([
      { ...input, amount: '1.1', rawAmount: undefined },
    ]);
    expect(sends.map(({ amount }) => amount)).toEqual(['2', '3']);
  });

  it('corrects legacy indexed BTC debits when only owned change was recorded', () => {
    const sends = [{ ...input, amount: '303.70841663', rawAmount: undefined }];
    const legacyTx: IDecodedTx = {
      ...decodedTx,
      utxoNetAmount: undefined,
      nativeAmount: '1.10000568',
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: 'wallet',
            to: 'provider',
            sends,
            receives: [
              { ...input, amount: '302.60841095', rawAmount: undefined },
            ],
          },
        },
      ],
    };
    expect(
      getPrivateSendHistoryDisplaySends({
        decodedTx: legacyTx,
        sends,
        isIndexedHistory: true,
      }),
    ).toEqual([{ ...sends[0], amount: '1.1' }]);
    expect(
      getPrivateSendHistoryDisplaySends({ decodedTx: legacyTx, sends }),
    ).toBe(sends);
  });

  it('preserves a legacy indexed self-transfer whose amount was projected', () => {
    const sends = [input];
    const legacyTx: IDecodedTx = {
      ...decodedTx,
      utxoNetAmount: undefined,
      nativeAmount: '1.99999432',
      actions: [
        {
          type: EDecodedTxActionType.ASSET_TRANSFER,
          assetTransfer: {
            from: 'wallet',
            to: 'wallet-other-address',
            sends,
            receives: [
              { ...input, amount: '1.99999432', rawAmount: undefined },
            ],
          },
        },
      ],
    };
    expect(
      getPrivateSendHistoryDisplaySends({
        decodedTx: legacyTx,
        sends,
        isIndexedHistory: true,
      }),
    ).toBe(sends);
  });

  it.each<Partial<IDecodedTx>>([
    { networkId: 'sol--101' },
    { isFinal: false, status: EDecodedTxStatus.Pending },
    { utxoNetAmount: undefined },
    { utxoNetAmount: '0' },
    { totalFeeInNative: undefined },
    { totalFeeInNative: 'Infinity' },
    { totalFeeInNative: '-1' },
    { utxoNetAmount: '0.00000568' },
  ])(
    'preserves the transfer entries without a usable BTC debit (%j)',
    (overrides) => {
      const sends = [input];
      expect(
        getPrivateSendHistoryDisplaySends({
          decodedTx: { ...decodedTx, ...overrides },
          sends,
        }),
      ).toBe(sends);
    },
  );

  it('preserves local send outputs and mixed asset entries', () => {
    const localSends = [{ ...input, isOwn: undefined }];
    const mixedSends = [input, { ...input, isNative: false }];
    expect(
      getPrivateSendHistoryDisplaySends({ decodedTx, sends: localSends }),
    ).toBe(localSends);
    expect(
      getPrivateSendHistoryDisplaySends({ decodedTx, sends: mixedSends }),
    ).toBe(mixedSends);
  });
});

describe('getOnChainHistoryTransferDisplayAddress', () => {
  it('never returns a shielded label as an address', () => {
    for (const shielded of [
      transfer({
        type: EOnChainHistoryTransferType.Shielded,
        address: '',
        label: 'Shielded',
      }),
      // The indexer may repeat the label as the address.
      transfer({
        type: EOnChainHistoryTransferType.Shielded,
        address: 'Shielded',
        label: 'Shielded',
      }),
    ]) {
      expect(
        getOnChainHistoryTransferDisplayAddress({
          transfer: shielded,
          endpoint: 'from',
        }),
      ).toBe('');
      expect(
        getOnChainHistoryTransferDisplayAddress({
          transfer: shielded,
          endpoint: 'to',
        }),
      ).toBe('');
    }
  });

  it('keeps the real address of a shielded output', () => {
    const shielded = transfer({
      type: EOnChainHistoryTransferType.Shielded,
      address: 'u1recipient',
      label: '',
    });
    expect(
      getOnChainHistoryTransferDisplayAddress({
        transfer: shielded,
        endpoint: 'to',
      }),
    ).toBe('u1recipient');
  });

  it('keeps normal transparent endpoints unchanged', () => {
    const transparent = transfer({});

    expect(
      getOnChainHistoryTransferDisplayAddress({
        transfer: transparent,
        endpoint: 'from',
      }),
    ).toBe('t-from');
    expect(
      getOnChainHistoryTransferDisplayAddress({
        transfer: transparent,
        endpoint: 'to',
      }),
    ).toBe('t-to');
  });
});

describe('getUtxoHistoryDisplayValue', () => {
  // Captured from /wallet/v1/account/history/detail for a BTC transfer between
  // two addresses of the same account (OK-66077): net value is 0 while both
  // legs are owned.
  const selfTransfer = {
    value: '0.00000000',
    sends: [
      transfer({ from: 'bc1q-a', to: '', amount: '0.00001000', isOwn: true }),
    ],
    receives: [
      transfer({ from: '', to: 'bc1q-b', amount: '0.00001000', isOwn: true }),
    ],
  };

  it('shows the moved amount for a transfer between the account own addresses', () => {
    expect(getUtxoHistoryDisplayValue(selfTransfer)).toBe('0.00001');
  });

  it('keeps the server value whenever it is non-zero', () => {
    expect(
      getUtxoHistoryDisplayValue({ ...selfTransfer, value: '0.00001000' }),
    ).toBe('0.00001000');
  });

  it('keeps a zero value when a leg is external', () => {
    expect(
      getUtxoHistoryDisplayValue({
        ...selfTransfer,
        receives: [
          transfer({ to: 'bc1q-other', amount: '0.00001000', isOwn: false }),
        ],
      }),
    ).toBe('0.00000000');
    expect(
      getUtxoHistoryDisplayValue({
        ...selfTransfer,
        receives: [transfer({ to: 'bc1q-b', amount: '0.00001000' })],
      }),
    ).toBe('0.00000000');
  });

  it('excludes outputs the server marks as change', () => {
    expect(
      getUtxoHistoryDisplayValue({
        ...selfTransfer,
        receives: [
          transfer({ to: 'bc1q-b', amount: '0.00001000', isOwn: true }),
          transfer({
            to: 'bc1q-a2',
            amount: '0.00003500',
            isOwn: true,
            isChange: true,
          }),
        ],
      }),
    ).toBe('0.00001');
  });

  it('keeps the value when there is nothing to sum', () => {
    expect(getUtxoHistoryDisplayValue({ ...selfTransfer, receives: [] })).toBe(
      '0.00000000',
    );
  });

  it('keeps a zero value when every owned output is change', () => {
    // Change-only spend (consolidation into the change path): there is no
    // recipient, so the change must not be presented as a payment.
    expect(
      getUtxoHistoryDisplayValue({
        ...selfTransfer,
        receives: [
          transfer({
            to: 'bc1q-a2',
            amount: '0.00001000',
            isOwn: true,
            isChange: true,
          }),
        ],
      }),
    ).toBe('0.00000000');
  });
});

describe('getUtxoHistoryOwnAddress', () => {
  // A Bitcoin account with fresh receive addresses (OK-69498): it spent from
  // its 28th receive address, and its current one is the 29th.
  const FRESH = 'bc1q-receive-29';
  const SPENT = 'bc1q-receive-28';
  const leg: IDecodedTxTransferInfo = {
    from: SPENT,
    to: '',
    tokenIdOnNetwork: '',
    name: 'Bitcoin',
    icon: '',
    symbol: 'BTC',
    amount: '0.0001',
    isNative: true,
    isOwn: true,
  };
  const btcTx = (
    sends: IDecodedTxTransferInfo[],
    receives: IDecodedTxTransferInfo[] = [],
    utxoFrom?: { address: string }[],
  ): IDecodedTx => ({
    txid: 'btc-tx',
    owner: FRESH,
    signer: SPENT,
    accountId: 'btc-account',
    networkId: 'btc--0',
    status: EDecodedTxStatus.Confirmed,
    extraInfo: null,
    actions: [
      {
        type: EDecodedTxActionType.ASSET_TRANSFER,
        assetTransfer: {
          from: SPENT,
          to: '',
          sends,
          receives,
          utxoFrom: utxoFrom?.map((input) => ({
            ...input,
            balance: '0.0001',
            balanceValue: '10000',
            symbol: 'BTC',
            isMine: true,
          })),
        },
      },
    ],
  });

  it('names the address a send spent from, not the account current one', () => {
    expect(
      getUtxoHistoryOwnAddress({ decodedTx: btcTx([leg]), isReceived: false }),
    ).toBe(SPENT);
  });

  it('names the owned output a receipt paid to', () => {
    const decodedTx = btcTx(
      [{ ...leg, from: 'bc1q-payer', isOwn: false }],
      [
        { ...leg, from: '', to: 'bc1q-receive-12' },
        { ...leg, from: '', to: 'bc1q-payer-change', isOwn: false },
      ],
    );
    expect(getUtxoHistoryOwnAddress({ decodedTx, isReceived: true })).toBe(
      'bc1q-receive-12',
    );
  });

  it('gives null when the account used several addresses', () => {
    const decodedTx = btcTx([leg, { ...leg, from: 'bc1q-change-3' }]);
    expect(
      getUtxoHistoryOwnAddress({ decodedTx, isReceived: false }),
    ).toBeNull();
    expect(
      getUtxoHistoryOwnAddress({
        decodedTx: btcTx([leg, { ...leg }]),
        isReceived: false,
      }),
    ).toBe(SPENT);
  });

  it('reads the inputs of a transaction built here before the server marks it', () => {
    const decodedTx = btcTx(
      [{ ...leg, from: FRESH, isOwn: undefined }],
      [],
      [{ address: SPENT }],
    );
    expect(getUtxoHistoryOwnAddress({ decodedTx, isReceived: false })).toBe(
      SPENT,
    );
  });

  it('leaves it to the caller when no side is marked as the account', () => {
    expect(
      getUtxoHistoryOwnAddress({
        decodedTx: btcTx([{ ...leg, isOwn: undefined }]),
        isReceived: false,
      }),
    ).toBeUndefined();
    expect(
      getUtxoHistoryOwnAddress({
        decodedTx: btcTx([], [{ ...leg, to: 'bc1q-x', isOwn: undefined }]),
        isReceived: true,
      }),
    ).toBeUndefined();
  });
});

describe('convertHistoryTxsFiatCurrency', () => {
  const currencyMap = {
    usd: { id: 'usd', value: '1' },
    cny: { id: 'cny', value: '6.5' },
  } as unknown as Record<string, ICurrencyItem>;

  function assetTransfer(price?: string): IDecodedTxTransferInfo {
    return { amount: '2', price } as IDecodedTxTransferInfo;
  }

  function historyTx(values: Partial<IAccountHistoryTx>): IAccountHistoryTx {
    return {
      id: 'tx',
      decodedTx: {
        totalFeeFiatValue: '0.5',
        actions: [
          {
            assetTransfer: {
              sends: [assetTransfer('2')],
              receives: [assetTransfer(undefined)],
            },
          },
        ],
        outputActions: [
          { assetTransfer: { sends: [], receives: [assetTransfer('4')] } },
        ],
      },
      ...values,
    } as unknown as IAccountHistoryTx;
  }

  function fiatOf(tx: IAccountHistoryTx) {
    return {
      fiatCurrency: tx.fiatCurrency,
      fee: tx.decodedTx.totalFeeFiatValue,
      send: tx.decodedTx.actions[0].assetTransfer?.sends[0].price,
      receive: tx.decodedTx.actions[0].assetTransfer?.receives[0].price,
      output: tx.decodedTx.outputActions?.[0].assetTransfer?.receives[0].price,
    };
  }

  it('converts fee-only display rows and hides fees without rates', () => {
    const tx = historyTx({ feeFiatCurrency: 'usd' });
    const params = {
      txs: [tx],
      targetCurrency: 'cny',
      hideUnconvertible: true,
    };
    const [converted] = convertHistoryTxsFiatCurrency({
      ...params,
      currencyMap,
    });
    expect(fiatOf(converted)).toMatchObject({
      fiatCurrency: 'cny',
      fee: '3.25',
    });
    const [hidden] = convertHistoryTxsFiatCurrency(params);
    expect(hidden.decodedTx.totalFeeFiatValue).toBeUndefined();
    expect(tx.decodedTx.totalFeeFiatValue).toBe('0.5');
  });

  it('converts a row priced in another currency to the display currency', () => {
    const [converted] = convertHistoryTxsFiatCurrency({
      txs: [historyTx({ fiatCurrency: 'usd' })],
      targetCurrency: 'cny',
      currencyMap,
    });
    expect(fiatOf(converted)).toEqual({
      fiatCurrency: 'cny',
      fee: '3.25',
      send: '13',
      receive: undefined,
      output: '26',
    });
  });

  it('converts back with the inverse rate', () => {
    const [converted] = convertHistoryTxsFiatCurrency({
      txs: [historyTx({ fiatCurrency: 'cny' })],
      targetCurrency: 'usd',
      currencyMap,
    });
    expect(converted.fiatCurrency).toBe('usd');
    expect(Number(converted.decodedTx.totalFeeFiatValue)).toBeCloseTo(
      0.5 / 6.5,
      10,
    );
    expect(
      Number(converted.decodedTx.actions[0].assetTransfer?.sends[0].price),
    ).toBeCloseTo(2 / 6.5, 10);
  });

  it('keeps a CNY local fee when converting a USD private transfer quote', () => {
    const tx = historyTx({ fiatCurrency: 'usd', feeFiatCurrency: 'cny' });
    tx.decodedTx.totalFeeFiatValue = '7';
    const [row] = convertHistoryTxsFiatCurrency({
      txs: [tx],
      targetCurrency: 'cny',
      currencyMap,
    });
    expect(fiatOf(row)).toMatchObject({ fee: '7', send: '13' });
    const [usd] = convertHistoryTxsFiatCurrency({
      txs: [tx],
      targetCurrency: 'usd',
      currencyMap,
    });
    expect(Number(usd.decodedTx.totalFeeFiatValue)).toBeCloseTo(7 / 6.5);
  });

  it('returns rows already in the display currency untouched', () => {
    const tx = historyTx({ fiatCurrency: 'cny' });
    const txs = [tx];
    expect(
      convertHistoryTxsFiatCurrency({
        txs,
        targetCurrency: 'cny',
        currencyMap,
      }),
    ).toBe(txs);
  });

  it('leaves rows without a recorded currency as stored', () => {
    const tx = historyTx({});
    const [result] = convertHistoryTxsFiatCurrency({
      txs: [tx],
      targetCurrency: 'cny',
      currencyMap,
    });
    expect(result).toBe(tx);
  });

  it('returns a row as stored when a rate is unavailable', () => {
    const tx = historyTx({ fiatCurrency: 'eur' });
    const [result] = convertHistoryTxsFiatCurrency({
      txs: [tx],
      targetCurrency: 'cny',
      currencyMap,
    });
    expect(result).toBe(tx);
    // The same row converts once the rate is back.
    const [converted] = convertHistoryTxsFiatCurrency({
      txs: [result],
      targetCurrency: 'cny',
      currencyMap: {
        ...currencyMap,
        eur: { id: 'eur', value: '0.5' },
      } as unknown as Record<string, ICurrencyItem>,
    });
    expect(fiatOf(converted)).toEqual({
      fiatCurrency: 'cny',
      fee: '6.5',
      send: '26',
      receive: undefined,
      output: '52',
    });
  });

  it('drops the fiat values of a display copy when a rate is unavailable', () => {
    const tx = historyTx({ fiatCurrency: 'eur' });
    const [converted] = convertHistoryTxsFiatCurrency({
      txs: [tx],
      targetCurrency: 'cny',
      currencyMap,
      hideUnconvertible: true,
    });
    // The stored row is left as it was.
    expect(fiatOf(tx)).toEqual({
      fiatCurrency: 'eur',
      fee: '0.5',
      send: '2',
      receive: undefined,
      output: '4',
    });
    expect(fiatOf(converted)).toEqual({
      fiatCurrency: undefined,
      fee: undefined,
      send: undefined,
      receive: undefined,
      output: undefined,
    });
  });
});

describe('scaleFeeFiatValueToNativeFee', () => {
  it('scales the fiat value to the fee actually paid', () => {
    // Estimated 0.001 for 1, paid 0.0002.
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: '1',
        feeInNative: '0.001',
        nextFeeInNative: '0.0002',
      }),
    ).toBe('0.2');
  });

  it('keeps the fiat value when the native fee is the same amount', () => {
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: '1',
        feeInNative: '0.0010',
        nextFeeInNative: '0.001',
      }),
    ).toBe('1');
    // Neither side names a native fee: nothing was replaced.
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: '1',
        feeInNative: undefined,
        nextFeeInNative: undefined,
      }),
    ).toBe('1');
  });

  it('prices a fee of zero at zero', () => {
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: '1',
        feeInNative: '0.001',
        nextFeeInNative: '0',
      }),
    ).toBe('0');
  });

  it.each([
    ['no estimated native fee', undefined, '0.0002'],
    ['an estimated native fee of zero', '0', '0.0002'],
    ['an unreadable estimated native fee', 'abc', '0.0002'],
    ['an unreadable paid native fee', '0.001', ''],
  ])('drops the fiat value with %s', (_name, feeInNative, nextFeeInNative) => {
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: '1',
        feeInNative,
        nextFeeInNative,
      }),
    ).toBeUndefined();
  });

  it('has nothing to scale without a fiat value', () => {
    expect(
      scaleFeeFiatValueToNativeFee({
        feeFiatValue: undefined,
        feeInNative: '0.001',
        nextFeeInNative: '0.0002',
      }),
    ).toBeUndefined();
  });
});

describe('history without calendar timestamps', () => {
  it('keeps undated private rows in order without headings and groups dated rows by date', () => {
    const item: IAccountHistoryTx = {
      id: '0x1',
      isLocalCreated: false,
      decodedTx: {
        txid: '0x1',
        owner: '0x1',
        signer: '0x1',
        accountId: 'test',
        networkId: 'starknet--mainnet',
        nonce: 0,
        actions: [],
        extraInfo: null,
        status: EDecodedTxStatus.Confirmed,
        block: 123,
      },
    };
    const date = jest.fn(() => 'calendar date');
    const dated = {
      ...item,
      id: 'dated',
      decodedTx: { ...item.decodedTx, createdAt: 1000 },
    };
    const older = {
      ...item,
      id: 'older',
      decodedTx: { ...item.decodedTx, block: 120 },
    };
    const result = convertToSectionGroups({
      items: [item, older, dated],
      formatDate: date,
      hideUndatedHeaders: true,
    });
    expect(result).toEqual([
      { data: [item, older] },
      { title: 'calendar date', data: [dated] },
    ]);
    expect(date).toHaveBeenCalledTimes(1);
    expect(date).toHaveBeenCalledWith(1000);
  });
});

it('scales the detail fiat fee when a receipt replaces the local estimated fee', () => {
  const historyTx = {
    decodedTx: { nonce: 7, totalFeeInNative: '2', totalFeeFiatValue: '0.1' },
  } as IAccountHistoryTx;
  const txDetails = { gasFee: '1' } as IOnChainHistoryTx;
  expect(getHistoryTxDetailInfo({ txDetails, historyTx })).toMatchObject({
    gasFee: '1',
    gasFeeFiatValue: '0.05',
    nonce: 7,
  });
  expect(
    getHistoryTxDetailInfo({
      txDetails: { ...txDetails, gasFee: undefined },
      historyTx,
    }),
  ).toMatchObject({ gasFee: '2', gasFeeFiatValue: '0.1' });
});

it('adds an actual protocol payment only in the fee display, leaving network gas intact', () => {
  const txDetails = {
    gasFee: '2',
    gasFeeFiatValue: '0.06',
    protocolFeeInNative: '4.5',
  } as IOnChainHistoryTx;
  expect(
    getHistoryTxDetailInfo({ txDetails, historyTx: undefined }),
  ).toMatchObject({
    gasFee: '2',
    gasFeeFiatValue: '0.06',
    protocolFeeInNative: '4.5',
    feeInNative: '6.5',
    feeFiatValue: '0.195',
  });
  expect(
    getHistoryTxDetailInfo({
      txDetails: { ...txDetails, protocolFeeInNative: '0' },
      historyTx: undefined,
    }),
  ).toMatchObject({ feeInNative: '2', feeFiatValue: '0.06' });
});
