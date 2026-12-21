import Foundation

// Run with:
//   swiftc -parse-as-library \
//     apps/mobile/ios/OneKeyWallet/BootRecoveryKeys.swift \
//     apps/mobile/ios/OneKeyWallet/BootRecoveryStateMachine.swift \
//     apps/mobile/ios/Tests/BootRecoveryStateMachineTests.swift \
//     -o /tmp/BootRecoveryStateMachineTests && /tmp/BootRecoveryStateMachineTests

private final class InMemoryPersistence: BootRecoveryPersistence {
  var record: BootRecoveryRecord?
  var legacyFailCount: Int = 0
  var legacyAppVersion: String = ""
  var recoveryAction: String?
  var saveRecordShouldSucceed: Bool = true
  var writeRecoveryActionShouldSucceed: Bool = true
  var loadCount: Int = 0
  var saveCount: Int = 0
  var mirrorWriteCount: Int = 0
  var operationLog: [String] = []

  func loadRecord() -> BootRecoveryRecord? {
    loadCount += 1
    return record
  }

  func saveRecord(_ record: BootRecoveryRecord) -> Bool {
    saveCount += 1
    operationLog.append("saveRecord:\(record.phase.rawValue):\(record.lastOutcome.rawValue)")
    guard saveRecordShouldSucceed else { return false }
    self.record = record
    return true
  }

  func readLegacyFailCount() -> Int {
    legacyFailCount
  }

  func readLegacyAppVersion() -> String {
    legacyAppVersion
  }

  func writeLegacyMirror(failCount: Int, appVersion: String) {
    mirrorWriteCount += 1
    legacyFailCount = failCount
    if !appVersion.isEmpty {
      legacyAppVersion = appVersion
    }
  }

  func readRecoveryAction() -> String? {
    recoveryAction
  }

  func writeRecoveryAction(_ action: String) -> Bool {
    operationLog.append("writeRecoveryAction:\(action)")
    guard writeRecoveryActionShouldSucceed else { return false }
    recoveryAction = action
    return true
  }

  func clearRecoveryAction() {
    operationLog.append("clearRecoveryAction")
    recoveryAction = nil
  }
}

private final class MockOtaAdapter: BootRecoveryOtaRollbackAdapter {
  var persistShouldSucceed: Bool = true
  var clearShouldSucceed: Bool = true
  var deferredCleanupShouldSucceed: Bool = true
  var persistedTargets: [(appVersion: String, bundleVersion: String)] = []
  var clearCalls: Int = 0
  var deferredCleanupCalls: Int = 0
  var onDeferredCleanup: (() -> Void)? = nil

  func persistFailedOtaTarget(appVersion: String, bundleVersion: String) -> Bool {
    guard persistShouldSucceed else { return false }
    persistedTargets.append((appVersion: appVersion, bundleVersion: bundleVersion))
    return true
  }

  func clearActiveOtaBundle() -> Bool {
    clearCalls += 1
    return clearShouldSucceed
  }

  func performDeferredAutoRepairOtaCleanup() -> Bool {
    deferredCleanupCalls += 1
    onDeferredCleanup?()
    return deferredCleanupShouldSucceed
  }
}

private final class FakeClock {
  var monotonic: TimeInterval = 100.0
  var epochMs: Int64 = 1_766_300_000_000
  private var tokenCounter = 0

  func advance(_ seconds: TimeInterval) {
    monotonic += seconds
    epochMs += Int64(seconds * 1000.0)
  }

  func nextToken() -> String {
    tokenCounter += 1
    return "launch-\(tokenCounter)"
  }
}

@main
struct BootRecoveryStateMachineTests {
  static var checks = 0

  static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    precondition(condition(), "FAILED: \(message)")
  }

  private static let builtinId = BootRecoveryIdentity(
    nativeAppVersion: "6.9.0",
    nativeBuildNumber: "100",
    builtinBundleVersion: "0",
    activeOtaVersion: nil
  )

  private static let otaId = BootRecoveryIdentity(
    nativeAppVersion: "6.9.0",
    nativeBuildNumber: "100",
    builtinBundleVersion: "0",
    activeOtaVersion: "6.9.0-42"
  )

  private static func makeMachine(
    persistence: BootRecoveryPersistence,
    ota: MockOtaAdapter = MockOtaAdapter(),
    clock: FakeClock = FakeClock(),
    config: BootRecoveryConfig = .default,
    clearPendingTravelModeLaunchEpoch: @escaping () -> Bool = { true },
    logs: UnsafeMutablePointer<[String]>? = nil
  ) -> BootRecoveryStateMachine {
    BootRecoveryStateMachine(
      config: config,
      persistence: persistence,
      otaAdapter: ota,
      nowEpochMs: { clock.epochMs },
      monotonicNow: { clock.monotonic },
      makeLaunchToken: { clock.nextToken() },
      clearPendingTravelModeLaunchEpoch: clearPendingTravelModeLaunchEpoch,
      log: { line in logs?.pointee.append(line) }
    )
  }

  static func main() throws {
    testBackgroundWakesFiveTimesDoNotPolluteOrTriggerRecovery()
    testBothRuntimeCheckpointsArrivalOrderAndEarlyMainCrashAfterBgReady()
    testBackgroundReadyRuntimeCrashDoesNotCountAsStartupFailure()
    testForegroundSuccessRequiresActiveAnd5sStabilityAndSeparateLayoutEvidence()
    testTaskSwitcherInactiveResetsStabilityWithoutNewAttempt()
    testBackgroundWakeThenUserOpensForeground()
    testEarlyCapturedNativeCrashReachesThresholdAndLatchesBeforeHost()
    testUncertainEarlyExitWithoutSentryDoesNotIncrement()
    testForegroundAbnormalExitReachesThresholdEvenWithoutSentry()
    testBriefForegroundInterruptionPreservesPriorCountWithoutClearingOrAdding()
    testForegroundHangPreservedAcrossBackgroundAndRecoverableOrRecoveryAtThreshold()
    testDuplicateSignalsAndDoubleSettlementIdempotency()
    testStaleGenerationRejectedAfterPlannedRestart()
    testInProcessOtaIdentityChangeWhileBackgroundMonitorsNextForeground()
    testLegacyJsCompatibilityOffscreenLatchAndReloadInvalidation()
    testVersionBuildAndOtaIdentityChangesResetHistory()
    testOtaRollbackEagerBeforeHostAndBuiltinFallbackToRecovery()
    testOtaRollbackFailureFallsBackToNativeRecovery()
    testForcedRecoveryAndAtomicRecoveryUserActions()
    testV1MigrationDiscardsUnverifiedLegacyCount()
    testHarnessModeCompletelyIsolatedFromProductionLedger()
    testFailedPersistDoesNotMirrorUnpersistedState()
    testBackgroundReadySceneSurfaceInitCapturedFatalAndNeutralSuccess()
    testSceneSurfaceInitOverlapAndInitializingBeginCases()
    testExtremePersistedCountsAndRevisionsDoNotOverflow()
    try testAtomicFileStoreRoundTripAndFresherFallbackSelection()
    testRecoveryUserActionHoldsRecoveryAwaitingRestartAndNeverPollutesLedger()
    testSlowFirstLayoutAcrossHangBoundaryContinuesStabilityAndEdgeCases()
    testSameBundleHostReloadResetsActiveHangSegment()
    testLegacyMarkBootSuccessRejectsStaleObservedGenerationAcrossReload()
    testLiveForegroundHangRecoveryHoldsRecoveryWindowAcrossSceneReconnect()
    try testAtomicFileStoreBackupExclusionAndFailedPersistBlocksLegacyMirrorSync()
    testLiveHostLateCallbacksNeverPolluteRecoveryShownOrAwaitingRestartLedger()
    testSlowFirstLayoutReadyAtThresholdResumesStabilityAfterBackgroundForeground()
    testRecoveryUserActionClearsPendingLaunchEpochFirstWithFailurePreservationAndRetry()
    testSameBundleReloadReArmsHealthyAndBackgroundReadyActiveAndOffscreen()
    testLegacyOffscreenNeutralPhaseSceneInitDeferAndCrashAccounting()
    testDeferredAutoRepairColdStartCleanupOrderingFailureRetryAndHarnessIsolation()
    testTokenizedReadinessRevocationMultiSourceTombstonesAndHealthySettlement()
    print("BootRecoveryStateMachineTests: ALL \(checks) checks passed")
  }

  // 1. 6.8/6.9 regression: 5 consecutive background-only launches never increment or trigger recovery.
  private static func testBackgroundWakesFiveTimesDoNotPolluteOrTriggerRecovery() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    for cycle in 1...5 {
      let sm = makeMachine(persistence: store, clock: clock)
      let launch = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(!launch.shouldLatchRecoveryGate, "bg cycle \(cycle) must not latch recovery")
      expect(launch.record.confirmedFailureCount == 0, "bg cycle \(cycle) count must stay 0")
      expect(launch.record.phase == .initializing, "bg cycle \(cycle) starts initializing")

      sm.onHostStarted()
      sm.onBackgroundRuntimeReady(source: "background_entry")
      expect(sm.currentRecord.phase == .initializing, "bg alone keeps phase initializing until main ready")
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
      expect(sm.currentRecord.phase == .backgroundReady, "bg cycle \(cycle) reaches backgroundReady after both")

      // Even if UI component reports ready in background without active foreground:
      _ = sm.onMainUIReady(
        generation: sm.runtimeGeneration,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "NavigationContainer"
      )
      clock.advance(10.0)
      expect(sm.evaluateTimers() == .idle, "background wake must not advance stability timers")
      expect(sm.currentRecord.phase == .backgroundReady, "background wake must not become healthy")
      clock.advance(60.0)
    }

    let fg = makeMachine(persistence: store, clock: clock)
    let launch = fg.onProcessLaunch(
      identity: builtinId,
      crashEvidence: .noNativeCrash,
      isHarnessMode: false
    )
    expect(!launch.shouldLatchRecoveryGate, "normal foreground after 5 bg wakes must not recover")
    expect(launch.record.confirmedFailureCount == 0, "count must remain 0 after 5 bg wakes")
    expect(fg.onForegroundIntent() == .proceedNormal, "foreground proceeds normally")
  }

  // 2. BG ready alone must NOT mask a later main-init fatal crash; test both arrival orders.
  private static func testBothRuntimeCheckpointsArrivalOrderAndEarlyMainCrashAfterBgReady() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Order A: BG finishes first, then main fatally crashes during App require!
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm1.onBackgroundRuntimeReady(source: "background")
    expect(sm1.currentRecord.phase == .initializing, "BG alone must NOT transition to backgroundReady")

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "early main crash after BG ready MUST settle as +1")
    expect(l2.record.lastOutcome == .settledEarlyCrash, "outcome is settledEarlyCrash")

    // Order B: main finishes first, then BG finishes -> transitions to backgroundReady!
    sm2.onBackgroundRuntimeReady(source: "main")
    expect(sm2.currentRecord.phase == .initializing, "main alone in dual-thread mode waits for BG")
    sm2.onBackgroundRuntimeReady(source: "background")
    expect(sm2.currentRecord.phase == .backgroundReady, "main then BG transitions to backgroundReady")

    // Single-runtime config (BG disabled): main alone transitions to backgroundReady.
    let singleStore = InMemoryPersistence()
    var singleConfig = BootRecoveryConfig.default
    singleConfig.requiresBackgroundRuntimeCheckpoint = false
    let smSingle = makeMachine(persistence: singleStore, clock: clock, config: singleConfig)
    _ = smSingle.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    smSingle.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    expect(smSingle.currentRecord.phase == .backgroundReady, "single-runtime transitions on main ready")
  }

  // 3. Runtime crash after BOTH main+BG reached backgroundReady (no foreground attempt) is neutral.
  private static func testBackgroundReadyRuntimeCrashDoesNotCountAsStartupFailure() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm1.onBackgroundRuntimeReady(source: "background_entry")
    sm1.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    expect(sm1.currentRecord.phase == .backgroundReady, "both checkpoints -> backgroundReady")

    let sm2 = makeMachine(persistence: store, clock: clock)
    let launch2 = sm2.onProcessLaunch(
      identity: builtinId,
      crashEvidence: .confirmedNativeCrash,
      isHarnessMode: false
    )
    expect(launch2.record.confirmedFailureCount == 0, "backgroundReady crash must not count as startup failure")
    expect(launch2.record.lastOutcome == .settledBackgroundNeutral, "backgroundReady outcome must be neutral")
  }

  // 4. Foreground healthy requires active scene + real JS layout + native window surface + 5s active.
  private static func testForegroundSuccessRequiresActiveAnd5sStabilityAndSeparateLayoutEvidence() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Seed 1 prior confirmed foreground failure.
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()

    let sm2 = makeMachine(persistence: store, clock: clock)
    let launch2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(launch2.record.confirmedFailureCount == 1, "prior foreground crash yields count 1")

    expect(sm2.onForegroundIntent() == .proceedNormal, "count 1 proceeds normally")
    expect(sm2.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "active foreground")

    // Native window alone + JS callback with hasJSLayout=false MUST be rejected!
    expect(
      !sm2.onMainUIReady(
        generation: sm2.runtimeGeneration,
        hasJSLayout: false,
        hasNativeWindowSurface: true,
        source: "NavigationContainer"
      ),
      "JS callback without real JS layout must be rejected"
    )
    clock.advance(6.0)
    if case .pending = sm2.evaluateTimers() {} else { preconditionFailure("must stay pending without JS layout") }

    // JS layout true, but native window hidden/invalid -> recorded, does NOT start stability yet!
    expect(
      sm2.onMainUIReady(
        generation: sm2.runtimeGeneration,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "NavigationContainer"
      ),
      "JS layout recorded while waiting for native surface"
    )
    clock.advance(6.0)
    if case .pending = sm2.evaluateTimers() {} else { preconditionFailure("must not clear without native visible surface") }

    // Now native window becomes visible -> fresh 5s window starts!
    sm2.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
    clock.advance(4.9)
    if case .pending = sm2.evaluateTimers() {} else { preconditionFailure("still pending at 4.9s") }
    expect(sm2.currentRecord.confirmedFailureCount == 1, "still count 1 at 4.9s")

    clock.advance(0.2)
    expect(sm2.evaluateTimers() == .becameHealthy, "becomes healthy at >= 5s")
    expect(sm2.currentRecord.phase == .healthy && sm2.currentRecord.confirmedFailureCount == 0, "cleared to 0")
    expect(store.legacyFailCount == 0, "legacy mirror cleared to 0 on healthy")
  }

  // 5. Task switcher temporary inactive stops/restarts 5s stability without creating a new attempt.
  private static func testTaskSwitcherInactiveResetsStabilityWithoutNewAttempt() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasValidLayoutSurface: true, source: "AppStateLock")

    clock.advance(4.0)
    sm.onWillResignActive()
    expect(sm.currentRecord.phase == .foregroundBooting, "inactive must NOT flip to interrupted")
    clock.advance(100.0)
    expect(sm.evaluateTimers() == .idle, "inactive time must NOT trigger hang or healthy")

    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(3.0)
    if case .pending = sm.evaluateTimers() {} else { preconditionFailure("stability must restart on resignActive") }

    clock.advance(2.1)
    expect(sm.evaluateTimers() == .becameHealthy, "healthy after fresh 5s active window")
  }

  // 6. Process starts in background (neutral), later transitions to foreground in the same process.
  private static func testBackgroundWakeThenUserOpensForeground() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    sm.onBackgroundRuntimeReady(source: "background_entry")
    sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    clock.advance(600.0)

    expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "bg->fg proceeds")
    expect(sm.currentRecord.phase == .foregroundBooting, "bg->fg enters foregroundBooting")
    clock.advance(1.0)
    if case .pending = sm.evaluateTimers() {} else { preconditionFailure("must not count bg time toward hang") }

    let sm2 = makeMachine(persistence: store, clock: clock)
    let launch2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(launch2.record.confirmedFailureCount == 1, "crash after bg->fg must count +1")
  }

  // 7. Early native captured crashes (Sentry crashedLastRun == true) reach threshold and latch before Host.
  private static func testEarlyCapturedNativeCrashReachesThresholdAndLatchesBeforeHost() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    let l1 = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!l1.shouldLatchRecoveryGate && l1.record.confirmedFailureCount == 0, "launch 1 clean")

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(!l2.shouldLatchRecoveryGate && l2.record.confirmedFailureCount == 1, "launch 2 settled early crash -> 1")

    // Launch 3 (background wake ONLY): count=2 -> latched, does NOT consume or create UI!
    let sm3Bg = makeMachine(persistence: store, clock: clock)
    let l3Bg = sm3Bg.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(l3Bg.shouldLatchRecoveryGate && l3Bg.record.confirmedFailureCount == 2, "launch 3 latched at count=2")

    // Launch 4 (user opens foreground): still count=2, latches and shows recovery on foreground!
    let sm4Fg = makeMachine(persistence: store, clock: clock)
    let l4Fg = sm4Fg.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l4Fg.shouldLatchRecoveryGate && l4Fg.record.confirmedFailureCount == 2, "bg wake preserved count=2")
    expect(sm4Fg.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "foreground resolves to RecoveryVC")
    expect(sm4Fg.currentRecord.phase == .recoveryShown, "phase is recoveryShown")
  }

  // 8. Uncertain early exit (Sentry unavailable / no crash evidence) logs uncertain and adds +0.
  private static func testUncertainEarlyExitWithoutSentryDoesNotIncrement() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    var logs: [String] = []

    let sm1 = makeMachine(persistence: store, clock: clock, logs: &logs)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)

    let sm2 = makeMachine(persistence: store, clock: clock, logs: &logs)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 0, "uncertain initializing exit must not increment")
    expect(l2.record.lastOutcome == .settledUncertainExit, "must record uncertain exit outcome")
    expect(logs.contains { $0.contains("uncertain_exit") }, "must log uncertain exit explicitly")
  }

  // 9. Foreground abnormal exit (crash/watchdog/kill before UI ready) counts +1 even without Sentry.
  private static func testForegroundAbnormalExitReachesThresholdEvenWithoutSentry() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    _ = sm1.onForegroundIntent()

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "fg crash 1 -> count 1")
    _ = sm2.onForegroundIntent()

    let sm3 = makeMachine(persistence: store, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    expect(l3.record.confirmedFailureCount == 2 && l3.shouldLatchRecoveryGate, "launch 3 latches recovery gate")
    expect(sm3.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "3rd foreground shows recovery")
  }

  // 10. Brief foreground exit to background -> interrupted: neither increments nor clears prior count.
  private static func testBriefForegroundInterruptionPreservesPriorCountWithoutClearingOrAdding() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "prior failure is 1")
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(2.0)
    sm2.onDidEnterBackground()
    expect(sm2.currentRecord.phase == .interrupted && sm2.currentRecord.confirmedFailureCount == 1, "interrupted preserves count=1")

    let sm3 = makeMachine(persistence: store, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l3.record.confirmedFailureCount == 1 && l3.record.lastOutcome == .settledInterrupted, "launch after interrupted preserves count=1")

    _ = sm3.onForegroundActive(hasValidLayoutSurface: true)
    sm3.onDidEnterBackground()
    _ = sm3.onForegroundActive(hasValidLayoutSurface: true)
    expect(sm3.currentRecord.phase == .foregroundBooting, "returning from interrupted resumes foregroundBooting")
  }

  // 11. Foreground hang: preserved across backgrounding & kill; recoverable if same process recovers;
  //     and offers native recovery when returning to a hung process that reached threshold!
  private static func testForegroundHangPreservedAcrossBackgroundAndRecoverableOrRecoveryAtThreshold() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Hang #1 -> user backgrounds -> process killed -> next launch preserves count=1 (no double count).
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(25.0)
    expect(sm1.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "hang fires at 25s active")
    sm1.onDidEnterBackground()
    expect(sm1.currentRecord.phase == .foregroundHang && sm1.currentRecord.confirmedFailureCount == 1, "hang preserved across bg")

    // Launch 2: count=1, hangs again -> count=2; if UI recovers while still active, clears to healthy!
    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "next launch keeps count=1")
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(25.0)
    expect(sm2.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2), "2nd hang -> count=2")
    _ = sm2.onMainUIReady(generation: sm2.runtimeGeneration, hasValidLayoutSurface: true, source: "NavigationContainer")
    clock.advance(5.0)
    expect(sm2.evaluateTimers() == .becameHealthy, "same-process recovery after hang clears to healthy")

    // Now test returning to a hung process at threshold after backgrounding -> offers RecoveryVC!
    let store2 = InMemoryPersistence()
    let smA = makeMachine(persistence: store2, clock: clock)
    _ = smA.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = smA.onForegroundIntent() // crash #1 -> count 1

    let smB = makeMachine(persistence: store2, clock: clock)
    _ = smB.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = smB.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(25.0)
    expect(smB.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2), "hits threshold count=2 on hang")
    smB.onDidEnterBackground()
    expect(
      smB.onForegroundIntent() == .showRecovery(reason: "foreground_hang_threshold_reached"),
      "returning to hung process at threshold shows RecoveryVC"
    )
  }

  // 12. Duplicate signals & repeated settlement are strictly idempotent.
  private static func testDuplicateSignalsAndDoubleSettlementIdempotency() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(sm.onForegroundIntent() == .proceedNormal, "first foregroundIntent")
    let savesAfterFirst = store.saveCount
    expect(sm.onForegroundIntent() == .proceedNormal, "duplicate foregroundIntent is no-op")
    expect(store.saveCount == savesAfterFirst, "duplicate foregroundIntent does not re-persist")

    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(25.0)
    expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "hang settles once")
    clock.advance(25.0)
    expect(sm.evaluateTimers() == .idle && sm.currentRecord.confirmedFailureCount == 1, "no double settle")
  }

  // 13. Planned restart (`appRestart`) bumps runtimeGeneration and rejects stale JS UI callbacks.
  private static func testStaleGenerationRejectedAfterPlannedRestart() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    let oldGen = sm.runtimeGeneration
    let restartGen = sm.onPreparePlannedRestart(reason: "language_switch")
    expect(restartGen == oldGen + 1, "planned restart bumps generation")
    expect(sm.currentRecord.phase == .interrupted, "planned restart aborts active foreground attempt cleanly")

    // Reload finishes in foreground (bumps generation again for the new host)
    sm.onHostStarted(identity: builtinId)
    let activeGen = sm.runtimeGeneration
    expect(sm.currentRecord.phase == .foregroundBooting, "reloaded host enters foregroundBooting")

    expect(!sm.onMainUIReady(generation: oldGen, hasValidLayoutSurface: true, source: "NavigationContainer"), "stale generation rejected")
    clock.advance(6.0)
    if case .pending = sm.evaluateTimers() {} else { preconditionFailure("stale callback must not mark healthy") }

    expect(sm.onMainUIReady(generation: activeGen, hasValidLayoutSurface: true, source: "NavigationContainer"), "current generation accepted")
    clock.advance(5.0)
    expect(sm.evaluateTimers() == .becameHealthy, "current generation completes stability")
  }

  // 14. In-process OTA host identity change while background must reset phase so next foreground is monitored.
  private static func testInProcessOtaIdentityChangeWhileBackgroundMonitorsNextForeground() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasValidLayoutSurface: true, source: "NavigationContainer")
    clock.advance(6.0)
    expect(sm.evaluateTimers() == .becameHealthy, "initially healthy on builtin")

    sm.onDidEnterBackground()
    _ = sm.onPreparePlannedRestart(reason: "ota_switch")
    sm.onHostStarted(identity: otaId)
    expect(sm.currentRecord.phase == .initializing, "new OTA host in background resets phase to initializing")
    expect(sm.currentRecord.bundleIdentity == otaId.bundleIdentity, "bundleIdentity updated to OTA")

    // Next foreground open MUST monitor the new OTA bundle!
    _ = sm.onForegroundIntent()
    expect(sm.currentRecord.phase == .foregroundBooting, "foreground after background OTA switch enters foregroundBooting")

    // If that new OTA crashes before healthy, next launch counts +1 against the OTA!
    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "new OTA foreground crash counted")
  }

  // 15. Old OTA JS calling markBootSuccess while offscreen latches pending readiness (without clearing count),
  //     completes after a fresh 5s active window with valid layout, and is invalidated across reload!
  private static func testLegacyJsCompatibilityOffscreenLatchAndReloadInvalidation() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Seed 1 prior failure.
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()

    // Launch 2: old JS calls markBootSuccess while still offscreen/background.
    let sm2 = makeMachine(persistence: store, clock: clock)
    _ = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm2.onHostStarted()
    expect(store.legacyFailCount >= 1, "pre-healthy mirror is >= 1 so external write to 0 is observable")
    expect(!sm2.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: false), "offscreen legacy write does not clear immediately")
    expect(sm2.currentRecord.confirmedFailureCount == 1, "count NOT cleared while offscreen")
    expect(store.legacyFailCount >= 1, "mirror restored after offscreen write")

    // Process stays in background 10s -> STILL must not become healthy!
    clock.advance(10.0)
    expect(sm2.evaluateTimers() == .idle && sm2.currentRecord.confirmedFailureCount == 1, "still not healthy in background")

    // User now opens the SAME process to active foreground -> fresh 5s window starts!
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(4.0)
    if case .pending = sm2.evaluateTimers() {} else { preconditionFailure("must require fresh 5s active window") }
    clock.advance(1.5)
    expect(sm2.evaluateTimers() == .becameHealthy, "latched old JS readiness completes after fresh 5s active foreground")
    expect(sm2.currentRecord.confirmedFailureCount == 0, "count cleared after real 5s active foreground")

    // Verify old-JS planned restart markBootSuccess is invalidated by reload!
    let store2 = InMemoryPersistence()
    let sm3 = makeMachine(persistence: store2, clock: clock)
    _ = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm3.onHostStarted()
    _ = sm3.onForegroundActive(hasValidLayoutSurface: true)
    _ = sm3.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true)
    // Reload happens (e.g. old appRestart): MUST invalidate pendingLegacyUIReadyGeneration!
    sm3.onHostStarted(identity: otaId)
    clock.advance(10.0)
    if case .pending = sm3.evaluateTimers() {} else { preconditionFailure("pre-reload legacy write must NOT satisfy reloaded host") }
  }

  // 16. Version, build number, and OTA identity changes reset history cleanly.
  private static func testVersionBuildAndOtaIdentityChangesResetHistory() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()
    let sm2 = makeMachine(persistence: store, clock: clock)
    _ = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm2.onForegroundIntent()

    let upgradedBuild = BootRecoveryIdentity(
      nativeAppVersion: "6.9.0",
      nativeBuildNumber: "101",
      builtinBundleVersion: "0",
      activeOtaVersion: nil
    )
    let sm3 = makeMachine(persistence: store, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: upgradedBuild, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!l3.shouldLatchRecoveryGate && l3.record.confirmedFailureCount == 0, "build change resets history")

    let sm4 = makeMachine(persistence: store, clock: clock)
    _ = sm4.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm4.onForegroundIntent()
    let sm5 = makeMachine(persistence: store, clock: clock)
    _ = sm5.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm5.onForegroundIntent()

    let newerOta = BootRecoveryIdentity(
      nativeAppVersion: "6.9.0",
      nativeBuildNumber: "100",
      builtinBundleVersion: "0",
      activeOtaVersion: "6.9.0-43"
    )
    let sm6 = makeMachine(persistence: store, clock: clock)
    let l6 = sm6.onProcessLaunch(identity: newerOta, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!l6.shouldLatchRecoveryGate && l6.record.confirmedFailureCount == 0, "OTA bundle identity change resets history")
  }

  // 17. Confirmed-failing active OTA eagerly rolls back BEFORE RN host starts, resets to builtin,
  //     and if built-in ALSO fails twice -> latches and shows RecoveryVC on foreground!
  private static func testOtaRollbackEagerBeforeHostAndBuiltinFallbackToRecovery() {
    let store = InMemoryPersistence()
    let ota = MockOtaAdapter()
    let clock = FakeClock()

    // OTA crash 1
    let sm1 = makeMachine(persistence: store, ota: ota, clock: clock)
    _ = sm1.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()

    // OTA crash 2
    let sm2 = makeMachine(persistence: store, ota: ota, clock: clock)
    _ = sm2.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm2.onForegroundIntent()

    // Launch 3 on bad OTA: eagerly rolls back BEFORE RN host starts!
    let sm3 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!l3.shouldLatchRecoveryGate, "after OTA rollback, normal built-in boot proceeds")
    expect(l3.rolledBackOtaBundleVersion == "42", "reports rolled back OTA bundle version")
    expect(ota.persistedTargets.count == 1 && ota.persistedTargets[0].bundleVersion == "42", "failed OTA persisted first")
    expect(ota.clearCalls == 1, "active OTA cleared after persisting failed target")
    expect(l3.record.bundleIdentity == "builtin:0", "switched identity to builtin")
    expect(l3.record.confirmedFailureCount == 0, "count reset for builtin attempt")
    expect(l3.record.lastOutcome == .rolledBackOta, "lastOutcome is rolledBackOta")

    // Suppose built-in bundle ALSO crashes twice on foreground:
    expect(sm3.onForegroundIntent() == .proceedNormal, "builtin attempt 1 enters foregroundBooting")

    let sm4 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l4 = sm4.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l4.record.confirmedFailureCount == 1 && !l4.shouldLatchRecoveryGate, "builtin crash 1 -> count 1")
    _ = sm4.onForegroundIntent()

    // Launch 5 on built-in -> count=2, no active OTA -> latches before host, shows RecoveryVC on foreground!
    let sm5 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l5 = sm5.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l5.record.confirmedFailureCount == 2 && l5.shouldLatchRecoveryGate, "builtin crash 2 -> latched")
    expect(sm5.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "builtin fallback shows RecoveryVC")
  }

  // 18. If persisting `onekey_failed_ota_bundle` fails, do NOT clear active bundle — latch native RecoveryVC.
  private static func testOtaRollbackFailureFallsBackToNativeRecovery() {
    let store = InMemoryPersistence()
    let ota = MockOtaAdapter()
    ota.persistShouldSucceed = false
    let clock = FakeClock()

    for _ in 1...2 {
      let sm = makeMachine(persistence: store, ota: ota, clock: clock)
      _ = sm.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm.onForegroundIntent()
    }

    let sm3 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l3.shouldLatchRecoveryGate, "latched on rollback persist failure")
    expect(ota.clearCalls == 0, "must NOT clear active OTA bundle when persist failed")
    expect(sm3.onForegroundIntent() == .showRecovery(reason: "ota_rollback_failed"), "foreground shows RecoveryVC")
  }

  // 19. DevSettings forced recovery + coherent atomic Try Again / Auto Repair (rollback on partial write failure).
  private static func testForcedRecoveryAndAtomicRecoveryUserActions() {
    let store = InMemoryPersistence()
    let ota = MockOtaAdapter()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, ota: ota, clock: clock)
    _ = sm1.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
    _ = sm1.onMainUIReady(generation: sm1.runtimeGeneration, hasValidLayoutSurface: true, source: "NavigationContainer")
    sm1.onRequestForcedRecovery(source: "DevSettings")
    clock.advance(6.0)
    expect(sm1.evaluateTimers() == .becameHealthy, "healthy completes")
    expect(sm1.currentRecord.forcedRecovery, "forcedRecovery survives in-session healthy transition")

    // Next launch -> latched (does NOT silently roll back OTA!)
    let sm2 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l2.shouldLatchRecoveryGate && ota.clearCalls == 0, "forced recovery latches without OTA rollback")
    expect(sm2.onForegroundIntent() == .showRecovery(reason: "forced_recovery"), "forced recovery shows RecoveryVC")

    // Simulate saveRecord failing during autoRepair -> MUST fail and roll back recoveryAction!
    store.saveRecordShouldSucceed = false
    expect(!sm2.onRecoveryUserAction(.autoRepair), "partial persist failure returns false")
    expect(store.recoveryAction == nil, "dangling recoveryAction rolled back on record save failure")
    expect(sm2.currentRecord.phase == .recoveryShown && sm2.currentRecord.forcedRecovery, "remains in recoveryShown")

    // Restore persistence -> Try Again succeeds cleanly!
    store.saveRecordShouldSucceed = true
    expect(sm2.onRecoveryUserAction(.tryAgain), "tryAgain succeeds")
    expect(store.recoveryAction == "try_again", "try_again action persisted")
    expect(sm2.currentRecord.confirmedFailureCount == 0 && !sm2.currentRecord.forcedRecovery, "state reset")

    let sm3 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!l3.shouldLatchRecoveryGate && l3.record.confirmedFailureCount == 0, "normal boot after tryAgain")
  }

  // 20. Migration from v1 integer count discards unverified count and logs diagnostics.
  private static func testV1MigrationDiscardsUnverifiedLegacyCount() {
    let store = InMemoryPersistence()
    store.legacyFailCount = 3
    store.legacyAppVersion = "6.8.0"
    let clock = FakeClock()
    var logs: [String] = []

    let sm = makeMachine(persistence: store, clock: clock, logs: &logs)
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!launch.shouldLatchRecoveryGate && launch.record.confirmedFailureCount == 0, "v1 count discarded")
    expect(launch.record.lastOutcome == .migratedFromV1, "recorded migratedFromV1")
    expect(logs.contains { $0.contains("migrate_v1") }, "diagnostic log emitted for v1 migration")
  }

  // 21. Harness mode NEVER reads-settles or mutates production ledger.
  private static func testHarnessModeCompletelyIsolatedFromProductionLedger() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Harness launch on empty store, then crashes -> MUST NOT write initializing marker!
    let smH1 = makeMachine(persistence: store, clock: clock)
    let lH1 = smH1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: true)
    expect(!lH1.shouldLatchRecoveryGate, "harness bypasses gate")
    _ = smH1.onForegroundIntent()
    expect(store.saveCount == 0 && store.record == nil, "harness must NOT write production record")

    // Next non-harness launch with confirmedNativeCrash must see count=0 (not polluted by harness!)
    let smProd = makeMachine(persistence: store, clock: clock)
    let lProd = smProd.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(lProd.record.confirmedFailureCount == 0, "harness startup must NOT pollute next non-harness launch")

    // Harness launch with 2 prior production failures -> bypasses gate AND preserves production record intact!
    let store2 = InMemoryPersistence()
    for _ in 1...2 {
      let sm = makeMachine(persistence: store2, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm.onForegroundIntent()
    }
    let snapshotBeforeHarness = store2.record
    let smH2 = makeMachine(persistence: store2, clock: clock)
    expect(!smH2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: true).shouldLatchRecoveryGate, "harness bypasses threshold")
    expect(store2.record == snapshotBeforeHarness, "harness leaves production ledger intact")
  }

  // 22. Failed persistence must NOT silently mirror unpersisted state.
  private static func testFailedPersistDoesNotMirrorUnpersistedState() {
    let store = InMemoryPersistence()
    store.saveRecordShouldSucceed = false
    let clock = FakeClock()

    let sm = makeMachine(persistence: store, clock: clock)
    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(store.mirrorWriteCount == 0, "failed record save must not silently write mirror")
  }

  // 23. BG ready -> scene surface initialization captured fatal counts once;
  //     mere successful background scene connection or uncaptured exit stays neutral.
  private static func testBackgroundReadySceneSurfaceInitCapturedFatalAndNeutralSuccess() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Case A: BG + main ready -> background scene connects & succeeds -> exits cleanly -> +0.
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm1.onBackgroundRuntimeReady(source: "background_entry")
    sm1.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    expect(sm1.currentRecord.phase == .backgroundReady, "reached backgroundReady")
    sm1.onBeginSceneSurfaceInitialization()
    expect(sm1.currentRecord.phase == .initializing, "surface init checkpoint enters initializing")
    sm1.onEndSceneSurfaceInitialization()
    expect(sm1.currentRecord.phase == .backgroundReady, "successful background scene restores backgroundReady")

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 0, "successful background scene connection must NOT count")

    // Case B: BG + main ready -> crashes synchronously inside factory.startReactNative (captured fatal) -> +1!
    sm2.onBackgroundRuntimeReady(source: "background_entry")
    sm2.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    sm2.onBeginSceneSurfaceInitialization()
    // Synchronous fatal crash occurs before onEndSceneSurfaceInitialization() returns!

    let sm3 = makeMachine(persistence: store, clock: clock)
    let l3 = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(l3.record.confirmedFailureCount == 1, "captured fatal during scene surface init MUST count once")
    expect(l3.record.lastOutcome == .settledEarlyCrash, "classified as settledEarlyCrash")

    // Case C: BG + main ready -> surface init interrupted by uncaptured/unknown exit -> +0!
    sm3.onBackgroundRuntimeReady(source: "background_entry")
    sm3.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    sm3.onBeginSceneSurfaceInitialization()

    let sm4 = makeMachine(persistence: store, clock: clock)
    let l4 = sm4.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l4.record.confirmedFailureCount == 1, "uncaptured exit during surface init stays neutral (+0)")
  }

  // 23b. Scene surface init checkpoint overlap with duplicate/arriving runtime readiness and
  //      begin-while-initializing / pending-foreground resolution.
  private static func testSceneSurfaceInitOverlapAndInitializingBeginCases() {
    let clock = FakeClock()

    // Case 1: both runtime ready -> begin -> duplicate main ready -> synchronous fatal -> +1!
    do {
      let store = InMemoryPersistence()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onBackgroundRuntimeReady(source: "main")
      sm1.onBackgroundRuntimeReady(source: "background")
      expect(sm1.currentRecord.phase == .backgroundReady, "both runtimes ready -> backgroundReady")

      sm1.onBeginSceneSurfaceInitialization()
      expect(sm1.currentRecord.phase == .initializing, "begin enters initializing")
      let savesAfterBegin = store.saveCount
      sm1.onBackgroundRuntimeReady(source: "main")
      expect(sm1.currentRecord.phase == .initializing, "duplicate main ready during checkpoint must NOT revert to backgroundReady")
      expect(store.saveCount == savesAfterBegin, "duplicate runtime ready during checkpoint must not persist")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "synchronous surface fatal after duplicate main ready MUST count +1")
      expect(l2.record.lastOutcome == .settledEarlyCrash, "classified as settledEarlyCrash")
    }

    // Case 2: begin while already initializing -> both runtimes arrive during checkpoint ->
    //         stays initializing during checkpoint; fatal counts +1; end persists backgroundReady once.
    do {
      let storeFatal = InMemoryPersistence()
      let sm1 = makeMachine(persistence: storeFatal, clock: clock)
      _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onBackgroundRuntimeReady(source: "background")
      let savesBeforeBegin = storeFatal.saveCount
      sm1.onBeginSceneSurfaceInitialization()
      expect(sm1.currentRecord.phase == .initializing, "begin while initializing keeps initializing")
      expect(storeFatal.saveCount == savesBeforeBegin, "begin while already initializing does not redundantly persist")
      sm1.onBackgroundRuntimeReady(source: "main")
      expect(sm1.currentRecord.phase == .initializing, "2nd runtime ready during checkpoint must NOT transition early")
      expect(storeFatal.saveCount == savesBeforeBegin, "deferred runtime ready during checkpoint does not persist")

      let sm2 = makeMachine(persistence: storeFatal, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "fatal during initializing-begin checkpoint counts +1")

      // Non-fatal path: end restores backgroundReady and persists exactly once.
      let storeOk = InMemoryPersistence()
      let sm3 = makeMachine(persistence: storeOk, clock: clock)
      _ = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm3.onBeginSceneSurfaceInitialization()
      sm3.onBackgroundRuntimeReady(source: "main")
      sm3.onBackgroundRuntimeReady(source: "background")
      expect(sm3.currentRecord.phase == .initializing, "stays initializing until end")
      let savesBeforeEnd = storeOk.saveCount
      sm3.onEndSceneSurfaceInitialization()
      expect(sm3.currentRecord.phase == .backgroundReady, "end transitions to backgroundReady when both runtimes ready")
      expect(storeOk.saveCount == savesBeforeEnd + 1, "end persists exactly once")
    }

    // Case 3: begin while initializing, only one runtime arrives -> end keeps initializing without persist;
    //         second runtime after end transitions to backgroundReady.
    do {
      let store = InMemoryPersistence()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onBeginSceneSurfaceInitialization()
      sm.onBackgroundRuntimeReady(source: "background")
      let savesBeforeEnd = store.saveCount
      sm.onEndSceneSurfaceInitialization()
      expect(sm.currentRecord.phase == .initializing, "end stays initializing when main not yet ready")
      expect(store.saveCount == savesBeforeEnd, "end does not persist when staying initializing")
      sm.onBackgroundRuntimeReady(source: "main")
      expect(sm.currentRecord.phase == .backgroundReady, "subsequent main ready after end transitions to backgroundReady")
    }

    // Case 4: foreground intent arrives during checkpoint -> end preserves foregroundBooting without extra persist.
    do {
      let store = InMemoryPersistence()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onBackgroundRuntimeReady(source: "main")
      sm.onBackgroundRuntimeReady(source: "background")
      sm.onBeginSceneSurfaceInitialization()
      expect(sm.onForegroundIntent() == .proceedNormal, "foreground intent during checkpoint proceeds")
      expect(sm.currentRecord.phase == .foregroundBooting, "foreground intent moves phase to foregroundBooting")
      sm.onBackgroundRuntimeReady(source: "main")
      let savesBeforeEnd = store.saveCount
      sm.onEndSceneSurfaceInitialization()
      expect(sm.currentRecord.phase == .foregroundBooting, "end preserves foregroundBooting over backgroundReady")
      expect(store.saveCount == savesBeforeEnd, "end does not re-persist when foregroundBooting is active")
    }
  }

  // 24. Extreme valid JSON integer values (Int.max / Int64.max / negative) must never trap/overflow.
  private static func testExtremePersistedCountsAndRevisionsDoNotOverflow() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    store.record = BootRecoveryRecord(
      schemaVersion: BootRecoveryRecord.currentSchemaVersion,
      recordRevision: Int64.max,
      launchToken: "extreme-1",
      nativeAppVersion: builtinId.nativeAppVersion,
      nativeBuildNumber: builtinId.nativeBuildNumber,
      bundleIdentity: builtinId.bundleIdentity,
      phase: .foregroundBooting,
      confirmedFailureCount: Int.max,
      attemptSettled: false,
      forcedRecovery: false,
      lastOutcome: .none,
      lastUpdatedAtEpochMs: 1_766_300_000_000
    )

    let sm = makeMachine(persistence: store, clock: clock)
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
    expect(launch.shouldLatchRecoveryGate, "extreme count latches recovery without overflow")
    expect(launch.record.confirmedFailureCount == 10_000, "count clamped safely to maxPersistedFailureCount")
    expect(launch.record.recordRevision == Int64.max, "recordRevision saturates at Int64.max without trap")
    expect(sm.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "shows recovery cleanly")
    expect(sm.onRecoveryUserAction(.tryAgain), "recovery action resets extreme state cleanly")
    expect(sm.currentRecord.confirmedFailureCount == 0, "reset to 0 after tryAgain")
  }

  // 25. Real BootRecoveryAtomicFileStore round-trip, freshest fallback selection,
  //     backup-restore isolation from UserDefaults, fallback-only success, and dual-failure atomicity.
  private static func testAtomicFileStoreRoundTripAndFresherFallbackSelection() throws {
    let tmpDir = FileManager.default.temporaryDirectory
      .appendingPathComponent("BootRecoveryStoreTest-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: tmpDir) }
    let suiteName = "so.onekey.bootrecovery.test.\(UUID().uuidString)"
    guard let defaults = UserDefaults(suiteName: suiteName) else {
      preconditionFailure("Unable to create isolated UserDefaults suite")
    }
    defer { defaults.removePersistentDomain(forName: suiteName) }

    let primaryURL = tmpDir
      .appendingPathComponent("AppSupport", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateFileName)
    let fallbackURL = tmpDir
      .appendingPathComponent("Caches", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateFileName)
    let store = BootRecoveryAtomicFileStore(
      fileURL: primaryURL,
      fallbackFileURL: fallbackURL,
      defaults: defaults
    )
    let clock = FakeClock()

    // Backup restore case: neither file exists, but stale v2 data exists in UserDefaults (from iCloud backup).
    let restoredFromBackup = BootRecoveryRecord(
      recordRevision: 99,
      launchToken: "backup-stale",
      nativeAppVersion: builtinId.nativeAppVersion,
      nativeBuildNumber: builtinId.nativeBuildNumber,
      bundleIdentity: builtinId.bundleIdentity,
      phase: .recoveryShown,
      confirmedFailureCount: 2,
      attemptSettled: true,
      forcedRecovery: true,
      lastOutcome: .settledForegroundHang,
      lastUpdatedAtEpochMs: clock.epochMs
    )
    defaults.set(try JSONEncoder().encode(restoredFromBackup), forKey: BootRecoveryKeys.legacyFallbackStateDefaultsKey)
    expect(store.loadRecord() == nil, "backup restore must NOT read v2 record from UserDefaults")

    // Launch 1 + foreground intent writes both primary & fallback files and purges stale UserDefaults v2 key.
    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm1.onForegroundIntent()
    expect(FileManager.default.fileExists(atPath: primaryURL.path), "primary state-v2.json written atomically")
    expect(FileManager.default.fileExists(atPath: fallbackURL.path), "Caches fallback state-v2.json written atomically")
    expect(
      defaults.object(forKey: BootRecoveryKeys.legacyFallbackStateDefaultsKey) == nil,
      "legacy UserDefaults v2 key purged on successful save and never rewritten"
    )

    // Write a newer fallback-only file record (simulating primary write blocked by lock/disk space).
    var newer = sm1.currentRecord
    newer.phase = .healthy
    newer.recordRevision += 1
    try JSONEncoder().encode(newer).write(to: fallbackURL, options: [.atomic])
    expect(store.loadRecord()?.phase == .healthy, "loadRecord selects higher-revision fallback file over stale primary")

    // Also test same revision with newer timestamp in fallback file.
    var newerTs = sm1.currentRecord
    newerTs.phase = .interrupted
    newerTs.lastUpdatedAtEpochMs += 5000
    try JSONEncoder().encode(newerTs).write(to: fallbackURL, options: [.atomic])
    expect(store.loadRecord()?.phase == .interrupted, "loadRecord selects newer timestamp when revisions match")

    // Fallback-only write success: primary directory blocked by a regular file, fallback writable.
    let blockedPrimaryParent = tmpDir.appendingPathComponent("BlockedPrimary")
    try Data("blocker".utf8).write(to: blockedPrimaryParent)
    let blockedPrimaryURL = blockedPrimaryParent.appendingPathComponent(BootRecoveryKeys.stateFileName)
    let fallbackOnlyURL = tmpDir
      .appendingPathComponent("FallbackOnlyCaches", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateFileName)
    let fallbackOnlyStore = BootRecoveryAtomicFileStore(
      fileURL: blockedPrimaryURL,
      fallbackFileURL: fallbackOnlyURL,
      defaults: defaults
    )
    var fallbackOnlyRecord = sm1.currentRecord
    fallbackOnlyRecord.recordRevision = 50
    fallbackOnlyRecord.phase = .backgroundReady
    expect(fallbackOnlyStore.saveRecord(fallbackOnlyRecord), "saveRecord succeeds when only fallback file is writable")
    expect(fallbackOnlyStore.loadRecord()?.recordRevision == 50, "loadRecord reads fallback-only saved record")
    expect(
      defaults.object(forKey: BootRecoveryKeys.legacyFallbackStateDefaultsKey) == nil,
      "fallback-only save never writes v2 record to UserDefaults"
    )

    // Dual write failure: both existing primary & fallback records remain untouched and
    // clearRecoveryAction() synchronize cannot flush any dirty v2 state.
    let dualDir = tmpDir.appendingPathComponent("DualFail", isDirectory: true)
    let dualPrimaryDir = dualDir.appendingPathComponent("Primary", isDirectory: true)
    let dualFallbackDir = dualDir.appendingPathComponent("Caches", isDirectory: true)
    let dualPrimaryURL = dualPrimaryDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
    let dualFallbackURL = dualFallbackDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
    let dualStore = BootRecoveryAtomicFileStore(
      fileURL: dualPrimaryURL,
      fallbackFileURL: dualFallbackURL,
      defaults: defaults
    )
    var initialDual = sm1.currentRecord
    initialDual.recordRevision = 10
    initialDual.confirmedFailureCount = 2
    initialDual.phase = .recoveryShown
    expect(dualStore.saveRecord(initialDual), "seed initial dual records")

    // Make both directories read-only so atomic temp-file creation fails in both locations.
    try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: dualPrimaryDir.path)
    try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: dualFallbackDir.path)
    defer {
      try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dualPrimaryDir.path)
      try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dualFallbackDir.path)
    }

    var rejectedCandidate = initialDual
    rejectedCandidate.recordRevision = 11
    rejectedCandidate.confirmedFailureCount = 0
    rejectedCandidate.phase = .interrupted
    expect(!dualStore.saveRecord(rejectedCandidate), "dual write failure returns false")
    dualStore.clearRecoveryAction() // must not flush any dirty v2 state via UserDefaults.synchronize()
    let reloadedAfterDualFail = dualStore.loadRecord()
    expect(
      reloadedAfterDualFail?.recordRevision == 10 &&
        reloadedAfterDualFail?.confirmedFailureCount == 2 &&
        reloadedAfterDualFail?.phase == .recoveryShown,
      "both existing on-disk records remain intact after dual write failure"
    )
    let primaryRaw = try JSONDecoder().decode(BootRecoveryRecord.self, from: Data(contentsOf: dualPrimaryURL))
    let fallbackRaw = try JSONDecoder().decode(BootRecoveryRecord.self, from: Data(contentsOf: dualFallbackURL))
    expect(primaryRaw.recordRevision == 10 && fallbackRaw.recordRevision == 10, "neither primary nor fallback mutated on dual failure")
  }

  // 26. P1-1: After onRecoveryUserAction succeeds, the same process stays in recovery
  // awaiting restart, never re-enters foregroundBooting, and never pollutes the cleared ledger.
  private static func testRecoveryUserActionHoldsRecoveryAwaitingRestartAndNeverPollutesLedger() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    // Seed threshold-reached state and enter recovery.
    store.record = BootRecoveryRecord(
      launchToken: "prev-fail-2",
      nativeAppVersion: builtinId.nativeAppVersion,
      nativeBuildNumber: builtinId.nativeBuildNumber,
      bundleIdentity: builtinId.bundleIdentity,
      phase: .foregroundBooting,
      confirmedFailureCount: 1,
      attemptSettled: false,
      forcedRecovery: false,
      lastOutcome: .none,
      lastUpdatedAtEpochMs: clock.epochMs
    )
    let sm = makeMachine(persistence: store, clock: clock)
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(launch.shouldLatchRecoveryGate, "threshold=2 latches recovery gate")
    expect(sm.shouldHoldRecoveryWindow, "latched gate holds recovery window")
    expect(sm.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "shows recovery")

    // Failed record save must roll back awaitingRestart while keeping recovery window held.
    store.saveRecordShouldSucceed = false
    expect(!sm.onRecoveryUserAction(.tryAgain), "failed persist rolls back tryAgain")
    expect(!sm.recoveryCompletedAwaitingRestart, "failed persist does not enter awaitingRestart")
    expect(sm.shouldHoldRecoveryWindow, "failed persist still holds recovery window")
    store.saveRecordShouldSucceed = true

    // Successful Quick Fix (auto_repair) clears ledger and latches awaiting-restart terminal state.
    expect(sm.onRecoveryUserAction(.autoRepair), "autoRepair persists and succeeds")
    expect(sm.recoveryCompletedAwaitingRestart, "enters recoveryCompletedAwaitingRestart")
    expect(sm.shouldHoldRecoveryWindow, "holds recovery window until real process exit")
    expect(store.recoveryAction == "auto_repair", "recoveryAction persisted")
    expect(store.record?.confirmedFailureCount == 0, "persisted count cleared to 0")
    expect(store.record?.phase == .interrupted, "persisted phase is interrupted")
    expect(store.record?.attemptSettled == true, "persisted attemptSettled is true")

    let savesAfterAction = store.saveCount

    // Returning from Home screen / Control Center / scene reconnect in the SAME process:
    expect(
      sm.onForegroundIntent() == .showRecovery(reason: "recovery_awaiting_restart"),
      "same-process foreground intent keeps recovery shown"
    )
    expect(
      sm.onForegroundActive(hasValidLayoutSurface: true) == .showRecovery(reason: "recovery_awaiting_restart"),
      "same-process foreground active keeps recovery shown"
    )
    clock.advance(30.0)
    expect(sm.evaluateTimers() == .idle, "timers stay idle while awaiting restart")
    sm.onDidEnterBackground()
    expect(
      !sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
      "main UI ready ignored while awaiting restart"
    )
    expect(
      !sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true),
      "legacy markBootSuccess ignored while awaiting restart"
    )
    expect(store.saveCount == savesAfterAction, "cleared ledger is never overwritten while awaiting restart")
    expect(store.record?.confirmedFailureCount == 0, "persisted count remains 0")
    expect(store.record?.phase == .interrupted, "persisted phase remains interrupted")
    expect(store.record?.attemptSettled == true, "persisted attemptSettled remains true")

    // Next real process launch starts cleanly with count=0 and normal boot.
    let smNext = makeMachine(persistence: store, clock: clock)
    let nextLaunch = smNext.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!nextLaunch.shouldLatchRecoveryGate, "next launch boots normally")
    expect(!smNext.recoveryCompletedAwaitingRestart, "awaitingRestart resets on new process launch")
    expect(nextLaunch.record.confirmedFailureCount == 0, "next launch keeps count=0")
    expect(smNext.onForegroundIntent() == .proceedNormal, "next launch foreground proceeds normally")
  }

  // 27. P1-2: Slow first layout between 20s-25s continues its 5s stability window past the 25s
  // hang boundary, heals at 27s, does not clear on HUD/background/reload, and no-layout settles once.
  private static func testSlowFirstLayoutAcrossHangBoundaryContinuesStabilityAndEdgeCases() {
    // Subcase A: layout at t=22s -> hang at t=25s -> coordinator re-evaluates pending(2s) -> healthy at t=27s.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(22.0)
      expect(
        sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
        "late layout at t=22s accepted"
      )
      expect(sm.evaluateTimers() == .pending(nextCheckAfterSeconds: 3.0), "next check is 3s (t=25s)")

      clock.advance(3.0) // t=25s
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "t=25s settles hang once"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "phase is foregroundHang at t=25s")
      expect(sm.currentRecord.attemptSettled == true, "attemptSettled is true at t=25s")

      // Immediate re-evaluation (as BootRecoveryCoordinator.rescheduleTimerLocked does):
      expect(
        sm.evaluateTimers() == .pending(nextCheckAfterSeconds: 2.0),
        "re-evaluation after hang continues remaining 2s stability timer without duplicate settlement"
      )
      expect(sm.currentRecord.confirmedFailureCount == 1, "count not double-incremented")

      clock.advance(2.0) // t=27s
      expect(sm.evaluateTimers() == .becameHealthy, "t=27s heals foregroundHang -> healthy")
      expect(sm.currentRecord.phase == .healthy, "phase is healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "count cleared to 0 after 5s stability")
    }

    // Subcase B: HUD / willResignActive at t=26s resets stability and does NOT clear hang count.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(22.0)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer")
      clock.advance(3.0) // t=25s
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "hang at t=25s")
      clock.advance(1.0) // t=26s
      sm.onWillResignActive()
      expect(sm.evaluateTimers() == .idle, "HUD resignActive pauses timers")
      expect(sm.currentRecord.phase == .foregroundHang, "HUD resignActive keeps foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "HUD resignActive does not clear count")

      // Returning active requires a fresh 5s stability window.
      clock.advance(1.0) // t=27s
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(4.0) // t=31s
      expect(sm.evaluateTimers() == .pending(nextCheckAfterSeconds: 1.0), "requires full fresh 5s stability")
      clock.advance(1.0) // t=32s
      expect(sm.evaluateTimers() == .becameHealthy, "heals after full fresh 5s active stability")
    }

    // Subcase C: Background interruption at t=26s preserves foregroundHang without clearing.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(22.0)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer")
      clock.advance(3.0) // t=25s
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "hang at t=25s")
      clock.advance(1.0) // t=26s
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .foregroundHang, "background keeps foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "background does not clear count")
    }

    // Subcase D: Host reload at t=26s invalidates UI readiness and does NOT clear hang count.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(22.0)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer")
      clock.advance(3.0) // t=25s
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "hang at t=25s")
      clock.advance(1.0) // t=26s
      sm.onHostStarted(identity: builtinId)
      expect(sm.currentRecord.phase == .foregroundHang, "host reload keeps foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "host reload does not clear count")
      expect(sm.evaluateTimers() == .idle, "host reload clears prior stability and does not re-settle hang")
    }

    // Subcase E: No layout ever arrives -> settles hang once at t=25s and stays idle afterward.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(25.0)
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "no-layout hang settles once")
      expect(sm.evaluateTimers() == .idle, "immediate re-evaluation with no layout is idle")
      clock.advance(30.0)
      expect(sm.evaluateTimers() == .idle, "no duplicate settlement after extra 30s")
      expect(sm.currentRecord.confirmedFailureCount == 1, "count remains 1")
    }
  }

  // 28. P2-1: In-process same-bundle host reload during active foregroundBooting resets
  // activeSegmentStartMonotonic so the reloaded host gets a full 25s hang budget.
  private static func testSameBundleHostReloadResetsActiveHangSegment() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)
    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted(identity: builtinId)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)

    clock.advance(20.0)
    sm.onHostStarted(identity: builtinId) // same-bundle reload

    clock.advance(5.0) // only 5s into reloaded host
    expect(
      sm.evaluateTimers() == .pending(nextCheckAfterSeconds: 20.0),
      "reloaded host must not inherit pre-reload 20s active elapsed time"
    )
    expect(sm.currentRecord.phase == .foregroundBooting, "still foregroundBooting 5s after reload")
    expect(sm.currentRecord.confirmedFailureCount == 0, "no false hang 5s after reload")

    clock.advance(20.0) // 25s after reload
    expect(
      sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
      "hangs normally after full 25s in reloaded host"
    )
  }

  // 29. P2-2: Legacy markBootSuccess captured before a host reload must be rejected after reload.
  private static func testLegacyMarkBootSuccessRejectsStaleObservedGenerationAcrossReload() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)
    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted(identity: builtinId)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)

    let observedGen = sm.runtimeGeneration
    sm.onHostStarted(identity: builtinId) // reload bumps generation before main-thread hop returns
    expect(sm.runtimeGeneration == observedGen + 1, "reload incremented runtimeGeneration")

    let accepted = sm.onLegacyMarkBootSuccessObserved(
      hasValidLayoutSurface: true,
      observedGeneration: observedGen
    )
    expect(!accepted, "stale observedGeneration legacy markBootSuccess must be rejected")
    expect(sm.pendingLegacyUIReadyGeneration == nil, "must not latch pendingLegacyUIReadyGeneration")
    expect(store.legacyFailCount >= 1, "compatibility mirror still restored")

    clock.advance(6.0)
    expect(sm.currentRecord.phase == .foregroundBooting, "stale legacy write cannot promote new generation to healthy")
  }

  // 30. P2-3: Live process promoted from foregroundHang to recoveryShown holds recovery window across reconnect.
  private static func testLiveForegroundHangRecoveryHoldsRecoveryWindowAcrossSceneReconnect() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    store.record = BootRecoveryRecord(
      launchToken: "prev-1",
      nativeAppVersion: builtinId.nativeAppVersion,
      nativeBuildNumber: builtinId.nativeBuildNumber,
      bundleIdentity: builtinId.bundleIdentity,
      phase: .interrupted,
      confirmedFailureCount: 1,
      attemptSettled: true,
      forcedRecovery: false,
      lastOutcome: .settledInterrupted,
      lastUpdatedAtEpochMs: clock.epochMs
    )
    let sm = makeMachine(persistence: store, clock: clock)
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!launch.shouldLatchRecoveryGate, "count=1 does not latch at launch")
    expect(!sm.shouldHoldRecoveryWindow, "normal boot does not hold recovery window")

    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(25.0)
    expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2), "reaches threshold via hang")
    sm.onDidEnterBackground()
    expect(
      sm.onForegroundIntent() == .showRecovery(reason: "foreground_hang_threshold_reached"),
      "transitions live hung process to recoveryShown"
    )
    expect(sm.shouldHoldRecoveryWindow, "live recoveryShown must hold recovery window across scene reconnect")
    expect(
      sm.onForegroundIntent() == .showRecovery(reason: "already_in_recovery"),
      "subsequent foreground intent stays in recovery"
    )
  }

  // 31. P3-1 & P3-3: Atomic file store excludes ledger dir/file from backup, and failed initial
  // persist keeps hasSyncedLegacyMirror == false so stale UserDefaults values cannot trigger forced recovery.
  private static func testAtomicFileStoreBackupExclusionAndFailedPersistBlocksLegacyMirrorSync() throws {
    // P3-1: isExcludedFromBackup set on both primary & Caches fallback directories and files
    let tmpRoot = FileManager.default.temporaryDirectory
      .appendingPathComponent("BootRecoveryBackupExcl-\(UUID().uuidString)", isDirectory: true)
    let tmpDir = tmpRoot
      .appendingPathComponent("AppSupport", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
    let tmpFallbackDir = tmpRoot
      .appendingPathComponent("Caches", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
    defer { try? FileManager.default.removeItem(at: tmpRoot) }
    let suiteName = "so.onekey.bootrecovery.backup.\(UUID().uuidString)"
    guard let defaults = UserDefaults(suiteName: suiteName) else {
      preconditionFailure("Unable to create isolated UserDefaults suite")
    }
    defer { defaults.removePersistentDomain(forName: suiteName) }

    let fileURL = tmpDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
    let fallbackURL = tmpFallbackDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
    let store = BootRecoveryAtomicFileStore(
      fileURL: fileURL,
      fallbackFileURL: fallbackURL,
      defaults: defaults
    )
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)
    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)

    let dirValues = try tmpDir.resourceValues(forKeys: [.isExcludedFromBackupKey])
    let fileValues = try fileURL.resourceValues(forKeys: [.isExcludedFromBackupKey])
    let fallbackDirValues = try tmpFallbackDir.resourceValues(forKeys: [.isExcludedFromBackupKey])
    let fallbackFileValues = try fallbackURL.resourceValues(forKeys: [.isExcludedFromBackupKey])
    expect(dirValues.isExcludedFromBackup == true, "primary OneKeyBootRecovery directory excluded from backup")
    expect(fileValues.isExcludedFromBackup == true, "primary state-v2.json excluded from backup")
    expect(fallbackDirValues.isExcludedFromBackup == true, "fallback Caches OneKeyBootRecovery directory excluded from backup")
    expect(fallbackFileValues.isExcludedFromBackup == true, "fallback Caches state-v2.json excluded from backup")
    expect(defaults.object(forKey: BootRecoveryKeys.legacyFallbackStateDefaultsKey) == nil, "no v2 state written to UserDefaults")

    // P3-3: failed initial persist leaves hasSyncedLegacyMirror == false until a persist succeeds.
    let failingStore = InMemoryPersistence()
    failingStore.legacyFailCount = 3
    failingStore.saveRecordShouldSucceed = false
    let smFail = makeMachine(persistence: failingStore, clock: clock)
    _ = smFail.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!smFail.hasSyncedLegacyMirror, "failed initial persist must keep hasSyncedLegacyMirror == false")

    failingStore.saveRecordShouldSucceed = true
    _ = smFail.onForegroundIntent()
    expect(smFail.hasSyncedLegacyMirror, "successful persist marks hasSyncedLegacyMirror == true")
  }

  // 32. Live-host late callbacks (host reload/identity change, planned restart, forced recovery,
  // runtime checkpoints, UI ready, legacy markBootSuccess) must never pollute the ledger under
  // recoveryShown, recoveryGateLatched, or recoveryCompletedAwaitingRestart.
  private static func testLiveHostLateCallbacksNeverPolluteRecoveryShownOrAwaitingRestartLedger() {
    // Subcase A: Live host enters recoveryShown via foregroundHang at threshold -> late host
    // callbacks before AND after user action must leave persisted ledger untouched.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-live-1",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledInterrupted,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(25.0)
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2), "live host hits hang threshold")
      sm.onDidEnterBackground()
      expect(
        sm.onForegroundIntent() == .showRecovery(reason: "foreground_hang_threshold_reached"),
        "live host transitions to recoveryShown"
      )
      expect(sm.currentRecord.phase == .recoveryShown, "phase is recoveryShown")

      // Snapshot ledger while in recoveryShown.
      let recoveryShownRecord = store.record
      let recoveryShownSaves = store.saveCount
      let recoveryShownGen = sm.runtimeGeneration

      sm.onHostStarted(identity: otaId)
      sm.onHostStarted(identity: builtinId)
      let plannedGen = sm.onPreparePlannedRestart(reason: "late_live_host_ota")
      sm.onRequestForcedRecovery(source: "stale_live_host")
      sm.onBackgroundRuntimeReady(source: "main")
      sm.onBackgroundRuntimeReady(source: "bg")
      sm.onBeginSceneSurfaceInitialization()
      sm.onEndSceneSurfaceInitialization()
      expect(
        !sm.onMainUIReady(generation: recoveryShownGen, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
        "late main_ui_ready rejected under recoveryShown"
      )
      expect(
        !sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true, observedGeneration: recoveryShownGen),
        "late legacy markBootSuccess rejected under recoveryShown"
      )
      expect(plannedGen == recoveryShownGen, "planned restart does not bump generation under recoveryShown")
      expect(store.record == recoveryShownRecord, "recoveryShown persisted ledger unchanged by live host callbacks")
      expect(store.saveCount == recoveryShownSaves, "no ledger writes while in recoveryShown")
      expect(sm.currentRecord.phase == .recoveryShown, "phase remains recoveryShown")

      // User completes recovery action (tryAgain) -> awaiting restart.
      expect(sm.onRecoveryUserAction(.tryAgain), "user tryAgain succeeds")
      expect(sm.recoveryCompletedAwaitingRestart, "awaiting restart latched")
      let afterActionRecord = store.record
      let afterActionSaves = store.saveCount
      let afterActionGen = sm.runtimeGeneration

      // Late live-host callbacks after user recovery action must NEVER pollute ledger.
      sm.onHostStarted(identity: otaId)
      sm.onHostStarted(identity: builtinId)
      let plannedAfterActionGen = sm.onPreparePlannedRestart(reason: "late_live_host_reload")
      sm.onRequestForcedRecovery(source: "stale_live_host")
      sm.onBackgroundRuntimeReady(source: "main")
      sm.onBackgroundRuntimeReady(source: "bg")
      sm.onBeginSceneSurfaceInitialization()
      sm.onEndSceneSurfaceInitialization()
      expect(
        !sm.onMainUIReady(generation: afterActionGen, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
        "late main_ui_ready rejected under awaiting restart"
      )
      expect(
        !sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true, observedGeneration: afterActionGen),
        "late legacy markBootSuccess rejected under awaiting restart"
      )
      expect(
        sm.onForegroundActive(hasValidLayoutSurface: true) == .showRecovery(reason: "recovery_awaiting_restart"),
        "foregroundActive stays in recovery_awaiting_restart"
      )
      expect(plannedAfterActionGen == afterActionGen, "planned restart ignored under awaiting restart")
      expect(store.record == afterActionRecord, "post-action persisted ledger untouched by late live host callbacks")
      expect(store.saveCount == afterActionSaves, "zero extra ledger writes after recovery action")
      expect(sm.currentRecord.phase == .interrupted, "phase remains interrupted after user action")
      expect(sm.currentRecord.confirmedFailureCount == 0, "count remains 0 after user action")
      expect(sm.currentRecord.forcedRecovery == false, "forcedRecovery remains false after user action")
      expect(sm.currentRecord.lastOutcome == .userTryAgain, "lastOutcome remains userTryAgain")
    }

    // Subcase B: Repro matching RecoveryLateCallbackRepro (forced recovery requested on live host
    // -> user action -> late host identity change & forced recovery).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      sm.onRequestForcedRecovery(source: "fixture")
      expect(sm.onRecoveryUserAction(.autoRepair), "autoRepair action succeeds")
      let saved = store.record
      let saves = store.saveCount

      sm.onHostStarted(identity: otaId)
      sm.onRequestForcedRecovery(source: "stale_live_host")
      _ = sm.onPreparePlannedRestart(reason: "stale_live_host")
      expect(store.record == saved, "late host identity/forced/planned callbacks do not alter autoRepair record")
      expect(store.saveCount == saves, "no extra saves after autoRepair")
      expect(sm.currentRecord.forcedRecovery == false, "forcedRecovery stays false")
      expect(sm.currentRecord.lastOutcome == .userAutoRepair, "lastOutcome stays userAutoRepair")
    }

    // Subcase C: recoveryGateLatched on launch ignores late callbacks before foreground resolution.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-latched",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 2,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundAbnormalExit,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, clock: clock)
      let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(launch.shouldLatchRecoveryGate, "latched at launch")
      let latchedRecord = store.record
      let latchedSaves = store.saveCount

      sm.onHostStarted(identity: otaId)
      _ = sm.onPreparePlannedRestart(reason: "latched_host")
      sm.onRequestForcedRecovery(source: "latched_host")
      expect(store.record == latchedRecord, "latched recovery gate ignores late host/planned/forced callbacks")
      expect(store.saveCount == latchedSaves, "no extra saves while recovery gate latched")
    }
  }

  // 33. P1-2: When UI is already ready (inside 5s stability window) and the process crossed
  // the 25s hang boundary at threshold, background -> foreground interruption must NOT promote
  // the working app to recoveryShown; it resumes a fresh 5s stability window and heals to healthy.
  private static func testSlowFirstLayoutReadyAtThresholdResumesStabilityAfterBackgroundForeground() {
    // Subcase A: Prior count=1 -> layout at t=22s -> hang at t=25s (count=2, at threshold) ->
    // background at t=26s -> foreground at t=28s -> proceeds normally and heals after fresh 5s.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-p1-2",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledInterrupted,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(22.0)
      expect(
        sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
        "slow first layout accepted at t=22s"
      )
      clock.advance(3.0) // t=25s
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "reaches threshold count=2 at t=25s"
      )
      clock.advance(1.0) // t=26s (still inside 5s stability window)
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .foregroundHang, "background keeps foregroundHang")

      clock.advance(2.0) // t=28s
      expect(
        sm.onForegroundIntent() == .proceedNormal,
        "returning to foreground with already-ready UI must NOT promote to recoveryShown"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "phase stays foregroundHang until fresh 5s completes")
      expect(
        sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal,
        "foregroundActive proceeds normally"
      )
      clock.advance(4.0) // t=32s
      expect(
        sm.evaluateTimers() == .pending(nextCheckAfterSeconds: 1.0),
        "requires full fresh 5s stability after background/foreground interruption"
      )
      clock.advance(1.0) // t=33s
      expect(sm.evaluateTimers() == .becameHealthy, "heals to healthy after fresh 5s stability")
      expect(sm.currentRecord.phase == .healthy, "phase becomes healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "count cleared to 0")
    }

    // Subcase B: If a host reload invalidated UI readiness before background/foreground at threshold,
    // returning to foreground still promotes to recoveryShown.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-p1-2-reload",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledInterrupted,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(22.0)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer")
      clock.advance(3.0) // t=25s
      expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2), "hang at threshold")
      sm.onHostStarted(identity: builtinId) // invalidates UI readiness
      sm.onDidEnterBackground()
      expect(
        sm.onForegroundIntent() == .showRecovery(reason: "foreground_hang_threshold_reached"),
        "without current-generation UI readiness, returning to foreground promotes to recoveryShown"
      )
    }
  }

  // 34. P1 Travel Mode privacy & recovery ordering:
  // `onRecoveryUserAction` clears stale pending Travel Mode launch epoch metadata FIRST
  // (never touching Travel Mode control/verifier) before writing recoveryAction or resetting
  // the ledger; failure preserves recovery state and ledger so user can retry idempotently.
  private static func testRecoveryUserActionClearsPendingLaunchEpochFirstWithFailurePreservationAndRetry() {
    // Subcase A & B: Both `.tryAgain` (Not Now) and `.autoRepair` (Quick Fix) from live
    // foreground-hang threshold `showRecovery` clear pending epoch BEFORE writing action/ledger,
    // and next cold launch boots normally and reaches healthy.
    for (action, expectedOutcome) in [
      (BootRecoveryUserAction.tryAgain, BootRecoveryLastOutcome.userTryAgain),
      (BootRecoveryUserAction.autoRepair, BootRecoveryLastOutcome.userAutoRepair),
    ] {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-hang-threshold",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledInterrupted,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      var clearCalls = 0
      let sm = makeMachine(
        persistence: store,
        clock: clock,
        clearPendingTravelModeLaunchEpoch: {
          clearCalls += 1
          store.operationLog.append("clearPendingTravelModeLaunchEpoch")
          return true
        }
      )
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(25.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "\(action.rawValue): hang reaches threshold"
      )
      sm.onDidEnterBackground()
      expect(
        sm.onForegroundIntent() == .showRecovery(reason: "foreground_hang_threshold_reached"),
        "\(action.rawValue): return to hung process shows recovery"
      )
      store.operationLog.removeAll()

      expect(sm.onRecoveryUserAction(action), "\(action.rawValue): action succeeds")
      expect(clearCalls == 1, "\(action.rawValue): pending epoch cleanup called once")
      expect(
        store.operationLog == [
          "clearPendingTravelModeLaunchEpoch",
          "writeRecoveryAction:\(action.rawValue)",
          "saveRecord:interrupted:\(expectedOutcome.rawValue)",
        ],
        "\(action.rawValue): pending epoch cleared BEFORE writeRecoveryAction and saveRecord"
      )
      expect(store.recoveryAction == action.rawValue, "\(action.rawValue): recoveryAction persisted")
      expect(sm.currentRecord.confirmedFailureCount == 0, "\(action.rawValue): failure count reset")
      expect(sm.currentRecord.lastOutcome == expectedOutcome, "\(action.rawValue): outcome recorded")
      expect(sm.recoveryCompletedAwaitingRestart, "\(action.rawValue): awaits restart")

      // Next cold launch boots cleanly without latching recovery and reaches healthy.
      let relaunchSm = makeMachine(persistence: store, clock: clock)
      let relaunch = relaunchSm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(!relaunch.shouldLatchRecoveryGate, "\(action.rawValue): relaunch does not latch recovery")
      expect(relaunch.record.confirmedFailureCount == 0, "\(action.rawValue): relaunch count is 0")
      relaunchSm.onHostStarted(identity: builtinId)
      expect(relaunchSm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "\(action.rawValue): relaunch foreground proceeds")
      expect(
        relaunchSm.onMainUIReady(generation: relaunchSm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "NavigationContainer"),
        "\(action.rawValue): relaunch UI ready accepted"
      )
      clock.advance(5.0)
      expect(relaunchSm.evaluateTimers() == .becameHealthy, "\(action.rawValue): relaunch becomes healthy")
    }

    // Subcase C: If clearing pending launch epoch fails, preserve recovery state & ledger,
    // log fixed message, return false, and succeed cleanly on user retry.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-latched-epoch-fail",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 2,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundAbnormalExit,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      var shouldSucceedClear = false
      var clearCalls = 0
      var logs: [String] = []
      let sm = makeMachine(
        persistence: store,
        clock: clock,
        clearPendingTravelModeLaunchEpoch: {
          clearCalls += 1
          store.operationLog.append("clearPendingTravelModeLaunchEpoch:\(shouldSucceedClear)")
          return shouldSucceedClear
        },
        logs: &logs
      )
      let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(launch.shouldLatchRecoveryGate, "epoch-fail: recovery gate latched")
      expect(sm.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "epoch-fail: recovery shown")
      let recordBefore = store.record
      let savesBefore = store.saveCount
      store.operationLog.removeAll()

      expect(!sm.onRecoveryUserAction(.autoRepair), "epoch-fail: returns false when epoch cleanup fails")
      expect(clearCalls == 1, "epoch-fail: attempted epoch cleanup")
      expect(store.operationLog == ["clearPendingTravelModeLaunchEpoch:false"], "epoch-fail: no writeRecoveryAction or saveRecord executed")
      expect(store.recoveryAction == nil, "epoch-fail: recoveryAction not written")
      expect(store.record == recordBefore, "epoch-fail: persisted ledger untouched")
      expect(store.saveCount == savesBefore, "epoch-fail: no ledger save performed")
      expect(sm.currentRecord.phase == .recoveryShown, "epoch-fail: phase remains recoveryShown")
      expect(sm.currentRecord.confirmedFailureCount == 2, "epoch-fail: failure count preserved")
      expect(!sm.recoveryCompletedAwaitingRestart, "epoch-fail: not awaiting restart")
      expect(sm.shouldHoldRecoveryWindow, "epoch-fail: recovery window still held")
      expect(
        logs.contains("recovery_user_action failed: clear_pending_travel_mode_epoch_failed action=auto_repair"),
        "epoch-fail: logs fixed non-sensitive failure line"
      )

      // Retry succeeds once pending epoch cleanup succeeds.
      shouldSucceedClear = true
      store.operationLog.removeAll()
      expect(sm.onRecoveryUserAction(.autoRepair), "epoch-fail retry: succeeds")
      expect(clearCalls == 2, "epoch-fail retry: epoch cleanup called again")
      expect(
        store.operationLog == [
          "clearPendingTravelModeLaunchEpoch:true",
          "writeRecoveryAction:auto_repair",
          "saveRecord:interrupted:userAutoRepair",
        ],
        "epoch-fail retry: strict order preserved on retry"
      )
      expect(sm.recoveryCompletedAwaitingRestart, "epoch-fail retry: now awaiting restart")
    }

    // Subcase D: If saveRecord fails after pending epoch cleanup succeeded, rollback preserves
    // recovery state and a subsequent retry is idempotent and commits cleanly.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "prev-save-fail-retry",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 2,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundAbnormalExit,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      var pendingEpochCleared = false
      var clearCalls = 0
      let sm = makeMachine(
        persistence: store,
        clock: clock,
        clearPendingTravelModeLaunchEpoch: {
          clearCalls += 1
          pendingEpochCleared = true
          store.operationLog.append("clearPendingTravelModeLaunchEpoch")
          return true
        }
      )
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(sm.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "save-fail: recovery shown")

      store.recoveryAction = BootRecoveryUserAction.autoRepair.rawValue
      store.saveRecordShouldSucceed = false
      store.operationLog.removeAll()
      expect(!sm.onRecoveryUserAction(.tryAgain), "save-fail: returns false when saveRecord fails")
      expect(pendingEpochCleared && clearCalls == 1, "save-fail: epoch cleanup ran first")
      expect(
        store.recoveryAction == BootRecoveryUserAction.autoRepair.rawValue,
        "save-fail: restores pre-existing recoveryAction instead of clearing it"
      )
      expect(sm.currentRecord.phase == .recoveryShown, "save-fail: phase rolled back to recoveryShown")
      expect(!sm.recoveryCompletedAwaitingRestart, "save-fail: awaiting restart rolled back")

      // Retry after storage recovers: idempotent epoch cleanup + commit succeeds.
      store.saveRecordShouldSucceed = true
      store.operationLog.removeAll()
      expect(sm.onRecoveryUserAction(.tryAgain), "save-fail retry: succeeds idempotently")
      expect(clearCalls == 2, "save-fail retry: idempotent epoch cleanup runs again")
      expect(
        store.operationLog == [
          "clearPendingTravelModeLaunchEpoch",
          "writeRecoveryAction:try_again",
          "saveRecord:interrupted:userTryAgain",
        ],
        "save-fail retry: strict order preserved"
      )
      expect(store.recoveryAction == "try_again", "save-fail retry: recoveryAction persisted")
      expect(sm.currentRecord.confirmedFailureCount == 0, "save-fail retry: count reset to 0")
      expect(sm.recoveryCompletedAwaitingRestart, "save-fail retry: awaiting restart")
    }
  }

  // 35. Same-bundle host reload from .healthy / .backgroundReady re-arms the runtime
  //     generation boundary in both foreground-active and offscreen states while preserving
  //     confirmedFailureCount and forcedRecovery.
  private static func testSameBundleReloadReArmsHealthyAndBackgroundReadyActiveAndOffscreen() {
    // Subcase A: Active reload from .healthy -> .foregroundBooting with fresh hang timer & crash accounting.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "TabNavigator")
      clock.advance(5.0)
      expect(sm.evaluateTimers() == .becameHealthy, "healthy-active-reload: reached healthy")

      let genBefore = sm.runtimeGeneration
      sm.onHostStarted(identity: builtinId) // same-bundle reload while active
      expect(sm.runtimeGeneration == genBefore + 1, "healthy-active-reload: generation incremented")
      expect(sm.currentRecord.phase == .foregroundBooting, "healthy-active-reload: re-armed to foregroundBooting")
      expect(!sm.currentRecord.attemptSettled, "healthy-active-reload: attemptSettled reset to false")
      expect(store.record?.phase == .foregroundBooting, "healthy-active-reload: persisted foregroundBooting")

      // If reloaded host hangs for 25s, hang timer MUST fire and increment count.
      clock.advance(25.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "healthy-active-reload: reloaded host hangs and counts +1"
      )
    }

    // Subcase B: Active reload from .healthy followed by immediate abnormal crash settles +1 on next launch.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      _ = sm.onMainUIReady(generation: sm.runtimeGeneration, hasJSLayout: true, hasNativeWindowSurface: true, source: "TabNavigator")
      clock.advance(5.0)
      expect(sm.evaluateTimers() == .becameHealthy, "healthy-crash-reload: reached healthy")
      sm.onHostStarted(identity: builtinId)
      expect(sm.currentRecord.phase == .foregroundBooting && !sm.currentRecord.attemptSettled, "healthy-crash-reload: armed")

      let smNext = makeMachine(persistence: store, clock: clock)
      let launch = smNext.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(launch.record.confirmedFailureCount == 1, "healthy-crash-reload: abnormal exit after reload counts +1")
      expect(launch.record.lastOutcome == .settledForegroundAbnormalExit, "healthy-crash-reload: settled as foreground abnormal exit")
    }

    // Subcase C: Offscreen reload from .healthy and .backgroundReady -> .initializing preserving count & forcedRecovery.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "seed-1",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledInterrupted,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      sm.onBackgroundRuntimeReady(source: "main")
      sm.onBackgroundRuntimeReady(source: "bg")
      expect(sm.currentRecord.phase == .backgroundReady, "offscreen-reload: reached backgroundReady")
      expect(sm.currentRecord.confirmedFailureCount == 1, "offscreen-reload: count preserved at 1")

      // Same-bundle offscreen reload re-arms to .initializing while preserving count=1.
      sm.onHostStarted(identity: builtinId)
      expect(sm.currentRecord.phase == .initializing, "offscreen-reload: backgroundReady -> initializing")
      expect(!sm.currentRecord.attemptSettled, "offscreen-reload: attemptSettled reset to false")
      expect(sm.currentRecord.confirmedFailureCount == 1, "offscreen-reload: count preserved")

      // Confirmed native crash during reloaded offscreen init settles +1 -> threshold=2!
      let smNext = makeMachine(persistence: store, clock: clock)
      let launch = smNext.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(launch.record.confirmedFailureCount == 2, "offscreen-reload: early crash after reload counts +1 to 2")
      expect(launch.shouldLatchRecoveryGate, "offscreen-reload: reaches threshold and latches recovery")
    }
  }

  // 36. Legacy OTA offscreen markBootSuccess persists .backgroundReady neutral phase
  //     (preserving confirmedFailureCount & forcedRecovery), respects scene-init deferral,
  //     rejects stale generations, and prevents background crashes from rolling back OTA.
  private static func testLegacyOffscreenNeutralPhaseSceneInitDeferAndCrashAccounting() {
    // Subcase A: Offscreen legacy markBootSuccess on OTA with 1 prior failure persists .backgroundReady;
    // subsequent confirmed background crash settles +0 and does NOT roll back OTA.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      store.record = BootRecoveryRecord(
        launchToken: "ota-fail-1",
        nativeAppVersion: otaId.nativeAppVersion,
        nativeBuildNumber: otaId.nativeBuildNumber,
        bundleIdentity: otaId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundAbnormalExit,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, ota: ota, clock: clock)
      _ = sm.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: otaId)
      expect(sm.currentRecord.phase == .initializing, "legacy-ota-neutral: starts in initializing")

      let activeAccepted = sm.onLegacyMarkBootSuccessObserved(
        hasValidLayoutSurface: false,
        observedGeneration: sm.runtimeGeneration
      )
      expect(!activeAccepted, "legacy-ota-neutral: offscreen does not start active stability window")
      expect(sm.currentRecord.phase == .backgroundReady, "legacy-ota-neutral: persisted backgroundReady neutral phase")
      expect(store.record?.phase == .backgroundReady, "legacy-ota-neutral: backgroundReady persisted to store")
      expect(sm.currentRecord.confirmedFailureCount == 1, "legacy-ota-neutral: preserves confirmedFailureCount")
      expect(store.legacyFailCount >= 1, "legacy-ota-neutral: keeps compatibility mirror >= 1")

      // Later background crash with confirmed Sentry evidence must settle +0 and NOT roll back OTA.
      let smNext = makeMachine(persistence: store, ota: ota, clock: clock)
      let launch = smNext.onProcessLaunch(identity: otaId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(launch.record.confirmedFailureCount == 1, "legacy-ota-neutral: background crash settles +0")
      expect(launch.record.lastOutcome == .settledBackgroundNeutral, "legacy-ota-neutral: neutral outcome")
      expect(launch.rolledBackOtaBundleVersion == nil && ota.clearCalls == 0, "legacy-ota-neutral: OTA NOT rolled back")
    }

    // Subcase B: Scene-surface init defers legacy .initializing -> .backgroundReady until end checkpoint;
    // stale generation rejected during .initializing.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: otaId)

      // Stale generation must NOT transition to backgroundReady.
      let staleGen = sm.runtimeGeneration
      sm.onHostStarted(identity: otaId)
      _ = sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: false, observedGeneration: staleGen)
      expect(sm.currentRecord.phase == .initializing, "legacy-scene-defer: stale generation keeps initializing")

      // During scene surface init, legacy completion defers transition until end checkpoint.
      sm.onBeginSceneSurfaceInitialization()
      _ = sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: false, observedGeneration: sm.runtimeGeneration)
      expect(sm.currentRecord.phase == .initializing, "legacy-scene-defer: stays initializing while scene surface init active")
      sm.onEndSceneSurfaceInitialization()
      expect(sm.currentRecord.phase == .backgroundReady, "legacy-scene-defer: transitions to backgroundReady after scene surface init ends")
      expect(store.record?.phase == .backgroundReady, "legacy-scene-defer: persisted backgroundReady on end")
    }
  }

  // 37. Deferred Quick Fix (`auto_repair`) cold-start OTA cleanup is authorized by the
  //     backup-excluded ledger's durable `.userAutoRepair` / `.autoRepairOtaCleanupFailed`
  //     outcome (single `loadRecord`), runs BEFORE identity resolution, runs even if BG
  //     already consumed prefs action, ignores prefs-only backup restore, runs only ONCE
  //     across repeated Travel Mode launches, latches/retries on failure, and bypasses harness.
  private static func testDeferredAutoRepairColdStartCleanupOrderingFailureRetryAndHarnessIsolation() {
    // Subcase A: Durable `.userAutoRepair` runs cleanup BEFORE resolveIdentity (single loadRecord),
    // and repeated Travel Mode launches (where prefs action stays set) only run cleanup ONCE.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      var activeOtaPresent = true
      var order: [String] = []
      ota.onDeferredCleanup = {
        order.append("deferredCleanup")
        activeOtaPresent = false
      }
      store.recoveryAction = BootRecoveryUserAction.autoRepair.rawValue
      store.record = BootRecoveryRecord(
        launchToken: "prev-ota-repair",
        nativeAppVersion: otaId.nativeAppVersion,
        nativeBuildNumber: otaId.nativeBuildNumber,
        bundleIdentity: otaId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 0,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: clock.epochMs
      )

      let sm = makeMachine(persistence: store, ota: ota, clock: clock)
      let launch = sm.onProcessLaunch(
        resolveIdentity: {
          order.append("resolveIdentity:\(activeOtaPresent ? "ota" : "builtin")")
          return activeOtaPresent ? otaId : builtinId
        },
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(store.loadCount == 1, "deferred-repair: loads durable ledger once")
      expect(order == ["deferredCleanup", "resolveIdentity:builtin"], "deferred-repair: cleanup runs BEFORE identity resolution")
      expect(!launch.shouldLatchRecoveryGate, "deferred-repair: boots cleanly on builtin")
      expect(launch.record.bundleIdentity == builtinId.bundleIdentity, "deferred-repair: resolved builtin identity")
      expect(store.recoveryAction == BootRecoveryUserAction.autoRepair.rawValue, "deferred-repair: prefs intent preserved for BG JS")

      // Travel Mode BG deferral across multiple launches: prefs action remains set, but native cleanup runs ONLY ONCE.
      for _ in 1...2 {
        let smTravel = makeMachine(persistence: store, ota: ota, clock: clock)
        let travelLaunch = smTravel.onProcessLaunch(
          resolveIdentity: { builtinId },
          crashEvidence: .noNativeCrash,
          isHarnessMode: false
        )
        expect(!travelLaunch.shouldLatchRecoveryGate, "deferred-repair travel-defer: proceeds cleanly")
      }
      expect(ota.deferredCleanupCalls == 1, "deferred-repair travel-defer: native cleanup runs only once across launches")
      expect(store.recoveryAction == BootRecoveryUserAction.autoRepair.rawValue, "deferred-repair travel-defer: prefs intent untouched")
    }

    // Subcase B: Live BG already consumed UserDefaults `recoveryAction` before cold launch ->
    // durable `.userAutoRepair` ledger STILL authorizes and executes native OTA cleanup.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      store.recoveryAction = nil // already consumed by live BG
      store.record = BootRecoveryRecord(
        launchToken: "bg-consumed-prefs",
        nativeAppVersion: otaId.nativeAppVersion,
        nativeBuildNumber: otaId.nativeBuildNumber,
        bundleIdentity: otaId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 0,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      let sm = makeMachine(persistence: store, ota: ota, clock: clock)
      let launch = sm.onProcessLaunch(
        resolveIdentity: { ota.deferredCleanupCalls > 0 ? builtinId : otaId },
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(ota.deferredCleanupCalls == 1, "bg-consumed-prefs: durable ledger still runs native OTA cleanup")
      expect(!launch.shouldLatchRecoveryGate && launch.record.bundleIdentity == builtinId.bundleIdentity, "bg-consumed-prefs: boots on builtin")
    }

    // Subcase C: Prefs-only `auto_repair` (e.g. iOS backup restore with no backup-excluded ledger)
    // must NOT trigger native OTA cleanup.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      store.recoveryAction = BootRecoveryUserAction.autoRepair.rawValue
      store.record = nil
      let sm = makeMachine(persistence: store, ota: ota, clock: clock)
      let launch = sm.onProcessLaunch(
        resolveIdentity: { otaId },
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(ota.deferredCleanupCalls == 0, "prefs-only-backup: must NOT trigger native OTA cleanup")
      expect(!launch.shouldLatchRecoveryGate && launch.record.bundleIdentity == otaId.bundleIdentity, "prefs-only-backup: preserves active OTA")
    }

    // Subcase D: Cleanup failure latches recovery with `.autoRepairOtaCleanupFailed` and recovers on retry.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      ota.deferredCleanupShouldSucceed = false
      store.recoveryAction = BootRecoveryUserAction.autoRepair.rawValue
      store.record = BootRecoveryRecord(
        launchToken: "prev-repair-fail",
        nativeAppVersion: otaId.nativeAppVersion,
        nativeBuildNumber: otaId.nativeBuildNumber,
        bundleIdentity: otaId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 0,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: clock.epochMs
      )

      let smFail = makeMachine(persistence: store, ota: ota, clock: clock)
      let failLaunch = smFail.onProcessLaunch(
        resolveIdentity: { otaId },
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(failLaunch.shouldLatchRecoveryGate, "deferred-repair-fail: latches recovery gate before host")
      expect(failLaunch.record.lastOutcome == .autoRepairOtaCleanupFailed, "deferred-repair-fail: persists cleanupFailed outcome")
      expect(
        smFail.onForegroundIntent() == .showRecovery(reason: "deferred_auto_repair_failed"),
        "deferred-repair-fail: foreground shows recovery with deferred_auto_repair_failed"
      )

      // Next cold launch sees durable `.autoRepairOtaCleanupFailed`, retries cleanup, and boots cleanly on builtin.
      ota.deferredCleanupShouldSucceed = true
      let smRetry = makeMachine(persistence: store, ota: ota, clock: clock)
      let retryLaunch = smRetry.onProcessLaunch(
        resolveIdentity: { builtinId },
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(ota.deferredCleanupCalls == 2, "deferred-repair-retry: retried from durable cleanupFailed outcome")
      expect(!retryLaunch.shouldLatchRecoveryGate, "deferred-repair-retry: succeeds and unlatches recovery")
      expect(retryLaunch.record.bundleIdentity == builtinId.bundleIdentity, "deferred-repair-retry: switched to builtin")
    }

    // Subcase E: Harness mode bypasses ledger load & deferred repair, preserving production intent and ledger.
    do {
      let store = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      store.recoveryAction = BootRecoveryUserAction.autoRepair.rawValue
      let prodRecord = BootRecoveryRecord(
        recordRevision: 7,
        launchToken: "prod-ledger",
        nativeAppVersion: otaId.nativeAppVersion,
        nativeBuildNumber: otaId.nativeBuildNumber,
        bundleIdentity: otaId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: clock.epochMs
      )
      store.record = prodRecord

      let smHarness = makeMachine(persistence: store, ota: ota, clock: clock)
      let harnessLaunch = smHarness.onProcessLaunch(
        resolveIdentity: { otaId },
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: true
      )
      expect(!harnessLaunch.shouldLatchRecoveryGate, "deferred-repair-harness: harness proceeds normally")
      expect(store.loadCount == 0 && ota.deferredCleanupCalls == 0, "deferred-repair-harness: skips loadRecord & cleanup")
      expect(store.recoveryAction == BootRecoveryUserAction.autoRepair.rawValue, "deferred-repair-harness: preserves production intent")
      expect(store.record == prodRecord && store.saveCount == 0, "deferred-repair-harness: production ledger untouched")
    }
  }

  // 39. P2 regression: tokenized UI readiness lifetime, revocation, multi-source handoff,
  //     delayed-ready tombstone protection, stale generation, legacy latch compatibility,
  //     and post-healthy bounded release.
  private static func testTokenizedReadinessRevocationMultiSourceTombstonesAndHealthySettlement() {
    // Subcase A: Startup gate (e.g. AppResetStartupGate) lays out, then disappears (<5s) on Retry
    // while check stalls -> must NOT become healthy after >5s, hits foregroundHang at 20s, and
    // a subsequent real UI source must complete a fresh continuous 5s stability window.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1"
        ),
        "gate-revoke: initial startup gate layout accepted"
      )
      expect(sm.hasJSLayoutEvidence && sm.activeMainUIReadyTokens.count == 1, "gate-revoke: 1 active token")

      // Gate stays visible for 3s, then user clicks Retry and gate renders null (<5s).
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundBooting, "gate-revoke: not healthy at 3s")

      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppResetStartupGate#1"),
        "gate-revoke: revoking gate token accepted"
      )
      expect(!sm.hasJSLayoutEvidence && sm.activeMainUIReadyTokens.isEmpty, "gate-revoke: no active readiness left")

      // Even after +6s (total 9s > 5s), stalled Retry check must NOT settle healthy.
      clock.advance(6.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundBooting, "gate-revoke: stalled null gate must NOT become healthy after 5s")

      // Stalling all the way past 25s active foreground time records foregroundHang.
      clock.advance(17.0) // total 26s >= 25s foregroundHangTimeoutSeconds
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 1),
        "gate-revoke: stalled gate eventually records foregroundHang"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "gate-revoke: phase is foregroundHang")

      // Next real UI source appears -> must hold a FULL continuous 5s (not 2s leftover from before).
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#2"
        ),
        "gate-revoke: new real UI source accepted"
      )
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundHang, "gate-revoke: 3s continuous is not enough for new source")
      clock.advance(2.1)
      expect(sm.evaluateTimers() == .becameHealthy, "gate-revoke: full 5s continuous recovers to healthy")
      expect(sm.currentRecord.phase == .healthy && sm.currentRecord.confirmedFailureCount == 0, "gate-revoke: healthy cleared count")
    }

    // Subcase B: Two visible readiness sources hand off without resetting stability timer;
    // revoking the last remaining source resets stability and requires a fresh 5s window.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#10"
        ),
        "two-sources: source A accepted"
      )
      clock.advance(2.0)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#11"
        ),
        "two-sources: source B accepted"
      )
      expect(sm.activeMainUIReadyTokens.count == 2, "two-sources: both tokens active")

      // Revoking source A while source B is still visible MUST preserve the running stability timer.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#10"),
        "two-sources: revoking A accepted"
      )
      expect(sm.activeMainUIReadyTokens.count == 1 && sm.hasJSLayoutEvidence, "two-sources: B remains active")
      clock.advance(2.0) // total 4s since A started
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundBooting, "two-sources: still booting at 4s")

      // Revoking the last active source B MUST reset stability timer.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppStateLock#11"),
        "two-sources: revoking B accepted"
      )
      expect(sm.activeMainUIReadyTokens.isEmpty && !sm.hasJSLayoutEvidence, "two-sources: all sources revoked")

      // Next source C starts a brand new 5s stability window (1.5s is NOT enough despite 4s prior).
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#12"
        ),
        "two-sources: source C accepted"
      )
      clock.advance(1.5)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundBooting, "two-sources: stability reset requires fresh 5s")
      clock.advance(3.6)
      expect(sm.evaluateTimers() == .becameHealthy, "two-sources: source C completes fresh 5s -> healthy")
    }

    // Subcase C: Delayed/out-of-order `onMainUIReady` for a revoked token cannot resurrect readiness
    // (covers main-queue hop / debug delay arriving after revoke), stale generation ready/revoke are
    // rejected, and reload/planned restart clears per-generation tokens & tombstones.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen1 = sm.runtimeGeneration

      // Revoke arrives BEFORE delayed onMainUIReady for the same token (e.g. main-queue/debug delay).
      expect(
        sm.onMainUIReadyRevoked(generation: gen1, sourceToken: "AppResetStartupGate#20"),
        "tombstone: pre-arrival revoke installs tombstone"
      )
      expect(
        !sm.onMainUIReady(
          generation: gen1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#20"
        ),
        "tombstone: delayed ready for revoked token is rejected"
      )
      expect(!sm.hasJSLayoutEvidence && sm.activeMainUIReadyTokens.isEmpty, "tombstone: delayed ready did not resurrect readiness")

      // A newly minted token for a subsequent activation in the same generation succeeds.
      expect(
        sm.onMainUIReady(
          generation: gen1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#21"
        ),
        "tombstone: newly minted token accepted"
      )
      expect(
        sm.onMainUIReadyRevoked(generation: gen1, sourceToken: "AppResetStartupGate#21"),
        "tombstone: revoking active token accepted"
      )
      // Delayed duplicate ready for already-revoked token is also rejected.
      expect(
        !sm.onMainUIReady(
          generation: gen1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#21"
        ),
        "tombstone: late duplicate ready after revoke is rejected"
      )

      // Stale generation ready & revoke are ignored after host reload / planned restart,
      // and per-generation tokens + tombstones are cleared.
      sm.onHostStarted()
      let gen2 = sm.runtimeGeneration
      expect(gen2 == gen1 + 1, "reload: generation incremented")
      expect(sm.activeMainUIReadyTokens.isEmpty && sm.revokedMainUIReadyTokens.isEmpty, "reload: cleared per-generation tokens & tombstones")
      expect(
        !sm.onMainUIReadyRevoked(generation: gen1, sourceToken: "BasicPage#99"),
        "reload: stale generation revoke rejected"
      )
      expect(
        !sm.onMainUIReady(
          generation: gen1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#99"
        ),
        "reload: stale generation ready rejected"
      )
      expect(sm.revokedMainUIReadyTokens.isEmpty, "reload: stale revoke did not add tombstone")

      // Planned restart also clears per-generation state.
      expect(
        sm.onMainUIReady(
          generation: gen2,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#30"
        ),
        "planned-restart: gen2 ready accepted"
      )
      _ = sm.onMainUIReadyRevoked(generation: gen2, sourceToken: "BasicPage#31")
      let gen3 = sm.onPreparePlannedRestart(reason: "test_restart")
      expect(gen3 == gen2 + 1, "planned-restart: generation incremented")
      expect(sm.activeMainUIReadyTokens.isEmpty && sm.revokedMainUIReadyTokens.isEmpty, "planned-restart: cleared tokens & tombstones")
    }

    // Subcase D: Legacy untokenized compatibility & post-healthy settlement releases tokens/tombstones
    // and ignores subsequent navigation ready/revoke signals without un-settling healthy or growing memory.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration

      // Legacy untokenized ready (old JS or legacy_markBootSuccess) stays valid even if a tokenized source revokes.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "legacy_markBootSuccess",
          sourceToken: nil
        ),
        "legacy-compat: untokenized ready accepted"
      )
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#40"
        ),
        "legacy-compat: tokenized ready accepted alongside legacy latch"
      )
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppResetStartupGate#40"),
        "legacy-compat: tokenized revoke accepted"
      )
      expect(sm.hasJSLayoutEvidence, "legacy-compat: untokenized latch preserves readiness")

      clock.advance(5.1)
      expect(sm.evaluateTimers() == .becameHealthy, "healthy-settle: becomes healthy after 5s")
      expect(sm.currentRecord.phase == .healthy, "healthy-settle: phase is healthy")
      expect(
        sm.activeMainUIReadyTokens.isEmpty && sm.revokedMainUIReadyTokens.isEmpty,
        "healthy-settle: releases active tokens and revoked tombstones on healthy"
      )

      // Post-healthy normal page navigation (ready + revoke) is ignored, never revokes healthy,
      // and never accumulates tokens or tombstones.
      for i in 1...10 {
        expect(
          !sm.onMainUIReady(
            generation: gen,
            hasJSLayout: true,
            hasNativeWindowSurface: true,
            source: "BasicPage",
            sourceToken: "BasicPage#post-\(i)"
          ),
          "healthy-settle: post-healthy ready \(i) ignored"
        )
        expect(
          !sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#post-\(i)"),
          "healthy-settle: post-healthy revoke \(i) ignored"
        )
      }
      expect(sm.currentRecord.phase == .healthy, "healthy-settle: remains healthy after post-healthy revokes")
      expect(
        sm.activeMainUIReadyTokens.isEmpty && sm.revokedMainUIReadyTokens.isEmpty,
        "healthy-settle: no unbounded token/tombstone retention after healthy"
      )
    }
  }
}
