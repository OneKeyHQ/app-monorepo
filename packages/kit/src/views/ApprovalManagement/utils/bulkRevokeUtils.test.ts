import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETronResourceRentalPayType } from '@onekeyhq/shared/types/fee';
import type { IBatchResourceFee } from '@onekeyhq/shared/types/fee';

import {
  getRevokeFillUpAmount,
  getRevokeGroupFee,
  getRevokeGroupKey,
  getRevokeGroupShortfall,
  orderRevokeGroupRental,
  orderRevokeTxsByGroup,
  prepareRevokeGroup,
} from './bulkRevokeUtils';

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

beforeEach(() => {
  jest.clearAllMocks();
  feeNativeByTx = {};
  // Unless a test says otherwise the group cannot be estimated as a whole.
  mockEstimateBatchResourceFee.mockRejectedValue(
    new OneKeyLocalError('congested'),
  );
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
    isRentalEnabled: true,
    ...overrides,
  });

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

describe("prepareRevokeGroup: a group that shares its account's resources", () => {
  it('lets a group through with what it takes as a whole', async () => {
    const resourceFee = resourceFeeOf(trxRental);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(prepare()).resolves.toEqual({ isReady: true, resourceFee });
    expect(mockEstimateBatchResourceFee).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
    });
    // No revoke is estimated on its own.
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('holds a group back that cannot pay for its rental', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));

    await expect(prepare({ nativeBalance: '5' })).resolves.toEqual({
      isReady: false,
      fillUpAmount: '0.55',
      nativeSymbol: 'TRX',
    });
  });

  it('holds a group back that cannot burn for itself with the rental switched off', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFeeOf(trxRental));

    await expect(
      prepare({ nativeBalance: '6', isRentalEnabled: false }),
    ).resolves.toEqual({
      isReady: false,
      fillUpAmount: '4',
      nativeSymbol: 'TRX',
    });
  });

  it('names the token a rental is short of', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(
      resourceFeeOf({ ...usdtRental, payTokenBalance: '1' }),
    );

    await expect(prepare()).resolves.toEqual({
      isReady: false,
      fillUpAmount: '0.5',
      nativeSymbol: 'USDT',
    });
  });

  it('estimates a single revoke as a whole too', async () => {
    const resourceFee = resourceFeeOf(trxRental);
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(prepare({ unsignedTxs: [group[0]] })).resolves.toEqual({
      isReady: true,
      resourceFee,
    });
  });

  it('lets a group through when its balance is not known', async () => {
    const resourceFee = resourceFeeOf();
    mockEstimateBatchResourceFee.mockResolvedValue(resourceFee);

    await expect(prepare({ nativeBalance: undefined })).resolves.toEqual({
      isReady: true,
      resourceFee,
    });
  });

  it('checks revoke by revoke when the network has nothing to say of the whole', async () => {
    mockEstimateBatchResourceFee.mockResolvedValue(undefined);
    feeNativeByTx = { 'tx-1': '4', 'tx-2': '4', 'tx-3': '4.5' };

    await expect(prepare()).resolves.toEqual({
      isReady: false,
      fillUpAmount: '2.5',
      nativeSymbol: 'TRX',
    });
  });
});

describe('orderRevokeGroupRental', () => {
  const order = (resourceFee: IBatchResourceFee) =>
    orderRevokeGroupRental({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
      resourceFee,
    });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockPreActionsBeforeSending.mockResolvedValue({
      preSendTx: { txid: 'payment', orderId: 'order-1' },
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('orders once for all the revokes of the group', async () => {
    await expect(order(resourceFeeOf(trxRental))).resolves.toEqual({
      rentalInfo,
      paidFiat: '1.25',
      // 0.2 TRX still burns, a third of it for each revoke.
      txFeeNative: new BigNumber('0.2').div(3).toFixed(),
      txFeeFiat: new BigNumber('0.2').div(3).times(0.25).toFixed(),
      // Nine of the ten minutes that were rented.
      validUntil: 1_000_000 + 9 * 60 * 1000,
    });
    expect(mockPreActionsBeforeSending).toHaveBeenCalledTimes(1);
    expect(mockPreActionsBeforeSending).toHaveBeenCalledWith({
      accountId: TRON_ACCOUNT,
      networkId: TRON,
      unsignedTxs: group,
      tronResourceRentalInfo: rentalInfo,
    });
  });

  it("counts an order paid with a token at that token's worth", async () => {
    await expect(order(resourceFeeOf(usdtRental))).resolves.toMatchObject({
      paidFiat: '1.5',
    });
  });

  it('does not count on resources that were rented for a minute or less', async () => {
    const rental = await order(
      resourceFeeOf({
        ...trxRental,
        rentalInfo: { ...rentalInfo, resourcePrice: { price: 80, minutes: 1 } },
      }),
    );
    expect(rental?.validUntil).toBe(1_000_000);
  });

  it('orders nothing when no rental is on offer', async () => {
    await expect(order(resourceFeeOf())).resolves.toBeUndefined();
    expect(mockPreActionsBeforeSending).not.toHaveBeenCalled();
  });

  it('reports no rental when the revokes are settled by an earlier order', async () => {
    mockPreActionsBeforeSending.mockResolvedValue({
      preActionsOutcome: 'unknown',
    });
    await expect(order(resourceFeeOf(trxRental))).resolves.toBeUndefined();
  });

  it('fails when the order cannot be made or paid', async () => {
    mockPreActionsBeforeSending.mockRejectedValue(
      new OneKeyLocalError('Order failed'),
    );
    await expect(order(resourceFeeOf(trxRental))).rejects.toThrow(
      'Order failed',
    );
  });
});

// The whole group could not be estimated: each revoke is estimated on its
// own and the sum is checked.
describe('prepareRevokeGroup: a group estimated revoke by revoke', () => {
  it('lets a group through when the balance covers the fees of all its txs', async () => {
    feeNativeByTx = { 'tx-1': '3', 'tx-2': '3', 'tx-3': '3' };

    await expect(prepare()).resolves.toEqual({ isReady: true });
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

    await expect(prepare()).resolves.toEqual({ isReady: true });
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

    await expect(prepare({ unsignedTxs: many })).resolves.toEqual({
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
    ).resolves.toEqual({ isReady: true });
    expect(mockEstimateFee).not.toHaveBeenCalled();
    expect(mockEstimateBatchResourceFee).not.toHaveBeenCalled();
    expect(mockGetAccountAddressForApi).not.toHaveBeenCalled();
  });

  it('leaves a single tx to the check at its own turn', async () => {
    feeNativeByTx = { 'tx-1': '40' };

    await expect(prepare({ unsignedTxs: [group[0]] })).resolves.toEqual({
      isReady: true,
    });
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('lets a group through when its balance is not known', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };

    await expect(prepare({ nativeBalance: undefined })).resolves.toEqual({
      isReady: true,
    });
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('lets a group through when a fee cannot be read', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };
    mockEstimateFee.mockRejectedValueOnce(new OneKeyLocalError('network'));

    await expect(prepare()).resolves.toEqual({ isReady: true });
  });

  it('lets a group through when the address of the account cannot be read', async () => {
    feeNativeByTx = { 'tx-1': '40', 'tx-2': '40', 'tx-3': '40' };
    mockGetAccountAddressForApi.mockRejectedValueOnce(
      new OneKeyLocalError('no account'),
    );

    await expect(prepare()).resolves.toEqual({ isReady: true });
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });
});
