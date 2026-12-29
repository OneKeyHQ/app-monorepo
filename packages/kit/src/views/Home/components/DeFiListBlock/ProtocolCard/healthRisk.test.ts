import type { IDeFiProtocol } from '@onekeyhq/shared/types/defi';

import {
  formatHealthFactor,
  getHealthRisk,
  getProtocolsRisk,
} from './healthRisk';

function makeProtocol(healthFactors: (number | null)[]): IDeFiProtocol {
  return {
    protocol: 'aave',
    networkId: 'evm--1',
    owner: '0x1',
    categories: [],
    positions: healthFactors.map((healthFactor, index) => ({
      groupId: `position-${index}`,
      category: 'lending',
      poolName: 'Pool',
      poolFullName: 'Pool',
      value: '0',
      assets: [],
      debts: [],
      rewards: [],
      sourcePositions: [{ metrics: { healthFactor } }],
    })),
  } as unknown as IDeFiProtocol;
}

describe('getHealthRisk', () => {
  it('has no risk from 1.5 on, or without a health factor', () => {
    expect(getHealthRisk(undefined)).toBeUndefined();
    expect(getHealthRisk(1.5)).toBeUndefined();
    expect(getHealthRisk(3)).toBeUndefined();
  });

  it('is a caution from 1.1 to below 1.5', () => {
    expect(getHealthRisk(1.49)?.text).toBe('$textCaution');
    expect(getHealthRisk(1.15)?.text).toBe('$textCaution');
    expect(getHealthRisk(1.1)?.text).toBe('$textCaution');
  });

  it('is critical below 1.1', () => {
    expect(getHealthRisk(1.09)?.text).toBe('$textCritical');
    expect(getHealthRisk(1.09)?.textStrong).toBe('$textCriticalStrong');
  });
});

describe('formatHealthFactor', () => {
  it('keeps two decimals, and shows infinity as a sign', () => {
    expect(formatHealthFactor(1.234)).toBe('1.23');
    expect(formatHealthFactor(Number.POSITIVE_INFINITY)).toBe('∞');
  });
});

describe('getProtocolsRisk', () => {
  it('picks the lowest health factor across protocols and positions', () => {
    const risk = getProtocolsRisk([
      makeProtocol([2.4, 1.38]),
      makeProtocol([null, 1.06]),
    ]);
    expect(risk?.healthFactor).toBe(1.06);
    expect(risk?.risk.icon).toBe('$iconCritical');
  });

  it('says nothing while every loan is healthy', () => {
    expect(getProtocolsRisk([makeProtocol([2.99, 4.7])])).toBeUndefined();
  });

  it('ignores positions without a health factor', () => {
    expect(getProtocolsRisk([makeProtocol([null])])).toBeUndefined();
  });
});
