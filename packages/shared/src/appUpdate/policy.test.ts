import * as appUpdateBarrel from '.';

import { Machine as StartupMachine } from './formal/generated/StartupPolicySync';
import {
  Machine,
  Event as PolicyEvent,
} from './formal/generated/UpdatePolicyDecisions';
import * as appUpdateWebOnlyBarrel from './index.web-only';
import {
  canHandOffUpdate,
  canInstallBundleFromUi,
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
  test('all 23 previously ambiguous or missing commands route through their required checks', () => {
    for (const state of [
      'RetryDownload',
      'RetryFetch',
      'RetryVerify',
      'RetryPackage',
      'Paused',
      'Deferred',
      'RetryTask',
      'Restart',
      'CheckLater',
      'Recovery',
    ] as const) {
      expect(Machine.route('Refresh', state)).toBe('ReadRevision');
    }
    for (const state of ['Restart', 'CheckLater'] as const)
      expect(Machine.route('Withdraw', state)).toBe('ReadRevision');
    for (const state of ['Paused', 'CheckLater'] as const)
      expect(Machine.route('AutoEnabled', state)).toBe('ReadReentry');
    for (const state of ['CheckLater', 'Recovery'] as const)
      expect(Machine.route('Accept', state)).toBe('ReadReentry');
    for (const state of ['Deferred', 'RetryTask', 'Gate'] as const)
      expect(Machine.route('InstallNow', state)).toBe('CheckGate');
    expect(Machine.route('Refresh', 'Confirm')).toBe('InspectActivation');
    expect(Machine.route('InstallNow', 'Restart')).toBe('RestartOnly');
    expect(Machine.route('Startup', 'RetryTask')).toBe('ReadStartup');
    expect(Machine.route('Startup', 'AwaitUnlock')).toBe('Finalize');
    expect(Machine.route('Refresh', 'ManualInstall')).toBe('ReadRevision');
    for (const state of [
      'ManualInstall',
      'Paused',
      'Recovery',
      'Deferred',
      'RetryDownload',
      'RetryFetch',
      'RetryVerify',
      'RetryPackage',
      'RetryTask',
    ] as const) {
      expect(Machine.route('Withdraw', state)).toBe('Retire');
    }
  });

  test('Linux manual handoff, cache withdrawal seed, single-track freeze timer, and background force publish rules', () => {
    expect(Machine.rules.HandoffOutcome({ started: false, manual: true })).toBe(
      'ManualRequired',
    );
    expect(Machine.rules.HandoffOutcome({ started: true, manual: false })).toBe(
      'HandedOff',
    );
    expect(
      Machine.rules.HandoffOutcome({ started: false, manual: false }),
    ).toBe('NotStarted');

    expect(
      Machine.rules.WithdrawSeed({
        pending: true,
        status: EAppUpdateStatus.downloadPackage,
      }),
    ).toBe('Pending');
    expect(
      Machine.rules.WithdrawSeed({
        pending: false,
        status: EAppUpdateStatus.ready,
      }),
    ).toBe('Ready');
    expect(
      Machine.rules.WithdrawSeed({
        pending: false,
        status: EAppUpdateStatus.manualInstall,
      }),
    ).toBe('Ready');
    expect(
      Machine.rules.WithdrawSeed({
        pending: false,
        status: EAppUpdateStatus.downloadPackageFailed,
      }),
    ).toBe('RetryDownload');
    expect(
      Machine.rules.WithdrawSeed({
        pending: false,
        status: EAppUpdateStatus.downloadPackage,
      }),
    ).toBe('Recovery');

    expect(
      Machine.rules.FailureTimer({
        downloading: true,
        terminal: true,
        exhausted: true,
        retryable: true,
      }),
    ).toBe('Freeze');
    expect(
      Machine.rules.FailureTimer({
        downloading: true,
        terminal: true,
        exhausted: false,
        retryable: true,
      }),
    ).toBe('Arm');
    expect(
      Machine.rules.FailureTimer({
        downloading: false,
        terminal: false,
        exhausted: false,
        retryable: false,
      }),
    ).toBe('Stop');

    expect(
      Machine.rules.AutoPublish({
        promoted: false,
        notify: true,
        download: false,
        background: true,
        forced: true,
      }),
    ).toBe('Force');
    expect(
      Machine.rules.AutoPublish({
        promoted: false,
        notify: true,
        download: true,
        background: true,
        forced: false,
      }),
    ).toBe('Download');
    expect(
      Machine.rules.AutoPublish({
        promoted: false,
        notify: true,
        download: false,
        background: false,
        forced: true,
      }),
    ).toBe('Ignore');

    expect(Machine.rules.AutoEntry({ recovery: true, force: true })).toBe(
      'Resume',
    );
    expect(Machine.rules.AutoEntry({ recovery: false, force: true })).toBe(
      'Force',
    );
    expect(Machine.rules.AutoEntry({ recovery: false, force: false })).toBe(
      'Check',
    );
  });

  test('reentry requires a live direct target and never invents consent for a store or automatic download', () => {
    const facts = {
      manual: false,
      target: true,
      notified: true,
      desktop: true,
      auto: true,
      shell: true,
      store: false,
      enabled: true,
    };
    expect(Machine.rules.Reenter(facts)).toBe('Eligible');
    for (const change of [
      { target: false },
      { enabled: false },
      { notified: false },
      { auto: false },
      { desktop: false },
      { shell: false },
      { store: true, manual: true },
      { target: false, manual: true },
    ]) {
      expect(Machine.rules.Reenter({ ...facts, ...change })).toBe('Ineligible');
    }
    expect(
      Machine.rules.Reenter({ ...facts, enabled: false, manual: true }),
    ).toBe('Eligible');
  });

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
    expect(retryEvidence({ ...info, sha512: 'desktop-digest' })).toBe(
      PolicyEvent.RetrySignature,
    );
    for (const change of [
      { signature: 'old' },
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

describe('update checkpoints and action dispatch', () => {
  const states = Object.values(EAppUpdateStatus);
  test('only verification or an idempotent write may publish ready', () => {
    expect(
      states.filter((previous) =>
        Machine.rules.MayCommit({ previous, next: 'ready' }),
      ),
    ).toEqual([EAppUpdateStatus.verifyPackage, EAppUpdateStatus.ready]);
    for (const step of ['downloadASC', 'verifyASC', 'verifyPackage'] as const) {
      expect(
        states.filter((status) =>
          Machine.rules.AdmitCheck({ status, step, resume: true }),
        ),
      ).toEqual([step, `${step}Failed`]);
    }
  });
  test('manual retries never reuse missing or unsafe evidence', () => {
    for (const status of [
      EAppUpdateStatus.downloadASCFailed,
      EAppUpdateStatus.verifyASCFailed,
      EAppUpdateStatus.verifyPackageFailed,
    ]) {
      for (const facts of [
        { valid: false, unsafe: false },
        { valid: true, unsafe: true },
      ]) {
        const evidence = { status, ...facts, retryable: true };
        expect(Machine.rules.Receipt(evidence)).toBe('InvalidReceipt');
        expect(
          Machine.rules.TransferEntry({
            status,
            valid: Machine.rules.TrustedReceipt(facts),
            retryable: true,
            manual: true,
            entry: 'download',
          }),
        ).toBe('InvalidReceipt');
      }
    }
  });
  test('forced offers cannot bypass boot quarantine', () => {
    const forced = { forced: true, frozen: true, ignored: true };
    expect(Machine.rules.Control({ ...forced, boot: true })).toBe('Ignore');
    expect(Machine.rules.Control({ ...forced, boot: false })).toBe('Allow');
  });
  test('a single click cannot both open a store and start a transfer', () => {
    const actions = {
      HelpLink: jest.fn(),
      Store: jest.fn(),
      Transfer: jest.fn(),
      Ignore: jest.fn(),
    };
    Machine.act(
      Machine.rules.PreviewAction({
        extension: false,
        shell: true,
        store: true,
        source: true,
      }),
      actions,
    );
    expect(actions.Store).toHaveBeenCalledTimes(1);
    expect(actions.HelpLink).not.toHaveBeenCalled();
    expect(actions.Transfer).not.toHaveBeenCalled();
    expect(actions.Ignore).not.toHaveBeenCalled();
  });
  test('only verified bundles expose a direct restart', () => {
    expect(
      states.filter(
        (status) =>
          Machine.rules.DirectUpdate({
            status,
            bundle: true,
            store: false,
            source: true,
          }) === 'Restart',
      ),
    ).toEqual([EAppUpdateStatus.ready]);
    expect(
      states.filter((status) => Machine.rules.Footer({ status }) === 'Install'),
    ).toEqual([EAppUpdateStatus.ready]);
    const failed = {
      status: EAppUpdateStatus.verifyASCFailed,
      shell: true,
      integrity: true,
      exhausted: false,
      retryable: true,
    };
    expect(Machine.rules.Capsule(failed)).toBe('SecurityError');
    expect(Machine.rules.Capsule({ ...failed, integrity: false })).toBe(
      'RetryVerify',
    );
    expect(
      Machine.rules.Capsule({ ...failed, integrity: false, exhausted: true }),
    ).toBe('Error');
  });

  test('canInstallBundleFromUi compares SHA-256 hex digests case-insensitively and web-only barrel preserves all exports', () => {
    const receipt = {
      latestVersion: '1.0.0',
      bundleVersion: '20',
      downloadUrl: 'https://cdn.onekey.so/full.zip',
      sha256: 'a'.repeat(64),
      signature: 'sig',
    };
    const captured = {
      latestVersion: '1.0.0',
      jsBundleVersion: '20',
      updateAt: 0,
      updateStrategy: EUpdateStrategy.manual,
      status: EAppUpdateStatus.ready,
      readyAt: 100,
      currentUpdateAttemptId: 'attempt-1',
      downloadedEvent: receipt,
    };
    const live = {
      ...captured,
      downloadedEvent: { ...receipt, sha256: 'A'.repeat(64) },
    };
    expect(canInstallBundleFromUi(captured, live, '10', receipt)).toBe(true);
    expect(Object.keys(appUpdateWebOnlyBarrel).toSorted()).toEqual(
      Object.keys(appUpdateBarrel).toSorted(),
    );
  });

  test('Phase 2 restored Queue/Builtin routes, unified Assess.Check rules, and StartupPolicySync 100% outcome coverage', () => {
    expect(Machine.route('Check', 'Recovery')).toBe('QueueBuiltin');
    expect(Machine.route('Startup', 'Pending')).toBe('ReadStartup');
    expect(Machine.route('Startup', 'Cold')).toBe('ReadStartup');
    expect(Machine.route('RetryDue', 'RetryDownload')).toBe('ReadBudget');
    expect(Machine.route('Accept', 'CheckLater')).toBe('ReadReentry');
    expect(
      Machine.rules.QueueCommit({ result: 'Stored', rollback: false }),
    ).toBe('Publish');
    expect(
      Machine.rules.QueueCommit({ result: 'Rejected', rollback: false }),
    ).toBe('Reject');
    expect(
      shouldQueuePreparedUpdate({
        decision: 'appShellUpdate',
        strategy: EUpdateStrategy.manual,
        manualDesktop: true,
      }),
    ).toBe(true);

    expect(
      Machine.rules.CheckOffline({
        manual: false,
        local: true,
        offered: false,
        done: false,
        details: true,
      }),
    ).toBe('WaitRetry');
    expect(
      Machine.rules.CheckOffline({
        manual: true,
        local: true,
        offered: false,
        done: false,
        details: true,
      }),
    ).toBe('ShowDetails');
    expect(
      Machine.rules.CheckOffline({
        manual: true,
        local: false,
        offered: false,
        done: false,
        details: false,
      }),
    ).toBe('PromptRetry');

    expect(
      Machine.rules.MenuOffer({
        update: false,
        details: true,
        notify: false,
        shell: true,
      }),
    ).toBe('UpToDate');
    expect(
      Machine.rules.MenuOffer({
        update: true,
        details: true,
        notify: false,
        shell: true,
      }),
    ).toBe('ActiveTransfer');
    expect(
      Machine.rules.MenuOffer({
        update: true,
        details: true,
        notify: true,
        shell: true,
      }),
    ).toBe('ShellNewer');
    expect(
      Machine.rules.MenuOffer({
        update: true,
        details: false,
        notify: true,
        shell: false,
      }),
    ).toBe('BundleNewer');

    expect(
      Machine.rules.PreferenceOutcome({ enabled: false, menuDetails: true }),
    ).toBe('AutoOff');
    expect(
      Machine.rules.PreferenceOutcome({ enabled: true, menuDetails: true }),
    ).toBe('ShowDetails');
    expect(
      Machine.rules.PreferenceOutcome({ enabled: true, menuDetails: false }),
    ).toBe('Enabled');

    // StartupPolicySync exhaustive outcome coverage (Entry: 4, Splash: 3, LaunchEvents: 2)
    expect(
      StartupMachine.rules.Entry({
        done: false,
        force: true,
        locked: false,
        travel: false,
      }),
    ).toBe('ForceUpdate');
    expect(
      StartupMachine.rules.Entry({
        done: false,
        force: false,
        locked: true,
        travel: true,
      }),
    ).toBe('Lock');
    expect(
      StartupMachine.rules.Entry({
        done: false,
        force: false,
        locked: false,
        travel: true,
      }),
    ).toBe('Travel');
    expect(
      StartupMachine.rules.Entry({
        done: false,
        force: false,
        locked: false,
        travel: false,
      }),
    ).toBe('Continue');

    expect(
      StartupMachine.rules.Splash({
        cached: false,
        displayed: false,
        immediate: true,
        pending: true,
      }),
    ).toBe('Dismiss');
    expect(
      StartupMachine.rules.Splash({
        cached: false,
        displayed: false,
        immediate: false,
        pending: true,
      }),
    ).toBe('WaitTask');
    expect(
      StartupMachine.rules.Splash({
        cached: true,
        displayed: false,
        immediate: false,
        pending: false,
      }),
    ).toBe('WaitHome');

    expect(StartupMachine.rules.LaunchEvents({ ready: false })).toBe('Launch');
    expect(
      StartupMachine.flow(
        'LaunchEvents',
        { ready: true },
        {
          Launch: () => 'launch',
          Wait: () => 'wait',
        },
      ),
    ).toBe('wait');
  });

  test.each([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.ready,
  ])('silent package header stays available at %s', (status) => {
    const facts = {
      needUpdate: true,
      shell: true,
      mode: 'Silent' as const,
      status,
      store: false,
      source: true,
      autoDownload: true,
    };
    expect(Machine.rules.HeaderSurface(facts)).toBe('CapsuleActive');
    expect(Machine.rules.HeaderSurface({ ...facts, needUpdate: false })).toBe(
      'CapsuleIdle',
    );
    expect(Machine.rules.HeaderSurface({ ...facts, mode: 'Seamless' })).toBe(
      'CapsuleIdle',
    );
    for (const excluded of [
      { store: true },
      { shell: false },
      { source: false },
      { mode: 'Force' as const },
    ]) {
      expect(Machine.rules.HeaderSurface({ ...facts, ...excluded })).not.toBe(
        'CapsuleActive',
      );
    }
  });

  test('Phase 3 peripheral UI projections: VerifyReceipt, HeaderSurface, VersionUpToDate, SettingsVersionItem, and Extension PreviewAction', () => {
    expect(
      Machine.rules.PreviewAction({
        extension: true,
        shell: true,
        store: true,
        source: true,
      }),
    ).toBe('HelpLink');
    expect(Machine.rules.PreviewHelp({ forced: true })).toBe(true);
    expect(Machine.rules.PreviewHelp({ forced: false })).toBe(false);

    const matching = {
      missing: false,
      sameApp: true,
      sameBundle: true,
      hidden: false,
    };
    expect(Machine.rules.VersionUpToDate(matching)).toBe(true);
    expect(Machine.rules.VersionUpToDate({ ...matching, sameApp: false })).toBe(
      false,
    );
    expect(
      Machine.rules.VersionUpToDate({ ...matching, sameBundle: false }),
    ).toBe(false);
    expect(Machine.rules.VersionUpToDate({ ...matching, hidden: true })).toBe(
      false,
    );
    expect(
      Machine.rules.VersionUpToDate({
        ...matching,
        missing: true,
        sameApp: false,
      }),
    ).toBe(true);

    expect(
      Machine.rules.SettingsVersionItem({
        manualInstall: false,
        needUpdate: true,
        mode: 'Silent',
        ready: false,
      }),
    ).toBe('Current');
    expect(
      Machine.rules.SettingsVersionItem({
        manualInstall: false,
        needUpdate: true,
        mode: 'Silent',
        ready: true,
      }),
    ).toBe('Upgrade');

    const baseHeader = {
      needUpdate: true,
      shell: true,
      mode: 'Silent' as const,
      status: EAppUpdateStatus.notify,
      store: false,
      source: true,
      autoDownload: true,
    };
    expect(Machine.rules.HeaderSurface(baseHeader)).toBe('CapsuleIdle');
    expect(
      Machine.rules.HeaderSurface({
        ...baseHeader,
        status: EAppUpdateStatus.done,
      }),
    ).toBe('CapsuleIdle');
    for (const mode of ['Silent', 'Seamless'] as const) {
      expect(
        Machine.rules.HeaderSurface({
          ...baseHeader,
          mode,
          status: EAppUpdateStatus.manualInstall,
        }),
      ).toBe('Button');
      expect(
        Machine.rules.SettingsVersionItem({
          needUpdate: true,
          mode,
          ready: false,
          manualInstall: true,
        }),
      ).toBe('Upgrade');
    }
    expect(
      Machine.rules.HeaderSurface({ ...baseHeader, autoDownload: false }),
    ).toBe('CapsuleActive');
    expect(
      Machine.rules.HeaderSurface({ ...baseHeader, mode: 'Seamless' }),
    ).toBe('CapsuleIdle');
    expect(
      Machine.rules.HeaderSurface({
        ...baseHeader,
        shell: false,
        mode: 'Manual',
      }),
    ).toBe('Button');
    expect(
      Machine.rules.HeaderSurface({
        ...baseHeader,
        shell: false,
        mode: 'Silent',
        status: EAppUpdateStatus.downloadPackage,
      }),
    ).toBe('Hidden');

    expect(
      Machine.rules.VerifyReceipt({
        row: 'download',
        status: EAppUpdateStatus.downloadPackageFailed,
        code: 'NETWORK_ERROR',
        step: 'download',
        retrying: true,
      }),
    ).toBe('processing');
    expect(
      Machine.rules.VerifyReceipt({
        row: 'content',
        status: EAppUpdateStatus.verifyPackageFailed,
        code: 'INTEGRITY_FAILED',
        step: 'verifyPackage',
        retrying: false,
      }),
    ).toBe('failed');
    expect(
      Machine.rules.VerifyReceipt({
        row: 'content',
        status: EAppUpdateStatus.failed,
        code: 'INSTALL_LOCATION',
        step: 'none',
        retrying: false,
      }),
    ).toBe('done');
  });
});
