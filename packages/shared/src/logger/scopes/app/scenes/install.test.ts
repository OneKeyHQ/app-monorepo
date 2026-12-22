import appGlobals from '@onekeyhq/shared/src/appGlobals';

import { InstallScene } from './install';

describe('InstallScene', () => {
  it('forwards direct install attribution with $insertId and $timestamp via waitForServer analytics', async () => {
    const trackEventAsync = jest.fn(async () => {});
    const originalAnalytics = appGlobals.$analytics;
    appGlobals.$analytics = {
      trackEventAsync,
    } as unknown as typeof appGlobals.$analytics;

    try {
      const scene = new InstallScene();
      scene.scopeName = 'app';
      scene.sceneName = 'install';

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
    } finally {
      appGlobals.$analytics = originalAnalytics;
    }
  });
});
