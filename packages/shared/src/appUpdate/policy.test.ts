import { Event as PolicyEvent } from './formal/generated/UpdatePolicyDecisions';
import {
  canHandOffUpdate,
  completionAction,
  isAutoUpdateStrategy,
  missingBundleRecovery,
  reconcileStartup,
  releaseAction,
  retryEvidence,
  shouldDownloadRelease,
  shouldQueuePreparedUpdate,
  transferStep,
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
    expect(transferStep(EAppUpdateStatus.downloadPackage)).toBe(
      'downloadPackage',
    );
    expect(transferStep(EAppUpdateStatus.downloadASC)).toBe('downloadASC');
    expect(transferStep(EAppUpdateStatus.verifyASC)).toBe('verifyASC');
    expect(transferStep(EAppUpdateStatus.verifyPackage)).toBe('verifyPackage');
    expect(transferStep(EAppUpdateStatus.ready)).toBeNull();
  });

  test('signature recovery requires the Ready identity including bundle version, URL and digest', () => {
    const receipt = {
      latestVersion: '1.0.0',
      bundleVersion: '20',
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      sha256: 'a'.repeat(64),
    };
    const info = {
      latestVersion: receipt.latestVersion,
      updateAt: 0,
      updateStrategy: EUpdateStrategy.manual,
      status: EAppUpdateStatus.verifyASCFailed,
      jsBundleVersion: receipt.bundleVersion,
      jsBundle: {
        ...receipt,
        fileSize: 10,
        signature: 'sig',
        sha256: 'A'.repeat(64),
      },
      downloadedEvent: receipt,
    };
    expect(retryEvidence(info)).toBe(PolicyEvent.RetrySignature);
    for (const change of [
      { bundleVersion: undefined },
      { downloadUrl: ' ' },
      { sha256: 'b'.repeat(64) },
    ])
      expect(
        retryEvidence({ ...info, downloadedEvent: { ...receipt, ...change } }),
      ).toBe(PolicyEvent.InvalidReceipt);
  });

  test('a changed desktop digest invalidates the receipt before package retry', () => {
    const info = {
      latestVersion: '2.0.0',
      updateAt: 0,
      updateStrategy: EUpdateStrategy.manual,
      status: EAppUpdateStatus.verifyASCFailed,
      sha512: 'new',
      downloadedEvent: {
        latestVersion: '2.0.0',
        downloadUrl: 'https://cdn.onekey.so/app.exe',
        sha512: 'old',
      },
    };
    expect(retryEvidence(info)).toBe(PolicyEvent.InvalidReceipt);
    expect(retryEvidence({ ...info, sha512: 'old' })).toBe(
      PolicyEvent.RetrySignature,
    );
  });
});
