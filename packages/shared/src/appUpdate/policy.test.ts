import {
  canHandOffUpdate,
  completionAction,
  isAutoUpdateStrategy,
  missingBundleRecovery,
  reconcileStartup,
  releaseAction,
  resumeDownloadStage,
  shouldDisableDiff,
  shouldDownloadRelease,
  shouldQueuePreparedUpdate,
  transferAction,
} from './policy';
import { EAppUpdateStatus, EUpdateStrategy } from './type';

describe('App-owned update policy', () => {
  test('only direct auto modes request a download and store offers keep consent', () => {
    const offer = {
      decision: 'appShellUpdate',
      store: true,
      autoEnabled: true,
    } as const;
    expect(releaseAction({ ...offer, strategy: EUpdateStrategy.force })).toBe(
      'ShowForcedStore',
    );
    expect(releaseAction({ ...offer, strategy: EUpdateStrategy.silent })).toBe(
      'ShowStore',
    );
    expect(
      releaseAction({
        ...offer,
        store: false,
        strategy: EUpdateStrategy.manual,
      }),
    ).toBe('ShowOffer');
  });

  test('completion uses the activation receipt and never reopens a seen changelog', () => {
    const receipt = {
      strategy: EUpdateStrategy.manual,
      rollback: false,
      desktopPackage: false,
      alreadySeen: false,
    };
    expect(completionAction(receipt)).toBe('ShowChangelog');
    expect(completionAction({ ...receipt, rollback: true })).toBeNull();
    expect(completionAction({ ...receipt, alreadySeen: true })).toBeNull();
    expect(
      completionAction({ ...receipt, strategy: EUpdateStrategy.silent }),
    ).toBeNull();
    expect(
      completionAction({
        ...receipt,
        strategy: EUpdateStrategy.seamless,
        desktopPackage: true,
      }),
    ).toBe('NotifyDesktop');
  });

  test.each(['verifyASC', 'verifyPackage'] as const)(
    'only %s missing with diff evidence disables the patch',
    (stage) => {
      expect(shouldDisableDiff(stage, true, true)).toBe(true);
      expect(shouldDisableDiff(stage, false, true)).toBe(false);
      expect(shouldDisableDiff(stage, true, false)).toBe(false);
      expect(shouldDisableDiff('install', true, true)).toBe(false);
    },
  );

  test.each([EUpdateStrategy.silent, EUpdateStrategy.seamless])(
    'preference pauses only the download for strategy %s',
    (strategy) => {
      const offer = {
        decision: 'appShellUpdate',
        strategy,
        store: false,
        autoEnabled: false,
      } as const;
      expect(isAutoUpdateStrategy(strategy)).toBe(true);
      expect(shouldDownloadRelease(offer)).toBe(false);
      expect(shouldDownloadRelease({ ...offer, autoEnabled: true })).toBe(true);
      expect(
        shouldDownloadRelease({ ...offer, autoEnabled: true, store: true }),
      ).toBe(false);
      expect(
        shouldQueuePreparedUpdate({ ...offer, manualDesktop: false }),
      ).toBe(true);
    },
  );

  test('force waits for consent and manual desktop queues a verified task', () => {
    const offer = {
      decision: 'appShellUpdate',
      strategy: EUpdateStrategy.force,
      store: false,
      autoEnabled: true,
    } as const;
    expect(shouldDownloadRelease(offer)).toBe(false);
    expect(shouldQueuePreparedUpdate({ ...offer, manualDesktop: false })).toBe(
      false,
    );
    expect(
      shouldQueuePreparedUpdate({
        ...offer,
        strategy: EUpdateStrategy.manual,
        manualDesktop: true,
      }),
    ).toBe(true);
    expect(
      shouldQueuePreparedUpdate({
        ...offer,
        strategy: EUpdateStrategy.manual,
        manualDesktop: false,
      }),
    ).toBe(false);
  });

  test('rollback is corrective while missing ordinary updates require recovery', () => {
    const offer = {
      decision: 'jsBundleRollback',
      strategy: EUpdateStrategy.manual,
      store: false,
      autoEnabled: false,
    } as const;
    expect(shouldDownloadRelease(offer)).toBe(true);
    expect(shouldQueuePreparedUpdate({ ...offer, manualDesktop: false })).toBe(
      true,
    );
    expect(missingBundleRecovery(true, true)).toBe('clear');
    expect(missingBundleRecovery(true, false)).toBe('restore');
    expect(missingBundleRecovery(false, false)).toBe('recover');
  });

  test('prelaunch alignment wins, otherwise check build, then backoff, then gate', () => {
    expect(reconcileStartup(true, false, false)).toBe('complete');
    expect(reconcileStartup(false, false, false)).toBe('discard');
    expect(reconcileStartup(false, true, false)).toBe('wait');
    expect(reconcileStartup(false, true, true)).toBe('check');
    expect(canHandOffUpdate({ expired: false, quarantined: true })).toBe(false);
    expect(canHandOffUpdate({ expired: true, quarantined: false })).toBe(false);
    expect(canHandOffUpdate({ expired: false, quarantined: false })).toBe(true);
  });

  test('cold startup resumes exactly the recorded operation', () => {
    expect(transferAction(EAppUpdateStatus.downloadPackage)).toBe(
      'DownloadPackage',
    );
    expect(transferAction(EAppUpdateStatus.downloadASC)).toBe('FetchSignature');
    expect(transferAction(EAppUpdateStatus.verifyASC)).toBe('VerifySignature');
    expect(transferAction(EAppUpdateStatus.verifyPackage)).toBe('CheckPackage');
    expect(transferAction(EAppUpdateStatus.ready)).toBeNull();
  });

  test('retry does not redownload after a signature failure', () => {
    expect(resumeDownloadStage(EAppUpdateStatus.downloadASCFailed, false)).toBe(
      'downloadASC',
    );
    expect(resumeDownloadStage(EAppUpdateStatus.verifyASCFailed, true)).toBe(
      'verifyASC',
    );
    expect(
      resumeDownloadStage(EAppUpdateStatus.verifyASCFailed, false),
    ).toBeNull();
    expect(
      resumeDownloadStage(EAppUpdateStatus.downloadPackage, false),
    ).toBeNull();
  });
});
