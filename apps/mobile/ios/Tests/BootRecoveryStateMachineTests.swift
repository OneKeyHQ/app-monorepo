import Foundation

// Run with:
//   swiftc -parse-as-library \
//     apps/mobile/ios/OneKeyWallet/BootRecoveryKeys.swift \
//     apps/mobile/ios/OneKeyWallet/BootRecoveryStateMachine.swift \
//     apps/mobile/ios/Tests/BootRecoveryStateMachineTests.swift \
//     -o /tmp/BootRecoveryStateMachineTests && /tmp/BootRecoveryStateMachineTests

private final class InMemoryPersistence: BootRecoveryPersistence {
  var record: BootRecoveryRecord?
  var recordLoadResultOverride: BootRecoveryLoadResult<BootRecoveryRecord>?
  var harnessProvenance: BootRecoveryHarnessProvenanceRecord?
  var provenanceLoadResultOverride: BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord>?
  var legacyFailCount: Int = 0
  var legacyAppVersion: String = ""
  var recoveryAction: String?
  var saveRecordShouldSucceed: Bool = true
  var saveHarnessProvenanceShouldSucceed: Bool = true
  var writeRecoveryActionShouldSucceed: Bool = true
  var loadCount: Int = 0
  var saveCount: Int = 0
  var mirrorWriteCount: Int = 0
  var operationLog: [String] = []

  func loadRecord() -> BootRecoveryRecord? {
    loadCount += 1
    return record
  }

  func loadRecordResult() -> BootRecoveryLoadResult<BootRecoveryRecord> {
    if let override = recordLoadResultOverride {
      loadCount += 1
      return override
    }
    if let rec = loadRecord() {
      return .found(rec)
    }
    return .missing
  }

  func saveRecord(_ record: BootRecoveryRecord) -> Bool {
    saveCount += 1
    operationLog.append("saveRecord:\(record.phase.rawValue):\(record.lastOutcome.rawValue)")
    guard saveRecordShouldSucceed else { return false }
    self.record = record
    return true
  }

  func loadHarnessProvenance() -> BootRecoveryHarnessProvenanceRecord? {
    harnessProvenance
  }

  func loadHarnessProvenanceResult() -> BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord> {
    if let override = provenanceLoadResultOverride {
      return override
    }
    if let prov = loadHarnessProvenance() {
      return .found(prov)
    }
    return .missing
  }

  @discardableResult
  func saveHarnessProvenance(_ record: BootRecoveryHarnessProvenanceRecord) -> Bool {
    operationLog.append(
      "saveHarnessProvenance:\(record.productionLaunchToken):\(record.capturedCrashEvidence.rawValue):\(record.isFinalized)"
    )
    guard saveHarnessProvenanceShouldSucceed else { return false }
    self.harnessProvenance = record
    return true
  }

  func clearHarnessProvenance() {
    operationLog.append("clearHarnessProvenance")
    harnessProvenance = nil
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

  private final class LogCollector {
    var lines: [String] = []
  }

  private static func makeMachine(
    persistence: BootRecoveryPersistence,
    ota: MockOtaAdapter = MockOtaAdapter(),
    clock: FakeClock = FakeClock(),
    config: BootRecoveryConfig = .default,
    clearPendingTravelModeLaunchEpoch: @escaping () -> Bool = { true },
    logs: LogCollector? = nil
  ) -> BootRecoveryStateMachine {
    BootRecoveryStateMachine(
      config: config,
      persistence: persistence,
      otaAdapter: ota,
      nowEpochMs: { clock.epochMs },
      monotonicNow: { clock.monotonic },
      makeLaunchToken: { clock.nextToken() },
      clearPendingTravelModeLaunchEpoch: clearPendingTravelModeLaunchEpoch,
      log: { line in logs?.lines.append(line) }
    )
  }

  private static func markCoreRuntimesReady(_ sm: BootRecoveryStateMachine) {
    sm.onBackgroundRuntimeReady(
      source: "main_storage_bootstrap",
      generation: sm.currentRuntimeGeneration(for: "main")
    )
    if sm.config.requiresBackgroundRuntimeCheckpoint {
      sm.onBackgroundRuntimeReady(
        source: "background_entry",
        generation: sm.currentRuntimeGeneration(for: "bg")
      )
    }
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
    testUnifiedNativeReloadWillStartArmsBeforeHostDidStartAndReconcilesOnce()
    testInterruptedOffscreenReloadReArmsInitializingAndCountsConfirmedCrash()
    testEffectiveBundleResolutionStaleOtaMarkerValidOtaAndReloadReconciliation()
    testUIOnlyRestartPreservesRetainedBackgroundReadinessWhileAllOrIdentityChangeClearsIt()
    testDuplicateRecoveryUserActionPreservesFirstCompletedAction()
    try testHarnessSentryPreviousProcessProvenanceSidecarAndEdgeCases()
    testTokenizedStabilityProbeAck()
    testCoreRuntimeCheckpointGenerationBinding()
    testSameBundleReplacementOfSettledForegroundHang()
    testBoundedNavigationHandoffScenarios()
    testSettledHangReentryWithReadyTokenBoundedGraceAndLateAck()
    testHealthyPersistFailureRetainsEvidenceRetriesAndInvalidatesStaleProof()
    testPendingHealthyProofResignBackgroundReactivateAndNoProofControls()
    testPendingHealthyProofInvalidationEdgesFreshHangBudgetAndControls()
    testPlannedRestartDeferredUntilActualHostReplacementAndResponsiveVsHungFailures()
    try testProtectedDataAvailabilityAndUnreadableLedgerHandling()
    testReentryRecoveryGraceResetsOnInactiveInterruptionAndEnforcesContinuousActiveBound()
    testInvalidNativeWindowSurfaceInvalidatesStabilityChallengeAndProof()
    testNeedsNativeWindowSurfaceRecheckConditions()
    testActiveThresholdHangArmsGraceWithoutHomeAndHandlesAckOrBackground()
    testForegroundHangGraceLateValidLayoutRevocationAndBoundedCap()
    testTokenizedNormalUIRequiresRuntimeCheckpointsAndPreservesRecoveryAndLegacy()
    testDeferredSilentRemoteNotificationQueue()
    try testForegroundBootingInactivePersistenceAndSettlement()
    try testMissingLedgerProtectedUserStorageProbeAndDeferral()
    testColdForegroundIntentInactiveMarkerAndSettlementRegressions()
    testActiveSceneConnectionPreflightWatchdogAndCrashAccounting()
    testInteractiveStartupOperationLeaseBoundsAndLifecycle()
    testSettledHealthyTokenFastExitRearmAndPendingPersistRegressions()
    try testNonPurgeableDurableFallbackAndPartialUnavailableLedgerPreservation()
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
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)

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
    let logs = LogCollector()

    let sm1 = makeMachine(persistence: store, clock: clock, logs: logs)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)

    let sm2 = makeMachine(persistence: store, clock: clock, logs: logs)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 0, "uncertain initializing exit must not increment")
    expect(l2.record.lastOutcome == .settledUncertainExit, "must record uncertain exit outcome")
    expect(logs.lines.contains { $0.contains("uncertain_exit") }, "must log uncertain exit explicitly")
  }

  // 9. Foreground abnormal exit (crash/watchdog/kill before UI ready) counts +1 even without Sentry.
  private static func testForegroundAbnormalExitReachesThresholdEvenWithoutSentry() {
    let store = InMemoryPersistence()
    let clock = FakeClock()

    let sm1 = makeMachine(persistence: store, clock: clock)
    _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    _ = sm1.onForegroundIntent()
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)

    let sm2 = makeMachine(persistence: store, clock: clock)
    let l2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: false)
    expect(l2.record.confirmedFailureCount == 1, "fg crash 1 -> count 1")
    _ = sm2.onForegroundIntent()
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = smA.onForegroundIntent()
    _ = smA.onForegroundActive(hasValidLayoutSurface: true) // crash #1 -> count 1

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

  // 13. Planned restart (`appRestart`) defers generation bump until actual host replacement,
  //     then rejects stale JS UI callbacks without double-bumping.
  private static func testStaleGenerationRejectedAfterPlannedRestart() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    let oldGen = sm.runtimeGeneration
    let restartGen = sm.onPreparePlannedRestart(reason: "language_switch")
    expect(restartGen == oldGen, "planned restart defers generation bump until actual host replacement")
    expect(sm.currentRecord.phase == .foregroundBooting, "planned restart preserves active foreground attempt until reload actually starts")

    // Actual reload starts and finishes in foreground (bumps generation once at replacement boundary)
    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): language_switch")
    expect(sm.runtimeGeneration == oldGen + 1, "actual reload-start bumps generation once")
    sm.onHostStarted(identity: builtinId)
    let activeGen = sm.runtimeGeneration
    expect(activeGen == oldGen + 1, "hostDidStart reconciles without double-bumping generation")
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
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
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
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
    let sm2 = makeMachine(persistence: store, clock: clock)
    _ = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm2.onForegroundIntent()
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = sm4.onForegroundActive(hasValidLayoutSurface: true)
    let sm5 = makeMachine(persistence: store, clock: clock)
    _ = sm5.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm5.onForegroundIntent()
    _ = sm5.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = sm1.onForegroundActive(hasValidLayoutSurface: true)

    // OTA crash 2
    let sm2 = makeMachine(persistence: store, ota: ota, clock: clock)
    _ = sm2.onProcessLaunch(identity: otaId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    _ = sm2.onForegroundIntent()
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)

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
    _ = sm3.onForegroundActive(hasValidLayoutSurface: true)

    let sm4 = makeMachine(persistence: store, ota: ota, clock: clock)
    let l4 = sm4.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(l4.record.confirmedFailureCount == 1 && !l4.shouldLatchRecoveryGate, "builtin crash 1 -> count 1")
    _ = sm4.onForegroundIntent()
    _ = sm4.onForegroundActive(hasValidLayoutSurface: true)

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
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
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
    let logs = LogCollector()

    let sm = makeMachine(persistence: store, clock: clock, logs: logs)
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(!launch.shouldLatchRecoveryGate && launch.record.confirmedFailureCount == 0, "v1 count discarded")
    expect(launch.record.lastOutcome == .migratedFromV1, "recorded migratedFromV1")
    expect(logs.lines.contains { $0.contains("migrate_v1") }, "diagnostic log emitted for v1 migration")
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
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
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
      .appendingPathComponent("Library", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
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
    expect(FileManager.default.fileExists(atPath: fallbackURL.path), "non-purgeable fallback state-v2.json written atomically")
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

    // Subcase D: Host reload at t=26s invalidates UI readiness, preserves hang count (no double count),
    // and rearms fresh unsettled foregroundBooting with a new active hang timer.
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
      expect(sm.currentRecord.phase == .foregroundBooting, "host reload rearms foregroundBooting from foregroundHang")
      expect(sm.currentRecord.attemptSettled == false, "host reload rearms unsettled attempt")
      expect(sm.currentRecord.confirmedFailureCount == 1, "host reload does not clear or double-count")
      if case .pending(let nextDelay) = sm.evaluateTimers() {
        expect(nextDelay >= 24.9 && nextDelay <= 25.1, "host reload clears prior stability and arms fresh hang timer")
      } else {
        expect(false, "host reload expected pending hang timer for new attempt")
      }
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
      .appendingPathComponent("Library", isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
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
    expect(fallbackDirValues.isExcludedFromBackup == true, "fallback OneKeyBootRecoveryFallback directory excluded from backup")
    expect(fallbackFileValues.isExcludedFromBackup == true, "fallback state-v2.json excluded from backup")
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
      sm.onHostStarted(identity: builtinId) // same-bundle replacement rearms fresh unsettled attempt
      expect(sm.currentRecord.phase == .foregroundBooting, "host reload rearms foregroundBooting from threshold hang")
      expect(sm.currentRecord.confirmedFailureCount == 2, "host reload preserves threshold count=2")
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .interrupted, "backgrounding rearmed attempt transitions to interrupted")
      expect(
        sm.onForegroundIntent() == .proceedNormal,
        "returning to foreground resumes fresh rearmed attempt normally"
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
      let logs = LogCollector()
      let sm = makeMachine(
        persistence: store,
        clock: clock,
        clearPendingTravelModeLaunchEpoch: {
          clearCalls += 1
          store.operationLog.append("clearPendingTravelModeLaunchEpoch:\(shouldSucceedClear)")
          return shouldSucceedClear
        },
        logs: logs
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
        logs.lines.contains("recovery_user_action failed: clear_pending_travel_mode_epoch_failed action=auto_repair"),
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
      markCoreRuntimesReady(sm)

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
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundHang, "gate-revoke: tokenized 5s issues probe and waits for ACK")
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "gate-revoke: stability challenge issued after 5s")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#2",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "gate-revoke: valid ACK recovers from foregroundHang to healthy"
      )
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
      markCoreRuntimesReady(sm)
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
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundBooting, "two-sources: tokenized 5s issues probe before healthy")
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "two-sources: stability challenge issued for source C")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#12",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "two-sources: valid ACK for source C -> healthy"
      )
      expect(sm.currentRecord.phase == .healthy, "two-sources: phase is healthy after ACK")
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

      // Planned restart preserves live gen2 readiness until actual reload-start,
      // then actual host replacement increments generation once and clears tokens & tombstones.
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
      let genAfterPrepare = sm.onPreparePlannedRestart(reason: "test_restart")
      expect(genAfterPrepare == gen2, "planned-restart: generation unchanged before actual reload")
      expect(
        sm.activeMainUIReadyTokens["BasicPage#30"] == "BasicPage" &&
        sm.revokedMainUIReadyTokens.contains("BasicPage#31"),
        "planned-restart: preserves active tokens & tombstones before actual reload"
      )
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): test_restart")
      expect(sm.runtimeGeneration == gen2 + 1, "planned-restart: actual reload-start increments generation")
      expect(sm.activeMainUIReadyTokens.isEmpty && sm.revokedMainUIReadyTokens.isEmpty, "planned-restart: actual reload clears tokens & tombstones")
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == gen2 + 1, "planned-restart: hostDidStart reconciles without double-bumping")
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

  // 40. Unified native reload-start checkpoint arms foregroundBooting + timer before hostDidStart,
  //     and hostDidStart reconciles once without double-bumping runtimeGeneration.
  private static func testUnifiedNativeReloadWillStartArmsBeforeHostDidStartAndReconcilesOnce() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted(identity: builtinId)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    expect(sm.onMainUIReady(generation: sm.runtimeGeneration, hasValidLayoutSurface: true, source: "BasicPage"), "initial ready")
    clock.advance(5.0)
    expect(sm.evaluateTimers() == .becameHealthy, "initial launch becomes healthy")
    expect(sm.runtimeGeneration == 1, "initial gen is 1")

    // Planned restart preserves generation until native RCTTriggerReloadCommandNotification fires before hostDidStart.
    let genAfterPrepare = sm.onPreparePlannedRestart(reason: "setting.language", mode: .ui)
    expect(genAfterPrepare == 1, "preparePlannedRestart defers generation bump until actual reload-start")

    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): setting.language")
    expect(sm.runtimeGeneration == 2, "reloadWillStart bumps generation once at actual replacement boundary")
    expect(sm.currentRecord.phase == .foregroundBooting, "reloadWillStart arms foregroundBooting before hostDidStart")
    expect(!sm.currentRecord.attemptSettled, "reloadWillStart marks attempt unsettled before bundle load")
    expect(store.record?.phase == .foregroundBooting && store.record?.attemptSettled == false, "persisted before bundle load")

    // Hang before hostDidStart is detected by the armed 25s timer.
    clock.advance(25.0)
    expect(sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "pre-hostDidStart hang detected")

    // Fresh reload: prepare -> reloadWillStart bumps once -> hostDidStart reconciles without double-bumping.
    let sm2 = makeMachine(persistence: InMemoryPersistence(), clock: clock)
    _ = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm2.onHostStarted(identity: builtinId)
    _ = sm2.onForegroundActive(hasValidLayoutSurface: true)
    let genBeforeReload = sm2.onPreparePlannedRestart(reason: "ota.install", mode: .all)
    expect(genBeforeReload == 1, "sm2: preparePlannedRestart keeps gen 1")
    sm2.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): ota.install")
    let genBeforeHostStart = sm2.runtimeGeneration
    expect(genBeforeHostStart == 2, "sm2: reloadWillStart bumps gen to 2")
    sm2.onHostStarted(identity: builtinId)
    expect(sm2.runtimeGeneration == genBeforeHostStart, "hostDidStart reconciles armed reload without double generation bump")

    // Aborted planned restart (reload never fires) must NOT silence foreground hang monitoring.
    let sm3 = makeMachine(persistence: InMemoryPersistence(), clock: clock)
    _ = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm3.onHostStarted(identity: builtinId)
    _ = sm3.onForegroundActive(hasValidLayoutSurface: true)
    clock.advance(10.0)
    _ = sm3.onPreparePlannedRestart(reason: "aborted_restart", mode: .ui)
    expect(sm3.currentRecord.phase == .foregroundBooting && !sm3.currentRecord.attemptSettled, "aborted prepare keeps foregroundBooting active")
    clock.advance(15.0)
    expect(sm3.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1), "aborted planned restart still detects foreground hang at 25s")
  }

  // 41. Offscreen reload from .interrupted re-arms .initializing (preserving count) so a confirmed crash counts.
  private static func testInterruptedOffscreenReloadReArmsInitializingAndCountsConfirmedCrash() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted(identity: builtinId)
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    sm.onDidEnterBackground()
    expect(sm.currentRecord.phase == .interrupted && sm.currentRecord.attemptSettled, "backgrounded into interrupted")

    // Offscreen reload via onHostReloadWillStart re-arms .initializing.
    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): ota")
    expect(sm.currentRecord.phase == .initializing, "offscreen reload from interrupted re-arms initializing")
    expect(!sm.currentRecord.attemptSettled, "attempt unsettled after offscreen reload")
    expect(sm.currentRecord.confirmedFailureCount == 0, "failure count preserved")

    // Subsequent Sentry-confirmed crash counts +1.
    let smNext = makeMachine(persistence: store, clock: clock)
    let launchNext = smNext.onProcessLaunch(
      identity: builtinId,
      crashEvidence: .confirmedNativeCrash,
      isHarnessMode: false
    )
    expect(launchNext.record.confirmedFailureCount == 1, "confirmed crash after interrupted offscreen reload increments count")
    expect(launchNext.record.lastOutcome == .settledEarlyCrash, "settled as early crash")
  }

  // 42. UI-only restart preserves retained backgroundCoreReady for same-identity reload;
  //     mode=.all or identity change clears it.
  private static func testUIOnlyRestartPreservesRetainedBackgroundReadinessWhileAllOrIdentityChangeClearsIt() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted(identity: builtinId)
    sm.onBackgroundRuntimeReady(source: "background_entry")
    sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    expect(sm.currentRecord.phase == .backgroundReady && sm.backgroundCoreReady, "initial dual-runtime ready")

    // Same-identity UI-only restart preserves backgroundCoreReady across prepare + reloadWillStart + hostDidStart.
    _ = sm.onPreparePlannedRestart(reason: "setting.language", mode: .ui)
    expect(sm.backgroundCoreReady, "preparePlannedRestart(ui) preserves backgroundCoreReady")
    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): setting.language")
    sm.onHostStarted(identity: builtinId)
    expect(sm.backgroundCoreReady, "UI-only reload preserves backgroundCoreReady after hostDidStart")
    expect(sm.currentRecord.phase == .initializing, "offscreen UI-only reload starts in initializing")

    // Only main checkpoint arrives (background_entry does not re-run); should reach .backgroundReady.
    sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
    expect(sm.currentRecord.phase == .backgroundReady, "main-only checkpoint reaches backgroundReady when BG retained")

    // Legacy JS calling preparePlannedRestart without mode still preserves BG via native UI reason.
    _ = sm.onPreparePlannedRestart(reason: "setting.currency")
    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): setting.currency")
    sm.onHostStarted(identity: builtinId)
    expect(sm.backgroundCoreReady, "unspecified prepare + native UI reason preserves backgroundCoreReady")

    // mode=.all clears backgroundCoreReady.
    _ = sm.onPreparePlannedRestart(reason: "auth.resetData", mode: .all)
    sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): auth.resetData")
    sm.onHostStarted(identity: builtinId)
    expect(!sm.backgroundCoreReady, "mode=all clears backgroundCoreReady")

    // Identity change clears backgroundCoreReady even if mode=.ui.
    sm.onBackgroundRuntimeReady(source: "background_entry")
    _ = sm.onPreparePlannedRestart(reason: "ota.switch", mode: .ui)
    sm.onHostReloadWillStart(identity: otaId, reason: "BackgroundThread.restart(ui): ota.switch")
    sm.onHostStarted(identity: otaId)
    expect(!sm.backgroundCoreReady, "identity change clears backgroundCoreReady even on ui mode")
  }

  // 43. Duplicate recovery action after completion preserves first durable action.
  private static func testDuplicateRecoveryUserActionPreservesFirstCompletedAction() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    store.record = BootRecoveryRecord(
      launchToken: "prev",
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
    var epochClearCalls = 0
    let sm = makeMachine(
      persistence: store,
      clock: clock,
      clearPendingTravelModeLaunchEpoch: {
        epochClearCalls += 1
        return true
      }
    )
    let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    expect(launch.shouldLatchRecoveryGate, "threshold reached")
    expect(sm.onForegroundIntent() == .showRecovery(reason: "threshold_reached"), "recovery shown")

    expect(sm.onRecoveryUserAction(.autoRepair), "first action auto_repair succeeds")
    expect(store.recoveryAction == "auto_repair", "auto_repair persisted")
    expect(sm.currentRecord.lastOutcome == .userAutoRepair, "ledger records userAutoRepair")
    expect(sm.recoveryCompletedAwaitingRestart, "awaiting restart")
    let savesAfterFirst = store.saveCount

    // Second tap (Not Now / tryAgain) must be a no-op and preserve auto_repair.
    expect(sm.onRecoveryUserAction(.tryAgain), "second action returns true without error")
    expect(store.recoveryAction == "auto_repair", "second action must NOT overwrite auto_repair")
    expect(sm.currentRecord.lastOutcome == .userAutoRepair, "ledger must preserve userAutoRepair")
    expect(epochClearCalls == 1, "must not re-run Travel Mode epoch cleanup")
    expect(store.saveCount == savesAfterFirst, "must not re-persist ledger")
  }

  private static func testHarnessSentryPreviousProcessProvenanceSidecarAndEdgeCases() throws {
    let fm = FileManager.default
    let tempDir = fm.temporaryDirectory.appendingPathComponent(
      "BootRecoveryHarnessProvenance-\(UUID().uuidString)",
      isDirectory: true
    )
    try fm.createDirectory(at: tempDir, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: tempDir) }

    // 1. Prior production fatal crash -> clean harness run -> next production settles early crash,
    //    while production ledger bytes & recovery action bytes remain untouched during harness run.
    do {
      let stateURL = tempDir.appendingPathComponent("case1-state-v2.json")
      let suiteName = "BootRecoveryHarnessProvCase1-\(UUID().uuidString)"
      let defaults = UserDefaults(suiteName: suiteName)!
      defer { defaults.removePersistentDomain(forName: suiteName) }
      let store = BootRecoveryAtomicFileStore(fileURL: stateURL, defaults: defaults)
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(store.writeRecoveryAction("try_again"), "case1: seed recovery action")
      let prodLedgerBytesBefore = try Data(contentsOf: stateURL)
      let prodToken = prod1.currentRecord.launchToken

      // Production run 1 crashes natively during initializing.
      // First harness run starts cleanly and snapshots Sentry's confirmedNativeCrash.
      let harness1 = makeMachine(persistence: store, clock: clock)
      harness1.onHarnessEarlyLaunchMarker()
      let markerBeforeSentry = store.loadHarnessProvenance()
      expect(markerBeforeSentry?.productionLaunchToken == prodToken, "case1: early marker correlated with prod token")
      expect(markerBeforeSentry?.capturedCrashEvidence == .unavailable, "case1: early marker starts unavailable")
      expect(markerBeforeSentry?.isFinalized == false, "case1: early marker not yet finalized")

      _ = harness1.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: true
      )
      let finalized = store.loadHarnessProvenance()
      expect(finalized?.productionLaunchToken == prodToken, "case1: finalized snapshot keeps prod token")
      expect(finalized?.capturedCrashEvidence == .confirmedNativeCrash, "case1: finalized snapshot captured fatal")
      expect(finalized?.isFinalized == true, "case1: snapshot finalized")

      // Production ledger and recovery action bytes must be completely unchanged by harness run.
      let prodLedgerBytesAfter = try Data(contentsOf: stateURL)
      expect(prodLedgerBytesBefore == prodLedgerBytesAfter, "case1: production ledger bytes untouched by harness")
      expect(store.readRecoveryAction() == "try_again", "case1: recovery action untouched by harness")

      // Next production run sees raw noNativeCrash (from clean harness), but settles using snapshot!
      let prod2 = makeMachine(persistence: store, clock: clock)
      let res2 = prod2.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(res2.record.confirmedFailureCount == 1, "case1: prod2 counts prior prod fatal via provenance")
      expect(res2.record.lastOutcome == .settledEarlyCrash, "case1: prod2 outcome is settledEarlyCrash")
      expect(store.loadHarnessProvenance() == nil, "case1: sidecar cleared after successful prod settlement")
    }

    // 2. Prior production no-crash -> harness fatal crash -> next production does NOT false-positive.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)

      // Harness 1 sees noNativeCrash from prod1, snapshots it, then crashes fatally.
      let harness1 = makeMachine(persistence: store, clock: clock)
      harness1.onHarnessEarlyLaunchMarker()
      _ = harness1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: true)
      expect(store.harnessProvenance?.capturedCrashEvidence == .noNativeCrash, "case2: harness captured noNativeCrash")

      // Prod 2 sees raw confirmedNativeCrash (from harness 1), but must use snapshot (.noNativeCrash).
      let prod2 = makeMachine(persistence: store, clock: clock)
      let res2 = prod2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(res2.record.confirmedFailureCount == 0, "case2: harness fatal must not count as prod crash")
      expect(res2.record.lastOutcome == .settledUncertainExit, "case2: prod2 settles as uncertainExit (+0)")
      expect(store.harnessProvenance == nil, "case2: sidecar cleared after prod settlement")
    }

    // 3. Multiple harness runs: first captures prod fatal, second & third crash/clean cannot overwrite.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      let prodToken = prod1.currentRecord.launchToken

      let harness1 = makeMachine(persistence: store, clock: clock)
      harness1.onHarnessEarlyLaunchMarker()
      _ = harness1.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: true)

      let harness2 = makeMachine(persistence: store, clock: clock)
      harness2.onHarnessEarlyLaunchMarker()
      _ = harness2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: true)

      let harness3 = makeMachine(persistence: store, clock: clock)
      harness3.onHarnessEarlyLaunchMarker()
      _ = harness3.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: true)

      expect(store.harnessProvenance?.productionLaunchToken == prodToken, "case3: token preserved across harness runs")
      expect(
        store.harnessProvenance?.capturedCrashEvidence == .confirmedNativeCrash,
        "case3: subsequent harness runs cannot overwrite first snapshot"
      )

      let prod2 = makeMachine(persistence: store, clock: clock)
      let res2 = prod2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res2.record.confirmedFailureCount == 1, "case3: prod2 still receives original prod fatal")
      expect(res2.record.lastOutcome == .settledEarlyCrash, "case3: prod2 outcome is settledEarlyCrash")
    }

    // 4. First harness crashes BEFORE handleProcessLaunch (before Sentry capture):
    //    early marker stays .unavailable; second harness cannot overwrite; next prod does not false-positive.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)

      // Harness 1 writes early marker and crashes before handleProcessLaunch.
      let harness1 = makeMachine(persistence: store, clock: clock)
      harness1.onHarnessEarlyLaunchMarker()
      expect(store.harnessProvenance?.capturedCrashEvidence == .unavailable, "case4: early marker is unavailable")
      expect(store.harnessProvenance?.isFinalized == false, "case4: early marker unfinalized")

      // Harness 2 sees Sentry confirmedNativeCrash (from harness 1), must NOT overwrite early marker!
      let harness2 = makeMachine(persistence: store, clock: clock)
      harness2.onHarnessEarlyLaunchMarker()
      _ = harness2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: true)
      expect(
        store.harnessProvenance?.capturedCrashEvidence == .unavailable,
        "case4: harness2 must not overwrite unfinalized unavailable marker with harness1 crash"
      )

      // Prod 2 sees raw confirmedNativeCrash (from harness), settles using .unavailable -> +0.
      let prod2 = makeMachine(persistence: store, clock: clock)
      let res2 = prod2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(res2.record.confirmedFailureCount == 0, "case4: crash before capture stays unavailable, no false positive")
      expect(res2.record.lastOutcome == .settledUncertainExit, "case4: prod2 outcome is settledUncertainExit")
    }

    // 5. Stale token: newer production record exists -> do not reuse old sidecar evidence.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      let staleToken = prod1.currentRecord.launchToken

      // Seed a stale sidecar from staleToken with confirmedNativeCrash.
      store.harnessProvenance = BootRecoveryHarnessProvenanceRecord(
        productionLaunchToken: staleToken,
        capturedCrashEvidence: .confirmedNativeCrash,
        isFinalized: true,
        updatedAtEpochMs: clock.epochMs
      )

      // Advance production record to a newer token (prod2) without clearing the stale sidecar.
      store.record = BootRecoveryRecord(
        launchToken: "newer-prod-token",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .initializing,
        confirmedFailureCount: 0,
        attemptSettled: false,
        forcedRecovery: false,
        lastOutcome: .none,
        lastUpdatedAtEpochMs: clock.epochMs
      )

      // Next production launch with raw noNativeCrash must ignore stale sidecar.
      let prod3 = makeMachine(persistence: store, clock: clock)
      let res3 = prod3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res3.record.confirmedFailureCount == 0, "case5: stale token sidecar must not be reused")
      expect(res3.record.lastOutcome == .settledUncertainExit, "case5: prod3 uses raw noNativeCrash")
      expect(store.harnessProvenance == nil, "case5: stale sidecar cleaned up after successful settlement")
    }

    // 6. Missing Sentry (unavailable) during harness run -> harness crashes -> next prod sees unavailable.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      let prod1 = makeMachine(persistence: store, clock: clock)
      _ = prod1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)

      let harness1 = makeMachine(persistence: store, clock: clock)
      harness1.onHarnessEarlyLaunchMarker()
      _ = harness1.onProcessLaunch(identity: builtinId, crashEvidence: .unavailable, isHarnessMode: true)
      expect(store.harnessProvenance?.capturedCrashEvidence == .unavailable, "case6: missing Sentry stored as unavailable")
      expect(store.harnessProvenance?.isFinalized == true, "case6: missing Sentry snapshot finalized")

      let prod2 = makeMachine(persistence: store, clock: clock)
      let res2 = prod2.onProcessLaunch(identity: builtinId, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(res2.record.confirmedFailureCount == 0, "case6: missing Sentry does not false-positive on later harness crash")
      expect(res2.record.lastOutcome == .settledUncertainExit, "case6: prod2 settles as uncertainExit")
    }
  }

  private static func testTokenizedStabilityProbeAck() {
    // 1. JS wedge after visible layout before 5s stability:
    //    5s elapses -> challenge issued, NO ACK -> does NOT clear failure count,
    //    25s foreground hang deadline remains armed and increments failure count;
    //    late valid ACK from foregroundHang recovers to healthy.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1_000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NavigationContainer",
          sourceToken: "NavigationContainer#1"
        ),
        "wedge: tokenized ready accepted"
      )

      clock.advance(5.1)
      let evalAt5s = sm.evaluateTimers()
      if case .pending(let nextDelay) = evalAt5s {
        expect(nextDelay > 15.0, "wedge: 25s hang deadline remains armed without busy polling")
      } else {
        expect(false, "wedge: expected .pending for hang deadline, got \(evalAt5s)")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "wedge: no ACK keeps foregroundBooting")
      expect(sm.currentRecord.confirmedFailureCount == 1, "wedge: no ACK preserves prior failure count")
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "wedge: stability challenge issued at 5s")

      // JS stays wedged until 25s -> foregroundHang fires and increments failure count to 2.
      clock.advance(20.0)
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 2),
        "wedge: 25s hang deadline fires while JS wedged"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "wedge: phase is foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 2, "wedge: failure count incremented to 2")

      // Late valid ACK from foregroundHang (same gen, epoch, active token, native surface) recovers.
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "NavigationContainer#1",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "wedge: late valid ACK recovers from foregroundHang"
      )
      expect(sm.currentRecord.phase == .healthy, "wedge: late valid ACK transitions to healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "wedge: late valid ACK clears failure count")
      expect(sm.pendingStabilityChallenge == nil, "wedge: challenge cleared on healthy")
    }

    // 2. Stale generation, stale stabilityEpoch (background/resume), wrong challenge,
    //    and revoked token cannot clear failure count; valid ACK clears.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#1"
        ),
        "epoch: token 1 accepted"
      )
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#2"
        ),
        "epoch: token 2 accepted"
      )
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let challenge1 = sm.pendingStabilityChallenge
      expect(challenge1 != nil, "epoch: challenge 1 issued")

      // First revocation (another token still active) preserves challenge,
      // but revoked token itself cannot ACK.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#1"),
        "epoch: first revoke accepted"
      )
      expect(sm.pendingStabilityChallenge == challenge1, "epoch: challenge preserved while token 2 active")
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#1",
          challenge: challenge1!.challenge,
          hasNativeWindowSurface: true
        ),
        "epoch: revoked token cannot ACK"
      )

      // Wrong challenge and stale generation cannot ACK.
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "AppStateLock#2",
          challenge: "wrong-challenge",
          hasNativeWindowSurface: true
        ),
        "epoch: wrong challenge rejected"
      )
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen + 1,
          sourceToken: "AppStateLock#2",
          challenge: challenge1!.challenge,
          hasNativeWindowSurface: true
        ),
        "epoch: stale generation rejected"
      )

      // Background / resign active invalidates challenge1; resuming requires fresh 5s + fresh epoch.
      sm.onDidEnterBackground()
      expect(sm.pendingStabilityChallenge == nil, "epoch: background invalidates challenge")
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let challenge2 = sm.pendingStabilityChallenge
      expect(challenge2 != nil && challenge2 != challenge1, "epoch: fresh challenge issued after resume")
      expect(challenge2!.stabilityEpoch > challenge1!.stabilityEpoch, "epoch: stabilityEpoch incremented")

      // Stale challenge1 from prior epoch cannot ACK in epoch 2.
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "AppStateLock#2",
          challenge: challenge1!.challenge,
          hasNativeWindowSurface: true
        ),
        "epoch: stale epoch challenge rejected"
      )
      // Valid challenge2 ACKs and transitions to healthy.
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "AppStateLock#2",
          challenge: challenge2!.challenge,
          hasNativeWindowSurface: true
        ),
        "epoch: fresh challenge2 ACK succeeds"
      )
      expect(sm.currentRecord.phase == .healthy, "epoch: phase is healthy after valid ACK")
    }

    // 3. Last token revocation invalidates challenge; old JS untokenized path stays compatible.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#9"
        ),
        "last-revoke: token accepted"
      )
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "last-revoke: challenge issued")

      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#9"),
        "last-revoke: revoking last token accepted"
      )
      expect(sm.pendingStabilityChallenge == nil, "last-revoke: challenge invalidated on last token revoke")

      // Old JS untokenized ready still transitions directly to healthy after 5s without ACK.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "legacy_markBootSuccess",
          sourceToken: nil
        ),
        "old-js: untokenized ready accepted"
      )
      clock.advance(5.1)
      expect(sm.evaluateTimers() == .becameHealthy, "old-js: untokenized 5s transitions directly to healthy")
      expect(sm.currentRecord.phase == .healthy, "old-js: phase is healthy")
    }

    // 4. Startup offscreen layout + mid-5s background/resume reentry with still-active token:
    //    token reported during initializing/offscreen stays active across foreground entry,
    //    mid-5s background (.interrupted), and resume, issuing a fresh challenge on resumed 5s.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      // Tokenized ready reported while still offscreen/initializing (no native surface yet).
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: false,
          source: "NavigationContainer",
          sourceToken: "NavigationContainer#reentry"
        ),
        "reentry: offscreen tokenized ready accepted"
      )
      expect(
        sm.activeMainUIReadyTokens["NavigationContainer#reentry"] == "NavigationContainer",
        "reentry: offscreen token retained"
      )
      expect(sm.pendingStabilityChallenge == nil, "reentry: no challenge while offscreen")

      // Enter foreground active -> starts 5s stability; background mid-5s -> interrupted, token stays active.
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "reentry: no challenge at 3s")
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .interrupted, "reentry: mid-5s background -> interrupted")
      expect(
        sm.activeMainUIReadyTokens["NavigationContainer#reentry"] == "NavigationContainer",
        "reentry: token still active after background"
      )

      // Resume foreground active without re-registering token -> fresh 5s -> challenge issued -> ACK -> healthy.
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "reentry: 3s after resume is not enough")
      clock.advance(2.1)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "reentry: fresh challenge issued after resumed 5s")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "NavigationContainer#reentry",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "reentry: ACK succeeds after offscreen/background reentry"
      )
      expect(sm.currentRecord.phase == .healthy, "reentry: transitions to healthy")
    }
  }

  private static func testEffectiveBundleResolutionStaleOtaMarkerValidOtaAndReloadReconciliation() {
    let builtinCommon = URL(fileURLWithPath: "/app/common.bundle")
    let builtinMain = URL(fileURLWithPath: "/app/main.jsbundle")

    // 1. Stale/invalid OTA marker (currentBundleVersion present, but validated OTA selectors
    // return nil or missing files) resolves to built-in and reaches native recovery on crashes
    // instead of falsely attempting OTA rollback.
    do {
      let persistence = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()

      let staleResolution = BootRecoveryBundleResolver.resolveRelease(
        otaCommonPath: { nil },
        otaMainPath: { "/missing/ota/main.jsbundle" },
        storedBundleVersion: { "5.22.0-20261221" },
        fileExists: { _ in false },
        builtinCommonURL: { builtinCommon },
        builtinMainURL: { builtinMain }
      )
      expect(staleResolution.source == .builtinCommon(url: builtinCommon), "stale OTA falls back to builtin common")
      expect(staleResolution.effectiveOtaVersion == nil, "stale OTA has nil effectiveOtaVersion")

      let effectiveIdentity = BootRecoveryBundleResolver.resolveIdentity(
        nativeAppVersion: "5.22.0",
        nativeBuildNumber: "100",
        builtinBundleVersion: "20260101",
        resolution: staleResolution
      )
      expect(effectiveIdentity.bundleIdentity == "builtin:20260101", "stale OTA resolves to builtin identity")

      // Launch 1: early native crash on effective built-in bundle.
      let sm1 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      let r1 = sm1.onProcessLaunch(
        identity: effectiveIdentity,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(!r1.shouldLatchRecoveryGate, "stale OTA launch 1: normal")

      // Launch 2: confirmed crash #1 -> count=1, still normal.
      let sm2 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      let r2 = sm2.onProcessLaunch(
        identity: effectiveIdentity,
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: false
      )
      expect(!r2.shouldLatchRecoveryGate, "stale OTA launch 2: count=1 normal")
      expect(r2.record.confirmedFailureCount == 1, "stale OTA launch 2: count=1")

      // Launch 3: confirmed crash #2 -> latches native recovery (NO OTA rollback).
      let sm3 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      let r3 = sm3.onProcessLaunch(
        identity: effectiveIdentity,
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: false
      )
      expect(r3.shouldLatchRecoveryGate, "stale OTA launch 3: latches native recovery")
      expect(r3.rolledBackOtaBundleVersion == nil, "stale OTA launch 3: does not trigger OTA rollback")
      expect(ota.clearCalls == 0 && ota.persistedTargets.isEmpty, "stale OTA: zero OTA rollback calls")
    }

    // 2. Valid OTA target (validated common.bundle exists, including file:// URL) resolved
    // before host callback -> genuine crashes roll back OTA and reset to built-in.
    do {
      let persistence = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()

      let otaCommonPath = "file:///var/mobile/Documents/onekey-bundle/5.22.0-20261221/common.bundle"
      let validResolution = BootRecoveryBundleResolver.resolveRelease(
        otaCommonPath: { otaCommonPath },
        otaMainPath: { nil },
        storedBundleVersion: { "5.22.0-20261221" },
        fileExists: { $0 == "/var/mobile/Documents/onekey-bundle/5.22.0-20261221/common.bundle" },
        builtinCommonURL: { builtinCommon },
        builtinMainURL: { builtinMain }
      )
      expect(validResolution.isOta, "valid OTA common is recognized as OTA")
      expect(validResolution.effectiveOtaVersion == "5.22.0-20261221", "valid OTA version preserved")

      let otaIdentity = BootRecoveryBundleResolver.resolveIdentity(
        nativeAppVersion: "5.22.0",
        nativeBuildNumber: "100",
        builtinBundleVersion: "20260101",
        resolution: validResolution
      )
      expect(otaIdentity.bundleIdentity == "ota:5.22.0-20261221", "valid OTA canonical identity")

      // Launch 1 & 2 crash before host callback; Launch 3 eagerly rolls back OTA.
      let sm1 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      _ = sm1.onProcessLaunch(identity: otaIdentity, crashEvidence: .noNativeCrash, isHarnessMode: false)

      let sm2 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      let r2 = sm2.onProcessLaunch(identity: otaIdentity, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(r2.record.confirmedFailureCount == 1, "valid OTA launch 2: count=1")

      let sm3 = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      let r3 = sm3.onProcessLaunch(identity: otaIdentity, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(!r3.shouldLatchRecoveryGate, "valid OTA launch 3: rolls back without latching recovery")
      expect(r3.rolledBackOtaBundleVersion == "20261221", "valid OTA launch 3: rolled back bundle version")
      expect(r3.record.bundleIdentity == "builtin:20260101", "valid OTA launch 3: reset to builtin")
      expect(ota.clearCalls == 1 && ota.persistedTargets.count == 1, "valid OTA launch 3: rollback persisted & cleared")
    }

    // 3. Reload target recomputation before initial bundle load and host reconciliation
    // when effective identity changes on actual host start.
    do {
      let persistence = InMemoryPersistence()
      let ota = MockOtaAdapter()
      let clock = FakeClock()

      let builtinIdentity = BootRecoveryIdentity(
        nativeAppVersion: "5.22.0",
        nativeBuildNumber: "100",
        builtinBundleVersion: "20260101",
        activeOtaVersion: nil
      )
      let otaIdentity = BootRecoveryIdentity(
        nativeAppVersion: "5.22.0",
        nativeBuildNumber: "100",
        builtinBundleVersion: "20260101",
        activeOtaVersion: "5.22.0-20261222"
      )

      let sm = BootRecoveryStateMachine(
        persistence: persistence,
        otaAdapter: ota,
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic }
      )
      _ = sm.onProcessLaunch(identity: builtinIdentity, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinIdentity)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      // Reload starts with validated OTA target before hostDidStart.
      sm.onHostReloadWillStart(identity: otaIdentity, reason: "OTA apply")
      expect(sm.currentRecord.bundleIdentity == "ota:5.22.0-20261222", "reload will start updates effective OTA identity")
      expect(sm.currentRecord.phase == .foregroundBooting, "reload will start arms foregroundBooting")

      // If effective identity falls back to built-in by the time hostDidStart fires, reconcile it.
      sm.onHostStarted(identity: builtinIdentity)
      expect(sm.currentRecord.bundleIdentity == "builtin:20260101", "hostDidStart reconciles changed effective identity")
      expect(sm.currentRecord.lastOutcome == .identityReset, "hostDidStart reconcile records identityReset")
    }

    // 4. DEBUG Metro resolution never counts as real OTA.
    do {
      let debugResolution = BootRecoveryEffectiveBundleResolution(source: .debugMetro)
      expect(!debugResolution.isOta && debugResolution.effectiveOtaVersion == nil, "debugMetro is never OTA")
      let debugIdentity = BootRecoveryBundleResolver.resolveIdentity(
        nativeAppVersion: "5.22.0",
        nativeBuildNumber: "100",
        builtinBundleVersion: "20260101",
        resolution: debugResolution
      )
      expect(debugIdentity.bundleIdentity == "builtin:20260101", "debugMetro maps to builtin identity")
    }
  }

  private static func testBoundedNavigationHandoffScenarios() {
    // 1. Rapid navigation across normal interactive pages (<5s per page, brief revoke/layout gap)
    //    preserves continuous stability, passes after first ~5s with NEW epoch/challenge + ACK,
    //    and also never falsely hits 25s hang if user keeps navigating rapidly.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      let pages: [(String, String)] = [
        ("BasicPage", "BasicPage#p1"),
        ("MarketHomeTabLayout", "MarketHomeTabLayout#p2"),
        ("TradingViewNativeFullscreenPage", "TradingViewNativeFullscreenPage#p3"),
        ("BasicPage", "BasicPage#p4"),
      ]

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: pages[0].0,
          sourceToken: pages[0].1
        ),
        "rapid-nav: initial BasicPage accepted"
      )
      let initialEpoch = sm.stabilityEpoch

      // Navigate at t=1.8s with 0.2s revoke->layout gap (within 1.0s grace).
      clock.advance(1.8)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "rapid-nav: no challenge at 1.8s")
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: pages[0].1), "rapid-nav: revoke p1")
      expect(sm.pendingStabilityChallenge == nil, "rapid-nav: no challenge during gap")

      clock.advance(0.2)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "rapid-nav: still no challenge with no active token")

      // Stale/duplicate/unregistered token revokes during the gap must tombstone the token
      // without canceling the ongoing bounded handoff candidate.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: pages[0].1),
        "rapid-nav: duplicate revoke of p1 accepted"
      )
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#unregistered"),
        "rapid-nav: unknown token revoke tombstoned"
      )
      expect(
        !sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#unregistered"
        ),
        "rapid-nav: tombstoned unknown token cannot resurrect"
      )

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: pages[1].0,
          sourceToken: pages[1].1
        ),
        "rapid-nav: MarketHomeTabLayout replacement accepted"
      )
      expect(sm.stabilityEpoch == initialEpoch + 1, "rapid-nav: handoff increments stabilityEpoch")

      // Navigate again at t=3.8s with 0.2s gap to TradingViewNativeFullscreenPage.
      clock.advance(1.8)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "rapid-nav: no challenge at 3.8s")
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: pages[1].1), "rapid-nav: revoke p2")
      clock.advance(0.2)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: pages[2].0,
          sourceToken: pages[2].1
        ),
        "rapid-nav: TradingViewNativeFullscreenPage replacement accepted"
      )
      expect(sm.stabilityEpoch == initialEpoch + 2, "rapid-nav: second handoff increments stabilityEpoch")

      // At t=5.1s (1.1s on p3, 5.1s continuous since p1), challenge is issued!
      clock.advance(1.1)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "rapid-nav: challenge issued after ~5s continuous navigation")
      expect(challenge?.stabilityEpoch == sm.stabilityEpoch, "rapid-nav: challenge uses new epoch")

      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: pages[2].1,
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "rapid-nav: ACK on current page transitions to healthy"
      )
      expect(sm.currentRecord.phase == .healthy, "rapid-nav: healthy after ~5s")
      expect(sm.currentRecord.confirmedFailureCount == 0, "rapid-nav: zero failures")

      // Continuing rapid navigation past 25s stays healthy without hang.
      clock.advance(25.0)
      expect(sm.evaluateTimers() == .idle, "rapid-nav: stays idle/healthy past 25s")
      expect(sm.currentRecord.phase == .healthy, "rapid-nav: still healthy past 25s")
    }

    // 2. Last page disappearing with no replacement (or gap > grace) resets full stability,
    //    never issues/accepts challenge with no active token, and if 25s deadline lands in
    //    bounded eligible handoff, allows only remaining grace before counting foregroundHang.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      // Long gap (>1.0s) resets full stability.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#gap1"
        ),
        "no-replacement: initial BasicPage accepted"
      )
      clock.advance(4.0)
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#gap1"), "no-replacement: revoke gap1")
      clock.advance(1.2) // > 1.0s grace; total 5.2s since gap1
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "no-replacement: no challenge with no active token")

      // Replacement arrives after grace expired -> full 5s stability required.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#gap2"
        ),
        "no-replacement: late replacement accepted"
      )
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "no-replacement: 3s after expired gap is not enough")

      // Now advance to t=24.8s (currently at 8.2s, revoke gap2 at 8.2s, wait until 24.5s, show gap3, revoke at 24.8s).
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#gap2"), "no-replacement: revoke gap2")
      clock.advance(16.3) // t = 24.5s
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#deadline"
        ),
        "deadline-grace: page ready at 24.5s"
      )
      clock.advance(0.3) // t = 24.8s
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#deadline"),
        "deadline-grace: revoked at 24.8s -> grace until 25.8s"
      )

      // At t = 25.0s (inside bounded 1.0s grace), hang is deferred only for remaining 0.8s grace.
      clock.advance(0.2) // t = 25.0s
      let evalAt25 = sm.evaluateTimers()
      if case .pending(let nextCheck) = evalAt25 {
        expect(nextCheck <= 0.85 && nextCheck >= 0.75, "deadline-grace: defers only remaining ~0.8s grace")
      } else {
        expect(false, "deadline-grace: expected .pending at 25.0s during bounded handoff, got \(evalAt25)")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "deadline-grace: still foregroundBooting during grace")

      // Once grace expires at t = 25.8s with no replacement, foregroundHang is recorded immediately.
      clock.advance(0.85) // t = 25.85s
      let evalAfterGrace = sm.evaluateTimers()
      expect(
        evalAfterGrace == .foregroundHangDetected(confirmedFailureCount: 1),
        "deadline-grace: hang fires once bounded grace expires without replacement"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "deadline-grace: phase is foregroundHang")
    }

    // 3. Startup gate (AppResetStartupGate / AppStateLock) disappearance/Retry resets immediately
    //    (no handoff grace); zero/invalid layout never creates or restores handoff.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      // AppResetStartupGate ready for 4.0s, then user taps Retry (revoked), then BasicPage arrives 0.2s later.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1"
        ),
        "startup-gate: AppResetStartupGate accepted"
      )
      clock.advance(4.0)
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppResetStartupGate#1"),
        "startup-gate: AppResetStartupGate revoked on Retry"
      )
      clock.advance(0.2)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#afterGate"
        ),
        "startup-gate: BasicPage after gate accepted"
      )
      // 1.5s later (5.7s total, only 1.5s on BasicPage) -> must NOT issue challenge because gate did not hand off.
      clock.advance(1.5)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "startup-gate: no handoff from AppResetStartupGate")

      // Zero/invalid layout (hasJSLayout: false) is rejected and does not create or consume handoff.
      expect(
        !sm.onMainUIReady(
          generation: gen,
          hasJSLayout: false,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#zeroLayout"
        ),
        "zero-layout: rejected"
      )
      // Revoking a never-laid-out token while BasicPage#afterGate is active does not disturb stability.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#zeroLayout"),
        "zero-layout: revoke tombstones token"
      )
      // AppStateLock also never gets handoff grace.
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#afterGate"), "lock-gate: revoke BasicPage")
      clock.advance(0.2)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#1"
        ),
        "lock-gate: AppStateLock accepted"
      )
      clock.advance(4.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "lock-gate: BasicPage handoff NOT restored by AppStateLock")
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppStateLock#1"), "lock-gate: revoke AppStateLock")
      clock.advance(0.2)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#afterLock"
        ),
        "lock-gate: BasicPage after lock accepted"
      )
      clock.advance(2.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "lock-gate: no handoff from AppStateLock")
    }

    // 4. Stale ACK after handoff is rejected; only new token + new epoch + new challenge succeeds.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#old"
        ),
        "stale-ack: old page accepted"
      )
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let oldChallenge = sm.pendingStabilityChallenge
      expect(oldChallenge != nil, "stale-ack: old challenge issued")

      // User navigates to a new page before old ACK returns.
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#old"), "stale-ack: old page revoked")
      expect(sm.pendingStabilityChallenge == nil, "stale-ack: old challenge cleared on revoke")
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#old",
          challenge: oldChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "stale-ack: old ACK rejected while no active token"
      )

      clock.advance(0.2)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#new"
        ),
        "stale-ack: new page accepted within grace"
      )
      _ = sm.evaluateTimers()
      let newChallenge = sm.pendingStabilityChallenge
      expect(newChallenge != nil, "stale-ack: new challenge issued immediately after restored 5s")
      expect(newChallenge!.stabilityEpoch > oldChallenge!.stabilityEpoch, "stale-ack: new epoch")
      expect(newChallenge!.challenge != oldChallenge!.challenge, "stale-ack: new challenge token")

      // Old challenge with new token -> rejected.
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#new",
          challenge: oldChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "stale-ack: old challenge rejected even with new token"
      )
      // New challenge with old token -> rejected.
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#old",
          challenge: newChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "stale-ack: revoked old token rejected even with new challenge"
      )
      // New challenge with new token -> succeeds!
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#new",
          challenge: newChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "stale-ack: new token + new challenge succeeds"
      )
      expect(sm.currentRecord.phase == .healthy, "stale-ack: healthy")
    }

    // 5. Interrupted focus (resignActive / background / native surface loss) clears handoff candidate.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      // 5a. resignActive during handoff clears candidate.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#focus1"
        ),
        "interrupted-focus: page 1 accepted"
      )
      clock.advance(4.2)
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#focus1"), "interrupted-focus: revoke 1")
      sm.onWillResignActive()
      clock.advance(0.1)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#focus2"
        ),
        "interrupted-focus: page 2 accepted after resignActive"
      )
      clock.advance(2.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "interrupted-focus: resignActive cleared handoff candidate")

      // 5b. native surface loss during handoff clears candidate.
      clock.advance(2.2) // 4.2s on focus2
      expect(sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#focus2"), "surface-loss: revoke 2")
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
      clock.advance(0.1)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#focus3"
        ),
        "surface-loss: page 3 accepted"
      )
      clock.advance(2.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "surface-loss: native surface loss cleared handoff candidate")
    }
  }

  private static func testCoreRuntimeCheckpointGenerationBinding() {
    // 1. All-runtime reload rejects delayed old main & BG checkpoints, accepts new gen checkpoints.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()

      let oldMainGen = sm.currentRuntimeGeneration(for: "main")
      let oldBgGen = sm.currentRuntimeGeneration(for: "background")
      expect(oldMainGen == 1 && oldBgGen == 1, "all-reload: initial gens are 1")

      // Trigger all-runtime reload (no preparePlannedRestart, authoritative native reload).
      sm.onHostReloadWillStart(identity: builtinId, reason: "RCTReloadCommand")
      let newMainGen = sm.currentRuntimeGeneration(for: "main")
      let newBgGen = sm.currentRuntimeGeneration(for: "background")
      expect(newMainGen == 2 && newBgGen == 2, "all-reload: both main and bg gens bumped to 2")

      // Delayed callbacks from old runtimes (gen 1) must be rejected.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: oldMainGen)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: oldBgGen)
      expect(!sm.mainCoreReady && !sm.backgroundCoreReady, "all-reload: stale gen 1 checkpoints rejected")
      expect(sm.currentRecord.phase == .initializing, "all-reload: phase remains initializing")

      // New runtime checkpoints (gen 2) are accepted and transition to backgroundReady.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: newMainGen)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: newBgGen)
      expect(sm.mainCoreReady && sm.backgroundCoreReady, "all-reload: new gen 2 checkpoints accepted")
      expect(sm.currentRecord.phase == .backgroundReady, "all-reload: transitions to backgroundReady")
    }

    // 2. Same-identity UI-only reload preserves BG lifetime generation even if BG wasn't ready yet.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()

      let oldMainGen = sm.currentRuntimeGeneration(for: "main")
      let retainedBgGen = sm.currentRuntimeGeneration(for: "background")
      expect(!sm.backgroundCoreReady, "ui-only-retained: BG not yet ready before UI reload")

      _ = sm.onPreparePlannedRestart(reason: "setting.language", mode: .ui)
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui)")
      sm.onHostStarted(identity: builtinId)

      let newMainGen = sm.currentRuntimeGeneration(for: "main")
      let currentBgGen = sm.currentRuntimeGeneration(for: "background")
      expect(newMainGen == 2, "ui-only-retained: main gen bumped to 2")
      expect(currentBgGen == retainedBgGen, "ui-only-retained: BG gen preserved at 1")

      // Old main (gen 1) rejected, retained BG (gen 1) accepted, new main (gen 2) accepted.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: oldMainGen)
      expect(!sm.mainCoreReady, "ui-only-retained: old main gen 1 rejected")

      sm.onBackgroundRuntimeReady(source: "background_entry", generation: retainedBgGen)
      expect(sm.backgroundCoreReady, "ui-only-retained: retained BG gen 1 checkpoint accepted")
      expect(sm.currentRecord.phase == .initializing, "ui-only-retained: still waiting for new main")

      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: newMainGen)
      expect(sm.currentRecord.phase == .backgroundReady, "ui-only-retained: transitions to backgroundReady")
    }

    // 3. Identity change bumps BG generation even on UI-mode restart and rejects old BG gen.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()

      let oldBgGen = sm.currentRuntimeGeneration(for: "background")
      _ = sm.onPreparePlannedRestart(reason: "ota", mode: .ui)
      sm.onHostReloadWillStart(identity: otaId, reason: "BackgroundThread.restart(ui)")

      expect(sm.currentRuntimeGeneration(for: "background") == oldBgGen + 1, "identity-change: BG gen bumped")
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: oldBgGen)
      expect(!sm.backgroundCoreReady, "identity-change: old BG gen rejected")
    }

    // 4. Abandoned UI prepare followed by actual attributed `BackgroundThread.restart(all)`
    //    must outrank stale planned `.ui` mode, clear BG readiness, and bump BG generation.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()

      let oldBgGen = sm.currentRuntimeGeneration(for: "background")
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: oldBgGen)
      expect(sm.backgroundCoreReady, "abandoned-ui-then-all: BG ready before abandoned prepare")

      // Abandoned UI prepare (never triggers reload).
      _ = sm.onPreparePlannedRestart(reason: "setting.language", mode: .ui)
      expect(sm.backgroundCoreReady, "abandoned-ui-then-all: prepare(ui) kept BG ready")

      // Later actual native reload is explicitly attributed as `all`.
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all):ota")
      expect(!sm.backgroundCoreReady, "abandoned-ui-then-all: actual all reload clears BG readiness")
      expect(
        sm.currentRuntimeGeneration(for: "background") == oldBgGen + 1,
        "abandoned-ui-then-all: actual all reload bumps BG generation"
      )

      // Old BG gen 1 (including legacy shim gen 1) is rejected after replacement.
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: oldBgGen)
      expect(!sm.backgroundCoreReady, "abandoned-ui-then-all: stale BG gen 1 rejected")
    }

    // 5. Legacy OTA (generation == nil) internal helper remains accepted.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()

      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: nil)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: nil)
      expect(sm.currentRecord.phase == .backgroundReady, "legacy-ota: nil generation checkpoints accepted")
    }
  }

  private static func testSameBundleReplacementOfSettledForegroundHang() {
    // 1. Active foreground: same-bundle replacement of settled foregroundHang rearms fresh
    //    unsettled foregroundBooting with same failure count (no double count) and active timer.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(25.1)
      let firstHang = sm.evaluateTimers()
      expect(firstHang == .foregroundHangDetected(confirmedFailureCount: 1), "hang-rearm-active: first hang settles count=1")
      expect(sm.currentRecord.phase == .foregroundHang, "hang-rearm-active: phase is foregroundHang")
      expect(sm.currentRecord.attemptSettled == true, "hang-rearm-active: attempt is settled")

      // Same-bundle reload while foreground active.
      sm.onHostReloadWillStart(identity: builtinId, reason: "RCTReloadCommand")
      expect(sm.currentRecord.phase == .foregroundBooting, "hang-rearm-active: rearmed to foregroundBooting")
      expect(sm.currentRecord.attemptSettled == false, "hang-rearm-active: rearmed as unsettled")
      expect(sm.currentRecord.confirmedFailureCount == 1, "hang-rearm-active: preserves count=1 without double count")

      // Active hang timer is armed for the new runtime attempt.
      clock.advance(10.0)
      if case .pending(let nextDelay) = sm.evaluateTimers() {
        expect(nextDelay > 14.0 && nextDelay <= 15.1, "hang-rearm-active: timer armed for new attempt")
      } else {
        expect(false, "hang-rearm-active: expected pending hang timer")
      }

      // If the new runtime also hangs, it increments to 2.
      clock.advance(15.5)
      let secondHang = sm.evaluateTimers()
      expect(secondHang == .foregroundHangDetected(confirmedFailureCount: 2), "hang-rearm-active: second hang increments to 2")
    }

    // 2. Offscreen: same-bundle replacement of settled foregroundHang rearms fresh
    //    unsettled initializing with same failure count (no double count).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(25.1)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundHang && sm.currentRecord.confirmedFailureCount == 1, "hang-rearm-offscreen: hung count=1")

      sm.onDidEnterBackground()
      sm.onHostReloadWillStart(identity: builtinId, reason: "RCTReloadCommand")
      expect(sm.currentRecord.phase == .initializing, "hang-rearm-offscreen: rearmed to initializing")
      expect(sm.currentRecord.attemptSettled == false, "hang-rearm-offscreen: rearmed as unsettled")
      expect(sm.currentRecord.confirmedFailureCount == 1, "hang-rearm-offscreen: preserves count=1 without double count")
    }
  }

  // 48. Known wedge at count=2: same-process reentry with ready token allows ONE bounded
  // active native grace (5s stability + ACK grace), then shows recovery without double-counting;
  // late valid ACK during grace recovers healthy; no unbounded rearm on repeated background/reentry.
  private static func testSettledHangReentryWithReadyTokenBoundedGraceAndLateAck() {
    // A. Wedged JS registers layout token, never ACKs -> 25s hang hits count=2 -> background ->
    // reentry gets ONE bounded active grace (5s + 2s = 7s) -> transitions to recoveryShown with count=2.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-1",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      let launch = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(!launch.shouldLatchRecoveryGate, "reentry-wedge: count=1 does not latch")
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      // JS registers layout token but never ACKs stability probe.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#wedged"
        ),
        "reentry-wedge: layout token accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge != nil, "reentry-wedge: challenge issued at 5s")
      clock.advance(20.0)
      let hangEval = sm.evaluateTimers()
      expect(hangEval == .foregroundHangDetected(confirmedFailureCount: 2), "reentry-wedge: settles foregroundHang at count=2")
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-wedge: phase is foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 2, "reentry-wedge: count is 2")

      // User goes Home and returns to the same wedged process.
      sm.onDidEnterBackground()
      let reentryRes = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(reentryRes == .proceedNormal, "reentry-wedge: reentry with ready token allows ONE bounded grace")
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-wedge: still foregroundHang during grace")
      expect(sm.currentRecord.confirmedFailureCount == 2, "reentry-wedge: count unchanged (no double count)")

      // Inactive interruption resets grace elapsed and stability; inactive time does not count.
      clock.advance(4.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-wedge: still in grace at 4s")
      sm.onWillResignActive()
      clock.advance(30.0) // inactive time does not count
      expect(sm.evaluateTimers() == .idle, "reentry-wedge: inactive returns idle")
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      // Advance 6.5s in the restarted continuous active interval (< 7.0s grace) -> still pending.
      clock.advance(6.5)
      if case .pending = sm.evaluateTimers() {
        // expected
      } else {
        expect(false, "reentry-wedge: should still be pending at 6.5s continuous active grace")
      }
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-wedge: still foregroundHang at 6.5s")

      // Advance past 7.0s continuous active grace without ACK -> transitions to recoveryShown!
      clock.advance(0.6)
      let expiredEval = sm.evaluateTimers()
      expect(
        expiredEval == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "reentry-wedge: timer evaluation triggers showRecovery after bounded grace"
      )
      expect(sm.currentRecord.phase == .recoveryShown, "reentry-wedge: phase transitioned to recoveryShown")
      expect(sm.currentRecord.confirmedFailureCount == 2, "reentry-wedge: count remains 2 (no double count)")
      expect(sm.shouldHoldRecoveryWindow, "reentry-wedge: shouldHoldRecoveryWindow is true")
    }

    // B. No unbounded rearm: if user backgrounds during the ONE grace and reenters again,
    // recovery is shown immediately on second reentry.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-2",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#wedged2"
      )
      clock.advance(25.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.confirmedFailureCount == 2, "no-rearm: count=2")

      // First background + reentry arms the single grace.
      sm.onDidEnterBackground()
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "no-rearm: first reentry arms grace")
      clock.advance(2.0)
      _ = sm.evaluateTimers()

      // Second background + reentry must NOT rearm grace -> immediate showRecovery!
      sm.onDidEnterBackground()
      let secondReentry = sm.onForegroundIntent()
      if case .showRecovery = secondReentry {
        // expected
      } else {
        expect(false, "no-rearm: second reentry must showRecovery immediately")
      }
      expect(sm.currentRecord.phase == .recoveryShown, "no-rearm: phase is recoveryShown")
      expect(sm.currentRecord.confirmedFailureCount == 2, "no-rearm: count remains 2")
    }

    // C. Late valid ACK during the ONE reentry grace recovers to healthy and resets count to 0.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-3",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#lateAck"
      )
      clock.advance(25.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.confirmedFailureCount == 2, "late-ack: count=2")

      sm.onDidEnterBackground()
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "late-ack: reentry proceeds with grace")
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "late-ack: stability challenge issued at 5s")
      clock.advance(1.0) // within 2s ACK grace
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#lateAck",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "late-ack: valid ACK accepted during grace"
      )
      expect(sm.currentRecord.phase == .healthy, "late-ack: transitioned to healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "late-ack: count reset to 0")
    }
  }

  // 49. Healthy transition when both ledger writes fail preserves previous in-memory state,
  // retries at bounded native delay without fake foreground hang, and invalidates stale proof
  // on visibility loss / inactive / token revoke.
  private static func testHealthyPersistFailureRetainsEvidenceRetriesAndInvalidatesStaleProof() {
    // A. Tokenized path: first save fails -> preserves phase/count/readiness -> no fake hang
    // even past 25s -> next retry succeeds and transitions to healthy.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-healthy-fail",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#persistRetry"
        ),
        "healthy-retry: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(challenge != nil, "healthy-retry: challenge issued")

      // Fail ledger write when ACK arrives.
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#persistRetry",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "healthy-retry: ACK accepted"
      )
      expect(sm.currentRecord.phase == .foregroundBooting, "healthy-retry: phase preserved on failed persist")
      expect(sm.currentRecord.confirmedFailureCount == 1, "healthy-retry: count preserved on failed persist")
      expect(sm.activeMainUIReadyTokens["BasicPage#persistRetry"] != nil, "healthy-retry: readiness preserved")

      // Even if active time passes 25s while storage write is still failing, never count a fake hang.
      clock.advance(21.0)
      let stillFailingEval = sm.evaluateTimers()
      if case .pending = stillFailingEval {
        // expected bounded retry
      } else {
        expect(false, "healthy-retry: should schedule bounded retry, not fake hang")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "healthy-retry: no fake foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "healthy-retry: count still 1")

      // Storage recovers -> next retry succeeds!
      store.saveRecordShouldSucceed = true
      clock.advance(2.0)
      let retrySuccess = sm.evaluateTimers()
      expect(retrySuccess == .becameHealthy, "healthy-retry: retry succeeded -> becameHealthy")
      expect(sm.currentRecord.phase == .healthy, "healthy-retry: phase is healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "healthy-retry: count reset to 0")
      expect(store.record?.phase == .healthy, "healthy-retry: durable record is healthy")
    }

    // A2. Repeated persist failures back off exponentially (1s -> 2s -> 4s -> 8s -> 16s -> 30s cap)
    // and token revocation invalidates the pending proof cleanly.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#backoff"
        ),
        "healthy-backoff: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#backoff",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "healthy-backoff: ACK accepted"
      )

      let expectedDelays: [TimeInterval] = [1.0, 2.0, 4.0, 8.0, 16.0, 30.0, 30.0]
      for (idx, expectedDelay) in expectedDelays.enumerated() {
        let eval = sm.evaluateTimers()
        if case .pending(let delay) = eval {
          expect(
            abs(delay - expectedDelay) < 0.01,
            "healthy-backoff: attempt \(idx + 1) delay=\(delay) expected=\(expectedDelay)"
          )
        } else {
          expect(false, "healthy-backoff: attempt \(idx + 1) expected .pending")
        }
        clock.advance(expectedDelay)
      }

      // Revoking the ACKed token invalidates the pending proof.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#backoff"),
        "healthy-backoff: revoke token"
      )
      store.saveRecordShouldSucceed = true
      expect(
        sm.evaluateTimers() != .becameHealthy,
        "healthy-backoff: revoked token invalidated pending proof"
      )
      expect(sm.currentRecord.phase != .healthy, "healthy-backoff: not healthy after token revoke")
    }

    // B. Stale pending proof is invalidated on resignActive / visibility loss and not reused.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration

      // Use legacy untokenized path to verify legacy path is also covered.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NavigationContainer"
        ),
        "stale-proof: legacy layout accepted"
      )
      store.saveRecordShouldSucceed = false
      clock.advance(5.0)
      let eval1 = sm.evaluateTimers()
      if case .pending = eval1 {
        // expected retry scheduled
      } else {
        expect(false, "stale-proof: failed legacy healthy persist schedules retry")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "stale-proof: phase preserved")

      // User resigns active -> pending proof MUST be invalidated!
      sm.onWillResignActive()
      store.saveRecordShouldSucceed = true
      clock.advance(2.0)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      // Immediately after returning active (0s in new stability window), must NOT reuse stale proof!
      let evalAfterReturn = sm.evaluateTimers()
      expect(evalAfterReturn != .becameHealthy, "stale-proof: must not reuse stale proof after resignActive")
      expect(sm.currentRecord.phase == .foregroundBooting, "stale-proof: requires fresh 5s stability window")

      // After fresh 5s active stability, transitions cleanly to healthy.
      clock.advance(5.0)
      expect(sm.evaluateTimers() == .becameHealthy, "stale-proof: fresh 5s stability succeeds")
      expect(sm.currentRecord.phase == .healthy, "stale-proof: phase is healthy")
    }
  }

  // 49b. Pending verified healthy proof after failed ledger write:
  //      - Resigning active after >25s resets the accumulated hang budget before invalidating
  //        the proof, so neither resign->background nor resign->reactivate falsely counts a hang,
  //        while preserving durable phase and failure count until a fresh write succeeds.
  //      - No waiver when unacknowledged (probe never ACKed) or when proof was revoked/stale.
  private static func testPendingHealthyProofResignBackgroundReactivateAndNoProofControls() {
    // A. Valid proof + failed write + >25s active + resign -> background:
    //    must NOT count foregroundHang; settles as interrupted preserving durable count=1.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-proof-resign-bg",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#proofResignBg"
        ),
        "proof-resign-bg: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#proofResignBg",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "proof-resign-bg: valid ACK accepted while ledger write fails"
      )
      expect(sm.currentRecord.phase == .foregroundBooting, "proof-resign-bg: phase preserved on failed write")
      expect(sm.currentRecord.confirmedFailureCount == 1, "proof-resign-bg: durable count preserved on failed write")

      // Stay active past 25s hang threshold while write still fails, then resign -> background.
      clock.advance(21.0)
      sm.onWillResignActive()
      expect(sm.currentRecord.phase == .foregroundBooting, "proof-resign-bg: resign keeps phase foregroundBooting")
      expect(sm.currentRecord.confirmedFailureCount == 1, "proof-resign-bg: resign preserves durable count=1")

      store.saveRecordShouldSucceed = true
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .interrupted, "proof-resign-bg: background transitions to interrupted, not foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "proof-resign-bg: durable count=1 preserved without false hang")
      expect(store.record?.phase == .interrupted && store.record?.confirmedFailureCount == 1, "proof-resign-bg: durable ledger records interrupted count=1")
    }

    // B. Valid proof + failed write + >25s active + resign -> reactivate:
    //    must NOT immediately count a false hang on reactivate, must still require fresh 5s + ACK,
    //    and heals cleanly once storage recovers.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-proof-resign-reactivate",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#proofResignReactivate"
        ),
        "proof-resign-reactivate: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#proofResignReactivate",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "proof-resign-reactivate: valid ACK accepted while ledger write fails"
      )

      clock.advance(21.0)
      sm.onWillResignActive()
      expect(sm.currentRecord.phase == .foregroundBooting, "proof-resign-reactivate: phase preserved")
      expect(sm.currentRecord.confirmedFailureCount == 1, "proof-resign-reactivate: count preserved")

      store.saveRecordShouldSucceed = true
      clock.advance(1.0)
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "proof-resign-reactivate: reactivate proceeds")
      let evalImmediate = sm.evaluateTimers()
      if case .pending = evalImmediate {
        // expected: neither false hang nor immediate reuse of invalidated proof
      } else {
        expect(false, "proof-resign-reactivate: expected .pending after reactivate, got \(evalImmediate)")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "proof-resign-reactivate: no false hang on reactivate")
      expect(sm.currentRecord.confirmedFailureCount == 1, "proof-resign-reactivate: durable count=1 preserved until fresh ACK")

      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let freshChallenge = sm.pendingStabilityChallenge
      expect(freshChallenge != nil, "proof-resign-reactivate: fresh stability challenge issued")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#proofResignReactivate",
          challenge: freshChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "proof-resign-reactivate: fresh ACK transitions to healthy"
      )
      expect(sm.currentRecord.phase == .healthy && sm.currentRecord.confirmedFailureCount == 0, "proof-resign-reactivate: healthy count=0")
    }

    // C. No-proof control 1 (unacknowledged stability probe):
    //    no waiver on resign->background or resign->reactivate once 25s active elapsed.
    do {
      // C1: resign -> background
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      expect(
        sm.onMainUIReady(
          generation: sm.runtimeGeneration,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#unackedBg"
        ),
        "unacked-resign-bg: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge != nil, "unacked-resign-bg: challenge issued but never ACKed")
      clock.advance(21.0)
      sm.onWillResignActive()
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .foregroundHang, "unacked-resign-bg: unacknowledged probe still counts hang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "unacked-resign-bg: count incremented to 1")
    }
    do {
      // C2: resign -> reactivate
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      expect(
        sm.onMainUIReady(
          generation: sm.runtimeGeneration,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#unackedReactivate"
        ),
        "unacked-resign-reactivate: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge != nil, "unacked-resign-reactivate: challenge issued but never ACKed")
      clock.advance(21.0)
      sm.onWillResignActive()
      clock.advance(1.0)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "unacked-resign-reactivate: unacknowledged probe still counts hang on reactivate"
      )
    }

    // D. No-proof control 2 (revoked/stale proof before resign):
    //    once proof is invalidated by token revocation, no waiver on resign->background or resign->reactivate.
    do {
      // D1: revoked proof + resign -> background
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#revokedBg"
        ),
        "revoked-resign-bg: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#revokedBg",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "revoked-resign-bg: initial ACK accepted"
      )
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#revokedBg"),
        "revoked-resign-bg: token revoked invalidating proof"
      )
      store.saveRecordShouldSucceed = true
      clock.advance(25.0)
      sm.onWillResignActive()
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .foregroundHang, "revoked-resign-bg: stale/revoked proof does not waive hang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "revoked-resign-bg: count incremented to 1")
    }
    do {
      // D2: revoked proof + resign -> reactivate
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#revokedReactivate"
        ),
        "revoked-resign-reactivate: layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#revokedReactivate",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "revoked-resign-reactivate: initial ACK accepted"
      )
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#revokedReactivate"),
        "revoked-resign-reactivate: token revoked invalidating proof"
      )
      store.saveRecordShouldSucceed = true
      clock.advance(25.0)
      sm.onWillResignActive()
      clock.advance(1.0)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "revoked-resign-reactivate: stale/revoked proof does not waive hang on reactivate"
      )
    }
  }

  // 49c. Healthy-write-retry proof invalidation edges beyond resign-active:
  //      - onNativeWindowSurfaceUpdated(false), onMainUIReadyRevoked(verified source), and
  //        onMainUIStabilityProbeAck(..., hasNativeWindowSurface: false) after >25s of valid
  //        ACK proof during failed persistence begin a fresh 25s hang budget at invalidation time
  //        instead of immediately charging the prior responsive interval.
  //      - Arbitrary/stale callbacks or no-proof states never reset the hang budget.
  private static func testPendingHealthyProofInvalidationEdgesFreshHangBudgetAndControls() {
    func setupActiveHealthyWriteRetry(token: String) -> (InMemoryPersistence, FakeClock, BootRecoveryStateMachine, Int) {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: token
        ),
        "\(token): layout accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge!
      store.saveRecordShouldSucceed = false
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: token,
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "\(token): valid ACK accepted while ledger write fails"
      )
      // Stay responsive past 25s while persistence keeps failing.
      clock.advance(25.0)
      expect(sm.currentRecord.phase == .foregroundBooting, "\(token): still foregroundBooting at t=30s")
      return (store, clock, sm, gen)
    }

    // A. onNativeWindowSurfaceUpdated(false) invalidates current proof -> fresh 25s budget;
    //    subsequent duplicate surface-loss callback does NOT reset the fresh budget.
    do {
      let (store, clock, sm, _) = setupActiveHealthyWriteRetry(token: "BasicPage#surfaceLoss")
      store.saveRecordShouldSucceed = true
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "surface-loss: does not immediately hang at invalidation")
      }
      clock.advance(10.0)
      // Stale/duplicate surface loss after proof is already gone must NOT reset budget.
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
      clock.advance(14.9)
      expect(
        sm.currentRecord.phase == .foregroundBooting,
        "surface-loss: still foregroundBooting at 24.9s after proof ceased"
      )
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "surface-loss: must not hang before 25s fresh budget")
      }
      clock.advance(0.1)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "surface-loss: fresh 25s hang detected without double count"
      )
      expect(sm.currentRecord.confirmedFailureCount == 1, "surface-loss: count is exactly 1")
    }

    // B. onMainUIReadyRevoked(verified source) invalidates current proof -> fresh 25s budget;
    //    revoking an unrelated/stale token does NOT reset the budget.
    do {
      let (store, clock, sm, gen) = setupActiveHealthyWriteRetry(token: "BasicPage#revokedVerified")
      store.saveRecordShouldSucceed = true
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#revokedVerified"),
        "revoked-verified: verified token revoked"
      )
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "revoked-verified: must not immediately hang at revocation")
      }
      clock.advance(10.0)
      // Arbitrary/stale revocation after proof is gone must NOT reset the fresh budget.
      _ = sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#unrelated")
      clock.advance(14.9)
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "revoked-verified: must not hang before 25s fresh budget")
      }
      clock.advance(0.1)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "revoked-verified: fresh 25s hang detected"
      )
      expect(sm.currentRecord.confirmedFailureCount == 1, "revoked-verified: count is exactly 1")
    }

    // C. onMainUIStabilityProbeAck(..., hasNativeWindowSurface: false) invalidates current proof
    //    -> fresh 25s budget; no-proof invalid surface ACK never resets hang budget.
    do {
      let (store, clock, sm, gen) = setupActiveHealthyWriteRetry(token: "BasicPage#ackInvalidSurface")
      store.saveRecordShouldSucceed = true
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#ackInvalidSurface",
          challenge: "late-challenge",
          hasNativeWindowSurface: false
        ),
        "ack-invalid-surface: rejected due to missing native surface"
      )
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "ack-invalid-surface: must not immediately hang at invalidation")
      }
      clock.advance(24.9)
      if case .foregroundHangDetected = sm.evaluateTimers() {
        expect(false, "ack-invalid-surface: must not hang before 25s fresh budget")
      }
      clock.advance(0.1)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "ack-invalid-surface: fresh 25s hang detected"
      )
      expect(sm.currentRecord.confirmedFailureCount == 1, "ack-invalid-surface: count is exactly 1")
    }

    // D. No-proof controls: surface loss / invalid-surface ACK without valid proof never reset hang budget.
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
          sourceToken: "BasicPage#noProofControl"
        ),
        "no-proof-control: layout accepted"
      )
      clock.advance(20.0)
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
      _ = sm.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "BasicPage#noProofControl",
        challenge: "never-issued",
        hasNativeWindowSurface: false
      )
      clock.advance(5.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "no-proof-control: surface loss / invalid-surface ACK without proof preserves original 25s deadline"
      )
    }
  }

  // 50. Planned restart defers generation bump and readiness clearing until actual host replacement:
  //     - Responsive storage error screen whose BackgroundThread.restart rejects stays eligible on its
  //       original generation and heals via probe ACK instead of falsely counting a hang.
  //     - Hung/unresponsive restart failure keeps its active deadline intact (pending intent never waives hang)
  //       and pre-notification BG teardown fatal crashes are still counted.
  //     - Actual synchronous reload-start bumps generation once (no double bump on hostDidStart),
  //       rejects delayed old-generation UI/core checkpoints, and honors native attributed mode.
  private static func testPlannedRestartDeferredUntilActualHostReplacementAndResponsiveVsHungFailures() {
    // A. Responsive restart failure: NativeStorageBootstrapErrorScreen stays mounted after
    //    BackgroundThread.restart rejects before RCTTriggerReloadCommandNotification.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)

      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let initialGen = sm.currentRuntimeGeneration(for: "main")
      let initialBgGen = sm.currentRuntimeGeneration(for: "background")
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: initialBgGen)
      expect(sm.backgroundCoreReady, "responsive-restart-fail: bg ready before restart attempt")

      // Responsive storage error screen mounts and reports tokenized layout readiness at t=2s.
      clock.advance(2.0)
      expect(
        sm.onMainUIReady(
          generation: initialGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#1"
        ),
        "responsive-restart-fail: error screen ready accepted on gen 1"
      )

      // At t=4s (inside 5s stability window), user taps Retry/Restart -> appRestart calls preparePlannedRestart,
      // then BackgroundThread.restart rejects before RCTTriggerReloadCommandNotification fires.
      clock.advance(2.0)
      let returnedGen = sm.onPreparePlannedRestart(reason: "storage.migration.repaired", mode: .all)
      expect(returnedGen == initialGen, "responsive-restart-fail: prepare keeps gen 1")
      expect(sm.runtimeGeneration == initialGen, "responsive-restart-fail: runtimeGeneration unchanged")
      expect(sm.backgroundRuntimeGeneration == initialBgGen, "responsive-restart-fail: bg generation unchanged")
      expect(
        sm.activeMainUIReadyTokens["NativeStorageBootstrapErrorScreen#1"] == "NativeStorageBootstrapErrorScreen",
        "responsive-restart-fail: mounted screen token preserved"
      )
      expect(sm.hasJSLayoutEvidence, "responsive-restart-fail: live UI readiness preserved")
      expect(sm.backgroundCoreReady, "responsive-restart-fail: live bg readiness preserved")
      expect(sm.currentRecord.phase == .foregroundBooting, "responsive-restart-fail: phase preserved")

      // Mounted screen refocus/re-layout on its captured gen 1 remains eligible after rejection.
      expect(
        sm.onMainUIReady(
          generation: initialGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#1"
        ),
        "responsive-restart-fail: re-layout on original gen 1 still accepted"
      )

      // At t=7.1s (5.1s after initial layout at t=2s), stability challenge fires on gen 1 and responsive JS ACKs.
      clock.advance(3.1)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge
      expect(
        challenge != nil && challenge?.generation == initialGen,
        "responsive-restart-fail: stability probe issued for preserved gen 1"
      )
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: initialGen,
          sourceToken: "NativeStorageBootstrapErrorScreen#1",
          challenge: challenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "responsive-restart-fail: responsive screen ACKs probe on gen 1"
      )
      expect(sm.currentRecord.phase == .healthy, "responsive-restart-fail: heals to healthy without false hang")
      expect(sm.currentRecord.confirmedFailureCount == 0, "responsive-restart-fail: zero failure count")

      // Passing 25s does not falsely count a hang.
      clock.advance(30.0)
      expect(sm.evaluateTimers() == .idle, "responsive-restart-fail: no false hang after healing")
    }

    // B. Hung restart failure: pending restart intent must NOT waive or reset the active 25s hang deadline,
    //    whether no UI mounted or a wedged tokenized UI never ACKs its stability probe.
    do {
      // B1. No UI ready; preparePlannedRestart called at t=10s; restart rejects -> hangs at t=25s (not t=35s).
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)

      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(10.0)
      _ = sm.onPreparePlannedRestart(reason: "storage.retry", mode: .all)
      clock.advance(15.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "hung-restart-no-ui: active deadline preserved and hang counted at original 25s"
      )
    }
    do {
      // B2. Tokenized UI mounted at t=2s, preparePlannedRestart at t=3s, restart rejects, JS wedges (no ACK) -> hangs at t=25s.
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)

      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      clock.advance(2.0)
      expect(
        sm.onMainUIReady(
          generation: sm.runtimeGeneration,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#2"
        ),
        "hung-restart-wedged-ui: initial token registered"
      )
      clock.advance(1.0)
      _ = sm.onPreparePlannedRestart(reason: "storage.retry", mode: .all)

      clock.advance(4.5)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge != nil, "hung-restart-wedged-ui: probe issued for wedged UI")
      // Wedged JS never ACKs the probe; advancing to original 25s deadline must still count hang.
      clock.advance(17.6)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 1),
        "hung-restart-wedged-ui: pending intent does not waive hang when JS fails to ACK"
      )
    }

    // C. Pre-notification BG teardown fatal crash is still counted in both foregroundBooting and initializing.
    do {
      // C1. Fatal crash during SDK BG teardown before RCTTriggerReloadCommandNotification while foregroundBooting.
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: builtinId)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      _ = sm1.onPreparePlannedRestart(reason: "ota.install", mode: .all)
      // Process crashes fatally during BackgroundThreadManager BG teardown before reload notification.

      let sm2 = makeMachine(persistence: store, clock: clock)
      let launch2 = sm2.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: false
      )
      expect(launch2.record.confirmedFailureCount == 1, "pre-notif-crash-fg: fatal crash counted")
      expect(launch2.record.lastOutcome == .settledForegroundAbnormalExit, "pre-notif-crash-fg: settled as foreground abnormal exit")
    }
    do {
      // C2. Fatal crash during SDK BG teardown before RCTTriggerReloadCommandNotification while initializing.
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: builtinId)
      _ = sm1.onPreparePlannedRestart(reason: "ota.install", mode: .all)
      // Process crashes fatally before backgroundReady or reload notification.

      let sm2 = makeMachine(persistence: store, clock: clock)
      let launch2 = sm2.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .confirmedNativeCrash,
        isHarnessMode: false
      )
      expect(launch2.record.confirmedFailureCount == 1, "pre-notif-crash-init: fatal crash counted")
      expect(launch2.record.lastOutcome == .settledEarlyCrash, "pre-notif-crash-init: settled as early crash")
    }

    // D. Old delayed checkpoints (UI + core + probe ACK + legacy) rejected AFTER actual reload,
    //    with NO double generation bump across prepare -> onHostReloadWillStart -> onHostStarted.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)

      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let oldMainGen = sm.currentRuntimeGeneration(for: "main")
      let oldBgGen = sm.currentRuntimeGeneration(for: "background")
      expect(oldMainGen == 1 && oldBgGen == 1, "post-reload-reject: initial gens are 1")
      markCoreRuntimesReady(sm)

      // Gen 1 UI reports ready and receives a stability challenge (not yet ACKed).
      expect(
        sm.onMainUIReady(
          generation: oldMainGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#old"
        ),
        "post-reload-reject: gen 1 UI ready accepted"
      )
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let oldChallenge = sm.pendingStabilityChallenge
      expect(oldChallenge != nil, "post-reload-reject: gen 1 challenge issued")

      // Prepare planned restart does NOT bump generation yet.
      let genAfterPrepare = sm.onPreparePlannedRestart(reason: "ota.install", mode: .all)
      expect(genAfterPrepare == oldMainGen, "post-reload-reject: prepare does not bump gen")
      expect(sm.currentRuntimeGeneration(for: "background") == oldBgGen, "post-reload-reject: prepare does not bump bg gen")

      // Actual synchronous reload-start bumps main & bg generations ONCE (1 -> 2) and clears gen 1 readiness.
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): ota.install")
      expect(sm.runtimeGeneration == 2, "post-reload-reject: reloadWillStart bumps main gen once to 2")
      expect(sm.backgroundRuntimeGeneration == 2, "post-reload-reject: reloadWillStart bumps bg gen once to 2")
      expect(sm.activeMainUIReadyTokens.isEmpty, "post-reload-reject: gen 1 tokens cleared on reload")
      expect(sm.pendingStabilityChallenge == nil, "post-reload-reject: gen 1 challenge cleared on reload")

      // Delayed gen 1 checkpoints arriving AFTER actual reload must ALL be rejected.
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: oldMainGen,
          sourceToken: "BasicPage#old",
          challenge: oldChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "post-reload-reject: delayed gen 1 probe ACK rejected"
      )
      expect(
        !sm.onMainUIReady(
          generation: oldMainGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#old-delayed"
        ),
        "post-reload-reject: delayed gen 1 UI ready rejected"
      )
      expect(
        !sm.onMainUIReadyRevoked(generation: oldMainGen, sourceToken: "BasicPage#old"),
        "post-reload-reject: delayed gen 1 UI revoke rejected"
      )
      expect(
        !sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true, observedGeneration: oldMainGen),
        "post-reload-reject: delayed gen 1 legacy markBootSuccess rejected"
      )
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: oldMainGen)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: oldBgGen)
      expect(!sm.mainCoreReady && !sm.backgroundCoreReady, "post-reload-reject: delayed gen 1 core checkpoints rejected")

      // Replacement host finishes starting -> NO double bump!
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == 2, "post-reload-reject: hostDidStart does not double-bump main gen")
      expect(sm.backgroundRuntimeGeneration == 2, "post-reload-reject: hostDidStart does not double-bump bg gen")

      // New gen 2 checkpoints are accepted and heal cleanly.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 2)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: 2)
      expect(sm.mainCoreReady && sm.backgroundCoreReady, "post-reload-reject: gen 2 core checkpoints accepted")
      expect(
        sm.onMainUIReady(
          generation: 2,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#new"
        ),
        "post-reload-reject: gen 2 UI ready accepted"
      )
      clock.advance(5.1)
      _ = sm.evaluateTimers()
      let newChallenge = sm.pendingStabilityChallenge
      expect(newChallenge != nil && newChallenge?.generation == 2, "post-reload-reject: gen 2 probe issued")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 2,
          sourceToken: "BasicPage#new",
          challenge: newChallenge!.challenge,
          hasNativeWindowSurface: true
        ),
        "post-reload-reject: gen 2 probe ACK accepted"
      )
      expect(sm.currentRecord.phase == .healthy, "post-reload-reject: gen 2 heals cleanly")
    }

    // E. Native attributed mode always wins: abandoned `.ui` prepare cannot leak into a later
    //    unattributed reload, while an attributed `.ui` reload retains BG even after `.all` prepare.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: 1)
      expect(sm.backgroundCoreReady, "attributed-mode: bg ready initially")

      // Abandoned UI prepare followed by unattributed reload must NOT retain BG.
      _ = sm.onPreparePlannedRestart(reason: "setting.language", mode: .ui)
      sm.onHostReloadWillStart(identity: builtinId, reason: "RCTReloadCommand")
      expect(!sm.backgroundCoreReady, "attributed-mode: unattributed reload clears BG despite earlier ui prepare")
      expect(sm.backgroundRuntimeGeneration == 2, "attributed-mode: unattributed reload bumps BG gen")
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == 2 && sm.backgroundRuntimeGeneration == 2, "attributed-mode: no double bump")

      // Attributed same-identity UI reload wins even if an earlier prepare passed `.all`.
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: 2)
      expect(sm.backgroundCoreReady, "attributed-mode: gen 2 bg ready")
      _ = sm.onPreparePlannedRestart(reason: "stale.all", mode: .all)
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): setting.language")
      expect(sm.runtimeGeneration == 3, "attributed-mode: attributed ui reload bumps main gen to 3")
      expect(sm.backgroundRuntimeGeneration == 2, "attributed-mode: attributed ui reload retains BG gen 2")
      expect(sm.backgroundCoreReady, "attributed-mode: attributed ui reload retains BG readiness")
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == 3 && sm.backgroundRuntimeGeneration == 2, "attributed-mode: no double bump on ui reload")
    }
  }

  private static func testProtectedDataAvailabilityAndUnreadableLedgerHandling() throws {
    let fm = FileManager.default

    // 1. AtomicFileStore distinguishes .missing, .corrupt, and .unavailable (permission denied).
    do {
      let tempRoot = fm.temporaryDirectory.appendingPathComponent(
        "boot-recovery-protected-data-\(UUID().uuidString)",
        isDirectory: true
      )
      try fm.createDirectory(at: tempRoot, withIntermediateDirectories: true)
      defer { try? fm.removeItem(at: tempRoot) }

      let primaryURL = tempRoot.appendingPathComponent("primary/state-v2.json")
      let fallbackURL = tempRoot.appendingPathComponent("fallback/state-v2.json")
      let store = BootRecoveryAtomicFileStore(fileURL: primaryURL, fallbackFileURL: fallbackURL)

      expect(store.loadRecordResult() == .missing, "atomic-load: missing when no files exist")

      // Write corrupt primary JSON -> .corrupt
      try fm.createDirectory(at: primaryURL.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data("not-valid-json".utf8).write(to: primaryURL)
      expect(store.loadRecordResult() == .corrupt, "atomic-load: corrupt when primary has invalid JSON")

      // Save valid record, then make primary unreadable (chmod 0o000) -> .unavailable(fallbackReadable: valid)
      let savedRecord = BootRecoveryRecord(
        recordRevision: 3,
        launchToken: "prev-valid",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundBooting,
        confirmedFailureCount: 1,
        attemptSettled: false,
        forcedRecovery: false,
        lastOutcome: .none,
        lastUpdatedAtEpochMs: 1_766_300_000_000
      )
      expect(store.saveRecord(savedRecord), "atomic-load: save valid record succeeds")
      try fm.setAttributes([.posixPermissions: 0o000], ofItemAtPath: primaryURL.path)
      defer { try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: primaryURL.path) }

      if geteuid() != 0 {
        let partialUnavailable = store.loadRecordResult()
        expect(
          partialUnavailable == .unavailable(fallbackReadable: savedRecord),
          "atomic-load: unreadable primary returns .unavailable with readable fallback"
        )

        try fm.setAttributes([.posixPermissions: 0o000], ofItemAtPath: fallbackURL.path)
        defer { try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: fallbackURL.path) }
        let bothUnavailable = store.loadRecordResult()
        expect(
          bothUnavailable == .unavailable(fallbackReadable: nil),
          "atomic-load: unreadable primary and fallback returns .unavailable(nil)"
        )
      }
    }

    // 2. Post-first-unlock locked wake: device locked (isProtectedDataAvailable == false)
    //    but ledger is readable -> does NOT defer and settles normally.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        recordRevision: 2,
        launchToken: "prev-locked-ok",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .backgroundReady,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .none,
        lastUpdatedAtEpochMs: 1_766_300_000_000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
        "locked-readable: preflight does not defer when ledger is readable"
      )
      let launch = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: false
      )
      expect(!launch.deferredForProtectedData, "locked-readable: launch proceeds without deferring")
      expect(launch.record.confirmedFailureCount == 1, "locked-readable: preserves count=1")
      expect(launch.record.phase == .initializing, "locked-readable: enters initializing")
    }

    // 3. Pre-first-unlock protected-data defer + retry preserves pending Quick Fix (userAutoRepair)
    //    and failure count, and guards early callbacks while deferred.
    do {
      let store = InMemoryPersistence()
      let pendingQuickFixRecord = BootRecoveryRecord(
        recordRevision: 5,
        launchToken: "prev-quickfix",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .recoveryShown,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: 1_766_300_000_000
      )
      store.record = pendingQuickFixRecord
      store.recordLoadResultOverride = .unavailable(fallbackReadable: nil)
      let ota = MockOtaAdapter()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, ota: ota, clock: clock)

      expect(
        sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
        "protected-defer: preflight defers when locked and ledger unavailable"
      )
      let deferredLaunch = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: false
      )
      expect(deferredLaunch.deferredForProtectedData, "protected-defer: launch returns deferredForProtectedData=true")
      expect(!deferredLaunch.shouldLatchRecoveryGate, "protected-defer: does not latch recovery while deferred")
      expect(store.saveCount == 0, "protected-defer: never overwrites ledger while deferred")
      expect(ota.deferredCleanupCalls == 0, "protected-defer: does not run Quick Fix cleanup while deferred")

      // Early callbacks while deferred are guarded and do not write.
      sm.onHostStarted()
      _ = sm.onForegroundIntent()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap")
      sm.onDidEnterBackground()
      expect(store.saveCount == 0, "protected-defer: guarded callbacks never write ledger")

      // Device unlocks: ledger becomes readable and launch retries.
      store.recordLoadResultOverride = nil
      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: true),
        "protected-retry: preflight no longer defers once unlocked"
      )
      let resumedLaunch = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: true
      )
      expect(!resumedLaunch.deferredForProtectedData, "protected-retry: launch completes after unlock")
      expect(ota.deferredCleanupCalls == 1, "protected-retry: runs pending Quick Fix OTA cleanup")
      expect(resumedLaunch.record.confirmedFailureCount == 1, "protected-retry: preserves failure count=1")
      expect(store.saveCount == 1, "protected-retry: persists settled launch record")
    }

    // 4. Inaccessible file while already unlocked: does NOT defer, does NOT overwrite ledger.
    do {
      let store = InMemoryPersistence()
      store.recordLoadResultOverride = .unavailable(fallbackReadable: nil)
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)

      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: true),
        "unlocked-unreadable: preflight never defers when device is already unlocked"
      )
      let launch = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: true
      )
      expect(!launch.deferredForProtectedData, "unlocked-unreadable: does not defer")
      expect(!launch.shouldLatchRecoveryGate, "unlocked-unreadable: does not latch recovery")
      expect(store.saveCount == 0, "unlocked-unreadable: does not overwrite ledger on launch")

      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      sm.onDidEnterBackground()
      expect(store.saveCount == 0, "unlocked-unreadable: suppresses subsequent ledger writes")
    }
  }

  // 51. Reentry recovery grace across inactive interruption (e.g. Control Center / Face ID):
  //     - Old token revoked on inactive and fresh token registered on reactivation gets a full
  //       7s continuous active grace to complete a fresh 5s stability challenge + ACK.
  //     - Uninterrupted hung process still expires at 7.0s without double count.
  //     - Repeated OS interruptions cannot mark healthy, and a continuous active interval
  //       triggers native recovery at 7.0s without double count.
  //     - Actual Home/background still consumes the single reentry grace, and process death
  //       still latches recovery at threshold.
  private static func testReentryRecoveryGraceResetsOnInactiveInterruptionAndEnforcesContinuousActiveBound() {
    func setupSettledHangAtThreshold(
      launchTag: String,
      sourceToken: String = "BasicPage#reentry-old"
    ) -> (InMemoryPersistence, FakeClock, BootRecoveryStateMachine, Int) {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-\(launchTag)",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      let gen = sm.runtimeGeneration
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: sourceToken
        ),
        "reentry-reset-\(launchTag): initial token accepted"
      )
      clock.advance(25.0)
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 2),
        "reentry-reset-\(launchTag): settles foregroundHang at count=2"
      )
      sm.onDidEnterBackground()
      return (store, clock, sm, gen)
    }

    // A. Old token revoked on inactive + fresh token on reactivation -> fresh 5s challenge + ACK heals within 7s.
    do {
      let (_, clock, sm, gen) = setupSettledHangAtThreshold(launchTag: "revoke-and-reissue")
      let reentry = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(reentry == .proceedNormal, "reentry-reset-A: reentry arms bounded grace")

      clock.advance(4.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-reset-A: still in grace at 4.0s")

      // Actual inactive interruption: shared JS hook revokes old token on inactive AppState.
      sm.onWillResignActive()
      sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#reentry-old")
      clock.advance(20.0)
      expect(sm.evaluateTimers() == .idle, "reentry-reset-A: no time charged while inactive")
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-reset-A: not healthy and not recovery while inactive")

      // Reactivate: same already-armed grace restarts from 0s.
      let reactivate = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(reactivate == .proceedNormal, "reentry-reset-A: reactivation continues same armed grace")

      // JS mounts fresh token 0.5s after reactivation.
      clock.advance(0.5)
      _ = sm.evaluateTimers()
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#reentry-fresh"
        ),
        "reentry-reset-A: fresh token accepted after reactivation"
      )

      // 4.9s after fresh token (5.4s active): stability not yet reached.
      clock.advance(4.9)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "reentry-reset-A: no challenge before 5.0s continuous stability")
      expect(sm.currentRecord.phase == .foregroundHang, "reentry-reset-A: still foregroundHang before 5.0s")

      // 5.0s after fresh token (5.5s active, within 7.0s grace): fresh challenge issued.
      clock.advance(0.1)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "reentry-reset-A: fresh stability challenge should be issued at 5.0s")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#reentry-fresh",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "reentry-reset-A: fresh challenge ACK accepted"
      )
      expect(sm.currentRecord.phase == .healthy, "reentry-reset-A: heals on fresh ACK")
      expect(sm.currentRecord.confirmedFailureCount == 0, "reentry-reset-A: failure count cleared on healthy")
    }

    // B. Hung control: uninterrupted hung process still expires at 7.0s without double count.
    do {
      let (_, clock, sm, _) = setupSettledHangAtThreshold(launchTag: "hung-control")
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "reentry-reset-B: grace armed")
      clock.advance(6.9)
      if case .pending = sm.evaluateTimers() {
        // expected
      } else {
        expect(false, "reentry-reset-B: should remain pending at 6.9s")
      }
      clock.advance(0.1)
      let expired = sm.evaluateTimers()
      expect(
        expired == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "reentry-reset-B: uninterrupted hung process expires at 7.0s"
      )
      expect(sm.currentRecord.phase == .recoveryShown, "reentry-reset-B: transitions to recoveryShown")
      expect(sm.currentRecord.confirmedFailureCount == 2, "reentry-reset-B: no double count")
    }

    // C. Repeated OS interruptions cannot mark healthy; continuous active interval triggers native recovery.
    do {
      let (_, clock, sm, _) = setupSettledHangAtThreshold(launchTag: "repeated-interruptions")
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "reentry-reset-C: grace armed")
      for cycle in 1...3 {
        clock.advance(4.0)
        _ = sm.evaluateTimers()
        expect(sm.currentRecord.phase == .foregroundHang, "reentry-reset-C: cycle \(cycle) cannot mark healthy")
        sm.onWillResignActive()
        clock.advance(5.0)
        expect(sm.evaluateTimers() == .idle, "reentry-reset-C: cycle \(cycle) inactive is idle")
        expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "reentry-reset-C: cycle \(cycle) resumes grace")
      }
      clock.advance(6.9)
      if case .pending = sm.evaluateTimers() {
        // expected
      } else {
        expect(false, "reentry-reset-C: should still be pending at 6.9s continuous active")
      }
      clock.advance(0.1)
      let expired = sm.evaluateTimers()
      expect(
        expired == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "reentry-reset-C: continuous active interval triggers native recovery at 7.0s"
      )
      expect(sm.currentRecord.confirmedFailureCount == 2, "reentry-reset-C: no double count")
    }

    // D. User returning from process death still hits threshold immediately.
    do {
      let (store, clock, _, _) = setupSettledHangAtThreshold(launchTag: "process-death")
      let nextProcess = makeMachine(persistence: store, clock: clock)
      let launch = nextProcess.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false
      )
      expect(launch.shouldLatchRecoveryGate, "reentry-reset-D: process death latches recovery gate at threshold")
      let res = nextProcess.onForegroundActive(hasValidLayoutSurface: true)
      expect(res == .showRecovery(reason: "threshold_reached"), "reentry-reset-D: foreground shows threshold recovery")
      expect(nextProcess.currentRecord.confirmedFailureCount == 2, "reentry-reset-D: count preserved")
    }
  }

  // 52. Accepted positive layout with hasNativeWindowSurface=false invalidates prior stability/challenge/proof;
  //     later visible native surface begins fresh 5s epoch, old ACK rejected; stale/revoked signal does not invalidate.
  private static func testInvalidNativeWindowSurfaceInvalidatesStabilityChallengeAndProof() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    _ = sm.onForegroundActive(hasValidLayoutSurface: true)
    markCoreRuntimesReady(sm)
    let gen = sm.runtimeGeneration

    expect(
      sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#s1"
      ),
      "native-surface-invalidation: initial positive layout accepted"
    )

    // Register and revoke a separate token so we can test revoked signal non-invalidation.
    expect(
      sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#revoked"
      ),
      "native-surface-invalidation: second token accepted"
    )
    sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#revoked")

    // Advance 5.0s to issue stability challenge.
    clock.advance(5.0)
    _ = sm.evaluateTimers()
    guard let challenge1 = sm.pendingStabilityChallenge else {
      expect(false, "native-surface-invalidation: initial challenge should be issued at 5.0s")
      return
    }

    // Stale generation report with hasNativeWindowSurface=false must be rejected and not invalidate.
    expect(
      !sm.onMainUIReady(
        generation: gen + 1,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "BasicPage",
        sourceToken: "BasicPage#stale"
      ),
      "native-surface-invalidation: stale generation rejected"
    )
    expect(sm.hasNativeWindowSurface, "native-surface-invalidation: stale signal preserves native surface")
    expect(
      sm.pendingStabilityChallenge?.challenge == challenge1.challenge,
      "native-surface-invalidation: stale signal preserves pending challenge"
    )

    // Revoked token report with hasNativeWindowSurface=false must be rejected and not invalidate.
    expect(
      !sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "BasicPage",
        sourceToken: "BasicPage#revoked"
      ),
      "native-surface-invalidation: revoked token rejected"
    )
    expect(sm.hasNativeWindowSurface, "native-surface-invalidation: revoked signal preserves native surface")
    expect(
      sm.pendingStabilityChallenge?.challenge == challenge1.challenge,
      "native-surface-invalidation: revoked signal preserves pending challenge"
    )

    // Accepted valid source report with hasNativeWindowSurface=false invalidates prior stability/challenge/proof.
    expect(
      sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "BasicPage",
        sourceToken: "BasicPage#s1"
      ),
      "native-surface-invalidation: valid source report with invalid native surface accepted"
    )
    expect(!sm.hasNativeWindowSurface, "native-surface-invalidation: native surface marked invalid")
    expect(sm.pendingStabilityChallenge == nil, "native-surface-invalidation: prior challenge invalidated")
    expect(
      !sm.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "BasicPage#s1",
        challenge: challenge1.challenge,
        hasNativeWindowSurface: true
      ),
      "native-surface-invalidation: old ACK rejected after invalidation"
    )

    // Later visible native surface begins a fresh 5s epoch.
    sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
    expect(sm.hasNativeWindowSurface, "native-surface-invalidation: native surface restored")
    clock.advance(4.9)
    _ = sm.evaluateTimers()
    expect(sm.pendingStabilityChallenge == nil, "native-surface-invalidation: fresh epoch not ready at 4.9s")

    clock.advance(0.1)
    _ = sm.evaluateTimers()
    guard let challenge2 = sm.pendingStabilityChallenge else {
      expect(false, "native-surface-invalidation: fresh challenge should be issued at 5.0s")
      return
    }
    expect(
      challenge2.challenge != challenge1.challenge,
      "native-surface-invalidation: fresh challenge differs from invalidated challenge"
    )
    expect(
      !sm.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "BasicPage#s1",
        challenge: challenge1.challenge,
        hasNativeWindowSurface: true
      ),
      "native-surface-invalidation: old ACK still rejected during fresh challenge"
    )
    expect(
      sm.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "BasicPage#s1",
        challenge: challenge2.challenge,
        hasNativeWindowSurface: true
      ),
      "native-surface-invalidation: fresh ACK accepted"
    )
    expect(sm.currentRecord.phase == .healthy, "native-surface-invalidation: transitions to healthy on fresh ACK")
  }

  // 53. Active unresolved generation has needsNativeWindowSurfaceRecheck true only after JS layout
  //     and invalid native window, false on valid/background/healthy.
  private static func testNeedsNativeWindowSurfaceRecheckConditions() {
    let store = InMemoryPersistence()
    let clock = FakeClock()
    let sm = makeMachine(persistence: store, clock: clock)

    _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
    sm.onHostStarted()
    _ = sm.onForegroundActive(hasValidLayoutSurface: false)
    markCoreRuntimesReady(sm)
    let gen = sm.runtimeGeneration

    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: false before JS layout")

    expect(
      sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: false,
        source: "BasicPage",
        sourceToken: "BasicPage#recheck"
      ),
      "surface-recheck: JS layout with invalid native surface accepted"
    )
    expect(sm.needsNativeWindowSurfaceRecheck, "surface-recheck: true after JS layout with invalid native window")

    sm.onWillResignActive()
    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: false while inactive")
    sm.onDidEnterBackground()
    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: false in background")

    _ = sm.onForegroundActive(hasValidLayoutSurface: false)
    expect(sm.needsNativeWindowSurfaceRecheck, "surface-recheck: true again on foreground active with invalid window")

    sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: false once native window is valid")

    clock.advance(5.0)
    _ = sm.evaluateTimers()
    guard let challenge = sm.pendingStabilityChallenge else {
      expect(false, "surface-recheck: challenge should be issued at 5.0s")
      return
    }
    expect(
      sm.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "BasicPage#recheck",
        challenge: challenge.challenge,
        hasNativeWindowSurface: true
      ),
      "surface-recheck: ACK accepted"
    )
    expect(sm.currentRecord.phase == .healthy, "surface-recheck: became healthy")
    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: false when healthy")

    sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
    expect(!sm.needsNativeWindowSurfaceRecheck, "surface-recheck: remains false when healthy even if surface invalidated")
  }

  // 54. count 1->2 active 25s timeout records once and arms grace automatically;
  //     uninterrupted no ACK expires at 7s shows recovery without HOME;
  //     timely valid ACK heals; inactive/background behavior retains no double count.
  private static func testActiveThresholdHangArmsGraceWithoutHomeAndHandlesAckOrBackground() {
    func setupCount1ActiveHang(launchTag: String) -> (FakeClock, BootRecoveryStateMachine, Int) {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-\(launchTag)",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration
      clock.advance(25.0)
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 2),
        "auto-grace-\(launchTag): 25s timeout records count=2 once"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "auto-grace-\(launchTag): phase is foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-\(launchTag): count is 2")
      return (clock, sm, gen)
    }

    // A. Uninterrupted no ACK expires at 7.0s and shows recovery without HOME.
    do {
      let (clock, sm, _) = setupCount1ActiveHang(launchTag: "no-ack")
      clock.advance(6.9)
      if case .pending = sm.evaluateTimers() {
        // expected
      } else {
        expect(false, "auto-grace-no-ack: still pending at 6.9s")
      }
      clock.advance(0.1)
      let expired = sm.evaluateTimers()
      expect(
        expired == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "auto-grace-no-ack: expires at 7.0s without HOME"
      )
      expect(sm.currentRecord.phase == .recoveryShown, "auto-grace-no-ack: transitions to recoveryShown")
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-no-ack: no double count")
    }

    // B. Timely valid ACK within 7.0s heals without HOME.
    do {
      let (clock, sm, gen) = setupCount1ActiveHang(launchTag: "timely-ack")
      markCoreRuntimesReady(sm)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#late-heal"
        ),
        "auto-grace-timely-ack: late UI ready accepted during grace"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "auto-grace-timely-ack: challenge should be issued at 5.0s")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#late-heal",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "auto-grace-timely-ack: valid ACK accepted"
      )
      expect(sm.currentRecord.phase == .healthy, "auto-grace-timely-ack: heals to healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "auto-grace-timely-ack: count cleared on healthy")
    }

    // C. Inactive/background behavior retains no double count and still expires at 7.0s on continuous active.
    do {
      let (clock, sm, _) = setupCount1ActiveHang(launchTag: "bg-no-double")
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-bg: count remains 2 during grace")

      sm.onWillResignActive()
      clock.advance(10.0)
      expect(sm.evaluateTimers() == .idle, "auto-grace-bg: idle while inactive")
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-bg: no double count while inactive")

      expect(
        sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal,
        "auto-grace-bg: reactivation after inactive continues armed grace"
      )
      clock.advance(3.0)
      _ = sm.evaluateTimers()
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-bg: count remains 2 after reactivation")

      sm.onDidEnterBackground()
      clock.advance(10.0)
      expect(sm.evaluateTimers() == .idle, "auto-grace-bg: idle in background")
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-bg: no double count in background")

      let reentry = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        reentry == .showRecovery(reason: "foreground_hang_threshold_reached"),
        "auto-grace-bg: background reentry without ready UI shows recovery immediately"
      )
      expect(sm.currentRecord.confirmedFailureCount == 2, "auto-grace-bg: no double count on background reentry")
    }
  }

  // 55. foregroundHang threshold grace: late valid layout at t+3 gets full 5+2s + fresh ACK;
  //     no-layout recovers at 7s; revoked/changed layout snaps back; repeated layout is bounded at +14s.
  private static func testForegroundHangGraceLateValidLayoutRevocationAndBoundedCap() {
    func setupThresholdHang(tag: String) -> (FakeClock, BootRecoveryStateMachine, Int) {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-\(tag)",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted()
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration
      clock.advance(25.0)
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 2),
        "grace-cap-\(tag): 25s timeout records count=2"
      )
      return (clock, sm, gen)
    }

    // A. Late genuine valid layout at t+3 finishes 5s stability (t+8) + fresh ACK (t+9) -> healthy.
    do {
      let (clock, sm, gen) = setupThresholdHang(tag: "late-t3-ack")
      markCoreRuntimesReady(sm)
      clock.advance(3.0)
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#t3"
        ),
        "grace-cap-late-t3-ack: layout at t+3 accepted"
      )
      // At t+7.0 (original 7s grace), must NOT expire because deadline is t+10.0.
      clock.advance(4.0)
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(delay <= 1.05, "grace-cap-late-t3-ack: next check targets 5s stability at t+8")
      } else {
        expect(false, "grace-cap-late-t3-ack: must stay pending at t+7")
      }
      // At t+8.0 (5s after t+3), stability challenge is issued.
      clock.advance(1.0)
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 2.0) < 0.05, "grace-cap-late-t3-ack: next check targets t+10 deadline (2s left)")
      } else {
        expect(false, "grace-cap-late-t3-ack: must stay pending awaiting ACK at t+8")
      }
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "grace-cap-late-t3-ack: challenge should be issued at t+8")
        return
      }
      // Fresh ACK at t+9.0 heals to healthy.
      clock.advance(1.0)
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "BasicPage#t3",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "grace-cap-late-t3-ack: fresh ACK at t+9 accepted"
      )
      expect(sm.currentRecord.phase == .healthy, "grace-cap-late-t3-ack: became healthy")
      expect(sm.currentRecord.confirmedFailureCount == 0, "grace-cap-late-t3-ack: count cleared")
    }

    // B. No layout still recovers at 7.0s.
    do {
      let (clock, sm, _) = setupThresholdHang(tag: "no-layout")
      clock.advance(6.9)
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 0.1) < 0.05, "grace-cap-no-layout: 0.1s remaining at 6.9s")
      } else {
        expect(false, "grace-cap-no-layout: still pending at 6.9s")
      }
      clock.advance(0.1)
      expect(
        sm.evaluateTimers() == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "grace-cap-no-layout: recovers at 7.0s"
      )
    }

    // C. Revoked layout before initial 7s deadline snaps deadline back to 7.0s;
    //    revoked layout after 7s recovers immediately on next evaluation.
    do {
      let (clock, sm, gen) = setupThresholdHang(tag: "revoked-early")
      markCoreRuntimesReady(sm)
      clock.advance(3.0)
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#rev1"
      )
      clock.advance(2.0) // t+5.0
      sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#rev1")
      clock.advance(1.9) // t+6.9
      if case .pending = sm.evaluateTimers() {
        // expected
      } else {
        expect(false, "grace-cap-revoked-early: pending at t+6.9")
      }
      clock.advance(0.1) // t+7.0
      expect(
        sm.evaluateTimers() == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "grace-cap-revoked-early: snaps back and recovers at t+7.0"
      )
    }
    do {
      let (clock, sm, gen) = setupThresholdHang(tag: "revoked-late")
      markCoreRuntimesReady(sm)
      clock.advance(3.0)
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#rev2"
      )
      clock.advance(5.0) // t+8.0 (past initial 7s deadline)
      sm.onMainUIReadyRevoked(generation: gen, sourceToken: "BasicPage#rev2")
      expect(
        sm.evaluateTimers() == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "grace-cap-revoked-late: recovers immediately when revoked past initial 7s deadline"
      )
    }

    // D. Repeated layout churn cannot extend past fixed absolute upper cap (initial grace + 7s = 14s).
    do {
      let (clock, sm, gen) = setupThresholdHang(tag: "bounded-cap")
      markCoreRuntimesReady(sm)
      clock.advance(3.0) // t+3
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppReady",
        sourceToken: "AppReady#churn1"
      )
      clock.advance(3.0) // t+6
      sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppReady#churn1")
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppReady",
        sourceToken: "AppReady#churn2"
      )
      clock.advance(4.0) // t+10
      sm.onMainUIReadyRevoked(generation: gen, sourceToken: "AppReady#churn2")
      _ = sm.onMainUIReady(
        generation: gen,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppReady",
        sourceToken: "AppReady#churn3"
      )
      clock.advance(3.9) // t+13.9
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 0.1) < 0.05, "grace-cap-bounded-cap: 0.1s remaining before 14s cap")
      } else {
        expect(false, "grace-cap-bounded-cap: pending at t+13.9")
      }
      clock.advance(0.1) // t+14.0
      expect(
        sm.evaluateTimers() == .showRecovery(reason: "foreground_hang_reentry_grace_expired"),
        "grace-cap-bounded-cap: recovers at fixed 14.0s cap despite repeated layout"
      )
    }
  }

  // 56. P1 #15359: New tokenized normal UI (e.g. AppStateLock) requires required runtime checkpoints
  //     before stability/challenge/ACK/healthy; preserves NativeStorageBootstrapErrorScreen, legacy
  //     untokenized/markBootSuccess compatibility, single-runtime, stale-generation rejection, and
  //     late runtime_ready starting stability while visible.
  private static func testTokenizedNormalUIRequiresRuntimeCheckpointsAndPreservesRecoveryAndLegacy() {
    // A. Lock before BG (BG stalled): AppStateLock mounts after main ready while BG is NOT ready ->
    //    must NOT issue challenge or clear failure count at 5s+; hits foregroundHang at 25s.
    //    Then BG arriving later while AppStateLock is still visible starts stability and heals.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-lock-before-bg",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1_000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let mainGen = sm.currentRuntimeGeneration(for: "main")
      let bgGen = sm.currentRuntimeGeneration(for: "background")

      // Main finishes bootstrap and fast Jotai hydration renders AppStateLock before BG is ready.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: mainGen)
      expect(sm.mainCoreReady && !sm.backgroundCoreReady, "lock-before-bg: main ready, bg pending")
      expect(
        sm.onMainUIReady(
          generation: mainGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#1"
        ),
        "lock-before-bg: AppStateLock token recorded"
      )
      expect(
        !sm.isActiveTokenEligibleForHealthy("AppStateLock#1"),
        "lock-before-bg: AppStateLock token ineligible while BG pending"
      )

      // Advancing 10s (> 5s stability) with BG stalled must NOT issue challenge or clear count.
      clock.advance(10.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "lock-before-bg: no stability challenge while BG stalled")
      expect(sm.currentRecord.phase == .foregroundBooting, "lock-before-bg: remains foregroundBooting")
      expect(sm.currentRecord.confirmedFailureCount == 1, "lock-before-bg: prior failure count preserved")

      // Stalling to 25s records foregroundHang and increments count to 2 (no false clears).
      clock.advance(15.0)
      let hangEval = sm.evaluateTimers()
      expect(
        hangEval == .foregroundHangDetected(confirmedFailureCount: 2),
        "lock-before-bg: BG stall hits foregroundHang at 25s"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "lock-before-bg: phase is foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 2, "lock-before-bg: count incremented to 2")
      expect(sm.pendingStabilityChallenge == nil, "lock-before-bg: still no challenge before BG ready")

      // BG finally arrives while AppStateLock is still visible in foregroundHang -> starts stability!
      clock.advance(1.0)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: bgGen)
      expect(
        sm.isActiveTokenEligibleForHealthy("AppStateLock#1"),
        "lock-before-bg: AppStateLock becomes eligible once BG arrives"
      )
      clock.advance(4.9)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "lock-before-bg: 4.9s after BG ready is not enough")
      clock.advance(0.1)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "lock-before-bg: challenge issued 5.0s after late BG ready")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: mainGen,
          sourceToken: "AppStateLock#1",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "lock-before-bg: ACK succeeds after BG ready"
      )
      expect(sm.currentRecord.phase == .healthy, "lock-before-bg: transitions to healthy after BG ready + ACK")
      expect(sm.currentRecord.confirmedFailureCount == 0, "lock-before-bg: clears count after healthy")
    }

    // B. BG arriving later in foregroundBooting while AppStateLock is already visible:
    //    stability starts at BG arrival time (not earlier AppStateLock layout time), then heals.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-bg-arrives-later",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1_000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let mainGen = sm.currentRuntimeGeneration(for: "main")
      let bgGen = sm.currentRuntimeGeneration(for: "background")

      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: mainGen)
      expect(
        sm.onMainUIReady(
          generation: mainGen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#later"
        ),
        "bg-later: AppStateLock recorded"
      )

      // 4.0s elapse before BG arrives; no stability progress should be credited yet.
      clock.advance(4.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "bg-later: no challenge before BG arrives")

      // BG arrives at t=4.0s -> stability window starts at t=4.0s.
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: bgGen)
      clock.advance(2.0) // t=6.0s (6s since layout, only 2s since BG ready)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "bg-later: only 2s since BG ready -> no challenge yet")

      clock.advance(3.0) // t=9.0s (5.0s since BG ready)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "bg-later: challenge issued 5.0s after BG arrival")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: mainGen,
          sourceToken: "AppStateLock#later",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "bg-later: valid ACK transitions to healthy"
      )
      expect(sm.currentRecord.phase == .healthy && sm.currentRecord.confirmedFailureCount == 0, "bg-later: healthy and cleared")
    }

    // C. Interactive recovery (NativeStorageBootstrapErrorScreen) works before BG/main readiness,
    //    AND normal token (AppStateLock) cannot prematurely ACK when only interactive recovery is eligible;
    //    revoking interactive recovery invalidates stability even while normal token remains mounted.
    do {
      let store = InMemoryPersistence()
      store.record = BootRecoveryRecord(
        launchToken: "prev-interactive-recovery",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .foregroundHang,
        confirmedFailureCount: 1,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .settledForegroundHang,
        lastUpdatedAtEpochMs: 1_000
      )
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let gen = sm.runtimeGeneration
      expect(!sm.mainCoreReady && !sm.backgroundCoreReady, "interactive-recovery: neither core runtime ready")

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#1"
        ),
        "interactive-recovery: error screen accepted without core checkpoints"
      )
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#mixed"
        ),
        "interactive-recovery: normal token also recorded"
      )
      expect(
        sm.isActiveTokenEligibleForHealthy("NativeStorageBootstrapErrorScreen#1"),
        "interactive-recovery: error screen token is eligible"
      )
      expect(
        !sm.isActiveTokenEligibleForHealthy("AppStateLock#mixed"),
        "interactive-recovery: normal token is NOT eligible without core checkpoints"
      )

      // 5s elapses -> stability challenge issued because interactive recovery source is eligible.
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let challenge1 = sm.pendingStabilityChallenge else {
        expect(false, "interactive-recovery: challenge issued at 5s")
        return
      }

      // Normal token CANNOT ACK the challenge while core runtimes are not ready!
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "AppStateLock#mixed",
          challenge: challenge1.challenge,
          hasNativeWindowSurface: true
        ),
        "interactive-recovery: normal token ACK rejected when only interactive recovery is eligible"
      )
      expect(sm.currentRecord.phase == .foregroundBooting, "interactive-recovery: not prematurely healthy")
      expect(sm.currentRecord.confirmedFailureCount == 1, "interactive-recovery: failure count preserved")

      // Revoking the interactive recovery source while normal token remains mounted invalidates stability/challenge.
      expect(
        sm.onMainUIReadyRevoked(generation: gen, sourceToken: "NativeStorageBootstrapErrorScreen#1"),
        "interactive-recovery: revoking error screen accepted"
      )
      expect(
        sm.pendingStabilityChallenge == nil,
        "interactive-recovery: revoking sole eligible source invalidates challenge despite remaining ineligible normal token"
      )

      // Re-mounting NativeStorageBootstrapErrorScreen starts fresh 5s and its own ACK succeeds without core checkpoints.
      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#2"
        ),
        "interactive-recovery: fresh error screen accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let challenge2 = sm.pendingStabilityChallenge else {
        expect(false, "interactive-recovery: fresh challenge issued for error screen")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "NativeStorageBootstrapErrorScreen#2",
          challenge: challenge2.challenge,
          hasNativeWindowSurface: true
        ),
        "interactive-recovery: error screen ACK succeeds without main/bg checkpoints"
      )
      expect(sm.currentRecord.phase == .healthy && sm.currentRecord.confirmedFailureCount == 0, "interactive-recovery: healthy")
    }

    // D. Stale generation runtime checkpoints after full reload and UI-only reload:
    //    - Full reload clears both main & bg; stale gen 1 runtime_ready cannot unlock gen 2 AppStateLock.
    //    - UI-only reload preserves BG but clears main; gen 2 AppStateLock still waits for gen 2 main checkpoint.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)

      // Full reload -> main gen 2, bg gen 2, both core flags reset.
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all): test")
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == 2 && sm.backgroundRuntimeGeneration == 2, "stale-gen: full reload bumped both gens to 2")
      expect(!sm.mainCoreReady && !sm.backgroundCoreReady, "stale-gen: core flags cleared")

      expect(
        sm.onMainUIReady(
          generation: 2,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#gen2"
        ),
        "stale-gen: gen 2 AppStateLock recorded"
      )

      // Stale gen 1 checkpoints must be ignored and keep gen 2 AppStateLock ineligible.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 1)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: 1)
      expect(!sm.mainCoreReady && !sm.backgroundCoreReady, "stale-gen: gen 1 checkpoints rejected")
      clock.advance(6.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "stale-gen: stale checkpoints cannot start stability")

      // Current gen 2 checkpoints unlock stability -> 5s -> ACK -> healthy.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 2)
      sm.onBackgroundRuntimeReady(source: "background_entry", generation: 2)
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let gen2Challenge = sm.pendingStabilityChallenge else {
        expect(false, "stale-gen: gen 2 challenge issued after gen 2 checkpoints")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 2,
          sourceToken: "AppStateLock#gen2",
          challenge: gen2Challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "stale-gen: gen 2 ACK succeeds"
      )
      expect(sm.currentRecord.phase == .healthy, "stale-gen: gen 2 healthy")

      // UI-only reload -> main gen 3, bg gen 2 preserved (backgroundCoreReady == true, mainCoreReady == false).
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(ui): lang")
      sm.onHostStarted(identity: builtinId)
      expect(sm.runtimeGeneration == 3 && sm.backgroundRuntimeGeneration == 2, "ui-reload: main gen 3, bg gen 2")
      expect(!sm.mainCoreReady && sm.backgroundCoreReady, "ui-reload: bg preserved, main reset")

      expect(
        sm.onMainUIReady(
          generation: 3,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#gen3"
        ),
        "ui-reload: gen 3 AppStateLock recorded"
      )
      // Stale main gen 2 rejected -> still ineligible.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 2)
      clock.advance(6.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "ui-reload: stale main gen 2 cannot unlock gen 3 UI")

      // Gen 3 main checkpoint arrives (BG already ready from gen 2) -> starts stability -> heals.
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 3)
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let gen3Challenge = sm.pendingStabilityChallenge else {
        expect(false, "ui-reload: gen 3 challenge issued after gen 3 main checkpoint")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 3,
          sourceToken: "AppStateLock#gen3",
          challenge: gen3Challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "ui-reload: gen 3 ACK succeeds"
      )
      expect(sm.currentRecord.phase == .healthy, "ui-reload: gen 3 healthy")
    }

    // E. Legacy compatibility (untokenized + legacy markBootSuccess) & Single-runtime mode:
    //    - Legacy untokenized and markBootSuccess paths still work without runtime checkpoints.
    //    - Single-runtime mode requires mainCoreReady (not backgroundCoreReady) for normal tokenized UI.
    do {
      // E1: Legacy untokenized in dual-runtime without runtime checkpoints.
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        sm.onMainUIReady(
          generation: sm.runtimeGeneration,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "legacy_markBootSuccess",
          sourceToken: nil
        ),
        "legacy-compat: untokenized accepted without runtime checkpoints"
      )
      clock.advance(5.0)
      expect(sm.evaluateTimers() == .becameHealthy, "legacy-compat: untokenized becomes healthy without runtime checkpoints")
    }
    do {
      // E2: Legacy markBootSuccess observer in dual-runtime without runtime checkpoints.
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(
        sm.onLegacyMarkBootSuccessObserved(
          hasValidLayoutSurface: true,
          observedGeneration: sm.runtimeGeneration
        ),
        "legacy-observer: markBootSuccess accepted without runtime checkpoints"
      )
      clock.advance(5.0)
      expect(sm.evaluateTimers() == .becameHealthy, "legacy-observer: becomes healthy without runtime checkpoints")
    }
    do {
      // E3: Single-runtime mode (requiresBackgroundRuntimeCheckpoint == false):
      //     requires mainCoreReady, does NOT require backgroundCoreReady.
      var singleConfig = BootRecoveryConfig.default
      singleConfig.requiresBackgroundRuntimeCheckpoint = false
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock, config: singleConfig)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm.runtimeGeneration

      expect(
        sm.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#single"
        ),
        "single-runtime: AppStateLock recorded"
      )
      clock.advance(6.0)
      _ = sm.evaluateTimers()
      expect(sm.pendingStabilityChallenge == nil, "single-runtime: ineligible before main runtime checkpoint")

      // Main runtime checkpoint alone suffices (no BG checkpoint needed).
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: gen)
      expect(sm.mainCoreReady && !sm.backgroundCoreReady, "single-runtime: main ready, bg not needed")
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge else {
        expect(false, "single-runtime: challenge issued 5s after main checkpoint")
        return
      }
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: gen,
          sourceToken: "AppStateLock#single",
          challenge: challenge.challenge,
          hasNativeWindowSurface: true
        ),
        "single-runtime: ACK succeeds without BG checkpoint"
      )
      expect(sm.currentRecord.phase == .healthy, "single-runtime: healthy")
    }
  }

  private static func testDeferredSilentRemoteNotificationQueue() {
    var queue = DeferredSilentRemoteNotificationQueue()
    expect(DeferredSilentRemoteNotificationQueue.defaultMaxCount == 8, "deferred-push: default bound is 8")
    expect(queue.drainOnce().isEmpty, "deferred-push: empty queue drains empty")

    for i in 1...10 {
      queue.enqueue(["id": i])
    }
    expect(queue.count == 8, "deferred-push: overflow caps count at 8")

    let drained = queue.drainOnce().compactMap { $0["id"] as? Int }
    expect(drained == [3, 4, 5, 6, 7, 8, 9, 10], "deferred-push: drops oldest and preserves FIFO order")
    expect(queue.count == 0, "deferred-push: drainOnce clears queue")
    expect(queue.drainOnce().isEmpty, "deferred-push: second drainOnce is empty")

    queue.enqueue(["id": 11])
    queue.enqueue(["id": 12])
    queue.discardAll()
    expect(queue.count == 0, "deferred-push: discardAll clears queued payloads")
    expect(queue.drainOnce().isEmpty, "deferred-push: drainOnce after discardAll is empty")
  }

  private static func testForegroundBootingInactivePersistenceAndSettlement() throws {
    let id = builtinId

    // 1. Inactive death is neutral for both .noNativeCrash and .unavailable.
    for evidence in [PreviousCrashEvidence.noNativeCrash, PreviousCrashEvidence.unavailable] {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: id)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(4.0)
      sm1.onWillResignActive()
      expect(sm1.currentRecord.phase == .foregroundBooting, "inactive-\(evidence.rawValue): phase stays foregroundBooting in same process")
      expect(sm1.currentRecord.foregroundBootingInactive == true, "inactive-\(evidence.rawValue): persisted inactive marker set")
      expect(store.record?.foregroundBootingInactive == true, "inactive-\(evidence.rawValue): store has inactive marker")

      // Process dies before sceneDidEnterBackground.
      let sm2 = makeMachine(persistence: store, clock: clock)
      let res = sm2.onProcessLaunch(identity: id, crashEvidence: evidence, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 0, "inactive-\(evidence.rawValue): death while inactive is neutral (+0)")
      expect(res.record.lastOutcome == .settledInterrupted, "inactive-\(evidence.rawValue): outcome is settledInterrupted")
      expect(res.record.foregroundBootingInactive == false, "inactive-\(evidence.rawValue): new launch starts with inactive=false")
    }

    // 2. Confirmed native crash counts even when inactive.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: id)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(3.0)
      sm1.onWillResignActive()
      expect(store.record?.foregroundBootingInactive == true, "inactive-crash: marker persisted")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let res = sm2.onProcessLaunch(identity: id, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 1, "inactive-crash: confirmed native crash still counts (+1)")
      expect(res.record.lastOutcome == .settledForegroundAbnormalExit, "inactive-crash: outcome is settledForegroundAbnormalExit")
    }

    // 3. Returning active clears & persists inactive marker, so subsequent death counts.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: id)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(5.0)
      sm1.onWillResignActive()
      expect(store.record?.foregroundBootingInactive == true, "return-active: marker set on resign")

      let savesBeforeReturn = store.saveCount
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      expect(sm1.currentRecord.foregroundBootingInactive == false, "return-active: marker cleared in memory")
      expect(store.record?.foregroundBootingInactive == false, "return-active: marker cleared in store")
      expect(store.saveCount == savesBeforeReturn + 1, "return-active: persisted once on return")

      // Duplicate onForegroundActive does not repeat write.
      let savesAfterReturn = store.saveCount
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      expect(store.saveCount == savesAfterReturn, "return-active: duplicate active callback does not write")

      // Process dies while active -> counts.
      let sm2 = makeMachine(persistence: store, clock: clock)
      let res = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 1, "return-active: active death counts (+1)")
      expect(res.record.lastOutcome == .settledForegroundAbnormalExit, "return-active: outcome is settledForegroundAbnormalExit")
    }

    // 4. Hang threshold already reached before resignActive -> does NOT mark inactive, death charges.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: id)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      clock.advance(25.0)
      let savesBeforeResign = store.saveCount
      sm1.onWillResignActive()
      expect(sm1.currentRecord.foregroundBootingInactive == false, "threshold-resign: inactive marker not set at threshold")
      expect(store.saveCount == savesBeforeResign, "threshold-resign: no inactive write at threshold")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let res = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 1, "threshold-resign: death after threshold charges (+1)")
      expect(res.record.lastOutcome == .settledForegroundAbnormalExit, "threshold-resign: outcome is settledForegroundAbnormalExit")
    }

    // 5. Old ledger JSON without foregroundBootingInactive decodes as false and charges.
    do {
      let oldJson = """
      {
        "schemaVersion": 2,
        "recordRevision": 3,
        "launchToken": "old-launch",
        "nativeAppVersion": "\(id.nativeAppVersion)",
        "nativeBuildNumber": "\(id.nativeBuildNumber)",
        "bundleIdentity": "\(id.bundleIdentity)",
        "phase": "foregroundBooting",
        "confirmedFailureCount": 0,
        "attemptSettled": false,
        "forcedRecovery": false,
        "lastOutcome": "none",
        "lastUpdatedAtEpochMs": 1000
      }
      """
      let decoded = try JSONDecoder().decode(BootRecoveryRecord.self, from: Data(oldJson.utf8))
      expect(decoded.foregroundBootingInactive == false, "old-decode: missing field defaults to false")

      let store = InMemoryPersistence()
      store.record = decoded
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      let res = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 1, "old-decode: legacy foregroundBooting still charges (+1)")
      expect(res.record.lastOutcome == .settledForegroundAbnormalExit, "old-decode: outcome is settledForegroundAbnormalExit")
    }

    // 6. Pending verified healthy proof + resignActive resets hang budget and marks inactive (neutral on death).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onHostStarted(identity: id)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      let gen = sm1.runtimeGeneration
      sm1.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: gen)
      sm1.onBackgroundRuntimeReady(source: "background_entry", generation: sm1.backgroundRuntimeGeneration)
      expect(
        sm1.onMainUIReady(
          generation: gen,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppStateLock",
          sourceToken: "AppStateLock#proof"
        ),
        "healthy-proof-resign: UI ready recorded"
      )
      clock.advance(5.0)
      _ = sm1.evaluateTimers()
      guard let challenge = sm1.pendingStabilityChallenge else {
        expect(false, "healthy-proof-resign: challenge expected")
        return
      }
      // Fail healthy persist so pendingVerifiedHealthyProof is held, then advance past hang threshold.
      store.saveRecordShouldSucceed = false
      _ = sm1.onMainUIStabilityProbeAck(
        generation: gen,
        sourceToken: "AppStateLock#proof",
        challenge: challenge.challenge,
        hasNativeWindowSurface: true
      )
      expect(sm1.currentRecord.phase == .foregroundBooting, "healthy-proof-resign: still foregroundBooting after failed persist")
      clock.advance(26.0)
      store.saveRecordShouldSucceed = true
      sm1.onWillResignActive()
      expect(sm1.currentRecord.foregroundBootingInactive == true, "healthy-proof-resign: marks inactive because healthy proof reset hang budget")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let res = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(res.record.confirmedFailureCount == 0, "healthy-proof-resign: inactive death is neutral (+0)")
    }

    // 7. Duplicate onWillResignActive callbacks do not cause repeated writes.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: id)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      let savesBeforeFirstResign = store.saveCount
      sm.onWillResignActive()
      expect(store.saveCount == savesBeforeFirstResign + 1, "multi-resign: first resign writes once")
      sm.onWillResignActive()
      sm.onWillResignActive()
      expect(store.saveCount == savesBeforeFirstResign + 1, "multi-resign: duplicate resigns do not write")
    }
  }

  private static func testMissingLedgerProtectedUserStorageProbeAndDeferral() throws {
    let fm = FileManager.default
    let tmpDir = fm.temporaryDirectory
      .appendingPathComponent("BootRecoveryStorageProbeTest-\(UUID().uuidString)", isDirectory: true)
    try fm.createDirectory(at: tmpDir, withIntermediateDirectories: true)
    defer {
      // Restore permissions before cleanup in case a test left chmod 0o000.
      if let enumerator = fm.enumerator(at: tmpDir, includingPropertiesForKeys: nil) {
        for case let url as URL in enumerator {
          _ = chmod(url.path, 0o700)
        }
      }
      try? fm.removeItem(at: tmpDir)
    }

    let docsDir = tmpDir.appendingPathComponent("Documents", isDirectory: true)
    let mmkvDir = docsDir.appendingPathComponent("mmkv", isDirectory: true)
    let mmkvSettings = mmkvDir.appendingPathComponent("onekey-app-setting", isDirectory: false)
    let v5Realm = docsDir.appendingPathComponent("OneKeyV5", isDirectory: false)
    let v4Realm = docsDir.appendingPathComponent("default.realm", isDirectory: false)
    let asyncDir = tmpDir
      .appendingPathComponent("AppSupport", isDirectory: true)
      .appendingPathComponent("so.onekey.app.wallet", isDirectory: true)
      .appendingPathComponent("RCTAsyncLocalStorage_V1", isDirectory: true)
    let candidates = [mmkvSettings, v5Realm, v4Realm, asyncDir]
    let probe = BootRecoveryProtectedStorageProbe(candidateURLs: candidates)

    // 1. Genuinely new install: none of the candidate paths exist -> .missing, no files created.
    expect(probe.probe() == .missing, "probe: empty container returns .missing")
    expect(!fm.fileExists(atPath: mmkvSettings.path), "probe: does not create sentinel files")

    // 2. Readable existing user storage (Class C after first unlock) -> .readable, contents untouched.
    try fm.createDirectory(at: mmkvDir, withIntermediateDirectories: true)
    let originalData = Data("opaque-settings-bytes".utf8)
    try originalData.write(to: mmkvSettings)
    expect(probe.probe() == .readable, "probe: readable mmkv settings returns .readable")
    expect((try? Data(contentsOf: mmkvSettings)) == originalData, "probe: read-only, never mutates file")

    // 3. Inaccessible regular file (chmod 0o000 -> EACCES) -> .inaccessible.
    expect(chmod(mmkvSettings.path, 0o000) == 0, "probe: chmod 0o000 succeeded")
    expect(probe.probe() == .inaccessible, "probe: unreadable mmkv settings returns .inaccessible")
    _ = chmod(mmkvSettings.path, 0o600)
    try fm.removeItem(at: mmkvSettings)

    // 4. Legacy RCTAsyncLocalStorage_V1 directory with inaccessible manifest.json -> .inaccessible.
    try fm.createDirectory(at: asyncDir, withIntermediateDirectories: true)
    let manifest = asyncDir.appendingPathComponent("manifest.json", isDirectory: false)
    try Data("{}".utf8).write(to: manifest)
    expect(probe.probe() == .readable, "probe: readable RCTAsyncLocalStorage_V1 returns .readable")
    expect(chmod(manifest.path, 0o000) == 0, "probe: chmod 0o000 on manifest.json succeeded")
    expect(probe.probe() == .inaccessible, "probe: inaccessible manifest.json inside directory returns .inaccessible")
    _ = chmod(manifest.path, 0o600)

    // 5. Error classification helpers cover EPERM, EACCES, NSFileReadNoPermissionError, and nested underlying errors.
    let eperm = NSError(domain: NSPOSIXErrorDomain, code: Int(EPERM))
    let eacces = NSError(domain: NSPOSIXErrorDomain, code: Int(EACCES))
    let cocoaNoPerm = NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoPermissionError)
    let nestedEperm = NSError(
      domain: "TestWrapperDomain",
      code: 99,
      userInfo: [NSUnderlyingErrorKey: eperm]
    )
    let enoent = NSError(domain: NSPOSIXErrorDomain, code: Int(ENOENT))
    let cocoaNoFile = NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoSuchFileError)
    expect(BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(eperm), "classify: EPERM")
    expect(BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(eacces), "classify: EACCES")
    expect(BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(cocoaNoPerm), "classify: NSFileReadNoPermissionError")
    expect(BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(nestedEperm), "classify: nested EPERM")
    expect(!BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(enoent), "classify: ENOENT is not permission error")
    expect(BootRecoveryProtectedStorageProbe.isMissingFileError(enoent), "classify: ENOENT is missing")
    expect(BootRecoveryProtectedStorageProbe.isMissingFileError(cocoaNoFile), "classify: NSFileReadNoSuchFileError is missing")

    // 6. State machine: missing ledger + missing provenance + locked + inaccessible storage -> defers before identity/writes.
    do {
      let store = InMemoryPersistence()
      store.legacyFailCount = 2
      store.legacyAppVersion = "6.8.0"
      let clock = FakeClock()
      var probeCalls = 0
      var identityCalls = 0
      let sm = BootRecoveryStateMachine(
        config: .default,
        persistence: store,
        otaAdapter: MockOtaAdapter(),
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic },
        probeProtectedUserStorage: {
          probeCalls += 1
          return .inaccessible
        }
      )
      expect(
        sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
        "missing-ledger-inaccessible: preflight defers when locked"
      )
      expect(probeCalls == 1, "missing-ledger-inaccessible: preflight invoked probe once")

      let res = sm.onProcessLaunch(
        resolveIdentity: {
          identityCalls += 1
          return builtinId
        },
        crashEvidence: .unavailable,
        isHarnessMode: false,
        isProtectedDataAvailable: false
      )
      expect(res.deferredForProtectedData, "missing-ledger-inaccessible: process launch defers")
      expect(identityCalls == 0, "missing-ledger-inaccessible: identity resolver not called while deferred")
      expect(store.saveCount == 0, "missing-ledger-inaccessible: no ledger writes while deferred")
      expect(store.legacyFailCount == 2, "missing-ledger-inaccessible: legacy defaults untouched while deferred")
    }

    // 7. Missing ledger + locked + readable storage (Class C after first unlock) -> proceeds normally.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = BootRecoveryStateMachine(
        config: .default,
        persistence: store,
        otaAdapter: MockOtaAdapter(),
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic },
        probeProtectedUserStorage: { .readable }
      )
      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
        "missing-ledger-readable: preflight does not defer when Class C storage is readable"
      )
      let res = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: false
      )
      expect(!res.deferredForProtectedData, "missing-ledger-readable: launch proceeds normally")
      expect(store.saveCount == 1, "missing-ledger-readable: writes initial v2 ledger")
    }

    // 8. Missing ledger + locked + missing storage (genuinely new install) -> proceeds normally.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = BootRecoveryStateMachine(
        config: .default,
        persistence: store,
        otaAdapter: MockOtaAdapter(),
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic },
        probeProtectedUserStorage: { .missing }
      )
      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
        "new-install-locked: preflight does not defer"
      )
      let res = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: false
      )
      expect(!res.deferredForProtectedData, "new-install-locked: launch proceeds normally")
    }

    // 9. Normal unlocked startup (isProtectedDataAvailable == true): never defers and skips probe.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      var probeCalls = 0
      let sm = BootRecoveryStateMachine(
        config: .default,
        persistence: store,
        otaAdapter: MockOtaAdapter(),
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic },
        probeProtectedUserStorage: {
          probeCalls += 1
          return .inaccessible
        }
      )
      expect(
        !sm.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: true),
        "unlocked: preflight never defers"
      )
      let res = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: false,
        isProtectedDataAvailable: true
      )
      expect(!res.deferredForProtectedData, "unlocked: launch proceeds normally")
      expect(probeCalls == 0, "unlocked: storage probe is skipped")
    }

    // 10. Harness mode with locked + inaccessible storage: bypasses without deferring or probing.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      var probeCalls = 0
      let sm = BootRecoveryStateMachine(
        config: .default,
        persistence: store,
        otaAdapter: MockOtaAdapter(),
        nowEpochMs: { clock.epochMs },
        monotonicNow: { clock.monotonic },
        probeProtectedUserStorage: {
          probeCalls += 1
          return .inaccessible
        }
      )
      let res = sm.onProcessLaunch(
        identity: builtinId,
        crashEvidence: .noNativeCrash,
        isHarnessMode: true,
        isProtectedDataAvailable: false
      )
      expect(!res.deferredForProtectedData, "harness-locked: bypasses without deferring")
      expect(probeCalls == 0, "harness-locked: storage probe is skipped")
      expect(store.saveCount == 0, "harness-locked: production ledger untouched")
    }
  }

  private static func testColdForegroundIntentInactiveMarkerAndSettlementRegressions() {
    let id = builtinId

    // 1. Cold intent -> death without active evidence (noNativeCrash / unavailable) is neutral (+0)
    //    and preserves prior confirmedFailureCount.
    for evidence in [PreviousCrashEvidence.noNativeCrash, .unavailable] {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      // Seed prior count = 1 via an actual active foreground death.
      let seed = makeMachine(persistence: store, clock: clock)
      _ = seed.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = seed.onForegroundIntent()
      _ = seed.onForegroundActive(hasValidLayoutSurface: true)

      let sm1 = makeMachine(persistence: store, clock: clock)
      let l1 = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(l1.record.confirmedFailureCount == 1, "cold-intent-\(evidence.rawValue): seeded count=1")

      expect(sm1.onForegroundIntent() == .proceedNormal, "cold-intent-\(evidence.rawValue): intent proceeds")
      expect(sm1.currentRecord.phase == .foregroundBooting, "cold-intent-\(evidence.rawValue): enters foregroundBooting")
      expect(
        sm1.currentRecord.foregroundBootingInactive == true,
        "cold-intent-\(evidence.rawValue): marks foregroundBootingInactive=true before active"
      )
      expect(
        store.record?.foregroundBootingInactive == true,
        "cold-intent-\(evidence.rawValue): persisted foregroundBootingInactive=true"
      )

      // Process terminates before sceneDidBecomeActive without native crash evidence.
      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: evidence, isHarnessMode: false)
      expect(
        l2.record.confirmedFailureCount == 1,
        "cold-intent-\(evidence.rawValue): non-crash death before active is neutral and preserves prior count=1"
      )
      expect(
        l2.record.lastOutcome == .settledInterrupted,
        "cold-intent-\(evidence.rawValue): settles as interrupted"
      )
      expect(!l2.shouldLatchRecoveryGate, "cold-intent-\(evidence.rawValue): does not falsely latch recovery")
    }

    // 2. Cold intent -> confirmedNativeCrash before active STILL counts (+1).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm1.onForegroundIntent()
      expect(store.record?.foregroundBootingInactive == true, "cold-intent-crash: marker is true before active")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "cold-intent-crash: confirmedNativeCrash counts +1")
      expect(l2.record.lastOutcome == .settledForegroundAbnormalExit, "cold-intent-crash: settles as abnormal exit")
    }

    // 3. Cold intent -> onForegroundActive clears marker synchronously; subsequent death counts (+1).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm1.onForegroundIntent()
      expect(store.record?.foregroundBootingInactive == true, "intent-then-active: marker true on intent")
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      expect(sm1.currentRecord.foregroundBootingInactive == false, "intent-then-active: cleared in memory on active")
      expect(store.record?.foregroundBootingInactive == false, "intent-then-active: cleared synchronously in store")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "intent-then-active: actual active death counts +1")
      expect(l2.record.lastOutcome == .settledForegroundAbnormalExit, "intent-then-active: settles as abnormal exit")
    }

    // 4. Direct onForegroundActive without prior intent sets foregroundBootingInactive=false in a single persist.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      let savesBeforeActive = store.saveCount
      _ = sm1.onForegroundActive(hasValidLayoutSurface: true)
      expect(store.saveCount == savesBeforeActive + 1, "direct-active: persists once with inactive=false")
      expect(store.record?.foregroundBootingInactive == false, "direct-active: marker is false")
    }
  }

  private static func testActiveSceneConnectionPreflightWatchdogAndCrashAccounting() {
    let id = builtinId

    // 1. Active scene connection BEFORE cold-link/RN surface: main-thread block for >= 25s
    //    never reaches replay, yet the watchdog still counts foregroundHang and reaches recovery at threshold.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()

      // Seed 1 prior failure so the hang reaches threshold 2.
      let seed = makeMachine(persistence: store, clock: clock)
      _ = seed.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = seed.onForegroundActive(hasValidLayoutSurface: true)

      let sm = makeMachine(persistence: store, clock: clock)
      let launch = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(launch.record.confirmedFailureCount == 1, "active-scene-block: seeded count=1")

      // completeSceneConnection sees .foregroundActive -> calls onForegroundActive(hasValidLayoutSurface: false)
      // BEFORE cold-link dispatch and factory.startReactNative.
      let preflight = sm.onForegroundActive(hasValidLayoutSurface: false)
      expect(preflight == .proceedNormal, "active-scene-block: preflight proceeds")
      expect(sm.currentRecord.phase == .foregroundBooting, "active-scene-block: enters foregroundBooting")
      expect(sm.currentRecord.foregroundBootingInactive == false, "active-scene-block: marked active immediately")
      expect(sm.isForegroundActive, "active-scene-block: isForegroundActive=true before RN start")

      // Scene surface init checkpoint runs around startReactNative without perturbing active booting.
      sm.onBeginSceneSurfaceInitialization()
      expect(sm.currentRecord.phase == .foregroundBooting, "active-scene-block: surface init keeps foregroundBooting")

      // Suppose startReactNative blocks the main thread for 25s so replay never runs.
      clock.advance(25.0)
      let eval = sm.evaluateTimers()
      expect(
        eval == .foregroundHangDetected(confirmedFailureCount: 2),
        "active-scene-block: 25s watchdog counts hang even before active replay"
      )
      expect(sm.currentRecord.phase == .foregroundHang, "active-scene-block: transitions to foregroundHang")
      expect(store.record?.confirmedFailureCount == 2, "active-scene-block: persisted count=2")

      // At threshold, bounded active grace expires -> showRecovery.
      clock.advance(7.0)
      if case .showRecovery = sm.evaluateTimers() {
        expect(true, "active-scene-block: reaches showRecovery after threshold grace")
      } else {
        expect(false, "active-scene-block: expected showRecovery after threshold grace")
      }
    }

    // 2. Active scene connection blocked and killed abnormally before 25s (even without Sentry) counts +1.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm1.onForegroundActive(hasValidLayoutSurface: false)
      sm1.onBeginSceneSurfaceInitialization()
      expect(store.record?.phase == .foregroundBooting, "active-scene-kill: persisted foregroundBooting")
      expect(store.record?.foregroundBootingInactive == false, "active-scene-kill: active marker false")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "active-scene-kill: abnormal exit during active connect counts +1")
      expect(l2.record.lastOutcome == .settledForegroundAbnormalExit, "active-scene-kill: abnormal exit outcome")
    }

    // 3. Active scene connection normal completion + idempotent replay (intent -> active with real surface)
    //    preserves elapsed hang timer and reaches healthy cleanly.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeMachine(persistence: store, clock: clock)
      _ = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm.onForegroundActive(hasValidLayoutSurface: false)
      sm.onBeginSceneSurfaceInitialization()
      clock.advance(3.0)
      sm.onEndSceneSurfaceInitialization()

      // Replay from resumeDeferredSceneConnectionIfNeeded: intent then active(validLayout: true).
      expect(sm.onForegroundIntent() == .proceedNormal, "active-scene-replay: intent replay is idempotent")
      expect(sm.currentRecord.foregroundBootingInactive == false, "active-scene-replay: intent replay keeps active flag")
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "active-scene-replay: active replay proceeds")
      expect(sm.hasNativeWindowSurface, "active-scene-replay: updates native window surface to true")

      // Verify hang timer was NOT reset by replay: advancing 22s more (3 + 22 = 25s) fires hang if UI absent.
      clock.advance(21.0)
      if case .pending(let nextDelay) = sm.evaluateTimers() {
        expect(abs(nextDelay - 1.0) < 0.05, "active-scene-replay: preserves original active segment start (1s left)")
      } else {
        expect(false, "active-scene-replay: expected pending with ~1s remaining")
      }

      // Now UI reports ready -> stability completes -> healthy.
      markCoreRuntimesReady(sm)
      expect(
        sm.onMainUIReady(
          generation: sm.runtimeGeneration,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: "BasicPage#active-replay"
        ),
        "active-scene-replay: accepts UI ready"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge?.challenge ?? ""
      expect(!challenge.isEmpty, "active-scene-replay: issues stability challenge")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: sm.runtimeGeneration,
          sourceToken: "BasicPage#active-replay",
          challenge: challenge,
          hasNativeWindowSurface: true
        ),
        "active-scene-replay: ack succeeds"
      )
      expect(sm.currentRecord.phase == .healthy, "active-scene-replay: settles healthy")
    }

    // 4. Latched recovery gate on active scene connection returns showRecovery before RN startup and on replay.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm0 = makeMachine(persistence: store, clock: clock)
      _ = sm0.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm0.onRequestForcedRecovery(source: "dev_settings")

      let sm1 = makeMachine(persistence: store, clock: clock)
      let launch = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(launch.shouldLatchRecoveryGate, "active-scene-recovery: gate latched")
      if case .showRecovery = sm1.onForegroundActive(hasValidLayoutSurface: false) {
        expect(true, "active-scene-recovery: active preflight returns showRecovery")
      } else {
        expect(false, "active-scene-recovery: expected showRecovery")
      }
      if case .showRecovery = sm1.onForegroundIntent() {
        expect(true, "active-scene-recovery: replay intent also returns showRecovery")
      } else {
        expect(false, "active-scene-recovery: expected replay showRecovery")
      }
    }

    // 5. Inactive scene connection uses intent only: does NOT start 25s watchdog while inactive,
    //    stays neutral on non-crash kill, counts confirmedNativeCrash, and starts watchdog once active.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(sm1.onForegroundIntent() == .proceedNormal, "inactive-scene: intent proceeds")
      expect(sm1.currentRecord.foregroundBootingInactive == true, "inactive-scene: inactive marker set")
      expect(!sm1.isForegroundActive, "inactive-scene: not foreground active")
      clock.advance(40.0)
      expect(sm1.evaluateTimers() == .idle, "inactive-scene: 25s watchdog stays idle while inactive")

      // Non-crash death while inactive -> neutral (+0).
      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 0, "inactive-scene: non-crash kill while inactive is neutral")
      expect(l2.record.lastOutcome == .settledInterrupted, "inactive-scene: settles interrupted")

      // Confirmed native crash while inactive -> counts (+1).
      _ = sm2.onForegroundIntent()
      let sm3 = makeMachine(persistence: store, clock: clock)
      let l3 = sm3.onProcessLaunch(identity: id, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(l3.record.confirmedFailureCount == 1, "inactive-scene: confirmed native crash while inactive counts +1")
      expect(l3.record.lastOutcome == .settledForegroundAbnormalExit, "inactive-scene: settles abnormal exit")
    }

    // 6. Unattached/background scene connection remains neutral before foreground callbacks,
    //    while surface init still protects against confirmed native crashes.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeMachine(persistence: store, clock: clock)
      _ = sm1.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      markCoreRuntimesReady(sm1)
      expect(sm1.currentRecord.phase == .backgroundReady, "neutral-scene: reached backgroundReady")
      sm1.onBeginSceneSurfaceInitialization()
      expect(sm1.currentRecord.phase == .initializing, "neutral-scene: surface init reverts to initializing")
      sm1.onEndSceneSurfaceInitialization()
      expect(sm1.currentRecord.phase == .backgroundReady, "neutral-scene: restores backgroundReady")

      // Confirmed crash during unattached surface init still counts as early crash (+1).
      sm1.onBeginSceneSurfaceInitialization()
      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .confirmedNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "neutral-scene: crash during surface init counts +1")
      expect(l2.record.lastOutcome == .settledEarlyCrash, "neutral-scene: settles early crash")
    }
  }

  private static func testInteractiveStartupOperationLeaseBoundsAndLifecycle() {
    let id = builtinId

    func makeActiveGateMachine(
      persistence: InMemoryPersistence,
      clock: FakeClock,
      seedPriorFailures: Int = 1,
      maxAppResetLeaseSeconds: TimeInterval = 360.0,
      maxStorageRepairLeaseSeconds: TimeInterval = 90.0
    ) -> BootRecoveryStateMachine {
      var cfg = BootRecoveryConfig.default
      cfg.maxAppResetOperationLeaseSeconds = maxAppResetLeaseSeconds
      cfg.maxStorageRepairOperationLeaseSeconds = maxStorageRepairLeaseSeconds
      for _ in 0..<seedPriorFailures {
        let seed = makeMachine(persistence: persistence, clock: clock, config: cfg)
        _ = seed.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
        _ = seed.onForegroundActive(hasValidLayoutSurface: true)
      }
      let sm = makeMachine(persistence: persistence, clock: clock, config: cfg)
      let launch = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(
        launch.record.confirmedFailureCount == seedPriorFailures,
        "op-lease-setup: seeded count=\(seedPriorFailures)"
      )
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      markCoreRuntimesReady(sm)
      return sm
    }

    // 1. Click before 5s + slow valid 30s recoveryDrain + sequential local cleanup (> 60s, e.g. 105s)
    //    + failure/restored layout -> healthy without false hang or false healthy while busy.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)

      clock.advance(1.0)
      expect(
        sm.onMainUIReady(
          generation: 1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1"
        ),
        "op-lease-slow-reset: initial gate layout accepted"
      )

      // User clicks Continue at t=2s (before 5s stability completes).
      clock.advance(1.0)
      let started = sm.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1",
        operationToken: "AppResetStartupGate#op1",
        maxDurationSeconds: 350.0,
        hasNativeWindowSurface: true
      )
      expect(started, "op-lease-slow-reset: bounded 350s lease accepted")
      expect(sm.hasActiveInteractiveOperation, "op-lease-slow-reset: lease active")
      expect(sm.activeMainUIReadyTokens.isEmpty, "op-lease-slow-reset: atomically revoked working UI token")
      expect(sm.revokedMainUIReadyTokens.contains("AppResetStartupGate#1"), "op-lease-slow-reset: tombstoned token")
      expect(sm.currentRecord.phase == .foregroundBooting, "op-lease-slow-reset: NOT falsely marked healthy")
      expect(sm.currentRecord.confirmedFailureCount == 1, "op-lease-slow-reset: preserves prior failure count=1")
      expect(sm.currentRecord.attemptSettled == false, "op-lease-slow-reset: attempt remains unsettled")
      expect(sm.currentRecord.foregroundBootingInactive == false, "op-lease-slow-reset: stays foreground active")

      // Advance 30s (recoveryDrain) + 75s (5 slow 15s sequential cleanup stages) = 105s (> 60s!).
      clock.advance(30.0)
      if case .pending(let delayAfterDrain) = sm.evaluateTimers() {
        expect(abs(delayAfterDrain - 320.0) < 0.05, "op-lease-slow-reset: 320s remaining after 30s drain")
      } else {
        expect(false, "op-lease-slow-reset: expected pending after 30s drain")
      }
      clock.advance(75.0)
      if case .pending(let delayAfterCleanup) = sm.evaluateTimers() {
        expect(abs(delayAfterCleanup - 245.0) < 0.05, "op-lease-slow-reset: 245s remaining at 105s (> 60s)")
      } else {
        expect(false, "op-lease-slow-reset: expected pending at 105s, not hang or recovery")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "op-lease-slow-reset: still foregroundBooting at 107s")
      expect(sm.currentRecord.confirmedFailureCount == 1, "op-lease-slow-reset: failure count unchanged at 107s")
      expect(sm.pendingStabilityChallenge == nil, "op-lease-slow-reset: disabled UI never receives stability probe")

      // Reset fails at t=107s -> ends lease, restores interactive controls with fresh token without new layout.
      expect(
        sm.onEndInteractiveOperation(generation: 1, operationToken: "AppResetStartupGate#op1"),
        "op-lease-slow-reset: end lease accepted"
      )
      expect(!sm.hasActiveInteractiveOperation, "op-lease-slow-reset: lease cleared")
      // 23s of original 25s hang budget remain (2s elapsed before click).
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 23.0) < 0.05, "op-lease-slow-reset: resumed remaining 23s hang budget")
      } else {
        expect(false, "op-lease-slow-reset: expected pending 23s after lease end")
      }

      // Restored gate reports fresh token -> 5s stability + ACK -> healthy!
      expect(
        sm.onMainUIReady(
          generation: 1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#2"
        ),
        "op-lease-slow-reset: fresh token accepted on failure restore"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let challenge = sm.pendingStabilityChallenge?.challenge ?? ""
      expect(!challenge.isEmpty, "op-lease-slow-reset: stability challenge issued after restore")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 1,
          sourceToken: "AppResetStartupGate#2",
          challenge: challenge,
          hasNativeWindowSurface: true
        ),
        "op-lease-slow-reset: stability ack accepted"
      )
      expect(sm.currentRecord.phase == .healthy, "op-lease-slow-reset: settles healthy after restored controls stabilize")
      expect(sm.currentRecord.confirmedFailureCount == 0, "op-lease-slow-reset: clears prior failure count only after verified healthy")
    }

    // 2. Success restart clears lease, bumps generation, and rejects old-generation begin/end calls.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(1.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      clock.advance(1.0)
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op1",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-restart: started"
      )
      clock.advance(30.0)

      // Reset completes and triggers BackgroundThread.restart(all):auth.resetData.
      sm.onHostReloadWillStart(identity: id, reason: "BackgroundThread.restart(all):auth.resetData")
      expect(sm.runtimeGeneration == 2, "op-lease-restart: generation bumped to 2")
      expect(!sm.hasActiveInteractiveOperation, "op-lease-restart: lease cleared on reload")
      expect(
        !sm.onEndInteractiveOperation(generation: 1, operationToken: "AppResetStartupGate#op1"),
        "op-lease-restart: stale generation end rejected"
      )
      expect(
        !sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op2",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-restart: stale generation begin rejected"
      )
      // Fresh generation 2 has normal 25s watchdog active immediately.
      clock.advance(25.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "op-lease-restart: generation 2 watchdog fires normally at 25s if post-restart UI hangs"
      )
    }

    // 3. Unmount / early end tombstone prevents late in-flight begin from activating lease while still revoking token.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      // Unmount sends end before begin hops through main queue.
      expect(
        sm.onEndInteractiveOperation(generation: 1, operationToken: "AppResetStartupGate#op-early"),
        "op-lease-unmount: early end tombstoned"
      )
      let started = sm.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1",
        operationToken: "AppResetStartupGate#op-early",
        maxDurationSeconds: 60.0,
        hasNativeWindowSurface: true
      )
      expect(!started, "op-lease-unmount: late begin rejected by tombstone")
      expect(!sm.hasActiveInteractiveOperation, "op-lease-unmount: no active lease")
      expect(sm.activeMainUIReadyTokens.isEmpty, "op-lease-unmount: source token still revoked")
    }

    // 4. Hang after hard cap (360s default, clamped even if caller requests huge timeout, non-stackable).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(
        persistence: store,
        clock: clock,
        seedPriorFailures: 1,
        maxAppResetLeaseSeconds: 360.0
      )
      clock.advance(2.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      // Request 9999s -> clamped to 360s hard cap.
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op-cap",
          maxDurationSeconds: 9999.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-cap: accepted with clamped 360s cap"
      )

      // At cap (t=362s): lease expires, resumes remaining 23s hang budget.
      clock.advance(360.0)
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 23.0) < 0.05, "op-lease-cap: expires at 360s cap with 23s remaining")
      } else {
        expect(false, "op-lease-cap: expected pending 23s at exact cap expiry")
      }
      expect(!sm.hasActiveInteractiveOperation, "op-lease-cap: lease cleared on expiry")

      // Cannot re-extend startup in same generation after cap is exhausted!
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#2"
      )
      let reextend = sm.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#2",
        operationToken: "AppResetStartupGate#op-cap-2",
        maxDurationSeconds: 350.0,
        hasNativeWindowSurface: true
      )
      expect(!reextend, "op-lease-cap: cumulative generation cap prevents infinite extension")
      expect(sm.activeMainUIReadyTokens.isEmpty, "op-lease-cap: denied re-extension still revokes token")

      // Advancing remaining 23s detects hang -> count=2 -> grace expires -> showRecovery!
      clock.advance(23.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "op-lease-cap: real hang detected after cap + remaining budget"
      )
      clock.advance(7.0)
      if case .showRecovery = sm.evaluateTimers() {
        expect(true, "op-lease-cap: reaches showRecovery after threshold hang")
      } else {
        expect(false, "op-lease-cap: expected showRecovery")
      }
    }

    // 4b. Single-jump overshoot past cap + remaining budget detects hang immediately.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(
        persistence: store,
        clock: clock,
        seedPriorFailures: 1,
        maxAppResetLeaseSeconds: 360.0
      )
      clock.advance(2.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      _ = sm.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1",
        operationToken: "AppResetStartupGate#op-overshoot",
        maxDurationSeconds: 360.0,
        hasNativeWindowSurface: true
      )
      clock.advance(385.0) // 360s cap + 25s overshoot (2 + 25 = 27s >= 25s)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "op-lease-overshoot: immediate hang detection when timer wakes past cap+budget"
      )
    }

    // 5. Unauthorized / missing-token / non-allowlisted callers are rejected and cannot pause watchdog.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 0)

      // 5a. Non-allowlisted source ("BasicPage") with valid token -> rejected (and token revoked).
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#1"
      )
      expect(
        !sm.onBeginInteractiveOperation(
          generation: 1,
          source: "BasicPage",
          sourceToken: "BasicPage#1",
          operationToken: "BasicPage#op1",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-auth: non-allowlisted BasicPage rejected"
      )
      expect(!sm.hasActiveInteractiveOperation, "op-lease-auth: no lease created for BasicPage")

      // 5b. Allowlisted source without an active laid-out token -> rejected.
      expect(
        !sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#nonexistent",
          operationToken: "AppResetStartupGate#op-missing",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-auth: missing/unlaid-out token rejected"
      )
      expect(!sm.hasActiveInteractiveOperation, "op-lease-auth: no lease without prior layout token")

      // 5c. Missing native window surface -> rejected.
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#2"
      )
      expect(
        !sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#2",
          operationToken: "AppResetStartupGate#op-nosurface",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: false
        ),
        "op-lease-auth: missing native surface rejected"
      )
      expect(sm.activeMainUIReadyTokens.isEmpty, "op-lease-auth: token still revoked when surface invalid")
    }

    // 6. Active confirmed crashes (and active abnormal kills) during ongoing lease STILL count (+1)!
    for evidence in [PreviousCrashEvidence.confirmedNativeCrash, .noNativeCrash] {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(1.0)
      _ = sm1.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      clock.advance(1.0)
      expect(
        sm1.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op-crash",
          maxDurationSeconds: 60.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-crash-\(evidence.rawValue): lease active"
      )
      clock.advance(10.0)
      // Process dies while foreground active during reset.
      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: evidence, isHarnessMode: false)
      expect(
        l2.record.confirmedFailureCount == 2,
        "op-lease-crash-\(evidence.rawValue): active crash/kill still counts (+1 -> 2)"
      )
      expect(l2.shouldLatchRecoveryGate, "op-lease-crash-\(evidence.rawValue): reaches recovery threshold")
      expect(
        l2.record.lastOutcome == .settledForegroundAbnormalExit,
        "op-lease-crash-\(evidence.rawValue): settles as foreground abnormal exit"
      )
    }

    // 7. Background / interruption during active lease clears lease and stays neutral (+0),
    //    while a confirmed native crash after resignActive still counts (+1).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm1 = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(2.0)
      _ = sm1.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      _ = sm1.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1",
        operationToken: "AppResetStartupGate#op-bg",
        maxDurationSeconds: 60.0,
        hasNativeWindowSurface: true
      )
      clock.advance(30.0) // 30s into ongoing lease (still under 60s cap)
      sm1.onWillResignActive()
      expect(!sm1.hasActiveInteractiveOperation, "op-lease-bg: cleared on resignActive")
      expect(sm1.currentRecord.foregroundBootingInactive == true, "op-lease-bg: marked inactive on resignActive")

      sm1.onDidEnterBackground()
      expect(sm1.currentRecord.phase == .interrupted, "op-lease-bg: background transition is neutral interrupted")
      expect(sm1.currentRecord.confirmedFailureCount == 1, "op-lease-bg: prior count preserved (+0)")

      let sm2 = makeMachine(persistence: store, clock: clock)
      let l2 = sm2.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(l2.record.confirmedFailureCount == 1, "op-lease-bg: next launch preserves count=1 (+0)")
      expect(!l2.shouldLatchRecoveryGate, "op-lease-bg: does not falsely trigger recovery")
    }

    // 8. Duplicate onForegroundActive, window-surface updates, and core-readiness callbacks while
    //    lease is active MUST NOT restart active hang accounting (so resign/background stays neutral).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(2.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op-dup-active",
          maxDurationSeconds: 350.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-dup-active: started"
      )

      // Duplicate callbacks while lease is active must NOT start activeSegmentStartMonotonic.
      clock.advance(3.0)
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "op-lease-dup-active: duplicate active")
      sm.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
      sm.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 1)

      // Advance 40s (> 25s hang threshold) while lease is still active, then resign/background.
      clock.advance(40.0)
      sm.onWillResignActive()
      expect(sm.currentRecord.phase == .foregroundBooting, "op-lease-dup-active: resign stays foregroundBooting")
      expect(sm.currentRecord.foregroundBootingInactive == true, "op-lease-dup-active: resign sets inactive marker (no fake hang)")
      sm.onDidEnterBackground()
      expect(sm.currentRecord.phase == .interrupted, "op-lease-dup-active: background settles neutral interrupted, NOT foregroundHang")
      expect(sm.currentRecord.confirmedFailureCount == 1, "op-lease-dup-active: count preserved (+0)")
    }

    // 9. Native stability proof / challenge / healthy settlement cannot succeed through unrelated or
    //    pre-existing tokens while an interactive operation lease is active.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(1.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      // Add an unrelated second visible token that already reaches the 5s stability challenge.
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "BasicPage",
        sourceToken: "BasicPage#sibling"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      let preLeaseChallenge = sm.pendingStabilityChallenge?.challenge ?? ""
      expect(!preLeaseChallenge.isEmpty, "op-lease-stability-guard: pre-lease challenge issued")

      // Starting lease MUST invalidate pre-existing stability window/challenge and block ACK/healthy.
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op-guard",
          maxDurationSeconds: 350.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-stability-guard: lease started"
      )
      expect(sm.pendingStabilityChallenge == nil, "op-lease-stability-guard: cleared pre-lease challenge")
      expect(
        !sm.onMainUIStabilityProbeAck(
          generation: 1,
          sourceToken: "BasicPage#sibling",
          challenge: preLeaseChallenge,
          hasNativeWindowSurface: true
        ),
        "op-lease-stability-guard: stale challenge ack rejected while lease active"
      )

      // Even after 10s with sibling token and legacy markBootSuccess, lease blocks healthy settlement!
      _ = sm.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true, observedGeneration: 1)
      clock.advance(10.0)
      if case .pending = sm.evaluateTimers() {
        expect(true, "op-lease-stability-guard: remains pending during lease")
      } else {
        expect(false, "op-lease-stability-guard: must not become healthy during active lease")
      }
      expect(sm.currentRecord.phase == .foregroundBooting, "op-lease-stability-guard: never marks healthy while busy")
      expect(sm.pendingStabilityChallenge == nil, "op-lease-stability-guard: never issues stability probe while busy")
    }

    // 10. Resign/background -> resume while same operation still runs resumes ONLY remaining bounded
    //     lease (never fresh cap, never counting background time); ending while backgrounded cancels resume.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(
        persistence: store,
        clock: clock,
        seedPriorFailures: 1,
        maxAppResetLeaseSeconds: 100.0
      )
      clock.advance(2.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "AppResetStartupGate",
          sourceToken: "AppResetStartupGate#1",
          operationToken: "AppResetStartupGate#op-suspend",
          maxDurationSeconds: 100.0,
          hasNativeWindowSurface: true
        ),
        "op-lease-resume: started 100s lease"
      )

      // Run 40s active, then background for 300s (background time must NOT count as hang or cap).
      clock.advance(40.0)
      sm.onWillResignActive()
      sm.onDidEnterBackground()
      expect(!sm.hasActiveInteractiveOperation, "op-lease-resume: active lease cleared on background")
      expect(sm.hasSuspendedInteractiveOperation, "op-lease-resume: remaining 60s suspended")
      expect(sm.currentRecord.phase == .interrupted, "op-lease-resume: neutral interrupted while backgrounded")
      clock.advance(300.0)

      // Return to foreground active while same operation is still running -> resumes ONLY remaining 60s!
      expect(sm.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal, "op-lease-resume: returns active")
      expect(sm.hasActiveInteractiveOperation, "op-lease-resume: resumed active lease")
      expect(!sm.hasSuspendedInteractiveOperation, "op-lease-resume: consumed suspended slot")
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 60.0) < 0.05, "op-lease-resume: resumed strictly remaining 60s (NOT fresh 100s)")
      } else {
        expect(false, "op-lease-resume: expected pending 60s")
      }

      // Advance past remaining 60s -> expires cap; full 25s active budget for this new foreground attempt runs -> hang!
      clock.advance(60.0)
      if case .pending(let hangDelay) = sm.evaluateTimers() {
        expect(abs(hangDelay - 25.0) < 0.05, "op-lease-resume: cap exhausted after remaining 60s, 25s hang budget resumes")
      } else {
        expect(false, "op-lease-resume: expected 25s hang budget after cap exhausted")
      }
      clock.advance(25.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "op-lease-resume: real hang caught after remaining lease cap expires"
      )
    }

    // 10b. Ending operation while backgrounded clears suspended lease so foreground resume runs normal watchdog.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let sm = makeActiveGateMachine(persistence: store, clock: clock, seedPriorFailures: 1)
      clock.advance(2.0)
      _ = sm.onMainUIReady(
        generation: 1,
        hasJSLayout: true,
        hasNativeWindowSurface: true,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1"
      )
      _ = sm.onBeginInteractiveOperation(
        generation: 1,
        source: "AppResetStartupGate",
        sourceToken: "AppResetStartupGate#1",
        operationToken: "AppResetStartupGate#op-bg-end",
        maxDurationSeconds: 350.0,
        hasNativeWindowSurface: true
      )
      clock.advance(10.0)
      sm.onWillResignActive()
      sm.onDidEnterBackground()
      expect(sm.hasSuspendedInteractiveOperation, "op-lease-bg-end: suspended on background")
      expect(
        sm.onEndInteractiveOperation(generation: 1, operationToken: "AppResetStartupGate#op-bg-end"),
        "op-lease-bg-end: end while backgrounded accepted"
      )
      expect(!sm.hasSuspendedInteractiveOperation, "op-lease-bg-end: cleared suspended lease")
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      expect(!sm.hasActiveInteractiveOperation, "op-lease-bg-end: does not resume ended operation")
    }

    // 11. Pre-runtime NativeStorageBootstrapErrorScreen bounded 90s repair lease:
    //     works even when core runtimes failed, revokes working token, survives >25s repair,
    //     and clamps to 90s cap (never AppReset's 360s cap).
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      var cfg = BootRecoveryConfig.default
      cfg.maxAppResetOperationLeaseSeconds = 360.0
      cfg.maxStorageRepairOperationLeaseSeconds = 90.0
      let seed = makeMachine(persistence: store, clock: clock, config: cfg)
      _ = seed.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = seed.onForegroundActive(hasValidLayoutSurface: true)

      let sm = makeMachine(persistence: store, clock: clock, config: cfg)
      _ = sm.onProcessLaunch(identity: id, crashEvidence: .noNativeCrash, isHarnessMode: false)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)
      // Intentionally DO NOT call markCoreRuntimesReady(sm): storage bootstrap failed pre-runtime!
      clock.advance(2.0)
      expect(
        sm.onMainUIReady(
          generation: 1,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#1"
        ),
        "op-lease-storage: pre-runtime error screen layout accepted"
      )
      expect(
        sm.onBeginInteractiveOperation(
          generation: 1,
          source: "NativeStorageBootstrapErrorScreen",
          sourceToken: "NativeStorageBootstrapErrorScreen#1",
          operationToken: "NativeStorageBootstrapErrorScreen#op1",
          maxDurationSeconds: 300.0, // requests 300s -> must clamp to 90s storage cap!
          hasNativeWindowSurface: true
        ),
        "op-lease-storage: pre-runtime repair lease accepted"
      )
      expect(sm.activeMainUIReadyTokens.isEmpty, "op-lease-storage: working spinner token revoked")
      clock.advance(45.0) // > 25s startup watchdog
      if case .pending(let delay) = sm.evaluateTimers() {
        expect(abs(delay - 45.0) < 0.05, "op-lease-storage: clamped to 90s cap (45s left)")
      } else {
        expect(false, "op-lease-storage: expected pending 45s")
      }
      // At 90s cap + remaining 23s hang budget -> detects hang!
      clock.advance(45.0)
      if case .pending(let hangDelay) = sm.evaluateTimers() {
        expect(abs(hangDelay - 23.0) < 0.05, "op-lease-storage: 90s cap expired, 23s hang left")
      } else {
        expect(false, "op-lease-storage: expected 23s hang budget after 90s cap")
      }
      clock.advance(23.0)
      expect(
        sm.evaluateTimers() == .foregroundHangDetected(confirmedFailureCount: 2),
        "op-lease-storage: stalled repair caught after 90s cap + remaining budget"
      )
    }
  }

  private static func testSettledHealthyTokenFastExitRearmAndPendingPersistRegressions() {
    func reachStabilityChallenge(
      _ sm: BootRecoveryStateMachine,
      clock: FakeClock,
      generation: Int,
      token: String
    ) -> String {
      markCoreRuntimesReady(sm)
      expect(
        sm.onMainUIReady(
          generation: generation,
          hasJSLayout: true,
          hasNativeWindowSurface: true,
          source: "BasicPage",
          sourceToken: token
        ),
        "settled-healthy-fast: gen \(generation) initial ready accepted"
      )
      clock.advance(5.0)
      _ = sm.evaluateTimers()
      guard let challenge = sm.pendingStabilityChallenge?.challenge else {
        preconditionFailure("FAILED: settled-healthy-fast: expected stability challenge for gen \(generation)")
      }
      return challenge
    }

    // 1. Settled healthy current-generation token signals (report/revoke/begin/end/ack) are silent no-ops
    //    with no logs or state/persistence mutations; rearming a new generation clears fast-exit and can
    //    settle healthy normally.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let logs = LogCollector()
      let sm = makeMachine(persistence: store, clock: clock, logs: logs)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let g1Challenge = reachStabilityChallenge(sm, clock: clock, generation: 1, token: "BasicPage#g1")
      expect(!sm.isSettledHealthy(forGeneration: 1), "settled-healthy-fast: false before probe ack")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 1,
          sourceToken: "BasicPage#g1",
          challenge: g1Challenge,
          hasNativeWindowSurface: true
        ),
        "settled-healthy-fast: gen 1 probe ack settles healthy"
      )
      expect(sm.isSettledHealthy(forGeneration: 1), "settled-healthy-fast: gen 1 durably settled healthy")
      expect(!sm.isSettledHealthy(forGeneration: 0) && !sm.isSettledHealthy(forGeneration: 2), "settled-healthy-fast: non-current generations false")

      logs.lines.removeAll()
      let savesBefore = store.saveCount
      let mirrorsBefore = store.mirrorWriteCount
      let activeTokensBefore = sm.activeMainUIReadyTokens

      expect(!sm.onMainUIReady(generation: 1, hasJSLayout: true, hasNativeWindowSurface: true, source: "BasicPage", sourceToken: "BasicPage#post"), "settled-healthy-fast: ready no-op")
      expect(!sm.onMainUIReadyRevoked(generation: 1, sourceToken: "BasicPage#post"), "settled-healthy-fast: revoke no-op")
      expect(!sm.onBeginInteractiveOperation(generation: 1, source: "AppResetStartupGate", sourceToken: "BasicPage#post", operationToken: "AppResetStartupGate#postOp", maxDurationSeconds: 30.0, hasNativeWindowSurface: true), "settled-healthy-fast: begin op no-op")
      expect(!sm.onEndInteractiveOperation(generation: 1, operationToken: "AppResetStartupGate#postOp"), "settled-healthy-fast: end op no-op")
      expect(!sm.onMainUIStabilityProbeAck(generation: 1, sourceToken: "BasicPage#post", challenge: g1Challenge, hasNativeWindowSurface: true), "settled-healthy-fast: probe ack no-op")

      expect(logs.lines.isEmpty, "settled-healthy-fast: zero logs emitted for healthy token signals")
      expect(store.saveCount == savesBefore && store.mirrorWriteCount == mirrorsBefore, "settled-healthy-fast: no persistence or mirror writes")
      expect(sm.activeMainUIReadyTokens == activeTokensBefore && !sm.hasActiveInteractiveOperation, "settled-healthy-fast: no token or op state mutation")
      expect(sm.currentRecord.phase == .healthy && sm.currentRecord.attemptSettled && sm.evaluateTimers() == .idle, "settled-healthy-fast: remains settled healthy and idle")

      // Rearm generation 2 -> must NOT fast-exit and must settle healthy normally.
      sm.onHostReloadWillStart(identity: builtinId, reason: "BackgroundThread.restart(all):rearm_fast_exit")
      expect(sm.runtimeGeneration == 2 && !sm.isSettledHealthy(forGeneration: 1) && !sm.isSettledHealthy(forGeneration: 2), "rearm-fast: fast-exit cleared on new generation")
      let g2Challenge = reachStabilityChallenge(sm, clock: clock, generation: 2, token: "BasicPage#g2")
      expect(
        sm.onMainUIStabilityProbeAck(
          generation: 2,
          sourceToken: "BasicPage#g2",
          challenge: g2Challenge,
          hasNativeWindowSurface: true
        ),
        "rearm-fast: gen 2 settles healthy normally"
      )
      expect(sm.isSettledHealthy(forGeneration: 2) && !sm.isSettledHealthy(forGeneration: 1), "rearm-fast: only settled gen 2 fast-exits")

      logs.lines.removeAll()
      expect(!sm.onMainUIReady(generation: 1, hasJSLayout: true, hasNativeWindowSurface: true, source: "BasicPage", sourceToken: "BasicPage#stale"), "rearm-fast: stale gen 1 still rejected")
      expect(logs.lines.contains { $0.contains("main_ui_ready rejected: stale_generation") }, "rearm-fast: stale gen 1 diagnostic log preserved")
    }

    // 2. Pending healthy persistence proof must NOT fast-exit; revocation still invalidates the
    //    unpersisted proof so a later retry cannot settle healthy.
    do {
      let store = InMemoryPersistence()
      let clock = FakeClock()
      let logs = LogCollector()
      let sm = makeMachine(persistence: store, clock: clock, logs: logs)
      _ = sm.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm.onHostStarted(identity: builtinId)
      _ = sm.onForegroundActive(hasValidLayoutSurface: true)

      let challenge = reachStabilityChallenge(sm, clock: clock, generation: 1, token: "BasicPage#pending")
      store.saveRecordShouldSucceed = false
      _ = sm.onMainUIStabilityProbeAck(
        generation: 1,
        sourceToken: "BasicPage#pending",
        challenge: challenge,
        hasNativeWindowSurface: true
      )
      expect(!sm.isSettledHealthy(forGeneration: 1), "pending-persist: not settled healthy while proof unpersisted")
      expect(sm.onMainUIReadyRevoked(generation: 1, sourceToken: "BasicPage#pending"), "pending-persist: revoke NOT fast-exited")
      expect(logs.lines.contains { $0.contains("healthy_persist_proof invalidated: revoked_token") }, "pending-persist: unpersisted proof invalidated")

      store.saveRecordShouldSucceed = true
      clock.advance(2.0)
      expect(sm.evaluateTimers() != .becameHealthy && !sm.isSettledHealthy(forGeneration: 1), "pending-persist: invalidated proof cannot settle healthy on retry")
    }
  }

  private final class EmptySearchPathFileManager: FileManager {
    override func urls(
      for directory: FileManager.SearchPathDirectory,
      in domainMask: FileManager.SearchPathDomainMask
    ) -> [URL] {
      []
    }
  }

  // 69. 5012085122 + 5012085190 regressions:
  //     - Default fallback URL lives in non-purgeable Library/OneKeyBootRecoveryFallback
  //       (never Library/Caches or temporaryDirectory, even when FileManager search paths fail).
  //     - Fallback-only Quick Fix persists durably with backup exclusion and executes deferred
  //       OTA cleanup on relaunch; dual unwritable storage fails and rolls back recovery action.
  //     - Partial save where either copy is unreadable (e.g. target chmod 0o000 under writable
  //       parent dir) preserves both files without settlement, OTA cleanup, mirror sync, or
  //       overwrites when unlocked, and executes Quick Fix once permissions recover.
  private static func testNonPurgeableDurableFallbackAndPartialUnavailableLedgerPreservation() throws {
    let fm = FileManager.default

    // 1. Default URLs never point to Caches or temporaryDirectory, including when FileManager
    //    directory lookup returns empty.
    do {
      let defaultPrimary = BootRecoveryAtomicFileStore.defaultFileURL().standardizedFileURL
      let defaultFallback = BootRecoveryAtomicFileStore.defaultFallbackFileURL().standardizedFileURL
      let cachesPath = fm.urls(for: .cachesDirectory, in: .userDomainMask).first?.standardizedFileURL.path ?? ""
      let tmpPath = fm.temporaryDirectory.standardizedFileURL.path

      expect(
        defaultPrimary.deletingLastPathComponent().lastPathComponent == BootRecoveryKeys.stateDirectoryName,
        "default-urls: primary directory is OneKeyBootRecovery"
      )
      expect(
        defaultFallback.deletingLastPathComponent().lastPathComponent == BootRecoveryKeys.fallbackStateDirectoryName,
        "default-urls: fallback directory is OneKeyBootRecoveryFallback"
      )
      expect(
        defaultPrimary.deletingLastPathComponent().deletingLastPathComponent() !=
          defaultFallback.deletingLastPathComponent().deletingLastPathComponent(),
        "default-urls: fallback uses independent parent directory from primary"
      )
      expect(
        cachesPath.isEmpty || !defaultFallback.path.hasPrefix(cachesPath),
        "default-urls: fallback must not live under Library/Caches"
      )
      expect(
        !defaultPrimary.path.hasPrefix(tmpPath) && !defaultFallback.path.hasPrefix(tmpPath),
        "default-urls: default URLs must not live under temporaryDirectory"
      )

      let emptyFM = EmptySearchPathFileManager()
      let homeLibrary = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
        .appendingPathComponent("Library", isDirectory: true)
        .standardizedFileURL
      let lookupFallbackPrimary = BootRecoveryAtomicFileStore.defaultFileURL(fileManager: emptyFM).standardizedFileURL
      let lookupFallbackSecondary = BootRecoveryAtomicFileStore.defaultFallbackFileURL(fileManager: emptyFM).standardizedFileURL
      expect(
        !lookupFallbackPrimary.path.hasPrefix(tmpPath) && !lookupFallbackSecondary.path.hasPrefix(tmpPath),
        "default-urls-empty-lookup: never degrades to temporaryDirectory"
      )
      expect(
        lookupFallbackPrimary.path.hasPrefix(homeLibrary.appendingPathComponent("Application Support", isDirectory: true).path),
        "default-urls-empty-lookup: primary falls back under NSHomeDirectory/Library/Application Support"
      )
      expect(
        lookupFallbackSecondary.path.hasPrefix(homeLibrary.appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true).path),
        "default-urls-empty-lookup: fallback falls back under NSHomeDirectory/Library/OneKeyBootRecoveryFallback"
      )
    }

    // 2. Fallback-only durable Quick Fix (primary blocked, non-purgeable fallback writable)
    //    sets backup exclusion on fallback dir/file and executes deferred OTA cleanup on relaunch.
    do {
      let tempRoot = fm.temporaryDirectory.appendingPathComponent(
        "boot-recovery-fallback-quickfix-\(UUID().uuidString)",
        isDirectory: true
      )
      try fm.createDirectory(at: tempRoot, withIntermediateDirectories: true)
      defer { try? fm.removeItem(at: tempRoot) }

      let suiteName = "so.onekey.bootrecovery.fallback-qf.\(UUID().uuidString)"
      guard let defaults = UserDefaults(suiteName: suiteName) else {
        preconditionFailure("Unable to create isolated UserDefaults suite")
      }
      defer { defaults.removePersistentDomain(forName: suiteName) }

      let blockedPrimaryDir = tempRoot.appendingPathComponent("BlockedPrimary")
      try Data("blocker".utf8).write(to: blockedPrimaryDir)
      let primaryURL = blockedPrimaryDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
      let fallbackDir = tempRoot
        .appendingPathComponent("Library", isDirectory: true)
        .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
      let fallbackURL = fallbackDir.appendingPathComponent(BootRecoveryKeys.stateFileName)

      let store = BootRecoveryAtomicFileStore(
        fileURL: primaryURL,
        fallbackFileURL: fallbackURL,
        defaults: defaults
      )
      let clock = FakeClock()
      let ota1 = MockOtaAdapter()
      let sm1 = makeMachine(persistence: store, ota: ota1, clock: clock)
      _ = sm1.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      sm1.onRequestForcedRecovery(source: "test_fallback_qf")
      expect(sm1.onRecoveryUserAction(.autoRepair), "fallback-only-qf: autoRepair succeeds via non-purgeable fallback")

      let fallbackDirValues = try fallbackDir.resourceValues(forKeys: [.isExcludedFromBackupKey])
      let fallbackFileValues = try fallbackURL.resourceValues(forKeys: [.isExcludedFromBackupKey])
      expect(fallbackDirValues.isExcludedFromBackup == true, "fallback-only-qf: fallback dir excluded from backup")
      expect(fallbackFileValues.isExcludedFromBackup == true, "fallback-only-qf: fallback file excluded from backup")
      expect(defaults.object(forKey: BootRecoveryKeys.legacyFallbackStateDefaultsKey) == nil, "fallback-only-qf: no UserDefaults v2 write")

      // Next cold launch reads durable fallback record and runs deferred Quick Fix OTA cleanup.
      let ota2 = MockOtaAdapter()
      let sm2 = makeMachine(persistence: store, ota: ota2, clock: clock)
      let launch2 = sm2.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(!launch2.shouldLatchRecoveryGate, "fallback-only-qf: relaunch does not latch recovery after cleanup")
      expect(ota2.deferredCleanupCalls == 1, "fallback-only-qf: relaunch executes deferred OTA cleanup")

      // Dual unwritable (primary blocked + fallback dir read-only): recovery action fails and rolls back.
      try fm.setAttributes([.posixPermissions: 0o555], ofItemAtPath: fallbackDir.path)
      defer { try? fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: fallbackDir.path) }
      defaults.removeObject(forKey: BootRecoveryKeys.recoveryAction)
      let sm3 = makeMachine(persistence: store, clock: clock)
      _ = sm3.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(!sm3.onRecoveryUserAction(.autoRepair), "dual-unwritable-qf: autoRepair fails when both primary and fallback fail")
      expect(!sm3.recoveryCompletedAwaitingRestart, "dual-unwritable-qf: awaitingRestart rolled back")
      expect(defaults.string(forKey: BootRecoveryKeys.recoveryAction) == nil, "dual-unwritable-qf: recoveryAction rolled back")

      // Fallback backup-exclusion failure must fail closed (both record & harness provenance)
      // rather than treating an un-excluded fallback write as durable.
      let unexcludedFallbackDir = tempRoot
        .appendingPathComponent("UnexcludedFallback", isDirectory: true)
        .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
      let unexcludedFallbackURL = unexcludedFallbackDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
      let unexcludedProvenanceFallbackURL = unexcludedFallbackDir.appendingPathComponent("fallback-harness-provenance-v1.json")
      let backupFailStore = BootRecoveryAtomicFileStore(
        fileURL: primaryURL,
        fallbackFileURL: unexcludedFallbackURL,
        defaults: defaults,
        excludeFromBackup: { _ in
          throw NSError(domain: NSCocoaErrorDomain, code: NSFileWriteNoPermissionError)
        }
      )
      let smBackupFail = makeMachine(persistence: backupFailStore, clock: clock)
      _ = smBackupFail.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(
        !smBackupFail.onRecoveryUserAction(.autoRepair),
        "fallback-backup-excl-fail: autoRepair fails closed when fallback parent cannot be excluded from backup"
      )
      expect(
        !fm.fileExists(atPath: unexcludedFallbackURL.path),
        "fallback-backup-excl-fail: state-v2.json not written when parent backup exclusion fails"
      )
      let provenance = BootRecoveryHarnessProvenanceRecord(
        productionLaunchToken: "prod-token-backup-excl",
        capturedCrashEvidence: .noNativeCrash,
        isFinalized: true,
        updatedAtEpochMs: clock.epochMs
      )
      expect(
        !backupFailStore.saveHarnessProvenance(provenance),
        "fallback-backup-excl-fail: harness provenance fails closed when fallback parent cannot be excluded from backup"
      )
      expect(
        !fm.fileExists(atPath: unexcludedProvenanceFallbackURL.path),
        "fallback-backup-excl-fail: fallback provenance file not written when parent backup exclusion fails"
      )

      // Harness provenance succeeds via non-purgeable fallback when primary is blocked and
      // excludes fallback provenance directory & file from backup.
      let provFallbackDir = tempRoot
        .appendingPathComponent("ProvFallback", isDirectory: true)
        .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
      let provFallbackURL = provFallbackDir.appendingPathComponent(BootRecoveryKeys.stateFileName)
      let provFallbackFileURL = provFallbackDir.appendingPathComponent("fallback-harness-provenance-v1.json")
      let provStore = BootRecoveryAtomicFileStore(
        fileURL: primaryURL,
        fallbackFileURL: provFallbackURL,
        defaults: defaults
      )
      expect(provStore.saveHarnessProvenance(provenance), "fallback-provenance: succeeds via non-purgeable fallback")
      expect(provStore.loadHarnessProvenance() == provenance, "fallback-provenance: round-trips from fallback")
      let provDirValues = try provFallbackDir.resourceValues(forKeys: [.isExcludedFromBackupKey])
      let provFileValues = try provFallbackFileURL.resourceValues(forKeys: [.isExcludedFromBackupKey])
      expect(provDirValues.isExcludedFromBackup == true, "fallback-provenance: fallback dir excluded from backup")
      expect(provFileValues.isExcludedFromBackup == true, "fallback-provenance: fallback file excluded from backup")
    }

    // 3. Partial save + unreadable newer copy (target chmod 0o000 under writable parent dir)
    //    while unlocked: MUST preserve both copies without settlement, OTA cleanup, mirror sync,
    //    or overwrites, and execute original Quick Fix once permissions recover.
    if geteuid() != 0 {
      func verifyPartialUnavailablePreservesNewerQuickFix(makePrimaryNewerAndUnreadable: Bool) throws {
        let label = makePrimaryNewerAndUnreadable ? "primary-unreadable" : "fallback-unreadable"
        let tempRoot = fm.temporaryDirectory.appendingPathComponent(
          "boot-recovery-partial-unavail-\(label)-\(UUID().uuidString)",
          isDirectory: true
        )
        try fm.createDirectory(at: tempRoot, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: tempRoot) }

        let suiteName = "so.onekey.bootrecovery.partial.\(label).\(UUID().uuidString)"
        guard let defaults = UserDefaults(suiteName: suiteName) else {
          preconditionFailure("Unable to create isolated UserDefaults suite")
        }
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let primaryURL = tempRoot
          .appendingPathComponent("AppSupport", isDirectory: true)
          .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
          .appendingPathComponent(BootRecoveryKeys.stateFileName)
        let fallbackURL = tempRoot
          .appendingPathComponent("Library", isDirectory: true)
          .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
          .appendingPathComponent(BootRecoveryKeys.stateFileName)
        let store = BootRecoveryAtomicFileStore(
          fileURL: primaryURL,
          fallbackFileURL: fallbackURL,
          defaults: defaults
        )

        let olderRecord = BootRecoveryRecord(
          recordRevision: 5,
          launchToken: "prev-older",
          nativeAppVersion: builtinId.nativeAppVersion,
          nativeBuildNumber: builtinId.nativeBuildNumber,
          bundleIdentity: builtinId.bundleIdentity,
          phase: .healthy,
          confirmedFailureCount: 0,
          attemptSettled: true,
          forcedRecovery: false,
          lastOutcome: .settledHealthy,
          lastUpdatedAtEpochMs: 1_766_300_000_000
        )
        expect(store.saveRecord(olderRecord), "\(label): seed dual older record")

        let newerQuickFixRecord = BootRecoveryRecord(
          recordRevision: 6,
          launchToken: "prev-quickfix",
          nativeAppVersion: builtinId.nativeAppVersion,
          nativeBuildNumber: builtinId.nativeBuildNumber,
          bundleIdentity: builtinId.bundleIdentity,
          phase: .interrupted,
          confirmedFailureCount: 0,
          attemptSettled: true,
          forcedRecovery: false,
          lastOutcome: .userAutoRepair,
          lastUpdatedAtEpochMs: 1_766_300_005_000
        )
        let newerURL = makePrimaryNewerAndUnreadable ? primaryURL : fallbackURL
        let olderURL = makePrimaryNewerAndUnreadable ? fallbackURL : primaryURL
        try JSONEncoder().encode(newerQuickFixRecord).write(to: newerURL, options: [.atomic])

        // Make ONLY the newer target file unreadable while its parent dir stays writable (0o755).
        // Under the buggy code, atomic rename into the writable parent dir overwrites newerURL!
        try fm.setAttributes([.posixPermissions: 0o000], ofItemAtPath: newerURL.path)
        defer { try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: newerURL.path) }

        let clock = FakeClock()
        let otaDuringUnreadable = MockOtaAdapter()
        let smUnreadable = makeMachine(persistence: store, ota: otaDuringUnreadable, clock: clock)

        // Pre-first-unlock (locked) still defers.
        expect(
          smUnreadable.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false),
          "\(label): BFU still defers when one copy is unavailable"
        )

        // Unlocked launch must NOT settle from older readable copy, run OTA cleanup, sync mirror, or write.
        defaults.set(99, forKey: BootRecoveryKeys.consecutiveBootFailCount)
        let launchUnreadable = smUnreadable.onProcessLaunch(
          identity: builtinId,
          crashEvidence: .noNativeCrash,
          isHarnessMode: false,
          isProtectedDataAvailable: true
        )
        expect(!launchUnreadable.deferredForProtectedData, "\(label): unlocked does not defer")
        expect(!launchUnreadable.shouldLatchRecoveryGate, "\(label): unlocked proceeds normally")
        expect(otaDuringUnreadable.deferredCleanupCalls == 0, "\(label): no OTA cleanup while freshness undecidable")
        expect(!smUnreadable.hasSyncedLegacyMirror, "\(label): does not sync legacy mirror")
        expect(
          defaults.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount) == 99,
          "\(label): legacy mirror untouched on disk"
        )

        // Lifecycle transitions, UI readiness (>5s), active hang (>25s), and legacy markBootSuccess
        // must NOT arm in-memory watchdog/healthy-persist retries, mutate phase/count, or overwrite disk/mirror.
        smUnreadable.onHostStarted(identity: builtinId)
        smUnreadable.onBackgroundRuntimeReady(source: "main_storage_bootstrap", generation: 1)
        smUnreadable.onBackgroundRuntimeReady(source: "background_entry", generation: 1)
        expect(smUnreadable.onForegroundIntent() == .proceedNormal, "\(label): foregroundIntent proceeds normally")
        expect(
          smUnreadable.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal,
          "\(label): foregroundActive proceeds normally"
        )
        expect(
          !smUnreadable.onMainUIReady(
            generation: smUnreadable.runtimeGeneration,
            hasJSLayout: true,
            hasNativeWindowSurface: true,
            source: "BasicPage",
            sourceToken: "BasicPage#unreadable"
          ),
          "\(label): onMainUIReady returns false while unreadable launch suppresses watchdog"
        )
        expect(
          !smUnreadable.onLegacyMarkBootSuccessObserved(hasValidLayoutSurface: true),
          "\(label): legacy markBootSuccess no-ops without mirror sync"
        )
        expect(!smUnreadable.needsNativeWindowSurfaceRecheck, "\(label): no native surface recheck timer")

        // Past >5s healthy stability window: no challenge, no pending healthy persist retry, stays .idle.
        clock.advance(6.0)
        expect(smUnreadable.evaluateTimers() == .idle, "\(label): >5s evaluateTimers stays .idle")
        expect(smUnreadable.pendingStabilityChallenge == nil, "\(label): >5s no stability challenge")
        expect(
          smUnreadable.currentRecord.phase == .initializing && smUnreadable.currentRecord.confirmedFailureCount == 0,
          "\(label): >5s phase/count unchanged in memory"
        )

        // Past >25s foreground hang window (total 36s): no foregroundHang, no recovery, stays .idle.
        clock.advance(30.0)
        expect(smUnreadable.evaluateTimers() == .idle, "\(label): >25s evaluateTimers stays .idle without hang")
        expect(
          smUnreadable.currentRecord.phase == .initializing &&
            smUnreadable.currentRecord.confirmedFailureCount == 0 &&
            !smUnreadable.shouldHoldRecoveryWindow,
          "\(label): >25s no in-memory hang or recovery window"
        )

        smUnreadable.onWillResignActive()
        smUnreadable.onDidEnterBackground()
        expect(
          smUnreadable.onForegroundActive(hasValidLayoutSurface: true) == .proceedNormal,
          "\(label): re-foreground after background still proceeds normally without recovery"
        )
        expect(
          defaults.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount) == 99,
          "\(label): legacy mirror still untouched after >5s/>25s lifecycle transitions"
        )

        // Older readable copy must remain untouched at rev=5.
        let olderAfter = try JSONDecoder().decode(BootRecoveryRecord.self, from: Data(contentsOf: olderURL))
        expect(
          olderAfter.recordRevision == 5 && olderAfter.lastOutcome == .settledHealthy,
          "\(label): older readable copy untouched on disk"
        )

        // If BOTH copies become unreadable on a subsequent launch, both stay preserved too.
        try fm.setAttributes([.posixPermissions: 0o000], ofItemAtPath: olderURL.path)
        let smBothUnreadable = makeMachine(persistence: store, clock: clock)
        let launchBoth = smBothUnreadable.onProcessLaunch(
          identity: builtinId,
          crashEvidence: .noNativeCrash,
          isHarnessMode: false,
          isProtectedDataAvailable: true
        )
        expect(!launchBoth.deferredForProtectedData && !launchBoth.shouldLatchRecoveryGate, "\(label): both unreadable still proceeds")
        smBothUnreadable.onHostStarted(identity: builtinId)
        _ = smBothUnreadable.onForegroundActive(hasValidLayoutSurface: true)
        smBothUnreadable.onDidEnterBackground()

        // Restore permissions on both copies -> original rev=6 Quick Fix must still be intact
        // and relaunch must execute deferred OTA cleanup via real OTA adapter mock.
        try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: newerURL.path)
        try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: olderURL.path)

        let newerRecovered = try JSONDecoder().decode(BootRecoveryRecord.self, from: Data(contentsOf: newerURL))
        expect(
          newerRecovered.recordRevision == 6 && newerRecovered.lastOutcome == .userAutoRepair,
          "\(label): newer Quick Fix record survived uncorrupted and un-overwritten"
        )

        let otaRecovered = MockOtaAdapter()
        let smRecovered = makeMachine(persistence: store, ota: otaRecovered, clock: clock)
        let launchRecovered = smRecovered.onProcessLaunch(
          identity: builtinId,
          crashEvidence: .noNativeCrash,
          isHarnessMode: false,
          isProtectedDataAvailable: true
        )
        expect(!launchRecovered.shouldLatchRecoveryGate, "\(label): recovered relaunch completes normally")
        expect(otaRecovered.deferredCleanupCalls == 1, "\(label): recovered relaunch runs Quick Fix OTA cleanup")
      }

      try verifyPartialUnavailablePreservesNewerQuickFix(makePrimaryNewerAndUnreadable: true)
      try verifyPartialUnavailablePreservesNewerQuickFix(makePrimaryNewerAndUnreadable: false)
    }

    // 4. Missing or corrupt copy + readable copy still selects the readable copy normally.
    do {
      let tempRoot = fm.temporaryDirectory.appendingPathComponent(
        "boot-recovery-missing-corrupt-\(UUID().uuidString)",
        isDirectory: true
      )
      try fm.createDirectory(at: tempRoot, withIntermediateDirectories: true)
      defer { try? fm.removeItem(at: tempRoot) }

      let primaryURL = tempRoot.appendingPathComponent("primary/state-v2.json")
      let fallbackURL = tempRoot.appendingPathComponent("fallback/state-v2.json")
      let store = BootRecoveryAtomicFileStore(fileURL: primaryURL, fallbackFileURL: fallbackURL)
      let quickFixRec = BootRecoveryRecord(
        recordRevision: 7,
        launchToken: "qf-corrupt-other",
        nativeAppVersion: builtinId.nativeAppVersion,
        nativeBuildNumber: builtinId.nativeBuildNumber,
        bundleIdentity: builtinId.bundleIdentity,
        phase: .interrupted,
        confirmedFailureCount: 0,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .userAutoRepair,
        lastUpdatedAtEpochMs: 1_766_300_010_000
      )
      expect(store.saveRecord(quickFixRec), "missing-corrupt: seed dual record")
      try Data("{corrupt-json".utf8).write(to: primaryURL, options: [.atomic])
      let otaCorrupt = MockOtaAdapter()
      let smCorrupt = makeMachine(persistence: store, ota: otaCorrupt, clock: FakeClock())
      _ = smCorrupt.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(otaCorrupt.deferredCleanupCalls == 1, "missing-corrupt: corrupt primary still uses readable fallback")

      expect(store.saveRecord(quickFixRec), "missing-corrupt: re-seed dual record")
      try fm.removeItem(at: fallbackURL)
      let otaMissing = MockOtaAdapter()
      let smMissing = makeMachine(persistence: store, ota: otaMissing, clock: FakeClock())
      _ = smMissing.onProcessLaunch(identity: builtinId, crashEvidence: .noNativeCrash, isHarnessMode: false)
      expect(otaMissing.deferredCleanupCalls == 1, "missing-corrupt: missing fallback still uses readable primary")
    }
  }
}
