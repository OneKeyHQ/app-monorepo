import { EDeviceType } from '@onekeyfe/hd-shared';

import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_MAX_FEE_LIMIT,
} from '@onekeyhq/shared/src/consts/chainConsts';

import {
  getTronBulkSendFeeLimit,
  getTronBulkSendMaxTransfersPerTx,
} from './bulkSendUtils';

describe('getTronBulkSendFeeLimit', () => {
  const energyPrice = 100;

  it('keeps the default limit for a batch that fits it', () => {
    // 2 USDT recipients measured on chain: 343,252 energy, 41 TRX with margin
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 343_252,
        transferCount: 2,
        energyPrice,
      }),
    ).toBe(TRON_DEFAULT_FEE_LIMIT);
  });

  it('follows the simulated energy of a batch past the default limit', () => {
    // 30 USDT recipients holding none: 4,787,806 energy, past the 1.5M
    // energy the default 150 TRX buys
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 4_787_806,
        transferCount: 30,
        energyPrice,
      }),
    ).toBe(574_536_720);
  });

  it('assumes the costliest known transfer when the call cannot be simulated', () => {
    const feeLimit = getTronBulkSendFeeLimit({
      requiredEnergy: undefined,
      transferCount: 50,
      energyPrice,
    });
    // (30,000 + 160,000 * 50) * 1.2 * 100 sun
    expect(feeLimit).toBe(963_600_000);
    // Covers the 7,962,490 energy 50 such recipients measured
    expect(feeLimit).toBeGreaterThan(7_962_490 * energyPrice);
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 0,
        transferCount: 50,
        energyPrice,
      }),
    ).toBe(feeLimit);
  });

  it('follows the energy price', () => {
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 4_787_806,
        transferCount: 30,
        energyPrice: 210,
      }),
    ).toBe(1_206_527_112);
  });

  it('never exceeds the chain maximum', () => {
    expect(
      getTronBulkSendFeeLimit({
        requiredEnergy: 200_000_000,
        transferCount: 50,
        energyPrice,
      }),
    ).toBe(TRON_MAX_FEE_LIMIT);
  });
});

describe('getTronBulkSendMaxTransfersPerTx', () => {
  const token = { isNativeToken: false };
  const native = { isNativeToken: true };

  it.each([
    [EDeviceType.Pro],
    [EDeviceType.Pro2],
    [EDeviceType.Touch],
    [undefined],
  ])('keeps the chain limit for %s', (deviceType) => {
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 50,
        deviceType,
        ...token,
        isSameAmount: false,
      }),
    ).toBe(50);
  });

  it.each([
    [EDeviceType.Classic],
    [EDeviceType.Classic1s],
    [EDeviceType.ClassicPure],
    [EDeviceType.Mini],
  ])('fits the call data %s signs', (deviceType) => {
    // 100 + 64n and 68 + 64n bytes within 2048
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 50,
        deviceType,
        ...token,
        isSameAmount: false,
      }),
    ).toBe(30);
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 50,
        deviceType,
        ...native,
        isSameAmount: false,
      }),
    ).toBe(30);
  });

  it('lets a Classic take more recipients of one shared amount', () => {
    // 132 + 32n and 100 + 32n bytes within 2048: 59 and 60 recipients
    const limits = [token, native].map((asset) =>
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 200,
        deviceType: EDeviceType.Classic1s,
        ...asset,
        isSameAmount: true,
      }),
    );
    expect(limits).toEqual([59, 60]);
    // The chain limit still applies
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: 50,
        deviceType: EDeviceType.Classic1s,
        ...token,
        isSameAmount: true,
      }),
    ).toBe(50);
  });

  it('applies the device limit when the vault sets none', () => {
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: undefined,
        deviceType: EDeviceType.Classic1s,
        ...token,
        isSameAmount: false,
      }),
    ).toBe(30);
    expect(
      getTronBulkSendMaxTransfersPerTx({
        maxTransfersPerTx: undefined,
        deviceType: EDeviceType.Pro,
        ...token,
        isSameAmount: false,
      }),
    ).toBeUndefined();
  });
});
