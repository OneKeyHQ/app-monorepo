import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

import { readEarnExitRows, readEarnUnstakingPeriod } from './earnExitWays';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { toastIfErrorDisable: jest.fn() },
}));

const quote = (boxes: unknown[]) =>
  ({
    withdrawPath: { type: 'confirm', data: { confirmBoxes: boxes } },
  }) as unknown as IStakeTransactionConfirmation;

describe("the ways out, read from the withdraw window's quote", () => {
  it("keeps each way in the quote's order: when it arrives, then what it costs", () => {
    expect(
      readEarnExitRows(
        quote([
          {
            withdrawType: 'queued',
            title: { text: 'Queued withdrawal' },
            description: { text: '100 USDT' },
            subtitle: { text: 'Claimable in ~ 7 day(s)' },
            subtitleDescription: {
              text: 'No withdrawal fee',
              color: '$textSuccess',
            },
          },
          {
            withdrawType: 'instant',
            title: { text: 'Instant withdrawal' },
            description: { text: '99.5 USDT' },
            subtitle: { text: 'Receive immediately' },
            subtitleDescription: { text: '0.5% fee by provider' },
          },
        ]),
      ),
    ).toEqual([
      {
        key: 'queued',
        lead: { text: 'Claimable in ~ 7 day(s)' },
        trail: { text: 'No withdrawal fee', color: '$textSuccess' },
      },
      {
        key: 'instant',
        lead: { text: 'Receive immediately' },
        trail: { text: '0.5% fee by provider' },
      },
    ]);
  });

  it('leads with the cost where a way names no time, and leaves out a way that names neither', () => {
    expect(
      readEarnExitRows(
        quote([
          {
            title: { text: 'Instant' },
            description: { text: '1 USDT' },
            subtitle: { text: ' ' },
            subtitleDescription: { text: 'No withdrawal fee' },
          },
          { title: { text: 'Plain' }, description: { text: '1 USDT' } },
        ]),
      ),
    ).toEqual([{ key: 'way-0', lead: { text: 'No withdrawal fee' } }]);
  });

  it('is empty for a quote with no ways: a plain withdrawal names none', () => {
    expect(readEarnExitRows(undefined)).toEqual([]);
    expect(
      readEarnExitRows({
        rewards: [{ title: { text: '100 USDT' } }],
      } as unknown as IStakeTransactionConfirmation),
    ).toEqual([]);
  });
});

describe("a staking protocol's wait, from its page's rules", () => {
  const rules = {
    title: { text: 'Rules' },
    items: [
      { title: { text: 'Min. deposit' }, description: { text: '0.01 ETH' } },
      {
        title: { text: 'Unstaking period' },
        description: { text: 'Up to 4 days' },
      },
    ],
  };

  it('takes the rule by the name the app has for it, whatever its place', () => {
    expect(readEarnUnstakingPeriod({ rules }, ' unstaking period ')).toEqual({
      label: 'Unstaking period',
      row: { key: 'period', lead: { text: 'Up to 4 days' } },
    });
  });

  it('takes no other rule for it', () => {
    expect(readEarnUnstakingPeriod({ rules }, 'Cooldown')).toBeUndefined();
    expect(
      readEarnUnstakingPeriod(undefined, 'Unstaking period'),
    ).toBeUndefined();
    expect(
      readEarnUnstakingPeriod(
        {
          rules: {
            ...rules,
            items: [
              {
                title: { text: 'Unstaking period' },
                description: { text: ' ' },
              },
            ],
          },
        },
        'Unstaking period',
      ),
    ).toBeUndefined();
  });
});
