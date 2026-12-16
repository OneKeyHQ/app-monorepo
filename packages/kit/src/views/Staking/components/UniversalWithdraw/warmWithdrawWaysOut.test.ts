import {
  buildWaysOutFirstFrameKey,
  readFirstFrame,
} from '../../../Earn/pages/EarnRouter/earnFirstFrameCache';

import {
  buildWithdrawWaysOutKey,
  keepWithdrawWaysOutShape,
} from './warmWithdrawWaysOut';

const args = {
  networkId: 'evm--1',
  providerName: 'test-provider',
  symbol: 'TOKEN',
};

describe('withdrawal ways placeholder shape', () => {
  it('keeps only the placeholder shape of a quote, for its coin when no vault is sent', () => {
    keepWithdrawWaysOutShape({
      ...args,
      confirmation: {
        withdrawPath: {
          type: 'withdrawPath',
          data: {
            confirmBoxes: [
              {
                title: { text: 'Private title' },
                description: { text: '123' },
                subtitle: { text: 'Tomorrow' },
                subtitleDescription: { text: '2%' },
              },
              { title: { text: 'Second' }, description: { text: '456' } },
            ],
          },
        },
      },
    });
    expect(readFirstFrame(buildWaysOutFirstFrameKey(args))).toBeUndefined();
    expect(readFirstFrame(buildWithdrawWaysOutKey(args))).toEqual([
      {
        title: { text: '' },
        description: { text: '' },
        subtitle: { text: ' ' },
        subtitleDescription: { text: ' ' },
      },
      {
        title: { text: '' },
        description: { text: '' },
        subtitle: undefined,
        subtitleDescription: undefined,
      },
    ]);
  });

  it('does not replace cached shape with an absent response', () => {
    const key = {
      networkId: args.networkId,
      providerName: 'absent-provider',
      symbol: 'TOKEN',
    };
    keepWithdrawWaysOutShape(key);
    expect(readFirstFrame(buildWithdrawWaysOutKey(key))).toBeUndefined();
  });

  // WD-07: the shape was kept per protocol, so one vault's ways stood in for
  // another vault's that has none
  it("keeps a vault's ways for that vault and coin only", () => {
    keepWithdrawWaysOutShape({
      networkId: args.networkId,
      providerName: 'Spark',
      symbol: 'USDC',
      vault: '0xVaultA',
      confirmation: {
        withdrawPath: {
          type: 'withdrawPath',
          data: {
            confirmBoxes: [
              { title: { text: 'Instant' }, description: { text: '1' } },
              { title: { text: 'Queued' }, description: { text: '1' } },
            ],
          },
        },
      },
    });
    const vaultA = {
      networkId: args.networkId,
      providerName: 'spark',
      symbol: 'usdc',
      vault: '0xvaulta',
    };
    expect(readFirstFrame(buildWithdrawWaysOutKey(vaultA))).toHaveLength(2);
    expect(
      readFirstFrame(buildWithdrawWaysOutKey({ ...vaultA, vault: '0xvaultb' })),
    ).toBeUndefined();
    expect(
      readFirstFrame(buildWithdrawWaysOutKey({ ...vaultA, symbol: 'usdt' })),
    ).toBeUndefined();
  });
});
