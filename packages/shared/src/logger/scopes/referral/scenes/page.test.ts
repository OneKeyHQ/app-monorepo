import { PageScene } from './page';

describe('referral binding diagnostics', () => {
  it('excludes wallet addresses from local and server events', () => {
    const scene = new PageScene();
    const emit = jest.spyOn(scene, '_emitLog').mockResolvedValue(undefined);
    const event = {
      referralCode: 'ABC123',
      networkId: 'evm--1',
      source: 'onboarding_dialog',
    } as const;
    const params = { ...event, address: '0xabc' };

    scene.referralBindingCompleted(params);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'referralBindingCompleted',
      [event],
      expect.arrayContaining([
        expect.objectContaining({ type: 'local' }),
        expect.objectContaining({ type: 'server' }),
      ]),
    );
  });
});
