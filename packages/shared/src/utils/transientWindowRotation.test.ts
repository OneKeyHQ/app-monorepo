import {
  acquireTransientWindowRotation,
  isTransientWindowRotationActive,
} from './transientWindowRotation';

describe('transientWindowRotation', () => {
  it('is active while a rotation is held', () => {
    expect(isTransientWindowRotationActive()).toBe(false);

    const release = acquireTransientWindowRotation();
    expect(isTransientWindowRotationActive()).toBe(true);

    release();
    expect(isTransientWindowRotationActive()).toBe(false);
  });

  it('stays active until every holder has released', () => {
    const releaseFirst = acquireTransientWindowRotation();
    const releaseSecond = acquireTransientWindowRotation();

    releaseFirst();
    // A second release must not end the other holder's rotation.
    releaseFirst();
    expect(isTransientWindowRotationActive()).toBe(true);

    releaseSecond();
    expect(isTransientWindowRotationActive()).toBe(false);
  });
});
