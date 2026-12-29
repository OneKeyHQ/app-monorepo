import { RevokeScene } from './revoke';

describe('approval.revoke.stepFailed', () => {
  const log = (error: unknown) => {
    const scene = new RevokeScene();
    const emit = jest
      .spyOn(scene, '_emitLog')
      .mockImplementation(() => undefined);
    scene.stepFailed({ step: 'groupEstimate', networkId: 'tron--0x1', error });
    return emit.mock.calls;
  };

  it('keeps which step failed and the kind of error, on the device only', () => {
    const calls = log(
      Object.assign(new Error('owner PLACEHOLDER_ADDRESS raw 0a02beef'), {
        name: 'OneKeyError',
        code: -32_000,
        data: { address: 'PLACEHOLDER_ADDRESS' },
      }),
    );

    expect(calls).toHaveLength(1);
    const [method, payload, metadata] = calls[0];
    expect(method).toBe('stepFailed');
    expect(payload).toEqual([
      {
        step: 'groupEstimate',
        networkId: 'tron--0x1',
        errorName: 'OneKeyError',
        errorCode: -32_000,
      },
    ]);
    expect(metadata.map(({ type }) => type)).toEqual(['local']);
  });

  it('never keeps the text of the error, which can carry an address or a tx', () => {
    const [[, payload]] = log(
      Object.assign(new Error('owner PLACEHOLDER_ADDRESS raw 0a02beef'), {
        // Only a numeric code is kept.
        code: 'PLACEHOLDER_ADDRESS',
        data: { rawTx: '0a02beef' },
      }),
    );

    expect(JSON.stringify(payload)).not.toContain('PLACEHOLDER_ADDRESS');
    expect(JSON.stringify(payload)).not.toContain('0a02beef');
  });

  it.each([[undefined], [null], ['network down'], [{ message: 'plain' }]])(
    'takes whatever was thrown: %p',
    (error) => {
      const [[, payload]] = log(error);

      expect(payload).toEqual([
        {
          step: 'groupEstimate',
          networkId: 'tron--0x1',
          errorName: undefined,
          errorCode: undefined,
        },
      ]);
    },
  );
});
