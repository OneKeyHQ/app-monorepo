import { EKytRiskLevel } from '@onekeyhq/shared/types/kyt';
import type { IKytRiskFactor } from '@onekeyhq/shared/types/kyt';

import {
  getKytRiskSummary,
  getKytTransferAmount,
  getKytTransferSender,
  isKytTaggedSender,
} from './kytRiskDetailUtils';

// Shape of a real test-env result (evm--1 USDT transfer, 2026-12).
const directTheftPartial: IKytRiskFactor = {
  category: 'illicit_activity',
  entity: 'Theft',
  exposureType: 'direct',
  hops: 1,
  amountUsd: 65.863,
  percent: 75.992,
};

const directTheftWhole: IKytRiskFactor = {
  ...directTheftPartial,
  percent: 100,
};

const indirectMixerWhole: IKytRiskFactor = {
  category: 'mixer',
  entity: 'Tornado.Cash',
  exposureType: 'indirect',
  hops: 2,
  amountUsd: 1200,
  percent: 100,
};

describe('isKytTaggedSender', () => {
  it.each([
    ['no factors', [], false],
    [
      'direct exposure covering the whole transfer',
      [{ ...directTheftWhole, amountUsd: 0 }],
      true,
    ],
    ['direct exposure with volume still counts', [directTheftWhole], true],
    ['direct exposure covering part of it', [directTheftPartial], false],
    ['indirect exposure covering all of it', [indirectMixerWhole], false],
    [
      'mixed direct and indirect',
      [directTheftWhole, indirectMixerWhole],
      false,
    ],
    ['missing share', [{ ...directTheftWhole, percent: undefined }], false],
  ] as const)('%s', (_name, factors, expected) => {
    expect(isKytTaggedSender([...factors])).toBe(expected);
  });
});

describe('getKytRiskSummary', () => {
  it('shows a low result without factors as no significant risk', () => {
    expect(
      getKytRiskSummary({ level: EKytRiskLevel.Low, factors: [] }),
    ).toEqual({ variant: 'clean', isTaggedSender: false });
  });

  it('keeps a low result with factors as low', () => {
    expect(
      getKytRiskSummary({
        level: EKytRiskLevel.Low,
        factors: [directTheftPartial],
      }),
    ).toEqual({ variant: 'low', isTaggedSender: false });
  });

  it('marks a severe transfer from a tagged sender', () => {
    expect(
      getKytRiskSummary({
        level: EKytRiskLevel.Severe,
        factors: [directTheftWhole],
      }),
    ).toEqual({ variant: 'severe', isTaggedSender: true });
  });

  it('does not treat a partial direct exposure as a tagged sender', () => {
    expect(
      getKytRiskSummary({
        level: EKytRiskLevel.Severe,
        factors: [directTheftPartial],
      }),
    ).toEqual({ variant: 'severe', isTaggedSender: false });
  });

  it.each([EKytRiskLevel.Checking, EKytRiskLevel.Failed])(
    'has no result content while %s',
    (level) => {
      expect(getKytRiskSummary({ level, factors: [directTheftWhole] })).toEqual(
        { variant: 'unknown', isTaggedSender: false },
      );
    },
  );
});

describe('getKytTransferSender', () => {
  it('names the sender when every matching receive comes from it', () => {
    expect(getKytTransferSender(['0xAbC', '0xAbC'])).toBe('0xAbC');
  });

  it('names no sender when the same token came from several addresses', () => {
    expect(getKytTransferSender(['0xabc', '0xdef'])).toBeUndefined();
    expect(getKytTransferSender(['0xdef', '0xabc'])).toBeUndefined();
    // Base58 addresses differing only in case are different addresses.
    expect(getKytTransferSender(['TAbc', 'Tabc'])).toBeUndefined();
  });

  it('names no sender without a matching receive or an address', () => {
    expect(getKytTransferSender([])).toBeUndefined();
    expect(getKytTransferSender([''])).toBeUndefined();
    expect(getKytTransferSender(['0xabc', undefined])).toBeUndefined();
  });
});

describe('getKytTransferAmount', () => {
  it('adds up every receive of the checked token', () => {
    expect(getKytTransferAmount(['0.1'])).toBe('0.1');
    expect(getKytTransferAmount(['0.1', '0.2', '1000000.000000000001'])).toBe(
      '1000000.300000000001',
    );
  });

  it('shows no amount rather than part of it', () => {
    expect(getKytTransferAmount([])).toBeUndefined();
    expect(getKytTransferAmount(['0.1', undefined])).toBeUndefined();
    expect(getKytTransferAmount(['0.1', ''])).toBeUndefined();
  });
});
