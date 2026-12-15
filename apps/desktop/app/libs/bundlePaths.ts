import path from 'path';

import { app } from 'electron';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

export function assertSafeBundleVersion(
  version: unknown,
): asserts version is string {
  if (
    typeof version !== 'string' ||
    !/^[A-Za-z0-9._-]+$/.test(version) ||
    version.includes('..')
  ) {
    throw new OneKeyLocalError('Invalid bundle version');
  }
}

export function resolveBundlePath(root: string, name: string): string {
  const resolvedRoot = path.resolve(root);
  const destination = path.resolve(resolvedRoot, name);
  const relative = path.relative(resolvedRoot, destination);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new OneKeyLocalError('Bundle path is outside its directory');
  }
  return destination;
}

export const getBundleCacheRoot = () =>
  path.join(app.getPath('userData'), 'onekey-bundle');

export function resolveBundleExtractDir({
  appVersion,
  bundleVersion,
}: Pick<IDesktopStoreUpdateBundleData, 'appVersion' | 'bundleVersion'>) {
  assertSafeBundleVersion(appVersion);
  assertSafeBundleVersion(bundleVersion);
  return resolveBundlePath(
    getBundleCacheRoot(),
    `${appVersion}-${bundleVersion}`,
  );
}

export function parseOtaBundleData(
  data: unknown,
): IDesktopStoreUpdateBundleData | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const { appVersion, bundleVersion, signature } =
    data as Partial<IDesktopStoreUpdateBundleData>;
  if (typeof signature !== 'string') return undefined;
  try {
    assertSafeBundleVersion(appVersion);
    assertSafeBundleVersion(bundleVersion);
  } catch {
    return undefined;
  }
  return { appVersion, bundleVersion, signature };
}
