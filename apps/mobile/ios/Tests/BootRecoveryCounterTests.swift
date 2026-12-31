import Foundation

// swiftc OneKeyWallet/BootRecoveryKeys.swift Tests/BootRecoveryCounterTests.swift -o /tmp/boot-counter && /tmp/boot-counter
@main
struct BootRecoveryCounterTests {
  static func main() {
    let suite = "BootRecoveryTests.\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }
    let key = BootRecoveryKeys.consecutiveBootFailCount
    func launch(crashed: Bool = false, version: String = "1") -> Int {
      BootRecoveryCounter.beginLaunch(defaults: defaults, version: version, crashedLastRun: crashed)
    }

    for _ in 0..<3 {
      precondition(launch() == 0, "Headless wakes must not accumulate failures")
    }
    BootRecoveryCounter.enterForeground(defaults: defaults)
    BootRecoveryCounter.enterForeground(defaults: defaults)
    precondition(defaults.integer(forKey: key) == 1, "Count only the first foreground transition")
    precondition(launch(crashed: true) == 1, "A foreground crash was already counted")
    precondition(launch() == 1, "A background wake must preserve prior failures")
    BootRecoveryCounter.enterForeground(defaults: defaults)
    precondition(launch() == 2, "Two failed foreground starts still qualify for recovery")

    precondition(launch(crashed: true, version: "2") == 0, "An upgrade resets previous failures")
    precondition(launch(crashed: true, version: "2") == 1, "Count a confirmed pre-scene crash")
    BootRecoveryCounter.enterForeground(defaults: defaults)
    defaults.set(0, forKey: key) // Existing JS markBootSuccess.
    BootRecoveryCounter.enterForeground(defaults: defaults)
    precondition(launch(crashed: true, version: "2") == 0, "A healthy boot stays cleared")
  }
}
