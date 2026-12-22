import Foundation

enum BootRecoveryKeys {
  static let consecutiveBootFailCount = "onekey_consecutive_boot_fail_count"
  static let bootFailAppVersion = "onekey_boot_fail_app_version"
  static let recoveryAction = "onekey_recovery_action"
  static let harnessMode = "onekey_harness_mode"
  static let failedOtaBundle = "onekey_failed_ota_bundle"
  static let stateDirectoryName = "OneKeyBootRecovery"
  static let fallbackStateDirectoryName = "OneKeyBootRecoveryFallback"
  static let stateFileName = "state-v2.json"
  /// Legacy UserDefaults key removed from v2 persistence (never shipped); retained only
  /// so successful atomic file writes can purge any pre-release stale key.
  static let legacyFallbackStateDefaultsKey = "onekey_boot_recovery_state_v2"
}
