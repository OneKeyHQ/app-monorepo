import appGlobals from '@onekeyhq/shared/src/appGlobals';

import { InstallScene } from './install';

describe('InstallScene', () => {
  it('forwards direct install attribution with $insertId and $timestamp to server while redacting them from local logs', async () => {
    const trackEventAsync = jest.fn(async () => {});
    const originalAnalytics = appGlobals.$analytics;
    appGlobals.$analytics = {
      trackEventAsync,
    } as unknown as typeof appGlobals.$analytics;

    try {
      const scene = new InstallScene();
      scene.scopeName = 'app';
      scene.sceneName = 'install';
      const emitSpy = jest.spyOn(scene, '_emitLog');

      await scene.reportDirectInstallAttribution({
        utmSource: 'official_website',
        utmMedium: 'direct_download',
        attributionSource: 'direct_install_inferred',
        installChannel: 'macosARM',
        $insertId: 'direct_install:test-uuid',
        $timestamp: 1_760_000_000_000,
      });

      expect(trackEventAsync).toHaveBeenCalledTimes(1);
      expect(trackEventAsync).toHaveBeenCalledWith('installAttribution', {
        utmSource: 'official_website',
        utmMedium: 'direct_download',
        attributionSource: 'direct_install_inferred',
        installChannel: 'macosARM',
        $insertId: 'direct_install:test-uuid',
        $timestamp: 1_760_000_000_000,
      });

      const localEmitCall = emitSpy.mock.calls.find(
        ([methodName]) => methodName === 'logInstallAttribution',
      );
      expect(localEmitCall).toBeDefined();
      expect(localEmitCall?.[1]).toEqual([
        {
          utmSource: 'official_website',
          utmMedium: 'direct_download',
          attributionSource: 'direct_install_inferred',
          installChannel: 'macosARM',
        },
      ]);
    } finally {
      appGlobals.$analytics = originalAnalytics;
    }
  });
});
