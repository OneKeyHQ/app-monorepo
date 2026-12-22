import Foundation

// Pure Foundation state machine and atomic persistence for iOS BootRecovery.
// Deliberately independent of UIKit, MMKV, React, and Sentry so it can be
// verified directly with standalone Swift unit tests as well as linked into
// the OneKeyWallet target.

enum BootRecoveryPhase: String, Codable, Equatable, Sendable {
  case initializing
  case backgroundReady
  case foregroundBooting
  case healthy
  case interrupted
  case foregroundHang
  case recoveryShown
}

enum BootRecoveryLastOutcome: String, Codable, Equatable, Sendable {
  case none
  case settledEarlyCrash
  case settledForegroundAbnormalExit
  case settledForegroundHang
  case settledUncertainExit
  case settledBackgroundNeutral
  case settledInterrupted
  case settledHealthy
  case settledRecoveryShown
  case rolledBackOta
  case otaRollbackFailedFallback
  case autoRepairOtaCleanupFailed
  case userTryAgain
  case userAutoRepair
  case identityReset
  case migratedFromV1
  case forcedRecoveryRequested
}

enum PreviousCrashEvidence: String, Codable, Equatable, Sendable {
  /// Native crash reporter (Sentry) started and confirmed a fatal crash on the previous run.
  case confirmedNativeCrash
  /// Native crash reporter started and reported no fatal crash on the previous run.
  case noNativeCrash
  /// Native crash reporter was unavailable (not configured or not initialized).
  case unavailable
}

struct BootRecoveryHarnessProvenanceRecord: Codable, Equatable, Sendable {
  static let currentSchemaVersion = 1

  var schemaVersion: Int
  var productionLaunchToken: String
  var capturedCrashEvidence: PreviousCrashEvidence
  var isFinalized: Bool
  var updatedAtEpochMs: Int64

  init(
    schemaVersion: Int = BootRecoveryHarnessProvenanceRecord.currentSchemaVersion,
    productionLaunchToken: String,
    capturedCrashEvidence: PreviousCrashEvidence,
    isFinalized: Bool,
    updatedAtEpochMs: Int64
  ) {
    self.schemaVersion = schemaVersion
    self.productionLaunchToken = productionLaunchToken
    self.capturedCrashEvidence = capturedCrashEvidence
    self.isFinalized = isFinalized
    self.updatedAtEpochMs = updatedAtEpochMs
  }
}

enum BootRecoveryUserAction: String, Equatable, Sendable {
  case tryAgain = "try_again"
  case autoRepair = "auto_repair"
}

enum BootRecoveryRestartMode: String, Equatable, Sendable {
  case all
  case ui
  case unspecified
}

struct BootRecoveryIdentity: Equatable, Sendable {
  let nativeAppVersion: String
  let nativeBuildNumber: String
  let builtinBundleVersion: String
  let activeOtaVersion: String?

  /// Validates that an active OTA version belongs to the current native app version
  /// and extracts its bundle version suffix (matching `servicePendingInstallTask.ts`).
  var validActiveOtaBundleVersion: String? {
    guard
      let activeOtaVersion,
      !activeOtaVersion.isEmpty,
      !nativeAppVersion.isEmpty
    else {
      return nil
    }
    let prefix = nativeAppVersion + "-"
    guard activeOtaVersion.hasPrefix(prefix) else {
      return nil
    }
    let suffix = String(activeOtaVersion.dropFirst(prefix.count))
    guard
      !suffix.isEmpty,
      !suffix.contains(".."),
      suffix.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil
    else {
      return nil
    }
    return suffix
  }

  /// Canonical bundle identity distinguishing active OTA vs built-in bundle.
  var bundleIdentity: String {
    if let otaSuffix = validActiveOtaBundleVersion {
      return "ota:\(nativeAppVersion)-\(otaSuffix)"
    }
    return "builtin:\(builtinBundleVersion)"
  }

  var builtinIdentity: BootRecoveryIdentity {
    BootRecoveryIdentity(
      nativeAppVersion: nativeAppVersion,
      nativeBuildNumber: nativeBuildNumber,
      builtinBundleVersion: builtinBundleVersion,
      activeOtaVersion: nil
    )
  }
}

enum BootRecoveryEffectiveBundleSource: Equatable, Sendable {
  case otaCommon(url: URL, version: String)
  case otaMain(url: URL, version: String)
  case builtinCommon(url: URL)
  case builtinMain(url: URL)
  case debugMetro
  case none
}

struct BootRecoveryEffectiveBundleResolution: Equatable, Sendable {
  let source: BootRecoveryEffectiveBundleSource

  var initialBundleURL: URL? {
    switch source {
    case .otaCommon(let url, _),
         .otaMain(let url, _),
         .builtinCommon(let url),
         .builtinMain(let url):
      return url
    case .debugMetro, .none:
      return nil
    }
  }

  var effectiveOtaVersion: String? {
    switch source {
    case .otaCommon(_, let version), .otaMain(_, let version):
      return version.isEmpty ? nil : version
    case .builtinCommon, .builtinMain, .debugMetro, .none:
      return nil
    }
  }

  var isOta: Bool {
    effectiveOtaVersion != nil
  }
}

enum BootRecoveryBundleResolver {
  /// Resolves a filesystem URL from an OTA path (either `file://` URL string or raw path)
  /// only when the file actually exists on disk.
  static func resolveExistingFileURL(
    from bundlePath: String?,
    fileExists: (String) -> Bool
  ) -> URL? {
    guard let bundlePath, !bundlePath.isEmpty else {
      return nil
    }
    let isFileURL = bundlePath.hasPrefix("file://")
    let filePath = isFileURL ? (URL(string: bundlePath)?.path ?? bundlePath) : bundlePath
    guard fileExists(filePath) else {
      return nil
    }
    if isFileURL, let fileURL = URL(string: bundlePath) {
      return fileURL
    }
    return URL(fileURLWithPath: bundlePath)
  }

  /// Single shared Release bundle resolution decision used by both `AppDelegate.bundleURL()`
  /// and `BootRecoveryCoordinator.currentIdentity()`.
  ///
  /// `otaCommonPath()` and `otaMainPath()` invoke `BundleUpdateStore`'s validated selectors
  /// (which run prelaunch pending install, version/build invalidation, signature/checksum/schema
  /// checks, and entry-file existence). `storedBundleVersion()` is only read after a validated
  /// OTA file is confirmed on disk so a stale or invalid marker never misclassifies an
  /// effective built-in launch as OTA.
  static func resolveRelease(
    otaCommonPath: () -> String?,
    otaMainPath: () -> String?,
    storedBundleVersion: () -> String?,
    fileExists: (String) -> Bool,
    builtinCommonURL: () -> URL?,
    builtinMainURL: () -> URL?
  ) -> BootRecoveryEffectiveBundleResolution {
    if let commonURL = resolveExistingFileURL(from: otaCommonPath(), fileExists: fileExists),
       let version = storedBundleVersion(),
       !version.isEmpty {
      return BootRecoveryEffectiveBundleResolution(
        source: .otaCommon(url: commonURL, version: version)
      )
    }

    if let mainURL = resolveExistingFileURL(from: otaMainPath(), fileExists: fileExists),
       let version = storedBundleVersion(),
       !version.isEmpty {
      return BootRecoveryEffectiveBundleResolution(
        source: .otaMain(url: mainURL, version: version)
      )
    }

    if let builtinCommon = builtinCommonURL() {
      return BootRecoveryEffectiveBundleResolution(source: .builtinCommon(url: builtinCommon))
    }

    if let builtinMain = builtinMainURL() {
      return BootRecoveryEffectiveBundleResolution(source: .builtinMain(url: builtinMain))
    }

    return BootRecoveryEffectiveBundleResolution(source: .none)
  }

  static func resolveIdentity(
    nativeAppVersion: String,
    nativeBuildNumber: String,
    builtinBundleVersion: String,
    resolution: BootRecoveryEffectiveBundleResolution
  ) -> BootRecoveryIdentity {
    BootRecoveryIdentity(
      nativeAppVersion: nativeAppVersion,
      nativeBuildNumber: nativeBuildNumber,
      builtinBundleVersion: builtinBundleVersion,
      activeOtaVersion: resolution.effectiveOtaVersion
    )
  }
}

struct BootRecoveryRecord: Codable, Equatable, Sendable {
  static let currentSchemaVersion = 2

  var schemaVersion: Int
  var recordRevision: Int64
  var launchToken: String
  var nativeAppVersion: String
  var nativeBuildNumber: String
  var bundleIdentity: String
  var phase: BootRecoveryPhase
  var confirmedFailureCount: Int
  var attemptSettled: Bool
  var forcedRecovery: Bool
  var foregroundBootingInactive: Bool
  var lastOutcome: BootRecoveryLastOutcome
  var lastUpdatedAtEpochMs: Int64

  init(
    schemaVersion: Int = BootRecoveryRecord.currentSchemaVersion,
    recordRevision: Int64 = 0,
    launchToken: String,
    nativeAppVersion: String,
    nativeBuildNumber: String,
    bundleIdentity: String,
    phase: BootRecoveryPhase,
    confirmedFailureCount: Int,
    attemptSettled: Bool,
    forcedRecovery: Bool,
    foregroundBootingInactive: Bool = false,
    lastOutcome: BootRecoveryLastOutcome,
    lastUpdatedAtEpochMs: Int64
  ) {
    self.schemaVersion = schemaVersion
    self.recordRevision = recordRevision
    self.launchToken = launchToken
    self.nativeAppVersion = nativeAppVersion
    self.nativeBuildNumber = nativeBuildNumber
    self.bundleIdentity = bundleIdentity
    self.phase = phase
    self.confirmedFailureCount = confirmedFailureCount
    self.attemptSettled = attemptSettled
    self.forcedRecovery = forcedRecovery
    self.foregroundBootingInactive = foregroundBootingInactive
    self.lastOutcome = lastOutcome
    self.lastUpdatedAtEpochMs = lastUpdatedAtEpochMs
  }

  private enum CodingKeys: String, CodingKey {
    case schemaVersion
    case recordRevision
    case launchToken
    case nativeAppVersion
    case nativeBuildNumber
    case bundleIdentity
    case phase
    case confirmedFailureCount
    case attemptSettled
    case forcedRecovery
    case foregroundBootingInactive
    case lastOutcome
    case lastUpdatedAtEpochMs
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    self.schemaVersion = try container.decode(Int.self, forKey: .schemaVersion)
    self.recordRevision = try container.decodeIfPresent(Int64.self, forKey: .recordRevision) ?? 0
    self.launchToken = try container.decode(String.self, forKey: .launchToken)
    self.nativeAppVersion = try container.decode(String.self, forKey: .nativeAppVersion)
    self.nativeBuildNumber = try container.decode(String.self, forKey: .nativeBuildNumber)
    self.bundleIdentity = try container.decode(String.self, forKey: .bundleIdentity)
    self.phase = try container.decode(BootRecoveryPhase.self, forKey: .phase)
    self.confirmedFailureCount = try container.decode(Int.self, forKey: .confirmedFailureCount)
    self.attemptSettled = try container.decode(Bool.self, forKey: .attemptSettled)
    self.forcedRecovery = try container.decode(Bool.self, forKey: .forcedRecovery)
    self.foregroundBootingInactive =
      try container.decodeIfPresent(Bool.self, forKey: .foregroundBootingInactive) ?? false
    self.lastOutcome = try container.decode(BootRecoveryLastOutcome.self, forKey: .lastOutcome)
    self.lastUpdatedAtEpochMs = try container.decode(Int64.self, forKey: .lastUpdatedAtEpochMs)
  }
}

struct BootRecoveryConfig: Equatable, Sendable {
  var failureThreshold: Int
  var healthyStabilitySeconds: TimeInterval
  var foregroundHangTimeoutSeconds: TimeInterval
  var navigationHandoffGraceSeconds: TimeInterval
  var reentryRecoveryAckGraceSeconds: TimeInterval
  var healthyPersistRetryDelaySeconds: TimeInterval
  /// Hard per-generation cumulative cap for resumed App Reset operations on iOS.
  /// Derived from ServiceApp.resetAppInternal iOS sequential stage limits:
  /// 30s recoveryDrain + 3s liveActivityCleanup + 2x1s optional cleanups +
  /// 21x15s local/DB/marker/restart stages = 350s, plus 10s IPC/scheduling margin.
  var maxAppResetOperationLeaseSeconds: TimeInterval
  /// Hard per-generation cumulative cap for user-initiated NativeStorageBootstrapRoot
  /// repair operations on iOS. Derived from NATIVE_STORAGE_BOOTSTRAP_TIMEOUT_MS (65s)
  /// plus 25s for legacy AsyncStorage scan/repair commit.
  var maxStorageRepairOperationLeaseSeconds: TimeInterval
  /// When true (dual-thread iOS), transitioning initializing -> backgroundReady requires
  /// both main and background core checkpoints. When false, main core checkpoint suffices.
  var requiresBackgroundRuntimeCheckpoint: Bool

  init(
    failureThreshold: Int,
    healthyStabilitySeconds: TimeInterval,
    foregroundHangTimeoutSeconds: TimeInterval,
    navigationHandoffGraceSeconds: TimeInterval = 1.0,
    reentryRecoveryAckGraceSeconds: TimeInterval = 2.0,
    healthyPersistRetryDelaySeconds: TimeInterval = 1.0,
    maxAppResetOperationLeaseSeconds: TimeInterval = 360.0,
    maxStorageRepairOperationLeaseSeconds: TimeInterval = 90.0,
    requiresBackgroundRuntimeCheckpoint: Bool
  ) {
    self.failureThreshold = failureThreshold
    self.healthyStabilitySeconds = healthyStabilitySeconds
    self.foregroundHangTimeoutSeconds = foregroundHangTimeoutSeconds
    self.navigationHandoffGraceSeconds = navigationHandoffGraceSeconds
    self.reentryRecoveryAckGraceSeconds = reentryRecoveryAckGraceSeconds
    self.healthyPersistRetryDelaySeconds = healthyPersistRetryDelaySeconds
    self.maxAppResetOperationLeaseSeconds = maxAppResetOperationLeaseSeconds
    self.maxStorageRepairOperationLeaseSeconds = maxStorageRepairOperationLeaseSeconds
    self.requiresBackgroundRuntimeCheckpoint = requiresBackgroundRuntimeCheckpoint
  }

  static let `default` = BootRecoveryConfig(
    failureThreshold: 2,
    healthyStabilitySeconds: 5.0,
    foregroundHangTimeoutSeconds: 25.0,
    navigationHandoffGraceSeconds: 1.0,
    reentryRecoveryAckGraceSeconds: 2.0,
    healthyPersistRetryDelaySeconds: 1.0,
    maxAppResetOperationLeaseSeconds: 360.0,
    maxStorageRepairOperationLeaseSeconds: 90.0,
    requiresBackgroundRuntimeCheckpoint: true
  )
}

struct BootRecoveryLaunchResult: Equatable, Sendable {
  let record: BootRecoveryRecord
  let shouldLatchRecoveryGate: Bool
  let rolledBackOtaBundleVersion: String?
  let deferredForProtectedData: Bool

  init(
    record: BootRecoveryRecord,
    shouldLatchRecoveryGate: Bool,
    rolledBackOtaBundleVersion: String? = nil,
    deferredForProtectedData: Bool = false
  ) {
    self.record = record
    self.shouldLatchRecoveryGate = shouldLatchRecoveryGate
    self.rolledBackOtaBundleVersion = rolledBackOtaBundleVersion
    self.deferredForProtectedData = deferredForProtectedData
  }
}

enum BootRecoveryForegroundResolution: Equatable, Sendable {
  case proceedNormal
  case rolledBackOtaToBuiltin(appVersion: String, failedBundleVersion: String)
  case showRecovery(reason: String)
}

enum BootRecoveryTimerEvaluation: Equatable, Sendable {
  case idle
  case pending(nextCheckAfterSeconds: TimeInterval)
  case becameHealthy
  case foregroundHangDetected(confirmedFailureCount: Int)
  case showRecovery(reason: String)
}

struct BootRecoveryStabilityChallenge: Equatable, Sendable {
  let generation: Int
  let stabilityEpoch: Int
  let challenge: String
}

enum BootRecoveryLoadResult<Record: Equatable & Sendable>: Equatable, Sendable {
  case found(Record)
  case missing
  case corrupt
  case unavailable(fallbackReadable: Record?)

  var isUnavailable: Bool {
    if case .unavailable = self {
      return true
    }
    return false
  }
}

enum BootRecoveryProtectedStorageAvailability: Equatable, Sendable {
  /// At least one existing known user-storage path failed a read-only open/access check
  /// with a protection/permission error (e.g. pre-first-unlock Class C EPERM/EACCES).
  case inaccessible
  /// At least one known user-storage path exists and is readable, and none failed as inaccessible.
  case readable
  /// None of the known user-storage paths exist (e.g. genuinely new install).
  case missing
}

/// Read-only availability probe for known persisted iOS user-storage paths
/// (matching `AppDelegate.initializeFirstLaunch`). Performs open/close or directory
/// listing checks only — never reads file contents, never logs secrets, and never
/// writes or creates sentinel files.
struct BootRecoveryProtectedStorageProbe {
  enum PathOpenResult {
    case readableFile
    case directory
    case missing
    case inaccessible
    case otherError
  }

  let candidateURLs: [URL]
  private let openPath: (URL) -> PathOpenResult
  private let listDirectory: (URL) -> Result<[URL], Error>

  init(
    candidateURLs: [URL],
    openPath: @escaping (URL) -> PathOpenResult = BootRecoveryProtectedStorageProbe.defaultOpenPath,
    listDirectory: @escaping (URL) -> Result<[URL], Error> = BootRecoveryProtectedStorageProbe.defaultListDirectory
  ) {
    self.candidateURLs = candidateURLs
    self.openPath = openPath
    self.listDirectory = listDirectory
  }

  /// Known persisted settings/Realm/legacy storage paths checked by
  /// `AppDelegate.initializeFirstLaunch`.
  static func defaultCandidateURLs(
    fileManager: FileManager = .default,
    bundleIdentifier: String? = Bundle.main.bundleIdentifier
  ) -> [URL] {
    var urls: [URL] = []
    if let documentsURL = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first {
      urls.append(documentsURL.appendingPathComponent("mmkv/onekey-app-setting", isDirectory: false))
      urls.append(documentsURL.appendingPathComponent("OneKeyV5", isDirectory: false))
      urls.append(documentsURL.appendingPathComponent("default.realm", isDirectory: false))
    }
    if let appSupportURL = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first,
       let bundleIdentifier,
       !bundleIdentifier.isEmpty {
      urls.append(
        appSupportURL
          .appendingPathComponent(bundleIdentifier, isDirectory: true)
          .appendingPathComponent("RCTAsyncLocalStorage_V1", isDirectory: true)
      )
    }
    return urls
  }

  static func isMissingFileError(_ error: Error) -> Bool {
    var current: NSError? = error as NSError
    var depth = 0
    while let err = current, depth < 4 {
      if err.domain == NSCocoaErrorDomain &&
         (err.code == NSFileReadNoSuchFileError || err.code == NSFileNoSuchFileError) {
        return true
      }
      if err.domain == NSPOSIXErrorDomain && (err.code == Int(ENOENT) || err.code == Int(ENOTDIR)) {
        return true
      }
      current = err.userInfo[NSUnderlyingErrorKey] as? NSError
      depth += 1
    }
    return false
  }

  static func isProtectedOrPermissionError(_ error: Error) -> Bool {
    var current: NSError? = error as NSError
    var depth = 0
    while let err = current, depth < 4 {
      if err.domain == NSCocoaErrorDomain && err.code == NSFileReadNoPermissionError {
        return true
      }
      if err.domain == NSPOSIXErrorDomain && (err.code == Int(EPERM) || err.code == Int(EACCES)) {
        return true
      }
      current = err.userInfo[NSUnderlyingErrorKey] as? NSError
      depth += 1
    }
    return false
  }

  static func defaultOpenPath(_ url: URL) -> PathOpenResult {
    let fd = open(url.path, O_RDONLY | O_NONBLOCK)
    if fd >= 0 {
      var st = stat()
      let statOk = fstat(fd, &st) == 0
      _ = close(fd)
      if statOk && (st.st_mode & S_IFMT) == S_IFDIR {
        return .directory
      }
      return .readableFile
    }
    let err = errno
    if err == EISDIR {
      return .directory
    }
    let nsError = NSError(domain: NSPOSIXErrorDomain, code: Int(err))
    if isMissingFileError(nsError) {
      return .missing
    }
    if isProtectedOrPermissionError(nsError) {
      return .inaccessible
    }
    return .otherError
  }

  static func defaultListDirectory(_ url: URL) -> Result<[URL], Error> {
    do {
      let entries = try FileManager.default.contentsOfDirectory(
        at: url,
        includingPropertiesForKeys: nil,
        options: []
      )
      return .success(entries)
    } catch {
      return .failure(error)
    }
  }

  func probe() -> BootRecoveryProtectedStorageAvailability {
    var sawReadable = false
    for url in candidateURLs {
      switch openPath(url) {
      case .inaccessible:
        return .inaccessible
      case .readableFile:
        sawReadable = true
      case .missing, .otherError:
        break
      case .directory:
        switch listDirectory(url) {
        case .failure(let error):
          if Self.isProtectedOrPermissionError(error) {
            return .inaccessible
          }
        case .success(let children):
          // Check manifest.json first (RCTAsyncLocalStorage_V1), then up to a small bounded
          // number of deterministic child entries so protected files inside a readable
          // directory are caught without scanning large trees or reading any contents.
          let sorted = children.sorted { lhs, rhs in
            let lManifest = lhs.lastPathComponent == "manifest.json"
            let rManifest = rhs.lastPathComponent == "manifest.json"
            if lManifest != rManifest {
              return lManifest
            }
            return lhs.lastPathComponent < rhs.lastPathComponent
          }
          var checkedRegularFiles = 0
          for child in sorted where checkedRegularFiles < 4 {
            switch openPath(child) {
            case .inaccessible:
              return .inaccessible
            case .readableFile:
              sawReadable = true
              checkedRegularFiles += 1
            case .directory, .missing, .otherError:
              break
            }
          }
          if checkedRegularFiles == 0 {
            sawReadable = true
          }
        }
      }
    }
    return sawReadable ? .readable : .missing
  }
}

protocol BootRecoveryPersistence: AnyObject {
  func loadRecord() -> BootRecoveryRecord?
  func loadRecordResult() -> BootRecoveryLoadResult<BootRecoveryRecord>
  @discardableResult
  func saveRecord(_ record: BootRecoveryRecord) -> Bool
  func loadHarnessProvenance() -> BootRecoveryHarnessProvenanceRecord?
  func loadHarnessProvenanceResult() -> BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord>
  @discardableResult
  func saveHarnessProvenance(_ record: BootRecoveryHarnessProvenanceRecord) -> Bool
  func clearHarnessProvenance()
  func readLegacyFailCount() -> Int
  func readLegacyAppVersion() -> String
  func writeLegacyMirror(failCount: Int, appVersion: String)
  func readRecoveryAction() -> String?
  @discardableResult
  func writeRecoveryAction(_ action: String) -> Bool
  func clearRecoveryAction()
}

extension BootRecoveryPersistence {
  func loadRecordResult() -> BootRecoveryLoadResult<BootRecoveryRecord> {
    if let record = loadRecord() {
      return .found(record)
    }
    return .missing
  }
  func loadHarnessProvenance() -> BootRecoveryHarnessProvenanceRecord? { nil }
  func loadHarnessProvenanceResult() -> BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord> {
    if let record = loadHarnessProvenance() {
      return .found(record)
    }
    return .missing
  }
  @discardableResult
  func saveHarnessProvenance(_ record: BootRecoveryHarnessProvenanceRecord) -> Bool { false }
  func clearHarnessProvenance() {}
  func readRecoveryAction() -> String? { nil }
  func clearRecoveryAction() {}
}

protocol BootRecoveryOtaRollbackAdapter: AnyObject {
  func persistFailedOtaTarget(appVersion: String, bundleVersion: String) -> Bool
  func clearActiveOtaBundle() -> Bool
  func performDeferredAutoRepairOtaCleanup() -> Bool
}

extension BootRecoveryOtaRollbackAdapter {
  func performDeferredAutoRepairOtaCleanup() -> Bool {
    clearActiveOtaBundle()
  }
}

/// Atomic file-backed persistence with a non-purgeable, backup-excluded
/// `Library/OneKeyBootRecoveryFallback` fallback file and freshest-record selection.
/// Never writes or reads v2 state from UserDefaults so iOS device backups cannot restore
/// stale v2 ledgers and failed saves leave both existing on-disk records untouched.
final class BootRecoveryAtomicFileStore: BootRecoveryPersistence {
  private let fileURL: URL
  private let fallbackFileURL: URL
  private let harnessProvenanceFileURL: URL
  private let harnessProvenanceFallbackFileURL: URL
  private let defaults: UserDefaults
  private let legacyFallbackDefaultsKey: String
  private let excludeFromBackup: (inout URL) throws -> Void
  private let log: (String) -> Void
  private let encoder: JSONEncoder
  private let decoder: JSONDecoder

  static func defaultExcludeFromBackup(_ url: inout URL) throws {
    var excludeBackup = URLResourceValues()
    excludeBackup.isExcludedFromBackup = true
    try url.setResourceValues(excludeBackup)
  }

  init(
    fileURL: URL,
    fallbackFileURL: URL? = nil,
    defaults: UserDefaults = .standard,
    legacyFallbackDefaultsKey: String = BootRecoveryKeys.legacyFallbackStateDefaultsKey,
    excludeFromBackup: @escaping (inout URL) throws -> Void = BootRecoveryAtomicFileStore.defaultExcludeFromBackup,
    log: @escaping (String) -> Void = { _ in }
  ) {
    self.fileURL = fileURL
    let resolvedFallbackURL =
      fallbackFileURL
      ?? fileURL
        .deletingLastPathComponent()
        .appendingPathComponent("fallback-\(fileURL.lastPathComponent)", isDirectory: false)
    self.fallbackFileURL = resolvedFallbackURL
    self.harnessProvenanceFileURL = fileURL
      .deletingLastPathComponent()
      .appendingPathComponent("harness-provenance-v1.json", isDirectory: false)
    self.harnessProvenanceFallbackFileURL = resolvedFallbackURL
      .deletingLastPathComponent()
      .appendingPathComponent("fallback-harness-provenance-v1.json", isDirectory: false)
    self.defaults = defaults
    self.legacyFallbackDefaultsKey = legacyFallbackDefaultsKey
    self.excludeFromBackup = excludeFromBackup
    self.log = log
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    self.encoder = encoder
    self.decoder = JSONDecoder()
  }

  private static func nonPurgeableLibraryBaseURL(fileManager: FileManager) -> URL {
    if let libraryURL = fileManager.urls(for: .libraryDirectory, in: .userDomainMask).first {
      return libraryURL
    }
    return URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
      .appendingPathComponent("Library", isDirectory: true)
  }

  static func defaultFileURL(fileManager: FileManager = .default) -> URL {
    let baseDir =
      fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? nonPurgeableLibraryBaseURL(fileManager: fileManager)
        .appendingPathComponent("Application Support", isDirectory: true)
    return baseDir
      .appendingPathComponent(BootRecoveryKeys.stateDirectoryName, isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateFileName, isDirectory: false)
  }

  static func defaultFallbackFileURL(fileManager: FileManager = .default) -> URL {
    let baseDir = nonPurgeableLibraryBaseURL(fileManager: fileManager)
    return baseDir
      .appendingPathComponent(BootRecoveryKeys.fallbackStateDirectoryName, isDirectory: true)
      .appendingPathComponent(BootRecoveryKeys.stateFileName, isDirectory: false)
  }

  private enum SingleFileReadResult<Record: Equatable & Sendable> {
    case found(Record)
    case missing
    case corrupt
    case unavailable
  }

  private static func isMissingFileError(_ error: Error) -> Bool {
    BootRecoveryProtectedStorageProbe.isMissingFileError(error)
  }

  private static func isProtectedOrPermissionError(_ error: Error) -> Bool {
    BootRecoveryProtectedStorageProbe.isProtectedOrPermissionError(error)
  }

  private func readSingleFile<Record: Decodable & Equatable & Sendable>(
    _ type: Record.Type,
    from url: URL,
    logTag: String,
    isValid: (Record) -> Bool
  ) -> SingleFileReadResult<Record> {
    do {
      let data = try Data(contentsOf: url)
      guard let decoded = try? decoder.decode(type, from: data), isValid(decoded) else {
        return .corrupt
      }
      return .found(decoded)
    } catch {
      if Self.isMissingFileError(error) {
        return .missing
      }
      if !Self.isProtectedOrPermissionError(error) {
        let nsError = error as NSError
        log(
          "\(logTag): file=\(url.lastPathComponent) domain=\(nsError.domain) code=\(nsError.code)"
        )
      }
      return .unavailable
    }
  }

  private func loadDualFileResult<Record: Decodable & Equatable & Sendable>(
    _ type: Record.Type,
    primaryURL: URL,
    fallbackURL: URL,
    logTag: String,
    isValid: (Record) -> Bool,
    preferFallback: (_ primary: Record, _ fallback: Record) -> Bool
  ) -> BootRecoveryLoadResult<Record> {
    let primary = readSingleFile(type, from: primaryURL, logTag: logTag, isValid: isValid)
    let fallback = readSingleFile(type, from: fallbackURL, logTag: logTag, isValid: isValid)

    let bestReadable: Record?
    switch (primary, fallback) {
    case (.found(let p), .found(let f)):
      bestReadable = preferFallback(p, f) ? f : p
    case (.found(let p), _):
      bestReadable = p
    case (_, .found(let f)):
      bestReadable = f
    default:
      bestReadable = nil
    }

    if case .unavailable = primary {
      return .unavailable(fallbackReadable: bestReadable)
    }
    if case .unavailable = fallback {
      return .unavailable(fallbackReadable: bestReadable)
    }
    if let bestReadable {
      return .found(bestReadable)
    }
    if case .corrupt = primary {
      return .corrupt
    }
    if case .corrupt = fallback {
      return .corrupt
    }
    return .missing
  }

  private func writeAtomicRecord(
    _ data: Data,
    to url: URL,
    copyLabel: String
  ) -> Bool {
    let fm = FileManager.default
    var parentDir = url.deletingLastPathComponent()
    do {
      if !fm.fileExists(atPath: parentDir.path) {
        #if os(iOS)
        try fm.createDirectory(
          at: parentDir,
          withIntermediateDirectories: true,
          attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
        )
        #else
        try fm.createDirectory(at: parentDir, withIntermediateDirectories: true)
        #endif
      } else {
        #if os(iOS)
        try? fm.setAttributes(
          [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
          ofItemAtPath: parentDir.path
        )
        #endif
      }
      do {
        try excludeFromBackup(&parentDir)
      } catch {
        log("atomic_store_backup_exclusion_failed: copy=\(copyLabel) stage=parent_dir")
        return false
      }
      #if os(iOS)
      try data.write(
        to: url,
        options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
      )
      #else
      try data.write(to: url, options: [.atomic])
      #endif
      var fileURLForBackup = url
      do {
        try excludeFromBackup(&fileURLForBackup)
      } catch {
        // parentDir is already excluded from backup (covering children) and the atomic write
        // already succeeded; log diagnostics without reporting a false write failure.
        log("atomic_store_backup_exclusion_failed: copy=\(copyLabel) stage=file")
      }
      if let handle = try? FileHandle(forReadingFrom: url) {
        _ = fsync(handle.fileDescriptor)
        try? handle.close()
      }
      return true
    } catch {
      return false
    }
  }

  func loadRecordResult() -> BootRecoveryLoadResult<BootRecoveryRecord> {
    loadDualFileResult(
      BootRecoveryRecord.self,
      primaryURL: fileURL,
      fallbackURL: fallbackFileURL,
      logTag: "atomic_store_read_error",
      isValid: { $0.schemaVersion == BootRecoveryRecord.currentSchemaVersion },
      preferFallback: { p, f in
        if f.recordRevision != p.recordRevision {
          return f.recordRevision > p.recordRevision
        }
        return f.lastUpdatedAtEpochMs > p.lastUpdatedAtEpochMs
      }
    )
  }

  func loadRecord() -> BootRecoveryRecord? {
    if case .found(let record) = loadRecordResult() {
      return record
    }
    return nil
  }

  @discardableResult
  func saveRecord(_ record: BootRecoveryRecord) -> Bool {
    guard let data = try? encoder.encode(record) else {
      return false
    }
    let primaryPersisted = writeAtomicRecord(data, to: fileURL, copyLabel: "primary")
    let fallbackPersisted = writeAtomicRecord(data, to: fallbackFileURL, copyLabel: "fallback")
    if (primaryPersisted || fallbackPersisted) && defaults.object(forKey: legacyFallbackDefaultsKey) != nil {
      defaults.removeObject(forKey: legacyFallbackDefaultsKey)
      defaults.synchronize()
    }
    return primaryPersisted || fallbackPersisted
  }

  func loadHarnessProvenanceResult() -> BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord> {
    loadDualFileResult(
      BootRecoveryHarnessProvenanceRecord.self,
      primaryURL: harnessProvenanceFileURL,
      fallbackURL: harnessProvenanceFallbackFileURL,
      logTag: "atomic_store_provenance_read_error",
      isValid: {
        $0.schemaVersion == BootRecoveryHarnessProvenanceRecord.currentSchemaVersion &&
        !$0.productionLaunchToken.isEmpty
      },
      preferFallback: { p, f in
        if p.productionLaunchToken == f.productionLaunchToken, p.isFinalized != f.isFinalized {
          return f.isFinalized
        }
        return f.updatedAtEpochMs > p.updatedAtEpochMs
      }
    )
  }

  func loadHarnessProvenance() -> BootRecoveryHarnessProvenanceRecord? {
    if case .found(let record) = loadHarnessProvenanceResult() {
      return record
    }
    return nil
  }

  @discardableResult
  func saveHarnessProvenance(_ record: BootRecoveryHarnessProvenanceRecord) -> Bool {
    guard let data = try? encoder.encode(record) else {
      return false
    }
    let primaryPersisted = writeAtomicRecord(
      data,
      to: harnessProvenanceFileURL,
      copyLabel: "provenance_primary"
    )
    let fallbackPersisted = writeAtomicRecord(
      data,
      to: harnessProvenanceFallbackFileURL,
      copyLabel: "provenance_fallback"
    )
    return primaryPersisted || fallbackPersisted
  }

  func clearHarnessProvenance() {
    let fm = FileManager.default
    if fm.fileExists(atPath: harnessProvenanceFileURL.path) {
      try? fm.removeItem(at: harnessProvenanceFileURL)
    }
    if fm.fileExists(atPath: harnessProvenanceFallbackFileURL.path) {
      try? fm.removeItem(at: harnessProvenanceFallbackFileURL)
    }
  }

  func readLegacyFailCount() -> Int {
    defaults.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount)
  }

  func readLegacyAppVersion() -> String {
    defaults.string(forKey: BootRecoveryKeys.bootFailAppVersion) ?? ""
  }

  func writeLegacyMirror(failCount: Int, appVersion: String) {
    defaults.set(max(0, failCount), forKey: BootRecoveryKeys.consecutiveBootFailCount)
    if !appVersion.isEmpty {
      defaults.set(appVersion, forKey: BootRecoveryKeys.bootFailAppVersion)
    }
    defaults.synchronize()
  }

  func readRecoveryAction() -> String? {
    defaults.string(forKey: BootRecoveryKeys.recoveryAction)
  }

  @discardableResult
  func writeRecoveryAction(_ action: String) -> Bool {
    let previousValue = defaults.object(forKey: BootRecoveryKeys.recoveryAction)
    defaults.set(action, forKey: BootRecoveryKeys.recoveryAction)
    if defaults.synchronize() && defaults.string(forKey: BootRecoveryKeys.recoveryAction) == action {
      return true
    }
    if let previousValue {
      defaults.set(previousValue, forKey: BootRecoveryKeys.recoveryAction)
    } else {
      defaults.removeObject(forKey: BootRecoveryKeys.recoveryAction)
    }
    defaults.synchronize()
    return false
  }

  func clearRecoveryAction() {
    defaults.removeObject(forKey: BootRecoveryKeys.recoveryAction)
    defaults.synchronize()
  }
}

/// Core iOS BootRecovery lifecycle state machine.
/// Callers must serialize all invocations (e.g., via a dedicated serial DispatchQueue).
final class BootRecoveryStateMachine {
  private static let maxPersistedFailureCount = 10_000
  private static let navigationHandoffEligibleSources: Set<String> = [
    "BasicPage",
    "MarketHomeTabLayout",
    "TradingViewNativeFullscreenPage",
  ]
  /// Tokenized interactive recovery screens that must remain actionable even when
  /// main/background core runtime startup has failed or stalled.
  private static let preRuntimeInteractiveRecoverySources: Set<String> = [
    "NativeStorageBootstrapErrorScreen",
  ]
  /// Narrow allowlist of interactive startup gates permitted to hand off an active,
  /// laid-out, visible readiness token into a bounded user-initiated operation lease
  /// (AppResetStartupGate resumed reset/cancel and NativeStorageBootstrapErrorScreen
  /// storage repair).
  private static let interactiveOperationAllowedSources: Set<String> = [
    "AppResetStartupGate",
    "NativeStorageBootstrapErrorScreen",
  ]

  private struct NavigationStabilityHandoffCandidate {
    let generation: Int
    let stabilityStartMonotonic: TimeInterval
    let expiresAtMonotonic: TimeInterval
  }

  private struct InteractiveStartupOperationLease: Equatable {
    let generation: Int
    let source: String
    let operationToken: String
    let startedAtMonotonic: TimeInterval
    let deadlineMonotonic: TimeInterval
  }

  private struct SuspendedInteractiveStartupOperation: Equatable {
    let generation: Int
    let source: String
    let operationToken: String
    let remainingDurationSeconds: TimeInterval
  }

  private struct PendingVerifiedHealthyProof: Equatable {
    let generation: Int
    let stabilityEpoch: Int
    let verifiedSourceToken: String?
    let nextRetryAtMonotonic: TimeInterval
    let retryAttempt: Int
  }

  private(set) var config: BootRecoveryConfig
  private let persistence: BootRecoveryPersistence
  private let otaAdapter: BootRecoveryOtaRollbackAdapter
  private let nowEpochMs: () -> Int64
  private let monotonicNow: () -> TimeInterval
  private let makeLaunchToken: () -> String
  private let clearPendingTravelModeLaunchEpoch: () -> Bool
  private let probeProtectedUserStorage: () -> BootRecoveryProtectedStorageAvailability
  private let log: (String) -> Void

  private(set) var currentRecord: BootRecoveryRecord
  private(set) var currentIdentity: BootRecoveryIdentity
  private(set) var isHarnessMode: Bool = false
  private(set) var isDeferredForProtectedData: Bool = false
  private var suppressLedgerWritesForUnreadableLaunch: Bool = false
  private(set) var recoveryGateLatched: Bool = false
  private(set) var recoveryGateResolved: Bool = false
  private(set) var recoveryCompletedAwaitingRestart: Bool = false
  private(set) var hostStarted: Bool = false
  private(set) var runtimeGeneration: Int = 1
  private(set) var backgroundRuntimeGeneration: Int = 1

  var shouldHoldRecoveryWindow: Bool {
    !isHarnessMode && (
      recoveryGateLatched ||
      currentRecord.phase == .recoveryShown ||
      recoveryCompletedAwaitingRestart
    )
  }

  /// True only when an active, unresolved foreground phase has current-generation positive JS
  /// layout evidence but is still lacking a visible native window surface.
  var needsNativeWindowSurfaceRecheck: Bool {
    !isHarnessMode
      && !isDeferredForProtectedData
      && !suppressLedgerWritesForUnreadableLaunch
      && !recoveryGateLatched
      && !recoveryCompletedAwaitingRestart
      && isForegroundActive
      && !hasNativeWindowSurface
      && (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang)
      && hasCurrentGenerationUIReadiness()
  }

  /// True only when `generation` matches the active runtime generation and this generation
  /// has already durably settled in `.healthy` (`attemptSettled == true`, no pending healthy
  /// persistence retry) in normal non-harness, non-recovery flow.
  func isSettledHealthy(forGeneration generation: Int) -> Bool {
    !isHarnessMode
      && !isDeferredForProtectedData
      && !recoveryGateLatched
      && !recoveryCompletedAwaitingRestart
      && generation > 0
      && generation == runtimeGeneration
      && currentRecord.phase == .healthy
      && currentRecord.attemptSettled
      && pendingVerifiedHealthyProof == nil
  }

  private(set) var isForegroundActive: Bool = false
  private(set) var hasNativeWindowSurface: Bool = false
  private(set) var hasJSLayoutEvidence: Bool = false
  private(set) var mainUIReadyGeneration: Int? = nil
  private(set) var pendingLegacyUIReadyGeneration: Int? = nil
  private(set) var activeMainUIReadyTokens: [String: String] = [:]
  private(set) var revokedMainUIReadyTokens: Set<String> = []
  private var hasUntokenizedJSLayoutEvidence: Bool = false

  private(set) var mainCoreReady: Bool = false
  private(set) var backgroundCoreReady: Bool = false
  private var isSceneSurfaceInitInProgress: Bool = false
  private var wasBackgroundedSinceHang: Bool = false
  private var reloadArmedInProgress: Bool = false

  private var activeSegmentStartMonotonic: TimeInterval? = nil
  private var accumulatedActiveHangSeconds: TimeInterval = 0
  private var activeInteractiveOperation: InteractiveStartupOperationLease? = nil
  private var suspendedInteractiveOperation: SuspendedInteractiveStartupOperation? = nil
  private var endedInteractiveOperationTokens: Set<String> = []
  private var consumedInteractiveOperationSeconds: TimeInterval = 0
  private var consumedInteractiveOperationSecondsBySource: [String: TimeInterval] = [:]
  private var stabilityStartMonotonic: TimeInterval? = nil

  var hasActiveInteractiveOperation: Bool {
    activeInteractiveOperation != nil
  }

  var hasSuspendedInteractiveOperation: Bool {
    suspendedInteractiveOperation != nil
  }
  private var navigationHandoffCandidate: NavigationStabilityHandoffCandidate? = nil
  private(set) var stabilityEpoch: Int = 0
  private(set) var pendingStabilityChallenge: BootRecoveryStabilityChallenge? = nil
  private var pendingVerifiedHealthyProof: PendingVerifiedHealthyProof? = nil
  private var reentryRecoveryGraceArmed: Bool = false
  private var reentryRecoveryGraceConsumed: Bool = false
  private var reentryRecoveryGraceStartMonotonic: TimeInterval? = nil
  private var forcedRecoveryRequestedInCurrentProcess: Bool = false
  private var hasPreparedHarnessMarkerInCurrentProcess: Bool = false
  private var harnessProvenanceOwnedByCurrentProcess: Bool = false
  private var harnessProvenanceTokenForCurrentProcess: String? = nil
  private(set) var lastExpectedLegacyMirrorValue: Int = 0
  private(set) var hasSyncedLegacyMirror: Bool = false

  init(
    config: BootRecoveryConfig = .default,
    persistence: BootRecoveryPersistence,
    otaAdapter: BootRecoveryOtaRollbackAdapter,
    nowEpochMs: @escaping () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000.0) },
    monotonicNow: @escaping () -> TimeInterval = { ProcessInfo.processInfo.systemUptime },
    makeLaunchToken: @escaping () -> String = { UUID().uuidString },
    clearPendingTravelModeLaunchEpoch: @escaping () -> Bool = { true },
    probeProtectedUserStorage: @escaping () -> BootRecoveryProtectedStorageAvailability = { .missing },
    log: @escaping (String) -> Void = { _ in }
  ) {
    self.config = config
    self.persistence = persistence
    self.otaAdapter = otaAdapter
    self.nowEpochMs = nowEpochMs
    self.monotonicNow = monotonicNow
    self.makeLaunchToken = makeLaunchToken
    self.clearPendingTravelModeLaunchEpoch = clearPendingTravelModeLaunchEpoch
    self.probeProtectedUserStorage = probeProtectedUserStorage
    self.log = log
    let emptyIdentity = BootRecoveryIdentity(
      nativeAppVersion: "",
      nativeBuildNumber: "",
      builtinBundleVersion: "",
      activeOtaVersion: nil
    )
    self.currentIdentity = emptyIdentity
    self.currentRecord = BootRecoveryRecord(
      schemaVersion: BootRecoveryRecord.currentSchemaVersion,
      recordRevision: 0,
      launchToken: "",
      nativeAppVersion: "",
      nativeBuildNumber: "",
      bundleIdentity: emptyIdentity.bundleIdentity,
      phase: .initializing,
      confirmedFailureCount: 0,
      attemptSettled: false,
      forcedRecovery: false,
      lastOutcome: .none,
      lastUpdatedAtEpochMs: 0
    )
  }

  /// Called as early as possible during harness launch (after `initializeFirstLaunch` and
  /// BEFORE `initializeNativeSentry`) so a crash during Sentry/MMKV initialization on the
  /// first harness run still leaves an `.unavailable` sidecar correlated with the previous
  /// production `launchToken` instead of letting a later production launch mistake the
  /// harness crash for a production crash. Never mutates production ledger or action bytes.
  func onHarnessEarlyLaunchMarker() {
    hasPreparedHarnessMarkerInCurrentProcess = true
    harnessProvenanceOwnedByCurrentProcess = false
    harnessProvenanceTokenForCurrentProcess = nil

    guard case .found(let previous) = persistence.loadRecordResult(), !previous.launchToken.isEmpty else {
      return
    }
    if case .found(let existing) = persistence.loadHarnessProvenanceResult(),
       existing.productionLaunchToken == previous.launchToken {
      log(
        "harness_provenance: early_marker preserved token_match=true evidence=\(existing.capturedCrashEvidence.rawValue) finalized=\(existing.isFinalized)"
      )
      return
    }
    let marker = BootRecoveryHarnessProvenanceRecord(
      productionLaunchToken: previous.launchToken,
      capturedCrashEvidence: .unavailable,
      isFinalized: false,
      updatedAtEpochMs: nowEpochMs()
    )
    if persistence.saveHarnessProvenance(marker) {
      harnessProvenanceOwnedByCurrentProcess = true
      harnessProvenanceTokenForCurrentProcess = previous.launchToken
      log("harness_provenance: early_marker wrote evidence=unavailable finalized=false")
    }
  }

  private func shouldDeferMissingLedgerForProtectedUserStorage(
    recordLoad: BootRecoveryLoadResult<BootRecoveryRecord>,
    provenanceLoad: BootRecoveryLoadResult<BootRecoveryHarnessProvenanceRecord>
  ) -> Bool {
    guard case .missing = recordLoad, case .missing = provenanceLoad else {
      return false
    }
    return probeProtectedUserStorage() == .inaccessible
  }

  /// Read-only preflight check used before `didFinishLaunching` side effects.
  /// Returns `true` only when protected data is currently unavailable AND either:
  /// - an actual read of the boot-recovery ledger or harness-provenance sidecar fails as
  ///   inaccessible, OR
  /// - both v2 ledger and provenance are missing (e.g. first launch after upgrade) AND a
  ///   read-only availability probe of known persisted user storage fails as inaccessible.
  /// After first unlock (even while the device is locked), Class C files remain readable
  /// so this returns `false` and normal headless wakes proceed immediately. Genuinely new
  /// installs (all known storage missing) and unlocked launches (`isProtectedDataAvailable == true`)
  /// also return `false` so startup is never stalled indefinitely.
  func shouldDeferLaunchForProtectedData(isProtectedDataAvailable: Bool) -> Bool {
    guard !isProtectedDataAvailable else {
      return false
    }
    let recordLoad = persistence.loadRecordResult()
    if recordLoad.isUnavailable {
      return true
    }
    let provenanceLoad = persistence.loadHarnessProvenanceResult()
    if provenanceLoad.isUnavailable {
      return true
    }
    return shouldDeferMissingLedgerForProtectedUserStorage(
      recordLoad: recordLoad,
      provenanceLoad: provenanceLoad
    )
  }

  /// Called once per process launch inside `didFinishLaunching`, after native crash SDK init
  /// and before creating the React Native host.
  ///
  /// - In harness mode: completely bypasses and never writes to the production ledger.
  /// - When protected data is unavailable and an actual ledger read fails as inaccessible:
  ///   defers settlement and host creation (`deferredForProtectedData == true`) without
  ///   overwriting the ledger or bypassing pending Quick Fix.
  /// - When confirmed failures reach threshold on an active OTA (and not forced recovery):
  ///   eagerly rolls back OTA BEFORE RN host creation so Expo launch order, cold links,
  ///   and built-in silent-push wakes remain intact.
  /// - When non-OTA threshold is reached, forced recovery is set, or OTA rollback fails:
  ///   latches recovery gate (`shouldLatchRecoveryGate == true`) without starting RN host
  ///   and without creating UI on background-only wakes.
  @discardableResult
  func onProcessLaunch(
    identity: BootRecoveryIdentity,
    crashEvidence: PreviousCrashEvidence,
    isHarnessMode: Bool,
    isProtectedDataAvailable: Bool = true
  ) -> BootRecoveryLaunchResult {
    onProcessLaunch(
      resolveIdentity: { identity },
      crashEvidence: crashEvidence,
      isHarnessMode: isHarnessMode,
      isProtectedDataAvailable: isProtectedDataAvailable
    )
  }

  @discardableResult
  func onProcessLaunch(
    resolveIdentity: () -> BootRecoveryIdentity,
    crashEvidence: PreviousCrashEvidence,
    isHarnessMode: Bool,
    isProtectedDataAvailable: Bool = true
  ) -> BootRecoveryLaunchResult {
    self.isHarnessMode = isHarnessMode
    self.isDeferredForProtectedData = false
    self.suppressLedgerWritesForUnreadableLaunch = false
    self.recoveryCompletedAwaitingRestart = false
    self.hostStarted = false
    self.runtimeGeneration = 1
    self.backgroundRuntimeGeneration = 1
    self.isForegroundActive = false
    self.hasNativeWindowSurface = false
    self.clearCurrentGenerationUIReadiness()
    self.mainCoreReady = false
    self.backgroundCoreReady = false
    self.isSceneSurfaceInitInProgress = false
    self.wasBackgroundedSinceHang = false
    self.reloadArmedInProgress = false
    self.activeSegmentStartMonotonic = nil
    self.accumulatedActiveHangSeconds = 0
    self.stabilityStartMonotonic = nil
    self.stabilityEpoch = 0
    self.pendingStabilityChallenge = nil
    self.forcedRecoveryRequestedInCurrentProcess = false
    self.hasSyncedLegacyMirror = false

    let launchToken = makeLaunchToken()
    let nowMs = nowEpochMs()

    if isHarnessMode {
      let identity = resolveIdentity()
      self.currentIdentity = identity
      // Capture previous production Sentry crash provenance into the distinct sidecar
      // on the FIRST harness run only, without touching production ledger or action bytes.
      if hasPreparedHarnessMarkerInCurrentProcess,
         harnessProvenanceOwnedByCurrentProcess,
         let token = harnessProvenanceTokenForCurrentProcess {
        let snapshot = BootRecoveryHarnessProvenanceRecord(
          productionLaunchToken: token,
          capturedCrashEvidence: crashEvidence,
          isFinalized: true,
          updatedAtEpochMs: nowMs
        )
        _ = persistence.saveHarnessProvenance(snapshot)
        harnessProvenanceOwnedByCurrentProcess = false
        log(
          "harness_provenance: finalized evidence=\(crashEvidence.rawValue) finalized=true"
        )
      }
      // Strictly isolate harness runs: never consume production recovery intent,
      // never perform deferred OTA cleanup, and never read-settle or overwrite production ledger.
      recoveryGateLatched = false
      recoveryGateResolved = true
      currentRecord = BootRecoveryRecord(
        schemaVersion: BootRecoveryRecord.currentSchemaVersion,
        recordRevision: 0,
        launchToken: launchToken,
        nativeAppVersion: identity.nativeAppVersion,
        nativeBuildNumber: identity.nativeBuildNumber,
        bundleIdentity: identity.bundleIdentity,
        phase: .healthy,
        confirmedFailureCount: 0,
        attemptSettled: true,
        forcedRecovery: false,
        lastOutcome: .none,
        lastUpdatedAtEpochMs: nowMs
      )
      log("launch harness_bypass: production ledger and recovery intent untouched")
      return BootRecoveryLaunchResult(
        record: currentRecord,
        shouldLatchRecoveryGate: false
      )
    }

    hasPreparedHarnessMarkerInCurrentProcess = false
    harnessProvenanceOwnedByCurrentProcess = false
    harnessProvenanceTokenForCurrentProcess = nil

    // Load the backup-excluded native ledger ONCE after harness bypass.
    // Distinguish inaccessible (pre-first-unlock / permission-denied) reads from genuinely
    // absent or corrupt files so a protected-data read never overwrites the existing ledger
    // or bypasses pending Quick Fix (`auto_repair`).
    let recordLoad = persistence.loadRecordResult()
    let provenanceLoad = persistence.loadHarnessProvenanceResult()
    let missingLedgerUserStorageUnavailable =
      !isProtectedDataAvailable &&
      !recordLoad.isUnavailable &&
      !provenanceLoad.isUnavailable &&
      shouldDeferMissingLedgerForProtectedUserStorage(
        recordLoad: recordLoad,
        provenanceLoad: provenanceLoad
      )

    if !isProtectedDataAvailable && (
      recordLoad.isUnavailable ||
      provenanceLoad.isUnavailable ||
      missingLedgerUserStorageUnavailable
    ) {
      isDeferredForProtectedData = true
      recoveryGateLatched = false
      recoveryGateResolved = false
      log(
        "launch deferred: protected_data_unavailable record_unavailable=\(recordLoad.isUnavailable) provenance_unavailable=\(provenanceLoad.isUnavailable) user_storage_unavailable=\(missingLedgerUserStorageUnavailable)"
      )
      return BootRecoveryLaunchResult(
        record: currentRecord,
        shouldLatchRecoveryGate: false,
        rolledBackOtaBundleVersion: nil,
        deferredForProtectedData: true
      )
    }

    let previous: BootRecoveryRecord?
    switch recordLoad {
    case .found(let rec):
      previous = rec
    case .missing, .corrupt:
      previous = nil
    case .unavailable(let fallbackReadable):
      // Device is already unlocked (`isProtectedDataAvailable == true`), so waiting for an
      // unlock notification would stall forever. Even if the other ledger copy is readable,
      // the unavailable copy may hold a newer Quick Fix or failure record after a partial save,
      // so freshness cannot be determined. Preserve both files on disk without settlement,
      // OTA cleanup, legacy mirror sync, or writes, and allow launch to proceed.
      suppressLedgerWritesForUnreadableLaunch = true
      let identity = resolveIdentity()
      self.currentIdentity = identity
      recoveryGateLatched = false
      recoveryGateResolved = true
      currentRecord = BootRecoveryRecord(
        schemaVersion: BootRecoveryRecord.currentSchemaVersion,
        recordRevision: 0,
        launchToken: launchToken,
        nativeAppVersion: identity.nativeAppVersion,
        nativeBuildNumber: identity.nativeBuildNumber,
        bundleIdentity: identity.bundleIdentity,
        phase: .initializing,
        confirmedFailureCount: 0,
        attemptSettled: false,
        forcedRecovery: false,
        lastOutcome: .none,
        lastUpdatedAtEpochMs: nowMs
      )
      log(
        "launch read_error: ledger_unavailable_while_unlocked preserving_existing_ledger readable_copy_present=\(fallbackReadable != nil)"
      )
      return BootRecoveryLaunchResult(
        record: currentRecord,
        shouldLatchRecoveryGate: false,
        rolledBackOtaBundleVersion: nil,
        deferredForProtectedData: false
      )
    }

    let harnessProvenance: BootRecoveryHarnessProvenanceRecord?
    switch provenanceLoad {
    case .found(let prov):
      harnessProvenance = prov
    case .missing, .corrupt:
      harnessProvenance = nil
    case .unavailable(let fallbackReadable):
      harnessProvenance = fallbackReadable
      log(
        "launch read_warning: harness_provenance_unavailable_while_unlocked fallback_present=\(fallbackReadable != nil)"
      )
    }
    let effectiveCrashEvidence: PreviousCrashEvidence
    if let previous,
       !previous.launchToken.isEmpty,
       let harnessProvenance,
       harnessProvenance.productionLaunchToken == previous.launchToken {
      effectiveCrashEvidence = harnessProvenance.capturedCrashEvidence
      log(
        "launch provenance: applied harness snapshot token_match=true evidence=\(effectiveCrashEvidence.rawValue) finalized=\(harnessProvenance.isFinalized) raw=\(crashEvidence.rawValue)"
      )
    } else {
      if let harnessProvenance {
        log(
          "launch provenance: ignored mismatched snapshot token_match=false evidence=\(harnessProvenance.capturedCrashEvidence.rawValue) finalized=\(harnessProvenance.isFinalized)"
        )
      }
      effectiveCrashEvidence = crashEvidence
    }
    let needsDeferredAutoRepairCleanup =
      previous?.lastOutcome == .userAutoRepair ||
      previous?.lastOutcome == .autoRepairOtaCleanupFailed

    if needsDeferredAutoRepairCleanup {
      let cleanupOk = otaAdapter.performDeferredAutoRepairOtaCleanup()
      if !cleanupOk {
        let identity = resolveIdentity()
        self.currentIdentity = identity
        let baseRevision = max(0, previous?.recordRevision ?? 0)
        let preservedCount = Self.clampedFailureCount(previous?.confirmedFailureCount ?? 0)
        let preservedForced = previous?.forcedRecovery ?? false
        recoveryGateLatched = true
        recoveryGateResolved = false
        currentRecord = BootRecoveryRecord(
          schemaVersion: BootRecoveryRecord.currentSchemaVersion,
          recordRevision: baseRevision,
          launchToken: launchToken,
          nativeAppVersion: identity.nativeAppVersion,
          nativeBuildNumber: identity.nativeBuildNumber,
          bundleIdentity: identity.bundleIdentity,
          phase: .initializing,
          confirmedFailureCount: preservedCount,
          attemptSettled: true,
          forcedRecovery: preservedForced,
          lastOutcome: .autoRepairOtaCleanupFailed,
          lastUpdatedAtEpochMs: nowMs
        )
        let persisted = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        if persisted && harnessProvenance != nil {
          persistence.clearHarnessProvenance()
        }
        log(
          "launch latched: deferred_auto_repair_ota_cleanup_failed count=\(preservedCount) bundle=\(identity.bundleIdentity)"
        )
        return BootRecoveryLaunchResult(
          record: currentRecord,
          shouldLatchRecoveryGate: true
        )
      }
      log("launch deferred_auto_repair_ota_cleanup: succeeded")
    }

    let identity = resolveIdentity()
    self.currentIdentity = identity
    let baseRevision = max(0, previous?.recordRevision ?? 0)

    var settledCount = 0
    var settledForced = false
    var outcome: BootRecoveryLastOutcome = .none

    if let previous {
      let identityMatches =
        previous.nativeAppVersion == identity.nativeAppVersion &&
        previous.nativeBuildNumber == identity.nativeBuildNumber &&
        previous.bundleIdentity == identity.bundleIdentity

      if !identityMatches {
        settledCount = 0
        settledForced = false
        outcome = .identityReset
        log(
          "launch settle: identity_changed prev_ver=\(previous.nativeAppVersion) prev_build=\(previous.nativeBuildNumber) prev_bundle=\(previous.bundleIdentity) cur_ver=\(identity.nativeAppVersion) cur_build=\(identity.nativeBuildNumber) cur_bundle=\(identity.bundleIdentity) -> count=0"
        )
      } else {
        settledCount = Self.clampedFailureCount(previous.confirmedFailureCount)
        settledForced = previous.forcedRecovery
        switch previous.phase {
        case .initializing:
          if !previous.attemptSettled {
            switch effectiveCrashEvidence {
            case .confirmedNativeCrash:
              settledCount = Self.incrementFailureCount(settledCount)
              outcome = .settledEarlyCrash
              log(
                "launch settle: prev_phase=initializing crash_evidence=confirmed_native_crash -> count=\(settledCount)"
              )
            case .noNativeCrash:
              outcome = .settledUncertainExit
              log(
                "launch settle: prev_phase=initializing crash_evidence=no_native_crash uncertain_exit -> count=\(settledCount) (+0)"
              )
            case .unavailable:
              outcome = .settledUncertainExit
              log(
                "launch settle: prev_phase=initializing crash_evidence=unavailable uncertain_exit -> count=\(settledCount) (+0)"
              )
            }
          } else {
            outcome = .settledBackgroundNeutral
            log(
              "launch settle: prev_phase=initializing already_settled=true -> count=\(settledCount) (+0)"
            )
          }

        case .backgroundReady:
          outcome = .settledBackgroundNeutral
          log(
            "launch settle: prev_phase=backgroundReady crash_evidence=\(effectiveCrashEvidence.rawValue) neutral -> count=\(settledCount) (+0)"
          )

        case .foregroundBooting:
          if !previous.attemptSettled {
            if previous.foregroundBootingInactive {
              switch effectiveCrashEvidence {
              case .confirmedNativeCrash:
                settledCount = Self.incrementFailureCount(settledCount)
                outcome = .settledForegroundAbnormalExit
                log(
                  "launch settle: prev_phase=foregroundBooting inactive=true abnormal_exit crash_evidence=\(effectiveCrashEvidence.rawValue) -> count=\(settledCount)"
                )
              case .noNativeCrash, .unavailable:
                outcome = .settledInterrupted
                log(
                  "launch settle: prev_phase=foregroundBooting inactive=true crash_evidence=\(effectiveCrashEvidence.rawValue) neutral -> count=\(settledCount) (+0)"
                )
              }
            } else {
              settledCount = Self.incrementFailureCount(settledCount)
              outcome = .settledForegroundAbnormalExit
              log(
                "launch settle: prev_phase=foregroundBooting abnormal_exit crash_evidence=\(effectiveCrashEvidence.rawValue) -> count=\(settledCount)"
              )
            }
          } else {
            outcome = .settledInterrupted
            log(
              "launch settle: prev_phase=foregroundBooting already_settled=true -> count=\(settledCount) (+0)"
            )
          }

        case .foregroundHang:
          if !previous.attemptSettled {
            settledCount = Self.incrementFailureCount(settledCount)
          }
          outcome = .settledForegroundHang
          log(
            "launch settle: prev_phase=foregroundHang already_settled=\(previous.attemptSettled) -> count=\(settledCount)"
          )

        case .healthy:
          outcome = .settledHealthy
          log(
            "launch settle: prev_phase=healthy -> count=\(settledCount) forced=\(settledForced)"
          )

        case .interrupted:
          outcome = .settledInterrupted
          log(
            "launch settle: prev_phase=interrupted -> count=\(settledCount) forced=\(settledForced)"
          )

        case .recoveryShown:
          outcome = .settledRecoveryShown
          log(
            "launch settle: prev_phase=recoveryShown -> count=\(settledCount) forced=\(settledForced)"
          )
        }
      }
    } else {
      let legacyCount = persistence.readLegacyFailCount()
      let legacyVersion = persistence.readLegacyAppVersion()
      settledCount = 0
      settledForced = false
      outcome = legacyCount > 0 ? .migratedFromV1 : .none
      if legacyCount > 0 {
        log(
          "launch migrate_v1: discarded unverified legacy_count=\(legacyCount) legacy_version=\(legacyVersion) cur_ver=\(identity.nativeAppVersion) -> count=0"
        )
      } else {
        log(
          "launch init: fresh_state ver=\(identity.nativeAppVersion) build=\(identity.nativeBuildNumber) bundle=\(identity.bundleIdentity)"
        )
      }
    }

    let thresholdReached = settledForced || settledCount >= config.failureThreshold

    // Eagerly roll back a confirmed-failing active OTA BEFORE creating the RN host,
    // preserving normal Expo launch order, cold links, and built-in silent-push wakes.
    if thresholdReached,
       !settledForced,
       let failedBundleVersion = identity.validActiveOtaBundleVersion {
      let persistedFailedTarget = otaAdapter.persistFailedOtaTarget(
        appVersion: identity.nativeAppVersion,
        bundleVersion: failedBundleVersion
      )
      if persistedFailedTarget, otaAdapter.clearActiveOtaBundle() {
        let builtin = identity.builtinIdentity
        currentIdentity = builtin
        recoveryGateLatched = false
        recoveryGateResolved = true
        currentRecord = BootRecoveryRecord(
          schemaVersion: BootRecoveryRecord.currentSchemaVersion,
          recordRevision: baseRevision,
          launchToken: launchToken,
          nativeAppVersion: builtin.nativeAppVersion,
          nativeBuildNumber: builtin.nativeBuildNumber,
          bundleIdentity: builtin.bundleIdentity,
          phase: .initializing,
          confirmedFailureCount: 0,
          attemptSettled: false,
          forcedRecovery: false,
          lastOutcome: .rolledBackOta,
          lastUpdatedAtEpochMs: nowMs
        )
        let persisted = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        if persisted && harnessProvenance != nil {
          persistence.clearHarnessProvenance()
        }
        log(
          "launch ota_rolled_back: appVersion=\(builtin.nativeAppVersion) failedBundle=\(failedBundleVersion) nextBundle=\(builtin.bundleIdentity) count=0"
        )
        return BootRecoveryLaunchResult(
          record: currentRecord,
          shouldLatchRecoveryGate: false,
          rolledBackOtaBundleVersion: failedBundleVersion
        )
      }

      // OTA rollback failed -> latch native recovery fallback before RN host starts.
      recoveryGateLatched = true
      recoveryGateResolved = false
      currentRecord = BootRecoveryRecord(
        schemaVersion: BootRecoveryRecord.currentSchemaVersion,
        recordRevision: baseRevision,
        launchToken: launchToken,
        nativeAppVersion: identity.nativeAppVersion,
        nativeBuildNumber: identity.nativeBuildNumber,
        bundleIdentity: identity.bundleIdentity,
        phase: .initializing,
        confirmedFailureCount: settledCount,
        attemptSettled: true,
        forcedRecovery: settledForced,
        lastOutcome: .otaRollbackFailedFallback,
        lastUpdatedAtEpochMs: nowMs
      )
      let persisted = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      if persisted && harnessProvenance != nil {
        persistence.clearHarnessProvenance()
      }
      log(
        "launch latched: ota_rollback_failed persistedFailedTarget=\(persistedFailedTarget) count=\(settledCount)"
      )
      return BootRecoveryLaunchResult(
        record: currentRecord,
        shouldLatchRecoveryGate: true
      )
    }

    if thresholdReached {
      recoveryGateLatched = true
      recoveryGateResolved = false
      // Keep attemptSettled = true while latched so background-only wakes neither
      // increment nor consume failure history and never create recovery UI.
      currentRecord = BootRecoveryRecord(
        schemaVersion: BootRecoveryRecord.currentSchemaVersion,
        recordRevision: baseRevision,
        launchToken: launchToken,
        nativeAppVersion: identity.nativeAppVersion,
        nativeBuildNumber: identity.nativeBuildNumber,
        bundleIdentity: identity.bundleIdentity,
        phase: .initializing,
        confirmedFailureCount: settledCount,
        attemptSettled: true,
        forcedRecovery: settledForced,
        lastOutcome: outcome,
        lastUpdatedAtEpochMs: nowMs
      )
      let persisted = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      if persisted && harnessProvenance != nil {
        persistence.clearHarnessProvenance()
      }
      log(
        "launch latched: recovery_gate=true count=\(settledCount) forced=\(settledForced) bundle=\(identity.bundleIdentity)"
      )
    } else {
      recoveryGateLatched = false
      recoveryGateResolved = true
      currentRecord = BootRecoveryRecord(
        schemaVersion: BootRecoveryRecord.currentSchemaVersion,
        recordRevision: baseRevision,
        launchToken: launchToken,
        nativeAppVersion: identity.nativeAppVersion,
        nativeBuildNumber: identity.nativeBuildNumber,
        bundleIdentity: identity.bundleIdentity,
        phase: .initializing,
        confirmedFailureCount: settledCount,
        attemptSettled: false,
        forcedRecovery: false,
        lastOutcome: outcome,
        lastUpdatedAtEpochMs: nowMs
      )
      let persisted = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      if persisted && harnessProvenance != nil {
        persistence.clearHarnessProvenance()
      }
      log(
        "launch ready: phase=initializing count=\(settledCount) bundle=\(identity.bundleIdentity)"
      )
    }

    return BootRecoveryLaunchResult(
      record: currentRecord,
      shouldLatchRecoveryGate: recoveryGateLatched
    )
  }

  /// Shared state transition for re-arming a replacement runtime (called from both the
  /// synchronous native `onHostReloadWillStart` checkpoint and the `onHostStarted` fallback)
  /// so identity resets, readiness invalidation, and active/offscreen phase re-arming never diverge.
  private func rearmReplacementRuntime(
    identity: BootRecoveryIdentity?,
    preserveBackgroundLifetime: Bool,
    preserveBackgroundReadiness: Bool,
    logTag: String
  ) {
    runtimeGeneration += 1
    let identityChanged = (identity != nil && identity != currentIdentity)
    let keepBackgroundLifetime = preserveBackgroundLifetime && !identityChanged
    if !keepBackgroundLifetime {
      backgroundRuntimeGeneration += 1
    }
    clearCurrentGenerationUIReadiness()
    mainCoreReady = false
    backgroundCoreReady = keepBackgroundLifetime ? preserveBackgroundReadiness : false
    stabilityStartMonotonic = nil
    accumulatedActiveHangSeconds = 0
    wasBackgroundedSinceHang = false

    if let identity, identity != currentIdentity {
      let prevBundle = currentIdentity.bundleIdentity
      backgroundCoreReady = false
      currentIdentity = identity
      currentRecord.nativeAppVersion = identity.nativeAppVersion
      currentRecord.nativeBuildNumber = identity.nativeBuildNumber
      currentRecord.bundleIdentity = identity.bundleIdentity
      currentRecord.confirmedFailureCount = 0
      if !forcedRecoveryRequestedInCurrentProcess {
        currentRecord.forcedRecovery = false
      }
      currentRecord.lastOutcome = .identityReset
      currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
      if isForegroundActive {
        currentRecord.phase = .foregroundBooting
        currentRecord.attemptSettled = false
        currentRecord.foregroundBootingInactive = false
        activeSegmentStartMonotonic = monotonicNow()
      } else {
        currentRecord.phase = .initializing
        currentRecord.attemptSettled = false
        currentRecord.foregroundBootingInactive = false
        activeSegmentStartMonotonic = nil
      }
      persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      log(
        "\(logTag): identity_updated prev_bundle=\(prevBundle) cur_bundle=\(identity.bundleIdentity) phase=\(currentRecord.phase.rawValue) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration) active=\(isForegroundActive)"
      )
      return
    }

    if isForegroundActive {
      switch currentRecord.phase {
      case .initializing, .interrupted, .healthy, .backgroundReady, .foregroundHang:
        let previousPhase = currentRecord.phase
        currentRecord.phase = .foregroundBooting
        currentRecord.attemptSettled = false
        currentRecord.foregroundBootingInactive = false
        activeSegmentStartMonotonic = monotonicNow()
        currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
        persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        log(
          "\(logTag): \(previousPhase.rawValue) -> foregroundBooting while active preserveBg=\(backgroundCoreReady) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration) count=\(currentRecord.confirmedFailureCount)"
        )
      case .foregroundBooting:
        currentRecord.attemptSettled = false
        activeSegmentStartMonotonic = monotonicNow()
        if currentRecord.foregroundBootingInactive {
          currentRecord.foregroundBootingInactive = false
          currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
          persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        }
        log(
          "\(logTag): reset foregroundBooting active segment preserveBg=\(backgroundCoreReady) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration)"
        )
      case .recoveryShown:
        break
      }
    } else {
      switch currentRecord.phase {
      case .healthy, .backgroundReady, .interrupted, .foregroundHang:
        let previousPhase = currentRecord.phase
        currentRecord.phase = .initializing
        currentRecord.attemptSettled = false
        currentRecord.foregroundBootingInactive = false
        activeSegmentStartMonotonic = nil
        currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
        persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        log(
          "\(logTag): \(previousPhase.rawValue) -> initializing while offscreen preserveBg=\(backgroundCoreReady) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration) count=\(currentRecord.confirmedFailureCount)"
        )
      case .initializing, .foregroundBooting, .recoveryShown:
        break
      }
    }
  }

  /// Native reload-start checkpoint fired synchronously on `RCTTriggerReloadCommandNotification`
  /// BEFORE `RCTHost` tears down the old instance or loads the replacement bundle.
  /// Re-arms generation, phase, and foreground hang accounting immediately so a hang or crash
  /// before `hostDidStart:` is never missed, while preserving `backgroundCoreReady` only for
  /// same-identity UI-only restarts.
  func onHostReloadWillStart(
    identity: BootRecoveryIdentity,
    reason: String? = nil
  ) {
    guard
      !isHarnessMode,
      !isDeferredForProtectedData,
      !suppressLedgerWritesForUnreadableLaunch,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      currentRecord.phase != .recoveryShown
    else {
      log(
        "host_reload_will_start ignored: harness=\(isHarnessMode) gate=\(recoveryGateLatched) awaitingRestart=\(recoveryCompletedAwaitingRestart) phase=\(currentRecord.phase.rawValue)"
      )
      return
    }

    let effectiveMode = Self.attributedReloadMode(from: reason) ?? .all
    let identityChanged = identity != currentIdentity
    let preserveBackgroundLifetime = effectiveMode == .ui && !identityChanged
    let preserveBackgroundReadiness = preserveBackgroundLifetime && backgroundCoreReady

    reloadArmedInProgress = true
    hostStarted = true

    rearmReplacementRuntime(
      identity: identity,
      preserveBackgroundLifetime: preserveBackgroundLifetime,
      preserveBackgroundReadiness: preserveBackgroundReadiness,
      logTag: "host_reload_will_start"
    )
  }

  private static func attributedReloadMode(from reason: String?) -> BootRecoveryRestartMode? {
    guard let reason else { return nil }
    let trimmed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed == "BackgroundThread.restart(ui)" ||
       trimmed.hasPrefix("BackgroundThread.restart(ui):") {
      return .ui
    }
    if trimmed == "BackgroundThread.restart(all)" ||
       trimmed.hasPrefix("BackgroundThread.restart(all):") {
      return .all
    }
    return nil
  }

  /// Called when the React Native host starts (initial start or in-process reload).
  func onHostStarted(identity: BootRecoveryIdentity? = nil) {
    guard
      !isHarnessMode,
      !isDeferredForProtectedData,
      !suppressLedgerWritesForUnreadableLaunch,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      currentRecord.phase != .recoveryShown
    else {
      log(
        "host_started ignored: harness=\(isHarnessMode) gate=\(recoveryGateLatched) awaitingRestart=\(recoveryCompletedAwaitingRestart) phase=\(currentRecord.phase.rawValue)"
      )
      return
    }

    if reloadArmedInProgress {
      reloadArmedInProgress = false
      hostStarted = true
      if let identity, identity != currentIdentity {
        rearmReplacementRuntime(
          identity: identity,
          preserveBackgroundLifetime: false,
          preserveBackgroundReadiness: false,
          logTag: "host_started_reconcile"
        )
        return
      }
      if isForegroundActive,
         currentRecord.phase == .foregroundBooting,
         activeSegmentStartMonotonic == nil,
         activeInteractiveOperation == nil {
        activeSegmentStartMonotonic = monotonicNow()
      }
      log(
        "host_started: reconciled_armed_reload phase=\(currentRecord.phase.rawValue) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration) bgReady=\(backgroundCoreReady)"
      )
      return
    }

    let wasStarted = hostStarted
    hostStarted = true
    let hasIdentityChange = (identity != nil && identity != currentIdentity)

    if wasStarted || hasIdentityChange {
      rearmReplacementRuntime(
        identity: identity,
        preserveBackgroundLifetime: false,
        preserveBackgroundReadiness: false,
        logTag: wasStarted ? "host_reloaded" : "host_started"
      )
    }
  }

  func currentRuntimeGeneration(for runtime: String? = nil) -> Int {
    guard let runtime else {
      return runtimeGeneration
    }
    let normalized = runtime.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if normalized == "bg" || normalized.hasPrefix("bg_") || normalized.hasPrefix("background") {
      return backgroundRuntimeGeneration
    }
    return runtimeGeneration
  }

  /// Records a core runtime startup checkpoint.
  /// - In dual-thread mode (`requiresBackgroundRuntimeCheckpoint == true`), BOTH main and
  ///   background checkpoints must arrive before transitioning `initializing -> backgroundReady`,
  ///   so BG finishing early never masks a fatal crash during main bundle evaluation/require.
  /// - In single-runtime mode (`requiresBackgroundRuntimeCheckpoint == false`), main suffices.
  /// - When `generation` is provided, binds the checkpoint to that runtime's active lifetime
  ///   generation (`runtimeGeneration` for main, `backgroundRuntimeGeneration` for bg) and
  ///   rejects stale/delayed callbacks from replaced runtimes.
  /// - Never clears failures and never alters foreground/healthy/recovery phases.
  func onBackgroundRuntimeReady(source: String, generation: Int? = nil) {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else {
      log("runtime_ready ignored: harness=\(isHarnessMode) gate=\(recoveryGateLatched) awaitingRestart=\(recoveryCompletedAwaitingRestart) source=\(source)")
      return
    }
    let normalized = source.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if normalized == "main" || normalized.hasPrefix("main_") || normalized.hasPrefix("main-") {
      if let generation {
        guard generation > 0, generation == runtimeGeneration else {
          log(
            "runtime_ready rejected: stale_main_generation provided=\(generation) current=\(runtimeGeneration) source=\(source)"
          )
          return
        }
      }
      mainCoreReady = true
    } else if normalized == "bg" || normalized.hasPrefix("bg_") || normalized.hasPrefix("background") {
      if let generation {
        guard generation > 0, generation == backgroundRuntimeGeneration else {
          log(
            "runtime_ready rejected: stale_bg_generation provided=\(generation) current=\(backgroundRuntimeGeneration) source=\(source)"
          )
          return
        }
      }
      backgroundCoreReady = true
    } else {
      log("runtime_ready ignored: unknown_source=\(source)")
      return
    }

    guard currentRecord.phase == .initializing else {
      if (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
         isCoreRuntimeReady {
        maybeStartStabilityWindow(now: monotonicNow())
      }
      log(
        "runtime_ready recorded_without_transition: source=\(source) phase=\(currentRecord.phase.rawValue) main=\(mainCoreReady) bg=\(backgroundCoreReady)"
      )
      return
    }

    guard !isSceneSurfaceInitInProgress else {
      log(
        "runtime_ready deferred_during_scene_surface_init: source=\(source) main=\(mainCoreReady) bg=\(backgroundCoreReady)"
      )
      return
    }

    guard isCoreRuntimeReady else {
      log(
        "runtime_ready checkpoint_pending: source=\(source) main=\(mainCoreReady) bg=\(backgroundCoreReady) requiresBg=\(config.requiresBackgroundRuntimeCheckpoint)"
      )
      return
    }

    currentRecord.phase = .backgroundReady
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log(
      "phase transition: initializing -> backgroundReady source=\(source) main=\(mainCoreReady) bg=\(backgroundCoreReady) count=\(currentRecord.confirmedFailureCount)"
    )
  }

  /// Marks a short native UI-surface initialization checkpoint around `factory.startReactNative`.
  /// Tracks in-progress state even when `phase` is already `.initializing` so runtime-ready
  /// callbacks arriving during surface creation only record readiness and cannot prematurely
  /// transition to neutral `.backgroundReady`. If `phase` was `.backgroundReady`, reverts to
  /// `.initializing` so a synchronous captured fatal counts as an early crash, while normal/unknown
  /// exits remain neutral (+0).
  func onBeginSceneSurfaceInitialization() {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else { return }
    guard currentRecord.phase == .backgroundReady || currentRecord.phase == .initializing else {
      return
    }
    isSceneSurfaceInitInProgress = true
    guard currentRecord.phase == .backgroundReady else {
      log(
        "scene_surface_init: begin checkpoint phase=initializing main=\(mainCoreReady) bg=\(backgroundCoreReady)"
      )
      return
    }
    currentRecord.phase = .initializing
    currentRecord.attemptSettled = false
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log("scene_surface_init: begin checkpoint backgroundReady -> initializing")
  }

  /// Completes the short UI-surface initialization checkpoint after `factory.startReactNative`
  /// returns without crashing. Keeps foreground/terminal phases intact; if still `.initializing`
  /// and required core runtime checkpoints are ready, transitions to `.backgroundReady` and
  /// persists once.
  func onEndSceneSurfaceInitialization() {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch else { return }
    guard isSceneSurfaceInitInProgress else { return }
    isSceneSurfaceInitInProgress = false
    guard !recoveryGateLatched, !recoveryCompletedAwaitingRestart else { return }
    guard currentRecord.phase == .initializing else {
      log(
        "scene_surface_init: end checkpoint kept phase=\(currentRecord.phase.rawValue) main=\(mainCoreReady) bg=\(backgroundCoreReady)"
      )
      return
    }
    guard isCoreRuntimeReady || pendingLegacyUIReadyGeneration == runtimeGeneration else {
      log(
        "scene_surface_init: end checkpoint still_initializing main=\(mainCoreReady) bg=\(backgroundCoreReady) legacyReady=\(pendingLegacyUIReadyGeneration == runtimeGeneration) requiresBg=\(config.requiresBackgroundRuntimeCheckpoint)"
      )
      return
    }
    currentRecord.phase = .backgroundReady
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log(
      "scene_surface_init: end checkpoint initializing -> backgroundReady main=\(mainCoreReady) bg=\(backgroundCoreReady) legacyReady=\(pendingLegacyUIReadyGeneration == runtimeGeneration)"
    )
  }

  /// Earliest foreground intent signal (`sceneWillEnterForeground`), with idempotent fallback
  /// from `sceneDidBecomeActive`.
  @discardableResult
  func onForegroundIntent() -> BootRecoveryForegroundResolution {
    handleForegroundIntent(enteringActive: false)
  }

  private func handleForegroundIntent(enteringActive: Bool) -> BootRecoveryForegroundResolution {
    if isHarnessMode || isDeferredForProtectedData || suppressLedgerWritesForUnreadableLaunch {
      return .proceedNormal
    }

    if recoveryCompletedAwaitingRestart {
      return .showRecovery(reason: "recovery_awaiting_restart")
    }

    if recoveryGateLatched && !recoveryGateResolved {
      return resolveLatchedRecoveryGate()
    }

    if currentRecord.phase == .recoveryShown {
      return .showRecovery(reason: "already_in_recovery")
    }

    if currentRecord.phase == .healthy {
      return .proceedNormal
    }

    if currentRecord.phase == .foregroundHang {
      // If a hung attempt hit the failure threshold, the user backgrounded it, and now
      // returns to the same hung process without UI ever recovering, offer native recovery
      // (never mutating OTA files underneath a live RN host). If UI already reported ready
      // for the current generation (e.g. interrupted during its 5s stability window), allow
      // ONE bounded active native grace (5s stability + small ACK grace) before showing
      // recovery so a wedged JS runtime with a stale layout token cannot skip recovery forever.
      if wasBackgroundedSinceHang &&
         currentRecord.confirmedFailureCount >= config.failureThreshold {
        if !hasCurrentGenerationUIReadiness() || reentryRecoveryGraceConsumed {
          let reason = reentryRecoveryGraceConsumed
            ? "foreground_hang_reentry_grace_already_used"
            : "foreground_hang_threshold_reached"
          transitionToRecoveryShown(reason: reason)
          return .showRecovery(reason: reason)
        }
        wasBackgroundedSinceHang = false
        reentryRecoveryGraceArmed = true
        reentryRecoveryGraceConsumed = true
        reentryRecoveryGraceStartMonotonic = nil
        log(
          "foreground_intent: foregroundHang returned at threshold with ready UI -> armed single bounded recovery grace count=\(currentRecord.confirmedFailureCount)"
        )
        return .proceedNormal
      }
      if wasBackgroundedSinceHang && hasCurrentGenerationUIReadiness() {
        wasBackgroundedSinceHang = false
        log(
          "foreground_intent: foregroundHang returned with ready UI -> resuming stability window"
        )
      }
      return .proceedNormal
    }

    if currentRecord.phase == .foregroundBooting {
      return .proceedNormal
    }

    // Transition initializing / backgroundReady / interrupted -> foregroundBooting.
    // Record `foregroundBootingInactive` based on actual active status so a cold
    // `sceneWillEnterForeground` intent followed by a non-crash termination before
    // `sceneDidBecomeActive` never falsely counts as an active foreground crash.
    let previousPhase = currentRecord.phase
    let willBeActive = enteringActive || isForegroundActive
    currentRecord.phase = .foregroundBooting
    currentRecord.attemptSettled = false
    currentRecord.foregroundBootingInactive = !willBeActive
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    accumulatedActiveHangSeconds = 0
    activeSegmentStartMonotonic = nil
    invalidateStabilityWindow()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log(
      "phase transition: \(previousPhase.rawValue) -> foregroundBooting inactive=\(currentRecord.foregroundBootingInactive) count=\(currentRecord.confirmedFailureCount) bundle=\(currentIdentity.bundleIdentity)"
    )
    return .proceedNormal
  }

  /// Called on `sceneDidBecomeActive`. Idempotently ensures foreground intent was processed,
  /// resumes monotonic active hang accounting, and starts the stability window if UI is ready.
  @discardableResult
  func onForegroundActive(hasValidLayoutSurface: Bool) -> BootRecoveryForegroundResolution {
    if isDeferredForProtectedData || suppressLedgerWritesForUnreadableLaunch {
      return .proceedNormal
    }
    let resolution = handleForegroundIntent(enteringActive: true)
    if case .showRecovery = resolution {
      return resolution
    }

    self.isForegroundActive = true
    self.hasNativeWindowSurface = hasValidLayoutSurface

    guard !isHarnessMode else {
      return resolution
    }

    let now = monotonicNow()
    if currentRecord.phase == .foregroundBooting {
      if currentRecord.foregroundBootingInactive {
        currentRecord.foregroundBootingInactive = false
        currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
        persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        log(
          "foreground_active: cleared foregroundBootingInactive count=\(currentRecord.confirmedFailureCount)"
        )
      }
      if activeInteractiveOperation == nil,
         let suspended = suspendedInteractiveOperation {
        suspendedInteractiveOperation = nil
        if hasValidLayoutSurface,
           suspended.generation == runtimeGeneration,
           !endedInteractiveOperationTokens.contains(suspended.operationToken),
           !currentRecord.attemptSettled,
           accumulatedActiveHangSeconds < config.foregroundHangTimeoutSeconds {
          let remainingBudget = remainingInteractiveOperationBudget(for: suspended.source)
          let resumeDuration = min(suspended.remainingDurationSeconds, remainingBudget)
          if resumeDuration > 0 {
            activeSegmentStartMonotonic = nil
            invalidateStabilityWindow()
            activeInteractiveOperation = InteractiveStartupOperationLease(
              generation: runtimeGeneration,
              source: suspended.source,
              operationToken: suspended.operationToken,
              startedAtMonotonic: now,
              deadlineMonotonic: now + resumeDuration
            )
            log(
              "interactive_operation resumed: source=\(suspended.source) opToken=\(suspended.operationToken) gen=\(runtimeGeneration) remaining=\(String(format: "%.2f", resumeDuration))s"
            )
          }
        }
      }
      if activeSegmentStartMonotonic == nil && activeInteractiveOperation == nil {
        activeSegmentStartMonotonic = now
      }
    }
    if currentRecord.phase == .foregroundHang && reentryRecoveryGraceArmed && reentryRecoveryGraceStartMonotonic == nil {
      reentryRecoveryGraceStartMonotonic = now
    }

    maybeStartStabilityWindow(now: now)
    return resolution
  }

  private func pauseActiveForeground(persistInactiveMarker: Bool) {
    let wasForegroundActive = isForegroundActive
    let hadCurrentHealthyProof = isPendingVerifiedHealthyProofCurrent()
    let now = monotonicNow()
    if activeInteractiveOperation != nil {
      endActiveInteractiveOperation(
        now: now,
        reason: persistInactiveMarker ? "resign_active" : "background",
        resumeHangBudget: false,
        preserveSuspendedForResume: true
      )
    }
    if hadCurrentHealthyProof {
      // UI was already verified healthy and was only retrying a failed ledger write.
      // Reset accumulated hang time before invalidating the proof so subsequent
      // `onDidEnterBackground()` or `onForegroundActive()` cannot falsely charge a hang,
      // while preserving the durable phase and failure count until a fresh write succeeds.
      resetHangBudgetForInvalidatedHealthyProof(now: now, keepActiveSegmentRunning: false)
    } else if wasForegroundActive,
              currentRecord.phase == .foregroundBooting,
              let activeStart = activeSegmentStartMonotonic {
      accumulatedActiveHangSeconds += max(0, now - activeStart)
    }
    activeSegmentStartMonotonic = nil
    reentryRecoveryGraceStartMonotonic = nil
    isForegroundActive = false
    invalidateStabilityWindow()

    if persistInactiveMarker,
       wasForegroundActive,
       !isHarnessMode,
       !recoveryCompletedAwaitingRestart,
       currentRecord.phase == .foregroundBooting,
       !currentRecord.attemptSettled,
       !currentRecord.foregroundBootingInactive,
       hadCurrentHealthyProof || accumulatedActiveHangSeconds < config.foregroundHangTimeoutSeconds {
      currentRecord.foregroundBootingInactive = true
      currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
      persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      log(
        "will_resign_active: marked foregroundBootingInactive=true count=\(currentRecord.confirmedFailureCount)"
      )
    }
  }

  /// Called on `sceneWillResignActive`. Pauses monotonic hang timing and resets the
  /// stability window without creating a new attempt or marking `.interrupted`.
  func onWillResignActive() {
    guard !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch else {
      return
    }
    pauseActiveForeground(persistInactiveMarker: true)
  }

  /// Called on `sceneDidEnterBackground`.
  /// - If `foregroundBooting` and hang threshold wasn't reached, transitions to `.interrupted`
  ///   (preserving prior failure count without incrementing or clearing).
  /// - If `foregroundHang`, preserves the recorded hang failure!
  func onDidEnterBackground() {
    guard !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch else {
      return
    }
    let hadCurrentHealthyProof = isPendingVerifiedHealthyProofCurrent()
    pauseActiveForeground(persistInactiveMarker: false)
    reentryRecoveryGraceArmed = false
    reentryRecoveryGraceStartMonotonic = nil

    guard !isHarnessMode, !recoveryCompletedAwaitingRestart else {
      return
    }

    switch currentRecord.phase {
    case .foregroundBooting:
      if !hadCurrentHealthyProof &&
         !currentRecord.attemptSettled &&
         accumulatedActiveHangSeconds >= config.foregroundHangTimeoutSeconds {
        recordForegroundHang()
        wasBackgroundedSinceHang = true
        return
      }
      currentRecord.phase = .interrupted
      currentRecord.attemptSettled = true
      currentRecord.foregroundBootingInactive = false
      currentRecord.lastOutcome = .settledInterrupted
      currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
      accumulatedActiveHangSeconds = 0
      persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
      log(
        "phase transition: foregroundBooting -> interrupted count=\(currentRecord.confirmedFailureCount)"
      )

    case .foregroundHang:
      wasBackgroundedSinceHang = true
      log(
        "did_enter_background: preserving foregroundHang count=\(currentRecord.confirmedFailureCount)"
      )

    case .initializing, .backgroundReady, .healthy, .interrupted, .recoveryShown:
      break
    }
  }

  /// Updates whether the active foreground window/root surface is natively visible and laid out.
  func onNativeWindowSurfaceUpdated(hasValidNativeSurface: Bool) {
    guard !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch else {
      return
    }
    let now = monotonicNow()
    let hadCurrentHealthyProof = !hasValidNativeSurface && isPendingVerifiedHealthyProofCurrent()
    self.hasNativeWindowSurface = hasValidNativeSurface
    if hasValidNativeSurface {
      maybeStartStabilityWindow(now: now)
    } else {
      suspendedInteractiveOperation = nil
      if activeInteractiveOperation != nil {
        endActiveInteractiveOperation(
          now: now,
          reason: "native_surface_lost",
          resumeHangBudget: true,
          preserveSuspendedForResume: false
        )
      }
      if hadCurrentHealthyProof {
        resetHangBudgetForInvalidatedHealthyProof(now: now, keepActiveSegmentRunning: true)
      }
      invalidateStabilityWindow()
    }
  }

  /// Called when the main UI subtree (NavigationContainer / AppStateLock / BasicPage / startup gates)
  /// confirms real JS layout.
  /// Requires the current runtime generation (never accepts nil/stale generation) and real JS layout.
  /// Tokenized calls track per-activation lifetime so disappearing gates can revoke their readiness
  /// without disturbing other visible sources; untokenized calls preserve legacy latch compatibility.
  @discardableResult
  func onMainUIReady(
    generation: Int,
    hasJSLayout: Bool,
    hasNativeWindowSurface: Bool,
    source: String,
    sourceToken: String? = nil
  ) -> Bool {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else { return false }

    guard generation == runtimeGeneration else {
      log(
        "main_ui_ready rejected: stale_generation provided=\(generation) current=\(runtimeGeneration) source=\(source)"
      )
      return false
    }

    guard hasJSLayout else {
      log("main_ui_ready rejected: missing_js_layout source=\(source)")
      return false
    }

    if isSettledHealthy(forGeneration: generation) {
      return false
    }

    guard currentRecord.phase != .recoveryShown && currentRecord.phase != .healthy else {
      log("main_ui_ready ignored: phase=\(currentRecord.phase.rawValue) source=\(source)")
      return false
    }

    let trimmedToken = sourceToken?.trimmingCharacters(in: .whitespacesAndNewlines)
    let token = (trimmedToken?.isEmpty == false) ? trimmedToken : nil

    if let token {
      guard !revokedMainUIReadyTokens.contains(token) else {
        log(
          "main_ui_ready rejected: revoked_token source=\(source) token=\(token) gen=\(runtimeGeneration)"
        )
        return false
      }
      activeMainUIReadyTokens[token] = source
    } else {
      hasUntokenizedJSLayoutEvidence = true
    }

    mainUIReadyGeneration = runtimeGeneration
    hasJSLayoutEvidence = true

    let now = monotonicNow()
    let restoredStabilityStart: TimeInterval?
    if !hasNativeWindowSurface {
      onNativeWindowSurfaceUpdated(hasValidNativeSurface: false)
      restoredStabilityStart = nil
    } else {
      self.hasNativeWindowSurface = true
      if let candidate = navigationHandoffCandidate {
        navigationHandoffCandidate = nil
        if token != nil,
           isForegroundActive,
           (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
           candidate.generation == runtimeGeneration,
           now <= candidate.expiresAtMonotonic,
           Self.isNavigationHandoffEligibleSource(source),
           isTokenizedSourceEligibleForHealthy(source) {
          restoredStabilityStart = candidate.stabilityStartMonotonic
        } else {
          restoredStabilityStart = nil
        }
      } else {
        restoredStabilityStart = nil
      }
    }

    log(
      "main_ui_ready recorded: source=\(source) token=\(token ?? "legacy") gen=\(runtimeGeneration) activeTokens=\(activeMainUIReadyTokens.count) phase=\(currentRecord.phase.rawValue) active=\(isForegroundActive) nativeSurface=\(hasNativeWindowSurface) handoffRestored=\(restoredStabilityStart != nil)"
    )

    if hasNativeWindowSurface {
      maybeStartStabilityWindow(now: now, restoredStabilityStart: restoredStabilityStart)
    }
    return true
  }

  /// Overload preserving call-site ergonomics when JS layout and native window surface are identical.
  @discardableResult
  func onMainUIReady(
    generation: Int,
    hasValidLayoutSurface: Bool,
    source: String,
    sourceToken: String? = nil
  ) -> Bool {
    onMainUIReady(
      generation: generation,
      hasJSLayout: hasValidLayoutSurface,
      hasNativeWindowSurface: hasValidLayoutSurface,
      source: source,
      sourceToken: sourceToken
    )
  }

  /// Revokes a previously reported (or still-in-flight) tokenized UI readiness activation for
  /// the current pre-healthy generation. Records a per-generation tombstone so a delayed
  /// `onMainUIReady` for the same token cannot resurrect readiness. Resets the stability timer
  /// only when no other valid readiness source remains.
  @discardableResult
  func onMainUIReadyRevoked(
    generation: Int,
    sourceToken: String
  ) -> Bool {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else { return false }

    guard generation == runtimeGeneration else {
      log(
        "main_ui_ready_revoked rejected: stale_generation provided=\(generation) current=\(runtimeGeneration) token=\(sourceToken)"
      )
      return false
    }

    if isSettledHealthy(forGeneration: generation) {
      return false
    }

    guard currentRecord.phase != .recoveryShown && currentRecord.phase != .healthy else {
      log(
        "main_ui_ready_revoked ignored: phase=\(currentRecord.phase.rawValue) token=\(sourceToken)"
      )
      return false
    }

    let token = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !token.isEmpty else {
      return false
    }

    let hadCurrentHealthyProofForToken =
      isPendingVerifiedHealthyProofCurrent() &&
      pendingVerifiedHealthyProof?.verifiedSourceToken == token

    revokedMainUIReadyTokens.insert(token)
    let removedSource = activeMainUIReadyTokens.removeValue(forKey: token)
    if pendingVerifiedHealthyProof?.verifiedSourceToken == token {
      if hadCurrentHealthyProofForToken {
        resetHangBudgetForInvalidatedHealthyProof(
          now: monotonicNow(),
          keepActiveSegmentRunning: true
        )
      }
      pendingVerifiedHealthyProof = nil
      log("healthy_persist_proof invalidated: revoked_token token=\(token) gen=\(runtimeGeneration)")
    }

    hasJSLayoutEvidence = hasUntokenizedJSLayoutEvidence || !activeMainUIReadyTokens.isEmpty
    mainUIReadyGeneration = hasJSLayoutEvidence ? runtimeGeneration : nil

    let stillReady = hasCurrentGenerationUIReadiness()
    var startedHandoffGrace = false
    if let removedSource, !stillReady {
      let priorStabilityStart = stabilityStartMonotonic
      invalidateStabilityWindow()
      if let priorStabilityStart,
         isForegroundActive,
         hasNativeWindowSurface,
         (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
         config.navigationHandoffGraceSeconds > 0,
         Self.isNavigationHandoffEligibleSource(removedSource) {
        let now = monotonicNow()
        navigationHandoffCandidate = NavigationStabilityHandoffCandidate(
          generation: runtimeGeneration,
          stabilityStartMonotonic: priorStabilityStart,
          expiresAtMonotonic: now + config.navigationHandoffGraceSeconds
        )
        startedHandoffGrace = true
      }
    }

    log(
      "main_ui_ready_revoked: token=\(token) source=\(removedSource ?? "pending") gen=\(runtimeGeneration) remainingTokens=\(activeMainUIReadyTokens.count) stillReady=\(stillReady) handoffGrace=\(startedHandoffGrace)"
    )
    return true
  }

  /// Atomically hands off a currently active, visible, laid-out readiness token from an
  /// allowlisted interactive startup gate into a strictly bounded user-initiated operation
  /// lease (e.g., resuming an interrupted App Reset whose recoveryDrain stage alone allows 30s).
  ///
  /// - Always revokes `sourceToken` (even when the lease is rejected) so disabled working UI
  ///   can never settle startup as `.healthy`.
  /// - Never marks `.healthy`, never clears prior failure count, and keeps `phase == .foregroundBooting`
  ///   with `attemptSettled == false` so active confirmed crashes or abnormal kills still count.
  /// - Enforces generation ownership, allowlisted source, active foreground + live native window,
  ///   non-stacking, and a hard per-generation cumulative cap (`maxInteractiveOperationLeaseSeconds`).
  @discardableResult
  func onBeginInteractiveOperation(
    generation: Int,
    source: String,
    sourceToken: String,
    operationToken: String,
    maxDurationSeconds: TimeInterval,
    hasNativeWindowSurface: Bool
  ) -> Bool {
    guard !isHarnessMode, !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else {
      return false
    }

    guard generation == runtimeGeneration else {
      log(
        "interactive_operation_begin rejected: stale_generation provided=\(generation) current=\(runtimeGeneration) source=\(source)"
      )
      return false
    }

    let trimmedSource = source.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedSourceToken = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedOperationToken = operationToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedSourceToken.isEmpty else {
      return false
    }

    if isSettledHealthy(forGeneration: generation) {
      return false
    }

    let priorSource = activeMainUIReadyTokens[trimmedSourceToken]
    let tokenWasEligible =
      !trimmedSource.isEmpty &&
      priorSource != nil &&
      priorSource == trimmedSource &&
      isActiveTokenEligibleForHealthy(trimmedSourceToken)

    // Always revoke the working UI's readiness token even if the lease is denied.
    _ = onMainUIReadyRevoked(generation: generation, sourceToken: trimmedSourceToken)
    navigationHandoffCandidate = nil

    guard !trimmedSource.isEmpty, !trimmedOperationToken.isEmpty else {
      return false
    }

    guard currentRecord.phase == .foregroundBooting, !currentRecord.attemptSettled else {
      log(
        "interactive_operation_begin rejected: phase=\(currentRecord.phase.rawValue) settled=\(currentRecord.attemptSettled) source=\(trimmedSource)"
      )
      return false
    }

    guard isForegroundActive else {
      log("interactive_operation_begin rejected: not_foreground_active source=\(trimmedSource)")
      return false
    }

    self.hasNativeWindowSurface = hasNativeWindowSurface
    guard hasNativeWindowSurface else {
      invalidateStabilityWindow()
      log("interactive_operation_begin rejected: missing_native_surface source=\(trimmedSource)")
      return false
    }

    guard Self.interactiveOperationAllowedSources.contains(trimmedSource) else {
      log("interactive_operation_begin rejected: disallowed_source source=\(trimmedSource)")
      return false
    }

    guard tokenWasEligible else {
      log(
        "interactive_operation_begin rejected: missing_or_ineligible_token source=\(trimmedSource) token=\(trimmedSourceToken)"
      )
      return false
    }

    guard !endedInteractiveOperationTokens.contains(trimmedOperationToken) else {
      log(
        "interactive_operation_begin rejected: already_ended_operation opToken=\(trimmedOperationToken)"
      )
      return false
    }

    guard activeInteractiveOperation == nil else {
      log(
        "interactive_operation_begin rejected: operation_already_active source=\(trimmedSource)"
      )
      return false
    }

    guard maxDurationSeconds.isFinite, maxDurationSeconds > 0 else {
      log(
        "interactive_operation_begin rejected: invalid_duration duration=\(maxDurationSeconds)"
      )
      return false
    }

    let now = monotonicNow()
    let currentElapsed = currentActiveElapsedSeconds(now: now)
    guard currentElapsed < config.foregroundHangTimeoutSeconds else {
      log(
        "interactive_operation_begin rejected: hang_already_elapsed elapsed=\(String(format: "%.2f", currentElapsed))s"
      )
      return false
    }

    let remainingBudget = remainingInteractiveOperationBudget(for: trimmedSource)
    guard remainingBudget > 0 else {
      let sourceCap = maxInteractiveOperationCapSeconds(for: trimmedSource)
      log(
        "interactive_operation_begin rejected: generation_budget_exhausted source=\(trimmedSource) consumed=\(String(format: "%.2f", consumedInteractiveOperationSeconds))s sourceCap=\(sourceCap)s"
      )
      return false
    }

    let clampedDuration = min(maxDurationSeconds, remainingBudget)
    accumulatedActiveHangSeconds = currentElapsed
    activeSegmentStartMonotonic = nil
    suspendedInteractiveOperation = nil
    invalidateStabilityWindow()
    activeInteractiveOperation = InteractiveStartupOperationLease(
      generation: runtimeGeneration,
      source: trimmedSource,
      operationToken: trimmedOperationToken,
      startedAtMonotonic: now,
      deadlineMonotonic: now + clampedDuration
    )
    log(
      "interactive_operation started: source=\(trimmedSource) opToken=\(trimmedOperationToken) gen=\(runtimeGeneration) duration=\(String(format: "%.2f", clampedDuration))s remainingBudgetAfter=\(String(format: "%.2f", max(0, remainingBudget - clampedDuration)))s accumulatedHang=\(String(format: "%.2f", accumulatedActiveHangSeconds))s"
    )
    return true
  }

  /// Ends a previously started (or still-in-flight) interactive startup operation lease for
  /// the current generation, recording a per-generation tombstone and resuming active hang
  /// accounting immediately.
  @discardableResult
  func onEndInteractiveOperation(
    generation: Int,
    operationToken: String
  ) -> Bool {
    guard !isHarnessMode, !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else {
      return false
    }

    guard generation == runtimeGeneration else {
      log(
        "interactive_operation_end rejected: stale_generation provided=\(generation) current=\(runtimeGeneration) opToken=\(operationToken)"
      )
      return false
    }

    if isSettledHealthy(forGeneration: generation) {
      return false
    }

    guard currentRecord.phase != .recoveryShown && currentRecord.phase != .healthy else {
      return false
    }

    let trimmedOperationToken = operationToken.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedOperationToken.isEmpty else {
      return false
    }

    endedInteractiveOperationTokens.insert(trimmedOperationToken)
    if suspendedInteractiveOperation?.operationToken == trimmedOperationToken {
      suspendedInteractiveOperation = nil
      log(
        "interactive_operation_end cleared_suspended: opToken=\(trimmedOperationToken) gen=\(runtimeGeneration)"
      )
    }
    if let lease = activeInteractiveOperation, lease.operationToken == trimmedOperationToken {
      endActiveInteractiveOperation(
        now: monotonicNow(),
        reason: "ended",
        resumeHangBudget: true,
        preserveSuspendedForResume: false
      )
    } else {
      log(
        "interactive_operation_end tombstoned: opToken=\(trimmedOperationToken) gen=\(runtimeGeneration)"
      )
    }
    return true
  }

  /// Confirms a main-JS roundtrip for a pending tokenized stability challenge after native 5s
  /// active visible stability has elapsed. Only transitions to `.healthy` when the generation,
  /// active stability epoch, challenge token, visible source token, active state, and native
  /// surface are all still current.
  @discardableResult
  func onMainUIStabilityProbeAck(
    generation: Int,
    sourceToken: String,
    challenge: String,
    hasNativeWindowSurface: Bool
  ) -> Bool {
    guard !isHarnessMode, !suppressLedgerWritesForUnreadableLaunch, !recoveryGateLatched, !recoveryCompletedAwaitingRestart else {
      return false
    }

    guard generation == runtimeGeneration else {
      log(
        "stability_probe_ack rejected: stale_generation provided=\(generation) current=\(runtimeGeneration)"
      )
      return false
    }

    if isSettledHealthy(forGeneration: generation) {
      return false
    }

    guard currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang else {
      log("stability_probe_ack rejected: phase=\(currentRecord.phase.rawValue)")
      return false
    }

    let token = sourceToken.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedChallenge = challenge.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !token.isEmpty, !trimmedChallenge.isEmpty else {
      return false
    }

    guard let source = activeMainUIReadyTokens[token] else {
      log(
        "stability_probe_ack rejected: inactive_or_revoked_token token=\(token) gen=\(runtimeGeneration)"
      )
      return false
    }

    guard isTokenizedSourceEligibleForHealthy(source) else {
      log(
        "stability_probe_ack rejected: runtime_checkpoint_pending source=\(source) token=\(token) main=\(mainCoreReady) bg=\(backgroundCoreReady) requiresBg=\(config.requiresBackgroundRuntimeCheckpoint)"
      )
      return false
    }

    guard isForegroundActive else {
      log("stability_probe_ack rejected: not_foreground_active token=\(token)")
      return false
    }

    guard activeInteractiveOperation == nil else {
      log("stability_probe_ack rejected: interactive_operation_active token=\(token)")
      return false
    }

    let hadCurrentHealthyProof = !hasNativeWindowSurface && isPendingVerifiedHealthyProofCurrent()
    self.hasNativeWindowSurface = hasNativeWindowSurface
    guard hasNativeWindowSurface else {
      if hadCurrentHealthyProof {
        resetHangBudgetForInvalidatedHealthyProof(
          now: monotonicNow(),
          keepActiveSegmentRunning: true
        )
      }
      invalidateStabilityWindow()
      log("stability_probe_ack rejected: missing_native_surface token=\(token)")
      return false
    }

    guard
      let pending = pendingStabilityChallenge,
      pending.generation == runtimeGeneration,
      pending.stabilityEpoch == stabilityEpoch,
      pending.challenge == trimmedChallenge
    else {
      log(
        "stability_probe_ack rejected: stale_or_missing_challenge token=\(token) gen=\(runtimeGeneration) epoch=\(stabilityEpoch)"
      )
      return false
    }

    _ = transitionToHealthy(verifiedSourceToken: token)
    return true
  }

  /// Compatibility handler for old OTA JS calling `ReactNativeDeviceUtils.markBootSuccess()`
  /// (which writes `0` to `onekey_consecutive_boot_fail_count`).
  ///
  /// - Never clears prior failure history while offscreen/inactive.
  /// - Latches `pendingLegacyUIReadyGeneration` for the current runtime generation so that
  ///   if the same process later enters active foreground with a real laid-out window, a fresh
  ///   native 5s stability window can complete without a false hang.
  /// - Invalidated automatically on host reload / planned restart so old `appRestart` writes
  ///   cannot count for the reloaded bundle.
  @discardableResult
  func onLegacyMarkBootSuccessObserved(
    hasValidLayoutSurface: Bool,
    observedGeneration: Int? = nil
  ) -> Bool {
    guard
      !isHarnessMode,
      !isDeferredForProtectedData,
      !suppressLedgerWritesForUnreadableLaunch,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      currentRecord.phase != .recoveryShown
    else {
      return false
    }

    // Restore the compatibility mirror immediately so background old-JS writes cannot
    // erase the mirrored failure indicator or break future zero-write observation.
    let expectedMirror = mirrorValueForCurrentState()
    persistence.writeLegacyMirror(
      failCount: expectedMirror,
      appVersion: currentIdentity.nativeAppVersion
    )
    lastExpectedLegacyMirrorValue = expectedMirror
    hasSyncedLegacyMirror = true

    if let observedGeneration, observedGeneration != runtimeGeneration {
      log(
        "legacy_mark_boot_success rejected: stale_generation observed=\(observedGeneration) current=\(runtimeGeneration)"
      )
      return false
    }

    pendingLegacyUIReadyGeneration = runtimeGeneration

    if isForegroundActive,
       hasValidLayoutSurface,
       currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang {
      self.hasNativeWindowSurface = true
      maybeStartStabilityWindow(now: monotonicNow())
      log(
        "legacy_mark_boot_success active_latched: phase=\(currentRecord.phase.rawValue) gen=\(runtimeGeneration)"
      )
      return true
    }

    if currentRecord.phase == .initializing {
      if isSceneSurfaceInitInProgress {
        log(
          "legacy_mark_boot_success deferred_during_scene_surface_init: active=\(isForegroundActive) validLayout=\(hasValidLayoutSurface) gen=\(runtimeGeneration)"
        )
      } else {
        currentRecord.phase = .backgroundReady
        currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
        persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
        log(
          "phase transition: initializing -> backgroundReady source=legacy_mark_boot_success gen=\(runtimeGeneration) count=\(currentRecord.confirmedFailureCount)"
        )
      }
      return false
    }

    log(
      "legacy_mark_boot_success pending_latched_offscreen: active=\(isForegroundActive) validLayout=\(hasValidLayoutSurface) phase=\(currentRecord.phase.rawValue) gen=\(runtimeGeneration)"
    )
    return false
  }

  /// Evaluates stability and hang timers using monotonic active foreground time.
  @discardableResult
  func evaluateTimers() -> BootRecoveryTimerEvaluation {
    guard !isHarnessMode, !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch, !recoveryCompletedAwaitingRestart, isForegroundActive else {
      return .idle
    }

    let now = monotonicNow()

    if let candidate = navigationHandoffCandidate,
       candidate.generation != runtimeGeneration || now >= candidate.expiresAtMonotonic {
      navigationHandoffCandidate = nil
    }

    if let lease = activeInteractiveOperation {
      if lease.generation != runtimeGeneration ||
         currentRecord.phase != .foregroundBooting ||
         currentRecord.attemptSettled {
        endActiveInteractiveOperation(
          now: now,
          reason: "invalidated",
          resumeHangBudget: false,
          preserveSuspendedForResume: false
        )
      } else if now >= lease.deadlineMonotonic {
        endActiveInteractiveOperation(
          now: now,
          reason: "cap_expired",
          resumeHangBudget: true,
          preserveSuspendedForResume: false
        )
      }
    }

    // 0. Retry pending verified healthy persistence if previous ledger write failed.
    if let proof = pendingVerifiedHealthyProof {
      if !isPendingVerifiedHealthyProofCurrent() {
        pendingVerifiedHealthyProof = nil
        log(
          "healthy_persist_proof invalidated: stale_evidence gen=\(proof.generation) epoch=\(proof.stabilityEpoch)"
        )
      } else if now >= proof.nextRetryAtMonotonic {
        log(
          "healthy_persist_retry: gen=\(proof.generation) epoch=\(proof.stabilityEpoch) attempt=\(proof.retryAttempt)"
        )
        if transitionToHealthy(verifiedSourceToken: proof.verifiedSourceToken) {
          return .becameHealthy
        }
      }
    }

    let hasCurrentHealthyProof = isPendingVerifiedHealthyProofCurrent()

    // 1. Check 5s active stability window (can recover from foregroundBooting or foregroundHang).
    // Never settle healthy or issue stability challenges while a bounded user operation lease is active.
    if !hasCurrentHealthyProof,
       activeInteractiveOperation == nil,
       (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
       hasCurrentGenerationUIReadiness(),
       hasNativeWindowSurface {
      if stabilityStartMonotonic == nil {
        maybeStartStabilityWindow(now: now)
      }
      if let start = stabilityStartMonotonic {
        let stableElapsed = max(0, now - start)
        if stableElapsed >= config.healthyStabilitySeconds {
          if requiresStabilityProbeAck() {
            if pendingStabilityChallenge == nil {
              let challengeToken = "g\(runtimeGeneration)-e\(stabilityEpoch)-\(makeLaunchToken())"
              pendingStabilityChallenge = BootRecoveryStabilityChallenge(
                generation: runtimeGeneration,
                stabilityEpoch: stabilityEpoch,
                challenge: challengeToken
              )
              log(
                "stability_probe issued: gen=\(runtimeGeneration) epoch=\(stabilityEpoch) phase=\(currentRecord.phase.rawValue)"
              )
            }
          } else {
            if transitionToHealthy(verifiedSourceToken: nil) {
              return .becameHealthy
            }
          }
        }
      }
    }

    let healthyProofActiveAfterStep1 = isPendingVerifiedHealthyProofCurrent()

    // 1b. Check bounded single reentry recovery grace on settled foregroundHang at threshold.
    if !healthyProofActiveAfterStep1,
       currentRecord.phase == .foregroundHang,
       reentryRecoveryGraceArmed,
       currentRecord.confirmedFailureCount >= config.failureThreshold,
       let graceDeadline = reentryRecoveryGraceDeadlineMonotonic(),
       now >= graceDeadline {
      transitionToRecoveryShown(reason: "foreground_hang_reentry_grace_expired")
      return .showRecovery(reason: "foreground_hang_reentry_grace_expired")
    }

    // 2. Check foreground hang timeout (only once per foreground attempt).
    // Never count a fake foreground hang after UI was already verified healthy and is only
    // retrying a failed ledger write, or while a bounded user-initiated operation lease is active.
    if !healthyProofActiveAfterStep1,
       activeInteractiveOperation == nil,
       currentRecord.phase == .foregroundBooting && !currentRecord.attemptSettled {
      let activeElapsed = currentActiveElapsedSeconds(now: now)
      if activeElapsed >= config.foregroundHangTimeoutSeconds {
        if let candidate = navigationHandoffCandidate, now < candidate.expiresAtMonotonic {
          // Allow only the remaining bounded handoff grace when the 25s deadline lands
          // inside an eligible navigation transition.
        } else {
          recordForegroundHang()
          return .foregroundHangDetected(confirmedFailureCount: currentRecord.confirmedFailureCount)
        }
      }
    }

    // 3. Compute next deadline.
    var nextDelay: TimeInterval? = nil
    if healthyProofActiveAfterStep1, let proof = pendingVerifiedHealthyProof {
      let remaining = max(0.05, proof.nextRetryAtMonotonic - now)
      nextDelay = nextDelay.map { min($0, remaining) } ?? remaining
    }
    if !healthyProofActiveAfterStep1,
       activeInteractiveOperation == nil,
       (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
       let start = stabilityStartMonotonic,
       pendingStabilityChallenge == nil,
       hasCurrentGenerationUIReadiness(),
       hasNativeWindowSurface {
      let remaining = max(0.05, config.healthyStabilitySeconds - max(0, now - start))
      nextDelay = nextDelay.map { min($0, remaining) } ?? remaining
    }
    if !healthyProofActiveAfterStep1,
       currentRecord.phase == .foregroundHang,
       reentryRecoveryGraceArmed,
       currentRecord.confirmedFailureCount >= config.failureThreshold,
       let graceDeadline = reentryRecoveryGraceDeadlineMonotonic() {
      let remaining = max(0.05, graceDeadline - now)
      nextDelay = nextDelay.map { min($0, remaining) } ?? remaining
    }
    if !healthyProofActiveAfterStep1,
       currentRecord.phase == .foregroundBooting && !currentRecord.attemptSettled {
      if let lease = activeInteractiveOperation {
        let remaining = max(0.05, lease.deadlineMonotonic - now)
        nextDelay = nextDelay.map { min($0, remaining) } ?? remaining
      } else {
        let activeElapsed = currentActiveElapsedSeconds(now: now)
        let remaining: TimeInterval
        if activeElapsed >= config.foregroundHangTimeoutSeconds,
           let candidate = navigationHandoffCandidate,
           now < candidate.expiresAtMonotonic {
          remaining = max(0.05, candidate.expiresAtMonotonic - now)
        } else {
          remaining = max(0.05, config.foregroundHangTimeoutSeconds - activeElapsed)
        }
        nextDelay = nextDelay.map { min($0, remaining) } ?? remaining
      }
    }

    if let nextDelay {
      return .pending(nextCheckAfterSeconds: nextDelay)
    }
    return .idle
  }

  /// Called by `appRestart` before an intentional JS/runtime reload.
  /// Preserves existing runtime generation, live readiness, stability progress, and active
  /// hang deadlines until the native synchronous reload-start notification
  /// (`onHostReloadWillStart`) or host replacement (`onHostStarted`) actually fires, so a
  /// rejected/aborted `BackgroundThread.restart` call never leaves a responsive mounted UI
  /// stuck on a stale generation or waives foreground hang / crash accounting.
  @discardableResult
  func onPreparePlannedRestart(
    reason: String,
    mode: BootRecoveryRestartMode = .unspecified
  ) -> Int {
    guard
      !isHarnessMode,
      !isDeferredForProtectedData,
      !suppressLedgerWritesForUnreadableLaunch,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      currentRecord.phase != .recoveryShown
    else {
      log(
        "planned_restart ignored: harness=\(isHarnessMode) gate=\(recoveryGateLatched) awaitingRestart=\(recoveryCompletedAwaitingRestart) phase=\(currentRecord.phase.rawValue) reason=\(reason)"
      )
      return runtimeGeneration
    }

    log(
      "planned_restart: prepared phase=\(currentRecord.phase.rawValue) reason=\(reason) mode=\(mode.rawValue) gen=\(runtimeGeneration) bgGen=\(backgroundRuntimeGeneration) count=\(currentRecord.confirmedFailureCount)"
    )
    return runtimeGeneration
  }

  /// Explicit DevSettings "Show Recovery Page on Next Launch" trigger.
  func onRequestForcedRecovery(source: String) {
    guard
      !isHarnessMode,
      !isDeferredForProtectedData,
      !suppressLedgerWritesForUnreadableLaunch,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      currentRecord.phase != .recoveryShown
    else {
      log(
        "forced_recovery_requested ignored: harness=\(isHarnessMode) gate=\(recoveryGateLatched) awaitingRestart=\(recoveryCompletedAwaitingRestart) phase=\(currentRecord.phase.rawValue) source=\(source)"
      )
      return
    }
    forcedRecoveryRequestedInCurrentProcess = true
    currentRecord.forcedRecovery = true
    currentRecord.lastOutcome = .forcedRecoveryRequested
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log("forced_recovery_requested: source=\(source)")
  }

  /// Explicit RecoveryViewController action (`try_again` or `auto_repair`).
  /// Clears stale pending Travel Mode launch metadata FIRST (never touching the persisted
  /// Travel Mode control record or verifier), then persists the recovery action and resets
  /// the state record so a partial failure or power loss can never leave a stale deadline
  /// behind a cleared ledger.
  @discardableResult
  func onRecoveryUserAction(_ action: BootRecoveryUserAction) -> Bool {
    if recoveryCompletedAwaitingRestart {
      log(
        "recovery_user_action ignored: already_completed_awaiting_restart requested=\(action.rawValue) preserved=\(currentRecord.lastOutcome.rawValue)"
      )
      return true
    }

    let previousRecord = currentRecord
    let previousLatched = recoveryGateLatched
    let previousResolved = recoveryGateResolved
    let previousAwaitingRestart = recoveryCompletedAwaitingRestart
    let previousForcedInProcess = forcedRecoveryRequestedInCurrentProcess
    let previousRecoveryAction = persistence.readRecoveryAction()

    guard clearPendingTravelModeLaunchEpoch() else {
      log("recovery_user_action failed: clear_pending_travel_mode_epoch_failed action=\(action.rawValue)")
      return false
    }

    guard persistence.writeRecoveryAction(action.rawValue) else {
      log("recovery_user_action failed: write_action_failed action=\(action.rawValue)")
      return false
    }

    forcedRecoveryRequestedInCurrentProcess = false
    recoveryGateLatched = false
    recoveryGateResolved = true
    currentRecord.phase = .interrupted
    currentRecord.confirmedFailureCount = 0
    currentRecord.forcedRecovery = false
    currentRecord.attemptSettled = true
    currentRecord.lastOutcome = action == .tryAgain ? .userTryAgain : .userAutoRepair
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()

    let recordSaved = persistCurrentRecord(mirrorValue: 0)
    if !recordSaved {
      // Roll back in-memory state and restore any previously persisted recoveryAction
      // (only clearing when none existed before) so a failed retry never wipes prior intent.
      if let previousRecoveryAction {
        _ = persistence.writeRecoveryAction(previousRecoveryAction)
      } else {
        persistence.clearRecoveryAction()
      }
      currentRecord = previousRecord
      recoveryGateLatched = previousLatched
      recoveryGateResolved = previousResolved
      recoveryCompletedAwaitingRestart = previousAwaitingRestart
      forcedRecoveryRequestedInCurrentProcess = previousForcedInProcess
      log("recovery_user_action failed: save_record_failed action=\(action.rawValue) rolled_back=true")
      return false
    }

    recoveryCompletedAwaitingRestart = true
    clearCurrentGenerationUIReadiness()
    log("recovery_user_action: action=\(action.rawValue) persisted=true awaiting_restart=true")
    return true
  }

  // MARK: - Private helpers

  private var isCoreRuntimeReady: Bool {
    mainCoreReady && (!config.requiresBackgroundRuntimeCheckpoint || backgroundCoreReady)
  }

  private func resolveLatchedRecoveryGate() -> BootRecoveryForegroundResolution {
    recoveryGateResolved = true
    let reason: String
    if currentRecord.forcedRecovery {
      reason = "forced_recovery"
    } else if currentRecord.lastOutcome == .autoRepairOtaCleanupFailed {
      reason = "deferred_auto_repair_failed"
    } else if currentRecord.lastOutcome == .otaRollbackFailedFallback {
      reason = "ota_rollback_failed"
    } else {
      reason = "threshold_reached"
    }
    currentRecord.phase = .recoveryShown
    currentRecord.attemptSettled = true
    currentRecord.foregroundBootingInactive = false
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log("recovery_gate resolved: show_recovery reason=\(reason) count=\(currentRecord.confirmedFailureCount)")
    return .showRecovery(reason: reason)
  }

  private func recordForegroundHang() {
    currentRecord.phase = .foregroundHang
    currentRecord.confirmedFailureCount = Self.incrementFailureCount(currentRecord.confirmedFailureCount)
    currentRecord.attemptSettled = true
    currentRecord.foregroundBootingInactive = false
    currentRecord.lastOutcome = .settledForegroundHang
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    activeSegmentStartMonotonic = nil
    if isForegroundActive && currentRecord.confirmedFailureCount >= config.failureThreshold {
      reentryRecoveryGraceArmed = true
      reentryRecoveryGraceStartMonotonic = monotonicNow()
    }
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log(
      "phase transition: foregroundBooting -> foregroundHang count=\(currentRecord.confirmedFailureCount) recoveryGraceArmed=\(reentryRecoveryGraceArmed)"
    )
  }

  private static func isNavigationHandoffEligibleSource(_ source: String) -> Bool {
    navigationHandoffEligibleSources.contains(
      source.trimmingCharacters(in: .whitespacesAndNewlines)
    )
  }

  private static func isPreRuntimeInteractiveRecoverySource(_ source: String) -> Bool {
    preRuntimeInteractiveRecoverySources.contains(
      source.trimmingCharacters(in: .whitespacesAndNewlines)
    )
  }

  private func isTokenizedSourceEligibleForHealthy(_ source: String) -> Bool {
    if Self.isPreRuntimeInteractiveRecoverySource(source) {
      return true
    }
    return isCoreRuntimeReady
  }

  func isActiveTokenEligibleForHealthy(_ token: String) -> Bool {
    guard
      mainUIReadyGeneration == runtimeGeneration,
      let source = activeMainUIReadyTokens[token]
    else {
      return false
    }
    return isTokenizedSourceEligibleForHealthy(source)
  }

  private func hasEligibleTokenizedUIReadiness() -> Bool {
    guard mainUIReadyGeneration == runtimeGeneration else {
      return false
    }
    return activeMainUIReadyTokens.values.contains { isTokenizedSourceEligibleForHealthy($0) }
  }

  private func clearReentryRecoveryGrace() {
    reentryRecoveryGraceArmed = false
    reentryRecoveryGraceConsumed = false
    reentryRecoveryGraceStartMonotonic = nil
  }

  private func reentryRecoveryGraceDurationSeconds() -> TimeInterval {
    max(0, config.healthyStabilitySeconds) + max(0, config.reentryRecoveryAckGraceSeconds)
  }

  private func reentryRecoveryGraceDeadlineMonotonic() -> TimeInterval? {
    guard let graceStart = reentryRecoveryGraceStartMonotonic else {
      return nil
    }
    let graceDuration = reentryRecoveryGraceDurationSeconds()
    let initialDeadline = graceStart + graceDuration
    guard
      hasCurrentGenerationUIReadiness(),
      hasNativeWindowSurface,
      let stabilityStart = stabilityStartMonotonic
    else {
      return initialDeadline
    }
    let maxDeadline = initialDeadline + graceDuration
    return min(maxDeadline, max(initialDeadline, stabilityStart + graceDuration))
  }

  private func transitionToRecoveryShown(reason: String) {
    clearReentryRecoveryGrace()
    activeInteractiveOperation = nil
    suspendedInteractiveOperation = nil
    pendingVerifiedHealthyProof = nil
    invalidateStabilityWindow()
    activeSegmentStartMonotonic = nil
    currentRecord.phase = .recoveryShown
    currentRecord.attemptSettled = true
    currentRecord.foregroundBootingInactive = false
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()
    persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    log(
      "phase transition: -> recoveryShown reason=\(reason) count=\(currentRecord.confirmedFailureCount)"
    )
  }

  private func maxInteractiveOperationCapSeconds(for source: String) -> TimeInterval {
    switch source {
    case "AppResetStartupGate":
      return max(0, config.maxAppResetOperationLeaseSeconds)
    case "NativeStorageBootstrapErrorScreen":
      return max(0, config.maxStorageRepairOperationLeaseSeconds)
    default:
      return 0
    }
  }

  private func maxGlobalInteractiveOperationCapSeconds() -> TimeInterval {
    max(
      max(0, config.maxAppResetOperationLeaseSeconds),
      max(0, config.maxStorageRepairOperationLeaseSeconds)
    )
  }

  private func remainingInteractiveOperationBudget(for source: String) -> TimeInterval {
    let sourceCap = maxInteractiveOperationCapSeconds(for: source)
    let sourceConsumed = consumedInteractiveOperationSecondsBySource[source] ?? 0
    let sourceRemaining = max(0, sourceCap - sourceConsumed)
    let globalRemaining = max(
      0,
      maxGlobalInteractiveOperationCapSeconds() - consumedInteractiveOperationSeconds
    )
    return min(sourceRemaining, globalRemaining)
  }

  private func endActiveInteractiveOperation(
    now: TimeInterval,
    reason: String,
    resumeHangBudget: Bool,
    preserveSuspendedForResume: Bool
  ) {
    guard let lease = activeInteractiveOperation else { return }
    let effectiveEnd = min(now, lease.deadlineMonotonic)
    let consumed = max(0, effectiveEnd - lease.startedAtMonotonic)
    consumedInteractiveOperationSeconds += consumed
    consumedInteractiveOperationSecondsBySource[lease.source] =
      (consumedInteractiveOperationSecondsBySource[lease.source] ?? 0) + consumed
    let overshoot = max(0, now - lease.deadlineMonotonic)
    if overshoot > 0,
       isForegroundActive,
       currentRecord.phase == .foregroundBooting,
       !currentRecord.attemptSettled {
      accumulatedActiveHangSeconds += overshoot
    }
    let remainingOnLease = max(0, lease.deadlineMonotonic - effectiveEnd)
    let remainingBudget = remainingInteractiveOperationBudget(for: lease.source)
    let resumableRemaining = min(remainingOnLease, remainingBudget)
    activeInteractiveOperation = nil
    if preserveSuspendedForResume,
       overshoot == 0,
       resumableRemaining > 0,
       !endedInteractiveOperationTokens.contains(lease.operationToken) {
      suspendedInteractiveOperation = SuspendedInteractiveStartupOperation(
        generation: lease.generation,
        source: lease.source,
        operationToken: lease.operationToken,
        remainingDurationSeconds: resumableRemaining
      )
    } else if !preserveSuspendedForResume {
      suspendedInteractiveOperation = nil
    }
    if resumeHangBudget,
       isForegroundActive,
       currentRecord.phase == .foregroundBooting,
       !currentRecord.attemptSettled {
      activeSegmentStartMonotonic = now
    }
    log(
      "interactive_operation ended: reason=\(reason) source=\(lease.source) opToken=\(lease.operationToken) gen=\(lease.generation) consumed=\(String(format: "%.2f", consumed))s totalConsumed=\(String(format: "%.2f", consumedInteractiveOperationSeconds))s overshoot=\(String(format: "%.2f", overshoot))s suspendedRemaining=\(String(format: "%.2f", suspendedInteractiveOperation?.remainingDurationSeconds ?? 0))s"
    )
  }

  private func clearCurrentGenerationUIReadiness() {
    mainUIReadyGeneration = nil
    pendingLegacyUIReadyGeneration = nil
    hasJSLayoutEvidence = false
    hasUntokenizedJSLayoutEvidence = false
    activeMainUIReadyTokens.removeAll()
    revokedMainUIReadyTokens.removeAll()
    activeInteractiveOperation = nil
    suspendedInteractiveOperation = nil
    endedInteractiveOperationTokens.removeAll()
    consumedInteractiveOperationSeconds = 0
    consumedInteractiveOperationSecondsBySource.removeAll()
    pendingStabilityChallenge = nil
    pendingVerifiedHealthyProof = nil
    navigationHandoffCandidate = nil
    clearReentryRecoveryGrace()
  }

  private func invalidateStabilityWindow() {
    stabilityStartMonotonic = nil
    pendingStabilityChallenge = nil
    pendingVerifiedHealthyProof = nil
    navigationHandoffCandidate = nil
  }

  private func resetHangBudgetForInvalidatedHealthyProof(
    now: TimeInterval,
    keepActiveSegmentRunning: Bool
  ) {
    accumulatedActiveHangSeconds = 0
    if keepActiveSegmentRunning,
       activeInteractiveOperation == nil,
       isForegroundActive,
       currentRecord.phase == .foregroundBooting {
      activeSegmentStartMonotonic = now
    } else {
      activeSegmentStartMonotonic = nil
    }
  }

  private func isPendingVerifiedHealthyProofCurrent() -> Bool {
    guard let proof = pendingVerifiedHealthyProof else { return false }
    guard
      !isHarnessMode,
      !recoveryGateLatched,
      !recoveryCompletedAwaitingRestart,
      activeInteractiveOperation == nil,
      isForegroundActive,
      hasNativeWindowSurface,
      (currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang),
      proof.generation == runtimeGeneration,
      proof.stabilityEpoch == stabilityEpoch
    else {
      return false
    }
    if let token = proof.verifiedSourceToken {
      return isActiveTokenEligibleForHealthy(token)
    }
    return (mainUIReadyGeneration == runtimeGeneration && hasUntokenizedJSLayoutEvidence)
      || pendingLegacyUIReadyGeneration == runtimeGeneration
  }

  private func requiresStabilityProbeAck() -> Bool {
    if hasUntokenizedJSLayoutEvidence || pendingLegacyUIReadyGeneration == runtimeGeneration {
      return false
    }
    return hasEligibleTokenizedUIReadiness()
  }

  private func healthyPersistRetryDelay(forAttempt attempt: Int) -> TimeInterval {
    let baseDelay = max(0.05, config.healthyPersistRetryDelaySeconds)
    let maxDelay = max(baseDelay, 30.0)
    let exponent = min(max(0, attempt - 1), 10)
    let multiplier = Double(1 << exponent)
    return min(maxDelay, baseDelay * multiplier)
  }

  @discardableResult
  private func transitionToHealthy(verifiedSourceToken: String? = nil) -> Bool {
    let previousRecord = currentRecord
    let prevPhase = previousRecord.phase
    let prevCount = previousRecord.confirmedFailureCount

    currentRecord.phase = .healthy
    currentRecord.confirmedFailureCount = 0
    if !forcedRecoveryRequestedInCurrentProcess {
      currentRecord.forcedRecovery = false
    }
    currentRecord.attemptSettled = true
    currentRecord.foregroundBootingInactive = false
    currentRecord.lastOutcome = .settledHealthy
    currentRecord.lastUpdatedAtEpochMs = nowEpochMs()

    let saved = persistCurrentRecord(mirrorValue: mirrorValueForCurrentState())
    guard saved else {
      currentRecord = previousRecord
      let nextAttempt = (pendingVerifiedHealthyProof?.retryAttempt ?? 0) + 1
      let retryDelay = healthyPersistRetryDelay(forAttempt: nextAttempt)
      pendingStabilityChallenge = nil
      pendingVerifiedHealthyProof = PendingVerifiedHealthyProof(
        generation: runtimeGeneration,
        stabilityEpoch: stabilityEpoch,
        verifiedSourceToken: verifiedSourceToken,
        nextRetryAtMonotonic: monotonicNow() + retryDelay,
        retryAttempt: nextAttempt
      )
      log(
        "healthy_persist_failed: preserved phase=\(currentRecord.phase.rawValue) count=\(currentRecord.confirmedFailureCount) gen=\(runtimeGeneration) epoch=\(stabilityEpoch) attempt=\(nextAttempt) retry_in=\(retryDelay)s"
      )
      return false
    }

    pendingVerifiedHealthyProof = nil
    activeSegmentStartMonotonic = nil
    invalidateStabilityWindow()
    accumulatedActiveHangSeconds = 0
    wasBackgroundedSinceHang = false
    clearCurrentGenerationUIReadiness()
    log(
      "phase transition: \(prevPhase.rawValue) -> healthy prev_count=\(prevCount) -> count=0"
    )
    return true
  }

  private func hasCurrentGenerationUIReadiness() -> Bool {
    if pendingLegacyUIReadyGeneration == runtimeGeneration {
      return true
    }
    if mainUIReadyGeneration == runtimeGeneration && hasUntokenizedJSLayoutEvidence {
      return true
    }
    return hasEligibleTokenizedUIReadiness()
  }

  private func maybeStartStabilityWindow(
    now: TimeInterval,
    restoredStabilityStart: TimeInterval? = nil
  ) {
    guard
      activeInteractiveOperation == nil,
      isForegroundActive,
      hasNativeWindowSurface,
      hasCurrentGenerationUIReadiness(),
      currentRecord.phase == .foregroundBooting || currentRecord.phase == .foregroundHang
    else {
      return
    }
    if stabilityStartMonotonic == nil {
      stabilityStartMonotonic = restoredStabilityStart ?? now
      stabilityEpoch += 1
      pendingStabilityChallenge = nil
    }
  }

  private func currentActiveElapsedSeconds(now: TimeInterval) -> TimeInterval {
    let activeDelta = activeSegmentStartMonotonic.map { max(0, now - $0) } ?? 0
    return accumulatedActiveHangSeconds + activeDelta
  }

  private func mirrorValueForCurrentState() -> Int {
    let recoveryMirror = config.failureThreshold < Self.maxPersistedFailureCount
      ? config.failureThreshold + 1
      : Self.maxPersistedFailureCount
    if currentRecord.forcedRecovery || currentRecord.phase == .recoveryShown {
      return max(currentRecord.confirmedFailureCount, recoveryMirror)
    }
    if currentRecord.phase == .healthy {
      return 0
    }
    // Keep compatibility mirror >= 1 while pre-healthy so an external old-JS write
    // of `0` (via ReactNativeDeviceUtils.markBootSuccess) is always observable.
    return max(currentRecord.confirmedFailureCount, 1)
  }

  @discardableResult
  private func persistCurrentRecord(mirrorValue: Int) -> Bool {
    guard !isDeferredForProtectedData, !suppressLedgerWritesForUnreadableLaunch else {
      return false
    }
    var candidate = currentRecord
    candidate.recordRevision =
      candidate.recordRevision < Int64.max ? candidate.recordRevision + 1 : Int64.max
    let saved = persistence.saveRecord(candidate)
    guard saved else {
      log("persist failed: phase=\(candidate.phase.rawValue) rev=\(candidate.recordRevision)")
      return false
    }
    currentRecord = candidate
    lastExpectedLegacyMirrorValue = mirrorValue
    hasSyncedLegacyMirror = true
    persistence.writeLegacyMirror(
      failCount: mirrorValue,
      appVersion: currentIdentity.nativeAppVersion
    )
    return true
  }

  private static func clampedFailureCount(_ raw: Int) -> Int {
    min(max(0, raw), maxPersistedFailureCount)
  }

  private static func incrementFailureCount(_ current: Int) -> Int {
    let clamped = clampedFailureCount(current)
    return clamped < maxPersistedFailureCount ? clamped + 1 : maxPersistedFailureCount
  }
}

struct DeferredSilentRemoteNotificationQueue {
  static let defaultMaxCount = 8

  private let maxCount: Int
  private var items: [[AnyHashable: Any]] = []

  init(maxCount: Int = defaultMaxCount) {
    self.maxCount = max(1, maxCount)
  }

  var count: Int { items.count }

  mutating func enqueue(_ userInfo: [AnyHashable: Any]) {
    if items.count >= maxCount {
      items.removeFirst()
    }
    items.append(userInfo)
  }

  mutating func drainOnce() -> [[AnyHashable: Any]] {
    let snapshot = items
    items.removeAll()
    return snapshot
  }

  mutating func discardAll() {
    items.removeAll()
  }
}
