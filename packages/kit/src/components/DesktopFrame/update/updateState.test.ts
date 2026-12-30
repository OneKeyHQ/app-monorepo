import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { EUpdateErrorCode } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import type { IUpdateErrorDTO } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { checksOf, isTold, kindOf, reasonOf } from './updateState';

const S = EAppUpdateStatus;
const RUNNING = platformEnv.version ?? '1.0.0';
const C = EUpdateErrorCode;
const info = (patch: Partial<IAppUpdateInfo>): IAppUpdateInfo => ({
  latestVersion: '99.0.0',
  updateAt: 0,
  updateStrategy: EUpdateStrategy.manual,
  status: S.notify,
  downloadUrl: 'https://web.onekey-asset.com/app.zip',
  ...patch,
});
const states = (
  status: EAppUpdateStatus,
  code?: EUpdateErrorCode,
  step: IUpdateErrorDTO['step'] = 'download',
  patch: Partial<IAppUpdateInfo> = {},
) => {
  const { download, signature, contents } = checksOf(
    info({ status, updateError: code ? { code, step } : undefined, ...patch }),
  );
  return [download, signature, contents].join(' ');
};

describe('the three checks', () => {
  it.each([
    [S.downloadPackage, 'now wait wait'],
    [S.downloadASC, 'done now wait'],
    [S.verifyASC, 'done now wait'],
    [S.verifyPackage, 'done done now'],
    [S.ready, 'done done done'],
  ])('%s: %s', (status, expected) => {
    expect(states(status)).toBe(expected);
  });

  it('never says who signed it when the signature did not pass', () => {
    expect(states(S.verifyASCFailed, C.integrityFailed, 'verifyASC')).toBe(
      'done bad wait',
    );
  });

  it('says the contents did not pass, found when checked or when installed', () => {
    const expected = 'done done bad';
    expect(
      states(S.verifyPackageFailed, C.integrityFailed, 'verifyPackage'),
    ).toBe(expected);
    expect(states(S.failed, C.securityRejected, 'install')).toBe(expected);
  });

  it('does not call a check failed that never came to an answer', () => {
    expect(states(S.verifyASCFailed, C.unknown, 'verifyASC')).toBe(
      'done wait wait',
    );
    expect(
      states(S.verifyPackageFailed, C.packageMissing, 'verifyPackage'),
    ).toBe('done done wait');
  });

  it('shows a download that goes on by itself as under way, and one that gave up as stopped', () => {
    expect(states(S.downloadPackageFailed, C.timeout)).toBe('now wait wait');
    expect(
      states(S.downloadPackageFailed, C.timeout, 'download', {
        downloadRetryExhausted: true,
      }),
    ).toBe('bad wait wait');
  });

  it('lets what is under way count over an earlier failure', () => {
    expect(states(S.downloadPackage, C.integrityFailed, 'verifyPackage')).toBe(
      'now wait wait',
    );
  });

  it('keeps all three when only installing went wrong', () => {
    expect(states(S.failed, C.installLocation, 'install')).toBe(
      'done done done',
    );
  });
});

it.each([
  [C.networkError, 'download', 'network'],
  [C.timeout, 'download', 'network'],
  [C.httpError, 'download', undefined],
  [C.storageError, 'download', 'disk'],
  [C.storageError, 'cleanup', undefined],
  [C.installLocation, 'install', 'location'],
  [C.unknown, 'install', undefined],
] as const)(
  'gives a reason only where it knows one: %s %s',
  (code, step, reason) => {
    expect(reasonOf(info({ updateError: { code, step } }))).toBe(reason);
  },
);

describe('what is said of an update', () => {
  const { silent, seamless, force, manual } = EUpdateStrategy;
  it.each([
    // It is on its way before anyone has to know.
    [{ updateStrategy: silent }, true, false],
    [{ updateStrategy: silent }, false, true],
    [{ updateStrategy: silent, status: S.downloadPackage }, true, true],
    [{ updateStrategy: manual }, true, true],
    [{ updateStrategy: seamless, status: S.ready }, true, false],
    // New contents for this version, only once they are here.
    [
      {
        updateStrategy: silent,
        status: S.downloadPackage,
        latestVersion: RUNNING,
        jsBundleVersion: '99',
      },
      true,
      false,
    ],
    [
      {
        updateStrategy: silent,
        status: S.ready,
        latestVersion: RUNNING,
        jsBundleVersion: '99',
      },
      true,
      true,
    ],
  ])('%j, by itself %s: %s', (patch, byItself, expected) => {
    expect(isTold(info(patch), byItself)).toBe(expected);
  });

  it.each([
    [{}, 'package'],
    [{ updateStrategy: force }, 'other'],
    [{ status: S.manualInstall }, 'other'],
    [{ storeUrl: 'https://apps.apple.com/app' }, 'other'],
    [{ downloadUrl: 'http://not-safe.example' }, 'other'],
  ])('%j is a %s', (patch, kind) => {
    expect(kindOf(info(patch))).toBe(kind);
  });
});
