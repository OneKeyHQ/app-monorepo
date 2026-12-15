import type { IToken } from '@onekeyhq/shared/types/token';

import { PageScene } from './page';

it('only emits approved diagnostic fields to local storage', () => {
  const scene = new PageScene();
  const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
  const attemptId = '76be0352-f8a3-4128-94f2-39d7983ceb18';
  const error = Object.assign(new Error('synthetic private wallet address'), {
    name: 'AxiosError',
    code: 'ERR_NETWORK',
    config: { headers: { authorization: 'synthetic token' } },
  });

  scene.workflowDiagnostic(
    {
      flow: 'funding',
      step: 'resolveBroadcastAcceptance',
      reason: 'sourceFinalityUnavailable',
      networkId: 'evm--1',
      attemptId,
    },
    error,
  );

  expect(emit).toHaveBeenCalledWith(
    'workflowDiagnostic',
    [
      {
        flow: 'funding',
        step: 'resolveBroadcastAcceptance',
        reason: 'sourceFinalityUnavailable',
        networkId: 'evm--1',
        attemptId,
        errorName: 'AxiosError',
        errorCode: 'ERR_NETWORK',
      },
    ],
    [{ type: 'local', level: 'warn' }],
  );
  scene.workflowDiagnostic(
    {
      flow: 'funding',
      step: 'restoreSwapHistory',
      networkId: 'synthetic private network',
      attemptId: '0xsynthetic-transaction-hash',
    },
    Object.assign(new Error('synthetic private details'), {
      name: 'synthetic private name',
      code: 'synthetic private code',
    }),
  );
  expect(emit).toHaveBeenLastCalledWith(
    'workflowDiagnostic',
    [
      {
        flow: 'funding',
        step: 'restoreSwapHistory',
        reason: undefined,
        networkId: undefined,
        attemptId: undefined,
        errorName: undefined,
        errorCode: undefined,
      },
    ],
    [{ type: 'local', level: 'warn' }],
  );
});

// 12-06 G5.6: the Earn funnel events carry the design the screen showed, so a
// non-native window can be split into D (768 px and wider) and P
describe('Earn funnel layout', () => {
  const token = { symbol: 'ETH', address: '' } as IToken;

  it('carries the layout on the funnel events', () => {
    const scene = new PageScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    scene.enterEarn({ layout: 'P' });
    expect(emit).toHaveBeenLastCalledWith(
      'enterEarn',
      [{ layout: 'P' }],
      expect.anything(),
    );
    scene.earnModeSwitch({ mode: 'borrow', switchType: 'tap', layout: 'D' });
    expect(emit).toHaveBeenLastCalledWith(
      'earnModeSwitch',
      [{ mode: 'borrow', switchType: 'tap', layout: 'D' }],
      expect.anything(),
    );
    scene.selectAsset({ tokenSymbol: 'USDC', layout: 'D' });
    expect(emit).toHaveBeenLastCalledWith(
      'selectAsset',
      [{ tokenSymbol: 'USDC', layout: 'D' }],
      expect.anything(),
    );
    scene.selectProvider({
      network: 'Ethereum',
      stakeProvider: 'lido',
      layout: 'P',
    });
    expect(emit).toHaveBeenLastCalledWith(
      'selectProvider',
      [{ network: 'Ethereum', stakeProvider: 'lido', layout: 'P' }],
      expect.anything(),
    );
    scene.staking({ token, stakingProtocol: 'lido', layout: 'D' });
    expect(emit).toHaveBeenLastCalledWith(
      'staking',
      [
        {
          tokenSymbol: 'ETH',
          tokenAddress: '',
          stakingProtocol: 'lido',
          layout: 'D',
        },
      ],
      expect.anything(),
    );
    scene.unstaking({ token, stakingProtocol: 'everstake', layout: 'P' });
    expect(emit).toHaveBeenLastCalledWith(
      'unstaking',
      [
        {
          tokenSymbol: 'ETH',
          tokenAddress: '',
          stakingProtocol: 'everstake',
          layout: 'P',
        },
      ],
      expect.anything(),
    );
  });

  it('keeps the payloads of callers that pass no layout', () => {
    const scene = new PageScene();
    const emit = jest.spyOn(scene, '_emitLog').mockImplementation(() => {});
    scene.enterEarn();
    expect(emit).toHaveBeenLastCalledWith('enterEarn', [{}], expect.anything());
    scene.selectAsset({ tokenSymbol: 'USDC' });
    expect(emit).toHaveBeenLastCalledWith(
      'selectAsset',
      [{ tokenSymbol: 'USDC', layout: undefined }],
      expect.anything(),
    );
  });
});
