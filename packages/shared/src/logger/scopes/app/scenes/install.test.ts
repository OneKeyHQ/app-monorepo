/* cspell:ignore gbraid gclid wbraid */
import appGlobals from '@onekeyhq/shared/src/appGlobals';

import { BaseScene } from '../../../base/baseScene';

import { InstallScene } from './install';

import type { IAppleAdsAttributionLogParams } from './install';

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

describe('install attribution diagnostics', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps local and server payloads identical for App Clip and ordinary Play installs', async () => {
    const scene = new InstallScene();
    const emit = jest
      .spyOn(BaseScene.prototype, '_emitLog')
      .mockResolvedValue(undefined);
    const clip = { clickId: 'clip', route: '/clip/market' };
    const play = { utmSource: 'onekey.so' };
    await scene.reportAppClipInstallAttribution(clip);
    await scene.reportGooglePlayInstallAttribution(play);
    expect(emit).toHaveBeenCalledTimes(4);
    for (const params of [clip, play]) {
      expect(emit).toHaveBeenCalledWith(
        'logInstallAttribution',
        [params],
        [expect.objectContaining({ type: 'local' })],
      );
      expect(emit).toHaveBeenCalledWith(
        'installAttribution',
        [params],
        [expect.objectContaining({ type: 'server', waitForServer: true })],
      );
    }
  });

  it('sends Google Ads and web identifiers to analytics only', async () => {
    const scene = new InstallScene();
    const emit = jest
      .spyOn(BaseScene.prototype, '_emitLog')
      .mockResolvedValue(undefined);
    const params = {
      $insertId: 'google_ads_install_attr:install-1:1757318400000',
      $timestamp: 1_757_318_400_000,
      clickId: 'legacy-click',
      click_id: 'web-click',
      web_instance_id: 'browser',
      gadSource: '1',
      gbraid: 'google-braid',
      gclid: 'google-click',
      utmSource: 'onekey.so',
      wbraid: 'web-braid',
    };

    await scene.reportGooglePlayInstallAttribution(params);

    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(
      'logInstallAttribution',
      [{ gadSource: '1', utmSource: 'onekey.so' }],
      [expect.objectContaining({ type: 'local' })],
    );
    expect(emit).toHaveBeenCalledWith(
      'installAttribution',
      [params],
      [expect.objectContaining({ type: 'server' })],
    );
  });

  it('logs Apple Ads diagnostic steps to local logs only', () => {
    const scene = new InstallScene();
    const emit = jest
      .spyOn(BaseScene.prototype, '_emitLog')
      .mockResolvedValue(undefined);
    const params: IAppleAdsAttributionLogParams = {
      step: 'exchange_start',
      installer: 'testFlight',
      installedAt: 1_757_318_400_000,
      tokenLength: 28,
    };

    scene.appleAdsAttribution(params);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'appleAdsAttribution',
      [params],
      [expect.objectContaining({ type: 'local' })],
    );
  });
});
