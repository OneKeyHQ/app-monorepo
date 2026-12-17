import platformEnv from '@onekeyhq/shared/src/platformEnv';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

describe('SimpleDB credential writes during app reset', () => {
  afterEach(() => {
    resetUtils.setCredentialResetState();
    resetUtils.endResetting();
    jest.restoreAllMocks();
  });

  it('waits for admitted writes and rejects new ones until reset ends', async () => {
    const gate = Promise.withResolvers<void>();
    const first = resetUtils.runSimpleDbCredentialWrite(() => gate.promise);
    resetUtils.startResetting();
    const second = jest.fn().mockResolvedValue(undefined);
    await expect(resetUtils.runSimpleDbCredentialWrite(second)).rejects.toThrow(
      'Cannot perform operation while resetting',
    );
    expect(second).not.toHaveBeenCalled();

    const drained = jest.fn();
    const waiting = resetUtils.drainSimpleDbCredentialWrites().then(drained);
    await Promise.resolve();
    expect(drained).not.toHaveBeenCalled();
    gate.resolve();
    await first;
    await waiting;
    expect(drained).toHaveBeenCalledTimes(1);

    resetUtils.endResetting();
    await resetUtils.runSimpleDbCredentialWrite(second);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('blocks new desktop credential writes under another renderer’s exclusive lock', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    const acquired = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const erase = resetUtils.withSimpleDbCredentialResetLock(async () => {
      acquired.resolve();
      await release.promise;
    }, Date.now() + 5000);
    try {
      await acquired.promise;
      const write = jest.fn(async () => 'saved');
      await expect(
        resetUtils.runSimpleDbCredentialWrite(write),
      ).rejects.toThrow('Cannot perform operation while resetting');
      expect(write).not.toHaveBeenCalled();
      release.resolve();
      await erase;
      await expect(resetUtils.runSimpleDbCredentialWrite(write)).resolves.toBe(
        'saved',
      );
    } finally {
      release.resolve();
      await erase;
    }
  });

  it('checks the persisted marker and the startup generation before a write', async () => {
    const read = jest.fn().mockResolvedValue({
      pending: false,
      generation: 'current',
    });
    resetUtils.setCredentialResetState({ read, generation: 'current' });
    const write = jest.fn().mockResolvedValue('saved');
    await expect(resetUtils.runSimpleDbCredentialWrite(write)).resolves.toBe(
      'saved',
    );

    read.mockResolvedValueOnce({ pending: true, generation: 'current' });
    await expect(resetUtils.runSimpleDbCredentialWrite(write)).rejects.toThrow(
      'Cannot perform operation while resetting',
    );
    read.mockResolvedValueOnce({ pending: false, generation: 'next' });
    await expect(resetUtils.runSimpleDbCredentialWrite(write)).rejects.toThrow(
      'Cannot perform operation while resetting',
    );
    expect(write).toHaveBeenCalledTimes(1);
  });
});
