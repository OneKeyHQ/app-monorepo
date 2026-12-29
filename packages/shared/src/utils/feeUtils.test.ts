import BigNumber from 'bignumber.js';

import {
  calculateFeeForSend,
  calculateStarknetTotalFee,
  calculateTotalFeeNative,
  calculateTxExtraFee,
  getStarknetFeeForBudget,
  isRetiredMegafuelEstimate,
} from './feeUtils';

import type { IFeeInfoUnit } from '../../types/fee';
import type { IDecodedTx } from '../../types/tx';

/*
yarn jest packages/shared/src/utils/feeUtils.test.ts
*/

const osmosisCommon: IFeeInfoUnit['common'] = {
  feeDecimals: 6,
  feeSymbol: 'OSMO',
  nativeDecimals: 6,
  nativeSymbol: 'OSMO',
};

const ethereumCommon: IFeeInfoUnit['common'] = {
  feeDecimals: 9,
  feeSymbol: 'Gwei',
  nativeDecimals: 18,
  nativeSymbol: 'ETH',
};

describe('getStarknetFeeForBudget', () => {
  const feeInfo = {
    common: {
      feeDecimals: 18,
      feeSymbol: 'STRK',
      nativeDecimals: 18,
      nativeSymbol: 'STRK',
    },
    feeStarknet: {
      l1Gas: {
        maxAmount: '0',
        maxPricePerUnit: '9',
        estimatedPricePerUnit: '6',
      },
      l2Gas: {
        maxAmount: '5',
        maxPricePerUnit: '8',
        estimatedPricePerUnit: '5',
      },
      l1DataGas: {
        maxAmount: '9',
        maxPricePerUnit: '4',
        estimatedPricePerUnit: '3',
      },
      overallFee: '25',
      deployAccountFee: '10',
    },
  };

  it.each([
    ['0.000000000000000061', undefined, undefined],
    ['0.000000000000000062', '5', '3'],
    ['0.000000000000000086', '8', '4'],
    ['0.000000000000000131', '12', '6'],
  ])(
    'respects gas prices and the total cap %s',
    (maxFee, l2Price, l1DataPrice) => {
      const feeStarknet = getStarknetFeeForBudget({ feeInfo, maxFee });
      if (l2Price === undefined) {
        expect(feeStarknet).toBeUndefined();
      } else {
        expect(feeStarknet).toEqual({
          ...feeInfo.feeStarknet,
          l2Gas: { ...feeInfo.feeStarknet.l2Gas, maxPricePerUnit: l2Price },
          l1DataGas: {
            ...feeInfo.feeStarknet.l1DataGas,
            maxPricePerUnit: l1DataPrice,
          },
        });
        expect(
          calculateStarknetTotalFee({
            feeInfo: { ...feeInfo, feeStarknet },
          }).lte(maxFee),
        ).toBe(true);
      }
    },
  );
});

describe('calculateTxExtraFee', () => {
  const decodedTx = {
    extraInfo: { createTokenAccountFee: { amount: '0.00203928' } },
  } as IDecodedTx;

  it.each([
    ['0.00148844', '0.00148844'],
    ['0', '0'],
    [undefined, '0.00203928'],
  ])(
    'prefers calculated rent %s without double counting',
    (solanaRent, expected) => {
      expect(
        new BigNumber(calculateTxExtraFee({ decodedTx, solanaRent })).toFixed(),
      ).toBe(expected);
    },
  );

  it('preserves other transactions when aggregating mixed rent sources', () => {
    const rentAmounts = ['0.00148844', undefined, '0', '0.00148844'];
    const total = rentAmounts.reduce(
      (sum, solanaRent) =>
        sum.plus(calculateTxExtraFee({ decodedTx, solanaRent })),
      new BigNumber(0),
    );

    expect(total.toFixed()).toBe('0.00501616');
  });

  it('keeps transactions without extra fees at zero', () => {
    expect(
      new BigNumber(
        calculateTxExtraFee({
          decodedTx: { extraInfo: null } as IDecodedTx,
        }),
      ).toFixed(),
    ).toBe('0');
  });
});

describe('calculateTotalFeeNative', () => {
  it('rounds fractional base units up to what the chain charges (OK-61701)', () => {
    // 1,247,032 gas × 0.0025 uosmo/gas = 3117.58 uosmo → 3118 uosmo on chain
    expect(
      calculateTotalFeeNative({
        amount: '0.00311758',
        feeInfo: { common: osmosisCommon },
      }),
    ).toBe('0.003118');
  });

  it('keeps integral base units unchanged', () => {
    expect(
      calculateTotalFeeNative({
        amount: '0.003118',
        feeInfo: { common: osmosisCommon },
      }),
    ).toBe('0.003118');
    // 21,000 gas × 20 gwei = 420,000 gwei = 0.00042 ETH
    expect(
      calculateTotalFeeNative({
        amount: '420000',
        feeInfo: { common: ethereumCommon },
      }),
    ).toBe('0.00042');
    expect(
      calculateTotalFeeNative({
        amount: '0',
        feeInfo: { common: osmosisCommon },
      }),
    ).toBe('0');
  });

  it('adds baseFee before rounding', () => {
    // 0.5 + 0.7 base units = 1.2 → 2 base units
    expect(
      calculateTotalFeeNative({
        amount: '0.0000005',
        feeInfo: { common: { ...osmosisCommon, baseFee: '0.0000007' } },
      }),
    ).toBe('0.000002');
    expect(
      calculateTotalFeeNative({
        amount: '0.0000005',
        feeInfo: { common: { ...osmosisCommon, baseFee: '0.0000007' } },
        withoutBaseFee: true,
      }),
    ).toBe('0.000001');
  });
});

describe('calculateFeeForSend', () => {
  it('reports the on-chain Cosmos fee for display, fiat and balance checks', () => {
    const feeInfo: IFeeInfoUnit = {
      common: osmosisCommon,
      gas: { gasPrice: '0.0000000025', gasLimit: '1247032' },
    };
    const result = calculateFeeForSend({ feeInfo, nativeTokenPrice: 2 });
    expect(result.totalNative).toBe('0.003118');
    expect(result.totalNativeMin).toBe('0.003118');
    expect(result.totalNativeForDisplay).toBe('0.003118');
    expect(result.totalNativeMinForDisplay).toBe('0.003118');
    expect(result.totalFiat).toBe('0.006236');
    expect(result.totalFiatForDisplay).toBe('0.006236');
  });

  it('leaves EVM legacy fees untouched', () => {
    const feeInfo: IFeeInfoUnit = {
      common: ethereumCommon,
      gas: { gasPrice: '20', gasLimit: '21000' },
    };
    const result = calculateFeeForSend({ feeInfo, nativeTokenPrice: 1000 });
    expect(result.totalNative).toBe('0.00042');
    expect(result.totalFiat).toBe('0.42');
  });
});

describe('isRetiredMegafuelEstimate', () => {
  it.each([
    ['a MegaFuel payer', { payer: 'megafuel' }],
    [
      'a sponsorable eligibility block',
      { megafuelEligible: { sponsorable: true } },
    ],
    [
      'a zeroed gas price that carries the original price',
      { gas: [{ gasPrice: '0', gasLimit: '21000', originalGasPrice: '0.05' }] },
    ],
    [
      'an original price on a later fee tier without a payer',
      {
        gas: [
          { gasPrice: '0.05', gasLimit: '21000' },
          { gasPrice: '0', gasLimit: '21000', originalGasPrice: 0.05 },
        ],
      },
    ],
  ])('flags %s', (_name, estimate) => {
    expect(isRetiredMegafuelEstimate(estimate)).toBe(true);
  });

  it.each([
    ['a self-paid estimate', { payer: 'user', gas: [{ gasPrice: '0.05' }] }],
    [
      'a Gas Account estimate',
      { payer: 'gasAccount', gasAccountEligible: true, gasEIP1559: [{}] },
    ],
    [
      'an eligibility block that is not sponsorable',
      { megafuelEligible: { sponsorable: false, sponsorName: '' } },
    ],
    [
      'an empty or zero original price',
      {
        gas: [
          { gasPrice: '0.05', originalGasPrice: '' },
          { originalGasPrice: '0' },
        ],
      },
    ],
    [
      'an estimate without legacy gas tiers',
      { gasEIP1559: [{}], gas: undefined },
    ],
    ['a missing estimate', undefined],
  ])('accepts %s', (_name, estimate) => {
    expect(isRetiredMegafuelEstimate(estimate)).toBe(false);
  });
});
