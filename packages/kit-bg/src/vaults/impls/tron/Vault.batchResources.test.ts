/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.batchResources.test.ts

Approvals that are revoked together are signed one after another and share
the account's energy and bandwidth. Whether the account's own energy is
enough, what the txs burn, and what one rental for all of them costs are read
from the estimate of the whole batch, not from each tx on its own.
*/
import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ETronResourceRentalPayType } from '@onekeyhq/shared/types/fee';

import VaultTron from './Vault';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const accountId = "hd-1--m/44'/195'/0'/0/0";
const networkId = 'tron--0x2b6653dc';
const sender = 'TSender';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

const revokeTxs = (count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      ({
        uuid: `u${index + 1}`,
        encodedTx: {
          txID: `tx${index + 1}`,
          raw_data: { contract: [{ type: 'TriggerSmartContract' }] },
        } as unknown as IEncodedTxTron,
      }) as unknown as IUnsignedTxPro,
  );

const common = {
  feeDecimals: 6,
  feeSymbol: 'TRX',
  nativeDecimals: 6,
  nativeSymbol: 'TRX',
  nativeTokenPrice: 0.25,
};

// One batch answer: every tx takes 30,000 energy (100 sun each) and 345
// bandwidth (1,000 sun each), against what the account has of both. The
// bandwidth the account has is reported as one sum of its staked and its
// free pool, less what it used of them.
function batchAnswer({
  txCount,
  availableEnergy = 0,
  coveredBandwidth = 0,
  availableBandwidth = coveredBandwidth,
  quote,
}: {
  txCount: number;
  availableEnergy?: number;
  coveredBandwidth?: number;
  availableBandwidth?: number;
  quote?: Record<string, unknown>;
}) {
  const requiredEnergy = 30_000 * txCount;
  const requiredBandwidth = 345 * txCount;
  const energyDeficit = Math.max(requiredEnergy - availableEnergy, 0);
  const bandwidthDeficit = requiredBandwidth - coveredBandwidth;
  return {
    common: {
      ...common,
      baseFee: String((energyDeficit * 100 + bandwidthDeficit * 1000) / 1e6),
    },
    txFees: Array.from({ length: txCount }, () => ({ baseFee: '3' })),
    feeTron: [
      {
        requiredEnergy,
        requiredBandwidth,
        originalFee: requiredEnergy * 100 + requiredBandwidth * 1000,
        energyDeficit,
        bandwidthDeficit,
        accountInfo: {
          energyTotal: availableEnergy,
          energyUsed: 0,
          netTotal: availableBandwidth + 100,
          netUsed: 100,
        },
        ...quote,
      },
    ],
  };
}

const trxQuote = {
  saveTRX: '1.2',
  baseFeeAfterRental: '0.1',
  rentalPaymentResourcesIncluded: false,
  createOrderParams: {
    fromAddress: sender,
    pledgeAddress: sender,
    pledgeMinute: 10,
    pledgeNum: 60_000,
    pledgeBandwidthNum: 345,
  },
  info: {
    payCoinCode: 'TRX',
    payCoinAmt: '5.07',
    orderPrice: 80,
    pledgeMinute: 10,
    ratio: '1',
    exchangeFee: '0.1',
    purchaseTRXFee: '0',
    extraTrxNum: 0,
  },
  balances: { native: '100', [USDT]: '0' },
  tokenPrices: { native: '0.25', [USDT]: '1' },
};

function buildVault({
  watching,
  member = { isLoggedIn: false } as Record<string, unknown>,
}: { watching?: boolean; member?: Record<string, unknown> } = {}) {
  const batchEstimateFee = jest.fn();
  const estimateFee = jest.fn();
  // The node's energy price, as `eth_gasPrice` answers it.
  const sendProxyRequest = jest.fn().mockResolvedValue(['0x64']);
  const sendProxyRequestWithTrxRes = jest.fn().mockResolvedValue({ code: 0 });
  const updateTronClaimResourceInfo = jest.fn();
  const vault = Object.create(VaultTron.prototype) as VaultTron;
  Object.assign(vault, {
    accountId: watching ? 'watching--195--tron' : accountId,
    networkId,
    getAccountAddress: async () => sender,
    getNetwork: async () => ({ isTestnet: false }),
    backgroundApi: {
      servicePrime: { getLocalUserInfo: jest.fn().mockResolvedValue(member) },
      serviceGas: { batchEstimateFee, estimateFee },
      simpleDb: {
        chainResource: {
          getTronClaimResourceInfo: jest.fn(),
          updateTronClaimResourceInfo,
        },
      },
      serviceAccountProfile: { sendProxyRequest, sendProxyRequestWithTrxRes },
    },
  });
  // The estimate of one tx: 30,000 energy against what the account has.
  const answerFirstTx = (availableEnergy: number) =>
    estimateFee.mockResolvedValue({
      common: { ...common, baseFee: '3' },
      feeTron: [
        {
          requiredEnergy: 30_000,
          accountInfo: { energyTotal: availableEnergy, energyUsed: 0 },
        },
      ],
    });
  return {
    vault,
    batchEstimateFee,
    estimateFee,
    answerFirstTx,
    sendProxyRequest,
    sendProxyRequestWithTrxRes,
    updateTronClaimResourceInfo,
  };
}

const memberInfo = {
  isLoggedIn: true,
  isLoggedInOnServer: true,
  onekeyUserId: 'member',
};

describe('TRON free energy for txs that are signed together', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // The claim waits a second for the energy to be delivered.
  const claim = async (
    vault: VaultTron,
    request: Parameters<VaultTron['preActionsBeforeConfirm']>[0],
  ) => {
    const result = vault.preActionsBeforeConfirm(request);
    await jest.advanceTimersByTimeAsync(1500);
    return result;
  };

  it('claims when the batch is short of energy that covers each tx on its own', async () => {
    const { vault, batchEstimateFee, estimateFee, sendProxyRequestWithTrxRes } =
      buildVault({ member: memberInfo });
    const unsignedTxs = revokeTxs(3);
    // 40,000 energy covers any one of the three, not the three together.
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 3, availableEnergy: 40_000 }),
    );

    await expect(
      claim(vault, { unsignedTxs, estimateAsBatch: true }),
    ).resolves.toEqual({
      isTronResourceAutoClaimed: true,
      // What the whole batch burns as things stand: 50,000 energy and 1,035
      // bandwidth.
      txOriginalFee: { totalNative: '6.035', totalFiat: '1.50875' },
    });
    expect(batchEstimateFee).toHaveBeenCalledWith({
      accountId,
      networkId,
      encodedTxs: unsignedTxs.map((tx) => tx.encodedTx),
    });
    expect(estimateFee).not.toHaveBeenCalled();
    expect(sendProxyRequestWithTrxRes).toHaveBeenCalledTimes(1);
  });

  it('leaves the claim alone when the energy covers the whole batch', async () => {
    const { vault, batchEstimateFee, sendProxyRequestWithTrxRes } = buildVault({
      member: memberInfo,
    });
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 3, availableEnergy: 90_000 }),
    );
    await expect(
      claim(vault, { unsignedTxs: revokeTxs(3), estimateAsBatch: true }),
    ).resolves.toBeUndefined();
    expect(sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
  });

  it('counts the energy once for a batch that is estimated in parts', async () => {
    const { vault, batchEstimateFee, sendProxyRequestWithTrxRes } = buildVault({
      member: memberInfo,
    });
    const unsignedTxs = revokeTxs(52);
    // 1,500,000 energy covers the first 50 txs and covers the last 2, each
    // estimate says so; it does not cover all 52.
    batchEstimateFee
      .mockResolvedValueOnce(
        batchAnswer({ txCount: 50, availableEnergy: 1_500_000 }),
      )
      .mockResolvedValueOnce(
        batchAnswer({ txCount: 2, availableEnergy: 1_500_000 }),
      );

    await expect(
      claim(vault, { unsignedTxs, estimateAsBatch: true }),
    ).resolves.toMatchObject({ isTronResourceAutoClaimed: true });
    expect(batchEstimateFee.mock.calls).toEqual([
      [
        expect.objectContaining({
          encodedTxs: unsignedTxs.slice(0, 50).map((tx) => tx.encodedTx),
        }),
      ],
      [
        expect.objectContaining({
          encodedTxs: unsignedTxs.slice(50).map((tx) => tx.encodedTx),
        }),
      ],
    ]);
    expect(sendProxyRequestWithTrxRes).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['fails', () => Promise.reject(new Error('congested'))],
    [
      'says nothing of resources',
      () => Promise.resolve({ common, txFees: [] }),
    ],
  ])(
    'judges the first tx as before when the batch estimate %s',
    async (_, answer) => {
      jest
        .spyOn(defaultLogger.approval.revoke, 'stepFailed')
        .mockImplementation(() => ({}) as never);
      const short = buildVault({ member: memberInfo });
      short.batchEstimateFee.mockImplementation(answer);
      short.answerFirstTx(29_999);
      await expect(
        claim(short.vault, {
          unsignedTxs: revokeTxs(3),
          estimateAsBatch: true,
        }),
      ).resolves.toEqual({
        isTronResourceAutoClaimed: true,
        txOriginalFee: { totalNative: '3', totalFiat: '0.75' },
      });

      const covered = buildVault({ member: memberInfo });
      covered.batchEstimateFee.mockImplementation(answer);
      covered.answerFirstTx(30_000);
      await expect(
        claim(covered.vault, {
          unsignedTxs: revokeTxs(3),
          estimateAsBatch: true,
        }),
      ).resolves.toBeUndefined();
      expect(covered.sendProxyRequestWithTrxRes).not.toHaveBeenCalled();
    },
  );

  it('keeps why the batch could not be estimated for the claim', async () => {
    const stepFailed = jest
      .spyOn(defaultLogger.approval.revoke, 'stepFailed')
      .mockImplementation(() => ({}) as never);
    const error = new Error('congested');
    const { vault, batchEstimateFee, answerFirstTx } = buildVault({
      member: memberInfo,
    });
    batchEstimateFee.mockRejectedValue(error);
    answerFirstTx(30_000);

    await claim(vault, { unsignedTxs: revokeTxs(3), estimateAsBatch: true });

    expect(stepFailed.mock.calls).toEqual([
      [{ step: 'batchEstimateForClaim', networkId, error }],
    ]);
  });

  it('offers the guest a sign-in for the batch, under its first tx', async () => {
    const { vault, batchEstimateFee, sendProxyRequestWithTrxRes } =
      buildVault();
    batchEstimateFee.mockResolvedValue(batchAnswer({ txCount: 2 }));
    // The inventory says a claim for this address can still go through.
    sendProxyRequestWithTrxRes.mockResolvedValueOnce({ remaining: 1 });
    await expect(
      claim(vault, { unsignedTxs: revokeTxs(2), estimateAsBatch: true }),
    ).resolves.toEqual({ tronResourceLoginTxUuid: 'u1' });
  });

  it('asks nothing for a watching account', async () => {
    const { vault, batchEstimateFee, estimateFee } = buildVault({
      watching: true,
      member: memberInfo,
    });
    await expect(
      claim(vault, { unsignedTxs: revokeTxs(2), estimateAsBatch: true }),
    ).resolves.toBeUndefined();
    expect(batchEstimateFee).not.toHaveBeenCalled();
    expect(estimateFee).not.toHaveBeenCalled();
  });

  it('judges the first tx alone for every caller that does not ask for the batch', async () => {
    const { vault, batchEstimateFee, answerFirstTx, estimateFee } = buildVault({
      member: memberInfo,
    });
    // Covered on its own: no claim, however many txs follow it.
    answerFirstTx(30_000);
    await expect(
      claim(vault, { unsignedTxs: revokeTxs(3) }),
    ).resolves.toBeUndefined();
    expect(estimateFee).toHaveBeenCalledTimes(1);
    expect(batchEstimateFee).not.toHaveBeenCalled();
  });
});

describe('VaultTron.estimateBatchResourceFee', () => {
  it('reports what the batch takes and burns when no rental is offered', async () => {
    const { vault, batchEstimateFee, sendProxyRequest } = buildVault();
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 2, availableEnergy: 10_000 }),
    );
    await expect(
      vault.estimateBatchResourceFee({ unsignedTxs: revokeTxs(2) }),
    ).resolves.toEqual({
      nativeSymbol: 'TRX',
      nativeTokenPrice: 0.25,
      requiredEnergy: 60_000,
      requiredBandwidth: 690,
      selfPaidFee: '5.69',
    });
    // The energy price is only needed to plan around a rental payment.
    expect(sendProxyRequest).not.toHaveBeenCalled();
  });

  it('reads the rental paid in TRX and keeps a reserve for the payment itself', async () => {
    const { vault, batchEstimateFee } = buildVault();
    // The account covers one tx's bandwidth (345), less than a payment takes.
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 2, coveredBandwidth: 345, quote: trxQuote }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.selfPaidFee).toBe('6.345');
    expect(fee?.rental).toEqual({
      rentalInfo: expect.objectContaining({
        isResourceRentalNeeded: true,
        isResourceRentalEnabled: true,
        isSwapTrxEnabled: false,
        payType: ETronResourceRentalPayType.Native,
        createOrderParams: trxQuote.createOrderParams,
        resourcePrice: { price: 80, minutes: 10 },
      }),
      payAmount: '5.07',
      paySymbol: 'TRX',
      payPrice: '0.25',
      payTokenBalance: undefined,
      feeAfterRental: '0.1',
      // 350 bandwidth at 1,000 sun: the payment burns for its own when the
      // account has less than that to give.
      paymentReserve: '0.35',
    });
  });

  // A tx takes its bandwidth whole from one pool or burns for all of it, so
  // the payment pushes at most its own size and one tx out of the cover.
  it('reserves no more than the payment and one tx can push out of the cover', async () => {
    const { vault, batchEstimateFee } = buildVault();
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 4, coveredBandwidth: 1035, quote: trxQuote }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(4),
    });
    // 350 + 345 bandwidth, not the 1,035 the account covered.
    expect(fee?.rental?.paymentReserve).toBe('0.695');
  });

  // The balance check adds the reserve to what the rental costs: a reserve
  // for bandwidth the account has would turn away a user who can pay.
  it('keeps no reserve when the account has bandwidth to spare for the txs and the payment', async () => {
    const { vault, batchEstimateFee } = buildVault();
    // 690 for the txs, 350 for the payment, and room for a tx to fall short
    // in the staked and in the free pool (2 x 350).
    batchEstimateFee.mockResolvedValue(
      batchAnswer({
        txCount: 2,
        coveredBandwidth: 690,
        availableBandwidth: 1740,
        quote: trxQuote,
      }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.rental?.paymentReserve).toBe('0');
  });

  it('keeps the reserve when the bandwidth covers the txs and the payment only as one sum', async () => {
    const { vault, batchEstimateFee } = buildVault();
    // Split over two pools, 1,739 can still leave a tx short.
    batchEstimateFee.mockResolvedValue(
      batchAnswer({
        txCount: 2,
        coveredBandwidth: 690,
        availableBandwidth: 1739,
        quote: trxQuote,
      }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.rental?.paymentReserve).toBe('0.69');
  });

  it('reads the rental paid in USDT without buying TRX on top', async () => {
    const { vault, batchEstimateFee } = buildVault();
    batchEstimateFee.mockResolvedValue(
      batchAnswer({
        txCount: 2,
        quote: {
          ...trxQuote,
          info: {
            ...trxQuote.info,
            payCoinCode: 'USDT',
            payCoinAmt: '2.5',
            purchaseTRXFee: '1',
            extraTrxNum: 3,
          },
          balances: { native: '0.5', [USDT]: '9' },
        },
      }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.rental).toMatchObject({
      rentalInfo: {
        payType: ETronResourceRentalPayType.Token,
        isSwapTrxEnabled: false,
      },
      // Without the part that would buy TRX.
      payAmount: '1.5',
      paySymbol: 'USDT',
      payPrice: '1',
      payTokenBalance: '9',
    });
  });

  it('prices the reserve with the fallback energy price when the node cannot be asked', async () => {
    const { vault, batchEstimateFee, sendProxyRequest } = buildVault();
    sendProxyRequest.mockRejectedValue(new Error('offline'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 2, quote: trxQuote }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.rental?.paymentReserve).toBe('0.35');
  });

  it('keeps no reserve when the bandwidth price cannot be told', async () => {
    const { vault, batchEstimateFee, sendProxyRequest } = buildVault();
    // An energy price that would leave nothing of the fee for the bandwidth.
    sendProxyRequest.mockResolvedValue(['0x1a4']);
    batchEstimateFee.mockResolvedValue(
      batchAnswer({ txCount: 2, quote: trxQuote }),
    );
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(2),
    });
    expect(fee?.rental?.paymentReserve).toBe('0');
  });

  it('offers no rental for a batch that has to be estimated in parts', async () => {
    const { vault, batchEstimateFee } = buildVault();
    batchEstimateFee
      .mockResolvedValueOnce(batchAnswer({ txCount: 50, quote: trxQuote }))
      .mockResolvedValueOnce(batchAnswer({ txCount: 1, quote: trxQuote }));
    const fee = await vault.estimateBatchResourceFee({
      unsignedTxs: revokeTxs(51),
    });
    expect(fee).toMatchObject({
      requiredEnergy: 1_530_000,
      requiredBandwidth: 17_595,
      selfPaidFee: '170.595',
    });
    expect(fee?.rental).toBeUndefined();
  });

  it('fails when the batch cannot be estimated', async () => {
    const { vault, batchEstimateFee } = buildVault();
    batchEstimateFee.mockRejectedValue(new Error('congested'));
    await expect(
      vault.estimateBatchResourceFee({ unsignedTxs: revokeTxs(2) }),
    ).rejects.toThrow('congested');
  });
});
