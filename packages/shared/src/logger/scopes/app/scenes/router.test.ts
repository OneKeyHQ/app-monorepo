import { RouterScene } from './router';

/*
yarn jest packages/shared/src/logger/scopes/app/scenes/router.test.ts
*/

describe('RouterScene', () => {
  const action = 'pushUrlAccountPage';

  it.each([`0x${'ab'.repeat(32)}`, 'ab'.repeat(32)])(
    'logs a pushed route without the address %s',
    (address) => {
      const scene = new RouterScene();
      const emitLog = jest.spyOn(scene, '_emitLog').mockReturnValue(undefined);
      scene.pushRoute({ action, address });
      expect(emitLog).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(emitLog.mock.calls)).toContain(action);
      expect(JSON.stringify(emitLog.mock.calls)).not.toContain(address);
    },
  );

  it('logs a pushed route with an ordinary address', () => {
    const scene = new RouterScene();
    const emitLog = jest.spyOn(scene, '_emitLog').mockReturnValue(undefined);
    const address = `0x${'ab'.repeat(20)}`;
    scene.pushRoute({ action, address });
    expect(JSON.stringify(emitLog.mock.calls)).toContain(address);
  });
});
