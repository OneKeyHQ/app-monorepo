import { ETronResourceRentalPayType } from '../../types/fee';

import {
  buildTronRentalQuote,
  isTronFreeEnergyClaimable,
  parseTronAccountResources,
} from './tronResourceUtils';

import type { IFeeTron } from '../../types/fee';

/*
yarn jest packages/shared/src/utils/tronResourceUtils.test.ts
*/

describe('parseTronAccountResources', () => {
  it('sums paid and free quotas and subtracts both usages', () => {
    expect(
      parseTronAccountResources({
        EnergyLimit: 100,
        EnergyUsed: 30,
        freeEnergyLimit: 20,
        freeEnergyUsed: 5,
        NetLimit: 1000,
        NetUsed: 200,
        freeNetLimit: 600,
        freeNetUsed: 350,
      }),
    ).toEqual({
      energyAvailable: '85',
      energyTotal: '120',
      netAvailable: '1050',
      netTotal: '1600',
    });
  });

  it('treats missing fields as zero and never reports a negative balance', () => {
    expect(
      parseTronAccountResources({
        freeNetLimit: 600,
        freeNetUsed: 650,
      }),
    ).toEqual({
      energyAvailable: '0',
      energyTotal: '0',
      netAvailable: '0',
      netTotal: '600',
    });
  });
});

describe('isTronFreeEnergyClaimable', () => {
  it('accepts a pool with claims left when nothing else holds the address back', () => {
    expect(isTronFreeEnergyClaimable({ remaining: 3 })).toBe(true);
    expect(
      isTronFreeEnergyClaimable({
        remaining: 3,
        isReceived: false,
        monthRemain: 2,
        monthIPRemain: 5,
        success: true,
      }),
    ).toBe(true);
  });

  it.each([
    ['no answer', undefined],
    ['a rejected read', { remaining: 3, success: false }],
    ['an empty pool', { remaining: 0 }],
    ['a missing pool count', {}],
    ['an address that claimed today', { remaining: 3, isReceived: true }],
    ['a used-up address quota', { remaining: 3, monthRemain: 0 }],
    ['a used-up IP quota', { remaining: 3, monthIPRemain: 0 }],
  ])('refuses %s', (_, inventory) => {
    expect(isTronFreeEnergyClaimable(inventory)).toBe(false);
  });
});

describe('buildTronRentalQuote', () => {
  const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  const createOrderParams = {
    fromAddress: 'owner',
    pledgeAddress: 'owner',
    pledgeMinute: 10,
    pledgeNum: 67_528,
    pledgeBandwidthNum: 345,
  };
  // As the server sends it: amounts of a batch quote are strings.
  const buildFeeTron = (overrides: Record<string, unknown> = {}) =>
    ({
      requiredEnergy: 67_528,
      requiredBandwidth: 690,
      originalFee: 7_442_800,
      saveTRX: '1.41956',
      createOrderParams,
      info: {
        payCoinCode: 'TRX',
        payCoinAmt: '5.67824',
        orderPrice: 80,
        pledgeMinute: 10,
        ratio: '1',
        exchangeFee: '0.1',
        purchaseTRXFee: '0',
        extraTrxNum: 0,
      },
      balances: { native: '100', [USDT]: '12.5' },
      tokenPrices: { native: '0.285892', [USDT]: '0.999151' },
      ...overrides,
    }) as unknown as IFeeTron;

  it('offers nothing when the estimate carries no order params', () => {
    expect(
      buildTronRentalQuote({ feeTron: undefined, isTestnet: false }),
    ).toBeUndefined();
    expect(
      buildTronRentalQuote({
        feeTron: buildFeeTron({ createOrderParams: undefined }),
        isTestnet: false,
      }),
    ).toBeUndefined();
  });

  it('reads a quote paid in TRX', () => {
    expect(
      buildTronRentalQuote({ feeTron: buildFeeTron(), isTestnet: false }),
    ).toEqual({
      rentalInfo: {
        isResourceRentalNeeded: true,
        payType: ETronResourceRentalPayType.Native,
        payTokenInfo: {
          symbol: 'TRX',
          price: '0.285892',
          trxRatio: '1',
          exchangeFee: '0.1',
          payTxFeeAmount: '5.67824',
          payPurchaseTrxAmount: '0',
          extraTrxNum: 0,
          totalAmount: '5.67824',
        },
        saveTRX: '1.41956',
        createOrderParams,
        resourcePrice: { price: 80, minutes: 10 },
      },
      payToken: undefined,
    });
  });

  it('reads a quote of one tx that says it is paid in USDT', () => {
    const quote = buildTronRentalQuote({
      feeTron: buildFeeTron({
        payWithUSDT: true,
        info: {
          payCoinCode: 'USDT',
          payCoinAmt: 3.5,
          purchaseTRXFee: 1.5,
          extraTrxNum: 5,
          orderPrice: 80,
          pledgeMinute: 10,
          ratio: '0.29',
          exchangeFee: 0.1,
        },
      }),
      isTestnet: false,
    });
    expect(quote?.rentalInfo.payType).toBe(ETronResourceRentalPayType.Token);
    expect(quote?.rentalInfo.payTokenInfo).toEqual({
      symbol: 'USDT',
      price: '0.999151',
      trxRatio: '0.29',
      exchangeFee: 0.1,
      payTxFeeAmount: '2',
      payPurchaseTrxAmount: '1.5',
      extraTrxNum: 5,
      totalAmount: '3.5',
    });
    expect(quote?.payToken).toEqual({
      address: USDT,
      balance: '12.5',
      symbol: 'USDT',
    });
  });

  it('tells a USDT quote by its coin when the estimate does not say outright', () => {
    const quote = buildTronRentalQuote({
      feeTron: buildFeeTron({
        info: { payCoinCode: 'USDT', payCoinAmt: '2' },
      }),
      isTestnet: false,
    });
    expect(quote?.rentalInfo.payType).toBe(ETronResourceRentalPayType.Token);
    expect(quote?.payToken?.address).toBe(USDT);
  });

  it('keeps what the estimate says outright over the coin', () => {
    const quote = buildTronRentalQuote({
      feeTron: buildFeeTron({
        payWithUSDT: false,
        info: { payCoinCode: 'USDT', payCoinAmt: '2' },
      }),
      isTestnet: false,
    });
    expect(quote?.rentalInfo.payType).toBe(ETronResourceRentalPayType.Native);
    expect(quote?.payToken).toBeUndefined();
  });

  it('looks the pay token up among the testnet tokens on a testnet', () => {
    const quote = buildTronRentalQuote({
      feeTron: buildFeeTron({
        info: { payCoinCode: 'USDT', payCoinAmt: '2' },
        balances: { TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf: '7' },
        tokenPrices: {},
      }),
      isTestnet: true,
    });
    expect(quote?.payToken).toEqual({
      address: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
      balance: '7',
      symbol: 'USDT',
    });
    expect(quote?.rentalInfo.payTokenInfo?.price).toBe('0');
  });
});
