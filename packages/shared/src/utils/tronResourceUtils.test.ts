import {
  isTronFreeEnergyClaimable,
  parseTronAccountResources,
} from './tronResourceUtils';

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
