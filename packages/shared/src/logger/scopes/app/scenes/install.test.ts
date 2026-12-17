/* cspell:ignore gbraid gclid wbraid */
import { BaseScene } from '../../../base/baseScene';

import { InstallScene } from './install';

import type { IAppleAdsAttributionLogParams } from './install';

describe('install attribution diagnostics', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps the original combined event for App Clip and ordinary Play installs', async () => {
    const scene = new InstallScene();
    const emit = jest
      .spyOn(BaseScene.prototype, '_emitLog')
      .mockResolvedValue(undefined);
    const clip = { clickId: 'clip', route: '/clip/market' };
    const play = { utmSource: 'onekey.so' };
    await scene.reportAppClipInstallAttribution(clip);
    await scene.reportGooglePlayInstallAttribution(play);
    expect(emit).toHaveBeenCalledTimes(2);
    for (const params of [clip, play]) {
      expect(emit).toHaveBeenCalledWith(
        'installAttribution',
        [params],
        [
          expect.objectContaining({ type: 'local' }),
          expect.objectContaining({ type: 'server', waitForServer: true }),
        ],
      );
    }
  });

  it('sends Google Ads click identifiers to analytics only', async () => {
    const scene = new InstallScene();
    const emit = jest
      .spyOn(BaseScene.prototype, '_emitLog')
      .mockResolvedValue(undefined);
    const params = {
      $insertId: 'google_ads_install_attr:install-1:1757318400000',
      $timestamp: 1_757_318_400_000,
      gadSource: '1',
      gbraid: 'google-braid',
      gclid: 'google-click',
      utmSource: 'onekey.so',
      wbraid: 'web-braid',
    };

    await scene.reportGooglePlayInstallAttribution(params);

    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(
      'installAttribution',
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
