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
