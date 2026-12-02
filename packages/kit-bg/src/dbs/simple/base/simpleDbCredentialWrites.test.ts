import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  drainSimpleDbCredentialWrites,
  runSimpleDbCredentialWrite,
} from './simpleDbFacadeCompatibility';

describe('SimpleDB credential writes during app reset', () => {
  afterEach(() => resetUtils.endResetting());

  it('waits for admitted writes and rejects new ones until reset ends', async () => {
    const gate = Promise.withResolvers<void>();
    const first = runSimpleDbCredentialWrite(() => gate.promise);
    resetUtils.startResetting();
    const second = jest.fn().mockResolvedValue(undefined);
    await expect(runSimpleDbCredentialWrite(second)).rejects.toThrow(
      'Cannot perform operation while resetting',
    );
    expect(second).not.toHaveBeenCalled();

    const drained = jest.fn();
    const waiting = drainSimpleDbCredentialWrites().then(drained);
    await Promise.resolve();
    expect(drained).not.toHaveBeenCalled();
    gate.resolve();
    await first;
    await waiting;
    expect(drained).toHaveBeenCalledTimes(1);

    resetUtils.endResetting();
    await runSimpleDbCredentialWrite(second);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
