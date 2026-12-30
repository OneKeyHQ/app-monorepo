import { EUpdateStrategy } from '@onekeyhq/shared/src/appUpdate';
import type { IResponseAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import type { IDownloadPackageParams } from '@onekeyhq/shared/src/modules3rdParty/auto-update';

import { AppUpdateScene } from './appUpdate';

describe('AppUpdateScene log redaction', () => {
  it('redacts signed URL credentials and request headers without mutating caller params', () => {
    const scene = new AppUpdateScene();
    const downloadUrl =
      'https://user:pass@cdn.onekey.so/ota/full.zip?sig=secret-full-sig&expires=123#frag';
    const diffDownloadUrl =
      'https://cdn.onekey.so/ota/diff.zip?sig=secret-diff-sig&token=abc';
    const headers = {
      Authorization: 'Bearer super-secret-token',
      'X-OneKey-Request-Id': 'req-secret-123',
    };

    const params: IDownloadPackageParams = {
      latestVersion: '6.9.0',
      bundleVersion: '302',
      downloadUrl,
      diffDownloadUrl,
      sha256: 'a'.repeat(64),
      diffSha256: 'b'.repeat(64),
      signature: 'full-gpg-sig',
      diffSignature: 'diff-gpg-sig',
      headers,
    };

    const entries = [
      scene.startDownload(params),
      scene.startVerifyPackage(params),
      scene.startVerifyASC(params),
      scene.startDownloadASC(params),
    ] as unknown as Array<[IDownloadPackageParams]>;

    for (const [entry] of entries) {
      const text = JSON.stringify(entry);
      expect(text).not.toContain('secret-full-sig');
      expect(text).not.toContain('secret-diff-sig');
      expect(text).not.toContain('user:pass');
      expect(text).not.toContain('#frag');
      expect(text).not.toContain('super-secret-token');
      expect(text).not.toContain('req-secret-123');
      expect(entry.downloadUrl).toBe(
        'https://cdn.onekey.so/ota/full.zip?[REDACTED]',
      );
      expect(entry.diffDownloadUrl).toBe(
        'https://cdn.onekey.so/ota/diff.zip?[REDACTED]',
      );
      expect(entry.headers).toEqual({
        Authorization: '[REDACTED]',
        'X-OneKey-Request-Id': '[REDACTED]',
      });
    }

    // Downloader parameters must remain untouched.
    expect(params.downloadUrl).toBe(downloadUrl);
    expect(params.diffDownloadUrl).toBe(diffDownloadUrl);
    expect(params.headers).toEqual({
      Authorization: 'Bearer super-secret-token',
      'X-OneKey-Request-Id': 'req-secret-123',
    });
  });

  it('redacts signed URL query credentials in fetchConfig while keeping clean paths readable', () => {
    const scene = new AppUpdateScene();
    const updateInfo: IResponseAppUpdateInfo = {
      version: '6.9.0',
      updateStrategy: EUpdateStrategy.seamless,
      downloadUrl: 'https://cdn.onekey.so/app.dmg?X-Amz-Signature=deadbeef',
      storeUrl: 'https://apps.apple.com/app/onekey',
      jsBundleVersion: '302',
      jsBundle: {
        downloadUrl: 'https://cdn.onekey.so/full.zip?sig=full-secret',
        diffDownloadUrl: 'https://cdn.onekey.so/diff.zip?sig=diff-secret',
        sha256: 'a'.repeat(64),
        diffSha256: 'b'.repeat(64),
        signature: 'full-sig',
        diffSignature: 'diff-sig',
      },
    };

    const [logged] = scene.fetchConfig(updateInfo) as unknown as [
      IResponseAppUpdateInfo | undefined,
    ];
    const text = JSON.stringify(logged);
    expect(text).not.toContain('deadbeef');
    expect(text).not.toContain('full-secret');
    expect(text).not.toContain('diff-secret');
    expect(logged?.downloadUrl).toBe(
      'https://cdn.onekey.so/app.dmg?[REDACTED]',
    );
    expect(logged?.storeUrl).toBe('https://apps.apple.com/app/onekey');
    expect(logged?.jsBundle?.downloadUrl).toBe(
      'https://cdn.onekey.so/full.zip?[REDACTED]',
    );
    expect(logged?.jsBundle?.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/diff.zip?[REDACTED]',
    );

    // Original config object must remain untouched.
    expect(updateInfo.jsBundle?.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/diff.zip?sig=diff-secret',
    );
  });

  it('redacts nested URLs and persisted headers in startInstallPackage and startManualInstallPackage', () => {
    const scene = new AppUpdateScene();
    const downloadedEvent = {
      latestVersion: '6.9.0',
      bundleVersion: '302',
      downloadUrl: 'https://cdn.onekey.so/full.zip?sig=install-full-secret',
      diffDownloadUrl: 'https://cdn.onekey.so/diff.zip?sig=install-diff-secret',
      headers: {
        Authorization: 'Bearer install-secret-token',
      },
    };
    const installPayload = {
      fileType: 'jsBundle',
      data: {
        latestVersion: '6.9.0',
        downloadUrl: 'https://cdn.onekey.so/app.dmg?sig=app-secret',
        blockedDownloadUrl:
          'https://cdn.onekey.so/blocked.dmg?sig=blocked-secret',
        jsBundle: {
          downloadUrl: 'https://cdn.onekey.so/jb-full.zip?sig=jb-full-secret',
          diffDownloadUrl:
            'https://cdn.onekey.so/jb-diff.zip?sig=jb-diff-secret',
        },
        downloadedEvent,
      },
    };

    const [installLogged] = scene.startInstallPackage(
      installPayload,
    ) as unknown as [typeof installPayload];
    const [manualLogged] = scene.startManualInstallPackage(
      downloadedEvent,
    ) as unknown as [typeof downloadedEvent];

    const serialized = JSON.stringify([installLogged, manualLogged]);
    expect(serialized).not.toContain('install-full-secret');
    expect(serialized).not.toContain('install-diff-secret');
    expect(serialized).not.toContain('install-secret-token');
    expect(serialized).not.toContain('app-secret');
    expect(serialized).not.toContain('blocked-secret');
    expect(serialized).not.toContain('jb-full-secret');
    expect(serialized).not.toContain('jb-diff-secret');
    expect(installLogged.data.blockedDownloadUrl).toBe(
      'https://cdn.onekey.so/blocked.dmg?[REDACTED]',
    );
    expect(installLogged.data.jsBundle.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/jb-diff.zip?[REDACTED]',
    );
    expect(installLogged.data.downloadedEvent.headers).toEqual({
      Authorization: '[REDACTED]',
    });
    expect(manualLogged.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/diff.zip?[REDACTED]',
    );
    expect(manualLogged.headers).toEqual({ Authorization: '[REDACTED]' });

    // Caller payloads must remain untouched.
    expect(downloadedEvent.diffDownloadUrl).toBe(
      'https://cdn.onekey.so/diff.zip?sig=install-diff-secret',
    );
    expect(downloadedEvent.headers.Authorization).toBe(
      'Bearer install-secret-token',
    );
  });
});
