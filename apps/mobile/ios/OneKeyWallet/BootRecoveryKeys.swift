import Foundation

enum BootRecoveryKeys {
  static let consecutiveBootFailCount = "onekey_consecutive_boot_fail_count"
  static let awaitingForeground = "onekey_boot_awaiting_foreground"
  static let bootFailAppVersion = "onekey_boot_fail_app_version"
  static let recoveryAction = "onekey_recovery_action"
}

enum BootRecoveryCounter {
  // A process can exit without ever showing a scene. Only a confirmed crash
  // counts before the first foreground transition.
  static func beginLaunch(defaults: UserDefaults, version: String, crashedLastRun: Bool) -> Int {
    let storedVersion = defaults.string(forKey: BootRecoveryKeys.bootFailAppVersion) ?? ""
    var failures = defaults.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount)
    if !storedVersion.isEmpty && storedVersion != version {
      failures = 0
    } else if crashedLastRun && defaults.bool(forKey: BootRecoveryKeys.awaitingForeground) {
      failures += 1
    }
    defaults.set(failures, forKey: BootRecoveryKeys.consecutiveBootFailCount)
    defaults.set(version, forKey: BootRecoveryKeys.bootFailAppVersion)
    defaults.set(true, forKey: BootRecoveryKeys.awaitingForeground)
    defaults.synchronize()
    return failures
  }

  static func enterForeground(defaults: UserDefaults) {
    guard defaults.bool(forKey: BootRecoveryKeys.awaitingForeground) else { return }
    let failures = defaults.integer(forKey: BootRecoveryKeys.consecutiveBootFailCount)
    defaults.set(failures + 1, forKey: BootRecoveryKeys.consecutiveBootFailCount)
    defaults.removeObject(forKey: BootRecoveryKeys.awaitingForeground)
    defaults.synchronize()
  }
}
