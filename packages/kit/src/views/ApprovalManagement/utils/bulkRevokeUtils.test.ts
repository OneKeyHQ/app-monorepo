import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ETronResourceRentalPayType } from '@onekeyhq/shared/types/fee';
import type { IBatchResourceFee } from '@onekeyhq/shared/types/fee';

import {
  getRevokeFillUpAmount,
  getRevokeGroupAcceptedRental,
  getRevokeGroupFee,
  getRevokeGroupKey,
  getRevokeGroupShortfall,
  isRevokeGroupToPrepare,
  isRevokeOnNetwork,
  orderRevokeGroupRental,
  orderRevokeTxsByGroup,
  prepareRevokeGroup,
  takeRevokeTxRental,
} from './bulkRevokeUtils';

import type { IRevokeGroupPlan } from './bulkRevokeUtils';

type IEstimateFeeParams = {
  accountId: string;
  networkId: string;
  accountAddress: string;
  encodedTx: { txID: string };
};

const mockGetAccountAddressForApi = jest.fn<Promise<string>, unknown[]>();
const mockEstimateFee = jest.fn<Promise<unknown>, [IEstimateFeeParams]>();
const mockEstimateBatchResourceFee = jest.fn<
  Promise<IBatchResourceFee | undefined>,
  [unknown]
>();
const mockPreActionsBeforeSending = jest.fn<Promise<unknown>, [unknown]>();
const mockGetUuidsOnNetwork = jest.fn<Promise<string[]>, [unknown]>();

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (...args: unknown[]) =>
        mockGetAccountAddressForApi(...args),
    },
    serviceGas: {
      buildEstimateFeeParams: async ({
        encodedTx,
      }: {
        encodedTx: unknown;
      }) => ({
        encodedTx,
        estimateFeeParams: undefined,
      }),
      estimateFee: (params: IEstimateFeeParams) => mockEstimateFee(params),
      estimateBatchResourceFee: (params: unknown) =>
        mockEstimateBatchResourceFee(params),
    },
    serviceSignatureConfirm: {
      preActionsBeforeSending: (params: unknown) =>
        mockPreActionsBeforeSending(params),
    },
    serviceSend: {
      getUnsignedTxUuidsOnNetwork: (params: unknown) =>
        mockGetUuidsOnNetwork(params),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/feeUtils', () => ({
  calculateFeeForSend: ({
    feeInfo,
  }: {
    feeInfo: { gas: { gasPrice: string } };
  }) => ({
    totalNative: feeInfo.gas.gasPrice,
    totalNativeForDisplay: feeInfo.gas.gasPrice,
  }),
}));

const TRON = 'tron--0x2b6653dc';
const ETH = 'evm--1';
const TRON_ACCOUNT = "hd-1--m/44'/195'/0'/0/0";
const EVM_ACCOUNT = "hd-1--m/44'/60'/0'/0/0";

function tx(uuid: string, accountId = TRON_ACCOUNT, networkId = TRON) {
  return {
    uuid,
    accountId,
    networkId,
    encodedTx: { txID: uuid },
  } as unknown as IUnsignedTxPro;
}

// What each tx pays, by its id.
let feeNativeByTx: Record<string, string> = {};

// What three revokes take together: they burn 10 TRX, or a rental pays for
// them.
const resourceFeeOf = (rental?: IBatchResourceFee['rental']) =>
  ({
    nativeSymbol: 'TRX',
    nativeTokenPrice: 0.25,
    requiredEnergy: 90_000,
    requiredBandwidth: 1035,
    selfPaidFee: '10',
    rental,
  }) as IBatchResourceFee;
const rentalInfo = {
  payType: ETronResourceRentalPayType.Native,
  isResourceRentalNeeded: true,
  isResourceRentalEnabled: true,
  isSwapTrxEnabled: false,
  resourcePrice: { price: 80, minutes: 10 },
};
// 5 TRX for the order, 0.2 TRX still burns, 0.35 TRX kept for the payment.
const trxRental = {
  rentalInfo,
  payAmount: '5',
  paySymbol: 'TRX',
  payPrice: '0.25',
  feeAfterRental: '0.2',
  paymentReserve: '0.35',
};
// The same order paid with 1.5 USDT, of which the account holds 9.
const usdtRental = {
  ...trxRental,
  payAmount: '1.5',
  paySymbol: 'USDT',
  payPrice: '1',
  payTokenBalance: '9',
};

let stepFailed: jest.SpyInstance;
afterEach(() => {
  jest.restoreAllMocks();
});
beforeEach(() => {
  jest.clearAllMocks();
  feeNativeByTx = {};
  // Unless a test says otherwise the group cannot be estimated as a whole.
  mockEstimateBatchResourceFee.mockRejectedValue(
    new OneKeyLocalError('congested'),
  );
  mockGetUuidsOnNetwork.mockResolvedValue([]);
  stepFailed = jest
    .spyOn(defaultLogger.approval.revoke, 'stepFailed')
    .mockImplementation(() => ({}) as never);
  mockGetAccountAddressForApi.mockResolvedValue('TOwnerPlaceholder');
  mockEstimateFee.mockImplementation(async ({ encodedTx }) => ({
    common: { nativeSymbol: 'TRX', nativeTokenPrice: 1 },
    gas: [{ gasPrice: feeNativeByTx[encodedTx.txID] ?? '0', gasLimit: '1' }],
  }));
});

describe('getRevokeGroupKey', () => {
  it('is the same for one account on one network only', () => {
    const key = getRevokeGroupKey(tx('a'));

    expect(getRevokeGroupKey(tx('b'))).toBe(key);
    expect(getRevokeGroupKey(tx('c', EVM_ACCOUNT, TRON))).not.toBe(key);
    expect(getRevokeGroupKey(tx('d', TRON_ACCOUNT, ETH))).not.toBe(key);
  });
});

describe('orderRevokeTxsByGroup', () => {
  const uuids = (txs: IUnsignedTxPro[]) => txs.map((item) => item.uuid);

  it('puts the txs of a group next to each other, groups in the order they first appear', () => {
    const ordered = orderRevokeTxsByGroup([
      tx('evm-1', EVM_ACCOUNT, ETH),
      tx('tron-1'),
      tx('evm-2', EVM_ACCOUNT, ETH),
      tx('bsc-1', EVM_ACCOUNT, 'evm--56'),
      tx('tron-2'),
      tx('evm-3', EVM_ACCOUNT, ETH),
    ]);

    expect(uuids(ordered)).toEqual([
      'evm-1',
      'evm-2',
      'evm-3',
      'tron-1',
      'tron-2',
      'bsc-1',
    ]);
  });

  it('keeps a list that is already grouped as it is', () => {
    const txs = [tx('a'), tx('b'), tx('c', EVM_ACCOUNT, ETH)];

    expect(orderRevokeTxsByGroup(txs)).toEqual(txs);
    expect(orderRevokeTxsByGroup([])).toEqual([]);
  });

  it('returns the very txs it was given, and leaves the given list alone', () => {
    const first = tx('evm-1', EVM_ACCOUNT, ETH);
    const second = tx('tron-1');
    const third = tx('evm-2', EVM_ACCOUNT, ETH);
    const txs = [first, second, third];

    const ordered = orderRevokeTxsByGroup(txs);

    expect(ordered[0]).toBe(first);
    expect(ordered[1]).toBe(third);
    expect(ordered[2]).toBe(second);
    expect(txs).toEqual([first, second, third]);
  });

  it('tells two accounts on one network apart', () => {
    const ordered = orderRevokeTxsByGroup([
      tx('a-1', 'imported--195--a', TRON),
      tx('b-1', 'imported--195--b', TRON),
      tx('a-2', 'imported--195--a', TRON),
    ]);

    expect(uuids(ordered)).toEqual(['a-1', 'a-2', 'b-1']);
  });
});

describe('getRevokeFillUpAmount', () => {
  it('is what the balance is short of, rounded up to four significant digits', () => {
    expect(
      getRevokeFillUpAmount({ feeNative: '12', nativeBalance: '10' }),
    ).toBe('2');
    expect(
      getRevokeFillUpAmount({ feeNative: '27.123451', nativeBalance: '0' }),
    ).toBe('27.13');
    expect(
      getRevokeFillUpAmount({ feeNative: '0.000123411', nativeBalance: '0' }),
    ).toBe('0.0001235');
  });
});

const group = [tx('tx-1'), tx('tx-2'), tx('tx-3')];
const prepare = (
  overrides: Partial<Parameters<typeof prepareRevokeGroup>[0]> = {},
) =>
  prepareRevokeGroup({
    accountId: TRON_ACCOUNT,
    networkId: TRON,
    unsignedTxs: group,
    nativeBalance: '10',
    nonceRequired: false,
    acceptedRental: undefined,
    ...overrides,
  });
const groupUuids = ['tx-1', 'tx-2', 'tx-3'];

describe('getRevokeGroupFee', () => {
  it('is what the revokes burn when no rental is on offer', () => {
    expect(
      getRevokeGroupFee({
        resourceFee: resourceFeeOf(),
        isRentalEnabled: true,
      }),
    ).toEqual({
      amounts: [{ amount: '10', symbol: 'TRX' }],
      fiat: '2.5',
      replaced: undefined,
    });
  });

  it('stands in for what they would have burnt before free energy was delivered', () => {
    const fee = (claimedOriginalFee: string) =>
      getRevokeGroupFee({
        resourceFee: resourceFeeOf(),
        isRentalEnabled: true,
        claimedOriginalFee,
      }).replaced;
    expect(fee('13.5')).toEqual({ amount: '13.5', symbol: 'TRX' });
    // The energy that was delivered changed nothing of the fee.
    expect(fee('10')).toBeUndefined();
  });

  it('is the rental and what still burns with it, in place of the burn', () => {
    expect(
      getRevokeGroupFee({
        resourceFee: resourceFeeOf(trxRental),
        isRentalEnabled: true,
        claimedOriginalFee: '13.5',
      }),
    ).toEqual({
      amounts: [{ amount: '5.2', symbol: 'TRX' }],
      fiat: '1.3',
      replaced: { amount: '10', symbol: 'TRX' },
    });
  });

  it('names the token a rental is paid with, next to what still burns', () => {
    expect(
      getRevokeGroupFee({
        resourceFee: resourceFeeOf(usdtRental),
        isRentalEnabled: true,
      }),
    ).toEqual({
      amounts: [
        { amount: '1.5', symbol: 'USDT' },
        { amount: '0.2', symbol: 'TRX' },
      ],
      fiat: '1.55',
      replaced: { amount: '10', symbol: 'TRX' },
    });
    expect(
      getRevokeGroupFee({
        resourceFee: resourceFeeOf({ ...usdtRental, feeAfterRental: '0' }),
        isRentalEnabled: true,
      }).amounts,
    ).toEqual([{ amount: '1.5', symbol: 'USDT' }]);
  });

  it('is the burn again once the rental is switched off', () => {
    expect(
      getRevokeGroupFee({
        resourceFee: resourceFeeOf(trxRental),
        isRentalEnabled: false,
      }),
    ).toEqual({
      amounts: [{ amount: '10', symbol: 'TRX' }],
      fiat: '2.5',
      replaced: undefined,
    });
  });
});

describe('getRevokeGroupShortfall', () => {
  const shortfall = (
    nativeBalance: string | undefined,
    rental?: IBatchResourceFee['rental'],
    isRentalEnabled = true,
  ) =>
    getRevokeGroupShortfall({
      resourceFee: resourceFeeOf(rental),
      isRentalEnabled,
      nativeBalance,
    });

  it('asks for what all the revokes burn when nothing is rented', () => {
    expect(shortfall('10')).toBeUndefined();
    expect(shortfall('9.5')).toEqual({ fillUpAmount: '0.5', symbol: 'TRX' });
  });

  it('asks for the rental, what still burns and the reserve of the payment', () => {
    // 5 + 0.2 + 0.35, well under the 10 the revokes would burn.
    expect(shortfall('5.55', trxRental)).toBeUndefined();
    expect(shortfall('5.5', trxRental)).toEqual({
      fillUpAmount: '0.05',
      symbol: 'TRX',
    });
  });

  it('asks for the burn again once the rental is switched off', () => {
    expect(shortfall('5.55', trxRental, false)).toEqual({
      fillUpAmount: '4.45',
      symbol: 'TRX',
    });
  });

  it('checks a rental paid with a token against that token', () => {
    // TRX only has to cover what still burns and the reserve.
    expect(shortfall('0.55', usdtRental)).toBeUndefined();
    expect(shortfall('0.5', usdtRental)).toEqual({
      fillUpAmount: '0.05',
      symbol: 'TRX',
    });
    expect(shortfall('100', { ...usdtRental, payTokenBalance: '1' })).toEqual({
      fillUpAmount: '0.5',
      symbol: 'USDT',
    });
  });

  it('leaves a balance that could not be read to the node', () => {
    expect(shortfall(undefined)).toBeUndefined();
    expect(shortfall(undefined, trxRental)).toBeUndefined();
    // The token balance comes with the quote and is still checked.
    expect(
      shortfall(undefined, { ...usdtRental, payTokenBalance: '1' }),
    ).toEqual({ fillUpAmount: '0.5', symbol: 'USDT' });
  });
});

describe('getRevokeGroupAcceptedRental', () => {
  const accepted = (
    rental?: IBatchResourceFee['rental'],
    isRentalEnabled = true,
  ) =>
    getRevokeGroupAcceptedRental({
      resourceFee: resourceFeeOf(rental),
      isRentalEnabled,
    });

  it('is the rental on offer with what it takes from the native balance', () => {
    // 5 TRX for the order and 0.2 TRX that still burns.
    expect(accepted(trxRental)).toEqual({
      paySymbol: 'TRX',
      payAmount: '5',
      nativeCost: '5.2',
    });
    // Paid with a token, only what still burns leaves the native balance.
    expect(accepted(usdtRental)).toEqual({
      paySymbol: 'USDT',
      payAmount: '1.5',
      nativeCost: '0.2',
    });
  });

  it('is nothing without an offer, with the offer switched off, or before any estimate', () => {
    expect(accepted()).toBeUndefined();
    expect(accepted(trxRental, false)).toBeUndefined();
    expect(
      getRevokeGroupAcceptedRental({
        resourceFee: undefined,
        isRentalEnabled: true,
      }),
    ).toBeUndefined();
  });
});

// What the user accepted by pressing start with `trxRental` on the page.
const acceptedTrxRental = {
  paySymbol: 'TRX',
  payAmount: '5',
  nativeCost: '5.2',
};
// What a group that rents is prepared with, before anything is ordered.
const plannedTrxRental = (txCount = 3) => ({
  rentalInfo,
  paidFiat: '1.25',
  // 0.2 TRX still burns, the same part of it for each revoke.
  txFeeNative: new BigNumber('0.2').div(txCount).toFixed(),
  txFeeFiat: new BigNumber('0.2').div(txCount).times(0.25).toFixed(),
});

describe("prepareRevokeGroup: a group that shares its account's resources", () => {
  it('lets a group through with the rental it was started with, and orders nothing yet', async () => {
    const resourceFee = resourceFeeOf(trxRental);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(
      prepare({ acceptedRental: acceptedTrxRental }),
    ).resolves.toEqual({
      isReady: true,
      plan: {
        resourceFee,
        pendingUuids: groupUuids,
        rental: plannedTrxRental(),
      },
    });
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
    });
    // No revoke is estimated on its own, and the order waits for a revoke
    // that goes ahead.
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
  });

  it('takes a rental that got cheaper since', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(
      resourceFeeOf({ ...trxRental, payAmount: '4.5', feeAfterRental: '0' }),
    );

    await expect(
      prepare({ acceptedRental: acceptedTrxRental }),
    ).resolves.toMatchObject({
      isReady: true,
      plan: { rental: { paidFiat: '1.125', txFeeNative: '0' } },
    });
  });

  it.each([
    ['costs more', { ...trxRental, payAmount: '5.5' }],
    ['is paid with another token', usdtRental],
    ['leaves more to burn', { ...trxRental, feeAfterRental: '0.9' }],
  ])(
    'stops a group whose rental %s than what the user accepted',
    async (_, rental) => {
      const resourceFee = resourceFeeOf(rental);
      mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

      // The balance could pay for it: the terms are what stops the group,
      // and what is on offer now is handed back to be shown.
      await expect(
        prepare({ acceptedRental: acceptedTrxRental, nativeBalance: '100' }),
      ).resolves.toEqual({ isReady: false, isQuoteChanged: true, resourceFee });
    },
  );

  it('stops a group started with a rental when it cannot be estimated as a whole', async () => {
    await expect(
      prepare({ acceptedRental: acceptedTrxRental, nativeBalance: '100' }),
    ).resolves.toEqual({
      isReady: false,
      isQuoteChanged: true,
      resourceFee: undefined,
    });
    // It does not fall back to revokes that burn for themselves.
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('stops a group started with a rental when none is on offer and the burn would cost more', async () => {
    // 10 TRX to burn against the 5.2 TRX the rental was to take.
    const resourceFee = resourceFeeOf();
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(
      prepare({ acceptedRental: acceptedTrxRental, nativeBalance: '100' }),
    ).resolves.toEqual({ isReady: false, isQuoteChanged: true, resourceFee });
  });

  it('goes on without a rental when none is needed any more', async () => {
    // Free energy arrived meanwhile: 0.3 TRX burns, under the 5.2 TRX the
    // rental was to take.
    const resourceFee = { ...resourceFeeOf(), selfPaidFee: '0.3' };
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(
      prepare({ acceptedRental: acceptedTrxRental }),
    ).resolves.toEqual({
      isReady: true,
      plan: { resourceFee, pendingUuids: groupUuids, rental: undefined },
    });
  });

  it('plans no rental for a group started without one, whatever is on offer now', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));

    // The offer is not shown as taken either.
    await expect(prepare()).resolves.toEqual({
      isReady: true,
      plan: {
        resourceFee: resourceFeeOf(),
        pendingUuids: groupUuids,
        rental: undefined,
      },
    });
  });

  it('holds a group back that cannot pay for its rental', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));

    await expect(
      prepare({ acceptedRental: acceptedTrxRental, nativeBalance: '5' }),
    ).resolves.toEqual({
      isReady: false,
      fillUpAmount: '0.55',
      nativeSymbol: 'TRX',
    });
  });

  it('holds a group started without a rental back when it cannot burn for itself', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));

    await expect(prepare({ nativeBalance: '6' })).resolves.toEqual({
      isReady: false,
      fillUpAmount: '4',
      nativeSymbol: 'TRX',
    });
  });

  it('names the token a rental is short of', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(
      resourceFeeOf({ ...usdtRental, payTokenBalance: '1' }),
    );

    await expect(
      prepare({
        acceptedRental: {
          paySymbol: 'USDT',
          payAmount: '1.5',
          nativeCost: '0.2',
        },
      }),
    ).resolves.toEqual({
      isReady: false,
      fillUpAmount: '0.5',
      nativeSymbol: 'USDT',
    });
  });

  it('estimates a single revoke as a whole too', async () => {
    const resourceFee = resourceFeeOf();
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(prepare({ unsignedTxs: [group[0]] })).resolves.toEqual({
      isReady: true,
      plan: { resourceFee, pendingUuids: ['tx-1'] },
    });
  });

  it('leaves out the revokes an earlier attempt already put on the network', async () => {
    mockGetUuidsOnNetwork.mockResolvedValue(['tx-1']);
    const resourceFee = resourceFeeOf(trxRental);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(
      prepare({ acceptedRental: acceptedTrxRental }),
    ).resolves.toEqual({
      isReady: true,
      plan: {
        resourceFee,
        pendingUuids: ['tx-2', 'tx-3'],
        // What still burns is shared by the two revokes that are sent.
        rental: plannedTrxRental(2),
      },
    });
    // Asked of the records on the device, for the whole group.
    expect(mockGetUuidsOnNetwork).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
    });
    // Only the two that are still to be sent are priced.
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: [group[1], group[2]],
    });
  });

  it('estimates nothing when every revoke is already on the network', async () => {
    mockGetUuidsOnNetwork.mockResolvedValue(groupUuids);

    // Also for a group that was started with a rental: there is nothing
    // left to rent for.
    await expect(
      prepare({ acceptedRental: acceptedTrxRental }),
    ).resolves.toEqual({ isReady: true, plan: { pendingUuids: [] } });
    expect(mockEstimateBatchResourceFee).not.toHaveBeenCalled();
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('checks revoke by revoke when a group without a rental cannot be estimated as a whole', async () => {
    feeNativeByTx = { 'tx-1': '4', 'tx-2': '4', 'tx-3': '4.5' };

    await expect(prepare()).resolves.toEqual({
      isReady: false,
      fillUpAmount: '2.5',
      nativeSymbol: 'TRX',
    });
    // Which step failed is kept for diagnosis, with the error itself.
    expect(stepFailed).toHaveBeenCalledWith({
      step: 'groupEstimate',
      networkId: TRON,
      error: expect.objectContaining({ message: 'congested' }),
    });
  });

  it('sums up only the revokes still to be sent when it checks revoke by revoke', async () => {
    mockGetUuidsOnNetwork.mockResolvedValue(['tx-3']);
    feeNativeByTx = { 'tx-1': '4', 'tx-2': '4', 'tx-3': '4.5' };

    await expect(prepare()).resolves.toEqual({
      isReady: true,
      plan: { pendingUuids: ['tx-1', 'tx-2'] },
    });
    expect(mockEstimateFee).toHaveBeenCalledTimes(2);
  });
});

describe('isRevokeGroupToPrepare', () => {
  const toPrepare = (plan: IRevokeGroupPlan | undefined, uuid: string) =>
    isRevokeGroupToPrepare({ plan, uuid });
  const rental = plannedTrxRental();

  it('prepares a group that was not prepared yet, and then leaves it alone', () => {
    expect(toPrepare(undefined, 'tx-1')).toBe(true);
    expect(toPrepare({}, 'tx-1')).toBe(false);
    expect(toPrepare({ pendingUuids: groupUuids }, 'tx-2')).toBe(false);
  });

  it('keeps a rental that waits for the revoke it was planned for first', () => {
    expect(toPrepare({ pendingUuids: groupUuids, rental }, 'tx-1')).toBe(false);
  });

  it('prepares again when that revoke was passed without an order', () => {
    // tx-1 was skipped: a quote that still counts it would be paid for
    // nothing.
    expect(toPrepare({ pendingUuids: groupUuids, rental }, 'tx-2')).toBe(true);
  });

  it('leaves a planned rental alone at a revoke it is not for', () => {
    expect(toPrepare({ pendingUuids: ['tx-2', 'tx-3'], rental }, 'tx-1')).toBe(
      false,
    );
  });

  it('leaves a rental alone once it is ordered', () => {
    expect(
      toPrepare(
        { pendingUuids: groupUuids, rental: { ...rental, validUntil: 5 } },
        'tx-2',
      ),
    ).toBe(false);
  });
});

describe('takeRevokeTxRental', () => {
  const planWith = (validUntil?: number): IRevokeGroupPlan => ({
    pendingUuids: ['tx-2', 'tx-3'],
    rental: { ...plannedTrxRental(2), validUntil },
  });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  });

  it('is the rental of the group for the revokes it was planned for', () => {
    const plan = planWith(1_000_001);

    expect(takeRevokeTxRental({ plan, uuid: 'tx-2' })).toBe(plan.rental);
    // One that is only replayed takes nothing of it.
    expect(takeRevokeTxRental({ plan, uuid: 'tx-1' })).toBeUndefined();
    expect(isRevokeOnNetwork({ plan, uuid: 'tx-1' })).toBe(true);
    expect(isRevokeOnNetwork({ plan, uuid: 'tx-2' })).toBe(false);
  });

  it('is the planned rental before it is ordered', () => {
    const plan = planWith();

    expect(takeRevokeTxRental({ plan, uuid: 'tx-2' })).toBe(plan.rental);
  });

  it('drops a rental that has run out, and says so once', () => {
    const plan = planWith(1_000_000);

    expect(takeRevokeTxRental({ plan, uuid: 'tx-2' })).toBe('expired');
    expect(plan.rental).toBeUndefined();
    // From then on the revokes pay for themselves.
    expect(takeRevokeTxRental({ plan, uuid: 'tx-2' })).toBeUndefined();
    expect(takeRevokeTxRental({ plan, uuid: 'tx-3' })).toBeUndefined();
  });

  it('is nothing for a group without a plan or a rental', () => {
    expect(
      takeRevokeTxRental({ plan: undefined, uuid: 'tx-1' }),
    ).toBeUndefined();
    expect(takeRevokeTxRental({ plan: {}, uuid: 'tx-1' })).toBeUndefined();
    // On a network without shared resources no revoke is told apart.
    expect(isRevokeOnNetwork({ plan: {}, uuid: 'tx-1' })).toBe(false);
    expect(isRevokeOnNetwork({ plan: undefined, uuid: 'tx-1' })).toBe(false);
  });
});

describe('orderRevokeGroupRental', () => {
  const planOf = (pendingUuids = groupUuids): IRevokeGroupPlan => ({
    pendingUuids,
    rental: plannedTrxRental(pendingUuids.length),
  });
  const order = (plan: IRevokeGroupPlan, uuid = 'tx-1') =>
    orderRevokeGroupRental({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: [tx('evm-1', EVM_ACCOUNT, ETH), ...group],
      plan,
      uuid,
    });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockPreActionsBeforeSending.mockResolvedValue({
      preSendTx: { txid: 'payment', orderId: 'order-1' },
    });
  });

  it('orders once for all the revokes of the group, and says what it cost', async () => {
    const plan = planOf();

    await expect(order(plan)).resolves.toBe('1.25');
    // Nine of the ten minutes that were rented.
    expect(plan.rental?.validUntil).toBe(1_000_000 + 9 * 60 * 1000);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
      tronResourceRentalInfo: rentalInfo,
    });

    // The next revoke of the group finds it ordered.
    await expect(order(plan, 'tx-2')).resolves.toBeUndefined();
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
  });

  it('orders for the revokes still to be sent only', async () => {
    const plan = planOf(['tx-2', 'tx-3']);

    // tx-1 is only replayed: nothing is ordered at its turn.
    await expect(order(plan, 'tx-1')).resolves.toBeUndefined();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();

    await expect(order(plan, 'tx-2')).resolves.toBe('1.25');
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith(
      expect.objectContaining({ unsignedTxs: [group[1], group[2]] }),
    );
  });

  // The revoke the order was made for is signed with it: paying for a rental
  // and then burning for that revoke as well would cost the user twice.
  it('counts on resources rented for a minute or less for the revoke signed right after the order only', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const plan = planOf();
    plan.rental = {
      ...plannedTrxRental(),
      rentalInfo: { ...rentalInfo, resourcePrice: { price: 80, minutes: 1 } },
    };

    await order(plan);
    expect(takeRevokeTxRental({ plan, uuid: 'tx-1' })).toMatchObject({
      rentalInfo: plan.rental.rentalInfo,
    });

    now.mockReturnValue(1_000_000 + 30 * 1000);
    expect(takeRevokeTxRental({ plan, uuid: 'tx-2' })).toBe('expired');
  });

  it('orders nothing for a group without a rental', async () => {
    await expect(order({ pendingUuids: groupUuids })).resolves.toBeUndefined();
    await expect(order({})).resolves.toBeUndefined();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
  });

  it('counts on no rental when the revokes are settled by an earlier order', async () => {
    mockPreActionsBeforeSending.mockResolvedValue({
      preActionsOutcome: 'unknown',
    });
    const plan = planOf();

    // Nothing was paid now, and the revoke is checked again as one that
    // pays for itself.
    await expect(order(plan)).resolves.toBeUndefined();
    expect(takeRevokeTxRental({ plan, uuid: 'tx-1' })).toBe('expired');
    expect(plan.rental).toBeUndefined();
  });

  it('fails when the order cannot be made or paid', async () => {
    mockPreActionsBeforeSending.mockRejectedValue(
      new OneKeyLocalError('Order failed'),
    );
    const plan = planOf();

    await expect(order(plan)).rejects.toThrow('Order failed');
    expect(plan.rental?.validUntil).toBeUndefined();
  });
});

// The whole group could not be estimated: each revoke is estimated on its
// own and the sum is checked.
describe('prepareRevokeGroup: a group estimated revoke by revoke', () => {
  // Nothing is known of the group as a whole, and nothing is shown for it.
  const readyWithoutEstimate = {
    isReady: true,
    plan: { pendingUuids: groupUuids },
  };

  it('lets a group through when the balance covers the fees of all its txs', async () => {
    feeNativeByTx = { 'tx-1': '3', 'tx-2': '3', 'tx-3': '3' };

    await expect(prepare()).resolves.toEqual(readyWithoutEstimate);
    expect(mockEstimateFee).toHaveBeenCalledTimes(3);
    expect(mockGetAccountAddressForApi).toHaveBeenCalledTimes(1);
    expect(mockGetAccountAddressForApi).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
    });
    mockEstimateFee.mock.calls.forEach(([params]) => {
      expect(params).toMatchObject({
        accountId: TRON_ACCOUNT,
        networkId: TRON,
        accountAddress: 'TOwnerPlaceholder',
      });
    });
  });

  it('lets a group through when the fees take the whole balance', async () => {
    feeNativeByTx = { 'tx-1': '3', 'tx-2': '3', 'tx-3': '4' };

    await expect(prepare()).resolves.toEqual(readyWithoutEstimate);
  });

  it('holds a group back with what the balance is short of for all its txs', async () => {
    // Each tx alone could be paid for.
    feeNativeByTx = { 'tx-1': '4', 'tx-2': '4', 'tx-3': '4.5' };

    await expect(prepare()).resolves.toEqual({
      isReady: false,
      fillUpAmount: '2.5',
      nativeSymbol: 'TRX',
    });
  });

  it('holds a group back when the account has nothing', async () => {
    feeNativeByTx = { 'tx-1': '4', 'tx-2': '4', 'tx-3': '4' };

    await expect(prepare({ nativeBalance: '0' })).resolves.toEqual({
      isReady: false,
      fillUpAmount: '12',
      nativeSymbol: 'TRX',
    });
  });

  it('estimates a few txs at a time', async () => {
    const many = Array.from({ length: 8 }, (_, index) => tx(`tx-${index}`));
    let inFlight = 0;
    let maxInFlight = 0;
    mockEstimateFee.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => {
        setTimeout(resolve, 2);
      });
      inFlight -= 1;
      return {
        common: { nativeSymbol: 'TRX', nativeTokenPrice: 1 },
        gas: [{ gasPrice: '1', gasLimit: '1' }],
      };
    });

    await expect(prepare({ unsignedTxs: many })).resolves.toMatchObject({
      isReady: true,
    });
    expect(mockEstimateFee).toHaveBeenCalledTimes(8);
    expect(maxInFlight).toBe(3);
  });

  it('does not check a group on a network with a nonce', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };

    await expect(
      prepare({
        accountId: EVM_ACCOUNT,
        networkId: ETH,
        nonceRequired: true,
      }),
    ).resolves.toEqual({ isReady: true, plan: {} });
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(mockEstimateBatchResourceFee).not.toHaveBeenCalled();
    expect(mockGetAccountAddressForApi).not.toHaveBeenCalled();
    // The records of earlier attempts are only read where a group is priced
    // as a whole.
    expect(mockGetUuidsOnNetwork).not.toHaveBeenCalled();
  });

  it('leaves a single tx to the check at its own turn', async () => {
    feeNativeByTx = { 'tx-1': '40' };

    await expect(prepare({ unsignedTxs: [group[0]] })).resolves.toEqual({
      isReady: true,
      plan: { pendingUuids: ['tx-1'] },
    });
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('lets a group through when its balance is not known', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };

    await expect(prepare({ nativeBalance: undefined })).resolves.toEqual(
      readyWithoutEstimate,
    );
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('lets a group through when a fee cannot be read', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };
    mockEstimateFee.mockRejectedValueOnce(new OneKeyLocalError('network'));

    await expect(prepare()).resolves.toEqual(readyWithoutEstimate);
  });

  it('lets a group through when the address of the account cannot be read', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };
    mockGetAccountAddressForApi.mockRejectedValueOnce(
      new OneKeyLocalError('no account'),
    );

    await expect(prepare()).resolves.toEqual(readyWithoutEstimate);
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(stepFailed).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'groupFeeSum', networkId: TRON }),
    );
  });
});
