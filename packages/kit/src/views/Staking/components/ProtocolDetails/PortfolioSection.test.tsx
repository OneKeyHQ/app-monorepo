/* eslint-disable import/first */

jest.mock('@onekeyhq/components', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('./ProtocolRewards', () => ({ ProtocolRewards: () => null }));

import { getPendingActivationDuration } from './PortfolioSection';

const DAY_SECONDS = 24 * 3600;

describe('getPendingActivationDuration', () => {
  it("names the wait from the provider's staking time, else the server's period", () => {
    expect(
      getPendingActivationDuration({
        pendingActive: '32',
        stakingTime: 3 * DAY_SECONDS,
        pendingActivatePeriod: '9 days',
      }),
    ).toBe('3 days');
    expect(
      getPendingActivationDuration({
        pendingActive: '0.5',
        pendingActivatePeriod: ' 2 days ',
      }),
    ).toBe('2 days');
  });

  it('gives none without a known wait, so the sentence is never left without it', () => {
    expect(
      getPendingActivationDuration({ pendingActive: '1' }),
    ).toBeUndefined();
    expect(
      getPendingActivationDuration({
        pendingActive: '1',
        stakingTime: 0,
        pendingActivatePeriod: ' ',
      }),
    ).toBeUndefined();
    expect(
      getPendingActivationDuration({
        pendingActive: '1',
        pendingActivatePeriod: 0,
      }),
    ).toBeUndefined();
  });

  it('leaves out a period without a unit, which would read as a broken sentence', () => {
    expect(
      getPendingActivationDuration({
        pendingActive: '0.5',
        pendingActivatePeriod: 5,
      }),
    ).toBeUndefined();
    expect(
      getPendingActivationDuration({
        pendingActive: '0.5',
        pendingActivatePeriod: ' 5 ',
      }),
    ).toBeUndefined();
  });

  it('gives none without stake pending activation', () => {
    expect(
      getPendingActivationDuration({ stakingTime: DAY_SECONDS }),
    ).toBeUndefined();
    expect(
      getPendingActivationDuration({
        pendingActive: '0',
        stakingTime: DAY_SECONDS,
      }),
    ).toBeUndefined();
  });
});
