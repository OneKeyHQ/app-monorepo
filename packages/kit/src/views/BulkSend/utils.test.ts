import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { ITransferInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EAmountInputMode } from '@onekeyhq/shared/types/bulkSend';
import type { IFeeInfoUnit, IFeesInfoUnit } from '@onekeyhq/shared/types/fee';

import {
  alignBulkSendFeeEntries,
  applyBulkSendPerTxFeeInfo,
  calculateIsAmountValid,
  generateRandomAmountsFromRange,
  getBulkSendEffectiveRangeMin,
  getBulkSendPerTxFeeInfo,
  getBulkSendRemainingTotals,
  getBulkSendRemainingTransfers,
  getBulkSendSolanaAccountReserve,
  getBulkSendSolanaAtaRent,
  getBulkSendSolanaBalance,
  isBulkSendReplayOnlyTx,
  validateRangeInput,
} from './utils';

import type { IntlShape } from 'react-intl';

const intl = {
  formatMessage: (
    { id }: { id: string },
    values?: Record<string, string | number>,
  ) => (values ? `${id}:${JSON.stringify(values)}` : id),
} as unknown as IntlShape;

const transfersInfo = [
  { from: '0xsender1', to: '0xreceiver1', amount: '' },
  { from: '0xsender2', to: '0xreceiver2', amount: '' },
] as ITransferInfo[];

const minimumAmountError = (amount: string, token: string) =>
  `${ETranslations.send_error_minimum_amount}:${JSON.stringify({
    amount,
    token,
  })}`;

describe('getBulkSendEffectiveRangeMin', () => {
  it('keeps the min the user entered, including an explicit 0', () => {
    expect(
      getBulkSendEffectiveRangeMin({
        rangeMin: '0',
        minTransferAmount: '0.01',
        tokenDecimals: 8,
      }),
    ).toBe('0');
    expect(
      getBulkSendEffectiveRangeMin({
        rangeMin: '1.5',
        minTransferAmount: '0',
        tokenDecimals: 18,
      }),
    ).toBe('1.5');
  });

  it('falls back to the chain minimum transfer amount when min is empty', () => {
    expect(
      getBulkSendEffectiveRangeMin({
        rangeMin: '',
        minTransferAmount: '0.01',
        tokenDecimals: 8,
      }),
    ).toBe('0.01');
  });

  it('falls back to the smallest token unit when the chain has no minimum', () => {
    expect(
      getBulkSendEffectiveRangeMin({
        rangeMin: '',
        minTransferAmount: '0',
        tokenDecimals: 18,
      }),
    ).toBe('0.000000000000000001');
    expect(
      getBulkSendEffectiveRangeMin({
        rangeMin: '',
        tokenDecimals: 6,
      }),
    ).toBe('0.000001');
  });
});

describe('validateRangeInput', () => {
  // OK-66698: ManyToMany / ManyToOne start with both range inputs empty, and
  // the "0" placeholder reads as an already-filled min.
  it('accepts a range that only has a max', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '0.2',
        minTransferAmount: '0',
        tokenSymbol: 'POL',
        tokenDecimals: 18,
        intl,
      }),
    ).toBeUndefined();
  });

  it('rejects a max of 0 when min is empty', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '0',
        minTransferAmount: '0',
        tokenSymbol: 'POL',
        tokenDecimals: 18,
        intl,
      }),
    ).toBe(ETranslations.wallet_bulk_send_error_proper_range);
  });

  it('reports the chain minimum when min is empty and max is below it', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '0.005',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBe(minimumAmountError('0.01', 'DOGE'));
  });

  it('rejects a max equal to the chain minimum when min is empty', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '0.01',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBe(ETranslations.wallet_bulk_send_error_proper_range);
  });

  it('accepts a max above the chain minimum when min is empty', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '5',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBeUndefined();
  });

  it('still rejects an entered min below the chain minimum', () => {
    expect(
      validateRangeInput({
        rangeMin: '0',
        rangeMax: '5',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBe(minimumAmountError('0.01', 'DOGE'));
  });

  it('still rejects an entered min that is not below max', () => {
    expect(
      validateRangeInput({
        rangeMin: '2',
        rangeMax: '1',
        minTransferAmount: '0',
        tokenSymbol: 'POL',
        tokenDecimals: 18,
        intl,
      }),
    ).toBe(ETranslations.wallet_bulk_send_error_proper_range);
  });

  it('reports nothing while max is still empty', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBeUndefined();
    expect(
      validateRangeInput({
        rangeMin: '1',
        rangeMax: '',
        minTransferAmount: '0',
        tokenSymbol: 'POL',
        tokenDecimals: 18,
        intl,
      }),
    ).toBeUndefined();
  });

  it('rejects a chain minimum fallback that exceeds the balance', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '5',
        balance: '0.005',
        minTransferAmount: '0.01',
        tokenSymbol: 'DOGE',
        tokenDecimals: 8,
        intl,
      }),
    ).toBe(ETranslations.swap_page_button_insufficient_balance);
  });
  // OneToMany splits one balance across every transfer, and generation caps
  // each amount at balance / transferCount. 0.000008 BTC cannot give two
  // recipients the 0.00000546 dust minimum each.
  it('rejects a shared balance that cannot cover the chain minimum for every transfer', () => {
    const params = {
      rangeMin: '',
      rangeMax: '0.00001',
      balance: '0.000008',
      minTransferAmount: '0.00000546',
      tokenSymbol: 'BTC',
      tokenDecimals: 8,
      intl,
    };

    expect(validateRangeInput({ ...params, transferCount: 2 })).toBe(
      ETranslations.swap_page_button_insufficient_balance,
    );
    expect(
      validateRangeInput({
        ...params,
        rangeMin: '0.00000546',
        transferCount: 2,
      }),
    ).toBe(ETranslations.swap_page_button_insufficient_balance);
    expect(validateRangeInput({ ...params, transferCount: 1 })).toBeUndefined();
    // Without a count the balance belongs to a single sender.
    expect(validateRangeInput(params)).toBeUndefined();
  });

  it('accepts a shared balance that covers the chain minimum for every transfer', () => {
    expect(
      validateRangeInput({
        rangeMin: '',
        rangeMax: '0.00001',
        balance: '0.00001092',
        minTransferAmount: '0.00000546',
        tokenSymbol: 'BTC',
        tokenDecimals: 8,
        transferCount: 2,
        intl,
      }),
    ).toBeUndefined();
  });
});

describe('calculateIsAmountValid (Range)', () => {
  const baseValues = { specifiedAmount: '', rangeMin: '', rangeMax: '' };

  it('is valid with only a max', () => {
    expect(
      calculateIsAmountValid({
        amountInputMode: EAmountInputMode.Range,
        amountInputErrors: {},
        amountInputValues: { ...baseValues, rangeMax: '0.2' },
      }),
    ).toBe(true);
  });

  it('is invalid without a max', () => {
    expect(
      calculateIsAmountValid({
        amountInputMode: EAmountInputMode.Range,
        amountInputErrors: {},
        amountInputValues: baseValues,
      }),
    ).toBe(false);
    expect(
      calculateIsAmountValid({
        amountInputMode: EAmountInputMode.Range,
        amountInputErrors: {},
        amountInputValues: { ...baseValues, rangeMin: '1' },
      }),
    ).toBe(false);
  });

  it('is invalid while a range error is present', () => {
    expect(
      calculateIsAmountValid({
        amountInputMode: EAmountInputMode.Range,
        amountInputErrors: { rangeError: 'error' },
        amountInputValues: { ...baseValues, rangeMax: '0.2' },
      }),
    ).toBe(false);
  });
});

describe('generateRandomAmountsFromRange', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('generates amounts up to max when min is empty', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    const amounts = generateRandomAmountsFromRange({
      transfersInfo,
      rangeMin: '',
      rangeMax: '0.2',
      decimals: 18,
    });

    expect(amounts).toHaveLength(2);
    amounts.forEach((amount) => {
      const amountBN = new BigNumber(amount);
      expect(amountBN.isGreaterThan(0)).toBe(true);
      expect(amountBN.isLessThanOrEqualTo('0.2')).toBe(true);
    });
  });

  it('never generates a zero amount when min is empty', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '',
        rangeMax: '5',
        decimals: 0,
      }),
    ).toEqual(['1', '1']);

    const smallAmounts = generateRandomAmountsFromRange({
      transfersInfo,
      rangeMin: '',
      rangeMax: '0.2',
      decimals: 18,
    });

    expect(smallAmounts).toHaveLength(2);
    smallAmounts.forEach((amount) => {
      expect(new BigNumber(amount).isGreaterThan(0)).toBe(true);
    });
  });

  it('floors generated amounts at the chain minimum when min is empty', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);

    const amounts = generateRandomAmountsFromRange({
      transfersInfo,
      rangeMin: '',
      rangeMax: '1',
      decimals: 8,
      minTransferAmount: '0.01',
    });

    expect(amounts).toHaveLength(2);
    amounts.forEach((amount) => {
      expect(new BigNumber(amount).isEqualTo('0.01')).toBe(true);
    });
  });

  it('does not let the fallback min change how amounts are formatted', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '',
        rangeMax: '100',
        decimals: 18,
      }),
    ).toEqual(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '0',
        rangeMax: '100',
        decimals: 18,
      }),
    );
  });

  // NEXA: chain minimum 5.46 with an integer max. Following the max's zero
  // decimals would format 5.68 as "5", below the minimum.
  it('keeps amounts at or above a decimal chain minimum when max is an integer', () => {
    jest
      .spyOn(Math, 'random')
      .mockReturnValueOnce(0.05)
      .mockReturnValueOnce(0.5);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '',
        rangeMax: '10',
        decimals: 2,
        minTransferAmount: '5.46',
      }),
    ).toEqual(['5.68', '7']);
  });

  it('keeps amounts at or above an entered min with more decimals than are shown', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '1.23456',
        rangeMax: '5',
        decimals: 18,
      }),
    ).toEqual(['1.23456', '1.23456']);
  });

  // 6 token decimals cannot hold 1.12345678, so an amount sitting on that min
  // takes the first sendable value at or above it instead of the min's digits.
  it('never generates more decimals than the token has', () => {
    jest.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.5);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '1.12345678',
        rangeMax: '5',
        decimals: 6,
      }),
    ).toEqual(['1.123457', '3.0617']);
  });

  // 11.9 / 2 = 5.95 each: below the entered min, yet still above the chain
  // minimum, so rounding to the inputs' zero decimals must not cross it.
  it('keeps balance-capped amounts at or above the chain minimum', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '8',
        rangeMax: '10',
        balance: ['11.9'],
        decimals: 2,
        minTransferAmount: '5.46',
      }),
    ).toEqual(['5.95', '5.95']);
  });

  it('generates nothing without a max', () => {
    expect(
      generateRandomAmountsFromRange({
        transfersInfo,
        rangeMin: '',
        rangeMax: '',
        decimals: 18,
      }),
    ).toEqual([]);
  });
});

describe('getBulkSendSolanaAtaRent', () => {
  // A retry leaves out the txs it only finishes recording
  describe('on a retry', () => {
    const txs = [
      { uuid: 'tx-0', solanaCreateTokenAccountRent: '0.002' },
      { uuid: 'tx-1', solanaCreateTokenAccountRent: '0.004' },
    ];

    it('charges the rent of the txs still to pay', () => {
      expect(
        getBulkSendSolanaAtaRent({
          unsignedTxs: txs,
          ataCount: 3,
          replayOnlyTxUuids: ['tx-0'],
        }),
      ).toBe('0.004');
    });

    it('charges nothing when only records are left to finish', () => {
      expect(
        getBulkSendSolanaAtaRent({
          unsignedTxs: txs,
          ataCount: 3,
          replayOnlyTxUuids: ['tx-0', 'tx-1'],
        }),
      ).toBeUndefined();
    });

    it('falls back to no more accounts than recipients left to pay', () => {
      const transfer = { from: 'sender', to: 'receiver', amount: '1' };
      const withoutRent = [
        { uuid: 'tx-0', transfersInfo: [transfer, transfer, transfer] },
        { uuid: 'tx-1', transfersInfo: [transfer] },
      ];
      const wholeSend = getBulkSendSolanaAtaRent({
        unsignedTxs: withoutRent,
        ataCount: 4,
      });
      const retry = getBulkSendSolanaAtaRent({
        unsignedTxs: withoutRent,
        ataCount: 4,
        replayOnlyTxUuids: ['tx-0'],
      });
      expect(new BigNumber(wholeSend ?? '0').div(4).toFixed()).toBe(retry);
    });
  });
  it('sums the on-chain rent carried by each transaction', () => {
    expect(
      getBulkSendSolanaAtaRent({
        unsignedTxs: [
          { solanaCreateTokenAccountRent: '0.0029768' },
          { solanaCreateTokenAccountRent: '0.00148844' },
        ],
        ataCount: 3,
      }),
    ).toBe('0.00446524');
  });

  it('falls back to the legacy rent per new token account when a transaction has none', () => {
    expect(
      getBulkSendSolanaAtaRent({
        unsignedTxs: [{ solanaCreateTokenAccountRent: '0.00148844' }, {}],
        ataCount: 3,
      }),
    ).toBe('0.00674424');
  });

  it.each(['NaN', '', '-1'])(
    'falls back when a transaction carries a malformed rent: %p',
    (rent) => {
      expect(
        getBulkSendSolanaAtaRent({
          unsignedTxs: [{ solanaCreateTokenAccountRent: rent }],
          ataCount: 1,
        }),
      ).toBe('0.00224808');
    },
  );

  it('falls back when there is no transaction to read the rent from', () => {
    expect(getBulkSendSolanaAtaRent({ unsignedTxs: [], ataCount: 2 })).toBe(
      '0.00449616',
    );
  });

  // The size of a Token-2022 account is unknown once the lookup fails, so the
  // fallback has to cover the largest one (195 bytes) at the legacy rate.
  it('prices the fallback above the rent of the largest Token-2022 account at the legacy rate', () => {
    const largestAccountRent = new BigNumber(128 + 195)
      .times(6960)
      .shiftedBy(-9);
    expect(
      new BigNumber(
        getBulkSendSolanaAtaRent({ unsignedTxs: [{}], ataCount: 1 }) ?? 0,
      ).gte(largestAccountRent),
    ).toBe(true);
  });

  it.each([undefined, 0])(
    'reports no rent when no token account is created: %p',
    (ataCount) => {
      expect(
        getBulkSendSolanaAtaRent({
          unsignedTxs: [{ solanaCreateTokenAccountRent: '0' }],
          ataCount,
        }),
      ).toBeUndefined();
    },
  );
});

describe('getBulkSendSolanaAccountReserve', () => {
  it('uses the reserve read from the chain', () => {
    expect(getBulkSendSolanaAccountReserve('0.00065024')).toBe('0.00065024');
  });

  it.each([undefined, '', 'NaN', '0', '-1'])(
    'falls back to the legacy reserve for %p',
    (reserve) => {
      expect(getBulkSendSolanaAccountReserve(reserve)).toBe('0.00089088');
    },
  );
});

describe('getBulkSendSolanaBalance', () => {
  it('reads the total balance and the reserve the API reports as frozen', () => {
    expect(
      getBulkSendSolanaBalance({
        balanceParsed: '0.010009961',
        frozenBalanceParsed: '0.00065024',
        totalBalanceParsed: '0.010660201',
      }),
    ).toEqual({ solBalance: '0.010660201', solAccountReserve: '0.00065024' });
  });

  it('adds the frozen reserve back when the total is not reported', () => {
    expect(
      getBulkSendSolanaBalance({
        balanceParsed: '0.010009961',
        frozenBalanceParsed: '0.00065024',
      }),
    ).toEqual({ solBalance: '0.010660201', solAccountReserve: '0.00065024' });
  });

  it('falls back to the legacy reserve when no frozen balance is reported', () => {
    expect(getBulkSendSolanaBalance({ balanceParsed: '0.5' })).toEqual({
      solBalance: '0.5',
      solAccountReserve: '0.00089088',
    });
  });

  it('keeps the legacy reserve for an account the API reports nothing frozen for', () => {
    expect(
      getBulkSendSolanaBalance({
        balanceParsed: '0',
        frozenBalanceParsed: '0',
        totalBalanceParsed: '0',
      }),
    ).toEqual({ solBalance: '0', solAccountReserve: '0.00089088' });
  });

  it('treats missing account details as an empty balance', () => {
    expect(getBulkSendSolanaBalance(undefined)).toEqual({
      solBalance: '0',
      solAccountReserve: '0.00089088',
    });
  });
});

describe('bulk send per-tx fee info', () => {
  const common = {
    feeDecimals: 6,
    feeSymbol: 'TRX',
    nativeDecimals: 6,
    nativeSymbol: 'TRX',
  };
  const tronFee = (baseFee: string, requiredEnergy: number) =>
    ({
      common: { ...common, baseFee },
      feeTron: [{ requiredEnergy }],
    }) as unknown as IFeesInfoUnit;

  it('prices each TRON tx of a list by its own estimate', () => {
    // 120 recipients split 50 / 50 / 20: the last tx needs less energy
    const [first, , last] = [
      tronFee('796.249', 7_962_490),
      tronFee('796.249', 7_962_490),
      tronFee('320.0464', 3_200_464),
    ].map(getBulkSendPerTxFeeInfo);
    const feeInfo = {
      common: { ...common, baseFee: '796.249' },
      feeTron: { requiredEnergy: 7_962_490 },
    } as unknown as IFeeInfoUnit;

    expect(
      applyBulkSendPerTxFeeInfo({ feeInfo, perTxFee: first, presetIndex: 0 }),
    ).toEqual(feeInfo);
    expect(
      applyBulkSendPerTxFeeInfo({ feeInfo, perTxFee: last, presetIndex: 0 }),
    ).toEqual({
      common: { ...common, baseFee: '320.0464' },
      feeTron: { requiredEnergy: 3_200_464 },
    });
  });

  it('keeps the shared prices of an EVM list and takes the gas of the tx', () => {
    const evmCommon = { ...common, feeSymbol: 'Gwei', nativeSymbol: 'ETH' };
    const perTxFee = getBulkSendPerTxFeeInfo({
      common: evmCommon,
      gas: [
        { gasPrice: '1', gasLimit: '21000' },
        { gasPrice: '2', gasLimit: '21000' },
      ],
    } as unknown as IFeesInfoUnit);
    const feeInfo = {
      common: evmCommon,
      gas: { gasPrice: '2', gasLimit: '90000' },
    } as unknown as IFeeInfoUnit;

    expect(perTxFee.common).toBeUndefined();
    expect(
      applyBulkSendPerTxFeeInfo({ feeInfo, perTxFee, presetIndex: 1 }),
    ).toEqual({
      common: evmCommon,
      gas: { gasPrice: '2', gasLimit: '21000' },
      gasEIP1559: undefined,
    });
  });
});

// OK-68314: after 8 of 17 txs went out the review page kept showing the
// amount and the 500 recipients of the whole send next to the fee and the tx
// groups of the 9 txs left.
describe('bulk send summary after a partial send', () => {
  const sender = 'TSender';
  const makeTransfers = (count: number, amount: string, offset = 0) =>
    Array.from({ length: count }, (_, i) => ({
      from: sender,
      to: `TReceiver${offset + i}`,
      amount,
    })) as ITransferInfo[];
  const makeTx = (transfers: ITransferInfo[] | undefined, uuid?: string) =>
    ({ encodedTx: {}, transfersInfo: transfers, uuid }) as IUnsignedTxPro;
  const approveTx = {
    encodedTx: {},
    approveInfo: { owner: sender, spender: 'TSpender', amount: '5' },
  } as IUnsignedTxPro;

  const chunks = [
    makeTransfers(3, '1'),
    makeTransfers(3, '2', 3),
    makeTransfers(2, '0.5', 6),
  ];
  const transfers = chunks.flat();
  const totals = { totalTokenAmount: '10', totalFiatAmount: '25' };

  it('keeps the whole send while every tx is still listed', () => {
    const remaining = getBulkSendRemainingTransfers({
      transfersInfo: transfers,
      unsignedTxs: [approveTx, ...chunks.map((chunk) => makeTx(chunk))],
    });
    expect(remaining).toBe(transfers);
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: remaining,
        ...totals,
      }),
    ).toEqual(totals);
  });

  it('follows the txs left once sent txs are dropped', () => {
    const remaining = getBulkSendRemainingTransfers({
      transfersInfo: transfers,
      unsignedTxs: [makeTx(chunks[1]), makeTx(chunks[2])],
    });
    expect(remaining.map((transfer) => transfer.to)).toEqual([
      'TReceiver3',
      'TReceiver4',
      'TReceiver5',
      'TReceiver6',
      'TReceiver7',
    ]);
    // 3 x 2 + 2 x 0.5 of 10, and the same 70% of the fiat total
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: remaining,
        ...totals,
      }),
    ).toEqual({ totalTokenAmount: '7', totalFiatAmount: '17.5' });
  });

  it('shows only the last tx when one is left', () => {
    const remaining = getBulkSendRemainingTransfers({
      transfersInfo: transfers,
      unsignedTxs: [makeTx(chunks[2])],
    });
    expect(remaining).toEqual(chunks[2]);
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: remaining,
        ...totals,
      }).totalTokenAmount,
    ).toBe('1');
  });

  // A tx that was broadcast but not recorded stays queued so the next
  // attempt finishes its record; it is not a payment the retry makes.
  it('leaves out a queued tx that was already broadcast', () => {
    const unsignedTxs = [
      makeTx(chunks[0], 'tx-0'),
      makeTx(chunks[1], 'tx-1'),
      makeTx(chunks[2], 'tx-2'),
    ];
    const remaining = getBulkSendRemainingTransfers({
      transfersInfo: transfers,
      unsignedTxs,
      sentTxUuids: ['tx-0'],
    });
    expect(remaining.map((transfer) => transfer.to)).toEqual([
      'TReceiver3',
      'TReceiver4',
      'TReceiver5',
      'TReceiver6',
      'TReceiver7',
    ]);
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: remaining,
        ...totals,
      }),
    ).toEqual({ totalTokenAmount: '7', totalFiatAmount: '17.5' });

    // A tx whose outcome is unknown is not in the list and still counts
    expect(
      getBulkSendRemainingTransfers({
        transfersInfo: transfers,
        unsignedTxs,
        sentTxUuids: [],
      }),
    ).toBe(transfers);
  });

  // The fee total and the token account rent leave the same txs out
  it('tells a tx a retry only finishes recording from one it pays', () => {
    const replayOnlyTxUuids = ['tx-0'];
    expect(
      isBulkSendReplayOnlyTx({
        unsignedTx: makeTx(chunks[0], 'tx-0'),
        replayOnlyTxUuids,
      }),
    ).toBe(true);
    expect(
      isBulkSendReplayOnlyTx({
        unsignedTx: makeTx(chunks[1], 'tx-1'),
        replayOnlyTxUuids,
      }),
    ).toBe(false);
    // a tx without a uuid cannot have been tracked as broadcast
    expect(
      isBulkSendReplayOnlyTx({
        unsignedTx: makeTx(chunks[1]),
        replayOnlyTxUuids,
      }),
    ).toBe(false);
    expect(
      isBulkSendReplayOnlyTx({
        unsignedTx: makeTx(chunks[0], 'tx-0'),
        replayOnlyTxUuids: undefined,
      }),
    ).toBe(false);
  });

  // A retry estimates only the txs it still sends; the fee entries are
  // matched to the whole tx list by index.
  it('spreads the fee entries of the txs still to send over the tx list', () => {
    const unsignedTxs = [
      makeTx(chunks[0], 'tx-0'),
      makeTx(chunks[1], 'tx-1'),
      makeTx(chunks[2], 'tx-2'),
    ];
    expect(
      alignBulkSendFeeEntries({
        unsignedTxs,
        replayOnlyTxUuids: ['tx-1'],
        payableEntries: ['fee-0', 'fee-2'],
        getReplayOnlyEntry: (tx) => `earlier-${tx.uuid ?? ''}`,
      }),
    ).toEqual(['fee-0', 'earlier-tx-1', 'fee-2']);
    // only records left: nothing was estimated
    expect(
      alignBulkSendFeeEntries({
        unsignedTxs,
        replayOnlyTxUuids: ['tx-0', 'tx-1', 'tx-2'],
        payableEntries: [],
        getReplayOnlyEntry: (tx) => `earlier-${tx.uuid ?? ''}`,
      }),
    ).toEqual(['earlier-tx-0', 'earlier-tx-1', 'earlier-tx-2']);
  });

  it('shows nothing left to pay when every queued tx was broadcast', () => {
    const remaining = getBulkSendRemainingTransfers({
      transfersInfo: transfers,
      unsignedTxs: [makeTx(chunks[2], 'tx-2')],
      sentTxUuids: ['tx-2'],
    });
    expect(remaining).toEqual([]);
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: remaining,
        ...totals,
      }),
    ).toEqual({ totalTokenAmount: '0', totalFiatAmount: '0' });
  });

  it('keeps the whole send when a tx does not carry its transfers', () => {
    expect(
      getBulkSendRemainingTransfers({
        transfersInfo: transfers,
        unsignedTxs: [makeTx(chunks[1]), makeTx(undefined)],
      }),
    ).toBe(transfers);
    expect(
      getBulkSendRemainingTransfers({
        transfersInfo: transfers,
        unsignedTxs: [approveTx],
      }),
    ).toBe(transfers);
  });

  it('counts a scaled-UI transfer on the display basis of the totals', () => {
    const scaled = makeTransfers(2, '10').map((transfer) => ({
      ...transfer,
      tokenInfo: { balanceMultiplier: '1.5' },
    })) as ITransferInfo[];
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: scaled,
        totalTokenAmount: '60',
        totalFiatAmount: '120',
      }),
    ).toEqual({ totalTokenAmount: '30', totalFiatAmount: '60' });
  });

  it('keeps the fiat total when the token total gives no share', () => {
    expect(
      getBulkSendRemainingTotals({
        transfersInfo: transfers,
        remainingTransfersInfo: chunks[2],
        totalTokenAmount: '0',
        totalFiatAmount: '25',
      }),
    ).toEqual({ totalTokenAmount: '1', totalFiatAmount: '25' });
  });
});
