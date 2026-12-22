import Foundation
import MMKV
import UIKit

#if DEBUG && targetEnvironment(simulator)
/// Simulator Debug-only test launch argument harness.
/// Never compiled into Release or physical device builds.
enum BootRecoveryDebugHarness {
  private static var args: [String] { ProcessInfo.processInfo.arguments }

  /// Simulates a background-only process wake (e.g. silent push) where production
  /// AppDelegate/Coordinator/RN Host run without connecting a foreground UI scene.
  static var isBackgroundOnlyLaunch: Bool {
    args.contains("--onekey-boot-test-background-only")
  }

  /// Triggers a real native abort() during early `initializing` (after settlement).
  static var shouldCrashEarly: Bool {
    args.contains("--onekey-boot-test-crash-early")
  }

  /// Triggers a real native abort() shortly after foregroundBooting becomes active.
  static var shouldCrashInForeground: Bool {
    args.contains("--onekey-boot-test-crash-foreground")
  }

  /// Suppresses JS `markMainUIReady` signals to simulate a hung splash/UI screen.
  static var shouldHoldUIReady: Bool {
    args.contains("--onekey-boot-test-hold-ui-ready")
  }

  /// Optional override for foregroundHangTimeoutSeconds (>= 2s) in Simulator Debug.
  static var customHangTimeoutSeconds: TimeInterval? {
    let prefix = "--onekey-boot-test-hang-seconds="
    guard let match = args.first(where: { $0.hasPrefix(prefix) }) else {
      return nil
    }
    let raw = String(match.dropFirst(prefix.count))
    guard let value = Double(raw), value >= 2.0 else {
      return nil
    }
    return value
  }

  /// Optional delay (seconds >= 0.5) applied to the first JS `main_ui_ready` signal
  /// relative to first foregroundActive in Simulator Debug, to verify late-layout
  /// recovery across the foreground hang timeout boundary.
  static var customDelayUIReadySeconds: TimeInterval? {
    let prefix = "--onekey-boot-test-delay-ui-ready-seconds="
    guard let match = args.first(where: { $0.hasPrefix(prefix) }) else {
      return nil
    }
    let raw = String(match.dropFirst(prefix.count))
    guard let value = Double(raw), value >= 0.5 else {
      return nil
    }
    return value
  }
}
#endif

private enum BootRecoveryBridge {
  static func logInfo(_ message: String) {
    if let cls = NSClassFromString("ReactNativeNativeLogger.OneKeyLog") as? NSObject.Type {
      let selector = NSSelectorFromString("info::")
      if cls.responds(to: selector) {
        _ = cls.perform(selector, with: "BootRecovery", with: message)
      }
    }
    #if DEBUG
    NSLog("[BootRecovery] %@", message)
    #endif
  }

  static func currentBundleVersion() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else {
      return nil
    }
    let selector = NSSelectorFromString("currentBundleVersion")
    guard cls.responds(to: selector) else { return nil }
    return cls.perform(selector)?.takeUnretainedValue() as? String
  }

  static func currentBundleCommonJSBundle() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else {
      return nil
    }
    let selector = NSSelectorFromString("currentBundleCommonJSBundle")
    guard cls.responds(to: selector) else { return nil }
    return cls.perform(selector)?.takeUnretainedValue() as? String
  }

  static func currentBundleMainJSBundle() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else {
      return nil
    }
    let selector = NSSelectorFromString("currentBundleMainJSBundle")
    guard cls.responds(to: selector) else { return nil }
    return cls.perform(selector)?.takeUnretainedValue() as? String
  }

  @discardableResult
  static func clearUpdateBundleData() -> Bool {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else {
      return false
    }
    let selector = NSSelectorFromString("clearUpdateBundleData")
    guard cls.responds(to: selector) else { return false }
    _ = cls.perform(selector)
    let remaining = currentBundleVersion() ?? ""
    return remaining.isEmpty
  }

  static func removeDeferredAutoRepairOtaDirectories() -> Bool {
    let fm = FileManager.default
    guard let documentsURL = fm.urls(for: .documentDirectory, in: .userDomainMask).first?.standardizedFileURL else {
      logInfo("deferred_auto_repair_ota_cleanup failed: stage=resolve_documents_dir")
      return false
    }

    let targets = [
      documentsURL.appendingPathComponent("onekey-bundle", isDirectory: true).standardizedFileURL.path,
      documentsURL.appendingPathComponent("onekey-bundle-download", isDirectory: true).standardizedFileURL.path,
    ]

    for path in targets {
      if fm.fileExists(atPath: path) {
        do {
          try fm.removeItem(atPath: path)
        } catch {
          logInfo("deferred_auto_repair_ota_cleanup failed: stage=remove_dir")
          return false
        }
        if fm.fileExists(atPath: path) {
          logInfo("deferred_auto_repair_ota_cleanup failed: stage=verify_dir_removed")
          return false
        }
      }
    }
    return true
  }

  static func isNativeBackgroundThreadEnabled() -> Bool {
    #if DEBUG
    if let envValue = ProcessInfo.processInfo.environment["ENABLE_NATIVE_BACKGROUND_THREAD"]?.lowercased() {
      return ["1", "true", "yes", "on"].contains(envValue)
    }
    #endif
    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ENABLE_NATIVE_BACKGROUND_THREAD") as? NSNumber {
      return enabled.boolValue
    }
    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ENABLE_NATIVE_BACKGROUND_THREAD") as? String {
      return ["1", "true", "yes", "on"].contains(enabled.lowercased())
    }
    return false
  }
}

private final class ProductionOtaRollbackAdapter: BootRecoveryOtaRollbackAdapter {
  func persistFailedOtaTarget(appVersion: String, bundleVersion: String) -> Bool {
    guard
      let settings = MMKV(mmapID: "onekey-app-setting"),
      let data = try? JSONSerialization.data(withJSONObject: [
        "appVersion": appVersion,
        "bundleVersion": bundleVersion,
      ]),
      let failedTarget = String(data: data, encoding: .utf8),
      settings.set(failedTarget, forKey: BootRecoveryKeys.failedOtaBundle)
    else {
      return false
    }
    settings.sync()
    let readBack = settings.string(forKey: BootRecoveryKeys.failedOtaBundle)
    return readBack == failedTarget
  }

  func clearActiveOtaBundle() -> Bool {
    BootRecoveryBridge.clearUpdateBundleData()
  }

  func performDeferredAutoRepairOtaCleanup() -> Bool {
    guard BootRecoveryBridge.clearUpdateBundleData() else {
      BootRecoveryBridge.logInfo("deferred_auto_repair_ota_cleanup failed: clear_update_bundle_data_failed")
      return false
    }
    guard BootRecoveryBridge.removeDeferredAutoRepairOtaDirectories() else {
      return false
    }
    let remaining = BootRecoveryBridge.currentBundleVersion() ?? ""
    guard remaining.isEmpty else {
      BootRecoveryBridge.logInfo("deferred_auto_repair_ota_cleanup failed: bundle_version_still_present")
      return false
    }
    return true
  }
}

/// Single native coordinator owning iOS BootRecovery state, persistence, monotonic timers,
/// legacy UserDefaults compatibility, and OTA rollback orchestration.
final class BootRecoveryCoordinator {
  static let shared = BootRecoveryCoordinator()

  private static let queueSpecificKey = DispatchSpecificKey<UInt8>()
  private static let queueSpecificValue: UInt8 = 1
  private static let nativeSurfaceRecheckIntervalSeconds: TimeInterval = 0.5
  private static let maxNativeSurfaceRecheckAttempts = 12

  private let queue = DispatchQueue(label: "so.onekey.boot-recovery", qos: .userInitiated)
  private let stateMachine: BootRecoveryStateMachine
  private struct StabilityProbeWaiterKey: Hashable {
    let generation: Int
    let sourceToken: String
  }

  private var evaluationTimer: DispatchSourceTimer?
  private var nativeSurfaceCheckInFlight = false
  private var nativeSurfaceRecheckAttempts = 0
  private var nativeSurfaceRecheckGeneration = 0
  private var nextNativeSurfaceRecheckUptime: TimeInterval?
  private var stabilityProbeWaiters: [StabilityProbeWaiterKey: (String?) -> Void] = [:]
  private var lastDeliveredStabilityChallenge: [StabilityProbeWaiterKey: String] = [:]
  private var defaultsObserver: NSObjectProtocol?
  private var reloadObserver: NSObjectProtocol?
  private var windowSurfaceObservers: [NSObjectProtocol] = []
  private var hasLaunched = false
  private var foregroundCrashScheduled = false
  #if DEBUG && targetEnvironment(simulator)
  private var firstForegroundActiveUptime: TimeInterval?
  #endif

  var shouldHoldRecoveryWindow: Bool {
    syncOnQueue { stateMachine.shouldHoldRecoveryWindow }
  }

  var isRecoveryCompletedAwaitingRestart: Bool {
    syncOnQueue { stateMachine.recoveryCompletedAwaitingRestart }
  }

  private func syncOnQueue<T>(_ block: () -> T) -> T {
    if DispatchQueue.getSpecific(key: Self.queueSpecificKey) == Self.queueSpecificValue {
      return block()
    }
    return queue.sync(execute: block)
  }

  private init() {
    queue.setSpecific(key: Self.queueSpecificKey, value: Self.queueSpecificValue)
    var config = BootRecoveryConfig.default
    config.requiresBackgroundRuntimeCheckpoint = BootRecoveryBridge.isNativeBackgroundThreadEnabled()
    #if DEBUG && targetEnvironment(simulator)
    if let customHang = BootRecoveryDebugHarness.customHangTimeoutSeconds {
      config.foregroundHangTimeoutSeconds = customHang
    }
    #endif
    let persistence = BootRecoveryAtomicFileStore(
      fileURL: BootRecoveryAtomicFileStore.defaultFileURL(),
      fallbackFileURL: BootRecoveryAtomicFileStore.defaultFallbackFileURL(),
      defaults: .standard,
      log: { BootRecoveryBridge.logInfo($0) }
    )
    let otaAdapter = ProductionOtaRollbackAdapter()
    let protectedStorageProbe = BootRecoveryProtectedStorageProbe(
      candidateURLs: BootRecoveryProtectedStorageProbe.defaultCandidateURLs()
    )
    self.stateMachine = BootRecoveryStateMachine(
      config: config,
      persistence: persistence,
      otaAdapter: otaAdapter,
      clearPendingTravelModeLaunchEpoch: {
        OneKeyClearTravelModePendingLaunchEpochForRecovery()
      },
      probeProtectedUserStorage: {
        protectedStorageProbe.probe()
      },
      log: { BootRecoveryBridge.logInfo($0) }
    )
  }

  // MARK: - App & Scene Lifecycle

  /// Called early in `didFinishLaunching` (after `initializeFirstLaunch` and BEFORE
  /// `initializeNativeSentry`) so a harness run records an `.unavailable` provenance
  /// sidecar correlated with the prior production `launchToken` before any Sentry/MMKV
  /// crash can occur. No-ops on production launches.
  func prepareHarnessLaunchProvenanceIfNeeded() {
    guard UserDefaults.standard.bool(forKey: BootRecoveryKeys.harnessMode) else {
      return
    }
    syncOnQueue {
      stateMachine.onHarnessEarlyLaunchMarker()
    }
  }

  /// Read-only preflight check for `didFinishLaunching`.
  /// Returns `true` only when NOT in harness mode, protected data is currently unavailable,
  /// AND either an actual read of the boot-recovery ledger / harness provenance fails as
  /// inaccessible, or both are missing while known persisted user storage is inaccessible.
  func shouldDeferLaunchForProtectedData(isProtectedDataAvailable: Bool) -> Bool {
    guard !isProtectedDataAvailable else {
      return false
    }
    guard !UserDefaults.standard.bool(forKey: BootRecoveryKeys.harnessMode) else {
      return false
    }
    return syncOnQueue {
      stateMachine.shouldDeferLaunchForProtectedData(isProtectedDataAvailable: false)
    }
  }

  @discardableResult
  func handleProcessLaunch(
    sentryStarted: Bool,
    isProtectedDataAvailable: Bool = true
  ) -> BootRecoveryLaunchResult {
    let crashEvidence: PreviousCrashEvidence
    if sentryStarted {
      switch OneKeySentryLastRunCrashState() {
      case 1:
        crashEvidence = .confirmedNativeCrash
      case 0:
        crashEvidence = .noNativeCrash
      default:
        crashEvidence = .unavailable
      }
    } else {
      crashEvidence = .unavailable
    }
    let isHarnessMode = UserDefaults.standard.bool(forKey: BootRecoveryKeys.harnessMode)

    let result: BootRecoveryLaunchResult = syncOnQueue {
      let launchResult = stateMachine.onProcessLaunch(
        resolveIdentity: { Self.currentIdentity() },
        crashEvidence: crashEvidence,
        isHarnessMode: isHarnessMode,
        isProtectedDataAvailable: isProtectedDataAvailable
      )
      if !launchResult.deferredForProtectedData {
        hasLaunched = true
        if !isHarnessMode {
          installLegacyDefaultsObserverLocked()
          installReloadObserverLocked()
          installWindowSurfaceObserversLocked()
        }
      }
      return launchResult
    }

    #if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      BootRecoveryBridge.logInfo("[DebugHarness] background-only launch active (UI scene suppressed)")
    }
    if BootRecoveryDebugHarness.shouldCrashEarly &&
       !result.shouldLatchRecoveryGate &&
       !result.deferredForProtectedData {
      BootRecoveryBridge.logInfo("[DebugHarness] triggering early native abort() during initializing")
      abort()
    }
    #endif

    return result
  }

  func handleHostReloadWillStart(reason: String?) {
    let identity = Self.currentIdentity()
    syncOnQueue {
      stateMachine.onHostReloadWillStart(identity: identity, reason: reason)
      rescheduleTimerLocked()
    }
  }

  func handleHostStarted() {
    let identity = Self.currentIdentity()
    syncOnQueue {
      stateMachine.onHostStarted(identity: identity)
      rescheduleTimerLocked()
    }
  }

  func handleBackgroundRuntimeReady(source: String, generation: Int? = nil) {
    queue.async { [weak self] in
      guard let self else { return }
      self.stateMachine.onBackgroundRuntimeReady(source: source, generation: generation)
      self.rescheduleTimerLocked()
    }
  }

  func handleBeginSceneSurfaceInitialization() {
    syncOnQueue {
      stateMachine.onBeginSceneSurfaceInitialization()
    }
  }

  func handleEndSceneSurfaceInitialization() {
    syncOnQueue {
      stateMachine.onEndSceneSurfaceInitialization()
    }
  }

  @discardableResult
  func handleForegroundIntent() -> BootRecoveryForegroundResolution {
    syncOnQueue {
      let resolution = stateMachine.onForegroundIntent()
      rescheduleTimerLocked()
      return resolution
    }
  }

  @discardableResult
  func handleForegroundActive(window: UIWindow?) -> BootRecoveryForegroundResolution {
    let validLayout = Self.inspectWindowLayoutOnMain(window: window)
    let resolution: BootRecoveryForegroundResolution = syncOnQueue {
      let res = stateMachine.onForegroundActive(hasValidLayoutSurface: validLayout)
      rescheduleTimerLocked()
      #if DEBUG && targetEnvironment(simulator)
      if case .proceedNormal = res, firstForegroundActiveUptime == nil {
        firstForegroundActiveUptime = ProcessInfo.processInfo.systemUptime
      }
      #endif
      return res
    }

    #if DEBUG && targetEnvironment(simulator)
    if case .proceedNormal = resolution,
       BootRecoveryDebugHarness.shouldCrashInForeground,
       !foregroundCrashScheduled {
      foregroundCrashScheduled = true
      BootRecoveryBridge.logInfo("[DebugHarness] scheduling foreground native abort() in 0.5s")
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
        BootRecoveryBridge.logInfo("[DebugHarness] triggering foreground native abort() now")
        abort()
      }
    }
    #endif

    return resolution
  }

  func handleWillResignActive() {
    // Persist the inactive boundary before returning the scene callback. The
    // system can terminate the process before sceneDidEnterBackground.
    syncOnQueue {
      stateMachine.onWillResignActive()
      cancelTimerLocked()
    }
  }

  func handleDidEnterBackground() {
    syncOnQueue {
      stateMachine.onDidEnterBackground()
      cancelTimerLocked()
    }
  }

  // MARK: - JS Bridge & Recovery UI Signals

  func handleMainUIReady(
    generation: Int,
    source: String,
    hasJSLayout: Bool,
    sourceToken: String? = nil,
    completion: ((Bool) -> Void)? = nil
  ) {
    #if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.shouldHoldUIReady {
      BootRecoveryBridge.logInfo("[DebugHarness] holding main_ui_ready signal source=\(source)")
      completion?(false)
      return
    }
    #endif

    guard generation > 0, hasJSLayout else {
      completion?(false)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion?(false)
        return
      }
      if self.stateMachine.isSettledHealthy(forGeneration: generation) {
        completion?(false)
        return
      }

      let deliverOnMain = { [weak self] in
        guard let self else {
          completion?(false)
          return
        }
        let nativeWindowValid = Self.inspectWindowLayoutOnMain(window: nil)
        self.queue.async {
          if self.stateMachine.isSettledHealthy(forGeneration: generation) {
            completion?(false)
            return
          }
          let accepted = self.stateMachine.onMainUIReady(
            generation: generation,
            hasJSLayout: hasJSLayout,
            hasNativeWindowSurface: nativeWindowValid,
            source: source,
            sourceToken: sourceToken
          )
          self.rescheduleTimerLocked()
          completion?(accepted)
        }
      }

      #if DEBUG && targetEnvironment(simulator)
      if let delaySeconds = BootRecoveryDebugHarness.customDelayUIReadySeconds {
        let now = ProcessInfo.processInfo.systemUptime
        let baseUptime = self.firstForegroundActiveUptime ?? now
        let remaining = (baseUptime + delaySeconds) - now
        if remaining > 0.05 {
          BootRecoveryBridge.logInfo(
            "[DebugHarness] delaying main_ui_ready by \(String(format: "%.2f", remaining))s source=\(source)"
          )
          DispatchQueue.main.asyncAfter(deadline: .now() + remaining, execute: deliverOnMain)
          return
        }
      }
      #endif

      DispatchQueue.main.async(execute: deliverOnMain)
    }
  }

  func handleRevokeMainUIReady(
    generation: Int,
    sourceToken: String,
    completion: ((Bool) -> Void)? = nil
  ) {
    let trimmedToken = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard generation > 0, !trimmedToken.isEmpty else {
      completion?(false)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion?(false)
        return
      }
      if self.stateMachine.isSettledHealthy(forGeneration: generation) {
        completion?(false)
        return
      }
      let accepted = self.stateMachine.onMainUIReadyRevoked(
        generation: generation,
        sourceToken: trimmedToken
      )
      self.rescheduleTimerLocked()
      completion?(accepted)
    }
  }

  func handleBeginInteractiveOperation(
    generation: Int,
    source: String,
    sourceToken: String,
    operationToken: String,
    maxDurationMs: Double,
    completion: ((Bool) -> Void)? = nil
  ) {
    let trimmedSource = source.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedSourceToken = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedOperationToken = operationToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard generation > 0, !trimmedSourceToken.isEmpty else {
      completion?(false)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion?(false)
        return
      }
      if self.stateMachine.isSettledHealthy(forGeneration: generation) {
        completion?(false)
        return
      }

      // Hop through main queue to preserve strict FIFO ordering with handleMainUIReady
      // and verify the live native window surface before granting a bounded lease.
      // Even if source/operationToken/duration are invalid, forwarding into
      // onBeginInteractiveOperation guarantees trimmedSourceToken is revoked.
      DispatchQueue.main.async { [weak self] in
        guard let self else {
          completion?(false)
          return
        }
        let nativeWindowValid = Self.inspectWindowLayoutOnMain(window: nil)
        self.queue.async {
          if self.stateMachine.isSettledHealthy(forGeneration: generation) {
            completion?(false)
            return
          }
          let accepted = self.stateMachine.onBeginInteractiveOperation(
            generation: generation,
            source: trimmedSource,
            sourceToken: trimmedSourceToken,
            operationToken: trimmedOperationToken,
            maxDurationSeconds: maxDurationMs / 1000.0,
            hasNativeWindowSurface: nativeWindowValid
          )
          self.rescheduleTimerLocked()
          completion?(accepted)
        }
      }
    }
  }

  func handleEndInteractiveOperation(
    generation: Int,
    operationToken: String,
    completion: ((Bool) -> Void)? = nil
  ) {
    let trimmedToken = operationToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard generation > 0, !trimmedToken.isEmpty else {
      completion?(false)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion?(false)
        return
      }
      if self.stateMachine.isSettledHealthy(forGeneration: generation) {
        completion?(false)
        return
      }
      let accepted = self.stateMachine.onEndInteractiveOperation(
        generation: generation,
        operationToken: trimmedToken
      )
      self.rescheduleTimerLocked()
      completion?(accepted)
    }
  }

  func handleWaitForMainUIStabilityProbe(
    generation: Int,
    sourceToken: String,
    completion: @escaping (String?) -> Void
  ) {
    let trimmedToken = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard generation > 0, !trimmedToken.isEmpty else {
      completion(nil)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion(nil)
        return
      }
      guard
        !self.stateMachine.isHarnessMode,
        !self.stateMachine.recoveryGateLatched,
        !self.stateMachine.recoveryCompletedAwaitingRestart,
        self.stateMachine.currentRecord.phase != .healthy,
        self.stateMachine.currentRecord.phase != .recoveryShown,
        generation == self.stateMachine.runtimeGeneration,
        self.stateMachine.activeMainUIReadyTokens[trimmedToken] != nil
      else {
        completion(nil)
        return
      }

      let key = StabilityProbeWaiterKey(generation: generation, sourceToken: trimmedToken)
      if let existing = self.stabilityProbeWaiters.removeValue(forKey: key) {
        existing(nil)
      }
      self.stabilityProbeWaiters[key] = completion
      self.reconcileStabilityProbeWaitersLocked()
    }
  }

  func handleAckMainUIStabilityProbe(
    generation: Int,
    sourceToken: String,
    challenge: String,
    completion: ((Bool) -> Void)? = nil
  ) {
    let trimmedToken = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedChallenge = challenge.trimmingCharacters(in: .whitespacesAndNewlines)
    guard generation > 0, !trimmedToken.isEmpty, !trimmedChallenge.isEmpty else {
      completion?(false)
      return
    }

    queue.async { [weak self] in
      guard let self else {
        completion?(false)
        return
      }
      if self.stateMachine.isSettledHealthy(forGeneration: generation) {
        completion?(false)
        return
      }

      DispatchQueue.main.async { [weak self] in
        guard let self else {
          completion?(false)
          return
        }
        let nativeWindowValid = Self.inspectWindowLayoutOnMain(window: nil)
        self.queue.async {
          if self.stateMachine.isSettledHealthy(forGeneration: generation) {
            completion?(false)
            return
          }
          let accepted = self.stateMachine.onMainUIStabilityProbeAck(
            generation: generation,
            sourceToken: trimmedToken,
            challenge: trimmedChallenge,
            hasNativeWindowSurface: nativeWindowValid
          )
          self.rescheduleTimerLocked()
          completion?(accepted)
        }
      }
    }
  }

  func currentRuntimeGeneration(
    for runtime: String? = nil,
    completion: @escaping (Int) -> Void
  ) {
    queue.async { [weak self] in
      guard let self else {
        completion(0)
        return
      }
      completion(self.stateMachine.currentRuntimeGeneration(for: runtime))
    }
  }

  func preparePlannedRestart(
    reason: String,
    mode: String? = nil,
    completion: @escaping ([String: Any]) -> Void
  ) {
    let normalizedMode: BootRecoveryRestartMode
    switch mode?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
    case "ui":
      normalizedMode = .ui
    case "all":
      normalizedMode = .all
    default:
      normalizedMode = .unspecified
    }
    queue.async { [weak self] in
      guard let self else {
        completion([:])
        return
      }
      let currentGen = self.stateMachine.onPreparePlannedRestart(
        reason: reason,
        mode: normalizedMode
      )
      completion([
        "generation": currentGen,
        "confirmedFailureCount": self.stateMachine.currentRecord.confirmedFailureCount,
        "phase": self.stateMachine.currentRecord.phase.rawValue,
      ])
    }
  }

  func requestForcedRecovery(source: String, completion: (() -> Void)? = nil) {
    queue.async { [weak self] in
      guard let self else {
        completion?()
        return
      }
      self.stateMachine.onRequestForcedRecovery(source: source)
      completion?()
    }
  }

  @discardableResult
  func performRecoveryUserAction(_ action: BootRecoveryUserAction) -> Bool {
    syncOnQueue {
      let ok = stateMachine.onRecoveryUserAction(action)
      cancelTimerLocked()
      return ok
    }
  }

  func currentStateSnapshot(completion: @escaping ([String: Any]) -> Void) {
    queue.async { [weak self] in
      guard let self else {
        completion([:])
        return
      }
      let rec = self.stateMachine.currentRecord
      completion([
        "schemaVersion": rec.schemaVersion,
        "recordRevision": rec.recordRevision,
        "launchToken": rec.launchToken,
        "nativeAppVersion": rec.nativeAppVersion,
        "nativeBuildNumber": rec.nativeBuildNumber,
        "bundleIdentity": rec.bundleIdentity,
        "phase": rec.phase.rawValue,
        "confirmedFailureCount": rec.confirmedFailureCount,
        "attemptSettled": rec.attemptSettled,
        "forcedRecovery": rec.forcedRecovery,
        "lastOutcome": rec.lastOutcome.rawValue,
        "runtimeGeneration": self.stateMachine.runtimeGeneration,
        "backgroundRuntimeGeneration": self.stateMachine.backgroundRuntimeGeneration,
        "isForegroundActive": self.stateMachine.isForegroundActive,
        "hasActiveInteractiveOperation": self.stateMachine.hasActiveInteractiveOperation,
        "recoveryCompletedAwaitingRestart": self.stateMachine.recoveryCompletedAwaitingRestart,
      ])
    }
  }

  // MARK: - Effective Bundle Resolution

  /// Single shared effective bundle resolution used by both `AppDelegate.bundleURL()`
  /// and `BootRecoveryCoordinator.currentIdentity()`.
  ///
  /// - In `DEBUG`: `AppDelegate.bundleURL()` always loads DevSession/embedded dev-vendor or
  ///   Metro and never loads OTA, so effective bundle resolution returns `.debugMetro`
  ///   (`effectiveOtaVersion == nil`).
  /// - In Release: delegates to `BootRecoveryBundleResolver.resolveRelease(...)` using
  ///   `BundleUpdateStore.currentBundleCommonJSBundle()` / `currentBundleMainJSBundle()` so
  ///   prelaunch pending install, version/build invalidation, signature/checksum/schema
  ///   verification, and file existence are evaluated identically for both boot recovery
  ///   identity and RN bundle loading.
  static func resolveEffectiveBundle() -> BootRecoveryEffectiveBundleResolution {
    #if DEBUG
    return BootRecoveryEffectiveBundleResolution(source: .debugMetro)
    #else
    return BootRecoveryBundleResolver.resolveRelease(
      otaCommonPath: { BootRecoveryBridge.currentBundleCommonJSBundle() },
      otaMainPath: { BootRecoveryBridge.currentBundleMainJSBundle() },
      storedBundleVersion: { BootRecoveryBridge.currentBundleVersion() },
      fileExists: { FileManager.default.fileExists(atPath: $0) },
      builtinCommonURL: { Bundle.main.url(forResource: "common", withExtension: "bundle") },
      builtinMainURL: { Bundle.main.url(forResource: "main", withExtension: "jsbundle") }
    )
    #endif
  }

  // MARK: - Private helpers

  private static func currentIdentity() -> BootRecoveryIdentity {
    let info = Bundle.main.infoDictionary
    let appVersion = info?["CFBundleShortVersionString"] as? String ?? ""
    let buildNumber = info?["CFBundleVersion"] as? String ?? ""
    let builtinBundleVersion = info?["BUNDLE_VERSION"] as? String ?? "0"
    let resolution = resolveEffectiveBundle()
    return BootRecoveryBundleResolver.resolveIdentity(
      nativeAppVersion: appVersion,
      nativeBuildNumber: buildNumber,
      builtinBundleVersion: builtinBundleVersion,
      resolution: resolution
    )
  }

  private static func inspectWindowLayoutOnMain(window: UIWindow?) -> Bool {
    assert(Thread.isMainThread)
    let targetWindow: UIWindow? = window ?? primaryAppWindowOnMain() ?? activeKeyWindowOnMain()
    guard
      let targetWindow,
      !targetWindow.isHidden,
      targetWindow.bounds.width > 0,
      targetWindow.bounds.height > 0,
      let rootView = targetWindow.rootViewController?.view,
      rootView.window === targetWindow,
      rootView.bounds.width > 0,
      rootView.bounds.height > 0,
      !rootView.subviews.isEmpty
    else {
      return false
    }
    return true
  }

  private static func primaryAppWindowOnMain() -> UIWindow? {
    guard
      let appWindow = (UIApplication.shared.delegate as? AppDelegate)?.window,
      appWindow.windowScene?.activationState == .foregroundActive
    else {
      return nil
    }
    return appWindow
  }

  private static func activeKeyWindowOnMain() -> UIWindow? {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene else { continue }
      if windowScene.activationState == .foregroundActive {
        if let key = windowScene.windows.first(where: { $0.isKeyWindow && !$0.isHidden }) {
          return key
        }
        if let visible = windowScene.windows.first(where: { !$0.isHidden }) {
          return visible
        }
      }
    }
    return nil
  }

  private func installReloadObserverLocked() {
    guard reloadObserver == nil else { return }
    reloadObserver = NotificationCenter.default.addObserver(
      forName: Notification.Name("RCTTriggerReloadCommandNotification"),
      object: nil,
      queue: nil
    ) { [weak self] notification in
      let reason = notification.userInfo?["reason"] as? String
      self?.handleHostReloadWillStart(reason: reason)
    }
  }

  private func installWindowSurfaceObserversLocked() {
    guard windowSurfaceObservers.isEmpty else { return }
    let names: [Notification.Name] = [
      UIWindow.didBecomeVisibleNotification,
      UIWindow.didBecomeKeyNotification,
    ]
    windowSurfaceObservers = names.map { name in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        self?.queue.async { [weak self] in
          guard let self, self.stateMachine.needsNativeWindowSurfaceRecheck else { return }
          self.requestNativeWindowSurfaceCheckLocked(consumeBudget: false)
        }
      }
    }
  }

  private func installLegacyDefaultsObserverLocked() {
    guard defaultsObserver == nil else { return }
    defaultsObserver = NotificationCenter.default.addObserver(
      forName: UserDefaults.didChangeNotification,
      object: UserDefaults.standard,
      queue: nil
    ) { [weak self] _ in
      self?.handleLegacyDefaultsDidChange()
    }
  }

  private func handleLegacyDefaultsDidChange() {
    queue.async { [weak self] in
      guard
        let self,
        self.hasLaunched,
        !self.stateMachine.isHarnessMode,
        !self.stateMachine.recoveryCompletedAwaitingRestart,
        self.stateMachine.hasSyncedLegacyMirror
      else {
        return
      }
      let observed = UserDefaults.standard.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount)
      let expected = self.stateMachine.lastExpectedLegacyMirrorValue
      guard observed != expected else { return }

      if observed >= self.stateMachine.config.failureThreshold + 1 {
        // External old-JS DevSettings write (e.g. setConsecutiveBootFailCount(3)).
        self.stateMachine.onRequestForcedRecovery(source: "legacy_defaults_mirror")
        return
      }

      if observed == 0 && expected > 0 {
        // External old-JS markBootSuccess() write; capture generation before hopping to main
        // so an intervening host reload cannot let the old write satisfy the new generation.
        let observedGeneration = self.stateMachine.runtimeGeneration
        DispatchQueue.main.async { [weak self] in
          guard let self else { return }
          let validLayout = Self.inspectWindowLayoutOnMain(window: nil)
          self.queue.async {
            _ = self.stateMachine.onLegacyMarkBootSuccessObserved(
              hasValidLayoutSurface: validLayout,
              observedGeneration: observedGeneration
            )
            self.rescheduleTimerLocked()
          }
        }
      }
    }
  }

  private func cancelTimerLocked() {
    evaluationTimer?.setEventHandler {}
    evaluationTimer?.cancel()
    evaluationTimer = nil
    resetNativeSurfaceRecheckLocked()
    reconcileStabilityProbeWaitersLocked()
  }

  private func resetNativeSurfaceRecheckLocked() {
    nativeSurfaceRecheckAttempts = 0
    nextNativeSurfaceRecheckUptime = nil
  }

  private func requestNativeWindowSurfaceCheckLocked(consumeBudget: Bool) {
    guard !nativeSurfaceCheckInFlight, stateMachine.needsNativeWindowSurfaceRecheck else {
      return
    }
    let expectedGeneration = stateMachine.runtimeGeneration
    if nativeSurfaceRecheckGeneration != expectedGeneration {
      nativeSurfaceRecheckGeneration = expectedGeneration
      nativeSurfaceRecheckAttempts = 0
    }
    if consumeBudget {
      guard nativeSurfaceRecheckAttempts < Self.maxNativeSurfaceRecheckAttempts else {
        return
      }
      nativeSurfaceRecheckAttempts += 1
    }
    nativeSurfaceCheckInFlight = true
    nextNativeSurfaceRecheckUptime = nil

    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let nativeWindowValid = Self.inspectWindowLayoutOnMain(window: nil)
      self.queue.async {
        self.nativeSurfaceCheckInFlight = false
        guard
          self.stateMachine.runtimeGeneration == expectedGeneration,
          self.stateMachine.needsNativeWindowSurfaceRecheck
        else {
          if self.stateMachine.needsNativeWindowSurfaceRecheck {
            self.rescheduleTimerLocked()
          }
          return
        }
        if nativeWindowValid {
          self.resetNativeSurfaceRecheckLocked()
          self.stateMachine.onNativeWindowSurfaceUpdated(hasValidNativeSurface: true)
        }
        self.rescheduleTimerLocked()
      }
    }
  }

  private func nextNativeSurfaceRecheckDelayLocked() -> TimeInterval? {
    guard stateMachine.needsNativeWindowSurfaceRecheck else {
      resetNativeSurfaceRecheckLocked()
      return nil
    }
    let currentGen = stateMachine.runtimeGeneration
    if nativeSurfaceRecheckGeneration != currentGen {
      nativeSurfaceRecheckGeneration = currentGen
      resetNativeSurfaceRecheckLocked()
    }
    guard !nativeSurfaceCheckInFlight,
          nativeSurfaceRecheckAttempts < Self.maxNativeSurfaceRecheckAttempts
    else {
      return nil
    }
    let now = ProcessInfo.processInfo.systemUptime
    if let scheduledAt = nextNativeSurfaceRecheckUptime {
      if now >= scheduledAt {
        requestNativeWindowSurfaceCheckLocked(consumeBudget: true)
        return nil
      }
      return max(0.05, scheduledAt - now)
    }
    let delay = Self.nativeSurfaceRecheckIntervalSeconds
    nextNativeSurfaceRecheckUptime = now + delay
    return delay
  }

  private func reconcileStabilityProbeWaitersLocked() {
    let isTerminalOrDisabled =
      stateMachine.isHarnessMode
      || stateMachine.recoveryGateLatched
      || stateMachine.recoveryCompletedAwaitingRestart
      || stateMachine.currentRecord.phase == .healthy
      || stateMachine.currentRecord.phase == .recoveryShown

    if isTerminalOrDisabled {
      let waiters = stabilityProbeWaiters.values
      stabilityProbeWaiters.removeAll()
      lastDeliveredStabilityChallenge.removeAll()
      for waiter in waiters {
        waiter(nil)
      }
      return
    }

    let currentGen = stateMachine.runtimeGeneration
    let activeTokens = stateMachine.activeMainUIReadyTokens
    var staleKeys: [StabilityProbeWaiterKey] = []
    for key in stabilityProbeWaiters.keys {
      if key.generation != currentGen || activeTokens[key.sourceToken] == nil {
        staleKeys.append(key)
      }
    }
    for key in staleKeys {
      lastDeliveredStabilityChallenge.removeValue(forKey: key)
      if let waiter = stabilityProbeWaiters.removeValue(forKey: key) {
        waiter(nil)
      }
    }
    lastDeliveredStabilityChallenge = lastDeliveredStabilityChallenge.filter { key, _ in
      key.generation == currentGen && activeTokens[key.sourceToken] != nil
    }

    let canDeliverChallenge =
      (stateMachine.currentRecord.phase == .foregroundBooting
        || stateMachine.currentRecord.phase == .foregroundHang)
      && !stateMachine.hasActiveInteractiveOperation
      && stateMachine.isForegroundActive
      && stateMachine.hasNativeWindowSurface

    guard
      canDeliverChallenge,
      let pending = stateMachine.pendingStabilityChallenge,
      pending.generation == currentGen,
      pending.stabilityEpoch == stateMachine.stabilityEpoch,
      !stabilityProbeWaiters.isEmpty
    else {
      return
    }

    var deliverableKeys: [StabilityProbeWaiterKey] = []
    for key in stabilityProbeWaiters.keys {
      if stateMachine.isActiveTokenEligibleForHealthy(key.sourceToken),
         lastDeliveredStabilityChallenge[key] != pending.challenge {
        deliverableKeys.append(key)
      }
    }
    for key in deliverableKeys {
      lastDeliveredStabilityChallenge[key] = pending.challenge
      if let waiter = stabilityProbeWaiters.removeValue(forKey: key) {
        waiter(pending.challenge)
      }
    }
  }

  private func rescheduleTimerLocked() {
    evaluationTimer?.setEventHandler {}
    evaluationTimer?.cancel()
    evaluationTimer = nil
    var evaluation = stateMachine.evaluateTimers()
    if case .foregroundHangDetected = evaluation {
      // Foreground hang settles the attempt once; re-evaluate immediately so an already
      // started stability window or threshold recovery grace keeps running.
      evaluation = stateMachine.evaluateTimers()
    }
    reconcileStabilityProbeWaitersLocked()

    let surfaceRecheckDelay: TimeInterval?
    switch evaluation {
    case .pending, .idle:
      surfaceRecheckDelay = nextNativeSurfaceRecheckDelayLocked()
    case .showRecovery, .becameHealthy, .foregroundHangDetected:
      resetNativeSurfaceRecheckLocked()
      surfaceRecheckDelay = nil
    }

    switch evaluation {
    case .pending(let delay):
      let nextDelay = surfaceRecheckDelay.map { min(delay, $0) } ?? delay
      scheduleEvaluationTimerLocked(after: nextDelay)

    case .idle:
      if let surfaceRecheckDelay {
        scheduleEvaluationTimerLocked(after: surfaceRecheckDelay)
      }

    case .showRecovery(let reason):
      BootRecoveryBridge.logInfo("timer_evaluation: show_recovery reason=\(reason)")
      dispatchRecoveryPresentationOnMain()

    case .becameHealthy, .foregroundHangDetected:
      break
    }
  }

  private func scheduleEvaluationTimerLocked(after delay: TimeInterval) {
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + delay, leeway: .milliseconds(100))
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      self.rescheduleTimerLocked()
    }
    evaluationTimer = timer
    timer.resume()
  }

  private func dispatchRecoveryPresentationOnMain() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      #if DEBUG && targetEnvironment(simulator)
      if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
        return
      }
      #endif
      guard self.shouldHoldRecoveryWindow else {
        return
      }
      for scene in UIApplication.shared.connectedScenes {
        guard
          let windowScene = scene as? UIWindowScene,
          windowScene.activationState == .foregroundActive,
          let sceneDelegate = windowScene.delegate as? SceneDelegate
        else {
          continue
        }
        sceneDelegate.presentRecoveryIfNeeded()
        return
      }
    }
  }
}
